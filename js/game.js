'use strict';
// ===== 在家生存 12 夜（3D 第一人稱）— 遊戲邏輯與介面 =====

const T = TILE;
// 現在這一局的白天和晚上多長（秒）：原本是 data.js 的 DAY_SECS／NIGHT_SECS，進入世界時可以自己設定（setLens）
let DAY_LEN = 150, NIGHT_LEN = 150;
const DUSK = 20, DAWN = 8;
const LAST_NIGHT = 12;
const SAVE_KEY = 'home99_save_v1';
const PLAYER_R = 0.32, ENEMY_R = 0.3;
const FL_RANGE = 7.5, FL_HALF = 0.42;
const NIGHT_DARK = 0.94;
// 特殊怪物第一次登場的夜晚：前 4 夜每晚介紹 1～2 隻新的，第 5 夜全部到齊
const INTRO = { stick: 1, blob: 2, flower: 2, woman: 3, clown: 3, tv: 4, momo: 4, tall: 5 };
// 第二世界的新怪物：一夜登場一隻
const INTRO2 = { sunflower: 1, shroom: 2, grass: 3, snail: 4, girl: 5 };
// 第三世界的新怪物：克羅諾斯・蕈裂、熔岩暴君、墮落戰神、檮杌・九瞳（最後一夜也一定來）
const INTRO3 = { kronos: 1, tyrant: 4, warlord: 7, taowu: 10 };
// 第四世界的新怪物：SCP-3008-2（店員，每晚都有）、葵氏奶昔、紅涎偽人、Hubert、燼皇（最後一夜也一定來）
const INTRO4 = { staff: 1, shake: 1, mimic: 2, hubert: 4, ember: 10 };
const PROG_KEY = 'home99_progress_v1';   // 已解鎖的世界（跟存檔分開，破關刪存檔時不會被刪掉）
// 測試版（test.html 會先設 window.TEST_MODE = true）：所有世界和圖鑑的怪物都開著、新遊戲可以從任一夜開始；
// 不讀也不寫存檔和解鎖紀錄，所以不會影響正式版的進度
const TEST_MODE = !!window.TEST_MODE;
// 這一局不存檔、不寫進度（設計師第十一次紙條 35）：'try' 是用測試版複製的網址（?try=6）在正式版試玩還沒解鎖的關卡，
// 'party' 是從派對大廳出發的新的一局（lobby.js）。讀照常讀，所有寫 localStorage 的存檔和進度的地方都先問 noSave()；回主選單時結束（toTitle）
let noSaveRun = !TEST_MODE && /[?&]try=/.test(location.search) ? 'try' : '';   // 試玩網址一載入就算（載入時補圖鑑、排行榜的紀錄也不能寫）
const noSave = () => TEST_MODE || !!noSaveRun;
const noProg = () => TEST_MODE || noSaveRun === 'try';   // 進度（解鎖、圖鑑、LV、節日獎勵）：派對大廳出發的那一局照樣記，只是不動存檔
// 跟朋友一起玩（js/net.js，在這個檔案之前載入）：客人玩的是房主的世界，不存檔、時間跟著房主
const NET_OK = typeof Net !== 'undefined';
const isGuest = () => NET_OK && Net.guest;

const $ = id => document.getElementById(id);
// 舊版 iPad Safari 沒有 roundRect
if (!CanvasRenderingContext2D.prototype.roundRect) {
  CanvasRenderingContext2D.prototype.roundRect = function (x, y, w, h) { this.rect(x, y, w, h); };
}
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * clamp(t, 0, 1);
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
const grid = v => Array.from({ length: MAP_H }, () => Array(MAP_W).fill(v));
function weighted(obj) {
  let s = 0; for (const k in obj) s += obj[k];
  let r = Math.random() * s;
  for (const k in obj) { r -= obj[k]; if (r <= 0) return k; }
  return Object.keys(obj)[0];
}
function hsl(h, s, l) {
  h /= 360;
  const f = n => { const k = (n + h * 12) % 12, a = s * Math.min(l, 1 - l); return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); };
  return [f(0), f(8), f(4)];
}
const rgba = (c, a) => `rgba(${c[0]},${c[1]},${c[2]},${a})`;

// ====================================================================
// 地圖
// ====================================================================
let tiles, roomGrid, doorGrid, furnGrid, solid, mapCv;
let dynSolid = null;   // 每天會變的障礙物（第三世界車站裡的寶箱）
const FURN_BY_ID = {}; FURN.forEach(f => (FURN_BY_ID[f.id] = f));
let FRONT_DOOR = DOORS.find(d => d.front);   // 現在這個世界的前門（第三世界是車尾連結處的門），換世界時重找
const ROOM_CLIP = {};

// ====================================================================
// 世界：第一世界（家）、第二世界（家的花園）
// ====================================================================
let curWorld = 1;                       // 現在畫面上蓋好的是哪個世界
const isLobby = () => curWorld === 0;   // 派對大廳（第 0 關，lobby.js）：用第一世界那一套，只是沒有怪物、時間不走、不存檔
const isW2 = () => curWorld === 2;
const isW3 = () => curWorld === 3;
const isW4 = () => curWorld >= 4;   // 第五世界（world5.js 的 isW5）也用第四世界那一套：背包、自己蓋房子、火爐、天氣
const HOUSE = () => (isW6() ? '遊樂園' : isW5() ? '草原' : isW4() ? '賣場' : isW3() ? '列車' : isW2() ? '花園' : '屋子');
const worldOf = w => (w === 0 ? 0 : w === 6 ? 6 : w === 5 ? 5 : w === 4 ? 4 : w === 3 ? 3 : w === 2 ? 2 : 1);
// 換世界：換家具清單、門、房間名字和地板，再重新蓋地圖和 3D 場景
function applyWorld(w) {
  w = worldOf(w);
  if (w === curWorld && tiles) return;
  if (NET_OK) Net.busy();   // 跟朋友一起玩：蓋世界會卡一下，先跟朋友說一聲，才不會被當成斷線
  curWorld = w;
  [MAP_W, MAP_H] = MAP_SIZE[w];   // 第三世界的地圖是一列長長的列車（59 格）、第四世界是 60×44 的賣場
  DAY_LEN = DAY_SECS[w]; NIGHT_LEN = NIGHT_SECS[w];
  ROOMS.length = 0; ROOMS.push(...roomsForWorld(w));
  SOCKETS.length = 0; SOCKETS.push(...socketsForWorld(w));
  FURN.length = 0;
  FURN.push(...furnForWorld(w));
  for (const k in FURN_BY_ID) delete FURN_BY_ID[k];
  for (const f of FURN) FURN_BY_ID[f.id] = f;
  DOORS.length = 0;
  DOORS.push(...doorsForWorld(w));
  for (const d of DOORS) { d.locked = false; d.closed = false; }
  FRONT_DOOR = DOORS.find(d => d.front);
  Object.assign(MERCHANT_POS, w === 6 ? W6.merchant : w === 5 ? W5.start : w === 4 ? W4.start : w === 3 ? W3.merchant : MERCHANT_HOUSE);   // 第四世界每天早上再換位置（world4.js）
  Object.assign(GIFT_POS, w === 6 ? W6.start : w === 5 ? W5.start : w === 4 ? W4.start : w === 3 ? W3.gift : GIFT_HOUSE);
  buildMap();
  fixFlows.clear();
  flow = null;
  bookBuilt = false;
  document.body.classList.toggle('lobby', w === 0);
  document.body.classList.toggle('w2', w === 2);
  document.body.classList.toggle('w3', w === 3);
  document.body.classList.toggle('w4', w >= 4);   // 第五世界也用第四世界的按鈕（蓋房子、背包）
  document.body.classList.toggle('w5', w === 5);
  document.body.classList.toggle('w6', w === 6);
  if (window.Renderer && Renderer.setWorld) Renderer.setWorld(w);
  if (NET_OK) Net.busy();   // 蓋好之後第一次畫（準備新的材質）也會卡一下，再說一次，朋友才不會在這時候把你當成斷線
}
// ====================================================================
// 進入世界時可以設定白天和晚上多長（2026/12/26）：最短各 1 分 30 秒。選難度的畫面、破關走進下一關、派對大廳出發、試玩時都可以設，
// 存檔清單的 ⏱️ 也可以改（存檔的 len）；上次每一關設多長記在 OPTS.len。晚上倒下照樣每次多 NET_DIE_SECS 秒。跟朋友一起玩照房主的（net.js 的 ln）
// ====================================================================
const LEN_MIN = 90, LEN_MAX = 600, LEN_STEP = 30;
const lenDef = w => [DAY_SECS[worldOf(w)], NIGHT_SECS[worldOf(w)]];   // 這一關原本多長
const lenFix = (w, len) => lenDef(w).map((d, i) => { const v = Math.round(+(len && len[i])); return v > 0 ? clamp(v, LEN_MIN, LEN_MAX) : d; });   // 沒有設（舊存檔）就是原本的
function setLens(len) { [DAY_LEN, NIGHT_LEN] = lenFix(curWorld, len); }
const lenPref = w => lenFix(w, (OPTS.len || {})[worldOf(w)]);
function saveLenPref(w, len) { OPTS.len = { ...OPTS.len, [worldOf(w)]: len }; saveOpts(); }
const fmtLen = s => { const m = Math.floor(s / 60), r = s % 60; return (m ? m + (r ? ' 分 ' : ' 分鐘') : '') + (r || !m ? r + ' 秒' : ''); };
const lenText = (d, n) => `白天 ${fmtLen(d)}、晚上 ${fmtLen(n)}`;
// 調時間的那一塊（選難度的畫面、存檔清單、遊戲裡的視窗共用）；按鈕是 data-act="len:…"，lenAct 算出新的時間
function lenHTML(w, len) {
  const def = lenDef(w), is = (a, b) => a[0] === b[0] && a[1] === b[1], min = [LEN_MIN, LEN_MIN];
  const row = (i, name) => `<div class="len-row"><span>${name}</span><button data-act="len:${i}:-1" aria-label="${name}短一點"${len[i] <= LEN_MIN ? ' disabled' : ''}>−</button><b>${fmtLen(len[i])}</b><button data-act="len:${i}:1" aria-label="${name}長一點"${len[i] >= LEN_MAX ? ' disabled' : ''}>＋</button></div>`;
  return `<div class="lenbox">${row(0, '☀️ 白天')}${row(1, '🌙 晚上')}<div class="len-set"><button data-act="len:min" class="ghost"${is(len, min) ? ' disabled' : ''}>最短</button><button data-act="len:def" class="ghost"${is(len, def) ? ' disabled' : ''}>原本的時間</button></div></div>`;
}
function lenAct(w, len, act) {
  const [k, a, b] = String(act || '').split(':');
  if (k !== 'len') return len;
  if (a === 'min') return [LEN_MIN, LEN_MIN];
  if (a === 'def') return lenDef(w);
  return len.map((v, i) => (i === +a ? clamp(v + LEN_STEP * +b, LEN_MIN, LEN_MAX) : v));
}
// 不是從選難度的畫面進來的（破關走進下一關、派對大廳出發、試玩網址）：進到世界後先跳出來設定，開著的時候時間停著
function askLen() {
  if (isGuest() || isLobby() || G.phase !== 'day') return;
  const w = curWorld;
  let len = lenPref(w);
  setLens(len);
  openModal('⏱️ 這一關要多長？', () => `<p class="hint">設定每一天的白天和晚上。晚上倒下的話，今晚照樣多 ${NET_DIE_SECS} 秒。</p>` + lenHTML(w, len),
    act => { len = lenAct(w, len, act); setLens(len); saveLenPref(w, len); }, '開始');
  modalEnd = () => {
    if (G.ev.deliveryAt > DAY_LEN - 50) G.ev.deliveryAt = rand(20, DAY_LEN - 50);   // 送貨員是照原本的長度排的
    saveGame();
  };
}
// 設定（每台平板自己的，測試版也會記；跟存檔、進度分開）：pickTips 拿到東西的提示要不要顯示、len 上次每一關設的白天和晚上多長
const OPTS_KEY = 'home99_opts_v1';
const OPTS = (() => { try { return { pickTips: true, ...JSON.parse(localStorage.getItem(OPTS_KEY) || '{}') }; } catch (e) { return { pickTips: true }; } })();
function saveOpts() { try { localStorage.setItem(OPTS_KEY, JSON.stringify(OPTS)); } catch (e) { /* 無法存的時候忽略 */ } }
function readProg() { if (TEST_MODE) return { w2: true, w3: true, w4: true, w5: true, seenInit: true }; try { return JSON.parse(localStorage.getItem(PROG_KEY)) || {}; } catch (e) { return {}; } }
function writeProg(p) { if (noProg()) return; try { localStorage.setItem(PROG_KEY, JSON.stringify(p)); } catch (e) { /* 無法存檔時忽略 */ } }
const w2Unlocked = () => TEST_MODE || !!readProg().w2 || tixOn();   // tixOn：派對大廳輸入代碼拿到的 7 天解鎖票（dex.js）
const w3Unlocked = () => TEST_MODE || !!readProg().w3 || tixOn();
const w4Unlocked = () => TEST_MODE || !!readProg().w4 || tixOn();
const w5Unlocked = () => TEST_MODE || !!readProg().w5 || tixOn();   // 第五世界：打贏第四世界才解鎖
// 第四世界：打贏第三世界就解鎖；設計師說有網路（WIFI）的時候不用通關也可以直接玩
const w4Online = () => !w4Unlocked() && navigator.onLine !== false;
const w4Open = () => w4Unlocked() || w4Online();
function unlockW2() { const p = readProg(); p.w2 = true; writeProg(p); }
function unlockW3() { const p = readProg(); p.w2 = true; p.w3 = true; writeProg(p); }
function unlockW4() { const p = readProg(); p.w2 = true; p.w3 = true; p.w4 = true; writeProg(p); }
function unlockW5() { const p = readProg(); p.w2 = true; p.w3 = true; p.w4 = true; p.w5 = true; writeProg(p); }

// ====================================================================
// 人也有 LV（設計師第十一次紙條 20～22，所有關卡）：LV 和經驗值是玩家的，不是某一局的，
// 存在 home99_progress_v1 的 lv、xp（舊進度沒有就是 1 級 0 經驗；測試版不寫 localStorage，只記在記憶體裡）。
// 經驗：看到新的怪（world3.js 的 markSeen）、拿到新手電筒／新木板／新燈泡（world4.js 的 markGot）、新的物品、種子、水果、家具、寵物 +100～150（dex.js，
// 越稀有越多；設計師第十二次紙條 24）、活過 1 天 +150（startDay）、倒下 +10（gameOver）；集滿一套 +1 級、破一個小世界 +2 級、第一大世界全破 +5 級（dex.js）。
// 升級要的經驗：1 級 150、2 級 250、3 級 350……每級多 100（xpNeed）。LV 現在只是顯示（有什麼用等設計師回覆）。
// ====================================================================
const XP_GAIN = { day: 150, down: 10 };
const LV_MAX = 999;
const xpNeed = lv => 50 + 100 * lv;
let lvCache = null;
function playerLv() {
  if (!lvCache) { const p = readProg(); lvCache = { lv: clamp(Math.floor(+p.lv) || 1, 1, LV_MAX), xp: Math.max(0, Math.floor(+p.xp) || 0) }; }
  return lvCache;
}
function saveLv() { const s = playerLv(), p = readProg(); p.lv = s.lv; p.xp = s.xp; writeProg(p); syncLvHud(); }
function syncLvHud() {
  const s = playerLv(), need = xpNeed(s.lv);
  if ($('lvText')) { $('lvText').textContent = 'Lv ' + s.lv; $('xpFill').style.width = (clamp(s.xp / need, 0, 1) * 100).toFixed(1) + '%'; $('lvBar').title = `經驗 ${s.xp}／${need}`; }
  if ($('lvInfo')) $('lvInfo').textContent = `⭐ 你的等級：Lv ${s.lv}（經驗 ${s.xp}／${need}）`;
}
function lvUpFx() {
  const s = playerLv();
  if (!G || mode === 'title') return;
  toast(`🎉 升級了！你現在是 Lv ${s.lv}`, 'good');
  Sound.play('levelUp');
  const b = $('lvBar');
  if (b) { b.classList.remove('up'); void b.offsetWidth; b.classList.add('up'); }
}
function addXp(n, why) {
  const s = playerLv();
  let up = false;
  s.xp += n;
  while (s.lv < LV_MAX && s.xp >= xpNeed(s.lv)) { s.xp -= xpNeed(s.lv); s.lv++; up = true; }
  saveLv();
  if (G && mode !== 'title') { toast(`⭐ 經驗 +${n}（${why}）`, 'good'); if (!up) Sound.play('xp'); }
  if (up) lvUpFx();
}
// 破一個小世界、集滿一套：直接升 n 級（經驗條留著）
function addLevel(why, n = 1) {
  const s = playerLv();
  if (s.lv >= LV_MAX) return;
  s.lv = Math.min(LV_MAX, s.lv + n);
  saveLv();
  if (G && mode !== 'title') toast(`⭐ ${why}：直接升 ${n} 級`, 'good');
  lvUpFx();
}

function buildMap() {
  tiles = grid(0); roomGrid = grid(null); doorGrid = grid(null); furnGrid = grid(null); solid = grid(true); dynSolid = null;
  for (const r of ROOMS)
    for (let y = r.y; y < r.y + r.h; y++)
      for (let x = r.x; x < r.x + r.w; x++) { tiles[y][x] = 1; roomGrid[y][x] = r; }
  // 第四世界：賣場裡面的牆（柱子、樣品間的牆、小房間的牆）
  for (const [x, y] of wallsForWorld(curWorld)) { tiles[y][x] = 0; roomGrid[y][x] = null; }
  for (const d of DOORS) {
    tiles[d.y][d.x] = 2; doorGrid[d.y][d.x] = d; d.rooms = [];
    for (const [dx, dy] of [[0, -1], [0, 1], [-1, 0], [1, 0]]) {
      const r = roomGrid[d.y + dy] && roomGrid[d.y + dy][d.x + dx];
      if (r && !d.rooms.includes(r)) d.rooms.push(r);
    }
  }
  for (const f of FURN) {
    f.room = roomGrid[f.y][f.x];
    if (f.solid === false) continue;
    for (let y = f.y; y < f.y + f.h; y++) for (let x = f.x; x < f.x + f.w; x++) furnGrid[y][x] = f;
  }
  for (const s of SOCKETS) s.room = roomGrid[s.y][s.x];
  for (let y = 0; y < MAP_H; y++)
    for (let x = 0; x < MAP_W; x++)
      solid[y][x] = tiles[y][x] === 0 || !!(doorGrid[y][x] && doorGrid[y][x].front) || !!furnGrid[y][x];
  // 每個房間的光線裁切範圍（房間 + 相連的門）
  for (const r of ROOMS) {
    const p = new Path2D();
    p.rect(r.x * T, r.y * T, r.w * T, r.h * T);
    for (const d of DOORS) if (!d.front && d.rooms.includes(r)) p.rect(d.x * T, d.y * T, T, T);
    ROOM_CLIP[r.id] = p;
  }
}
// 第一、二世界上鎖的寶箱：打開之後整個不見（不擋路），隔天早上又會出現（設計師第六次紙條）
function syncTchests() {
  if (curWorld > 2) return;
  for (const f of FURN) {
    if (f.type !== 'tchest') continue;
    const gone = !!G.chests[f.id];
    for (let y = f.y; y < f.y + f.h; y++) for (let x = f.x; x < f.x + f.w; x++) { furnGrid[y][x] = gone ? null : f; solid[y][x] = !gone; }
  }
  fixFlows.clear(); flow = null;
}
// 今天的寶箱都開完了：鑰匙沒有用了，商人就不賣（第一到第三世界）
function chestsAllOpen() {
  if (isW3()) return G.chests3.length > 0 && G.chests3.every(c => c.open);
  if (curWorld > 3) return false;
  const list = FURN.filter(f => f.type === 'tchest');
  return list.length > 0 && list.every(f => G.chests[f.id]);
}
const inMap = (tx, ty) => tx >= 0 && ty >= 0 && tx < MAP_W && ty < MAP_H;
function isWall(tx, ty) {
  if (!inMap(tx, ty)) return true;
  if (tiles[ty][tx] === 0) return true;
  const d = doorGrid[ty][tx];
  if (d && (d.front || d.locked || d.closed)) return true;   // 鎖住、關上的門跟牆一樣
  return voxWall5(tx, ty);   // 第五世界：疊了兩層以上的方塊跟牆一樣（擋視線、擋光、圍得住家）
}
const isSolid = (tx, ty) => !inMap(tx, ty) || solid[ty][tx] || !!(dynSolid && dynSolid[ty][tx]) || voxLow5(tx, ty);   // voxLow5：第五世界的方塊（world5.js）
// 這個位置是不是站得住的地板（房間裡、不是牆也不是家具）
const walkable = (x, y) => { const tx = Math.floor(x), ty = Math.floor(y); return inMap(tx, ty) && tiles[ty][tx] === 1 && !solid[ty][tx]; };
// 地板的高度：第三世界的車頂比車廂的地板高（3D 畫面放東西、擺鏡頭時要加上去）
function floorH(x, y) {
  const tx = Math.floor(x), ty = Math.floor(y);
  if (curWorld === 6) return 0;   // 第六關的遊樂園是平的
  if (curWorld === 5) return W5MAP.water.has(tx + ',' + ty) ? W5MAP.bed(x, y) : 0;   // 第五世界：水裡的河床比草地低（橋上不算）
  const r = inMap(tx, ty) ? roomGrid[ty][tx] : null; return r && r.roof ? ROOF_H : 0;
}
const onRoof = (x, y) => floorH(x, y) > 0;
// 第五世界：站在水裡（水淹過腳踝）
const wading = (x, y) => curWorld === 5 && floorH(x, y) < W5MAP.surf - 0.08;
// 家具旁邊第一個站得住的格子的中心（衣櫃怪衝出來、從車頂爬下來時站的位置）
function besideFurn(f) {
  for (let y = f.y - 1; y <= f.y + f.h; y++) for (let x = f.x - 1; x <= f.x + f.w; x++) {
    if (x >= f.x && x < f.x + f.w && y >= f.y && y < f.y + f.h) continue;
    if (walkable(x + 0.5, y + 0.5)) return { x: x + 0.5, y: y + 0.5 };
  }
  return { x: f.x + f.w / 2, y: f.y + f.h / 2 };
}
// 前門裡面的兩個位置（開門時黑影從這裡擠進來）
function frontInside() {
  const d = FRONT_DOOR, a = besideFurn({ x: d.x, y: d.y, w: 1, h: 1 });
  const b = { x: a.x + 0.1, y: a.y - 0.9 };
  return [a, walkable(b.x, b.y) ? b : { x: a.x - 0.1, y: a.y + 0.9 }];
}
// 門關上或打開（鎖住的車站門、第三世界可以關的機車室門）：關上的門跟牆一樣擋人、擋光、擋怪物
function setDoor(d, closed, locked = d.locked) {
  d.closed = closed; d.locked = locked;
  solid[d.y][d.x] = !!(closed || locked);
  fixFlows.clear(); flow = null;
}
function rectDist(px, py, r) {
  const nx = clamp(px, r.x, r.x + r.w), ny = clamp(py, r.y, r.y + r.h);
  return Math.hypot(px - nx, py - ny);
}

// ====================================================================
// 遊戲狀態
// ====================================================================
let G = null;
let mode = 'title';
let invDirty = true;
let flow = null, flowTimer = 0;

function freshState(world = curWorld) {
  return {
    day: 1, phase: 'day', t: 0, time: 0, power: true, diff: 'normal', world,
    p: { x: 19.5, y: 23, hp: 100, san: 100, hunger: 100, bat: 100, stam: 100, flash: false, face: -Math.PI / 2, pitch: 0, inv: 0, hurt: 0, batWarned: false, flashLv: 1, z: 0, vz: 0, grabbed: null, temp: 100, stunT: 0, slowT: 0 },
    inv: {}, selId: null,
    sockets: SOCKETS.map(s => ({ kind: 'socket', type: 'socket', id: s.id, x: s.x, y: s.y, room: s.room, bulb: 0, dying: 0 })),
    lamps: [], candles: [], containers: {}, flowers: [],
    coins: 0, pickups: [], chests: {}, gift: null, treasure: null, stock: [], nightStats: null, fireballs: [],
    shots: [], bombs: [], booms: [], wcd: 0, swingT: 0, spray: 0,
    seeds: [], trails: [], seedlings: [], dizzy: 0, spore: 0,
    enemies: [], fx: [], ghosts: [], lights: [],
    // 第三世界：火爐裡的燃料、列車的狀態、車站的寶箱、熔岩、寒寂之境、大白燈
    fire: { queue: [] }, train: { state: 'run', k: 1, t: 0, stopT: 0 }, chests3: [], lava: [], cold: false, baymaxGot: 0, hug: 0, timeFlash: 0, frost: 0,
    // 第四世界：自己蓋的牆和屋頂（b4）、手上拿的東西、家、地上的板子、奶和紅涎和玫瑰藤、Hubert 的震波、天氣
    b4: null, hand: null, home: null, loose4: [], milk4: [], drool4: [], thorns4: [], waves4: [], wx4: null, acid: null, acidT: 0,
    ev: { schedule: [], blood: false, knock: 0, knockTick: 0, phone: 0, phoneTick: 0, closet: 0, closetTick: 0, closetLight: 0,
          bedTimer: 0, bedCd: 0, bedWarned: false, duskWarned: false, ghostT: 5, beatT: 0, whisperT: 10,
          tvOn: false, tvT: 0, alarm: 0, deliveryAt: -1, delivery: 0, dTick: 0 },
    spawnT: 8, shake: 0,
    target: null, holdId: null, holdProg: 0, holdLock: false,
    stats: { searched: 0, dissolved: 0, bestTier: 1 },
  };
}

// carry：從第一世界破關走進第二世界時，帶過去的東西；len：[白天, 晚上] 多長（秒，沒有就是原本的）
function newGame(diff = 'normal', world = 1, carry = null, len = null) {
  applyWorld(world);
  setLens(len);
  G = freshState(world);
  G.diff = DIFFS[diff] ? diff : 'normal';
  if (world === 0) { Object.assign(G.p, LOBBY0.start); G.p.x += rand(-2.5, 2.5); G.p.y += rand(-1, 1); G.t = 40; }   // 派對大廳：站在中間附近（大家不要疊在一起），時間停在白天
  if (world === 3) Object.assign(G.p, W3.start);   // 第三世界從景觀車廂開始
  if (world === 4) Object.assign(G.p, W4.start);   // 第四世界從賣場的入口開始
  if (world === 5) Object.assign(G.p, W5.start);   // 第五世界從草原的正中間開始
  if (world === 6) Object.assign(G.p, W6.start);   // 第六關從入口大門裡面開始
  const s0 = G.sockets.find(s => s.id === (world === 3 ? 's_lounge' : 's_living')) || G.sockets[0];
  if (s0) s0.bulb = 1;   // 第四世界沒有燈座
  for (const f of FURN) if (f.loot) G.containers[f.id] = { items: [] };
  if (world === 3) startDay3(1);   // 列車停在第一站、放今天的寶箱
  if (world >= 4) newGame4(carry);   // 賣場：板材堆、入口旁邊的 4 片板子、天氣、白天站著不動的店員（第五世界：草原上的板子、樹上的東西、天氣）
  refillContainers(0.6);
  if (G.containers.kdrawer) G.containers.kdrawer.items = ['chocolate', 'snack']; // 第一天廚房抽屜（第二世界是野餐箱）一定有吃的（平底鍋現在一開始就在背包裡）
  prepareDay();
  if (world === 0) { G.stock = []; G.gift = null; G.ev.deliveryAt = -1; }   // 派對大廳沒有商人、禮物、送貨員
  if (carry) {
    G.inv = { ...carry.inv }; G.coins = carry.coins || 0; G.p.flashLv = carry.flashLv || 1;
    if (carry.stats) G.stats.bestTier = carry.stats.bestTier || 1;
    G.selId = invList()[0] || null;
    invDirty = true;
  } else {
    // 設計師第九次紙條：「不要一進入遊戲就有一大堆不要的東西在包裡，除了鍋子」→ 新遊戲背包裡只有一個平底鍋，其他都要自己找；
    // 破關走進下一關時，上一關的東西照舊帶過去（carry）
    addItem('pan', 1);
    G.selId = 'pan';
  }
  if (world === 0) { G.inv = {}; G.selId = null; }   // 派對大廳：兩手空空
  // 一定要有的東西放在起點旁邊的地上，不塞進背包：第三世界第 1 夜要燒的木柴（不然會不夠）、第五世界先蓋個小地方的 12 個木頭方塊
  if (world === 3) G.pickups.push({ x: G.p.x + 0.8, y: G.p.y, id: 'wood', n: 3, keep: 1, t: 0 });
  if (world === 5) G.pickups.push({ x: G.p.x + 1, y: G.p.y + 1, z: 0, id: 'blk1', n: 12, keep: 1, t: 0 });
  saveGame();
  startPlay();
  if (world === 0) showBig('🎉 派對大廳', '走進地上的框，跟站在同一個框裡的人一起去那一關');
  else if (world === 6) showBig('第六關：褪色遊園', '第 1 天：搜攤位和紙箱，準備好相機');
  else if (world === 5) showBig('第五世界：世界夾層', '第 1 天：砍樹、摘果子、用方塊蓋一間房子');
  else if (world === 4) showBig('第四世界：無盡賣場', '第 1 天：拿板子蓋一間房子、找食物');
  else if (world === 3) showBig('第三世界：末班列車', '第 1 天：下車去車站找燃料和物資');
  else if (world === 2) showBig('第二世界：家的花園', '第 1 天：白天趕快找燈泡');
  else showBig('第 1 天', '白天趕快找燈泡');
}

function startPlay() {
  mode = 'play';
  flow = null; ride = null;
  invDirty = true;
  for (const id of ['title', 'help', 'pause', 'gameover', 'book', 'bulbBook', 'transfer', 'diffPick', 'worldPick', 'saves', 'dex2', 'soon2']) $(id).classList.add('hidden');
  $('hud').classList.remove('hidden');
  lockPointer();
  checkSets();   // 圖鑑：已經集滿的那幾套升級（dex.js）
}

// ====================================================================
// 存檔
// ====================================================================
// ====================================================================
// 存檔清單（設計師第八次紙條：「生存12夜2」的「存檔」：之前的遊玩記錄都會在裡面、可以繼續玩，每一筆有關卡場景的照片、第幾關、第幾天、幾秒）。
// 每一局（開新遊戲、破關換世界都是新的一局）一筆紀錄，每天早上自動存檔時更新：{ id, at, world, day, secs, diff, shot（小照片）, save（整份存檔）}。
// 最多 SAVES_MAX 筆，放在 localStorage 的 home99_saves_v1；「繼續遊戲」用的還是原本的 home99_save_v1（最後玩的那一局）
// ====================================================================
const SAVES_KEY = 'home99_saves_v1', SAVES_MAX = 5;
const newRunId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
function readSaves() {
  if (TEST_MODE) return [];
  try { const l = JSON.parse(localStorage.getItem(SAVES_KEY) || '[]'); return Array.isArray(l) ? l.filter(r => r && r.id && r.save) : []; } catch (e) { return []; }
}
function writeSaves(list) {
  if (noSave()) return;
  for (let n = list.length; n >= 0; n--) {   // 放不下（空間滿了）：從最舊的開始丟，還是放不下就不要照片
    try { localStorage.setItem(SAVES_KEY, JSON.stringify(list.slice(0, n))); return; } catch (e) { if (n === 1) list = list.map(r => ({ ...r, shot: '' })), n = 2; }
  }
}
function recordSave(s, shot) {
  if (noSave() || !s || !s.run) return;
  const list = readSaves(), old = list.find(r => r.id === s.run);
  const rec = { id: s.run, at: Date.now(), world: worldOf(s.world), day: s.day, secs: Math.floor((s.stats && s.stats.secs) || 0), diff: s.diff, shot: shot || (old && old.shot) || '', save: s };
  writeSaves([rec, ...list.filter(r => r.id !== s.run)].slice(0, SAVES_MAX));
}
function saveGame() {
  if (noSave() || isGuest() || isLobby()) return;   // 測試版、試玩的一局不存檔；派對大廳也不存；跟朋友一起玩的客人也不存（玩的是房主的世界，自己的存檔不變）
  const s = {
    v: 1, day: G.day, diff: G.diff, world: G.world || 1, len: [DAY_LEN, NIGHT_LEN],   // len：這一局的白天、晚上多長（舊存檔沒有就是原本的）
    p: { x: G.p.x, y: G.p.y, hp: G.p.hp, san: G.p.san, hunger: G.p.hunger, bat: G.p.bat, flashLv: G.p.flashLv, candleLeft: G.p.candleLeft },   // candleLeft：手上那根蠟燭還能燒幾秒
    deaths: G.deathN || 0,   // 倒下過幾次（結束畫面寫「死掉第幾次」）
    run: G.run || (G.run = newRunId()),   // 這一局的編號（存檔清單的一筆紀錄；開新遊戲、換世界就是新的一局）
    inv: G.inv, selId: G.selId,
    sockets: G.sockets.map(s => s.bulb), socketIds: G.sockets.map(s => s.id),   // 燈座用 id 對，地圖改版燈泡才不會裝錯位置
    lamps: G.lamps.map(l => ({ type: l.type, x: l.x, y: l.y, bulb: l.bulb, free: l.free ? 1 : undefined, face: l.face, h: l.h || undefined })),   // h：第四世界放在家具、貨架、屋頂上的燈
    containers: G.containers, stats: G.stats,
    flowers: G.flowers.map(f => ({ x: f.x, y: f.y, lv: f.lv, pt: f.ptype || 'eye', g: Math.round(f.grow * 100) / 100 })),
    coins: G.coins, chests: G.chests, gift: G.gift, treasure: G.treasure, stock: G.stock,
    pickups: G.pickups.map(pk => ({ x: pk.x, y: pk.y, id: pk.id, n: pk.n, z: pk.z || undefined, a: pk.a, s: pk.s, si: pk.si })),   // z、s：第四世界擺在架上的東西 delivery: G.ev.deliveryAt,
    // 第三世界
    fire: G.fire.queue.map(q => ({ id: q.id, left: Math.round(q.left) })), temp: Math.round(G.p.temp), baymaxGot: G.baymaxGot || 0,
    chests3: G.chests3.map(c => ({ x: c.x, y: c.y, lv: c.lv, open: !!c.open, out: !!c.out })),
    w4: isW4() ? save4() : undefined,
    hol: saveHoliday(),   // 節日限定：今天撿過哪些（holiday.js）
    wx2: isW2() ? saveWx2() : undefined, heat2: isW2() ? Math.round(G.p.heat2 || 0) : undefined,   // 第二世界的天氣和溫度計（garden2.js）
    farm: isW2() ? saveFarm2() : undefined,   // 第二世界種水果：土地、種下的東西、成熟進度（farm2.js）   // 第四世界：自己蓋的牆、屋頂、搬過的家具、家、天氣
  };
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(s)); } catch (e) { /* 無法存檔時忽略 */ }
  recordSave(s, mode !== 'title' && window.Renderer && Renderer.snap ? Renderer.snap() : '');   // 存檔清單（第二大世界的「存檔」）
}
// 測試版的存檔轉移（設計師第十次紙條）：貼上的存檔只放在記憶體裡（testSave），可以按「繼續遊戲」拿它來測試，
// 不會寫進 localStorage、關掉分頁就沒了，正式版的存檔不會變
let testSave = null;
function readSave() {
  if (TEST_MODE) return testSave ? JSON.parse(testSave) : null;   // 測試版不碰正式版的存檔
  try { return JSON.parse(localStorage.getItem(SAVE_KEY)); } catch (e) { return null; }
}
function loadGame() {
  const s = readSave();
  if (!s) return false;
  const world = worldOf(s.world);                // 舊存檔沒有世界，當成第一世界
  if (world === 5) unlockW5(); else if (world === 4) unlockW4(); else if (world === 3) unlockW3(); else if (world === 2) unlockW2();
  applyWorld(world);
  setLens(s.len);
  G = freshState(world);
  G.diff = DIFFS[s.diff] ? s.diff : 'normal'; // 舊存檔沒有難度，當成普通
  G.day = Math.min(s.day, LAST_NIGHT);
  Object.assign(G.p, s.p);
  G.deathN = s.deaths || 0; G.run = s.run || 'legacy';
  G.holSave = s.hol || null;   // 節日限定：今天撿過哪些（holiday.js 的 holBuild 用；舊存檔沒有）
  if (world >= 4) load4(s.w4 || null);   // 先把搬過的家具放回去，下面檢查位置和燈才準
  // 地圖改版過（第三世界）的舊存檔：位置不在地板上就回到起點；放在牆裡的燈和掉落物就不要了
  // 存檔時坐在椅子上、站在桌子上：先找旁邊的地板
  if (!walkable(G.p.x, G.p.y) && inMap(Math.floor(G.p.x), Math.floor(G.p.y)) && furnGrid[Math.floor(G.p.y)][Math.floor(G.p.x)]) {
    const tx = Math.floor(G.p.x), ty = Math.floor(G.p.y);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (walkable(tx + dx + 0.5, ty + dy + 0.5)) { G.p.x = tx + dx + 0.5; G.p.y = ty + dy + 0.5; break; }
  }
  if (!walkable(G.p.x, G.p.y)) Object.assign(G.p, world === 6 ? W6.start : world === 5 ? W5.start : world === 4 ? W4.start : world === 3 ? W3.start : { x: 19.5, y: 23, face: -Math.PI / 2 });
  G.inv = s.inv || {};
  G.selId = s.selId; G.handEmpty = !s.selId;
  // 燈座裡的燈泡：新存檔有燈座的 id；2026/10/11 以前的第三世界存檔（21 個燈座的舊地圖）照舊的順序對 id。
  // 對不到的燈座（拿掉的車廂）上面的燈泡收回背包，不會不見
  const OLD_W3 = ['s_engine', 's_baggage', 's_coach1', 's_coach2', 's_dining1', 's_dining2', 's_lounge', 's_lounge2', 's_business', 's_comp1', 's_comp2', 's_comp3', 's_sleeper', 's_berth1', 's_berth2', 's_berth3', 's_wash', 's_platform1', 's_platform2', 's_waiting', 's_office'];
  const ids = s.socketIds || (world === 3 && (s.sockets || []).length === OLD_W3.length ? OLD_W3 : null);
  (s.sockets || []).forEach((b, i) => {
    const so = ids ? G.sockets.find(x => x.id === ids[i]) : G.sockets[i];
    if (so) so.bulb = b;
    else if (b && BULBS[b]) G.inv['bulb' + b] = (G.inv['bulb' + b] || 0) + 1;
  });
  G.lamps = (s.lamps || []).filter(l => walkable(l.x + 0.5, l.y + 0.5) || (l.h > 0 && inMap(l.x, l.y) && furnGrid[l.y][l.x])).map(l => ({ kind: 'lamp', ...l, dying: 0, room: roomGrid[l.y][l.x] }));
  G.containers = s.containers || {};
  if (G.mapReset4) {
    // 第四世界的賣場改版了：放好的檯燈收回背包、櫃子裡自己放的東西放在入口旁邊的地上（不會不見）、掉在地上的東西重新排
    for (const l of s.lamps || []) { if (l.bulb && BULBS[l.bulb]) G.inv['bulb' + l.bulb] = (G.inv['bulb' + l.bulb] || 0) + 1; const li = lampItemId(l.type); if (l.type !== 'desk' && li) G.inv[li] = (G.inv[li] || 0) + 1; }
    s.lamps = []; s.treasure = null; G.lamps = [];
    const keep = [];
    for (const c of Object.values(G.containers)) for (const e of c.items || []) if (e.includes(':')) keep.push(e.split(':'));
    s.pickups = keep.filter(([id]) => ITEMS[id]).map(([id, n], i) => ({ x: W4.start.x + 2 + (i % 4) * 0.5, y: W4.start.y - 2 - Math.floor(i / 4) * 0.5, id, n: +n || 1 }));
    G.containers = {};
    toast('🏬 賣場重新整理過了（貨架排開、梯子收在貨架裡）！你之前蓋的板子都疊在入口旁邊的地上，放好的檯燈收回背包了，要重新蓋家喔。', 'warn');
  }
  for (const f of FURN) if (f.loot && !G.containers[f.id]) G.containers[f.id] = { items: [] };
  G.stats = Object.assign(G.stats, s.stats || {});
  G.flowers = (s.flowers || []).map(f => {
    const pl = newPlant(f.x, f.y, f.pt || 'eye');
    setLevel(pl, plantKind(pl), f.lv || 1);
    pl.grow = f.g === undefined ? 1 : f.g;
    return pl;
  });
  G.coins = s.coins || 0; G.chests = s.chests || {}; G.gift = world >= 4 ? null : s.gift || null;   // 第四世界開始沒有早晨禮物
  syncTchests();
  G.treasure = s.treasure && walkable(s.treasure.x, s.treasure.y) ? s.treasure : null;
  G.pickups = (s.pickups || []).filter(pk => ITEMS[pk.id] && ((pk.s && FURN_BY_ID[pk.s]) || walkable(pk.x, pk.y))).map(pk => ({ ...pk, t: Math.random() * 6, keep: 1 }));
  G.ev.deliveryAt = s.delivery === undefined ? -1 : s.delivery;
  if (s.stock && s.stock.length) G.stock = s.stock; else makeStock();
  // 第三世界：火爐、體溫、大白燈的數量、今天的寶箱（舊存檔沒有這些就用預設）
  G.fire.queue = (s.fire || []).filter(q => ITEMS[q.id] && ITEMS[q.id].kind === 'fuel').map(q => ({ id: q.id, left: q.left }));
  G.p.temp = s.temp === undefined ? 100 : s.temp;
  G.baymaxGot = s.baymaxGot || 0;
  if (world === 3) loadDay3(s.chests3 || []);
  if (world === 2) { loadWx2(s.wx2); G.p.heat2 = clamp(+s.heat2 || 0, -100, 100); }
  if (world === 2) loadFarm2(s.farm);   // 舊存檔沒有就是空的
  if (world === 4 && !G.pickups.some(pk => pk.s)) stockShelves4(true);   // 架上還沒擺東西（舊存檔）
  if (world === 5 && !G.pickups.some(pk => pk.s)) stock5(true);
  if (world === 6 && !G.pickups.some(pk => pk.s)) stock6(true);   // 舊存檔：攤位、鐵架、紙箱上還沒擺東西（設計師第十一次紙條 29）
  return true;
}

// ====================================================================
// 物品與搜索
// ====================================================================
function rollTier(level, day) {
  const mu = 0.3 + level * 0.6 + day * 0.62;
  const w = {};
  for (let t = 1; t <= NORMAL_MAX; t++) w[t] = Math.exp(-((t - mu) ** 2) / 2.4) * (t === NORMAL_MAX ? 0.35 : t === FIRE_TIER ? 0.6 : 1);
  return +weighted(w);
}
function rollItem(table, level, day) {
  const T = LOOT[table];
  // 第三世界的電池比較多（BATTERY_BOOST_W3）：設計師說手電筒的電不夠用
  const k = weighted(isW3() && T.battery ? { ...T, battery: T.battery * BATTERY_BOOST_W3 } : T);
  if (k === 'lamp_tv' && curWorld !== 3) return 'battery';   // 電視（可以放的那種）只有第三世界；第四世界開始是第 6 級以上的燈泡變電視
  return k === 'bulb' ? 'bulb' + rollTier(level, day) : k;
}
function refillContainers(chance = 0.35) {
  const k = D().items;
  for (const f of FURN) {
    if (!f.loot || (isW4() && DISPLAY4[f.type])) continue;   // 第四世界的架子：東西直接擺在架上（world4.js 的 stockShelves4）
    const c = G.containers[f.id];
    if (isW3() && (f.loot === 'fuel' || f.loot === 'coal' || f.loot === 'cushions')) { refillPile(f, c); continue; }   // 木堆、煤袋、椅墊每天補滿
    const food = f.loot === 'food'; // 冰箱、櫥櫃幾乎每天都會補滿食物
    if (c.items.length || Math.random() > Math.min(0.95, (food ? 0.8 : chance) * k)) continue;
    const n = food ? 1 + (Math.random() < 0.6) + (Math.random() < 0.3) : 1 + (Math.random() < 0.2 * k);
    for (let i = 0; i < n; i++) c.items.push(rollItem(f.loot, f.room.level, G.day));
  }
  if (isW2()) stockCoins2();   // 第二世界：錢可以找到的地方變多，一個地方 1～5 元（garden2.js）
}
// 名字和說明會跟著世界變（第二世界的花、樹、水燈泡）
const bulbVariant = t => (isW3() ? BULBS_W3[t] : isW2() ? BULBS_W2[t] : null);
// 第四世界沒有燈泡、直接就是檯燈（設計師：燈泡不要了，我要直接就是檯燈）：名字的「燈泡」換成「檯燈」
const bulbName = t => { const n = bulbVariant(t) ? bulbVariant(t).name : BULBS[t].name; return isW4() ? n.replace('燈泡', isTvTier(t) ? '電視' : '檯燈') : n; };   // 第 6 級以上是電視
function itemName(id) { const it = ITEMS[id]; return it.kind === 'bulb' ? bulbName(it.tier) : it.name; }
function itemDesc(id) {
  const it = ITEMS[id];
  if (it.kind !== 'bulb') return it.desc + ((isW3() || isW4()) && it.warm ? `、體溫 +${it.warm}` : '');
  const t = it.tier, v = bulbVariant(t);
  return `${RARITY[bulbRarity(t)].name}${isW4() ? (isTvTier(t) ? '電視' : '檯燈') : '燈泡'}・` + (BULBS[t].special ? '特殊燈泡。' : `第 ${t} 級。`) + (v ? v.desc : BULBS[t].desc);
}
// 燈泡的稀有度標籤（視窗、物品欄用）
const rarityOfItem = id => (ITEMS[id] && ITEMS[id].kind === 'bulb' ? bulbRarity(ITEMS[id].tier) : null);
const rarityTag = id => { const r = rarityOfItem(id); return r ? `<span class="rar r-${r}">${RARITY[r].name}</span>` : ''; };

// 拿到燈泡時，畫面中間跳出一張「燈泡卡」，不會暫停遊戲
const cardQ = [];
let cardTimer = 0;
function showBulbCard(tier) {
  if (!OPTS.pickTips) return;   // 拿到東西的提示關掉了（燈泡圖鑑照樣會記）
  cardQ.push(tier);
  if (!cardTimer) nextCard();
}
function nextCard() {
  cardTimer = 0;
  const t = cardQ.shift();
  if (t === undefined) return;
  const r = bulbRarity(t), el = document.createElement('div');
  el.className = 'bcard r-' + r;
  el.innerHTML = `<div class="bc-ic">${bulbSVG(t)}</div><div class="bc-tx"><span class="rar r-${r}">${RARITY[r].name}${isW4() ? (isTvTier(t) ? '電視' : '檯燈') : '燈泡'}</span>` +
    `<b>${bulbName(t)}</b><small>${BULBS[t].special ? '特殊燈泡' : `第 ${t} 級`}</small></div>`;
  $('cards').appendChild(el);
  placeBelowToasts($('cards'));
  Sound.play(r === 'legend' ? 'cardLegend' : r === 'epic' ? 'cardEpic' : 'card');
  setTimeout(() => el.remove(), 2100);
  cardTimer = setTimeout(nextCard, 1250);
}

function addItem(id, n = 1) {
  G.inv[id] = (G.inv[id] || 0) + n;
  if (ITEMS[id].kind === 'bulb') markBulb(ITEMS[id].tier);   // 燈泡圖鑑：拿過一次就記住
  if ((!G.selId || !G.inv[G.selId]) && !G.handEmpty) G.selId = id;   // 手上空著（自己收回去的）就不自動拿出來
  if (id === 'bulb' + BAYMAX_TIER) G.baymaxGot = (G.baymaxGot || 0) + n;   // 整個遊戲最多拿到 2 顆
  const it = ITEMS[id];
  if (it.kind === 'bulb' && it.tier > G.stats.bestTier) G.stats.bestTier = it.tier;
  if (mode !== 'title') dexItem(id);   // 第一次拿到的東西有經驗（dex.js）；新遊戲一開始就有的不算
  invDirty = true;
}
function removeItem(id, n = 1) {
  const list = invList();
  const idx = list.indexOf(id);
  G.inv[id] -= n;
  if (G.inv[id] <= 0) {
    delete G.inv[id];
    if (G.selId === id) {
      const nl = invList();
      G.selId = nl.length ? nl[Math.min(idx, nl.length - 1)] : null;
    }
  }
  invDirty = true;
}
const invList = () => ITEM_ORDER.filter(id => G.inv[id] > 0);
// 找到東西時一次拿到的數量（彈珠一包 5 顆……）
const LOOT_QTY = { marble: 5, holywater: 2, salt: 2, firecracker: 2 };
// 武器只需要一把：已經有了就換成別的東西；第一次拿到彈弓、聖水槍會附送子彈
const UNIQUE_CONV = { pan: ['coin', 2], slingshot: ['marble', 5], watergun: ['holywater', 2], amulet: ['coin', 3] };
const WEAPON_BUNDLE = { slingshot: ['marble', 5], watergun: ['holywater', 2] };
const WEAPON_TIP = {
  pan: '🍳 拿到平底鍋了！在物品欄選它，按 Q 就能敲怪物，還會把牠敲暈。',
  slingshot: '🎯 拿到彈弓了！選它按 Q 發射彈珠，可以打遠處的怪物。',
  watergun: '🔫 拿到聖水槍了！選它按 Q 噴聖水，對大怪物特別有效。',
  salt: '🧂 拿到鹽巴了！怪物靠近時選它按 Q，撒一圈鹽把牠們推開。',
  firecracker: '🧨 拿到鞭炮了！選它按 Q 丟出去，1 秒後爆炸。',
  amulet: '📿 拿到護身符了！帶在身上，被怪物抓到只會扣一半的血。',
};
// 撿到手電筒會自動換上（撿到同級或比較低的就變成電池）
const FLASH_UP = { strongflash: 2, megaflash: 3, flash4: 4, flash5: 5, flash6: 6, flash7: 7 };
// 把拿到的東西放進背包，回傳實際拿到的 [[id, 數量], ...]
function gainItem(id, n = 1) {
  if (id === 'coin') { addCoins(n); return [['coin', n]]; }
  if (FLASH_UP[id]) {
    const lv = FLASH_UP[id];
    if ((G.p.flashLv || 1) >= lv) return gainItem('battery', 1);
    G.p.flashLv = lv;
    const ft = FLASH_TIERS[lv];
    toast(lv >= 4 ? `🔦 手電筒升級成第 ${lv} 級的${ft.name}！傷害 ${ft.dmg} 倍、照 ${ft.range} 格。${ft.desc}` : lv === 3 ? '🔆 手電筒升級成巨光手電筒！打怪物的傷害變 3 倍、照得最遠，光圈也更寬。' : '🔦 手電筒升級成稀有手電筒！打怪物的傷害變 2 倍、照得更遠。', 'good');
    markFlash(lv);
    Sound.play('cardLegend');
    invDirty = true;
    return [[id, 1]];
  }
  if (UNIQUE_CONV[id] && G.inv[id]) return gainItem(...UNIQUE_CONV[id]);
  // 第四世界的背包只有 16 格：新的一種東西放不下就拿在手上（第 17 個），手上也有東西就拿不了
  if (isW4() && !G.inv[id] && bagUsed() >= bagSlots()) {
    if (G.hand) { toast(`🎒 背包滿了（${BAG_SLOTS} 格），手上也拿著東西，拿不下${itemName(id)}。`, 'warn'); return []; }
    G.hand = { k: 'item', id, n }; invDirty = true;
    toast(`✋ 背包滿了，${itemName(id)}拿在手上（第 17 個）。背包空出一格就會自動收進去。`, 'warn');
    return [[id, n]];
  }
  addItem(id, n);
  const got = [[id, n]];
  if (WEAPON_BUNDLE[id]) { addItem(...WEAPON_BUNDLE[id]); got.push(WEAPON_BUNDLE[id]); }
  if (WEAPON_TIP[id] && !G.ev['wtip_' + id]) { G.ev['wtip_' + id] = 1; toast(WEAPON_TIP[id], 'good'); }
  return got;
}
function gainAll(list) {
  const got = [];
  for (const [id, n] of list) got.push(...gainItem(id, n));
  return got;
}
const lampItemId = type => ({ desk: 'lamp_desk', floor: 'lamp_floor', chand: 'lamp_chand', tv: 'lamp_tv' })[type];

function search(f) {
  const c = G.containers[f.id];
  makeNoise(4);
  if (!c.items.length) { toast(`${f.name}裡什麼都沒有。`); Sound.play('empty'); return; }
  const counts = {}, left = [];
  for (const id of c.items) {
    if (!bagFits(id)) { left.push(id); continue; }   // 第四世界背包滿了：拿不下的留在櫃子裡
    for (const [gid, gn] of gainItem(id, id === 'coin' && isW2() ? coinQty2() : LOOT_QTY[id] || 1)) counts[gid] = (counts[gid] || 0) + gn;
  }
  c.items = left;
  if (!Object.keys(counts).length) { toast(`🎒 背包滿了（${BAG_SLOTS} 格），${f.name}裡的東西拿不下。`, 'warn'); Sound.play('empty'); return; }
  if (left.length) toast(`🎒 背包滿了，還有 ${left.length} 樣東西留在${f.name}裡。`, 'warn');
  G.stats.searched++;
  toast('找到：' + Object.entries(counts).map(([id, n]) => itemName(id) + (n > 1 ? ` ×${n}` : '')).join('、'), 'item');
  Sound.play('pickup');
  for (const id in counts) if (ITEMS[id].kind === 'bulb') for (let i = 0; i < counts[id]; i++) showBulbCard(ITEMS[id].tier);
}

// ====================================================================
// 燈光
// ====================================================================
function bulbRGB(tier) {
  const c = BULBS[tier].color;
  return c === 'rainbow' ? hsl((G.time * 70) % 360, 0.9, 0.62) : c;
}
function buildLights() {
  const L = [];
  const add = (o, mult) => {
    if (!o.bulb || !G.power || BULBS[o.bulb].noLight) return;
    let f = 1;
    if (o.bulb === 1) f = 0.8 + 0.2 * Math.sin(G.time * 11 + o.x * 3) * Math.sin(G.time * 5.7 + o.y);
    if (o.bulb === FIRE_TIER) f = 0.93 + 0.07 * Math.sin(G.time * 8 + o.x);
    if (o.bulb === STAR_TIER) f = 0.95 + 0.05 * Math.sin(G.time * 3 + o.y);
    if (o.dying > 0) f = Math.random() < 0.5 ? 0.12 : 0.9;
    if (o.eaten > 0) f *= (1 - 0.65 * o.eaten) * (Math.random() < 0.25 ? 0.5 : 1);
    L.push({ x: o.x + 0.5, y: o.y + 0.5, r: BULBS[o.bulb].r * mult, tier: o.bulb, room: o.room, f, obj: o });
  };
  G.sockets.forEach(s => add(s, 1));
  G.lamps.forEach(l => add(l, LAMP_TYPES[l.type].mult));
  // 第六關：亮著的那幾盞路燈（一閃一閃）、商人攤位的彩色燈泡
  if (isW6()) { for (const f of FURN) if (f.type === 'lamp6' && lampLit6(f, true) && Math.sin(G.time * 13 + f.x * 7) > -0.86) L.push({ x: f.x + 0.5, y: f.y + 0.5, r: 5.5, tier: 0, room: ROOMS[0], f: 0.8 + Math.random() * 0.1, color: [255, 200, 120] }); L.push({ x: MERCHANT_POS.x - 2, y: MERCHANT_POS.y - 1, r: 4.5, tier: 0, room: ROOMS[0], f: 0.8, color: [255, 190, 150] }); }
  else if (G.stock && merchantHere()) L.push({ x: MERCHANT_POS.x + 0.3, y: MERCHANT_POS.y, r: 3.2, tier: 0, room: roomAt(MERCHANT_POS.x, MERCHANT_POS.y), f: 0.85 + Math.random() * 0.08, color: [255, 190, 110] });
  if (isW2() && G.phase === 'night' && mode !== 'title') L.push({ x: GARDEN2_POS.x - 1.25, y: GARDEN2_POS.y + 0.75, r: 3, tier: 0, room: roomAt(GARDEN2_POS.x, GARDEN2_POS.y), f: 0.8 + Math.random() * 0.08, color: [255, 190, 110] });   // 花園商人晚上也在：獨輪車上掛著一盞提燈
  holidayLights(L);   // 節日限定：聖誕樹和節日廣場的燈、金色發光、月亮光環（holiday.js）
  petLights5(L);   // 第五關的寵物「燈籠尾狐」：尾巴發一點光（pets5.js）
  // 小丑突然出現在你面前的時候，身上有一點暗紅色的光（晚上才看得到他的臉）
  for (const e of G.enemies) if (e.kind === 'clown' && (e.pop > 0 || e.back > 0)) { const r = roomGrid[Math.floor(e.y)] && roomGrid[Math.floor(e.y)][Math.floor(e.x)]; if (r) L.push({ x: e.x, y: e.y, r: 2.0, tier: 0, room: r, f: 0.75, color: [255, 150, 140] }); }
  if (G.ev && G.ev.tvOn) L.push({ x: 15, y: 15.9, r: 2.6, tier: 0, room: roomGrid[16][15], f: 0.55 + Math.random() * 0.35, color: [140, 170, 255], tv: true });
  if (isW3()) addLights3(L);   // 火爐的火光、月台的煤氣燈
  if (isW4()) addLights4(L);   // 賣場：家裡的火爐、電視、岩漿板子
  for (const b of G.booms || []) L.push({ x: b.x, y: b.y, r: 4.5, tier: 0, room: b.room, f: b.life / 0.35 * 1.3, color: [255, 190, 110] });
  // 破關動畫：前門打開，門外透進粉紅色的光
  if (mode === 'cutscene' && CUT && CUT.doorK > 0) L.push({ x: 1.2, y: 12.5, r: 3 + CUT.doorK * 5, tier: 0, room: roomGrid[12][1], f: CUT.doorK * 1.4, color: [255, 205, 235] });
  for (const c of G.candles) {
    const k = c.life < 10 ? c.life / 10 : 1;
    L.push({ x: c.x, y: c.y, r: 2.6 * (0.6 + 0.4 * k), tier: 0, room: c.room, f: (0.85 + 0.12 * Math.random()) * k, candle: true });
  }
  if (candleHeld()) {   // 拿在手上的蠟燭也會照亮身邊
    const hp = G.p, hr = inMap(Math.floor(hp.x), Math.floor(hp.y)) ? roomGrid[Math.floor(hp.y)][Math.floor(hp.x)] : null, k = (hp.candleLeft ?? 99) < 8 ? (hp.candleLeft ?? 8) / 8 : 1;
    if (hr) L.push({ x: hp.x, y: hp.y, r: 2.4 * (0.6 + 0.4 * k), tier: 0, room: hr, f: (0.8 + 0.1 * Math.random()) * k, candle: true });
  }
  // 列車停下來的時候，所有車廂的燈都變暗
  if (isW3() && G.train && (G.train.state === 'stopped' || G.train.state === 'starting')) for (const l of L) if (!l.fire) l.f *= 0.45;
  G.lights = L;
}
function lightAt(x, y, minTier = 0) {
  if (isW4()) return lightAt4(x, y, minTier);   // 第四世界：光一格一格擴散，被牆和板子擋住
  const tx = Math.floor(x), ty = Math.floor(y);
  if (!inMap(tx, ty)) return 0;
  let rooms, scale = 1;
  if (roomGrid[ty][tx]) rooms = [roomGrid[ty][tx]];
  else if (doorGrid[ty][tx] && !doorGrid[ty][tx].front) { rooms = doorGrid[ty][tx].rooms; scale = 0.7; }
  else return 0;
  let best = 0;
  for (const L of G.lights) {
    if (L.tier < minTier || !rooms.includes(L.room)) continue;
    const d = Math.hypot(x - L.x, y - L.y);
    if (d >= L.r) continue;
    const i = (1 - Math.pow(d / L.r, 1.8)) * L.f;
    if (i > best) best = i;
  }
  return best * scale;
}
const flashOn = () => G.p.flash && G.p.bat > 0;
// 手電筒等級：1 破爛、2 稀有、3 巨光
const flTier = () => FLASH_TIERS[clamp(G.p.flashLv || 1, 1, FLASH_MAX)];   // 第 4～7 級是第四世界的
const strongFlash = () => (G.p.flashLv || 1) >= 2;
const flRange = () => flTier().range;
const flHalf = () => flTier().half;
function castRay(x, y, a, maxD) {
  const dx = Math.cos(a), dy = Math.sin(a);
  const w4 = b4On() && G.b4.n > 0;   // 第四世界：自己蓋的不透明板子也擋視線（玻璃看得穿）
  let px = Math.floor(x), py = Math.floor(y);
  for (let d = 0.08; d < maxD; d += 0.08) {
    const tx = Math.floor(x + dx * d), ty = Math.floor(y + dy * d);
    if (isWall(tx, ty)) return d;
    if (w4 && (tx !== px || ty !== py)) { if (sightBlocked4(px, py, tx, ty)) return d; px = tx; py = ty; }
  }
  return maxD;
}
// 自己的手電筒照著 e
function inMyBeam(e) {
  if (!flashOn()) return false;
  const p = G.p, dx = e.x - p.x, dy = e.y - p.y, d = Math.hypot(dx, dy);
  if (d > flRange()) return false;
  const a = Math.atan2(dy, dx);
  let da = a - p.face;
  while (da > Math.PI) da -= Math.PI * 2;
  while (da < -Math.PI) da += Math.PI * 2;
  if (Math.abs(da) > flHalf() + 0.1) return false;
  return castRay(p.x, p.y, a, d) >= d - 0.05;
}
// 怪物被手電筒照著：自己的，或是朋友的（跟朋友一起玩時朋友照著自己算的怪物，netmon.js 會設 fbT）
const inBeam = e => inMyBeam(e) || e.fbT > 0;

// ====================================================================
// 移動與尋路
// ====================================================================
function hits(x, y, r) {
  const pz = G && moveWho === G.p ? G.p.z || 0 : -1;   // 玩家：腳比家具高就走得上去（站在家具上）
  for (let ty = Math.floor(y - r); ty <= Math.floor(y + r); ty++)
    for (let tx = Math.floor(x - r); tx <= Math.floor(x + r); tx++) {
      if (pz >= 0 && voxAny5(tx, ty)) {   // 第五世界的方塊：玩家照高度算（站在上面、從底下走過去）
        if (voxFree5(tx, ty, pz, bodyH(G.p))) continue;
        const nx = clamp(x, tx, tx + 1), ny = clamp(y, ty, ty + 1);
        if ((x - nx) ** 2 + (y - ny) ** 2 < r * r) return true;
        continue;
      }
      if (!isSolid(tx, ty)) continue;
      if (pz > 2 && flyOver(tx, ty, pz)) continue;   // 騎著寵物飛在樹的上面（mount.js）
      if (pz >= 0) {
        const top = tileTopH(tx, ty); if (top !== null && pz >= top - STEP_H) continue;
        const dk = deckAt(tx, ty, pz); if (dk && pz + bodyH(G.p) <= dk.next - DECK_BEAM) continue;   // 貨架的某一層：頭上夠高才進得去（要蹲下）
      }
      const nx = clamp(x, tx, tx + 1), ny = clamp(y, ty, ty + 1);
      if ((x - nx) ** 2 + (y - ny) ** 2 < r * r) return true;
    }
  if (pz >= 0 && isW4() && hitsHigh4(x, y, r, G.p)) return true;   // 第四世界：放在樓上、黏在柱子高處的家具
  return b4On() && G.b4.n > 0 && hitsWall4(x, y, r);   // 第四世界：自己蓋的牆
}
// 所有怪物的速度快 20%（設計師第十二次紙條 20）：輪到怪物走路時（updateEnemies）monK 是 1.2，走路、飄過去的地方都乘它
const MON_FAST = 1.2;
let monK = 1;
function move(e, dx, dy, r) {
  if (monK !== 1 && e.kind && e !== G.p) { dx *= monK; dy *= monK; }
  moveWho = e;   // 第四世界：黑球鑽得過板子的縫（hitsWall4 看是誰在動）
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 0.15));
  dx /= steps; dy /= steps;
  for (let i = 0; i < steps; i++) {
    if (!hits(e.x + dx, e.y, r)) e.x += dx;
    else if (dy === 0) nudge(e, 'y', Math.abs(dx), r);
    if (!hits(e.x, e.y + dy, r)) e.y += dy;
    else if (dx === 0) nudge(e, 'x', Math.abs(dy), r);
  }
  moveWho = null;
}
// ---------- 站在家具上（通用：照 data.js 的 FURN_TOP_H 查家具頂面的高度；座位上的乘客頭頂是 PAX_HEAD_H） ----------
const STEP_H = 0.12;   // 比腳高不到這麼多的家具，走過去就踩得上去
// 某一格家具頂面的高度；不是家具、或那種家具站不上去就是 null（牆、門、寶箱也是 null）
function tileTopH(tx, ty) {
  if (!inMap(tx, ty) || tiles[ty][tx] !== 1 || (dynSolid && dynSolid[ty][tx])) return null;
  const f = furnGrid[ty][tx];
  return f ? furnTopH(f, tx - f.x, ty - f.y) : null;
}
// 一層一層的家具（第四世界的倉儲貨架，data.js 的 FURN_DECKS）：腳的高度是 z 的時候站在哪一層（h）、頭上那一層多高（next）；
// 比最下面那一層還低就是 null（從地上走不進去）
function deckAt(tx, ty, z) {
  const f = inMap(tx, ty) ? furnGrid[ty][tx] : null, D = f && FURN_DECKS[f.type];
  if (!D) return null;
  let h = null, next = Infinity;
  for (const d of D) { if (d <= z + STEP_H) h = d; else { next = d; break; } }
  return h === null ? null : { h, next };
}
const bodyH = p => (p.crouch ? 1.0 : 1.8);   // 身體多高（蹲下比較矮，才鑽得進貨架的層和層之間）
// 腳下的高度：玩家（半徑 r 的圓）壓到的格子裡最高的家具頂面；都沒壓到家具就是 0（地板）
function groundUnder(x, y, r = PLAYER_R) {
  let h = 0;
  for (let ty = Math.floor(y - r); ty <= Math.floor(y + r); ty++)
    for (let tx = Math.floor(x - r); tx <= Math.floor(x + r); tx++) {
      if (voxAny5(tx, ty)) {   // 第五世界：站在方塊上面
        const vt = voxTop5(tx, ty, G.p.z || 0), nx = clamp(x, tx, tx + 1), ny = clamp(y, ty, ty + 1);
        if (vt > h && (x - nx) ** 2 + (y - ny) ** 2 < r * r) h = vt;
        continue;
      }
      if (!isSolid(tx, ty)) continue;
      let top = tileTopH(tx, ty);
      if (top === null) continue;
      if (FURN_DECKS[furnGrid[ty][tx].type]) { const dk = deckAt(tx, ty, G.p.z || 0); if (!dk) continue; top = dk.h; }   // 貨架：站在腳下那一層
      const nx = clamp(x, tx, tx + 1), ny = clamp(y, ty, ty + 1);
      if ((x - nx) ** 2 + (y - ny) ** 2 < r * r && top > h) h = top;
    }
  if (isW4() && G.b4) h = Math.max(h, surf4(x, y, G.p.z || 0), highGround4(x, y, r, G.p.z || 0));   // 第四世界：自己放的斜坡、屋頂上也站得住；放在樓上的家具上面也是
  return h;
}
// 掉落傷害（設計師第十次紙條；第十二次紙條 19 改成超過 30 公尺減血、60 公尺會死）：30 公尺扣 10，越高扣越多，60 公尺以上直接倒下
const FALL_HURT_M = 30, FALL_DIE_M = 60;
function fallHurt(drop) {
  const p = G.p;
  if (!(drop > FALL_HURT_M) || mode !== 'play') return;
  const dmg = drop >= FALL_DIE_M ? 999 : 10 + (drop - FALL_HURT_M) / (FALL_DIE_M - FALL_HURT_M) * 85;
  G.killer = { kind: 'fall', at: G.time, m: Math.round(drop) };
  p.hp -= dmg; p.hurt = 1; p.stunT = Math.max(p.stunT || 0, 0.8); G.shake = Math.max(G.shake, 0.8);
  Sound.play('thump'); Sound.play('hurt');
  toast(p.hp > 0 ? `💥 從 ${Math.round(drop)} 公尺高掉下來，摔得好痛！（超過 ${FALL_HURT_M} 公尺會受傷，${FALL_DIE_M} 公尺會倒下）` : `💥 從 ${Math.round(drop)} 公尺高掉下來……`, 'warn');
}
// 在空中（跳起來、從家具上掉下來）
const airborne = p => p.vz !== 0 || p.z > groundUnder(p.x, p.y) + 0.01;
// 在門口卡住時自動滑到門中央
function nudge(e, axis, amt, r) {
  const c = Math.floor(e[axis]) + 0.5, dir = Math.sign(c - e[axis]);
  if (!dir) return;
  const s = Math.min(amt, Math.abs(c - e[axis]));
  const nx = axis === 'x' ? e.x + dir * s : e.x, ny = axis === 'y' ? e.y + dir * s : e.y;
  if (!hits(nx, ny, r)) { e.x = nx; e.y = ny; }
}
function computeFlow() { flow = computeFlowFrom(Math.floor(G.p.x), Math.floor(G.p.y)); }
// 從燈具走過去的路線（家具和牆都不會動，算一次就好）
const fixFlows = new Map();
function flowTo(x, y, mode = '') {
  const k = x + ',' + y + mode;
  let f = fixFlows.get(k);
  if (!f) { f = computeFlowFrom(x, y, mode); fixFlows.set(k, f); }
  return f;
}
function computeFlowFrom(sx, sy, mode = '') {
  if (isW4()) return computeFlow4(sx, sy, mode);   // 第四世界：路線會算上自己蓋的牆（打得破的牆很「貴」，玻璃過不去）
  const f = grid(Infinity);
  const q = [[sx, sy]]; f[sy][sx] = 0;
  for (let i = 0; i < q.length; i++) {
    const [x, y] = q[i];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (isSolid(nx, ny) || f[ny][nx] !== Infinity) continue;
      f[ny][nx] = f[y][x] + 1;
      q.push([nx, ny]);
    }
  }
  return f;
}
// 沿著路線 f 走向 (gx, gy)
function pathDir(e, f, gx, gy, wobble = 0.35) {
  const tx = Math.floor(e.x), ty = Math.floor(e.y);
  const d = f && inMap(tx, ty) ? f[ty][tx] : Infinity;
  // 走不到目標（例如你在車頂、牠在車廂裡）：慢慢亂晃，不要一直撞牆
  if (d === Infinity && f) { const a = e.wob * 0.6 + tx * 1.3; return { x: Math.cos(a) * 0.45, y: Math.sin(a) * 0.45 }; }
  if (isW4()) {
    // 第四世界：下一步算上牆的代價；最後一格也要看中間有沒有牆（有就記下來，撞到就打牆）
    e.wallAhead = null;
    if (d !== Infinity && d > 1) { const best = nextStep4(e, f, tx, ty); if (best) { gx = best[0] + 0.5; gy = best[1] + 0.5; } }
    else if (d !== Infinity) { const gtx = Math.floor(gx), gty = Math.floor(gy); if (Math.abs(gtx - tx) + Math.abs(gty - ty) === 1) e.wallAhead = wallBetween(tx, ty, gtx, gty); }
  } else if (d !== Infinity && d > 1) {
    let bv = d, best = null;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const v = f[ty + dy] ? f[ty + dy][tx + dx] : Infinity;
      if (v < bv) { bv = v; best = [tx + dx, ty + dy]; }
    }
    if (best) { gx = best[0] + 0.5; gy = best[1] + 0.5; }
  }
  let vx = gx - e.x, vy = gy - e.y;
  const l = Math.hypot(vx, vy) || 1;
  vx /= l; vy /= l;
  const w = Math.sin(e.wob * 2.3) * wobble, c = Math.cos(w), s = Math.sin(w);
  return { x: vx * c - vy * s, y: vx * s + vy * c };
}
const chaseDir = e => pathDir(e, flow, G.p.x, G.p.y);
// 晚上生怪的房間：第三世界不在車站生（列車開走了，車站鎖起來）
const spawnRooms = () => (isW3() ? ROOMS.filter(r => !isStationRoom(r)) : ROOMS);
function findSpawn(minDist = 9) {
  if (!flow) computeFlow();
  for (let i = 0; i < 80; i++) {
    const r = pick(spawnRooms());
    const x = r.x + Math.floor(Math.random() * r.w), y = r.y + Math.floor(Math.random() * r.h);
    if (isSolid(x, y)) continue;
    const d = flow[y][x];
    if (d === Infinity || d < minDist) continue;
    if (NetMon.nearFriend(x + 0.5, y + 0.5, minDist * 0.7)) continue;   // 也不要生在朋友旁邊
    return { x: x + 0.5, y: y + 0.5 };
  }
  return null;
}

// ====================================================================
// 怪物的等級與血量：手電筒、天使、火球都會扣血，血扣光就打倒了
// ====================================================================
const FL_DPS = 1;                // 手電筒每秒對怪物造成的傷害（再乘上手電筒等級的倍數）
const BASE_HP = {
  shadow: 1, fast: 0.8, blob: 1.3, stick: 1.5, balloon: 0.8, flower: 1.5, woman: 4, momo: 4, crawler: 3.5, clown: 4, tall: 6,
  sunflower: 1.2, shroom: 2.5, grass: 1.6, snail: 5, girl: 4.5,
  kronos: 3.2, tyrant: 7, warlord: 6, taowu: 12,
  shake: 0.6, mimic: 4, staff: 4.5, hubert: 8, ember: 14,
  daydream: 9, gaze: 5, slice: 7, green: 6, cradle: 6, clone: 12, leak: 30,
  smile6: 6, doctor6: 11, cold6: 13, teacher6: 16, m6: 15, plush6: 36,   // 第六關（world6.js）
};
const MONSTER_NAME = {
  shadow: '黑影', fast: '衣櫃怪', blob: '黑球', stick: '火柴人', balloon: '紅氣球', flower: '眼球花', woman: '血淚女', momo: '鳥腳女', crawler: '爬行女', clown: '小丑', tall: '它',
  sunflower: '向日葵眼', shroom: '千眼菇', grass: '草叢人', snail: '大嘴觸角蟲', girl: '眼花女孩',
  kronos: '克羅諾斯・蕈裂', tyrant: '熔岩暴君', warlord: '墮落戰神', taowu: '檮杌・九瞳',
  shake: '葵氏奶昔', mimic: '紅涎偽人', staff: 'SCP-3008-2', hubert: 'Hubert', ember: '燼皇',
  cradle: '搖籃囈語', leak: '記憶洩漏源', daydream: '白日夢', slice: '夢境切片', gaze: '404視線', green: '綠溫室', clone: '複製人',   // 第五世界（world5.js）
  smile6: '微笑傳染病', doctor6: '沸騰先生', cold6: '人頭怪物', teacher6: '老師', m6: '實驗體 M-6', plush6: '黑化布偶',   // 第六關（world6.js）
};
const BOSSES = ['woman', 'momo', 'crawler', 'clown', 'tall', 'snail', 'girl', 'tyrant', 'warlord', 'taowu', 'mimic', 'hubert', 'ember', 'daydream', 'slice', 'green', 'cradle', 'clone', 'leak', 'smile6', 'doctor6', 'cold6', 'teacher6', 'm6', 'plush6'];
// 長在地上的植物怪（眼球花、向日葵眼、千眼菇）放在 G.flowers，用 ptype 分種類
const plantKind = t => (t.ptype === 'sunflower' ? 'sunflower' : t.ptype === 'shroom' ? 'shroom' : 'flower');
const kindOf = t => t.kind || plantKind(t);
// 第二世界的怪物比第一世界高 2 級，第三世界再高 1 級
function rollLevel() {
  let lv = 1 + Math.floor((G.day - 1) / 2) + (Math.random() < 0.35 ? 1 : 0) + D().lv + (isW3() || isW4() ? 3 : isW2() ? 2 : 0);
  if (G.ev && G.ev.blood) lv++;
  return clamp(lv, 1, isW3() || isW4() ? 12 : isW2() ? 10 : 8);
}
function setLevel(m, kind, lv) {
  m.lv = lv;
  m.maxHp = BASE_HP[kind] * (1 + 0.4 * (lv - 1)) * D().hp;
  m.hp = m.maxHp;
  return m;
}
const initHp = (m, kind) => setLevel(m, kind, rollLevel());
// src：是哪種攻擊（flash 手電筒、pan、shot 彈珠、spray 聖水槍、salt、bomb 鞭炮、fire 火球、angel 天使）；第三世界的怪物各有弱點
function hurtMonster(t, dmg, src = 'flash') {
  if (t.dead || !(t.hp > 0)) return;
  if (t.rm) { NetMon.hit(t, dmg, src); return; }   // 朋友算的怪物：傷害交給朋友扣（netmon.js）
  if (t.kind && (GRADE3[t.kind] || GRADE4[t.kind] || GRADE5[t.kind])) { dmg *= monsterDmgMult(t, src); if (dmg <= 0) return; }
  if (t.kind && GRADE6[t.kind]) dmg *= monsterDmgMult6(t, src);   // 第六關（world6.js）
  t.hp -= dmg * (kindOf(t) === 'tall' ? 0.5 : 1); // 「它」很耐打
  t.hitT = 0.3;
  if (t.hp <= 0) defeatMonster(t);
}
// 手電筒照著怪物時每一幀呼叫
function flashHurt(t, dt) {
  hurtMonster(t, FL_DPS * ((inMyBeam(t) ? flTier().dmg : 0) + (t.fbT > 0 ? t.fbD || 1 : 0)) * dt, 'flash');   // 兩支手電筒一起照，傷害加起來
  beamSpark(t, dt);
}
function beamSpark(t, dt) {
  if (Math.random() < dt * 12) G.fx.push({ type: 'spark', x: t.x + rand(-0.2, 0.2), y: t.y + rand(-0.2, 0.2), h: targetH(t) + rand(-0.3, 0.3), vx: rand(-0.4, 0.4), vy: rand(-0.4, 0.4), vh: rand(0, 0.8), life: 0.4, max: 0.4, color: [255, 240, 200] });
}
function defeatMonster(t) {
  const kind = kindOf(t);
  t.hp = 0; t.dead = true;
  defeatFx(t);
  if (kind === 'blob' && t.target) t.target.eaten = 0;
  if (kind === 'crawler') { G.ev.tvOn = false; G.ev.tvT = 0; }
  if (G.p.grabbed === t) G.p.grabbed = null;
  killCredit(t);
}
// 打倒怪物的煙、聲音（跟朋友一起玩時，朋友算的怪物被打倒了也是用這個）
function defeatFx(t) {
  const kind = kindOf(t);
  if (kind === 'flower') { puff(t.x, t.y, [70, 110, 60], 14, 1.2); Sound.play('dissolve'); }
  else if (kind === 'sunflower') { puff(t.x, t.y, [230, 200, 60], 16, 1.3); Sound.play('dissolve'); }
  else if (kind === 'shroom') { puff(t.x, t.y, [210, 60, 80], 20, 1.4); Sound.play('dissolve'); }
  else if (kind === 'grass') { puff(t.x, t.y, [70, 140, 60], 16, 1); Sound.play('dissolve'); }
  else if (kind === 'snail') { puff(t.x, t.y, [235, 150, 175], 24, 0.6); Sound.play('dissolve'); }
  else if (kind === 'balloon') { puff(t.x, t.y, [200, 20, 30], 12, 1.8); Sound.play('pop'); }
  else if (kind === 'stick') { puff(t.x, t.y, [40, 30, 20], 16, 1); Sound.play('burn'); }
  else if (kind === 'kronos') { puff(t.x, t.y, [120, 70, 170], 18, 1.2); Sound.play('crack'); }
  else if (kind === 'tyrant') { puff(t.x, t.y, [60, 40, 30], 26, 1.5); Sound.play('crack'); Sound.play('hiss', 0.5); G.shake = Math.max(G.shake, 0.6); }
  else if (kind === 'warlord') { puff(t.x, t.y, [200, 195, 185], 20, 1.4); Sound.play('armor'); Sound.play('dissolve'); }
  else if (kind === 'taowu') { puff(t.x, t.y, [90, 40, 120], 30, 1.4); Sound.play('roar', 0.5); Sound.play('dissolve'); }
  else if (kind === 'shake') { puff(t.x, t.y, [240, 235, 220], 14, 0.3); Sound.play('pop'); addMilk4(t.x, t.y); }
  else if (kind === 'mimic') { puff(t.x, t.y, [150, 20, 30], 22, 1.2); Sound.play('shriek', 0.6); Sound.play('dissolve'); }
  else if (kind === 'staff') { puff(t.x, t.y, [230, 200, 60], 18, 1.3); Sound.play('dissolve'); }
  else if (kind === 'hubert') { puff(t.x, t.y, [150, 150, 155], 26, 1.2); Sound.play('crack'); G.shake = Math.max(G.shake, 0.5); }
  else if (kind === 'ember') { puff(t.x, t.y, [200, 40, 30], 34, 1.6); Sound.play('roar', 0.5); Sound.play('dissolve'); for (let i = 0; i < 30; i++) G.fx.push({ type: 'ember', x: t.x, y: t.y, h: rand(0.5, 2.5), vx: rand(-2, 2), vy: rand(-2, 2), vh: rand(0, 2), life: 1, max: 1, color: pick([[255, 200, 60], [255, 120, 30], [255, 80, 20]]) }); }
  else { puff(t.x, t.y, [10, 6, 16], 18, targetH(t)); Sound.play('dissolve'); }
}
// 算你打倒了一隻：統計、掉東西、第一次打倒的提示
function killCredit(t) {
  const kind = kindOf(t);
  G.stats.dissolved++;
  onKill(t);
  if (kind === 'kronos') for (let i = 0; i < 2; i++) G.pickups.push({ x: t.x + rand(-0.4, 0.4), y: t.y + rand(-0.4, 0.4), id: 'charcoal', n: 1, t: Math.random() * 6 });
  const msg = {
    blob: '⚫ 黑球被打散了！', stick: '✏️ 火柴人被燒掉了！', balloon: '🎈 氣球破了！小丑找不到你了。', flower: '🌼 眼球花枯萎了。',
    woman: '😢 血淚女消散了！', momo: '🐦 鳥腳女被打跑了！', crawler: '📺 爬行女被打倒了，電視也關掉了！', clown: '🤡 小丑被打倒了！', tall: '👁️ 你打倒了「它」！',
    sunflower: '🌻 向日葵眼枯萎了。', shroom: '🍄 千眼菇被打爛了！', grass: '🌿 草叢人被打倒了！', snail: '🐌 大嘴觸角蟲被打倒了！', girl: '👧 眼花女孩消散了！',
    kronos: '🍄 蕈裂的蘑菇傘碎了！掉了 2 塊木炭。', tyrant: '🪨 熔岩暴君碎成了一堆石頭！', warlord: '⚔️ 墮落戰神倒下了，斗篷散落一地。', taowu: '👁️ 你打倒了檮杌・九瞳！',
    daydream: '☁️ 白日夢散成一片霧，消失了。', gaze: '📺 404視線閃了一下，變成一片雜訊不見了。', slice: '🐚 夢境切片的殼闔上了，沉進泥巴裡。', green: '🫛 綠溫室枯萎了，四張臉都睡得更沉了。', cradle: '👶 搖籃囈語的翅膀垂了下來，掉在草地上。', clone: '👥 複製人的六顆頭一起閉上了眼睛……', leak: '🧠 你打倒了記憶洩漏源！發光的記憶全部散開了。',
    smile6: '🙂 微笑傳染病的笑聲停了，像洩了氣的球一樣癟下去。', doctor6: '♨️ 沸騰先生冷掉了，變成一攤黑水。', cold6: '🦙 人頭怪物倒下了，地上的霜慢慢化掉。', teacher6: '👨‍🏫 「下——課——」老師倒下了。', m6: '🐀 實驗體 M-6 縮回黑暗裡，不見了。', plush6: '🧸 黑化布偶癱在地上，變回一件舊布偶裝。',
    shake: '🥛 葵氏奶昔破掉了。', mimic: '🩸 紅涎偽人倒下了……那個聲音不再叫你了。', staff: '👔 店員倒下了，名牌掉在地上。', hubert: '🕷️ Hubert 翻過來倒下了，八隻腳縮成一團！', ember: '👑 你打倒了燼皇！火燼熄滅了。',
  }[kind];
  if (msg && (BOSSES.includes(kind) || !G.ev['kill_' + kind])) { G.ev['kill_' + kind] = 1; toast(`${msg}（Lv.${t.lv}）`, 'good'); }
}

// ====================================================================
// 敵人
// ====================================================================
function spawnEnemy(kind, at) {
  const pos = at || findSpawn(['tall', 'woman', 'momo', 'balloon', 'snail', 'girl'].includes(kind) ? 12 : kind === 'stick' || kind === 'grass' ? 10 : 8);
  if (!pos) return null;
  const e = initHp({ kind, x: pos.x, y: pos.y, spawn: 1, wob: Math.random() * 10 }, kind);
  if (kind === 'blob') Object.assign(e, { size: 1, h: 0.4, eatT: 0, target: null, retarget: 0, slurpT: 0 });
  if (kind === 'woman') Object.assign(e, { cd: 0, sobT: 1, giggleT: 2, seen: false });
  if (kind === 'stick') Object.assign(e, { burn: 0, whistleT: 2 });
  if (kind === 'momo') Object.assign(e, { state: 'idle', cd: 0, stun: 0, stunCd: 0, hopT: 1, hopping: 0, air: 0, lost: 0 });
  if (kind === 'crawler') Object.assign(e, { emerge: 0, pauseT: 0, crawlT: 0 });
  if (kind === 'balloon') Object.assign(e, { burn: 0, squeakT: 3 });
  if (kind === 'clown') Object.assign(e, { chase: 8, laughT: 1 });
  if (kind === 'grass') Object.assign(e, { state: 'hidden', hidden: true, cd: 3, rise: 0, rustleT: 1, upT: 0, escape: 0, shine: 0, grabT: 0, lungeX: 0, lungeY: 0 });
  if (kind === 'snail') Object.assign(e, { retract: 0, retractCd: 0, chew: 0, trailT: 0 });
  if (kind === 'girl') Object.assign(e, { state: 'wander', blind: 0, blindCd: 0, plantT: rand(8, 14), humT: 2, seen: false, lost: 0 });
  // 第三世界的新怪物（js/world3.js）
  if (kind === 'kronos') Object.assign(e, { cd: 2, retreat: 0, thrust: 0, hits: 0, limpT: 0, cackleT: 2, face: 0 });
  if (kind === 'tyrant') Object.assign(e, { cd: 0, cooled: 0, stomp: 0, walked: 0, lavaT: 0.5, hum: 0, face: 0 });
  if (kind === 'warlord') Object.assign(e, { cd: 0, swing: 0, state: 'patrol', waitT: 0, stepT: 0, dragT: 1, face: Math.PI });
  if (kind === 'taowu') Object.assign(e, { cd: 0, roarT: 4, roar: 0, pounce: 0, pounceA: 0, blind: 0, eyes: Array.from({ length: TAOWU_EYES }, () => ({ shut: false })), eyeProg: 0, reopenT: 3, lit: false, wanderT: 0, wa: 0, stepT: 0, face: 0 });
  // 第四世界的新怪物（js/world4.js）
  if (kind === 'staff') Object.assign(e, { cd: 0, state: 'patrol', lost: 0, stepT: 0, face: Math.random() * 6, idle: false, look: null });
  if (kind === 'shake') Object.assign(e, { cd: 0, awake: false, spitT: 2, spit: 0, hopT: 0, face: 0 });
  if (kind === 'mimic') Object.assign(e, { cd: 0, state: 'wander', retreat: 0, shriekCd: 0, droolT: 0, knock: 0, knockTick: 0, face: 0 });
  if (kind === 'hubert') Object.assign(e, { cd: 2, raise: 0, smashCd: 0, swing: 0, hum: 0, face: 0 });
  if (kind === 'ember') Object.assign(e, { cd: 0, rainT: 8, rain: 0, vineT: 0, kneel: 0, haloT: 0, haloLit: false, face: 0 });
  // 第五世界的新怪物（js/world5.js）
  if (GRADE5[kind]) Object.assign(e, { cd: 2, face: 0, seen: false, shut: 0, snap: 0, bite: 0, dive: 0, back: 0 });
  if (GRADE6[kind]) Object.assign(e, { cd: 2, face: 0, seen: false, flashed: 0 });   // 第六關的新怪物（js/world6.js）
  G.enemies.push(e);
  return e;
}
function puff(x, y, color = [10, 6, 16], n = 14, h = 1) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = rand(0.3, 1.4);
    G.fx.push({ type: 'smoke', x, y, h: h + rand(-0.4, 0.4), vx: Math.cos(a) * s, vy: Math.sin(a) * s, vh: rand(-0.2, 0.7), life: rand(0.5, 1), max: 1, color });
  }
}
// 設計師第七次紙條：「所有關的怪物都是實體不會穿過去」。怪物和你、怪物和怪物的身體不會疊在一起：
// 太近就把你往外推（你後面是牆的話，換怪物退回去）；怪物之間各退一半。距離比咬人的距離短，所以怪物照樣咬得到你。
// 不算的：還在冒出來的、跳在半空中的、抓著你的、你站在比牠高很多的地方（屋頂上）、你坐著躺著或在爬梯子
const BODY_GAP = 0.52;
function solidBodies() {
  const p = G.p, es = G.enemies.filter(e => !e.dead && !(e.spawn > 0) && !((e.z || 0) > 1) && !FLY_KINDS.has(e.kind));
  if (!p.pose && !ride && !p.grabbed && mode === 'play') {
    const pz = (p.z || 0) - floorH(p.x, p.y);
    for (const e of es) {
      const dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy);
      if (d >= BODY_GAP || pz > 1.5) continue;
      const ux = d > 0.001 ? dx / d : -Math.cos(p.face), uy = d > 0.001 ? dy / d : -Math.sin(p.face), push = BODY_GAP - d, ox = p.x, oy = p.y;
      move(p, ux * push, uy * push, PLAYER_R);
      const left = push - Math.hypot(p.x - ox, p.y - oy);
      if (left > 0.01 && !e.rm) move(e, -ux * left, -uy * left, ENEMY_R);   // 你背後是牆：換牠退
    }
  }
  for (let i = 0; i < es.length; i++) for (let j = i + 1; j < es.length; j++) {
    const a = es[i], b = es[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
    if (d >= BODY_GAP || d < 0.001) continue;
    const k = (BODY_GAP - d) / 2 / d;
    if (!a.rm) move(a, -dx * k, -dy * k, ENEMY_R);
    if (!b.rm) move(b, dx * k, dy * k, ENEMY_R);
  }
}
const FLY_KINDS = new Set(['cradle', 'daydream', 'leak', 'ember']);   // 飄在空中的、太大的（一整片雲、22 公尺的巨頭）不擋路
function updateEnemies(dt) {
  const p = G.p, n = diffN();
  G.stare = Math.max(0, (G.stare || 0) - dt * 1.5);
  for (const e of G.enemies) {
    if (e.iceT > 0) e.iceT -= dt;
    if (p.frostT > 0) frostTouch(e);   // 永凍水晶梨：碰到你的怪物結冰（garden2.js）
    if (e.rm) { NetMon.remote(e, dt); continue; }   // 跟朋友一起玩：朋友算的怪物，照朋友送來的畫（netmon.js）
    NetMon.cur = e;   // 牠發出的聲音也送給朋友
    const air = outOfReach(e), inv0 = p.inv;   // 你站在牠碰不到的高處：這一隻這一幀打不到你（設計師第十次紙條：鬼不會憑空打人）
    if (air) { airGuard = true; p.inv = Math.max(p.inv || 0, 0.01); }
    monK = MON_FAST;
    updateEnemy(e, dt, n);
    monK = 1;
    if (air) { airGuard = false; p.inv = inv0; }
  }
  NetMon.cur = null;
  G.enemies = G.enemies.filter(e => !e.dead);
}
// 設計師第十次紙條「鬼不會憑空打人」：你的腳比怪物的頭還高（站在板子、屋頂、貨架、方塊上面），地上的怪物碰不到你。
// 很大的、會飛的怪物（REACH_H）照牠自己的高度算；跳到頭上的（e.z）從牠跳到的高度算
const REACH_H = { leak: 30, daydream: 9, cradle: 99, slice: 4, gaze: 4.5, green: 6, clone: 4, balloon: 4 };
let airGuard = false;
function outOfReach(e) {
  const p = G.p;
  if (!e.kind || p.grabbed === e) return false;
  if ((e.z || 0) - (p.z || 0) > 1.7 && !e.leap) return true;   // 牠在上面的板子上、你在底下（world4.js 的 climbTo4）
  const top = (e.z || 0) + (REACH_H[e.kind] || Math.max(1.3, targetH(e)));
  return (p.z || 0) - Math.max(0, floorH(p.x, p.y)) > top + 0.25;
}
function updateEnemy(e, dt, n) {
  const p = G.p;
  {
    e.wob += dt;
    if (e.fbT > 0) e.fbT -= dt;
    if (e.spawn > 0) e.spawn = Math.max(0, e.spawn - dt);
    if (e.stunT > 0) { // 被武器敲暈了：站著不動，也不會抓人
      e.stunT -= dt;
      if (G.p.grabbed === e) grassRelease(e, '🍳 打中牠了！草叢人放開了你的腳。');
      if (inBeam(e)) flashHurt(e, dt);
      return;
    }
    const edt = dt * (e.kind === 'snail' ? 1 : slimeFactor(e.x, e.y)); // 在黏液裡動作變慢（大嘴觸角蟲自己就黏黏的，不怕）
    if (SPECIAL_AI[e.kind]) { SPECIAL_AI[e.kind](e, edt); if (isW4() && !e.dead) bash4(e, edt); return; }   // 第四世界：路上擋著牆就打牆
    const beam = inBeam(e);
    const dir = chaseDir(e);
    let sp;
    if (e.kind === 'tall') sp = Math.min(1.5 + n * 0.012, 2.6) * (beam ? 0.8 : 1);
    else sp = Math.min(1.8 + n * 0.025, 3.6) * (e.kind === 'fast' ? 1.5 : 1) * (G.ev.alarm > 0 ? 1.4 : 1) * (beam ? 0.35 : 1);
    if (beam) { flashHurt(e, dt); if (e.dead) return; }
    if (e.spawn > 0) sp *= 0.3;
    move(e, dir.x * sp * edt, dir.y * sp * edt, ENEMY_R);

    if (isW4()) bash4(e, edt);
    if (Math.hypot(e.x - p.x, e.y - p.y) < 0.62 && e.spawn <= 0 && p.inv <= 0 && !(isW4() && wallBetweenPts4(e.x, e.y, p.x, p.y))) hurtPlayer(e);
  }
}
function hurtPlayer(e) {
  const p = G.p, n = diffN();
  if (e.kind === 'tall') {
    damage(35 + n * 0.15, 25);
    toast('「它」抓住了你！快逃！', 'warn');
    const pos = findSpawn(14);
    if (pos) { e.x = pos.x; e.y = pos.y; e.spawn = 1.5; }
  } else {
    damage(15 + n * 0.2, 12);
    e.dead = true; puff(e.x, e.y);
  }
  p.inv = 1;
}
// caught：算不算「被抓到」（會影響早晨禮物）；被種子打到之類的小傷不算
function damage(hp, san, caught = true) {
  const p = G.p;
  if (airGuard) return;   // 牠碰不到站在高處的你（updateEnemies）
  if (NetMon.cur && NetMon.cur.kind) G.killer = { kind: NetMon.cur.kind, at: G.time };   // 結束畫面要放「被什麼怪殺的照片」
  p.hp -= hp * D().dmg * (G.inv.amulet ? 0.5 : 1) * (G.hugged ? 0.5 : 1); // 護身符、被大白抱著：只扣一半的血（可以疊）
  p.san -= san * D().san;
  p.hurt = caught ? 1 : Math.max(p.hurt, 0.5); G.shake = Math.max(G.shake, caught ? 0.4 : 0.15);
  if (caught && G.nightStats && G.phase === 'night') G.nightStats.caught++;
  Sound.play('hurt');
}

// ====================================================================
// 新怪物：血淚女、黑球（依照草稿設計）
// ====================================================================
// 是否正在看著某個位置（水平角度＋沒有被牆擋住）
function lookedAt(e) {
  const p = G.p;
  if (Math.abs(p.pitch) > 0.95) return false;
  const dx = e.x - p.x, dy = e.y - p.y, d = Math.hypot(dx, dy);
  if (d > 14 || lookAngle(e.x, e.y) > 0.62) return false;
  return castRay(p.x, p.y, Math.atan2(dy, dx), d) >= d - 0.05;
}
const nearVol = d => clamp(1.1 - d / 12, 0.12, 1);

// 血淚女：你看著她就不會動，但盯著她理智會一直掉
function updateWoman(e, dt) {
  const p = G.p, n = diffN();
  const d = Math.hypot(e.x - p.x, e.y - p.y);
  e.cd = Math.max(0, e.cd - dt);
  if (inBeam(e)) { flashHurt(e, dt); if (e.dead) return; }
  e.seen = e.spawn <= 0 && lookedAt(e);
  if (e.seen) {
    const k = clamp(1.2 - d / 10, 0.3, 1);
    p.san -= (3 + n * 0.04) * k * D().san * dt;
    G.stare = Math.min(1, G.stare + dt * 3);
    e.giggleT -= dt;
    if (e.giggleT <= 0) { Sound.play('giggle', nearVol(d)); e.giggleT = rand(3, 6); }
    if (!G.ev.stareTip) { G.ev.stareTip = 1; toast('😢 你看著她時她不會動……但一直盯著她，理智會崩潰！', 'warn'); }
  } else if (e.cd <= 0) {
    const dir = chaseDir(e);
    const sp = Math.min(2.2 + n * 0.012, 3.3) * (e.spawn > 0 ? 0.3 : 1);
    move(e, dir.x * sp * dt, dir.y * sp * dt, ENEMY_R);
    e.sobT -= dt;
    if (e.sobT <= 0 && d < 12) { Sound.play('sob', nearVol(d)); e.sobT = rand(2.5, 4.5); }
  }
  if (d < 0.7 && e.spawn <= 0 && e.cd <= 0 && p.inv <= 0) {
    jumpscare();
    damage(25 + n * 0.15, 25);
    p.inv = 1.5;
    toast('😱 血淚女抓住了你！', 'warn');
    womanVanish(e, 14);
    e.cd = 10;
  }
}
function womanVanish(e, minDist) {
  puff(e.x, e.y, [40, 30, 40], 12, 1.3);
  const pos = findSpawn(minDist);
  if (pos) { e.x = pos.x; e.y = pos.y; }
  e.spawn = 1.5;
}

// 黑球：不追你，專門去吃燈，把燈泡吸掉一級（特殊燈泡直接吃掉）
const EAT_TIME = 6;
const isLitFixture = o => o.bulb > 0 && G.power;
function blobTarget(e) {
  let best = null, bd = Infinity;
  const tx = Math.floor(e.x), ty = Math.floor(e.y);
  for (const o of [...G.sockets, ...G.lamps]) {
    if (!isLitFixture(o)) continue;
    if (isW4() && G.home && !nearHome4(o.x + 0.5, o.y + 0.5)) continue;   // 第四世界：黑球只吃據點的燈
    if (G.enemies.some(b => b !== e && b.kind === 'blob' && b.target === o)) continue;
    const d = flowTo(o.x, o.y, 'blob')[ty][tx];
    if (d < bd) { bd = d; best = o; }
  }
  return best;
}
function updateBlob(e, dt) {
  const p = G.p, n = diffN();
  const R = 0.4 * e.size;
  const beam = inBeam(e);
  if (beam) { flashHurt(e, dt); if (e.dead) return; }
  e.retarget -= dt;
  if (!e.target || !isLitFixture(e.target) || e.retarget <= 0) {
    const nt = blobTarget(e);
    if (nt !== e.target) { if (e.target) e.target.eaten = 0; e.target = nt; e.eatT = 0; }
    e.retarget = 2;
  }
  let goalH = R;
  const slow = (beam ? 0.3 : 1) * (e.spawn > 0 ? 0.3 : 1);
  if (e.target) {
    const o = e.target, bp = bulbPos(o);
    const cx = o.x + 0.5, cy = o.y + 0.5;
    if (Math.hypot(cx - e.x, cy - e.y) < 0.55) {
      // 爬上去把燈包住
      goalH = bp.h - R * 0.2;
      move(e, (cx - e.x) * Math.min(1, dt * 3), (cy - e.y) * Math.min(1, dt * 3), ENEMY_R);
      if (e.h > goalH - 0.3) {
        if (!e.warned) { e.warned = true; toast(`⚫ 黑球正在吃${isW4() ? '你家' : o.room.name}的燈！快用手電筒照它！`, 'warn'); }
        e.eatT += dt * (beam ? 0.3 : 1);
        o.eaten = e.eatT / EAT_TIME;
        e.slurpT -= dt;
        if (e.slurpT <= 0) { Sound.play('slurp', nearVol(Math.hypot(e.x - p.x, e.y - p.y))); e.slurpT = 1.3; }
        // 光被吸進去的粒子
        if (Math.random() < dt * 25) {
          const a = Math.random() * Math.PI * 2, rr = rand(0.5, 0.9), hh = rand(-0.4, 0.4);
          G.fx.push({ type: 'spark', x: bp.x + Math.cos(a) * rr, y: bp.y + Math.sin(a) * rr, h: bp.h + hh, vx: -Math.cos(a) * rr * 2, vy: -Math.sin(a) * rr * 2, vh: -hh * 2, life: 0.5, max: 0.5, color: bulbRGB(o.bulb) });
        }
        if (e.eatT >= EAT_TIME) eatBulb(e, o);
      }
    } else {
      const dir = pathDir(e, flowTo(o.x, o.y, 'blob'), cx, cy, 0.15);
      const sp = Math.min(1.3 + n * 0.012, 2.2) * slow;
      move(e, dir.x * sp * dt, dir.y * sp * dt, ENEMY_R);
    }
  } else {
    // 沒有亮著的燈：慢慢跟著你
    const dir = chaseDir(e);
    move(e, dir.x * 1.2 * slow * dt, dir.y * 1.2 * slow * dt, ENEMY_R);
  }
  e.h += clamp(goalH - e.h, -2.5 * dt, 2.5 * dt);
  // 撞到玩家會被彈開
  const d = Math.hypot(e.x - p.x, e.y - p.y);
  if (e.h < 1.1 && d < 0.35 + R && e.spawn <= 0 && p.inv <= 0) {
    damage(8 + n * 0.1, 10);
    p.inv = 1;
    const a = Math.atan2(e.y - p.y, e.x - p.x);
    move(e, Math.cos(a) * 1.2, Math.sin(a) * 1.2, ENEMY_R);
    Sound.play('plop');
  }
}
function eatBulb(e, o) {
  const old = o.bulb;
  o.bulb = isSpecialBulb(old) ? 0 : old - 1; // 特殊燈泡被吃掉就直接消失
  o.eaten = 0; o.dying = 0;
  e.eatT = 0; e.target = null; e.retarget = 0; e.warned = false;
  e.size = Math.min(1.7, e.size + 0.15);
  Sound.play('gulp');
  const bp = bulbPos(o);
  puff(bp.x, bp.y, [20, 10, 30], 10, bp.h);
  toast(`⚫ 黑球吞掉了${isW4() ? '你家' : o.room.name}的光！${bulbName(old)} → ${o.bulb ? bulbName(o.bulb) : '燈泡沒了'}`, 'warn');
}

// 被血淚女抓到時，她的臉會撲到畫面上
let jsTimer = 0;
function jumpscare(draw = drawWomanFace) {
  const cj = $('jumpscare'), c = cj.getContext('2d');
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  cj.width = Math.round(innerWidth * dpr); cj.height = Math.round(innerHeight * dpr);
  const g = c.createRadialGradient(cj.width / 2, cj.height / 2, 0, cj.width / 2, cj.height / 2, Math.max(cj.width, cj.height) * 0.7);
  g.addColorStop(0, '#3a0006'); g.addColorStop(1, '#000');
  c.fillStyle = g; c.fillRect(0, 0, cj.width, cj.height);
  const S = Math.min(cj.width, cj.height) * 1.15;
  c.save(); c.translate((cj.width - S) / 2, (cj.height - S) / 2 + S * 0.04);
  draw(c, S);
  c.restore();
  cj.classList.remove('show'); void cj.offsetWidth;
  cj.classList.add('show');
  Sound.play('scream');
  G.shake = 0.8;
  clearTimeout(jsTimer);
  jsTimer = setTimeout(() => cj.classList.remove('show'), 900);
}

// 血淚女的臉（依照草稿：亂亂的長黑髮、螺旋眼、血淚、裂得很寬的大嘴）
// 畫在 S×S 的範圍裡；3D 貼圖和驚嚇畫面共用
function drawWomanFace(c, S) {
  let sd = 20260928;
  const r = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
  c.save();
  c.scale(S / 512, S / 512);
  c.lineCap = 'round'; c.lineJoin = 'round';
  // 後面的一大團黑髮
  c.fillStyle = '#121014';
  c.beginPath();
  c.moveTo(256, 30);
  c.bezierCurveTo(88, 26, 38, 170, 42, 330);
  c.bezierCurveTo(44, 420, 58, 480, 68, 512);
  c.lineTo(444, 512);
  c.bezierCurveTo(454, 480, 468, 420, 470, 330);
  c.bezierCurveTo(474, 170, 424, 26, 256, 30);
  c.fill();
  for (let i = 0; i < 160; i++) {
    const side = i % 2 ? 1 : -1;
    const sx = 256 + side * r() * 120, sy = 36 + r() * 40;
    const ex = 256 + side * (140 + r() * 88), ey = 300 + r() * 212;
    const gg = 38 + r() * 50 | 0;
    c.strokeStyle = `rgba(${gg},${gg - 4},${gg + 6},${0.45 + r() * 0.4})`;
    c.lineWidth = 1.5 + r() * 2.5;
    c.beginPath(); c.moveTo(sx, sy);
    c.bezierCurveTo(sx + side * (60 + r() * 60), sy + 20, ex + side * r() * 30, ey - 200, ex + (r() - 0.5) * 30, ey);
    c.stroke();
  }
  // 臉
  const fg = c.createRadialGradient(256, 290, 40, 256, 300, 190);
  fg.addColorStop(0, '#ece6dc'); fg.addColorStop(0.75, '#d6cec3'); fg.addColorStop(1, '#a89e94');
  c.fillStyle = fg;
  c.beginPath(); c.ellipse(256, 300, 150, 178, 0, 0, Math.PI * 2); c.fill();
  c.strokeStyle = 'rgba(70,64,60,.8)'; c.lineWidth = 2.5; c.stroke();
  // 眼睛：紅色眼眶、布滿血絲、螺旋眼珠
  const eyePath = (ex, ey) => {
    c.beginPath();
    c.moveTo(ex - 50, ey + 2);
    c.quadraticCurveTo(ex, ey - 44, ex + 50, ey + 2);
    c.quadraticCurveTo(ex, ey + 36, ex - 50, ey + 2);
    c.closePath();
  };
  for (const ex of [192, 320]) {
    const ey = 256;
    c.fillStyle = 'rgba(60,30,40,.28)'; c.beginPath(); c.ellipse(ex, ey + 6, 60, 44, 0, 0, 7); c.fill();
    eyePath(ex, ey); c.fillStyle = '#f4efe6'; c.fill();
    c.strokeStyle = 'rgba(190,30,40,.6)'; c.lineWidth = 1.3;
    for (let k = 0; k < 6; k++) {
      const sg = k % 2 ? 1 : -1;
      c.beginPath(); c.moveTo(ex + sg * 46, ey + (r() - 0.5) * 10); c.lineTo(ex + sg * (30 + r() * 8), ey + (r() - 0.5) * 16); c.stroke();
    }
    c.fillStyle = '#b9b6b2'; c.beginPath(); c.arc(ex, ey, 25, 0, 7); c.fill();
    c.strokeStyle = '#3d3a3a'; c.lineWidth = 2.6;
    c.beginPath();
    for (let a = 0; a < Math.PI * 7; a += 0.1) {
      const rr = 3 + a, px = ex + Math.cos(a) * rr, py = ey + Math.sin(a) * rr;
      if (a === 0) c.moveTo(px, py); else c.lineTo(px, py);
    }
    c.stroke();
    c.fillStyle = '#111'; c.beginPath(); c.arc(ex, ey, 4, 0, 7); c.fill();
    c.strokeStyle = '#a3261f'; c.lineWidth = 4.5; eyePath(ex, ey); c.stroke();
    c.lineWidth = 3; c.beginPath(); c.moveTo(ex - 44, ey - 16); c.quadraticCurveTo(ex, ey - 56, ex + 46, ey - 14); c.stroke();
  }
  // 大嘴：兩排波浪狀的牙齦和牙齒
  const mx0 = 146, mx1 = 366, my0 = 352, my1 = 450, rad = [36, 36, 50, 50];
  c.beginPath(); c.roundRect(mx0, my0, mx1 - mx0, my1 - my0, rad);
  c.fillStyle = '#3a0508'; c.fill();
  c.save(); c.clip();
  c.fillStyle = '#c24a58';
  c.beginPath(); c.moveTo(mx0, my0);
  for (let x = mx0; x <= mx1; x += 8) c.lineTo(x, my0 + 22 + Math.sin(x * 0.18) * 5);
  c.lineTo(mx1, my0); c.closePath(); c.fill();
  c.strokeStyle = '#7a5a4c'; c.lineWidth = 1.5;
  for (let x = mx0 + 6; x < mx1 - 6; x += 17) {
    const top = my0 + 19 + Math.sin(x * 0.18) * 5;
    c.fillStyle = '#eee5d6';
    c.beginPath(); c.moveTo(x, top); c.lineTo(x + 15, top); c.lineTo(x + 13, top + 20 + r() * 6); c.quadraticCurveTo(x + 7.5, top + 30, x + 2, top + 20); c.closePath(); c.fill(); c.stroke();
  }
  c.fillStyle = '#c24a58';
  c.beginPath(); c.moveTo(mx0, my1);
  for (let x = mx0; x <= mx1; x += 8) c.lineTo(x, my1 - 20 + Math.sin(x * 0.18 + 1.5) * 5);
  c.lineTo(mx1, my1); c.closePath(); c.fill();
  for (let x = mx0 + 14; x < mx1 - 10; x += 17) {
    const bot = my1 - 17 + Math.sin(x * 0.18 + 1.5) * 5;
    c.fillStyle = '#e6dccb';
    c.beginPath(); c.moveTo(x, bot); c.lineTo(x + 14, bot); c.lineTo(x + 12, bot - 18 - r() * 6); c.quadraticCurveTo(x + 7, bot - 26, x + 2, bot - 18); c.closePath(); c.fill(); c.stroke();
  }
  c.restore();
  c.strokeStyle = '#b3121b'; c.lineWidth = 6;
  c.beginPath(); c.roundRect(mx0, my0, mx1 - mx0, my1 - my0, rad); c.stroke();
  c.lineWidth = 4; c.beginPath(); c.moveTo(mx0 - 12, my0 + 2); c.quadraticCurveTo(256, my0 - 16, mx1 + 12, my0 + 2); c.stroke();
  // 血淚（從眼睛一路流過嘴巴）與嘴角的血
  c.strokeStyle = '#9e0f18'; c.fillStyle = '#9e0f18';
  for (const [x0, y0, len] of [[168, 280, 190], [208, 282, 130], [298, 282, 205], [340, 280, 120]]) {
    c.lineWidth = 6;
    c.beginPath(); c.moveTo(x0, y0);
    c.bezierCurveTo(x0 + 4, y0 + len * 0.3, x0 - 4, y0 + len * 0.7, x0 + 2, y0 + len);
    c.stroke();
    c.beginPath(); c.ellipse(x0 + 2, y0 + len + 5, 6, 9, 0, 0, 7); c.fill();
  }
  for (const [x, len] of [[mx0 + 8, 60], [mx1 - 8, 48]]) {
    c.lineWidth = 5; c.beginPath(); c.moveTo(x, my1 - 6); c.lineTo(x + 2, my1 + len); c.stroke();
    c.beginPath(); c.ellipse(x + 2, my1 + len + 4, 5, 8, 0, 0, 7); c.fill();
  }
  // 瀏海與垂在臉旁的髮絲
  for (let i = 0; i < 80; i++) {
    const x = 118 + r() * 276;
    const end = 165 + r() * 42 * (1 - Math.abs(x - 256) / 260);
    const gg = 18 + r() * 40 | 0;
    c.strokeStyle = `rgba(${gg},${gg - 2},${gg + 4},${0.7 + r() * 0.3})`;
    c.lineWidth = 2 + r() * 3.5;
    c.beginPath(); c.moveTo(x + (r() - 0.5) * 20, 60 + r() * 30);
    c.quadraticCurveTo(x + (r() - 0.5) * 30, 140, x + (r() - 0.5) * 24, end);
    c.stroke();
  }
  for (const side of [-1, 1]) for (let i = 0; i < 30; i++) {
    const x = 256 + side * (112 + r() * 44);
    const gg = 18 + r() * 36 | 0;
    c.strokeStyle = `rgba(${gg},${gg - 2},${gg + 4},${0.75 + r() * 0.25})`;
    c.lineWidth = 2 + r() * 3;
    c.beginPath(); c.moveTo(x - side * 10, 110 + r() * 40);
    c.bezierCurveTo(x + side * 14, 260, x - side * 12, 380, x + side * (r() * 24), 470 + r() * 42);
    c.stroke();
  }
  c.restore();
}

// ====================================================================
// 第二批怪物（依照草稿設計）：火柴人、眼球花、爬行女、鳥腳女、小丑
// ====================================================================
const MAX_PLANTS = { eye: 6, sunflower: 6, shroom: 6 };  // 每種植物怪最多幾朵
const HOP_DUR = 0.32;
const TV_FLOOR = { x: 15, y: 16.5 };            // 電視前面的地板
const tvEmergeTime = () => Math.max(8, 18 - diffN() * 0.25);
// 植物怪：eye 眼球花、sunflower 向日葵眼、shroom 千眼菇
const newPlant = (x, y, ptype = 'eye') => ({ x, y, ptype, watch: 0, burn: 0, alarm: 0, sees: false, grow: 0, lock: 0, spitT: 1, shut: 0, face: 0, lightT: 0 });
const newFlower = (x, y, ptype = 'eye') => { const pl = newPlant(x, y, ptype); return initHp(pl, plantKind(pl)); };
const plantCount = ptype => G.flowers.filter(f => (f.ptype || 'eye') === ptype).length;

function playerNoise() { return Math.max(G.p.noise || 0, G.p.noiseBurst || 0); }
function makeNoise(r) { if (G) G.p.noiseBurst = Math.max(G.p.noiseBurst || 0, r); }
function findSpawnNear(cx, cy, rMin, rMax) {
  for (let i = 0; i < 60; i++) {
    const a = Math.random() * Math.PI * 2, d = rand(rMin, rMax);
    const x = Math.floor(cx + Math.cos(a) * d), y = Math.floor(cy + Math.sin(a) * d);
    if (!inMap(x, y) || isSolid(x, y) || tiles[y][x] !== 1) continue;
    if (flow && flow[y][x] === Infinity) continue;
    return { x: x + 0.5, y: y + 0.5 };
  }
  return null;
}

// ---------- 火柴人：會穿牆，被手電筒照到會燒起來 ----------
function updateStick(e, dt) {
  const p = G.p, n = diffN();
  const dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy) || 0.001;
  if (inBeam(e)) {
    e.burn = Math.min(1.4, e.burn + dt);
    if (Math.random() < dt * 30) G.fx.push({ type: 'ember', x: e.x + rand(-0.2, 0.2), y: e.y + rand(-0.2, 0.2), h: rand(0.2, 1.7), vx: rand(-0.2, 0.2), vy: rand(-0.2, 0.2), vh: rand(0.6, 1.4), life: rand(0.5, 1), max: 1, color: pick([[255, 200, 60], [255, 120, 30], [255, 80, 20]]) });
    flashHurt(e, dt);
    if (e.dead) return;
  } else e.burn = Math.max(0, e.burn - dt * 0.3);
  const sp = Math.min(1.1 + n * 0.008, 1.8) * (e.spawn > 0 ? 0.3 : 1) * (e.burn > 0 ? 0.5 : 1);
  e.x = clamp(e.x + dx / d * sp * monK * dt, 0.5, MAP_W - 0.5);
  e.y = clamp(e.y + dy / d * sp * monK * dt, 0.5, MAP_H - 0.5);
  e.whistleT -= dt;
  if (e.whistleT <= 0 && d < 12) { Sound.play('whistle', nearVol(d)); e.whistleT = rand(5, 8); }
  if (d < 0.6 && e.spawn <= 0 && p.inv <= 0) {
    damage(12 + n * 0.1, 20); p.inv = 1;
    e.dead = true; puff(e.x, e.y);
    toast('✏️ 火柴人笑著抱住了你……', 'warn');
  }
}

// ---------- 眼球花：長在屋子裡不會動，盯著你 3 秒就尖叫、把黑影叫過來 ----------
// 這一格能不能長植物怪（不能是牆、家具、燈具，也不能太靠近別的植物）
function plantSpotOk(x, y, gap = 2) {
  if (!inMap(x, y) || isSolid(x, y) || tiles[y][x] !== 1) return false;
  if ([...G.sockets, ...G.lamps].some(o => o.x === x && o.y === y)) return false;
  return !G.flowers.some(f => Math.hypot(f.x - x - 0.5, f.y - y - 0.5) < gap);
}
function spawnFlower(ptype = 'eye', near = null) {
  if (plantCount(ptype) >= MAX_PLANTS[ptype]) return false;
  if (!flow) computeFlow();
  for (let i = 0; i < 80; i++) {
    let x, y;
    if (near) { const a = Math.random() * Math.PI * 2, d = rand(near.r0 || 1, near.r1 || 3); x = Math.floor(near.x + Math.cos(a) * d); y = Math.floor(near.y + Math.sin(a) * d); }
    else { const r = pick(ROOMS); x = r.x + Math.floor(Math.random() * r.w); y = r.y + Math.floor(Math.random() * r.h); }
    if (!plantSpotOk(x, y, near ? 1.4 : 2) || flow[y][x] === Infinity || (!near && flow[y][x] < 5)) continue;
    const f = newFlower(x + 0.5, y + 0.5, ptype);
    G.flowers.push(f);
    return f;
  }
  return false;
}
function updateFlowers(dt) {
  const p = G.p, night = G.phase === 'night';
  let watching = 0;
  for (const f of G.flowers) {
    // 千眼菇白天長出來的小菇，到了晚上才會長大
    if (f.sprout) { if (night) { f.grow = Math.min(1, f.grow + dt * 0.15); if (f.grow >= 1) f.sprout = false; } }
    else f.grow = Math.min(1, f.grow + dt * 0.5);
    if (f.ptype === 'sunflower') { updateSunflower(f, dt, night); continue; }
    if (f.ptype === 'shroom') { updateShroom(f, dt, night); continue; }
    f.alarm = Math.max(0, f.alarm - dt);
    f.sees = false;
    if (!night || f.grow < 1) { f.watch = 0; continue; }
    const d = Math.hypot(f.x - p.x, f.y - p.y);
    if (d < 7 && inBeam(f)) {
      f.burn = Math.min(1.5, f.burn + dt);
      flashHurt(f, dt);
      if (f.dead) continue;
    } else f.burn = Math.max(0, f.burn - dt * 0.5);
    f.sees = d < 9 && castRay(f.x, f.y, Math.atan2(p.y - f.y, p.x - f.x), d) >= d - 0.05;
    if (f.sees) {
      watching++;
      f.watch += dt;
      if (f.watch >= 3) { flowerAlarm(f, d); f.watch = -5; }
    } else f.watch = f.watch < 0 ? Math.min(0, f.watch + dt) : Math.max(0, f.watch - dt);
  }
  if (watching) p.san -= Math.min(watching, 2) * 1.5 * D().san * dt;
  G.flowers = G.flowers.filter(f => !f.dead);
}
function flowerAlarm(f, d) {
  f.alarm = 1.5;
  G.ev.alarm = 6;
  Sound.play('shriek', nearVol(d));
  const pos = findSpawnNear(G.p.x, G.p.y, 4, 8);
  if (pos) { const e = spawnEnemy('shadow', pos); if (e) e.spawn = 0.6; }
  toast('👁️ 眼球花盯著你尖叫！黑影朝你衝過來了！', 'warn');
}
function pullFlower(f) {
  const i = G.flowers.indexOf(f);
  if (i < 0) return;
  G.flowers.splice(i, 1);
  puff(f.x, f.y, f.ptype === 'sunflower' ? [220, 190, 60] : [70, 110, 60], 10, 0.8);
  Sound.play('pickup');
  makeNoise(3);
  toast(f.ptype === 'sunflower' ? '🌻 你把向日葵眼連根拔掉了。' : '🌼 你把眼球花連根拔掉了。', 'good');
}

// ---------- 爬行女：電視自己打開，不關掉她就會從螢幕爬出來 ----------
function tvOff() {
  G.ev.tvOn = false; G.ev.tvT = 0;
  Sound.play('click');
  const c = G.enemies.find(e => e.kind === 'crawler' && !e.rm);   // 朋友的電視爬出來的不算
  if (c) { c.dead = true; puff(c.x, c.y, [20, 20, 30], 14, 0.4); toast('📺 你關掉了電視，她被吸回螢幕裡了！', 'good'); }
  else toast('📺 你把電視關掉了。', 'good');
}
function updateTV(dt) {
  const ev = G.ev;
  if (!ev.tvOn) return;
  ev.tvT += dt;
  if (!G.enemies.some(e => e.kind === 'crawler' && !e.rm) && ev.tvT >= tvEmergeTime()) {
    const e = spawnEnemy('crawler', { x: TV_FLOOR.x, y: TV_FLOOR.y });
    if (e) {
      e.emerge = 2.2; e.spawn = 0;
      Sound.play('sob', 0.6);
      toast('📺 有東西從電視裡爬出來了！快去把電視關掉！', 'warn');
    }
  }
}
function updateCrawler(e, dt) {
  const p = G.p, n = diffN(), d = Math.hypot(e.x - p.x, e.y - p.y);
  if (e.emerge > 0) { e.emerge -= dt; return; }
  if (inBeam(e)) { flashHurt(e, dt); if (e.dead) return; }
  if (e.pauseT > 0) e.pauseT -= dt; // 一頓一頓地爬
  else {
    const sp = Math.min(2.5 + n * 0.012, 3.4) * (inBeam(e) ? 0.45 : 1);
    const dir = chaseDir(e);
    move(e, dir.x * sp * dt, dir.y * sp * dt, ENEMY_R);
    if (Math.random() < dt * 1.2) e.pauseT = rand(0.1, 0.35);
  }
  e.crawlT -= dt;
  if (e.crawlT <= 0 && d < 10) { Sound.play('crawl', nearVol(d)); e.crawlT = rand(0.35, 0.6); }
  if (d < 0.7 && p.inv <= 0) {
    jumpscare(drawCrawlerFace);
    damage(25 + n * 0.15, 20); p.inv = 1.5;
    toast('📺 爬行女抓住了你的腳！她又爬回電視裡了……', 'warn');
    e.dead = true; G.ev.tvT = 0;
  }
}

// ---------- 鳥腳女：眼睛不好，靠聲音找人；一跳一跳地追；手電筒照眼鏡會暫時看不見 ----------
function setMomoTarget(e, x, y) {
  const tx = Math.floor(x), ty = Math.floor(y);
  if (e.ftx !== tx || e.fty !== ty) { e.ftx = tx; e.fty = ty; e.flow = computeFlowFrom(tx, ty); }
  e.tx = x; e.ty = y;
}
function pickWander(e) {
  for (let i = 0; i < 20; i++) {
    const x = Math.floor(e.x + rand(-6, 6)), y = Math.floor(e.y + rand(-6, 6));
    if (inMap(x, y) && !isSolid(x, y) && tiles[y][x] === 1) { setMomoTarget(e, x + 0.5, y + 0.5); e.lost = 0; return; }
  }
  setMomoTarget(e, e.x, e.y);
}
function updateMomo(e, dt) {
  const p = G.p, n = diffN(), d = Math.hypot(e.x - p.x, e.y - p.y);
  e.cd = Math.max(0, e.cd - dt); e.stun = Math.max(0, e.stun - dt); e.stunCd = Math.max(0, e.stunCd - dt);
  const beam = d < 8 && inBeam(e);
  if (beam) { flashHurt(e, dt); if (e.dead) return; }
  if (e.stunCd <= 0 && beam) {
    e.stun = 2.5; e.stunCd = 6; e.hopping = 0; e.air = 0;
    Sound.play('cackle', nearVol(d) * 0.6);
    if (!G.ev.momoStunTip) { G.ev.momoStunTip = 1; toast('🐦 手電筒照到她的眼鏡反光，她暫時看不見了！', 'good'); }
  }
  if (e.cd <= 0 && e.stun <= 0 && d <= playerNoise()) {
    if (e.state !== 'hunt') Sound.play('cackle', nearVol(d));
    e.state = 'hunt'; e.lost = 0;
    setMomoTarget(e, p.x, p.y);
  }
  if (e.stun > 0 || e.cd > 0) { e.air = 0; return; }
  if (e.hopping > 0) {
    e.hopping -= dt;
    e.air = Math.sin(Math.PI * (1 - Math.max(0, e.hopping) / HOP_DUR));
    const dist = e.state === 'hunt' ? 2.6 : 0.9;
    // 跳的途中也沿著路線轉彎，才不會在門口衝過頭撞牆
    const dir = pathDir(e, e.flow, e.tx, e.ty, 0);
    if (Math.hypot(e.tx - e.x, e.ty - e.y) > 0.3) move(e, dir.x * dist / HOP_DUR * dt, dir.y * dist / HOP_DUR * dt, ENEMY_R);
    if (e.hopping <= 0) { e.air = 0; Sound.play('hop', nearVol(d)); e.hopT = e.state === 'hunt' ? 0.45 : 1.3; }
  } else {
    e.hopT -= dt;
    if (Math.hypot(e.tx - e.x, e.ty - e.y) < 0.7) {
      // 到了卻沒再聽到聲音：四處張望，然後隨便走走
      e.lost += dt;
      if (e.lost > 2.5) { e.state = 'idle'; pickWander(e); }
    } else if (e.hopT <= 0) e.hopping = HOP_DUR;
  }
  if (d < 0.8 && p.inv <= 0 && e.spawn <= 0) {
    damage(30 + n * 0.15, 15); p.inv = 1.2;
    Sound.play('cackle');
    toast('🐦 鳥腳女抓到你了！她咯咯笑著跳走了……', 'warn');
    const pos = findSpawn(12);
    puff(e.x, e.y, [30, 25, 30], 10, 1);
    if (pos) { e.x = pos.x; e.y = pos.y; }
    e.cd = 8; e.state = 'idle'; e.spawn = 1; e.hopping = 0; e.air = 0;
    pickWander(e);
  }
}

// ---------- 小丑：先飄來一顆紅氣球；氣球碰到你，小丑就出現在你背後 ----------
function updateBalloon(e, dt) {
  const p = G.p, n = diffN(), d = Math.hypot(e.x - p.x, e.y - p.y);
  if (d < 9 && inBeam(e)) {
    e.burn = Math.min(1, e.burn + dt);
    flashHurt(e, dt);
    if (e.dead) return;
  } else e.burn = Math.max(0, e.burn - dt * 0.5);
  const sp = Math.min(0.9 + n * 0.006, 1.5) * (e.spawn > 0 ? 0.3 : 1);
  const dir = chaseDir(e);
  move(e, dir.x * sp * dt, dir.y * sp * dt, 0.2);
  e.squeakT -= dt;
  if (e.squeakT <= 0 && d < 10) { Sound.play('laugh', nearVol(d) * 0.5); e.squeakT = rand(6, 10); }
  if (d < 0.8 && e.spawn <= 0) { e.dead = true; Sound.play('pop'); clownAppears(); }
}
// 氣球破了：小丑突然出現在你面前（鏡頭正前方大約 1 公尺，看得到他的上半身和臉），0.6 秒後撲上來嚇你、扣血，
// 然後笑著往後退，再追你一下子（設計師：「小丑會突然出現在你面前然後嚇死你，血量會減少」）
const CLOWN_POP = 0.6, CLOWN_BACK = 1.2;
function clownAppears() {
  const p = G.p;
  if (p.pose) standUp();
  let pos = null;
  // 先找正前方 1 公尺，被牆或家具擋住就稍微偏一點、近一點
  for (const dist of [1.0, 0.85, 1.25]) {
    for (const da of [0, 0.25, -0.25, 0.5, -0.5]) {
      const a = p.face + da, x = p.x + Math.cos(a) * dist, y = p.y + Math.sin(a) * dist;
      if (!hits(x, y, ENEMY_R) && castRay(p.x, p.y, a, dist) >= dist - 0.05) { pos = { x, y }; break; }
    }
    if (pos) break;
  }
  // 前面整個被擋住：出現在旁邊，鏡頭轉過去看他
  if (!pos) pos = findSpawnNear(p.x, p.y, 1, 2) || { x: p.x, y: p.y };
  const e = spawnEnemy('clown', pos);
  if (!e) return;
  e.spawn = 0; e.pop = CLOWN_POP; e.back = 0;
  if (Math.hypot(e.x - p.x, e.y - p.y) > 0.05) p.face = Math.atan2(e.y - p.y, e.x - p.x);
  p.pitch = clamp(p.pitch, -0.15, 0.1);
  Sound.play('laugh');
  toast('🤡 氣球破了……小丑就站在你面前！', 'warn');
}
function updateClown(e, dt) {
  const p = G.p, n = diffN(), d = Math.hypot(e.x - p.x, e.y - p.y);
  // 剛出現：站在你面前盯著你，然後撲上來（驚嚇畫面、扣血），再笑著往後退
  if (e.pop > 0) {
    e.pop -= dt;
    if (e.pop <= 0) {
      jumpscare(drawClownFace);
      damage(40 + n * 0.15, 20); p.inv = 1.5;
      Sound.play('stab');
      toast('🤡 小丑撲到你面前嚇你，刀子劃過你的手臂！快跑到燈光下！', 'warn');
      e.back = CLOWN_BACK; e.chase = 6; e.laughT = 0.3;
    }
    return;
  }
  if (e.back > 0) {
    e.back -= dt;
    const a = Math.atan2(e.y - p.y, e.x - p.x);
    move(e, Math.cos(a) * 1.6 * dt, Math.sin(a) * 1.6 * dt, ENEMY_R);
    e.laughT -= dt;
    if (e.laughT <= 0) { Sound.play('laugh', nearVol(d)); e.laughT = 2; }
    return;
  }
  e.chase -= dt;
  if (inBeam(e)) { flashHurt(e, dt); if (e.dead) return; }
  if (e.chase <= 0) {
    e.dead = true; puff(e.x, e.y, [30, 20, 30], 14, 1);
    Sound.play('laugh', nearVol(d) * 0.7);
    toast('🤡 小丑笑著消失在黑暗裡……');
    return;
  }
  const sp = Math.min(3.3 + n * 0.01, 4.2) * (e.spawn > 0 ? 0.3 : 1);
  const dir = chaseDir(e);
  move(e, dir.x * sp * dt, dir.y * sp * dt, ENEMY_R);
  e.laughT -= dt;
  if (e.laughT <= 0) { Sound.play('laugh', nearVol(d)); e.laughT = rand(2, 3.5); }
  if (d < 0.7 && e.spawn <= 0 && p.inv <= 0) {
    jumpscare(drawClownFace);
    damage(35 + n * 0.15, 15); p.inv = 1.5;
    Sound.play('stab');
    toast('🤡 小丑的刀劃過你的手臂！', 'warn');
    e.dead = true;
  }
}

// 每種特殊怪物自己的行為
const SPECIAL_AI = {
  woman: (e, dt) => updateWoman(e, dt), blob: (e, dt) => updateBlob(e, dt), stick: updateStick,
  momo: updateMomo, crawler: updateCrawler, balloon: updateBalloon, clown: updateClown,
  grass: updateGrass, snail: updateSnail, girl: updateGirl,   // 第二世界（js/world2.js）
  kronos: updateKronos, tyrant: updateTyrant, warlord: updateWarlord, taowu: updateTaowu,   // 第三世界（js/world3.js）
  staff: updateStaff, shake: updateShake, mimic: updateMimic, hubert: updateHubert, ember: updateEmber,   // 第四世界（js/world4.js）
  daydream: updateDaydream5, gaze: updateGaze5, slice: updateSlice5, green: updateGreen5, cradle: updateCradle5, clone: updateClone5, leak: updateLeak5,   // 第五世界（js/world5.js）
  smile6: updateSmile6, doctor6: updateDoctor6, cold6: updateCold6, teacher6: updateTeacher6, m6: updateM6, plush6: updatePlush6,   // 第六關（js/world6.js）
};

// ====================================================================
// 怪物的臉（2D 畫法；3D 貼圖、驚嚇畫面、怪物圖鑑共用）
// ====================================================================
function seeded(seed) { let s = seed; return () => ((s = (s * 16807) % 2147483647) / 2147483647); }

// 眼白上的血絲（眼球花、向日葵眼的 3D 貼圖和圖鑑共用）：從外圍往瞳孔長，彎彎曲曲、越長越細、會分岔；
// 粗的暗紅、細的鮮紅，底下還有一層糊糊的深層血管，外圍再撒一些很短的微血管
// (cx, cy) 瞳孔中心、r0 長到這裡就停（虹膜外面一點）、r1 從這一圈開始長、n 幾條、sc 線條粗細倍數
// wrap：球面貼圖的寬度，畫到左右邊緣時從另一邊接回來
// 一小段一小段先收集起來，同顏色同粗細的合成一筆畫（幾千小段分開畫很慢；模糊也只做一次）
function drawVeins(c, cx, cy, r0, r1, n, seed, sc = 1, wrap = 0) {
  const r = seeded(seed), groups = new Map();
  const add = (style, w, x0, y0, x1, y1) => {
    const key = style + '|' + Math.max(0.25, Math.round(w * 4) / 4);
    let b = groups.get(key);
    if (!b) groups.set(key, b = []);
    for (const o of wrap ? [0, wrap, -wrap] : [0]) {
      if (o > 0 && Math.min(x0, x1) > 12 * sc) continue;
      if (o < 0 && Math.max(x0, x1) < wrap - 12 * sc) continue;
      b.push(x0 + o, y0, x1 + o, y1);
    }
  };
  // 粗的先畫、細的畫在上面
  const flush = ctx => {
    ctx.lineCap = 'round';
    for (const [key, b] of [...groups].sort((p, q) => q[0].split('|')[1] - p[0].split('|')[1])) {
      const [style, w] = key.split('|');
      ctx.strokeStyle = style; ctx.lineWidth = +w; ctx.beginPath();
      for (let i = 0; i < b.length; i += 4) { ctx.moveTo(b[i], b[i + 1]); ctx.lineTo(b[i + 2], b[i + 3]); }
      ctx.stroke();
    }
    groups.clear();
  };
  const grow = (x, y, a, w, life, depth, deep) => {
    for (let s = 0; s < life; s++) {
      let da = Math.atan2(cy - y, cx - x) - a;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      a += da * 0.08 + (r() - 0.5) * 0.75;
      const st = (2.6 + r() * 2.6) * sc, nx = x + Math.cos(a) * st, ny = y + Math.sin(a) * st;
      if (Math.hypot(nx - cx, ny - cy) < r0 + r() * 8 * sc) break;
      const k = Math.round(Math.min(1, w / (3 * sc)) * 5) / 5;
      if (deep) add(`rgba(120,30,60,${(0.16 + 0.1 * k).toFixed(2)})`, w * 2.6, x, y, nx, ny);
      else add(`rgba(${150 + (1 - k) * 60 | 0},${18 + (1 - k) * 30 | 0},${30 + (1 - k) * 22 | 0},${(0.65 + 0.3 * k).toFixed(2)})`, w, x, y, nx, ny);
      if (depth < 3 && r() < 0.11 + depth * 0.05) grow(nx, ny, a + (r() < 0.5 ? -1 : 1) * (0.45 + r() * 0.7), w * (0.5 + r() * 0.2), (life - s) * (0.4 + r() * 0.3) | 0, depth + 1, deep);
      x = nx; y = ny; w = Math.max(0.5 * sc, w * (0.95 - r() * 0.03));
    }
  };
  const roots = [];
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2, rr = r1 * (0.82 + r() * 0.2);
    roots.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, a + Math.PI + (r() - 0.5) * 0.9, (2.2 + r() * 2.8) * sc, 26 + r() * 22 | 0]);
  }
  // 深層血管：畫在另一張畫布上，整張模糊一次再貼回來
  for (const v of roots.slice(0, n / 2 | 0)) grow(v[0] + (r() - 0.5) * 10 * sc, v[1] + (r() - 0.5) * 10 * sc, v[2] + 0.4, v[3], v[4] * 0.7 | 0, 1, true);
  const off = document.createElement('canvas'), m = c.getTransform();
  off.width = c.canvas.width; off.height = c.canvas.height;
  const oc = off.getContext('2d', { willReadFrequently: true }); // 用 CPU 畫：在 GPU 畫布上畫幾千小段再讀回來很慢
  oc.setTransform(m); flush(oc);
  c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.filter = `blur(${(1.5 * sc * Math.hypot(m.a, m.b)).toFixed(2)}px)`; c.drawImage(off, 0, 0); c.restore();
  for (const v of roots) grow(...v, 0, false);
  for (let i = 0; i < n * 3; i++) {
    const a = r() * Math.PI * 2, rr = r1 * (0.7 + r() * 0.35);
    grow(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, a + Math.PI + (r() - 0.5) * 2, 0.8 * sc, 4 + r() * 6 | 0, 3, false);
  }
  c.save(); flush(c); c.restore();
}

// 火柴人：皺皺髒髒、畫歪了的紙臉；塗得黑黑的空洞眼眶裡是紅色直線眼睛，流下紅色的蠟筆淚；
// 咧到耳朵的大笑臉，嘴裡兩排歪歪的尖牙（越開心越可怕）
function drawStickFace(c, S) {
  const r = seeded(913);
  c.save(); c.scale(S / 512, S / 512); c.lineCap = 'round'; c.lineJoin = 'round';
  const cx = 256, cy = 236, rad = a => 212 + Math.sin(a * 3 + 1) * 7 + Math.sin(a * 7 + 2) * 3;
  const face = (j = 0) => {
    c.beginPath();
    for (let i = 0; i <= 72; i++) { const a = i / 72 * Math.PI * 2, rr = rad(a) + (r() - 0.5) * j; c.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); }
    c.closePath();
  };
  // 往下流的紅色蠟筆痕
  const drip = (x, y, len, w, col = '#b3141b') => {
    c.strokeStyle = col; c.fillStyle = col; c.lineWidth = w;
    c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x + (r() - 0.5) * 6, y + len * 0.6, x + (r() - 0.5) * 4, y + len); c.stroke();
    c.beginPath(); c.ellipse(x, y + len + w * 0.3, w * 0.75, w, 0, 0, 7); c.fill();
  };
  // 髒髒的紙
  const pg = c.createRadialGradient(cx - 30, cy - 40, 30, cx, cy, 230);
  pg.addColorStop(0, '#efeadd'); pg.addColorStop(0.7, '#d9d1bf'); pg.addColorStop(1, '#b9ae97');
  face(); c.fillStyle = pg; c.fill();
  c.save(); face(); c.clip();
  for (let i = 0; i < 9; i++) {
    const x = 80 + r() * 352, y = 70 + r() * 340, rr = 20 + r() * 60, g = c.createRadialGradient(x, y, 0, x, y, rr);
    g.addColorStop(0, `rgba(${110 + r() * 40 | 0},${90 + r() * 30 | 0},60,${0.1 + r() * 0.16})`); g.addColorStop(1, 'rgba(110,90,60,0)');
    c.fillStyle = g; c.fillRect(x - rr, y - rr, rr * 2, rr * 2);
  }
  // 摺過的痕跡
  c.strokeStyle = 'rgba(95,85,70,.35)'; c.lineWidth = 2;
  for (let i = 0; i < 3; i++) {
    let x = 40, y = 120 + i * 120 + r() * 40;
    c.beginPath(); c.moveTo(x, y);
    while (x < 480) { x += 30 + r() * 40; y += (r() - 0.5) * 40; c.lineTo(x, y); }
    c.stroke();
  }
  c.restore();
  // 用黑筆描了好幾次的歪輪廓
  for (let k = 0; k < 3; k++) { face(9); c.strokeStyle = `rgba(18,16,16,${0.9 - k * 0.2})`; c.lineWidth = 8 - k * 2.5; c.stroke(); }
  // 眼睛：黑黑的空洞眼眶，被原子筆一圈一圈塗過，中間是紅色直線眼睛
  for (const [ex, ey] of [[180, 168], [334, 164]]) {
    const g = c.createRadialGradient(ex, ey, 6, ex, ey, 64);
    g.addColorStop(0, 'rgba(6,4,4,1)'); g.addColorStop(0.5, 'rgba(8,6,6,.95)'); g.addColorStop(1, 'rgba(14,10,10,0)');
    c.fillStyle = g; c.beginPath(); c.ellipse(ex, ey, 60, 70, 0, 0, 7); c.fill();
    c.strokeStyle = 'rgba(10,8,8,.75)'; c.lineWidth = 2.5;
    c.beginPath();
    for (let a = 0; a < Math.PI * 12; a += 0.3) { const rr = 14 + r() * 30; c.lineTo(ex + Math.cos(a) * rr, ey + Math.sin(a) * rr * 1.2); }
    c.stroke();
    c.strokeStyle = '#d4201e';
    for (let k = 0; k < 3; k++) { c.lineWidth = 11 - k * 3; c.beginPath(); c.moveTo(ex + (r() - 0.5) * 7, ey - 46 + r() * 8); c.lineTo(ex + (r() - 0.5) * 7, ey + 38 + r() * 8); c.stroke(); }
    drip(ex + (r() - 0.5) * 6, ey + 42, 70 + r() * 70, 7, '#c41a1c');
    drip(ex + 6 + r() * 6, ey + 40, 30 + r() * 30, 5, '#c41a1c');
  }
  // 咧到耳朵的大嘴
  const P0 = [92, 262], P1 = [256, 318], P2 = [420, 254], B1 = [380, 446], B0 = [256, 452], B2 = [132, 446];
  const mouth = () => { c.beginPath(); c.moveTo(...P0); c.quadraticCurveTo(...P1, ...P2); c.quadraticCurveTo(...B1, ...B0); c.quadraticCurveTo(...B2, ...P0); c.closePath(); };
  const q = (a, b, d, t) => [(1 - t) * (1 - t) * a[0] + 2 * (1 - t) * t * b[0] + t * t * d[0], (1 - t) * (1 - t) * a[1] + 2 * (1 - t) * t * b[1] + t * t * d[1]];
  mouth(); c.fillStyle = '#120507'; c.fill();
  c.save(); mouth(); c.clip();
  const g = c.createRadialGradient(256, 380, 10, 256, 380, 140);
  g.addColorStop(0, 'rgba(90,0,8,.7)'); g.addColorStop(1, 'rgba(90,0,8,0)');
  c.fillStyle = g; c.fillRect(100, 260, 320, 200);
  c.fillStyle = '#e6dfc8'; c.strokeStyle = '#2a2018'; c.lineWidth = 2.5;
  const tooth = (x, y, w, h) => { c.beginPath(); c.moveTo(x - w / 2, y); c.lineTo(x + (r() - 0.5) * w * 0.5, y + h); c.lineTo(x + w / 2, y); c.closePath(); c.fill(); c.stroke(); };
  for (let i = 0; i < 15; i++) { const [x, y] = q(P0, P1, P2, 0.04 + i / 14 * 0.92); tooth(x, y - 6, 20 + r() * 8, 26 + r() * 30); }
  for (let i = 0; i < 12; i++) {
    const t = 0.08 + i / 11 * 0.84, [x, y] = t < 0.5 ? q(P2, B1, B0, t * 2) : q(B0, B2, P0, t * 2 - 1);
    tooth(x, y + 6, 20 + r() * 8, -(22 + r() * 26));
  }
  c.restore();
  // 紅蠟筆塗了兩次的嘴唇，嘴角裂到臉頰
  for (let k = 0; k < 2; k++) {
    c.save(); c.translate((r() - 0.5) * 5, (r() - 0.5) * 5);
    mouth(); c.strokeStyle = `rgba(${178 + k * 20},${18 + k * 6},24,.9)`; c.lineWidth = 9 - k * 3; c.stroke();
    c.restore();
  }
  c.strokeStyle = '#a8141a'; c.lineWidth = 6;
  c.beginPath(); c.moveTo(...P0); c.quadraticCurveTo(76, 236, 88, 206); c.moveTo(...P2); c.quadraticCurveTo(438, 228, 428, 198); c.stroke();
  drip(124, 420, 60, 6); drip(330, 448, 44, 7); drip(408, 300, 54, 5);
  c.restore();
}
// 鳥腳女：直直的長黑髮、方框眼鏡後面凸出的大眼睛、長鼻子、裂到兩頰的 V 字嘴
// bare：3D 用的臉，頭髮只畫到太陽穴（垂下來的長髮另外用會飄的 3D 髮束做）
function drawMomoFace(c, S, bare = false) {
  const r = seeded(777);
  c.save(); c.scale(S / 512, S / 512); c.lineCap = 'round'; c.lineJoin = 'round';
  c.fillStyle = '#111013';
  c.beginPath(); c.moveTo(256, 36);
  c.bezierCurveTo(120, 36, 92, 120, 92, 220); c.lineTo(84, 512); c.lineTo(428, 512); c.lineTo(420, 220);
  c.bezierCurveTo(420, 120, 392, 36, 256, 36); c.fill();
  for (let i = 0; i < 90; i++) {
    const x = 96 + r() * 320, g = 30 + r() * 40 | 0;
    c.strokeStyle = `rgba(${g},${g - 3},${g + 5},.7)`; c.lineWidth = 1.5 + r() * 2;
    c.beginPath(); c.moveTo(256 + (x - 256) * 0.5, 44 + Math.abs(x - 256) * 0.25);
    c.quadraticCurveTo(x, 200, x + (x - 256) * 0.05, 512); c.stroke();
  }
  if (bare) {
    c.globalCompositeOperation = 'destination-out';
    const fade = c.createLinearGradient(0, 190, 0, 270);
    fade.addColorStop(0, 'rgba(0,0,0,0)'); fade.addColorStop(1, 'rgba(0,0,0,1)');
    c.fillStyle = fade; c.fillRect(0, 190, 512, 322);
    c.globalCompositeOperation = 'source-over';
  }
  const fg = c.createRadialGradient(256, 270, 30, 256, 290, 190);
  fg.addColorStop(0, '#ebe3d6'); fg.addColorStop(0.8, '#d4cabb'); fg.addColorStop(1, '#a99f92');
  c.fillStyle = fg; c.beginPath(); c.ellipse(256, 290, 122, 172, 0, 0, Math.PI * 2); c.fill();
  c.strokeStyle = 'rgba(70,64,60,.7)'; c.lineWidth = 2.5; c.stroke();
  for (let i = 0; i < 60; i++) {
    const sd = i % 2 ? 1 : -1, x0 = 256 + sd * r() * 12, x1 = 256 + sd * (40 + r() * 100), g = 20 + r() * 35 | 0;
    c.strokeStyle = `rgba(${g},${g - 2},${g + 4},.9)`; c.lineWidth = 2 + r() * 3;
    c.beginPath(); c.moveTo(x0, 60); c.quadraticCurveTo(x1 - sd * 10, 110, x1, 150 + r() * 60); c.stroke();
  }
  for (const ex of [204, 308]) {
    const ey = 236;
    c.fillStyle = 'rgba(80,50,50,.35)'; c.beginPath(); c.ellipse(ex, ey, 40, 34, 0, 0, 7); c.fill();
    c.fillStyle = '#f6f1e8'; c.beginPath(); c.arc(ex, ey, 29, 0, 7); c.fill();
    c.strokeStyle = 'rgba(190,40,40,.55)'; c.lineWidth = 1.3;
    for (let k = 0; k < 7; k++) { const a = r() * Math.PI * 2; c.beginPath(); c.moveTo(ex + Math.cos(a) * 28, ey + Math.sin(a) * 28); c.lineTo(ex + Math.cos(a) * 17, ey + Math.sin(a) * 17); c.stroke(); }
    c.fillStyle = '#2a2420'; c.beginPath(); c.arc(ex + 2, ey + 1, 13, 0, 7); c.fill();
    c.fillStyle = '#000'; c.beginPath(); c.arc(ex + 2, ey + 1, 6, 0, 7); c.fill();
    c.fillStyle = 'rgba(255,255,255,.8)'; c.beginPath(); c.arc(ex - 4, ey - 6, 3.5, 0, 7); c.fill();
  }
  c.strokeStyle = '#141414'; c.lineWidth = 9;
  for (const ex of [204, 308]) { c.beginPath(); c.roundRect(ex - 46, 204, 92, 64, 10); c.stroke(); }
  c.lineWidth = 7; c.beginPath(); c.moveTo(250, 232); c.quadraticCurveTo(256, 224, 262, 232);
  c.moveTo(158, 226); c.lineTo(134, 220); c.moveTo(354, 226); c.lineTo(378, 220); c.stroke();
  c.strokeStyle = 'rgba(90,70,60,.8)'; c.lineWidth = 4;
  c.beginPath(); c.moveTo(252, 262); c.lineTo(246, 340); c.quadraticCurveTo(256, 352, 270, 340); c.stroke();
  c.fillStyle = '#b3121b';
  c.beginPath(); c.moveTo(124, 294); c.quadraticCurveTo(200, 362, 256, 414); c.quadraticCurveTo(312, 362, 388, 294);
  c.quadraticCurveTo(312, 348, 256, 390); c.quadraticCurveTo(200, 348, 124, 294); c.fill();
  c.strokeStyle = '#5a0508'; c.lineWidth = 3;
  c.beginPath(); c.moveTo(130, 298); c.quadraticCurveTo(200, 356, 256, 402); c.quadraticCurveTo(312, 356, 382, 298); c.stroke();
  c.restore();
}
// 爬行女：灰藍色的臉被長髮蓋住，只露出一隻眼睛和紅色的嘴
// bare：3D 用的臉（蓋在臉上的長髮另外用會動的 3D 髮束做）：只畫頭頂的頭髮，
// 臉兩邊被頭髮擋住的地方暗一點，另一隻眼睛是黑黑的眼窩（頭髮晃開時才看得到）
function drawCrawlerFace(c, S, bare = false) {
  const r = seeded(4321);
  c.save(); c.scale(S / 512, S / 512); c.lineCap = 'round';
  const fg = c.createRadialGradient(270, 250, 30, 256, 270, 200);
  fg.addColorStop(0, '#a3afb8'); fg.addColorStop(0.8, '#7e8b95'); fg.addColorStop(1, '#56626c');
  c.fillStyle = fg; c.beginPath(); c.ellipse(256, 270, 140, 175, 0, 0, Math.PI * 2); c.fill();
  if (bare) {
    c.save(); c.clip();
    const sg = c.createLinearGradient(116, 0, 396, 0);
    sg.addColorStop(0, 'rgba(12,16,22,.8)'); sg.addColorStop(0.4, 'rgba(12,16,22,.3)'); sg.addColorStop(0.5, 'rgba(12,16,22,0)');
    sg.addColorStop(0.78, 'rgba(12,16,22,0)'); sg.addColorStop(1, 'rgba(12,16,22,.75)');
    c.fillStyle = sg; c.fillRect(0, 0, 512, 512);
    c.fillStyle = 'rgba(10,10,16,.85)'; c.beginPath(); c.ellipse(204, 238, 40, 26, -0.1, 0, 7); c.fill();
    c.restore();
  }
  c.fillStyle = 'rgba(20,20,30,.55)'; c.beginPath(); c.ellipse(304, 232, 46, 30, 0.1, 0, 7); c.fill();
  c.fillStyle = '#ecebe6'; c.beginPath(); c.ellipse(304, 232, 30, 17, 0.1, 0, 7); c.fill();
  c.strokeStyle = 'rgba(180,40,40,.6)'; c.lineWidth = 1.2;
  for (let k = 0; k < 5; k++) { c.beginPath(); c.moveTo(278 + r() * 6, 226 + r() * 12); c.lineTo(290 + r() * 4, 230 + r() * 6); c.stroke(); }
  c.fillStyle = '#111'; c.beginPath(); c.arc(300, 232, 7, 0, 7); c.fill();
  c.fillStyle = '#2a0406'; c.beginPath(); c.ellipse(272, 366, 44, 20, -0.08, 0, 7); c.fill();
  c.strokeStyle = '#b01520'; c.lineWidth = 7; c.beginPath(); c.ellipse(272, 366, 46, 22, -0.08, 0, 7); c.stroke();
  if (bare) {
    // 頭頂的頭髮，髮際線參差不齊；幾根細細的頭髮飄過臉上
    c.fillStyle = '#121014';
    c.beginPath(); c.moveTo(110, 210); c.bezierCurveTo(100, 30, 412, 30, 402, 210);
    for (let x = 402; x >= 110; x -= 12) c.lineTo(x, 132 + Math.abs(x - 256) * 0.32 + Math.sin(x * 0.11) * 8 + r() * 14);
    c.closePath(); c.fill();
    for (let i = 0; i < 70; i++) {
      const x = 120 + r() * 272, g = 14 + r() * 30 | 0, y1 = 150 + Math.abs(x - 256) * 0.3 + r() * 40;
      c.strokeStyle = `rgba(${g},${g - 2},${g + 4},.85)`; c.lineWidth = 1.5 + r() * 2.5;
      c.beginPath(); c.moveTo(256 + (x - 256) * 0.5, 50 + r() * 20); c.quadraticCurveTo(x, 110, x + (r() - 0.5) * 10, y1); c.stroke();
    }
    c.strokeStyle = 'rgba(15,14,18,.8)'; c.lineWidth = 1.6;
    for (let i = 0; i < 4; i++) { const x = 252 + r() * 80; c.beginPath(); c.moveTo(x, 140); c.bezierCurveTo(x + 10, 240, x - 12, 320, x + 4, 400 + r() * 80); c.stroke(); }
    c.restore();
    return;
  }
  c.save();
  c.beginPath(); c.rect(0, 0, 512, 512);
  c.ellipse(304, 232, 40, 26, 0.1, 0, Math.PI * 2);
  c.ellipse(272, 366, 54, 30, -0.08, 0, Math.PI * 2);
  c.clip('evenodd');
  for (let i = 0; i < 230; i++) {
    const x = 60 + r() * 392, g = 14 + r() * 30 | 0;
    c.strokeStyle = `rgba(${g},${g - 2},${g + 4},${0.75 + r() * 0.25})`; c.lineWidth = 2 + r() * 3.5;
    c.beginPath(); c.moveTo(256 + (x - 256) * 0.4, 26 + r() * 20);
    c.bezierCurveTo(x + (r() - 0.5) * 40, 180, x + (r() - 0.5) * 40, 340, x + (r() - 0.5) * 30, 512);
    c.stroke();
  }
  c.restore();
  c.strokeStyle = 'rgba(15,14,18,.85)'; c.lineWidth = 2;
  for (let i = 0; i < 7; i++) { const x = 250 + r() * 90; c.beginPath(); c.moveTo(x, 150); c.bezierCurveTo(x + 10, 260, x - 10, 330, x + 6, 512); c.stroke(); }
  c.restore();
}
// 小丑：白色的臉、歪戴的小禮帽、紅色眼妝、張得大大的紅嘴、脖子上的皺摺領
function drawClownFace(c, S) {
  c.save(); c.scale(S / 512, S / 512); c.lineCap = 'round'; c.lineJoin = 'round';
  const fg = c.createRadialGradient(256, 280, 40, 256, 300, 190);
  fg.addColorStop(0, '#f7f3ec'); fg.addColorStop(0.8, '#e2dcd2'); fg.addColorStop(1, '#bdb5aa');
  c.fillStyle = fg; c.beginPath(); c.ellipse(256, 300, 150, 170, 0, 0, Math.PI * 2); c.fill();
  c.strokeStyle = 'rgba(80,70,65,.7)'; c.lineWidth = 3; c.stroke();
  c.save(); c.translate(296, 124); c.rotate(0.18);
  c.fillStyle = '#1b1a1d'; c.beginPath(); c.ellipse(0, 22, 90, 20, 0, 0, 7); c.fill();
  c.fillRect(-52, -72, 104, 94);
  c.save(); c.beginPath(); c.rect(-52, -72, 104, 94); c.clip();
  c.strokeStyle = 'rgba(110,110,118,.55)'; c.lineWidth = 3;
  for (let x = -150; x < 60; x += 14) { c.beginPath(); c.moveTo(x, 22); c.lineTo(x + 100, -72); c.stroke(); }
  c.restore();
  c.restore();
  for (const ex of [198, 314]) {
    const ey = 258;
    c.fillStyle = '#c8141e';
    c.beginPath(); c.moveTo(ex, ey - 58); c.lineTo(ex + 17, ey); c.lineTo(ex, ey + 64); c.lineTo(ex - 17, ey); c.closePath(); c.fill();
    c.fillStyle = '#fff'; c.beginPath(); c.ellipse(ex, ey, 27, 18, 0, 0, 7); c.fill();
    c.strokeStyle = '#c8141e'; c.lineWidth = 3; c.stroke();
    c.fillStyle = '#120808'; c.beginPath(); c.arc(ex, ey + 2, 10, 0, 7); c.fill();
    c.strokeStyle = '#1b1a1d'; c.lineWidth = 4; c.beginPath(); c.moveTo(ex - 30, ey - 36); c.quadraticCurveTo(ex, ey - 64, ex + 30, ey - 38); c.stroke();
  }
  c.fillStyle = '#c8141e';
  c.beginPath(); c.moveTo(146, 358); c.quadraticCurveTo(256, 326, 366, 358); c.quadraticCurveTo(352, 474, 256, 480); c.quadraticCurveTo(160, 474, 146, 358); c.fill();
  c.fillStyle = '#2a0306';
  c.beginPath(); c.moveTo(174, 372); c.quadraticCurveTo(256, 350, 338, 372); c.quadraticCurveTo(324, 452, 256, 456); c.quadraticCurveTo(188, 452, 174, 372); c.fill();
  c.fillStyle = '#efe8da';
  for (let x = 190; x < 320; x += 19) { const y = 364 + Math.pow((x + 9 - 256) / 80, 2) * 8; c.fillRect(x, y, 15, 17); }
  c.fillStyle = '#8a1e2a'; c.beginPath(); c.ellipse(256, 440, 44, 15, 0, 0, 7); c.fill();
  c.fillStyle = '#ece8e0'; c.strokeStyle = 'rgba(90,85,80,.8)'; c.lineWidth = 2.5;
  for (let i = 0; i < 9; i++) { c.beginPath(); c.ellipse(96 + i * 40, 504, 26, 18, 0, 0, 7); c.fill(); c.stroke(); }
  c.restore();
}

// ====================================================================
// 怪物圖鑑：卡片上是遊戲裡的 3D 怪物（會做動作，render3d.js 的 Renderer.book）；WebGL 不行時用下面的 2D 縮圖
// ====================================================================
function thumbShadow(eye, crouch) {
  return (c, S) => {
    c.save(); c.scale(S / 200, S / 200);
    c.fillStyle = '#050307';
    c.beginPath(); c.ellipse(100, crouch ? 145 : 125, 44, crouch ? 42 : 66, 0, 0, 7); c.fill();
    c.beginPath(); c.arc(100, crouch ? 96 : 56, 27, 0, 7); c.fill();
    c.shadowColor = eye; c.shadowBlur = 14; c.fillStyle = eye;
    for (const x of [90, 110]) { c.beginPath(); c.arc(x, crouch ? 96 : 56, 4.5, 0, 7); c.fill(); }
    c.restore();
  };
}
function thumbTall(c, S) {
  c.save(); c.scale(S / 200, S / 200);
  c.fillStyle = '#050307'; c.strokeStyle = '#050307'; c.lineCap = 'round';
  c.beginPath(); c.ellipse(100, 110, 16, 62, 0, 0, 7); c.fill();
  c.beginPath(); c.ellipse(100, 36, 13, 17, 0, 0, 7); c.fill();
  c.lineWidth = 6; c.beginPath(); c.moveTo(88, 62); c.quadraticCurveTo(66, 120, 72, 190); c.moveTo(112, 62); c.quadraticCurveTo(134, 120, 128, 190);
  c.moveTo(94, 160); c.lineTo(92, 198); c.moveTo(106, 160); c.lineTo(108, 198); c.stroke();
  c.shadowColor = '#ff2030'; c.shadowBlur = 12; c.fillStyle = '#ff2030';
  for (const x of [94, 106]) { c.beginPath(); c.arc(x, 36, 3.5, 0, 7); c.fill(); }
  c.restore();
}
function thumbBlob(c, S) {
  c.save(); c.scale(S / 200, S / 200);
  c.fillStyle = '#0b0a0d';
  c.beginPath();
  for (let a = 0; a <= Math.PI * 2 + 0.01; a += 0.2) { const rr = 70 + Math.sin(a * 3 + 1) * 7 + Math.sin(a * 5) * 4; c.lineTo(100 + Math.cos(a) * rr, 105 + Math.sin(a) * rr * 0.9); }
  c.closePath(); c.fill();
  c.save(); c.clip();
  c.strokeStyle = 'rgba(80,76,86,.8)'; c.lineWidth = 2;
  c.beginPath();
  for (let y = 30; y < 190; y += 12) { c.moveTo(20, y); for (let x = 20; x < 180; x += 12) { c.lineTo(x + 6, y - 14); c.lineTo(x + 12, y); } }
  c.stroke();
  c.restore();
  c.strokeStyle = '#ff5a46'; c.fillStyle = '#ff4030'; c.lineWidth = 2.5;
  for (const x of [86, 112]) { c.beginPath(); c.arc(x, 100, 8, 0, 7); c.stroke(); c.beginPath(); c.arc(x, 100, 3.5, 0, 7); c.fill(); }
  c.restore();
}
function thumbStick(c, S) {
  c.save(); c.scale(S / 200, S / 200);
  c.strokeStyle = '#e8e4dc'; c.lineWidth = 3.5; c.lineCap = 'round'; c.lineJoin = 'round';
  c.beginPath();
  c.moveTo(100, 64); c.lineTo(100, 128);
  c.moveTo(100, 128); c.lineTo(88, 162); c.lineTo(80, 196);
  c.moveTo(100, 128); c.lineTo(116, 160); c.lineTo(126, 194);
  c.moveTo(100, 82); c.lineTo(80, 114); c.lineTo(72, 156);
  c.moveTo(72, 156); c.lineTo(64, 172); c.moveTo(72, 156); c.lineTo(71, 174); c.moveTo(72, 156); c.lineTo(78, 171);
  c.moveTo(100, 82); c.lineTo(134, 74); c.lineTo(148, 38);
  c.moveTo(148, 38); c.lineTo(140, 20); c.moveTo(148, 38); c.lineTo(151, 18); c.moveTo(148, 38); c.lineTo(160, 24);
  c.stroke();
  c.translate(96, 36); c.rotate(-0.28); c.translate(-32, -32); drawStickFace(c, 64);
  c.restore();
}
function thumbFlower(c, S) {
  c.save(); c.scale(S / 200, S / 200); c.lineCap = 'round';
  c.strokeStyle = '#4f8a4a'; c.lineWidth = 5; c.beginPath(); c.moveTo(100, 196); c.quadraticCurveTo(108, 140, 100, 92); c.stroke();
  c.fillStyle = '#9fd4a8'; c.strokeStyle = '#3f8f5a'; c.lineWidth = 2;
  for (const s of [-1, 1]) { c.beginPath(); c.ellipse(100 + s * 34, 138, 34, 12, s * -0.45, 0, 7); c.fill(); c.stroke(); }
  const eg = c.createRadialGradient(100, 58, 18, 100, 58, 44);
  eg.addColorStop(0, '#f6efe8'); eg.addColorStop(1, '#e3b4ab');
  c.fillStyle = eg; c.beginPath(); c.arc(100, 58, 44, 0, 7); c.fill();
  c.save(); c.clip(); drawVeins(c, 100, 58, 15, 46, 14, 2468, 0.45); c.restore();
  c.fillStyle = '#6b6560'; c.beginPath(); c.arc(100, 58, 12, 0, 7); c.fill();
  c.strokeStyle = '#1a1614'; c.lineWidth = 1.5; c.beginPath();
  for (let a = 0; a < Math.PI * 5; a += 0.2) { const rr = 1 + a * 0.6; c.lineTo(100 + Math.cos(a) * rr, 58 + Math.sin(a) * rr); }
  c.stroke();
  c.restore();
}
function thumbClown(c, S) {
  c.save(); c.scale(S / 200, S / 200);
  c.strokeStyle = '#ccc'; c.lineWidth = 1; c.beginPath(); c.moveTo(168, 150); c.lineTo(160, 70); c.stroke();
  c.fillStyle = '#d4101e'; c.beginPath(); c.ellipse(166, 44, 24, 30, 0.15, 0, 7); c.fill();
  c.translate(-8, 16); drawClownFace(c, 180);
  c.restore();
}
// grade：九級裡的哪一級（GRADES，data.js）。第一世界：黑影、火柴人、眼球花是鬼兵；衣櫃怪、黑球是鬼差；血淚女、小丑、鳥腳女是厲鬼；爬行女是鬼將；「它」是鬼王。
// 第二世界：向日葵眼鬼兵、千眼菇和草叢人鬼差、大嘴觸角蟲厲鬼、眼花女孩鬼王。第三世界照設計圖：蕈裂紫色鬼將級、熔岩暴君和墮落戰神黃色判官級、檮杌橘色羅剎級
// 第五世界的怪物縮圖（沒有 3D 的時候）：暗色的圓、怪物的顏色、一個圖示
const thumb5 = (icon, col) => (c, S) => {
  const g = c.createRadialGradient(S / 2, S / 2, 4, S / 2, S / 2, S / 2); g.addColorStop(0, col); g.addColorStop(1, '#0b0810');
  c.fillStyle = g; c.fillRect(0, 0, S, S);
  c.font = `${S * 0.45}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(icon, S / 2, S / 2 + 4);
};
const BESTIARY = [
  { name: '黑影', night: 1, grade: 'soldier', kind: 'shadow', in: [1, 2, 3, 5, 6], draw: thumbShadow('#ff3344'), desc: '到處追你，燈光也擋不住牠。手電筒照著牠會一直扣血，平底鍋一敲就散掉。' },
  { name: '火柴人', night: INTRO.stick, grade: 'soldier', kind: 'stick', in: [1, 2, 3], draw: thumbStick, desc: '會穿牆，一邊吹口哨一邊朝你揮手走過來，走得很慢。紙做的身體被手電筒照到就會燒起來。' },
  { name: '衣櫃怪', night: 2, grade: 'runner', kind: 'fast', draw: thumbShadow('#ffd23a', true), in: [1, 3], desc: '衣櫃晃動時沒去按住 E 壓住門，就會衝出來，速度很快。' },
  { name: '黑球', night: INTRO.blob, grade: 'runner', kind: 'blob', in: [1, 2, 3, 4, 5], draw: thumbBlob, desc: '不追你，專門去吃燈，每吃一次燈泡降一級，特殊燈泡會直接被吃掉。用手電筒照牠、用彈弓打牠。' },
  { name: '眼球花', night: INTRO.flower, grade: 'soldier', flower: 'eye', draw: thumbFlower, desc: '長在屋子裡、白天也不會消失。被它盯 3 秒它就會尖叫，把黑影叫過來。用手電筒照它、用平底鍋打它，或走過去按住 E 拔掉。' },
  { name: '血淚女', night: INTRO.woman, grade: 'fierce', kind: 'woman', in: [1, 2, 3, 4, 5], draw: drawWomanFace, desc: '你看著她，她就不會動；但一直盯著她，理智會快速下降。看著她走過去，用平底鍋或聖水槍打她！' },
  { name: '小丑', night: INTRO.clown, grade: 'fierce', kind: 'clown', in: [1, 2, 3, 4, 5], draw: thumbClown, desc: '先會飄來一顆紅氣球，用手電筒照破或用武器打破它。讓氣球碰到你，小丑就會突然出現在你面前，撲上來嚇你、用刀劃傷你（扣很多血），然後笑著退開再追你！撒鹽巴可以把他推開。' },
  { name: '爬行女', night: INTRO.tv, grade: 'general', kind: 'crawler', draw: drawCrawlerFace, in: [1], desc: '客廳的電視自己打開後，不快點關掉，她就會從螢幕裡爬出來。關掉電視或把她打倒都可以。' },
  { name: '鳥腳女', night: INTRO.momo, grade: 'fierce', kind: 'momo', draw: drawMomoFace, desc: '眼睛不好，靠聲音找你，一跳一跳地追過來。別奔跑，輕輕推搖桿慢慢走。鞭炮很吵會把她引過去！手電筒照到她的眼鏡會讓她暫時看不見。' },
  { name: '它', night: INTRO.tall, grade: 'king', kind: 'tall', draw: thumbTall, desc: '高大又非常耐打，手電筒和武器對它只有一半效果。靠聖水槍、鞭炮、天使和火球一起對付它。' },
  // 第二世界：家的花園
  { world: 2, in: [2, 4], name: '向日葵眼', night: INTRO2.sunflower, grade: 'soldier', flower: 'sunflower', draw: thumbSunflower, desc: '長在地上不會動，會轉向最亮的光。你開著手電筒被它看到，它就會盯著你、往你腳邊吐種子。關掉手電筒走過去打它或按住 E 拔掉；種子吐過來時跳起來就打不到。' },
  { world: 2, in: [2, 4], name: '千眼菇', night: INTRO2.shroom, grade: 'runner', flower: 'shroom', draw: thumbShroom, desc: '長滿眼睛的大蘑菇，不會動，四面八方都看得到。靠近它會撒孢子，理智掉很快、畫面變得暈暈的。用手電筒照它，眼睛就會閉起來。每天早上旁邊會再長出一朵小的，要趕快打掉！' },
  { world: 2, in: [2, 4], name: '草叢人', night: INTRO2.grass, grade: 'runner', kind: 'grass', draw: thumbGrass, desc: '躲在草裡移動，只看得到一叢草在晃。靠近時會突然撲出來抓你的腳：撲過來的瞬間跳起來就抓不到；被抓住就連按「跳」5 下掙脫。用手電筒照晃動的草叢可以把牠逼出來。' },
  { world: 2, in: [2, 3, 4], name: '大嘴觸角蟲', night: INTRO2.snail, grade: 'fierce', kind: 'snail', draw: thumbSnail, desc: '爬得很慢但非常耐打，爬過的地方留下黏液，踩到會變慢（跳過去就沒事）。用手電筒照牠，觸角會縮回去、停 2 秒；🧂鹽巴對牠的傷害是 3 倍！' },
  { world: 2, in: [2, 3, 4], name: '眼花女孩', night: INTRO2.girl, grade: 'king', kind: 'girl', draw: thumbGirl, desc: '第二世界的大魔王。靠樹枝上的兩顆眼球花看東西，被盯著會「眼花」，畫面晃、走路歪。她還會種下眼睛種子，長大就變成向日葵眼（還沒長大前可以踩掉）。手電筒照她會變瞎子，聖水槍特別有效。' },
  // 第三世界：末班列車（鬼將級 ＜ 判官級 ＜ 羅剎級）
  { world: 3, in: [3, 4], name: '克羅諾斯・蕈裂', grade: 'general', night: INTRO3.kronos, kind: 'kronos', draw: thumbKronos, desc: '戴著裂開蘑菇傘的駝背矮人，在車廂的走道裡一跛一跛地遊蕩，離你 2.5 格就用骨矛刺你。被刺中夜晚的時鐘會倒退 10 秒，被刺 3 次以上牠會噴孢子讓你變慢。牠怕光：手電筒照蘑菇傘牠會冒煙往後退；有燒的火爐牠不敢靠近，機車室是安全的。鹽巴和平底鍋都有效，打倒會掉 2 塊木炭。' },
  { world: 3, in: [3, 4], name: '熔岩暴君', grade: 'judge', night: INTRO3.tyrant, kind: 'tyrant', draw: thumbTyrant, desc: '2.6 公尺的岩石巨人，縫隙透出熔岩光。走得慢但非常耐打，每走 5 步跺一次腳，2 格內會被震倒（跳起來就不會）；走過的地毯會燒出熔岩，踩到會扣血，15 秒後才冷卻。手電筒對岩石沒用：用聖水槍噴牠會「嘶——」地冷卻，3 秒內不會動，這時用平底鍋敲會碎掉一塊（大傷害）；鞭炮也有效。寒寂之境時牠身邊 3 格很溫暖，但靠近就會被打。' },
  { world: 3, in: [3, 4], name: '墮落戰神', grade: 'judge', night: INTRO3.warlord, kind: 'warlord', draw: thumbWarlord, desc: '披著破斗篷、骷髏臉的高大戰士，拖著一把比人還長的大劍。牠只在走道裡走，看到你就衝過來，2 格內橫掃一劍把你打飛撞牆。牠不進機車室：躲進機車室、對著門按 E 關上就安全（牠會在門外等 10 秒再走）。正面有盔甲，傷害只有一半；從背後打傷害 3 倍。鞭炮會讓牠停下來。看到牠把劍舉高就趕快退開。' },
  { world: 3, in: [3], name: '檮杌・九瞳', grade: 'rakshasa', night: INTRO3.taowu, kind: 'taowu', draw: thumbTaowu, desc: '第三世界的大魔王，最後一夜一定會來。四腳的紫黑色巨獸，臉上聚著九顆眼睛，看得到一切，永遠知道你在哪裡，會撞壞關上的門，靠近時撲過來咬，每 15 秒咆哮一次讓理智大掉。用手電筒照牠的臉，被照到的眼睛會一顆一顆閉上（巨光手電筒最快）；九顆都閉上牠就瞎了 10 秒，亂撞、所有傷害 3 倍。聖水槍、鞭炮、火球、天使全部有效。' },
  // 第四世界：3008 無盡賣場（照設計圖：葵氏奶昔綠色鬼差、紅涎偽人紫色鬼將、SCP-3008-2 紅色鬼王、Hubert 黃色判官、燼皇閻羅）
  { world: 4, in: [4], name: '葵氏奶昔', grade: 'runner', night: INTRO4.shake, kind: 'shake', draw: thumbShake, desc: '一盒插著吸管的奶昔，紙盒上有一顆大眼睛。平常闔著眼躺在美食區和冰箱旁邊，看起來就是一盒奶昔；晚上你走到 3 格內，眼睛就睜開、一跳一跳地衝過來，每 4 秒從吸管噴一道酸掉的奶，糊得你看不清楚（跳起來可以躲）。很弱：手電筒照一下或平底鍋一敲就破，破掉的奶灑在地上會讓你滑一下。' },
  { world: 4, in: [4], name: '紅涎偽人', grade: 'general', night: INTRO4.mimic, kind: 'mimic', draw: thumbMimic, desc: '乾癟灰白、眼球凸出的人形，嘴巴一直流出紅色的涎液。牠會模仿朋友的聲音叫你過去；你躲在家裡時牠會來敲門：「開門……是我啊……」千萬不要開門，開了牠就撲進來。在外面看到你就四腳著地衝過來，走過的地方留下一攤會燙傷的紅涎。手電筒照牠的臉，牠會尖叫往後退；鹽巴傷害 2 倍。' },
  { world: 4, in: [4], name: 'SCP-3008-2', grade: 'king', night: INTRO4.staff, kind: 'staff', draw: thumbStaff, desc: '穿黃底紫條紋制服、戴著名牌的細長店員，臉是一張沒有表情的白臉。白天站在走道上一動也不動，頭會慢慢轉過來看你；天黑燈一熄，就在賣場裡巡邏，看到你就衝過來打你，看不到你 6 秒就回去巡邏，還會打你家的牆。很耐打，手電筒只有一半的傷害；最好的辦法是蓋一間好房子躲起來，或蹲下慢慢走（蹲下牠們要很近才看得到你）。' },
  { world: 4, in: [4], name: 'Hubert', grade: 'judge', night: INTRO4.hubert, kind: 'hubert', draw: thumbHubert, desc: '一隻黑色、胖胖的大蜘蛛：圓滾滾的大肚子上面一顆小圓頭、八隻粗粗的腳，整隻發著紅光。牠會跳到你頭上（看到牠蹲下就往旁邊跑）。牠專門拆房子：直接爬到你的家，把板子一片一片踹爛（玻璃板子拆不了）。普通的晚上牠跳 4～6 公尺，紅月的晚上跳 12～13 公尺。手電筒對牠沒用，平底鍋只有一半；聖水槍 2 倍、鞭炮 1.5 倍。' },
  { world: 4, in: [4], name: '燼皇', grade: 'yama', night: INTRO4.ember, kind: 'ember', draw: thumbEmber, desc: '第四世界的大魔王，第一隻閻羅級的鬼，最後一夜一定會來。骷髏般的長身體，頭上一圈荊棘光環，背後張開燒著火的紅披風，腳邊一圈帶刺的紅玫瑰。每 14 秒下 3 秒「燼雨」，沒有屋頂遮著就會一直扣血，木頭板子會著火；飄過的地上長出帶刺的玫瑰藤。弱點是光環：抬頭用手電筒照著光環 3 秒，牠就跪下 8 秒，所有傷害 2.5 倍。火球對牠沒用，聖水槍 2 倍。' },
  // 第五世界：世界夾層（照設計師第五次手稿：白日夢鬼將、404視線和夢境切片鬼王、綠溫室和搖籃囈語判官、複製人羅剎、記憶洩漏源酆都）
  { world: 5, in: [5], name: '白日夢', grade: 'general', night: INTRO5.daydream, kind: 'daydream', draw: thumb5('☁️', '#e8d8b0'), desc: '10 到 15 公尺高、像雲一樣的一大團奶油色的肉，左邊一張睡著的臉，底下一條融化的脖子拖到地上。慢慢飄到你頭上停著，底下一直滴黏液：站在牠底下理智會掉，被滴到會扣血（屋頂底下滴不到）。牠軟軟的敲不太到，用手電筒照牠比較有效。' },
  { world: 5, in: [5], name: '404視線', grade: 'king', night: INTRO5.gaze, kind: 'gaze', draw: thumb5('📺', '#c03030'), desc: '4 公尺高、全身掛滿濕濕黑毛的瘦長人形，灰白的臉上兩顆充血的大眼睛、一張咧到耳朵的嘴。你看著牠，牠就像畫面卡住一樣不動（但理智一直掉，這時候打牠比較痛）；一轉頭，牠就很快地衝過來，還會「跳格」往前閃。' },
  { world: 5, in: [5], name: '夢境切片', grade: 'king', night: INTRO5.slice, kind: 'slice', draw: thumb5('🐚', '#a89ad0'), desc: '池塘和河邊的一個巨大的硨磲貝，殼裡塞滿紫色的肉，擠出一張咧嘴笑、露出一排小牙的嬰兒臉。牠會慢慢爬過來，靠近 3 公尺就咯咯笑、把殼「啪」地夾下來（聽到笑聲就退開）。手電筒照著牠，殼會闔起來，那時候打不太動。' },
  { world: 5, in: [5], name: '綠溫室', grade: 'judge', night: INTRO5.green, kind: 'green', draw: thumb5('🫛', '#5aa040'), desc: '一個裂開的大豆莢，黑黑的芯上長著四顆睡著的人頭，一起哼著搖籃曲。牠不會動，但 10 公尺內會把你慢慢吸過去、理智一直掉；被吸到旁邊就會被包進豆莢裡（扣很多血）。往反方向跑，或躲回家裡就聽不到了。' },
  { world: 5, in: [5], name: '搖籃囈語', grade: 'judge', night: INTRO5.cradle, kind: 'cradle', draw: thumb5('👶', '#e0d070'), desc: '一顆比人還大的嬰兒頭，後腦勺長著四片蛾翅膀，翅膀上九顆眼睛流著血淚。牠飛在空中（牆擋不住），在你頭上繞圈，每 6 秒咯咯笑一聲就俯衝下來撞你。被牠的眼睛盯著理智會掉；手電筒照牠，牠就會退開。' },
  { world: 5, in: [5], name: '複製人', grade: 'rakshasa', night: INTRO5.clone, kind: 'clone', draw: thumb5('👥', '#c8909c'), desc: '8 到 10 公尺高、粉紫色的一大團肉，上面擠著六顆一模一樣的男人的頭。爬得很慢，但牆擋不住牠（一下就壓壞），被碰到會扣很多血、被推開。很耐打，用手電筒和武器慢慢磨。' },
  { world: 5, in: [5], name: '記憶洩漏源', grade: 'fengdu', night: INTRO5.leak, kind: 'leak', draw: thumb5('🧠', '#a8a29a'), desc: '第五世界的大魔王，第一隻酆都級的鬼，最後一夜一定會來。20 到 30 公尺高、像山一樣大的灰白嬰兒頭，左下方裂開一個洞，洞裡塞滿黑頭髮、一隻眼睛盯著你。牠在遠處的霧裡不會動，每 5 秒放出一點一點發光的「記憶」追著你：用手電筒把它們照散！' },
  // 第六關：褪色遊園（照設計師第九、十一次紙條：微笑傳染病和沸騰先生酆都、人頭怪物閻羅、老師和實驗體 M-6 域主、黑化布偶主宰）
  { world: 6, in: [6], name: '微笑傳染病', grade: 'fengdu', night: INTRO6.smile6, kind: 'smile6', draw: thumb5('🙂', '#7d9a5c'), desc: '一顆綠色的大圓頭，兩個黑黑的眼窩、一張咧到耳朵的大嘴和一排黃牙，底下四根細細的綠腳。跑得很快，一陣一陣地衝。被牠碰到會被「傳染」：15 秒內理智一直掉、嘴角自己翹起來；吃繃帶、醫療包或神仙藥草馬上就好。' },
  { world: 6, in: [6], name: '沸騰先生', grade: 'fengdu', night: INTRO6.doctor6, kind: 'doctor6', draw: thumb5('♨️', '#9a2c20'), desc: '一條又粗又長、焦黑龜裂的身體直直立著，尾巴拖在後面的地上，頂著一顆燒紅冒泡、皮肉焦爛的頭：兩個深凹黑眼窩流著粗長黑血淚痕，下面張著一張漆黑大嘴。滑得很慢，但身邊 3 公尺的蒸氣會一直燙你，還會吐滾燙的泡泡（跳起來、躲到方塊後面）。身邊的怪物會慢慢補血，所以要先打牠。手電筒不太有用。' },
  { world: 6, in: [6], name: '人頭怪物', grade: 'yama', night: INTRO6.cold6, kind: 'cold6', draw: thumb5('🦙', '#c98a94'), desc: '粉紅色、像駱馬的四腳獸，長長的血肉脖子上頂著一顆光禿禿的恐怖人頭：深陷的圓眼死盯著你、嘴角詭異地往上咧開。牠身邊 6 公尺很冷：體溫一直掉、腳也跑不快（火焰辣椒、濃郁咖啡可以暖回來）。每隔幾秒會把頭低下來、衝過來撞人：看到牠低頭就往旁邊閃。' },
  { world: 6, in: [6], name: '老師', grade: 'lord', night: INTRO6.teacher6, kind: 'teacher6', draw: thumb5('👨‍🏫', '#7d923e'), desc: '第一隻域主級的鬼。胖腫蠟黃的光頭頂著狂亂炸開的黑髮絲，紫黑眼窩裡一雙佈滿血絲的眼睛死盯著你，腫脹乾裂的紅嘴唇微張露出焦黃牙齒，穿著髒舊的綠色長袖和藍褲子。牠看不太到，是用聽的：你跑、跳、拍照的聲音越大牠走得越快；蹲下來或站著不動，牠就不知道你在哪。被抓到會挨一巴掌，很痛。相機的閃光會讓牠愣一下。' },
  { world: 6, in: [6], name: '實驗體 M-6', grade: 'lord', night: INTRO6.m6, kind: 'm6', draw: thumb5('🐀', '#3a3638'), desc: '域主級。又黑又瘦、長手長腳的人形，一張佔了半個頭的大嘴和兩排尖牙，兩片破破的耳朵，腰上一塊紅色的破布。牠會趁你沒看牠的時候換位置，看到你、離你 4 到 6 公尺就撲過來：看到牠蹲下，馬上往旁邊閃。' },
  { world: 6, in: [6], name: '黑化布偶', grade: 'ruler', night: INTRO6.plush6, kind: 'plush6', draw: thumb5('🧸', '#6a3f96'), desc: '第六關的大魔王，第一隻主宰級的鬼，最後一夜一定會來。2.7 公尺高、細細長長的紫色舊布偶，白色的臉上兩個流著血的黑眼窩、張到最大的黑嘴。你看著牠，牠就一動也不動（理智會掉）；一轉頭牠就衝過來抱住你，一直扣血。打牠、或用相機的閃光讓牠鬆手：被閃光閃到牠會僵住 2 秒，這時候打牠比較痛。' },
];
// 這隻怪物會在哪些世界出現（圖鑑分頁用）
const monsterWorlds = m => m.in || [1, 2, 3, 4];
let bookBuilt = false, bookFrom = 'title', bookWorld = 1;
function openBook(from) {
  bookFrom = from;
  $(from).classList.add('hidden');
  $('book').classList.remove('hidden');
  if (!bookBuilt || $('book').classList.contains('petdex')) showBookPage(from === 'pause' && G ? G.world || 1 : bookWorld);
}
// 看模型（網址 ?model=cradle，還沒放進遊戲的怪物也看得到）：圖鑑畫面只放這一隻、大大的，
// 拖曳左右轉、上下改仰角，兩指捏合或滾輪縮放
function openModelView(kind) {
  if (!window.Renderer) { setTimeout(() => openModelView(kind), 100); return; }   // 照片貼圖載入好、3D 畫面建好才開始
  openBook('title');
  bookBuilt = false;   // 返回之後再進圖鑑要重新排卡片
  $('book').classList.add('model');
  const pet = kind.startsWith('pet_') && typeof PET5 !== 'undefined' && PET5[kind.slice(4)];   // 第五關的寵物：?model=pet_fox
  $('book').querySelector('h2').textContent = (pet ? pet.name : MONSTER_NAME[kind] || kind) + '（看模型）';
  const list = $('bookList'), stage = document.createElement('div'), tip = document.createElement('p');
  list.innerHTML = ''; stage.className = 'stage model-stage'; tip.className = 'small book-note'; tip.textContent = '拖曳可以轉動、上下拖改變角度，兩指捏合或滾輪可以拉近拉遠。';
  list.append(stage, tip);
  if (!Renderer.book.ok()) { tip.textContent = '這台裝置畫不出 3D（WebGL）。'; return; }
  const v = { a: 0, el: 0.08, k: 1 }, pts = new Map(), aim = () => Renderer.book.aim({ a: v.a, el: v.el, k: v.k });
  stage.addEventListener('pointerdown', e => { stage.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); });
  stage.addEventListener('pointermove', e => {
    const p0 = pts.get(e.pointerId);
    if (!p0) return;
    if (pts.size === 1) { v.a -= (e.clientX - p0[0]) * 0.01; v.el = clamp(v.el + (e.clientY - p0[1]) * 0.006, -0.35, 1.3); }
    else {
      const [, q] = [...pts].find(([id]) => id !== e.pointerId), d0 = Math.hypot(p0[0] - q[0], p0[1] - q[1]), d1 = Math.hypot(e.clientX - q[0], e.clientY - q[1]);
      if (d0 > 0 && d1 > 0) v.k = clamp(v.k * d0 / d1, 0.2, 1.6);
    }
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    aim();
  });
  for (const t of ['pointerup', 'pointercancel']) stage.addEventListener(t, e => pts.delete(e.pointerId));
  stage.addEventListener('wheel', e => { e.preventDefault(); v.k = clamp(v.k * Math.exp(e.deltaY * 0.001), 0.2, 1.6); aim(); }, { passive: false });
  Renderer.book.show([{ el: stage, kind }]);
  aim();
}
function showBookPage(w) {
  if ($('book').classList.contains('petdex')) { $('book').classList.remove('petdex'); $('book').querySelector('h2').textContent = '生物圖鑑'; }   // 從寵物那一頁（dex.js）回來
  bookWorld = w;
  bookBuilt = true;
  for (const b of document.querySelectorAll('#bookTabs button')) b.classList.toggle('on', +b.dataset.w === w);
  const list = $('bookList');
  list.innerHTML = '';
  const live = !!(window.Renderer && Renderer.book && Renderer.book.ok()), items = [], seen = seenSet();
  for (const m of BESTIARY) {
    if (!monsterWorlds(m).includes(w)) continue;
    const card = document.createElement('div'), gr = GRADES[m.grade] || GRADES.soldier;
    card.className = 'card g-' + m.grade;
    const frame = gradeFrame(m.grade).split(' ').filter(c => c.startsWith('gf'));   // 域主以上：照設計圖的邊框（style.css 的 .gf-*）
    card.style.setProperty('--gc', gr.color);   // 邊框和等級標籤的顏色（閻羅、酆都級用 CSS 動畫閃）
    let pic;
    if (!seen.has(bookKey(m))) {
      // 沒見過的怪物：只有一個大大的問號（暗色的剪影），名字和說明照樣顯示
      pic = document.createElement('div'); pic.className = 'stage unseen'; pic.innerHTML = '<span>？</span>';
      card.classList.add('unseen');
    } else if (live) {
      // 3D 怪物畫在這個框的位置上（render3d.js 每一幀照它在畫面上的位置畫）
      pic = document.createElement('div'); pic.className = 'stage';
      items.push({ el: pic, kind: m.kind, flower: m.flower });
    } else {
      pic = document.createElement('canvas');
      pic.width = pic.height = 176;
      m.draw(pic.getContext('2d'), 176);
    }
    const info = document.createElement('div');
    const when = (m.world || 1) === w ? `第 ${m.night} 夜起` : w === 4 && m.world === 2 ? '紅月才來' : '第 1 夜起';
    info.innerHTML = `<h4>${m.name}<span class="night grade">${gr.name}級</span><span class="night">${when}</span></h4><p>${m.desc}</p>`;
    if (frame.length) pic.classList.add(...frame);
    card.append(pic, info);
    list.appendChild(card);
  }
  if (live) Renderer.book.show(items);
  $('bookUnseen').classList.toggle('hidden', !list.querySelector('.card.unseen'));
  $('bookNote').textContent = w === 6
    ? '第六關的怪物比酆都還高級：微笑傳染病和沸騰先生是酆都級，人頭怪物是閻羅級，老師和實驗體 M-6 是域主級，最後一夜的黑化布偶是第一隻主宰級的鬼。用相機拍下牠們，白天拿去跟人形模特兒換錢：越高級、拍得越清楚越值錢。晚上一直會有第一世界的黑影。'
    : w === 5
    ? '第五世界的怪物都是夢裡的東西：白日夢是鬼將級，404視線和夢境切片是鬼王級，綠溫室和搖籃囈語是判官級，複製人是羅剎級，最後一夜的記憶洩漏源是第一隻酆都級的鬼。晚上一直會有第一世界的黑影，黑球、血淚女、小丑也會來。'
    : w === 4
    ? '第四世界的店員 SCP-3008-2 每晚都會出來（鬼王級），葵氏奶昔是鬼差級、紅涎偽人是鬼將級、Hubert 是判官級，最後一夜的燼皇是第一隻閻羅級的鬼。第一世界的黑球、血淚女、小丑、鳥腳女、「它」和第三世界的蕈裂、熔岩暴君、墮落戰神也會來；紅月的晚上第二世界的怪物都會出現（黑影、火柴人、衣櫃怪、爬行女和檮杌不會來）。'
    : w === 3
    ? '第三世界的怪物最強：克羅諾斯・蕈裂是鬼將級，熔岩暴君和墮落戰神是判官級，檮杌・九瞳是羅剎級（最後一夜的大魔王）。第一世界的怪物（爬行女除外）和第二世界的大嘴觸角蟲、眼花女孩也都會來，第 1 夜就可能出現。'
    : w === 2
      ? '第二世界的怪物等級比較高，大魔王眼花女孩是鬼王級。第一世界的怪物也都會來（爬行女和衣櫃怪除外），而且第 1 夜就可能出現。'
      : '所有怪物都有等級（Lv）和血量，夜晚越後面等級越高、越耐打。「它」是第一世界的鬼王。';
  // 九級的說明列：每一級用自己的顏色
  const legend = $('bookGrades');
  if (legend && !legend.children.length) {
    for (const k of GRADE_ORDER) {
      const g = GRADES[k], el = document.createElement('span');
      el.className = 'gtag g-' + k + (g.frame ? ' gf gf-' + g.frame : ''); el.style.setProperty('--gc', g.color); el.textContent = g.name;
      legend.appendChild(el);
    }
  }
}

// ====================================================================
// 12 夜版的難度：越後面越難（第 12 夜大約是原本的第 30 夜）
// ====================================================================
// 第二世界比較難：第二世界第 1 夜大約是第一世界第 5 夜；第三世界第 1 夜大約是第二世界第 2 夜（設計師說太容易死，調低了）
const diffN = () => (G.day + (isW3() || isW4() ? 5 : isW2() ? 4 : 0)) * 2.5;   // 第四世界跟第三世界一樣
const D = () => DIFFS[(G && G.diff) || 'normal'] || DIFFS.normal; // 玩家選的難度
const randi = (a, b) => Math.floor(rand(a, b + 1));
const fixtures = () => [...G.sockets, ...G.lamps];

// ====================================================================
// 特殊燈泡：粘液燈泡（讓怪物變慢）、天使燈泡（飛出去打怪物）
// ====================================================================
const SLIME_R = 3.2;
const roomsAt = (tx, ty) => (roomGrid[ty][tx] ? [roomGrid[ty][tx]] : doorGrid[ty][tx] ? doorGrid[ty][tx].rooms : []);
function slimeFactor(x, y) {
  const tx = Math.floor(x), ty = Math.floor(y);
  if (!inMap(tx, ty)) return 1;
  const rooms = roomsAt(tx, ty);
  for (const o of fixtures()) {
    if (o.bulb !== SLIME_TIER || !rooms.includes(o.room)) continue;
    if (Math.hypot(o.x + 0.5 - x, o.y + 0.5 - y) < SLIME_R) return 0.4;
  }
  return 1;
}
// 回血燈泡：同一個房間、2.5 格內會慢慢回血
const HEAL_R = 2.5, HEAL_RATE = 1.5;
function healAt(x, y) {
  const tx = Math.floor(x), ty = Math.floor(y);
  if (!inMap(tx, ty)) return false;
  const rooms = roomsAt(tx, ty);
  return fixtures().some(o => o.bulb === HEAL_TIER && rooms.includes(o.room) && Math.hypot(o.x + 0.5 - x, o.y + 0.5 - y) < HEAL_R);
}

const ANGEL_RANGE = 6;
const angels = new Map(); // 燈具 → 住在裡面的天使
function angelHome(o) { const b = bulbPos(o); return { x: b.x, y: b.y, h: b.h - 0.05 }; }
const targetAlive = t => !t.dead && (t.kind ? G.enemies.includes(t) : G.flowers.includes(t));
function targetH(t) {
  if (!t.kind) return t.ptype === 'shroom' ? 1.45 : t.ptype === 'sunflower' ? 1.38 : 1.28;
  return { tall: 2.2, blob: t.h || 0.4, balloon: 1.75, crawler: 0.5, snail: 0.6, grass: t.hidden ? 0.3 : 1.45, girl: 1.35, kronos: 1.0, tyrant: 1.6, warlord: 1.5, taowu: 1.3, shake: 0.25, mimic: 1.3, staff: 1.6, hubert: 1.2, ember: 1.9, smile6: 1.7, doctor6: 2.0, cold6: 1.5, teacher6: 1.5, m6: 1.7, plush6: 2.0 }[t.kind] || 1.3;
}
// 找範圍內最近、而且看得到的怪物（天使和火球共用）
function findTarget(x, y, range, skip) {
  let best = null, bd = range;
  for (const t of [...G.enemies, ...G.flowers]) {
    if (t.dead || (skip && skip.has(t)) || t.emerge > 0 || t.hidden || (!t.kind && t.grow < 1)) continue;
    const d = Math.hypot(t.x - x, t.y - y);
    if (d >= bd || castRay(x, y, Math.atan2(t.y - y, t.x - x), d) < d - 0.05) continue;
    bd = d; best = t;
  }
  return best;
}
function findAngelTarget(o, a) {
  const home = angelHome(o);
  const taken = new Set([...angels.values()].filter(x => x !== a && x.target).map(x => x.target));
  return findTarget(home.x, home.y, ANGEL_RANGE, taken);
}
function updateAngels(dt) {
  const seen = new Set();
  for (const o of fixtures()) {
    if (o.bulb !== ANGEL_TIER) continue;
    seen.add(o);
    const home = angelHome(o);
    let a = angels.get(o);
    if (!a) { a = { x: home.x, y: home.y, h: home.h, state: 'home', cd: 0, t: Math.random() * 6, target: null, smite: 0 }; angels.set(o, a); }
    a.t += dt; a.cd = Math.max(0, a.cd - dt);
    const fly = (tx, ty, th, sp) => {
      const dx = tx - a.x, dy = ty - a.y, dh = th - a.h, d = Math.hypot(dx, dy, dh);
      if (d < 1e-3) return 0;
      const s = Math.min(d, sp * dt);
      a.x += dx / d * s; a.y += dy / d * s; a.h += dh / d * s;
      return d - s;
    };
    if (a.state === 'home') {
      fly(home.x + Math.cos(a.t * 1.5) * 0.35, home.y + Math.sin(a.t * 1.5) * 0.35, home.h + Math.sin(a.t * 2) * 0.08, 2);
      if (G.phase === 'night' && a.cd <= 0) {
        const tg = findAngelTarget(o, a);
        if (tg) { a.target = tg; a.state = 'fly'; Sound.play('angel', nearVol(Math.hypot(a.x - G.p.x, a.y - G.p.y))); }
      }
    } else if (a.state === 'fly' || a.state === 'smite') {
      const tg = a.target;
      if (!targetAlive(tg)) { a.state = 'back'; a.target = null; }
      else if (a.state === 'fly') { if (fly(tg.x, tg.y, targetH(tg), 7) < 0.45) { a.state = 'smite'; a.smite = 0; } }
      else {
        fly(tg.x, tg.y, targetH(tg), 7);
        a.smite += dt;
        if (Math.random() < dt * 40) G.fx.push({ type: 'spark', x: tg.x + rand(-0.3, 0.3), y: tg.y + rand(-0.3, 0.3), h: targetH(tg) + rand(-0.4, 0.4), vx: rand(-0.5, 0.5), vy: rand(-0.5, 0.5), vh: rand(-0.2, 0.8), life: 0.6, max: 0.6, color: [255, 230, 150] });
        if (a.smite >= 0.7) { angelSmite(tg, a); a.state = 'back'; a.target = null; a.cd = 3; }
      }
    } else if (fly(home.x, home.y, home.h, 5) < 0.1) a.state = 'home';
  }
  for (const o of [...angels.keys()]) if (!seen.has(o)) angels.delete(o);
}
const ANGEL_DMG = 2.5;
function angelSmite(t, a) {
  const h = targetH(t);
  for (let i = 0; i < 16; i++) {
    const r = Math.random() * Math.PI * 2, s = rand(0.5, 2);
    G.fx.push({ type: 'spark', x: t.x, y: t.y, h, vx: Math.cos(r) * s, vy: Math.sin(r) * s, vh: rand(-0.5, 1.5), life: rand(0.4, 0.9), max: 0.9, color: [255, 225, 140] });
  }
  Sound.play('smite');
  hurtMonster(t, ANGEL_DMG, 'angel');
  // 大怪物沒被打倒的話會被撞開
  if (!t.dead && t.kind && BOSSES.includes(t.kind)) {
    const r = Math.atan2(t.y - a.y, t.x - a.x);
    if (t.rm) NetMon.hit(t, 0, 'angel', 0, [Math.cos(r) * 1.5, Math.sin(r) * 1.5]);
    else move(t, Math.cos(r) * 1.5, Math.sin(r) * 1.5, ENEMY_R);
  }
  if (!G.ev.angelTip) { G.ev.angelTip = 1; toast('😇 天使飛出去打怪物了！', 'good'); }
}

// ====================================================================
// 火焰燈泡：射出火球攻擊怪物（停電也會）
// ====================================================================
const FIRE_RANGE = 7, FIRE_CD = 1.6, FIRE_SPEED = 8, FIRE_DMG = 1.2;
const EMBER_COLORS = [[255, 200, 60], [255, 120, 30], [255, 80, 20]];
function updateFireLamps(dt) {
  if (G.phase !== 'night') return;
  for (const o of fixtures()) {
    if (o.bulb !== FIRE_TIER) continue;
    o.fireCd = Math.max(0, (o.fireCd || 0) - dt);
    if (o.fireCd > 0) continue;
    const from = bulbPos(o), tg = findTarget(from.x, from.y, FIRE_RANGE);
    if (!tg) continue;
    o.fireCd = FIRE_CD;
    G.fireballs.push({ x: from.x, y: from.y, h: from.h, target: tg, life: 3 });
    Sound.play('fireball', nearVol(Math.hypot(from.x - G.p.x, from.y - G.p.y)));
    if (!G.ev.fireTip) { G.ev.fireTip = 1; toast('🔥 火焰燈泡射出火球攻擊怪物！', 'good'); }
  }
}
function updateFireballs(dt) {
  for (const f of G.fireballs) {
    f.life -= dt;
    const t = f.target;
    if (!targetAlive(t) || f.life <= 0) { f.dead = true; continue; }
    const dx = t.x - f.x, dy = t.y - f.y, dh = targetH(t) - f.h, d = Math.hypot(dx, dy, dh);
    if (d < 0.35) {
      f.dead = true;
      hurtMonster(t, FIRE_DMG, 'fire');
      Sound.play('fireHit', nearVol(Math.hypot(f.x - G.p.x, f.y - G.p.y)));
      for (let i = 0; i < 14; i++) {
        const r = Math.random() * Math.PI * 2, s = rand(0.5, 2.2);
        G.fx.push({ type: 'ember', x: f.x, y: f.y, h: f.h, vx: Math.cos(r) * s, vy: Math.sin(r) * s, vh: rand(-0.5, 1.5), life: rand(0.3, 0.7), max: 0.7, color: pick(EMBER_COLORS) });
      }
      continue;
    }
    const step = Math.min(d, FIRE_SPEED * dt);
    f.x += dx / d * step; f.y += dy / d * step; f.h += dh / d * step;
    if (Math.random() < dt * 30) G.fx.push({ type: 'ember', x: f.x, y: f.y, h: f.h, vx: rand(-0.2, 0.2), vy: rand(-0.2, 0.2), vh: rand(0, 0.4), life: rand(0.2, 0.45), max: 0.45, color: [255, 150, 40] });
  }
  G.fireballs = G.fireballs.filter(f => !f.dead);
}

// ====================================================================
// 武器：在物品欄選好武器，按 Q 攻擊
// ====================================================================
const WEAPON = {
  pan:         { cd: 0.5 },
  slingshot:   { cd: 0.45, ammo: 'marble' },
  watergun:    { cd: 0.75, ammo: 'holywater' },
  salt:        { cd: 0.8 },
  firecracker: { cd: 0.9 },
};
const PAN_RANGE = 1.9, PAN_ARC = 0.8, PAN_DMG = 1.6;
const SHOT_SPEED = 14, SHOT_DMG = 1.3;
const SPRAY_TIME = 0.6, SPRAY_RANGE = 5.5, SPRAY_ARC = 0.3, SPRAY_DPS = 3.2;
const SALT_R = 2.6, SALT_DMG = 1.5;
const BOMB_FUSE = 1.1, BOMB_R = 2.8, BOMB_DMG = 2.6;
const WEAPON_EMPTY = { slingshot: '🎯 沒有彈珠了！搜索櫃子、箱子找彈珠。', watergun: '🔫 聖水用完了！浴室的藥櫃常常有聖水。' };

// 武器打得到的東西：怪物和長好的眼球花
const hittable = t => !t.dead && !(t.emerge > 0) && !t.hidden && (t.kind ? G.enemies.includes(t) : t.grow >= 1 && G.flowers.includes(t));
// 中間有沒有牆（火柴人會穿牆，所以一定打得到）
const seeLine = (x, y, t, d) => t.kind === 'stick' || castRay(x, y, Math.atan2(t.y - y, t.x - x), d) >= d - 0.05;
// 左手的位置（武器拿在左手，手電筒在右手）
function handPos(fwd = 0.35, side = 0.15) {
  const p = G.p, c = Math.cos(p.face), s = Math.sin(p.face);
  return { x: p.x + c * fwd + s * side, y: p.y + s * fwd - c * side };
}
// 打中怪物：扣血、敲暈、推開
function whack(t, dmg, stun, kb, fx, fy, src = 'pan') {
  hurtMonster(t, dmg, src);
  const h = targetH(t);
  for (let i = 0; i < 8; i++) G.fx.push({ type: 'spark', x: t.x + rand(-0.15, 0.15), y: t.y + rand(-0.15, 0.15), h: h + rand(-0.3, 0.3), vx: rand(-1.5, 1.5), vy: rand(-1.5, 1.5), vh: rand(-0.5, 1.5), life: rand(0.25, 0.5), max: 0.5, color: [255, 245, 200] });
  if (t.dead || !t.kind) return;
  const a = Math.atan2(t.y - fy, t.x - fx);
  if (t.rm) { NetMon.hit(t, 0, src, stun, kb ? [Math.cos(a) * kb, Math.sin(a) * kb] : null); return; }   // 朋友算的怪物：敲暈、推開也交給朋友
  if (stun) stunMonster(t, stun);
  if (kb) move(t, Math.cos(a) * kb, Math.sin(a) * kb, ENEMY_R);
}
function stunMonster(t, stun) {
  t.stunT = Math.max(t.stunT || 0, stun * (t.kind === 'tall' ? 0.5 : 1));
  if (t.kind === 'momo') { t.hopping = 0; t.air = 0; }
}
// 自動瞄準：前方角度最小、看得到的怪物
function aimTarget(range, arc) {
  const p = G.p;
  let best = null, bs = Infinity;
  for (const t of [...G.enemies, ...G.flowers]) {
    if (!hittable(t)) continue;
    const d = Math.hypot(t.x - p.x, t.y - p.y);
    if (d > range) continue;
    const a = lookAngle(t.x, t.y);
    if (a > arc || !seeLine(p.x, p.y, t, d)) continue;
    if (a + d * 0.02 < bs) { bs = a + d * 0.02; best = t; }
  }
  return best;
}
function useWeapon(id) {
  const w = WEAPON[id], p = G.p;
  if (G.wcd > 0) return;
  if (w.ammo && !G.inv[w.ammo]) { toast(WEAPON_EMPTY[id], 'warn'); Sound.play('empty'); G.wcd = 0.4; return; }
  G.wcd = w.cd;
  G.swingT = 1; G.swingId = id;
  const fx = Math.cos(p.face), fy = Math.sin(p.face);
  switch (id) {
    case 'pan': {
      makeNoise(5);
      let hit = 0;
      for (const t of [...G.enemies, ...G.flowers]) {
        if (!hittable(t)) continue;
        const d = Math.hypot(t.x - p.x, t.y - p.y);
        const reach = PAN_RANGE + (t.kind === 'blob' ? 0.4 * (t.size || 1) : 0);
        if (d > reach || (d > 0.5 && lookAngle(t.x, t.y) > PAN_ARC) || !seeLine(p.x, p.y, t, d)) continue;
        whack(t, PAN_DMG, 1.3, 0.9, p.x, p.y);
        if (++hit >= 2) break;
      }
      hit += holidaySwing(PAN_RANGE, PAN_ARC);   // 節日限定：年獸、南瓜也打得到（holiday.js）
      Sound.play(hit ? 'clang' : 'swish');
      if (hit) { makeNoise(8); G.shake = Math.max(G.shake, 0.12); }
      break;
    }
    case 'slingshot': {
      removeItem('marble');
      makeNoise(3);
      const t = aimTarget(13, 0.35), hp = handPos(0.3, 0.12);
      const cp = Math.cos(p.pitch);
      G.shots.push({ x: hp.x, y: hp.y, h: 1.35, vx: fx * cp * SHOT_SPEED, vy: fy * cp * SHOT_SPEED, vh: Math.sin(p.pitch) * SHOT_SPEED, life: 1.2, target: t });
      Sound.play('twang');
      break;
    }
    case 'watergun':
      removeItem('holywater');
      makeNoise(3);
      G.spray = SPRAY_TIME;
      Sound.play('spray');
      break;
    case 'salt': {
      removeItem('salt');
      makeNoise(4);
      let hit = 0;
      for (const t of [...G.enemies, ...G.flowers]) {
        if (!hittable(t)) continue;
        const d = Math.hypot(t.x - p.x, t.y - p.y);
        if (d > SALT_R || !seeLine(p.x, p.y, t, d)) continue;
        whack(t, SALT_DMG * (t.kind === 'snail' ? 3 : 1), 1, 1.8, p.x, p.y, 'salt'); // 大嘴觸角蟲最怕鹽巴
        if (t.kind === 'snail' && !G.ev.saltTip) { G.ev.saltTip = 1; toast('🧂 大嘴觸角蟲最怕鹽巴了，傷害 3 倍！', 'good'); }
        hit++;
      }
      for (let i = 0; i < 40; i++) {
        const a = i / 40 * Math.PI * 2 + rand(-0.05, 0.05), sp = rand(3.5, 5);
        G.fx.push({ type: 'spark', x: p.x, y: p.y, h: rand(0.5, 1.2), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vh: rand(-0.6, 0.2), life: 0.5, max: 0.5, color: [245, 245, 255] });
      }
      Sound.play('salt');
      if (hit) toast(`🧂 撒鹽！打中了 ${hit} 隻怪物。`, 'good');
      break;
    }
    case 'firecracker': {
      removeItem('firecracker');
      // 有瞄準到怪物就丟到牠腳邊（落地大約要 0.8 秒），不然丟到前面 4 格左右
      const hp = handPos(0.3, 0.12), t = aimTarget(9, 0.45);
      let vx = fx * 4.5, vy = fy * 4.5;
      if (t) { const dx = t.x - hp.x, dy = t.y - hp.y, d = Math.hypot(dx, dy) || 1; vx = dx / d * d / 0.9; vy = dy / d * d / 0.9; }
      G.bombs.push({ x: hp.x, y: hp.y, h: 1.2, vx, vy, vh: 2.5 + Math.max(-0.5, Math.sin(p.pitch)) * 2, fuse: BOMB_FUSE, spin: 0 });
      Sound.play('fuse');
      break;
    }
  }
}
function explode(x, y) {
  makeNoise(14); // 很吵：鳥腳女會聽到
  Sound.play('bang');
  holidayBlast(x, y, BOMB_R);   // 節日限定：鞭炮炸到年獸算 5 下、南瓜炸碎（holiday.js）
  G.shake = Math.max(G.shake, clamp(0.6 - Math.hypot(x - G.p.x, y - G.p.y) * 0.06, 0.1, 0.6));
  const tx = Math.floor(x), ty = Math.floor(y);
  const room = inMap(tx, ty) ? roomGrid[ty][tx] || (doorGrid[ty][tx] && doorGrid[ty][tx].rooms[0]) : null;
  if (room) G.booms.push({ x, y, life: 0.35, room });
  for (let i = 0; i < 36; i++) {
    const a = Math.random() * Math.PI * 2, sp = rand(1, 4.5);
    G.fx.push({ type: i % 3 ? 'ember' : 'spark', x, y, h: rand(0.1, 0.5), vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, vh: rand(0, 3), life: rand(0.3, 0.8), max: 0.8, color: i % 3 ? pick(EMBER_COLORS) : [255, 250, 220] });
  }
  puff(x, y, [70, 65, 70], 14, 0.5);
  for (const t of [...G.enemies, ...G.flowers]) {
    if (!hittable(t)) continue;
    const d = Math.hypot(t.x - x, t.y - y);
    if (d > BOMB_R || !seeLine(x, y, t, d)) continue;
    whack(t, BOMB_DMG * (1 - d / BOMB_R * 0.4), t.kind === 'warlord' ? 2 : 1.2, 1.5, x, y, 'bomb');   // 鞭炮會讓墮落戰神停 2 秒
  }
}
function updateWeapons(dt) {
  const p = G.p;
  G.wcd = Math.max(0, G.wcd - dt);
  G.swingT = Math.max(0, G.swingT - dt * 3.5);
  // 聖水槍：前方一小段範圍的怪物一直扣血（對大怪物特別有效）
  if (G.spray > 0) {
    G.spray -= dt;
    for (const t of [...G.enemies, ...G.flowers]) {
      if (!hittable(t)) continue;
      const d = Math.hypot(t.x - p.x, t.y - p.y);
      if (d > SPRAY_RANGE || (d > 0.6 && lookAngle(t.x, t.y) > SPRAY_ARC) || !seeLine(p.x, p.y, t, d)) continue;
      hurtMonster(t, SPRAY_DPS * (BOSSES.includes(t.kind) ? 1.5 : 1) * dt, 'spray');
      if (Math.random() < dt * 20) G.fx.push({ type: 'spark', x: t.x + rand(-0.2, 0.2), y: t.y + rand(-0.2, 0.2), h: targetH(t) + rand(-0.3, 0.3), vx: rand(-0.5, 0.5), vy: rand(-0.5, 0.5), vh: rand(0, 1), life: 0.4, max: 0.4, color: [170, 220, 255] });
    }
    const hp = handPos(0.4, 0.13);
    for (let i = 0; i < 3; i++) {
      const a = p.face + rand(-0.1, 0.1), sp = rand(6, 9);
      G.fx.push({ type: 'spark', x: hp.x, y: hp.y, h: 1.3, vx: Math.cos(a) * sp * Math.cos(p.pitch), vy: Math.sin(a) * sp * Math.cos(p.pitch), vh: Math.sin(p.pitch) * sp + rand(-0.4, 0.2), life: 0.55, max: 0.55, color: [110, 180, 255] });
    }
  }
  // 彈珠
  for (const sh of G.shots) {
    sh.life -= dt;
    if (sh.life <= 0) { sh.dead = true; continue; }
    const t = sh.target;
    if (t && hittable(t)) { // 瞄準到的怪物會自動追過去
      const dx = t.x - sh.x, dy = t.y - sh.y, dh = targetH(t) - sh.h, d = Math.hypot(dx, dy, dh) || 1;
      sh.vx = dx / d * SHOT_SPEED; sh.vy = dy / d * SHOT_SPEED; sh.vh = dh / d * SHOT_SPEED;
    } else sh.vh -= 5 * dt;
    const steps = Math.max(1, Math.ceil(SHOT_SPEED * dt / 0.2));
    for (let i = 0; i < steps && !sh.dead; i++) {
      sh.x += sh.vx * dt / steps; sh.y += sh.vy * dt / steps; sh.h += sh.vh * dt / steps;
      if (sh.h < 0.03 || sh.h > 2.65 || isWall(Math.floor(sh.x), Math.floor(sh.y))) {
        sh.dead = true;
        puff(sh.x, sh.y, [120, 120, 130], 4, clamp(sh.h, 0.1, 2.5));
        Sound.play('tick', nearVol(Math.hypot(sh.x - p.x, sh.y - p.y)) * 0.5);
        break;
      }
      if (holidayShot(sh)) { Sound.play('tick'); sh.dead = true; break; }   // 節日限定：年獸、南瓜
      for (const m of [...G.enemies, ...G.flowers]) {
        if (!hittable(m)) continue;
        const r = 0.4 + (m.kind === 'blob' ? 0.4 * (m.size || 1) : 0);
        if (Math.hypot(m.x - sh.x, m.y - sh.y) > r || Math.abs(targetH(m) - sh.h) > 0.95) continue;
        whack(m, SHOT_DMG, 0.4, 0.3, sh.x - sh.vx, sh.y - sh.vy, 'shot');
        Sound.play('tick', nearVol(Math.hypot(sh.x - p.x, sh.y - p.y)));
        sh.dead = true;
        break;
      }
    }
  }
  G.shots = G.shots.filter(sh => !sh.dead);
  // 鞭炮：丟出去會彈跳，引信燒完就爆炸
  for (const b of G.bombs) {
    b.fuse -= dt; b.spin += dt * 8;
    b.vh -= 9.8 * dt;
    const nx = b.x + b.vx * dt, ny = b.y + b.vy * dt;
    if (hits(nx, b.y, 0.08)) b.vx *= -0.4; else b.x = nx;
    if (hits(b.x, ny, 0.08)) b.vy *= -0.4; else b.y = ny;
    b.h += b.vh * dt;
    if (b.h > 2.6) { b.h = 2.6; b.vh = -Math.abs(b.vh) * 0.3; }
    if (b.h < 0.06) {
      b.h = 0.06; b.vh = Math.abs(b.vh) * 0.35; b.vx *= 0.6; b.vy *= 0.6;
      if (b.vh < 0.4) b.vh = 0;
    }
    if (Math.random() < dt * 40) G.fx.push({ type: 'ember', x: b.x, y: b.y, h: b.h + 0.1, vx: rand(-0.5, 0.5), vy: rand(-0.5, 0.5), vh: rand(0.3, 1.2), life: 0.3, max: 0.3, color: pick(EMBER_COLORS) });
    if (b.fuse <= 0) { b.dead = true; explode(b.x, b.y); }
  }
  G.bombs = G.bombs.filter(b => !b.dead);
  for (const b of G.booms) b.life -= dt;
  G.booms = G.booms.filter(b => b.life > 0);
}

// ====================================================================
// 硬幣、怪物掉寶
// ====================================================================
function addCoins(n) { G.coins = (G.coins || 0) + n; if (typeof NetRank !== 'undefined') NetRank.earn(n); }   // 跟朋友一起玩的排行榜算「賺到的硬幣」（netrank.js）
function onKill(e) {
  if (G.nightStats) G.nightStats.kills++;
  dropLoot(e.x, e.y, e.lv || 1);
}
function dropLoot(x, y, lv = 1) {
  if (Math.random() > Math.min(0.4, 0.18 + 0.03 * lv)) return;
  const tx = Math.floor(x), ty = Math.floor(y);
  if (!inMap(tx, ty) || isSolid(tx, ty)) return;
  const r = Math.random();
  let id = 'coin', n = 1 + Math.floor(lv / 3);
  if (r > 0.55 && isW6()) { n = 1; id = r < 0.7 ? 'battery' : r < 0.82 ? 'film6' : r < 0.92 ? pick(['toast6', 'cheese6', 'popcorn6', 'cotton6', 'apple5']) : r < 0.97 ? 'bulb' + Math.min(NORMAL_MAX, rollTier(1 + lv * 0.3, G.day)) : 'key'; }   // 第六關只掉設計師訂的東西
  else if (r > 0.55) {
    n = 1;
    if (r < (isW3() ? 0.72 : 0.65)) id = 'battery';
    else if (r < 0.77) id = pick(['snack', 'canned', 'cocoa', 'chocolate', 'milk']);
    else if (r < 0.86) { id = pick(['marble', 'firecracker', 'salt', 'holywater']); n = LOOT_QTY[id]; }
    else if (r < 0.97) id = 'bulb' + Math.min(NORMAL_MAX, rollTier(1 + lv * 0.3, G.day));
    else id = isW4() ? 'battery' : 'key';   // 第四、五世界沒有寶箱
  }
  G.pickups.push({ x, y, id, n, t: Math.random() * 6 });
}
function updatePickups(dt) {
  const p = G.p;
  for (const pk of G.pickups) {
    pk.t += dt;
    pk.age = (pk.age || 0) + dt;
    if (pk.age > 120 && !pk.keep && !isW4()) { pk.got = true; continue; } // 放太久沒撿就消失（自己丟在地上的、第四世界的不會）
    if (isW4() && pk.id !== 'coin') continue;   // 第四世界的東西是真的東西：看著它按 E 才撿（world4.js 的 addTargets4），硬幣才自動撿
    if (pk.wait) { if (Math.hypot(pk.x - p.x, pk.y - p.y) > 1.3) pk.wait = false; continue; }   // 自己剛丟在地上的：走開再回來才撿
    if (Math.hypot(pk.x - p.x, pk.y - p.y) > 0.75) continue;
    if (!bagFits(pk.id)) { if (!pk.full) { pk.full = true; toast(`🎒 背包滿了（${BAG_SLOTS} 格），撿不起${itemName(pk.id)}。`, 'warn'); } continue; }
    pk.got = true;
    const got = gainItem(pk.id, pk.n);
    Sound.play('pickup');
    toast('撿到了' + got.map(([id, n]) => itemName(id) + (n > 1 ? ' ×' + n : '')).join('、'), 'item');
    for (const [id] of got) if (ITEMS[id].kind === 'bulb') showBulbCard(ITEMS[id].tier);
  }
  G.pickups = G.pickups.filter(pk => !pk.got);
  const tr = G.treasure;
  if (tr && Math.hypot(tr.x - p.x, tr.y - p.y) < 0.8) { G.treasure = null; openTreasure(); }
}

// ====================================================================
// 每天早上：禮物、尋寶星星、商人進貨、送貨員
// ====================================================================
function prepareDay() {
  const ev = G.ev;
  if (isW4()) G.gift = null;   // 第四世界開始沒有早晨禮物（設計師第六次紙條），東西都要自己找
  else if (G.day > 1) makeGift();
  hideTreasure();
  makeStock();
  ev.deliveryAt = isW4() ? -1 : G.day === 1 || Math.random() < 0.35 ? rand(20, DAY_LEN - 50) : -1;   // 第四世界沒有送貨員（食物都要自己找）
  ev.delivery = 0;
}
function makeGift() {
  const k = G.nightStats || { kills: 0, caught: 0 };
  const score = Math.min(3, Math.floor(k.kills / 3)) + (k.caught === 0 ? 2 : k.caught <= 2 ? 1 : 0); // 0～5
  const items = [[pick(['battery', 'cocoa', 'canned', 'medkit', 'chocolate', 'milk']), 1], [pick(['cocoa', 'chocolate', 'milk']), 1]];
  if (isW3()) items.push(['battery', 2]);   // 第三世界：早晨禮物多兩顆電池
  if (score >= 2) { const w = pick(['marble', 'firecracker', 'salt', 'holywater']); items.push([w, LOOT_QTY[w]]); }
  for (let i = 0, nb = score >= 4 ? 2 : score >= 2 ? 1 : 0; i < nb; i++) items.push(['bulb' + Math.min(NORMAL_MAX, rollTier(1 + score * 0.5, G.day)), 1]);
  if (score >= 4 && Math.random() < 0.4) items.push(['key', 1]);
  if (score >= 5 && Math.random() < 0.3) items.push(['bulb' + pick([ANGEL_TIER, SLIME_TIER, HEAL_TIER]), 1]);
  G.gift = { items, coins: 1 + score, kills: k.kills, caught: k.caught };
}
function openGift() {
  const g = G.gift;
  if (!g) return;
  G.gift = null;
  const got = gainAll(g.items);
  addCoins(g.coins);
  Sound.play('win');
  showReward('🎁 早晨禮物', `昨晚你消滅了 ${g.kills} 隻怪物、被抓到 ${g.caught} 次。表現越好，禮物越好！`, [...got, ['coin', g.coins]]);
}
function hideTreasure() {
  G.treasure = null;
  for (let i = 0; i < 100; i++) {
    const r = pick(ROOMS.filter(r => r.id !== 'living'));
    const x = r.x + Math.floor(Math.random() * r.w), y = r.y + Math.floor(Math.random() * r.h);
    if (isSolid(x, y) || tiles[y][x] !== 1 || fixtures().some(o => o.x === x && o.y === y)) continue;
    G.treasure = { x: x + 0.5, y: y + 0.5, room: isW4() ? zoneName(x, y) : r.name };   // 第四世界寫區域的名字
    return;
  }
}
// 還沒拿到的武器，加上下一級的手電筒（巨光手電筒在第二世界比較常出現）
function missingWeapons() {
  const lv = G.p.flashLv || 1, list = ['pan', 'slingshot', 'watergun', 'amulet'].filter(id => !G.inv[id]);
  if (lv < 2) list.push('strongflash');
  if (lv === 2 || (isW2() && lv < 3)) list.push('megaflash');
  if (isW4() && lv >= 3 && lv < FLASH_MAX) list.push('flash' + (lv + 1));   // 第四世界：下一級的手電筒（4～7 級）
  return list;
}
function openTreasure() {
  const coins = randi(3, 6), r = Math.random(), miss = missingWeapons();
  const b = isW6() ? (r < 0.3 ? 'key' : r < 0.55 ? 'film6' : 'bulb' + Math.min(NORMAL_MAX, rollTier(2, G.day) + 1)) : r < 0.25 && !isW4() ? 'key' : r < 0.55 && miss.length ? pick(miss) : 'bulb' + Math.min(NORMAL_MAX, rollTier(2, G.day) + 1);
  addCoins(coins);
  const got = gainItem(b);
  Sound.play('win');
  showReward('⭐ 找到今天的寶藏星星了！', '', [...got, ['coin', coins]]);
}
function makeStock() {
  if (isW6()) { makeStock6(); return; }   // 第六關：人形模特兒只賣設計師訂的東西（world6.js）
  const d = G.day;
  const tiers = [...new Set([Math.min(FIRE_TIER, rollTier(1, d) + 1), Math.min(NORMAL_MAX, rollTier(2, d) + 2), pick([ANGEL_TIER, SLIME_TIER, STAR_TIER, HEAL_TIER])])];
  const miss = missingWeapons(), ammo = pick(['marble', 'holywater', 'firecracker', 'salt']);
  G.stock = [
    ...tiers.map(t => ({ id: 'bulb' + t, price: BULB_PRICE[t], qty: 1 })),
    ...(miss.length ? [{ id: pick(miss), price: 0, qty: 1 }] : []),
    { id: ammo, price: 2, qty: 2, n: LOOT_QTY[ammo] },
    { id: 'lamp_floor', price: 5, qty: 1 }, { id: 'lamp_desk', price: 3, qty: 1 },
    { id: 'battery', price: 2, qty: isW3() ? 5 : 2 }, ...(isW4() ? [] : [{ id: 'key', price: 8, qty: 1 }]),   // 第四、五世界沒有寶箱，不賣鑰匙（設計師第七次紙條）   // 第三世界的商人多賣一點電池
    { id: 'medkit', price: 6, qty: 1 }, { id: 'cocoa', price: 2, qty: 2 }, { id: 'chocolate', price: 1, qty: 3 },
  ];
  if (isW3()) G.stock.push({ id: 'lamp_tv', price: 6, qty: 1 });   // 第三世界開始有電視（設計師第八次紙條）
  // 第三世界第 5 天起，商人會賣大白燈（很貴）
  if ((isW3() || isW4()) && d >= 5 && (G.baymaxGot || 0) < BAYMAX_MAX) G.stock.splice(tiers.length, 0, { id: 'bulb' + BAYMAX_TIER, price: BULB_PRICE[BAYMAX_TIER], qty: 1 });
  // 第四世界：神秘店員另外賣板子（拿在手上帶走）、下一級的手電筒、木柴和煤炭；沒有檯燈（燈泡直接變檯燈）
  // 第五世界一樣，另外賣沐浴球（扭蛋機換成沐浴球）
  if (isW4()) {
    if (isW5()) G.stock.unshift({ id: 'bathbomb', price: BATH_PRICE, qty: 3 });
    G.stock = G.stock.filter(st => st.id !== 'lamp_desk');
    const lv = G.p.flashLv || 1;
    if (lv >= 3 && lv < FLASH_MAX) G.stock.unshift({ id: 'flash' + (lv + 1), price: [0, 0, 0, 0, 20, 28, 36, 48][lv + 1], qty: 1 });
    G.stock.push({ id: 'wood', price: 1, qty: 3 }, { id: 'charcoal', price: 2, qty: 2 }, { id: 'hotdog', price: 2, qty: 2 });
    // 第五世界賣的是方塊（一次 4 個，放進背包），第四世界賣板子
    if (isW5()) for (let t = 2; t <= PLANK_MAX; t++) G.stock.push({ id: 'blk' + t, price: Math.ceil(PLANKS[t].price / 2), qty: t >= LAVA_TIER ? 1 : 2, n: 4 });
    else for (let t = 2; t <= PLANK_MAX; t++) G.stock.push({ plank: t, price: PLANKS[t].price, qty: t >= LAVA_TIER ? 1 : 2 });
  }
  for (const st of G.stock) if (WEAPON_PRICE[st.id]) st.price = WEAPON_PRICE[st.id];
}
const WEAPON_PRICE = { pan: 4, slingshot: 6, watergun: 8, amulet: 7, strongflash: 9, megaflash: 15 };
const merchantHere = () => !!G && !isLobby() && G.phase === 'day' && G.t < DAY_LEN - DUSK;   // 派對大廳沒有商人
function updateDelivery(dt) {
  const ev = G.ev;
  if (G.phase !== 'day') return;
  if (ev.deliveryAt > 0 && G.t >= ev.deliveryAt) {
    ev.deliveryAt = -1; ev.delivery = 30; ev.dTick = 0;
    toast(isW3() ? '📦 有人在敲連結處的門……是站務員送包裹來了！白天可以放心開門。' : '📦 有人在敲前門……是送貨員！白天可以放心開門。', 'good');
  }
  if (ev.delivery > 0) {
    ev.delivery -= dt; ev.dTick -= dt;
    if (ev.dTick <= 0) { Sound.play('knock', 0.6); ev.dTick = 4; }
    if (ev.delivery <= 0) toast('送貨員等不到人，走掉了。');
  }
}
function takeDelivery() {
  const ev = G.ev;
  ev.delivery = 0;
  const pool = ['bulb' + Math.min(NORMAL_MAX, rollTier(1, G.day) + 1), 'battery', 'canned', 'candle', 'lamp_desk', 'cocoa', 'chocolate', 'milk', 'firecracker'];
  const extra = pick(pool.slice(1));
  const items = [[pool[0], 1], [extra, LOOT_QTY[extra] || 1], [pick(['snack', 'noodles', 'milk']), 1]];
  const coins = randi(2, 4);
  const got = gainAll(items);
  addCoins(coins);
  Sound.play('pickup');
  showReward('📦 送貨員的包裹', '門口放著一個寫著你名字的包裹……', [...got, ['coin', coins]]);
}

// ====================================================================
// 工作台、扭蛋機、神秘商人、寶箱
// ====================================================================
function craftRecipes() {
  const list = [];
  for (let t = 1; t < NORMAL_MAX; t++) list.push({ need: ['bulb' + t, 3], out: 'bulb' + (t + 1) });
  list.push({ need: ['lamp_desk', 2], out: 'lamp_floor' }, { need: ['lamp_floor', 2], out: 'lamp_chand' });
  return list;
}
// 視窗裡的物品圖示：燈泡會加上稀有度的顏色框
const icBox = (id, cls = '') => { const r = rarityOfItem(id); return `<div class="ic${cls ? ' ' + cls : ''}${r ? ' r-' + r : ''}">${itemIcon(id)}</div>`; };
function openCraft() {
  openModal('🔧 工作台', () => {
    const rows = craftRecipes().map((r, i) => {
      const [id, n] = r.need, have = G.inv[id] || 0, ok = have >= n;
      return `<div class="row${ok ? ' ok' : ''}">${icBox(id)}<span class="txt">${itemName(id)} ×${n}<small>你有 ${have} 個</small></span>` +
        `<span class="arrow">→</span>${icBox(r.out)}<span class="txt">${itemName(r.out)} ${rarityTag(r.out)}</span>` +
        `<button data-act="craft:${i}" ${ok ? '' : 'disabled'}>合成</button></div>`;
    }).join('');
    return `<p class="hint">3 顆一樣的燈泡可以合成 1 顆高一級的；3 顆火焰燈泡可以合成星空燈泡！</p><div class="rows">${rows}</div>`;
  }, act => {
    const r = craftRecipes()[+act.split(':')[1]];
    if (!r || (G.inv[r.need[0]] || 0) < r.need[1]) return;
    removeItem(r.need[0], r.need[1]);
    addItem(r.out);
    Sound.play('install');
    toast(`🔧 合成了${itemName(r.out)}！`, 'good');
  });
}
const GACHA_PRICE = 3;
const GACHA_TABLE = {
  bulb1: 8, bulb2: 10, bulb3: 12, bulb4: 11, bulb5: 10, bulb6: 8, bulb7: 7, bulb8: 6, bulb9: 5, bulb10: 4,
  bulb11: 2.5, bulb12: 3, bulb13: 3, bulb14: 2.5, lamp_floor: 4, lamp_chand: 1.5, key: 2, coin5: 3,
  pan: 2, slingshot: 1.5, watergun: 1.2, amulet: 1, strongflash: 1, megaflash: 0.5, firecracker: 4, salt: 3, marble: 3, holywater: 3, chocolate: 3,
};
function openGacha() {
  let last = null;
  openModal('🎰 扭蛋機', () => {
    const res = last
      ? `<div class="gacha${last.rare ? ' rare' : ''}">${icBox(last.id, 'big')}<div class="nm">轉到了：${itemName(last.id)}${last.n > 1 ? ' ×' + last.n : ''}！${rarityTag(last.id)}</div></div>`
      : `<div class="gacha"><div class="ic big">🎰</div><div class="nm">投 ${GACHA_PRICE} 枚硬幣轉一次，看看會轉出什麼！</div></div>`;
    return res + `<div class="btns"><button data-act="spin" ${G.coins >= GACHA_PRICE ? '' : 'disabled'}>🪙 ${GACHA_PRICE} 轉一次</button></div>`;
  }, act => {
    if (act !== 'spin' || G.coins < GACHA_PRICE) return;
    G.coins -= GACHA_PRICE;
    const k = weighted(isW3() && (G.baymaxGot || 0) < BAYMAX_MAX ? { ...GACHA_TABLE, ['bulb' + BAYMAX_TIER]: 0.4 } : GACHA_TABLE);   // 幸運機非常少見地會轉出大白燈
    if (k === 'coin5') { addCoins(5); last = { id: 'coin', n: 5 }; }
    else {
      const [[id, n]] = gainItem(k, LOOT_QTY[k] || 1);
      const r = rarityOfItem(id);
      last = { id, n, rare: r === 'epic' || r === 'legend' || id === 'lamp_chand' || ITEMS[id].kind === 'weapon' || id === 'amulet' || !!FLASH_UP[id] };
    }
    Sound.play(last.rare ? 'win' : 'pickup');
  });
}
function openShop() {
  if (isW6()) { openShop6(); return; }   // 第六關：人形模特兒（賣照片、買東西，world6.js）
  openModal('🛒 神秘商人', () => {
    const noKey = chestsAllOpen();
    const cards = G.stock.map((s, i) => {
      if (s.id === 'key' && noKey) return '';   // 今天的寶箱都開完了，不賣鑰匙
      // 第四世界的板子：不能放進背包，買了直接拿在手上（手上要空著）
      if (s.plank) {
        const pk = PLANKS[s.plank], can = s.qty > 0 && G.coins >= s.price && !G.hand;
        return `<div class="shopcard${s.qty > 0 ? '' : ' sold'}">${plankIcon(s.plank)}<div class="nm">${pk.name}</div><span class="rar r-${pk.rar}">${RARITY[pk.rar].name}</span>` +
          `<div class="ds">${pk.desc}${G.hand ? '（手上要空著才拿得走）' : ''}</div><button data-act="buy:${i}" ${can ? '' : 'disabled'}>${s.qty > 0 ? `🪙 ${s.price}` : '賣完了'}</button></div>`;
      }
      const can = s.qty > 0 && G.coins >= s.price && bagFits(s.id);
      return `<div class="shopcard${s.qty > 0 ? '' : ' sold'}">${icBox(s.id)}<div class="nm">${itemName(s.id)}${s.n > 1 ? ' ×' + s.n : ''}</div>${rarityTag(s.id)}` +
        `<div class="ds">${itemDesc(s.id)}</div><button data-act="buy:${i}" ${can ? '' : 'disabled'}>${s.qty > 0 ? `🪙 ${s.price}` : '賣完了'}</button></div>`;
    }).join('');
    return `<p class="hint">${isW4() ? '「嘿嘿……你找到我了。板子、手電筒……要什麼？天黑之前我就會離開。」' : '「嘿嘿……要買點好東西嗎？天黑之前我就會離開。」'}${isW4() && bagFull() ? `<br>🎒 背包滿了（${BAG_SLOTS} 格），只能買背包裡已經有的東西。` : ''}</p><div class="shop">${cards}</div>`;
  }, act => {
    const s = G.stock[+act.split(':')[1]];
    if (!s || s.qty <= 0 || G.coins < s.price || (s.id === 'key' && chestsAllOpen())) return;
    if (s.plank) {
      if (G.hand) return;
      G.coins -= s.price; s.qty--;
      holdThing({ k: 'plank', tier: s.plank }); markPlank(s.plank);
      Sound.play('pickup');
      return;
    }
    if (!bagFits(s.id)) return;
    G.coins -= s.price; s.qty--;
    gainItem(s.id, s.n || 1);
    Sound.play('pickup');
  });
}
function openChest(f) {
  if (G.chests[f.id] || !G.inv.key) return;
  removeItem('key');
  G.chests[f.id] = true;
  syncTchests();   // 打開之後寶箱就不見了，明天早上再出現
  if (holidayChest()) return;   // 愚人節：寶箱可能什麼都沒有（holiday.js）
  const b = Math.random() < 0.6 ? pick([STAR_TIER, ANGEL_TIER, SLIME_TIER, HEAL_TIER]) : Math.min(NORMAL_MAX, Math.max(8, rollTier(3, G.day) + 2));
  const items = [['bulb' + b, 1]];
  if (Math.random() < 0.35) items.push(['lamp_chand', 1]);
  const coins = randi(6, 10);
  for (const [id, n] of items) addItem(id, n);
  addCoins(coins);
  // 巨光手電筒：寶箱有機會開到（第二世界機會比較大）
  const got = [...items];
  if ((G.p.flashLv || 1) < 3 && Math.random() < (isW2() ? 0.3 : 0.12)) got.push(...gainItem('megaflash'));
  Sound.play('win');
  showReward('🗝️ 寶箱打開了！', '', [...got, ['coin', coins]]);
}

// ====================================================================
// 視窗（工作台、商人、扭蛋、獎勵共用）
// ====================================================================
let modalRender = null, modalAct = null, modalEnd = null;   // modalEnd：這個視窗關掉的時候要做的事（只做一次）
function openModal(title, render, onAct, closeLabel = '離開') {
  if (document.pointerLockElement) document.exitPointerLock();
  for (const k in keys) keys[k] = false;
  mode = 'modal';
  modalRender = render; modalAct = onAct; modalEnd = null;
  $('mTitle').textContent = title;
  $('mClose').textContent = closeLabel;
  refreshModal();
  $('modal').classList.remove('hidden');
}
function refreshModal() {
  $('mBody').innerHTML = modalRender();
  $('mCoins').textContent = G.coins || 0;
  $('mCoinIco').innerHTML = coinIcon();
}
function closeModal() {
  $('modal').classList.add('hidden');
  mode = 'play';
  invDirty = true;
  lockPointer();
  const end = modalEnd;
  modalEnd = null;
  if (end) end();
}
function showReward(title, sub, items) {
  const merged = {};
  for (const [id, n] of items) merged[id] = (merged[id] || 0) + n;
  openModal(title, () => (sub ? `<p class="hint">${sub}</p>` : '') + '<div class="reward">' +
    Object.entries(merged).map(([id, n]) => `<div class="rw">${icBox(id)}<div class="nm">${itemName(id)}${n > 1 ? ' ×' + n : ''}</div>${rarityTag(id)}</div>`).join('') +
    '</div>', null, '太好了！');
}

function updateSpawns(dt) {
  if (isW5()) { updateSpawns5(dt); return; }   // 第五世界：黑影（world5.js）
  if (isW4()) { updateSpawns4(dt); return; }   // 第四世界：黑影換成店員（SCP-3008-2）
  if (G.phase !== 'night') return;
  const n = diffN(), ev = G.ev;
  const mult = ev.blood ? 1.5 : 1;
  // 第二世界的特殊怪物比較多，黑影就少一點
  // 跟朋友一起玩：朋友的黑影也算在裡面，上限照人數高一點（NetMon.crowd）
  const maxS = Math.max(2, Math.round((G.day === 1 ? 4 : Math.min(5 + Math.floor(n / 2.5), 24)) * mult * D().maxS * (isW2() ? 0.75 : 1) * NetMon.crowd()));
  const interval = Math.max(1.4, 6 - n * 0.12) / mult / (G.power ? 1 : 1.4) / D().spawn;
  G.spawnT -= dt;
  if (G.spawnT <= 0) {
    G.spawnT = interval * rand(0.7, 1.3);
    if (G.enemies.filter(e => e.kind === 'shadow' || e.kind === 'fast').length < maxS) spawnEnemy('shadow');
  }
}

// ====================================================================
// 日夜與事件
// ====================================================================
function startNight() {
  const night = G.day, n = diffN(), ev = G.ev, w2 = isW2(), w3 = isW3(), w4 = isW4(); // night：第幾夜（決定新怪物登場）；n：難度
  G.phase = 'night'; G.t = 0; G.spawnT = 5;
  G.nightStats = { kills: 0, caught: 0 };
  if (G.treasure) { G.treasure = null; toast('⭐ 今天的寶藏星星消失了……明天再找吧。'); }
  // 第 6 夜和最後一夜：第一世界是血月，第二世界是萬物甦醒（一樣怪物更多、等級更高）；第三世界只有第 6 夜是紅月
  // 第四世界：第 5、11 夜紅月
  ev.schedule = []; ev.blood = isW6() ? RED_MOON_W6.includes(night) || !!G.forceRed : isW5() ? RED_MOON_W5.includes(night) || !!G.forceRed : w4 ? RED_MOON_W4.includes(night) || !!G.forceRed : w3 ? night === RED_MOON_NIGHT : night % 6 === 0;
  const add = (type, a, b) => ev.schedule.push({ type, at: clamp(rand(a, b), 2, NIGHT_LEN - 20) });   // 晚上設得很短時，寫死秒數的也要在天亮前出來
  const hz = D().hazard;
  // 第二、三世界：第一世界的怪物大家都認識了，第 1 夜就可能出現（機率低一點，讓新怪物當主角）
  const intro = k => (w2 || w3 ? 0 : INTRO[k]);
  // 登場之後每晚還會再來的機率
  const again = (base, k = 1) => Math.random() < Math.min(base + n * 0.01, 0.9) * (ev.blood ? 1.3 : 1) * k;
  const old = w2 ? 0.75 : w3 ? 0.5 : 1;   // 第三世界的舊怪物少一點（太容易死）
  if (w3) startNight3();
  if (isW5()) { startNight5(); scheduleNight5(add, again, night, n, hz); }   // 第五世界的排程在 world5.js
  else if (w4) { startNight4(); scheduleNight4(add, again, night, n, hz); }   // 第四世界的排程全部在 world4.js
  else {
  if (night === 1) add('knock', 40, 60);
  else if (Math.random() < 0.8) add('knock', 15, NIGHT_LEN - 25);
  if (night === 2) add('blackout', 40, 60);
  else if (night > 2 && Math.random() < Math.min(0.45 + n * 0.015, 0.9) * hz) add('blackout', 20, NIGHT_LEN - 30);
  if (n >= 12 && Math.random() < Math.min(0.2 + (n - 12) * 0.01, 0.55) * hz) add('blackout', 40, NIGHT_LEN - 20);
  if (!w2 && night >= 2 && Math.random() < 0.75 * hz) add('closet', 20, NIGHT_LEN - 35); // 第二世界沒有衣櫃
  if (Math.random() < 0.5) add('phone', 10, NIGHT_LEN - 20);
  // 火柴人：第 1 夜就登場
  if (night === intro('stick')) add('stick', 50, 70);
  else if (night > intro('stick')) { for (let i = 0, k = 1 + (n >= 18); i < k; i++) if (again(0.55, old)) add('stick', 15, NIGHT_LEN - 30); }
  // 黑球：之後越來越多
  if (night === intro('blob')) add('blob', 25, 45);
  else if (night > intro('blob')) {
    const k = 1 + (n >= 12) + (n >= 24);
    for (let i = 0; i < k; i++) if (again(0.5, old)) add('blob', 15, NIGHT_LEN - 40);
  }
  if (w3) { /* 列車上沒有泥土，眼球花不會長 */ }
  else if (night === intro('flower')) add('flower', 70, 90);
  else if (night > intro('flower') && again(0.45, old)) add('flower', 5, 60);
  if (night === intro('woman')) add('woman', 25, 45);
  else if (night > intro('woman') && (ev.blood || again(0.5, old))) add('woman', 20, 90);
  if (night === intro('clown')) add('clown', 80, 100);
  else if (night > intro('clown') && again(0.45, old)) add('clown', 20, NIGHT_LEN - 40);
  if (!w2 && !w3) { // 第二、三世界沒有電視，爬行女不會出現
    if (night === INTRO.tv) add('tv', 25, 45);
    else if (night > INTRO.tv && again(0.45)) add('tv', 20, NIGHT_LEN - 40);
  }
  if (night === intro('momo')) add('momo', 75, 95);
  else if (night > intro('momo') && again(0.45, old)) add('momo', 15, 80);
  if (night >= intro('tall') && (ev.blood || night === intro('tall') || again(0.3, old))) add('tall', 15, 60);
  // 第二世界的新怪物：一夜登場一隻，之後每晚都可能再來
  if (w2) {
    const intro2 = (k, a, b, base, extra = 0) => {
      if (night === INTRO2[k]) add(k, a, b);
      else if (night > INTRO2[k]) for (let i = 0; i <= extra; i++) if (ev.blood || again(base)) add(k, 10, NIGHT_LEN - 35);
    };
    intro2('sunflower', 15, 30, 0.6, n >= 25 ? 1 : 0);
    intro2('shroom', 20, 40, 0.45);
    intro2('grass', 25, 45, 0.5, n >= 30 ? 1 : 0);
    intro2('snail', 30, 50, 0.4);
    intro2('girl', 25, 45, 0.4);
    if (ev.blood) add('awaken', 2, 3);
  }
  // 第三世界：第二世界追過來的大嘴觸角蟲和眼花女孩，加上 4 隻新怪物（一隻一隻登場）、煤水車被撬開、乘客轉頭
  if (w3) scheduleNight3(add, again, night, n, hz);
  }
  const special = w3 || w4 ? '🩸 紅月' : w2 ? '🌸 萬物甦醒' : '🩸 血月之夜';
  if (night === LAST_NIGHT) showBig('最後一夜', `${special}：撐到天亮就贏了！`);
  else showBig(`第 ${night} 夜`, ev.blood ? (w2 ? '🌸 萬物甦醒：花園裡的一切都醒過來了……' : isW6() ? '🩸 紅月：遊樂園裡的東西全部醒過來了' : isW5() ? '🩸 紅月：夢裡的東西全部醒過來了' : w4 ? '🩸 紅月：地上長出了草，第二世界的怪物也來了' : '🩸 血月之夜：怪物更多、等級更高') : isW6() ? (G.cold ? '❄️ 寂寒：靠近亮著的燈，別讓體溫歸零' : '躲好，或拿著相機出去拍') : w4 ? (G.cold ? '❄️ 寒寂之境：待在家裡，顧好火爐' : '燈熄了。躲在家裡，或出去做你想做的事') : w3 ? (G.cold ? '❄️ 寒寂之境：顧好火爐，別讓體溫歸零' : '顧好火爐，別讓列車停下來') : '拿好手電筒');
  Sound.play(ev.blood && w2 ? 'awaken' : 'dusk');
  if (night === 1) toast(w4 ? '🌙 夜晚來了。燈光擋不住怪物，但待在亮處理智不會掉；待在自己蓋的家裡比較安全。按 F 開手電筒！' : '🌙 夜晚來了。燈光擋不住怪物，但待在亮處理智不會掉。按 F 開手電筒，照著怪物可以扣牠的血！', 'warn');
  if ((w2 || w3 || w4 || night > 1) && Object.values(isW6() ? INTRO6 : isW5() ? INTRO5 : w4 ? INTRO4 : w3 ? INTRO3 : w2 ? INTRO2 : INTRO).includes(night)) toast('📖 今晚會有新的怪物出現……可以先去「生物圖鑑」看看怎麼對付牠們。', 'warn');
}
// 第二、三世界同一時間最多 3 隻大怪物，免得太擠（跟朋友一起玩時朋友的也算，每多一個朋友多 1 隻）
const bossFull = () => curWorld >= 2 && G.enemies.filter(e => BOSSES.includes(e.kind)).length >= 3 + NetMon.friendsHere();
// 房間名字（會跟著世界變）
const RN = id => (ROOMS.find(r => r.id === id) || { name: id }).name;
function startDay(d) {
  if (d > 1 && G.day === d - 1 && G.phase === 'night') addXp(XP_GAIN.day, `活過第 ${d - 1} 天`);   // 人的 LV：活過 1 天（客人跟著房主換天也算；讀檔、剛進房間不算）
  G.day = d; G.phase = 'day'; G.t = 0; G.power = true;
  for (const e of G.enemies) puff(e.x, e.y);
  G.enemies = []; G.ghosts = []; G.fireballs = []; G.shots = []; G.bombs = []; G.spray = 0;
  G.seeds = []; G.trails = []; G.seedlings = []; G.dizzy = 0; G.spore = 0;
  G.p.grabbed = null;
  Object.assign(G.ev, { knock: 0, phone: 0, closet: 0, bedTimer: 0, bedWarned: false, duskWarned: false, blood: false, schedule: [], merchantBye: 0 });
  for (const o of [...G.sockets, ...G.lamps]) { o.dying = 0; o.eaten = 0; }
  G.stare = 0;
  G.ev.tvOn = false; G.ev.tvT = 0; G.ev.alarm = 0;
  if (curWorld <= 2) { G.chests = {}; syncTchests(); }   // 打開過的寶箱每天早上重新出現
  if (isW2()) spreadShrooms();
  if (isW3()) startDay3(d);   // 列車停靠下一站：車站門打開、放今天的寶箱
  if (isW4()) startDay4(d);   // 賣場：板材堆補貨、神秘店員換地方、禮物放在家裡、天氣
  refillContainers();
  prepareDay();
  showBig(`第 ${d} 天`, d === LAST_NIGHT ? '今晚是最後一夜！' : `你撐過了第 ${d - 1} 夜，還剩 ${LAST_NIGHT - d + 1} 夜`);
  Sound.play('dawn');
  saveGame();
  toast(`${isGuest() ? '☀️ 天亮了' : '💾 已自動存檔'}，${isW6() ? '攤位和紙箱' : isW5() ? '樹上和花上' : isW4() ? '賣場的貨架和板材堆' : isW3() ? '車站和列車上' : isW2() ? '箱子和籃子' : '櫃子'}裡的物資也刷新了。`, 'good');
  if (G.gift) toast(isW4() ? `🎁 ${G.home ? '你家' : '你旁邊'}有一份早晨禮物！` : isW3() ? `🎁 ${RN('engine')}的火爐旁邊（丟木炭的地方）有一份早晨禮物！` : `🎁 ${FURN_BY_ID.bed && FURN_BY_ID.bed.room ? FURN_BY_ID.bed.room.name : RN('bedroom')}的床邊有一份早晨禮物！`, 'good');
  if (G.treasure) toast(`⭐ 今天的寶藏星星藏在「${G.treasure.room}」，快去找！`, 'good');
  if (isW4() && !isW6()) toast(`🛒 神秘店員今天在${isW5() ? '草原' : '賣場'}的某個角落……要自己去找，仔細聽鈴鐺的聲音。`);
}
function triggerEvent(type) {
  const ev = G.ev;
  switch (type) {
    case 'blackout':
      if (!G.power) return;
      G.power = false;
      Sound.play('powerDown');
      toast(isW4() ? '⚡ 停電了！家裡的檯燈都熄了。拿手電筒去東南角「員工專用區」的電箱，按住 E 恢復電力。' : isW3() ? `⚡ 發電機跳掉了！拿手電筒去${RN('engine')}的發電機，按住 E 重新啟動。` : `⚡ 停電了！拿手電筒去${RN('laundry')}的電箱，按住 E 恢復電力。`, 'warn');
      break;
    case 'knock':
      ev.knock = 20; ev.knockTick = 0;
      toast(isW3() ? '🚪 有人在敲車廂連結處的門……晚上千萬不要開門。' : isW2() ? '🚪 有人在敲那扇門……晚上千萬不要開門。' : '🚪 有人在敲前門……晚上千萬不要開門。', 'warn');
      break;
    case 'closet':
      ev.closet = 18; ev.closetLight = 0; ev.closetTick = 0;
      { const cl = FURN_BY_ID.closet; toast(`🚪 ${cl.room ? cl.room.name : ''}的${cl.name || '衣櫃'}在晃動……快去按住 E 壓住它！`, 'warn'); }
      break;
    case 'phone':
      ev.phone = 15; ev.phoneTick = 0;
      toast(isW3() ? `☎️ ${RN('lounge')}的對講機響了……是車長室打來的？` : isW2() ? `☎️ ${RN('living')}的電話亭響了。` : '☎️ 客廳的電話響了。');
      break;
    case 'blob': {
      if (!spawnEnemy('blob')) break;
      Sound.play('plop');
      if (!ev.blobTip) { ev.blobTip = 1; toast(`⚫ 一團黑球溜進了${HOUSE()}……它會去吃燈泡的光！用手電筒照它才能消滅它。`, 'warn'); }
      else toast(`⚫ 又有黑球溜進${HOUSE()}了。`, 'warn');
      break;
    }
    // ---------- 第二世界的新怪物 ----------
    case 'sunflower': {
      let k = 0;
      for (let i = 0, n0 = G.day === INTRO2.sunflower ? 2 : 1 + (Math.random() < 0.4); i < n0; i++) if (spawnFlower('sunflower')) k++;
      if (!k) break;
      toast(ev.sunTip ? `🌻 花園裡又長出了 ${k} 朵向日葵眼。` : '🌻 花園裡長出了向日葵眼……它會轉向最亮的光。你開著手電筒被它看到，它就會朝你腳邊吐種子（跳起來就打不到）！', 'warn');
      ev.sunTip = 1;
      break;
    }
    case 'shroom':
      if (!spawnFlower('shroom')) break;
      Sound.play('drip');
      toast(ev.shroomTip ? '🍄 又有一朵千眼菇冒出來了。' : '🍄 一朵長滿眼睛的千眼菇冒出來了……別靠太近，它會撒孢子！用手電筒照它，眼睛就會閉起來。', 'warn');
      ev.shroomTip = 1;
      break;
    case 'grass':
      if (G.enemies.filter(e => e.kind === 'grass').length >= 3 || !spawnEnemy('grass')) break;
      Sound.play('rustle');
      toast(ev.grassTip ? '🌿 草叢裡又有東西在動……' : '🌿 有一叢草自己在移動……靠近你時會撲出來抓腳！看到它撲過來就跳起來，用手電筒照草叢可以把它逼出來。', 'warn');
      ev.grassTip = 1;
      break;
    case 'snail':
      if (G.enemies.some(e => e.kind === 'snail') || bossFull() || !spawnEnemy('snail')) break;
      Sound.play('chomp', 0.4);
      toast(ev.snailTip ? '🐌 大嘴觸角蟲又爬進來了……' : '🐌 一隻大嘴觸角蟲爬進了花園……牠很慢但很耐打，爬過的地方有黏液（跳過去！）。牠最怕鹽巴！', 'warn');
      ev.snailTip = 1;
      break;
    case 'girl': {
      if (G.enemies.some(e => e.kind === 'girl') || bossFull()) break;
      const e = spawnEnemy('girl');
      if (!e) break;
      pickWander(e);
      Sound.play('hum', 0.6);
      toast(ev.girlTip ? '👧 你又聽到女孩的哼歌聲……' : '👧 你聽到女孩在哼歌……被她樹枝上的眼球花盯著會「眼花」！用手電筒照她，她就看不見了。', 'warn');
      ev.girlTip = 1;
      break;
    }
    case 'awaken': awakenGarden(); break;
    case 'tender': tenderRaid(); break;   // 第三世界：煤水車被撬開
    case 'kronos': case 'tyrant': case 'warlord': case 'taowu': spawnW3Monster(type); break;
    case 'shake': case 'mimic': case 'hubert': case 'ember': spawnW4Monster(type); break;   // 第四世界（world4.js）
    case 'daydream': case 'gaze': case 'slice': case 'green': case 'cradle': case 'clone': case 'leak': spawnW5Monster(type); break;
    case 'smile6': case 'doctor6': case 'cold6': case 'teacher6': case 'm6': case 'plush6': spawnW6Monster(type); break;   // 第六關（world6.js）   // 第五世界（world5.js）
    case 'friend': friendCall4(); break;
    case 'awaken4': awaken4(); break;
    case 'paxturn': passengerTurn(); break;
    case 'woman': {
      if (G.enemies.some(e => e.kind === 'woman') || bossFull() || !spawnEnemy('woman')) break;
      Sound.play('sob', 0.5);
      if (!ev.womanTip) { ev.womanTip = 1; toast('😢 你聽到女人的哭聲……她只會在你「沒看著她」的時候移動。', 'warn'); }
      else toast('😢 女人的哭聲又出現了……', 'warn');
      break;
    }
    case 'stick': {
      if (G.enemies.filter(e => e.kind === 'stick').length >= 2 || !spawnEnemy('stick')) break;
      Sound.play('whistle', 0.5);
      toast(ev.stickTip ? '✏️ 你聽到口哨聲……火柴人又來了。' : '✏️ 一個塗鴉火柴人從牆裡走出來了……它會穿牆、燈光擋不住，用手電筒把它燒掉！', 'warn');
      ev.stickTip = 1;
      break;
    }
    case 'flower': {
      let grown = 0;
      for (let i = 0, k = G.day === INTRO.flower ? 2 : 1 + (Math.random() < 0.4); i < k; i++) if (spawnFlower()) grown++;
      if (!grown) break;
      toast(ev.flowerTip ? `🌼 ${HOUSE()}裡又長出了 ${grown} 朵眼球花。` : `🌼 ${HOUSE()}裡長出了眼球花……被它盯 3 秒它就會尖叫！用手電筒照它，或走過去按住 E 拔掉。`, 'warn');
      ev.flowerTip = 1;
      break;
    }
    case 'tv':
      if (ev.tvOn) break;
      ev.tvOn = true; ev.tvT = 0;
      Sound.play('tvOn');
      toast(ev.tvTip ? '📺 客廳的電視又自己打開了……' : '📺 客廳的電視自己打開了……快去把它關掉，不然會有東西爬出來！', 'warn');
      ev.tvTip = 1;
      break;
    case 'momo': {
      if (G.enemies.some(e => e.kind === 'momo') || bossFull()) break;
      const e = spawnEnemy('momo');
      if (!e) break;
      pickWander(e);
      Sound.play('cackle', 0.5);
      toast(ev.momoTip ? '🐦 咯咯咯……鳥腳女又來了。' : `🐦 鳥腳女跳進了${HOUSE()}……她靠聲音找人，別奔跑！輕輕推搖桿就能安靜地走。`, 'warn');
      ev.momoTip = 1;
      break;
    }
    case 'clown':
      if (G.enemies.some(e => e.kind === 'balloon' || e.kind === 'clown') || !spawnEnemy('balloon')) break;
      Sound.play('laugh', 0.4);
      toast(ev.clownTip ? '🎈 又有一顆紅氣球飄進來了……' : `🎈 一顆紅氣球飄進了${HOUSE()}……用手電筒把它照破！千萬別讓它碰到你。`, 'warn');
      ev.clownTip = 1;
      break;
    case 'tall':
      if (!bossFull() && spawnEnemy('tall')) {
        Sound.play('tall');
        toast(`👁️ 有個高大的東西進了${HOUSE()}……它非常耐打，用手電筒和武器一起對付它！`, 'warn');
      }
      break;
  }
}
function updateTime(dt) {
  G.t += dt;
  if (isGuest()) G.t = Net.clock(G.t, dt);   // 跟朋友一起玩的客人：時間跟著房主走，白天晚上也等房主換（net.js）
  const ev = G.ev;
  if (G.phase === 'day') {
    if (G.day === 1 && isW2()) {
      if (G.t > 3 && !ev.w2tip1) { ev.w2tip1 = 1; toast('🌸 歡迎來到家的花園！玩法一樣：白天找燈泡，晚上撐過去。'); }
      if (G.t > 11 && !ev.w2tip2) { ev.w2tip2 = 1; toast('⤒ 新技能「跳」：按空白鍵（平板按「跳」按鈕）就能跳起來！'); }
      if (G.t > 22 && !ev.w2tip3) { ev.w2tip3 = 1; toast('💡 這裡的藍鑽、紅鑽、紫鑽燈泡，變成了花、樹、水燈泡。'); }
      if (G.t > 34 && !ev.tipPan && !G.inv.pan) { ev.tipPan = 1; toast(`🍳 ${RN('kitchen')}的野餐箱裡好像有一個平底鍋，可以拿來打怪物！`); }
      if (G.t > 48 && !ev.w2tip4) { ev.w2tip4 = 1; toast(`🪙 神秘商人在${RN('basement')}，扭蛋機在${RN('garage')}，工作台在${RN('storage')}。`); }
    } else if (isW3()) {
      if (G.day === 1) dayTips3();
    } else if (isW4()) {
      // 第四世界的提示在 world4.js 的 updateDay4
    } else if (G.day === 1) {
      if (G.t > 3 && !ev.tip1) { ev.tip1 = 1; toast('👉 走到櫃子、箱子旁邊按住 E 搜索，找燈泡！'); }
      if (G.t > 18 && !ev.tip2) { ev.tip2 = 1; toast(`👉 選中燈泡，看著${isW2() ? '路燈' : '圓形的天花板燈座'}按 E 安裝；手上沒拿燈泡時按 E 就是拿起來。`); }
      if (G.t > 27 && !ev.tipPan && !G.inv.pan) { ev.tipPan = 1; toast('🍳 廚房的抽屜裡好像有一個平底鍋，可以拿來打怪物！'); }
      if (G.t > 36 && !ev.tip3) { ev.tip3 = 1; toast('👉 檯燈可以按 Q 放在地上，再裝上燈泡。燈泡等級越高照越遠。'); }
      if (G.t > 55 && !ev.tip4) { ev.tip4 = 1; toast('🪙 搜索會找到硬幣：地下室的神秘商人會賣東西，車庫有扭蛋機，儲藏室有工作台。'); }
      if (G.t > 75 && !ev.tip5 && G.treasure) { ev.tip5 = 1; toast(`⭐ 每天都有一顆寶藏星星藏在屋子裡，今天在「${G.treasure.room}」。`); }
    }
    updateDelivery(dt);
    if (!ev.merchantBye && G.t >= DAY_LEN - DUSK) { ev.merchantBye = 1; toast(isW4() ? '🛒 神秘店員收攤離開了。' : '🛒 神秘商人收攤離開了。'); }
    if (!ev.duskWarned && G.t >= DAY_LEN - DUSK) { ev.duskWarned = true; if (!isW4()) toast(isW3() ? '🚂 汽笛響了！列車快開了，快上車！' : '🌆 天快黑了！準備好燈光。', 'warn'); }
    if (isW3()) updateDay3(dt);
    if (G.t >= DAY_LEN) startNight();
  } else {
    for (const s of ev.schedule) if (!s.done && G.t >= s.at) { s.done = true; triggerEvent(s.type); }
    if (isW3()) updateNight3(dt);
    if (G.t >= NIGHT_LEN) {
      if (G.day >= LAST_NIGHT) victory();
      else startDay(G.day + 1);
    }
  }
}
function updateEvents(dt) {
  const ev = G.ev, p = G.p, n = G.day;
  if (G.phase !== 'night') return;
  ev.alarm = Math.max(0, ev.alarm - dt);
  updateTV(dt);
  if (ev.knock > 0) {
    ev.knock -= dt; ev.knockTick -= dt;
    if (ev.knockTick <= 0) { Sound.play('knock'); ev.knockTick = 2.6; G.shake = Math.max(G.shake, 0.08); }
  }
  if (ev.phone > 0) {
    ev.phone -= dt; ev.phoneTick -= dt;
    if (ev.phoneTick <= 0) { Sound.play('ring'); ev.phoneTick = 1.4; }
    if (ev.phone <= 0) toast('電話不響了。');
  }
  if (ev.closet > 0) {
    ev.closet -= dt; ev.closetTick -= dt;
    if (ev.closetTick <= 0) { Sound.play('thump'); ev.closetTick = Math.max(0.6, ev.closet / 12); }
    if (ev.closet < 0) {
      ev.closet = 0;
      const e = spawnEnemy('fast', besideFurn(FURN_BY_ID.closet));
      if (e) e.spawn = 0.4;
      p.san -= 12 * D().san;
      Sound.play('hurt');
      toast('衣櫃門猛然打開！有東西衝了出來！', 'warn');
    }
  }
  // 床底下
  if (n >= 2 && FURN_BY_ID.bed) {   // 第四世界沒有床底下的手
    const bed = FURN_BY_ID.bed;
    ev.bedCd -= dt;
    const near = rectDist(p.x, p.y, bed) < 1.2;
    if (near && ev.bedCd <= 0) {
      ev.bedTimer += dt;
      if (ev.bedTimer > 0.5 && !ev.bedWarned) { ev.bedWarned = true; toast('床底下有東西在動……', 'warn'); }
      if (ev.bedTimer >= 1.2) {
        damage(20, 18); ev.bedTimer = 0; ev.bedCd = 20;
        toast('一隻手從床底下抓住了你的腳！', 'warn');
      }
    } else ev.bedTimer = Math.max(0, ev.bedTimer - dt);
  }
  // 低理智：幻覺與低語
  if (p.san < 35) {
    ev.ghostT -= dt;
    if (ev.ghostT <= 0) {
      ev.ghostT = rand(3, 7);
      const a = Math.random() * Math.PI * 2, d = rand(3.5, 6.5);
      const gx = p.x + Math.cos(a) * d, gy = p.y + Math.sin(a) * d;
      if (!isWall(Math.floor(gx), Math.floor(gy))) G.ghosts.push({ x: gx, y: gy, life: 4 });
    }
    ev.whisperT -= dt;
    if (ev.whisperT <= 0) { ev.whisperT = rand(6, 14); Sound.play('whisper'); }
  }
  for (const g of G.ghosts) { g.life -= dt; if (Math.hypot(g.x - p.x, g.y - p.y) < 2.5) g.life = Math.min(g.life, 0.3); }
  G.ghosts = G.ghosts.filter(g => g.life > 0);
}
function updateBulbs(dt) {
  if (G.phase !== 'night' || !G.power) return;
  for (const o of [...G.sockets, ...G.lamps]) {
    if (!o.bulb) continue;
    if (o.dying > 0) {
      o.dying -= dt;
      if (o.dying <= 0) {
        const name = bulbName(o.bulb);
        o.bulb = 0; o.dying = 0;
        Sound.play('pop');
        puff(o.x + 0.5, o.y + 0.5, [230, 230, 240], 8, bulbPos(o).h);
        toast(`💥 ${o.room.name}的${name}燒壞了！`, 'warn');
      }
      continue;
    }
    const rate = o.bulb === 1 ? 0.007 : o.bulb === 2 ? 0.0025 : 0;
    if (rate && Math.random() < rate * dt) o.dying = 1.5;
  }
}

// ====================================================================
// 玩家
// ====================================================================
function updatePlayer(dt) {
  const p = G.p;
  let fwd = 0, str = 0;
  if (keys.w || keys.arrowup) fwd += 1;
  if (keys.s || keys.arrowdown) fwd -= 1;
  if (keys.a) str -= 1;
  if (keys.d) str += 1;
  if (keys.arrowleft) p.face -= 2.4 * dt;
  if (keys.arrowright) p.face += 2.4 * dt;
  fwd -= joy.y; str += joy.x;
  const mag = Math.hypot(fwd, str);
  if (mag > 1) { fwd /= mag; str /= mag; }
  const moving = mag > 0.05;
  // 眼花：被眼花女孩盯著時，走路會歪歪的
  if (moving && G.dizzy > 0.05) str += Math.sin(G.time * 2.1) * 0.55 * G.dizzy;
  const w4 = isW4();
  // 第四世界：🏃 開著就一直跑；⬇ 蹲下的時候不能跑
  const sprint = (keys.shift || Math.hypot(joy.x, joy.y) > 0.92 || (w4 && p.autoRun) || isW6()) && moving && p.stam > 1 && !(w4 && p.crouch);
  const mnt = mountTick();   // 騎寵物（mount.js）：跑得快、不會累、會飛的按蹲下是往下降
  const sneakKey = keys.c && !w4 && !mnt;   // 第四世界的 C 是切換蹲下
  // 踩到大嘴觸角蟲的黏液會變慢（跳起來就沒事）
  const sticky = p.z < 0.08 && onTrail(p.x, p.y);
  if (sticky && !G.ev.trailTip) { G.ev.trailTip = 1; toast('🐌 踩到黏液了，走不快！跳過去就不會變慢。', 'warn'); }
  const sp = (sprint ? 4.8 : 3.0) * (sneakKey && !sprint ? 0.45 : 1) * (sticky ? 0.45 : 1) * (isW3() ? speedMult3() : 1) * (w4 ? speedMult4() : 1) * (isW2() ? speedMult2() : 1) * (mnt ? mnt.sp : 1);
  if (p.stunT > 0) { p.stunT -= dt; fwd = 0; str = 0; }   // 被震倒、被打飛：動不了
  if (ride) { if (ride.r6) updateRide6(dt); else if (ride.climb) updateClimb4(dt, fwd); else updateSlide(dt); fwd = 0; str = 0; }   // 正在玩溜滑梯（照固定路線走）、抓著梯子（第四世界：往前推往上爬、往後拉往下爬）
  if (p.pose) { if (moving || p.stunT > 0) standUp(); fwd = 0; str = 0; }   // 坐著、躺著：一走動（或被打飛）就起來
  const wantX = Math.cos(p.face) * fwd - Math.sin(p.face) * str, wantY = Math.sin(p.face) * fwd + Math.cos(p.face) * str;   // 想往哪邊走（攀上板子用）
  if (p.mantle) { fwd = 0; str = 0; }   // 正在攀上板子
  if (sprint && !mnt) p.stam -= 28 * dt; else p.stam = Math.min(100, p.stam + 16 * dt);
  const c = Math.cos(p.face), s = Math.sin(p.face);
  const mx = c * fwd - s * str, my = s * fwd + c * str;
  const ox = p.x, oy = p.y;
  if (!p.grabbed && !p.pose) move(p, mx * sp * dt, my * sp * dt, PLAYER_R); // 被草叢人抓住腳就走不動
  p.moved = Math.hypot(p.x - ox, p.y - oy);
  bathTick(p);
  const spd = p.moved / Math.max(dt, 1e-4);
  // 跳：往上跳、再落下來；落地會發出聲音。腳下是家具的話落在家具上面（站在桌子、椅子、床、乘客的頭上），走出家具就掉下來
  if (p.mantle) {   // 攀上板子的邊緣（0.3 秒，world4.js 的 mantle4）：先往上、再往前
    const m = p.mantle; m.t = Math.min(1, m.t + dt / 0.3);
    const ku = Math.min(1, m.t * 1.7), kf = clamp((m.t - 0.35) / 0.65, 0, 1);
    Object.assign(p, { x: m.x0 + (m.x1 - m.x0) * kf, y: m.y0 + (m.y1 - m.y0) * kf, z: m.z0 + (m.z1 - m.z0) * ku, vz: 0 });
    if (m.t >= 1) p.mantle = null;
  }
  const held = ride || p.mantle;
  const gnd = held ? p.z : groundUnder(p.x, p.y);
  if (mnt && mnt.fly && !held) mountFly(dt, gnd);   // 騎著會飛的寵物：上上下下都在 mount.js
  else if (!held && (p.z > gnd + 0.001 || p.vz > 0)) {
    p.vz -= JUMP_G * dt;
    p.z += p.vz * dt;
    if (w4) {
      const mt = mantle4(p, wantX, wantY);
      if (mt) {
        p.mantle = { t: 0, x0: p.x, y0: p.y, z0: p.z, x1: mt.x, y1: mt.y, z1: mt.z }; p.vz = 0; Sound.play('step');
        if (!G.ev.mantleTip) { G.ev.mantleTip = 1; toast('🧗 抓住板子的邊緣爬上去了！站在板子旁邊（不是正下方）往它跳，就攀得上 2 公尺高的板子。', 'good'); }
      }
    }
    if (w4) { const top = headroom4(p.x, p.y, p.z); if (p.z > top) { p.z = top; if (p.vz > 0) p.vz = 0; } }   // 第四世界：在屋頂底下跳，頭會撞到屋頂
    if (p.z <= gnd) {
      const fall = -p.vz, drop = (p.fallTop || 0) - gnd;
      p.z = gnd; p.vz = 0;
      if (fall > 2) { makeNoise(6); Sound.play('land'); }
      fallHurt(drop);
      if (gnd > 0.3 && !G.ev.standTip) { G.ev.standTip = 1; toast('⤒ 站上去了！走出邊緣就會掉下來。', 'good'); }
    }
  } else if (!held && p.z < gnd) p.z = gnd;   // 被放到家具上（坐下、讀檔）
  p.air = p.z > gnd + 0.01;
  p.fallTop = p.air && !held && !mountFlying() ? Math.max(p.fallTop || 0, p.z) : p.z;   // 這一次是從多高掉下來的（落地時算掉落傷害）
  p.noise = p.air || (w4 && p.crouch) ? 0 : spd > 4 ? 12 : spd > 2.2 ? 5 : spd > 0.3 ? 1.5 : 0;
  p.noiseBurst = Math.max(0, (p.noiseBurst || 0) - dt * 12);
  G.dizzy = Math.max(0, (G.dizzy || 0) - dt * 0.45);
  G.spore = Math.max(0, (G.spore || 0) - dt * 0.35);
  // 回血燈泡：站在下面（同一個房間、2.5 格內）會慢慢回血；停電時不會
  if (G.power && p.hp < 100 && healAt(p.x, p.y)) {
    p.hp = Math.min(100, p.hp + HEAL_RATE * dt);
    if (Math.random() < dt * 6) G.fx.push({ type: 'spark', x: p.x + rand(-0.4, 0.4), y: p.y + rand(-0.4, 0.4), h: rand(0.3, 1.2), vx: 0, vy: 0, vh: rand(0.3, 0.7), life: 0.9, max: 0.9, color: [120, 255, 160] });
    if (!G.ev.healTip) { G.ev.healTip = 1; toast('💚 站在回血燈泡下面，正在慢慢回血！', 'good'); Sound.play('heal'); }
  }

  if (flashOn()) {
    p.bat = Math.max(0, p.bat - 0.8 * dt);
    if (p.bat <= 0 && !p.batWarned) { p.batWarned = true; toast('🔦 手電筒沒電了！', 'warn'); }
  }
  if (p.bat > 0) p.batWarned = false;
  p.inv = Math.max(0, p.inv - dt);
  p.hurt = Math.max(0, p.hurt - dt * 2);

  // 狀態
  const n = diffN();
  p.hunger -= 0.18 * D().hunger * dt;
  if (p.hunger <= 0) { p.hunger = 0; p.hp -= 0.8 * dt; }
  const L = lightAt(p.x, p.y);
  // 第四世界：待在自己蓋的家裡理智掉得比較慢，家裡的家具越多（溫馨度）越慢，有燈的話回得更快
  const home = w4 && atHome4(), cozy = home ? cozy4() : 0;
  if (G.phase === 'night') {
    if (L < 0.3) p.san -= (1.6 + n * 0.03) * (flashOn() ? 0.65 : 1) * (G.ev.blood ? 1.3 : 1) * D().san * (home ? 0.7 * (1 - 0.12 * cozy) : 1) * dt;
    else p.san += 2 * L * (1 + 0.15 * cozy) * dt;
  } else p.san += 1.2 * dt;
  if (p.san <= 0) { p.san = 0; p.hp -= 2 * dt; }
  if (p.hunger > 60 && p.san > 50) p.hp += (0.2 + (1 - D().dmg) * 0.3) * dt;
  p.san = clamp(p.san, 0, 100); p.hp = Math.min(100, p.hp); p.hunger = Math.min(100, p.hunger);

  // 心跳聲
  if (p.san < 30 || p.hp < 30) {
    G.ev.beatT -= dt;
    if (G.ev.beatT <= 0) { Sound.play('heartbeat'); G.ev.beatT = p.hp < 20 || p.san < 15 ? 0.7 : 1.1; }
  }
  if (p.hp <= 0) gameOver();
}

// ====================================================================
// 互動
// ====================================================================
// 目標在面向的哪個角度（0 = 正前方）
function lookAngle(tx, ty) {
  let da = Math.atan2(ty - G.p.y, tx - G.p.x) - G.p.face;
  while (da > Math.PI) da -= Math.PI * 2;
  while (da < -Math.PI) da += Math.PI * 2;
  return Math.abs(da);
}
function fixtureScore(o) {
  const p = G.p, d = Math.hypot(o.x + 0.5 - p.x, o.y + 0.5 - p.y);
  if (d > 1.7) return null;
  const a = lookAngle(o.x + 0.5, o.y + 0.5);
  if (a > 1.1 && d > 0.6) return null;
  return d + a * 0.9;
}
function nearestFixture() {
  let best = null, bs = Infinity;
  for (const o of [...G.sockets, ...G.lamps]) {
    const sc = fixtureScore(o);
    if (sc !== null && sc < bs) { bs = sc; best = o; }
  }
  return best;
}
function fixtureName(o) { return o.type === 'socket' && isW2() ? (o.id === 's_bedroom' ? '溫室吊燈' : '路燈') : LAMP_TYPES[o.type].name; }   // 第二世界的燈座是路燈（溫室裡是吊燈）

// ====================================================================
// 跟朋友一起玩：看著身邊的朋友按 E 送東西（點一下送選著的東西 1 個、按住給 5 枚硬幣）；朋友倒下了按住 E 把他扶起來
// ====================================================================
const GIFT_COINS = 5;
// 手上拿的東西（朋友的畫面畫在你的人物手上，net.js 送）：武器、蠟燭；第四世界拿著的板子 P1～P5、門 D1～D5、家具 F
function handCode() {
  if (!G || mode === 'title') return '';
  if (isW4() && G.hand && G.hand.k !== 'item') return G.hand.k === 'furn' ? 'F' : (G.hand.door ? 'D' : 'P') + (G.hand.tier || 1);
  const id = G.selId;
  return id && G.inv[id] > 0 && ITEMS[id] && (ITEMS[id].kind === 'weapon' || id === 'candle') ? id : '';
}
function friendTargets(cands) {
  if (!NET_OK || !Net.active) return;
  const p = G.p;
  for (const f of Net.friends()) {
    if (!f.ingame || f.world !== curWorld) continue;
    const d = Math.hypot(f.x - p.x, f.y - p.y);
    if (d > 1.8 || (d > 0.6 && lookAngle(f.x, f.y) > 0.55)) continue;
    if (f.down) { cands.push({ d: d - 1, id: 'revive:' + f.id, label: `扶${f.name}起來`, sub: '按住 E', hold: 2.5, action: () => reviveFriend(f) }); continue; }
    const sel = G.selId && G.inv[G.selId] > 0 ? G.selId : null, coins = (G.coins || 0) >= GIFT_COINS;
    if (!sel && !coins) continue;
    const giveSel = () => giveFriend(f, sel), giveCoins = () => giveFriend(f, 'coin');
    cands.push({ d: d - 0.2, id: 'gift:' + f.id, label: sel ? `送${itemName(sel)}給${f.name}` : `給${f.name} ${GIFT_COINS} 枚硬幣`,
      sub: sel ? (coins ? `點一下 E 送 1 個；按住 E 給 ${GIFT_COINS} 枚硬幣` : '按 E 送 1 個') : '按住 E',
      ...(sel && coins ? { hold: 0.8, tap: giveSel, action: giveCoins } : sel ? { hold: 0, action: giveSel } : { hold: 0.8, action: giveCoins }) });
  }
}
function giveFriend(f, id) {
  const n = id === 'coin' ? GIFT_COINS : 1;
  if (id === 'coin') { if ((G.coins || 0) < n) return; G.coins -= n; }
  else { if (!(G.inv[id] > 0)) return; removeItem(id, 1); }
  Net.sendTo(f.id, 'gift', { id, n });
  Sound.play('pickup');
  toast(`🎁 把${id === 'coin' ? `${n} 枚硬幣` : itemName(id)}送給${f.name}了。`, 'good');
  invDirty = true;
}
function reviveFriend(f) {
  Net.sendTo(f.id, 'revive', {});
  Sound.play('heal');
  toast(`🤝 你把${f.name}扶起來了！`, 'good');
}
// 朋友送東西來：收進背包（第四世界背包滿了、已經有一把一樣的武器就退回去）
function gotGift(d, from) {
  const fr = Net.friends().find(x => x.id === from), name = fr ? fr.name : '朋友';
  const id = d && d.id, n = clamp(Math.floor(+d.n) || 1, 1, 99);
  const back = why => Net.sendTo(from, 'giftback', { id, n, why });
  if (id !== 'coin' && (!ITEMS[id] || FLASH_UP[id])) return;
  if (!G || mode === 'title' || mode === 'cutscene') { back('busy'); return; }
  if (id === 'coin') { G.coins = (G.coins || 0) + n; toast(`🎁 ${name}給你 ${n} 枚硬幣。`, 'good'); }
  else {
    if (UNIQUE_CONV[id] && G.inv[id]) { back('has'); return; }
    if (isW4() && !G.inv[id] && bagUsed() >= bagSlots()) { back('full'); toast(`🎒 ${name}想送你${itemName(id)}，可是你的背包滿了。`, 'warn'); return; }
    addItem(id, n);
    toast(`🎁 ${name}送你${itemName(id)}${n > 1 ? ' ×' + n : ''}。`, 'good');
  }
  Sound.play('pickup');
  invDirty = true;
  if (mode === 'modal') refreshModal();
}
// 朋友收不下：東西退回來
function gotGiftBack(d, from) {
  if (!G || mode === 'title' || !d) return;
  const fr = Net.friends().find(x => x.id === from), name = fr ? fr.name : '朋友', id = d.id, n = clamp(Math.floor(+d.n) || 1, 1, 99);
  if (id === 'coin') addCoins(n); else if (ITEMS[id]) addItem(id, n); else return;
  toast(`🎒 ${{ has: `${name}已經有${itemName(id)}了`, full: `${name}的背包滿了`, busy: `${name}現在不在遊戲裡` }[d.why] || '送不過去'}，${id === 'coin' ? '硬幣' : itemName(id)}退回來了。`, 'warn');
  invDirty = true;
}
if (NET_OK) {
  Net.on('gift', gotGift);
  Net.on('giftback', gotGiftBack);
  Net.on('revive', (d, from) => Net.wake(from));
  // 有人倒下了：晚上的話今晚多 NET_DIE_SECS 秒（房主算時間；設計師第六、七次紙條）
  Net.on('died', (d, from) => {
    const f = Net.friends().find(x => x.id === from);
    if (d && d.night && Net.isHost && G && G.phase === 'night') G.t = Math.max(0, G.t - NET_DIE_SECS);
    toast(`💀 ${f ? f.name : '朋友'}倒下了！${d && d.night ? `今晚多 ${NET_DIE_SECS} 秒。` : ''}看著他按住 E 可以把他扶起來。`, 'warn');
  });
}
function getTarget() {
  const p = G.p, ev = G.ev;
  const cands = [];
  if (ride && ride.r6) return rideTarget6();   // 第六關：坐在摩天輪、旋轉木馬上，E 就是下來（world6.js）
  if (isW4() && handBig()) { addTargets4(cands); return cands[0]; }   // 第四世界拿著板子或家具：E 就是放下
  if (p.pose) { poseTargets(cands); return cands[0] || null; }       // 坐著、躺著：E 就是起來
  poseTargets(cands);   // 坐下、躺下
  friendTargets(cands);   // 跟朋友一起玩：送東西、扶起倒下的朋友
  const fx = nearestFixture();
  if (fx) {
    // 拿起和安裝同一顆按鈕：手上選著（不一樣的）燈泡就裝上，不然就拿起來
    const d = fixtureScore(fx) - 0.35;
    const sel = G.selId && ITEMS[G.selId].kind === 'bulb' ? ITEMS[G.selId] : null;
    const bulbTxt = fx.bulb ? bulbName(fx.bulb) : '沒有燈泡';
    if (sel && sel.tier !== fx.bulb) cands.push({ d, id: 'fx', label: `${isW4() && fx.free ? '換成' : '安裝'} ${bulbName(sel.tier)}`, sub: `${fixtureName(fx)}：${bulbTxt}${fx.bulb ? '（換下來的會收回背包）' : ''}`, hold: 0, action: () => installBulb(fx, sel.tier) });
    else if (fx.kind === 'lamp') cands.push({ d, id: 'fx', label: `拿起${fixtureName(fx)}`, sub: fx.bulb ? `上面的${bulbTxt}會一起收回背包` : '', hold: 0, action: pickUp });
    else if (fx.bulb) cands.push({ d, id: 'fx', label: `拆下${bulbTxt}`, sub: fixtureName(fx), hold: 0, action: pickUp });
    else cands.push({ d, id: 'fx', label: `${fixtureName(fx)}：沒有燈泡`, sub: '在物品欄選燈泡，再按 E 安裝' });
  }
  for (const f of FURN) {
    const rd = rectDist(p.x, p.y, f);
    if (rd > 1.15) continue;
    const nx = clamp(p.x, f.x, f.x + f.w), ny = clamp(p.y, f.y, f.y + f.h);
    const a = Math.min(lookAngle(nx, ny), lookAngle(f.x + f.w / 2, f.y + f.h / 2));
    if (a > 1.0 && rd > 0.35) continue;
    const d = rd + a * 0.9;
    if (f.move || f.type === 'plankpile') continue;   // 第四世界可以搬的家具、板材堆在 addTargets4
    if (f.id === 'tvcab' && ev.tvOn) cands.push({ d: d - 0.5, id: 'tvOff', label: '關掉電視', hold: 1, action: tvOff });
    else if (f.id === 'closet' && ev.closet > 0) cands.push({ d: d - 0.5, id: 'closetHold', label: '壓住衣櫃門', hold: 2, action: () => { ev.closet = 0; Sound.play('thump'); toast('你用力壓住衣櫃門……裡面安靜了。', 'good'); } });
    else if (f.loot && !(isW4() && DISPLAY4[f.type])) {
      // 可以坐的座位（椅墊底下塞著東西）：按住 E 搜索、點一下 E 坐下
      const sit = !p.pose && FURN_SIT[f.type] && seatSpots(f).length && !airborne(p);
      cands.push({ d, id: 'search:' + f.id, label: `搜索 ${f.name}`, sub: sit ? '點一下 E：坐下' : '', hold: 0.7, action: () => search(f), tap: sit ? () => sitDown(f) : undefined });
    }
    else if (f.type === 'toilet') {   // 馬桶：按住 E（平板按住互動鈕）沖水、點一下坐下（跟有東西可搜的座位一樣）
      const sit = !p.pose && seatSpots(f).length && !airborne(p);
      cands.push({ d, id: 'toilet', label: '沖水', sub: sit ? '點一下 E：坐在馬桶上' : '', hold: 0.5, tap: sit ? () => sitDown(f) : undefined, action: () => flushToilet(f) });
    }
    else if (f.type === 'phone' && ev.phone > 0) cands.push({ d: d - 0.5, id: 'phone', label: '接電話', hold: 0, action: answerPhone });
    else if (f.type === 'workbench') cands.push({ d, id: 'workbench', label: '使用工作台（合成燈泡）', hold: 0, action: openCraft });
    else if (f.type === 'slide') {   // 第二世界的溜滑梯：站在爬梯那一頭（西邊）才能爬
      if (p.x < f.x + 0.4 && Math.abs(p.y - f.y - f.h / 2) < 1.0) cands.push({ d: d - 0.3, id: 'slide', label: '爬上溜滑梯', sub: '按住 E，從另一頭滑下來', hold: 0.5, action: () => startSlide(f) });
      else cands.push({ d: d + 0.3, id: 'slideSide', label: '溜滑梯', sub: '從有爬梯的那一頭（西邊）爬上去' });
    }
    else if (f.type === 'gacha') cands.push({ d, id: 'gacha', label: `轉扭蛋（${GACHA_PRICE} 🪙 一次）`, hold: 0, action: openGacha });
    else if (f.type === 'tchest') {
      if (G.chests[f.id]) { /* 打開過的寶箱已經不見了 */ }
      else if (G.inv.key) cands.push({ d: d - 0.3, id: 'chest:' + f.id, label: '用鑰匙打開寶箱', hold: 0.8, action: () => openChest(f) });
      else cands.push({ d, id: 'chestLocked', label: '上鎖的寶箱（需要鑰匙）' });
    } else if (f.type === 'breaker') {
      if (!G.power) cands.push({ d: d - 0.5, id: 'breaker', label: isW3() ? '重新啟動發電機' : '重啟電源', hold: 3, action: restorePower });
      else cands.push({ d, id: 'breakerOk', label: isW3() ? '發電機：運作正常' : '電箱：運作正常' });
    }
  }
  for (const fl of G.flowers) {
    const rd = Math.hypot(fl.x - p.x, fl.y - p.y);
    if (rd > 1.5) continue;
    const a = lookAngle(fl.x, fl.y);
    if (a > 1.0 && rd > 0.5) continue;
    if (fl.ptype === 'shroom') { if (fl.grow >= 0.3) cands.push({ d: rd - 0.3 + a * 0.9, id: 'shroom', label: '千眼菇太大了，拔不起來', sub: '用手電筒照它、用武器打它' }); continue; }
    const sun = fl.ptype === 'sunflower';
    cands.push({ d: rd - 0.3 + a * 0.9, id: 'flower', label: sun ? '拔掉向日葵眼' : '拔掉眼球花', hold: sun ? 1.2 : 1.5, action: () => pullFlower(fl) });
  }
  if (merchantHere()) {
    const md = Math.hypot(MERCHANT_POS.x - p.x, MERCHANT_POS.y - p.y);
    if (md < 1.7 && (lookAngle(MERCHANT_POS.x, MERCHANT_POS.y) < 1.0 || md < 0.7)) cands.push({ d: md - 0.4, id: 'merchant', label: isW6() ? '人形模特兒：賣照片、買東西' : '跟神秘商人買東西', hold: 0, action: openShop });
  }
  if (G.gift) {
    const gd = Math.hypot(GIFT_POS.x - p.x, GIFT_POS.y - p.y);
    if (gd < 1.5 && (lookAngle(GIFT_POS.x, GIFT_POS.y) < 1.0 || gd < 0.6)) cands.push({ d: gd - 0.3, id: 'gift', label: '打開早晨禮物', hold: 0.6, action: openGift });
  }
  const fd = FRONT_DOOR ? rectDist(p.x, p.y, { x: FRONT_DOOR.x, y: FRONT_DOOR.y, w: 1, h: 1 }) : Infinity;   // 第五世界的草原沒有門
  if (fd < 1.15 && lookAngle(FRONT_DOOR.x + 0.5, FRONT_DOOR.y + 0.5) < 1.0) cands.push({ d: fd, id: 'front', label: isW4() ? '出口的自動門' : isW3() ? '打開連結處的門' : '打開前門', hold: 0, action: openFrontDoor });
  if (isW3()) addTargets3(cands);   // 火爐、寶箱、可以關的機車室門
  if (isW4()) addTargets4(cands);   // 自己蓋的牆和門、板材堆、地上的板子、可以搬的家具
  addTargetsHoliday(cands);   // 節日限定：節日的 NPC、禮物盒、南瓜（holiday.js）
  if (isW2()) { addTargetsFarm2(cands); addTargetsGarden2(cands); }   // 第二世界種水果：花園商人、溫室的土地、水井接水（farm2.js）
  cands.sort((a, b) => a.d - b.d);
  return cands[0] || null;
}
// 同一顆 E：tap 是點一下的動作（放開時才做，還沒按住到一半的話），hold 是按住的動作（第四世界的家具：點一下打開、按住拿起來）
function interactPress() {
  const t = G.target;
  if (t && t.action && !t.hold) t.action();
  else if (t && t.tap) G.tapId = t.id;
}
function interactRelease() {
  const t = G.target;
  if (G && G.tapId && t && t.tap && t.id === G.tapId && !G.holdLock && (G.holdId !== t.id || G.holdProg < t.hold * 0.5)) t.tap();
  if (G) G.tapId = null;
}
function updateHold(dt) {
  const t = G.target;
  if (t && t.hold && keys.e && !G.holdLock) {
    if (G.holdId !== t.id) { G.holdId = t.id; G.holdProg = 0; }
    G.holdProg += dt;
    if (G.holdProg >= t.hold) { G.holdProg = 0; G.holdLock = true; t.action(); }
  } else { G.holdProg = 0; G.holdId = null; }
}
function restorePower() {
  G.power = true;
  Sound.play('breaker'); Sound.play('powerUp');
  toast('💡 電力恢復了！', 'good');
}
function sleep() {
  if (isGuest()) { toast('🛏️ 跟朋友一起玩的時候不能睡到傍晚：時間是房主決定的。'); return; }
  G.t = Math.max(G.t, DAY_LEN - 25);
  G.p.san = Math.min(100, G.p.san + 20);
  toast('你睡了一覺……醒來時天快黑了。', 'good');
}
function answerPhone() {
  G.ev.phone = 0;
  if (Math.random() < 0.4) {
    const f = pick(FURN.filter(f => f.loot));
    const tier = Math.min(NORMAL_MAX, rollTier(f.room.level, G.day) + 1);
    G.containers[f.id].items.push('bulb' + tier);
    Sound.play('dawn');
    toast(`☎️ 一個溫柔的聲音說：「${f.room.name}的${f.name}裡……有光。」`, 'good');
  } else {
    G.p.san -= 15 * D().san;
    if (G.day >= INTRO.momo && !G.enemies.some(e => e.kind === 'momo') && Math.random() < 0.4) {
      const e = spawnEnemy('momo');
      if (e) {
        e.state = 'hunt'; setMomoTarget(e, G.p.x, G.p.y);
        Sound.play('cackle', 0.6);
        toast('☎️ 話筒那頭傳來咯咯的笑聲：「我聽到你了。」', 'warn');
        return;
      }
    }
    Sound.play('whisper');
    toast('☎️ 話筒裡只有沙沙聲……還有人在叫你的名字。', 'warn');
  }
}
function openFrontDoor() {
  const ev = G.ev;
  makeNoise(10);
  if (G.phase === 'night' && ev.knock > 0) {
    ev.knock = 0;
    for (const at of frontInside()) { const e = spawnEnemy('shadow', at); if (e) e.spawn = 0.3; }
    G.p.san -= 20 * D().san; G.shake = 0.6;
    Sound.play('hurt');
    toast('你打開了門……門外什麼都沒有。然後，有東西擠了進來！', 'warn');
  } else if (G.phase === 'night') toast('門外一片漆黑……還是別開了。');
  else if (ev.delivery > 0) takeDelivery();
  else if (isW4()) toast('🚪 自動門打不開……玻璃外面只有一片白霧。這間賣場沒有出口。');
  else if (isW3()) toast('連結處的門外只有呼嘯的風和鐵軌，還是待在車廂裡吧。');
  else if (isW2()) toast('門外只有一片刺眼的白光，什麼都看不見。還是待在花園裡吧。');
  else toast('門外被濃霧包圍，什麼都看不見。還是待在家裡吧。');
}

// 蠟燭（設計師第八次紙條）：第一、二世界一根燒 90 秒、第三世界 60 秒、第四世界開始 35 秒（data.js 的 CANDLE_SECS）。
// 選著蠟燭那一格＝拿在左手點著，會發光、會燒；收回書包就熄掉，剩幾秒記著（p.candleLeft，存檔也記），再拿出來接著燒，不會重來
const candleFull = () => CANDLE_SECS[curWorld] || 90;
function updateCandle(dt) {
  const p = G.p;
  if (!candleHeld()) return;
  const before = Math.ceil(p.candleLeft ?? candleFull());
  p.candleLeft = (p.candleLeft ?? candleFull()) - dt;
  if (p.candleLeft <= 0) {
    p.candleLeft = undefined; removeItem('candle');
    toast(G.inv.candle ? `🕯️ 手上的蠟燭燒完了，換上新的一根（還有 ${G.inv.candle} 根）。` : '🕯️ 手上的蠟燭燒完了……', 'warn');
  } else if (Math.ceil(p.candleLeft) !== before) invDirty = true;   // 物品列上的秒數
}
function useSelected() {
  const id = G.selId;
  if (!id || !G.inv[id]) return;
  const it = ITEMS[id], p = G.p;
  if (it.kind === 'seed2' || it.kind === 'fruit2') { useFarm2(id); return; }   // 第二世界的種子、水果（farm2.js）
  if (it.kind === 'pet5') { usePet5(id); return; }   // 第五關收進背包的寵物：打開寵物選單（pets5.js）
  switch (it.kind) {
    case 'food': {
      makeNoise(3);
      if (it.hunger) p.hunger = Math.min(100, p.hunger + it.hunger);
      if (it.san) p.san = Math.min(100, p.san + it.san);
      if (it.warm && (isW3() || isW4())) p.temp = Math.min(100, p.temp + it.warm);
      if (it.hp) p.hp = Math.min(100, p.hp + it.hp);
      if (it.cool && isW2()) coolDown2(it.cool);   // 挫冰（garden2.js）
      G.eat = { id, t: 0.7 };   // 3D 畫面：左手把它拿到嘴邊（render3d.js 的 syncHandItem）
      removeItem(id); Sound.play('eat'); toast(`使用了${it.name}（${it.desc}）`);
      break;
    }
    case 'battery':
      if (p.bat >= 99) { toast('手電筒電量已經滿了。'); return; }
      p.bat = Math.min(100, p.bat + 50); removeItem(id); Sound.play('click'); toast('🔋 換上新電池。');
      break;
    case 'candle': {
      const room = roomGrid[Math.floor(p.y)][Math.floor(p.x)];
      if (!room) { toast('這裡不能放蠟燭。'); return; }
      const life = Math.max(3, p.candleLeft ?? candleFull());   // 手上那根燒到剩幾秒，放在地上就只能再燒幾秒
      G.candles.push({ x: p.x, y: p.y + 0.1, room, life });
      p.candleLeft = undefined;
      removeItem(id); Sound.play('place'); toast(`🕯️ 把蠟燭放在地上（還能燒 ${Math.ceil(life)} 秒）。`);
      break;
    }
    case 'lamp': placeLamp(it.lamp, id); break;
    case 'key': toast('🗝️ 走到上鎖的寶箱前按 E 就會用鑰匙打開。'); break;
    case 'weapon': useWeapon(id); break;
    case 'ammo': {
      const gun = id === 'marble' ? 'slingshot' : 'watergun';
      toast(G.inv[gun] ? `${it.icon} 在物品欄選${ITEMS[gun].name}，按 Q 就會用掉${it.name}。` : `${it.icon} 要先找到${ITEMS[gun].name}才能用${it.name}。`);
      break;
    }
    case 'charm': toast('📿 護身符帶在身上就有效，被怪物抓到只扣一半的血。'); break;
    case 'bath5': useBath5(); break;
    case 'plank': unstow4(id); break;
    case 'use6': use6(id); break;   // 第六關的東西：神仙藥草、閃光燈泡、能量飲料、彩色蘑菇（world6.js）
    case 'film6': loadFilm6(); toast(isW6() ? '🎞️ 膠卷會自動裝進相機。按相機拍照，一張用 1 張。' : '🎞️ 膠卷是褪色遊園（第六關）的相機用的。'); break;   // 收在書包裡的板子、門：拿到手上（world4.js）
    case 'block': placeBlock5(it.tier); break;   // 第五世界：把方塊放在你看著的地方（world5.js）   // 第五世界：沐浴球丟進水裡（world5.js）
    case 'tool5': toast('🎣 釣竿帶在身上就有效：走到水邊看著水按住 E 釣魚，快一倍。'); break;
    case 'fuel': {
      if (isW4()) { const f = FURN.find(o => o.type === 'fireplace4' && !o.held && rectDist(p.x, p.y, o) < 1.4); if (f) fuelFire4(f, id); else toast(`🪵 走到火爐前面按 E，就會把${itemName(id)}丟進去燒（火爐可以從樣品間搬回家）。`); break; }
      useFuel(id); break;
    }
    case 'bulb': {
      if (isW4()) { useBulb4(it.tier); break; }   // 燈泡全變檯燈：選燈泡按 Q 就在前面放一盞檯燈
      const fx = nearestFixture();
      if (!fx) { toast(isW2() ? '靠近路燈或燈具才能安裝燈泡。' : '靠近天花板燈座或燈具才能安裝燈泡。'); return; }
      installBulb(fx, it.tier);
      break;
    }
  }
}
function lampTile() {
  const p = G.p;
  const ok = (x, y) => inMap(x, y) && tiles[y][x] === 1 && !solid[y][x] &&
    ![...G.sockets, ...G.lamps].some(o => o.x === x && o.y === y);
  const tx = Math.floor(p.x + Math.cos(p.face) * 0.95), ty = Math.floor(p.y + Math.sin(p.face) * 0.95);
  if (isW4()) {
    // 第四世界（設計師第六次紙條：燈沒有限制只能放哪，鐵架上也可以，只要兩個東西不黏在一起）：
    // 前面那一格是家具就放在它上面（桌上、櫃子上、貨架的某一層），站在屋頂上就放在屋頂上；同一格同一個高度不能有兩盞
    const z = p.z || 0, free = (x, y, h) => !G.lamps.some(o => o.x === x && o.y === y && Math.abs((o.h || 0) - h) < 0.4);
    const spot = (x, y) => {
      if (!inMap(x, y) || tiles[y][x] !== 1 || (dynSolid && dynSolid[y][x])) return null;
      const f = furnGrid[y][x];
      let h = 0;
      if (f) {
        const inRack = !!deckAt(Math.floor(p.x), Math.floor(p.y), z);   // 自己蹲在貨架裡：放在腳下這一層；站在外面：放在胸口高的那一層
        const dk = FURN_DECKS[f.type] ? deckAt(x, y, inRack ? z : z + 1.35) : null, top = dk ? dk.h : FURN_DECKS[f.type] ? null : tileTopH(x, y);
        if (top === null || top > z + 1.5 || top < z - 1.2) return null;   // 站不上去的家具（太高、沒有平的頂面）放不了
        h = top;
      } else if (solid[y][x]) return null;
      else h = Math.max(0, surf4(x + 0.5, y + 0.5, z + 0.3) - 0.04);
      return free(x, y, h) ? { x, y, h: Math.round(h * 100) / 100 } : null;
    };
    const a = !moveBlocked4(p.x, p.y, tx + 0.5, ty + 0.5) ? spot(tx, ty) : null;   // 不要放到牆的另一邊
    return a || spot(Math.floor(p.x), Math.floor(p.y));
  }
  if (ok(tx, ty)) return { x: tx, y: ty };
  if (ok(Math.floor(p.x), Math.floor(p.y))) return { x: Math.floor(p.x), y: Math.floor(p.y) };
  return null;
}
function placeLamp(type, id) {
  const t = lampTile();
  if (!t) { toast('這裡放不下。'); return; }
  G.lamps.push({ kind: 'lamp', type, x: t.x, y: t.y, h: t.h || 0, room: roomGrid[t.y][t.x], bulb: 0, dying: 0, ...(type === 'tv' ? { face: Math.round((G.p.face + Math.PI) * 100) / 100 } : {}) });   // 電視的螢幕朝向你
  removeItem(id); Sound.play('place');
  toast(`放下了${ITEMS[id].name}。選擇燈泡後看著它按 E 裝上。`);
  const bulbs = invList().filter(i => ITEMS[i].kind === 'bulb');
  if (bulbs.length) { G.selId = bulbs[0]; invDirty = true; }
}
function installBulb(fx, tier) {
  if (fx.bulb === tier) { toast('已經是同一種燈泡了。'); return; }
  const old = fx.bulb;
  if (old) addItem('bulb' + old);
  fx.bulb = tier; fx.dying = 0;
  removeItem('bulb' + tier);
  Sound.play('install');
  if (isW4() && fx.free && (fx.type === 'tv' || fx.type === 'desk')) {
    // 第四世界的燈泡就是整盞檯燈或整台電視：換成另一個（換下來的收回背包）
    fx.type = isTvTier(tier) ? 'tv' : 'desk';
    net4('lampset', { uid: uidOf4(fx), bulb: tier, type: fx.type });   // 跟朋友一起玩
    toast(`💡 換成${bulbName(tier)}了${old ? `（${bulbName(old)}收回背包）` : ''}。`, 'good');
    return;
  }
  let msg = `💡 在${fixtureName(fx)}裝上了${bulbName(tier)}`;
  if (old) msg += `（換下${bulbName(old)}）`;
  if (!G.power) msg += '，但現在停電了';
  toast(msg, 'good');
  const bp = bulbPos(fx);
  for (let i = 0; i < 6 + tier * 2; i++) {
    const a = Math.random() * Math.PI * 2, s = rand(0.3, 1.2);
    G.fx.push({ type: 'spark', x: bp.x, y: bp.y, h: bp.h, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vh: rand(-1, 1), life: rand(0.4, 0.9), max: 0.9, color: bulbRGB(tier) });
  }
}
function pickUp() {
  const fx = nearestFixture();
  if (!fx) return;
  if (fx.kind === 'lamp') {
    if (!fx.free) addItem(lampItemId(fx.type));   // 第四世界用燈泡直接放的檯燈：收回來只剩燈泡
    if (fx.bulb) addItem('bulb' + fx.bulb);
    G.lamps.splice(G.lamps.indexOf(fx), 1);
    if (isW4() && fx.free) net4('unlamp', { uid: uidOf4(fx) });   // 跟朋友一起玩
    Sound.play('pickup'); toast(`拿起了${fixtureName(fx)}。`);
  } else if (fx.bulb) {
    addItem('bulb' + fx.bulb);
    toast(`拆下了${bulbName(fx.bulb)}。`);
    fx.bulb = 0; Sound.play('click');
  } else toast('燈座是空的。');
}

// ====================================================================
// 跳（每個世界都能跳；設計師：要可以跳躍！！！）
// ====================================================================
const JUMP_V = 5.2, JUMP_G = 22;     // 起跳速度、重力：跳 0.6 公尺高、0.47 秒落地（設計師說不要像在外太空一樣，要有重力）
// 第三世界跳得比較高（1.3 公尺）：設計師要能跳到床、椅子、桌子、乘客的頭上
const JUMP_V_WORLD = { 3: 7.6, 4: 7.6, 5: 7.6 };   // 第五世界也要跳得上一格高的方塊
const _JUMP_NOTE = 0;   // 第三、四世界跳得比較高（可以跳上桌子；第四世界設計師說要可以跑跳）
function tryJump() {
  if (!G || mode !== 'play') return;
  const p = G.p;
  if (p.grabbed) { grabEscapePress(); return; }   // 被草叢人抓住：連按跳掙脫
  if (ride && ride.climb) { letGoLadder4(); return; }   // 抓著梯子：放手
  if (ride && ride.r6) { leaveRide6(); return; }        // 第六關：坐在摩天輪、旋轉木馬上，按跳下來（摩天輪要轉到最低點）
  if (p.pose) { standUp(); return; }               // 坐著、躺著：先起來
  if (mountDef() && mountDef().fly) return;   // 騎著會飛的寵物：按住往上飛（mount.js 的 mountFly）
  if (airborne(p)) { petAirJump5(); return; }   // 第五關的寵物「浮空水母豚」：空中多跳一次（pets5.js）
  p.vz = (JUMP_V_WORLD[curWorld] || JUMP_V) * (mountOn() ? 1.25 : 1);
  p.stam = Math.max(0, p.stam - 6);
  Sound.play('jump');
}

// ====================================================================
// 坐下、躺下（通用：照 data.js 的 FURN_SIT、FURN_LIE 查家具的 type）。對著椅子、座位按 E 坐下（鏡頭降到坐姿、面向座位朝向），
// 對著床按 E 躺下（鏡頭躺平看天花板）；一走動、按跳或再按 E 就起來（站到家具旁邊）。坐的高度就是那一格的 FURN_TOP_H
// ====================================================================
const SIDE_FACE = { n: -Math.PI / 2, s: Math.PI / 2, e: 0, w: Math.PI };
// 家具的正面朝哪邊（旁邊走得到的格子最多的那一面；跟 3D 畫面擺家具的方向一樣）
function furnFront(f) {
  const walk = (x, y) => (inMap(x, y) && !isSolid(x, y) ? 1 : 0);
  const c = { s: 0, n: 0, e: 0, w: 0 };
  for (let x = f.x; x < f.x + f.w; x++) { c.n += walk(x, f.y - 1); c.s += walk(x, f.y + f.h); }
  for (let y = f.y; y < f.y + f.h; y++) { c.w += walk(f.x - 1, y); c.e += walk(f.x + f.w, y); }
  return ['s', 'n', 'e', 'w'].reduce((a, b) => (c[b] > c[a] ? b : a), 's');
}
// 這件家具哪幾格可以坐（沒有乘客的格子）：[{ x, y, face, h }]，離玩家近的排前面
function seatSpots(f) {
  const spec = FURN_SIT[f.type];
  if (!spec) return [];
  const taken = paxSpots(f), out = [];
  for (let dy = 0; dy < f.h; dy++) for (let dx = 0; dx < f.w; dx++) {
    if (taken.some(s => s[0] === dx && s[1] === dy)) continue;
    const side = spec.tiles ? spec.tiles(f, dx, dy) : spec.face || furnFront(f);
    const h = furnTopH(f, dx, dy);
    if (!side || h === null) continue;
    out.push({ x: f.x + dx + 0.5, y: f.y + dy + 0.5, face: SIDE_FACE[side], h });
  }
  return out.sort((a, b) => Math.hypot(a.x - G.p.x, a.y - G.p.y) - Math.hypot(b.x - G.p.x, b.y - G.p.y));
}
const POSE_DROP = { sit: 0.8, lie: 1.4 };   // 鏡頭比站著低多少（坐著眼睛在座面上 0.75 公尺、躺著在床面上 0.15 公尺）
function sitDown(f) {
  const s = seatSpots(f)[0];
  if (!s) return;
  const p = G.p;
  p.pose = { kind: 'sit', f: f.id }; p.camDrop = POSE_DROP.sit;
  Object.assign(p, { x: s.x, y: s.y, z: s.h, vz: 0, face: s.face, pitch: -0.05 });
  Sound.play(f.type === 'bathtub' ? 'splash' : 'click'); flow = null;
  if (f.type === 'bathtub') { p.inTub = true; if (!G.ev.tubTip) { G.ev.tubTip = 1; toast('🛁 你坐進浴缸，溫水淹到胸口……走動、按跳或再按 E 就會站起來。'); } }
  else if (f.type === 'toilet') { if (!G.ev.wcTip) { G.ev.wcTip = 1; toast('🚽 你坐在馬桶上。按住 E 沖水，點一下 E 或走動就站起來。'); } }
  else if (!G.ev.sitTip) { G.ev.sitTip = 1; toast('🪑 你坐了下來。走動、按跳或再按 E 就會站起來。'); }
}
// ---------- 第一世界的浴室（設計師第十一次紙條）：走進浴缸踩到水、沖馬桶 ----------
// 腳下是不是浴缸裡（踩在缸底的高度、不是跳在半空中）
function inTub(p) {
  const f = inMap(Math.floor(p.x), Math.floor(p.y)) ? furnGrid[Math.floor(p.y)][Math.floor(p.x)] : null;
  return !!(f && f.type === 'bathtub' && p.z < FURN_TOP_H.bathtub + 0.05);
}
// 每一幀：一腳踩進浴缸嘩啦一聲；在水裡走路有水聲
function bathTick(p) {
  const w = inTub(p);
  if (w && !p.inTub) { Sound.play('splash'); if (!G.ev.tubIn) { G.ev.tubIn = 1; toast('🛁 你踩進浴缸，水是溫的……看著浴缸按 E 可以坐下來泡澡。'); } }
  if (w && p.moved > 0.001) { p.tubStep = (p.tubStep || 0) + p.moved; if (p.tubStep > 0.7) { p.tubStep = 0; Sound.play('splash', 0.35); } }
  p.inTub = w;
}
// 沖馬桶：把手壓下去、水捲成漩渦沖下去，再慢慢灌回來（3D 在 render3d.js 照 G.flushAt 畫；沖完 3.5 秒才能再沖）
const FLUSH_SECS = 3.5;
function flushToilet(f) {
  if (G.time - (G.flushAt ?? -99) < FLUSH_SECS) return;
  G.flushAt = G.time; G.flushN = (G.flushN || 0) + 1;
  Sound.play('flush');
  if (!G.ev.flushTip) { G.ev.flushTip = 1; toast('🚽 嘩啦啦——水捲成漩渦沖下去了。'); }
}
function lieDown(f) {
  const p = G.p, h = furnTopH(f, 0, 0) || 0.5, long = f.w >= f.h;
  p.pose = { kind: 'lie', f: f.id }; p.camDrop = POSE_DROP.lie;
  // 躺平：頭在床頭（西邊／北邊），鏡頭往上看天花板
  Object.assign(p, { x: f.x + (long ? 0.6 : f.w / 2), y: f.y + (long ? f.h / 2 : 0.6), z: h, vz: 0, face: long ? 0 : Math.PI / 2, pitch: 1.2 });
  Sound.play('click'); flow = null;
  if (!G.ev.lieTip) { G.ev.lieTip = 1; toast(G.phase === 'day' ? '🛏️ 你躺了下來。按住 E 可以睡到傍晚；走動或點一下 E 就起來。' : '🛏️ 你躺了下來……晚上躺著可不太安全。走動或按 E 就起來。'); }
}
// 站起來：站到家具旁邊的地板上
function standUp() {
  const p = G.p;
  if (!p.pose) return;
  const f = FURN_BY_ID[p.pose.f];
  p.pose = null; p.camDrop = 0;
  if (f) {
    const tx = Math.floor(p.x), ty = Math.floor(p.y);
    let best = null, bd = Infinity;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const x = tx + dx + 0.5, y = ty + dy + 0.5;
      if (!walkable(x, y)) continue;
      const d = Math.abs(dx) + Math.abs(dy) - (Math.cos(p.face) * dx + Math.sin(p.face) * dy) * 0.3;   // 優先站到面前那一格
      if (d < bd) { bd = d; best = { x, y }; }
    }
    if (best) Object.assign(p, { x: best.x, y: best.y, z: 0 });
  }
  if (p.pitch > 0.6) p.pitch = 0;
  p.vz = 0; flow = null;
}
// 互動：對著可以坐、可以躺的家具（坐著、躺著的時候只剩「起來」）
function poseTargets(cands) {
  const p = G.p;
  if (p.pose) {
    const f = FURN_BY_ID[p.pose.f];
    if (p.pose.kind === 'lie' && f && (f.type === 'bed' || (FURN4[f.type] || {}).fn === 'bed') && G.phase === 'day' && G.t < DAY_LEN - 25) cands.push({ d: -1, id: 'getup', label: '起來', sub: '按住 E：睡到傍晚', hold: 1.2, tap: standUp, action: () => { sleep(); standUp(); } });
    else if (f && f.type === 'toilet') cands.push({ d: -1, id: 'getup', label: '沖水', sub: '點一下 E：站起來', hold: 0.5, tap: standUp, action: () => flushToilet(f) });
    else cands.push({ d: -1, id: 'getup', label: p.pose.kind === 'lie' ? '起來' : '站起來', hold: 0, action: standUp });
    return;
  }
  if (airborne(p)) return;
  for (const f of FURN) {
    const sit = FURN_SIT[f.type], lie = FURN_LIE[f.type];
    if (!sit && !lie) continue;
    if (isW4() && f.move) continue;   // 第四世界可以搬的椅子、床在 addTargets4（點一下坐下、按住拿起來）
    const rd = rectDist(p.x, p.y, f);
    if (rd > 1.15) continue;
    const a = Math.min(lookAngle(clamp(p.x, f.x, f.x + f.w), clamp(p.y, f.y, f.y + f.h)), lookAngle(f.x + f.w / 2, f.y + f.h / 2));
    if (a > 1.0 && rd > 0.35) continue;
    const d = rd + a * 0.9 + 0.05;
    if (lie) {
      if (f.type === 'bed' && G.phase === 'day' && G.t < DAY_LEN - 25) cands.push({ d: d - 0.1, id: 'lie:' + f.id, label: '躺下', sub: '按住 E：睡到傍晚', hold: 1.2, tap: () => lieDown(f), action: sleep });
      else cands.push({ d, id: 'lie:' + f.id, label: '躺下', hold: 0, action: () => lieDown(f) });
    } else if (seatSpots(f).length) {
      // 有東西可以搜的座位：點一下 E 坐下、按住 E 搜索（搜索的選項會排在前面，這裡就不重複）
      if (f.loot) continue;
      if (f.type === 'toilet') continue;   // 馬桶：按住沖水、點一下坐下（getTarget）
      cands.push({ d, id: 'sit:' + f.id, label: FURN_SIT[f.type].label || '坐下', hold: 0, action: () => sitDown(f) });
    }
  }
}

// ====================================================================
// 第二世界的溜滑梯（設計師要求「溜滑梯要能玩」）：對著爬梯那一頭按住 E，爬上去、站上平台、從另一頭滑下來。
// 整段是固定路線（直接改位置和高度），期間不能走動；天花板在第二世界加高了，站在平台上才不會撞到
// ====================================================================
let ride = null;
const SLIDE_T = { climb: 1.3, top: 1.8, slide: 3.2, end: 3.5 };
function startSlide(f) {
  if (ride || G.p.grabbed) return;
  ride = { f, t: 0, whoosh: false };
  Object.assign(G.p, { z: 0, vz: 0, stunT: 0 });
  Sound.play('jump');
  if (!G.ev.slideTip) { G.ev.slideTip = 1; toast('🛝 爬上溜滑梯……從另一頭滑下來！', 'good'); }
}
function updateSlide(dt) {
  const p = G.p, f = ride.f, T = SLIDE_T, cy = f.y + f.h / 2, t = (ride.t += dt);
  const ease = k => k * k;
  let x, h, pitch;
  // pitch 正的是抬頭：爬梯時抬頭看上面，站上平台和滑下來時低頭看下面
  if (t < T.climb) { const k = t / T.climb; x = f.x - 0.45 + k * 1.5; h = k * 1.45; pitch = 0.5 * (1 - k); }                        // 爬梯：一邊往上一邊往前
  else if (t < T.top) { const k = (t - T.climb) / (T.top - T.climb); x = f.x + 1.05 + k * 0.55; h = 1.45; pitch = -0.25 * k; }     // 站在平台上往下看
  else if (t < T.slide) {                                                                                                          // 滑下來：越滑越快
    const k = ease((t - T.top) / (T.slide - T.top)); x = f.x + 1.6 + k * 3.3; h = 1.45 - k * 1.25; pitch = -0.35;
    if (!ride.whoosh) { ride.whoosh = true; Sound.play('swish'); }
  } else { const k = (t - T.slide) / (T.end - T.slide); x = f.x + 4.9 + k * 0.5; h = 0.2 * (1 - k); pitch = -0.35 * (1 - k); }      // 落地
  p.x = x; p.y = cy; p.z = h; p.vz = 0; p.face = 0; p.pitch = pitch;
  if (t >= T.end) { ride = null; p.z = 0; Sound.play('land'); makeNoise(5); }
}

// ====================================================================
// 更新
// ====================================================================
function update(dt) {
  G.time += dt;
  buildLights();
  updatePlayer(dt);
  if (mode !== 'play') return;
  // 派對大廳：只有走路。沒有怪物、時間不走、不餓不扣血（站在哪個框由 lobby.js 自己的計時器看，暫停的時候也照算）
  if (isLobby()) { Object.assign(G.p, { hp: 100, san: 100, hunger: 100, bat: 100 }); G.target = null; return; }
  if (isW3()) { updateWarmth3(dt); if (mode !== 'play') return; }
  if (isW4()) { update4(dt); updateHazards4(dt); if (mode !== 'play') return; }
  updateSeen(dt);
  updateTime(dt);
  if (mode !== 'play') return;
  updateEvents(dt);
  updateFlowers(dt);
  updateWorld2(dt);
  if (isW3()) updateLava(dt);
  updateAngels(dt);
  updateFireLamps(dt);
  updateFireballs(dt);
  updateWeapons(dt);
  updatePickups(dt);
  updateBulbs(dt);
  flowTimer -= dt;
  if (flowTimer <= 0 || !flow) { flowTimer = 0.25; computeFlow(); }
  updateSpawns(dt);
  updateEnemies(dt);
  solidBodies();
  updateCandle(dt);
  if (isW2()) { updateFarm2(dt); updateGarden2(dt); if (mode !== 'play') return; }   // 第二世界種水果：長大、補種子（farm2.js）；乾旱、古雪、變異（garden2.js）
  updateFrost(dt);
  G.stats.secs = (G.stats.secs || 0) + dt;   // 這一局玩了幾秒（存檔清單上寫的）
  for (const c of G.candles) c.life -= dt;
  G.candles = G.candles.filter(c => c.life > 0);
  updateFx(dt);
  G.shake = Math.max(0, G.shake - dt);
  updateHoliday(dt);   // 節日限定：收集物、年獸、笑鵝、節日寵物（holiday.js）
  G.target = getTarget();
  updateHold(dt);
  Sound.setDrone(G.phase === 'night' ? 0.7 + musicIntensity() * 0.6 : 0);
}
function updateFx(dt) {
  // 高級燈泡的粒子效果
  for (const o of fixtures()) {
    if (o.bulb !== SLIME_TIER || Math.random() > dt * 3) continue;
    const pos = bulbPos(o), life = Math.max(0.2, pos.h / 1.6);
    G.fx.push({ type: 'spark', x: pos.x + rand(-0.08, 0.08), y: pos.y + rand(-0.08, 0.08), h: pos.h - 0.1, vx: 0, vy: 0, vh: -1.6, life, max: life, color: [110, 230, 80] });
  }
  for (const L of G.lights) {
    if (!L.obj || L.tier < 4) continue;
    const rate = L.tier === ANGEL_TIER ? 2 : L.tier === STAR_TIER ? 8 : L.tier === HEAL_TIER ? 5 : L.tier === BAYMAX_TIER ? 3 : (L.tier - 3) * 1.4;
    if (Math.random() < rate * dt) {
      const pos = bulbPos(L.obj);
      if (L.tier === STAR_TIER) G.fx.push({ type: 'spark', x: pos.x + rand(-0.7, 0.7), y: pos.y + rand(-0.7, 0.7), h: pos.h + rand(-0.4, 0.3), vx: 0, vy: 0, vh: rand(-0.05, 0.05), life: rand(0.5, 1.2), max: 1.2, color: pick([[255, 255, 255], [190, 210, 255], [255, 240, 170]]) });
      else if (L.tier === ANGEL_TIER) G.fx.push({ type: 'spark', x: pos.x + rand(-0.3, 0.3), y: pos.y + rand(-0.3, 0.3), h: pos.h, vx: rand(-0.1, 0.1), vy: rand(-0.1, 0.1), vh: -rand(0.1, 0.3), life: 1.5, max: 1.5, color: [255, 230, 160] });
      // 回血燈泡：往下飄的綠色光點
      else if (L.tier === HEAL_TIER) { const life = Math.max(0.4, pos.h / 0.9); G.fx.push({ type: 'spark', x: pos.x + rand(-0.6, 0.6), y: pos.y + rand(-0.6, 0.6), h: pos.h - 0.1, vx: 0, vy: 0, vh: -0.9, life, max: life, color: pick([[140, 255, 175], [220, 255, 230]]) }); }
      // 大白燈：暖暖的、慢慢往上飄的光點
      else if (L.tier === BAYMAX_TIER) G.fx.push({ type: 'spark', x: pos.x + rand(-0.9, 0.9), y: pos.y + rand(-0.9, 0.9), h: rand(0.2, 1.4), vx: 0, vy: 0, vh: rand(0.15, 0.35), life: rand(1.2, 2), max: 2, color: pick([[255, 236, 205], [255, 220, 170]]) });
      // 第二世界：花燈泡飄花瓣、樹燈泡飄紅葉、水燈泡滴水
      else if (isW2() && L.tier >= 6 && L.tier <= 8) { const life = Math.max(0.5, pos.h / (L.tier === 8 ? 1.4 : 0.55)); G.fx.push({ type: 'spark', x: pos.x + rand(-0.35, 0.35), y: pos.y + rand(-0.35, 0.35), h: pos.h - 0.05, vx: rand(-0.15, 0.15), vy: rand(-0.15, 0.15), vh: L.tier === 8 ? -1.4 : -0.55, life, max: life, color: L.tier === 6 ? pick([[120, 180, 255], [200, 225, 255]]) : L.tier === 7 ? pick([[255, 80, 60], [255, 140, 60]]) : [200, 120, 255] }); }
      else if (L.tier === FIRE_TIER) G.fx.push({ type: 'ember', x: pos.x + rand(-0.15, 0.15), y: pos.y + rand(-0.15, 0.15), h: pos.h, vx: rand(-0.15, 0.15), vy: rand(-0.15, 0.15), vh: rand(0.5, 1.1), life: rand(0.8, 1.5), max: 1.5, color: pick([[255, 200, 60], [255, 120, 30], [255, 80, 20]]) });
      else G.fx.push({ type: 'spark', x: pos.x + rand(-0.4, 0.4), y: pos.y + rand(-0.4, 0.4), h: pos.h + rand(-0.2, 0.2), vx: rand(-0.1, 0.1), vy: rand(-0.1, 0.1), vh: -rand(0.1, 0.4), life: rand(0.8, 1.6), max: 1.6, color: L.tier === 9 ? hsl(Math.random() * 360, 0.9, 0.65) : bulbRGB(L.tier) });
    }
  }
  for (const f of G.fx) {
    f.x += f.vx * dt; f.y += f.vy * dt; f.h += f.vh * dt; f.life -= dt;
    if (f.type === 'smoke') { f.vx *= 0.94; f.vy *= 0.94; f.vh *= 0.94; }
  }
  G.fx = G.fx.filter(f => f.life > 0);
  if (G.fx.length > 500) G.fx.splice(0, G.fx.length - 500);
}
// 燈泡在 3D 空間的位置（h = 離地高度）
function bulbPos(o) {
  const h = { socket: isW3() ? 2.7 : 2.3, chand: 2.2, floor: 1.5, desk: 0.48, tv: 0.62 }[o.type];   // 第三世界的天花板比較高，天花板的燈也掛高一點
  return { x: o.x + 0.5, y: o.y + 0.5, h: h + (o.h || 0) };
}

// ====================================================================
// 結束
// ====================================================================
const WORLD_PREFIX = () => (isW6() ? '第六關・' : isW5() ? '第五世界・' : isW4() ? '第四世界・' : isW3() ? '第三世界・' : isW2() ? '第二世界・' : '');
// 設計師第八次紙條：死掉時的畫面——灰色的背景，寫「生存 ? 天 ? 秒、第 ? 關」「死掉第 ? 次（一起玩的晚上：+5 秒）」，下面放打倒你的怪物的照片。
// 自己玩的結束畫面（#goInfo）和一起玩時倒下的畫面（#netDownInfo）共用
const CAUSE_PHOTO = { train: ['🚂', '列車停了'], cold: ['❄️', '寒寂之境'], acid: ['🌧️', '酸雨'], bolt: ['⚡', '閃電'], heat2: ['☀️', '乾旱中暑'], snow2: ['🖤', '古雪'], bee5: ['🐝', '被蜜蜂叮'] };
function deathInfo(box, cause, coop) {
  if (!box) return;
  const s = !coop && !isGuest() ? readSave() : null;
  G.deathN = Math.max(G.deathN || 0, (s && s.deaths) || 0) + 1;
  if (s && !noSave()) { s.deaths = G.deathN; try { localStorage.setItem(SAVE_KEY, JSON.stringify(s)); } catch (e) { /* 存不了就算了 */ } }   // 重來是讀早上的存檔：次數要先記進去
  const secs = Math.floor(G.phase === 'night' ? DAY_LEN + G.t : G.t);
  const k = G.killer && G.time - G.killer.at < 12 ? G.killer.kind : '', b = !CAUSE_PHOTO[cause] && k ? BESTIARY.find(o => o.kind === k) : null;
  if (!cause && k === 'bee5') cause = 'bee5';   // 被蜜蜂叮到倒下（bees5.js）
  const fell = !CAUSE_PHOTO[cause] && k === 'fall';   // 從很高的地方掉下來摔倒的
  const who = CAUSE_PHOTO[cause] ? CAUSE_PHOTO[cause][1] : fell ? `從 ${G.killer.m} 公尺高掉下來` : b ? b.name : '';
  box.innerHTML = `<div class="go-line">生存 <b>${G.day}</b> 天 <b>${secs}</b> 秒　第 <b>${curWorld}</b> 關</div>` +
    `<div class="go-line">死掉第 <b>${G.deathN}</b> 次${coop && G.phase === 'night' ? `　<b>+${NET_DIE_SECS} 秒</b>` : ''}</div>` +
    `<div class="go-photo"><canvas width="160" height="160"></canvas>${who ? `<span>${CAUSE_PHOTO[cause] || fell ? who : '被「' + who + '」打倒了'}</span>` : ''}</div>`;
  const c = box.querySelector('canvas').getContext('2d');
  c.fillStyle = '#17151c'; c.fillRect(0, 0, 160, 160);
  try {
    if (b && b.draw) b.draw(c, 160);
    else { c.font = '84px serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(CAUSE_PHOTO[cause] ? CAUSE_PHOTO[cause][0] : fell ? '💥' : '💀', 80, 86); }
  } catch (e) { /* 畫不出來就留黑的 */ }
}
function showGameover(dead, cause) {
  $('gameover').classList.toggle('dead', !!dead);
  if (dead) deathInfo($('goInfo'), cause, false); else $('goInfo').innerHTML = '';
  $('gameover').classList.remove('hidden');
}
// 設計師第九次紙條：「死掉會加 5 秒，不用整天重新」→ 自己玩也跟一起玩一樣：倒下 SOLO_DOWN_SECS 秒就在原地站起來，
// 晚上倒下的話今晚多 NET_DIE_SECS 秒（每倒下一次再加一次）。倒著的時候時間停著（畫面是一起玩的那個「你倒下了」）
const SOLO_DOWN_SECS = 5;
let soloDownT = 0, soloCause = '', soloDowned = false;
function gameOver(cause = '') {
  mountDown(true);   // 從寵物身上摔下來（mount.js）
  if (mode === 'play' && !(NET_OK && Net.shared && Net.downed)) addXp(XP_GAIN.down, '倒下了');   // 人的 LV：死掉（倒下）也有一點經驗
  if (NET_OK && Net.shared) { deathInfo($('netDownInfo'), cause, true); Net.down(cause); return; }   // 跟朋友一起玩（房主也一樣）：倒下不用重來，天亮時醒過來、朋友也可以扶（net.js）
  if (mode !== 'play') return;
  const p = G.p;
  deathInfo($('netDownInfo'), cause, true);
  if (G.phase === 'night') G.t = Math.max(0, G.t - NET_DIE_SECS);
  mode = 'down'; soloDowned = true; soloDownT = SOLO_DOWN_SECS; soloCause = cause;
  Sound.setDrone(0); Sound.play('hurt');
  releaseInputs();
  if (document.pointerLockElement) document.exitPointerLock();
  p.hp = 0; p.flash = false; p.grabbed = null; p.camDrop = 1.35; p.pitch = 0.55; p.pose = null;
  $('netDownWhy').textContent = { train: '火熄了，列車停在荒野裡，車外的東西擠了進來。', cold: '體溫歸零了。火爐和大白燈都能取暖。', acid: '酸雨的時候要躲到屋頂（躺平的板子）底下，或洗手間、員工專用區。', bolt: '雷暴雨的時候要躲到屋頂（躺平的板子）底下。', heat2: '乾旱天太陽底下會中暑：吃挫冰或水果，或躲到有遮蔭的地方。', snow2: '古雪比一般的雪更冰：躲進溫室，或把蠟燭拿在手上。' }[cause] || '';
  $('netDownQuit').textContent = '回主選單';
  $('netDown').classList.remove('hidden');
  $('bigText').classList.remove('show');
  soloDownTick(0);
}
function soloDownTick(dt) {
  soloDownT -= dt;
  $('netDownText').textContent = `${Math.max(1, Math.ceil(soloDownT))} 秒後站起來（不用重來）`;
  if (soloDownT > 0) return;
  const p = G.p;
  $('netDown').classList.add('hidden');
  Object.assign(p, { hp: 60, san: Math.max(p.san, 60), hunger: Math.max(p.hunger, 50), temp: Math.max(p.temp || 0, 80), heat2: 0, camDrop: 0, pitch: 0, pose: null, grabbed: null, stunT: 0, slowT: 0, vz: 0, inv: 4, hurt: 0 });
  if (soloCause === 'train' && G.train && G.train.state === 'stopped') { G.train.state = 'starting'; G.train.t = 0; }   // 列車停下來倒下的：列車先重新開動，趕快去添燃料
  for (const e of G.enemies) if (Math.hypot(e.x - p.x, e.y - p.y) < 2.5) e.stunT = Math.max(e.stunT || 0, 2.5);   // 身邊的怪物先愣一下，不然一站起來又倒下
  mode = 'play'; soloDowned = false; invDirty = true;
  lockPointer();
  showBig('你站起來了', G.phase === 'night' ? `今晚多 ${NET_DIE_SECS} 秒` : '小心一點');
}
function victory() {
  // 第一世界破關：播開門動畫，走進第二世界；第二世界破關：坐上末班列車；第三世界：列車到站
  dexClear(curWorld);   // 人的 LV：破一個小世界直接 +2 級，第一大世界全部破完再 +5 級（dex.js）
  if (isW4()) { victory4(); return; }   // 第四世界：天亮了，賣場的燈亮起來……
  if (isW3()) { victory3(); return; }
  if (isW2()) { startCutscene2(); return; }
  startCutscene();
}

// ====================================================================
// 破關動畫：天亮 → 走廊盡頭的前門打開 → 走進門裡 → 第二世界：家的花園
// ====================================================================
let CUT = null;
let nextCarry = null;   // 第三世界破關後要帶進第四世界的東西（結局畫面的「走進賣場」按鈕用）
const CUT_SWITCH = 8.2, CUT_END = 10;
function startCutscene() {
  unlockW2();
  // 帶進第二世界的東西：背包、裝好的燈泡和燈具、硬幣、手電筒等級
  const inv = { ...G.inv };
  const put = (id, n = 1) => { inv[id] = (inv[id] || 0) + n; };
  for (const o of [...G.sockets, ...G.lamps]) if (o.bulb) put('bulb' + o.bulb);
  for (const l of G.lamps) put(lampItemId(l.type));
  CUT = { t: 0, switched: false, doorK: 0, carry: { inv, coins: G.coins, flashLv: G.p.flashLv, diff: G.diff, stats: G.stats } };
  mode = 'cutscene';
  for (const e of G.enemies) puff(e.x, e.y);
  G.enemies = []; G.flowers = []; G.ghosts = []; G.fireballs = []; G.shots = []; G.bombs = [];
  G.phase = 'day'; G.t = 0; G.power = true; G.p.flash = false;
  G.ev.knock = 0; G.ev.tvOn = false; G.ev.closet = 0; G.ev.blood = false;
  Sound.setDrone(0);
  Sound.play('win');
  releaseInputs();
  if (document.pointerLockElement) document.exitPointerLock();
  $('hud').classList.add('hidden');
  $('cutscene').classList.remove('hidden');
  cutCaption(`🌅 你撐過了 ${LAST_NIGHT} 夜！`, '太陽升起，濃霧散去了……');
}
function cutCaption(title, sub) {
  const el = $('cutText');
  el.innerHTML = title ? `${title}<small>${sub || ''}</small>` : '';
  el.classList.toggle('show', !!title);
}
function updateCutscene(dt) {
  const c = CUT;
  if (c.kind === 2) { updateCutscene2(dt); return; }   // 第二到第三世界（js/world3.js）
  if (c.kind === 3) { updateCutscene3(dt); return; }   // 第三世界破關：終點站
  if (c.kind === 4) { updateCutscene4(dt); return; }   // 第三到第四世界：走進賣場（world4.js）
  if (c.kind === 5) { updateCutscene5(dt); return; }   // 第四世界破關
  c.t += dt;
  G.time += dt;
  if (!c.switched) G.t = Math.min(G.t + dt * 1.6, DAY_LEN - DUSK - 1); // 天慢慢亮起來
  const t = c.t, fade = $('cutFade');
  const ease = k => k * k * (3 - 2 * k);
  let black = 0, white = 0;
  if (t < 2.6) {
    // 1. 天亮了：鏡頭停在原地
    c.cam = { x: G.p.x, y: G.p.y, h: 0, face: G.p.face, pitch: G.p.pitch };
  } else if (t < CUT_SWITCH) {
    // 2. 淡出，鏡頭出現在走廊，看著盡頭的前門 3. 門打開、透出光 4. 走進門裡
    if (t < 3.3) black = (t - 2.6) / 0.7;
    else if (t < 4) black = 1 - (t - 3.3) / 0.7;
    if (t >= 3.3 && !c.inHall) { c.inHall = true; cutCaption(''); }
    if (t >= 4.4 && !c.doorSaid) { c.doorSaid = true; Sound.play('doorOpen'); cutCaption('門外……透出了奇怪的光', ''); }
    c.doorK = ease(clamp((t - 4.4) / 1.8, 0, 1));
    const walk = ease(clamp((t - 6.2) / 2, 0, 1));
    c.cam = { x: 3.8 - walk * 3.1, y: 12.5, h: 0, face: Math.PI, pitch: 0.02 + Math.sin(t * 1.3) * 0.01 };
    if (t > 6.6) white = clamp((t - 6.6) / 1.5, 0, 1);
    // 花瓣從門外飄進來
    if (c.doorK > 0.2 && Math.random() < dt * 40) {
      G.fx.push({ type: 'spark', x: 0.3, y: 12.15 + Math.random() * 0.7, h: rand(0.3, 2), vx: rand(1.2, 2.6), vy: rand(-0.4, 0.4), vh: rand(-0.3, 0.2), life: rand(1.2, 2.2), max: 2.2, color: pick([[255, 170, 210], [255, 230, 240], [190, 220, 255], [255, 240, 170]]) });
    }
    updateFx(dt);
  } else {
    // 5. 淡入第二世界的花園
    if (!c.switched) {
      c.switched = true;
      newGame(c.carry.diff, 2, c.carry);
      mode = 'cutscene';
      $('hud').classList.add('hidden');
      cutCaption('第二世界：家的花園', '樹籬圍起來、沒有天花板、地上開滿花的怪花園');
    }
    white = 1 - clamp((t - CUT_SWITCH) / 1.6, 0, 1);
    c.cam = { x: G.p.x, y: G.p.y, h: 0, face: G.p.face, pitch: G.p.pitch };
    if (t >= CUT_END) endCutscene();
  }
  fade.style.background = white > black ? '#fff6fb' : '#000';
  fade.style.opacity = Math.max(white, black).toFixed(3);
}
function skipCutscene() {
  if (mode !== 'cutscene' || !CUT) return;
  if (CUT.kind === 2) { skipCutscene2(); return; }
  if (CUT.kind === 3) { CUT.t = Math.max(CUT.t, 5.6); return; }
  if (CUT.kind === 4) { skipCutscene4(); return; }
  if (CUT.kind === 5) { CUT.t = Math.max(CUT.t, 5.6); return; }
  if (CUT.t >= CUT_SWITCH) return;
  CUT.t = CUT_SWITCH;
}
function endCutscene() {
  $('cutscene').classList.add('hidden');
  $('hud').classList.remove('hidden');
  cutCaption('');
  CUT = null;
  mode = 'play';
  invDirty = true;
  lockPointer();
  showBig('第 1 天', '白天趕快找燈泡');
  toast('🌸 第二世界解鎖了！之後在主選單「新遊戲」也可以直接選第二世界。', 'good');
  toast('⤒ 學會新技能「跳」！按空白鍵（平板按「跳」按鈕）就能跳起來。', 'good');
  askLen();
}

// ====================================================================
// 畫面輔助（3D 繪圖在 render3d.js）
// ====================================================================
const cv = $('game');
const isTouch = () => document.body.classList.contains('touch');
// 手機：短邊 520px 以下（手機橫放時高度不夠），介面用小一號的版面（style.css 的 body.phone）；轉向、改視窗大小時會重新判斷
const phoneMQ = window.matchMedia ? matchMedia('(max-width: 520px), (max-height: 520px)') : null;
const isPhone = () => document.body.classList.contains('phone');
function updatePhone() { document.body.classList.toggle('phone', !!phoneMQ && phoneMQ.matches); }
updatePhone();
if (phoneMQ) (phoneMQ.addEventListener ? phoneMQ.addEventListener('change', updatePhone) : phoneMQ.addListener(updatePhone));

function darkLevel() {
  if (G.phase === 'day') {
    if (G.t < DAWN) return lerp(NIGHT_DARK, 0.06, G.t / DAWN);
    if (G.t > DAY_LEN - DUSK) return lerp(0.06, NIGHT_DARK, (G.t - (DAY_LEN - DUSK)) / DUSK);
    return 0.06;
  }
  if (G.t > NIGHT_LEN - 4) return lerp(NIGHT_DARK, 0.6, (G.t - NIGHT_LEN + 4) / 4);
  return NIGHT_DARK;
}
// 越沒血越透明
const enemyAlpha = e => clamp(1 - e.spawn * 0.8, 0, 1) * (e.maxHp ? 0.55 + 0.45 * Math.max(0, e.hp) / e.maxHp : 1);
function resize() { if (window.Renderer) Renderer.resize(); }

// 主選單背景用的展示場景
function demoState() {
  const s = freshState();
  s.phase = 'night'; s.t = 30;
  const set = (id, b) => { const o = s.sockets.find(o => o.id === id); if (o) o.bulb = b; };
  set('s_living', 3); set('s_hall2', 1); set('s_kitchen', 5);
  s.lamps.push({ kind: 'lamp', type: 'floor', x: 24, y: 17, room: roomGrid[17][24], bulb: 9, dying: 0 });
  s.lamps.push({ kind: 'lamp', type: 'desk', x: 13, y: 17, room: roomGrid[17][13], bulb: 6, dying: 0 });
  s.enemies.push({ kind: 'shadow', x: 19.6, y: 12.4, fade: 0, spawn: 0, wob: 0 });
  return s;
}

// ---------- 小地圖 ----------
const mm = $('minimap'), mmc = mm.getContext('2d');
function drawMinimap() {
  const s = isPhone() ? 2.2 : 3.2, dpr = Math.min(window.devicePixelRatio || 1, 2); // 手機的小地圖小一點
  // 第三世界的列車很長（59 格）、第四世界的賣場很大：只畫玩家附近 44×34 格，跟著玩家捲動
  const vw = Math.min(MAP_W, 44), vh = Math.min(MAP_H, 34);
  const w = Math.round(vw * s * dpr), h = Math.round(vh * s * dpr);
  if (mm.width !== w || mm.height !== h) { mm.width = w; mm.height = h; mm.style.width = vw * s + 'px'; mm.style.height = vh * s + 'px'; }
  const ox = clamp(Math.round(G.p.x - vw / 2), 0, MAP_W - vw), oy = clamp(Math.round(G.p.y - vh / 2), 0, MAP_H - vh);
  const c = mmc;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, w, h);
  c.setTransform(s * dpr, 0, 0, s * dpr, -ox * s * dpr, -oy * s * dpr);
  for (const r of ROOMS) {
    const lit = G.lights.some(L => L.room === r && !L.candle);
    c.fillStyle = lit ? 'rgba(255,220,140,.3)' : r.roof ? 'rgba(90,110,140,.3)' : 'rgba(120,110,140,.28)';
    c.fillRect(r.x, r.y, r.w, r.h);
  }
  for (const d of DOORS) { if (d.front) continue; c.fillStyle = d.locked ? 'rgba(220,60,60,.6)' : d.closed ? 'rgba(200,170,110,.5)' : 'rgba(120,110,140,.28)'; c.fillRect(d.x, d.y, 1, 1); }
  if (isW3()) drawMinimap3(c);
  if (isW5()) { drawMinimap5(c); drawMinimap4(c); if (isW6()) drawMinimap6(c); }   // 第五世界：水、樹、橋、自己蓋的牆
  else if (isW4()) { for (const [x, y] of wallsForWorld(4)) { c.fillStyle = 'rgba(30,26,36,.85)'; c.fillRect(x, y, 1, 1); } drawMinimap4(c); }   // 賣場的柱子和樣品間的牆、自己蓋的牆
  for (const L of G.lights) {
    c.fillStyle = rgba(L.color || (L.candle ? [255, 170, 80] : bulbRGB(L.tier)), 1);
    c.beginPath(); c.arc(L.x, L.y, 0.55, 0, 7); c.fill();
  }
  const blink = Math.sin(G.time * 8) > 0;
  const mark = (x, y, col) => { if (!blink) return; c.fillStyle = col; c.beginPath(); c.arc(x, y, 0.95, 0, 7); c.fill(); };
  if (!G.power) { const b = FURN_BY_ID.breaker; mark(b.x + 0.5, b.y + 0.5, '#ffd400'); }
  const fd = FRONT_DOOR, cl = FURN_BY_ID.closet, ph = FURN_BY_ID.phone;
  if (G.ev.knock > 0) mark(fd.x + 0.5, fd.y + 0.5, '#ff4455');
  if (G.ev.closet > 0 && cl) mark(cl.x + cl.w / 2, cl.y + cl.h / 2, '#ff4455');
  if (G.ev.phone > 0 && ph) mark(ph.x + 0.5, ph.y + 0.5, '#7ee081');
  for (const o of [...G.sockets, ...G.lamps]) if (o.eaten > 0) mark(o.x + 0.5, o.y + 0.5, '#b06bff');
  if (G.ev.tvOn) mark(15, 15.5, '#6fa8ff');
  if (G.phase === 'day' && G.ev.delivery > 0) mark(fd.x + 0.5, fd.y + 0.5, '#7ee081');
  if (G.gift) { c.fillStyle = '#ffd166'; c.beginPath(); c.arc(GIFT_POS.x, GIFT_POS.y, 0.8, 0, 7); c.fill(); }
  if (merchantHere() && (!isW4() || G.merchantSeen)) { c.fillStyle = '#c38bff'; c.beginPath(); c.arc(MERCHANT_POS.x, MERCHANT_POS.y, 0.8, 0, 7); c.fill(); }
  for (const fl of G.flowers) {
    c.fillStyle = fl.ptype === 'sunflower' ? '#ffd23a' : fl.ptype === 'shroom' ? '#ff5a6e' : '#5fd37a';
    c.beginPath(); c.arc(fl.x, fl.y, fl.grow < 1 ? 0.4 : 0.6, 0, 7); c.fill();
  }
  c.fillStyle = '#f4efe6';
  for (const s of G.seedlings || []) { c.beginPath(); c.arc(s.x, s.y, 0.35, 0, 7); c.fill(); }
  c.fillStyle = '#ff2a3a';
  for (const e of G.enemies) if (e.kind === 'balloon') { c.beginPath(); c.arc(e.x, e.y, 0.75, 0, 7); c.fill(); }
  // 玩家與面向
  const p = G.p;
  c.save(); c.translate(p.x, p.y); c.rotate(p.face);
  c.fillStyle = '#fff';
  c.beginPath(); c.moveTo(1.3, 0); c.lineTo(-0.8, 0.8); c.lineTo(-0.4, 0); c.lineTo(-0.8, -0.8); c.closePath(); c.fill();
  c.restore();
}

// ---------- 畫面特效與互動提示 ----------
function updateOverlays() {
  const p = G.p;
  let v = p.san < 60 ? clamp((60 - p.san) / 60 * 0.95 + (p.san < 25 ? 0.1 * Math.sin(G.time * 6) : 0), 0, 1) : 0;
  v = Math.max(v, (G.stare || 0) * (0.55 + 0.1 * Math.sin(G.time * 9)));
  $('vignette').style.opacity = v.toFixed(3);
  $('hurtfx').style.opacity = (p.hurt * 0.35).toFixed(3);
  const special = G.ev.blood && G.phase === 'night';
  $('bloodfx').style.opacity = special && !isW2() ? '1' : '0';
  $('awakefx').style.opacity = special && isW2() ? (0.75 + 0.25 * Math.sin(G.time * 0.8)).toFixed(3) : '0';
  const dz = clamp(G.dizzy || 0, 0, 1), sp = clamp((G.spore || 0) * 0.9, 0, 0.9);
  $('dizzyfx').style.opacity = dz.toFixed(3); $('dizzyfx').classList.toggle('on', dz > 0.01);
  $('sporefx').style.opacity = sp.toFixed(3); $('sporefx').classList.toggle('on', sp > 0.01);
  $('healfx').style.opacity = G.power && p.hp < 100 && healAt(p.x, p.y) ? '1' : '0';
  if (isW3()) overlays3();
  if (isW4()) overlays4();
}
function updatePrompt() {
  const t = G.target, el = $('prompt');
  // 被草叢人抓住腳：提示連按跳掙脫
  if (G.p.grabbed) {
    const e = G.p.grabbed, key = 'grab|' + e.escape;
    if (el.dataset.k !== key) {
      el.innerHTML = `<div class="pm act grab">🌿 被抓住了！連按 ${isTouch() ? '「跳」' : '空白鍵'} 掙脫（${e.escape}/${GRAB_ESCAPE}）</div><div class="ps">用手電筒照牠的臉，牠也會放手</div>`;
      el.dataset.k = key;
    }
    return;
  }
  if (!t) { if (el.dataset.k) { el.innerHTML = ''; el.dataset.k = ''; } return; }
  const e = isTouch() ? 'E' : '[E]';
  const main = (t.action ? (t.hold ? `按住 ${e} ` : `${e} `) : '') + t.label;
  const key = main + '|' + (t.sub || '') + '|' + !!t.hold;
  if (el.dataset.k !== key) {
    el.innerHTML = `<div class="pm${t.action ? ' act' : ''}">${main}</div>` + (t.sub ? `<div class="ps">${t.sub}</div>` : '') +
      (t.hold ? '<div class="pbar"><i></i></div>' : '');
    el.dataset.k = key;
  }
  if (t.hold) el.querySelector('.pbar i').style.width = (G.holdId === t.id ? G.holdProg / t.hold * 100 : 0) + '%';
}

// ====================================================================
// 介面
// ====================================================================
// 第四世界的檯燈圖示：燈罩下面亮著那一級燈泡的顏色
// 第四世界的電視圖示：螢幕亮著那一級燈泡的顏色
function tierTvSVG(t) {
  const c = BULBS[t].color, col = c === 'rainbow' ? '#ffd0ff' : `rgb(${c.join(',')})`;
  return `<svg viewBox="0 0 36 36"><defs><radialGradient id="tg${t}"><stop offset="0" stop-color="${col}" stop-opacity=".85"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></radialGradient></defs>` +
    `<circle cx="18" cy="15" r="15" fill="url(#tg${t})"/><rect x="4" y="6" width="28" height="18" rx="1.5" fill="#1a1c20"/><rect x="6" y="8" width="24" height="14" fill="${col}"/>` +
    `<rect x="16" y="24" width="4" height="4" fill="#2a2c30"/><rect x="11" y="28" width="14" height="2.5" rx="1" fill="#2a2c30"/></svg>`;
}
function tierLampSVG(t) {
  const c = BULBS[t].color, col = c === 'rainbow' ? '#ffd0ff' : `rgb(${c.join(',')})`;
  return `<svg viewBox="0 0 36 36"><defs><radialGradient id="lg${t}"><stop offset="0" stop-color="${col}" stop-opacity=".9"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></radialGradient></defs>` +
    `<circle cx="18" cy="17" r="12" fill="url(#lg${t})"/><path d="M10 6 L26 6 L30 16 L6 16 Z" fill="#efe6d2" stroke="#8a7a5a" stroke-width="1"/>` +
    `<circle cx="18" cy="18" r="3.4" fill="${col}"/><rect x="17" y="18" width="2" height="11" fill="#b8a070"/><ellipse cx="18" cy="30.5" rx="7" ry="2.5" fill="#3a3c40"/></svg>`;
}
function bulbSVG(t) {
  if (isW4() && mode === 'play' && t !== BAYMAX_TIER) return isTvTier(t) ? tierTvSVG(t) : tierLampSVG(t);   // 第四世界：燈泡就是檯燈（第 6 級以上是電視）
  const c = BULBS[t].color;
  const col = c === 'rainbow' ? `url(#rb${t})` : `rgb(${c.join(',')})`;
  const defs = `<defs><radialGradient id="gl${t}"><stop offset="0" stop-color="${c === 'rainbow' ? '#fff' : `rgb(${c.join(',')})`}" stop-opacity=".8"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>` +
    (c === 'rainbow' ? `<linearGradient id="rb${t}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff4d4d"/><stop offset=".3" stop-color="#ffd84d"/><stop offset=".5" stop-color="#4dff88"/><stop offset=".7" stop-color="#4db8ff"/><stop offset="1" stop-color="#c04dff"/></linearGradient>` : '') + '</defs>';
  let body;
  if (t === STAR_TIER) body = `<circle cx="18" cy="14" r="9.5" fill="#1d2a6e"/><circle cx="18" cy="14" r="9.5" fill="none" stroke="#a9bbff" stroke-width="1"/>` +
    [[14, 10, 1.3], [21, 12, 1], [17, 17, 1.1], [23, 17, 0.8], [13, 16, 0.7]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff"/>`).join('') +
    `<path d="M26 4 a4 4 0 1 0 4 5 a3 3 0 1 1 -4 -5z" fill="#fff3c4"/>`;
  else if (t === ANGEL_TIER) body = `<ellipse cx="18" cy="5" rx="6" ry="1.8" fill="none" stroke="#ffd54a" stroke-width="1.5"/>` +
    `<path d="M11 15 Q3 9 4 20 Q9 18 12 19Z M25 15 Q33 9 32 20 Q27 18 24 19Z" fill="#fff" stroke="#e3d3b0" stroke-width=".7"/>` +
    `<circle cx="18" cy="15" r="7.5" fill="#ffeec8"/><circle cx="16" cy="12.5" r="2" fill="#fff"/>`;
  else if (t === SLIME_TIER) body = `<path d="M10 17 Q9 7 18 6 Q27 7 26 17 Q26 22 23 22 Q22 27 20 23 Q18 29 16 23 Q14 26 13 22 Q10 22 10 17Z" fill="#6fe05a" stroke="#2f8f2a" stroke-width="1"/>` +
    `<circle cx="15" cy="12" r="2" fill="rgba(255,255,255,.7)"/><circle cx="21" cy="16" r="1.3" fill="rgba(255,255,255,.5)"/>`;
  else if (t === HEAL_TIER) body = `<circle cx="18" cy="14" r="9" fill="#8cffaf" stroke="#2f9a55" stroke-width="1"/><path d="M18 9 V19 M13 14 H23" stroke="#fff" stroke-width="3.2" stroke-linecap="round"/>` +
    `<rect x="14" y="22" width="8" height="6" rx="1.5" fill="#9aa"/>`;
  else if (t === FIRE_TIER) body = `<path d="M18 4 C26 14 25 22 18 27 C11 22 10 14 18 4Z" fill="#ff6a10"/><path d="M18 12 C22 18 21 22 18 25 C15 22 14 18 18 12Z" fill="#ffe08a"/>`;
  // 大白燈：照設計師畫的大白（大大的扁圓頭、兩顆黑眼睛連一條線、圓身體、短短的手腳）
  else if (t === BAYMAX_TIER) body = `<path d="M11.5 19.5 L6.5 17 M24.5 19.5 L30 14.5" stroke="#f3efe6" stroke-width="4.2" stroke-linecap="round"/><path d="M11.5 19.5 L6.5 17 M24.5 19.5 L30 14.5" stroke="#c9bfae" stroke-width="4.2" stroke-linecap="round" opacity=".25"/>` +
    `<ellipse cx="13.6" cy="31" rx="3.6" ry="2.1" fill="#f1ece2" stroke="#c9bfae" stroke-width=".7"/><ellipse cx="22.4" cy="31" rx="3.6" ry="2.1" fill="#f1ece2" stroke="#c9bfae" stroke-width=".7"/>` +
    `<ellipse cx="18" cy="23" rx="8" ry="8.2" fill="#f1ece2" stroke="#c9bfae" stroke-width=".8"/><ellipse cx="18" cy="10.5" rx="10.5" ry="7.3" fill="#f6f2ea" stroke="#c9bfae" stroke-width=".8"/>` +
    `<path d="M13.6 10.8 H22.4" stroke="#1c1917" stroke-width=".9" stroke-linecap="round"/><circle cx="13.6" cy="10.8" r="1.7" fill="#1c1917"/><circle cx="22.4" cy="10.8" r="1.7" fill="#1c1917"/>`;
  // 第二世界：花燈泡（藍色繡球花）、樹燈泡（紅色楓樹）、水燈泡（紫色的水）
  else if (t === 6 && isW2()) body = [0, 60, 120, 180, 240, 300].map(a => `<ellipse cx="18" cy="8.6" rx="4.2" ry="6" fill="#6fb0ff" stroke="#dfeeff" stroke-width=".7" transform="rotate(${a} 18 15)"/>`).join('') +
    `<circle cx="18" cy="15" r="3.6" fill="#fff6c8"/>`;
  else if (t === 7 && isW2()) body = `<rect x="16.3" y="17" width="3.4" height="10" rx="1" fill="#7a4a2a"/><circle cx="18" cy="11.5" r="7.5" fill="#ff4a4a"/>` +
    `<circle cx="12.5" cy="15" r="4.6" fill="#ff7a3a"/><circle cx="23.5" cy="15" r="4.6" fill="#e8343c"/><circle cx="15.5" cy="8.8" r="2" fill="rgba(255,255,255,.45)"/>`;
  else if (t === 8 && isW2()) body = `<path d="M18 4 C24 13 26 17 26 20 A8 8 0 0 1 10 20 C10 17 12 13 18 4Z" fill="#b46bff" stroke="#ecdcff" stroke-width="1"/>` +
    `<path d="M13.6 19 a4.5 4.5 0 0 0 4.4 4.6" stroke="rgba(255,255,255,.75)" stroke-width="1.8" fill="none" stroke-linecap="round"/>`;
  else if (t >= 6) body = `<path d="M18 4 L27 15 L18 27 L9 15Z" fill="${col}" stroke="#fff" stroke-width="1"/><path d="M9 15 L27 15 M18 4 L14 15 L18 27 L22 15 Z" fill="none" stroke="rgba(255,255,255,.55)" stroke-width=".8"/>`;
  else {
    body = `<circle cx="18" cy="14" r="8.5" fill="${col}"/><circle cx="15" cy="11" r="2.5" fill="rgba(255,255,255,.7)"/>`;
    if (t === 1) body += `<path d="M16 9 L19 14 L17 18" stroke="#5a3a1a" stroke-width="1" fill="none"/>`;
    if (t === 4) body += `<path d="M12 12 L18 7 L24 12 M12 12 L18 22 L24 12" stroke="rgba(120,200,240,.9)" stroke-width="1" fill="none"/>`;
    if (t === 5) body += `<path d="M11 5 L13.5 9 L18 3.5 L22.5 9 L25 5 L24 10 L12 10Z" fill="#f2c14e" stroke="#9c6f0b" stroke-width=".7"/>`;
  }
  const base = t >= 6 ? '' : `<rect x="14" y="22" width="8" height="6" rx="1.5" fill="${t === 5 ? '#d4a93a' : '#9aa'}"/>`;
  return `<svg viewBox="0 0 36 36">${defs}<circle cx="18" cy="15" r="16" fill="url(#gl${t})"/>${body}${base}</svg>`;
}
function lampSVG(type) {
  if (type === 'tv') return tierTvSVG(1);
  if (type === 'desk') return `<svg viewBox="0 0 36 36"><ellipse cx="16" cy="30" rx="8" ry="3" fill="#8a8f96"/><path d="M16 29 L12 18 L20 11" stroke="#8a8f96" stroke-width="2.5" fill="none"/><path d="M14 13 L28 13 L24 4 L17 4Z" fill="#e8d7b0" stroke="#a88f5f"/></svg>`;
  if (type === 'floor') return `<svg viewBox="0 0 36 36"><ellipse cx="18" cy="32" rx="7" ry="2.5" fill="#8a8f96"/><path d="M18 32 L18 12" stroke="#8a8f96" stroke-width="2.5"/><path d="M9 13 L27 13 L23 3 L13 3Z" fill="#f0e6cf" stroke="#a88f5f"/></svg>`;
  return `<svg viewBox="0 0 36 36"><path d="M18 3 L18 12" stroke="#d4a93a" stroke-width="2"/><path d="M5 18 Q18 28 31 18" stroke="#d4a93a" stroke-width="2" fill="none"/><circle cx="18" cy="14" r="4" fill="#f2c14e"/>${[5, 11.5, 18, 24.5, 31].map((x, i) => `<path d="M${x} ${18 + (i % 2) * 3} l2 4 l-2 4 l-2 -4z" fill="#cdf3ff" stroke="#7ec8e8" stroke-width=".6"/>`).join('')}</svg>`;
}
function itemIcon(id) {
  const it = ITEMS[id];
  if (id === 'coin' && isW6()) return COIN6_SVG;   // 第六關的錢是雙頭羊硬幣
  if (it.kind === 'bulb') return bulbSVG(it.tier);
  if (it.kind === 'lamp') return lampSVG(it.lamp);
  return `<span>${it.icon}</span>`;
}
// 右手的手電筒那一格（設計師第九次紙條：右手的東西也要可以收入書包）：點一下收進書包（畫面上的手電筒不見、不能開），再點一下拿出來
function flashSlot() {
  const p = G.p;
  return `<div class="slot hand rh${p.flash ? ' lit' : ''}${p.flashAway ? ' away' : ''}" data-id="@flash" title="右手：手電筒（${p.flashAway ? '收在書包裡' : p.flash ? '開著' : '關著'}）"><span class="hl">${p.flashAway ? '書包' : '右手'}</span><div class="ic"><span>🔦</span></div></div>`;
}
function stowFlash() {
  const p = G.p;
  p.flashAway = !p.flashAway;
  if (p.flashAway) p.flash = false;
  Sound.play('click'); invDirty = true;
  if (!G.ev.flashAwayTip) { G.ev.flashAwayTip = 1; toast('🔦 手電筒收進書包了。再點一下那一格（或按手電筒）就拿出來。'); }
}
function renderHotbar() {
  invDirty = false;
  const list = invList();
  $('hotbar').innerHTML = list.map((id, i) => {
    const it = ITEMS[id], r = rarityOfItem(id);
    return `<div class="slot${id === G.selId ? ' sel' : ''}${r ? ' r-' + r : ''}" data-id="${id}" title="${itemName(id)}">` +
      (i < 10 ? `<span class="key">${(i + 1) % 10}</span>` : '') +
      itemIcon(id) +
      (it.tier ? `<span class="tier">${isSpecialBulb(it.tier) ? '★' : it.tier}</span>` : '') +
      `<span class="cnt">${G.inv[id] > 1 ? G.inv[id] : ''}</span>${id === 'candle' && G.p.candleLeft !== undefined ? `<span class="tm">${Math.ceil(G.p.candleLeft)}秒</span>` : ''}</div>`;
  }).join('') + flashSlot() + (isW4() && G.hand ? handSlot4() : '');   // 最後面：右手的手電筒那一格；第四世界手上拿的那一格（✋）
  const it = G.selId && ITEMS[G.selId];
  let hint = '';
  if (it) hint = { bulb: isW4() ? '[Q] 放一盞檯燈裝上去' : '[E] 裝到看著的燈座／燈具', lamp: '[Q] 放在前方', food: '[Q] 使用', battery: '[Q] 換電池', candle: '[Q] 點蠟燭', weapon: '[Q] 攻擊', charm: '帶在身上就有效', seed2: '看著溫室的土地按 E 種下', fruit2: '[Q] 吃', pet5: '[Q] 寵物選單：裝備、賣出、合成' }[it.kind] || '';
  if (G.selId === 'slingshot') hint = `[Q] 發射（彈珠 ${G.inv.marble || 0} 顆）`;
  if (G.selId === 'watergun') hint = `[Q] 噴聖水（聖水 ${G.inv.holywater || 0} 瓶）`;
  $('itemInfo').innerHTML = it ? `<b>${itemName(G.selId)}</b>${rarityTag(G.selId)}　${itemDesc(G.selId)}<span class="hint">${hint}</span>` : '';
  // 觸控的 Q 按鈕顯示現在拿著的東西
  const q = document.querySelector('#tbtns .tb[data-k="q"]');
  const [ic, lb] = !it ? ['Q', '使用'] : it.kind === 'weapon' ? [it.icon, '攻擊'] : it.kind === 'food' ? [it.icon, it.hp ? '治療' : '吃'] :
    it.kind === 'bulb' ? ['💡', isW4() ? '放檯燈' : '安裝'] : it.kind === 'lamp' ? ['Q', '放下'] : it.kind === 'battery' ? [it.icon, '換電池'] : it.kind === 'candle' ? [it.icon, '點蠟燭'] : ['Q', '使用'];
  const qh = `${ic}<small>${lb}</small>`;
  if (q && q.dataset.h !== qh) { q.innerHTML = qh; q.dataset.h = qh; }
}
function setBar(id, v) {
  const el = $(id);
  el.style.width = clamp(v, 0, 100) + '%';
  el.classList.toggle('low', v < 25);
}
function fmtClock() {
  const h = G.phase === 'day' ? 6 + 12 * G.t / DAY_LEN : (18 + 12 * G.t / NIGHT_LEN) % 24;
  const hh = Math.floor(h), mm = Math.floor((h - hh) * 60 / 10) * 10;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}
function updateHUD() {
  const p = G.p, night = G.phase === 'night';
  $('dayLabel').textContent = `${night ? '🌙' : '☀️'} 第 ${G.day} ${night ? '夜' : '天'}`;
  $('phaseFill').style.width = (G.t / (night ? NIGHT_LEN : DAY_LEN) * 100) + '%';
  $('phaseFill').classList.toggle('night', night);
  const left = Math.ceil((night ? NIGHT_LEN : DAY_LEN) - G.t);
  $('phaseText').textContent = `${fmtClock()}　${night ? '天亮' : '天黑'}還有 ${left} 秒`;
  const alerts = [];
  if (!G.power) alerts.push(isW3() ? `⚡ 發電機跳掉了！→ ${RN('engine')}` : `⚡ 停電中！→ ${RN('laundry')}電箱`);
  if (isW3()) alerts.push(...alerts3());
  if (isW2()) alerts.push(...alertsGarden2());
  if (p.frostT > 0) alerts.push(`❄️ 寒氣護身（${Math.ceil(p.frostT)} 秒）：碰到你的怪物會結冰`);
  if (isW4()) alerts.push(...alerts4());
  if (isW6() && G.w6) { if (G.w6.hug) alerts.push('🧸 黑化布偶抱住你了！打牠（Q）或拍照'); if (G.w6.infect > 0) alerts.push(`🙂 被傳染了（${Math.ceil(G.w6.infect)} 秒，吃藥就好）`); if (G.w6.bigT > 0) alerts.push('🌀 場景變大了'); if (G.p.over) alerts.push(`🌿 神仙藥草：多 ${Math.ceil(G.p.over.hp)} 血、${Math.ceil(G.p.over.san)} 理智`); }
  if (G.p.grabbed) alerts.push('🌿 草叢人抓住你的腳了！連按「跳」');
  if (G.ev.knock > 0) alerts.push('🚪 有人在敲門（別開）');
  if (G.ev.closet > 0) alerts.push(`🚪 衣櫃在晃動（${Math.ceil(G.ev.closet)} 秒）`);
  if (G.ev.phone > 0) alerts.push('☎️ 電話在響');
  if (G.enemies.some(e => e.kind === 'tall')) alerts.push(`👁️ 「它」在${HOUSE()}裡`);
  if (G.enemies.some(e => e.kind === 'blob' && e.eatT > 0)) alerts.push('⚫ 黑球在吃燈！快用手電筒照它');
  else if (G.enemies.some(e => e.kind === 'blob')) alerts.push(`⚫ 黑球在${HOUSE()}裡`);
  if (G.enemies.some(e => e.kind === 'woman')) alerts.push(`😢 血淚女在${HOUSE()}裡`);
  if (G.flowers.some(f => f.ptype === 'sunflower' && f.lock >= SUN_LOCK)) alerts.push('🌻 向日葵眼盯著你！（關掉手電筒）');
  if ((G.spore || 0) > 0.25) alerts.push('🍄 千眼菇的孢子讓你頭暈');
  if (G.enemies.some(e => e.kind === 'grass' && e.hidden && Math.hypot(e.x - p.x, e.y - p.y) < 10)) alerts.push('🌿 有一叢草朝你移動……');
  if (G.enemies.some(e => e.kind === 'snail')) alerts.push('🐌 大嘴觸角蟲在花園裡（怕鹽巴）');
  const girl = G.enemies.find(e => e.kind === 'girl');
  if (girl) alerts.push(girl.blind > 0 ? '👧 眼花女孩看不見了！' : girl.seen ? '👧 眼花女孩在看你！（用手電筒照她）' : '👧 眼花女孩在花園裡');
  if ((G.seedlings || []).length) alerts.push('👁️ 有眼睛種子正在長大（踩掉它）');
  if (G.ev.tvOn) alerts.push(G.enemies.some(e => e.kind === 'crawler') ? '📺 爬行女爬出來了！快去關電視' : '📺 電視自己打開了！快去關掉');
  if (G.enemies.some(e => e.kind === 'stick')) alerts.push('✏️ 火柴人會穿牆過來');
  if (G.flowers.some(f => f.sees)) alerts.push('👁️ 眼球花正在盯著你！');
  const momo = G.enemies.find(e => e.kind === 'momo');
  if (momo) alerts.push(momo.state === 'hunt' ? '🐦 鳥腳女聽到你了！' : '🐦 鳥腳女在找你（別出聲）');
  if (G.enemies.some(e => e.kind === 'balloon')) alerts.push('🎈 紅氣球飄過來了！用手電筒照破它');
  if (G.enemies.some(e => e.kind === 'clown')) alerts.push('🤡 小丑在追你！快跑到燈光下');
  $('noiseBar').classList.toggle('hidden', !momo);
  if (momo) $('noiseFill').style.width = clamp(playerNoise() / 12 * 100, 0, 100) + '%';
  if (G.phase === 'day' && G.ev.delivery > 0) alerts.push('📦 送貨員在前門，快去開門！');
  if (G.gift) alerts.push(isW4() ? `🎁 ${G.home ? '家裡' : '你旁邊'}有早晨禮物` : '🎁 臥室床邊有早晨禮物');
  if (G.treasure) alerts.push(`⭐ 寶藏星星在「${G.treasure.room}」`);
  const html = alerts.join('<br>');
  if ($('alert').innerHTML !== html) { $('alert').innerHTML = html; if ($('toasts').children.length) placeToasts(); }
  $('coinText').textContent = G.coins || 0;
  { const ic = $('coinIco'), k = isW6() ? '6' : ''; if (ic.dataset.k !== k) { ic.dataset.k = k; ic.innerHTML = coinIcon(); } }   // 第六關的錢是雙頭羊硬幣
  syncCamHud6();   // 第六關：相機按鈕、膠卷、相簿那一行（別的世界會把它們收起來，world6.js）
  setBar('hpFill', p.hp); setBar('sanFill', p.san); setBar('hungerFill', p.hunger);
  setBar('batFill', p.bat); setBar('stamFill', p.stam);
  const ft = flTier(), fe = $('flashTier');
  if (fe.textContent !== ft.short) { fe.textContent = ft.short; fe.style.color = ft.color; fe.style.borderColor = ft.color; fe.title = ft.name; }
  hud3(); hud4(); hudGarden2();
  if (invDirty) renderHotbar();
  drawMinimap();
  updateOverlays();
  updatePrompt();
}
let lastToast = '', lastToastT = 0;
function toast(msg, cls = '') {
  if (cls === 'item' && !OPTS.pickTips) return;   // 拿到東西的提示關掉了
  const now = performance.now();
  if (msg === lastToast && now - lastToastT < 1500) return;
  lastToast = msg; lastToastT = now;
  const box = $('toasts'), el = document.createElement('div');
  placeToasts();
  el.className = 'toast ' + cls; el.textContent = msg;
  box.appendChild(el);
  while (box.children.length > (isPhone() ? 3 : 4)) box.firstChild.remove(); // 手機最多留 3 則，不然會疊到下面
  if ($('bigText').classList.contains('show')) placeBelowToasts($('bigText'));
  if ($('cards').children.length) placeBelowToasts($('cards'));
  setTimeout(() => { el.style.opacity = 0; setTimeout(() => el.remove(), 500); }, 4200);
}
// 提示從左上角面板（時鐘、狀態列、小地圖）下面開始排，才不會蓋到面板；出現「👂」那一列或狀態列的提示變多時面板會變高，
// 所以新提示出現、狀態列的提示改變時都要重算。手機橫放時提示固定在最上面中間（style.css），不用算
function placeToasts() {
  const box = $('toasts');
  if (isPhone() && innerWidth > innerHeight) { box.style.top = ''; return; }
  const panels = Math.max(...['clock', 'bars', 'minimap'].map(id => $(id).getBoundingClientRect().bottom));
  if (panels > 0) box.style.top = panels + 8 + 'px';
}
// 畫面中間跳出來的東西（大字、燈泡卡）要在提示下面：平常在 style.css 的位置，
// 提示多、換行或螢幕比較矮的時候就往下移，才不會被提示蓋住；燈泡卡還要避開大字（兩個都被往下推時會疊在一起）
function placeBelowToasts(el) {
  el.style.top = '';
  if (!$('hud').clientHeight) return; // 介面還沒顯示：就用 style.css 的位置
  const min = $('toasts').getBoundingClientRect().bottom + 14;
  if (el.getBoundingClientRect().top < min) el.style.top = min + 'px';
  const big = $('bigText');
  if (el === big) { placeBig(big); return; }
  if (!big.classList.contains('show') || !el.firstElementChild) return;
  const b = big.getBoundingClientRect(), top = el.getBoundingClientRect().top, h = el.firstElementChild.offsetHeight;
  if (top < b.bottom && top + h > b.top) el.style.top = b.bottom + 8 + 'px';
}
// 大字：排在提示下面；螢幕矮、提示又多的時候會被推到下面的物品說明上 → 先縮小一號，還是放不下就把最舊的提示拿掉
function placeBig(big) {
  const box = $('toasts'), limit = () => $('bottom').getBoundingClientRect().top - 6;
  const fit = () => {
    big.style.top = '';
    const min = box.getBoundingClientRect().bottom + 14;
    if (big.getBoundingClientRect().top < min) big.style.top = min + 'px';
    return big.getBoundingClientRect().bottom <= limit();
  };
  big.classList.remove('compact');
  if (fit()) return;
  big.classList.add('compact');
  if (fit()) return;
  while (box.children.length > 1) { box.firstChild.remove(); if (fit()) return; }
  big.style.top = Math.max(0, limit() - big.offsetHeight) + 'px';   // 真的沒辦法：寧可壓到提示
}
let bigTimer = 0;
function showBig(title, sub) {
  const el = $('bigText');
  el.innerHTML = `${title}<small>${sub || ''}</small>`;
  placeBelowToasts(el);
  el.classList.add('show');
  if ($('cards').children.length) placeBelowToasts($('cards')); // 正在飛的燈泡卡讓開
  clearTimeout(bigTimer);
  bigTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

// ====================================================================
// 輸入
// ====================================================================
const keys = {};
const LOOK_MOUSE = 0.0024, LOOK_TOUCH_X = 0.0085, LOOK_TOUCH_Y = 0.0058;
function look(dx, dy) {
  const p = G.p;
  p.face += dx;
  p.pitch = clamp(p.pitch - dy, -1.2, 1.2);
}
// 設計師第八次紙條：「拿東西要可以收回！再點一下手上拿東西本來的格子就可以收回」：選一格＝左手拿著它（3D 畫面看得到），
// 再點（或再按一次那個數字鍵）同一格＝收回書包，左手空著（G.handEmpty，撿到新東西也不會自動拿出來）
function pickSlot(id) {
  if (!id || !G.inv[id]) return;
  if (G.selId === id) {
    G.selId = null; G.handEmpty = true; Sound.play('click');
    if (!G.ev.putAwayTip) { G.ev.putAwayTip = 1; toast('🎒 收回書包了。再點一次那一格就拿出來。'); }
  } else { G.selId = id; G.handEmpty = false; }
  invDirty = true;
}
function selectIndex(i) {
  const list = invList();
  if (list[i]) pickSlot(list[i]);
}
function cycleSel(dir) {
  const list = invList();
  if (!list.length) return;
  const i = Math.max(0, list.indexOf(G.selId));
  G.selId = list[(i + dir + list.length) % list.length]; G.handEmpty = false;
  invDirty = true;
}
function lockPointer() {
  if (isTouch() || !cv.requestPointerLock || document.pointerLockElement === cv) return;
  try { const r = cv.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (e) { /* 不支援就算了 */ }
}
function releaseInputs() {
  for (const k in keys) keys[k] = false;
  joy.id = null; joy.x = joy.y = 0; setStick(null);
  lookId = null;
  if (G) G.holdLock = false;
}
// 暫停：自己按的（平板的暫停鈕、電腦的 Esc、切到別的 App）。跟朋友一起玩時會告訴大家，大家一起暫停（net.js）
function pauseGame() {
  if (!enterPause()) return;
  if (NET_OK) Net.pause(true);
}
// 進到暫停畫面（朋友暫停時 net.js 也呼叫這個，不會再傳出去）
function enterPause() {
  if (mode !== 'play') return false;
  mode = 'pause';
  $('pauseDiff').textContent = `${WORLD_NAMES[G.world || 1]}・難度：${diffName(G.diff)}` + (isLobby() ? '' : `・${lenText(DAY_LEN, NIGHT_LEN)}`);
  Sound.setDrone(0);
  releaseInputs();
  if (document.pointerLockElement) document.exitPointerLock();
  $('pause').classList.remove('hidden');
  $('jumpscare').classList.remove('show');
  if (NET_OK) Net.onPause();   // 暫停選單上的房間資訊、是誰暫停的
  return true;
}
// 繼續：自己按的（「繼續」、Esc）。跟朋友一起玩時大家一起繼續
function resumeGame() {
  if (!leavePause()) return;
  if (NET_OK) Net.pause(false);
}
// 離開暫停畫面（朋友按了繼續時 net.js 也呼叫這個）：從暫停選單打開的說明、圖鑑、朋友的畫面也一起關掉
function leavePause() {
  if (mode !== 'pause') return false;
  for (const id of ['pause', 'help', 'book', 'bulbBook', 'friends']) $(id).classList.add('hidden');
  mode = 'play';
  lockPointer();
  return true;
}
addEventListener('keydown', e => {
  if (e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT') return; // 在輸入框打字時不當成遊戲操作
  Sound.init();
  const k = e.key.toLowerCase();
  if (k === 'tab' || k === ' ' || k.startsWith('arrow')) e.preventDefault();
  if (mode === 'pause' && k === 'escape') { resumeGame(); return; }
  if (mode === 'modal' && k === 'escape') { closeModal(); return; }
  if (mode === 'cutscene') { if (!e.repeat) skipCutscene(); return; }
  if (mode !== 'play') return;
  if (k === 'escape') { pauseGame(); return; }
  keys[k] = true;
  if (e.code === 'KeyW') keys.w = true; else if (e.code === 'KeyA') keys.a = true;
  else if (e.code === 'KeyS') keys.s = true; else if (e.code === 'KeyD') keys.d = true;
  else if (e.code === 'KeyE') keys.e = true;
  if (e.repeat) return;
  const code = e.code;
  if (code === 'KeyF') toggleFlash();
  else if (code === 'KeyE') interactPress();
  else if (code === 'KeyQ') useSelected();
  else if (code === 'KeyR' && !(isW4() && handBig())) pickUp();
  else if (code === 'Space') tryJump();
  else if (code === 'KeyM') { toast(Sound.toggleMute() ? '🔇 已靜音' : '🔊 已開啟聲音'); refreshMuteBtn(); }
  // 第四世界：拿著東西時 X／Y／Z 選軸、R 或 G 轉、T／B 遠近；C 蹲下（切換）、I 書包、P 記錄位置
  else if (isW4() && (code === 'KeyX' || code === 'KeyY' || code === 'KeyZ')) setAxis(code.slice(3).toLowerCase());
  else if (isW4() && (code === 'KeyG' || (code === 'KeyR' && handBig()))) rotateHand();
  else if (isW6() && code === 'KeyV' && !handBig()) shoot6();   // 第六關：相機
  else if (isW4() && code === 'KeyV') cycleStep();
  else if (code === 'KeyH' && whistleOK4()) whistle4();
  else if (isW4() && code === 'KeyT') nudgeDist(1);
  else if (isW4() && code === 'KeyB') nudgeDist(-1);
  else if (isW4() && code === 'KeyN') toggleThick4();
  else if (isW4() && code === 'KeyL') setRoofLevel4(((bld().lvl || 0) + 1) % (ROOF_LEVELS + 1));   // 天花板放在第幾層：自動 → 1 → …… → 5
  else if (isW6() && code === 'KeyO') openAlbum6();   // 相簿
  else if (isW4() && code === 'KeyC') { if (!mountOn()) toggleCrouch4(); }
  else if (isW4() && code === 'KeyI') openBag4();
  else if (isW4() && code === 'KeyK') stowHand4();   // 手上的板子收進書包
  else if (isW4() && code === 'KeyP') setHome4(false);
  else if (/^Digit\d$/.test(code)) selectIndex((+code.slice(5) + 9) % 10);
});
addEventListener('keyup', e => {
  const k = e.key.toLowerCase();
  keys[k] = false;
  const map = { KeyW: 'w', KeyA: 'a', KeyS: 's', KeyD: 'd', KeyE: 'e' };
  if (map[e.code]) keys[map[e.code]] = false;
  if (e.code === 'KeyE' && G) { if (mode === 'play') interactRelease(); G.holdLock = false; }
});
addEventListener('blur', pauseGame);
function toggleFlash() {
  if (G.p.flashAway) { G.p.flashAway = false; invDirty = true; }   // 收在書包裡：先拿出來
  if (G.p.bat <= 0) toast('🔦 手電筒沒電了，需要電池。');
  else { G.p.flash = !G.p.flash; Sound.play('click'); makeNoise(3); invDirty = true; }
}
function releaseE() { if (keys.e && mode === 'play') interactRelease(); keys.e = false; if (G) G.holdLock = false; }

// ---------- 滑鼠（電腦）：點畫面鎖定滑鼠，移動滑鼠轉頭 ----------
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement !== cv && mode === 'play' && !isTouch()) pauseGame();
});
cv.addEventListener('mousemove', e => {
  if (document.pointerLockElement === cv && mode === 'play') look(e.movementX * LOOK_MOUSE, e.movementY * LOOK_MOUSE);
});
cv.addEventListener('pointerdown', e => {
  Sound.init();
  if (e.pointerType !== 'mouse' || mode !== 'play') return;
  if (document.pointerLockElement !== cv) { lockPointer(); return; }
  if (e.button === 0) { keys.e = true; interactPress(); }
  if (e.button === 2) useSelected();
});
addEventListener('pointerup', e => { if (e.pointerType === 'mouse' && e.button === 0) releaseE(); });
cv.addEventListener('contextmenu', e => e.preventDefault());

// ---------- 觸控：左半邊搖桿移動、右半邊滑動轉頭 ----------
const joy = { x: 0, y: 0, id: null, ox: 0, oy: 0 };
let lookId = null, lookX = 0, lookY = 0;
const joyR = () => isPhone() ? 60 : 85; // 搖桿半徑（手機的搖桿比較小）
function enableTouch() {
  if (isTouch()) return;
  document.body.classList.add('touch');
  resize();
}
if (window.matchMedia && matchMedia('(pointer: coarse)').matches) document.body.classList.add('touch');
function setStick(x, y) {
  const st = $('stick');
  if (x === null) { st.classList.remove('active'); st.style.left = st.style.top = st.style.bottom = ''; $('knob').style.transform = ''; return; }
  st.classList.add('active');
  const r = joyR();
  st.style.left = (x - r) + 'px'; st.style.top = (y - r) + 'px'; st.style.bottom = 'auto';
}
cv.addEventListener('pointerdown', e => {
  if (e.pointerType === 'mouse') return;
  enableTouch();
  if (mode !== 'play') return;
  e.preventDefault();
  if (e.clientX < innerWidth * 0.45 && joy.id === null) {
    joy.id = e.pointerId; joy.ox = e.clientX; joy.oy = e.clientY;
    setStick(e.clientX, e.clientY);
  } else if (lookId === null) {
    lookId = e.pointerId; lookX = e.clientX; lookY = e.clientY;
  }
});
cv.addEventListener('pointermove', e => {
  if (e.pointerId === joy.id) {
    let dx = e.clientX - joy.ox, dy = e.clientY - joy.oy;
    const l = Math.hypot(dx, dy), r = joyR();
    if (l > r) { dx *= r / l; dy *= r / l; }
    joy.x = dx / r; joy.y = dy / r;
    $('knob').style.transform = `translate(${dx}px, ${dy}px)`;
  } else if (e.pointerId === lookId && mode === 'play') {
    look((e.clientX - lookX) * LOOK_TOUCH_X, (e.clientY - lookY) * LOOK_TOUCH_Y);
    lookX = e.clientX; lookY = e.clientY;
  }
});
function endTouch(e) {
  if (e.pointerId === joy.id) { joy.id = null; joy.x = joy.y = 0; setStick(null); }
  if (e.pointerId === lookId) lookId = null;
}
addEventListener('pointerup', endTouch);
addEventListener('pointercancel', endTouch);

// ---------- 觸控按鈕 ----------
for (const b of document.querySelectorAll('#tbtns .tb')) {
  const k = b.dataset.k;
  b.addEventListener('pointerdown', e => {
    e.preventDefault(); e.stopPropagation();
    Sound.init();
    if (mode !== 'play') return;
    try { b.setPointerCapture(e.pointerId); } catch (err) { /* 部分瀏覽器不支援 */ }
    b.classList.add('down');
    if (k === 'e') { keys.e = true; interactPress(); }
    else if (k === 'q') useSelected();
    else if (k === 'f') toggleFlash();
    else if (k === 'j') { keys[' '] = true; tryJump(); }
  });
  const up = () => { b.classList.remove('down'); if (k === 'e') releaseE(); else if (k === 'j') keys[' '] = false; };
  b.addEventListener('pointerup', up);
  b.addEventListener('pointercancel', up);
}
$('tpause').addEventListener('pointerdown', e => { e.preventDefault(); pauseGame(); });

// 長按按鈕時，阻止瀏覽器跳出選取文字、放大鏡、右鍵選單等功能
for (const el of [cv, $('touch')]) {
  el.addEventListener('touchstart', e => e.preventDefault(), { passive: false });
  el.addEventListener('touchmove', e => e.preventDefault(), { passive: false });
}
addEventListener('contextmenu', e => { if (isTouch() || e.target === cv) e.preventDefault(); });
addEventListener('selectstart', e => { if (mode === 'play') e.preventDefault(); });
addEventListener('wheel', e => { if (mode !== 'play') return; if (isW4() && handBig()) nudgeDist(e.deltaY > 0 ? -1 : 1); else cycleSel(e.deltaY > 0 ? 1 : -1); }, { passive: true });   // 拿著東西時滾輪調遠近
$('cam6').addEventListener('click', () => { if (G && mode === 'play' && isW6()) openAlbum6(); });   // 第六關：點相機那一行打開相簿
$('hotbar').addEventListener('click', e => {
  const s = e.target.closest('.slot');
  if (!s || !G || mode !== 'play') return;
  if (s.dataset.id === '@flash') stowFlash();
  else if (s.dataset.id === '@hand') stowHand4();
  else if (s.dataset.id) pickSlot(s.dataset.id);
});
addEventListener('resize', resize);

// ---------- 選單按鈕 ----------
// 顯示發布時間，方便確認平板上跑的是哪一版
function showBuild() {
  const t = (TEST_MODE ? '🧪 測試版・' : '') + '版本：' + (typeof BUILD_TIME === 'string' ? BUILD_TIME : '未知');
  $('buildInfo').textContent = t;
  $('buildInfoPause').textContent = t;
}
const diffName = d => (DIFFS[d] || DIFFS.normal).name;
function refreshTitle() {
  showBuild();
  const s = readSave();
  $('btnContinue').disabled = !s && !readSaves().length;
  tixTitle();   // 解鎖票還有多久（dex.js）
  $('saveInfo').textContent = TEST_MODE ? (s ? `測試用的存檔：第 ${worldOf(s.world)} 關第 ${Math.min(s.day, LAST_NIGHT)} 天（按「繼續遊戲」，不會存起來）` : '測試版不會存檔，也不會影響正式版的進度') : s ? `存檔：${['', '', '第二世界・', '第三世界・', '第四世界・', '第五世界・'][worldOf(s.world)]}第 ${Math.min(s.day, LAST_NIGHT)} 天早上（${diffName(s.diff)}）` : '還沒有存檔';
  $('w2Badge').classList.toggle('hidden', TEST_MODE || !w2Unlocked() || w3Unlocked());
  $('w3Badge').classList.toggle('hidden', TEST_MODE || !w3Unlocked() || w4Unlocked());
  $('w4Badge').classList.toggle('hidden', TEST_MODE || !w4Unlocked() || w5Unlocked());
  $('w5Badge').classList.toggle('hidden', TEST_MODE || !w5Unlocked());
  $('testBadge').classList.toggle('hidden', !TEST_MODE);
  // 第二大世界「生存12夜2」：第一到第五世界都解鎖了才有「完」
  const big2 = OPTS.big === 2 && allUnlocked();
  $('title').classList.toggle('big2', big2);
  $('btnBig2').classList.toggle('hidden', !allUnlocked());
  if (big2) $('saveInfo').textContent = TEST_MODE ? '測試版不會存檔' : `存檔裡有 ${readSaves().length} 筆紀錄`;
}
// ====================================================================
// 第二大世界「生存12夜2」（設計師第八次紙條 IMG_7616）：第一到第五世界都解鎖後，主選單右下角出現「完」，點了播一段動畫進去；
// 選單是：存檔（之前玩的紀錄）、開始（新遊戲：新的世界還沒做，先寫準備中）、圖鑑（怪物、燈泡、手電筒、牆壁四種）、排行榜、朋友、玩法說明、存檔轉移；
// 右下角的「回」回第一大世界。兩個選單是同一個 #title（.big2 換按鈕），記在 OPTS.big
// ====================================================================
const allUnlocked = () => w2Unlocked() && w3Unlocked() && w4Unlocked() && w5Unlocked();
const WORLD_ICON = ['', '🏠', '🌸', '🚂', '🏬', '🌫️'];
let big2Timer = 0;
function setBig(n) { OPTS.big = n; saveOpts(); refreshTitle(); }
function endBig2Anim() { clearTimeout(big2Timer); $('big2Anim').classList.add('hidden'); }
function enterBig2() {
  if (!allUnlocked()) return;
  Sound.init();
  const a = $('big2Anim');
  a.classList.remove('hidden');
  Sound.play('dusk'); setTimeout(() => { if (!a.classList.contains('hidden')) Sound.play('stompBig', 0.7); }, 1250);
  setBig(2);
  clearTimeout(big2Timer); big2Timer = setTimeout(endBig2Anim, 3400);
}
const curRun = () => { const s = readSave(); return s ? s.run || 'legacy' : ''; };   // 「繼續遊戲」那一局在清單裡的編號
let savesLen = '';   // 存檔清單裡正在改時間的那一筆
function renderSaves() {
  const list = readSaves(), cur = curRun();
  $('savesNote').textContent = TEST_MODE ? '測試版不會存檔，所以這裡是空的。' : list.length ? `之前玩的紀錄（每天早上自動存檔，最多留 ${SAVES_MAX} 筆）。按「繼續」接著玩。` : '還沒有紀錄。開始新遊戲，每天早上會自動存一筆。';
  $('savesList').innerHTML = list.map(r => {
    const d = new Date(r.at), when = `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    return `<div class="save-row${r.id === cur ? ' cur' : ''}" data-id="${r.id}">` +
      (r.shot ? `<img class="save-shot" src="${r.shot}" alt="">` : `<div class="save-shot">${WORLD_ICON[r.world] || '🏠'}</div>`) +
      `<div class="save-tx"><b>第 ${r.world} 關</b>　${WORLD_NAMES[r.world] || ''}<br>第 ${Math.min(r.day, LAST_NIGHT)} 天　${r.secs} 秒<small>${diffName(r.diff)}・${when}</small><small>⏱️ ${lenText(...lenFix(r.world, r.save.len))}</small></div>` +
      `<button data-act="time" class="ghost" aria-label="設定白天和晚上多長">⏱️</button><button data-act="go">繼續</button><button class="del" data-act="del">🗑</button>` +
      (savesLen === r.id ? lenHTML(r.world, lenFix(r.world, r.save.len)) : '') + '</div>';
  }).join('');
}
$('btnBig2').onclick = enterBig2;
$('btnBig1').onclick = () => { Sound.init(); Sound.play('click'); setBig(1); };
$('big2Anim').addEventListener('pointerdown', endBig2Anim);
const openSaves = () => { savesLen = ''; $('title').classList.add('hidden'); $('saves').classList.remove('hidden'); renderSaves(); };
$('btnSaves').onclick = openSaves;
$('btnSavesBack').onclick = () => { $('saves').classList.add('hidden'); $('title').classList.remove('hidden'); refreshTitle(); };
$('savesList').addEventListener('click', e => {
  const b = e.target.closest('button'), row = e.target.closest('.save-row');
  if (!b || !row) return;
  const list = readSaves(), rec = list.find(r => r.id === row.dataset.id);
  if (!rec) return;
  if (b.dataset.act === 'time') { savesLen = savesLen === rec.id ? '' : rec.id; renderSaves(); return; }
  if (b.dataset.act.startsWith('len:')) {   // 接著玩之前改這一局的時間（存檔都是早上存的，下次進去就照新的）
    rec.save.len = lenAct(rec.world, lenFix(rec.world, rec.save.len), b.dataset.act);
    writeSaves(list);
    const s = readSave();
    if (s && curRun() === rec.id) { s.len = rec.save.len; try { localStorage.setItem(SAVE_KEY, JSON.stringify(s)); } catch (err) { /* 存不了就算了 */ } }
    renderSaves();
    return;
  }
  if (b.dataset.act === 'del') {
    if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = '再按一次刪除'; return; }   // 按兩次才刪
    writeSaves(list.filter(r => r !== rec));
    if (curRun() === rec.id) { try { localStorage.removeItem(SAVE_KEY); } catch (err) { /* 刪不掉就算了 */ } }   // 刪的是「繼續遊戲」那一局：一起拿掉
    renderSaves();
    return;
  }
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(rec.save)); } catch (err) { return; }
  $('saves').classList.add('hidden');
  continueRun();
});
// 圖鑑：兩個大世界的主選單都是同一個「圖鑑」（四種：怪物、燈泡、手電筒、牆壁；設計師第十一次紙條 33）
// 生存12夜2 的「開始」：新遊戲，第六關「褪色遊園」（設計師第九次紙條）
$('btnStart2').onclick = () => { Sound.init(); pickWorld = 6; $('title').classList.add('hidden'); openDiffPick(); };
$('btnSoonBack').onclick = () => { $('soon2').classList.add('hidden'); $('title').classList.remove('hidden'); };
$('btnDex').onclick = () => { $('title').classList.add('hidden'); $('dex2').classList.remove('hidden'); };
$('btnDexBack').onclick = () => { $('dex2').classList.add('hidden'); $('title').classList.remove('hidden'); };
for (const b of document.querySelectorAll('#dex2 [data-dex]')) b.onclick = () => {
  if (b.dataset.dex === 'book') openBook('dex2'); else if (b.dataset.dex === 'pet') openPetDex('dex2'); else { openBulbBook('dex2'); showBulbPage(b.dataset.dex); }
};
// 舊玩家：原本那一份存檔也放進存檔清單（沒有照片）
// （不改原本那一份存檔：沒有編號的舊存檔在清單裡叫 'legacy'，接著玩、再存檔的時候才會寫進編號）
(() => { const s0 = readSave(); if (!s0) return; const id = s0.run || 'legacy'; if (!readSaves().some(r => r.id === id)) recordSave({ ...s0, run: id }, ''); })();
function toTitle() {
  // 試玩的一局結束：重新載入（拿掉網址的 ?try=），記憶體裡這一局拿到的經驗、圖鑑才不會之後被寫進正式的進度
  if (noSaveRun === 'try') { noSaveRun = ''; try { location.replace(location.pathname); return; } catch (e) { /* 換不了網址就照一般的回主選單 */ } }
  noSaveRun = '';
  mode = 'title'; soloDowned = false; $('netDown').classList.add('hidden');
  if (NET_OK) Net.onTitle();   // 先跟朋友說（客人回主選單就是離開房間；房主的房間還開著），蓋主選單的場景要一點時間，朋友那邊才會馬上看不到你的人物
  Sound.setDrone(0);
  if (document.pointerLockElement) document.exitPointerLock();
  if (CUT) { CUT = null; $('cutscene').classList.add('hidden'); }
  applyWorld(1);   // 主選單的背景永遠是第一世界的客廳
  G = demoState();
  for (const id of ['pause', 'gameover', 'help', 'book', 'bulbBook', 'diffPick', 'worldPick', 'saves', 'dex2', 'soon2']) $(id).classList.add('hidden');
  $('hud').classList.add('hidden');
  $('title').classList.remove('hidden');
  refreshTitle();
}
let helpFrom = 'title', pickWorld = 1;
$('btnNew').onclick = () => {
  Sound.init();
  // 每一局都留在存檔清單裡，滿了才會丟掉最舊的那一筆
  if (!TEST_MODE && readSaves().length >= SAVES_MAX && !confirm(`存檔清單已經有 ${SAVES_MAX} 筆，開始新遊戲會丟掉最舊的那一筆，確定嗎？`)) return;
  $('title').classList.add('hidden');
  // 先選世界（第二世界要打贏第一世界才會解鎖），再選難度
  const open = w2Unlocked(), b2 = document.querySelector('#worldPick .worldbtn.w2');
  b2.disabled = !open;
  b2.querySelector('small').textContent = open ? '樹籬圍起來、沒有天花板的怪花園：路燈、溫室、噴水池和池塘。新怪物、新技能「跳」！' : '🔒 打贏第一世界的 12 夜就會解鎖';
  const open3 = w3Unlocked(), b3 = document.querySelector('#worldPick .worldbtn.w3');
  b3.disabled = !open3;
  b3.querySelector('small').textContent = open3 ? '白天下車找物資和寶箱，晚上顧火爐讓列車一直開。紅月、寒寂之境、大白燈、4 隻新怪物！' : '🔒 打贏第二世界的 12 夜就會解鎖';
  // 第四世界：打贏第三世界就解鎖；有網路的時候不用通關也可以直接玩（設計師的要求）
  const open4 = w4Open(), b4b = document.querySelector('#worldPick .worldbtn.w4');
  b4b.disabled = !open4;
  b4b.querySelector('small').textContent = !open4 ? '🔒 打贏第三世界的 12 夜就會解鎖（有網路時可以直接玩）'
    : (w4Online() ? '🌐 現在有網路，可以直接玩！' : '') + '一間沒有出口的無盡賣場。自己拿板子蓋房子、搬家具、找食物；晚上燈熄了，店員會出來。5 隻新怪物！';
  const open5 = w5Unlocked(), b5 = document.querySelector('#worldPick .worldbtn.w5');
  b5.disabled = !open5;
  b5.querySelector('small').textContent = open5 ? '沒有天花板的夢核草原。砍樹蓋房子、樹上摘東西、釣魚、沐浴球；下雨、打雷、起霧。7 隻新怪物！' : '🔒 打贏第四世界的 12 夜就會解鎖';
  $('worldPick').classList.remove('hidden');
};
for (const b of document.querySelectorAll('#worldPick .worldbtn')) b.onclick = () => {
  Sound.init();
  pickWorld = +b.dataset.w;
  $('worldPick').classList.add('hidden');
  openDiffPick();
};
// 選時間和難度（pickWorld 是剛才選的世界）：時間照這台平板上次這一關設的，選了難度就開始
function renderLenPick() { $('lenPick').innerHTML = lenHTML(pickWorld, lenPref(pickWorld)); }
function openDiffPick() { renderLenPick(); $('diffPick').classList.remove('hidden'); }
$('lenPick').addEventListener('click', e => {
  const b = e.target.closest('button[data-act]');
  if (!b || b.disabled) return;
  Sound.init(); Sound.play('click');
  saveLenPref(pickWorld, lenAct(pickWorld, lenPref(pickWorld), b.dataset.act));
  renderLenPick();
});
$('btnWorldBack').onclick = () => { $('worldPick').classList.add('hidden'); $('title').classList.remove('hidden'); };
for (const b of document.querySelectorAll('#diffPick .diffbtn')) b.onclick = () => {
  Sound.init();
  newGame(b.dataset.d, pickWorld, null, lenPref(pickWorld));
  if (TEST_MODE) testSetup(pickWorld, +$('testNight').value, $('testKit').checked);   // 測試版：從選的那一夜開始、帶齊裝備
};
// 測試版的選單：從第幾夜開始（1～12）
if (TEST_MODE) {
  const sel = $('testNight');
  for (let n = 1; n <= LAST_NIGHT; n++) { const o = document.createElement('option'); o.value = n; o.textContent = n; sel.appendChild(o); }
  $('testOpts').classList.remove('hidden');
}
$('btnDiffBack').onclick = () => { $('diffPick').classList.add('hidden'); $(pickWorld === 6 ? 'title' : 'worldPick').classList.remove('hidden'); };
// 隱藏的解鎖方法：在主選單連點版本號 5 下（舊版破關時沒有留下紀錄）
let buildTaps = 0, buildTapT = 0;
$('buildInfo').addEventListener('click', () => {
  const now = performance.now();
  buildTaps = now - buildTapT < 1500 ? buildTaps + 1 : 1;
  buildTapT = now;
  if (buildTaps < 5) return;
  buildTaps = 0;
  if (w4Unlocked()) { $('saveInfo').textContent = '🏬 第二到第四世界都已經解鎖了，按「新遊戲」就能選。'; return; }
  unlockW4();
  Sound.init(); Sound.play('win');
  refreshTitle();
  $('saveInfo').textContent = '🏬 第二、第三、第四世界解鎖了！按「新遊戲」就能選。';
});
for (const b of document.querySelectorAll('#bookTabs button')) b.onclick = () => (b.dataset.w === 'pet' ? showPetPage() : showBookPage(+b.dataset.w));
$('cutscene').addEventListener('pointerdown', e => { e.preventDefault(); skipCutscene(); });
// 接著玩目前的存檔（存檔清單的「繼續」、跟朋友一起玩的「繼續」、測試版貼上的存檔）
function continueRun() {
  Sound.init();
  if (!loadGame()) return;
  startPlay();
  showBig(`第 ${G.day} 天`, '繼續生存');
}
// 繼續遊戲（設計師第十二次紙條 23）：兩個大世界都是先打開存檔清單，選一筆接著玩；清單是空的（測試版貼上的存檔、空間不夠）才直接繼續
$('btnContinue').onclick = () => { Sound.init(); if (readSaves().length) { Sound.play('click'); openSaves(); } else continueRun(); };
$('btnHelp').onclick = () => { helpFrom = 'title'; $('title').classList.add('hidden'); $('help').classList.remove('hidden'); };
$('btnPauseHelp').onclick = () => { helpFrom = 'pause'; $('pause').classList.add('hidden'); $('help').classList.remove('hidden'); };
$('btnHelpBack').onclick = () => { $('help').classList.add('hidden'); $(helpFrom).classList.remove('hidden'); };
$('btnResume').onclick = resumeGame;
$('mClose').onclick = closeModal;
$('mBody').addEventListener('click', e => {
  const b = e.target.closest('button[data-act]');
  if (!b || b.disabled || !modalAct) return;
  modalAct(b.dataset.act);
  refreshModal();
});
// 燈泡圖鑑（world4.js）
$('btnPauseBulbs').onclick = () => openBulbBook('pause');
$('btnBulbsBack').onclick = () => { $('bulbBook').classList.add('hidden'); $(bulbFrom).classList.remove('hidden'); };
for (const b of document.querySelectorAll('#bulbTabs button')) b.onclick = () => showBulbPage(b.dataset.t);
bindBuildButtons();   // 第四世界的觸控按鈕（蓋房子、📍、🎒、蹲下、跑）
$('btnPauseBook').onclick = () => openBook('pause');
syncLvHud();   // 人的 LV：狀態列和主選單
$('btnBookBack').onclick = () => {
  $('book').classList.add('hidden'); $(bookFrom).classList.remove('hidden');
  if ($('book').classList.contains('model')) { $('book').classList.remove('model'); $('book').querySelector('h2').textContent = '生物圖鑑'; Renderer.book.aim(null); }   // 從看模型回來
};
function refreshMuteBtn() { $('btnMute').textContent = Sound.isMuted() ? '🔇 聲音：關' : '🔊 聲音：開'; }
$('btnMute').onclick = () => { Sound.toggleMute(); refreshMuteBtn(); };
// 拿到東西的提示（「撿到了……」「找到：……」和燈泡卡）可以關掉（設計師：拿到東西的提示可以顯示或關閉）
function refreshPickTipsBtn() { $('btnPickTips').textContent = OPTS.pickTips ? '📦 拿到東西的提示：顯示' : '📦 拿到東西的提示：關閉'; }
$('btnPickTips').onclick = () => { OPTS.pickTips = !OPTS.pickTips; saveOpts(); refreshPickTipsBtn(); Sound.play('click'); };
refreshPickTipsBtn();
refreshMuteBtn();
$('btnQuit').onclick = toTitle;
$('btnGoMenu').onclick = toTitle;
// 第三世界破關之後：走進對面的賣場（第四世界），背包裡的東西帶過去
$('btnNextWorld').onclick = () => { Sound.init(); if (nextCarry && nextCarry.to === 5) { $('gameover').classList.add('hidden'); newGame(nextCarry.diff, 5, nextCarry); askLen(); } else if (nextCarry) startCutscene4(nextCarry); };   // 第四世界破關：直接走進第五世界
$('btnRetry').onclick = () => {
  if (!loadGame()) return;
  startPlay();
  showBig(`第 ${G.day} 天`, '再試一次');
};

// ====================================================================
// 主迴圈
// ====================================================================
let lastT = 0;
// 背景音樂的緊張程度：停電、「它」、敵人靠近、理智低都會讓音樂更恐怖
function musicIntensity() {
  if (G.phase !== 'night') return 0;
  const p = G.p;
  let i = 0.2;
  if (!G.power) i += 0.3;
  if (G.enemies.some(e => e.kind === 'tall')) i += 0.3;
  if (G.ev.blood) i += 0.2;
  if (G.enemies.some(e => Math.hypot(e.x - p.x, e.y - p.y) < 5)) i += 0.2;
  if (G.enemies.some(e => e.kind === 'woman' && Math.hypot(e.x - p.x, e.y - p.y) < 9)) i += 0.2;
  if (G.ev.tvOn) i += 0.1;
  if (G.enemies.some(e => e.kind === 'crawler' || e.kind === 'clown')) i += 0.3;
  if (G.enemies.some(e => e.kind === 'momo' && e.state === 'hunt')) i += 0.2;
  if (G.flowers.some(f => f.sees)) i += 0.15;
  if (G.flowers.some(f => f.ptype === 'sunflower' && f.lock >= SUN_LOCK)) i += 0.15;
  if (G.enemies.some(e => e.kind === 'girl' && e.seen)) i += 0.25;
  if (G.enemies.some(e => e.kind === 'snail')) i += 0.1;
  if (G.enemies.some(e => e.kind === 'tyrant' || e.kind === 'warlord' || e.kind === 'taowu')) i += 0.3;
  if (G.enemies.some(e => e.kind === 'taowu' && e.blind <= 0 && Math.hypot(e.x - p.x, e.y - p.y) < 8)) i += 0.2;
  if (G.enemies.some(e => (e.kind === 'staff' && e.state === 'chase') || (e.kind === 'mimic' && e.state === 'hunt'))) i += 0.25;
  if (G.enemies.some(e => e.kind === 'hubert' || e.kind === 'ember')) i += 0.3;
  if (isW4() && atHome4()) i -= 0.15;
  if (p.grabbed) i += 0.3;
  i += (1 - p.san / 100) * 0.3;
  return clamp(i, 0, 1);
}
function musicState() {
  if (mode === 'play' || mode === 'modal') return G.phase;
  if (mode === 'title' || mode === 'cutscene') return 'title';
  return 'off';
}
function frame(ts) {
  const dt = Math.min(0.05, (ts - lastT) / 1000 || 0);
  lastT = ts;
  if (NET_OK && typeof NetShare !== 'undefined') NetShare.tick();   // 跟朋友一起玩：第一到第三世界的門、燈泡、櫃子、地上的東西……都同步（netshare.js）
  if (typeof NetRank !== 'undefined') NetRank.tick();   // 跟朋友一起玩的排行榜（netrank.js）
  if (mode === 'play') update(dt);
  else if (mode === 'down' && soloDowned) soloDownTick(dt);   // 自己玩倒下了：5 秒後站起來
  else if (mode === 'down' && NET_OK && Net.isHost) { G.time += dt; updateTime(dt); }   // 房主倒下了：時間照樣走，大家才不會卡住
  else if (mode === 'title') { G.time += dt; for (const e of G.enemies) e.wob += dt; buildLights(); }
  else if (mode === 'cutscene') { updateCutscene(dt); if (mode === 'cutscene') buildLights(); }
  else buildLights();
  if (NET_OK) { Net.tick(dt); NetMon.tick(); }   // 朋友的位置平滑內插、客人跟著房主換世界和時間；怪物同步（netmon.js）
  Sound.setDoll(G && isW2() && mode !== 'title' && blood2());
  Sound.music(musicState(), mode === 'play' ? musicIntensity() : 0, mode === 'title' ? 1 : curWorld);
  if (typeof ambient4 === 'function') ambient4(dt);   // 第四世界：爬高的效果、酸雨的雨聲、寒寂之境的風聲（world4.js）
  Sound.setStatic(mode === 'play' && G.ev.tvOn ? nearVol(Math.hypot(G.p.x - 15, G.p.y - 16)) : 0);
  if (window.Renderer) Renderer.render(dt);
  if (mode === 'play') updateHUD();
  requestAnimationFrame(frame);
}

// ---------- 存檔轉移 ----------
const SAVE_PREFIX = 'H12:';
function saveCode() {
  let raw = null;
  try { raw = localStorage.getItem(SAVE_KEY); } catch (e) { /* 讀不到就當沒有 */ }   // 測試版：這裡複製的是同一個網址正式版的存檔（只讀，不會改它）
  return raw ? SAVE_PREFIX + btoa(unescape(encodeURIComponent(raw))) : '';
}
function openTransfer() {
  $('title').classList.add('hidden');
  $('transfer').classList.remove('hidden');
  $('saveOut').value = saveCode() || '（這裡還沒有存檔）';
  $('saveIn').value = '';
  $('transferMsg').textContent = '';
  if (TEST_MODE) {   // 測試版：上面是正式版的存檔（可以複製）、下面貼上的存檔拿來測試，不會存起來
    $('transferNote').textContent = '測試版不會存檔。這裡可以複製正式版的存檔代碼，或貼上一份存檔代碼拿來測試（只在這一次打開的時候有效，不會蓋掉正式版的存檔）。';
    $('transferH1').textContent = '1. 複製正式版的存檔'; $('transferH2').textContent = '2. 貼上存檔來測試'; $('btnLoadSave').textContent = '用這個存檔測試';
  }
}
$('btnTransfer').onclick = openTransfer;
$('btnTransferBack').onclick = () => { $('transfer').classList.add('hidden'); $('title').classList.remove('hidden'); refreshTitle(); };
$('btnCopySave').onclick = async () => {
  const code = saveCode();
  if (!code) { $('transferMsg').textContent = '這裡還沒有存檔可以複製。'; return; }
  let ok = false;
  try { await navigator.clipboard.writeText(code); ok = true; } catch (e) { /* http 網址不能用剪貼簿 API */ }
  if (!ok) { const t = $('saveOut'); t.focus(); t.select(); try { ok = document.execCommand('copy'); } catch (e) { ok = false; } }
  $('transferMsg').textContent = ok ? '✅ 已複製！到新的地方打開「存檔轉移」貼上。' : '請長按上面的代碼，選「全選」再「複製」。';
};
$('btnLoadSave').onclick = () => {
  const code = $('saveIn').value.trim();
  try {
    if (!code.startsWith(SAVE_PREFIX)) throw new Error('prefix');
    const raw = decodeURIComponent(escape(atob(code.slice(SAVE_PREFIX.length))));
    const s = JSON.parse(raw);
    if (!s || !s.day || !s.inv) throw new Error('bad');
    if (TEST_MODE) {   // 測試版：只放在記憶體裡
      testSave = raw;
      $('transferMsg').textContent = `✅ 讀取成功！存檔是第 ${worldOf(s.world)} 關第 ${Math.min(s.day, LAST_NIGHT)} 天，回主選單按「繼續遊戲」就能拿它來測試（不會存起來）。`;
      return;
    }
    if (readSave() && !confirm('這會蓋掉這裡現在的存檔，確定嗎？')) return;
    localStorage.setItem(SAVE_KEY, raw);
    $('saveOut').value = saveCode();
    $('transferMsg').textContent = `✅ 讀取成功！存檔是第 ${Math.min(s.day, LAST_NIGHT)} 天，回主選單按「繼續遊戲」。`;
  } catch (e) {
    $('transferMsg').textContent = '❌ 這不是正確的存檔代碼，請整段複製再貼上一次。';
  }
};

// ---------- 網頁 App：離線也能玩（只在正式的 https 網址啟用，本機開發時不快取） ----------
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').catch(() => {});
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return; // 第一次安裝不用提示
    if (mode === 'title') location.reload();
    else toast('✨ 遊戲更新好了，下次打開就是新版本。', 'good');
  });
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}

buildMap();
initSeen();   // 舊玩家：照存檔的進度把已經登場過的怪物標成見過
initGot();    // 舊玩家：照存檔裡最好的燈泡補上燈泡圖鑑
initDex();    // 舊玩家：存檔裡的水果、寵物算看過（dex.js）
G = demoState();
refreshTitle();
// 測試用：開了新遊戲之後直接跳到第 night 夜（第 2 夜以後從天黑前 3 秒開始）、kit 帶齊武器和燈泡。
// 網址參數（?world=&night=&kit=）和測試版的選單都用這個；q 是網址參數（&cold、&fire=0、&dusk），選單來的沒有
function testSetup(w, night, kit, q = new URLSearchParams('')) {
  night = clamp(night || 1, 1, LAST_NIGHT);
  if (night > 1) G.day = night;
  if (kit && w === 6) {
    // 第六關：只帶設計師訂的那些東西（方塊、膠卷、鑰匙在 testStart6）
    for (const [id, n] of [['battery', 4], ['medpack6', 2], ['bulb5', 1], ['bulb9', 1], ['flashbulb6', 3]]) addItem(id, n);
    G.p.flashLv = 4; G.coins = 60;
  } else if (kit && w >= 4) {
    // 第四、五世界的背包只有 16 格：只帶武器、幾顆燈泡和 4 級手電筒（板子、木柴和煤炭在 testStart4）
    for (const id of ['pan', 'slingshot']) gainItem(id);
    for (const [id, n] of [['marble', 20], ['battery', 5]]) addItem(id, n);
    for (const t of [5, 9]) addItem('bulb' + t, 1);
    G.p.flashLv = 4; G.coins = 60;
  } else if (kit) {
    for (const id of ['pan', 'slingshot', 'watergun', 'amulet']) gainItem(id);
    for (const [id, n] of [['marble', 20], ['holywater', 10], ['salt', 6], ['firecracker', 6], ['battery', 5], ['bandage', 3], ['medkit', 2], ['cocoa', 3]]) addItem(id, n);
    for (let t = 1; t <= MAX_TIER; t++) addItem('bulb' + t, 1);
    addItem('lamp_floor', 2);
    if (w === 3) { addItem('charcoal', 6); addItem('wood', 4); addItem('key', 3); }
    G.p.flashLv = 3; G.coins = 60;
  }
  if (w === 2) { G.forceDry = q.has('dry'); G.forceSnow = q.has('snow'); if (q.has('dry') || q.has('snow')) G.wx2 = null; }   // &dry：今天乾旱、&snow：馬上下古雪（garden2.js）
  if (w === 3) testStart3(q, night);   // &cold：強制寒寂之境；&fire=0：火爐一開始是空的
  if (w >= 4) testStart4(q, night, kit);   // &cold、&acid、&red；kit 另外帶各級板子、木柴和煤炭（第五世界另外 &rain、&storm、&fog）
  if (night > 1 || q.has('dusk')) G.t = DAY_LEN - 3;
}
// 試玩網址（設計師第十一次紙條 35：「測試版複製網址，可用在正式版！讓想先玩下一關的人可以玩」）：
// 測試版主選單的「🔗 複製試玩網址」選一關，產生正式版的網址 ?try=1～6；在正式版打開就直接玩那一關（還沒解鎖也可以），
// 這一局像測試版一樣不存檔、不寫進度（noSaveRun = 'try'），回主選單時重新載入、回到正常的正式版
const TRY_NAMES = ['', '第一世界：家', '第二世界：家的花園', '第三世界：末班列車', '第四世界：無盡賣場', '第五世界：世界夾層', '第六關：褪色遊園'];
function startTry(w) {
  w = clamp(Math.floor(w) || 1, 1, 6);
  noSaveRun = 'try';
  newGame('normal', w);
  askLen();
  toast(`🧪 試玩「${TRY_NAMES[w]}」：這一局不會存檔，也不會改到你原本的存檔和進度`, 'good');
}
const tryUrl = w => new URL('./?try=' + w, location.href).href;
if (TEST_MODE && $('btnTryUrl')) {
  $('btnTryUrl').classList.remove('hidden');
  $('btnTryUrl').onclick = () => { Sound.init(); $('title').classList.add('hidden'); $('tryUrl').classList.remove('hidden'); $('tryUrlOut').value = ''; $('tryUrlMsg').textContent = '選一關，網址會複製起來'; };
  $('btnTryUrlBack').onclick = () => { $('tryUrl').classList.add('hidden'); $('title').classList.remove('hidden'); };
  for (let w = 1; w <= 6; w++) {
    const b = document.createElement('button');
    b.textContent = TRY_NAMES[w]; b.dataset.w = w;
    b.onclick = async () => {
      const out = $('tryUrlOut'), url = tryUrl(w);
      out.value = url;
      let ok = false;
      try { await navigator.clipboard.writeText(url); ok = true; } catch (e) { try { out.focus(); out.select(); ok = document.execCommand('copy'); } catch (e2) { /* 複製不了就請他自己選起來複製 */ } }
      $('tryUrlMsg').textContent = ok ? `✅ 已經複製「${TRY_NAMES[w]}」的網址，貼給想先玩的人` : '複製不了，請長按上面的網址自己複製';
    };
    $('tryUrlBtns').appendChild(b);
  }
}
// 測試用網址參數：?world=2&night=6（直接開某個世界的某一夜）、&kit=1（帶齊武器和燈泡）、?cut=1（直接播破關動畫）、?model=cradle（看模型）
(function testStart() {
  const q = new URLSearchParams(location.search);
  if (q.has('model')) { openModelView(q.get('model')); return; }
  if (q.has('try') && !TEST_MODE) { startTry(+q.get('try')); return; }
  if (!q.has('world') && !q.has('cut')) return;
  const cut = +q.get('cut') || 0;
  const w = cut ? cut : worldOf(+q.get('world'));
  if (w >= 2) unlockW2();
  if (w === 3) unlockW3();
  if (w === 4) unlockW4();
  if (w === 5) unlockW5();
  newGame(q.get('diff') || 'normal', w);
  testSetup(w, +q.get('night') || 1, q.has('kit'), q);
  if (cut) { G.day = LAST_NIGHT; victory(); }
})();
requestAnimationFrame(frame);
