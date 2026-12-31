<?php
declare(strict_types=1);
const VAULT_ITERATIONS=600000;
const VAULT_SESSION_MS=3600000;
function vaultBytes(mixed $value,int $min,?int $max=null): string {
    $max=$max??$min;if(!is_string($value)||strlen($value)>(int)ceil($max/3)*4)throw new RuntimeException('Invalid encrypted data');$bytes=base64_decode($value,true);if($bytes===false||strlen($bytes)<$min||strlen($bytes)>$max||base64_encode($bytes)!==$value)throw new RuntimeException('Invalid encrypted data');return $bytes;
}
function vaultSeal(string $value,string $key,string $aad): array {$iv=random_bytes(12);$tag='';$encrypted=openssl_encrypt($value,'aes-256-gcm',$key,OPENSSL_RAW_DATA,$iv,$tag,$aad,16);if($encrypted===false)throw new RuntimeException('Encryption failed');return ['version'=>1,'iv'=>base64_encode($iv),'tag'=>base64_encode($tag),'data'=>base64_encode($encrypted)];}
function vaultOpen(array $e,string $key,string $aad,int $max=32768): string {if(($e['version']??null)!==1)throw new RuntimeException('Invalid encrypted data');$result=openssl_decrypt(vaultBytes($e['data']??null,1,$max),'aes-256-gcm',$key,OPENSSL_RAW_DATA,vaultBytes($e['iv']??null,12),vaultBytes($e['tag']??null,16),$aad);if($result===false)throw new RuntimeException('Invalid encrypted data');return $result;}
function vaultPassword(mixed $value,string $common=''): string {if(!is_string($value)||!preg_match('//u',$value)||strlen($value)>512||preg_match_all('/./us',$value)<10||preg_match_all('/./us',$value)>128)fail('Mật khẩu kho cần từ 10 đến 128 ký tự.');if($common!==''&&hash_equals($common,$value))fail('Chọn mật khẩu kho khác mật khẩu truy cập website.');return $value;}
function vaultWrap(string $password,string $master): array {$salt=random_bytes(16);$key=hash_pbkdf2('sha256',$password,$salt,VAULT_ITERATIONS,32,true);return ['version'=>1,'kdf'=>'pbkdf2-sha256','iterations'=>VAULT_ITERATIONS,'salt'=>base64_encode($salt),'wrapped_key'=>vaultSeal(base64_encode($master),$key,'family-vault-key-v1')];}
function vaultValidConfig(array $c): void {if(($c['version']??null)!==1||($c['kdf']??null)!=='pbkdf2-sha256'||($c['iterations']??null)!==VAULT_ITERATIONS)throw new RuntimeException('Invalid vault configuration');vaultBytes($c['salt']??null,16);$e=$c['wrapped_key']??[];if(($e['version']??null)!==1)throw new RuntimeException('Invalid vault configuration');vaultBytes($e['iv']??null,12);vaultBytes($e['tag']??null,16);vaultBytes($e['data']??null,1,32768);}
function vaultUnwrap(string $password,array $c): string {vaultValidConfig($c);$key=hash_pbkdf2('sha256',$password,vaultBytes($c['salt'],16),$c['iterations'],32,true);return vaultBytes(vaultOpen($c['wrapped_key'],$key,'family-vault-key-v1'),32);}
function vaultBase32(string $value): string {$alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';$bits=0;$acc=0;$out='';foreach(str_split($value)as $letter){$n=strpos($alphabet,$letter);if($n===false)fail('Khóa 2FA Base32 chỉ dùng A–Z và 2–7; kiểm tra lại khóa từ nơi cấp.');$acc=($acc<<5)|$n;$bits+=5;if($bits>=8){$bits-=8;$out.=chr(($acc>>$bits)&255);$acc&=(1<<$bits)-1;}}if($acc!==0||!in_array($bits,[0,1,2,3,4],true)||strlen($out)<10||strlen($out)>160)fail('Khóa 2FA không hợp lệ. Nhập khóa bí mật, không phải mã 6 số hoặc mã dự phòng.');return $out;}
function vaultTotpConfig(mixed $value): array {
    if(!is_string($value)||strlen($value)>2048)fail('Khóa 2FA không hợp lệ.');$secret=$value;$algorithm='SHA1';$period=30;
    if(str_starts_with(trim($value),'otpauth:')){$url=parse_url(trim($value));if(!$url||($url['scheme']??'')!=='otpauth'||($url['host']??'')!=='totp')fail('Chỉ hỗ trợ khóa TOTP tạo mã theo thời gian.');parse_str($url['query']??'',$params);foreach(['secret','algorithm','period','digits']as $field)if(isset($params[$field])&&!is_string($params[$field]))fail('Thiết lập khóa 2FA không được hỗ trợ.');$secret=$params['secret']??'';$algorithm=strtoupper($params['algorithm']??'SHA1');$period=$params['period']??'30';if(($params['digits']??'6')!=='6')fail('Kho hiện hỗ trợ mã 2FA 6 số.');if(!is_string($secret)||!is_string($period)||!preg_match('/^\d+$/D',$period))fail('Thiết lập khóa 2FA không được hỗ trợ.');$period=(int)$period;}
    $secret=strtoupper(preg_replace('/[\s-]/','',trim($secret)));$secret=rtrim($secret,'=');if($secret==='')return ['secret'=>'','algorithm'=>'SHA1','period'=>30];
    if(!preg_match('/^[A-Z2-7]{16,256}$/D',$secret))fail('Khóa 2FA Base32 chỉ dùng A–Z và 2–7; kiểm tra lại khóa từ nơi cấp.');vaultBase32($secret);if(!in_array($algorithm,['SHA1','SHA256','SHA512'],true)||$period<15||$period>120)fail('Thiết lập khóa 2FA không được hỗ trợ.');return ['secret'=>$secret,'algorithm'=>$algorithm,'period'=>$period];
}
function vaultTotp(array $c,?int $now=null): array {if(!$c['secret'])return ['code'=>'','expires_at'=>null,'period'=>30];$now=$now??(int)floor(microtime(true)*1000);$counter=(int)floor($now/1000/$c['period']);$bytes=pack('N2',(int)floor($counter/4294967296),$counter%4294967296);$digest=hash_hmac(strtolower($c['algorithm']),$bytes,vaultBase32($c['secret']),true);$offset=ord($digest[strlen($digest)-1])&15;$binary=unpack('N',substr($digest,$offset,4))[1]&0x7fffffff;return ['code'=>str_pad((string)($binary%1000000),6,'0',STR_PAD_LEFT),'expires_at'=>($counter+1)*$c['period']*1000,'period'=>$c['period']];}
function vaultTotpText(array $c,string $email): string {return !$c['secret']?'':($c['algorithm']==='SHA1'&&$c['period']===30?$c['secret']:'otpauth://totp/'.rawurlencode($email).'?secret='.$c['secret'].'&algorithm='.$c['algorithm'].'&digits=6&period='.$c['period']);}
function vaultValidateBackup(array $meta,array $items,array $trial=[],bool $trialKey=false): void {
    // Nháp trial may come without a Kho when it carries its own key (0.53.0).
    if(count($meta)>1)throw new RuntimeException('Invalid encrypted vault backup');if(!$meta&&$items)throw new RuntimeException('Missing vault configuration');
    $trialIds=[];$trialNames=[];foreach($trial as $r){if(!is_array($r)||!is_int($r['id']??null)||$r['id']<1||isset($trialIds[$r['id']])||!is_string($r['name']??null)||!preg_match(VAULT_TRIAL_DOC,$r['name'])||isset($trialNames[$r['name']])||!is_int($r['version']??null)||$r['version']<1||!is_string($r['payload']??null)||strlen($r['payload'])>(int)ceil(VAULT_TRIAL_MAX/3)*4+200||!is_string($r['updated_at']??null)||strtotime($r['updated_at'])===false)throw new RuntimeException('Invalid encrypted trial entry');$trialIds[$r['id']]=true;$trialNames[$r['name']]=true;$e=json_decode($r['payload'],true,512,JSON_THROW_ON_ERROR);if(!is_array($e)||($e['version']??null)!==1)throw new RuntimeException('Invalid encrypted trial entry');vaultBytes($e['iv']??null,12);vaultBytes($e['tag']??null,16);vaultBytes($e['data']??null,1,VAULT_TRIAL_MAX);}
    if(!$meta){if($trial&&!$trialKey)throw new RuntimeException('Missing vault configuration');return;}
    if(($meta[0]['name']??'')!=='config'||!is_string($meta[0]['value']??null))throw new RuntimeException('Invalid vault configuration');vaultValidConfig(json_decode($meta[0]['value'],true,512,JSON_THROW_ON_ERROR));$ids=[];$families=[];
    foreach($items as $r){if(!is_int($r['id']??null)||$r['id']<1||isset($ids[$r['id']])||!is_int($r['revision']??null)||$r['revision']<0||!array_key_exists('family_id',$r)||($r['family_id']!==null&&(!is_int($r['family_id'])||$r['family_id']<1||isset($families[$r['family_id']])))||!is_string($r['payload']??null)||strlen($r['payload'])>50000||!is_string($r['created_at']??null)||strtotime($r['created_at'])===false||!is_string($r['updated_at']??null)||strtotime($r['updated_at'])===false)throw new RuntimeException('Invalid encrypted vault entry');$ids[$r['id']]=true;if($r['family_id']!==null)$families[$r['family_id']]=true;$e=json_decode($r['payload'],true,512,JSON_THROW_ON_ERROR);if(($e['version']??null)!==1)throw new RuntimeException('Invalid encrypted vault entry');vaultBytes($e['iv']??null,12);vaultBytes($e['tag']??null,16);vaultBytes($e['data']??null,1,32768);}
}
function vaultMeta(PDO $db): string {return one($db,"SELECT value FROM vault_meta WHERE name='config'")['value']??'';}
function vaultToken(): string {$raw=$_COOKIE['fam_vault']??'';return is_string($raw)&&strlen($raw)<5000?$raw:'';}
function vaultSessionKey(array $c): string {return hash('sha256',"family-vault-session\0".$c['db_password']."\0".$c['access_password']."\0".$c['public_origin'],true);}
// Nháp trial session (0.55.0): opened with the Kho password like the Kho, an hour too, but kept going (trial/keep)
// while a flow with «Không khoá luồng» is on screen; the Kho itself still locks after its own hour.
function vaultTrialToken(): string {$raw=$_COOKIE['fam_trial']??'';return is_string($raw)&&strlen($raw)<200?$raw:'';}
function vaultTrialHash(string $raw): string {return hash('sha256',"family-trial-session\0".$raw);}
function vaultTrialPass(PDO $db): ?array {$raw=vaultTrialToken();if($raw==='')return null;$row=one($db,'SELECT expires_at FROM vault_sessions WHERE token_hash=?',[vaultTrialHash($raw)]);return $row&&(int)$row['expires_at']>microtime(true)*1000?['expires'=>(int)$row['expires_at']]:null;}
function vaultTrialCookie(array $c,string $value,bool $close=false): void {setcookie('fam_trial',$value,['expires'=>$close?1:time()+86400,'path'=>'/api/vault','secure'=>$c['secure'],'httponly'=>true,'samesite'=>'Strict']);}
function vaultIssueTrial(PDO $db,array $c,int $expires,?string &$raw=null): int {$raw=rtrim(strtr(base64_encode(random_bytes(32)),'+/','-_'),'=');$old=vaultTrialToken();if($old!=='')q($db,'DELETE FROM vault_sessions WHERE token_hash=?',[vaultTrialHash($old)]);q($db,'INSERT INTO vault_sessions(token_hash,expires_at) VALUES (?,?)',[vaultTrialHash($raw),$expires]);vaultTrialCookie($c,$raw);return $expires;}
function vaultCloseTrial(PDO $db,array $c): void {$old=vaultTrialToken();if($old!=='')q($db,'DELETE FROM vault_sessions WHERE token_hash=?',[vaultTrialHash($old)]);vaultTrialCookie($c,'',true);}
// A flow marked «Không khoá luồng» in the flows document (sealed with the trial key).
function vaultTrialNoLock(PDO $db,mixed $flow,string $key): bool {
    if(!is_string($flow)||!preg_match('~^[a-z][a-z0-9]{1,23}$~D',$flow))return false;$row=one($db,"SELECT name,payload FROM vault_trial WHERE name='flows'");if(!$row)return false;
    try{$e=json_decode($row['payload'],true,512,JSON_THROW_ON_ERROR);$doc=json_decode(vaultOpen($e,$key,'family-vault-trial-v1:flows',VAULT_TRIAL_MAX),true,512,JSON_THROW_ON_ERROR);return ($doc['flows'][$flow]['nolock']??null)===true;}catch(Throwable){return false;}
}
function vaultCookie(array $c,string $value,bool $close=false): void {setcookie('fam_vault',$value,['expires'=>$close?1:time()+(int)(VAULT_SESSION_MS/1000),'path'=>'/api/vault','secure'=>$c['secure'],'httponly'=>true,'samesite'=>'Strict']);}
function vaultAuthorize(PDO $db,array $c): array|false {
    $raw=vaultToken();$meta=vaultMeta($db);if(!$raw||!$meta)return false;$row=one($db,'SELECT expires_at FROM vault_sessions WHERE token_hash=?',[hash('sha256',$raw)]);if(!$row||$row['expires_at']<=microtime(true)*1000)return false;
    try{$e=json_decode(base64_decode(strtr($raw,'-_','+/'),true),true,512,JSON_THROW_ON_ERROR);$info=json_decode(vaultOpen($e,vaultSessionKey($c),'family-vault-session-v1'),true,512,JSON_THROW_ON_ERROR);$key=vaultBytes($info['key']??null,32);if(($info['config_hash']??'')!==hash('sha256',$meta)||($info['expires']??null)!==$row['expires_at'])return false;return ['key'=>$key,'expires'=>$info['expires']];}catch(Throwable $e){return false;}
}
function vaultIssueSession(PDO $db,array $c,string $key): array {$expires=(int)floor(microtime(true)*1000)+VAULT_SESSION_MS;$data=json_encode(['key'=>base64_encode($key),'expires'=>$expires,'config_hash'=>hash('sha256',vaultMeta($db))],JSON_THROW_ON_ERROR);$raw=rtrim(strtr(base64_encode(json_encode(vaultSeal($data,vaultSessionKey($c),'family-vault-session-v1'),JSON_THROW_ON_ERROR)),'+/','-_'),'=');q($db,'DELETE FROM vault_sessions WHERE token_hash=? OR expires_at<=?',[hash('sha256',vaultToken()),(int)floor(microtime(true)*1000)]);q($db,'INSERT INTO vault_sessions(token_hash,expires_at) VALUES (?,?)',[hash('sha256',$raw),$expires]);vaultCookie($c,$raw);return ['ok'=>true,'session_expires'=>$expires,'trial_expires'=>vaultIssueTrial($db,$c,$expires)];}
function vaultPasswordKey(PDO $db,mixed $password): string {
    $record=one($db,"SELECT value FROM app_meta WHERE name='vault_attempts'");$a=$record?json_decode($record['value'],true):['end'=>0,'count'=>0];if(time()>$a['end'])$a=['end'=>time()+600,'count'=>0];if($a['count']>=10)fail('Đã thử nhiều lần. Chờ 10 phút rồi mở kho lại.',429);
    try{if(!is_string($password)||strlen($password)>512)throw new RuntimeException('Invalid password');$key=vaultUnwrap($password,json_decode(vaultMeta($db),true,512,JSON_THROW_ON_ERROR));q($db,"DELETE FROM app_meta WHERE name='vault_attempts'");return $key;}catch(Throwable $e){$a['count']++;q($db,"INSERT INTO app_meta(name,value) VALUES ('vault_attempts',?) ON DUPLICATE KEY UPDATE value=VALUES(value)",[json_encode($a)]);fail('Mật khẩu kho không đúng.',403);}
}
function vaultRead(array $row,string $key): array {try{$item=json_decode(vaultOpen(json_decode($row['payload'],true,512,JSON_THROW_ON_ERROR),$key,'family-vault-item-v1:'.$row['id']),true,512,JSON_THROW_ON_ERROR);if(!empty($row['family_id'])){$family=one($GLOBALS['vault_db'],'SELECT a.email FROM families f JOIN accounts a ON a.id=f.manager_id WHERE f.id=?',[$row['family_id']]);if($family)$item['email']=$family['email'];}return $item;}catch(Throwable $e){fail('Không thể giải mã hồ sơ kho. Kiểm tra file sao lưu hoặc mở lại kho.',500);}}
function vaultGuard(array|false $row,array $d): void {if(!$row)fail('Không tìm thấy hồ sơ trong kho.',404);if(!is_int($d['revision']??null)||$d['revision']!==$row['revision']||($d['expected_created_at']??null)!==$row['created_at'])fail('Hồ sơ kho đã thay đổi. Tải lại kho rồi thử lại.',409);}
function vaultFamilyFor(PDO $db,string $address): array|false {return one($db,"SELECT f.id,f.name,f.trial_date,a.email FROM families f JOIN accounts a ON a.id=f.manager_id WHERE a.email=? AND f.archived_at=''".($db->inTransaction()?' FOR UPDATE':''),[$address]);}
function vaultFamilyGuard(PDO $db,array $d,string $address): array|false {if(!array_key_exists('expected_family_id',$d))return false;$family=vaultFamilyFor($db,$d['expected_manager_email']??'');if(!is_int($d['expected_family_id'])||$d['expected_family_id']<1||($family['id']??null)!==$d['expected_family_id'])fail('Family hoặc mail chủ đã thay đổi. Tải lại kho rồi thử lại.',409);return $family;}
function vaultChangeOwner(PDO $db,array|false $family,string $address): void {if(!$family||$family['email']===$address)return;if(one($db,'SELECT id FROM members WHERE family_id=? AND email=?',[$family['id'],$address]))fail('Mail mới trùng khách trong Family.',409);$account=one($db,'SELECT * FROM accounts WHERE email=? FOR UPDATE',[$address]);if($account&&one($db,'SELECT id FROM families WHERE manager_id=? AND id!=? FOR UPDATE',[$account['id'],$family['id']]))fail('Mail mới đã thuộc Family khác.',409);if(!$account){q($db,'INSERT INTO accounts(email,note,created_at) VALUES (?,?,?)',[$address,'',stamp()]);$account=['id'=>(int)$db->lastInsertId()];}q($db,'UPDATE families SET manager_id=? WHERE id=?',[$account['id'],$family['id']]);logEntry($db,"Cá nhân: đổi mail Family #{$family['id']} từ {$family['email']} sang $address qua Kho tài khoản");}
// Family cần xử lý (0.45.0), as syncNotes in vault.js: every time the Kho is open, the Note of each account is copied to
// vault_notes in plain text so it shows while the Kho is locked; password, 2FA and mail khôi phục stay encrypted only,
// and so do the parts «2FA: …» and «Khôi phục: …» that Đưa về Kho writes into the Note. The copy is only for display:
// if it fails, the Kho request still goes through.
function vaultPublicNote(string $note): string {
    $lines=[];
    foreach(preg_split('/\r?\n/',$note) as $line){$line=trim(implode(' · ',array_filter(explode(' · ',$line),fn($part)=>!preg_match('/^\s*(2FA|Khôi phục)\s*:/iu',$part))));if($line!=='')$lines[]=$line;}
    return implode("\n",$lines);
}
function vaultSyncNotes(PDO $db,string $key): void {try{
    $have=array_column(all($db,'SELECT item_id,note FROM vault_notes'),'note','item_id');$keep=[];
    foreach(all($db,'SELECT * FROM vault_items') as $row){
        try{$note=vaultPublicNote((string)(vaultRead($row,$key)['note']??''));}catch(Throwable){continue;}
        if($note==='')continue;$keep[(int)$row['id']]=true;
        if(($have[$row['id']]??null)!==$note)q($db,'INSERT INTO vault_notes(item_id,note) VALUES (?,?) ON DUPLICATE KEY UPDATE note=VALUES(note)',[(int)$row['id'],$note]);
    }
    foreach(array_keys($have) as $id)if(!isset($keep[(int)$id]))q($db,'DELETE FROM vault_notes WHERE item_id=?',[(int)$id]);
}catch(Throwable $e){error_log('Kho Note (vault_notes): '.$e->getMessage());}}
function vaultReplySynced(PDO $db,string $key,array $result): never {vaultSyncNotes($db,$key);reply($result);}
function vaultBindLinks(PDO $db,string $key): void {$plans=[];foreach(all($db,'SELECT * FROM vault_items WHERE family_id IS NULL') as $row){$family=vaultFamilyFor($db,vaultRead($row,$key)['email']);if($family&&!one($db,'SELECT id FROM vault_items WHERE family_id=?',[$family['id']]))$plans[]=[$row['id'],$family['id']];}if(!$plans)return;vaultMutation($db,'Liên kết Kho với Family',function()use($db,$plans){$count=0;foreach($plans as [$id,$family]){if(!one($db,'SELECT id FROM vault_items WHERE family_id=? FOR UPDATE',[$family])){$count+=q($db,'UPDATE vault_items SET family_id=?,revision=revision+1 WHERE id=? AND family_id IS NULL',[$family,$id])->rowCount();}}if($count)logEntry($db,"Cá nhân: liên kết $count hồ sơ kho với Family");});}
function vaultMutation(PDO $db,string $action,callable $operation): mixed {beginAudit($db,$action);try{one($db,"SELECT value FROM vault_meta WHERE name='config' FOR UPDATE");$result=$operation();finishAudit();return $result;}catch(Throwable $e){finishAudit(false);throw $e;}}
function vaultFields(array $d): array {
    if(!is_string($d['password']??null)||strlen($d['password'])>8192||!preg_match('//u',$d['password'])||preg_match_all('/./us',$d['password'])>2048)fail('Mật khẩu tài khoản không hợp lệ.');
    return ['email'=>email($d['email']??''),'label'=>text($d['label']??'',200),'note'=>text($d['note']??'',1000),'password'=>$d['password'],'totp'=>vaultTotpConfig($d['totp']??''),'recovery_email'=>!empty($d['recovery_email'])?email($d['recovery_email']):''];
}
function vaultImportItems(PDO $db,array $d,string $key,bool $preview=false): array {
    if(!is_array($d['items']??null)||!array_is_list($d['items'])||count($d['items'])<1||count($d['items'])>500)fail('Chọn từ 1 đến 500 tài khoản để nhập.');$allowed=['password','totp','recovery_email','label','note'];$preserve=$d['preserve_fields']??[];if(!is_array($preserve)||array_diff($preserve,$allowed))fail('Cột giữ nguyên không hợp lệ.');$records=[];$seen=[];$items=[];
    foreach(all($db,'SELECT * FROM vault_items'.($db->inTransaction()?' FOR UPDATE':'')) as $row)$records[vaultRead($row,$key)['email']]=$row;
    foreach($d['items'] as $index=>$row){$line=is_array($row)&&is_int($row['line']??null)&&$row['line']>0?$row['line']:$index+2;try{if(!is_array($row))fail('Thông tin không hợp lệ.');$address=email($row['email']??'');}catch(Throwable $e){fail("Dòng $line: ".$e->getMessage());}if(isset($seen[$address]))fail("Dòng $line: tài khoản trùng trong bảng nhập.",409);$seen[$address]=true;$record=$records[$address]??null;$family=vaultFamilyFor($db,$address);if(($d['family_only']??false)===true&&!$family)fail("Dòng $line: chưa có Family đang quản lý với mail chủ này.");if($record&&($d['update_existing']??false)!==true)fail("Dòng $line: tài khoản đã có trong kho. Bật cập nhật tài khoản đã có.",409);
        if(($d['update_existing']??false)===true&&!$preview){if(!array_key_exists('expected_id',$row)||$row['expected_id']!==($record['id']??null)||(($d['family_only']??false)===true&&($row['expected_family_id']??null)!==$family['id']))fail("Dòng $line: dữ liệu đã thay đổi từ lúc xem trước. Xem trước lại.",409);if($record&&(($row['expected_revision']??null)!==$record['revision']||($row['expected_created_at']??null)!==$record['created_at']))fail("Dòng $line: hồ sơ đã thay đổi từ lúc xem trước. Xem trước lại.",409);}
        $values=[...$row,'email'=>$address];if($record){$old=vaultRead($record,$key);foreach($allowed as $k)if(in_array($k,$preserve,true)||(($d['keep_empty']??false)===true&&is_string($values[$k]??null)&&($k==='password'?$values[$k]==='':trim($values[$k])==='')))$values[$k]=$k==='totp'?vaultTotpText($old['totp'],$old['email']):($old[$k]??'');}try{$item=vaultFields($values);}catch(Throwable $e){fail("Dòng $line: ".$e->getMessage());}$items[]=['line'=>$line,'item'=>$item,'record'=>$record,'family'=>$family];}
    return $items;
}
function vaultInsert(PDO $db,array $item,string $key): int {$now=stamp();$family=vaultFamilyFor($db,$item['email']);q($db,'INSERT INTO vault_items(payload,revision,created_at,updated_at,family_id) VALUES (?,0,?,?,?)',['',$now,$now,$family['id']??null]);$id=(int)$db->lastInsertId();q($db,'UPDATE vault_items SET payload=? WHERE id=?',[json_encode(vaultSeal(json_encode($item,JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR),$key,'family-vault-item-v1:'.$id),JSON_THROW_ON_ERROR),$id]);return $id;}
// Nháp trial in the Kho (0.38.0), as vault-trial.js of the Node build: "flows", "archive" and "flow:<key>" JSON documents
// encrypted with the Kho key and shared by every device that opens the Kho. A save names the version it started from;
// nothing is written when another device saved in between (the browser merges both and saves again). No journal entry.
const VAULT_TRIAL_DOC='~^(flows|archive|log|log-old|reports|famarchive|flow:[a-z][a-z0-9]{1,23})$~D';
const VAULT_TRIAL_MAX=4194304;const VAULT_TRIAL_DOCS=60;const VAULT_TRIAL_BATCH=30;
function vaultTrialInvalid(): never {fail('Dữ liệu Nháp trial không hợp lệ. Tải lại trang rồi thử lại.');}
function vaultTrialSeal(string $text,string $key,string $name): string {return json_encode(vaultSeal($text,$key,'family-vault-trial-v1:'.$name),JSON_THROW_ON_ERROR);}
function vaultTrialOpen(array $row,string $key): string {try{$e=json_decode($row['payload'],true,512,JSON_THROW_ON_ERROR);if(!is_array($e))throw new RuntimeException('Invalid encrypted data');return vaultOpen($e,$key,'family-vault-trial-v1:'.$row['name'],VAULT_TRIAL_MAX);}catch(Throwable $e){fail('Không thể giải mã Nháp trial. Kiểm tra file sao lưu hoặc mở lại kho.',500);}}
// Nháp trial without the Kho password (0.53.0): its documents are sealed with a key of their own, kept with the site's
// settings (lookup_settings 'trial_key', in backups too), so sync and save need only the site login. Documents sealed
// with the Kho key before move to it once, the first time the Kho is open (null until then).
function vaultTrialKey(PDO $db,?string $kho): ?string {
    $read=function()use($db){$saved=one($db,"SELECT value FROM lookup_settings WHERE name='trial_key'")['value']??null;$key=is_string($saved)?base64_decode($saved,true):false;return is_string($key)&&strlen($key)===32?$key:null;};
    $known=$read();if($known!==null)return $known;
    try{return transaction($db,function()use($db,$kho,$read){
        if($db->getAttribute(PDO::ATTR_DRIVER_NAME)==='mysql')one($db,"SELECT value FROM vault_meta WHERE name='config' FOR UPDATE");
        $known=$read();if($known!==null)return $known;
        $rows=all($db,'SELECT id,name,payload FROM vault_trial');if($rows&&$kho===null)return null;
        $key=random_bytes(32);
        foreach($rows as $r)q($db,'UPDATE vault_trial SET payload=? WHERE id=?',[vaultTrialSeal(vaultTrialOpen($r,$kho),$key,$r['name']),$r['id']]);
        q($db,"DELETE FROM lookup_settings WHERE name='trial_key'");q($db,"INSERT INTO lookup_settings(name,value) VALUES ('trial_key',?)",[base64_encode($key)]);
        if($rows)logEntry($db,'Hệ thống: Nháp trial chuyển sang khóa riêng, từ nay không cần mật khẩu Kho');
        return $key;
    });}catch(PDOException $e){$known=$read();if($known!==null)return $known;throw $e;} // two first requests at once: the other one's key
}
function vaultTrialText(mixed $text): ?string {
    if($text===null)return null;if(!is_string($text))vaultTrialInvalid();
    if(strlen($text)>VAULT_TRIAL_MAX)fail('Một luồng Nháp trial vượt 4 MB. Xóa bớt thống kê hoặc mail lưu trữ cũ rồi thử lại.',413);
    try{$value=json_decode($text,false,512,JSON_THROW_ON_ERROR);}catch(JsonException $e){vaultTrialInvalid();}if(!$value instanceof stdClass)vaultTrialInvalid();return $text;
}
// Family lưu trữ (0.61.0): the account of each archived Family's owner, copied from the Kho whenever it is open into
// "famarchive" (sealed with the trial key), so it shows without the Kho password; kept while the Family stays archived.
function vaultFamArchiveRead(PDO $db,string $key): array {$row=one($db,"SELECT name,payload FROM vault_trial WHERE name='famarchive'");if(!$row)return [];try{$doc=json_decode(vaultTrialOpen($row,$key),true,512,JSON_THROW_ON_ERROR);return is_array($doc['items']??null)?$doc['items']:[];}catch(Throwable){return [];}}
function vaultArchivedFamilies(PDO $db): array {return all($db,"SELECT f.id,a.email FROM families f JOIN accounts a ON a.id=f.manager_id WHERE f.archived_at!=''");}
function vaultFamArchiveSnap(PDO $db,string $kho): void {
    $key=vaultTrialKey($db,$kho);if($key===null)return;
    $old=vaultFamArchiveRead($db,$key);$next=[];
    foreach(vaultArchivedFamilies($db) as $f){
        $item=null;foreach(all($db,'SELECT * FROM vault_items WHERE family_id=?',[$f['id']]) as $row){$i=vaultRead($row,$kho);if(strtolower((string)$i['email'])===strtolower((string)$f['email'])){$item=$i;break;}}
        if($item)$next[(string)$f['id']]=['email'=>$item['email'],'password'=>(string)($item['password']??''),'totp'=>is_array($item['totp']??null)?$item['totp']:null,'recovery_email'=>(string)($item['recovery_email']??''),'note'=>(string)($item['note']??'')];
        elseif(isset($old[(string)$f['id']]))$next[(string)$f['id']]=$old[(string)$f['id']];
    }
    $flags=JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR;
    if(json_encode((object)$next,$flags)===json_encode((object)$old,$flags))return;
    $text=json_encode(['items'=>(object)$next],$flags);$now=gmdate('Y-m-d\TH:i:s.v\Z');
    if(one($db,"SELECT id FROM vault_trial WHERE name='famarchive'"))q($db,"UPDATE vault_trial SET payload=?,version=version+1,updated_at=? WHERE name='famarchive'",[vaultTrialSeal($text,$key,'famarchive'),$now]);
    else q($db,"INSERT INTO vault_trial(name,version,payload,updated_at) VALUES ('famarchive',1,?,?)",[vaultTrialSeal($text,$key,'famarchive'),$now]);
}
function vaultTrialSync(PDO $db,string $key,array $d): array {
    $versions=$d['versions']??null;if(!is_array($versions)||count($versions)>100)vaultTrialInvalid();
    foreach($versions as $name=>$version)if(!is_string($name)||!preg_match(VAULT_TRIAL_DOC,$name)||!is_int($version)||$version<0)vaultTrialInvalid();
    $docs=[];$present=[];
    foreach(all($db,"SELECT name,version,payload FROM vault_trial WHERE name!='famarchive' ORDER BY id") as $row){$present[$row['name']]=true;if(($versions[$row['name']]??null)!==(int)$row['version'])$docs[$row['name']]=['version'=>(int)$row['version'],'text'=>vaultTrialOpen($row,$key)];}
    return ['docs'=>(object)$docs,'deleted'=>array_values(array_filter(array_keys($versions),fn($name)=>$versions[$name]>0&&!isset($present[$name])))];
}
function vaultTrialSave(PDO $db,string $key,array $d): array {
    $docs=$d['docs']??null;if(!is_array($docs)||!$docs||count($docs)>VAULT_TRIAL_BATCH)vaultTrialInvalid();
    foreach($docs as $name=>$doc){if(!is_string($name)||!preg_match(VAULT_TRIAL_DOC,$name)||!is_array($doc)||!is_int($doc['version']??null)||$doc['version']<0||!array_key_exists('text',$doc))vaultTrialInvalid();vaultTrialText($doc['text']);}
    // All documents of one save are written together or not at all: a move between flows never duplicates or loses rows.
    return transaction($db,function()use($db,$key,$docs){
        if($db->getAttribute(PDO::ATTR_DRIVER_NAME)==='mysql')one($db,"SELECT value FROM vault_meta WHERE name='config' FOR UPDATE");
        $conflicts=[];foreach($docs as $name=>$doc){$row=one($db,'SELECT name,version,payload FROM vault_trial WHERE name=?',[$name]);if((int)($row['version']??0)!==$doc['version'])$conflicts[$name]=$row?['version'=>(int)$row['version'],'text'=>vaultTrialOpen($row,$key)]:null;}
        if($conflicts)return ['ok'=>false,'conflicts'=>$conflicts];
        $now=stamp();$versions=[];
        foreach($docs as $name=>$doc){
            if($doc['text']===null){q($db,'DELETE FROM vault_trial WHERE name=?',[$name]);$versions[$name]=0;continue;}
            $payload=vaultTrialSeal($doc['text'],$key,$name);
            if($doc['version'])q($db,'UPDATE vault_trial SET payload=?,version=version+1,updated_at=? WHERE name=?',[$payload,$now,$name]);
            else q($db,'INSERT INTO vault_trial(name,version,payload,updated_at) VALUES (?,1,?,?)',[$name,$payload,$now]);
            $versions[$name]=$doc['version']+1;
        }
        if((int)one($db,'SELECT COUNT(*) AS n FROM vault_trial')['n']>VAULT_TRIAL_DOCS)fail('Nháp trial có quá nhiều luồng. Xóa bớt luồng không dùng rồi thử lại.',413);
        return ['ok'=>true,'versions'=>(object)$versions];
    });
}
// Nháp trial → Kho (0.39.0), as trialToKho in vault.js: each ✓ trial account becomes a new Family (mail chủ = the Gmail,
// ngày trial = the day of ✓, name "Family <Gmail>", the chosen service) with its password, 2FA, mail khôi phục and note
// in the Kho, linked to it. A Gmail that already has a Family gets no second one, only its Kho info; an archived Family
// is left alone; Kho info already saved for a Gmail is kept. Invalid rows are reported and skipped; the rest is written
// in one step. The row's Ghi chú (family_note, 0.47.0) also becomes the Family's own note: on a new Family, or on an
// existing one whose note is empty (a note already written there is kept).
function vaultTrialMove(PDO $db,string $key,array $items,string $service): array {
    $records=[];foreach(all($db,'SELECT * FROM vault_items FOR UPDATE') as $row)$records[vaultRead($row,$key)['email']]=$row;
    $now=stamp();$created=[];$existing=[];$invalid=[];$seen=[];
    foreach($items as $raw){
        try{if(!is_array($raw)||array_is_list($raw)&&$raw)fail('Thông tin không hợp lệ.');$address=email($raw['email']??'');$item=vaultFields(['email'=>$address,'label'=>'','note'=>$raw['note']??'','password'=>$raw['password']??'','totp'=>$raw['totp']??'','recovery_email'=>$raw['recovery_email']??'']);$trial=calendarDate($raw['trial_date']??'');}
        catch(RuntimeException $e){$invalid[]=['email'=>mb_substr(trim(is_array($raw)&&is_string($raw['email']??null)?$raw['email']:''),0,254),'error'=>$e->getMessage()];continue;}
        if(isset($seen[$address]))continue;$seen[$address]=true;
        $familyNote=is_string($raw['family_note']??null)?mb_substr(trim($raw['family_note']),0,1000):'';
        $account=one($db,'SELECT id FROM accounts WHERE email=? FOR UPDATE',[$address]);$family=$account?one($db,'SELECT id,archived_at,note FROM families WHERE manager_id=? FOR UPDATE',[$account['id']]):false;
        if($family&&$family['archived_at']!==''){$existing[]=['email'=>$address,'family_id'=>(int)$family['id'],'archived'=>true,'kept'=>false];continue;}
        $familyId=$family?(int)$family['id']:0;
        if(!$family){if(!$account){q($db,'INSERT INTO accounts(email,note,created_at) VALUES (?,?,?)',[$address,'',$now]);$manager=(int)$db->lastInsertId();}else $manager=(int)$account['id'];q($db,'INSERT INTO families(name,manager_id,service,note,created_at,trial_date) VALUES (?,?,?,?,?,?)',[mb_substr('Family '.$address,0,200),$manager,$service,$familyNote,$now,$trial]);$familyId=(int)$db->lastInsertId();}
        $noted=$familyNote!==''&&(!$family||trim((string)$family['note'])==='');
        if($family&&$noted)q($db,'UPDATE families SET note=? WHERE id=?',[$familyNote,$familyId]);
        // Kho info: saved (linked to the Family) unless the Kho already has some for this Gmail, which stays as it is.
        $record=$records[$address]??null;
        if(!$record)vaultInsert($db,$item,$key);
        elseif(empty($record['family_id']))q($db,'UPDATE vault_items SET family_id=?,revision=revision+1,updated_at=? WHERE id=?',[$familyId,$now,$record['id']]);
        $entry=['email'=>$address,'family_id'=>$familyId,'archived'=>false,'kept'=>$record!==null,'noted'=>$noted];if($family)$existing[]=$entry;else $created[]=$entry;
    }
    return ['created'=>$created,'existing'=>$existing,'invalid'=>$invalid];
}
function vaultTrialToKho(PDO $db,string $key,array $d): array {
    if(!is_array($d['items']??null)||!array_is_list($d['items'])||count($d['items'])<1||count($d['items'])>200)fail('Chọn từ 1 đến 200 tài khoản để đưa về Kho.');
    $service=$d['service']??null;if(!in_array($service,['youtube','google_one','google_ai','other'],true))fail('Dịch vụ không hợp lệ.');
    return vaultMutation($db,'Đưa Nháp trial về Kho',function()use($db,$key,$d,$service){
        $r=vaultTrialMove($db,$key,$d['items'],$service);
        $saved=count($r['created'])+count(array_filter($r['existing'],fn($e)=>!$e['archived']));
        if($saved)logEntry($db,'Cá nhân: đưa '.$saved.' tài khoản từ Nháp trial về Kho, tạo '.count($r['created']).' Family');
        return ['ok'=>true,...$r];
    });
}
// Family cần xử lý → Đổi Family with a ✓ account of Nháp trial (0.47.0), as trialSwitch in vault.js, in one step: the
// account goes to the Kho as Đưa về Kho does (a prepared Family of the Family's service), then the Family changes to it
// as Đổi Family does with a prepared mail (lookupSwitchFamily): its password, 2FA, mail khôi phục, Note and Ghi chú come
// along, and the old mail, its Kho info and its note stay in the archived Family "… · Mail cũ". If any part fails,
// nothing changes.
// Nháp trial → Lưu trữ (0.51.0), as keep in vault-trial.js: the old owner's account becomes a row of the built-in flow
// "kept" (the one document the server writes itself, with the key it holds while the Kho is open), in the same step as
// Đổi Family. The same Gmail already there is replaced (its 45 days start again).
function vaultTrialKeep(PDO $db,string $key,array $row): void {
    // Objects, not arrays: the browser's {} must stay {} (an empty PHP array would come back as []).
    $name='flow:kept';$saved=one($db,'SELECT name,version,payload FROM vault_trial WHERE name=?',[$name]);$doc=null;
    if($saved){try{$doc=json_decode(vaultTrialOpen($saved,$key),false,512,JSON_THROW_ON_ERROR);}catch(Throwable){$doc=null;}}
    if(!($doc instanceof stdClass))$doc=new stdClass();
    $rows=array_values(array_filter(is_array($doc->rows??null)?$doc->rows:[],fn($r)=>$r instanceof stdClass&&strtolower((string)($r->email??''))!==strtolower($row['email'])));
    $doc->rows=[...$rows,(object)$row];$text=json_encode($doc,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR);$now=gmdate('Y-m-d\TH:i:s.v\Z');
    if(strlen($text)>4*1024*1024)fail('Luồng Lưu trữ của Nháp trial đã đầy. Xóa bớt dòng cũ rồi thử lại.',413);
    if($saved)q($db,'UPDATE vault_trial SET payload=?,version=version+1,updated_at=? WHERE name=?',[vaultTrialSeal($text,$key,$name),$now,$name]);
    else q($db,'INSERT INTO vault_trial(name,version,payload,updated_at) VALUES (?,1,?,?)',[$name,vaultTrialSeal($text,$key,$name),$now]);
}
// The old owner's Gmail and Kho info as a row of Nháp trial → Lưu trữ, before Đổi Family replaces them.
function vaultKeepOldOwner(PDO $db,string $key,int $familyId,string $replacement,mixed $at): void {
    $f=one($db,'SELECT f.id,f.name,a.email FROM families f JOIN accounts a ON a.id=f.manager_id WHERE f.id=?',[$familyId]);if(!$f)return;
    $item=one($db,'SELECT * FROM vault_items WHERE family_id=?',[$f['id']]);$fields=[];if($item){try{$fields=vaultRead($item,$key);}catch(Throwable){$fields=[];}}
    $when=is_string($at)&&preg_match('/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/',$at)?' lúc '.substr($at,11,5).' '.substr($at,8,2).'/'.substr($at,5,2).'/'.substr($at,0,4):'';
    $note=mb_substr(implode(' · ',array_filter([(string)($fields['note']??''),'Family '.$f['name'].' đổi sang '.$replacement.$when],fn($s)=>$s!=='')),0,500);
    vaultTrialKeep($db,vaultTrialKey($db,$key),['id'=>(int)(microtime(true)*1000)*1000+random_int(0,999),'email'=>(string)$f['email'],'password'=>(string)($fields['password']??''),'recovery'=>(string)($fields['recovery_email']??''),'secret'=>is_array($fields['totp']??null)?vaultTotpText($fields['totp'],(string)$f['email']):(string)($fields['totp']??''),'extras'=>[],'status'=>'','status_at'=>'','note'=>$note,'hidden'=>false,'kept_at'=>gmdate('Y-m-d\TH:i:s.v\Z')]);
    logEntry($db,'Cá nhân: lưu '.$f['email'].' vào Nháp trial → Lưu trữ (45 ngày)');
}
// Đổi Family with the Kho open (0.51.0 also for a typed mail): item = a ✓ account of Nháp trial, or replacement_email.
function vaultTrialSwitch(PDO $db,string $key,array $d): array {
    $raw=$d['item']??null;$typed=$d['replacement_email']??null;
    if(array_key_exists('item',$d)&&(!is_array($raw)||array_is_list($raw)))fail('Chọn tài khoản trong Nháp trial.');
    if(!array_key_exists('item',$d)&&!is_string($typed))fail('Nhập mail chủ mới hoặc chọn tài khoản trong Nháp trial.');
    $id=$d['family_id']??null;$family=is_int($id)&&$id>0?one($db,"SELECT id,service FROM families WHERE id=? AND archived_at=''",[$id]):false;
    if(!$family)fail('Không tìm thấy Family đang hoạt động.',404);
    return vaultMutation($db,'Đổi Family',function()use($db,$key,$d,$raw,$typed,$family){
        $entry=['email'=>'','kept'=>false];
        if(array_key_exists('item',$d)){
            $r=vaultTrialMove($db,$key,[$raw],(string)$family['service']);
            if($r['invalid'])fail($r['invalid'][0]['error']);
            $entry=$r['created'][0]??$r['existing'][0];
            if($entry['archived'])fail('Gmail này thuộc một Family đã lưu trữ. Khôi phục hoặc xóa hẳn Family đó trước.',409);
            logEntry($db,"Cá nhân: lấy {$entry['email']} từ Nháp trial cho Đổi Family");
        }else $entry['email']=email($typed);
        vaultKeepOldOwner($db,$key,(int)$family['id'],$entry['email'],$d['at']??null);
        $result=lookupSwitchFamily($db,(int)$family['id'],['at'=>$d['at']??null,'invite_count'=>$d['invite_count']??0,'expected_manager_email'=>$d['expected_manager_email']??null,'expected_trial_date'=>$d['expected_trial_date']??null,'replacement_email'=>$entry['email']]);
        return [...$result,'email'=>$entry['email'],'kept'=>$entry['kept'],'note'=>(string)one($db,'SELECT note FROM families WHERE id=?',[$family['id']])['note']];
    });
}
function vaultRequest(PDO $db,array $c,string $route,string $method): never {
    $GLOBALS['vault_db']=$db;
    if(!function_exists('openssl_encrypt')||!in_array('aes-256-gcm',openssl_get_cipher_methods(),true))fail('Kho cần extension OpenSSL. Bật OpenSSL trong PHP Configuration của website.',503);
    $meta=vaultMeta($db);
    if($method==='GET'&&$route==='/api/vault/status'){$auth=vaultAuthorize($db,$c);reply(['configured'=>$meta!=='','unlocked'=>(bool)$auth,'session_expires'=>$auth['expires']??null,'trial_expires'=>vaultTrialPass($db)['expires']??null,'trial_open'=>(bool)one($db,"SELECT value FROM lookup_settings WHERE name='trial_key'")||!one($db,'SELECT id FROM vault_trial LIMIT 1')]);}
    $d=in_array($method,['POST','PATCH','DELETE'],true)?body(str_starts_with($route,'/api/vault/import')?2000000:(str_starts_with($route,'/api/vault/trial/')?12000000:32768)):[];
    if($method==='POST'&&$route==='/api/vault/setup'){
        if($meta||one($db,'SELECT id FROM vault_items LIMIT 1'))fail('Kho đã có mật khẩu. Chọn Mở kho.',409);$password=vaultPassword($d['password']??null,$c['access_password']);if(($d['confirm_password']??null)!==$password)fail('Hai mật khẩu kho chưa giống nhau.');$key=random_bytes(32);
        reply(vaultMutation($db,'Tạo mật khẩu kho',function()use($db,$c,$password,$key){q($db,"INSERT INTO vault_meta(name,value) VALUES ('config',?)",[json_encode(vaultWrap($password,$key),JSON_THROW_ON_ERROR)]);logEntry($db,'Cá nhân: tạo kho tài khoản đã mã hóa');return vaultIssueSession($db,$c,$key);}));
    }
    if($method==='POST'&&$route==='/api/vault/unlock'){if(!$meta)fail('Tạo mật khẩu kho lần đầu.');$key=vaultPasswordKey($db,$d['password']??null);vaultBindLinks($db,$key);vaultSyncNotes($db,$key);reply(vaultIssueSession($db,$c,$key));}
    if($method==='POST'&&$route==='/api/vault/lock'){q($db,'DELETE FROM vault_sessions WHERE token_hash=?',[hash('sha256',vaultToken())]);vaultCookie($c,'',true);if(($d['trial']??null)===true)vaultCloseTrial($db,$c);reply(['ok'=>true]);}
    // Family lưu trữ (0.61.0): the site login is enough; the copy is refreshed first when the Kho is open.
    if($method==='GET'&&$route==='/api/vault/archived'){
        $open=vaultAuthorize($db,$c);if($open)vaultFamArchiveSnap($db,$open['key']);
        $trialKey=vaultTrialKey($db,$open?$open['key']:null);$now=(int)floor(microtime(true)*1000);if($trialKey===null)reply(['items'=>[],'needs_kho'=>true,'server_time'=>$now]);
        $saved=vaultFamArchiveRead($db,$trialKey);$items=[];
        foreach(vaultArchivedFamilies($db) as $f){$i=$saved[(string)$f['id']]??null;if(!is_array($i))continue;$t=is_array($i['totp']??null)&&is_string($i['totp']['secret']??null)?$i['totp']:['secret'=>'','algorithm'=>'SHA1','period'=>30];
            $items[]=['family_id'=>(int)$f['id'],'email'=>(string)$i['email'],'password'=>(string)$i['password'],'recovery_email'=>(string)$i['recovery_email'],'note'=>(string)$i['note'],'has_totp'=>$t['secret']!=='','totp_key'=>vaultTotpText($t,(string)$i['email']),...vaultTotp($t,$now)];}
        reply(['items'=>$items,'needs_kho'=>false,'server_time'=>$now]);
    }
    // Nháp trial (0.55.0): the Kho open, or a Nháp trial session (opened with the Kho password, kept going on a flow with
    // «Không khoá luồng»). Sealed with the trial key (0.53.0); kho_configured tells whether Đưa về Kho / Đổi Family can go.
    if($method==='POST'&&in_array($route,['/api/vault/trial/sync','/api/vault/trial/save','/api/vault/trial/keep'],true)){
        $open=vaultAuthorize($db,$c);$pass=vaultTrialPass($db);$fresh=null;
        if(!$open&&!$pass)fail('Nháp trial đã khóa. Nhập mật khẩu Kho để mở.',423);
        if($open&&(!$pass||$pass['expires']<$open['expires']))$pass=['expires'=>vaultIssueTrial($db,$c,$open['expires'],$fresh)];
        $trialKey=vaultTrialKey($db,$open?$open['key']:null);
        if($trialKey===null)fail('Nhập mật khẩu Kho để mở Nháp trial.',423);
        if($route==='/api/vault/trial/keep'){$nolock=vaultTrialNoLock($db,$d['flow']??null,$trialKey);if($nolock){$pass=['expires'=>(int)floor(microtime(true)*1000)+VAULT_SESSION_MS];q($db,'UPDATE vault_sessions SET expires_at=? WHERE token_hash=?',[$pass['expires'],vaultTrialHash($fresh??vaultTrialToken())]);}
            reply(['ok'=>true,'nolock'=>$nolock,'trial_expires'=>$pass['expires'],'session_expires'=>$open?$open['expires']:null,'kho_configured'=>$meta!=='','server_time'=>(int)floor(microtime(true)*1000)]);}
        reply([...($route==='/api/vault/trial/sync'?vaultTrialSync($db,$trialKey,$d):vaultTrialSave($db,$trialKey,$d)),'session_expires'=>$open?$open['expires']:null,'trial_expires'=>$pass['expires'],'kho_configured'=>$meta!=='','server_time'=>(int)floor(microtime(true)*1000)]);
    }
    $auth=vaultAuthorize($db,$c);if(!$auth)fail('Kho đã khóa. Nhập mật khẩu kho để mở lại.',423);$key=$auth['key'];
    if($method==='POST'&&$route==='/api/vault/trial/to-kho')vaultReplySynced($db,$key,vaultTrialToKho($db,$key,$d));
    if($method==='POST'&&$route==='/api/vault/trial/switch')vaultReplySynced($db,$key,vaultTrialSwitch($db,$key,$d));
    if($method==='POST'&&$route==='/api/vault/import/preview'){$rows=vaultImportItems($db,$d,$key,true);$updated=count(array_filter($rows,fn($r)=>$r['record']!==null));reply(['count'=>count($rows),'created'=>count($rows)-$updated,'updated'=>$updated,'items'=>array_map(function($r){$i=$r['item'];$record=$r['record'];return ['line'=>$r['line'],'email'=>$i['email'],'label'=>$i['label'],'trial_date'=>$r['family']['trial_date']??'','note'=>$i['note'],'recovery_email'=>$i['recovery_email'],'has_password'=>$i['password']!=='','has_totp'=>$i['totp']['secret']!=='','action'=>$record?'update':'create','expected_id'=>$record['id']??null,'expected_revision'=>$record['revision']??null,'expected_created_at'=>$record['created_at']??null,'expected_family_id'=>$r['family']['id']??null];},$rows)]);}
    if($method==='POST'&&$route==='/api/vault/import')vaultReplySynced($db,$key,vaultMutation($db,'Nhập hàng loạt kho tài khoản',function()use($db,$d,$key){$rows=vaultImportItems($db,$d,$key);$ids=[];$updated=0;foreach($rows as $r){$item=$r['item'];$record=$r['record'];if($record){$id=$record['id'];q($db,'UPDATE vault_items SET payload=?,updated_at=?,revision=revision+1 WHERE id=?',[json_encode(vaultSeal(json_encode($item,JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR),$key,'family-vault-item-v1:'.$id),JSON_THROW_ON_ERROR),stamp(),$id]);$updated++;}else $id=vaultInsert($db,$item,$key);$ids[]=$id;}logEntry($db,'Cá nhân: nhập hàng loạt kho, thêm '.(count($ids)-$updated).', cập nhật '.$updated.' hồ sơ đã mã hóa');return ['ok'=>true,'count'=>count($ids),'created'=>count($ids)-$updated,'updated'=>$updated,'ids'=>$ids];}));
    if($method==='GET'&&$route==='/api/vault/items'){vaultBindLinks($db,$key);vaultFamArchiveSnap($db,$key);vaultSyncNotes($db,$key);$now=(int)floor(microtime(true)*1000);$items=array_map(function($row)use($key,$now){$item=vaultRead($row,$key);return ['id'=>$row['id'],'family_id'=>$row['family_id'],'revision'=>$row['revision'],'created_at'=>$row['created_at'],'updated_at'=>$row['updated_at'],'email'=>$item['email'],'label'=>$item['label'],'note'=>$item['note']??'','recovery_email'=>$item['recovery_email'],'has_password'=>$item['password']!=='','has_totp'=>$item['totp']['secret']!=='','totp_key'=>vaultTotpText($item['totp'],$item['email']),...vaultTotp($item['totp'],$now)];},all($db,'SELECT * FROM vault_items ORDER BY id DESC'));reply(['items'=>$items,'server_time'=>$now,'session_expires'=>$auth['expires']]);}
    if($method==='POST'&&$route==='/api/vault/password'){$old=vaultPasswordKey($db,$d['current_password']??null);if(!hash_equals($key,$old))fail('Mật khẩu kho không đúng.',403);$password=vaultPassword($d['password']??null,$c['access_password']);if(($d['confirm_password']??null)!==$password)fail('Hai mật khẩu kho chưa giống nhau.');reply(vaultMutation($db,'Đổi mật khẩu kho',function()use($db,$c,$key,$password){q($db,"UPDATE vault_meta SET value=? WHERE name='config'",[json_encode(vaultWrap($password,$key),JSON_THROW_ON_ERROR)]);q($db,'DELETE FROM vault_sessions');logEntry($db,'Cá nhân: đổi mật khẩu kho, khóa các phiên cũ');return vaultIssueSession($db,$c,$key);}));}
    $match=[];$id=preg_match('~^/api/vault/items/(\d+)$~D',$route,$match)?(int)$match[1]:null;
    if($method==='GET'&&$id){$row=one($db,'SELECT * FROM vault_items WHERE id=?',[$id]);if(!$row)fail('Không tìm thấy hồ sơ trong kho.',404);$item=vaultRead($row,$key);reply([...$item,'note'=>$item['note']??'','totp'=>vaultTotpText($item['totp'],$item['email']),'id'=>$id,'family_id'=>$row['family_id'],'revision'=>$row['revision'],'created_at'=>$row['created_at']]);}
    if(($method==='POST'&&$route==='/api/vault/items')||($method==='PATCH'&&$id)){
        $item=vaultFields($d);
        vaultReplySynced($db,$key,vaultMutation($db,$id?'Sửa hồ sơ kho':'Thêm hồ sơ kho',function()use($db,$key,$item,$id,$d){$family=vaultFamilyGuard($db,$d,$item['email']);$row=$id?one($db,'SELECT * FROM vault_items WHERE id=? FOR UPDATE',[$id]):false;if($id)vaultGuard($row,$d);if(!empty($row['family_id'])&&$family&&$row['family_id']!==$family['id'])fail('Family liên kết đã thay đổi.',409);if(!empty($row['family_id'])&&!$family&&vaultRead($row,$key)['email']!==$item['email'])fail('Chọn Family liên kết để đổi mail.',409);foreach(all($db,'SELECT * FROM vault_items WHERE id!=? FOR UPDATE',[$id??0]) as $other)if(vaultRead($other,$key)['email']===$item['email'])fail('Tài khoản này đã có trong kho.',409);vaultChangeOwner($db,$family,$item['email']);$now=stamp();$next=$id;if(!$next){$matched=$family?:vaultFamilyFor($db,$item['email']);q($db,'INSERT INTO vault_items(payload,revision,created_at,updated_at,family_id) VALUES (?,0,?,?,?)',['',$now,$now,$matched['id']??null]);$next=(int)$db->lastInsertId();}q($db,'UPDATE vault_items SET payload=?,updated_at=?,revision=revision+? WHERE id=?',[json_encode(vaultSeal(json_encode($item,JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR),$key,'family-vault-item-v1:'.$next),JSON_THROW_ON_ERROR),$now,$id?1:0,$next]);logEntry($db,"Cá nhân: ".($id?'sửa':'thêm')." hồ sơ kho #$next");return ['ok'=>true,'id'=>$next,'owner_changed'=>$family&&$family['email']!==$item['email']];}));
    }
    if($method==='DELETE'&&$id){vaultReplySynced($db,$key,vaultMutation($db,'Xóa hồ sơ kho',function()use($db,$id,$d,$key){ $row=one($db,'SELECT * FROM vault_items WHERE id=? FOR UPDATE',[$id]);vaultGuard($row,$d);vaultFamilyGuard($db,$d,vaultRead($row,$key)['email']);q($db,'DELETE FROM vault_items WHERE id=?',[$id]);logEntry($db,"Cá nhân: xóa hồ sơ kho #$id");return ['ok'=>true];}));}
    fail('Không tìm thấy.',404);
}
