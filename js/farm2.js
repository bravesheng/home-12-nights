// ====================================================================
// 第二世界的種水果（設計師第十一次紙條 8～13，手稿 docs/sketches/2026-12-13/2026-12-13.pdf 第 1 頁、第 2 頁左上）
// 流程：跟花園商人買種子 → 買土地（6 塊，依序 5、20、60、100、150、250 元，一塊種 6 個）→ 種下去 →
// 去水井（第二世界的 washer）用水桶接水 → 澆水 → 長大成熟 → 收成（畫面中間的收成動畫，可以 skip）→ 自己吃或賣給花園商人。
// 狀態在 G.farm（farm2()）：{ n: 買了幾塊土地, plots: 每塊 6 格（null 或 { s: 水果, w: 澆過水, g: 長了幾秒 }）,
//   water: 水桶裡的水, stock: 今天的種子 { 水果: 剩幾個 }, day: 哪一天的貨, cut: 時光沙漏果要縮短今晚幾秒 }
// 存在存檔的 farm（舊存檔沒有就是空的）。跟朋友一起玩時每個人的土地各自算、客人不存檔（之後再看要不要同步）。
// 3D（土地、長大的樣子、花園商人）在 render3d.js 最後面「第二世界的種水果」那一段。
// ====================================================================
// 五個等級：顏色、有貨機率、成熟秒數、種子價錢、一顆水果賣多少、一個種子收成幾顆、有貨時有幾個
const FARM2_TIERS = [null,
  { name: '常見', col: '#3cc85a', chance: 1, grow: 5, price: 2, sell: 2, yield: 2, qty: [3, 6] },
  { name: '優良', col: '#3a8cff', chance: 0.5, grow: 20, price: 5, sell: 5, yield: 2, qty: [2, 4] },
  { name: '熱帶', col: '#ff6f61', chance: 0.2, grow: 60, price: 12, sell: 15, yield: 1, qty: [1, 3] },
  { name: '珍奇', col: '#ff9de2', chance: 0.05, grow: 180, price: 25, sell: 35, yield: 1, qty: [1, 2] },        // 彩色（框是彩虹）
  { name: '夢幻', col: '#8a4dff', chance: 0.01, grow: 300, price: 60, sell: 90, yield: 1, qty: [1, 1] },        // 深空星雲紫金（Cosmic Nebula Violet & Gold）
];
// 15 種水果：♡（血）、飢餓（飽食）、san（理智）越高級越多；c 是果皮的顏色，c2 是第二個顏色
const FRUITS2 = [
  { k: 'apple', name: '蘋果', t: 1, hp: 3, hunger: 15, san: 3, c: '#c8222c', c2: '#f2c84a' },
  { k: 'orange', name: '橘子', t: 1, hp: 2, hunger: 12, san: 6, c: '#f58a1c', c2: '#ffb347' },
  { k: 'banana', name: '香蕉', t: 1, hp: 2, hunger: 20, san: 2, c: '#f0d03a', c2: '#8a6a2a' },
  { k: 'strawberry', name: '草莓', t: 2, hp: 6, hunger: 15, san: 10, c: '#d81e34', c2: '#f8e070' },
  { k: 'cherry', name: '櫻桃', t: 2, hp: 7, hunger: 14, san: 9, c: '#9c0e26', c2: '#5a2a10' },
  { k: 'blueberry', name: '藍莓', t: 2, hp: 8, hunger: 16, san: 8, c: '#34408c', c2: '#8a9ad0' },
  { k: 'pineapple', name: '鳳梨', t: 3, hp: 12, hunger: 32, san: 12, c: '#d8a032', c2: '#3a7a2a' },
  { k: 'mango', name: '芒果', t: 3, hp: 14, hunger: 28, san: 14, c: '#ffa21e', c2: '#d8402a' },
  { k: 'watermelon', name: '西瓜', t: 3, hp: 10, hunger: 30, san: 16, c: '#2a7a34', c2: '#e8343c' },
  { k: 'melon', name: '哈密瓜', t: 4, hp: 20, hunger: 40, san: 20, c: '#c8c06a', c2: '#f2a05a' },
  { k: 'peach', name: '水蜜桃', t: 4, hp: 22, hunger: 36, san: 24, c: '#ffa890', c2: '#ff6a6a' },
  { k: 'grape', name: '巨峰葡萄', t: 4, hp: 24, hunger: 38, san: 22, c: '#3a1a52', c2: '#7a4a9a' },
  { k: 'eclipse', name: '日蝕石榴', t: 5, hp: 30, hunger: 50, san: 30, c: '#5a0a22', c2: '#f2c14e', fx: '吃一顆手電筒 LV+1（可以超過第二關的上限，最高到星晃手電筒）' },
  { k: 'crystal', name: '永凍水晶梨', t: 5, hp: 35, hunger: 45, san: 35, c: '#bfe6ff', c2: '#ffffff', fx: '種下去不用澆水' },
  { k: 'hourglass', name: '時光沙漏果', t: 5, hp: 30, hunger: 50, san: 40, c: '#e0b04a', c2: '#7a4dff', fx: '吃了今晚縮短 15～20 秒' },
];
const FRUIT2 = Object.fromEntries(FRUITS2.map(f => [f.k, f]));
const PLOT2_PRICE = [5, 20, 60, 100, 150, 250];
const PLOT2_SLOTS = 6, WATER2_MAX = 12;                 // 一塊土地種 6 個；水桶一次接 12 次份（兩塊土地）
const GARDEN2_POS = { x: 32.45, y: 8.5 };               // 花園商人站在溫室（本來的臥室）東南角，土地旁邊
const effTxt2 = f => `♡+${f.hp} 飢餓+${f.hunger} san+${f.san}`;
const tierTag2 = t => `<span class="f2tag t${t}">${FARM2_TIERS[t].name}</span>`;

// ---------- 圖示（物品欄、商店、收成動畫）：用 SVG 畫，寫實一點的漸層 ----------
function fruitSVG2(f, size = '1.15em') {
  const id = 'fg' + f.k, g = `<defs><radialGradient id="${id}" cx="38%" cy="32%" r="70%"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset=".25" stop-color="${f.c}"/><stop offset="1" stop-color="${shade2(f.c, -0.45)}"/></radialGradient></defs>`;
  const leaf = (x, y, r = -30) => `<path d="M${x} ${y} q5 -6 11 -3 q-5 6 -11 3z" fill="#3f8a2e" stroke="#24561a" stroke-width=".5" transform="rotate(${r} ${x} ${y})"/>`;
  const stem = (x, y, h = 5) => `<path d="M${x} ${y} q1 -${h / 2} 2 -${h}" stroke="#5a3a1a" stroke-width="1.6" fill="none" stroke-linecap="round"/>`;
  let b = '';
  switch (f.k) {
    case 'apple': b = `<path d="M18 9 C26 5 32 12 30 21 C28 30 22 32 18 30 C14 32 8 30 6 21 C4 12 10 5 18 9Z" fill="url(#${id})"/>` + stem(18, 10) + leaf(19, 6); break;
    case 'orange': b = `<circle cx="18" cy="19" r="12" fill="url(#${id})"/><g fill="${shade2(f.c, -0.25)}" opacity=".35">${[0, 1, 2, 3, 4, 5, 6, 7].map(i => `<circle cx="${18 + Math.cos(i) * 7}" cy="${19 + Math.sin(i * 1.7) * 7}" r=".7"/>`).join('')}</g><circle cx="18" cy="7.6" r="1.4" fill="#5a7a2a"/>` + leaf(18, 7, -10); break;
    case 'banana': b = `<path d="M7 8 C6 20 13 30 29 29 C31 28 31 26 29 26 C17 25 12 18 11 8Z" fill="url(#${id})" stroke="#9a7a1a" stroke-width=".7"/><path d="M7 8 l-1 -3 l3 0z" fill="#4a3a1a"/><path d="M29 27.5 l2 .5" stroke="#3a2a10" stroke-width="1.6"/>`; break;
    case 'strawberry': b = `<path d="M18 33 C9 27 6 19 9 13 C12 10 24 10 27 13 C30 19 27 27 18 33Z" fill="url(#${id})"/><g fill="${f.c2}">${[[13, 16], [18, 15], [23, 16], [11, 21], [16, 20], [21, 20], [25, 21], [14, 25], [19, 25], [23, 25], [17, 29]].map(([x, y]) => `<ellipse cx="${x}" cy="${y}" rx=".6" ry=".9"/>`).join('')}</g><path d="M10 12 l4 -4 l1 3 l3 -4 l2 4 l3 -3 l1 4 l4 1 l-8 2z" fill="#3a8a2a"/>`; break;
    case 'cherry': b = `<path d="M11 22 Q15 8 22 4 Q22 12 25 21" stroke="#5a3a1a" stroke-width="1.3" fill="none"/><circle cx="11" cy="25" r="6.5" fill="url(#${id})"/><circle cx="25" cy="24" r="6.5" fill="url(#${id})"/>` + leaf(22, 4, 10); break;
    case 'blueberry': b = [[12, 22], [23, 21], [17, 13], [18, 27]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="7" fill="url(#${id})"/><path d="M${x - 1.6} ${y - 4.6} l1.6 1.4 l1.6 -1.4" stroke="#1a1a3a" stroke-width=".8" fill="none"/>`).join(''); break;
    case 'pineapple': b = `<path d="M12 4 l3 9 M18 1 l0 12 M24 4 l-3 9 M8 8 l7 6 M28 8 l-7 6" stroke="#3a7a2a" stroke-width="2.4" stroke-linecap="round"/><ellipse cx="18" cy="23" rx="9" ry="11" fill="url(#${id})"/><g stroke="#7a4a14" stroke-width=".7" opacity=".7">${[-8, -3, 2, 7].map(o => `<path d="M${9 + o} 14 l18 18 M${27 - o} 14 l-18 18"/>`).join('')}</g>`; break;
    case 'mango': b = `<path d="M8 22 C6 12 16 5 25 8 C32 11 31 24 24 30 C17 34 9 30 8 22Z" fill="url(#${id})"/><path d="M8 22 C6 12 16 5 25 8" fill="none" stroke="${f.c2}" stroke-width="3" opacity=".45"/>` + stem(24, 8, 3); break;
    case 'watermelon': b = `<ellipse cx="18" cy="19" rx="14" ry="12" fill="url(#${id})"/><g stroke="#0e3a14" stroke-width="2" fill="none" opacity=".75">${[-8, -3, 2, 7].map(o => `<path d="M${18 + o} 7.5 q${o * 0.6} 11.5 0 23"/>`).join('')}</g>`; break;
    case 'melon': b = `<circle cx="18" cy="19" r="13" fill="url(#${id})"/><g stroke="#f4f0d8" stroke-width=".7" fill="none" opacity=".8">${[0, 1, 2, 3, 4, 5].map(i => `<path d="M${8 + i * 4} 9 q-3 10 2 20 M7 ${12 + i * 3} q10 -2 22 2"/>`).join('')}</g>` + stem(18, 6, 3); break;
    case 'peach': b = `<circle cx="18" cy="20" r="12" fill="url(#${id})"/><path d="M18 8 q-4 12 0 24" stroke="${shade2(f.c, -0.3)}" stroke-width="1" fill="none"/><circle cx="23" cy="17" r="7" fill="${f.c2}" opacity=".35"/>` + leaf(18, 8, -20); break;
    case 'grape': b = [[18, 30], [14, 25], [22, 25], [10, 19], [18, 20], [26, 19], [13, 13], [23, 13], [18, 10]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4.6" fill="url(#${id})"/>`).join('') + stem(18, 6, 4) + leaf(19, 4, -5); break;
    case 'eclipse': b = `<circle cx="18" cy="20" r="15" fill="none" stroke="${f.c2}" stroke-width="1.2" opacity=".8"/><circle cx="18" cy="20" r="12" fill="url(#${id})"/><circle cx="21.5" cy="17" r="9.5" fill="#12020a" opacity=".78"/><path d="M14 8 l1 -4 l2 3 l1 -4 l2 4 l2 -3 l0 4z" fill="${f.c2}"/>`; break;
    case 'crystal': b = `<path d="M18 4 L23 12 L28 22 L23 32 L13 32 L8 22 L13 12Z" fill="url(#${id})" stroke="#e8f8ff" stroke-width=".8"/><path d="M18 4 L18 32 M13 12 L23 12 L18 22 L13 12 M8 22 L28 22" stroke="#ffffff" stroke-width=".5" opacity=".7" fill="none"/>`; break;
    case 'hourglass': b = `<path d="M9 5 h18 C27 13 21 15 19.5 18 C21 21 27 23 27 31 h-18 C9 23 15 21 16.5 18 C15 15 9 13 9 5Z" fill="url(#${id})" stroke="#7a4a14" stroke-width=".8"/><path d="M12 9 h12 C23 13 19 15 18 17 C17 15 13 13 12 9Z M18 21 l6 8 h-12z" fill="#fff1c0" opacity=".75"/><path d="M8 4.5 h20 M8 31.5 h20" stroke="${f.c2}" stroke-width="2"/>`; break;
  }
  return `<svg viewBox="0 0 36 36" width="${size}" height="${size}" style="display:block;margin:auto">${g}${b}</svg>`;
}
// 種子包：紙袋上印著水果，袋子的邊是等級顏色
function seedSVG2(f, size = '1.15em') {
  const col = FARM2_TIERS[f.t].col;
  return `<svg viewBox="0 0 36 36" width="${size}" height="${size}" style="display:block;margin:auto"><path d="M7 5 h22 l-1 28 h-20z" fill="#e8dcc0" stroke="${col}" stroke-width="2.2"/><path d="M7 5 l2 3 l2 -3 l2 3 l2 -3 l2 3 l2 -3 l2 3 l2 -3 l2 3 l2 -3 l2 3" fill="none" stroke="#b8a888" stroke-width=".8"/>` +
    `<g transform="translate(9.5 10) scale(.47)">${fruitSVG2(f, 36).replace(/^<svg[^>]*>|<\/svg>$/g, '').replace(/id="fg/g, 'id="sg').replace(/url\(#fg/g, 'url(#sg')}</g><rect x="9" y="28" width="18" height="2.6" fill="${col}"/></svg>`;
}
function shade2(hex, k) {
  const n = parseInt(hex.slice(1), 16), c = [n >> 16, (n >> 8) & 255, n & 255].map(v => Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k));
  return '#' + c.map(v => v.toString(16).padStart(2, '0')).join('');
}

// ---------- 物品：種子 s2_*、水果 f2_*（載入時加進 ITEMS，物品欄排在吃的前面） ----------
for (const f of FRUITS2) {
  const T = FARM2_TIERS[f.t];
  ITEMS['s2_' + f.k] = { name: f.name + '種子', kind: 'seed2', fruit: f.k, icon: seedSVG2(f), desc: `${T.name}・${T.grow < 60 ? T.grow + ' 秒' : T.grow / 60 + ' 分鐘'}成熟。種在溫室的土地上、澆水${f.k === 'crystal' ? '（這個不用澆水）' : ''}。` };
  ITEMS['f2_' + f.k] = { name: f.name, kind: 'fruit2', fruit: f.k, icon: fruitSVG2(f), hp: f.hp, hunger: f.hunger, san: f.san, desc: `${T.name}・${effTxt2(f)}${f.fx && f.k !== 'crystal' ? '。' + f.fx : ''}` };
}
ITEM_ORDER.splice(ITEM_ORDER.indexOf('cocoa'), 0, ...FRUITS2.map(f => 'f2_' + f.k).reverse(), ...FRUITS2.map(f => 's2_' + f.k).reverse());

// ---------- 狀態、存檔 ----------
const newFarm2 = () => ({ n: 0, plots: Array.from({ length: PLOT2_PRICE.length }, () => Array(PLOT2_SLOTS).fill(null)), water: 0, stock: {}, day: 0, cut: 0 });
function farm2() { return G.farm || (G.farm = newFarm2()); }
function loadFarm2(s) {
  const F = newFarm2();
  if (s && typeof s === 'object') {
    F.n = clamp(s.n | 0, 0, PLOT2_PRICE.length);
    (s.plots || []).forEach((pl, i) => { if (F.plots[i]) (pl || []).forEach((c, j) => { if (j < PLOT2_SLOTS && c && FRUIT2[c.s]) F.plots[i][j] = { s: c.s, w: c.w ? 1 : 0, g: +c.g || 0 }; }); });
    F.water = clamp(s.water | 0, 0, WATER2_MAX);
    if (s.stock && typeof s.stock === 'object') for (const k in s.stock) if (FRUIT2[k]) F.stock[k] = s.stock[k] | 0;
    F.day = s.day | 0; F.cut = +s.cut || 0;
  }
  G.farm = F;
}
const saveFarm2 = () => (G.farm ? { ...G.farm, plots: G.farm.plots.map(pl => pl.map(c => c && { s: c.s, w: c.w, g: Math.round(c.g * 10) / 10 })) } : undefined);

// 每天早上補貨：每一種照「有貨機率」決定有沒有、有幾個（機率越小越買不到越稀有）
function restockFarm2() {
  const F = farm2();
  F.stock = {};
  for (const f of FRUITS2) {
    const T = FARM2_TIERS[f.t];
    F.stock[f.k] = Math.random() < T.chance ? randi(T.qty[0], T.qty[1]) : 0;
  }
  F.day = G.day;
}

// ---------- 土地的位置：在本來臥室（第二世界是溫室）的範圍裡，用 ROOMS_HOUSE 的座標算 ----------
// 預設 3 欄 × 2 排、每塊 2×2 格，中間留走道；壓到實心的家具（第 3 批改溫室可能會換家具）就在房間裡另外找空位
let plotCache2 = null;
function farmPlots2() {
  if (plotCache2 && plotCache2.G === G) return plotCache2.list;
  const r = ROOMS_HOUSE.find(o => o.id === 'bedroom'), list = [];
  const blocked = (x, y) => FURN.some(f => f.solid !== false && x < f.x + f.w && x + 2 > f.x && y < f.y + f.h && y + 2 > f.y) ||
    list.some(p => x < p.x + 3 && x + 3 > p.x && y < p.y + 3 && y + 3 > p.y) || x < r.x || y < r.y || x + 2 > r.x + r.w || y + 2 > r.y + r.h;
  const want = [[1, 3], [4, 3], [7, 3], [1, 6], [4, 6], [7, 6]].map(([dx, dy]) => [r.x + dx, r.y + dy]);
  const all = [];
  for (let y = r.y; y + 2 <= r.y + r.h; y++) for (let x = r.x; x + 2 <= r.x + r.w; x++) all.push([x, y]);
  for (const [x, y] of want) {
    const spot = blocked(x, y) ? all.filter(([ax, ay]) => !blocked(ax, ay)).sort((a, b) => Math.hypot(a[0] - x, a[1] - y) - Math.hypot(b[0] - x, b[1] - y))[0] : [x, y];
    if (spot) list.push({ i: list.length, x: spot[0], y: spot[1], w: 2, h: 2 });
  }
  plotCache2 = { G, list };
  return list;
}
// 一塊土地裡 6 個種子的位置（3 × 2）
const slotPos2 = (pl, j) => ({ x: pl.x + 0.38 + (j % 3) * 0.62, y: pl.y + 0.55 + Math.floor(j / 3) * 0.9 });
const growSecs2 = k => FARM2_TIERS[FRUIT2[k].t].grow;
const ripe2 = c => !!c && c.g >= growSecs2(c.s);

// ---------- 每一幀：長大、補貨、時光沙漏果 ----------
function updateFarm2(dt) {
  const F = farm2();
  if (F.day !== G.day) restockFarm2();
  if (F.cut > 0 && G.phase === 'night') {   // 時光沙漏果：今晚縮短
    G.t = Math.min(NIGHT_LEN - 0.5, G.t + F.cut);
    toast(`⏳ 時光沙漏果：今晚縮短了 ${Math.round(F.cut)} 秒！`, 'good');
    F.cut = 0;
  }
  for (let i = 0; i < F.n; i++) for (const c of F.plots[i]) {
    if (!c || !c.w || ripe2(c)) continue;
    c.g += dt;
    if (ripe2(c)) {
      const n = F.plots[i].filter(ripe2).length, all = F.plots[i].filter(Boolean).length;
      if (n === all) toast(`🌱 第 ${i + 1} 塊土地的水果都成熟了，可以收成！`, 'good');
    }
  }
}

// ---------- 互動（看著按 E／點互動鈕） ----------
function addTargetsFarm2(cands) {
  const p = G.p, F = farm2();
  // 花園商人（跟神秘商人一樣，白天才在）
  if (merchantHere()) {
    const md = Math.hypot(GARDEN2_POS.x - p.x, GARDEN2_POS.y - p.y);
    if (md < 1.7 && (lookAngle(GARDEN2_POS.x, GARDEN2_POS.y) < 1.0 || md < 0.7)) cands.push({ d: md - 0.6, id: 'garden2', label: '花園商人：買種子、買土地、賣水果', hold: 0, action: openGardenShop2 });
  }
  // 水井：用水桶接水
  const well = FURN.find(f => f.type === 'well');
  if (well && F.n > 0 && F.water < WATER2_MAX) {
    const rd = rectDist(p.x, p.y, well);
    if (rd < 1.15 && (lookAngle(well.x + well.w / 2, well.y + well.h / 2) < 1.1 || rd < 0.35))
      cands.push({ d: rd - 0.2, id: 'well2', label: '用水桶接水', sub: `水桶：${F.water}／${WATER2_MAX}（一個種子澆一次）`, hold: 0.8, action: fetchWater2 });
  }
  // 土地
  const sel = G.selId && ITEMS[G.selId] && ITEMS[G.selId].kind === 'seed2' ? ITEMS[G.selId] : null;
  for (const pl of farmPlots2()) {
    const rd = rectDist(p.x, p.y, pl), cx = pl.x + 1, cy = pl.y + 1;
    if (rd > 0.9 || (rd > 0 && lookAngle(cx, cy) > 1.2)) continue;
    const d = rd + lookAngle(cx, cy) * 0.9 - 0.1, cells = F.plots[pl.i];
    if (pl.i >= F.n) {
      if (pl.i === F.n) cands.push({ d, id: 'plot2buy', label: `買下第 ${pl.i + 1} 塊土地（🪙 ${PLOT2_PRICE[pl.i]}）`, sub: G.coins >= PLOT2_PRICE[pl.i] ? '一塊土地可以種 6 個種子' : `硬幣不夠（你有 ${G.coins || 0}）`, hold: 0.6, action: () => buyPlot2() });
      else cands.push({ d: d + 0.2, id: 'plot2locked', label: `第 ${pl.i + 1} 塊土地（🪙 ${PLOT2_PRICE[pl.i]}）`, sub: `要先買第 ${F.n + 1} 塊` });
      continue;
    }
    const ripe = cells.filter(ripe2).length, dry = cells.filter(c => c && !c.w).length, empty = cells.filter(c => !c).length;
    if (ripe) cands.push({ d, id: 'plot2harv', label: `收成（${ripe} 個成熟了）`, hold: 0.5, action: () => harvestPlot2(pl.i) });
    else if (dry && F.water > 0) cands.push({ d, id: 'plot2water', label: `澆水（${dry} 個還沒澆）`, sub: `水桶：${F.water}／${WATER2_MAX}`, hold: 0.6, action: () => waterPlot2(pl.i) });
    else if (empty && sel) cands.push({ d, id: 'plot2plant', label: `種下${sel.name}`, sub: `這塊還有 ${empty} 個空位`, hold: 0, action: () => plantSeed2(pl.i, sel.fruit) });
    else if (empty && seedsOwned2().length) cands.push({ d, id: 'plot2plant', label: '種種子', sub: `這塊還有 ${empty} 個空位`, hold: 0, action: () => openPlant2(pl.i) });
    else if (dry) cands.push({ d, id: 'plot2dry', label: `${dry} 個種子還沒澆水`, sub: '去水井用水桶接水' });
    else if (cells.some(Boolean)) {
      const left = Math.max(...cells.filter(Boolean).map(c => growSecs2(c.s) - c.g));
      cands.push({ d, id: 'plot2grow', label: `第 ${pl.i + 1} 塊土地：長大中`, sub: `還要 ${left >= 60 ? Math.ceil(left / 60) + ' 分鐘' : Math.ceil(left) + ' 秒'}` });
    } else cands.push({ d, id: 'plot2empty', label: `第 ${pl.i + 1} 塊土地（空的）`, sub: '跟花園商人買種子' });
  }
}
const seedsOwned2 = () => FRUITS2.filter(f => G.inv['s2_' + f.k] > 0);

function buyPlot2() {
  const F = farm2(), price = PLOT2_PRICE[F.n];
  if (F.n >= PLOT2_PRICE.length || (G.coins || 0) < price) return false;
  G.coins -= price; F.n++;
  Sound.play('install');
  toast(`🟫 買下第 ${F.n} 塊土地了！在溫室裡，一塊可以種 6 個種子。`, 'good');
  return true;
}
function plantSeed2(i, k) {
  const F = farm2(), cells = F.plots[i], j = cells.indexOf(null);
  if (i >= F.n || j < 0 || !(G.inv['s2_' + k] > 0)) return false;
  removeItem('s2_' + k);
  cells[j] = { s: k, w: k === 'crystal' ? 1 : 0, g: 0 };   // 永凍水晶梨不用澆水
  Sound.play('place');
  return true;
}
function openPlant2(i) {
  openModal(`🌱 種在第 ${i + 1} 塊土地`, () => {
    const empty = farm2().plots[i].filter(c => !c).length, list = seedsOwned2();
    if (!list.length) return '<p class="hint">沒有種子了，跟花園商人買。</p>';
    return `<p class="hint">這塊土地還有 ${empty} 個空位。</p><div class="f2list">` + list.map(f => `<div class="f2row t${f.t}"><div class="f2ic">${seedSVG2(f, '2.2em')}</div>` +
      `<div class="f2tx"><b>${f.name}種子 ×${G.inv['s2_' + f.k]}</b>${tierTag2(f.t)}<small>${growSecs2(f.k) < 60 ? growSecs2(f.k) + ' 秒' : growSecs2(f.k) / 60 + ' 分鐘'}成熟${f.k === 'crystal' ? '・不用澆水' : ''}</small></div>` +
      `<button data-act="p1:${f.k}" ${empty ? '' : 'disabled'}>種 1 個</button><button data-act="pall:${f.k}" ${empty > 1 && G.inv['s2_' + f.k] > 1 ? '' : 'disabled'}>種滿</button></div>`).join('') + '</div>';
  }, act => {
    const [a, k] = act.split(':');
    if (a === 'p1') plantSeed2(i, k);
    else if (a === 'pall') while (plantSeed2(i, k));
    if (!farm2().plots[i].includes(null)) closeModal();
  }, '好了');
}
function fetchWater2() {
  const F = farm2();
  F.water = WATER2_MAX;
  Sound.play('splash');
  toast(`🪣 從水井接滿一桶水（可以澆 ${WATER2_MAX} 個種子）。`, 'good');
}
function waterPlot2(i) {
  const F = farm2();
  let n = 0;
  for (const c of F.plots[i]) if (c && !c.w && F.water > 0) { c.w = 1; F.water--; n++; }
  if (n) { Sound.play('splash'); toast(`💧 澆了 ${n} 個種子${F.water ? `，水桶還剩 ${F.water}` : '，水桶空了'}。`); }
  return n;
}
function harvestPlot2(i) {
  const F = farm2(), got = [];
  F.plots[i].forEach((c, j) => {
    if (!ripe2(c)) return;
    const f = FRUIT2[c.s], n = FARM2_TIERS[f.t].yield;
    gainItem('f2_' + f.k, n);
    const g = got.find(o => o.k === f.k);   // 同一種水果合在一起（蘋果 ×4）
    if (g) g.n += n; else got.push({ k: f.k, n });
    F.plots[i][j] = null;
  });
  if (!got.length) return 0;
  got.sort((a, b) => FRUIT2[a.k].t - FRUIT2[b.k].t);
  Sound.play(got.some(g => FRUIT2[g.k].t >= 4) ? 'win' : 'pickup');
  showHarvest2(got);
  return got.length;
}

// ---------- 收成動畫：畫面中間是水果名字和水果，旁邊有等級顏色的光圈；skip 跳過 ----------
let harvRender2 = null;
function showHarvest2(got) {
  const list = got.slice();
  let cur = list.shift(), timer = 0;
  const next = () => { cur = list.shift(); if (!cur) { clearInterval(timer); closeModal(); } };
  harvRender2 = () => {
    if (!cur) return '';
    const f = FRUIT2[cur.k];
    return `<div class="f2harv t${f.t}"><div class="f2name">${f.name}${cur.n > 1 ? ' ×' + cur.n : ''}</div>${tierTag2(f.t)}` +
      `<div class="f2stage"><div class="f2ring"></div><div class="f2glow"></div><div class="f2fruit">${fruitSVG2(f, '100%')}</div></div>` +
      `<div class="f2eff">${effTxt2(f)}${f.fx && f.k !== 'crystal' ? '<br>' + f.fx : ''}</div>` +
      `<div class="btns"><button data-act="skip">skip ⏭${list.length ? `（還有 ${list.length} 個）` : ''}</button></div></div>`;
  };
  openModal('🌱 收成了！', harvRender2, act => { if (act === 'skip') next(); }, '收進背包');
  // 不按 skip 也會自己換下一個；視窗被關掉（收進背包）就停
  timer = setInterval(() => {
    if (modalRender !== harvRender2 || $('modal').classList.contains('hidden')) { clearInterval(timer); return; }
    next(); if (cur) refreshModal();
  }, 2600);
}

// ---------- 花園商人：種子（一格一格往下排）、土地、收購水果 ----------
function openGardenShop2() {
  const F = farm2();
  if (F.day !== G.day) restockFarm2();
  openModal('🌻 花園商人', () => {
    const seeds = FRUITS2.map(f => {
      const T = FARM2_TIERS[f.t], left = F.stock[f.k] || 0, can = left > 0 && (G.coins || 0) >= T.price;
      return `<div class="f2row t${f.t}${left ? '' : ' none'}"><div class="f2ic">${seedSVG2(f, '2.2em')}</div>` +
        `<div class="f2tx"><b>${f.name}種子</b>${tierTag2(f.t)}<small>${effTxt2(f)}${f.fx ? `<br><i>${f.fx}</i>` : ''}</small><small class="f2p">${Math.round(T.chance * 100)}% 機率・${T.grow < 60 ? T.grow + ' 秒' : T.grow / 60 + ' 分鐘'}成熟</small></div>` +
        `<div class="f2qty">${left}個</div><button data-act="buy:${f.k}" ${can ? '' : 'disabled'}>買 🪙${T.price}</button></div>`;
    }).join('');
    const land = F.n < PLOT2_PRICE.length
      ? `<div class="f2row land"><div class="f2ic">🟫</div><div class="f2tx"><b>第 ${F.n + 1} 塊土地</b><small>在溫室裡，一塊種 6 個種子（買了 ${F.n}／${PLOT2_PRICE.length} 塊）</small></div><div class="f2qty"></div><button data-act="land" ${(G.coins || 0) >= PLOT2_PRICE[F.n] ? '' : 'disabled'}>買 🪙${PLOT2_PRICE[F.n]}</button></div>`
      : '<p class="hint">6 塊土地都買下來了。</p>';
    const fruits = FRUITS2.filter(f => G.inv['f2_' + f.k] > 0).map(f => {
      const n = G.inv['f2_' + f.k], v = FARM2_TIERS[f.t].sell;
      return `<div class="f2row t${f.t}"><div class="f2ic">${fruitSVG2(f, '2.2em')}</div><div class="f2tx"><b>${f.name} ×${n}</b>${tierTag2(f.t)}<small>一個 🪙${v}</small></div>` +
        `<button data-act="sell:${f.k}">賣 1 個</button><button data-act="sellall:${f.k}" ${n > 1 ? '' : 'disabled'}>全部 🪙${v * n}</button></div>`;
    }).join('');
    return `<p class="hint">「種子是今天早上才補的，稀有的可遇不可求……成熟的水果我也收。天黑之前我就回去了。」</p>` +
      `<h4 class="f2h">種子</h4><div class="f2list">${seeds}</div><h4 class="f2h">土地</h4><div class="f2list">${land}</div>` +
      `<h4 class="f2h">賣水果</h4>${fruits ? `<div class="f2list">${fruits}</div>` : '<p class="hint">背包裡沒有水果。種在溫室的土地上，成熟了就可以收成。</p>'}`;
  }, act => {
    const [a, k] = act.split(':');
    if (a === 'buy') {
      const T = FARM2_TIERS[FRUIT2[k].t];
      if (!(F.stock[k] > 0) || (G.coins || 0) < T.price) return;
      G.coins -= T.price; F.stock[k]--;
      gainItem('s2_' + k);
      Sound.play('pickup');
    } else if (a === 'land') buyPlot2();
    else if (a === 'sell' || a === 'sellall') sellFruit2(k, a === 'sell' ? 1 : G.inv['f2_' + k]);
  });
}
function sellFruit2(k, n) {
  n = Math.min(n, G.inv['f2_' + k] || 0);
  if (n <= 0) return 0;
  removeItem('f2_' + k, n);
  addCoins(FARM2_TIERS[FRUIT2[k].t].sell * n);
  Sound.play('pickup');
  return n;
}

// ---------- 物品欄選著種子、水果按 Q ----------
function useFarm2(id) {
  const it = ITEMS[id];
  if (it.kind === 'seed2') {
    const t = G.target;
    if (t && t.id === 'plot2plant' && t.action) { t.action(); return; }
    toast(isW2() ? '🌱 種子要種在溫室的土地上：看著買下來的土地按 E。' : '🌱 種子要帶回第二世界的溫室才能種。');
    return;
  }
  // 吃水果：♡、飢餓、san，夢幻級另外有特殊效果
  const p = G.p, f = FRUIT2[it.fruit];
  makeNoise(3);
  p.hp = Math.min(100, p.hp + f.hp); p.hunger = Math.min(100, p.hunger + f.hunger); p.san = Math.min(100, p.san + f.san);
  G.eat = { id, t: 0.7 };
  removeItem(id); Sound.play('eat');
  let extra = '';
  if (f.k === 'eclipse') {
    const lv = p.flashLv || 1;
    if (lv < FLASH_MAX) {
      p.flashLv = lv + 1; markFlash(lv + 1); invDirty = true;
      Sound.play('cardLegend');
      extra = `🌘 手電筒升級成第 ${lv + 1} 級的${FLASH_TIERS[lv + 1].name}！`;
    } else extra = '手電筒已經是最高級了。';
  } else if (f.k === 'hourglass') {
    const s = randi(15, 20);
    if (G.phase === 'night') { G.t = Math.min(NIGHT_LEN - 0.5, G.t + s); extra = `⏳ 今晚縮短了 ${s} 秒！`; }
    else { farm2().cut += s; extra = `⏳ 今晚會縮短 ${s} 秒。`; }
  }
  toast(`吃了${f.name}（${effTxt2(f)}）${extra ? '　' + extra : ''}`, extra ? 'good' : '');
}

// ---------- 畫面的樣式（放在這裡，不動 style.css） ----------
(() => {
  const st = document.createElement('style');
  st.textContent = `
.f2list{display:flex;flex-direction:column;gap:6px;margin:4px 0 10px}
.f2row{display:flex;align-items:center;gap:10px;padding:6px 8px;border-radius:10px;background:rgba(255,255,255,.05);border:3px solid #3cc85a}
.f2row.t1{border-color:#3cc85a}.f2row.t2{border-color:#3a8cff}.f2row.t3{border-color:#ff6f61}
.f2row.t4{border-image:linear-gradient(90deg,#ff1744,#ffd54f,#00e676,#00b0ff,#d500f9) 1}
.f2row.t5{border-image:linear-gradient(90deg,#2a0a5a,#8a4dff,#f2c14e,#8a4dff,#2a0a5a) 1;background:linear-gradient(90deg,rgba(60,20,120,.35),rgba(242,193,78,.12))}
.f2row.land{border-color:#8a5a32}.f2row.none{opacity:.7}
.f2ic{width:2.6em;height:2.6em;display:flex;align-items:center;justify-content:center;font-size:1.4em;flex:none}
.f2ic svg{width:100%;height:100%}
.f2tx{flex:1;min-width:0;text-align:left}.f2tx b{margin-right:6px}.f2tx small{display:block;opacity:.85}.f2tx small i{color:#f2c14e;font-style:normal}.f2p{font-size:.85em;opacity:.6!important}
.f2qty{min-width:3em;text-align:right;font-weight:bold}
.f2row button{min-width:4.2em}.f2row button:disabled{filter:grayscale(1);opacity:.45}
.f2tag{display:inline-block;padding:0 6px;border-radius:6px;font-size:.8em;color:#111;background:#3cc85a;vertical-align:middle}
.f2tag.t2{background:#3a8cff;color:#fff}.f2tag.t3{background:#ff6f61}.f2tag.t4{background:linear-gradient(90deg,#ff1744,#ffd54f,#00e676,#00b0ff,#d500f9);color:#fff;text-shadow:0 0 2px #000}
.f2tag.t5{background:linear-gradient(90deg,#3a1080,#8a4dff,#f2c14e);color:#fff;text-shadow:0 0 2px #000}
.f2h{margin:8px 0 2px;text-align:left;opacity:.8}
.f2harv{text-align:center;padding:4px 0}
.f2name{font-size:1.8em;font-weight:bold;letter-spacing:.06em;animation:f2pop .5s ease-out}
.f2stage{position:relative;width:min(56vw,240px);height:min(56vw,240px);margin:8px auto}
.f2ring{position:absolute;inset:0;border-radius:50%;--c:#3cc85a;background:conic-gradient(from 0deg,transparent,var(--c),transparent 30%,var(--c) 50%,transparent 65%,var(--c) 85%,transparent);-webkit-mask:radial-gradient(circle,transparent 52%,#000 54%,#000 70%,transparent 72%);mask:radial-gradient(circle,transparent 52%,#000 54%,#000 70%,transparent 72%);animation:f2spin 2.4s linear infinite}
.f2glow{position:absolute;inset:10%;border-radius:50%;background:radial-gradient(circle,var(--c,#3cc85a) 0,transparent 68%);opacity:.55;animation:f2pulse 1.2s ease-in-out infinite alternate}
.f2fruit{position:absolute;inset:24%;animation:f2pop .55s cubic-bezier(.2,1.6,.4,1)}
.f2harv.t2 .f2ring,.f2harv.t2 .f2glow{--c:#3a8cff}.f2harv.t3 .f2ring,.f2harv.t3 .f2glow{--c:#ff6f61}
.f2harv.t4 .f2ring{background:conic-gradient(#ff1744,#ffd54f,#00e676,#00b0ff,#d500f9,#ff1744)}.f2harv.t4 .f2glow{--c:#ffd54f}
.f2harv.t5 .f2ring{background:conic-gradient(#2a0a5a,#8a4dff,#f2c14e,#fff4c0,#f2c14e,#8a4dff,#2a0a5a)}.f2harv.t5 .f2glow{--c:#8a4dff}
.f2eff{opacity:.9;margin:4px 0 8px}
@keyframes f2spin{to{transform:rotate(360deg)}}
@keyframes f2pulse{from{transform:scale(.9);opacity:.35}to{transform:scale(1.08);opacity:.7}}
@keyframes f2pop{from{transform:scale(.2);opacity:0}to{transform:scale(1);opacity:1}}
`;
  document.head.appendChild(st);
})();
