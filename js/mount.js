'use strict';
// ===== 騎寵物（設計師第十二次紙條 16）和在派對大廳炫耀寵物（27） =====
// 能騎的：第五關裝備著的傳說以上的寵物（鐘錶發條兔除外），只在第五關；節日限定的寵物（現在用的那一隻）每一關都能騎。騎著跑很快。
// 會飛的：琉璃沙漏龜、星塵織夢鯨、全部的限定寵物：按住跳往上飛、按住蹲下往下降，放開就停在半空中；體力（air）大約 30 秒，落地會恢復，用完會慢慢降下來。
// 狀態：G.mount = { src: 'p5'｜'hol', k, air, vy }，不存檔。G.p.z 就是飛多高（跟站在高處一樣，怪物碰不到高處的你）。
// 朋友看得到：net.js 的位置封包 ck 第四段（holiday.js 的 holidayCk）是 mountCk()：'r:來源:名字'（騎著）或 's:來源:名字'（大廳裡帶在身邊）。
// 3D 在 render3d.js 最後面「騎寵物」那一段（syncMounts，照 mountsView() 畫）；鏡頭高度是 mountEye()。
// 這個檔案在 game.js 之前載入：用到的 G、keys、ride… 都是遊戲跑起來之後才呼叫；畫面的樣式也在這裡。

const FLY_SECS = 30, FLY_UP = 3.2, FLY_DOWN = 4.2;
// 每一關能飛多高（公尺）：有天花板的房子只能飄一點點，草原和遊園最高
const FLY_TOP = [1.4, 0.75, 6, 0.75, 14, 28, 28];
// s：騎的時候放大幾倍、seat：坐的高度、sp：跑多快（走路的幾倍）、fly：會飛、lift：本來就飄著的模型要往上／往下移多少、off：模型往前移多少
const RIDE_P5 = {
  crane: { s: 1.25, seat: 0.98, sp: 1.75, off: 0.12 }, cat: { s: 1.9, seat: 0.88, sp: 1.85, off: 0.1 }, deer: { s: 0.8, seat: 0.95, sp: 2, off: 0.2 },
  turtle: { s: 1.75, seat: 0.86, sp: 1.45, fly: 1, off: 0.05 }, whale: { s: 2.1, seat: 0.92, sp: 1.8, fly: 1, lift: 0.1, off: 0.1 },
};
const RIDE_HOL = {
  lion: { s: 1.75, seat: 0.95 }, robot: { s: 1.7, seat: 0.98 }, fish: { s: 2.3, seat: 0.95, lift: -1.65 }, ghost: { s: 1.15, seat: 0.95, lift: -0.35, off: 0.35 }, deer: { s: 1.45, seat: 0.95 }, moonrabbit: { s: 1.9, seat: 0.9, off: 0.25 },
};
for (const k in RIDE_HOL) Object.assign(RIDE_HOL[k], { sp: 1.7, fly: 1, off: RIDE_HOL[k].off ?? 0.1 });
const rideOf = (src, k) => (src === 'p5' ? RIDE_P5 : RIDE_HOL)[k] || null;
const canRide = (src, k) => !!rideOf(src, k);
const canFly = (src, k) => { const R = rideOf(src, k); return !!R && !!R.fly; };
const petName = (src, k) => (src === 'p5' ? PET5[k] : HOL_REWARDS[k] || {}).name || '寵物';
const mountOn = () => (typeof G !== 'undefined' && G && G.mount) || null;
const mountDef = () => { const m = mountOn(); return m ? rideOf(m.src, m.k) : null; };
const mountFlying = () => { const m = mountOn(); return !!m && m.up; };
const MOUNT_SIT = 0.72;   // 坐著的眼睛比坐墊高多少
const mountEye = () => { const R = mountDef(); return R ? R.seat + MOUNT_SIT - 1.55 : 0; };

// ---------- 可以騎哪些 ----------
function rideList() {
  const L = [];
  if (typeof G === 'undefined' || !G) return L;
  if (petWorld5()) { const seen = new Set(); for (const k of pets5().eq) if (canRide('p5', k) && !seen.has(k)) { seen.add(k); L.push({ src: 'p5', k }); } }
  const h = holProg().pet;
  if (h && canRide('hol', h)) L.push({ src: 'hol', k: h });
  if (isLobby() && G.showPet && canRide(G.showPet.src, G.showPet.k) && !L.some(a => a.k === G.showPet.k)) L.push({ ...G.showPet });
  return L;
}
function mountUp(src, k) {
  const p = G.p, R = rideOf(src, k);
  if (!R || mode !== 'play' && mode !== 'modal') return false;
  if (ride || p.pose || p.grabbed || p.mantle || airborne(p)) { toast('站在平地上才能騎寵物。'); return false; }
  if (!rideList().some(a => a.src === src && a.k === k)) return false;
  G.mount = { src, k, air: FLY_SECS, vy: 0, up: false };
  p.crouch = false; p.camDrop = 0;
  Sound.play('jump');
  toast(`🐾 騎上${petName(src, k)}了！跑得很快。${R.fly ? '按住「跳」往上飛、按住「蹲下」往下降。' : ''}再按一次就下來。`, 'good');
  syncMountHud();
  return true;
}
function mountDown(force) {
  const m = mountOn(), p = G.p;
  if (!m) return;
  if (!force && m.up) {   // 在樹、家具上面下來會卡住
    const z = p.z; p.z = groundUnder(p.x, p.y); moveWho = p; const bad = hits(p.x, p.y, PLAYER_R); p.z = z;
    if (bad) { toast('下面有東西擋著，換個地方再下來。', 'warn'); Sound.play('empty'); return; }
  }
  // 牠留在你旁邊，馬上又跟著走
  G.mount = null; p.fallTop = p.z;
  if (!force) Sound.play('land');
  syncMountHud();
}
function toggleMount() {
  if (mountOn()) { mountDown(); return; }
  const L = rideList();
  if (!L.length) { toast(petWorld5() ? '🐾 沒有可以騎的寵物。裝備傳說以上的寵物（鐘錶發條兔除外），或用上節日限定的寵物，就能騎。' : '🐾 這一關只能騎節日限定的寵物（按 J 選一隻用上）。'); return; }
  if (L.length === 1) { mountUp(L[0].src, L[0].k); return; }
  openModal('🐾 要騎哪一隻？', () => '<div class="p5list">' + L.map(a => `<div class="p5row${a.src === 'p5' ? ' t' + PET5[a.k].t : ''}">${mountIcon(a.src, a.k)}<div class="p5tx"><b>${petName(a.src, a.k)}</b>${a.src === 'p5' ? petTag5(PET5[a.k].t) : '<span class="limtag">限定</span>'}<small>速度 ×${rideOf(a.src, a.k).sp}${canFly(a.src, a.k) ? '・會飛' : ''}</small></div><button data-act="r:${a.src}:${a.k}">騎</button></div>`).join('') + '</div>',
    act => { const [, s, k] = act.split(':'); closeModal(); mountUp(s, k); });
}
const mountIcon = (src, k) => (src === 'p5' ? petIcon5(k, '1.6em') : `<span style="font-size:1.8em">${HOL_REWARDS[k].icon}</span>`);

// ---------- 每一幀（game.js 的 updatePlayer 一開始呼叫）：回傳現在騎的設定，沒騎是 null ----------
function mountTick() {
  const m = mountOn();
  if (!m) return null;
  const p = G.p;
  if (ride || p.pose || p.grabbed || p.mantle) { mountDown(true); return null; }                    // 上了梯子、摩天輪、坐下、被抓住
  if (!rideList().some(a => a.src === m.src && a.k === m.k)) { mountDown(true); return null; }       // 收起來、賣掉、換掉了
  p.crouch = false;
  return rideOf(m.src, m.k);
}
// 會飛的：上上下下（updatePlayer 的重力那一段換成這個）。gnd 是腳下多高
function mountFly(dt, gnd) {
  const m = G.mount, p = G.p, up = keys[' '] || keys.mup, down = keys.c || keys.mdown;
  let top = Math.max(gnd, FLY_TOP[curWorld] ?? 6);
  if (isW4()) top = Math.min(top, headroom4(p.x, p.y, p.z) - 0.1);   // 頭上有板子、方塊
  const rm = roomGrid[Math.floor(p.y)] && roomGrid[Math.floor(p.y)][Math.floor(p.x)]; if (isW5() && rm && rm.ceil) top = Math.min(top, 1.2);   // 第六關的倉庫裡
  let v = 0;
  if (m.air > 0 && up) v = FLY_UP; else if (down) v = -FLY_DOWN;
  if (m.air <= 0) v = Math.min(v, -2.4);
  m.vy += (v - m.vy) * Math.min(1, dt * 7);
  if (Math.abs(m.vy) < 0.01) m.vy = 0;
  let z = clamp(p.z + m.vy * dt, gnd, Math.max(gnd, Math.max(top, p.z - 3 * dt)));
  if (z < p.z) { const z0 = p.z; p.z = z; moveWho = p; if (hits(p.x, p.y, PLAYER_R)) { z = z0; m.vy = 0; } }   // 底下是樹：停在樹的上面，往旁邊飛才能再下降
  p.z = z; p.vz = 0;
  if (p.z <= gnd + 0.001 && m.vy < 0) m.vy = 0;
  m.up = p.z > gnd + 0.05;
  const was = m.air;
  m.air = clamp(m.air + (m.up ? -dt : dt * 2), 0, FLY_SECS);
  if (was > 0 && m.air <= 0) toast('😮‍💨 牠飛累了，慢慢降下來……在地上休息一下就能再飛。', 'warn');
}
// 飛在樹、家具的上面：過得去（game.js 的 hits）。只有第五、六關（別的關卡家具本來就有高度）
const FLY_OVER = { tree5: 6.5, wheel6: 99, carousel6: 7, gate6: 8, store6: 8 };
const flyOver = (tx, ty, z) => { if (!isW5() || !G.mount) return false; const f = furnGrid[ty] && furnGrid[ty][tx]; return !!f && z > (FLY_OVER[f.type] || 4); };

// ---------- 朋友看得到的 ----------
function mountCk() {
  const m = mountOn();
  if (m && mode !== 'down') return `r:${m.src}:${m.k}`;
  return isLobby() && G.showPet ? `s:${G.showPet.src}:${G.showPet.k}` : '';
}
function mountLook(s) {
  const a = String(s || '').split(':'), src = a[1] === 'p5' || a[1] === 'hol' ? a[1] : '';
  if (!src || (src === 'p5' ? !PET5[a[2]] : !RIDE_HOL[a[2]]) || (a[0] === 'r' && !canRide(src, a[2]))) return null;
  return { ride: a[0] === 'r', src, k: a[2] };
}
// 給 3D 的清單：自己騎的、大廳裡帶在身邊的，還有朋友的
const mountFol = new Map();
function folStep(key, x, y, face, dt) {   // 跟在旁邊（右前方，第一人稱看得到）
  const tx = x + Math.cos(face) * 1.5 - Math.sin(face) * 1.0, ty = y + Math.sin(face) * 1.5 + Math.cos(face) * 1.0;
  let f = mountFol.get(key);
  if (!f) mountFol.set(key, f = { x: tx, y: ty, face, moving: false });
  const dx = tx - f.x, dy = ty - f.y, d = Math.hypot(dx, dy);
  if (d > 9) { f.x = tx; f.y = ty; } else if (d > 0.3) { const sp = Math.min(d, (1.5 + d * 2) * dt); f.x += dx / d * sp; f.y += dy / d * sp; f.face = Math.atan2(dy, dx); f.moving = true; } else f.moving = false;
  return f;
}
function mountsView(dt, extra) {
  const out = [];
  if (typeof G === 'undefined' || !G || !G.p || mode === 'title' || mode === 'cutscene') return out;
  const p = G.p, m = mountOn();
  if (m && mode !== 'down') out.push({ id: 'me', src: m.src, k: m.k, x: p.x, y: p.y, z: p.z, face: p.face, ride: true, moving: (p.moved || 0) > 0.001 || m.up, me: true });
  if (isLobby() && G.showPet && !(m && m.k === G.showPet.k)) { const f = folStep('me', p.x, p.y, p.face, dt); out.push({ id: 'mys', src: G.showPet.src, k: G.showPet.k, x: f.x, y: f.y, z: 0, face: f.face, moving: f.moving }); }
  const fr = typeof Net !== 'undefined' && Net.active ? Net.friends().filter(f => f.ingame !== false && !f.down) : [];
  for (const f of [...fr, ...(extra || [])]) {
    const L = holidayLook(f.ck).m;
    if (!L) continue;
    if (L.ride) out.push({ id: 'f:' + f.id, src: L.src, k: L.k, x: f.x, y: f.y, z: f.z || 0, face: f.face, ride: true, moving: true });
    else { const q = folStep(f.id, f.x, f.y, f.face, dt); out.push({ id: 's:' + f.id, src: L.src, k: L.k, x: q.x, y: q.y, z: 0, face: q.face, moving: q.moving }); }
  }
  return out;
}

// ---------- 派對大廳：把寵物帶出來給大家看，拿經驗（每一種寵物每天一次） ----------
const showXp = (src, k) => (src === 'hol' ? 150 : PET5[k].t === 6 ? 200 : PET5[k].t >= 4 ? 100 : 50);
const todayKey = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
let showMem = null;   // 測試版不寫進度：記在記憶體裡
function showRec() { const p = TEST_MODE ? { show: showMem } : readProg(), s = p.show; return s && s.d === todayKey() ? s : { d: todayKey(), k: {} }; }
// 你有的寵物：每一筆存檔裡裝備的、收在背包裡的，還有限定的
function ownedPets() {
  const L = new Set(), out = [];
  if (TEST_MODE) for (const a of PETS5) L.add(a.k);
  for (const s of [readSave(), ...readSaves().map(r => r.save)]) {
    if (!s) continue;
    for (const id in s.inv || {}) if (ITEMS[id] && ITEMS[id].kind === 'pet5' && s.inv[id] > 0) L.add(ITEMS[id].pet);
    const w5 = s.w4 && s.w4.w5; for (const k of (w5 && w5.pets && w5.pets.eq) || []) L.add(k);
  }
  for (const a of [...PETS5].reverse()) if (L.has(a.k)) out.push({ src: 'p5', k: a.k });
  for (const r of HOL_PETS) if (TEST_MODE || holHas(r)) out.unshift({ src: 'hol', k: r });
  return out;
}
function showPet(src, k) {
  if (!isLobby()) return;
  if (mountOn()) mountDown(true);
  G.showPet = { src, k }; mountFol.delete('me');
  const rec = showRec(), key = src + ':' + k;
  if (Net.active) Net.send('brag', { src, k });
  if (rec.k[key]) { toast(`🐾 ${petName(src, k)}出來了！（今天已經拿過牠的經驗了）`); return; }
  rec.k[key] = 1;
  if (TEST_MODE) showMem = rec; else { const p = readProg(); p.show = rec; writeProg(p); }
  addXp(showXp(src, k), `炫耀${petName(src, k)}`);
}
if (typeof Net !== 'undefined') bindBrag(); else document.addEventListener('DOMContentLoaded', bindBrag);
function bindBrag() {
  Net.on('brag', (d, from) => {
    if (!isLobby() || !d || !(d.src === 'p5' ? PET5[d.k] : d.src === 'hol' && RIDE_HOL[d.k])) return;
    const f = Net.friends().find(q => q.id === from);
    toast(`🐾 ${f ? f.name : '朋友'}帶了${d.src === 'hol' ? '限定的' : PET_TIERS[PET5[d.k].t].name + '級的'}「${petName(d.src, d.k)}」出來！`, 'good');
  });
}
function openBrag() {
  openModal('🐾 炫耀寵物', () => {
    const L = ownedPets(), rec = showRec(), cur = G.showPet;
    if (!L.length) return '<p class="hint">你還沒有寵物。第五關的草原上可以抓動物當寵物，節日的時候可以拿到限定的寵物；存檔之後就能帶到大廳來給大家看。</p>';
    return `<p class="hint">選一隻帶在身邊，大廳裡的人都看得到。每一種每天可以拿一次經驗：一般 50、傳說以上 100、秘密 200、限定 150。</p><div class="p5list">` + L.map(a => {
      const on = cur && cur.src === a.src && cur.k === a.k;
      return `<div class="p5row${a.src === 'p5' ? ' t' + PET5[a.k].t : ''}">${mountIcon(a.src, a.k)}<div class="p5tx"><b>${petName(a.src, a.k)}</b>${a.src === 'p5' ? petTag5(PET5[a.k].t) : '<span class="limtag">限定</span>'}<small>${rec.k[a.src + ':' + a.k] ? '今天的經驗拿過了' : `經驗 +${showXp(a.src, a.k)}`}${canRide(a.src, a.k) ? '・可以騎' : ''}</small></div><button data-act="${on ? 'off' : 's:' + a.src + ':' + a.k}">${on ? '收起來' : '帶出來'}</button></div>`;
    }).join('') + '</div>';
  }, act => {
    if (act === 'off') { if (mountOn()) mountDown(true); G.showPet = null; return; }
    const [, s, k] = act.split(':'); showPet(s, k);
  });
}

// ---------- 畫面：騎／下來的按鈕、飛的體力、往上往下（觸控） ----------
let mountHud = null;
function syncMountHud() {
  const inPlay = typeof G !== 'undefined' && !!G && mode === 'play' && !ride, m = inPlay ? mountOn() : null, can = inPlay && (m || rideList().length);
  if (!mountHud) {
    if (!can) return;
    mountHud = document.createElement('div'); mountHud.id = 'mountHud';
    mountHud.innerHTML = '<div class="mh-fly"><div class="mh-air"><i></i></div><button data-m="mdown">▼<small>下降</small></button><button data-m="mup">▲<small>往上飛</small></button></div><button class="mh-ride"></button>';
    document.body.appendChild(mountHud);
    mountHud.addEventListener('pointerdown', e => {
      const b = e.target.closest('button');
      e.stopPropagation(); e.preventDefault();
      if (!b || !G || mode !== 'play') return;
      if (b.classList.contains('mh-ride')) { toggleMount(); return; }
      keys[b.dataset.m] = true; b.classList.add('down');
      try { b.setPointerCapture(e.pointerId); } catch (err) { /* 舊瀏覽器 */ }
    });
    const up = e => { const b = e.target.closest && e.target.closest('button[data-m]'); if (b) { keys[b.dataset.m] = false; b.classList.remove('down'); } };
    mountHud.addEventListener('pointerup', up); mountHud.addEventListener('pointercancel', up);
  }
  mountHud.classList.toggle('hidden', !can);
  if (!can) { keys.mup = keys.mdown = false; return; }
  const fly = m && canFly(m.src, m.k), key = (m ? 'on' + m.k : 'off') + (isTouch() ? 't' : '');
  mountHud.classList.toggle('fly', !!fly);
  if (mountHud.dataset.k !== key) {
    mountHud.dataset.k = key;
    mountHud.querySelector('.mh-ride').innerHTML = m ? `⤵️<small>下來${isTouch() ? '' : '（Enter）'}</small>` : `🐾<small>騎寵物${isTouch() ? '' : '（Enter）'}</small>`;
  }
  if (fly) { const bar = mountHud.querySelector('.mh-air i'); bar.style.width = (m.air / FLY_SECS * 100).toFixed(0) + '%'; bar.classList.toggle('low', m.air < 6); }
}
setInterval(syncMountHud, 150);
addEventListener('keydown', e => {
  if (e.code !== 'Enter' || e.repeat || typeof G === 'undefined' || !G || mode !== 'play' || /^(INPUT|TEXTAREA|BUTTON)$/.test(e.target.tagName)) return;
  if (mountOn() || rideList().length) { e.preventDefault(); toggleMount(); }
});
(() => {
  const st = document.createElement('style');
  st.textContent = `
#mountHud{position:fixed;left:max(8px,env(safe-area-inset-left));bottom:14px;z-index:6;display:flex;flex-direction:column;gap:6px;align-items:flex-start}
#mountHud.hidden{display:none}
#mountHud button{min-width:3.6em;padding:6px 8px;border-radius:12px;border:2px solid rgba(255,255,255,.4);background:rgba(20,24,30,.66);color:#fff;font-size:1.1em;line-height:1.1;touch-action:none;user-select:none;-webkit-user-select:none}
#mountHud small{display:block;font-size:.6em;opacity:.9;white-space:nowrap}
#mountHud .mh-fly{display:none}#mountHud.fly .mh-fly{display:block}
#mountHud .mh-air{width:92px;height:9px;border-radius:6px;background:rgba(0,0,0,.55);border:1px solid rgba(255,255,255,.4);overflow:hidden}
#mountHud .mh-air i{display:block;height:100%;background:linear-gradient(90deg,#00D2D3,#E056FD)}#mountHud .mh-air i.low{background:#ff5a5a}
#mountHud .mh-fly button{display:none}
body.touch #mountHud{top:34%;bottom:auto;left:auto;right:max(14px,env(safe-area-inset-right));align-items:flex-end}
body.touch #mountHud .mh-fly button{display:inline-block;min-width:3.4em;min-height:3em;margin-top:6px;margin-left:6px}
#mountHud button.down{background:rgba(255,209,102,.4)}
`;
  document.head.appendChild(st);
})();
// 自動試玩看的
window.mountInfo = () => { const m = mountOn(); return m ? { src: m.src, k: m.k, air: +m.air.toFixed(1), up: m.up, z: +G.p.z.toFixed(2) } : null; };
