<?php
declare(strict_types=1);
function transferMember(PDO $db,int $id,array $d): array {
    return transaction($db,function()use($db,$id,$d){
        $m=one($db,'SELECT m.*,f.name AS family_name,f.archived_at,a.email AS manager_email FROM members m JOIN families f ON f.id=m.family_id JOIN accounts a ON a.id=f.manager_id WHERE m.id=?',[$id]);if(!$m)fail('Không tìm thấy khách.',404);
        if(!is_int($d['revision']??null)||!is_int($d['expected_family_id']??null)||!is_string($d['expected_email']??null))fail('Thiếu thông tin khách để chuyển Family.');
        if($m['archived_at']||$d['revision']!==$m['renewal_revision']||$d['expected_family_id']!==$m['family_id']||$d['expected_email']!==$m['email'])fail('Hồ sơ khách đã thay đổi. Đóng hộp thoại, tải lại rồi thử lại.',409);
        if(!is_int($d['family_id']??null)||$d['family_id']<=0)fail('Chọn Family nhận khách.');
        $f=one($db,'SELECT f.*,a.email FROM families f JOIN accounts a ON a.id=f.manager_id WHERE f.id=?',[$d['family_id']]);if(!$f||$f['archived_at'])fail('Chọn Family đang hoạt động để nhận khách.');
        if($f['email']!==email($d['expected_manager_email']??''))fail('Mail chủ Family nhận khách đã thay đổi. Tải lại rồi chọn lại Family.',409);
        if($f['id']===$m['family_id'])fail('Khách đã ở Family này. Chọn Family khác.');
        if($m['email']===$f['email'])fail('Email khách trùng mail chủ Family nhận khách.');
        if(one($db,'SELECT id FROM members WHERE family_id=? AND email=?',[$f['id'],$m['email']]))fail('Email khách đã có trong Family nhận khách.',409);
        q($db,'UPDATE members SET family_id=?,renewal_revision=renewal_revision+1 WHERE id=?',[$f['id'],$m['id']]);
        $removed=q($db,"DELETE FROM issues WHERE family_id=? AND target_type='member' AND target_id=? AND (subject_email=? OR original_email=?)",[$m['family_id'],$m['id'],$m['email'],$m['email']])->rowCount();
        logEntry($db,"Cá nhân: chuyển khách {$m['email']} từ {$m['family_name']} ({$m['manager_email']}) sang {$f['name']} ({$f['email']})".($removed?" · xóa $removed case lỗi của khách":""));
        return ['ok'=>true,'member_id'=>$m['id'],'family_id'=>$f['id'],'family_name'=>$f['name'],'manager_email'=>$f['email'],'removed_cases'=>$removed];
    });
}
// Chuyển Family from the Family page (0.41.0), as transfer.many in transfer.js: several customers of one Family to
// another in one step; each is checked and moved as a single transfer, all in one transaction (all move or none does).
function transferMembers(PDO $db,array $d): array {
    if(!is_array($d['members']??null)||!array_is_list($d['members'])||!$d['members']||count($d['members'])>50)fail('Chọn từ 1 đến 50 khách để chuyển.');
    if(!is_int($d['source_family_id']??null)||$d['source_family_id']<=0)fail('Thiếu thông tin khách để chuyển Family.');
    return transaction($db,function()use($db,$d){
        $ids=[];$moved=[];$removed=0;$result=null;
        foreach($d['members'] as $item){
            if(!is_array($item)||!is_int($item['id']??null)||!is_int($item['revision']??null)||!is_string($item['expected_email']??null))fail('Thiếu thông tin khách để chuyển Family.');
            if(isset($ids[$item['id']]))fail('Mỗi khách chỉ chọn một lần.');$ids[$item['id']]=true;
            try{$result=transferMember($db,$item['id'],['family_id'=>$d['family_id']??null,'expected_manager_email'=>$d['expected_manager_email']??'','expected_family_id'=>$d['source_family_id'],'revision'=>$item['revision'],'expected_email'=>$item['expected_email']]);}
            catch(FamilyError $e){if(count($d['members'])>1&&$e->status<500)throw new FamilyError($item['expected_email'].': '.$e->getMessage(),$e->status);throw $e;}
            $moved[]=$item['expected_email'];$removed+=$result['removed_cases'];
        }
        return ['ok'=>true,'family_id'=>$result['family_id'],'family_name'=>$result['family_name'],'manager_email'=>$result['manager_email'],'moved'=>$moved,'removed_cases'=>$removed];
    });
}
function pendingPayment(array $m): bool {return !in_array($m['renewal_status'],['paid','declined'],true)&&(in_array($m['renewal_status'],['awaiting_payment','partial'],true)||$m['expiry_status']==='expired');}
function recordNewPurchase(PDO $db,int $id): void {
    q($db,"INSERT INTO new_purchase_history(member_id,email,customer_name,contact,family_name,joined_at,expires_at,plan_months,payment_status,amount,note,created_at) SELECT m.id,m.email,m.customer_name,m.contact,f.name,m.joined_at,m.expires_at,m.plan_months,m.payment_status,m.amount,m.note,? FROM members m JOIN families f ON f.id=m.family_id WHERE m.id=? AND m.membership_status='new' AND NOT EXISTS(SELECT 1 FROM new_purchase_history h WHERE h.member_id=m.id)",[stamp(),$id]);
}
// Thống kê: fix or remove a recorded renewal / first purchase, and record the money of the current period.
// Removal keeps the row with deleted_at: not counted, not listed, and a later customer edit cannot add the first
// purchase again (recordNewPurchase only adds one when none exists). Mirrors history-edits.js of the Node build.
function historyRow(PDO $db,string $table,int $id,string $label): array {$row=one($db,"SELECT * FROM `$table` WHERE id=?",[$id]);if(!$row||$row['deleted_at']!=='')fail("Không tìm thấy $label. Có thể đã bị xóa; tải lại trang.",404);return $row;}
function historyAmount(mixed $value): int {if(!is_int($value)&&!(is_string($value)&&preg_match('/^\d{1,10}$/D',$value)))fail('Số tiền phải là số nguyên từ 0 đến 1 tỷ đồng.');return integer($value,0,1000000000,'Số tiền phải là số nguyên từ 0 đến 1 tỷ đồng.');}
function editRenewalHistory(PDO $db,int $id,array $d): array {
    return transaction($db,function()use($db,$id,$d){
        $row=historyRow($db,'renewal_history',$id,'lượt gia hạn');$amount=historyAmount($d['amount']??null);$note=text($d['note']??'');
        $paid=calendarDate($d['paid_at']??'');if($paid==='')fail('Nhập ngày nhận tiền.');if($paid>today())fail('Ngày nhận tiền không được ở tương lai.');
        q($db,'UPDATE renewal_history SET amount=?,paid_at=?,note=? WHERE id=?',[$amount,$paid,$note,$id]);
        logEntry($db,"Cá nhân: sửa lượt gia hạn #$id của {$row['email']}: {$row['amount']} → $amount VND, nhận tiền $paid");
        return ['ok'=>true,'history'=>one($db,'SELECT * FROM renewal_history WHERE id=?',[$id])];
    });
}
function deleteRenewalHistory(PDO $db,int $id): array {
    return transaction($db,function()use($db,$id){
        $row=historyRow($db,'renewal_history',$id,'lượt gia hạn');q($db,'UPDATE renewal_history SET deleted_at=? WHERE id=?',[stamp(),$id]);
        logEntry($db,"Cá nhân: xóa lượt gia hạn #$id của {$row['email']} ({$row['amount']} VND) khỏi thống kê; hạn của khách giữ nguyên");return ['ok'=>true];
    });
}
function editPurchaseHistory(PDO $db,int $id,array $d): array {
    return transaction($db,function()use($db,$id,$d){
        $row=historyRow($db,'new_purchase_history',$id,'lượt mua mới');$amount=historyAmount($d['amount']??null);$note=text($d['note']??'');
        $status=$d['payment_status']??$row['payment_status'];if(!in_array($status,['unknown','unpaid','partial','paid'],true))fail('Trạng thái thanh toán không hợp lệ.');
        q($db,'UPDATE new_purchase_history SET amount=?,payment_status=?,note=? WHERE id=?',[$amount,$status,$note,$id]);
        logEntry($db,"Cá nhân: sửa lượt mua mới #$id của {$row['email']}: {$row['amount']} → $amount VND");
        return ['ok'=>true,'purchase'=>one($db,'SELECT * FROM new_purchase_history WHERE id=?',[$id])];
    });
}
function deletePurchaseHistory(PDO $db,int $id): array {
    return transaction($db,function()use($db,$id){
        $row=historyRow($db,'new_purchase_history',$id,'lượt mua mới');q($db,'UPDATE new_purchase_history SET deleted_at=? WHERE id=?',[stamp(),$id]);
        logEntry($db,"Cá nhân: xóa lượt mua mới #$id của {$row['email']} ({$row['amount']} VND) khỏi thống kê; hồ sơ khách giữ nguyên");return ['ok'=>true];
    });
}
// Money for the period the customer already has (bought, not yet paid): dates stay, and the first purchase of this
// period in Khách mua mới gets the same amount, so revenue shows it.
function recordMemberPayment(PDO $db,int $id,array $d): array {
    return transaction($db,function()use($db,$id,$d){
        $m=one($db,'SELECT * FROM members WHERE id=?',[$id]);if(!$m)fail('Không tìm thấy khách.',404);
        if(!is_int($d['revision']??null)||$d['revision']!==$m['renewal_revision'])fail('Thông tin khách đã thay đổi. Đóng hộp thoại, tải lại trang rồi thử lại.',409);
        $status=($d['payment_status']??'')?:'paid';if(!in_array($status,['paid','partial'],true))fail('Chọn Đã thanh toán đủ hoặc Thanh toán một phần.');
        $amount=historyAmount($d['amount']??null);if($amount===0)fail('Nhập số tiền đã nhận.');
        q($db,'UPDATE members SET payment_status=?,amount=?,renewal_revision=renewal_revision+1 WHERE id=?',[$status,$amount,$id]);
        $synced=q($db,"UPDATE new_purchase_history SET payment_status=?,amount=? WHERE member_id=? AND joined_at=? AND deleted_at=''",[$status,$amount,$id,$m['joined_at']])->rowCount();
        logEntry($db,"Cá nhân: thu tiền kỳ hiện tại khách #$id ({$m['email']}): $amount VND, ".($status==='paid'?'đã thanh toán đủ':'thanh toán một phần').'; hạn giữ nguyên '.($m['expires_at']?:'chưa đặt'));
        return ['ok'=>true,'purchase_updated'=>$synced>0];
    });
}
function renew(PDO $db,int $id,array $d,bool $apply): array {
    return transaction($db,function()use($db,$id,$d,$apply){
        $m=one($db,'SELECT m.*,f.name AS family_name FROM members m JOIN families f ON f.id=m.family_id WHERE m.id=?',[$id]);if (!$m) fail('Không tìm thấy khách.',404);
        if (!is_int($d['revision']??null) || $d['revision']!==$m['renewal_revision']) fail('Thông tin gia hạn đã thay đổi. Đóng hộp thoại, tải lại trang rồi thử lại.',409);
        if (isset($d['apply_now']) && !is_bool($d['apply_now'])) fail('Tùy chọn cập nhật hạn không hợp lệ.');
        $p=['status'=>$m['renewal_status'],'amount'=>$m['renewal_amount'],'paid_at'=>$m['renewal_paid_at'],'note'=>$m['renewal_note']];
        if (!$apply) {
            if (!in_array($d['status']??'', ['not_contacted','reminded','awaiting_payment','partial','paid','declined'],true)) fail('Trạng thái gia hạn không hợp lệ.');
            $received=in_array($d['status'],['paid','partial'],true);$receipt=$d['paid_at']??'';
            $p=['status'=>$d['status'],'amount'=>integer($d['amount']??0,0,1000000000,'Số tiền gia hạn từ 0 đến 1 tỷ VND.'),'paid_at'=>$received?calendarDate($receipt===''?today():$receipt):'','note'=>text($d['note']??'')];
            if (in_array($p['status'],['paid','partial'],true) && (!$p['paid_at'] || !$p['amount'])) fail('Cần số tiền đã nhận lớn hơn 0 và ngày nhận tiền.');
            if ($p['paid_at'] && $p['paid_at']>today()) fail('Ngày đã nhận tiền không được ở tương lai.');
        }
        if ($apply || ($d['apply_now']??false)) {
            if ($p['status']!=='paid') fail('Cần ghi nhận đã thanh toán đủ tiền gia hạn trước.');
            $plan=integer($d['plan_months']??0,1,120,'Chọn gói gia hạn từ 1 đến 120 tháng.');
            if (!$m['expires_at']) fail('Khách chưa có ngày hết hạn. Bổ sung hạn hiện tại trước khi gia hạn.');
            $base=calendarDate($m['expires_at']);calendarDate($p['paid_at']);
            $target=(new DateTimeImmutable(substr($base,0,7).'-01',new DateTimeZone('UTC')))->modify("+$plan months");
            $end=$target->format('Y-m-').str_pad((string)min((int)substr($base,8,2),(int)$target->format('t')),2,'0',STR_PAD_LEFT);calendarDate($end);
            if ($m['joined_at'] && $base<$m['joined_at']) fail('Ngày mua mới không được trước ngày mua hiện tại.');
            if (!empty($d['expires_at']) && calendarDate($d['expires_at'])!==$end) fail('Ngày hết hạn tự tính đã thay đổi. Hãy tải lại hộp thoại.');
            q($db,'INSERT INTO renewal_history(member_id,email,customer_name,family_name,old_expires_at,new_expires_at,plan_months,amount,paid_at,note,created_at,created_by,old_purchase_at,new_purchase_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',[$id,$m['email'],$m['customer_name'],$m['family_name'],$base,$end,$plan,$p['amount'],$p['paid_at'],$p['note'],stamp(),'Cá nhân',$m['joined_at'],$base]);$history=(int)$db->lastInsertId();
            q($db,"UPDATE members SET joined_at=?,expires_at=?,plan_months=?,payment_status='paid',amount=?,renewal_status='not_contacted',renewal_amount=0,renewal_paid_at='',renewal_note='',declined_at='',renewal_revision=renewal_revision+1 WHERE id=?",[$base,$end,$plan,$p['amount'],$id]);
            logEntry($db,"Cá nhân: gia hạn khách #$id, kỳ $base → $end");return ['ok'=>true,'applied'=>true,'history_id'=>$history,'purchase_date'=>$base,'base_date'=>$base,'expires_at'=>$end];
        }
        q($db,'UPDATE members SET renewal_status=?,renewal_amount=?,renewal_paid_at=?,renewal_note=?,declined_at=?,renewal_revision=renewal_revision+1 WHERE id=?',[$p['status'],$p['amount'],$p['paid_at'],$p['note'],$p['status']==='declined'?($m['declined_at']?:stamp()):'',$id]);
        logEntry($db,"Cá nhân: cập nhật gia hạn khách #$id: {$p['status']}");if($p['status']==='declined'){sweep($db);$record=one($db,'SELECT id FROM archived_customers WHERE original_member_id=? AND restored_at IS NULL ORDER BY id DESC LIMIT 1',[$id]);return ['ok'=>true,'applied'=>false,'archived'=>true,'archive_id'=>$record['id']];}return ['ok'=>true,'applied'=>false];
    });
}
// Bảo lưu hạn (0.70.0): the customer leaves the Family (the slot is free) and waits in Khách lưu trữ with the days left on
// the freeze day; those days never go down. Khôi phục takes new dates, with the days kept added when asked.
function freezeDays(string $from,string $to): int {return (int)round((strtotime($to.' UTC')-strtotime($from.' UTC'))/86400);}
function freezeMember(PDO $db,int $id,string $frozenAt): array {
    $m=one($db,'SELECT m.*,f.name AS family_name,f.service,a.email AS manager_email FROM members m JOIN families f ON f.id=m.family_id JOIN accounts a ON a.id=f.manager_id WHERE m.id=?',[$id]);if(!$m)fail('Không tìm thấy khách.',404);
    $frozenAt=calendarDate($frozenAt);if(!$frozenAt)fail('Ngày bảo lưu không hợp lệ.');if(!$m['expires_at'])fail('Cần có Ngày hết hạn để bảo lưu hạn.');if($frozenAt>today())fail('Ngày bảo lưu không được sau hôm nay.');
    $kept=freezeDays($frozenAt,(string)$m['expires_at']);if($kept<0)fail('Khách đã hết hạn trước ngày bảo lưu.');
    $archive=archiveMemberRow($db,[...$m,'frozen_at'=>$frozenAt,'frozen_days'=>$kept],'Bảo lưu hạn từ '.implode('/',array_reverse(explode('-',$frozenAt))).", giữ $kept ngày.");
    return ['ok'=>true,'frozen'=>true,'archive_id'=>$archive,'frozen_days'=>$kept];
}
function archiveMemberRow(PDO $db,array $m,string $reason,?int $familyArchive=null): int {
    q($db,'INSERT INTO archived_customers(original_member_id,email,customer_name,family_name,manager_email,snapshot,archived_at,reason,family_archive_id) VALUES (?,?,?,?,?,?,?,?,?)',[$m['id'],$m['email'],$m['customer_name'],$m['family_name'],$m['manager_email'],json_encode($m,JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR),stamp(),$reason,$familyArchive]);$archive=(int)$db->lastInsertId();
    q($db,'UPDATE renewal_history SET archive_id=? WHERE member_id=?',[$archive,$m['id']]);q($db,'UPDATE new_purchase_history SET archive_id=? WHERE member_id=?',[$archive,$m['id']]);q($db,'DELETE FROM members WHERE id=?',[$m['id']]);logEntry($db,"Chuyển khách #{$m['id']} vào lưu trữ #$archive: $reason");return $archive;
}
function archiveMember(PDO $db,int $id): array {
    $m=one($db,'SELECT m.*,f.name AS family_name,f.service,a.email AS manager_email FROM members m JOIN families f ON f.id=m.family_id JOIN accounts a ON a.id=f.manager_id WHERE m.id=?',[$id]);if(!$m)fail('Không tìm thấy khách.',404);
    return ['ok'=>true,'archived'=>true,'archive_id'=>archiveMemberRow($db,$m,'Chọn Xóa hồ sơ khách.')];
}
function archiveProduct(PDO $db,int $id): array {
    return transaction($db,function()use($db,$id){
        $p=one($db,'SELECT * FROM other_purchases WHERE id=?',[$id]);if(!$p)fail('Không tìm thấy sản phẩm.',404);
        q($db,'INSERT INTO archived_customers(original_member_id,email,customer_name,family_name,manager_email,snapshot,archived_at,reason) VALUES (?,?,?,?,?,?,?,?)',[$p['id'],$p['email'],$p['customer_name'],'Sản phẩm khác','',json_encode([...$p,'record_type'=>'other_product'],JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR),stamp(),'Chọn Xóa hồ sơ sản phẩm khác.']);$archive=(int)$db->lastInsertId();
        q($db,'DELETE FROM other_purchases WHERE id=?',[$id]);logEntry($db,"Cá nhân: chuyển sản phẩm {$p['product']} #$id vào lưu trữ #$archive; giữ hồ sơ khách và hạn");return ['ok'=>true,'archived'=>true,'archive_id'=>$archive];
    });
}
function archiveFamily(PDO $db,int $id): array {
    return transaction($db,function()use($db,$id){
        $f=one($db,'SELECT * FROM families WHERE id=?',[$id]);if(!$f)fail('Không tìm thấy Family.',404);if($f['archived_at'])fail('Family đã được lưu trữ.',409);
        $members=all($db,'SELECT m.*,f.name AS family_name,f.service,a.email AS manager_email FROM members m JOIN families f ON f.id=m.family_id JOIN accounts a ON a.id=f.manager_id WHERE f.id=?',[$id]);foreach($members as $m)archiveMemberRow($db,$m,'Chọn Xóa hồ sơ Family.',$id);
        q($db,'UPDATE families SET archived_at=? WHERE id=?',[stamp(),$id]);logEntry($db,"Lưu trữ Family #$id và ".count($members).' khách; giữ email quản lý và ngày trial.');return ['ok'=>true,'archived'=>true,'customers'=>count($members)];
    });
}
function archivedFamilies(PDO $db): array {return all($db,"SELECT f.*,a.email AS manager_email,(SELECT COUNT(*) FROM archived_customers c WHERE c.family_archive_id=f.id AND c.restored_at IS NULL) AS customers FROM families f JOIN accounts a ON a.id=f.manager_id WHERE f.archived_at!='' ORDER BY f.archived_at DESC,f.id DESC");}
function deleteArchivedFamily(PDO $db,int $id,array $data): array {
    return transaction($db,function()use($db,$id,$data){
        $f=one($db,'SELECT f.*,a.email AS manager_email FROM families f JOIN accounts a ON a.id=f.manager_id WHERE f.id=? FOR UPDATE',[$id]);
        if(!$f)fail('Không tìm thấy Family lưu trữ.',404);
        if(!$f['archived_at'])fail('Family đang hoạt động hoặc đã được khôi phục. Tải lại danh sách.',409);
        foreach(['archived_at','created_at','manager_email'] as $key){
            if(!is_string($data['expected_'.$key]??null))fail('Thiếu thông tin xác nhận Family cần xóa. Tải lại danh sách.');
            if($data['expected_'.$key]!==$f[$key])fail('Family đã thay đổi. Tải lại danh sách trước khi xóa.',409);
        }
        if(one($db,'SELECT id FROM members WHERE family_id=? LIMIT 1',[$id]))fail('Family còn khách hoạt động. Tải lại danh sách.',409);
        $count=one($db,'SELECT COUNT(*) AS n FROM archived_customers WHERE family_archive_id=? AND restored_at IS NULL',[$id])['n'];
        q($db,'UPDATE archived_customers SET family_archive_id=NULL WHERE family_archive_id=?',[$id]);
        q($db,'UPDATE vault_items SET family_id=NULL,revision=revision+1 WHERE family_id=?',[$id]);
        q($db,'DELETE FROM families WHERE id=?',[$id]);
        logEntry($db,"Cá nhân: xóa Family lưu trữ #$id ({$f['name']}, {$f['manager_email']}); giữ $count khách để khôi phục riêng, giữ lịch sử gia hạn và thông tin kho");return ['ok'=>true,'kept_customers'=>$count];
    });
}
function restoreFamily(PDO $db,int $id): array {
    return transaction($db,function()use($db,$id){
        if(!one($db,"SELECT id FROM families WHERE id=? AND archived_at!=''",[$id]))fail('Không tìm thấy Family lưu trữ.',404);
        q($db,"UPDATE families SET archived_at='' WHERE id=?",[$id]);$customers=all($db,'SELECT id FROM archived_customers WHERE family_archive_id=? AND restored_at IS NULL ORDER BY id',[$id]);foreach($customers as $c)restoreArchive($db,$c['id'],['family_id'=>$id],true);
        logEntry($db,"Khôi phục Family #$id và ".count($customers).' khách.');return ['ok'=>true,'customers'=>count($customers)];
    });
}
function sweep(PDO $db): void {
    transaction($db,function()use($db){foreach(all($db,"SELECT m.*,f.name AS family_name,f.service,a.email AS manager_email FROM members m JOIN families f ON f.id=m.family_id JOIN accounts a ON a.id=f.manager_id WHERE m.renewal_status='declined'") as $m)archiveMemberRow($db,$m,'Khách chọn Không gia hạn.');});
}
function archives(PDO $db): array {
    return array_map(function($r){$m=json_decode($r['snapshot'],true,512,JSON_THROW_ON_ERROR);return ['id'=>$r['id'],'email'=>$r['email'],'customer_name'=>$r['customer_name'],'family_name'=>$r['family_name'],'manager_email'=>$r['manager_email'],'archived_at'=>$r['archived_at'],'reason'=>$r['reason'],'record_type'=>$m['record_type']??'member','member'=>$m];},all($db,'SELECT * FROM archived_customers WHERE restored_at IS NULL ORDER BY id DESC'));
}
function deleteArchive(PDO $db,int $id,array $d): array {
    return transaction($db,function()use($db,$id,$d){
        $r=one($db,'SELECT * FROM archived_customers WHERE id=?',[$id]);if(!$r)fail('Không tìm thấy khách lưu trữ.',404);
        if($r['restored_at'])fail('Khách đã được khôi phục. Tải lại danh sách trước khi xóa.',409);
        if(!is_string($d['expected_archived_at']??null)||!is_string($d['expected_email']??null))fail('Thiếu thông tin xác nhận hồ sơ cần xóa. Tải lại danh sách.');
        if($d['expected_archived_at']!==$r['archived_at']||$d['expected_email']!==$r['email'])fail('Hồ sơ lưu trữ đã thay đổi. Tải lại danh sách trước khi xóa.',409);
        q($db,'UPDATE renewal_history SET archive_id=NULL WHERE archive_id=?',[$id]);q($db,'UPDATE new_purchase_history SET archive_id=NULL WHERE archive_id=?',[$id]);q($db,'DELETE FROM archived_customers WHERE id=?',[$id]);
        logEntry($db,"Cá nhân: xóa khách lưu trữ #$id ({$r['email']}); giữ lịch sử gia hạn và nhật ký trước xóa");return ['ok'=>true];
    });
}
function restoreArchive(PDO $db,int $id,array $d,bool $wholeFamily=false): array {
    return transaction($db,function()use($db,$id,$d,$wholeFamily){
        $r=one($db,'SELECT * FROM archived_customers WHERE id=?',[$id]);if (!$r) fail('Không tìm thấy khách lưu trữ.',404);if ($r['restored_at']) fail('Khách đã được khôi phục.',409);
        $m=json_decode($r['snapshot'],true,512,JSON_THROW_ON_ERROR);
        if(($m['record_type']??'member')==='other_product'){
            q($db,'INSERT INTO other_purchases(product,customer_name,email,contact,joined_at,expires_at,payment_status,amount,note,created_at,plan_months,purchase_source) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',[$m['product'],$m['customer_name'],$m['email'],$m['contact'],$m['joined_at'],$m['expires_at'],$m['payment_status'],$m['amount'],$m['note'],$m['created_at'],$m['plan_months']??0,$m['purchase_source']??'']);$new=(int)$db->lastInsertId();
            q($db,'UPDATE archived_customers SET restored_at=?,restored_by=?,restored_member_id=? WHERE id=?',[stamp(),'Cá nhân',$new,$id]);logEntry($db,"Cá nhân: khôi phục sản phẩm lưu trữ #$id vào Sản phẩm khác #$new");return ['ok'=>true,'product_id'=>$new];
        }
        $family=one($db,'SELECT f.*,a.email FROM families f JOIN accounts a ON a.id=f.manager_id WHERE f.id=?',[(int)($d['family_id']??0)]);if (!$family || $family['archived_at']) fail('Chọn Family đang tồn tại để khôi phục.');
        if ($family['email']===$m['email']) fail('Email khách trùng tài khoản quản lý.');if (one($db,'SELECT id FROM members WHERE family_id=? AND email=?',[$family['id'],$m['email']])) fail('Email khách đã có trong Family này.',409);
        // A customer back from Bảo lưu: the new dates from Khôi phục; without dates the days kept count from today.
        if(!empty($m['frozen_at'])){$joined=is_string($d['joined_at']??null)&&$d['joined_at']!==''?calendarDate($d['joined_at']):(string)$m['joined_at'];$expires=is_string($d['expires_at']??null)&&$d['expires_at']!==''?calendarDate($d['expires_at']):gmdate('Y-m-d',strtotime(today().' UTC')+(int)($m['frozen_days']??0)*86400);
            if($joined&&$expires<$joined)fail('Ngày hết hạn phải từ ngày mua trở đi.');$m['joined_at']=$joined;$m['expires_at']=$expires;}
        if (!$wholeFamily && ($m['membership_status']??'unknown')!=='invited' && one($db,"SELECT COUNT(*) AS n FROM members WHERE family_id=? AND membership_status!='invited'",[$family['id']])['n']>=5) fail('Family đã đủ 5 khách.');
        q($db,"INSERT INTO members(family_id,email,customer_name,contact,joined_at,expires_at,payment_status,amount,note,plan_months,membership_status,renewal_revision) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",[$family['id'],...memberValues($m),$m['renewal_revision']+1]);$new=(int)$db->lastInsertId();
        if($m['renewal_status']!=='declined')q($db,'UPDATE members SET renewal_status=?,renewal_amount=?,renewal_paid_at=?,renewal_note=?,declined_at=? WHERE id=?',[$m['renewal_status'],$m['renewal_amount'],$m['renewal_paid_at'],$m['renewal_note'],$m['declined_at'],$new]);
        q($db,"UPDATE issues SET family_id=?,family_name=?,target_id=?,revision=revision+1 WHERE family_id=? AND target_type='member' AND target_id=? AND subject_email=? AND created_at<=?",[$family['id'],$family['name'],$new,$m['family_id'],$m['id'],$m['email'],$r['archived_at']]);
        q($db,'UPDATE archived_customers SET restored_at=?,restored_by=?,restored_member_id=? WHERE id=?',[stamp(),'Cá nhân',$new,$id]);q($db,'UPDATE renewal_history SET member_id=? WHERE archive_id=?',[$new,$id]);q($db,'UPDATE new_purchase_history SET member_id=? WHERE archive_id=?',[$new,$id]);logEntry($db,"Cá nhân: khôi phục khách lưu trữ #$id vào Family #{$family['id']}".(!empty($m['frozen_at'])?"; bỏ bảo lưu, hạn {$m['joined_at']} → {$m['expires_at']}":''));return ['ok'=>true,'member_id'=>$new];
    });
}
const BASE_BACKUP_TABLES=['accounts','families','members','archived_customers','renewal_history','other_purchases','logs'];
const PURCHASE_BACKUP_TABLES=[...BASE_BACKUP_TABLES,'issues','audit_events','vault_meta','vault_items','new_purchase_history'];
// vault_trial (0.38.0): Tiện ích → Nháp trial, encrypted with the Kho key; files made before have none.
const BACKUP_TABLES=[...PURCHASE_BACKUP_TABLES,'family_statuses','family_invites','member_moves','lookup_codes','lookup_settings','invite_mails','customer_reports','todos','gen_mails','family_followups','vault_trial'];
function backup(PDO $db): array {
    $tables=array_combine(BACKUP_TABLES,array_map(fn($t)=>all($db,"SELECT * FROM `$t` ORDER BY ".($t==='vault_meta'?'name':'id')),BACKUP_TABLES));
    foreach($tables['archived_customers'] as &$row){$saved=json_decode($row['snapshot'],true,512,JSON_THROW_ON_ERROR);if(is_array($saved)&&($saved['record_type']??'')==='other_product'&&!array_key_exists('purchase_source',$saved)){$saved['purchase_source']='';$row['snapshot']=json_encode($saved,JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR);}}unset($row);
    return ['format'=>'family-customer-backup','version'=>10,'created_at'=>stamp(),'tables'=>$tables];
}
// Sao lưu tự động (0.76.0): the file sent to Telegram is encrypted with Mật khẩu sao lưu: AES-256-GCM over the gzipped
// JSON, key from PBKDF2-SHA256. Same envelope as the Node build (backup-crypto.js). Only the derived key is stored.
const BACKUP_ENC_FORMAT='family-encrypted-backup';
const BACKUP_ITERATIONS=310000;
function backupPasswordOk(mixed $password): bool {return is_string($password)&&mb_strlen($password,'UTF-8')>=8&&strlen($password)<=256;}
function backupDeriveKey(string $password,string $salt,int $iterations=BACKUP_ITERATIONS): string {return hash_pbkdf2('sha256',$password,$salt,$iterations,32,true);}
function backupSeal(array $data,string $key,string $salt,int $iterations=BACKUP_ITERATIONS): array {
    if(!function_exists('gzencode')||!function_exists('openssl_encrypt'))fail('Bật extension zlib và openssl của PHP để sao lưu mã hóa.',503);
    $iv=random_bytes(12);$tag='';
    $cipher=openssl_encrypt(gzencode(json_encode($data,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR),6),'aes-256-gcm',$key,OPENSSL_RAW_DATA,$iv,$tag,'',16);
    if($cipher===false)fail('Không mã hóa được file sao lưu.',500);
    return ['format'=>BACKUP_ENC_FORMAT,'version'=>1,'created_at'=>stamp(),'kdf'=>'PBKDF2-SHA256','iterations'=>$iterations,'salt'=>base64_encode($salt),'cipher'=>'AES-256-GCM','compression'=>'gzip','iv'=>base64_encode($iv),'data'=>base64_encode($cipher.$tag)];
}
function backupIsSealed(mixed $d): bool {return is_array($d)&&($d['format']??null)===BACKUP_ENC_FORMAT;}
function backupOpen(array $e,mixed $password): array {
    $b64=fn($v)=>is_string($v)&&preg_match('~^[A-Za-z0-9+/]+={0,2}$~D',$v)?base64_decode($v,true):false;
    $salt=$b64($e['salt']??null);$iv=$b64($e['iv']??null);$body=$b64($e['data']??null);$iter=$e['iterations']??null;
    if(($e['version']??null)!==1||($e['kdf']??'')!=='PBKDF2-SHA256'||($e['cipher']??'')!=='AES-256-GCM'||($e['compression']??'')!=='gzip'||$salt===false||strlen($salt)<16||$iv===false||strlen($iv)!==12||$body===false||strlen($body)<17||!is_int($iter)||$iter<100000||$iter>2000000)fail('File sao lưu mã hóa không hợp lệ.');
    if(!is_string($password)||$password==='')fail('File này đã mã hóa: nhập mật khẩu sao lưu.');
    $plain=openssl_decrypt(substr($body,0,-16),'aes-256-gcm',backupDeriveKey($password,$salt,$iter),OPENSSL_RAW_DATA,$iv,substr($body,-16));
    if($plain===false)fail('Mật khẩu sao lưu không đúng, hoặc file bị hỏng.');
    $json=@gzdecode($plain,200*1024*1024);if($json===false)fail('File sao lưu mã hóa bị hỏng.');
    try{$data=json_decode($json,true,512,JSON_THROW_ON_ERROR);}catch(Throwable){fail('File sao lưu mã hóa bị hỏng.');}
    if(!is_array($data))fail('File sao lưu mã hóa bị hỏng.');
    return $data;
}
function restoreBackup(PDO $db,array $d): array {
    if (($d['format']??'')!=='family-customer-backup' || !in_array($d['version']??null,[1,2,3,4,5,6,7,8,9,10],true) || !is_array($d['tables']??null)) fail('File sao lưu khách hàng không hợp lệ.');
    // Lookup tables (statuses, invites, moves, codes, page settings) exist from backup v10.
    if($d['version']<10)foreach(['family_statuses','family_invites','member_moves','lookup_codes','lookup_settings','invite_mails','customer_reports','todos','gen_mails','family_followups'] as $t)$d['tables'][$t]=[];
    // invite_mails (0.23.0), customer_reports (0.28.0), todos (0.30.0), gen_mails (0.33.0, Tiện ích) and family_followups
    // (0.37.0, Family cần xử lý) joined version 10 later; earlier version-10 files simply have none.
    foreach(['invite_mails','customer_reports','todos','gen_mails','family_followups'] as $t)if(!array_key_exists($t,$d['tables']))$d['tables'][$t]=[];
    if(!array_key_exists('vault_trial',$d['tables']))$d['tables']['vault_trial']=[];
    if($d['version']<8&&!empty($d['tables']['new_purchase_history']))fail('Lịch sử mua mới cần sao lưu phiên bản 8.');
    if($d['version']<8)$d['tables']['new_purchase_history']=[];
    if($d['version']===1){$d['tables']['issues']=$d['tables']['issues']??[];$d['tables']['audit_events']=$d['tables']['audit_events']??[];}
    if($d['version']<6&&(!empty($d['tables']['vault_meta'])||!empty($d['tables']['vault_items'])))fail('Sao lưu chứa kho mã hóa cần định dạng phiên bản 6.');
    if($d['version']<6){$d['tables']['vault_meta']=[];$d['tables']['vault_items']=[];}
    if($d['version']<7)$d['tables']['vault_items']=array_map(fn($row)=>[...$row,'family_id'=>null],$d['tables']['vault_items']);
    try{$trialKey=false;foreach(($d['tables']['lookup_settings']??[]) as $r)if(is_array($r)&&($r['name']??null)==='trial_key'&&is_string($r['value']??null)&&strlen((string)base64_decode($r['value'],true))===32)$trialKey=true;vaultValidateBackup($d['tables']['vault_meta']??[], $d['tables']['vault_items']??[], $d['tables']['vault_trial'],$trialKey);}catch(Throwable $e){fail('Phần kho mã hóa trong sao lưu không hợp lệ.');}
    foreach(BACKUP_TABLES as $t) {if (!is_array($d['tables'][$t]??null) || !array_is_list($d['tables'][$t])) fail('File sao lưu thiếu bảng dữ liệu.');if (!in_array($t,['logs','audit_events','lookup_codes','lookup_settings'],true) && one($db,"SELECT COUNT(*) AS n FROM `$t`")['n']) fail('Chỉ khôi phục vào ứng dụng đang trống để không ghi đè dữ liệu hiện có.',409);}
    try {return transaction($db,function()use($db,$d){
        foreach(['lookup_codes','lookup_settings','lookup_sessions','lookup_attempts','vault_notes'] as $t)q($db,"DELETE FROM `$t`");

        foreach(BACKUP_TABLES as $t) {
            $columns=array_column(all($db,"SHOW COLUMNS FROM `$t`"),'Field');if(in_array($t,['logs','audit_events'],true)&&one($db,"SELECT COUNT(*) AS n FROM `$t`")['n'])$columns=array_values(array_filter($columns,fn($c)=>$c!=='id'));$sql="INSERT INTO `$t` (`".implode('`,`',$columns).'`) VALUES ('.implode(',',array_fill(0,count($columns),'?')).')';
            foreach($d['tables'][$t] as $row) {
                if (!is_array($row)) fail('Dữ liệu sao lưu sai định dạng.');
                if($d['version']<3)$row=[...($t==='families'?['trial_date'=>'']:($t==='issues'?['trial_date'=>'','reported_on'=>'']:[])),...$row];
                if($d['version']<4)$row=[...($t==='families'?['archived_at'=>'']:($t==='other_purchases'?['plan_months'=>0]:($t==='archived_customers'?['family_archive_id'=>null]:[]))),...$row];
                if($t==='other_purchases'&&$d['version']<9&&!array_key_exists('purchase_source',$row))$row['purchase_source']='';
                if($t==='family_invites')$row=['sent_at'=>'','retired_at'=>'','recipients'=>'',...$row];
                // Thống kê sửa/xóa (0.32.26): files made before have no deleted_at; their rows are all live.
                if(in_array($t,['renewal_history','new_purchase_history'],true))$row=['deleted_at'=>'',...$row];
                if($t==='invite_mails')$row=['auto_assign'=>0,...$row];
                if($t==='family_followups')$row=['hidden_at'=>'',...$row]; // 0.50.0 Family đã xử lý
                if($t==='family_statuses')$row=['notice'=>'','notice_at'=>'','notice_video'=>'','notice_link'=>'','notice_link_note'=>'',...$row];
                foreach($columns as $c) if (!array_key_exists($c,$row) || (!is_null($row[$c]) && !is_string($row[$c]) && !is_int($row[$c]) && !is_float($row[$c]))) fail('Dữ liệu sao lưu thiếu trường hoặc sai định dạng.');
                if($t==='other_purchases'&&(!is_string($row['purchase_source'])||preg_match_all('/./us',$row['purchase_source'])>200))fail('Nguồn mua trong sao lưu không hợp lệ.');
                if ($t==='archived_customers') {$saved=json_decode($row['snapshot'],true,512,JSON_THROW_ON_ERROR);if(!is_array($saved)||array_is_list($saved))fail('Hồ sơ lưu trữ trong sao lưu không hợp lệ.');if(($saved['record_type']??'')==='other_product'){if(!array_key_exists('purchase_source',$saved)){$saved['purchase_source']='';$row['snapshot']=json_encode($saved,JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR);}if(!is_string($saved['purchase_source'])||preg_match_all('/./us',$saved['purchase_source'])>200)fail('Nguồn mua trong hồ sơ lưu trữ không hợp lệ.');}}

                q($db,$sql,array_map(fn($c)=>$row[$c],$columns));
            }
        }
        q($db,'DELETE FROM vault_sessions');
        q($db,"INSERT IGNORE INTO lookup_settings(name,value) VALUES ('code_salt',?)",[bin2hex(random_bytes(32))]);
        return ['ok'=>true,'customers'=>count($d['tables']['members']),'families'=>count($d['tables']['families']),'other_products'=>count($d['tables']['other_purchases'])];
    });}catch(FamilyError $e){throw $e;}catch(Throwable $e){fail('Không thể khôi phục file này. Dữ liệu hiện có được giữ nguyên.');}
}
function saveProduct(PDO $db,?int $id,array $d): array {
    $old=$id?one($db,'SELECT * FROM other_purchases WHERE id=?',[$id]):null;if($id&&!$old)fail('Không tìm thấy sản phẩm đã bán.',404);$source=text(array_key_exists('purchase_source',$d)?$d['purchase_source']:($old['purchase_source']??''),200);
    $product=text($d['product']??'',100);if (!$product) fail('Nhập tên sản phẩm.');$name=text($d['customer_name']??'',200);$address=!empty($d['email'])?email($d['email']):'';if (!$name && !$address) fail('Nhập tên khách hoặc email khách.');
    $plan=integer($d['plan_months']??0,0,120,'Gói mua cần từ 1 đến 120 tháng hoặc để chưa đặt.');$joined=calendarDate($d['joined_at']??'');$expires=calendarDate($d['expires_at']??'');if(!$id&&!$expires&&$joined&&$plan)$expires=purchaseExpiry($joined,$plan);if ($joined && $expires && $expires<$joined) fail('Ngày hết hạn phải từ ngày mua trở đi.');$payment=$d['payment_status']??'unknown';if (!in_array($payment,['unknown','unpaid','partial','paid'],true)) fail('Trạng thái thanh toán không hợp lệ.');
    $v=[$product,$name,$address,text($d['contact']??''),$joined,$expires,$payment,integer($d['amount']??0,0,1000000000,'Số tiền từ 0 đến 1 tỷ VND.'),text($d['note']??''),$plan,$source];
    if ($id) {if (!one($db,'SELECT id FROM other_purchases WHERE id=?',[$id])) fail('Không tìm thấy sản phẩm đã bán.',404);q($db,'UPDATE other_purchases SET product=?,customer_name=?,email=?,contact=?,joined_at=?,expires_at=?,payment_status=?,amount=?,note=?,plan_months=?,purchase_source=? WHERE id=?',[...$v,$id]);logEntry($db,"Cá nhân: cập nhật sản phẩm khác #$id");return ['ok'=>true];}
    q($db,'INSERT INTO other_purchases(product,customer_name,email,contact,joined_at,expires_at,payment_status,amount,note,plan_months,purchase_source,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)',[...$v,stamp()]);$new=(int)$db->lastInsertId();logEntry($db,"Cá nhân: ghi nhận bán sản phẩm $product");return ['id'=>$new];
}
