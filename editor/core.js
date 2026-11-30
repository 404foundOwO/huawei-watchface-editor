// File-format code: .hwt zip, watchface binary, layout (protobuf). No DOM here, so node can test it.
// The binary format is the same as in ../hwbin.py.
(function () {
  'use strict';
  const VERSION = 2, MARKER = 0x23456789;
  const RGB565 = 0xF565, ARGB8888 = 0x8888;
  const SCREEN_W = 194, SCREEN_H = 368;
  const MAX_BYTES = 30e6;
  const enc = new TextEncoder(), dec = new TextDecoder();

  const concat = (parts) => {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  };
  const sameBytes = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
  const view = (u8) => new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const check = (ok, msg) => { if (!ok) throw new Error(msg); };

  // ---------- zip ----------
  async function pipe(u8, stream) {
    const reader = new Blob([u8]).stream().pipeThrough(stream).getReader();
    const chunks = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      check(total <= MAX_BYTES, 'file inside the zip is too big');
      chunks.push(value);
    }
    return concat(chunks);
  }

  const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1;
    return n >>> 0;
  });
  const crc32 = (u8) => {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  };

  async function readZip(u8) {
    const v = view(u8);
    let end = u8.length - 22;
    while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
    check(end >= 0, 'not a zip file');
    const count = v.getUint16(end + 10, true);
    let p = v.getUint32(end + 16, true);
    const entries = [];
    for (let i = 0; i < count; i++) {
      check(v.getUint32(p, true) === 0x02014b50, 'damaged zip directory');
      const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true);
      const nameLen = v.getUint16(p + 28, true), extra = v.getUint16(p + 30, true);
      const comment = v.getUint16(p + 32, true), local = v.getUint32(p + 42, true);
      const name = dec.decode(u8.subarray(p + 46, p + 46 + nameLen));
      const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
      const packed = u8.subarray(start, start + csize);
      check(method === 0 || method === 8, 'unsupported zip compression');
      const data = method === 8 ? await pipe(packed, new DecompressionStream('deflate-raw')) : packed.slice();
      entries.push({ name, data });
      p += 46 + nameLen + extra + comment;
    }
    return entries;
  }

  async function writeZip(entries) {
    const files = [], dir = [];
    let offset = 0;
    for (const { name, data } of entries) {
      const n = enc.encode(name);
      const method = data.length ? 8 : 0;
      const packed = method ? await pipe(data, new CompressionStream('deflate-raw')) : data;
      const crc = crc32(data);
      const lh = new Uint8Array(30), l = view(lh);
      l.setUint32(0, 0x04034b50, true); l.setUint16(4, 20, true); l.setUint16(8, method, true);
      l.setUint16(12, 0x21, true); l.setUint32(14, crc, true); l.setUint32(18, packed.length, true);
      l.setUint32(22, data.length, true); l.setUint16(26, n.length, true);
      const ch = new Uint8Array(46), c = view(ch);
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true);
      c.setUint16(10, method, true); c.setUint16(14, 0x21, true); c.setUint32(16, crc, true);
      c.setUint32(20, packed.length, true); c.setUint32(24, data.length, true);
      c.setUint16(28, n.length, true); c.setUint32(42, offset, true);
      files.push(lh, n, packed);
      dir.push(ch, n);
      offset += 30 + n.length + packed.length;
    }
    const d = concat(dir);
    const eh = new Uint8Array(22), e = view(eh);
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, entries.length, true); e.setUint16(10, entries.length, true);
    e.setUint32(12, d.length, true); e.setUint32(16, offset, true);
    return concat([...files, d, eh]);
  }

  // ---------- watchface binary ----------
  function unrle(u8, expected) {
    const v = view(u8), words = u8.length >>> 2;
    const out = new Uint8Array(expected), o = view(out);
    let n = 0;
    const put = (w) => { check(n * 4 < expected, 'picture data too long'); o.setUint32(n++ * 4, w, true); };
    for (let i = 0; i < words;) {
      const w = v.getUint32(i * 4, true);
      if (w === MARKER) {
        const value = v.getUint32(i * 4 + 4, true), count = v.getUint32(i * 4 + 8, true);
        for (let k = 0; k < count; k++) put(value);
        i += 3;
      } else { put(w); i++; }
    }
    check(n * 4 === expected, 'picture data too short');
    return out;
  }

  function rle(raw) {
    const v = view(raw), words = raw.length >>> 2, out = [];
    for (let i = 0; i < words;) {
      const w = v.getUint32(i * 4, true);
      let j = i;
      while (j < words && v.getUint32(j * 4, true) === w) j++;
      const n = j - i;
      if (n >= 4 || w === MARKER) out.push(MARKER, w, n);
      else for (let k = 0; k < n; k++) out.push(w);
      i = j;
    }
    const bytes = new Uint8Array(out.length * 4), o = view(bytes);
    out.forEach((w, i) => o.setUint32(i * 4, w, true));
    return bytes;
  }

  const bytesPerPixel = (fmt) => (fmt === ARGB8888 ? 4 : 2);
  const paddedSize = (fmt, w, h) => Math.ceil((w * h * bytesPerPixel(fmt)) / 4) * 4;

  function parseBin(u8) {
    const v = view(u8);
    check(u8.length > 16 && v.getUint16(0, true) === VERSION, 'this watchface binary has an unknown format');
    const tableLen = v.getUint32(4, true), dataLen = v.getUint32(8, true);
    const layoutEnd = u8.length - tableLen - dataLen;
    check(layoutEnd >= 16 && tableLen % 8 === 0 && layoutEnd - 16 === v.getUint16(2, true), 'damaged watchface header');
    const layout = u8.slice(16, layoutEnd);
    const data = u8.subarray(u8.length - dataLen);
    const images = [];
    for (let i = 0; i < tableLen / 8; i++) {
      const off = v.getUint32(layoutEnd + i * 8, true), size = v.getUint32(layoutEnd + i * 8 + 4, true);
      const blob = data.subarray(off, off + size), b = view(blob);
      check(blob.length === size && b.getUint16(0, true) === 0x2345, 'damaged picture ' + (i + 1));
      const fmt = b.getUint16(2, true), w = b.getUint16(4, true), h = b.getUint16(6, true);
      check((fmt === RGB565 || fmt === ARGB8888) && w <= 1024 && h <= 1024, 'unknown picture type ' + (i + 1));
      images.push({ fmt, w, h, raw: unrle(blob.subarray(8), paddedSize(fmt, w, h)) });
    }
    return { layout, preamble: data.slice(0, 8), images };
  }

  function buildBin({ layout, preamble, images }) {
    const blobs = [preamble];
    const table = new Uint8Array(images.length * 8), t = view(table);
    let off = preamble.length;
    images.forEach((im, i) => {
      const head = new Uint8Array(8), h = view(head);
      h.setUint16(0, 0x2345, true); h.setUint16(2, im.fmt, true); h.setUint16(4, im.w, true); h.setUint16(6, im.h, true);
      const body = rle(im.raw);
      t.setUint32(i * 8, off, true); t.setUint32(i * 8 + 4, 8 + body.length, true);
      blobs.push(head, body);
      off += 8 + body.length;
    });
    const data = concat(blobs);
    const head = new Uint8Array(16), h = view(head);
    check(layout.length <= 0xFFFF, 'the layout is too big');
    h.setUint16(0, VERSION, true); h.setUint16(2, layout.length, true); h.setUint32(4, table.length, true); h.setUint32(8, data.length, true);
    return concat([head, layout, table, data]);
  }

  // ---------- pixels ----------
  function toRGBA(im) {
    const n = im.w * im.h, out = new Uint8ClampedArray(n * 4);
    for (let i = 0; i < n; i++) {
      if (im.fmt === ARGB8888) {
        out[i * 4] = im.raw[i * 4 + 2]; out[i * 4 + 1] = im.raw[i * 4 + 1];
        out[i * 4 + 2] = im.raw[i * 4]; out[i * 4 + 3] = im.raw[i * 4 + 3];
      } else {
        const p = im.raw[i * 2] | (im.raw[i * 2 + 1] << 8);
        const r = p >> 11, g = (p >> 5) & 63, b = p & 31;
        out[i * 4] = (r << 3) | (r >> 2); out[i * 4 + 1] = (g << 2) | (g >> 4);
        out[i * 4 + 2] = (b << 3) | (b >> 2); out[i * 4 + 3] = 255;
      }
    }
    return out;
  }

  function fromRGBA(fmt, w, h, rgba, dither) {
    const raw = new Uint8Array(paddedSize(fmt, w, h));
    if (fmt === ARGB8888) {
      for (let i = 0; i < w * h; i++) {
        const a = rgba[i * 4 + 3];
        if (!a) continue;
        raw[i * 4] = rgba[i * 4 + 2]; raw[i * 4 + 1] = rgba[i * 4 + 1]; raw[i * 4 + 2] = rgba[i * 4]; raw[i * 4 + 3] = a;
      }
    } else {
      const px = Float32Array.from(rgba);
      const levels = [31, 63, 31];
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = y * w + x, q = [0, 0, 0];
          for (let c = 0; c < 3; c++) {
            const old = Math.min(255, Math.max(0, px[i * 4 + c]));
            q[c] = Math.round((old * levels[c]) / 255);
            if (!dither) continue;
            const err = old - (q[c] * 255) / levels[c];
            const spread = (dx, dy, f) => {
              if (x + dx >= 0 && x + dx < w && y + dy < h) px[((y + dy) * w + x + dx) * 4 + c] += err * f;
            };
            spread(1, 0, 7 / 16); spread(-1, 1, 3 / 16); spread(0, 1, 5 / 16); spread(1, 1, 1 / 16);
          }
          const p = (q[0] << 11) | (q[1] << 5) | q[2];
          raw[i * 2] = p & 255; raw[i * 2 + 1] = p >> 8;
        }
      }
    }
    return { fmt, w, h, raw };
  }

  // ---------- layout (protobuf) ----------
  function readVarint(u8, i) {
    let v = 0, mul = 1, c;
    do {
      check(i < u8.length && mul < 2 ** 70, 'damaged layout');
      c = u8[i++]; v += (c & 127) * mul; mul *= 128;
    } while (c & 128);
    return [v, i];
  }
  function writeVarint(v) {
    const out = [];
    do { let c = v % 128; v = Math.floor(v / 128); out.push(v ? c | 128 : c); } while (v);
    return Uint8Array.from(out);
  }
  function fields(u8) {
    const out = [];
    for (let i = 0; i < u8.length;) {
      const start = i;
      let key, val, data, len;
      [key, i] = readVarint(u8, i);
      const f = Math.floor(key / 8), w = key % 8;
      if (w === 0) [val, i] = readVarint(u8, i);
      else {
        check(w === 2, 'unknown layout field type');
        [len, i] = readVarint(u8, i);
        check(i + len <= u8.length, 'damaged layout');
        data = u8.subarray(i, i + len); i += len;
      }
      out.push({ f, w, val, data, raw: u8.subarray(start, i) });
    }
    return out;
  }
  const all = (u8, f) => fields(u8).filter((x) => x.f === f);
  const sub = (u8, f, n = 0) => all(u8, f)[n]?.data;
  const num = (u8, f) => all(u8, f)[0]?.val ?? 0;
  const str = (u8, f) => { const d = sub(u8, f); return d ? dec.decode(d) : ''; };

  // path = [[field, occurrence], ... , leafField]; returns a new buffer with that number replaced.
  function patch(u8, path, value) {
    const list = fields(u8);
    const [step, ...rest] = path;
    const isLeaf = rest.length === 0;
    const [f, nth] = isLeaf ? [step, 0] : step;
    let seen = 0, done = false;
    const parts = list.map((x) => {
      if (x.f !== f || seen++ !== nth) return x.raw;
      done = true;
      if (isLeaf) return concat([writeVarint(f * 8), writeVarint(value)]);
      const inner = patch(x.data, rest, value);
      return concat([writeVarint(f * 8 + 2), writeVarint(inner.length), inner]);
    });
    if (!done) {
      check(isLeaf, 'layout path not found');
      parts.push(concat([writeVarint(f * 8), writeVarint(value)]));
    }
    return concat(parts);
  }

  // ---------- elements ----------
  // Names follow Huawei's template_watch2.proto; value codes follow its band specification.
  const VALUES = {
    0: 'Steps', 1: 'Calories', 2: 'Heart rate', 9: 'Battery', 12: 'Hour', 13: 'Minute', 17: 'Date', 26: 'Stress',
    50: 'AM/PM', 51: 'Month', 52: 'Weekday', 59: 'Hour tens', 60: 'Hour ones', 61: 'Minute tens', 62: 'Minute ones',
    63: 'Second tens', 64: 'Second ones', 70: 'Date tens', 71: 'Date ones',
    153: 'Minute progress', 157: 'Heart rate progress', 161: 'Steps progress', 163: 'Battery progress',
    231: 'Weekday name', 232: 'Month name', 233: 'AM/PM',
  };
  const valueName = (v) => VALUES[v] || 'value ' + v;
  // layer content: field number -> draw type, and the field holding "show on normal screen / AOD"
  const DRAW = { text: 0, image: 1, digit: 2, number: 3, bar: 6 };
  const BODY = { text: 3, image: 4, digit: 5, number: 6, bar: 9 };
  const AMBIENT_FIELD = { 3: 7, 4: 5, 5: 6, 6: 13, 7: 4, 8: 9, 9: 6, 10: 12, 11: 9, 12: 13, 13: 13 };
  const TAP_APP = { 0: 10, 2: 11, 9: 17 }; // app opened when a widget is tapped, as seen in real faces
  const imageIndex = (name) => parseInt(name, 10) - 1; // layout name "001" = first picture
  const imageName = (index) => String(index + 1).padStart(3, '0');

  function readElements(layout, images) {
    const els = [];
    const rectPaths = (base, size) => ({ x: [...base, 1], y: [...base, 2], ...(size ? { w: [...base, 3], h: [...base, 4] } : {}) });
    const readRect = (buf, size) => ({ x: num(buf, 1), y: num(buf, 2), ...(size ? { w: num(buf, 3), h: num(buf, 4) } : {}) });
    const sizeOf = (index) => ({ w: images[index]?.w ?? 1, h: images[index]?.h ?? 1 });

    function readLayer(layer, path, id, parent) {
      const content = fields(layer).find((x) => x.w === 2 && x.f >= 3);
      if (!content) return;
      const f = content.f, body = content.data, base = [...path, [f, 0]];
      const common = { id, parent, path, bodyPath: base, ambient: num(body, AMBIENT_FIELD[f]), ambientPath: [...base, AMBIENT_FIELD[f]] };
      const names = () => all(body, 1).map((x) => imageIndex(dec.decode(x.data)));
      const source = (field) => ({ source: num(body, field), sourcePath: [...base, field] });
      const at = (field) => ({ ...readRect(sub(body, field)), paths: rectPaths([...base, [field, 0]]) });
      let el = null;
      if (f === BODY.text && sub(body, 1)) {
        const color = sub(body, 2);
        el = {
          kind: 'text', ...source(5), font: num(body, 3), fontPath: [...base, 3], align: num(body, 4), alignPath: [...base, 4],
          ...readRect(sub(body, 1), true), paths: rectPaths([...base, [1, 0]], true),
          color: color ? [1, 2, 3, 4].map((c) => num(color, c)) : null, colorPaths: [1, 2, 3, 4].map((c) => [...base, [2, 0], c]),
        };
        el.name = valueName(el.source) + ' text';
      } else if (f === BODY.image && sub(body, 2)) {
        const image = imageIndex(str(body, 1));
        el = { kind: 'image', image, ...at(2), ...sizeOf(image) };
        el.name = el.w === SCREEN_W && el.h === SCREEN_H ? 'Background' : 'Picture ' + str(body, 1);
      } else if (f === BODY.digit && sub(body, 2)) {
        const digits = names();
        el = { kind: 'digit', digits, image: digits[0], ...source(3), ...at(2), ...sizeOf(digits[0]) };
        el.name = valueName(el.source);
      } else if (f === BODY.number && sub(body, 3)) {
        const digits = names();
        el = { kind: 'number', digits, image: digits[0], ...source(5), align: num(body, 4), alignPath: [...base, 4], ...at(3), ...sizeOf(digits[0]) };
        el.places = { 0: 5, 1: 4, 2: 3, 9: 3 }[el.source] ?? 2;
        el.w *= el.places;
        el.name = valueName(el.source) + ' number';
      } else if (f === BODY.bar && sub(body, 2)) {
        const image = imageIndex(str(body, 1));
        el = { kind: 'bar', image, ...source(3), ...readRect(sub(body, 2), true), paths: rectPaths([...base, [2, 0]]) };
        el.name = valueName(el.source) + ' bar';
      } else {
        el = { kind: 'other', name: 'Other element (kept as it is)', x: 0, y: 0, w: 0, h: 0, paths: null };
      }
      els.push({ ...el, ...common });
    }

    all(layout, 1).forEach((group, gi) => {
      const g = group.data;
      all(g, 5).forEach((e, li) => readLayer(e.data, [[1, gi], [5, li]], `g${gi}.l${li}`, undefined));
      all(g, 8).forEach((c, ci) => {
        const box = sub(c.data, 5);
        if (!box) return;
        const id = `g${gi}.c${ci}`, path = [[1, gi], [8, ci]];
        const widget = { id, kind: 'widget', name: 'Widget ' + (ci + 1), path, ambient: 0, ...readRect(box, true), paths: rectPaths([...path, [5, 0]], true) };
        els.push(widget);
        all(c.data, 6).forEach((e, li) => readLayer(e.data, [...path, [6, li]], `${id}.l${li}`, id));
        // name it after what it shows (a progress bar counts as the value it measures)
        const barOf = { 157: 2, 161: 0, 163: 9 };
        const kids = els.filter((el) => el.parent === id);
        const main = kids.find((el) => (el.kind === 'text' || el.kind === 'number') && VALUES[el.source]) || kids.find((el) => el.source in barOf);
        if (main) widget.name = valueName(barOf[main.source] ?? main.source) + ' widget';
      });
    });
    return els;
  }

  // ---------- creating and removing elements ----------
  const int = (f, v) => concat([writeVarint(f * 8), writeVarint(v)]);
  const blob = (f, d) => concat([writeVarint(f * 8 + 2), writeVarint(d.length), d]);
  const message = (...parts) => concat(parts.flat().filter(Boolean));
  const point = (p) => message(int(1, p.x), int(2, p.y));
  const rectangle = (r) => message(int(1, r.x), int(2, r.y), int(3, r.w), int(4, r.h));
  const imageRef = (f, index) => blob(f, enc.encode(imageName(index)));

  // spec: {kind, x, y, ambient, ...}; picture fields are picture indexes (0 = first picture).
  function makeLayer(index, s) {
    // the field is optional: faces may leave it out for the normal screen
    const ambient = (f) => s.ambient !== undefined && int(f, s.ambient);
    const body = {
      text: () => message(blob(1, rectangle(s)), blob(2, message(s.color.map((c, i) => int(i + 1, c)))), int(3, s.font), int(4, s.align), int(5, s.source), ambient(7)),
      image: () => message(imageRef(1, s.image), blob(2, point(s)), ambient(5)),
      digit: () => message(s.digits.map((i) => imageRef(1, i)), blob(2, point(s)), int(3, s.source), ambient(6)),
      number: () => message(s.digits.map((i) => imageRef(1, i)), s.defaults.map((i) => imageRef(2, i)), blob(3, point(s)), int(4, s.align), int(5, s.source), blob(6, new Uint8Array()), ambient(13)),
      bar: () => message(imageRef(1, s.image), blob(2, rectangle(s)), int(3, s.source), ambient(6)),
    }[s.kind]();
    return message(int(1, index), int(2, DRAW[s.kind]), blob(BODY[s.kind], body));
  }

  function makeContainer(index, { rect, layers, preview, tapApp }) {
    return message(int(1, index), int(2, 0), blob(5, rectangle(rect)), layers.map((s, i) => blob(6, makeLayer(i, s))),
      preview !== undefined && imageRef(7, preview), tapApp !== undefined && int(8, tapApp));
  }

  // Append to the element group with this label (0 background, 1 time, 2 date, 3 widget), creating it if needed.
  function addToGroup(layout, label, field, build) {
    const top = fields(layout);
    const groups = top.filter((x) => x.f === 1);
    let gi = groups.findIndex((x) => num(x.data, 1) === label);
    const parts = top.map((x) => x.raw);
    let data, count;
    if (gi < 0) {
      data = label === 3 ? message(int(1, label), int(2, 0), blob(4, new Uint8Array())) : message(int(1, label), int(2, 0), int(3, 0), blob(4, new Uint8Array()));
      count = 0;
      gi = label === 0 ? 0 : groups.length;
      const where = label === 0 || !groups.length ? 0 : top.indexOf(groups[groups.length - 1]) + 1;
      parts.splice(where, 0, blob(1, concat([data, blob(field, build(0))])));
    } else {
      data = groups[gi].data;
      count = all(data, field).length;
      parts[top.indexOf(groups[gi])] = blob(1, concat([data, blob(field, build(count))]));
    }
    return { layout: concat(parts), id: `g${gi}.${field === 8 ? 'c' : 'l'}${count}` };
  }
  const addLayer = (layout, label, spec) => addToGroup(layout, label, 5, (i) => makeLayer(i, spec));
  const addWidget = (layout, widget) => addToGroup(layout, 3, 8, (i) => makeContainer(i, widget));

  // Remove one element; empty widgets and groups go with it, and the remaining ones are renumbered.
  function removeAt(buf, path) {
    const [[f, nth], ...rest] = path;
    const list = fields(buf);
    const target = list.filter((x) => x.f === f)[nth];
    check(target, 'element not found');
    let replacement = null;
    if (rest.length) {
      const inner = removeAt(target.data, rest);
      const empty = (f === 8 && !all(inner, 6).length) || (f === 1 && !all(inner, 5).length && !all(inner, 8).length);
      if (!empty) replacement = blob(f, inner);
    }
    let seen = 0;
    return concat(list.map((x) => {
      if (x === target) {
        if (replacement) seen++;
        return replacement ?? new Uint8Array();
      }
      if (x.f !== f) return x.raw;
      const index = seen++;
      return !replacement && f !== 1 ? blob(f, patch(x.data, [1], index)) : x.raw;
    }));
  }

  // Point a digit or number element at a different list of pictures.
  function setPictures(buf, path, indexes) {
    const list = fields(buf);
    if (!path.length) return concat([...indexes.map((i) => imageRef(1, i)), ...list.filter((x) => x.f !== 1).map((x) => x.raw)]);
    const [[f, nth], ...rest] = path;
    const target = list.filter((x) => x.f === f)[nth];
    check(target, 'element not found');
    return concat(list.map((x) => (x === target ? blob(f, setPictures(x.data, rest, indexes)) : x.raw)));
  }

  // Every picture the layout mentions: a text field of exactly three digits is a picture name.
  function references(layout) {
    const found = new Set();
    (function scan(u8) {
      let list;
      try { list = fields(u8); } catch { return; }
      for (const x of list) {
        if (x.w !== 2) continue;
        if (x.data.length === 3 && x.data.every((c) => c >= 48 && c <= 57)) found.add(imageIndex(dec.decode(x.data)));
        else scan(x.data);
      }
    })(layout);
    return found;
  }
  const blankImage = () => ({ fmt: ARGB8888, w: 1, h: 1, raw: new Uint8Array(4) });
  // Pictures nothing uses any more become 1x1, so numbering stays and the file stays small.
  function compact(images, layout, original) {
    const used = references(layout), before = references(original.layout);
    return images.map((im, i) => {
      const keep = i === 0 || used.has(i) || (i < original.images.length && !before.has(i));
      return keep || (im.w === 1 && im.h === 1) ? im : blankImage();
    });
  }

  // ---------- whole .hwt ----------
  async function sha256(u8) {
    const h = new Uint8Array(await crypto.subtle.digest('SHA-256', u8));
    return Array.from(h, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  }
  const xmlEscape = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const xmlUnescape = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

  async function openHwt(u8) {
    const entries = await readZip(u8);
    const get = (name) => entries.find((e) => e.name === name)?.data;
    let bin = get('com.huawei.watchface');
    const xml = get('description.xml');
    check(bin && xml, 'this zip is not a Huawei watchface (.hwt)');
    let inner = null;
    if (bin[0] === 0x50 && bin[1] === 0x4B) {
      inner = await readZip(bin);
      bin = inner.find((e) => e.name === 'watchface.bin')?.data;
      check(bin, 'watchface.bin is missing');
    }
    const text = dec.decode(xml);
    check(/<screen>\s*HWHD07\s*<\/screen>/.test(text), 'this face is not for a 194×368 band screen (HWHD07)');
    const title = xmlUnescape(/<title>([\s\S]*?)<\/title>/.exec(text)?.[1] ?? '');
    return { entries, inner, title, originalBin: bin, ...parseBin(bin) };
  }

  // face = result of openHwt (possibly edited); previews = {name: bytes} to replace.
  async function saveHwt(face, title, previews = {}) {
    const files = new Map(face.entries.map((e) => [e.name, e.data]));
    const changed = new Map();
    const bin = buildBin(face);
    if (!sameBytes(bin, face.originalBin)) {
      if (face.inner) {
        changed.set('com.huawei.watchface', await writeZip(face.inner.map((e) => (e.name === 'watchface.bin' ? { name: e.name, data: bin } : e))));
      } else changed.set('com.huawei.watchface', bin);
    }
    if (title !== face.title) {
      const xml = dec.decode(files.get('description.xml'))
        .replace(/<(title|title-cn)>[\s\S]*?<\/\1>/g, (_, tag) => `<${tag}>${xmlEscape(title)}</${tag}>`);
      changed.set('description.xml', enc.encode(xml));
    }
    if (readElements(face.layout, face.images).some((e) => e.ambient > 0)) {
      // Theme Studio marks faces with an always-on screen as version 2.2 or later
      const xml = dec.decode(changed.get('description.xml') ?? files.get('description.xml'));
      const raised = xml.replace(/<version>\s*(\d+)\.(\d+)\.(\d+)\s*<\/version>/, (all_, a, b, c) => (+a < 2 || (+a === 2 && +b < 2) ? `<version>2.2.${c}</version>` : all_));
      if (raised !== xml) changed.set('description.xml', enc.encode(raised));
    }
    for (const [name, data] of Object.entries(previews)) changed.set(name, data);
    if (files.has('hashCode')) {
      let hashes = dec.decode(files.get('hashCode'));
      for (const [name, data] of changed) if (files.has(name)) hashes = hashes.replace(await sha256(files.get(name)), await sha256(data));
      changed.set('hashCode', enc.encode(hashes));
    }
    const added = [...changed.keys()].filter((name) => !files.has(name));
    return writeZip([...face.entries.map((e) => ({ name: e.name, data: changed.get(e.name) ?? e.data })), ...added.map((name) => ({ name, data: changed.get(name) }))]);
  }

  // A black face with nothing on it, as a starting point without any template.
  async function newFace(title = 'My face') {
    const black = (w, h) => ({ fmt: RGB565, w, h, raw: new Uint8Array(paddedSize(RGB565, w, h)) });
    const base = message(blob(2, enc.encode(title)), blob(3, enc.encode(title)));
    const { layout } = addLayer(base, 0, { kind: 'image', image: 1, x: 0, y: 0 });
    const bin = buildBin({ layout, preamble: Uint8Array.of(85, 85, 85, 85, 1, 0, 0, 1), images: [black(126, 238), black(SCREEN_W, SCREEN_H)] });
    const t = xmlEscape(title);
    const xml = enc.encode(`<?xml version="1.0" encoding="UTF-8"?>\n<HwTheme>\n  <title>${t}</title>\n  <title-cn>${t}</title-cn>\n  <author>me</author>\n  <designer>me</designer>\n  <screen>HWHD07</screen>\n  <version>2.1.1</version>\n  <font>Default</font>\n</HwTheme>\n`);
    const hashes = enc.encode(`${await sha256(xml)},${await sha256(bin)}`);
    return openHwt(await writeZip([{ name: 'description.xml', data: xml }, { name: 'com.huawei.watchface', data: bin }, { name: 'hashCode', data: hashes }]));
  }

  const HW = {
    RGB565, ARGB8888, SCREEN_W, SCREEN_H,
    VALUES, readZip, writeZip, parseBin, buildBin, toRGBA, fromRGBA, patch, fields, readElements, openHwt, saveHwt, sha256,
    newFace, makeLayer, makeContainer, addLayer, addWidget, removeAt, setPictures, references, compact, blankImage,
  };
  if (typeof module !== 'undefined') module.exports = HW;
  else window.HW = HW;
})();
