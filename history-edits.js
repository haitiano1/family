import { today } from './domain.js';
// Thống kê: fix or remove a recorded renewal or first purchase, and record the money of the current period.
// Removing keeps the row with deleted_at set: it leaves every total and list, and a later edit of the customer cannot
// bring the first purchase back (recordNewPurchase only adds one when none exists for that customer).
const PAYMENTS = ['unknown', 'unpaid', 'partial', 'paid'];
export function initHistoryEdits(db, { fail, text, calendarDate, log }) {
  const one = (sql, ...args) => db.prepare(sql).get(...args), run = (sql, ...args) => db.prepare(sql).run(...args);
  const amountOf = value => { const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value; if (!Number.isSafeInteger(n) || n < 0 || n > 1000000000) fail('Số tiền phải là số nguyên từ 0 đến 1 tỷ đồng.'); return n; };
  const live = (table, id, label) => { const row = one(`SELECT * FROM ${table} WHERE id=?`, id); if (!row || row.deleted_at) fail(`Không tìm thấy ${label}. Có thể đã bị xóa; tải lại trang.`, 404); return row; };
  const atomic = operation => { db.exec('SAVEPOINT history_edit'); try { const result = operation(); db.exec('RELEASE history_edit'); return result; } catch (error) { db.exec('ROLLBACK TO history_edit; RELEASE history_edit'); throw error; } };
  function editRenewal(id, data) {
    const row = live('renewal_history', id, 'lượt gia hạn'), amount = amountOf(data.amount), note = text(data.note);
    const paid = calendarDate(data.paid_at); if (!paid) fail('Nhập ngày nhận tiền.'); if (paid > today()) fail('Ngày nhận tiền không được ở tương lai.');
    return atomic(() => {
      run('UPDATE renewal_history SET amount=?,paid_at=?,note=? WHERE id=?', amount, paid, note, id);
      log(`Cá nhân: sửa lượt gia hạn #${id} của ${row.email}: ${row.amount} → ${amount} VND, nhận tiền ${paid}`);
      return { ok: true, history: one('SELECT * FROM renewal_history WHERE id=?', id) };
    });
  }
  function deleteRenewal(id) {
    const row = live('renewal_history', id, 'lượt gia hạn');
    return atomic(() => {
      run('UPDATE renewal_history SET deleted_at=? WHERE id=?', new Date().toISOString(), id);
      log(`Cá nhân: xóa lượt gia hạn #${id} của ${row.email} (${row.amount} VND) khỏi thống kê; hạn của khách giữ nguyên`);
      return { ok: true };
    });
  }
  function editPurchase(id, data) {
    const row = live('new_purchase_history', id, 'lượt mua mới'), amount = amountOf(data.amount), note = text(data.note);
    const status = data.payment_status ?? row.payment_status; if (!PAYMENTS.includes(status)) fail('Trạng thái thanh toán không hợp lệ.');
    return atomic(() => {
      run('UPDATE new_purchase_history SET amount=?,payment_status=?,note=? WHERE id=?', amount, status, note, id);
      log(`Cá nhân: sửa lượt mua mới #${id} của ${row.email}: ${row.amount} → ${amount} VND`);
      return { ok: true, purchase: one('SELECT * FROM new_purchase_history WHERE id=?', id) };
    });
  }
  function deletePurchase(id) {
    const row = live('new_purchase_history', id, 'lượt mua mới');
    return atomic(() => {
      run('UPDATE new_purchase_history SET deleted_at=? WHERE id=?', new Date().toISOString(), id);
      log(`Cá nhân: xóa lượt mua mới #${id} của ${row.email} (${row.amount} VND) khỏi thống kê; hồ sơ khách giữ nguyên`);
      return { ok: true };
    });
  }
  // Money for the period the customer already has (bought, not yet paid): dates stay, and the first purchase of this
  // period in Khách mua mới gets the same amount, so revenue shows it.
  function recordPayment(id, data) {
    const m = one('SELECT * FROM members WHERE id=?', id); if (!m) fail('Không tìm thấy khách.', 404);
    if (!Number.isSafeInteger(data.revision) || data.revision !== m.renewal_revision) fail('Thông tin khách đã thay đổi. Đóng hộp thoại, tải lại trang rồi thử lại.', 409);
    const status = data.payment_status || 'paid'; if (!['paid', 'partial'].includes(status)) fail('Chọn Đã thanh toán đủ hoặc Thanh toán một phần.');
    const amount = amountOf(data.amount); if (!amount) fail('Nhập số tiền đã nhận.');
    return atomic(() => {
      run('UPDATE members SET payment_status=?,amount=?,renewal_revision=renewal_revision+1 WHERE id=?', status, amount, id);
      const synced = run("UPDATE new_purchase_history SET payment_status=?,amount=? WHERE member_id=? AND joined_at=? AND deleted_at=''", status, amount, id, m.joined_at).changes;
      log(`Cá nhân: thu tiền kỳ hiện tại khách #${id} (${m.email}): ${amount} VND, ${status === 'paid' ? 'đã thanh toán đủ' : 'thanh toán một phần'}; hạn giữ nguyên ${m.expires_at || 'chưa đặt'}`);
      return { ok: true, purchase_updated: synced > 0 };
    });
  }
  return { editRenewal, deleteRenewal, editPurchase, deletePurchase, recordPayment };
}
