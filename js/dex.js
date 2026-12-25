'use strict';
// ===== 收集：等級的經驗、集滿一套、水果圖鑑、寵物圖鑑、7 天解鎖票（設計師第十二次紙條 21～24、26） =====
// 經驗（紙條 24）：第一次拿到新的物品、種子、水果、商品（家具），種下新的植物，看到新的寵物、怪物，拿到新的手電筒、木板、燈泡：+100～150（越稀有越多）；
//   限定獎勵 +150（新東西 100，限定再 +50）；集滿一套直接升 1 級，之後這一套多了新的、又再集滿一次 +200；
//   破一個世界升 2 級，第一大世界（第一到第五世界）全部破完再升 5 級。
// 紀錄放在 home99_progress_v1：items（拿過的東西）、pets（看過的寵物，限定的是 'hol:名字'）、fruits（種過的水果）、
//   sets（集滿過的那幾套，值是那時候一套有幾個）、clr（破過的世界）、big1（第一大世界全破領過了）、tix（解鎖票到什麼時候）、dexInit（舊玩家補過了）；沒有就是空的。
//   測試版不寫進度：圖鑑全開、不加經驗（跟怪物、燈泡圖鑑一樣）。
// 這個檔案在 game.js 之前載入，用到的 G、readProg、addXp… 都是遊戲跑起來之後才呼叫；畫面的樣式也在這裡（不動 style.css）。

const XP_RAR = { common: 100, rare: 112, epic: 125, legend: 138, mythic: 150 };
const XP_SET_AGAIN = 200, LV_CLEAR = 2, LV_BIG1 = 5, XP_LIMITED = 150;
const dexMonXp = key => { const m = BESTIARY.find(q => bookKey(q) === key); return m ? xpTier(GRADE_ORDER.indexOf(m.grade) + 1, GRADE_ORDER.indexOf('ruler') + 1) : 100; };   // 怪物照等級（主宰 150）
const xpTier = (t, max) => Math.round(100 + 50 * clamp((t - 1) / Math.max(1, max - 1), 0, 1));

// ---------- 拿過、看過、種過 ----------
let dexCache = null;
function dexSet(kind) {
  if (!dexCache) { const p = readProg(); dexCache = {}; for (const k of ['items', 'pets', 'fruits']) dexCache[k] = new Set(Object.keys(p[k] || {})); }
  return dexCache[kind];
}
const dexHas = (kind, key) => TEST_MODE || dexSet(kind).has(key);
function dexMark(kind, key, xp, name) {
  if (TEST_MODE || !key || dexSet(kind).has(key)) return false;
  dexSet(kind).add(key);
  const p = readProg();
  p[kind] = p[kind] || {}; p[kind][key] = 1;
  writeProg(p);
  if (xp) dexXp(xp, name);
  checkSets();
  return true;
}
// 一次拿到好幾樣新東西：經驗加在一起，1.2 秒後一次說（不會跳一整排提示）
let dexQ = { n: 0, names: [], timer: 0 };
function dexXp(n, name) {
  dexQ.n += n; dexQ.names.push(name);
  clearTimeout(dexQ.timer); dexQ.timer = setTimeout(dexFlush, 1200);
}
function dexFlush() {
  if (!dexQ.n) return;
  const q = dexQ; dexQ = { n: 0, names: [], timer: 0 };
  clearTimeout(q.timer);
  addXp(q.n, '新的：' + q.names.slice(0, 4).join('、') + (q.names.length > 4 ? `等 ${q.names.length} 種` : ''));
}
// 拿到東西（game.js 的 gainItem）、搬起家具（world4.js 的 takeFurn4）
function dexItem(id) {
  const it = ITEMS[id];
  if (TEST_MODE || !it || it.kind === 'bulb') return;   // 燈泡在燈泡圖鑑（markBulb）
  if (it.kind === 'pet5') { dexSeePet(it.pet); return; }
  if (it.kind === 'fruit2') { const f = FRUIT2[it.fruit]; dexMark('items', 'f2_' + it.fruit, xpTier(f.t, 5), f.name); return; }
  if (it.kind === 'seed2') { const f = Object.values(FRUIT2).find(q => 's2_' + q.k === id); dexMark('items', id, f ? xpTier(f.t, 5) : 100, it.name); return; }
  dexMark('items', id, XP_RAR[it.rar] || 100, it.name || id);
}
const dexFurn = f => { if (f && f.type) dexMark('items', 'furn:' + f.type, 100, f.name || '家具'); };
const dexPlant = k => { const f = FRUIT2[k]; if (f) dexMark('fruits', k, xpTier(f.t, 5), `種下${f.name}`); };
function dexSeePet(k) {
  if (k.startsWith('hol:')) { const R = HOL_REWARDS[k.slice(4)]; return !!R && dexMark('pets', k, XP_LIMITED, `限定寵物「${R.name}」`); }
  const A = PET5[k];
  return !!A && dexMark('pets', k, xpTier(A.t, 6), `看到${A.name}`);
}
// 草原上的動物（pets5.js 的 updatePets5）：10 公尺內、在畫面裡超過 0.6 秒就算看到
function dexWatchPets(list, dt) {
  if (TEST_MODE) return;
  const p = G.p, s = dexSet('pets');
  for (const a of list) {
    if (s.has(a.k)) continue;
    const d = Math.hypot(a.x - p.x, a.y - p.y);
    if (d < 1.5 || (d < 10 && lookAngle(a.x, a.y) < 0.9)) { if ((a.dexT = (a.dexT || 0) + dt) > 0.6) dexSeePet(a.k); } else a.dexT = 0;
  }
}
// 拿到限定獎勵（holiday.js 的 holUnlock）
function dexLimited(r) {
  const R = HOL_REWARDS[r];
  if (TEST_MODE || !R) return;
  if (R.type === 'pet') dexSeePet('hol:' + r); else dexXp(XP_LIMITED, `限定的「${R.name}」`);
}

// ---------- 集滿一套 ----------
const HOL_PETS = Object.keys(HOL_REWARDS).filter(r => HOL_REWARDS[r].type === 'pet');
function dexSets() {
  const seq = n => Array.from({ length: n }, (_, i) => i + 1), got = k => n => gotSets()[k].has(n), S = [
    { id: 'bulbs', name: '燈泡', all: seq(MAX_TIER), has: got('bulbs') }, { id: 'flash', name: '手電筒', all: seq(FLASH_MAX), has: got('flash') }, { id: 'planks', name: '木板', all: seq(PLANK_MAX), has: got('planks') },
    { id: 'fruits', name: '水果', all: FRUITS2.map(f => f.k), has: k => dexSet('fruits').has(k) },
    { id: 'pets', name: '草原的寵物', all: PETS5.map(a => a.k), has: k => dexSet('pets').has(k) },
    { id: 'holpets', name: '限定寵物', all: HOL_PETS, has: k => dexSet('pets').has('hol:' + k) },
  ];
  for (let w = 1; w <= 6; w++) S.push({ id: 'mon' + w, name: `第 ${w} 關的怪物`, all: BESTIARY.filter(m => (m.world || 1) === w).map(bookKey), has: k => seenSet().has(k) });
  return S;
}
function checkSets() {
  if (TEST_MODE) return;
  for (const s of dexSets()) {
    if (!s.all.length) continue;
    const p = readProg(), was = (p.sets || {})[s.id] || 0;
    if (was >= s.all.length || !s.all.every(s.has)) continue;
    p.sets = p.sets || {}; p.sets[s.id] = s.all.length;
    writeProg(p);
    if (was) addXp(XP_SET_AGAIN, `${s.name}又集滿了`); else addLevel(`集滿「${s.name}」`);
  }
}
// 破一個世界（game.js 的 victory）
function dexClear(w) {
  addLevel(`${WORLD_NAMES[w] || '這一關'}破關`, LV_CLEAR);
  if (noProg()) return;
  const p = readProg();
  p.clr = p.clr || {}; p.clr[w] = 1;
  for (const [flag, k] of [['w2', 1], ['w3', 2], ['w4', 3], ['w5', 4]]) if (p[flag]) p.clr[k] = 1;   // 舊玩家：解鎖了下一關就是破過了
  const all = [1, 2, 3, 4, 5].every(k => p.clr[k]) && !p.big1;
  if (all) p.big1 = 1;
  writeProg(p);
  if (all) addLevel('第一大世界全部破關', LV_BIG1);
}
// 舊玩家第一次用新版打開：存檔裡種著的水果、收著的寵物、已經有的限定寵物直接算看過（不補經驗）
function initDex() {
  if (TEST_MODE) return;
  const p = readProg();
  if (p.dexInit) return;
  p.pets = p.pets || {}; p.fruits = p.fruits || {};
  for (const s of [readSave(), ...readSaves().map(r => r.save)]) {
    if (!s) continue;
    for (const pl of (s.farm && s.farm.plots) || []) for (const c of pl || []) if (c && FRUIT2[c.s]) p.fruits[c.s] = 1;
    for (const id in s.inv || {}) { const it = ITEMS[id]; if (it && it.kind === 'fruit2') p.fruits[it.fruit] = 1; if (it && it.kind === 'pet5') p.pets[it.pet] = 1; }
    const w5 = s.w4 && s.w4.w5 || s.w5; for (const k of (w5 && w5.pets && w5.pets.eq) || []) if (PET5[k]) p.pets[k] = 1;
  }
  for (const r in (p.hol && p.hol.got) || {}) if (HOL_PETS.includes(r)) p.pets['hol:' + r] = 1;
  p.dexInit = 1;
  writeProg(p);
  dexCache = null;
}

// ---------- 節日的小圖案（自己畫的）：限定寵物的邊框和腳下的光圈都用這個 ----------
// 畫在原點、大約半徑 s，正上方朝 -y；每個節日三種圖案輪流
const LIMIT_COLS = ['#E056FD', '#00D2D3', '#FFFFFF'];
function holMotif(c, hol, i, s) {
  const k = ((i % 3) + 3) % 3, el = (x, y, rx, ry, col, rot = 0) => { c.fillStyle = col; c.beginPath(); c.ellipse(x, y, rx, ry, rot, 0, 7); c.fill(); };
  const poly = (pts, col, st) => { c.beginPath(); pts.forEach(([x, y], j) => (j ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); if (col) { c.fillStyle = col; c.fill(); } if (st) { c.strokeStyle = st; c.stroke(); } };
  const ln = (pts, col, w) => { c.strokeStyle = col; c.lineWidth = w; c.beginPath(); pts.forEach(([x, y], j) => (j ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke(); };
  const gr = (x, y, r, a, b) => { const g = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.05, x, y, r); g.addColorStop(0, a); g.addColorStop(1, b); return g; };
  c.save(); c.scale(s, s); c.lineJoin = c.lineCap = 'round'; c.lineWidth = 0.06;
  if (hol === 'newyear') {
    if (k === 0) {   // 燈籠：紅色的燈身、一條一條的骨架、金色的蓋子和流蘇
      ln([[0, -0.98], [0, -0.7]], '#ffd76a', 0.07);
      el(0, -0.05, 0.72, 0.56, gr(0, -0.05, 0.8, '#ff7a55', '#b3101c'));
      c.strokeStyle = 'rgba(90,0,8,.55)'; c.lineWidth = 0.05; for (const q of [0.25, 0.52]) { c.beginPath(); c.ellipse(0, -0.05, 0.72 * q * 1.2, 0.56, 0, 0, 7); c.stroke(); }
      for (const y of [-0.63, 0.44]) { c.fillStyle = '#f3c64a'; c.fillRect(-0.3, y, 0.6, 0.13); }
      for (const x of [-0.14, 0, 0.14]) ln([[x, 0.57], [x * 1.3, 0.96]], '#ffcf5a', 0.06);
    } else if (k === 1) {   // 一串鞭炮
      ln([[0.1, -0.98], [0, -0.55], [0.06, 0.1], [0, 0.6]], '#f0d8a0', 0.06);
      for (let j = 0; j < 6; j++) { c.save(); c.translate(j % 2 ? 0.27 : -0.25, -0.55 + j * 0.22); c.rotate(j % 2 ? 0.55 : -0.55); c.fillStyle = '#d0141f'; c.fillRect(-0.12, -0.2, 0.24, 0.42); c.fillStyle = '#ffd25e'; c.fillRect(-0.12, -0.2, 0.24, 0.08); c.fillRect(-0.12, 0.12, 0.24, 0.06); c.restore(); }
      for (let j = 0; j < 8; j++) { const a = j / 8 * 6.283, r = j % 2 ? 0.16 : 0.32; ln([[0, 0.76], [Math.cos(a) * r, 0.76 + Math.sin(a) * r * 0.8]], '#fff0a0', 0.05); }
    } else {   // 金元寶
      poly([[-0.95, -0.25], [-0.5, 0.52], [0.5, 0.52], [0.95, -0.25], [0.45, 0.02], [-0.45, 0.02]], gr(0, 0.1, 1, '#ffe88a', '#c98a12'), '#8a5a08');
      el(0, -0.08, 0.5, 0.34, gr(0, -0.1, 0.5, '#fff3b0', '#e0a424')); el(-0.15, -0.2, 0.12, 0.06, 'rgba(255,255,255,.8)', -0.4);
    }
  } else if (hol === 'kids') {
    if (k === 0) {   // 木頭積木（看得到三個面，正面有一顆星星）
      poly([[-0.7, -0.35], [0.1, -0.12], [0.1, 0.85], [-0.7, 0.55]], '#e2574a', '#7a1f1a'); poly([[0.1, -0.12], [0.75, -0.4], [0.75, 0.5], [0.1, 0.85]], '#b5362e', '#7a1f1a'); poly([[-0.7, -0.35], [-0.05, -0.65], [0.75, -0.4], [0.1, -0.12]], '#ff9a80', '#7a1f1a');
      const st = []; for (let j = 0; j < 10; j++) { const a = -1.57 + j * 0.628, r = j % 2 ? 0.11 : 0.26; st.push([-0.3 + Math.cos(a) * r, 0.24 + Math.sin(a) * r * 1.1]); } poly(st, '#ffe27a');
    } else if (k === 1) {   // 風車
      ln([[0, 0], [0, 1]], '#c99a62', 0.1);
      ['#ff6b6b', '#ffd166', '#4ecdc4', '#5b8def'].forEach((q, j) => { c.save(); c.translate(0, -0.18); c.rotate(j * 1.5708 + 0.3); poly([[0, 0], [0.72, -0.1], [0.5, -0.5]], q); poly([[0, 0], [0.5, -0.5], [0.12, -0.42]], 'rgba(0,0,0,.22)'); c.restore(); }); el(0, -0.18, 0.1, 0.1, '#fff');
    } else {   // 發條的鑰匙
      c.strokeStyle = '#f0c04a'; c.lineWidth = 0.17; for (const x of [-0.38, 0.38]) { c.beginPath(); c.ellipse(x, -0.42, 0.29, 0.36, 0, 0, 7); c.stroke(); }
      c.fillStyle = '#d9a02c'; c.fillRect(-0.1, -0.5, 0.2, 1.35); c.fillRect(-0.26, 0.62, 0.52, 0.2); el(-0.05, -0.1, 0.03, 0.3, 'rgba(255,255,255,.6)');
    }
  } else if (hol === 'dragon') {
    if (k === 0) {   // 粽子
      poly([[0, -0.82], [0.85, 0.62], [-0.85, 0.62]], gr(-0.1, 0, 1.1, '#8fb452', '#3e5f1e'), '#2c4512'); poly([[0, -0.82], [0.2, 0.62], [-0.45, 0.62]], 'rgba(255,255,255,.12)');
      for (const y of [0.05, 0.22]) ln([[-0.52 - y * 0.4, y], [0, y + 0.13], [0.52 + y * 0.4, y]], '#e9d6a4', 0.08); ln([[0.05, 0.2], [0.25, 0.42], [0.12, 0.52]], '#e9d6a4', 0.05);
    } else if (k === 1) {   // 跳起來的魚
      c.rotate(-0.45); el(0, 0, 0.72, 0.36, gr(0, 0, 0.8, '#ffd9a0', '#e2622a')); poly([[0.6, 0], [1.02, -0.38], [0.92, 0], [1.02, 0.38]], '#d8501e'); poly([[-0.15, -0.3], [0.2, -0.62], [0.35, -0.24]], '#d8501e');
      c.strokeStyle = 'rgba(120,40,10,.6)'; c.lineWidth = 0.05; for (const x of [-0.15, 0.08, 0.3]) { c.beginPath(); c.arc(x - 0.12, 0, 0.2, -1, 1); c.stroke(); } el(-0.46, -0.07, 0.09, 0.09, '#fff'); el(-0.48, -0.07, 0.045, 0.045, '#1a0d08');
    } else {   // 浪花
      for (const [y, q] of [[-0.25, '#dff8ff'], [0.15, '#7fd6e8'], [0.52, '#2f9fc0']]) { c.strokeStyle = q; c.lineWidth = 0.15; c.beginPath(); c.moveTo(-0.9, y); for (let x = -0.9; x <= 0.9; x += 0.1) c.lineTo(x, y + Math.sin(x * 6.5) * 0.15); c.stroke(); }
      c.strokeStyle = '#ffffff'; c.lineWidth = 0.1; c.beginPath(); c.arc(0.3, -0.5, 0.22, 2.6, 7.2); c.stroke();
    }
  } else if (hol === 'moon') {
    if (k === 0) {   // 月餅：花邊、壓出來的花紋
      c.fillStyle = gr(0, 0, 1, '#f0b762', '#a4641c'); c.beginPath(); for (let a = 0; a <= 6.3; a += 0.05) { const r = 0.82 + 0.09 * Math.cos(a * 12); c.lineTo(Math.cos(a) * r, Math.sin(a) * r * 0.94); } c.fill();
      c.strokeStyle = '#7e4610'; c.lineWidth = 0.05; c.beginPath(); c.arc(0, 0, 0.6, 0, 7); c.stroke(); for (let j = 0; j < 6; j++) { c.save(); c.rotate(j * 1.047); c.beginPath(); c.ellipse(0, -0.32, 0.13, 0.22, 0, 0, 7); c.stroke(); c.restore(); } el(0, 0, 0.1, 0.1, '#7e4610');
    } else if (k === 1) {   // 彎彎的月亮和雲
      c.fillStyle = '#ffeaa0'; c.beginPath(); c.arc(0, -0.1, 0.72, 0.7, 5.2); c.arc(0.32, -0.26, 0.56, 4.9, 1.15, true); c.fill();
      for (const [x, r] of [[-0.25, 0.2], [0.05, 0.27], [0.38, 0.2]]) el(x, 0.6, r, r * 0.8, '#f4f7ff'); c.fillStyle = '#f4f7ff'; c.fillRect(-0.42, 0.6, 0.98, 0.17);
    } else {   // 桂花
      ln([[-0.7, 0.85], [0, 0.1], [0.55, -0.8]], '#6f5530', 0.08); el(-0.42, 0.2, 0.36, 0.14, '#4f8f45', 0.6); el(0.55, -0.05, 0.36, 0.14, '#5fa552', -0.4);
      for (const [x, y] of [[-0.05, -0.05], [0.22, -0.42], [0.1, 0.3], [-0.28, -0.28]]) { for (let j = 0; j < 4; j++) el(x + Math.cos(j * 1.571 + 0.4) * 0.12, y + Math.sin(j * 1.571 + 0.4) * 0.12, 0.1, 0.1, '#ffb52e'); el(x, y, 0.05, 0.05, '#fff2b0'); }
    }
  } else if (hol === 'halloween') {
    if (k === 0) {   // 刻了臉的南瓜
      for (const [x, r] of [[-0.42, 0.42], [0.42, 0.42], [0, 0.5]]) el(x, 0.12, r, 0.62, gr(x, 0.1, 0.7, '#ffab45', '#c4540c')); c.fillStyle = '#4f7a2c'; c.fillRect(-0.09, -0.78, 0.18, 0.34);
      for (const x of [-0.32, 0.32]) poly([[x - 0.17, 0.08], [x, -0.22], [x + 0.17, 0.08]], '#2a0d02'); poly([[-0.5, 0.26], [-0.25, 0.34], [-0.12, 0.26], [0.05, 0.36], [0.2, 0.26], [0.5, 0.26], [0.25, 0.58], [-0.25, 0.58]], '#2a0d02'); poly([[-0.28, 0.06], [-0.32, -0.08], [-0.36, 0.06]], '#ffe27a'); poly([[0.36, 0.06], [0.32, -0.08], [0.28, 0.06]], '#ffe27a');
    } else if (k === 1) {   // 蝙蝠
      poly([[0, -0.12], [0.16, -0.42], [0.22, -0.18], [0.55, -0.45], [1, -0.1], [0.8, 0.05], [0.72, 0.3], [0.5, 0.12], [0.3, 0.4], [0, 0.55], [-0.3, 0.4], [-0.5, 0.12], [-0.72, 0.3], [-0.8, 0.05], [-1, -0.1], [-0.55, -0.45], [-0.22, -0.18], [-0.16, -0.42]], '#2b1a3c', '#8a5ad0');
      for (const x of [-0.09, 0.09]) el(x, 0, 0.05, 0.04, '#ffdf4a');
    } else {   // 糖果
      c.rotate(-0.5); poly([[-0.5, 0], [-1, -0.34], [-0.88, 0], [-1, 0.34]], '#e056fd'); poly([[0.5, 0], [1, -0.34], [0.88, 0], [1, 0.34]], '#e056fd'); el(0, 0, 0.55, 0.46, gr(0, 0, 0.6, '#ffe9ff', '#a020c8')); c.strokeStyle = '#ffffff'; c.lineWidth = 0.12; for (const x of [-0.22, 0.08]) { c.beginPath(); c.moveTo(x, -0.36); c.quadraticCurveTo(x + 0.25, 0, x, 0.36); c.stroke(); }
    }
  } else {   // 聖誕節
    if (k === 0) {   // 雪花
      for (let j = 0; j < 6; j++) { c.save(); c.rotate(j * 1.0472); ln([[0, 0], [0, -0.92]], '#ffffff', 0.1); for (const [y, l] of [[-0.42, 0.24], [-0.66, 0.18]]) { ln([[0, y], [l, y - l]], '#e8fbff', 0.075); ln([[0, y], [-l, y - l]], '#e8fbff', 0.075); } c.restore(); } el(0, 0, 0.13, 0.13, '#bff4ff');
    } else if (k === 1) {   // 禮物盒
      c.fillStyle = '#c8202e'; c.fillRect(-0.66, -0.18, 1.32, 0.98); c.fillStyle = '#e0404a'; c.fillRect(-0.76, -0.4, 1.52, 0.3); c.fillStyle = '#ffdf7a'; c.fillRect(-0.13, -0.4, 0.26, 1.2); c.fillRect(-0.66, 0.24, 1.32, 0.16);
      c.strokeStyle = '#ffdf7a'; c.lineWidth = 0.13; for (const q of [-1, 1]) { c.beginPath(); c.ellipse(q * 0.27, -0.6, 0.25, 0.16, q * 0.5, 0, 7); c.stroke(); } el(0, -0.47, 0.1, 0.1, '#fff0b0');
    } else {   // 冬青和鈴鐺
      for (const q of [-1, 1]) { c.save(); c.translate(q * 0.42, -0.5); c.rotate(q * 0.5); c.fillStyle = '#2f8a46'; c.beginPath(); for (let a = 0; a <= 6.3; a += 0.1) { const r = 0.36 + 0.08 * Math.cos(a * 8); c.lineTo(Math.cos(a) * r * 1.35, Math.sin(a) * r * 0.7); } c.fill(); c.restore(); }
      poly([[-0.24, -0.35], [0.24, -0.35], [0.42, 0.35], [0.62, 0.55], [-0.62, 0.55], [-0.42, 0.35]], gr(0, 0.05, 0.8, '#fff0a8', '#d09a1e'), '#8a5f0a'); el(0, 0.68, 0.13, 0.13, '#a87812'); for (const [x, y] of [[-0.13, -0.5], [0.13, -0.5], [0, -0.68]]) el(x, y, 0.13, 0.13, gr(x, y, 0.14, '#ff8a80', '#b0101c'));
    }
  }
  c.restore();
}
// 圓形的光圈貼圖（3D 腳下）：三個顏色連續流過去，兩條白色的細邊，上面 12 個節日圖案，中間是透明的
function drawLimitRing(c, S, hol) {
  const m = S / 2, R1 = m * 0.98, R0 = m * 0.66, g = c.createConicGradient(-Math.PI / 2, m, m);
  for (let i = 0; i <= 6; i++) g.addColorStop(i / 6, LIMIT_COLS[i % 3]);
  c.clearRect(0, 0, S, S);
  const band = (a, b, st, al) => { c.globalAlpha = al; c.fillStyle = st; c.beginPath(); c.arc(m, m, b, 0, 7); c.arc(m, m, a, 0, 7, true); c.fill(); c.globalAlpha = 1; };
  band(R0 * 0.72, R0, (() => { const q = c.createRadialGradient(m, m, R0 * 0.72, m, m, R0); q.addColorStop(0, 'rgba(224,86,253,0)'); q.addColorStop(1, 'rgba(120,220,240,.55)'); return q; })(), 1);
  band(R0, R1, g, 0.92); band(R0 + m * 0.045, R1 - m * 0.045, '#1b1230', 0.66); band(R0 + m * 0.03, R0 + m * 0.045, '#fff', 0.95); band(R1 - m * 0.045, R1 - m * 0.03, '#fff', 0.95);
  for (let i = 0; i < 12; i++) { c.save(); c.translate(m, m); c.rotate(i / 12 * Math.PI * 2); c.translate(0, -(R0 + R1) / 2); holMotif(c, hol, i, m * 0.105); c.restore(); c.save(); c.translate(m, m); c.rotate((i + 0.5) / 12 * Math.PI * 2); c.fillStyle = LIMIT_COLS[i % 3]; c.beginPath(); c.arc(0, -(R0 + R1) / 2, m * 0.018, 0, 7); c.fill(); c.restore(); }
}
// 圖鑑卡片的方框：同樣的三個顏色和圖案，沿著四邊排
function drawLimitFrame(cv, hol) {
  const w = cv.width, h = cv.height, c = cv.getContext('2d'), b = Math.round(Math.min(w, h) * 0.14), g = c.createConicGradient(-Math.PI / 2, w / 2, h / 2);
  for (let i = 0; i <= 6; i++) g.addColorStop(i / 6, LIMIT_COLS[i % 3]);
  const rr = (x, y, ww, hh, r) => { c.beginPath(); c.roundRect(x, y, ww, hh, r); };
  c.fillStyle = g; rr(0, 0, w, h, b * 0.7); c.fill();
  c.fillStyle = 'rgba(27,18,48,.72)'; rr(b * 0.12, b * 0.12, w - b * 0.24, h - b * 0.24, b * 0.6); c.fill();
  c.strokeStyle = '#fff'; c.lineWidth = Math.max(1.5, b * 0.045); rr(b * 0.12, b * 0.12, w - b * 0.24, h - b * 0.24, b * 0.6); c.stroke();
  const x0 = b * 0.54, x1 = w - x0, y0 = x0, y1 = h - y0, nx = Math.round((x1 - x0) / (b * 1.18)), ny = Math.round((y1 - y0) / (b * 1.18)), pts = [];
  for (let i = 0; i < nx; i++) pts.push([x0 + (x1 - x0) * i / nx, y0]); for (let i = 0; i < ny; i++) pts.push([x1, y0 + (y1 - y0) * i / ny]);
  for (let i = 0; i < nx; i++) pts.push([x1 - (x1 - x0) * i / nx, y1]); for (let i = 0; i < ny; i++) pts.push([x0, y1 - (y1 - y0) * i / ny]);
  pts.forEach(([x, y], i) => { c.save(); c.translate(x, y); holMotif(c, hol, i, b * 0.38); c.restore(); });
  c.strokeStyle = g; c.lineWidth = b * 0.09; rr(b * 1.0, b * 1.0, w - b * 2, h - b * 2, b * 0.3); c.stroke();
}

// ---------- 寵物圖鑑：跟怪物圖鑑同一個畫面（3D 模型），沒看過的是 ??? ----------
function showPetPage() {
  bookBuilt = false;   // 下次開怪物圖鑑要重新排卡片
  $('book').classList.add('petdex');
  for (const b of document.querySelectorAll('#bookTabs button')) b.classList.toggle('on', b.dataset.w === 'pet');
  $('book').querySelector('h2').textContent = '寵物圖鑑';
  const list = $('bookList'), live = !!(window.Renderer && Renderer.book && Renderer.book.ok()), items = [];
  list.innerHTML = '';
  const add = (seen, kind, t, tag, name, desc, hol) => {
    const card = document.createElement('div'); card.className = 'card pcard' + (seen ? '' : ' unseen') + (hol ? ' limited' : ` p5t${t}`);
    const pic = document.createElement('div'); pic.className = 'stage' + (seen ? '' : ' unseen');
    if (!seen) pic.innerHTML = '<span>???</span>'; else if (live) items.push({ el: pic, kind }); else pic.innerHTML = `<span>${hol ? HOL_REWARDS[hol].icon : PET5[kind.slice(4)].icon}</span>`;
    let box = pic;
    if (hol) { box = document.createElement('div'); box.className = 'limframe'; const cv = document.createElement('canvas'); cv.width = 376; cv.height = 440; drawLimitFrame(cv, HOL_REWARDS[hol].hol); box.append(cv, pic); }
    const info = document.createElement('div');
    info.innerHTML = `<h4>${seen ? name : '???'}${tag}</h4><p>${seen ? desc : hol ? `${HOLIDAY[HOL_REWARDS[hol].hol].name}的時候才拿得到。` : '還沒看到過。白天到第五關的草原上找找看。'}</p>`;
    card.append(box, info); list.appendChild(card);
  };
  for (const a of PETS5) add(dexHas('pets', a.k), 'pet_' + a.k, a.t, petTag5(a.t), `No.${String(a.n).padStart(2, '0')} ${a.name}`, a.pow + (canRide('p5', a.k) ? `<br>🐾 可以騎${canFly('p5', a.k) ? '，還會飛' : ''}。` : ''));
  for (const r of HOL_PETS) { const R = HOL_REWARDS[r]; add(TEST_MODE || holHas(r) || dexHas('pets', 'hol:' + r), 'hpet_' + r, 0, '<span class="limtag">限定</span>', R.name, `${HOLIDAY[R.hol].icon} ${HOLIDAY[R.hol].name}限定的寵物。${R.note ? R.note + '。' : ''}<br>🐾 可以騎，還會飛。`, r); }
  if (live) Renderer.book.show(items);
  const n = list.querySelectorAll('.card:not(.unseen)').length;
  $('bookNote').textContent = `看過 ${n}／${PETS5.length + HOL_PETS.length} 種。前面 15 種住在第五關的草原上；「限定」的寵物要在那個節日才拿得到。`;
  $('bookUnseen').classList.add('hidden');
}
function openPetDex(from) { bookFrom = from; $(from).classList.add('hidden'); $('book').classList.remove('hidden'); showPetPage(); }
// ---------- 水果圖鑑：燈泡圖鑑的一頁。熱帶級以上的水果要種過才有圖案 ----------
function fruitPage(card) {
  let html = '';
  for (const f of FRUITS2) {
    const T = FARM2_TIERS[f.t], ok = f.t < 3 || dexHas('fruits', f.k);
    html += `<div class="bcardx f2dex t${f.t}${ok ? '' : ' unseen'}" style="--rc:${T.col}">${ok ? `<div class="ic">${fruitSVG2(f, '58px')}</div>` : '<div class="ic q">？</div>'}<div class="tx"><b>${f.name}</b><span>${tierTag2(f.t)}</span>` +
      `<span>種子 🪙 ${f.price}・果實 🪙 ${f.sale[0]}～${f.sale[1]}</span><span>${effTxt2(f)}・${T.grow} 秒成熟</span>${f.fx ? `<span><small>${f.fx}</small></span>` : ''}${ok ? `<span class="f2mut">${['d', 's', 'b'].map(m => `<i title="${MUT2[m].name}">${fruitSVG2(f, '30px', m)}</i>`).join('')}<small>變異：烈日 ×2、古雪 ×3、血月 ×5</small></span>` : '<span><small>種下去之後才看得到樣子。</small></span>'}</div></div>`;
  }
  return html;
}

// ---------- 7 天解鎖票（紙條 26）：在派對大廳輸入代碼，第一到第六關從現在起 7 天都能玩；可以一直輸入，每次重新從現在起算 ----------
const TIX_CODE = 'VIPXNGXX', TIX_MS = 7 * 864e5;
const tixLeft = () => (TEST_MODE ? 0 : Math.max(0, (+readProg().tix || 0) - Date.now()));
const tixOn = () => tixLeft() > 0;
const tixText = () => { const h = Math.ceil(tixLeft() / 36e5); return h > 24 ? `${Math.floor(h / 24)} 天 ${h % 24} 小時` : `${h} 小時`; };
function redeemCode(txt) {
  if (String(txt || '').replace(/\s/g, '').toUpperCase() !== TIX_CODE) return false;
  const p = readProg(); p.tix = Date.now() + TIX_MS; writeProg(p);
  return true;
}
let codeEl = null;
function openCode() {
  if (!codeEl) {
    codeEl = document.createElement('div'); codeEl.id = 'codeBox';
    codeEl.innerHTML = '<div class="cb"><h3>🎟️ 輸入代碼</h3><input id="codeIn" type="text" maxlength="16" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="代碼"><p id="codeMsg"></p><div class="btns"><button id="codeOk">兌換</button><button id="codeNo" class="ghost">關閉</button></div></div>';
    document.body.appendChild(codeEl);
    const inp = codeEl.querySelector('#codeIn');
    const go = () => {
      const ok = redeemCode(inp.value), m = codeEl.querySelector('#codeMsg');
      m.className = ok ? 'good' : 'bad';
      m.textContent = ok ? (TEST_MODE ? '測試版本來就全部解鎖了。' : `拿到 7 天解鎖票！第一到第六關都能玩（還有 ${tixText()}）`) : '這個代碼不對，再看一次。';
      Sound.play(ok ? 'cardLegend' : 'empty');
      if (ok) inp.value = '';
    };
    for (const t of ['keydown', 'keyup']) inp.addEventListener(t, e => { e.stopPropagation(); if (t === 'keydown' && e.key === 'Enter') go(); if (t === 'keydown' && e.key === 'Escape') closeCode(); });
    codeEl.querySelector('#codeOk').onclick = go; codeEl.querySelector('#codeNo').onclick = closeCode;
  }
  if (document.pointerLockElement) document.exitPointerLock();
  for (const k in keys) keys[k] = false;
  mode = 'modal'; modalRender = () => ''; modalAct = null;
  codeEl.querySelector('#codeMsg').textContent = tixOn() ? `解鎖票還有 ${tixText()}；再輸入一次會從現在重新算 7 天。` : '輸入代碼可以拿到解鎖票。';
  codeEl.querySelector('#codeMsg').className = '';
  codeEl.classList.add('on');
}
function closeCode() { codeEl.classList.remove('on'); if (mode === 'modal') { mode = 'play'; invDirty = true; } }
// 主選單上的一行：解鎖票還有多久（game.js 的 refreshTitle）
function tixTitle() {
  let el = document.getElementById('tixInfo');
  if (!el) { el = document.createElement('p'); el.id = 'tixInfo'; el.className = 'small'; $('saveInfo').after(el); }
  el.textContent = tixOn() ? `🎟️ 解鎖票：第一到第六關都能玩，還有 ${tixText()}` : '';
  el.style.display = tixOn() ? '' : 'none';
}
(() => {
  const st = document.createElement('style');
  st.textContent = `
#book.petdex #bookGrades{display:none}
#book.petdex .stage.unseen span{font-size:34px;letter-spacing:2px}
.pcard .p5tag,.pcard .limtag{margin-left:8px;vertical-align:2px}
.limtag{font-size:11px;font-weight:800;color:#1b1230;border-radius:10px;padding:2px 9px;background:linear-gradient(100deg,#E056FD,#00D2D3 55%,#FFFFFF);background-size:200% 100%;animation:limflow 3.2s linear infinite alternate}
@keyframes limflow{to{background-position:100% 0}}
.limframe{position:relative;flex:0 0 auto;width:188px;height:220px;border-radius:18px;animation:limglow 3s linear infinite}
.limframe canvas{position:absolute;inset:0;width:100%!important;height:100%!important;background:none!important;border:0!important;border-radius:18px!important}
.limframe .stage{position:absolute;left:26px;top:26px;width:calc(100% - 52px)!important;height:calc(100% - 52px)!important;border:0!important;border-radius:8px}
@keyframes limglow{0%,100%{box-shadow:0 0 14px #E056FD}33%{box-shadow:0 0 14px #00D2D3}66%{box-shadow:0 0 14px #FFFFFF}}
body.phone .limframe{width:140px;height:164px}body.phone .limframe .stage{left:20px;top:20px;width:calc(100% - 40px)!important;height:calc(100% - 40px)!important}
.pcard.p5t1{--gc:#A8E6CF}.pcard.p5t2{--gc:#00E5FF}.pcard.p5t3{--gc:#E040FB}.pcard.p5t4{--gc:#FF6E40}.pcard.p5t5{--gc:#FF1744}.pcard.p5t6{--gc:#FFFFFF}
.f2dex .f2mut{display:flex;flex-wrap:wrap;align-items:center;gap:2px}.f2dex .f2mut small{flex:1 0 100%}.f2dex .f2mut i{line-height:0}.f2dex .f2mut svg{width:30px!important;height:30px!important}
#codeBox{position:fixed;inset:0;z-index:80;background:rgba(0,0,0,.6);display:none;align-items:center;justify-content:center}#codeBox.on{display:flex}
#codeBox .cb{background:#1a1526;border:2px solid #ffd166;border-radius:16px;padding:18px 22px;color:#fff;text-align:center;width:min(360px,88vw)}
#codeBox h3{margin:0 0 12px}#codeBox input{width:100%;box-sizing:border-box;font-size:24px;letter-spacing:3px;text-align:center;text-transform:uppercase;padding:10px;border-radius:10px;border:1px solid #6a5f86;background:#0e0b16;color:#ffe9a8}
#codeBox p{min-height:1.4em;font-size:14px;margin:10px 0}#codeBox p.good{color:#9fe0a8}#codeBox p.bad{color:#ff9a9a}#codeBox .btns{display:flex;gap:10px;justify-content:center}
#tixInfo{color:#ffd166}
#savesList{max-height:56vh;overflow:auto}
`;
  document.head.appendChild(st);
})();
