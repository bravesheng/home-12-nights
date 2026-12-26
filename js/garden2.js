// ====================================================================
// 第二世界的天氣、變異、噴水池、挫冰、找得到的硬幣（設計師第十二次紙條，docs/designer-notes-12.md）
//   乾旱天：一整天，花園裡綠油油的地方枯萎（溫室裡的不會），太陽底下越來越熱，吃挫冰、水果恢復涼爽；水果有機率變異成「烈日」
//   古雪：遠古留下來的黑色的雪，比一般的雪更冰，一次下 30～60 秒，躲進溫室或拿著蠟燭回溫；水果小機率變異成「古雪」
//   萬物甦醒的紅月晚上：水果有機率變異成「血月」
// 狀態：G.wx2 = { d: 哪一天的, dry: 今天乾旱, snow: [{ ph: 'day'／'night', at: 第幾秒開始, dur: 下幾秒 }] }（存檔記著；跟朋友一起玩照房主的，netshare.js 的 'wx'）
//   G.p.heat2：-100（凍僵）～0（剛好）～100（中暑），畫面上是左上角狀態列的溫度計
// 3D（枯萎、黑雪、天空、噴水池、結冰的怪物）在 render3d.js 最後面「第二世界的天氣」那一段。
// ====================================================================
const DRY2_CHANCE = 0.26, SNOW2_CHANCE = 0.45;            // 第 2 天開始：乾旱天、下古雪的機率（乾旱天不下雪）
const MUT2_RATE = { d: 0.0009, s: 0.003, b: 0.0008 };     // 每一株每秒變異的機率：乾旱一整天約 15%、一場古雪約 13%、紅月一晚約 11%
const HEAT2_UP = 0.8, SNOW2_COLD = 2.6;                   // 每秒變熱、變冷多少（一般的雪每秒 0.8～2，古雪更冰）
const SHADE2 = ['attic', 'storage', 'basement'];          // 有遮蔭的地方：紫藤花架、園丁小屋、樹根洞穴
const ICE2_PRICE = 6;

ITEMS.ice2 = {
  name: '挫冰', kind: 'food', hp: 6, hunger: 10, san: 14, cool: 75, desc: '乾旱天的救星：馬上恢復涼爽、♡+6、飢餓+10、san+14',
  icon: '<svg viewBox="0 0 36 36" width="1.15em" height="1.15em" style="display:block;margin:auto"><path d="M7 20 h22 l-4 12 h-14z" fill="#8fc4dc" stroke="#4a7a94" stroke-width=".8"/><path d="M6 20 C8 8 14 4 18 4 C22 4 28 8 30 20Z" fill="#eef6fb"/><path d="M10 13 C13 7 16 5 18 5 C21 5 25 8 27 13 C24 17 21 12 18 15 C15 18 12 14 10 13Z" fill="#d8323c"/><g fill="#fff" opacity=".9"><circle cx="12" cy="17" r="1"/><circle cx="17" cy="18" r="1.2"/><circle cx="23" cy="17" r="1"/><circle cx="20" cy="10" r=".8"/></g><path d="M25 6 l5 -4" stroke="#c8c8c8" stroke-width="1.8" stroke-linecap="round"/><path d="M6 20 h24" stroke="#4a7a94" stroke-width="1.4"/></svg>',
};
ITEM_ORDER.splice(ITEM_ORDER.indexOf('cocoa'), 0, 'ice2');

const inGreenhouse2 = (x, y) => { const g = GARDEN_W2.greenhouse; return x >= g.x0 && x < g.x1 + 1 && y >= g.y0 && y < g.y1 + 1; };
const dry2 = () => !!(G && G.wx2 && G.wx2.dry && isW2());
const snowNow2 = () => (G && G.wx2 && isW2() ? G.wx2.snow.find(s => s.ph === G.phase && G.t >= s.at && G.t < s.at + s.dur) || null : null);
const blood2 = () => isW2() && !!G.ev.blood && G.phase === 'night';

// 每天早上決定今天的天氣：第 1 天一定是普通的好天氣（先認識花園）
function makeWeather2() {
  const wx = { d: G.day, dry: 0, snow: [] };
  if (G.forceDry) wx.dry = 1;
  else if (G.day > 1 && !G.forceSnow && Math.random() < DRY2_CHANCE) wx.dry = 1;
  if (G.forceSnow) wx.snow.push({ ph: G.phase, at: G.t + 2, dur: 60 });
  else if (G.day > 1 && !wx.dry && Math.random() < SNOW2_CHANCE) {
    const ph = Math.random() < 0.5 ? 'day' : 'night', dur = randi(30, 60);
    wx.snow.push({ ph, at: Math.round(rand(20, (ph === 'day' ? DAY_LEN : NIGHT_LEN) - dur - 15)), dur });
  }
  G.wx2 = wx;
}
const saveWx2 = () => (G.wx2 && !G.forceDry && !G.forceSnow ? G.wx2 : undefined);
function loadWx2(s) {
  const n = v => Number.isFinite(+v);
  G.wx2 = s && n(s.d) && Array.isArray(s.snow) ? { d: +s.d, dry: s.dry ? 1 : 0, snow: s.snow.filter(o => o && (o.ph === 'day' || o.ph === 'night') && n(o.at) && n(o.dur)).slice(0, 3).map(o => { const dur = clamp(+o.dur, 1, 60); return { ph: o.ph, at: Math.min(+o.at, Math.max(5, (o.ph === 'day' ? DAY_LEN : NIGHT_LEN) - dur - 15)), dur }; }) } : null;
}

// ---------- 每一幀 ----------
function updateGarden2(dt) {
  const p = G.p, ev = G.ev;
  if (!G.wx2 || G.wx2.d !== G.day) makeWeather2();
  if (ev.wx2Told !== G.day + ':' + G.wx2.dry) {   // 今天是乾旱天：早上說一次
    ev.wx2Told = G.day + ':' + G.wx2.dry;
    if (G.wx2.dry && G.phase === 'day') {
      toast('☀️ 今天是乾旱天！花園裡的草木都枯了，太陽底下會越來越熱：吃挫冰（花園商人有賣）或水果恢復涼爽，躲到紫藤花架、樹根洞穴也會涼一點。', 'warn');
      for (const id of ['fridge', 'kcab']) { const c = G.containers[id]; if (c && !c.items.includes('ice2')) c.items.push('ice2'); }   // 自動販賣機、野餐籃裡有冰
    }
  }
  const snow = snowNow2();
  if (!!snow !== !!ev.snow2) {
    ev.snow2 = !!snow;
    if (snow) { showBig('古雪', '遠古留下來的黑色的雪，比一般的雪更冰'); Sound.play('wind'); toast('🖤 下起了黑色的古雪……快躲進溫室，或拿著蠟燭取暖！這時候種在土裡的水果有小機率變異。', 'warn'); }
    else toast('🖤 古雪停了。');
  }
  updateHeat2(dt, snow);
  if (mode !== 'play') return;
  mutate2(dt, snow);
  if (G.wash2 && (G.wash2.t -= dt) <= 0) G.wash2 = null;
}

// 溫度計：乾旱的白天在太陽底下變熱、古雪在外面變冷，不然慢慢回到剛好
function updateHeat2(dt, snow) {
  const p = G.p, ev = G.ev, x = Math.floor(p.x), y = Math.floor(p.y), room = inMap(x, y) ? roomGrid[y][x] : null;
  const glass = inGreenhouse2(p.x, p.y), shade = !!room && SHADE2.includes(room.id), sun = dry2() && G.phase === 'day';
  let h = p.heat2 || 0, rate = h > 0 ? -2 : h < 0 ? 3 : 0;   // 平常：熱的慢慢降、冷的慢慢回溫
  if (sun) rate = shade ? (h > 25 ? -1 : 0.2) : glass ? HEAT2_UP * 0.6 : HEAT2_UP;
  else if (snow && !glass) {
    rate = -SNOW2_COLD * (shade ? 0.5 : 1);
    if (candleHeld()) rate = h < -10 ? 2 : 0;   // 手上的蠟燭擋得住
  }
  const was = h;
  h += rate * dt;
  if (!sun && !(snow && !glass) && was * h < 0) h = 0;   // 回到剛好就停
  p.heat2 = h = clamp(h, -100, 100);
  const heatK = clamp((h - 70) / 30, 0, 1), coldK = clamp((-h - 60) / 40, 0, 1);
  if (heatK > 0) { p.san -= 0.8 * heatK * D().san * dt; if (h >= 92) p.hp -= 1.4 * D().dmg * dt; }
  if (coldK > 0) { p.san -= 0.8 * coldK * D().san * dt; if (h <= -92) p.hp -= 2.2 * D().dmg * dt; }
  if (h > 70 && !ev.hotTip) { ev.hotTip = 1; toast('🥵 好熱……快中暑了！吃挫冰或水果，或躲到有遮蔭的地方。', 'warn'); }
  if (h < -60 && !ev.icyTip) { ev.icyTip = 1; toast('🥶 凍僵了！快躲進溫室，或把蠟燭拿在手上。', 'warn'); }
  if (h < 40) ev.hotTip = 0;
  if (h > -30) ev.icyTip = 0;
  if (p.hp <= 0) gameOver(h > 0 ? 'heat2' : 'snow2');
}
const speedMult2 = () => (Math.abs(G.p.heat2 || 0) >= 80 ? 0.82 : 1);
function coolDown2(n) { const p = G.p; if ((p.heat2 || 0) > 0) { p.heat2 = Math.max(0, p.heat2 - n); Sound.play('splash', 0.35); } }

// 變異：稀有的天氣會蓋過普通的（烈日 → 古雪 → 血月），一株變異了就一直是那個樣子
function mutate2(dt, snow) {
  const F = farm2(), k = blood2() ? 'b' : snow ? 's' : dry2() && G.phase === 'day' ? 'd' : '';
  if (!k) return;
  for (let i = 0; i < F.n; i++) F.plots[i].forEach((c, j) => { if (c && c.w && Math.random() < MUT2_RATE[k] * dt) mutatePlant2(i, j, k); });
}
function mutatePlant2(i, j, k) {
  const c = farm2().plots[i][j];
  if (!c || (c.m && MUT2[c.m].rank >= MUT2[k].rank)) return false;
  c.m = k;
  const pl = farmPlots2()[i], sp = slotPos2(pl, j), n = parseInt(MUT2[k].col.slice(1), 16), col = [n >> 16, (n >> 8) & 255, n & 255];
  for (let q = 0; q < 14; q++) G.fx.push({ type: 'spark', x: sp.x + rand(-0.2, 0.2), y: sp.y + rand(-0.2, 0.2), h: rand(0.2, 0.6), vx: rand(-0.2, 0.2), vy: rand(-0.2, 0.2), vh: rand(0.3, 0.9), life: 1.2, max: 1.2, color: col });
  Sound.play('cardLegend', 0.6);
  toast(`✨ 第 ${i + 1} 塊土地的${FRUIT2[c.s].name}變異了：「${MUT2[k].name}${FRUIT2[c.s].name}」！賣價 ${MUT2[k].mult} 倍。`, 'good');
  return true;
}

// ---------- 噴水池：把手上的水果放進去洗，賣價變高，每天只有一次機會 ----------
function addTargetsGarden2(cands) {
  const p = G.p, F = farm2(), ft = FURN.find(f => f.type === 'fountain');
  if (!ft) return;
  const rd = rectDist(p.x, p.y, ft), cx = ft.x + ft.w / 2, cy = ft.y + ft.h / 2;
  if (rd > 1.15 || (lookAngle(cx, cy) > 1.1 && rd > 0.35)) return;
  const id = G.selId, it = id && G.inv[id] > 0 ? ITEMS[id] : null, d = rd + lookAngle(cx, cy) * 0.5 - 0.1;
  if (F.wash === G.day) cands.push({ d, id: 'wash2', label: '噴水池', sub: '今天洗過水果了，每天只有一次機會' });
  else if (!it || it.kind !== 'fruit2') cands.push({ d, id: 'wash2', label: '噴水池', sub: `把水果拿在手上，就能放進去洗：賣價 ${WASH2_MULT} 倍，每天一次` });
  else if (it.wash) cands.push({ d, id: 'wash2', label: '噴水池', sub: `${it.name}已經很乾淨了，換一顆還沒洗過的` });
  else cands.push({ d, id: 'wash2', label: `把${it.name}放進去洗`, sub: `賣價 ${WASH2_MULT} 倍，每天只有一次機會`, hold: 1, action: () => washFruit2(id) });
}
function washFruit2(id) {
  const F = farm2(), it = ITEMS[id];
  if (F.wash === G.day || !(G.inv[id] > 0) || !it || it.kind !== 'fruit2' || it.wash) return false;
  F.wash = G.day;
  const to = fruitId2(it.fruit, it.mut, 1), before = fruitValue2(id);
  removeItem(id); addItem(to); G.selId = to; G.handEmpty = false;
  G.wash2 = { k: it.fruit, m: it.mut, t: 2.6 };   // 3D：水果在水裡轉一轉
  const ft = FURN.find(f => f.type === 'fountain');
  if (ft) for (let i = 0; i < 26; i++) { const a = rand(0, 7); G.fx.push({ type: 'spark', x: ft.x + ft.w / 2 + Math.cos(a) * rand(0.3, 0.8), y: ft.y + ft.h / 2 + Math.sin(a) * rand(0.3, 0.8), h: 0.5, vx: Math.cos(a) * 0.4, vy: Math.sin(a) * 0.4, vh: rand(0.6, 1.4), life: 0.8, max: 0.8, color: [190, 230, 255] }); }
  Sound.play('splash');
  toast(`⛲ ${it.name}洗得亮晶晶的！賣價 🪙${before} → 🪙${fruitValue2(to)}。`, 'good');
  invDirty = true;
  return true;
}

// ---------- 挫冰：花園商人那裡買得到 ----------
const iceRow2 = () => `<div class="f2list"><div class="f2row land" style="border-color:#7ac8f0"><div class="f2ic">${ITEMS.ice2.icon}</div><div class="f2tx"><b>挫冰</b><small>${ITEMS.ice2.desc}</small></div><div class="f2qty"></div><button data-act="ice" ${(G.coins || 0) >= ICE2_PRICE ? '' : 'disabled'}>買 🪙${ICE2_PRICE}</button></div></div>`;
function buyIce2() {
  if ((G.coins || 0) < ICE2_PRICE) return false;
  G.coins -= ICE2_PRICE; gainItem('ice2'); Sound.play('pickup');
  return true;
}

// ---------- 錢可以找到的地方變多：可以搜索的地方大多有硬幣，花園的地上也有；一個地方 1～5 元 ----------
const COIN2_SPOTS = 7;
const coinQty2 = () => randi(1, 5);
function stockCoins2() {
  for (const f of FURN) { const c = f.loot && G.containers[f.id]; if (c && !c.items.includes('coin') && Math.random() < 0.75) c.items.push('coin'); }
  G.pickups = G.pickups.filter(pk => !pk.c2);
  const rooms = ROOMS.filter(r => r.id !== 'bedroom');
  for (let i = 0, k = 0; i < 200 && k < COIN2_SPOTS; i++) {
    const r = rooms[(k + randi(0, 2)) % rooms.length], x = randi(r.x, r.x + r.w - 1) + 0.5, y = randi(r.y, r.y + r.h - 1) + 0.5;
    if (!walkable(x, y) || G.pickups.some(pk => Math.hypot(pk.x - x, pk.y - y) < 3)) continue;
    G.pickups.push({ x, y, id: 'coin', n: coinQty2(), t: Math.random() * 6, keep: 1, c2: 1 }); k++;
  }
}

// ---------- 永凍水晶梨：40 秒內碰到你的怪物結冰（每個世界都有效；game.js 的 updateEnemies 呼叫） ----------
const ICE_SECS = 6;
function frostTouch(e) {
  const p = G.p;
  if (!(p.frostT > 0) || e.iceT > 0 || e.dead || e.spawn > 0) return;
  if (Math.hypot(e.x - p.x, e.y - p.y) > 1.15) return;
  e.iceT = ICE_SECS;
  if (p.grabbed === e && typeof grassRelease === 'function') grassRelease(e, '❄️ 草叢人被凍住了，放開了你的腳。');
  if (e.rm) NetMon.hit(e, 0, 'ice', ICE_SECS, null); else stunMonster(e, ICE_SECS);
  for (let i = 0; i < 16; i++) G.fx.push({ type: 'spark', x: e.x + rand(-0.4, 0.4), y: e.y + rand(-0.4, 0.4), h: rand(0.2, 1.6), vx: rand(-0.4, 0.4), vy: rand(-0.4, 0.4), vh: rand(-0.2, 0.6), life: 0.9, max: 0.9, color: [190, 235, 255] });
  Sound.play('freeze');
  toast(`❄️ ${monsterName2(e)}碰到你，結冰了！`, 'good');
}
const monsterName2 = e => { const b = BESTIARY.find(o => o.kind === e.kind); return b ? b.name : '怪物'; };
function updateFrost(dt) {
  const p = G.p;
  if (p.frostT > 0 && (p.frostT -= dt) <= 0) { p.frostT = 0; toast('❄️ 身上的寒氣散掉了。'); }
}

// ---------- 畫面：溫度計（紙條上畫的太陽到藍色那一條）、熱和冷的邊框、提示 ----------
(() => {
  const st = document.createElement('style');
  st.textContent = `
#heat2Bar .track{position:relative;overflow:visible;background:linear-gradient(90deg,#2a52d8 0%,#7ac0ff 30%,#e8f4e0 50%,#ffc24a 70%,#e8281a 100%);height:9px}
#heat2Mark{position:absolute;top:-4px;width:6px;height:17px;margin-left:-3px;border-radius:3px;background:#fff;box-shadow:0 0 0 1.5px #1a1420,0 0 6px rgba(255,255,255,.7);transition:left .2s}
#heat2Bar.warn #heat2Mark{animation:blink .5s infinite}
#heat2fx{opacity:0;transition:opacity .4s}
`;
  document.head.appendChild(st);
  const bar = document.createElement('div');
  bar.className = 'bar hidden'; bar.id = 'heat2Bar';
  bar.innerHTML = '<span class="ico" id="heat2Ico">🌡️</span><div class="track"><div id="heat2Mark"></div></div>';
  document.getElementById('tempBar').after(bar);   // $ 在 game.js 才有，這時候還沒載入
  const fx = document.createElement('div'); fx.className = 'fxl'; fx.id = 'heat2fx';
  document.getElementById('coldfx').after(fx);
})();
function hudGarden2() {
  const on = isW2() && !!G.wx2, h = G.p.heat2 || 0, sun = on && dry2() && G.phase === 'day', snow = on && !!snowNow2();
  $('heat2Bar').classList.toggle('hidden', !(on && (sun || snow || Math.abs(h) > 2)));
  const k = on ? clamp(h > 0 ? (h - 45) / 55 : (-h - 40) / 60, 0, 1) : 0;
  $('heat2fx').style.opacity = k.toFixed(2);
  if (!on) return;
  $('heat2Mark').style.left = (50 + h / 2) + '%';
  $('heat2Ico').textContent = h > 25 || sun ? '☀️' : '❄️';
  $('heat2Bar').classList.toggle('warn', Math.abs(h) > 75);
  if (k > 0) $('heat2fx').style.background = h > 0 ? 'radial-gradient(ellipse at center,transparent 45%,rgba(255,120,20,.28) 78%,rgba(220,60,0,.55))' : 'radial-gradient(ellipse at center,transparent 45%,rgba(60,80,150,.3) 75%,rgba(10,14,40,.7))';
}
function alertsGarden2() {
  const a = [], s = snowNow2();
  if (dry2() && G.phase === 'day') a.push('☀️ 乾旱天：吃挫冰、水果恢復涼爽');
  if (s) a.push(`🖤 古雪（還有 ${Math.ceil(s.at + s.dur - G.t)} 秒）：躲進溫室`);
  return a;
}
