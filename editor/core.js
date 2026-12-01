// File-format code: .hwt zip, watchface binary, layout (protobuf). No DOM here, so node can test it.
// The binary format is the same as in ../hwbin.py.
(function () {
  'use strict';
  const VERSION = 2, MARKER = 0x23456789;
  const RGB565 = 0xF565, ARGB8888 = 0x8888;

  // Screens, by the code in description.xml. Sizes and version numbers follow Huawei's distribution table
  // and Theme Studio; "xml" faces also carry their layout as XML; "untested" ones have no example here.
  const SCREENS = {
    HWHD01: { w: 390, h: 390, round: true, name: 'Watch GT 2 (42 mm)', version: '3.5.1', thumb: [250, 250], cover: [960, 960], icon: [390, 390], fonts: 'gt390', font: 54 },
    HWHD02: { w: 454, h: 454, round: true, name: 'Watch GT 2 (46 mm), GT 2 Pro', version: '2.5.1', thumb: [250, 250], cover: [960, 960], icon: [390, 390], fonts: 'gt454', font: 149 },
    HWHD06: { w: 280, h: 456, name: 'Watch Fit, Watch D', version: '2.1.1', thumb: [157, 255], cover: [589, 960], icon: [239, 390], fonts: 'fit', font: 149, aod: { limit: 10, minor: 7 } },
    HWHD07: { w: 194, h: 368, name: 'Band 6–10, Watch Fit mini', version: '2.1.1', thumb: [126, 238], rgb565: true, cover: [506, 960], icon: [206, 390], fonts: 'band', font: 149, aod: { limit: 20, minor: 2 } },
    HWHD11: { w: 336, h: 480, name: 'Watch Fit 2', version: '2.1.1', thumb: [188, 269], cover: [672, 960], icon: [273, 390], fonts: 'fit2', font: 129, aod: { limit: 20 } },
    HWHD09: { w: 466, h: 466, round: true, name: 'Watch GT 3/4, Watch 3/4', version: '2.1.1', thumb: [250, 250], cover: [960, 960], icon: [390, 390], fonts: 'gt3', font: 149, xml: true, aod: { limit: 20 } },
    HWHD10: { w: 320, h: 360, name: 'Kids watch', xml: true },
    HWHD12: { w: 240, h: 240, name: 'Kids watch (small)', xml: true },
    HWHD13: { w: 408, h: 480, name: 'Watch Fit 3–5', untested: true, aod: { limit: 20 } },
    HWHD14: { w: 286, h: 482, name: 'Band 11', untested: true, aod: { limit: 20 } },
  };
  // Text fonts built into the devices: code -> [pixel size, family]
  const FONTS = {};
  const fontList = (family, pairs) => pairs.forEach(([code, size]) => { FONTS[code] = [size, family]; });
  const run = (first, sizes) => sizes.map((size, i) => [first + i, size]);
  fontList('HYQiHei', [...run(33, [18, 20, 22, 24, 26, 32, 36, 42]), ...run(127, [20, 23, 26, 28, 30, 38, 48])]);
  fontList('Roboto Condensed', [...run(41, [18, 20, 22, 24, 26, 32, 36, 42]), ...run(134, [20, 23, 26, 28, 30, 38, 48])]);
  fontList('Roboto', [[50, 22], [49, 24], [51, 26], [52, 22], ...run(53, [22, 24, 26, 22]), ...run(146, [20, 22, 23, 26]), [169, 30], [150, 34], [151, 60], [152, 82], [143, 32], [144, 22], [145, 38]]);
  fontList('Expansiva', [[141, 28], [142, 16]]);
  fontList('Orbitron', [...run(153, [13, 15, 18, 22]), [168, 34]]);
  fontList('Days One', [...run(157, [30, 34, 68])]);
  fontList('Oswald', [...run(160, [20, 26, 30])]);
  fontList('Russo One', [[163, 22], [164, 30]]);
  fontList('Janus', [...run(165, [18, 24, 34])]);
  fontList('HW Italic', [[57, 22]]);
  fontList('Roboto', [[172, 36], [173, 38]]);
  fontList('Roboto Condensed', [[174, 36]]);
  const FONT_SETS = {
    band: [127, 132, 134, 135, 146, 148, 149, 163, 164, 169],
    gt390: run(33, Array(25).fill(0)).map(([c]) => c),
    gt454: [134, 135, 136, 137, 138, 139, 140, 146, 147, 148, 149, 169, 150, 151, 152, 142, 143, 144, 145, 153, 154, 155, 156, 157, 158, 159, 160, 161, 162, 163, 164, 165, 166, 167, 168],
    fit: [127, 129, 131, 133, 134, 135, 136, 138, 140, 142, 145, 146, 148, 149, 169, 151],
    fit2: [127, 129, 131, 139, 142, 145],
    gt3: [146, 149, 172, 173, 134, 136, 174, 139],
  };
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

  // The middle value of each pixel's 3x3 neighbourhood, per channel: removes speckle and texture, keeps edges.
  function despeckle(rgba, w, h) {
    const out = Uint8ClampedArray.from(rgba), v = new Uint8Array(9);
    const order = (i, j) => { if (v[i] > v[j]) { const t = v[i]; v[i] = v[j]; v[j] = t; } };
    for (let y = 0; y < h; y++) {
      const rows = [Math.max(0, y - 1), y, Math.min(h - 1, y + 1)];
      for (let x = 0; x < w; x++) {
        const columns = [Math.max(0, x - 1), x, Math.min(w - 1, x + 1)];
        for (let c = 0; c < 3; c++) {
          for (let k = 0; k < 9; k++) v[k] = rgba[(rows[(k / 3) | 0] * w + columns[k % 3]) * 4 + c];
          // the smallest exchange network that leaves the median of nine in the middle
          order(1, 2); order(4, 5); order(7, 8); order(0, 1); order(3, 4); order(6, 7); order(1, 2); order(4, 5); order(7, 8);
          order(0, 3); order(5, 8); order(4, 7); order(3, 6); order(1, 4); order(2, 5); order(4, 7); order(4, 2); order(6, 4); order(4, 2);
          out[(y * w + x) * 4 + c] = v[4];
        }
      }
    }
    return out;
  }

  // Redraw a picture with only "count" colours, chosen to suit it (k-means), after removing speckle.
  // Large areas of exactly one colour pack very well. The same input always gives the same result.
  function fewColours(rgba, w, h, count, passes = 1) {
    let px = rgba;
    for (let i = 0; i < passes; i++) px = despeckle(px, w, h);
    const n = w * h, light = (i) => px[i * 4] * 3 + px[i * 4 + 1] * 6 + px[i * 4 + 2];
    const sorted = Int32Array.from({ length: n }, (_, i) => i).sort((a, b) => light(a) - light(b) || a - b);
    const centres = Array.from({ length: count }, (_, k) => { const i = sorted[Math.floor(((k + 0.5) * n) / count)]; return [px[i * 4], px[i * 4 + 1], px[i * 4 + 2]]; });
    const nearest = (i) => {
      let best = 0, least = Infinity;
      for (let k = 0; k < count; k++) {
        const c = centres[k], r = px[i * 4] - c[0], g = px[i * 4 + 1] - c[1], b = px[i * 4 + 2] - c[2];
        const far = 3 * r * r + 4 * g * g + 2 * b * b;
        if (far < least) { least = far; best = k; }
      }
      return best;
    };
    for (let round = 0; round < 10; round++) {
      const sum = centres.map(() => [0, 0, 0, 0]);
      for (let i = 0; i < n; i++) { const s = sum[nearest(i)]; s[0] += px[i * 4]; s[1] += px[i * 4 + 1]; s[2] += px[i * 4 + 2]; s[3]++; }
      centres.forEach((c, k) => { if (sum[k][3]) for (let j = 0; j < 3; j++) c[j] = Math.round(sum[k][j] / sum[k][3]); });
    }
    const out = Uint8ClampedArray.from(px);
    for (let i = 0; i < n; i++) { const c = centres[nearest(i)]; out[i * 4] = c[0]; out[i * 4 + 1] = c[1]; out[i * 4 + 2] = c[2]; }
    return out;
  }

  // bytes a picture takes in the binary: its table entry, header and packed pixels
  const packedSize = (im) => 16 + rle(im.raw).length;

  // ---------- pixels ----------
  // Make a picture pack smaller: along each row, stretches of nearly the same colour become exactly one colour.
  // The file only compresses repeats of whole 32-bit words, so stretches are counted in words ("unit" pixels
  // each: 2 for the 16-bit format, 1 for 32-bit) and kept only from four words up. tolerance is how far apart,
  // in steps of 0 to 255, the colours in a stretch may be (half as much again for red and blue).
  function flatten(rgba, w, h, tolerance, unit) {
    const out = Uint8ClampedArray.from(rgba);
    if (!(tolerance > 0)) return out;
    const limit = [tolerance * 1.5, tolerance, tolerance * 1.5], low = [0, 0, 0], high = [0, 0, 0], l = [0, 0, 0], u = [0, 0, 0];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w;) {
        low.fill(255); high.fill(0);
        let n = 0;
        grow: while (x + n + unit <= w) {
          for (let c = 0; c < 3; c++) {
            l[c] = low[c]; u[c] = high[c];
            for (let k = 0; k < unit; k++) {
              const v = rgba[(y * w + x + n + k) * 4 + c];
              if (v < l[c]) l[c] = v;
              if (v > u[c]) u[c] = v;
            }
            if (u[c] - l[c] > limit[c]) break grow;
          }
          for (let c = 0; c < 3; c++) { low[c] = l[c]; high[c] = u[c]; }
          n += unit;
        }
        if (n < 4 * unit) { x += unit; continue; }
        for (let i = x; i < x + n; i++) for (let c = 0; c < 3; c++) out[(y * w + i) * 4 + c] = (low[c] + high[c] + 1) >> 1;
        x += n;
      }
    }
    return out;
  }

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
    let v = 0, mul = 1, c, big = 0n, shift = 0n;
    do {
      check(i < u8.length && shift < 70n, 'damaged layout');
      c = u8[i++]; v += (c & 127) * mul; mul *= 128; big |= BigInt(c & 127) << shift; shift += 7n;
    } while (c & 128);
    return [big >> 63n ? Number(BigInt.asIntN(64, big)) : v, i];
  }
  function writeVarint(v) {
    const out = [];
    if (v < 0) { // two's complement, ten bytes
      for (let big = BigInt.asUintN(64, BigInt(v)), k = 0; k < 10; k++, big >>= 7n) out.push(Number(big & 127n) | (k < 9 ? 128 : 0));
    } else do { const c = v % 128; v = Math.floor(v / 128); out.push(v ? c | 128 : c); } while (v);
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
      else if (w === 5 || w === 1) { // fixed-size numbers (kept as they are)
        len = w === 5 ? 4 : 8;
        check(i + len <= u8.length, 'damaged layout');
        i += len;
      } else {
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
    118: 'Date progress', 150: 'Hour hand (12 h)', 151: 'Hour hand (24 h)', 153: 'Minute progress', 154: 'Second progress', 155: 'Date progress', 156: 'Weekday progress',
    157: 'Heart rate progress', 158: 'Calories progress', 161: 'Steps progress', 163: 'Battery progress',
    231: 'Weekday name', 232: 'Month name', 233: 'AM/PM',
  };
  const valueName = (v) => VALUES[v] || 'value ' + v;
  // layer content: field number -> draw type, and the field holding "show on normal screen / AOD"
  const DRAW = { text: 0, image: 1, digit: 2, number: 3, hand: 5, bar: 6, arc: 7 };
  const BODY = { text: 3, image: 4, digit: 5, number: 6, hand: 8, bar: 9, arc: 10 };
  const AMBIENT_FIELD = { 3: 7, 4: 5, 5: 6, 6: 13, 7: 4, 8: 9, 9: 6, 10: 12, 11: 9, 12: 13, 13: 13 };
  const TAP_APP = { 0: 10, 2: 11, 9: 17 }; // app opened when a widget is tapped, as seen in real faces
  const imageIndex = (name) => parseInt(name, 10) - 1; // layout name "001" = first picture
  const imageName = (index) => String(index + 1).padStart(3, '0');

  function readElements(layout, images, screen = SCREENS.HWHD07) {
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
        el.name = el.w === screen.w && el.h === screen.h ? 'Background' : 'Picture ' + str(body, 1);
      } else if (f === BODY.digit && sub(body, 2)) {
        const digits = names();
        el = { kind: 'digit', digits, image: digits[0], ...source(3), ...at(2), ...sizeOf(digits[0]) };
        el.name = valueName(el.source);
      } else if (f === BODY.number && sub(body, 3)) {
        const digits = names();
        el = { kind: 'number', digits, image: digits[0], ...source(5), align: num(body, 4), alignPath: [...base, 4], ...at(3), ...sizeOf(digits[0]) };
        el.places = { 0: 5, 1: 4, 2: 3, 9: 3 }[el.source] ?? 2;
        el.w *= el.places;
        el.anchor = anchor(el);
        el.x -= el.anchor.x; el.y -= el.anchor.y; // here x, y are always the box's top left corner
        el.name = valueName(el.source) + ' number';
      } else if (f === BODY.bar && sub(body, 2)) {
        const image = imageIndex(str(body, 1));
        el = { kind: 'bar', image, ...source(3), ...readRect(sub(body, 2), true), paths: rectPaths([...base, [2, 0]]) };
        el.name = valueName(el.source) + ' bar';
      } else if (f === BODY.hand && sub(body, 2)) {
        const image = imageIndex(str(body, 1)), pivot = sub(body, 3);
        el = {
          kind: 'hand', image, ...source(6), ...readRect(sub(body, 2), true), paths: rectPaths([...base, [2, 0]]),
          pivot: pivot ? readRect(pivot) : { x: 0, y: 0 }, pivotPaths: rectPaths([...base, [3, 0]]),
          from: num(body, 4), fromPath: [...base, 4], to: num(body, 5), toPath: [...base, 5],
        };
        el.name = el.source >= 150 && el.source <= 154 ? valueName(el.source).replace('progress', 'hand') : valueName(el.source) + ' hand';
      } else if (f === BODY.arc && sub(body, 2)) {
        const image = imageIndex(str(body, 1)), rect = readRect(sub(body, 2), true), centre = sub(body, 3) ? readRect(sub(body, 3)) : { x: 0, y: 0 };
        el = {
          kind: 'arc', image, ...source(8), ...rect, paths: rectPaths([...base, [2, 0]]),
          centre, radius: num(body, 4), radiusPath: [...base, 4], lineWidth: num(body, 5), lineWidthPath: [...base, 5],
          from: num(body, 6), fromPath: [...base, 6], to: num(body, 7), toPath: [...base, 7],
          // the centre is stored in screen coordinates, so it has to travel with the picture
          linked: sub(body, 3) ? [{ paths: rectPaths([...base, [3, 0]]), dx: centre.x - rect.x, dy: centre.y - rect.y }] : [],
        };
        el.name = valueName(el.source).replace(' progress', '') + ' arc';
      } else {
        el = { kind: 'other', name: 'Other element (kept as it is)', x: 0, y: 0, w: 0, h: 0, paths: null };
      }
      els.push({ ...el, ...common });
    }

    all(layout, 1).forEach((group, gi) => {
      const g = group.data;
      all(g, 5).forEach((e, li) => readLayer(e.data, [[1, gi], [5, li]], `g${gi}.l${li}`, undefined));
      // faces with selectable styles keep layers in "options": show the selected one, leave the rest alone
      const options = all(g, 7);
      if (options.length) {
        const wanted = num(g, 3), oi = Math.max(0, options.findIndex((o) => num(o.data, 1) === wanted));
        all(options[oi].data, 2).forEach((e, li) => readLayer(e.data, [[1, gi], [7, oi], [2, li]], `g${gi}.o${oi}.l${li}`, undefined));
      }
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

  // Where a number's stored position lies inside its box: a centred number (align 1) is placed by its centre,
  // both ways (seen on a Band 8); the others by the top left corner.
  const anchor = (n) => (n.align === 1 ? { x: Math.floor(n.w / 2), y: Math.floor(n.h / 2) } : { x: 0, y: 0 });
  function storedPoint(s) {
    check(s.align !== 1 || (s.w > 0 && s.h > 0), 'a centred number needs the size of its box');
    const a = anchor(s);
    return { x: s.x + a.x, y: s.y + a.y };
  }

  // spec: {kind, x, y, ambient, ...}; picture fields are picture indexes (0 = first picture).
  function makeLayer(index, s) {
    // the field is optional: faces may leave it out for the normal screen
    const ambient = (f) => s.ambient !== undefined && int(f, s.ambient);
    const body = {
      text: () => message(blob(1, rectangle(s)), blob(2, message(s.color.map((c, i) => int(i + 1, c)))), int(3, s.font), int(4, s.align), int(5, s.source), ambient(7)),
      image: () => message(imageRef(1, s.image), blob(2, point(s)), ambient(5)),
      digit: () => message(s.digits.map((i) => imageRef(1, i)), blob(2, point(s)), int(3, s.source), ambient(6)),
      number: () => message(s.digits.map((i) => imageRef(1, i)), s.defaults.map((i) => imageRef(2, i)), blob(3, point(storedPoint(s))), int(4, s.align), int(5, s.source), blob(6, new Uint8Array()), ambient(13)),
      bar: () => message(imageRef(1, s.image), blob(2, rectangle(s)), int(3, s.source), ambient(6)),
      hand: () => message(imageRef(1, s.image), blob(2, rectangle(s)), blob(3, point(s.pivot)), int(4, s.from), int(5, s.to), int(6, s.source), ambient(9)),
      arc: () => message(imageRef(1, s.image), blob(2, rectangle(s)), blob(3, point(s.centre)), int(4, s.radius), int(5, s.lineWidth), int(6, s.from), int(7, s.to), int(8, s.source), ambient(12)),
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

  // Move an element's top left corner (and anything stored relative to the screen that belongs to it).
  function moveTo(layout, el, x, y) {
    const a = el.anchor || { x: 0, y: 0 };
    layout = patch(patch(layout, el.paths.x, x + a.x), el.paths.y, y + a.y);
    for (const l of el.linked || []) layout = patch(patch(layout, l.paths.x, x + l.dx), l.paths.y, y + l.dy);
    return layout;
  }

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

  // ---------- PNG (the XML-based faces keep their pictures as PNG files too) ----------
  async function png(w, h, rgba) {
    const rows = new Uint8Array((w * 4 + 1) * h);
    for (let y = 0; y < h; y++) rows.set(rgba.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1);
    const chunk = (type, data) => {
      const out = new Uint8Array(data.length + 12), v = view(out);
      v.setUint32(0, data.length); out.set(enc.encode(type), 4); out.set(data, 8);
      v.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
      return out;
    };
    const head = new Uint8Array(13), v = view(head);
    v.setUint32(0, w); v.setUint32(4, h); head.set([8, 6, 0, 0, 0], 8);
    return concat([Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10), chunk('IHDR', head), chunk('IDAT', await pipe(rows, new CompressionStream('deflate'))), chunk('IEND', new Uint8Array())]);
  }

  // ---------- watch_face_config.xml (466×466 watches) ----------
  // Those faces hold the same layout twice: in watchface.bin and as XML with PNG files. We edit the binary
  // and write the XML from it, and only accept faces whose XML we can reproduce exactly.
  const XML_FONTS = { 146: [110, 20], 149: [110, 26], 172: [110, 36], 173: [110, 38], 134: [100, 20], 136: [100, 26], 174: [100, 36], 139: [100, 38] };
  const XML_LABELS = ['background', 'time', 'date', 'widget'];
  const pictureFile = (name) => `A100_${name}.png`;

  function parseXml(text) {
    const root = { tag: '', attrs: {}, children: [] }, open = [root];
    for (const m of text.replace(/<\?[\s\S]*?\?>|<!--[\s\S]*?-->/g, '').matchAll(/<(\/?)([\w-]+)((?:\s+[\w-]+="[^"]*")*)\s*(\/?)>/g)) {
      if (m[1]) { open.pop(); continue; }
      const node = { tag: m[2], attrs: Object.fromEntries([...m[3].matchAll(/([\w-]+)="([^"]*)"/g)].map((a) => [a[1], a[2]])), children: [] };
      check(open.length, 'damaged XML');
      open[open.length - 1].children.push(node);
      if (!m[4]) open.push(node);
    }
    return root;
  }
  // settings the binary does not store (track picture, line ends), remembered per picture
  function xmlExtras(root) {
    const extras = new Map();
    (function scan(node) {
      const a = node.attrs;
      if (a.res_primary) extras.set(`${a.draw_type}:${a.res_primary}`, { res_secondary: a.res_secondary, line_cap: a.line_cap });
      node.children.forEach(scan);
    })(root);
    return extras;
  }

  function writeXml(layout, extras = new Map()) {
    const names = (buf, f) => all(buf, f).map((x) => pictureFile(dec.decode(x.data))).join(',');
    const pair = (buf) => `${num(buf, 1)},${num(buf, 2)}`;
    const box = (buf) => `${num(buf, 1)},${num(buf, 2)},${num(buf, 3)},${num(buf, 4)}`;
    const align = (v) => ['left', 'center', 'right'][v];
    const tag = (name, attrs, close) => `<${name} ${Object.entries(attrs).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}="${v}"`).join(' ')}${close ? '/' : ''}>`;
    function layer(buf, index) {
      const content = fields(buf).find((x) => x.w === 2 && x.f >= 3);
      check(content, 'empty layer');
      const f = content.f, b = content.data, a = { index, draw_type: '', ambient_mode: num(b, AMBIENT_FIELD[f]) };
      if (f === BODY.text) {
        const c = sub(b, 2), font = XML_FONTS[num(b, 3)];
        check(font, `font ${num(b, 3)} has no XML name`);
        const argb = [4, 1, 2, 3].map((k) => num(c, k).toString(16).padStart(2, '0')).join('').toUpperCase();
        Object.assign(a, { draw_type: 'text', text_color: '#' + argb, text_font: font[0], text_size: font[1], text_align: align(num(b, 4)), value_type: num(b, 5), text_rect: box(sub(b, 1)) });
      } else if (f === BODY.image) {
        Object.assign(a, { draw_type: 'single_res', res_name: names(b, 1), res_position: pair(sub(b, 2)) });
      } else if (f === BODY.digit) {
        Object.assign(a, { draw_type: 'selected_res', value_type: num(b, 3), res_name: names(b, 1), res_position: pair(sub(b, 2)) });
      } else if (f === BODY.number) {
        const spare = all(b, 2).map((x) => pictureFile(dec.decode(x.data)));
        Object.assign(a, { draw_type: 'combined_res', res_align: align(num(b, 4)), value_type: num(b, 5), res_name: names(b, 1),
          res_invalid: spare.length > 1 ? spare[0] : undefined, res_default: spare[spare.length - 1], res_sign: str(b, 6) && pictureFile(str(b, 6)), res_position: pair(sub(b, 3)) });
      } else if (f === BODY.hand) {
        Object.assign(a, { draw_type: 'hand_res', value_type: num(b, 6), res_left: names(b, 1), rotate_start_angel: num(b, 4), rotate_end_angel: num(b, 5), rotate_point_hand: pair(sub(b, 3)), rotate_rect: box(sub(b, 2)) });
      } else if (f === BODY.bar || f === BODY.arc) {
        const type = f === BODY.bar ? 'line_res' : 'arc_res', primary = names(b, 1), more = extras.get(`${type}:${primary}`) || { line_cap: 'square' };
        Object.assign(a, { draw_type: type, res_primary: primary, res_secondary: more.res_secondary });
        if (f === BODY.bar) Object.assign(a, { value_type: num(b, 3), rect: box(sub(b, 2)), line_cap: more.line_cap });
        else Object.assign(a, { radius: num(b, 4), line_width: num(b, 5), value_type: num(b, 8), version: 1, rect: box(sub(b, 2)), center_point: pair(sub(b, 3)), start_angle: num(b, 6), end_angle: num(b, 7), line_cap: more.line_cap });
      } else throw new Error('an element type the editor cannot write as XML');
      return tag('layer', a, true);
    }
    const lines = ['<?xml version="1.0" encoding="utf-8"?>', '<watchface>'];
    for (const group of all(layout, 1)) {
      const g = group.data, label = XML_LABELS[num(g, 1)];
      check(label && !all(g, 7).length && !num(g, 2), 'selectable styles or complications cannot be written as XML');
      lines.push('    ' + tag('element', { label, is_support_option: 'false', res_preview: str(g, 4) && pictureFile(str(g, 4)) }));
      all(g, 5).forEach((l, i) => lines.push('        ' + layer(l.data, i + 1)));
      all(g, 8).forEach((c, i) => {
        const box5 = sub(c.data, 5), preview = str(c.data, 7);
        lines.push('        ' + tag('container', { index: i + 1, data_type: all(c.data, 8).length ? num(c.data, 8) : undefined, res_preview: preview && pictureFile(preview), rect: box(box5), is_support_option: 'false' }));
        all(c.data, 6).forEach((l, k) => lines.push('            ' + layer(l.data, k + 1)));
        lines.push('        </container>');
      });
      lines.push('    </element>');
    }
    return lines.join('\n') + '\n</watchface>\n';
  }
  // where two XML layouts differ ('' when they mean the same)
  function xmlDifference(a, b, where = 'watchface') {
    if (a.tag !== b.tag) return `${where}: <${a.tag}> / <${b.tag}>`;
    for (const k of new Set([...Object.keys(a.attrs), ...Object.keys(b.attrs)])) {
      if (a.attrs[k] !== b.attrs[k]) return `${where}: ${k}="${a.attrs[k] ?? ''}" would become "${b.attrs[k] ?? ''}"`;
    }
    if (a.children.length !== b.children.length) return `${where}: ${a.children.length} entries would become ${b.children.length}`;
    for (let i = 0; i < a.children.length; i++) {
      const d = xmlDifference(a.children[i], b.children[i], `${where}/${a.children[i].tag}${i + 1}`);
      if (d) return d;
    }
    return '';
  }

  // ---------- whole .hwt ----------
  // Browsers only offer crypto.subtle on https and localhost. Opened over plain http (say through a VPN
  // address) we compute SHA-256 ourselves; the file hashes are checksums, not a security feature.
  function sha256Plain(u8) {
    const primes = [];
    for (let n = 2; primes.length < 64; n++) if (primes.every((p) => n % p)) primes.push(n);
    const fraction = (x) => ((x - Math.floor(x)) * 2 ** 32) >>> 0;
    const K = primes.map((p) => fraction(Math.cbrt(p))), H = Uint32Array.from(primes.slice(0, 8), (p) => fraction(Math.sqrt(p)));
    const total = Math.ceil((u8.length + 9) / 64) * 64, m = new Uint8Array(total), v = view(m);
    m.set(u8); m[u8.length] = 128;
    v.setUint32(total - 8, Math.floor(u8.length / 2 ** 29)); v.setUint32(total - 4, (u8.length * 8) >>> 0);
    const W = new Uint32Array(64), rot = (x, n) => (x >>> n) | (x << (32 - n));
    for (let o = 0; o < total; o += 64) {
      for (let t = 0; t < 64; t++) {
        W[t] = t < 16 ? v.getUint32(o + t * 4)
          : W[t - 16] + (rot(W[t - 15], 7) ^ rot(W[t - 15], 18) ^ (W[t - 15] >>> 3)) + W[t - 7] + (rot(W[t - 2], 17) ^ rot(W[t - 2], 19) ^ (W[t - 2] >>> 10));
      }
      let [a, b, c, d, e, f, g, h] = H;
      for (let t = 0; t < 64; t++) {
        const t1 = (h + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + ((e & f) ^ (~e & g)) + K[t] + W[t]) >>> 0;
        const t2 = ((rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
        h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
      }
      [a, b, c, d, e, f, g, h].forEach((x, i) => { H[i] += x; });
    }
    const out = new Uint8Array(32), ov = view(out);
    H.forEach((x, i) => ov.setUint32(i * 4, x));
    return out;
  }
  async function sha256(u8) {
    const h = globalThis.crypto?.subtle ? new Uint8Array(await crypto.subtle.digest('SHA-256', u8)) : sha256Plain(u8);
    return Array.from(h, (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  }
  const xmlEscape = (s) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const xmlUnescape = (s) => s.replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

  const retitle = (xml, title) => xml.replace(/<(title|title-cn)>[\s\S]*?<\/\1>/g, (_, tag) => `<${tag}>${xmlEscape(title)}</${tag}>`);

  async function openHwt(u8) {
    const entries = await readZip(u8);
    const get = (name) => entries.find((e) => e.name === name)?.data;
    let bin = get('com.huawei.watchface');
    const xml = get('description.xml');
    check(bin && xml, 'this zip is not a Huawei watchface (.hwt)');
    const text = dec.decode(xml);
    const code = /<screen>\s*([^<\s]+)\s*<\/screen>/.exec(text)?.[1] ?? '';
    let inner = null, config = null;
    if (bin[0] === 0x50 && bin[1] === 0x4B) {
      inner = await readZip(bin);
      config = inner.find((e) => e.name.endsWith('watch_face_config.xml'));
      bin = inner.find((e) => e.name === 'watchface.bin')?.data;
      check(bin || !config, `this face is XML only (${SCREENS[code]?.name || code || 'unknown screen'}), which is not supported`);
      check(bin, 'watchface.bin is missing');
      check(!config || !inner.some((e) => e.name === 'aod.bin'), 'this face has a separate aod.bin, which is not supported');
    }
    const title = xmlUnescape(/<title>([\s\S]*?)<\/title>/.exec(text)?.[1] ?? '');
    const parsed = parseBin(bin);
    let screen = SCREENS[code];
    if (!screen) { // a screen we do not know: take its size from the biggest picture on the background
      const used = readElements(parsed.layout, parsed.images).filter((e) => e.kind === 'image').sort((a, b) => b.w * b.h - a.w * a.h)[0];
      check(used, `unknown screen type "${code}"`);
      screen = { w: used.w, h: used.h, name: code || 'Unknown screen', untested: true };
    }
    let xmlFace = null;
    if (config) {
      const original = parseXml(dec.decode(config.data)), extras = xmlExtras(original);
      const difference = xmlDifference(original, parseXml(writeXml(parsed.layout, extras)));
      check(!difference, `this face uses XML features the editor cannot write back (${difference})`);
      xmlFace = { config: config.name, extras, images: parsed.images };
    }
    return { entries, inner, xmlFace, title, originalBin: bin, screen: { code, ...screen }, ...parsed };
  }

  // face = result of openHwt (possibly edited); previews = {name: bytes} to replace.
  async function saveHwt(face, title, previews = {}) {
    const files = new Map(face.entries.map((e) => [e.name, e.data]));
    const changed = new Map();
    const bin = buildBin(face);
    if (!sameBytes(bin, face.originalBin) || (face.xmlFace && title !== face.title)) {
      if (face.inner) {
        const parts = new Map(face.inner.map((e) => [e.name, e.data]));
        parts.set('watchface.bin', bin);
        if (face.xmlFace) { // bring the XML and the PNG files in line with the binary
          const folder = face.xmlFace.config.slice(0, face.xmlFace.config.lastIndexOf('/') + 1);
          parts.set(face.xmlFace.config, enc.encode(writeXml(face.layout, face.xmlFace.extras)));
          const info = `${folder}watch_face_info.xml`;
          if (title !== face.title && parts.has(info)) parts.set(info, enc.encode(retitle(dec.decode(parts.get(info)), title)));
          for (const [i, im] of face.images.entries()) {
            const name = `${folder}res/${pictureFile(imageName(i))}`;
            if (im !== face.xmlFace.images[i] || !parts.has(name)) parts.set(name, await png(im.w, im.h, new Uint8Array(toRGBA(im).buffer)));
          }
        }
        changed.set('com.huawei.watchface', await writeZip([...parts].map(([name, data]) => ({ name, data }))));
      } else changed.set('com.huawei.watchface', bin);
    }
    if (title !== face.title) {
      changed.set('description.xml', enc.encode(retitle(dec.decode(files.get('description.xml')), title)));
    }
    const needs = face.screen.aod?.minor;
    if (needs && readElements(face.layout, face.images, face.screen).some((e) => e.ambient > 0)) {
      // Theme Studio gives faces with an always-on screen a higher version number on some devices
      const xml = dec.decode(changed.get('description.xml') ?? files.get('description.xml'));
      const raised = xml.replace(/<version>\s*(\d+)\.(\d+)\.(\d+)\s*<\/version>/, (all_, a, b, c) => (+a < 2 || (+a === 2 && +b < needs) ? `<version>2.${needs}.${c}</version>` : all_));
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
  async function newFace(title = 'My face', code = 'HWHD07') {
    const screen = SCREENS[code];
    check(screen && !screen.xml && !screen.untested, 'new faces cannot be made for this screen yet: open an existing face as a template');
    const fmt = screen.rgb565 ? RGB565 : ARGB8888;
    const black = (w, h) => {
      const raw = new Uint8Array(paddedSize(fmt, w, h));
      if (fmt === ARGB8888) for (let i = 3; i < raw.length; i += 4) raw[i] = 255;
      return { fmt, w, h, raw };
    };
    const base = message(blob(2, enc.encode(title)), blob(3, enc.encode(title)));
    const { layout } = addLayer(base, 0, { kind: 'image', image: 1, x: 0, y: 0 });
    const bin = buildBin({ layout, preamble: Uint8Array.of(85, 85, 85, 85, 1, 0, 0, 1), images: [black(...screen.thumb), black(screen.w, screen.h)] });
    const t = xmlEscape(title);
    const xml = enc.encode(`<?xml version="1.0" encoding="UTF-8"?>\n<HwTheme>\n  <title>${t}</title>\n  <title-cn>${t}</title-cn>\n  <author>me</author>\n  <designer>me</designer>\n  <screen>${code}</screen>\n  <version>${screen.version}</version>\n  <font>Default</font>\n</HwTheme>\n`);
    const hashes = enc.encode(`${await sha256(xml)},${await sha256(bin)}`);
    return openHwt(await writeZip([{ name: 'description.xml', data: xml }, { name: 'com.huawei.watchface', data: bin }, { name: 'hashCode', data: hashes }]));
  }

  const HW = {
    RGB565, ARGB8888, SCREENS, FONTS, FONT_SETS, moveTo, anchor,
    VALUES, readZip, writeZip, parseBin, buildBin, toRGBA, fromRGBA, patch, fields, readElements, openHwt, saveHwt, sha256, sha256Plain, flatten, despeckle, fewColours, packedSize,
    png, parseXml, writeXml, xmlDifference, newFace, makeLayer, makeContainer, addLayer, addWidget, removeAt, setPictures, references, compact, blankImage,
  };
  if (typeof module !== 'undefined') module.exports = HW;
  else window.HW = HW;
})();
