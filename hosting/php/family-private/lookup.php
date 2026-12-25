<?php
declare(strict_types=1);
// Tra cứu & chuyển nhóm: Family status for customers, invite link pools, bulk moves
// with one invite per customer, and the public lookup page (Gmail + personal code).
// Mirrors lookup.js of the Node build; tables come from lookup.sql via ensureLookupSchema().
const LOOKUP_FAMILY_STATUSES=['active','checking','scanned','disabled'];
const LOOKUP_PROBLEM_STATUSES=['checking','scanned','disabled'];
const LOOKUP_OPEN_STATES=['assigned','opened','failed'];
const LOOKUP_REPORT_REASONS=['twelve_months','invite_used','other_family','other'];
// What a customer can tell the shop from the lookup page while their group still looks fine.
const LOOKUP_PROBLEM_REASONS=['lost_premium'=>'Mất Premium hoặc hiện quảng cáo','left_family'=>'Bị đưa ra khỏi nhóm gia đình','other'=>'Lỗi khác'];
const LOOKUP_REPORT_VISIBLE_MS=259200000;
const LOOKUP_BACKUP_TABLES=['family_statuses','family_invites','member_moves','lookup_codes','lookup_settings','invite_mails','customer_reports','todos','gen_mails','family_followups'];
// Gen mail mời: random tag after "+" on the shop's Gmail, e.g. haihoangrr+k7p2qx@gmail.com.
const LOOKUP_INVITE_MAIL_ALPHABET='abcdefghjkmnpqrstuvwxyz23456789';
const LOOKUP_INVITE_MAIL_MAX=5;
// The shop Gmail that receives every invitation (the Apps Script mailbox).
const LOOKUP_INVITE_MAIL_INBOX='haihoangrr@gmail.com';
// Tiện ích → Gen mail mời: a short note (product, customer) per address.
const LOOKUP_GEN_MAIL_NOTE_MAX=100;
const LOOKUP_CODE_ALPHABET='ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const LOOKUP_SETTING_NAMES=['shop_name','contact_url','contact_label','help_text','short_domain','zalo_url','facebook_url'];
const LOOKUP_WINDOW_MS=900000,LOOKUP_EMAIL_LIMIT=8,LOOKUP_IP_LIMIT=40,LOOKUP_SESSION_MS=3600000,LOOKUP_MOVE_LIMIT=50;
const LOOKUP_STATUS_LABELS=['active'=>'Đang hoạt động','checking'=>'Đang kiểm tra','scanned'=>'Bị quét','disabled'=>'Bị vô hiệu hoá'];

function lookupNow(): string {return stamp();}
function lookupMs(): int {return (int)floor(microtime(true)*1000);}
function lookupInviteExpiry(string $sent): string {
    if(!preg_match('/^(\d{4})-(\d{2})-(\d{2})$/D',$sent,$p)||!checkdate((int)$p[2],(int)$p[3],(int)$p[1]))return '';
    return (new DateTimeImmutable($sent,new DateTimeZone('UTC')))->modify('+14 days')->format('Y-m-d');
}
// An invite is "used" once a customer joined with it, "assigned" while an open move still holds it
// for a customer who is in the target Family, otherwise it is ready to give out.
function lookupInviteHolder(array $refs): array {
    $joined=null;$open=null;
    foreach($refs as $r){if($r['state']==='joined')$joined=$r;elseif(in_array($r['state'],LOOKUP_OPEN_STATES,true)&&$r['member_family_id']!==null&&(int)$r['member_family_id']===(int)$r['to_family_id'])$open=$r;}
    if($joined)return ['state'=>'used','move'=>$joined];
    return $open?['state'=>'assigned','move'=>$open]:['state'=>'ready','move'=>null];
}
// A ready link the owner ticked as sent by hand is not handed out again.
function lookupInviteState(PDO $db,array $invite): string {if(($invite['retired_at']??'')!=='')return 'retired';$state=lookupInviteHolder(lookupInviteRefs($db,(int)$invite['id']))['state'];return $state==='ready'&&($invite['sent_at']??'')!==''?'sent':$state;}
function lookupInviteRefs(PDO $db,int $inviteId): array {
    return all($db,"SELECT mv.id,mv.state,mv.email,mv.customer_name,mv.to_family_id,mv.member_id,m.family_id AS member_family_id FROM member_moves mv LEFT JOIN members m ON m.id=mv.member_id WHERE mv.invite_id=? AND mv.state<>'cancelled' ORDER BY mv.id",[$inviteId]);
}
function lookupNormalizeCode(mixed $value): string {
    if(!is_string($value))return '';$code=strtoupper(preg_replace('/[\s-]/u','',$value)??'');
    return strlen($code)===6&&strspn($code,LOOKUP_CODE_ALPHABET)===6?$code:'';
}
// Same derivation as derivedCode() in lookup.js, so moving data between builds keeps every code.
function lookupDerivedCode(string $salt,string $address): string {
    $mac=hash_hmac('sha256',"family-lookup-code\0".$address,$salt,true);$code='';
    for($i=0;$i<6;$i++)$code.=LOOKUP_CODE_ALPHABET[ord($mac[$i])%strlen(LOOKUP_CODE_ALPHABET)];
    return $code;
}
function lookupGoogleUrl(string $value): bool {
    if(!preg_match('~^https://~i',$value))return false;$u=parse_url($value);if(!is_array($u)||strtolower($u['scheme']??'')!=='https'||isset($u['user'])||isset($u['pass'])||empty($u['host']))return false;
    $host=strtolower($u['host']);return $host==='google.com'||str_ends_with($host,'.google.com')||str_ends_with($host,'.googleapis.com')||$host==='g.co';
}
function lookupRevision(mixed $value,string $message='Dữ liệu đã thay đổi. Tải lại trang rồi thử lại.'): int {if(!is_int($value))fail($message);return $value;}
function lookupActiveFamily(PDO $db,mixed $id): array|false {
    if(!is_int($id)||$id<=0)return false;
    return one($db,"SELECT f.*,a.email AS manager_email FROM families f JOIN accounts a ON a.id=f.manager_id WHERE f.id=? AND f.archived_at=''",[$id]);
}
function lookupStatusRow(PDO $db,int $familyId): array {
    return one($db,'SELECT * FROM family_statuses WHERE family_id=?',[$familyId])?:['family_id'=>$familyId,'status'=>'active','note'=>'','updated_at'=>'','revision'=>0,'notice'=>'','notice_at'=>'','notice_video'=>'','notice_link'=>'','notice_link_note'=>''];
}

// Seller page (kiem-tra.html, for resellers' customers): answers carry no shop settings (name, contacts, short link).
function lookupShopFor(PDO $db): array|object {return ($_SERVER['HTTP_X_FAM_PAGE']??'')==='seller'?(object)[]:lookupSettings($db);}
function lookupSettings(PDO $db): array {
    $saved=array_column(all($db,'SELECT name,value FROM lookup_settings'),'value','name');$out=[];
    foreach(LOOKUP_SETTING_NAMES as $name)$out[$name]=(string)($saved[$name]??'');return $out;
}
function lookupContactUrl(mixed $value): string {
    $url=text($value,500);if($url==='')return '';$u=parse_url($url);
    if(!is_array($u)||!in_array(strtolower($u['scheme']??''),['http','https'],true)||empty($u['host'])||isset($u['user'])||isset($u['pass']))fail('Link liên hệ cần bắt đầu bằng https:// hoặc http://');
    return $url;
}
// A spare domain that redirects to this site, used only to build shorter customer links.
function lookupShortDomain(mixed $value): string {
    $raw=text(is_string($value)?$value:'',200);if($raw==='')return '';
    if(!preg_match('~^https?://~i',$raw))$raw='https://'.$raw;
    $u=parse_url($raw);$bad='Link ngắn không hợp lệ, ví dụ beeflix.vn hoặc beeflix.vn/haiytb';
    $path=rtrim($u['path']??'','/');
    if(!$u||!in_array(strtolower($u['scheme']??''),['https','http'],true)||isset($u['user'])||isset($u['pass'])||isset($u['query'])||isset($u['fragment'])||!preg_match('~^(/[A-Za-z0-9_-]{1,40})?$~D',$path)||!preg_match('/^[a-z0-9.-]+\.[a-z]{2,}$/iD',$u['host']??''))fail($bad);
    return strtolower($u['scheme']).'://'.strtolower($u['host']).(isset($u['port'])?':'.$u['port']:'').$path;
}
// Lời nhắn mẫu: the shop's own reusable messages, picked in Thông báo cho khách and Đổi trạng thái.
// One lookup_settings row per message (message_template:01…), never part of the public shop settings.
// A template holds the message and, for Lỗi ngoại lệ, a note and a link customers copy and a guide video:
// rows message_template:NN (text), …:NN:video, …:NN:link, …:NN:note, …:NN:name (label on the button).
const LOOKUP_TEMPLATE_FIELDS=['video'=>'video','link'=>'link','note'=>'link_note','name'=>'name'];
// Built-in guide videos a notice can use without uploading (shipped with the app).
const LOOKUP_BUILTIN_VIDEOS=['travel'=>'/api/lookup/guide-video/travel'];
function lookupVideoUrl(PDO $db,string $id): string {return LOOKUP_BUILTIN_VIDEOS[$id]??(lookupMediaReady($db,$id)?'/api/lookup/media/'.$id:'');}
function lookupMessageTemplates(PDO $db): array {
    $out=[];
    foreach(all($db,"SELECT name,value FROM lookup_settings WHERE name LIKE 'message_template:%' ORDER BY name") as $row){
        $parts=explode(':',$row['name']);$n=$parts[1]??'';$out[$n]??=['text'=>'','video'=>'','link'=>'','link_note'=>'','name'=>''];
        $out[$n][isset($parts[2])?(LOOKUP_TEMPLATE_FIELDS[$parts[2]]??'text'):'text']=$row['value'];
    }
    return array_values(array_map(fn($t)=>[...$t,'video'=>lookupVideoUrl($db,$t['video'])!==''?$t['video']:''],$out));
}
function lookupNoticeLink(mixed $value): string {
    $url=text($value,500);if($url==='')return '';$u=parse_url($url);
    if(!is_array($u)||!in_array(strtolower($u['scheme']??''),['http','https'],true)||empty($u['host'])||isset($u['user'])||isset($u['pass']))fail('Link cho khách cần bắt đầu bằng https:// hoặc http://');
    return $url;
}
function lookupNoticeParts(PDO $db,array $d): array {
    $video=is_string($d['video']??null)?$d['video']:'';if($video!==''&&lookupVideoUrl($db,$video)==='')fail('Video chưa tải xong hoặc đã bị xóa. Chọn lại video.');
    return ['text'=>text($d['text']??($d['notice']??''),1000),'video'=>$video,'link'=>lookupNoticeLink($d['link']??''),'link_note'=>text($d['link_note']??'',1000)];
}
function lookupSaveMessageTemplates(PDO $db,array $d): array {
    $in=$d['templates']??null;if(!is_array($in)||!array_is_list($in)||count($in)>20)fail('Tối đa 20 lời nhắn mẫu.');
    $list=array_values(array_filter(array_map(fn($t)=>[...lookupNoticeParts($db,is_array($t)?$t:['text'=>$t]),'name'=>is_array($t)?text($t['name']??'',60):''],$in),fn($t)=>$t['text']!==''||$t['video']!==''||$t['link']!==''||$t['link_note']!==''));
    return transaction($db,function()use($db,$list){
        q($db,"DELETE FROM lookup_settings WHERE name LIKE 'message_template:%'");
        foreach($list as $i=>$t){
            $n='message_template:'.str_pad((string)($i+1),2,'0',STR_PAD_LEFT);q($db,'INSERT INTO lookup_settings(name,value) VALUES (?,?)',[$n,$t['text']]);
            foreach(LOOKUP_TEMPLATE_FIELDS as $field=>$key)if($t[$key]!=='')q($db,'INSERT INTO lookup_settings(name,value) VALUES (?,?)',[$n.':'.$field,$t[$key]]);
        }
        logEntry($db,'Cá nhân: sửa lời nhắn mẫu ('.count($list).' mẫu)');return ['ok'=>true,'templates'=>$list];
    });
}
// Số tiền có sẵn: amounts the shop taps to fill a money field. One row 'amount_presets', comma-separated, smallest first.
const LOOKUP_AMOUNT_PRESETS_MAX=12;
function lookupAmountPresets(PDO $db): array {
    $row=one($db,"SELECT value FROM lookup_settings WHERE name='amount_presets'");if(!$row)return [];
    return array_values(array_filter(array_map('intval',explode(',',(string)$row['value'])),fn($n)=>$n>0));
}
function lookupSaveAmountPresets(PDO $db,array $d): array {
    $in=$d['amounts']??null;if(!is_array($in)||!array_is_list($in)||count($in)>LOOKUP_AMOUNT_PRESETS_MAX)fail('Tối đa '.LOOKUP_AMOUNT_PRESETS_MAX.' số tiền có sẵn.');
    $list=[];
    foreach($in as $v){$n=is_int($v)?$v:(is_string($v)&&preg_match('/^\d{1,10}$/D',$v)?(int)$v:null);if($n===null||$n<1||$n>1000000000)fail('Số tiền có sẵn cần là số nguyên từ 1 đến 1 tỷ đồng.');$list[$n]=$n;}
    $list=array_values($list);sort($list);
    return transaction($db,function()use($db,$list){
        q($db,"DELETE FROM lookup_settings WHERE name='amount_presets'");
        if($list)q($db,'INSERT INTO lookup_settings(name,value) VALUES (?,?)',['amount_presets',implode(',',$list)]);
        logEntry($db,'Cá nhân: sửa số tiền có sẵn ('.count($list).' số)');return ['ok'=>true,'amounts'=>$list];
    });
}
// ---- Video hướng dẫn: uploaded in base64 pieces of 768 KB, kept as family-private/media/<id>.video ----
const LOOKUP_MEDIA_MAX=83886080,LOOKUP_MEDIA_CHUNK=786432;
function lookupMediaPath(string $id,bool $part=false): string {return __DIR__.'/media/'.$id.($part?'.part':'.video');}
function lookupMediaId(mixed $id): ?string {return is_string($id)&&preg_match('/^[a-f0-9]{32}$/D',$id)?$id:null;}
function lookupMediaReady(PDO $db,mixed $id): bool {$id=lookupMediaId($id);return $id!==null&&(bool)one($db,'SELECT id FROM media WHERE id=? AND ready=1',[$id])&&is_file(lookupMediaPath($id));}
// Videos no notice or template uses are removed a day later (the shop may still be writing).
function lookupMediaCleanup(PDO $db): void {
    $used=array_flip(array_merge(array_column(all($db,"SELECT notice_video AS id FROM family_statuses WHERE notice_video<>''"),'id'),array_column(all($db,"SELECT value AS id FROM lookup_settings WHERE name LIKE 'message_template:%:video'"),'id')));
    foreach(all($db,'SELECT id FROM media WHERE created_at<?',[gmdate('Y-m-d\TH:i:s.000\Z',time()-86400)]) as $row)if(!isset($used[$row['id']])){@unlink(lookupMediaPath($row['id']));@unlink(lookupMediaPath($row['id'],true));q($db,'DELETE FROM media WHERE id=?',[$row['id']]);}
}
function lookupMediaRequest(PDO $db,string $route,string $method): void {
    if($method!=='POST')return;
    if($route==='/api/media'){
        $d=body();$name=text($d['name']??'',200)?:'video';$size=$d['size']??null;$type=strtolower(is_string($d['type']??null)?$d['type']:'');
        if(!is_int($size)||$size<=0)fail('File video trống.');
        if($size>LOOKUP_MEDIA_MAX)fail('Video tối đa 80 MB. Cắt ngắn hoặc giảm chất lượng rồi tải lại.');
        if(!preg_match('/\.(mp4|mov|m4v|webm)$/iD',$name)&&!preg_match('~^video/(mp4|quicktime|webm|x-m4v)$~D',$type))fail('Chỉ nhận video MP4, MOV hoặc WebM.');
        lookupMediaCleanup($db);if(!is_dir(__DIR__.'/media')&&!@mkdir(__DIR__.'/media',0755,true))fail('Không tạo được thư mục lưu video trên hosting.',500);
        $id=bin2hex(random_bytes(16));if(@file_put_contents(lookupMediaPath($id,true),'')===false)fail('Không ghi được video lên hosting.',500);
        q($db,'INSERT INTO media(id,name,mime,size,received,ready,created_at) VALUES (?,?,?,?,0,0,?)',[$id,$name,'',$size,lookupNow()]);
        reply(['id'=>$id,'chunk'=>LOOKUP_MEDIA_CHUNK],201);
    }
    if(preg_match('~^/api/media/([a-f0-9]{32})/(chunk|finish)$~D',$route,$p)){
        $row=one($db,'SELECT * FROM media WHERE id=? AND ready=0',[$p[1]]);if(!$row)fail('Không tìm thấy lượt tải video. Chọn lại file.',404);
        if($p[2]==='chunk'){
            $d=body(1200000);if(($d['offset']??null)!==(int)$row['received'])fail('Lượt tải bị lệch. Chọn lại file.',409);
            $bytes=base64_decode(is_string($d['data']??null)?$d['data']:'',true);
            if($bytes===false||$bytes===''||strlen($bytes)>LOOKUP_MEDIA_CHUNK||(int)$row['received']+strlen($bytes)>(int)$row['size'])fail('Phần video không hợp lệ.');
            if(@file_put_contents(lookupMediaPath($p[1],true),$bytes,FILE_APPEND|LOCK_EX)===false)fail('Không ghi được video lên hosting.',500);
            q($db,'UPDATE media SET received=? WHERE id=?',[(int)$row['received']+strlen($bytes),$p[1]]);reply(['ok'=>true,'received'=>(int)$row['received']+strlen($bytes)]);
        }
        if((int)$row['received']!==(int)$row['size'])fail('Video chưa tải xong.',409);
        $head=(string)@file_get_contents(lookupMediaPath($p[1],true),false,null,0,12);$webm=substr($head,0,4)==="\x1A\x45\xDF\xA3";$mp4=substr($head,4,4)==='ftyp';
        if(!$webm&&!$mp4){@unlink(lookupMediaPath($p[1],true));q($db,'DELETE FROM media WHERE id=?',[$p[1]]);fail('File không phải video MP4, MOV hoặc WebM.');}
        if(!@rename(lookupMediaPath($p[1],true),lookupMediaPath($p[1])))fail('Không lưu được video trên hosting.',500);
        q($db,'UPDATE media SET ready=1,mime=? WHERE id=?',[$webm?'video/webm':'video/mp4',$p[1]]);logEntry($db,'Cá nhân: tải video hướng dẫn '.$row['name']);
        reply(['ok'=>true,'id'=>$p[1],'name'=>$row['name'],'size'=>(int)$row['size'],'url'=>'/api/lookup/media/'.$p[1]]);
    }
}
// Public: the video of a notice, streamed with byte ranges (no database needed: only finished uploads exist as .video).
function lookupServeMedia(string $id): never {
    $file=lookupMediaPath($id);if(!is_file($file))fail('Không tìm thấy video.',404);
    $size=filesize($file);$start=0;$end=$size-1;$head=(string)@file_get_contents($file,false,null,0,4);
    if(preg_match('/^bytes=(\d*)-(\d*)$/D',(string)($_SERVER['HTTP_RANGE']??''),$m)&&($m[1]!==''||$m[2]!=='')){
        if($m[1]==='')$start=max(0,$size-(int)$m[2]);else{$start=(int)$m[1];if($m[2]!=='')$end=min($end,(int)$m[2]);}
        if($start>$end){http_response_code(416);header("Content-Range: bytes */$size");exit;}
        http_response_code(206);header("Content-Range: bytes $start-$end/$size");
    }
    while(ob_get_level())ob_end_clean();
    header('Content-Type: '.($head==="\x1A\x45\xDF\xA3"?'video/webm':'video/mp4'));header('Accept-Ranges: bytes');header('Content-Length: '.($end-$start+1));
    if(($_SERVER['REQUEST_METHOD']??'GET')==='HEAD')exit;
    $fp=fopen($file,'rb');fseek($fp,$start);$left=$end-$start+1;
    while($left>0&&!feof($fp)){$chunk=fread($fp,min(65536,$left));if($chunk===false)break;echo $chunk;flush();$left-=strlen($chunk);}
    fclose($fp);exit;
}
function lookupSaveSettings(PDO $db,array $d): array {
    $values=['shop_name'=>text($d['shop_name']??'',100),'contact_url'=>lookupContactUrl($d['contact_url']??''),'contact_label'=>text($d['contact_label']??'',60),'help_text'=>text($d['help_text']??'',500),'short_domain'=>lookupShortDomain($d['short_domain']??''),'zalo_url'=>lookupContactUrl($d['zalo_url']??''),'facebook_url'=>lookupContactUrl($d['facebook_url']??'')];
    return transaction($db,function()use($db,$values){
        foreach($values as $name=>$value){if(one($db,'SELECT id FROM lookup_settings WHERE name=?',[$name]))q($db,'UPDATE lookup_settings SET value=? WHERE name=?',[$value,$name]);else q($db,'INSERT INTO lookup_settings(name,value) VALUES (?,?)',[$name,$value]);}
        logEntry($db,'Cá nhân: sửa thông tin trang tra cứu');return ['ok'=>true,'settings'=>lookupSettings($db)];
    });
}
function lookupSalt(PDO $db): string {
    $row=one($db,"SELECT value FROM lookup_settings WHERE name='code_salt'");
    if($row&&preg_match('/^[a-f0-9]{64}$/D',$row['value']))return $row['value'];
    // Normally created by ensureLookupSchema(); recreate rather than lock the admin out if it went missing.
    $value=bin2hex(random_bytes(32));
    if($row)q($db,"UPDATE lookup_settings SET value=? WHERE name='code_salt'",[$value]);else q($db,"INSERT INTO lookup_settings(name,value) VALUES ('code_salt',?)",[$value]);
    return $value;
}
function lookupCodeFor(PDO $db,string $address,?string $salt=null): string {
    $row=one($db,'SELECT code FROM lookup_codes WHERE email=?',[$address]);return $row?$row['code']:lookupDerivedCode($salt??lookupSalt($db),$address);
}
function lookupNewCode(): string {$code='';for($i=0;$i<6;$i++)$code.=LOOKUP_CODE_ALPHABET[random_int(0,strlen(LOOKUP_CODE_ALPHABET)-1)];return $code;}
function lookupRotateCode(PDO $db,array $d): array {
    $address=email($d['email']??'');
    if(!one($db,"SELECT m.id FROM members m JOIN families f ON f.id=m.family_id WHERE m.email=? AND f.archived_at=''",[$address]))fail('Không tìm thấy khách đang hoạt động với Gmail này.',404);
    return transaction($db,function()use($db,$address){
        $code=lookupNewCode();while($code===lookupCodeFor($db,$address))$code=lookupNewCode();
        if(one($db,'SELECT id FROM lookup_codes WHERE email=?',[$address]))q($db,'UPDATE lookup_codes SET code=?,created_at=? WHERE email=?',[$code,lookupNow(),$address]);
        else q($db,'INSERT INTO lookup_codes(email,code,created_at) VALUES (?,?,?)',[$address,$code,lookupNow()]);
        q($db,'DELETE FROM lookup_sessions WHERE email=?',[$address]);
        logEntry($db,"Cá nhân: đổi mã tra cứu của $address");return ['ok'=>true,'email'=>$address,'code'=>$code];
    });
}

// Fix lỗi drives the status customers see: reporting the owner Gmail marks an active Family
// "Bị quét"; completing the case (or keeping the mail) puts it back to "Đang hoạt động".
function lookupIssueStatus(PDO $db,int $familyId,string $event): void {
    $f=lookupActiveFamily($db,$familyId);if(!$f)return;
    if($event==='reported')lookupCloseReports($db,$f);
    $old=one($db,'SELECT * FROM family_statuses WHERE family_id=?',[$f['id']]);$current=$old['status']??'active';
    if($event==='reported'?$current!=='active':$current==='active')return;
    $next=$event==='reported'?'scanned':'active';$note='';
    if($old)q($db,'UPDATE family_statuses SET status=?,note=?,updated_at=?,revision=revision+1 WHERE family_id=?',[$next,$note,lookupNow(),$f['id']]);
    else q($db,'INSERT INTO family_statuses(family_id,status,note,updated_at,revision) VALUES (?,?,?,?,1)',[$f['id'],$next,$note,lookupNow()]);
    logEntry($db,'Tự động: đặt trạng thái '.$f['name'].' là '.LOOKUP_STATUS_LABELS[$next].($event==='reported'?' khi báo lỗi mail quản lý':' khi hoàn tất Fix lỗi'));
}
// Đã fix · Đổi sang mail mới on the owner keeps the same Family record: every customer has to
// accept the new owner's invitation, so they become "Đã mời, chưa vào" and get a fresh link on
// lookup. Links and Gen mail made before the case was reported belong to the old owner's group:
// the links are retired (kept, so Lấy link mời never imports them again) and the addresses go.
// A prepared Family of the new owner (donor) hands over its links and addresses.
function lookupOwnerReplaced(PDO $db,int $familyId,string $since,?int $donorId,int $count): ?array {
    $f=lookupActiveFamily($db,$familyId);if(!$f)return null;$time=lookupNow();
    $retired=q($db,"UPDATE family_invites SET retired_at=?,revision=revision+1,updated_at=? WHERE family_id=? AND retired_at='' AND created_at<?",[$time,$time,$f['id'],$since])->rowCount();
    q($db,'DELETE FROM invite_mails WHERE family_id=? AND created_at<?',[$f['id'],$since]);
    if($donorId){q($db,'UPDATE family_invites SET family_id=?,revision=revision+1,updated_at=? WHERE family_id=?',[$f['id'],$time,$donorId]);q($db,'UPDATE invite_mails SET family_id=? WHERE family_id=?',[$f['id'],$donorId]);}
    foreach(all($db,"SELECT mv.id,mv.state FROM member_moves mv JOIN members m ON m.id=mv.member_id WHERE mv.to_family_id=? AND m.family_id=? AND mv.state<>'cancelled' AND mv.dismissed_at=''",[$f['id'],$f['id']]) as $mv){
        if(in_array($mv['state'],LOOKUP_OPEN_STATES,true))q($db,"UPDATE member_moves SET state='cancelled',updated_at=?,revision=revision+1 WHERE id=?",[$time,$mv['id']]);
        else q($db,'UPDATE member_moves SET dismissed_at=?,updated_at=?,revision=revision+1 WHERE id=?',[$time,$time,$mv['id']]);
    }
    // Customers keep their member status; each one waits for a link of the new owner's group.
    $status=lookupStatusRow($db,(int)$f['id']);$problem=in_array($status['status'],LOOKUP_PROBLEM_STATUSES,true);
    $members=all($db,'SELECT * FROM members WHERE family_id=? ORDER BY id',[$f['id']]);
    // "Đã mời, chưa vào" customers are handled like a normal Family: they do not wait for a link.
    $waiting=array_values(array_filter($members,fn($m)=>$m['membership_status']!=='invited'));
    foreach($waiting as $m)lookupAwaitLink($db,$m,$f,null,$f['name'],$problem?$status['status']:'scanned',$problem?$status['note']:'');
    logEntry($db,"Tự động: {$f['name']} đổi chủ sang {$f['manager_email']}: ".count($waiting)." khách chờ link vào nhóm mới".($retired?", bỏ $retired link của chủ cũ":''));
    // Gen mail kept here was made after the report, for the new owner's group: its links go to the customers.
    q($db,'UPDATE invite_mails SET auto_assign=2 WHERE family_id=?',[$f['id']]);
    $mails=$count?lookupGenerateInviteMails($db,(int)$f['id'],['count'=>$count]):null;
    lookupAutoAssign($db,(int)$f['id']);
    return ['waiting'=>count($waiting),'retired'=>$retired,'invite_mails'=>$mails];
}
function lookupInviteMailBase(string $address): string {
    $at=strrpos($address,'@');if($at===false||$at===0)return '';$local=explode('+',substr($address,0,$at))[0];return $local===''?'':$local.substr($address,$at);
}
// Every generated address is remembered (Gen mail mời of a Family and of Tiện ích), so a tag is
// never handed out twice, and no address collides with a label already in an invite pool.
function lookupFreshInviteMails(PDO $db,string $base,int $count): array {
    $taken=array_fill_keys(array_column(all($db,'SELECT email FROM invite_mails'),'email'),true);foreach(all($db,'SELECT label FROM family_invites') as $r)$taken[strtolower($r['label'])]=true;
    foreach(all($db,'SELECT email FROM gen_mails') as $r)$taken[$r['email']]=true;
    $at=strrpos($base,'@');$mails=[];
    while(count($mails)<$count){
        $tag='';for($i=0;$i<6;$i++)$tag.=LOOKUP_INVITE_MAIL_ALPHABET[random_int(0,strlen(LOOKUP_INVITE_MAIL_ALPHABET)-1)];
        $address=substr($base,0,$at).'+'.$tag.substr($base,$at);if(isset($taken[$address]))continue;$taken[$address]=true;$mails[]=$address;
    }
    return $mails;
}
function lookupGenerateInviteMails(PDO $db,int $familyId,array $d): array {
    $f=lookupActiveFamily($db,$familyId);if(!$f)fail('Không tìm thấy Family đang hoạt động.',404);
    $count=$d['count']??null;if(!is_int($count)||$count<1||$count>LOOKUP_INVITE_MAIL_MAX)fail('Chọn từ 1 đến 5 mail mời.');
    $base=($d['base_email']??'')!==''?lookupInviteMailBase(email($d['base_email'])):LOOKUP_INVITE_MAIL_INBOX;if($base==='')fail('Gmail nhận lời mời không hợp lệ.');
    if($base===lookupInviteMailBase($f['manager_email']))fail('Gmail nhận lời mời phải khác mail chủ của Family này.');
    return transaction($db,function()use($db,$f,$count,$base){
        $mails=lookupFreshInviteMails($db,$base,$count);
        // Links of Gen mail go by themselves only to customers known to need one: waiting for a link
        // (after Đổi Gmail chủ / Cho khách vào) or Mua mới. Customers already in the group are never touched.
        $needing=array_values(array_filter(lookupLinkTargets($db,(int)$f['id']),fn($t)=>$t['rank']<=1));$mode=2;
        $autoMails=array_fill_keys(array_column(all($db,'SELECT email FROM invite_mails WHERE family_id=? AND auto_assign>0',[$f['id']]),'email'),true);
        $pooled=count(array_filter(lookupReadyLinks($db,(int)$f['id']),fn($i)=>isset($autoMails[strtolower($i['label'])])));
        $time=lookupNow();foreach($mails as $address)q($db,'INSERT INTO invite_mails(family_id,email,created_at,auto_assign) VALUES (?,?,?,?)',[$f['id'],$address,$time,$mode]);
        logEntry($db,"Cá nhân: tạo $count mail mời cho {$f['name']}: ".implode(', ',$mails));
        $targets=array_map(fn($t)=>['email'=>$t['member']['email'],'name'=>$t['member']['customer_name']],array_slice($needing,$pooled,$count));
        return ['ok'=>true,'family_id'=>(int)$f['id'],'family_name'=>$f['name'],'base_email'=>$base,'mails'=>$mails,'auto_assign'=>$mode>0,'auto_mode'=>$mode,'targets'=>$targets];
    });
}

// Tiện ích → Gen mail mời: + addresses on the shop Gmail that belong to no Family, for invitations of
// other products (Google One, Google AI…). Lấy link mời keeps their links on that page; they never
// enter a Family's link pool and are never handed to a customer by the website.
function lookupGenMails(PDO $db): array {
    return array_map(fn($r)=>[...$r,'id'=>(int)$r['id']],all($db,"SELECT id,email,note,url,sent_on,invited_by,found_at,created_at FROM gen_mails WHERE deleted_at='' ORDER BY id DESC LIMIT 300"));
}
function lookupGenerateGenMails(PDO $db,array $d): array {
    $count=$d['count']??null;if(!is_int($count)||$count<1||$count>LOOKUP_INVITE_MAIL_MAX)fail('Chọn từ 1 đến 5 mail mời.');
    $note=text($d['note']??'',LOOKUP_GEN_MAIL_NOTE_MAX);
    return transaction($db,function()use($db,$count,$note){
        $mails=lookupFreshInviteMails($db,LOOKUP_INVITE_MAIL_INBOX,$count);$time=lookupNow();
        foreach($mails as $address)q($db,'INSERT INTO gen_mails(email,note,created_at) VALUES (?,?,?)',[$address,$note,$time]);
        logEntry($db,"Cá nhân: tạo $count mail mời ở Tiện ích".($note!==''?" ($note)":'').': '.implode(', ',$mails));
        return ['ok'=>true,'base_email'=>LOOKUP_INVITE_MAIL_INBOX,'mails'=>$mails,'note'=>$note];
    });
}
function lookupLiveGenMail(PDO $db,int $id): array {
    $r=one($db,"SELECT * FROM gen_mails WHERE id=? AND deleted_at=''",[$id]);if(!$r)fail('Mail mời đã thay đổi. Tải lại trang rồi thử lại.',404);return $r;
}
function lookupSaveGenMailNote(PDO $db,int $id,array $d): array {
    $r=lookupLiveGenMail($db,$id);$note=text($d['note']??'',LOOKUP_GEN_MAIL_NOTE_MAX);
    if($note!==$r['note']){q($db,'UPDATE gen_mails SET note=? WHERE id=?',[$note,$id]);logEntry($db,"Cá nhân: sửa ghi chú mail mời {$r['email']}: ".($note!==''?$note:'(trống)'));}
    return ['ok'=>true,'note'=>$note];
}
// The row stays (hidden), so the address is never made again and Lấy link mời does not file its
// invitation into a Family.
function lookupDeleteGenMail(PDO $db,int $id): array {
    $r=lookupLiveGenMail($db,$id);q($db,'UPDATE gen_mails SET deleted_at=? WHERE id=?',[lookupNow(),$id]);
    logEntry($db,"Cá nhân: xóa mail mời {$r['email']} ở Tiện ích");
    return ['ok'=>true];
}

// Thông báo cho khách: free text for one Family, shown on top of its customers' lookup page until
// the shop clears it. Independent of the status note, which Fix lỗi rewrites by itself.
function lookupSaveNotice(PDO $db,int $familyId,array $d): array {
    $f=lookupActiveFamily($db,$familyId);if(!$f)fail('Không tìm thấy Family đang hoạt động.',404);
    // Lỗi ngoại lệ = the notice carries a note and/or a link for customers to copy and/or a guide video.
    $p=lookupNoticeParts($db,$d);$set=$p['text']!==''||$p['video']!==''||$p['link']!==''||$p['link_note']!=='';$at=$set?lookupNow():'';
    $values=[$p['text'],$at,$p['video'],$p['link'],$p['link_note']];$extra=$p['video']!==''||$p['link']!==''||$p['link_note']!=='';
    if(one($db,'SELECT id FROM family_statuses WHERE family_id=?',[$f['id']]))q($db,'UPDATE family_statuses SET notice=?,notice_at=?,notice_video=?,notice_link=?,notice_link_note=?,revision=revision+1 WHERE family_id=?',[...$values,$f['id']]);
    else q($db,"INSERT INTO family_statuses(family_id,status,note,updated_at,revision,notice,notice_at,notice_video,notice_link,notice_link_note) VALUES (?,'active','',?,1,?,?,?,?,?)",[$f['id'],lookupNow(),...$values]);
    logEntry($db,'Cá nhân: '.($set?'đặt':'gỡ')." thông báo cho khách {$f['name']}".($extra?' (lỗi ngoại lệ'.($p['video']!==''?', kèm video':'').')':''));
    return ['ok'=>true,'notice'=>$p['text'],'notice_at'=>$at,'notice_video'=>$p['video'],'notice_link'=>$p['link'],'notice_link_note'=>$p['link_note']];
}
function lookupSaveStatus(PDO $db,int $familyId,array $d): array {
    $f=lookupActiveFamily($db,$familyId);if(!$f)fail('Không tìm thấy Family đang hoạt động.',404);
    $status=$d['status']??null;if(!in_array($status,LOOKUP_FAMILY_STATUSES,true))fail('Trạng thái nhóm không hợp lệ.');
    $note=text($d['note']??'',1000);$expected=lookupRevision($d['revision']??null,'Thiếu phiên bản trạng thái. Tải lại trang.');
    $old=one($db,'SELECT * FROM family_statuses WHERE family_id=?',[$f['id']]);
    if((int)($old['revision']??0)!==$expected)fail('Trạng thái nhóm vừa được sửa ở nơi khác. Tải lại rồi thử lại.',409);
    if($old)q($db,'UPDATE family_statuses SET status=?,note=?,updated_at=?,revision=revision+1 WHERE family_id=?',[$status,$note,lookupNow(),$f['id']]);
    else q($db,'INSERT INTO family_statuses(family_id,status,note,updated_at,revision) VALUES (?,?,?,?,1)',[$f['id'],$status,$note,lookupNow()]);
    logEntry($db,"Cá nhân: đặt trạng thái {$f['name']} là ".LOOKUP_STATUS_LABELS[$status]);
    if(in_array($status,LOOKUP_PROBLEM_STATUSES,true))lookupCloseReports($db,$f);
    return ['ok'=>true];
}

// ---- Khách báo mất Premium ----
// A customer whose group still shows as working can tell the shop; the report shows on the
// customer page as received, in Fix lỗi for the shop, and on Telegram when it is set up.
// Once the shop marks the Family as having an incident, its open reports are closed.
function lookupLatestReport(PDO $db,int $memberId): ?array {
    $r=one($db,'SELECT * FROM customer_reports WHERE member_id=? ORDER BY id DESC LIMIT 1',[$memberId]);
    if(!$r||($r['handled_at']!==''&&lookupMs()-(int)(strtotime($r['handled_at'])*1000)>LOOKUP_REPORT_VISIBLE_MS))return null;
    return ['id'=>(int)$r['id'],'state'=>$r['handled_at']!==''?'handled':'open','reason'=>$r['reason'],'created_at'=>$r['created_at'],'handled_at'=>$r['handled_at'],'handled_note'=>$r['handled_note']];
}
function lookupCloseReports(PDO $db,array $f): void {
    $changed=q($db,"UPDATE customer_reports SET handled_at=?,handled_note='',revision=revision+1 WHERE family_id=? AND handled_at=''",[lookupNow(),$f['id']])->rowCount();
    if($changed)logEntry($db,"Tự động: ghi nhận $changed báo lỗi của khách ở {$f['name']} khi Family có sự cố");
}
function lookupOrigin(): string {
    $host=(string)($_SERVER['HTTP_HOST']??'');if($host===''||!preg_match('/^[A-Za-z0-9.:-]+$/D',$host))return '';
    return ((!empty($_SERVER['HTTPS'])&&$_SERVER['HTTPS']!=='off')||($_SERVER['HTTP_X_FORWARDED_PROTO']??'')==='https'?'https':'http').'://'.$host;
}
function lookupCustomerProblem(PDO $db,string $address,array $d): array {
    $id=$d['member']??null;$m=is_int($id)?one($db,"SELECT m.*,f.name AS family_name FROM members m JOIN families f ON f.id=m.family_id WHERE m.id=? AND m.email=? AND f.archived_at=''",[$id,$address]):null;
    if(!$m)fail('Không tìm thấy nhóm này của bạn. Tải lại trang.',404);
    $reason=$d['reason']??null;if(!is_string($reason)||!isset(LOOKUP_PROBLEM_REASONS[$reason]))fail('Chọn lỗi bạn đang gặp.');
    if(in_array(lookupStatusRow($db,(int)$m['family_id'])['status'],LOOKUP_PROBLEM_STATUSES,true))fail('Shop đã biết nhóm đang gặp sự cố và đang xử lý. Tải lại trang để xem tiến trình.',409);
    if(one($db,"SELECT id FROM customer_reports WHERE member_id=? AND handled_at=''",[$m['id']]))fail('Shop đã nhận báo lỗi của bạn và đang kiểm tra.',409);
    $note=text($d['note']??'',500);
    q($db,'INSERT INTO customer_reports(member_id,email,family_id,family_name,reason,note,created_at) VALUES (?,?,?,?,?,?,?)',[$m['id'],$address,$m['family_id'],$m['family_name'],$reason,$note,lookupNow()]);
    $open=(int)one($db,"SELECT COUNT(*) AS n FROM customer_reports WHERE family_id=? AND handled_at=''",[$m['family_id']])['n'];$f=lookupActiveFamily($db,(int)$m['family_id']);
    logEntry($db,"Khách $address báo ".LOOKUP_PROBLEM_REASONS[$reason]." ở {$m['family_name']}".($note!==''?" · $note":''));
    $origin=lookupOrigin();
    lookupTelegramNotify($db,implode("\n",array_filter(['🔔 Khách báo mất Premium',"Gmail: $address","Family: {$m['family_name']} ({$f['manager_email']})",'Lỗi: '.LOOKUP_PROBLEM_REASONS[$reason],$note!==''?"Ghi chú: $note":'',$open>1?"Family này đang có $open khách báo lỗi.":'',$origin!==''?"Mở Fix lỗi: $origin/#issues":''])));
    return lookupResult($db,$address);
}
function lookupHandleReport(PDO $db,int $id,array $d): array {
    $r=one($db,'SELECT * FROM customer_reports WHERE id=?',[$id]);if(!$r)fail('Không tìm thấy báo lỗi của khách.',404);
    if(lookupRevision($d['revision']??null)!==(int)$r['revision'])fail('Báo lỗi vừa được cập nhật. Tải lại rồi thử lại.',409);
    if($r['handled_at']!=='')fail('Báo lỗi này đã được xử lý.',409);
    $note=text($d['note']??'',500);
    q($db,'UPDATE customer_reports SET handled_at=?,handled_note=?,revision=revision+1 WHERE id=?',[lookupNow(),$note,$r['id']]);
    logEntry($db,"Cá nhân: đã xử lý báo lỗi của {$r['email']} ở {$r['family_name']}".($note!==''?" · $note":''));
    return ['ok'=>true];
}

// ---- Thông báo Telegram ----
// The bot token stays on the server: the admin page only sees whether it is set and where it sends.
function lookupStored(PDO $db,string $name): string {return (string)(one($db,'SELECT value FROM lookup_settings WHERE name=?',[$name])['value']??'');}
function lookupStore(PDO $db,string $name,string $value): void {
    if(one($db,'SELECT id FROM lookup_settings WHERE name=?',[$name]))q($db,'UPDATE lookup_settings SET value=? WHERE name=?',[$value,$name]);else q($db,'INSERT INTO lookup_settings(name,value) VALUES (?,?)',[$name,$value]);
}
function lookupTelegramCall(string $token,string $method,array $params=[]): mixed {
    $url="https://api.telegram.org/bot$token/$method";$body=json_encode((object)$params,JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR);
    if(isset($GLOBALS['family_telegram_transport'])&&is_callable($GLOBALS['family_telegram_transport'])){[$status,$raw]=($GLOBALS['family_telegram_transport'])($method,$params,$token);}
    else{
        if(!function_exists('curl_init'))fail('Bật extension cURL của PHP để gửi Telegram.',503);
        $ch=curl_init($url);curl_setopt_array($ch,[CURLOPT_POST=>true,CURLOPT_POSTFIELDS=>$body,CURLOPT_HTTPHEADER=>['Content-Type: application/json'],CURLOPT_RETURNTRANSFER=>true,CURLOPT_CONNECTTIMEOUT=>4,CURLOPT_TIMEOUT=>8]);
        $raw=curl_exec($ch);$status=(int)curl_getinfo($ch,CURLINFO_RESPONSE_CODE);curl_close($ch);
        if($raw===false)fail('Không kết nối được Telegram. Kiểm tra mạng rồi thử lại.',502);
    }
    $value=json_decode((string)$raw,true);
    if(!is_array($value)||empty($value['ok']))fail(in_array($status,[401,404],true)?'Mã bot không đúng. Copy lại mã @BotFather gửi bạn.':'Telegram báo lỗi: '.(is_array($value)&&isset($value['description'])?(string)$value['description']:$status),502);
    return $value['result']??null;
}
function lookupTelegramState(PDO $db): array {
    $on=lookupStored($db,'telegram_token')!==''&&lookupStored($db,'telegram_chat')!=='';
    return ['enabled'=>$on,'bot'=>$on?lookupStored($db,'telegram_bot'):'','chat'=>$on?lookupStored($db,'telegram_chat_title'):''];
}
// A failed notification never blocks the customer's report.
function lookupTelegramNotify(PDO $db,string $message): void {
    $token=lookupStored($db,'telegram_token');$chat=lookupStored($db,'telegram_chat');if($token===''||$chat==='')return;
    try{lookupTelegramCall($token,'sendMessage',['chat_id'=>$chat,'text'=>$message,'disable_web_page_preview'=>true]);}catch(Throwable $e){error_log('Telegram notification failed.');}
}
// Connect: check the token, take the chat of the latest message sent to the bot (/start), send a test.
function lookupConnectTelegram(PDO $db,array $d): array {
    $token=is_string($d['token']??null)&&trim($d['token'])!==''?trim($d['token']):lookupStored($db,'telegram_token');
    if(!preg_match('/^\d{5,15}:[A-Za-z0-9_-]{30,80}$/D',$token))fail('Dán mã bot @BotFather gửi bạn, dạng 123456789:AAE…');
    $bot=lookupTelegramCall($token,'getMe');$updates=lookupTelegramCall($token,'getUpdates',['limit'=>100]);$chat=null;
    foreach(array_reverse(is_array($updates)?$updates:[]) as $u){$c=$u['message']['chat']??$u['my_chat_member']['chat']??null;if(is_array($c)&&isset($c['id'])){$chat=$c;break;}}
    if(!$chat)fail('Mở Telegram, tìm @'.($bot['username']??'bot').', bấm Bắt đầu (Start), rồi bấm lại nút này.',409);
    $title=(string)($chat['title']??trim(($chat['first_name']??'').' '.($chat['last_name']??'')));if($title==='')$title=(string)($chat['username']??$chat['id']);
    $shop=lookupSettings($db)['shop_name']?:'trang tra cứu';
    lookupTelegramCall($token,'sendMessage',['chat_id'=>$chat['id'],'text'=>"✅ Đã bật thông báo cho $shop. Khi khách báo mất Premium, tin sẽ gửi về đây."]);
    return transaction($db,function()use($db,$token,$chat,$bot,$title){
        lookupStore($db,'telegram_token',$token);lookupStore($db,'telegram_chat',(string)$chat['id']);lookupStore($db,'telegram_bot',(string)($bot['username']??''));lookupStore($db,'telegram_chat_title',text($title,100));
        logEntry($db,'Cá nhân: bật thông báo Telegram qua @'.($bot['username']??'')." tới $title");
        return ['ok'=>true,'telegram'=>lookupTelegramState($db)];
    });
}
function lookupTestTelegram(PDO $db): array {
    $token=lookupStored($db,'telegram_token');$chat=lookupStored($db,'telegram_chat');if($token===''||$chat==='')fail('Chưa bật thông báo Telegram.',409);
    lookupTelegramCall($token,'sendMessage',['chat_id'=>$chat,'text'=>'🔔 Tin thử: thông báo khách báo lỗi đang hoạt động.']);
    return ['ok'=>true];
}
function lookupDisconnectTelegram(PDO $db): array {
    q($db,"DELETE FROM lookup_settings WHERE name IN ('telegram_token','telegram_chat','telegram_bot','telegram_chat_title')");
    logEntry($db,'Cá nhân: tắt thông báo Telegram');
    return ['ok'=>true,'telegram'=>lookupTelegramState($db)];
}

// ---- Sao lưu tự động qua Telegram (0.76.0) ----
// Once a day, from the hour chosen (Vietnam time), the whole backup goes to the Telegram chat as a file encrypted with
// Mật khẩu sao lưu. Hosting has no process of its own: it is sent after answering a request (the admin page asks every
// 10 seconds while open), or on time by cron.php when a Cron job runs it. A failed send is tried again after 30 minutes.
const BACKUP_RETRY_SECONDS=1800;
function lookupBackupHour(PDO $db): int {$h=lookupStored($db,'backup_hour');return preg_match('/^\d{1,2}$/D',$h)&&(int)$h<=23?(int)$h:2;}
function lookupVnNow(): DateTimeImmutable {return new DateTimeImmutable('now',new DateTimeZone('Asia/Ho_Chi_Minh'));}
function lookupBackupAutoState(PDO $db): array {
    $key=lookupStored($db,'backup_key')!=='';
    return ['enabled'=>lookupStored($db,'backup_auto')==='1'&&$key,'hour'=>lookupBackupHour($db),'has_password'=>$key,'telegram'=>lookupTelegramState($db)['enabled'],'runner'=>'visit','cron'=>__DIR__.'/cron.php',
        'last_at'=>lookupStored($db,'backup_last_at'),'last_size'=>(int)lookupStored($db,'backup_last_size'),'last_error'=>lookupStored($db,'backup_last_error'),'last_error_at'=>lookupStored($db,'backup_last_error_at')];
}
function lookupSaveBackupAuto(PDO $db,array $d): array {
    $hour=$d['hour']??null;$enabled=($d['enabled']??null)===true;$password=is_string($d['password']??null)?$d['password']:'';
    if(!is_int($hour)||$hour<0||$hour>23)fail('Chọn giờ gửi từ 0 đến 23.');
    if($password!==''&&!backupPasswordOk($password))fail('Mật khẩu sao lưu cần ít nhất 8 ký tự.');
    if($enabled&&$password===''&&lookupStored($db,'backup_key')==='')fail('Đặt mật khẩu sao lưu trước khi bật.');
    if($enabled&&!lookupTelegramState($db)['enabled'])fail('Bật thông báo Telegram trước (Tra cứu & chuyển nhóm → Thông báo Telegram).',409);
    $salt=$password!==''?random_bytes(16):'';$key=$password!==''?base64_encode(backupDeriveKey($password,$salt)):'';
    return transaction($db,function()use($db,$enabled,$hour,$password,$salt,$key){
        if($password!==''){lookupStore($db,'backup_salt',base64_encode($salt));lookupStore($db,'backup_key',$key);lookupStore($db,'backup_iter',(string)BACKUP_ITERATIONS);}
        lookupStore($db,'backup_auto',$enabled?'1':'0');lookupStore($db,'backup_hour',(string)$hour);
        logEntry($db,'Cá nhân: '.($enabled?"bật sao lưu tự động qua Telegram (sau {$hour}h mỗi ngày)":'tắt sao lưu tự động qua Telegram').($password!==''?', đặt mật khẩu sao lưu mới':''));
        return ['ok'=>true,'backup_auto'=>lookupBackupAutoState($db)];
    });
}
function lookupTelegramUpload(string $token,string $chat,string $name,string $bytes,string $caption): void {
    $params=['chat_id'=>$chat,'caption'=>$caption];
    if(isset($GLOBALS['family_telegram_transport'])&&is_callable($GLOBALS['family_telegram_transport'])){[$status,$raw]=($GLOBALS['family_telegram_transport'])('sendDocument',[...$params,'document'=>['name'=>$name,'bytes'=>$bytes]],$token);}
    else{
        if(!function_exists('curl_init'))fail('Bật extension cURL của PHP để gửi Telegram.',503);
        $tmp=null;
        if(class_exists('CURLStringFile'))$file=new CURLStringFile($bytes,$name,'application/json');
        else{$tmp=tempnam(sys_get_temp_dir(),'fbk');file_put_contents($tmp,$bytes);$file=new CURLFile($tmp,'application/json',$name);}
        $ch=curl_init("https://api.telegram.org/bot$token/sendDocument");curl_setopt_array($ch,[CURLOPT_POST=>true,CURLOPT_POSTFIELDS=>[...$params,'document'=>$file],CURLOPT_RETURNTRANSFER=>true,CURLOPT_CONNECTTIMEOUT=>5,CURLOPT_TIMEOUT=>120]);
        $raw=curl_exec($ch);$status=(int)curl_getinfo($ch,CURLINFO_RESPONSE_CODE);curl_close($ch);if($tmp)@unlink($tmp);
        if($raw===false)fail('Không kết nối được Telegram. Kiểm tra mạng rồi thử lại.',502);
    }
    $value=json_decode((string)$raw,true);
    if(!is_array($value)||empty($value['ok']))fail('Telegram báo lỗi: '.(is_array($value)&&isset($value['description'])?(string)$value['description']:$status),502);
}
function lookupSendBackup(PDO $db,bool $manual=false): array {
    $token=lookupStored($db,'telegram_token');$chat=lookupStored($db,'telegram_chat');$key=lookupStored($db,'backup_key');$salt=lookupStored($db,'backup_salt');$iter=(int)lookupStored($db,'backup_iter')?:BACKUP_ITERATIONS;
    if($token===''||$chat==='')fail('Bật thông báo Telegram trước (Tra cứu & chuyển nhóm → Thông báo Telegram).',409);
    if($key===''||$salt==='')fail('Đặt mật khẩu sao lưu trước.',409);
    // One send at a time (requests run side by side on hosting).
    $dir=$GLOBALS['family_backup_lock_dir']??__DIR__.'/.updates';if(!is_dir($dir))@mkdir($dir,0700,true);$lock=@fopen($dir.'/backup.lock','c');
    if($lock&&!flock($lock,LOCK_EX|LOCK_NB)){fclose($lock);fail('Đang gửi file sao lưu, chờ một chút rồi xem lại.',409);}
    try{
        $at=lookupVnNow();lookupStore($db,'backup_last_try',stamp());
        try{
            $bytes=json_encode(backupSeal(backup($db),base64_decode($key),base64_decode($salt),$iter),JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR);
            $kb=number_format(max(1,(int)round(strlen($bytes)/1024)),0,',','.');
            lookupTelegramUpload($token,$chat,'sao-luu-'.$at->format('Y-m-d').'.enc.json',$bytes,'🗄 Sao lưu '.($manual?'gửi ngay':'tự động').' · '.$at->format('H:i d/m/Y')." · $kb KB · đã mã hóa.\nKhôi phục: Sao lưu / Chuyển dữ liệu → chọn file này → nhập mật khẩu sao lưu.");
            lookupStore($db,'backup_last_day',$at->format('Y-m-d'));lookupStore($db,'backup_last_at',stamp());lookupStore($db,'backup_last_size',(string)strlen($bytes));lookupStore($db,'backup_last_error','');lookupStore($db,'backup_last_error_at','');
            logEntry($db,'Hệ thống: '.($manual?'gửi ngay':'sao lưu tự động')." file sao lưu mã hóa lên Telegram ($kb KB)");
            return ['ok'=>true,'size'=>strlen($bytes),'backup_auto'=>lookupBackupAutoState($db)];
        }catch(Throwable $e){
            lookupStore($db,'backup_last_error',mb_substr($e instanceof FamilyError?$e->getMessage():'Không gửi được file sao lưu.',0,300,'UTF-8'));lookupStore($db,'backup_last_error_at',stamp());
            throw $e;
        }
    }finally{if($lock){flock($lock,LOCK_UN);fclose($lock);}}
}
function lookupBackupDue(PDO $db,?DateTimeImmutable $now=null): bool {
    $now??=lookupVnNow();
    if(lookupStored($db,'backup_auto')!=='1'||lookupStored($db,'backup_key')===''||!lookupTelegramState($db)['enabled'])return false;
    if(lookupStored($db,'backup_last_day')===$now->format('Y-m-d')||(int)$now->format('G')<lookupBackupHour($db))return false;
    $tried=strtotime(lookupStored($db,'backup_last_try'));return !($tried&&$now->getTimestamp()-$tried<BACKUP_RETRY_SECONDS);
}
function lookupBackupTick(PDO $db): bool {
    if(!lookupBackupDue($db))return false;
    try{lookupSendBackup($db,false);return true;}catch(Throwable $e){return false;}
}
// After the answer has gone to the browser: the day's backup when due (the visitor does not wait for it).
function lookupBackupAfterReply(PDO $db): void {
    try{
        if(!lookupBackupDue($db))return;
        ignore_user_abort(true);@set_time_limit(180);
        if(function_exists('litespeed_finish_request'))litespeed_finish_request();elseif(function_exists('fastcgi_finish_request'))fastcgi_finish_request();
        lookupBackupTick($db);
    }catch(Throwable $e){error_log('Family auto backup failed.');}
}

function lookupInviteUrl(mixed $value): string {
    $url=text($value,2000);if($url==='')fail('Dán link mời vào nhóm.');
    if(!lookupGoogleUrl($url))fail('Link mời cần là link https của Google, ví dụ myaccount.google.com hoặc notifications.googleapis.com.');
    return $url;
}
// Gán link cho khách: customers of the Family who still need a link of it — no link held or used,
// not dropped from waiting (Bỏ chờ link / Thu hồi link), and not "Đã mời, chưa vào" (they take a
// leftover link when they look up). Rank 0: waiting for a link (after Đổi Gmail chủ / Cho khách vào),
// 1: Mua mới, 2: everyone else (a customer simply added to a new Family).
function lookupLinkTargets(PDO $db,int $familyId): array {
    $list=[];
    foreach(all($db,"SELECT * FROM members WHERE family_id=? AND membership_status<>'invited' ORDER BY id",[$familyId]) as $m){
        $mv=one($db,"SELECT * FROM member_moves WHERE member_id=? AND to_family_id=? AND dismissed_at='' ORDER BY id DESC LIMIT 1",[$m['id'],$familyId]);
        if(!$mv||(in_array($mv['state'],LOOKUP_OPEN_STATES,true)&&$mv['invite_id']===null))$list[]=['member'=>$m,'move'=>$mv?:null,'rank'=>$mv?0:($m['membership_status']==='new'?1:2)];
    }
    usort($list,fn($a,$b)=>[$a['rank'],(int)$a['member']['id']]<=>[$b['rank'],(int)$b['member']['id']]);
    return $list;
}
// Ready, unexpired links of the Family; mode says who a link may go to: 1 = any customer above,
// 2 = only rank 0–1 (customers who are known to need a link), so a running Family never hands a new
// link to a customer who is already in its group.
function lookupReadyLinks(PDO $db,int $familyId): array {
    $today=today();
    return array_values(array_filter(all($db,"SELECT * FROM family_invites WHERE family_id=? AND retired_at='' AND sent_at='' ORDER BY id",[$familyId]),fn($i)=>lookupInviteState($db,$i)==='ready'&&($i['sent_on']===''||lookupInviteExpiry($i['sent_on'])>=$today)));
}
function lookupPairUp(array $links,array $targets): array {
    $pairs=[];
    foreach($links as [$invite,$mode]){
        foreach($targets as $k=>$t)if($mode===1||$t['rank']<=1){$pairs[]=['invite'=>$invite,...$t];unset($targets[$k]);break;}
    }
    return $pairs;
}
function lookupApplyPairs(PDO $db,array $f,array $pairs): array {
    $time=lookupNow();$out=[];
    foreach($pairs as $p){
        $i=$p['invite'];$m=$p['member'];$mv=$p['move'];
        // A waiting customer keeps their move (and its incident steps); others get a join to this Family.
        if($mv)q($db,'UPDATE member_moves SET invite_id=?,invite_label=?,updated_at=?,revision=revision+1 WHERE id=?',[$i['id'],$i['label'],$time,$mv['id']]);
        else q($db,"INSERT INTO member_moves(member_id,email,customer_name,from_family_id,from_family_name,from_status,from_note,to_family_id,to_family_name,invite_id,invite_label,state,created_at,updated_at) VALUES (?,?,?,NULL,'','active','',?,?,?,?,'assigned',?,?)",[$m['id'],$m['email'],$m['customer_name'],$f['id'],$f['name'],$i['id'],$i['label'],$time,$time]);
        q($db,'UPDATE family_invites SET revision=revision+1,updated_at=? WHERE id=?',[$time,$i['id']]);
        $out[]=['invite_id'=>(int)$i['id'],'label'=>$i['label'],'email'=>$m['email'],'name'=>$m['customer_name']];
    }
    if($out)logEntry($db,'Tự động: gán '.count($out)." link mời của {$f['name']} cho ".implode(', ',array_column($out,'email')));
    return $out;
}
// Gán N link cho khách (button): every ready link, any customer above.
function lookupAssignLinks(PDO $db,int $familyId): array {
    $f=lookupActiveFamily($db,$familyId);if(!$f)fail('Không tìm thấy Family đang hoạt động.',404);
    return lookupApplyPairs($db,$f,lookupPairUp(array_map(fn($i)=>[$i,1],lookupReadyLinks($db,$familyId)),lookupLinkTargets($db,$familyId)));
}
function lookupAssignFamilyLinks(PDO $db,int $familyId): array {return transaction($db,fn()=>['ok'=>true,'assigned'=>lookupAssignLinks($db,$familyId)]);}
// Links of Gen mail go to customers by themselves, whichever comes first: the link (Lấy link mời /
// + Thêm link mời) or the customer (Thêm khách / Chuyển Family / Đổi Gmail chủ / Cho khách vào).
function lookupAutoAssign(PDO $db,int $familyId): array {
    $f=lookupActiveFamily($db,$familyId);if(!$f)return [];
    $modes=[];foreach(all($db,'SELECT email,auto_assign FROM invite_mails WHERE family_id=? AND auto_assign>0',[$familyId]) as $r)$modes[$r['email']]=(int)$r['auto_assign'];
    if(!$modes)return [];
    // Every Gen mail link is mode 2 now (older ones stored 1 are treated the same way).
    $links=[];foreach(lookupReadyLinks($db,$familyId) as $i)if(isset($modes[strtolower($i['label'])]))$links[]=[$i,2];
    return $links?lookupApplyPairs($db,$f,lookupPairUp($links,lookupLinkTargets($db,$familyId))):[];
}
// Khách nhận link: the shop picks (or removes) the customer who sees this link on the lookup page.
// A join made by the web is cancelled; a customer waiting after Đổi Gmail chủ keeps waiting.
function lookupSetHolder(PDO $db,int $id,array $d): array {
    $i=one($db,'SELECT * FROM family_invites WHERE id=?',[$id]);if(!$i)fail('Không tìm thấy link mời.',404);
    $f=lookupActiveFamily($db,(int)$i['family_id']);if(!$f)fail('Không tìm thấy Family đang hoạt động.',404);
    if(lookupRevision($d['revision']??null)!==(int)$i['revision'])fail('Link mời vừa được sửa ở nơi khác. Tải lại rồi thử lại.',409);
    if(($i['retired_at']??'')!=='')fail('Link của chủ cũ không dùng được nữa.',409);
    $raw=$d['member_id']??null;$memberId=$raw===null||$raw===''?null:(is_int($raw)&&$raw>0?$raw:(is_string($raw)&&ctype_digit($raw)&&(int)$raw>0?(int)$raw:-1));
    if($memberId===-1)fail('Khách không hợp lệ.');
    $holder=lookupInviteHolder(lookupInviteRefs($db,$id));
    if($holder['state']==='used')fail('Link này đã có khách dùng để vào nhóm.',409);
    $current=$holder['state']==='assigned'?one($db,'SELECT * FROM member_moves WHERE id=?',[$holder['move']['id']]):null;
    if(($current?(int)$current['member_id']:null)===$memberId)return ['ok'=>true,'revision'=>(int)$i['revision'],'changed'=>false];
    $m=$memberId===null?null:one($db,'SELECT * FROM members WHERE id=? AND family_id=?',[$memberId,$f['id']]);
    if($memberId!==null&&!$m)fail('Khách không còn trong Family này. Tải lại trang.',409);
    if($m&&one($db,"SELECT id FROM member_moves WHERE member_id=? AND to_family_id=? AND invite_id IS NOT NULL AND state IN ('assigned','opened','failed') AND dismissed_at=''",[$m['id'],$f['id']]))fail('Khách này đang giữ một link khác của Family. Bỏ link đó trước.',409);
    return transaction($db,function()use($db,$i,$f,$m,$current){
        $time=lookupNow();
        if($current){
            if($current['from_family_id']===null&&$current['from_family_name']==='')q($db,"UPDATE member_moves SET state='cancelled',updated_at=?,revision=revision+1 WHERE id=?",[$time,$current['id']]);
            else q($db,"UPDATE member_moves SET invite_id=NULL,invite_label='',state='assigned',opened_at='',updated_at=?,revision=revision+1 WHERE id=?",[$time,$current['id']]);
        }
        if($m){
            $w=one($db,"SELECT * FROM member_moves WHERE member_id=? AND to_family_id=? AND dismissed_at='' ORDER BY id DESC LIMIT 1",[$m['id'],$f['id']]);
            if($w&&in_array($w['state'],LOOKUP_OPEN_STATES,true)&&$w['invite_id']===null)q($db,'UPDATE member_moves SET invite_id=?,invite_label=?,updated_at=?,revision=revision+1 WHERE id=?',[$i['id'],$i['label'],$time,$w['id']]);
            else q($db,"INSERT INTO member_moves(member_id,email,customer_name,from_family_id,from_family_name,from_status,from_note,to_family_id,to_family_name,invite_id,invite_label,state,created_at,updated_at) VALUES (?,?,?,NULL,'','active','',?,?,?,?,'assigned',?,?)",[$m['id'],$m['email'],$m['customer_name'],$f['id'],$f['name'],$i['id'],$i['label'],$time,$time]);
        }
        q($db,"UPDATE family_invites SET sent_at='',revision=revision+1,updated_at=? WHERE id=?",[$time,$i['id']]);
        logEntry($db,'Cá nhân: '.($m?'giao':'bỏ giao').' link mời '.($i['label']?:'#'.$i['id'])." của {$f['name']}".($current?" (trước: {$current['email']})":'').($m?" cho {$m['email']}":''));
        return ['ok'=>true,'revision'=>(int)$i['revision']+1,'changed'=>true];
    });
}
// A link the shop took back from a customer is not handed out by itself again.
function lookupStopAutoAssign(PDO $db,?int $inviteId): void {
    $i=$inviteId?one($db,'SELECT family_id,label FROM family_invites WHERE id=?',[$inviteId]):null;
    if($i&&$i['label']!=='')q($db,'UPDATE invite_mails SET auto_assign=0 WHERE family_id=? AND email=?',[$i['family_id'],strtolower($i['label'])]);
}
function lookupSaveInvite(PDO $db,?int $familyId,?int $id,array $d): array {
    $old=null;
    if($id){$old=one($db,'SELECT * FROM family_invites WHERE id=?',[$id]);if(!$old)fail('Không tìm thấy link mời.',404);if(lookupRevision($d['revision']??null)!==(int)$old['revision'])fail('Link mời vừa được sửa ở nơi khác. Tải lại rồi thử lại.',409);$familyId=(int)$old['family_id'];}
    $f=lookupActiveFamily($db,$familyId);if(!$f)fail('Không tìm thấy Family đang hoạt động.',404);
    $label=text($d['label']??'',200);$url=lookupInviteUrl($d['url']??'');$sent=calendarDate($d['sent_on']??'');lookupRememberInvite($db,$url);
    $duplicate=one($db,'SELECT i.id,f.name FROM family_invites i JOIN families f ON f.id=i.family_id WHERE i.url=? AND i.id<>?',[$url,$id??0]);
    if($duplicate)fail("Link này đã có trong kho của {$duplicate['name']}.",409);
    if($old){
        // Link chưa dùng (Sửa link mời): ticked = not sent and no customer mail noted, so it shows in the
        // Link chưa dùng list; unticked = marked used (Đã dùng). A link held or used by a customer stays as it is.
        $sentAt=$old['sent_at'];$recipients=$old['recipients']??'';$change='';
        if(is_bool($d['unused']??null)){
            $state=lookupInviteHolder(lookupInviteRefs($db,$id))['state'];$unused=$state==='ready'&&$old['sent_at']===''&&$recipients==='';
            if($d['unused']!==$unused){
                if($old['retired_at']!==''||$state!=='ready')fail($state==='used'?'Link này đã có khách dùng.':'Link đang giao cho khách. Thu hồi link trước.',409);
                if($d['unused']){$sentAt='';$recipients='';$change=' (đánh dấu chưa dùng)';}else{$sentAt=lookupNow();$change=' (đánh dấu đã dùng)';}
            }
        }
        q($db,'UPDATE family_invites SET label=?,url=?,sent_on=?,sent_at=?,recipients=?,revision=revision+1,updated_at=? WHERE id=?',[$label,$url,$sent,$sentAt,$recipients,lookupNow(),$id]);
        logEntry($db,'Cá nhân: sửa link mời '.($label?:'#'.$id)." của {$f['name']}".($old['url']!==$url?' (đổi link mới)':'').$change);
        return ['ok'=>true,'id'=>$id];
    }
    q($db,'INSERT INTO family_invites(family_id,label,url,sent_on,revision,created_at,updated_at) VALUES (?,?,?,?,0,?,?)',[$f['id'],$label,$url,$sent,lookupNow(),lookupNow()]);$new=(int)$db->lastInsertId();
    logEntry($db,'Cá nhân: thêm link mời '.($label?:'#'.$new)." cho {$f['name']}");
    return ['ok'=>true,'id'=>$new,'assigned'=>lookupAutoAssign($db,(int)$f['id'])];
}
// Invite mails read from Gmail by Apps Script. Each link is filed under the active Family whose
// owner Gmail appears in the mail (the group the link really joins), otherwise under the Family a
// generated address (Gen mail mời) belongs to, and labelled with the Gmail that received it. The newest
// mail per address wins: a link already in a pool is left alone, and a newer link replaces one nobody has used.
// Gmail ignores dots in the name part, so hai.hoangrr+1@ and haihoangrr+1@ are the same inbox.
function lookupPlainMail(string $mail): string {
    $mail=strtolower(trim($mail));$at=strrpos($mail,'@');if($at===false)return $mail;
    $name=substr($mail,0,$at);$domain=substr($mail,$at+1);
    return (in_array($domain,['gmail.com','googlemail.com'],true)?str_replace('.','',$name):$name).'@'.$domain;
}
// $want (+ Thêm link mời with the link left empty): the newest mail to that address is filed under that
// Family whoever sent it, and its invite id comes back as 'wanted'.
function lookupImportInvites(PDO $db,array $items,array $want=[]): array {
    $wantTo='';$wantFamily=null;
    if($want){
        $to=is_string($want['to']??null)?strtolower(trim($want['to'])):'';
        if(strlen($to)>200||!preg_match('/^[^\s@]+@[^\s@]+\.[^\s@]+$/uD',$to))fail('Nhập mail đã nhận lời mời.',422);
        $wf=lookupActiveFamily($db,$want['family_id']??null);if(!$wf)fail('Không tìm thấy Family đang hoạt động.',404);
        $wantTo=lookupPlainMail($to);$wantFamily=['id'=>(int)$wf['id'],'name'=>$wf['name']];
    }
    $owners=[];foreach(all($db,"SELECT f.id,f.name,a.email FROM families f JOIN accounts a ON a.id=f.manager_id WHERE f.archived_at=''") as $f)$owners[$f['email']]=$f;
    $aliases=[];foreach(all($db,"SELECT i.email AS alias,f.id,f.name,a.email FROM invite_mails i JOIN families f ON f.id=i.family_id JOIN accounts a ON a.id=f.manager_id WHERE f.archived_at=''") as $r)$aliases[$r['alias']]=['id'=>$r['id'],'name'=>$r['name'],'email'=>$r['email']];
    // Tiện ích → Gen mail mời: these addresses belong to no Family, whoever invited them (removed ones too).
    $genRows=[];foreach(all($db,'SELECT id,email,url,sent_on,deleted_at FROM gen_mails') as $r)$genRows[lookupPlainMail($r['email'])]=$r;
    $mails=[];$genMails=[];
    foreach($items as $item){
        if(!is_array($item))continue;
        $url=is_string($item['url']??null)?trim($item['url']):'';$to=is_string($item['to']??null)?strtolower(trim($item['to'])):'';$date=is_string($item['date']??null)?$item['date']:'';
        if($url===''||strlen($url)>2000||!lookupGoogleUrl($url)||strlen($to)>200||!preg_match('/^[^\s@]+@[^\s@]+\.[^\s@]+$/uD',$to)||!preg_match('/^(\d{4})-(\d{2})-(\d{2})$/D',$date,$p)||!checkdate((int)$p[2],(int)$p[3],(int)$p[1]))continue;
        $wanted=$wantFamily&&lookupPlainMail($to)===$wantTo;
        $at=is_string($item['sent_at']??null)&&strlen($item['sent_at'])<=40?$item['sent_at']:$date;
        if(!$wanted&&($gen=$genRows[lookupPlainMail($to)]??null)){
            // The first Gmail in the mail is the inviter (Reply-To or the invitation text).
            $by='';foreach(is_array($item['emails']??null)?array_slice($item['emails'],0,20):[] as $address)if(is_string($address)&&strlen(trim($address))<=254&&preg_match('/^[^\s@]+@[^\s@]+\.[^\s@]+$/uD',trim($address))){$by=strtolower(trim($address));break;}
            $genMails[]=['row'=>$gen,'url'=>$url,'date'=>$date,'at'=>$at,'by'=>$by];continue;
        }
        $owner=null;foreach(is_array($item['emails']??null)?array_slice($item['emails'],0,20):[] as $address)if(is_string($address)&&isset($owners[strtolower(trim($address))])){$owner=$owners[strtolower(trim($address))];break;}
        $alias=$aliases[$to]??null;
        $mails[]=['url'=>$url,'to'=>$to,'date'=>$date,'at'=>$at,'family'=>$wanted?$wantFamily:($owner??$alias),'wanted'=>$wanted,'moved'=>!$wanted&&$owner&&$alias&&(int)$owner['id']!==(int)$alias['id']?$alias['name']:''];
    }
    usort($mails,fn($a,$b)=>strcmp($b['at'],$a['at']));usort($genMails,fn($a,$b)=>strcmp($b['at'],$a['at']));
    $out=['found'=>count($mails)+count($genMails),'added'=>0,'updated'=>0,'unchanged'=>0,'assigned'=>0,'restored'=>false,'moved_from'=>'','skipped_deleted'=>0,'gen_added'=>0,'gen_updated'=>0];
    // Newest mail per Tiện ích address wins; an older mail never replaces a newer link.
    $genSeen=[];
    foreach($genMails as $m){
        $row=$m['row'];$gid=(int)$row['id'];if(isset($genSeen[$gid]))continue;$genSeen[$gid]=true;
        if($row['deleted_at']!==''||$row['url']===$m['url']||($row['url']!==''&&$row['sent_on']>$m['date']))continue;
        q($db,'UPDATE gen_mails SET url=?,sent_on=?,invited_by=?,found_at=? WHERE id=?',[$m['url'],$m['date'],$m['by'],lookupNow(),$gid]);
        logEntry($db,($row['url']===''?'Cá nhân: lấy link mời ':'Cá nhân: đổi link mời ')."{$row['email']} ở Tiện ích từ Gmail");
        $out[$row['url']===''?'gen_added':'gen_updated']++;
    }$unmatched=[];$families=[];$seen=[];$mismatched=[];$wantedId=null;$wantedAdded=false;
    $hit=function(array $m,int $id)use(&$wantedId){if($m['wanted']&&$wantedId===null)$wantedId=$id;};
    foreach($mails as $m){
        $f=$m['family'];if(!$f){$unmatched[$m['to']]=true;continue;}
        $key=$f['id']."\0".$m['to'];if(isset($seen[$key]))continue;$seen[$key]=true;
        // A link the shop deleted stays deleted (older mails to the same address are skipped too);
        // asking for it by mail in + Thêm link mời brings it back.
        if(lookupDeletedInvite($db,$m['url'])){if(!$m['wanted']){$out['skipped_deleted']++;continue;}lookupRememberInvite($db,$m['url']);}
        if($m['moved']!=='')$mismatched[$m['to']]=['email'=>$m['to'],'generated_for'=>$m['moved'],'invited_by'=>$f['name']];
        if($known=one($db,'SELECT i.id,i.family_id,i.retired_at,i.sent_at,f.name FROM family_invites i JOIN families f ON f.id=i.family_id WHERE i.url=?',[$m['url']])){
            // Asked for by mail: the link comes to this Family even if it was set aside on Đã fix
            // (made before the error report) or waits unused in another Family's pool.
            if($m['wanted']&&$wantedId===null){
                $kid=(int)$known['id'];$elsewhere=(int)$known['family_id']!==(int)$f['id'];
                $free=lookupInviteHolder(lookupInviteRefs($db,$kid))['state']==='ready'&&$known['sent_at']==='';
                if($known['retired_at']!==''||($elsewhere&&$free)){
                    q($db,"UPDATE family_invites SET retired_at='',family_id=?,revision=revision+1,updated_at=? WHERE id=?",[$f['id'],lookupNow(),$kid]);
                    logEntry($db,"Cá nhân: lấy lại link mời {$m['to']} cho {$f['name']}".($known['retired_at']!==''?' (link đã bỏ khi Đã fix)':" (chuyển từ {$known['name']})"));
                    if($known['retired_at']!=='')$out['restored']=true;if($elsewhere)$out['moved_from']=$known['name'];
                    $wantedAdded=true;$families[$f['name']]=true;
                }
            }
            $hit($m,(int)$known['id']);$out['unchanged']++;continue;
        }
        $old=one($db,"SELECT * FROM family_invites WHERE family_id=? AND label=? AND retired_at='' ORDER BY id DESC LIMIT 1",[$f['id'],$m['to']]);
        // A link someone joined with, or one ticked as sent by hand, is kept as it is. A link held
        // for a customer (handed out on lookup or by a move) takes the newer link, so that customer
        // keeps the same slot and sees a working link until they move to another group.
        $holder=$old?lookupInviteHolder(lookupInviteRefs($db,(int)$old['id']))['state']:'';
        if($old&&$holder!=='used'&&($holder==='assigned'||$old['sent_at']==='')){
            $hit($m,(int)$old['id']);
            if($old['sent_on']!==''&&$old['sent_on']>$m['date']){$out['unchanged']++;continue;}
            q($db,'UPDATE family_invites SET url=?,sent_on=?,revision=revision+1,updated_at=? WHERE id=?',[$m['url'],$m['date'],lookupNow(),$old['id']]);
            logEntry($db,"Cá nhân: đổi link mời {$m['to']} của {$f['name']} theo thư mới trong Gmail");$out['updated']++;
        }else{
            q($db,'INSERT INTO family_invites(family_id,label,url,sent_on,revision,created_at,updated_at) VALUES (?,?,?,?,0,?,?)',[$f['id'],$m['to'],$m['url'],$m['date'],lookupNow(),lookupNow()]);$new=(int)$db->lastInsertId();
            logEntry($db,"Cá nhân: thêm link mời {$m['to']} cho {$f['name']} từ Gmail");$out['added']++;
            if($m['wanted']&&$wantedId===null)$wantedAdded=true;$hit($m,$new);
        }
        $families[$f['name']]=true;
    }
    foreach($seen as $key=>$_)unset($unmatched[explode("\0",$key,2)[1]]);
    // Links that arrived before their customers were added are handed out now too.
    foreach(array_column(all($db,"SELECT DISTINCT family_id FROM invite_mails WHERE auto_assign>0"),'family_id') as $fid)$out['assigned']+=count(lookupAutoAssign($db,(int)$fid));
    // Like a link pasted in + Thêm link mời: a customer of that Family waiting for a link gets it.
    if($wantedAdded)$out['assigned']+=count(lookupAutoAssign($db,$wantFamily['id']));
    return [...$out,'wanted'=>$wantedId,'families'=>array_keys($families),'unmatched'=>array_slice(array_keys($unmatched),0,20),'unmatched_count'=>count($unmatched),'mismatched'=>array_values($mismatched)];
}
// Remove addresses made by mistake. Only addresses still waiting for their link can go;
// one that already has a link is managed in the invite table.
function lookupDeleteInviteMails(PDO $db,int $familyId,array $d): array {
    $f=lookupActiveFamily($db,$familyId);if(!$f)fail('Không tìm thấy Family đang hoạt động.',404);
    $ids=$d['ids']??null;if(!is_array($ids)||!$ids||!array_is_list($ids)||count($ids)>50||array_filter($ids,fn($id)=>!is_int($id)))fail('Chọn mail mời cần xóa.');
    $rows=array_map(fn($id)=>one($db,'SELECT * FROM invite_mails WHERE id=? AND family_id=?',[$id,$f['id']]),$ids);
    if(in_array(false,$rows,true))fail('Mail mời đã thay đổi. Tải lại trang rồi thử lại.',409);
    foreach($rows as $row)if(one($db,'SELECT id FROM family_invites WHERE LOWER(label)=?',[$row['email']]))fail($row['email'].' đã có link mời. Xóa link đó trong bảng link mời nếu không dùng.',409);
    return transaction($db,function()use($db,$f,$rows){
        foreach($rows as $row)q($db,'DELETE FROM invite_mails WHERE id=?',[$row['id']]);
        logEntry($db,'Cá nhân: xóa '.count($rows).' mail mời của '.$f['name'].': '.implode(', ',array_column($rows,'email')));
        return ['ok'=>true,'deleted'=>count($rows)];
    });
}
// A customer who must (re)join a group without a link yet: the move is open with no invite,
// and the first ready link of the Family is attached when the customer looks up their Gmail.
function lookupAwaitLink(PDO $db,array $m,array $to,?int $fromId,string $fromName,string $fromStatus,string $fromNote): void {
    $time=lookupNow();
    q($db,"INSERT INTO member_moves(member_id,email,customer_name,from_family_id,from_family_name,from_status,from_note,to_family_id,to_family_name,invite_id,invite_label,state,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,NULL,'','assigned',?,?)",[$m['id'],$m['email'],$m['customer_name'],$fromId,$fromName,$fromStatus,$fromNote,$to['id'],$to['name'],$time,$time]);
}
// Cho khách vào: every customer of the old Family, with all their details and member status,
// moves into the new Family and waits for their own link, handed out on lookup. A record of the
// same Gmail already in the new Family is replaced by the old Family's record.
function lookupHandOver(PDO $db,int $fromId,array $d): array {
    $from=lookupActiveFamily($db,$fromId);if(!$from)fail('Không tìm thấy Family cũ đang hoạt động.',404);
    $to=lookupActiveFamily($db,$d['to_family_id']??null);if(!$to||(int)$to['id']===(int)$from['id'])fail('Chọn Family mới đang hoạt động.');
    if($to['manager_email']!==email($d['expected_manager_email']??''))fail('Mail chủ Family mới đã thay đổi. Tải lại rồi chọn lại.',409);
    $members=all($db,'SELECT * FROM members WHERE family_id=? ORDER BY id',[$from['id']]);
    if(!$members)fail("{$from['name']} không còn khách để chuyển.",409);
    foreach($members as $m)if($m['email']===$to['manager_email'])fail("Email {$m['email']} trùng mail chủ {$to['name']}.",409);
    $source=lookupStatusRow($db,(int)$from['id']);
    return transaction($db,function()use($db,$from,$to,$members,$source){
        $time=lookupNow();$replaced=0;
        foreach($members as $m){
            $duplicate=one($db,'SELECT id FROM members WHERE family_id=? AND email=?',[$to['id'],$m['email']]);
            if($duplicate){foreach(['member_moves','renewal_history','new_purchase_history'] as $t)q($db,"UPDATE `$t` SET member_id=NULL WHERE member_id=?",[$duplicate['id']]);q($db,"DELETE FROM issues WHERE family_id=? AND target_type='member' AND target_id=?",[$to['id'],$duplicate['id']]);q($db,'DELETE FROM members WHERE id=?',[$duplicate['id']]);$replaced++;}
            q($db,"UPDATE member_moves SET state='cancelled',updated_at=?,revision=revision+1 WHERE member_id=? AND state IN ('assigned','opened','failed')",[$time,$m['id']]);
            q($db,'UPDATE members SET family_id=?,renewal_revision=renewal_revision+1 WHERE id=?',[$to['id'],$m['id']]);
            q($db,"DELETE FROM issues WHERE family_id=? AND target_type='member' AND target_id=?",[$from['id'],$m['id']]);
            if($m['membership_status']!=='invited')lookupAwaitLink($db,$m,$to,(int)$from['id'],$from['name'],$source['status'],$source['note']);
        }
        // Ready links of Gen mail in the new Family go to the customers just moved in.
        lookupAutoAssign($db,(int)$to['id']);
        logEntry($db,'Cá nhân: cho '.count($members)." khách của {$from['name']} ({$from['manager_email']}) vào {$to['name']} ({$to['manager_email']})".($replaced?", ghi đè $replaced hồ sơ trùng Gmail":'').': '.implode(', ',array_column($members,'email')));
        return ['ok'=>true,'moved'=>count($members),'replaced'=>$replaced,'family_id'=>(int)$to['id'],'family_name'=>$to['name']];
    });
}
// Gán mail: which customers the shop sent this link to, by hand (up to 5, optional).
function lookupRecipientList(mixed $raw): array {
    if(!is_array($raw)||!array_is_list($raw)||count($raw)>5)fail('Gán tối đa 5 mail cho một link.');
    $seen=[];$list=[];
    foreach($raw as $r){
        if(!is_array($r))fail('Mail gán không hợp lệ.');
        $address=email($r['email']??'');$name=text($r['name']??'',100);
        if(isset($seen[$address]))fail("Mail $address bị lặp.");
        $seen[$address]=true;$list[]=['email'=>$address,'name'=>$name];
    }
    return $list;
}
function lookupSaveRecipients(PDO $db,int $id,array $d): array {
    $i=one($db,'SELECT * FROM family_invites WHERE id=?',[$id]);if(!$i)fail('Không tìm thấy link mời.',404);
    $f=lookupActiveFamily($db,(int)$i['family_id']);if(!$f)fail('Không tìm thấy Family đang hoạt động.',404);
    if(lookupRevision($d['revision']??null)!==(int)$i['revision'])fail('Link mời vừa được sửa ở nơi khác. Tải lại rồi thử lại.',409);
    if(array_key_exists('mark_sent',$d)&&!is_bool($d['mark_sent']))fail('Lựa chọn Đã gửi không hợp lệ.');
    $list=lookupRecipientList($d['recipients']??null);
    // Marking Đã gửi keeps the web from handing this link to another customer on lookup.
    $mark=($d['mark_sent']??null)===true&&$list&&($i['sent_at']??'')===''&&($i['retired_at']??'')===''&&lookupInviteHolder(lookupInviteRefs($db,$id))['state']==='ready';
    q($db,'UPDATE family_invites SET recipients=?,sent_at=?,revision=revision+1,updated_at=? WHERE id=?',[$list?json_encode($list,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES):'',$mark?lookupNow():$i['sent_at'],lookupNow(),$id]);
    logEntry($db,'Cá nhân: '.($list?'gán '.implode(', ',array_column($list,'email')).' cho':'bỏ mail gán khỏi').' link mời '.($i['label']?:'#'.$id)." của {$f['name']}");
    return ['ok'=>true,'recipients'=>$list,'marked_sent'=>$mark];
}
function lookupMarkInviteSent(PDO $db,int $id,array $d): array {
    $i=one($db,'SELECT * FROM family_invites WHERE id=?',[$id]);if(!$i)fail('Không tìm thấy link mời.',404);
    $f=lookupActiveFamily($db,(int)$i['family_id']);if(!$f)fail('Không tìm thấy Family đang hoạt động.',404);
    if(lookupRevision($d['revision']??null)!==(int)$i['revision'])fail('Link mời vừa được sửa ở nơi khác. Tải lại rồi thử lại.',409);
    if(!is_bool($d['sent']??null))fail('Thiếu trạng thái đã gửi.');
    if(($i['retired_at']??'')!=='')fail('Link của chủ cũ không dùng được nữa.',409);
    $state=lookupInviteHolder(lookupInviteRefs($db,$id))['state'];
    if($d['sent']&&$state!=='ready')fail($state==='used'?'Link này đã có khách dùng.':'Link đang giao cho khách trong lượt chuyển nhóm.',409);
    q($db,'UPDATE family_invites SET sent_at=?,revision=revision+1,updated_at=? WHERE id=?',[$d['sent']?lookupNow():'',lookupNow(),$id]);
    logEntry($db,'Cá nhân: '.($d['sent']?'đánh dấu đã gửi':'bỏ đánh dấu đã gửi').' link mời '.($i['label']?:'#'.$id)." của {$f['name']}");
    return ['ok'=>true];
}
// Xóa nhiều link mời một lần (tick từng link hoặc Chọn tất cả). A link handed to a customer is
// skipped and reported, as single delete refuses it.
// A deleted link is remembered (hash of its URL) so Lấy link mời, which re-reads 14 days of Gmail,
// does not add it again. Kept 30 days: invitations expire after 14.
function lookupForgetInvite(PDO $db,string $url): void {
    $hash=hash('sha256',$url);q($db,'DELETE FROM deleted_invites WHERE url_hash=? OR deleted_at<?',[$hash,gmdate('Y-m-d\TH:i:s.000\Z',time()-30*86400)]);
    q($db,'INSERT INTO deleted_invites(url_hash,deleted_at) VALUES (?,?)',[$hash,lookupNow()]);
}
function lookupDeletedInvite(PDO $db,string $url): bool {return (bool)one($db,'SELECT url_hash FROM deleted_invites WHERE url_hash=?',[hash('sha256',$url)]);}
function lookupRememberInvite(PDO $db,string $url): void {q($db,'DELETE FROM deleted_invites WHERE url_hash=?',[hash('sha256',$url)]);}
// $familyId null: the ticks of Link chưa dùng on the Tra cứu page, links of any active Family.
function lookupDeleteInvites(PDO $db,?int $familyId,array $d): array {
    $f=$familyId===null?null:lookupActiveFamily($db,$familyId);if($familyId!==null&&!$f)fail('Không tìm thấy Family đang hoạt động.',404);
    $ids=$d['ids']??null;if(!is_array($ids)||!$ids||!array_is_list($ids)||count($ids)>200||array_filter($ids,fn($id)=>!is_int($id)))fail('Chọn link mời cần xóa.');
    $rows=array_map(function($id)use($db,$f){$row=one($db,"SELECT i.*,f.name AS family_name FROM family_invites i JOIN families f ON f.id=i.family_id WHERE i.id=? AND i.retired_at='' AND f.archived_at=''",[$id]);return $row&&(!$f||(int)$row['family_id']===(int)$f['id'])?$row:false;},array_values(array_unique($ids)));
    if(in_array(false,$rows,true))fail('Link mời đã thay đổi. Tải lại trang rồi thử lại.',409);
    $held=[];$gone=[];foreach($rows as $row){if(lookupInviteHolder(lookupInviteRefs($db,(int)$row['id']))['state']==='assigned')$held[]=$row;else $gone[]=$row;}
    $name=fn($row)=>$row['label']!==''?$row['label']:'#'.$row['id'];
    return transaction($db,function()use($db,$f,$held,$gone,$name){
        foreach($gone as $row){q($db,'DELETE FROM family_invites WHERE id=?',[$row['id']]);lookupForgetInvite($db,$row['url']);}
        if($gone)logEntry($db,'Cá nhân: xóa '.count($gone).' link mời của '.implode(', ',array_unique(array_column($gone,'family_name'))).': '.implode(', ',array_map($name,$gone)));
        return ['ok'=>true,'deleted'=>count($gone),'skipped'=>array_map($name,$held)];
    });
}
function lookupDeleteInvite(PDO $db,int $id,array $d): array {
    $old=one($db,'SELECT i.*,f.name AS family_name FROM family_invites i JOIN families f ON f.id=i.family_id WHERE i.id=?',[$id]);if(!$old)fail('Không tìm thấy link mời.',404);
    if(lookupRevision($d['revision']??null)!==(int)$old['revision'])fail('Link mời vừa được sửa ở nơi khác. Tải lại rồi thử lại.',409);
    if(lookupInviteHolder(lookupInviteRefs($db,$id))['state']==='assigned')fail('Link đang giao cho khách. Thu hồi link trước khi xóa.',409);
    q($db,'DELETE FROM family_invites WHERE id=?',[$id]);lookupForgetInvite($db,$old['url']);
    logEntry($db,'Cá nhân: xóa link mời '.($old['label']?:'#'.$id)." của {$old['family_name']}");
    return ['ok'=>true];
}

function lookupBulkMove(PDO $db,array $d): array {
    $from=lookupActiveFamily($db,$d['from_family_id']??null);if(!$from)fail('Không tìm thấy Family cũ đang hoạt động.',404);
    $to=lookupActiveFamily($db,$d['to_family_id']??null);if(!$to)fail('Chọn Family mới đang hoạt động.');
    if((int)$to['id']===(int)$from['id'])fail('Chọn Family mới khác Family cũ.');
    if($to['manager_email']!==email($d['expected_manager_email']??''))fail('Mail chủ Family mới đã thay đổi. Tải lại rồi chọn lại.',409);
    $assignments=$d['assignments']??null;
    if(!is_array($assignments)||!array_is_list($assignments)||!$assignments)fail('Chọn ít nhất một khách và một link mời.');
    if(count($assignments)>LOOKUP_MOVE_LIMIT)fail('Mỗi lần chuyển tối đa '.LOOKUP_MOVE_LIMIT.' khách.');
    $members=[];$invites=[];$checked=[];
    foreach($assignments as $a){
        if(!is_array($a)||!is_int($a['member_id']??null)||!is_int($a['invite_id']??null)||!is_int($a['revision']??null)||!is_int($a['invite_revision']??null)||!is_string($a['expected_email']??null))fail('Thông tin chuyển nhóm không hợp lệ. Tải lại rồi thử lại.');
        if(isset($members[$a['member_id']]))fail('Mỗi khách chỉ chọn một lần.');if(isset($invites[$a['invite_id']]))fail('Mỗi link mời chỉ giao cho một khách.');
        $members[$a['member_id']]=true;$invites[$a['invite_id']]=true;
        $m=one($db,'SELECT * FROM members WHERE id=?',[$a['member_id']]);
        if(!$m||(int)$m['family_id']!==(int)$from['id']||(int)$m['renewal_revision']!==$a['revision']||$m['email']!==$a['expected_email'])fail('Hồ sơ khách đã thay đổi. Đóng hộp thoại, tải lại rồi thử lại.',409);
        if($m['email']===$to['manager_email'])fail("Email {$m['email']} trùng mail chủ Family mới.");
        if(one($db,'SELECT id FROM members WHERE family_id=? AND email=?',[$to['id'],$m['email']]))fail("Email {$m['email']} đã có trong Family mới.",409);
        $i=one($db,'SELECT * FROM family_invites WHERE id=?',[$a['invite_id']]);
        if(!$i||(int)$i['family_id']!==(int)$to['id']||(int)$i['revision']!==$a['invite_revision'])fail('Link mời đã thay đổi. Tải lại rồi chọn lại.',409);
        if(lookupInviteState($db,$i)!=='ready')fail('Link '.($i['label']?:'#'.$i['id']).' đã được giao, đã gửi hoặc đã dùng. Chọn link khác.',409);
        $checked[]=[$m,$i];
    }
    $source=lookupStatusRow($db,(int)$from['id']);
    return transaction($db,function()use($db,$checked,$from,$to,$source){
        $moved=[];
        foreach($checked as [$m,$i]){
            $now=lookupNow();
            // A customer moved again keeps only the newest move open.
            q($db,"UPDATE member_moves SET state='cancelled',updated_at=?,revision=revision+1 WHERE member_id=? AND state IN ('assigned','opened','failed')",[$now,$m['id']]);
            q($db,"UPDATE members SET family_id=?,membership_status='invited',renewal_revision=renewal_revision+1 WHERE id=?",[$to['id'],$m['id']]);
            $removed=q($db,"DELETE FROM issues WHERE family_id=? AND target_type='member' AND target_id=? AND (subject_email=? OR original_email=?)",[$from['id'],$m['id'],$m['email'],$m['email']])->rowCount();
            q($db,'UPDATE family_invites SET revision=revision+1,updated_at=? WHERE id=?',[$now,$i['id']]);
            q($db,"INSERT INTO member_moves(member_id,email,customer_name,from_family_id,from_family_name,from_status,from_note,to_family_id,to_family_name,invite_id,invite_label,state,created_at,updated_at,revision) VALUES (?,?,?,?,?,?,?,?,?,?,?,'assigned',?,?,0)",[$m['id'],$m['email'],$m['customer_name'],$from['id'],$from['name'],$source['status'],$source['note'],$to['id'],$to['name'],$i['id'],$i['label'],$now,$now]);
            $moved[]=['member_id'=>(int)$m['id'],'move_id'=>(int)$db->lastInsertId()];
            logEntry($db,"Cá nhân: chuyển khách {$m['email']} từ {$from['name']} ({$from['manager_email']}) sang {$to['name']} ({$to['manager_email']}), giao link ".($i['label']?:'#'.$i['id']).($removed?" · xóa $removed case lỗi của khách":''));
        }
        return ['ok'=>true,'moved'=>count($moved),'moves'=>$moved,'family_id'=>(int)$to['id'],'family_name'=>$to['name']];
    });
}

function lookupUpdateMove(PDO $db,int $id,array $d): array {
    $mv=one($db,'SELECT * FROM member_moves WHERE id=?',[$id]);if(!$mv)fail('Không tìm thấy lượt chuyển nhóm.',404);
    if(lookupRevision($d['revision']??null)!==(int)$mv['revision'])fail('Lượt chuyển nhóm vừa thay đổi. Tải lại rồi thử lại.',409);
    $m=$mv['member_id']!==null?one($db,'SELECT * FROM members WHERE id=?',[$mv['member_id']]):false;
    $live=$m&&$mv['to_family_id']!==null&&(int)$m['family_id']===(int)$mv['to_family_id'];$open=in_array($mv['state'],LOOKUP_OPEN_STATES,true);$now=lookupNow();$action=$d['action']??'';
    return transaction($db,function()use($db,$id,$d,$mv,$m,$live,$open,$now,$action){
        if($action==='joined'){
            if(!$live)fail('Khách không còn ở Family mới. Tải lại trang.',409);if(!$open)fail('Lượt chuyển này đã xong hoặc đã hủy.',409);
            q($db,"UPDATE member_moves SET state='joined',joined_at=?,updated_at=?,revision=revision+1 WHERE id=?",[$now,$now,$id]);
            q($db,"UPDATE members SET membership_status='active',renewal_revision=renewal_revision+1 WHERE id=?",[$m['id']]);
            logEntry($db,"Cá nhân: ghi nhận {$mv['email']} đã vào {$mv['to_family_name']}");
        }elseif($action==='unassign'){
            // The shop checked the link is still unused: it goes back to the pool, the customer waits for a new one.
            if(!$open||!$live||$mv['invite_id']===null)fail('Chỉ trả về kho được link đang giao cho khách.',409);
            q($db,"UPDATE member_moves SET invite_id=NULL,invite_label='',state='assigned',opened_at='',updated_at=?,revision=revision+1 WHERE id=?",[$now,$id]);
            q($db,"UPDATE family_invites SET sent_at='',revision=revision+1,updated_at=? WHERE id=?",[$now,$mv['invite_id']]);lookupStopAutoAssign($db,(int)$mv['invite_id']);
            logEntry($db,'Cá nhân: trả link '.($mv['invite_label']?:'#'.$mv['invite_id'])." của {$mv['email']} về kho (link chưa ai dùng), khách chờ link mới");
        }elseif($action==='release'){
            if(!$open)fail('Chỉ thu hồi được link chưa dùng.',409);
            q($db,"UPDATE member_moves SET state='cancelled',updated_at=?,revision=revision+1 WHERE id=?",[$now,$id]);
            if($mv['invite_id']!==null){q($db,"UPDATE family_invites SET sent_at='',revision=revision+1,updated_at=? WHERE id=?",[$now,$mv['invite_id']]);lookupStopAutoAssign($db,(int)$mv['invite_id']);}
            logEntry($db,"Cá nhân: thu hồi link {$mv['invite_label']} của {$mv['email']}, trả về kho {$mv['to_family_name']}");
        }elseif($action==='reassign'){
            if(!$open||!$live)fail('Chỉ đổi link cho khách đang chờ vào Family mới.',409);
            $i=is_int($d['invite_id']??null)?one($db,'SELECT * FROM family_invites WHERE id=?',[$d['invite_id']]):false;
            if(!$i||(int)$i['family_id']!==(int)$mv['to_family_id']||!is_int($d['invite_revision']??null)||(int)$i['revision']!==$d['invite_revision'])fail('Link mời đã thay đổi. Tải lại rồi chọn lại.',409);
            if($mv['invite_id']!==null&&(int)$i['id']===(int)$mv['invite_id'])fail('Chọn link khác link hiện tại.');
            if(lookupInviteState($db,$i)!=='ready')fail('Link mời đã được giao, đã gửi hoặc đã dùng. Chọn link khác.',409);
            if($mv['invite_id']!==null)q($db,'UPDATE family_invites SET revision=revision+1,updated_at=? WHERE id=?',[$now,$mv['invite_id']]);
            q($db,'UPDATE family_invites SET revision=revision+1,updated_at=? WHERE id=?',[$now,$i['id']]);
            q($db,"UPDATE member_moves SET invite_id=?,invite_label=?,state='assigned',report_reason='',report_note='',reported_at='',opened_at='',updated_at=?,revision=revision+1 WHERE id=?",[$i['id'],$i['label'],$now,$id]);
            logEntry($db,"Cá nhân: đổi link của {$mv['email']} sang ".($i['label']?:'#'.$i['id']));
        }elseif($action==='dismiss'){
            if($open&&$live)fail('Khách đang chờ vào nhóm. Ghi nhận đã vào hoặc thu hồi link trước khi ẩn.',409);
            q($db,'UPDATE member_moves SET dismissed_at=?,updated_at=?,revision=revision+1 WHERE id=?',[$now,$now,$id]);
        }else fail('Thao tác chuyển nhóm không hợp lệ.');
        return ['ok'=>true];
    });
}

function lookupAdminState(PDO $db): array {
    $salt=lookupSalt($db);
    $refs=all($db,"SELECT mv.id,mv.invite_id,mv.state,mv.email,mv.customer_name,mv.to_family_id,mv.member_id,m.family_id AS member_family_id FROM member_moves mv LEFT JOIN members m ON m.id=mv.member_id WHERE mv.invite_id IS NOT NULL AND mv.state<>'cancelled' ORDER BY mv.id");
    $byInvite=[];foreach($refs as $r)$byInvite[(int)$r['invite_id']][]=$r;
    $invites=array_map(function($i)use($byInvite){$h=lookupInviteHolder($byInvite[(int)$i['id']]??[]);return [...$i,'expires_on'=>lookupInviteExpiry($i['sent_on']),'holder_state'=>($i['retired_at']??'')!==''?'retired':($h['state']==='ready'&&$i['sent_at']!==''?'sent':$h['state']),'holder_move_id'=>$h['move']?(int)$h['move']['id']:null,'holder_email'=>$h['move']['email']??'','holder_name'=>$h['move']['customer_name']??''];},all($db,'SELECT * FROM family_invites ORDER BY family_id,id'));
    $moves=array_map(function($mv){$live=$mv['member_family_id']!==null&&$mv['to_family_id']!==null&&(int)$mv['member_family_id']===(int)$mv['to_family_id'];return [...$mv,'live'=>$live,'effective_state'=>in_array($mv['state'],LOOKUP_OPEN_STATES,true)&&!$live?'stale':$mv['state']];},all($db,"SELECT mv.*,m.family_id AS member_family_id FROM member_moves mv LEFT JOIN members m ON m.id=mv.member_id WHERE mv.dismissed_at='' ORDER BY mv.id DESC LIMIT 500"));
    $codes=[];foreach(all($db,'SELECT DISTINCT email FROM members') as $r)$codes[$r['email']]=lookupCodeFor($db,$r['email'],$salt);
    // Gmail import needs the Google Sheet connection (same Apps Script). Plain query: no DDL inside the state audit.
    $gmail=false;$mailbox='';try{$gmail=(bool)one($db,"SELECT name FROM family_sheet_state WHERE name='config'");$row=one($db,"SELECT value FROM family_sheet_state WHERE name='gmail_mailbox'");$mailbox=$row?(string)json_decode($row['value'],true):'';}catch(Throwable $e){}
    return ['lookup_supported'=>true,'gmail_import'=>$gmail,'gmail_mailbox'=>$mailbox,'invite_base_email'=>LOOKUP_INVITE_MAIL_INBOX,'invite_mails'=>array_map(fn($r)=>[...$r,'id'=>(int)$r['id'],'family_id'=>(int)$r['family_id'],'auto_assign'=>(int)$r['auto_assign']],all($db,'SELECT id,family_id,email,created_at,auto_assign FROM invite_mails ORDER BY id')),'lookup_settings'=>lookupSettings($db),'family_statuses'=>all($db,'SELECT family_id,status,note,updated_at,revision,notice,notice_at,notice_video,notice_link,notice_link_note FROM family_statuses'),'media'=>array_map(fn($m)=>[...$m,'size'=>(int)$m['size']],all($db,'SELECT id,name,size FROM media WHERE ready=1')),'message_templates'=>lookupMessageTemplates($db),'invites'=>$invites,'moves'=>$moves,'lookup_codes'=>(object)$codes,
        // Open reports, and the ones handled in the last week for context.
        'customer_reports'=>array_map(fn($r)=>[...$r,'id'=>(int)$r['id'],'member_id'=>$r['member_id']===null?null:(int)$r['member_id'],'family_id'=>$r['family_id']===null?null:(int)$r['family_id'],'revision'=>(int)$r['revision']],all($db,"SELECT * FROM customer_reports WHERE handled_at='' OR handled_at>? ORDER BY id DESC LIMIT 300",[gmdate('Y-m-d\TH:i:s.000\Z',time()-604800)])),
        'problem_reasons'=>LOOKUP_PROBLEM_REASONS,'telegram'=>lookupTelegramState($db),'backup_auto'=>lookupBackupAutoState($db),'todos'=>lookupTodoList($db),'amount_presets'=>lookupAmountPresets($db),'gen_mails'=>lookupGenMails($db),'family_followups'=>lookupFollowupList($db),'followup_order'=>lookupFollowupOrder($db)];
}

// ---- Public lookup (customer) ----
// A customer of this Family who has not joined yet ("Đã mời, chưa vào" or "Mua mới") gets one
// ready link of the Family's own pool the first time they look up their Gmail. The link is
// held for them (never handed to anyone else) and ticked Đã gửi.
// Only Mua mới takes a link by itself on lookup. "Đã mời, chưa vào" is handled like a customer already
// in the group (the shop invited them directly): no waiting page and no leftover link.
function lookupJoinable(array $m): bool {return $m['membership_status']==='new';}
function lookupAllocateJoin(PDO $db,array $m,array $status,array $period): bool {
    // Customers past their expiry date still get a link: they renew, they just have not paid yet.
    if($status['status']!=='active'||$m['membership_status']==='invited')return false;
    $pending=one($db,"SELECT * FROM member_moves WHERE member_id=? AND to_family_id=? AND state<>'cancelled' AND dismissed_at='' ORDER BY id DESC LIMIT 1",[$m['id'],$m['family_id']]);
    if($pending?!(in_array($pending['state'],LOOKUP_OPEN_STATES,true)&&$pending['invite_id']===null):!lookupJoinable($m))return false;
    $f=lookupActiveFamily($db,(int)$m['family_id']);if(!$f)return false;$today=today();$invite=null;
    foreach(all($db,"SELECT * FROM family_invites WHERE family_id=? AND sent_at='' AND retired_at='' ORDER BY CASE WHEN sent_on='' THEN 1 ELSE 0 END,sent_on,id",[$f['id']]) as $i)if(lookupInviteHolder(lookupInviteRefs($db,(int)$i['id']))['state']==='ready'&&($i['sent_on']===''||lookupInviteExpiry($i['sent_on'])>=$today)){$invite=$i;break;}
    if(!$invite)return false;
    $time=lookupNow();
    if($pending)q($db,'UPDATE member_moves SET invite_id=?,invite_label=?,updated_at=?,revision=revision+1 WHERE id=?',[$invite['id'],$invite['label'],$time,$pending['id']]);
    else q($db,"INSERT INTO member_moves(member_id,email,customer_name,from_family_id,from_family_name,from_status,from_note,to_family_id,to_family_name,invite_id,invite_label,state,created_at,updated_at) VALUES (?,?,?,NULL,'','active','',?,?,?,?,'assigned',?,?)",[$m['id'],$m['email'],$m['customer_name'],$f['id'],$f['name'],$invite['id'],$invite['label'],$time,$time]);
    q($db,'UPDATE family_invites SET sent_at=?,revision=revision+1,updated_at=? WHERE id=?',[$time,$time,$invite['id']]);
    logEntry($db,'Tự động: giao link mời '.($invite['label']?:'#'.$invite['id'])." của {$f['name']} cho {$m['email']} khi khách tra cứu");
    return true;
}
function lookupResult(PDO $db,string $address): array {
    $items=[];
    foreach(all($db,"SELECT m.*,f.name AS family_name FROM members m JOIN families f ON f.id=m.family_id WHERE m.email=? AND f.archived_at='' ORDER BY m.id",[$address]) as $m){
        $status=lookupStatusRow($db,(int)$m['family_id']);$period=expiry($m['expires_at']);$allocated=lookupAllocateJoin($db,$m,$status,$period);
        $latest=one($db,"SELECT * FROM member_moves WHERE member_id=? AND state<>'cancelled' AND dismissed_at='' ORDER BY id DESC LIMIT 1",[$m['id']]);$move=null;
        // A "Đã mời, chưa vào" customer sees the Family as usual unless the shop gave them a link.
        if($latest&&$m['membership_status']==='invited'&&in_array($latest['state'],LOOKUP_OPEN_STATES,true)&&$latest['invite_id']===null)$latest=null;
        if($latest&&$latest['to_family_id']!==null&&(int)$latest['to_family_id']===(int)$m['family_id']){
            $open=in_array($latest['state'],LOOKUP_OPEN_STATES,true);$invite=$open&&$latest['invite_id']!==null?one($db,'SELECT * FROM family_invites WHERE id=?',[$latest['invite_id']]):false;
            // A link shown to its customer is ticked Đã gửi, so it is never handed to someone else.
            if($invite&&$invite['sent_at']==='')q($db,'UPDATE family_invites SET sent_at=?,revision=revision+1,updated_at=? WHERE id=?',[lookupNow(),lookupNow(),$invite['id']]);
            $source=$latest['from_family_id']!==null&&lookupActiveFamily($db,(int)$latest['from_family_id'])?lookupStatusRow($db,(int)$latest['from_family_id']):null;
            $move=['id'=>(int)$latest['id'],'kind'=>$latest['from_family_id']===null&&$latest['from_family_name']===''?'join':'move','state'=>$latest['state'],'from_family_name'=>$latest['from_family_name'],'from_status'=>$source?$source['status']:$latest['from_status'],'from_note'=>$source?$source['note']:$latest['from_note'],'invite_url'=>$invite?$invite['url']:'','invite_expires_on'=>$invite?lookupInviteExpiry($invite['sent_on']):'','report_reason'=>$latest['report_reason'],'reported_at'=>$latest['reported_at'],'opened_at'=>$latest['opened_at'],'joined_at'=>$latest['joined_at']];
        }
        $waiting=!$allocated&&!$move&&lookupJoinable($m)&&$status['status']==='active';$problem=lookupLatestReport($db,(int)$m['id']);
        $view=$move&&in_array($move['state'],LOOKUP_OPEN_STATES,true)?'move':(in_array($status['status'],LOOKUP_PROBLEM_STATUSES,true)?'incident':(($problem['state']??'')==='open'?'reported':($waiting?'waiting':($period['expiry_status']==='expired'?'expired':'normal'))));
        $items[]=['member_ref'=>(int)$m['id'],'problem'=>$problem,'family_name'=>$m['family_name'],'plan_months'=>(int)$m['plan_months'],'expires_at'=>$m['expires_at'],...$period,'membership_status'=>$m['membership_status'],'status'=>$status['status'],'status_note'=>$status['note'],'notice'=>(string)($status['notice']??''),'notice_at'=>(string)($status['notice_at']??''),'notice_video'=>lookupVideoUrl($db,(string)($status['notice_video']??'')),'notice_link'=>(string)($status['notice_link']??''),'notice_link_note'=>(string)($status['notice_link_note']??''),'status_updated_at'=>$status['updated_at'],'view'=>$view,'move'=>$move];
    }
    return ['email'=>$address,'today'=>today(),'shop'=>lookupShopFor($db),'items'=>$items];
}
function lookupBlocked(PDO $db,string $name,int $limit): bool {$r=one($db,'SELECT * FROM lookup_attempts WHERE name=?',[$name]);return $r&&(int)$r['window_end']>lookupMs()&&(int)$r['count']>=$limit;}
function lookupBump(PDO $db,string $name): void {
    $r=one($db,'SELECT * FROM lookup_attempts WHERE name=?',[$name]);$t=lookupMs();
    if(!$r)q($db,'INSERT INTO lookup_attempts(name,window_end,count) VALUES (?,?,1)',[$name,$t+LOOKUP_WINDOW_MS]);
    elseif((int)$r['window_end']<=$t)q($db,'UPDATE lookup_attempts SET window_end=?,count=1 WHERE name=?',[$t+LOOKUP_WINDOW_MS,$name]);
    else q($db,'UPDATE lookup_attempts SET count=count+1 WHERE name=?',[$name]);
}
function lookupVerify(PDO $db,array $d,string $ip): array {
    $t=lookupMs();q($db,'DELETE FROM lookup_sessions WHERE expires_at<=?',[$t]);q($db,'DELETE FROM lookup_attempts WHERE window_end<=?',[$t]);
    $address=email($d['email']??'');$code=lookupNormalizeCode($d['code']??'');
    if($code==='')fail('Mã tra cứu gồm 6 ký tự chữ và số trong tin nhắn shop gửi bạn.');
    $keys=[['ip:'.substr($ip!==''?$ip:'unknown',0,100),LOOKUP_IP_LIMIT],['email:'.$address,LOOKUP_EMAIL_LIMIT]];
    foreach($keys as [$name,$limit])if(lookupBlocked($db,$name,$limit))fail('Bạn đã thử quá nhiều lần. Đợi 15 phút rồi thử lại.',429);
    $active=one($db,"SELECT m.id FROM members m JOIN families f ON f.id=m.family_id WHERE m.email=? AND f.archived_at='' LIMIT 1",[$address]);
    if(!$active||!hash_equals(lookupCodeFor($db,$address),$code)){foreach($keys as [$name])lookupBump($db,$name);fail('Gmail hoặc mã tra cứu không đúng. Kiểm tra lại tin nhắn shop gửi bạn.',401);}
    q($db,'DELETE FROM lookup_attempts WHERE name=?',['email:'.$address]);
    $token=bin2hex(random_bytes(32));q($db,'INSERT INTO lookup_sessions(token_hash,email,expires_at) VALUES (?,?,?)',[hash('sha256',$token),$address,$t+LOOKUP_SESSION_MS]);
    return ['token'=>$token,'result'=>lookupResult($db,$address)];
}
function lookupSessionEmail(PDO $db,mixed $token): ?string {
    if(!is_string($token)||!preg_match('/^[a-f0-9]{64}$/D',$token))return null;
    $r=one($db,'SELECT * FROM lookup_sessions WHERE token_hash=?',[hash('sha256',$token)]);return $r&&(int)$r['expires_at']>lookupMs()?$r['email']:null;
}
function lookupCustomerMove(PDO $db,string $address,array $d): array {
    if(!is_int($d['move_id']??null))fail('Thiếu thông tin lượt chuyển nhóm.');
    $mv=one($db,'SELECT mv.* FROM member_moves mv JOIN members m ON m.id=mv.member_id WHERE mv.id=? AND m.email=? AND m.family_id=mv.to_family_id',[$d['move_id'],$address]);
    if(!$mv)fail('Không tìm thấy lượt chuyển nhóm của bạn. Tải lại trang.',404);return $mv;
}
function lookupCustomerOpen(PDO $db,string $address,array $d): array {
    $mv=lookupCustomerMove($db,$address,$d);
    if($mv['state']==='assigned'){q($db,"UPDATE member_moves SET state='opened',opened_at=?,updated_at=?,revision=revision+1 WHERE id=?",[lookupNow(),lookupNow(),$mv['id']]);logEntry($db,"Khách $address mở link vào {$mv['to_family_name']}");}
    return ['ok'=>true];
}
function lookupCustomerJoined(PDO $db,string $address,array $d): array {
    $mv=lookupCustomerMove($db,$address,$d);
    if(in_array($mv['state'],LOOKUP_OPEN_STATES,true))transaction($db,function()use($db,$mv,$address){
        q($db,"UPDATE member_moves SET state='joined',joined_at=?,updated_at=?,revision=revision+1 WHERE id=?",[lookupNow(),lookupNow(),$mv['id']]);
        q($db,"UPDATE members SET membership_status='active',renewal_revision=renewal_revision+1 WHERE id=?",[$mv['member_id']]);
        logEntry($db,"Khách $address xác nhận đã vào {$mv['to_family_name']}");
    });
    return lookupResult($db,$address);
}
function lookupCustomerReport(PDO $db,string $address,array $d): array {
    $mv=lookupCustomerMove($db,$address,$d);
    if(!in_array($mv['state'],LOOKUP_OPEN_STATES,true))fail('Lượt chuyển nhóm này đã xong. Tải lại trang.',409);
    $reason=$d['reason']??null;if(!in_array($reason,LOOKUP_REPORT_REASONS,true))fail('Chọn lỗi Google báo.');$note=text($d['note']??'',500);
    q($db,"UPDATE member_moves SET state='failed',report_reason=?,report_note=?,reported_at=?,updated_at=?,revision=revision+1 WHERE id=?",[$reason,$note,lookupNow(),lookupNow(),$mv['id']]);
    logEntry($db,"Khách $address báo không vào được {$mv['to_family_name']}: $reason".($note!==''?" · $note":''));
    return lookupResult($db,$address);
}
// A customer still waiting for a link makes the server read Gmail itself (at most once a minute),
// so a new invitation reaches the customer page without the shop pressing Lấy link mời.
function lookupNeedsLink(array $result): bool {
    foreach($result['items']??[] as $i)if($i['view']==='waiting'||($i['view']==='move'&&($i['move']['invite_url']??'')===''))return true;
    return false;
}
function lookupAutoImport(PDO &$db,array $c): bool {
    if(!function_exists('sheetsGmailInvites')||!function_exists('sheetsSettings'))return false;
    try{if(!sheetsSettings($db,$c))return false;}catch(Throwable $e){return false;}
    if(lookupMs()-(int)lookupStored($db,'gmail_auto_at')<60000)return false;
    lookupStore($db,'gmail_auto_at',(string)lookupMs());
    try{$r=sheetsGmailInvites($db,$c,$GLOBALS['family_gmail_transport']??null);return ($r['added']??0)+($r['updated']??0)>0;}catch(Throwable $e){error_log('Automatic Gmail invite import failed.');return false;}
}
function lookupWithFreshLinks(PDO &$db,array $c,array $result): array {
    return lookupNeedsLink($result)&&lookupAutoImport($db,$c)?lookupResult($db,$result['email']):$result;
}
function lookupCookie(array $c,string $token,int $age): void {
    setcookie('fam_lookup',$token,['expires'=>$age>0?time()+$age:1,'path'=>'/api/lookup','secure'=>$c['secure'],'httponly'=>true,'samesite'=>'Strict']);
}
// Guide videos on the lookup page (rời nhóm, vào nhóm). One-click update ships only code files, so each
// MP4 travels as base64 inside family-private/guide-video*.php (made by scripts/package-php.py).
// Byte ranges let phones start and seek the video.
const LOOKUP_GUIDE_VIDEOS=['/api/lookup/guide-video'=>'guide-video.php','/api/lookup/guide-video/join'=>'guide-video-join.php','/api/lookup/guide-video/travel'=>'guide-video-travel.php','/api/lookup/guide-video/join-seller'=>'guide-video-join-seller.php'];
function lookupGuideVideo(string $name): never {
    $file=__DIR__.'/'.$name;$data=is_file($file)?base64_decode((string)(require $file),true):false;
    if(!is_string($data)||$data==='')fail('Không tìm thấy.',404);
    $size=strlen($data);$start=0;$end=$size-1;
    if(preg_match('/^bytes=(\d*)-(\d*)$/D',(string)($_SERVER['HTTP_RANGE']??''),$m)&&($m[1]!==''||$m[2]!=='')){
        if($m[1]==='')$start=max(0,$size-(int)$m[2]);else{$start=(int)$m[1];if($m[2]!=='')$end=min($end,(int)$m[2]);}
        if($start>$end){http_response_code(416);header("Content-Range: bytes */$size");exit;}
        http_response_code(206);header("Content-Range: bytes $start-$end/$size");
    }
    header('Content-Type: video/mp4');header('Accept-Ranges: bytes');header('Content-Length: '.($end-$start+1));
    if(($_SERVER['REQUEST_METHOD']??'GET')!=='HEAD')echo substr($data,$start,$end-$start+1);
    exit;
}
// 0.46.0: the Inter fonts of style.css (public/fonts in the source), as base64 in family-private/font-*.php for the
// same reason as the videos. Also for the sign-in page, so api.php serves them before the access-password check.
const FAMILY_FONTS=['inter-400','inter-600','inter-display-500'];
function familyFont(string $name): never {
    $file=__DIR__.'/font-'.$name.'.php';$data=in_array($name,FAMILY_FONTS,true)&&is_file($file)?base64_decode((string)(require $file),true):false;
    if(!is_string($data)||$data==='')fail('Không tìm thấy.',404);
    header('Content-Type: font/woff');header('Content-Length: '.strlen($data));header('Cache-Control: public, max-age=604800');
    if(($_SERVER['REQUEST_METHOD']??'GET')!=='HEAD')echo $data;
    exit;
}
// Public routes run before the access-password check. Sign-in is outside the audit
// transaction so its attempt counter survives an error answer.
function lookupRequest(PDO $db,array $c,string $route,string $method): never {
    // $db is passed by reference below: the Gmail read may reconnect to MySQL.
    if($route==='/api/lookup/info'&&$method==='GET')reply(['shop'=>lookupShopFor($db)]);
    if($route==='/api/lookup/verify'&&$method==='POST'){$r=lookupVerify($db,body(),(string)($_SERVER['REMOTE_ADDR']??''));lookupCookie($c,$r['token'],3600);reply(lookupWithFreshLinks($db,$c,$r['result']));}
    $token=$_COOKIE['fam_lookup']??'';
    if($route==='/api/lookup/logout'&&$method==='POST'){if(is_string($token)&&preg_match('/^[a-f0-9]{64}$/D',$token))q($db,'DELETE FROM lookup_sessions WHERE token_hash=?',[hash('sha256',$token)]);lookupCookie($c,'',0);reply(['ok'=>true]);}
    $address=lookupSessionEmail($db,$token);
    if($route==='/api/lookup/me'&&$method==='GET')reply($address?lookupWithFreshLinks($db,$c,lookupResult($db,$address)):['signed_in'=>false]);
    if(!$address)fail('Phiên tra cứu đã hết. Nhập lại Gmail và mã tra cứu.',401);
    $actions=['/api/lookup/open'=>['Khách mở link mời','lookupCustomerOpen'],'/api/lookup/joined'=>['Khách xác nhận vào nhóm','lookupCustomerJoined'],'/api/lookup/report'=>['Khách báo lỗi vào nhóm','lookupCustomerReport'],'/api/lookup/problem'=>['Khách báo mất Premium','lookupCustomerProblem']];
    if(isset($actions[$route])&&$method==='POST'){$d=body();beginAudit($db,$actions[$route][0],'Khách tra cứu');reply($actions[$route][1]($db,$address,$d));}
    fail('Không tìm thấy.',404);
}
// Admin routes; called after the access-password check inside the request audit scope.
// ---- Việc cần làm: personal reminders on Tổng quan, written ahead for a given day ----
function lookupTodoRow(array $r): array {return [...$r,'id'=>(int)$r['id']];}
function lookupTodoList(PDO $db): array {
    // Open items, plus those ticked in the last 3 days so today's finished work stays visible.
    $since=(new DateTimeImmutable('now',new DateTimeZone('UTC')))->modify('-3 days')->format('Y-m-d\TH:i:s.v\Z');
    return array_map('lookupTodoRow',all($db,"SELECT * FROM todos WHERE done_at='' OR done_at>? ORDER BY due_on='',due_on,id LIMIT 500",[$since]));
}
function lookupTodoFields(array $d,bool $partial): array {
    $out=[];
    if(!$partial||array_key_exists('text',$d)){
        if(!is_string($d['text']??null))fail('Nội dung việc không hợp lệ.');
        $value=trim((string)preg_replace('/\s+/u',' ',$d['text']));
        if($value==='')fail('Nhập nội dung việc cần làm.');
        if(!preg_match('//u',$value)||preg_match_all('/./us',$value)>300)fail('Nội dung việc tối đa 300 ký tự.');
        $out['text']=$value;
    }
    if(!$partial||array_key_exists('due_on',$d))$out['due_on']=calendarDate($d['due_on']??'');
    if(array_key_exists('done',$d)){if(!is_bool($d['done']))fail('Trạng thái việc không hợp lệ.');$out['done']=$d['done'];}
    return $out;
}
function lookupSaveTodo(PDO $db,?int $id,array $d): array {
    $f=lookupTodoFields($d,$id!==null);$now=lookupNow();
    if($id===null){
        if((int)one($db,"SELECT COUNT(*) AS n FROM todos WHERE done_at=''")['n']>=500)fail('Danh sách đã có 500 việc chưa xong. Xóa bớt việc cũ trước.');
        q($db,'INSERT INTO todos(text,due_on,done_at,created_at,updated_at) VALUES (?,?,?,?,?)',[$f['text'],$f['due_on'],!empty($f['done'])?$now:'',$now,$now]);
        return lookupTodoRow(one($db,'SELECT * FROM todos WHERE id=?',[(int)$db->lastInsertId()]));
    }
    $r=one($db,'SELECT * FROM todos WHERE id=?',[$id]);if(!$r)fail('Không tìm thấy việc này.',404);
    $done=!array_key_exists('done',$f)?$r['done_at']:($f['done']?($r['done_at']?:$now):'');
    q($db,'UPDATE todos SET text=?,due_on=?,done_at=?,updated_at=? WHERE id=?',[$f['text']??$r['text'],$f['due_on']??$r['due_on'],$done,$now,$id]);
    return lookupTodoRow(one($db,'SELECT * FROM todos WHERE id=?',[$id]));
}
function lookupDeleteTodo(PDO $db,int $id): array {
    if(!one($db,'SELECT id FROM todos WHERE id=?',[$id]))fail('Không tìm thấy việc này.',404);
    q($db,'DELETE FROM todos WHERE id=?',[$id]);return ['ok'=>true];
}
// Family cần xử lý (Tổng quan): a Family is due one month after its ngày trial (lookupFamilyDue).
// Hold: it leaves the list for 3 days and comes back tagged Đã hold, with only Gia hạn and Đổi Family.
// Gia hạn: ngày trial becomes the day picked (the time picked, default now, is kept here) and the Family's
// Ghi chú says when, on its first line (lookupRenewalNote).
// Đổi Family: a new owner Gmail as in Fix lỗi → Đổi sang mail mới, ngày trial = the day picked; the shop types
// the new owner's Kho details later. Rows stay for the time shown on the Family and in the list.
function lookupFamilyDue(string $trial): string {if($trial==='')return '';try{return purchaseExpiry($trial,1);}catch(FamilyError){return '';}}
function lookupDmy(string $day): string {return $day===''?'':implode('/',array_reverse(explode('-',$day)));}
// "Đã gia hạn lúc 10h30 ngày 04/12/2026" on the first line, replacing the line of the previous renewal (and a
// hand-written one such as "FAM GH 14h57"); the rest of the note stays. Same rule as familyRenewalNote in domain.js.
function lookupRenewalNote(string $note,string $at): string {
    $line='Đã gia hạn lúc '.substr($at,11,2).'h'.substr($at,14,2).' ngày '.lookupDmy(substr($at,0,10));
    $rest=trim(implode("\n",array_filter(preg_split('/\r?\n/u',$note),fn($text)=>!preg_match('/^\s*(đã gia hạn lúc\b|(fam\s+)?gh\s+\d{1,2}\s*[h:]\s*\d{2}\b)/iu',$text))));
    return mb_substr($rest!==''?"$line\n$rest":$line,0,1000);
}
function lookupFollowupList(PDO $db): array {
    $since=gmdate('Y-m-d\TH:i:s.000\Z',time()-200*86400);
    return array_map(fn($r)=>[...$r,'id'=>(int)$r['id'],'family_id'=>(int)$r['family_id']],all($db,'SELECT id,family_id,due_on,action,until_on,acted_at,note,created_at,hidden_at FROM family_followups WHERE created_at>? ORDER BY id DESC LIMIT 2000',[$since]));
}
// The time picked in the dialog, Vietnam time as the field sends it ("2026-12-04T10:13"); not after today.
function lookupFollowupMoment(mixed $value): array {
    if(!is_string($value)||!preg_match('/^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d$/D',$value))fail('Nhập thời gian hợp lệ.');
    $day=calendarDate(substr($value,0,10));if($day>today())fail('Thời gian không được sau hôm nay.');
    return ['day'=>$day,'at'=>$value];
}
function lookupFollowupFamily(PDO $db,mixed $id,array $d): array {
    $f=lookupActiveFamily($db,$id);if(!$f)fail('Không tìm thấy Family đang hoạt động.',404);
    if(($d['expected_trial_date']??null)!==$f['trial_date'])fail('Ngày trial của Family đã thay đổi. Tải lại trang rồi thử lại.',409);
    return $f;
}
function lookupHoldFamily(PDO $db,array $d): array {
    $f=lookupFollowupFamily($db,$d['family_id']??null,$d);$due=lookupFamilyDue($f['trial_date']);$current=today();
    if($due===''||$due>$current)fail('Family chưa đến hạn.',409);
    if(one($db,"SELECT id FROM family_followups WHERE family_id=? AND due_on=? AND action='hold'",[$f['id'],$due]))fail('Family này đã hold cho lần đến hạn này.',409);
    // Until 3 days after the due date, whatever day Hold is pressed (holdUntil in domain.js, 0.42.1).
    $until=(new DateTimeImmutable($due,new DateTimeZone('UTC')))->modify('+3 days')->format('Y-m-d');$time=lookupNow();
    q($db,"INSERT INTO family_followups(family_id,due_on,action,until_on,acted_at,note,created_at) VALUES (?,?,'hold',?,?,'',?)",[$f['id'],$due,$until,$time,$time]);
    logEntry($db,"Cá nhân: hold {$f['name']} (đến hạn ".lookupDmy($due).'), hiện lại ngày '.lookupDmy($until));
    return ['ok'=>true,'due_on'=>$due,'until_on'=>$until];
}
// Kéo thả (0.48.0), as orderFollowups in lookup.js: one row 'followup_order' in lookup_settings, Family ids, the last
// arranged first; each list shows those first in this order, then the others by due date; reset forgets the whole order.
// At most 150 ids, 1000 characters.
function lookupFollowupOrder(PDO $db): array {
    $row=one($db,"SELECT value FROM lookup_settings WHERE name='followup_order'");if(!$row)return [];
    return array_values(array_filter(array_map('intval',explode(',',(string)$row['value'])),fn($n)=>$n>0));
}
function lookupOrderFollowups(PDO $db,array $d): array {
    $ids=$d['order']??null;$reset=$d['reset']??false;
    if(!is_array($ids)||!array_is_list($ids)||!$ids||count($ids)>500||!is_bool($reset))fail('Thứ tự Family không hợp lệ.');
    foreach($ids as $id)if(!is_int($id)||$id<=0)fail('Thứ tự Family không hợp lệ.');
    if(count(array_unique($ids))!==count($ids))fail('Thứ tự Family không hợp lệ.');
    $active=array_flip(array_map('intval',array_column(all($db,"SELECT id FROM families WHERE archived_at=''"),'id')));
    foreach($ids as $id)if(!isset($active[$id]))fail('Danh sách Family đã thay đổi. Tải lại trang rồi sắp xếp lại.',409);
    $placed=array_flip($ids);$rest=array_values(array_filter(lookupFollowupOrder($db),fn($id)=>!isset($placed[$id])&&isset($active[$id])));
    $next=$reset?[]:array_slice([...$ids,...$rest],0,150);while(strlen(implode(',',$next))>1000)array_pop($next);
    q($db,"DELETE FROM lookup_settings WHERE name='followup_order'");
    if($next)q($db,"INSERT INTO lookup_settings(name,value) VALUES ('followup_order',?)",[implode(',',$next)]);
    logEntry($db,$reset?'Cá nhân: xếp '.count($ids).' Family cần xử lý về thứ tự ngày đến hạn':'Cá nhân: sắp xếp '.count($ids).' Family cần xử lý');
    return ['ok'=>true,'order'=>$next];
}
// Thống kê → Family đã xử lý (0.50.0), as hideHandled in lookup.js: Xóa takes a Gia hạn / Đổi Family off that list;
// the row stays (its time is the "lúc 21:07" of the Family's ngày trial).
function lookupHideHandled(PDO $db,int $id): array {
    $row=one($db,"SELECT x.id,x.action,x.acted_at,x.note,f.name FROM family_followups x JOIN families f ON f.id=x.family_id WHERE x.id=? AND x.action IN ('renew','switch') AND x.hidden_at=''",[$id]);
    if(!$row)fail('Không tìm thấy case đã xử lý này. Tải lại trang rồi thử lại.',404);
    q($db,'UPDATE family_followups SET hidden_at=? WHERE id=?',[lookupNow(),$row['id']]);
    logEntry($db,'Cá nhân: xóa khỏi Family đã xử lý: '.$row['name'].' ('.($row['action']==='renew'?'gia hạn':'đổi '.$row['note']).' lúc '.substr((string)$row['acted_at'],11,5).' '.lookupDmy(substr((string)$row['acted_at'],0,10)).')');
    return ['ok'=>true,'id'=>(int)$row['id']];
}
function lookupUnholdFamily(PDO $db,int $id): array {
    $r=one($db,"SELECT x.id,f.name FROM family_followups x JOIN families f ON f.id=x.family_id WHERE x.id=? AND x.action='hold'",[$id]);if(!$r)fail('Không tìm thấy lượt hold này.',404);
    q($db,'DELETE FROM family_followups WHERE id=?',[$r['id']]);logEntry($db,"Cá nhân: bỏ hold {$r['name']}");
    return ['ok'=>true];
}
function lookupRenewFamily(PDO $db,int $id,array $d): array {
    $f=lookupFollowupFamily($db,$id,$d);$m=lookupFollowupMoment($d['at']??null);$note=lookupRenewalNote($f['note'],$m['at']);
    q($db,'UPDATE families SET trial_date=?,note=? WHERE id=?',[$m['day'],$note,$f['id']]);
    q($db,"INSERT INTO family_followups(family_id,due_on,action,until_on,acted_at,note,created_at) VALUES (?,?,'renew','',?,'',?)",[$f['id'],lookupFamilyDue($f['trial_date']),$m['at'],lookupNow()]);
    logEntry($db,"Cá nhân: gia hạn {$f['name']} lúc ".substr($m['at'],11,5).' '.lookupDmy(substr($m['at'],0,10)).', ngày trial '.($f['trial_date']!==''?lookupDmy($f['trial_date']).' → ':'').lookupDmy($m['day']));
    return ['ok'=>true,'trial_date'=>$m['day'],'due_on'=>lookupFamilyDue($m['day']),'note'=>$note];
}
function lookupSwitchFamily(PDO $db,int $id,array $d): array {
    $f=lookupFollowupFamily($db,$id,$d);
    if(($d['expected_manager_email']??null)!==$f['manager_email'])fail('Mail chủ Family đã thay đổi. Tải lại trang rồi thử lại.',409);
    requireNoOpenIssue($db,(int)$f['id']);
    $replacement=email($d['replacement_email']??'');if($replacement===$f['manager_email'])fail('Mail mới cần khác mail hiện tại.');
    $m=lookupFollowupMoment($d['at']??null);$time=lookupNow();
    $done=issueReplaceManager($db,$f,$replacement,$time,$time,$d['invite_count']??0,$m['day']);
    q($db,"INSERT INTO family_followups(family_id,due_on,action,until_on,acted_at,note,created_at) VALUES (?,?,'switch','',?,?,?)",[$f['id'],lookupFamilyDue($f['trial_date']),$m['at'],"{$f['manager_email']} → $replacement",$time]);
    logEntry($db,"Cá nhân: đổi {$f['name']} từ {$f['manager_email']} sang $replacement lúc ".substr($m['at'],11,5).' '.lookupDmy(substr($m['at'],0,10)).', ngày trial '.lookupDmy($m['day']).($done['name']!==$f['name']?', tên Family thành '.$done['name']:'').($done['reused']?' (nhận thông tin Kho đã chuẩn bị của mail mới)':''));
    $h=$done['handover']??['waiting'=>0,'retired'=>0,'invite_mails'=>null];
    return ['ok'=>true,'trial_date'=>$m['day'],'reused'=>$done['reused'],'name'=>$done['name'],'waiting_customers'=>$h['waiting'],'retired_links'=>$h['retired'],...(!empty($h['invite_mails'])?['invite_mails'=>$h['invite_mails']]:[])];
}
function lookupAdminRequest(PDO $db,string $route,string $method): void {
    if($route==='/api/family-followups'&&$method==='POST')reply(lookupHoldFamily($db,body()),201);
    if($route==='/api/family-followups/order'&&$method==='PATCH')reply(lookupOrderFollowups($db,body()));
    if($method==='DELETE'&&preg_match('~^/api/family-followups/(\d+)/handled$~D',$route,$m))reply(lookupHideHandled($db,(int)$m[1]));
    if(preg_match('~^/api/family-followups/(\d+)$~D',$route,$p)&&$method==='DELETE')reply(lookupUnholdFamily($db,(int)$p[1]));
    if(preg_match('~^/api/families/(\d+)/renew$~D',$route,$p)&&$method==='POST')reply(lookupRenewFamily($db,(int)$p[1],body()));
    if(preg_match('~^/api/families/(\d+)/switch$~D',$route,$p)&&$method==='POST')reply(lookupSwitchFamily($db,(int)$p[1],body()));
    if($route==='/api/todos'&&$method==='POST')reply(lookupSaveTodo($db,null,body()),201);
    if(preg_match('~^/api/todos/(\d+)$~D',$route,$p)&&$method==='PATCH')reply(lookupSaveTodo($db,(int)$p[1],body()));
    if(preg_match('~^/api/todos/(\d+)$~D',$route,$p)&&$method==='DELETE')reply(lookupDeleteTodo($db,(int)$p[1]));
    if($route==='/api/invites/delete'&&$method==='POST')reply(lookupDeleteInvites($db,null,body()));
    if(preg_match('~^/api/families/(\d+)/invites/delete$~D',$route,$p)&&$method==='POST')reply(lookupDeleteInvites($db,(int)$p[1],body()));
    if(preg_match('~^/api/families/(\d+)/notice$~D',$route,$p)&&$method==='PATCH')reply(lookupSaveNotice($db,(int)$p[1],body()));
    if(preg_match('~^/api/families/(\d+)/status$~D',$route,$p)&&$method==='PATCH')reply(lookupSaveStatus($db,(int)$p[1],body()));
    if(preg_match('~^/api/invites/(\d+)/holder$~D',$route,$p)&&$method==='PATCH')reply(lookupSetHolder($db,(int)$p[1],body()));
    if(preg_match('~^/api/families/(\d+)/assign-links$~D',$route,$p)&&$method==='POST')reply(lookupAssignFamilyLinks($db,(int)$p[1]));
    if(preg_match('~^/api/invites/(\d+)/recipients$~D',$route,$p)&&$method==='PATCH')reply(lookupSaveRecipients($db,(int)$p[1],body()));
    if(preg_match('~^/api/invites/(\d+)/sent$~D',$route,$p)&&$method==='PATCH')reply(lookupMarkInviteSent($db,(int)$p[1],body()));
    if(preg_match('~^/api/families/(\d+)/hand-over$~D',$route,$p)&&$method==='POST')reply(lookupHandOver($db,(int)$p[1],body()));
    if(preg_match('~^/api/families/(\d+)/invite-mails$~D',$route,$p)&&$method==='DELETE')reply(lookupDeleteInviteMails($db,(int)$p[1],body()));
    if(preg_match('~^/api/families/(\d+)/invite-mails$~D',$route,$p)&&$method==='POST')reply(lookupGenerateInviteMails($db,(int)$p[1],body()),201);
    if($route==='/api/gen-mails'&&$method==='POST')reply(lookupGenerateGenMails($db,body()),201);
    if(preg_match('~^/api/gen-mails/(\d+)$~D',$route,$p)&&$method==='PATCH')reply(lookupSaveGenMailNote($db,(int)$p[1],body()));
    if(preg_match('~^/api/gen-mails/(\d+)$~D',$route,$p)&&$method==='DELETE')reply(lookupDeleteGenMail($db,(int)$p[1]));
    if(preg_match('~^/api/families/(\d+)/invites$~D',$route,$p)&&$method==='POST')reply(lookupSaveInvite($db,(int)$p[1],null,body()),201);
    if(preg_match('~^/api/invites/(\d+)$~D',$route,$p)&&$method==='PATCH')reply(lookupSaveInvite($db,null,(int)$p[1],body()));
    if(preg_match('~^/api/invites/(\d+)$~D',$route,$p)&&$method==='DELETE')reply(lookupDeleteInvite($db,(int)$p[1],body()));
    if($route==='/api/moves'&&$method==='POST')reply(lookupBulkMove($db,body()));
    if(preg_match('~^/api/moves/(\d+)$~D',$route,$p)&&$method==='PATCH')reply(lookupUpdateMove($db,(int)$p[1],body()));
    if($route==='/api/message-templates'&&$method==='PATCH')reply(lookupSaveMessageTemplates($db,body()));
    if($route==='/api/amount-presets'&&$method==='PATCH')reply(lookupSaveAmountPresets($db,body()));
    if($route==='/api/lookup-settings'&&$method==='PATCH')reply(lookupSaveSettings($db,body()));
    if($route==='/api/lookup-codes'&&$method==='POST')reply(lookupRotateCode($db,body()));
    if(preg_match('~^/api/customer-reports/(\d+)$~D',$route,$p)&&$method==='PATCH')reply(lookupHandleReport($db,(int)$p[1],body()));
    if($route==='/api/telegram'&&$method==='POST')reply(lookupConnectTelegram($db,body()));
    if($route==='/api/telegram/test'&&$method==='POST')reply(lookupTestTelegram($db));
    if($route==='/api/backup-auto'&&$method==='POST')reply(lookupSaveBackupAuto($db,body()));
    if($route==='/api/backup-auto/send'&&$method==='POST')reply(lookupSendBackup($db,true));
    if($route==='/api/telegram'&&$method==='DELETE')reply(lookupDisconnectTelegram($db));
}
function lookupAuditAction(string $method,string $route): string {
    if($route==='/api/family-followups/order')return 'Sắp xếp Family cần xử lý';
    if(preg_match('~^/api/family-followups/\d+/handled$~D',$route))return 'Xóa case đã xử lý';
    if($route==='/api/family-followups')return 'Hold Family';
    if(preg_match('~^/api/family-followups/\d+$~D',$route))return 'Bỏ hold Family';
    if(preg_match('~^/api/families/\d+/renew$~D',$route))return 'Gia hạn Family';
    if(preg_match('~^/api/families/\d+/switch$~D',$route))return 'Đổi Family';
    if($route==='/api/invites/delete'||preg_match('~^/api/families/\d+/invites/delete$~D',$route))return 'Xóa link mời';
    if(str_starts_with($route,'/api/media'))return 'Tải video hướng dẫn';
    if(preg_match('~^/api/families/\d+/notice$~D',$route))return 'Sửa thông báo cho khách';
    if(preg_match('~^/api/families/\d+/status$~D',$route))return 'Sửa trạng thái Family';
    if(preg_match('~^/api/families/\d+/invites$~D',$route))return 'Thêm link mời';
    if(preg_match('~^/api/families/\d+/invite-mails$~D',$route))return $method==='DELETE'?'Xóa mail mời':'Tạo mail mời';
    if($route==='/api/gen-mails')return 'Tạo mail mời';
    if(preg_match('~^/api/gen-mails/\d+$~D',$route))return $method==='DELETE'?'Xóa mail mời':'Sửa ghi chú mail mời';
    if(preg_match('~^/api/invites/\d+/recipients$~D',$route))return 'Gán mail cho link mời';
    if(preg_match('~^/api/families/\d+/assign-links$~D',$route))return 'Gán link cho khách';
    if(preg_match('~^/api/invites/\d+/holder$~D',$route))return 'Đổi khách nhận link';
    if(preg_match('~^/api/invites/\d+/sent$~D',$route))return 'Đánh dấu link đã gửi';
    if(preg_match('~^/api/families/\d+/hand-over$~D',$route))return 'Cho khách vào Family mới';
    if(preg_match('~^/api/invites/\d+$~D',$route))return $method==='DELETE'?'Xóa link mời':'Sửa link mời';
    if($route==='/api/moves')return 'Chuyển Family';
    if(preg_match('~^/api/moves/\d+$~D',$route))return 'Sửa chuyển nhóm';
    if($route==='/api/message-templates')return 'Sửa lời nhắn mẫu';
    if($route==='/api/amount-presets')return 'Sửa số tiền có sẵn';
    if($route==='/api/lookup-settings')return 'Sửa trang tra cứu';
    if($route==='/api/lookup-codes')return 'Sửa mã tra cứu';
    if(preg_match('~^/api/customer-reports/\d+$~D',$route))return 'Xử lý khách báo lỗi';
    if($route==='/api/backup-auto/send')return 'Gửi sao lưu lên Telegram';
    if($route==='/api/backup-auto')return 'Sửa sao lưu tự động';
    if(str_starts_with($route,'/api/telegram'))return 'Sửa thông báo Telegram';
    if(str_starts_with($route,'/api/todos'))return 'Sửa việc cần làm';
    return '';
}
