'use strict';
// ====================================================================
// 節日限定（設計師第十一次紙條 36，手稿 docs/sketches/2026-12-13/2026-12-13.pdf 第 4 頁）。所有關卡都有。
// 照平板的日期（月／日，每年都算）決定現在是哪個節日（holidayNow）；網址加 &holiday=xmas（newyear、white、fool、kids、dragon、moon、
// halloween、xmas、none）強制某個節日。自動試玩（navigator.webdriver）不看日期，只看參數，別的情境才不會跟著日期變。
// 每個節日三樣：
//   地圖變化：起點附近一塊「節日廣場」（大的擺設、節日的 NPC）加散在地圖上的擺設（HOL_DEF[id].build 排位置；3D 在 render3d.js 最後面「節日限定」）
//   活動：地圖上每天重新出現的收集物（走過去就撿）→ 換成這個節日的「代幣」（雪花、福氣、心意……記在進度裡，不佔背包），
//         跟節日的 NPC 換限定獎勵、硬幣、經驗；另外每個節日有自己的玩法（年獸、撈魚、打南瓜、笑鵝、蓋城堡、六色月餅、禮物盒）
//   限定獎勵：外觀（wear，戴在朋友看得到的人物上）、特效（fx）、節日寵物（pet，所有關卡都跟著你，不佔第五關的 3 隻）、
//         聖誕的「寵物收養 +1」（第五關可以裝備 4 隻：pets5.js 的 petMax5 問 holidaySlot5）。「🎁 節日」（主選單、暫停畫面、遊戲中按 J 或點右邊的節日牌）選要用哪個。
// 進度存在 home99_progress_v1 的 hol：{ n: 各節日的代幣, got: 拿到的獎勵, wear, fx, pet, kids: 城堡蓋了幾塊, moon: 六色月餅各幾個, sets: 餵過幾組 }
//   （舊進度沒有就是空的；測試版和試玩的一局不寫 localStorage，只記在記憶體裡）。
// 這一局今天撿過哪些、開過幾個禮物盒存在存檔的 hol（game.js 的 saveGame／loadGame；舊存檔沒有就是今天的重新出現）。
// 狀態在 G.hol（holState()）。跟朋友一起玩：擺設和收集物的位置大家一樣（照世界和天數算的亂數），但各撿各的、年獸和笑鵝各自算（不同步）；
//   朋友看得到你的外觀、特效和節日寵物（net.js 的位置封包多一個 ck）。
// 別的檔案只有掛勾：game.js 的 update（updateHoliday）、getTarget（addTargetsHoliday）、buildLights（holidayLights）、平底鍋／彈珠／鞭炮
//   （holidaySwing／holidayShot／holidayBlast）、openChest（holidayChest）、存檔；world3.js 的 openChest3；net.js 的 myPos；pets5.js 的 petMax5。
// ====================================================================
const HOLIDAYS = [
  { id: 'newyear', name: '新年', icon: '🧧', from: [2, 1], to: [2, 20], tok: '福氣', tico: '🧧' },
  { id: 'white', name: '白色情人節', icon: '💝', from: [3, 1], to: [3, 20], tok: '心意', tico: '💝' },
  { id: 'fool', name: '愚人節', icon: '🤡', from: [4, 1], to: [4, 20], tok: '鵝毛', tico: '🪶', show: '4/1、4/8～4/20' },
  // 兒童節：手稿寫 3/25～3/14，當成 3/25～4/14；跟愚人節重疊的那兩個星期這樣分：4/1 當天是愚人節、4/2～4/7 是兒童節（4/4 兒童節當天）、4/8 以後是愚人節（holidayByDate；待設計師確認）
  { id: 'kids', name: '兒童節', icon: '🧸', from: [3, 25], to: [4, 14], tok: '積木', tico: '🧱', show: '3/25～3/31、4/2～4/7' },
  { id: 'dragon', name: '端午節', icon: '🐉', from: [6, 1], to: [7, 1], tok: '魚', tico: '🐟' },
  { id: 'moon', name: '中秋節', icon: '🥮', from: [9, 1], to: [10, 1], tok: '月餅', tico: '🥮' },
  { id: 'halloween', name: '萬聖節', icon: '🎃', from: [10, 1], to: [10, 31], tok: '糖果', tico: '🍬', show: '10/2～10/31' },   // 10/1 那天算中秋節
  { id: 'xmas', name: '聖誕節', icon: '🎄', from: [12, 10], to: [12, 30], tok: '雪花', tico: '❄️' },
];
const HOLIDAY = Object.fromEntries(HOLIDAYS.map(h => [h.id, h]));
// 限定獎勵。type：wear 外觀、fx 特效、pet 節日寵物、perk 能力
const HOL_REWARDS = {
  tang: { type: 'wear', hol: 'newyear', name: '新年紅帽和圍巾', icon: '🧣' },
  gold: { type: 'fx', hol: 'newyear', name: '金色發光', icon: '✨' },
  lion: { type: 'pet', hol: 'newyear', name: '舞獅', icon: '🦁', note: '年獸怕牠：要打的下數少三成' },
  cupid: { type: 'wear', hol: 'white', name: '丘比特的翅膀和弓', icon: '🏹' },
  heart: { type: 'fx', hol: 'white', name: '愛心腳印', icon: '💗' },
  qmark: { type: 'wear', hol: 'fool', name: '問號頭套', icon: '❓' },
  prank: { type: 'fx', hol: 'fool', name: '惡搞版寵物特效', icon: '🤡', note: '你的寵物頭上頂著問號、冒彩色的煙' },
  copter: { type: 'wear', hol: 'kids', name: '竹蜻蜓頭飾', icon: '🎋' },
  blockman: { type: 'fx', hol: 'kids', name: '積木方塊人', icon: '🧱', note: '朋友看到你的人物變成積木拼的' },
  robot: { type: 'pet', hol: 'kids', name: '發條機器人', icon: '🤖' },
  mask: { type: 'wear', hol: 'dragon', name: '祭典面具', icon: '🎭' },
  straw: { type: 'wear', hol: 'dragon', name: '草帽', icon: '👒' },
  fish: { type: 'pet', hol: 'dragon', name: '魚', icon: '🐟', note: '飄在你旁邊游' },
  moonrabbit: { type: 'pet', hol: 'moon', name: '月神兔', icon: '🐇' },
  halo: { type: 'fx', hol: 'moon', name: '月亮光環', icon: '🌙' },
  pumpkin: { type: 'wear', hol: 'halloween', name: '南瓜頭', icon: '🎃' },
  ghost: { type: 'pet', hol: 'halloween', name: '幽靈', icon: '👻' },
  santa: { type: 'wear', hol: 'xmas', name: '聖誕帽', icon: '🎅' },
  snow: { type: 'fx', hol: 'xmas', name: '雪花腳印', icon: '❄️' },
  deer: { type: 'pet', hol: 'xmas', name: '馴鹿', icon: '🦌' },
  slot4: { type: 'perk', hol: 'xmas', name: '寵物收養 +1', icon: '🐾', note: '第五關可以裝備 4 隻寵物' },
};
const HOL_TYPE_NAME = { wear: '外觀', fx: '特效', pet: '節日寵物', perk: '能力' };
const HOL_Q = new URLSearchParams(location.search);
const HOL_AUTO = !!navigator.webdriver;   // 自動試玩：不看日期
const HOL_CONV = { n: 5, coins: 15, xp: 50 };   // 多的代幣：5 個換 15 枚硬幣或 50 經驗
const HOL_FISH = [null,   // 端午撈魚：6 個 LV（越高越小、游越快、越少見）
  { name: '小溪魚', w: 40, coins: 1, xp: 3, col: '#9fb6c4' }, { name: '鯽魚', w: 25, coins: 2, xp: 6, col: '#c9c2a0' }, { name: '草魚', w: 15, coins: 4, xp: 10, col: '#8fbf7a' },
  { name: '鯉魚', w: 10, coins: 7, xp: 16, col: '#e0903a' }, { name: '錦鯉', w: 7, coins: 12, xp: 26, col: '#f2553a' }, { name: '金龍魚', w: 3, coins: 20, xp: 40, col: '#ffd23a' }];
const HOL_FISH_SECS = 30, HOL_FISH_TRIES = 2;
const MOON_COLS = ['紅', '橙', '黃', '綠', '藍', '紫'], MOON_HEX = ['#e2483a', '#f08a2c', '#f2cf3a', '#5bb85a', '#3f86e0', '#9a55d8'];
const KIDS_NEED = 12;

// ---------- 現在是哪個節日 ----------
const holMD = (m, d) => m * 100 + d;
function holidayByDate(date = new Date()) {
  const v = holMD(date.getMonth() + 1, date.getDate());
  if (v >= 402 && v <= 407) return HOLIDAY.kids;   // 4/2～4/7 算兒童節，重疊的其他日子算愚人節（清單裡排前面的先）
  return HOLIDAYS.find(h => v >= holMD(...h.from) && v <= holMD(...h.to)) || null;
}
let holForced = HOL_Q.has('holiday') ? HOL_Q.get('holiday') : null;   // 自動試玩也可以用 holidayForce() 換
function holidayForce(id) { holForced = id; if (typeof G !== 'undefined' && G) G.hol = null; syncHolTitle(); }
function holidayNow() {
  if (typeof curWorld !== 'undefined' && curWorld === 0) return null;   // 派對大廳沒有節日活動
  if (holForced !== null) return HOLIDAY[holForced] || null;
  return HOL_AUTO ? null : holidayByDate();
}
const holDates = h => h.show || `${h.from[0]}/${h.from[1]}～${h.to[0]}/${h.to[1]}`;

// ---------- 進度（代幣、獎勵、現在用的外觀） ----------
let holCache = null;
function holProg() {
  if (holCache) return holCache;
  const h = (typeof readProg === 'function' && readProg().hol) || {}, o = { n: {}, got: {}, wear: '', fx: '', pet: '', kids: 0, moon: [0, 0, 0, 0, 0, 0], sets: 0 };
  for (const d of HOLIDAYS) o.n[d.id] = Math.max(0, Math.floor(+(h.n || {})[d.id]) || 0);
  for (const k in HOL_REWARDS) if (h.got && h.got[k]) o.got[k] = 1;
  for (const t of ['wear', 'fx', 'pet']) if (HOL_REWARDS[h[t]] && HOL_REWARDS[h[t]].type === t && o.got[h[t]]) o[t] = h[t];
  o.kids = Math.max(0, Math.floor(+h.kids) || 0); o.sets = Math.max(0, Math.floor(+h.sets) || 0);
  if (Array.isArray(h.moon)) o.moon = o.moon.map((v, i) => Math.max(0, Math.floor(+h.moon[i]) || 0));
  return (holCache = o);
}
function saveHol() { const p = readProg(); p.hol = holProg(); writeProg(p); syncHolHud(true); }
const holTokens = (id = (holidayNow() || {}).id) => (id ? holProg().n[id] || 0 : 0);
function holAddTok(n, id = holidayNow().id) { const P = holProg(); P.n[id] = Math.max(0, (P.n[id] || 0) + n); saveHol(); }
const holHas = r => !!holProg().got[r];
function holUnlock(r) {
  const R = HOL_REWARDS[r], P = holProg();
  if (!R || P.got[r]) return false;
  P.got[r] = 1;
  if (R.type !== 'perk' && !P[R.type]) P[R.type] = r;   // 第一個拿到的直接用上
  saveHol();
  toast(`🎁 拿到限定獎勵：${R.icon} ${R.name}（${HOL_TYPE_NAME[R.type]}）！按 J 或點「節日」可以換`, 'good');
  Sound.play('cardEpic');
  dexLimited(r);   // 限定的有比較多經驗、寵物圖鑑（dex.js）
  return true;
}
const holidaySlot5 = () => (holHas('slot4') ? 1 : 0);   // 聖誕的「寵物收養 +1」（pets5.js 的 petMax5）
// 朋友看得到的外觀：「外觀|特效|寵物|騎著或帶著的寵物」（net.js 的 myPos 送出去，render3d.js 的朋友那一段用 holidayLook 解開；第四段是 mount.js 的 mountCk）
const holidayCk = () => { const P = holProg(), m = mountCk(); return (P.wear || P.fx || P.pet || m) ? `${P.wear}|${P.fx}|${P.pet}${m ? '|' + m : ''}` : ''; };
function holidayLook(ck) {
  const a = String(ck || '').split('|'), ok = (v, t) => (HOL_REWARDS[v] && HOL_REWARDS[v].type === t ? v : '');
  return { wear: ok(a[0], 'wear'), fx: ok(a[1], 'fx'), pet: ok(a[2], 'pet'), m: mountLook(a[3]) };
}

// ---------- 排位置（照世界、節日、天數算的亂數：同一個房間的人算出來一樣） ----------
function holRng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const holAnchor = () => (curWorld === 6 ? W6.start : curWorld === 5 ? W5.start : curWorld === 4 ? W4.start : curWorld === 3 ? W3.start : { x: 19.5, y: 23 });
const holBig = () => [1, 1, 1, 1, 2.2, 3.2, 3.2][curWorld] || 1;   // 大的擺設放多大：家裡和列車有天花板，賣場和戶外可以很大
function holFree(x, y) {
  const tx = Math.floor(x), ty = Math.floor(y);
  if (!walkable(x, y) || floorH(x, y) !== 0 || doorGrid[ty][tx]) return false;
  if (curWorld >= 5 && OMAP().water.has(tx + ',' + ty)) return false;
  return true;
}
function holClear(x, y, c) { for (let dy = -c; dy <= c; dy++) for (let dx = -c; dx <= c; dx++) if (!holFree(x + dx, y + dy)) return false; return true; }
// 在 (ax, ay) 附近 rMin～rMax 找一格空地（周圍 c 格也是空的、離 taken 裡的點至少 gap）
function holSpot(rng, ax, ay, rMin, rMax, c = 0, taken = [], gap = 1.2) {
  for (let i = 0; i < 240; i++) {
    const a = rng() * Math.PI * 2, r = rMin + rng() * (rMax - rMin);
    const x = Math.floor(ax + Math.cos(a) * r) + 0.5, y = Math.floor(ay + Math.sin(a) * r * (curWorld === 3 ? 0.35 : 1)) + 0.5;   // 列車是長條的
    if (!holClear(x, y, c) || taken.some(t => Math.hypot(t.x - x, t.y - y) < gap)) continue;
    return { x, y };
  }
  return null;
}
function holProp(H, k, x, y, o = {}) { const p = { k, x, y, a: 0, s: 1, ...o }; H.props.push(p); H.taken.push(p); return p; }
function holScatter(H, rng, k, n, o = {}) {
  const a = holAnchor(), R = o.R || (curWorld >= 4 ? 24 : 30);
  for (let i = 0; i < n; i++) {
    const s = holSpot(rng, a.x, a.y, o.rMin || 2.5, R, 0, H.taken, o.gap || 1.5);
    if (!s) continue;
    const it = { id: k + i, k, x: s.x, y: s.y, a: 0, s: 1, ...(o.each ? o.each(i) : {}) };
    (o.prop ? H.props : H.items).push(it); H.taken.push(it);
  }
}
// 節日廣場：起點附近一塊空地（放大的擺設），旁邊再找一格站 NPC
function holPlaza(H, rng, c) {
  const a = holAnchor();
  let s = null;
  for (const cc of [c, 1, 0]) { s = holSpot(rng, a.x, a.y, 2.5 + cc, curWorld >= 4 ? 9 + cc * 2 : 12, cc, H.taken, 2); if (s) break; }
  return s || { x: a.x + 1.5, y: a.y };
}
function holNpc(H, rng, k, name, label, near, rMin = 1.3, rMax = 3) {
  const s = holSpot(rng, near.x, near.y, rMin, rMax, 0, H.taken, 1) || holSpot(rng, near.x, near.y, 1, 6, 0, H.taken, 0.8) || { x: near.x + 1, y: near.y };
  const a = holAnchor();
  return (H.npc = holProp(H, k, s.x, s.y, { npc: 1, name, label, a: Math.atan2(a.y - s.y, a.x - s.x) }));
}

// ---------- 每個節日：地圖怎麼排（build）、NPC 的店（shop：獎勵和要幾個代幣） ----------
const HOL_DEF = {
  // 新年：財神桌、紅燈籠、門上掛春聯；地上的錢和金元寶；晚上放 20 秒煙火、年獸出來
  newyear: {
    shop: [['tang', 6], ['gold', 12], ['lion', 20]],
    build(H, rng, day) {
      const pl = holPlaza(H, rng, 1);
      H.npc = holProp(H, 'altar', pl.x, pl.y, { npc: 1, name: '財神桌', label: '財神桌：用福氣換獎勵', r: 0.6 });
      holScatter(H, rng, 'lantern', 8, { prop: 1, R: 14, rMin: 2 });
      let n = 0;
      for (const d of DOORS) {   // 春聯：貼在門的兩邊（a：門朝哪個方向開）
        if (n >= 14) break;
        if (Math.hypot(d.x - pl.x, d.y - pl.y) > 40) continue;
        holProp(H, 'couplet', d.x + 0.5, d.y + 0.5, { a: isWall(d.x - 1, d.y) && isWall(d.x + 1, d.y) ? 0 : Math.PI / 2, door: 1 }); n++;
      }
      holScatter(H, day, 'coin', 10);
      holScatter(H, day, 'ingot', 5);
    },
  },
  // 白色情人節：丘比特雕像、愛心氣球、飄花瓣；找巧克力和愛心
  white: {
    shop: [['heart', 10], ['cupid', 18]],
    build(H, rng, day) {
      const pl = holPlaza(H, rng, 1);
      H.npc = holProp(H, 'cupid', pl.x, pl.y, { npc: 1, name: '丘比特雕像', label: '丘比特雕像：送出心意', r: 0.55 });
      holScatter(H, rng, 'balloon', 9, { prop: 1, R: 16, rMin: 2 });
      holScatter(H, day, 'choco', 8);
      holScatter(H, day, 'heart', 6);
      H.particles = 'petal';
    },
  },
  // 愚人節：大家的頭變大、笑鵝到處跑（抓到拔一根鵝毛）、寶箱可能是空的；小丑箱換獎勵
  fool: {
    shop: [['qmark', 8], ['prank', 14]],
    build(H, rng) {
      const pl = holPlaza(H, rng, 0);
      H.npc = holProp(H, 'jester', pl.x, pl.y, { npc: 1, name: '小丑箱', label: '小丑箱：用鵝毛換獎勵', r: 0.5 });
      H.bigHead = true;
      for (let i = 0; i < 4; i++) { const s = holSpot(rng, pl.x, pl.y, 3, 16, 0, H.taken, 3); if (s) H.ents.push({ id: 'goose' + i, k: 'goose', x: s.x, y: s.y, face: rng() * 6.28, t: rng() * 3, cd: 0, tx: s.x, ty: s.y }); }
    },
  },
  // 兒童節：積木城堡（找積木交給小孩，蓋到 12 塊完成）、扭蛋機和沐浴球機變巨大、有水的地方有大黃鴨
  kids: {
    shop: [],
    build(H, rng, day) {
      const pl = holPlaza(H, rng, 1), big = holBig();
      holProp(H, 'castle', pl.x, pl.y, { s: big, r: 0.9 * Math.min(big, 2), stage: Math.min(KIDS_NEED, holProg().kids) });
      holNpc(H, rng, 'kid', '小孩', '小孩：把積木交給他蓋城堡', pl, 1.6 + big * 0.5, 3 + big);
      H.giant = true;
      for (const d of holWater()) holProp(H, 'duck', d.x, d.y, d);
      holScatter(H, day, 'brick', 10, { each: i => ({ c: i % 6 }) });
    },
  },
  // 端午節：大龍舟（第五關停在池塘裡）、彩旗；在龍舟旁邊限時撈魚
  dragon: {
    shop: [['mask', 10], ['straw', 18], ['fish', 30]],
    build(H, rng) {
      let pl = holPlaza(H, rng, 2), z = 0;
      const s = [1, 0.3, 0.3, 0.3, 1, 1, 1][curWorld];
      if (curWorld === 5) {   // 最近的池塘
        const a = holAnchor(), pd = W5MAP.ponds.slice().sort((p, q) => Math.hypot(p[0] - a.x, p[1] - a.y) - Math.hypot(q[0] - a.x, q[1] - a.y))[0];
        if (pd) { pl = { x: pd[0], y: pd[1] }; z = W5MAP.surf; }
      }
      H.npc = holProp(H, 'dragonboat', pl.x, pl.y, { npc: 1, name: '龍舟', label: '龍舟：撈魚、用魚換獎勵', s, z, reach: 1.6 + 3.2 * s, r: z ? 0 : 0.5 + s * 0.7, a: rng() * 6.28 });
      holScatter(H, rng, 'flag', 8, { prop: 1, R: 14, rMin: 2 });
    },
  },
  // 中秋節：桂花樹、兔子、月亮變大；找六色月餅餵月神兔
  moon: {
    shop: [],
    build(H, rng, day) {
      const pl = holPlaza(H, rng, 1), big = Math.min(2, holBig());
      holProp(H, 'osmanthus', pl.x, pl.y, { s: big, r: 0.35 });
      holNpc(H, rng, 'moonrabbit', '月神兔', '月神兔：餵月餅', pl, 1.2, 2.6);
      holScatter(H, rng, 'osmanthus', 3, { prop: 1, R: 16, rMin: 5, gap: 4, each: () => ({ s: big * 0.8 }) });
      holScatter(H, rng, 'bunny', 5, { prop: 1, R: 12, rMin: 2, each: () => ({ a: rng() * 6.28 }) });
      H.moon = 2.2;
      holScatter(H, day, 'mooncake', 8, { each: i => ({ c: i < 6 ? i : Math.floor(day() * 6) }) });
    },
  },
  // 萬聖節：南瓜（打碎拿糖果和道具）、墓碑；稻草人換獎勵
  halloween: {
    shop: [['pumpkin', 10], ['ghost', 20]],
    build(H, rng, day) {
      const pl = holPlaza(H, rng, 0);
      H.npc = holProp(H, 'scarecrow', pl.x, pl.y, { npc: 1, name: '稻草人', label: '稻草人：用糖果換獎勵', r: 0.4 });
      holScatter(H, rng, 'tomb', 7, { prop: 1, R: 18, rMin: 2.5, each: () => ({ a: (rng() - 0.5) * 0.6 }) });
      holScatter(H, day, 'pumpkin', 10, { each: () => ({ smash: 1, hold: 0.8, verb: '打碎南瓜', a: day() * 6.28, s: 0.8 + day() * 0.5 }) });
    },
  },
  // 聖誕節：巨大的聖誕樹、樹下的禮物盒（每天 3 個可以開）、飄雪；收集雪花跟聖誕老人換獎勵
  xmas: {
    shop: [['santa', 8], ['snow', 15], ['deer', 25], ['slot4', 40]],
    build(H, rng, day) {
      const big = holBig(), pl = holPlaza(H, rng, big > 3 ? 4 : big > 1 ? 2 : 1);
      holProp(H, 'xtree', pl.x, pl.y, { s: big, r: 0.45 + big * 0.25 });
      for (let i = 0; i < 6; i++) {   // 樹下一圈禮物盒：前 3 個今天可以開
        const a = i / 6 * Math.PI * 2 + 0.4, d = 0.95 + big * 0.42, x = pl.x + Math.cos(a) * d, y = pl.y + Math.sin(a) * d;
        if (!walkable(x, y)) continue;
        if (i % 2 === 0) H.items.push({ id: 'box' + i, k: 'giftbox', x, y, c: i, a, hold: 0.6, verb: '打開禮物盒' });
        else H.props.push({ k: 'giftbox', x, y, c: i, a, s: 1 });
      }
      holNpc(H, rng, 'santa', '聖誕老人', '聖誕老人：用雪花換獎勵', pl, 1.9 + big * 0.5, 3.2 + big);
      holScatter(H, day, 'snow', 14);
      H.particles = 'snow';
    },
  },
};
// 有水的地方（大黃鴨）：第一世界的浴缸、第二世界的噴水池和池塘、第四世界樣品間的浴缸、第五關的池塘
function holWater() {
  const out = [];
  for (const f of FURN) {
    if (f.type === 'bathtub' && curWorld === 1) out.push({ x: f.x + f.w / 2, y: f.y + f.h / 2, s: 0.55, z: 0.42 });
    else if (f.type === 'fountain' || (f.type === 'bathtub' && curWorld === 2)) out.push({ x: f.x + f.w / 2 + 0.9, y: f.y + f.h / 2 + 0.4, s: 0.7, z: 0.45 });
    else if (f.type === 'bathtub4' && out.length < 3) out.push({ x: f.x + f.w / 2, y: f.y + f.h / 2, s: 0.5, z: 0.45 });
  }
  if (curWorld === 2 && typeof GARDEN_W2 !== 'undefined' && GARDEN_W2.pond) { const p = GARDEN_W2.pond; out.push({ x: p.x + p.w / 2, y: p.y + p.h / 2, s: 1.3, z: 0.02 }); }
  if (curWorld === 5) for (const [px, py] of W5MAP.ponds) out.push({ x: px, y: py, s: 2.6, z: W5MAP.surf });
  return out;
}

// ---------- 這一局今天的狀態 ----------
function holBuild() {
  const hd = holidayNow();
  const H = G.hol = { id: hd ? hd.id : '', world: curWorld, day: G.day, phase: G.phase, props: [], items: [], ents: [], taken: [], got: new Set(), npc: null, fish: 0, nianDone: 0, nian: null,
    fireT: 0, fireN: 0, trail: [], trailD: 0, pet: null, hudT: 0, rev: 0, particles: null, moon: 1, bigHead: false, giant: false };
  if (!hd) return H;
  const hi = HOLIDAYS.indexOf(hd) + 1;
  try { HOL_DEF[hd.id].build(H, holRng(curWorld * 1009 + hi * 31), holRng(curWorld * 1009 + hi * 31 + G.day * 7919)); } catch (e) { console.error('節日的擺設排不出來：', e); }
  const s = G.holSave;   // 讀檔：今天撿過的不要再出現
  if (s && s.id === H.id && s.d === G.day) { for (const id of s.got || []) H.got.add(id); H.fish = s.fish | 0; H.nianDone = s.nian ? 1 : 0; }
  G.holSave = null;
  H.items = H.items.filter(it => !H.got.has(it.id));
  return H;
}
function holState() {
  const hd = holidayNow(), H = G.hol;
  if (H && H.world === curWorld && H.day === G.day && H.id === (hd ? hd.id : '')) return H;
  return holBuild();
}
const saveHoliday = () => (G.hol && G.hol.id ? { id: G.hol.id, d: G.hol.day, got: [...G.hol.got], fish: G.hol.fish, nian: G.hol.nianDone } : undefined);

// ---------- 拿到東西 ----------
// 節日的小禮物：一樣實用的小東西（第六關只能出現設計師訂的東西，所以第六關給硬幣）
function holGift() {
  const pool = curWorld === 6 ? [] : curWorld >= 4 ? ['bandage', 'battery', 'chocolate', 'cocoa', 'marble'] : ['bandage', 'battery', 'chocolate', 'snack', 'cocoa', 'marble', 'candle', 'firecracker'];
  const id = pool.length ? pick(pool) : null;
  if (id && ITEMS[id] && (typeof bagFits !== 'function' || bagFits(id))) { const n = id === 'marble' ? 5 : 1; addItem(id, n); return `${ITEMS[id].icon} ${itemName(id)}${n > 1 ? ' ×' + n : ''}`; }
  const c = randi(4, 8); addCoins(c); return `🪙 ${c} 枚硬幣`;
}
const holSpark = (x, y, col, n = 8, h = 0.6) => { for (let i = 0; i < n; i++) G.fx.push({ type: 'spark', x: x + rand(-0.15, 0.15), y: y + rand(-0.15, 0.15), h: h + rand(-0.2, 0.3), vx: rand(-0.9, 0.9), vy: rand(-0.9, 0.9), vh: rand(0.2, 1.4), life: rand(0.3, 0.7), max: 0.7, color: col }); };
function holTake(it) {
  const H = G.hol, hd = HOLIDAY[H.id];
  H.got.add(it.id); H.items = H.items.filter(x => x !== it);
  const P = holProg();
  switch (it.k) {
    case 'coin': { const c = randi(1, 3); addCoins(c); toast(`🪙 撿到 ${c} 枚硬幣`, 'item'); holSpark(it.x, it.y, [255, 215, 90]); break; }
    case 'ingot': addCoins(5); holAddTok(1); toast(`🥇 撿到金元寶：🪙 +5、🧧 福氣 +1（現在 ${holTokens()}）`, 'item'); holSpark(it.x, it.y, [255, 205, 60], 14); break;
    case 'mooncake': P.moon[it.c]++; holAddTok(1); toast(`🥮 撿到${MOON_COLS[it.c]}色月餅（六色：${P.moon.join('／')}）`, 'item'); holSpark(it.x, it.y, [240, 200, 120]); break;
    case 'giftbox': { const n = randi(1, 2), g = holGift(); holAddTok(n); toast(`🎁 禮物盒裡有 ${g}，還有 ❄️ 雪花 +${n}`, 'good'); holSpark(it.x, it.y, [255, 80, 80], 14); Sound.play('chestOpen'); return; }
    case 'pumpkin': holSmash(it); return;
    default: holAddTok(1); toast(`${hd.tico} ${it.k === 'choco' ? '撿到巧克力' : it.k === 'heart' ? '撿到愛心' : '撿到' + hd.tok}（現在 ${holTokens()}）`, 'item'); holSpark(it.x, it.y, it.k === 'snow' ? [210, 235, 255] : [255, 150, 190]);
  }
  Sound.play('pickup');
}
// 打碎南瓜：糖果，有時候還有道具或硬幣
function holSmash(it) {
  const H = G.hol;
  if (!H.items.includes(it)) return;
  H.got.add(it.id); H.items = H.items.filter(x => x !== it);
  const n = randi(1, 2), extra = Math.random() < 0.4 ? holGift() : Math.random() < 0.5 ? (addCoins(2), '🪙 2 枚硬幣') : '';
  holAddTok(n);
  toast(`🎃 南瓜碎了！🍬 糖果 +${n}${extra ? '，裡面還有 ' + extra : ''}`, 'good');
  for (let i = 0; i < 16; i++) G.fx.push({ type: 'spark', x: it.x, y: it.y, h: 0.3, vx: rand(-2, 2), vy: rand(-2, 2), vh: rand(0.5, 2.5), life: rand(0.4, 0.8), max: 0.8, color: pick([[240, 130, 30], [255, 170, 50], [200, 90, 20]]) });
  Sound.play('squish');
  G.shake = Math.max(G.shake, 0.1);
}

// ---------- 年獸（新年的晚上）：原創、寫實的野獸（獅子的鬃毛、獨角、獠牙；設計圖還沒畫，待設計師確認）。拿武器打 10～20 下打退 ----------
function holNianSpawn(force) {
  const H = G.hol;
  if ((H.nian && H.nian.st !== 'flee') || (H.nianDone && !force)) return;
  const p = G.p, rng = Math.random;
  const s = holSpot(rng, p.x, p.y, 7, 13, 0, [], 0) || holSpot(rng, p.x, p.y, 4, 16, 0, [], 0);
  if (!s) return;
  const need = Math.round(randi(10, 20) * (holProg().pet === 'lion' ? 0.7 : 1));
  H.nian = { id: 'nian', k: 'nian', x: s.x, y: s.y, face: 0, hits: 0, need, st: 'prowl', t: 3, flinch: 0, orbit: Math.random() < 0.5 ? 1 : -1, forced: !!force };
  showBig('年獸來了！', `拿武器打牠 ${need} 下把牠趕走（鞭炮一次算 5 下）`);
  Sound.play('roar');
}
function holNianHit(n = 1) {
  const H = G.hol, e = H.nian;
  if (!e || e.st === 'flee') return;
  e.hits = Math.min(e.need, e.hits + n); e.flinch = 0.35; if (e.st === 'charge') { e.st = 'back'; e.t = 1.2; }
  holSpark(e.x, e.y, [255, 230, 160], 8, 1);
  if (e.hits < e.need) { if (e.hits % 3 === 0 || n > 1) toast(`💥 年獸 ${e.hits}／${e.need}`, 'item'); return; }
  e.st = 'flee'; e.t = 2.2;
  H.nianDone = 1;
  const coins = randi(20, 30);
  addCoins(coins); holAddTok(5);
  toast(`🎉 年獸被你趕跑了！🪙 +${coins}、🧧 福氣 +5`, 'good');
  addXp(100, '趕走年獸');
  Sound.play('win');
}
function holNianAI(e, dt) {
  const p = G.p, dx = p.x - e.x, dy = p.y - e.y, d = Math.hypot(dx, dy) || 0.01;
  e.t -= dt; e.flinch = Math.max(0, e.flinch - dt);
  let vx = 0, vy = 0;
  if (e.st === 'flee') {
    vx = -dx / d * 4.2; vy = -dy / d * 4.2;
    if (e.t <= 0) { puff(e.x, e.y, [150, 40, 30], 16, 1); G.hol.nian = null; return; }
  } else if (e.flinch > 0) { /* 被打到：頓一下 */ }
  else if (e.st === 'prowl') {   // 繞著你走
    const k = d > 6 ? 1 : d < 4 ? -1 : 0;
    vx = (dx / d * k - dy / d * e.orbit) * 1.5; vy = (dy / d * k + dx / d * e.orbit) * 1.5;
    if (e.t <= 0) { e.st = 'charge'; e.t = 3; Sound.play('roar', 0.6); }
  } else if (e.st === 'charge') {
    vx = dx / d * 3.4; vy = dy / d * 3.4;
    if (d < 1.15) { damage(G.diff === 'easy' ? 4 : 7, 3); G.shake = Math.max(G.shake, 0.25); e.st = 'back'; e.t = 1.6; }
    else if (e.t <= 0) { e.st = 'prowl'; e.t = rand(3, 5); }
  } else {   // back：退開
    vx = -dx / d * 2.4; vy = -dy / d * 2.4;
    if (e.t <= 0) { e.st = 'prowl'; e.t = rand(2.5, 4.5); e.orbit = -e.orbit; }
  }
  if (vx || vy) { e.face = Math.atan2(e.st === 'back' ? -vy : vy, e.st === 'back' ? -vx : vx); move(e, vx * dt, vy * dt, 0.45); }
  else e.face = Math.atan2(dy, dx);
  e.moving = !!(vx || vy);
  if (G.phase !== 'night' && e.st !== 'flee' && !e.forced) { e.st = 'flee'; e.t = 1.5; }   // 天亮了自己走
}
// 武器的掛勾（game.js）：平底鍋揮到、彈珠打到、鞭炮炸到
function holHittables() { const H = G && G.hol; return H && H.id ? [...(H.nian && H.nian.st !== 'flee' ? [H.nian] : []), ...H.items.filter(i => i.smash)] : []; }
function holidaySwing(range, arc) {
  let n = 0;
  for (const t of holHittables()) {
    const d = Math.hypot(t.x - G.p.x, t.y - G.p.y);
    if (d > range + (t.k === 'nian' ? 0.5 : 0.2) || (d > 0.5 && lookAngle(t.x, t.y) > arc)) continue;
    if (t.k === 'nian') holNianHit(1); else holSmash(t);
    n++;
  }
  return n;
}
function holidayShot(sh) {
  for (const t of holHittables()) {
    if (Math.hypot(t.x - sh.x, t.y - sh.y) > (t.k === 'nian' ? 0.7 : 0.4) || sh.h > (t.k === 'nian' ? 1.9 : 0.8)) continue;
    if (t.k === 'nian') holNianHit(1); else holSmash(t);
    return true;
  }
  return false;
}
function holidayBlast(x, y, r) { for (const t of holHittables()) if (Math.hypot(t.x - x, t.y - y) <= r) { if (t.k === 'nian') holNianHit(5); else holSmash(t); } }
// 愚人節：打開寶箱可能什麼都沒有（game.js 的 openChest、world3.js 的 openChest3，鑰匙已經用掉、寶箱已經開了才問）
function holidayChest() {
  const hd = holidayNow();
  if (!hd || hd.id !== 'fool' || Math.random() >= 0.35) return false;
  holAddTok(1);
  Sound.play('laugh');
  openModal('🤡 愚人節快樂！', () => '<p class="hint">寶箱打開了……裡面什麼都沒有！只有一根鵝毛飄出來（🪶 鵝毛 +1）。</p>', null, '被騙了！');
  return true;
}

// ---------- 每一幀 ----------
function updateHoliday(dt) {
  const H = holState();
  if (!H.id) { if (H.pet || holProg().pet || holProg().fx) holFollow(H, dt); syncHolHud(); return; }
  const p = G.p;
  // 天黑了：新年放 20 秒煙火、年獸出來
  if (H.phase !== G.phase) {
    H.phase = G.phase;
    if (G.phase === 'night' && H.id === 'newyear') { H.fireT = 20; H.nianT = 6; toast('🎆 新年的晚上放煙火了！小心，年獸會被吵出來……', 'good'); }
  }
  if (H.fireT > 0) { H.fireT -= dt; if ((H.fireN -= dt) <= 0) { H.fireN = rand(0.5, 1.3); Sound.play('bang', 0.35); } }
  if (H.nianT > 0 && (H.nianT -= dt) <= 0) holNianSpawn();
  if (H.nian) holNianAI(H.nian, dt);
  // 走過去就撿（要按住 E 的禮物盒、南瓜在 addTargetsHoliday）
  if (!airborne(p)) for (const it of H.items) if (!it.hold && Math.hypot(it.x - p.x, it.y - p.y) < 0.8) { holTake(it); break; }
  // 笑鵝：到處亂走，碰到牠就拔到一根鵝毛，牠嘎嘎叫著跑掉
  for (const e of H.ents) if (e.k === 'goose') {
    e.t -= dt; e.cd = Math.max(0, e.cd - dt);
    if (e.t <= 0 || Math.hypot(e.tx - e.x, e.ty - e.y) < 0.3) { const s = holSpot(Math.random, e.x, e.y, 1.5, e.cd > 0 ? 9 : 5, 0, [], 0); if (s) { e.tx = s.x; e.ty = s.y; } e.t = rand(2, 5); }
    const dx = e.tx - e.x, dy = e.ty - e.y, d = Math.hypot(dx, dy);
    e.moving = d > 0.3;
    if (e.moving) { const sp = e.cd > 0 ? 3.6 : 1.1; e.face = Math.atan2(dy, dx); move(e, dx / d * sp * dt, dy / d * sp * dt, 0.25); }
    if (!e.cd && Math.hypot(e.x - p.x, e.y - p.y) < 0.95) {
      e.cd = 7; e.t = 0; holAddTok(1); Sound.play('cackle');
      toast(`🪶 抓到笑鵝，拔到一根鵝毛！（現在 ${holTokens()}）牠嘎嘎笑著跑掉了`, 'item');
      holSpark(e.x, e.y, [255, 255, 255], 10, 0.5);
    }
  }
  // 大的擺設不能穿過去（只擋你，怪物照走）
  for (const o of H.props) if (o.r) { const dx = p.x - o.x, dy = p.y - o.y, d = Math.hypot(dx, dy); if (d < o.r + 0.3 && d > 0.001 && !(p.z > 0.6)) { const k = (o.r + 0.3 - d) / d, nx = p.x + dx * k, ny = p.y + dy * k; if (walkable(nx, ny)) { p.x = nx; p.y = ny; } } }
  holFollow(H, dt);
  syncHolHud();
}
// 節日寵物跟著你；愛心／雪花腳印
function holFollow(H, dt) {
  const P = holProg(), p = G.p;
  if (P.pet) {
    const f = H.pet || (H.pet = { x: p.x, y: p.y, face: p.face, k: P.pet });
    f.k = P.pet;
    const tx = p.x - Math.cos(p.face) * 0.9 + Math.sin(p.face) * 0.8, ty = p.y - Math.sin(p.face) * 0.9 - Math.cos(p.face) * 0.8;
    const dx = tx - f.x, dy = ty - f.y, d = Math.hypot(dx, dy);
    if (d > 8) { f.x = tx; f.y = ty; }
    else if (d > 0.25) { const sp = Math.min(d * 3, 5.5) * dt; f.x += dx / d * sp; f.y += dy / d * sp; f.face = Math.atan2(dy, dx); f.moving = true; }
    else { f.moving = false; f.face += (p.face - f.face) * Math.min(1, dt * 3); }
  } else H.pet = null;
  if (P.fx === 'heart' || P.fx === 'snow') {
    const l = H.trailLast || (H.trailLast = { x: p.x, y: p.y }), d = Math.hypot(p.x - l.x, p.y - l.y);
    if (d > 0.7 && !airborne(p)) { H.trailN = (H.trailN || 0) + 1; H.trail.push({ id: H.trailN, x: p.x, y: p.y, a: p.face, k: P.fx, side: H.trailN % 2 ? 1 : -1, born: G.time }); H.trailLast = { x: p.x, y: p.y }; }
    else if (d > 3) H.trailLast = { x: p.x, y: p.y };
    while (H.trail.length && (G.time - H.trail[0].born > 7 || H.trail.length > 24)) H.trail.shift();
  } else if (H.trail.length) H.trail.length = 0;
}
// 互動的目標（game.js 的 getTarget）：節日的 NPC、禮物盒、南瓜
function addTargetsHoliday(cands) {
  const H = G.hol;
  if (!H || !H.id) return;
  const p = G.p, n = H.npc;
  if (n) {
    const d = Math.hypot(n.x - p.x, n.y - p.y), reach = n.reach || 2;
    if (d < reach && (lookAngle(n.x, n.y) < 1.0 || d < 0.8)) cands.push({ d: d - 0.5 - (n.reach ? n.reach - 2 : 0), id: 'holnpc', label: n.label, sub: `${HOLIDAY[H.id].tico} ${HOLIDAY[H.id].tok}：${holTokens()}`, hold: 0, action: openHolShop });
  }
  for (const it of H.items) {
    if (!it.hold) continue;
    const d = Math.hypot(it.x - p.x, it.y - p.y);
    if (d > 1.5 || (lookAngle(it.x, it.y) > 1.0 && d > 0.5)) continue;
    cands.push({ d: d - 0.7 + lookAngle(it.x, it.y) * 0.5, id: 'hol:' + it.id, label: it.verb, sub: it.smash ? '按住 E，或拿武器打' : '按住 E', hold: it.hold, action: () => holTake(it) });
  }
}
// 燈光（game.js 的 buildLights）：聖誕樹、財神桌的燈、金色發光、月亮光環
function holidayLights(L) {
  const H = G && G.hol;
  if (!H) return;
  const P = holProg(), p = G.p, t = G.time;
  if (mode !== 'title') {
    if (P.fx === 'gold') L.push({ x: p.x, y: p.y, r: 3.4, tier: 0, room: ROOMS[0], f: 0.85 + 0.08 * Math.sin(t * 4), color: [255, 205, 100] });
    else if (P.fx === 'halo') L.push({ x: p.x, y: p.y, r: 3, tier: 0, room: ROOMS[0], f: 0.7, color: [190, 215, 255] });
  }
  if (!H.id) return;
  const col = { xmas: [255, 190, 120], newyear: [255, 110, 70], white: [255, 170, 200], moon: [220, 225, 255], halloween: [255, 140, 40], kids: [255, 230, 150], dragon: [120, 220, 170], fool: [230, 160, 255] }[H.id];
  for (const o of H.props) if (o.npc || o.k === 'xtree' || o.k === 'castle' || (o.k === 'osmanthus' && o.r)) L.push({ x: o.x, y: o.y, r: o.k === 'xtree' ? 4.5 + o.s : 3.2, tier: 0, room: ROOMS[0], f: 0.8 + 0.07 * Math.sin(t * 2.3 + o.x), color: col });
}

// ---------- 給 3D 看的（render3d.js 的 syncHoliday 每一幀問一次） ----------
function holidayView() {
  if (typeof G === 'undefined' || !G || !G.p) return null;
  const H = holState(), P = holProg(), playing = mode !== 'title';
  if (!H.id && !P.pet && !P.fx) return null;
  const ents = H.ents.slice();
  if (H.nian) ents.push(H.nian);
  if (H.pet && playing && !(G.mount && G.mount.src === 'hol') && !(isLobby() && G.showPet && G.showPet.k === H.pet.k)) ents.push({ id: 'mypet', k: 'pet_' + H.pet.k, x: H.pet.x, y: H.pet.y, face: H.pet.face, moving: H.pet.moving, prank: P.fx === 'prank' });
  return { id: H.id, world: curWorld, key: `${H.id}|${curWorld}|${holProg().kids}|${H.rev}`, props: H.props, items: playing ? H.items : [], ents, trail: playing ? H.trail : [],
    particles: H.particles, fireworks: H.fireT > 0, moon: H.moon, bigHead: H.bigHead, giant: H.giant, me: { wear: P.wear, fx: P.fx, pet: P.pet } };
}

// ---------- 節日 NPC 的店 ----------
function holConv(kind) {
  const hd = holidayNow();
  if (!hd || holTokens() < HOL_CONV.n) return;
  holAddTok(-HOL_CONV.n);
  if (kind === 'coins') { addCoins(HOL_CONV.coins); Sound.play('pickup'); } else addXp(HOL_CONV.xp, hd.name + '活動');
}
function openHolShop() {
  const H = G.hol, hd = HOLIDAY[H.id], def = HOL_DEF[H.id], P = holProg();
  const row = (ic, name, sub, btn, act, off) => `<div class="hl-row"><span class="hl-ic">${ic}</span><div class="hl-tx"><b>${name}</b><small>${sub}</small></div>${act ? `<button data-act="${act}"${off ? ' disabled' : ''}>${btn}</button>` : `<span class="hl-ok">${btn}</span>`}</div>`;
  openModal(`${hd.icon} ${H.npc.name}`, () => {
    const n = holTokens();
    let h = `<p class="hint">${hd.name}限定（${holDates(hd)}）。你有 ${hd.tico} ${hd.tok} <b>${n}</b> 個。</p><div class="hl-list">`;
    if (H.id === 'kids') {
      const st = Math.min(KIDS_NEED, P.kids);
      h += row('🏰', `積木城堡：${st}／${KIDS_NEED} 塊`, st >= KIDS_NEED ? '城堡蓋好了！多的積木每塊換 🪙3 和 10 經驗' : '蓋到 4 塊送竹蜻蜓頭飾、8 塊送積木方塊人特效、12 塊送發條機器人和小孩的祝福', `交出 ${n} 塊積木`, 'give', !n);
    } else if (H.id === 'moon') {
      const full = P.moon.every(v => v > 0);
      h += row('🐇', `餵月神兔一組六色月餅（餵過 ${P.sets} 組）`, MOON_COLS.map((c, i) => `<i style="color:${MOON_HEX[i]}">●</i>${c}${P.moon[i]}`).join(' ') + '；第 1 組：月神兔變成你的寵物，第 2 組：月亮光環，之後每組 🪙40 和 100 經驗', '餵一組', 'feed', !full);
      h += row('🥮', '多的月餅一個一個換', '每個 🪙3 和 10 經驗（從最多的顏色拿）', '換 1 個', 'one', !n);
    } else if (H.id === 'dragon') {
      const left = HOL_FISH_TRIES - H.fish;
      h += row('🎣', `限時撈魚（${HOL_FISH_SECS} 秒）`, `魚有 6 個 LV，越高級游越快；撈到的可以賣錢或換經驗，撈到 Lv6 金龍魚直接變成寵物。今天還可以撈 ${Math.max(0, left)} 次`, '開始撈魚', 'fish', left <= 0);
    } else if (H.id === 'white') {
      h += row('🎁', '送出 3 個心意', '丘比特回送一份小禮物和 30 經驗', '送給丘比特', 'gift', n < 3);
      if (P.pet || (G.pets && G.pets.eq && G.pets.eq.length)) h += row('🐾', '送 3 個心意給你的寵物', '寵物很開心：回 15 點血、30 經驗', '送給寵物', 'giftpet', n < 3);
    }
    for (const [r, cost] of def.shop) { const R = HOL_REWARDS[r]; h += P.got[r] ? row(R.icon, R.name, HOL_TYPE_NAME[R.type] + (R.note ? '：' + R.note : ''), '✓ 已經有了') : row(R.icon, R.name, HOL_TYPE_NAME[R.type] + (R.note ? '：' + R.note : ''), `${hd.tico} ${cost}`, 'r:' + r, n < cost); }
    if (H.id !== 'moon') {
      h += row('🪙', `${HOL_CONV.n} 個${hd.tok}換 ${HOL_CONV.coins} 枚硬幣`, '多的可以一直換', `${hd.tico} ${HOL_CONV.n}`, 'coins', n < HOL_CONV.n);
      h += row('⭐', `${HOL_CONV.n} 個${hd.tok}換 ${HOL_CONV.xp} 經驗`, '多的可以一直換', `${hd.tico} ${HOL_CONV.n}`, 'xp', n < HOL_CONV.n);
    }
    return h + '</div>';
  }, act => {
    const n = holTokens();
    if (act.startsWith('r:')) {
      const r = act.slice(2), it = def.shop.find(s => s[0] === r);
      if (!it || holHas(r) || n < it[1]) return;
      holAddTok(-it[1]); holUnlock(r);
    } else if (act === 'coins' || act === 'xp') holConv(act);
    else if (act === 'give' && n > 0) holKidsGive(n);
    else if (act === 'feed') holMoonFeed();
    else if (act === 'one' && n > 0) { const i = P.moon.indexOf(Math.max(...P.moon)); if (P.moon[i] > 0) { P.moon[i]--; holAddTok(-1); addCoins(3); addXp(10, '月餅'); } }
    else if (act === 'fish') { closeModal(); holFishStart(); return; }
    else if ((act === 'gift' || act === 'giftpet') && n >= 3) {
      holAddTok(-3);
      if (act === 'gift') toast(`💝 丘比特回送你 ${holGift()}`, 'good'); else { G.p.hp = Math.min(100, G.p.hp + 15); toast('🐾 寵物開心得繞著你轉（♡ +15）', 'good'); }
      addXp(30, '送出心意');
    }
    refreshModal();
  });
}
function holKidsGive(n) {
  const P = holProg(), was = P.kids;
  holAddTok(-n); P.kids += n; saveHol();
  if (G.hol) { const c = G.hol.props.find(o => o.k === 'castle'); if (c) c.stage = Math.min(KIDS_NEED, P.kids); }
  Sound.play('place');
  const over = Math.max(0, P.kids - Math.max(was, KIDS_NEED));
  if (was < 4 && P.kids >= 4) holUnlock('copter');
  if (was < 8 && P.kids >= 8) holUnlock('blockman');
  if (was < KIDS_NEED && P.kids >= KIDS_NEED) {
    holUnlock('robot');
    G.p.hp = 100; G.p.san = 100; addCoins(30);
    toast('🏰 城堡蓋好了！小孩開心地祝福你：♡ 和 san 全滿、🪙 +30', 'good');
    addXp(100, '蓋好積木城堡');
  } else if (P.kids < KIDS_NEED) toast(`🧱 城堡蓋到 ${P.kids}／${KIDS_NEED} 塊了`, 'good');
  if (over > 0) { addCoins(over * 3); addXp(over * 10, '多的積木'); }
}
function holMoonFeed() {
  const P = holProg();
  if (!P.moon.every(v => v > 0)) return;
  P.moon = P.moon.map(v => v - 1); P.sets++; holAddTok(-6);
  Sound.play('eat');
  if (P.sets === 1) { holUnlock('moonrabbit'); toast('🐇 月神兔吃完六色月餅，決定跟著你了！', 'good'); }
  else if (P.sets === 2) holUnlock('halo');
  else { addCoins(40); toast('🐇 月神兔吃得很開心：🪙 +40', 'good'); }
  addXp(100, '餵月神兔');
}

// ---------- 端午：限時撈魚（蓋在最上面的小遊戲，用真的時間；mode 是 'modal'） ----------
let holFish = null;
function holFishEl() {
  let el = document.getElementById('holFish');
  if (el) return el;
  el = document.createElement('div'); el.id = 'holFish'; el.className = 'hidden';
  el.innerHTML = '<div class="hf-top"><b>🎣 限時撈魚</b><span class="hf-time"></span><span class="hf-got"></span><button class="hf-quit ghost">收網</button></div><div class="hf-pond"></div><div class="hf-end hidden"></div>';
  document.body.appendChild(el);
  el.querySelector('.hf-quit').onclick = () => { if (holFish && !holFish.done) holFish.left = 0; };
  el.querySelector('.hf-pond').addEventListener('pointerdown', e => { const f = e.target.closest('.hf-fish'); if (f && holFish && !holFish.done) { e.preventDefault(); holFishCatch(+f.dataset.i); } });
  el.querySelector('.hf-end').addEventListener('click', e => { const b = e.target.closest('button'); if (b) holFishEnd(b.dataset.a); });
  return el;
}
function holFishStart() {
  const H = G.hol;
  if (holFish || !H || H.fish >= HOL_FISH_TRIES) return;
  H.fish++;
  if (document.pointerLockElement) document.exitPointerLock();
  for (const k in keys) keys[k] = false;
  mode = 'modal'; modalRender = () => ''; modalAct = null;
  holFish = { left: HOL_FISH_SECS, fish: [], got: [0, 0, 0, 0, 0, 0, 0], seq: 0, spawn: 0, last: performance.now(), done: false };
  const el = holFishEl();
  el.className = ''; el.querySelector('.hf-pond').textContent = ''; el.querySelector('.hf-end').classList.add('hidden');
  Sound.play('splash');
  requestAnimationFrame(holFishFrame);
}
function holFishSpawn(lv) {
  const F = holFish, tot = HOL_FISH.slice(1).reduce((s, f) => s + f.w, 0);
  if (!lv) { let r = Math.random() * tot; lv = 1; for (let i = 1; i <= 6; i++) { r -= HOL_FISH[i].w; if (r <= 0) { lv = i; break; } } }
  const dir = Math.random() < 0.5 ? 1 : -1, f = { i: ++F.seq, lv, dir, x: dir > 0 ? -12 : 112, y: 8 + Math.random() * 78, sp: (14 + lv * 9) * rand(0.85, 1.2), ph: Math.random() * 6 };
  const d = document.createElement('div');
  d.className = 'hf-fish'; d.dataset.i = f.i;
  d.style.fontSize = (3.4 - lv * 0.32) + 'em';
  d.innerHTML = `<span style="filter:drop-shadow(0 0 6px ${HOL_FISH[lv].col});transform:scaleX(${dir > 0 ? -1 : 1})">${lv >= 5 ? '🐠' : '🐟'}</span><small style="background:${HOL_FISH[lv].col}">Lv${lv}</small>`;
  f.el = d; F.fish.push(f);
  holFishEl().querySelector('.hf-pond').appendChild(d);
  return f;
}
function holFishCatch(i) {
  const F = holFish, f = F && F.fish.find(x => x.i === i);
  if (!f) return;
  F.got[f.lv]++; f.el.remove(); F.fish = F.fish.filter(x => x !== f);
  Sound.play('fish');
}
function holFishFrame(now) {
  const F = holFish;
  if (!F) return;
  if (mode !== 'modal') { holFishClose(); return; }   // 朋友暫停、倒下：收掉
  const dt = Math.min(0.1, (now - F.last) / 1000 || 0); F.last = now;
  if (!F.done) {
    F.left -= dt;
    if ((F.spawn -= dt) <= 0) { F.spawn = rand(0.35, 0.8); if (F.fish.length < 9) holFishSpawn(); }
    for (const f of F.fish) { f.x += f.dir * f.sp * dt; f.el.style.left = f.x + '%'; f.el.style.top = (f.y + Math.sin(now / 400 + f.ph) * 2.5) + '%'; }
    for (const f of F.fish.filter(f => f.x < -14 || f.x > 114)) { f.el.remove(); F.fish = F.fish.filter(x => x !== f); }
    const el = holFishEl(), n = F.got.reduce((a, b) => a + b, 0);
    el.querySelector('.hf-time').textContent = `⏱ ${Math.max(0, Math.ceil(F.left))} 秒`;
    el.querySelector('.hf-got').textContent = `🐟 ${n} 條`;
    if (F.left <= 0) holFishDone();
  }
  if (holFish) requestAnimationFrame(holFishFrame);
}
function holFishDone() {
  const F = holFish; F.done = true;
  for (const f of F.fish) f.el.remove(); F.fish = [];
  const n = F.got.reduce((a, b) => a + b, 0);
  F.coins = F.got.reduce((s, c, lv) => s + (lv ? c * HOL_FISH[lv].coins : 0), 0); F.xp = F.got.reduce((s, c, lv) => s + (lv ? c * HOL_FISH[lv].xp : 0), 0);
  const list = F.got.map((c, lv) => (lv && c ? `<span style="color:${HOL_FISH[lv].col}">Lv${lv} ${HOL_FISH[lv].name} ×${c}</span>` : '')).filter(Boolean).join('、');
  const end = holFishEl().querySelector('.hf-end');
  end.innerHTML = `<b>時間到！撈到 ${n} 條魚</b><p>${list || '一條都沒撈到……下次點快一點'}</p>${F.got[6] && !holHas('fish') ? '<p>✨ 撈到金龍魚：牠變成你的寵物了！</p>' : ''}` +
    (n ? `<div class="btns"><button data-a="coins">賣錢 🪙${F.coins}</button><button data-a="xp">換經驗 ⭐${F.xp}</button></div><small>不管選哪個，🐟 魚 +${n}（跟龍舟換獎勵用）</small>` : '<div class="btns"><button data-a="none">好</button></div>');
  end.classList.remove('hidden');
  Sound.play(n ? 'win' : 'empty');
}
function holFishClose() { holFish = null; const el = document.getElementById('holFish'); if (el) el.className = 'hidden'; }
function holFishEnd(a) {
  const F = holFish;
  if (!F || !F.done) return;
  const n = F.got.reduce((x, y) => x + y, 0), gold = F.got[6] > 0;
  holFishClose();
  if (mode === 'modal') { mode = 'play'; invDirty = true; lockPointer(); }
  if (!n) return;
  holAddTok(n);
  if (a === 'xp') addXp(F.xp, '撈魚'); else { addCoins(F.coins); toast(`🐟 賣了 ${n} 條魚：🪙 +${F.coins}`, 'good'); }
  if (gold) holUnlock('fish');
}

// ---------- 畫面：節日牌（遊戲中右邊）、「🎁 節日」選單（主選單、暫停畫面、遊戲中按 J） ----------
(function holStyle() {
  const st = document.createElement('style');
  st.textContent = `
#holHud{position:fixed;right:max(8px,31vw);top:max(6px,env(safe-area-inset-top));z-index:6;background:rgba(18,14,26,.72);border:1px solid rgba(255,255,255,.25);border-radius:12px;padding:5px 9px;color:#fff;font-size:14px;line-height:1.25;text-align:center;pointer-events:auto;cursor:pointer;touch-action:manipulation}#holHud.drag{opacity:.85;border-color:#ffd77a;box-shadow:0 0 14px rgba(255,215,122,.6)}
#holHud small{display:block;font-size:11px;opacity:.8}#holHud b{font-size:15px}
#holMenu{position:fixed;inset:0;z-index:60;background:rgba(6,5,10,.86);display:flex;align-items:center;justify-content:center;padding:10px}
#holMenu.hidden,#holHud.hidden,#holFish.hidden{display:none}
#holMenu .hm{background:#16121f;border:1px solid #4b3f66;border-radius:16px;max-width:760px;width:100%;max-height:94vh;overflow:auto;padding:14px 16px;color:#eee}
#holMenu h2{margin:0 0 4px;font-size:22px}#holMenu h3{margin:12px 0 5px;font-size:15px;color:#ffd77a}
#holMenu .hm-now{background:rgba(255,215,120,.1);border-radius:10px;padding:8px 10px;font-size:14px;line-height:1.5}
#holMenu .hm-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:6px}
#holMenu .hm-it{display:flex;align-items:center;gap:6px;background:rgba(255,255,255,.06);border:2px solid transparent;border-radius:10px;padding:6px 8px;font-size:13px;color:#eee;text-align:left;min-height:46px;cursor:pointer}
#holMenu .hm-it i{font-style:normal;font-size:22px}#holMenu .hm-it small{display:block;opacity:.65;font-size:11px}
#holMenu .hm-it.on{border-color:#ffd77a;background:rgba(255,215,120,.16)}#holMenu .hm-it.lock{opacity:.45;cursor:default}
#holMenu table{width:100%;border-collapse:collapse;font-size:12.5px}#holMenu td{padding:3px 5px;border-top:1px solid rgba(255,255,255,.1);vertical-align:top}
#holMenu tr.now td{background:rgba(255,215,120,.14)}
#holMenu .hm-close{margin-top:12px;width:100%}
.hl-list{display:flex;flex-direction:column;gap:6px;max-height:52vh;overflow:auto}
.hl-row{display:flex;align-items:center;gap:8px;background:rgba(255,255,255,.06);border-radius:10px;padding:6px 8px}
.hl-ic{font-size:24px;width:32px;text-align:center}.hl-tx{flex:1;min-width:0;text-align:left}.hl-tx b{display:block;font-size:14px}.hl-tx small{display:block;font-size:11.5px;opacity:.75;line-height:1.35}
.hl-tx i{font-style:normal}.hl-row button{min-width:84px;padding:8px 6px}.hl-ok{font-size:12px;color:#9fe0a8;min-width:84px;text-align:center}
#holFish{position:fixed;inset:0;z-index:70;background:linear-gradient(#0d3b4f,#06202e);color:#fff;display:flex;flex-direction:column;touch-action:none;user-select:none}
#holFish .hf-top{display:flex;align-items:center;gap:14px;padding:10px 14px;font-size:18px;background:rgba(0,0,0,.35)}#holFish .hf-quit{margin-left:auto;padding:6px 14px}
#holFish .hf-pond{position:relative;flex:1;overflow:hidden;background:radial-gradient(ellipse at 50% 20%,rgba(120,220,255,.25),transparent 70%)}
#holFish .hf-fish{position:absolute;transform:translate(-50%,-50%);cursor:pointer;padding:.25em .35em;line-height:1;text-align:center}
#holFish .hf-fish small{display:block;font-size:11px;border-radius:6px;color:#111;padding:0 4px;margin-top:2px;font-weight:700}
#holFish .hf-end{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);background:#16121f;border:1px solid #4b3f66;border-radius:16px;padding:16px 20px;text-align:center;max-width:90vw;font-size:15px;line-height:1.6}
#holFish .hf-end.hidden{display:none}#holFish .hf-end b{font-size:20px}#holFish .hf-end .btns{display:flex;gap:10px;justify-content:center;margin:8px 0}`;
  document.head.appendChild(st);
})();
// 節日牌子可以拖走（設計師第十二次紙條 25）：按住拖到哪裡就放在哪裡，每台平板自己記住（OPTS.holPos，畫面寬高的比例）；沒有拖、只是點一下就打開節日選單
// 一開始在畫面上方（小地圖和右上角的暫停按鈕中間），不會擋到右邊的按鈕
function holPlace(el) {
  const q = OPTS.holPos;
  if (!q) { el.style.left = el.style.top = el.style.right = ''; return; }
  const w = el.offsetWidth || 90, h = el.offsetHeight || 60;
  el.style.right = 'auto'; el.style.left = clamp(q.x * innerWidth - w / 2, 2, Math.max(2, innerWidth - w - 2)) + 'px'; el.style.top = clamp(q.y * innerHeight - h / 2, 2, Math.max(2, innerHeight - h - 2)) + 'px';
}
function holDrag(el) {
  let d = null;
  el.addEventListener('pointerdown', e => {
    e.preventDefault(); e.stopPropagation();
    const r = el.getBoundingClientRect();
    d = { id: e.pointerId, x: e.clientX, y: e.clientY, cx: r.left + r.width / 2, cy: r.top + r.height / 2, moved: false };
    try { el.setPointerCapture(e.pointerId); } catch (err) { /* 舊瀏覽器 */ }
  });
  el.addEventListener('pointermove', e => {
    if (!d || e.pointerId !== d.id) return;
    e.stopPropagation();
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 9) return;
    d.moved = true; el.classList.add('drag');
    OPTS.holPos = { x: clamp((d.cx + e.clientX - d.x) / innerWidth, 0, 1), y: clamp((d.cy + e.clientY - d.y) / innerHeight, 0, 1) };
    holPlace(el);
  });
  const up = e => { if (!d || e.pointerId !== d.id) return; e.stopPropagation(); const mv = d.moved; d = null; el.classList.remove('drag'); if (mv) saveOpts(); else if (e.type === 'pointerup') openHolMenu(); };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  addEventListener('resize', () => holPlace(el));
  holPlace(el);
}
let holHudEl = null, holHudKey = '';
function syncHolHud(force) {
  if (typeof G === 'undefined' || !G) return;
  const hd = holidayNow(), show = !!hd && mode === 'play';
  if (!holHudEl) {
    if (!show) return;
    holHudEl = document.createElement('div'); holHudEl.id = 'holHud';
    (document.getElementById('hud') || document.body).appendChild(holHudEl);
    holDrag(holHudEl);
  }
  const key = show ? hd.id + holTokens() : '';
  if (key === holHudKey && !force) return;
  holHudKey = key;
  holHudEl.classList.toggle('hidden', !show);
  if (show) setTimeout(() => holPlace(holHudEl), 0);
  if (show) holHudEl.innerHTML = `${hd.icon} <small>${hd.name}</small><b>${hd.tico} ${holTokens()}</b><small>J：節日</small>`;
}
let holMenuFrom = '';
function openHolMenu() {
  let el = document.getElementById('holMenu');
  if (!el) {
    el = document.createElement('div'); el.id = 'holMenu'; el.className = 'hidden';
    document.body.appendChild(el);
    el.addEventListener('click', e => {
      const b = e.target.closest('[data-h]');
      if (!b) return;
      const [t, r] = b.dataset.h.split(':'), P = holProg();
      if (t === 'close') { closeHolMenu(); return; }
      if (!P.got[r] || !HOL_REWARDS[r] || HOL_REWARDS[r].type !== t) return;
      P[t] = P[t] === r ? '' : r;   // 再點一下就拿掉
      saveHol(); Sound.play('click'); drawHolMenu();
    });
  }
  if (!el.classList.contains('hidden')) return;
  holMenuFrom = mode;
  if (mode === 'play') { if (document.pointerLockElement) document.exitPointerLock(); for (const k in keys) keys[k] = false; mode = 'modal'; modalRender = () => ''; modalAct = null; }
  Sound.init();
  drawHolMenu();
  el.classList.remove('hidden');
}
function closeHolMenu() {
  const el = document.getElementById('holMenu');
  if (!el || el.classList.contains('hidden')) return;
  el.classList.add('hidden');
  if (holMenuFrom === 'play' && mode === 'modal') { mode = 'play'; invDirty = true; lockPointer(); }
}
function drawHolMenu() {
  const P = holProg(), hd = holidayNow(), el = document.getElementById('holMenu');
  const sec = t => { const list = Object.entries(HOL_REWARDS).filter(([, R]) => R.type === t); return `<h3>${HOL_TYPE_NAME[t]}${t === 'perk' ? '' : '（點一下用上，再點一下拿掉）'}</h3><div class="hm-grid">` + list.map(([r, R]) => `<button class="hm-it${P.got[r] ? '' : ' lock'}${P[t] === r || (t === 'perk' && P.got[r]) ? ' on' : ''}" data-h="${t}:${r}"><i>${P.got[r] ? R.icon : '🔒'}</i><span>${R.name}<small>${P.got[r] ? (R.note || HOLIDAY[R.hol].name + '限定') : HOLIDAY[R.hol].name + '（' + holDates(HOLIDAY[R.hol]) + '）才拿得到'}</small></span></button>`).join('') + '</div>'; };
  const how = { newyear: '撿地上的錢和金元寶（1 個 5 元）；晚上放煙火，年獸出來，拿武器打 10～20 下趕走牠', white: '找巧克力和愛心，送給丘比特雕像或寵物換禮物、經驗', fool: '大家的頭變大；抓笑鵝拔鵝毛；寶箱可能是空的', kids: '找積木交給小孩蓋城堡；扭蛋機、沐浴球機變巨大，水上有大黃鴨', dragon: '到龍舟旁邊限時撈魚（魚有 6 個 LV），賣錢或換經驗', moon: '找紅橙黃綠藍紫六色月餅餵月神兔；月亮變大', halloween: '打碎南瓜拿糖果和道具，跟稻草人換獎勵', xmas: '收集雪花、打開樹下的禮物盒，跟聖誕老人換獎勵' };
  el.innerHTML = `<div class="hm"><h2>🎁 節日限定</h2>
    <div class="hm-now">${hd ? `現在是 <b>${hd.icon} ${hd.name}</b>（${holDates(hd)}）！你有 ${hd.tico} ${hd.tok} <b>${holTokens()}</b> 個。<br>${how[hd.id]}。每一關的起點附近都有節日的擺設。` : '現在沒有節日活動。拿到過的限定獎勵平常也可以用。'}</div>
    ${sec('wear')}${sec('fx')}${sec('pet')}${sec('perk')}
    <h3>一年的節日</h3><table>${HOLIDAYS.map(h => `<tr class="${hd === h ? 'now' : ''}"><td>${h.icon} ${h.name}</td><td>${holDates(h)}</td><td>${how[h.id]}</td><td>${h.tico} ${holProg().n[h.id] || 0}</td></tr>`).join('')}</table>
    <button class="hm-close" data-h="close:">關閉</button></div>`;
}
// 主選單、暫停畫面的按鈕（不動 index.html：載入後自己插進去）
function syncHolTitle() { const b = document.getElementById('btnHoliday'), hd = holidayNow(); if (b) b.textContent = hd ? `${hd.icon} ${hd.name}活動` : '🎁 節日'; const b2 = document.getElementById('btnPauseHoliday'); if (b2) b2.textContent = hd ? `${hd.icon} ${hd.name}活動` : '🎁 節日'; }
function holBindUI() {
  const mk = (id, after) => { const a = document.getElementById(after); if (!a || document.getElementById(id)) return; const b = document.createElement('button'); b.id = id; b.className = 'ghost'; b.onclick = openHolMenu; a.after(b); };
  mk('btnHoliday', 'btnDex'); mk('btnPauseHoliday', 'btnPauseRank');
  syncHolTitle();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', holBindUI); else setTimeout(holBindUI, 0);
addEventListener('keydown', e => {
  if (e.repeat || typeof mode === 'undefined') return;
  const open = document.getElementById('holMenu') && !document.getElementById('holMenu').classList.contains('hidden');
  if (open && (e.code === 'Escape' || e.code === 'KeyJ')) { e.stopPropagation(); closeHolMenu(); return; }
  if (holFish && e.code === 'Escape') { e.stopPropagation(); if (!holFish.done) holFish.left = 0; return; }
  if (e.code === 'KeyJ' && mode === 'play' && (holidayNow() || Object.keys(holProg().got).length)) openHolMenu();
}, true);

// ---------- 測試用（自動試玩、網址參數 &holall 全部獎勵、&nian 年獸馬上出來） ----------
function holidayTest(cmd, arg) {
  if (cmd === 'all') { for (const r in HOL_REWARDS) holProg().got[r] = 1; saveHol(); return true; }   // 不用 G（&holall 在載入時就呼叫）
  const H = holState();
  if (cmd === 'pickall') { for (const it of H.items.slice()) holTake(it); return H.items.length; }
  if (cmd === 'nian') { holNianSpawn(true); return !!H.nian; }
  if (cmd === 'night') { H.phase = 'day'; return true; }
  if (cmd === 'all') { for (const r in HOL_REWARDS) holProg().got[r] = 1; saveHol(); return true; }
  if (cmd === 'tok') { holAddTok(arg || 50); return holTokens(); }
  return null;
}
window.holidayInfo = () => {
  if (typeof G === 'undefined' || !G) return null;
  const H = holState(), P = holProg(), kinds = {};
  for (const o of H.props) kinds[o.k] = (kinds[o.k] || 0) + 1;
  return { id: H.id, world: curWorld, props: kinds, items: H.items.length, itemKinds: [...new Set(H.items.map(i => i.k))], npc: H.npc ? { k: H.npc.k, x: H.npc.x, y: H.npc.y } : null, ents: H.ents.map(e => e.k), nian: H.nian ? { hits: H.nian.hits, need: H.nian.need, st: H.nian.st } : null,
    tokens: holTokens(), got: Object.keys(P.got), wear: P.wear, fx: P.fx, pet: P.pet, fireworks: H.fireT > 0, bigHead: H.bigHead, giant: H.giant, moon: H.moon, particles: H.particles, ck: holidayCk() };
};
if (HOL_Q.has('holall')) document.addEventListener('DOMContentLoaded', () => holidayTest('all'));   // 等 game.js 載入好（readProg 在那裡）
if (HOL_Q.has('nian')) setTimeout(() => { if (G && mode === 'play') holidayTest('nian'); }, 1500);
