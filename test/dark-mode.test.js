// Chế độ tối (0.42.0): the generated dark stylesheet and the 22:00–7:00 schedule in public/theme.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { buildDarkCss, withGenerated, readSheets, toOklch, BEGIN, END, buildSkinCss, SKIN_SOURCE } from '../scripts/build-dark-css.mjs';

const root = path.resolve(import.meta.dirname, '..');
const read = name => readFileSync(path.join(root, 'public', name), 'utf8');

test('dark.css is generated from the current style.css and sync-status.css', () => {
  const current = read('dark.css');
  assert.equal(withGenerated(current, buildDarkCss(readSheets(root))), current, 'style.css changed: run node scripts/build-dark-css.mjs and commit public/dark.css');
});

test('the dark copies leave no light fill and no dark text behind', () => {
  const css = read('dark.css'), generated = css.slice(css.indexOf(BEGIN), css.indexOf(END));
  const hex = h => (h.length === 3 ? [...h].map(c => c + c).join('') : h);
  const colors = value => [...value.matchAll(/#([0-9a-f]{6}|[0-9a-f]{3})\b|rgba\((\d+), (\d+), (\d+), ([\d.]+)\)/gi)].map(m => (m[1] ? [0, 2, 4].map(i => parseInt(hex(m[1]).slice(i, i + 2), 16)).concat(1) : [+m[2], +m[3], +m[4], +m[5]]));
  let fills = 0, texts = 0;
  // The desktop sidebar is dark in both themes and the switch's knob stays white: copied as they are.
  const rules = [...generated.matchAll(/^\s*([^{}@\n][^{}\n]*) \{ ([^{}\n]*) \}$/gm)].filter(([, selector]) => !/\.app-sidebar\b|\.theme-switch-thumb\b/.test(selector));
  for (const [, prop, value] of rules.flatMap(([, , body]) => [...(' ' + body).matchAll(/[ ;](background(?:-color)?|color): ([^;]+);/g)])) {
    for (const color of colors(value)) {
      const [L] = toOklch(color);
      if (prop === 'color') { texts++; assert.ok(L >= 0.6, `dark text ${value}`); } else if (color[3] >= 0.5) { fills++; assert.ok(L < 0.66, `light fill ${value}`); }
    }
  }
  assert.ok(fills > 100 && texts > 100, `${fills} fills, ${texts} texts checked`);
  // Same selectors, without extra specificity: :where() around the theme switch.
  assert.match(generated, /:where\(html\[data-theme="dark"\]\) \.primary \{ background: var\(--blue\); color: #ffffff;/);
  assert.match(generated, /:root:where\(\[data-theme="dark"\]\) \{ color-scheme: dark;/);
  assert.match(generated, /@keyframes trial-new-dark \{/);
});

test('the pages load the dark theme before drawing; the customer pages stay light', () => {
  const index = read('index.html'), head = index.slice(0, index.indexOf('</head>'));
  assert.ok(head.indexOf('/sync-status.css') < head.indexOf('/dark.css'), 'dark.css after the other stylesheets');
  assert.match(head, /<script src="\/theme\.js"><\/script>/, 'a plain (blocking) script in <head>');
  assert.match(index, /<button type="button" id="theme-switch" class="theme-switch" role="switch" aria-checked="false" aria-label="Chế độ tối" data-action="toggle-theme">/);
  assert.ok(head.indexOf('/dark.css') < head.indexOf('/ao-moi.css') && head.indexOf('/ao-moi.css') < head.indexOf('/theme.js'), 'ao-moi.css after dark.css');
  assert.match(read('access.html'), /href="\/dark\.css"><link rel="stylesheet" href="\/ao-moi\.css"><script src="\/theme\.js"><\/script>/);
  for (const page of ['tra-cuu.html', 'kiem-tra.html']) assert.doesNotMatch(read(page), /theme\.js|dark\.css|ao-moi\.css/, page);
  assert.match(read('app.js'), /action==='toggle-theme'\)\{const text=window\.familyTheme\?\.flip\?\.\(\)/);
});

function theme() {
  const context = {};
  vm.runInNewContext(read('theme.js'), context);
  return context.familyTheme;
}
function storage() { const map = new Map(); return { map, getItem: k => (map.has(k) ? map.get(k) : null), setItem: (k, v) => map.set(k, String(v)), removeItem: k => map.delete(k) }; }
const at = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute); // December 2026, this computer's local time

test('the schedule: dark from 22:00 to 7:00', () => {
  const t = theme();
  for (const [hour, minute, expected] of [[21, 59, 'light'], [22, 0, 'dark'], [23, 30, 'dark'], [0, 0, 'dark'], [6, 59, 'dark'], [7, 0, 'light'], [12, 0, 'light']]) assert.equal(t.scheduled(at(5, hour, minute)), expected, `${hour}:${minute}`);
  assert.equal(t.nextChange(at(5, 15)).getTime(), at(5, 22).getTime());
  assert.equal(t.nextChange(at(5, 23)).getTime(), at(6, 7).getTime());
  assert.equal(t.nextChange(at(6, 3)).getTime(), at(6, 7).getTime());
  assert.equal(t.nextChange(new Date(2026, 11, 31, 23)).getTime(), new Date(2027, 0, 1, 7).getTime());
  const s = storage();
  assert.deepEqual({ ...t.state(at(5, 22, 30), s) }, { theme: 'dark', manual: false, until: at(6, 7).getTime() });
  assert.equal(t.describe(t.state(at(5, 22, 30), s), at(5, 22, 30), false), 'Chế độ tối đang bật. Tự tắt lúc 7:00 sáng mai.');
  assert.equal(t.describe(t.state(at(6, 2), s), at(6, 2), false), 'Chế độ tối đang bật. Tự tắt lúc 7:00 sáng nay.');
  assert.equal(t.describe(t.state(at(6, 15), s), at(6, 15), false), 'Chế độ tối đang tắt. Tự bật lúc 22:00 tối nay.');
});

test('turned off at night: light until 22:00 the next evening, then dark again by itself', () => {
  const t = theme(), s = storage();
  const off = t.toggle(at(5, 22, 30), s);
  assert.deepEqual({ ...off }, { theme: 'light', manual: true, until: at(6, 7).getTime() });
  assert.equal(t.describe(off, at(5, 22, 30), true), 'Đã tắt chế độ tối. Tự bật lại lúc 22:00 tối mai.');
  assert.equal(t.state(at(6, 2), s).theme, 'light');
  assert.equal(t.describe(t.state(at(6, 2), s), at(6, 2), false), 'Chế độ tối đang tắt (tắt tay). Tự bật lại lúc 22:00 tối nay.');
  assert.deepEqual({ ...t.state(at(6, 7), s) }, { theme: 'light', manual: false, until: at(6, 22).getTime() });
  assert.equal(t.state(at(6, 22), s).theme, 'dark');
  // Turned off after midnight: back at 22:00 the same day.
  assert.equal(t.describe(t.toggle(at(7, 1), s), at(7, 1), true), 'Đã tắt chế độ tối. Tự bật lại lúc 22:00 tối nay.');
});

test('turned on in the day: dark until 7:00 the next morning; flipping back follows the schedule again', () => {
  const t = theme(), s = storage();
  const on = t.toggle(at(5, 15), s);
  assert.deepEqual({ ...on }, { theme: 'dark', manual: true, until: at(5, 22).getTime() });
  assert.equal(t.describe(on, at(5, 15), true), 'Đã bật chế độ tối. Tự tắt lúc 7:00 sáng mai.');
  assert.equal(t.state(at(5, 21, 59), s).theme, 'dark');
  assert.equal(t.state(at(6, 6, 59), s).theme, 'dark');
  assert.equal(t.state(at(6, 7), s).theme, 'light');
  // On, then off again the same afternoon: nothing stays saved.
  t.toggle(at(6, 15), s);
  assert.equal(t.toggle(at(6, 15, 5), s).manual, false);
  assert.equal(s.map.size, 0);
  // A broken saved value is ignored.
  for (const bad of ['not json', '{"theme":"blue","until":9e15}', '{"theme":"dark"}']) { s.setItem(t.KEY, bad); assert.equal(t.state(at(6, 15), s).theme, 'light', bad); }
});

// Giao diện mới (0.46.0): a layer over the old look, switched in Tiện ích.
test('ao-moi.css is generated from style.css, sync-status.css and ao-moi.src.css', () => {
  assert.equal(buildSkinCss(read(SKIN_SOURCE)), read('ao-moi.css'), 'run node scripts/build-dark-css.mjs and commit public/ao-moi.css');
});

test('the new look applies only with data-skin="moi"; its dark copies leave no light fill and no dark text behind', () => {
  const css = read('ao-moi.css'), body = css.replace(/@font-face\s*\{[^}]*\}/g, '');
  // Every rule is scoped to the new look (keyframes and the frames inside them are not selectors).
  const selectors = [...body.matchAll(/^\s*([^{}@\n][^{}\n]*) \{ [^{}\n]* \}$/gm)].map(m => m[1]).filter(sel => !/^(from|to|\d+%)/.test(sel.trim()));
  assert.ok(selectors.length > 60, selectors.length + ' rules');
  for (const sel of selectors) for (const part of sel.split(', ')) assert.match(part, /^(:root:where\(\[data-skin="moi"\]|html:where\(\[data-skin="moi"\]|:where\(html\[data-skin="moi"\])/, part);
  // The same selectors as style.css, with no extra weight: :where() around the switch.
  assert.match(css, /^:where\(html\[data-skin="moi"\]\) \.task-grid \.task-card:first-child, :where\(html\[data-skin="moi"\]\) \.task-grid \.task-card:first-child:hover \{ background: var\(--feature-bg\);/m);
  const dark = css.slice(css.indexOf('/* Chế độ tối của giao diện mới */'));
  assert.match(dark, /^:root:where\(\[data-skin="moi"\]\[data-theme="dark"\]\) \{ --shadow: /m);
  assert.match(dark, /^:where\(html\[data-skin="moi"\]\[data-theme="dark"\]\) \.task-grid \.task-card:first-child \.task-icon \{ color: var\(--feature-fg\); background: var\(--feature-chip\); \}$/m);
  const hex = h => (h.length === 3 ? [...h].map(c => c + c).join('') : h);
  const colors = value => [...value.matchAll(/#([0-9a-f]{6}|[0-9a-f]{3})\b|rgba\((\d+), (\d+), (\d+), ([\d.]+)\)/gi)].map(m => (m[1] ? [0, 2, 4].map(i => parseInt(hex(m[1]).slice(i, i + 2), 16)).concat(1) : [+m[2], +m[3], +m[4], +m[5]]));
  let fills = 0, texts = 0;
  const rules = [...dark.matchAll(/^\s*([^{}@\n][^{}\n]*) \{ ([^{}\n]*) \}$/gm)].filter(([, selector]) => !/\.app-sidebar\b|\.theme-switch-thumb\b|^\s*(from|to|\d+%)/.test(selector));
  for (const [, prop, value] of rules.flatMap(([, , body]) => [...(' ' + body).matchAll(/[ ;](background(?:-color)?|color): ([^;]+);/g)])) {
    for (const color of colors(value)) {
      const [L] = toOklch(color);
      if (prop === 'color') { texts++; assert.ok(L >= 0.6, `dark text ${value}`); } else if (color[3] >= 0.5) { fills++; assert.ok(L < 0.66, `light fill ${value}`); }
    }
  }
  // The old look is untouched: style.css still has the blue of before 0.46.0.
  assert.match(read('style.css'), /--blue: #255de1;/);
});

test('the look: new by default, the switch in Tiện ích goes back to the old one and is remembered', () => {
  const t = theme(), s = storage();
  assert.equal(t.skin(s), 'moi');
  assert.equal(t.toggleSkin(s), 'cu'); assert.equal(s.map.get(t.SKIN_KEY), 'cu'); assert.equal(t.skin(s), 'cu');
  assert.equal(t.describeSkin('cu'), 'Đã về giao diện cũ. Muốn dùng lại giao diện mới, gạt lại ở Tiện ích → Giao diện mới.');
  assert.equal(t.toggleSkin(s), 'moi'); assert.equal(s.map.size, 0);
  s.setItem(t.SKIN_KEY, 'blue'); assert.equal(t.skin(s), 'moi');
  assert.match(read('app.js'), /action==='toggle-skin'\)\{const text=window\.familyTheme\?\.flipSkin\?\.\(\)/);
  assert.match(read('app.js'), /class="skin-switch" role="switch"/);
});
