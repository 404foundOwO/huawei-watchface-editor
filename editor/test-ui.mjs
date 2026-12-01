// usage: node test-ui.mjs WORKDIR EXAMPLE.hwt   (drives the editor in headless Chromium; WORKDIR gets screenshots)
// The checks expect an example face with the layout of the one this was developed with (13 elements).
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import zlib from 'node:zlib';
const [S, hwt] = process.argv.slice(2);
fs.mkdirSync(S, { recursive: true });
{ // a small test picture: 60 x 90, one colour
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(data.length + 12);
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(zlib.crc32(body), data.length + 8); return out; };
  const head = Buffer.alloc(13); head.writeUInt32BE(60, 0); head.writeUInt32BE(90, 4); head.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.concat(Array.from({ length: 90 }, () => Buffer.from([0, ...Array(60).fill([40, 90, 200]).flat()])));
  fs.writeFileSync(`${S}/bg.png`, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]));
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
  await send('DOM.setFileInputFiles', { objectId: result.objectId, files: [path] });
  await sleep(700);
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
  if (chooser) { await send('DOM.setFileInputFiles', { backendNodeId: chooser.backendNodeId, files: [`${S}/bg.png`] }); await sleep(800); }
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
  expect(problems.length === 0, 'no console errors ' + problems.join(' | '));
} catch (e) { console.error(e); process.exitCode = 1; }
finally { chrome.kill(); }
