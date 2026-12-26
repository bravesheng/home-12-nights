'use strict';
// ====================================================================
// 第五關的寵物（設計師第十一次紙條 14～19，手稿 docs/sketches/2026-12-13/2026-12-13.pdf 第 2 頁下半、第 3 頁上面，
// 寵物表 54300.jpg、54301.jpg）。只在第五關（isW5() 在第六關也是 true，所以一律用 petWorld5()）。
// - 草原上白天會出現動物（15 種、6 個等級，越高級越少見），不會攻擊人；跑著靠近牠會跑掉，要用走的。
// - 看著動物按 E／點互動鈕「對決」→ 對決畫面：上面一條力量條（me 對動物，兩種顏色互推），狂點螢幕（電腦按空白鍵或滑鼠）
//   把條推到底就贏；越高級力氣越大、要點越快，有倒數；一陣子沒點會出現「點擊」的圖示。
// - 贏了：裝備／賣出／收（收＝放進背包當一個物品 pet_*）；已經裝備 3 隻時是 跟換／賣出／收，跟換要選一隻換掉。
// - 3 隻一樣的（裝備的加背包裡的）可以合成 1 隻更高一級的（PETS5 的 up）。
// - 裝備著的寵物跟在你旁邊走，才有能力（07～15 照寵物表；01～06 設計師還沒給，先照名字訂小小的能力，待確認）。
// 狀態在 G.pets（pets5()）：{ eq: 裝備的（最多 3 隻，動物的 k）, wild: 草原上的動物（不存檔，每天早上重新出現）, day, fol: 跟著你的位置,
//   tpT: 傳送的冷卻, pending: 剛贏還沒決定的那一隻 }；存在第五關存檔的 w5.pets（只存 eq 和 tpT；背包裡的寵物就是物品，跟著 inv 存）。舊存檔沒有就是空的。
// 跟朋友一起玩：每個人的動物和寵物各自算、不同步（朋友看不到你的寵物，草原上的動物每台平板各自出現），客人不存檔。
// 3D（動物的模型、等級顏色的光圈、遠處的賣場大樓、透明牆）在 render3d.js 最後面「第五關的寵物」那一段，每種動物一個 build 函式。
// ====================================================================
// 六個等級：顏色、出現的權重、對決時每秒要點幾下才撐得住（越高級力氣越大）、賣多少；
// yank 是牠突然用力一扯拉回去多少、every 是平均幾秒扯一次（設計師第十二次紙條 17：拉更久、會突然扯、越高級越難）
const PET_TIERS = [null,
  { name: '普通', col: '#A8E6CF', w: 62, cps: 1.8, yank: 0.04, every: 3.6, sell: 4 },
  { name: '稀有', col: '#00E5FF', w: 24, cps: 2.8, yank: 0.055, every: 3.3, sell: 10 },
  { name: '史詩', col: '#E040FB', w: 9, cps: 3.9, yank: 0.07, every: 3, sell: 25 },
  { name: '傳說', col: '#FF6E40', w: 3.5, cps: 5, yank: 0.085, every: 2.7, sell: 60 },
  { name: '神話', col: '#FF1744', col2: '#FFD54F', w: 1.2, cps: 6, yank: 0.1, every: 2.4, sell: 150 },   // 彩色（全息極光 #FF1744 → #FFD54F）
  { name: '秘密', col: '#FFFFFF', col2: '#000000', w: 0.3, cps: 7, yank: 0.12, every: 2.1, sell: 400 },   // 黑白交錯
];
// 15 種動物。fly：飄在半空中的高度；up：3 隻合成變成哪一隻（更高一級）；pow：能力（裝備著才有效）；tbd：設計師還沒給、我們先訂的
const PETS5 = [
  { n: 1, k: 'hedgehog', name: '苔蘚刺蝟', t: 1, icon: '🦔', up: 'pangolin', tbd: 1, pow: '苔蘚療癒：每 12 秒幫你回 1 點血。' },
  { n: 2, k: 'frog', name: '泡泡青蛙', t: 1, icon: '🐸', up: 'fox', tbd: 1, pow: '泡泡推一把：對決一開始力量條就先往你這邊多一點。' },
  { n: 3, k: 'bird', name: '風鈴蒲公英雀', t: 1, icon: '🐦', fly: 1.5, up: 'bat', tbd: 1, pow: '風鈴報信：附近有稀有以上的動物時，風鈴會響。' },
  { n: 4, k: 'fox', name: '燈籠尾狐', t: 2, icon: '🦊', up: 'alpaca', tbd: 1, pow: '燈籠尾巴：尾巴會發一點光，晚上照亮你身邊。' },
  { n: 5, k: 'bat', name: '回音蝙蝠', t: 2, icon: '🦇', fly: 1.8, up: 'jellyfin', tbd: 1, pow: '回音定位：小地圖上看得到動物在哪裡（點的顏色是等級）。' },
  { n: 6, k: 'pangolin', name: '磁石穿山甲', t: 2, icon: '🧲', up: 'chameleon', tbd: 1, pow: '磁石吸金：對決贏了多吸來 2 枚硬幣。' },
  { n: 7, k: 'chameleon', name: '鏡面變色龍', t: 3, icon: '🦎', up: 'cat', pow: '幻影掩護：靠近史詩以上的動物時，牠比較不會發現你而提前逃跑。' },
  { n: 8, k: 'jellyfin', name: '浮空水母豚', t: 3, icon: '🐬', fly: 1.3, up: 'crane', pow: '氣泡多段跳：在空中可以再跳一次。' },
  { n: 9, k: 'alpaca', name: '雲朵羊駝', t: 3, icon: '🦙', up: 'rabbit', pow: '隨身牧場：背包多 4 格；賣動物有 25% 機率拿到雙倍硬幣。' },
  { n: 10, k: 'rabbit', name: '鐘錶發條兔', t: 4, icon: '🐇', up: 'turtle', pow: '極速自動連點：對決時牠在旁邊自動幫你點（每秒 4 下）。' },
  { n: 11, k: 'crane', name: '摺紙千鶴鹿', t: 4, icon: '🦌', up: 'deer', pow: '瞬移歸巢：一鍵傳送回神秘商人旁邊（60 秒一次）。' },
  { n: 12, k: 'cat', name: '霓虹幻影貓', t: 4, icon: '🐈‍⬛', up: 'deer', pow: '點擊暴擊：對決時每一下有 25% 機率算 2 下。' },
  { n: 13, k: 'turtle', name: '琉璃沙漏龜', t: 5, icon: '🐢', up: 'whale', pow: '時間凍結：對決傳說以上的動物時，倒數多 6 秒。' },
  { n: 14, k: 'deer', name: '遺忘之鹿', t: 5, icon: '🫎', up: 'whale', pow: '神獸感應：草原上出現傳說以上動物的機率變成 5 倍。' },
  { n: 15, k: 'whale', name: '星塵織夢鯨', t: 6, icon: '🐋', fly: 1.5, pow: '全能終極祝福：對決自動連點（每秒 4 下）、賣動物多 50%、在空中可以再跳一次而且慢慢飄下來（不會摔傷）。' },
];
const PET5 = Object.fromEntries(PETS5.map(a => [a.k, a]));
const PET_MAX = 3, PET_WILD_MAX = 14, PET_PUSH = 0.032, PET_SECS = 20;   // 最多裝備幾隻、草原上最多幾隻、點一下推多少、對決幾秒
const PET_BAG_BONUS = 4, PET_TP_CD = 60;
const petMax5 = () => PET_MAX + (typeof holidaySlot5 === 'function' ? holidaySlot5() : 0);   // 聖誕節的限定獎勵「寵物收養 +1」（holiday.js）
const petWorld5 = () => typeof curWorld !== 'undefined' && curWorld === 5;   // 只有第五關（第六關的 isW5() 也是 true，不能用）
const petTier5 = k => PET_TIERS[PET5[k].t];
const petTag5 = t => `<span class="p5tag t${t}">${PET_TIERS[t].name}</span>`;
// 動物的圖示：模型算繪出來的小圖（tex/pets5-icons.webp：15 隻照編號排成 5 × 3 格，tools/make-pet-icons.mjs 產生）；
// 圖還沒載入、載不到時顯示後面那個表情符號（圖載入好了 <html> 會多一個 p5img，樣式在最下面）
const petIm5 = k => { const i = PET5[k].n - 1; return `<i class="p5im" style="background-position:${(i % 5) * 25}% ${Math.floor(i / 5) * 50}%"></i><b>${PET5[k].icon}</b>`; };
const petIcon5 = (k, size = '') => `<span class="p5ic t${PET5[k].t}"${size ? ` style="font-size:${size}"` : ''}>${petIm5(k)}</span>`;
{ const im = new Image(); im.onload = () => document.documentElement.classList.add('p5img'); im.src = 'tex/pets5-icons.webp'; }

// ---------- 物品：收進背包的寵物 pet_*（載入時加進 ITEMS；選著按 Q 打開寵物選單） ----------
for (const a of PETS5) ITEMS['pet_' + a.k] = { name: a.name, kind: 'pet5', pet: a.k, icon: petIcon5(a.k), desc: `${PET_TIERS[a.t].name}的寵物。${a.pow}（裝備著才有效：選它按 Q）` };
ITEM_ORDER.push(...PETS5.map(a => 'pet_' + a.k));

// ---------- 狀態、存檔 ----------
const newPets5 = () => ({ eq: [], wild: [], day: 0, fol: [], tpT: 0, pending: null, seq: 0, spawnT: 20, air: 0, regenT: 0 });
function pets5() { return G.pets || (G.pets = newPets5()); }
function loadPets5(s) {
  const P = newPets5();
  if (s && typeof s === 'object') {
    for (const k of s.eq || []) if (PET5[k] && P.eq.length < petMax5()) P.eq.push(k);
    P.tpT = clamp(+s.tp || 0, 0, PET_TP_CD);
  }
  G.pets = P;
}
const savePets5 = () => (G.pets ? { eq: G.pets.eq.slice(), tp: Math.round(G.pets.tpT) } : undefined);
const hasPet5 = k => !!G && !!G.pets && petWorld5() && G.pets.eq.includes(k);
const petCount5 = k => pets5().eq.filter(e => e === k).length + (G.inv['pet_' + k] || 0);
const petsOwned5 = () => pets5().eq.length + PETS5.reduce((n, a) => n + (G.inv['pet_' + a.k] || 0), 0);

// ---------- 能力（game.js、world4.js、world5.js 的掛勾會問這幾個） ----------
const petBagBonus5 = () => (hasPet5('alpaca') ? PET_BAG_BONUS : 0);                       // 雲朵羊駝：背包多帶
const petAirJumps5 = () => (hasPet5('jellyfin') || hasPet5('whale') ? 1 : 0);               // 浮空水母豚、星塵織夢鯨：空中多跳一次
// tryJump 在空中時問：還能不能再跳（能就自己跳起來、回傳 true）
function petAirJump5() {
  if (!petWorld5() || !G.pets) return false;
  const P = G.pets, p = G.p;
  if (P.air >= petAirJumps5()) return false;
  P.air++;
  p.vz = (JUMP_V_WORLD[curWorld] || JUMP_V) * 0.9;
  Sound.play('jump');
  for (let i = 0; i < 8; i++) G.fx.push({ type: 'spark', x: p.x + rand(-0.3, 0.3), y: p.y + rand(-0.3, 0.3), h: p.z + 0.1, vx: rand(-0.5, 0.5), vy: rand(-0.5, 0.5), vh: rand(-0.6, 0.2), life: 0.5, max: 0.5, color: [200, 230, 255] });
  if (!G.ev.petJumpTip) { G.ev.petJumpTip = 1; toast('🫧 氣泡多段跳！在空中再按一次跳，可以多跳一次。', 'good'); }
  return true;
}
// 燈籠尾狐：尾巴發一點光（game.js 的 buildLights）
function petLights5(L) {
  if (!hasPet5('fox')) return;
  const P = G.pets, f = P.fol[P.eq.indexOf('fox')];
  if (f) L.push({ x: f.x, y: f.y, r: 3.4, tier: 0, room: ROOMS[0], f: 0.8 + 0.06 * Math.sin(G.time * 5), color: [255, 176, 96] });
}
// 回音蝙蝠：小地圖上看得到動物（world5.js 的 drawMinimap5）
function drawMinimapPets5(c) {
  if (!hasPet5('bat')) return;
  for (const a of G.pets.wild) { c.fillStyle = PET5[a.k].t === 6 ? '#ffffff' : petTier5(a.k).col; c.beginPath(); c.arc(a.x, a.y, 0.9, 0, 7); c.fill(); }
}
// 賣一隻多少：星塵織夢鯨 +50%
const petPrice5 = k => Math.round(petTier5(k).sell * (hasPet5('whale') ? 1.5 : 1));
function sellPet5(k) {
  let v = petPrice5(k), dbl = hasPet5('alpaca') && Math.random() < 0.25;   // 雲朵羊駝：25% 雙倍
  if (dbl) v *= 2;
  addCoins(v); Sound.play('pickup');
  toast(`🪙 把${PET5[k].name}賣掉了，拿到 ${v} 枚硬幣${dbl ? '（雲朵羊駝：雙倍！）' : ''}。`, 'good');
  return v;
}

// ---------- 草原上的動物 ----------
// 抽一隻：先照權重抽等級（遺忘之鹿：傳說以上 5 倍），再從那一級裡隨便挑一種
function rollPet5() {
  const boost = hasPet5('deer') ? 5 : 1, w = {};
  for (let t = 1; t <= 6; t++) w[t] = PET_TIERS[t].w * (t >= 4 ? boost : 1);
  const t = +weighted(w);
  return pick(PETS5.filter(a => a.t === t)).k;
}
function spawnPet5(k, x, y, o = {}) {
  const P = pets5(), a = { id: 'w' + (++P.seq), k, x, y, hx: x, hy: y, face: Math.random() * 6.28, st: 'idle', t: rand(0.5, 3), tx: x, ty: y, calm: 0, ...o };
  P.wild.push(a);
  return a;
}
function petSpot5(minD = 12) {
  const p = G.p;
  for (let i = 0; i < 60; i++) {
    const x = rand(3, MAP_W - 3), y = rand(3, MAP_H - 3);
    if (!walkable(x, y) || isWater5(x, y) || Math.hypot(x - p.x, y - p.y) < minD || Math.hypot(x - W5.start.x, y - W5.start.y) < 6) continue;
    return { x, y };
  }
  return null;
}
function restockPets5() {
  const P = pets5();
  P.wild = P.wild.filter(a => a.tame);
  P.day = G.day;
  while (P.wild.length < PET_WILD_MAX) { const s = petSpot5(9); if (!s) break; spawnPet5(rollPet5(), s.x, s.y); }
}
const petFree5 = (x, y) => walkable(x, y) && !isWater5(x, y);
function petStep5(a, dx, dy) {
  if (petFree5(a.x + dx, a.y + dy)) { a.x += dx; a.y += dy; return true; }
  if (petFree5(a.x + dx, a.y)) { a.x += dx; return true; }
  if (petFree5(a.x, a.y + dy)) { a.y += dy; return true; }
  return false;
}
const turnTo5 = (a, ang, k) => { let d = ang - a.face; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; a.face += d * Math.min(1, k); };
function fleePet5(a, why) {
  a.st = 'flee'; a.t = 4;
  if (why && !G.ev.petFleeTip) { G.ev.petFleeTip = 1; toast('🐾 動物被你嚇跑了！跑著靠近牠會逃走，要用走的慢慢靠近（越高級的越容易被嚇到）。', 'warn'); }
}
function wildAI5(a, dt, spd) {
  const p = G.p, A = PET5[a.k], d = Math.hypot(a.x - p.x, a.y - p.y);
  a.moving = false;
  if (a.tame) { turnTo5(a, Math.atan2(p.y - a.y, p.x - a.x), dt * 2); return; }   // 測試用（&pets）：站著不跑
  if (a.st === 'flee') {
    const ang = Math.atan2(a.y - p.y, a.x - p.x) + Math.sin(G.time * 3 + a.hx) * 0.3, sp = (A.fly ? 6 : 5.2) * dt;
    if (!petStep5(a, Math.cos(ang) * sp, Math.sin(ang) * sp)) a.t -= dt * 3;
    turnTo5(a, ang, dt * 10); a.moving = true;
    if ((a.t -= dt) <= 0) { a.st = 'idle'; a.t = rand(1, 3); a.hx = a.x; a.hy = a.y; a.calm = 2; }
    return;
  }
  a.calm = Math.max(0, a.calm - dt);
  // 靠近太快會跑掉；史詩以上的就算用走的，靠太近也有機率被發現（鏡面變色龍：比較不會）
  const alertR = 4.5 + A.t * 0.9, cham = hasPet5('chameleon') && A.t >= 3, sneak = G.p.crouch ? 0.3 : 1;
  if (d < alertR && !a.calm) {
    if (spd > 3.8) { if (cham && Math.random() < 0.5) a.calm = 3; else { fleePet5(a, true); return; } }
    else if (A.t >= 3 && spd > 0.6 && d < alertR * 0.6 && Math.random() < 0.06 * (A.t - 2) * (cham ? 0.4 : 1) * sneak * dt) { fleePet5(a, true); return; }
  }
  if (d < 3) { turnTo5(a, Math.atan2(p.y - a.y, p.x - a.x), dt * 3); return; }   // 你在旁邊：停下來看著你
  // 平常：在家附近慢慢晃
  if (a.st === 'idle') {
    if ((a.t -= dt) <= 0) { const ang = Math.random() * 6.28, r = rand(1, 3.5); a.tx = a.hx + Math.cos(ang) * r; a.ty = a.hy + Math.sin(ang) * r; a.st = 'walk'; a.t = 5; }
  } else {
    const dx = a.tx - a.x, dy = a.ty - a.y, dd = Math.hypot(dx, dy), sp = (A.fly ? 1.3 : 0.8) * dt;
    if (dd < 0.2 || (a.t -= dt) <= 0 || !petStep5(a, dx / dd * sp, dy / dd * sp)) { a.st = 'idle'; a.t = rand(1.5, 5); }
    else { turnTo5(a, Math.atan2(dy, dx), dt * 5); a.moving = true; }
  }
}
// 裝備的寵物跟在你旁邊：左前、右前、再前面一點（第一人稱才看得到牠們，在畫面的兩邊），離太遠就直接跟上來
const FOL5 = [[1.7, -1.1], [1.7, 1.1], [2.5, 0.35], [2.3, -0.5]];   // 第 4 個位置：聖誕節的「寵物收養 +1」
function followPets5(dt) {
  const P = pets5(), p = G.p;
  P.fol.length = P.eq.length;
  P.eq.forEach((k, i) => { P.fol[i] = folStep5(P.fol[i], i, p, dt); });
}
// 第 i 隻跟著 p（你，或一起玩的朋友）走一步：f 是牠現在的位置，還沒有就直接站到旁邊
function folStep5(f, i, p, dt) {
  const [fb, lr] = FOL5[i], c = Math.cos(p.face), s = Math.sin(p.face);
  const tx = p.x + c * fb - s * lr, ty = p.y + s * fb + c * lr;
  if (!f) f = { x: tx, y: ty, face: p.face, moving: false };
  const dx = tx - f.x, dy = ty - f.y, d = Math.hypot(dx, dy);
  if (d > 9) { f.x = tx; f.y = ty; }
  else if (d > 0.25) { const sp = Math.min(d, (2.2 + d * 2.2) * dt); f.x += dx / d * sp; f.y += dy / d * sp; turnTo5(f, Math.atan2(dy, dx), dt * 8); f.moving = true; }
  else { f.moving = false; turnTo5(f, p.face, dt * 2); }
  return f;
}
// ---------- 朋友看得到你的寵物（跟朋友一起玩） ----------
// 位置封包（net.js 的 myPos）的 pt 是 petCk5()：裝備的寵物照順序用逗號隔開，正在騎的那一隻留空（騎著的由 mount.js 畫）；只送有哪幾隻，
// 位置每台平板照朋友的位置和方向自己算（跟他自己畫面上站的地方一樣），不用一直送
const PET_FAR = 40;   // 朋友離這麼遠（格）就不畫他的寵物，平板比較順
const ridden5 = () => (G.mount && G.mount.src === 'p5' ? pets5().eq.indexOf(G.mount.k) : -1);
function petCk5() {
  if (!G || !G.pets || !petWorld5() || !G.pets.eq.length) return '';
  const rid = ridden5();
  return G.pets.eq.map((k, i) => (i === rid ? '' : k)).join();
}
const petLook5 = s => String(s || '').split(',').slice(0, FOL5.length).map(k => (Object.hasOwn(PET5, k) ? k : ''));   // 別人送來的：不認得的就不畫
const friendFol5 = new Map();   // 「朋友 id:第幾隻」→ 牠現在的位置
function friendPets5(dt) {
  const out = [], seen = new Set();
  if (typeof Net !== 'undefined' && Net.active) for (const f of Net.friends()) {
    if (!f.pets || !f.ingame || f.world !== curWorld || Math.hypot(f.x - G.p.x, f.y - G.p.y) > PET_FAR) continue;
    petLook5(f.pets).forEach((k, i) => {
      if (!k) return;
      const id = f.id + ':' + i, q = folStep5(friendFol5.get(id), i, f, dt);
      friendFol5.set(id, q); seen.add(id);
      out.push({ id: 'f' + id + k, k, x: q.x, y: q.y, face: q.face, moving: q.moving, mine: true, friend: f.id });   // mine：跟草原上的動物不一樣，沒有往上的光（不能對決）
    });
  }
  for (const id of friendFol5.keys()) if (!seen.has(id)) friendFol5.delete(id);
  return out;
}
// 給 3D 畫面的清單（render3d.js 的 syncPets5）：草原上的、跟著你的、跟著朋友的
function petsView5(dt = 0) {
  if (!G || !petWorld5()) return [];
  const out = friendPets5(dt), P = G.pets;
  if (!P) return out;
  const rid = ridden5();   // 正在騎的那一隻由 mount.js 畫
  for (const a of P.wild) out.push({ id: a.id, k: a.k, x: a.x, y: a.y, face: a.face, moving: a.moving, flee: a.st === 'flee' });
  P.eq.forEach((k, i) => { const f = P.fol[i]; if (f && i !== rid) out.push({ id: 'e' + i + k, k, x: f.x, y: f.y, face: f.face, moving: f.moving, mine: true }); });
  return out;
}

// ---------- 每一幀（world5.js 的 update5 會呼叫；只在第五關） ----------
function updatePets5(dt) {
  if (!petWorld5()) return;
  const P = pets5(), p = G.p;
  const spd = Math.hypot(p.x - (P.px ?? p.x), p.y - (P.py ?? p.y)) / Math.max(dt, 0.001);
  P.px = p.x; P.py = p.y;
  // 白天才有動物：每天早上重新出現，白天慢慢補；天黑就躲進霧裡
  if (G.phase === 'day') {
    if (P.day !== G.day) restockPets5();
    else if ((P.spawnT -= dt) <= 0) { P.spawnT = 25; if (P.wild.length < PET_WILD_MAX) { const s = petSpot5(16); if (s) spawnPet5(rollPet5(), s.x, s.y); } }
  } else if (P.wild.some(a => !a.tame)) {
    P.wild = P.wild.filter(a => a.tame);
    if (!G.ev.petNightTip) { G.ev.petNightTip = 1; toast('🌙 天黑了，草原上的動物都躲進霧裡了，明天早上才會再出來。'); }
  }
  for (const a of P.wild) wildAI5(a, dt, spd);
  dexWatchPets(P.wild, dt);   // 寵物圖鑑：看過了（dex.js）
  followPets5(dt);
  // 風鈴蒲公英雀：附近有稀有以上的動物，風鈴響一下（一隻只響一次）
  if (hasPet5('bird')) for (const a of P.wild) {
    if (a.rung || PET5[a.k].t < 2 || Math.hypot(a.x - p.x, a.y - p.y) > 14) continue;
    a.rung = 1; Sound.play('card');
    toast(`🎐 風鈴響了……附近有${PET_TIERS[PET5[a.k].t].name}的動物！`, 'good');
  }
  // 苔蘚刺蝟：慢慢回血
  if (hasPet5('hedgehog') && p.hp > 0 && p.hp < 100 && (P.regenT += dt) >= 12) { P.regenT = 0; p.hp = Math.min(100, p.hp + 1); }
  // 空中多跳：落地就可以再用；星塵織夢鯨：慢慢飄下來、不會摔傷
  if (!airborne(p)) P.air = 0;
  else if (hasPet5('whale') && p.vz < -1.6) { p.vz = -1.6; p.fallTop = p.z; }
  P.tpT = Math.max(0, P.tpT - dt);
  if (P.pending && mode === 'play') resolvePending5();   // 贏了沒選就關掉視窗：收進背包（放不下就賣掉）
  mallWall5(dt);
  syncPetHud5();
}

// ---------- 遠處的賣場大樓和透明牆（紙條 14）：大樓在草原北邊的霧裡（只是景），走到北邊的邊緣會被透明牆擋住 ----------
const MALL5 = { y: -34, wallY: 1 };   // 大樓的正面在地圖北邊外面 34 公尺；透明牆就是地圖北邊的邊緣
function mallWall5(dt) {
  const p = G.p, near = p.y < MALL5.wallY + 1.7;
  G.wall5 = clamp((G.wall5 || 0) + (near ? dt * 3 : -dt * 1.5), 0, 1);   // 3D：靠近時透明牆隱隱約約亮起來
  if (near && p.y < MALL5.wallY + 0.75 && !(G.ev.wall5T > G.time)) {
    G.ev.wall5T = G.time + 25;
    Sound.play('empty');
    toast('🧱 一道看不見的牆擋住了你。牆的另一邊就是無盡賣場……大得看不到邊，兩邊和樓頂都融進霧裡。回不去了。', 'warn');
  }
}

// ---------- 看著的東西（world5.js 的 addTargets5 會呼叫） ----------
function addTargetsPets5(cands) {
  if (!petWorld5()) return;
  const P = pets5(), p = G.p;
  for (const a of P.wild) {
    if (a.st === 'flee') continue;
    const d = Math.hypot(a.x - p.x, a.y - p.y), la = lookAngle(a.x, a.y), A = PET5[a.k], T = PET_TIERS[A.t];
    if (d < 2.6 && (la < 0.65 || d < 0.9)) cands.push({ d: d + la * 0.6 - 1.4, id: 'pet:' + a.id, label: `對決：${A.name}`, sub: `${T.name}・狂點螢幕把力量條推到底就贏`, hold: 0, action: () => startDuel5(a) });
    else if (d < 9 && la < 0.22) cands.push({ d: d + 2, id: 'petfar:' + a.id, label: `${A.name}（${T.name}）`, sub: '用走的慢慢靠近，跑太快牠會逃走' });
  }
  P.eq.forEach((k, i) => {
    const f = P.fol[i];
    if (!f) return;
    const d = Math.hypot(f.x - p.x, f.y - p.y), la = lookAngle(f.x, f.y);
    if (d < 1.8 && la < 0.5) cands.push({ d: d + la + 0.6, id: 'mypet:' + i, label: `你的寵物：${PET5[k].name}`, sub: PET5[k].pow, hold: 0, action: openPets5 });
  });
}

// ====================================================================
// 對決（點擊拔河）：v 是力量條（0 = 動物贏、1 = 你贏，從中間開始），點一下 +PET_PUSH，動物每秒往回拉 cps × PET_PUSH
// 時間用真的時間算（不是遊戲時間），畫面是蓋在最上面的 #duel5
// ====================================================================
let duel5 = null;
function startDuel5(a) {
  if (duel5 || !a) return;
  const A = PET5[a.k], T = PET_TIERS[A.t];
  const secs = PET_SECS + (hasPet5('turtle') && A.t >= 4 ? 6 : 0);   // 琉璃沙漏龜：對決傳說以上的動物多 6 秒
  const auto = (hasPet5('rabbit') ? 4 : 0) + (hasPet5('whale') ? 4 : 0);   // 鐘錶發條兔、星塵織夢鯨：自動連點
  duel5 = { a, k: a.k, v: hasPet5('frog') ? 0.53 : 0.45, yt: rand(1.6, 2.6), warn: 0, yk: 0, left: secs, max: secs, pull: T.cps * PET_PUSH, auto, autoAcc: 0, crit: hasPet5('cat') ? 0.25 : 0, idle: 0, grace: 1, taps: 0, done: null, last: performance.now() };
  if (document.pointerLockElement) document.exitPointerLock();
  for (const k in keys) keys[k] = false;
  mode = 'modal'; modalRender = () => ''; modalAct = null;   // 跟開著視窗一樣：遊戲先停著
  const el = duelEl5();
  el.className = 't' + A.t;
  el.querySelector('.d5an').innerHTML = petIm5(A.k);
  el.querySelector('.d5pet').innerHTML = petIm5(A.k);
  el.querySelector('.d5name').innerHTML = `${A.name} ${petTag5(A.t)}`;
  el.querySelector('.d5help').textContent = (isTouch() ? '狂點螢幕（哪裡都可以，兩隻手一起點更快）' : '狂按空白鍵或滑鼠') + '，把力量條推到最右邊就贏！' + (auto ? `（寵物每秒幫你點 ${auto} 下）` : '');
  el.querySelector('.d5result').textContent = '';
  drawDuel5();
  Sound.play('card');
  requestAnimationFrame(duelFrame5);
}
function duelFrame5(now) {
  const D = duel5;
  if (!D) return;
  if (mode !== 'modal') { closeDuel5(); return; }   // 朋友暫停、倒下之類的：對決取消，動物還在
  duelTick5(Math.min(0.1, (now - D.last) / 1000 || 0));
  D.last = now;
  if (duel5) requestAnimationFrame(duelFrame5);
}
function duelTick5(dt) {
  const D = duel5;
  if (!D || D.done) return;
  if (D.grace > 0 && !D.taps) D.grace -= dt;   // 一開始等你點第一下（最多等 1 秒）才開始拉
  else {
    D.left -= dt;
    D.v -= D.pull * dt;
    duelYank5(D, dt);
    if (D.auto) { D.autoAcc += D.auto * dt; while (D.autoAcc >= 1 && !D.done) { D.autoAcc--; duelPush5(1, true); } }
  }
  D.idle += dt;
  if (D.done) return;
  if (D.v <= 0 || D.left <= 0) { D.v = Math.max(0, D.v); endDuel5(false); return; }
  drawDuel5();
}
// 突然扯：先抖一下（0.45 秒，看得出來牠要用力了），再一口氣往回拉
function duelYank5(D, dt) {
  const T = PET_TIERS[PET5[D.k].t], el = duelEl5();
  if (D.yk > 0) { const s = Math.min(dt, D.yk); D.yk -= s; D.v -= T.yank * s / 0.28; if (D.yk <= 0) el.classList.remove('d5yank'); return; }
  if (D.warn > 0) { if ((D.warn -= dt) <= 0) { D.yk = 0.28; D.yanks = (D.yanks || 0) + 1; el.classList.remove('d5warn'); el.classList.add('d5yank'); Sound.play('thump', 0.5); } return; }
  if ((D.yt -= dt) <= 0) { D.warn = 0.45; D.yt = T.every * rand(0.6, 1.4); el.classList.add('d5warn'); }
}
function duelPush5(n, auto) {
  const D = duel5;
  D.v += PET_PUSH * n;
  if (D.v >= 1) { D.v = 1; endDuel5(true); }
}
// 點一下（螢幕、滑鼠、空白鍵都是這個）
function duelTap5() {
  const D = duel5;
  if (!D || D.done) return;
  D.taps++; D.idle = 0;
  const crit = D.crit && Math.random() < D.crit;   // 霓虹幻影貓：1 下算 2 下
  duelPush5(crit ? 2 : 1);
  const el = duelEl5();
  el.classList.remove('d5hit'); void el.offsetWidth; el.classList.add('d5hit');
  if (crit) { const c = el.querySelector('.d5crit'); c.classList.remove('show'); void c.offsetWidth; c.classList.add('show'); }
  if (D.taps % 2 === 0) Sound.play('step', 0.5);
  if (!D.done) drawDuel5();
}
function drawDuel5() {
  const D = duel5, el = duelEl5();
  el.classList.remove('hidden');
  el.querySelector('.d5fill').style.width = (D.v * 100).toFixed(1) + '%';
  el.querySelector('.d5knot').style.left = (D.v * 100).toFixed(1) + '%';
  el.querySelector('.d5time').textContent = Math.max(0, D.left).toFixed(1) + ' 秒';
  el.querySelector('.d5time').classList.toggle('low', D.left < 4);
  el.querySelector('.d5tap').classList.toggle('show', !D.done && D.idle > 0.7);   // 沒點的時候出現「點擊」的圖示
  el.querySelector('.d5stage').style.setProperty('--v', D.v.toFixed(3));
}
function endDuel5(win) {
  const D = duel5;
  if (!D || D.done) return;
  D.done = win ? 'win' : 'lose';
  drawDuel5();
  const el = duelEl5();
  el.querySelector('.d5result').textContent = win ? '贏了！' : D.left <= 0 ? '時間到……牠掙脫了' : '力氣不夠……牠掙脫了';
  el.classList.add(win ? 'd5win' : 'd5lose');
  Sound.play(win ? 'win' : 'empty');
  D.timer = setTimeout(finishDuel5, win ? 900 : 1100);
}
function closeDuel5() {
  if (duel5 && duel5.timer) clearTimeout(duel5.timer);
  duel5 = null;
  duelEl5().className = 'hidden';
}
// 對決結束：贏了跳出「裝備／賣出／收」，輸了動物跑掉
function finishDuel5() {
  const D = duel5;
  if (!D) return;
  const P = pets5(), win = D.done === 'win', a = D.a;
  closeDuel5();
  P.wild = P.wild.filter(w => w !== a);
  if (mode === 'modal') { mode = 'play'; invDirty = true; }
  if (!win) {
    puff(a.x, a.y, [230, 240, 235], 10, 0.5);
    toast(`💨 ${PET5[a.k].name}掙脫跑掉了！越高級的動物力氣越大，要點得更快。`, 'warn');
    lockPointer();
    return;
  }
  if (hasPet5('pangolin')) { addCoins(2); toast('🧲 磁石穿山甲吸來 2 枚硬幣。', 'item'); }
  openCatch5(a.k);
}
// 放棄（Esc、「放棄」鈕）：算輸
function quitDuel5() { if (duel5 && !duel5.done) { duel5.left = 0; endDuel5(false); } }
let duelDom5 = null;
function duelEl5() {
  if (duelDom5) return duelDom5;
  const el = duelDom5 = document.createElement('div');
  el.id = 'duel5'; el.className = 'hidden';
  // 小人：一個拉著繩子的人的剪影（寫實一點的輪廓，不用表情符號）
  const man = '<svg viewBox="0 0 60 100" class="d5man"><circle cx="24" cy="14" r="9"/><path d="M22 24 L34 30 L40 52 L33 54 L30 44 L28 60 L40 96 L31 98 L22 72 L14 98 L5 96 L16 60 L15 36 Z"/><path d="M30 30 L56 40 L55 46 L28 40 Z"/></svg>';
  el.innerHTML = `<div class="d5top"><div class="d5me">me</div><div class="d5bar"><div class="d5fill"></div><div class="d5knot"></div></div><div class="d5an"></div></div>
    <div class="d5info"><span class="d5name"></span><span class="d5time"></span></div>
    <div class="d5stage">${man}<div class="d5rope"></div><div class="d5pet"></div><div class="d5crit">暴擊 ×2</div><div class="d5pull">牠用力一扯！</div></div>
    <div class="d5tap"><span>👆</span><b>點擊！</b></div>
    <div class="d5result"></div>
    <div class="d5help"></div>
    <button class="d5quit ghost">放棄</button>`;
  document.body.appendChild(el);
  el.addEventListener('pointerdown', e => {
    e.preventDefault(); e.stopPropagation();
    if (e.target.closest('.d5quit')) { quitDuel5(); return; }
    duelTap5();
  });
  el.addEventListener('contextmenu', e => e.preventDefault());
  return el;
}
// 鍵盤：對決時空白鍵、Enter 是點一下，Esc 放棄（搶在 game.js 的按鍵前面）；平常 U 打開寵物選單、J 傳送回商人
addEventListener('keydown', e => {
  if (duel5) {
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.repeat) return;
    if (e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyE') duelTap5();
    else if (e.code === 'Escape') quitDuel5();
    return;
  }
  if (e.repeat || typeof G === 'undefined' || !G || mode !== 'play' || !petWorld5() || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'INPUT') return;
  if (e.code === 'KeyU') openPets5();
  else if (e.code === 'KeyJ' && hasPet5('crane')) petTeleport5();
}, true);

// ====================================================================
// 贏了之後：裝備／賣出／收；已經裝備 3 隻：跟換（選一隻換掉）／賣出／收
// ====================================================================
const petCard5 = k => { const A = PET5[k]; return `<div class="p5card t${A.t}"><div class="p5ring"></div>${petIcon5(k, '3.2em')}</div><div class="p5nm">No.${String(A.n).padStart(2, '0')} ${A.name} ${petTag5(A.t)}</div><p class="hint">${A.pow}${A.tbd ? '（暫定）' : ''}</p>`; };
function openCatch5(k) {
  const P = pets5();
  P.pending = k;
  let swap = false;
  openModal('🐾 對決贏了！', () => {
    if (!P.pending) return '';
    const full = P.eq.length >= petMax5(), fits = bagFits('pet_' + k);
    if (swap) return `<p class="hint">要換掉哪一隻？（換下來的收進背包，背包放不下就賣掉）</p><div class="p5list">` +
      P.eq.map((e, i) => `<div class="p5row t${PET5[e].t}">${petIcon5(e, '1.6em')}<div class="p5tx"><b>${PET5[e].name}</b>${petTag5(PET5[e].t)}<small>${PET5[e].pow}</small></div><button data-act="swap:${i}">換掉牠</button></div>`).join('') +
      `</div><div class="btns"><button class="ghost" data-act="back">返回</button></div>`;
    return petCard5(k) + `<div class="btns p5btns">` +
      (full ? `<button data-act="swapsel">跟換</button>` : `<button data-act="equip">裝備</button>`) +
      `<button data-act="sell">賣出 🪙${petPrice5(k)}</button><button data-act="keep" ${fits ? '' : 'disabled'}>收</button></div>` +
      `<p class="hint">${full ? `已經裝備 ${petMax5()} 隻了：「跟換」選一隻換掉。` : `裝備的寵物會跟在你旁邊（${P.eq.length}/${petMax5()}），裝備著才有能力。`}「收」是不裝備也不賣，放進背包${fits ? '' : '（背包滿了）'}。</p>`;
  }, act => {
    const [a, i] = act.split(':');
    if (a === 'swapsel') { swap = true; return; }
    if (a === 'back') { swap = false; return; }
    if (a === 'equip') { if (!equipPet5(k)) return; }
    else if (a === 'swap') swapPet5(+i, k);
    else if (a === 'sell') sellPet5(k);
    else if (a === 'keep') { if (!stashPet5(k)) return; }
    else return;
    P.pending = null;
    closeModal();
  }, '收進背包');
}
// 沒選就關掉視窗：收進背包，放不下就賣掉
function resolvePending5() {
  const P = pets5(), k = P.pending;
  if (!k) return;
  P.pending = null;
  if (!stashPet5(k)) sellPet5(k);
}
function equipPet5(k) {
  const P = pets5();
  if (P.eq.length >= petMax5()) return false;
  P.eq.push(k); Sound.play('install');
  toast(`🐾 ${PET5[k].name}跟著你了！${PET5[k].pow}`, 'good');
  return true;
}
function stashPet5(k, quiet) {
  if (!bagFits('pet_' + k)) return false;
  gainItem('pet_' + k, 1); invDirty = true;
  if (!quiet) toast(`🎒 把${PET5[k].name}收進背包了（選牠按 Q 可以裝備、賣掉或合成）。`);
  return true;
}
// 第 i 隻換成 k：換下來的收進背包，放不下就賣掉
function swapPet5(i, k) {
  const P = pets5(), old = P.eq[i];
  if (!old) return false;
  P.eq[i] = k; P.fol[i] = null;
  if (!stashPet5(old, true)) sellPet5(old);
  else toast(`🔁 ${PET5[k].name}換下了${PET5[old].name}（收進背包）。`, 'good');
  Sound.play('install');
  return true;
}
function unequipPet5(i) {
  const P = pets5(), k = P.eq[i];
  if (!k || !stashPet5(k, true)) return false;
  P.eq.splice(i, 1); P.fol.splice(i, 1);
  return true;
}
// 3 隻一樣的合成 1 隻更高一級的（先用背包裡的，不夠再用裝備著的）
function mergePet5(k) {
  const P = pets5(), A = PET5[k];
  if (!A || !A.up || petCount5(k) < 3) return null;
  let need = 3;
  const bag = Math.min(need, G.inv['pet_' + k] || 0);
  if (bag) { removeItem('pet_' + k, bag); need -= bag; }
  while (need > 0) { const i = P.eq.lastIndexOf(k); P.eq.splice(i, 1); P.fol.splice(i, 1); need--; }
  const up = A.up;
  if (P.eq.length < petMax5()) P.eq.push(up); else addItem('pet_' + up, 1);
  invDirty = true;
  Sound.play('cardLegend');
  toast(`✨ 3 隻${A.name}合成了 1 隻${PET_TIERS[PET5[up].t].name}的${PET5[up].name}！`, 'good');
  return up;
}
// 摺紙千鶴鹿：一鍵傳送回神秘商人旁邊
function petTeleport5() {
  const P = pets5(), p = G.p;
  if (!hasPet5('crane')) return false;
  if (P.tpT > 0) { toast(`🦌 摺紙千鶴鹿還要休息 ${Math.ceil(P.tpT)} 秒才能再傳送。`); return false; }
  let spot = null;
  for (let i = 0; i < 16 && !spot; i++) { const a = i * 0.9, r = 1.1 + (i >> 3) * 0.6, x = MERCHANT_POS.x + Math.cos(a) * r, y = MERCHANT_POS.y + Math.sin(a) * r; if (walkable(x, y) && !hits(x, y, PLAYER_R)) spot = { x, y }; }
  if (!spot) spot = { x: W5.start.x, y: W5.start.y };
  puff(p.x, p.y, [255, 230, 170], 12, 1);
  if (typeof ride !== 'undefined' && ride && ride.climb) letGoLadder4();
  Object.assign(p, { x: spot.x, y: spot.y, z: 0, vz: 0, pose: null, face: Math.atan2(MERCHANT_POS.y - spot.y, MERCHANT_POS.x - spot.x) });
  P.fol = []; P.px = p.x; P.py = p.y;
  P.tpT = PET_TP_CD;
  puff(p.x, p.y, [255, 230, 170], 12, 1);
  Sound.play('cardLegend');
  toast(merchantHere() ? '🦌 瞬移歸巢！摺紙千鶴鹿把你帶回神秘商人旁邊。' : '🦌 瞬移歸巢！（神秘商人白天才在，這裡是他站的地方）', 'good');
  return true;
}

// ---------- 寵物選單（U 鍵、畫面左邊的 🐾、看著自己的寵物按 E、選背包裡的寵物按 Q） ----------
function openPets5() {
  if (!petWorld5()) { toast('🐾 寵物要在第五關「世界夾層」才能裝備。'); return; }
  const P = pets5();
  let swap = null;   // 背包裡要裝備、但已經滿 3 隻：選一隻換掉
  openModal('🐾 寵物', () => {
    if (swap) return `<p class="hint">已經裝備 ${petMax5()} 隻了。${PET5[swap].name}要換掉哪一隻？</p><div class="p5list">` +
      P.eq.map((e, i) => `<div class="p5row t${PET5[e].t}">${petIcon5(e, '1.6em')}<div class="p5tx"><b>${PET5[e].name}</b>${petTag5(PET5[e].t)}<small>${PET5[e].pow}</small></div><button data-act="swap:${i}">換掉牠</button></div>`).join('') +
      `</div><div class="btns"><button class="ghost" data-act="back">返回</button></div>`;
    const eq = P.eq.map((k, i) => `<div class="p5row t${PET5[k].t}">${petIcon5(k, '1.6em')}<div class="p5tx"><b>${PET5[k].name}</b>${petTag5(PET5[k].t)}<small>${PET5[k].pow}${PET5[k].tbd ? '（暫定）' : ''}</small></div>` +
      (canRide('p5', k) ? `<button data-act="ride:${k}">${G.mount && G.mount.k === k ? '下來' : '騎'}</button>` : '') +
      `<button data-act="off:${i}" ${bagFits('pet_' + k) ? '' : 'disabled'}>收</button><button data-act="selle:${i}">賣出 🪙${petPrice5(k)}</button></div>`).join('') || '<p class="hint">還沒有裝備寵物。白天在草原上找動物，看著牠按 E「對決」。</p>';
    const bag = PETS5.filter(a => G.inv['pet_' + a.k] > 0).map(a => `<div class="p5row t${a.t}">${petIcon5(a.k, '1.6em')}<div class="p5tx"><b>${a.name} ×${G.inv['pet_' + a.k]}</b>${petTag5(a.t)}<small>${a.pow}${a.tbd ? '（暫定）' : ''}</small></div>` +
      `<button data-act="on:${a.k}">${P.eq.length >= petMax5() ? '跟換' : '裝備'}</button><button data-act="sellb:${a.k}">賣出 🪙${petPrice5(a.k)}</button></div>`).join('') || '<p class="hint">背包裡沒有寵物。</p>';
    const merge = PETS5.filter(a => a.up && petCount5(a.k) >= 3).map(a => `<div class="p5row t${PET5[a.up].t}">${petIcon5(a.k, '1.3em')}<span class="p5x">×3 →</span>${petIcon5(a.up, '1.6em')}<div class="p5tx"><b>${PET5[a.up].name}</b>${petTag5(PET5[a.up].t)}<small>3 隻${a.name}（你有 ${petCount5(a.k)} 隻）合成 1 隻</small></div><button data-act="merge:${a.k}">合成</button></div>`).join('');
    const tp = hasPet5('crane') ? `<div class="btns"><button data-act="tp" ${P.tpT > 0 ? 'disabled' : ''}>🦌 傳送回神秘商人${P.tpT > 0 ? `（${Math.ceil(P.tpT)} 秒）` : ''}</button></div>` : '';
    return `<h4 class="p5h">裝備中（${P.eq.length}/${petMax5()}）：跟在你旁邊，裝備著才有能力</h4><div class="p5list">${eq}</div>${tp}` +
      `<h4 class="p5h">背包裡的寵物</h4><div class="p5list">${bag}</div>` +
      `<h4 class="p5h">合成：3 隻一樣的變成 1 隻更高一級的</h4>${merge ? `<div class="p5list">${merge}</div>` : '<p class="hint">還沒有 3 隻一樣的（裝備的和背包裡的一起算）。越高級越難湊。</p>'}` +
      `<p class="hint">等級：${[1, 2, 3, 4, 5, 6].map(petTag5).join(' ')}</p>`;
  }, act => {
    const [a, v] = act.split(':');
    if (a === 'back') swap = null;
    else if (a === 'ride') { closeModal(); if (G.mount) mountDown(); else mountUp('p5', v); }
    else if (a === 'off') unequipPet5(+v);
    else if (a === 'selle') { const k = P.eq[+v]; if (k) { P.eq.splice(+v, 1); P.fol.splice(+v, 1); sellPet5(k); } }
    else if (a === 'sellb') { if (G.inv['pet_' + v] > 0) { removeItem('pet_' + v, 1); sellPet5(v); } }
    else if (a === 'on') { if (!(G.inv['pet_' + v] > 0)) return; if (P.eq.length >= petMax5()) swap = v; else { removeItem('pet_' + v, 1); equipPet5(v); } }
    else if (a === 'swap') { if (swap && G.inv['pet_' + swap] > 0) { removeItem('pet_' + swap, 1); swapPet5(+v, swap); } swap = null; }
    else if (a === 'merge') mergePet5(v);
    else if (a === 'tp') { closeModal(); petTeleport5(); }
  });
}
// 物品欄選著背包裡的寵物按 Q
function usePet5() { openPets5(); }

// ---------- 畫面左邊的 🐾（有寵物才出現；有摺紙千鶴鹿多一顆傳送鈕） ----------
let petHud5 = null;
function syncPetHud5() {
  const show = petWorld5() && !!G && mode === 'play' && petsOwned5() > 0;
  if (!petHud5) {
    if (!show) return;
    petHud5 = document.createElement('div'); petHud5.id = 'pets5hud';
    petHud5.innerHTML = '<button class="p5open" title="寵物（U）"></button><button class="p5tp" title="傳送回商人（J）">🦌<small>回商人</small></button>';
    document.body.appendChild(petHud5);
    petHud5.addEventListener('pointerdown', e => {
      e.stopPropagation(); e.preventDefault();
      if (!G || mode !== 'play') return;
      if (e.target.closest('.p5tp')) petTeleport5(); else if (e.target.closest('.p5open')) openPets5();
    });
  }
  petHud5.classList.toggle('hidden', !show);
  if (!show) return;
  const P = pets5(), key = P.eq.join() + '|' + hasPet5('crane') + '|' + Math.ceil(P.tpT);
  if (petHud5.dataset.k === key) return;
  petHud5.dataset.k = key;
  petHud5.querySelector('.p5open').innerHTML = `🐾<small>${P.eq.length}/${petMax5()}</small>` + P.eq.map(k => `<i class="t${PET5[k].t}">${petIm5(k)}</i>`).join('');
  const tp = petHud5.querySelector('.p5tp');
  tp.classList.toggle('hidden', !hasPet5('crane'));
  tp.classList.toggle('cd', P.tpT > 0);
  tp.querySelector('small').textContent = P.tpT > 0 ? Math.ceil(P.tpT) + ' 秒' : '回商人';
}
// 離開遊戲、換世界時把畫面收起來（game.js 的 frame 不在第五關時 update5 不會跑）
setInterval(() => {
  if (petHud5 && (typeof G === 'undefined' || !G || !petWorld5() || mode !== 'play')) petHud5.classList.add('hidden');
  if (duel5 && (typeof G === 'undefined' || !G || mode !== 'modal')) closeDuel5();
}, 500);

// ---------- 測試用：?world=5&pets 身邊馬上出現 6 隻不同等級的動物（站著不跑）；&pets=all 是 15 隻都出來 ----------
function testPets5(q) {
  const P = pets5(), all = q && q.get('pets') === 'all', st = W5.start;
  P.day = G.day;
  const list = all ? PETS5.map(a => a.k) : ['hedgehog', 'fox', 'chameleon', 'rabbit', 'turtle', 'whale'];
  list.forEach((k, i) => {
    const row = all ? Math.floor(i / 8) : 0, n = all ? (row ? 7 : 8) : 6, j = all ? i - row * 8 : i;
    const ang = -Math.PI / 2 + (j - (n - 1) / 2) * (all ? 0.36 : 0.42), r = 3.3 + row * 1.7;
    spawnPet5(k, st.x + Math.cos(ang) * r, st.y + Math.sin(ang) * r, { tame: 1 });
  });
}

// ---------- 畫面的樣式（放在這裡，不動 style.css） ----------
(() => {
  const st = document.createElement('style');
  const rainbow = 'linear-gradient(90deg,#FF1744,#FFD54F)', bw = 'repeating-linear-gradient(90deg,#000 0 10px,#fff 10px 20px)';
  st.textContent = `
.p5ic{display:inline-flex;align-items:center;justify-content:center;width:1.5em;height:1.5em;border-radius:50%;border:.14em solid #A8E6CF;background:rgba(53,61,71,.95);box-sizing:border-box;line-height:1;vertical-align:middle;font-style:normal}
.p5im{display:none}.p5im+b{font-weight:normal}
.p5img .p5im{display:block;width:100%;height:100%;border-radius:50%;background:url(tex/pets5-icons.webp) no-repeat;background-size:500% 300%;border:0!important;margin:0!important;padding:0!important;font-size:inherit!important}
.p5img .p5im+b{display:none}
.p5img .d5pet .p5im{width:1em;height:1em;border-radius:50%;box-shadow:0 0 0 .04em var(--c)}
.p5img #pets5hud i .p5im{width:1.7em;height:1.7em}
.p5ic.t2{border-color:#00E5FF}.p5ic.t3{border-color:#E040FB}.p5ic.t4{border-color:#FF6E40}
.p5ic.t5{border-color:transparent;background:linear-gradient(rgba(20,26,30,.9),rgba(20,26,30,.9)) padding-box,linear-gradient(135deg,#FF1744,#FFD54F) border-box}
.p5ic.t6{border-color:transparent;background:linear-gradient(rgba(20,26,30,.9),rgba(20,26,30,.9)) padding-box,repeating-conic-gradient(#000 0 30deg,#fff 30deg 60deg) border-box}
.p5tag{display:inline-block;padding:0 6px;border-radius:6px;font-size:.8em;color:#111;background:#A8E6CF;vertical-align:middle;margin-left:4px}
.p5tag.t2{background:#00E5FF}.p5tag.t3{background:#E040FB;color:#fff}.p5tag.t4{background:#FF6E40}
.p5tag.t5{background:${rainbow};color:#fff;text-shadow:0 0 2px #000}.p5tag.t6{background:${bw};color:#fff;text-shadow:0 0 3px #000,0 0 3px #000}
.p5list{display:flex;flex-direction:column;gap:6px;margin:4px 0 10px}
.p5row{display:flex;align-items:center;gap:10px;padding:6px 8px;border-radius:10px;background:rgba(255,255,255,.05);border:3px solid #A8E6CF}
.p5row.t2{border-color:#00E5FF}.p5row.t3{border-color:#E040FB}.p5row.t4{border-color:#FF6E40}
.p5row.t5{border-image:${rainbow} 1}.p5row.t6{border-image:${bw} 1}
.p5tx{flex:1;min-width:0;text-align:left}.p5tx small{display:block;opacity:.85}
.p5row button{min-width:4em}.p5row button:disabled{filter:grayscale(1);opacity:.45}
.p5x{opacity:.8;white-space:nowrap}
.p5h{margin:8px 0 2px;text-align:left;opacity:.8}
.p5card{position:relative;width:min(40vw,150px);height:min(40vw,150px);margin:6px auto;display:flex;align-items:center;justify-content:center;--c:#A8E6CF}
.p5card.t2{--c:#00E5FF}.p5card.t3{--c:#E040FB}.p5card.t4{--c:#FF6E40}.p5card.t5{--c:#FFD54F}.p5card.t6{--c:#fff}
.p5ring{position:absolute;inset:0;border-radius:50%;background:conic-gradient(from 0deg,transparent,var(--c),transparent 30%,var(--c) 50%,transparent 65%,var(--c) 85%,transparent);-webkit-mask:radial-gradient(circle,transparent 56%,#000 58%,#000 70%,transparent 72%);mask:radial-gradient(circle,transparent 56%,#000 58%,#000 70%,transparent 72%);animation:p5spin 2.4s linear infinite}
.p5card.t5 .p5ring{background:conic-gradient(#FF1744,#FFD54F,#FF1744,#FFD54F,#FF1744)}
.p5card.t6 .p5ring{background:repeating-conic-gradient(#000 0 20deg,#fff 20deg 40deg)}
.p5nm{font-size:1.3em;font-weight:bold;text-align:center}
.p5btns button{min-width:5.5em;font-size:1.1em}
@keyframes p5spin{to{transform:rotate(360deg)}}
#pets5hud{position:fixed;left:max(8px,env(safe-area-inset-left));top:38%;z-index:6;display:flex;flex-direction:column;gap:6px}
#pets5hud.hidden,#pets5hud .hidden{display:none}
#pets5hud button{min-width:3em;padding:5px 7px;border-radius:12px;border:2px solid rgba(255,255,255,.35);background:rgba(20,24,30,.6);color:#fff;font-size:1.1em;line-height:1.1;touch-action:manipulation}
#pets5hud small{display:block;font-size:.6em;opacity:.9}
#pets5hud i{display:block;font-style:normal;font-size:.8em;border-left:3px solid #A8E6CF;margin-top:2px;padding-left:2px}
#pets5hud i.t2{border-color:#00E5FF}#pets5hud i.t3{border-color:#E040FB}#pets5hud i.t4{border-color:#FF6E40}#pets5hud i.t5{border-color:#FFD54F}#pets5hud i.t6{border-color:#fff}
#pets5hud .cd{opacity:.5}
#duel5{position:fixed;inset:0;z-index:200;background:radial-gradient(ellipse at 50% 60%,rgba(30,40,46,.78),rgba(6,8,12,.93));color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;padding:max(14px,env(safe-area-inset-top)) 14px 14px;box-sizing:border-box;touch-action:none;user-select:none;-webkit-user-select:none;cursor:pointer;--c:#A8E6CF;--cbg:#A8E6CF}
#duel5.hidden{display:none}
#duel5.t2{--c:#00E5FF;--cbg:#00E5FF}#duel5.t3{--c:#E040FB;--cbg:#E040FB}#duel5.t4{--c:#FF6E40;--cbg:#FF6E40}
#duel5.t5{--c:#FFD54F;--cbg:${rainbow}}#duel5.t6{--c:#fff;--cbg:${bw}}
.d5top{display:flex;align-items:center;gap:10px;width:min(94vw,760px)}
.d5me,.d5an{flex:none;width:3.2em;height:3.2em;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:bold;box-sizing:border-box;background:rgba(10,12,16,.9)}
.d5me{border:4px solid #ff5a3c;color:#ffb39f;font-size:1.05em}
.d5an{border:4px solid var(--c);font-size:1.5em}
.d5bar{position:relative;flex:1;height:2em;border-radius:1em;background:var(--cbg);overflow:visible;box-shadow:0 0 0 3px rgba(255,255,255,.85),0 0 18px rgba(0,0,0,.6)}
.d5fill{position:absolute;left:0;top:0;bottom:0;width:50%;border-radius:1em 0 0 1em;background:linear-gradient(90deg,#ff8a3c,#ff3c2a)}
.d5knot{position:absolute;top:-.35em;bottom:-.35em;width:.5em;margin-left:-.25em;left:50%;border-radius:.25em;background:#fff;box-shadow:0 0 8px #fff}
.d5info{display:flex;justify-content:space-between;align-items:center;width:min(94vw,760px);margin-top:8px;font-size:1.15em}
.d5time{font-weight:bold;font-variant-numeric:tabular-nums}.d5time.low{color:#ff6a5a;animation:d5blink .5s steps(2) infinite}
.d5stage{position:relative;flex:1;width:min(94vw,760px);min-height:120px;max-height:46vh;margin-top:6px;--v:.5}
.d5man{position:absolute;bottom:6%;left:calc(8% + (var(--v) - .5) * 16%);height:70%;fill:#d8d2c8;filter:drop-shadow(0 4px 6px rgba(0,0,0,.6))}
.d5pet{position:absolute;bottom:8%;right:calc(12% - (var(--v) - .5) * 16%);font-size:min(22vh,6.5em);line-height:1;filter:drop-shadow(0 0 14px var(--c))}
.d5rope{position:absolute;bottom:42%;left:26%;right:26%;height:5px;background:repeating-linear-gradient(90deg,#c8a86a 0 8px,#8a6a3a 8px 12px);border-radius:3px;transform:translateX(calc((var(--v) - .5) * 16%))}
.d5crit{position:absolute;left:50%;top:10%;transform:translateX(-50%);font-size:1.6em;font-weight:bold;color:#ffe14a;text-shadow:0 0 8px #f60;opacity:0;pointer-events:none}
.d5crit.show{animation:d5crit .6s ease-out}
.d5pull{position:absolute;right:12%;top:2%;font-size:1.4em;font-weight:bold;color:#ff8a7a;text-shadow:0 0 8px #700;opacity:0;pointer-events:none}
#duel5.d5warn .d5pull,#duel5.d5yank .d5pull{opacity:1}
#duel5.d5warn .d5pet{animation:d5shiver .09s linear infinite}#duel5.d5yank .d5bar{box-shadow:0 0 0 3px #ff5a4a}#duel5.d5yank .d5stage{animation:d5jerk .28s ease-out}
@keyframes d5shiver{0%{margin-right:-4px}50%{margin-right:4px}100%{margin-right:-4px}}
@keyframes d5jerk{0%{transform:none}35%{transform:translateX(26px)}100%{transform:none}}
#duel5.d5hit .d5man{animation:d5tug .12s}#duel5.d5hit .d5knot{animation:d5pulse .12s}
.d5tap{position:absolute;left:50%;top:60%;transform:translate(-50%,-50%);display:none;flex-direction:column;align-items:center;pointer-events:none;text-shadow:0 2px 8px #000}
.d5tap.show{display:flex}
.d5tap span{font-size:4.5em;animation:d5finger .45s ease-in-out infinite alternate}
.d5tap b{font-size:1.7em;letter-spacing:.2em;background:rgba(0,0,0,.55);padding:2px 14px;border-radius:12px;border:2px solid #fff}
.d5result{position:absolute;left:0;right:0;top:40%;text-align:center;font-size:2.6em;font-weight:bold;text-shadow:0 0 14px #000;pointer-events:none}
#duel5.d5win .d5result{color:#ffe14a}#duel5.d5lose .d5result{color:#ff8a7a}
#duel5.d5lose .d5pet{transition:transform .9s ease-in,opacity .9s;transform:translateX(60vw);opacity:0}
.d5help{position:absolute;left:5.5em;right:5.5em;bottom:max(16px,env(safe-area-inset-bottom));text-align:center;opacity:.9}
.d5quit{position:absolute;right:max(12px,env(safe-area-inset-right));bottom:max(12px,env(safe-area-inset-bottom));min-width:4.5em}
@keyframes d5finger{from{transform:translateY(-14px) scale(1.05)}to{transform:translateY(8px) scale(.92)}}
@keyframes d5tug{50%{transform:translateX(-6px) rotate(-4deg)}}
@keyframes d5pulse{50%{transform:scaleY(1.25)}}
@keyframes d5blink{50%{opacity:.4}}
@keyframes d5crit{0%{opacity:1;transform:translate(-50%,10px) scale(.6)}100%{opacity:0;transform:translate(-50%,-40px) scale(1.3)}}
`;
  document.head.appendChild(st);
})();
