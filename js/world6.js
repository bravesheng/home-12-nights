'use strict';
// ===== 第六關：褪色遊園（照設計師第九次紙條 docs/sketches/IMG_7619～7621.jpeg 和 docs/sketches/褪色遊園/，設計見 docs/world6-plan.md） =====
// 第二大世界「生存12夜2」的第一關：四周圍著鐵欄杆的廢棄遊樂園。用第五關的戶外引擎（isW5() 在第六關也是 true：沒有天花板、用方塊蓋房子、
// 背包 16 格、寒寂之境的體溫），這個檔案是第六關不一樣的地方（isW6()）：
// 一直都是跑、「走／跑」按鈕變成相機（拍怪物、拍畸變天的怪東西，白天跟人形模特兒商人換錢）、只會出現設計師訂的東西、
// 寶箱（LV1～4 和鑽石寶箱）、天氣（霧天、紅月、寂寒、畸變天）、6 隻新怪物、神秘客戶。
// 這個檔案在 game.js 之前載入，函式裡用到的 G、toast、move… 都是遊戲跑起來之後才呼叫。

// ====================================================================
// 狀態（存在存檔的 w4.w6）：相機、相簿、今天的怪東西、神秘客戶、神仙藥草多出來的血和理智
// ====================================================================
const PHOTO_MAX = 24;
const fresh6 = () => ({ cam: { lv: 1, film: 3 }, photos: [], anoms: [], client: null, earned: 0, shots: 0 });
function w6() { return G.w6 || (G.w6 = fresh6()); }
function save6() {
  const w = w6();
  return { cam: { ...w.cam }, photos: w.photos.slice(-PHOTO_MAX), client: w.client, earned: w.earned, shots: w.shots, over: G.p.over || undefined, chests: G.chests3.map(c => ({ x: c.x, y: c.y, lv: c.lv, open: !!c.open, out: !!c.out })) };
}
function load6(s) {
  G.w6 = fresh6();
  if (!s) return;
  const w = G.w6;
  if (s.cam && CAMERAS[s.cam.lv]) w.cam = { lv: s.cam.lv, film: clamp(s.cam.film | 0, 0, CAMERAS[s.cam.lv].film) };
  if (Array.isArray(s.photos)) w.photos = s.photos.filter(ph => ph && typeof ph.v === 'number').slice(-PHOTO_MAX);
  w.client = s.client || null; w.earned = s.earned || 0; w.shots = s.shots || 0;
  if (s.over) G.p.over = { hp: +s.over.hp || 0, san: +s.over.san || 0 };
  G.chests3 = (s.chests || []).filter(c => CHESTS3[c.lv] && inMap(c.x, c.y) && tiles[c.y][c.x] === 1 && !furnGrid[c.y][c.x]).map(c => ({ ...c, face: 0 }));
  rebuildChestGrid();
}

// ====================================================================
// 雙頭羊硬幣（設計圖：六關的錢長這樣）：一枚古銅色的硬幣，上面一隻兩顆頭的羊
// ====================================================================
const COIN6_SVG = '<svg class="coin6" viewBox="0 0 40 40"><circle cx="20" cy="20" r="18.5" fill="#c9a36a" stroke="#7a5a2c" stroke-width="2"/><circle cx="20" cy="20" r="15" fill="none" stroke="#8a6a3a" stroke-width=".8" stroke-dasharray="1.5 2"/>' +
  '<ellipse cx="21" cy="24" rx="9" ry="6" fill="#a8743e"/><path d="M14 28v6M18 29v6M24 29v6M28 28v6" stroke="#6a4420" stroke-width="2" stroke-linecap="round"/>' +
  '<circle cx="11.5" cy="15.5" r="4.4" fill="#b98548"/><circle cx="19" cy="13.5" r="4.8" fill="#c08c50"/><path d="M8.5 12q-3-3-1 2M22.5 9.5q4-3 2 2.5" stroke="#6a4420" stroke-width="1.6" fill="none" stroke-linecap="round"/>' +
  '<circle cx="10.5" cy="15" r=".8"/><circle cx="13" cy="15" r=".8"/><circle cx="17.6" cy="13" r=".9"/><circle cx="20.6" cy="13" r=".9"/><path d="M17.8 15.8q1.4 1 2.8 0M10.6 17.4q1.1.8 2.2 0" stroke="#3a2410" stroke-width=".8" fill="none"/></svg>';
const coinIcon = () => (isW6() ? COIN6_SVG : '🪙');

// ====================================================================
// 相機（設計圖：把跑／走按鈕用掉，一直都是跑，按鈕變相機。拍到的怪物越高級、拍得越清楚，早上就可以跟商人換錢）
// 一張用 1 張膠卷；相機四級（data.js 的 CAMERAS）：一次能裝 3／6／9／12 張，清晰度（clear）和適應度（多遠 range、多暗 dark 還拍得清楚）一級比一級好。
// 背包裡的膠卷（film6）會自動裝進相機，裝滿了多的留在背包
// ====================================================================
const GRADE_VAL = { soldier: 1, runner: 2, fierce: 3, general: 4, king: 6, judge: 8, rakshasa: 10, yama: 14, fengdu: 20, lord: 30, ruler: 45 };
const camSpec6 = () => CAMERAS[w6().cam.lv];
const gradeOfKind = kind => { const b = BESTIARY.find(o => o.kind === kind); return b ? b.grade : 'soldier'; };
// 清楚度（0～1）：距離（太遠、貼太近都糊）、有沒有對準畫面中間、亮不亮（白天、手電筒照著；晚上沒有光就看相機的適應度）、相機的清晰度
function clarity6(x, y, lit) {
  const p = G.p, cam = camSpec6(), d = Math.hypot(x - p.x, y - p.y), a = lookAngle(x, y);
  if (d > cam.range * 1.7 || a > 0.6) return 0;
  if (castRay(p.x, p.y, Math.atan2(y - p.y, x - p.x), d) < d - 0.4) return 0;   // 被牆擋住了
  const fd = d < 1.2 ? 0.6 : clamp(1.05 - Math.max(0, d - cam.range * 0.35) / (cam.range * 1.35), 0.12, 1);
  const fc = 1 - (a / 0.6) * 0.55;
  const fl = G.phase === 'day' || lit ? 1 : cam.dark;
  return clamp(fd * fc * fl * cam.clear, 0.05, 1);
}
function shoot6() {
  if (!isW6() || mode !== 'play') return;
  const w = w6(), cam = camSpec6(), p = G.p;
  if (w.shotCd > 0) return;
  loadFilm6();
  if (w.cam.film <= 0) { toast('📷 沒有膠卷了。攤位、紙箱、倉庫裡找得到，商人也賣。'); Sound.play('empty'); return; }
  // 先照下來（閃光之前的畫面）
  const img = window.Renderer && Renderer.snap ? Renderer.snap(144, 96) : '';
  w.cam.film--; w.shotCd = 0.9; w.flashT = 0.4; w.shots++;
  Sound.play('shutter'); makeNoise(7);
  const warp = wxOn5('warp');
  let best = null;
  // 閃光：前面 7 公尺內的怪物都被閃到（黑化布偶會鬆手、僵住 2 秒，老師會愣一下），不管有沒有拍清楚
  for (const e of G.enemies) if (!e.dead && Math.hypot(e.x - p.x, e.y - p.y) < 7 && (lookAngle(e.x, e.y) < 1.0 || Math.hypot(e.x - p.x, e.y - p.y) < 1.2)) e.flashed = 2;
  for (const e of G.enemies) {
    if (e.dead || e.spawn > 0.7) continue;
    const q = clarity6(e.x, e.y, flashOn() && inMyBeam(e));
    if (q <= 0) continue;
    const grade = gradeOfKind(e.kind), v = Math.max(1, Math.ceil((GRADE_VAL[grade] || 1) * (0.3 + 0.7 * q) * (1 + 0.04 * ((e.lv || 1) - 1)) * (warp ? 1.5 : 1)));
    if (!best || v > best.v) best = { k: e.kind, name: MONSTER_NAME[e.kind] || '怪物', grade, lv: e.lv || 1, q, v, warp };
  }
  // 畸變天的怪東西：畸形照片
  for (const a of w.anoms) {
    const q = clarity6(a.x, a.y, true);
    if (q <= 0) continue;
    const v = Math.ceil(ANOM6[a.type].val * (0.4 + 0.6 * q));
    a.shot = true;
    if (!best || v > best.v) best = { k: 'anom:' + a.type, name: ANOM6[a.type].name, grade: 'weird', lv: 0, q, v, warp: true };
  }
  if (!best) {
    toast('📷 喀嚓！……照片裡什麼都沒有。對準怪物再拍，越近、越亮、越正越值錢。');
    return;
  }
  const ph = { id: rid4(), day: G.day, k: best.k, name: best.name, grade: best.grade, lv: best.lv, q: Math.round(best.q * 100), v: best.v, warp: best.warp ? 1 : 0, img };
  w.photos.push(ph);
  if (w.photos.length > PHOTO_MAX) w.photos.sort((a, b) => a.v - b.v).shift();   // 相簿滿了：丟掉最不值錢的那張
  const gr = GRADES[ph.grade];
  toast(`📷 喀嚓！拍到了${ph.warp && ph.grade !== 'weird' ? '（畸變的）' : ''}${ph.name}${gr ? `（${gr.name}級）` : '（畸形照片）'}，清楚度 ${ph.q}%，大概值 ${ph.v} 枚硬幣。白天拿去給商人。`, 'item');
  if (!G.ev.photoTip6) { G.ev.photoTip6 = 1; toast('📒 照片收在相簿裡（點物品列上面相機那一行，或鍵盤 O）。怪物越高級、拍得越清楚越值錢；同一種怪物一天賣很多張會越來越便宜。', 'good'); }
  invDirty = true;
}
// 背包裡的膠卷自動裝進相機（裝滿為止）
function loadFilm6() {
  const w = w6(), cap = camSpec6().film;
  while (w.cam.film < cap && G.inv.film6 > 0) { w.cam.film++; removeItem('film6'); }
}
// 畫面上相機按鈕和膠卷數（觸控的「走／跑」按鈕變成相機；鍵盤是 V）
function syncCamHud6() {
  const b = $('trun'), on = isW6();
  if (!b) return;
  const w = on ? w6() : null, key = on ? `c${w.cam.lv}:${w.cam.film}` : 'run';
  if (b.dataset.h !== key) {
    b.dataset.h = key;
    b.innerHTML = on ? `📷<small>${w.cam.film}/${camSpec6().film}</small>` : '🏃<small>走／跑</small>';
    b.style.borderColor = on ? CAMERAS[w.cam.lv].color : '';
    b.classList.toggle('cam6', on);
  }
  const hud = $('cam6');
  if (hud) {
    hud.classList.toggle('hidden', !on);
    const hk = on ? `${w.cam.lv}:${w.cam.film}:${G.inv.film6 || 0}:${w.photos.length}` : '';
    if (on && hud.dataset.k !== hk) { hud.dataset.k = hk; hud.innerHTML = `<span style="color:${CAMERAS[w.cam.lv].color}">📷 ${CAMERAS[w.cam.lv].name}</span>　🎞️ ${w.cam.film}/${camSpec6().film}${G.inv.film6 ? `（＋${G.inv.film6}）` : ''}　📒 ${w.photos.length}`; }
  }
  const sm = $('smilefx'); if (sm) sm.classList.toggle('on', on && w.infect > 0);
  const fx = $('shotfx');
  if (fx) fx.style.opacity = on && w.flashT > 0 ? clamp(w.flashT / 0.4, 0, 1).toFixed(2) : '0';
}

// ====================================================================
// 相簿和賣照片：白天跟人形模特兒商人換錢。同一種東西一次賣很多張，第 2 張起越來越便宜；神秘客戶指定的那一種 2 倍
// ====================================================================
function photoPrices6() {
  const w = w6(), seen = {}, list = [...w.photos].sort((a, b) => b.v - a.v), out = new Map();
  for (const ph of list) {
    const n = seen[ph.k] = (seen[ph.k] || 0) + 1;
    let v = ph.v * Math.pow(0.7, n - 1);
    if (w.client && (w.client.want === ph.k || (w.client.want === 'weird' && ph.grade === 'weird'))) v *= 2;
    out.set(ph, Math.max(1, Math.round(v)));
  }
  return out;
}
function photoCard6(ph, price) {
  const gr = GRADES[ph.grade], cls = gr ? gradeFrame(ph.grade) : 'gf-weird';
  return `<div class="photo6 ${cls}" style="--gc:${gr ? gr.color : '#c8ff5a'}"><div class="ph-img">${ph.img ? `<img src="${ph.img}" alt="">` : '<span>📷</span>'}</div>` +
    `<div class="ph-tx"><b>${ph.name}</b><small>${gr ? gr.name + '級' : '畸形照片'}${ph.lv ? '・Lv.' + ph.lv : ''}${ph.warp && gr ? '・畸變' : ''}</small><small>清楚度 ${ph.q}%・第 ${ph.day} 天</small>${price ? `<em>${COIN6_SVG} ${price}</em>` : ''}</div></div>`;
}
function openAlbum6() {
  openModal('📒 相簿', () => {
    const w = w6();
    const cards = w.photos.length ? [...w.photos].reverse().map(ph => photoCard6(ph, ph.v)).join('') : '<p class="hint">還沒有照片。按相機（鍵盤 V）對著怪物拍。</p>';
    return `<p class="hint">${CAMERAS[w.cam.lv].name}：一次裝 ${camSpec6().film} 張膠卷。照片白天拿去給攤位旁邊的人形模特兒換錢（最多留 ${PHOTO_MAX} 張）。</p><div class="album6">${cards}</div>`;
  }, () => {}, '闔上相簿');
}
function sellPhotos6(which) {
  const w = w6(), prices = photoPrices6();
  let sum = 0, n = 0;
  for (const ph of [...w.photos]) {
    if (which && ph.id !== which) continue;
    sum += prices.get(ph) || 0; n++;
    w.photos.splice(w.photos.indexOf(ph), 1);
  }
  if (!n) return;
  addCoins(sum); w.earned += sum;
  Sound.play('pickup');
  toast(`${n} 張照片換了 ${sum} 枚雙頭羊硬幣。`, 'good');
}

// ====================================================================
// 人形模特兒商人（設計圖：商人是 102627.jpg 的人形模特兒）：穿粉紅碎花旗袍，站在攤位街的攤位旁邊（data.js 的 W6.merchant）。
// 白天看著它按 E：賣照片、買東西。賣的只有設計師訂的那些東西（docs/world6-plan.md）
// ====================================================================
const CAM_PRICE = [0, 0, 18, 40, 80];
function makeStock6() {
  const d = G.day, w = w6(), lv = G.p.flashLv || 1;
  const tiers = [...new Set([Math.min(FIRE_TIER, rollTier(1, d) + 1), Math.min(NORMAL_MAX, rollTier(2, d) + 2), pick([ANGEL_TIER, SLIME_TIER, HEAL_TIER, BAYMAX_TIER])])];
  const foods = ['apple5', 'toast6', 'cheese6', 'drum6', 'coffee6', 'energy6', 'chili6', 'honey6', 'shroom6', 'cotton6', 'popcorn6'];
  const pickN = (a, n) => [...a].sort(() => Math.random() - 0.5).slice(0, n);
  G.stock = [
    { id: 'film6', price: 2, qty: 4 + Math.floor(d / 3) },
    ...(w.cam.lv < CAMERAS.length - 1 ? [{ cam: w.cam.lv + 1, price: CAM_PRICE[w.cam.lv + 1], qty: 1 }] : []),
    ...(lv < FLASH_MAX ? [{ id: FLASH_ITEM[lv + 1], price: [0, 0, 9, 15, 22, 30, 40, 52][lv + 1], qty: 1 }] : []),
    ...tiers.map(t => ({ id: 'bulb' + t, price: BULB_PRICE[t], qty: 1 })),
    { id: 'battery', price: 2, qty: 3 }, { id: 'key', price: 7, qty: 2 },
    ...pickN(foods, 4).map(id => ({ id, price: ITEMS[id].price || 2, qty: 2 })),
    { id: 'bandage', price: 3, qty: 2 }, { id: 'medpack6', price: 6, qty: 1 }, { id: 'flashbulb6', price: 4, qty: 2 },
    ...(d >= 3 ? [{ id: 'herb6', price: 14, qty: 1 }] : []),
    ...[1, 2, 3, 4, 5].map(t => ({ id: 'blk' + t, price: t === 1 ? 1 : Math.ceil(PLANKS[t].price / 2), qty: t >= LAVA_TIER ? 1 : 2, n: 4 })),
  ];
}
const FLASH_ITEM = [null, null, 'strongflash', 'megaflash', 'flash4', 'flash5', 'flash6', 'flash7'];
function openShop6() {
  let tab = w6().photos.length ? 'sell' : 'buy';
  openModal('👗 人形模特兒', () => {
    const w = w6(), prices = photoPrices6();
    const tabs = `<div class="tabs6"><button data-act="tab:sell" class="${tab === 'sell' ? 'on' : ''}">📒 賣照片（${w.photos.length}）</button><button data-act="tab:buy" class="${tab === 'buy' ? 'on' : ''}">🛍️ 買東西</button></div>`;
    const client = w.client ? `<p class="hint client6">🕴️ 攤位旁邊站著一個黑黑的人影……神秘客戶今天想要「<b>${w.client.name}</b>」的照片，出 <b>2 倍</b>的價錢。</p>` : '';
    if (tab === 'sell') {
      let total = 0;
      const cards = [...w.photos].sort((a, b) => (prices.get(b) || 0) - (prices.get(a) || 0)).map(ph => { total += prices.get(ph); return `<div class="sell6">${photoCard6(ph, prices.get(ph))}<button data-act="sell:${ph.id}">賣掉</button></div>`; }).join('');
      return tabs + client + `<p class="hint">塑膠做的臉一動也不動，但你聽得到它說話：「拍到什麼了？越高級、拍得越清楚，我給得越多。」同一種照片一次賣很多張會越來越便宜。</p>` +
        (w.photos.length ? `<div class="btns"><button data-act="sellall">全部賣掉（${COIN6_SVG} ${total}）</button></div><div class="album6">${cards}</div>` : '<p class="hint">相簿是空的。晚上用相機（鍵盤 V）對著怪物拍。</p>');
    }
    const cards = G.stock.map((s, i) => {
      if (s.cam) {
        const c = CAMERAS[s.cam], can = s.qty > 0 && G.coins >= s.price;
        return `<div class="shopcard${s.qty > 0 ? '' : ' sold'}"><div class="ic" style="border-color:${c.color}"><span>📷</span></div><div class="nm" style="color:${c.color}">${c.name}</div><div class="ds">一次裝 ${c.film} 張膠卷，拍得更清楚、更遠、更暗也拍得到。</div><button data-act="buy:${i}" ${can ? '' : 'disabled'}>${s.qty > 0 ? `${COIN6_SVG} ${s.price}` : '賣完了'}</button></div>`;
      }
      const can = s.qty > 0 && G.coins >= s.price && bagFits(s.id);
      return `<div class="shopcard${s.qty > 0 ? '' : ' sold'}">${icBox(s.id)}<div class="nm">${itemName(s.id)}${s.n > 1 ? ' ×' + s.n : ''}</div>${rarityTag(s.id)}<div class="ds">${itemDesc(s.id)}</div><button data-act="buy:${i}" ${can ? '' : 'disabled'}>${s.qty > 0 ? `${COIN6_SVG} ${s.price}` : '賣完了'}</button></div>`;
    }).join('');
    return tabs + `<p class="hint">「天黑之前我都在這裡。」${bagFull() ? `<br>🎒 背包滿了（${BAG_SLOTS} 格），只能買背包裡已經有的東西。` : ''}</p><div class="shop">${cards}</div>`;
  }, act => {
    const [a, arg] = act.split(':');
    if (a === 'tab') { tab = arg; return; }
    if (a === 'sellall') { sellPhotos6(null); return; }
    if (a === 'sell') { sellPhotos6(arg); return; }
    const s = G.stock[+arg];
    if (!s || s.qty <= 0 || G.coins < s.price) return;
    if (s.cam) {
      const w = w6();
      G.coins -= s.price; s.qty--; w.cam.lv = s.cam; loadFilm6();
      Sound.play('cardLegend'); toast(`📷 換上${CAMERAS[s.cam].name}了！一次可以裝 ${CAMERAS[s.cam].film} 張膠卷。`, 'good');
      return;
    }
    if (!bagFits(s.id)) return;
    G.coins -= s.price; s.qty--;
    gainItem(s.id, s.n || 1);
    Sound.play('pickup');
  });
}

// ====================================================================
// 第六關的東西（data.js 的 ITEMS 裡 kind 是 'use6' 的）：神仙藥草、閃光燈泡、能量飲料、彩色蘑菇、火焰辣椒
// ====================================================================
function use6(id) {
  const p = G.p, it = ITEMS[id];
  switch (id) {
    case 'herb6':
      // 設計圖：神仙藥草——血量、SAN 值 + 滿 + 50%。多出來的 50 另外記著（p.over），被扣掉的時候先補回來
      p.hp = 100; p.san = 100; p.over = { hp: 50, san: 50 };
      if (G.w6) G.w6.infect = 0;
      G.eat = { id, t: 0.7 }; Sound.play('heal'); toast('🌿 神仙藥草！血量和理智都滿了，還多了一半（150%）。', 'good');
      break;
    case 'flashbulb6': {
      let n = 0;
      for (const e of G.enemies) if (!e.dead && Math.hypot(e.x - p.x, e.y - p.y) < 7) { e.stunT = Math.max(e.stunT || 0, 3); e.flashed = 3; n++; }
      w6().flashT = 0.6; Sound.play('shutter'); makeNoise(8);
      toast(n ? `💡 啪！閃光燈泡把 ${n} 隻怪物閃暈了 3 秒。` : '💡 啪！……附近沒有怪物。');
      break;
    }
    case 'energy6':
      p.stam = 100; p.boost6 = 20; G.eat = { id, t: 0.7 }; Sound.play('eat');
      toast('⚡ 能量飲料：體力全滿，20 秒內跑不累。', 'good');
      break;
    case 'shroom6': {
      // 彩色蘑菇：吃了才知道是哪一種
      const k = pick(['good', 'good', 'dizzy', 'big']);
      p.hunger = Math.min(100, p.hunger + 12);
      if (k === 'good') { p.san = Math.min(100, p.san + 35); toast('🍄 彩色蘑菇……甜甜的，心情好多了（理智 +35）。', 'good'); }
      else if (k === 'dizzy') { G.dizzy = Math.max(G.dizzy || 0, 6); p.san = Math.max(1, p.san - 10); toast('🍄 彩色蘑菇……天旋地轉！（頭暈 6 秒）', 'warn'); }
      else { w6().bigT = 8; toast('🍄 彩色蘑菇……周圍的東西突然變得好大！', 'warn'); }
      G.eat = { id, t: 0.7 }; Sound.play('eat');
      break;
    }
    default: return;
  }
  removeItem(id);
  makeNoise(3);
}

// ====================================================================
// 寶箱：每天早上在遊樂園裡放 5～7 個（LV1～4 用第三世界那一套：world3.js 的 chestTargets、openChest3），
// 第 4 天起可能有一個鑽石寶箱（LV5，設計圖：新增鑽石寶箱，只有第六關有）。裡面只有設計師訂的東西
// ====================================================================
function placeChests6() {
  const d = G.day, out = [];
  const spots = [];
  for (let y = 3; y < MAP_H - 3; y++) for (let x = 3; x < MAP_W - 3; x++) {
    if (tiles[y][x] !== 1 || solid[y][x] || furnGrid[y][x]) continue;
    if (Math.hypot(x + 0.5 - W6.start.x, y + 0.5 - W6.start.y) < 6 || Math.hypot(x + 0.5 - W6.merchant.x, y + 0.5 - W6.merchant.y) < 3) continue;
    // 靠著東西（攤位、箱子、牆）比較像藏起來的寶箱
    if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => solid[y + dy][x + dx])) spots.push([x, y]);
  }
  const n = 5 + (d >= 5 ? 1 : 0) + (d >= 9 ? 1 : 0);
  for (let i = 0; i < n && spots.length; i++) {
    const k = Math.floor(Math.random() * spots.length), [x, y] = spots.splice(k, 1)[0];
    if (out.some(c => Math.hypot(c.x - x, c.y - y) < 6)) { i--; if (spots.length < 20) break; continue; }
    const r = Math.random() + d * 0.03;
    const lv = i === 0 && d >= 4 && Math.random() < 0.3 + d * 0.04 ? 5 : r > 1.0 ? 4 : r > 0.72 ? 3 : r > 0.4 ? 2 : 1;
    out.push({ x, y, lv, open: false, out: false, face: 0 });
  }
  G.chests3 = out;
  rebuildChestGrid();
}
function chestLoot6(lv) {
  const d = G.day, items = [];
  const food = () => pick(['apple5', 'toast6', 'cheese6', 'drum6', 'coffee6', 'honey6', 'cotton6', 'popcorn6']);
  if (lv === 1) items.push([food(), 1], [pick(['battery', 'film6', 'blk1']), 1]);
  else if (lv === 2) items.push(['bulb' + rollTier(2, d), 1], ['film6', 2], [pick(['bandage', 'energy6', 'chili6', 'blk2']), 1]);
  else if (lv === 3) items.push(['bulb' + Math.min(NORMAL_MAX, rollTier(2, d) + 2), 1], ['film6', 2], [pick(['medpack6', 'flashbulb6', 'blk3']), 1], [food(), 1]);
  else if (lv === 4) items.push(['bulb' + pick([FIRE_TIER, STAR_TIER, ANGEL_TIER, SLIME_TIER, HEAL_TIER]), 1], ['film6', 3], ['medpack6', 1], [pick(['blk4', 'blk5', 'herb6']), 1]);
  else {
    // 鑽石寶箱：一定有最好的燈、下一級的手電筒，相機還沒到神話級的話有一半機會是下一級的相機
    items.push(['bulb' + pick([STAR_TIER, ANGEL_TIER, HEAL_TIER, BAYMAX_TIER]), 1], ['herb6', 1], ['film6', 4], ['blk5', 1]);
    const lvF = G.p.flashLv || 1;
    if (lvF < FLASH_MAX) items.push([FLASH_ITEM[lvF + 1], 1]);
  }
  for (const it of items) if (LOOT_QTY[it[0]] && it[1] === 1) it[1] = LOOT_QTY[it[0]];
  return items;
}
function chestMonsterPool6(lv) {
  const d = G.day, pool = ['shadow'];
  if (lv >= 2 && d >= INTRO6.smile6) pool.push('smile6');
  if (lv >= 3 && d >= INTRO6.doctor6) pool.push('doctor6');
  if (lv >= 4 && d >= INTRO6.cold6) pool.push('cold6');
  if (lv >= 5 && d >= INTRO6.m6) pool.push('m6');
  return lv >= 3 ? pool.slice(1).length ? pool.slice(1) : pool : pool;
}
// 鑽石寶箱另外給的：很多硬幣，相機還沒到神話級的話有一半機會直接升一級
function diamondBonus6() {
  const w = w6();
  if (w.cam.lv < CAMERAS.length - 1 && Math.random() < 0.5) { w.cam.lv++; loadFilm6(); toast(`💎 鑽石寶箱裡有一台${CAMERAS[w.cam.lv].name}！一次可以裝 ${CAMERAS[w.cam.lv].film} 張膠卷。`, 'good'); }
}

// ====================================================================
// 天氣（data.js 的 W6_WEATHER）：霧天、紅月、寂寒（寒寂之境）、畸變天。12 天裡有 6 天有天氣
// 畸變天（設計圖：天空顏色變來變去、場景突然變大、早上出現怪物、東西顛倒……）：
//   天空的顏色一直變（render3d.js 的 sky5Colors）；每隔一陣子「場景突然變大」（bigT：鏡頭變矮、視野變寬，像你縮小了）；
//   偶爾整個畫面上下顛倒幾秒（flipT）；白天也會出怪物；出現「怪東西」（anoms），拍下來是很值錢的畸形照片
// ====================================================================
const ANOM6 = {
  ladder: { name: '天上降下來的梯子', val: 16, life: 40 },
  tree: { name: '倒著長的樹', val: 10, life: 55 },
  horse: { name: '飄在半空中的木馬', val: 13, life: 45 },
  moon: { name: '掉到地上的月亮', val: 20, life: 35 },
};
function startDay6(d) {
  const w = w6(), wx = W6_WEATHER[d] || [];
  if (!isGuest4()) placeChests6();
  w.anoms = []; w.bigT = 0; w.flipT = 0; w.anomT = rand(12, 25); w.pulseT = rand(25, 40); w.daySpawnT = rand(40, 70);
  // 神秘客戶：第 3 天起有些早上會來，指定要某一種照片
  w.client = null;
  if (d >= 3 && Math.random() < 0.45) {
    const seenKinds = Object.keys(INTRO6).filter(k => INTRO6[k] < d);
    const want = wx.includes('warp') || Math.random() < 0.2 ? 'weird' : pick(seenKinds.length ? seenKinds : ['shadow']);
    w.client = { want, name: want === 'weird' ? '畸形照片' : MONSTER_NAME[want] };
  }
  const say = [];
  if (wx.includes('fog')) say.push('🌫️ 今天起大霧，遊樂園裡白茫茫的，攤位的彩色燈泡只剩下一團一團的光……');
  if (wx.includes('warp')) say.push('🌀 今天是畸變天：天空的顏色變來變去，東西會突然變大、上下顛倒，白天也會有怪物。拍到怪東西的「畸形照片」很值錢！');
  if (wx.includes('red')) say.push('🩸 今晚是紅月。');
  if (G.cold) say.push('❄️ 寂寒：今天整天好冷，體溫歸零就會倒下。靠近亮著的 8 級以上的檯燈和電視、亮著的路燈，吃火焰辣椒、喝濃郁咖啡取暖。');
  if (say.length) toast(say.join(''), wx.includes('warp') || G.cold ? 'warn' : '');
  if (w.client) toast(`🕴️ 攤位旁邊多了一個黑黑的人影……神秘客戶今天想要「${w.client.name}」的照片，出 2 倍價錢。`, 'good');
  if (d > 1) toast('👗 人形模特兒在攤位街等你：白天拿照片去換錢、買東西。');
}
// ---------- 跟朋友一起玩（設計師第十次紙條：所有看得到的東西同步）----------
// 寶箱（位置、等級、開了沒）、神秘客戶、畸變天的怪東西照房主的：剛加入和每天早上跟著 b4full／day4 送一整份（world4.js），
// 之後開寶箱送 'ch6'、怪東西出現送 'an6'（world5.js 的 net5Apply 轉過來）。相機、相簿、硬幣是每個人自己的
function net6State() {
  const w = w6();
  return { chests: G.chests3.map(c => [c.x, c.y, c.lv, c.open ? 1 : 0, c.out ? 1 : 0]), client: w.client || null, anoms: w.anoms.map(a => ({ ...a })) };
}
function net6Apply(s) {
  if (!isW6() || !s) return;
  const w = w6();
  if (Array.isArray(s.chests)) {
    G.chests3 = s.chests.filter(c => CHESTS3[c[2]] && inMap(c[0], c[1])).map(([x, y, lv, open, out]) => {
      const old = G.chests3.find(c => c.x === x && c.y === y && c.lv === lv);
      return Object.assign(old || { x, y, lv, face: 0 }, { open: !!open, out: !!out });
    });
    rebuildChestGrid();
  }
  w.client = s.client && typeof s.client.want === 'string' ? { want: s.client.want, name: String(s.client.name || '') } : null;
  if (Array.isArray(s.anoms)) w.anoms = s.anoms.filter(a => a && ANOM6[a.type] && inMap(Math.floor(a.x), Math.floor(a.y)));
}
function net6Event(d) {
  if (!isW6()) return;
  if (d.a === 'ch6') {
    const c = G.chests3.find(c => c.x === d.x && c.y === d.y);
    if (c && (!!c.open !== !!d.open || !!c.out !== !!d.out)) { c.open = !!d.open; c.out = !!d.out; rebuildChestGrid(); if (d.open) Sound.play('chestOpen', nearVol(Math.hypot(c.x - G.p.x, c.y - G.p.y)) * 0.6); }
  } else if (d.a === 'an6' && d.o && ANOM6[d.o.type] && !w6().anoms.some(a => a.id === d.o.id)) {
    w6().anoms.push({ ...d.o });
    Sound.play('whisper', 0.5);
    toast(`🌀 ${zoneName(Math.floor(d.o.x), Math.floor(d.o.y))}那邊出現了奇怪的東西……${ANOM6[d.o.type].name}！快拍下來。`, 'item');
  }
}
function spawnAnom6() {
  const w = w6(), p = G.p;
  if (typeof Net !== 'undefined' && Net.active && !Net.isHost) return;   // 跟朋友一起玩：怪東西由房主決定
  for (let i = 0; i < 30; i++) {
    const a = Math.random() * Math.PI * 2, r = rand(7, 16), x = p.x + Math.cos(a) * r, y = p.y + Math.sin(a) * r;
    if (!walkable(x, y)) continue;
    const type = pick(Object.keys(ANOM6));
    w.anoms.push({ id: rid4(), type, x, y, t: 0, life: ANOM6[type].life, rot: Math.random() * 6 });
    net4('an6', { o: w.anoms[w.anoms.length - 1] });
    Sound.play('whisper', 0.5);
    toast(`🌀 ${zoneName(Math.floor(x), Math.floor(y))}那邊出現了奇怪的東西……${ANOM6[type].name}！快拍下來。`, 'item');
    return;
  }
}
function update6(dt) {
  const w = w6(), p = G.p, warp = wxOn5('warp'), play = mode === 'play';
  w.shotCd = Math.max(0, (w.shotCd || 0) - dt); w.flashT = Math.max(0, (w.flashT || 0) - dt);
  loadFilm6();
  // 神仙藥草多出來的血和理智：被扣掉就補回來，補完就沒了
  if (p.over) {
    for (const k of ['hp', 'san']) if (p.over[k] > 0 && p[k] < 100 && p[k] > 0) { const n = Math.min(100 - p[k], p.over[k]); p[k] += n; p.over[k] -= n; }
    if (p.over.hp <= 0.01 && p.over.san <= 0.01) p.over = null;
  }
  if (p.boost6 > 0) { p.boost6 -= dt; p.stam = 100; }
  // 微笑傳染病的傳染：理智一直掉，吃藥就好
  if (w.infect > 0 && play) {
    w.infect -= dt; p.san -= 3 * D().san * dt;
    if (w.infect <= 0) toast('🙂 臉上那個不是你自己的笑容，終於退掉了。');
  }
  // 天氣的聲音：霧天悶悶的風、寂寒的風、畸變天沙沙的雜訊
  Sound.setRain(0);
  if (Sound.setStatic) Sound.setStatic(play && warp ? 0.12 + 0.1 * Math.sin(G.time * 0.7) : 0);
  if (!play) { syncCamHud6(); return; }
  w.bigT = Math.max(0, (w.bigT || 0) - dt); w.flipT = Math.max(0, (w.flipT || 0) - dt);
  for (const a of w.anoms) a.t += dt;
  w.anoms = w.anoms.filter(a => a.t < a.life);
  if (warp) {
    // 怪東西：一次最多 2 個
    if ((w.anomT -= dt) <= 0) { w.anomT = rand(28, 45); if (w.anoms.length < 2) spawnAnom6(); }
    // 場景突然變大／畫面顛倒
    if ((w.pulseT -= dt) <= 0) {
      w.pulseT = rand(35, 55);
      if (Math.random() < 0.65) { w.bigT = 10; Sound.play('whoosh'); toast('🌀 場景突然變大了……還是你變小了？', 'warn'); }
      else { w.flipT = 5; Sound.play('whoosh'); toast('🌀 天和地顛倒了！', 'warn'); }
    }
    // 白天也會出怪物（設計圖：早上出現怪物）
    if (G.phase === 'day' && G.t < DAY_LEN - DUSK && (w.daySpawnT -= dt) <= 0) {
      w.daySpawnT = rand(55, 80);
      const pool = Object.keys(INTRO6).filter(k => INTRO6[k] <= G.day && k !== 'plush6');
      if (!bossFull() && G.enemies.length < 3) { const k = pool.length ? pick(pool) : 'shadow'; if (k === 'shadow') spawnEnemy('shadow'); else spawnW6Monster(k, true); }
    }
  }
  if (G.phase === 'day') {
    if (G.day === 1) dayTips6();
    if (!G.ev.duskWarn6 && G.t >= DAY_LEN - DUSK) { G.ev.duskWarn6 = 1; Sound.play('dusk'); toast('🌆 天快黑了……攤位的彩色燈泡一顆一顆暗下去。把膠卷裝好，找個地方躲。', 'warn'); }
  }
  syncCamHud6();
}
function dayTips6() {
  const ev = G.ev, t = G.t;
  if (t > 3 && !ev.w6tip1) { ev.w6tip1 = 1; toast('🎡 這裡是褪色遊園：一座沒有人的舊遊樂園。白天 5 分鐘、晚上 4 分鐘。這一關你一直都是用跑的。'); }
  if (t > 14 && !ev.w6tip2) { ev.w6tip2 = 1; toast(isTouch() ? '📷 你有一台破爛相機：按「📷」拍照，一張用 1 張膠卷。晚上拍到怪物，白天拿去給攤位街的人形模特兒換錢。' : '📷 你有一台破爛相機：按 V 拍照，一張用 1 張膠卷。晚上拍到怪物，白天拿去給攤位街的人形模特兒換錢。'); }
  if (t > 30 && !ev.w6tip3) { ev.w6tip3 = 1; toast('🎪 攤位、紙箱、倉庫的鐵架都可以搜（按住 E）：吃的、電池、膠卷、檯燈、方塊。園裡每天藏著幾個寶箱。'); }
  if (t > 48 && !ev.w6tip4) { ev.w6tip4 = 1; toast('🧱 這一關用方塊蓋房子：選方塊按 Q 放在你看著的地方，疊兩層圍一圈、頭上再放一層就是家。'); }
}
function startNight6() {
  Sound.play('dusk');
  toast('🌙 天黑了。遊樂園的燈全暗了，只剩旋轉木馬的音樂盒還在慢慢地響……', 'warn');
}
function endVictory6() {
  const w = w6();
  $('goTitle').textContent = '🎡 你在褪色遊園撐過了 12 夜';
  $('goText').innerHTML = `天亮了，北邊那扇寫著「出口」的鐵門「喀」地一聲開了。<br>人形模特兒還站在攤位旁邊，塑膠做的臉好像笑了一下。<br>你拍了 ${w.shots} 張照片，用照片換了 ${w.earned} 枚雙頭羊硬幣。搜索了 ${G.stats.searched} 次，驅散了 ${G.stats.dissolved} 個黑影。`;
}

// ====================================================================
// 看著的東西（world5.js 的 addTargets5 在第六關會呼叫這個）：寶箱、出口的鐵門、入口的公告欄
// ====================================================================
function addTargets6(cands) {
  const p = G.p;
  chestTargets(cands);
  for (const f of FURN) {
    if (f.type !== 'exit6' && f.type !== 'board6' && f.type !== 'freak6' && f.type !== 'notice6') continue;
    const rd = rectDist(p.x, p.y, f);
    if (rd > 1.6) continue;
    if (lookAngle(f.x + f.w / 2, f.y + f.h / 2) > 1.0 && rd > 0.4) continue;
    const say = f.type === 'exit6' ? ['出口的鐵門（鎖著）', () => toast(`🚪 鐵門上貼著「逃離園區」。門鎖著，紅燈亮著……再撐 ${Math.max(1, LAST_NIGHT - G.day + 1)} 個晚上。`)]
      : f.type === 'board6' ? ['看動物展板', () => toast('🦁 褪色的看板：獅子、蛇、猴子、羊。每一隻的身上都貼著寫了字的紙條，編號被人用紅筆圈起來了。')]
      : f.type === 'freak6' ? ['看怪奇展台', () => toast('🐐 裂開的玻璃櫃裡站著一隻兩顆頭的羊，旁邊那隻一動也不動地盯著你。攤位上的硬幣就是照牠刻的。')]
      : ['看公告欄', () => toast('📋 入口廣場的公告欄：「園區巡邏守則：一、不要相信會笑的東西。二、天黑後不要坐遊樂設施。三、拍下來的東西，白天記得交出去。」')];
    cands.push({ d: rd + 0.5, id: f.type + f.id, label: say[0], hold: 0, action: say[1] });
  }
}

// ====================================================================
// 第六關的 6 隻新怪物（照設計圖 IMG_7620，寫實風；模型在 render3d.js 的「第六關」那一段）
// 微笑傳染病（酆都）、沸騰先生（酆都）、人頭怪物（閻羅）、老師（域主）、實驗體 M-6（域主）、黑化布偶（主宰，大魔王）
// ====================================================================
const GRADE6 = { smile6: 'fengdu', doctor6: 'fengdu', cold6: 'yama', teacher6: 'lord', m6: 'lord', plush6: 'ruler' };
const INTRO6 = { smile6: 1, doctor6: 3, cold6: 4, teacher6: 6, m6: 8, plush6: 10 };
function monsterDmgMult6(t, src) {
  switch (t.kind) {
    case 'doctor6': return src === 'flash' ? 0.5 : src === 'spray' ? 2 : 1;   // 一團蒸氣：手電筒不太有用
    case 'teacher6': return t.stunT > 0 ? 1.6 : 1;
    case 'plush6': return t.flashed > 0 ? 1.5 : 0.8;                        // 被閃光閃到的時候比較怕打
    case 'cold6': return src === 'fire' ? 2 : 1;
    default: return 1;
  }
}
function spawnW6Monster(kind, day) {
  const ev = G.ev;
  if (G.enemies.some(e => e.kind === kind)) return;
  if (bossFull()) return;
  const e = spawnEnemy(kind, kind === 'plush6' ? findSpawn(16) : null);
  if (!e) return;
  if (day) setLevel(e, kind, Math.max(1, (e.lv || 1) - 2));   // 畸變天白天跑出來的比較弱
  const tips = {
    smile6: ['🙂 遠處傳來「嘻嘻嘻」的笑聲……一顆綠色的大圓頭踩著四根細腳跑過來了。微笑傳染病：被牠碰到會被傳染，理智一直掉（吃藥就好）。', '🙂 那個笑聲又來了……'],
    doctor6: ['♨️ 地上拖過來一條冒著蒸氣的黑影，頂著一顆燒紅冒泡的頭……沸騰先生。別靠近牠的蒸氣；牠會幫別的怪物補血，先打牠！', '♨️ 空氣又變得又濕又燙……'],
    cold6: ['🦙 一隻粉紅色、長脖子的四腳獸頂著一顆恐怖人頭慢慢走過來，牠身邊的地都結霜了……人頭怪物。靠近牠會很冷，看到牠低頭就往旁邊閃！', '🦙 腳邊又開始結霜了……'],
    teacher6: ['👨‍🏫 「上——課——了——」一個胖胖的身影從攤位後面走出來。老師聽聲音找人：你跑得越大聲牠走得越快，蹲下來（或站著不動）牠就找不到。', '👨‍🏫 「誰——在——跑——？」'],
    m6: ['🐀 攤位後面有東西在動……一個又黑又瘦、滿嘴尖牙的影子。實驗體 M-6 會趁你沒看牠的時候換位置，再從遠處撲過來。看到牠蹲下就往旁邊閃！', '🐀 黑暗裡又露出了兩排尖牙……'],
    plush6: ['🧸 音樂盒的聲音停了。遠處站著一個細細長長的紫色布偶，兩個黑眼窩流著血……黑化布偶。看著牠牠就不動；一轉頭牠就靠過來。用相機的閃光讓牠停下來！', '🧸 那個紫色的布偶又站在那裡了……'],
  }[kind];
  if (tips) { toast(ev['tip_' + kind] ? tips[1] : tips[0], 'warn'); ev['tip_' + kind] = 1; }
  Sound.play({ smile6: 'giggle', doctor6: 'hiss', cold6: 'tall', teacher6: 'pa', m6: 'tick', plush6: 'whisper' }[kind] || 'whisper', 0.7);
  return e;
}
function scheduleNight6(add, again, night) {
  const blood = G.ev.blood, P = { smile6: 0.6, doctor6: 0.45, cold6: 0.45, teacher6: 0.5, m6: 0.5 };
  for (const [k, p] of Object.entries(P)) {
    if (night === INTRO6[k]) add(k, 25, 55);
    else if (night > INTRO6[k] && (blood || again(p))) add(k, 30, NIGHT_LEN - 70);
  }
  if (night === INTRO6.plush6 || night === LAST_NIGHT) add('plush6', 40, 70);
  else if (night > INTRO6.plush6 && again(0.4)) add('plush6', 60, NIGHT_LEN - 80);
}
// 每一隻開頭都做的事：手電筒照著會扣血、閃光的倒數
function common6(e, dt) {
  e.flashed = Math.max(0, (e.flashed || 0) - dt);
  e.cd = Math.max(0, (e.cd || 0) - dt);
  if (inBeam(e)) { flashHurt(e, dt); if (e.dead) return false; }
  return !e.pose;
}
const touch6 = (e, r) => dist5(e) < r && e.spawn <= 0 && G.p.inv <= 0 && !wallBetweenPts4(e.x, e.y, G.p.x, G.p.y);
// ---------- 微笑傳染病：跑得很快、一陣一陣地衝；碰到你會傳染（15 秒內理智一直掉），吃藥馬上好 ----------
function updateSmile6(e, dt) {
  if (!common6(e, dt)) return;
  const p = G.p, n = diffN(), d = dist5(e);
  e.gigT = (e.gigT ?? 2) - dt;
  if (e.gigT <= 0 && d < 22) { e.gigT = rand(2.5, 5); Sound.play('giggle', nearVol(d) * 0.7); }
  // 衝 1.6 秒、停 0.7 秒（停的時候左右晃）
  e.burst = (e.burst ?? 1.6) - dt;
  if (e.burst < -0.7) e.burst = 1.6;
  const dir = chaseDir(e), sp = e.burst > 0 ? Math.min(4.4 + n * 0.02, 5.4) * (e.spawn > 0 ? 0.3 : 1) : 0.4;
  const ox = e.x, oy = e.y;
  move(e, dir.x * sp * dt, dir.y * sp * dt, ENEMY_R);
  if (Math.hypot(e.x - ox, e.y - oy) > 0.001) e.face = Math.atan2(e.y - oy, e.x - ox);
  if (touch6(e, 0.95)) {
    damage(10 + n * 0.1, 8); p.inv = 1.2;
    w6().infect = 15;
    Sound.play('giggle'); toast('🙂 微笑傳染病碰到你了……你的嘴角自己翹了起來，停不下來。理智一直在掉！吃繃帶、醫療包或神仙藥草就會好。', 'warn');
    const a = Math.atan2(e.y - p.y, e.x - p.x); move(e, Math.cos(a) * 2.5, Math.sin(a) * 2.5, ENEMY_R);
    e.burst = -0.2;
  }
}
// ---------- 沸騰先生：滑得慢。身邊 3 公尺的蒸氣會燙人；每 5 秒吐一顆滾燙的泡泡；身邊 7 公尺的怪物慢慢補血 ----------
function updateDoctor6(e, dt) {
  if (!common6(e, dt)) return;
  const p = G.p, n = diffN(), d = dist5(e);
  e.hissT = (e.hissT ?? 2) - dt;
  if (e.hissT <= 0 && d < 20) { e.hissT = rand(4, 7); Sound.play('hiss', nearVol(d) * 0.6); }
  const mad = rage5(e, dt);
  if (d < 26) walkTo4(e, p.x, p.y, (mad ? 1.9 : 1.15) * (e.spawn > 0 ? 0.3 : 1), dt, flow);
  if (Math.random() < dt * 9) G.fx.push({ type: 'spark', x: e.x + rand(-1.2, 1.2), y: e.y + rand(-1.2, 1.2), h: rand(0.2, 2.2), vx: 0, vy: 0, vh: rand(0.5, 1.2), life: 0.7, max: 0.7, color: [235, 225, 220] });
  if (e.spawn > 0) return;
  // 蒸氣
  if (d < 3 && !wallBetweenPts4(e.x, e.y, p.x, p.y)) {
    p.hp -= (5 + n * 0.03) * D().dmg * dt; p.hurt = Math.max(p.hurt, 0.25);
    if (!G.ev.steamTip6) { G.ev.steamTip6 = 1; toast('♨️ 好燙！沸騰先生身邊的蒸氣會一直燙你，離牠遠一點。', 'warn'); }
    if (p.hp <= 0 && mode === 'play') { G.killer = { kind: 'doctor6', at: G.time }; gameOver(); return; }
  }
  // 泡泡：朝你飛過來的一顆滾燙的水球（跳起來、躲到方塊後面都躲得掉）
  if (e.cd <= 0 && d < 13 && d > 2.5 && losTo5(e)) {
    e.cd = mad ? 3 : 5;
    const a = Math.atan2(p.y - e.y, p.x - e.x);
    (G.bub6 = G.bub6 || []).push({ x: e.x, y: e.y, vx: Math.cos(a) * 5.5, vy: Math.sin(a) * 5.5, life: 3, own: e });
    Sound.play('slurp', nearVol(d));
  }
  // 醫生：幫身邊的怪物補血
  for (const o of G.enemies) if (o !== e && !o.dead && o.hp < o.maxHp && Math.hypot(o.x - e.x, o.y - e.y) < 7) { o.hp = Math.min(o.maxHp, o.hp + o.maxHp * 0.04 * dt); if (Math.random() < dt * 3) G.fx.push({ type: 'spark', x: o.x, y: o.y, h: 1.2, vx: 0, vy: 0, vh: 0.8, life: 0.5, max: 0.5, color: [255, 120, 100] }); }
}
function updateBubbles6(dt) {
  if (!G.bub6 || !G.bub6.length) return;
  const p = G.p;
  for (const b of G.bub6) {
    b.life -= dt; b.x += b.vx * dt; b.y += b.vy * dt;
    G.fx.push({ type: 'spark', x: b.x, y: b.y, h: 1.1, vx: 0, vy: 0, vh: 0.3, life: 0.18, max: 0.18, color: [255, 150, 110] });
    if (isWall(Math.floor(b.x), Math.floor(b.y)) || isSolid(Math.floor(b.x), Math.floor(b.y))) { b.life = 0; puff(b.x, b.y, [240, 220, 210], 6, 1); continue; }
    if (Math.hypot(b.x - p.x, b.y - p.y) < 0.6 && !(p.z > 0.9) && mode === 'play') {
      b.life = 0;
      if (p.inv <= 0) { G.killer = { kind: 'doctor6', at: G.time }; damage(14, 4, false); p.inv = 0.5; toast('♨️ 滾燙的泡泡在你身上破掉了！', 'warn'); }
    }
  }
  G.bub6 = G.bub6.filter(b => b.life > 0);
}
// ---------- 人頭怪物：身邊 6 公尺很冷（體溫掉、走不快）；每 7 秒低頭衝過來撞人（先停 0.8 秒，往旁邊閃就撞不到） ----------
function updateCold6(e, dt) {
  if (!common6(e, dt)) return;
  const p = G.p, n = diffN(), d = dist5(e);
  if (e.spawn <= 0 && d < 6) {
    p.temp = Math.max(0, (p.temp ?? 100) - (6 + (G.cold ? 4 : 0)) * (1 - d / 6) * dt);
    p.slowT = Math.max(p.slowT || 0, 0.2);
    G.frost = Math.max(G.frost || 0, 0.5 * (1 - d / 6));
    if (!G.ev.coldTip6) { G.ev.coldTip6 = 1; toast('🦙 人頭怪物身邊好冷……你的體溫在掉，腳也跑不快了。離牠遠一點；火焰辣椒、濃郁咖啡可以暖回來。', 'warn'); }
    if (p.temp <= 0 && mode === 'play') { gameOver('cold'); return; }
  }
  if (e.charge) {
    const c = e.charge;
    if (c.wind > 0) { c.wind -= dt; e.face = Math.atan2(p.y - e.y, p.x - e.x); if (c.wind <= 0) { c.a = e.face; Sound.play('whoosh', nearVol(d)); } return; }
    c.t -= dt;
    const ox = e.x, oy = e.y;
    move(e, Math.cos(c.a) * 8.5 * dt, Math.sin(c.a) * 8.5 * dt, ENEMY_R);
    if (touch6(e, 1.2)) {
      damage(26 + n * 0.2, 10); p.inv = 1.3; p.stunT = Math.max(p.stunT || 0, 0.5); G.shake = Math.max(G.shake, 0.5);
      move(p, Math.cos(c.a) * 2.2, Math.sin(c.a) * 2.2, PLAYER_R);
      toast('🦙 人頭怪物低著頭把你撞飛了！', 'warn'); e.charge = null; e.cd = 5; return;
    }
    if (c.t <= 0 || Math.hypot(e.x - ox, e.y - oy) < 0.02) { e.charge = null; e.cd = 5; e.stunT = Math.max(e.stunT || 0, 0.8); }
    return;
  }
  if (e.cd <= 0 && e.spawn <= 0 && d < 11 && d > 2.5 && losTo5(e)) { e.charge = { wind: 0.8, t: 1.4, a: 0 }; Sound.play('tall', nearVol(d)); return; }
  walkTo4(e, p.x, p.y, 1.5 * (e.spawn > 0 ? 0.3 : 1), dt, flow);
}
// ---------- 老師：聽聲音找人。你的聲音越大牠走得越快；蹲著、站著不動牠就不知道你在哪（走去最後聽到的地方）；抓到一巴掌 ----------
function updateTeacher6(e, dt) {
  if (!common6(e, dt)) return;
  const p = G.p, n = diffN(), d = dist5(e), noise = playerNoise();
  e.callT = (e.callT ?? 3) - dt;
  if (e.callT <= 0 && d < 30) { e.callT = rand(6, 10); Sound.play('pa', nearVol(d) * 0.5); }
  if (e.flashed > 0 && !(e.stunT > 0)) e.stunT = Math.min(1, e.flashed);
  // 聽得到：聲音夠大（跑 12、走 5、拍照 7），或靠得很近
  const hear = noise > 0 && d < 6 + noise * 2.2;
  if (hear || d < 2.2) { e.hx = p.x; e.hy = p.y; e.alert = Math.min(1, (e.alert || 0) + dt * (0.25 + noise * 0.05)); }
  else e.alert = Math.max(0, (e.alert || 0) - dt * 0.12);
  if (e.hx === undefined) { const q = pick(W6.patrol); e.hx = q.x; e.hy = q.y; }
  const sp = (0.9 + 2.6 * (e.alert || 0) + n * 0.01) * (e.spawn > 0 ? 0.3 : 1);
  if (Math.hypot(e.hx - e.x, e.hy - e.y) > 0.8) walkTo4(e, e.hx, e.hy, sp, dt, hear || d < 2.2 ? flow : null);
  else if (!hear) { const q = pick(W6.patrol); e.hx = q.x; e.hy = q.y; }   // 到了沒找到人：再去別的地方巡
  if (hear && !G.ev.teachTip6 && d < 12) { G.ev.teachTip6 = 1; toast('👨‍🏫 老師聽到你了！牠看不太到，是用聽的：蹲下來（或站著不動）等牠走過去。', 'warn'); }
  if (touch6(e, 1.15) && e.cd <= 0) {
    damage(30 + n * 0.2, 12); p.inv = 1.4; e.cd = 2.2; p.stunT = Math.max(p.stunT || 0, 0.4); G.shake = Math.max(G.shake, 0.5); Sound.play('thump');
    const a = Math.atan2(p.y - e.y, p.x - e.x); move(p, Math.cos(a) * 1.8, Math.sin(a) * 1.8, PLAYER_R);
    toast('👨‍🏫 「不——准——跑——」老師一巴掌把你打倒在地上。', 'warn');
  }
}
// ---------- 實驗體 M-6：你沒看牠的時候換位置（閃到你旁邊 8～11 公尺的地方）；看得到你、4～9 公尺就撲過來（world4.js 的 leap4） ----------
function updateM6(e, dt) {
  if (!common6(e, dt)) return;
  const p = G.p, n = diffN(), d = dist5(e);
  if (leap4(e, dt, 28 + n * 0.2, '實驗體 M-6')) return;
  const seen = d < 22 && lookAngle(e.x, e.y) < 0.6 && losTo5(e);
  e.hideT = (e.hideT ?? 4) - dt;
  if (!seen && e.hideT <= 0 && d > 5 && e.spawn <= 0) {
    e.hideT = rand(4, 7);
    const pos = findSpawnNear(p.x, p.y, 8, 11);
    if (pos && lookAngle(pos.x, pos.y) > 1.2) { puff(e.x, e.y, [14, 12, 12], 8, 1.2); e.x = pos.x; e.y = pos.y; e.spawn = 0.5; Sound.play('tick', nearVol(Math.hypot(pos.x - p.x, pos.y - p.y))); }
  }
  // 被看著的時候壓低身體慢慢靠近，沒被看著就快
  const sp = (seen ? 1.3 : 3.2 + n * 0.015) * (e.spawn > 0 ? 0.3 : 1);
  walkTo4(e, p.x, p.y, sp, dt, flow);
  if (touch6(e, 1.0) && e.cd <= 0) {
    damage(20 + n * 0.2, 12); p.inv = 1.2; e.cd = 1.6; Sound.play('slurp'); G.shake = Math.max(G.shake, 0.4);
    toast('🐀 實驗體 M-6 的尖牙咬住了你！', 'warn');
  }
}
// ---------- 黑化布偶（大魔王）：你看著牠就不動；沒看著就瞬間靠近。抱住你會一直扣血（往旁邊扭、打牠才掙脫得開）；相機的閃光讓牠停 2 秒 ----------
function updatePlush6(e, dt) {
  if (!common6(e, dt)) return;
  const p = G.p, n = diffN(), d = dist5(e);
  const w = w6();
  if (e.flashed > 0) {   // 被閃光閃到：鬆手、僵住
    if (w.hug === e) { w.hug = null; toast('📷 閃光！黑化布偶鬆開了手，僵在那裡。快跑！', 'good'); }
    return;
  }
  if (w.hug === e) {
    // 被抱住：走不動（p.stunT），一直扣血；打牠（Q）、閃光、或撐 3.2 秒就掙脫
    p.stunT = Math.max(p.stunT || 0, 0.15);
    p.hp -= (9 + n * 0.05) * D().dmg * dt; p.san -= 5 * D().san * dt; p.hurt = Math.max(p.hurt, 0.4); G.shake = Math.max(G.shake, 0.2);
    e.x = p.x + Math.cos(p.face) * 0.7; e.y = p.y + Math.sin(p.face) * 0.7;
    e.hold = (e.hold || 0) + dt;
    if (e.hold > 3.2 || e.hp < e.hugHp - 3) { w.hug = null;   // 撐 3.2 秒，或把牠打痛了（平底鍋敲一下；手電筒要照一陣子）
      e.cd = 4; e.hold = 0; const pos = findSpawn(13); if (pos) { e.x = pos.x; e.y = pos.y; e.spawn = 1.2; } toast('🧸 你掙脫了……黑化布偶退回黑暗裡。', 'good'); }
    if (p.hp <= 0 && mode === 'play') { G.killer = { kind: 'plush6', at: G.time }; w.hug = null; gameOver(); }
    return;
  }
  e.seen = e.spawn <= 0 && d < 26 && lookAngle(e.x, e.y) < 0.55 && losTo5(e);
  e.sobT = (e.sobT ?? 4) - dt;
  if (e.sobT <= 0 && d < 28) { e.sobT = rand(5, 9); Sound.play('sob', nearVol(d) * 0.7); }
  if (e.seen) {
    p.san -= 1.8 * D().san * dt;
    if (!G.ev.plushTip6) { G.ev.plushTip6 = 1; toast('🧸 你看著黑化布偶，牠就一動也不動（理智會慢慢掉）。不要轉頭太久；用相機拍牠，閃光會讓牠停 2 秒。', 'warn'); }
    return;
  }
  const dir = chaseDir(e), sp = Math.min(5.2 + n * 0.02, 6.4) * (e.spawn > 0 ? 0.3 : 1);
  const ox = e.x, oy = e.y;
  move(e, dir.x * sp * dt, dir.y * sp * dt, ENEMY_R);
  if (Math.hypot(e.x - ox, e.y - oy) > 0.001) e.face = Math.atan2(e.y - oy, e.x - ox);
  if (touch6(e, 1.0) && e.cd <= 0) {
    w.hug = e; e.hold = 0; e.hugHp = e.hp; G.killer = { kind: 'plush6', at: G.time }; damage(12 + n * 0.1, 14); Sound.play('scream', 0.6);
    toast('🧸 黑化布偶抱住了你！打牠（Q）、或用相機的閃光讓牠鬆手！', 'warn');
  }
}
// 測試用網址參數（?world=6）：&fog、&warp 強制今天起霧、畸變天，&cold 寂寒、&red 今晚紅月；kit 另外帶方塊、膠卷、鑰匙，相機升到傳說級
function testStart6(q, night, kit) {
  G.cold = COLD_DAYS_W6.includes(G.day);
  G.force5 = ['fog', 'warp'].filter(k => q.has(k));
  if (q.has('cold')) { G.forceCold = true; G.cold = true; }
  if (q.has('red')) G.forceRed = true;
  if (G.day > 1 || G.force5.length) startDay6(G.day);
  if (kit) {
    const w = w6();
    w.cam = { lv: 3, film: CAMERAS[3].film };
    for (const [id, n] of [['blk1', 24], ['blk5', 4], ['film6', 6], ['key', 4]]) addItem(id, n);
  }
}
// 小地圖：寶箱不畫（要自己找），畫商人和怪東西
function drawMinimap6(c) {
  const w = G.w6;
  if (!w) return;
  c.fillStyle = '#c8ff5a';
  for (const a of w.anoms) { c.beginPath(); c.arc(a.x, a.y, 0.7, 0, 7); c.fill(); }
}
