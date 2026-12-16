<?php
declare(strict_types=1);
const TRACKED_TABLES=['accounts','families','members','archived_customers','renewal_history','other_purchases','issues','new_purchase_history','family_statuses','family_invites','member_moves','customer_reports'];
function snapshot(PDO $db): array {return array_combine(TRACKED_TABLES,array_map(fn($t)=>all($db,"SELECT * FROM `$t` ORDER BY id"),TRACKED_TABLES));}
function beginAudit(PDO $db,string $action,string $actor='Cá nhân'): void {
    $db->beginTransaction();$GLOBALS['audit_scope']=['db'=>$db,'action'=>$action,'actor'=>$actor,'before'=>snapshot($db),'messages'=>[]];
}
function finishAudit(bool $success=true): void {
    $s=$GLOBALS['audit_scope']??null;if(!$s)return;unset($GLOBALS['audit_scope']);$db=$s['db'];
    if(!$success){if($db->inTransaction())$db->rollBack();return;}
    try{
        $after=snapshot($db);$changes=[];$identities=[];
        foreach(TRACKED_TABLES as $t){$beforeMap=array_column($s['before'][$t],null,'id');$afterMap=array_column($after[$t],null,'id');foreach(array_unique([...array_keys($beforeMap),...array_keys($afterMap)])as $id){$before=$beforeMap[$id]??null;$next=$afterMap[$id]??null;if($before!=$next){$changes[]=['table'=>$t,'id'=>$id,'before'=>$before,'after'=>$next];foreach([$before,$next]as $row)if($row){foreach(['email','subject_email','original_email','name','family_name']as $f)if(!empty($row[$f]))$identities[]=$row[$f];if($t==='families')foreach([...$s['before']['accounts'],...$after['accounts']]as $account)if($account['id']===$row['manager_id'])$identities[]=$account['email'];}}}}
        if($changes||$s['messages'])q($db,'INSERT INTO audit_events(action,actor,message,details,created_at) VALUES (?,?,?,?,?)',[$s['action'],$s['actor'],implode(' · ',[$s['action'],...array_unique($identities),...$s['messages']]),json_encode(['changes'=>$changes,'messages'=>$s['messages']],JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR),stamp()]);
        $db->commit();
    }catch(Throwable $e){if($db->inTransaction())$db->rollBack();throw $e;}
}
function auditAction(string $method,string $route): string {
    if(function_exists('lookupAuditAction')&&($lookup=lookupAuditAction($method,$route))!=='')return $lookup;
    if(preg_match('~^/api/journal/audit/\d+/undo$~D',$route))return 'Hoàn tác';
    if(preg_match('~^/api/renewal-history/\d+$~D',$route))return $method==='DELETE'?'Xóa lượt gia hạn':'Sửa lượt gia hạn';
    if(preg_match('~^/api/new-purchases/\d+$~D',$route))return $method==='DELETE'?'Xóa lượt mua mới':'Sửa lượt mua mới';
    if(preg_match('~^/api/members/\d+/payment$~D',$route))return 'Sửa thanh toán khách';
    $part=explode('/',$route)[2]??'';$label=['families'=>'Family','members'=>'khách','accounts'=>'email quản lý','other-products'=>'sản phẩm','issues'=>'lỗi','restore'=>'dữ liệu','archives'=>'khách lưu trữ','import'=>'CSV'][$part]??'dữ liệu';
    if($route==='/api/issues/order')return 'Sửa thứ tự lỗi';if(str_starts_with($route,'/api/other-products/import/'))return str_ends_with($route,'/confirm')?'Nhập sản phẩm từ Sheet':'Xem trước CSV sản phẩm';
    if(preg_match('~^/api/members/(\d+/)?transfer$~D',$route))return 'Chuyển Family';if($part==='archived-families')return $method==='DELETE'?'Xóa Family lưu trữ':'Khôi phục Family';if(str_contains($route,'/renewal'))return 'Gia hạn khách';if($part==='import')return str_ends_with($route,'commit')?'Nhập CSV':'Xem trước CSV';if($part==='restore')return 'Khôi phục dữ liệu';if($part==='archives')return $method==='DELETE'?'Xóa hồ sơ lưu trữ':'Khôi phục hồ sơ lưu trữ';if($part==='other-products'&&$method==='DELETE')return 'Lưu trữ sản phẩm';return (['POST'=>'Thêm','PATCH'=>'Sửa','DELETE'=>'Xóa'][$method]??'Tự động lưu trữ').' '.$label;
}
// Hoàn tác (0.68.0): put the rows of one journal entry back the way they were before it. Only for everyday actions whose
// changes stay inside the journaled tables, within 7 days, and only while every row still looks exactly as that action left it.
const UNDO_ACTIONS=['Thêm khách','Sửa khách','Xóa khách','Sửa thanh toán khách','Gia hạn khách','Sửa lượt gia hạn','Xóa lượt gia hạn','Sửa lượt mua mới','Xóa lượt mua mới','Chuyển Family','Sửa Family','Thêm lỗi','Sửa lỗi','Xóa lỗi','Khôi phục hồ sơ lưu trữ'];
const UNDO_TABLES=['families','members','archived_customers','renewal_history','other_purchases','issues','new_purchase_history','family_statuses','family_invites','member_moves','customer_reports'];
function undoSame(mixed $a,mixed $b): bool {return $a===null?$b===null:($b!==null&&(string)$a===(string)$b);}
function undoSameRow(?array $a,?array $b): bool {if(!$a||!$b)return !$a&&!$b;foreach(array_unique([...array_keys($a),...array_keys($b)]) as $k)if(!undoSame($a[$k]??null,$b[$k]??null))return false;return true;}
function undoState(string $action,string $actor,string $createdAt,?array $details): ?string {
    if(!empty($details['undone_at']))return 'done';$changes=is_array($details['changes']??null)?$details['changes']:[];
    if($actor!=='Cá nhân'||!in_array($action,UNDO_ACTIONS,true)||!$changes||count($changes)>300||time()-strtotime($createdAt)>7*86400)return null;
    foreach($changes as $c){if(!in_array($c['table']??'',UNDO_TABLES,true))return null;if(($c['table']??'')==='families'&&(!$c['before']||!$c['after']||!undoSame($c['before']['manager_id']??null,$c['after']['manager_id']??null)||!undoSame($c['before']['archived_at']??null,$c['after']['archived_at']??null)))return null;}
    return 'ok';
}
function undoAudit(PDO $db,int $id): array {
    $event=one($db,'SELECT * FROM audit_events WHERE id=?',[$id]);if(!$event)fail('Không tìm thấy nhật ký.',404);
    $details=json_decode((string)$event['details'],true);if(!is_array($details))fail('Nhật ký này không còn đủ dữ liệu để hoàn tác.');
    $state=undoState((string)$event['action'],(string)$event['actor'],(string)$event['created_at'],$details);
    if($state==='done')fail('Thao tác này đã được hoàn tác.',409);
    if($state!=='ok')fail("Không hoàn tác được «{$event['action']}»: chỉ hoàn tác được thao tác thường trong 7 ngày, không gồm đổi mail chủ, Kho hay lưu trữ Family.");
    $changes=$details['changes'];foreach($changes as $c)foreach([$c['before'],$c['after']] as $r)if($r)foreach(array_keys($r) as $k)if(!preg_match('/^[a-z_]+$/D',(string)$k))fail('Nhật ký này không còn đủ dữ liệu để hoàn tác.');
    $current=fn(array $c)=>one($db,"SELECT * FROM `{$c['table']}` WHERE id=?",[$c['id']])?:null;
    foreach($changes as $c)if(!undoSameRow($current($c),$c['after']))fail('Không hoàn tác được: dữ liệu của thao tác này đã được sửa tiếp sau đó. Xem Nhật ký các thao tác sau để sửa tay.',409);
    $counts=fn()=>array_combine(UNDO_TABLES,array_map(fn($t)=>(int)one($db,"SELECT COUNT(*) AS n FROM `$t`")['n'],UNDO_TABLES));$before=$counts();
    $order=array_values(array_filter(TRACKED_TABLES,fn($t)=>in_array($t,UNDO_TABLES,true)));
    foreach($order as $t)foreach($changes as $c)if($c['table']===$t&&$c['before']){$cols=array_keys($c['before']);
        if(!$c['after'])q($db,"INSERT INTO `$t`(`".implode('`,`',$cols).'`) VALUES ('.implode(',',array_fill(0,count($cols),'?')).')',array_values($c['before']));
        else{$cols=array_values(array_filter($cols,fn($k)=>$k!=='id'));q($db,"UPDATE `$t` SET ".implode(',',array_map(fn($k)=>"`$k`=?",$cols)).' WHERE id=?',[...array_map(fn($k)=>$c['before'][$k],$cols),$c['id']]);}}
    foreach(array_reverse($order) as $t)foreach($changes as $c)if($c['table']===$t&&!$c['before'])q($db,"DELETE FROM `$t` WHERE id=?",[$c['id']]);
    $after=$counts();foreach(UNDO_TABLES as $t){$expected=$before[$t]+count(array_filter($changes,fn($c)=>$c['table']===$t&&$c['before']&&!$c['after']))-count(array_filter($changes,fn($c)=>$c['table']===$t&&!$c['before']&&$c['after']));if($after[$t]!==$expected)fail('Không hoàn tác được: thao tác này có dữ liệu liên quan đã đổi sau đó. Dữ liệu chưa thay đổi.',409);}
    foreach($changes as $c)if(!undoSameRow($current($c),$c['before']))fail('Không hoàn tác được trọn vẹn. Dữ liệu chưa thay đổi.',409);
    q($db,'UPDATE audit_events SET details=? WHERE id=?',[json_encode([...$details,'undone_at'=>gmdate('c')],JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR),$id]);
    logEntry($db,"Hoàn tác «{$event['action']}» lúc {$event['created_at']}: ".count($changes).' thay đổi');
    return ['ok'=>true,'action'=>$event['action'],'changes'=>count($changes)];
}
function journal(PDO $db): array {
    $page=max(1,min(100000,(int)($_GET['page']??1)));$search=strtolower(text($_GET['search']??'',200));$pattern='%'.str_replace(['!','%','_'],['!!','!%','!_'],$search).'%';$category=$_GET['category']??'all';if($category==='')$category='all';
    if(!is_string($category)||!in_array($category,['all','create','edit','delete','renewal','transfer','restore','import','other'],true))fail('Loại thao tác không hợp lệ.');
    // Use the recorded action; legacy messages without an action stay in Other.
    // Category keys are ASCII identifiers. Binary comparison avoids collation
    // conflicts between UNION literals and PDO native bound parameters on MariaDB.
    $union="SELECT id,'audit' AS kind,action,actor,message,created_at,CASE WHEN action LIKE 'Xóa %' OR action LIKE 'Lưu trữ %' OR action LIKE 'Tự động lưu trữ%' THEN 'delete' WHEN action LIKE 'Sửa %' OR action='Đổi mật khẩu kho' THEN 'edit' WHEN action LIKE 'Thêm %' OR action='Tạo mật khẩu kho' THEN 'create' WHEN action LIKE 'Gia hạn %' THEN 'renewal' WHEN action='Chuyển Family' THEN 'transfer' WHEN action LIKE 'Khôi phục %' THEN 'restore' WHEN action LIKE 'Nhập %' OR action LIKE 'Xem trước CSV%' THEN 'import' ELSE 'other' END AS category FROM audit_events UNION ALL SELECT id,'log' AS kind,'Nhật ký cũ' AS action,'Cá nhân' AS actor,message,created_at,'other' AS category FROM logs";$where=" WHERE LOWER(message) LIKE LOWER(?) ESCAPE '!'".($category==='all'?'':' AND CAST(category AS BINARY)=CAST(? AS BINARY)');$values=$category==='all'?[$pattern]:[$pattern,$category];
    $total=one($db,"SELECT COUNT(*) AS n FROM ($union) j$where",$values)['n'];$offset=($page-1)*50;
    $entries=all($db,"SELECT * FROM ($union) j$where ORDER BY created_at DESC,id DESC LIMIT 50 OFFSET $offset",$values);
    foreach($entries as &$e)if($e['kind']==='audit'){$raw=(string)(one($db,'SELECT details FROM audit_events WHERE id=?',[$e['id']])['details']??'');$e=[...$e,...journalBrief($raw)];$parsed=json_decode($raw?:'{}',true);$e['undo']=undoState((string)$e['action'],(string)$e['actor'],(string)$e['created_at'],is_array($parsed)?$parsed:null);}unset($e);
    return ['entries'=>$entries,'total'=>$total,'page'=>$page,'page_size'=>50];
}
// Nhật ký gọn (0.67.0): the first changes of each entry (long texts cut) for one short line per change.
function journalBrief(string $raw): array {
    $data=json_decode($raw?:'{}',true);if(!is_array($data))return ['changes'=>[],'change_count'=>0];$all=is_array($data['changes']??null)?$data['changes']:[];
    $cut=fn($row)=>is_array($row)?array_map(fn($v)=>is_string($v)&&mb_strlen($v)>160?mb_substr($v,0,160).'…':$v,$row):$row;
    return ['changes'=>array_map(fn($c)=>['table'=>$c['table'],'id'=>$c['id'],'before'=>$cut($c['before']),'after'=>$cut($c['after'])],array_slice($all,0,30)),'change_count'=>count($all),'notes'=>is_array($data['messages']??null)?array_slice($data['messages'],0,5):null];
}
function journalEntry(PDO $db,string $kind,int $id): array {
    $table=$kind==='audit'?'audit_events':'logs';$row=one($db,"SELECT * FROM `$table` WHERE id=?",[$id]);if(!$row)fail('Không tìm thấy nhật ký.',404);return [...$row,'kind'=>$kind,'changes'=>$kind==='audit'?json_decode($row['details'],true,512,JSON_THROW_ON_ERROR)['changes']:[]];
}
