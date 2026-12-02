'use strict';
// Gallery face, the simple way: your picture cropped to the screen, with date, clock and one value on top.
// It builds an ordinary face, so exporting works as everywhere else and it can still be opened in the editor.
const Gallery = (() => {
  const root = $('#gallery'), view = $('#gView'), out = view.getContext('2d');
  const small = document.createElement('canvas'); // the face at the device's real size
  const NAMES = { 'sans-serif': 'Sans', serif: 'Serif', monospace: 'Mono', cursive: 'Handwriting', 'system-ui': 'System' };
  const PLACES = { 0: 5, 1: 4, 2: 3, 9: 3 }, TAP = { 0: 10, 2: 11, 9: 17 };
  // place: 'top', 'middle', 'bottom' or '' once moved by hand; then cx, cy (the block's centre, 0 to 1) count
  const opt = { code: 'HWHD07', font: 'sans-serif', weight: '700', color: '#ffffff', date: true, stacked: false, widget: '9', size: 1, place: 'middle', cx: 0.5, cy: 0.5, quality: 'balanced', shadow: 'none', backdrop: 'none', strength: 0.6 };
  const SMALLEST = 0.4;
  // How hard the photo is compressed. Dithering hides colour steps but its speckle hardly packs at all; the last
  // two redraw the photo in a few colours, the only thing that shrinks a very detailed one a lot.
  const QUALITY = {
    best: { name: 'Best picture', dither: true }, balanced: { name: 'Balanced', flat: 4 }, small: { name: 'Smaller', flat: 10 },
    poster: { name: 'Flat colours', colours: 6, passes: 1 }, tiny: { name: '3 colours', colours: 3, passes: 2 },
  };
  const cache = { key: '', images: {} }; // the photo as each setting would store it
  const tiles = {}; // setting -> its little preview and size
  const compare = $('#compare'), cView = $('#cView');
  let waiting = null, split = 0.5;
  const crop = { zoom: 1, x: 0.5, y: 0.5 }; // x, y: the point of the picture in the middle of the screen, 0 to 1
  const fingers = new Map();
  let photo = null, art = null, version = 0, made = null, move = null, shownAt = null, building = Promise.resolve();

  const dims = () => HW.SCREENS[opt.code];
  const grow = () => { const { w, h } = dims(); return Math.max(1, Math.sqrt((w / 194) * (h / 368))); };

  // ---------- the picture ----------
  function framing() {
    const { w, h } = dims();
    const s = Math.max(w / photo.width, h / photo.height) * crop.zoom;
    const vw = w / s, vh = h / s;
    const cx = clamp(crop.x * photo.width, vw / 2, photo.width - vw / 2), cy = clamp(crop.y * photo.height, vh / 2, photo.height - vh / 2);
    return { s, cx, cy, vw, vh };
  }
  function drawPhoto(g) {
    const { w, h } = dims();
    g.fillStyle = '#000';
    g.fillRect(0, 0, w, h);
    if (!photo) return;
    const f = framing();
    g.imageSmoothingQuality = 'high';
    g.drawImage(photo, f.cx - f.vw / 2, f.cy - f.vh / 2, f.vw, f.vh, 0, 0, w, h);
    behindClock(g);
  }
  // Behind the clock: a soft dark patch (gradient shadow) or a blurred patch of the photo, fading out at its edges.
  function behindClock(g) {
    if (opt.backdrop === 'none' || !art) return;
    const { w, h } = dims(), { box, bleed } = arrange(), k = grow(), s = opt.strength, feather = Math.round((opt.backdrop === 'dim' ? 30 : 20) * k);
    const x0 = Math.max(0, box.x - bleed - feather), y0 = Math.max(0, box.y - bleed - feather);
    const x1 = Math.min(w, box.x + box.w + bleed + feather), y1 = Math.min(h, box.y + box.h + bleed + feather), pw = x1 - x0, ph = y1 - y0;
    if (pw < 4 || ph < 4) return;
    const patch = document.createElement('canvas');
    patch.width = pw; patch.height = ph;
    const p = patch.getContext('2d');
    if (opt.backdrop === 'blur') { // shrink, then stretch back: a cheap blur that works in every browser
      let from = g.canvas, fw = pw, fh = ph, sx = x0, sy = y0, sw_ = pw, sh_ = ph;
      for (let i = 0, steps = 2 + Math.round(2 * s); i < steps; i++) { // halve it again and again: 4 to 16 times smaller
        const t = document.createElement('canvas');
        t.width = Math.max(2, Math.round(fw / 2)); t.height = Math.max(2, Math.round(fh / 2));
        const tg = t.getContext('2d'); tg.imageSmoothingQuality = 'high';
        tg.drawImage(from, sx, sy, sw_, sh_, 0, 0, t.width, t.height);
        from = t; fw = t.width; fh = t.height; sx = sy = 0; sw_ = fw; sh_ = fh;
      }
      p.imageSmoothingQuality = 'high';
      p.drawImage(from, 0, 0, fw, fh, 0, 0, pw, ph);
      p.fillStyle = `rgba(0,0,0,${0.25 * s})`; p.fillRect(0, 0, pw, ph); // a little dark too, so letters stand out
    } else { // an oval, darkest in the middle and fading evenly to nothing
      const rx = pw / 2, ry = ph / 2, cover = Math.min(1, ((box.w / 2 + bleed) / rx) * 0.9);
      p.save();
      p.translate(rx, ry); p.scale(1, ry / rx);
      const gradient = p.createRadialGradient(0, 0, 0, 0, 0, rx);
      gradient.addColorStop(0, `rgba(0,0,0,${0.85 * s})`); gradient.addColorStop(cover * 0.7, `rgba(0,0,0,${0.7 * s})`);
      gradient.addColorStop(1, 'rgba(0,0,0,0)');
      p.fillStyle = gradient; p.fillRect(-rx, -rx, 2 * rx, 2 * rx * (rx / ry) * (ry / rx));
      p.restore();
      g.drawImage(patch, x0, y0);
      return;
    }
    // the edge fades: keep only a blurred rectangle of the patch
    const mask = document.createElement('canvas');
    mask.width = pw; mask.height = ph;
    const m = mask.getContext('2d');
    m.shadowColor = '#000'; m.shadowBlur = feather; m.shadowOffsetX = FAR;
    m.fillRect(feather * 0.8 - FAR, feather * 0.8, pw - feather * 1.6, ph - feather * 1.6);
    p.globalCompositeOperation = 'destination-in';
    p.drawImage(mask, 0, 0);
    g.drawImage(patch, x0, y0);
  }
  // the cropped photo in the face's own picture format, as this setting stores it
  function background(quality = opt.quality) {
    const { w, h, rgb565 } = dims(), q = QUALITY[quality];
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true });
    drawPhoto(g);
    const full = g.getImageData(0, 0, w, h).data;
    const px = q.colours ? HW.fewColours(full, w, h, q.colours, q.passes) : HW.flatten(full, w, h, q.flat, rgb565 ? 2 : 1);
    return HW.fromRGBA(rgb565 ? HW.RGB565 : HW.ARGB8888, w, h, px, q.dither);
  }
  // everything the stored photo depends on, apart from the setting
  let photoNumber = 0;
  const photoKey = () => [photoNumber, opt.code, crop.zoom, crop.x, crop.y, opt.backdrop, opt.strength, opt.backdrop !== 'none' && art ? Object.values(arrange().box).join('.') + arrange().bleed : ''].join();
  const stored = (quality) => (cache.key === photoKey() ? cache.images[quality] : undefined);
  // About how big the file for the watch will be: the photo, its small preview, and each lettering picture.
  function estimate(image, face, layout) {
    const { thumb, rgb565 } = dims(), like = { w: thumb[0], h: thumb[1], fmt: rgb565 ? HW.RGB565 : HW.ARGB8888 };
    const preview = blankPreview ? blackPreview(like) : shrinkPreview(face, like);
    const lettering = new Set(layout.items.flatMap((i) => i.list));
    return 1200 + [image, preview, ...lettering].reduce((n, im) => n + HW.packedSize(im), 0);
  }
  const kilobytes = (image, face, layout) => Math.round(estimate(image, face, layout) / 1024);
  // once things stop moving, work out each setting in turn (the chosen one first) and show it
  function later(wait = 250) { clearTimeout(waiting); waiting = setTimeout(refine, wait); }
  function refine() {
    if (!photo || !art || root.hidden) return;
    if (move) { later(); return; }
    if (cache.key !== photoKey()) Object.assign(cache, { key: photoKey(), images: {} });
    const next = [opt.quality, ...Object.keys(QUALITY)].find((q) => !cache.images[q]);
    if (!next) { Object.keys(QUALITY).forEach(showTile); return; }
    cache.images[next] = background(next);
    showTile(next);
    if (next === opt.quality) { paint(); showCompare(); }
    later(0);
  }
  function showTile(quality) {
    const image = stored(quality), { canvas: face, size } = tiles[quality];
    if (!image) { size.textContent = '…'; return; }
    const { w, h } = dims(), layout = arrange();
    face.width = w; face.height = h;
    compose(face.getContext('2d'), layout, image);
    size.textContent = `${kilobytes(image, face, layout)} KB`;
  }
  const keepCrop = (cx, cy) => { crop.x = cx / photo.width; crop.y = cy / photo.height; const f = framing(); crop.x = f.cx / photo.width; crop.y = f.cy / photo.height; };
  function pan(dx, dy) { const f = framing(); keepCrop(f.cx - dx / f.s, f.cy - dy / f.s); }
  // zoom while the point (x, y) of the screen stays on the same spot of the picture
  function zoomTo(zoom, x = dims().w / 2, y = dims().h / 2) {
    if (!photo) return;
    const { w, h } = dims(), a = framing();
    const ix = a.cx + (x - w / 2) / a.s, iy = a.cy + (y - h / 2) / a.s;
    crop.zoom = clamp(zoom, 1, 5);
    const b = framing();
    keepCrop(ix - (x - w / 2) / b.s, iy - (y - h / 2) / b.s);
    draw();
  }

  // ---------- lettering ----------
  // Pictures of these labels, all at one size, as large as fits maxW x maxH.
  // All pictures are equally wide, so align says which side narrow labels stick to.
  async function lettering(labels, maxW, maxH, align, slim = false) {
    const { font, weight, color } = opt; // the shadow's colour is black
    const spec = (size) => `${weight} ${size}px ${fontCss(font)}`;
    await document.fonts.load(spec(100), labels.join(''));
    const c = document.createElement('canvas');
    const g = c.getContext('2d', { willReadFrequently: true });
    g.font = spec(100);
    const m = labels.map((t) => g.measureText(t));
    const wide = Math.max(...m.map((t) => t.actualBoundingBoxLeft + t.actualBoundingBoxRight));
    const up = Math.max(...m.map((t) => t.actualBoundingBoxAscent)), down = Math.max(...m.map((t) => t.actualBoundingBoxDescent));
    const k = Math.min(maxW / wide, maxH / (up + down));
    // The picture grows by "bleed" on every side to hold the shadow; the layout ignores that margin, so letters keep their spacing.
    // (a slim shadow is a plain 1 pixel copy: the band spaces number digits by their picture width, so wide margins would spread them)
    const shadow = slim ? (opt.shadow === 'none' ? null : { blur: 0, dx: 1, dy: 1, opacity: 0.85 }) : shadowFor(opt.shadow, maxH), bleed = shadowReach(shadow);
    const inner = { w: Math.ceil(wide * k) + 2, h: Math.ceil((up + down) * k) + 2 };
    c.width = inner.w + 2 * bleed; c.height = inner.h + 2 * bleed;
    return labels.map((label) => {
      g.clearRect(0, 0, c.width, c.height);
      g.font = spec(100 * k); g.fillStyle = color;
      const t = g.measureText(label);
      const spare = inner.w - t.actualBoundingBoxLeft - t.actualBoundingBoxRight;
      const left = align === 'left' ? 1 : align === 'right' ? spare - 1 : spare / 2;
      withShadow(g, shadow, '#000000', () => g.fillText(label, bleed + left + t.actualBoundingBoxLeft, bleed + 1 + up * k));
      return Object.assign(HW.fromRGBA(HW.ARGB8888, c.width, c.height, steps(g.getImageData(0, 0, c.width, c.height).data, shadow)), { bleed });
    });
  }
  // A shadow fades through hundreds of shades, which pack badly; a few steps look the same on the band and take far less room.
  function steps(rgba, shadow) {
    if (!shadow) return rgba;
    const out = Uint8ClampedArray.from(rgba), levels = 7;
    for (let i = 0; i < out.length; i += 4) {
      if (!out[i + 3]) continue;
      for (let c = 0; c < 4; c++) out[i + c] = Math.round((out[i + c] * levels) / 255) * (255 / levels);
    }
    return out;
  }
  // cut a colon to its dots and put them at the middle of the digits' height; its shadow margin (bleed) stays around them
  function narrow(im, margin) {
    const px = HW.toRGBA(im), b = im.bleed || 0;
    let x0 = im.w, x1 = -1, y0 = im.h, y1 = -1;
    for (let y = 0; y < im.h; y++) for (let x = 0; x < im.w; x++) if (px[(y * im.w + x) * 4 + 3] > 120) { // the dots themselves, not their shadow
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    if (x1 < 0) return im;
    const innerH = im.h - 2 * b, w = x1 - x0 + 1 + 2 * margin + 2 * b, cut = new Uint8ClampedArray(w * im.h * 4), top = Math.round((innerH - (y1 - y0 + 1)) / 2);
    for (let sy = Math.max(0, y0 - b); sy <= Math.min(im.h - 1, y1 + b); sy++) {
      for (let sx = Math.max(0, x0 - b); sx <= Math.min(im.w - 1, x1 + b); sx++) {
        const dx = sx - x0 + margin + b, dy = sy - y0 + top + b;
        if (dx < 0 || dx >= w || dy < 0 || dy >= im.h) continue;
        cut.set(px.subarray((sy * im.w + sx) * 4, (sy * im.w + sx) * 4 + 4), (dy * w + dx) * 4);
      }
    }
    return Object.assign(HW.fromRGBA(HW.ARGB8888, w, im.h, cut), { bleed: b });
  }
  function icon(value, d) {
    const shadow = shadowFor(opt.shadow, d), bleed = shadowReach(shadow);
    const shape = document.createElement('canvas');
    shape.width = shape.height = d;
    const g = shape.getContext('2d', { willReadFrequently: true });
    g.scale(d / 24, d / 24);
    g.fillStyle = g.strokeStyle = opt.color;
    g.beginPath();
    if (value === 9) { // battery
      g.lineWidth = 2; g.strokeRect(2, 7, 17, 10); g.fillRect(20, 10, 3, 4); g.fillRect(4.5, 9.5, 9, 5);
    } else if (value === 2) { // heart
      g.moveTo(12, 21); g.bezierCurveTo(-4, 11, 4, -1, 12, 7); g.bezierCurveTo(20, -1, 28, 11, 12, 21); g.fill();
    } else if (value === 0) { // two footprints
      for (const [x, y] of [[7.5, 9], [16.5, 6]]) {
        g.beginPath(); g.ellipse(x, y, 3.2, 5.5, 0, 0, 2 * Math.PI); g.fill();
        g.beginPath(); g.arc(x, y + 9, 2.4, 0, 2 * Math.PI); g.fill();
      }
    } else { // flame
      g.moveTo(13, 1); g.bezierCurveTo(14, 8, 21, 9, 20, 16); g.bezierCurveTo(19, 25, 5, 25, 4, 16);
      g.bezierCurveTo(4, 11, 8, 10, 9, 6); g.bezierCurveTo(11, 8, 11, 10, 12, 11); g.bezierCurveTo(14, 8, 14, 5, 13, 1); g.fill();
    }
    const c = document.createElement('canvas');
    c.width = c.height = d + 2 * bleed;
    const out = c.getContext('2d', { willReadFrequently: true });
    withShadow(out, shadow, '#000000', () => out.drawImage(shape, bleed, bleed));
    return Object.assign(HW.fromRGBA(HW.ARGB8888, c.width, c.height, steps(out.getImageData(0, 0, c.width, c.height).data, shadow)), { bleed });
  }
  // All the pictures for one size k, with the choices they were made for.
  async function pictures(k) {
    const size = (n) => Math.max(1, Math.round(n * k));
    const { date: withDate, widget, stacked } = opt;
    const clock = await lettering([...'0123456789', ':'], size(36), size(60));
    const set = { k, stacked, widget, time: clock.slice(0, 10), colon: narrow(clock[10], size(2)) };
    if (withDate) {
      set.week = await lettering(WEEK, size(50), size(18), 'right');
      // the two date digits lean towards each other; same height as the weekday
      const week = set.week[0], date = (align) => lettering([...'0123456789'], size(40), Math.max(1, week.h - 2 * week.bleed - 2), align);
      set.tens = (await date('right')).slice(0, 4);
      set.ones = await date('left');
    }
    if (widget !== '') {
      set.number = await lettering([...'0123456789'], size(17), size(24), undefined, true);
      set.icon = icon(Number(widget), size(22));
    }
    return set;
  }
  // The pictures at the chosen size, or smaller if the block would not fit the screen.
  async function fitted() {
    const { w, h, round } = dims();
    // how many times bigger the block could be: clear of a band's rounded corners, inside a round screen's circle
    const spare = (set) => {
      const { box: b, items } = arrange(set);
      const { bleed } = arrange(set);
      if (!round) return Math.min((w - 2 * bleed) / b.w, (0.93 * h - 2 * bleed) / b.h);
      const far = Math.max(...items.flatMap((i) => [i.x, i.x + i.w].flatMap((x) => [i.y, i.y + i.h].map((y) => Math.hypot(x - b.x - b.w / 2, y - b.y - b.h / 2)))));
      return (0.97 * Math.min(w, h)) / 2 / far;
    };
    let set = await pictures(grow() * opt.size);
    for (let i = 0; i < 4 && spare(set) < 1; i++) set = await pictures(set.k * spare(set) * 0.995);
    set.largest = clamp((set.k * spare(set)) / grow(), SMALLEST, 3);
    return set;
  }

  // ---------- arranging ----------
  // Every element with its place on the screen, and the box around the whole block.
  function arrange(set = art) {
    const gap = (n) => Math.round(n * set.k), { w: sw, h: sh, round } = dims(), rows = [];
    // sizes are of the letters themselves; a picture's shadow margin (bleed) sticks out around that
    const sized = (im) => { const b = im.bleed || 0; return { w: im.w - 2 * b, h: im.h - 2 * b, bleed: b }; };
    const digit = (source, list) => ({ kind: 'digit', source, list, ...sized(list[0]) });
    const still = (im) => ({ kind: 'image', list: [im], ...sized(im) });
    if (set.week) rows.push({ gap: 0, items: [digit(52, set.week), { w: gap(5) }, digit(70, set.tens), { w: gap(1) }, digit(71, set.ones)] });
    const t = set.time, hours = [digit(59, t.slice(0, 3)), digit(60, t)], minutes = [digit(61, t.slice(0, 6)), digit(62, t)];
    if (set.stacked) rows.push({ gap: gap(8), items: hours }, { gap: gap(6), items: minutes });
    else rows.push({ gap: gap(8), items: [...hours, still(set.colon), ...minutes] });
    if (set.number) {
      const source = Number(set.widget), places = PLACES[source];
      rows.push({ gap: gap(12), items: [still(set.icon)] });
      rows.push({ gap: gap(4), items: [{ kind: 'number', source, list: set.number, w: places * set.number[0].w, h: set.number[0].h, bleed: 0, widget: true }] });
    }
    rows[0].gap = 0;
    for (const r of rows) { r.w = r.items.reduce((n, i) => n + i.w, 0); r.h = Math.max(...r.items.map((i) => i.h || 0)); }
    const bw = Math.max(...rows.map((r) => r.w)), bh = rows.reduce((n, r) => n + r.gap + r.h, 0);
    const bleed = Math.max(...rows.flatMap((r) => r.items.map((i) => i.bleed || 0)));
    // top and bottom keep a margin (wider on round screens) as long as the block leaves room for it
    const margin = Math.min(Math.round(sh * (round ? 0.12 : 0.05)), Math.max(0, Math.floor((sh - bh) / 2)));
    const x = clamp(Math.round((opt.place ? 0.5 : opt.cx) * sw - bw / 2), bleed, sw - bw - bleed);
    const wanted = { top: margin, middle: Math.round((sh - bh) / 2), bottom: sh - bh - margin }[opt.place];
    const y = clamp(wanted ?? Math.round(opt.cy * sh - bh / 2), bleed, sh - bh - bleed);
    const items = [];
    let top = y;
    for (const r of rows) {
      top += r.gap;
      let left = x + Math.round((bw - r.w) / 2);
      for (const i of r.items) { if (i.kind) items.push({ ...i, x: left, y: top }); left += i.w; }
      top += r.h;
    }
    return { items, box: { x, y, w: bw, h: bh }, bleed, freeX: Math.max(bleed, sw - bw - bleed), freeY: Math.max(bleed, sh - bh - bleed) };
  }

  // ---------- moving and sizing ----------
  // put the block's top left corner here
  function moveBlock(x, y) {
    if (!art) return;
    const { w, h } = dims(), a = arrange();
    x = clamp(x, a.bleed, a.freeX); y = clamp(y, a.bleed, a.freeY);
    if (Math.abs(x + a.box.w / 2 - w / 2) < 4) x = w / 2 - a.box.w / 2; // stick to the middle when close to it
    opt.place = '';
    opt.cx = (x + a.box.w / 2) / w; opt.cy = (y + a.box.h / 2) / h;
    draw();
  }
  const nudge = (dx, dy) => { if (art) { const b = arrange().box; moveBlock(b.x + dx, b.y + dy); } };
  // sideways only, keeping a top, middle or bottom placement
  function slideX(x) {
    const a = arrange();
    if (opt.place) opt.cy = (a.box.y + a.box.h / 2) / dims().h;
    moveBlock(x, a.box.y);
  }
  function resize(size) {
    if (!art) return building;
    opt.size = clamp(size, SMALLEST, art.largest);
    $('#gSize').value = opt.size; showSize(opt.size);
    return rebuild();
  }
  const currentSize = () => Math.min(opt.size, art.largest);
  // move the picture so that its visible part starts this far across and down, 0 to 1
  function slidePhoto(fx, fy) {
    if (!photo) return;
    const f = framing();
    keepCrop(fx === null ? f.cx : f.vw / 2 + fx * (photo.width - f.vw), fy === null ? f.cy : f.vh / 2 + fy * (photo.height - f.vh));
    draw();
  }

  // ---------- preview ----------
  // The face at the device's real size. bg: the photo as stored; without it, the photo in full colour.
  function compose(g, layout, bg) {
    if (bg) g.drawImage(picture(bg), 0, 0); else drawPhoto(g);
    for (const i of layout.items) {
      if (i.kind === 'image') g.drawImage(picture(i.list[0]), i.x - i.bleed, i.y - i.bleed);
      else if (i.kind === 'digit') g.drawImage(picture(i.list[pictureNumber(i.source)] ?? i.list[0]), i.x - i.bleed, i.y - i.bleed);
      else {
        const chars = [...String(sample(i.source)).replace(/\D/g, '')].slice(0, PLACES[i.source]), cell = i.list[0].w;
        let left = i.x + Math.round((i.w - chars.length * cell) / 2);
        for (const c of chars) { g.drawImage(picture(i.list[Number(c)]), left, i.y); left += cell; }
      }
    }
  }
  const showSize = (size) => { $('#gSizeText').textContent = `${Math.round(size * 100)}%`; };
  // set a slider from the face, greyed out when there is nowhere to move
  function slider(id, value, max, min = 0) {
    const e = $(id);
    e.disabled = !(max - min > 0.5);
    e.min = min; e.max = Math.max(min + 1, max); e.value = value;
  }
  function sliders(layout) {
    slider('#gX', layout.box.x, layout.freeX, layout.bleed);
    slider('#gY', layout.box.y, layout.freeY, layout.bleed);
    const f = photo && framing(), across = f ? photo.width - f.vw : 0, down = f ? photo.height - f.vh : 0;
    slider('#gPX', across > 0.5 ? ((f.cx - f.vw / 2) / across) * 1000 : 500, across > 0.5 ? 1000 : 0);
    slider('#gPY', down > 0.5 ? ((f.cy - f.vh / 2) / down) * 1000 : 500, down > 0.5 ? 1000 : 0);
    $('#gZoom').value = crop.zoom;
    for (const b of root.querySelectorAll('[data-place]')) b.classList.toggle('on', b.dataset.place === opt.place);
  }
  const touchScreen = matchMedia('(pointer: coarse)');
  function draw() { paint(); later(); showCompare(); }
  function paint() {
    if (root.hidden || !art) return;
    const { w, h, round } = dims(), box = view.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    view.width = Math.round(box.width * dpr); view.height = Math.round(box.height * dpr);
    const z = Math.max(0.1, Math.min((box.width - 24) / w, (box.height - 24) / h));
    shownAt = { z, x: (box.width - w * z) / 2, y: (box.height - h * z) / 2 };
    small.width = w; small.height = h;
    const layout = arrange();
    const chosen = stored(opt.quality);
    compose(small.getContext('2d'), layout, chosen);
    out.setTransform(dpr, 0, 0, dpr, 0, 0);
    out.save();
    out.translate(shownAt.x, shownAt.y); out.scale(z, z);
    out.beginPath();
    if (round) out.arc(w / 2, h / 2, Math.min(w, h) / 2, 0, 2 * Math.PI); else out.roundRect(0, 0, w, h, Math.min(w, h) * 0.12);
    out.clip();
    out.drawImage(small, 0, 0);
    out.restore();
    out.strokeStyle = '#666'; out.lineWidth = 1;
    out.beginPath();
    if (round) out.arc(shownAt.x + (w * z) / 2, shownAt.y + (h * z) / 2, (Math.min(w, h) * z) / 2, 0, 2 * Math.PI);
    else out.roundRect(shownAt.x, shownAt.y, w * z, h * z, Math.min(w, h) * z * 0.12);
    out.stroke();
    // the block's outline and its resize corner are drawn for the preview only
    const b = layout.box, left = shownAt.x + b.x * z, top = shownAt.y + b.y * z;
    const busy = move && ['block', 'size', 'pinchSize'].includes(move.what);
    out.strokeStyle = busy ? '#0d99ff' : '#0d99ffaa'; out.lineWidth = busy ? 2 : 1; out.setLineDash([5, 4]);
    out.strokeRect(left, top, b.w * z, b.h * z);
    out.setLineDash([]);
    out.fillStyle = '#fff'; out.strokeStyle = '#0d99ff'; out.lineWidth = 2;
    out.fillRect(left + b.w * z - 6, top + b.h * z - 6, 12, 12); out.strokeRect(left + b.w * z - 6, top + b.h * z - 6, 12, 12);
    sliders(layout);
    $('#gTiles').classList.toggle('round', Boolean(round));
    for (const [q, tile] of Object.entries(tiles)) {
      tile.button.classList.toggle('on', q === opt.quality);
      if (!stored(q)) tile.size.textContent = photo ? '…' : '';
    }
    if (!photo) $('#gBytes').textContent = '';
    else if (!chosen) $('#gBytes').textContent = 'Working out the size…';
    else if (!move) $('#gBytes').textContent = `About ${kilobytes(chosen, small, layout)} KB goes to the watch.`;
    $('#gHint').textContent = !photo ? (touchScreen.matches ? 'Tap here to choose a picture.' : 'Click here to choose a picture, or drop one in.')
      : touchScreen.matches ? 'Drag the picture or the clock. Pinch the picture to zoom, pinch the clock to resize it.'
        : 'Drag the picture or the clock. Scroll to zoom the picture; scroll over the clock, or pull its corner, to resize it.';
  }
  // redraw the lettering after a change of font, colour, size or contents (one at a time, newest wins)
  function rebuild() {
    const mine = ++version;
    building = building.then(async () => {
      if (mine !== version) return;
      art = await fitted();
      if (mine !== version) return;
      $('#gSize').max = art.largest; $('#gSize').value = currentSize(); showSize(currentSize());
      draw();
    }).catch((e) => toast('Could not draw the lettering: ' + e.message, true));
    return building;
  }

  // ---------- comparing ----------
  // Large and with sharp pixels: the full-colour photo left of the line, what the watch gets right of it.
  function showCompare() {
    const image = stored(opt.quality);
    if (compare.hidden || !art || !image) return;
    const { w, h, round } = dims(), layout = arrange(), box = cView.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    const make = (bg) => { const c = document.createElement('canvas'); c.width = w; c.height = h; compose(c.getContext('2d'), layout, bg); return c; };
    const full = make(null), kept = make(image);
    cView.width = Math.round(box.width * dpr); cView.height = Math.round(box.height * dpr);
    const g = cView.getContext('2d'), z = Math.max(0.1, Math.min((box.width - 16) / w, (box.height - 16) / h));
    const x = (box.width - w * z) / 2, y = (box.height - h * z) / 2, at = Math.round(split * w);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.translate(x, y); g.scale(z, z);
    g.imageSmoothingEnabled = false;
    g.save();
    g.beginPath();
    if (round) g.arc(w / 2, h / 2, Math.min(w, h) / 2, 0, 2 * Math.PI); else g.roundRect(0, 0, w, h, Math.min(w, h) * 0.12);
    g.clip();
    g.drawImage(full, 0, 0);
    if (at < w) g.drawImage(kept, at, 0, w - at, h, at, 0, w - at, h);
    g.restore();
    g.strokeStyle = '#0d99ff'; g.lineWidth = 2 / z;
    g.beginPath(); g.moveTo(at, -4 / z); g.lineTo(at, h + 4 / z); g.stroke();
    compare.dataset.shown = `${x},${y},${z}`; // where the picture sits, for dragging the line
    $('#cName').textContent = `${QUALITY[opt.quality].name} · ${kilobytes(image, kept, layout)} KB`;
    for (const b of $('#cChoices').children) b.classList.toggle('on', b.dataset.compare === opt.quality);
  }
  function moveLine(to) { split = clamp(to, 0, 1); $('#cLine').value = Math.round(split * 100); showCompare(); }
  function openCompare() {
    if (!photo || !art) return;
    compare.hidden = false;
    if (!stored(opt.quality)) later(0);
    moveLine(split);
  }

  // ---------- making the face ----------
  async function create() {
    if (!photo) { toast('Choose a picture first.', true); return false; }
    if (doc !== made && !discardOk()) return false; // something else is open in the editor, with changes
    await rebuild();
    const name = $('#gName').value.trim() || 'My photo';
    load(await HW.newFace(name, opt.code));
    const images = doc.images.slice();
    let layout = doc.layout;
    const { aod: hasScreenAod } = dims();
    images[1] = stored(opt.quality) ?? background(); // picture 2 is the background
    const numbers = new Map(); // each picture is stored once, however many elements use it
    const ref = (im) => { if (!numbers.has(im)) numbers.set(im, images.push(im) - 1); return numbers.get(im); };
    const ambient = hasScreenAod ? 0 : undefined;
    const { items } = arrange();
    const spec = (i) => {
      const at = { kind: i.kind, x: i.x - (i.bleed || 0), y: i.y - (i.bleed || 0), ambient };
      if (i.kind === 'image') return { ...at, image: ref(i.list[0]) };
      if (i.kind === 'digit') return { ...at, source: i.source, digits: i.list.map(ref) };
      // the "no value" picture is left empty: a Band 8 also draws it in its top left corner
      const { w: cw, h: ch } = i.list[0], none = ref({ fmt: HW.ARGB8888, w: cw, h: ch, raw: new Uint8Array(cw * ch * 4) });
      return { ...at, source: i.source, digits: i.list.map(ref), defaults: [none, none], align: 1, w: i.w, h: i.h };
    };
    for (const i of items.filter((v) => !v.widget)) layout = HW.addLayer(layout, i.source === 52 || i.source >= 70 ? 2 : 1, spec(i)).layout;
    const inWidget = items.filter((v) => v.widget);
    if (inWidget.length) {
      const x = Math.min(...inWidget.map((i) => i.x)), y = Math.min(...inWidget.map((i) => i.y));
      const rect = { x, y, w: Math.max(...inWidget.map((i) => i.x + i.w)) - x, h: Math.max(...inWidget.map((i) => i.y + i.h)) - y };
      const blank = ref({ fmt: HW.ARGB8888, w: rect.w, h: rect.h, raw: new Uint8Array(rect.w * rect.h * 4) });
      layout = HW.addWidget(layout, { rect, layers: inWidget.map(spec), preview: blank, tapApp: TAP[opt.widget] }).layout;
    }
    setDoc({ ...doc, images, layout });
    made = doc;
    return true;
  }

  // ---------- controls ----------
  function fontMenu() {
    $('#gFont').replaceChildren(...fonts.map((f) => h('option', { value: f }, NAMES[f] || f)));
    $('#gFont').value = opt.font;
  }
  function open() {
    for (const tile of Object.values(tiles)) tile.size.textContent = '…'; // choices made in the editor may have changed them
    root.hidden = false; $('#gBlank').checked = blankPreview; fontMenu(); if (art) draw(); else rebuild();
  }
  function close() {
    if (!compare.hidden) { compare.hidden = true; return; } // Escape leaves the comparison first
    root.hidden = true; refresh();
  }
  async function choose(file) {
    try {
      const bmp = await createImageBitmap(file);
      photo = bmp;
      photoNumber++;
      Object.assign(crop, { zoom: 1, x: 0.5, y: 0.5 });
      for (const e of root.querySelectorAll('.needsPhoto')) e.disabled = false;
      $('#gName').value = file.name.replace(/\.[^.]+$/, '').slice(0, 30);
      $('#gExport').disabled = $('#gEdit').disabled = false;
      draw();
    } catch (e) { toast('Could not read that picture. Use a JPG or PNG. ' + e.message, true); }
  }

  for (const [code, sc] of Object.entries(HW.SCREENS).sort((a, b) => (b[0] === 'HWHD07') - (a[0] === 'HWHD07'))) {
    if (!sc.xml && !sc.untested) $('#gDevice').append(h('option', { value: code }, `${sc.name} (${sc.w}×${sc.h})`));
  }
  $('#galleryOpen').onclick = $('#galleryBig').onclick = open;
  $('#gClose').onclick = close;
  $('#gChoose').onclick = () => $('#gFile').click();
  $('#gFile').onchange = (e) => { if (e.target.files[0]) choose(e.target.files[0]); e.target.value = ''; };
  $('#gZoom').oninput = (e) => zoomTo(Number(e.target.value));
  $('#gPX').oninput = (e) => slidePhoto(e.target.value / 1000, null);
  $('#gPY').oninput = (e) => slidePhoto(null, e.target.value / 1000);
  $('#gSize').oninput = (e) => resize(Number(e.target.value));
  $('#gX').oninput = (e) => slideX(Number(e.target.value));
  $('#gY').oninput = (e) => { if (art) moveBlock(arrange().box.x, Number(e.target.value)); };
  $('#gSmaller').onclick = () => art && resize(currentSize() - 0.05);
  $('#gBigger').onclick = () => art && resize(currentSize() + 0.05);
  $('#gZoomOut').onclick = () => zoomTo(crop.zoom - 0.1);
  $('#gZoomIn').onclick = () => zoomTo(crop.zoom + 0.1);
  for (const [id, key] of [['#gDevice', 'code'], ['#gFont', 'font'], ['#gWeight', 'weight'], ['#gColour', 'color'], ['#gWidget', 'widget']]) {
    $(id).onchange = (e) => { opt[key] = e.target.value; rebuild(); };
  }
  for (const [q, { name }] of Object.entries(QUALITY)) {
    const face = h('canvas', { width: 194, height: 368 }), size = h('small');
    const pick = () => { opt.quality = q; draw(); };
    const tile = h('button', { type: 'button', onclick: pick }, face, h('span', {}, name), size);
    tile.dataset.quality = q;
    $('#gTiles').append(tile);
    tiles[q] = { button: tile, canvas: face, size };
    const again = h('button', { type: 'button', onclick: pick }, name);
    again.dataset.compare = q;
    $('#cChoices').append(again);
  }
  $('#gCompare').onclick = openCompare;
  $('#cClose').onclick = () => { compare.hidden = true; };
  $('#cLine').oninput = (e) => moveLine(e.target.value / 100);
  const dragLine = (ev) => {
    if (!compare.dataset.shown || !(ev.buttons & 1)) return;
    const [x, , z] = compare.dataset.shown.split(',').map(Number);
    moveLine((ev.clientX - cView.getBoundingClientRect().left - x) / z / dims().w);
  };
  cView.addEventListener('pointerdown', (ev) => { cView.setPointerCapture(ev.pointerId); dragLine(ev); });
  cView.addEventListener('pointermove', dragLine);
  new ResizeObserver(showCompare).observe(cView);
  $('#gBlank').onchange = (e) => { blankPreview = e.target.checked; for (const tile of Object.values(tiles)) tile.size.textContent = '…'; draw(); };
  $('#gDate').onchange = (e) => { opt.date = e.target.checked; rebuild(); };
  $('#gShadow').onchange = (e) => { opt.shadow = e.target.value; rebuild(); };
  $('#gBackdrop').onchange = (e) => { opt.backdrop = e.target.value; $('#gStrength').disabled = opt.backdrop === 'none'; draw(); };
  $('#gStrength').oninput = (e) => { opt.strength = Number(e.target.value) / 100; draw(); };
  $('#gStacked').onchange = (e) => { opt.stacked = e.target.checked; rebuild(); };
  $('#gFontLoad').onclick = () => $('#gFontFile').click();
  $('#gFontFile').onchange = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try { opt.font = await addFontFile(file); fontMenu(); rebuild(); } catch (err) { toast('Could not load that font: ' + err.message, true); }
  };
  for (const b of root.querySelectorAll('[data-place]')) b.onclick = () => { opt.place = b.dataset.place; draw(); };
  $('#gExport').onclick = async () => { try { if (await create()) await exportFile(); } catch (e) { toast('Export failed: ' + e.message, true); } };
  $('#gEdit').onclick = async () => { try { if (await create()) close(); } catch (e) { toast('Could not open it: ' + e.message, true); } };
  // arrows move the clock, + and - resize it (sliders and menus keep their own keys)
  function key(e) {
    if (!art || e.ctrlKey || e.metaKey || e.altKey || e.target.matches('input, select')) return;
    const step = e.shiftKey ? 10 : 1;
    const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (by) nudge(...by);
    else if (e.key === '+' || e.key === '=') resize(currentSize() + 0.05);
    else if (e.key === '-') resize(currentSize() - 0.05);
    else return;
    e.preventDefault();
  }

  // Mouse or one finger: drag the clock, its corner or the picture. Two fingers: pinch the clock or the picture.
  const point = (ev) => { const r = view.getBoundingClientRect(); return { x: (ev.clientX - r.left - shownAt.x) / shownAt.z, y: (ev.clientY - r.top - shownAt.y) / shownAt.z }; };
  // what is at this point of the screen: the resize corner, the block or the picture
  function under(p, finger) {
    const b = arrange().box, pad = 6;
    if (Math.hypot(p.x - b.x - b.w, p.y - b.y - b.h) * shownAt.z < (finger ? 24 : 12)) return 'size';
    return p.x >= b.x - pad && p.x <= b.x + b.w + pad && p.y >= b.y - pad && p.y <= b.y + b.h + pad ? 'block' : 'photo';
  }
  const cursor = (what) => { view.style.cursor = !photo && what === 'photo' ? 'pointer' : { size: 'nwse-resize', block: 'move', photo: move ? 'grabbing' : 'grab' }[what] || 'default'; };
  let wantsPicture = false; // pressed on the empty preview
  view.addEventListener('pointerdown', (ev) => {
    if (!art || !shownAt || (ev.pointerType === 'mouse' && ev.button !== 0)) return;
    view.setPointerCapture(ev.pointerId);
    const p = point(ev);
    fingers.set(ev.pointerId, p);
    if (fingers.size === 1) {
      const what = under(p, ev.pointerType === 'touch'), b = arrange().box;
      const centre = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
      move = { what, from: p, box: b, centre, far: Math.max(1, Math.hypot(p.x - centre.x, p.y - centre.y)), size: currentSize() };
      wantsPicture = !photo && what === 'photo';
      cursor(what);
    } else {
      const [a, b] = [...fingers.values()];
      move = { what: under({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }) === 'photo' ? 'pinch' : 'pinchSize' };
      wantsPicture = false;
    }
    draw();
  });
  view.addEventListener('pointermove', (ev) => {
    if (!art || !shownAt) return;
    const before = fingers.get(ev.pointerId);
    if (!before || !move) { if (!fingers.size) cursor(under(point(ev))); return; }
    const p = point(ev);
    fingers.set(ev.pointerId, p);
    if ((move.what === 'pinch' || move.what === 'pinchSize') && fingers.size === 2) {
      const other = [...fingers].find(([id]) => id !== ev.pointerId)[1];
      const far = (a) => Math.hypot(a.x - other.x, a.y - other.y);
      if (far(before) > 1) {
        if (move.what === 'pinchSize') resize(currentSize() * (far(p) / far(before)));
        else if (photo) {
          pan((p.x - before.x) / 2, (p.y - before.y) / 2);
          zoomTo(crop.zoom * (far(p) / far(before)), (p.x + other.x) / 2, (p.y + other.y) / 2);
        }
      }
    } else if (move.what === 'photo' && photo) pan(p.x - before.x, p.y - before.y);
    else if (move.what === 'block') moveBlock(move.box.x + p.x - move.from.x, move.box.y + p.y - move.from.y);
    else if (move.what === 'size') resize(move.size * (Math.hypot(p.x - move.centre.x, p.y - move.centre.y) / move.far));
    draw();
  });
  const lift = (ev) => {
    if (!fingers.delete(ev.pointerId)) return;
    // after a pinch, the finger that is left must be lifted before it drags anything
    if (!fingers.size) move = null; else if (move) move = { what: 'rest' };
    draw();
  };
  view.addEventListener('pointerup', lift);
  view.addEventListener('pointercancel', lift);
  view.addEventListener('click', () => { if (wantsPicture) $('#gFile').click(); wantsPicture = false; });
  // mouse wheel, and pinching a touchpad (which browsers report as Ctrl + wheel)
  view.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    if (!shownAt || !art) return;
    const p = point(ev), most = ev.ctrlKey ? 25 : 60;
    const factor = Math.exp(-clamp(ev.deltaY * (ev.deltaMode === 1 ? 30 : 1), -most, most) / (ev.ctrlKey ? 100 : 500));
    if (under(p) === 'photo') zoomTo(crop.zoom * factor, p.x, p.y);
    else resize(currentSize() * factor);
  }, { passive: false });
  new ResizeObserver(draw).observe(view);

  return { open, close, choose, create, key, opt, crop, arrange, size: currentSize, largest: () => art.largest, ready: () => building, isOpen: () => !root.hidden };
})();
