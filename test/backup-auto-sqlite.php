<?php
declare(strict_types=1);
// Logic check for Sao lưu tự động (0.76.0) in family-private on SQLite, run by test/backup-auto.test.js.
// Modes: "seal <password> <json>" prints an envelope; "open <password>" reads an envelope on stdin and prints the data;
// no mode: the settings, the daily schedule and the Telegram upload (through the test transport).
$root=dirname(__DIR__).'/hosting/php/family-private';
require $root.'/core.php';require $root.'/business.php';require $root.'/lookup.php';
function check(bool $ok,string $message): void {if(!$ok){fwrite(STDERR,"FAIL: $message\n");exit(1);}}
function fails(callable $f,int $status,string $message): void {try{$f();}catch(FamilyError $e){check($e->status===$status,"$message (status {$e->status}: {$e->getMessage()})");return;}check(false,"$message: no error");}
$mode=$argv[1]??'';
if($mode==='seal'){$salt=random_bytes(16);echo json_encode(backupSeal(json_decode($argv[3],true),backupDeriveKey($argv[2],$salt),$salt),JSON_UNESCAPED_SLASHES);exit;}
if($mode==='open'){try{echo json_encode(backupOpen(json_decode(stream_get_contents(STDIN),true),$argv[2]),JSON_UNESCAPED_UNICODE);}catch(FamilyError $e){echo json_encode(['error'=>$e->getMessage(),'status'=>$e->status],JSON_UNESCAPED_UNICODE);}exit;}
function sqlite(string $sql): string {
    $sql=preg_replace('/\)\s*ENGINE=.*$/s',')',$sql);$sql=preg_replace('/,KEY [a-z_]+\([a-z_]+\)/','',$sql);
    return str_replace('INT PRIMARY KEY AUTO_INCREMENT','INTEGER PRIMARY KEY AUTOINCREMENT',$sql);
}
$db=new PDO('sqlite::memory:',null,null,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC]);$db->exec('PRAGMA foreign_keys=ON');
foreach([$root.'/schema.sql',$root.'/features.sql',$root.'/vault.sql',$root.'/lookup.sql'] as $file)foreach(explode(';',file_get_contents($file)) as $sql)if(trim($sql))$db->exec(sqlite($sql));
$db->exec("ALTER TABLE families ADD COLUMN trial_date VARCHAR(10) NOT NULL DEFAULT ''");$db->exec("ALTER TABLE families ADD COLUMN archived_at VARCHAR(32) NOT NULL DEFAULT ''");$db->exec('ALTER TABLE vault_items ADD COLUMN family_id INT NULL');
q($db,'INSERT INTO accounts(email,note,created_at) VALUES (?,?,?)',['owner01@example.com','',stamp()]);
q($db,'INSERT INTO families(name,manager_id,created_at) VALUES (?,?,?)',['Family 01',(int)$db->lastInsertId(),stamp()]);
$GLOBALS['family_backup_lock_dir']=sys_get_temp_dir();
$sent=[];$failing=false;
$GLOBALS['family_telegram_transport']=function(string $method,array $params,string $token)use(&$sent,&$failing){
    if($failing)return [502,json_encode(['ok'=>false,'description'=>'Bad Gateway'])];
    $sent[]=['method'=>$method,'params'=>$params];return [200,json_encode(['ok'=>true,'result'=>[]])];
};
$state=lookupBackupAutoState($db);check($state['enabled']===false&&$state['has_password']===false&&$state['hour']===2&&$state['runner']==='visit','starts off');
fails(fn()=>lookupSaveBackupAuto($db,['enabled'=>true,'hour'=>2,'password'=>'']),400,'enable needs a password');
fails(fn()=>lookupSaveBackupAuto($db,['enabled'=>false,'hour'=>2,'password'=>'ngan']),400,'short password');
fails(fn()=>lookupSaveBackupAuto($db,['enabled'=>false,'hour'=>24,'password'=>'']),400,'hour out of range');
fails(fn()=>lookupSaveBackupAuto($db,['enabled'=>true,'hour'=>2,'password'=>'mat-khau-sao-luu']),409,'enable needs Telegram');
lookupStore($db,'telegram_token','123456789:AAEgoodtokengoodtokengoodtoken12');lookupStore($db,'telegram_chat','777');
$state=lookupSaveBackupAuto($db,['enabled'=>true,'hour'=>0,'password'=>'mat-khau-sao-luu'])['backup_auto'];
check($state['enabled']&&$state['has_password']&&$state['hour']===0,'enabled with a password');
check(!str_contains(json_encode(lookupAdminState($db)),lookupStored($db,'backup_key')),'the key never reaches the admin page');
check(lookupBackupDue($db),'due after the hour');
check(lookupBackupTick($db)&&count($sent)===1&&$sent[0]['method']==='sendDocument','sent once');
$doc=$sent[0]['params']['document'];check(str_starts_with($doc['name'],'sao-luu-')&&str_ends_with($doc['name'],'.enc.json'),'file name');
check(!str_contains($doc['bytes'],'owner01@example.com'),'file is encrypted');
$data=backupOpen(json_decode($doc['bytes'],true),'mat-khau-sao-luu');check($data['format']==='family-customer-backup'&&$data['tables']['accounts'][0]['email']==='owner01@example.com','opens with the password');
fails(fn()=>backupOpen(json_decode($doc['bytes'],true),'sai-mat-khau'),400,'wrong password');
fails(fn()=>backupOpen(json_decode($doc['bytes'],true),''),400,'no password');
check(!lookupBackupDue($db)&&!lookupBackupTick($db)&&count($sent)===1,'once a day');
// Kept the old password when saving without one; a failed send is kept and tried again after 30 minutes.
$key=lookupStored($db,'backup_key');lookupSaveBackupAuto($db,['enabled'=>true,'hour'=>0,'password'=>'']);check(lookupStored($db,'backup_key')===$key,'password kept');
lookupStore($db,'backup_last_day','2000-01-01');lookupStore($db,'backup_last_try','');$failing=true;
check(!lookupBackupTick($db)&&lookupStored($db,'backup_last_error')!=='','failure kept');
check(!lookupBackupDue($db),'no retry within 30 minutes');
lookupStore($db,'backup_last_try',gmdate('Y-m-d\TH:i:s.000\Z',time()-1900));check(lookupBackupDue($db),'retry after 30 minutes');
$failing=false;$r=lookupSendBackup($db,true);check($r['ok']&&lookupStored($db,'backup_last_error')===''&&count($sent)===2,'send now clears the error');
check(lookupBackupAutoState($db)['last_size']===strlen($sent[1]['params']['document']['bytes']),'size kept');
lookupSaveBackupAuto($db,['enabled'=>true,'hour'=>23,'password'=>'']);lookupStore($db,'backup_last_day','2000-01-01');lookupStore($db,'backup_last_try','');
check(lookupBackupDue($db,new DateTimeImmutable('2030-01-01 22:59',new DateTimeZone('Asia/Ho_Chi_Minh')))===false&&lookupBackupDue($db,new DateTimeImmutable('2030-01-01 23:00',new DateTimeZone('Asia/Ho_Chi_Minh'))),'waits for the hour');
echo "ok\n";
