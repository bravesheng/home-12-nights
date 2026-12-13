#!/usr/bin/env node
// 第五關寵物的模型截圖（給設計師看、檢查模型用）：
//
//   node tools/pet-shots.mjs fox deer        每一隻一張六格的圖（正面、斜前、側面、斜後、俯視、走路中）→ playtest-out/pets/<動物>.png
//   node tools/pet-shots.mjs fox --a=1.57 --el=0.1 --k=0.5 --walk --t=2.5
//                                            一張大的：a 鏡頭繞到哪（0 正面、1.57 是牠的左側 +x）、el 仰角、k 距離倍數（小是近）、
//                                            --walk 在走、--t 動畫時間（秒）→ playtest-out/pets/<動物>-a1.57-el0.1-k0.5.png
//   node tools/pet-shots.mjs                 15 隻都拍
//
// 用無頭瀏覽器打開 ?model=pet_<動物>（game.js 的 openModelView），也會印出網格數、三角形數、貼圖大小和頁面的錯誤。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ALL = ['hedgehog', 'frog', 'bird', 'fox', 'bat', 'pangolin', 'chameleon', 'jellyfin', 'alpaca', 'rabbit', 'crane', 'cat', 'turtle', 'deer', 'whale'];
const args = process.argv.slice(2), opt = {}, kinds = [];
for (const a of args) { const m = a.match(/^--(\w+)(?:=(.*))?$/); if (m) opt[m[1]] = m[2] === undefined ? true : m[2]; else kinds.push(a); }
for (const k of kinds) if (!ALL.includes(k)) { console.error(`沒有「${k}」這種動物。有：${ALL.join('、')}`); process.exit(2); }
if (!kinds.length) kinds.push(...ALL);

async function loadPlaywright() {
  try { return await import('playwright'); } catch { /* 專案裡沒有 */ }
  try { return await import(pathToFileURL(path.join(execSync('npm root -g', { encoding: 'utf8' }).trim(), 'playwright', 'index.mjs')).href); }
  catch { console.error('找不到 Playwright，請先安裝：npm i -g playwright && npx playwright install chromium'); process.exit(2); }
}
const { chromium } = await loadPlaywright();
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403).end(); return; }
  fs.readFile(file, (err, data) => { if (err) { res.writeHead(404).end(); return; } res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(data); });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/`;
const OUT = path.join(ROOT, 'playtest-out', 'pets');
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const single = ['a', 'el', 'k', 'walk', 't'].some(k => k in opt);
const VIEWS = [['正面', 0, 0.1, 0], ['斜前', 0.75, 0.2, 0], ['側面', Math.PI / 2, 0.06, 0], ['斜後', 2.5, 0.25, 0], ['俯視', 0.5, 1.0, 0], ['走路', 1.15, 0.12, 1]];
let bad = 0;
for (const k of kinds) {
  const page = await browser.newPage({ viewport: single ? { width: 1100, height: 900 } : { width: 760, height: 700 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/favicon|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.goto(BASE + '?model=pet_' + k, { waitUntil: 'load' });
  try { await page.waitForFunction(() => window.Renderer && Renderer.book && document.querySelector('.model-stage'), null, { timeout: 60000 }); }
  catch { console.error(`✗ ${k}：頁面沒有開起來\n` + errors.join('\n')); bad++; await page.close(); continue; }
  const stage = page.locator('.model-stage');
  const snap = async (a, el, kk, walk, t) => {
    await page.evaluate(v => Renderer.book.aim(v), { a, el, k: kk, walk: !!walk, t });
    await page.waitForTimeout(350);
    return stage.screenshot();
  };
  let file;
  if (single) {
    const a = +(opt.a ?? 0.75), el = +(opt.el ?? 0.15), kk = +(opt.k ?? 1);
    file = path.join(OUT, `${k}-a${a}-el${el}-k${kk}${opt.walk ? '-walk' : ''}${opt.t ? '-t' + opt.t : ''}.png`);
    fs.writeFileSync(file, await snap(a, el, kk, opt.walk, +(opt.t ?? 1.3)));
  } else {
    const shots = [];
    for (const [name, a, el, walk] of VIEWS) shots.push([name, (await snap(a, el, 1, walk, walk ? 2.2 : 1.3)).toString('base64')]);
    const sheet = await browser.newPage({ viewport: { width: 1500, height: 940 } });
    await sheet.setContent(`<body style="margin:0;background:#111;display:grid;grid-template-columns:repeat(3,500px);font:16px sans-serif;color:#fff">${shots.map(([n, b]) => `<div style="position:relative;height:470px;overflow:hidden"><img src="data:image/png;base64,${b}" style="width:500px;height:470px;object-fit:cover"><span style="position:absolute;left:6px;top:4px;background:#000a;padding:1px 6px">${k}　${n}</span></div>`).join('')}</body>`);
    file = path.join(OUT, k + '.png');
    await sheet.screenshot({ path: file });
    await sheet.close();
  }
  const st = await page.evaluate(kk => { try { return Renderer.pet(kk); } catch (e) { return { err: String(e && e.stack || e) }; } }, k);
  const over = st.err || st.meshes > 16 || st.tris > 16000 || st.tex > 512;
  console.log(`${errors.length || over ? '✗' : '✓'} ${k}　網格 ${st.meshes}（上限 16）　三角形 ${st.tris}（上限 16000）　貼圖 ${st.tex}（上限 512）　大小 ${st.size}　最低點 y=${st.minY}　動作 ${st.anim ? '有' : '沒有'}　→ ${path.relative(ROOT, file)}`);
  if (st.err) console.log(st.err);
  if (errors.length) { console.log('  頁面的錯誤：\n  ' + [...new Set(errors)].join('\n  ')); }
  if (errors.length || over) bad++;
  await page.close();
}
await browser.close();
server.close();
process.exit(bad ? 1 : 0);
