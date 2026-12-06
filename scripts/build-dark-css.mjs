// Chế độ tối (0.42.0): writes the generated part of public/dark.css from public/style.css and public/sync-status.css.
//
// Every declaration that takes part in deciding a color (color, background*, border*, outline*, shadows, fill, stroke…)
// is copied in the same order, under :where(html[data-theme="dark"]) so it keeps the same specificity, with its colors
// mapped to a dark palette by role. Copying all of them, also the ones without a color (transparent, none, border
// widths…), keeps the cascade exactly as in the light theme: in dark mode every such property is decided by the copies
// alone, the same way the originals decide it in light mode.
//
// After changing style.css, sync-status.css or ao-moi.src.css, run `node scripts/build-dark-css.mjs` (it also writes
// public/ao-moi.css, the new look of 0.46.0); test/dark-mode.test.js fails while dark.css or ao-moi.css is out of date. Hand tweaks live in dark.css after the generated part and are kept as they are.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const BEGIN = '/* BEGIN GENERATED — node scripts/build-dark-css.mjs (sửa style.css rồi chạy lại, không sửa tay phần này) */';
export const END = '/* END GENERATED */';

// The palette behind the CSS variables of style.css. Some variables are used both as a text color and as a fill
// (--blue on links and on primary buttons): ROLE_VARS points those uses to a variant for that role.
export const DARK_VARS = {
  '--canvas': '#0e1420',
  '--surface': '#161e2b',
  '--surface-soft': '#1a2332',
  '--ink': '#d6dfeb',
  '--ink-strong': '#edf2f9',
  '--muted': '#97a7bc',
  '--border': '#283447',
  '--border-strong': '#384659',
  '--blue': '#2d62e3',
  '--blue-fg': '#8eb1ff',
  '--blue-dark': '#a3c0ff',
  '--blue-dark-bg': '#2a59cf',
  '--blue-soft': '#1a2a47',
  '--green': '#63d29c',
  '--green-soft': '#13301f',
  '--amber': '#f0bb62',
  '--amber-soft': '#33280f',
  '--red': '#c94046',
  '--red-fg': '#ff9e99',
  '--red-soft': '#3a1d22',
  '--shadow': '0 1px 2px rgba(0, 0, 0, 0.35), 0 2px 12px rgba(0, 0, 0, 0.25)',
};
export const ROLE_VARS = {
  '--blue': { fg: '--blue-fg', border: '--blue-fg', shadow: '--blue-fg' },
  '--blue-dark': { bg: '--blue-dark-bg' },
  '--red': { fg: '--red-fg', border: '--red-fg' },
};
// Parts that are dark in both themes (the desktop sidebar): their colors are copied unchanged.
const KEEP_SELECTORS = /\.app-sidebar\b|\.theme-switch-thumb\b/;

const FAMILY = /^(color|background(-[a-z-]+)?|border(-(top|right|bottom|left|block|inline)(-(start|end))?)?(-(color|style|width))?|border-image(-[a-z-]+)?|outline(-(color|style|width))?|box-shadow|text-shadow|fill|stroke|caret-color|accent-color|text-decoration(-(color|line|style|thickness))?|column-rule(-(color|style|width))?|-webkit-text-fill-color|-webkit-tap-highlight-color|scrollbar-color|color-scheme|stop-color|flood-color|animation(-[a-z-]+)?)$/;
const NAMED = { white: [255, 255, 255, 1], black: [0, 0, 0, 1], red: [255, 0, 0, 1], green: [0, 128, 0, 1], blue: [0, 0, 255, 1], gray: [128, 128, 128, 1], grey: [128, 128, 128, 1], silver: [192, 192, 192, 1], orange: [255, 165, 0, 1], yellow: [255, 255, 0, 1], navy: [0, 0, 128, 1] };

function roleOf(prop) {
  if (prop.startsWith('background')) return 'bg';
  if (prop.startsWith('border') || prop.startsWith('column-rule') || prop === 'scrollbar-color') return 'border';
  if (prop === 'box-shadow' || prop === 'text-shadow') return 'shadow';
  if (prop === 'accent-color' || prop === '-webkit-tap-highlight-color' || prop.startsWith('animation')) return 'keep';
  return 'fg';
}
const varRole = name => /soft|surface|canvas|bg/.test(name) ? 'bg' : /border|line/.test(name) ? 'border' : /shadow/.test(name) ? 'shadow' : 'fg';

// ---------- Colors (OKLab / OKLCH) ----------
const lin = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gam = c => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));
export function toOklch([r, g, b]) {
  const [R, G, B] = [r, g, b].map(v => lin(v / 255));
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B), m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B), s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [L, Math.hypot(a, bb), Math.atan2(bb, a)];
}
function lchToRgb(L, C, h) {
  const a = C * Math.cos(h), b = C * Math.sin(h);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map(gam);
}
function fromLch(L, C, h, alpha) {
  // Lower the chroma until the color fits in sRGB.
  let rgb = lchToRgb(L, C, h);
  for (let lo = 0, hi = C, i = 0; rgb.some(v => v < -1e-4 || v > 1 + 1e-4) && i < 24; i++) {
    const mid = (lo + hi) / 2; rgb = lchToRgb(L, mid, h);
    if (rgb.some(v => v < -1e-4 || v > 1 + 1e-4)) hi = mid; else { lo = mid; if (hi - lo < 1e-4) break; }
  }
  if (rgb.some(v => v < -1e-4 || v > 1 + 1e-4)) rgb = lchToRgb(L, 0, h);
  return format([...rgb.map(v => Math.round(clamp(v, 0, 1) * 255)), alpha]);
}
function format([r, g, b, a]) {
  if (a >= 1) return '#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join('');
  return `rgba(${r}, ${g}, ${b}, ${+a.toFixed(3)})`;
}
function parseHex(hex) {
  const h = hex.length <= 4 ? [...hex].map(c => c + c).join('') : hex;
  return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)).concat(h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1);
}
function parseFunction(name, args) {
  const parts = args.trim().split(/\s*[,/]\s*|\s+/).filter(Boolean);
  if (parts.length < 3 || parts.length > 4) return null;
  const alpha = parts[3] === undefined ? 1 : parts[3].endsWith('%') ? parseFloat(parts[3]) / 100 : parseFloat(parts[3]);
  if (/^rgb/i.test(name)) {
    const rgb = parts.slice(0, 3).map(p => (p.endsWith('%') ? (parseFloat(p) * 255) / 100 : parseFloat(p)));
    return rgb.some(Number.isNaN) || Number.isNaN(alpha) ? null : [...rgb.map(v => Math.round(clamp(v, 0, 255))), alpha];
  }
  const [h, s, l] = [parseFloat(parts[0]), parseFloat(parts[1]) / 100, parseFloat(parts[2]) / 100];
  if ([h, s, l, alpha].some(Number.isNaN)) return null;
  const k = n => (n + h / 30) % 12, f = n => l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [f(0), f(8), f(4)].map(v => Math.round(v * 255)).concat(alpha);
}

// Grays get the tint of the dark palette's card color (the light theme's grays are almost neutral; mapped as they are
// they would look black next to the cards). makeDarkColor(surface) gives the mapping for a dark palette with that card
// color: dark.css uses DARK_VARS, the new look (ao-moi.css, 0.46.0) its own SKIN_DARK_VARS.
function makeDarkColor(surface) {
const [SURFACE_L, SURFACE_C, TINT_HUE] = toOklch(parseHex(surface.slice(1)));
// The dark color for one light color, by what it paints.
return function darkColor(color, role) {
  const [, , , a] = color;
  if (role === 'keep' || a === 0) return format(color);
  let [L, C, h] = toOklch(color);
  if (C < 0.02 && role !== 'shadow') { C = role === 'fg' ? 0.015 : role === 'border' ? 0.035 : SURFACE_C; h = TINT_HUE; }
  if (role === 'bg') {
    if (a < 0.5 || L < 0.65) return format(color); // overlays and faint tints, saturated or dark fills (buttons) stay
    return fromLch(SURFACE_L + (1 - L) * 0.75, C === SURFACE_C ? C : Math.min(C * 1.6, 0.09), h, a); // white → the card color (--surface), tints a bit lighter
  }
  if (role === 'fg') {
    if (L >= 0.7) return format(color); // light text was made for dark or saturated fills, which stay
    return fromLch(clamp(1.13 - 0.78 * L, 0.62, 0.93), C, h, a); // dark text → light, gray stays dimmer than ink
  }
  if (role === 'border') {
    if (a < 0.5) return C < 0.03 && L < 0.5 ? format([255, 255, 255, a]) : format(color);
    if (L >= 0.7) return fromLch(0.3 + (1 - L) * 0.45, Math.min(C * 1.4, 0.08), h, a);
    if (C >= 0.08) return fromLch(clamp(1.13 - 0.78 * L, 0.55, 0.85), C, h, a); // colored (focus, error) borders stay visible
    return L < 0.5 ? format(color) : fromLch(0.45, C, h, a);
  }
  if (role === 'shadow') {
    if (a >= 0.6) return darkColor(color, L >= 0.9 ? 'bg' : 'border'); // white fades take the card color; solid rings and inset lines are borders
    if (C >= 0.04) return format(color); // colored glows and focus rings keep their color
    return format([0, 0, 0, Math.min(0.55, a * 2.5 + 0.05)]);
  }
  throw new Error('Unknown role ' + role);
};
}
export const darkColor = makeDarkColor(DARK_VARS['--surface']);

// Map every color in a value, leaving url(), strings and other words alone.
function mapValue(value, role, keep, color = darkColor, roleVars = ROLE_VARS) {
  let out = '';
  for (let i = 0; i < value.length;) {
    const rest = value.slice(i);
    let m;
    if ((m = rest.match(/^url\((?:[^()"']|"[^"]*"|'[^']*')*\)/i)) || (m = rest.match(/^("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/))) { out += m[0]; i += m[0].length; continue; }
    if ((m = rest.match(/^var\(\s*(--[\w-]+)/i))) { out += 'var(' + (roleVars[m[1]]?.[role] || m[1]); i += m[0].length; continue; }
    if ((m = rest.match(/^#([0-9a-f]{3,8})(?![\w-])/i)) && [3, 4, 6, 8].includes(m[1].length)) { out += keep ? m[0] : color(parseHex(m[1]), role); i += m[0].length; continue; }
    if ((m = rest.match(/^(rgba?|hsla?)\(([^()]*)\)/i))) {
      const parsed = parseFunction(m[1], m[2]);
      if (!parsed) throw new Error('Unreadable color ' + m[0]);
      out += keep ? m[0] : color(parsed, role); i += m[0].length; continue;
    }
    if ((m = rest.match(/^-?[a-z_][\w-]*/i))) {
      const word = m[0], named = NAMED[word.toLowerCase()];
      out += named && !keep && value[i + word.length] !== '(' && !/[\w-]$/.test(out) ? color(named, role) : word;
      i += word.length; continue;
    }
    out += value[i]; i++;
  }
  return out;
}

// ---------- A small CSS reader (rules, @media/@supports blocks; other at-rules are skipped) ----------
function parseCss(css) {
  let i = 0;
  const n = css.length;
  const scan = stops => {
    let depth = 0, quote = null;
    while (i < n) {
      const c = css[i];
      if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; i++; continue; }
      if (c === '"' || c === "'") { quote = c; i++; continue; }
      if (c === '/' && css[i + 1] === '*') { const end = css.indexOf('*/', i + 2); i = end < 0 ? n : end + 2; continue; }
      if (c === '(' || c === '[') depth++;
      else if (c === ')' || c === ']') depth--;
      else if (depth === 0 && stops.includes(c)) return c;
      i++;
    }
    return null;
  };
  const clean = text => text.replace(/\/\*[\s\S]*?\*\//g, '').trim();
  const rawBlock = () => { // the body of a block, up to its matching }
    const start = i;
    let depth = 0;
    for (;;) {
      const c = scan('{}');
      if (c === null) throw new Error('Unclosed block in CSS');
      if (c === '{') { depth++; i++; continue; }
      if (depth === 0) { const body = css.slice(start, i); i++; return body; }
      depth--; i++;
    }
  };
  const block = top => {
    const nodes = [];
    for (;;) {
      const start = i, stop = scan('{};');
      if (stop === null) { if (clean(css.slice(start)) && !top) throw new Error('Unclosed block in CSS'); return nodes; }
      if (stop === '}') { if (top) throw new Error('Unexpected } in CSS'); i++; return nodes; }
      const prelude = clean(css.slice(start, i));
      i++;
      if (stop === ';') continue; // @import, @charset
      if (prelude.startsWith('@')) {
        const name = prelude.slice(1).split(/[\s({]/)[0].toLowerCase();
        if (name === 'media' || name === 'supports') nodes.push({ type: 'at', prelude, children: block(false) });
        else if (/^(-webkit-)?keyframes$/.test(name)) nodes.push({ type: 'keyframes', prelude, name: prelude.split(/\s+/)[1], frames: block(false) });
        else rawBlock(); // @font-face, @page: nothing to copy
      } else {
        const body = rawBlock();
        if (body.includes('{')) throw new Error('Nested CSS is not supported: ' + prelude);
        nodes.push({ type: 'rule', selector: prelude, decls: declarations(body) });
      }
    }
  };
  return block(true);
}
function splitTop(text, sep) {
  const parts = [];
  let depth = 0, quote = null, start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'") quote = c;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === sep && depth === 0) { parts.push(text.slice(start, i)); start = i + 1; }
  }
  parts.push(text.slice(start));
  return parts;
}
function declarations(body) {
  return splitTop(body.replace(/\/\*[\s\S]*?\*\//g, ''), ';').map(part => part.trim()).filter(Boolean).map(part => {
    const colon = part.indexOf(':');
    if (colon < 1) throw new Error('Unreadable CSS declaration: ' + part);
    const prop = part.slice(0, colon).trim(), raw = part.slice(colon + 1).trim(), important = /!\s*important$/i.test(raw);
    return { prop: prop.startsWith('--') ? prop : prop.toLowerCase(), value: important ? raw.replace(/\s*!\s*important$/i, '') : raw, important };
  });
}
function darkSelector(selector) {
  return splitTop(selector, ',').map(s => s.trim()).map(s => {
    if (/^:root(?![\w-])/i.test(s)) return ':root:where([data-theme="dark"])' + s.slice(5);
    if (/^html(?![\w-])/i.test(s)) return 'html:where([data-theme="dark"])' + s.slice(4);
    return ':where(html[data-theme="dark"]) ' + s;
  }).join(', ');
}

const HAS_COLOR = /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(|(?<![\w-])(white|black)(?![\w-])/i;
let darkKeyframes = new Set();
function copyDeclaration(d, keep) {
  let value;
  if (d.prop.startsWith('--')) value = DARK_VARS[d.prop] ?? mapValue(d.value, varRole(d.prop), keep);
  else if (d.prop === 'color-scheme') value = d.value.trim().toLowerCase() === 'light' ? 'dark' : d.value;
  else if (d.prop === 'animation' || d.prop === 'animation-name') value = d.value.replace(/-?[a-z_][\w-]*/gi, word => (darkKeyframes.has(word) ? word + '-dark' : word));
  else value = mapValue(d.value, roleOf(d.prop), keep);
  return `${d.prop}: ${value}${d.important ? ' !important' : ''};`;
}
function emit(nodes, indent) {
  let out = '';
  for (const node of nodes) {
    if (node.type === 'keyframes') {
      // A flash or a ring in a light color: a copy with the dark colors, used by the copied animation declarations.
      if (!node.frames.some(f => f.decls.some(d => FAMILY.test(d.prop) && HAS_COLOR.test(d.value)))) continue;
      const frames = node.frames.map(f => `${indent}  ${f.selector} { ${f.decls.map(d => (FAMILY.test(d.prop) ? copyDeclaration(d, false) : `${d.prop}: ${d.value}${d.important ? ' !important' : ''};`)).join(' ')} }\n`).join('');
      out += `${indent}@keyframes ${node.name}-dark {\n${frames}${indent}}\n`;
      continue;
    }
    if (node.type === 'at') {
      const inner = emit(node.children, indent + '  ');
      if (inner) out += `${indent}${node.prelude} {\n${inner}${indent}}\n`;
      continue;
    }
    const decls = node.decls.filter(d => FAMILY.test(d.prop) || (d.prop.startsWith('--') && (d.prop in DARK_VARS || /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i.test(d.value))));
    if (!decls.length) continue;
    const keep = KEEP_SELECTORS.test(node.selector);
    out += `${indent}${darkSelector(node.selector)} { ${decls.map(d => copyDeclaration(d, keep)).join(' ')} }\n`;
  }
  return out;
}

// The generated part, for the given stylesheets in the order the page loads them.
export function buildDarkCss(sheets) {
  const parsed = sheets.map(sheet => ({ ...sheet, nodes: parseCss(sheet.css) }));
  const keyframes = nodes => nodes.flatMap(n => (n.type === 'keyframes' ? [n] : n.type === 'at' ? keyframes(n.children) : []));
  darkKeyframes = new Set(parsed.flatMap(sheet => keyframes(sheet.nodes)).filter(k => k.frames.some(f => f.decls.some(d => FAMILY.test(d.prop) && HAS_COLOR.test(d.value)))).map(k => k.name));
  const root = `:root:where([data-theme="dark"]) { color-scheme: dark; ${Object.entries(DARK_VARS).map(([k, v]) => `${k}: ${v};`).join(' ')} }\n`;
  return root + parsed.map(({ name, nodes }) => `/* ${name} */\n` + emit(nodes, '')).join('');
}
// dark.css with its generated part replaced; everything else in the file is kept.
export function withGenerated(current, generated) {
  const block = `${BEGIN}\n${generated}${END}`;
  if (!current) return `/* Chế độ tối (0.42.0): theme.js đặt data-theme="dark" trên <html> từ 22:00 đến 7:00 hoặc khi gạt công tắc. */\n${block}\n\n/* Chỉnh tay cho chế độ tối (giữ nguyên khi chạy lại script) */\n`;
  const start = current.indexOf(BEGIN), end = current.indexOf(END);
  if (start < 0 || end < start) throw new Error('dark.css has no generated part');
  return current.slice(0, start) + block + current.slice(end + END.length);
}
export function readSheets(root) {
  return ['style.css', 'sync-status.css'].map(name => ({ name, css: readFileSync(path.join(root, 'public', name), 'utf8') }));
}

// ---------- Áo mới đen – trắng ngà (0.46.0): public/ao-moi.css ----------
// The new look is a layer over the old one. theme.js puts data-skin="moi" on <html> unless the switch in Tiện ích
// chose the old look (data-skin="cu"). ao-moi.css holds, in this order:
//   1. a re-coloured copy of every colour declaration of style.css and sync-status.css: cool greys and blues become
//      warm greys of the same lightness, strong blues become ink; status colours (green, amber, red…) stay;
//   2. every rule of ao-moi.src.css (hand-written: fonts, tokens, pills, sidebar…);
//   both under :where(html[data-skin="moi"]), so selectors keep their weight and the cascade stays as in style.css;
//   3. dark copies of 1 and 2 under :where(html[data-skin="moi"][data-theme="dark"]), with SKIN_DARK_VARS, the same
//      way dark.css is made from style.css. They come after dark.css, so they replace it while the new look is on.
// With the old look none of it applies: style.css and dark.css show the app exactly as before 0.46.0.
export const SKIN_SOURCE = 'ao-moi.src.css';
export const SKIN_DARK_VARS = {
  '--canvas': '#0d0c0b',
  '--surface': '#161513',
  '--surface-soft': '#1c1b18',
  '--ink': '#e7e3da',
  '--ink-strong': '#f5f2eb',
  '--muted': '#a39e94',
  '--border': '#2a2824',
  '--border-strong': '#3b3833',
  '--blue': '#ece8df',
  '--blue-fg': '#ece8df',
  '--blue-dark': '#f7f4ee',
  '--blue-dark-bg': '#ffffff',
  '--blue-soft': '#27251f',
  '--on-blue': '#12110f',
  '--accent': '#f0434b',
  '--green': '#7fc79b',
  '--green-soft': '#15271c',
  '--amber': '#e3b766',
  '--amber-soft': '#2e2512',
  '--red': '#cf464c',
  '--red-fg': '#ff9a93',
  '--red-soft': '#351b1c',
  '--shadow': '0 1px 2px rgba(0, 0, 0, 0.4), 0 10px 30px rgba(0, 0, 0, 0.28)',
  '--feature-bg': '#ece8df',
  '--feature-fg': '#12110f',
  '--feature-muted': '#5d584f',
  '--feature-chip': 'rgba(0, 0, 0, 0.07)',
};
const SKIN = '[data-skin="moi"]', SKIN_DARK = '[data-skin="moi"][data-theme="dark"]';
const skinDarkColor = makeDarkColor(SKIN_DARK_VARS['--surface']);
const WARM = (85 * Math.PI) / 180;
// The new-look colour for one colour of style.css, by what it paints.
export function skinColor(color, role) {
  const [r, g, b, a] = color;
  if (role === 'keep' || a === 0) return format(color);
  const [L, C, h] = toOklch([r, g, b]);
  const degrees = ((h * 180) / Math.PI + 360) % 360, blue = degrees >= 215 && degrees <= 310;
  if (C < 0.035 || (blue && C < 0.06)) {
    if (L > 0.995 && C < 0.003) return role === 'bg' ? format([253, 252, 249, a]) : format(color); // white cards → ivory white
    if (L < 0.02) return format(color);
    return fromLch(L, clamp(C * 0.35, 0.003, 0.012), WARM, a); // cool grey → warm grey
  }
  if (!blue) return format(color); // status colours stay
  if (role === 'bg' && L < 0.7) return fromLch(0.22, 0.006, WARM, a); // blue fills → ink
  if (role === 'fg' || ((role === 'border' || role === 'shadow') && L < 0.7)) return fromLch(clamp(0.2 + Math.max(0, L - 0.45) * 0.6, 0.2, 0.5), 0.007, WARM, a);
  return fromLch(L, 0.012, WARM, a); // pale blue tints → warm tints
}
function scopeSelector(selector, attributes) {
  return splitTop(selector, ',').map(s => s.trim()).map(s => {
    if (/^:root(?![\w-])/i.test(s)) return `:root:where(${attributes})` + s.slice(5);
    if (/^html(?![\w-])/i.test(s)) return `html:where(${attributes})` + s.slice(4);
    return `:where(html${attributes}) ` + s;
  }).join(', ');
}
const keyframesOf = nodes => nodes.flatMap(n => (n.type === 'keyframes' ? [n] : n.type === 'at' ? keyframesOf(n.children) : []));
const coloured = k => k.frames.some(f => f.decls.some(d => FAMILY.test(d.prop) && HAS_COLOR.test(d.value)));
const renameAnimations = (value, names, suffix) => value.replace(/-?[a-z_][\w-]*/gi, word => (names.has(word) ? word + suffix : word));
// Copy the nodes with each declaration passed through change(declaration, selector) (null drops it).
function mapNodes(nodes, change, keyframes) {
  return nodes.flatMap(node => {
    if (node.type === 'keyframes') return keyframes(node);
    if (node.type === 'at') { const children = mapNodes(node.children, change, keyframes); return children.length ? [{ ...node, children }] : []; }
    const decls = node.decls.map(d => change(d, node.selector)).filter(Boolean);
    return decls.length ? [{ ...node, decls }] : [];
  });
}
function printNodes(nodes, attributes, indent = '') {
  let out = '';
  for (const node of nodes) {
    const decls = list => list.map(d => `${d.prop}: ${d.value}${d.important ? ' !important' : ''};`).join(' ');
    if (node.type === 'keyframes') out += `${indent}@keyframes ${node.name} {\n${node.frames.map(f => `${indent}  ${f.selector} { ${decls(f.decls)} }\n`).join('')}${indent}}\n`;
    else if (node.type === 'at') { const inner = printNodes(node.children, attributes, indent + '  '); if (inner) out += `${indent}${node.prelude} {\n${inner}${indent}}\n`; }
    else out += `${indent}${scopeSelector(node.selector, attributes)} { ${decls(node.decls)} }\n`;
  }
  return out;
}
export function buildSkinCss(sheets, source) {
  const fontFaces = (source.match(/@font-face\s*\{[^}]*\}/g) || []).join('\n');
  const layer = parseCss(source.replace(/@font-face\s*\{[^}]*\}/g, ''));
  const base = sheets.map(sheet => ({ name: sheet.name, nodes: parseCss(sheet.css) }));
  // 1. re-coloured copy of style.css and sync-status.css
  const baseNames = new Set(base.flatMap(sheet => keyframesOf(sheet.nodes)).filter(coloured).map(k => k.name));
  const recolour = (d) => {
    if (d.prop.startsWith('--')) return /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i.test(d.value) ? { ...d, value: mapValue(d.value, varRole(d.prop), false, skinColor, {}) } : null;
    if (!FAMILY.test(d.prop)) return null;
    if (d.prop === 'color-scheme') return d;
    if (d.prop === 'animation' || d.prop === 'animation-name') return { ...d, value: renameAnimations(d.value, baseNames, '-moi') };
    return { ...d, value: mapValue(d.value, roleOf(d.prop), false, skinColor, {}) };
  };
  const recolourFrames = k => (baseNames.has(k.name) ? [{ ...k, name: k.name + '-moi', frames: k.frames.map(f => ({ ...f, decls: f.decls.map(d => (FAMILY.test(d.prop) ? { ...d, value: mapValue(d.value, roleOf(d.prop), false, skinColor, {}) } : d)) })) }] : []);
  const light = base.map(sheet => ({ name: sheet.name, nodes: mapNodes(sheet.nodes, recolour, recolourFrames) }));
  // 3. dark copies of 1 and 2
  const lightNodes = [...light.flatMap(sheet => sheet.nodes), ...layer];
  const darkNames = new Set(keyframesOf(lightNodes).filter(coloured).map(k => k.name));
  const darken = (d, selector) => {
    if (!(FAMILY.test(d.prop) || (d.prop.startsWith('--') && (d.prop in SKIN_DARK_VARS || /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i.test(d.value))))) return null;
    const keep = KEEP_SELECTORS.test(selector);
    if (d.prop.startsWith('--')) return { ...d, value: SKIN_DARK_VARS[d.prop] ?? mapValue(d.value, varRole(d.prop), keep, skinDarkColor, ROLE_VARS) };
    if (d.prop === 'color-scheme') return { ...d, value: d.value.trim().toLowerCase() === 'light' ? 'dark' : d.value };
    if (d.prop === 'animation' || d.prop === 'animation-name') return { ...d, value: renameAnimations(d.value, darkNames, '-dark') };
    return { ...d, value: mapValue(d.value, roleOf(d.prop), keep, skinDarkColor, ROLE_VARS) };
  };
  const darkFrames = k => (darkNames.has(k.name) ? [{ ...k, name: k.name + '-dark', frames: k.frames.map(f => ({ ...f, decls: f.decls.map(d => (FAMILY.test(d.prop) ? { ...d, value: mapValue(d.value, roleOf(d.prop), false, skinDarkColor, ROLE_VARS) } : d)) })) }] : []);
  const dark = mapNodes(lightNodes, darken, darkFrames);
  return `/* Áo mới đen – trắng ngà (0.46.0). TẠO TỰ ĐỘNG bằng node scripts/build-dark-css.mjs từ style.css, sync-status.css và ${SKIN_SOURCE}: không sửa tay file này, sửa ${SKIN_SOURCE} rồi chạy lại lệnh. */\n`
    + fontFaces + '\n'
    + light.map(sheet => `/* ${sheet.name}, đổi màu */\n` + printNodes(sheet.nodes, SKIN)).join('')
    + `/* ${SKIN_SOURCE} */\n` + printNodes(layer, SKIN)
    + `/* Chế độ tối của áo mới */\n:root:where(${SKIN_DARK}) { color-scheme: dark; ${Object.entries(SKIN_DARK_VARS).map(([k, v]) => `${k}: ${v};`).join(' ')} }\n`
    + printNodes(dark, SKIN_DARK);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), file = path.join(root, 'public', 'dark.css');
  const next = withGenerated(existsSync(file) ? readFileSync(file, 'utf8') : '', buildDarkCss(readSheets(root)));
  writeFileSync(file, next);
  console.log(`public/dark.css: ${next.split('\n').length} dòng.`);
  const skin = buildSkinCss(readSheets(root), readFileSync(path.join(root, 'public', SKIN_SOURCE), 'utf8'));
  writeFileSync(path.join(root, 'public', 'ao-moi.css'), skin);
  console.log(`public/ao-moi.css: ${skin.split('\n').length} dòng.`);
}
