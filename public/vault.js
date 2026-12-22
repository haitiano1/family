import {queueSheetSync} from './sheets.js';
import {projectVaultFamilies} from './vault-families.js';
const day=value=>value?value.split('-').reverse().join('/'):'Chưa nhập';
import {readVaultSheet,mapVaultSheet,vaultSheetFields} from './vault-sheet.js';
import {VAULT_COLUMNS,VAULT_COLUMN_KEYS,VAULT_NUMBER,vaultLayout,vaultShownColumns,vaultMoveColumn,vaultShiftColumn,vaultClampWidth,vaultDefaultWidth} from './vault-columns.js';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon='<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></svg>';
const button=(action,label,id='',kind='secondary tiny')=>`<button type="button" class="${kind}" data-vault-action="${action}" ${id!==''?`data-id="${id}"`:''}>${label}</button>`;
const copy=(action,label,id)=>`<button type="button" class="copy-info" data-vault-action="${action}" data-id="${id}" title="${label}" aria-label="${label}">${icon}</button>`;
// The list uses the Nháp trial sheet look (trial-sheet, trial-grid, trial-cell, trial-code, trial-mini): a cell is a
// button, tap to copy; the row last copied from stays highlighted.
const svg=paths=>`<svg viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
const eye=svg('<path d="M2.5 12s3.5-6.5 9.5-6.5S21.5 12 21.5 12s-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>');
const eyeOff=svg('<path d="M3 3l18 18"/><path d="M10.6 5.6A9.6 9.6 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-3.2 3.9M6.6 6.6C4 8.3 2.5 12 2.5 12s3.5 6.5 9.5 6.5a9 9 0 0 0 4.3-1.1"/><path d="M9.9 9.9a2.8 2.8 0 0 0 4.2 4.2"/>');
const openIcon=svg('<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>');
const cell=(action,label,id,html,extra='')=>`<button type="button" class="trial-cell${extra}" data-vault-action="${action}" data-id="${id}" title="Bấm để sao chép ${label}">${html}</button>`;
const mini=(action,label,id,html,extra='')=>`<button type="button" class="trial-mini${extra}" data-vault-action="${action}" data-id="${id}" title="${label}" aria-label="${label}">${html}</button>`;
const none=(text='—')=>`<span class="trial-empty">${text}</span>`;
// Tùy chỉnh cột (order, hidden columns, widths) stays in this browser; phones get one card per Family instead of the sheet.
const LAYOUT_KEY='fam-vault-columns-v1',ACTIONS_WIDTH=86,phoneQuery=matchMedia('(max-width: 760px)');
function readLayout(){try{return vaultLayout(JSON.parse(localStorage.getItem(LAYOUT_KEY)||'null'));}catch{return vaultLayout(null);}}
let active;
export function unmountVault(force=false){
  const current=active;active=null;if(current)current.dispose();
  if(force)return fetch('/api/vault/lock',{method:'POST',headers:{'Content-Type':'application/json','X-Fam-Request':'1'},body:'{}',keepalive:true}).catch(()=>{});
  return Promise.resolve();
}
window.addEventListener('pagehide',()=>{unmountVault();});
export function mountVault(container,{familyId=null,families,members,issues=[],getFamilyContext,refreshFamilyContext,toast}){
  const focusedFamilyId=Number.isSafeInteger(familyId)&&familyId>0?familyId:null;
  if(active?.container===container&&active.familyId===focusedFamilyId){active.families=families;active.members=members;active.issues=issues;active.redraw();return;}
  unmountVault();
  const controller=new AbortController(),view={container,familyId:focusedFamilyId,families,members,issues,dispose,redraw:()=>{if(unlocked)rows();}};active=view;
  let items=[],configured=false,unlocked=false,expires=0,offset=0,query='',familyFilter='',epoch=0,timer,polling=false,lastPoll=0,revealed=new Map(),revealedKeys=new Set(),lastCopiedId=null,picked=new Set(),loginStep=new Map();
  let layout=readLayout(),resizing=null,dragColumn=null,dropAt=null,pendingRows=false,lastGrip=null;
  const live=()=>active===view;
  const $=s=>container.querySelector(s);
  const now=()=>Date.now()+offset;
  function dispose(){document.dispatchEvent(new CustomEvent('family-vault-state',{detail:{unlocked:false}}));controller.abort();clearInterval(timer);items=[];revealed.clear();revealedKeys.clear();loginStep.clear();query='';container.querySelectorAll('input,textarea').forEach(i=>i.value='');container.innerHTML='';document.removeEventListener('visibilitychange',hidePasswords);}
  async function api(path,method='GET',data){
    const requestEpoch=epoch;const response=await fetch('/api/vault/'+path,{method,headers:{'Content-Type':'application/json','X-Fam-Request':'1'},body:data===undefined?undefined:JSON.stringify(data),signal:controller.signal});
    if(response.status===401){await unmountVault(true);location.replace('/access');throw Error('Cần mở lại ứng dụng.');}
    const value=await response.json();if(response.ok&&method!=='GET'&&!['lock','sheets-sync'].includes(path)){queueSheetSync();document.dispatchEvent(new CustomEvent('family-vault-state',{detail:{unlocked:true}}));}if(response.status===423){if(live())locked('Kho đã tự khóa. Nhập mật khẩu để mở lại.');throw Error(value.error);}
    if(!response.ok)throw Error(value.error||'Không thể thực hiện thao tác trong kho.');if(!live()||requestEpoch!==epoch)throw new DOMException('Aborted','AbortError');return value;
  }
  const intro=()=>`<section class="card hero vault-hero"><div class="hero-copy"><span class="eyebrow">MẬT KHẨU RIÊNG</span><h1>Kho tài khoản Family</h1><p>Danh sách liên kết từ mục Family, gồm mail chủ và ngày trial; các thông tin còn lại bạn tự nhập.</p></div>${unlocked?'<div class="hero-actions">'+button('lock','Khóa kho','','secondary')+'</div>':''}</section>`;
  function locked(message=''){
    // family-vault-locked: the Kho really is locked (not just this page closing), so Nháp trial locks too.
    epoch++;unlocked=false;document.dispatchEvent(new CustomEvent('family-vault-state',{detail:{unlocked:false}}));document.dispatchEvent(new CustomEvent('family-vault-locked'));clearInterval(timer);timer=null;items=[];revealed.clear();revealedKeys.clear();loginStep.clear();lastCopiedId=null;expires=0;query='';familyFilter='';
    const dialog=$('#vault-dialog');if(dialog){dialog.querySelectorAll('input,textarea').forEach(i=>i.value='');dialog.close();}
    container.innerHTML=intro()+`<section class="card vault-access"><h2>${configured?'Mở kho tài khoản':'Tạo mật khẩu kho lần đầu'}</h2><p>${configured?'Nhập mật khẩu riêng của kho.':'Mật khẩu kho khác mật khẩu vào website và dùng để giải mã thông tin đã lưu.'}</p><form id="vault-access-form"><label for="vault-password">${configured?'Mật khẩu kho':'Mật khẩu kho mới'}</label><input id="vault-password" name="password" type="password" required minlength="${configured?5:10}" maxlength="128" autocomplete="${configured?'current-password':'new-password'}">${configured?'':'<label for="vault-confirm-password">Nhập lại mật khẩu kho</label><input id="vault-confirm-password" name="confirm_password" type="password" required minlength="10" maxlength="128" autocomplete="new-password">'}<p class="vault-error" role="alert">${esc(message)}</p><button class="primary" type="submit">${configured?'Mở kho':'Tạo mật khẩu kho'}</button></form><p>Mật khẩu kho mới cần từ 10 ký tự (mật khẩu đang dùng vẫn mở kho bình thường). Kho tự khóa sau 1 tiếng. Chuyển mục rồi quay lại trong phiên sẽ không cần nhập lại mật khẩu. Hãy giữ mật khẩu kho riêng; ứng dụng không khôi phục được mật khẩu đã quên.</p></section>`;
    $('#vault-access-form').addEventListener('submit',async event=>{event.preventDefault();const form=event.currentTarget,submit=event.submitter;submit.disabled=true;form.querySelector('.vault-error').textContent='';try{const data=Object.fromEntries(new FormData(form));await api(configured?'unlock':'setup','POST',data);configured=true;form.querySelectorAll('input,textarea').forEach(i=>i.value='');await load();}catch(error){if(live()&&form.isConnected)form.querySelector('.vault-error').textContent=error.message;}finally{if(submit.isConnected)submit.disabled=false;}});
  }
  async function load(){await refreshFamilyContext?.();const data=await api('items');items=data.items;expires=data.session_expires;offset=data.server_time-Date.now();lastPoll=Date.now();unlocked=true;document.dispatchEvent(new CustomEvent('family-vault-state',{detail:{unlocked:true}}));render();clearInterval(timer);timer=setInterval(tick,1000);}
  function render(){
    container.innerHTML=intro()+`<section class="card vault-list-card"><div class="section-heading"><div><h2>${focusedFamilyId?'Thông tin tài khoản Family':'Danh sách Family'}</h2><p>${focusedFamilyId?'Thông tin Kho của Family bạn vừa chọn.':'Mọi Family đều hiện ở đây. Bấm vào ô để sao chép; dòng vừa sao chép được tô màu. Chọn + Nhập hoặc ✎ để bổ sung mật khẩu, 2FA, mail khôi phục và Note.'}</p></div><div class="row-actions">${button('add','Bổ sung thông tin','','primary')}${reportButton()}${button('import','Nhập từ Sheet')}${button('change-password','Đổi mật khẩu kho')}</div></div>${focusedFamilyId?'<div class="toolbar"><a class="email-link" href="#vault">← Xem tất cả Family</a></div>':`<div class="toolbar"><input id="vault-search" aria-label="Tìm tài khoản trong kho" placeholder="Tìm mail Family, mail khôi phục hoặc Note…" value="${esc(query)}"><select id="vault-family-filter" aria-label="Lọc Family trong kho">${Object.entries({'':'Tất cả',error:'Fam đang lỗi',name:'Theo tên'}).map(([v,label])=>`<option value="${v}" ${familyFilter===v?'selected':''}>${label}</option>`).join('')}</select></div>`}<div class="vault-list-bar"><p id="vault-count" class="subtext"></p><div class="vault-list-tools">${button('copy-mails','<span aria-hidden="true">⧉</span> Copy mail')}${button('columns','<span aria-hidden="true">⚙</span> Tùy chỉnh cột')}</div></div><p id="vault-error" class="vault-error" role="alert"></p><div id="vault-table"></div></section><dialog id="vault-dialog" aria-labelledby="vault-dialog-title"><form id="vault-dialog-form"><div class="dialog-heading"><h2 id="vault-dialog-title"></h2><button type="button" class="icon-button" data-vault-action="dialog-close" aria-label="Đóng">×</button></div><div id="vault-dialog-fields"></div><p id="vault-dialog-error" class="vault-error" role="alert"></p><div class="dialog-footer">${button('dialog-close','Hủy')}<button id="vault-dialog-submit" type="submit" class="primary">Lưu</button></div></form></dialog>`;
    $('#vault-search')?.addEventListener('input',event=>{query=event.target.value;rows();});$('#vault-family-filter')?.addEventListener('change',event=>{familyFilter=event.target.value;rows();});rows();
  }
  function projection(queryValue=query,filter=familyFilter){const context=getFamilyContext?.();if(context){view.families=context.families;view.members=context.members;view.issues=context.issues||[];}return projectVaultFamilies(view.families,view.members||[],items,queryValue,filter,view.issues);}
  // One cell of the sheet per column; the column list (order, hidden) comes from Tùy chỉnh cột.
  const td=(classes,html)=>`<td${classes.trim()?` class="${classes.trim()}"`:''}>${html}</td>`;
  const issueBadge=i=>i.open_issue?`<span class="badge amber vault-issue">Fam đang lỗi — ${i.open_issue.status==='doing'?'đang fix':'chờ fix'}</span>`:'';
  const passwordText=i=>revealed.has(i.id)?revealed.get(i.id):'••••••••';
  const keyText=i=>revealedKeys.has(i.id)?(i.totp_key.startsWith('otpauth:')?i.totp_key:i.totp_key.match(/.{1,4}/g).join(' ')):'********';
  const reveal=(action,label,i,shown,extra='')=>mini(action,(shown?'Ẩn ':'Hiện ')+label,i.id,shown?eyeOff:eye,extra);
  function sheetCell(key,i,linked,frozen){
    const f=frozen?' vault-frozen':'';
    if(key==='mail')return td('trial-mail'+f,`<div class="vault-mail">${cell('account-copy','tài khoản',i.id,esc(i.email))}${linked?`<a class="vault-open" href="#family/${i.family_id}" title="Mở Family" aria-label="Mở Family ${esc(i.email)}">${openIcon}</a>`:''}${loginBtn(i)}</div>${issueBadge(i)}`);
    if(key==='trial')return td(f,i.trial_date?cell('trial-copy','ngày trial',i.id,day(i.trial_date)):none('Chưa nhập'));
    if(key==='password')return td(f,i.has_password?`<div class="vault-secret">${cell('password-copy','mật khẩu tài khoản',i.id,`<span class="vault-password-value" data-password-for="${i.id}">${esc(passwordText(i))}</span>`,' mono'+(revealed.has(i.id)?'':' is-masked'))}${reveal('password-reveal','mật khẩu',i,revealed.has(i.id))}</div>`:none());
    if(key==='key')return td('vault-key-cell'+f,i.has_totp?`<div class="vault-secret">${cell('key-copy','khóa 2FA',i.id,`<span class="vault-key" data-key-for="${i.id}">${esc(keyText(i))}</span>`,' mono'+(revealedKeys.has(i.id)?'':' is-masked'))}${reveal('key-reveal','khóa 2FA',i,revealedKeys.has(i.id))}</div>`:none());
    if(key==='code')return td(f,i.has_totp?`<div class="vault-code-line"><button type="button" class="trial-code vault-code" data-vault-action="code-copy" data-id="${i.id}" data-code-for="${i.id}" title="Bấm để sao chép mã 2FA">${esc(i.code)}</button><span class="vault-ttl" data-countdown-for="${i.id}"></span></div>`:none('Chưa có khóa'));
    if(key==='recovery')return td(f,i.recovery_email?cell('recovery-copy','mail khôi phục',i.id,esc(i.recovery_email)):none());
    if(key==='note')return td('vault-note-cell'+f,i.note?cell('note-copy','Note',i.id,`<span class="vault-note">${esc(i.note)}</span>`):none());
    return '';
  }
  // Báo lỗi / Xem lỗi like on the Family page, with the buttons on top (0.62.4): for the Family opened here, or a
  // Family to pick when all are shown; the page's own handler opens it.
  const reportButton=()=>{const id=focusedFamilyId;if(id&&!view.families?.some(f=>f.id===id))return '';const open=!!id&&(view.issues||[]).some(x=>x.family_id===id&&['todo','doing'].includes(x.status));
    return `<button type="button" class="secondary tiny${open?' vault-report-open':''}" data-action="${open?'view-family-issue':'report-family'}"${id?` data-id="${id}"`:''} title="${open?'Xem lỗi đang mở của Family này':'Báo lỗi Family'}">${open?'Xem lỗi':'Báo lỗi'}</button>`;};
  const tools=i=>(i.vault_id?mini('edit','Sửa thông tin',i.id,'✎')+mini('delete','Xóa thông tin kho',i.id,'×',' trial-delete'):mini('edit','Nhập thông tin kho',i.id,'+ Nhập',' vault-add'));
  // Đăng nhập nhanh (0.72.0): one button that copies mail → mật khẩu → mã 2FA in turn, in the order Gmail asks for them
  // on each screen. Each tap copies the next field and advances; after the last it loops back to the mail. The step is
  // kept per row in loginStep (reset when the Kho locks). Nothing is typed anywhere — it only puts a value on the
  // clipboard for the user to paste, exactly like tapping a cell.
  const loginSteps=i=>{const steps=[{k:'account',t:'mail'}];if(i.has_password)steps.push({k:'password',t:'mật khẩu'});if(i.has_totp)steps.push({k:'code',t:'mã 2FA'});return steps;};
  const loginBtn=i=>{if(!i.vault_id)return '';const steps=loginSteps(i);if(steps.length<2)return '';const step=(loginStep.get(i.id)||0)%steps.length;
    return `<button type="button" class="vault-login" data-vault-action="login-step" data-id="${i.id}" title="Đăng nhập nhanh: mỗi lần bấm sao chép lần lượt mail → mật khẩu → mã 2FA theo các bước đăng nhập">${icon}<span class="vault-login-txt" data-login-step-for="${i.id}">${step+1}/${steps.length} · ${esc(steps[step].t)}</span></button>`;};
  // Computer: drag a header to move its column, drag a header's right edge to resize it (double-click: original width).
  // The first column shown stays in view when scrolling sideways, next to #.
  function table(records,linked){
    const cols=vaultShownColumns(layout),grip=key=>`<span class="vault-resize" data-resize="${key}" title="Kéo để đổi độ rộng · bấm đúp để về độ rộng gốc"></span>`;
    // Thông tin chưa ghép Family (0.60.0): a box per row and one in the header pick mails to delete together.
    const allPicked=!linked&&records.length&&records.every(i=>picked.has(i.id)),pickBox=i=>`<label class="vault-pick" title="Chọn để xóa"><input type="checkbox" data-vault-pick="${i.id}"${picked.has(i.id)?' checked':''} aria-label="Chọn ${esc(i.email)}">`;
    const head=`<tr><th class="trial-num" data-col="num">${linked?'<span class="vault-th-label">#</span>':`<label class="vault-pick" title="Chọn tất cả"><input type="checkbox" data-vault-pick-all${allPicked?' checked':''} aria-label="Chọn tất cả"><span class="vault-th-label">#</span></label>`}${grip('num')}</th>${cols.map((key,n)=>`<th class="vault-th${n?'':' vault-frozen'}" data-col="${key}" draggable="true" title="Kéo tiêu đề để đổi chỗ cột · kéo mép phải để đổi độ rộng"><span class="vault-th-label">${VAULT_COLUMNS[key].label}</span>${grip(key)}</th>`).join('')}<th class="trial-actions" data-col="actions"></th><th class="vault-fill" aria-hidden="true"></th></tr>`;
    return `<div class="trial-sheet vault-sheet"><table class="trial-grid vault-grid"><thead>${head}</thead><tbody>${records.map((i,n)=>`<tr class="${i.id===lastCopiedId?'vault-last-copied':''}" data-vault-id="${i.id}" ${linked?`data-family-id="${i.family_id}"`:''}><td class="trial-num">${linked?n+1:`${pickBox(i)}<span>${n+1}</span></label>`}</td>${cols.map((key,c)=>sheetCell(key,i,linked,!c)).join('')}<td class="trial-actions"><div>${tools(i)}</div></td><td class="vault-fill"></td></tr>`).join('')}</tbody></table></div>`;
  }
  // Phone: one card per Family. The mail is the card's title; every other value is a large tile, tap to copy.
  function tile(key,i){
    const box=(action,label,name,value,{extra='',valueClass='',eyeAction='',shown=false}={})=>`<div class="vault-tile${extra}${eyeAction?' has-eye':''}"><button type="button" class="vault-tile-copy" data-vault-action="${action}" data-id="${i.id}" title="Chạm để sao chép ${label}"><span class="vault-tile-label">${name}</span><span class="vault-tile-value${valueClass}">${value}</span></button>${eyeAction?reveal(eyeAction,label,i,shown,' vault-tile-eye'):''}</div>`;
    const wide=text=>String(text).length>18?' is-wide':'';
    if(key==='password')return i.has_password?box('password-copy','mật khẩu tài khoản','Mật khẩu',`<span class="vault-password-value" data-password-for="${i.id}">${esc(passwordText(i))}</span>`,{valueClass:' mono',eyeAction:'password-reveal',shown:revealed.has(i.id)}):'';
    if(key==='code')return i.has_totp?`<div class="vault-tile vault-tile-code"><button type="button" class="vault-tile-copy" data-vault-action="code-copy" data-id="${i.id}" title="Chạm để sao chép mã 2FA"><span class="vault-tile-label">Mã 2FA<span class="vault-ttl" data-countdown-for="${i.id}"></span></span><span class="vault-tile-value vault-code-big" data-code-for="${i.id}">${esc(i.code)}</span></button></div>`:'';
    if(key==='key')return i.has_totp?box('key-copy','khóa 2FA','Khóa 2FA',`<span class="vault-key" data-key-for="${i.id}">${esc(keyText(i))}</span>`,{extra:' is-wide',valueClass:' mono vault-tile-key',eyeAction:'key-reveal',shown:revealedKeys.has(i.id)}):'';
    if(key==='recovery')return i.recovery_email?box('recovery-copy','mail khôi phục','Mail khôi phục',esc(i.recovery_email),{extra:wide(i.recovery_email)}):'';
    if(key==='note')return i.note?box('note-copy','Note','Note',`<span class="vault-note">${esc(i.note)}</span>`,{extra:wide(i.note),valueClass:' vault-tile-note'}):'';
    return '';
  }
  function cards(records,linked){
    const cols=vaultShownColumns(layout),showTrial=cols.includes('trial');
    return `<ol class="vault-cards">${records.map((i,n)=>{const tiles=cols.map(key=>tile(key,i)).join('');return `<li class="vault-card${i.id===lastCopiedId?' vault-last-copied':''}" data-vault-id="${i.id}" ${linked?`data-family-id="${i.family_id}"`:''}>`
      +`<div class="vault-card-head">${linked?`<span class="vault-card-num">${n+1}</span>`:`<label class="vault-pick vault-card-num" title="Chọn để xóa"><input type="checkbox" data-vault-pick="${i.id}"${picked.has(i.id)?' checked':''} aria-label="Chọn ${esc(i.email)}"><span>${n+1}</span></label>`}<button type="button" class="vault-card-mail" data-vault-action="account-copy" data-id="${i.id}" title="Chạm để sao chép tài khoản">${esc(i.email)}</button></div>`
      +`<div class="vault-card-meta">${showTrial?(i.trial_date?`<button type="button" class="vault-chip" data-vault-action="trial-copy" data-id="${i.id}" title="Chạm để sao chép ngày trial">Trial ${day(i.trial_date)}</button>`:'<span class="vault-chip is-empty">Chưa nhập ngày trial</span>'):''}${linked?`<a class="vault-chip vault-chip-link" href="#family/${i.family_id}" aria-label="Mở Family ${esc(i.email)}">Family ${openIcon}</a>`:''}${issueBadge(i)}<span class="vault-card-tools">${i.vault_id?mini('edit','Sửa thông tin',i.id,'✎')+mini('delete','Xóa thông tin kho',i.id,'×',' trial-delete'):''}</span></div>`
      +(i.vault_id?loginBtn(i):'')
      +(i.vault_id?(tiles?`<div class="vault-tiles">${tiles}</div>`:''):`<button type="button" class="secondary vault-card-add" data-vault-action="edit" data-id="${i.id}">+ Nhập mật khẩu, 2FA, mail khôi phục…</button>`)+'</li>';}).join('')}</ol>`;
  }
  // Widths apply only once the user has dragged an edge: until then the sheet sizes itself to its content.
  function applyWidths(){
    const widths=layout.widths;
    for(const grid of container.querySelectorAll('.vault-grid')){
      grid.classList.toggle('is-sized',!!widths);grid.style.setProperty('--vault-num',(widths?widths.num:VAULT_NUMBER.width)+'px');
      let total=0;
      for(const th of grid.querySelectorAll('thead th[data-col]')){const width=!widths?0:th.dataset.col==='actions'?ACTIONS_WIDTH:widths[th.dataset.col];th.style.width=widths?width+'px':'';total+=width;}
      grid.style.width=widths?total+'px':'';
    }
  }
  function storeLayout(){try{localStorage.setItem(LAYOUT_KEY,JSON.stringify(layout));}catch{toast('Trình duyệt không cho lưu cách hiện cột (bộ nhớ đầy hoặc đang ở chế độ ẩn danh).');}}
  function columnsPanel(){
    let order=[...layout.order],hidden=[...layout.hidden],resetWidths=false;
    const name=key=>VAULT_COLUMNS[key].name;
    const list=()=>order.map((key,n)=>`<li class="vault-col-item${hidden.includes(key)?' is-off':''}"><label class="check-label"><input type="checkbox" data-col-show="${key}"${hidden.includes(key)?'':' checked'}${key==='mail'?' disabled':''}> ${name(key)}${key==='mail'?' <span class="subtext">(luôn hiện)</span>':''}</label><span class="vault-col-moves"><button type="button" class="trial-mini" data-col="${key}" data-col-move="-1"${n?'':' disabled'} title="Lên trước" aria-label="Đưa ${name(key)} lên trước">↑</button><button type="button" class="trial-mini" data-col="${key}" data-col-move="1"${n<order.length-1?'':' disabled'} title="Ra sau" aria-label="Đưa ${name(key)} ra sau">↓</button></span></li>`).join('');
    dialog('Tùy chỉnh cột',`<p class="subtext">Bật / tắt cột và đổi thứ tự bằng ↑ ↓. Trên máy tính còn kéo được tiêu đề cột để đổi chỗ và kéo mép phải tiêu đề để đổi độ rộng (bấm đúp mép để về độ rộng gốc). Trên điện thoại, thứ tự này là thứ tự các ô trong thẻ. Chỉ lưu trên trình duyệt này.</p><ol class="vault-col-list" id="vault-col-list">${list()}</ol><p class="subtext" id="vault-col-width">${layout.widths?'Độ rộng cột: theo độ rộng bạn đã kéo.':'Độ rộng cột: tự động theo nội dung.'}</p><button type="button" class="secondary tiny" data-col-reset>Về mặc định</button>`,'Lưu',async()=>{
      layout={order,hidden,widths:resetWidths?null:layout.widths};storeLayout();$('#vault-dialog').close();rows();toast('Đã lưu cách hiện cột.');return false;
    },()=>{fields.onclick=null;fields.onchange=null;});
    const fields=$('#vault-dialog-fields'),redraw=()=>{$('#vault-col-list').innerHTML=list();};
    fields.onclick=event=>{
      const move=event.target.closest('[data-col-move]');
      if(move){const {col,colMove}=move.dataset;order=vaultShiftColumn(order,col,Number(colMove));redraw();(fields.querySelector(`[data-col="${col}"][data-col-move="${colMove}"]:not(:disabled)`)||fields.querySelector(`[data-col="${col}"]:not(:disabled)`))?.focus();return;}
      if(event.target.closest('[data-col-reset]')){order=[...VAULT_COLUMN_KEYS];hidden=[];resetWidths=true;redraw();$('#vault-col-width').textContent='Độ rộng cột: về tự động theo nội dung khi bấm Lưu.';}
    };
    fields.onchange=event=>{const box=event.target.closest('[data-col-show]');if(!box)return;const key=box.dataset.colShow;hidden=box.checked?hidden.filter(k=>k!==key):[...hidden,key];box.closest('li')?.classList.toggle('is-off',!box.checked);};
  }
  // Copy mail (0.66.0): every Family mail shown in the list (after search and filter), one per line, for checklive.
  let shownMails=[];
  function rows(){
    // Not while a column is being dragged or resized: the header under the pointer must stay. Redrawn right after.
    if(resizing||dragColumn){pendingRows=true;return;}
    pendingRows=false;
    const context=getFamilyContext?.()||view,owners=new Map(context.families.map(f=>[f.id,f.manager_email]));
    const stale=new Set(items.filter(i=>i.family_id&&owners.has(i.family_id)&&owners.get(i.family_id)!==i.email).map(i=>i.id));
    if(stale.size){items=items.filter(i=>!stale.has(i.id));for(const id of stale){revealed.delete(id);revealedKeys.delete(id);}if(stale.has(lastCopiedId))lastCopiedId=null;lastPoll=0;}
    const data=projection();if(focusedFamilyId){data.rows=data.rows.filter(i=>i.family_id===focusedFamilyId);data.unlinked=[];}shownMails=[...new Set(data.rows.map(i=>i.email).filter(Boolean))];
    {const present=new Set(projection('','').unlinked.map(i=>i.id));for(const id of picked)if(!present.has(id))picked.delete(id);}$('#vault-count').textContent=`${data.rows.length}/${data.total} Family`;
    const scroll=[...container.querySelectorAll('.vault-sheet')].map(sheet=>[sheet.scrollLeft,sheet.scrollTop]),unlinkedOpen=!!$('#vault-unlinked')?.open;
    const list=phoneQuery.matches?cards:table;
    $('#vault-table').innerHTML=`<div id="vault-linked-table">${data.rows.length?list(data.rows,true):'<div class="empty"><h2>Chưa có Family phù hợp</h2><p>Thêm Family tại mục Family hoặc điều chỉnh tìm kiếm.</p></div>'}</div>${data.unlinked.length?`<details id="vault-unlinked"><summary>Thông tin chưa ghép Family (${data.unlinked.length})</summary><div class="vault-unlinked-bar"><p>Thông tin đã lưu của mail không còn thuộc Family đang quản lý được giữ tại đây. Tick ô ở cột # để chọn mail cần xóa.</p><span class="vault-unlinked-tools"><button type="button" class="secondary tiny" data-vault-action="unlinked-delete-picked" id="vault-unlinked-picked"${picked.size?'':' disabled'}>Xóa đã chọn (${picked.size})</button><button type="button" class="icon-button vault-delete-all" data-vault-action="unlinked-delete-all" title="Xóa tất cả ${data.unlinked.length} thông tin chưa ghép Family" aria-label="Xóa tất cả thông tin chưa ghép Family">🗑</button></span></div>${list(data.unlinked,false)}</details>`:''}`;
    if(unlinkedOpen&&$('#vault-unlinked'))$('#vault-unlinked').open=true;
    applyWidths();
    container.querySelectorAll('.vault-sheet').forEach((sheet,index)=>{if(scroll[index]){sheet.scrollLeft=scroll[index][0];sheet.scrollTop=scroll[index][1];}});
    tick();
  }
  async function codes(){if(polling||!unlocked)return;polling=true;try{const data=await api('items');items=data.items;expires=data.session_expires;offset=data.server_time-Date.now();lastPoll=Date.now();if(live()&&unlocked){rows();$('#vault-error').textContent='';}}catch(error){if(live()&&unlocked)$('#vault-error').textContent=error.message;}finally{polling=false;}}
  function tick(){
    if(!live()||!unlocked)return;if(now()>=expires){locked('Kho đã tự khóa sau 1 tiếng.');api('lock','POST',{}).catch(()=>{});return;}
    let stale=false;for(const item of items){if(!item.has_totp)continue;const seconds=Math.max(0,Math.ceil((item.expires_at-now())/1000)),code=container.querySelector(`[data-code-for="${item.id}"]`),count=container.querySelector(`[data-countdown-for="${item.id}"]`);if(code){code.textContent=seconds>0?item.code:'…';code.classList.toggle('is-soon',seconds>0&&seconds<=5);}if(count)count.textContent=seconds>0?`${seconds}s`:'…';if(!seconds)stale=true;}
    if((stale||Date.now()-lastPoll>30000)&&Date.now()-lastPoll>1000&&!polling){lastPoll=Date.now();codes();}
  }
  function markCopied(id){
    if(!live()||!unlocked)return;lastCopiedId=id;$('#vault-error').textContent='';
    container.querySelectorAll('[data-vault-id]').forEach(row=>row.classList.toggle('vault-last-copied',Number(row.dataset.vaultId)===id));
  }
  // The Đăng nhập nhanh button's label without rebuilding the sheet, so the row keeps its scroll and highlight.
  function updateLoginLabel(id){
    const scope=projection('',''),item=[...scope.rows,...scope.unlinked].find(i=>i.id===id);if(!item)return;
    const steps=loginSteps(item);if(steps.length<2)return;const step=(loginStep.get(id)||0)%steps.length;
    container.querySelectorAll(`[data-login-step-for="${id}"]`).forEach(el=>{el.textContent=`${step+1}/${steps.length} · ${steps[step].t}`;});
  }
  async function clipboard(value,label,id){
    try{await navigator.clipboard.writeText(value);}catch{const buffer=document.createElement('textarea');buffer.className='copy-buffer';buffer.value=value;container.append(buffer);buffer.focus();buffer.select();const success=document.execCommand('copy');buffer.value='';buffer.remove();if(!success)throw Error('Không sao chép được. Chọn nội dung và dùng Sao chép của thiết bị.');}
    markCopied(id);toast('Đã sao chép '+label+'.',2000);
  }
  async function clipboardFetch(provider,label,id){
    const value=Promise.resolve().then(provider);
    if(navigator.clipboard?.write&&window.ClipboardItem){try{await navigator.clipboard.write([new ClipboardItem({'text/plain':value.then(text=>new Blob([text],{type:'text/plain'}))})]);markCopied(id);toast('Đã sao chép '+label+'.',2000);return;}catch{}}
    await clipboard(await value,label,id);
  }
  function field(name,label,type,value='',required=false){return `<div class="form-field"><label for="vault-field-${name}">${label}</label><input id="vault-field-${name}" name="${name}" type="${type}" value="${esc(value)}" ${required?'required':''} autocomplete="off" ${type==='password'?'maxlength="2048"':''}></div>`;}
  function dialog(title,fields,submit,handler,cleanup=()=>{}){
    $('#vault-dialog').classList.remove('vault-import-dialog');$('#vault-dialog-title').textContent=title;$('#vault-dialog-fields').innerHTML=fields;$('#vault-dialog-error').textContent='';$('#vault-dialog-submit').textContent=submit;const form=$('#vault-dialog-form');form.onsubmit=async event=>{event.preventDefault();const button=event.submitter;button.disabled=true;try{const result=await handler(Object.fromEntries(new FormData(form)));if(result===false)return;form.querySelectorAll('input,textarea').forEach(i=>i.value='');const savedDialog=$('#vault-dialog');revealed.clear();revealedKeys.clear();await load();savedDialog.close();}catch(error){if(live()&&unlocked&&form.isConnected)$('#vault-dialog-error').textContent=error.message;}finally{if(button.isConnected)button.disabled=false;}};$('#vault-dialog').showModal();
    const fieldsNode=$('#vault-dialog-fields');$('#vault-dialog').onclose=()=>{fieldsNode.querySelectorAll('input,textarea').forEach(i=>i.value='');fieldsNode.innerHTML='';form.onsubmit=null;cleanup();};
  }
  function importSheet(){
    let parsed=null,prepared=null,revision=0;
    dialog('Nhập hàng loạt từ Sheet',`<p>Copy cả dòng tiêu đề và các dòng tài khoản trong Google Sheet/Excel rồi dán bên dưới, hoặc chọn file CSV. Các cột: <strong>Tài khoản, Mật khẩu, 2FA, Mail khôi phục, Note</strong>; nhận cả tiêu đề Mail, Pass, Auth như Sheet của bạn. Tài khoản phải là mail chủ của Family đang có. Chỉ Tài khoản bắt buộc. Tối đa 500 dòng/lần.</p><label for="vault-sheet-file">Chọn file CSV (tối đa 1 MB)</label><input id="vault-sheet-file" type="file" accept=".csv,.tsv,text/csv,text/tab-separated-values"><label for="vault-sheet-source">Dữ liệu từ Sheet</label><textarea id="vault-sheet-source" rows="6" autocomplete="off" spellcheck="false" placeholder="Dán bảng có dòng tiêu đề ở đây…"></textarea><label class="check-label"><input id="vault-import-update" type="checkbox" checked> Cập nhật tài khoản đã có trong kho</label><label class="check-label"><input id="vault-import-keep-empty" type="checkbox" checked> Giữ dữ liệu cũ cho ô trống khi cập nhật</label><div id="vault-sheet-mapping"></div><div id="vault-sheet-preview"></div>`,'Xem trước',async()=>{
      if(!parsed)throw Error('Dán dữ liệu hoặc chọn file CSV trước.');
      if(!prepared){const mapping=Object.fromEntries(Object.keys(vaultSheetFields).map(k=>[k,Number($('#vault-map-'+k).value)])),rows=mapVaultSheet(parsed,mapping),version=revision,options={family_only:true,update_existing:$('#vault-import-update').checked,keep_empty:$('#vault-import-keep-empty').checked,preserve_fields:Object.keys(vaultSheetFields).filter(k=>k!=='email'&&mapping[k]<0)};const preview=await api('import/preview','POST',{items:rows,...options});if(version!==revision||!$('#vault-dialog').open)return false;prepared={...options,items:rows.map((row,index)=>{const proof=preview.items[index];return {...row,expected_id:proof.expected_id,expected_revision:proof.expected_revision,expected_created_at:proof.expected_created_at,expected_family_id:proof.expected_family_id};})};$('#vault-sheet-preview').innerHTML=`<p><strong>${preview.count} tài khoản: thêm mới ${preview.created}, cập nhật ${preview.updated}.</strong> Mật khẩu và khóa 2FA được ẩn trong bản xem trước. Cột không chọn được giữ nguyên khi cập nhật.</p><div class="table-wrap"><table class="record-table"><thead><tr><th scope="col">DÒNG</th><th scope="col">TÀI KHOẢN</th><th scope="col">THAO TÁC</th><th scope="col">MẬT KHẨU / 2FA</th><th scope="col">MAIL KHÔI PHỤC / NOTE</th></tr></thead><tbody>${preview.items.map(i=>`<tr><td data-label="DÒNG">${i.line}</td><td data-label="TÀI KHOẢN">${esc(i.email)}<span class="subtext">${i.trial_date?'Trial '+day(i.trial_date):''}</span></td><td data-label="THAO TÁC">${i.action==='update'?'Cập nhật':'Thêm mới'}</td><td data-label="MẬT KHẨU / 2FA">Mật khẩu: ${i.has_password?'Đã nhập':'Trống'}<br>2FA: ${i.has_totp?'Hợp lệ':'Trống'}</td><td data-label="MAIL KHÔI PHỤC / NOTE">${esc(i.recovery_email)}<span class="subtext vault-note">${esc(i.note)}</span></td></tr>`).join('')}</tbody></table></div>`;$('#vault-dialog-submit').textContent=`Nhập ${preview.count} tài khoản`;return false;}
      const result=await api('import','POST',prepared);toast(`Đã thêm ${result.created}, cập nhật ${result.updated} tài khoản trong kho.`);

    },()=>{parsed=null;prepared=null;revision++;});
    $('#vault-dialog').classList.add('vault-import-dialog');
    const reset=()=>{prepared=null;revision++;$('#vault-sheet-preview').innerHTML='';$('#vault-dialog-error').textContent='';$('#vault-dialog-submit').textContent='Xem trước';};
    function read(){reset();parsed=null;$('#vault-sheet-mapping').innerHTML='';try{parsed=readVaultSheet($('#vault-sheet-source').value);$('#vault-sheet-mapping').innerHTML=Object.entries(vaultSheetFields).map(([k,label])=>`<label for="vault-map-${k}">${label}</label><select id="vault-map-${k}"><option value="-1">Bỏ qua cột</option>${parsed.headers.map((h,index)=>`<option value="${index}" ${parsed.mapping[k]===index?'selected':''}>${esc(h)}</option>`).join('')}</select>`).join('');$('#vault-sheet-mapping').querySelectorAll('select').forEach(select=>select.onchange=reset);}catch(error){if($('#vault-sheet-source').value.trim())$('#vault-dialog-error').textContent=error.message;}}
    $('#vault-sheet-source').addEventListener('input',read);$('#vault-import-update').addEventListener('change',reset);$('#vault-import-keep-empty').addEventListener('change',reset);
    $('#vault-sheet-file').addEventListener('change',async event=>{const file=event.target.files[0];if(!file)return;reset();const version=revision;try{if(file.size>1000000)throw Error('File CSV tối đa 1 MB.');const source=await file.text();if(!live()||!unlocked||!$('#vault-sheet-source')||version!==revision)return;$('#vault-sheet-source').value=source;read();}catch(error){if(live()&&$('#vault-dialog-error'))$('#vault-dialog-error').textContent=error.message;}});
  }
  async function edit(item){
    const data=item?.vault_id?await api('items/'+item.vault_id):{email:item?.email||'',password:'',totp:'',recovery_email:'',label:'',note:''};
    if(item?.family_id&&data.email!==item.email)throw Error('Mail chủ đã thay đổi. Tải lại kho rồi thử lại.');
    const choices=projection('','').rows.filter(row=>!row.vault_id);
    if(!item&&!choices.length){toast('Mọi Family đã có thông tin kho. Chọn Sửa tại Family cần cập nhật.');return;}
    const choice=!item?`<label for="vault-family-choice">Chọn Family</label><select id="vault-family-choice" required><option value="">Chọn Family cần bổ sung thông tin</option>${choices.map(f=>`<option value="${f.family_id}">${esc(f.email)} · Trial ${day(f.trial_date)}</option>`).join('')}</select>`:'';
    let selected=item;
    dialog(item?.vault_id?'Sửa thông tin tài khoản Family':'Nhập thông tin tài khoản Family',choice+field('email','Mail chủ Family','email',data.email,true)+`<p id="vault-edit-trial">${item?.family_id?'Ngày trial: '+day(item.trial_date):''}</p>`+field('password','Mật khẩu tài khoản','password',data.password)+button('form-reveal','Hiện / Ẩn mật khẩu')+field('totp','Khóa bí mật 2FA (nếu có)','password',data.totp)+button('totp-reveal','Hiện / Ẩn khóa 2FA')+'<p>Nhập khóa Base32 hoặc liên kết otpauth://. Kho tự bỏ khoảng trắng; chỉ dùng A–Z và 2–7.</p>'+field('recovery_email','Mail khôi phục (nếu có)','email',data.recovery_email)+`<label for="vault-field-note">Note</label><textarea id="vault-field-note" name="note" maxlength="1000" aria-describedby="vault-note-hint">${esc(data.note||'')}</textarea><p id="vault-note-hint" class="vault-note-hint">Note hiện dưới tên Family ở Tổng quan, kể cả khi Kho khóa (không mã hóa như mật khẩu và 2FA), nên đừng ghi mật khẩu vào đây.</p>`,'Lưu thông tin',async values=>{
      if(!item&&!selected)throw Error('Chọn Family cần bổ sung thông tin.');const linked=selected?.family_id?{expected_family_id:selected.family_id,expected_manager_email:selected.email}:{};
      await api(item?.vault_id?'items/'+item.vault_id:'items',item?.vault_id?'PATCH':'POST',{...values,label:data.label,...linked,...(item?.vault_id?{revision:data.revision,expected_created_at:data.created_at}:{})});toast('Đã lưu thông tin tài khoản Family.');
    });
    $('#vault-field-email').readOnly=!item;
    const select=$('#vault-family-choice');if(select)select.onchange=()=>{selected=choices.find(f=>f.family_id===Number(select.value));$('#vault-field-email').readOnly=!selected;$('#vault-field-email').value=selected?.email||'';$('#vault-edit-trial').textContent=selected?'Ngày trial: '+day(selected.trial_date):'';};
  }
  async function action(event){
    const target=event.target.closest('[data-vault-action]');if(!target||!live())return;const name=target.dataset.vaultAction,id=Number(target.dataset.id),all=projection('',''),item=[...all.rows,...all.unlinked].find(i=>i.id===id);
    try{
      if(name==='lock'){locked();await api('lock','POST',{});return;}
      if(name==='dialog-close'){const current=$('#vault-dialog');current.querySelectorAll('input,textarea').forEach(i=>i.value='');current.close();return;}
      if(name==='form-reveal'||name==='totp-reveal'){const input=$(name==='form-reveal'?'#vault-field-password':'#vault-field-totp');input.type=input.type==='password'?'text':'password';return;}
      if(name==='add'){await edit();return;}
      if(name==='import'){importSheet();return;}
      if(name==='columns'){columnsPanel();return;}
      if(name==='copy-mails'){if(!shownMails.length){toast('Danh sách chưa có mail nào để sao chép.',2500);return;}const value=shownMails.join('\n');
        try{await navigator.clipboard.writeText(value);}catch{const buffer=document.createElement('textarea');buffer.className='copy-buffer';buffer.value=value;container.append(buffer);buffer.select();const success=document.execCommand('copy');buffer.remove();if(!success)throw Error('Không sao chép được. Chọn nội dung và dùng Sao chép của thiết bị.');}
        toast(`Đã sao chép ${shownMails.length} mail.`,2500);return;}
      if(name==='unlinked-delete-all'||name==='unlinked-delete-picked'){
        const all=projection('','').unlinked,list=name==='unlinked-delete-all'?all:all.filter(i=>picked.has(i.id));
        if(!list.length){toast('Chưa chọn mail nào.');return;}deleteMany(list,name==='unlinked-delete-all');return;
      }
      if(name==='change-password'){dialog('Đổi mật khẩu kho',field('current_password','Mật khẩu kho hiện tại','password','',true)+field('password','Mật khẩu kho mới','password','',true)+field('confirm_password','Nhập lại mật khẩu kho mới','password','',true),'Đổi mật khẩu',async values=>{await api('password','POST',values);toast('Đã đổi mật khẩu kho.');});$('#vault-field-password').minLength=10;$('#vault-field-confirm_password').minLength=10;return;}
      if(!item)return;
      if(name==='family-copy'){await clipboard(item.family_name,'tên Family',id);return;}
      if(name==='trial-copy'){await clipboard(day(item.trial_date),'ngày trial',id);return;}
      if(name==='account-copy'){await clipboard(item.email,'tài khoản',id);return;}
      if(name==='recovery-copy'){await clipboard(item.recovery_email,'mail khôi phục',id);return;}
      if(name==='key-reveal'){if(revealedKeys.has(id))revealedKeys.delete(id);else revealedKeys.add(id);rows();return;}
      if(name==='key-copy'){await clipboard(item.totp_key,'khóa 2FA',id);return;}
      if(name==='note-copy'){await clipboard(item.note,'Note',id);return;}
      if(name==='password-copy'){await clipboardFetch(async()=>{const data=await api('items/'+id);return data.password;},'mật khẩu tài khoản',id);return;}
      if(name==='password-reveal'){if(revealed.has(id))revealed.delete(id);else{const data=await api('items/'+id);revealed.set(id,data.password);}rows();return;}
      if(name==='code-copy'){await clipboardFetch(async()=>{const data=await api('items');offset=data.server_time-Date.now();items=data.items;const latest=items.find(i=>i.id===id);if(!latest?.code||latest.expires_at<=now())throw Error('Mã đang đổi. Chờ mã mới rồi sao chép lại.');rows();return latest.code;},'mã 2FA',id);return;}
      if(name==='login-step'){
        const steps=loginSteps(item);if(steps.length<2)return;
        const step=(loginStep.get(id)||0)%steps.length,cur=steps[step];
        if(cur.k==='account')await clipboard(item.email,'tài khoản',id);
        else if(cur.k==='password')await clipboardFetch(async()=>{const data=await api('items/'+id);return data.password;},'mật khẩu tài khoản',id);
        else await clipboardFetch(async()=>{const data=await api('items');offset=data.server_time-Date.now();items=data.items;const latest=items.find(i=>i.id===id);if(!latest?.code||latest.expires_at<=now())throw Error('Mã đang đổi. Chờ mã mới rồi sao chép lại.');rows();return latest.code;},'mã 2FA',id);
        loginStep.set(id,(step+1)%steps.length);updateLoginLabel(id);return;
      }
      if(name==='edit'){await edit(item);return;}
      if(name==='delete')dialog('Xóa thông tin tài khoản khỏi kho?',`<p>${esc(item.email)}</p><p>Mật khẩu, 2FA và Note sẽ được bỏ khỏi kho. Family và các khách trong nhóm vẫn được giữ. Nhật ký chỉ ghi thao tác, không chứa thông tin bí mật.</p>`,'Xóa tài khoản',async()=>{await api('items/'+id,'DELETE',{revision:item.revision,expected_created_at:item.created_at,...(item.family_id?{expected_family_id:item.family_id,expected_manager_email:item.email}:{})});toast('Đã xóa tài khoản khỏi kho.');});
    }catch(error){if(live()&&unlocked&&$('#vault-error'))$('#vault-error').textContent=error.message;}
  }
  // Xóa nhiều thông tin chưa ghép Family (0.60.0): one confirmation, then one by one (each checked like ×), so a mail
  // changed meanwhile is left alone and named.
  function deleteMany(list,everything){
    const names=list.slice(0,10).map(i=>`<li>${esc(i.email)}</li>`).join('')+(list.length>10?`<li>… và ${list.length-10} mail khác</li>`:'');
    dialog(everything?`Xóa tất cả ${list.length} thông tin chưa ghép Family?`:`Xóa ${list.length} thông tin đã chọn?`,`<ul class="vault-delete-list">${names}</ul><p>Mật khẩu, 2FA, mail khôi phục và Note của ${list.length===1?'mail này':`${list.length} mail này`} sẽ bị xóa khỏi kho, <strong>không khôi phục được</strong>. Nhật ký chỉ ghi thao tác, không chứa thông tin bí mật.</p>`,`Xóa ${list.length} mail`,async()=>{
      const failed=[];let done=0;
      for(const item of list){try{await api('items/'+item.id,'DELETE',{revision:item.revision,expected_created_at:item.created_at});picked.delete(item.id);done++;}catch(error){failed.push(`${item.email}: ${error.message}`);}}
      if(failed.length){await load();throw Error(`Đã xóa ${done}/${list.length}. Chưa xóa được: ${failed.slice(0,3).join('; ')}${failed.length>3?'…':''}`);}
      toast(`Đã xóa ${done} thông tin khỏi kho.`);
    });
  }
  function pickChanged(event){
    const all=event.target.closest('[data-vault-pick-all]'),one=event.target.closest('[data-vault-pick]');if(!all&&!one)return;
    const unlinked=projection().unlinked;
    if(all){for(const i of unlinked)if(all.checked)picked.add(i.id);else picked.delete(i.id);container.querySelectorAll('#vault-unlinked [data-vault-pick]').forEach(box=>{box.checked=all.checked;});}
    else{const id=Number(one.dataset.vaultPick);if(one.checked)picked.add(id);else picked.delete(id);const head=container.querySelector('[data-vault-pick-all]');if(head)head.checked=unlinked.length>0&&unlinked.every(i=>picked.has(i.id));}
    container.querySelectorAll('#vault-unlinked [data-vault-pick]').forEach(box=>box.closest('tr,li')?.classList.toggle('is-picked',box.checked));
    const button=$('#vault-unlinked-picked');if(button){button.disabled=!picked.size;button.textContent=`Xóa đã chọn (${picked.size})`;}
  }
  function hidePasswords(){if(!document.hidden)return;revealed.clear();revealedKeys.clear();if(unlocked&&$('#vault-table'))rows();container.querySelectorAll('input[name=password],input[name=totp]').forEach(i=>i.type='password');}
  document.addEventListener('family-sheet-updated',()=>{if(live()&&unlocked)codes();},{signal:controller.signal});
  container.addEventListener('click',action,{signal:controller.signal});container.addEventListener('change',pickChanged,{signal:controller.signal});document.addEventListener('visibilitychange',hidePasswords);
  // Phone ↔ computer width (rotating a tablet, resizing the window): cards or sheet.
  phoneQuery.addEventListener('change',()=>{if(live()&&unlocked)rows();},{signal:controller.signal});
  // Resize a column: drag the right edge of its header. The first drag fixes every width at what is on screen.
  container.addEventListener('pointerdown',event=>{
    const grip=event.target.closest?.('.vault-resize');if(!grip||event.button!==0||!live())return;
    event.preventDefault();
    const grid=grip.closest('.vault-grid'),key=grip.dataset.resize,now=Date.now();
    // Double-click on an edge: that column goes back to its original width.
    const twice=lastGrip?.key===key&&now-lastGrip.at<450&&Math.abs(event.clientX-lastGrip.x)<6;lastGrip=twice?null:{key,at:now,x:event.clientX};
    if(twice&&layout.widths){layout.widths[key]=vaultDefaultWidth(key);applyWidths();storeLayout();return;}
    if(!layout.widths){const widths={};for(const th of grid.querySelectorAll('thead th[data-col]'))if(th.dataset.col!=='actions')widths[th.dataset.col]=th.getBoundingClientRect().width;layout={...layout,widths:vaultLayout({widths}).widths};}
    const start=event.clientX,from=layout.widths[key];resizing=grip;grid.classList.add('is-resizing');grip.classList.add('is-active');applyWidths();
    try{grip.setPointerCapture(event.pointerId);}catch{}
    const move=e=>{layout.widths[key]=vaultClampWidth(key,from+e.clientX-start);applyWidths();};
    const end=()=>{grip.removeEventListener('pointermove',move);grip.removeEventListener('pointerup',end);grip.removeEventListener('pointercancel',end);grid.classList.remove('is-resizing');grip.classList.remove('is-active');resizing=null;storeLayout();if(pendingRows)rows();};
    grip.addEventListener('pointermove',move);grip.addEventListener('pointerup',end);grip.addEventListener('pointercancel',end);
  },{signal:controller.signal});
  // Move a column: drag its header onto another one (left half: before it, right half: after it).
  const clearDrop=()=>container.querySelectorAll('.vault-grid th.drop-before,.vault-grid th.drop-after,.vault-grid th.is-dragging').forEach(th=>th.classList.remove('drop-before','drop-after','is-dragging'));
  container.addEventListener('dragstart',event=>{
    const th=event.target.closest?.('.vault-grid th[draggable="true"]');if(!th)return;
    if(resizing){event.preventDefault();return;}
    dragColumn=th.dataset.col;th.classList.add('is-dragging');event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',VAULT_COLUMNS[dragColumn].name);
  },{signal:controller.signal});
  container.addEventListener('dragover',event=>{
    if(!dragColumn)return;
    const th=event.target.closest?.('.vault-grid th[draggable="true"]');dropAt=null;
    container.querySelectorAll('.vault-grid th.drop-before,.vault-grid th.drop-after').forEach(x=>x.classList.remove('drop-before','drop-after'));
    if(!th||th.dataset.col===dragColumn)return;
    event.preventDefault();event.dataTransfer.dropEffect='move';
    const box=th.getBoundingClientRect(),after=event.clientX>box.left+box.width/2;th.classList.add(after?'drop-after':'drop-before');dropAt={key:th.dataset.col,after};
  },{signal:controller.signal});
  container.addEventListener('drop',event=>{
    if(!dragColumn)return;event.preventDefault();
    const moved=dragColumn,target=dropAt;dragColumn=null;dropAt=null;clearDrop();
    if(target){layout={...layout,order:vaultMoveColumn(layout.order,moved,target.key,target.after)};storeLayout();}
    rows();
  },{signal:controller.signal});
  container.addEventListener('dragend',()=>{if(!dragColumn)return;dragColumn=null;dropAt=null;clearDrop();if(pendingRows)rows();},{signal:controller.signal});
  container.innerHTML='<section class="card"><p>Đang mở mục kho tài khoản…</p></section>';
  (async()=>{try{const status=await api('status');configured=status.configured;if(status.unlocked)await load();else locked();}catch(error){if(live())container.innerHTML=`<section class="card"><p class="vault-error">${esc(error.message)}</p></section>`;}})();
}
