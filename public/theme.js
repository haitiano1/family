// Chế độ tối (0.42.0). Loaded as a plain script in <head>, before the page is drawn, so the page never flashes white.
// Dark from 22:00 to 7:00 by this device's clock. The switch in the header changes the theme until the next change of
// the schedule (turned off at 23:00 → light until 22:00 the next evening; turned on at 15:00 → dark until 7:00).
// Each browser keeps its own choice (localStorage). Printing always uses the light theme.
(function (root) {
  'use strict';
  const KEY = 'family-theme', START = 22, END = 7;
  const BAR = { dark: '#0d0c0b' };

  const scheduled = now => { const h = now.getHours(); return h >= START || h < END ? 'dark' : 'light'; };
  const at = (now, days, hour) => { const d = new Date(now.getTime()); d.setDate(d.getDate() + days); d.setHours(hour, 0, 0, 0); return d; };
  // When the schedule changes next: 7:00 during the night, 22:00 during the day.
  const nextChange = now => { const h = now.getHours(); return h >= START ? at(now, 1, END) : h < END ? at(now, 0, END) : at(now, 0, START); };

  function memoryStorage() { const map = new Map(); return { getItem: k => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: k => map.delete(k) }; }
  function read(storage) {
    try { const saved = JSON.parse(storage.getItem(KEY) || 'null'); return saved && (saved.theme === 'dark' || saved.theme === 'light') && Number.isFinite(saved.until) ? saved : null; } catch { return null; }
  }
  // { theme, manual, until }: manual when the switch overrides the schedule; until is when that ends (or the schedule changes).
  function state(now, storage) {
    const auto = scheduled(now), saved = read(storage);
    if (saved && saved.theme !== auto && now.getTime() < saved.until) return { theme: saved.theme, manual: true, until: saved.until };
    return { theme: auto, manual: false, until: nextChange(now).getTime() };
  }
  function toggle(now, storage) {
    const theme = state(now, storage).theme === 'dark' ? 'light' : 'dark';
    try { if (theme === scheduled(now)) storage.removeItem(KEY); else storage.setItem(KEY, JSON.stringify({ theme, until: nextChange(now).getTime() })); } catch { /* the choice lasts until the page is closed */ }
    return state(now, storage);
  }
  // When the theme changes by itself next, as words: "7:00 sáng mai", "22:00 tối nay".
  function nextFlip(s, now) {
    const when = s.manual ? nextChange(new Date(s.until)) : new Date(s.until);
    const today = at(now, 0, 0).getTime(), day = at(when, 0, 0).getTime();
    const word = day === today ? 'nay' : day === at(now, 1, 0).getTime() ? 'mai' : `${when.getDate()}/${when.getMonth() + 1}`;
    return `${when.getHours()}:00 ${when.getHours() < 12 ? 'sáng' : 'tối'} ${word}`;
  }
  function describe(s, now, toggled) {
    if (s.theme === 'dark') return `${toggled ? 'Đã bật chế độ tối' : `Chế độ tối đang bật${s.manual ? ' (bật tay)' : ''}`}. Tự tắt lúc ${nextFlip(s, now)}.`;
    return `${toggled ? 'Đã tắt chế độ tối' : `Chế độ tối đang tắt${s.manual ? ' (tắt tay)' : ''}`}. Tự bật ${s.manual ? 'lại ' : ''}lúc ${nextFlip(s, now)}.`;
  }

  const api = { KEY, START, END, scheduled, nextChange, state, toggle, describe };
  root.familyTheme = api;
  if (typeof document === 'undefined') return;

  let store;
  try { store = root.localStorage; store.getItem(KEY); } catch { store = memoryStorage(); }
  let printing = false;
  function apply() {
    const now = new Date(), s = state(now, store), html = document.documentElement, theme = printing ? 'light' : s.theme;
    if (html.dataset.theme !== theme) html.dataset.theme = theme;
    const bar = document.querySelector('meta[name="theme-color"]');
    if (bar) { if (!bar.dataset.light) bar.dataset.light = bar.content; bar.content = theme === 'dark' ? BAR.dark : bar.dataset.light; }
    const button = document.getElementById('theme-switch');
    if (button) { button.setAttribute('aria-checked', String(s.theme === 'dark')); button.title = describe(s, now, false) + ' Bấm để đổi.'; }
    return s;
  }
  api.apply = apply;
  // Used by the header switch: returns the text to show.
  api.flip = () => { const now = new Date(), s = toggle(now, store); apply(); return describe(s, now, true); };
  apply();
  document.addEventListener('DOMContentLoaded', apply);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) apply(); });
  root.addEventListener('focus', apply);
  root.addEventListener('storage', event => { if (event.key === KEY) apply(); });
  root.addEventListener('beforeprint', () => { printing = true; apply(); });
  root.addEventListener('afterprint', () => { printing = false; apply(); });
  setInterval(apply, 30000);
})(typeof window !== 'undefined' ? window : globalThis);
