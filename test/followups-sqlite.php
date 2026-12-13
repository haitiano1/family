<?php
declare(strict_types=1);
// Logic check for Family cần xử lý (lookup.php + issues.php) on SQLite, run by test/followups.test.js.
// The MySQL/HTTP path is covered by hosting/php/verify.mjs; this keeps PHP and Node rules in step without Docker.
$root=dirname(__DIR__).'/hosting/php/family-private';
require $root.'/core.php';require $root.'/business.php';require $root.'/issues.php';require $root.'/lookup.php';
function check(bool $ok,string $message): void {if(!$ok){fwrite(STDERR,"FAIL: $message\n");exit(1);}}
function fails(callable $f,int $status,string $message): void {try{$f();}catch(FamilyError $e){check($e->status===$status,"$message (status {$e->status}: {$e->getMessage()})");return;}check(false,"$message (no error)");}
function sqlite(string $sql): string {
    $sql=preg_replace('/\)\s*ENGINE=.*$/s',')',$sql);$sql=preg_replace('/,KEY [a-z_]+\([a-z_]+\)/','',$sql);
    return str_replace('INT PRIMARY KEY AUTO_INCREMENT','INTEGER PRIMARY KEY AUTOINCREMENT',$sql);
}
$db=new PDO('sqlite::memory:',null,null,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION,PDO::ATTR_DEFAULT_FETCH_MODE=>PDO::FETCH_ASSOC]);$db->exec('PRAGMA foreign_keys=ON');
foreach([$root.'/schema.sql',$root.'/features.sql',$root.'/vault.sql',$root.'/lookup.sql'] as $file)foreach(explode(';',file_get_contents($file)) as $sql)if(trim($sql))$db->exec(sqlite($sql));
$db->exec("ALTER TABLE families ADD COLUMN trial_date VARCHAR(10) NOT NULL DEFAULT ''");$db->exec("ALTER TABLE families ADD COLUMN archived_at VARCHAR(32) NOT NULL DEFAULT ''");$db->exec('ALTER TABLE vault_items ADD COLUMN family_id INT NULL');
q($db,"INSERT INTO lookup_settings(name,value) VALUES ('code_salt',?)",[str_repeat('a',64)]);
$day=fn(int $n)=>(new DateTimeImmutable(today(),new DateTimeZone('UTC')))->modify("$n days")->format('Y-m-d');
$family=function(string $name,string $mail,string $trial)use($db){q($db,'INSERT INTO accounts(email,note,created_at) VALUES (?,?,?)',[$mail,'',stamp()]);q($db,'INSERT INTO families(name,manager_id,created_at,trial_date) VALUES (?,?,?,?)',[$name,(int)$db->lastInsertId(),stamp(),$trial]);return (int)$db->lastInsertId();};

check(lookupFamilyDue('2026-11-04')==='2026-12-04'&&lookupFamilyDue('2026-10-31')==='2026-11-30'&&lookupFamilyDue('2028-01-30')==='2028-02-29'&&lookupFamilyDue('')==='','due one month after ngày trial');
$trial=$day(-40);$f=$family('Family 05','owner05@example.com',$trial);q($db,'UPDATE families SET note=? WHERE id=?',["FAM GH 14h57\nKhách VIP",$f]);
check(lookupRenewalNote('','2026-12-04T10:30')==='Đã gia hạn lúc 10h30 ngày 04/12/2026'&&lookupRenewalNote("Khách VIP\nĐã gia hạn lúc 09h00 ngày 01/11/2026",'2026-12-04T10:30')==="Đã gia hạn lúc 10h30 ngày 04/12/2026\nKhách VIP"&&lookupRenewalNote("GH team\nchủ: Lan",'2026-12-04T10:30')==="Đã gia hạn lúc 10h30 ngày 04/12/2026\nGH team\nchủ: Lan"&&mb_strlen(lookupRenewalNote(str_repeat('x',1000),'2026-12-04T10:30'))===1000,'renewal note rule');
q($db,"INSERT INTO members(family_id,email,customer_name,expires_at,plan_months,membership_status) VALUES (?,?,?,?,1,'active')",[$f,'khach1@example.com','Khách 1',$day(30)]);

// Hold: until 3 days after the due date (not after the click), once per due date; only a Family that is due.
$plus3=fn(string $d)=>(new DateTimeImmutable($d,new DateTimeZone('UTC')))->modify('+3 days')->format('Y-m-d');
fails(fn()=>lookupHoldFamily($db,['family_id'=>$f,'expected_trial_date'=>$day(-41)]),409,'stale ngày trial');
$held=lookupHoldFamily($db,['family_id'=>$f,'expected_trial_date'=>$trial]);
check($held===['ok'=>true,'due_on'=>lookupFamilyDue($trial),'until_on'=>$plus3(lookupFamilyDue($trial))],'hold until 3 days after the due date');
fails(fn()=>lookupHoldFamily($db,['family_id'=>$f,'expected_trial_date'=>$trial]),409,'one hold per due date');
$hold=lookupFollowupList($db)[0];check($hold['action']==='hold'&&$hold['family_id']===$f&&$hold['until_on']===$plus3(lookupFamilyDue($trial)),'hold listed');
check(lookupFamilyDue('2026-11-02')==='2026-12-02'&&$plus3(lookupFamilyDue('2026-11-02'))==='2026-12-05','trial 02/11 → back on 05/12');
check(lookupUnholdFamily($db,$hold['id'])===['ok'=>true]&&lookupFollowupList($db)===[],'Bỏ hold');
fails(fn()=>lookupUnholdFamily($db,$hold['id']),404,'Bỏ hold twice');
$fresh=$family('Family 06','owner06@example.com',$day(-2));
fails(fn()=>lookupHoldFamily($db,['family_id'=>$fresh,'expected_trial_date'=>$day(-2)]),409,'not due yet');
fails(fn()=>lookupHoldFamily($db,['family_id'=>999,'expected_trial_date'=>'']),404,'unknown Family');

// Gia hạn: ngày trial = the day picked, the time is kept; never after today.
fails(fn()=>lookupRenewFamily($db,$f,['at'=>$day(1).'T09:00','expected_trial_date'=>$trial]),400,'after today');
fails(fn()=>lookupRenewFamily($db,$f,['at'=>today().' 09:00','expected_trial_date'=>$trial]),400,'format');
fails(fn()=>lookupRenewFamily($db,$f,['at'=>today().'T24:00','expected_trial_date'=>$trial]),400,'hour');
$renewed=lookupRenewFamily($db,$f,['at'=>today().'T09:05','expected_trial_date'=>$trial]);
$line='Đã gia hạn lúc 09h05 ngày '.lookupDmy(today());
check($renewed===['ok'=>true,'trial_date'=>today(),'due_on'=>lookupFamilyDue(today()),'note'=>"$line\nKhách VIP"],'renew result');
check(one($db,'SELECT trial_date,note FROM families WHERE id=?',[$f])===['trial_date'=>today(),'note'=>"$line\nKhách VIP"],'renew sets ngày trial and the note');
check(one($db,"SELECT acted_at FROM family_followups WHERE action='renew'")['acted_at']===today().'T09:05','renew keeps the time');

// Đổi Family: new owner Gmail, ngày trial = the day picked, Kho details dropped; customers wait for a link.
$switch=fn(int $id,array $d)=>lookupSwitchFamily($db,$id,$d+['at'=>$day(-1).'T22:40','expected_manager_email'=>'owner05@example.com','expected_trial_date'=>today()]);
fails(fn()=>$switch($f,['replacement_email'=>'owner05b@example.com','expected_trial_date'=>$trial]),409,'stale ngày trial');
fails(fn()=>$switch($f,['replacement_email'=>'owner05b@example.com','expected_manager_email'=>'someone@example.com']),409,'stale owner');
fails(fn()=>$switch($f,['replacement_email'=>'khach1@example.com']),409,'a customer of the Family');
fails(fn()=>$switch($f,['replacement_email'=>'owner05@example.com']),400,'same mail');
fails(fn()=>$switch($f,['replacement_email'=>'owner06@example.com']),409,'owner of another Family with data');
$switched=$switch($f,['replacement_email'=>'Owner05B@Example.com','invite_count'=>0]);
check($switched['trial_date']===$day(-1)&&$switched['reused']===false&&$switched['waiting_customers']===1,'switch result');
$row=one($db,'SELECT f.name,f.trial_date,a.email FROM families f JOIN accounts a ON a.id=f.manager_id WHERE f.id=?',[$f]);
check($row===['name'=>'Family 05','trial_date'=>$day(-1),'email'=>'owner05b@example.com'],'same Family, new owner and ngày trial');
check((int)one($db,"SELECT family_id FROM members WHERE email='khach1@example.com'")['family_id']===$f,'customers stay');
$change=one($db,"SELECT * FROM family_followups WHERE action='switch'");check($change['acted_at']===$day(-1).'T22:40'&&$change['note']==='owner05@example.com → owner05b@example.com','switch kept');
// An open Fix lỗi case changes the owner there.
q($db,"INSERT INTO issues(family_id,family_name,target_type,target_id,subject_email,original_email,title,created_at,updated_at) VALUES (?,?,'manager',?,?,?,'Bị quét',?,?)",[$fresh,'Family 06',(int)one($db,'SELECT manager_id FROM families WHERE id=?',[$fresh])['manager_id'],'owner06@example.com','owner06@example.com',stamp(),stamp()]);
fails(fn()=>lookupSwitchFamily($db,$fresh,['replacement_email'=>'owner06b@example.com','at'=>today().'T08:00','expected_manager_email'=>'owner06@example.com','expected_trial_date'=>$day(-2)]),409,'open Fix lỗi case');
check(array_column(lookupFollowupList($db),'action')===['switch','renew'],'newest first');
check(in_array('family_followups',BACKUP_TABLES,true)&&in_array('family_followups',LOOKUP_BACKUP_TABLES,true),'in backups');
check(lookupAuditAction('POST','/api/families/3/switch')==='Đổi Family'&&lookupAuditAction('POST','/api/families/3/renew')==='Gia hạn Family'&&lookupAuditAction('POST','/api/family-followups')==='Hold Family'&&lookupAuditAction('DELETE','/api/family-followups/4')==='Bỏ hold Family','audit labels');
// Đổi Family with a prepared mail (Đưa về Kho; 0.47.0): its Kho info and its note come along, the old ones stay with
// the old mail in the archived Family. issueOwnerNote reads notes as familyOwnerNote in domain.js does.
check(issueOwnerNote('','trial 21h07')==='trial 21h07'&&issueOwnerNote("trial 10h00\nĐã gia hạn lúc 09h05 ngày 01/11/2026\nKhách VIP",'trial 21h07')==="trial 21h07\nKhách VIP",'owner note: old times leave');
check(issueOwnerNote("FAM GH 22h28\nchủ: Lan\nTRIAL 21H07",' trial 21h07 ')==="trial 21h07\nchủ: Lan"&&issueOwnerNote('Khách VIP','')==='Khách VIP'&&issueOwnerNote("GH team\nfam trial lan",'mới')==="mới\nGH team\nfam trial lan",'owner note: other lines stay');
check(mb_strlen(issueOwnerNote(str_repeat('x',1000),'trial 21h07'))===1000,'owner note: 1000 characters at most');
$db->exec('ALTER TABLE archived_customers ADD COLUMN family_archive_id BIGINT NULL'); // added by initializeSchema on MySQL
$prep=$family('Family prep@example.com','prep@example.com',$day(-1));q($db,'UPDATE families SET note=? WHERE id=?',['trial 21h07',$prep]);
q($db,'INSERT INTO vault_items(payload,revision,created_at,updated_at,family_id) VALUES (?,0,?,?,?)',['{}',stamp(),stamp(),$prep]);$prepItem=(int)$db->lastInsertId();
$current=one($db,'SELECT trial_date,note FROM families WHERE id=?',[$f]);
$reused=lookupSwitchFamily($db,$f,['replacement_email'=>'prep@example.com','at'=>$day(-1).'T21:07','invite_count'=>0,'expected_manager_email'=>'owner05b@example.com','expected_trial_date'=>$current['trial_date']]);
check($reused['reused']===true&&one($db,'SELECT note FROM families WHERE id=?',[$f])['note']==="trial 21h07\nKhách VIP",'its note goes first, the old renewal line leaves');
$old=one($db,'SELECT f.name,f.note,f.archived_at,a.email FROM families f JOIN accounts a ON a.id=f.manager_id WHERE f.id=?',[$prep]);
check($old['email']==='owner05b@example.com'&&$old['name']==='Family 05 · Mail cũ'&&$old['note']===$current['note']&&$old['archived_at']!=='','the old mail keeps its note');
check((int)one($db,'SELECT family_id FROM vault_items WHERE id=?',[$prepItem])['family_id']===$f,'the Kho info moves');
// Kéo thả (0.48.0): the saved order of Family cần xử lý (lookup_settings 'followup_order').
fails(fn()=>lookupOrderFollowups($db,['order'=>[]]),400,'an order needs Families');fails(fn()=>lookupOrderFollowups($db,['order'=>[$f,$f]]),400,'each Family once');
fails(fn()=>lookupOrderFollowups($db,['order'=>['1']]),400,'ids are numbers');fails(fn()=>lookupOrderFollowups($db,['order'=>[$f],'reset'=>'yes']),400,'reset is true or false');
fails(fn()=>lookupOrderFollowups($db,['order'=>[$f,99999]]),409,'an unknown Family');
check(lookupOrderFollowups($db,['order'=>[$fresh,$f]])['order']===[$fresh,$f]&&lookupOrderFollowups($db,['order'=>[$prep2=$family('Family thứ tự','thu-tu@example.com',$day(-31))]])['order']===[$prep2,$fresh,$f],'the last arranged first');
check(lookupFollowupOrder($db)===[$prep2,$fresh,$f]&&lookupOrderFollowups($db,['order'=>[$f],'reset'=>true])['order']===[]&&lookupFollowupOrder($db)===[],'saved, then forgotten');
check(lookupAuditAction('PATCH','/api/family-followups/order')==='Sắp xếp Family cần xử lý','audit label');
// Thống kê → Family đã xử lý (0.50.0): × hides a Gia hạn / Đổi Family case, never a hold; the row stays.
$renewRow=(int)one($db,"SELECT id FROM family_followups WHERE action='renew'")['id'];
check(array_key_exists('hidden_at',lookupFollowupList($db)[0])&&lookupHideHandled($db,$renewRow)===['ok'=>true,'id'=>$renewRow],'hidden');
check(one($db,'SELECT hidden_at FROM family_followups WHERE id=?',[$renewRow])['hidden_at']!=='','kept, with the time it was hidden');
fails(fn()=>lookupHideHandled($db,$renewRow),404,'once');
q($db,"INSERT INTO family_followups(family_id,due_on,action,until_on,acted_at,note,created_at) VALUES (?,?,'hold',?,?,'',?)",[$f,$day(0),$day(3),$day(0).'T10:00',lookupNow()]);$holdRow=(int)$db->lastInsertId();
fails(fn()=>lookupHideHandled($db,$holdRow),404,'a hold is not a handled case');q($db,'DELETE FROM family_followups WHERE id=?',[$holdRow]);
check(lookupAuditAction('DELETE','/api/family-followups/3/handled')==='Xóa case đã xử lý'&&lookupAuditAction('DELETE','/api/family-followups/3')==='Bỏ hold Family','audit labels');
// A Family named after its owner Gmail takes the new Gmail in its name (0.47.1); other names stay.
check(issueNameForOwner('Pom.Old@gmail.com','pom.old@gmail.com','New.One@gmail.com')==='new.one@gmail.com'&&issueNameForOwner('Family a@b.co','A@B.co','c@d.co')==='Family c@d.co','name follows the owner mail');
check(issueNameForOwner('xa@b.co','a@b.co','c@d.co')==='xa@b.co'&&issueNameForOwner('a@b.co.vn','a@b.co','c@d.co')==='a@b.co.vn'&&issueNameForOwner('Family Lan','lan@gmail.com','c@d.co')==='Family Lan','only the whole address');
$named=$family('owner09@example.com','owner09@example.com',$day(-31));
$r=lookupSwitchFamily($db,$named,['replacement_email'=>'Owner09B@Example.com','at'=>$day(-1).'T08:00','invite_count'=>0,'expected_manager_email'=>'owner09@example.com','expected_trial_date'=>$day(-31)]);
check($r['name']==='owner09b@example.com'&&one($db,'SELECT name FROM families WHERE id=?',[$named])['name']==='owner09b@example.com','renamed with the new owner');
// Nháp trial without the Kho password (0.53.0): documents sealed with the Kho key move to the trial key once the Kho is open.
if(!function_exists('vaultTrialKey'))require $root.'/vault.php';
$kho=random_bytes(32);q($db,'INSERT INTO vault_trial(name,version,payload,updated_at) VALUES (?,1,?,?)',['flow:mine',vaultTrialSeal('{"rows":[1]}',$kho,'flow:mine'),stamp()]);
check(vaultTrialKey($db,null)===null,'Nháp trial sealed with the Kho key waits for the Kho once');
$own=vaultTrialKey($db,$kho);$row=one($db,"SELECT name,payload FROM vault_trial WHERE name='flow:mine'");
check(strlen($own)===32&&vaultTrialOpen($row,$own)==='{"rows":[1]}'&&vaultTrialKey($db,null)===$own,'moved to its own key, kept');
$trialRow=[['id'=>1,'name'=>'flow:mine','version'=>1,'payload'=>$row['payload'],'updated_at'=>stamp()]];
// Không khoá luồng (0.55.0): read from the flows document sealed with the trial key.
q($db,'INSERT INTO vault_trial(name,version,payload,updated_at) VALUES (?,1,?,?)',['flows',vaultTrialSeal('{"flows":{"mine":{"nolock":true},"others":{"nolock":"yes"}}}',$own,'flows'),stamp()]);
check(vaultTrialNoLock($db,'mine',$own)&&!vaultTrialNoLock($db,'others',$own)&&!vaultTrialNoLock($db,'cnone1234',$own)&&!vaultTrialNoLock($db,'Mine',$own)&&!vaultTrialNoLock($db,'mine',$kho),'Không khoá luồng read from the flows document');
$refused=false;try{vaultValidateBackup([],[],$trialRow);}catch(RuntimeException){$refused=true;}check($refused,'a backup of Nháp trial without a Kho needs its key');vaultValidateBackup([],[],$trialRow,true);
// Family lưu trữ (0.61.0): the archived owner's Kho info is copied with the trial key and kept after the Kho drops it.
$GLOBALS['vault_db']=$db;
q($db,'INSERT INTO vault_items(payload,revision,created_at,updated_at,family_id) VALUES (?,0,?,?,?)',['{}',stamp(),stamp(),$prep]);$archItem=(int)$db->lastInsertId();
q($db,'UPDATE vault_items SET payload=? WHERE id=?',[json_encode(vaultSeal(json_encode(['email'=>'owner05b@example.com','label'=>'','note'=>'trial 9h','password'=>'Arch-pass-1','recovery_email'=>'kp.demo@example.com','totp'=>vaultTotpConfig('JBSWY3DPEHPK3PXP')]),$kho,'family-vault-item-v1:'.$archItem)),$archItem]);
vaultFamArchiveSnap($db,$kho);$copy=vaultFamArchiveRead($db,$own)[(string)$prep]??null;
check(($copy['password']??'')==='Arch-pass-1'&&$copy['totp']['secret']==='JBSWY3DPEHPK3PXP'&&$copy['note']==='trial 9h','Family lưu trữ keeps the old owner account');
q($db,'DELETE FROM vault_items WHERE id=?',[$archItem]);vaultFamArchiveSnap($db,$kho);check((vaultFamArchiveRead($db,$own)[(string)$prep]['password']??'')==='Arch-pass-1','kept after the Kho info is deleted');
// Fix lỗi / Đổi Family to a typed new mail keeps the old owner and its Kho info in Family lưu trữ (0.62.3).
q($db,'INSERT INTO accounts(email,note,created_at) VALUES (?,?,?)',['keep.old@example.com','',stamp()]);$oldAcc=(int)$db->lastInsertId();
q($db,"INSERT INTO families(name,manager_id,created_at,service,note,trial_date,archived_at) VALUES ('Family Keep',?,?,'youtube','ghi chú','2026-11-02','')",[$oldAcc,stamp()]);$keepFam=(int)$db->lastInsertId();
q($db,'INSERT INTO vault_items(payload,revision,created_at,updated_at,family_id) VALUES (?,0,?,?,?)',['{"sealed":1}',stamp(),stamp(),$keepFam]);$keepItem=(int)$db->lastInsertId();
$fam=one($db,'SELECT f.*,a.email AS manager_email FROM families f JOIN accounts a ON a.id=f.manager_id WHERE f.id=?',[$keepFam]);
$r=issueReplaceManager($db,$fam,'keep.new@example.com',stamp(),stamp(),0);
$kept=one($db,"SELECT f.*,a.email FROM families f JOIN accounts a ON a.id=f.manager_id WHERE a.email='keep.old@example.com'");
check($r['keptOld']===true&&$kept&&$kept['archived_at']!==''&&$kept['name']==='Family Keep · Mail cũ'&&(int)one($db,'SELECT family_id FROM vault_items WHERE id=?',[$keepItem])['family_id']===(int)$kept['id'],'old owner kept in Family lưu trữ with its Kho info');
echo "ok\n";
