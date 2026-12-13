// ====================================================================
// 跟朋友一起玩的排行榜（設計師第六次紙條：線上玩有排行榜，生存最久、錢最多、最快到 12、和總和）
// 只排同一個房間裡一起玩的人，不用伺服器：每個人自己算自己的成績，每 2 秒送給大家（'rk'）。
//   生存最久：在房間裡活著（沒有倒下）的時間
//   錢最多：在房間裡賺到的硬幣（花掉的不扣，朋友送的不算）
//   撐過最多夜：一整晚都沒倒下的夜晚數（大家的天數是一起的，所以比的是誰沒倒下；一樣多就比倒下的次數）
//   總和：三項的名次加起來，越小越前面
// 房間關了之後最後的排行留在 localStorage（home99_rank_v1），主選單的「🏆 排行榜」看得到上一次的。
// 設計師第十一次紙條 34：自己玩、沒跟朋友玩也可以上排行榜——自己玩的時候一樣算這四項（S.solo：這一局，照 G.run 分；
// S.best：每一項自己最好的紀錄），存在同一個 home99_rank_v1 的 solo、best（測試版只記在記憶體裡，不動正式版的紀錄）。
// 沒在房間裡時排行榜畫面顯示「自己玩的紀錄」和上一次跟朋友一起玩的排行；名字後面有人的 LV（game.js 的 playerLv）。
// game.js 的 frame 每一幀呼叫 NetRank.tick()，addCoins 呼叫 NetRank.earn(n)。
// ====================================================================
const NetRank = (() => {
  const KEY = 'home99_rank_v1', SEND_MS = 2000, SHOW = 20;
  const TABS = [['a', '⏱ 生存最久'], ['c', '🪙 錢最多'], ['n', '🌙 撐過最多夜'], ['sum', '🏆 總和']];
  const S = { code: '', rows: new Map(), me: null, last: 0, sent: 0, saved: 0, drawn: 0, phase: '', world: 0, downNight: false, wasDown: false, tab: 'sum', from: 'title', go: '',
    solo: { run: '', a: 0, c: 0, n: 0, dn: 0 }, best: { a: 0, c: 0, n: 0 }, kept: null, soloG: null };
  const el = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v, max) => Math.max(0, Math.min(max, Math.floor(+v) || 0));
  const live = () => typeof Net !== 'undefined' && Net.active;
  const testMode = () => typeof noProg === 'function' && noProg();   // 測試版、試玩的一局都不寫
  const myLv = () => (typeof playerLv === 'function' ? playerLv().lv : 1);
  const myName = () => (typeof Net !== 'undefined' && Net.name) || '你';

  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (!s) return;
      // 自己玩的紀錄（舊的紀錄沒有：從 0 開始）；測試版不讀也不改，存的時候原樣放回去
      if (testMode()) S.kept = { solo: s.solo, best: s.best };
      else {
        if (s.solo && typeof s.solo === 'object') S.solo = { run: String(s.solo.run || ''), a: num(s.solo.a, 1e7), c: num(s.solo.c, 1e7), n: num(s.solo.n, 999), dn: num(s.solo.dn, 9999) };
        if (s.best && typeof s.best === 'object') S.best = { a: num(s.best.a, 1e7), c: num(s.best.c, 1e7), n: num(s.best.n, 999) };
      }
      if (!Array.isArray(s.rows)) return;
      for (const [id, r] of s.rows) if (r && typeof r.name === 'string') S.rows.set(String(id), { name: r.name.slice(0, 12), a: num(r.a, 1e7), c: num(r.c, 1e7), n: num(r.n, 999), dn: num(r.dn, 9999), lv: num(r.lv, 999), me: !!r.me });
    } catch (e) { /* 壞掉的紀錄不理 */ }
  }
  function save() {
    if (typeof noSaveRun !== 'undefined' && noSaveRun === 'try') return;   // 試玩網址的一局：排行榜整個不寫
    const out = { rows: [...S.rows] };
    if (!testMode()) { out.solo = { ...S.solo, a: Math.floor(S.solo.a) }; out.best = { ...S.best, a: Math.floor(S.best.a) }; }
    else if (S.kept) { if (S.kept.solo) out.solo = S.kept.solo; if (S.kept.best) out.best = S.kept.best; }
    try { localStorage.setItem(KEY, JSON.stringify(out)); } catch (e) { /* 存不了就算了 */ }
  }

  // 排名：每一項「比我好的有幾個」加 1（一樣的同名次）
  function board() {
    const list = [...S.rows].map(([id, r]) => ({ id, ...r }));
    const key = { a: r => r.a, c: r => r.c, n: r => r.n * 10000 - r.dn };
    for (const k of ['a', 'c', 'n']) for (const r of list) r['r' + k] = 1 + list.filter(o => key[k](o) > key[k](r)).length;
    for (const r of list) r.sum = r.ra + r.rc + r.rn;
    for (const r of list) r.rsum = 1 + list.filter(o => o.sum < r.sum || (o.sum === r.sum && o.a > r.a)).length;
    return list;
  }
  const mmss = s => `${Math.floor(s / 60)} 分 ${String(Math.floor(s % 60)).padStart(2, '0')} 秒`;
  const valText = (r, k) => (k === 'a' ? mmss(r.a) : k === 'c' ? `🪙 ${r.c}` : k === 'n' ? `${r.n} 夜${r.dn ? `<span class="small">（倒下 ${r.dn} 次）</span>` : ''}` : `${r.sum} 分<span class="small">（生存第 ${r.ra}・錢第 ${r.rc}・夜第 ${r.rn}）</span>`);
  function rowsHtml(k, max) {
    const list = board().sort((p, q) => p['r' + k] - q['r' + k] || p.name.localeCompare(q.name));
    const top = list.slice(0, max), mine = list.find(r => r.me);
    if (mine && !top.includes(mine)) top.push(mine);   // 自己不在前幾名：補在最後面
    return top.map(r => `<div class="rank-row${r.me ? ' me' : ''}"><b class="rank-no">${r['r' + k] <= 3 ? ['🥇', '🥈', '🥉'][r['r' + k] - 1] : r['r' + k]}</b><span class="rank-name">${esc(r.name)}${r.me ? '（你）' : ''}${r.lv ? `<span class="rank-lv">Lv ${r.lv}</span>` : ''}</span><span class="rank-val">${valText(r, k)}</span></div>`).join('');
  }
  function draw() {
    const box = el('rankList');
    if (!box) return;
    for (const b of document.querySelectorAll('#rankTabs button')) b.classList.toggle('on', b.dataset.t === S.tab);
    if (live()) {
      el('rankNote').textContent = `現在這個房間（${Net.code}）的排行，一邊玩一邊更新。`;
      box.innerHTML = rowsHtml(S.tab, SHOW);
      return;
    }
    // 沒在房間裡：自己玩的紀錄（這一局、最好的），下面是上一次跟朋友一起玩的排行
    el('rankNote').textContent = '自己玩也會記錄成績。跟朋友一起玩（主選單 → 👥 朋友）還會跟大家比名次。';
    const k = S.tab, so = S.solo, be = S.best, any = be.a > 0 || be.c > 0 || be.n > 0;
    const val = (r, cur) => (k === 'a' ? mmss(r.a) : k === 'c' ? `🪙 ${r.c}` : k === 'n' ? `${r.n} 夜${cur && r.dn ? `<span class="small">（倒下 ${r.dn} 次）</span>` : ''}` : `${mmss(r.a)}<span class="small">🪙 ${r.c}・${r.n} 夜${cur ? `・倒下 ${r.dn} 次` : ''}</span>`);
    const row = (ico, name, r, cur) => `<div class="rank-row solo ${cur ? 'me' : 'best'}"><b class="rank-no">${ico}</b><span class="rank-name">${name}</span><span class="rank-val">${val(r, cur)}</span></div>`;
    box.innerHTML = `<h3>🧍 ${esc(myName())} <span class="rank-lv">Lv ${myLv()}</span> 自己玩的紀錄</h3>`
      + (so.run ? row('▶', '這一局', so, true) : '')
      + (any ? row('⭐', '最好的紀錄', be, false) : '')
      + (!so.run && !any ? '<div class="rank-row solo"><span class="rank-name">還沒有紀錄：開始玩就會記錄活著的時間、賺到的硬幣、沒倒下的夜晚。</span></div>' : '')
      + (S.rows.size ? `<h3>👥 上一次跟朋友一起玩的排行</h3>${rowsHtml(k, SHOW)}` : '');
  }
  function open(from) {
    S.from = from;
    el(from).classList.add('hidden');
    el('rank').classList.remove('hidden');
    draw();
  }
  function close() {
    el('rank').classList.add('hidden');
    el(S.from).classList.remove('hidden');
  }
  // 結束畫面（破關、結局）：下面放一份總和的排行
  function drawEnd() {
    const box = el('goRank'), go = el('gameover');
    if (!box || !go) return;
    const html = !go.classList.contains('hidden') && S.rows.size >= 2 ? `<h3>🏆 排行榜（總和）</h3>${rowsHtml('sum', 5)}` : '';
    if (html !== S.go) { S.go = html; box.innerHTML = html; box.classList.toggle('hidden', !html); }
  }

  function tick() {
    const t = performance.now(), dt = Math.min(0.5, S.last ? (t - S.last) / 1000 : 0);
    S.last = t;
    if (t - S.drawn > 1000) { S.drawn = t; drawEnd(); if (el('rank') && !el('rank').classList.contains('hidden')) draw(); }
    if (t - S.saved > 10000) { S.saved = t; save(); }
    if (!live()) {
      if (S.code) { S.code = ''; S.me = null; S.phase = ''; save(); }
      soloTick(dt);
      return;
    }
    if (Net.code !== S.code || !S.me) {
      // 新的房間：從頭算
      S.code = Net.code; S.rows = new Map(); S.phase = ''; S.downNight = false; S.wasDown = false; S.sent = 0;
      S.me = { name: Net.name, a: 0, c: 0, n: 0, dn: 0, lv: myLv(), me: true };
      S.rows.set(Net.myId, S.me);
    }
    const me = S.me;
    me.name = Net.name; me.lv = myLv();
    if (Net.ready && G) count(me, Net.downed, dt); else S.phase = '';
    if (t - S.sent > SEND_MS) {
      S.sent = t;
      Net.send('rk', { n: me.name, a: Math.floor(me.a), c: me.c, k: me.n, d: me.dn, l: me.lv });
    }
  }
  // 算一個人的成績（一起玩的 S.me、自己玩的 S.solo 都用這個）：活著的時間、倒下次數、一整晚沒倒下的夜晚數
  function count(me, down, dt) {
    if (!down && (mode === 'play' || mode === 'modal')) me.a += dt;
    if (down && !S.wasDown) me.dn++;
    S.wasDown = down;
    if (G.phase === 'night' && (down || S.phase !== 'night')) S.downNight = down;   // 剛天黑：重新算；晚上倒下過：這一夜不算
    if (S.phase === 'night' && G.phase === 'day' && S.world === curWorld) { if (!S.downNight) me.n++; S.downNight = false; }
    S.phase = G.phase; S.world = curWorld;
  }
  // 自己玩：照這一局（G.run）算，開新的一局、換世界就從頭算；每一項最好的另外記著
  function soloTick(dt) {
    if (typeof G === 'undefined' || !G || mode === 'title' || mode === 'cutscene' || mode === 'over' || curWorld === 0) { S.phase = ''; return; }   // 派對大廳（第 0 關）不算
    // 換了一個 G（開新遊戲、讀檔、換世界）：編號跟記著的一樣是接著玩，不一樣就從頭算；這一局第一次存檔才有編號
    if (G !== S.soloG) {
      if (!(G.run && G.run !== 'legacy' && G.run === S.solo.run)) S.solo = { run: '', a: 0, c: 0, n: 0, dn: 0 };
      S.soloG = G; S.phase = ''; S.downNight = false; S.wasDown = false;
    }
    S.solo.run = String(G.run || 'now');
    const me = S.solo, b = S.best;
    count(me, mode === 'down', dt);
    b.a = Math.max(b.a, me.a); b.c = Math.max(b.c, me.c); b.n = Math.max(b.n, me.n);
  }
  function earn(n) {
    if (!(n > 0)) return;
    if (live()) { if (S.me) S.me.c += Math.floor(n); }
    else if (typeof G !== 'undefined' && G && G === S.soloG) { S.solo.c += Math.floor(n); S.best.c = Math.max(S.best.c, S.solo.c); }
  }

  function bind() {
    load();
    if (typeof Net !== 'undefined') Net.on('rk', (d, from) => {
      if (!d || !from || !S.me || from === Net.myId) return;
      S.rows.set(from, { name: String(d.n || '朋友').slice(0, 12), a: num(d.a, 1e7), c: num(d.c, 1e7), n: num(d.k, 999), dn: num(d.d, 9999), lv: num(d.l, 999), me: false });
    });
    if (!el('rank')) return;
    el('btnRank').onclick = () => open('title');
    el('btnPauseRank').onclick = () => open('pause');
    el('btnRankBack').onclick = close;
    el('rankTabs').innerHTML = TABS.map(([k, name]) => `<button data-t="${k}">${name}</button>`).join('');
    for (const b of document.querySelectorAll('#rankTabs button')) b.onclick = () => { S.tab = b.dataset.t; draw(); };
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else setTimeout(bind, 0);

  return { tick, earn, board, open, save, get rows() { return S.rows; }, get solo() { return S.solo; }, get best() { return S.best; } };
})();
