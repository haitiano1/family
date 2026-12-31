<?php
declare(strict_types=1);
// Logic check for Nháp trial in the Kho (vault.php) on SQLite, run by test/trial-store.test.js.
// The MySQL/HTTP path is covered by hosting/php/verify.mjs; this keeps PHP and Node rules in step without Docker.
// argv[1] (optional): a document the Node build encrypted, {key, name, payload, text}, which PHP must open.
$root=dirname(__DIR__).'/hosting/php/family-private';
require $root.'/core.php';require $root.'/business.php';require $root.'/vault.php';
function check(bool $ok,string $message): void {if(!$ok){fwrite(STDERR,"FAIL: $message\n");exit(1);}}
function fails(callable $f,int $status,string $message): void {try{$f();}catch(FamilyError $e){check($e->status===$status,"$message (status {$e->status}: {$e->getMessage()})");return;}check(false,"$message (no error)");}
function sqlite(string $sql): string {
    $sql=preg_replace('/\)\s*ENGINE=.*$/s',')',$sql);$sql=preg_replace('/,KEY [a-z_]+\([a-z_]+\)/','',$sql);$sql=preg_replace('/,CONSTRAINT [a-z_]+ FOREIGN KEY\([a-z_]+\) REFERENCES [a-z_]+\([a-z_]+\)( ON DELETE [A-Z ]+)?/','',$sql);
    return str_replace('INT PRIMARY KEY AUTO_INCREMENT','INTEGER PRIMARY KEY AUTOINCREMENT',$sql);
}
$db=new PDO('sqlite::memory:',null,null,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC]);
foreach([$root.'/schema.sql',$root.'/features.sql',$root.'/vault.sql',$root.'/lookup.sql'] as $file)foreach(explode(';',file_get_contents($file)) as $sql)if(trim($sql))$db->exec(sqlite($sql));
$key=random_bytes(32);

check(json_encode(vaultTrialSync($db,$key,['versions'=>[]]))==='{"docs":{},"deleted":[]}','nothing saved yet');
$text=json_encode(['rows'=>[['id'=>1,'email'=>'demo.trial@example.com','note'=>'Ghi chú máy tính']]],JSON_UNESCAPED_UNICODE);
$saved=vaultTrialSave($db,$key,['docs'=>['flow:mine'=>['version'=>0,'text'=>$text],'flows'=>['version'=>0,'text'=>'{"flows":{}}']]]);
check($saved['ok']===true&&json_encode($saved['versions'])==='{"flow:mine":1,"flows":1}','first save makes version 1');
$row=one($db,"SELECT * FROM vault_trial WHERE name='flow:mine'");
check(!str_contains($row['payload'],'demo.trial')&&!str_contains($row['payload'],'Ghi'),'stored encrypted');
check(vaultTrialSync($db,$key,['versions'=>[]])['docs']->{'flow:mine'}['text']===$text,'text comes back byte for byte');
check(json_encode(vaultTrialSync($db,$key,['versions'=>['flow:mine'=>1,'flows'=>1,'flow:cgone12345'=>2]]))==='{"docs":{},"deleted":["flow:cgone12345"]}','known versions: nothing; gone: listed');

// A stale save writes nothing (not even its other documents) and returns what is there now.
$conflict=vaultTrialSave($db,$key,['docs'=>['flow:mine'=>['version'=>0,'text'=>'{"rows":[]}'],'archive'=>['version'=>0,'text'=>'{"rows":[]}']]]);
check($conflict['ok']===false&&$conflict['conflicts']['flow:mine']===['version'=>1,'text'=>$text]&&!array_key_exists('archive',$conflict['conflicts']),'conflict returns the current document');
check(!one($db,"SELECT id FROM vault_trial WHERE name='archive'"),'nothing written on conflict');
$next=vaultTrialSave($db,$key,['docs'=>['flow:mine'=>['version'=>1,'text'=>'{"rows":[]}'],'archive'=>['version'=>0,'text'=>'{"rows":[]}']]]);
check($next['ok']===true&&json_encode($next['versions'])==='{"flow:mine":2,"archive":1}','update and create together');
check(vaultTrialSave($db,$key,['docs'=>['flow:mine'=>['version'=>2,'text'=>null]]])['ok']===true&&!one($db,"SELECT id FROM vault_trial WHERE name='flow:mine'"),'null removes a document');
// Lịch sử báo cáo (0.78.0): a document of its own.
foreach([[0,'{"entries":[]}'],[1,null]] as [$version,$text2])check(vaultTrialSave($db,$key,['docs'=>['reports'=>['version'=>$version,'text'=>$text2]]])['ok']===true,'reports document');
check(json_encode(vaultTrialSync($db,$key,['versions'=>['flow:mine'=>2]])['deleted'])==='["flow:mine"]','removed document is reported');

foreach([['bad'=>['version'=>0,'text'=>'{}']],['flow:Mine'=>['version'=>0,'text'=>'{}']],['flow:mine'=>['version'=>0,'text'=>'[1]']],['flow:mine'=>['version'=>0,'text'=>'{"a":']],['flow:mine'=>['version'=>-1,'text'=>'{}']],['flow:mine'=>['version'=>'0','text'=>'{}']],['flow:mine'=>['version'=>0]],['flow:mine'=>['version'=>0,'text'=>5]],[]] as $docs)
    fails(fn()=>vaultTrialSave($db,$key,['docs'=>$docs]),400,'invalid save '.json_encode($docs));
fails(fn()=>vaultTrialSave($db,$key,['docs'=>array_fill_keys(array_map(fn($i)=>'flow:c'.str_pad((string)$i,7,'0',STR_PAD_LEFT),range(1,31)),['version'=>0,'text'=>'{}'])]),400,'more than 30 documents in one save');
fails(fn()=>vaultTrialSave($db,$key,['docs'=>['flow:mine'=>['version'=>0,'text'=>'{"a":"'.str_repeat('x',VAULT_TRIAL_MAX).'"}']]]),413,'over 4 MB');
fails(fn()=>vaultTrialSync($db,$key,['versions'=>['flow:mine'=>'1']]),400,'invalid versions');
fails(fn()=>vaultTrialSync($db,random_bytes(32),['versions'=>[]]),500,'another key cannot open it');

// At most 60 documents: the save that would pass it writes nothing.
for($i=0;$i<2;$i++){$docs=[];foreach(range($i*29+1,$i*29+29) as $n)$docs['flow:c'.str_pad((string)$n,7,'0',STR_PAD_LEFT)]=['version'=>0,'text'=>'{}'];check(vaultTrialSave($db,$key,['docs'=>$docs])['ok']===true,'fill');}
fails(fn()=>vaultTrialSave($db,$key,['docs'=>['flow:czzzzzz1'=>['version'=>0,'text'=>'{}'],'flow:czzzzzz2'=>['version'=>0,'text'=>'{}']]]),413,'over 60 documents');
check((int)one($db,'SELECT COUNT(*) AS n FROM vault_trial')['n']===60,'nothing written past the limit');

// Backups: rows need the Kho configuration and valid names/envelopes.
$meta=[['name'=>'config','value'=>json_encode(['version'=>1,'kdf'=>'pbkdf2-sha256','iterations'=>VAULT_ITERATIONS,'salt'=>base64_encode(random_bytes(16)),'wrapped_key'=>vaultSeal('x',$key,'family-vault-key-v1')])]];
$rows=array_map(fn($r)=>[...$r,'id'=>(int)$r['id'],'version'=>(int)$r['version']],all($db,'SELECT * FROM vault_trial ORDER BY id'));
vaultValidateBackup($meta,[],$rows);
foreach([[[],$rows],[$meta,[[...$rows[0],'name'=>'nope']]],[$meta,[[...$rows[0],'version'=>0]]],[$meta,[$rows[0],$rows[0]]],[$meta,[[...$rows[0],'payload'=>'{"version":1}']]]] as [$m,$t]){
    try{vaultValidateBackup($m,[],$t);check(false,'invalid trial backup accepted');}catch(RuntimeException|JsonException $e){}
}

// The Node build's encryption opens here (backups move between the builds).
if(isset($argv[1])){$node=json_decode($argv[1],true,512,JSON_THROW_ON_ERROR);check(vaultTrialOpen(['name'=>$node['name'],'payload'=>$node['payload']],base64_decode($node['key']))===$node['text'],'opens a Node document');}
echo "ok\n".json_encode(['key'=>base64_encode($key),'name'=>'flows','payload'=>one($db,"SELECT payload FROM vault_trial WHERE name='flows'")['payload'],'text'=>'{"flows":{}}'])."\n";
