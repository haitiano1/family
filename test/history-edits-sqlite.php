<?php
declare(strict_types=1);
// Thống kê sửa/xóa and Thu tiền kỳ hiện tại on SQLite (MySQL DDL translated), run by test/history-edits.test.js:
// the PHP rules match history-edits.js of the Node build.
$root=dirname(__DIR__).'/hosting/php/family-private';
require $root.'/core.php';require $root.'/business.php';require $root.'/lookup.php';require $root.'/statistics.php';require $root.'/audit.php';
function check(bool $ok,string $message): void {if(!$ok){fwrite(STDERR,"FAIL: $message\n");exit(1);}}
function fails(callable $f,int $status,string $message): void {try{$f();}catch(FamilyError $e){check($e->status===$status,"$message (status {$e->status}: {$e->getMessage()})");return;}check(false,"$message (no error)");}
function sqlite(string $sql): string {
    $sql=preg_replace('/\)\s*ENGINE=.*$/s',')',$sql);$sql=preg_replace('/,KEY [a-z_]+\([a-z_]+\)/','',$sql);
    return str_replace('INT PRIMARY KEY AUTO_INCREMENT','INTEGER PRIMARY KEY AUTOINCREMENT',$sql);
}
$db=new PDO('sqlite::memory:',null,null,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC]);$db->exec('PRAGMA foreign_keys=ON');
foreach([$root.'/schema.sql',$root.'/features.sql',$root.'/vault.sql',$root.'/lookup.sql'] as $file)foreach(explode(';',file_get_contents($file)) as $sql)if(trim($sql))$db->exec(sqlite($sql));
$db->exec("ALTER TABLE families ADD COLUMN trial_date VARCHAR(10) NOT NULL DEFAULT ''");$db->exec("ALTER TABLE families ADD COLUMN archived_at VARCHAR(32) NOT NULL DEFAULT ''");
// What ensureLookupSchema() adds on MySQL from lookup schema 11.
foreach(['renewal_history','new_purchase_history'] as $t)$db->exec("ALTER TABLE $t ADD COLUMN deleted_at VARCHAR(32) NOT NULL DEFAULT ''");
$day=fn(int $n)=>(new DateTimeImmutable(today(),new DateTimeZone('UTC')))->modify("$n days")->format('Y-m-d');
q($db,'INSERT INTO accounts(email,note,created_at) VALUES (?,?,?)',['owner@example.com','',stamp()]);
q($db,'INSERT INTO families(name,manager_id,created_at) VALUES (?,?,?)',['Family 01',(int)$db->lastInsertId(),stamp()]);$family=(int)$db->lastInsertId();

// Thu tiền kỳ hiện tại: a new customer bought 3 months, not paid yet.
q($db,"INSERT INTO members(family_id,email,customer_name,joined_at,expires_at,plan_months,payment_status,amount,membership_status) VALUES (?,?,?,?,?,3,'unpaid',0,'new')",[$family,'moi@example.com','Khách mới',$day(0),$day(90)]);$m=(int)$db->lastInsertId();
recordNewPurchase($db,$m);
$purchase=one($db,'SELECT * FROM new_purchase_history WHERE member_id=?',[$m]);check($purchase&&(int)$purchase['amount']===0&&$purchase['payment_status']==='unpaid','first purchase recorded unpaid');
fails(fn()=>recordMemberPayment($db,$m,['revision'=>5,'amount'=>100000]),409,'stale revision');
fails(fn()=>recordMemberPayment($db,$m,['revision'=>0,'amount'=>0]),400,'no amount');
fails(fn()=>recordMemberPayment($db,$m,['revision'=>0,'amount'=>100000,'payment_status'=>'unpaid']),400,'unpaid is not a payment');
check(recordMemberPayment($db,$m,['revision'=>0,'amount'=>100000,'payment_status'=>'paid'])===['ok'=>true,'purchase_updated'=>true],'payment recorded');
$row=one($db,'SELECT * FROM members WHERE id=?',[$m]);
check([$row['joined_at'],$row['expires_at'],$row['payment_status'],(int)$row['amount'],(int)$row['renewal_revision']]===[$day(0),$day(90),'paid',100000,1],'dates kept, payment saved: '.json_encode($row));
$purchase=one($db,'SELECT * FROM new_purchase_history WHERE member_id=?',[$m]);check((int)$purchase['amount']===100000&&$purchase['payment_status']==='paid','Khách mua mới gets the money');

// Sửa / Xóa lượt mua mới.
$p=(int)$purchase['id'];
check((int)editPurchaseHistory($db,$p,['amount'=>'120000','payment_status'=>'paid','note'=>'Sửa'])['purchase']['amount']===120000,'purchase edited');
fails(fn()=>editPurchaseHistory($db,$p,['amount'=>-1]),400,'negative amount');
fails(fn()=>editPurchaseHistory($db,$p,['amount'=>1,'payment_status'=>'later']),400,'unknown payment status');
check(deletePurchaseHistory($db,$p)===['ok'=>true],'purchase deleted');
fails(fn()=>deletePurchaseHistory($db,$p),404,'deleted twice');fails(fn()=>editPurchaseHistory($db,$p,['amount'=>1]),404,'edit after delete');
recordNewPurchase($db,$m);check((int)one($db,'SELECT COUNT(*) AS n FROM new_purchase_history WHERE member_id=?',[$m])['n']===1,'a removed first purchase does not come back');
check(renewalStatistics($db,['month'=>'all'])['new_purchases']['selected']['amount']===0,'removed purchase not counted');

// Sửa / Xóa lượt gia hạn.
q($db,"INSERT INTO members(family_id,email,customer_name,joined_at,expires_at,plan_months,payment_status,amount,membership_status) VALUES (?,?,?,?,?,1,'paid',35000,'active')",[$family,'cu@example.com','Khách cũ',$day(-30),$day(30)]);$old=(int)$db->lastInsertId();
$history=fn(int $amount)=>q($db,"INSERT INTO renewal_history(member_id,email,customer_name,family_name,old_expires_at,new_expires_at,plan_months,amount,paid_at,note,created_at,created_by,old_purchase_at,new_purchase_at) VALUES (?,?,?,?,?,?,1,?,?,'',?,'Cá nhân',?,?)",[$old,'cu@example.com','Khách cũ','Family 01',$day(-1),$day(29),$amount,$day(-2),gmdate('Y-m-d\TH:i:s.000\Z',time()-60),$day(-31),$day(-1)]);
$history(35000);$h1=(int)$db->lastInsertId();$history(50000);$h2=(int)$db->lastInsertId();
check(renewalStatistics($db,['month'=>'all'])['selected']['amount']===85000,'two renewals counted');
fails(fn()=>editRenewalHistory($db,$h1,['amount'=>1,'paid_at'=>$day(1)]),400,'receipt in the future');
fails(fn()=>editRenewalHistory($db,$h1,['amount'=>1,'paid_at'=>'']),400,'receipt date required');
fails(fn()=>editRenewalHistory($db,$h1,['amount'=>1.5,'paid_at'=>$day(-2)]),400,'decimal amount');
check((int)editRenewalHistory($db,$h1,['amount'=>40000,'paid_at'=>$day(-3),'note'=>'Giảm'])['history']['amount']===40000,'renewal edited');
check(renewalStatistics($db,['month'=>'all'])['selected']['amount']===90000,'edited amount counted');
check(deleteRenewalHistory($db,$h2)===['ok'=>true],'renewal deleted');fails(fn()=>deleteRenewalHistory($db,$h2),404,'deleted twice');
$all=renewalStatistics($db,['month'=>'all']);check($all['selected']['amount']===40000&&count($all['rows'])===1&&(int)$all['rows'][0]['id']===$h1,'removed renewal leaves totals and list');
check(one($db,'SELECT expires_at FROM members WHERE id=?',[$old])['expires_at']===$day(30),'customer dates untouched by a removal');

// Journal labels.
check(auditAction('PATCH','/api/renewal-history/1')==='Sửa lượt gia hạn'&&auditAction('DELETE','/api/renewal-history/1')==='Xóa lượt gia hạn','renewal labels');
check(auditAction('PATCH','/api/new-purchases/1')==='Sửa lượt mua mới'&&auditAction('DELETE','/api/new-purchases/1')==='Xóa lượt mua mới','purchase labels');
check(auditAction('POST','/api/members/1/payment')==='Sửa thanh toán khách','payment label');
echo "ok\n";
