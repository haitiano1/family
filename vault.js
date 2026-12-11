import {randomBytes,timingSafeEqual} from 'node:crypto';
import {withAudit,auditLog} from './audit.js';
import {VAULT_SESSION_MS,validVaultPassword,wrapMaster,unwrapMaster,fingerprint,seal,open,normalizeTotp,totp,totpText} from './vault-crypto.js';
import {initVaultTrial,trialSeal,trialOpen} from './vault-trial.js';
export function initVault(db,{fail,email,text,calendarDate,service,commonPassword='',secure=false,switchFamily=null}){
  const one=(sql,...args)=>db.prepare(sql).get(...args),run=(sql,...args)=>db.prepare(sql).run(...args),sessionKey=randomBytes(32);
  const trial=initVaultTrial(db,{fail});
  let attempts=0,windowEnd=0;
  const meta=()=>one("SELECT value FROM vault_meta WHERE name='config'")?.value;
  // Nháp trial without the Kho password (0.53.0): its documents are sealed with a key of their own, kept with the site's
  // settings (lookup_settings 'trial_key', in backups too), so sync and save need only the site login. Documents sealed
  // with the Kho key before move to it once, the first time the Kho is open (until then Nháp trial asks for the Kho
  // password that once). Đưa về Kho and Đổi Family still need the Kho open (they write Kho accounts).
  function trialKey(kho){
    const saved=one("SELECT value FROM lookup_settings WHERE name='trial_key'")?.value,known=saved?Buffer.from(saved,'base64'):null;
    if(known?.length===32)return known;
    const rows=db.prepare('SELECT id,name,payload FROM vault_trial').all();if(rows.length&&!kho)return null;
    const key=randomBytes(32);
    for(const row of rows)run('UPDATE vault_trial SET payload=? WHERE id=?',trialSeal(trialOpen(row.payload,kho,row.name),key,row.name),row.id);
    run("DELETE FROM lookup_settings WHERE name='trial_key'");run("INSERT INTO lookup_settings(name,value) VALUES ('trial_key',?)",key.toString('base64'));
    if(rows.length)auditLog(db,'Hệ thống: Nháp trial chuyển sang khóa riêng, từ nay không cần mật khẩu Kho');
    return key;
  }
  // Family lưu trữ (0.61.0): the account of each archived Family's owner (mật khẩu, 2FA, mail khôi phục, Note), copied
  // from the Kho whenever it is open into "famarchive", sealed with the trial key, so it shows without the Kho password
  // (GET /api/vault/archived). Kept while the Family stays in Lưu trữ, even if its Kho info is deleted later.
  const FAM_ARCHIVE='famarchive';
  function famArchiveRead(key){const row=one('SELECT name,payload FROM vault_trial WHERE name=?',FAM_ARCHIVE);if(!row)return {};try{const doc=JSON.parse(trialOpen(row.payload,key,FAM_ARCHIVE));return doc&&typeof doc.items==='object'&&!Array.isArray(doc.items)?doc.items:{};}catch{return {};}}
  const archivedFamilies=()=>db.prepare("SELECT f.id,a.email FROM families f JOIN accounts a ON a.id=f.manager_id WHERE f.archived_at!=''").all();
  function famArchiveSnap(kho){
    const key=trialKeyNow(kho);if(!key)return;
    const old=famArchiveRead(key),next={};
    for(const f of archivedFamilies()){
      const item=db.prepare('SELECT * FROM vault_items WHERE family_id=?').all(f.id).map(row=>read(row,kho)).find(i=>String(i.email).toLowerCase()===String(f.email).toLowerCase());
      if(item)next[f.id]={email:item.email,password:String(item.password||''),totp:item.totp||null,recovery_email:String(item.recovery_email||''),note:String(item.note||'')};
      else if(old[f.id])next[f.id]=old[f.id];
    }
    if(JSON.stringify(next)===JSON.stringify(old))return;
    const text=JSON.stringify({items:next}),now=new Date().toISOString();
    if(one('SELECT id FROM vault_trial WHERE name=?',FAM_ARCHIVE))run('UPDATE vault_trial SET payload=?,version=version+1,updated_at=? WHERE name=?',trialSeal(text,key,FAM_ARCHIVE),now,FAM_ARCHIVE);
    else run('INSERT INTO vault_trial(name,version,payload,updated_at) VALUES (?,1,?,?)',FAM_ARCHIVE,trialSeal(text,key,FAM_ARCHIVE),now);
  }
  function trialKeyNow(kho){db.exec('BEGIN IMMEDIATE');try{const key=trialKey(kho);db.exec('COMMIT');return key;}catch(error){try{db.exec('ROLLBACK');}catch{}throw error;}}
  const token=req=>{const value=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('fam_vault='))?.slice(10);return value&&value.length<5000?value:'';};
  const addCookie=(res,line)=>{const prev=res.getHeader('Set-Cookie');res.setHeader('Set-Cookie',[...(prev?[].concat(prev):[]),line]);};
  function cookie(res,value,close=false){addCookie(res,`fam_vault=${value}; HttpOnly; SameSite=Strict; Path=/api/vault; Max-Age=${close?0:VAULT_SESSION_MS/1000}${secure?'; Secure':''}`);}
  // Nháp trial session (0.55.0): opened with the Kho password like the Kho, 30 minutes too, but kept going (trial/keep)
  // while a flow with «Không khoá luồng» is on screen; the Kho itself still locks on its own 30 minutes.
  const trialToken=req=>{const value=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('fam_trial='))?.slice(10);return value&&value.length<200?value:'';};
  const trialHash=raw=>fingerprint('family-trial-session\0'+raw);
  function trialPass(req){const raw=trialToken(req);if(!raw)return null;const row=one('SELECT expires_at FROM vault_sessions WHERE token_hash=?',trialHash(raw));return row&&row.expires_at>Date.now()?{expires:row.expires_at}:null;}
  function issueTrial(req,res,expires,out={}){const raw=randomBytes(32).toString('base64url'),old=trialToken(req);out.raw=raw;if(old)run('DELETE FROM vault_sessions WHERE token_hash=?',trialHash(old));run('INSERT INTO vault_sessions(token_hash,expires_at) VALUES (?,?)',trialHash(raw),expires);addCookie(res,`fam_trial=${raw}; HttpOnly; SameSite=Strict; Path=/api/vault; Max-Age=${24*3600}${secure?'; Secure':''}`);return expires;}
  function closeTrial(req,res){const old=trialToken(req);if(old)run('DELETE FROM vault_sessions WHERE token_hash=?',trialHash(old));addCookie(res,`fam_trial=; HttpOnly; SameSite=Strict; Path=/api/vault; Max-Age=0${secure?'; Secure':''}`);}
  // A flow marked «Không khoá luồng» in the flows document (sealed with the trial key).
  function trialNoLock(flow,key){if(typeof flow!=='string'||!/^[a-z][a-z0-9]{1,23}$/.test(flow))return false;const row=one("SELECT name,payload FROM vault_trial WHERE name='flows'");if(!row)return false;try{return JSON.parse(trialOpen(row.payload,key,row.name))?.flows?.[flow]?.nolock===true;}catch{return false;}}
  function authorize(req){const raw=token(req),config=meta();if(!raw||!config)return null;const row=one('SELECT expires_at FROM vault_sessions WHERE token_hash=?',fingerprint(raw));if(!row||row.expires_at<=Date.now())return null;try{const info=JSON.parse(open(JSON.parse(Buffer.from(raw,'base64url').toString()),sessionKey,'family-vault-session-v1'));const key=Buffer.from(info.key,'base64');if(key.length!==32||info.config_hash!==fingerprint(config)||info.expires!==row.expires_at)return null;return {key,expires:info.expires};}catch{return null;}}
  function requireOpen(req){const auth=authorize(req);if(!auth)fail('Kho đã khóa. Nhập mật khẩu kho để mở lại.',423);return auth;}
  function issueSession(req,res,key){const expires=Date.now()+VAULT_SESSION_MS,raw=Buffer.from(JSON.stringify(seal(JSON.stringify({key:key.toString('base64'),expires,config_hash:fingerprint(meta())}),sessionKey,'family-vault-session-v1'))).toString('base64url');run('DELETE FROM vault_sessions WHERE token_hash=? OR expires_at<=?',fingerprint(token(req)),Date.now());run('INSERT INTO vault_sessions(token_hash,expires_at) VALUES (?,?)',fingerprint(raw),expires);cookie(res,raw);return {ok:true,session_expires:expires,trial_expires:issueTrial(req,res,expires)};}
  function passwordKey(password){if(Date.now()>windowEnd){attempts=0;windowEnd=Date.now()+10*60000;}if(attempts>=10)fail('Đã thử nhiều lần. Chờ 10 phút rồi mở kho lại.',429);if(typeof password!=='string'||Buffer.byteLength(password)>512){attempts++;fail('Mật khẩu kho không đúng.',403);}try{const key=unwrapMaster(password,JSON.parse(meta()));attempts=0;return key;}catch{attempts++;fail('Mật khẩu kho không đúng.',403);}}
  function fields(data){const address=email(data.email);return {email:address,label:text(data.label,200),note:text(data.note,1000),password:textPassword(data.password),totp:normalizeTotp(data.totp||''),recovery_email:data.recovery_email?email(data.recovery_email):''};}
  function textPassword(value){if(typeof value!=='string'||[...value].length>2048||Buffer.byteLength(value)>8192)fail('Mật khẩu tài khoản không hợp lệ.');return value;}
  function read(row,key){try{const item=JSON.parse(open(JSON.parse(row.payload),key,'family-vault-item-v1:'+row.id)),family=row.family_id?one('SELECT f.name,a.email FROM families f JOIN accounts a ON a.id=f.manager_id WHERE f.id=?',row.family_id):null;return {...item,...(family?{email:family.email}:{})};}catch{fail('Không thể giải mã hồ sơ kho. Kiểm tra file sao lưu hoặc mở lại kho.',500);}}
  function guard(row,data){if(!row)fail('Không tìm thấy hồ sơ trong kho.',404);if(!Number.isInteger(data.revision)||data.revision!==row.revision||data.expected_created_at!==row.created_at)fail('Hồ sơ kho đã thay đổi. Tải lại kho rồi thử lại.',409);}
  function familyFor(address){return one("SELECT f.id,f.name,f.trial_date,a.email FROM families f JOIN accounts a ON a.id=f.manager_id WHERE a.email=? AND f.archived_at=''",address);}
  function familyGuard(data,address){if(!Object.hasOwn(data,'expected_family_id'))return;const family=familyFor(data.expected_manager_email);if(!Number.isSafeInteger(data.expected_family_id)||data.expected_family_id<1||family?.id!==data.expected_family_id)fail('Family hoặc mail chủ đã thay đổi. Tải lại kho rồi thử lại.',409);return family;}
  function changeOwner(family,address){if(!family||family.email===address)return;if(one('SELECT id FROM members WHERE family_id=? AND email=?',family.id,address))fail('Mail mới trùng khách trong Family.',409);let account=one('SELECT * FROM accounts WHERE email=?',address);if(account&&one('SELECT id FROM families WHERE manager_id=? AND id!=?',account.id,family.id))fail('Mail mới đã thuộc Family khác.',409);if(!account)account={id:Number(run('INSERT INTO accounts(email,note,created_at) VALUES (?,?,?)',address,'',new Date().toISOString()).lastInsertRowid)};run('UPDATE families SET manager_id=? WHERE id=?',account.id,family.id);auditLog(db,`Cá nhân: đổi mail Family #${family.id} từ ${family.email} sang ${address} qua Kho tài khoản`);}
  // Family cần xử lý (0.45.0) shows each Family's Kho Note even while the Kho is locked: every time the Kho is open, the
  // Note of each account is copied to vault_notes in plain text (password, 2FA, mail khôi phục stay encrypted only).
  // Family links are read at display time, so moving an account between Families needs no copy.
  // The parts «2FA: …» and «Khôi phục: …» that Đưa về Kho writes into the Note (a key or mail it could not read) stay
  // encrypted too. The copy is only for display: if it fails, the Kho request still goes through.
  function publicNote(note){return String(note||'').split(/\r?\n/).map(line=>line.split(' · ').filter(part=>!/^\s*(2FA|Khôi phục)\s*:/i.test(part)).join(' · ').trim()).filter(Boolean).join('\n');}
  function syncNotes(key){try{
    const have=new Map(db.prepare('SELECT item_id,note FROM vault_notes').all().map(r=>[r.item_id,r.note])),keep=new Set();
    for(const row of db.prepare('SELECT * FROM vault_items').all()){
      let note='';try{note=publicNote(read(row,key).note);}catch{continue;}
      if(!note)continue;keep.add(row.id);
      if(have.get(row.id)!==note)run('INSERT INTO vault_notes(item_id,note) VALUES (?,?) ON CONFLICT(item_id) DO UPDATE SET note=excluded.note',row.id,note);
    }
    for(const id of have.keys())if(!keep.has(id))run('DELETE FROM vault_notes WHERE item_id=?',id);
  }catch(error){console.error('Kho Note (vault_notes):',error.message);}}
  async function bindLinks(key){const links=db.prepare('SELECT * FROM vault_items WHERE family_id IS NULL').all().map(row=>({row,family:familyFor(read(row,key).email)})).filter(({family})=>family&&!one('SELECT id FROM vault_items WHERE family_id=?',family.id));if(!links.length)return;await mutate('Liên kết Kho với Family',()=>{for(const {row,family} of links)if(!one('SELECT id FROM vault_items WHERE family_id=?',family.id))run('UPDATE vault_items SET family_id=?,revision=revision+1 WHERE id=?',family.id,row.id);auditLog(db,`Cá nhân: liên kết ${links.length} hồ sơ kho với Family`);});}
  function importItems(data,key,preview=false){
    if(!Array.isArray(data.items)||!data.items.length||data.items.length>500)fail('Chọn từ 1 đến 500 tài khoản để nhập.');
    const allowed=['password','totp','recovery_email','label','note'],preserve=data.preserve_fields||[];if(!Array.isArray(preserve)||preserve.some(k=>!allowed.includes(k)))fail('Cột giữ nguyên không hợp lệ.');
    const records=new Map(db.prepare('SELECT * FROM vault_items').all().map(row=>[read(row,key).email,row])),seen=new Set();
    return data.items.map((row,index)=>{const line=Number.isInteger(row?.line)&&row.line>0?row.line:index+2;let address,item;try{if(!row||typeof row!=='object')throw Error('Thông tin không hợp lệ.');address=email(row.email);}catch(error){fail(`Dòng ${line}: ${error.message}`);}if(seen.has(address))fail(`Dòng ${line}: tài khoản trùng trong bảng nhập.`,409);seen.add(address);
      const record=records.get(address)||null,family=familyFor(address);if(data.family_only===true&&!family)fail(`Dòng ${line}: chưa có Family đang quản lý với mail chủ này.`);if(record&&data.update_existing!==true)fail(`Dòng ${line}: tài khoản đã có trong kho. Bật cập nhật tài khoản đã có.`,409);
      if(data.update_existing===true&&!preview){if(!Object.hasOwn(row,'expected_id')||row.expected_id!==(record?.id??null)||data.family_only===true&&row.expected_family_id!==family.id)fail(`Dòng ${line}: dữ liệu đã thay đổi từ lúc xem trước. Xem trước lại.`,409);if(record&&(row.expected_revision!==record.revision||row.expected_created_at!==record.created_at))fail(`Dòng ${line}: hồ sơ đã thay đổi từ lúc xem trước. Xem trước lại.`,409);}
      const values={...row,email:address};if(record){const old=read(record,key);for(const k of allowed)if(preserve.includes(k)||data.keep_empty===true&&typeof values[k]==='string'&&(k==='password'?values[k]==='':!values[k].trim()))values[k]=k==='totp'?totpText(old.totp,old.email):old[k]||'';}
      try{item=fields(values);}catch(error){fail(`Dòng ${line}: ${error.message}`);}return {line,item,record,family};
    });
  }
  function insert(item,key){const now=new Date().toISOString(),family=familyFor(item.email),id=Number(run('INSERT INTO vault_items(payload,revision,created_at,updated_at,family_id) VALUES (?,0,?,?,?)','',now,now,family?.id||null).lastInsertRowid);run('UPDATE vault_items SET payload=? WHERE id=?',JSON.stringify(seal(JSON.stringify(item),key,'family-vault-item-v1:'+id)),id);return id;}
  const mutate=(action,operation)=>withAudit(db,action,operation);
  // Nháp trial → Kho (0.39.0): each ✓ trial account becomes a new Family (mail chủ = the Gmail, ngày trial = the day
  // of ✓, name "Family <Gmail>", the chosen service) and its password, 2FA, mail khôi phục and note go into the Kho,
  // linked to that Family. A Gmail that already has a Family gets no second one, only its Kho info; an archived
  // Family is left alone; Kho info already saved for a Gmail is kept. Invalid rows are reported and skipped; the
  // rest is written in one step. The row's Ghi chú (family_note, 0.47.0) also becomes the Family's own note: on a new
  // Family, or on an existing one whose note is empty (a note already written there is kept).
  function moveTrial(items,product,key){
    const records=new Map(db.prepare('SELECT * FROM vault_items').all().map(row=>[read(row,key).email,row])),now=new Date().toISOString();
    const created=[],existing=[],invalid=[],seen=new Set();
    for(const raw of items){
      let address,item,trial;
      try{if(!raw||typeof raw!=='object'||Array.isArray(raw))fail('Thông tin không hợp lệ.');address=email(raw.email);item=fields({email:address,label:'',note:raw.note??'',password:raw.password??'',totp:raw.totp??'',recovery_email:raw.recovery_email??''});trial=calendarDate(raw.trial_date??'');}
      catch(error){invalid.push({email:String(raw?.email??'').trim().slice(0,254),error:error.message});continue;}
      if(seen.has(address))continue;seen.add(address);
      const familyNote=typeof raw.family_note==='string'?raw.family_note.trim().slice(0,1000):'';
      const account=one('SELECT id FROM accounts WHERE email=?',address),family=account?one('SELECT id,archived_at,note FROM families WHERE manager_id=?',account.id):null;
      if(family?.archived_at){existing.push({email:address,family_id:family.id,archived:true,kept:false});continue;}
      let familyId=family?.id;
      if(!family){const manager=account?.id??Number(run('INSERT INTO accounts(email,note,created_at) VALUES (?,?,?)',address,'',now).lastInsertRowid);familyId=Number(run('INSERT INTO families(name,manager_id,service,note,created_at,trial_date) VALUES (?,?,?,?,?,?)',`Family ${address}`.slice(0,200),manager,product,familyNote,now,trial).lastInsertRowid);}
      const noted=!!familyNote&&(!family||!String(family.note||'').trim());
      if(family&&noted)run('UPDATE families SET note=? WHERE id=?',familyNote,familyId);
      // Kho info: saved (linked to the Family) unless the Kho already has some for this Gmail, which stays as it is.
      const record=records.get(address);
      if(!record)insert(item,key);
      else if(!record.family_id)run('UPDATE vault_items SET family_id=?,revision=revision+1,updated_at=? WHERE id=?',familyId,now,record.id);
      (family?existing:created).push({email:address,family_id:familyId,archived:false,kept:!!record,noted});
    }
    return {created,existing,invalid};
  }
  async function trialToKho(data,key){
    if(!Array.isArray(data.items)||!data.items.length||data.items.length>200)fail('Chọn từ 1 đến 200 tài khoản để đưa về Kho.');
    const product=service(data.service);
    return await mutate('Đưa Nháp trial về Kho',()=>{
      const {created,existing,invalid}=moveTrial(data.items,product,key),saved=created.length+existing.filter(e=>!e.archived).length;
      if(saved)auditLog(db,`Cá nhân: đưa ${saved} tài khoản từ Nháp trial về Kho, tạo ${created.length} Family`);
      return {ok:true,created,existing,invalid};
    });
  }
  // Family cần xử lý → Đổi Family with a ✓ account of Nháp trial (0.47.0), in one step: the account goes to the Kho as
  // Đưa về Kho does (a prepared Family of the Family's service), then the Family changes to it as Đổi Family does with
  // a prepared mail (switchFamily in lookup.js): its password, 2FA, mail khôi phục, Note and Ghi chú come along, and the
  // old mail, its Kho info and its note stay in the archived Family "… · Mail cũ". If any part fails, nothing changes.
  // The old owner's Gmail and Kho info as a row of Nháp trial → Lưu trữ (0.51.0), before Đổi Family replaces them.
  function keepOldOwner(familyId,replacement,at,key){
    const f=one('SELECT f.id,f.name,a.email FROM families f JOIN accounts a ON a.id=f.manager_id WHERE f.id=?',familyId);if(!f)return;
    const item=one('SELECT * FROM vault_items WHERE family_id=?',f.id);let fields={};if(item){try{fields=read(item,key);}catch{fields={};}}
    const when=typeof at==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(at)?` lúc ${at.slice(11,16)} ${at.slice(8,10)}/${at.slice(5,7)}/${at.slice(0,4)}`:'';
    const note=[fields.note,`Family ${f.name} đổi sang ${replacement}${when}`].filter(Boolean).join(' · ').slice(0,500);
    trial.keep({id:Date.now()*1000+Math.floor(Math.random()*1000),email:f.email,password:String(fields.password||''),recovery:String(fields.recovery_email||''),secret:fields.totp&&typeof fields.totp==='object'?totpText(fields.totp,f.email):String(fields.totp||''),extras:[],status:'',status_at:'',note,hidden:false,kept_at:new Date().toISOString()},trialKey(key));
    auditLog(db,`Cá nhân: lưu ${f.email} vào Nháp trial → Lưu trữ (45 ngày)`);
  }
  // Đổi Family with the Kho open (0.51.0 also for a typed mail): item = a ✓ account of Nháp trial, or replacement_email.
  async function trialSwitch(data,key){
    const raw=data?.item,typed=data?.replacement_email;
    if(raw!==undefined&&(!raw||typeof raw!=='object'||Array.isArray(raw)))fail('Chọn tài khoản trong Nháp trial.');
    if(raw===undefined&&typeof typed!=='string')fail('Nhập mail chủ mới hoặc chọn tài khoản trong Nháp trial.');
    const family=Number.isSafeInteger(data.family_id)&&data.family_id>0?one("SELECT id,service FROM families WHERE id=? AND archived_at=''",data.family_id):null;
    if(!family)fail('Không tìm thấy Family đang hoạt động.',404);
    if(!switchFamily)fail('Chưa hỗ trợ đổi mail chủ.',501);
    return await mutate('Đổi Family',()=>{
      let entry={email:'',kept:false};
      if(raw!==undefined){
        const moved=moveTrial([raw],family.service,key);
        if(moved.invalid.length)fail(moved.invalid[0].error);
        entry=moved.created[0]||moved.existing[0];
        if(entry.archived)fail('Gmail này thuộc một Family đã lưu trữ. Khôi phục hoặc xóa hẳn Family đó trước.',409);
        auditLog(db,`Cá nhân: lấy ${entry.email} từ Nháp trial cho Đổi Family`);
      }else entry.email=email(typed);
      keepOldOwner(family.id,entry.email,data.at,key);
      const result=switchFamily(family.id,{at:data.at,invite_count:data.invite_count,expected_manager_email:data.expected_manager_email,expected_trial_date:data.expected_trial_date,replacement_email:entry.email});
      return {...result,email:entry.email,kept:entry.kept,note:one('SELECT note FROM families WHERE id=?',family.id).note};
    });
  }
  return async function route(req,res,path,data={}){
    const method=req.method,config=meta();
    if(method==='GET'&&path==='/api/vault/status'){const auth=authorize(req);return {configured:!!config,unlocked:!!auth,session_expires:auth?.expires||null,trial_expires:trialPass(req)?.expires||null,trial_open:!!one("SELECT value FROM lookup_settings WHERE name='trial_key'")||!one('SELECT id FROM vault_trial LIMIT 1')};}
    if(method==='POST'&&path==='/api/vault/setup'){
      if(config||one('SELECT id FROM vault_items LIMIT 1'))fail('Kho đã có mật khẩu. Chọn Mở kho.',409);validVaultPassword(data.password,commonPassword);if(data.confirm_password!==data.password)fail('Hai mật khẩu kho chưa giống nhau.');
      const key=randomBytes(32);try{return await mutate('Tạo mật khẩu kho',()=>{run("INSERT INTO vault_meta(name,value) VALUES ('config',?)",JSON.stringify(wrapMaster(data.password,key)));auditLog(db,'Cá nhân: tạo kho tài khoản đã mã hóa');return issueSession(req,res,key);});}finally{key.fill(0);}
    }
    if(method==='POST'&&path==='/api/vault/unlock'){if(!config)fail('Tạo mật khẩu kho lần đầu.');const key=passwordKey(data.password);try{await bindLinks(key);syncNotes(key);return issueSession(req,res,key);}finally{key.fill(0);}}
    if(method==='POST'&&path==='/api/vault/lock'){run('DELETE FROM vault_sessions WHERE token_hash=?',fingerprint(token(req)));cookie(res,'',true);if(data?.trial===true)closeTrial(req,res);return {ok:true};}
    // Family lưu trữ (0.61.0): the site login is enough; the copy is refreshed first when the Kho is open.
    if(method==='GET'&&path==='/api/vault/archived'){
      const open=authorize(req);if(open)famArchiveSnap(open.key);
      const key=trialKeyNow(open?.key),now=Date.now();if(!key)return {items:[],needs_kho:true,server_time:now};
      const saved=famArchiveRead(key);
      return {items:archivedFamilies().filter(f=>saved[f.id]).map(f=>{const i=saved[f.id],t=i.totp&&typeof i.totp==='object'&&typeof i.totp.secret==='string'?i.totp:{secret:'',algorithm:'SHA1',period:30};return {family_id:f.id,email:i.email,password:i.password,recovery_email:i.recovery_email,note:i.note,has_totp:!!t.secret,totp_key:totpText(t,i.email),...totp(t,now)};}),needs_kho:false,server_time:now};
    }
    // Nháp trial (0.55.0): the Kho open, or a Nháp trial session (opened with the Kho password, kept going on a flow with
    // «Không khoá luồng»). Sealed with the trial key (0.53.0); kho_configured tells whether Đưa về Kho / Đổi Family can go.
    if(method==='POST'&&['/api/vault/trial/sync','/api/vault/trial/save','/api/vault/trial/keep'].includes(path)){
      const open=authorize(req),fresh={};let pass=trialPass(req);
      if(!open&&!pass)fail('Nháp trial đã khóa. Nhập mật khẩu Kho để mở.',423);
      if(open&&(!pass||pass.expires<open.expires))pass={expires:issueTrial(req,res,open.expires,fresh)};
      const key=trialKeyNow(open?.key);
      if(!key)fail('Nhập mật khẩu Kho để mở Nháp trial.',423);
      if(path.endsWith('/keep')){const nolock=trialNoLock(data?.flow,key);if(nolock){pass={expires:Date.now()+VAULT_SESSION_MS};run('UPDATE vault_sessions SET expires_at=? WHERE token_hash=?',pass.expires,trialHash(fresh.raw||trialToken(req)));}
        return {ok:true,nolock,trial_expires:pass.expires,session_expires:open?.expires||null,kho_configured:!!config,server_time:Date.now()};}
      return {...(path.endsWith('/sync')?trial.sync(data,key):trial.save(data,key)),session_expires:open?.expires||null,trial_expires:pass.expires,kho_configured:!!config,server_time:Date.now()};
    }
    const auth=requireOpen(req);try{
      const result=await (async()=>{
      // Nháp trial (Tiện ích): encrypted documents shared by every device that opens the Kho; no journal entry per save.
      if(method==='POST'&&path==='/api/vault/trial/to-kho')return await trialToKho(data,auth.key);
      if(method==='POST'&&path==='/api/vault/trial/switch')return await trialSwitch(data,auth.key);
      if(method==='POST'&&path==='/api/vault/import/preview'){const rows=importItems(data,auth.key,true),updated=rows.filter(r=>r.record).length;return {count:rows.length,created:rows.length-updated,updated,items:rows.map(({line,item:i,record,family})=>({line,email:i.email,label:i.label,trial_date:family?.trial_date||'',note:i.note,recovery_email:i.recovery_email,has_password:!!i.password,has_totp:!!i.totp.secret,action:record?'update':'create',expected_id:record?.id??null,expected_revision:record?.revision??null,expected_created_at:record?.created_at??null,expected_family_id:family?.id??null}))};}
      if(method==='POST'&&path==='/api/vault/import')return await mutate('Nhập hàng loạt kho tài khoản',()=>{const rows=importItems(data,auth.key),updated=rows.filter(r=>r.record).length,ids=rows.map(({item,record})=>{if(!record)return insert(item,auth.key);run('UPDATE vault_items SET payload=?,updated_at=?,revision=revision+1 WHERE id=?',JSON.stringify(seal(JSON.stringify(item),auth.key,'family-vault-item-v1:'+record.id)),new Date().toISOString(),record.id);return record.id;});auditLog(db,`Cá nhân: nhập hàng loạt kho, thêm ${ids.length-updated}, cập nhật ${updated} hồ sơ đã mã hóa`);return {ok:true,count:ids.length,created:ids.length-updated,updated,ids};});
      if(method==='GET'&&path==='/api/vault/items'){await bindLinks(auth.key);famArchiveSnap(auth.key);const now=Date.now();return {items:db.prepare('SELECT * FROM vault_items ORDER BY id DESC').all().map(row=>{const item=read(row,auth.key);return {id:row.id,family_id:row.family_id,family_id:row.family_id,revision:row.revision,created_at:row.created_at,updated_at:row.updated_at,email:item.email,label:item.label,note:item.note||'',recovery_email:item.recovery_email,has_password:!!item.password,has_totp:!!item.totp.secret,totp_key:totpText(item.totp,item.email),...totp(item.totp,now)};}),server_time:now,session_expires:auth.expires};}
      if(method==='POST'&&path==='/api/vault/password'){const old=passwordKey(data.current_password);try{if(!timingSafeEqual(old,auth.key))fail('Mật khẩu kho không đúng.',403);}finally{old.fill(0);}validVaultPassword(data.password,commonPassword);if(data.password!==data.confirm_password)fail('Hai mật khẩu kho chưa giống nhau.');return await mutate('Đổi mật khẩu kho',()=>{run("UPDATE vault_meta SET value=? WHERE name='config'",JSON.stringify(wrapMaster(data.password,auth.key)));run('DELETE FROM vault_sessions');auditLog(db,'Cá nhân: đổi mật khẩu kho, khóa các phiên cũ');return issueSession(req,res,auth.key);});}
      const match=path.match(/^\/api\/vault\/items\/(\d+)$/),id=match?Number(match[1]):null;
      if(method==='GET'&&id){const row=one('SELECT * FROM vault_items WHERE id=?',id);if(!row)fail('Không tìm thấy hồ sơ trong kho.',404);const item=read(row,auth.key);return {...item,note:item.note||'',totp:totpText(item.totp,item.email),id,family_id:row.family_id,revision:row.revision,created_at:row.created_at};}
      if((method==='POST'&&path==='/api/vault/items')||(method==='PATCH'&&id)){const row=id?one('SELECT * FROM vault_items WHERE id=?',id):null;if(id)guard(row,data);const item=fields(data);if(db.prepare('SELECT * FROM vault_items WHERE id!=?').all(id||0).some(other=>read(other,auth.key).email===item.email))fail('Tài khoản này đã có trong kho.',409);return await mutate(id?'Sửa hồ sơ kho':'Thêm hồ sơ kho',()=>{const family=familyGuard(data,item.email);if(row?.family_id&&family&&row.family_id!==family.id)fail('Family liên kết đã thay đổi.',409);if(row?.family_id&&!family&&read(row,auth.key).email!==item.email)fail('Chọn Family liên kết để đổi mail.',409);changeOwner(family,item.email);const now=new Date().toISOString();let next=id;if(!next)next=Number(run('INSERT INTO vault_items(payload,revision,created_at,updated_at,family_id) VALUES (?,0,?,?,?)','',now,now,family?.id||familyFor(item.email)?.id||null).lastInsertRowid);run('UPDATE vault_items SET payload=?,updated_at=?,revision=revision+? WHERE id=?',JSON.stringify(seal(JSON.stringify(item),auth.key,'family-vault-item-v1:'+next)),now,id?1:0,next);auditLog(db,`Cá nhân: ${id?'sửa':'thêm'} hồ sơ kho #${next}`);return {ok:true,id:next,owner_changed:!!family&&family.email!==item.email};});}
      if(method==='DELETE'&&id){const row=one('SELECT * FROM vault_items WHERE id=?',id);guard(row,data);return await mutate('Xóa hồ sơ kho',()=>{familyGuard(data,read(row,auth.key).email);run('DELETE FROM vault_items WHERE id=?',id);auditLog(db,`Cá nhân: xóa hồ sơ kho #${id}`);return {ok:true};});}
      fail('Không tìm thấy.',404);
      })();
      // The readable Notes follow every Kho request that can add, change or remove an account (not Nháp trial saves).
      if(!/^\/api\/vault\/trial\/(sync|save)$/.test(path)&&path!=='/api/vault/import/preview')syncNotes(auth.key);
      return result;
    }finally{auth.key.fill(0);}
  };
}
