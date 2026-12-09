import {familyDue} from './domain.js';
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const day=value=>value?escape(String(value).split('-').reverse().join('/')):'—';
const monthLabel=value=>value==='all'?'Toàn bộ lịch sử':'Tháng '+value.slice(5)+'/'+value.slice(0,4);
const money=value=>Number(value).toLocaleString('vi-VN')+'\u00a0₫';
const timestamp=value=>Number.isFinite(Date.parse(value))?new Date(value).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'}):'Chưa rõ thời điểm';
const payments={unknown:'Chưa ghi nhận',unpaid:'Chưa thanh toán',partial:'Thanh toán một phần',paid:'Đã thanh toán'};
let active;
const cards=items=>`<div class="stats stats-three">${items.map(([label,value])=>`<div class="card stat"><h3>${label}</h3><strong>${escape(value)}</strong></div>`).join('')}</div>`;
function pagination(data,attribute,label){return `<div class="section-heading statistics-pagination"><p>${data.total} ${label} · Trang ${data.page}/${Math.max(1,Math.ceil(data.total/data.page_size))}</p><div class="row-actions"><button class="secondary tiny" ${attribute}="${data.page-1}" ${data.page<=1?'disabled':''}>← Trước</button><button class="secondary tiny" ${attribute}="${data.page+1}" ${data.page*data.page_size>=data.total?'disabled':''}>Sau →</button></div></div>`;}
export function unmountStatistics(){if(!active)return;active.controller?.abort();clearTimeout(active.timer);active.container.removeEventListener('change',active.change);active.container.removeEventListener('input',active.input);active.container.removeEventListener('click',active.click);active=null;}
// Rows on screen, for Sửa / Xóa (the dialogs live in app.js).
export function statisticsRow(kind,id){return active?.rows?.[kind]?.get(id)||null;}
const rowActions=(kind,h)=>`<div class="row-actions"><button type="button" class="secondary tiny" data-action="history-edit" data-kind="${kind}" data-id="${h.id}">Sửa</button><button type="button" class="danger tiny" data-action="history-delete" data-kind="${kind}" data-id="${h.id}">Xóa</button></div>`;
export function mountStatistics(container,{today,api,customerInfo,handled=null,toast=null}){
  if(active?.container===container){Object.assign(active,{today,handled,toast});load(active);return;}
  unmountStatistics();
  const view={container,api,customerInfo,today,handled,toast,month:today.slice(0,7),followCurrent:true,search:'',page:1,newPage:1,token:0};active=view;
  container.innerHTML=`<section class="card hero"><div class="hero-copy"><span class="eyebrow">GIA HẠN & MUA MỚI</span><h1>Thống kê</h1><p>Theo dõi khách gia hạn, khách mua mới và số tiền đã ghi nhận theo tháng.</p><details class="help-disclosure"><summary>Cách tính thống kê</summary><p>Gia hạn tính vào tháng của hạn cũ, sau khi đã trả đủ và xác nhận hạn mới. Mua mới tính theo Ngày mua khi chọn trạng thái Mua mới. Ngày nhận tiền được giữ riêng để đối chiếu.</p></details></div></section><section class="card"><div class="toolbar"><div class="statistics-field"><label for="statistics-month">Tháng thống kê</label><select id="statistics-month"><option value="${view.month}">${monthLabel(view.month)}</option><option value="all">Toàn bộ lịch sử</option></select></div><div class="statistics-field"><label for="statistics-search">Tìm khách trong lịch sử</label><input id="statistics-search" maxlength="200" placeholder="Tìm tên, email, Family hoặc ghi chú…"></div></div><p class="subtext">Bộ lọc tháng áp dụng cho cả hai bảng. Tìm kiếm chỉ lọc danh sách, không thay đổi tổng tháng.</p><p id="statistics-error" role="alert"></p></section><div id="statistics-totals"></div><section class="card"><h2>Lịch sử gia hạn</h2><div id="statistics-history" aria-live="polite"><p>Đang tải lịch sử…</p></div></section><section class="card" id="statistics-new-purchases"><h2>Khách mua mới</h2><details class="help-disclosure"><summary>Cách ghi nhận khách mua mới</summary><p>Lượt mua đầu được giữ ở tháng gốc khi khách đổi trạng thái, gia hạn hoặc được lưu trữ. Tiền là số tiền đã ghi nhận lúc đánh dấu Mua mới; Thu tiền kỳ đầu hoặc Sửa ở bảng này cập nhật số tiền. Bấm Xóa nếu ghi nhầm: lượt đó không còn tính vào doanh thu, hồ sơ khách giữ nguyên.</p></details><div id="statistics-new-totals"></div><div id="statistics-new-history" aria-live="polite"><p>Đang tải khách mua mới…</p></div></section><details class="card statistics-handled statistics-months-menu"><summary id="statistics-handled-title">Family đã xử lý <span class="handled-count" id="statistics-handled-count"></span></summary><p class="subtext">Gia hạn và Đổi Family đã làm ở Family cần xử lý (Tổng quan), mới nhất trước, theo tháng và ô tìm ở trên. Bấm × để xóa case khỏi danh sách: Family không đổi gì.</p><div id="statistics-handled-list" aria-live="polite"></div></details><details class="card statistics-months-menu"><summary>6 tháng gần nhất</summary><div id="statistics-months"><p>Đang tải thống kê…</p></div></details>`;
  view.change=event=>{if(event.target.id!=='statistics-month')return;view.month=event.target.value;view.followCurrent=false;view.page=1;view.newPage=1;clearTimeout(view.timer);load(view);};
  view.input=event=>{if(event.target.id!=='statistics-search')return;view.search=event.target.value;view.page=1;view.newPage=1;view.token++;view.controller?.abort();clearTimeout(view.timer);view.timer=setTimeout(()=>load(view),250);};
  view.click=event=>{const drop=event.target.closest('[data-handled-delete]');if(drop&&container.contains(drop)){hideHandled(view,drop);return;}const button=event.target.closest('[data-statistics-month],[data-statistics-page],[data-statistics-new-page]');if(!button||!container.contains(button))return;if(button.dataset.statisticsMonth){view.month=button.dataset.statisticsMonth;view.followCurrent=false;view.page=1;view.newPage=1;}else if(button.dataset.statisticsNewPage)view.newPage=Number(button.dataset.statisticsNewPage);else view.page=Number(button.dataset.statisticsPage);clearTimeout(view.timer);load(view);};
  container.addEventListener('change',view.change);container.addEventListener('input',view.input);container.addEventListener('click',view.click);load(view);
}
function labels(container){container.querySelectorAll('table').forEach(table=>{table.classList.add('record-table');const headers=[...table.querySelectorAll('th')].map(th=>th.textContent);table.querySelectorAll('tbody tr').forEach(tr=>[...tr.cells].forEach((td,i)=>td.dataset.label=headers[i]));});}
// ---------- Family đã xử lý (0.50.0) ----------
// Gia hạn and Đổi Family done in Family cần xử lý, from the app's own data (the last 200 days), newest first, a day
// per block with its count; the month picked and the search apply. × takes a case off the list (hidden_at): the
// Family and the "lúc 21:07" of its ngày trial stay as they are.
function handledList(view){
  const state=view.handled?.()||{},families=new Map([...(state.archived_families||[]),...(state.families||[])].map(f=>[f.id,f])),query=view.search.trim().toLowerCase();
  return (state.family_followups||[]).filter(r=>(r.action==='renew'||r.action==='switch')&&!r.hidden_at&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(r.acted_at)&&(view.month==='all'||r.acted_at.slice(0,7)===view.month))
    .map(row=>({row,family:families.get(row.family_id)||null}))
    .filter(({row,family})=>!query||[family?.name,family?.manager_email,row.note].some(text=>String(text||'').toLowerCase().includes(query)))
    .sort((a,b)=>b.row.acted_at.localeCompare(a.row.acted_at)||b.row.id-a.row.id);
}
function handledItem({row,family}){
  const when=row.acted_at.slice(0,10),time=row.acted_at.slice(11,16),name=family?`<a href="#family/${family.id}">${escape(family.name)}</a>${family.archived_at?' <span class="subtext">(đã lưu trữ)</span>':''}`:'<span class="subtext">Family đã xóa</span>';
  const [from,to]=row.action==='switch'?String(row.note).split(' → '):[];
  const what=row.action==='renew'
    ?`<span class="badge green">Gia hạn</span> <span>lúc <strong>${time}</strong> ngày ${day(when)}, ngày trial mới ${day(when)}, đến hạn tiếp ${day(familyDue(when))}</span>`
    :`<span class="badge blue">Đổi Family</span> <span>lúc <strong>${time}</strong> ngày ${day(when)}: từ <strong class="handled-mail">${escape(from||row.note)}</strong> sang <strong class="handled-mail">${escape(to||'')}</strong></span>`;
  return `<li class="handled-item"><div class="handled-main"><div class="handled-name">${name}</div><div class="handled-what">${what}</div>${row.due_on?`<div class="subtext">Lượt đến hạn ${day(row.due_on)}</div>`:''}</div><button type="button" class="icon-button handled-delete" data-handled-delete="${row.id}" title="Xóa khỏi danh sách" aria-label="Xóa case ${escape(family?.name||'')} khỏi Family đã xử lý">×</button></li>`;
}
function renderHandled(view){
  const box=view.container.querySelector('#statistics-handled-list');if(!box)return;
  // 0.53.1: under Lịch sử gia hạn and Khách mua mới, folded; the number of cases shows on the closed line.
  const count=view.container.querySelector('#statistics-handled-count');if(count){const n=view.handled?handledList(view).length:0;count.textContent=n?`· ${n} case`:'';}
  if(!view.handled){box.innerHTML='<p class="subtext">Không có dữ liệu Family cần xử lý.</p>';return;}
  const list=handledList(view);
  if(!list.length){box.innerHTML=`<p class="subtext">${view.search.trim()?'Không có case nào khớp tìm kiếm.':`Chưa có Family nào được xử lý trong ${view.month==='all'?'200 ngày gần đây':monthLabel(view.month).toLowerCase()}.`}</p>`;return;}
  const days=new Map();for(const item of list){const when=item.row.acted_at.slice(0,10);if(!days.has(when))days.set(when,[]);days.get(when).push(item);}
  const yesterday=new Date(Date.parse(view.today+'T12:00:00Z')-86400000).toISOString().slice(0,10);
  const renews=list.filter(i=>i.row.action==='renew').length;
  box.innerHTML=`<p class="handled-total"><strong>${list.length} case</strong> · ${renews} gia hạn · ${list.length-renews} đổi Family</p>`+[...days].map(([when,items])=>{
    const renew=items.filter(i=>i.row.action==='renew').length,label=when===view.today?'Hôm nay':when===yesterday?'Hôm qua':'';
    return `<div class="handled-day"><h3>${label?label+' · ':''}${day(when)} <span class="subtext">${[renew&&`${renew} gia hạn`,items.length-renew&&`${items.length-renew} đổi Family`].filter(Boolean).join(' · ')}</span></h3><ul class="handled-list">${items.map(handledItem).join('')}</ul></div>`;
  }).join('');
}
async function hideHandled(view,button){
  if(button.disabled)return;button.disabled=true;
  const id=Number(button.dataset.handledDelete);
  try{
    await view.api(`family-followups/${id}/handled`,{method:'DELETE'});
    const row=(view.handled?.()?.family_followups||[]).find(r=>r.id===id);if(row)row.hidden_at=new Date().toISOString();
    renderHandled(view);view.toast?.('Đã xóa case khỏi Family đã xử lý.',3000);
  }catch(error){button.disabled=false;view.toast?.(error.message,6000);}
}
async function load(view){
  if(active!==view)return;
  renderHandled(view);
  const token=++view.token;view.controller?.abort();view.controller=new AbortController();
  const query=new URLSearchParams({month:view.month,search:view.search,page:view.page,new_page:view.newPage});
  try{
    const data=await view.api('statistics?'+query,{signal:view.controller.signal});if(active!==view||token!==view.token)return;
    if(view.followCurrent&&view.month!==data.current_month){view.month=data.current_month;view.page=1;view.newPage=1;load(view);return;}
    const find=id=>view.container.querySelector('#'+id),selection=data.selected,purchases=data.new_purchases;
    find('statistics-error').textContent='';view.page=data.page;view.newPage=purchases.page;
    view.rows={renewal:new Map(data.rows.map(h=>[h.id,h])),purchase:new Map(purchases.rows.map(h=>[h.id,h]))};
    find('statistics-months').innerHTML=`<div class="table-wrap"><table class="statistics-table"><thead><tr><th scope="col">THÁNG</th><th scope="col">KHOẢNG THỜI GIAN</th><th scope="col">KHÁCH GIA HẠN</th><th scope="col">TIỀN GIA HẠN</th><th scope="col">KHÁCH MUA MỚI</th><th scope="col">TIỀN MUA MỚI</th></tr></thead><tbody>${data.months.map((m,i)=>`<tr><td><button class="secondary tiny" data-statistics-month="${m.month}">${monthLabel(m.month)}</button></td><td class="date-cell">${day(m.start_date)} → ${day(m.end_date)}</td><td class="numeric">${m.customers}</td><td class="money-cell">${money(m.amount)}</td><td class="numeric">${purchases.months[i].customers}</td><td class="money-cell">${money(purchases.months[i].amount)}</td></tr>`).join('')}</tbody></table></div>`;
    find('statistics-totals').innerHTML=`<section class="statistics-selection"><h2>Gia hạn · ${monthLabel(selection.month)}</h2><p>${selection.start_date?day(selection.start_date)+' → '+day(selection.end_date)+'. ':''}Đếm khách theo email khác nhau; cộng mọi lượt đã hoàn tất vào tháng của hạn cũ. Khách chờ thanh toán chưa trả đủ thì chưa được tính.</p></section>`+cards([['Khách gia hạn',selection.customers],['Lượt gia hạn',selection.renewals],['Tổng tiền gia hạn',money(selection.amount)]]);
    find('statistics-new-totals').innerHTML=`<p><strong>${monthLabel(selection.month)}</strong></p>`+cards([['Khách mua mới',purchases.selected.customers],['Lượt mua mới',purchases.selected.purchases],['Tiền mua mới đã ghi nhận',money(purchases.selected.amount)]]);
    const options=[...data.months.map(m=>m.month),'all'];if(!options.includes(view.month))options.unshift(view.month);
    find('statistics-month').innerHTML=options.map(month=>`<option value="${month}" ${month===view.month?'selected':''}>${monthLabel(month)}</option>`).join('');
    find('statistics-history').innerHTML=(data.rows.length?`<div class="table-wrap"><table class="statistics-table"><thead><tr><th scope="col">KHÁCH</th><th scope="col">FAMILY / GÓI</th><th scope="col">KỲ GIA HẠN</th><th scope="col">NGÀY XÁC NHẬN</th><th scope="col">TIỀN GIA HẠN</th><th scope="col">GHI CHÚ</th><th scope="col">THAO TÁC</th></tr></thead><tbody>${data.rows.map(h=>`<tr><td>${view.customerInfo(h,false)}</td><td>${escape(h.family_name)}<span class="subtext">${escape(h.plan_months)} tháng</span></td><td class="date-cell">${day(h.old_expires_at||h.new_purchase_at)} → ${day(h.new_expires_at)}</td><td class="date-cell">${timestamp(h.created_at)}</td><td class="money-cell"><strong>${money(h.amount)}</strong><span class="subtext">Nhận tiền: ${day(h.paid_at)}</span></td><td class="statistics-note">${escape(h.note||'—')}</td><td>${rowActions('renewal',h)}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty"><h3>Chưa có lượt gia hạn phù hợp</h3><p>Chọn tháng khác, xem toàn bộ lịch sử hoặc điều chỉnh tìm kiếm.</p></div>')+pagination(data,'data-statistics-page','lượt');
    find('statistics-new-history').innerHTML=(purchases.rows.length?`<div class="table-wrap"><table class="statistics-table"><thead><tr><th scope="col">KHÁCH</th><th scope="col">FAMILY / GÓI</th><th scope="col">NGÀY MUA</th><th scope="col">HẠN LÚC MUA</th><th scope="col">TIỀN ĐÃ GHI NHẬN</th><th scope="col">GHI CHÚ</th><th scope="col">THAO TÁC</th></tr></thead><tbody>${purchases.rows.map(h=>`<tr><td>${view.customerInfo(h,false)}</td><td>${escape(h.family_name)}<span class="subtext">${escape(h.plan_months)} tháng</span></td><td class="date-cell">${day(h.joined_at)}</td><td class="date-cell">${day(h.expires_at)}</td><td class="money-cell"><strong>${money(h.amount)}</strong><span class="subtext">${escape(payments[h.payment_status]||h.payment_status)}</span></td><td class="statistics-note">${escape(h.note||'—')}</td><td>${rowActions('purchase',h)}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty"><h3>Chưa có khách mua mới phù hợp</h3><p>Trong hồ sơ khách, chọn trạng thái Mua mới và điền Ngày mua để ghi nhận.</p></div>')+pagination(purchases,'data-statistics-new-page','lượt mua');
    labels(view.container);
  }catch(error){if(active===view&&token===view.token&&error.name!=='AbortError')view.container.querySelector('#statistics-error').textContent=error.message;}
}
