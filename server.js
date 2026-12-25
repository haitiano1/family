import http from 'node:http';
import { createHash } from 'node:crypto';
import { initDatabase } from './database.js';
import { readFileSync, createReadStream } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { initOtherProducts } from './other-products.js';
import { initProductImport } from './product-import.js';
import { validators } from './validation.js';
import { initArchive } from './archive.js';
import { initRenewals } from './renewal.js';
import { initHistoryEdits } from './history-edits.js';
import { renewalStatistics } from './statistics.js';
import { recordNewPurchase, compensateFamily } from './purchases.js';
import { initImporter } from './importer.js';
import { today, expiry, isPendingPayment, sortCustomers, sortFamilies, purchaseExpiry } from './domain.js';
import { beginAudit,finishAudit,cancelAudit,auditLog,auditAction,journal,journalEntry,withAudit,undoAudit } from './audit.js';
import { initIssues } from './issues.js';
import { initTransfers } from './transfer.js';
import { initVault } from './vault.js';
import { hosting } from './hosting.js';
import { customerBackup, restoreCustomers } from './backup.js';
import { isSealedBackup, openBackup } from './backup-crypto.js';
import { initLookup } from './lookup.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const access = hosting();
const dir = process.env.DATA_DIR || path.join(root, 'data');
const db = initDatabase(dir);
const all = (sql, ...args) => db.prepare(sql).all(...args);
const one = (sql, ...args) => db.prepare(sql).get(...args);
const run = (sql, ...args) => db.prepare(sql).run(...args);
const now = () => new Date().toISOString();
const log = message => auditLog(db,message);
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const actor = { username:'Cục bộ' };
const { email,text,label,service,calendarDate,memberData } = validators(fail);
const saveOtherProduct=initOtherProducts(db,{fail,text,email,calendarDate,log});
const productImport=initProductImport(db,{fail,text,email,calendarDate,log,saveOtherProduct});
const issues=initIssues(db,{fail,text,email,log,familyStatus:(familyId,event)=>lookup.issueStatus(familyId,event),ownerReplaced:(familyId,options)=>lookup.ownerReplaced(familyId,options)});
const transferMember=initTransfers(db,{fail,email,log});
const vaultRoute=initVault(db,{fail,email,text,calendarDate,service,commonPassword:process.env.ACCESS_PASSWORD||'',secure:access.enabled,switchFamily:(...args)=>lookup.switchFamily(...args)});
const archive = initArchive(db, { fail,log,today });
const lookup=initLookup(db,{fail,email,text,calendarDate,log,mediaDir:path.join(dir,'media'),replaceManager:(...args)=>issues.replaceManager(...args),requireNoOpenIssue:(...args)=>issues.requireNoOpenIssue(...args),backupData:()=>customerBackup(db)});
await withAudit(db,'Tự động lưu trữ',()=>archive.sweep(),'Hệ thống');
let requestQueue=Promise.resolve();
const housekeeper = setInterval(() => { requestQueue=requestQueue.then(()=>withAudit(db,'Tự động lưu trữ',()=>archive.sweep(),'Hệ thống')).catch(()=>console.error('Archive sweep failed. Retry on the next interval.')); },60000); housekeeper.unref();
const renewMember = initRenewals(db, { fail, text, calendarDate, log });
const historyEdits = initHistoryEdits(db, { fail, text, calendarDate, log });
const importCustomers = initImporter(db, { fail, email, text, memberData, log });
async function body(req, limit = 16384) {
  if(Object.hasOwn(req,'famBody'))return req.famBody;
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) fail('Yêu cầu cần Content-Type application/json.', 415);
  let length = 0; const chunks = [];
  for await (const chunk of req) { length += chunk.length; if (length > limit) fail('Dữ liệu quá lớn.', 413); chunks.push(chunk); }
  try { const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) fail('Dữ liệu cần là một đối tượng.'); return parsed; }
  catch { fail('JSON không hợp lệ.'); }
}
const lookupToken=req=>(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('fam_lookup='))?.slice(11)||'';
const lookupCookie=(res,token,age)=>res.setHeader('Set-Cookie',`fam_lookup=${token}; HttpOnly; SameSite=Strict; Path=/api/lookup; Max-Age=${age}${access.enabled?'; Secure':''}`);
// Public customer lookup: no access password; a verified Gmail + code opens a one-hour session cookie.
const sendJson=send;
async function lookupRequest(req,res,url){
  const route=url.pathname;
  // Seller page (kiem-tra.html): answers carry no shop settings (name, contacts, short link).
  const seller=req.headers['x-fam-page']==='seller',send=(r,code,value)=>sendJson(r,code,seller&&value&&typeof value==='object'&&'shop' in value?{...value,shop:{}}:value);
  if(req.method==='GET'&&route==='/api/lookup/info')return send(res,200,{shop:lookup.settings()});
  if((req.method==='GET'||req.method==='HEAD')&&/^\/api\/lookup\/media\/[a-f0-9]{32}$/.test(route)){ // Video hướng dẫn of a notice, with byte ranges.
    const file=lookup.mediaFile(route.split('/')[4]);if(!file)return send(res,404,{error:'Không tìm thấy video.'});
    const m=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range||'');let start=0,end=file.size-1,status=200;const head={'Content-Type':file.mime,'Accept-Ranges':'bytes','Cache-Control':'no-store'};
    if(m&&(m[1]||m[2])){if(m[1]==='')start=Math.max(0,file.size-Number(m[2]));else{start=Number(m[1]);if(m[2])end=Math.min(end,Number(m[2]));}
      if(start>end){res.writeHead(416,{'Content-Range':`bytes */${file.size}`});return res.end();}
      status=206;head['Content-Range']=`bytes ${start}-${end}/${file.size}`;}
    res.writeHead(status,{...head,'Content-Length':end-start+1});if(req.method==='HEAD')return res.end();
    return createReadStream(file.path,{start,end}).pipe(res);
  }
  const guide={'/api/lookup/guide-video':'huong-dan-roi-nhom.mp4','/api/lookup/guide-video/join':'huong-dan-vao-nhom.mp4','/api/lookup/guide-video/travel':'huong-dan-di-du-lich.mp4','/api/lookup/guide-video/join-seller':'huong-dan-vao-nhom-nguoi-ban.mp4'}[route];
  if((req.method==='GET'||req.method==='HEAD')&&guide){ // Guide videos (rời nhóm, vào nhóm, đi du lịch), with byte ranges for phones.
    const video=readFileSync(path.join(root,'public',guide)),size=video.length,m=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range||'');
    let start=0,end=size-1,status=200;const head={'Content-Type':'video/mp4','Accept-Ranges':'bytes','Cache-Control':'no-store'};
    if(m&&(m[1]||m[2])){if(m[1]==='')start=Math.max(0,size-Number(m[2]));else{start=Number(m[1]);if(m[2])end=Math.min(end,Number(m[2]));}
      if(start>end){res.writeHead(416,{'Content-Range':`bytes */${size}`});return res.end();}
      status=206;head['Content-Range']=`bytes ${start}-${end}/${size}`;}
    res.writeHead(status,{...head,'Content-Length':end-start+1});return res.end(req.method==='HEAD'?undefined:video.subarray(start,end+1));
  }
  if(req.method==='POST'&&route==='/api/lookup/verify'){const result=lookup.verify(await body(req),req.socket.remoteAddress);lookupCookie(res,result.token,3600);return send(res,200,result.result);}
  if(req.method==='POST'&&route==='/api/lookup/logout'){lookup.logout(lookupToken(req));lookupCookie(res,'',0);return send(res,200,{ok:true});}
  const address=lookup.sessionEmail(lookupToken(req));
  if(req.method==='GET'&&route==='/api/lookup/me')return send(res,200,address?lookup.result(address):{signed_in:false});
  if(!address)fail('Phiên tra cứu đã hết. Nhập lại Gmail và mã tra cứu.',401);
  if(req.method==='POST'&&route==='/api/lookup/open')return send(res,200,lookup.customerOpen(address,await body(req)));
  if(req.method==='POST'&&route==='/api/lookup/joined')return send(res,200,lookup.customerJoined(address,await body(req)));
  if(req.method==='POST'&&route==='/api/lookup/report')return send(res,200,lookup.customerReport(address,await body(req)));
  if(req.method==='POST'&&route==='/api/lookup/problem')return send(res,200,lookup.customerProblem(address,await body(req),(process.env.PUBLIC_ORIGIN||process.env.RENDER_EXTERNAL_URL||(req.headers.host?'http://'+req.headers.host:'')).replace(/\/$/,'')));
  fail('Không tìm thấy.',404);
}
// Đồng bộ nhẹ (0.76.0): the page asks for the state every 10 seconds with the tag of what it has; nothing changed, the
// answer is an empty 304 (no download, no redraw).
function sendState(req,res,value){const text=JSON.stringify(value),tag='"'+createHash('sha1').update(text).digest('base64url')+'"';
  const core=v=>String(v||'').trim().replace(/^W\//,'').replace(/^"|"$/g,'').replace(/-(gzip|br|deflate)$/,'');
  if(core(req.headers['if-none-match'])===core(tag)){res.writeHead(304,{ETag:tag,'Cache-Control':'no-store'});return res.end();}
  res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',ETag:tag});res.end(text);}
function send(res, status, value) { if(res.famCapture){res.famPending={status,value};return;}  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(value)); }
async function handle(req, res) {
  try {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    const host = req.headers.host;
    const url = new URL(req.url, `http://${host}`);
    if (!access.allowedHost(host)) fail('Địa chỉ truy cập không hợp lệ.', 403);
    if (req.method==='GET' && url.pathname==='/healthz') return send(res,200,{ok:true});
    const writing = !['GET', 'HEAD'].includes(req.method);
    if (writing && req.headers.origin && !access.allowedOrigin(req.headers.origin,host)) fail('Nguồn yêu cầu không hợp lệ.', 403);
    if (writing && url.pathname.startsWith('/api/') && req.headers['x-fam-request'] !== '1') fail('Yêu cầu thay đổi không hợp lệ.',403);
    if (url.pathname.startsWith('/api/lookup/')) return await lookupRequest(req,res,url);
    // 0.46.0: the Inter fonts of style.css (public/fonts), also for the sign-in page, so before the access check.
    const font = ['GET','HEAD'].includes(req.method) && /^\/api\/font\/(inter-400|inter-600|inter-display-500)\.woff$/.exec(url.pathname);
    if (font) { res.writeHead(200,{'Content-Type':'font/woff','Cache-Control':'public, max-age=604800'}); return res.end(req.method==='HEAD'?undefined:readFileSync(path.join(root,'public','fonts',font[1]+'.woff'))); }
    if (access.enabled && req.method==='POST' && url.pathname==='/api/access') {
      const result=access.login((await body(req)).password);
      if (result.error) return send(res,result.status,{error:result.error});
      res.setHeader('Set-Cookie',result.cookie);return send(res,200,{ok:true});
    }
    // Short customer link: /?K7P2QX opens the lookup page with the code filled in (no access password).
    if (req.method==='GET' && url.pathname==='/' && /^\?[A-Za-z0-9]{6}$/.test(url.search)) {
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'self'; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"});
      return res.end(readFileSync(path.join(root,'public','tra-cuu.html')));
    }
    if (access.enabled && !access.authorized(req)) {
      if (url.pathname.startsWith('/api/')) fail('Nhập mật khẩu truy cập để mở dữ liệu.',401);
      if (url.pathname==='/') {res.writeHead(302,{Location:'/access','Cache-Control':'no-store'});return res.end();}
    }
    if (access.enabled && req.method==='POST' && url.pathname==='/api/access/close') {
      res.setHeader('Set-Cookie','fam_access=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0');return send(res,200,{ok:true});
    }
    if(req.method==='POST'&&url.pathname==='/api/invites/delete')return send(res,200,lookup.deleteInvites(null,await body(req)));
    if(req.method==='POST'&&/^\/api\/families\/\d+\/invites\/delete$/.test(url.pathname))return send(res,200,lookup.deleteInvites(Number(url.pathname.split('/')[3]),await body(req)));
    if(req.method==='PATCH'&&/^\/api\/families\/\d+\/notice$/.test(url.pathname))return send(res,200,lookup.saveNotice(Number(url.pathname.split('/')[3]),await body(req)));
    if(req.method==='PATCH'&&/^\/api\/families\/\d+\/status$/.test(url.pathname))return send(res,200,lookup.saveStatus(Number(url.pathname.split('/')[3]),await body(req)));
    if(req.method==='PATCH'&&/^\/api\/invites\/\d+\/holder$/.test(url.pathname))return send(res,200,lookup.setHolder(Number(url.pathname.split('/')[3]),await body(req)));
    if(req.method==='POST'&&/^\/api\/families\/\d+\/assign-links$/.test(url.pathname))return send(res,200,lookup.assignFamilyLinks(Number(url.pathname.split('/')[3])));
    if(req.method==='PATCH'&&/^\/api\/invites\/\d+\/recipients$/.test(url.pathname))return send(res,200,lookup.saveRecipients(Number(url.pathname.split('/')[3]),await body(req)));
    if(req.method==='PATCH'&&/^\/api\/invites\/\d+\/sent$/.test(url.pathname))return send(res,200,lookup.markInviteSent(Number(url.pathname.split('/')[3]),await body(req)));
    if(req.method==='POST'&&/^\/api\/families\/\d+\/hand-over$/.test(url.pathname))return send(res,200,lookup.handOver(Number(url.pathname.split('/')[3]),await body(req)));
    if(req.method==='DELETE'&&/^\/api\/families\/\d+\/invite-mails$/.test(url.pathname))return send(res,200,lookup.deleteInviteMails(Number(url.pathname.split('/')[3]),await body(req)));
    if(req.method==='POST'&&/^\/api\/families\/\d+\/invite-mails$/.test(url.pathname))return send(res,201,lookup.generateInviteMails(Number(url.pathname.split('/')[3]),await body(req)));
    if(req.method==='POST'&&url.pathname==='/api/gen-mails')return send(res,201,lookup.generateGenMails(await body(req)));
    if(['PATCH','DELETE'].includes(req.method)&&/^\/api\/gen-mails\/\d+$/.test(url.pathname)){const id=Number(url.pathname.split('/')[3]);return send(res,200,req.method==='PATCH'?lookup.saveGenMailNote(id,await body(req)):lookup.deleteGenMail(id));}
    if(req.method==='POST'&&/^\/api\/families\/\d+\/invites$/.test(url.pathname))return send(res,201,lookup.saveInvite(Number(url.pathname.split('/')[3]),null,await body(req)));
    if(['PATCH','DELETE'].includes(req.method)&&/^\/api\/invites\/\d+$/.test(url.pathname)){const id=Number(url.pathname.split('/')[3]);return send(res,200,req.method==='PATCH'?lookup.saveInvite(null,id,await body(req)):lookup.deleteInvite(id,await body(req)));}
    if(req.method==='POST'&&url.pathname==='/api/moves')return send(res,200,lookup.bulkMove(await body(req)));
    if(req.method==='PATCH'&&/^\/api\/moves\/\d+$/.test(url.pathname))return send(res,200,lookup.updateMove(Number(url.pathname.split('/')[3]),await body(req)));
    if(req.method==='POST'&&url.pathname==='/api/media')return send(res,201,lookup.mediaStart(await body(req)));
    if(req.method==='POST'&&/^\/api\/media\/[a-f0-9]{32}\/chunk$/.test(url.pathname))return send(res,200,lookup.mediaChunk(url.pathname.split('/')[3],await body(req)));
    if(req.method==='POST'&&/^\/api\/media\/[a-f0-9]{32}\/finish$/.test(url.pathname))return send(res,200,lookup.mediaFinish(url.pathname.split('/')[3]));
    if(req.method==='PATCH'&&url.pathname==='/api/message-templates')return send(res,200,lookup.saveMessageTemplates(await body(req)));
    if(req.method==='PATCH'&&url.pathname==='/api/amount-presets')return send(res,200,lookup.saveAmountPresets(await body(req)));
    if(req.method==='PATCH'&&url.pathname==='/api/lookup-settings')return send(res,200,lookup.saveSettings(await body(req)));
    if(req.method==='POST'&&url.pathname==='/api/lookup-codes')return send(res,200,lookup.rotateCode(await body(req)));
    if(req.method==='PATCH'&&/^\/api\/customer-reports\/\d+$/.test(url.pathname))return send(res,200,lookup.handleReport(Number(url.pathname.split('/')[3]),await body(req)));
    if(req.method==='POST'&&url.pathname==='/api/telegram')return send(res,200,await lookup.connectTelegram(await body(req)));
    if(req.method==='POST'&&url.pathname==='/api/telegram/test')return send(res,200,await lookup.testTelegram());
    if(req.method==='POST'&&url.pathname==='/api/backup-auto')return send(res,200,lookup.saveBackupAuto(await body(req)));
    if(req.method==='POST'&&url.pathname==='/api/backup-auto/send')return send(res,200,await lookup.sendBackup(true));
    if(req.method==='DELETE'&&url.pathname==='/api/telegram')return send(res,200,lookup.disconnectTelegram());
    if(req.method==='POST'&&url.pathname==='/api/todos')return send(res,201,lookup.saveTodo(null,await body(req)));
    // Family cần xử lý: Hold, Bỏ hold, Gia hạn, Đổi Family.
    if(req.method==='POST'&&url.pathname==='/api/family-followups')return send(res,201,lookup.holdFamily(await body(req)));
    if(req.method==='PATCH'&&url.pathname==='/api/family-followups/order')return send(res,200,lookup.orderFollowups(await body(req)));
    if(req.method==='DELETE'&&/^\/api\/family-followups\/\d+$/.test(url.pathname))return send(res,200,lookup.unholdFamily(Number(url.pathname.split('/')[3])));
    if(req.method==='DELETE'&&/^\/api\/family-followups\/\d+\/handled$/.test(url.pathname))return send(res,200,lookup.hideHandled(Number(url.pathname.split('/')[3])));
    if(req.method==='POST'&&/^\/api\/families\/\d+\/renew$/.test(url.pathname))return send(res,200,lookup.renewFamily(Number(url.pathname.split('/')[3]),await body(req)));
    if(req.method==='POST'&&/^\/api\/families\/\d+\/switch$/.test(url.pathname))return send(res,200,lookup.switchFamily(Number(url.pathname.split('/')[3]),await body(req)));
    if(['PATCH','DELETE'].includes(req.method)&&/^\/api\/todos\/\d+$/.test(url.pathname)){const id=Number(url.pathname.split('/')[3]);return send(res,200,req.method==='PATCH'?lookup.saveTodo(id,await body(req)):lookup.deleteTodo(id));}
    if(url.pathname.startsWith('/api/vault/'))return send(res,200,await vaultRoute(req,res,url.pathname,['GET','HEAD'].includes(req.method)?{}:await body(req)));
    if(req.method==='GET'&&url.pathname==='/api/statistics')return send(res,200,renewalStatistics(db,Object.fromEntries(url.searchParams)));
    if(req.method==='GET'&&url.pathname==='/api/journal')return send(res,200,journal(db,url.searchParams));
    if(req.method==='POST'&&/^\/api\/journal\/audit\/\d+\/undo$/.test(url.pathname))return send(res,200,undoAudit(db,Number(url.pathname.split('/')[4])));
    if(req.method==='GET'&&/^\/api\/journal\/(audit|log)\/\d+$/.test(url.pathname)){const [,,,kind,id]=url.pathname.split('/');const entry=journalEntry(db,kind,Number(id));if(!entry)fail('Không tìm thấy nhật ký.',404);return send(res,200,entry);}
    if(req.method==='POST'&&url.pathname==='/api/issues/order')return send(res,200,issues.reorder(await body(req,262144)));
    if(req.method==='POST'&&url.pathname==='/api/other-products/import/preview')return send(res,200,productImport.preview(await body(req,2000000)));
    if(req.method==='POST'&&url.pathname==='/api/other-products/import/confirm')return send(res,200,productImport.confirm(await body(req,2000000)));
    if(['POST','PATCH'].includes(req.method)&&/^\/api\/issues(?:\/\d+)?$/.test(url.pathname)){const id=req.method==='PATCH'?Number(url.pathname.split('/').pop()):null;if((req.method==='POST'&&url.pathname!=='/api/issues')||(req.method==='PATCH'&&!id))fail('Không tìm thấy.',404);return send(res,id?200:201,issues.save(id,await body(req)));}
    if(req.method==='DELETE'&&/^\/api\/issues\/\d+$/.test(url.pathname))return send(res,200,issues.remove(Number(url.pathname.split('/').pop()),await body(req)));
    if (req.method==='GET' && url.pathname==='/api/backup') {
      res.setHeader('Content-Disposition',`attachment; filename="family-backup-${today()}.json"`);
      return send(res,200,customerBackup(db));
    }
    if (req.method==='POST' && url.pathname==='/api/restore') {let data=await body(req,32000000);if(isSealedBackup(data))data=openBackup(data,data.password,fail);return send(res,200,restoreCustomers(db,data,fail));}
    if (['POST','PATCH'].includes(req.method) && /^\/api\/other-products(?:\/\d+)?$/.test(url.pathname)) {
      const id=req.method === 'PATCH' ? Number(url.pathname.split('/').pop()) : null;
      if (req.method === 'POST' && url.pathname !== '/api/other-products') fail('Không tìm thấy.',404);
      return send(res,id ? 200 : 201,saveOtherProduct(id,await body(req),actor));
    }
    if (req.method === 'DELETE' && /^\/api\/other-products\/\d+$/.test(url.pathname)) {
      return send(res,200,archive.removeProduct(Number(url.pathname.split('/').pop()),actor));
    }
    if (req.method === 'POST' && ['/api/import/preview','/api/import/commit'].includes(url.pathname)) {
      const data = await body(req, 2000000);
      return send(res, 200, importCustomers(data, actor, url.pathname.endsWith('/commit')));
    }
    if(req.method==='DELETE'&&/^\/api\/archived-families\/\d+$/.test(url.pathname))return send(res,200,archive.deleteFamily(Number(url.pathname.split('/')[3]),await body(req),actor));
    if(req.method==='POST'&&/^\/api\/archived-families\/\d+\/restore$/.test(url.pathname))return send(res,200,archive.restoreFamily(Number(url.pathname.split('/')[3]),actor));
    if(req.method==='DELETE'&&/^\/api\/archives\/\d+$/.test(url.pathname))return send(res,200,archive.remove(Number(url.pathname.split('/')[3]),await body(req),actor));
    if (req.method === 'POST' && /^\/api\/archives\/\d+\/restore$/.test(url.pathname)) {
      const data = await body(req); return send(res,200,archive.restore(Number(url.pathname.split('/')[3]),data.family_id,actor,false,{joined_at:typeof data.joined_at==='string'?data.joined_at:'',expires_at:typeof data.expires_at==='string'?data.expires_at:''}));
    }
    if (req.method === 'GET' && /^\/api\/archives\/\d+\/history$/.test(url.pathname)) return send(res,200,{ history:all("SELECT * FROM renewal_history WHERE archive_id=? AND deleted_at='' ORDER BY id DESC",Number(url.pathname.split('/')[3])) });
    // Thống kê: sửa/xóa một lượt gia hạn hoặc mua mới (xóa = không tính doanh thu, hồ sơ khách giữ nguyên).
    if (['PATCH','DELETE'].includes(req.method) && /^\/api\/renewal-history\/\d+$/.test(url.pathname)) { const id = Number(url.pathname.split('/').pop()); return send(res,200,req.method==='PATCH'?historyEdits.editRenewal(id,await body(req)):historyEdits.deleteRenewal(id)); }
    if (['PATCH','DELETE'].includes(req.method) && /^\/api\/new-purchases\/\d+$/.test(url.pathname)) { const id = Number(url.pathname.split('/').pop()); return send(res,200,req.method==='PATCH'?historyEdits.editPurchase(id,await body(req)):historyEdits.deletePurchase(id)); }
    if (req.method === 'POST' && /^\/api\/members\/\d+\/payment$/.test(url.pathname)) return send(res,200,historyEdits.recordPayment(Number(url.pathname.split('/')[3]),await body(req)));
    if(req.method==='POST'&&url.pathname==='/api/members/transfer'){const result=transferMember.many(await body(req));lookup.autoAssign(result.family_id);return send(res,200,result);}
    if(req.method==='POST'&&/^\/api\/members\/\d+\/transfer$/.test(url.pathname)){const id=Number(url.pathname.split('/')[3]),result=transferMember(id,await body(req)),moved=db.prepare('SELECT family_id FROM members WHERE id=?').get(id);if(moved)lookup.autoAssign(moved.family_id);return send(res,200,result);}
    if (req.method === 'GET' && /^\/api\/members\/\d+\/renewal-history$/.test(url.pathname)) {
      const id = Number(url.pathname.split('/')[3]);
      if (!one('SELECT id FROM members WHERE id=?', id)) fail('Không tìm thấy khách.', 404);
      return send(res, 200, { history: all("SELECT * FROM renewal_history WHERE member_id=? AND deleted_at='' ORDER BY id DESC", id) });
    }
    if (['PATCH','POST'].includes(req.method) && /^\/api\/members\/\d+\/renewal(?:\/apply)?$/.test(url.pathname)) {
      const apply = url.pathname.endsWith('/apply');
      if (req.method !== (apply ? 'POST' : 'PATCH')) fail('Không tìm thấy.', 404);
      return send(res, 200, renewMember(Number(url.pathname.split('/')[3]), await body(req), actor, apply));
    }
    if (req.method === 'GET' && url.pathname === '/api/state') {
      archive.sweep();
      const members = sortCustomers(all('SELECT m.*,f.name AS family_name,f.service,a.email AS manager_email FROM members m JOIN families f ON f.id=m.family_id JOIN accounts a ON a.id=f.manager_id').map(m => ({ ...m, ...expiry(m.expires_at) })));
      const other_products=all('SELECT * FROM other_purchases ORDER BY id DESC').map(p=>({...p,...expiry(p.expires_at)}));
      const archives=archive.list();
      return send(res, 200, {
        hosted:access.enabled,issues:issues.list(),...lookup.adminState(),
        other_products,other_reminders:{due_soon:other_products.filter(p=>p.expiry_status==='due_soon').length,expired:other_products.filter(p=>p.expiry_status==='expired').length},
        accounts: all("SELECT a.*, f.id AS family_id, f.name AS family_name, f.service FROM accounts a LEFT JOIN families f ON f.manager_id=a.id AND f.archived_at='' ORDER BY a.id DESC"),
        families: sortFamilies(all("SELECT f.*, a.email AS manager_email, COALESCE((SELECT n.note FROM vault_items v JOIN vault_notes n ON n.item_id=v.id WHERE v.family_id=f.id),'') AS kho_note FROM families f JOIN accounts a ON a.id=f.manager_id WHERE f.archived_at=''"),members), archived_families:archive.familyList(),
        members, archives, archive_mode:archive.mode,
        logs: all('SELECT id,message,created_at FROM logs UNION ALL SELECT id,message,created_at FROM audit_events ORDER BY created_at DESC,id DESC LIMIT 100'), today: today(),
        reminders: { expired: members.filter(m => m.expiry_status === 'expired').length, due_soon: members.filter(m => m.expiry_status === 'due_soon').length, confirmed_pending:members.filter(isPendingPayment).length, unpaid: members.filter(m => ['unpaid','partial'].includes(m.payment_status)).length, renewal_waiting: members.filter(m => ['awaiting_payment','partial'].includes(m.renewal_status)).length, renewal_paid_pending: members.filter(m => m.renewal_status === 'paid').length }
      });
    }
    if (['POST', 'PATCH'].includes(req.method) && /^\/api\/accounts(?:\/\d+)?$/.test(url.pathname)) {
      const data = await body(req); const address = email(data.email), note = text(data.note);
      if (req.method === 'POST' && url.pathname === '/api/accounts') {
        const result = run('INSERT INTO accounts(email,note,created_at) VALUES (?,?,?)', address, note, now());
        log(`${actor.username}: thêm tài khoản ${address}`); return send(res, 201, { id: Number(result.lastInsertRowid) });
      }
      if (req.method === 'PATCH') {
        const id = Number(url.pathname.split('/').pop()); if (!one('SELECT id FROM accounts WHERE id=?', id)) fail('Không tìm thấy tài khoản.', 404);
        if (one('SELECT m.id FROM members m JOIN families f ON f.id=m.family_id WHERE f.manager_id=? AND m.email=?', id, address)) fail('Email trùng thành viên của Family.');
        run('UPDATE accounts SET email=?,note=? WHERE id=?', address, note, id); log(`${actor.username}: sửa tài khoản #${id}`); return send(res, 200, { ok: true });
      }
    }
    if (['POST', 'PATCH'].includes(req.method) && /^\/api\/families(?:\/\d+)?$/.test(url.pathname)) {
      const data = await body(req); const name = label(data.name), product = service(data.service || 'youtube'), note = text(data.note);
      if (req.method === 'POST' && url.pathname === '/api/families') {
        const managerEmail = data.manager_email ? email(data.manager_email) : null;
        db.exec('SAVEPOINT family_save');
        try {
          let manager = managerEmail ? one('SELECT * FROM accounts WHERE email=?',managerEmail) : one('SELECT * FROM accounts WHERE id=?',Number(data.manager_id));
          if (!manager && managerEmail) { const result=run('INSERT INTO accounts(email,note,created_at) VALUES (?,?,?)',managerEmail,'',now()); manager={id:Number(result.lastInsertRowid)}; }
          if (!manager) fail('Nhập email quản lý Family hợp lệ.');
          const result = run('INSERT INTO families(name,manager_id,service,note,created_at,trial_date) VALUES (?,?,?,?,?,?)',name,manager.id,product,note,now(),calendarDate(data.trial_date));
          log(`${actor.username}: tạo Family ${name}`); db.exec('RELEASE family_save'); return send(res,201,{id:Number(result.lastInsertRowid)});
        } catch(error) {db.exec('ROLLBACK TO family_save; RELEASE family_save');throw error;}
      }
      if (req.method === 'PATCH') {
        const id=Number(url.pathname.split('/').pop()); const old=one('SELECT * FROM families WHERE id=?',id);if (!old || old.archived_at) fail('Không tìm thấy Family đang hoạt động.',404);
        const managerEmail=data.manager_email ? email(data.manager_email) : null;
        db.exec('SAVEPOINT family_save');
        try {
          let manager=managerEmail ? one('SELECT * FROM accounts WHERE email=?',managerEmail) : one('SELECT * FROM accounts WHERE id=?',Number(data.manager_id));
          if (!manager && managerEmail) {const result=run('INSERT INTO accounts(email,note,created_at) VALUES (?,?,?)',managerEmail,'',now());manager={id:Number(result.lastInsertRowid),email:managerEmail};}
          if (!manager) fail('Nhập email quản lý Family hợp lệ.');
          if (one('SELECT id FROM members WHERE family_id=? AND email=?',id,manager.email)) fail('Email quản lý trùng một khách trong nhóm.');
          run('UPDATE families SET name=?,manager_id=?,service=?,note=?,trial_date=? WHERE id=?',name,manager.id,product,note,calendarDate(data.trial_date??old.trial_date),id);
          const oldMail=one('SELECT email FROM accounts WHERE id=?',old.manager_id)?.email;if(oldMail&&oldMail!==manager.email)run('UPDATE vault_items SET family_id=NULL,revision=revision+1,updated_at=? WHERE family_id=?',now(),id);if(oldMail&&oldMail!==manager.email)log(`${actor.username}: đổi mail Family #${id} từ ${oldMail} sang ${manager.email}`);log(`${actor.username}: sửa Family #${id}`);
          // Bù ngày cho khách (0.64.0): 0–365 days added to every customer's cycle in this Family.
          const extra=data.bonus_days===undefined||data.bonus_days===null||data.bonus_days===''?0:Number(data.bonus_days);if(!Number.isInteger(extra)||extra<0||extra>365)fail('Số ngày bù phải từ 0 đến 365.');
          const picked=data.bonus_member_ids===undefined||data.bonus_member_ids===null?null:String(data.bonus_member_ids).split(',').filter(Boolean).map(Number);if(picked&&!picked.every(Number.isInteger))fail('Danh sách khách được bù không hợp lệ.');
          if(extra&&picked&&!picked.length)fail('Chọn ít nhất một khách để bù ngày.');
          const bonus=extra?compensateFamily(db,id,extra,picked):[];for(const m of bonus)log(`${actor.username}: bù ${extra} ngày cho khách ${m.email} (${name}), hạn ${m.old_expires_at} → ${m.expires_at}`);
          db.exec('RELEASE family_save');return send(res,200,{ok:true,bonus_days:extra,compensated:bonus.length});
        } catch(error) {db.exec('ROLLBACK TO family_save; RELEASE family_save');throw error;}
      }
    }
    if (['POST', 'PATCH'].includes(req.method) && /^\/api\/members(?:\/\d+)?$/.test(url.pathname)) {
      const data = await body(req); const values = memberData(data);if(req.method==='POST'&&!values[4]&&values[3]&&values[8])values[4]=purchaseExpiry(values[3],values[8]); const id = Number(url.pathname.split('/').pop());
      const prior = req.method === 'PATCH' ? one('SELECT * FROM members WHERE id=?', id) : null;
      if (req.method === 'PATCH' && !prior) fail('Không tìm thấy khách.', 404);
      const family = one('SELECT f.*,a.email FROM families f JOIN accounts a ON a.id=f.manager_id WHERE f.id=?', prior?.family_id || Number(data.family_id));
      if (!family || family.archived_at) fail('Không tìm thấy Family đang hoạt động.'); if (values[0] === family.email) fail('Tài khoản quản lý đã thuộc hồ sơ này.');
      if (req.method === 'POST' && url.pathname === '/api/members') {
        if (values[9] !== 'invited' && one("SELECT COUNT(*) AS n FROM members WHERE family_id=? AND membership_status!='invited'", family.id).n >= 5) fail('Hồ sơ đã đủ 6 người gồm tài khoản quản lý.');
        const result = run('INSERT INTO members(family_id,email,customer_name,contact,joined_at,expires_at,payment_status,amount,note,plan_months,membership_status) VALUES (?,?,?,?,?,?,?,?,?,?,?)', family.id, ...values);
        recordNewPurchase(db,Number(result.lastInsertRowid));
        log(`${actor.username}: ghi nhận khách ${values[0]} trong ${family.name}`);
        // A ready link of Gen mail made for this new Family goes to the customer at once.
        const assigned=lookup.autoAssign(family.id).filter(a=>a.email===values[0]);
        return send(res, 201, { id: Number(result.lastInsertRowid), assigned });
      }
      if (req.method === 'PATCH') {
        if (values[9] !== 'invited' && prior.membership_status === 'invited' && one("SELECT COUNT(*) AS n FROM members WHERE family_id=? AND id!=? AND membership_status!='invited'", family.id,id).n >= 5) fail('Family đã đủ 5 thành viên ghi nhận.');
        run('UPDATE members SET email=?,customer_name=?,contact=?,joined_at=?,expires_at=?,payment_status=?,amount=?,note=?,plan_months=?,membership_status=?,renewal_revision=renewal_revision+1 WHERE id=?', ...values, id);
        recordNewPurchase(db,id);
        log(`${actor.username}: cập nhật khách #${id}, hạn ${values[4] || 'chưa đặt'}, thanh toán ${values[5]}`);
        // Bảo lưu hạn (0.70.0): ticked in Sửa khách → the customer moves to Khách lưu trữ with the days left.
        if(data.frozen_at)return send(res,200,archive.freezeMember(id,String(data.frozen_at)));
        return send(res, 200, { ok: true });
      }
    }
    if (req.method === 'DELETE' && /^\/api\/(accounts|families|members)\/\d+$/.test(url.pathname)) {
      const [, , table, rawId] = url.pathname.split('/'); const id = Number(rawId);
      const row = one(`SELECT * FROM ${table} WHERE id=?`, id); if (!row) fail('Không tìm thấy hồ sơ.', 404);
      if (table === 'accounts' && one('SELECT id FROM families WHERE manager_id=?', id)) fail('Hãy xóa hồ sơ Family liên quan trước.');
      if(table==='members')return send(res,200,archive.removeMember(id));
      if(table==='families')return send(res,200,archive.removeFamily(id));
      run(`DELETE FROM ${table} WHERE id=?`, id); log(`${actor.username}: xóa hồ sơ nội bộ ${table} #${id}`); return send(res, 200, { ok: true });
    }
    if (req.method === 'GET') {
      const assets = { '/': ['index.html','text/html'], '/access':['access.html','text/html'], '/access.js':['access.js','text/javascript'], '/app.js': ['app.js','text/javascript'], '/product-import.js':['product-import.js','text/javascript'], '/trial.js':['trial.js','text/javascript'], '/trial-store.js':['trial-store.js','text/javascript'], '/sync-status.css':['sync-status.css','text/css'], '/sheets.js':['sheets.js','text/javascript'], '/updater.js':['updater.js','text/javascript'], '/statistics.js':['statistics.js','text/javascript'], '/vault.js': ['vault.js','text/javascript'], '/vault-columns.js':['vault-columns.js','text/javascript'], '/followups.js':['followups.js','text/javascript'], '/moves.js':['moves.js','text/javascript'],'/todos.js':['todos.js','text/javascript'], '/tra-cuu':['tra-cuu.html','text/html'],'/kiem-tra':['kiem-tra.html','text/html'],'/kiem-tra.html':['kiem-tra.html','text/html'], '/tra-cuu.html':['tra-cuu.html','text/html'], '/tra-cuu.js':['tra-cuu.js','text/javascript'], '/tra-cuu.css':['tra-cuu.css','text/css'],'/huong-dan-roi-nhom.png':['huong-dan-roi-nhom.png','image/png'],'/huong-dan-khong-co-nhom.png':['huong-dan-khong-co-nhom.png','image/png'], '/vault-sheet.js':['vault-sheet.js','text/javascript'], '/vault-families.js':['../vault-families.js','text/javascript'], '/style.css': ['style.css','text/css'], '/csv.js': ['csv.js','text/javascript'], '/contacts.js':['contacts.js','text/javascript'], '/domain.js': ['../domain.js','text/javascript'], '/manifest.webmanifest':['manifest.webmanifest','application/manifest+json'], '/icon-180.png':['icon-180.png','image/png'], '/icon-192.png':['icon-192.png','image/png'], '/icon-512.png':['icon-512.png','image/png'] };
      const asset = assets[url.pathname]; if (!asset) return send(res, 404, { error: 'Không tìm thấy.' });
      res.writeHead(200, { 'Content-Type': asset[1] + '; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'self'; style-src 'self'; script-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'" });
      return res.end(readFileSync(path.join(root, 'public', asset[0])));
    }
    send(res, 404, { error: 'Không tìm thấy.' });
  } catch (error) {
    const constraint = /UNIQUE constraint/.test(error.message);
    send(res, constraint ? 409 : error.status || 500, { error: constraint ? 'Hồ sơ đã tồn tại; một email quản lý chỉ thuộc một Family.' : error.status ? error.message : 'Lỗi hệ thống.' });
  }
}
const server=http.createServer(async(req,res)=>{
  let path;
  try{path=new URL(req.url,'http://localhost').pathname;if(!['GET','HEAD'].includes(req.method)&&path.startsWith('/api/'))req.famBody=await body(req,path==='/api/restore'?32000000:path==='/api/issues/order'?262144:path.startsWith('/api/import/')||path.startsWith('/api/other-products/import/')||path.startsWith('/api/vault/import')?2000000:path.startsWith('/api/vault/trial/')?12000000:path.startsWith('/api/vault/')?32768:path.startsWith('/api/media/')?1200000:16384);}
  catch(error){return send(res,error.status||400,{error:error.message});}
  requestQueue=requestQueue.then(async()=>{
    // Lookup sign-in keeps its attempt counter even when the answer is an error, so it is not rolled back by the audit scope.
    const audited=path==='/api/state'||(!['GET','HEAD'].includes(req.method)&&path.startsWith('/api/')&&!path.startsWith('/api/access')&&!path.startsWith('/api/vault/')&&!path.startsWith('/api/media')&&!['/api/lookup/verify','/api/lookup/logout'].includes(path));
    if(!audited)return handle(req,res);
    beginAudit(db,auditAction(req.method,path),path==='/api/state'?'Hệ thống':path.startsWith('/api/lookup/')?'Khách tra cứu':'Cá nhân');res.famCapture=true;
    try{await handle(req,res);const pending=res.famPending;if(!pending)throw Error('Missing response');if(pending.status>=400)cancelAudit(db);else finishAudit(db);res.famCapture=false;if(path==='/api/state'&&pending.status===200)sendState(req,res,pending.value);else send(res,pending.status,pending.value);}
    catch(error){try{cancelAudit(db);}catch{}res.famCapture=false;send(res,500,{error:'Không thể lưu thao tác và nhật ký. Dữ liệu chưa thay đổi.'});}
  }).catch(()=>{if(!res.writableEnded)send(res,500,{error:'Lỗi hệ thống.'});});
});
server.listen(Number(process.env.PORT || 3000), process.env.HOST || '127.0.0.1', () => console.log(`Fam Manager started on port ${server.address().port}`));
// Sao lưu tự động qua Telegram (0.76.0): looked at every 5 minutes, sent once a day after the hour chosen.
const backupTickMs=Number(process.env.FAMILY_BACKUP_TICK_MS)||300000;
setTimeout(()=>lookup.backupTick(),Math.min(60000,backupTickMs)).unref();setInterval(()=>lookup.backupTick(),backupTickMs).unref();
