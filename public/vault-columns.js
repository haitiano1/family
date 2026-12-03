// Kho tài khoản: which columns the list shows, in which order and how wide. The choice is the user's own
// (Tùy chỉnh cột, dragging a header, dragging a header's right edge) and is kept per browser by vault.js.
// Mail Family can move but not be hidden; # stays first and the edit / delete buttons stay last.
export const VAULT_COLUMNS = {
  mail: { label: 'MAIL FAMILY', name: 'Mail Family', width: 240, min: 130, max: 520 },
  trial: { label: 'NGÀY TRIAL', name: 'Ngày trial', width: 106, min: 78, max: 240 },
  password: { label: 'MẬT KHẨU', name: 'Mật khẩu', width: 160, min: 90, max: 400 },
  key: { label: 'KHÓA 2FA', name: 'Khóa 2FA', width: 190, min: 90, max: 460 },
  code: { label: 'MÃ 2FA', name: 'Mã 2FA', width: 132, min: 104, max: 240 },
  recovery: { label: 'MAIL KHÔI PHỤC', name: 'Mail khôi phục', width: 200, min: 90, max: 460 },
  note: { label: 'NOTE', name: 'Note', width: 180, min: 70, max: 640 }
};
export const VAULT_COLUMN_KEYS = Object.keys(VAULT_COLUMNS);
export const VAULT_NUMBER = { width: 44, min: 32, max: 96 };
const isColumn = key => VAULT_COLUMN_KEYS.includes(key);
const limits = key => key === 'num' ? VAULT_NUMBER : VAULT_COLUMNS[key];
export const vaultDefaultWidth = key => limits(key).width;
export function vaultClampWidth(key, width) {
  const { min, max, width: base } = limits(key), value = typeof width === 'number' ? width : Number(width ?? NaN);
  return Number.isFinite(value) ? Math.round(Math.min(max, Math.max(min, value))) : base;
}

// Saved data → a usable layout: unknown columns dropped, missing ones added at the end, widths kept in range.
// No widths means the list sizes itself to its content (the first drag on an edge fixes every width).
export function vaultLayout(saved) {
  const order = [];
  for (const key of Array.isArray(saved?.order) ? saved.order : []) if (isColumn(key) && !order.includes(key)) order.push(key);
  for (const key of VAULT_COLUMN_KEYS) if (!order.includes(key)) order.push(key);
  const hidden = [];
  for (const key of Array.isArray(saved?.hidden) ? saved.hidden : []) if (isColumn(key) && key !== 'mail' && !hidden.includes(key)) hidden.push(key);
  let widths = null;
  if (saved?.widths && typeof saved.widths === 'object' && !Array.isArray(saved.widths)) {
    widths = {};
    for (const key of ['num', ...VAULT_COLUMN_KEYS]) widths[key] = vaultClampWidth(key, Object.hasOwn(saved.widths, key) ? saved.widths[key] : NaN);
  }
  return { order, hidden, widths };
}
export const vaultShownColumns = layout => layout.order.filter(key => !layout.hidden.includes(key));

// A header dropped on another one: the column goes just before or just after it.
export function vaultMoveColumn(order, key, target, after = false) {
  if (key === target || !order.includes(key) || !order.includes(target)) return [...order];
  const rest = order.filter(k => k !== key), at = rest.indexOf(target) + (after ? 1 : 0);
  return [...rest.slice(0, at), key, ...rest.slice(at)];
}
// ↑ / ↓ in Tùy chỉnh cột.
export function vaultShiftColumn(order, key, step) {
  const from = order.indexOf(key), to = from + step;
  if (from < 0 || to < 0 || to >= order.length) return [...order];
  const next = [...order]; [next[from], next[to]] = [next[to], next[from]];
  return next;
}
