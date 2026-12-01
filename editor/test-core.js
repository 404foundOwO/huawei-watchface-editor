// usage: node test-core.js EXAMPLE.hwt ...
// If ../official/Lab-widgets.hwt exists, our element builder is also compared with Huawei's own output.
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const HW = require('./core.js');

let n = 0;
const ok = (name) => console.log('ok', ++n, name);
const load = (file) => HW.openHwt(new Uint8Array(fs.readFileSync(file)));
const field = (buf, f) => HW.fields(buf).filter((x) => x.f === f);
const bytes = (a) => Buffer.from(a);
const nameToIndex = (data) => Number(bytes(data).toString()) - 1;

// Turn a parsed element back into the description makeLayer takes.
function specOf(el, layer) {
  const body = HW.fields(layer).find((x) => x.w === 2 && x.f >= 3).data;
  const written = field(body, el.ambientPath[el.ambientPath.length - 1]).length > 0;
  const spec = { kind: el.kind, x: el.x, y: el.y, w: el.w, h: el.h, ambient: written ? el.ambient : undefined, source: el.source, color: el.color,
    font: el.font, align: el.align, image: el.image, digits: el.digits, pivot: el.pivot, centre: el.centre, radius: el.radius, lineWidth: el.lineWidth, from: el.from, to: el.to };
  if (el.kind === 'number') spec.defaults = field(body, 2).map((x) => nameToIndex(x.data));
  return spec;
}
function nodeAt(buf, p) {
  for (const [f, nth] of p) buf = field(buf, f)[nth].data;
  return buf;
}

async function checkOfficial(file) {
  const face = await load(file);
  const els = HW.readElements(face.layout, face.images, face.screen);
  assert(!els.some((e) => e.kind === 'other'), `${path.basename(file)} has elements the editor does not understand`);
  let layers = 0;
  // the 466 watch's export stores a few optional settings we leave out on pictures, bars and arcs
  const comparable = (e) => e.kind !== 'widget' && !(face.xmlFace && ['image', 'bar', 'arc'].includes(e.kind));
  for (const el of els.filter(comparable)) {
    const original = nodeAt(face.layout, el.path);
    const index = field(original, 1)[0].val;
    assert.deepStrictEqual(bytes(HW.makeLayer(index, specOf(el, original))), bytes(original), `${el.name} ${el.id}`);
    layers++;
  }
  ok(`${path.basename(file)}: ${layers} layers rebuilt byte for byte like Theme Studio`);
  if (face.xmlFace) ok(`${path.basename(file)}: Theme Studio’s XML reproduced from the binary (checked on opening)`);
  for (const w of els.filter((e) => e.kind === 'widget' && !face.xmlFace)) {
    const original = nodeAt(face.layout, w.path);
    const children = els.filter((e) => e.parent === w.id);
    const made = HW.makeContainer(field(original, 1)[0].val, {
      rect: w, layers: children.map((c) => specOf(c, nodeAt(face.layout, c.path))),
      preview: nameToIndex(field(original, 7)[0].data), tapApp: field(original, 8)[0].val,
    });
    assert.deepStrictEqual(bytes(made), bytes(original));
    ok(`${path.basename(file)}: widget rebuilt byte for byte`);
  }
}

async function checkFile(file) {
  console.log('--', path.basename(file));
  const face = await load(file);
  assert.deepStrictEqual(bytes(HW.buildBin(face)), bytes(face.originalBin)); ok('binary rebuild is byte-identical');
  const same = await HW.openHwt(await HW.saveHwt(face, face.title));
  const els = HW.readElements(face.layout, face.images, face.screen);
  if (!els.some((e) => e.ambient > 0)) assert.deepStrictEqual(same.entries, face.entries);
  assert.deepStrictEqual(bytes(same.originalBin), bytes(face.originalBin)); ok('save without edits changes nothing');

  assert(els.length && !els.some((e) => e.kind === 'other')); ok(`${els.length} elements understood`);
  for (const el of els) {
    for (const [key, p] of Object.entries(el.paths)) {
      const shift = el.anchor?.[key] ?? 0; // a centred number stores its centre, not its corner
      assert.deepStrictEqual(bytes(HW.patch(face.layout, p, el[key] + shift)), bytes(face.layout), `${el.id}.${key}`);
      const moved = HW.readElements(HW.patch(face.layout, p, 151), face.images);
      for (const other of moved) {
        const before = els.find((e) => e.id === other.id);
        for (const k of ['x', 'y']) assert.strictEqual(other[k], other.id === el.id && k === key ? 151 - shift : before[k]);
      }
    }
  }
  ok('every position patch changes only its own value');

  for (const im of face.images) {
    const again = HW.fromRGBA(im.fmt, im.w, im.h, HW.toRGBA(im), false);
    if (im.fmt === HW.RGB565) assert.deepStrictEqual(again.raw, im.raw);
    else assert.deepStrictEqual(HW.toRGBA(again), HW.toRGBA(im));
  }
  ok('pixel conversion round-trips');

  // add one of everything, then take it all out again
  let layout = face.layout;
  const images = [...face.images];
  const pic = images.push({ fmt: HW.ARGB8888, w: 10, h: 20, raw: new Uint8Array(800).fill(255) }) - 1;
  const specs = [
    [2, { kind: 'text', x: 1, y: 2, w: 60, h: 30, color: [1, 2, 3, 255], font: 149, align: 1, source: 231, ambient: 0 }],
    [1, { kind: 'image', x: 3, y: 4, image: pic, ambient: 1 }],
    [1, { kind: 'digit', x: 5, y: 6, digits: Array(10).fill(pic), source: 62, ambient: 1 }],
    [1, { kind: 'bar', x: 7, y: 8, w: 10, h: 20, image: pic, source: 163 }],
  ];
  const added = [];
  for (const [label, spec] of specs) { const r = HW.addLayer(layout, label, spec); layout = r.layout; added.push([r.id, spec]); }
  const w = HW.addWidget(layout, { rect: { x: 0, y: 0, w: 50, h: 40 }, preview: pic, tapApp: 11,
    layers: [{ kind: 'number', x: 9, y: 10, w: 30, h: 20, digits: Array(10).fill(pic), defaults: [pic, pic], align: 1, source: 2 }] });
  layout = w.layout;
  let now = HW.readElements(layout, images);
  assert.strictEqual(now.length, els.length + 6);
  for (const [id, spec] of added) {
    const el = now.find((e) => e.id === id);
    assert(el && el.kind === spec.kind && el.x === spec.x && el.y === spec.y && el.ambient === (spec.ambient ?? 0), id);
  }
  assert(now.some((e) => e.parent === w.id && e.kind === 'number' && e.source === 2)); ok('added elements read back');

  const saved = await HW.openHwt(await HW.saveHwt({ ...face, layout, images }, face.title));
  const xml = bytes(saved.entries.find((e) => e.name === 'description.xml').data).toString();
  const minor = face.screen.aod?.minor;
  if (minor) assert(new RegExp(`<version>\\s*(2\\.[${minor}-9]|[3-9])`).test(xml), xml);
  else assert.strictEqual(xml, bytes(face.entries.find((e) => e.name === 'description.xml').data).toString());
  ok('the version number follows the screen’s rule for AOD faces');

  if (face.xmlFace) { // reopening already proved the new XML matches the binary; the PNG files must match too
    const inner = await HW.readZip(saved.entries.find((e) => e.name === 'com.huawei.watchface').data);
    const pngs = inner.filter((e) => e.name.endsWith('.png'));
    assert.strictEqual(pngs.length, saved.images.length);
    for (const [i, im] of saved.images.entries()) {
      const file_ = pngs.find((e) => e.name.endsWith(`A100_${String(i + 1).padStart(3, '0')}.png`)).data;
      const head = bytes(file_);
      assert(head.readUInt32BE(16) === im.w && head.readUInt32BE(20) === im.h, `picture ${i + 1} size`);
      if (i === images.length - 1 || images[i] !== face.images[i]) {
        const rows = require('zlib').inflateSync(head.subarray(41, 41 + head.readUInt32BE(33)));
        const rgba = Buffer.concat(Array.from({ length: im.h }, (_, y) => rows.subarray(y * (im.w * 4 + 1) + 1, (y + 1) * (im.w * 4 + 1))));
        assert.deepStrictEqual(rgba, bytes(HW.toRGBA(im)), `picture ${i + 1} pixels`);
      }
    }
    const renamed = await HW.openHwt(await HW.saveHwt(face, 'New name'));
    const info = (await HW.readZip(renamed.entries.find((e) => e.name === 'com.huawei.watchface').data)).find((e) => e.name.endsWith('watch_face_info.xml'));
    assert(bytes(info.data).toString().includes('<title>New name</title>'));
    ok('XML layout and PNG pictures are rewritten with the binary');
  }

  // repointing a digit element's pictures
  const digit = now.find((e) => e.kind === 'digit');
  const repointed = HW.readElements(HW.setPictures(layout, digit.bodyPath, digit.digits.map(() => pic)), images);
  const again = repointed.find((e) => e.id === digit.id);
  assert(again.digits.every((i) => i === pic) && again.x === digit.x && again.source === digit.source); ok('digit pictures can be swapped');

  // remove the additions, newest first
  for (const id of [w.id, ...added.map(([i]) => i).reverse()]) {
    layout = HW.removeAt(layout, HW.readElements(layout, images).find((e) => e.id === id).path);
  }
  const key = (e) => [e.kind, e.x, e.y, e.w, e.h, e.source, e.ambient].join();
  assert.deepStrictEqual(HW.readElements(layout, images).map(key), els.map(key)); ok('removing them restores the original elements');
  const small = HW.compact(images, layout, face);
  assert.strictEqual(small[pic].w, 1); assert(face.images.every((im, i) => small[i] === im)); ok('unused pictures shrink, used ones stay');

  // removing an element renumbers the ones that stay
  for (const target of els.filter((e) => e.kind !== 'widget')) {
    const cut = HW.removeAt(face.layout, target.path);
    for (const group of field(cut, 1)) {
      for (const container of [group, ...field(group.data, 8)]) {
        const list = field(container.data, container === group ? 5 : 6).map((l) => field(l.data, 1)[0].val);
        assert.deepStrictEqual(list, list.map((_, i) => i), target.id);
      }
    }
    assert.strictEqual(HW.readElements(cut, face.images).filter((e) => e.kind !== 'widget').length, els.filter((e) => e.kind !== 'widget').length - 1);
  }
  ok('removing any single element keeps numbering in order');

  // layout length in the header, title and hashes after an edit
  const target = els.find((e) => e.kind === 'text') ?? els[0];
  const x = target.x < 128 ? 150 : 3;
  const back = await HW.openHwt(await HW.saveHwt({ ...face, layout: HW.patch(face.layout, target.paths.x, x) }, 'A & <B>'));
  assert.strictEqual(bytes(back.originalBin).readUInt16LE(2), back.layout.length);
  assert.strictEqual(back.title, 'A & <B>');
  const hashes = bytes(back.entries.find((e) => e.name === 'hashCode').data).toString();
  for (const name of ['com.huawei.watchface', 'description.xml']) {
    assert(hashes.includes(await HW.sha256(back.entries.find((e) => e.name === name).data)), name);
  }
  ok('edited file reopens, header length, title and hashes match');
}

(async () => {
  for (const file of process.argv.slice(2)) await checkFile(file);
  const devices = path.join(__dirname, '..', 'official', 'devices');
  const perScreen = fs.existsSync(devices) ? fs.readdirSync(devices).filter((f) => f.endsWith('.hwt')).map((f) => path.join('devices', f)) : [];
  for (const name of ['Woof.hwt', 'Lab.hwt', 'Lab-widgets.hwt', ...perScreen]) {
    const file = path.join(__dirname, '..', 'official', name);
    if (!fs.existsSync(file)) continue;
    try { await checkOfficial(file); } catch (e) { if (/XML format/.test(e.message)) console.log('--', name, 'uses the XML format (not supported)'); else throw e; }
  }
  const { createHash, randomBytes } = require('crypto');
  for (const size of [...Array(200).keys(), 4096, 100003, 1048576]) {
    const data = new Uint8Array(randomBytes(size));
    assert.strictEqual(Buffer.from(HW.sha256Plain(data)).toString('hex'), createHash('sha256').update(data).digest('hex'), `size ${size}`);
  }
  ok('our own SHA-256 matches the system one');
  { // a soft gradient with a little speckle, as in a photo of the sky
    const w = 194, h = 120, sky = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) sky.set([40 + (x >> 3), 90 + (y >> 2) + ((x * 7 + y * 13) % 3), 200 - (x >> 4), 255], (y * w + x) * 4);
    for (const [fmt, unit] of [[HW.RGB565, 2], [HW.ARGB8888, 1]]) {
      assert.deepStrictEqual(HW.flatten(sky, w, h, 0, unit), sky);
      const flat = HW.flatten(sky, w, h, 6, unit);
      assert(flat.every((v, i) => Math.abs(v - sky[i]) <= (i % 4 === 3 ? 0 : 5)), 'a colour moved further than allowed');
      const size = (px) => HW.packedSize(HW.fromRGBA(fmt, w, h, px, false));
      assert(size(flat) < size(sky) * 0.6, `packs smaller: ${size(sky)} -> ${size(flat)}`);
      assert(size(flat) < HW.packedSize(HW.fromRGBA(fmt, w, h, sky, true)), 'smaller than with dithering');
    }
    ok('flattening stays within its tolerance and packs smaller');
    const probe = Uint8ClampedArray.from({ length: 40 * 30 * 4 }, (_, i) => (i * 7919 + (i >> 5) * 31) % 256), mid = HW.despeckle(probe, 40, 30);
    for (let y = 0; y < 30; y++) for (let x = 0; x < 40; x++) for (let c = 0; c < 3; c++) {
      const near = [];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) near.push(probe[(Math.min(29, Math.max(0, y + dy)) * 40 + Math.min(39, Math.max(0, x + dx))) * 4 + c]);
      assert.strictEqual(mid[(y * 40 + x) * 4 + c], near.sort((a, b) => a - b)[4]);
    }
    ok('speckle removal takes the median of each neighbourhood');
    for (const count of [3, 6]) {
      const few = HW.fewColours(sky, w, h, count, 1), seen = new Set();
      for (let i = 0; i < few.length; i += 4) seen.add(`${few[i]},${few[i + 1]},${few[i + 2]}`);
      assert(seen.size > 1 && seen.size <= count, `${seen.size} colours`);
      assert.deepStrictEqual(HW.fewColours(sky, w, h, count, 1), few);
      assert(HW.packedSize(HW.fromRGBA(HW.RGB565, w, h, few, false)) < HW.packedSize(HW.fromRGBA(HW.RGB565, w, h, sky, false)) / 2);
    }
    ok('redrawing in a few colours keeps to that number, repeats itself and packs smaller');
  }
  { // a centred number is stored by its centre, and moving it keeps it that way
    const base = await HW.newFace('Numbers');
    const images = [...base.images, { fmt: HW.ARGB8888, w: 24, h: 20, raw: new Uint8Array(24 * 20 * 4) }], n = images.length - 1;
    const spec = { kind: 'number', source: 2, digits: Array(10).fill(n), defaults: [n, n], x: 60, y: 130, w: 72, h: 20 };
    for (const [align, stored] of [[1, [96, 140]], [0, [60, 130]]]) {
      let { layout } = HW.addLayer(base.layout, 1, { ...spec, align });
      let el = HW.readElements(layout, images).find((e) => e.kind === 'number');
      const point = () => [el.paths.x, el.paths.y].map((p) => { let b = layout; for (const [f, i] of p.slice(0, -1)) b = field(b, f)[i].data; return field(b, p[p.length - 1])[0].val; });
      assert.deepStrictEqual([el.x, el.y, el.w, el.h, point()], [60, 130, 72, 20, stored]);
      layout = HW.moveTo(layout, el, 10, 40);
      el = HW.readElements(layout, images).find((e) => e.kind === 'number');
      assert.deepStrictEqual([el.x, el.y, point()], [10, 40, [stored[0] - 50, stored[1] - 90]]);
    }
    assert.throws(() => HW.makeLayer(0, { ...spec, align: 1, w: undefined }));
    ok('centred numbers are anchored at their centre, left ones at their corner');
  }
  const blank = await HW.newFace('Blank');
  assert.deepStrictEqual(HW.readElements(blank.layout, blank.images).map((e) => e.name), ['Background']);
  assert.strictEqual(blank.title, 'Blank'); ok('a new blank face opens');
  console.log('all', n, 'checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
