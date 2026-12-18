<?php
declare(strict_types=1);
// Shared validators and mutations for HTTP forms and Sheet imports.
function saveFamilyRecord(PDO $db,?int $id,array $d): array {
$name=text($d['name']??'',200);if(!$name)fail('Tên không được để trống.');$service=$d['service']??'youtube';if(!in_array($service,['youtube','google_one','google_ai','other'],true))fail('Dịch vụ không hợp lệ.');$note=text($d['note']??'');
        return transaction($db,function()use($db,$id,$d,$name,$service,$note){
            $old=$id?one($db,'SELECT * FROM families WHERE id=?',[$id]):null;if($id&&(!$old||$old['archived_at']))fail('Không tìm thấy Family đang hoạt động.',404);$trial=calendarDate($d['trial_date']??$old['trial_date']??'');$address=!empty($d['manager_email'])?email($d['manager_email']):null;$manager=$address?one($db,'SELECT * FROM accounts WHERE email=?',[$address]):one($db,'SELECT * FROM accounts WHERE id=?',[(int)($d['manager_id']??0)]);
            if(!$manager&&$address){q($db,'INSERT INTO accounts(email,note,created_at) VALUES (?,?,?)',[$address,'',stamp()]);$manager=['id'=>(int)$db->lastInsertId(),'email'=>$address];}if(!$manager)fail('Nhập email quản lý Family hợp lệ.');
            if($id){if(one($db,'SELECT id FROM members WHERE family_id=? AND email=?',[$id,$manager['email']]))fail('Email quản lý trùng một khách trong nhóm.');q($db,'UPDATE families SET name=?,manager_id=?,service=?,note=?,trial_date=? WHERE id=?',[$name,$manager['id'],$service,$note,$trial,$id]);$oldMail=one($db,'SELECT email FROM accounts WHERE id=?',[$old['manager_id']])['email'];if($oldMail!==$manager['email']){q($db,'UPDATE vault_items SET family_id=NULL,revision=revision+1,updated_at=? WHERE family_id=?',[stamp(),$id]);}if($oldMail!==$manager['email'])logEntry($db,"Cá nhân: đổi mail Family #$id từ $oldMail sang {$manager['email']}");logEntry($db,"Cá nhân: sửa Family #$id");
              // Bù ngày cho khách (0.64.0): 0–365 days added to every customer's cycle in this Family.
              $raw=$d['bonus_days']??'';$extra=$raw===''||$raw===null?0:(is_int($raw)||(is_string($raw)&&preg_match('/^\d{1,3}$/',$raw))?(int)$raw:-1);if($extra<0||$extra>365)fail('Số ngày bù phải từ 0 đến 365.');
              $rawIds=$d['bonus_member_ids']??null;$picked=null;if($rawIds!==null){if(is_array($rawIds))$rawIds=implode(',',$rawIds);if(!is_string($rawIds)&&!is_int($rawIds))fail('Danh sách khách được bù không hợp lệ.');$picked=[];foreach(array_filter(explode(',',(string)$rawIds),fn($x)=>$x!=='') as $x){if(!preg_match('/^\d+$/',$x))fail('Danh sách khách được bù không hợp lệ.');$picked[]=(int)$x;}}
              if($extra&&$picked!==null&&!$picked)fail('Chọn ít nhất một khách để bù ngày.');
              $bonus=$extra?compensateFamily($db,$id,$extra,$picked):[];foreach($bonus as $m)logEntry($db,"Cá nhân: bù $extra ngày cho khách {$m['email']} ($name), hạn {$m['old_expires_at']} → {$m['expires_at']}");
              return ['ok'=>true,'bonus_days'=>$extra,'compensated'=>count($bonus)];}
            q($db,'INSERT INTO families(name,manager_id,service,note,created_at,trial_date) VALUES (?,?,?,?,?,?)',[$name,$manager['id'],$service,$note,stamp(),$trial]);$new=(int)$db->lastInsertId();logEntry($db,"Cá nhân: tạo Family $name");return ['id'=>$new];
        });
}
// Bù ngày cho khách (0.64.0): the purchase date and the end date both move on by the same days; customers without an
// end date are left alone.
function compensateFamily(PDO $db,int $familyId,int $days,?array $ids=null): array {
    $shift=fn(string $v)=>$v===''?$v:(new DateTimeImmutable($v.' 00:00:00',new DateTimeZone('UTC')))->modify("+$days days")->format('Y-m-d');$out=[];
    foreach(all($db,"SELECT id,email,joined_at,expires_at FROM members WHERE family_id=? AND expires_at!='' ORDER BY id",[$familyId]) as $m){if($ids!==null&&!in_array((int)$m['id'],$ids,true))continue;$expires=$shift((string)$m['expires_at']);q($db,'UPDATE members SET joined_at=?,expires_at=?,renewal_revision=renewal_revision+1 WHERE id=?',[$shift((string)$m['joined_at']),$expires,$m['id']]);$out[]=['email'=>$m['email'],'old_expires_at'=>$m['expires_at'],'expires_at'=>$expires];}
    return $out;
}
function saveMemberRecord(PDO $db,?int $id,array $d): array {
$v=memberValues($d);if(!$id&&!$v[4]&&$v[3]&&$v[8])$v[4]=purchaseExpiry($v[3],$v[8]);$old=$id?one($db,'SELECT * FROM members WHERE id=?',[$id]):null;if($id&&!$old)fail('Không tìm thấy khách.',404);
        $family=one($db,'SELECT f.*,a.email FROM families f JOIN accounts a ON a.id=f.manager_id WHERE f.id=?',[$old['family_id']??(int)($d['family_id']??0)]);if(!$family||$family['archived_at'])fail('Không tìm thấy Family đang hoạt động.');if($v[0]===$family['email'])fail('Email khách trùng tài khoản quản lý.');
        if($v[9]!=='invited'&&(!$old||$old['membership_status']==='invited')&&one($db,"SELECT COUNT(*) AS n FROM members WHERE family_id=? AND id!=? AND membership_status!='invited'",[$family['id'],$id??0])['n']>=5)fail('Family đã đủ 5 khách.');
        if($id){
            // Bảo lưu hạn (0.70.0): ticked → the end date is kept and the days left stop going down; unticked → the end date
            // becomes today + the days kept. While frozen, the end date in the form is not used.
            $frozen=!empty($d['frozen_at'])?calendarDate((string)$d['frozen_at']):'';$was=(string)($old['frozen_at']??'');
            if($frozen!==''){$end=$was!==''?(string)$old['expires_at']:$v[4];if(!$end)fail('Cần có Ngày hết hạn để bảo lưu hạn.');if($frozen>today())fail('Ngày bảo lưu không được sau hôm nay.');if($frozen>$end)fail('Khách đã hết hạn trước ngày bảo lưu.');$v[4]=$end;}
            elseif($was!=='')$v[4]=unfreezeExpiry($old);
            q($db,'UPDATE members SET email=?,customer_name=?,contact=?,joined_at=?,expires_at=?,payment_status=?,amount=?,note=?,plan_months=?,membership_status=?,frozen_at=?,renewal_revision=renewal_revision+1 WHERE id=?',[...$v,$frozen,$id]);
            if($frozen!==$was)logEntry($db,$frozen!==''?"Cá nhân: bảo lưu hạn khách #$id từ $frozen, giữ ".max(0,daysBetween($frozen,$v[4])).' ngày':"Cá nhân: bỏ bảo lưu hạn khách #$id, hạn mới {$v[4]}");
            recordNewPurchase($db,$id);logEntry($db,"Cá nhân: cập nhật khách #$id");return ['ok'=>true];}
        q($db,'INSERT INTO members(family_id,email,customer_name,contact,joined_at,expires_at,payment_status,amount,note,plan_months,membership_status) VALUES (?,?,?,?,?,?,?,?,?,?,?)',[$family['id'],...$v]);$new=(int)$db->lastInsertId();$assigned=function_exists('lookupAutoAssign')?array_values(array_filter(lookupAutoAssign($db,(int)$family['id']),fn($a)=>$a['email']===$v[0])):[];recordNewPurchase($db,$new);logEntry($db,"Cá nhân: thêm khách {$v[0]}");return ['id'=>$new,'assigned'=>$assigned];
}
