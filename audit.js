const tracked=['accounts','families','members','archived_customers','renewal_history','other_purchases','issues','new_purchase_history','family_statuses','family_invites','member_moves','customer_reports'];
const scopes=new WeakMap();
const lowerRegistered=new WeakSet();
function snapshot(db) {return Object.fromEntries(tracked.map(t=>[t,db.prepare(`SELECT * FROM ${t} ORDER BY id`).all()]));}
export function auditLog(db,message) {
  const scope=scopes.get(db);if(scope){scope.messages.push(message);return;}
  db.prepare('INSERT INTO logs(message,created_at) VALUES (?,?)').run(message,new Date().toISOString());
}
export function beginAudit(db,action,actor='Cá nhân') {
  if(scopes.has(db))throw Error('Audit scope already open');
  db.exec('SAVEPOINT audit_request');
  const scope={action,actor,before:snapshot(db),messages:[]};scopes.set(db,scope);return scope;
}
export function cancelAudit(db) {scopes.delete(db);db.exec('ROLLBACK TO audit_request; RELEASE audit_request');}
export function finishAudit(db) {
  const scope=scopes.get(db);if(!scope)return;
  try {
    const after=snapshot(db),changes=[];
    for(const table of tracked){const beforeMap=new Map(scope.before[table].map(r=>[r.id,r])),afterMap=new Map(after[table].map(r=>[r.id,r]));for(const id of new Set([...beforeMap.keys(),...afterMap.keys()])){const before=beforeMap.get(id)||null,next=afterMap.get(id)||null;if(JSON.stringify(before)!==JSON.stringify(next))changes.push({table,id,before,after:next});}}
    if(changes.length||scope.messages.length){const identities=[...new Set(changes.flatMap(c=>{return [c.before,c.after].filter(Boolean).flatMap(r=>{const values=[r.email,r.subject_email,r.original_email,r.name,r.family_name];if(c.table==='families')values.push(scope.before.accounts.find(a=>a.id===r.manager_id)?.email,after.accounts.find(a=>a.id===r.manager_id)?.email);return values.filter(Boolean);});} ))];const message=[scope.action,...identities,...scope.messages].join(' · ');db.prepare('INSERT INTO audit_events(action,actor,message,details,created_at) VALUES (?,?,?,?,?)').run(scope.action,scope.actor,message,JSON.stringify({changes,messages:scope.messages}),new Date().toISOString());}
    db.exec('RELEASE audit_request');scopes.delete(db);
  }catch(error){cancelAudit(db);throw error;}
}
export async function withAudit(db,action,operation,actor='Cá nhân') {beginAudit(db,action,actor);try {const result=await operation();finishAudit(db);return result;}catch(error){if(scopes.has(db))cancelAudit(db);throw error;}}
export function journal(db,params) {
  if(!lowerRegistered.has(db)){db.function('fam_lower',{deterministic:true},s=>String(s||'').toLocaleLowerCase());lowerRegistered.add(db);}
  const page=Math.max(1,Math.min(100000,Math.trunc(Number(params.get('page')))||1)),search=String(params.get('search')||'').slice(0,200).toLocaleLowerCase(),category=params.get('category')||'all';
  if(!['all','create','edit','delete','renewal','transfer','restore','import','other'].includes(category))throw Object.assign(Error('Loại thao tác không hợp lệ.'),{status:400});
  // Classify the recorded action, not free text that may mention another operation.
  // "Lưu trữ sản phẩm" is the existing action for the product's Xóa button.
  const union="SELECT id,'audit' AS kind,action,actor,message,created_at,CASE WHEN action LIKE 'Xóa %' OR action LIKE 'Lưu trữ %' OR action LIKE 'Tự động lưu trữ%' THEN 'delete' WHEN action LIKE 'Sửa %' OR action='Đổi mật khẩu kho' THEN 'edit' WHEN action LIKE 'Thêm %' OR action='Tạo mật khẩu kho' THEN 'create' WHEN action LIKE 'Gia hạn %' THEN 'renewal' WHEN action='Chuyển Family' THEN 'transfer' WHEN action LIKE 'Khôi phục %' THEN 'restore' WHEN action LIKE 'Nhập %' OR action LIKE 'Xem trước CSV%' THEN 'import' ELSE 'other' END AS category FROM audit_events UNION ALL SELECT id,'log' AS kind,'Nhật ký cũ' AS action,'Cá nhân' AS actor,message,created_at,'other' AS category FROM logs";
  const where=" WHERE fam_lower(message) LIKE ? ESCAPE '\\'"+(category==='all'?'':' AND category=?'),pattern='%'+search.replace(/[\\%_]/g,c=>'\\'+c)+'%',values=category==='all'?[pattern]:[pattern,category];
  const total=db.prepare(`SELECT COUNT(*) AS n FROM (${union}) j${where}`).get(...values).n;
  const entries=db.prepare(`SELECT * FROM (${union}) j${where} ORDER BY created_at DESC,id DESC LIMIT 50 OFFSET ?`).all(...values,(page-1)*50);
  const details=db.prepare('SELECT details FROM audit_events WHERE id=?');for(const e of entries)if(e.kind==='audit'){const raw=details.get(e.id)?.details;Object.assign(e,journalBrief(raw));let parsed=null;try{parsed=JSON.parse(raw||'{}');}catch{}e.undo=undoState(e.action,e.actor,e.created_at,parsed);}
  return {entries,total,page,page_size:50};
}
// Nhật ký gọn (0.67.0): the list carries the first changes of each entry (long texts cut) so the page can write one
// short line per change, e.g. «khách a@…: Family A → Family B»; Xem chi tiết still has everything.
export function journalBrief(raw){let data;try{data=JSON.parse(raw||'{}');}catch{return {changes:[],change_count:0};}const all=Array.isArray(data.changes)?data.changes:[];
  const cut=row=>row&&Object.fromEntries(Object.entries(row).map(([k,v])=>[k,typeof v==='string'&&v.length>160?v.slice(0,160)+'…':v]));
  return {changes:all.slice(0,30).map(c=>({table:c.table,id:c.id,before:cut(c.before),after:cut(c.after)})),change_count:all.length,notes:Array.isArray(data.messages)?data.messages.slice(0,5):null};}
export function journalEntry(db,kind,id) {const row=db.prepare(`SELECT * FROM ${kind==='audit'?'audit_events':'logs'} WHERE id=?`).get(id);return row ? {...row,kind,changes:kind==='audit'?JSON.parse(row.details).changes:[]} : null;}
const lookupActions={'/api/lookup/open':'Khách mở link mời','/api/lookup/joined':'Khách xác nhận vào nhóm','/api/lookup/report':'Khách báo lỗi vào nhóm','/api/lookup/problem':'Khách báo mất Premium'};
function lookupAction(method,path){if(path.startsWith('/api/lookup/'))return lookupActions[path]||'Khách tra cứu';if(/^\/api\/families\/\d+\/notice$/.test(path))return 'Sửa thông báo cho khách';if(path==='/api/message-templates')return 'Sửa lời nhắn mẫu';if(path==='/api/amount-presets')return 'Sửa số tiền có sẵn';if(path.startsWith('/api/media'))return 'Tải video hướng dẫn';if(/^\/api\/families\/\d+\/status$/.test(path))return 'Sửa trạng thái Family';if(path==='/api/invites/delete'||/^\/api\/families\/\d+\/invites\/delete$/.test(path))return 'Xóa link mời';if(/^\/api\/families\/\d+\/invites$/.test(path))return 'Thêm link mời';if(/^\/api\/families\/\d+\/invite-mails$/.test(path))return method==='DELETE'?'Xóa mail mời':'Tạo mail mời';if(path==='/api/gen-mails')return 'Tạo mail mời';if(/^\/api\/gen-mails\/\d+$/.test(path))return method==='DELETE'?'Xóa mail mời':'Sửa ghi chú mail mời';if(/^\/api\/invites\/\d+\/recipients$/.test(path))return 'Gán mail cho link mời';if(/^\/api\/families\/\d+\/assign-links$/.test(path))return 'Gán link cho khách';if(/^\/api\/invites\/\d+\/holder$/.test(path))return 'Đổi khách nhận link';if(/^\/api\/invites\/\d+\/sent$/.test(path))return 'Đánh dấu link đã gửi';if(/^\/api\/families\/\d+\/hand-over$/.test(path))return 'Cho khách vào Family mới';if(/^\/api\/invites\/\d+$/.test(path))return method==='DELETE'?'Xóa link mời':'Sửa link mời';if(path==='/api/moves')return 'Chuyển Family';if(/^\/api\/moves\/\d+$/.test(path))return 'Sửa chuyển nhóm';if(path==='/api/lookup-settings')return 'Sửa trang tra cứu';if(path==='/api/lookup-codes')return 'Sửa mã tra cứu';if(/^\/api\/customer-reports\/\d+$/.test(path))return 'Xử lý khách báo lỗi';if(path==='/api/backup-auto/send')return 'Gửi sao lưu lên Telegram';if(path==='/api/backup-auto')return 'Sửa sao lưu tự động';if(path.startsWith('/api/telegram'))return 'Sửa thông báo Telegram';if(path==='/api/family-followups/order')return 'Sắp xếp Family cần xử lý';if(/^\/api\/family-followups\/\d+\/handled$/.test(path))return 'Xóa case đã xử lý';if(path==='/api/family-followups')return 'Hold Family';if(/^\/api\/family-followups\/\d+$/.test(path))return 'Bỏ hold Family';if(/^\/api\/families\/\d+\/renew$/.test(path))return 'Gia hạn Family';if(/^\/api\/families\/\d+\/switch$/.test(path))return 'Đổi Family';return '';}
export function auditAction(method,path){const lookup=lookupAction(method,path);if(lookup)return lookup;if(/^\/api\/journal\/audit\/\d+\/undo$/.test(path))return 'Hoàn tác';if(/^\/api\/renewal-history\/\d+$/.test(path))return method==='DELETE'?'Xóa lượt gia hạn':'Sửa lượt gia hạn';if(/^\/api\/new-purchases\/\d+$/.test(path))return method==='DELETE'?'Xóa lượt mua mới':'Sửa lượt mua mới';if(/^\/api\/members\/\d+\/payment$/.test(path))return 'Sửa thanh toán khách';const part=path.split('/')[2],label={families:'Family',members:'khách',accounts:'email quản lý','other-products':'sản phẩm',issues:'lỗi',restore:'dữ liệu',archives:'khách lưu trữ',import:'CSV'}[part]||'dữ liệu';if(path==='/api/issues/order')return 'Sửa thứ tự lỗi';if(path.startsWith('/api/other-products/import/'))return path.endsWith('/confirm')?'Nhập sản phẩm từ Sheet':'Xem trước CSV sản phẩm';if(/^\/api\/members\/(\d+\/)?transfer$/.test(path))return 'Chuyển Family';if(part==='archived-families')return method==='DELETE'?'Xóa Family lưu trữ':'Khôi phục Family';if(path.includes('/renewal'))return 'Gia hạn khách';if(part==='import')return path.endsWith('commit')?'Nhập CSV':'Xem trước CSV';if(part==='restore')return 'Khôi phục dữ liệu';if(part==='archives')return method==='DELETE'?'Xóa hồ sơ lưu trữ':'Khôi phục hồ sơ lưu trữ';if(part==='other-products'&&method==='DELETE')return 'Lưu trữ sản phẩm';return ({POST:'Thêm',PATCH:'Sửa',DELETE:'Xóa'}[method]||'Tự động lưu trữ')+' '+label;}
// Hoàn tác (0.68.0): put the rows of one journal entry back the way they were before it. Only for everyday actions whose
// changes stay inside the journaled tables (a Kho link, a new owner or a Family put away also touch other data), within
// 7 days, and only while every row still looks exactly as that action left it: any later change to the same rows blocks it.
export const UNDO_ACTIONS=['Thêm khách','Sửa khách','Xóa khách','Sửa thanh toán khách','Gia hạn khách','Sửa lượt gia hạn','Xóa lượt gia hạn','Sửa lượt mua mới','Xóa lượt mua mới','Chuyển Family','Sửa Family','Thêm lỗi','Sửa lỗi','Xóa lỗi','Khôi phục hồ sơ lưu trữ'];
const UNDO_DAYS=7,UNDO_MAX=300;
const undoTables=new Set(['families','members','archived_customers','renewal_history','other_purchases','issues','new_purchase_history','family_statuses','family_invites','member_moves','customer_reports']);
const sameValue=(a,b)=>(a===null||a===undefined)?(b===null||b===undefined):(b!==null&&b!==undefined&&String(a)===String(b));
const sameRow=(a,b)=>!a||!b?!a&&!b:Object.keys({...a,...b}).every(k=>sameValue(a[k],b[k]));
export function undoState(action,actor,createdAt,details){
  if(details?.undone_at)return 'done';
  const changes=Array.isArray(details?.changes)?details.changes:[];
  if(actor!=='Cá nhân'||!UNDO_ACTIONS.includes(action)||!changes.length||changes.length>UNDO_MAX||Date.now()-Date.parse(createdAt)>UNDO_DAYS*86400000)return null;
  for(const c of changes){if(!undoTables.has(c.table))return null;if(c.table==='families'&&(!c.before||!c.after||!sameValue(c.before.manager_id,c.after.manager_id)||!sameValue(c.before.archived_at,c.after.archived_at)))return null;}
  return 'ok';
}
export function undoAudit(db,id){
  const fail=(message,status=400)=>{throw Object.assign(Error(message),{status});};
  const event=db.prepare('SELECT * FROM audit_events WHERE id=?').get(id);if(!event)fail('Không tìm thấy nhật ký.',404);
  let details;try{details=JSON.parse(event.details);}catch{fail('Nhật ký này không còn đủ dữ liệu để hoàn tác.');}
  const state=undoState(event.action,event.actor,event.created_at,details);
  if(state==='done')fail('Thao tác này đã được hoàn tác.',409);
  if(state!=='ok')fail(`Không hoàn tác được «${event.action}»: chỉ hoàn tác được thao tác thường trong ${UNDO_DAYS} ngày, không gồm đổi mail chủ, Kho hay lưu trữ Family.`);
  const changes=details.changes,current=c=>db.prepare(`SELECT * FROM ${c.table} WHERE id=?`).get(c.id)||null;
  if(changes.some(c=>[c.before,c.after].some(r=>r&&Object.keys(r).some(k=>!/^[a-z_]+$/.test(k)))))fail('Nhật ký này không còn đủ dữ liệu để hoàn tác.');
  for(const c of changes)if(!sameRow(current(c),c.after))fail('Không hoàn tác được: dữ liệu của thao tác này đã được sửa tiếp sau đó. Xem Nhật ký các thao tác sau để sửa tay.',409);
  const counts=()=>Object.fromEntries([...undoTables].map(t=>[t,db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n]));const before=counts();
  const order=tracked.filter(t=>undoTables.has(t)),put=(c)=>{const cols=Object.keys(c.before);db.prepare(`INSERT INTO ${c.table}(${cols.join(',')}) VALUES (${cols.map(()=>'?').join(',')})`).run(...cols.map(k=>c.before[k]));};
  db.exec('PRAGMA defer_foreign_keys=ON');
  for(const table of order)for(const c of changes.filter(x=>x.table===table&&x.before)){if(!c.after)put(c);else{const cols=Object.keys(c.before).filter(k=>k!=='id');db.prepare(`UPDATE ${table} SET ${cols.map(k=>k+'=?').join(',')} WHERE id=?`).run(...cols.map(k=>c.before[k]),c.id);}}
  for(const table of [...order].reverse())for(const c of changes.filter(x=>x.table===table&&!x.before))db.prepare(`DELETE FROM ${table} WHERE id=?`).run(c.id);
  // Nothing else may have moved (a cascade, a later row): otherwise the whole undo is rolled back.
  const after=counts();for(const t of undoTables){const expected=before[t]+changes.filter(c=>c.table===t&&c.before&&!c.after).length-changes.filter(c=>c.table===t&&!c.before&&c.after).length;if(after[t]!==expected)fail('Không hoàn tác được: thao tác này có dữ liệu liên quan đã đổi sau đó. Dữ liệu chưa thay đổi.',409);}
  for(const c of changes)if(!sameRow(current(c),c.before))fail('Không hoàn tác được trọn vẹn. Dữ liệu chưa thay đổi.',409);
  db.prepare('UPDATE audit_events SET details=? WHERE id=?').run(JSON.stringify({...details,undone_at:new Date().toISOString()}),id);
  auditLog(db,`Hoàn tác «${event.action}» lúc ${event.created_at}: ${changes.length} thay đổi`);
  return {ok:true,action:event.action,changes:changes.length};
}
