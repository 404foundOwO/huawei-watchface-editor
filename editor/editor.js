'use strict';
let screen = HW.SCREENS.HWHD07, SW = screen.w, SH = screen.h; // the open face's screen
const $ = (s) => document.querySelector(s);
const canvas = $('#canvas'), ctx = canvas.getContext('2d');
const GENERIC = ['sans-serif', 'serif', 'monospace', 'cursive', 'system-ui'];

// Values Huawei's band specification allows on the always-on screen.
const AOD_VALUES = [4, 9, 12, 13, 17, 50, 51, 52, 53, 54, 59, 60, 61, 62, 70, 71, 73, 92, 93, 94, 150, 151, 153, 155, 156, 163, 231, 232, 233];
const aodLimit = () => screen.aod?.limit ?? 20; // percent of pixels that may be lit on the always-on screen
const WEEK = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const read = (layout, images) => HW.readElements(layout, images, screen);
const FAMILY_NAMES = { time: 'Time digits', date: 'Date digits', week: 'Weekday pictures', month: 'Month pictures', ampm: 'AM/PM pictures', n0: 'Steps number', n2: 'Heart rate number', n9: 'Battery number' };

let face = null;          // the opened file (never edited)
let doc = null;           // { layout, images, title } = what undo/redo swaps
let els = [];
let aod = false;          // editing the always-on screen
let undoStack = [], redoStack = [], dirty = false;
const selection = new Set(), hidden = new Set(), locked = new Set();
let hover = null, drag = null, guides = [], spaceDown = false;
const view = { zoom: 2, x: 0, y: 0 };
const preview = { time: '10:08', day: '18', month: '10', weekday: 'FRI', battery: '80', steps: '7645', heart: '97', calories: '420' };
const styles = new Map(); // "mode:family" -> look of generated pictures
const fonts = [...GENERIC];
let dither = false, fit = 'cover';
let blankPreview = false; // leave the watch's own small picture of the face black, to save space

// ---------- document ----------
const byId = (id) => els.find((e) => e.id === id);
const selected = () => els.filter((e) => selection.has(e.id));
const childrenOf = (w) => els.filter((e) => e.parent === w.id);
function inMode(e) {
  if (e.kind === 'widget') { const kids = childrenOf(e); return kids.length ? kids.some(inMode) : !aod; }
  return aod ? e.ambient >= 1 : e.ambient !== 1;
}
const shown = () => els.filter(inMode);
const sameBytes = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);

function setDoc(next, record = true) {
  if (record) { undoStack.push(doc); if (undoStack.length > 100) undoStack.shift(); redoStack = []; dirty = true; }
  doc = next;
  els = read(doc.layout, doc.images);
  refresh();
}
function undo() { if (!undoStack.length) return; redoStack.push(doc); dirty = true; setDoc(undoStack.pop(), false); }
function redo() { if (!redoStack.length) return; undoStack.push(doc); dirty = true; setDoc(redoStack.pop(), false); }

function load(opened) {
  const found = HW.readElements(opened.layout, opened.images, opened.screen);
  face = opened;
  screen = face.screen; SW = screen.w; SH = screen.h;
  offscreen.width = scratch.width = SW; offscreen.height = scratch.height = SH;
  doc = { layout: face.layout, images: face.images, title: face.title };
  els = found;
  aod = false;
  undoStack = []; redoStack = []; dirty = false;
  selection.clear(); hidden.clear(); locked.clear(); styles.clear();
  els.filter((e) => e.name === 'Background').forEach((e) => locked.add(e.id));
  $('#empty').hidden = true;
  zoomFit(); refresh();
}
const discardOk = () => !dirty || window.confirm('Discard the changes to the current face?');
async function open(file) {
  try {
    if (!discardOk()) return;
    load(await HW.openHwt(new Uint8Array(await file.arrayBuffer())));
  } catch (e) { toast('Could not open that file: ' + e.message, true); }
}
async function startBlank(code = 'HWHD07') {
  if (!discardOk()) return;
  load(await HW.newFace('My face', code));
  toast('Blank face ready. Use “Add element” on the left.' + (code === 'HWHD07' ? '' : ' Not tested on this device yet.'));
}

// ---------- geometry ----------
const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), Math.max(lo, hi));
const bounds = (list) => {
  const x = Math.min(...list.map((e) => e.x)), y = Math.min(...list.map((e) => e.y));
  return { x, y, w: Math.max(...list.map((e) => e.x + e.w)) - x, h: Math.max(...list.map((e) => e.y + e.h)) - y };
};
// The selected elements plus the contents of selected widgets.
function movers(list) {
  const ids = new Set(list.map((e) => e.id));
  const items = els.filter((e) => e.paths && (ids.has(e.id) || ids.has(e.parent)));
  const anchors = items.filter((e) => e.kind !== 'widget');
  return { items, anchors: anchors.length ? anchors : items };
}
const setPos = (layout, el, x, y) => HW.moveTo(layout, el, x, y);

function moved(layout, group, dx, dy) {
  if (!group.items.length) return layout;
  const b = bounds(group.anchors);
  dx = clamp(dx, Math.min(0, -b.x), Math.max(0, SW - b.x - b.w));
  dy = clamp(dy, Math.min(0, -b.y), Math.max(0, SH - b.y - b.h));
  for (const e of group.items) {
    let x = e.x + dx, y = e.y + dy;
    // a widget's tap area may be nearly as wide as the screen: keep it on screen without blocking its contents
    if (e.kind === 'widget') { x = clamp(x, 0, SW - e.w); y = clamp(y, 0, SH - e.h); }
    if (x !== e.x || y !== e.y) layout = setPos(layout, e, x, y);
  }
  return layout;
}

function snap(group, dx, dy) {
  const b = bounds(group.anchors), limit = Math.max(1, 6 / view.zoom);
  const moving = new Set(group.items.map((e) => e.id));
  const others = shown().filter((e) => !moving.has(e.id) && !hidden.has(e.id) && e.kind !== 'widget' && e.name !== 'Background' && e.w);
  const found = [];
  const axis = (pos, size, delta, key, dim, total) => {
    const targets = [0, total / 2, total];
    others.forEach((o) => targets.push(o[key], o[key] + o[dim] / 2, o[key] + o[dim]));
    let best = null;
    for (const t of targets) for (const off of [0, size / 2, size]) {
      const d = t - (pos + delta + off);
      if (Math.abs(d) <= limit && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, t };
    }
    if (!best) return delta;
    found.push({ axis: key, at: best.t });
    return Math.round(delta + best.d);
  };
  const out = [axis(b.x, b.w, dx, 'x', 'w', SW), axis(b.y, b.h, dy, 'y', 'h', SH)];
  guides = found;
  return out;
}

function align(how) {
  const list = selected().filter((e) => e.paths);
  if (!list.length) return;
  const ref = list.length > 1 ? bounds(movers(list).anchors) : { x: 0, y: 0, w: SW, h: SH };
  let layout = doc.layout;
  for (const el of list) {
    if (el.parent && selection.has(el.parent)) continue;
    const group = movers([el]), b = bounds(group.anchors);
    let dx = 0, dy = 0;
    if (how === 'left') dx = ref.x - b.x;
    if (how === 'hcenter') dx = Math.round(ref.x + (ref.w - b.w) / 2) - b.x;
    if (how === 'right') dx = ref.x + ref.w - b.w - b.x;
    if (how === 'top') dy = ref.y - b.y;
    if (how === 'vcenter') dy = Math.round(ref.y + (ref.h - b.h) / 2) - b.y;
    if (how === 'bottom') dy = ref.y + ref.h - b.h - b.y;
    layout = moved(layout, group, dx, dy);
  }
  setDoc({ ...doc, layout });
}

// ---------- drawing the face ----------
const cache = new WeakMap();
function picture(im) {
  let c = cache.get(im);
  if (!c) {
    c = document.createElement('canvas');
    c.width = Math.max(1, im.w); c.height = Math.max(1, im.h);
    if (im.w && im.h) c.getContext('2d').putImageData(new ImageData(HW.toRGBA(im), im.w, im.h), 0, 0);
    cache.set(im, c);
  }
  return c;
}

const timeDigits = () => preview.time.replace(/\D/g, '').padStart(4, '0');
const pad2 = (v) => String(Number(v) || 0).padStart(2, '0').slice(-2);
const monthIndex = () => clamp((Number(preview.month) || 1) - 1, 0, 11);
const weekIndex = () => Math.max(0, WEEK.indexOf(preview.weekday.toUpperCase()));
function sample(source) {
  const t = timeDigits();
  return {
    0: preview.steps, 1: preview.calories, 2: preview.heart, 9: preview.battery, 12: t.slice(0, 2), 13: t.slice(2, 4), 17: preview.day,
    26: '35', 50: 'AM', 51: String(monthIndex() + 1), 52: WEEK[weekIndex()], 231: WEEK[weekIndex()], 232: MONTHS[monthIndex()], 233: 'AM',
  }[source] ?? '123';
}
// which picture of a picture list is on show
function pictureNumber(source) {
  if (source >= 59 && source <= 62) return Number(timeDigits()[source - 59]);
  if (source === 63 || source === 64) return source === 63 ? 3 : 6;
  if (source === 70 || source === 71) return Number(pad2(preview.day)[source - 70]);
  if (source === 52) return weekIndex();
  if (source === 51) return monthIndex();
  return 0;
}
// how far along a bar, arc or hand is, from the preview values (0 to 1)
function ratio(source) {
  const t = timeDigits(), hour = Number(t.slice(0, 2)), minute = Number(t.slice(2, 4)), second = 36;
  const r = {
    163: preview.battery / 100, 161: preview.steps / 10000, 157: preview.heart / 200, 158: preview.calories / 800,
    150: ((hour % 12) + minute / 60) / 12, 151: (hour + minute / 60) / 24, 153: minute / 60, 154: second / 60,
    118: preview.day / 31, 155: preview.day / 31, 156: (weekIndex() + 1) / 7,
  }[source];
  return Number.isFinite(r) ? clamp(r, 0, 1) : 1;
}
const radians = (degrees) => ((degrees - 90) * Math.PI) / 180; // 0 degrees is twelve o'clock

// Draw the face in screen units; the caller sets the scale.
function drawFace(g, skip, ambient) {
  g.clearRect(0, 0, SW, SH);
  g.save();
  if (screen.round) { g.beginPath(); g.arc(SW / 2, SH / 2, Math.min(SW, SH) / 2, 0, 2 * Math.PI); g.clip(); }
  g.fillStyle = '#000';
  g.fillRect(0, 0, SW, SH);
  for (const el of els) {
    if ((skip && skip.has(el.id)) || (ambient ? !(el.ambient >= 1) : el.ambient === 1)) continue;
    if (el.kind === 'image') {
      if (doc.images[el.image]) g.drawImage(picture(doc.images[el.image]), el.x, el.y);
    } else if (el.kind === 'bar') {
      const im = doc.images[el.image], w = im ? Math.round(Math.min(el.w, im.w) * ratio(el.source)) : 0;
      if (w > 0) g.drawImage(picture(im), 0, 0, w, im.h, el.x, el.y, w, im.h);
    } else if (el.kind === 'hand') {
      const im = doc.images[el.image];
      if (!im) continue;
      g.save();
      g.translate(el.x + el.w / 2, el.y + el.h / 2);
      g.rotate(((el.from + (el.to - el.from) * ratio(el.source)) * Math.PI) / 180);
      g.drawImage(picture(im), -el.pivot.x, -el.pivot.y);
      g.restore();
    } else if (el.kind === 'arc') {
      const im = doc.images[el.image], end = el.from + (el.to - el.from) * ratio(el.source);
      if (!im || end === el.from) continue;
      const outer = el.radius + el.lineWidth / 2, inner = Math.max(0, el.radius - el.lineWidth / 2), back = el.to < el.from;
      g.save();
      g.beginPath();
      g.arc(el.centre.x, el.centre.y, outer, radians(el.from), radians(end), back);
      g.arc(el.centre.x, el.centre.y, inner, radians(end), radians(el.from), !back);
      g.closePath(); g.clip();
      g.drawImage(picture(im), el.x, el.y);
      g.restore();
    } else if (el.kind === 'digit') {
      const im = doc.images[el.digits[pictureNumber(el.source)] ?? el.digits[0]];
      if (im) g.drawImage(picture(im), el.x, el.y);
    } else if (el.kind === 'number') {
      const chars = [...String(sample(el.source)).replace(/\D/g, '')].slice(0, el.places);
      const cell = el.w / el.places, spare = el.w - cell * chars.length;
      let x = el.x + [0, spare / 2, spare][el.align] || el.x;
      for (const c of chars) {
        const im = doc.images[el.digits[Number(c)]];
        if (im) g.drawImage(picture(im), Math.round(x), el.y);
        x += cell;
      }
    } else if (el.kind === 'text') {
      const [r, gr, b, a] = el.color || [255, 255, 255, 255];
      const [size, family] = HW.FONTS[el.font] || [Math.round(el.h * 0.8), 'Roboto'];
      g.save();
      g.beginPath(); g.rect(el.x, el.y, el.w, el.h); g.clip();
      g.fillStyle = `rgba(${r},${gr},${b},${a / 255})`;
      g.font = `500 ${size}px "${family}", Roboto, sans-serif`;
      g.textAlign = ['left', 'center', 'right'][el.align] || 'center'; g.textBaseline = 'middle';
      g.fillText(sample(el.source), el.x + ([0, el.w / 2, el.w][el.align] ?? el.w / 2), el.y + el.h / 2 + 1);
      g.restore();
    }
  }
  g.restore();
}

const scratch = document.createElement('canvas');
scratch.width = SW; scratch.height = SH;
function litShare() {
  const g = scratch.getContext('2d', { willReadFrequently: true });
  drawFace(g, null, true);
  const px = g.getImageData(0, 0, SW, SH).data;
  let lit = 0;
  for (let i = 0; i < px.length; i += 4) if (px[i] | px[i + 1] | px[i + 2]) lit++;
  return (lit * 100) / (screen.round ? Math.PI * (Math.min(SW, SH) / 2) ** 2 : SW * SH);
}
const hasAod = () => els.some((e) => e.kind !== 'widget' && e.ambient >= 1);

// ---------- pictures made from fonts ----------
const scale = () => Math.max(1, Math.sqrt((SW / 194) * (SH / 368))); // new elements grow with the screen
const familyOf = (e) => {
  const s = e.source;
  if (e.kind === 'number') return 'n' + s;
  if (s >= 59 && s <= 64) return 'time';
  if (s === 70 || s === 71) return 'date';
  return { 52: 'week', 51: 'month', 50: 'ampm' }[s] || 'time';
};
const labelsFor = (source, count) => (source === 52 ? WEEK : source === 51 ? MONTHS : source === 50 ? ['AM', 'PM'] : [...'0123456789']).slice(0, count);
function styleFor(family) {
  const key = `${aod ? 'aod' : 'normal'}:${family}`;
  if (!styles.has(key)) {
    const existing = shown().find((e) => (e.kind === 'digit' || e.kind === 'number') && familyOf(e) === family);
    const base = { time: [45, 80], date: [18, 28], week: [64, 26], month: [64, 26], ampm: [40, 26] };
    const sizes = Object.fromEntries(Object.entries(base).map(([k, v]) => [k, v.map((n) => Math.round(n * scale()))]));
    const im = existing && doc.images[existing.digits[0]];
    const [w, h] = im ? [im.w, im.h] : sizes[family] || [Math.round(20 * scale()), Math.round(32 * scale())];
    styles.set(key, { font: 'sans-serif', weight: '700', color: aod ? '#a0a0a0' : '#ffffff', transparent: true, bg: '#000000', shadow: 'none', shadowColor: '#000000', w, h });
  }
  return styles.get(key);
}
const fontCss = (name) => (GENERIC.includes(name) ? name : `"${name.replace(/["\\]/g, '')}"`);
// make a font file usable under its file name; returns that name
async function addFontFile(file) {
  const name = file.name.replace(/\.[^.]+$/, '').replace(/["\\]/g, '');
  const font = new FontFace(name, await file.arrayBuffer(), { weight: '100 900' });
  document.fonts.add(await font.load());
  if (!fonts.includes(name)) fonts.push(name);
  return name;
}

// Shadows for generated pictures: "soft" fades out, "hard" is a plain offset copy. Sizes follow the picture's height.
function shadowFor(kind, height) {
  if (kind !== 'soft' && kind !== 'hard') return null;
  return kind === 'soft'
    ? { blur: Math.max(2, Math.round(height * 0.07)), dx: Math.max(1, Math.round(height * 0.02)), dy: Math.max(1, Math.round(height * 0.04)), opacity: 0.8 }
    : { blur: 0, dx: Math.max(1, Math.round(height * 0.03)), dy: Math.max(1, Math.round(height * 0.05)), opacity: 0.9 };
}
// how far a shadow reaches beyond the letters, in pixels
const shadowReach = (s) => (s ? Math.ceil(s.blur * 1.5) + Math.max(s.dx, s.dy) : 0);
const FAR = 5000; // a shadow is drawn alone by drawing the shape far away and offsetting only the shadow back
function withShadow(g, shadow, color, draw) {
  if (shadow) {
    const [r, gr, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
    g.save();
    g.shadowColor = `rgba(${r},${gr},${b},${shadow.opacity})`;
    g.shadowBlur = shadow.blur; g.shadowOffsetX = shadow.dx + FAR; g.shadowOffsetY = shadow.dy;
    g.translate(-FAR, 0); draw(); // the shape itself lands off the picture; only its shadow comes back
    g.restore();
  }
  draw();
}

async function glyphs(labels, style) {
  const { w, h, weight, color, transparent, bg } = style;
  const shadow = shadowFor(style.shadow, h), pad = shadowReach(shadow);
  const spec = (size) => `${weight} ${size}px ${fontCss(style.font)}`;
  await document.fonts.load(spec(100), labels.join(''));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.font = spec(100);
  const m = labels.map((t) => g.measureText(t));
  const wide = Math.max(...m.map((t) => t.actualBoundingBoxLeft + t.actualBoundingBoxRight));
  const up = Math.max(...m.map((t) => t.actualBoundingBoxAscent));
  const down = Math.max(...m.map((t) => t.actualBoundingBoxDescent));
  const scale = Math.min((w - 2 * pad) / wide, (h - 2 * pad) / (up + down));
  return labels.map((label) => {
    g.clearRect(0, 0, w, h);
    if (!transparent) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
    g.font = spec(100 * scale);
    g.fillStyle = color;
    const t = g.measureText(label);
    const x = (w - t.actualBoundingBoxLeft - t.actualBoundingBoxRight) / 2 + t.actualBoundingBoxLeft;
    withShadow(g, shadow, style.shadowColor, () => g.fillText(label, x, (h - (up + down) * scale) / 2 + up * scale));
    return HW.fromRGBA(HW.ARGB8888, w, h, g.getImageData(0, 0, w, h).data);
  });
}

// Put new pictures into free slots (or at the end). Returns their numbers.
function store(images, layout, fresh) {
  const used = HW.references(layout), before = HW.references(face.layout);
  const free = [];
  for (let i = 1; i < images.length; i++) if (!used.has(i) && !(i < face.images.length && !before.has(i))) free.push(i);
  return fresh.map((im) => {
    const i = free.length ? free.shift() : images.length;
    if (i > 998) throw new Error('too many pictures in this face');
    images[i] = im;
    return i;
  });
}

function keepOnScreen(layout, images) {
  for (const el of read(layout, images)) {
    if (el.kind !== 'digit' && el.kind !== 'number') continue;
    const x = clamp(el.x, 0, SW - el.w), y = clamp(el.y, 0, SH - el.h);
    if (x !== el.x || y !== el.y) layout = setPos(layout, el, x, y);
  }
  return layout;
}

async function restyle(family) {
  try {
    const targets = shown().filter((e) => (e.kind === 'digit' || e.kind === 'number') && familyOf(e) === family);
    if (!targets.length) return;
    // free the old pictures first, so their slots can be reused
    let layout = doc.layout;
    for (const t of targets) layout = HW.setPictures(layout, t.bodyPath, t.digits.map(() => 0));
    const images = doc.images.slice();
    const longest = new Map(); // label list -> numbers of the pictures made for it
    for (const t of [...targets].sort((a, b) => b.digits.length - a.digits.length)) {
      const key = labelsFor(t.source, 3).join();
      if (!longest.has(key)) {
        const made = await glyphs(labelsFor(t.source, t.digits.length), styleFor(family));
        longest.set(key, store(images, layout, made));
      }
      layout = HW.setPictures(layout, t.bodyPath, longest.get(key).slice(0, t.digits.length));
    }
    setDoc({ ...doc, images, layout: keepOnScreen(layout, images) });
  } catch (e) { toast('Could not draw the pictures: ' + e.message, true); }
}

// ---------- adding and removing ----------
const ADD = [
  ['Text (band’s own font)', [
    ['Date', { text: 17, group: 2 }], ['Weekday name', { text: 231, group: 2 }], ['Month name', { text: 232, group: 2 }],
    ['AM/PM', { text: 233, group: 1 }], ['Hour', { text: 12, group: 1 }], ['Minute', { text: 13, group: 1 }],
    ['Battery %', { text: 9 }], ['Steps', { text: 0 }], ['Heart rate', { text: 2 }], ['Calories', { text: 1 }],
  ]],
  ['Pictures from your font', [
    ['Time (hours and minutes)', { set: 'time' }], ['Date number', { set: 'date' }], ['Weekday', { set: 'week' }], ['Month', { set: 'month' }],
    ['Battery number', { number: 9 }], ['Steps number', { number: 0 }], ['Heart rate number', { number: 2 }],
  ]],
  ['Analog and rings', [
    ['Clock hands (hour, minute, second)', { hands: [150, 153, 154] }], ['Battery arc', { arc: 163 }], ['Steps arc', { arc: 161 }],
    ['Heart rate arc', { arc: 157 }], ['Minute arc', { arc: 153, group: 1 }],
  ]],
  ['Bars and pictures', [
    ['Battery bar', { bar: 163 }], ['Steps bar', { bar: 161 }], ['Minute bar', { bar: 153, group: 1 }], ['Picture from a file…', { file: true }],
  ]],
];
const SETS = { // [value code, how many pictures, column] per digit set
  time: { group: 1, parts: [[59, 3, 0, 0], [60, 10, 1, 0], [61, 6, 0, 1], [62, 10, 1, 1]] },
  date: { group: 2, parts: [[70, 4, 0, 0], [71, 10, 1, 0]] },
  week: { group: 2, parts: [[52, 7, 0, 0]] },
  month: { group: 2, parts: [[51, 12, 0, 0]] },
};
const allowedInAod = (item) => !item.set || item.set !== 'ampm';
function aodAllows(item) {
  if (!aod || item.file) return true;
  if (item.set) return allowedInAod(item);
  if (item.hands) return true;
  return AOD_VALUES.includes(item.text ?? item.number ?? item.bar ?? item.arc);
}
const rgba = (hex, a = 255) => [...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), a];
// the free height nearest to "near" for a new element of this width and height
function spot(x, w, ht, near) {
  const taken = shown().filter((e) => e.kind !== 'widget' && e.name !== 'Background' && e.x < x + w && e.x + e.w > x);
  const free = (y) => !taken.some((e) => y < e.y + e.h + 2 && y + ht + 2 > e.y);
  for (let d = 0; d < SH; d++) for (const y of [near + d, near - d]) if (y >= 4 && y <= SH - ht - 4 && free(y)) return y;
  return clamp(near, 0, SH - ht);
}

// a clock hand pointing up, turning around a point near its lower end
function handImage(length, width, color) {
  const w = width + 2, h = Math.round(length * 1.15);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = color;
  g.beginPath(); g.roundRect(1, 0, width, h, width / 2); g.fill();
  return { image: HW.fromRGBA(HW.ARGB8888, w, h, g.getImageData(0, 0, w, h).data), pivot: { x: Math.round(w / 2), y: length } };
}
function ringImage(d, lineWidth, color) {
  const c = document.createElement('canvas');
  c.width = c.height = d;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.strokeStyle = color; g.lineWidth = lineWidth;
  g.beginPath(); g.arc(d / 2, d / 2, (d - lineWidth) / 2, 0, 2 * Math.PI); g.stroke();
  return HW.fromRGBA(HW.ARGB8888, d, d, g.getImageData(0, 0, d, d).data);
}
function barImage(w, h, color) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = color;
  g.beginPath(); g.roundRect(0, 0, w, h, h / 2); g.fill();
  return HW.fromRGBA(HW.ARGB8888, w, h, g.getImageData(0, 0, w, h).data);
}

async function addElement(item) {
  try {
    if (item.file) return pickPicture();
    const ambient = screen.aod || aod ? (aod ? 1 : 0) : undefined; // screens without AOD leave it out
    const images = doc.images.slice();
    let layout = doc.layout;
    const ids = [];
    // pictures are stored one batch at a time, then referenced at once so the next batch can't take their slots
    const addTo = (group, spec) => { const r = HW.addLayer(layout, group, spec); layout = r.layout; ids.push(r.id); };
    const addWidget = (rect, spec, value) => {
      const [previewImage] = store(images, layout, [{ fmt: HW.ARGB8888, w: rect.w, h: rect.h, raw: new Uint8Array(rect.w * rect.h * 4) }]);
      const tapApp = { 0: 10, 161: 10, 2: 11, 9: 17, 163: 17 }[value];
      const r = HW.addWidget(layout, { rect, layers: [spec], preview: previewImage, tapApp });
      layout = r.layout; ids.push(r.id + '.l0');
    };
    if (item.text !== undefined) {
      const wide = Math.round(100 * Math.max(1, scale() * 0.7)), left = Math.round((SW - wide) / 2);
      const rect = { x: left, y: spot(left, wide, 36, Math.round(SH * 0.68)), w: wide, h: 36 };
      const spec = { kind: 'text', ...rect, color: rgba(aod ? '#a0a0a0' : '#ffffff'), font: screen.font || 149, align: 1, source: item.text, ambient };
      if (item.group) addTo(item.group, spec); else addWidget(rect, spec, item.text);
    } else if (item.set) {
      const { group, parts } = SETS[item.set];
      const style = styleFor(item.set);
      const first = parts.reduce((a, b) => (b[1] > a[1] ? b : a));
      const made = await glyphs(labelsFor(first[0], first[1]), style);
      const numbers = store(images, layout, made);
      const cols = Math.max(...parts.map((p) => p[2])) + 1, rows = Math.max(...parts.map((p) => p[3])) + 1;
      const x0 = Math.round((SW - cols * style.w - (cols - 1) * 4) / 2);
      const total = rows * style.h + (rows - 1) * 12;
      const across = cols * style.w + (cols - 1) * 4;
      const near = Math.round(SH * { date: 0.79, week: 0.07, month: 0.88, time: 0.5 }[item.set]);
      const y0 = item.set === 'time' ? Math.round((SH - total) / 2) : spot(x0, across, total, near);
      for (const [source, count, col, row] of parts) {
        addTo(group, { kind: 'digit', source, digits: numbers.slice(0, count), ambient,
          x: clamp(x0 + col * (style.w + 4), 0, SW - style.w), y: clamp(y0 + row * (style.h + 12), 0, SH - style.h) });
      }
    } else if (item.number !== undefined) {
      const style = styleFor('n' + item.number);
      // The last picture is for "no value". A Band 8 also draws it in its top left corner, so it is left empty.
      const made = [...await glyphs([...'0123456789'], style), { fmt: HW.ARGB8888, w: style.w, h: style.h, raw: new Uint8Array(style.w * style.h * 4) }];
      const numbers = store(images, layout, made);
      const places = { 0: 5, 2: 3, 9: 3 }[item.number];
      const w = Math.min(SW, places * style.w), x = Math.round((SW - w) / 2), y = spot(Math.round((SW - Math.min(SW, places * style.w)) / 2), w, style.h, Math.round(SH * 0.8));
      const spec = { kind: 'number', source: item.number, digits: numbers.slice(0, 10), defaults: [numbers[10], numbers[10]], align: 1, x, y, w: places * style.w, h: style.h, ambient };
      // reference the digits before asking for another free slot
      layout = HW.addLayer(layout, 1, spec).layout;
      const [previewImage] = store(images, layout, [{ fmt: HW.ARGB8888, w, h: style.h, raw: new Uint8Array(w * style.h * 4) }]);
      layout = doc.layout;
      const r = HW.addWidget(layout, { rect: { x, y, w, h: style.h }, layers: [spec], preview: previewImage, tapApp: { 0: 10, 2: 11, 9: 17 }[item.number] });
      layout = r.layout; ids.push(r.id + '.l0');
    } else if (item.hands) {
      const reach = Math.min(SW, SH) / 2;
      for (const source of item.hands) {
        const [part, thick, color] = { 150: [0.5, 0.07, '#ffffff'], 153: [0.76, 0.045, '#ffffff'], 154: [0.86, 0.018, '#ff7a1a'] }[source];
        const made = handImage(Math.round(reach * part), Math.max(2, Math.round(reach * thick)), aod ? '#909090' : color);
        if (aod && source === 154) continue; // no second hand on the always-on screen
        const [image] = store(images, layout, [made.image]);
        const side = 2 * Math.max(made.pivot.x, made.pivot.y);
        addTo(1, { kind: 'hand', image, source, pivot: made.pivot, from: 0, to: 360, ambient,
          x: Math.round((SW - side) / 2), y: Math.round((SH - side) / 2), w: side, h: side });
      }
    } else if (item.arc !== undefined) {
      const rings = els.filter((e) => e.kind === 'arc' && inMode(e)).length;
      const d = Math.max(40, Math.round(Math.min(SW, SH) * (0.94 - 0.14 * rings)) & ~1), lineWidth = Math.max(6, Math.round(Math.min(SW, SH) * 0.04));
      const color = aod ? '#707070' : { 163: '#35d07f', 161: '#3aa0ff', 157: '#ff4d5e', 153: '#ffb020' }[item.arc];
      const [image] = store(images, layout, [ringImage(d, lineWidth, color)]);
      const x = Math.round((SW - d) / 2), y = Math.round((SH - d) / 2);
      const spec = { kind: 'arc', image, source: item.arc, x, y, w: d, h: d, centre: { x: x + d / 2, y: y + d / 2 },
        radius: Math.round((d - lineWidth) / 2), lineWidth, from: 0, to: 360, ambient };
      if (item.group) addTo(item.group, spec);
      else {
        layout = HW.addLayer(layout, 1, spec).layout;
        const [previewImage] = store(images, layout, [{ fmt: HW.ARGB8888, w: d, h: d, raw: new Uint8Array(d * d * 4) }]);
        const r = HW.addWidget(doc.layout, { rect: { x, y, w: d, h: d }, layers: [spec], preview: previewImage, tapApp: { 161: 10, 157: 11, 163: 17 }[item.arc] });
        layout = r.layout; ids.push(r.id + '.l0');
      }
    } else if (item.bar !== undefined) {
      // a round screen is narrow near its edge, so bars there are shorter and higher up
      const w = Math.round(SW * (screen.round ? 0.42 : 0.62)), h = Math.round(8 * scale()), left = Math.round((SW - w) / 2);
      const y = spot(left, w, h, Math.round(SH * (screen.round ? 0.83 : 0.92)));
      const [image] = store(images, layout, [barImage(w, h, aod ? '#606060' : '#35d07f')]);
      const spec = { kind: 'bar', source: item.bar, image, x: left, y, w, h, ambient };
      if (item.group) addTo(item.group, spec);
      else {
        layout = HW.addLayer(layout, 1, spec).layout;
        const [previewImage] = store(images, layout, [{ fmt: HW.ARGB8888, w, h, raw: new Uint8Array(w * h * 4) }]);
        const r = HW.addWidget(doc.layout, { rect: { x: left, y, w, h }, layers: [spec], preview: previewImage, tapApp: { 161: 10, 163: 17 }[item.bar] });
        layout = r.layout; ids.push(r.id + '.l0');
      }
    }
    selection.clear(); ids.forEach((id) => selection.add(id));
    setDoc({ ...doc, images, layout });
    if (shown().filter((e) => e.kind !== 'widget').length > 25) toast('Huawei allows about 25 elements per screen. The band may refuse this face.', true);
  } catch (e) { toast('Could not add that: ' + e.message, true); }
}

function pickPicture() {
  const f = h('input', { type: 'file', accept: 'image/*' });
  f.onchange = async () => {
    try {
      const bmp = await createImageBitmap(f.files[0]);
      const s = Math.min(1, (Math.min(SW, SH) * 0.75) / Math.max(bmp.width, bmp.height));
      const w = Math.max(1, Math.round(bmp.width * s)), ht = Math.max(1, Math.round(bmp.height * s));
      const c = document.createElement('canvas');
      c.width = w; c.height = ht;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.imageSmoothingQuality = 'high';
      g.drawImage(bmp, 0, 0, w, ht);
      const images = doc.images.slice();
      const [image] = store(images, doc.layout, [HW.fromRGBA(HW.ARGB8888, w, ht, g.getImageData(0, 0, w, ht).data)]);
      const r = HW.addLayer(doc.layout, 1, { kind: 'image', image, x: Math.round((SW - w) / 2), y: Math.round((SH - ht) / 2), ambient: screen.aod || aod ? (aod ? 1 : 0) : undefined });
      selection.clear(); selection.add(r.id);
      setDoc({ ...doc, images, layout: r.layout });
    } catch (e) { toast('Could not read that picture: ' + e.message, true); }
  };
  f.click();
}

const removable = (e) => e.name !== 'Background' && !locked.has(e.id);
function removeSelected() {
  const list = selected().filter((e) => removable(e) && !(e.parent && selection.has(e.parent)));
  if (!list.length) return;
  let layout = doc.layout;
  // last first, so the earlier ones keep their place in the file
  for (const e of [...list].sort((a, b) => els.indexOf(b) - els.indexOf(a))) layout = HW.removeAt(layout, e.path);
  selection.clear(); hidden.clear();
  const keep = new Set([...locked].filter((id) => byId(id)?.name === 'Background'));
  locked.clear();
  setDoc({ ...doc, layout });
  els.filter((e) => e.name === 'Background' && keep.size).forEach((e) => locked.add(e.id));
  refresh();
}

function copyTimeToAod() {
  const source = els.filter((e) => e.kind === 'digit' && e.ambient !== 1 && familyOf(e) === 'time');
  if (!source.length) return toast('The normal screen has no time digits to copy. Use “Add element” instead.', true);
  const images = doc.images.slice();
  let layout = doc.layout;
  const made = new Map(); // picture number -> dimmed copy's number
  for (const e of source) {
    const missing = [...new Set(e.digits)].filter((i) => !made.has(i));
    const copies = missing.map((i) => {
      const im = doc.images[i], px = HW.toRGBA(im);
      for (let k = 0; k < px.length; k += 4) for (let c = 0; c < 3; c++) px[k + c] *= 0.6;
      return HW.fromRGBA(HW.ARGB8888, im.w, im.h, px);
    });
    store(images, layout, copies).forEach((n, k) => made.set(missing[k], n));
    const label = Number(e.path[0][1]);
    const group = HW.fields(layout).filter((x) => x.f === 1)[label];
    const kind = HW.fields(group.data).find((x) => x.f === 1)?.val ?? 1;
    layout = HW.addLayer(layout, kind, { kind: 'digit', source: e.source, digits: e.digits.map((i) => made.get(i)), x: e.x, y: e.y, ambient: 1 }).layout;
  }
  setDoc({ ...doc, images, layout });
}

// ---------- editing pictures ----------
function replaceImages(changes) {
  const images = doc.images.slice();
  for (const [i, im] of changes) images[i] = im;
  setDoc({ ...doc, images });
}
// Redraw one picture at its own size and keep its pixel format.
function repaint(index, paint) {
  const old = doc.images[index];
  const c = document.createElement('canvas');
  c.width = old.w; c.height = old.h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  paint(g, old.w, old.h);
  replaceImages([[index, HW.fromRGBA(old.fmt, old.w, old.h, g.getImageData(0, 0, old.w, old.h).data, dither)]]);
}
async function pictureFromFile(index, file) {
  try {
    const bmp = await createImageBitmap(file);
    repaint(index, (g, w, ht) => {
      const s = (fit === 'cover' ? Math.max : Math.min)(w / bmp.width, ht / bmp.height);
      if (doc.images[index].fmt === HW.RGB565) { g.fillStyle = '#000'; g.fillRect(0, 0, w, ht); }
      g.drawImage(bmp, (w - bmp.width * s) / 2, (ht - bmp.height * s) / 2, bmp.width * s, bmp.height * s);
    });
  } catch (e) { toast('Could not read that picture: ' + e.message, true); }
}
function tint(index, colour) {
  const im = doc.images[index].source || doc.images[index]; // tint the untinted picture, not the last result
  const rgb = rgba(colour);
  const px = HW.toRGBA(im);
  for (let i = 0; i < px.length; i += 4) for (let c = 0; c < 3; c++) px[i + c] = (px[i + c] * rgb[c]) / 255;
  replaceImages([[index, { ...HW.fromRGBA(im.fmt, im.w, im.h, px, false), source: im }]]);
}

// ---------- export ----------
async function jpeg(w, ht, ambient) {
  const c = document.createElement('canvas');
  c.width = w; c.height = ht;
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.scale(w / SW, ht / SH);
  drawFace(g, null, ambient);
  const blob = await new Promise((done) => c.toBlob(done, 'image/jpeg', 0.92));
  return new Uint8Array(await blob.arrayBuffer());
}
// the device's own small preview is picture 1; redraw it at the size and format it already has
function thumbnail(old) {
  if (blankPreview) return blackPreview(old);
  const small = document.createElement('canvas');
  small.width = SW; small.height = SH;
  drawFace(small.getContext('2d'));
  return shrinkPreview(small, old);
}
// a tiny preview can lose some fine colour: it then takes much less of the file
const THUMB_TOLERANCE = 14;
const packable = (like, rgba) => HW.fromRGBA(like.fmt, like.w, like.h, HW.flatten(rgba, like.w, like.h, THUMB_TOLERANCE, like.fmt === HW.RGB565 ? 2 : 1), false);
// a plain black picture of the same size and format: it packs to almost nothing
const blackPreview = (like) => HW.fromRGBA(like.fmt, like.w, like.h, Uint8ClampedArray.from({ length: like.w * like.h * 4 }, (_, i) => (i % 4 === 3 ? 255 : 0)), false);
function blankPreviewField(onchange) {
  const check = h('input', { type: 'checkbox', checked: blankPreview });
  check.onchange = () => { blankPreview = check.checked; onchange?.(); };
  return h('label', { className: 'field' }, check, h('span', {}, 'Blank preview in the watch’s list (saves space)'));
}
// the small preview made from a drawing of the face
function shrinkPreview(drawing, like) {
  const c = document.createElement('canvas');
  c.width = like.w; c.height = like.h;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(drawing, 0, 0, like.w, like.h);
  return packable(like, g.getImageData(0, 0, like.w, like.h).data);
}
// size of a preview picture already in the file, or the usual one for this screen
async function previewSize(name, usual) {
  const entry = face.entries.find((e) => e.name === name);
  if (entry) {
    try { const bmp = await createImageBitmap(new Blob([entry.data])); return [bmp.width, bmp.height]; } catch { /* use the usual size */ }
  }
  return usual || [SW, SH];
}

async function buildFile() {
  const changed = blankPreview || doc.layout !== face.layout || doc.images !== face.images || !face.entries.some((e) => e.name === 'preview/cover.jpg');
  let images = doc.images;
  const previews = {};
  if (changed) {
    images = HW.compact(images, doc.layout, face);
    const old = images[0];
    // only if picture 1 really is a miniature of the screen
    if (old.w > 1 && Math.abs(old.w / old.h - SW / SH) < 0.05) { images = images.slice(); images[0] = thumbnail(old); }
    const cover = await previewSize('preview/cover.jpg', screen.cover);
    previews['preview/cover.jpg'] = await jpeg(...cover);
    previews['preview/icon_small.jpg'] = await jpeg(...(await previewSize('preview/icon_small.jpg', screen.icon)));
    if (hasAod()) previews['preview/aod.jpg'] = await jpeg(...cover, true);
  }
  return HW.saveHwt({ ...face, layout: doc.layout, images }, doc.title, previews);
}

async function exportFile() {
  if (!face) return;
  try {
    const lit = hasAod() ? litShare() : 0;
    const data = await buildFile();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([data], { type: 'application/octet-stream' }));
    a.download = (doc.title.replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '') || 'my-face') + '.hwt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    dirty = false;
    const size = `Saved ${a.download} (${Math.round(data.length / 1024)} KB).`;
    if (lit > aodLimit()) toast(`${size} Warning: the AOD lights ${lit.toFixed(0)}% of the screen; Huawei's limit is ${aodLimit()}%.`, true);
    else toast(`${size} Open it with Gadgetbridge on your phone.${screen.code === 'HWHD07' ? '' : ' Not tested on this device yet.'}`);
  } catch (e) { toast('Export failed: ' + e.message, true); }
}

let toastTimer;
function toast(message, isError) {
  const t = $('#toast');
  t.textContent = message; t.hidden = false; t.className = isError ? 'error' : '';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 7000);
}

// ---------- canvas ----------
const offscreen = document.createElement('canvas');
offscreen.width = SW; offscreen.height = SH;
let queued = false;
function render() {
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => { queued = false; paint(); });
}
function paint() {
  const dpr = window.devicePixelRatio || 1;
  const { width, height } = canvas.getBoundingClientRect();
  if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
    canvas.width = Math.round(width * dpr); canvas.height = Math.round(height * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  if (!doc) return;
  const z = view.zoom;
  drawFace(offscreen.getContext('2d'), hidden, aod);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(offscreen, view.x, view.y, SW * z, SH * z);
  ctx.strokeStyle = aod ? '#b48cff' : '#555'; ctx.lineWidth = 1;
  if (screen.round) { ctx.beginPath(); ctx.arc(view.x + (SW * z) / 2, view.y + (SH * z) / 2, (Math.min(SW, SH) * z) / 2 + 0.5, 0, 2 * Math.PI); ctx.stroke(); }
  else ctx.strokeRect(view.x - 0.5, view.y - 0.5, SW * z + 1, SH * z + 1);
  ctx.fillStyle = aod ? '#b48cff' : '#999'; ctx.font = '11px system-ui'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillText(aod ? 'Always-on display (AOD)' : `${screen.name} · ${SW} × ${SH}`, view.x, view.y - 8);
  if (z >= 8) {
    ctx.strokeStyle = '#ffffff18'; ctx.beginPath();
    for (let x = 1; x < SW; x++) { ctx.moveTo(view.x + x * z + 0.5, view.y); ctx.lineTo(view.x + x * z + 0.5, view.y + SH * z); }
    for (let y = 1; y < SH; y++) { ctx.moveTo(view.x, view.y + y * z + 0.5); ctx.lineTo(view.x + SW * z, view.y + y * z + 0.5); }
    ctx.stroke();
  }
  const box = (e) => [view.x + e.x * z, view.y + e.y * z, e.w * z, e.h * z];
  const outline = (e, color, dashed) => {
    ctx.strokeStyle = color; ctx.setLineDash(dashed ? [4, 3] : []);
    ctx.strokeRect(...box(e)); ctx.setLineDash([]);
  };
  const over = hover && byId(hover);
  if (over && !selection.has(over.id)) outline(over, '#0d99ff', over.kind === 'widget');
  const list = selected().filter((e) => e.paths);
  list.forEach((e) => outline(e, '#0d99ff', e.kind === 'widget'));
  if (list.length) {
    const b = bounds(list);
    if (list.length > 1) outline(b, '#0d99ff', true);
    if (list.length === 1 && list[0].paths.w && !locked.has(list[0].id)) {
      const [x, y, w, ht] = box(list[0]);
      ctx.fillStyle = '#fff'; ctx.fillRect(x + w - 4, y + ht - 4, 8, 8);
      ctx.strokeStyle = '#0d99ff'; ctx.strokeRect(x + w - 4, y + ht - 4, 8, 8);
    }
    const label = `${b.w} × ${b.h}  at  ${b.x}, ${b.y}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const lw = ctx.measureText(label).width + 12;
    const cx = view.x + (b.x + b.w / 2) * z, cy = view.y + (b.y + b.h) * z + 15;
    ctx.fillStyle = '#0d99ff'; ctx.fillRect(cx - lw / 2, cy - 9, lw, 18);
    ctx.fillStyle = '#fff'; ctx.fillText(label, cx, cy);
  }
  ctx.strokeStyle = '#ff3b6b'; ctx.beginPath();
  for (const g of guides) {
    if (g.axis === 'x') { const x = view.x + g.at * z; ctx.moveTo(x, view.y - 20); ctx.lineTo(x, view.y + SH * z + 20); }
    else { const y = view.y + g.at * z; ctx.moveTo(view.x - 20, y); ctx.lineTo(view.x + SW * z + 20, y); }
  }
  ctx.stroke();
  if (drag?.mode === 'marquee') {
    ctx.fillStyle = '#0d99ff22'; ctx.strokeStyle = '#0d99ff';
    const r = [drag.start.sx, drag.start.sy, drag.now.sx - drag.start.sx, drag.now.sy - drag.start.sy];
    ctx.fillRect(...r); ctx.strokeRect(...r);
  }
}

function zoomAt(factor, cx, cy) {
  const z = clamp(view.zoom * factor, 0.25, 32);
  view.x = cx - ((cx - view.x) * z) / view.zoom;
  view.y = cy - ((cy - view.y) * z) / view.zoom;
  view.zoom = z;
  $('#zoomFit').textContent = Math.round(z * 100) + '%';
  render();
}
function zoomFit() {
  const { width, height } = canvas.getBoundingClientRect();
  view.zoom = Math.max(0.25, Math.min((width - 80) / SW, (height - 100) / SH));
  view.x = (width - SW * view.zoom) / 2; view.y = (height - SH * view.zoom) / 2;
  $('#zoomFit').textContent = Math.round(view.zoom * 100) + '%';
  render();
}
const zoomCentre = (f) => { const r = canvas.getBoundingClientRect(); zoomAt(f, r.width / 2, r.height / 2); };

function pointer(ev) {
  const r = canvas.getBoundingClientRect(), sx = ev.clientX - r.left, sy = ev.clientY - r.top;
  return { sx, sy, x: (sx - view.x) / view.zoom, y: (sy - view.y) / view.zoom };
}
function hit(p) {
  const inside = (e) => !hidden.has(e.id) && !locked.has(e.id) && p.x >= e.x && p.x < e.x + e.w && p.y >= e.y && p.y < e.y + e.h;
  // the smallest element under the pointer wins (hands and arcs have very large boxes), then the one on top
  const under = shown().reverse().filter(inside).sort((a, b) => a.w * a.h - b.w * b.h);
  return under.find((e) => e.kind !== 'widget') || under[0];
}
function onHandle(p) {
  const list = selected();
  if (list.length !== 1 || !list[0].paths?.w || locked.has(list[0].id)) return null;
  const e = list[0];
  const near = Math.abs(p.sx - (view.x + (e.x + e.w) * view.zoom)) < 7 && Math.abs(p.sy - (view.y + (e.y + e.h) * view.zoom)) < 7;
  return near ? e : null;
}

const touches = new Map(); // fingers on the canvas: two of them pan and zoom
canvas.addEventListener('pointerdown', (ev) => {
  if (!doc) return;
  document.activeElement?.blur();
  const p = pointer(ev);
  canvas.setPointerCapture(ev.pointerId);
  if (ev.pointerType === 'touch') {
    touches.set(ev.pointerId, p);
    if (touches.size > 1) {
      if (drag && drag.mode !== 'pinch') { // take back whatever the first finger had started
        if (drag.base) { selection.clear(); drag.base.forEach((id) => selection.add(id)); }
        if (drag.doc) { doc = drag.doc; els = read(doc.layout, doc.images); }
        guides = [];
      }
      drag = { mode: 'pinch' };
      refresh();
      return;
    }
  }
  if (ev.button === 1 || spaceDown) { drag = { mode: 'pan', start: p, from: { ...view } }; return; }
  if (ev.button !== 0) return;
  const handle = onHandle(p);
  if (handle) { drag = { mode: 'resize', start: p, doc, el: handle }; return; }
  const target = hit(p);
  if (!target) {
    if (!ev.shiftKey) selection.clear();
    drag = { mode: 'marquee', start: p, now: p, base: new Set(selection) };
  } else {
    if (ev.shiftKey) selection.has(target.id) ? selection.delete(target.id) : selection.add(target.id);
    else if (!selection.has(target.id)) { selection.clear(); selection.add(target.id); }
    const list = selected().filter((e) => !locked.has(e.id));
    if (selection.has(target.id)) drag = { mode: 'move', start: p, doc, group: movers(list) };
  }
  refresh();
});

canvas.addEventListener('pointermove', (ev) => {
  if (!doc) return;
  const p = pointer(ev);
  if (drag?.mode === 'pinch') {
    const before = touches.get(ev.pointerId), other = [...touches].find(([id]) => id !== ev.pointerId)?.[1];
    if (!before) return;
    touches.set(ev.pointerId, p);
    if (!other) return;
    const far = (a) => Math.max(1, Math.hypot(a.sx - other.sx, a.sy - other.sy));
    view.x += (p.sx - before.sx) / 2; view.y += (p.sy - before.sy) / 2;
    zoomAt(far(p) / far(before), (p.sx + other.sx) / 2, (p.sy + other.sy) / 2);
    return;
  }
  if (!drag) {
    hover = hit(p)?.id ?? null;
    canvas.style.cursor = spaceDown ? 'grab' : onHandle(p) ? 'nwse-resize' : 'default';
    render();
    return;
  }
  let dx = Math.round(p.x - drag.start.x), dy = Math.round(p.y - drag.start.y);
  if (drag.mode === 'pan') {
    view.x = drag.from.x + p.sx - drag.start.sx; view.y = drag.from.y + p.sy - drag.start.sy;
  } else if (drag.mode === 'marquee') {
    drag.now = p;
    const x0 = Math.min(p.x, drag.start.x), x1 = Math.max(p.x, drag.start.x);
    const y0 = Math.min(p.y, drag.start.y), y1 = Math.max(p.y, drag.start.y);
    selection.clear(); drag.base.forEach((id) => selection.add(id));
    shown().filter((e) => e.kind !== 'widget' && e.w && !locked.has(e.id) && !hidden.has(e.id))
      .filter((e) => e.x < x1 && e.x + e.w > x0 && e.y < y1 && e.y + e.h > y0)
      .forEach((e) => selection.add(e.id));
    renderPanels();
  } else if (drag.mode === 'move') {
    if (!drag.active && Math.hypot(p.sx - drag.start.sx, p.sy - drag.start.sy) < 3) return;
    drag.active = true;
    if (!drag.group.items.length) return;
    // els must describe the layout at the start of the drag while we compute from it
    els = read(drag.doc.layout, drag.doc.images);
    if (ev.ctrlKey) guides = []; else [dx, dy] = snap(drag.group, dx, dy);
    const layout = moved(drag.doc.layout, drag.group, dx, dy);
    doc = { ...drag.doc, layout };
    els = read(layout, doc.images);
    renderPanels();
  } else if (drag.mode === 'resize') {
    const e = drag.el;
    let layout = HW.patch(drag.doc.layout, e.paths.w, clamp(e.w + dx, 4, SW - e.x));
    layout = HW.patch(layout, e.paths.h, clamp(e.h + dy, 4, SH - e.y));
    doc = { ...drag.doc, layout };
    els = read(layout, doc.images);
    renderPanels();
  }
  render();
});

function endDrag(ev) {
  touches.delete(ev.pointerId);
  if (!drag || (drag.mode === 'pinch' && touches.size)) return;
  const { doc: before } = drag;
  drag = null; guides = [];
  if (before && before !== doc && !sameBytes(before.layout, doc.layout)) {
    const after = doc;
    doc = before;
    setDoc(after);
  } else { if (before) doc = before; els = read(doc.layout, doc.images); refresh(); }
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('pointerleave', () => { hover = null; render(); });

canvas.addEventListener('wheel', (ev) => {
  ev.preventDefault();
  const p = pointer(ev), unit = ev.deltaMode === 1 ? 30 : 1;
  if (ev.ctrlKey || ev.metaKey) zoomAt(Math.exp(-clamp(ev.deltaY * unit, -60, 60) / 250), p.sx, p.sy);
  else {
    view.x -= (ev.shiftKey ? ev.deltaY : ev.deltaX) * unit;
    view.y -= (ev.shiftKey ? 0 : ev.deltaY) * unit;
    render();
  }
}, { passive: false });

// ---------- panels ----------
function h(tag, props = {}, ...kids) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids.flat().filter((k) => k !== null && k !== false && k !== undefined));
  return node;
}
const panel = (title, ...kids) => h('div', { className: 'panel' }, h('h3', {}, title), ...kids);
const note = (text) => h('div', { className: 'note' }, text);
const button = (label, onclick, props = {}) => h('button', { type: 'button', onclick, ...props }, label);
const field = (label, input) => h('label', { className: 'field' }, h('span', {}, label), input);
const input = (type, value, onchange, props = {}) => {
  const el = h('input', { type, ...props });
  el.value = value;
  el.onchange = () => onchange(el.value);
  return el;
};
const select = (value, options, onchange) => {
  const el = h('select', {}, options.map(([v, label]) => h('option', { value: v }, label)));
  el.value = value;
  el.onchange = () => onchange(el.value);
  return el;
};
const filePick = (label, accept, onfile) => {
  const f = h('input', { type: 'file', accept, hidden: true });
  f.onchange = () => f.files[0] && onfile(f.files[0]);
  return h('div', { className: 'row' }, button(label, () => f.click()), f);
};
const hexOf = (rgb) => '#' + rgb.slice(0, 3).map((v) => v.toString(16).padStart(2, '0')).join('');

function addMenu() {
  const menu = h('select', { id: 'add' }, h('option', { value: '' }, aod ? '+ Add to the AOD…' : '+ Add element…'));
  const items = [];
  for (const [title, list] of ADD) {
    const group = h('optgroup', { label: title });
    for (const [label, item] of list) if (aodAllows(item)) group.append(h('option', { value: items.push(item) - 1 }, label));
    menu.append(group);
  }
  menu.onchange = () => { if (menu.value !== '') addElement(items[menu.value]); menu.value = ''; };
  return h('div', { className: 'add' }, menu);
}

function renderLayers() {
  const root = $('#layers');
  root.replaceChildren();
  if (!doc) return;
  root.append(h('h3', {}, aod ? 'AOD layers' : 'Layers'), addMenu());
  const icons = { digit: '#', number: '№', widget: '▢', text: 'T', bar: '▬', image: '▣', hand: '↗', arc: '◔', other: '?' };
  const row = (e) => {
    const toggle = (set, symbol, title) => button(symbol, (ev) => {
      ev.stopPropagation();
      set.has(e.id) ? set.delete(e.id) : set.add(e.id);
      refresh();
    }, { title, className: set.has(e.id) ? 'on' : '' });
    const cls = ['layer', e.parent && 'child', selection.has(e.id) && 'selected', hidden.has(e.id) && 'off'];
    const node = h('div', { className: cls.filter(Boolean).join(' ') },
      h('span', { className: 'icon' }, icons[e.kind]), h('span', { className: 'name', title: e.name }, e.name),
      toggle(locked, '🔒', 'Lock on canvas'), e.kind === 'widget' ? null : toggle(hidden, hidden.has(e.id) ? '🙈' : '👁', 'Hide in editor only'));
    node.onclick = (ev) => {
      if (!ev.shiftKey) selection.clear();
      selection.has(e.id) ? selection.delete(e.id) : selection.add(e.id);
      refresh();
    };
    return node;
  };
  const visible = shown();
  for (const e of visible.filter((v) => !v.parent).reverse()) {
    root.append(row(e));
    visible.filter((c) => c.parent === e.id).reverse().forEach((c) => root.append(row(c)));
  }
  if (!visible.length) root.append(h('div', { className: 'panel' }, note('Nothing here yet.')));
}

function digitPanel(family) {
  const style = styleFor(family);
  const set = (key) => (value) => { style[key] = value; restyle(family); };
  const size = (key, max) => (value) => set(key)(clamp(Math.round(Number(value)) || style[key], 4, max));
  const check = h('input', { type: 'checkbox', checked: style.transparent });
  check.onchange = () => set('transparent')(check.checked);
  return panel((FAMILY_NAMES[family] || 'Pictures') + (aod ? ' (AOD)' : ''),
    field('Font', select(style.font, fonts.map((f) => [f, f]), set('font'))),
    field('Or type an installed font', input('text', '', (v) => {
      if (!v.trim()) return;
      if (!fonts.includes(v.trim())) fonts.push(v.trim());
      set('font')(v.trim());
    }, { placeholder: 'e.g. DejaVu Sans' })),
    filePick('Load a font file…', '.ttf,.otf,.woff,.woff2', async (file) => {
      try { set('font')(await addFontFile(file)); } catch (e) { toast('Could not load that font: ' + e.message, true); }
    }),
    h('div', { className: 'row' },
      field('Weight', select(style.weight, [['300', 'Light'], ['400', 'Regular'], ['700', 'Bold'], ['900', 'Black']], set('weight'))),
      field('Colour', input('color', style.color, set('color')))),
    h('div', { className: 'row' },
      field('W', input('number', style.w, size('w', Math.round(SW / 2)), { min: 4, max: Math.round(SW / 2) })),
      field('H', input('number', style.h, size('h', Math.round(SH / 2)), { min: 4, max: Math.round(SH / 2) }))),
    h('div', { className: 'row' },
      field('Shadow', select(style.shadow, [['none', 'None'], ['soft', 'Soft'], ['hard', 'Hard']], set('shadow'))),
      field('Colour', input('color', style.shadowColor, set('shadowColor'), { disabled: style.shadow === 'none' }))),
    h('div', { className: 'row' },
      field('Transparent', check),
      field('Behind', input('color', style.bg, set('bg'), { disabled: style.transparent }))),
    button('Redraw with these settings', () => restyle(family)),
    note('Changing a setting redraws these pictures. W and H are the size of one picture. Undo brings the old ones back.'));
}

function picturePanel(el) {
  const isBg = el.name === 'Background';
  const check = h('input', { type: 'checkbox', checked: dither });
  check.onchange = () => { dither = check.checked; };
  const original = el.image < face.images.length && HW.references(face.layout).has(el.image) && doc.images[el.image] !== face.images[el.image];
  return panel(isBg ? 'Background' : 'Picture',
    filePick('Replace with an image…', 'image/*', (f) => pictureFromFile(el.image, f)),
    field('Fit', select(fit, [['cover', 'Fill (crop edges)'], ['contain', 'Show all of it']], (v) => { fit = v; })),
    isBg ? field('Solid colour', input('color', '#000000', (v) => repaint(el.image, (g, w, ht) => { g.fillStyle = v; g.fillRect(0, 0, w, ht); }))) : null,
    isBg ? null : field('Tint', input('color', '#ffffff', (v) => tint(el.image, v))),
    el.kind === 'bar' ? field('Plain bar colour', input('color', '#35d07f', (v) => replaceImages([[el.image, barImage(doc.images[el.image].w, doc.images[el.image].h, v)]]))) : null,
    doc.images[el.image].fmt === HW.RGB565 ? field('Smooth gradients (bigger file)', check) : null,
    original ? button('Restore original picture', () => replaceImages([[el.image, face.images[el.image]]])) : null,
    isBg ? note('Lines and icons painted on the old background go away when you replace it. Pick fit and smoothing before choosing the image.') : null);
}

function textPanel(el) {
  const patchAll = (paths, values) => {
    let layout = doc.layout;
    values.forEach((v, i) => { layout = HW.patch(layout, paths[i], v); });
    setDoc({ ...doc, layout });
  };
  const codes = [0, 1, 2, 9, 12, 13, 17, 26, 231, 232, 233].filter((v) => !aod || AOD_VALUES.includes(v));
  if (!codes.includes(el.source)) codes.push(el.source);
  const offered = HW.FONT_SETS[screen.fonts] || Object.keys(HW.FONTS).map(Number);
  const fontList = offered.map((code) => [code, `${HW.FONTS[code][1]} ${HW.FONTS[code][0]}`]);
  if (!offered.includes(el.font)) fontList.push([el.font, HW.FONTS[el.font] ? `${HW.FONTS[el.font][1]} ${HW.FONTS[el.font][0]}` : 'Font ' + el.font]);
  const colour = el.color;
  return panel('Text',
    field('Shows', select(el.source, codes.map((v) => [v, HW.VALUES[v] || 'value ' + v]), (v) => patchAll([el.sourcePath], [Number(v)]))),
    field('Font', select(el.font, fontList, (v) => patchAll([el.fontPath], [Number(v)]))),
    field('Align', select(el.align, [[0, 'Left'], [1, 'Centre'], [2, 'Right']], (v) => patchAll([el.alignPath], [Number(v)]))),
    colour ? field('Colour', input('color', hexOf(colour), (v) => patchAll(el.colorPaths, rgba(v, colour[3])))) : null,
    colour ? field('Opacity %', input('number', Math.round(colour[3] / 2.55), (v) => patchAll(el.colorPaths, [...colour.slice(0, 3), Math.round(clamp(Number(v) || 0, 0, 100) * 2.55)]), { min: 0, max: 100 })) : null,
    note('The band draws this with its built-in font, so the preview is approximate. Make the box bigger if the band cuts the text off.'));
}

function movingPanel(el) {
  const set = (path) => (v) => setDoc({ ...doc, layout: HW.patch(doc.layout, path, Math.round(Number(v)) || 0) });
  const codes = [150, 151, 153, 154, 118, 155, 156, 157, 158, 161, 163].filter((v) => !aod || AOD_VALUES.includes(v));
  if (!codes.includes(el.source)) codes.push(el.source);
  const number = (label, value, onchange) => field(label, input('number', value, onchange));
  const parts = [
    field('Follows', select(el.source, codes.map((v) => [v, HW.VALUES[v] || 'value ' + v]), (v) => set(el.sourcePath)(v))),
    h('div', { className: 'row' }, number('From °', el.from, set(el.fromPath)), number('To °', el.to, set(el.toPath))),
  ];
  if (el.kind === 'arc') {
    parts.push(h('div', { className: 'row' }, number('Radius', el.radius, set(el.radiusPath)), number('Width', el.lineWidth, set(el.lineWidthPath))),
      note('The picture is revealed along the ring as the value rises. 0° is twelve o’clock.'));
  } else {
    // the hand turns around this point of its picture; the box stays centred on the same spot of the screen
    const pivot = (axis) => (v) => {
      const p = { ...el.pivot, [axis]: Math.max(0, Math.round(Number(v)) || 0) };
      const side = Math.max(4, 2 * Math.max(p.x, p.y)), cx = el.x + el.w / 2, cy = el.y + el.h / 2;
      let layout = HW.patch(HW.patch(doc.layout, el.pivotPaths.x, p.x), el.pivotPaths.y, p.y);
      layout = HW.patch(HW.patch(layout, el.paths.x, Math.max(0, Math.round(cx - side / 2))), el.paths.y, Math.max(0, Math.round(cy - side / 2)));
      layout = HW.patch(HW.patch(layout, [...el.paths.x.slice(0, -1), 3], side), [...el.paths.x.slice(0, -1), 4], side);
      setDoc({ ...doc, layout });
    };
    parts.push(h('div', { className: 'row' }, number('Pivot X', el.pivot.x, pivot('x')), number('Pivot Y', el.pivot.y, pivot('y'))),
      note('The pivot is the point of the hand picture it turns around. The picture should point straight up.'));
  }
  return panel(el.kind === 'arc' ? 'Arc' : 'Clock hand', ...parts);
}

function aodPanel() {
  const lit = litShare();
  const meter = h('div', { className: 'meter' + (lit > aodLimit() ? ' over' : '') }, h('div', { style: `width:${Math.min(100, (lit / aodLimit()) * 100)}%` }));
  return panel('Always-on display',
    h('div', {}, `${lit.toFixed(1)}% of pixels lit (limit ${aodLimit()}%)`), meter,
    button('Copy time from normal screen', copyTimeToAod),
    button('Remove the whole AOD', () => {
      selection.clear();
      els.filter((e) => e.kind !== 'widget' && e.ambient === 1).forEach((e) => selection.add(e.id));
      removeSelected();
    }, { disabled: !hasAod() }),
    note(`Shown while the screen is idle.${screen.aod?.minor ? ` A face with an AOD is saved as version 2.${screen.aod.minor}.` : ''}`));
}

function renderInspector() {
  const root = $('#inspector');
  root.replaceChildren();
  if (!doc) return;
  const list = selected();
  if (!list.length) {
    const background = !aod && els.find((e) => e.name === 'Background');
    const value = (key, label) => field(label, input('text', preview[key], (v) => { preview[key] = v; refresh(); }));
    const families = [...new Set(shown().filter((e) => e.kind === 'digit' || e.kind === 'number').map(familyOf))];
    root.append(...[
      aod ? aodPanel() : null,
      panel('Preview values', value('time', 'Time'), h('div', { className: 'row' }, value('day', 'Day'), value('month', 'Month')),
        value('weekday', 'Weekday'), h('div', { className: 'row' }, value('battery', 'Battery'), value('heart', 'Heart')),
        h('div', { className: 'row' }, value('steps', 'Steps'), value('calories', 'Cal')),
        note('Only for looking at in the editor. The band shows real values.')),
      families.includes('time') ? digitPanel('time') : null,
      background ? picturePanel(background) : null,
      panel('Export', blankPreviewField(() => { dirty = true; })),
    ].filter(Boolean));
    return;
  }
  const single = list.length === 1 ? list[0] : null;
  const placed = list.filter((e) => e.paths);
  if (placed.length) {
    const b = bounds(placed);
    const place = (key) => (v) => {
      const n = Math.round(Number(v));
      if (Number.isNaN(n)) return refresh();
      setDoc({ ...doc, layout: moved(doc.layout, movers(list), key === 'x' ? n - b.x : 0, key === 'y' ? n - b.y : 0) });
    };
    const resize = (key, max) => (v) => {
      const n = clamp(Math.round(Number(v)) || single[key], 4, max);
      setDoc({ ...doc, layout: HW.patch(doc.layout, single.paths[key], n) });
    };
    const sizable = Boolean(single?.paths.w);
    root.append(panel(single ? single.name : `${list.length} layers`,
      h('div', { className: 'row' }, field('X', input('number', b.x, place('x'))), field('Y', input('number', b.y, place('y')))),
      h('div', { className: 'row' },
        field('W', input('number', b.w, sizable ? resize('w', SW - single.x) : () => {}, { disabled: !sizable })),
        field('H', input('number', b.h, sizable ? resize('h', SH - single.y) : () => {}, { disabled: !sizable }))),
      h('div', { className: 'row align' }, [['left', '⇤', 'Align left'], ['hcenter', '↔', 'Centre horizontally'], ['right', '⇥', 'Align right'],
        ['top', '⤒', 'Align top'], ['vcenter', '↕', 'Centre vertically'], ['bottom', '⤓', 'Align bottom']]
        .map(([how, symbol, title]) => button(symbol, () => align(how), { title }))),
      note(list.length > 1 ? 'Align lines them up with each other.' : 'Align is relative to the screen.')));
  }
  if (list.some(removable)) root.append(panel('', button('Delete  (Del)', removeSelected, { className: 'danger' })));
  if (!single) {
    const family = list.find((e) => e.kind === 'digit' || e.kind === 'number');
    if (family) root.append(digitPanel(familyOf(family)));
    return;
  }
  if (single.kind === 'widget') root.append(panel('Widget', note('The dashed box is the tap area. Moving it also moves what is inside.')));
  else if (single.name !== 'Background') {
    root.append(panel('Screen', field('Show on', select(single.ambient, [[0, 'Normal screen'], [1, 'AOD only'], [2, 'Both']], (v) => {
      selection.clear();
      setDoc({ ...doc, layout: HW.patch(doc.layout, single.ambientPath, Number(v)) });
    }))));
  }
  if (single.kind === 'text') root.append(textPanel(single));
  if (single.kind === 'number') {
    root.append(panel('Number', field('Align', select(single.align, [[0, 'Left'], [1, 'Centre'], [2, 'Right']], (v) => {
      // what the stored position means depends on the alignment: rewrite it so the box stays where it is
      const align = Number(v), layout = HW.patch(doc.layout, single.alignPath, align);
      setDoc({ ...doc, layout: HW.moveTo(layout, { ...single, anchor: HW.anchor({ ...single, align }) }, single.x, single.y) });
    })), note('The preview of picture numbers is approximate. Right alignment has not been checked on a device.')));
  }
  if (single.kind === 'digit' || single.kind === 'number') root.append(digitPanel(familyOf(single)));
  if (single.kind === 'hand' || single.kind === 'arc') root.append(movingPanel(single));
  if (['image', 'bar', 'hand', 'arc'].includes(single.kind)) root.append(picturePanel(single));
}

function renderPanels() { renderLayers(); renderInspector(); chrome(); }
function chrome() {
  $('#undo').disabled = !undoStack.length;
  $('#redo').disabled = !redoStack.length;
  $('#export').disabled = !doc;
  $('#title').disabled = !doc;
  $('#modeNormal').disabled = !doc;
  $('#modeAod').disabled = !doc || (!screen.aod && !hasAod());
  $('#modeAod').title = doc && !screen.aod ? 'This device has no always-on display faces' : 'Always-on display';
  $('#modeNormal').classList.toggle('on', !aod);
  $('#modeAod').classList.toggle('on', aod);
  if (doc && document.activeElement !== $('#title')) $('#title').value = doc.title;
}
function refresh() {
  for (const id of selection) { const e = byId(id); if (!e || !inMode(e)) selection.delete(id); }
  renderPanels(); render();
}
function setMode(next) { aod = next; selection.clear(); hover = null; refresh(); }

// ---------- global controls ----------
$('#open').onclick = $('#openBig').onclick = () => $('#file').click();
for (const list of [$('#new'), $('#newBig')]) {
  for (const [code, sc] of Object.entries(HW.SCREENS).sort((a, b) => (b[0] === 'HWHD07') - (a[0] === 'HWHD07'))) {
    if (!sc.xml && !sc.untested) list.append(h('option', { value: code }, `${sc.name} (${sc.w}×${sc.h})`));
  }
  list.onchange = () => { const code = list.value; list.value = ''; if (code) startBlank(code); };
}
$('#file').onchange = (e) => { if (e.target.files[0]) open(e.target.files[0]); e.target.value = ''; };
$('#title').onchange = (e) => setDoc({ ...doc, title: e.target.value });
$('#modeNormal').onclick = () => setMode(false);
$('#modeAod').onclick = () => setMode(true);
$('#undo').onclick = undo;
$('#redo').onclick = redo;
$('#export').onclick = exportFile;
$('#zoomIn').onclick = () => zoomCentre(1.25);
$('#zoomOut').onclick = () => zoomCentre(0.8);
$('#zoomFit').onclick = zoomFit;
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => {
  e.preventDefault();
  const file = e.dataTransfer.files[0];
  if (!file) return;
  if (file.type.startsWith('image/') && Gallery.isOpen()) Gallery.choose(file);
  else if (file.type.startsWith('image/') && doc) {
    const bg = els.find((el) => el.name === 'Background');
    if (bg) pictureFromFile(bg.image, file);
  } else open(file);
});
addEventListener('keydown', (e) => {
  const key = e.key.toLowerCase(), cmd = e.ctrlKey || e.metaKey;
  if (Gallery.isOpen()) { // the editor behind it must not react
    if (cmd && key === 's') { e.preventDefault(); $('#gExport').click(); }
    if (key === 'escape') Gallery.close();
    else Gallery.key(e);
    return;
  }
  if (cmd && key === 's') { e.preventDefault(); exportFile(); return; }
  if (e.target.matches('input, select')) return;
  if (!doc) return;
  if (cmd && key === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); }
  else if (cmd && key === 'y') { e.preventDefault(); redo(); }
  else if (cmd && key === 'a') { e.preventDefault(); shown().filter((el) => el.kind !== 'widget' && !locked.has(el.id)).forEach((el) => selection.add(el.id)); refresh(); }
  else if (key === 'delete' || key === 'backspace') { e.preventDefault(); removeSelected(); }
  else if (key === 'escape') { selection.clear(); refresh(); }
  else if (e.code === 'Digit1' && e.shiftKey) zoomFit();
  else if (e.code === 'Space') { e.preventDefault(); spaceDown = true; canvas.style.cursor = 'grab'; }
  else if (key.startsWith('arrow') && selection.size) {
    e.preventDefault();
    const step = e.shiftKey ? 10 : 1;
    const [dx, dy] = { arrowleft: [-step, 0], arrowright: [step, 0], arrowup: [0, -step], arrowdown: [0, step] }[key];
    const layout = moved(doc.layout, movers(selected().filter((el) => !locked.has(el.id))), dx, dy);
    if (!sameBytes(layout, doc.layout)) setDoc({ ...doc, layout });
  }
});
addEventListener('keyup', (e) => { if (e.code === 'Space') { spaceDown = false; canvas.style.cursor = 'default'; } });
addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });
new ResizeObserver(render).observe($('#stage'));
