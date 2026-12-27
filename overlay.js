// 配信オーバーレイ（縦配信向け）
//   位置は管理画面の「設定」で変えられる。URLの後ろに付けると、そちらが優先:
//     ?top=15.5          上のかたまりの位置（画面の高さの%）
//     ?challenge=63      チャレンジと、ポイントが動いたときの表示の位置（画面の高さの%）
//     ?width=78          横幅（画面の幅の%）。小さくすると真ん中に寄る
//     ?scale=0.9         全体の大きさ
//     ?hide=feed,banner  隠す部品（bar / likes / score / feed / challenge / banner / final）
//     ?demo=1            見た目の確認用にチャレンジを回す（1 / 2 / 10。ポイントは動かない）
//     ?app=http://127.0.0.1:3941   つなぐアプリの場所（Web に置いたときの初期値はこれ）
//
// この画面は Web（https://〜）に置いても使える。そのときは、同じPCで動いている
// ポイント対決歌枠のアプリ（127.0.0.1:3941）につないで情報を受け取る。
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (n) => (n > 0 ? `+${n}` : n < 0 ? String(n) : '±0');
const SIDES = ['a', 'b'];
const PLATE = { a: 'plateA', b: 'plateB' };

const params = new URLSearchParams(location.search);
const root = document.documentElement.style;
if (params.get('scale')) root.setProperty('--s', params.get('scale'));
if (params.get('width')) root.setProperty('--w', params.get('width'));
const hide = (params.get('hide') || '').split(',').map((s) => s.trim()).filter(Boolean);
for (const h of hide) { const el = $(h); if (el) el.style.display = 'none'; }

const servedByApp = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) && location.protocol === 'http:';
const APP = (params.get('app') || (servedByApp ? '' : 'http://127.0.0.1:3941')).replace(/\/$/, '');
const WS_URL = APP ? APP.replace(/^http/, 'ws') + '/ws' : `ws://${location.host}/ws`;
const giftImg = (file) => (file ? `<img class="ic" src="${APP}/gifts/${encodeURIComponent(file)}" alt="">` : '');

let cfg = null;
let st = null;
let bootId = null;
let celebrate = false;

// アプリにつながっていないときは、画面の下に小さく知らせる（つながっていれば出ない）
let offlineTimer = null;
function showOffline(on) {
  if (!on) {
    clearTimeout(offlineTimer);
    offlineTimer = null;
    $('offline').classList.add('hidden');
    document.body.classList.remove('offline');
    return;
  }
  // つなぎ直しを何度くり返しても、最初に切れてから3秒たったら出す
  if (offlineTimer || document.body.classList.contains('offline')) return;
  offlineTimer = setTimeout(() => {
    offlineTimer = null;
    $('offline').classList.remove('hidden');
    document.body.classList.add('offline');
  }, 3000);
}

function connect() {
  let ws;
  try { ws = new WebSocket(WS_URL); } catch { showOffline(true); setTimeout(connect, 3000); return; }
  ws.onopen = () => showOffline(false);
  ws.onclose = () => { showOffline(true); setTimeout(connect, 1500); };
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data);
    // アプリが起動し直されたら、配信画面も新しいものに読み直す
    if (msg.type === 'hello') {
      if (bootId && msg.bootId !== bootId) location.reload();
      bootId = msg.bootId;
    }
    if (msg.type === 'config') { cfg = msg.config; applyConfig(); render(); }
    if (msg.type === 'state') { st = msg.state; render(); }
    if (msg.type === 'event') onEvent(msg.event);
  };
}

// ---------- 設定の反映・ギフト一覧 ----------
function applyConfig() {
  for (const p of SIDES) {
    root.setProperty(`--${p}`, cfg.players[p].color);
    $(PLATE[p]).querySelector('.nm').textContent = cfg.players[p].name;
  }
  root.setProperty('--top', (params.get('top') || cfg.layout.top) + 'vh');
  root.setProperty('--cy', (params.get('challenge') || cfg.layout.challenge) + 'vh');
  document.body.classList.toggle('swap', cfg.layout.swap);

  for (const p of SIDES) {
    const cells = [];
    if (cfg.comments.enabled) {
      cells.push(`<div class="cell" id="cell-${p}"><div class="emo">${esc(cfg.players[p].emoji.split(/[,、]/)[0])}<span class="n">${cfg.comments.perStep}コメ</span></div>
        <div class="cl">${fmt(cfg.comments.points)}</div><div class="prog"><i id="prog-${p}"></i></div></div>`);
    }
    for (const g of cfg.gifts) {
      if (g.player !== p) continue;
      const ic = giftImg(g.image) || '<div class="emo">🎁</div>';
      cells.push(`<div class="cell">${ic}${g.effect === 'points' ? `<div class="cl">${fmt(g.value)}</div>` : '<div class="cl c">チャレンジ</div>'}</div>`);
    }
    const box = $(p === 'a' ? 'giftsA' : 'giftsB');
    box.innerHTML = cells.join('');
    box.style.setProperty('--k', Math.min(1, 4 / Math.max(1, cells.length)).toFixed(3));
  }
  $('likes').classList.toggle('hidden', !cfg.likes.enabled);
}

// ---------- 常時表示 ----------
const shown = { a: 0, b: 0 }; // いま画面に出ている数字（数え上げる演出用）
let countTimer = null;
function drawPoints() {
  for (const p of SIDES) {
    const el = $(PLATE[p]).querySelector('.pt');
    el.firstElementChild.textContent = shown[p];
    el.classList.toggle('long', String(shown[p]).length > 4);
  }
}
function countUp() {
  let more = false;
  for (const p of SIDES) {
    const d = st.points[p] - shown[p];
    if (!d) continue;
    shown[p] += Math.sign(d) * Math.max(1, Math.floor(Math.abs(d) / 6));
    more = more || shown[p] !== st.points[p];
  }
  drawPoints();
  clearTimeout(countTimer);
  if (more) countTimer = setTimeout(countUp, 40);
}

// メーター：まれ。側の割合（%）。はじめの1ポイントで振り切れないよう、両方に少し足して計算する
function meterRate({ a, b }) {
  const base = Math.min(0, a, b); // マイナスのときは、低い方を0とみなす
  const K = 20;
  return Math.min(94, Math.max(6, ((a - base + K) / (a + b - base * 2 + K * 2)) * 100));
}

let firstState = true;
function render() {
  if (!st || !cfg) return;
  if (firstState) { firstState = false; Object.assign(shown, st.points); }
  countUp();
  $('meterA').style.width = meterRate(st.points) + '%';

  for (const p of SIDES) {
    const bar = $(`prog-${p}`);
    if (bar) bar.style.width = Math.min(100, (st.counters[p].progress / cfg.comments.perStep) * 100) + '%';
  }
  const lk = st.counters.likes.progress;
  $('likesBar').style.width = Math.min(100, (lk / cfg.likes.perStep) * 100) + '%';
  $('likesText').textContent = `❤ いいね ${lk} / ${cfg.likes.perStep} でチャレンジ！`;

  // 結果発表の表示（リロードしても出たままにする）
  if (st.phase === 'finished') { showFinal(celebrate); celebrate = false; } else $('final').classList.add('hidden');
}

function bump(el, cls) {
  if (!el) return;
  el.classList.remove('up', 'down', 'hit');
  void el.offsetWidth;
  el.classList.add(cls);
}

// ---------- イベント演出 ----------
function onEvent(ev) {
  if (!cfg) return;
  switch (ev.type) {
    case 'gift': if (ev.mapped && ev.active) gift(ev); break;
    case 'points': pointsMoved(ev); break;
    case 'milestone': milestone(ev); break;
    case 'spin': playChallenge(ev); break;
    case 'start': showBanner('', `<div class="b1">対決スタート！</div><div class="b2">${esc(cfg.players.a.name)} VS ${esc(cfg.players.b.name)}</div>`, 2600); break;
    case 'closed': showBanner('', `<div class="b1">受付終了！</div><div class="b2">${ev.waiting ? `残りのチャレンジは ${ev.waiting}回` : '結果発表をお待ちください'}</div>`, 2600); break;
    case 'finished': celebrate = true; clearStage(); break; // 直後に届く最新の状態で大きく出す
    case 'reset': clearStage(); break;
  }
}

function clearStage() {
  queue.length = 0;
  $('banner').classList.add('hidden');
  document.body.classList.remove('bannering');
  hideChallenge();
}

// ポイントが動いた瞬間：頭の上の数字を揺らす（増減の量は、下のギフトの流れ・バナー・チャレンジの結果に出る）
function pointsMoved(ev) {
  for (const p of SIDES) if (ev.moved[p]) bump($(PLATE[p]), ev.moved[p] > 0 ? 'up' : 'down');
}

function gift(ev) {
  const isP = ev.effect === 'points';
  const total = ev.value * ev.count;
  const cls = ev.effect === 'challenge1' ? 'both' : ev.player;
  addToast(cls, `${giftImg(ev.image)}<span class="nm">${esc(ev.nickname)}</span><span>${ev.count > 1 ? '×' + ev.count : ''}</span><span class="eff">${isP ? fmt(total) + 'pt' : 'チャレンジ'}</span>`);
  // 100ポイント以上は大きく出す
  if (isP && Math.abs(total) >= 100) {
    showBanner(ev.player, `${giftImg(ev.image)}<div class="b1">${esc(cfg.players[ev.player].name)} ${fmt(total)}pt！</div><div class="b2">${esc(ev.nickname)} さんの${esc(ev.label)}${ev.count > 1 ? ' ×' + ev.count : ''}</div>`, 3000);
    confetti(50, [cfg.players[ev.player].color, '#fff', '#ffd23f']);
  }
}

function milestone(ev) {
  if (ev.kind === 'likes') {
    bump($('likes'), 'hit');
    addToast('', `<span>❤ ${ev.amount}いいね達成！</span><span class="eff">チャレンジ${ev.steps > 1 ? ' ×' + ev.steps : ''}</span>`);
  } else {
    bump($(`cell-${ev.player}`), 'hit');
    addToast(ev.player, `<span>${esc(ev.emoji)} ${ev.amount}コメント達成！</span><span class="eff">${fmt(cfg.comments.points * ev.steps)}pt</span>`, 'cmtFeed');
  }
}

function addToast(cls, html, box = 'feed') {
  if (hide.includes('feed')) return;
  const div = document.createElement('div');
  div.className = `toast ${cls}`;
  div.innerHTML = html;
  const feed = $(box);
  feed.prepend(div);
  while (feed.children.length > 3) feed.lastChild.remove();
  setTimeout(() => { div.classList.add('out'); setTimeout(() => div.remove(), 500); }, 4500);
}

// ---------- チャレンジ ----------
const symNum = (v) => ({ cls: `${v > 0 ? 'p' : v < 0 ? 'm' : 'z'}${Math.abs(v) >= 5 ? ' big' : ''}`, text: v > 0 ? `+${v}` : String(v) });
const symTarget = (t) => ({ cls: t, text: t === 'both' ? '2人' : cfg.players[t].short });
const symHtml = (s) => `<div class="sym ${s.cls}">${esc(s.text)}</div>`;
const SPIN_CELLS = 16; // 止まるまでに流れるマスの数（だいたい）

// 1つの窓。list を何周も回して、index 番目で止める
function makeWin(list, index, wide) {
  const loops = Math.ceil(SPIN_CELLS / list.length);
  const el = document.createElement('div');
  el.className = 'win' + (wide ? ' wide' : '');
  el.innerHTML = `<div class="strip">${Array(loops + 1).fill(list.map(symHtml).join('')).join('')}</div>`;
  const strip = el.firstElementChild;
  // 帯の高さに対する割合で動かす（登場のアニメーション中に高さを測るとずれるため）
  const goal = `translateY(${(-(loops * list.length + index) / strip.children.length) * 100}%)`;
  let landed = false;
  el.spin = (ms) => {
    if (landed) return;
    strip.getBoundingClientRect(); // 差し込んだ直後でも、必ず先頭の目から回り始めるように
    strip.style.transition = `transform ${ms}ms cubic-bezier(.15, .7, .2, 1)`;
    strip.style.transform = goal;
    setTimeout(el.land, ms);
  };
  // 必ず結果の目で止める（配信ソフトが重くてアニメーションが遅れていても、結果とずれないように）
  el.land = () => {
    landed = true;
    strip.style.transition = 'none';
    strip.style.transform = goal;
    el.classList.add('hit');
  };
  return el;
}

let spinTimers = [];
const later = (fn, ms) => spinTimers.push(setTimeout(fn, ms));
function hideChallenge() {
  spinTimers.forEach(clearTimeout);
  spinTimers = [];
  $('challenge').classList.add('hidden');
  document.body.classList.remove('spinning');
}

function playChallenge(ev) {
  if (hide.includes('challenge')) return;
  hideChallenge();
  const T = ev.timing;
  const el = $('challenge');
  const who = ev.nickname ? `<b>${esc(ev.nickname)}</b><span>さんの</span>` : ev.label.startsWith('❤') ? `<span>${esc(ev.label)}</span>` : '';
  el.className = '';
  el.innerHTML = `<div class="dhead">${giftImg(ev.image)}${who}<span>${ev.n > 1 ? `${ev.n}連` : ''}チャレンジ！</span>${ev.waiting ? `<em>あと${ev.waiting}</em>` : ''}</div><div class="machine"></div><div class="dres"></div>`;
  const machine = el.querySelector('.machine');
  const wins = [];
  const addWin = (parent, win) => { parent.append(win); wins.push(win); return win; };

  if (ev.kind === 1) {
    const r = ev.results[0];
    const targets = ['a', 'b', 'both'];
    const t = addWin(machine, makeWin(targets.map(symTarget), targets.indexOf(r.target), true));
    const wait = document.createElement('div');
    wait.className = 'win';
    wait.innerHTML = symHtml({ cls: '', text: '？' });
    machine.append(wait);
    requestAnimationFrame(() => t.spin(T.targetStop));
    later(() => {
      const n = makeWin(cfg.challenge1.map(symNum), Math.max(0, cfg.challenge1.indexOf(r.value)), false);
      wins.push(n);
      wait.replaceWith(n);
      requestAnimationFrame(() => n.spin(T.stop - T.numStart));
    }, T.numStart);
  } else {
    const box = document.createElement('div');
    box.className = 'win wide';
    box.innerHTML = symHtml(symTarget(ev.player));
    machine.append(box);
    let parent = machine;
    if (ev.n > 1) {
      machine.style.flexDirection = 'column';
      box.style.setProperty('--h', 'calc(var(--u) * 7)');
      parent = document.createElement('div');
      parent.className = 'multi';
      machine.append(parent);
    }
    for (const r of ev.results) addWin(parent, makeWin(cfg.challenge2.map(symNum), Math.max(0, cfg.challenge2.indexOf(r.value)), false));
    // 10連は左上から順番に止まり、最後の1つが止まったら合計を出す
    requestAnimationFrame(() => wins.forEach((w, i) => w.spin(T.stop * (wins.length > 1 ? 0.45 + (0.55 * i) / (wins.length - 1) : 1))));
  }

  // 変動の表示を、チャレンジのすぐ上によける
  root.setProperty('--half', el.offsetHeight / 2 + 'px');
  document.body.classList.add('spinning');

  // 結果（アプリ側も同じ瞬間にポイントを動かす）
  later(() => {
    wins.forEach((w) => w.land());
    const target = ev.results[0].target;
    const total = ev.results.reduce((n, r) => n + r.value, 0);
    const name = target === 'both' ? '2人とも' : cfg.players[target].short;
    el.querySelector('.dres').innerHTML = `<span class="${target}">${esc(name)} ${total ? `${fmt(total)}pt${total > 0 ? '！' : '…'}` : '変化なし'}</span>`;
  }, T.stop);
  later(() => el.classList.add('out'), T.show - 300);
  later(hideChallenge, T.show);
}

// ---------- バナー（重ならないよう順番に出す） ----------
const queue = [];
let showing = false;
function showBanner(cls, html, ms) {
  if (hide.includes('banner')) return;
  queue.push({ cls, html, ms });
  while (queue.length > 3) queue.shift(); // たまりすぎたら古いものは出さない
  if (!showing) nextBanner();
}
function nextBanner() {
  const item = queue.shift();
  const el = $('banner');
  document.body.classList.toggle('bannering', !!item);
  if (!item) { showing = false; el.classList.add('hidden'); return; }
  showing = true;
  el.className = item.cls;
  el.innerHTML = item.html;
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(nextBanner, 400);
  }, item.ms);
}

// ---------- 結果発表 ----------
function showFinal(isNew) {
  if (hide.includes('final')) return;
  const el = $('final');
  const w = st.winner;
  const P = cfg.players;
  const wasHidden = el.classList.contains('hidden');
  el.classList.remove('hidden');
  const html = `
    <div class="f0">🎤 結果発表 🎤</div>
    <div class="f1 ${w === 'draw' ? 'both' : w}">${w === 'draw' ? '引き分け！' : `${esc(P[w].name)}<small>の勝ち！</small>`}</div>
    <div class="f2">${SIDES.map((p) => `<div class="${p}">${esc(P[p].name)}<b>${st.points[p]}</b></div>`).join('<span>VS</span>')}</div>
    ${cfg.texts.endSub ? `<div class="f3">${esc(cfg.texts.endSub)}</div>` : ''}`;
  if (el.dataset.html !== html) { el.dataset.html = html; el.innerHTML = html; }
  if (isNew && wasHidden) confetti(140, w === 'draw' ? [P.a.color, P.b.color, '#fff'] : [P[w].color, '#ffd23f', '#fff']);
}

function confetti(n, colors) {
  if (hide.includes('banner')) return;
  for (let i = 0; i < n; i++) {
    const c = document.createElement('div');
    c.className = 'confetti';
    c.style.left = Math.random() * 100 + 'vw';
    c.style.background = colors[i % colors.length];
    c.style.animationDuration = 2.5 + Math.random() * 2.5 + 's';
    c.style.animationDelay = Math.random() * 0.8 + 's';
    $('stage').append(c);
    setTimeout(() => c.remove(), 6000);
  }
}

connect();

// 見た目の確認用：?demo=1（チャレンジ1）／ 2（チャレンジ2）／ 10（10連）。この画面の中だけで回る
if (params.get('demo')) {
  setTimeout(() => {
    if (!cfg) return;
    const d = Number(params.get('demo'));
    const pick = (l) => l[Math.floor(Math.random() * l.length)];
    const g = cfg.gifts.find((x) => x.effect === 'challenge2') || { player: 'a', label: '', image: '' };
    if (d === 1) playChallenge({ kind: 1, n: 1, nickname: '', label: `❤${cfg.likes.perStep}いいね`, image: '', waiting: 0, results: [{ target: pick(['a', 'b', 'both']), value: pick(cfg.challenge1) }], timing: { targetStop: 1700, numStart: 2000, stop: 3900, show: 8000 } });
    else playChallenge({ kind: 2, n: d === 10 ? 10 : 1, nickname: 'プレビュー', label: g.label, image: g.image, player: g.player, waiting: 0, results: Array.from({ length: d === 10 ? 10 : 1 }, () => ({ target: g.player, value: pick(cfg.challenge2) })), timing: { stop: 2300, show: 8000 } });
  }, 800);
}
