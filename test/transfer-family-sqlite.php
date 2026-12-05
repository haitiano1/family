<?php
declare(strict_types=1);
// Chuyển Family from the Family page (transferMembers in business.php) on SQLite, run by test/transfer-family.test.js.
// The MySQL/HTTP path with the journal is covered by hosting/php/verify.mjs; this keeps PHP and Node rules in step without Docker.
$root=dirname(__DIR__).'/hosting/php/family-private';
require $root.'/core.php';require $root.'/business.php';
function check(bool $ok,string $message): void {if(!$ok){fwrite(STDERR,"FAIL: $message\n");exit(1);}}
function fails(callable $f,int $status,string $pattern,string $message): void {try{$f();}catch(FamilyError $e){check($e->status===$status&&preg_match($pattern,$e->getMessage())===1,"$message (status {$e->status}: {$e->getMessage()})");return;}check(false,"$message (no error)");}
function sqlite(string $sql): string {
    $sql=preg_replace('/\)\s*ENGINE=.*$/s',')',$sql);$sql=preg_replace('/,KEY [a-z_]+\([a-z_]+\)/','',$sql);
    return str_replace('INT PRIMARY KEY AUTO_INCREMENT','INTEGER PRIMARY KEY AUTOINCREMENT',$sql);
}
$db=new PDO('sqlite::memory:',null,null,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC]);$db->exec('PRAGMA foreign_keys=ON');
foreach([$root.'/schema.sql',$root.'/features.sql'] as $file)foreach(explode(';',file_get_contents($file)) as $sql)if(trim($sql))$db->exec(sqlite($sql));
$db->exec("ALTER TABLE families ADD COLUMN trial_date VARCHAR(10) NOT NULL DEFAULT ''");$db->exec("ALTER TABLE families ADD COLUMN archived_at VARCHAR(32) NOT NULL DEFAULT ''");
$family=function(string $name,string $mail)use($db): int {q($db,'INSERT INTO accounts(email,note,created_at) VALUES (?,?,?)',[$mail,'',stamp()]);q($db,'INSERT INTO families(name,manager_id,created_at) VALUES (?,?,?)',[$name,(int)$db->lastInsertId(),stamp()]);return (int)$db->lastInsertId();};
$member=function(int $family,string $mail,string $status='active')use($db): int {q($db,'INSERT INTO members(family_id,email,membership_status) VALUES (?,?,?)',[$family,$mail,$status]);return (int)$db->lastInsertId();};
$source=$family('Nguồn','nguon@example.com');$target=$family('Nhận','nhan@example.com');
$k1=$member($source,'khach1@example.com');$k2=$member($source,'khach2@example.com');$k3=$member($source,'khach3@example.com','invited');$stays=$member($source,'o-lai@example.com');$dup=$member($source,'trung@example.com');
foreach([1,2,3] as $n)$member($target,"co-san$n@example.com");$member($target,'trung@example.com');
q($db,"INSERT INTO issues(family_id,family_name,target_type,target_id,subject_email,original_email,title,created_at,updated_at) VALUES (?,?,'member',?,?,?,?,?,?)",[$source,'Nguồn',$k1,'khach1@example.com','khach1@example.com','Lỗi của khách 1',stamp(),stamp()]);$case=(int)$db->lastInsertId();
$pick=function(int $id)use($db): array {$m=one($db,'SELECT id,renewal_revision,email FROM members WHERE id=?',[$id]);return ['id'=>$m['id'],'revision'=>$m['renewal_revision'],'expected_email'=>$m['email']];};
$payload=fn(array $list,array $extra=[])=>[...['family_id'=>$target,'expected_manager_email'=>'nhan@example.com','source_family_id'=>$source,'members'=>$list],...$extra];
$where=fn(int $id)=>(int)one($db,'SELECT family_id FROM members WHERE id=?',[$id])['family_id'];
$unchanged=function()use($db,$source,$target,$case){check((int)one($db,'SELECT COUNT(*) AS n FROM members WHERE family_id=?',[$source])['n']===5&&(int)one($db,'SELECT COUNT(*) AS n FROM members WHERE family_id=?',[$target])['n']===4,'nobody moved');check(one($db,'SELECT id FROM issues WHERE id=?',[$case])!==false&&one($db,'SELECT COUNT(*) AS n FROM logs')['n']===0,'case and log untouched');};

// Bad requests are refused before anything moves.
fails(fn()=>transferMembers($db,$payload([])),400,'/1 đến 50/','empty list');
fails(fn()=>transferMembers($db,$payload(array_map(fn($i)=>['id'=>$i+1,'revision'=>0,'expected_email'=>"x$i@example.com"],range(0,50)))),400,'/1 đến 50/','51 customers');
fails(fn()=>transferMembers($db,$payload([$pick($k1),$pick($k1)])),400,'/một lần/','same customer twice');
fails(fn()=>transferMembers($db,$payload([$pick($k1)],['source_family_id'=>'1'])),400,'/Thiếu thông tin/','source Family as text');
fails(fn()=>transferMembers($db,$payload([['id'=>$k1,'expected_email'=>'khach1@example.com']])),400,'/Thiếu thông tin/','missing revision');
fails(fn()=>transferMembers($db,$payload(['x'=>$pick($k1)])),400,'/1 đến 50/','members as an object');
fails(fn()=>transferMembers($db,$payload([$pick($k1)],['family_id'=>$source,'expected_manager_email'=>'nguon@example.com'])),400,'/đã ở Family này/','same Family');
fails(fn()=>transferMembers($db,$payload([$pick($k1)],['expected_manager_email'=>'cu@example.com'])),409,'/Mail chủ Family nhận khách đã thay đổi/','receiving Family changed');
$unchanged();
// One stale customer or one mail already in the receiving Family: the whole step is refused (the customers moved before it
// are rolled back), and the message names that customer; with one customer, no name in front.
fails(fn()=>transferMembers($db,$payload([$pick($k1),[...$pick($k2),'revision'=>99]])),409,'/^khach2@example\.com: Hồ sơ khách đã thay đổi/','stale second customer');
fails(fn()=>transferMembers($db,$payload([$pick($k1),$pick($k2),$pick($dup)])),409,'/^trung@example\.com: Email khách đã có trong Family nhận khách/','mail already in the receiving Family');
fails(fn()=>transferMembers($db,$payload([$pick($stays)],['source_family_id'=>$target])),409,'/^Hồ sơ khách đã thay đổi/','one customer, wrong source');
$unchanged();

// Success: three customers in one step (above five is accepted, like a single move); the customer case goes.
$guards=[$pick($k1),$pick($k2),$pick($k3)];$result=transferMembers($db,$payload($guards));
check($result===['ok'=>true,'family_id'=>$target,'family_name'=>'Nhận','manager_email'=>'nhan@example.com','moved'=>['khach1@example.com','khach2@example.com','khach3@example.com'],'removed_cases'=>1],'result '.json_encode($result));
check($where($k1)===$target&&$where($k2)===$target&&$where($k3)===$target&&$where($stays)===$source&&$where($dup)===$source,'moved the three only');
check(one($db,'SELECT membership_status FROM members WHERE id=?',[$k3])['membership_status']==='invited'&&one($db,'SELECT renewal_revision FROM members WHERE id=?',[$k1])['renewal_revision']===1,'customer kept, revision bumped');
check(one($db,'SELECT id FROM issues WHERE id=?',[$case])===false&&(int)one($db,'SELECT COUNT(*) AS n FROM members WHERE family_id=?',[$target])['n']===7,'case removed, 7 in the receiving Family');
check((int)one($db,'SELECT COUNT(*) AS n FROM logs')['n']===3,'one log line per customer');
fails(fn()=>transferMembers($db,$payload($guards)),409,'/^khach1@example\.com: Hồ sơ khách đã thay đổi/','same dialog sent again');
echo "ok\n";
