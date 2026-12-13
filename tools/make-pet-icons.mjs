#!/usr/bin/env node
// 第五關寵物的圖示（對決畫面、寵物選單、物品欄）：把 15 隻的 3D 模型算繪成一張圖 tex/pets5-icons.webp
// （照 PETS5 的順序 5 × 3 格、每格 128×128、深色底；pets5.js 的 petIm5 用 background-position 取其中一格）
//
//   node tools/make-pet-icons.mjs
//
// 用無頭瀏覽器打開 ?model=pet_fox，呼叫 Renderer.petSheet()（render3d.js 的 petSheet5）。改了寵物的模型要重跑。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
async function loadPlaywright() {
  try { return await import('playwright'); } catch { /* 專案裡沒有 */ }
  try { return await import(pathToFileURL(path.join(execSync('npm root -g', { encoding: 'utf8' }).trim(), 'playwright', 'index.mjs')).href); }
  catch { console.error('找不到 Playwright，請先安裝：npm i -g playwright && npx playwright install chromium'); process.exit(2); }
}
const { chromium } = await loadPlaywright();
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403).end(); return; }
  fs.readFile(file, (err, data) => { if (err) { res.writeHead(404).end(); return; } res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' }); res.end(data); });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.goto(`http://127.0.0.1:${server.address().port}/?model=pet_fox`, { waitUntil: 'load' });
await page.waitForFunction(() => window.Renderer && Renderer.petSheet && document.querySelector('.model-stage'), null, { timeout: 60000 });
const url = await page.evaluate(() => Renderer.petSheet(128));
await browser.close();
server.close();
if (errors.length || !url) { console.error('頁面出錯：', errors.join('\n') || '畫不出來（WebGL）'); process.exit(1); }
const buf = Buffer.from(url.split(',')[1], 'base64'), out = path.join(ROOT, 'tex', 'pets5-icons.webp');
fs.writeFileSync(out, buf);
console.log(`tex/pets5-icons.webp　640×384　${Math.round(buf.length / 1024)} KB`);
if (!fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8').includes('./tex/pets5-icons.webp')) console.log('⚠ sw.js 的 ASSETS 裡沒有 ./tex/pets5-icons.webp');
