// usage: node test-ui.mjs WORKDIR EXAMPLE.hwt   (drives the editor in headless Chromium; WORKDIR gets screenshots)
// The checks expect an example face with the layout of the one this was developed with (13 elements).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
const [S, hwt] = process.argv.slice(2).map((p) => path.resolve(p)); // the browser needs full paths
fs.mkdirSync(S, { recursive: true });
{ // a small test picture: 60 x 90, one colour
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(data.length + 12);
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(zlib.crc32(body), data.length + 8); return out; };
  const head = Buffer.alloc(13); head.writeUInt32BE(60, 0); head.writeUInt32BE(90, 4); head.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.concat(Array.from({ length: 90 }, () => Buffer.from([0, ...Array(60).fill([40, 90, 200]).flat()])));
  fs.writeFileSync(`${S}/bg.png`, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]));
}
{ // a wide two-colour "photo" for the gallery: 800 x 600, red on the left, green on the right
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(data.length + 12);
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(zlib.crc32(body), data.length + 8); return out; };
  const head = Buffer.alloc(13); head.writeUInt32BE(800, 0); head.writeUInt32BE(600, 4); head.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.concat(Array.from({ length: 600 }, (_, y) => Buffer.from([0, ...Array.from({ length: 800 }, (_, x) => (x < 400 ? [150, y >> 3, 60] : [20, 150, y >> 3])).flat()])));
  fs.writeFileSync(`${S}/photo.png`, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]));
}
const chrome = spawn('chromium', ['--headless=new', '--remote-debugging-port=9333', `--user-data-dir=${S}/chrome-prof`,
  '--window-size=1440,900', '--no-first-run', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, id = 0, chooser = null; const waiting = new Map(), problems = [];
const send = (method, params = {}) => new Promise((res, rej) => { waiting.set(++id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
const js = async (expression, userGesture = false) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
};
const shot = async (name) => fs.writeFileSync(`${S}/${name}.png`, Buffer.from((await send('Page.captureScreenshot')).data, 'base64'));
const setFile = async (selectorJs, path) => {
  const { result } = await send('Runtime.evaluate', { expression: selectorJs });
  await js(`window.__doc = typeof doc === 'object' ? doc : null; document.querySelector('#toast').className = ''`);
  await send('DOM.setFileInputFiles', { objectId: result.objectId, files: [path] });
  for (let i = 0; i < 60; i++) { await sleep(250); if (await js(`doc !== window.__doc || document.querySelector('#toast').className === 'error'`)) break; }
  await sleep(500);
};
const mouse = (type, x, y, extra = {}) => send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...extra });
// centre of an element in page coordinates
const at = (name) => js(`(() => { const e = els.find(e => e.name === ${JSON.stringify(name)}), r = canvas.getBoundingClientRect();
  return { x: r.left + view.x + (e.x + e.w/2)*view.zoom, y: r.top + view.y + (e.y + e.h/2)*view.zoom, z: view.zoom, ex: e.x, ey: e.y }; })()`);
const drag = async (name, dx, dy) => {
  const p = await at(name);
  await mouse('mousePressed', p.x, p.y);
  for (let i = 1; i <= 8; i++) await mouse('mouseMoved', p.x + dx * p.z * i / 8, p.y + dy * p.z * i / 8);
  await mouse('mouseReleased', p.x + dx * p.z, p.y + dy * p.z);
  await sleep(150);
  return [p, await at(name)];
};
const key = async (k, code, mods = 0, vk = 0) => { for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: k, code, modifiers: mods, windowsVirtualKeyCode: vk }); await sleep(100); };
const expect = (ok, what) => { console.log(ok ? 'ok  ' : 'FAIL', what); if (!ok) process.exitCode = 1; };
try {
  let target;
  for (let i = 0; i < 200 && !target; i++) { await sleep(200); try { target = (await (await fetch('http://127.0.0.1:9333/json')).json()).find((t) => t.type === 'page'); } catch {} }
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  ws.onmessage = (m) => { const d = JSON.parse(m.data);
    if (d.id) { const w = waiting.get(d.id); d.error ? w.rej(new Error(d.error.message)) : w.res(d.result); }
    if (d.method === 'Page.fileChooserOpened') chooser = d.params;
    if (d.method === 'Runtime.exceptionThrown') problems.push(d.params.exceptionDetails.exception?.description);
    if (d.method === 'Log.entryAdded' && d.params.entry.level === 'error') problems.push(d.params.entry.text);
    if (d.method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: true }); };
  for (const m of ['Runtime.enable', 'Page.enable', 'DOM.enable', 'Log.enable']) await send(m);
  await send('Page.navigate', { url: new URL('index.html', import.meta.url).href });
  await sleep(1000);
  await setFile(`document.querySelector('#file')`, hwt);
  expect(await js('els.length') === 13, 'file opens with 13 elements');
  expect(await js('(async()=>{const a=await HW.openHwt(await buildFile()); return a.entries.every((e,i)=>e.data.length===face.entries[i].data.length && e.data.every((v,k)=>v===face.entries[i].data[k]))})()'), 'unedited export keeps all files');
  let [a, b] = await drag('Hour tens', -20, 10);
  expect(b.ex < a.ex && b.ey > a.ey, 'drag moves digit');
  await key('z', 'KeyZ', 2, 90); let c = await at('Hour tens');
  expect(c.ex === a.ex && c.ey === a.ey, 'undo restores it');
  // every picture an element shows must exist and match
  await js(`window.sane = () => els.every((e) => {
    if (e.kind === 'digit' || e.kind === 'number') { const s = e.digits.map((i) => doc.images[i]); return s.every((m) => m && m.w > 1 && m.w === s[0].w && m.h === s[0].h); }
    if (['bar', 'image', 'hand', 'arc'].includes(e.kind)) { const m = doc.images[e.image]; return !!m && m.w > 1; }
    return true; })`);
  const menu = (label) => js(`(async()=>{ const flat = ADD.flatMap((g) => g[1]); await addElement(flat.find((i) => i[0] === ${JSON.stringify(label)})[1]); })()`);
  const labels = await js(`ADD.flatMap((g) => g[1]).filter((i) => !i[1].file).map((i) => i[0])`);
  for (const label of labels) {
    const before = await js('els.length');
    await menu(label);
    const after = await js('els.length');
    expect(after > before && await js('sane()') && await js('selection.size > 0'), `add ${label} (+${after - before})`);
  }
  expect(await js('face.images.every((im, i) => doc.images[i] === im)'), 'adding never overwrites an existing picture');
  await shot('v2-1-all-added');
  expect(await js(`(async()=>{const o=await HW.openHwt(await buildFile()); return HW.readElements(o.layout,o.images).length===els.length})()`), 'crowded face exports and reopens');
  while (await js('undoStack.length')) await key('z', 'KeyZ', 2, 90);
  expect(await js('els.length') === 13, 'undo removes all additions');
  // restyle keeps other pictures
  await menu('Weekday');
  await js(`selection.clear(); selection.add(els.find((e)=>e.source===52 && e.kind==='digit').id); refresh()`);
  await js(`(async()=>{ Object.assign(styleFor('week'), {color:'#ffcc00', w:80, h:30}); await restyle('week'); })()`);
  expect(await js(`sane() && doc.images[els.find((e)=>e.source===52).digits[0]].w === 80 && els.filter((e)=>e.kind==='digit' && e.source>=59).every((e)=>doc.images[e.digits[0]].w === 45)`), 'restyling weekday leaves time digits alone');
  // shadows on generated pictures in the editor
  {
    const shadowPixels = `(()=>{ const e = els.find((x) => x.source === 52 && x.kind === 'digit'), m = doc.images[e.digits[0]], p = HW.toRGBA(m); let n = 0; for (let i = 0; i < p.length; i += 4) n += p[i + 3] > 20 && p[i + 3] < 235 && p[i] < 40 ? 1 : 0; return n; })()`;
    await js(`selection.clear(); selection.add(els.find((e) => e.source === 52 && e.kind === 'digit').id); refresh()`);
    const before = await js(shadowPixels);
    for (const kind of ['soft', 'hard']) {
      await js(`(async()=>{ Object.assign(styleFor('week'), { shadow: '${kind}', shadowColor: '#000000', color: '#ffffff' }); await restyle('week'); })()`);
      expect(before === 0 && (await js(shadowPixels)) > 20 && await js('sane()'), `${kind} shadow on generated digits adds dark soft edges (${await js(shadowPixels)} pixels)`);
    }
    await js(`document.querySelector('#inspector select option[value="soft"]') !== null`);
    expect(await js(`[...document.querySelectorAll('#inspector label')].some((l) => l.textContent.startsWith('Shadow'))`), 'the picture panel offers a shadow');
    await js(`(async()=>{ Object.assign(styleFor('week'), { shadow: 'none' }); await restyle('week'); })()`);
    expect(await js(shadowPixels) === 0, 'and can switch it off again');
  }
  // changing a number's alignment leaves its box where it is
  await menu('Steps number');
  const held = await js(`(()=>{ const n = els.find((e) => e.kind === 'number'); selection.clear(); selection.add(n.id); refresh(); return [n.x, n.y, n.align]; })()`);
  for (const align of ['0', '1']) {
    await js(`(()=>{ const s = [...document.querySelectorAll('#inspector label')].find((l) => l.textContent.startsWith('Align')).querySelector('select'); s.value = '${align}'; s.dispatchEvent(new Event('change')); })()`);
    expect(await js(`(()=>{ const n = els.find((e) => e.kind === 'number'); return n.align === ${align} && n.x === ${held[0]} && n.y === ${held[1]}; })()`), `number stays put when aligned ${align === '0' ? 'left' : 'centre'}`);
  }
  while (await js(`els.some((e) => e.kind === 'number')`)) await key('z', 'KeyZ', 2, 90);
  await js(`selection.clear(); selection.add(els.find((e)=>e.source===52 && e.kind==='digit').id); refresh()`);
  // delete
  await key('Delete', 'Delete', 0, 46);
  expect(await js(`!els.some((e)=>e.source===52) && els.length === 13`), 'Delete key removes the selected element');
  await js(`selection.clear(); selection.add(els.find((e)=>e.name==='Background').id); refresh()`);
  await key('Delete', 'Delete', 0, 46);
  expect(await js(`els.some((e)=>e.name==='Background')`), 'background cannot be deleted by accident');
  await js(`selection.clear(); selection.add(els.find((e)=>e.name==='Steps widget').id); refresh()`);
  await key('Delete', 'Delete', 0, 46);
  expect(await js(`els.length === 10 && sane() && !els.some((e)=>e.name==='Steps widget')`), 'deleting a widget removes its contents');
  await key('z', 'KeyZ', 2, 90);
  // AOD
  await js(`document.querySelector('#modeAod').click()`);
  expect(await js('shown().length === 0 && litShare() === 0'), 'AOD starts empty and black');
  await js('copyTimeToAod()'); await sleep(200);
  expect(await js(`shown().length === 4 && shown().every((e)=>e.ambient===1) && sane()`), 'time copied to AOD');
  expect(await js(`els.filter((e)=>e.kind==='digit' && e.ambient===1).every((e)=>e.digits.every((i)=>i>=face.images.length))`), 'AOD uses its own dimmed pictures');
  await menu('Date'); await menu('Battery %'); await menu('Battery bar');
  const lit = await js('litShare()');
  expect(lit > 0 && lit < 100, `AOD lit share ${lit.toFixed(1)}%`);
  expect(await js(`![...document.querySelectorAll('#add option')].some((o)=>/Steps|Heart/.test(o.textContent))`), 'AOD menu hides values Huawei does not allow there');
  await js('selection.clear(); refresh()'); await shot('v2-2-aod');
  await js(`(async()=>{ Object.assign(styleFor('time'), {color:'#444444', w:36, h:60}); await restyle('time'); })()`);
  expect(await js(`sane() && els.filter((e)=>e.kind==='digit' && e.ambient!==1).every((e)=>doc.images[e.digits[0]].w===45 && doc.images[e.digits[0]]===face.images[e.digits[0]])`), 'restyling AOD digits leaves the normal screen alone');
  await js(`document.querySelector('#modeNormal').click()`);
  expect(await js(`shown().every((e)=>e.ambient!==1) && els.length > shown().length`), 'normal view hides AOD layers');
  const aodFile = await js(`(async()=>{const u=await buildFile(); let s=''; for(const v of u) s+=String.fromCharCode(v); return btoa(s)})()`);
  fs.writeFileSync(`${S}/v2-aod.hwt`, Buffer.from(aodFile, 'base64'));
  expect(await js(`(async()=>{const o=await HW.openHwt(await buildFile()); return o.entries.some((e)=>e.name==='preview/aod.jpg') && /<version>2\\.2\\./.test(new TextDecoder().decode(o.entries.find((e)=>e.name==='description.xml').data))})()`), 'AOD export has aod preview and version 2.2');
  // blank face
  await js(`dirty = false; startBlank()`); await sleep(500);
  expect(await js('els.length === 1 && !undoStack.length'), 'blank face');
  await menu('Time (hours and minutes)'); await menu('Date'); await menu('Weekday name'); await menu('Steps');
  await send('Page.setInterceptFileChooserDialog', { enabled: true });
  chooser = null; await js(`pickPicture()`, true); for (let i = 0; i < 30 && !chooser; i++) await sleep(100);
  if (chooser) { await send('DOM.setFileInputFiles', { backendNodeId: chooser.backendNodeId, files: [`${S}/bg.png`] });
    for (let i = 0; i < 60 && !(await js(`els.some((e)=>e.kind==='image' && e.name!=='Background')`)); i++) await sleep(250); }
  await send('Page.setInterceptFileChooserDialog', { enabled: false });
  expect(await js(`els.some((e)=>e.kind==='image' && e.name!=='Background') && sane()`), 'picture from a file');
  await key('Delete', 'Delete', 0, 46);
  await js('selection.clear(); refresh()'); await shot('v2-3-blank');
  const blank = await js(`(async()=>{const u=await buildFile(); let s=''; for(const v of u) s+=String.fromCharCode(v); return btoa(s)})()`);
  fs.writeFileSync(`${S}/v2-blank.hwt`, Buffer.from(blank, 'base64'));
  await setFile(`document.querySelector('#file')`, `${S}/v2-aod.hwt`);
  expect(await js('els.some((e)=>e.ambient===1) && sane()'), 'exported AOD face reopens in the editor');
  // every screen: a blank face with one of everything draws, exports and reopens
  const screens = await js(`Object.entries(HW.SCREENS).filter(([, v]) => !v.xml && !v.untested).map(([k]) => k)`);
  for (const code of screens) {
    await js(`(async()=>{ dirty = false; await startBlank('${code}'); })()`); await sleep(300);
    expect(await js(`SW === HW.SCREENS['${code}'].w && els.length === 1 && els[0].name === 'Background'`), `${code}: blank face has the right size`);
    for (const label of ['Time (hours and minutes)', 'Date number', 'Weekday name', 'Clock hands (hour, minute, second)', 'Battery arc', 'Steps arc', 'Minute bar', 'Heart rate']) await menu(label);
    expect(await js(`sane() && els.every((e) => e.kind === 'widget' || (e.x >= 0 && e.y >= 0 && e.x + e.w <= SW && e.y + e.h <= SH))`), `${code}: everything added stays on screen`);
    await js(`(()=>{ const a = els.find((e) => e.kind === 'arc'); selection.clear(); selection.add(a.id); refresh(); })()`);
    await key('ArrowRight', 'ArrowRight', 8, 39);
    expect(await js(`(()=>{ const a = els.find((e) => e.kind === 'arc'); return a.centre.x === a.x + a.w / 2 && a.x > (SW - a.w) / 2; })()`), `${code}: an arc keeps its centre when moved`);
    await key('z', 'KeyZ', 2, 90);
    if (await js('Boolean(screen.aod)')) { await js(`setMode(true); copyTimeToAod()`); await menu('Clock hands (hour, minute, second)'); expect(await js('sane() && litShare() > 0'), `${code}: AOD draws`); await js('setMode(false)'); }
    else expect(await js(`document.querySelector('#modeAod').disabled && els.every((e) => e.kind === 'widget' || e.ambientPath)`), `${code}: no AOD offered`);
    await js('selection.clear(); refresh()'); await shot(`screen-${code}`);
    expect(await js(`(async()=>{ const u = await buildFile(); const o = await HW.openHwt(u); const t = await createImageBitmap(new Blob([o.entries.find((e)=>e.name==='preview/cover.jpg').data]));
      return o.screen.code === '${code}' && HW.readElements(o.layout, o.images, o.screen).length === els.length && o.images[0].w === HW.SCREENS['${code}'].thumb[0] && t.width === HW.SCREENS['${code}'].cover[0]; })()`), `${code}: exports and reopens with matching previews`);
  }
  const xmlWatch = new URL('../official/devices/HWHD09.hwt', import.meta.url);
  if (fs.existsSync(xmlWatch)) { // a 466 watch face: binary plus XML
    await js('dirty = false');
    await setFile(`document.querySelector('#file')`, path.resolve(xmlWatch.pathname));
    expect(await js(`SW === 466 && Boolean(face.xmlFace) && els.length === 13`), '466 watch: opens');
    for (const label of ['Time (hours and minutes)', 'Weekday name', 'Clock hands (hour, minute, second)', 'Battery arc', 'Minute bar', 'Steps number']) await menu(label);
    await js('selection.clear(); refresh()'); await shot('screen-HWHD09');
    expect(await js(`(async()=>{ const o = await HW.openHwt(await buildFile()); return Boolean(o.xmlFace) && HW.readElements(o.layout, o.images, o.screen).length === els.length; })()`), '466 watch: exports and reopens, XML included');
  }
  // gallery face: a photo, cropped, with date, clock and one value
  await js(`dirty = false; document.querySelector('#galleryOpen').click()`); await js('Gallery.ready()');
  expect(await js(`Gallery.isOpen() && document.querySelector('#gExport').disabled`), 'gallery opens and waits for a picture');
  const field = async (id, value) => { await js(`(()=>{ const e = document.querySelector('${id}'); if (e.type === 'checkbox') e.checked = ${JSON.stringify(value)}; else e.value = ${JSON.stringify(value)}; e.dispatchEvent(new Event(e.type === 'range' ? 'input' : 'change')); })()`); await js('Gallery.ready()'); };
  {
    const { result } = await send('Runtime.evaluate', { expression: `document.querySelector('#gFile')` });
    await send('DOM.setFileInputFiles', { objectId: result.objectId, files: [`${S}/photo.png`] });
    for (let i = 0; i < 40 && (await js(`document.querySelector('#gExport').disabled`)); i++) await sleep(250);
  }
  expect(await js(`document.querySelector('#gName').value === 'photo'`), 'gallery takes the picture and names the face after it');
  await sleep(300); await shot('gallery-1');
  // page coordinates of a point given in watch pixels
  const spotOn = (x, y) => js(`(()=>{ const c = document.querySelector('#gView'), r = c.getBoundingClientRect(), d = HW.SCREENS[Gallery.opt.code];
    const z = Math.min((r.width - 24) / d.w, (r.height - 24) / d.h); return { x: r.left + (r.width - d.w * z) / 2 + ${x} * z, y: r.top + (r.height - d.h * z) / 2 + ${y} * z, z }; })()`);
  const swipe = async (x, y, dx, dy) => { const p = await spotOn(x, y); await mouse('mousePressed', p.x, p.y);
    for (let i = 1; i <= 8; i++) await mouse('mouseMoved', p.x + dx * p.z * i / 8, p.y + dy * p.z * i / 8);
    await mouse('mouseReleased', p.x + dx * p.z, p.y + dy * p.z); await sleep(150); };
  await swipe(20, 20, 60, 0);
  expect(await js(`Gallery.crop.x < 0.45 && Gallery.opt.place === 'middle'`), 'dragging the picture crops it and leaves the clock');
  await swipe(20, 20, 4000, 4000);
  expect(await js('Math.abs(Gallery.crop.x - (194 / 2) / (368 / 600) / 800) < 0.001 && Gallery.crop.y === 0.5'), 'the picture cannot be dragged off the screen');
  await field('#gZoom', '2');
  expect(await js('Gallery.crop.zoom === 2'), 'zoom slider');
  const before = await js('({ ...Gallery.arrange().box, cx: Gallery.crop.x })');
  await swipe(97, before.y + before.h / 2, 0, -50);
  expect(await js(`Gallery.arrange().box.y < ${before.y} - 40 && Gallery.crop.x === ${before.cx}`), 'dragging the clock moves the whole block only');
  for (const [place, test] of [['top', 'b.y === 18'], ['bottom', 'b.y + b.h === 368 - 18'], ['middle', 'Math.abs(b.y + b.h / 2 - 184) <= 1']]) {
    await js(`document.querySelector('[data-place="${place}"]').click()`);
    expect(await js(`(()=>{ const b = Gallery.arrange().box; return ${test} && Math.abs(b.x + b.w / 2 - 97) <= 1; })()`), `position button ${place}`);
  }
  await field('#gColour', '#ffcc00'); await field('#gFont', 'serif'); await field('#gDate', false); await field('#gWidget', '');
  expect(await js('Gallery.arrange().items.length === 5'), 'date and widget can be switched off');
  await field('#gDate', true); await field('#gWidget', '0');
  expect(await js('Gallery.arrange().items.length === 10'), 'and on again');
  await shot('gallery-2');
  // sizing, with every kind of control
  await field('#gDevice', 'HWHD07'); await field('#gWidget', '9'); await field('#gZoom', '1.5');
  const box = () => js('({ ...Gallery.arrange().box, size: Gallery.size(), zoom: Gallery.crop.zoom, cx: Gallery.crop.x, cy: Gallery.crop.y })');
  const ready = async () => { await sleep(100); await js('Gallery.ready()'); await sleep(100); };
  await js(`document.querySelector('[data-place="middle"]').click()`);
  const normal = await box();
  await field('#gSize', '0.6'); let now = await box();
  expect(now.w < normal.w * 0.7 && now.h < normal.h * 0.7 && Math.abs(now.y + now.h / 2 - 184) <= 1 && (await js(`document.querySelector('#gSizeText').textContent`)) === '60%', `size slider shrinks the whole block (${normal.w}x${normal.h} to ${now.w}x${now.h})`);
  await field('#gSize', '3'); now = await box();
  expect(now.w > normal.w && now.x >= 0 && now.x + now.w <= 194 && now.y >= 0 && now.y + now.h <= 368, `largest one-line size fits the screen (${now.w}x${now.h}, ${Math.round(now.size * 100)}%)`);
  const oneLine = now.size;
  await field('#gStacked', true); await field('#gSize', '3'); now = await box();
  expect(now.size > oneLine * 1.3 && now.x + now.w <= 194 && now.y >= 10 && now.y + now.h <= 358 && await js('Gallery.arrange().items.length === 9'), `two lines can be bigger (${Math.round(now.size * 100)}%)`);
  await shot('gallery-6-stacked');
  await field('#gStacked', false); await field('#gSize', '1');
  await js(`document.querySelector('#gSmaller').click()`); await ready();
  expect(Math.abs((await box()).size - 0.95) < 0.001, 'minus button');
  await js(`document.querySelector('#gBigger').click()`); await ready();
  expect(Math.abs((await box()).size - 1) < 0.001, 'plus button');
  const wheel = async (x, y, deltaY, modifiers = 0) => { const p = await spotOn(x, y); await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: p.x, y: p.y, deltaX: 0, deltaY, modifiers }); await ready(); };
  let was = await box(); await wheel(97, was.y + was.h / 2, 100); now = await box();
  expect(now.size < was.size && now.zoom === was.zoom, 'wheel over the clock resizes it');
  was = now; await wheel(20, 20, -100); now = await box();
  expect(now.zoom > was.zoom && now.size === was.size, 'wheel over the picture zooms it');
  was = now; await wheel(20, 20, 8, 2); now = await box();
  expect(now.zoom < was.zoom * 0.95, 'touchpad pinch (Ctrl + wheel) zooms');
  await field('#gSize', '1'); was = await box();
  await swipe(was.x + was.w, was.y + was.h, -35, -35); await ready(); now = await box();
  expect(now.size < 0.8 && now.cx === was.cx && now.cy === was.cy, `pulling the corner resizes (${Math.round(now.size * 100)}%)`);
  await js('document.activeElement.blur()'); was = now;
  await key('ArrowDown', 'ArrowDown', 0, 40); await key('ArrowRight', 'ArrowRight', 8, 39); now = await box();
  expect(now.y === was.y + 1 && now.x === Math.min(was.x + 10, 194 - was.w), 'arrow keys move the clock');
  await key('-', 'Minus', 0, 189); await ready();
  expect((await box()).size < now.size, 'minus key resizes');
  await field('#gX', '3'); await field('#gY', '7'); await js(`document.querySelector('#gX').dispatchEvent(new Event('input')); document.querySelector('#gY').dispatchEvent(new Event('input'))`); now = await box();
  expect(now.x === 3 && now.y === 7, 'position sliders');
  const input = async (id, value) => { await js(`(()=>{ const e = document.querySelector('${id}'); e.value = '${value}'; e.dispatchEvent(new Event('input')); })()`); await sleep(100); };
  await input('#gPX', 0); const leftEnd = await box(); await input('#gPX', 1000); await input('#gPY', 0); now = await box();
  expect(now.cx > leftEnd.cx + 0.2 && now.cy < 0.5, 'picture sliders');
  await input('#gX', 0); await input('#gY', 0); await field('#gSize', '1'); await js(`document.querySelector('[data-place="middle"]').click()`);
  // file size: smaller settings give smaller files, and the figure shown is close to the truth
  await field('#gDevice', 'HWHD07'); await field('#gWidget', '9'); await field('#gSize', '1');
  const sizes = {};
  for (const quality of ['best', 'balanced', 'small', 'poster', 'tiny']) {
    await js(`document.querySelector('[data-quality="${quality}"]').click()`);
    for (let i = 0; i < 40 && !(await js(`document.querySelector('#gBytes').textContent.startsWith('About')`)); i++) await sleep(100);
    const shown = await js(`Number(/About (\\d+) KB/.exec(document.querySelector('#gBytes').textContent)?.[1])`);
    const real = await js(`(async()=>{ dirty = false; await Gallery.create(); const o = await HW.openHwt(await buildFile()); return o.originalBin.length / 1024; })()`);
    sizes[quality] = real;
    expect(Math.abs(shown - real) <= real * 0.05 + 2, `${quality}: says ${shown} KB, the file for the watch is ${real.toFixed(0)} KB`);
  }
  expect(sizes.small <= sizes.balanced && sizes.balanced < sizes.best * 0.85 && sizes.tiny <= sizes.poster + 1, 'smaller settings give smaller files');
  const preview = `(async()=>{ dirty = false; await Gallery.create(); const o = await HW.openHwt(await buildFile()); const p = HW.toRGBA(o.images[0]); let lit = 0; for (let i = 0; i < p.length; i += 4) lit += p[i] | p[i + 1] | p[i + 2] ? 1 : 0; return { lit, packed: HW.packedSize(o.images[0]), size: o.originalBin.length / 1024 }; })()`;
  const withPreview = await js(preview);
  await js(`document.querySelector('#gBlank').click()`); await sleep(500);
  const shownBlank = await js(`Number(/About (\\d+) KB/.exec(document.querySelector('#gBytes').textContent)?.[1])`), emptied = await js(preview);
  expect(withPreview.lit > 1000 && emptied.lit === 0 && emptied.packed < 100 && emptied.size < withPreview.size && Math.abs(shownBlank - emptied.size) <= emptied.size * 0.05 + 2, `blank preview: ${withPreview.size.toFixed(0)} KB to ${emptied.size.toFixed(0)} KB, says ${shownBlank}`);
  await js(`document.querySelector('#gEdit').click()`); await sleep(700);
  expect(await js(`(()=>{ const box = [...document.querySelectorAll('#inspector label')].find((l) => /Blank preview/.test(l.textContent))?.querySelector('input'); selection.clear(); refresh(); return true; })()`) && await js(`[...document.querySelectorAll('#inspector label')].find((l) => /Blank preview/.test(l.textContent)).querySelector('input').checked`), 'the editor shows the same blank-preview choice');
  await js(`[...document.querySelectorAll('#inspector label')].find((l) => /Blank preview/.test(l.textContent)).querySelector('input').click()`);
  await js(`dirty = false; document.querySelector('#galleryOpen').click()`); await js('Gallery.ready()');
  expect(await js(`!blankPreview && !document.querySelector('#gBlank').checked`), 'switching it off in the editor shows in the gallery');
  const boxes = `[...document.querySelectorAll('input[type=checkbox]')].filter((b) => b.offsetParent).map((b) => Math.round(b.getBoundingClientRect().width))`;
  expect(await js(`(()=>{ const w = ${boxes}; return w.length >= 3 && w.every((v) => v >= 12); })()`), 'every tick box is visible ' + JSON.stringify(await js(boxes)));
  await js(`document.querySelector('[data-quality="balanced"]').click()`);
  // every setting has its own little preview with its size
  const tileSizes = `[...document.querySelectorAll('#gTiles button')].map((b) => Number(/(\\d+) KB/.exec(b.querySelector('small').textContent)?.[1]))`;
  await sleep(800); // the tiles refresh once things have been still for a moment
  for (let i = 0; i < 60 && !(await js(`${tileSizes}.every((v) => v > 0)`)); i++) await sleep(100);
  const onTiles = await js(tileSizes);
  expect(onTiles.length === 5 && ['best', 'balanced', 'small', 'poster', 'tiny'].every((q, i) => Math.abs(onTiles[i] - sizes[q]) <= sizes[q] * 0.05 + 2), `five previews with sizes ${onTiles.join(', ')}`);
  expect(await js(`new Set([...document.querySelectorAll('#gTiles canvas')].map((c) => c.toDataURL())).size >= 3 && document.querySelector('[data-quality="balanced"]').classList.contains('on')`), 'the previews differ and the chosen one is marked');
  await js(`document.querySelector('[data-quality="tiny"]').click(); document.querySelector('#gCompare').click()`); await sleep(500);
  const half = `(()=>{ const c = document.querySelector('#cView'), [x, y, z] = document.querySelector('#compare').dataset.shown.split(',').map(Number), r = c.getBoundingClientRect(), k = c.width / r.width, g = c.getContext('2d');
    const colours = (from, to) => { const seen = new Set(); for (let px = from; px < to; px += 3) for (let py = 5; py < 60; py += 3) seen.add(g.getImageData(Math.round((x + px * z) * k), Math.round((y + py * z) * k), 1, 1).data.slice(0, 3).join()); return seen.size; };
    return { left: colours(30, 80), right: colours(115, 165), name: document.querySelector('#cName').textContent }; })()`;
  const sides = await js(half);
  expect(sides.right <= 3 && sides.left > sides.right * 3 && /^3 colours · \d+ KB$/.test(sides.name), `compare: full colour left (${sides.left}), stored right (${sides.right}), "${sides.name}"`);
  await shot('gallery-7-compare');
  { const r = await js(`(()=>{ const r = document.querySelector('#cView').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await mouse('mousePressed', r.x, r.y); await mouse('mouseMoved', r.x + 600, r.y); await mouse('mouseReleased', r.x + 600, r.y); await sleep(200); }
  expect(await js(`document.querySelector('#cLine').value === '100'`) && (await js(half)).right > 3, 'dragging moves the line');
  await js(`document.querySelector('[data-compare="balanced"]').click()`); await sleep(500);
  expect(await js(`Gallery.opt.quality === 'balanced' && document.querySelector('#cName').textContent.startsWith('Balanced')`), 'settings can be switched while comparing');
  await key('Escape', 'Escape', 0, 27);
  expect(await js(`document.querySelector('#compare').hidden && Gallery.isOpen()`), 'Escape closes the comparison only');
  // shadows and a shadow or blur behind the clock
  const choose = async (id, value) => { await js(`(()=>{ const e = document.querySelector('${id}'); e.value = '${value}'; e.dispatchEvent(new Event(e.type === 'range' ? 'input' : 'change')); })()`); await js('Gallery.ready()'); await sleep(450); };
  const face = () => js(`(async()=>{ dirty = false; await Gallery.create(); const o = await HW.openHwt(await buildFile()), list = HW.readElements(o.layout, o.images, o.screen);
    const d = Gallery.arrange(), dark = (m) => { const p = HW.toRGBA(m); let n = 0; for (let i = 0; i < p.length; i += 4) n += p[i + 3] > 20 && p[i + 3] < 235 && p[i] < 40 ? 1 : 0; return n; };
    const bg = list.find((e) => e.name === 'Background'), px = HW.toRGBA(o.images[bg.image]), b = d.box, inside = [], outside = [];
    for (let y = 0; y < 368; y += 3) for (let x = 0; x < 194; x += 3) { const v = px[(y * 194 + x) * 4] + px[(y * 194 + x) * 4 + 1] + px[(y * 194 + x) * 4 + 2]; (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h ? inside : outside).push(v); }
    const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
    const digits = list.filter((e) => e.kind === 'digit');
    return { bleed: d.bleed, box: b, darkEdges: o.images.reduce((n, m) => n + (m.fmt === HW.ARGB8888 && m.w > 1 ? dark(m) : 0), 0), inside: mean(inside), outside: mean(outside),
      onScreen: list.every((e) => e.kind === 'widget' || (e.x >= 0 && e.y >= 0 && e.x + e.w <= HW.SCREENS[o.screen.code].w && e.y + e.h <= HW.SCREENS[o.screen.code].h)), aligned: digits.every((e) => d.items.some((i) => i.source === e.source && e.x === i.x - i.bleed && e.y === i.y - i.bleed)) }; })()`);
  await choose('#gDevice', 'HWHD07'); await choose('#gWidget', '9');
  await js(`document.querySelector('[data-place="middle"]').click()`); await choose('#gSize', '1');
  const plain = await face();
  expect(plain.bleed === 0 && plain.darkEdges === 0, 'no shadow: pictures have no margin');
  await choose('#gShadow', 'soft'); const soft = await face();
  expect(soft.bleed > 0 && soft.darkEdges > 100 && soft.box.w === plain.box.w && soft.onScreen && soft.aligned, `soft shadow: ${soft.darkEdges} shadow pixels, margin ${soft.bleed}, clock keeps its width (${plain.box.w} to ${soft.box.w}), pictures sit under their letters`);
  await choose('#gShadow', 'hard'); const hard = await face();
  expect(hard.bleed > 0 && hard.darkEdges > 100 && hard.onScreen && hard.aligned, 'hard shadow');
  await js(`document.querySelector('[data-place="top"]').click()`); const top = await face();
  expect(top.onScreen && top.box.y >= top.bleed, 'with a shadow, pictures stay on the screen at the top');
  await js(`document.querySelector('[data-place="bottom"]').click()`); const low = await face();
  expect(low.onScreen, 'and at the bottom'); await js(`document.querySelector('[data-place="middle"]').click()`);
  await choose('#gShadow', 'none');
  expect(await js(`document.querySelector('#gStrength').disabled`), 'strength is off while nothing is behind the clock');
  await choose('#gBackdrop', 'dim'); const dim = await face();
  expect(!(await js(`document.querySelector('#gStrength').disabled`)) && dim.inside < plain.inside * 0.8 && Math.abs(dim.outside - plain.outside) < plain.outside * 0.12, `gradient shadow darkens the clock area (${Math.round(plain.inside)} to ${Math.round(dim.inside)}) and leaves the far parts`);
  await choose('#gStrength', '100'); const strong = await face();
  expect(strong.inside < dim.inside, 'a stronger setting is darker');
  await choose('#gBackdrop', 'blur'); await choose('#gStrength', '60');
  const blurred = await face();
  expect(blurred.onScreen && blurred.inside > 0, 'blur behind the clock exports');
  await shot('gallery-10-blur');
  const deviceCodes = await js(`[...document.querySelector('#gDevice').options].map((o) => o.value)`);
  for (const code of deviceCodes) for (const [shadow, backdrop] of [['soft', 'dim'], ['hard', 'blur']]) {
    await choose('#gDevice', code); await choose('#gShadow', shadow); await choose('#gBackdrop', backdrop);
    const f = await face();
    expect(f.onScreen && f.aligned, `${code}: ${shadow} shadow with ${backdrop} behind the clock stays on screen`);
  }
  await choose('#gDevice', 'HWHD07'); await choose('#gShadow', 'none'); await choose('#gBackdrop', 'none'); await js(`document.querySelector('[data-place="middle"]').click()`);
  const inside = `(()=>{ const d = HW.SCREENS[Gallery.opt.code]; return Gallery.arrange().items.every((i) => i.x >= 0 && i.y >= 0 && i.x + i.w <= d.w && i.y + i.h <= d.h); })()`;
  const codes = await js(`[...document.querySelector('#gDevice').options].map((o) => o.value)`);
  for (const code of codes) for (const [size, stacked] of [['0.4', false], ['3', false], ['3', true]]) {
    await field('#gDevice', code); await field('#gStacked', stacked); await field('#gWidget', '0'); await field('#gSize', size);
    expect(await js(`(async()=>{ dirty = false; await Gallery.create(); const o = await HW.openHwt(await buildFile()); return o.screen.code === '${code}' && HW.readElements(o.layout, o.images, o.screen).length >= 10; })()`) && await js(inside),
      `gallery ${code}, size ${size}${stacked ? ', two lines' : ''}: ${await js('Math.round(Gallery.size() * 100)')}%, on screen and exports`);
    expect(await js(`(()=>{ const d = HW.SCREENS['${code}']; return !d.round || Gallery.arrange().items.every((i) => [i.x, i.x + i.w].every((x) => [i.y, i.y + i.h].every((y) => Math.hypot(x - d.w / 2, y - d.h / 2) <= d.w / 2 + 1))); })()`), `gallery ${code}, size ${size}: nothing cut off by a round screen`);
  }
  await field('#gStacked', false); await field('#gSize', '1');
  for (const code of codes) for (const widget of ['9', '0', '2', '1']) {
    await field('#gDevice', code); await field('#gWidget', widget);
    const source = Number(widget);
    const result = await js(`(async()=>{ dirty = false; if (!(await Gallery.create())) return 'not made';
      const o = await HW.openHwt(await buildFile()), list = HW.readElements(o.layout, o.images, o.screen);
      const digits = list.filter((e) => e.kind === 'digit').map((e) => e.source).sort((a, b) => a - b).join();
      if (o.screen.code !== '${code}') return 'screen ' + o.screen.code;
      if (digits !== '52,59,60,61,62,70,71') return 'digits ' + digits;
      const n = list.find((e) => e.kind === 'number');
      if (!n || n.source !== ${source} || !n.parent) return 'widget';
      const shown = Gallery.arrange().items.find((i) => i.kind === 'number');
      if (n.x !== shown.x || n.y !== shown.y || n.align !== 1 || n.anchor.x !== Math.floor(shown.w / 2) || n.anchor.y !== Math.floor(shown.h / 2)) return 'number misplaced ' + [n.x, n.y, shown.x, shown.y];
      if (!list.every((e) => e.kind !== 'digit' || e.digits.every((i) => o.images[i] && o.images[i].w > 1))) return 'missing picture';
      const bg = list.find((e) => e.name === 'Background');
      if (!bg || o.images[bg.image].fmt !== (HW.SCREENS['${code}'].rgb565 ? HW.RGB565 : HW.ARGB8888)) return 'background';
      const px = HW.toRGBA(o.images[bg.image]); if (!(px[0] + px[1] > 80)) return 'black background';
      return 'ok ' + Math.round(o.images.reduce((s, m) => s + m.raw.length, 0) / 1024); })()`);
    expect(String(result).startsWith('ok') && await js(inside), `gallery ${code}, widget ${widget}: exports and reopens (${result} KB of pictures)`);
  }
  await field('#gDevice', 'HWHD07'); await field('#gWidget', '9'); await field('#gColour', '#ffffff'); await field('#gFont', 'sans-serif');
  await js(`dirty = false; document.querySelector('[data-place="middle"]').click()`);
  await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: S }).catch(() => send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: S }));
  fs.rmSync(`${S}/photo.hwt`, { force: true });
  await js(`document.querySelector('#gExport').click()`); for (let i = 0; i < 40 && !fs.existsSync(`${S}/photo.hwt`); i++) await sleep(250);
  expect(fs.existsSync(`${S}/photo.hwt`) && await js(`document.querySelector('#toast').textContent.startsWith('Saved photo.hwt') && Gallery.isOpen()`), 'gallery Export downloads the face');
  await js(`document.querySelector('#gEdit').click()`); await sleep(800);
  expect(await js(`!Gallery.isOpen() && els.some((e) => e.kind === 'number') && sane()`), 'gallery face opens in the editor');
  await js('selection.clear(); refresh()'); await shot('gallery-3-editor');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await js(`document.querySelector('#galleryOpen').click()`); await sleep(500);
  expect(await js(`[...document.querySelectorAll('#gallery input[type=checkbox]')].every((b) => b.getBoundingClientRect().width >= 16)`), 'tick boxes are visible on a phone');
  expect(await js(`(()=>{ const t = [...document.querySelectorAll('#gTiles button')].map((b) => b.getBoundingClientRect()); return t.every((r) => r.width >= 90 && r.left >= 0 && r.right <= 390 && r.height > 100); })()`), 'the previews fit a phone, three to a row');
  await js(`document.querySelector('#gTiles').scrollIntoView()`); await sleep(1500); await shot('gallery-8-phone-tiles');
  await js(`document.querySelector('#gCompare').click()`); await sleep(500); await shot('gallery-9-phone-compare');
  expect(await js(`(()=>{ const c = document.querySelector('#compare'); return c.scrollWidth <= 390 && document.querySelector('#cView').getBoundingClientRect().height > 400 && document.querySelector('#cClose').getBoundingClientRect().bottom < 844; })()`), 'comparing fits a phone');
  await js(`document.querySelector('#cClose').click(); document.querySelector('#gallery').scrollTop = 0`); await sleep(300);
  expect(await js(`(()=>{ const g = document.querySelector('#gallery'); return g.scrollWidth <= 390 && document.querySelector('#gView').getBoundingClientRect().height >= 300; })()`), 'gallery fits a phone');
  await shot('gallery-4-phone'); await js(`document.querySelector('#gallery').scrollTop = 9999`); await sleep(300); await shot('gallery-5-phone-bottom');
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await js(`document.querySelector('#gallery').scrollTop = 0`); await sleep(300);
  {
    await js(`document.querySelector('[data-place="bottom"]').click()`);
    const p = await spotOn(97, 40), q = await spotOn(97, 120);
    const zoom = await js('Gallery.crop.zoom');
    const touches = (type, spread) => send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: p.x, y: p.y - spread, id: 1 }, { x: q.x, y: q.y + spread, id: 2 }] });
    await touches('touchStart', 0); for (let i = 1; i <= 6; i++) await touches('touchMove', i * 12); await touches('touchEnd'); await sleep(300);
    expect(await js(`Gallery.crop.zoom > ${zoom} * 1.2`), 'two fingers zoom the picture');
    await js(`document.querySelector('[data-place="middle"]').click()`);
    const size = await js('Gallery.size()'), z = await js('Gallery.crop.zoom'), b = await js('({ ...Gallery.arrange().box })');
    const a = await spotOn(b.x + 30, b.y + b.h / 2), c = await spotOn(b.x + b.w - 30, b.y + b.h / 2);
    const squeeze = (type, by) => send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: a.x + by, y: a.y, id: 1 }, { x: c.x - by, y: c.y, id: 2 }] });
    await squeeze('touchStart', 0); for (let i = 1; i <= 6; i++) await squeeze('touchMove', i * 4); await squeeze('touchEnd'); await sleep(300); await js('Gallery.ready()');
    expect(await js(`Gallery.size() < ${size} * 0.85 && Gallery.crop.zoom === ${z}`), 'pinching the clock resizes it');
    // two fingers on the editor canvas
    await js(`Gallery.close(); window.scrollTo(0, 0); zoomFit()`); await sleep(400);
    const r = await js(`(()=>{ const r = canvas.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, z: view.zoom, n: undoStack.length, at: els.map((e) => e.x + ',' + e.y).join() }; })()`);
    const spread = (type, by) => send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x: r.x, y: r.y - 50 - by, id: 1 }, { x: r.x, y: r.y + 50 + by, id: 2 }] });
    await spread('touchStart', 0); for (let i = 1; i <= 6; i++) await spread('touchMove', i * 10); await spread('touchEnd'); await sleep(300);
    expect(await js(`view.zoom > ${r.z} * 1.5 && undoStack.length === ${r.n} && els.map((e) => e.x + ',' + e.y).join() === '${r.at}' && !drag`), 'two fingers zoom the editor without moving anything');
  }
  expect(problems.length === 0, 'no console errors ' + problems.join(' | '));
} catch (e) { console.error(e); process.exitCode = 1; }
finally { chrome.kill(); }
