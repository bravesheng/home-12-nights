'use strict';
// ===== 派對大廳（設計師第十一次紙條 32） =====
// 「跟朋友玩會先進入派對大廳（不管認不認識都在同一個大廳），站在同一個框裡選擇想去的關卡（框上顯示幾個人、哪一關）」
// 不另外架伺服器：大廳就是一個固定 id 的房間（net.js 的 host／join 的 lobby 選項，PeerJS 的 id 是 home12-lobby-<版本>-<第幾個>），
//   第一個連上的人當大廳主人（房主），其他人是客人；滿了（NET_LOBBY_MAX 個人）就換第 2、3… 個大廳。
//   大廳主人離開（回主選單、關掉、斷線、出發去某一關）時，還在大廳的人各自隔一小段亂數的時間重進一次，先到的人變成新的主人。
// 場景是「第 0 關」（data.js 的 ROOMS_W0、LOBBY0；game.js 的 isLobby()：只有走路，沒有怪物、時間不走、不存檔），
//   大家用現有的朋友人物互相看得到（名字、LV）。3D 在 render3d.js 最後面「派對大廳」那一段（照 Lobby.view() 畫框和立牌）。
// 地上 6 個框（第一～五世界、第六關）：走進去就算。每個人自己的框有變就送 'lbf' { f, ok }（ok：自己解鎖了那一關；每 2 秒重送），
//   大廳主人整理每個框有誰、倒數，每 0.5 秒廣播 'lbs'（[[幾個人, 剩幾秒（-1：沒有人解鎖）], …]）。
//   有人站進框就倒數 LOBBY_COUNT 秒（人走光就取消），站滿一個房間的人數（4 個）就縮成 LOBBY_FULL_COUNT 秒；
//   框裡至少要有一個人解鎖了那一關才會倒數（最先站進來的解鎖的人當房主）。一次最多帶 4 個人，多的留在大廳。
//   倒數結束：主人送 'lbgo' { w, leader, code, ids }。leader 離開大廳 → 開始那一關 → 用那個代碼開房間；
//   其他人離開大廳 → 用代碼加入（房主還在蓋世界時連不上，一直重試），之後就是原本「房主說了算」的流程。
//   leader 的存檔如果正好是那一關就接著玩（照常存檔）；不然開新的一局，而且不存檔（noSaveRun = 'party'，不蓋掉他原本的存檔；LV、圖鑑照記）。
// 這個檔案在 game.js 之前載入，用到的 G、mode、newGame、toast… 都是遊戲跑起來之後才呼叫。

const LOBBY_COUNT = 10;        // 有人站進框之後倒數幾秒出發
const LOBBY_FULL_COUNT = 3;    // 站滿 4 個人：縮成幾秒
const LOBBY_ROOMS = 5;         // 最多試到第幾個大廳
const LOBBY_SEND_MS = 2000, LOBBY_TICK_MS = 500, LOBBY_STALE_MS = 7000;

const Lobby = (() => {
  const S = {
    state: '',          // ''：不在大廳、'entering'：正在進（或重組）、'in'：在大廳裡、'going'：正在出發去某一關
    token: 0,           // 每次 enter 加 1（舊的那一次就不要再做了）
    myF: -1, sentF: -2, lastSend: 0, lastTick: 0,
    inF: new Map(),     // 大廳主人：id → { f, ok, at, since }
    dl: [],             // 大廳主人：每個框倒數到什麼時候（0：沒在倒數）
    view: [],           // 每個框 [幾個人, 剩幾秒]
    going: '', goAt: 0, hiddenAt: 0,
  };
  const now = () => performance.now();
  const el = id => document.getElementById(id);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const inLobbyWorld = () => typeof mode !== 'undefined' && mode !== 'title' && !!G && curWorld === 0;
  const amHost = () => !Net.active || Net.isHost;     // 沒連線（自己一個人在大廳）也當成主人，自己算
  const myId = () => (Net.active ? Net.myId : 'me');
  const frames = () => LOBBY0.frames;
  // 這一關你解鎖了沒（測試版全開；第四世界有網路時可以直接玩、第六關要前五個世界都解鎖）
  function unlocked(w) {
    return w === 1 ? true : w === 2 ? w2Unlocked() : w === 3 ? w3Unlocked() : w === 4 ? w4Open() : w === 5 ? w5Unlocked() : w === 6 ? allUnlocked() : false;
  }
  const say = (msg, cls) => { if (typeof toast === 'function' && inLobbyWorld()) toast(msg, cls); };
  const panelMsg = msg => { const m = el('fMsg'); if (m) m.textContent = msg; };

  // ---------- 進大廳 ----------
  // 第 n 個大廳：先加入；沒有人開（peer-unavailable）就自己開；開的時候剛好被別人搶先（unavailable-id）就回頭加入；滿了、連不上就換下一個
  async function enter() {
    const av = Net.available();
    if (!av.ok) { panelMsg(av.why); return false; }
    if (S.state === 'entering' && Net.busyNow) return false;
    const tok = ++S.token;
    S.state = 'entering';
    if (Net.active) Net.leave('left');   // 原本開著房間或在別人的房間：先離開（onClose 看到 entering 會留在原地）
    panelMsg('正在進派對大廳……');
    for (let n = 1; n <= LOBBY_ROOMS; n++) {
      for (let round = 0; round < 2; round++) {
        if (tok !== S.token) return false;
        let why = '';
        try { await Net.join('', { lobby: n }); if (Net.lobby === n) return entered(tok, n); why = 'busy'; } catch (e) { why = (e && e.type) || 'err'; }
        if (tok !== S.token) return false;
        if (why !== 'peer-unavailable') break;   // 滿了、逾時：換下一個大廳
        try { await Net.host({ lobby: n }); if (Net.lobby === n) return entered(tok, n); why = 'busy'; } catch (e) { why = (e && e.type) || 'err'; }
        if (why !== 'unavailable-id') break;     // 被搶先了：回頭加入；其他的錯：換下一個
      }
    }
    if (tok !== S.token) return false;
    S.state = '';
    panelMsg('📴 進不了派對大廳（請確認有連上 Wi-Fi），等一下再試');
    if (inLobbyWorld()) { toTitle(); panelMsg(''); }
    return false;
  }
  function entered(tok, n) {
    if (tok !== S.token) return false;
    S.state = 'in'; S.inF.clear(); S.dl = []; S.view = []; S.sentF = -2; S.going = '';
    panelMsg('');
    Net.hidePanel();
    // 大廳主人：自己先進大廳的場景（客人由 net.js 的 enterWorld 照主人的世界（第 0 關）進來）；重組的時候人已經在大廳裡了
    if (Net.isHost && !inLobbyWorld()) { noSaveRun = ''; newGame('normal', 0); }
    else if (inLobbyWorld()) say(Net.isHost ? '🎉 你現在是大廳主人' : '🎉 回到派對大廳了', 'good');
    return true;
  }
  // net.js 的 leave 問：離開了大廳的房間，要不要留在原地（true：不回主選單）
  function onClose(why, wasGuest) {
    if (S.state === 'going' || S.state === 'entering') return true;
    if (S.state !== 'in') return false;
    if (wasGuest && (why === 'closed' || why === 'lost' || why === 'hostaway') && inLobbyWorld()) {
      // 大廳主人走了：隔一小段亂數的時間重進，先到的人變成新的主人（「他離開時換人」）
      S.state = 'entering'; S.inF.clear(); S.view = [];
      const tok = ++S.token;
      setTimeout(() => { if (tok === S.token && S.state === 'entering') { if (inLobbyWorld()) enter(); else S.state = ''; } }, 300 + Math.random() * 1500);
      return true;
    }
    S.state = '';
    return false;
  }

  // ---------- 框 ----------
  function frameAt(x, y) {
    const fs = frames();
    for (let i = 0; i < fs.length; i++) if (Math.abs(x - fs[i].x) <= fs[i].r && Math.abs(y - fs[i].y) <= fs[i].r) return i;
    return -1;
  }
  function setIn(id, f, ok) {
    f = Number.isInteger(f) && f >= 0 && f < frames().length ? f : -1;
    if (f < 0) { S.inF.delete(id); return; }
    const cur = S.inF.get(id), t = now();
    if (cur && cur.f === f) { cur.at = t; cur.ok = !!ok; } else S.inF.set(id, { f, ok: !!ok, at: t, since: t });
  }
  // 大廳主人每 0.5 秒：整理每個框有誰、倒數，時間到就出發
  function hostTick(t) {
    const ids = new Set(Net.active ? Net.roster().map(r => r.id) : [myId()]);
    for (const [id, v] of S.inF) if (!ids.has(id) || t - v.at > LOBBY_STALE_MS) S.inF.delete(id);
    let went = false;
    S.view = frames().map((F, i) => {
      const mem = [...S.inF].filter(([, v]) => v.f === i).sort((a, b) => a[1].since - b[1].since);
      if (!mem.length) { S.dl[i] = 0; return [0, 0]; }
      if (!mem.some(([, v]) => v.ok)) { S.dl[i] = 0; return [mem.length, -1]; }   // 沒有人解鎖這一關：不倒數
      if (!S.dl[i]) S.dl[i] = t + LOBBY_COUNT * 1000;
      if (mem.length >= Net.max) S.dl[i] = Math.min(S.dl[i], t + LOBBY_FULL_COUNT * 1000);
      const left = (S.dl[i] - t) / 1000;
      if (left > 0 || went) return [mem.length, Math.max(1, Math.ceil(left))];
      went = true; S.dl[i] = 0;
      go(F, mem.slice(0, Net.max));
      return [Math.max(0, mem.length - Net.max), 0];
    });
    if (Net.active) Net.send('lbs', S.view);
  }
  function go(F, mem) {
    const ids = mem.map(m => m[0]), leader = mem.find(m => m[1].ok)[0];
    const msg = { w: F.w, leader, code: Net.randCode(), ids };
    for (const id of ids) S.inF.delete(id);
    if (Net.active) Net.send('lbgo', msg);
    if (ids.includes(myId())) setTimeout(() => depart(msg, myId()), Net.active ? 600 : 0);   // 大廳主人自己也要走：等訊息送出去再離開
    else say(`🚀 ${ids.length} 個人出發去「${WORLD_NAMES[F.w]}」`);
  }
  // 出發：leader 開房間、開始那一關；其他人用代碼加入
  async function depart(msg, me) {
    if (S.state !== 'in' || !inLobbyWorld()) return;
    const w = msg.w | 0, solo = msg.ids.length < 2;
    if (!(w >= 1 && w <= 6)) return;
    S.state = 'going'; S.goAt = 0; S.going = `🚀 正在前往「${WORLD_NAMES[w]}」……`; S.token++;
    syncHud();
    if (Net.active) Net.leave('left');
    if (msg.leader === me) {
      // 先蓋好那一關再開房間：蓋世界的時候平板會卡住幾秒，那時候朋友連進來會以為房主斷線了
      S.state = ''; S.going = '';
      startWorld(w, solo);
      if (!solo) { try { await Net.host({ code: msg.code }); } catch (e) { toast('📴 開不了房間，朋友進不來，你先自己玩', 'warn'); } }
      return;
    }
    let ok = false;
    for (let i = 0; i < 40 && !ok && S.state === 'going'; i++) {   // 房主蓋好世界才開房間：在那之前連不上，一直試（最多一分多鐘）
      await sleep(i ? 1500 : 1200);
      if (S.state !== 'going' || !inLobbyWorld()) return;
      try { await Net.join(msg.code); ok = Net.active && !Net.lobby; } catch (e) { /* 房主還在蓋世界：等一下再試 */ }
    }
    if (S.state !== 'going') return;
    S.going = '';
    if (ok) { S.goAt = now(); return; }   // 接下來 net.js 會等房主進遊戲，再帶你進去（換了世界就不算在大廳了：下面的 setInterval）
    S.state = '';
    say('📡 連不上一起出發的人，回到大廳', 'warn');
    enter();
  }
  function startWorld(w, solo) {
    const s = readSave();
    if (s && worldOf(s.world) === w) {
      noSaveRun = '';
      if (loadGame()) { startPlay(); showBig(`第 ${G.day} 天`, solo ? '接著玩你的存檔' : '接著玩你的存檔，朋友馬上就進來'); return; }
    }
    noSaveRun = 'party';   // 新的一局：不存檔，才不會蓋掉你原本的存檔（LV、圖鑑照記）
    newGame('normal', w);
    askLen();   // 帶頭的人設定這一關的白天和晚上多長
    toast('🎉 派對局：這一局不會存檔（你原本的存檔不會變），等級和圖鑑照樣會記', 'good');
  }

  // ---------- 每 0.1 秒（自己的計時器：大廳主人開著暫停畫面時也要照樣倒數，不能把大家卡住） ----------
  function tick() {
    if (S.state === '' && inLobbyWorld()) { S.state = 'in'; S.inF.clear(); S.dl = []; S.view = []; S.sentF = -2; }   // 沒連線直接進大廳（測試用的 ?world=0）
    if (S.state !== 'in') return;
    const t = now(), p = G.p;
    G.t = 40;   // 時間不走，一直是白天
    S.myF = frameAt(p.x, p.y);
    if (S.myF !== S.sentF || t - S.lastSend > LOBBY_SEND_MS) {
      S.sentF = S.myF; S.lastSend = t;
      const ok = S.myF >= 0 && unlocked(frames()[S.myF].w);
      if (amHost()) setIn(myId(), S.myF, ok); else Net.send('lbf', { f: S.myF, ok: ok ? 1 : 0 });
    }
    if (amHost() && t - S.lastTick > LOBBY_TICK_MS) { S.lastTick = t; hostTick(t); }
  }
  Net.on('lbf', (d, from) => { if (S.state === 'in' && Net.isHost && Net.lobby && d) setIn(from, d.f, d.ok); });
  Net.on('lbs', d => { if (S.state === 'in' && !Net.isHost && Array.isArray(d)) S.view = d.slice(0, 12).map(v => (Array.isArray(v) ? [v[0] | 0, v[1] | 0] : [0, 0])); });
  Net.on('lbgo', d => {
    if (S.state !== 'in' || !Net.lobby || !d || !Array.isArray(d.ids)) return;
    if (d.ids.includes(Net.myId)) depart(d, Net.myId);
    else say(`🚀 ${d.ids.length} 個人出發去「${WORLD_NAMES[d.w] || '？'}」`);
  });
  Net.on('@leave', d => { if (d) S.inF.delete(d.id); });

  // 給畫面用的：每個框是哪一關、幾個人、剩幾秒、你解鎖了沒、你是不是站在裡面
  function view() {
    return frames().map((F, i) => {
      const v = S.view[i] || [0, 0];
      return { w: F.w, x: F.x, y: F.y, r: F.r, side: F.side, n: v[0], left: v[1], locked: !unlocked(F.w), mine: S.state === 'in' && S.myF === i };
    });
  }
  function count() { return Net.active ? Net.roster().length : 1; }

  // ---------- 畫面：上面的一行字（哪個大廳、幾個人、你站的框）；樣式自己帶，不動 style.css ----------
  const css = document.createElement('style');
  css.textContent = `
#lobbyHud{position:fixed;left:50%;top:calc(env(safe-area-inset-top,0px) + 52px);transform:translateX(-50%);z-index:30;pointer-events:none;text-align:center;color:#fff;font-weight:700;text-shadow:0 2px 6px #000;max-width:92vw}
#lobbyHud .lh-top{display:inline-block;background:rgba(20,16,30,.72);border:1px solid rgba(255,255,255,.25);border-radius:14px;padding:6px 14px;font-size:15px}
#lobbyHud .lh-frame{margin-top:8px;font-size:22px;background:rgba(20,16,30,.78);border:2px solid #ffd166;border-radius:14px;padding:8px 16px;display:inline-block}
#lobbyHud .lh-frame.lock{border-color:#ff7a7a}
#lobbyHud .lh-frame small{display:block;font-size:14px;font-weight:400;opacity:.9}
#lobbyHud .lh-go{margin-top:8px;font-size:22px;background:rgba(30,60,30,.85);border:2px solid #8f8;border-radius:14px;padding:10px 18px;display:inline-block}
#lobbyQuit,#lobbyBrag,#lobbyCode{pointer-events:auto;margin-left:10px;font-size:13px;padding:3px 10px;border-radius:10px;border:1px solid rgba(255,255,255,.4);background:rgba(0,0,0,.35);color:#fff}
body.lobby #clock,body.lobby #bars .bar:not(#lvBar),body.lobby #bars .coins,body.lobby #bottom,body.lobby #minimap,body.lobby #twhistle,body.lobby #tbtns .tb[data-k="q"],body.lobby #tbtns .tb[data-k="e"],body.lobby #tbtns .tb[data-k="f"]{display:none!important}
#fLobbyBox{margin:6px 0 10px}
#fLobbyBox button{font-size:20px;padding:12px 18px;width:100%}
#fLobbyBox p{margin:6px 0 0}
`;
  document.head.appendChild(css);
  let hud = null, hudKey = '';
  function syncHud() {
    const show = (S.state === 'in' || S.state === 'going' || S.state === 'entering') && inLobbyWorld() && mode === 'play';
    if (!hud) {
      if (!show) return;
      hud = document.createElement('div'); hud.id = 'lobbyHud';
      document.body.appendChild(hud);
      hud.addEventListener('click', e => { const id = e.target && e.target.id; if (id === 'lobbyQuit') toTitle(); else if (id === 'lobbyBrag') openBrag(); else if (id === 'lobbyCode') openCode(); });   // 炫耀寵物（mount.js）、輸入代碼（dex.js）
    }
    let html = '';
    if (show) {
      html = `<div class="lh-top">🎉 派對大廳${Net.lobby > 1 ? ' ' + Net.lobby : ''}・${count()} 個人${S.state === 'entering' ? '・正在重新整理大廳……' : '・走進地上的框選關卡'}<button id="lobbyBrag">🐾 炫耀寵物</button><button id="lobbyCode">🎟️ 輸入代碼</button><button id="lobbyQuit">離開</button></div>`;
      if (S.state === 'going') html += `<br><div class="lh-go">${S.going}</div>`;
      else if (S.state === 'in' && S.myF >= 0) {
        const F = frames()[S.myF], v = S.view[S.myF] || [0, 0], lock = !unlocked(F.w), n = Math.max(1, v[0]);
        const line = v[1] < 0 ? '這一關要有解鎖的人一起站進來才會出發' : v[1] > 0 ? `${v[1]} 秒後出發` : '準備出發……';
        html += `<br><div class="lh-frame${lock ? ' lock' : ''}">${lock ? '🔒 ' : ''}${WORLD_NAMES[F.w]}・${n} 個人・${line}<small>${lock ? '你還沒解鎖這一關：跟解鎖的人站在同一個框就能一起去（走出框就取消）' : '站在同一個框裡的人會一起去（走出框就取消）'}</small></div>`;
      }
    }
    if (html !== hudKey) { hudKey = html; hud.innerHTML = html; hud.style.display = html ? '' : 'none'; }
  }
  setInterval(() => {
    // 回主選單、去了別的世界：不在大廳了
    if ((S.state === 'in' || S.state === 'going') && !inLobbyWorld()) { S.state = ''; S.going = ''; S.goAt = 0; S.inF.clear(); S.view = []; }
    // 加入了一起出發的房間，可是房主一直沒進遊戲（一分鐘）：回大廳
    if (S.state === 'going' && S.goAt && now() - S.goAt > 60000) { S.goAt = 0; S.state = ''; S.going = ''; enter(); }
    syncHud();
  }, 200);
  setInterval(() => { if (inLobbyWorld()) tick(); }, 100);
  // 大廳主人切到別的 App 一陣子再回來：其他人多半已經重組大廳了，自己也重進一次（才會跟大家在同一個大廳）
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { S.hiddenAt = now(); return; }
    if (S.state === 'in' && Net.isHost && Net.lobby && inLobbyWorld() && S.hiddenAt && now() - S.hiddenAt > 6000) enter();
  });

  // 「👥 朋友」畫面上的「🎉 進派對大廳」
  function bindUI() {
    const b = el('fLobby');
    if (!b) return;
    b.onclick = async () => {
      if (typeof Sound !== 'undefined') Sound.init();
      b.disabled = true;
      try { await enter(); } finally { b.disabled = false; }
    };
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindUI); else setTimeout(bindUI, 0);

  return {
    enter, tick, view, count, onClose, unlocked,
    get state() { return S.state; },
    get frame() { return S.myF; },
    dbg: () => ({ state: S.state, myF: S.myF, view: S.view, inF: [...S.inF].map(([id, v]) => [id, v.f, v.ok]), host: amHost(), lobby: Net.lobby }),
  };
})();
