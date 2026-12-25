import {startUpdater} from './updater.js';
import {openProductImport} from './product-import.js';
import {startSheetSync,queueSheetSync} from './sheets.js';
import { renewalDates, trialUsageDays, isPendingPayment, sortCustomers, sortFamilies, purchaseExpiry, familyOccupancy, renewalReceiptDate, transferFamilyMatches, today as localToday } from './domain.js';
import { prepareSheet, suggestMapping, importFields } from './csv.js';
import { contactParts } from './contacts.js';
import {mountVault,unmountVault} from './vault.js';
import {mountStatistics,unmountStatistics,statisticsRow} from './statistics.js';
import {todoCard,initTodos} from './todos.js';
import {followupCard,followupAction,trialTime,trialPickBox,watchTrialPick,issueTrialPrepare} from './followups.js';
import {mountTrial,unmountTrial,trialFlowName,trialArchiveSection,trialArchiveAction} from './trial.js';
import {familyLookupSections,familyStatusParts,noticeLine,familyStatus,initMessageTemplates,initInviteBulk,lookupPage,handleLookupAction,customerLookupAction,familyStatusBadge,inviteMailFields,createInviteMails,showInviteMails,customerReportsSection,customerReportsNotice,customerReportsCount,genMailPage} from './moves.js';
const $ = selector => document.querySelector(selector);
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uiIcon = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${({clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',alert:'<path d="m10.3 4.9-8 14a1.5 1.5 0 0 0 1.3 2.2h16.8a1.5 1.5 0 0 0 1.3-2.2l-8-14a2 2 0 0 0-3.4 0Z"/><path d="M12 9v4m0 4h.01"/>',calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M16 3v4M8 3v4M3 11h18m-10 5h2"/>',wallet:'<path d="M20 8V6a2 2 0 0 0-2-2H6a3 3 0 0 0 0 6h14v10H6a3 3 0 0 1-3-3V7"/><path d="M20 13h-4v4h4"/>',arrow:'<path d="M5 12h14m-5-5 5 5-5 5"/>',spark:'<path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z"/>',grid:'<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',users:'<circle cx="9" cy="8" r="3"/><path d="M3 21v-2a6 6 0 0 1 12 0v2m1-16a3 3 0 0 1 0 6m2 5a5 5 0 0 1 3 5"/>',search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',check:'<path d="m5 12 4 4L19 6"/>',chart:'<path d="M4 4v16h16M8 15l4-4 4 2 4-7"/>',shield:'<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6z"/><path d="m8 12 3 3 5-6"/>'})[name]||''}</svg>`;
const searchField=(id,label,placeholder,value)=>`<div class="search-field">${uiIcon('search')}<input id="${id}" type="search" aria-label="${label}" placeholder="${placeholder}" value="${escape(value)}" autocomplete="off"></div>`;
const date = value => value ? new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '—';
const day = value => value ? value.split('-').reverse().join('/') : 'Chưa đặt';
const names = {'gen-mail':'Tiện ích / Gen mail mời',trial:'Tiện ích / Nháp trial',overview:'Tổng quan',customers:'Khách & Gia hạn',families:'Family',archives:'Khách lưu trữ',import:'Nhập khách CSV',products:'Sản phẩm khác',issues:'Fix lỗi',journal:'Nhật ký',vault:'Kho tài khoản',statistics:'Thống kê',lookup:'Tra cứu khách'};
const products = { youtube:'YouTube Premium',google_one:'Google One',google_ai:'Google AI',other:'Khác' };
const planOptions = (value=0, unknown=false) => Object.fromEntries([...(unknown ? [[0,'Chưa đặt']] : []), ...[...new Set([1,2,3,6,12,...(Number(value)>0 ? [Number(value)] : [])])].sort((a,b)=>a-b).map(n=>[n,n+' tháng'])]);
const renewalLabels = { not_contacted: 'Chưa nhắc gia hạn', reminded: 'Đã nhắc khách', awaiting_payment: 'Chờ thanh toán', partial: 'Đã trả một phần', paid: 'Đã thanh toán gia hạn', declined: 'Không gia hạn' };
const memberships = {unknown:'Chưa xác minh',active:'Đã vào',invited:'Đã mời, chưa vào',new:'Mua mới'};
const issueStatuses={todo:'Chờ fix',doing:'Đang fix',done:'Đã fix'};
const payments = { unknown: 'Chưa ghi nhận', unpaid: 'Chưa thanh toán', partial: 'Thanh toán một phần', paid: 'Đã thanh toán' };
const journalCategories={all:'Tất cả thao tác',create:'Thêm mới',edit:'Sửa',delete:'Xóa / Lưu trữ',renewal:'Gia hạn',transfer:'Chuyển Family',restore:'Khôi phục',import:'Nhập dữ liệu',other:'Khác / Nhật ký cũ'};
let state, customerSearch='',customerFilter='',submitModal,toastTimer,importData=null,importPreview=null,productSearch='',productFilter='',familySearch='',familyFilter='',issueSearch='',draggedIssue=null,journalSearch='',journalCategory='all',journalPage=1,journalToken=0,journalTimer,navigationSection=null,focusedIssueId=null,issueOrdering=false;
const listPages={customers:1,products:1,families:1};
const scrollPositions=new Map();let visibleRoute=location.hash;
const normalizeSearch=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/Đ/g,'D').toLocaleLowerCase().trim();
function pageRows(rows,key){const count=Math.max(1,Math.ceil(rows.length/25));listPages[key]=Math.min(count,Math.max(1,listPages[key]));return rows.slice((listPages[key]-1)*25,listPages[key]*25);}
function pager(total,key){const page=listPages[key],count=Math.max(1,Math.ceil(total/25));return `<div class="list-pagination" aria-label="Phân trang"><span>${total?((page-1)*25+1):0}–${Math.min(page*25,total)} / ${total} hồ sơ · Trang ${page}/${count}</span>${btn('list-page','← Trước','secondary tiny',`data-list="${key}" data-page="${page-1}" ${page<=1?'disabled':''}`)}${btn('list-page','Sau →','secondary tiny',`data-list="${key}" data-page="${page+1}" ${page>=count?'disabled':''}`)}</div>`;}
const route=()=>(location.hash.slice(1)||'overview').split('/');
function toast(text,delay=6000) { $('#toast').textContent=text;$('#toast').style.display='block';clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('#toast').style.display='none',delay); }
async function api(path,options={}) {
  const response=await fetch('/api/'+path,{...options,headers:{'Content-Type':'application/json','X-Fam-Request':'1'}});
  if (response.status===401) {location.replace('/access');throw new Error('Cần mở lại bằng mật khẩu truy cập.');}
  const data=await response.json();if (!response.ok) throw new Error(data.error||'Không thể thực hiện yêu cầu.');if(options.method&&!['GET','HEAD'].includes(options.method)&&!path.startsWith('sheets/')&&!path.startsWith('vault/')&&!path.startsWith('media')&&path!=='issues/order'&&path!=='family-followups/order'&&!/^family-followups\/\d+\/handled$/.test(path)&&!path.endsWith('/import/preview'))queueSheetSync();return data;
}
const post=(path,data)=>api(path,{method:'POST',body:JSON.stringify(data)});
const patch=(path,data)=>api(path,{method:'PATCH',body:JSON.stringify(data)});
// Đồng bộ nhẹ (0.76.0): the state is asked with the tag of the copy held; nothing changed, the server answers an empty
// 304 and the page keeps what it has (true: a new state came).
let stateTag='';
async function loadState(){
  const response=await fetch('/api/state',{cache:'no-store',headers:{'Content-Type':'application/json','X-Fam-Request':'1',...(state&&stateTag?{'If-None-Match':stateTag}:{})}});
  if (response.status===401) {location.replace('/access');throw new Error('Cần mở lại bằng mật khẩu truy cập.');}
  if (response.status===304&&state) return false;
  const data=await response.json();if (!response.ok) throw new Error(data.error||'Không thể thực hiện yêu cầu.');
  state=data;stateTag=response.headers.get('ETag')||'';return true;
}
async function refresh(render=true) {const changed=await loadState();if(state.sheets_supported)startSheetSync({api,refresh,toast,getState:()=>state});if(render)draw();return changed;}
const hero = (eyebrow, title, description, action = '') => `<section class="card hero"><div class="hero-copy"><span class="eyebrow">${eyebrow}</span><h1>${escape(title)}</h1><p>${description}</p></div>${action?`<div class="hero-actions">${action}</div>`:''}</section>`;
const empty = (title, description, action = '') => `<div class="empty"><div class="empty-icon">${uiIcon('check')}</div><h2>${title}</h2><p>${description}</p>${action}</div>`;
const stats = entries => `<div class="dashboard-summary stats ${entries.length===3?'stats-three':''}">${entries.map(([name, n]) => `<div class="card stat"><h2>${name}</h2><strong>${escape(n)}</strong></div>`).join('')}</div>`;
const btn=(action,title,type='secondary',attrs='')=>`<button class="${type}" data-action="${action}" ${attrs}>${title}</button>`;
const moreActions=(label,actions)=>`<details class="more-actions"><summary aria-label="${escape(label)}">…</summary><div class="more-actions-list">${actions}</div></details>`;
const input = (name, title, type = 'text', value = '', required = false, attrs = '') => `<div class="form-field"><label for="field-${name}">${title}</label><input id="field-${name}" name="${name}" type="${type}" value="${escape(value)}" ${required ? 'required' : ''} ${attrs}></div>`;
const select = (name, title, options, value) => `<div class="form-field"><label for="field-${name}">${title}</label><select id="field-${name}" name="${name}">${Object.entries(options).map(([key, name]) => `<option value="${escape(key)}" ${String(value) === key ? 'selected' : ''}>${escape(name)}</option>`).join('')}</select></div>`;
const noteField = value => `<div class="form-field"><label for="field-note">Ghi chú</label><textarea id="field-note" name="note" maxlength="1000">${escape(value)}</textarea></div>`;
function expiryBadge(m) {
  const labels = { unknown: 'Chưa đặt hạn', expired: `Quá hạn ${Math.abs(m.days_left)} ngày`, due_soon: m.days_left === 0 ? 'Hết hạn hôm nay' : `Còn ${m.days_left} ngày`, active: `Còn ${m.days_left} ngày` };
  return `<span class="badge ${m.expiry_status === 'expired' ? 'red' : m.expiry_status === 'due_soon' ? 'amber' : m.expiry_status === 'active' ? 'green' : ''}">${labels[m.expiry_status]}</span>`;
}
const copyIcon='<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></svg>';
function copyButton(value,label,text=''){return value?`<button type="button" class="${text?'secondary tiny copy-group':'copy-info'}" data-action="copy-info" data-copy="${escape(JSON.stringify(value))}" data-copy-label="${escape(label)}" title="Sao chép ${escape(label)}" aria-label="${escape(text||'Sao chép '+label)}">${copyIcon}${escape(text)}</button>`:'';}
// The personal lookup code sits right under the Gmail it belongs to (customer tables only).
const codeChip=code=>code?`<button type="button" class="code-chip" data-action="copy-info" data-copy="${escape(JSON.stringify(code))}" data-copy-label="mã tra cứu" title="Mã tra cứu · bấm để sao chép" aria-label="Sao chép mã tra cứu ${escape(code)}">${escape(code)}</button>`:'';
function lookupCodeLine(code){return code?`<div class="info-line subtext lookup-code-line"><span class="info-text">Mã tra cứu <strong class="lookup-code">${escape(code)}</strong></span>${copyButton(code,'mã tra cứu')}</div>`:'';}
// Mail text that wraps before @ instead of mid-word.
const mailText=value=>escape(value).replace('@','<wbr>@');
function customerInfo(m,includeNote=true,code=''){
  const name=m.customer_name||m.email||'',nameLabel=m.customer_name?'tên khách':'email khách';
  const contact=contactParts(m.contact).map(p=>p.href?`<a class="contact-link" href="${escape(p.href)}" target="_blank" rel="noopener noreferrer">${escape(p.text)}</a>`:escape(p.text)).join('');
  const email=m.customer_name&&m.email;
  return `<div class="customer-info"><div class="info-line customer-name"><strong class="info-text">${email?escape(name):mailText(name)}</strong>${copyButton(name,nameLabel)}${m.membership_status==='invited'?'<span class="tag-pending" title="Đã mời, chưa vào Family">Chưa vào</span>':''}${codeChip(code)}</div>${email?`<div class="info-line subtext"><span class="info-text">${mailText(m.email)}</span>${copyButton(m.email,'email khách')}</div>`:''}${m.contact?`<div class="info-line subtext"><span class="contact-content info-text">${contact}</span>${copyButton(m.contact,'Contact khách')}</div>`:''}${includeNote&&m.note?`<span class="subtext customer-note">${escape(m.note)}</span>`:''}</div>`;
}
async function copyInfo(button){
  const value=JSON.parse(button.dataset.copy);if(typeof value!=='string')throw Error('Thông tin sao chép không hợp lệ.');
  let copied=false;try{await navigator.clipboard.writeText(value);copied=true;}catch{}
  if(!copied){const buffer=document.createElement('textarea'),previous=document.activeElement;buffer.className='copy-buffer';buffer.value=value;buffer.readOnly=true;document.body.append(buffer);try{buffer.focus({preventScroll:true});buffer.select();buffer.setSelectionRange(0,value.length);copied=document.execCommand('copy');}catch{}finally{buffer.remove();if(previous?.isConnected)previous.focus({preventScroll:true});}}
  if(copied){toast('Đã sao chép '+button.dataset.copyLabel+'.',2000);return;}
  modal('Sao chép thông tin','<label for="copy-value">Nội dung</label><textarea id="copy-value" readonly>'+escape(value)+'</textarea><p>Chọn nội dung rồi dùng Sao chép của thiết bị.</p>',async()=>{},'Đóng');$('#copy-value').focus();$('#copy-value').select();
}
const money=n=>Number(n).toLocaleString('vi-VN')+'\u00a0₫';
// Gia hạn is the strong blue button only for customers who need it now: overdue, 7 days or less left, or a renewal
// in progress; everyone else gets the outlined button, so the ones to renew stand out.
// Current period bought but not (fully) paid: the row offers Thu tiền, which records the money without new dates.
const paymentPending=m=>['unpaid','partial'].includes(m.payment_status);
function paymentModeFields(m){
  return `<fieldset class="renew-mode"><legend>Kỳ hiện tại ${m.payment_status==='partial'?'mới trả một phần':'chưa thanh toán'}${m.expires_at?` · hạn ${day(m.expires_at)}`:''}</legend><label class="check-label"><input type="radio" name="mode" value="payment" checked> Thu tiền kỳ hiện tại, hạn giữ nguyên</label><label class="check-label"><input type="radio" name="mode" value="renewal"> Gia hạn thêm kỳ mới (nối từ hạn cũ)</label></fieldset><div data-renew-mode="payment">${select('payment_status','Khách đã trả',{paid:'Đủ tiền kỳ này',partial:'Một phần'},'paid')}</div>`;
}
// Thống kê: Sửa / Xóa một lượt gia hạn hoặc mua mới. Xóa = không tính vào doanh thu; hồ sơ và hạn của khách giữ nguyên.
function historyAction(action,kind,id){
  const h=statisticsRow(kind,id);if(!h)return toast('Không tìm thấy dòng này. Tải lại trang rồi thử lại.');
  const renewal=kind==='renewal',path=(renewal?'renewal-history/':'new-purchases/')+id,who=h.customer_name||h.email;
  if(action==='history-delete'){
    modal(renewal?'Xóa lượt gia hạn':'Xóa lượt mua mới',`<p>Xóa lượt ${renewal?'gia hạn':'mua mới'} của <strong>${escape(who)}</strong> · ${money(h.amount)} khỏi thống kê?</p><p>Số tiền này sẽ không còn tính vào doanh thu. ${renewal?'Hạn của khách giữ nguyên; nếu đã gia hạn nhầm khách, vào Sửa khách để chỉnh lại hạn.':'Hồ sơ khách giữ nguyên.'}</p>`,async()=>{await api(path,{method:'DELETE'});toast('Đã xóa khỏi thống kê.');},'Xóa khỏi thống kê');
    return;
  }
  const fields=input('amount',renewal?'Tiền gia hạn (VND)':'Tiền mua mới (VND)','number',h.amount,true,'min="0" max="1000000000" step="1"')+amountPresets()+(renewal?input('paid_at','Ngày nhận tiền','date',h.paid_at,true,`max="${localToday()}"`):select('payment_status','Thanh toán',payments,h.payment_status))+noteField(h.note||'');
  modal((renewal?'Sửa lượt gia hạn · ':'Sửa lượt mua mới · ')+who,fields,async data=>{await patch(path,renewal?{amount:Number(data.amount),paid_at:data.paid_at,note:data.note}:{amount:Number(data.amount),payment_status:data.payment_status,note:data.note});toast('Đã lưu; thống kê đã cập nhật.');});
}
// Hộp Thu tiền / Gia hạn: switching shows the fields of that choice and renames the dialog and its button.
document.addEventListener('change',event=>{
  if(event.target.name!=='mode'||!event.target.closest('#renewal-form'))return;
  const form=event.target.closest('#renewal-form'),renewal=event.target.value==='renewal';
  form.querySelectorAll('[data-renew-mode]').forEach(el=>{el.hidden=el.dataset.renewMode!==(renewal?'renewal':'payment');});
  $('#modal-title').textContent=(renewal?'Gia hạn · ':'Thu tiền · ')+form.dataset.customer;$('#modal-form button[type=submit]').textContent=renewal?'Lưu gia hạn':'Lưu tiền kỳ này';
  form.querySelector('label[for="field-amount"]').textContent=renewal?'Số tiền đã nhận cho lần gia hạn (VND)':'Số tiền đã nhận (VND)';updateRenewalPreview();
});
const renewNeeded=m=>m.expiry_status==='expired'||(m.days_left!=null&&m.days_left<=7)||['reminded','awaiting_payment','partial'].includes(m.renewal_status);
// Mục 7: an unhandled 'Báo mất Premium' from the lookup page shows on that customer's row and opens Fix lỗi.
function reportNotice(m){
  const r=(state.customer_reports||[]).find(x=>!x.handled_at&&(x.member_id===m.id||x.email===m.email));if(!r)return '';
  const t=r.created_at?Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',day:'2-digit',month:'2-digit',hourCycle:'h23'}).formatToParts(new Date(r.created_at)).map(x=>[x.type,x.value])):null;
  const title=[t?`Báo lúc ${t.hour}:${t.minute} ${t.day}/${t.month}`:'',r.note?`“${r.note}”`:'','Bấm để mở Fix lỗi'].filter(Boolean).join(' · ');
  return `<a class="badge red report-badge" href="#issues" title="${escape(title)}">Khách báo mất Premium</a>`;
}
// One status cell: only what needs attention (renewal progress, unpaid current period); details in the tooltip.
function customerStatus(m,compact){
  const chips=[];
  if(m.renewal_status&&m.renewal_status!=='not_contacted')chips.push(`<span class="badge ${m.renewal_status==='paid'?'green':m.renewal_status==='declined'?'':'amber'}">${renewalLabels[m.renewal_status]||m.renewal_status}${m.renewal_amount?' · '+money(m.renewal_amount):''}</span>${['paid','partial'].includes(m.renewal_status)&&m.renewal_paid_at?`<span class="subtext">Nhận ${day(m.renewal_paid_at)}</span>`:''}`);
  if(!compact&&['unpaid','partial'].includes(m.payment_status))chips.push(`<span class="badge soft-amber">Kỳ này: ${payments[m.payment_status]}${m.amount?' · '+money(m.amount):''}</span>`);
  const detail=`Thanh toán kỳ hiện tại: ${payments[m.payment_status]||'—'}${m.amount?' · '+money(m.amount):''} · Gia hạn: ${renewalLabels[m.renewal_status]||renewalLabels.not_contacted}`;
  return `<div class="status-stack" title="${escape(detail)}">${chips.join('')||'<span class="muted-dash" aria-label="Không có việc cần xử lý">—</span>'}</div>`;
}
function customerTable(members,compact=false,inFamily=false) {
  members=sortCustomers(members);
  const headers=['KHÁCH HÀNG',inFamily?'GÓI':'FAMILY','HẾT HẠN',compact?'GIA HẠN':'THANH TOÁN & GIA HẠN','THAO TÁC'];
  return members.length ? `<div class="table-wrap"><table class="customer-table${compact?' customer-table--compact':''}"><thead><tr>${headers.map(label=>`<th scope="col">${label}</th>`).join('')}</tr></thead><tbody>${members.map(m => `<tr><td data-column="customer">${customerInfo(m,true,state.lookup_supported?state.lookup_codes?.[m.email]||'':'')}${familyIssueNotice(m.family_id,true)}${reportNotice(m)}</td><td data-column="family">${inFamily?`<span class="plan-text">${m.plan_months?m.plan_months+' tháng':'Chưa đặt gói'}</span>`:`<a class="email-link" href="#family/${m.family_id}">${escape(m.family_name)}</a><span class="subtext">${products[m.service]}${m.plan_months ? ' · ' + m.plan_months + ' tháng' : ''}</span>`}${!compact&&m.joined_at?`<span class="subtext purchase-line">${m.joined_at>state.today?'Kỳ mới từ ':'Mua '}${day(m.joined_at)}</span>`:''}</td><td data-column="expiry" class="date-cell"><div class="expiry-line"><strong class="date-value">${day(m.expires_at)}</strong>${expiryBadge(m)}</div></td><td data-column="status">${customerStatus(m,compact)}</td><td data-column="actions"><div class="row-actions">${m.renewal_status==='paid'?btn('renewal-apply','Xác nhận hạn mới','primary tiny',`data-id="${m.id}"`):btn('renewal-status',paymentPending(m)?'Thu tiền':'Gia hạn',renewNeeded(m)||paymentPending(m)?'primary tiny':'secondary tiny',`data-id="${m.id}"`)}<details class="more-actions"><summary aria-label="Thao tác khác cho ${escape(m.customer_name||m.email)}">…</summary><div class="more-actions-list">${m.renewal_status==='paid'?btn('renewal-status','Ghi nhận gia hạn','secondary tiny',`data-id="${m.id}"`):''}${customerLookupAction(lookupContext,m)}${btn('renewal-history','Lịch sử','secondary tiny',`data-id="${m.id}"`)}${btn('edit-member','Sửa hồ sơ','secondary tiny',`data-id="${m.id}"`)}${btn('delete-member','Xóa hồ sơ','danger tiny',`data-id="${m.id}"`)}</div></details></div></td></tr>`).join('')}</tbody></table></div>` : empty('Chưa có khách phù hợp', 'Thêm khách từ trang Family hoặc điều chỉnh bộ lọc.');
}
// Context handed to the Tra cứu & chuyển nhóm module (moves.js); state is read live.
const lookupContext={get state(){return state;},escape,btn,input,select,modal,post,patch,api,toast,day,date,customerInfo,copyButton,expiryBadge,moreActions,empty,hero,refresh};
initTodos(lookupContext);initMessageTemplates(lookupContext);initInviteBulk(lookupContext);
function draw() {
  if (!state) return;
  let [page,id]=route();
  if (!['overview','customers','families','family','archives','import','products','issues','journal','vault','statistics','lookup','gen-mail','trial'].includes(page)) {location.hash='overview';return;}
  const parent={import:'customers',family:'families'}[page]||page;
  navigationSection=parent;
  if(parent!=='issues')focusedIssueId=null;
  document.querySelectorAll('nav a').forEach(a=>{const current=a.dataset.page===parent;a.classList.toggle('active',current);if(current)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});
  // Customers who reported lost Premium show as a count on Fix lỗi.
  const reports=customerReportsCount(state),issuesLink=document.querySelector('nav a[data-page="issues"]');if(issuesLink){let badge=issuesLink.querySelector('.nav-count');if(reports&&!badge){badge=document.createElement('span');badge.className='nav-count';issuesLink.append(badge);}if(badge){badge.hidden=!reports;badge.textContent=String(reports);badge.title=reports+' khách báo mất Premium';}}
  document.body.dataset.page=page;
  $('#breadcrumb').textContent=id&&page==='family'?'Family / Chi tiết':page==='trial'&&trialFlowName(id)?`${names.trial} / ${trialFlowName(id)}`:names[parent];
  $('#header-date').textContent=new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',weekday:'long',day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date());
  $('#header-actions').innerHTML=`<details class="header-more"><summary aria-label="Tiện ích ứng dụng">${uiIcon('grid')}<span>Tiện ích</span><span aria-hidden="true">⌄</span></summary><div class="header-more-list">${state.updates_supported?btn('updates-open','Cập nhật một chạm','secondary tiny'):''}${btn('backup','Sao lưu / Chuyển dữ liệu','secondary tiny')}${state.hosted?btn('close-access','Khóa ứng dụng','secondary tiny'):''}</div></details>`;
  if(state.updates_supported)startUpdater({toast});
  if(page==='statistics'){unmountVault();unmountTrial();mountStatistics($('#main'),{today:state.today,api,customerInfo,handled:()=>state,toast});return;}
  unmountStatistics();
  // Nháp trial keeps its own data (in the Kho, see trial-store.js) and its own refresh; the 10-second refresh leaves it alone.
  if(page==='trial'){unmountVault();mountTrial($('#main'),{toast,modal,input,sheetSync:queueSheetSync},id);return;}
  unmountTrial();
  if(page==='vault'){mountVault($('#main'),{familyId:Number(id),families:state.families,members:state.members,issues:state.issues,getFamilyContext:()=>({families:state.families,members:state.members,issues:state.issues}),refreshFamilyContext:()=>refresh(false),toast});return;}
  unmountVault();
  let content = '';
  if (page==='overview') {
    content=todayOverview();
  } else if (page==='customers') {
    content=hero('KHÁCH HÀNG','Khách & Gia hạn',`${state.members.length} khách · Email, liên hệ, kỳ sử dụng và thanh toán.`,btn('add-member','+ Thêm khách','primary')+' <a class="secondary link-button" href="#import">↑ Nhập khách từ CSV</a>')+customerList();
  } else if (page==='products') {
    content=hero('SẢN PHẨM PHỤ','Sản phẩm khác','Netflix, Spotify, Google One, ChatGPT hoặc sản phẩm tự đặt tên.',btn('add-product','+ Thêm sản phẩm đã bán','primary')+' '+btn('import-products-sheet','Nhập từ Sheet','secondary'))+stats([['Đang ghi nhận',state.other_products.length],['Sắp hết hạn (2 ngày)',state.other_reminders.due_soon],['Đã quá hạn',state.other_reminders.expired],['Chưa đặt hạn',state.other_products.filter(p=>!p.expires_at).length]])+`<section class="card"><h2>Danh sách sản phẩm khách đã mua</h2><div class="toolbar">${searchField('product-search','Tìm sản phẩm','Tìm khách, sản phẩm hoặc Contact…',productSearch)}<select id="product-filter" aria-label="Lọc hạn sản phẩm">${Object.entries({'':'Tất cả',due_soon:'Sắp hết hạn',expired:'Đã quá hạn',unknown:'Chưa đặt hạn'}).map(([key,label])=>`<option value="${key}" ${key===productFilter ? 'selected' : ''}>${label}</option>`).join('')}</select></div><div id="product-table">${filteredProducts()}</div></section>`;
  } else if (page === 'archives') {
    content = hero('LƯU TRỮ', 'Khách lưu trữ', 'Khách không gia hạn, khách vừa xóa, Family vừa xóa và mail trial vừa xóa. Khôi phục hoặc xóa hồ sơ tại đây.') + `<section class="card"><p>Khách Family và sản phẩm khác được chuyển vào đây khi chọn Xóa hồ sơ; khách Không gia hạn cũng được lưu trữ. Thông tin, Contact và lịch sử được giữ.</p>${state.archives.length ? `<div class="table-wrap"><table><thead><tr><th>KHÁCH</th><th>FAMILY / SẢN PHẨM</th><th>NGÀY MUA / HẠN</th><th>LƯU TRỮ</th><th></th></tr></thead><tbody>${state.archives.map(a => `<tr><td>${customerInfo({...a.member,customer_name:a.customer_name,email:a.email},false)}</td><td>${escape(a.record_type==='other_product'?a.member.product:a.family_name)}<span class="subtext">${escape(a.record_type==='other_product'?'Sản phẩm khác':a.manager_email)}</span></td><td>${day(a.member.joined_at)} → ${day(a.member.expires_at)}${a.member.frozen_at?`<span class="badge frozen" title="Bảo lưu từ ${day(a.member.frozen_at)}">❄ Bảo lưu · giữ ${Number(a.member.frozen_days)||0} ngày</span>`:''}</td><td>${date(a.archived_at)}<span class="subtext">${escape(a.reason)}</span></td><td><div class="row-actions">${btn('archive-details','Xem dữ liệu','secondary tiny',`data-id="${a.id}"`,'all')}${btn('archive-restore','Khôi phục','secondary tiny',`data-id="${a.id}"`)}${btn('archive-delete','Xóa khỏi lưu trữ','danger tiny',`data-id="${a.id}"`)}</div></td></tr>`).join('')}</tbody></table></div>` : empty('Chưa có khách lưu trữ','Khách chọn Không gia hạn hoặc Xóa hồ sơ sẽ xuất hiện tại đây.')}</section>` + archivedFamilyTable() + trialArchiveSection({copyButton,btn,date,empty,redraw:draw});
  } else if (page==='families') {
    content=hero('FAMILY','Quản lý Family','Email quản lý, ghi chú và khách trong nhóm.',btn('add-family','+ Thêm Family','primary'))+`<section class="card"><h2>Danh sách Family</h2><div class="toolbar">${searchField('family-search','Tìm Family','Tìm Family, email quản lý hoặc khách…',familySearch)}<select id="family-filter" aria-label="Lọc Family">${Object.entries({'':'Tất cả',spare:'Fam dư slot',name:'Theo tên'}).map(([key,label])=>`<option value="${key}" ${key===familyFilter?'selected':''}>${label}</option>`).join('')}</select></div><div id="family-table">${familyTable()}</div></section>`;
  } else if(page==='issues') {
    content=hero('THEO DÕI LỖI','Fix lỗi','Lỗi mới báo nằm trên cùng. Kéo thẻ lên/xuống hoặc dùng mũi tên để đổi thứ tự; chuyển cột để đổi trạng thái.',btn('report-family','+ Báo lỗi','primary'))+customerReportsSection(lookupContext)+`<section class="card"><div class="toolbar">${searchField('issue-search','Tìm lỗi','Tìm mail, Family hoặc nội dung lỗi…',issueSearch)}</div><div id="issue-board">${issueBoard()}</div></section>`;
  } else if(page==='journal') {
    content=hero('LỊCH SỬ THAO TÁC','Nhật ký','Xem thời gian, nội dung và dữ liệu trước/sau khi sửa hoặc xóa.')+`<section class="card"><div class="toolbar">${searchField('journal-search','Tìm nhật ký','Tìm email, Family hoặc thao tác…',journalSearch)}<select id="journal-category" aria-label="Lọc loại thao tác">${Object.entries(journalCategories).map(([key,label])=>`<option value="${key}" ${key===journalCategory?'selected':''}>${label}</option>`).join('')}</select></div><p class="journal-legend"><span class="badge red">Xóa</span><span class="badge amber">Sửa</span> Chọn loại thao tác hoặc tìm theo email, Family. Nhật ký cũ chưa có loại được giữ trong Khác / Nhật ký cũ.</p><div id="journal-list"><p>Đang tải nhật ký…</p></div></section>`;
  } else if (page==='family') {
    const f=state.families.find(f=>f.id===Number(id));
    const familyMembers=sortCustomers(state.members.filter(m=>m.family_id===f?.id)),familyEmails=familyMembers.map(m=>m.email).filter(Boolean).join('\n');
    content=f ? `<a class="back" href="#families">← Danh sách Family</a>`+hero('FAMILY',f.name,`Email quản lý: <a class="email-link" href="#vault/${f.id}" title="Mở thông tin trong Kho tài khoản">${escape(f.manager_email)}</a>`,btn('add-member','+ Thêm khách','primary',`data-id="${f.id}"`))+(st=>`<section class="card family-info"><div class="section-heading"><div><h2>Thông tin Family ${st.badge}</h2><p>Ngày trial: ${f.trial_date ? day(f.trial_date)+(trialTime(state,f)?' lúc '+trialTime(state,f):'') : 'Chưa nhập'} · ${escape(f.note||'Chưa có ghi chú')}</p>${st.line}${familyIssueNotice(f.id)}</div><div class="row-actions">${btn('edit-family','Sửa Family','secondary',`data-id="${f.id}"`)}${btn('transfer-members','Chuyển Family','secondary',`data-id="${f.id}" title="Chọn một hoặc nhiều mail trong Family này để chuyển sang Family khác"`)}${st.action}${familyIssueAction(f.id,'secondary')}</div></div>${st.callout}</section>`)(familyStatusParts(lookupContext,f))+`${familyLookupSections(lookupContext,f)}<section class="card"><div class="section-heading"><h2>Khách trong Family · ${familyOccupancy(familyMembers).label}</h2>${copyButton(familyEmails,'tất cả mail thành viên trong Family','Copy tất cả mail')}</div>${customerTable(familyMembers,false,true)}</section>` : empty('Không tìm thấy Family','Hồ sơ này có thể đã được chuyển vào Khách lưu trữ.');
  } else if (page==='lookup') content=lookupPage(lookupContext);
  else if (page==='gen-mail') content=genMailPage(lookupContext);
  else if (page==='import') content=importPage();
  else content=empty('Không tìm thấy trang','Chọn mục trong thanh điều hướng.');
  $('#main').innerHTML = content;
  labelTables();
  if(page==='journal')loadJournal();
  if(page==='archives')fillArchivedKho();
  if(page==='issues'&&focusedIssueId!==null)document.querySelector(`[data-issue-id="${focusedIssueId}"]`)?.scrollIntoView({block:'nearest'});
}
function labelTables() {
  document.querySelectorAll('#main table').forEach(table=>{
    if (table.closest('#import-results')) return;
    const labels=[...table.querySelectorAll('thead th')].map(th=>{th.scope='col';return th.textContent.trim() || 'THAO TÁC';});
    table.classList.toggle('family-table',!!table.closest('#family-table'));
    if(!table.getAttribute('aria-label'))table.setAttribute('aria-label',table.closest('section')?.querySelector('h2')?.textContent||'Danh sách hồ sơ');
    table.classList.add('record-table');
    table.querySelectorAll('tbody tr').forEach(row=>[...row.cells].forEach((cell,i)=>cell.dataset.label=labels[i] || ''));
  });
}
function matchesCustomer(m,filter){return !filter||(filter==='confirmed'?isPendingPayment(m):filter==='paid_pending'?m.renewal_status==='paid':filter==='today'?m.days_left===0:m.expiry_status===filter);}
function filteredCustomers() {
  const q=normalizeSearch(customerSearch);
  const rows=sortCustomers(state.members.filter(m=>normalizeSearch(`${m.email} ${m.customer_name} ${m.contact} ${m.note} ${m.family_name}`).includes(q)&&matchesCustomer(m,customerFilter)));
  return customerTable(pageRows(rows,'customers'))+pager(rows.length,'customers');
}
function todayOverview(){
  const groups=[['expired','Quá hạn','alert','red'],['today','Hết hạn hôm nay','calendar','amber'],['due_soon','Sắp hết hạn (2 ngày)','clock','blue'],['confirmed','Chờ thanh toán','wallet','violet']];
  const cards=groups.map(([filter,title,icon,tone])=>`<button class="card task-card task-${tone}" data-action="open-customer-filter" data-filter="${filter}"><span class="task-top"><span class="task-label">${title}</span><span class="task-icon">${uiIcon(icon)}</span></span><strong class="task-count">${state.members.filter(m=>matchesCustomer(m,filter)).length}</strong><span class="task-link">Xem danh sách ${uiIcon('arrow')}</span></button>`).join('');
  const urgent=sortCustomers(state.members.filter(m=>['expired','due_soon'].includes(m.expiry_status)||isPendingPayment(m)||m.renewal_status==='paid'));
  const products=state.other_products.filter(p=>['expired','due_soon'].includes(p.expiry_status));
  const issues=state.issues.filter(i=>i.status!=='done');
  return hero('KHÔNG GIAN LÀM VIỆC','Hôm nay cần xử lý',`Theo dõi khách, nhắc hạn và quản lý tài khoản — tất cả trong một nơi.`,btn('add-member','+ Thêm khách','primary')+'<a class="secondary link-button" href="#families">Quản lý Family</a>')+customerReportsNotice(lookupContext)+`<section class="dashboard-today" aria-label="Số liệu hôm nay"><div class="task-grid">${cards}</div></section>${followupCard(lookupContext)}${todoCard(lookupContext)}<section class="card dashboard-customers"><div class="section-heading table-heading"><div><h2>Khách cần xử lý <span class="section-count">${urgent.length}</span></h2><p>Ưu tiên theo hạn · Hiển thị tối đa 10 khách</p></div><a class="email-link section-link" href="#customers">Tất cả khách ${uiIcon('arrow')}</a></div>${urgent.length?customerTable(urgent.slice(0,10),true):empty('Đã xử lý xong việc hôm nay','Không có khách sắp hết hạn, quá hạn hoặc cần xử lý thanh toán.')}</section><div class="dashboard-grid"><section class="card attention-panel"><div class="section-heading"><h2>Trạng thái Family</h2><span class="panel-icon">${uiIcon('shield')}</span></div><div class="family-summary"><div><strong>${state.families.length}</strong><span>Family đang quản lý</span></div><div><strong>${state.members.length}</strong><span>Hồ sơ khách</span></div></div><a class="support-status ${issues.length?'has-issues':''}" href="#issues"><span>${uiIcon(issues.length?'alert':'check')} ${issues.length?issues.length+' lỗi cần hỗ trợ':'Không có lỗi đang chờ xử lý'}</span>${uiIcon('arrow')}</a>${(state.moves||[]).some(m=>m.effective_state==='failed')?`<a class="support-status has-issues" href="#lookup"><span>${uiIcon('alert')} ${(state.moves||[]).filter(m=>m.effective_state==='failed').length} khách báo không vào được nhóm mới</span>${uiIcon('arrow')}</a>`:''}</section><section class="card quick-panel"><h2>Truy cập nhanh</h2><p>Các công cụ thường dùng trong ngày</p><div class="quick-links"><a href="#vault"><span class="quick-icon">${uiIcon('shield')}</span><span><strong>Kho tài khoản</strong><small>Thông tin Family & mã 2FA</small></span>${uiIcon('arrow')}</a><a href="#statistics"><span class="quick-icon">${uiIcon('chart')}</span><span><strong>Thống kê</strong><small>Mua mới & gia hạn theo tháng</small></span>${uiIcon('arrow')}</a>${state.lookup_supported?`<a href="#lookup"><span class="quick-icon">${uiIcon('users')}</span><span><strong>Tra cứu khách</strong><small>Chuyển nhóm & link mời</small></span>${uiIcon('arrow')}</a>`:''}</div></section></div>`+(products.length?`<section class="card"><div class="section-heading"><h2>Sản phẩm cần nhắc hạn <span class="section-count">${products.length}</span></h2><a class="email-link" href="#products">Xem tất cả →</a></div>${otherProductTable(products.slice(0,5))}</section>`:'');
}
function modal(title, fields, handler, submit = 'Lưu') {
  $('#modal-title').textContent = title; $('#modal-fields').innerHTML = fields; $('#form-error').textContent = ''; $('#modal-form button[type=submit]').hidden = false; $('#modal-form button[type=submit]').textContent = submit; submitModal = handler; $('#modal').showModal(); syncAmountPresets();
}
// Số tiền có sẵn: chips under an amount field. Tap a chip to fill the field, + Lưu số đang nhập keeps the typed amount,
// × removes a chip (tap twice). The list lives on the server, so phone and computer share it.
// Sao lưu tự động qua Telegram (0.76.0): once a day the whole backup, encrypted with Mật khẩu sao lưu, goes to the
// Telegram chat of Thông báo Telegram. Set in Sao lưu / Chuyển dữ liệu.
const kbText=bytes=>Math.max(1,Math.round((Number(bytes)||0)/1024)).toLocaleString('vi-VN')+' KB';
const whenText=iso=>{const d=new Date(iso);return Number.isNaN(d.getTime())?'':new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',day:'2-digit',month:'2-digit',year:'numeric'}).format(d);};
function backupAutoStatus(b){
  if(!b)return '';
  const last=b.last_at?`Lần gửi gần nhất: <b>${escape(whenText(b.last_at))}</b> (${kbText(b.last_size)}).`:'Chưa gửi bản nào.';
  const failed=b.last_error&&(!b.last_at||b.last_error_at>b.last_at)?` <span class="bad">⚠ Lần gửi lúc ${escape(whenText(b.last_error_at))} bị lỗi: ${escape(b.last_error)}</span>`:'';
  return (b.enabled?`<span class="badge green">Đang bật</span> Mỗi ngày sau <b>${b.hour}h</b> gửi 1 file mã hóa lên Telegram. `:'<span class="badge">Chưa bật</span> ')+last+failed;
}
function backupAutoBox(){
  const b=state.backup_auto;if(!b)return '';
  return `<div class="backup-auto-box"><strong>Sao lưu tự động qua Telegram</strong><p class="backup-auto-status">${backupAutoStatus(b)}</p><button type="button" class="secondary tiny" data-action="backup-auto">${b.enabled?'Sửa sao lưu tự động':'Cài sao lưu tự động'}</button></div>`;
}
function openBackupAuto(){
  const b=state.backup_auto||{hour:2};
  const hours=Array.from({length:24},(_,h)=>`<option value="${h}"${h===b.hour?' selected':''}>${h} giờ${h<5?' sáng sớm':h<11?' sáng':h<13?' trưa':h<18?' chiều':' tối'}</option>`).join('');
  modal('Sao lưu tự động qua Telegram',`<p>Mỗi ngày web tự gửi <b>1 file sao lưu</b> (đủ dữ liệu như nút Tải file sao lưu) lên Telegram của bạn, <b>mã hóa bằng mật khẩu sao lưu</b>: ai có file mà không có mật khẩu cũng không mở được.</p>`
    +(b.telegram===false?'<p class="bad">Chưa bật thông báo Telegram: vào <a href="#lookup">Tra cứu &amp; chuyển nhóm</a> → Thông báo Telegram để kết nối bot trước.</p>':'')
    +`<label class="check-label backup-auto-switch"><input type="checkbox" role="switch" name="enabled"${b.enabled?' checked':''}> Bật sao lưu tự động</label>`
    +`<label for="backup-hour">Gửi mỗi ngày sau</label><select id="backup-hour" name="hour">${hours}</select>`
    +`<label for="backup-pass">Mật khẩu sao lưu${b.has_password?' <span class="subtext">(để trống nếu giữ mật khẩu cũ)</span>':''}</label><input id="backup-pass" name="password" type="password" minlength="8" maxlength="256" autocomplete="new-password"${b.has_password?'':' required'}>`
    +`<label for="backup-pass2">Nhập lại mật khẩu sao lưu</label><input id="backup-pass2" name="password2" type="password" maxlength="256" autocomplete="new-password">`
    +`<p class="subtext">Ít nhất 8 ký tự, nên khác mật khẩu Kho. Ghi lại ở chỗ an toàn ngoài Telegram: <b>quên mật khẩu là không mở được các file đã gửi.</b> Đổi mật khẩu chỉ áp dụng cho file gửi từ sau đó.</p>`
    +(b.runner==='visit'?`<p class="subtext">Trên hosting, file được gửi khi có người mở web sau giờ đã chọn (trang quản lý đang mở cũng tính). Muốn gửi đúng giờ kể cả khi không ai mở web: hPanel → <b>Cron Jobs</b> → thêm lệnh chạy <b>mỗi giờ</b>: <code class="backup-cron">php ${escape(b.cron||'family-private/cron.php')}</code></p>`:'')
    +`<p class="backup-auto-status">${backupAutoStatus(b)}</p><p><button type="button" class="secondary tiny" data-action="backup-auto-send"${b.has_password&&b.telegram!==false?'':' disabled'} title="Gửi 1 bản ngay bây giờ (dùng mật khẩu đã lưu)">Gửi ngay 1 bản</button></p>`,
    async data=>{
      const password=data.password||'';if(password!==(data.password2||''))throw new Error('Hai lần nhập mật khẩu sao lưu chưa giống nhau.');
      if(password&&[...password].length<8)throw new Error('Mật khẩu sao lưu cần ít nhất 8 ký tự.');
      const result=await post('backup-auto',{enabled:data.enabled==='on',hour:Number(data.hour),password});
      state.backup_auto=result.backup_auto;
      toast(result.backup_auto.enabled?`Đã bật: mỗi ngày sau ${result.backup_auto.hour}h gửi 1 file sao lưu mã hóa lên Telegram.`:'Đã lưu. Sao lưu tự động đang tắt.',6000);
    },'Lưu');
}
const amountText=n=>Number(n).toLocaleString('vi-VN');
function amountPresets(){
  const list=state.amount_presets||[];
  return `<div class="amount-presets" data-amount-presets>${list.map(n=>`<span class="amount-chip" data-amount="${n}"><button type="button" class="amount-pick" data-action="amount-pick" data-amount="${n}" aria-pressed="false">${amountText(n)}</button><button type="button" class="amount-remove" data-action="amount-remove" data-amount="${n}" aria-label="Xoá số ${amountText(n)}" title="Xoá số này (bấm 2 lần)">×</button></span>`).join('')}<button type="button" class="amount-save" data-action="amount-save" disabled>+ Lưu số đang nhập</button></div>`;
}
function syncAmountPresets(form=$('#modal-form')){
  const box=form?.querySelector('[data-amount-presets]'),field=form?.querySelector('[name=amount]');if(!box||!field)return;
  const value=Number(field.value),list=state.amount_presets||[];
  box.querySelectorAll('.amount-chip').forEach(chip=>{const on=field.value!==''&&Number(chip.dataset.amount)===value;chip.classList.toggle('is-active',on);chip.querySelector('.amount-pick').setAttribute('aria-pressed',String(on));});
  const save=box.querySelector('.amount-save');save.disabled=!(Number.isSafeInteger(value)&&value>0&&value<=1000000000)||list.includes(value)||list.length>=12;
  save.title=list.length>=12?'Đã đủ 12 số, xoá bớt một số để lưu số mới.':'';
}
let amountRemoveArmed=null;
async function amountPresetAction(action,button){
  const form=button.closest('form'),field=form?.querySelector('[name=amount]');if(!field)return;
  const amount=Number(button.dataset.amount),list=state.amount_presets||[];
  if(action==='amount-pick'){field.value=amount;field.dispatchEvent(new Event('input',{bubbles:true}));field.dispatchEvent(new Event('change',{bubbles:true}));return;}
  let next,done;
  if(action==='amount-save'){const value=Number(field.value);if(!(Number.isSafeInteger(value)&&value>0))return;next=[...list,value];done='Đã lưu số '+amountText(value)+'. Lần sau chỉ cần bấm.';}
  else if(action==='amount-remove'){
    const chip=button.closest('.amount-chip');
    if(amountRemoveArmed!==chip){form.querySelectorAll('.amount-chip.is-confirm').forEach(c=>c.classList.remove('is-confirm'));amountRemoveArmed=chip;chip.classList.add('is-confirm');button.setAttribute('aria-label','Bấm lần nữa để xoá số '+amountText(amount));setTimeout(()=>{if(amountRemoveArmed===chip){chip.classList.remove('is-confirm');button.setAttribute('aria-label','Xoá số '+amountText(amount));amountRemoveArmed=null;}},4000);return;}
    amountRemoveArmed=null;next=list.filter(n=>n!==amount);done='Đã xoá số '+amountText(amount)+'.';
  }else return;
  button.disabled=true;
  try{const result=await patch('amount-presets',{amounts:next});state.amount_presets=result.amounts;form.querySelectorAll('[data-amount-presets]').forEach(box=>{box.outerHTML=amountPresets();});syncAmountPresets(form);toast(done);}
  catch(error){button.disabled=false;toast(error.message);}
}
document.addEventListener('input',event=>{if(event.target.name==='amount'&&event.target.closest('#modal-form'))syncAmountPresets(event.target.closest('#modal-form'));});
// Bảo lưu hạn (0.70.0): tick, pick the freeze day (today by default), see the days kept; saving moves the customer to
// Khách lưu trữ (the slot in the Family is free) with those days, which never go down until Khôi phục.
// Family picker with search (0.70.0): name, owner mail and how many slots are taken; full Families can't be picked.
function familyPicker(selected){
  const rows=state.families.filter(f=>!f.archived_at).map(f=>{const used=state.members.filter(m=>m.family_id===f.id&&m.membership_status!=='invited').length;
    return `<label class="family-pick-row${used>=5?' is-full':''}" data-family-search="${escape((f.name+' '+f.manager_email).toLowerCase())}"><input type="radio" name="family_id" value="${f.id}"${f.id===Number(selected)&&used<5?' checked':''}${used>=5?' disabled':''}><span class="family-pick-name">${escape(f.name)}</span><span class="family-pick-mail">${escape(f.manager_email)}</span><span class="family-pick-slots">${used}/5</span></label>`;}).join('');
  return `<div class="form-field"><label for="family-pick-search">Family nhận khách</label><input id="family-pick-search" type="search" placeholder="Tìm tên Family hoặc mail chủ…" autocomplete="off" data-family-search-box><div class="family-pick">${rows||'<p class="subtext">Chưa có Family đang hoạt động.</p>'}</div></div>`;
}
document.addEventListener('input',event=>{const box=event.target.closest?.('[data-family-search-box]');if(!box)return;const q=box.value.trim().toLowerCase();for(const row of box.parentElement.querySelectorAll('[data-family-search]'))row.hidden=!!q&&!row.dataset.familySearch.includes(q);});
document.addEventListener('input',event=>{if(event.target.name!=='expires_at')return;const plus=event.target.closest('form')?.querySelector('[data-freeze-plus]');if(!plus||!plus.dataset.added)return;delete plus.dataset.added;plus.textContent='+ Cộng vào';$('#freeze-result').textContent='Hạn bạn nhập chưa gồm số ngày bảo lưu. Bấm + Cộng vào nếu muốn cộng thêm.';});
document.addEventListener('click',event=>{const plus=event.target.closest?.('[data-freeze-plus]');if(!plus)return;const form=plus.closest('form'),end=form.querySelector('[name=expires_at]'),start=form.querySelector('[name=joined_at]').value||state.today,days=Number(form.querySelector('[data-freeze-days]').value),line=$('#freeze-result');
  if(plus.dataset.added){end.value=dayAdd(end.value,-Number(plus.dataset.added));delete plus.dataset.added;plus.textContent='+ Cộng vào';line.textContent=`Đã bỏ cộng. Hạn: ${day(end.value)}.`;return;}
  if(!Number.isInteger(days)||days<0){line.textContent='Nhập số ngày từ 0 trở lên.';return;}
  end.value=dayAdd(end.value||start,days);plus.dataset.added=String(days);plus.textContent='↶ Bỏ cộng';line.innerHTML=`Đã cộng ${days} ngày bảo lưu. Hạn mới: <b>${day(end.value)}</b>.`;});
const dayDiff=(a,b)=>Math.round((Date.parse(b+'T00:00:00Z')-Date.parse(a+'T00:00:00Z'))/86400000);
const dayAdd=(a,n)=>new Date(Date.parse(a+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
function freezeFields(){
  return `<div class="freeze-box" data-freeze><label class="freeze-toggle"><input type="checkbox" role="switch" data-freeze-toggle> <span>Bảo lưu hạn</span></label>`
    +`<div class="freeze-date" hidden>`+input('frozen_at','Ngày bảo lưu','date',state.today,false,`max="${state.today}" disabled`)+'</div><p class="subtext" id="freeze-preview"></p></div>';
}
function updateFreezePreview(){const box=document.querySelector('#modal [data-freeze]');if(!box)return;
  const on=box.querySelector('[data-freeze-toggle]').checked,field=box.querySelector('[name=frozen_at]'),expires=box.closest('form')?.querySelector('[name=expires_at]')?.value,line=$('#freeze-preview');
  box.querySelector('.freeze-date').hidden=!on;field.disabled=!on;if(on&&!field.value)field.value=state.today;
  if(!on){line.textContent='';return;}if(!expires){line.innerHTML='<span class="bad">Cần có Ngày hết hạn để bảo lưu.</span>';return;}
  const kept=dayDiff(field.value||state.today,expires);
  line.innerHTML=kept<0?'<span class="bad">Khách đã hết hạn trước ngày này, không bảo lưu được.</span>':`Còn <b>${kept} ngày</b> (từ ${day(field.value)} đến hạn ${day(expires)}). Lưu xong, khách rời Family này (trống 1 slot) và nằm trong <b>Khách lưu trữ</b>, giữ nguyên ${kept} ngày cho tới khi Khôi phục.`;}
document.addEventListener('change',event=>{if(event.target.closest?.('#modal [data-freeze]')||event.target.name==='expires_at')updateFreezePreview();});
document.addEventListener('input',event=>{if(event.target.name==='frozen_at')updateFreezePreview();});
function memberFields(m = {}) {
  return '<div data-purchase-form>'+input('email', 'Email khách', 'email', m.email, true, 'maxlength="254"') + input('customer_name', 'Tên khách', 'text', m.customer_name, false, 'maxlength="200"') + input('contact', 'Liên hệ (điện thoại / Zalo)', 'text', m.contact, false, 'maxlength="1000"') + select('plan_months', 'Gói mua', planOptions(m.plan_months,true), m.plan_months || 0) + '<div class="form-grid">' + input('joined_at', 'Ngày mua', 'date', m.joined_at ?? state.today) + input('expires_at', 'Ngày hết hạn', 'date', m.expires_at) + '</div>' + (m.id ? freezeFields() : '') + select('payment_status', 'Thanh toán', payments, m.payment_status || 'unpaid') + input('amount', 'Số tiền đã ghi nhận (VND)', 'number', m.amount || 0, false, 'min="0" max="1000000000" step="1"') + amountPresets() + noteField(m.note) + select('membership_status','Trạng thái thành viên',memberships,m.membership_status || 'unknown') + '<p>Chọn Mua mới để lưu lượt mua đầu theo Ngày mua. Lịch sử này được giữ khi đổi trạng thái hoặc gia hạn.</p>' + '<p>Để lưu tiền và lịch sử gia hạn, dùng nút Gia hạn rồi Xác nhận hạn mới. Sửa hồ sơ không tự thu tiền.</p></div>';
}
$('#modal-form').addEventListener('submit', async event => {
  event.preventDefault(); const submit = event.submitter; submit.disabled = true; submit.classList.add('is-busy'); submit.setAttribute('aria-busy', 'true'); // 0.73.0: spinner while saving
  try {const result=await submitModal(Object.fromEntries(new FormData(event.currentTarget)));$('#modal').close();await refresh(false);if(result?.route)location.hash=result.route;draw();if(typeof result?.after==='function')result.after();}
  catch (error) { $('#form-error').textContent = error.message; }
  finally { submit.disabled = false; submit.classList.remove('is-busy'); submit.removeAttribute('aria-busy'); }
});
$('#close-modal').onclick = $('#cancel-modal').onclick = () => $('#modal').close();
for (const eventName of ['input','change']) document.addEventListener(eventName,event=>{
  // Text searches already render on input; rendering again on blur removes a clicked row button.
  if(eventName==='change'&&event.target.tagName!=='SELECT')return;
  if(event.target.id==='family-filter'){listPages.families=1;familyFilter=event.target.value;$('#family-table').innerHTML=familyTable();labelTables();return;}
  if(event.target.id==='family-search'){listPages.families=1;familySearch=event.target.value;$('#family-table').innerHTML=familyTable();labelTables();return;}
  if(event.target.id==='issue-search'){issueSearch=event.target.value;$('#issue-board').innerHTML=issueBoard();return;}
  if(event.target.id==='journal-category'){if(eventName!=='change')return;journalCategory=event.target.value;journalPage=1;clearTimeout(journalTimer);loadJournal();return;}
  if(event.target.id==='journal-search'){journalSearch=event.target.value;journalPage=1;++journalToken;$('#journal-list').innerHTML='<p>Đang tìm nhật ký…</p>';clearTimeout(journalTimer);journalTimer=setTimeout(loadJournal,250);return;}
  if (event.target.id==='product-search' || event.target.id==='product-filter') { listPages.products=1; if(event.target.id==='product-search')productSearch=event.target.value;else productFilter=event.target.value;$('#product-table').innerHTML=filteredProducts();labelTables();return;}
  if (event.target.id==='customer-search') customerSearch=event.target.value;
  else if (event.target.id==='customer-filter') customerFilter=event.target.value;
  else return;
  listPages.customers=1;
  $('#customer-table').innerHTML=filteredCustomers();
  labelTables();
});
document.addEventListener('click', async event => {
  const button = event.target.closest('[data-action]'); if (!button) return;
  const { action, id, kind, email } = button.dataset;
  try {
    if(action.startsWith('followup-')){await followupAction(lookupContext,action,button);return;}
    if(await handleLookupAction(lookupContext,action,button))return;
    if(action.startsWith('amount-')){await amountPresetAction(action,button);return;}
    if(action.startsWith('trial-archive-')){trialArchiveAction(action,button,{toast,modal,redraw:draw});return;}
    if(action==='history-edit'||action==='history-delete'){historyAction(action,kind,Number(id));return;}
    if(action==='import-products-sheet'){openProductImport({api,refresh:()=>refresh(),toast});return;}else if(action==='issue-reorder'){await nudgeIssue(Number(id),button.dataset.direction);return;}else if(action==='issue-order-reset'){await saveIssueOrder(button.dataset.status,null,true);return;}else if(action==='copy-info'){await copyInfo(button);return;}else if(action==='archived-pass-eye'||action==='archived-pass-copy'||action==='archived-code-copy'){await archivedAction(action,Number(id));return;}else if(action==='view-family-issue'){showFamilyIssue(Number(id));return;}else if(action==='report-family'){
      if(!state.families.length)return toast('Tạo Family trước khi báo lỗi.');
      if(id&&openFamilyIssue(Number(id))){showFamilyIssue(Number(id));return;}
      const available=state.families.filter(f=>!openFamilyIssue(f.id));
      if(!available.length)return toast('Các Family đều đã có case đang chờ hoặc đang fix. Mở case hiện có để xử lý.');
      modal('Báo lỗi Family',select('family_id','Family',Object.fromEntries(available.map(f=>[f.id,f.name+' · '+f.manager_email])),id||available[0].id)+select('issue_target','Mail gặp lỗi',{},'')+input('subject_email','Email được báo lỗi','email','',false,'readonly')+'<div class="form-grid">'+input('trial_date','Ngày trial trong Family','date','',false,'readonly')+input('reported_on','Ngày lỗi (ngày báo lỗi)','date',state.today,false,'readonly')+'</div><p id="issue-usage-preview"></p><p class="subtext">Báo lỗi mail quản lý sẽ tự đặt Family thành <strong>Bị quét</strong> để khách thấy trên trang tra cứu. Khi case chuyển sang Đã fix, Family tự về <strong>Đang hoạt động</strong>.</p>'+input('title','Nội dung lỗi (không bắt buộc)','text','',false,'maxlength="200" placeholder="Bị quét"')+'<p class="subtext">Để trống thì web ghi là Bị quét.</p>'+noteField(''),async data=>{const [type,targetId]=data.issue_target.split(':');const created=await post('issues',{family_id:Number(data.family_id),target_type:type,target_id:Number(targetId),title:data.title,note:data.note});focusedIssueId=created.id;issueSearch='';location.hash='issues';toast('Đã đưa mail vào Chờ fix.');},'Báo lỗi');updateIssueTargets();
    }else if(action==='issue-complete'){
      const issue=state.issues.find(i=>i.id===Number(id));completeIssue(issue);
    }else if(action==='issue-title-edit'){
      // ✎ next to the issue title (0.66.1): only the title and the note, the status stays as it is.
      const issue=state.issues.find(i=>i.id===Number(id));if(!issue)return;modal('Sửa nội dung lỗi',`<p>${escape(issue.subject_email)} · ${escape(issue.family_name)}</p>`+input('title','Nội dung lỗi','text',issue.title,true,'maxlength="200" placeholder="Bị quét"')+noteField(issue.note),async data=>{await patch('issues/'+issue.id,{title:data.title,note:data.note,revision:issue.revision,expected_created_at:issue.created_at});toast('Đã lưu nội dung lỗi.');});
      setTimeout(()=>{const field=$('#modal-fields [name=title]');field?.focus();field?.select();},0);
    }else if(action==='issue-edit'){
      const issue=state.issues.find(i=>i.id===Number(id));modal('Sửa lỗi',`<p>${escape(issue.subject_email)} · ${escape(issue.family_name)}</p>`+input('title','Nội dung lỗi','text',issue.title,false,'maxlength="200" placeholder="Bị quét"')+noteField(issue.note)+select('status','Trạng thái lỗi',issueStatuses,issue.status)+completionFields(issue),async data=>{const result=await patch('issues/'+issue.id,issuePayload(issue,data));if(data.resolution==='replace'){listPages.families=1;familySearch='';customerSearch='';}toast('Đã lưu lỗi.');if(data.status==='done'&&data.resolution==='replace')return afterOwnerChange(issue,result);});updateCompletionFields();
    }else if(action==='issue-delete'){
      const issue=state.issues.find(i=>i.id===Number(id));if(!issue)return;
      const open=issue.status!=='done',owner=open&&issue.target_type==='manager';
      modal(open?'Xóa case lỗi này?':'Xóa case đã fix?',`<p>${escape(issue.subject_email)} · ${escape(issue.title)}</p><p>Chỉ xóa thẻ lỗi khỏi bảng Fix lỗi. Hồ sơ trong Family được giữ; nhật ký vẫn lưu case này.</p>${owner?`<p>Family <strong>${escape(issue.family_name)}</strong> sẽ về trạng thái <strong>Hoạt động</strong> (dùng khi báo nhầm).</p>`:''}`,async()=>{await api('issues/'+issue.id,{method:'DELETE',body:JSON.stringify({revision:issue.revision,expected_created_at:issue.created_at})});toast(open?'Đã xóa case lỗi.':'Đã xóa case đã fix.');},'Xóa case');
    }else if(action==='journal-undo'){
      // Hoàn tác (0.68.0): the server checks the rows still look as this action left them, and refuses otherwise.
      const row=button.closest('tr'),what=row?.querySelector('.journal-message')?.innerHTML||'';
      modal('Hoàn tác thao tác này?',`<div class="journal-undo-preview">${what}</div><p>Dữ liệu sẽ về như trước thao tác này. Nếu sau đó bạn đã sửa tiếp các dòng này, web sẽ báo và không đổi gì. Lần hoàn tác cũng được ghi vào Nhật ký.</p>`,async()=>{const result=await post('journal/audit/'+id+'/undo',{});toast(`Đã hoàn tác «${result.action}».`);},'Hoàn tác');
    }else if(action==='journal-details'){
      const entry=await api('journal/'+kind+'/'+id);modal('Chi tiết nhật ký',journalDetails(entry),async()=>{},'Đóng');
    }else if(action==='journal-page'){
      journalPage=Number(button.dataset.page);loadJournal();
    }else if (action==='backup') {
      modal('Sao lưu / Chuyển dữ liệu','<p>File sao lưu giữ khách, Family, Contact, sản phẩm khác, lịch sử gia hạn, khách lưu trữ, ngày trial, case lỗi, nhật ký và Kho tài khoản ở dạng mã hóa.</p><p>Để mở kho sau khôi phục, dùng lại mật khẩu kho đã đặt.</p><p><a class="primary link-button" href="/api/backup" download>Tải file sao lưu</a></p>'+backupAutoBox()+'<label for="backup-file">Khôi phục vào ứng dụng đang trống</label><input id="backup-file" type="file" accept=".json,application/json"><label for="backup-password">Mật khẩu sao lưu <span class="subtext">(chỉ cần khi file đã mã hóa: file sao lưu tự động gửi từ Telegram)</span></label><input id="backup-password" type="password" autocomplete="off" maxlength="256"><p>Để chuyển lên hosting: tải file từ máy tính, mở địa chỉ hosting rồi chọn file tại đây. Bản khôi phục chỉ nhận vào ứng dụng đang trống.</p>',async()=>{const file=$('#backup-file').files[0];if (!file) throw new Error('Chọn file sao lưu .json để khôi phục, hoặc nhấn Hủy sau khi tải sao lưu.');if (file.size>32000000) throw new Error('File quá lớn (tối đa 32 MB).');let data;try {data=JSON.parse(await file.text());} catch {throw new Error('File JSON không hợp lệ.');}if(data?.format==='family-encrypted-backup'){const password=$('#backup-password').value;if(!password)throw new Error('File này đã mã hóa: nhập mật khẩu sao lưu.');data={...data,password};}const result=await post('restore',data);toast(`Đã khôi phục ${result.customers} khách, ${result.families} Family và ${result.other_products} sản phẩm khác.`);},'Khôi phục dữ liệu');
    }else if(action==='backup-auto'){
      openBackupAuto();
    }else if(action==='backup-auto-send'){
      button.classList.add('is-busy');button.disabled=true;
      try{const result=await post('backup-auto/send',{});state.backup_auto=result.backup_auto;toast(`Đã gửi file sao lưu mã hóa (${kbText(result.size)}) lên Telegram. Mở Telegram để xem.`,6000);const line=$('#modal-fields .backup-auto-status');if(line)line.innerHTML=backupAutoStatus(result.backup_auto);}
      catch(error){toast(error.message,8000);}
      finally{button.classList.remove('is-busy');button.disabled=false;}
    } else if (action==='close-access') {
      await unmountVault(true);await post('access/close',{});location.replace('/access');
    } else if(action==='transfer-members'){
      // Chuyển Family (0.41.0): from the Family page, one or more of its customers to another Family in one step.
      const source=state.families.find(f=>f.id===Number(id));if(!source)return toast('Family đã thay đổi. Tải lại trang.');
      const list=sortCustomers(state.members.filter(m=>m.family_id===source.id));
      if(!list.length)return toast('Family này chưa có khách để chuyển.');
      if(!state.families.some(f=>f.id!==source.id))return toast('Thêm một Family khác trước khi chuyển khách.');
      const items=list.map(m=>`<li><label class="pick-item"><input type="checkbox" name="member-${m.id}" value="1" data-transfer-pick${list.length===1?' checked':''}><span class="pick-mail">${escape(m.email)}</span><span class="pick-meta">${[m.customer_name&&escape(m.customer_name),m.plan_months?m.plan_months+' tháng':'',m.expires_at?'hết hạn '+day(m.expires_at):'',m.membership_status==='invited'?'chưa vào':''].filter(Boolean).join(' · ')||'—'}</span></label></li>`).join('');
      modal('Chuyển Family',`<p>Đang ở: <strong>${escape(source.name)}</strong> · ${escape(source.manager_email)}</p><p class="subtext">Chọn một hoặc nhiều mail để chuyển sang Family khác.</p>`
        +(list.length>1?`<label class="check-label pick-all"><input type="checkbox" data-transfer-all> Chọn tất cả (${list.length})</label>`:'')+`<ul class="pick-list transfer-pick-list">${items}</ul>`
        +`<div id="transfer-family-fields" data-source-family="${source.id}">`+input('transfer_search','Tìm mail chủ Family','search','',false,'placeholder="Nhập mail chủ Family hoặc tên nhóm…" maxlength="254" autocomplete="off"')+select('family_id','Family nhận khách',{},'')+'<p id="transfer-family-preview"></p></div><p>Giữ nguyên gói, ngày mua/hạn, Contact, thanh toán và lịch sử gia hạn. Case Fix lỗi gắn với mail khách sẽ được xóa khỏi bảng. Nhật ký lưu Family cũ/mới và dữ liệu case trước khi xóa.</p>',async data=>{
        const picked=new Set(Object.keys(data).filter(key=>key.startsWith('member-')).map(key=>Number(key.slice(7))));
        if(!picked.size)throw Error('Chọn ít nhất một mail để chuyển.');
        const rows=state.members.filter(m=>picked.has(m.id)&&m.family_id===source.id);
        if(rows.length!==picked.size)throw Error('Hồ sơ khách đã thay đổi. Đóng hộp thoại, tải lại rồi thử lại.');
        const family=state.families.find(f=>f.id===Number(data.family_id));if(!family)throw Error('Chọn Family nhận khách.');
        const result=await post('members/transfer',{family_id:family.id,expected_manager_email:family.manager_email,source_family_id:source.id,members:rows.map(m=>({id:m.id,revision:m.renewal_revision,expected_email:m.email}))});
        familySearch='';toast(result.moved.length===1?'Đã chuyển '+result.moved[0]+' sang '+result.family_name+'.':`Đã chuyển ${result.moved.length} khách sang ${result.family_name}.`);return {route:'family/'+result.family_id};
      },'Chuyển Family');$('#transfer-family-fields [name=family_id]').required=true;transferPicks();
    } else if (action === 'product-remind') {
      const m = state.other_products.find(p=>p.id===Number(id));
      const text = `Chào ${m.customer_name || 'bạn'}, gói ${m.product || products[m.service]} của tài khoản ${m.email} sẽ hết hạn vào ${day(m.expires_at)}${m.days_left < 0 ? ' (đã quá hạn)' : m.days_left === 0 ? ' (hôm nay)' : ` (còn ${m.days_left} ngày)`}. Bạn có muốn gia hạn tiếp không? Nếu có, nhắn mình để xác nhận gói và thanh toán nhé. Cảm ơn bạn!`;
      modal('Mẫu tin nhắc hạn', '<label for="reminder-text">Nội dung gửi khách</label><textarea id="reminder-text" rows="7">'+escape(text)+'</textarea><p>Liên hệ: '+escape(m.contact || 'Chưa có thông tin liên hệ')+'</p><p>Chọn Sao chép rồi tự gửi qua Zalo/Facebook. Ứng dụng không gửi tin thay bạn.</p>', async () => { const message = $('#reminder-text').value; try { await navigator.clipboard.writeText(message); toast('Đã sao chép mẫu tin. Bạn có thể dán để gửi khách.'); } catch { $('#reminder-text').select(); throw new Error('Không sao chép tự động được. Chọn nội dung trong ô rồi dùng chức năng Sao chép của thiết bị.'); } }, 'Sao chép');
    } else if (action==='add-product' || action==='edit-product') {
      const p=action==='edit-product' ? state.other_products.find(p=>p.id===Number(id)) : null;
      const choices=Object.fromEntries([...new Set(['Netflix','Spotify','Google One','ChatGPT','Khác',...(p ? [p.product] : [])])].map(value=>[value,value]));
      const customerChoices={'':'Nhập khách riêng',...Object.fromEntries(state.members.map(m=>[m.id,(m.customer_name||m.email)+' · '+m.email]))};
      modal(p ? 'Sửa sản phẩm đã bán' : 'Thêm sản phẩm đã bán','<div data-purchase-form>'+select('product','Sản phẩm',choices,p?.product||'Netflix')+input('custom_product','Tên sản phẩm khác (khi chọn Khác)','text','',false,'maxlength="100"')+input('purchase_source','Nguồn mua','text',p?.purchase_source||'',false,'maxlength="200" placeholder="Tên nhà cung cấp, cửa hàng hoặc nơi mua…"')+select('existing_customer','Lấy thông tin khách Family (không bắt buộc)',customerChoices,'')+input('customer_name','Tên khách','text',p?.customer_name,false,'maxlength="200"')+input('email','Email khách','email',p?.email,false,'maxlength="254"')+input('contact','Contact (Facebook / Zalo / liên hệ)','text',p?.contact,false,'maxlength="1000"')+select('plan_months','Gói mua',planOptions(p?.plan_months,true),p?.plan_months||0)+input('joined_at','Ngày mua','date',p?.joined_at??state.today)+input('expires_at','Ngày hết hạn','date',p?.expires_at)+select('payment_status','Thanh toán',payments,p?.payment_status||'unknown')+input('amount','Số tiền (VND)','number',p?.amount||0,false,'min="0" max="1000000000" step="1"')+noteField(p?.note)+'<p>Để trống ngày hết hạn nếu sản phẩm không có hạn. Còn 2 ngày hoặc đã quá hạn sẽ hiện ở Tổng quan.</p></div>',async data=>{const payload={...data,product:data.product==='Khác' ? data.custom_product : data.product};await(p ? patch('other-products/'+id,payload) : post('other-products',payload));toast('Đã lưu sản phẩm đã bán.');});
    } else if (action==='delete-product') {
      const p=state.other_products.find(p=>p.id===Number(id));modal('Chuyển sản phẩm vào lưu trữ?',`<p><strong>${escape(p.product)}</strong> · ${escape(p.customer_name||p.email)}</p><p>Hồ sơ sẽ về Khách lưu trữ. Tên, email, Contact, gói, ngày mua/hạn, thanh toán và ghi chú được giữ để khôi phục.</p>`,async()=>{await api('other-products/'+id,{method:'DELETE'});toast('Đã chuyển sản phẩm vào Khách lưu trữ.');return {route:'archives'};},'Chuyển vào lưu trữ');
    } else if (action === 'archive-details') {
      const a=state.archives.find(a=>a.id===Number(id)),m=a.member,isProduct=a.record_type==='other_product';const history=isProduct?[]:(await api('archives/'+id+'/history')).history;
      modal(isProduct?'Dữ liệu sản phẩm lưu trữ':'Dữ liệu khách lưu trữ',customerInfo(m,false)+(isProduct?`<p>Sản phẩm: ${escape(m.product)}</p>`:'')+`<p>Gói: ${m.plan_months?m.plan_months+' tháng':'Chưa đặt'} · Ngày mua ${day(m.joined_at)} · Hạn ${day(m.expires_at)}</p><p>Thanh toán: ${payments[m.payment_status]} · ${Number(m.amount).toLocaleString('vi-VN')}\u00a0₫</p><p>Ghi chú: ${escape(m.note)}</p>`+(isProduct?'':`<p>Gia hạn: ${renewalLabels[m.renewal_status]} · ${escape(m.renewal_note)}</p><h2>Lịch sử gia hạn</h2>`+(history.map(h=>`<div class="list-item">${day(h.old_expires_at)} → ${day(h.new_expires_at)}<p>${Number(h.amount).toLocaleString('vi-VN')}\u00a0₫ · ${escape(h.created_by)} · ${date(h.created_at)}</p></div>`).join('')||'<p>Chưa có lần đã xác nhận.</p>')),async()=>{},'Đóng');
    } else if(action==='archive-delete'){
      const a=state.archives.find(a=>a.id===Number(id));if(!a)return toast('Hồ sơ không còn trong danh sách. Tải lại trang.');
      modal('Xóa hồ sơ khỏi lưu trữ?',`<p><strong>${escape(a.customer_name||a.email)}</strong></p><p>${escape(a.email)} · ${escape(a.record_type==='other_product'?a.member.product:a.family_name)}</p><p>Hồ sơ này sẽ bị xóa khỏi Khách lưu trữ và không còn khôi phục bằng nút Khôi phục. Nhật ký giữ dữ liệu trước khi xóa; lịch sử gia hạn vẫn được giữ.</p>`,async()=>{await api('archives/'+a.id,{method:'DELETE',body:JSON.stringify({expected_archived_at:a.archived_at,expected_email:a.email})});toast('Đã xóa hồ sơ khỏi Khách lưu trữ.');},'Xóa khỏi lưu trữ');
    } else if (action === 'archive-restore') {
      const a=state.archives.find(a=>a.id===Number(id));
      if(a.record_type==='other_product'){modal('Khôi phục sản phẩm đã bán',`<p><strong>${escape(a.member.product)}</strong> · ${escape(a.customer_name||a.email)}</p><p>Hồ sơ sẽ trở lại Sản phẩm khác, giữ nguyên Contact, gói, ngày mua/hạn, thanh toán và ghi chú.</p>`,async()=>{await post('archives/'+id+'/restore',{});toast('Đã khôi phục sản phẩm và thông tin khách.');return {route:'products'};},'Khôi phục');return;}
      if (!state.families.length) return toast('Tạo hồ sơ Family trước khi khôi phục khách.');
      // Khôi phục (0.70.0): pick the Family from a searchable list; a customer back from Bảo lưu also gets new dates,
      // with the days kept added only when «+ Cộng vào» is pressed.
      const frozen=a.member.frozen_at,kept=Number(a.member.frozen_days)||0;
      const intro=frozen?`<p><strong>${escape(a.email)}</strong> đang bảo lưu, giữ <b>${kept} ngày</b> (từ ${day(a.member.frozen_at)}). Nhập hạn mới rồi chọn Family.</p>`
        +'<div class="form-grid">'+input('joined_at','Ngày mua','date',state.today,true)+input('expires_at','Ngày hết hạn','date',dayAdd(state.today,kept),true)+'</div>'
        +`<div class="freeze-add" data-freeze-add><span>Bảo lưu</span><input type="number" min="0" max="3650" step="1" value="${kept}" data-freeze-days aria-label="Số ngày bảo lưu"><span>ngày, cộng vào?</span><button type="button" class="secondary tiny" data-freeze-plus data-added="${kept}">↶ Bỏ cộng</button></div><p class="subtext" id="freeze-result">Hạn đã gồm ${kept} ngày bảo lưu (hôm nay + ${kept} ngày). Sửa ngày tự do; nhập hạn mới thì bấm + Cộng vào để cộng thêm.</p>`
        :`<p>${escape(a.email)} sẽ trở lại danh sách hoạt động. Hạn cũ, thanh toán và lịch sử được giữ. Khách đã chọn Không gia hạn sẽ trở về Chưa nhắc.</p>`;
      modal(frozen?'Bỏ bảo lưu · khôi phục khách':'Khôi phục khách',intro+familyPicker(a.member.family_id),async data=>{if(!data.family_id)throw new Error('Chọn Family nhận khách.');await post('archives/'+id+'/restore',data);toast(frozen?'Đã bỏ bảo lưu và khôi phục khách.':'Đã khôi phục khách và lịch sử.');},'Khôi phục');
    } else if(action==='family-archive-delete'){
      const f=state.archived_families.find(f=>f.id===Number(id));if(!f)return toast('Family không còn trong danh sách. Tải lại trang.');
      modal('Xóa Family khỏi lưu trữ?',`<p><strong>${escape(f.name)}</strong> · ${escape(f.manager_email)}</p><p>Chỉ xóa hồ sơ Family. ${f.customers} khách còn lưu trữ được giữ để khôi phục riêng vào Family khác. Lịch sử gia hạn và nhật ký vẫn được giữ.</p>`,async()=>{const result=await api('archived-families/'+f.id,{method:'DELETE',body:JSON.stringify({expected_archived_at:f.archived_at,expected_created_at:f.created_at,expected_manager_email:f.manager_email})});toast('Đã xóa Family; giữ '+result.kept_customers+' khách trong lưu trữ.');},'Xóa Family');
    } else if(action==='family-archive-restore'){
      const f=state.archived_families.find(f=>f.id===Number(id));modal('Khôi phục Family',`<p>${escape(f.name)} · ${escape(f.manager_email)}</p><p>Khôi phục hồ sơ Family, ngày trial, ghi chú và ${f.customers} khách còn lưu trữ cùng Family.</p>`,async()=>{await post('archived-families/'+id+'/restore',{});toast('Đã khôi phục Family và khách.');return {route:'family/'+id};},'Khôi phục');
    } else if (['add-family','edit-family'].includes(action)) {
      const f=action==='edit-family' ? state.families.find(f=>f.id===Number(id)) : null;
      modal(f ? 'Sửa Family' : 'Thêm Family',input('name','Tên Family','text',f?.name,true,'maxlength="200"')+input('manager_email','Email quản lý Family','email',f?.manager_email,true,'maxlength="254"')+(f?'<p>Đổi email quản lý sẽ ngắt liên kết thông tin Kho của mail cũ. Mail mới không dùng lại mật khẩu hoặc 2FA cũ; bạn có thể bổ sung sau trong Kho.</p>':'')+input('trial_date','Ngày trial','date',f?.trial_date||'')+'<p>Nhập ngày bắt đầu trial của mail quản lý. Khi báo lỗi, ứng dụng lưu ngày này để tính số ngày đã sử dụng.</p>'+noteField(f?.note)+(f?bonusField(f):'')+(!f&&state.lookup_supported?inviteMailFields(lookupContext):''),async data=>{
        const {invite_count,...family}=data;
        if(f){if(Number(family.bonus_days)>0&&family.bonus_member_ids==='')throw new Error('Chọn ít nhất một khách để bù ngày, hoặc để số ngày là 0.');if(!Number(family.bonus_days))delete family.bonus_member_ids;const result=await patch('families/'+id,{...family,service:f.service});toast(result?.compensated?`Đã lưu Family. Đã bù ${result.bonus_days} ngày cho ${result.compensated} khách.`:'Đã lưu Family.',result?.compensated?6000:undefined);return;}
        const created=await post('families',{...family,service:'youtube'});toast('Đã lưu Family.');
        if(!Number(invite_count))return;
        // The Family exists now; a failed address batch is reported without losing it.
        try{const result=await createInviteMails(lookupContext,created.id,invite_count);return {route:'family/'+created.id,after:()=>showInviteMails(lookupContext,result)};}
        catch(error){toast('Đã tạo Family, chưa tạo được mail mời: '+error.message,10000);return {route:'family/'+created.id};}
      });
    } else if (action==='add-member') {
      if (!state.families.length) return toast('Thêm Family trước, rồi thêm khách vào nhóm.');
      const familyField=id ? '' : select('family_id','Family nhận khách',Object.fromEntries(state.families.map(f=>[f.id,f.name+' · '+f.manager_email])),state.families[0].id);
      const waitingLink=id&&((state.invite_mails||[]).some(m=>m.family_id===Number(id)&&m.auto_assign>0));
      modal('Thêm khách',familyField+(waitingLink?'<p class="notice">Family này có link mời đang chờ giao. Chọn trạng thái <strong>Mua mới</strong> để khách tự nhận link đó (hiện ngay trên trang tra cứu).</p>':'')+memberFields(),async data=>{const added=await post('members',{...data,family_id:Number(id||data.family_id)});toast(added.assigned?.length?`Đã thêm khách và gán link ${added.assigned.map(a=>a.label).join(', ')}.`:'Đã thêm khách.');});
    }
    else if (action === 'edit-member') {
      const m = state.members.find(m => m.id === Number(id)); modal('Sửa khách / Gia hạn', memberFields(m), async data => { const result=await patch('members/' + id, data); toast(result?.frozen?`Đã bảo lưu: khách sang Khách lưu trữ, giữ ${result.frozen_days} ngày.`:'Đã cập nhật khách và hạn sử dụng.',result?.frozen?6000:undefined); });
    } else if (action === 'renewal-status') {
      const m = state.members.find(m => m.id === Number(id));
      const pending=paymentPending(m);
      modal((pending?'Thu tiền · ':'Gia hạn · ') + (m.customer_name || m.email), `<div id="renewal-form" data-expiry="${escape(m.expires_at)}" data-receipt-status="${escape(m.renewal_status)}" data-receipt-date="${escape(m.renewal_paid_at)}" data-customer="${escape(m.customer_name || m.email)}">` + (pending?paymentModeFields(m):'') + `<div data-renew-mode="renewal"${pending?' hidden':''}>` + select('status', 'Trạng thái gia hạn', renewalLabels, m.renewal_status === 'not_contacted' ? 'paid' : m.renewal_status) + '</div>' + input('amount', pending?'Số tiền đã nhận (VND)':'Số tiền đã nhận cho lần gia hạn (VND)', 'number', pending?(m.amount||''):m.renewal_amount, false, 'min="0" max="1000000000" step="1"') + amountPresets() + `<div data-renew-mode="renewal"${pending?' hidden':''}>` + input('paid_at', 'Ngày nhận tiền gia hạn', 'date', renewalReceiptDate(m,m.renewal_status==='not_contacted'?'paid':m.renewal_status), false, `max="${localToday()}"`) + '<p id="renewal-receipt-note" class="subtext"></p>' + select('plan_months', 'Gói gia hạn', planOptions(m.plan_months), m.plan_months || 1) + '<label class="check-label"><input type="checkbox" role="switch" name="apply_now" id="renewal-auto" checked> Tự cập nhật ngày mua và hạn khi đã thanh toán đủ</label><p id="renewal-date-preview"></p><label for="renewal-note">Ghi chú gia hạn</label><textarea id="renewal-note" name="note" maxlength="1000">' + escape(m.renewal_note) + '</textarea><p>Chờ tiền hoặc trả một phần chưa đổi ngày. Kỳ mới luôn nối từ ngày hết hạn cũ, kể cả trả muộn. Ngày nhận tiền được lưu riêng. Chọn Không gia hạn sẽ chuyển khách vào Khách lưu trữ ngay.</p></div></div>', async data => { if(data.mode==='payment'){await post('members/'+id+'/payment',{revision:m.renewal_revision,amount:Number(data.amount),payment_status:data.payment_status});toast('Đã ghi nhận tiền kỳ hiện tại; hạn giữ nguyên.');return;} const result = await patch('members/' + id + '/renewal', { ...data, revision:m.renewal_revision, apply_now:data.apply_now === 'on' && data.status === 'paid' }); if(result.archived){toast('Đã chuyển khách vào Khách lưu trữ.');return {route:'archives'};}toast(result.applied ? 'Đã gia hạn: ngày mua và ngày hết hạn đã cập nhật.' : 'Đã lưu trạng thái gia hạn; ngày chưa thay đổi.'); }, pending?'Lưu tiền kỳ này':'Lưu gia hạn');
      updateRenewalReceiptInput();updateRenewalPreview();
    } else if (action === 'renewal-apply') {
      const m = state.members.find(m => m.id === Number(id));
      modal('Xác nhận gia hạn', `<div id="renewal-form" data-expiry="${escape(m.expires_at)}" data-paid="${escape(m.renewal_paid_at)}"><p>Khách: ${escape(m.customer_name || m.email)}<br>Hạn hiện tại: ${day(m.expires_at)}<br>Ngày nhận tiền: ${day(m.renewal_paid_at)}<br>Tiền gia hạn đã ghi nhận: ${Number(m.renewal_amount).toLocaleString('vi-VN')}\u00a0₫.</p>` + select('plan_months', 'Gói gia hạn', planOptions(m.plan_months), m.plan_months || 1) + '<p id="renewal-date-preview"></p><p>Hạn mới được tự tính theo gói. Xác nhận cập nhật ngày mua, hạn và lưu lịch sử; </p></div>', async data => { await post('members/' + id + '/renewal/apply', { ...data,revision:m.renewal_revision }); toast('Đã cập nhật ngày mua, hạn mới và lưu lịch sử.'); }, 'Xác nhận gia hạn');
      updateRenewalPreview();
    } else if (action === 'renewal-history') {
      const history = (await api('members/' + id + '/renewal-history')).history;
      modal('Lịch sử gia hạn', history.length ? history.map(h => `<div class="list-item"><strong>${day(h.old_expires_at)} → ${day(h.new_expires_at)}</strong><p>Ngày mua: ${day(h.old_purchase_at)} → ${day(h.new_purchase_at)}</p><p>${h.plan_months} tháng · ${Number(h.amount).toLocaleString('vi-VN')}\u00a0₫ · Nhận tiền ${day(h.paid_at)}</p><p>${escape(h.note)}</p><span class="subtext">${escape(h.created_by)} · ${date(h.created_at)}</span></div>`).join('') : '<p>Chưa có lần gia hạn đã xác nhận.</p>', async () => {}, 'Đóng');
    }
    else if (action.startsWith('delete-')) {
      const table = { 'delete-account': 'accounts', 'delete-family-record': 'families', 'delete-member': 'members' }[action];
      modal('Chuyển hồ sơ vào lưu trữ?', '<p>'+(table==='families'?'Family và toàn bộ khách trong nhóm':'Hồ sơ khách')+' sẽ về mục Khách lưu trữ. Dữ liệu và lịch sử được giữ để bạn khôi phục khi cần.</p>', async () => { await api(table + '/' + id, { method: 'DELETE' }); toast('Đã chuyển hồ sơ vào lưu trữ.');return {route:'archives'}; }, 'Chuyển vào lưu trữ');
    }
  } catch (error) { toast(error.message); }
});
window.addEventListener('scroll',()=>scrollPositions.set(visibleRoute,window.scrollY),{passive:true});
window.addEventListener('hashchange',()=>{visibleRoute=location.hash;draw();window.scrollTo(0,scrollPositions.get(visibleRoute)||0);});
window.addEventListener('pageshow',event=>{if(event.persisted)draw();});
// Every 10 seconds while the tab is in sight (a hidden tab waits, and catches up as soon as it shows again). The page is
// drawn again only when the data changed, or once a minute for what depends on the time.
let syncDrawn=Date.now(),syncPending=false;
async function sync() {
  if (document.hidden||document.querySelector('dialog[open],.more-actions[open],.header-more[open],.nav-more.open,.followup-busy')||draggedIssue!==null) return;
  try {syncPending=(await refresh(false))||syncPending;if ((syncPending||Date.now()-syncDrawn>60000)&&!['INPUT','SELECT','TEXTAREA'].includes(document.activeElement.tagName)){draw();syncDrawn=Date.now();syncPending=false;}}
  catch(error){toast('Không thể cập nhật: '+error.message);}
}
function importPage() {
  const guide = '<section class="card"><h2>Từ Google Sheets sang ứng dụng</h2><p>Trong Google Sheets: Tệp → Tải xuống → Giá trị được phân tách bằng dấu phẩy (.csv). Mỗi lần tải chỉ gồm tab đang mở. Giữ bản sheet gốc để đối chiếu.</p><p>Hỗ trợ nhiều Family xếp nối tiếp nhau và cả bảng có dòng đầu chứa email quản lý, ô mật khẩu rồi Gói mua / Ngày mua / Ngày đến hạn. Ô mật khẩu đầu bảng được loại bỏ. Cột đếm ngược Ngày pay không nhập; số ngày còn lại được tính lại theo hạn.</p></section>';
  if (!importData) return hero('NHẬP DỮ LIỆU', 'Nhập khách từ Google Sheets', 'Chọn CSV, ghép cột, xem trước rồi xác nhận.') + guide + '<section class="card"><h2>Chọn tệp CSV</h2><label for="csv-file">Tệp CSV từ Google Sheets (tối đa 1 MB, 10.000 dòng)</label><input id="csv-file" type="file" accept=".csv,text/csv"><p>Không cần chia sẻ Google Sheet hoặc cấp quyền Google. Tệp được đọc trên máy bạn; chỉ các cột đã chọn được gửi tới ứng dụng cục bộ.</p></section>';
  const d = importData;
  const confidential = value => ['pass','password','matkhau','otp','recoverycode'].includes(value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').toLowerCase().replace(/[^a-z0-9]/g,''));
  const options = field => '<option value="-1">Không nhập cột này</option>' + d.headers.map((h,i) => confidential(h) ? '' : `<option value="${i}" ${d.mapping[field] === i ? 'selected' : ''}>${escape(h)} (cột ${i+1})</option>`).join('');
  return hero('NHẬP DỮ LIỆU', d.filename, `${d.records.length} dòng khách · Chưa lưu vào hệ thống.`, '<button class="secondary" id="import-reset">Chọn tệp khác</button>') + (d.legacy ? `<div class="notice">Đã nhận dạng ${d.family_count || 1} Family trong sheet. Các dòng email quản lý được tách riêng, toàn bộ ô mật khẩu/ghi chú xác minh ở dòng đó đã bỏ. Không nhập cột Ngày pay đếm ngược.</div>` : '') + `<section class="card"><h2>1. Chọn cột dữ liệu</h2><div class="mapping-grid">${Object.entries(importFields).map(([field,label]) => `<div><label for="map-${field}">${label}</label><select id="map-${field}" data-import-map="${field}">${options(field)}</select></div>`).join('')}</div><p>Ngày nhận dd/mm/yyyy hoặc yyyy-mm-dd. Gói nhận 1, 2, 3, 6, 12 tháng. Contact giữ nguyên liên kết/ghi chú. Nếu sheet không có thanh toán, giữ “Không nhập cột này”; không suy ra từ cột Ngày pay.</p></section><section class="card"><h2>2. Chọn Family và khách trùng</h2><label for="import-family">Family nhận khách (khi CSV không có cột Family)</label><select id="import-family"><option value="">Dùng cột Family/email quản lý hoặc tạo Family mới bên dưới</option>${state.families.map(f => `<option value="${f.id}" ${String(d.family_id) === String(f.id) ? 'selected' : ''}>${escape(f.name)} · ${escape(f.manager_email)}</option>`).join('')}</select>${true ? `<label class="check-label"><input id="import-create" type="checkbox" role="switch" ${d.create_groups ? 'checked' : ''}> Cho phép tạo hồ sơ Family/tài khoản quản lý còn thiếu</label><div class="form-grid"><div><label for="import-manager">Email quản lý mặc định (khi chưa chọn Family)</label><input id="import-manager" type="email" value="${escape(d.default_manager)}" placeholder="manager@example.com"></div><div><label for="import-group-name">Tên Family mới (không bắt buộc)</label><input id="import-group-name" value="${escape(d.default_family)}" maxlength="200" placeholder="Family 01"></div></div>` : ''}<label for="import-duplicates">Khách đã có cùng email trong cùng Family</label><select id="import-duplicates"><option value="skip" ${d.duplicates === 'skip' ? 'selected' : ''}>Bỏ qua — giữ nguyên dữ liệu cũ</option><option value="update" ${d.duplicates === 'update' ? 'selected' : ''}>Cập nhật cột đã chọn — ô trống giữ dữ liệu cũ</option></select><p>Các dòng trùng trong CSV giữ dòng đầu. Family có tối đa 5 thành viên đang ghi nhận; hồ sơ Đã mời, chưa vào được giữ riêng và chưa tính chỗ. Khi có dòng lỗi, không nhập dòng nào; bạn sửa CSV rồi xem trước lại.</p><button id="import-preview" class="primary">Xem trước dữ liệu</button><p id="import-error" role="alert"></p></section><div id="import-results">${importPreview ? previewHTML(importPreview) : ''}</div>`;
}
function previewHTML(p) {
  const s = p.summary, labels = { create: 'Thêm mới', update: 'Cập nhật', skip: 'Bỏ qua', error: 'Lỗi' };
  return stats([['Thêm mới',s.create],['Cập nhật',s.update],['Bỏ qua',s.skip],['Dòng lỗi',s.errors]]) + `<section class="card"><h2>3. Xác nhận nhập</h2><p>${s.new_accounts} tài khoản quản lý mới, ${s.new_families} hồ sơ Family mới sẽ được tạo. Dữ liệu được lưu vào danh sách khách và Family.</p>${p.groups.length ? '<p>Family mới: '+p.groups.map(g => escape(g.name)+' · '+escape(g.manager_email)).join('; ')+'</p>' : ''}<div class="table-wrap"><table><thead><tr><th>DÒNG</th><th>EMAIL</th><th>FAMILY</th><th>XỬ LÝ</th><th>CHI TIẾT</th></tr></thead><tbody>${p.rows.map(r => `<tr><td>${r.line}</td><td>${escape(r.email)}<span class="subtext">${escape(r.customer_name)}</span></td><td>${escape(r.family_name)}${r.status === 'create' || r.status === 'update' ? `<span class="subtext">Gói ${r.plan_months || 'chưa đặt'} tháng · Mua ${day(r.joined_at)} · Hạn ${day(r.expires_at)}</span>` : ''}</td><td><span class="badge ${r.status === 'error' ? 'red' : 'blue'}">${labels[r.status]}</span></td><td>${escape(r.message)}</td></tr>`).join('')}</tbody></table></div>${s.total > p.rows.length ? `<p>Hiển thị ${p.rows.length}/${s.total} dòng đầu.</p>` : ''}${p.errors.length ? '<div class="error-box">'+p.errors.map(e => `Dòng ${e.line}: ${escape(e.message)}`).join('<br>')+'</div>' : ''}<p>Tệp gốc không được lưu. Kiểm tra thông tin và sao lưu thư mục data trước khi nhập lượng khách lớn.</p><button id="import-confirm" class="primary" ${s.errors || !(s.create+s.update) ? 'disabled' : ''}>Xác nhận nhập ${s.create+s.update} khách</button></section>`;
}
function importPayload() {
  if (importData.mapping.email < 0) throw new Error('Hãy chọn cột Email khách trước.');
  const d = importData, chosen = [...new Set(Object.values(d.mapping).filter(n => n >= 0))].sort((a,b) => a-b);
  const encode = value => '"'+value.replaceAll('"','""')+'"';
  const csv = [chosen.map(i => d.headers[i]), ...d.records.map(r => chosen.map(i => r.cells[i] || ''))].map(row => row.map(encode).join(',')).join('\n');
  return { csv, delimiter: ',', mapping: Object.fromEntries(Object.entries(d.mapping).map(([k,v]) => [k, chosen.indexOf(v)])), family_id: d.family_id, default_manager: d.default_manager, default_family: d.default_family, create_groups: d.create_groups, duplicates: d.duplicates, allow_overflow:d.allow_overflow,match_by_manager:d.match_by_manager };
}
function invalidateImport() { importPreview = null; const results = $('#import-results'); if (results) results.innerHTML = ''; }
document.addEventListener('change', async event => {
  if (event.target.id === 'csv-file') {
    const file = event.target.files[0]; if (!file) return;
    try {
      if (file.size > 1000000) throw new Error('CSV tối đa 1 MB. Chia thành nhiều tệp nếu quá lớn.');
      const parsed = prepareSheet(await file.text());
      const matching = state.families.find(f => f.manager_email === parsed.manager_email);
      importData = { ...parsed, filename: file.name, mapping: suggestMapping(parsed.headers), family_id: matching?.id || '', default_manager: parsed.manager_email, default_family: '', create_groups: false, duplicates: 'skip', allow_overflow:false,match_by_manager:Boolean(parsed.multi_family) }; importPreview = null; draw();
    } catch (error) { toast(error.message); }
    return;
  }
  if (!importData) return;
  if (event.target.dataset.importMap) importData.mapping[event.target.dataset.importMap] = Number(event.target.value);
  const keys = { 'import-family':'family_id', 'import-create':'create_groups','import-overflow':'allow_overflow', 'import-duplicates':'duplicates' };
  if (keys[event.target.id]) importData[keys[event.target.id]] = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
  if (event.target.dataset.importMap || keys[event.target.id]) invalidateImport();
});
document.addEventListener('input', event => {
  if (!importData) return;
  const field = { 'import-manager':'default_manager', 'import-group-name':'default_family' }[event.target.id];
  if (field) { importData[field] = event.target.value.trim(); invalidateImport(); }
});
document.addEventListener('click', async event => {
  const id = event.target.closest('button')?.id;
  if (id === 'import-reset') { importData = null; importPreview = null; draw(); }
  if (!['import-preview','import-confirm'].includes(id)) return;
  const button = event.target.closest('button'); button.disabled = true; $('#import-error').textContent = '';
  try {
    if (id === 'import-preview') { importPreview = await post('import/preview', importPayload()); $('#import-results').innerHTML = previewHTML(importPreview); }
    else {
      if (!importPreview || importPreview.summary.errors) throw new Error('Cần xem trước và sửa dòng lỗi trước khi nhập.');
      const result = await post('import/commit', { ...importPayload(), preview_token: importPreview.preview_token });
      importData = null; importPreview = null; await refresh(false); customerSearch = ''; customerFilter = ''; location.hash = 'customers'; draw();
      toast(`Đã nhập ${result.summary.create} khách mới, cập nhật ${result.summary.update}, bỏ qua ${result.summary.skip}.`);
    }
  } catch (error) { invalidateImport(); const errorBox = $('#import-error'); if (errorBox) errorBox.textContent = error.message; else toast(error.message); }
  finally { button.disabled = false; }
});

function updateRenewalReceiptInput(reset=false){
  const form=$('#renewal-form'),field=form?.querySelector('[name=paid_at]');if(!field)return;
  const status=form.querySelector('[name=status]').value,received=['paid','partial'].includes(status);
  field.disabled=!received;field.required=received;field.max=localToday();
  if(!received)field.value='';
  else if(reset||!field.value)field.value=renewalReceiptDate({renewal_status:form.dataset.receiptStatus,renewal_paid_at:form.dataset.receiptDate},status);
  $('#renewal-receipt-note').textContent=received?'Ngày thực nhận tiền; mặc định hôm nay, bạn có thể chọn lại.':'Chưa nhận tiền: ngày nhận tiền để trống.';
}
function updateRenewalPreview() {
  const form = $('#renewal-form'); if (!form) return;
  const purchased = form.dataset.paid || form.querySelector('[name=paid_at]')?.value;
  const plan = form.querySelector('[name=plan_months]')?.value;
  const status = form.querySelector('[name=status]')?.value;
  const applying = !status || (status === 'paid' && $('#renewal-auto')?.checked);
  try {
    const dates = renewalDates(form.dataset.expiry,purchased,Number(plan));
    $('#renewal-date-preview').textContent = applying ? `Ngày mua mới: ${day(dates.purchase_date)} · Hạn mới tự tính: ${day(dates.expires_at)} (nối kỳ từ ${day(dates.base_date)}).` : 'Chỉ ghi nhận trạng thái; chưa cập nhật ngày mua hoặc hạn.';
  } catch (error) { $('#renewal-date-preview').textContent = applying ? error.message : 'Chỉ ghi nhận trạng thái; chưa cập nhật ngày.'; }
}
document.addEventListener('input', event => { if (event.target.closest('#renewal-form')) updateRenewalPreview(); });
document.addEventListener('change', event => { if (event.target.closest('#renewal-form')) {if(event.target.name==='status')updateRenewalReceiptInput(true);updateRenewalPreview();} });

const customerFilters={'':'Tất cả',expired:'Quá hạn',today:'Hết hạn hôm nay',due_soon:'Sắp hết hạn',confirmed:'Chờ thanh toán',paid_pending:'Đã thu tiền, chưa cập nhật hạn',unknown:'Chưa đặt hạn'};
// Quick filters with live counts replace the old stat cards; empty ones hide unless selected.
function customerFilterChips(){return `<div class="filter-chips" role="group" aria-label="Lọc khách">${Object.entries(customerFilters).map(([key,label])=>{const n=key?state.members.filter(m=>matchesCustomer(m,key)).length:state.members.length;if(key&&!n&&customerFilter!==key)return '';return `<button type="button" class="chip${customerFilter===key?' active':''}${['expired','today'].includes(key)?' chip-alert':''}" data-action="customer-filter" data-filter="${key}" aria-pressed="${customerFilter===key}">${label}<span class="chip-count">${n}</span></button>`;}).join('')}</div>`;}
function customerList() {
  return `<section class="card list-card"><h2 class="sr-label">Danh sách khách</h2><div class="toolbar">${searchField('customer-search','Tìm khách','Tìm tên, email, liên hệ hoặc Family…',customerSearch)}</div>${customerFilterChips()}<div id="customer-table">${filteredCustomers()}</div></section>`;
}

function otherProductTable(rows) {
  return rows.length ? `<div class="table-wrap"><table><thead><tr><th>SẢN PHẨM / KHÁCH</th><th>NGUỒN MUA</th><th>NGÀY MUA</th><th>NGÀY HẾT HẠN</th><th>THANH TOÁN</th><th>GHI CHÚ</th><th></th></tr></thead><tbody>${rows.map(p=>`<tr><td><div class="info-line"><strong class="info-text">${escape(p.product)}</strong>${copyButton(p.product,'tên sản phẩm')}</div><span class="subtext">${p.plan_months?p.plan_months+' tháng':'Chưa đặt gói'}</span>${customerInfo(p,false)}</td><td class="product-source-cell"><div class="info-line"><span class="info-text">${escape(p.purchase_source||'—')}</span>${copyButton(p.purchase_source,'nguồn mua')}</div></td><td><div class="info-line"><span class="date-value">${day(p.joined_at)}</span>${copyButton(p.joined_at?day(p.joined_at):'','ngày mua')}</div></td><td><div class="info-line"><span class="date-value">${day(p.expires_at)}</span>${copyButton(p.expires_at?day(p.expires_at):'','ngày hết hạn')}</div><span class="subtext">${expiryBadge(p)}</span></td><td>${payments[p.payment_status]}<span class="subtext">${Number(p.amount).toLocaleString('vi-VN')}\u00a0₫</span></td><td><div class="info-line"><span class="info-text">${escape(p.note)}</span>${copyButton(p.note,'ghi chú')}</div></td><td><div class="row-actions">${p.expires_at ? btn('product-remind','Nhắc hạn','secondary tiny',`data-id="${p.id}"`) : ''}${moreActions('Thao tác khác cho '+p.product,btn('edit-product','Sửa','secondary tiny',`data-id="${p.id}"`)+btn('delete-product','Xóa','danger tiny',`data-id="${p.id}"`))}</div></td></tr>`).join('')}</tbody></table></div>` : empty('Chưa có sản phẩm phù hợp','Thêm sản phẩm khách đã mua và ghi chú để theo dõi.',btn('add-product','+ Thêm sản phẩm đã bán','primary'));
}
function filteredProducts(){const q=normalizeSearch(productSearch);const rows=state.other_products.filter(p=>normalizeSearch(`${p.product} ${p.purchase_source||''} ${p.customer_name} ${p.email} ${p.contact} ${p.note}`).includes(q)&&(!productFilter||p.expiry_status===productFilter));return otherProductTable(pageRows(rows,'products'))+pager(rows.length,'products');}
document.addEventListener('change',event=>{
  if(event.target.name!=='existing_customer'||!event.target.value)return;
  const m=state.members.find(m=>m.id===Number(event.target.value));if(!m)return;
  for(const name of ['customer_name','email','contact']){const field=$('#modal-fields [name='+name+']');if(field)field.value=m[name]||'';}
});

// Family lưu trữ (0.61.0): like Thông tin chưa ghép Family in the Kho, one row per archived owner mail: mật khẩu, mã 2FA
// (live), Note, mail khôi phục; tap to copy. The server keeps a copy (GET /api/vault/archived) made whenever the Kho is
// open, so it shows without the Kho password.
let archivedKho=new Map(),archivedShown=new Set(),archivedOffset=0,archivedTimer=0,archivedTicker=0,archivedRun=0;
const archivedNow=()=>Date.now()+archivedOffset;
function archivedCells(id){
  const i=archivedKho.get(id),none='<span class="vault-empty">—</span>';
  const copy=(value,label,extra='')=>`<button type="button" class="trial-cell${extra}" data-action="copy-info" data-copy="${escape(JSON.stringify(value))}" data-copy-label="${escape(label)}" title="Bấm để sao chép ${escape(label)}">${escape(value)}</button>`;
  if(!i)return {pass:none,totp:none,note:none,recovery:none};
  return {
    pass:i.password?`<div class="archived-pass"><button type="button" class="trial-cell mono" data-action="archived-pass-copy" data-id="${id}" title="Bấm để sao chép mật khẩu">${archivedShown.has(id)?escape(i.password):'••••••••'}</button><button type="button" class="icon-button archived-eye" data-action="archived-pass-eye" data-id="${id}" title="${archivedShown.has(id)?'Ẩn':'Hiện'} mật khẩu" aria-label="${archivedShown.has(id)?'Ẩn':'Hiện'} mật khẩu">${archivedShown.has(id)?'🙈':'👁'}</button></div>`:none,
    totp:i.has_totp?`<div class="archived-totp"><button type="button" class="archived-code" data-action="archived-code-copy" data-id="${id}" title="Bấm để sao chép mã 2FA"><b class="mono" data-archived-code="${id}">${escape(i.code||'')}</b></button><span class="archived-ttl" data-archived-ttl="${id}"></span></div>`:none,
    note:i.note?copy(i.note,'Note'):none,
    recovery:i.recovery_email?copy(i.recovery_email,'mail khôi phục'):none,
  };
}
function paintArchived(){
  let missing=0;
  for(const tr of document.querySelectorAll('[data-archived-row]')){
    const id=Number(tr.dataset.archivedRow),cells=archivedCells(id);if(!archivedKho.has(id))missing++;
    for(const key of ['pass','totp','note','recovery']){const td=tr.querySelector(`[data-archived-${key}]`);if(td)td.innerHTML=cells[key];}
  }
  return missing;
}
function tickArchived(){
  if(!document.querySelector('[data-archived-row]')){clearInterval(archivedTicker);archivedTicker=0;return;}
  for(const el of document.querySelectorAll('[data-archived-ttl]')){const i=archivedKho.get(Number(el.dataset.archivedTtl));if(!i?.expires_at)continue;const left=Math.ceil((i.expires_at-archivedNow())/1000);el.textContent=left>0?left+'s':'';}
}
async function fillArchivedKho(){
  clearTimeout(archivedTimer);const run=++archivedRun;if(!document.querySelector('[data-archived-row]'))return;
  let data=null;try{data=await api('vault/archived');}catch{data=null;}
  if(run!==archivedRun||!document.querySelector('[data-archived-row]'))return;
  archivedKho=new Map((data?.items||[]).map(i=>[i.family_id,i]));archivedOffset=data?data.server_time-Date.now():0;
  const missing=paintArchived(),note=document.querySelector('#archived-kho-note');
  if(note)note.textContent=!data?'Chưa đọc được thông tin tài khoản. Tải lại trang.':data.needs_kho?'Mở Kho tài khoản một lần để hiện thông tin tài khoản ở đây.':missing?`${missing} Family chưa có thông tin: mở Kho tài khoản một lần để lưu lại (hoặc Kho không có thông tin của mail đó).`:'';
  tickArchived();if(!archivedTicker)archivedTicker=setInterval(tickArchived,1000);
  const next=Math.min(...[...archivedKho.values()].filter(i=>i.expires_at).map(i=>i.expires_at));
  if(Number.isFinite(next))archivedTimer=setTimeout(fillArchivedKho,Math.max(2000,next-archivedNow()+400));
}
async function archivedAction(action,id){
  if(action==='archived-pass-eye'){if(archivedShown.has(id))archivedShown.delete(id);else archivedShown.add(id);paintArchived();tickArchived();return;}
  let i=archivedKho.get(id);if(!i)return;
  if(action==='archived-pass-copy'){await navigator.clipboard.writeText(i.password);toast('Đã sao chép mật khẩu.');return;}
  if(!i.expires_at||i.expires_at<=archivedNow()+1000){await fillArchivedKho();i=archivedKho.get(id);}
  if(!i?.code)throw new Error('Chưa đọc được mã 2FA. Thử lại.');
  await navigator.clipboard.writeText(i.code);toast(`Đã sao chép mã 2FA ${i.code}.`);
}
function archivedFamilyTable(){
  const rows=state.archived_families||[];if(!rows.length)return '';
  return `<section class="card archived-families"><h2>Family lưu trữ <span class="archived-count">${rows.length}</span></h2><p class="subtext">Thông tin tài khoản của mail chủ cũ, bấm vào ô để sao chép. Web lưu lại mỗi khi Kho tài khoản mở, nên xem ở đây không cần mật khẩu Kho.</p><div class="trial-sheet vault-sheet archived-sheet"><table class="trial-grid vault-grid"><thead><tr><th class="trial-num">#</th><th>MAIL FAMILY</th><th>MẬT KHẨU</th><th>MÃ 2FA</th><th>NOTE</th><th>MAIL KHÔI PHỤC</th><th class="trial-actions"></th></tr></thead><tbody>${rows.map((f,n)=>`<tr data-archived-row="${f.id}" title="${escape(f.name)} · lưu trữ ${escape(date(f.archived_at))}"><td class="trial-num">${n+1}</td><td class="vault-account"><button type="button" class="trial-cell archived-mail" data-action="copy-info" data-copy="${escape(JSON.stringify(f.manager_email))}" data-copy-label="mail" title="Bấm để sao chép mail">${escape(f.manager_email)}</button></td><td data-archived-pass><span class="vault-empty">…</span></td><td data-archived-totp></td><td data-archived-note></td><td data-archived-recovery></td><td class="trial-actions"><div class="row-actions">${btn('family-archive-restore','Khôi phục Family','secondary tiny',`data-id="${f.id}"`)}${btn('family-archive-delete','Xóa khỏi lưu trữ','danger tiny',`data-id="${f.id}"`)}</div></td></tr>`).join('')}</tbody></table></div><p class="subtext" id="archived-kho-note"></p></section>`;
}
// Bù ngày cho khách (0.64.0): extra days for every customer of a Family that was down; the purchase date and the end
// date move on together. The line under the box shows what changes before saving.
const bonusTargets=f=>(state.members||[]).filter(m=>m.family_id===f.id&&m.expires_at);
const shiftDay=(value,days)=>{if(!value)return value;const d=new Date(value+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);};
// Every customer with an end date is ticked at first; untick the ones who should not get the days.
const bonusCycle=(m,days)=>(m.joined_at?day(shiftDay(m.joined_at,days))+'–':'')+day(shiftDay(m.expires_at,days));
function bonusField(f){const rows=bonusTargets(f);
  return `<div class="bonus-days" data-bonus-family="${f.id}">`+input('bonus_days','Bù ngày cho khách','number','0',false,'min="0" max="365" step="1" inputmode="numeric"')
    +(rows.length?`<input type="hidden" name="bonus_member_ids" value="${rows.map(m=>m.id).join(',')}"><div class="bonus-pick"><label class="bonus-pick-all"><input type="checkbox" data-bonus-all checked><span id="bonus-count" data-total="${rows.length}">Chọn tất cả (${rows.length}/${rows.length} khách)</span></label>`
      +rows.map(m=>`<label class="bonus-pick-row"><input type="checkbox" data-bonus-pick="${m.id}" checked><span class="bonus-pick-mail">${escape(m.email)}</span><span class="bonus-pick-cycle">${bonusCycle(m,0)}<b data-bonus-new="${m.id}" hidden></b></span></label>`).join('')+'</div>':'')
    +`<p class="subtext" id="bonus-preview">${rows.length?'Để 0 thì không đổi. Nhập số ngày, chọn khách được bù; ngày mua và hạn dùng cùng lùi ra sau.':'Family chưa có khách có hạn dùng để bù ngày.'}</p></div>`;}
function updateBonusPreview(event){const field=event.target,box=field.closest?.('[data-bonus-family]');if(!box)return;const f=state.families.find(x=>x.id===Number(box.dataset.bonusFamily));if(!f)return;
  const picks=[...box.querySelectorAll('[data-bonus-pick]')];
  if(field.matches('[data-bonus-all]'))picks.forEach(c=>c.checked=field.checked);
  const chosen=picks.filter(c=>c.checked).map(c=>c.dataset.bonusPick),all=box.querySelector('[data-bonus-all]');
  if(all){all.checked=chosen.length===picks.length;all.indeterminate=!!chosen.length&&chosen.length<picks.length;$('#bonus-count').textContent=`Chọn tất cả (${chosen.length}/${picks.length} khách)`;box.querySelector('[name=bonus_member_ids]').value=chosen.join(',');}
  const raw=box.querySelector('[name=bonus_days]').value,days=Number(raw),ok=Number.isInteger(days)&&days>=0&&days<=365;
  for(const m of bonusTargets(f)){const tag=box.querySelector(`[data-bonus-new="${m.id}"]`);if(!tag)continue;const on=ok&&days>0&&chosen.includes(String(m.id));tag.hidden=!on;tag.textContent=on?' → '+bonusCycle(m,days):'';}
  $('#bonus-preview').textContent=!ok?'Nhập số ngày từ 0 đến 365.':!days?'Để 0 thì không đổi. Nhập số ngày, chọn khách được bù; ngày mua và hạn dùng cùng lùi ra sau.':chosen.length?`Sẽ cộng ${days} ngày cho ${chosen.length} khách đã chọn.`:'Chưa chọn khách nào: lưu sẽ không bù ngày.';}
document.addEventListener('input',updateBonusPreview);
document.addEventListener('change',updateBonusPreview);
function updatePurchaseExpiry(event){
  const field=event.target,form=field.closest('[data-purchase-form]');if(!form||!['plan_months','joined_at'].includes(field.name))return;
  const purchased=form.querySelector('[name=joined_at]').value,months=Number(form.querySelector('[name=plan_months]').value);if(!purchased||!months)return;
  try{form.querySelector('[name=expires_at]').value=purchaseExpiry(purchased,months);}catch(error){$('#form-error').textContent=error.message;}
}
document.addEventListener('input',updatePurchaseExpiry);
document.addEventListener('change',updatePurchaseExpiry);

function updateTransferFamilies(){
  // Part of a mail is enough (e.g. the part before @gmail.com): the only Family that fits is picked by itself.
  const form=$('#transfer-family-fields');if(!form)return;const field=form.querySelector('[name=family_id]'),source=Number(form.dataset.sourceFamily),typed=form.querySelector('[name=transfer_search]').value,previous=field.value;
  const {matches,pick,count}=transferFamilyMatches(state.families,typed,source);
  field.innerHTML='<option value="">Chọn Family nhận khách…</option>'+matches.map(f=>`<option value="${f.id}" ${f.id===source?'disabled':''}>${escape(f.manager_email)} · ${escape(f.name)} · ${familyOccupancy(state.members,f.id).label}${f.id===source?' (Family hiện tại)':''}</option>`).join('');
  field.value=pick?String(pick.id):matches.some(f=>String(f.id)===previous&&f.id!==source)?previous:'';
  updateTransferPreview(!!typed.trim()&&!count,count);
}
// The receiving Family now and after the move. Above five is only a warning (moves into a full Family are allowed since
// 0.18.0), counted like everywhere else: Đã mời, chưa vào takes no slot.
function updateTransferPreview(noMatches=false,count=0){
  const field=$('#transfer-family-fields [name=family_id]');if(!field)return;const family=state.families.find(f=>f.id===Number(field.value)),box=$('#transfer-family-preview');
  const moving=[...document.querySelectorAll('#modal-fields [data-transfer-pick]:checked')].map(pick=>state.members.find(m=>m.id===Number(pick.name.slice(7)))).filter(Boolean);
  const now=family&&familyOccupancy(state.members,family.id),after=family&&familyOccupancy([...state.members.filter(m=>m.family_id===family.id),...moving]),over=!!(moving.length&&after&&after.occupied>after.capacity);
  box.classList.toggle('is-over',over);
  box.textContent=family?`${family.name} · ${family.manager_email} · ${moving.length?`đang ${now.label} → sau khi chuyển ${after.label}`:`${now.label} khách đang ghi nhận`}${over?' · Vượt 5 chỗ: vẫn chuyển được, nhớ kiểm tra lại Family nhận.':''}`:noMatches?'Không tìm thấy Family khác phù hợp.':count>1?`${count} Family khớp: mở danh sách «Family nhận khách» để chọn, hoặc gõ thêm.`:'Nhập mail chủ Family hoặc mở danh sách để chọn nhóm nhận khách.';
}
// In the Chuyển Family dialog: Chọn tất cả, the number on the button, and the preview of the receiving Family.
function transferPicks(event){
  const boxes=[...document.querySelectorAll('#modal-fields [data-transfer-pick]')],all=$('#modal-fields [data-transfer-all]');if(!boxes.length)return;
  if(all&&event?.target===all)for(const box of boxes)box.checked=all.checked;
  const on=boxes.filter(box=>box.checked).length;
  if(all){all.checked=on===boxes.length;all.indeterminate=on>0&&on<boxes.length;}
  const submit=$('#modal-form button[type=submit]');if(submit)submit.textContent=on?`Chuyển ${on} khách`:'Chuyển Family';
  updateTransferFamilies();
}
document.addEventListener('change',event=>{if(event.target.matches?.('#modal-fields [data-transfer-pick], #modal-fields [data-transfer-all]'))transferPicks(event);});
document.addEventListener('input',event=>{if(event.target.name==='transfer_search')updateTransferFamilies();});
document.addEventListener('change',event=>{if(event.target.closest('#transfer-family-fields')&&event.target.name==='family_id')updateTransferPreview();});

function openFamilyIssue(familyId){return (state.issues||[]).filter(i=>i.family_id===familyId&&['todo','doing'].includes(i.status)).sort((a,b)=>b.id-a.id)[0];}
function familyIssueNotice(familyId,managerOnly=false){const family=state.families.find(f=>f.id===familyId),issue=managerOnly?(state.issues||[]).filter(i=>i.family_id===familyId&&i.target_type==='manager'&&i.target_id===family?.manager_id&&i.subject_email===family?.manager_email&&['todo','doing'].includes(i.status)).sort((a,b)=>b.id-a.id)[0]:openFamilyIssue(familyId);return issue?`<div class="family-issue-notice"><span class="badge amber">Mail đã báo lỗi — ${issue.status==='doing'?'đang fix':'chờ fix'}</span><span class="subtext">Mail lỗi: ${escape(issue.subject_email)}</span></div>`:'';}
function familyIssueAction(familyId,type='secondary tiny'){const issue=openFamilyIssue(familyId);return btn(issue?'view-family-issue':'report-family',issue?'Xem lỗi':'Báo lỗi',type,`data-id="${familyId}"`);}
function showFamilyIssue(familyId){const issue=openFamilyIssue(familyId);if(!issue)return;focusedIssueId=issue.id;issueSearch='';if(route()[0]==='issues')draw();else location.hash='issues';}
function familyTable(){
  const q=normalizeSearch(familySearch);const matches=sortFamilies(state.families,state.members,familyFilter).filter(f=>normalizeSearch(`${f.name} ${f.manager_email} ${f.note} ${state.members.filter(m=>m.family_id===f.id).map(m=>m.email+' '+m.customer_name).join(' ')}`).includes(q));
  const rows=pageRows(matches,'families');
  return (rows.length?`<div class="table-wrap"><table><thead><tr><th>FAMILY</th><th>EMAIL QUẢN LÝ</th><th>NGÀY TRIAL</th><th>KHÁCH ĐANG GHI NHẬN</th><th>THAO TÁC</th></tr></thead><tbody>${rows.map(f=>`<tr><td><a class="email-link" href="#family/${f.id}">${escape(f.name)}</a>${familyStatusBadge(lookupContext,f.id)}<span class="subtext">${escape(f.note)}</span></td><td><div class="info-line"><a class="info-text family-mail-link" href="#vault/${f.id}" title="Mở thông tin tài khoản trong Kho (mật khẩu, 2FA, mail khôi phục)">${escape(f.manager_email)}</a>${copyButton(f.manager_email,'email quản lý')}</div>${familyIssueNotice(f.id)}</td><td class="date-cell">${f.trial_date ? day(f.trial_date) : 'Chưa nhập'}</td><td><div class="occupancy ${familyOccupancy(state.members,f.id).occupied>5?'over-capacity':''}"><strong>${familyOccupancy(state.members,f.id).label}</strong><span class="occupancy-track" aria-hidden="true"><span class="occupancy-fill-${Math.min(5,Math.max(0,familyOccupancy(state.members,f.id).occupied))}"></span></span></div></td><td><div class="row-actions"><a class="primary link-button tiny" href="#family/${f.id}">Mở Family</a>${moreActions('Thao tác khác cho '+f.name,btn('edit-family','Sửa','secondary tiny',`data-id="${f.id}"`)+familyIssueAction(f.id)+btn('delete-family-record','Xóa hồ sơ','danger tiny',`data-id="${f.id}"`))}</div></td></tr>`).join('')}</tbody></table></div>`:empty('Chưa có Family phù hợp','Thêm Family hoặc điều chỉnh tìm kiếm.'))+pager(matches.length,'families');
}
function issueEmail(issue){
  const family=state.families.find(f=>f.id===issue.family_id),archived=(state.archived_families||[]).find(f=>f.id===issue.family_id);
  const href=family?`#family/${family.id}`:archived?'#archives':'',title=family?`Mở ${family.name} và tất cả thành viên`:archived?`${archived.name} đã lưu trữ — mở Khách lưu trữ`:'';
  const mail=`<strong>${escape(issue.subject_email)}</strong>`;
  return `<div class="info-line issue-email">${href?`<a class="info-text issue-family-link" href="${href}" title="${escape(title)}">${mail}</a>`:`<strong class="info-text">${escape(issue.subject_email)}</strong>`}${copyButton(issue.subject_email,'mail lỗi')}</div>`;
}
function issueOrderCompare(a,b){return Number(a.sort_position??0)-Number(b.sort_position??0)||String(b.created_at).localeCompare(String(a.created_at))||b.id-a.id;}
function issueColumn(status){return (state.issues||[]).filter(i=>i.status===status).sort(issueOrderCompare);}
function visibleIssues(){const q=normalizeSearch(issueSearch);return (state.issues||[]).filter(i=>normalizeSearch(`${i.subject_email} ${i.original_email} ${i.family_name} ${i.title} ${i.note} ${i.resolution_note}`).includes(q));}
async function saveIssueOrder(status,order,reset=false){
  if(issueOrdering)return;const rows=issueColumn(status);if(!rows.length)return;
  const previousFocus=document.activeElement?.dataset?.action==='issue-reorder'?{id:document.activeElement.dataset.id,direction:document.activeElement.dataset.direction}:null;
  issueOrdering=true;const board=$('#issue-board');if(board){board.setAttribute('aria-busy','true');board.querySelectorAll('[data-action="issue-reorder"],[data-action="issue-order-reset"]').forEach(button=>button.disabled=true);}
  try{await post('issues/order',{status,order:order||rows.map(i=>i.id),expected:rows.map(i=>({id:i.id,created_at:i.created_at,revision:i.revision})),order_token:rows[0].order_token,reset});await refresh(false);if(route()[0]==='issues')$('#issue-board').innerHTML=issueBoard();toast(reset?'Đã xếp lỗi mới báo lên trên.':'Đã lưu thứ tự case.');}
  catch(error){toast(error.message);await refresh(false);}
  finally{issueOrdering=false;if(route()[0]==='issues'&&$('#issue-board')){$('#issue-board').innerHTML=issueBoard();$('#issue-board').removeAttribute('aria-busy');if(previousFocus){const same=$(`#issue-board [data-action="issue-reorder"][data-id="${previousFocus.id}"][data-direction="${previousFocus.direction}"]`);(same&&!same.disabled?same:$(`#issue-board [data-action="issue-reorder"][data-id="${previousFocus.id}"]:not(:disabled)`))?.focus({preventScroll:true});}}}
}
async function nudgeIssue(id,direction){
  const issue=(state.issues||[]).find(i=>i.id===id);if(!issue)return;
  const visible=visibleIssues().filter(i=>i.status===issue.status).sort(issueOrderCompare),at=visible.findIndex(i=>i.id===id),target=visible[at+(direction==='up'?-1:1)];if(!target)return;
  await placeIssue(id,target.id,direction==='down');
}
async function placeIssue(id,targetId,after=false){
  const issue=(state.issues||[]).find(i=>i.id===id);if(!issue||id===targetId)return;
  const rows=issueColumn(issue.status),order=rows.map(i=>i.id).filter(value=>value!==id);let at=targetId===null?order.length:order.indexOf(targetId);if(at<0)return;if(after&&targetId!==null)at++;
  order.splice(at,0,id);if(order.every((value,index)=>value===rows[index].id))return;
  await saveIssueOrder(issue.status,order);
}
function issueBoard(){
  const rows=visibleIssues();
  return `<div class="issue-board">${Object.entries(issueStatuses).map(([status,label])=>{const items=rows.filter(i=>i.status===status).sort(issueOrderCompare),allItems=issueColumn(status);return `<section class="issue-column" data-status-column="${status}" aria-label="${label}"><div class="issue-column-heading"><h2>${label} <span class="badge">${items.length}</span></h2><div class="issue-column-tools">${copyButton([...new Set(items.map(i=>i.subject_email).filter(Boolean))].join('\n'),`mail cột ${label}`,'Copy mail')}${allItems.some(i=>i.order_custom)?btn('issue-order-reset','Mới nhất','secondary tiny',`data-status="${status}" ${issueOrdering?'disabled':''} title="Xếp lại lỗi mới báo lên trên"`):''}</div></div><div class="issue-stack">${items.map((i,index)=>`<article class="issue-card ${i.id===focusedIssueId?'focused':''}" draggable="true" data-issue-id="${i.id}"><div class="issue-card-tools"><span class="issue-drag-handle" aria-hidden="true" title="Kéo để sắp xếp">⠿</span><span class="subtext issue-reported">Báo lúc ${date(i.created_at)}</span><div class="issue-order-buttons">${btn('issue-reorder','↑','secondary tiny',`data-id="${i.id}" data-direction="up" aria-label="Đưa lỗi ${escape(i.subject_email)} lên trên" ${index===0||issueOrdering?'disabled':''}`)}${btn('issue-reorder','↓','secondary tiny',`data-id="${i.id}" data-direction="down" aria-label="Đưa lỗi ${escape(i.subject_email)} xuống dưới" ${index===items.length-1||issueOrdering?'disabled':''}`)}</div></div>${issueEmail(i)}<span class="subtext">${escape(i.family_name)} · ${i.target_type==='manager'?'Mail quản lý':'Mail khách'}</span><div class="issue-dates"><span>Ngày lỗi: <b>${i.reported_on ? day(i.reported_on) : 'Chưa có'}</b></span>${i.trial_date?`<span>Ngày trial: <b>${day(i.trial_date)}</b></span><span>Đã sử dụng: <b>${i.days_used!==null&&i.days_used!==undefined ? i.days_used+' ngày' : 'Chưa đến ngày trial'}</b></span>`:''}</div><div class="issue-title-row"><h3>${escape(i.title)}</h3>${btn('issue-title-edit','✎','icon-button issue-title-edit',`data-id="${i.id}" title="Sửa nội dung lỗi" aria-label="Sửa nội dung lỗi"`)}</div><p>${escape(i.note)}</p>${i.original_email!==i.subject_email?`<span class="subtext">Mail báo lỗi ban đầu: ${escape(i.original_email)}${copyButton(i.original_email,'mail báo lỗi ban đầu')}</span>`:''}${i.resolution_note?`<p class="resolution-note">${escape(i.resolution_note)}</p><span class="subtext">${date(i.done_at)}</span>`:''}${!i.target_available&&i.status!=='done'?'<span class="badge amber">Hồ sơ liên quan không còn trong Family</span>':''}<label for="issue-status-${i.id}" class="sr-label">Trạng thái ${escape(i.subject_email)}</label><select id="issue-status-${i.id}" data-issue-status="${i.id}" aria-label="Trạng thái ${escape(i.subject_email)}">${Object.entries(issueStatuses).map(([v,n])=>`<option value="${v}" ${status===v?'selected':''}>${n}</option>`).join('')}</select>${i.target_type==='manager'&&state.lookup_supported?noticeLine(lookupContext,familyStatus(state,i.family_id)):''}<div class="row-actions">${btn('issue-edit','Sửa lỗi','secondary tiny',`data-id="${i.id}"`)}${i.target_type==='manager'&&status!=='done'&&state.lookup_supported?btn('family-notice',familyStatus(state,i.family_id).notice?'Sửa thông báo':'Thông báo khách','secondary tiny',`data-id="${i.family_id}"`):''}${status!=='done'?btn('issue-complete','Đã fix','primary tiny',`data-id="${i.id}"`):''}${btn('issue-delete','Xóa','danger tiny',`data-id="${i.id}"`)}</div></article>`).join('')||'<p class="issue-empty">Chưa có lỗi trong cột này.</p>'}</div></section>`;}).join('')}</div>`;
}
function updateIssueTargets(){
  const family=state.families.find(f=>f.id===Number($('#modal-fields [name=family_id]')?.value));if(!family)return;
  const choices={['manager:'+family.manager_id]:'Mail quản lý · '+family.manager_email,...Object.fromEntries(state.members.filter(m=>m.family_id===family.id).map(m=>['member:'+m.id,'Mail khách · '+m.email]))};
  const field=$('#modal-fields [name=issue_target]');const trial=$('#modal-fields [name=trial_date]');if(trial)trial.value=family.trial_date||'';const usage=$('#issue-usage-preview');if(usage){const days=trialUsageDays(family.trial_date,state.today);usage.textContent=days===null ? (family.trial_date ? 'Ngày trial sau ngày báo lỗi; chưa có số ngày sử dụng.' : 'Chưa nhập ngày trial trong Family; vẫn có thể báo lỗi.') : 'Đã sử dụng '+days+' ngày tính đến ngày báo lỗi.';}field.innerHTML=Object.entries(choices).map(([key,label])=>`<option value="${key}">${escape(label)}</option>`).join('');updateIssueMail();
}
function updateIssueMail(){
  const [type,id]=($('#modal-fields [name=issue_target]')?.value||'').split(':');const row=(type==='manager'?state.accounts:state.members).find(r=>r.id===Number(id));const field=$('#modal-fields [name=subject_email]');if(field)field.value=row?.email||'';
}
// Đổi mail chủ keeps the customers in this Family: each one waits for a link of the new owner,
// so Gen mail mời is offered right here (one address per customer, at most 5).
function ownerInviteField(issue){const customers=state.members.filter(m=>m.family_id===issue.family_id&&m.membership_status!=='invited').length,count=Math.min(5,customers);return select('invite_count','Gen mail mời cho chủ mới',Object.fromEntries([0,1,2,3,4,5].map(n=>[n,n?`${n} mail${n===count&&customers?' (bằng số khách)':''}`:'Không tạo'])),'0')+`<p>${customers?`${customers} khách giữ nguyên trạng thái, ở lại Family này và nhận link mới (khách Đã mời, chưa vào không tính). `:''}Link và mail mời cũ của chủ cũ được bỏ. Trong Kho, Family này hiện mail mới và ngày trial là hôm nay; mật khẩu, 2FA, mail khôi phục và ghi chú để trống để bạn nhập sau.</p>`;}
const issuePayload=(issue,data)=>({...data,invite_count:data.invite_count===undefined?undefined:Number(data.invite_count),revision:issue.revision,expected_created_at:issue.created_at,expected_email:issue.target_current_email||issue.subject_email});
// After Đổi mail chủ: open the Family and show the new addresses to copy.
function afterOwnerChange(issue,result){if(!result?.invite_mails?.mails?.length)return result?.waiting_customers?{route:'family/'+issue.family_id}:undefined;return {route:'family/'+issue.family_id,after:()=>showInviteMails(lookupContext,result.invite_mails)};}
function completionFields(issue){const owner=issue.target_type==='manager';return `<div id="issue-completion" data-original-status="${issue.status}">`+select('resolution','Khi Đã fix',owner?{keep:'Giữ nguyên mail',replace:'Đổi sang Gmail chủ mới'}:{keep:'Giữ nguyên mail khách',replace:'Đổi sang Gmail khách mới'},'keep')+(owner?'<p class="subtext"><strong>Giữ nguyên mail</strong>: Google đã mở lại, khách không cần làm gì. <strong>Đổi sang Gmail chủ mới</strong>: khách ở lại Family này và tự nhận link mới khi tra cứu.</p>':'')+`<div id="replacement-field">`+(owner?trialPickBox():'')+input('replacement_email','Mail mới','email','',false,'maxlength="254"')+(issue.target_type==='manager'&&state.lookup_supported?ownerInviteField(issue):'')+`<p>Đổi mail sẽ cập nhật hồ sơ quản lý/khách trong Family và ghi rõ mail cũ → mail mới trong thẻ Đã fix và nhật ký.</p>${issue.target_type==='manager'?'<p>Nếu mail mới đã có Kho trong một Family trống, hệ thống dùng đầy đủ thông tin Kho và ngày trial của mail đó; giữ mail cũ trong Family lưu trữ. Nếu Family của mail mới đang có khách hoặc case lỗi, hệ thống dừng để tránh ảnh hưởng dữ liệu. Mail mới chưa có trong hệ thống sẽ dùng ngày xác nhận và để trống thông tin Kho. Dù cách nào, mail cũ cùng mật khẩu, 2FA, mail khôi phục và Note đều được giữ trong Family lưu trữ.</p>':''}</div>`+`</div>`;}
function updateCompletionFields(){const section=$('#issue-completion');if(!section)return;const status=$('#modal-fields [name=status]')?.value||'done';section.hidden=status!=='done'||section.dataset.originalStatus==='done';const resolution=$('#modal-fields [name=resolution]').value,replacing=!section.hidden&&resolution==='replace';$('#replacement-field').hidden=!replacing;$('#modal-fields [name=replacement_email]').required=replacing;}
function completeIssue(issue){
  if(!issue)return;
  modal('Hoàn tất fix lỗi',`<p><strong>${escape(issue.subject_email)}</strong> · ${escape(issue.family_name)}</p><p>${escape(issue.title)}</p>`+completionFields(issue)+noteField(issue.note),async data=>{
    // Đổi sang Gmail chủ mới with an account of Nháp trial (0.62.0): it goes to the Kho first, then the mail changes.
    const family=state.families.find(f=>f.id===issue.family_id),{trial_pick,...fields}=data,prepared=data.resolution==='replace'&&issue.target_type==='manager'&&family?await issueTrialPrepare(family,data):null;
    const result=await patch('issues/'+issue.id,{...issuePayload(issue,fields),...(prepared?{replacement_email:prepared.email}:{}),status:'done'});prepared?.done();
    if(data.resolution==='replace'){listPages.families=1;familySearch='';customerSearch='';}
    if(prepared)toast(`Đã fix: Family đổi sang ${prepared.email} từ Nháp trial; Kho đã có mật khẩu, 2FA, mail khôi phục và Note của mail mới.${result?.waiting_customers?` ${result.waiting_customers} khách sẽ nhận link mới khi tra cứu Gmail.`:''}`,8000);else
    toast(data.resolution==='replace'?(result?.waiting_customers?`Đã đổi mail chủ. ${result.waiting_customers} khách sẽ nhận link mới khi tra cứu Gmail.`:'Đã fix và cập nhật mail trong Family.'):'Đã fix, giữ nguyên mail.');
    if(data.resolution==='replace')return afterOwnerChange(issue,result);
  },'Xác nhận Đã fix');updateCompletionFields();
  const family=state.families.find(f=>f.id===issue.family_id);if(issue.target_type==='manager'&&family)watchTrialPick(lookupContext,family);
}
async function moveIssue(id,status){const issue=(state.issues||[]).find(i=>i.id===Number(id));if(!issue||issue.status===status)return;if(status==='done'){completeIssue(issue);return;}try{await patch('issues/'+issue.id,{status,revision:issue.revision,expected_created_at:issue.created_at});await refresh();toast('Đã chuyển sang '+issueStatuses[status]+'.');}catch(error){toast(error.message);await refresh();}}
document.addEventListener('change',event=>{if(event.target.dataset.issueStatus)moveIssue(event.target.dataset.issueStatus,event.target.value);if(event.target.name==='family_id'&&$('#modal-fields [name=issue_target]'))updateIssueTargets();if(event.target.name==='issue_target')updateIssueMail();if(['status','resolution'].includes(event.target.name))updateCompletionFields();});
document.addEventListener('dragstart',event=>{const card=event.target.closest('.issue-card');if(!card||issueOrdering)return;if(event.target.closest('button,select,input,a')){event.preventDefault();return;}draggedIssue=Number(card.dataset.issueId);event.dataTransfer.setData('text/plain',String(draggedIssue));event.dataTransfer.effectAllowed='move';card.classList.add('dragging');});
function clearIssueDrag(){document.querySelectorAll('.dragging,.drag-over,.drop-before,.drop-after').forEach(el=>el.classList.remove('dragging','drag-over','drop-before','drop-after'));}
document.addEventListener('dragover',event=>{
  const col=event.target.closest('[data-status-column]');if(!col||draggedIssue===null||issueOrdering)return;
  event.preventDefault();event.dataTransfer.dropEffect='move';clearIssueDrag();col.classList.add('drag-over');
  const card=event.target.closest('.issue-card'),source=(state.issues||[]).find(i=>i.id===draggedIssue);
  if(card&&Number(card.dataset.issueId)!==draggedIssue&&source?.status===col.dataset.statusColumn)card.classList.add(event.clientY>card.getBoundingClientRect().top+card.offsetHeight/2?'drop-after':'drop-before');
});
document.addEventListener('dragleave',event=>{const col=event.target.closest('[data-status-column]');if(col&&!col.contains(event.relatedTarget))col.classList.remove('drag-over');});
document.addEventListener('drop',event=>{
  const col=event.target.closest('[data-status-column]');if(!col||draggedIssue===null||issueOrdering)return;event.preventDefault();
  const id=draggedIssue,source=(state.issues||[]).find(i=>i.id===id),card=event.target.closest('.issue-card'),after=card?event.clientY>card.getBoundingClientRect().top+card.offsetHeight/2:false;draggedIssue=null;clearIssueDrag();
  if(source?.status===col.dataset.statusColumn)placeIssue(id,card?Number(card.dataset.issueId):null,after);else moveIssue(id,col.dataset.statusColumn);
});
document.addEventListener('dragend',()=>{draggedIssue=null;clearIssueDrag();});
$('#modal').addEventListener('close',()=>{if(route()[0]==='issues')draw();});
function journalAction(entry){
  const label=entry.category==='other'?'':journalCategories[entry.category],color={delete:'red',edit:'amber',create:'green',restore:'green',renewal:'blue',transfer:'blue',import:'blue'}[entry.category]||'';
  return `<span class="badge ${color}">${escape(label||entry.action)}</span>${label?`<span class="subtext">${escape(entry.action)}</span>`:''}`;
}
// Nhật ký gọn (0.67.0): one short line per change, from the changes the list now carries, e.g.
// «khách a@gmail.com: Family A → Family B». Family names open that Family's Kho info (#vault/<id>) while it is in use.
// Xem chi tiết keeps every field; entries without changes keep their old text.
const journalHidden=new Set(['renewal_revision','revision','updated_at','created_at','done_at','resolution_note','order_custom','sort_order','snapshot']);
function journalSummary(entry){
  const changes=entry.changes||[],rows=(c)=>c.after||c.before||{},same=(a,b)=>String(a??'')===String(b??'');
  const famRows=new Map(changes.filter(c=>c.table==='families').map(c=>[Number(c.id),rows(c)]));
  // Mail of a manager id: the accounts changed here, else the Families as they are now (an owner swap keeps its accounts).
  const mails=new Map([...(state.families||[]).map(f=>[Number(f.manager_id),f.manager_email]),...changes.filter(c=>c.table==='accounts').flatMap(c=>[c.before,c.after].filter(Boolean).map(r=>[Number(r.id),r.email]))]);
  const famName=id=>{id=Number(id);const known=(state.families||[]).find(f=>f.id===id),issue=changes.find(c=>c.table==='issues'&&Number(rows(c).family_id)===id);return famRows.get(id)?.name||known?.name||(issue&&rows(issue).family_name)||(id?'Family #'+id:'Family');};
  const fam=id=>{const known=(state.families||[]).find(f=>f.id===Number(id)&&!f.archived_at);return known?`<a class="journal-fam" href="#vault/${known.id}" title="Xem thông tin Kho của Family này">${escape(famName(id))}</a>`:`<b>${escape(famName(id))}</b>`;};
  const val=(k,v)=>{const text=String(auditValue(k,v));return escape(text.length>40?text.slice(0,40)+'…':text);};
  const diff=(c,skip=[])=>Object.keys({...c.before,...c.after}).filter(k=>auditLabels[k]&&!journalHidden.has(k)&&!auditHiddenFields.has(k)&&!skip.includes(k)&&!same(c.before?.[k],c.after?.[k]));
  const parts=(c,keys)=>keys.slice(0,3).map(k=>`${escape(auditLabels[k])}: ${val(k,c.before?.[k])} → ${val(k,c.after?.[k])}`).join(', ')+(keys.length>3?', …':'');
  const who=mail=>`<b>${escape(mail||'')}</b>`,lines=[],has=table=>changes.some(c=>c.table===table);
  for(const c of changes){const r=rows(c),add=!c.before,gone=!c.after;
    if(c.table==='members'){
      if(add)lines.push(`Thêm khách ${who(r.email)} vào ${fam(r.family_id)}${r.expires_at?` · hạn ${day(r.expires_at)}`:''}`);
      else if(gone){if(!changes.some(x=>x.table==='archived_customers'&&!x.before&&x.after?.email===r.email))lines.push(`Xóa khách ${who(r.email)} khỏi ${fam(r.family_id)}`);}
      else{const moved=!same(c.before.family_id,c.after.family_id),cycle=!same(c.before.joined_at,c.after.joined_at)&&!same(c.before.expires_at,c.after.expires_at),keys=diff(c,['family_id',...(cycle?['joined_at','expires_at']:[])]);
        if(moved)lines.push(`${who(c.after.email)}: ${fam(c.before.family_id)} → ${fam(c.after.family_id)}`);
        // Both dates moved (Bù ngày, Gia hạn): one «chu kỳ» part.
        const bits=[...(cycle?[`chu kỳ ${val('joined_at',c.before.joined_at)}–${val('expires_at',c.before.expires_at)} → ${val('joined_at',c.after.joined_at)}–${val('expires_at',c.after.expires_at)}`]:[]),...(keys.length?[parts(c,keys)]:[])];if(bits.length)lines.push(`${who(c.after.email)}: ${bits.join(', ')}`);}
    }else if(c.table==='families'){
      if(add)lines.push(`Thêm ${fam(c.id)}${mails.get(Number(r.manager_id))?` · ${who(mails.get(Number(r.manager_id)))}`:''}`);
      else if(gone)lines.push(`Xóa ${fam(c.id)}`);
      else if(!c.before.archived_at&&c.after.archived_at)lines.push(`Lưu trữ ${fam(c.id)}${mails.get(Number(c.after.manager_id))?` · ${who(mails.get(Number(c.after.manager_id)))}`:''}`); // a Family put away: one line, whatever else changed
      else{if(c.before.archived_at&&!c.after.archived_at)lines.push(`Khôi phục ${fam(c.id)}`);
        if(!same(c.before.manager_id,c.after.manager_id)){const from=mails.get(Number(c.before.manager_id)),to=mails.get(Number(c.after.manager_id));if(from&&to)lines.push(`${fam(c.id)}: mail chủ ${who(from)} → ${who(to)}`);else if(!changes.some(x=>x.table==='issues'&&x.before&&x.after&&!same(x.before.subject_email,x.after.subject_email)))lines.push(`${fam(c.id)}: đổi mail chủ`);}
        const keys=diff(c,['archived_at','manager_id']);if(keys.length)lines.push(`${fam(c.id)}: ${parts(c,keys)}`);}
    }else if(c.table==='issues'){
      const where=r.family_id?fam(r.family_id):`<b>${escape(r.family_name||'')}</b>`;
      if(add)lines.push(`Báo lỗi ${who(r.subject_email)} · ${where}: ${escape(r.title||'')}`);
      else if(gone)lines.push(`Xóa lỗi ${who(r.subject_email)} · ${where}`);
      else{// The parts that matter on the board: status, the new mail, the text; the fix details stay in Xem chi tiết.
        const bits=[];if(!same(c.before.status,c.after.status))bits.push(`${val('status',c.before.status)} → ${val('status',c.after.status)}`);if(!same(c.before.subject_email,c.after.subject_email))bits.push(`đổi sang ${who(c.after.subject_email)}`);
        const keys=diff(c,['family_name','family_id','status','subject_email','resolution','resolution_email','original_email']);if(keys.length)bits.push(parts(c,keys));if(bits.length)lines.unshift(`Lỗi ${who(c.before.subject_email)} · ${where}: ${bits.join(', ')}`);}
    }else if(c.table==='archived_customers'){if(add)lines.push(String(r.reason||'').startsWith('Bảo lưu')?`❄ Bảo lưu khách ${who(r.email)} · rời ${escape(r.family_name||'')} · ${escape(String(r.reason).replace(/^Bảo lưu hạn /,'').replace(/\.$/,''))}`:`Lưu trữ khách ${who(r.email)}${r.family_name?` · ${escape(r.family_name)}`:''}`);else if(gone)lines.push(`Khôi phục khách ${who(r.email)}`);}
    else if(c.table==='renewal_history'){if(add)lines.push(`Gia hạn ${who(r.email)}: hạn ${val('expires_at',r.old_expires_at)} → ${val('expires_at',r.new_expires_at)}`);else if(gone)lines.push(`Xóa lượt gia hạn ${who(r.email)}`);else{const keys=diff(c);if(keys.length)lines.push(`Lượt gia hạn ${who(r.email)}: ${parts(c,keys)}`);}}
    else if(c.table==='new_purchase_history'){if(!has('members')){if(add)lines.push(`Mua mới ${who(r.email)}`);else if(gone)lines.push(`Xóa lượt mua mới ${who(r.email)}`);else{const keys=diff(c);if(keys.length)lines.push(`Lượt mua mới ${who(r.email)}: ${parts(c,keys)}`);}}}
    else if(c.table==='other_purchases'){if(add)lines.push(`Thêm sản phẩm ${escape(auditValue('product',r.product))} · ${who(r.email)}`);else if(gone)lines.push(`Xóa sản phẩm ${escape(auditValue('product',r.product))} · ${who(r.email)}`);else{const keys=diff(c);if(keys.length)lines.push(`Sản phẩm ${who(r.email)}: ${parts(c,keys)}`);}}
    else if(c.table==='accounts'&&!has('families')&&!add&&!gone&&!same(c.before.email,c.after.email))lines.push(`Mail quản lý ${who(c.before.email)} → ${who(c.after.email)}`);
  }
  const notes=(entry.notes||[]).map(n=>String(n).replace(/^(Cá nhân|Hệ thống):\s*/,''));
  if(!lines.length)return escape(notes.length?notes.join(' · '):String(entry.message||'').replace(new RegExp('^'+String(entry.action||'').replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'( · )?'),'').replace(/(^| · )(Cá nhân|Hệ thống):\s*/g,'$1'));
  const more=Math.max(0,lines.length-4)+Math.max(0,(entry.change_count||0)-changes.length);
  return lines.slice(0,4).map(l=>`<div>${l}</div>`).join('')+(more?`<div class="subtext">+ ${more} thay đổi khác · bấm Xem chi tiết</div>`:'');
}
async function loadJournal(){
  const token=++journalToken;try{const data=await api('journal?'+new URLSearchParams({search:journalSearch,category:journalCategory,page:journalPage}));if(token!==journalToken||route()[0]!=='journal'||!$('#journal-list'))return;$('#journal-list').innerHTML=(data.entries.length?`<div class="table-wrap"><table><thead><tr><th>THỜI GIAN</th><th>THAO TÁC</th><th>NỘI DUNG</th><th>CHI TIẾT</th></tr></thead><tbody>${data.entries.map(e=>`<tr><td>${date(e.created_at)}<span class="subtext">${escape(e.actor)}</span></td><td>${journalAction(e)}</td><td class="journal-message">${e.kind==='audit'?journalSummary(e):escape(String(e.message||'').replace(/^(Cá nhân|Hệ thống):\s*/,''))}</td><td>${btn('journal-details','Xem chi tiết','secondary tiny',`data-kind="${e.kind}" data-id="${e.id}"`)}${e.undo==='ok'?btn('journal-undo','↶ Hoàn tác','secondary tiny journal-undo',`data-id="${e.id}" title="Đưa dữ liệu về như trước thao tác này"`):e.undo==='done'?'<span class="journal-undone">Đã hoàn tác</span>':''}</td></tr>`).join('')}</tbody></table></div>`:empty('Chưa có nhật ký phù hợp','Điều chỉnh tìm kiếm hoặc thực hiện một thao tác.'))+`<div class="journal-pages"><span>${data.total} mục · Trang ${data.page}</span>${btn('journal-page','← Trước','secondary tiny',`data-page="${Math.max(1,data.page-1)}" ${data.page<=1?'disabled':''}`)}${btn('journal-page','Sau →','secondary tiny',`data-page="${data.page+1}" ${data.page*data.page_size>=data.total?'disabled':''}`)}</div>`;labelTables();}catch(error){if(token===journalToken&&$('#journal-list'))$('#journal-list').innerHTML='<p class="error-box">'+escape(error.message)+'</p>';}
}
const auditLabels={accounts:'Email quản lý',families:'Family',members:'Khách',archived_customers:'Khách lưu trữ',renewal_history:'Lịch sử gia hạn',new_purchase_history:'Lịch sử mua mới',other_purchases:'Sản phẩm khác',issues:'Lỗi',email:'Email',subject_email:'Mail gặp lỗi',original_email:'Mail báo lỗi ban đầu',customer_name:'Tên khách',contact:'Contact',name:'Tên',title:'Nội dung lỗi',note:'Ghi chú',joined_at:'Ngày mua',expires_at:'Ngày hết hạn',payment_status:'Thanh toán',amount:'Số tiền',plan_months:'Gói tháng',status:'Trạng thái lỗi',resolution_note:'Kết quả fix',resolution_email:'Mail sau fix',resolution:'Lựa chọn khi fix',renewal_status:'Trạng thái gia hạn'};
Object.assign(auditLabels,{purchase_source:'Nguồn mua',trial_date:'Ngày trial',reported_on:'Ngày lỗi',service:'Dịch vụ',product:'Sản phẩm',family_name:'Tên Family',manager_email:'Mail quản lý',old_expires_at:'Hạn cũ',new_expires_at:'Hạn mới',old_purchase_at:'Ngày mua cũ',new_purchase_at:'Ngày mua mới',paid_at:'Ngày nhận tiền',renewal_amount:'Tiền gia hạn',renewal_paid_at:'Ngày nhận tiền gia hạn',renewal_note:'Ghi chú gia hạn',declined_at:'Ngày chọn Không gia hạn',membership_status:'Trạng thái thành viên',archived_at:'Ngày lưu trữ',restored_at:'Ngày khôi phục',reason:'Lý do lưu trữ',done_at:'Ngày Đã fix',target_type:'Loại mail',snapshot:'Hồ sơ khách đã lưu'});
const auditHiddenFields=new Set(['id','revision','renewal_revision','target_id','family_id','manager_id','member_id','archive_id','restored_member_id','original_member_id','family_archive_id','created_at','updated_at','created_by','restored_by']);
function auditValue(key,value){
  if(value===null||value===undefined||value==='')return '—';
  const labels={payment_status:payments,renewal_status:renewalLabels,membership_status:memberships,status:issueStatuses,service:products,target_type:{manager:'Mail quản lý',member:'Mail khách'},resolution:{keep:'Giữ nguyên mail',replace:'Đổi sang mail mới'}}[key];
  if(labels)return labels[value]||value;
  if(['trial_date','reported_on','joined_at','expires_at','old_expires_at','new_expires_at','old_purchase_at','new_purchase_at','paid_at','renewal_paid_at'].includes(key))return day(value);
  if(['done_at','archived_at','restored_at','declined_at'].includes(key))return date(value);
  if(['amount','renewal_amount'].includes(key))return Number(value).toLocaleString('vi-VN')+'\u00a0₫';
  return value;
}
function journalDetails(entry){
  const changes=entry.changes||[];return `<p>${date(entry.created_at)} · ${escape(entry.actor||'Cá nhân')}</p><p>${escape(entry.message)}</p>`+(changes.length?changes.map(c=>{const keys=[...new Set([...Object.keys(c.before||{}),...Object.keys(c.after||{})])].filter(k=>!auditHiddenFields.has(k)&&JSON.stringify(c.before?.[k])!==JSON.stringify(c.after?.[k]));if(!keys.length)return '';return `<section class="audit-change"><h3>${auditLabels[c.table]||escape(c.table)} #${c.id} <span class="badge ${!c.before?'green':!c.after?'red':'amber'}">${!c.before?'Thêm':!c.after?'Xóa':'Sửa'}</span></h3>${keys.map(k=>`<div class="audit-value"><strong>${escape(auditLabels[k]||k)}</strong><span><b>Trước:</b> ${escape(auditValue(k,c.before?.[k]))}</span><span><b>Sau:</b> ${escape(auditValue(k,c.after?.[k]))}</span></div>`).join('')}</section>`;}).join(''):'<p>Nhật ký cũ chỉ có nội dung thao tác. Chi tiết trước/sau được lưu từ bản cập nhật này.</p>');
}

// Keep navigation and paging independent of mutation actions.
document.addEventListener('click',event=>{
  const button=event.target.closest('[data-action="list-page"],[data-action="open-customer-filter"],[data-action="customer-filter"]');if(!button)return;
  if(button.dataset.action==='customer-filter'){customerFilter=button.dataset.filter;listPages.customers=1;$('.filter-chips').outerHTML=customerFilterChips();$('#customer-table').innerHTML=filteredCustomers();labelTables();return;}
  if(button.dataset.action==='open-customer-filter'){customerFilter=button.dataset.filter;customerSearch='';listPages.customers=1;scrollPositions.set('#customers',0);location.hash='customers';return;}
  const key=button.dataset.list;listPages[key]=Number(button.dataset.page);const container=$({'customers':'#customer-table','products':'#product-table','families':'#family-table'}[key]);container.innerHTML=({customers:filteredCustomers,products:filteredProducts,families:familyTable}[key])();labelTables();container.closest('.card').scrollIntoView({block:'start'});
});
document.addEventListener('click',event=>{document.querySelectorAll('.more-actions[open]').forEach(menu=>{if(!menu.contains(event.target)||event.target.closest('button'))menu.open=false;});});
document.addEventListener('keydown',event=>{if(event.key==='Escape')document.querySelectorAll('.more-actions[open]').forEach(menu=>{menu.open=false;menu.querySelector('summary').focus();});});

// Menus remain native details controls for mouse, touch and keyboard access.
document.addEventListener('click',event=>{
  if(event.target.closest('.skip-link')){event.preventDefault();$('#main').focus();$('#main').scrollIntoView({block:'start'});}
  document.querySelectorAll('.header-more[open]').forEach(menu=>{if(!menu.contains(event.target)||event.target.closest('[data-action],a'))menu.open=false;});
  // Thêm (phones only; on a computer every page is listed in the sidebar)
  const more=document.querySelector('.nav-more'),toggle=event.target.closest('.nav-more-toggle');
  if(more&&(toggle||(more.classList.contains('open')&&(!more.contains(event.target)||event.target.closest('a')))))navMore(toggle?!more.classList.contains('open'):false);
});
function navMore(open){const more=document.querySelector('.nav-more');if(!more)return;more.classList.toggle('open',open);more.querySelector('.nav-more-toggle').setAttribute('aria-expanded',String(open));}
document.addEventListener('keydown',event=>{if(event.key==='Escape'){document.querySelectorAll('.header-more[open]').forEach(menu=>{menu.open=false;menu.querySelector('summary').focus();});if(document.querySelector('.nav-more.open')){navMore(false);document.querySelector('.nav-more-toggle').focus();}}});
// Start last: a page opened directly (refresh, bookmark) draws only after every top-level const above exists.
try {await refresh();} catch {$('#main').innerHTML='<div class="error-box">Không thể tải dữ liệu. Kiểm tra máy chủ rồi tải lại trang.</div>';}
setInterval(sync, 10000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync();});

// Copy highlight (0.65.0), on every page: tapping something to copy marks that cell and its whole row (bold), so the
// account being worked on stays easy to spot. The mark stays until the next copy, also when the page draws again
// (Kho codes, Nháp trial updates): it is found again by the copy button's own attributes. Copy buttons outside a row
// (Copy tất cả mail, Copy mail of a column…) mark nothing.
const copyMark={key:'',cell:null,row:null,queued:false};
const copySource=el=>el?.closest?.('[data-action="copy-info"],[data-vault-action$="-copy"]');
const copyRowOf=el=>el.closest('tr,.vault-card,.issue-card,li');
function copyKey(el){return ['data-action','data-vault-action','data-id','data-copy-label','data-copy'].filter(a=>el.hasAttribute(a)).map(a=>`[${a}="${CSS.escape(el.getAttribute(a))}"]`).join('');}
function paintCopyMark(source){
  copyMark.cell?.classList.remove('copy-cell');copyMark.row?.classList.remove('copy-row');copyMark.cell=copyMark.row=null;
  const row=source&&copyRowOf(source);if(!row)return;
  copyMark.cell=source.closest('.info-line,td,.vault-tile,.vault-chip')||source;copyMark.row=row;copyMark.cell.classList.add('copy-cell');row.classList.add('copy-row');
}
// A tap on the empty part of a cell copies too (0.65.1), as if on its text: the cell (or the line of a cell with several
// lines) must hold exactly one copy button; buttons, links, fields and selected text keep their own behavior.
document.addEventListener('click',event=>{
  const target=event.target;if(event.defaultPrevented||event.button||!(target instanceof Element)||copySource(target))return;
  if(target.closest('button,a,input,textarea,select,label,summary,details,[contenteditable="true"],[role="button"]')||String(getSelection?.()||'').trim())return;
  const zone=target.closest('.info-line,td,.vault-tile');if(!zone||!copyRowOf(zone))return;
  const sources=[...zone.querySelectorAll('[data-action="copy-info"],[data-vault-action$="-copy"]')].filter(el=>!el.classList.contains('code-chip'));
  if(sources.length===1&&!sources[0].disabled)sources[0].click();
});
document.addEventListener('click',event=>{const source=copySource(event.target);if(!source||!copyRowOf(source))return;copyMark.key=copyKey(source);paintCopyMark(source);
  // The page's own handler may draw the rows again right after the copy.
  setTimeout(()=>{if(!copyMark.cell?.isConnected)paintCopyMark(document.querySelector(copyMark.key));},0);});
new MutationObserver(()=>{if(!copyMark.key||copyMark.queued||(copyMark.cell?.isConnected&&copyMark.cell.classList.contains('copy-cell')&&copyMark.row?.classList.contains('copy-row')))return;copyMark.queued=true;
  requestAnimationFrame(()=>{copyMark.queued=false;if(copyMark.cell?.isConnected&&copyMark.cell.classList.contains('copy-cell')&&copyMark.row?.classList.contains('copy-row'))return;const source=document.querySelector(copyMark.key);if(source)paintCopyMark(source);else{copyMark.cell=copyMark.row=null;}});
}).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['class']});

// «✓ Đã copy» at the cell (0.73.0): a small mark on the cell just tapped, shown only once the copy really went through
// (every copy on the site goes through the clipboard calls below), for a moment, then gone.
(()=>{
  let tappedAt=0,flashTimer=0;document.addEventListener('click',event=>{if(copySource(event.target)||event.target.closest?.('td,.info-line,.vault-tile'))tappedAt=Date.now();},true);
  const flash=()=>{if(Date.now()-tappedAt>1500)return;const cell=copyMark.cell?.isConnected?copyMark.cell:null;if(!cell)return;
    document.querySelectorAll('.copy-flash').forEach(e=>e.remove());const tag=document.createElement('span');tag.className='copy-flash';tag.setAttribute('aria-hidden','true');tag.textContent='✓ Đã copy';
    cell.classList.add('has-copy-flash');cell.append(tag);clearTimeout(flashTimer);flashTimer=setTimeout(()=>{tag.remove();cell.classList.remove('has-copy-flash');},1100);};
  const clip=navigator.clipboard;if(clip?.writeText){const write=clip.writeText.bind(clip);try{clip.writeText=async text=>{const result=await write(text);setTimeout(flash,0);return result;};}catch{}}
  const exec=document.execCommand.bind(document);document.execCommand=(command,...rest)=>{const ok=exec(command,...rest);if(ok&&String(command).toLowerCase()==='copy')setTimeout(flash,0);return ok;};
})();
