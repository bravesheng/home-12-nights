'use strict';
// ===== 第五關的蜂窩、蜜蜂和蝴蝶（設計師第十二次紙條 18） =====
// 白天花朵旁邊有蝴蝶（只有畫面，render3d.js 的 syncBugs5）。有幾棵樹上掛著蜂窩，蜜蜂繞著飛：看著蜂窩按 E 可以拿蜂蜜（每窩最多 2 罐，每天早上多 1 罐），
// 拿了蜜蜂就會生氣追著你叮（扣血）；離蜂窩太近、待太久也會被叮（蹲著慢慢靠近牠們比較不會發現）。跳進水裡、跑遠就甩得掉。晚上蜜蜂睡在窩裡，只有去拿蜂蜜才會醒。
// 狀態：G.hives = [{ id: 樹的 id, n: 幾罐, a: 掛在哪一邊, mad: 還要追幾秒, near: 靠近多久了, x, y: 蜂群現在在哪裡, st: 下次叮 }]；存檔是 world5.js 的 save5 的 hive（[id, 幾罐]）。
const HIVE_N = 9, HIVE_MAX = 2, HIVE_H = 1.62, BEE_NEAR = 2.3, BEE_SPEED = 3.7, BEE_DMG = 3;
ITEMS.honey5 = { name: '野蜂蜜', kind: 'food', icon: '🍯', hunger: 20, san: 12, hp: 14, desc: '從樹上的蜂窩拿來的蜂蜜。飽食 +20、理智 +12、生命 +14' };
if (!ITEM_ORDER.includes('honey5')) ITEM_ORDER.splice(Math.max(0, ITEM_ORDER.indexOf('grape5') + 1), 0, 'honey5');
const hivePos5 = h => { const f = FURN_BY_ID[h.id]; return { x: f.x + 0.5 + Math.cos(h.a) * 0.42, y: f.y + 0.5 + Math.sin(h.a) * 0.42 }; };
// 哪幾棵樹有蜂窩：照樹的位置排，每個人（跟朋友一起玩）算出來都一樣；離起點 9 公尺以上、彼此離 8 公尺以上
function hives5() {
  if (G.hives) return G.hives;
  const L = [], st = W5.start, rank = f => { const v = Math.sin(f.x * 12.9898 + f.y * 78.233) * 43758.5453; return v - Math.floor(v); };
  for (const f of FURN.filter(q => q.type === 'tree5' && !q.ore).sort((a, b) => rank(a) - rank(b))) {
    if (L.length >= HIVE_N) break;
    const x = f.x + 0.5, y = f.y + 0.5;
    if (Math.hypot(x - st.x, y - st.y) < 9 || L.some(h => { const g = FURN_BY_ID[h.id]; return Math.hypot(g.x - f.x, g.y - f.y) < 8; })) continue;
    // 掛在走得到的那一邊
    const sides = [0, 1, 2, 3].map(i => i * Math.PI / 2).filter(a => !isSolid(Math.floor(x + Math.cos(a)), Math.floor(y + Math.sin(a))));
    if (!sides.length) continue;
    const a = sides[Math.floor(rank(f) * 997) % sides.length];
    L.push({ id: f.id, n: HIVE_MAX, a, mad: 0, near: 0, x: x + Math.cos(a) * 0.42, y: y + Math.sin(a) * 0.42, st: 0 });
  }
  return (G.hives = L);
}
const hiveUp5 = h => { const f = FURN_BY_ID[h.id]; return !!f && !f.cut; };
function restockHives5() { for (const h of hives5()) h.n = Math.min(HIVE_MAX, h.n + 1); }
function takeHoney5(h) {
  if (!h.n || !hiveUp5(h)) return;
  if (!bagFits('honey5')) { toast('🎒 背包滿了，拿不下蜂蜜。', 'warn'); return; }
  h.n--; gainItem('honey5', 1); net4('hive5', { id: h.id, n: h.n });
  Sound.play('pickup');
  toast('🍯 拿到野蜂蜜！蜜蜂生氣了，快跑（跳進水裡牠們就不追了）！', 'warn');
  hiveMad5(h, 9);
}
function hiveMad5(h, secs) { if (h.mad <= 0) { h.st = 0.6; Sound.play('buzz', 0.9); } h.mad = Math.max(h.mad, secs); }
function hiveBroken5(id) {   // 樹被砍倒：蜂窩掉下來，蜜蜂氣炸了
  const h = G.hives && G.hives.find(q => q.id === id);
  if (!h) return;
  if (h.n > 0) { G.pickups.push({ x: h.x, y: h.y, id: 'honey5', n: h.n, keep: 1, t: 0 }); h.n = 0; }
  if (Math.hypot(h.x - G.p.x, h.y - G.p.y) < 6) { hiveMad5(h, 12); toast('🐝 樹上的蜂窩掉下來了，蜜蜂氣炸了！', 'warn'); }
}
function addTargetsBees5(cands) {
  const p = G.p;
  for (const h of hives5()) {
    if (!hiveUp5(h)) continue;
    const q = hivePos5(h), d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d > 1.7) continue;
    const la = lookAngle(q.x, q.y), pit = Math.atan2(HIVE_H - (1.6 + (p.z || 0)), Math.max(0.3, d));
    if (la > 0.6 || Math.abs(p.pitch - pit) > 0.75) continue;
    cands.push({ d: d + la * 0.6 - 1.1, id: 'hive:' + h.id, label: h.n ? '拿蜂蜜' : '蜂窩（蜂蜜拿完了）', sub: h.n ? `還有 ${h.n} 罐・拿了蜜蜂會生氣` : '明天早上會多一罐', hold: h.n ? 0.8 : 0, action: h.n ? () => takeHoney5(h) : undefined });
  }
}
function updateBees5(dt) {
  const p = G.p, day = G.phase === 'day';
  for (const h of hives5()) {
    const up = hiveUp5(h), c = up ? hivePos5(h) : { x: h.x, y: h.y }, far = Math.hypot(c.x - p.x, c.y - p.y);
    if (far > 30 && h.mad <= 0) continue;
    if (h.mad > 0) {   // 生氣：整群追過來
      h.mad -= dt;
      if (wading(p.x, p.y) && !(p.z > 0.3)) { if (h.mad > 0.4 && !G.ev.beeWater) { G.ev.beeWater = 1; toast('💦 跳進水裡，蜜蜂不追了。', 'good'); } h.mad = Math.min(h.mad, 0.3); }
      if (far > 16) h.mad = 0;
      const dx = p.x - h.x, dy = p.y - h.y, d = Math.hypot(dx, dy);
      if (d > 0.25) { const s = Math.min(d, BEE_SPEED * dt); h.x += dx / d * s; h.y += dy / d * s; }
      if ((h.st -= dt) <= 0 && d < 1 && (p.z || 0) < 4 && !p.inv) {
        h.st = 1.1;
        G.killer = { kind: 'bee5', at: G.time };
        damage(BEE_DMG, 1, false); G.killer = { kind: 'bee5', at: G.time };
        if (!G.ev.beeTip) { G.ev.beeTip = 1; toast('🐝 被蜜蜂叮了！跑遠一點，或跳進水裡。', 'warn'); }
      }
      if ((h.bz = (h.bz || 0) - dt) <= 0) { h.bz = 0.9; Sound.play('buzz', clamp(1.1 - d / 9, 0.1, 0.8)); }
      continue;
    }
    // 飛回窩裡
    { const dx = c.x - h.x, dy = c.y - h.y, d = Math.hypot(dx, dy); if (d > 0.05) { const s = Math.min(d, 2.6 * dt); h.x += dx / d * s; h.y += dy / d * s; } }
    if (!up || !day) { h.near = 0; continue; }
    // 靠太近：聽到嗡嗡聲越來越大，待超過 2 秒就被叮；蹲著可以待比較久
    if (far < BEE_NEAR) {
      h.near += dt * (p.crouch ? 0.35 : 1);
      if ((h.bz = (h.bz || 0) - dt) <= 0) { h.bz = 1.2; Sound.play('buzz', 0.35 + 0.2 * h.near); }
      if (h.near > 0.4 && !G.ev.beeNear) { G.ev.beeNear = 1; toast('🐝 樹上有蜂窩，靠太近會被叮！蹲著慢慢靠近比較不會被發現。', 'warn'); }
      if (h.near > 2) { h.near = 0; hiveMad5(h, 5); }
    } else h.near = Math.max(0, h.near - dt);
  }
}
const saveHives5 = () => (G.hives ? G.hives.map(h => [h.id, h.n]) : undefined);
function loadHives5(list) { G.hives = null; const L = hives5(); for (const [id, n] of list || []) { const h = L.find(q => q.id === id); if (h) h.n = clamp(n | 0, 0, HIVE_MAX); } }
// 給 3D 的（render3d.js 的 syncBugs5）：蜂窩和蜂群、蝴蝶出不出來
function bugsView5() {
  if (typeof G === 'undefined' || !G || !petWorld5() || mode === 'title') return null;
  const day = G.phase === 'day', calm = !G.cold && rain5() === 0;
  return { hives: hives5().filter(h => hiveUp5(h) || h.mad > 0).map(h => ({ h, up: hiveUp5(h), pos: hiveUp5(h) ? hivePos5(h) : { x: h.x, y: h.y }, out: day || h.mad > 0 })), fly: day && calm };
}
window.bees5Info = () => (typeof G !== 'undefined' && G && petWorld5() ? { hives: hives5().map(h => ({ id: h.id, n: h.n, mad: +h.mad.toFixed(1), up: hiveUp5(h), ...hivePos5(h) })) } : null);
