#!/usr/bin/env node
// 自動試玩測試：用無頭 Chromium 開遊戲跑幾個情境，截圖並檢查有沒有錯誤
// 用法：node tools/playtest.mjs [截圖資料夾，預設 playtest-out]
// 只跑某幾個情境：PT_ONLY=w3,w3cold node tools/playtest.mjs（情境名稱是 scenario() 的第一個參數）
// 需要 Node 18 以上和 Playwright（雲端 session 已內建；自己電腦上：npm i -g playwright && npx playwright install chromium）
// 有 JS 錯誤、檔案載入失敗或檢查沒過，結束代碼就不是 0
// 注意：無頭瀏覽器沒有 GPU，3D 用軟體算，FPS 很低，只能抓錯誤，看不出平板上順不順
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(process.argv[2] || path.join(ROOT, 'playtest-out'));
fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- 找 Playwright：先找專案裡的，找不到再找全域安裝的 ----------
async function loadPlaywright() {
  try { return await import('playwright'); } catch { /* 專案裡沒有 */ }
  try {
    const root = execSync('npm root -g', { encoding: 'utf8' }).trim();
    return await import(pathToFileURL(path.join(root, 'playwright', 'index.mjs')).href);
  } catch {
    console.error('找不到 Playwright，請先安裝：npm i -g playwright && npx playwright install chromium');
    process.exit(2);
  }
}
const { chromium } = await loadPlaywright();

// ---------- 小型靜態伺服器（不用另外裝東西） ----------
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.webmanifest': 'application/manifest+json', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml',
};
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p.endsWith('/')) p += 'index.html';
  const file = path.join(ROOT, p);
  if (!file.startsWith(ROOT + path.sep)) { res.writeHead(403).end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}/`;

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
});

// ---------- 共用工具 ----------
const results = [];
const ONLY = process.env.PT_ONLY ? process.env.PT_ONLY.split(',') : null;
async function scenario(name, title, ctxOpts, fn) {
  if (ONLY && !ONLY.includes(name)) return;
  const { limit = 120000, ...opts } = ctxOpts;   // limit：這個情境最多跑多久（預設 2 分鐘）
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...opts });
  const page = await ctx.newPage();
  const problems = [];
  // 同一個檔案載入失敗，瀏覽器會報好幾次（404、console、中斷），只記一次
  const failedUrls = new Set();
  const loadFail = (url, why) => {
    if (failedUrls.has(url)) return;
    failedUrls.add(url);
    problems.push(`載入失敗：${url.replace(BASE, '')}（${why}）`);
  };
  page.on('pageerror', e => problems.push('JS 錯誤：' + e.message));
  page.on('console', m => {
    if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) problems.push('console 錯誤：' + m.text());
  });
  page.on('response', r => { if (r.status() >= 400) loadFail(r.url(), r.status()); });
  // 換頁時還沒載完的圖被瀏覽器中斷（ERR_ABORTED）不算載入失敗：怪物的貼圖是要用時才載的，真的缺檔案會是上面的 404
  page.on('requestfailed', r => { const why = r.failure()?.errorText; if (why !== 'net::ERR_ABORTED') loadFail(r.url(), why); });
  const shot = label => page.screenshot({ path: path.join(OUT, `${name}-${label}.png`) });
  const check = (ok, msg) => { if (!ok) problems.push('檢查沒過：' + msg); };
  const t0 = Date.now();
  let fps = '';
  try {
    // 每個情境最多 2 分鐘（兩個分頁的 net 情境 4 分鐘），卡住就算失敗，不要整個測試停在那裡
    let timer;
    const stop = new Promise((_, rej) => { timer = setTimeout(() => rej(new Error(`超過 ${limit / 60000} 分鐘，卡住了`)), limit); });
    await Promise.race([fn({ page, ctx, shot, check }), stop]).finally(() => clearTimeout(timer));
    fps = await measureFps(page);
  } catch (e) {
    problems.push('執行失敗：' + e.message.split('\n')[0] + (process.env.PT_DEBUG ? '\n' + e.stack : ''));   // PT_DEBUG=1：連出錯的位置一起印
    await shot('crash').catch(() => {});
  }
  results.push({ name, title, problems, fps, secs: ((Date.now() - t0) / 1000).toFixed(0) });
  await ctx.close();
}
function measureFps(page) {
  return page.evaluate(() => new Promise(res => {
    let n = 0; const t0 = performance.now();
    const tick = () => { n++; performance.now() - t0 < 2000 ? requestAnimationFrame(tick) : res((n / 2).toFixed(1)); };
    requestAnimationFrame(tick);
  }));
}
// 遊戲狀態：game.js 是一般 script，頂層的 G、mode 在頁面上直接讀得到
const state = page => page.evaluate(() => ({
  mode, day: G?.day, phase: G?.phase, x: G?.p.x, y: G?.p.y, z: G?.p.z, flash: G?.p.flash,
  hud: !document.getElementById('hud').classList.contains('hidden'),
  label: document.getElementById('dayLabel').textContent,
  items: document.querySelectorAll('#hotbar > *').length,
}));
async function startFromMenu(page, world, diff, tap = false) {
  const press = sel => tap ? page.tap(sel) : page.click(sel);
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForSelector('#btnNew');
  await press('#btnNew');
  await press(`#worldPick .worldbtn.w${world}`);
  await press(`#diffPick .diffbtn.${diff}`);
  await page.waitForFunction(() => mode === 'play');
  await sleep(2000);
}
// 低 FPS 時遊戲時間走很慢（每幀最多 0.05 秒），直接把時間撥到天黑前一點點
// 跟朋友一起玩的情境：兩個分頁共用同一個軟體算繪，房主一開始畫第四、五世界，客人編譯材質就要一直排隊（電腦忙的時候一個按鈕要等半分鐘以上；真的平板是一人一台，不會這樣）。
// 所以客人先把標題畫面準備好（titleReady），房主才開世界；客人進場的時候房主的畫面先放慢成一秒一幀（slowHost(true)），進來之後才恢復
const slowable = async page => {
  await page.addInitScript(() => { const raf = window.requestAnimationFrame.bind(window); window.__slow = false; window.requestAnimationFrame = f => (window.__slow ? setTimeout(() => raf(f), 1000) : raf(f)); });
  return on => page.evaluate(v => { window.__slow = v; }, on);
};
const titleReady = async guest => {
  await guest.reload({ waitUntil: 'load' });
  await guest.waitForSelector('#btnFriends', { timeout: 60000 });
  await guest.evaluate(() => new Promise(r => { let n = 0; const f = () => (++n > 5 ? r() : requestAnimationFrame(f)); requestAnimationFrame(f); }));   // 標題的 3D 畫面真的畫出來了
};
// 不是從選難度的畫面進來的（破關走進下一關、派對大廳帶頭的人、試玩網址）：會先跳出「這一關要多長？」，按「開始」才玩
const closeLen = async (page, timeout = 30000) => {
  await page.waitForFunction(() => mode === 'modal' && document.getElementById('mTitle').textContent.includes('多長'), null, { timeout });
  await page.click('#mClose');
  await page.waitForFunction(() => mode === 'play', null, { timeout: 15000 });
};
const skipToDusk = page => page.evaluate(() => { if (G.phase === 'day') G.t = DAY_LEN - 0.3; });   // 已經天黑了就不跳：第二世界白天比晚上長，設下去會直接天亮
// 已經在天黑前幾秒（例如 ?night=2 從天黑前 3 秒開始）：直接撥到天黑前一瞬間，不用等低 FPS 慢慢走完
const skipToNight = page => page.evaluate(() => { if (G.phase === 'day') G.t = Math.max(G.t, DAY_LEN - 0.05); });
// 版面重疊：提示不能壓到大字、燈泡卡和左上角、右上角的面板，大字不能壓到下面的物品說明和物品列，
// 固定的東西（面板、小地圖、物品列、搖桿、按鈕、暫停鍵）彼此也不能疊在一起
const overlaps = page => page.evaluate(() => {
  const $ = id => document.getElementById(id);
  const hit = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
  const area = (name, e) => { const r = e.getBoundingClientRect(); return { name, l: r.left, t: r.top, r: r.right, b: r.bottom }; };
  const shown = id => $(id).offsetWidth > 0 && $(id).offsetHeight > 0;
  // 提示和燈泡卡用排版位置（offset），不受進場、飛走動畫的位移和縮放影響
  const laid = (name, e, box) => ({ name, l: box.left + e.offsetLeft, t: box.top + e.offsetTop, r: box.left + e.offsetLeft + e.offsetWidth, b: box.top + e.offsetTop + e.offsetHeight });
  const tb = $('toasts').getBoundingClientRect(), cb = $('cards').getBoundingClientRect();
  const toasts = [...$('toasts').children].filter(e => e.style.opacity !== '0').map(e => laid(`提示「${e.textContent.slice(0, 8)}…」`, e, tb));
  const cards = [...$('cards').children].map(e => laid('燈泡卡', e, cb));
  const big = $('bigText').classList.contains('show') ? [area('大字', $('bigText'))] : [];
  const panels = [['狀態列', 'bars'], ['時鐘', 'clock'], ['小地圖', 'minimap']].filter(([, id]) => shown(id)).map(([n, id]) => area(n, $(id)));
  const bottom = [['物品說明', 'itemInfo'], ['物品列', 'hotbar']].filter(([, id]) => shown(id)).map(([n, id]) => area(n, $(id)));
  const touch = [['搖桿', 'stick'], ['觸控按鈕', 'tbtns'], ['暫停鍵', 'tpause']].filter(([, id]) => shown(id)).map(([n, id]) => area(n, $(id)));
  const out = [];
  for (const t of toasts) for (const o of [...panels, ...big, ...cards]) if (hit(t, o)) out.push(`${t.name}壓到${o.name}`);
  for (const g of big) for (const o of bottom) if (hit(g, o)) out.push(`大字壓到${o.name}`);
  for (const c of cards) for (const g of big) if (hit(c, g)) out.push('燈泡卡壓到大字');
  const fixed = [...panels, ...bottom, ...touch];
  for (let i = 0; i < fixed.length; i++) for (let j = i + 1; j < fixed.length; j++) if (hit(fixed[i], fixed[j])) out.push(`${fixed[i].name}壓到${fixed[j].name}`);
  return out;
});
// 手機：上面的面板和下面的物品列不能佔掉太多畫面，中間要看得到 3D 畫面
const hudCover = page => page.evaluate(() => {
  const $ = id => document.getElementById(id), H = innerHeight;
  const top = Math.max(...['clock', 'bars', 'minimap'].map(id => $(id).getBoundingClientRect().bottom));
  const bottom = $('bottom').getBoundingClientRect().top;
  return { phone: document.body.classList.contains('phone'), top: Math.round(top / H * 100), bottom: Math.round(bottom / H * 100) };
});

// ---------- 情境 ----------
await scenario('w1', '第一世界・簡單（電腦：主選單開新遊戲、走路、手電筒）', {}, async ({ page, shot, check }) => {
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForSelector('#btnNew');
  await sleep(1000);
  await shot('1-title');
  await startFromMenu(page, 1, 'easy');
  let s = await state(page);
  check(s.hud, '開始遊戲後 HUD 要出現');
  check(s.day === 1 && s.label.includes('第 1 天'), `要從第 1 天開始（現在：${s.label}）`);
  check(s.items > 0, '道具列要有東西');
  await shot('2-start');
  const from = { x: s.x, y: s.y };
  await page.keyboard.down('w'); await sleep(2000); await page.keyboard.up('w');
  await page.keyboard.press('f');
  await sleep(500);
  s = await state(page);
  check(Math.hypot(s.x - from.x, s.y - from.y) > 0.05, '按 W 要往前走');
  check(s.flash === true, '按 F 要打開手電筒');
  // 第一世界也能跳（設計師：要可以跳躍！！！）：按空白鍵跳起來
  await page.keyboard.press('Space');
  await sleep(120);
  const jz = await page.evaluate(() => ({ z: G.p.z, vz: G.p.vz, btn: getComputedStyle(document.querySelector('#tbtns .tb.jump')).visibility }));
  check(jz.z > 0.05 || jz.vz > 0, `第一世界按空白鍵要跳起來（高度 ${jz.z.toFixed(2)}）`);
  check(jz.btn === 'visible', `第一世界平板也要有跳的按鈕（${jz.btn}）`);
  await sleep(800);
  await shot('3-walk');
  // 設計師第十一次紙條第 4、5 項：窗外是夢核的景觀（照站的位置移動，看起來有深度）；客廳的電視白天播廣告
  const win = await page.evaluate(async () => {
    G.t = Math.max(G.t, DAWN + 1); Object.assign(G.p, { x: 17.5, y: 3.2, z: 0, face: -Math.PI / 2, pitch: 0.05 }); G.p.flash = false;   // 天亮完了才是白天的景
    await new Promise(r => setTimeout(r, 900));
    const a = Renderer.house1();
    G.p.x = 16.2; await new Promise(r => setTimeout(r, 900));
    return { a, moved: Renderer.house1().offs[0] !== a.offs[0] };
  });
  check(win.a.wins === 10 && win.a.views === 10, `第一世界的 10 扇窗戶都要有窗外的景（白天、晚上各一張）（${JSON.stringify(win.a)}）`);
  check(win.moved && win.a.night < 0.05, `白天看到的是白天的景，走動時窗外的景要跟著移動（${JSON.stringify(win)}）`);
  await sleep(600);
  await shot('3b-window');
  const tvDay = await page.evaluate(async () => {
    Object.assign(G.p, { x: 15, y: 18.6, z: 0, face: -Math.PI / 2, pitch: -0.08 });
    await new Promise(r => setTimeout(r, 900));
    return Renderer.house1().tv;
  });
  check(tvDay && tvDay.ad >= 9 && tvDay.ad <= 16, `第一世界的電視白天要播廣告（${JSON.stringify(tvDay)}）`);
  await sleep(600);
  await shot('3c-tv-ad');
  await skipToDusk(page);
  await page.waitForFunction(() => G.phase === 'night', null, { timeout: 30000 });
  await sleep(400);
  s = await state(page);
  check(s.label.includes('第 1 夜'), `天黑後要顯示第 1 夜（現在：${s.label}）`);
  // 黃昏和天黑的提示一起出現（4 則），最容易壓到「第 1 夜」大字
  const lay = await overlaps(page);
  check(lay.length === 0, '天黑時版面重疊：' + lay.join('、'));
  await sleep(600);
  await shot('4-night');
  // 晚上電視關機（黑的），窗外換成晚上的景；電視自己打開的恐怖事件照舊是雜訊
  const tvNight = await page.evaluate(async () => {
    await new Promise(r => setTimeout(r, 900));
    const off = Renderer.house1();
    G.ev.tvOn = true; await new Promise(r => setTimeout(r, 900));
    const on = Renderer.house1().tv;
    G.ev.tvOn = false; G.ev.tvT = 0;
    return { off: off.tv, night: off.night, on };
  });
  check(tvNight.off && tvNight.off.ad === -1 && tvNight.off.dark, `第一世界的電視晚上要關機（${JSON.stringify(tvNight)}）`);
  check(tvNight.on && tvNight.on.staticOn, `晚上電視自己打開時照舊是雜訊（${JSON.stringify(tvNight)}）`);
  check(tvNight.night > 0.9, `晚上窗外要換成晚上的景（${JSON.stringify(tvNight)}）`);
});

await scenario('w2', '第二世界第 6 夜＋全套裝備（?world=2&night=6&kit=1）', {}, async ({ page, shot, check }) => {
  await page.goto(BASE + '?world=2&night=6&kit=1', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play');
  await sleep(2000);
  let s = await state(page);
  check(s.hud, 'HUD 要出現');
  check(s.day === 6, `要是第 6 天（現在：${s.label}）`);
  check(s.items >= 20, `kit=1 要帶齊裝備（道具列只有 ${s.items} 格）`);
  await shot('1-start');
  // 跳：低 FPS 下一次跳躍只有幾幀，一直按著空白鍵、連續讀高度
  await page.keyboard.down('Space');
  const maxZ = await page.evaluate(() => new Promise(res => {
    let m = 0; const t0 = performance.now();
    const poll = () => { m = Math.max(m, G.p.z); performance.now() - t0 < 3000 ? setTimeout(poll, 20) : res(m); };
    poll();
  }));
  await page.keyboard.up('Space');
  check(maxZ > 0, '第二世界按空白鍵要能跳');
  // 溜滑梯：站在遊樂場溜滑梯西邊的爬梯前，互動是「爬上溜滑梯」；玩的時候會爬高再滑下來，結束後站在東邊（直接呼叫更新函式，不用等低 FPS）
  const sl = await page.evaluate(() => {
    const f = FURN_BY_ID.car;
    Object.assign(G.p, { x: f.x - 0.6, y: f.y + f.h / 2, face: 0, pitch: 0, z: 0, vz: 0, grabbed: null });
    const t = getTarget();
    startSlide(f);
    let maxZ = 0;
    for (let i = 0; i < 80; i++) { updatePlayer(0.05); maxZ = Math.max(maxZ, G.p.z); }
    return { label: t && t.label, maxZ, done: !ride, east: G.p.x > f.x + 4, ok: walkable(G.p.x, G.p.y) };
  });
  check(sl.label === '爬上溜滑梯' && sl.maxZ > 1.2 && sl.done && sl.east && sl.ok, `溜滑梯要能玩（互動「${sl.label}」、最高 ${sl.maxZ.toFixed(2)}、滑完 ${sl.done}、在東邊 ${sl.east}）`);
  await page.evaluate(() => { const f = FURN_BY_ID.car; Object.assign(G.p, { x: f.x - 0.6, y: f.y + f.h / 2, face: 0, pitch: 0 }); startSlide(f); });
  await sleep(1200);
  await shot('1b-slide');
  await page.waitForFunction(() => !ride, null, { timeout: 30000 }).catch(() => {});
  await skipToDusk(page);
  await page.waitForFunction(() => G.phase === 'night', null, { timeout: 30000 });
  await sleep(400);
  s = await state(page);
  check(s.label.includes('第 6 夜'), `天黑後要顯示第 6 夜（現在：${s.label}）`);
  const lay = await overlaps(page);
  check(lay.length === 0, '天黑時版面重疊：' + lay.join('、'));
  await sleep(1100);
  await shot('2-night');
});

await scenario('w3', '第三世界第 1 天（照片貼圖、各式各樣死去的乘客、乘客轉頭、下車到月台、天黑前車站鎖門、留在車站會被拉回車上）', {}, async ({ page, shot, check }) => {
  await page.goto(BASE + '?world=3&diff=normal', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play');
  await sleep(2500);
  let s = await state(page);
  check(s.hud && s.day === 1, `要從第 1 天開始（現在：${s.label}）`);
  check(await page.evaluate(() => MAP_W === 59 && ROOMS.find(r => r.id === 'engine').name === '機車室' && ROOMS.some(r => r.roof) && ROOMS.find(r => r.id === 'platform').open && DOORS.length === 8 && !ROOMS.some(r => r.id === 'sleeper' || r.id.startsWith('berth')) && document.body.classList.contains('w3')), '第三世界要是 59 格長的列車地圖（機車室、車頂、露天的月台、8 扇門，沒有臥鋪車廂）');
  // 設計師第二次意見（2026/10/31）：車廂加寬（走道 3 格以上、7 排）、天花板加高、走道中間不放桌子、早晨禮物在火爐旁邊、神秘商人在景觀車廂車門外
  const lay3 = await page.evaluate(() => {
    const cars = ROOMS.filter(r => r.aisle), fb = FURN_BY_ID.firebox;
    // 每節車廂中間那三排（y=7～9）不能有家具擋路（地毯不算）
    const blocked = [];
    for (const r of cars) for (let x = r.x; x < r.x + r.w; x++) for (let y = 7; y <= 9; y++) if (furnGrid[y][x]) blocked.push(furnGrid[y][x].id + '@' + x + ',' + y);
    return { h: cars.map(r => r.h), blocked, ceil: CEIL_W3, roofH: ROOF_H, gift: Math.hypot(GIFT_POS.x - (fb.x + fb.w / 2), GIFT_POS.y - (fb.y + fb.h / 2)), giftOk: walkable(GIFT_POS.x, GIFT_POS.y),
      merchant: roomAt(MERCHANT_POS.x, MERCHANT_POS.y).id, mdoor: DOORS.some(d => d.station && Math.abs(d.x + 0.5 - MERCHANT_POS.x) < 0.6) };
  });
  check(lay3.h.every(h => h >= 7) && lay3.blocked.length === 0, `車廂要 7 排寬、中間的走道不能有桌子擋路（${lay3.h.join(',')}；擋路：${lay3.blocked.join('、')}）`);
  check(lay3.ceil >= 3.2 && lay3.roofH > lay3.ceil, `天花板要加高到 3.2 公尺以上（現在 ${lay3.ceil}，車頂 ${lay3.roofH}）`);
  check(lay3.gift < 2 && lay3.giftOk, `早晨禮物要在機車室的火爐旁邊（離火爐 ${lay3.gift.toFixed(1)} 格）`);
  check(lay3.merchant === 'platform' && lay3.mdoor, `神秘商人要在月台上、車門下車的正前方（現在在 ${lay3.merchant}）`);
  check(await page.evaluate(() => document.getElementById('alert').textContent.includes('🎯')), '狀態列要有 🎯 今天的目標');
  // 駕駛台：站在前面對著它，互動是「拉汽笛」；拉了之後要冷卻
  const wh = await page.evaluate(() => {
    const th = FURN_BY_ID.throttle;
    Object.assign(G.p, { x: th.x + 1.5, y: th.y + 1.6, face: -Math.PI / 2, pitch: 0 });
    const t = getTarget();
    pullWhistle();
    return { label: t && t.label, cd: G.ev.whistleCd };
  });
  check(wh.label === '拉汽笛' && wh.cd > 0, `駕駛台要能拉汽笛（互動「${wh.label}」）`);
  await shot('1-start');
  // 照片貼圖（Gemini 生成的牆壁、絨布、地毯、地磚、天花板、鐵板……）都要載入
  const photo = await page.evaluate(() => Renderer.photos());
  check(photo.total >= 20 && photo.loaded.length === photo.total, `第三世界的照片貼圖都要載入（tex/*.webp；${photo.loaded.length}/${photo.total} 張）`);
  // 乘客：座位上是寫實、各式各樣的死去乘客（紳士、和服婦人、學生……），都閉著眼；「乘客轉頭」事件時頭轉過來、睜開眼睛
  const pax = await page.evaluate(() => Renderer.pax());
  check(pax.n >= 20 && pax.kinds.length >= 8 && pax.list.every(p => p.state === 'dead'), `車上要有 20 個以上、8 種以上死去的乘客（現在 ${pax.n} 個、${pax.kinds.length} 種：${pax.kinds.join('、')}）`);
  await page.evaluate(() => {
    const sp = Renderer.pax().list.find(p => p.id === 'seatN4');
    Object.assign(G.p, { x: sp.x - 1.26, y: sp.y + 1.1, face: Math.atan2(-1.1, 1.26), pitch: -0.3 });
    G.ev.paxTurn = { id: 'seatN4', t: 5 };
  });
  const stare = await page.waitForFunction(() => Renderer.pax().list.find(p => p.id === 'seatN4').state === 'stare', null, { timeout: 15000 }).then(() => true).catch(() => false);
  check(stare, '「乘客轉頭」事件時，那個乘客要睜開眼睛看你');
  await sleep(600);
  await shot('1b-passenger-turn');
  await page.evaluate(() => { G.ev.paxTurn = null; });
  // 跳上家具（設計師：「可跳到床、椅子、桌子、人的頭上」）：直接呼叫更新函式，不用等低 FPS 的遊戲時間
  const jump = await page.evaluate(() => {
    const run = (x, y, face, z, n = 60) => {
      Object.assign(G.p, { x, y, face, z, vz: 0, pitch: 0, pose: null });
      keys.w = true; tryJump();
      let top = 0;
      for (let i = 0; i < n; i++) { updatePlayer(0.02); top = Math.max(top, G.p.z); if (i > 18) keys.w = false; }
      keys.w = false;
      for (let i = 0; i < 40; i++) updatePlayer(0.02);
      return { z: G.p.z, x: G.p.x, y: G.p.y, top };
    };
    const t = FURN_BY_ID.dtable4;   // 沒有乘客的餐桌：中間那格是桌子
    const table = run(t.x + 1.5, t.y - 0.6, Math.PI / 2, 0);
    const onTable = furnGrid[Math.floor(table.y)][Math.floor(table.x)] === t;
    // 站在座位上，再跳到旁邊乘客的頭上
    const sN = FURN_BY_ID.seatN3, [hx, hy] = sN.paxAt[0];
    const head = run(sN.x + hx + 0.5, sN.y + hy + 1.5, -Math.PI / 2, furnTopH(sN, hx, hy + 1));
    // 走出桌子的邊緣會掉下來
    Object.assign(G.p, { x: t.x + 1.5, y: t.y + 0.5, z: 0.78, vz: 0, face: -Math.PI / 2 });
    keys.w = true; for (let i = 0; i < 40; i++) updatePlayer(0.02); keys.w = false;
    for (let i = 0; i < 40; i++) updatePlayer(0.02);
    const fell = G.p.z;
    // 坐下、躺下、站起來
    sitDown(FURN_BY_ID.seatN2);
    const sit = { pose: G.p.pose && G.p.pose.kind, drop: G.p.camDrop, z: G.p.z, face: G.p.face };
    keys.w = true; updatePlayer(0.02); keys.w = false;
    const up = { pose: G.p.pose, ok: walkable(G.p.x, G.p.y) };
    Object.assign(G.p, { x: FURN_BY_ID.bed.x + 1, y: FURN_BY_ID.bed.y - 0.6, face: Math.PI / 2 });
    const lieT = getTarget();
    lieDown(FURN_BY_ID.bed);
    const lie = { pose: G.p.pose && G.p.pose.kind, pitch: G.p.pitch, label: lieT && lieT.label, t: getTarget().label };
    standUp();
    return { table, onTable, head, fell, sit, up, lie, mode };
  });
  check(jump.onTable && jump.table.z > 0.7, `要能跳上桌子（腳的高度 ${jump.table.z.toFixed(2)}、在桌子上 ${jump.onTable}、mode ${jump.mode}）`);
  check(jump.head.z > 1.2, `要能從座位跳到乘客的頭上（腳的高度 ${jump.head.z.toFixed(2)}，最高 ${jump.head.top.toFixed(2)}）`);
  check(jump.fell < 0.05, `走出桌子的邊緣要掉下來（腳的高度 ${jump.fell.toFixed(2)}）`);
  check(jump.sit.pose === 'sit' && jump.sit.drop > 0.5 && Math.abs(jump.sit.face - Math.PI) < 0.01 && !jump.up.pose && jump.up.ok, `對著座位要能坐下（面向車頭）、一走動就站起來（${JSON.stringify(jump.sit)}）`);
  check(jump.lie.pose === 'lie' && jump.lie.pitch > 1 && jump.lie.label === '躺下' && jump.lie.t === '起來', `對著床要能躺下、看天花板（互動「${jump.lie.label}」→「${jump.lie.t}」）`);
  // 坐在座位上拍一張（鏡頭比較低）
  await page.evaluate(() => { Object.assign(G.p, { x: 15.5, y: 7.5, face: -Math.PI / 2 }); sitDown(FURN_BY_ID.seatN2); G.p.pitch = 0.05; G.p.face = 0.3; });
  await sleep(1500);
  await shot('1c-sit');
  await page.evaluate(() => { standUp(); });
  // 下車：站在景觀車廂的車門北邊往南走，白天要走得下月台
  await page.evaluate(() => { Object.assign(G.p, { x: 50.5, y: 11.3, face: Math.PI / 2, pitch: 0.05 }); });
  await page.keyboard.down('w');
  await page.waitForFunction(() => G.p.y > 12.6, null, { timeout: 20000 }).catch(() => {});
  await page.keyboard.up('w');
  s = await state(page);
  check(s.y > 12.6, `白天要能從車門走下月台（現在 y=${s.y.toFixed(1)}、mode ${await page.evaluate(() => mode)}）`);
  await shot('2-platform');
  // 寶箱：每天在車站放 6 個（LV1×3、LV2×2、LV3×1）；走到櫃箱前面開它（直接呼叫開箱的函式，不用等按住 E）
  const ch = await page.evaluate(() => {
    const list = G.chests3.map(c => c.lv), c = G.chests3.find(c => c.lv === 1);
    Object.assign(G.p, { x: c.x + 0.5 + Math.cos(c.face + Math.PI / 2) * 1.0, y: c.y + 0.5 + Math.sin(c.face + Math.PI / 2) * 1.0 });
    G.p.face = Math.atan2(c.y + 0.5 - G.p.y, c.x + 0.5 - G.p.x);
    const solid = isSolid(c.x, c.y), before = G.coins;
    Math.random = () => 0.99;   // 這次一定開出物資，不跳怪物
    openChest3(c);
    // 設計師第六次紙條：打開之後寶箱就不見（不擋路、也不能再開）；今天的寶箱都開完，商人就不賣鑰匙
    const gone = !isSolid(c.x, c.y), sell0 = !chestsAllOpen() && G.stock.some(s => s.id === 'key');
    const n0 = G.chests3.filter(x => !x.open).length, cands = []; chestTargets(cands);   // 站在剛打開的寶箱前面，不能再有「打開」的選項
    return { list, solid, opened: c.open, coins: G.coins - before, modal: mode === 'modal', gone, sell0, again: cands.length, left: n0 };
  });
  check(ch.list.length === 6 && ch.list.filter(l => l === 1).length === 3, `第 1 天要放 6 個寶箱（現在：${ch.list.join(',')}）`);
  check(ch.solid && ch.opened && ch.coins > 0 && ch.modal, `櫃箱要擋路、開了要有東西（開了 ${ch.opened}、硬幣 +${ch.coins}）`);
  check(ch.gone && ch.sell0 && ch.again === 0 && ch.left === 5, `打開的寶箱要不見、不擋路；還有寶箱沒開時商人要賣鑰匙（${JSON.stringify(ch)}）`);
  await sleep(600);
  await shot('2b-chest');
  await page.evaluate(() => { closeModal(); });
  await sleep(2200);
  const ch2 = await page.evaluate(() => {
    const keep = G.chests3.map(c => c.open);
    for (const x of G.chests3) x.open = true;
    const all = chestsAllOpen();
    openShop(); const html = document.getElementById('modal').innerHTML; closeModal();
    G.chests3.forEach((x, i) => { x.open = keep[i]; });
    return { all, key: html.includes(itemName('key')), left: G.chests3.filter(c => !c.open).length };
  });
  check(ch2.all && !ch2.key && ch2.left === 5, `今天的寶箱都開完，商人就不賣鑰匙（${JSON.stringify(ch2)}）`);
  await shot('2c-chest-gone');
  // 火爐：站在火爐前面丟木柴，火力要增加
  const fire = await page.evaluate(() => {
    const f = FURN_BY_ID.firebox;
    Object.assign(G.p, { x: f.x + 1, y: f.y + f.h + 0.6, face: -Math.PI / 2 });
    const n0 = G.fire.queue.length, w0 = G.inv.wood || 0;
    G.selId = 'wood';
    useSelected();
    return { n0, n1: G.fire.queue.length, w0, w1: G.inv.wood || 0, left: G.fire.queue.reduce((s, q) => s + q.left, 0), bar: !document.getElementById('fireBar').classList.contains('hidden') };
  });
  check(fire.n1 === fire.n0 + 1 && fire.w1 === fire.w0 - 1 && fire.left >= 25, `對著火爐用木柴要丟進去（火爐 ${fire.n0}→${fire.n1}，木柴 ${fire.w0}→${fire.w1}）`);
  check(fire.bar, '第三世界要顯示 🔥 火力條');
  // 天黑前 3 秒車站鎖門：門變成牆，還留在車站的人會被拉回車上
  await page.evaluate(() => { Object.assign(G.p, { x: 30.5, y: 15.5 }); G.t = DAY_LEN - 3.2; });
  await page.waitForFunction(() => DOORS.some(d => d.locked) || G.phase === 'night', null, { timeout: 30000 });
  await skipToNight(page);
  await page.waitForFunction(() => G.phase === 'night', null, { timeout: 30000 });
  await sleep(400);
  const d = await page.evaluate(() => ({ locked: DOORS.filter(d => d.locked).length, y: G.p.y, solid: isSolid(19, 12), wall: isWall(35, 12) }));
  check(d.locked === 3 && d.solid && d.wall, `天黑時車站的三扇門要鎖住、變成牆（鎖了 ${d.locked} 扇）`);
  check(d.y < 12, `留在車站的玩家要被拉回車上（現在 y=${d.y.toFixed(1)}）`);
  const lay = await overlaps(page);
  check(lay.length === 0, '天黑時版面重疊：' + lay.join('、'));
  await sleep(1200);
  await shot('3-night');
  // 晚上：看得到你的乘客全部慢慢把頭轉過來盯著你（睜開眼睛）
  await page.evaluate(() => { G.enemies = []; G.ev.schedule = []; G.ev.paxTurn = null; Object.assign(G.p, { x: 16.4, y: 7.6, face: -0.75, pitch: -0.3, inv: 999, flash: true, bat: 100 }); });
  const stareN = await page.waitForFunction(() => Renderer.pax().list.filter(p => p.state === 'stare').length >= 4, null, { timeout: 30000 }).then(() => true).catch(() => false);
  const nst = await page.evaluate(() => Renderer.pax().list.filter(p => p.state === 'stare').length);
  check(stareN, `晚上看得到你的乘客都要轉頭盯著你（現在 ${nst} 個）`);
  await sleep(800);
  await shot('3b-stare');
});

await scenario('w3stop', '第三世界第 2 夜火爐是空的（?world=3&night=2&fire=0）：列車減速、停下來被攻擊，補燃料後重新開動', {}, async ({ page, shot, check }) => {
  await page.goto(BASE + '?world=3&night=2&kit=1&fire=0', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play');
  await skipToNight(page);
  await page.waitForFunction(() => G.phase === 'night', null, { timeout: 30000 });
  // 火爐是空的：列車先減速，5 秒後停下來（低 FPS 下遊戲時間走很慢，直接把時間撥快）
  await page.evaluate(() => { G.train.t = TRAIN_STOP_DELAY + 1; });
  await page.waitForFunction(() => G.train.state === 'stopped', null, { timeout: 30000 });
  const hp0 = await page.evaluate(() => G.p.hp);
  await sleep(2500);
  const st = await page.evaluate(() => ({ state: G.train.state, hp: G.p.hp, k: G.train.k, fx: +document.getElementById('stopfx').style.opacity, alert: document.getElementById('alert').textContent }));
  check(st.state === 'stopped' && st.hp < hp0, `列車停下來要一直扣血（${hp0.toFixed(0)} → ${st.hp.toFixed(0)}）`);
  check(st.fx > 0 && st.alert.includes('列車停了'), '列車停了要有畫面效果和提示');
  const lay = await overlaps(page);
  check(lay.length === 0, '列車停下時版面重疊：' + lay.join('、'));
  await shot('1-stopped');
  // 丟燃料：列車 4 秒後重新開動
  const re = await page.evaluate(() => {
    const f = FURN_BY_ID.firebox;
    Object.assign(G.p, { x: f.x + 1, y: f.y + f.h + 0.6, face: -Math.PI / 2 });
    G.selId = 'charcoal'; useSelected();
    const starting = G.train.state;
    G.train.t = TRAIN_RESTART + 1;
    return { starting };
  });
  check(re.starting === 'starting', `補燃料後列車要準備重新開動（現在：${re.starting}）`);
  await page.waitForFunction(() => G.train.state === 'run', null, { timeout: 30000 });
  check(true, '');
  await sleep(1000);
  await shot('2-running');
});

await scenario('w3cold', '第三世界寒寂之境（?world=3&night=3&cold）：體溫條、在車站體溫會掉、大白燈抱住你會回體溫', {}, async ({ page, shot, check }) => {
  await page.goto(BASE + '?world=3&night=3&kit=1&cold', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play');
  await sleep(2000);
  // 站在月台上：體溫每秒掉 2 點（低 FPS 下遊戲時間走得慢，直接比較前後）
  const t0 = await page.evaluate(() => { Object.assign(G.p, { x: 30.5, y: 15.5, face: -Math.PI / 2 }); return { cold: G.cold, temp: G.p.temp, bar: !document.getElementById('tempBar').classList.contains('hidden') }; });
  check(t0.cold && t0.bar, '&cold 要是寒寂之境，狀態列要顯示 🌡️ 體溫');
  await sleep(3000);
  const t1 = await page.evaluate(() => ({ temp: G.p.temp, frost: G.frost, snow: G.fx.length }));
  check(t1.temp < t0.temp, `在車站體溫要一直掉（${t0.temp} → ${t1.temp.toFixed(1)}）`);
  check(t1.snow > 0, '寒寂之境的車站要下雪');
  await shot('1-platform');
  // 蠟燭：拿在手上（物品列選中蠟燭），在月台上體溫會慢慢回升（設計師：下雪時拿著蠟燭可以回溫暖）；手上看得到點著的蠟燭、狀態列有提示
  const cd = await page.evaluate(() => {
    addItem('candle', 2);
    const drop = sel => { G.selId = sel; G.p.temp = 80; G.p.candleT = 0; for (let i = 0; i < 10; i++) updateWarmth3(0.2); return 80 - G.p.temp; };
    const without = drop('bulb1'), withC = drop('candle');
    updateHUD();
    return { without, withC, alert: document.getElementById('alert').textContent };
  });
  check(cd.without > 0 && cd.withC < 0 && cd.alert.includes('蠟燭讓你暖和起來'), `拿著蠟燭時體溫要回升（沒拿掉了 ${cd.without.toFixed(1)}、拿著回升 ${(-cd.withC).toFixed(1)}；狀態列「${cd.alert.slice(0, 40)}」）`);
  await sleep(1200);
  await shot('1a-candle');
  // 大白燈：放一盞落地燈裝上大白燈，走到大白面前會被抱住、體溫回升
  const h0 = await page.evaluate(() => {
    Object.assign(G.p, { x: 49.5, y: 7.6, face: -Math.PI / 2, pitch: -0.1 });
    G.selId = 'lamp_floor'; useSelected(); installBulb(G.lamps[0], BAYMAX_TIER);
    Object.assign(G.p, { x: 49.5, y: 6.7 }); G.p.temp = 40;
    return { ok: G.lamps.length > 0 && G.lamps[0].bulb === BAYMAX_TIER, temp: G.p.temp };
  });
  check(h0.ok, '落地燈要能裝上大白燈');
  // 抱住要一點時間，低 FPS 時遊戲時間走得慢：最多等 12 秒
  await page.waitForFunction(() => G.hugged && G.hug > 0.5, null, { timeout: 12000 }).catch(() => {});
  const h1 = await page.evaluate(() => ({ hugged: G.hugged, hug: G.hug, temp: G.p.temp, frost: G.frost }));
  check(h1.hugged && h1.hug > 0.5, `走到大白面前要被抱住（hug=${h1.hug.toFixed(2)}）`);
  check(h1.temp > h0.temp, `被大白抱住體溫要回升（${h0.temp} → ${h1.temp.toFixed(1)}）`);
  await shot('1b-hug');
  const lay = await overlaps(page);
  check(lay.length === 0, '寒寂之境時版面重疊：' + lay.join('、'));
  // 退後幾步看大白（抱著的時候鏡頭在它身體裡面）
  await page.evaluate(() => { Object.assign(G.p, { x: 49.5, y: 9.3, face: -Math.PI / 2, pitch: -0.05 }); document.getElementById('hud').style.opacity = '0'; });
  await sleep(1500);
  await shot('2-baymax');
});

await scenario('monsters', '怪物模型（火柴人、鳥腳女和爬行女會動的頭髮、眼球花，手電筒開關各拍一張；小丑突然出現在面前嚇你、扣血；重做過的怪物貼圖是預先做好的圖檔）', {}, async ({ page, shot, check }) => {
  await page.goto(BASE + '?world=1&night=6&kit=1', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play');
  await skipToDusk(page);
  await page.waitForFunction(() => G.phase === 'night', null, { timeout: 30000 });
  // 在客廳排一排怪物；讓牠們不追、不咬人，才拍得到（頭髮、火柴人的動作照樣會動）
  const n = await page.evaluate(() => {
    G.enemies = []; G.flowers = [];
    Object.assign(G.p, { x: 20.5, y: 23.2, face: -Math.PI / 2, pitch: -0.12, inv: 999 });
    const put = (kind, x, y, extra) => Object.assign(spawnEnemy(kind, { x, y }), { spawn: 0 }, extra);
    put('stick', 18.6, 19.6);
    put('momo', 19.9, 19.4, { cd: 999 });
    put('crawler', 21.1, 20.6, { pauseT: 999 });
    const f = newFlower(22.4, 19.8);
    Object.assign(f, { grow: 1, watch: -999 });
    G.flowers.push(f);
    return G.enemies.length + G.flowers.length;
  });
  check(n === 4, `要放好 4 隻怪物（現在 ${n} 隻）`);
  await page.evaluate(() => { document.getElementById('hud').style.opacity = '0'; }); // 道具列會擋到地上的爬行女
  await sleep(1500);
  await shot('1-lamp');
  await page.keyboard.press('f');
  await sleep(1500);
  check((await state(page)).flash === true, '按 F 要打開手電筒');
  await shot('2-flashlight');
  // 小丑（設計師：「小丑會突然出現在你面前然後嚇死你，血量會減少」）：氣球碰到你，小丑出現在鏡頭正前方約 1 公尺，然後撲上來嚇你、扣血
  const cl = await page.evaluate(() => {
    G.enemies = []; G.flowers = [];
    Object.assign(G.p, { x: 20.5, y: 23.2, face: -Math.PI / 2, pitch: 0, inv: 0, hp: 100, flash: false });
    const b = Object.assign(spawnEnemy('balloon', { x: 20.5, y: 22.8 }), { spawn: 0 });
    updateBalloon(b, 0.05);
    G.enemies = G.enemies.filter(e => !e.dead);   // 破掉的氣球（遊戲迴圈本來會在同一幀拿掉）
    const c = G.enemies.find(e => e.kind === 'clown');
    if (!c) return null;
    c.pop = 99;   // 先讓他站著拍照
    return { d: Math.hypot(c.x - G.p.x, c.y - G.p.y), a: lookAngle(c.x, c.y) };
  });
  check(cl && cl.d < 1.5 && cl.a < 0.5, `氣球碰到你，小丑要出現在你面前（距離 ${cl && cl.d.toFixed(2)}、偏 ${cl && cl.a.toFixed(2)}）`);
  await page.keyboard.press('f');
  await sleep(1500);
  await shot('3-clown');
  const scare = await page.evaluate(() => {
    const c = G.enemies.find(e => e.kind === 'clown'), hp = G.p.hp;
    c.pop = 0.01; updateClown(c, 0.05);
    return { hp0: hp, hp1: G.p.hp, js: document.getElementById('jumpscare').classList.contains('show'), back: c.back > 0 };
  });
  check(scare.js && scare.hp1 < scare.hp0 - 10 && scare.back, `小丑要撲上來嚇你（驚嚇畫面 ${scare.js}）、扣血（${scare.hp0.toFixed(0)} → ${scare.hp1.toFixed(0)}）、再往後退（帶著護身符，只扣一半）`);
  // 照第五世界的做法重做過的第一世界怪物（火柴人、鳥腳女、爬行女、眼球花、紅氣球、小丑）：貼圖都是預先做好的圖檔（tex/m5-*.webp），不是當場畫的
  await page.waitForFunction(() => !Object.values(Renderer.m5()).includes('wait'), null, { timeout: 15000 }).catch(() => {});
  const w1 = await page.evaluate(() => Object.entries(Renderer.m5()).filter(([k]) => /^(sk|mm|kw|ef|cw)[A-Z]/.test(k)));
  check(w1.length >= 15 && w1.every(([, v]) => v === 'file'), `第一世界重做的怪物貼圖都要從圖檔載入（${w1.filter(([, v]) => v !== 'file').map(([k, v]) => k + ' ' + v).join('、') || w1.length + ' 張'}）`);
});

await scenario('monsters2', '第二世界怪物模型（草叢人、大嘴觸角蟲、眼花女孩、向日葵眼、千眼菇排成一排，手電筒開關各拍一張）', {}, async ({ page, shot, check }) => {
  await page.goto(BASE + '?world=2&night=6&kit=1', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play');
  await skipToDusk(page);
  await page.waitForFunction(() => G.phase === 'night', null, { timeout: 30000 });
  // 在玩家前面排一排；草叢人站出來、向日葵眼盯著玩家，才看得到臉和眼睛
  const n = await page.evaluate(() => {
    G.enemies = []; G.flowers = [];
    const p = G.p, c = Math.cos(p.face), s = Math.sin(p.face);
    const at = (fwd, side) => [p.x + c * fwd - s * side, p.y + s * fwd + c * side];
    const put = (kind, fwd, side, extra) => { const [x, y] = at(fwd, side); Object.assign(spawnEnemy(kind, { x, y }), { spawn: 0 }, extra); };
    const plant = (ptype, fwd, side, extra) => { const [x, y] = at(fwd, side); G.flowers.push(Object.assign(newFlower(x, y, ptype), { grow: 1, face: Math.atan2(p.y - y, p.x - x) }, extra)); };
    put('grass', 3.2, -2.2, { rise: 1, hidden: false, state: 'up', upT: 999 });
    put('snail', 3.4, -0.8, { chew: 999 });
    put('girl', 3.6, 0.6, { blind: 0, blindCd: 999 });
    plant('sunflower', 3.0, 2.0, { lock: 1 });
    plant('shroom', 4.6, 1.2, {});
    Object.assign(p, { pitch: -0.08, inv: 999 });
    return G.enemies.length + G.flowers.length;
  });
  check(n === 5, `要放好 5 隻怪物（現在 ${n} 隻）`);
  await page.evaluate(() => { document.getElementById('hud').style.opacity = '0'; });
  await sleep(1500);
  await shot('1-lamp');
  await page.keyboard.press('f');
  await sleep(1500);
  check((await state(page)).flash === true, '按 F 要打開手電筒');
  await shot('2-flashlight');
  // 照第五世界的做法重做的 5 隻（向日葵眼、千眼菇是花，從 buildFlower 的鉤子接上）：貼圖都要從圖檔載入（tex/m5-w2*.webp）
  await page.waitForFunction(() => Object.entries(Renderer.m5()).filter(([k]) => k.startsWith('w2')).every(([, v]) => v !== 'wait'), null, { timeout: 30000 }).catch(() => {});
  const w2 = await page.evaluate(() => Object.entries(Renderer.m5()).filter(([k]) => k.startsWith('w2')));
  check(['w2sf', 'w2mu', 'w2gr', 'w2sn', 'w2gl'].every(p => w2.some(([k]) => k.startsWith(p))) && w2.every(([, v]) => v === 'file'), `第二世界重做的怪物貼圖都要從圖檔載入（${w2.filter(([, v]) => v !== 'file').map(([k, v]) => k + ' ' + v).join('、') || w2.length + ' 張'}）`);
});

await scenario('monsters3', '第三世界怪物模型（克羅諾斯・蕈裂、熔岩暴君、墮落戰神、檮杌・九瞳排成一排，旁邊站著大白燈的大白；手電筒開關各拍一張）', {}, async ({ page, shot, check }) => {
  await page.goto(BASE + '?world=3&night=6&kit=1', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play');
  await skipToDusk(page);
  await page.waitForFunction(() => G.phase === 'night', null, { timeout: 30000 });
  // 在景觀車廂排一排（pose：不追、不咬人，只做待機的動作），玩家在車尾那一頭往車頭看；落地燈裝上大白燈
  const n = await page.evaluate(() => {
    G.enemies = []; G.ev.schedule = [];
    Object.assign(G.p, { x: 53.5, y: 8.5, face: Math.PI, pitch: -0.06, inv: 999 });
    const put = (kind, x, y, extra) => Object.assign(spawnEnemy(kind, { x, y }), { spawn: 0, pose: true, face: 0 }, extra);
    put('kronos', 49.8, 6.7, { thrust: 0.3 });
    put('tyrant', 47.2, 9.9);
    put('warlord', 49.8, 10.1);
    put('taowu', 46.6, 7.1);
    G.p.x = 50.5; G.p.y = 6.8; G.selId = 'lamp_floor'; useSelected(); installBulb(G.lamps[0], BAYMAX_TIER);
    Object.assign(G.p, { x: 53.5, y: 8.5, face: Math.PI });
    return G.enemies.length + G.lamps.filter(l => l.bulb === BAYMAX_TIER).length;
  });
  check(n === 5, `要放好 4 隻怪物和大白（現在 ${n}）`);
  await page.evaluate(() => { document.getElementById('hud').style.opacity = '0'; });
  await sleep(1500);
  const alive = await page.evaluate(() => G.enemies.map(e => e.kind));
  check(alive.length === 4, `擺姿勢的怪物不能自己消失（剩 ${alive.join(',')}）`);
  await shot('1-lamp');
  await page.keyboard.press('f');
  await sleep(1500);
  check((await state(page)).flash === true, '按 F 要打開手電筒');
  await shot('2-flashlight');
  // 檮杌的眼睛：手電筒照著牠，眼睛要一顆一顆閉上
  const eyes = await page.evaluate(() => {
    const e = G.enemies.find(e => e.kind === 'taowu');
    Object.assign(G.p, { x: e.x, y: e.y + 2.2, face: -Math.PI / 2, flash: true, bat: 100 });
    e.eyeProg = 0;   // 牠擺著姿勢不動（pose），眼睛的判定照常
    for (let i = 0; i < 40; i++) updateTaowu(e, 0.05);
    return { shut: e.eyes.filter(x => x.shut).length, lit: e.lit };
  });
  check(eyes.shut >= 1, `手電筒照著檮杌，眼睛要閉上（閉了 ${eyes.shut} 顆）`);
});

await scenario('w3roof', '第三世界的車頂（爬梯上去、風、檮杌會跟上來、艙口爬回來）和墮落戰神只在走道裡走', {}, async ({ page, shot, check }) => {
  await page.goto(BASE + '?world=3&night=2&kit=1', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play');
  await skipToNight(page);
  await page.waitForFunction(() => G.phase === 'night', null, { timeout: 30000 });
  await sleep(500);
  // 對著景觀車廂的爬梯：互動是「爬上車頂」；爬上去之後站在車頂（地板比較高）
  const up = await page.evaluate(() => {
    G.enemies = []; G.ev.schedule = []; G.train.k = 1;
    Object.assign(G.p, { x: 56.5, y: 6.5, face: 0, pitch: 0 });
    const t1 = getTarget();
    climbRoof(FURN_BY_ID.ladder2);
    Object.assign(G.p, { face: Math.PI, pitch: -0.05 });
    return { label: t1 && t1.label, roof: onRoof(G.p.x, G.p.y), fh: floorH(G.p.x, G.p.y), room: roomAt(G.p.x, G.p.y).name };
  });
  check(up.label === '爬上車頂' && up.roof && up.fh > 3.2 && up.room === '車頂', `爬梯要能爬上車頂（互動「${up.label}」、房間「${up.room}」、高度 ${up.fh}）`);
  await sleep(1500);
  const wind = await page.evaluate(() => ({ fx: G.fx.some(f => f.vx > 5), alert: document.getElementById('alert').textContent }));
  check(wind.fx && wind.alert.includes('車頂'), '車頂上要有迎面的風（光點）和提示');
  await shot('1-roof');
  // 檮杌會跟上車頂：牠在車廂裡、你在車頂，4 秒後牠從最近的艙口跳上來（直接呼叫牠的更新函式，不用等低 FPS 的遊戲時間）
  const tw = await page.evaluate(() => {
    const e = Object.assign(spawnEnemy('taowu', { x: 47.5, y: 8.5 }), { spawn: 0 });
    for (let i = 0; i < 60; i++) updateTaowu(e, 0.1);
    return { roof: onRoof(e.x, e.y), pos: [Math.round(e.x), Math.round(e.y)] };
  });
  check(tw.roof, `檮杌 4 秒後要跳上車頂（現在在 ${tw.pos}）`);
  // 艙口：互動是「爬回車廂」，爬下去之後站在爬梯旁邊
  const down = await page.evaluate(() => {
    G.enemies = [];
    Object.assign(G.p, { x: 57.5, y: 2.5, face: 0 });
    const t2 = getTarget();
    climbDown(FURN_BY_ID.hatch2);
    return { label: t2 && t2.label, roof: onRoof(G.p.x, G.p.y), ok: walkable(G.p.x, G.p.y), room: roomAt(G.p.x, G.p.y).name };
  });
  check(down.label === '爬回車廂' && !down.roof && down.ok && down.room === '景觀車廂', `艙口要能爬回車廂（互動「${down.label}」、房間「${down.room}」）`);
  // 墮落戰神：從列車的一頭巡邏到另一頭（走得動、一直在走道裡）；你躲進機車室牠就在門外的走道上等，不會進來
  const wl = await page.evaluate(() => {
    Object.assign(G.p, { x: 50.5, y: 8.5, face: Math.PI });
    const e = Object.assign(spawnEnemy('warlord', warlordSpawn()), { spawn: 0 });
    const x0 = e.x;
    let hall = true;
    for (let i = 0; i < 40; i++) { updateWarlord(e, 0.1); if (!inHall(e.x, e.y)) hall = false; }
    const walked = Math.abs(e.x - x0);
    // 玩家躲進機車室，戰神從走道衝過來
    Object.assign(G.p, { x: 4.5, y: 7.5 });
    Object.assign(e, { x: 14.5, y: 8.5, state: 'charge', waitT: 0, pt: null });
    let inside = false;
    for (let i = 0; i < 60; i++) { updateWarlord(e, 0.1); if (roomAt(e.x, e.y) && roomAt(e.x, e.y).comp) inside = true; }
    const door = DOORS.find(d => d.comp);
    return { walked, hall, state: e.state, wait: [Math.round(e.x * 10) / 10, Math.round(e.y * 10) / 10], inside, near: Math.hypot(e.x - (door.x + 1.5), e.y - (door.y + 0.5)) < 1.3 };
  });
  check(wl.walked > 3 && wl.hall, `墮落戰神要在走道裡巡邏（走了 ${wl.walked.toFixed(1)} 格、一直在走道 ${wl.hall}）`);
  check(wl.state === 'wait' && wl.near && !wl.inside, `躲進機車室時戰神要在門外等（狀態 ${wl.state}、位置 ${wl.wait}、進過機車室 ${wl.inside}）`);
  const lay = await overlaps(page);
  check(lay.length === 0, '車頂時版面重疊：' + lay.join('、'));
  await shot('2-corridor');
});

await scenario('tablet', '平板觸控（Android 平板尺寸，用點的開新遊戲）', { isMobile: true, hasTouch: true }, async ({ page, shot, check }) => {
  await startFromMenu(page, 1, 'normal', true);
  const s = await state(page);
  check(s.hud, 'HUD 要出現');
  const touchUI = await page.evaluate(() => getComputedStyle(document.getElementById('touch')).display !== 'none');
  check(touchUI, '觸控按鈕（搖桿、E、手電筒）要出現');
  await shot('1-start');
});

await scenario('layout', '小平板版面（962×601：天黑、天亮、撿到燈泡時，提示不壓到大字、燈泡卡和面板）', { viewport: { width: 962, height: 601 }, isMobile: true, hasTouch: true }, async ({ page, shot, check }) => {
  await page.goto(BASE + '?world=1&diff=easy', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play');
  await sleep(3500); // 等「第 1 天」大字消失
  // 直接叫天黑、天亮、撿到燈泡的函式，不用等遊戲時間；中間等提示都消失，才不會疊在一起
  for (const [label, name, fn] of [
    ['1-night', '天黑', () => startNight()],
    ['2-day', '天亮', () => startDay(2)],
    ['3-bulb', '撿到燈泡', () => { toast('撿到了' + itemName('bulb1'), 'item'); showBulbCard(1); }],
  ]) {
    await page.evaluate(fn);
    await sleep(500);
    const lay = await overlaps(page);
    check(lay.length === 0, `${name}時版面重疊：${lay.join('、')}`);
    await shot(label);
    await sleep(4500);
  }
});

await scenario('phone', '手機版面（橫放 852×393、直放 393×852：介面縮小，不擋住畫面中央，也不互相重疊）', { viewport: { width: 852, height: 393 }, isMobile: true, hasTouch: true }, async ({ page, shot, check }) => {
  await page.goto(BASE + '?world=1&diff=easy', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play');
  await sleep(3500); // 等「第 1 天」大字消失
  let c = await hudCover(page);
  check(c.phone, '852×393 要用手機版面（body.phone）');
  check(c.top <= 40 && c.bottom >= 65, `手機橫放時面板佔太多畫面（上面到 ${c.top}%，下面從 ${c.bottom}% 開始）`);
  for (const [label, name, fn] of [
    ['1-night', '天黑', () => startNight()],
    ['2-day', '天亮', () => startDay(2)],
    ['3-bulb', '撿到燈泡', () => { toast('撿到了' + itemName('bulb1'), 'item'); showBulbCard(1); }],
  ]) {
    await page.evaluate(fn);
    await sleep(500);
    const lay = await overlaps(page);
    check(lay.length === 0, `手機橫放${name}時版面重疊：${lay.join('、')}`);
    await shot(label);
    await sleep(4500);
  }
  // 轉成直放：物品列要移到搖桿和按鈕上面，小地圖到時鐘下面
  await page.setViewportSize({ width: 393, height: 852 });
  await sleep(500);
  c = await hudCover(page);
  check(c.phone, '393×852 也要用手機版面');
  await page.evaluate(() => { toast('撿到了' + itemName('bulb1'), 'item'); showBulbCard(1); startNight(); });
  await sleep(500);
  const lay = await overlaps(page);
  check(lay.length === 0, `手機直放天黑時版面重疊：${lay.join('、')}`);
  await shot('4-portrait');
});

await scenario('book', '怪物圖鑑（沒見過的只有問號；見過的卡片上是會動的 3D 怪物：三個世界各拍一張；舊存檔會照進度標成見過；?model= 看第五世界七隻怪物的模型）', { limit: 180000 }, async ({ page, shot, check }) => {   // 圖鑑一頁有十幾隻重做過的 3D 怪物一起畫，軟體算繪很慢
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForSelector('#btnDex');
  await page.click('#btnDex'); await page.click('#dex2 [data-dex="book"]');   // 第一大世界的主選單也是「圖鑑」→ 四種（設計師第十一次紙條 33）
  await sleep(1500);
  const stat = () => page.evaluate(() => ({ ok: Renderer.book.ok(), stages: document.querySelectorAll('#bookList .stage:not(.unseen)').length, unseen: document.querySelectorAll('#bookList .stage.unseen').length, cards: document.querySelectorAll('#bookList .card').length, rendered: Renderer.book.stats.rendered, built: Renderer.book.stats.built, note: !document.getElementById('bookUnseen').classList.contains('hidden') }));
  // 全新的玩家：什麼都沒見過，每張卡片都是問號
  let s = await stat();
  check(s.cards > 0 && s.unseen === s.cards && s.stages === 0 && s.note, `沒見過的怪物要顯示問號（${s.unseen}/${s.cards}）`);
  await shot('0-unseen');
  // 見過第一世界的怪物（在你 8 格內出現超過 1 秒就算）：卡片變成 3D 怪物
  await page.evaluate(() => { for (const m of BESTIARY) if ((m.world || 1) === 1) markSeen(m.kind || 'f:' + m.flower); showBookPage(1); });
  await sleep(2500);
  s = await stat();
  check(s.ok && s.stages === s.cards && s.unseen === 0, `見過的怪物要用 3D 舞台（${s.stages}/${s.cards}）`);
  check(s.rendered > 0 && s.built > 0, `圖鑑要畫出 3D 怪物（畫了 ${s.rendered} 次、建了 ${s.built} 隻）`);
  await shot('1-world1');
  await page.evaluate(() => { document.querySelector('#book .panel').scrollTop = 99999; });
  await sleep(1500);
  await shot('1b-world1-scrolled');
  // 第二世界：新怪物還沒見過是問號，第一世界來的怪物已經見過
  await page.click('#bookTabs button[data-w="2"]');
  await sleep(1500);
  s = await stat();
  check(s.unseen === 5 && s.stages > 0, `第二世界的 5 隻新怪物要是問號、第一世界來的要有 3D（問號 ${s.unseen}、3D ${s.stages}）`);
  const before = s.built;
  await page.evaluate(() => { for (const m of BESTIARY) markSeen(m.kind || 'f:' + m.flower); showBookPage(2); });
  await sleep(1500);
  await shot('2-world2');
  // 往下捲：捲到面板外面的不畫，下面的第二世界怪物要建出新的模型
  await page.evaluate(() => { document.querySelector('#book .panel').scrollTop = 99999; });
  await sleep(2500);
  s = await stat();
  check(s.built > before && s.unseen === 0, `見過第二世界的怪物要建出新的模型（建了 ${s.built} 隻）`);
  await shot('3-scrolled');
  // 第三世界：每張卡片都寫著九級裡的哪一級（蕈裂鬼將級、熔岩暴君和墮落戰神判官級、檮杌羅剎級），邊框是那一級的顏色；上面有九級的說明列
  await page.click('#bookTabs button[data-w="3"]');
  await sleep(2500);
  s = await stat();
  const gr = await page.evaluate(() => ({
    grades: [...document.querySelectorAll('#bookList .card .grade')].map(e => e.textContent),
    cards: document.querySelectorAll('#bookList .card').length,
    border: getComputedStyle(document.querySelector('#bookList .card.g-rakshasa .stage')).borderTopColor,
    legend: document.querySelectorAll('#bookGrades .gtag').length,
  }));
  check(s.stages === s.cards && gr.grades.length === gr.cards && gr.grades.filter(g => g === '判官級').length === 2 && gr.grades.includes('羅剎級') && gr.grades.includes('鬼將級'), `第三世界每張卡片都要寫等級（${gr.grades.join('、')}）`);
  check(gr.border === 'rgb(255, 138, 42)' && gr.legend === 21, `檮杌的卡片邊框要是羅剎級的橘色、上面要有等級的說明列（原本九級，第九次紙條多了 12 級）（邊框 ${gr.border}、說明 ${gr.legend} 級）`);
  await shot('4-world3');
  await page.evaluate(() => { document.querySelector('#book .panel').scrollTop = 99999; });
  await sleep(1500);
  await shot('5-world3-scrolled');
  await page.click('#btnBookBack'); await page.click('#btnDexBack');
  check(await page.evaluate(() => !document.getElementById('title').classList.contains('hidden')), '返回要回到主選單');
  // 舊玩家：有存檔（第一世界第 5 天）但沒有見過的紀錄 → 第 1～4 夜登場的怪物自動標成見過，第 5 夜的「它」還是問號
  await page.evaluate(() => {
    localStorage.setItem('home99_progress_v1', JSON.stringify({ w2: false }));
    localStorage.setItem('home99_save_v1', JSON.stringify({ v: 1, day: 5, diff: 'normal', world: 1, p: { x: 19.5, y: 23, hp: 100, san: 100, hunger: 100, bat: 100, flashLv: 1 }, inv: { bulb1: 1 }, sockets: [], lamps: [], containers: {}, stats: { searched: 0, dissolved: 0, bestTier: 1 } }));
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('#btnDex');
  const mig = await page.evaluate(() => { const s = seenSet(); return { stick: s.has('stick'), momo: s.has('momo'), tall: s.has('tall'), grass: s.has('grass') }; });
  check(mig.stick && mig.momo && !mig.tall && !mig.grass, `舊存檔要照進度標成見過（火柴人 ${mig.stick}、鳥腳女 ${mig.momo}、它 ${mig.tall}、草叢人 ${mig.grass}）`);
  // 看模型（?model=cradle）：還沒有第五世界，搖籃囈語先用這個看；拖曳會轉，返回之後圖鑑照常
  await page.goto(BASE + '?model=cradle', { waitUntil: 'load' });
  const built5 = await page.waitForFunction(() => window.Renderer && Renderer.book.stats.built > 0 && !document.getElementById('book').classList.contains('hidden'), null, { timeout: 30000 }).then(() => true, () => false);
  const mv = await page.evaluate(() => ({ title: document.querySelector('#book h2').textContent, stage: !!document.querySelector('#bookList .model-stage'), cards: document.querySelectorAll('#bookList .card').length }));
  check(built5 && mv.stage && mv.cards === 0 && mv.title.includes('搖籃囈語'), `?model=cradle 要打開搖籃囈語的大舞台（${JSON.stringify(mv)}）`);
  await sleep(1500);
  await shot('6-cradle');
  const box = await page.locator('#bookList .model-stage').boundingBox();
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.5); await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.55, { steps: 6 }); await page.mouse.up();
  await sleep(1200);
  await shot('7-cradle-turned');
  await page.click('#btnBookBack');
  await page.click('#btnDex'); await page.click('#dex2 [data-dex="book"]');
  await sleep(1500);
  const back = await page.evaluate(() => ({ title: document.querySelector('#book h2').textContent, cards: document.querySelectorAll('#bookList .card').length, tabs: getComputedStyle(document.getElementById('bookTabs')).display }));
  check(back.title === '生物圖鑑' && back.cards > 0 && back.tabs !== 'none', `看完模型返回，再打開圖鑑要照常（${JSON.stringify(back)}）`);
  // 記憶洩漏源（22 公尺高）、白日夢（16 公尺長）：舞台放大來看
  for (const [kind, name] of [['leak', '記憶洩漏源'], ['daydream', '白日夢'], ['slice', '夢境切片'], ['gaze', '404視線'], ['green', '綠溫室'], ['clone', '複製人']]) {
    await page.goto(BASE + '?model=' + kind, { waitUntil: 'load' });
    const built = await page.waitForFunction(() => window.Renderer && Renderer.book.stats.built > 0 && !document.getElementById('book').classList.contains('hidden'), null, { timeout: 30000 }).then(() => true, () => false);
    check(built && await page.evaluate(n => document.querySelector('#book h2').textContent.includes(n), name), `?model=${kind} 要打開${name}的大舞台`);
    await sleep(1500);
    await shot('8-' + kind);
  }
});

await scenario('w5', '第五世界（?world=5&kit=1）：80×80 沒有天花板的草原、白天 6 分鐘晚上 5 分鐘、砍樹（掉木頭方塊和木柴、樹樁、2 天後長回來）、舊的木板和門還放得下、樹上和花上長的東西、釣魚、沐浴球丟進水裡洗出東西、工作台的合成書做方塊、用方塊蓋房子（一格一格放、往上疊、矮洞要蹲、怪物會打）、水可以踩進去、12 天的天氣（下雨、雷暴雨打雷、霧）、7 隻新怪物晚上出來（不會出錯）（貼圖是預先做好的圖檔）、圖鑑的第五世界、存檔讀檔砍倒的樹', {}, async ({ page, shot, check }) => {
  await page.goto(BASE + '?world=5&kit=1', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play');
  await sleep(2000);
  const info = await page.evaluate(() => ({ world: curWorld, w: MAP_W, h: MAP_H, day: DAY_LEN, night: NIGHT_LEN, bag: bagUsed(), trees: FURN.filter(f => f.type === 'tree5').length, flowers: FURN.filter(f => f.type === 'flower5').length, water: W5MAP.water.size, grown: G.pickups.filter(p => p.s).length, loose: G.loose4.length, blk: G.inv.blk1 || 0, kitBlk: G.pickups.filter(p => p.id === 'blk1' || p.id === 'blk5').length, bench: !!FURN_BY_ID.bench5, bath: !!FURN_BY_ID.bath5, ceil: Renderer.dbg().scene.children.length > 0 }));
  check(info.world === 5 && info.w === 80 && info.h === 80, `第五世界的地圖要是 80×80（世界 ${info.world}、${info.w}×${info.h}）`);
  check(info.day === 360 && info.night === 300, `白天 6 分鐘、晚上 5 分鐘（${info.day}／${info.night} 秒）`);
  check(info.trees > 120 && info.flowers > 100 && info.water > 300, `草原上要有樹、花、池塘和河（樹 ${info.trees}、花 ${info.flowers}、水 ${info.water} 格）`);
  check(info.grown > 60, `樹上和花上要長著東西（${info.grown} 個）`);
  check(info.bench && info.bath && info.blk === 0 && info.kitBlk === 3, `起點旁邊要有工作台、沐浴球機；12 個木頭方塊放在起點旁邊的地上、不塞進背包（背包 ${info.blk} 個；地上連 kit 的兩堆共 ${info.kitBlk} 堆）`);
  check(info.bag <= 16, `kit 帶的東西不能超過背包 16 格（${info.bag} 格）`);
  await page.evaluate(() => { G.t = 100; Object.assign(G.p, { x: 40.5, y: 44.5, face: -Math.PI / 2, pitch: 0.02 }); });
  await sleep(1500);
  await shot('1-meadow');
  // 砍樹：看著樹按住 E 砍 3 下，樹倒了掉 2 片板子和木柴，留下樹樁
  const chop = await page.evaluate(() => {
    const f = FURN.filter(o => o.type === 'tree5' && !o.cut).sort((a, b) => Math.hypot(a.x - 40, a.y - 40) - Math.hypot(b.x - 40, b.y - 40))[0];
    const spot = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => ({ x: f.x + 0.5 + dx * 1.0, y: f.y + 0.5 + dy * 1.0 })).find(q => walkable(q.x, q.y));
    Object.assign(G.p, { x: spot.x, y: spot.y, face: Math.atan2(f.y + 0.5 - spot.y, f.x + 0.5 - spot.x), pitch: 0 });
    const t = getTarget(), loose0 = G.pickups.filter(p => p.id === 'blk1').reduce((s, p) => s + p.n, 0), pk0 = G.pickups.filter(p => p.id === 'wood').length;
    for (let i = 0; i < 3; i++) { const tt = getTarget(); if (tt && tt.id && tt.id.startsWith('tree:')) tt.action(); }
    return { label: t && t.label, cut: !!f.cut, solid: solid[f.y][f.x], planks: G.pickups.filter(p => p.id === 'blk1').reduce((s, p) => s + p.n, 0) - loose0, wood: G.pickups.filter(p => p.id === 'wood').length - pk0, id: f.id };
  });
  check(chop.label === '砍樹' && chop.cut && !chop.solid, `看著樹按住 E 砍 3 下樹要倒（「${chop.label}」、倒了 ${chop.cut}、還擋路 ${chop.solid}）`);
  check(chop.planks === 4 && chop.wood === 1, `樹倒了要掉 4 個木頭方塊和木柴（方塊 ${chop.planks}、木柴 ${chop.wood}）`);
  await sleep(800);
  await shot('2-chopped');
  // 撿起樹掉的木板放下來當牆、再放一扇門：第五世界沒有蓋賣場，畫板子要的貼圖要自己準備（以前放下木板就當機）
  const wall = await page.evaluate(() => {
    const out = { t0: G.time };
    window.__pt5 = { home: G.home, tip: G.ev.wallTip, x: G.p.x, y: G.p.y };
    Object.assign(G.p, { x: 40.5, y: 52.5, face: 0, pitch: 0 });
    for (const door of [false, true]) {
      G.hand = null;
      holdThing({ k: 'plank', tier: door ? 2 : 1, door });   // 第五世界現在用方塊蓋，但舊存檔的板子和木門還是要能放
      Object.assign(G.bld, { dist: 1.0, rx: 0, ry: 0, rz: 0 });
      if (door) G.p.y = 56.5;
      const g = ghost4(); place4();
      out[door ? 'door' : 'wood'] = { ok: g && g.ok, why: g && g.why, placed: !G.hand };
    }
    out.n = G.b4.list.length;
    return out;
  });
  await sleep(1500);
  const wall2 = await page.evaluate(t0 => ({ ran: G.time > t0 }), wall.t0);
  check(wall.wood.placed && wall.door.placed && wall.n === 2 && wall2.ran, `第五世界放下木板當牆、放門（舊存檔的板子、合成的木門），遊戲要繼續跑（${JSON.stringify({ ...wall, ...wall2 })}）`);
  await page.evaluate(() => { Object.assign(G.p, { x: 37.5, y: 54.5, face: 0, pitch: 0 }); });
  await sleep(1000);
  await shot('2b-wall');
  // 拆掉，家和第一片板子的提示也還原（後面的檢查照沒蓋過房子算）
  await page.evaluate(() => { for (const w of [...G.b4.list]) removeWall(w); const s = window.__pt5; G.home = s.home; G.ev.wallTip = s.tip; Object.assign(G.p, { x: s.x, y: s.y }); b4Changed(); });
  // 樹上長的東西：看著它按 E 摘下來
  const fruit = await page.evaluate(() => {
    const pk = G.pickups.filter(p => p.s && FURN_BY_ID[p.s].type === 'tree5' && !FURN_BY_ID[p.s].cut)[0];
    const f = FURN_BY_ID[pk.s], a = Math.atan2(pk.y - f.y - 0.5, pk.x - f.x - 0.5), x = pk.x + Math.cos(a) * 0.9, y = pk.y + Math.sin(a) * 0.9;
    Object.assign(G.p, { x, y, face: a + Math.PI, pitch: Math.atan2(pk.z + 0.1 - 1.5, 0.9) });
    if (!walkable(x, y)) return { skip: true };
    while (bagUsed() >= BAG_SLOTS) delete G.inv[invList().find(i => i !== pk.id)];
    const lp = lookedPickup4();
    if (lp) takePickup4(lp.pk);
    return { looked: !!lp, got: !G.pickups.includes(pk), id: pk.id };   // 硬幣、燈泡不會進背包，看樹上的東西有沒有被拿走
  });
  check(fruit.skip || (fruit.looked && fruit.got), `看著樹上的東西按 E 要摘得下來（${JSON.stringify(fruit)}）`);
  // 釣魚：站在水邊看著水按住 E
  const fish = await page.evaluate(() => {
    for (const k of W5MAP.water) {
      const [x, y] = k.split(',').map(Number);
      for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) if (walkable(x + dx + 0.5, y + dy + 0.5)) {
        Object.assign(G.p, { x: x + dx + 0.5, y: y + dy + 0.5, face: Math.atan2(-dy, -dx), pitch: -0.2 });
        while (bagUsed() >= BAG_SLOTS - 1) delete G.inv[invList().find(i => i !== 'bathbomb')];
        const t = getTarget(), n0 = Object.values(G.inv).reduce((a, b) => a + b, 0), c0 = G.coins;
        if (t && t.id === 'fish5') t.action();
        return { label: t && t.label, hold: t && t.hold, got: Object.values(G.inv).reduce((a, b) => a + b, 0) > n0 || G.coins > c0 };
      }
    }
    return {};
  });
  check(fish.label === '釣魚' && fish.got, `站在水邊看著水按住 E 要釣到東西（「${fish.label}」、釣到 ${fish.got}）`);
  // 沐浴球：在水邊選它按 Q 丟進水裡，冒泡之後岸邊浮上來 2～4 樣東西
  const bath = await page.evaluate(() => {
    G.inv.bathbomb = 2; G.selId = 'bathbomb';
    const n0 = G.pickups.length, c0 = G.coins;
    useSelected();
    const fizz = (G.bath5 || []).length;
    updateBath5(2.1);
    return { fizz, left: G.inv.bathbomb, washed: G.pickups.length - n0 + (G.coins - c0) / 2 };   // 洗出來的硬幣直接給丟的人（一次 2 枚）
  });
  check(bath.fizz === 1 && bath.left === 1 && bath.washed >= 2 && bath.washed <= 4, `沐浴球丟進水裡要冒泡、洗出 2～4 樣東西（${JSON.stringify(bath)}）`);
  await sleep(600);
  await shot('3-water');
  // 工作台：打開合成書，2 根木柴做 4 個木頭方塊（放進背包）
  const craft = await page.evaluate(() => {
    const b = FURN_BY_ID.bench5;
    Object.assign(G.p, { x: b.x + 1, y: b.y + 2.2, face: -Math.PI / 2, pitch: 0 });
    G.hand = null; G.inv.wood = 6;
    const t = getTarget();
    if (t && t.id === 'bench5') t.action();
    const opened = mode === 'modal' && document.getElementById('mTitle').textContent.includes('合成書');
    const n0 = G.inv.blk1 || 0;
    modalAct('cube');
    closeModal();
    return { label: t && t.label, opened, made: (G.inv.blk1 || 0) - n0, wood: G.inv.wood };
  });
  // 水可以踩進去（設計師第六次紙條）：水不是牆、河床比草地低、在水裡走得慢；橋上不算在水裡
  const wade = await page.evaluate(() => {
    const [px, py] = W5MAP.ponds[0], b = W5MAP.bridges[0], keep = { x: G.p.x, y: G.p.y };
    Object.assign(G.p, { x: px + 0.5, y: py + 0.5, z: 0 });
    const r = { walk: walkable(px + 0.5, py + 0.5), wall: isWall(px, py), bed: floorH(px + 0.5, py + 0.5), wading: wading(G.p.x, G.p.y), slow: speedMult4(), bridge: floorH(b.x + 0.5, b.y + 0.5), bridgeWade: wading(b.x + 0.5, b.y + 0.5) };
    Object.assign(G.p, keep);
    return r;
  });
  check(wade.walk && !wade.wall && wade.bed < -0.4 && wade.wading && wade.slow < 0.7 && wade.bridge === 0 && !wade.bridgeWade, `水要可以踩進去：不是牆、河床比較低、在水裡走得慢，橋上不算（${JSON.stringify(wade)}）`);
  check(craft.opened && craft.made === 4 && craft.wood === 4, `工作台要打開合成書、用 2 根木柴做出 4 個木頭方塊（${JSON.stringify(craft)}）`);
  // 方塊（設計師第六次紙條：木板改為方塊，像麥塊一樣）：選方塊按 Q 放在看著的地上，再看著它放會接在旁邊、疊在上面；
  // 站得上去（跳得上一格）、兩層高跟牆一樣、留一格矮洞要蹲著才鑽得過去、圍起來算在家、頭上有方塊淋不到雨、怪物會打、看著按 E 拿回來、存檔讀檔
  const vox = await page.evaluate(() => {
    const out = {}, p = G.p, keep = { home: G.home, x: p.x, y: p.y, sel: G.selId };
    G.hand = null; G.inv.blk1 = 60;
    Object.assign(p, { x: 44.5, y: 47.5, z: 0, vz: 0, face: -Math.PI / 2, pitch: -0.45, crouch: false });
    G.selId = 'blk1';
    const a0 = aim5().put; useSelected();
    out.first = a0 && voxAt5(a0.x, a0.y, 0) ? [a0.x, a0.y, a0.z] : null; out.used = 60 - G.inv.blk1;
    p.pitch = -0.2; const a1 = aim5(); out.onTop = !!(a1.hit && a1.put && (a1.put.z === 1 || a1.put.y === a0.y + 1));
    const tc = []; addTargets5(tc); const t = tc.find(c => c.id.startsWith('vox:')); out.take = t && t.label;
    if (t && t.action) t.action(); out.back = !voxAt5(a0.x, a0.y, 0) && G.inv.blk1 === 60;
    // 一間 4×4 的小屋：牆兩層、屋頂一層，南邊留一個只有上面一塊的矮洞
    for (let x = 50; x <= 53; x++) for (let y = 50; y <= 53; y++) {
      const edge = x === 50 || x === 53 || y === 50 || y === 53;
      if (edge) { if (!(x === 51 && y === 53)) setVox5(x, y, 0, 1); setVox5(x, y, 1, 1); }
      setVox5(x, y, 2, 1);
    }
    Object.assign(p, { x: 51.5, y: 51.5, z: 0 });
    out.home = enclosure4(51, 51).inside; out.shelter = sheltered4(51.5, 51.5); out.wall = isWall(50, 50) && !isWall(51, 53); out.head = headroom4(51.5, 51.5, 0);
    Object.assign(p, { x: 51.5, y: 52.6 }); moveWho = null; move(p, 0, 1.2, PLAYER_R); out.stand = p.y < 52.8;
    p.crouch = true; move(p, 0, 1.6, PLAYER_R); out.crawl = p.y > 53.8; p.crouch = false;
    Object.assign(p, { x: 55.5, y: 51.5, z: 0, vz: 0, face: Math.PI }); tryJump(); let top = 0; keys.w = true; for (let i = 0; i < 40; i++) { updatePlayer(0.05); top = Math.max(top, p.z); } keys.w = false;
    out.jump = top;
    Object.assign(p, { x: 51.5, y: 51.5, z: 3, vz: 0 }); out.roofTop = groundUnder(p.x, p.y);
    const f = computeFlow4(51, 51, ''); out.flow = f[55][51] > 4 && f[55][51] < Infinity;
    const e = spawnEnemy('shadow', { x: 51.5, y: 54.45 }); e.spawn = 0; e.wallAhead = { vox: true, x: 51, y: 53 };
    const hp0 = voxAt5(51, 53, 1).hp; for (let i = 0; i < 10; i++) bash4(e, 0.1); out.bash = voxAt5(51, 53, 1) ? voxAt5(51, 53, 1).hp < hp0 : true;
    G.enemies = G.enemies.filter(x => x !== e);
    const n = voxList5().length, sv = JSON.parse(JSON.stringify(save4()));
    out.saved = sv.w5 ? sv.w5.vox.length === n : (JSON.parse(JSON.stringify(save5())).vox.length === n);
    loadVox5(JSON.parse(JSON.stringify(save5())).vox); out.loaded = voxList5().length === n;
    for (const [x, y, z] of voxList5()) delVox5(x, y, z);
    Object.assign(p, { x: keep.x, y: keep.y, z: 0, vz: 0, pitch: 0 }); G.home = keep.home; G.selId = keep.sel;
    return out;
  });
  check(vox.first && vox.used === 1 && vox.onTop && vox.take && vox.take.includes('拿起木頭方塊') && vox.back, `方塊要放得到看著的地上、再放會接上去、看著按 E 拿回來（${JSON.stringify(vox)}）`);
  check(vox.home && vox.shelter && vox.wall && vox.head < 0.3 && vox.stand && vox.crawl && vox.jump > 0.95 && vox.roofTop === 3, `方塊蓋的小屋要算在家、淋不到雨、兩層高跟牆一樣、矮洞要蹲著才過得去、跳得上一格、站得上屋頂（${JSON.stringify(vox)}）`);
  check(vox.flow && vox.bash && vox.saved && vox.loaded, `怪物要會打擋路的方塊、存檔讀檔方塊都在（${JSON.stringify(vox)}）`);
  await page.evaluate(() => { for (let x = 50; x <= 52; x++) for (let z = 0; z < 2; z++) setVox5(x, 50, z, 1); setVox5(53, 50, 0, 5); setVox5(51, 50, 2, 1); Object.assign(G.p, { x: 51.5, y: 54, face: -Math.PI / 2, pitch: 0.05 }); G.selId = 'blk1'; });
  await sleep(1000);
  await shot('4-cubes');
  // 天氣：第 7 天雷暴雨（打雷、閃電）、第 2 天下雨加起霧、第 3 天寒寂之境；下雨有雨聲
  const wx = await page.evaluate(() => {
    const out = {};
    G.day = 7; out.storm = rain5(); G.ev.boltT = 0; updateWeather5(0.016); out.flash = G.flash5 > 0; out.bolt = !!G.bolt5;
    G.day = 2; out.rain = rain5(); out.fog = fog5();
    out.counts = Object.fromEntries(['rain', 'storm', 'cold', 'red', 'fog', 'acid'].map(k => [k, Object.values(W5_WEATHER).filter(l => l.includes(k)).length]));
    out.sound = typeof Sound.setRain === 'function';
    G.day = 1;
    return out;
  });
  check(wx.storm === 1 && wx.flash && wx.bolt, `雷暴雨的那天要打雷、有閃電（${JSON.stringify(wx)}）`);
  check(wx.rain > 0 && wx.fog === 1 && wx.sound, `第 2 天要下雨又起霧、有雨聲（${JSON.stringify(wx)}）`);
  const c = wx.counts;
  check(c.rain === 6 && c.storm === 1 && c.cold === 3 && c.red === 2 && c.fog === 2 && c.acid === 2, `12 天的天氣照設計圖：下雨 6、雷暴雨 1、寒寂之境 3、紅月 2、霧 2、酸雨 2（${JSON.stringify(c)}）`);
  await page.evaluate(() => { G.day = 2; Object.assign(G.p, { x: 40.5, y: 44.5, face: -Math.PI / 2, pitch: 0.05 }); });
  await sleep(1500);
  await shot('5-rain-fog');
  // 存檔讀檔：砍倒的樹讀回來還是倒的；2 天後長回來
  const sv = await page.evaluate(id => {
    const s = save4(), f = FURN_BY_ID[id];
    f.cut = null; furnGrid[f.y][f.x] = f; solid[f.y][f.x] = true;
    load5(s.w5);
    const back = !!f.cut && !solid[f.y][f.x];
    G.day = f.cut + 2; regrow5();
    return { back, regrown: !f.cut && solid[f.y][f.x], saved: (s.w5.cut || []).length };
  }, chop.id);
  check(sv.back && sv.regrown && sv.saved >= 1, `存檔要記得砍倒的樹、2 天後長回來（${JSON.stringify(sv)}）`);
  // 晚上：7 隻新怪物都叫出來動一動，不能出錯；手電筒照得到
  await page.evaluate(() => { G.day = 10; G.t = DAY_LEN - 0.05; Object.assign(G.p, { x: 40.5, y: 40.5, face: -Math.PI / 2, pitch: 0.1 }); });
  await page.waitForFunction(() => G.phase === 'night', null, { timeout: 20000 });
  const night = await page.evaluate(() => {
    const sched = G.ev.schedule.map(s => s.type);
    G.enemies = [];
    for (const k of ['daydream', 'gaze', 'slice', 'green', 'cradle', 'clone', 'leak']) {
      const e = spawnEnemy(k, k === 'leak' ? { x: 40.5, y: 18.5 } : { x: 40.5 + (Math.random() - 0.5) * 8, y: 33.5 + Math.random() * 3 });
      if (e) e.spawn = 0;
    }
    G.p.flash = true; G.p.bat = 100;
    for (let i = 0; i < 40; i++) updateEnemies(0.05);
    update5(0.05);
    return { kinds: G.enemies.map(e => e.kind), hp: Math.round(G.p.hp), sched };
  });
  check(['daydream', 'gaze', 'slice', 'green', 'cradle', 'clone', 'leak'].every(k => night.kinds.includes(k)), `第五世界的 7 隻新怪物都要能在晚上出現（${night.kinds.join('、')}）`);
  // 第 10 夜照排程會來記憶洩漏源
  check(night.sched.includes('leak'), `第 10 夜要排到記憶洩漏源（${night.sched.join('、')}）`);
  await page.evaluate(() => { G.p.hp = 100; G.p.san = 100; for (const e of G.enemies) { e.x = 40.5 + (e.x - 40.5) * 0.6; } });
  await sleep(2500);
  await shot('6-night-monsters');
  // 怪物的貼圖都是預先做好的圖檔（tex/m5-*.webp），不是當場畫的
  const m5 = await page.evaluate(() => Renderer.m5());
  check(Object.keys(m5).length >= 28 && Object.values(m5).every(v => v === 'file'), `第五世界怪物的貼圖都要從圖檔載入（${Object.entries(m5).filter(([, v]) => v !== 'file').map(([k, v]) => k + ' ' + v).join('、') || Object.keys(m5).length + ' 張'}）`);
  const book = await page.evaluate(() => BESTIARY.filter(m => monsterWorlds(m).includes(5)).map(m => m.kind || m.flower));
  check(['daydream', 'gaze', 'slice', 'green', 'cradle', 'clone', 'leak'].every(k => book.includes(k)), `圖鑑的第五世界要有 7 隻新怪物（${book.join('、')}）`);
});

await scenario('cut', '破關開門動畫（?cut=1）', {}, async ({ page, shot, check }) => {
  await page.goto(BASE + '?cut=1', { waitUntil: 'load' });
  await sleep(2500);
  const s = await state(page);
  check(s.mode === 'cutscene' && !(await page.$('#cutscene.hidden')), `要在播動畫（現在 mode：${s.mode}）`);
  await shot('1-cutscene');
  // 走進第二世界：先跳出來設定白天和晚上多長，開著的時候時間停著
  await page.evaluate(() => { CUT.t = CUT_SWITCH; });
  await page.waitForFunction(() => curWorld === 2 && CUT && CUT.switched, null, { timeout: 40000 });
  await page.evaluate(() => { CUT.t = CUT_END; });
  await page.waitForFunction(() => mode === 'modal', null, { timeout: 30000 });
  const t0 = await page.evaluate(() => ({ t: G.t, len: [DAY_LEN, NIGHT_LEN] }));
  await page.click('#mBody [data-act="len:min"]');
  await sleep(600);
  await shot('2-len');
  const t1 = await page.evaluate(() => ({ t: G.t, len: [DAY_LEN, NIGHT_LEN], def: DAY_SECS[2] }));
  check(t0.len.join() === '180,150' && t1.len.join() === '90,90' && t1.t === t0.t, `走進下一關時可以設定白天和晚上多長，設定的時候時間停著（${JSON.stringify([t0, t1])}）`);
  await closeLen(page);
  check(await page.evaluate(() => JSON.parse(localStorage.getItem('home99_save_v1')).len.join() === '90,90'), '設定的時間要存進存檔');
});

await scenario('cut2', '第二到第三世界的過場動畫（?cut=2）：月台上車（乘客活著）、睡著、醒來乘客都死了、進第三世界第 1 天', {}, async ({ page, shot, check }) => {
  await page.goto(BASE + '?cut=2', { waitUntil: 'load' });
  await sleep(2000);
  let s = await state(page);
  check(s.mode === 'cutscene' && !(await page.$('#cutscene.hidden')), `要在播動畫（現在 mode：${s.mode}）`);
  // 低 FPS 下動畫時間走很慢，直接撥到月台那一段、醒來那一段各拍一張
  await page.evaluate(() => { CUT.t = CUT2.walk + 0.3; });
  await sleep(1500);
  const c1 = await page.evaluate(() => ({ world: curWorld, alive: CUT.alive, text: document.getElementById('cutText').textContent, x: Math.round(CUT.cam.x), y: Math.round(CUT.cam.y) }));
  check(c1.world === 3 && c1.alive && c1.text.includes('旅行'), `月台那一段要在第三世界、乘客還活著（世界 ${c1.world}、字幕「${c1.text}」）`);
  const alive1 = await page.waitForFunction(() => Renderer.pax().list.every(p => p.state === 'alive'), null, { timeout: 15000 }).then(() => true).catch(() => false);
  check(alive1, '月台那一段車上的乘客要是活的（睜著眼、膚色正常）');
  await shot('1-platform');
  await page.evaluate(() => { CUT.t = CUT2.wake + 1.5; });
  await sleep(1500);
  const c2 = await page.evaluate(() => ({ alive: CUT.alive, moving: CUT.moving, k: G.train.k, text: document.getElementById('cutText').textContent }));
  check(!c2.alive && c2.moving && c2.k > 0 && c2.text.includes('死了'), `醒來那一段乘客要死了、列車在開（字幕「${c2.text}」）`);
  const dead2 = await page.waitForFunction(() => Renderer.pax().list.every(p => p.state === 'dead'), null, { timeout: 15000 }).then(() => true).catch(() => false);
  check(dead2, '醒來那一段車上的乘客要都死了（閉著眼、臉色灰白）');
  await shot('2-wake');
  await page.evaluate(() => { CUT.t = CUT2.end - 0.2; });
  await closeLen(page);
  s = await state(page);
  check(s.day === 1 && s.phase === 'day' && s.hud, `動畫結束要進第三世界第 1 天早上（現在：${s.label}）`);
  check(await page.evaluate(() => w3Unlocked() && G.inv.pan >= 1 && Object.keys(G.inv).length >= 2), '第三世界要解鎖、背包要帶過去（平底鍋和裝在燈座上的燈泡）');
  await sleep(800);
  await shot('3-day1');
});

await scenario('w4', '第四世界第 1 天（?world=4&kit=1）：100×76 的大賣場、架上真的東西（拿起、放下再撿回來）、2×2 公尺的正方形板子疊高蓋牆圍成家、屋頂、沒有早晨禮物和電箱、電視的梗圖、口哨的紅色影子、寒寂之境的蠟燭和檯燈取暖、斜放 45° 的牆、45° 斜坡接屋頂、屋頂底下跳會撞頭、從貨架拿長鋁梯自己架、貨架每一層都站得上去（要蹲）、屋頂可以放在 4 公尺、板子加厚、燈放在桌上、電視、檯燈的光不穿牆、搬家具、背包 16 格、火爐、存檔讀檔、舊存檔', {}, async ({ page, shot, check }) => {
  await page.goto(BASE + '?world=4&kit=1', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play');
  await sleep(2000);
  const s = await state(page);
  check(s.hud && s.day === 1 && s.phase === 'day', `要在第四世界第 1 天早上（現在：${s.label}）`);
  const info = await page.evaluate(() => ({ world: curWorld, w: MAP_W, h: MAP_H, loose: G.loose4.length, day: DAY_LEN, night: NIGHT_LEN, bag: bagUsed(), piles: FURN.filter(f => f.type === 'plankpile' && f.count > 0).length, staff: G.enemies.filter(e => e.kind === 'staff' && e.idle).length }));
  check(info.world === 4 && info.w === 100 && info.h === 76, `第四世界的地圖要是 100×76（世界 ${info.world}、${info.w}×${info.h}）`);
  check(info.day === 300 && info.night === 240, `白天 5 分鐘、晚上 4 分鐘（${info.day}／${info.night} 秒）`);
  check(info.loose >= 4 && info.piles >= 10, `入口旁邊的地上要有板子、倉儲區要有板材堆（地上 ${info.loose} 片、板材堆 ${info.piles} 堆）`);
  check(info.bag <= 16, `kit 帶的東西不能超過背包 16 格（${info.bag} 格）`);
  check(info.staff >= 2, `白天賣場裡要站著不動的店員（${info.staff} 隻）`);
  await page.evaluate(() => { G.t = 100; Object.assign(G.p, { x: 49.5, y: 61.5, face: -Math.PI / 2, pitch: 0 }); });
  await sleep(1500);
  await shot('1-store');
  // 架上真的東西（設計師：東西就直接是實體）：看著它按 E 拿起來；放在地上之後還能再撿回來；第四世界的燈泡叫「檯燈」
  const items = await page.evaluate(() => {
    const shelf = G.pickups.filter(pk => pk.s).length;
    const pk = G.pickups.find(p => p.s && FURN_BY_ID[p.s].type === 'goods4' && p.z < 1.2 && p.id !== 'coin');
    Object.assign(G.p, { x: pk.x + Math.cos(pk.a), y: pk.y + Math.sin(pk.a), face: pk.a + Math.PI, pitch: Math.atan2(pk.z + 0.1 - 1.5, 1) });
    const t = getTarget(), id = pk.id, n0 = G.inv[id] || 0;
    if (t && t.action) t.action();
    const took = (G.inv[id] || 0) > n0 || (G.hand && G.hand.id === id);
    // 放在地上，再看著它撿回來（背包先空出一格，撿回來才不會變成手上的第 17 個）
    G.hand = null;
    while (bagUsed() >= BAG_SLOTS) { const o = invList().find(x => x !== id); delete G.inv[o]; }
    G.inv[id] = Math.max(G.inv[id] || 0, 1); G.selId = id;
    const c0 = G.inv[id]; dropSelected4(false);
    const dropped = G.pickups.find(p => p.id === id && !p.s && Math.hypot(p.x - G.p.x, p.y - G.p.y) < 1.2);
    if (dropped) G.p.pitch = -Math.atan2(1.4, Math.max(0.05, Math.hypot(dropped.x - G.p.x, dropped.y - G.p.y)));
    const lp = lookedPickup4(); if (lp) takePickup4(lp.pk);
    const back = (G.inv[id] || 0) === c0;
    G.hand = null;
    return { shelf, label: t && t.label, took, dropped: !!dropped, back, lamp: bulbName(1), flash7: FLASH_TIERS[7].name };
  });
  check(items.shelf > 60, `架子上要擺著真的東西（${items.shelf} 個）`);
  check(items.took && items.label && items.label.startsWith('拿起'), `看著架上的東西按 E 要拿起來（「${items.label}」）`);
  check(items.dropped && items.back, `放在地上的東西要能再撿回來（放下 ${items.dropped}、撿回 ${items.back}）`);
  check(items.lamp.includes('檯燈') && items.flash7.startsWith('星晃'), `第四世界的燈泡叫檯燈、第 7 級手電筒叫星晃（${items.lamp}、${items.flash7}）`);
  // 撿地上的板子（E 的互動）→ 預覽是綠色 → 放下變成一面牆；第一次放牆會自動記成家
  const first = await page.evaluate(() => {
    const l = G.loose4[0];
    Object.assign(G.p, { x: l.x, y: l.y + 0.5, face: -Math.PI / 2, pitch: -0.6 });
    const t = getTarget();
    if (t && t.action) t.action();
    const held = G.hand && G.hand.k === 'plank';
    Object.assign(G.p, { x: 54.5, y: 71.5, face: 0, pitch: 0 }); G.bld.dist = 1.1;
    const g = ghost4(), n0 = G.b4.n;
    place4();
    return { label: t && t.label, held, ok: g && g.ok, kind: g && g.kind, placed: G.b4.n - n0, home: !!G.home, hand: G.hand };
  });
  check(first.held && first.label && first.label.includes('板子'), `對著地上的板子按 E 要拿起來（互動「${first.label}」）`);
  check(first.ok && first.kind === 'wall' && first.placed === 1 && first.home && !first.hand, `拿著板子按 E 要放下一面牆、記成家（預覽 ${first.kind}/${first.ok}、放了 ${first.placed} 片、家 ${first.home}）`);
  // 用 2×2 公尺的板子圍出 4×4 的家（x 51～54、y 69～72）：每面牆 2 片（西北是玻璃、南邊一扇對開的木門），上面蓋 4 片屋頂（屋頂是繞 X 轉 90°）
  const house = await page.evaluate(() => {
    const out = [];
    const put = (tier, door, pos, rx = 0) => {
      holdThing({ k: 'plank', tier, door });
      Object.assign(G.p, pos); Object.assign(G.bld, { dist: 1.1, rx, ry: 0, rz: 0 });
      const g = ghost4(); out.push(g && g.ok ? '' : `${JSON.stringify(pos)}:${g && g.why}`);
      place4();
      if (G.hand) G.hand = null;
    };
    put(1, false, { x: 52, y: 69 - 1.1, face: Math.PI / 2 }); put(2, false, { x: 54, y: 69 - 1.1, face: Math.PI / 2 });     // 北
    put(3, false, { x: 52, y: 73 - 1.1, face: Math.PI / 2 }); put(1, true, { x: 54, y: 73 - 1.1, face: Math.PI / 2 });      // 南（門）
    put(5, false, { x: 51 - 1.1, y: 70, face: 0 }); put(4, false, { x: 51 - 1.1, y: 72, face: 0 });                        // 西（玻璃）
    put(1, false, { x: 55 - 1.1, y: 70, face: 0 }); put(2, false, { x: 55 - 1.1, y: 72, face: 0 });                        // 東
    for (const x of [52, 54]) for (const y of [70, 72]) put(1, false, { x, y: y + 1.1, face: -Math.PI / 2 }, 90);
    Object.assign(G.p, { x: 52.6, y: 70.6, face: 0 });
    const door = stackAt('h', 53, 73), span = door && door[0].door && stackAt('h', 54, 73) === door;
    return { bad: out.filter(Boolean), walls: G.b4.n, roofs: roofList4().length, cells: G.b4.roofs.size, home: atHome4(), cover: sheltered4(G.p.x, G.p.y), span };
  });
  check(house.bad.length === 0, '每片板子都要放得下：' + house.bad.join('；'));
  check(house.walls === 9 && house.roofs === 4 && house.cells === 16, `要有 9 片 2×2 公尺的板子（8 片牆、1 片第一片）、4 片屋頂蓋住 16 格（${house.walls}／${house.roofs}／${house.cells}）`);
  check(house.span, '一片板子（門）要橫跨兩個格子的邊');
  check(house.home && house.cover, `站在圍起來、有屋頂的地方要算「在家裡」、淋不到雨（在家 ${house.home}、遮著 ${house.cover}）`);
  // 設計師第六次紙條：第四世界開始沒有早晨禮物、沒有電箱（不會停電）；電視會播梗圖
  const nogift = await page.evaluate(() => {
    const keep = { stock: G.stock, treasure: G.treasure, stats: G.nightStats, day: G.day };
    G.day = 3; G.nightStats = { kills: 9, caught: 0 }; prepareDay();
    const gift = G.gift, types = [];
    for (let i = 0; i < 20; i++) scheduleNight4(t => types.push(t), () => true, 6, 6, 1);
    const r = { gift, breaker: !!FURN_BY_ID.breaker, blackout: types.includes('blackout'), shows: Renderer.tvShows, tex: new Set([...Array(Renderer.tvShows)].map((_, k) => Renderer.tvShow(k).uuid)).size };
    Object.assign(G, { stock: keep.stock, treasure: keep.treasure, nightStats: keep.stats, day: keep.day });
    return r;
  });
  check(nogift.gift === null && !nogift.breaker && !nogift.blackout, `第四世界沒有早晨禮物、沒有電箱、不會停電（${JSON.stringify(nogift)}）`);
  check(nogift.shows >= 9 && nogift.tex === nogift.shows, `電視要有風景、廣告和梗圖共 9 張以上（${nogift.shows} 張、${nogift.tex} 張不一樣的）`);
  // 檯燈：選燈泡按 Q 會在前面放一盞檯燈；家裡的燈不會穿過牆照到外面（玻璃透光）
  const lamp = await page.evaluate(() => {
    Object.assign(G.p, { x: 52.5, y: 71.0, face: -Math.PI / 2 }); G.selId = 'bulb5';
    const n0 = G.lamps.length; useSelected(); buildLights();
    const L = G.lamps[G.lamps.length - 1];
    return { placed: G.lamps.length - n0, free: !!(L && L.free), inside: lightAt4(52.5, 69.5, 0), outsideWood: lightAt4(55.5, 69.5, 0), outsideGlass: lightAt4(50.5, 69.5, 0) };
  });
  check(lamp.placed === 1 && lamp.free, `選燈泡按 Q 要放一盞檯燈（放了 ${lamp.placed} 盞）`);
  check(lamp.inside > 0.1 && lamp.outsideWood === 0 && lamp.outsideGlass > 0, `家裡的燈不能穿過牆照到外面，玻璃要透光（裡面 ${lamp.inside.toFixed(2)}、木牆外 ${lamp.outsideWood.toFixed(2)}、玻璃外 ${lamp.outsideGlass.toFixed(2)}）`);
  // 寒寂之境：手上拿著蠟燭、躺在家裡的床上、亮著的檯燈旁邊，體溫都會回升（設計師）
  const warm = await page.evaluate(() => {
    const save = { cold: G.cold, sel: G.selId };
    G.cold = true; Object.assign(G.p, { x: 47.5, y: 66.5, temp: 50 });
    const t0 = G.p.temp; updateTemp4(1); const out = G.p.temp - t0;
    G.inv.candle = Math.max(G.inv.candle || 0, 1); G.selId = 'candle';
    const c0 = G.p.temp; updateTemp4(1); const candle = G.p.temp - c0;
    G.selId = save.sel;
    Object.assign(G.p, { x: 52.5, y: 70.4 }); const l0 = G.p.temp; updateTemp4(1); const lamp = G.p.temp - l0;
    G.cold = save.cold;
    return { out, candle, lamp };
  });
  check(warm.out < 0 && warm.candle > 0 && warm.lamp > 0, `寒寂之境：在賣場裡體溫往下掉、拿著蠟燭和在亮著的檯燈旁邊要回升（${JSON.stringify(warm)}）`);
  await page.evaluate(() => { Object.assign(G.p, { x: 56.2, y: 64.6, face: Math.PI / 2 + 0.55, pitch: -0.12 }); });
  await sleep(1500);
  await shot('2-house');
  // 搬家具：按住 E 拿起椅子，放在別的地方（3D 模型跟著重建）
  const chair = await page.evaluate(() => {
    const f = FURN.find(f => f.type === 'chair4' && !(zoneAt(f.x, f.y) || {}).cube);
    takeFurn4(f);
    const held = G.hand && G.hand.f === f;
    Object.assign(G.p, { x: 56.5, y: 70.5, face: 0 }); G.bld.dist = 1.4;
    const g = ghost4(); place4();
    return { held, ok: g && g.ok, x: f.x, y: f.y, solid: solid[f.y][f.x], hand: G.hand };
  });
  check(chair.held && chair.ok && chair.x === 57 && chair.y === 70 && chair.solid && !chair.hand, `椅子要能搬到別的地方（拿起 ${chair.held}、放在 ${chair.x},${chair.y}）`);
  // 背包 16 格：滿了以後新的東西只能拿在手上（第 17 個）；手上拿著板子就拿不了
  const bag = await page.evaluate(() => {
    const extra = Object.keys(ITEMS).filter(id => !G.inv[id] && ITEMS[id].kind === 'food');
    for (const id of extra) { if (bagUsed() >= BAG_SLOTS) break; addItem(id, 1); }
    const other = Object.keys(ITEMS).find(id => !G.inv[id] && ITEMS[id].kind === 'food');
    const full = bagUsed(), fitsEmpty = bagFits(other);
    holdThing({ k: 'plank', tier: 1 });
    const fitsHolding = bagFits(other);
    G.hand = null;
    return { full, fitsEmpty, fitsHolding };
  });
  check(bag.full === 16 && bag.fitsEmpty && !bag.fitsHolding, `背包 16 格滿了：空手還能拿第 17 個、拿著板子就不行（${bag.full} 格、空手 ${bag.fitsEmpty}、拿著板子 ${bag.fitsHolding}）`);
  // 火爐：丟木柴進去會燒、會發光、旁邊會暖
  const fire = await page.evaluate(() => {
    const f = FURN.find(f => f.type === 'fireplace4');
    G.inv.wood = Math.max(G.inv.wood || 0, 1);
    fuelFire4(f, 'wood'); buildLights();
    return { left: fireLeft4(f), lit: G.lights.some(L => L.fire), heat: heat4(f.x + 1, f.y + 1.5) };
  });
  check(fire.left > 0 && fire.lit && fire.heat > 0, `火爐丟木柴要會燒、發光、旁邊溫暖（還能燒 ${fire.left} 秒、火光 ${fire.lit}、暖 ${fire.heat}）`);
  // 存檔讀檔：牆、屋頂、搬過的家具、家都要留著
  const sv = await page.evaluate(() => {
    const data = JSON.parse(JSON.stringify(save4()));
    load4(data);
    const f = FURN.find(f => f.type === 'chair4' && f.x === 57 && f.y === 70);
    return { walls: G.b4.n, roofs: roofList4().length, chair: !!f, home: !!G.home, glass: G.b4.list.some(w => w.tier === 5 && w.hp === Infinity), door: G.b4.list.some(w => w.door), loose: G.loose4.length };
  });
  check(sv.walls === 9 && sv.roofs === 4 && sv.chair && sv.home && sv.glass && sv.door, `存檔讀回來牆、屋頂、家具、家都要在（${JSON.stringify(sv)}）`);
  // 斜放的牆（XYZ 也要有分 15°、45°、90°）：一次轉 45°，放下去是斜的、擋得住人，存檔讀回來還是斜的；吹口哨會看到紅點
  const free = await page.evaluate(() => {
    holdThing({ k: 'plank', tier: 1 });
    Object.assign(G.p, { x: 49.5, y: 64.5, face: -Math.PI / 2, pitch: 0 }); Object.assign(G.bld, { dist: 1.5, step: 45, axis: 'y' });
    rotateHand();
    const g = ghost4(); place4();
    const w = G.b4.list.find(w => w.free);
    const hit = w ? hitsWall4(w.cx, w.cy, PLAYER_R) : false;
    const back = w ? (load4(JSON.parse(JSON.stringify(save4()))), G.b4.list.some(x => x.free && Math.abs(x.ang - w.ang) < 0.01)) : false;
    const e = spawnEnemy('mimic', { x: 49.5, y: 55.5 }); if (e) e.spawn = 0;
    whistle4();
    return { kind: g && g.kind, ok: g && g.ok, deg: w ? Math.round(w.ang * 180 / Math.PI) : null, hit, back, dots: whistleDots4().filter(d => d.red).length };
  });
  await sleep(700);
  const sil = await page.evaluate(() => Renderer.whistle());
  check(free.kind === 'free' && free.ok && free.deg % 90 !== 0 && free.hit && free.back, `一次轉 45° 要放得下斜的牆、擋得住人、存檔讀回來（${JSON.stringify(free)}）`);
  check(free.dots > 0 && sil.red > 0, `吹口哨要把怪物畫成紅色的影子（找到 ${free.dots} 隻、畫了 ${sil.red} 隻）`);
  await shot('3b-whistle');
  // 2×2 公尺的板子往上疊（跟人一樣高，跳不過去）、45° 的斜坡接屋頂再接斜坡、屋頂底下跳會撞到頭、貨架的梯子要自己爬、第 6 級以上的燈泡是電視
  const sq = await page.evaluate(() => {
    const put = (tier, pos, rx = 0) => { holdThing({ k: 'plank', tier }); Object.assign(G.p, pos); Object.assign(G.bld, { dist: 1.0, rx, ry: 0, rz: 0 }); const g = ghost4(); place4(); G.hand = null; return g; };
    const a = put(1, { x: 44.3, y: 54.5, face: 0 }), b = put(1, { x: 44.3, y: 54.5, face: 0 });
    const s1 = stackAt('v', 45, 54), lvs = s1 ? s1.map(p => p.lv) : [];
    removeWall(s1[1]);
    moveWho = G.p; G.p.z = 0; const low = hitsWall4(45.05, 54.5, PLAYER_R); G.p.z = 1.2; const over = hitsWall4(45.05, 54.5, PLAYER_R); G.p.z = 2.1; const above = hitsWall4(45.05, 54.5, PLAYER_R); moveWho = null; G.p.z = 0;
    // 斜坡（2×2 格、升高 2 公尺）→ 屋頂（2 公尺高）→ 屋頂上再一片斜坡（2～4 公尺），走上去
    const r = [put(2, { x: 49.5, y: 56.5, face: -Math.PI / 2 }, 45), put(2, { x: 49.5, y: 54.5, face: -Math.PI / 2 }, 90), put(2, { x: 49.5, y: 52.5, face: -Math.PI / 2 }, 45)];
    Object.assign(G.p, { x: 49.5, y: 58.3, face: -Math.PI / 2, z: 0, vz: 0 });
    let top = 0; for (let i = 0; i < 120; i++) { keys.w = true; updatePlayer(0.05); top = Math.max(top, G.p.z); } keys.w = false;
    // 屋頂底下跳：頭撞到屋頂
    Object.assign(G.p, { x: 49.5, y: 54.0, z: 0, vz: 0 }); tryJump(); let head = 0; for (let i = 0; i < 20; i++) { updatePlayer(0.05); head = Math.max(head, G.p.z); }
    // 梯子（設計師第六次紙條）：貨架沒有擺好的梯子，要從貨架最下層拿長鋁梯出來、自己架在貨架前面；
    // 按 E 抓住，不推就停著（要自己爬），往前推往上爬，按跳放手會掉下來，再抓住爬到頂
    const rack = FURN.find(f => f.type === 'rack4'), noLad = !ladderList4().some(l => l.f.type === 'rack4' || l.free);
    G.hand = null;
    Object.assign(G.p, { x: rack.x + rack.w + 0.9, y: rack.y + 1.5, z: 0, vz: 0, face: Math.PI, pitch: 0, crouch: false });
    const lc = []; addTargets4(lc); const takeT = lc.find(c => c.id.startsWith('lad:'));
    if (takeT) takeT.action();
    const held = G.hand && G.hand.f && G.hand.f.type, ladLeft = rack.lad;
    G.p.x = rack.x + rack.w + 1.5; bld().dist = 1.0; place4();
    const L = ladderList4().find(l => l.free);
    const grab = () => { Object.assign(G.p, { x: L.base.x, y: L.base.y, z: 0, vz: 0, face: Math.atan2(L.edge.y - L.base.y, L.edge.x - L.base.x), pitch: 0.2 }); const t = getTarget(); if (t && t.action) t.action(); return t; };
    const t = grab();
    for (let i = 0; i < 10; i++) updatePlayer(0.05);
    const idle = { on: !!(ride && ride.climb), z: G.p.z };
    keys.w = true; for (let i = 0; i < 20; i++) updatePlayer(0.05); keys.w = false;
    const mid = G.p.z;
    tryJump(); const letGo = !ride; for (let i = 0; i < 30; i++) updatePlayer(0.05);
    const fell = G.p.z;
    grab(); keys.w = true; for (let i = 0; i < 200 && ride; i++) updatePlayer(0.05); keys.w = false;
    for (let i = 0; i < 5; i++) updatePlayer(0.05);
    const rackZ = G.p.z;
    // 貨架是一層一層的：爬到第一層的高度按 E 跨進去（自動蹲下）、蹲著走得動、站不起來、頭上頂著上一層；燈可以放在這一層上
    grab(); keys.w = true; for (let i = 0; i < 60 && ride && G.p.z < 1.5; i++) updatePlayer(0.05); keys.w = false;
    const st = getTarget(); if (st && st.action) st.action();
    for (let i = 0; i < 12; i++) updatePlayer(0.05);
    const deck = { label: st && st.label, z: G.p.z, crouch: !!G.p.crouch, cell: furnGrid[Math.floor(G.p.y)][Math.floor(G.p.x)] === rack };
    G.p.face = Math.PI / 2; const y0 = G.p.y; keys.w = true; for (let i = 0; i < 30; i++) updatePlayer(0.05); keys.w = false;
    deck.walk = G.p.y - y0; deck.z2 = G.p.z;
    toggleCrouch4(); deck.cantStand = !!G.p.crouch;
    const lt = lampTile(); deck.lampH = lt && lt.h;
    G.p.crouch = false;
    Object.assign(G.p, { x: 49.5, y: 66.5, z: 0, vz: 0 });
    const jumpVis = getComputedStyle(document.querySelector('#tbtns .tb.jump')).visibility;
    return { jumpVis, lvs, kinds: [a.lv, b.lv], low, over, above, ramps: r.map(g => g && g.ok && (g.kind === 'ramp' ? g.lv : g.kind)), top, head, climb: t && t.label, idle, mid, letGo, fell, rackZ, noLad, take: takeT && takeT.label, held, ladLeft, deck, tv: bulbName(7), lamp: bulbName(3) };
  });
  check(JSON.stringify(sq.lvs) === '[0,2]' && sq.low && sq.over && !sq.above, `2×2 公尺的板子要往上疊（${JSON.stringify(sq.lvs)}）、跟人一樣高：跳起來也越不過去、站在 2 公尺高的地方才過得去（地上 ${sq.low}、跳起來 ${sq.over}、2 公尺 ${sq.above}）`);
  check(JSON.stringify(sq.ramps) === '[0,"roof",2]' && sq.top > 3.9, `45° 的斜坡要接到屋頂、屋頂上再接斜坡（${JSON.stringify(sq.ramps)}），走得上去（最高 ${sq.top.toFixed(2)} 公尺）`);
  check(sq.head < 0.9, `在屋頂底下跳，頭要撞到屋頂（跳的時候縮著身體，腳最高 0.81 公尺；現在 ${sq.head.toFixed(2)} 公尺）`);
  check(sq.climb && sq.climb.includes('抓住梯子') && sq.idle.on && sq.idle.z < 0.05 && sq.mid > 1, `梯子要自己爬：按 E 抓住、不推就停著、往前推才往上爬（「${sq.climb}」、停著 ${JSON.stringify(sq.idle)}、爬了 ${sq.mid.toFixed(2)} 公尺）`);
  check(sq.letGo && sq.fell < 0.05, `抓著梯子按跳要放手、掉下來（放手 ${sq.letGo}、高度 ${sq.fell.toFixed(2)}）`);
  check(sq.noLad && sq.take === '拿長鋁梯' && sq.held === 'lad4' && sq.ladLeft === 0, `貨架沒有擺好的梯子，要從貨架拿長鋁梯出來自己架（${JSON.stringify({ noLad: sq.noLad, take: sq.take, held: sq.held, left: sq.ladLeft })}）`);
  check(Math.abs(sq.rackZ - 5.2) < 0.05, `架好的長鋁梯要爬得到貨架頂（高度 ${sq.rackZ}）`);
  check(sq.deck.label && sq.deck.label.includes('跨到這一層') && Math.abs(sq.deck.z - 1.43) < 0.05 && sq.deck.crouch && sq.deck.cell && sq.deck.walk > 0.5 && Math.abs(sq.deck.z2 - 1.43) < 0.05 && sq.deck.cantStand && Math.abs(sq.deck.lampH - 1.43) < 0.05,
    `貨架每一層都要站得上去：從梯子跨進去會自動蹲下、蹲著走得動、站不起來、燈可以放在這一層（${JSON.stringify(sq.deck)}）`);
  check(sq.jumpVis === 'visible', `第四世界平板要有跳的按鈕（${sq.jumpVis}）`);
  // 設計師第六次紙條：牆疊兩片高，屋頂就放在 4 公尺（不是只能 2 公尺）；板子可以加厚（耐打加起來，拆的時候先拆外面那一層）；燈可以放在桌上
  const b6 = await page.evaluate(() => {
    const keep = { hand: G.hand, home: G.home, p: { ...G.p } };
    // 找一塊 6×6 的空地
    let X = 0, Y = 0;
    find: for (let y = 40; y < MAP_H - 8; y++) for (let x = 55; x < MAP_W - 8; x++) {
      let ok = true;
      for (let j = -2; j < 5 && ok; j++) for (let i = -2; i < 5; i++) if (!walkable(x + i + 0.5, y + j + 0.5) || wallBetween(x + i, y + j, x + i + 1, y + j) || wallBetween(x + i, y + j, x + i, y + j + 1) || roofsAt4(x + i, y + j).length) { ok = false; break; }
      if (ok) { X = x; Y = y; break find; }
    }
    const out = { X, Y };
    setWall({ o: 'h', x: X, y: Y, tier: 1, hp: 40 }); setWall({ o: 'h', x: X, y: Y, tier: 1, hp: 40 });
    Object.assign(G.p, { x: X + 1, y: Y + 2.6, z: 0, vz: 0, face: -Math.PI / 2, pitch: 0, crouch: false });
    G.hand = null; holdThing({ k: 'plank', tier: 1 }); bld().rx = 90; bld().dist = 1.6;
    const g1 = ghost4(); out.roof = g1 && { kind: g1.kind, h: g1.h, ok: g1.ok, why: g1.why };
    place4();
    out.at = roofsAt4(X, Y).map(roofH4); out.head = headroom4(X + 0.5, Y + 0.5, 0); out.shelter = sheltered4(X + 0.5, Y + 0.5);
    holdThing({ k: 'plank', tier: 1 }); bld().rx = 90; bld().dist = 1.6;
    const g2 = ghost4(); out.again = g2 && g2.ok;
    const sv = JSON.parse(JSON.stringify(save4())); out.saved = (sv.roofs.find(r => r[0] === X && r[1] === Y) || [])[6];
    // 加厚：對著那一疊牆
    G.hand = null; holdThing({ k: 'plank', tier: 2 }); toggleThick4(); bld().dist = 1.2; G.p.y = Y + 1.2;
    const g3 = ghost4(); out.thick = g3 && { kind: g3.kind, ok: g3.ok, why: g3.why };
    place4();
    const pc = stackAt('h', X, Y).find(w => w.ply > 1); out.ply = pc && { ply: pc.ply, hp: pc.hp, plies: pc.plies.slice() };
    const sv2 = JSON.parse(JSON.stringify(save4())); out.savedPly = (sv2.walls.find(w => w[10] === (pc && pc.pid)) || [])[11];
    if (pc) { takeWall4(pc); G.hand = null; takeWall4(pc); out.back = { tier: G.hand && G.hand.tier, ply: pc.ply, hp: pc.hp, n: stackAt('h', X, Y).length }; }   // 先拿走上面那一片，再拆加厚的那一層
    // 收拾
    G.hand = null;
    for (const r of roofsAt4(X, Y)) delRoof4(r);
    for (const w of [...(stackAt('h', X, Y) || [])]) removeWall(w);
    // 燈放在桌上
    const tb = FURN.find(f => f.type === 'table4' && !f.held && walkable(f.x + 0.5, f.y + f.h + 0.5));
    if (tb) { Object.assign(G.p, { x: tb.x + 0.5, y: tb.y + tb.h + 0.5, z: 0, face: -Math.PI / 2 }); const lt = lampTile(); out.lamp = lt && lt.h; }
    Object.assign(G.p, keep.p); G.hand = keep.hand; G.home = keep.home;
    return out;
  });
  check(b6.roof && b6.roof.kind === 'roof' && b6.roof.h === 4 && b6.roof.ok && JSON.stringify(b6.at) === '[4]' && Math.abs(b6.head - 2.81) < 0.01 && b6.shelter && b6.again === false && b6.saved === 4, `牆疊兩片高，屋頂要放在 4 公尺、存檔記得高度（${JSON.stringify(b6)}）`);
  check(b6.thick && b6.thick.kind === 'thick' && b6.thick.ok && b6.ply && b6.ply.ply === 2 && b6.ply.hp === 140 && JSON.stringify(b6.savedPly) === '[2]' && b6.back && b6.back.tier === 2 && b6.back.ply === 1 && b6.back.n === 1, `板子要可以加厚：耐打加起來、存檔記得、拆的時候先拆外面那一層（${JSON.stringify(b6)}）`);
  check(Math.abs(b6.lamp - 0.77) < 0.01, `燈要可以放在桌上（高度 ${b6.lamp}）`);
  check(sq.tv.endsWith('電視') && sq.lamp.endsWith('檯燈'), `第 6 級以上的燈泡在第四世界是電視、以下是檯燈（${sq.tv}、${sq.lamp}）`);
  // 舊的小賣場存檔（60×44）：蓋的板子要堆在入口旁邊、家要重記，不能壞掉
  const old = await page.evaluate(() => {
    load4({ walls: [['h', 31, 38, 1, 40, 0, 0], ['v', 31, 38, 2, 100, 0, 0]], roofs: [[31, 38, 1, 40]], home: { x: 31.5, y: 38.5 }, loose: [[30, 39, 3, 0]], furn: [] });
    return { walls: G.b4.n, loose: G.loose4.length, home: G.home, x: G.p.x, y: G.p.y, ok: walkable(G.p.x, G.p.y) };
  });
  check(old.walls === 0 && old.loose === 3 && !old.home && old.ok, `舊的小賣場存檔：板子要換算成大板子堆在入口旁邊、家要重記（${JSON.stringify(old)}）`);
  // 2026/11/01 上午以前的存檔：蓋的板子（1 公尺的小板子 4 片、2.6 公尺的長板子 2 片換 1 片大板子，門一扇換一扇）退回來放在家旁邊的地上
  const v2 = await page.evaluate(() => {
    load4({ mv: W4_MAP_VER, walls: [['h', 51, 69, 2, 100, 0, 0], ['v', 51, 69, 1, 40, 1, 0]], roofs: [], furn: [], home: { x: 51.5, y: 69.5 } });
    const a = { n: G.b4.n, loose: G.loose4.map(l => l.tier + (l.door ? 'd' : '')).sort().join() };
    load4({ mv: W4_MAP_VER, sq: 1, walls: [1, 2, 3, 4, 5].map(i => ['h', 50 + i, 69, 1, 20, 0, 0, 0, 0, 0]), roofs: [[51, 70, 1, 20], [52, 70, 1, 20]], furn: [], home: { x: 51.5, y: 69.5 } });
    const near = G.loose4.every(l => Math.hypot(l.x - 51.5, l.y - 69.5) < 5 && walkable(l.x, l.y));
    return { a, b: { n: G.b4.n, loose: G.loose4.length, near } };
  });
  check(v2.a.n === 0 && v2.a.loose === '1d,2', `2.6 公尺長板子的存檔：2 片換 1 片大板子、門一扇換一扇（${JSON.stringify(v2.a)}）`);
  check(v2.b.n === 0 && v2.b.loose === 2 && v2.b.near, `1 公尺小板子的存檔：4 片換 1 片大板子，放在家旁邊（${JSON.stringify(v2.b)}）`);
});

await scenario('w4night', '第四世界的晚上（?world=4&night=2&kit=1）：燈熄了、店員巡邏、怪物打破木牆、玻璃打不破；照設計圖重做的 5 隻新怪物和神秘店員排一排（手電筒第 7 級星晃）', {}, async ({ page, shot, check }) => {
  await page.goto(BASE + '?world=4&night=2&kit=1', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play');
  await page.evaluate(() => { G.t = DAY_LEN - 0.05; });
  await page.waitForFunction(() => G.phase === 'night', null, { timeout: 30000 });
  await sleep(800);
  const n = await page.evaluate(() => ({ staff: G.enemies.filter(e => e.kind === 'staff').map(e => e.idle ? 'idle' : e.state), dark: darkLevel() }));
  check(n.staff.length >= 2 && !n.staff.includes('idle'), `天黑以後店員要開始巡邏（${n.staff.join(',')}）`);
  check(n.dark > 0.5, `賣場的燈要熄掉（暗度 ${n.dark.toFixed(2)}）`);
  // 擋路的木牆：店員走不過去就會打，打到破掉；玻璃牆打不破，路線會繞開
  const bash = await page.evaluate(() => {
    G.enemies = []; G.ev.schedule = [];
    Object.assign(G.p, { x: 50.5, y: 45.5, face: -Math.PI / 2, inv: 999, hp: 100 });
    // 把玩家圍在主走道的一格裡（四面木頭板子），店員從北邊過來
    for (const [o, x, y] of [['h', 50, 45], ['h', 50, 46], ['v', 50, 45], ['v', 51, 45]]) setWall({ o, x, y, tier: 1, hp: 40, door: false, open: false });
    const e = Object.assign(spawnEnemy('staff', { x: 50.5, y: 41.5 }), { spawn: 0, state: 'chase', idle: false, lx: G.p.x, ly: G.p.y });
    const hp0 = G.b4.list.map(w => w.hp).reduce((a, b) => a + b, 0);
    for (let i = 0; i < 400 && G.b4.n === 4; i++) { updateEnemies(0.05); }
    const hp1 = G.b4.list.map(w => w.hp).reduce((a, b) => a + b, 0);
    return { broke: G.b4.n < 4, hp0, hp1, ahead: !!e.wallAhead || G.b4.n < 4 };
  });
  check(bash.broke || bash.hp1 < bash.hp0, `店員要打擋路的木牆（耐打 ${bash.hp0} → ${bash.hp1}、打破 ${bash.broke}）`);
  const glass = await page.evaluate(() => {
    for (const w of [...G.b4.list]) removeWall(w);
    const gw = { o: 'h', x: 50, y: 45, tier: 5, hp: Infinity, door: false, open: false };
    setWall(gw);
    const e = G.enemies[0] || spawnEnemy('staff', { x: 50.5, y: 43.5 });
    e.wallAhead = gw; Object.assign(e, { x: 50.5, y: 44.7 });
    for (let i = 0; i < 60; i++) bash4(e, 0.1);
    return { hp: gw.hp, cost: edgeCost4(50, 44, 50, 45, '') };
  });
  check(glass.hp === Infinity && glass.cost === Infinity, `玻璃牆要打不破、尋路不能穿過（耐打 ${glass.hp}、通過代價 ${glass.cost}）`);
  // 怪物排一排：玩家站在主走道上往北看
  const lineup = await page.evaluate(() => {
    for (const w of [...G.b4.list]) removeWall(w);
    G.enemies = []; G.ev.schedule = [];
    Object.assign(G.p, { x: 49.9, y: 52.5, face: -Math.PI / 2, pitch: 0.12, inv: 999, flashLv: 7, bat: 100 });
    const put = (kind, x, y, extra) => Object.assign(spawnEnemy(kind, { x, y }), { spawn: 0, pose: true, face: Math.PI / 2, state: 'idle' }, extra);
    put('staff', 47.6, 47.5); put('shake', 48.9, 47.3, { awake: true }); put('mimic', 50.4, 47.5); put('hubert', 52.2, 47.2); put('ember', 49.9, 44.0);
    G.t = Math.max(G.t, 1); G.stock = G.stock && G.stock.length ? G.stock : [['battery', 3]];
    return G.enemies.length;
  });
  check(lineup === 5, `要放好 5 隻第四世界的怪物（${lineup}）`);
  await page.evaluate(() => { document.getElementById('hud').style.opacity = '0'; });
  await sleep(1500);
  const alive = await page.evaluate(() => G.enemies.map(e => e.kind));
  check(alive.length === 5, `擺姿勢的怪物不能自己消失（剩 ${alive.join(',')}）`);
  await shot('1-lineup-dark');
  await page.keyboard.press('f');
  await sleep(1500);
  check((await state(page)).flash === true, '按 F 要打開手電筒');
  await shot('2-lineup-flash7');
  // 神秘店員：白天在賣場的某個地方（黃色雨衣、帽兜裡兩點眼睛）
  await page.evaluate(() => { G.phase = 'day'; G.t = 100; G.enemies = []; Object.assign(MERCHANT_POS, { x: 49.9, y: 47.6 }); Object.assign(G.p, { x: 49.9, y: 50.3, face: -Math.PI / 2, pitch: 0.05, flash: false }); });
  await sleep(1800);
  await shot('3-clerk');
});

await scenario('n7', '設計師第七次紙條：板子放在貨架上、拿出來的東西放得回去、天花板選樓層、梯子架在天花板上、粗柱子、571 公尺的天花板和爬高的效果、SCP-3008-2 和 Hubert 跳到頭上、怪物是實體、第五世界樹幹裡的特別方塊、怪物的震波、平平看著也拿得起方塊', {}, async ({ page, shot, check }) => {
  await page.goto(BASE + '?world=4&kit=1', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play' && curWorld === 4, null, { timeout: 60000 });
  const base = await page.evaluate(() => {
    const piles = FURN.filter(f => f.type === 'plankpile' && !f.special);
    return { pillars: W4MAP.pillars.length, pw: W4MAP.pillars[0][2], pwall: W4MAP.pillars.every(([x, y]) => tiles[y][x] === 0 && pillarAt4(x + 2, y + 2)),
      piles: piles.length, onRack: piles.every(f => f.on && FURN_BY_ID[f.on] && furnGrid[f.y][f.x] === FURN_BY_ID[f.on]), night: NIGHT_SECS[4], key: (G.stock || []).some(s => s.id === 'key'), sky: W4_SKY };
  });
  check(base.pillars >= 3 && base.pw === 6 && base.pwall, `柱子要是 6×6 格的大柱子（${JSON.stringify(base)}）`);
  check(base.piles >= 10 && base.onRack, `板材堆要全部放在貨架上，不佔地板（${JSON.stringify(base)}）`);
  check(base.night === 240 && !base.key && Math.abs(base.sky - 571.2) < 0.01, `晚上 4 分鐘、神秘店員不賣鑰匙、天花板 571.2 公尺（${JSON.stringify(base)}）`);
  // 從貨架拿板子、放回去；拿梯子、放回去
  const back = await page.evaluate(() => {
    G.enemies = []; G.hand = null;
    const f = FURN.find(o => o.type === 'plankpile' && o.on), rack = FURN_BY_ID[f.on], n0 = f.count;
    Object.assign(G.p, { x: rack.x - 0.6, y: f.y + 0.5, z: 0, face: 0, pitch: 0 });
    const c = []; addTargets4(c);
    const hasPile = c.some(t => t.id === 'pile:' + f.id);
    takeFromPile4(f);
    const got = G.hand && G.hand.k === 'plank', n1 = f.count, b = backSpot4(G.hand);
    if (b) b.act();
    const r1 = { hasPile, got, n0, n1, n2: f.count, hand: !!G.hand, label: b && b.label };
    takeLadder4(rack);
    const lad = G.hand && G.hand.f && G.hand.f.type === 'lad4', id = lad && G.hand.f.id, b2 = backSpot4(G.hand);
    if (b2) b2.act();
    return { ...r1, lad, back2: !!b2, ladN: rack.lad, gone: !FURN_BY_ID[id], hand2: !!G.hand };
  });
  check(back.hasPile && back.got && back.n1 === back.n0 - 1 && back.n2 === back.n0 && !back.hand, `貨架上的板子：拿一片、站在旁邊按住 E 放回去（${JSON.stringify(back)}）`);
  check(back.lad && back.back2 && back.ladN === 1 && back.gone && !back.hand2, `長鋁梯拿出來可以再放回貨架（${JSON.stringify(back)}）`);
  // 天花板選樓層；站在天花板上再往上蓋；梯子架在天花板上
  const lv = await page.evaluate(() => {
    const x0 = W4AX - 12, y0 = W4H - 14;
    for (const f of [...FURN]) if (!f.held && f.move && Math.abs(f.x - x0) < 6 && Math.abs(f.y - y0) < 6) liftFurn4(f);
    Object.assign(G.p, { x: x0 + 0.5, y: y0 + 0.5, z: 0, face: 0, pitch: 0 });
    holdThing({ k: 'plank', tier: 1 }); setRoofLevel4(3);
    const g1 = ghost4(); place4();
    const h1 = roofsAt4(Math.round(G.p.x + bld().dist), Math.round(G.p.y)).map(roofH4);
    // 站到那片 6 公尺的天花板上
    const r = roofList4().find(o => roofH4(o) === 6);
    Object.assign(G.p, { x: r.x + 0.5, y: r.y + 1, z: 6.04, vz: 0 });
    holdThing({ k: 'plank', tier: 1 }); setRoofLevel4(5);
    const g2 = ghost4(); place4();
    const hs = roofList4().map(roofH4).sort((a, b) => a - b);
    // 梯子：站在 6 公尺的天花板上架
    const rack = FURN.find(o => o.type === 'rack4' && o.lad > 0);
    takeLadder4(rack);
    Object.assign(G.p, { x: r.x + 0.5, y: r.y + 1, z: 6.04, face: 0 }); bld().dist = 1.2;
    const g3 = ghost4(); place4();
    const lad = FURN.find(o => o.type === 'lad4' && !o.held), L = ladderList4().find(o => o.f === lad);
    let top = 0;
    if (L) { startClimb4(L, true); for (let i = 0; i < 40; i++) updateClimb4(0.05, 1); top = G.p.z; letGoLadder4(); }
    const sv = save4();
    return { g1: g1 && [g1.kind, g1.h, g1.ok], h1, g2: g2 && [g2.kind, g2.h, g2.ok], hs, g3: g3 && [g3.ok, g3.z, g3.why], ladZ: lad && lad.z, grid: lad && furnGrid[lad.y][lad.x] === lad, z0: L && L.z0, top,
      saved: sv.roofs.map(q => q[6]).sort((a, b) => a - b), ladSaved: (sv.furn.find(q => q.id === (lad || {}).id) || {}).z };
  });
  check(lv.g1 && lv.g1[0] === 'roof' && lv.g1[1] === 6 && lv.g1[2] && lv.h1.includes(6), `天花板選第 3 層：放在 6 公尺（${JSON.stringify(lv)}）`);
  check(lv.g2 && lv.g2[1] === 16 && lv.g2[2] && lv.hs.join() === '6,16' && lv.saved.join() === '6,16', `站在 6 公尺的天花板上選第 5 層：放在 16 公尺，存檔記得高度（${JSON.stringify(lv)}）`);
  check(lv.g3 && lv.g3[0] && lv.ladZ > 5.5 && !lv.grid && lv.z0 > 5.5 && lv.top > 8 && lv.ladSaved > 5.5, `梯子可以架在天花板上往上爬（不佔地上的格子，存檔記得高度）（${JSON.stringify(lv)}）`);
  await page.evaluate(() => { const r = roofList4().find(o => roofH4(o) === 6); Object.assign(G.p, { x: r.x + 1, y: r.y + 1.6, z: 6.04, vz: 0, face: -0.6, pitch: 0.25 }); G.hand = null; });
  await sleep(1200);
  await shot('1-ladder-on-roof');
  // 爬得很高：畫面變暗、心跳；頭頂是 2024 studs
  const alt = await page.evaluate(() => {
    const p = G.p, keep = { x: p.x, y: p.y, z: p.z };
    p.z = 60; ambient4(0.1); const a0 = G.altFx;
    p.z = 200; ambient4(0.1); overlays4(); const a1 = G.altFx, op = +document.getElementById('altfx').style.opacity;
    const head = headroom4(W4AX + 0.5, W4H - 6, 560);
    Object.assign(p, keep); ambient4(0.1); overlays4();
    return { a0, a1, op, head, top: W4_TOP_H };
  });
  check(alt.a0 === 0 && alt.a1 > 0.3 && alt.op > 0.4 && Math.abs(alt.head - (alt.top - 1.8)) < 0.01, `爬到 98 公尺以上畫面變暗，頭最高到 2024 studs（${JSON.stringify(alt)}）`);
  // SCP-3008-2 和 Hubert 跳到頭上（普通晚上 4～6 公尺、紅月 12～13 公尺）
  const leap = await page.evaluate(() => {
    G.phase = 'night'; G.t = 30; G.enemies = []; G.hand = null; G.ev.blood = false;
    const out = {};
    for (const [kind, upd, dist, blood] of [['hubert', updateHubert, 5, false], ['staff', updateStaff, 5, false], ['staff', updateStaff, 12.5, true], ['hubert', updateHubert, 9, false]]) {
      G.enemies = []; G.ev.blood = blood;
      Object.assign(G.p, { x: W4AX + 0.5, y: W4H - 20, z: 0, hp: 100, inv: 0, stunT: 0 });
      const e = spawnEnemy(kind, { x: G.p.x, y: G.p.y - dist }); e.spawn = 0; e.idle = false; e.state = 'chase'; e.face = Math.PI / 2; e.leapCd = 0;
      let air = 0, started = false;
      for (let i = 0; i < 60; i++) { upd(e, 0.05); if (e.leap) started = true; air = Math.max(air, e.z || 0); if (started && !e.leap) break; }
      out[kind + dist] = { started, air: Math.round(air * 10) / 10, d: Math.round(Math.hypot(e.x - G.p.x, e.y - G.p.y) * 10) / 10, hp: Math.round(G.p.hp) };
    }
    G.ev.blood = false; G.enemies = []; G.p.hp = 100; G.p.inv = 0;
    return out;
  });
  check(leap.hubert5.started && leap.hubert5.air > 1 && leap.hubert5.hp < 100 && leap.staff5.started && leap.staff5.hp < 100, `Hubert 和 SCP-3008-2 在 5 公尺外要跳到你頭上、扣血（${JSON.stringify(leap)}）`);
  check(leap['staff12.5'].started && leap['staff12.5'].hp < 100 && !leap.hubert9.started, `紅月跳 12～13 公尺；普通的晚上 9 公尺外不跳（${JSON.stringify(leap)}）`);
  // 怪物是實體：疊在你身上會被推開
  const body = await page.evaluate(() => {
    G.enemies = []; Object.assign(G.p, { x: W4AX + 0.5, y: W4H - 20, z: 0 });
    const a = spawnEnemy('shadow', { x: G.p.x + 0.15, y: G.p.y }), b = spawnEnemy('shadow', { x: G.p.x + 3, y: G.p.y }), c = spawnEnemy('shadow', { x: G.p.x + 3.1, y: G.p.y });
    for (const e of [a, b, c]) e.spawn = 0;
    for (let i = 0; i < 4; i++) solidBodies();
    const r = { me: Math.hypot(a.x - G.p.x, a.y - G.p.y), each: Math.hypot(b.x - c.x, b.y - c.y) };
    G.enemies = [];
    return r;
  });
  check(body.me >= 0.5 && body.each >= 0.5, `怪物是實體：不會跟你、跟別的怪物疊在一起（${JSON.stringify(body)}）`);
  // 口哨：畫面不能變成一片黑（只多了紅色的影子）
  await page.evaluate(() => { G.phase = 'day'; G.t = 60; G.hand = null; Object.assign(G.p, { x: W4AX + 0.5, y: W4H - 8, z: 0, face: -Math.PI / 2, pitch: 0 }); const e = spawnEnemy('staff', { x: G.p.x, y: G.p.y - 6 }); e.spawn = 0; e.idle = true; G.whistleCd = 0; });
  await sleep(600);
  await page.evaluate(() => whistle4());
  await sleep(900);
  await shot('2-whistle-not-black');
  const wb = await page.evaluate(() => { const st = Renderer.whistle ? Renderer.whistle() : null; const cv = document.querySelector('canvas'); const c = document.createElement('canvas'); c.width = 64; c.height = 36; const x = c.getContext('2d'); Renderer.render(); x.drawImage(cv, 0, 0, 64, 36); const d = x.getImageData(0, 0, 64, 36).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2]; return { red: st && st.red, avg: s / (d.length / 4) / 3 }; });
  check(wb.avg > 60, `吹口哨時畫面不能變黑（平均亮度 ${wb.avg.toFixed(0)}，紅色的影子 ${wb.red}）`);
  // 第五世界：樹幹是特別方塊的樹、怪物的震波、平平看著也拿得起方塊
  await page.goto(BASE + '?world=5&kit=1', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play' && curWorld === 5, null, { timeout: 60000 });
  const w5 = await page.evaluate(() => {
    G.enemies = [];
    const ores = FURN.filter(f => f.type === 'tree5' && f.ore), all = FURN.filter(f => f.type === 'tree5').length, f = ores[0];
    fellTree5(f, true);
    const drop = G.pickups.find(p => p.id === 'blk' + f.ore);
    // 震波和生氣
    const sp = W5.start || G.p;
    Object.assign(G.p, { x: sp.x, y: sp.y, z: 0, hp: 100, inv: 0 });
    const e = spawnEnemy('green', { x: G.p.x + 5, y: G.p.y }); e.spawn = 0; e.ringCd = 0;
    G.waves4 = [];
    updateGreen5(e, 0.05);
    const ring = G.waves4.length;
    e.hp -= 3; updateGreen5(e, 0.05);
    const rage = e.rage > 0;
    for (let i = 0; i < 40 && G.p.hp === 100; i++) updateWaves4(0.05);
    const hp = G.p.hp;
    G.enemies = []; G.waves4 = [];
    // 方塊：放在面前的地上，平平地看著也有「拿起」
    G.hand = null; G.p.hp = 100; G.p.inv = 0;
    let spot = null;
    for (let y = 5; y < MAP_H - 5 && !spot; y++) for (let x = 5; x < MAP_W - 5; x++) if ([0, 1, 2].every(i => tiles[y][x + i] === 1 && !furnGrid[y][x + i] && !W5MAP.wet.has((x + i) + ',' + y))) { spot = { x, y }; break; }
    Object.assign(G.p, { x: spot.x + 0.5, y: spot.y + 0.5, z: 0, face: 0, pitch: 0 });
    setVox5(spot.x + 1, spot.y, 0, 1);
    const c = []; blockTargets5(c);
    const n0 = G.inv.blk1 || 0;
    if (c[0]) c[0].action();
    return { ores: ores.length, all, ore: f.ore, drop: drop && drop.n, ring, rage, hp, take: c.length, got: (G.inv.blk1 || 0) - n0, left: !!voxAt5(spot.x + 1, spot.y, 0) };
  });
  check(w5.ores >= 8 && w5.ores < w5.all / 3 && w5.drop === 3, `有些樹的樹幹是特別方塊，砍倒掉 3 個那種方塊（${JSON.stringify(w5)}）`);
  check(w5.ring === 1 && w5.rage && w5.hp < 100, `第五世界的怪物會放震波、被打會生氣（${JSON.stringify(w5)}）`);
  check(w5.take === 1 && w5.got === 1 && !w5.left, `平平地看著前面的方塊也拿得起來（${JSON.stringify(w5)}）`);
  await page.evaluate(() => { const f = FURN.find(o => o.type === 'tree5' && o.ore && !o.cut); Object.assign(G.p, { x: f.x + 0.5, y: f.y + 3.2, z: 0, face: -Math.PI / 2, pitch: 0.15 }); });
  await sleep(1200);
  await shot('3-ore-tree');
});

await scenario('n8', '設計師第八次紙條：樓上也能跳、跳到板子邊緣會攀上去、5 根柱子、家具放樓上和黏在柱子上、再點一下那一格就收回書包、蠟燭的秒數（收回去不燒）、吃東西的樣子、第三世界找得到電視、三個新的電視廣告、死掉的畫面', {}, async ({ page, shot, check }) => {
  await page.goto(BASE + '?world=4&kit=1', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play' && curWorld === 4, null, { timeout: 60000 });
  const w4 = await page.evaluate(() => {
    const out = {};
    G.enemies = []; const x0 = W4AX - 12, y0 = W4H - 14;
    for (const f of [...FURN]) if (!f.held && f.move && Math.abs(f.x - x0) < 7 && Math.abs(f.y - y0) < 7) liftFurn4(f);
    setRoof4({ x: x0, y: y0, h: 2, tier: 1, hp: 40 });
    const sim = (n, fwd) => { const zs = []; for (let i = 0; i < n; i++) { keys.w = fwd; update(0.03); zs.push(G.p.z); } keys.w = false; return zs; };
    // 站在板子旁邊往它跳：攀上去；站在正下方跳：頭撞到、上不去
    Object.assign(G.p, { x: x0 - 0.45, y: y0 + 1, z: 0, vz: 0, face: 0, pitch: 0 }); tryJump();
    out.mantle = Math.max(...sim(22, true));
    Object.assign(G.p, { x: x0 + 1, y: y0 + 1, z: 0, vz: 0, face: 0 }); tryJump();
    out.under = Math.max(...sim(25, false));
    // 兩層天花板中間也跳得起來
    setRoof4({ x: x0, y: y0, h: 4, tier: 1, hp: 40 });
    Object.assign(G.p, { x: x0 + 1, y: y0 + 1, z: 2.04, vz: 0 }); tryJump();
    out.between = Math.max(...sim(30, false)) - 2.04;
    // 家具放在樓上（不佔地上的格子）
    const ch = FURN.find(f => f.type === 'chair4' && !f.held);
    Object.assign(G.p, { x: x0 + 0.5, y: y0 + 1, z: 2.04, vz: 0, face: 0 });
    takeFurn4(ch); bld().dist = 1.0;
    const g = ghost4(); place4();
    out.up = { ok: !!(g && g.ok), z: ch.z, grid: furnGrid[ch.y][ch.x] === ch, saved: (save4().furn.find(q => q.id === ch.id) || {}).z };
    // 貼著柱子、選第 2 層：黏在柱子上 4 公尺高的地方；沒貼著柱子就不行
    const [px, py] = W4MAP.pillars[2];
    for (const f of [...FURN]) if (!f.held && f.move && f.x >= px - 3 && f.x < px + 9 && f.y >= py - 3 && f.y < py + 9) liftFurn4(f);
    Object.assign(G.p, { x: px - 1.6, y: py + 2.5, z: 0, vz: 0, face: 0 });
    const tb = FURN.find(f => f.type === 'chair4' && !f.held && f !== ch);
    takeFurn4(tb); bld().dist = 1.0; setRoofLevel4(2);
    const g2 = ghost4(); place4();
    out.stick = { ok: !!(g2 && g2.ok), z: tb.z };
    Object.assign(G.p, { x: px - 6, y: py + 2.5 });
    takeFurn4(FURN.find(f => f.type === 'chair4' && !f.held && f !== ch && f !== tb)); setRoofLevel4(2);
    const g3 = ghost4(); out.noPillar = g3 && g3.ok; G.hand.f.held = true; G.hand = null;
    out.pillars = W4MAP.pillars.length;
    out.spread = W4MAP.pillars.some(p => p[0] < 30 && p[1] < 30) && W4MAP.pillars.some(p => p[0] > 70);
    return out;
  });
  check(w4.mantle > 2 && w4.under < 1, `站在板子旁邊往它跳要攀得上 2 公尺的板子；站在正下方跳會撞到頭（${JSON.stringify(w4)}）`);
  check(w4.between > 0.6, `兩層天花板中間（第二層地板）也要跳得起來（跳了 ${w4.between.toFixed(2)} 公尺）`);
  check(w4.up.ok && w4.up.z > 1.9 && !w4.up.grid && w4.up.saved > 1.9, `家具可以放在樓上，不佔地上的格子、存檔記得高度（${JSON.stringify(w4.up)}）`);
  check(w4.stick.ok && w4.stick.z === 4 && w4.noPillar === false, `貼著柱子選第 2 層：家具黏在柱子上 4 公尺高；沒貼著柱子不行（${JSON.stringify(w4)}）`);
  check(w4.pillars === 5 && w4.spread, `柱子要有 5 根、分散在賣場各處（${JSON.stringify(w4)}）`);
  // 電視的三個新廣告
  await page.evaluate(() => {
    G.enemies = []; G.hand = null; G.lamps = G.lamps.filter(l => !l.n8);
    const y = W4H - 8;
    [9, 10, 11].forEach((k, i) => { const x = W4AX - 2 + i * 2; G.lamps.push({ kind: 'lamp', type: 'tv', x, y, h: 0, room: roomGrid[y][x], bulb: 7, dying: 0, free: true, face: Math.PI / 2, n8: 1 }); });
    Object.assign(G.p, { x: W4AX + 0.5, y: W4H - 5.2, z: 0, face: -Math.PI / 2, pitch: -0.12 });
    const real = Renderer.tvShow; G.n8show = [9, 10, 11];
  });
  const shows = await page.evaluate(() => ({ n: Renderer.tvShows, herb: !!(performance.getEntriesByName ? performance.getEntriesByType('resource').some(e => e.name.includes('ad-herb.webp')) : true) }));
  check(shows.n === 17 && shows.herb, `電視的畫面要有 17 張（第八次紙條多 3 張廣告、第十一次再 5 張），神仙藥草的圖要載入（${JSON.stringify(shows)}）`);
  await sleep(1200);
  await shot('1-tv-ads');
  // 第一世界：收回書包、蠟燭、吃東西、死掉的畫面
  await page.goto(BASE + '?world=2&night=4', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play');
  const it = await page.evaluate(() => {
    const out = {};
    G.enemies = []; G.inv = {}; G.selId = null; G.handEmpty = false;
    addItem('candle', 2); addItem('snack', 2);
    out.auto = G.selId;
    pickSlot('snack'); pickSlot('candle'); out.sel = G.selId; out.full = candleFull();
    for (let i = 0; i < 20; i++) updateCandle(0.5);
    out.left = G.p.candleLeft;
    pickSlot('candle'); out.away = G.selId; out.empty = G.handEmpty;
    for (let i = 0; i < 20; i++) updateCandle(0.5);
    out.leftAway = G.p.candleLeft;
    addItem('battery', 1); out.stay = G.selId;
    pickSlot('candle'); for (let i = 0; i < 4; i++) updateCandle(0.5);
    const n0 = G.inv.candle; useSelected();
    out.placed = { life: G.candles[G.candles.length - 1].life, used: n0 - (G.inv.candle || 0), left: G.p.candleLeft ?? null };
    pickSlot('snack'); renderHotbar();
    out.raised = getComputedStyle(document.querySelector('.slot.sel > span:not([class])')).transform !== 'none';
    return out;
  });
  check(it.auto === 'candle' && it.sel === 'candle' && it.away === null && it.empty && it.stay === null, `再點一下拿著的那一格要收回書包，撿到新東西也不會自動拿出來（${JSON.stringify(it)}）`);
  check(it.full === 90 && it.left === 80 && it.leftAway === 80 && it.placed.life === 78 && it.placed.used === 1 && it.placed.left === null && it.raised, `蠟燭第二世界 90 秒：拿著才燒、收回去不燒、放地上只燒剩下的秒數（${JSON.stringify(it)}）`);
  await sleep(700);
  await shot('2-holding-snack');
  const eat = await page.evaluate(() => { useSelected(); return G.eat && G.eat.id; });
  check(eat === 'snack', `吃東西時左手要把它拿到嘴邊（G.eat：${eat}）`);
  const secs = await page.evaluate(() => [1, 2, 3, 4, 5].map(w => CANDLE_SECS[w]).join());
  check(secs === '90,90,60,35,35', `蠟燭：第一、二世界 90 秒、第三世界 60 秒、第四世界開始 35 秒（${secs}）`);
  const dead = await page.evaluate(() => {
    const e = spawnEnemy('tall', { x: G.p.x + 0.4, y: G.p.y }); e.spawn = 0;
    NetMon.cur = e; damage(10, 5); NetMon.cur = null;
    G.p.hp = 0; G.t = 44; gameOver();
    const cv = document.querySelector('#netDownInfo canvas'), d = cv.getContext('2d').getImageData(0, 0, 160, 160).data;
    let lit = 0; for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - 0x17) + Math.abs(d[i + 1] - 0x15) + Math.abs(d[i + 2] - 0x1c) > 24) lit++;   // 不是底色的點
    return { mode, text: document.getElementById('netDownInfo').innerText.replace(/\s+/g, ' '), shown: !document.getElementById('netDown').classList.contains('hidden'), over: !document.getElementById('gameover').classList.contains('hidden'), lit, n: G.deathN };
  });
  check(dead.mode === 'down' && dead.shown && !dead.over && dead.text.includes('生存 4 天 44 秒') && dead.text.includes('第 2 關') && dead.text.includes('死掉第 1 次') && dead.text.includes('它') && dead.lit > 400, `死掉的畫面：生存幾天幾秒、第幾關、死掉第幾次、被什麼怪打倒的照片；不是結束畫面（第九次紙條：不用重來）（${JSON.stringify(dead)}）`);
  await sleep(500);
  await shot('3-death');
  // 第三世界：找得到電視，放下來裝燈泡會亮
  await page.goto(BASE + '?world=3', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play' && curWorld === 3);
  const tv = await page.evaluate(() => {
    const roll = Array.from({ length: 800 }, () => rollItem('luggage', 1, 3)).filter(k => k === 'lamp_tv').length, stock = (G.stock || []).some(s => s.id === 'lamp_tv');
    G.enemies = []; addItem('lamp_tv', 1); G.selId = 'lamp_tv'; useSelected();
    const o = G.lamps.find(l => l.type === 'tv');
    if (o) { addItem('bulb3', 1); installBulb(o, 3); Object.assign(G.p, { x: o.x + 0.5 + Math.cos(o.face) * 1.5, y: o.y + 0.5 + Math.sin(o.face) * 1.5, face: o.face + Math.PI, pitch: -0.25 }); G.selId = null; G.handEmpty = true; }
    return { roll, stock, tv: o && o.bulb, item: lampItemId('tv') };
  });
  check(tv.roll > 5 && tv.roll < 200 && tv.stock && tv.tv === 3 && tv.item === 'lamp_tv', `第三世界搜得到電視、商人也賣，放下來裝上燈泡（${JSON.stringify(tv)}）`);
  await sleep(1200);
  await shot('4-w3-tv');
});

await scenario('n9', '設計師第九次紙條（第一批）：板子轉任何角度都能黏在柱子上、倒下 5 秒後原地站起來（晚上多 5 秒）、手上的板子和手電筒收進書包、新遊戲只帶平底鍋、遊戲和第二關改名', {}, async ({ page, shot, check }) => {
  await page.goto(BASE + '?world=4&kit=1', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play' && curWorld === 4, null, { timeout: 60000 });
  const pil = await page.evaluate(() => {
    const out = {};
    G.enemies = [];
    const [px, py] = W4MAP.pillars[0];
    for (const f of [...FURN]) if (!f.held && f.move && Math.abs(f.x - px) < 6 && Math.abs(f.y - py) < 8) liftFurn4(f);
    G.hand = null;
    Object.assign(G.p, { x: px - 1.5, y: py + 2.5, face: 0, z: 0 });
    holdThing({ k: 'plank', tier: 1 });
    const b = bld(); b.dist = 1.6;
    let g = ghost4(); out.ground = { kind: g.kind, ok: g.ok, z0: g.z0 || 0, why: g.why };   // 貼著柱子、放在地上：一半在柱子邊上也可以
    b.lvl = 2; g = ghost4(); out.up = { kind: g.kind, ok: g.ok, z0: g.z0, lv: g.lv, why: g.why };   // 選了第 2 層：直立的牆黏在柱子上 4 公尺高
    place4();
    const w = G.b4.list.find(q => q.z0 === 4); out.placed = !!w && w.lv === 4;
    out.groundFree = !wallBetween(px - 1, Math.floor(py + 2.5), px, Math.floor(py + 2.5)) && !!wallBetween(px - 1, Math.floor(py + 2.5), px, Math.floor(py + 2.5), true);   // 地上的怪物當它不存在
    G.p.z = 0; out.hitGround = hits(G.p.x + 1.2, G.p.y, 0.3);
    // 轉 45° 的斜牆也黏得上去
    holdThing({ k: 'plank', tier: 2 }); const b2 = bld(); b2.dist = 1.6; b2.ry = 45; b2.lvl = 3; G.p.y = py + 4.5;
    g = ghost4(); out.free = { kind: g.kind, ok: g.ok, z0: g.z0, why: g.why };
    place4();
    // 離柱子很遠：選了樓層就放不下
    holdThing({ k: 'plank', tier: 1 }); const b3 = bld(); b3.lvl = 2; b3.dist = 1.6; const far = G.p.x; G.p.x = px - 9;
    g = ghost4(); out.far = { ok: g.ok, why: g.why }; G.p.x = far;
    // 存檔、讀檔
    const s = save4(); out.saved = s.walls.filter(q => q[12] > 0).map(q => q[12]).join();
    // 收進書包、再拿出來
    stowHand4(); out.stow = { hand: !!G.hand, pl1: G.inv.pl1 || 0 };
    G.selId = 'pl1'; useSelected(); out.unstow = { k: G.hand && G.hand.k, tier: G.hand && G.hand.tier, pl1: G.inv.pl1 || 0 };
    stowHand4();
    // 右手的手電筒
    stowFlash(); out.away = !!G.p.flashAway; toggleFlash(); out.back = !G.p.flashAway && G.p.flash;
    renderHotbar(); out.slots = [...document.querySelectorAll('#hotbar .slot.hand')].map(e => e.dataset.id).join();
    return out;
  });
  check(pil.ground.ok && pil.ground.kind === 'wall' && pil.ground.z0 === 0, `貼著柱子的板子放得下（${JSON.stringify(pil.ground)}）`);
  check(pil.up.ok && pil.up.kind === 'wall' && pil.up.z0 === 4 && pil.placed, `選了第 2 層：直立的牆要黏在柱子上 4 公尺高（${JSON.stringify(pil.up)}，放好了：${pil.placed}）`);
  check(pil.groundFree && !pil.hitGround, `懸空的牆不擋地上（尋路當它不存在：${pil.groundFree}，站在地上撞到：${pil.hitGround}）`);
  check(pil.free.ok && pil.free.kind === 'free' && pil.free.z0 === 6, `轉 45° 的斜牆也能黏在柱子上（${JSON.stringify(pil.free)}）`);
  check(!pil.far.ok && /柱子/.test(pil.far.why || ''), `離柱子很遠，選了樓層要放不下（${JSON.stringify(pil.far)}）`);
  check(pil.saved === '4,6', `懸空的牆要存進存檔（z0：${pil.saved}）`);
  check(!pil.stow.hand && pil.stow.pl1 === 1 && pil.unstow.k === 'plank' && pil.unstow.tier === 1 && pil.unstow.pl1 === 0, `手上的板子要能收進書包、再拿出來（${JSON.stringify(pil.stow)} → ${JSON.stringify(pil.unstow)}）`);
  check(pil.away && pil.back && pil.slots.includes('@flash'), `右手的手電筒要能收進書包、按手電筒再拿出來（收：${pil.away}、拿出來：${pil.back}，物品列：${pil.slots}）`);
  await sleep(600);
  await shot('1-pillar-walls');
  // 倒下：5 秒後原地站起來，晚上多 5 秒
  const down = await page.evaluate(() => {
    G.phase = 'night'; G.t = 100; G.p.hp = 0; const x = G.p.x;
    gameOver();
    const a = { mode, t: G.t, text: document.getElementById('netDownInfo').innerText.replace(/\s+/g, ' '), wait: document.getElementById('netDownText').textContent };
    soloDownTick(2); const mid = mode; soloDownTick(3.5);
    return { a, mode, hp: G.p.hp, same: Math.abs(G.p.x - x) < 0.01, hidden: document.getElementById('netDown').classList.contains('hidden'), n: G.deathN };
  });
  check(down.a.mode === 'down' && down.a.t === 95 && down.a.text.includes('+5 秒') && /站起來/.test(down.a.wait), `晚上倒下：今晚多 5 秒、畫面寫幾秒後站起來（${JSON.stringify(down.a)}）`);
  check(down.mode === 'play' && down.hp === 60 && down.same && down.hidden, `5 秒後要在原地站起來，不用重來（${JSON.stringify(down)}）`);
  // 新遊戲只帶平底鍋；名字
  const bag = await page.evaluate(() => { const out = {}; for (const w of [1, 3, 5]) { newGame('normal', w); out[w] = Object.keys(G.inv).join() + '|' + G.pickups.filter(p => p.keep && (p.id === 'wood' || p.id === 'blk1')).map(p => p.id + p.n).join(); } return { out, title: document.title, h1: document.querySelector('#title h1').textContent.replace(/\s+/g, ''), w2: WORLD_NAMES[2] }; });
  check(bag.out[1] === 'pan|' && bag.out[3] === 'pan|wood3' && bag.out[5] === 'pan|blk112', `新遊戲背包裡只有平底鍋（第三關的木柴、第五關的方塊放在地上）：${JSON.stringify(bag.out)}`);
  check(bag.title.startsWith('生存 12 夜') && bag.h1.startsWith('生存12夜') && bag.w2.includes('家的花園'), `遊戲叫「生存 12 夜」、第二關叫「家的花園」（${bag.title}／${bag.h1}／${bag.w2}）`);
});

await scenario('w6', '第六關「褪色遊園」（?world=6&kit=1，設計師第九次紙條）：64×64 的廢棄遊樂園、只帶平底鍋和相機、一直都是跑、拍照（清楚度、價錢、相簿）、跟人形模特兒賣照片買東西、只有設計師訂的東西、寶箱和鑽石寶箱、神仙藥草、天氣（霧天、畸變天的怪東西、寂寒）、6 隻新怪物、新等級的邊框、存檔讀檔', {}, async ({ page, shot, check }) => {
  await page.goto(BASE + '?world=6', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play' && curWorld === 6, null, { timeout: 60000 });
  await sleep(1500);
  const info = await page.evaluate(() => ({ w: MAP_W, h: MAP_H, day: DAY_LEN, night: NIGHT_LEN, inv: Object.keys(G.inv).join(), cam: G.w6.cam, coins: G.coins, name: WORLD_NAMES[6],
    types: [...new Set(FURN.map(f => f.type))].sort().join(), chests: G.chests3.length, stock: G.stock.map(s => s.id || 'cam' + s.cam), merchant: [MERCHANT_POS.x, MERCHANT_POS.y], walk: walkable(W6.merchant.x, W6.merchant.y),
    w4: isW4(), w5: isW5(), trun: document.getElementById('trun').textContent, coin: document.getElementById('coinIco').innerHTML.includes('svg'), cam6: document.getElementById('cam6').textContent }));
  check(info.w === 64 && info.h === 64 && info.day === 300 && info.night === 240 && info.name.includes('褪色遊園'), `第六關是 64×64、白天 5 分鐘晚上 4 分鐘（${info.w}×${info.h}、${info.day}／${info.night}、${info.name}）`);
  check(info.inv === 'pan' && info.cam.lv === 1 && info.cam.film === 3, `新遊戲只帶平底鍋，相機是破爛相機、裝著 3 張膠卷（背包：${info.inv}，相機：${JSON.stringify(info.cam)}）`);
  for (const t of ['gate6', 'stall6', 'mstall6', 'board6', 'freak6', 'rack6', 'carousel6', 'wheel6', 'exit6', 'lamp6', 'crate6', 'tree5']) check(info.types.includes(t), `遊樂園裡要有 ${t}`);
  check(info.chests >= 5 && info.walk && info.stock.includes('film6') && info.stock.includes('cam2'), `每天有寶箱（${info.chests} 個）、商人賣膠卷和下一級的相機（${info.stock.join('、')}）`);
  check(info.trun.includes('📷') && info.trun.includes('3/3') && info.coin && info.cam6.includes('破爛相機'), `「走／跑」按鈕變成相機、硬幣是雙頭羊硬幣（按鈕：${info.trun}，相機那一行：${info.cam6}）`);
  // 只有設計師訂的東西
  const loot = await page.evaluate(() => {
    const ok = new Set(['coin', 'key', 'battery', 'film6', 'apple5', 'toast6', 'cheese6', 'drum6', 'coffee6', 'energy6', 'chili6', 'honey6', 'shroom6', 'medpack6', 'bandage', 'herb6', 'cotton6', 'popcorn6', 'flashbulb6', 'blk1', 'blk2', 'blk3', 'blk4', 'blk5', 'strongflash', 'megaflash', 'flash4', 'flash5', 'flash6', 'flash7']);
    const bad = new Set(), good = id => ok.has(id) || /^bulb\d+$/.test(id);
    for (const c of Object.values(G.containers)) for (const id of c.items) if (!good(id.split(':')[0])) bad.add(id);
    for (let d = 1; d <= 12; d++) { G.day = d; for (const t of ['stall6', 'crate6', 'store6']) for (let i = 0; i < 60; i++) { const id = rollItem(t, 2, d); if (!good(id)) bad.add(id); } for (let lv = 1; lv <= 5; lv++) for (const [id] of chestLoot6(lv)) if (!good(id)) bad.add(id); makeStock6(); for (const s of G.stock) if (!s.cam && !good(s.id)) bad.add(s.id); }
    G.day = 1; makeStock6();
    return { bad: [...bad], searchable: FURN.filter(f => f.loot).length };
  });
  check(!loot.bad.length && loot.searchable > 30, `攤位、紙箱、倉庫、寶箱、商店只有設計師訂的東西（不該出現的：${loot.bad.join('、') || '沒有'}；可以搜的 ${loot.searchable} 個）`);
  await shot('1-park-entrance');
  // 設計師第十一次紙條第 6 批：動物展板、怪奇展台、攤位、入口廣場照參考照片做真（畫是當場用畫布畫的，零件合併成幾個網格）
  const p6 = await page.evaluate(() => window.park6Info());
  check(['board6', 'glass6', 'pelt6', 'arch6', 'plateBook6'].every(k => p6.tex.includes(k)) && p6.tex.some(k => k.startsWith('poster6')) && p6.tex.some(k => k.startsWith('neon')), `展板的畫、玻璃、標本的毛皮、拱形招牌、海報、霓虹燈的貼圖都畫了（${p6.tex.join('、')}）`);
  check(p6.parts.freak6 && p6.parts.freak6.glass && p6.parts.freak6.beasts === 2, `怪奇展台有玻璃和兩隻標本（${JSON.stringify(p6.parts.freak6)}）`);
  check(Object.values(p6.parts).every(q => q.n <= 34 && q.tri < 14000), `每個場景的零件有合併（${JSON.stringify(p6.parts)}）`);
  for (const [name, x, y, face, pitch] of [['1b-board', 8.8, 44.6, -Math.PI / 2, 0.12], ['1c-freak', 10.6, 16.4, -Math.PI / 2, 0.12], ['1d-stall', 32.6, 46.4, -Math.PI / 2, 0.02], ['1e-booth', 34.6, 55, 0, 0.12], ['1f-notice', 25, 58.6, -Math.PI / 2, 0.12]]) {
    await page.evaluate(([x, y, face, pitch]) => { G.enemies = []; Object.assign(G.p, { x, y, face, pitch }); }, [x, y, face, pitch]);
    await sleep(1200);
    await shot(name);
  }
  await page.evaluate(() => Object.assign(G.p, { x: W6.start.x, y: W6.start.y, face: -Math.PI / 2, pitch: 0 }));
  // 一直都是跑；拍照：沒對準拍不到、對準了越近越清楚越值錢、沒膠卷不能拍
  const cam = await page.evaluate(() => {
    const out = {};
    Object.assign(G.p, { x: 32.5, y: 54.5, face: -Math.PI / 2, pitch: 0 }); G.enemies = []; G.t = 100; G.p.stam = 100;
    keys.w = true; for (let i = 0; i < 10; i++) update(0.03); keys.w = false;
    out.ran = G.p.stam < 100;   // 不用按跑也在用體力
    Object.assign(G.p, { x: 32.5, y: 54.5, face: -Math.PI / 2, pitch: 0 });
    G.w6.shotCd = 0; shoot6(); out.empty = { photos: G.w6.photos.length, film: G.w6.cam.film };
    const far = spawnEnemy('smile6', { x: 32.5, y: 44.5 }); far.spawn = 0; far.stunT = 99;
    G.w6.shotCd = 0; shoot6(); const a = G.w6.photos[G.w6.photos.length - 1];
    far.y = 51.5;
    G.w6.shotCd = 0; shoot6(); const b = G.w6.photos[G.w6.photos.length - 1];
    out.far = a && { k: a.k, q: a.q, v: a.v, grade: a.grade }; out.near = b && { q: b.q, v: b.v, img: (b.img || '').slice(0, 22), flashed: far.flashed > 0 };
    out.film = G.w6.cam.film;
    G.w6.shotCd = 0; shoot6(); out.noFilm = G.w6.photos.length;
    addItem('film6', 5); loadFilm6(); out.reload = { film: G.w6.cam.film, bag: G.inv.film6 || 0 };
    // 側面（沒對準）拍不到
    G.p.face = 0; G.w6.shotCd = 0; shoot6(); out.side = G.w6.photos.length; G.p.face = -Math.PI / 2;
    G.enemies = [];
    return out;
  });
  check(cam.ran, '第六關一直都是跑（不用按跑也在用體力）');
  check(cam.empty.photos === 0 && cam.empty.film === 2, `沒對準怪物：膠卷照樣用掉、相簿裡沒有照片（${JSON.stringify(cam.empty)}）`);
  check(cam.far && cam.far.k === 'smile6' && cam.far.grade === 'fengdu' && cam.near && cam.near.q > cam.far.q && cam.near.v >= cam.far.v && cam.near.flashed, `拍到微笑傳染病：近的比遠的清楚、值錢，被閃光閃到（遠 ${JSON.stringify(cam.far)}、近 ${JSON.stringify(cam.near)}）`);
  check(cam.near.img.startsWith('data:image/jpeg'), `照片要有當時畫面的縮圖（${cam.near.img}）`);
  check(cam.film === 0 && cam.noFilm === 2 && cam.reload.film === 3 && cam.reload.bag === 2 && cam.side === 2, `膠卷用完不能拍；背包裡的膠卷自動裝進相機、最多 3 張（${JSON.stringify(cam)}）`);
  // 賣照片、神秘客戶 2 倍、買相機和東西
  const shop = await page.evaluate(() => {
    const out = {}, w = G.w6;
    w.client = null; const p0 = [...photoPrices6().values()].reduce((a, b) => a + b, 0);
    w.client = { want: 'smile6', name: '微笑傳染病' }; const p1 = [...photoPrices6().values()].reduce((a, b) => a + b, 0);
    out.double = p1 > p0 * 1.8;
    G.coins = 0; openShop6();
    out.modal = document.getElementById('mTitle').textContent;
    out.cards = document.querySelectorAll('#modal .photo6').length;
    document.querySelector('#modal [data-act="sellall"]').click();
    out.coins = G.coins; out.left = w.photos.length; out.p1 = p1;
    G.coins = 200;
    document.querySelector('#modal [data-act="tab:buy"]').click();
    const camBtn = [...document.querySelectorAll('#modal .shopcard')].find(c => c.textContent.includes('稀有相機'));
    camBtn.querySelector('button').click();
    out.cam = w.cam.lv; out.cap = CAMERAS[w.cam.lv].film;
    const herb = G.stock.findIndex(s => s.id === 'herb6'); out.hasHerbDay1 = herb >= 0;
    closeModal();
    return out;
  });
  check(shop.modal.includes('人形模特兒') && shop.cards === 2 && shop.double && shop.coins === shop.p1 && shop.coins > 0 && shop.left === 0, `跟人形模特兒賣照片：神秘客戶指定的 2 倍、全部賣掉拿到硬幣（${JSON.stringify(shop)}）`);
  check(shop.cam === 2 && shop.cap === 6, `買稀有相機：一次裝 6 張膠卷（${JSON.stringify(shop)}）`);
  // 東西：神仙藥草（血和理智 150%）、閃光燈泡、能量飲料；寶箱（鑽石寶箱要 3 把鑰匙）
  const use = await page.evaluate(() => {
    const out = {}, p = G.p;
    p.hp = 30; p.san = 20; addItem('herb6', 1); G.selId = 'herb6'; useSelected();
    out.herb = { hp: p.hp, san: p.san, over: p.over && [p.over.hp, p.over.san] };
    p.hp = 70; update6(0.05); out.refill = { hp: p.hp, over: p.over && p.over.hp };
    const e = spawnEnemy('teacher6', { x: p.x + 2, y: p.y }); e.spawn = 0;
    addItem('flashbulb6', 1); G.selId = 'flashbulb6'; useSelected(); out.stun = e.stunT >= 2.9;
    G.enemies = [];
    p.stam = 5; addItem('energy6', 1); G.selId = 'energy6'; useSelected(); out.energy = p.stam;
    G.chests3 = [{ x: Math.floor(p.x) + 1, y: Math.floor(p.y), lv: 5, open: false, out: false, face: 0 }]; rebuildChestGrid();
    G.inv.key = 2; openChest3(G.chests3[0]); out.locked = !G.chests3[0].open;
    G.inv.key = 3; G.diff = 'easy'; const r = Math.random; Math.random = () => 0.99; openChest3(G.chests3[0]); Math.random = r;
    out.open = G.chests3[0].open; out.keys = G.inv.key || 0; out.got = Object.keys(G.inv).join();
    closeModal();
    return out;
  });
  check(use.herb.hp === 100 && use.herb.san === 100 && use.herb.over.join() === '50,50' && use.refill.hp === 100 && use.refill.over === 20, `神仙藥草：血和理智滿了再多一半，被扣掉會先補回來（${JSON.stringify(use)}）`);
  check(use.stun && use.energy === 100, `閃光燈泡把怪物閃暈 3 秒、能量飲料體力全滿（${JSON.stringify(use)}）`);
  check(use.locked && use.open && use.keys === 0 && use.got.includes('herb6'), `鑽石寶箱用 3 把鑰匙打開，裡面有神仙藥草（${JSON.stringify(use)}）`);
  // 天氣：6 天有天氣；畸變天有怪東西，拍下來是畸形照片；霧天、寂寒
  const wx = await page.evaluate(() => {
    const out = { days: Object.keys(W6_WEATHER).length, kinds: [...new Set(Object.values(W6_WEATHER).flat())].sort().join() };
    G.day = 4; G.force5 = []; startDay4(4);
    out.warp = wxOn5('warp'); G.w6.anomT = 0; update6(0.05); out.anoms = G.w6.anoms.length;
    const a = G.w6.anoms[0];
    // 怪東西搬到起點北邊 3 格（空地）：照牠原本的位置搬玩家，有時會搬到欄杆外面、地圖外面
    if (a) { Object.assign(a, { x: W6.start.x, y: W6.start.y - 3, type: 'ladder' }); Object.assign(G.p, { x: W6.start.x, y: W6.start.y, face: -Math.PI / 2 }); G.w6.cam.film = 3; G.w6.shotCd = 0; shoot6(); const ph = G.w6.photos[G.w6.photos.length - 1]; out.weird = ph && { k: ph.k, grade: ph.grade, v: ph.v }; }
    G.w6.pulseT = 0; const r = Math.random; Math.random = () => 0.1; update6(0.05); Math.random = r; out.big = G.w6.bigT > 0;
    G.day = 2; startDay4(2); out.fog = fog5() === 1;
    G.day = 7; startDay4(7); out.cold = !!G.cold;
    G.day = 6; out.red = RED_MOON_W6.includes(6);
    return out;
  });
  check(wx.days === 6 && wx.kinds === 'cold,fog,red,warp', `12 天裡有 6 天有天氣：霧天、紅月、寂寒、畸變天（${JSON.stringify(wx)}）`);
  check(wx.warp && wx.anoms === 1 && wx.weird && wx.weird.k === 'anom:ladder' && wx.weird.grade === 'weird' && wx.weird.v >= 6 && wx.big, `畸變天：出現怪東西、拍下來是畸形照片、場景突然變大（${JSON.stringify(wx)}）`);
  check(wx.fog && wx.cold, `第 2 天霧天、第 7 天寂寒（${JSON.stringify(wx)}）`);
  await sleep(1200);
  await shot('2-warp-day');
  // 晚上：6 隻新怪物都叫出來動一動，不能出錯；排程；黑化布偶抱人、閃光讓牠鬆手
  await page.evaluate(() => { G.day = 10; G.force5 = []; startDay4(10); G.p.hp = 100; G.p.san = 100; G.p.over = null; G.t = DAY_LEN - 0.05; Object.assign(G.p, { x: 32.5, y: 54.5, face: -Math.PI / 2, pitch: 0.05 }); });
  await page.waitForFunction(() => G.phase === 'night', null, { timeout: 20000 });
  const night = await page.evaluate(() => {
    const sched = G.ev.schedule.map(s => s.type), kinds = ['smile6', 'doctor6', 'cold6', 'teacher6', 'm6', 'plush6'];
    G.enemies = [];
    kinds.forEach((k, i) => { const e = spawnEnemy(k, { x: 26 + i * 2.6, y: 48.5 }); if (e) e.spawn = 0; });
    G.p.flash = true; G.p.bat = 100; G.p.inv = 99;
    for (let i = 0; i < 60; i++) { updateEnemies(0.05); update6(0.05); }
    const out = { kinds: G.enemies.map(e => e.kind), sched, grades: kinds.map(k => GRADES[gradeOfKind(k)].name).join() };
    // 黑化布偶：沒看著牠就衝過來抱住；拍照（閃光）讓牠鬆手
    G.enemies = []; G.p.inv = 0; G.p.hp = 100;
    const e = spawnEnemy('plush6', { x: G.p.x, y: G.p.y + 1.4 }); e.spawn = 0; e.cd = 0;
    for (let i = 0; i < 30 && G.w6.hug !== e; i++) updateEnemies(0.05);
    out.hug = G.w6.hug === e; const hp0 = G.p.hp; for (let i = 0; i < 10; i++) updateEnemies(0.05); out.drain = G.p.hp < hp0;
    G.w6.cam.film = 3; G.w6.shotCd = 0; shoot6(); updateEnemies(0.05); out.freed = G.w6.hug === null && e.flashed > 0;
    G.enemies = []; G.p.hp = 100; G.p.san = 100; G.p.inv = 99;
    kinds.forEach((k, i) => { const m = spawnEnemy(k, { x: 26 + i * 2.6, y: 49.5 }); m.spawn = 0; m.stunT = 99; });
    return out;
  });
  check(['smile6', 'doctor6', 'cold6', 'teacher6', 'm6', 'plush6'].every(k => night.kinds.includes(k)), `第六關的 6 隻新怪物都要能在晚上出現、動起來不出錯（${night.kinds.join('、')}）`);
  check(night.sched.includes('plush6') && night.grades === '酆都,酆都,閻羅,域主,域主,主宰', `第 10 夜要排到黑化布偶；等級照設計圖（${night.sched.join('、')}；${night.grades}）`);
  check(night.hug && night.drain && night.freed, `黑化布偶會抱住你一直扣血，相機的閃光讓牠鬆手（${JSON.stringify({ hug: night.hug, drain: night.drain, freed: night.freed })}）`);
  await page.evaluate(() => { G.p.flash = true; G.p.bat = 100; });
  await sleep(3000);
  await shot('3-night-monsters');
  // 存檔、讀檔：相機、相簿、多出來的血
  const sv = await page.evaluate(() => {
    G.w6.cam = { lv: 3, film: 7 }; G.p.over = { hp: 12, san: 3 };
    const s = save4();
    load6(JSON.parse(JSON.stringify(s.w6)));
    return { cam: G.w6.cam, photos: G.w6.photos.length, over: G.p.over, saved: !!s.w6 && !!s.w5 };
  });
  check(sv.saved && sv.cam.lv === 3 && sv.cam.film === 7 && sv.photos >= 1 && sv.over.hp === 12, `存檔要記得相機、相簿、神仙藥草多出來的血（${JSON.stringify(sv)}）`);
  // 真的存檔、讀檔（存檔清單寫第 6 關）
  const rl = await page.evaluate(() => { G.w6.cam = { lv: 2, film: 4 }; saveGame(); const s = readSave(), row = readSaves()[0]; const ok = loadGame(); return { ok, world: curWorld, sw: s.world, cam: G.w6.cam, chests: G.chests3.length, row: row && row.world, merchant: Math.hypot(MERCHANT_POS.x - W6.merchant.x, MERCHANT_POS.y - W6.merchant.y) < 0.01 }; });
  check(rl.ok && rl.world === 6 && rl.sw === 6 && rl.cam.lv === 2 && rl.cam.film === 4 && rl.row === 6 && rl.merchant, `存檔再讀檔要回到第六關、相機還在、存檔清單寫第 6 關（${JSON.stringify(rl)}）`);
  await page.evaluate(() => startPlay());
  // 圖鑑：第六關的分頁、新等級的邊框
  const bk = await page.evaluate(() => { pauseGame(); openBook('pause'); showBookPage(6); return { cards: [...document.querySelectorAll('#bookList .card h4')].map(h => h.firstChild.textContent).join(), frames: document.querySelectorAll('#bookList .gf-lord, #bookList .gf-ruler').length, tags: document.querySelectorAll('#bookGrades .gtag').length }; });
  check(bk.cards.includes('黑化布偶') && bk.cards.includes('老師') && bk.cards.includes('實驗體 M-6') && bk.cards.includes('沸騰先生') && bk.cards.includes('人頭怪物') && bk.frames === 3 && bk.tags === 21, `生物圖鑑有第六關的 6 隻怪物（含改名後的沸騰先生、人頭怪物），域主、主宰用新的邊框，等級共 21 級（${JSON.stringify(bk)}）`);
  await sleep(2500);
  await shot('4-book6');
});

await scenario('w6b', '設計師第十一次紙條第 7、8 批（?world=6&kit=1）：摩天輪和旋轉木馬能坐、會轉、實心（晚上摩天輪只能坐一圈），食物是看得出來的 3D 模型、攤位和架上的東西看著按 E 拿，畸變天的 20 種異常（羊跑出來、玻璃碎了……）', { limit: 300000 }, async ({ page, shot, check }) => {
  await page.goto(BASE + '?world=6&kit=1', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play' && curWorld === 6, null, { timeout: 60000 });
  await sleep(1500);
  // 食物和第六關的東西不是盒子
  const r0 = await page.evaluate(() => window.rides6Info());
  const boxes = Object.entries(r0.foods).filter(([, v]) => v.box || v.n < 1).map(([k]) => k);
  check(!boxes.length, `第六關的食物和東西都有自己的 3D 模型，不是貼了圖示的盒子（還是盒子的：${boxes.join('、') || '沒有'}；${Object.entries(r0.foods).map(([k, v]) => k + ' ' + v.n).join('、')}）`);
  check(r0.wheel6 && r0.wheel6.cabs === 12 && r0.carousel6 && r0.carousel6.horses === 8, `摩天輪有 12 個車廂、旋轉木馬有 8 匹馬（${JSON.stringify(r0.wheel6)}、${JSON.stringify(r0.carousel6)}）`);
  check(r0.wheel6.n <= 120 && r0.carousel6.n <= 60, `摩天輪和旋轉木馬的零件有合併（${r0.wheel6.n}、${r0.carousel6.n} 個網格）`);
  // 架上的東西：攤位、鐵架、紙箱上擺著真的東西，看著按 E 拿
  const sh = await page.evaluate(() => {
    const ok = new Set(['coin', 'key', 'battery', 'film6', 'apple5', 'toast6', 'cheese6', 'drum6', 'coffee6', 'energy6', 'chili6', 'honey6', 'shroom6', 'medpack6', 'bandage', 'herb6', 'cotton6', 'popcorn6', 'flashbulb6', 'blk1', 'blk2', 'blk3', 'blk4', 'blk5', 'strongflash', 'megaflash', 'flash4', 'flash5', 'flash6', 'flash7']);
    const on = G.pickups.filter(pk => pk.s), by = {}, bad = new Set();
    for (const pk of on) { const f = FURN_BY_ID[pk.s]; by[f ? f.type : '?'] = (by[f ? f.type : '?'] || 0) + 1; if (!ok.has(pk.id) && !/^bulb\d+$/.test(pk.id)) bad.add(pk.id); }
    for (let d = 2; d <= 12; d++) { G.pickups = G.pickups.filter(pk => !pk.s); G.day = d; stock6(true); for (const pk of G.pickups) if (pk.s && !ok.has(pk.id) && !/^bulb\d+$/.test(pk.id)) bad.add(pk.id); }
    G.day = 1;
    const noSearch = ['stall6', 'rack6', 'crate6'].every(t => DISPLAY4[t]) && !Object.keys(G.containers).some(id => FURN_BY_ID[id] && DISPLAY4[FURN_BY_ID[id].type] && G.containers[id].items.length);
    // 走到一個攤位前面，看著架上的一樣東西拿起來
    const pk = G.pickups.find(q => q.s && FURN_BY_ID[q.s].type === 'stall6'), f = FURN_BY_ID[pk.s];
    let spot = null;
    for (let i = 0; i < 80 && !spot; i++) { const a = i * 0.39, d = 0.95 + Math.floor(i / 16) * 0.12, x = pk.x + Math.cos(a) * d, y = pk.y + Math.sin(a) * d; if (walkable(x, y) && !hits(x, y, 0.45)) spot = { x, y }; }
    if (!spot) return { on: on.length, by, bad: [...bad], noSearch, spot: null };
    for (const id of Object.keys(G.inv)) if (id !== 'pan') delete G.inv[id]; G.hand = null;
    G.enemies = []; Object.assign(G.p, { x: spot.x, y: spot.y, z: 0, face: Math.atan2(pk.y - spot.y, pk.x - spot.x), pitch: Math.atan2((pk.z || 0) + 0.1 - 1.5, Math.hypot(pk.x - spot.x, pk.y - spot.y)) });
    const lp = lookedPickup4(), n0 = G.inv[pk.id] || 0, c0 = G.coins, tg = getTarget();
    return { on: on.length, by, bad: [...bad], noSearch, spot, id: pk.id, z: pk.z, type: f.type, looked: !!lp && lp.pk === pk, label: tg && tg.label, n0, c0 };
  });
  check(sh.on >= 20 && sh.by.stall6 >= 6 && sh.by.rack6 >= 2 && sh.by.crate6 >= 2 && !sh.bad.length, `攤位、鐵架、紙箱上擺著真的東西（${sh.on} 樣：${JSON.stringify(sh.by)}），12 天都只有設計師訂的（不該出現的：${sh.bad.join('、') || '沒有'}）`);
  check(sh.noSearch, '攤位、鐵架、紙箱不再是「按住搜索」（東西直接擺在架上）');
  check(sh.spot && sh.looked && sh.z > 0.5, `站在攤位前面看著架上的 ${sh.id}（高 ${sh.z}）就對得到它（互動鈕：${sh.label}）`);
  await sleep(900);
  await shot('1-stall-food');
  const took = await page.evaluate(sh => {
    const pk = G.pickups.find(q => q.s && q.id === sh.id && Math.abs(q.z - sh.z) < 0.01);
    if (pk) Object.assign(G.p, { x: sh.spot.x, y: sh.spot.y, z: 0, face: Math.atan2(pk.y - sh.spot.y, pk.x - sh.spot.x), pitch: Math.atan2((pk.z || 0) + 0.1 - 1.5, Math.hypot(pk.x - sh.spot.x, pk.y - sh.spot.y)) });
    const n = G.pickups.length; const lp = lookedPickup4(); if (lp) takePickup4(lp.pk);
    if (G.pickups.length === n) return { dbg: { lp: !!lp, p: [G.p.x, G.p.y, G.p.z, G.p.face, G.p.pitch], fits: lp && bagFits(lp.pk.id), id: lp && lp.pk.id, inv: Object.keys(G.inv).join() } };
    return { gone: G.pickups.length === n - 1, got: (G.inv[sh.id] || 0) > sh.n0 || G.coins > sh.c0 || (G.hand && G.hand.id === sh.id) };
  }, sh);
  check(took.gone && took.got, `看著按 E 把它拿起來了（架上少一樣：${took.gone}，拿到：${took.got}${took.dbg ? JSON.stringify(took.dbg) : ''}）`);
  // 手上拿的食物、地上的食物近看
  await page.evaluate(() => {
    const p = G.p; Object.assign(p, { x: 32.5, y: 56.5, face: -Math.PI / 2, pitch: -0.5 }); G.pickups = G.pickups.filter(q => q.s);
    ['apple5', 'toast6', 'cheese6', 'drum6', 'coffee6', 'energy6', 'chili6', 'honey6', 'shroom6', 'medpack6', 'herb6', 'cotton6', 'popcorn6', 'flashbulb6', 'film6'].forEach((id, i) => G.pickups.push({ id, x: 31.1 + (i % 5) * 0.7, y: 55.5 - Math.floor(i / 5) * 0.55 }));
    addItem('drum6', 1); G.selId = 'drum6'; G.handEmpty = false;
  });
  await sleep(1200);
  await shot('2-foods-ground');
  // 實心：走不進摩天輪和旋轉木馬的底座
  const solid = await page.evaluate(() => {
    const out = {};
    for (const t of ['wheel6', 'carousel6']) { const f = FURN.find(q => q.type === t); let free = 0; for (let y = f.y; y < f.y + f.h; y++) for (let x = f.x; x < f.x + f.w; x++) if (!hits(x + 0.5, y + 0.5, 0.3)) free++; out[t] = { free, w: f.w, h: f.h, top: tileTopH(f.x, f.y) }; }
    return out;
  });
  check(solid.wheel6.free === 0 && solid.carousel6.free === 0, `摩天輪和旋轉木馬是實心的，走不穿也站不上去（${JSON.stringify(solid)}）`);
  // 坐摩天輪：白天轉一整圈
  const wh = await page.evaluate(() => {
    const out = {}, f = FURN.find(q => q.type === 'wheel6'), p = G.p;
    G.enemies = []; G.phase = 'day'; G.t = 30; G.w6.rideCd = 0;
    Object.assign(p, { x: f.x + f.w / 2, y: f.y + f.h + 0.6, z: 0, face: -Math.PI / 2, pitch: 0.1 });
    const tg = getTarget(); out.label = tg && tg.label;
    if (tg && tg.action) tg.action();
    out.on = !!(ride && ride.r6 === 'wheel'); if (!out.on) return out;
    out.z0 = p.z; out.early = rideCanLeave6();
    let top = 0, far = null, blocked = false, laps = 0, e = null, reach = null;
    for (let i = 0; i < 130 && ride; i++) {
      G.t += 0.5; updateRide6(0.5); top = Math.max(top, p.z);
      if (i === 60) {   // 在最高點附近：下不來、怪物打不到
        const lbl = getTarget(); out.midLabel = lbl && lbl.label + '／' + (lbl.sub || ''); tryJump(); blocked = !!ride;
        e = spawnEnemy('smile6', { x: p.x, y: p.y + 0.3 }); reach = outOfReach(e); G.enemies = [];
        far = { z: p.z, x: p.x };
      }
    }
    for (let i = 0; i < 200 && ride && !(G.ev.wheelLap6 && rideCanLeave6()); i++) { G.t += 0.5; updateRide6(0.5); }
    out.top = top; out.blocked = blocked; out.reach = reach; out.far = far; out.still = !!ride; out.canLeave = ride ? rideCanLeave6() : null;
    out.offLabel = ride ? (getTarget() || {}).label : null;
    return out;
  });
  check(wh.label === '坐摩天輪' && wh.on, `走到摩天輪底座前面可以坐進車廂（互動鈕：${wh.label}）`);
  check(wh.top > 12 && wh.blocked && wh.reach === true, `跟著輪子轉到十幾公尺高（最高 ${wh.top && wh.top.toFixed(1)} 公尺）；在上面下不來（${wh.midLabel}）、地上的怪物打不到（${wh.reach}）`);
  check(wh.still && wh.canLeave && wh.offLabel === '下車廂', `白天轉完一圈回到最低點，可以下來也可以繼續坐（互動鈕：${wh.offLabel}）`);
  await sleep(600);
  // 在車廂裡往外看（往上轉一點再拍）
  await page.evaluate(() => { for (let i = 0; i < 24; i++) { G.t += 0.5; updateRide6(0.5); } G.p.face = Math.PI / 2; G.p.pitch = -0.25; });
  await sleep(1500);
  await shot('3-wheel-riding');
  const lvl = await page.evaluate(() => window.rides6Info().wheel6);
  check(Math.abs(lvl.rot) > 0.5 && lvl.level < 0.06, `整個輪子在轉（${lvl.rot.toFixed(2)} 弧度），車廂保持水平（最歪的 ${lvl.level.toFixed(3)}）`);
  const off = await page.evaluate(() => {
    for (let i = 0; i < 200 && !rideCanLeave6(); i++) { G.t += 0.5; updateRide6(0.5); }
    tryJump();
    const f = FURN.find(q => q.type === 'wheel6');
    return { off: !ride, z: G.p.z, south: G.p.y > f.y + f.h, ok: walkable(G.p.x, G.p.y) && !hits(G.p.x, G.p.y, 0.3), drop: G.p.camDrop };
  });
  check(off.off && off.z === 0 && off.south && off.ok && !off.drop, `回到最低點按跳（或互動鈕）下來，站在底座南邊（${JSON.stringify(off)}）`);
  // 晚上：只能坐一圈，之後 90 秒不能坐
  const nt = await page.evaluate(() => {
    const out = {}, f = FURN.find(q => q.type === 'wheel6'), p = G.p;
    G.phase = 'night'; G.t = 20; G.enemies = []; G.w6.rideCd = 0;
    Object.assign(p, { x: f.x + f.w / 2, y: f.y + f.h + 0.6, z: 0, face: -Math.PI / 2, pitch: 0.1 });
    boardRide6(f); out.on = !!ride;
    for (let i = 0; i < 140 && ride; i++) { G.t += 0.5; updateRide6(0.5); }
    out.kicked = !ride; out.cd = G.w6.rideCd; out.z = p.z;
    boardRide6(f); out.again = !!ride;
    const c = FURN.find(q => q.type === 'carousel6'); boardRide6(c); out.horseToo = !!ride;
    G.w6.rideCd = 0; G.phase = 'day'; G.t = 60;
    return out;
  });
  check(nt.on && nt.kicked && nt.cd > 80 && nt.z === 0 && !nt.again && !nt.horseToo, `晚上坐滿一圈會被放回地上，之後 90 秒兩樣設施都不能坐（${JSON.stringify(nt)}）`);
  // 旋轉木馬：坐上去跟著轉、跟著上下，隨時可以下來；木馬不高，怪物打得到
  const hs = await page.evaluate(() => {
    const out = {}, f = FURN.find(q => q.type === 'carousel6'), p = G.p, cx = f.x + f.w / 2, cy = f.y + f.h / 2;
    let spot = null;
    for (let i = 0; i < 40 && !spot; i++) { const a = i * 0.5, x = cx + Math.cos(a) * (f.w / 2 + 0.6), y = cy + Math.sin(a) * (f.h / 2 + 0.6); if (walkable(x, y) && !hits(x, y, 0.3)) spot = { x, y }; }
    Object.assign(p, { x: spot.x, y: spot.y, z: 0, face: Math.atan2(cy - spot.y, cx - spot.x), pitch: 0 });
    const tg = getTarget(); out.label = tg && tg.label; if (tg && tg.action) tg.action();
    out.on = !!(ride && ride.r6 === 'horse'); if (!out.on) return out;
    const a0 = Math.atan2(p.y - cy, p.x - cx); let zmin = 9, zmax = -9, moved = 0;
    for (let i = 0; i < 80; i++) { update6(0.1); updateRide6(0.1); zmin = Math.min(zmin, p.z); zmax = Math.max(zmax, p.z); }
    moved = Math.abs(Math.atan2(p.y - cy, p.x - cx) - a0); out.moved = moved; out.bob = zmax - zmin; out.rad = Math.hypot(p.x - cx, p.y - cy); out.z = p.z;
    const e = spawnEnemy('smile6', { x: p.x + 0.4, y: p.y }); out.reach = outOfReach(e); G.enemies = [];
    out.off = (getTarget() || {}).label;
    return out;
  });
  check(hs.label === '坐旋轉木馬' && hs.on && hs.moved > 0.3 && hs.bob > 0.2 && Math.abs(hs.rad - 1.75) < 0.05, `坐上旋轉木馬跟著轉（轉了 ${hs.moved && hs.moved.toFixed(2)} 弧度）、跟著木馬一上一下（${hs.bob && hs.bob.toFixed(2)} 公尺）`);
  check(hs.reach === false && hs.off === '下木馬', `木馬不高，怪物照樣打得到（${hs.reach}）；互動鈕是「${hs.off}」`);
  await page.evaluate(() => { G.p.pitch = -0.1; });
  await sleep(1500);
  await shot('4-horse-riding');
  const r1 = await page.evaluate(() => { const i = window.rides6Info().carousel6; tryJump(); return { i, off: !ride, z: G.p.z, ok: !hits(G.p.x, G.p.y, 0.3) }; });
  check(r1.off && r1.z === 0 && r1.ok && Math.max(...r1.i.ys) - Math.min(...r1.i.ys) > 0.1, `按跳下木馬，站回地上；木馬一匹高一匹低（${r1.i.ys.map(y => y.toFixed(2)).join('、')}）`);
  // 從外面看摩天輪和旋轉木馬
  for (const [name, x, y, face, pitch] of [['5-wheel', 32, 15.5, -Math.PI / 2, 0.42], ['5b-wheel-base', 32, 9.2, -Math.PI / 2, 0.25]]) {
    await page.evaluate(([x, y, face, pitch]) => { G.enemies = []; let q = { x, y }; for (let i = 0; i < 30 && (hits(q.x, q.y, 0.3) || !walkable(q.x, q.y)); i++) q = { x: x + (i % 5 - 2) * 0.6, y: y + Math.floor(i / 5) * 0.6 }; Object.assign(G.p, { x: q.x, y: q.y, z: 0, face, pitch }); }, [x, y, face, pitch]);
    await sleep(1500);
    await shot(name);
  }
  await page.evaluate(() => { const f = FURN.find(q => q.type === 'carousel6'), cx = f.x + f.w / 2, cy = f.y + f.h / 2; let q = null; for (let i = 0; i < 40 && !q; i++) { const a = Math.PI / 2 + i * 0.4, x = cx + Math.cos(a) * 5, y = cy + Math.sin(a) * 5; if (walkable(x, y) && !hits(x, y, 0.3)) q = { x, y }; } Object.assign(G.p, { x: q.x, y: q.y, z: 0, face: Math.atan2(cy - q.y, cx - q.x), pitch: 0.12 }); });
  await sleep(1500);
  await shot('6-carousel');
  // 畸變天的 20 種異常：每一種都生得出來、畫得出來、不報錯，結束以後場景改回來
  const an = await page.evaluate(async () => {
    const out = { n: Object.keys(ANOM6).length, bad: [], names: [] }, w = G.w6;
    G.force5 = ['warp']; G.wx5 = null; startDay6(1); out.warp = wxOn5('warp');
    G.enemies = []; w.anoms = []; w.anomSeen = [];
    Object.assign(G.p, { x: 32.5, y: 40.5, z: 0 });
    for (const k of Object.keys(ANOM6)) { const o = spawnAnom6(k); if (!o || o.type !== k) out.bad.push(k); else out.names.push(ANOM6[k].name); }
    out.all = w.anoms.length;
    for (let i = 0; i < 20; i++) { anomTick6(0.1); for (const a of w.anoms) a.t += 0.1; }
    await new Promise(r => setTimeout(r, 1800));
    const ri = window.rides6Info(); out.built = ri.anoms.length; out.ghosts = ri.wheel6.ghosts; out.freak = ri.freak;
    out.lampsDay = FURN.filter(f => f.type === 'lamp6' && lampLit6(f, false)).length;
    // 自動出現的：一種一種來、不重複
    w.anoms = []; w.anomSeen = []; const seen = new Set();
    for (let i = 0; i < 20; i++) { const o = spawnAnom6(); if (o) seen.add(o.type); w.anoms = []; }
    out.cycle = seen.size;
    for (let i = 0; i < 40 && window.rides6Info().anoms.length; i++) await new Promise(r => setTimeout(r, 250));   // 沒有 GPU 時一幀很慢，等它畫到
    const r2 = window.rides6Info(); out.after = { built: r2.anoms.length, ghosts: r2.wheel6.ghosts, freak: r2.freak };
    return out;
  });
  check(an.n === 20 && !an.bad.length && an.all === 20 && an.built === 20, `畸變天的異常一共 20 種，每一種都生得出來、畫得出來（生不出來的：${an.bad.join('、') || '沒有'}；畫了 ${an.built} 個；${an.names.join('、')}）`);
  check(an.freak && !an.freak.glass && !an.freak.sheep && an.ghosts === 12 && an.lampsDay > 0, `羊跑出來：展台的玻璃碎了、櫃子裡的羊不見了；摩天輪每個車廂都有人影（${an.ghosts}）；路燈白天亮著（${an.lampsDay} 盞）`);
  check(an.cycle === 20, `自己出現的異常不會重複，20 個剛好 20 種都輪到（${an.cycle}）`);
  check(an.after.built === 0 && an.after.freak.glass && an.after.freak.sheep && an.after.ghosts === 0, `異常結束以後場景改回來（${JSON.stringify(an.after)}）`);
  // 羊跑出來（設計師舉的例子）：拍得到、靠近理智會掉
  const sp = await page.evaluate(async () => {
    const w = G.w6; w.anoms = []; G.enemies = [];
    const a = spawnAnom6('sheep'); a.t = 6;
    const s = sheepPos6(a), f = FURN_BY_ID.freak6;
    const out = { out: !(s.x >= f.x && s.x < f.x + f.w && s.y >= f.y && s.y < f.y + f.h), walk: walkable(s.x, s.y) };
    Object.assign(G.p, { x: s.x + 2.2, y: s.y + 0.2, z: 0, face: Math.atan2(-0.2, -2.2), pitch: -0.15, san: 80 });
    for (let i = 0; i < 10; i++) anomTick6(0.1);
    out.san = G.p.san;
    w.cam.film = 3; w.shotCd = 0; const n0 = w.photos.length; shoot6(); const ph = w.photos[w.photos.length - 1];
    out.photo = w.photos.length > n0 && ph && { k: ph.k, v: ph.v };
    const s2 = sheepPos6(a); Object.assign(G.p, { x: s2.x + 2.6, y: s2.y + 1.2, face: Math.atan2(-1.2, -2.6), pitch: -0.12 });
    await new Promise(r => setTimeout(r, 1500));
    return out;
  });
  check(sp.out && sp.walk && sp.san < 80 && sp.photo && sp.photo.v > 0, `雙頭羊走到展台外面（${sp.out}），站太近理智會掉（${sp.san && sp.san.toFixed(1)}），拍下來賣得到錢（${JSON.stringify(sp.photo)}）`);
  await shot('7-anom-sheep');
  // 有小玩法的兩種：空地上的門（走進去到很遠的地方）、售票亭的窗口（拿到一捲膠卷）
  const play = await page.evaluate(() => {
    const w = G.w6, out = {}; w.anoms = [];
    G.enemies = []; G.pickups = G.pickups.filter(q => q.s);
    out.patrol = W6.patrol.filter(q => !walkable(q.x, q.y)).map(q => q.x + ',' + q.y).join(' ');   // 巡邏點壓在樹或路燈上的話，門推了沒反應、怪物也走不到
    const d = spawnAnom6('door'); d.t = 3;
    Object.assign(G.p, { x: d.x + Math.cos(d.rot + Math.PI / 2) * 1.0, y: d.y + Math.sin(d.rot + Math.PI / 2) * 1.0, z: 0 }); G.p.face = Math.atan2(d.y - G.p.y, d.x - G.p.x); G.p.pitch = 0;
    const p0 = { x: G.p.x, y: G.p.y }, tg = getTarget(); out.doorLabel = tg && tg.label; if (tg && tg.action) tg.action();
    out.far = Math.hypot(G.p.x - p0.x, G.p.y - p0.y); out.doorOk = walkable(G.p.x, G.p.y) && !hits(G.p.x, G.p.y, 0.3); out.doorGone = !w.anoms.includes(d) || d.t >= d.life - 2.1;
    const b = spawnAnom6('booth'), f = FURN_BY_ID.booth6, n0 = G.inv.film6 || 0;
    let spot = null; for (let i = 0; i < 40 && !spot; i++) { const a = i * 0.5, x = f.x + f.w / 2 + Math.cos(a) * (f.w / 2 + 0.7), y = f.y + f.h / 2 + Math.sin(a) * (f.h / 2 + 0.7); if (walkable(x, y) && !hits(x, y, 0.3)) spot = { x, y }; }
    Object.assign(G.p, { x: spot.x, y: spot.y, face: Math.atan2(f.y + f.h / 2 - spot.y, f.x + f.w / 2 - spot.x), pitch: 0 });
    const t2 = getTarget(); out.boothLabel = t2 && t2.label; if (t2 && t2.action) t2.action();
    out.film = (G.inv.film6 || 0) - n0; out.got = !!b.got; out.again = ((getTarget() || {}).label || '') === '拿窗口推出來的東西';
    return out;
  });
  check(play.patrol === '', `第六關的巡邏點都要站得了人（站不了的：${play.patrol}）`);
  check(play.doorLabel === '推開門走進去' && play.far > 12 && play.doorOk, `空地上的門：推開走進去，人到了園裡很遠的地方（${play.far && play.far.toFixed(1)} 格；互動鈕：${play.doorLabel}）`);
  check(play.boothLabel === '拿窗口推出來的東西' && play.film === 1 && play.got && !play.again, `售票亭的窗口亮了：拿到 1 捲膠卷，只能拿一次（${JSON.stringify(play)}）`);
  // 幾種異常的畫面
  for (const [name, type, mk] of [['8-anom-stare', 'stare', "const f = FURN.find(q => q.type === 'stall6'); const [x, y] = frontAt4(f, frontLen4(f) / 2, -2.6); Object.assign(G.p, { x, y, face: Math.atan2(f.y + f.h / 2 - y, f.x + f.w / 2 - x), pitch: 0.05 });"],
    ['8b-anom-giant', 'giant', "const s = a.rot | 0, dx = [1, -1, 0, 0][s], dy = [0, 0, 1, -1][s]; Object.assign(G.p, { x: a.x + dx * 12, y: a.y + dy * 12, face: Math.atan2(-dy, -dx), pitch: 0.5 }); let q = 0; while ((hits(G.p.x, G.p.y, 0.3) || !walkable(G.p.x, G.p.y)) && q++ < 30) { G.p.x += dy * 0.5; G.p.y += dx * 0.5; }"],
    ['8c-anom-missing', 'missing', "Object.assign(G.p, { x: 8.8, y: 44.6, face: -Math.PI / 2, pitch: 0.12 });"],
    ['8d-anom-door', 'door', "Object.assign(G.p, { x: a.x + Math.cos(a.rot + Math.PI / 2) * 3, y: a.y + Math.sin(a.rot + Math.PI / 2) * 3, pitch: 0 }); G.p.face = Math.atan2(a.y - G.p.y, a.x - G.p.x);"],
    ['8e-anom-booth', 'booth', "Object.assign(G.p, { x: 34.6, y: 55, face: 0, pitch: 0.12 });"],
    ['8f-anom-steps', 'steps', "a.t = 14; Object.assign(G.p, { x: a.x + Math.cos(a.rot) * 7, y: a.y + Math.sin(a.rot) * 7, pitch: -0.45 }); G.p.face = a.rot + Math.PI;"],
    ['8g-anom-riders', 'riders', "Object.assign(G.p, { x: 32, y: 12.5, face: -Math.PI / 2, pitch: 0.3 });"]]) {
    await page.evaluate(([type, mk]) => { const w = G.w6; w.anoms = []; G.enemies = []; G.p.z = 0; if (ride) leaveRide6(true); const a = spawnAnom6(type); a.t = Math.max(a.t, 4); new Function('a', mk)(a); }, [type, mk]);
    await sleep(1600);
    await shot(name);
  }
  // 存檔讀檔：架上的東西還在；舊存檔（沒有架上的東西）讀進來會補上
  const sv = await page.evaluate(() => {
    G.w6.anoms = []; if (ride) leaveRide6(true);
    const n = G.pickups.filter(pk => pk.s).length; saveGame();
    const raw = JSON.parse(JSON.stringify(readSave()));
    return { n, saved: !!raw, w6: !!(raw && raw.w4 && raw.w4.w6) };
  });
  check(sv.saved && sv.w6 && sv.n > 10, `存檔（架上 ${sv.n} 樣東西）`);
  const errs = await page.evaluate(() => (window.__errs || []).length);
  check(!errs, `沒有報錯（${errs}）`);
});

await scenario('n10', '設計師第十次紙條：站在高處地上的怪物打不到、掉落傷害（第十二次紙條改成 30 公尺受傷、60 公尺倒下）和高度顯示、8 級以上的檯燈和電視才取暖、放在樓上的家具是實體、第六關的寶箱和怪東西同步、口哨、測試版的存檔轉移', {}, async ({ page, shot, check }) => {
  await page.goto(BASE + '?world=4&kit=1', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play' && curWorld === 4, null, { timeout: 60000 });
  const r = await page.evaluate(() => {
    const out = {}, p = G.p;
    G.enemies = [];
    // 怪物貼著你：站在地上會被打，站在 5 公尺高的地方打不到
    const e = Object.assign(spawnEnemy('tall', { x: p.x + 0.3, y: p.y }), { spawn: 0 });
    Object.assign(p, { z: 5, inv: 0, hp: 100 });
    for (let i = 0; i < 5; i++) { e.x = p.x + 0.3; e.y = p.y; e.spawn = 0; updateEnemies(0.05); }
    out.highHp = p.hp; out.highInv = p.inv;
    Object.assign(p, { z: 0, inv: 0, hp: 100 });
    e.x = p.x + 0.3; e.y = p.y; e.spawn = 0; updateEnemies(0.05);
    out.lowHp = p.hp;
    G.enemies = []; Object.assign(p, { hp: 100, inv: 0 });
    // 掉落傷害
    fallHurt(25); out.f30 = p.hp;
    fallHurt(45); out.f60 = p.hp; out.killer = G.killer && G.killer.kind;
    p.hp = 100; fallHurt(65); out.f85 = p.hp; p.hp = 100;
    // 高度顯示
    p.z = 12; overlays4(); out.alt = $('alt4').textContent; out.altShown = !$('alt4').classList.contains('hidden');
    p.z = 50; overlays4(); out.altWarn = $('alt4').classList.contains('warn');
    p.z = 0; overlays4(); out.altHidden = $('alt4').classList.contains('hidden');
    // 8 級以上才取暖
    const tx = Math.floor(p.x), ty = Math.floor(p.y);
    G.power = true; G.lamps = G.lamps.filter(l => !l.free);
    const lamp = { kind: 'lamp', type: 'desk', x: tx, y: ty, h: 0, room: roomGrid[ty][tx], bulb: 7, dying: 0, free: true, face: 0 };
    G.lamps.push(lamp);
    out.heat7 = heat4(p.x, p.y); lamp.bulb = 8; out.heat8 = heat4(p.x, p.y);
    G.lamps = G.lamps.filter(l => l !== lamp);
    // 放在樓上的家具是實體：撞得到、站得上去、從底下走得過去
    const f = FURN.find(o => o.type === 'desk4' && o.move && !o.held);
    liftFurn4(f); G.hand = null;
    Object.assign(f, { x: tx + 3, y: ty, w: 1, h: 1, z: 2 }); addFurn4(f);
    const cx = f.x + 0.5, cy = f.y + 0.5, top = highTop4(f);
    moveWho = p;
    p.z = 2; out.hitAt = hits(cx, cy, 0.3);
    p.z = 0; out.under = hits(cx, cy, 0.3);
    p.z = top; out.onTop = hits(cx, cy, 0.3); out.ground = groundUnder(cx, cy) === top;
    moveWho = null; p.z = 0;
    out.onFloor = !solid[f.y][f.x];
    out.whistle = whistleOK4();
    return out;
  });
  check(r.highHp === 100 && r.highInv === 0 && r.lowHp < 100, `站在 5 公尺高的地方，貼著你的怪物打不到；站在地上會被打（${JSON.stringify(r)}）`);
  check(r.f30 === 100 && r.f60 < 100 && r.f60 > 0 && r.killer === 'fall' && r.f85 <= 0, `掉落傷害：25 公尺沒事、45 公尺受傷、65 公尺倒下（${JSON.stringify(r)}）`);
  check(r.alt === '↕ 12 公尺' && r.altShown && r.altWarn && r.altHidden, `畫面旁邊顯示爬到幾公尺，超過 40 公尺變色，在地上不顯示（${JSON.stringify(r)}）`);
  check(r.heat7 === 0 && r.heat8 > 0, `7 級的檯燈不會暖、8 級的才會（${JSON.stringify(r)}）`);
  check(r.hitAt && !r.under && !r.onTop && r.ground && r.onFloor, `放在 2 公尺高的書桌：同一層撞得到、站得上去、從底下走得過去、不擋地上的怪物（${JSON.stringify(r)}）`);
  check(r.whistle, '第四關可以吹口哨');
  // 真的從 45 公尺高掉下來
  await page.evaluate(() => { G.enemies = []; Object.assign(G.p, { hp: 100, z: 45, vz: 0 }); });
  await page.waitForFunction(() => G.p.z < 0.01 || mode !== 'play', null, { timeout: 60000 });
  const fall = await page.evaluate(() => ({ hp: G.p.hp, mode }));
  check(fall.hp < 100 && fall.hp > 0 && fall.mode === 'play', `從 45 公尺高掉到地上會受傷（${JSON.stringify(fall)}）`);
  await shot('n10-fall');
  // 第一關自己玩不能吹口哨（跟朋友一起玩才有）
  await page.goto(BASE + '?world=1', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play' && curWorld === 1, null, { timeout: 60000 });
  const w1 = await page.evaluate(() => ({ ok: whistleOK4(), fwh: document.body.classList.contains('fwh') }));
  check(!w1.ok && !w1.fwh, `第一關自己玩沒有口哨（${JSON.stringify(w1)}）`);
  // 第六關：寶箱、神秘客戶、怪東西照房主的
  await page.goto(BASE + '?world=6&kit=1&warp', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play' && curWorld === 6, null, { timeout: 60000 });
  const s6 = await page.evaluate(() => {
    const st = JSON.parse(JSON.stringify(net6State())), n = st.chests.length;
    st.chests[0][3] = 1; st.client = { want: 'weird', name: '畸形照片' };
    st.anoms = [{ id: 'a1', type: Object.keys(ANOM6)[0], x: W6.start.x, y: W6.start.y - 4, t: 0, life: 30, rot: 0 }];
    net6Apply(st);
    const out = { n, open: G.chests3[0].open, same: G.chests3.length === n, client: G.w6.client && G.w6.client.want, anoms: G.w6.anoms.length };
    net6Event({ a: 'ch6', x: G.chests3[1].x, y: G.chests3[1].y, open: 1 }); out.ev = G.chests3[1].open;
    net6Event({ a: 'an6', o: { id: 'a2', type: Object.keys(ANOM6)[0], x: W6.start.x + 2, y: W6.start.y - 4, t: 0, life: 30, rot: 0 } }); out.anoms2 = G.w6.anoms.length;
    return out;
  });
  check(s6.n >= 5 && s6.open && s6.same && s6.client === 'weird' && s6.anoms === 1 && s6.ev && s6.anoms2 === 2, `第六關跟朋友一起玩：寶箱開了沒、神秘客戶、怪東西照房主送來的（${JSON.stringify(s6)}）`);
  // 測試版的存檔轉移：貼上存檔可以按「繼續遊戲」，不會寫進正式版的存檔
  await page.goto(BASE + 'test.html', { waitUntil: 'load' });
  await page.waitForFunction(() => typeof refreshTitle === 'function' && mode === 'title', null, { timeout: 60000 });
  const tr = await page.evaluate(() => {
    const before = localStorage.getItem(SAVE_KEY);
    const save = JSON.stringify({ v: 1, day: 3, diff: 'easy', world: 1, p: { x: 19.5, y: 23, hp: 80, san: 100, hunger: 100, bat: 100, flashLv: 1 }, inv: { pan: 1, bulb1: 2 }, sockets: [], lamps: [], containers: {}, stats: { searched: 0, dissolved: 0, bestTier: 1 } });
    const out = { btn: !$('btnTransfer').classList.contains('hidden'), cont0: $('btnContinue').disabled };
    $('btnTransfer').onclick();
    out.h2 = $('transferH2').textContent;
    $('saveIn').value = SAVE_PREFIX + btoa(unescape(encodeURIComponent(save)));
    $('btnLoadSave').onclick();
    out.msg = $('transferMsg').textContent;
    $('btnTransferBack').onclick();
    out.cont1 = $('btnContinue').disabled; out.info = $('saveInfo').textContent;
    out.untouched = localStorage.getItem(SAVE_KEY) === before;
    $('btnContinue').onclick();
    out.day = G.day; out.hp = G.p.hp; out.mode = mode;
    out.untouched2 = localStorage.getItem(SAVE_KEY) === before;
    return out;
  });
  check(tr.btn && tr.cont0 && tr.h2.includes('測試') && tr.msg.startsWith('✅') && !tr.cont1 && tr.info.includes('測試用的存檔'), `測試版有「存檔轉移」，貼上存檔後可以繼續遊戲（${JSON.stringify(tr)}）`);
  check(tr.day === 3 && tr.hp === 80 && tr.mode === 'play' && tr.untouched && tr.untouched2, `用貼上的存檔從第 3 天開始玩，正式版的存檔沒有變（${JSON.stringify(tr)}）`);
});

await scenario('n11', '設計師第十一次紙條：第一世界的浴缸走得進去、有水、坐進去泡澡；浴室地板是卡拉拉白大理石（第二世界還是噴水池的石板）；馬桶坐得下、看著按 E 沖水', {}, async ({ page, shot, check }) => {
  await page.goto(BASE + '?world=1', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play');
  await sleep(1500);
  // 浴缸：從西邊往東走進去，腳下是缸底（0.1 公尺），水面看得到
  const tub = await page.evaluate(() => {
    const f = FURN_BY_ID.bathtub;
    Object.assign(G.p, { x: f.x - 0.6, y: f.y + 1, face: 0, pitch: -0.3, z: 0, vz: 0, grabbed: null, pose: null });
    keys.w = true;
    for (let i = 0; i < 30 && G.p.x < f.x + 1.5; i++) updatePlayer(0.05);
    keys.w = false;
    for (let i = 0; i < 6; i++) updatePlayer(0.05);
    const t = getTarget();
    return { x: G.p.x, z: G.p.z, inTub: G.p.inTub, label: t && t.label, floor: ROOMS.find(r => r.id === 'bathroom').floor };
  });
  check(tub.x > 39.3 && Math.abs(tub.z - 0.1) < 0.02 && tub.inTub, `要走得進浴缸、站在缸底（x ${tub.x.toFixed(2)}、高度 ${tub.z.toFixed(2)}、在水裡 ${tub.inTub}）`);
  check(tub.floor === 'marble', `第一世界浴室的地板要是大理石（${tub.floor}）`);
  await sleep(600);
  await shot('1-tub');
  const sit = await page.evaluate(() => {
    const f = FURN_BY_ID.bathtub;
    Object.assign(G.p, { x: f.x - 0.5, y: f.y + 1, face: 0, pitch: 0, z: 0, pose: null });
    const t = getTarget();
    if (t && t.action) t.action();
    return { label: t && t.label, pose: G.p.pose && G.p.pose.kind, z: G.p.z, inTub: G.p.inTub };
  });
  check(sit.label === '坐進浴缸泡澡' && sit.pose === 'sit' && Math.abs(sit.z - 0.1) < 0.02, `看著浴缸按 E 要坐進去泡澡（互動「${sit.label}」、${sit.pose}、高度 ${sit.z.toFixed(2)}）`);
  await sleep(600);
  await shot('2-soak');
  // 馬桶：看著是「沖水」，按住沖水（3.5 秒內不能再沖）、點一下坐下；坐著時按住也是沖水
  const wc = await page.evaluate(() => {
    standUp();
    const f = FURN_BY_ID.toilet;
    Object.assign(G.p, { x: f.x + 0.5, y: f.y + 1.6, face: -Math.PI / 2, pitch: -0.5, z: 0, vz: 0, pose: null });
    const t = getTarget();
    const before = G.flushN || 0;
    t.action(); t.action();
    const flushed = (G.flushN || 0) - before;
    t.tap();
    const s = getTarget();
    return { label: t.label, sub: t.sub, flushed, pose: G.p.pose && G.p.pose.kind, z: G.p.z, sitLabel: s && s.label };
  });
  check(wc.label === '沖水' && wc.flushed === 1, `看著馬桶按住 E 要沖水、沖完一陣子才能再沖（互動「${wc.label}」、沖了 ${wc.flushed} 次）`);
  check(wc.pose === 'sit' && Math.abs(wc.z - 0.44) < 0.02 && wc.sitLabel === '沖水', `點一下 E 要坐在馬桶上、坐著也能沖水（${wc.pose}、高度 ${wc.z.toFixed(2)}、「${wc.sitLabel}」）`);
  await page.evaluate(() => { standUp(); const f = FURN_BY_ID.toilet; Object.assign(G.p, { x: f.x + 1.6, y: f.y + 1.5, face: Math.atan2(-1.0, -1.1), pitch: -0.55, z: 0 }); G.flushAt = G.time - 0.8; document.getElementById('toasts').innerHTML = ''; });
  await sleep(500);
  await shot('3-toilet');
  await page.evaluate(() => { Object.assign(G.p, { x: 37.5, y: 6.5, face: -2.4, pitch: -0.5 }); });
  await sleep(500);
  await shot('4-marble');
  // 第二世界的浴室還是噴水池（第 3 批才改花園），浴缸、馬桶不是浴缸、馬桶
  await page.goto(BASE + '?world=2', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play');
  const w2 = await page.evaluate(() => ({ floor: ROOMS.find(r => r.id === 'bathroom').floor, tub: FURN_BY_ID.bathtub.type, wc: FURN_BY_ID.toilet.type }));
  check(w2.floor === 'stone' && w2.tub === 'fountain' && w2.wc === 'birdbath', `第二世界不受影響（地板 ${w2.floor}、${w2.tub}、${w2.wc}）`);
});

await scenario('w2g', '設計師第十一次紙條 6～7：第二世界是花園——沒有天花板（天空、晚上有月亮，萬物甦醒變紅）、燈座變路燈、臥室變溫室（8 塊菜圃）、浴室變噴水池和池塘；第一世界不變', {}, async ({ page, shot, check }) => {
  await page.goto(BASE + '?world=2', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play');
  await sleep(1500);
  const a = await page.evaluate(() => {
    G.t = 60;   // 白天（不是清晨）
    const rug = FURN_BY_ID.rug2, gh = ROOMS.find(r => r.id === 'bedroom'), bath = ROOMS.find(r => r.id === 'bathroom'), P = GARDEN_W2.pond;
    const inR = (o, r) => o.x >= r.x && o.y >= r.y && o.x + o.w <= r.x + r.w && o.y + o.h <= r.y + r.h;
    const sock = G.sockets.find(s => s.id === 's_hall1'), ghs = G.sockets.find(s => s.id === 's_bedroom');
    return { gh: gh.name, rug: rug.type, plots: GARDEN_W2.plots.length, inRug: GARDEN_W2.plots.every(pl => inR(pl, rug)), inGh: inR(rug, gh),
      pond: inR(P, bath) && !FURN.some(f => f.solid !== false && f.x < P.x + P.w && f.x + f.w > P.x && f.y < P.y + P.h && f.y + f.h > P.y),
      bed: FURN_BY_ID.bed.type, tub: FURN_BY_ID.bathtub.type, doors: DOORS.length === DOORS_HOUSE.length, sockets: G.sockets.length,
      name: fixtureName(sock), ghName: fixtureName(ghs) };
  });
  check(a.gh === '溫室' && a.rug === 'plots' && a.plots === 8 && a.inRug && a.inGh, `臥室要變成溫室、裡面 8 塊菜圃（第十二次紙條）（${JSON.stringify(a)}）`);
  check(a.pond && a.tub === 'fountain', `浴室要是噴水池、池塘不能壓到家具（${a.pond}、${a.tub}）`);
  check(a.bed === 'bed' && a.doors && a.sockets === 13, `床還能躺、門和燈座的位置照舊（${a.bed}、${a.doors}、${a.sockets}）`);
  check(a.name === '路燈' && a.ghName === '溫室吊燈', `燈座在第二世界叫路燈、溫室裡是吊燈（${a.name}、${a.ghName}）`);
  await page.evaluate(() => Object.assign(G.p, { x: 28, y: 12.3, face: -Math.PI / 2, pitch: 0.15 }));
  await sleep(1200);
  const day = await page.evaluate(() => garden2Info());
  check(day.sky && !day.ceiling && day.greenhouse && day.pond, `第二世界要有天空、沒有天花板、有溫室和池塘（${JSON.stringify(day)}）`);
  check(day.lamps === 12 && day.ghLamp, `12 盞路燈加溫室的吊燈（${day.lamps}、${day.ghLamp}）`);
  check(!day.moon, '白天看不到月亮');
  await shot('1-day-greenhouse');
  await page.evaluate(() => Object.assign(G.p, { x: 37.5, y: 9.6, face: -Math.PI / 2, pitch: -0.35 }));
  await sleep(1000);
  await shot('2-day-pond');
  // 晚上：月亮；萬物甦醒的晚上月亮、天空變紅
  await page.evaluate(() => { G.phase = 'night'; G.t = 20; G.ev.blood = false; Object.assign(G.p, { x: 20, y: 20, face: -2.2, pitch: 0.3 }); });
  await sleep(1500);
  const night = await page.evaluate(() => garden2Info());
  check(night.moon && night.moonCol === '#fff4d0', `晚上要有月亮（${JSON.stringify(night)}）`);
  await shot('3-night');
  await page.evaluate(() => { G.ev.blood = true; });
  await sleep(1500);
  const red = await page.evaluate(() => garden2Info());
  const fr = parseInt(red.fog.slice(1, 3), 16), fg = parseInt(red.fog.slice(3, 5), 16);
  check(red.moon && red.moonCol === '#ff3a2a' && fr > fg * 2, `萬物甦醒的晚上月亮和天空要變紅（月亮 ${red.moonCol}、霧 ${red.fog}）`);
  await shot('4-awaken');
  // 第一世界完全不變：有天花板、沒有天空
  await page.goto(BASE + '?world=1', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play');
  await sleep(1200);
  const w1 = await page.evaluate(() => ({ ...garden2Info(), gh: ROOMS.find(r => r.id === 'bedroom').name, rug: FURN_BY_ID.rug2.type, sock: fixtureName(G.sockets[0]) }));
  check(!w1.sky && w1.ceiling && !w1.greenhouse && !w1.pond && w1.lamps === 0 && w1.gh === '臥室' && w1.rug === 'rug' && w1.sock === '天花板燈座', `第一世界不能變（${JSON.stringify(w1)}）`);
});

await scenario('farm2', '設計師第十一次紙條（第 4 批）：第二世界種水果：花園商人的商店（15 種種子、5 個等級、有貨機率）、買土地、種、去水井接水、澆水、成熟、收成動畫（光圈、skip）、吃（夢幻級的特殊效果）、賣給花園商人、存檔', {}, async ({ page, shot, check }) => {
  await page.goto(BASE + '?world=2', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play');
  await sleep(1200);
  const look = (x, y) => `Object.assign(G.p, { face: Math.atan2(${y} - G.p.y, ${x} - G.p.x), pitch: -0.2, z: 0, pose: null });`;
  // 花園商人：15 種種子、5 個等級各 3 種；沒貨的「買」是灰的
  const shop = await page.evaluate(new Function(`
    G.coins = 1000;
    const F = farm2(); restockFarm2();
    for (const k in F.stock) F.stock[k] = 0;
    Object.assign(F.stock, { apple: 3, banana: 2, crystal: 1, eclipse: 1, hourglass: 1 });
    Object.assign(G.p, { x: GARDEN2_POS.x - 1.2, y: GARDEN2_POS.y + 0.3 }); ${look('GARDEN2_POS.x', 'GARDEN2_POS.y')}
    const t = getTarget(); t.action();
    const rows = document.querySelectorAll('#mBody .f2row').length, off = [...document.querySelectorAll('#mBody .f2row.none button')].every(b => b.disabled);
    const tiers = [1, 2, 3, 4, 5].map(n => FRUITS2.filter(f => f.t === n).length);
    return { label: t.label, rows, off, tiers, seeds: FRUITS2.length, ripeAt: FARM2_TIERS.slice(1).map(T => T.grow) };`));
  check(shop.label.startsWith('花園商人'), `看著花園商人按 E 要打開商店（互動「${shop.label}」）`);
  check(shop.seeds === 15 && shop.tiers.every(n => n === 3) && shop.rows >= 16 && shop.off, `商店要有 15 種種子、5 個等級各 3 種，加上土地；沒貨的「買」是灰的（${shop.rows} 格、等級 ${shop.tiers}、灰的 ${shop.off}）`);
  check(shop.ripeAt.join() === '5,20,60,180,300', `成熟時間是 5 秒、20 秒、1 分鐘、3 分鐘、5 分鐘（${shop.ripeAt}）`);
  await sleep(500);
  await shot('1-shop');
  // 買種子、買土地（第一塊 10 元，價錢照第十二次紙條）
  const bought = await page.evaluate(() => {
    const c0 = G.coins;
    for (const a of ['buy:apple', 'buy:apple', 'buy:crystal', 'buy:eclipse', 'buy:hourglass', 'buy:banana', 'land']) { modalAct(a); refreshModal(); }
    const soldOut = document.querySelector('#mBody button[data-act="buy:eclipse"]').disabled;
    closeModal();
    return { spent: c0 - G.coins, n: farm2().n, apple: G.inv.s2_apple, crystal: G.inv.s2_crystal, soldOut };
  });
  check(bought.n === 1 && bought.apple === 2 && bought.crystal === 1 && bought.soldOut, `要買得到種子和第一塊土地，買完的「買」變灰（土地 ${bought.n} 塊、蘋果種子 ${bought.apple}、賣完 ${bought.soldOut}）`);
  check(bought.spent === 2 * 2 + 85 + 75 + 99 + 10 + 10, `種子和土地的錢要扣對（花了 ${bought.spent}）`);
  // 種：看著第一塊土地，選著種子按 E 種下；永凍水晶梨不用澆水
  const plant = await page.evaluate(new Function(`
    const pl = farmPlots2()[0];
    Object.assign(G.p, { x: pl.x - 0.5, y: pl.y + 0.5 }); ${look('pl.x + 1', 'pl.y + 0.5')}
    G.selId = 's2_apple'; G.handEmpty = false;
    const t = getTarget(); t.action();
    for (const k of ['apple', 'crystal', 'eclipse', 'hourglass', 'banana']) plantSeed2(0, k);
    const cells = farm2().plots[0], t2 = getTarget();
    return { label: t.label, full: cells.filter(Boolean).length, crystal: cells.find(c => c && c.s === 'crystal').w, dry: t2 && t2.label, left: G.inv.s2_apple || 0 };`));
  check(plant.label === '種下蘋果種子' && plant.full === 6 && plant.left === 0, `看著土地按 E 要種下選著的種子，一塊種 6 個（「${plant.label}」、種了 ${plant.full} 個）`);
  check(plant.crystal === 1 && /還沒澆水/.test(plant.dry), `永凍水晶梨種下去就算澆過水；其他的要澆水（「${plant.dry}」）`);
  // 去水井接水、回來澆水
  const water = await page.evaluate(new Function(`
    const w = FURN.find(f => f.type === 'well');
    Object.assign(G.p, { x: w.x + w.w / 2, y: w.y + w.h + 0.6 }); ${look('w.x + w.w / 2', 'w.y + 0.5')}
    const t = getTarget(); t.action();
    const got = farm2().water;
    const pl = farmPlots2()[0];
    Object.assign(G.p, { x: pl.x - 0.5, y: pl.y + 0.5 }); ${look('pl.x + 1', 'pl.y + 0.5')}
    const t2 = getTarget(); t2.action();
    return { well: t.label, got, wl: t2.label, dry: farm2().plots[0].filter(c => c && !c.w).length, left: farm2().water };`));
  check(water.well === '用水桶接水' && water.got === 12, `看著水井按住 E 要接滿一桶水（「${water.well}」、${water.got}）`);
  check(/^澆水/.test(water.wl) && water.dry === 0 && water.left === water.got - 5, `看著土地按住 E 要澆水（「${water.wl}」、還沒澆 ${water.dry} 個、水桶剩 ${water.left}）`);
  // 長大：常見 5 秒、夢幻 5 分鐘
  const grow = await page.evaluate(() => {
    for (let i = 0; i < 6; i++) updateFarm2(1);
    const early = farm2().plots[0].map(c => ripe2(c));
    for (let i = 0; i < 300; i++) updateFarm2(1);
    return { early, all: farm2().plots[0].every(c => ripe2(c)) };
  });
  check(grow.early[0] && grow.early[1] && !grow.early[3] && grow.all, `常見的 5 秒成熟、夢幻的 5 分鐘才熟（6 秒後 ${grow.early}）`);
  await page.evaluate(() => {
    // 多買幾塊、各種水果都種一些，截一張長大的樣子
    G.coins += 1500; buyPlot2(); buyPlot2();
    FRUITS2.forEach((f, i) => { if (i < 12) farm2().plots[1 + Math.floor(i / 6)][i % 6] = { s: f.k, w: 1, g: i % 4 ? 999 : growSecs2(f.k) * 0.4 }; });
    const pl = farmPlots2()[1];
    Object.assign(G.p, { x: pl.x + 0.2, y: pl.y + 3.4, face: -Math.PI / 2 - 0.45, pitch: -0.5 });
    document.getElementById('toasts').innerHTML = '';
  });
  await sleep(900);
  await shot('2-grown');
  // 收成：收成動畫（水果名字、等級顏色的光圈、skip）
  const harv = await page.evaluate(new Function(`
    const pl = farmPlots2()[0];
    Object.assign(G.p, { x: pl.x - 0.5, y: pl.y + 0.5 }); ${look('pl.x + 1', 'pl.y + 0.5')}
    const t = getTarget(); t.action();
    return { label: t.label, anim: !!document.querySelector('#mBody .f2harv .f2ring'), name: document.querySelector('#mBody .f2name').textContent, skip: !!document.querySelector('#mBody button[data-act="skip"]'), apple: G.inv.f2_apple, eclipse: G.inv.f2_eclipse, empty: farm2().plots[0].every(c => !c) };`));
  check(/^收成/.test(harv.label) && harv.anim && harv.skip && harv.name, `看著成熟的土地按住 E 要收成，跳出收成動畫（光圈、「${harv.name}」、skip）`);
  check(harv.apple === 4 && harv.eclipse === 1 && harv.empty, `收成的水果要進背包、土地空出來（蘋果 ${harv.apple}、日蝕石榴 ${harv.eclipse}）`);
  await sleep(700);
  await shot('3-harvest');
  const skip = await page.evaluate(() => { const a = document.querySelector('#mBody .f2name').textContent; modalAct('skip'); refreshModal(); const b = document.querySelector('#mBody .f2name'); const r = { a, b: b && b.textContent }; closeModal(); return r; });
  check(skip.b && skip.b !== skip.a, `按 skip 要換下一個水果（${skip.a} → ${skip.b}）`);
  // 吃：日蝕石榴手電筒 +1 級（超過第二關的 3 級）、時光沙漏果今晚縮短、蘋果加飢餓
  const eat = await page.evaluate(() => {
    G.p.flashLv = 3;
    G.selId = 'f2_eclipse'; useSelected();
    const lv = G.p.flashLv;
    G.selId = 'f2_hourglass'; useSelected();
    const cut = farm2().cut;
    G.p.hunger = 50; G.selId = 'f2_apple'; useSelected();
    // 晚上：沙漏果縮短的秒數套用到今晚
    G.phase = 'night'; G.t = 10; updateFarm2(0.01);
    const t = G.t; G.phase = 'day'; G.t = 5;
    return { lv, cut, t, hunger: G.p.hunger, apple: G.inv.f2_apple };
  });
  check(eat.lv === 4, `吃日蝕石榴手電筒要升到第 4 級（可以超過第二關的上限）（${eat.lv}）`);
  check(eat.cut >= 15 && eat.cut <= 20 && eat.t >= 25, `吃時光沙漏果今晚要縮短 15～20 秒（${eat.cut} 秒，晚上 10 秒 → ${eat.t.toFixed(1)}）`);
  check(eat.hunger === 65 && eat.apple === 3, `吃蘋果飢餓要 +15（${eat.hunger}）`);
  // 賣給花園商人
  const sell = await page.evaluate(() => { const c0 = G.coins; openGardenShop2(); const has = !!document.querySelector('#mBody button[data-act="sellall:f2_apple"]'); modalAct('sellall:f2_apple'); refreshModal(); closeModal(); return { has, got: G.coins - c0, left: G.inv.f2_apple || 0 }; });
  check(sell.has && sell.got >= 3 * 5 && sell.got <= 3 * 8 && sell.left === 0, `收成的水果要賣得掉（3 個蘋果賺了 ${sell.got}）`);
  // 存檔：土地、種下的東西、成熟進度；舊存檔沒有 farm 就是空的
  const save = await page.evaluate(() => {
    farm2().plots[0][0] = { s: 'mango', w: 1, g: 12.5 };
    saveGame();
    const s = JSON.parse(localStorage.getItem('home99_save_v1'));
    loadGame();
    const a = { n: farm2().n, c: farm2().plots[0][0], grape: farm2().plots[2].some(c => c && c.s === 'grape') };
    delete s.farm; localStorage.setItem('home99_save_v1', JSON.stringify(s));
    loadGame();
    return { ...a, old: farm2().n, oldEmpty: farm2().plots.every(p => p.every(c => !c)) };
  });
  check(save.n === 3 && save.c && save.c.s === 'mango' && save.c.g === 12.5 && save.grape, `存檔要記住土地和種下的東西、成熟進度（${save.n} 塊、${JSON.stringify(save.c)}）`);
  check(save.old === 0 && save.oldEmpty, `舊存檔沒有種水果的資料要當成空的（${save.old} 塊）`);
});

await scenario('pets5', '設計師第十一次紙條（第 10、11 批）：第五關的寵物（15 種動物 6 個等級、寫實的模型不超過上限、模型算繪的圖示、跑著靠近會跑掉、對決點擊拔河贏和輸、「點擊」的提示、裝備／賣出／收、滿 3 隻跟換、3 合 1、能力、存檔和舊存檔）、北邊外面的賣場大樓和透明牆；第六關沒有寵物', {}, async ({ page, shot, check }) => {
  await page.goto(BASE + '?world=5&pets=all', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play');
  await sleep(1500);
  // 15 種、6 個等級；&pets=all 身邊 15 隻都出來，每種一個模型、有等級顏色的光圈
  const info = await page.evaluate(() => {
    document.getElementById('toasts').innerHTML = '';
    return { kinds: PETS5.length, tiers: [1, 2, 3, 4, 5, 6].map(t => PETS5.filter(a => a.t === t).length), cols: PET_TIERS.slice(1).map(T => T.col), wild: pets5().wild.length, r: pets5Info(),
      ups: PETS5.every(a => (a.t === 6 ? !a.up : PET5[a.up] && PET5[a.up].t === a.t + 1)), items: PETS5.every(a => ITEMS['pet_' + a.k] && ITEMS['pet_' + a.k].kind === 'pet5') };
  });
  check(info.kinds === 15 && info.tiers.join() === '3,3,3,3,2,1', `要有 15 種動物、6 個等級（${info.kinds} 種、${info.tiers}）`);
  check(info.cols.slice(0, 5).join() === '#A8E6CF,#00E5FF,#E040FB,#FF6E40,#FF1744', `等級顏色要照紙條（${info.cols}）`);
  check(info.ups && info.items, '每一種都要有「3 隻合成變成哪一隻」（高一級）和背包裡的物品');
  check(info.wild === 15 && info.r.n === 15 && new Set(info.r.kinds).size === 15 && info.r.builders.length === 15, `&pets=all 要看得到 15 隻、每種一個模型（${info.wild} 隻、3D ${info.r.n} 個、build 函式 ${info.r.builders.length} 個）`);
  check(info.r.rings.includes('hedgehog:a8e6cf') && info.r.rings.includes('fox:00e5ff') && info.r.rings.includes('chameleon:e040fb') && info.r.rings.includes('rabbit:ff6e40'), `光圈要是等級的顏色（${info.r.rings.slice(0, 6)}）`);
  // 第 11 批：15 隻寫實的模型都建得出來、有自己的動作，網格數、三角形數、貼圖大小不超過上限（草原上同時 17 隻）
  const models = await page.evaluate(() => PETS5.map(a => { try { return { k: a.k, ...Renderer.pet(a.k) }; } catch (e) { return { k: a.k, err: String(e) }; } }));
  for (const m of models) {
    check(!m.err, `${m.k} 的模型要建得出來（${m.err || ''}）`);
    if (m.err) continue;
    check(m.meshes >= 2 && m.meshes <= 16 && m.tris <= 16000 && m.tex <= 512, `${m.k} 的模型不能太重：網格最多 16 個、三角形最多 16000 個、貼圖最大 512（網格 ${m.meshes}、三角形 ${m.tris}、貼圖 ${m.tex}）`);
    check(m.anim, `${m.k} 要有自己的動作（走路、飄、奇幻零件）`);
    check(m.minY > -0.08 && m.minY < 0.3 && m.size.every(v => v > 0.1 && v < 2.6), `${m.k} 的腳要踩在地上、大小要合理（最低點 ${m.minY}、大小 ${m.size}）`);
  }
  // 動物的圖示是模型算繪的小圖（tex/pets5-icons.webp），不是表情符號
  const icons = await page.evaluate(async () => {
    for (let i = 0; i < 40 && !document.documentElement.classList.contains('p5img'); i++) await new Promise(r => setTimeout(r, 100));
    const d = document.createElement('div'); d.innerHTML = petIcon5('pangolin', '2em'); document.body.appendChild(d);
    const im = d.querySelector('.p5im'), b = d.querySelector('.p5im+b'), r = { img: document.documentElement.classList.contains('p5img'), show: getComputedStyle(im).display, bg: getComputedStyle(im).backgroundImage, pos: im.style.backgroundPosition, emoji: getComputedStyle(b).display, item: ITEMS.pet_fox.icon.includes('p5im') };
    d.remove(); return r;
  });
  check(icons.img && icons.show === 'block' && icons.bg.includes('pets5-icons') && icons.pos === '0% 50%' && icons.emoji === 'none' && icons.item, `動物的圖示要用模型算繪的小圖（${JSON.stringify(icons)}）`);
  await shot('1-animals');
  await page.evaluate(() => { Object.assign(G.p, { x: W5.start.x, y: W5.start.y - 1.2, face: -Math.PI / 2, pitch: -0.25 }); });
  await sleep(700);
  await shot('2-animals-near');
  // 測試裡對決是一瞬間打完的，滑鼠鎖定放開的事件晚一步到會變成暫停（真的玩不會）：暫停了就繼續
  const unpause = async () => { await sleep(200); await page.evaluate(() => { if (mode === 'pause') resumeGame(); }); };
  // 遠處的賣場大樓（只是景）和北邊的透明牆
  const mall = await page.evaluate(() => {
    const r = pets5Info(), p = G.p;
    Object.assign(p, { x: 40.5, y: 6, face: -Math.PI / 2, pitch: 0.2 });
    for (let i = 0; i < 200; i++) move(p, 0, -0.1, PLAYER_R);
    const stopY = p.y;
    for (let i = 0; i < 20; i++) updatePets5(0.05);
    return { mall: r.mall, mallY: r.mallY, stopY, wall: G.wall5, tip: [...document.querySelectorAll('.toast')].some(t => /看不見的牆/.test(t.textContent)) };
  });
  check(mall.mall && mall.mallY < 0, `草原北邊的外面要有賣場大樓（${mall.mall}，y=${mall.mallY}）`);
  check(mall.stopY > 1 && mall.stopY < 2 && mall.wall > 0.9 && mall.tip, `往大樓走會被透明牆擋住（停在 y=${mall.stopY.toFixed(2)}、提示 ${mall.tip}）`);
  await sleep(600);
  await shot('3-wall');
  await page.evaluate(() => { Object.assign(G.p, { x: 40.5, y: 30, face: -Math.PI / 2, pitch: 0.28 }); document.getElementById('toasts').innerHTML = ''; });
  await sleep(600);
  await shot('4-mall');
  // 跑著靠近會跑掉、用走的不會（普通的）
  const flee = await page.evaluate(() => {
    const P = pets5(), p = G.p;
    P.wild = []; Object.assign(p, { x: 30, y: 40, face: 0 });
    const a = spawnPet5('hedgehog', 34, 40), b = spawnPet5('frog', 30, 54);
    P.px = p.x; P.py = p.y;
    for (let i = 0; i < 10; i++) { p.x += 0.15; updatePets5(0.05); }   // 每秒 3 公尺：走路
    const walk = a.st;
    for (let i = 0; i < 4; i++) { p.x += 0.25; updatePets5(0.05); }    // 每秒 5 公尺：跑
    const run = a.st, x0 = a.x;
    for (let i = 0; i < 20; i++) updatePets5(0.05);
    return { walk, run, away: a.x - x0, other: b.st, target: !!(getTarget() || {}).id };
  });
  check(flee.walk !== 'flee' && flee.run === 'flee' && flee.away > 2 && flee.other !== 'flee', `走路靠近不會跑、跑著靠近會跑掉（走 ${flee.walk}、跑 ${flee.run}、逃了 ${flee.away.toFixed(1)} 公尺）`);
  // 對決：看著動物按 E → 力量條；沒點的時候出現「點擊」；越高級力氣越大；點到底就贏
  const duel = await page.evaluate(() => {
    const P = pets5(), p = G.p;
    P.wild = []; Object.assign(p, { x: 30, y: 40, face: 0, pitch: 0 }); P.px = p.x; P.py = p.y;
    const a = spawnPet5('hedgehog', 31.6, 40);
    const t = getTarget();
    t.action();
    const el = document.getElementById('duel5');
    const open = !!duel5 && !el.classList.contains('hidden') && mode === 'modal';
    for (let i = 0; i < 30; i++) duelTick5(0.05);   // 1.5 秒沒點
    const tapHint = el.querySelector('.d5tap').classList.contains('show'), v1 = duel5.v;
    return { label: t.label, open, tapHint, v1, pulls: PET_TIERS.slice(1).map(T => T.cps), me: el.querySelector('.d5me').textContent, bar: el.querySelector('.d5fill').style.width };
  });
  check(/^對決：苔蘚刺蝟/.test(duel.label) && duel.open, `看著動物要能「對決」，打開對決畫面（「${duel.label}」、${duel.open}）`);
  check(duel.tapHint && duel.v1 < 0.5 && duel.me === 'me', `沒點的時候要出現「點擊」的圖示，力量條被動物拉過去（${duel.tapHint}、${duel.v1.toFixed(2)}）`);
  check(duel.pulls.every((c, i) => i === 0 || c > duel.pulls[i - 1]), `越高級的動物力氣越大（每秒要點 ${duel.pulls} 下）`);
  await sleep(300);
  await shot('5-duel');
  // 真的點：螢幕點幾下、空白鍵幾下，再用程式點到贏
  await page.mouse.click(640, 500); await page.mouse.click(700, 520);
  await page.keyboard.press('Space');
  const won = await page.evaluate(() => {
    const taps = duel5.taps, hint = document.querySelector('#duel5 .d5tap').classList.contains('show');
    for (let i = 0; i < 40 && duel5 && !duel5.done; i++) { duelTap5(); duelTick5(0.03); }
    const done = duel5 && duel5.done;
    finishDuel5();
    const btns = [...document.querySelectorAll('#mBody .p5btns button')].map(b => b.textContent.replace(/\s*🪙.*/, ''));
    return { taps, hint, done, btns, modal: mode === 'modal' && !document.getElementById('modal').classList.contains('hidden'), wild: pets5().wild.length };
  });
  check(won.taps === 3 && !won.hint, `點螢幕和按空白鍵都算一下，一點「點擊」的圖示就收起來（${won.taps} 下）`);
  check(won.done === 'win' && won.modal && won.btns.join() === '裝備,賣出,收' && won.wild === 0, `贏了要跳出「裝備／賣出／收」（${won.done}、${won.btns}）`);
  await sleep(300);
  await shot('6-win');
  // 裝備 → 跟著你；再贏兩隻：一隻收進背包、一隻賣掉
  const keep = await page.evaluate(() => {
    const win = k => { const a = spawnPet5(k, G.p.x + 1.5, G.p.y); startDuel5(a); for (let i = 0; i < 60 && !duel5.done; i++) { duelTap5(); duelTap5(); duelTick5(0.02); } finishDuel5(); };
    modalAct('equip');
    const eq1 = pets5().eq.slice();
    win('frog'); modalAct('keep');
    const bag = G.inv.pet_frog;
    const c0 = G.coins; win('bird'); modalAct('sell');
    const sold = G.coins - c0;
    for (let i = 0; i < 20; i++) updatePets5(0.05);
    return { eq1, bag, sold, price: PET_TIERS[1].sell, fol: pets5().fol.length, view: petsView5().filter(v => v.mine).length, play: mode };
  });
  await unpause();
  check(keep.eq1.join() === 'hedgehog' && keep.fol === 1 && keep.view === 1, `「裝備」的寵物要跟在你旁邊（${keep.eq1}、跟著 ${keep.fol} 隻）`);
  check(keep.bag === 1 && keep.sold === keep.price && keep.play === 'play', `「收」放進背包、「賣出」拿到硬幣（背包 ${keep.bag} 隻、賣了 ${keep.sold}）`);
  // 輸：不點，力量條被拉到底，動物跑掉
  const lose = await page.evaluate(() => {
    const a = spawnPet5('whale', G.p.x + 1.5, G.p.y);
    startDuel5(a);
    for (let i = 0; i < 200 && !duel5.done; i++) duelTick5(0.05);
    const done = duel5.done; finishDuel5();
    // 時間到也算輸：一直點但點太慢
    const b = spawnPet5('turtle', G.p.x + 1.5, G.p.y); startDuel5(b);
    let n = 0; for (let i = 0; i < 400 && !duel5.done; i++) { if (i % 4 === 0) { duelTap5(); n++; } duelTick5(0.05); }
    const d2 = duel5.done, left = duel5.left; finishDuel5();
    return { done, d2, left, wild: pets5().wild.length, eq: pets5().eq.length, mode };
  });
  await unpause();
  check(lose.done === 'lose' && lose.d2 === 'lose' && lose.wild === 0 && lose.eq === 1 && lose.mode === 'play', `不點或點太慢就輸，動物跑掉（${lose.done}、${lose.d2}、剩 ${lose.left.toFixed(1)} 秒）`);
  await unpause();
  // 滿 3 隻：跳出「跟換／賣出」，跟換要選一隻換掉（換下來的收進背包）
  const swap = await page.evaluate(() => {
    const P = pets5();
    equipPet5('fox'); equipPet5('bat');
    const a = spawnPet5('rabbit', G.p.x + 1.5, G.p.y); startDuel5(a);
    for (let i = 0; i < 200 && !duel5.done; i++) { duelTap5(); duelTap5(); duelTap5(); duelTick5(0.02); }
    finishDuel5();
    const btns = [...document.querySelectorAll('#mBody .p5btns button')].map(b => b.textContent.replace(/\s*🪙.*/, ''));
    modalAct('swapsel'); refreshModal();
    const rows = document.querySelectorAll('#mBody .p5row').length;
    return { btns, rows };
  });
  check(swap.btns[0] === '跟換' && swap.btns[1] === '賣出' && swap.rows === 3, `已經裝備 3 隻時要跳出「跟換／賣出」，跟換要從 3 隻裡選（${swap.btns}、${swap.rows} 隻）`);
  await sleep(300);
  await shot('7-swap');
  const swapped = await page.evaluate(() => { modalAct('swap:1'); return { eq: pets5().eq.slice(), fox: G.inv.pet_fox || 0, mode }; });
  await unpause();
  check(swapped.eq.join() === 'hedgehog,rabbit,bat' && swapped.fox === 1 && swapped.mode === 'play', `跟換：選的那一隻換成新的，換下來的收進背包（${swapped.eq}、背包裡的燈籠尾狐 ${swapped.fox}）`);
  await unpause();
  // 3 隻一樣的合成 1 隻更高一級的（裝備的和背包裡的一起算）
  const merge = await page.evaluate(() => {
    addItem('pet_hedgehog', 2);
    const n = petCount5('hedgehog');
    openPets5();
    const has = !!document.querySelector('#mBody button[data-act="merge:hedgehog"]');
    return { n, has };
  });
  await sleep(300);
  await shot('8-pets-menu');
  const merged = await page.evaluate(() => { modalAct('merge:hedgehog'); refreshModal(); closeModal(); return { eq: pets5().eq.slice(), left: petCount5('hedgehog'), up: PET5.hedgehog.up, got: petCount5(PET5.hedgehog.up), none: mergePet5('whale') }; });
  await unpause();
  check(merge.n === 3 && merge.has && merged.left === 0 && merged.got === 1 && merged.none === null, `3 隻苔蘚刺蝟要能合成 1 隻${merged.up}（合成前 ${merge.n} 隻、合成後 ${merged.left} 隻、拿到 ${merged.got} 隻）`);
  // 能力（裝備著才有效）
  const pow = await page.evaluate(() => {
    const P = pets5(), p = G.p, out = {};
    const only = (...ks) => { P.eq = ks; P.fol = []; };
    // 08 浮空水母豚：空中多跳一次（沒裝備不行）
    only(); p.z = 0; p.vz = 0; tryJump(); const v0 = p.vz; p.z = 0.5; p.vz = -1; tryJump(); out.noAir = p.vz === -1; p.z = 0; p.vz = 0;
    only('jellyfin'); tryJump(); p.z = 0.5; p.vz = -1; tryJump(); out.air = p.vz > 3; p.vz = -1; tryJump(); out.airOnce = p.vz === -1; p.z = 0; p.vz = 0; updatePets5(0.05);
    // 09 雲朵羊駝：背包多帶
    only(); out.bag0 = bagSlots(); only('alpaca'); out.bag1 = bagSlots();
    // 10 鐘錶發條兔：自動點；12 霓虹幻影貓：暴擊；13 琉璃沙漏龜：傳說以上多 6 秒；02 泡泡青蛙：一開始多一點
    const start = k => { P.wild = []; startDuel5(spawnPet5(k, p.x + 1.5, p.y)); const d = { auto: duel5.auto, crit: duel5.crit, max: duel5.max, v: duel5.v }; closeDuel5(); mode = 'play'; P.wild = []; return d; };
    only(); out.base = start('rabbit');
    only('rabbit', 'cat', 'turtle'); out.help = start('rabbit'); out.easy = start('hedgehog');
    only('frog'); out.frog = start('hedgehog');
    only('whale'); out.whale = start('hedgehog'); out.whalePrice = petPrice5('fox'); out.whaleAir = petAirJumps5();
    // 自動連點真的會幫忙推
    only('rabbit'); P.wild = []; startDuel5(spawnPet5('hedgehog', p.x + 1.5, p.y)); duelTap5(); for (let i = 0; i < 400 && !duel5.done; i++) duelTick5(0.05); out.autoWin = duel5.done; finishDuel5(); modalAct('sell');
    // 14 遺忘之鹿：傳說以上出現的機率高很多
    const rate = () => { let n = 0; for (let i = 0; i < 4000; i++) if (PET5[rollPet5()].t >= 4) n++; return n / 4000; };
    only(); out.r0 = rate(); only('deer'); out.r1 = rate();
    // 11 摺紙千鶴鹿：傳送回商人
    only('crane'); P.tpT = 0; Object.assign(p, { x: 10, y: 10 }); out.tp = petTeleport5(); out.tpD = Math.hypot(p.x - MERCHANT_POS.x, p.y - MERCHANT_POS.y); out.tpAgain = petTeleport5();
    // 04 燈籠尾狐：尾巴的光；05 回音蝙蝠在小地圖；07 鏡面變色龍：史詩以上比較不會被嚇跑
    only('fox'); updatePets5(0.05); const L = []; petLights5(L); out.light = L.length;
    const scare = () => { let n = 0; for (let i = 0; i < 300; i++) { P.wild = []; const a = spawnPet5('turtle', p.x + 4, p.y); P.px = p.x - 0.3; P.py = p.y; wildAI5(a, 0.05, 6); if (a.st === 'flee') n++; } P.wild = []; return n / 300; };
    only(); out.s0 = scare(); only('chameleon'); out.s1 = scare();
    // 01 苔蘚刺蝟：慢慢回血
    only('hedgehog'); p.hp = 50; for (let i = 0; i < 260; i++) updatePets5(0.05); out.hp = p.hp;
    only('hedgehog', 'rabbit', 'bat'); P.fol = []; P.wild = [];
    return out;
  });
  await unpause();
  check(pow.noAir && pow.air && pow.airOnce, `浮空水母豚：裝備著才能在空中多跳一次，而且只有一次（沒裝備 ${pow.noAir}、多跳 ${pow.air}、第三次 ${pow.airOnce}）`);
  check(pow.bag0 === 16 && pow.bag1 === 20, `雲朵羊駝：背包多 4 格（${pow.bag0} → ${pow.bag1}）`);
  check(pow.base.auto === 0 && pow.help.auto === 4 && pow.help.crit === 0.25 && pow.help.max === pow.base.max + 6 && pow.easy.max === pow.base.max, `發條兔自動點、幻影貓暴擊、沙漏龜對決傳說以上多 6 秒（自動 ${pow.help.auto}、暴擊 ${pow.help.crit}、${pow.base.max} → ${pow.help.max} 秒、普通的 ${pow.easy.max} 秒）`);
  check(pow.frog.v > 0.5 && pow.whale.auto === 4 && pow.whalePrice === 15 && pow.whaleAir === 1 && pow.autoWin === 'win', `泡泡青蛙一開始多一點、星塵織夢鯨自動點＋賣價加成＋空中多跳，自動連點真的推得贏普通的動物（${pow.frog.v}、${pow.whalePrice}、${pow.autoWin}）`);
  check(pow.r1 > pow.r0 * 3 && pow.r0 < 0.1, `遺忘之鹿：傳說以上的機率高很多（${(pow.r0 * 100).toFixed(1)}% → ${(pow.r1 * 100).toFixed(1)}%）`);
  check(pow.tp && pow.tpD < 2.5 && !pow.tpAgain, `摺紙千鶴鹿：一鍵傳送回商人旁邊，有冷卻（離商人 ${pow.tpD.toFixed(1)} 公尺）`);
  check(pow.light === 1 && pow.s0 > 0.95 && pow.s1 < 0.7 && pow.hp >= 51, `燈籠尾狐會發光、鏡面變色龍讓史詩以上的比較不會被嚇跑（${pow.s0} → ${pow.s1.toFixed(2)}）、苔蘚刺蝟慢慢回血（${pow.hp}）`);
  await page.evaluate(() => { Object.assign(G.p, { x: 40.5, y: 44, face: -Math.PI / 2 + 2.6, pitch: -0.35 }); for (let i = 0; i < 40; i++) updatePets5(0.05); document.getElementById('toasts').innerHTML = ''; });
  await sleep(900);
  const hud = await page.evaluate(() => { const h = document.getElementById('pets5hud'); return { show: !!h && !h.classList.contains('hidden'), txt: h ? h.textContent : '', mine: pets5Info().kinds.length - pets5().wild.length }; });
  check(hud.show && /3\/3/.test(hud.txt) && hud.mine === 3, `有寵物時畫面左邊要有 🐾（${hud.txt}），3 隻寵物都看得到（${hud.mine}）`);
  await shot('9-following');
  // 鍵盤 U 打開寵物選單、背包裡的寵物按 Q 也是
  await page.keyboard.press('KeyU');
  const menu = await page.evaluate(() => { const open = mode === 'modal' && /寵物/.test(document.getElementById('mTitle').textContent); closeModal(); G.selId = 'pet_frog'; G.handEmpty = false; useSelected(); const q = mode === 'modal'; closeModal(); return { open, q }; });
  check(menu.open && menu.q, `按 U、或選著背包裡的寵物按 Q 要打開寵物選單（${menu.open}、${menu.q}）`);
  // 存檔：裝備的寵物在 w5.pets、背包裡的在 inv；舊存檔沒有 pets 就是空的；天黑動物躲起來
  const save = await page.evaluate(() => {
    spawnPet5('frog', 20, 20);
    saveGame();
    const s = JSON.parse(localStorage.getItem('home99_save_v1'));
    const saved = s.w4 && s.w4.w5 && s.w4.w5.pets;
    pets5().eq = [];
    loadGame();
    const a = { eq: pets5().eq.slice(), frog: G.inv.pet_frog || 0 };
    delete s.w4.w5.pets; localStorage.setItem('home99_save_v1', JSON.stringify(s));
    loadGame();
    const old = { eq: pets5().eq.length, frog: G.inv.pet_frog || 0, world: curWorld };
    updatePets5(0.05);
    const day = pets5().wild.length;
    G.phase = 'night'; updatePets5(0.05);
    const night = pets5().wild.length; G.phase = 'day';
    return { saved, a, old, day, night, max: PET_WILD_MAX };
  });
  check(save.saved && save.a.eq.join() === 'hedgehog,rabbit,bat' && save.a.frog === 1, `存檔要記住裝備的寵物和背包裡的寵物（${JSON.stringify(save.saved)}、${save.a.eq}）`);
  check(save.old.eq === 0 && save.old.frog === 1 && save.old.world === 5, `舊存檔沒有寵物的資料要讀得進來、當成沒有裝備（${save.old.eq} 隻）`);
  check(save.day === save.max && save.night === 0, `白天草原上有動物（${save.day} 隻），天黑就躲起來（${save.night} 隻）`);
  // 第六關沒有寵物、沒有賣場大樓
  await page.goto(BASE + '?world=6&pets', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play');
  await sleep(800);
  const w6 = await page.evaluate(() => { for (let i = 0; i < 5; i++) update5(0.05); const c = []; addTargets5(c); return { pets: !!G.pets, view: petsView5().length, r: pets5Info(), save: save5().pets, bag: bagSlots() }; });
  check(!w6.pets && w6.view === 0 && w6.r.n === 0 && !w6.r.mall && w6.save === undefined && w6.bag === 16, `第六關不能有寵物和賣場大樓（${JSON.stringify({ pets: w6.pets, n: w6.r.n, mall: w6.r.mall })}）`);
  // ?model=pet_deer：單獨看一隻寵物的模型（跟怪物的「看模型」一樣）
  await page.goto(BASE + '?model=pet_deer', { waitUntil: 'load' });
  await page.waitForFunction(() => window.Renderer && document.querySelector('.model-stage'));
  await sleep(1200);
  const mv = await page.evaluate(() => ({ title: document.querySelector('#book h2').textContent, drawn: Renderer.book.stats.rendered, built: Renderer.book.stats.built }));
  check(mv.title.includes('遺忘之鹿') && mv.drawn > 0 && mv.built === 1, `?model=pet_deer 要看得到遺忘之鹿的模型（${JSON.stringify(mv)}）`);
  await shot('9-model-deer');
});

await scenario('big2', '第二大世界「生存12夜2」（設計師第八次紙條）：五個世界都解鎖才有「完」、進去的動畫、選單（存檔、開始、圖鑑六種、排行榜、朋友、玩法說明、存檔轉移、回）、存檔清單（照片、第幾關、第幾天、幾秒，繼續、刪除）', {}, async ({ page, shot, check }) => {
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof refreshTitle === 'function' && window.Renderer);
  await page.evaluate(() => { for (const k of ['home99_save_v1', 'home99_saves_v1', 'home99_progress_v1', 'home99_opts_v1']) localStorage.removeItem(k); });
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => typeof refreshTitle === 'function' && window.Renderer);
  const vis = ids => page.evaluate(l => l.map(id => (getComputedStyle(document.getElementById(id)).display !== 'none' ? 1 : 0)).join(''), ids);
  const a = await page.evaluate(() => {
    const h0 = document.getElementById('btnBig2').classList.contains('hidden');
    localStorage.setItem('home99_progress_v1', JSON.stringify({ w2: 1, w3: 1, w4: 1 }));
    refreshTitle(); const h1 = document.getElementById('btnBig2').classList.contains('hidden');
    localStorage.setItem('home99_progress_v1', JSON.stringify({ w2: 1, w3: 1, w4: 1, w5: 1 }));
    refreshTitle(); const h2 = document.getElementById('btnBig2').classList.contains('hidden');
    return { h0, h1, h2 };
  });
  check(a.h0 && a.h1 && !a.h2, `第一到第五世界都解鎖了才有「完」（${JSON.stringify(a)}）`);
  // 玩兩局（第一世界到第 4 天、第三世界第 1 天），每一局一筆紀錄、有照片
  const recs = await page.evaluate(async () => {
    newGame('easy', 1); startPlay(); mode = 'play'; await new Promise(r => setTimeout(r, 700));
    G.stats.secs = 44; G.day = 4; saveGame();
    newGame('normal', 3); startPlay(); mode = 'play'; await new Promise(r => setTimeout(r, 700));
    G.stats.secs = 130; saveGame(); G.stats.secs = 150; saveGame();
    const l = readSaves();
    toTitle();
    return l.map(r => [r.world, r.day, r.secs, (r.shot || '').length > 800 ? 1 : 0]);
  });
  check(JSON.stringify(recs) === '[[3,1,150,1],[1,4,44,1]]', `每一局一筆紀錄（同一局更新同一筆）、有場景的照片（${JSON.stringify(recs)}）`);
  // 點「完」：動畫、換成生存12夜2 的選單
  await page.click('#btnBig2');
  const b = await page.evaluate(() => ({ anim: !document.getElementById('big2Anim').classList.contains('hidden'), big2: document.getElementById('title').classList.contains('big2'), opt: OPTS.big }));
  check(b.anim && b.big2 && b.opt === 2, `點「完」要播動畫、進第二大世界的選單（${JSON.stringify(b)}）`);
  await sleep(1900);
  await shot('1-anim');
  await page.click('#big2Anim');
  check(await page.evaluate(() => document.getElementById('big2Anim').classList.contains('hidden')), '點一下畫面要跳過動畫');
  const v2 = await vis(['btnSaves', 'btnStart2', 'btnDex', 'btnRank', 'btnFriends', 'btnHelp', 'btnTransfer', 'btnBig1', 'btnContinue', 'btnNew', 'btnBig2']);
  check(v2 === '11111111000', `生存12夜2 的選單：存檔、開始、圖鑑、排行榜、朋友、玩法說明、存檔轉移、回（${v2}）`);
  await sleep(400);
  await shot('2-menu');
  // 圖鑑四種
  await page.click('#btnDex');
  const dex = await page.evaluate(() => [...document.querySelectorAll('#dex2 [data-dex]')].map(x => x.dataset.dex).join());
  await page.click('#dex2 [data-dex="flash"]');
  const fl = await page.evaluate(() => ({ book: !document.getElementById('bulbBook').classList.contains('hidden'), tab: (document.querySelector('#bulbTabs button.on') || {}).dataset?.t }));
  await page.click('#btnBulbsBack');
  const backDex = await page.evaluate(() => !document.getElementById('dex2').classList.contains('hidden'));
  await page.click('#dex2 [data-dex="book"]');
  const bk = await page.evaluate(() => !document.getElementById('book').classList.contains('hidden'));
  await page.click('#btnBookBack'); await page.click('#btnDexBack');
  check(dex === 'book,bulb,flash,plank,fruit,pet' && fl.book && fl.tab === 'flash' && backDex && bk, `圖鑑有六種（怪物、燈泡、手電筒、牆壁、水果、寵物），看完按返回回到圖鑑（${JSON.stringify({ dex, fl, backDex, bk })}）`);
  // 開始：新遊戲，第六關「褪色遊園」（設計師第九次紙條）：先選難度，「返回」回到第二大世界的選單
  await page.click('#btnStart2');
  check(await page.evaluate(() => !document.getElementById('diffPick').classList.contains('hidden') && pickWorld === 6), '「開始」要選難度、開第六關');
  await page.click('#btnDiffBack');
  check(await page.evaluate(() => !document.getElementById('title').classList.contains('hidden') && document.getElementById('worldPick').classList.contains('hidden')), '第六關選難度按「返回」要回到第二大世界的選單');
  // 存檔清單：兩筆，選第一世界那一筆繼續
  await page.click('#btnSaves');
  const rows = await page.evaluate(() => [...document.querySelectorAll('#savesList .save-row')].map(r => r.querySelector('.save-tx').innerText.replace(/\s+/g, ' ')));
  check(rows.length === 2 && rows[0].includes('第 3 關') && rows[1].includes('第 1 關') && rows[1].includes('第 4 天') && rows[1].includes('44 秒'), `存檔清單要寫第幾關、第幾天、幾秒（${JSON.stringify(rows)}）`);
  await sleep(300);
  await shot('3-saves');
  await page.click('#savesList .save-row:nth-child(2) [data-act="go"]');
  await page.waitForFunction(() => mode !== 'title', null, { timeout: 20000 });
  const cont = await page.evaluate(() => ({ world: curWorld, day: G.day, saves: document.getElementById('saves').classList.contains('hidden') }));
  check(cont.world === 1 && cont.day === 4 && cont.saves, `按「繼續」要接著玩那一局（${JSON.stringify(cont)}）`);
  // 回主選單還是生存12夜2；刪一筆（要按兩次）；按「回」回第一大世界
  await page.evaluate(() => toTitle());
  await page.click('#btnSaves');
  await page.click('#savesList .save-row:nth-child(2) [data-act="del"]');
  const n1 = await page.evaluate(() => readSaves().length);
  await page.click('#savesList .save-row:nth-child(2) [data-act="del"]');
  const n2 = await page.evaluate(() => readSaves().length);
  await page.click('#btnSavesBack');
  const still = await page.evaluate(() => document.getElementById('title').classList.contains('big2'));
  await page.click('#btnBig1');
  const v1 = await vis(['btnContinue', 'btnNew', 'btnDex', 'btnRank', 'btnBig2', 'btnSaves', 'btnStart2', 'btnBig1']);
  check(n1 === 2 && n2 === 1 && still && v1 === '11111000', `刪除要按兩次；按「回」回第一大世界的選單（${JSON.stringify({ n1, n2, still, v1 })}）`);
});

await scenario('lv', '設計師第十一次紙條第 9 批：人的 LV（經驗值、升級、存在進度裡、舊進度從 1 級開始）、狀態列的經驗條、自己玩也有排行榜（這一局、最好的紀錄、上一次跟朋友的排行）、第一大世界的圖鑑跟第二大世界一樣（六種）、測試版不寫進度', {}, async ({ page, shot, check }) => {
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForSelector('#btnDex');
  // 舊玩家：進度裡沒有 lv、排行榜是舊格式（只有跟朋友玩的 rows）
  await page.evaluate(() => {
    localStorage.setItem('home99_progress_v1', JSON.stringify({ w2: true, seen: { stick: 1 }, seenInit: true, gotInit: true }));
    localStorage.setItem('home99_rank_v1', JSON.stringify({ rows: [['a', { name: '小明', a: 50, c: 3, n: 1, dn: 0, me: false }], ['b', { name: '阿華', a: 20, c: 9, n: 0, dn: 2, me: true }]] }));
    localStorage.removeItem('home99_save_v1'); localStorage.removeItem('home99_saves_v1');
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('#btnDex');
  const old = await page.evaluate(() => ({ lv: playerLv().lv, xp: playerLv().xp, need: [1, 2, 3, 10].map(xpNeed).join(), info: document.getElementById('lvInfo').textContent, w2: w2Unlocked(), seen: seenSet().has('stick') }));
  check(old.lv === 1 && old.xp === 0 && old.need === '150,250,350,1050' && old.info.includes('Lv 1') && old.w2 && old.seen, `舊進度沒有 LV：從 1 級 0 經驗開始，原本的進度不能不見；升級要 150、250、350……（${JSON.stringify(old)}）`);
  // 第一大世界的主選單：一個「圖鑑」，裡面四種，跟第二大世界一樣
  const btn = await page.evaluate(() => ({ dex: getComputedStyle(document.getElementById('btnDex')).display !== 'none', big2: document.getElementById('title').classList.contains('big2'), oldBook: !!document.getElementById('btnBook'), oldBulbs: !!document.getElementById('btnBulbs') }));
  await page.click('#btnDex');
  const dex = await page.evaluate(() => ({ open: !document.getElementById('dex2').classList.contains('hidden') && document.getElementById('title').classList.contains('hidden'), kinds: [...document.querySelectorAll('#dex2 [data-dex]')].map(x => x.dataset.dex).join() }));
  await shot('1-dex');
  await page.click('#dex2 [data-dex="plank"]');
  const pl = await page.evaluate(() => ({ book: !document.getElementById('bulbBook').classList.contains('hidden'), tab: (document.querySelector('#bulbTabs button.on') || {}).dataset?.t }));
  await page.click('#btnBulbsBack');
  await page.click('#dex2 [data-dex="book"]');
  const bk = await page.evaluate(() => !document.getElementById('book').classList.contains('hidden'));
  await page.click('#btnBookBack');
  const backDex = await page.evaluate(() => !document.getElementById('dex2').classList.contains('hidden'));
  await page.click('#btnDexBack');
  const backTitle = await page.evaluate(() => !document.getElementById('title').classList.contains('hidden'));
  check(btn.dex && !btn.big2 && !btn.oldBook && !btn.oldBulbs && dex.open && dex.kinds === 'book,bulb,flash,plank,fruit,pet' && pl.book && pl.tab === 'plank' && bk && backDex && backTitle, `第一大世界主選單的「圖鑑」要跟第二大世界一樣（六種：怪物、燈泡、手電筒、牆壁、水果、寵物），返回一層一層回來（${JSON.stringify({ btn, dex, pl, bk, backDex, backTitle })}）`);
  // 排行榜：沒跟朋友玩也打得開；舊格式的紀錄照樣看得到上一次跟朋友的排行
  await page.click('#btnRank');
  const r0 = await page.evaluate(() => ({ text: document.getElementById('rankList').textContent, rows: document.querySelectorAll('#rankList .rank-row:not(.solo)').length, solo: document.querySelectorAll('#rankList .rank-row.solo').length }));
  await page.click('#btnRankBack');
  check(r0.text.includes('自己玩的紀錄') && r0.text.includes('還沒有紀錄') && r0.text.includes('Lv 1') && r0.text.includes('上一次跟朋友一起玩') && r0.rows === 2 && r0.text.includes('小明'), `主選單的排行榜：自己玩的紀錄（還沒有）加上一次跟朋友的排行（${JSON.stringify(r0)}）`);
  // 進遊戲：經驗值和升級
  await page.goto(BASE + '?world=1', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play');
  await sleep(800);
  const hud0 = await page.evaluate(() => { const b = document.getElementById('lvBar').getBoundingClientRect(); return { text: document.getElementById('lvText').textContent, w: b.width, h: b.height, inBars: !!document.querySelector('#bars #lvBar') }; });
  check(hud0.text === 'Lv 1' && hud0.w > 30 && hud0.h > 4 && hud0.h < 30 && hud0.inBars, `狀態列要看得到自己的 LV 和經驗條（${JSON.stringify(hud0)}）`);
  const xp = await page.evaluate(() => {
    const out = [], snap = () => out.push(playerLv().lv + ':' + playerLv().xp);
    markSeen('ghost'); snap();          // 新的怪 +100～150（照等級；第十二次紙條）
    markSeen('ghost'); markSeen('stick'); snap();   // 見過的不再加
    markFlash(2); snap();               // 新手電筒 +108：升 2 級
    markPlank(1); snap();               // 新木板 +100
    markBulb(3); snap();                // 新燈泡 +107：升 3 級
    markFlash(2); markPlank(1); markBulb(3); snap();
    const p = JSON.parse(localStorage.getItem('home99_progress_v1'));
    return { out: out.join(' '), saved: p.lv + ':' + p.xp, w2: p.w2, seen: !!(p.seen.stick && p.seen.ghost), toasts: [...document.querySelectorAll('#toasts .toast')].map(e => e.textContent).join('|'), hud: document.getElementById('lvText').textContent, fill: parseFloat(document.getElementById('xpFill').style.width) };
  });
  check(xp.out === '1:100 1:100 2:58 2:158 3:15 3:15' && xp.saved === '3:15' && xp.w2 && xp.seen && xp.hud === 'Lv 3' && Math.abs(xp.fill - 4.3) < 1 && xp.toasts.includes('經驗 +') && xp.toasts.includes('升級'), `經驗值：新的怪、手電筒、木板、燈泡都 +100～150（越稀有越多），見過的不再加，存進進度、狀態列和提示都要更新（${JSON.stringify(xp)}）`);
  await shot('2-hud');
  // 活過一天 +150（也算一個沒倒下的夜晚）、賺到的硬幣、倒下 +10
  await page.evaluate(() => { addCoins(7); startNight(); });
  await sleep(1200);
  await page.evaluate(() => startDay(G.day + 1));
  await page.waitForFunction(() => NetRank.solo.n >= 1, null, { timeout: 15000 }).catch(() => {});
  const day = await page.evaluate(() => ({ lv: playerLv().lv, xp: playerLv().xp, day: G.day, solo: { ...NetRank.solo } }));
  check(day.lv === 3 && day.xp === 165 && day.day === 2 && day.solo.n === 1 && day.solo.c === 7 && day.solo.a > 0.5 && day.solo.dn === 0, `活過 1 天 +150；自己玩也要算活著的時間、硬幣、沒倒下的夜晚（${JSON.stringify(day)}）`);
  await page.evaluate(() => gameOver(''));
  await page.waitForFunction(() => NetRank.solo.dn >= 1, null, { timeout: 15000 }).catch(() => {});
  const dn = await page.evaluate(() => { const o = { mode, xp: playerLv().xp, dn: NetRank.solo.dn }; soloDownTick(10); return { ...o, after: mode }; });
  check(dn.mode === 'down' && dn.xp === 175 && dn.dn === 1 && dn.after === 'play', `倒下 +10 經驗，排行榜的倒下次數 +1（${JSON.stringify(dn)}）`);
  // 破一個世界：直接 +2 等（經驗留著，第十二次紙條）
  const up = await page.evaluate(() => { dexClear(1); return { lv: playerLv().lv, xp: playerLv().xp, saved: JSON.parse(localStorage.getItem('home99_progress_v1')).lv }; });
  check(up.lv === 5 && up.xp === 175 && up.saved === 5, `破關直接升 2 級（${JSON.stringify(up)}）`);
  // 暫停畫面的排行榜：自己玩也看得到這一局和最好的紀錄
  await page.evaluate(() => { pauseGame(); });
  await page.click('#btnPauseRank');
  await page.click('#rankTabs button[data-t="c"]');
  const r1 = await page.evaluate(() => ({ text: document.getElementById('rankList').textContent, solo: document.querySelectorAll('#rankList .rank-row.solo').length, note: document.getElementById('rankNote').textContent }));
  await page.click('#rankTabs button[data-t="sum"]');
  await sleep(300);
  await shot('3-rank-solo');
  await page.click('#btnRankBack');
  const backPause = await page.evaluate(() => { const ok = !document.getElementById('pause').classList.contains('hidden'); NetRank.save(); resumeGame(); return ok; });
  check(r1.solo === 2 && r1.text.includes('這一局') && r1.text.includes('最好的紀錄') && r1.text.includes('🪙 7') && r1.text.includes('Lv 5') && r1.text.includes('小明') && backPause, `暫停畫面的排行榜：這一局、最好的紀錄、LV、上一次跟朋友的排行（${JSON.stringify(r1)}）`);
  // 重新打開：LV 和最好的紀錄都還在
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForSelector('#btnDex');
  const re = await page.evaluate(() => ({ lv: playerLv().lv, xp: playerLv().xp, info: document.getElementById('lvInfo').textContent, best: NetRank.best.c, n: NetRank.best.n, rows: NetRank.rows.size }));
  check(re.lv === 5 && re.xp === 175 && re.info.includes('Lv 5') && re.best === 7 && re.n === 1 && re.rows === 2, `重新打開，LV、經驗和自己玩最好的紀錄都要還在（${JSON.stringify(re)}）`);
  // 測試版：LV 只記在記憶體，不寫正式版的進度和自己玩的紀錄
  await page.goto(BASE + 'test.html?world=1', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play');
  await sleep(500);
  const tm = await page.evaluate(() => {
    const lv0 = playerLv().lv;
    addXp(200, '測試'); addCoins(50); NetRank.save();
    const p = JSON.parse(localStorage.getItem('home99_progress_v1')), r = JSON.parse(localStorage.getItem('home99_rank_v1'));
    return { lv0, lv: playerLv().lv, hud: document.getElementById('lvText').textContent, saved: p.lv + ':' + p.xp, best: r.best && r.best.c, rows: r.rows.length };
  });
  check(tm.lv0 === 1 && tm.lv === 2 && tm.hud === 'Lv 2' && tm.saved === '5:175' && tm.best === 7 && tm.rows === 2, `測試版的 LV 不寫進正式版的進度，也不改自己玩的紀錄（${JSON.stringify(tm)}）`);
});

await scenario('holiday', '設計師第十一次紙條第 12 批：節日限定（照日期決定節日、&holiday= 強制；8 個節日各開一次：地圖的擺設、收集物、NPC、活動、限定獎勵存進進度、舊進度讀得到；朋友看得到的外觀）', { limit: 480000 }, async ({ page, shot, check }) => {
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForSelector('#btnDex');
  // 舊玩家的進度沒有 hol：要從空的開始，原本的進度不能不見
  await page.evaluate(() => { localStorage.setItem('home99_progress_v1', JSON.stringify({ w2: true, w3: true, w4: true, w5: true, lv: 3, xp: 20, seenInit: true, gotInit: true })); localStorage.removeItem('home99_save_v1'); });
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('#btnHoliday');
  const d0 = await page.evaluate(() => {
    const on = (m, d) => (holidayByDate(new Date(2026, m - 1, d)) || { id: '' }).id;
    return { dates: [[2, 1], [2, 20], [2, 21], [3, 10], [3, 26], [4, 1], [4, 4], [4, 14], [4, 20], [4, 21], [6, 15], [7, 1], [9, 15], [10, 1], [10, 2], [10, 31], [12, 9], [12, 13], [12, 30], [12, 31], [1, 15]].map(([m, d]) => on(m, d)).join(','),
      auto: holidayNow(), n: HOLIDAYS.length, prog: holProg(), lv: playerLv().lv, btn: document.getElementById('btnHoliday').textContent, rewards: Object.keys(HOL_REWARDS).length,
      types: HOLIDAYS.map(h => ['wear', 'fx', 'pet'].filter(t => Object.values(HOL_REWARDS).some(R => R.hol === h.id && R.type === t)).length).join('') };
  });
  check(d0.dates === 'newyear,newyear,,white,kids,fool,kids,fool,fool,,dragon,dragon,moon,moon,halloween,halloween,,xmas,xmas,,' && d0.n === 8, `照日期決定節日（兒童節 3/25 起；重疊的日子 4/1 和 4/8 以後算愚人節、4/2～4/7 算兒童節；10/1 算中秋）（${d0.dates}）`);
  check(d0.auto === null && d0.btn.includes('節日'), `自動試玩不看日期（沒給 &holiday= 就沒有節日，別的情境才不會跟著日期變）；主選單有「節日」按鈕（${d0.btn}）`);
  check(d0.lv === 3 && Object.keys(d0.prog.got).length === 0 && d0.prog.n.xmas === 0 && d0.rewards === 21 && /^[23]+$/.test(d0.types), `舊進度沒有節日的紀錄：從空的開始、LV 還在；每個節日至少兩種限定獎勵（${d0.types}）`);
  await page.click('#btnHoliday');
  const menu = await page.evaluate(() => ({ open: !document.getElementById('holMenu').classList.contains('hidden'), locks: document.querySelectorAll('#holMenu .hm-it.lock').length, rows: document.querySelectorAll('#holMenu table tr').length }));
  await shot('0-menu');
  await page.click('#holMenu .hm-close');
  check(menu.open && menu.locks === 21 && menu.rows === 8, `主選單的節日畫面：21 個獎勵都還鎖著、8 個節日的表（${JSON.stringify(menu)}）`);

  const info = () => page.evaluate(() => ({ h: holidayInfo(), d: holiday3dInfo(), view: (() => { const v = holidayView(); return v && { props: v.props.length, items: v.items.length, ents: v.ents.length }; })() }));
  const open = async (w, id, extra = '') => {
    await page.goto(`${BASE}?world=${w}&holiday=${id}${extra}`, { waitUntil: 'load' });
    await page.waitForFunction(() => mode === 'play' && window.holiday3dInfo, null, { timeout: 90000 });
    await sleep(1500);
    await page.evaluate(() => { const n = holidayInfo().npc; if (n) { const a = Math.atan2(n.y - G.p.y, n.x - G.p.x); G.p.face = a; } });
    await sleep(700);
    return info();
  };
  const base = (r, id, w, npc, kinds, minItems) => check(r.h.id === id && r.h.world === w && r.h.npc && r.h.npc.k === npc && kinds.every(k => r.h.props[k] > 0) && r.h.items >= minItems && r.d.scene.items === r.h.items && r.d.scene.props > 0,
    `${id}（第 ${w} 關）：擺設 ${kinds.join('、')}、NPC ${npc}、收集物至少 ${minItems} 個，3D 都畫出來（${JSON.stringify({ props: r.h.props, items: r.h.items, npc: r.h.npc && r.h.npc.k, d: r.d })}）`);

  // ---- 聖誕節（第一世界）：聖誕樹、禮物盒、聖誕老人、雪花；換聖誕帽、寵物收養 +1；存進進度 ----
  let r = await open(1, 'xmas');
  base(r, 'xmas', 1, 'santa', ['xtree', 'giftbox'], 17);
  check(r.h.particles === 'snow' && r.d.scene.particles === 'snow' && r.d.actors.npcs.includes('santa') && r.d.scene.kinds.includes('xtree'), `聖誕節：飄雪、聖誕老人和聖誕樹的模型（${JSON.stringify(r.d)}）`);
  await shot('1-xmas');
  const x1 = await page.evaluate(() => {
    const p = G.p, it = G.hol.items.find(i => i.k === 'snow'), box = G.hol.items.find(i => i.k === 'giftbox');
    p.x = it.x; p.y = it.y; update(0.05);
    const one = holTokens();
    p.x = box.x + 0.6; p.y = box.y; p.face = Math.PI; const tg = getTarget();
    const boxLabel = tg && tg.label; if (tg && tg.action) tg.action();
    const afterBox = holTokens();
    holidayTest('pickall');
    const n = G.hol.npc; p.x = n.x - 1; p.y = n.y; p.face = 0; const t2 = getTarget();
    return { one, boxLabel, afterBox, all: holTokens(), left: G.hol.items.length, npcLabel: t2 && t2.label, max0: petMax5() };
  });
  check(x1.one === 1 && x1.boxLabel === '打開禮物盒' && x1.afterBox > 1 && x1.all >= 16 && x1.left === 0 && x1.npcLabel && x1.npcLabel.includes('聖誕老人') && x1.max0 === 3, `走過去撿到雪花、按住 E 開禮物盒、看著聖誕老人可以互動（${JSON.stringify(x1)}）`);
  await page.evaluate(() => { holidayTest('tok', 80); getTarget().action(); });
  await page.waitForSelector('#modal:not(.hidden) [data-act="r:santa"]');
  await shot('1-xmas-shop');
  await page.click('#modal [data-act="r:santa"]');
  await page.click('#modal [data-act="r:slot4"]');
  await page.click('#modal [data-act="r:deer"]');
  await page.click('#modal [data-act="coins"]');
  const x2 = await page.evaluate(() => { const P = JSON.parse(localStorage.getItem('home99_progress_v1')); closeModal(); saveGame(); const s = JSON.parse(localStorage.getItem('home99_save_v1')); return { got: Object.keys(P.hol.got).sort().join(), wear: P.hol.wear, pet: P.hol.pet, tok: P.hol.n.xmas, max: petMax5(), ck: holidayCk(), look: holidayLook(holidayCk()), lv: P.lv, save: s.hol && s.hol.got.length, coins: G.coins }; });
  check(x2.got === 'deer,santa,slot4' && x2.wear === 'santa' && x2.pet === 'deer' && x2.max === 4 && x2.ck === 'santa||deer' && x2.look.wear === 'santa' && x2.lv === 3 && x2.save >= 17 && x2.coins >= 15, `跟聖誕老人換聖誕帽、馴鹿、寵物收養 +1（第五關可以裝備 4 隻），存進進度；今天撿過的存在存檔裡（${JSON.stringify(x2)}）`);
  await sleep(900);
  r = await info();
  check(r.d.actors.ents.includes('pet_deer'), `節日寵物（馴鹿）跟著你（${JSON.stringify(r.d.actors)}）`);
  // 重新打開：獎勵還在（別的節日、別的關卡也在）
  // ---- 新年（第二世界）：財神桌、燈籠、春聯、地上的錢和金元寶；年獸、煙火 ----
  r = await open(2, 'newyear');
  base(r, 'newyear', 2, 'altar', ['altar', 'lantern', 'couplet'], 15);
  const ny = await page.evaluate(() => {
    const keep = { got: Object.keys(holProg().got).sort().join(), xmas: holProg().n.xmas, pet: holProg().pet };
    const c0 = G.coins, it = G.hol.items.find(i => i.k === 'ingot'); G.p.x = it.x; G.p.y = it.y; update(0.05);
    const ingot = { coins: G.coins - c0, tok: holTokens() };
    holidayTest('nian'); const e = G.hol.nian; e.x = G.p.x + 1; e.y = G.p.y; G.p.face = 0; e.t = 99;
    const need = e.need, hit = holidaySwing(1.6, 1), h1 = e.hits;
    holidayBlast(e.x, e.y, 2); const h2 = e.hits;
    const lv0 = playerLv().lv * 10000 + playerLv().xp, c1 = G.coins;
    holNianHit(99);
    G.phase = 'day'; G.hol.phase = 'day'; startNight(); update(0.05);
    return { keep, ingot, need, hit, h1, h2, st: e.st, done: G.hol.nianDone, coins: G.coins - c1, xp: playerLv().lv * 10000 + playerLv().xp - lv0, tok: holTokens(), fire: G.hol.fireT };
  });
  check(ny.keep.got === 'deer,santa,slot4' && ny.keep.xmas > 0 && ny.keep.pet === 'deer', `換了節日、換了關卡，之前拿到的獎勵和代幣還在（${JSON.stringify(ny.keep)}）`);
  check(ny.ingot.coins === 5 && ny.ingot.tok === 1 && ny.need >= 10 && ny.need <= 20 && ny.hit === 1 && ny.h1 === 1 && ny.h2 === 6 && ny.st === 'flee' && ny.done === 1 && ny.coins >= 20 && ny.xp > 0 && ny.tok === 6 && ny.fire > 19, `金元寶 1 個 5 元；年獸要打 10～20 下（平底鍋 1 下、鞭炮 5 下），趕走給錢和經驗；天黑放 20 秒煙火（${JSON.stringify(ny)}）`);
  await sleep(1500);
  r = await info();
  check(r.h.fireworks && r.d.scene.fireworks > 0, `煙火畫出來了（${JSON.stringify(r.d.scene)}）`);
  await page.evaluate(() => { holidayTest('nian'); const e = G.hol.nian; e.x = G.p.x + 2.2; e.y = G.p.y; e.t = 99; e.st = 'prowl'; G.p.face = 0; G.p.pitch = 0; });
  await sleep(1200);
  r = await info();
  check(r.d.actors.ents.includes('nian'), `年獸的模型（${JSON.stringify(r.d.actors)}）`);
  await shot('2-newyear-nian');
  // ---- 白色情人節（第三世界）----
  r = await open(3, 'white');
  base(r, 'white', 3, 'cupid', ['cupid', 'balloon'], 10);
  const wh = await page.evaluate(() => { holidayTest('pickall'); const t = holTokens(); const x0 = playerLv().lv * 10000 + playerLv().xp; openHolShop(); modalAct('gift'); const r = { t, after: holTokens(), xp: playerLv().lv * 10000 + playerLv().xp - x0, pet: !!document.querySelector('#modal [data-act="giftpet"]') }; closeModal(); return r; });
  check(r.h.particles === 'petal' && wh.t >= 10 && wh.after === wh.t - 3 && wh.xp > 0 && wh.pet, `白色情人節：飄花瓣、巧克力和愛心，送 3 個心意給丘比特換禮物和經驗，有寵物也可以送給寵物（${JSON.stringify(wh)}）`);
  await shot('3-white');
  // ---- 愚人節（第一世界）----
  r = await open(1, 'fool');
  const fo = await page.evaluate(() => {
    const e = G.hol.ents[0], t0 = holTokens(); G.p.x = e.x + 0.3; G.p.y = e.y; update(0.05);
    const goose = holTokens() - t0;
    const rnd = Math.random; Math.random = () => 0.1; const empty = holidayChest(), title = document.getElementById('mTitle').textContent; Math.random = () => 0.9; const full = holidayChest(); Math.random = rnd; closeModal();
    return { goose, empty, title, full, tok: holTokens() };
  });
  check(r.h.id === 'fool' && r.h.npc.k === 'jester' && r.h.ents.length === 4 && r.h.bigHead && r.d.actors.ents.filter(k => k === 'goose').length === 4 && r.d.actors.bigHead && fo.goose === 1 && fo.empty && fo.title.includes('愚人節') && !fo.full && fo.tok === 2,
    `愚人節：頭變大、4 隻笑鵝（碰到拔一根鵝毛）、小丑箱；寶箱可能什麼都沒有（${JSON.stringify({ fo, h: r.h.ents, d: r.d.actors })}）`);
  await shot('4-fool');
  // ---- 兒童節（第五關）----
  r = await open(5, 'kids');
  base(r, 'kids', 5, 'kid', ['castle', 'duck'], 10);
  const ki = await page.evaluate(() => { holidayTest('tok', 13); const hp0 = (G.p.hp = 50); holKidsGive(holTokens()); return { kids: holProg().kids, got: ['copter', 'blockman', 'robot'].every(holHas), stage: G.hol.props.find(o => o.k === 'castle').stage, hp: G.p.hp, hp0, ducks: G.hol.props.filter(o => o.k === 'duck').length }; });
  await sleep(900);
  const kd = (await info()).d;
  check(r.h.giant && kd.scene.giant && ki.kids >= 13 && ki.got && ki.stage === 12 && ki.hp === 100 && ki.ducks >= 3 && kd.actors.npcs.includes('kid'), `兒童節：積木交給小孩蓋城堡（4／8／12 塊各送一個獎勵、蓋好有祝福）、沐浴球機變巨大、池塘有大黃鴨（${JSON.stringify({ ki, kd })}）`);
  await shot('5-kids');
  // ---- 端午節（第六關）----
  r = await open(6, 'dragon');
  check(r.h.id === 'dragon' && r.h.npc.k === 'dragonboat' && r.h.props.flag > 0 && r.d.scene.kinds.includes('dragonboat'), `端午節：大龍舟和彩旗（${JSON.stringify({ p: r.h.props, d: r.d.scene })}）`);
  await shot('6-dragon');
  const dr = await page.evaluate(async () => {
    const c0 = G.coins;
    holFishStart(); const started = mode === 'modal' && !document.getElementById('holFish').classList.contains('hidden');
    const f6 = holFishSpawn(6), f2 = holFishSpawn(2); holFishCatch(f6.i); f2.el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    const got = holFish.got.slice(); holFish.left = 0;
    await new Promise(res => setTimeout(res, 600));
    const done = holFish.done, btn = document.querySelector('#holFish .hf-end [data-a="coins"]'); const txt = btn && btn.textContent; if (btn) btn.click();
    return { started, got, done, txt, coins: G.coins - c0, tok: holTokens(), pet: holHas('fish'), mode, tries: G.hol.fish, lvs: HOL_FISH.length - 1 };
  });
  check(dr.started && dr.got[6] === 1 && dr.got[2] === 1 && dr.done && dr.coins === 22 && dr.tok === 2 && dr.pet && dr.mode === 'play' && dr.tries === 1 && dr.lvs === 6, `端午節：限時撈魚（魚有 6 個 LV，點到就撈到），賣錢；撈到 Lv6 金龍魚變成寵物（${JSON.stringify(dr)}）`);
  // ---- 中秋節（第二世界：月亮變大）----
  r = await open(2, 'moon', '&night=2');
  base(r, 'moon', 2, 'moonrabbit', ['osmanthus', 'bunny'], 8);
  const mo = await page.evaluate(() => { holidayTest('pickall'); const m = holProg().moon.slice(); holMoonFeed(); return { m, sets: holProg().sets, pet: holHas('moonrabbit'), left: holProg().moon.slice(), cols: MOON_COLS.length }; });
  check(r.h.moon > 2 && r.d.scene.moon > 2 && mo.m.every(v => v >= 1) && mo.cols === 6 && mo.sets === 1 && mo.pet && r.d.actors.npcs.includes('moonrabbit'), `中秋節：月亮變大、六色月餅各至少一個，餵月神兔一組變成寵物（${JSON.stringify({ mo, d: r.d })}）`);
  await sleep(2500);
  await shot('7-moon');
  // ---- 萬聖節（第四世界）----
  r = await open(4, 'halloween');
  base(r, 'halloween', 4, 'scarecrow', ['scarecrow', 'tomb'], 10);
  const ha = await page.evaluate(() => { const it = G.hol.items[0]; G.p.x = it.x - 0.8; G.p.y = it.y; G.p.face = 0; const tg = getTarget(), lab = tg && tg.label; const n1 = holidaySwing(1.6, 1); const left1 = G.hol.items.length; const it2 = G.hol.items[0]; holidayShot({ x: it2.x, y: it2.y, h: 0.3 }); holidayBlast(G.p.x, G.p.y, 99); return { lab, n1, left1, left: G.hol.items.length, tok: holTokens() }; });
  check(ha.lab === '打碎南瓜' && ha.n1 >= 1 && ha.left1 <= 9 && ha.left === 0 && ha.tok >= 10, `萬聖節：南瓜可以按住 E、拿平底鍋、彈珠、鞭炮打碎，拿到糖果（${JSON.stringify(ha)}）`);
  await shot('8-halloween');
  // ---- 聖誕節在第五關（大的聖誕樹）、朋友看得到的外觀 ----
  r = await open(5, 'xmas', '&holall');
  const big = await page.evaluate(() => ({ s: G.hol.props.find(o => o.k === 'xtree').s, all: Object.keys(holProg().got).length }));
  check(r.h.props.xtree === 1 && big.s > 3 && big.all === 21, `第五關的聖誕樹是巨大的；&holall 拿到全部 21 個獎勵（${JSON.stringify(big)}）`);
  await shot('9-xmas5');
  // 沒有節日的時候：擺設都收掉，拿到的外觀照樣可以用
  const none = await page.evaluate(() => { holidayForce('none'); update(0.05); const v = holidayView(); return { id: holidayInfo().id, props: holidayInfo().props, view: v && v.props.length, pet: v && v.ents.map(e => e.k).join() }; });
  await page.waitForFunction(() => window.holiday3dInfo().scene.props === 0, null, { timeout: 15000 }).catch(() => {});   // CPU 忙的時候一幀要好幾秒
  const nd = (await info()).d;
  check(none.id === '' && none.view === 0 && nd.scene.props === 0 && nd.scene.items === 0 && none.pet.startsWith('pet_'), `沒有節日的時候擺設和收集物都收掉，節日寵物還是跟著你（${JSON.stringify({ none, nd })}）`);
  // 測試版：不寫進度
  await page.goto(BASE + 'test.html?world=1&holiday=xmas', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play' && window.holiday3dInfo, null, { timeout: 90000 });
  const tv = await page.evaluate(() => { const before = localStorage.getItem('home99_progress_v1'); holidayTest('tok', 30); holUnlock('snow'); return { same: before === localStorage.getItem('home99_progress_v1'), has: holHas('snow'), fx: holProg().fx, tok: holTokens() }; });
  check(tv.same && tv.has && tv.fx === 'snow' && tv.tok === 30, `測試版拿到的節日獎勵只記在記憶體裡，不寫進正式的進度（${JSON.stringify(tv)}）`);
});

await scenario('try', '設計師第十一次紙條 35：測試版「複製試玩網址」→ 正式版用 ?try=6 直接玩還沒解鎖的關卡，這一局不寫存檔和進度', { limit: 240000 }, async ({ page, shot, check, ctx }) => {
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
  // 測試版主選單：複製試玩網址
  await page.goto(BASE + 'test.html', { waitUntil: 'load' });
  await page.waitForSelector('#btnTryUrl:not(.hidden)');
  await page.click('#btnTryUrl');
  const n = await page.evaluate(() => document.querySelectorAll('#tryUrlBtns button').length);
  await page.click('#tryUrlBtns button[data-w="6"]');
  await sleep(300);
  const t = await page.evaluate(async () => ({ out: document.getElementById('tryUrlOut').value, msg: document.getElementById('tryUrlMsg').textContent, clip: await navigator.clipboard.readText().catch(() => '') }));
  await shot('1-test-url');
  check(n === 6 && t.out === BASE + '?try=6' && (t.clip === t.out || t.msg.includes('複製')), `測試版的「複製試玩網址」：6 關各一顆，產生正式版的網址（${JSON.stringify({ n, ...t })}）`);
  await page.click('#btnTryUrlBack');
  // 正式版：沒有這顆按鈕；放一份存檔和進度（第一世界第 3 天、什麼都沒解鎖）
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForSelector('#btnNew');
  const hid = await page.evaluate(() => document.getElementById('btnTryUrl').classList.contains('hidden'));
  await page.evaluate(() => {
    localStorage.setItem('home99_save_v1', JSON.stringify({ v: 1, day: 3, diff: 'easy', world: 1, p: { x: 19.5, y: 23, hp: 100, san: 100, hunger: 100, bat: 100, flashLv: 1 }, inv: { bulb1: 1 }, sockets: [], lamps: [], containers: {}, stats: { searched: 0, dissolved: 0, bestTier: 1 }, coins: 7 }));
    localStorage.setItem('home99_progress_v1', JSON.stringify({ lv: 2, xp: 10 }));
    localStorage.removeItem('home99_saves_v1'); localStorage.removeItem('home99_rank_v1');
  });
  const snap = () => page.evaluate(() => ['home99_save_v1', 'home99_progress_v1', 'home99_saves_v1', 'home99_rank_v1'].map(k => localStorage.getItem(k)).join('§'));
  const before = await snap();
  await page.goto(BASE + '?try=6', { waitUntil: 'load' });
  await closeLen(page, 90000);
  await sleep(1000);
  const p1 = await page.evaluate(() => { markSeen('smile6'); addXp(500, '測試'); addCoins(50); G.t = 5; startDay(2); saveGame(); return { w: curWorld, run: noSaveRun, noSave: noSave(), noProg: noProg(), locked: !w2Unlocked(), day: G.day, lv: playerLv().lv }; });
  await shot('2-try6');
  const mid = await snap();
  check(hid && p1.w === 6 && p1.run === 'try' && p1.noSave && p1.noProg && p1.locked && p1.day === 2 && p1.lv > 2, `正式版打開 ?try=6：直接在第六關（還沒解鎖也可以），這一局是試玩（${JSON.stringify(p1)}）`);
  const diff = (x, y) => { const a = x.split('§'), b = y.split('§'); return ['存檔', '進度', '存檔清單', '排行榜'].filter((k, i) => a[i] !== b[i]).map((k, i) => k).join('、') + ' ' + JSON.stringify(b.map((v, i) => v !== a[i] ? v.slice(0, 160) : '').filter(Boolean)); };
  check(mid === before, `試玩的時候存檔、進度（LV、圖鑑）、存檔清單、排行榜都不能被寫到（${mid === before ? '' : diff(before, mid)}）`);
  // 回主選單：重新載入回到正常的正式版（網址沒有 ?try=），原本的存檔和進度都在
  await page.evaluate(() => toTitle());
  await page.waitForFunction(() => !location.search && typeof mode !== 'undefined' && mode === 'title' && document.getElementById('btnContinue'), null, { timeout: 60000 });
  await sleep(500);
  const p2 = await page.evaluate(() => ({ run: noSaveRun, lv: playerLv().lv, cont: !document.getElementById('btnContinue').disabled, save: readSave().day }));
  check(p2.run === '' && p2.lv === 2 && p2.cont && p2.save === 3 && (await snap()).split('§')[0] === before.split('§')[0], `試玩結束回主選單：回到正常的正式版，原本的存檔（第 3 天）和 LV 2 都沒變（${JSON.stringify(p2)}）`);
  // 測試版不吃 ?try=（本來就全開）；亂寫的關卡數字不會壞
  const before2 = await snap();
  await page.goto(BASE + '?try=99', { waitUntil: 'load' });
  await closeLen(page, 90000);
  const p3 = await page.evaluate(() => ({ w: curWorld, run: noSaveRun }));
  check(p3.w === 6 && p3.run === 'try' && (await snap()) === before2, `?try= 的數字超過範圍就當成最後一關，照樣不存檔（${JSON.stringify(p3)}）`);
});

await scenario('w4wx', '第四世界的天氣（寒寂之境下雪、酸雨、紅月長草）、燈泡圖鑑（燈泡、手電筒 1～7 級、板子五級）、生物圖鑑的第四世界', {}, async ({ page, shot, check }) => {
  await page.goto(BASE + '?world=4&night=3&kit=1&cold', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play');
  await sleep(1500);
  const cold = await page.evaluate(() => { G.phase = 'day'; G.t = 100; Object.assign(G.p, { x: 49.5, y: 61.5, face: -Math.PI / 2, pitch: 0.2 }); const t0 = G.p.temp; for (let i = 0; i < 40; i++) updateTemp4(0.25); return { cold: G.cold, t0, t1: G.p.temp }; });
  await sleep(1500);
  cold.bar = await page.evaluate(() => !document.getElementById('tempBar').classList.contains('hidden'));
  check(cold.cold && cold.t1 < cold.t0 && cold.bar, `寒寂之境：體溫要往下掉、要顯示體溫條（${cold.t0} → ${cold.t1}、體溫條 ${cold.bar}）`);
  await shot('1-snow');
  // 酸雨：沒遮著會扣血；屋頂底下淋不到
  const acid = await page.evaluate(() => {
    G.cold = false;
    G.acid = { day: G.day, night: false, at: 0, dur: 90, started: true, warned: true }; G.acidT = 90;
    Object.assign(G.p, { x: 49.5, y: 61.5, hp: 100, inv: 0 });
    for (let i = 0; i < 20; i++) updateAcid4(0.1);
    const hpOut = G.p.hp;
    G.b4.roofs.set('49,61', { x: 49, y: 61, tier: 1, hp: 40 }); G.b4.ver++;
    G.p.hp = 100;
    for (let i = 0; i < 20; i++) updateAcid4(0.1);
    return { on: acidOn4(), hpOut, hpIn: G.p.hp };
  });
  check(acid.on && acid.hpOut < 100 && acid.hpIn === 100, `酸雨：沒遮著要扣血、屋頂底下不會（外面 ${acid.hpOut.toFixed(1)}、屋頂下 ${acid.hpIn}）`);
  await page.evaluate(() => { G.b4.roofs.clear(); G.b4.ver++; });
  await sleep(1500);
  await shot('2-acid');
  // 紅月：賣場的地上長出草
  await page.evaluate(() => { G.acid = null; G.acidT = 0; G.phase = 'night'; G.t = 10; G.ev.blood = true; awaken4(); Object.assign(G.p, { flash: true, bat: 100 }); });
  await sleep(1800);
  check(await page.evaluate(() => G.grass4 === true), '紅月的晚上地上要長草');
  await shot('3-redmoon');
  // 燈泡圖鑑：三個分頁（燈泡、手電筒 1～7 級、板子五級）
  await page.evaluate(() => { mode = 'paused'; openBulbBook('hud'); });
  await sleep(600);
  const bb = {};
  for (const t of ['bulb', 'flash', 'plank']) {
    await page.click(`#bulbTabs button[data-t="${t}"]`);
    await sleep(300);
    bb[t] = await page.evaluate(() => document.querySelectorAll('#bulbList .bcardx').length);
    if (t === 'flash') await shot('4-bulbbook-flash');
  }
  check(bb.bulb === 15 && bb.flash === 7 && bb.plank === 5, `燈泡圖鑑要有 15 種燈泡、7 級手電筒、5 級板子（${JSON.stringify(bb)}）`);
  // 手電筒 4～7 級的卡片邊框會閃（跟生物圖鑑的閻羅、酆都級一樣）
  await page.click('#bulbTabs button[data-t="flash"]');
  const blink = await page.evaluate(() => { for (let lv = 4; lv <= 7; lv++) markFlash(lv); showBulbPage('flash'); return [...document.querySelectorAll('#bulbList .bcardx')].filter(el => el.style.animation.includes('flk')).length; });
  check(blink === 4, `手電筒第 4～7 級的卡片邊框要會閃（${blink} 張）`);
  // 生物圖鑑的第四世界：見過之後是 3D 模型
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForSelector('#btnDex');
  await page.evaluate(() => { unlockW4(); for (const m of BESTIARY) markSeen(m.kind || 'f:' + m.flower); });
  await page.click('#btnDex'); await page.click('#dex2 [data-dex="book"]');
  await sleep(800);
  await page.click('#bookTabs button[data-w="4"]');
  await sleep(2500);
  const bk = await page.evaluate(() => ({ cards: document.querySelectorAll('#bookList .card').length, stages: document.querySelectorAll('#bookList .stage:not(.unseen)').length }));
  check(bk.cards >= 5 && bk.stages === bk.cards, `生物圖鑑的第四世界要有新怪物的 3D 卡片（${bk.stages}/${bk.cards}）`);
  await shot('5-book4');
});

await scenario('cut3', '第三到第四世界（?cut=3）：第三世界的結局、「走進賣場」、日光燈一排一排亮起來、進第四世界第 1 天', {}, async ({ page, shot, check }) => {
  await page.goto(BASE + '?cut=3', { waitUntil: 'load' });
  await sleep(1500);
  await page.evaluate(() => { if (CUT) CUT.t = 5.6; });
  await page.waitForFunction(() => mode === 'over', null, { timeout: 30000 });
  check(await page.evaluate(() => !document.getElementById('btnNextWorld').classList.contains('hidden') && w4Unlocked()), '第三世界的結局要有「走進賣場」的按鈕、第四世界要解鎖');
  await shot('1-ending3');
  await page.click('#btnNextWorld');
  await page.waitForFunction(() => mode === 'cutscene' && CUT && CUT.kind === 4, null, { timeout: 15000 });
  await page.evaluate(() => { CUT.t = CUT4.lights + 1.2; });
  await sleep(1500);
  const c = await page.evaluate(() => ({ world: curWorld, text: document.getElementById('cutText').textContent }));
  check(c.world === 4 && c.text.includes('燈'), `動畫要在第四世界、燈一排一排亮起來（世界 ${c.world}、字幕「${c.text}」）`);
  await shot('2-lights');
  await page.evaluate(() => { CUT.t = CUT4.end - 0.1; });
  await closeLen(page);
  const s = await state(page);
  check(s.day === 1 && s.phase === 'day' && s.hud, `動畫結束要進第四世界第 1 天早上（現在：${s.label}）`);
  check(await page.evaluate(() => curWorld === 4 && bagUsed() > 0), '要進第四世界、背包要帶過去');
});

await scenario('lobby', '派對大廳（?nettest）：主選單「👥 朋友」→「🎉 進派對大廳」，第一個人當大廳主人、第二個人是客人，在第 0 關的小場景互相看得到；沒解鎖的框不倒數；大廳主人離開後剩下的人變成新主人；兩個人站進同一個框、倒數結束一起出發，到同一個房間的同一關；出發的新局不蓋掉原本的存檔', { limit: 240000 }, async ({ page, ctx, shot, check }) => {
  const b = await ctx.newPage();
  b.on('pageerror', e => check(false, '第二個分頁 JS 錯誤：' + e.message));
  b.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) check(false, '第二個分頁 console 錯誤：' + m.text()); });
  const bshot = label => b.screenshot({ path: path.join(OUT, `lobby-${label}.png`) });
  const SAVE = JSON.stringify({ v: 1, day: 3, diff: 'easy', world: 1, p: { x: 19.5, y: 23, hp: 100, san: 100, hunger: 100, bat: 100, flashLv: 1 }, inv: { bulb1: 1 }, sockets: [], lamps: [], containers: {}, stats: { searched: 0, dissolved: 0, bestTier: 1 } });
  await page.goto(BASE + '?nettest', { waitUntil: 'load' });
  await page.evaluate(s => { localStorage.setItem('home99_save_v1', s); localStorage.setItem('home99_progress_v1', JSON.stringify({ w2: true })); }, SAVE);   // 只解鎖到第二世界
  await page.reload({ waitUntil: 'load' });
  const unpause = pg => pg.evaluate(() => { if (mode === 'pause') resumeGame(); });   // 兩個分頁輪流在前面：不在前面的會自己暫停（大廳裡暫停只暫停自己）
  const enter = async (pg, name) => {
    await pg.waitForSelector('#btnFriends');
    await pg.click('#btnFriends');
    await pg.fill('#fName', name);
    await pg.click('#fLobby');
    await pg.waitForFunction(() => curWorld === 0 && mode !== 'title' && Net.active && Net.lobby === 1 && Net.ready && Lobby.state === 'in', null, { timeout: 60000 });
  };
  check(await page.evaluate(() => { document.getElementById('btnFriends').click(); const ok = !!document.getElementById('fLobby') && !document.getElementById('fLobbyBox').classList.contains('hidden') && !!document.getElementById('fHost') && !!document.getElementById('fCode'); document.getElementById('fBack').click(); return ok; }), '「👥 朋友」的畫面要有「🎉 進派對大廳」，原本的開房間、輸入代碼也要留著');
  await enter(page, '阿主');
  const a1 = await page.evaluate(() => ({ host: Net.isHost, w: curWorld, day: G.phase, info: window.lobby0Info(), enemies: G.enemies.length, hud: (document.getElementById('lobbyHud') || {}).textContent || '', cls: document.body.classList.contains('lobby') }));
  check(a1.host && a1.w === 0 && a1.day === 'day', `第一個進大廳的人要當大廳主人、在第 0 關（${JSON.stringify(a1).slice(0, 120)}）`);
  check(a1.info.built && a1.info.frames.length === 6 && a1.cls, `大廳的 3D 場景要有 6 個框（${JSON.stringify(a1.info)}）`);
  await b.goto(BASE + '?nettest', { waitUntil: 'load' });
  await enter(b, '小客');
  await unpause(page); await unpause(b);
  for (const pg of [page, b]) await pg.waitForFunction(() => Net.friends().some(f => f.ingame && f.world === 0), null, { timeout: 15000 }).catch(() => {});
  const b1 = await b.evaluate(() => ({ guest: Net.guest, lobby: Net.lobby, fr: Net.friends().map(f => [f.name, f.ingame, f.world, f.lv]), n: Lobby.count() }));
  const a2 = await page.evaluate(() => ({ fr: Net.friends().map(f => [f.name, f.ingame, f.world]), n: Lobby.count(), enemies: G.enemies.length, hp: G.p.hp }));
  check(b1.guest && b1.lobby === 1 && b1.n === 2 && b1.fr.some(f => f[0] === '阿主' && f[1] && f[2] === 0 && f[3] >= 1), `第二個人要是同一個大廳的客人、看得到主人和他的 LV（${JSON.stringify(b1)}）`);
  check(a2.n === 2 && a2.fr.some(f => f[0] === '小客' && f[1] && f[2] === 0) && a2.enemies === 0, `大廳主人要看得到客人，大廳裡沒有怪物（${JSON.stringify(a2)}）`);
  // 面對面站著：3D 畫面上要有對方的人物
  await page.evaluate(() => Object.assign(G.p, { x: 8.5, y: 7.5, face: 0, pitch: 0 }));
  await b.evaluate(() => Object.assign(G.p, { x: 11, y: 7.5, face: Math.PI, pitch: 0 }));
  await sleep(1500);
  const rf = {};   // 不在前面的分頁不會畫，輪流拿到前面，在前面的時候就記下來
  for (const [k, pg] of [['a', page], ['b', b]]) {
    await pg.bringToFront(); await unpause(pg);
    await pg.waitForFunction(() => Renderer.friends().some(r => r.visible && Math.abs(r.y - 7.5) < 0.3), null, { timeout: 15000 }).catch(() => {});
    rf[k] = await pg.evaluate(() => ({ r: Renderer.friends(), f: Net.friends().map(f => [f.ingame, f.world, f.away]), m: mode }));
  }
  check(rf.a.r.some(r => r.visible) && rf.b.r.some(r => r.visible), `兩邊的 3D 畫面都要有對方的人物（${JSON.stringify(rf).slice(0, 500)}）`);
  await shot('1-host'); await bshot('1-guest');
  // 沒解鎖的框（第三世界）：兩個人都沒解鎖，站進去不倒數
  for (const pg of [page, b]) await pg.evaluate(() => { const F = LOBBY0.frames[2]; Object.assign(G.p, { x: F.x + (Net.isHost ? -0.4 : 0.4), y: F.y, face: -Math.PI / 2 }); });
  await page.waitForFunction(() => Lobby.view()[2].n === 2, null, { timeout: 8000 }).catch(() => {});
  await b.waitForFunction(() => Lobby.view()[2].n === 2, null, { timeout: 8000 }).catch(() => {});
  await b.waitForFunction(() => document.getElementById('lobbyHud').textContent.includes('🔒') && window.lobby0Info().frames[2].startsWith('2|'), null, { timeout: 8000 }).catch(() => {});   // 提示是定時更新的，背景分頁會慢一拍
  const lk = await b.evaluate(() => ({ v: Lobby.view()[2], hud: document.getElementById('lobbyHud').textContent, sign: window.lobby0Info().frames[2] }));
  check(lk.v.n === 2 && lk.v.left === -1 && lk.v.locked && lk.v.mine && lk.hud.includes('🔒'), `兩個人都沒解鎖的框：顯示 2 個人、🔒、不倒數（${JSON.stringify(lk)}）`);
  await bshot('2-locked');
  await sleep(1500);
  check(await page.evaluate(() => curWorld === 0 && Lobby.state === 'in') && await b.evaluate(() => curWorld === 0 && Lobby.state === 'in'), '沒有人解鎖的框不能出發');
  // 大廳裡暫停只暫停自己：主人開暫停畫面，客人照樣能走、框照樣會算
  await page.evaluate(() => { pauseGame(); });
  await b.evaluate(() => { const F = LOBBY0.frames[0]; Object.assign(G.p, { x: 10, y: 7.5 }); });
  await b.waitForFunction(() => Lobby.view()[2].n === 1, null, { timeout: 8000 }).catch(() => {});
  const pz = { a: await page.evaluate(() => mode), b: await b.evaluate(() => ({ m: mode, v: Lobby.view()[2].n })) };
  check(pz.a === 'pause' && pz.b.m === 'play' && pz.b.v === 1, `大廳主人暫停不能把別人卡住，框的人數照樣更新（${JSON.stringify(pz)}）`);
  await unpause(page);
  await page.evaluate(() => Object.assign(G.p, { x: 9, y: 7.5 }));
  // 大廳主人離開（回主選單）：剩下的人留在大廳、變成新的主人
  await page.evaluate(() => toTitle());
  await b.waitForFunction(() => Net.active && Net.isHost && Net.lobby === 1 && Lobby.state === 'in', null, { timeout: 30000 }).catch(() => {});
  const mg = await b.evaluate(() => ({ host: Net.isHost, lobby: Net.lobby, w: curWorld, m: mode, st: Lobby.state, title: !document.getElementById('title').classList.contains('hidden') }));
  check(mg.host && mg.lobby === 1 && mg.w === 0 && mg.m !== 'title' && !mg.title, `大廳主人離開後，剩下的人要留在大廳變成新主人（${JSON.stringify(mg)}）`);
  check(await page.evaluate(() => mode === 'title' && !Net.active && Lobby.state === ''), '回主選單的人要離開大廳');
  // 原本的主人再進來：這次是客人
  await enter(page, '阿主');
  await unpause(page); await unpause(b);
  check(await page.evaluate(() => Net.guest && Net.lobby === 1) && await b.evaluate(() => Lobby.count() === 2), '再進大廳的人要加入現在的大廳（當客人）');
  // 兩個人站進第二世界的框：倒數、一起出發
  await b.evaluate(() => { const F = LOBBY0.frames[1]; Object.assign(G.p, { x: F.x - 0.4, y: F.y }); });
  await b.waitForFunction(() => Lobby.view()[1].n === 1 && Lobby.view()[1].left > 0, null, { timeout: 8000 }).catch(() => {});
  await page.evaluate(() => { const F = LOBBY0.frames[1]; Object.assign(G.p, { x: F.x + 0.4, y: F.y }); });
  await page.waitForFunction(() => Lobby.view()[1].n === 2, null, { timeout: 8000 }).catch(() => {});
  await page.waitForFunction(() => /秒後出發/.test(document.getElementById('lobbyHud').textContent), null, { timeout: 8000 }).catch(() => {});   // 提示是定時更新的，背景分頁會慢一拍
  const cd = await page.evaluate(() => ({ v: Lobby.view()[1], hud: document.getElementById('lobbyHud').textContent, sign: window.lobby0Info().frames[1] }));
  check(cd.v.n === 2 && cd.v.left > 0 && cd.v.left <= 10 && !cd.v.locked && cd.hud.includes('第二世界') && cd.hud.includes('2 個人') && /秒後出發/.test(cd.hud), `站進同一個框：畫面上要寫哪一關、幾個人、倒數幾秒（${JSON.stringify(cd)}）`);
  check(/^2\|\d+\|0$/.test(cd.sign), `牆上的立牌也要照著更新（${cd.sign}）`);
  await shot('3-countdown');
  // 沒有 GPU 的時候蓋世界要十幾秒：多等一下
  for (const pg of [page, b]) await pg.waitForFunction(() => curWorld === 2 && mode !== 'title' && Net.active && !Net.lobby && Net.ready, null, { timeout: 120000 }).catch(() => {});
  // 帶頭的人（先站進框的）設定這一關多長：客人不會跳出來，照房主設的
  await b.evaluate(() => { document.querySelector('#mBody [data-act="len:min"]').click(); });
  await closeLen(b);
  await page.waitForFunction(() => DAY_LEN === 90 && NIGHT_LEN === 90, null, { timeout: 15000 }).catch(() => {});
  const ln = { b: await b.evaluate(() => [DAY_LEN, NIGHT_LEN].join()), a: await page.evaluate(() => [DAY_LEN, NIGHT_LEN, mode].join()) };
  check(ln.b === '90,90' && ln.a.startsWith('90,90') && !ln.a.includes('modal'), `派對大廳出發：帶頭的人設定白天和晚上多長，大家都一樣（${JSON.stringify(ln)}）`);
  await unpause(page); await unpause(b);
  const ga = await page.evaluate(() => ({ w: curWorld, host: Net.isHost, guest: Net.guest, code: Net.code, n: Net.roster().length, ns: noSaveRun, st: Lobby.state, day: G.day }));
  const gb = await b.evaluate(() => ({ w: curWorld, host: Net.isHost, guest: Net.guest, code: Net.code, n: Net.roster().length, ns: noSaveRun, st: Lobby.state, day: G.day }));
  check(ga.w === 2 && gb.w === 2 && ga.code === gb.code && /^[A-Z2-9]{4}$/.test(ga.code) && ga.n === 2 && gb.n === 2 && ga.host !== gb.host && (ga.guest || gb.guest), `兩個人要一起到第二世界、在同一個房間（${JSON.stringify(ga)}；${JSON.stringify(gb)}）`);
  check(gb.host && gb.ns === 'party' && ga.st === '' && gb.st === '', `先站進框的人當房主，這一局不存檔（${JSON.stringify(gb)}）`);
  for (const pg of [page, b]) await pg.waitForFunction(() => Net.friends().some(f => f.ingame && f.world === 2), null, { timeout: 15000 }).catch(() => {});
  check(await page.evaluate(() => Net.friends().some(f => f.ingame && f.world === 2)) && await b.evaluate(() => Net.friends().some(f => f.ingame && f.world === 2)), '到了那一關也要互相看得到');
  await b.evaluate(() => { saveGame(); });
  check(await b.evaluate(s => localStorage.getItem('home99_save_v1') === s, SAVE), '從大廳出發的新局不能蓋掉原本的存檔');
  check(await b.evaluate(() => !document.body.classList.contains('lobby') && !(document.getElementById('lobbyHud') || { textContent: '' }).textContent), '離開大廳後，大廳的畫面要收起來');
  await bshot('4-world2');
  await b.close();
});
await scenario('net', '跟朋友一起玩（?nettest：同一個瀏覽器開兩個分頁，用 BroadcastChannel 互連，不用上網）：遊戲中開房間、用代碼加入、客人進到房主的世界和天數、時間對齊、看得到彼此的 3D 人物和手電筒、自訂事件（大訊息切塊）、換白天晚上、客人倒下天亮時醒來、客人的存檔不變、暫停同步（有人暫停大家都暫停、寫著是誰、誰按繼續大家一起繼續、開書包不算暫停）、切到別的 App 時藏起人物、離開房間（人物馬上消失）、在主選單等房主開始、關掉分頁馬上算離開、第四世界一起蓋房子（板子、家具、架上的東西、斜坡同步）、怪物同步（交給離牠最近的人算、打朋友算的怪物、用手電筒照，第一和第四世界）、第一世界的門、燈泡、櫃子、地上的東西、停電都同步、有人倒下今晚多 10 秒、房主倒下不用重來', { limit: 300000 }, async ({ page, ctx, shot, check }) => {
  // 房主用測試版（不存檔，不會蓋掉客人的存檔；兩個分頁共用 localStorage），客人用正式版
  const guest = await ctx.newPage();
  guest.on('pageerror', e => check(false, '客人的分頁 JS 錯誤：' + e.message));
  guest.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) check(false, '客人的分頁 console 錯誤：' + m.text()); });
  const gshot = label => guest.screenshot({ path: path.join(OUT, `net-${label}.png`) });
  const SAVE = JSON.stringify({ v: 1, day: 3, diff: 'easy', world: 1, p: { x: 19.5, y: 23, hp: 100, san: 100, hunger: 100, bat: 100, flashLv: 1 }, inv: { bulb1: 1 }, sockets: [], lamps: [], containers: {}, stats: { searched: 0, dissolved: 0, bestTier: 1 } });
  await guest.goto(BASE + '?nettest', { waitUntil: 'load' });
  await guest.evaluate(s => { localStorage.setItem('home99_save_v1', s); localStorage.removeItem('home99_progress_v1'); }, SAVE);
  // 排行榜：主選單的按鈕打得開、關得掉（還沒跟朋友玩過是空的）
  await guest.click('#btnRank');
  const rk0 = await guest.evaluate(() => ({ open: !document.getElementById('rank').classList.contains('hidden') && document.getElementById('title').classList.contains('hidden'), tabs: document.querySelectorAll('#rankTabs button').length, note: document.getElementById('rankNote').textContent }));
  await guest.click('#btnRankBack');
  check(rk0.open && rk0.tabs === 4 && rk0.note.length > 5 && await guest.evaluate(() => document.getElementById('rank').classList.contains('hidden') && !document.getElementById('title').classList.contains('hidden')), `主選單的「🏆 排行榜」要打得開（四個分頁）、按返回回主選單（${JSON.stringify(rk0)}）`);
  await titleReady(guest);   // 剛才放的存檔要重新載入才讀得到
  const slowHost = await slowable(page);
  await page.goto(BASE + 'test.html?world=4&night=2&nettest', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play' && curWorld === 4, null, { timeout: 60000 });   // 電腦很忙的時候蓋賣場會超過 30 秒
  await page.evaluate(() => { G.t = 40; Object.assign(G.p, { ...W4.start, pitch: 0 }); });   // 第 2 天的白天
  // 房主：遊戲中按暫停 →「👥 朋友」→「開房間」
  await page.evaluate(() => pauseGame());
  await page.click('#btnPauseFriends');
  await page.click('#fHost');
  await page.waitForFunction(() => /^[A-Z2-9]{4}$/.test(document.getElementById('fRoomCode').textContent), null, { timeout: 10000 });
  const code = await page.evaluate(() => document.getElementById('fRoomCode').textContent);
  check(!/[01OI]/.test(code), `房間代碼不能有 0、O、1、I（${code}）`);
  await shot('1-room');
  await page.click('#fResume');
  // 客人：主選單「👥 朋友」→ 取名字、選女生 → 輸入代碼 → 加入
  await slowHost(true);
  await guest.click('#btnFriends');
  check(await guest.evaluate(() => document.getElementById('fOffline').classList.contains('hidden')), '測試用的本機連線要能用（不能顯示「沒有網路」）');
  await guest.fill('#fName', '小明');
  await guest.click('#fLook button[data-look="f"]');
  await guest.fill('#fCode', code.toLowerCase());
  check(await guest.evaluate(c => document.getElementById('fCode').value === c, code), '輸入的代碼要自動變成大寫');
  await guest.click('#fJoin');
  // 房主這時可能是暫停的（例如切到別的分頁）：客人進來也會是暫停畫面，房主按繼續就大家一起繼續
  await guest.waitForFunction(() => (mode === 'play' || mode === 'pause') && curWorld === 4 && Net.ready, null, { timeout: 60000 });
  await page.evaluate(() => { if (mode === 'pause') resumeGame(); });
  // 客人剛進來要蓋房主的整個賣場（沒有 GPU 時會卡十幾秒），多等一下
  await guest.waitForFunction(() => mode === 'play', null, { timeout: 20000 }).catch(async () => check(false, `房主按繼續，剛進來的客人也要一起繼續（房主 ${await page.evaluate(() => mode)}、客人 ${await guest.evaluate(() => mode)}）`));
  await page.waitForFunction(() => Net.friends().some(f => f.ingame && f.world === 4), null, { timeout: 15000 }).catch(() => {});
  await guest.waitForFunction(() => Net.friends().some(f => f.ingame && f.world === 4), null, { timeout: 15000 }).catch(() => {});
  await slowHost(false);
  await sleep(500);
  const hs = await page.evaluate(() => ({ t: G.t, day: G.day, net: Net.isHost && Net.active, fr: Net.friends(), roster: Net.roster().map(r => r.name) }));
  const gs = await guest.evaluate(() => ({ t: G.t, day: G.day, phase: G.phase, world: curWorld, guest: Net.guest, ready: Net.ready, fr: Net.friends(), name: Net.name, inv: Object.keys(G.inv).length }));
  check(gs.guest && gs.ready && gs.world === 4 && gs.day === 2 && gs.phase === 'day', `客人要進到房主的世界和天數（第 ${gs.world} 世界、第 ${gs.day} 天 ${gs.phase}）`);
  check(Math.abs(gs.t - hs.t) < 2, `客人的時間要跟房主對齊（房主 ${hs.t.toFixed(1)}、客人 ${gs.t.toFixed(1)} 秒）`);
  check(hs.net && hs.roster.includes('小明') && hs.fr.some(f => f.name === '小明' && f.ingame && f.world === 4), `房主要看得到客人（${JSON.stringify(hs.roster)}；${JSON.stringify(hs.fr)}）`);
  check(gs.fr.some(f => f.host && f.ingame && f.world === 4), '客人要看得到房主');
  check(gs.inv > 0, '客人要有新遊戲的起始物品');
  // 自訂事件：客人 → 房主、房主 → 客人（3 萬字的大訊息要自動切塊再拼回來）
  await page.evaluate(() => { window.__got = []; Net.on('hi', (d, from) => window.__got.push({ d, from })); });
  await guest.evaluate(() => { window.__got = []; Net.on('big', d => window.__got.push(d)); Net.send('hi', { n: 7, s: '你好' }); });
  const gid = await guest.evaluate(() => Net.myId);
  await page.evaluate(id => Net.sendTo(id, 'big', { s: 'x'.repeat(30000) + '完' }), gid);
  await sleep(800);
  const ev1 = await page.evaluate(() => window.__got), ev2 = await guest.evaluate(() => window.__got);
  check(ev1.length === 1 && ev1[0].d.n === 7 && ev1[0].d.s === '你好' && ev1[0].from === gid, `房主要收到客人的自訂事件（${JSON.stringify(ev1).slice(0, 80)}）`);
  check(ev2.length === 1 && ev2[0].s.length === 30001 && ev2[0].s.endsWith('完'), `客人要收到房主送的大訊息（收到 ${ev2.length} 則）`);
  // 兩個人面對面站著，客人開手電筒：兩邊的 3D 畫面都要有對方的人物
  await page.evaluate(() => Object.assign(G.p, { x: W4AX + 0.5, y: W4H - 3.5, face: -Math.PI / 2, pitch: 0.05 }));
  await guest.evaluate(() => { Object.assign(G.p, { x: W4AX + 0.8, y: W4H - 6.3, face: Math.PI / 2 + 0.25, pitch: -0.05, flash: true, bat: 100 }); });
  await sleep(2000);
  for (const pg of [page, guest]) await pg.waitForFunction(() => Renderer.friends().some(r => r.visible), null, { timeout: 10000 }).catch(() => {});
  const r3 = await page.evaluate(() => Renderer.friends()), r3g = await guest.evaluate(() => Renderer.friends());
  check(r3.length === 1 && r3[0].visible && r3[0].meshes >= 15, `房主的畫面要有客人的人物（${JSON.stringify(r3)}）`);
  const near = await page.evaluate(() => { const f = Renderer.friends()[0]; return f && Math.hypot(f.x - (W4AX + 0.8), f.y - (W4H - 6.3)); });
  check(near !== undefined && near < 0.6, `客人的人物要在客人的位置（差 ${near && near.toFixed(2)} 格）`);
  check(r3.length === 1 && r3[0].beam, '客人開手電筒，房主要看得到光束');
  check(r3g.length === 1 && r3g[0].visible, `客人的畫面要有房主的人物（${JSON.stringify(r3g)}）`);
  await shot('2-host-sees-guest');
  await gshot('3-guest-sees-host');
  // 朋友的人物：網格不能太多（平板要順）；房主走近一點、從斜前方看客人的細節（衣服、手、手電筒、球鞋、頭髮）
  check(r3.length === 1 && r3[0].meshes <= 24, `朋友的人物網格太多了（${r3[0] && r3[0].meshes} 個）`);
  await page.evaluate(() => Object.assign(G.p, { x: W4AX + 2.0, y: W4H - 4.9, face: Math.atan2(-1.4, -1.2), pitch: -0.4 }));
  await sleep(1500);
  await shot('2b-guest-close');
  // 客人切到別的 App（visibilitychange）：房主那邊馬上藏起他的人物（還在房間裡）；切回來又看得到
  const setHidden = h => guest.evaluate(h => { if (h) Object.defineProperty(document, 'hidden', { value: true, configurable: true }); else delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); }, h);
  await setHidden(true);
  await page.waitForFunction(() => !Renderer.friends().some(r => r.visible), null, { timeout: 3000 }).catch(() => {});
  const aw = await page.evaluate(() => ({ vis: Renderer.friends().filter(r => r.visible).length, f: Net.friends().map(f => ({ away: f.away, ingame: f.ingame })), roster: Net.roster().length }));
  check(aw.vis === 0 && aw.f.length === 1 && aw.f[0].away && !aw.f[0].ingame && aw.roster === 2, `客人切到別的 App，房主那邊要馬上藏起他的人物、但他還在房間裡（${JSON.stringify(aw)}）`);
  await setHidden(false);
  await page.waitForFunction(() => Renderer.friends().some(r => r.visible), null, { timeout: 5000 }).catch(() => {});
  check(await page.evaluate(() => Renderer.friends().some(r => r.visible) && !Net.friends()[0].away), '客人切回來，房主那邊又要看得到他的人物');
  check(await page.evaluate(() => typeof drawMinimap === 'function'), '小地圖照常');
  // 口哨（第四世界）：朋友是藍色的人影
  await page.evaluate(() => { G.whistleT = 5; });
  await sleep(600);
  const dots = await page.evaluate(() => { const d = whistleDots4(), w = Renderer.whistle(); G.whistleT = 0; return { n: d.filter(x => !x.red && x.f).length, blue: w.blue }; });
  check(dots.n >= 1 && dots.blue >= 1, `吹口哨時朋友要是藍色的人影（${JSON.stringify(dots)}）`);
  // 第四世界一起蓋房子：客人進來時拿到房主的賣場（架上的東西一樣）；之後房主放的板子、搬的家具，客人拿走的架上東西、放的斜坡都會同步
  await guest.waitForFunction(() => G.pickups.some(p => p.uid), null, { timeout: 10000 }).catch(() => {});
  const b1 = await page.evaluate(() => {
    holdThing({ k: 'plank', tier: 2 }); Object.assign(G.p, { x: 46.3, y: 66.5, face: 0, pitch: 0 }); Object.assign(G.bld, { dist: 1.0, rx: 0, ry: 0, rz: 0 }); place4(); G.hand = null;
    const w = G.b4.list[G.b4.list.length - 1], pk = G.pickups.find(p => p.s && p.uid && p.id !== 'coin');
    const f = FURN.find(f => f.type === 'chair4' && !(zoneAt(f.x, f.y) || {}).cube);
    takeFurn4(f); Object.assign(G.p, { x: 56.5, y: 64.5, face: 0 }); G.bld.dist = 1.4; place4(); G.hand = null;
    Object.assign(G.p, { x: W4AX + 0.5, y: W4H - 3.5 });
    return { pid: w && w.pid, uid: pk && pk.uid, fid: f.id, fx: f.x, fy: f.y, shelf: G.pickups.filter(p => p.s).map(p => p.uid).sort().join() };
  });
  await guest.waitForFunction(pid => G.b4.list.some(w => w.pid === pid), b1.pid, { timeout: 8000 }).catch(() => {});
  await sleep(500);
  const b2 = await guest.evaluate(b => {
    const f = FURN_BY_ID[b.fid], pk = G.pickups.find(p => p.uid === b.uid);
    const out = { wall: G.b4.list.some(w => w.pid === b.pid), shelf: G.pickups.filter(p => p.s).map(p => p.uid).sort().join() === b.shelf, chair: f && !f.held && f.x === b.fx && f.y === b.fy, pk: !!pk };
    if (pk) { G.hand = null; G.inv = {}; takePickup4(pk); }
    holdThing({ k: 'plank', tier: 1 }); Object.assign(G.p, { x: 52.5, y: 64.5, face: -Math.PI / 2, pitch: 0 }); Object.assign(G.bld, { dist: 1.0, rx: 45, ry: 0, rz: 0 }); place4(); G.hand = null;
    return out;
  }, b1);
  check(b2.wall && b2.shelf && b2.pk, `客人要看到房主放的板子、架上的東西要跟房主一樣（${JSON.stringify(b2)}）`);
  check(b2.chair, `房主搬的家具，客人那邊也要搬過去（${JSON.stringify(b2)}）`);
  await page.waitForFunction(() => G.b4.ramps.size > 0, null, { timeout: 8000 }).catch(() => {});
  const b3 = await page.evaluate(uid => ({ gone: !G.pickups.some(p => p.uid === uid), ramp: G.b4.ramps.has('52,63') }), b1.uid);
  check(b3.gone && b3.ramp, `客人拿走的架上東西、放的斜坡，房主那邊也要同步（${JSON.stringify(b3)}）`);
  // 設計師第六次紙條：房主從貨架拿長鋁梯出來架好、把板子加厚、在 4 公尺放屋頂、把燈放在桌上，客人那邊都要一樣
  const h6 = await page.evaluate(() => {
    const keep = { p: { ...G.p }, hand: G.hand };
    const rack = FURN.find(f => f.type === 'rack4');
    G.hand = null; takeLadder4(rack);
    const lad = G.hand.f;
    Object.assign(G.p, { x: rack.x + rack.w + 1.5, y: rack.y + 1.5, z: 0, face: Math.PI }); bld().dist = 1.0; lad.lean = 30; place4();
    const w = G.b4.list.find(x => !x.door && !x.free && x.tier !== GLASS_TIER);
    let ply = null;
    if (w) { w.plies = [...(w.plies || []), 1]; w.ply = w.plies.length + 1; w.hp += 40; net4('ply', { pid: w.pid, plies: w.plies, hp: inf4(w.hp) }); ply = { pid: w.pid, ply: w.ply, hp: w.hp }; }
    const rf = { x: 70, y: 40, h: 4, tier: 1, hp: 40, tilt: 0, tax: 'x' }; setRoof4(rf); net4('roof', { r: { ...rf } });
    const tb = FURN.find(f => f.type === 'table4' && !f.held);
    const o = { kind: 'lamp', type: 'desk', x: tb.x, y: tb.y, h: 0.77, room: roomGrid[tb.y][tb.x], bulb: 3, dying: 0, free: true, face: 0 }; G.lamps.push(o); net4('lamp', { o: lampSpec4(o) });
    Object.assign(G.p, keep.p); G.hand = keep.hand;
    return { rack: rack.id, id: lad.id, x: lad.x, y: lad.y, side: lad.side, ply, uid: o.uid };
  });
  await guest.waitForFunction(id => FURN_BY_ID[id] && !FURN_BY_ID[id].held, h6.id, { timeout: 8000 }).catch(() => {});
  const g6 = await guest.evaluate(h => {
    const f = FURN_BY_ID[h.id], w = h.ply && pieceById4(h.ply.pid), l = G.lamps.find(o => o.uid === h.uid);
    return { lad: f && { x: f.x, y: f.y, side: f.side, lean: f.lean, held: !!f.held, climb: ladderList4().some(L => L.f === f && L.free) }, rackLad: FURN_BY_ID[h.rack].lad, ply: w && { ply: w.ply, hp: w.hp }, roof: roofsAt4(70, 40).map(roofH4), lampH: l && l.h };
  }, h6);
  check(g6.lad && g6.lad.x === h6.x && g6.lad.y === h6.y && g6.lad.side === h6.side && g6.lad.lean === 30 && g6.lad.climb && g6.rackLad === 0, `房主從貨架拿出來架好的長鋁梯，客人那邊也要有、也能爬（${JSON.stringify(g6)}）`);
  check((!h6.ply || (g6.ply && g6.ply.ply === h6.ply.ply && g6.ply.hp === h6.ply.hp)) && JSON.stringify(g6.roof) === '[4]' && g6.lampH === 0.77, `加厚的板子、4 公尺的屋頂、放在桌上的燈，客人那邊也要一樣（${JSON.stringify({ h: h6.ply, g: g6 })}）`);
  // 電視開關、火爐的燃料、櫃子裡放的東西、第 3 天以後才出現的特別板材堆（岩漿、玻璃）也要同步
  const s1 = await page.evaluate(() => {
    const tv = FURN.find(f => f.type === 'tv4'), fire = FURN.find(f => f.type === 'fireplace4'), cab = FURN.find(f => (FURN4[f.type] || {}).store);
    if (tv.on) toggleTv4(tv);
    toggleTv4(tv);
    G.inv.wood = 2; fuelFire4(fire, 'wood');
    G.inv.marble = 3; openStore4(cab); modalAct('put:marble'); closeModal();
    G.hand = null;
    const sp = addSpecialPile4('pile_sp99', Math.floor(W4AX + 3), Math.floor(W4H - 9), LAVA_TIER); net4Day();
    return { tv: tv.id, fire: fire.id, cab: cab.id, sp: sp.id };
  });
  await guest.waitForFunction(s => FURN_BY_ID[s.sp] && (G.containers[s.cab] || { items: [] }).items.length > 0, s1, { timeout: 6000 }).catch(() => {});
  const s2 = await guest.evaluate(s => ({ tv: FURN_BY_ID[s.tv].on, fuel: (FURN_BY_ID[s.fire].fuel || []).length, cab: ((G.containers[s.cab] || {}).items || []).join(), sp: !!FURN_BY_ID[s.sp] }), s1);
  check(s2.tv && s2.fuel === 1 && s2.cab.includes('marble') && s2.sp, `房主開電視、丟木柴進火爐、把彈珠放進櫃子、出現特別板材堆，客人那邊要一樣（${JSON.stringify(s2)}）`);
  // 客人把彈珠從櫃子拿出來；房主拿走特別板材堆的最後一片：兩邊都要跟著變
  await guest.evaluate(s => { G.hand = null; const f = FURN_BY_ID[s.cab]; openStore4(f); modalAct('take:marble'); closeModal(); }, s1);
  await page.evaluate(s => { G.hand = null; takeFromPile4(FURN_BY_ID[s.sp]); G.hand = null; }, s1);
  await sleep(1200);
  const s3 = { h: await page.evaluate(s => ((G.containers[s.cab] || {}).items || []).join(), s1), g: await guest.evaluate(s => ({ cab: ((G.containers[s.cab] || {}).items || []).join(), sp: !!FURN_BY_ID[s.sp], marble: G.inv.marble || 0 }), s1) };
  check(!s3.h.includes('marble') && s3.h === s3.g.cab && !s3.g.sp && s3.g.marble > 0, `客人從櫃子拿走的彈珠、房主拿完的特別板材堆，另一邊也要跟著變（櫃子裡原本可能就有東西）（${JSON.stringify(s3)}）`);
  // 朋友頭上的血量條、手上拿的東西：客人拿著平底鍋、血剩 37 → 房主看得到；客人揮平底鍋，房主那邊的手臂也揮
  await guest.evaluate(() => { G.inv.pan = 1; G.selId = 'pan'; G.p.hp = 37; invDirty = true; playerLv().lv = 6; });   // 人的 LV：朋友頭上是「名字 Lv 6」
  await page.waitForFunction(() => { const f = Net.friends()[0]; return f && f.hand === 'pan' && f.hp === 37 && f.lv === 6; }, null, { timeout: 5000 }).catch(() => {});
  await sleep(800);
  const hf = await page.evaluate(() => ({ f: Net.friends().map(f => ({ hand: f.hand, hp: f.hp, lv: f.lv })), r: Renderer.friends().map(r => ({ held: r.held, label: r.label })) }));
  check(hf.f[0] && hf.f[0].hand === 'pan' && hf.f[0].hp === 37 && hf.r[0] && hf.r[0].held === 'pan' && hf.r[0].label.endsWith('|8') && hf.f[0].lv === 6 && hf.r[0].label.includes('Lv 6'), `房主要看到客人手上的平底鍋、血量和頭上的 LV（${JSON.stringify(hf)}）`);
  await page.evaluate(() => Object.assign(G.p, { x: W4AX + 0.5, y: W4H - 3.6, face: -Math.PI / 2, pitch: -0.1 }));
  await guest.evaluate(() => { Object.assign(G.p, { x: W4AX + 0.5, y: W4H - 5.4, face: Math.PI / 2, pitch: 0, flash: false }); G.swingT = 1; G.swingId = 'pan'; });
  await sleep(250);
  await shot('2d-guest-holds-pan');
  // 送東西：客人看著房主按 E（點一下）送平底鍋；房主已經有平底鍋了就退回來；按住 E 給 5 枚硬幣
  await page.evaluate(() => { delete G.inv.pan; G.coins = 0; Object.assign(G.p, { x: W4AX + 0.5, y: W4H - 14, face: -Math.PI / 2 }); });   // 離早晨禮物遠一點
  await guest.evaluate(() => { Object.assign(G.p, { x: W4AX + 0.5, y: W4H - 15.1, face: Math.PI / 2, pitch: 0, hp: 100 }); G.coins = 12; G.inv.pan = 1; G.selId = 'pan'; });
  await guest.waitForFunction(() => Net.friends().some(f => f.ingame && Math.hypot(f.x - G.p.x, f.y - G.p.y) < 1.5), null, { timeout: 5000 }).catch(() => {});
  await guest.waitForFunction(() => { const t = getTarget(); return t && t.label.startsWith('送平底鍋給'); }, null, { timeout: 5000 }).catch(() => {});   // 朋友的位置、是不是在玩要等下一次對時
  const gt = await guest.evaluate(() => { const t = getTarget(); return t ? t.label : ''; });
  check(gt.startsWith('送平底鍋給'), `看著朋友時 E 要是「送平底鍋給…」（${gt}）`);
  await guest.evaluate(() => { const f = Net.friends()[0]; giveFriend(f, 'pan'); giveFriend(f, 'coin'); });
  await page.waitForFunction(() => G.inv.pan === 1 && G.coins === 5, null, { timeout: 5000 }).catch(() => {});
  const gv = { h: await page.evaluate(() => ({ pan: G.inv.pan || 0, coins: G.coins })), g: await guest.evaluate(() => ({ pan: G.inv.pan || 0, coins: G.coins })) };
  check(gv.h.pan === 1 && gv.h.coins === 5 && gv.g.pan === 0 && gv.g.coins === 7, `客人送平底鍋和 5 枚硬幣給房主（${JSON.stringify(gv)}）`);
  await guest.evaluate(() => { G.inv.pan = 1; giveFriend(Net.friends()[0], 'pan'); });
  await guest.waitForFunction(() => G.inv.pan === 1, null, { timeout: 5000 }).catch(() => {});
  check(await guest.evaluate(() => G.inv.pan === 1) && await page.evaluate(() => G.inv.pan === 1), '房主已經有平底鍋了，送過去的要退回來');
  await guest.evaluate(() => { G.selId = null; G.swingT = 0; invDirty = true; });
  // 怪物同步（netmon.js）：每隻怪物由離牠最近的人算，別人照著畫；打別人算的怪物、用手電筒照，傷害交給牠的主人
  const monIds = pg => pg.evaluate(() => G.enemies.filter(e => !e.dead && e.nid).map(e => e.nid).sort().join());
  await page.waitForFunction(() => G.enemies.every(e => e.nid), null, { timeout: 3000 }).catch(() => {});
  await sleep(1500);
  const st1 = await page.evaluate(() => G.enemies.filter(e => e.kind === 'staff').length), mh = await monIds(page), mg = await monIds(guest);
  check(st1 > 0 && mh === mg, `客人要看到房主那邊白天站著的店員，而且是同一批（房主 ${st1} 隻：${mh}；客人：${mg}）`);
  const MY = await page.evaluate(() => W4H - 22);
  await page.evaluate(() => Object.assign(G.p, { x: W4AX + 0.5, y: W4H - 3.5, face: -Math.PI / 2, flash: false }));
  await guest.evaluate(y => Object.assign(G.p, { x: W4AX + 0.5, y, face: Math.PI / 2, pitch: 0, inv: 999, flash: false }), MY);
  await sleep(400);
  // 房主生一隻黑影在客人旁邊：客人比房主近很多，要交給客人算
  const nid1 = await page.evaluate(y => { const e = spawnEnemy('shadow', { x: W4AX + 0.5, y: y + 2 }); e.spawn = 0; return NetMon.id(e); }, MY);
  await guest.waitForFunction(id => G.enemies.some(e => e.nid === id && !e.rm), nid1, { timeout: 6000 }).catch(() => {});
  await sleep(600);
  const g1 = await guest.evaluate(id => { const e = G.enemies.find(e => e.nid === id); return e && { mine: !e.rm, x: e.x, y: e.y }; }, nid1);
  const h1 = await page.evaluate(id => { const e = G.enemies.find(e => e.nid === id); return e && { rm: e.rm, x: e.x, y: e.y }; }, nid1);
  check(nid1 && g1 && g1.mine && h1 && h1.rm === gid, `房主生在客人旁邊的怪物要交給客人算（客人 ${JSON.stringify(g1)}、房主 ${JSON.stringify(h1)}）`);
  check(g1 && h1 && Math.hypot(g1.x - h1.x, g1.y - h1.y) < 1.2, `房主畫面上的怪物要在客人那邊的位置（差 ${g1 && h1 && Math.hypot(g1.x - h1.x, g1.y - h1.y).toFixed(2)} 格）`);
  // 房主用平底鍋打客人算的怪物：客人那邊扣血打倒，兩邊都不見；房主也算打倒了一隻
  const k0 = await page.evaluate(() => G.stats.dissolved);
  await page.evaluate(id => { const e = G.enemies.find(e => e.nid === id); if (e) hurtMonster(e, 50, 'pan'); }, nid1);
  await guest.waitForFunction(id => !G.enemies.some(e => e.nid === id), nid1, { timeout: 4000 }).catch(() => {});
  await page.waitForFunction(id => !G.enemies.some(e => e.nid === id), nid1, { timeout: 4000 }).catch(() => {});
  const gone = { g: await guest.evaluate(id => G.enemies.some(e => e.nid === id), nid1), h: await page.evaluate(id => G.enemies.some(e => e.nid === id), nid1), k: await page.evaluate(() => G.stats.dissolved) };
  check(!gone.g && !gone.h && gone.k === k0 + 1, `房主打客人算的怪物：要在客人那邊打倒，兩邊都不見，房主也算打倒一隻（${JSON.stringify({ ...gone, k0 })}）`);
  // 客人那邊的怪物被敲暈站著，房主走過去用手電筒照：客人那邊的血要一直掉
  const nid2 = await guest.evaluate(y => { const e = spawnEnemy('shadow', { x: W4AX + 0.5, y: y + 2.5 }); Object.assign(e, { spawn: 0, stunT: 60, hp: 50, maxHp: 50 }); return NetMon.id(e); }, MY);
  await page.evaluate(y => Object.assign(G.p, { x: W4AX + 0.5, y: y + 6, face: -Math.PI / 2, pitch: 0, flash: true, bat: 100 }), MY);
  await page.waitForFunction(id => G.enemies.some(e => e.nid === id && e.rm), nid2, { timeout: 4000 }).catch(() => {});
  const hp0 = await guest.evaluate(id => (G.enemies.find(e => e.nid === id) || {}).hp, nid2);
  await guest.waitForFunction(([id, h]) => { const e = G.enemies.find(e => e.nid === id); return e && e.hp < h - 0.5; }, [nid2, hp0], { timeout: 15000 }).catch(() => {});   // 電腦慢的時候 2.5 秒只跑幾幀，等到真的掉下來
  const hp1 = await guest.evaluate(id => { const e = G.enemies.find(e => e.nid === id); return e ? { hp: e.hp, mine: !e.rm } : null; }, nid2);
  check(hp1 && hp1.mine && hp1.hp < hp0 - 0.5, `房主的手電筒照著客人算的怪物，客人那邊的血要掉（${hp0} → ${JSON.stringify(hp1)}）`);
  await shot('2c-host-lights-guest-monster');
  await guest.evaluate(id => { const e = G.enemies.find(e => e.nid === id); if (e) e.dead = true; G.p.inv = 0; }, nid2);
  await page.evaluate(() => { G.p.flash = false; });
  // 房主天黑 → 客人跟著天黑
  await page.evaluate(() => { G.t = DAY_LEN - 0.05; });
  await guest.waitForFunction(() => G.phase === 'night' && G.day === 2, null, { timeout: 20000 });
  // 客人倒下：不會卡在結束畫面，等天亮
  await guest.evaluate(() => gameOver());
  await sleep(600);
  const dn = await guest.evaluate(() => ({ mode, over: !document.getElementById('gameover').classList.contains('hidden'), down: !document.getElementById('netDown').classList.contains('hidden'), text: document.getElementById('netDownText').textContent }));
  check(dn.mode === 'down' && !dn.over && dn.down && dn.text.includes('天亮'), `客人倒下要顯示「天亮時會醒來」、不是結束畫面（${JSON.stringify(dn)}）`);
  await gshot('4-guest-down');
  // 房主走到倒下的客人旁邊按住 E：把他扶起來（在原地起來）；再倒下一次，接著測天亮時醒來
  const gpos = await guest.evaluate(() => ({ x: G.p.x, y: G.p.y }));
  await page.waitForFunction(() => Net.friends().some(f => f.down), null, { timeout: 5000 }).catch(() => {});
  await page.evaluate(g => Object.assign(G.p, { x: g.x, y: g.y + 1, face: -Math.PI / 2, pitch: 0.3 }), gpos);
  await page.waitForFunction(() => Net.friends().some(f => f.down && Math.hypot(f.x - G.p.x, f.y - G.p.y) < 1.5), null, { timeout: 5000 }).catch(() => {});
  const rt = await page.evaluate(() => { const t = getTarget(); return t ? { label: t.label, hold: t.hold } : null; });
  check(rt && rt.label.startsWith('扶') && rt.hold > 1, `朋友倒下了，走到旁邊 E 要是「扶…起來」（按住）（${JSON.stringify(rt)}）`);
  await page.evaluate(() => reviveFriend(Net.friends().find(f => f.down)));
  await guest.waitForFunction(() => mode === 'play', null, { timeout: 5000 }).catch(() => {});
  const rv = await guest.evaluate(g => ({ mode, hp: G.p.hp, moved: Math.hypot(G.p.x - g.x, G.p.y - g.y), big: document.getElementById('bigText').textContent }), gpos);
  check(rv.mode === 'play' && rv.hp === 40 && rv.moved < 0.5 && rv.big.includes('扶起來'), `朋友把客人扶起來：在原地醒來、血 40（${JSON.stringify(rv)}）`);
  // 設計師第六次紙條：晚上有人倒下，今晚多 10 秒
  const nt0 = await page.evaluate(() => { G.t = 80; return G.phase; });
  await guest.evaluate(() => gameOver());
  await guest.waitForFunction(() => mode === 'down', null, { timeout: 5000 }).catch(() => {});
  await page.waitForFunction(() => Net.friends().some(f => f.down), null, { timeout: 5000 }).catch(() => check(false, '房主要看到客人倒下了'));
  await page.waitForFunction(() => G.t < 79, null, { timeout: 5000 }).catch(() => {});
  const nt1 = await page.evaluate(() => G.t);
  check(nt0 === 'night' && nt1 < 76 && nt1 > 68, `晚上有人倒下，今晚要多 10 秒（房主的時間從 80 退到 ${nt1.toFixed(1)}）`);
  // 房主天亮 → 客人在第 3 天醒過來
  await page.evaluate(() => { G.t = NIGHT_LEN - 0.05; });
  await guest.waitForFunction(() => G.phase === 'day' && G.day === 3 && mode === 'play', null, { timeout: 20000 }).catch(() => {});
  const up = await guest.evaluate(() => ({ mode, day: G.day, phase: G.phase, hp: G.p.hp, down: !document.getElementById('netDown').classList.contains('hidden'), ok: walkable(G.p.x, G.p.y) }));
  check(up.mode === 'play' && up.day === 3 && up.phase === 'day' && up.hp > 0 && !up.down && up.ok, `天亮了客人要醒過來（${JSON.stringify(up)}）`);
  check(await guest.evaluate(s => localStorage.getItem('home99_save_v1') === s, SAVE), '客人自己的存檔不能被改掉');
  // 暫停同步：房主暫停 → 客人也進暫停畫面（寫著是誰暫停的），兩邊的時間都停住
  const hostName = await page.evaluate(() => Net.name);
  const pzState = pg => pg.evaluate(() => ({ mode, t: G.t, shown: !document.getElementById('pause').classList.contains('hidden'),
    who: document.getElementById('pauseWho').classList.contains('hidden') ? '' : document.getElementById('pauseWho').textContent }));
  await page.evaluate(() => pauseGame());
  await guest.waitForFunction(() => mode === 'pause', null, { timeout: 5000 }).catch(() => {});
  await sleep(700);   // 客人暫停後還會收到房主最後一次對時（時間跳到房主停住的那一刻），等它到了再記
  const pz1 = await pzState(guest), pz1h = await pzState(page);
  check(pz1.mode === 'pause' && pz1.shown && pz1.who.includes(`${hostName}暫停了`), `房主暫停時客人也要進暫停畫面、寫著是誰暫停的（${JSON.stringify(pz1)}）`);
  check(pz1h.who.includes('你暫停了'), `房主自己的暫停畫面要寫「你暫停了」（${JSON.stringify(pz1h)}）`);
  await sleep(1500);
  const pz2 = await pzState(guest), pz2h = await pzState(page);
  check(Math.abs(pz2.t - pz1.t) < 0.1 && Math.abs(pz2h.t - pz1h.t) < 0.1, `暫停時房主和客人的時間都要停住（客人 ${pz1.t.toFixed(2)}→${pz2.t.toFixed(2)}、房主 ${pz1h.t.toFixed(2)}→${pz2h.t.toFixed(2)}）`);
  await gshot('4b-guest-paused-by-host');
  // 客人按「繼續」→ 兩邊一起繼續，房主那邊跳「小明按了繼續」
  await guest.click('#btnResume');
  await page.waitForFunction(() => mode === 'play', null, { timeout: 5000 }).catch(() => {});
  const rs1 = await page.evaluate(() => ({ mode, pause: !document.getElementById('pause').classList.contains('hidden'), toast: document.getElementById('toasts').textContent }));
  const rs1g = await guest.evaluate(() => mode);
  check(rs1.mode === 'play' && !rs1.pause && rs1g === 'play', `客人按「繼續」，房主和客人要一起繼續（房主 ${rs1.mode}、客人 ${rs1g}）`);
  check(rs1.toast.includes('小明按了繼續'), `房主要看到「小明按了繼續」（${rs1.toast.slice(-60)}）`);
  // 客人暫停 → 房主也暫停、寫「小明暫停了」；房主按 Esc 繼續 → 客人也繼續
  await guest.evaluate(() => pauseGame());
  await page.waitForFunction(() => mode === 'pause', null, { timeout: 5000 }).catch(() => {});
  const pz3 = await pzState(page);
  check(pz3.mode === 'pause' && pz3.who.includes('小明暫停了'), `客人暫停時房主也要暫停、寫「小明暫停了」（${JSON.stringify(pz3)}）`);
  await shot('4c-host-paused-by-guest');
  await page.keyboard.press('Escape');
  await guest.waitForFunction(() => mode === 'play', null, { timeout: 5000 }).catch(() => {});
  check(await page.evaluate(() => mode) === 'play' && await guest.evaluate(() => mode) === 'play', '房主按 Esc 繼續，客人也要一起繼續');
  // 開書包的視窗不算暫停：房主開書包，客人照樣在玩；客人這時暫停，房主的書包不會被關掉，關掉書包才進暫停畫面
  await page.evaluate(() => openBag4());
  await sleep(800);
  check(await guest.evaluate(() => mode) === 'play', '房主開書包的視窗時，客人不能被拉進暫停畫面');
  await guest.evaluate(() => pauseGame());
  await sleep(800);
  check(await page.evaluate(() => mode) === 'modal', '房主開著書包時，客人暫停不能把書包關掉');
  await page.evaluate(() => closeModal());
  await page.waitForFunction(() => mode === 'pause', null, { timeout: 5000 }).catch(() => {});
  check(await page.evaluate(() => mode) === 'pause', '房主關掉書包之後要進暫停畫面（客人暫停了）');
  await page.evaluate(() => resumeGame());
  await guest.waitForFunction(() => mode === 'play', null, { timeout: 5000 }).catch(() => {});
  check(await guest.evaluate(() => mode) === 'play', '房主按繼續，客人也要一起繼續');
  // 客人離開房間：回主選單，自己的存檔還在；房主看到客人離開了、他的人物馬上不見；客人是暫停的人，房主的暫停畫面改寫「小明離開了」
  await guest.evaluate(() => pauseGame());
  check(await guest.evaluate(() => document.getElementById('btnQuit').textContent.includes('離開房間') && !document.getElementById('pauseNet').classList.contains('hidden')), '客人的暫停選單要寫「離開房間」和房間資訊');
  await page.waitForFunction(() => mode === 'pause', null, { timeout: 5000 }).catch(() => {});
  await page.evaluate(() => { window.__leftAt = 0; Net.on('@leave', () => { window.__leftAt = Date.now(); }); });
  const quitAt = await guest.evaluate(() => Date.now());
  await guest.click('#btnQuit');
  await guest.waitForFunction(() => mode === 'title' && !Net.active);
  await page.waitForFunction(() => Net.friends().length === 0 && Net.roster().length === 1, null, { timeout: 5000 }).catch(() => check(false, '客人離開後房主的房間裡要只剩自己'));
  await page.waitForFunction(() => !Renderer.friends().some(r => r.visible), null, { timeout: 3000 }).catch(() => {});
  const lv = await page.evaluate(() => ({ at: window.__leftAt, vis: Renderer.friends().filter(r => r.visible).length, mode,
    who: document.getElementById('pauseWho').classList.contains('hidden') ? '' : document.getElementById('pauseWho').textContent }));
  check(lv.at > 0 && lv.at - quitAt < 2000, `客人按「離開房間」，房主那邊要馬上知道（${lv.at ? lv.at - quitAt : '沒收到'} 毫秒）`);
  check(lv.vis === 0, '客人離開房間後，房主的畫面上不能再有他的人物');
  check(lv.mode === 'pause' && lv.who.includes('小明離開了'), `暫停的客人離開了，房主還在暫停畫面、要寫「小明離開了」（${JSON.stringify(lv)}）`);
  await shot('4d-host-pauser-left');
  const tt = await guest.evaluate(() => ({ cont: !document.getElementById('btnContinue').disabled, info: document.getElementById('saveInfo').textContent }));
  check(tt.cont && tt.info.includes('第 3 天'), `離開房間後客人自己的存檔要還在（${tt.info}）`);
  // 房主回主選單（房間還開著）→ 客人再加入，在朋友的畫面等 → 房主開新遊戲（第一世界）→ 客人跟著進去
  await page.evaluate(() => pauseGame());
  await page.click('#btnQuit');
  await page.waitForFunction(() => mode === 'title' && Net.isHost && !document.getElementById('netNote').classList.contains('hidden'));
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));   // 等房主畫好主選單（沒有 GPU 時第一次畫要編譯很久，這時回不了「有人要加入」）
  await guest.click('#btnFriends');
  check(await guest.evaluate(c => document.getElementById('fCode').value === c, code), '再打開朋友的畫面時，代碼要記得上一次的');
  await guest.click('#fJoin');
  await guest.waitForFunction(() => Net.guest && !document.getElementById('fWait').classList.contains('hidden'), null, { timeout: 10000 });
  await gshot('5-guest-lobby');
  await page.click('#btnFriends');
  await page.waitForFunction(() => document.querySelectorAll('#fRoster li').length === 2);
  await page.click('#fStartNew');
  await page.click('#worldPick .worldbtn.w1');
  await page.click('#lenPick [data-act="len:0:1"]'); await page.click('#lenPick [data-act="len:1:1"]'); await page.click('#lenPick [data-act="len:1:1"]');   // 房主設白天 3 分鐘、晚上 3 分 30 秒
  await page.click('#diffPick .diffbtn.easy');
  await guest.waitForFunction(() => mode === 'play' && curWorld === 1, null, { timeout: 30000 }).catch(() => {});
  const gl = await guest.evaluate(() => [DAY_LEN, NIGHT_LEN].join());
  check(gl === '180,210', `客人的白天和晚上多長要照房主設定的（${gl}）`);
  const w1 = await guest.evaluate(() => ({ mode, world: curWorld, day: G.day, diff: G.diff, ready: Net.ready }));
  check(w1.mode === 'play' && w1.world === 1 && w1.day === 1 && w1.diff === 'easy' && w1.ready, `房主開新遊戲時，在主選單等的客人要跟著進去（${JSON.stringify(w1)}）`);
  await sleep(1200);
  await gshot('6-guest-w1');
  // 第一世界的房子也一樣：房主在離自己很遠的房間生一隻黑影，客人站在那裡，要交給客人算，房主畫面上也看得到
  const far = await page.evaluate(() => { const at = findSpawn(12); return at && { x: at.x, y: at.y }; });
  if (far) {
    await guest.evaluate(at => Object.assign(G.p, { x: at.x, y: at.y + 0.6, inv: 999 }), far);
    await sleep(500);
    const nid3 = await page.evaluate(at => { const e = spawnEnemy('shadow', at); e.spawn = 0; return NetMon.id(e); }, far);
    await guest.waitForFunction(id => G.enemies.some(e => e.nid === id && !e.rm), nid3, { timeout: 6000 }).catch(() => {});
    const w1m = { g: await guest.evaluate(id => G.enemies.some(e => e.nid === id && !e.rm), nid3), h: await page.evaluate(id => (G.enemies.find(e => e.nid === id) || {}).rm || '', nid3) };
    check(w1m.g && w1m.h === await guest.evaluate(() => Net.myId), `第一世界：房主生在客人旁邊的黑影要交給客人算（${JSON.stringify(w1m)}）`);
    await guest.evaluate(() => { G.p.inv = 0; });
  } else check(false, '第一世界找不到離房主很遠的地方');
  // 設計師第六次紙條：第一到第三世界的東西全部同步（門、燈座的燈泡、櫃子、地上的東西、停電、寶箱）
  await guest.waitForFunction(() => !NetShare.waiting, null, { timeout: 15000 }).catch(() => {});
  await sleep(900);
  const shd = await page.evaluate(() => {
    const di = DOORS.findIndex(d => !d.front && !d.closed), s = G.sockets.find(o => !o.bulb), cid = Object.keys(G.containers)[0];
    setDoor(DOORS[di], true); s.bulb = 5; G.containers[cid].items = ['battery', 'candle'];
    // 放在離大家很遠的地方（放在腳邊會被自己馬上撿走）
    let far = null, fd = 0;
    for (let y = 1; y < MAP_H - 1; y++) for (let x = 1; x < MAP_W - 1; x++) if (walkable(x + 0.5, y + 0.5)) { const dd = Math.min(Math.hypot(x + 0.5 - G.p.x, y + 0.5 - G.p.y), ...Net.friends().map(f => Math.hypot(x + 0.5 - f.x, y + 0.5 - f.y))); if (dd > fd) { fd = dd; far = [x + 0.5, y + 0.5]; } }
    const pk = { x: far[0], y: far[1], id: 'battery', n: 2, keep: 1, t: 0 }; G.pickups.push(pk);
    G.power = false; G.chests.tchest1 = true; syncTchests();
    return { di, sid: s.id, cid };
  });
  await guest.waitForFunction(h => DOORS[h.di].closed && G.sockets.find(o => o.id === h.sid).bulb === 5 && !G.power, shd, { timeout: 8000 }).catch(() => {});
  const gsh = await guest.evaluate(h => {
    const pk = G.pickups.find(p => p.id === 'battery' && p.n === 2 && p.keep);
    const r = { door: !!DOORS[h.di].closed, bulb: G.sockets.find(o => o.id === h.sid).bulb, cont: G.containers[h.cid].items.join(), pk: !!pk, power: G.power, chest: !!G.chests.tchest1 };
    // 客人改回去：開門、拿走燈泡、撿走地上的東西、重啟電源
    setDoor(DOORS[h.di], false); G.sockets.find(o => o.id === h.sid).bulb = 0; if (pk) G.pickups.splice(G.pickups.indexOf(pk), 1); G.power = true; G.containers[h.cid].items = ['candle'];
    return r;
  }, shd);
  check(gsh.door && gsh.bulb === 5 && gsh.cont === 'battery,candle' && gsh.pk && gsh.power === false && gsh.chest, `房主關的門、裝的燈泡、櫃子裡的東西、掉在地上的東西、停電、開過的寶箱，客人那邊都要一樣（${JSON.stringify(gsh)}）`);
  await page.waitForFunction(h => !DOORS[h.di].closed && !G.sockets.find(o => o.id === h.sid).bulb && G.power, shd, { timeout: 8000 }).catch(() => {});
  const hsh = await page.evaluate(h => ({ door: !!DOORS[h.di].closed, bulb: G.sockets.find(o => o.id === h.sid).bulb, cont: G.containers[h.cid].items.join(), pk: G.pickups.some(p => p.id === 'battery' && p.n === 2 && p.keep), power: G.power }), shd);
  check(!hsh.door && !hsh.bulb && hsh.cont === 'candle' && !hsh.pk && hsh.power === true, `客人開的門、拿走的燈泡、撿走的東西、重啟的電源，房主那邊也要一樣（${JSON.stringify(hsh)}）`);
  // 設計師第六次紙條：一起玩的人之間的排行榜（生存最久、錢最多、撐過最多夜、總和）
  await page.evaluate(() => addCoins(7));
  await guest.waitForFunction(() => NetRank.board().some(r => !r.me && r.c >= 7), null, { timeout: 8000 }).catch(() => {});
  const rk = await guest.evaluate(() => {
    const b = NetRank.board(), me = b.find(r => r.me), fr = b.find(r => !r.me);
    NetRank.open('title'); document.querySelector('#rankTabs button[data-t="c"]').click();
    const rows = [...document.querySelectorAll('#rankList .rank-row')].map(e => e.textContent);
    document.getElementById('rank').classList.add('hidden');   // 遊戲中打開的：直接關掉，不回主選單
    return { n: b.length, frC: fr && fr.c, frRank: fr && fr.rc, meRank: me && me.rc, meA: me && me.a, rows, saved: (localStorage.getItem('home99_rank_v1') || '').length };
  });
  check(rk.n === 2 && rk.frC >= 7 && rk.frRank === 1 && rk.meRank === 2 && rk.meA > 1 && rk.rows.length === 2 && rk.rows[0].includes('🥇') && rk.rows[1].includes('（你）'), `排行榜：房主賺了 7 枚硬幣，客人那邊「錢最多」房主要第一、自己第二，活著的時間有在算（${JSON.stringify(rk)}）`);
  // 房主倒下：不是結束畫面、大家不用重來，時間照樣走；客人把房主扶起來
  const ht0 = await page.evaluate(() => { G.p.inv = 0; gameOver(); return { mode, over: !document.getElementById('gameover').classList.contains('hidden'), t: G.t }; });
  await guest.waitForFunction(() => Net.friends().some(f => f.down), null, { timeout: 5000 }).catch(() => {});
  await sleep(1200);
  const ht1 = await page.evaluate(() => ({ mode, t: G.t, text: document.getElementById('netDownText').textContent }));
  const gh = await guest.evaluate(() => { const f = Net.friends().find(x => x.down); if (f) reviveFriend(f); return { saw: !!f, mode, t: G.t }; });
  await page.waitForFunction(() => mode === 'play', null, { timeout: 5000 }).catch(() => {});
  const ht2 = await page.evaluate(() => ({ mode, hp: G.p.hp }));
  check(ht0.mode === 'down' && !ht0.over && ht1.mode === 'down' && ht1.t > ht0.t + 0.1 && gh.saw && gh.mode === 'play' && ht2.mode === 'play' && ht2.hp === 40, `房主倒下不是結束畫面、時間照樣走，客人可以把房主扶起來（${JSON.stringify({ ht0, ht1, gh, ht2 })}）`);
  // 房主關掉房間：客人回到主選單，有提示
  await page.evaluate(() => Net.leave());
  await guest.waitForFunction(() => mode === 'title' && !Net.active, null, { timeout: 15000 }).catch(() => {});
  const bye = await guest.evaluate(() => ({ mode, note: document.getElementById('netNote').textContent }));
  check(bye.mode === 'title' && bye.note.includes('房主'), `房主關掉房間時，客人要回到主選單並看到提示（${JSON.stringify(bye)}）`);
  // 客人直接關掉分頁（App）：pagehide 送「掰掰」，房主馬上拿掉他的人物、跳「離開了」，不用等 15 秒斷線
  const code2 = await page.evaluate(() => Net.host());
  await guest.click('#btnFriends');
  await guest.fill('#fCode', code2);
  await guest.click('#fJoin');
  await guest.waitForFunction(() => mode === 'play' && Net.ready, null, { timeout: 30000 }).catch(() => {});
  await page.waitForFunction(() => Renderer.friends().some(r => r.visible), null, { timeout: 10000 }).catch(() => check(false, '再加入之後房主要看得到客人'));
  const closeAt = Date.now();
  await guest.close();
  await page.waitForFunction(() => Net.roster().length === 1 && !Renderer.friends().some(r => r.visible), null, { timeout: 5000 }).catch(() => {});
  const cl = await page.evaluate(() => ({ roster: Net.roster().length, vis: Renderer.friends().filter(r => r.visible).length, toast: document.getElementById('toasts').textContent }));
  check(cl.roster === 1 && cl.vis === 0 && Date.now() - closeAt < 6000, `客人關掉分頁，房主要馬上拿掉他的人物（${JSON.stringify(cl)}）`);
  check(cl.toast.includes('小明 離開了'), `客人關掉分頁，房主要看到「小明 離開了」（${cl.toast.slice(-60)}）`);
});

await scenario('net5', '跟朋友一起玩第五世界（?nettest）：客人進到房主的草原、砍倒的樹、砍樹（樹倒了掉的方塊和木柴）、樹上的東西拿走、放方塊和拿方塊、沐浴球冒泡和洗出來的東西、閃電、記憶的光點、早上長回來的樹，兩邊都一樣', { limit: 240000, viewport: { width: 640, height: 400 } }, async ({ page, ctx, check }) => {   // 兩個分頁都畫小一點：無頭瀏覽器的分頁共用一個軟體算繪，草原很重，畫大張兩邊都會卡到斷線
  const guest = await ctx.newPage();
  guest.on('pageerror', e => check(false, '客人的分頁 JS 錯誤：' + e.message));
  guest.on('console', m => { if (m.type() === 'error' && !m.text().startsWith('Failed to load resource')) check(false, '客人的分頁 console 錯誤：' + m.text()); });
  const slowHost = await slowable(page);
  await guest.goto(BASE + '?nettest', { waitUntil: 'load' });
  await guest.evaluate(() => { localStorage.removeItem('home99_save_v1'); localStorage.removeItem('home99_progress_v1'); });
  await titleReady(guest);
  await page.goto(BASE + 'test.html?world=5&kit=1&nettest', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play' && curWorld === 5, null, { timeout: 60000 });
  // 房主先砍倒一棵樹（客人加入時要拿到）
  const first = await page.evaluate(() => { G.t = 60; const f = FURN.find(o => o.type === 'tree5' && !o.cut); fellTree5(f, true); return f.id; });
  await page.evaluate(() => pauseGame());
  await page.click('#btnPauseFriends');
  await page.click('#fHost');
  await page.waitForFunction(() => /^[A-Z2-9]{4}$/.test(document.getElementById('fRoomCode').textContent), null, { timeout: 10000 });
  const code = await page.evaluate(() => document.getElementById('fRoomCode').textContent);
  await page.click('#fResume');
  await slowHost(true);
  await guest.click('#btnFriends');
  await guest.fill('#fName', '小華');
  await guest.fill('#fCode', code);
  await guest.evaluate(() => { window.__left = []; Net.on('@close', d => window.__left.push({ why: d && d.why, t: Math.round(performance.now()), w: curWorld })); });
  await guest.click('#fJoin');
  await guest.waitForFunction(() => (mode === 'play' || mode === 'pause') && curWorld === 5 && Net.ready, null, { timeout: 90000 });
  await page.evaluate(() => { if (mode === 'pause') resumeGame(); });
  await guest.waitForFunction(() => mode === 'play', null, { timeout: 30000 }).catch(() => {});
  // 兩邊都看得到對方在第五世界裡、客人拿到房主的整片草原（砍倒的樹）才開始（電腦很忙時要等比較久）
  await page.waitForFunction(() => Net.friends().some(f => f.ingame && f.world === 5), null, { timeout: 30000 }).catch(() => {});
  await guest.waitForFunction(() => Net.friends().some(f => f.ingame && f.world === 5), null, { timeout: 30000 }).catch(() => {});
  await guest.waitForFunction(id => curWorld === 5 && FURN_BY_ID[id] && FURN_BY_ID[id].cut, first, { timeout: 40000 }).catch(() => {});
  await slowHost(false);
  const g0 = await guest.evaluate(id => ({ world: curWorld, cut: !!(FURN_BY_ID[id] && FURN_BY_ID[id].cut), grown: G.pickups.filter(p => p.s).length, left: window.__left, mode }), first);
  const h0 = await page.evaluate(() => G.pickups.filter(p => p.s).length);
  check(g0.world === 5 && g0.cut, `客人要進到房主的草原、房主之前砍倒的樹也是倒的（${JSON.stringify(g0)}）`);
  check(g0.grown === h0 && h0 > 30, `樹上和花上的東西要跟房主一樣（房主 ${h0}、客人 ${g0.grown}）`);
  // 房主砍樹：客人那邊也倒、掉的板子和木柴一樣
  const fell = await page.evaluate(() => {
    const f = FURN.find(o => o.type === 'tree5' && !o.cut);
    for (let i = 0; i < 3; i++) chop5(f);
    return { id: f.id, loose: G.pickups.filter(p => p.id === 'blk1').map(p => p.uid).slice(-1), wood: G.pickups.filter(p => p.id === 'wood').map(p => p.uid).pop() };
  });
  await guest.waitForFunction(d => FURN_BY_ID[d.id] && FURN_BY_ID[d.id].cut && d.loose.every(u => G.pickups.some(l => l.uid === u)), fell, { timeout: 15000 }).catch(() => {});
  const g1 = await guest.evaluate(d => ({ cut: !!FURN_BY_ID[d.id].cut, solid: solid[FURN_BY_ID[d.id].y][FURN_BY_ID[d.id].x], loose: d.loose.length === 1 && d.loose.every(u => G.pickups.some(l => l.uid === u)), wood: G.pickups.some(p => p.uid === d.wood) }), fell);
  check(g1.cut && !g1.solid && g1.loose && g1.wood, `房主砍倒樹，客人那邊也要倒、掉一樣的方塊和木柴（${JSON.stringify(g1)}）`);
  // 客人拿走樹上的東西：房主那邊也不見
  const took = await guest.evaluate(() => { const pk = G.pickups.find(p => p.s); const uid = pk.uid; while (bagUsed() >= BAG_SLOTS) delete G.inv[invList()[0]]; takePickup4(pk); return uid; });
  await page.waitForFunction(u => !G.pickups.some(p => p.uid === u), took, { timeout: 15000 }).catch(() => check(false, '客人摘走樹上的東西，房主那邊也要不見'));
  // 房主放方塊、客人拿走一個：兩邊都一樣
  const cube = await page.evaluate(() => { for (const [x, y, z] of [[45, 45, 0], [45, 45, 1], [46, 45, 0]]) { setVox5(x, y, z, 1); net4('vox', { x, y, z, tier: 1, hp: 40 }); } return voxList5().length; });
  await guest.waitForFunction(n => voxList5().length === n, cube, { timeout: 15000 }).catch(() => {});
  const g2 = await guest.evaluate(() => { const n = voxList5().length, wall = isWall(45, 45); G.hand = null; delete G.inv[invList()[0]]; takeBlock5({ x: 46, y: 45, z: 0 }); return { n, wall, got: G.inv.blk1 || 0 }; });
  await page.waitForFunction(() => !voxAt5(46, 45, 0), null, { timeout: 15000 }).catch(() => {});
  const h2 = await page.evaluate(() => ({ left: voxList5().length, gone: !voxAt5(46, 45, 0) }));
  check(cube === 3 && g2.n === 3 && g2.wall && g2.got >= 1 && h2.gone && h2.left === 2, `房主放的方塊客人那邊也要有、客人拿走的房主那邊也要不見（${JSON.stringify({ cube, g2, h2 })}）`);
  // 寵物：裝備的寵物朋友也看得到（兩邊都是），騎著的那一隻不會多畫一隻；換掉、走遠了就不見；節日限定的寵物也看得到
  await page.evaluate(() => { Object.assign(G.p, { x: 40.5, y: 44.5, face: 0, pitch: -0.1 }); pets5().eq = ['fox', 'deer']; });
  await guest.evaluate(() => { Object.assign(G.p, { x: 45.5, y: 44.5, face: Math.PI, pitch: -0.1 }); pets5().eq = ['whale']; holProg().pet = 'lion'; });
  const seePets = (pg, ks) => pg.waitForFunction(ks => pets5Info().friends.map(o => o.k).sort().join() === ks, ks, { timeout: 60000 }).then(() => true).catch(() => false);   // 第一次畫這幾種寵物要準備材質，沒有 GPU 會卡二十幾秒
  const pv = { host: await seePets(page, 'whale'), guest: await seePets(guest, 'deer,fox') };
  await sleep(1500);
  const near = await guest.evaluate(() => { const f = Net.friends()[0]; return pets5Info().friends.map(o => +Math.hypot(o.x - f.x, o.y - f.y).toFixed(1)); });
  const hol = await page.waitForFunction(() => holiday3dInfo().actors.friends.some(f => f.pet === 'lion') && holiday3dInfo().actors.built.includes('pet_lion'), null, { timeout: 10000 }).then(() => true).catch(() => false);
  check(pv.host && pv.guest && near.length === 2 && near.every(d => d > 0.5 && d < 4), `一起玩的朋友要看得到你裝備的寵物，跟在你旁邊（${JSON.stringify({ pv, near, h: await page.evaluate(() => pets5Info().friends), g: await guest.evaluate(() => pets5Info().friends) })}）`);
  check(hol, '朋友的節日限定寵物也要看得到');
  await page.screenshot({ path: path.join(OUT, 'net5-pets-host.png') }); await guest.screenshot({ path: path.join(OUT, 'net5-pets-guest.png') });
  await page.evaluate(() => { G.mount = { src: 'p5', k: 'deer', air: 30, vy: 0, up: false }; });
  const rideOk = await seePets(guest, 'fox') && await guest.waitForFunction(() => mounts3dInfo().some(m => m.k === 'deer' && m.ride), null, { timeout: 8000 }).then(() => true).catch(() => false);
  await page.evaluate(() => { G.mount = null; pets5().eq = []; });
  const gone = await seePets(guest, '');
  check(rideOk && gone, `朋友騎上寵物時只畫騎著的那一隻，收起來就不見（${JSON.stringify({ rideOk, gone })}）`);
  await guest.evaluate(() => { pets5().eq = []; holProg().pet = ''; });
  // 沐浴球：房主丟進水裡，客人看到冒泡、洗出來的東西也看得到
  const bath = await page.evaluate(() => {
    for (const k of W5MAP.water) { const [x, y] = k.split(',').map(Number); if (walkable(x + 0.5, y + 1.5)) { Object.assign(G.p, { x: x + 0.5, y: y + 1.5, face: -Math.PI / 2 }); break; } }
    const out = [];
    for (let i = 0; i < 5 && !out.length; i++) {   // 洗出來的全是硬幣（直接進錢包，不會掉在岸邊）就再丟一顆
      G.inv.bathbomb = 1; G.selId = 'bathbomb'; useSelected();
      const n0 = G.pickups.length; updateBath5(2.1);
      out.push(...G.pickups.slice(n0).map(p => p.uid));
    }
    return out;
  });
  await guest.waitForFunction(u => u.every(x => G.pickups.some(p => p.uid === x)), bath, { timeout: 15000 }).catch(() => {});
  const g3 = await guest.evaluate(u => ({ items: u.filter(x => G.pickups.some(p => p.uid === x)).length }), bath);
  check(bath.length >= 1 && g3.items === bath.length, `房主用沐浴球洗出來的東西，客人那邊也要有（洗出 ${bath.length}、客人看到 ${g3.items}）`);
  // 閃電（房主決定）、記憶的光點（算記憶洩漏源的人放出來）
  await page.evaluate(() => { G.force5 = ['storm']; G.ev.boltT = 0; updateWeather5(0.016); });
  await guest.waitForFunction(() => G.flash5 > 0 || !!G.bolt5, null, { timeout: 15000, polling: 50 }).catch(() => check(false, '房主那邊打雷，客人那邊也要閃電'));
  await page.evaluate(() => { const e = spawnEnemy('leak', { x: 40.5, y: 18.5 }); e.spawn = 0; e.cd = 0; updateLeak5(e, 0.05); });
  await guest.waitForFunction(() => (G.motes5 || []).length > 0, null, { timeout: 15000, polling: 50 }).catch(() => check(false, '記憶洩漏源放出的光點，客人那邊也要有'));
  // 早上長回來的樹：房主算好，送給客人
  const regrow = await page.evaluate(id => { const f = FURN_BY_ID[id]; f.cut = G.day - 2; Object.assign(G.p, { x: 40.5, y: 40.5 }); regrow5(); net4Day(); return !f.cut; }, first);
  check(regrow, '房主那邊的樹要長回來');
  await guest.waitForFunction(id => !FURN_BY_ID[id].cut && solid[FURN_BY_ID[id].y][FURN_BY_ID[id].x], first, { timeout: 15000 }).catch(() => check(false, '房主那邊長回來的樹，客人那邊也要長回來'));
  await guest.close();
});

await scenario('test', '測試版頁面（test.html）：所有世界都開著、圖鑑沒有問號、新遊戲可以從第 6 夜開始、不存檔也不碰正式版的進度；test.html 要跟 index.html 同步', {}, async ({ page, shot, check }) => {
  // test.html 是 tools/make-test.mjs 從 index.html 產生的，改了 index.html 要重新產生
  const { makeTest } = await import('./make-test.mjs');
  check(makeTest(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8')) === fs.readFileSync(path.join(ROOT, 'test.html'), 'utf8'), 'test.html 跟 index.html 不同步：請跑 node tools/make-test.mjs');
  await page.goto(BASE + 'test.html', { waitUntil: 'load' });
  await page.waitForSelector('#btnNew');
  // 先放一份正式版的存檔和進度（第一世界第 3 天、第二世界沒解鎖），測試版不可以動到它們
  await page.evaluate(() => {
    localStorage.setItem('home99_save_v1', JSON.stringify({ v: 1, day: 3, diff: 'easy', world: 1, p: { x: 19.5, y: 23, hp: 100, san: 100, hunger: 100, bat: 100, flashLv: 1 }, inv: { bulb1: 1 }, sockets: [], lamps: [], containers: {}, stats: { searched: 0, dissolved: 0, bestTier: 1 } }));
    localStorage.setItem('home99_progress_v1', JSON.stringify({ w2: false }));
  });
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('#btnNew');
  const t = await page.evaluate(() => ({ test: TEST_MODE, title: document.title.includes('測試版'), w2: w2Unlocked(), w3: w3Unlocked(), noContinue: document.getElementById('btnContinue').disabled, badge: !document.getElementById('testBadge').classList.contains('hidden'), transfer: !document.getElementById('btnTransfer').classList.contains('hidden'), seen: seenSet().size === BESTIARY.length }));
  check(Object.values(t).every(Boolean), `測試版要全部解鎖、圖鑑全部見過、沒有繼續遊戲、有存檔轉移（第十次紙條）（${JSON.stringify(t)}）`);
  await shot('1-title');
  await page.click('#btnNew');
  check(await page.evaluate(() => [...document.querySelectorAll('#worldPick .worldbtn')].every(b => !b.disabled)), '測試版三個世界都要能選');
  await page.click('#worldPick .worldbtn.w3');
  check(await page.evaluate(() => !document.getElementById('testOpts').classList.contains('hidden') && document.querySelectorAll('#testNight option').length === 12), '選難度的畫面要有「從第幾夜開始」的選項（1～12）');
  await page.selectOption('#testNight', '6');
  await page.check('#testKit');
  await shot('2-diff');
  await page.click('#diffPick .diffbtn.normal');
  await page.waitForFunction(() => mode === 'play');
  await sleep(1500);
  // 從第 6 夜開始、帶齊裝備；存檔、標成見過、解鎖都不可以寫進 localStorage
  const g = await page.evaluate(() => { saveGame(); markSeen('tall'); unlockW3(); return { world: curWorld, day: G.day, pan: !!G.inv.pan, dusk: G.t > DAY_LEN - 10, save: JSON.parse(localStorage.getItem('home99_save_v1')).day, prog: localStorage.getItem('home99_progress_v1') }; });
  check(g.world === 3 && g.day === 6 && g.pan && g.dusk, `測試版要能從第三世界第 6 夜開始、帶齊裝備（世界 ${g.world}、第 ${g.day} 天、平底鍋 ${g.pan}）`);
  check(g.save === 3 && g.prog === '{"w2":false}', `測試版不可以動到正式版的存檔和進度（存檔第 ${g.save} 天、進度 ${g.prog}）`);
  await sleep(1200);
  await shot('3-night6');
  // 正式版的頁面不受影響：不是測試版、存檔照樣讀得到、第二世界還是鎖著
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForSelector('#btnNew');
  const n = await page.evaluate(() => ({ test: TEST_MODE, cont: !document.getElementById('btnContinue').disabled, day: (document.getElementById('saveInfo').textContent.match(/第 (\d+) 天/) || [])[1], w2: w2Unlocked(), opts: document.getElementById('testOpts').classList.contains('hidden') }));
  check(!n.test && n.cont && n.day === '3' && !n.w2 && n.opts, `正式版要照舊（測試版 ${n.test}、繼續遊戲 ${n.cont}、第 ${n.day} 天、第二世界解鎖 ${n.w2}）`);
});

// ---------- 設計師第十二次紙條 ----------
await scenario('n12w2', '設計師第十二次紙條 1～13（第二世界）：白天 3 分鐘、硬幣變多、乾旱天（溫度計、挫冰、變異）、古雪、紅月（晚上的花園商人、水果變異）、噴水池洗水果一天一次、永凍水晶梨讓怪物結冰、天氣存檔', {}, async ({ page, shot, check }) => {
  await page.goto(BASE + '?world=2&dry', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play');
  await sleep(1500);
  const a = await page.evaluate(() => {
    const p = G.p;
    const out = { len: DAY_LEN, coins: G.pickups.filter(k => k.c2).length, inBox: FURN.filter(f => f.loot && G.containers[f.id].items.includes('coin')).length, dry: dry2(), info: garden2Info() };
    // 太陽底下會變熱、挫冰會變涼
    G.t = 30; const yard = ROOMS.find(r => r.id === 'hall'); Object.assign(p, { x: yard.x + yard.w / 2, y: yard.y + yard.h / 2, heat2: 0 });
    for (let i = 0; i < 200; i++) updateHeat2(0.1, null);
    out.hot = p.heat2; G.inv.ice2 = 1; G.selId = 'ice2'; G.handEmpty = false; useSelected(); out.cool = p.heat2; p.heat2 = 0;
    // 變異：烈日 → 古雪 → 血月，稀有的蓋過普通的
    const F = farm2(); F.n = 1; F.plots[0][0] = { s: 'apple', w: 1, g: 99 };
    mutatePlant2(0, 0, 'd'); const m1 = F.plots[0][0].m; mutatePlant2(0, 0, 'b'); const m2 = F.plots[0][0].m; mutatePlant2(0, 0, 's'); out.mut = [m1, m2, F.plots[0][0].m].join();
    F.plots[0][0].g = 9999; harvestPlot2(0); closeModal();
    const id = Object.keys(G.inv).find(k => ITEMS[k].kind === 'fruit2'); out.id = id; out.val = [fruitValue2('f2_apple'), fruitValue2(id)];
    // 噴水池：一天一次
    G.selId = id; out.wash = [washFruit2(id), washFruit2(G.selId)]; out.washed = fruitValue2(G.selId);
    // 永凍水晶梨
    const e = spawnEnemy('stick', { x: p.x + 0.5, y: p.y }); e.spawn = 0; p.frostT = 40; frostTouch(e); out.ice = e.iceT > 0 && e.stunT > 0; p.frostT = 0; G.enemies = [];
    return out;
  });
  check(a.len === 180, `第二世界白天要 3 分鐘（${a.len} 秒）`);
  check(a.coins >= 4 && a.inBox >= 4, `地上和可以搜索的地方要有硬幣（地上 ${a.coins}、裡面 ${a.inBox}）`);
  check(a.dry && a.hot > 5 && a.cool < a.hot, `乾旱天在太陽底下會變熱，吃挫冰會變涼（${a.hot.toFixed(1)} → ${a.cool.toFixed(1)}）`);
  check(a.mut === 'd,b,b' && a.val[1] > a.val[0], `變異：稀有的蓋過普通的，賣得比較貴（${a.mut}、${a.val}）`);
  check(a.wash[0] === true && a.wash[1] === false && a.washed > a.val[1], `噴水池洗水果賣價變高、一天一次（${a.wash}、${a.val[1]} → ${a.washed}）`);
  check(a.ice, '吃了永凍水晶梨，碰到你的怪物要結冰');
  await shot('1-dry');
  // 紅月：眼睛和晚上的花園商人；古雪
  const b = await page.evaluate(() => {
    G.wx2.dry = 0; G.phase = 'night'; G.t = 20; G.ev.blood = true; const sp = garden2Info();
    farm2(); const F = farm2(); F.at = 0; openGardenShop2(); const open = document.querySelectorAll('#mBody .f2row').length; closeModal();
    G.ev.blood = false; G.phase = 'day'; G.t = 30; G.wx2.snow = [{ ph: 'day', at: 20, dur: 60 }];
    const snow = !!snowNow2(); G.p.heat2 = 0; for (let i = 0; i < 50; i++) updateHeat2(0.1, snowNow2());
    const wx = JSON.stringify(G.wx2); G.forceDry = false; const keep = saveWx2(); loadWx2(JSON.parse(JSON.stringify(keep)));
    return { open, snow, cold: G.p.heat2, same: JSON.stringify(G.wx2) === wx };
  });
  check(b.open >= 15, `紅月的晚上也能跟花園商人買東西（${b.open} 格）`);
  check(b.snow && b.cold < -3 && b.same, `古雪在外面會變冷，天氣存檔讀得回來（${b.cold.toFixed(1)}、${b.same}）`);
  await sleep(1500);
  await shot('2-snow');
});

await scenario('n12w5', '設計師第十二次紙條 14～20（第四、五世界）：第 4 天補貨、怪物走斜坡和跳一階一階的板子追上來、怪物快 20%、30 公尺掉落傷害；騎寵物跑和飛、對決會突然扯、蜂窩的蜂蜜和蜜蜂、蝴蝶', { limit: 180000 }, async ({ page, shot, check }) => {
  await page.goto(BASE + '?world=5&kit=1', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play');
  await sleep(1500);
  const r = await page.evaluate(() => {
    const p = G.p, out = {};
    pets5().eq = ['rabbit']; out.rabbit = canRide('p5', 'rabbit');
    const run = k => { G.mount = null; Object.assign(p, { x: 30, y: 40, z: 0, vz: 0, face: 0 }); if (k) { pets5().eq = [k]; mountUp('p5', k); } keys.w = true; const x0 = p.x; for (let i = 0; i < 20; i++) updatePlayer(0.05); keys.w = false; return p.x - x0; };
    out.walk = run(''); out.deer = run('deer'); out.deerFly = canFly('p5', 'deer');
    run('turtle'); keys[' '] = true; for (let i = 0; i < 60; i++) updatePlayer(0.05); keys[' '] = false; out.up = p.z; out.info = mountInfo();
    keys.c = true; for (let i = 0; i < 200; i++) updatePlayer(0.05); keys.c = false; out.down = p.z; out.hp = p.hp; out.kinds = [canFly('p5', 'whale'), canFly('hol', 'lion')];
    return out;
  });
  check(!r.rabbit && r.deer > r.walk * 1.5 && !r.deerFly, `傳說以上的寵物騎了跑得快，鐘錶發條兔不能騎（走 ${r.walk.toFixed(1)}、騎鹿 ${r.deer.toFixed(1)} 公尺）`);
  check(r.up > 4 && r.down < 0.1 && r.hp === 100 && r.kinds[0] && r.kinds[1], `琉璃沙漏龜按住跳往上飛、按住蹲下降落；鯨和限定寵物也能飛（飛到 ${r.up.toFixed(1)} 公尺）`);
  await sleep(700);
  await page.waitForFunction(() => mounts3dInfo().some(m => m.k === 'turtle'), null, { timeout: 20000 }).catch(() => {});   // CPU 很忙的時候一幀要好幾秒
  const m3 = await page.evaluate(() => mounts3dInfo());
  check(m3.some(m => m.k === 'turtle' && m.ride), `騎著的寵物要看得到（${JSON.stringify(m3)}）`);
  await shot('1-ride');
  const bee = await page.evaluate(() => {
    const p = G.p; mountDown(true); G.mount = null; const h = hives5()[0], n0 = h.n;
    Object.assign(p, { x: h.x + Math.cos(h.a) * 1.1, y: h.y + Math.sin(h.a) * 1.1, z: 0, face: h.a + Math.PI, pitch: 0, hp: 100, inv: 0 });
    const t = getTarget(); t.action();
    const mad = h.mad > 0; for (let i = 0; i < 80; i++) { p.inv = 0; updateBees5(0.1); }
    const hp = p.hp, k = G.killer && G.killer.kind; saveGame; const s = save5().hive; h.n = 9; loadHives5(s); p.hp = 100;
    return { label: t.label, got: G.inv.honey5, n0, n1: hives5()[0].n, mad, hp, k, hives: hives5().length };
  });
  check(bee.label.includes('蜂蜜') && bee.got === 1 && bee.n1 === bee.n0 - 1 && bee.mad, `樹上的蜂窩拿得到蜂蜜，剩幾罐要存檔（${JSON.stringify(bee)}）`);
  check(bee.hp < 100 && bee.k === 'bee5', `拿了蜂蜜蜜蜂會叮你扣血（剩 ${bee.hp.toFixed(0)}）`);
  await sleep(900);
  await page.waitForFunction(() => (bugs3dInfo() || {}).bees > 0, null, { timeout: 20000 }).catch(() => {});
  const bugs = await page.evaluate(() => bugs3dInfo());
  check(bugs && bugs.bees > 0 && bugs.flies >= 30, `蜂窩旁邊要有蜜蜂、花上有蝴蝶（${JSON.stringify(bugs)}）`);
  await shot('2-bees');
  const duel = await page.evaluate(() => {
    const one = k => { startDuel5(spawnPet5(k, G.p.x + 1.5, G.p.y)); let y = 0; for (let i = 0; i < 240 && !duel5.done; i++) { duel5.v = 0.5; duelTick5(0.05); y = duel5.yanks || 0; } const o = { y, secs: duel5.max }; closeDuel5(); mode = 'play'; return o; };
    return { low: one('hedgehog'), hi: one('whale'), t: PET_TIERS.slice(1).every((T, i, a) => !i || (T.yank > a[i - 1].yank && T.every < a[i - 1].every)) };
  });
  check(duel.low.y >= 2 && duel.hi.y > duel.low.y && duel.low.secs >= 20 && duel.t, `對決要拉更久、動物會突然扯，越高級扯越多次（${JSON.stringify(duel)}）`);
  // 第四世界
  await page.goto(BASE + '?world=4&night=2&kit=1', { waitUntil: 'load' });
  await page.waitForFunction(() => mode === 'play' && curWorld === 4, null, { timeout: 60000 });
  const c = await page.evaluate(() => {
    const p = G.p, out = {}; G.phase = 'night'; p.inv = 999;
    let sx = 0, sy = 0; outer: for (let y = 4; y < MAP_H - 12; y++) for (let x = 4; x < MAP_W - 16; x++) { let ok = true; for (let j = 0; j < 8 && ok; j++) for (let i = 0; i < 14; i++) if (isSolid(x + i, y + j)) { ok = false; break; } if (ok) { sx = x; sy = y; break outer; } }
    const chase = (kind, st) => { G.enemies = []; b4Changed(); const e = spawnEnemy(kind, { x: sx + 1, y: sy + 4 }); Object.assign(e, { spawn: 0, idle: false, state: st }); for (let i = 0; i < 500; i++) { e.leapCd = 99; e.lost = 0; flow = flowTo(Math.floor(p.x), Math.floor(p.y)); updateEnemies(0.05); if (Math.hypot(e.x - p.x, e.y - p.y) < 1 && Math.abs((e.z || 0) - p.z) < 0.3) return +(i * 0.05).toFixed(1); } return null; };
    setRamp4({ x: sx + 4, y: sy + 3, dir: 'e', lv: 0, tier: 1, hp: 50 }); setRoof4({ x: sx + 6, y: sy + 3, tier: 1, hp: 50, h: 2 }); setRamp4({ x: sx + 8, y: sy + 3, dir: 'e', lv: 2, tier: 1, hp: 50 }); setRoof4({ x: sx + 10, y: sy + 3, tier: 1, hp: 50, h: 4 });
    Object.assign(p, { x: sx + 11, y: sy + 4, z: 4.04 }); out.ramp = chase('staff', 'chase');
    for (const q of roofList4()) delRoof4(q); for (const q of rampList4()) delRamp4(q);
    [[4, 3, 2], [6, 3, 4], [6, 5, 6], [8, 5, 8]].forEach(([a, b, h]) => setRoof4({ x: sx + a, y: sy + b, tier: 1, hp: 50, h })); Object.assign(p, { x: sx + 9, y: sy + 6, z: 8.04 }); out.steps = chase('mimic', 'hunt');
    // 只有一片很高的板子：沒有路，上不去
    for (const q of roofList4()) delRoof4(q); setRoof4({ x: sx + 8, y: sy + 5, tier: 1, hp: 50, h: 6 }); p.z = 6.04; out.high = chase('staff', 'chase');
    for (const q of roofList4()) delRoof4(q); p.z = 0; G.enemies = []; b4Changed();
    // 快 20%
    const e = spawnEnemy('staff', { x: sx + 2, y: sy + 2 }), x0 = e.x; monK = MON_FAST; move(e, 0.1, 0, ENEMY_R); monK = 1; out.fast = (e.x - x0) / 0.1; G.enemies = [];
    // 補貨
    const bed = FURN.find(f => f.type === 'bed4'), at = [bed.x, bed.y]; liftFurn4(bed); FURN.splice(FURN.indexOf(bed), 1); delete FURN_BY_ID[bed.id];
    const n0 = G.pickups.filter(k => k.s).length; G.pickups = G.pickups.filter(k => !k.s); G.phase = 'day'; G.day = 3; startDay4(3); out.d3 = !!furnGrid[at[1]][at[0]]; G.day = 4; startDay4(4);
    const f = furnGrid[at[1]][at[0]]; out.bed = f && f.type; out.goods = [n0, G.pickups.filter(k => k.s).length]; const s = JSON.parse(JSON.stringify(save4())); load4(s); const g2 = furnGrid[at[1]][at[0]]; out.kept = !!g2 && g2.type === 'bed4';
    return out;
  });
  check(c.ramp !== null && c.steps !== null && c.high === null, `怪物會跑上斜坡、跳上一階一階的板子，沒有路的高處上不去（斜坡 ${c.ramp} 秒、階梯 ${c.steps} 秒、${c.high}）`);
  check(Math.abs(c.fast - 1.2) < 0.01, `怪物移動要快 20%（${c.fast.toFixed(2)}）`);
  check(!c.d3 && c.bed === 'bed4' && c.goods[1] >= c.goods[0] * 0.8 && c.kept, `第 4 天早上被搬走的床和架上的東西要補齊，也要存得住（${JSON.stringify(c)}）`);
});

await scenario('dex', '設計師第十二次紙條 21～27：寵物和水果圖鑑（沒看過是 ???）、限定寵物的三色光圈、「繼續遊戲」打開存檔清單、經驗值規則、節日牌子可以拖、代碼 VIPXNGXX 拿 7 天解鎖票', {}, async ({ page, shot, check }) => {
  await page.goto(BASE + '?holiday=xmas', { waitUntil: 'load' });
  await page.waitForSelector('#btnDex');
  const SAVE = JSON.stringify({ v: 1, run: 'aa', day: 3, diff: 'easy', world: 1, p: { x: 19.5, y: 23, hp: 100, san: 100, hunger: 100, bat: 100, flashLv: 1 }, inv: { bulb1: 1 }, sockets: [], lamps: [], containers: {}, stats: { searched: 0, dissolved: 0, bestTier: 1 } });
  await page.evaluate(s => {
    localStorage.setItem('home99_save_v1', s); localStorage.setItem('home99_saves_v1', JSON.stringify([{ id: 'aa', at: 1, world: 1, day: 3, secs: 100, diff: 'easy', save: JSON.parse(s) }]));
    localStorage.setItem('home99_progress_v1', JSON.stringify({ seen: { stick: 1 }, seenInit: true, gotInit: true, pets: { fox: 1, 'hol:lion': 1 }, fruits: { crystal: 1 }, hol: { n: {}, got: { lion: 1 } } }));
  }, SAVE);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('#btnDex');
  await page.click('#btnDex');
  await page.click('#dex2 [data-dex="pet"]');
  await sleep(1200);
  const pet = await page.evaluate(() => ({ cards: document.querySelectorAll('#bookList .card').length, q: (document.getElementById('bookList').textContent.match(/\?\?\?/g) || []).length, lim: document.getElementById('bookList').textContent.includes('限定'), fox: document.getElementById('bookList').textContent.includes(PET5.fox.name) }));
  check(pet.cards === 21 && pet.q >= 19 && pet.lim && pet.fox, `寵物圖鑑：15 種加 6 種限定，沒看過的是 ???（${JSON.stringify(pet)}）`);
  await shot('1-pets');
  await page.click('#btnBookBack');
  await page.click('#dex2 [data-dex="fruit"]');
  await sleep(400);
  const fr = await page.evaluate(() => ({ h: document.querySelector('#bulbBook h2').textContent, n: document.querySelectorAll('#bulbBook .f2dex').length, hid: [...document.querySelectorAll('#bulbBook .f2dex.unseen b')].map(e => e.textContent), crystal: FRUIT2.crystal.name }));
  check(fr.h === '水果圖鑑' && fr.n === 15 && fr.hid.length === 8 && !fr.hid.includes(fr.crystal), `水果圖鑑：熱帶級以上種過的才有圖案（${JSON.stringify(fr)}）`);
  await shot('2-fruits');
  await page.click('#btnBulbsBack');
  await page.click('#btnDexBack');
  // 代碼
  const code = await page.evaluate(() => { const w0 = w5Unlocked(), bad = redeemCode('ABC'), ok = redeemCode(' vipxngxx '); const w1 = [w2Unlocked(), w3Unlocked(), w4Unlocked(), w5Unlocked()].every(Boolean), left = tixLeft(); const P = readProg(); P.tix = Date.now() - 1; writeProg(P); const w2 = w5Unlocked(); redeemCode('VIPXNGXX'); return { w0, bad, ok, w1, left, w2, again: tixOn() }; });
  check(!code.w0 && !code.bad && code.ok && code.w1 && Math.abs(code.left / 86400000 - 7) < 0.01 && !code.w2 && code.again, `代碼 VIPXNGXX 解鎖第一到第六關 7 天，到期就鎖回去，可以一直輸入（${JSON.stringify(code)}）`);
  // 繼續遊戲 → 存檔清單 → 選一筆
  await page.click('#btnContinue');
  const sv = await page.evaluate(() => ({ open: !document.getElementById('saves').classList.contains('hidden'), rows: document.querySelectorAll('#savesList .save-row').length }));
  await shot('3-saves');
  check(sv.open && sv.rows === 1, `「繼續遊戲」要打開存檔清單（${JSON.stringify(sv)}）`);
  await page.click('#savesList .save-row button[data-act=go]');
  await page.waitForFunction(() => mode === 'play', null, { timeout: 30000 });
  // 節日牌子：拖得動、位置記得住
  await sleep(600);
  const box = await page.evaluate(() => { const b = document.getElementById('holHud').getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width }; });
  check(box.w > 20, '節日的時候要看得到節日牌子');
  await page.mouse.move(box.x, box.y); await page.mouse.down(); await page.mouse.move(box.x - 60, box.y + 60, { steps: 4 }); await page.mouse.move(400, 420, { steps: 4 }); await page.mouse.up();
  const drag = await page.evaluate(() => { const b = document.getElementById('holHud').getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, pos: OPTS.holPos, saved: JSON.parse(localStorage.getItem('home99_opts_v1') || '{}').holPos, mode }; });
  check(Math.abs(drag.x - 400) < 40 && Math.abs(drag.y - 420) < 40 && !!drag.saved && drag.mode === 'play', `節日牌子要能拖到別的地方、記住位置（${JSON.stringify(drag)}）`);
  await shot('4-drag');
});

await scenario('len', '進入世界時設定白天和晚上多長：最短各 1 分 30 秒、記得上次設的、存檔和存檔清單的 ⏱️、晚上倒下照樣多 5 秒、舊存檔照原本的時間、寫死秒數的事件和酸雨在短的晚上也會發生、第三世界的燃料跟著晚上變長', { limit: 240000 }, async ({ page, shot, check }) => {
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForSelector('#btnNew');
  const pickW1 = async () => { await page.click('#btnNew'); await page.click('#worldPick .worldbtn.w1'); };
  const ui = () => page.evaluate(() => ({ t: [...document.querySelectorAll('#lenPick .len-row b')].map(e => e.textContent).join('｜'), off: [...document.querySelectorAll('#lenPick button:disabled')].map(b => b.dataset.act).join() }));
  await pickW1();
  const u0 = await ui();
  check(u0.t === '2 分 30 秒｜2 分 30 秒' && u0.off === 'len:def', `一開始是這一關原本的時間（${JSON.stringify(u0)}）`);
  for (const a of ['0:-1', '0:-1', '1:-1', '1:-1']) await page.click(`#lenPick [data-act="len:${a}"]`);
  const u1 = await ui();
  check(u1.t === '1 分 30 秒｜1 分 30 秒' && u1.off === 'len:0:-1,len:1:-1,len:min', `最短是白天、晚上各 1 分 30 秒，不能再短（${JSON.stringify(u1)}）`);
  await shot('1-pick');
  await page.click('#diffPick .diffbtn.easy');
  await page.waitForFunction(() => mode === 'play');
  const s1 = await page.evaluate(() => ({ len: [DAY_LEN, NIGHT_LEN].join(), save: readSave().len.join(), left: Math.ceil(DAY_LEN - G.t) }));
  check(s1.len === '90,90' && s1.save === '90,90' && s1.left <= 90, `開始之後照設定的時間走，也存進存檔（${JSON.stringify(s1)}）`);
  // 天黑、晚上倒下兩次（每次多 5 秒）、天亮
  await page.evaluate(() => { G.t = DAY_LEN - 0.05; });
  await page.waitForFunction(() => G.phase === 'night', null, { timeout: 20000 });
  const die = [];
  for (let i = 0; i < 2; i++) die.push(await page.evaluate(() => { mode = 'play'; soloDowned = false; G.t = 40; gameOver('shadow'); return G.t; }));
  check(die.join() === '35,35', `自己設定的晚上，倒下一次照樣多 5 秒（從 40 秒退回 ${die.join('、')} 秒）`);
  await page.waitForFunction(() => mode === 'play', null, { timeout: 60000 });
  await page.evaluate(() => { G.p.hp = 100; G.t = NIGHT_LEN - 0.05; });
  await page.waitForFunction(() => G.day === 2 && G.phase === 'day', null, { timeout: 20000 });
  // 存檔清單：看得到、改得到這一局的時間
  await page.evaluate(() => { if (mode === 'modal') closeModal(); toTitle(); });
  await page.click('#btnContinue');
  const row = await page.evaluate(() => document.querySelector('.save-row .save-tx').innerText);
  check(row.includes('白天 1 分 30 秒、晚上 1 分 30 秒'), `存檔清單要寫這一局的時間（${row.replace(/\s+/g, ' ')}）`);
  await page.click('.save-row [data-act="time"]');
  await page.click('.save-row [data-act="len:1:1"]');
  await shot('2-saves');
  await page.click('.save-row [data-act="go"]');
  await page.waitForFunction(() => mode === 'play', null, { timeout: 20000 });
  const s2 = await page.evaluate(() => ({ len: [DAY_LEN, NIGHT_LEN].join(), day: G.day }));
  check(s2.len === '90,120' && s2.day === 2, `在存檔清單改了時間再接著玩，要照新的（${JSON.stringify(s2)}）`);
  // 舊存檔沒有這個設定：原本的時間；亂寫的數字會被擋住
  const old = await page.evaluate(() => { const s = readSave(), go = len => { s.len = len; if (!len) delete s.len; localStorage.setItem(SAVE_KEY, JSON.stringify(s)); loadGame(); return [DAY_LEN, NIGHT_LEN].join(); }; return [go(null), go([5, 99999]), go(['x', null])]; });
  check(old.join('／') === '150,150／90,600／150,150', `舊存檔照原本的時間，太短太長的要擋住（${old.join('／')}）`);
  // 新遊戲記得這一關上次設的
  await page.evaluate(() => toTitle());
  await pickW1();
  const u2 = await ui();
  check(u2.t === '1 分 30 秒｜1 分 30 秒', `再開新遊戲要記得上次設的時間（${JSON.stringify(u2)}）`);
  // 最短的晚上：每一夜排好的事件都要在天亮前發生；酸雨也是
  const sch = await page.evaluate(() => { const out = {}; for (const w of [1, 3, 4, 5]) { newGame('normal', w, null, [90, 90]); let n = 0, lo = 99, hi = 0; for (let d = 1; d <= LAST_NIGHT; d++) { G.day = d; G.phase = 'day'; startNight(); for (const s of G.ev.schedule) { n++; lo = Math.min(lo, s.at); hi = Math.max(hi, s.at); } } out[w] = { n, ok: lo >= 2 && hi <= 70, acid: ((G.wx4 && G.wx4.acid) || []).every(a => acidAt4(a) >= 0 && acidAt4(a) <= 20) }; } return out; });
  check(Object.values(sch).every(v => v.n > 10 && v.ok && v.acid), `晚上只有 1 分 30 秒時，排好的事件、酸雨都要來得及（${JSON.stringify(sch)}）`);
  // 第三世界：晚上變長，燃料照比例耐燒；變短不變
  const fuel = await page.evaluate(() => { const f = n => { newGame('normal', 3, null, [150, n]); G.fire.queue = [{ id: 'wood', left: 25 }]; const a = fuelLeft(); G.phase = 'night'; updateFire3(1); return [a, Math.round(fuelLeft())].join(); }; return [f(90), f(150), f(600)].join('／'); });
  check(fuel === '25,24／25,24／100,99', `第三世界的木柴：晚上 10 分鐘時要耐燒 4 倍（${fuel}）`);
});

await scenario('offline', '離線（快取後斷網，重新打開並開新遊戲）', {}, async ({ page, ctx, shot, check }) => {
  await page.goto(BASE, { waitUntil: 'load' });
  // 遊戲只在 https 註冊 service worker，本機測試這裡手動註冊
  // 快取清單裡有檔案載入失敗的話 service worker 裝不起來，ready 會永遠等下去，所以限時 20 秒
  const swOk = await page.evaluate(async () => {
    await navigator.serviceWorker.register('sw.js');
    return Promise.race([navigator.serviceWorker.ready.then(() => true), new Promise(r => setTimeout(() => r(false), 20000))]);
  });
  check(swOk, 'service worker 要能裝好（sw.js 的快取清單裡可能有檔案不存在）');
  if (!swOk) return;
  await page.reload({ waitUntil: 'load' });
  check(await page.evaluate(() => !!navigator.serviceWorker.controller), 'service worker 要接管頁面');
  await ctx.setOffline(true);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('#btnNew');
  // 跟朋友一起玩：斷網時連線程式庫照樣載得到（遊戲不會壞），朋友的畫面寫「沒有網路，現在只能自己玩」
  check(await page.evaluate(() => typeof Peer === 'function' && typeof Net === 'object'), '斷網後連線程式庫（js/vendor/peerjs.min.js、js/net.js）也要載得到');
  await page.click('#btnFriends');
  const off = await page.evaluate(() => ({ shown: !document.getElementById('fOffline').classList.contains('hidden'), text: document.getElementById('fOffline').textContent, host: document.getElementById('fHost').disabled }));
  check(off.shown && off.text.includes('沒有網路，現在只能自己玩') && off.host, `斷網時朋友的畫面要寫「沒有網路，現在只能自己玩」、不能開房間（${JSON.stringify(off)}）`);
  await shot('0-friends-offline');
  await page.click('#fBack');
  await page.click('#btnNew');
  await page.click('#worldPick .worldbtn.w1');
  await page.click('#diffPick .diffbtn.easy');
  await page.waitForFunction(() => mode === 'play');
  await sleep(2000);
  check((await state(page)).hud, '斷網後也要能開始遊戲');
  const ph = await page.evaluate(() => Renderer.photos());
  check(ph.loaded.length === ph.total, `斷網後照片貼圖也要載得到（tex/*.webp 要在 sw.js 的快取清單裡；${ph.loaded.length}/${ph.total} 張）`);
  await shot('1-start');
});

await browser.close();
server.close();

// ---------- 結果 ----------
console.log('');
let failed = 0;
for (const r of results) {
  const ok = r.problems.length === 0;
  if (!ok) failed++;
  console.log(`${ok ? '✅' : '❌'} ${r.title}　${r.fps ? r.fps + ' FPS，' : ''}${r.secs} 秒`);
  for (const p of r.problems) console.log('     ' + p);
}
console.log(`\n${results.length - failed}/${results.length} 個情境通過，截圖在 ${path.relative(process.cwd(), OUT) || '.'}/`);
console.log('（FPS 是沒有 GPU 的軟體算繪數字，不代表平板上的表現）');
process.exit(failed ? 1 : 0);
