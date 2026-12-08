// 給与管理（GitHub Pages）。データは Apps Script「給与管理API」
const API_URL = 'https://script.google.com/macros/s/AKfycbzfDB7qWwrDIopBHLIH34zLu9vflIpP0dejBXhr14lSZSXCole3aM1YYYiBa0GsMoKYrg/exec';
const KEY = { pass: 'kyPass', tab: 'kyTab', snap: 'kySnap' }; // localStorage は他のアプリと同じオリジンなので ky〜
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem(k); } catch (e) {} },
};
const $ = id => document.getElementById(id);
const yen = n => (n < 0 ? '−' : '') + '¥' + Math.abs(Math.round(n || 0)).toLocaleString('ja-JP');
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pad = n => String(n).padStart(2, '0');
const shiftYm = (ym, k) => { const d = new Date(Number(ym.slice(0, 4)), Number(ym.slice(5)) - 1 + k, 1); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
const ymJa = ym => `${ym.slice(0, 4)}年${Number(ym.slice(5))}月`;
const numOrBlank = v => v === '' || v == null ? '' : Number(v);

const api = (fn, ...args) => call(fn, args).then(o => o.result);
// month を付けると、保存のあとにその月の計算も一緒に返ってくる（o.month）
function call(fn, args, month) {
  if (!API_URL) return Promise.reject(new Error('API の URL がまだ入っていません（app.js の API_URL）'));
  return fetch(API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ fn, args, month, pass: store.get(KEY.pass, '') }) })
    .then(r => r.json()).then(o => {
      if (o.auth) {
        store.del(KEY.snap);
        if (state.snapInit) { store.del(KEY.pass); location.reload(); } // 前回の内容を出している途中で合言葉が使えないとわかった。数字ごと消して入口に戻す
        else showLogin('合言葉が違います');
        throw new Error('auth');
      }
      if (o.error) throw new Error(o.error);
      return o;
    });
}
const say = (msg, err) => { $('status').textContent = msg || ''; $('status').className = 'small ' + (err ? 'err' : 'muted'); };
const fail = e => { if (e.message !== 'auth') say(e.message, true); };

// ===== 状態 =====
const now = new Date();
const state = { ym: now.getFullYear() + '-' + pad(now.getMonth() + 1), tab: 'month', people: [], biz: [], settings: {}, month: null, year: now.getFullYear(), metric: 'gross', annual: null,
  months: {}, pending: {}, gen: 0, saving: false }; // months＝読んだ月を覚えておく、gen＝保存・更新のたびに増やし、前に頼んだ古い読み込みを捨てる
const byId = id => state.people.find(p => p.ID === id) || {};

// ===== 入口 =====
function showLogin(msg) { $('shell').hidden = true; $('login').hidden = false; $('loginErr').textContent = msg || ''; $('pass').focus(); }
$('loginBtn').onclick = () => {
  store.del(KEY.snap); // 前に入っていた人の分を出さない
  store.set(KEY.pass, $('pass').value.trim());
  $('loginErr').textContent = '確認中…';
  invalidate(); state.month = null;
  boot().then(d => { $('login').hidden = true; start(d); }).catch(e => { if (e.message !== 'auth') $('loginErr').textContent = e.message; });
};
$('pass').onkeydown = e => { if (e.key === 'Enter') $('loginBtn').click(); };
$('logout').onclick = () => { store.del(KEY.snap); store.del(KEY.pass); location.reload(); }; // 前の人の数字を画面に残さない
// 人員などと、今の月の計算を同時に頼む（順番に待たない）
function boot(fresh) {
  state.pass = store.get(KEY.pass, '');
  if (MONTH_TABS.includes(store.get(KEY.tab, 'month'))) fetchMonth(state.ym).catch(() => {});
  return fresh ? api('init', true) : api('init');
}

function start(d) {
  $('shell').hidden = false;
  applyInit(d);
  openTab();
}
function openTab() {
  $('ym').value = state.ym;
  const ys = []; for (let y = 2026; y <= now.getFullYear() + 1; y++) ys.push(y);
  $('yYear').innerHTML = ys.map(y => `<option value="${y}">${y}年（支払った年）</option>`).join('');
  $('yYear').value = state.year;
  showTab(store.get(KEY.tab, 'month'));
}
// サーバーから届いた人員など（snap＝端末に残した前回の分）を使う
function applyInit(d, snap) {
  setInit(d); state.initAt = Date.now() - (d.age || 0); state.snapInit = !!snap; state.snapErr = false;
  // 事業責任者：担当事業だけ。確定・年間・設定・削除は出さない
  state.me = d.me || { role: 'admin' };
  const admin = state.me.role === 'admin';
  $('who').textContent = admin ? '管理者' : `${state.me.name}（${(state.me.biz || []).join('・')}）`;
  ['year', 'set'].forEach(t => document.querySelector(`.tabs [data-tab=${t}]`).hidden = !admin);
  $('fixBtn').hidden = !admin;
  if (!admin && ['year', 'set'].includes(store.get(KEY.tab, 'month'))) store.set(KEY.tab, 'month');
  lockSnap(); saveSnap();
}
function setInit(d) {
  state.people = d.people; state.biz = d.biz; state.settings = d.settings; if (d.bizInfo) state.bizInfo = d.bizInfo; if (d.issuers) state.issuers = d.issuers;
  document.querySelector('#pDlg [name=発行元]').innerHTML = '<option value="">（事業の設定に従う）</option>' + (state.issuers || []).map(x => `<option>${esc(x.name)}</option>`).join('');
  const opts = '<option value="">すべての事業</option>' + d.biz.map(b => `<option>${esc(b)}</option>`).join('');
  ['mBiz', 'aBiz', 'pBiz'].forEach(id => { const v = $(id).value; $(id).innerHTML = opts; $(id).value = v; });
  { const v = $('fBiz').value; $('fBiz').innerHTML = opts; $('fBiz').value = v; }
  document.querySelector('#pDlg [name=所属事業]').innerHTML = d.biz.map(b => `<option>${esc(b)}</option>`).join('');
}

// ===== 前回の画面（端末に残す） =====
// 開いたらすぐ前回の数字を出し、裏で最新に差し替える。最新が届くまで、入力・保存・確定・明細は使えない
// 残すのは今月と先月の計算と、その表示に使う項目だけ。口座・住所・電話・生年月日などは残さない。ログアウトで消す
const SNAP_PEOPLE = ['ID', '氏名', '区分', '所属事業', '兼務事業', '状態', '時給', '基本給', '通勤手当', '受託者ID', 'シートID'];
const SNAP_DROP = ['金融機関', '支店', '口座種別', '口座番号'];
const snapYms = () => { const d = new Date(), ym = d.getFullYear() + '-' + pad(d.getMonth() + 1); return [ym, shiftYm(ym, -1)]; };
function saveSnap() {
  // 別のタブでログアウト・別の人がログインしていたら残さない
  if (state.snapInit || !state.me || !state.pass || store.get(KEY.pass, '') !== state.pass) return;
  const months = {}; snapYms().forEach(ym => { if (state.months[ym]) months[ym] = { d: state.months[ym].d, at: state.months[ym].at }; });
  if (!Object.keys(months).length) return;
  const people = state.people.map(p => Object.fromEntries(SNAP_PEOPLE.map(k => [k, p[k]])));
  const o = { v: 1, init: { people, biz: state.biz, settings: {}, me: state.me }, months };
  store.set(KEY.snap, JSON.parse(JSON.stringify(o, (k, v) => SNAP_DROP.includes(k) || k === 'snap' ? undefined : v)));
}
// 前回の分を出せたら true
function startSnap() {
  const s = store.get(KEY.snap, null);
  if (!s || s.v !== 1 || !s.months || !s.months[state.ym] || !MONTH_TABS.includes(store.get(KEY.tab, 'month'))) return false;
  try {
    snapYms().forEach(ym => { if (s.months[ym]) { s.months[ym].d.snap = true; state.months[ym] = s.months[ym]; } });
    $('shell').hidden = false;
    applyInit(s.init, true);
    openTab();
    return true;
  } catch (e) { store.del(KEY.snap); state.months = {}; state.pending = {}; state.month = null; state.me = null; state.snapInit = false; state.gen++; $('shell').hidden = true; return false; }
}
const snapOn = () => !!(state.snapInit || (state.month && state.month.snap)); // 画面に前回の分が混ざっているか
function lockSnap() {
  const on = snapOn();
  $('shell').classList.toggle('snap', on);
  document.querySelectorAll('#attForm, #attGrid, #feeEdit, #feeTbl, #monthTbl, #printAll, #fixBtn, #tab-att .att-save, #tab-fee .att-save').forEach(el => { el.inert = on; });
  ['people', 'year', 'set'].forEach(t => { document.querySelector(`.tabs [data-tab=${t}]`).disabled = !!state.snapInit; });
}
const snapSay = err => {
  err = err || state.snapErr;
  const t = new Date((state.months[state.ym] || {}).at || Date.now()), day = t.toDateString() === new Date().toDateString() ? '' : `${t.getMonth() + 1}/${t.getDate()} `;
  say(`前回の内容（${day}${hm(t)} 時点）・` + (err ? '最新を確認できませんでした。「更新」を押してください' : '最新を確認中…'), err);
};

// ===== タブ =====
const MONTH_TABS = ['month', 'att', 'fee'];
document.querySelectorAll('.tabs button').forEach(b => b.onclick = () => showTab(b.dataset.tab));
function showTab(t) {
  state.tab = t; store.set(KEY.tab, t);
  document.querySelectorAll('.tabs button').forEach(x => x.classList.toggle('on', x.dataset.tab === t));
  ['month', 'att', 'fee', 'people', 'year', 'set'].forEach(k => $('tab-' + k).hidden = k !== t);
  $('ymBar').hidden = !MONTH_TABS.includes(t);
  if (MONTH_TABS.includes(t)) loadMonth();
  if (t === 'people') { renderPeople(); freshInit(true); }
  if (t === 'year') loadYear();
  if (t === 'set') { renderSettings(); loadManagers(); freshInit(true); }
}

// ===== 月 =====
$('ym').onchange = () => { if ($('ym').value) { state.ym = $('ym').value; loadMonth(); } };
$('prevM').onclick = () => { state.ym = shiftYm(state.ym, -1); $('ym').value = state.ym; loadMonth(); };
$('nextM').onclick = () => { state.ym = shiftYm(state.ym, 1); $('ym').value = state.ym; loadMonth(); };

// 覚えている計算（画面・サーバー）をすぐ出す。10分より古ければ、裏でシートの最新を読んで差し替える（入力中なら差し替えない）
const STALE = 10 * 60 * 1000;
const monthReady = () => state.month && state.month.ym === state.ym; // 画面に出ているのが、選んでいる月か
const hm = t => { const d = new Date(t); return d.getHours() + ':' + pad(d.getMinutes()); };
// 覚えた計算を忘れる。ym を渡すとその月だけ（勤怠・報酬の保存はほかの月に関係ない）
function invalidate(ym) { state.gen++; if (ym) delete state.months[ym]; else state.months = {}; state.pending = {}; state.annual = null; }
function fetchMonth(ym, fresh) {
  if (state.pending[ym]) return state.pending[ym];
  const gen = state.gen;
  const old = state.months[ym];
  const p = (old && old.d.snap ? afterSnap(ym) : api('month', ym, !!fresh)).then(d => { if (gen === state.gen) { state.months[ym] = { d, at: Date.now() - (d.age || 0) }; saveSnap(); } return d; })
    .finally(() => { if (state.pending[ym] === p) delete state.pending[ym]; });
  return state.pending[ym] = p;
}
// 前回の分を出している間：サーバーが覚えている分（10分以内なら使う）とシートの読み直しを同時に頼み、先に届いた方を使う
function afterSnap(ym) {
  const full = api('month', ym, true), quick = api('month', ym, false).then(d => d.age > STALE ? full : d);
  return new Promise((ok, ng) => { let n = 0; const bad = e => { if (++n === 2) ng(e); }; quick.then(ok, bad); full.then(ok, bad); });
}
// その事業が確定済みか（月の全部の確定も含む）。確定日時か true を返す
const bizFixed = (biz, d = state.month) => !!d && (d.fixed ? d.fixedAt || true : (d.fixedBiz || {})[biz || '共通'] || false);
function showMonth(d) {
  state.month = d;
  $('shell').classList.remove('old');
  const fbs = Object.keys(d.fixedBiz || {});
  $('fixedTag').hidden = !d.fixed && !fbs.length;
  $('fixedTag').textContent = d.fixed ? '確定済み ' + d.fixedAt : '確定済み：' + fbs.join('・');
  renderMonth(); renderAtt(); renderFee();
  lockSnap();
  if (snapOn()) snapSay(); else say(hm((state.months[d.ym] || { at: Date.now() }).at) + ' 時点');
}
// 見ている月の1つ前を、裏で読んでおく（‹ を押したらすぐ一覧が出る）
function warmPrev(ym) { const prev = shiftYm(ym, -1), m = state.months[prev]; if (prev >= '2026-01' && (!m || m.d.snap) && !state.pending[prev]) fetchMonth(prev).catch(() => {}); }
function loadMonth(fresh) {
  const ym = state.ym, gen = state.gen, hit = state.months[ym];
  const back = !!hit && !fresh; // もう画面に出せるものがある
  if (hit && state.month !== hit.d) showMonth(hit.d);
  const snap = back && !!hit.d.snap;
  if (back && !snap && Date.now() - hit.at < STALE) { if (state.snapInit) snapSay(); else say(hm(hit.at) + ' 時点'); warmPrev(ym); return Promise.resolve(); }
  if (!monthReady()) { $('shell').classList.add('old'); $('fixedTag').hidden = true; }
  if (snap) snapSay(); else say(back ? hm(hit.at) + ' 時点（新しいか確認中…）' : '読み込み中…');
  return fetchMonth(ym, fresh || back).then(d => {
    if (ym !== state.ym || gen !== state.gen) return;
    if (back && !snap && (monthDirty() || monthFocus())) { state.months[ym] = hit; say(hm(hit.at) + ' 時点（入力中なので更新していません）'); return; }
    showMonth(d);
    if (back) freshInit(false); // 人員なども、今読んだ最新に合わせる
    else if (!fresh && d.age > STALE) loadMonth(); // サーバーが覚えていた古い分を先に出したので、裏で最新を読む
    warmPrev(ym);
  }).catch(e => { if (ym === state.ym && gen === state.gen) { if (snap && e.message !== 'auth') snapSay(true); else fail(e); } });
}
// 人員・設定が10分より古ければ裏で読み直す（編集中は差し替えない）
function freshInit(fresh) {
  if (state.snapInit || Date.now() - state.initAt < STALE) return;
  const gen = state.gen;
  api('init', fresh).then(d => {
    if (gen !== state.gen || $('pDlg').open) return;
    if (MONTH_TABS.includes(state.tab) && (monthDirty() || monthFocus())) return;
    if (state.tab === 'set' && (dirtyIn(SET_INPUTS) || SET_INPUTS.some(id => $(id).contains(document.activeElement)))) return;
    setInit(d); state.initAt = Date.now() - (d.age || 0);
    if (state.tab === 'people') renderPeople();
    if (state.tab === 'set') renderSettings();
    if (MONTH_TABS.includes(state.tab) && monthReady()) showMonth(state.month);
  }).catch(() => {});
}
// 今の月を変える保存。保存した後の計算も1回の通信で受け取って出す
function saveMonth(fn, ...args) {
  if (snapOn()) return Promise.reject(new Error('最新を確認しています。少し待ってから押してください'));
  if (!monthReady()) return Promise.reject(new Error('この月を読み込んでから押してください'));
  if (state.saving) return Promise.reject(new Error('前の保存が終わるまで待ってください'));
  const ym = state.ym;
  state.saving = true;
  return call(fn, args, ym).then(o => {
    invalidate(ym);
    if (!o.month) return loadMonth();
    state.months[ym] = { d: o.month, at: Date.now() - (o.month.age || 0) }; saveSnap();
    if (ym === state.ym) showMonth(o.month); else return loadMonth();
  }, e => { invalidate(); say(''); throw e; }) // 届いたかわからないので、次に開いたとき読み直す
    .finally(() => { state.saving = false; });
}

// ===== 更新ボタン =====
// 入力して保存していないものがあるか（描いたときの値と比べる）
const changed = el => /^(checkbox|radio)$/.test(el.type) ? el.checked !== el.defaultChecked
  : el.tagName === 'SELECT' ? el.selectedIndex !== Math.max(0, [...el.options].findIndex(o => o.defaultSelected)) : el.value !== el.defaultValue;
const dirtyIn = ids => ids.some(id => [...$(id).querySelectorAll('input, select')].some(changed));
const markClean = id => $(id).querySelectorAll('input, select').forEach(el => { if (el.tagName === 'SELECT') [...el.options].forEach(o => { o.defaultSelected = o.selected; }); else if (/^(checkbox|radio)$/.test(el.type)) el.defaultChecked = el.checked; else el.defaultValue = el.value; });
const MONTH_INPUTS = ['attForm', 'attGrid', 'feeEdit'], SET_INPUTS = ['setList', 'bizRows', 'issRows', 'mgrRows'];
const monthDirty = () => dirtyIn(MONTH_INPUTS) || feeRowsChanged();
const monthFocus = () => MONTH_INPUTS.some(id => $(id).contains(document.activeElement));
const feeRowsChanged = () => !!state.month && !!state.feePerson && $('feeEdit').querySelectorAll('tbody tr[data-id]:not([data-id=""])').length !== state.month.fees.filter(f => f.人ID === state.feePerson).length;
$('refresh').onclick = () => {
  const b = $('refresh'), t = state.tab;
  if (state.saving) { say('保存が終わってから更新してください', true); return; }
  if ((monthDirty() || (t === 'set' && dirtyIn(SET_INPUTS))) && !confirm('保存していない入力があります。更新すると消えます。更新しますか？')) return;
  b.disabled = true; b.textContent = '更新中…'; $('shell').classList.add('busy');
  invalidate();
  const gen = state.gen;
  const init = api('init', true).then(d => { if (gen === state.gen && !$('pDlg').open) { applyInit(d); return true; } });
  const tab = MONTH_TABS.includes(t) ? fetchMonth(state.ym, true) : t === 'year' ? loadYear(true) : null;
  Promise.all([init, tab]).then(([ok]) => {
    if (!ok || gen !== state.gen) return false;
    if (MONTH_TABS.includes(state.tab)) return loadMonth().then(() => { if (monthReady()) showMonth(state.month); return true; });
    if (state.tab === 'people') renderPeople();
    if (state.tab === 'year') renderYear();
    if (state.tab === 'set') { renderSettings(); loadManagers(); }
    return true;
  }).then(ok => { b.textContent = ok ? '✓ 更新しました' : '↻ 更新'; })
    .catch(e => { if (e.message !== 'auth') { b.textContent = '更新できません'; fail(e); } else b.textContent = '↻ 更新'; })
    .finally(() => { b.disabled = false; $('shell').classList.remove('busy'); setTimeout(() => { if (!b.disabled) b.textContent = '↻ 更新'; }, 2000); });
};

// ===== 月次 =====
['mSearch', 'mKind', 'mBiz'].forEach(id => $(id).oninput = renderMonth);
// 業務委託は時給制（人員に時給がある・通知書が時給制）かフルコミかで分けて見せる
const KINDS = ['社員', 'アルバイト', '業務委託（フルコミ）', '業務委託（時給）'];
function kindOf(r) {
  if (r.kind !== '業務委託') return r.kind;
  const p = byId(r.id);
  const hourly = p.ID ? Number(p.時給) > 0 : (r.notices || []).some(n => /時給/.test(n.contract || ''));
  return hourly ? '業務委託（時給）' : '業務委託（フルコミ）';
}
// 業務委託は事業（通知書）ごとに1行に分ける。兼務の人も、事業をまたいで合計しない（src＝もとの行、n＝その事業の通知書）
function splitBiz(rows) {
  const out = rows.flatMap(r => r.notices && r.notices.length ? r.notices.map(n => Object.assign({}, r, { src: r, n, biz: n.biz, bizSplit: [{ biz: n.biz, amount: n.fee + n.expense }],
    gross: n.fee + n.expense, taxable: n.fee, tax: n.tax, resident: 0, other: n.other || 0, dedTotal: n.tax + (n.other || 0), net: n.pay })) : [Object.assign({}, r, { src: r })]);
  const ord = b => { const i = state.biz.indexOf(b); return i < 0 ? 999 : i; };
  return out.sort((a, b) => ord(a.biz) - ord(b.biz) || String(a.biz).localeCompare(String(b.biz)));
}
const inBizRow = (r, biz) => !biz || (r.n ? r.biz === biz : r.biz === biz || (r.bizSplit || []).some(b => b.biz === biz));
const heads = rows => new Set(rows.map(r => r.id)).size; // 人数（兼務の人は1人）
// 一覧で選んでいる条件に合う行
function pickRows() {
  const q = $('mSearch').value.trim(), kind = $('mKind').value, biz = $('mBiz').value;
  return splitBiz(state.month.rows).filter(r => (!q || r.name.includes(q) || r.id.includes(q)) && (!kind || kindOf(r) === kind) && inBizRow(r, biz));
}
function renderMonth() {
  const d = state.month; if (!d) return;
  const fb = $('mBiz').value, all = splitBiz(d.rows).filter(r => inBizRow(r, fb)); // 事業を選んだら、上の合計もその事業だけ
  const sum = k => all.reduce((s, r) => s + (r[k] || 0), 0);
  const cnt = k => heads(all.filter(r => kindOf(r) === k));
  $('tGross').textContent = yen(sum('gross'));
  $('tGrossD').textContent = (fb ? fb + '：' : '') + `社員 ${cnt('社員')}・アルバイト ${cnt('アルバイト')}・委託（フルコミ）${cnt('業務委託（フルコミ）')}・委託（時給）${cnt('業務委託（時給）')} 人`;
  $('tDed').textContent = yen(sum('dedTotal'));
  $('tDedD').textContent = (fb ? fb + '：' : '') + `所得税 ${yen(sum('tax'))}・住民税 ${yen(sum('resident'))}`;
  $('tNet').textContent = yen(sum('net'));
  $('tNetD').textContent = (fb ? fb + '：' : '') + `支給日 ${all[0] ? all[0].payDate : '—'}`;
  const need = d.rows.filter(r => r.needTax);
  $('monthNotice').innerHTML = (need.length ? `<div class="notice">乙欄で 88,000円以上の人は所得税を表で調べて「勤怠」に手入力してください：${need.map(r => esc(r.name)).join('、')}</div>` : '')
    + (d.stNote ? `<div class="notice">${esc(d.stNote)}</div>` : '');
  // 事業別
  const biz = {};
  all.forEach(r => { const kd = kindOf(r); (r.bizSplit || []).forEach(b => { const o = biz[b.biz] || (biz[b.biz] = Object.fromEntries(KINDS.map(x => [x, 0]))); o[kd] += b.amount; }); });
  const bk = Object.keys(biz).sort((a, b) => state.biz.indexOf(a) - state.biz.indexOf(b));
  const KH = ['社員', 'アルバイト', '委託（フルコミ）', '委託（時給）'];
  $('bizTbl').innerHTML = bk.length ? `<thead><tr><th>事業</th>${KH.map(h => `<th>${h}</th>`).join('')}<th>合計</th></tr></thead><tbody>`
    + bk.map(k => { const o = biz[k]; return `<tr><td>${esc(k)}</td>${KINDS.map(x => `<td>${yen(o[x])}</td>`).join('')}<td><b>${yen(KINDS.reduce((s, x) => s + o[x], 0))}</b></td></tr>`; }).join('')
    + `<tr class="total"><td>合計</td>${KINDS.map(x => `<td>${yen(bk.reduce((s, k) => s + biz[k][x], 0))}</td>`).join('')}<td>${yen(sum('gross'))}</td></tr></tbody>`
    : '<tbody><tr><td class="empty">この月のデータはまだありません</td></tr></tbody>';
  // 一覧
  const rows = pickRows();
  const line = r => `<tr data-id="${esc(r.id)}"><td>${esc(r.name)}${r.needTax ? '<span class="tag warn">所得税未入力</span>' : ''}</td><td class="l">${kindOf(r)}</td><td class="l">${esc(r.biz)}</td><td>${yen(r.gross)}</td><td>${yen(r.taxable)}</td><td>${yen(r.tax)}</td><td>${yen(r.resident)}</td><td>${yen(r.other)}</td><td><b>${yen(r.net)}</b></td><td>${hasSlip(r) ? `<button class="ghost sm" data-slip="${esc(r.id)}" data-biz="${esc(r.biz)}">明細</button>` : ''}</td></tr>`;
  const grp = k => { const g = rows.filter(r => r.biz === k); const at = bizFixed(k), n = g.filter(hasSlip).length; return `<tr class="grp"><td colspan="10"><div class="grp-act">${n ? `<button class="ghost sm" data-gprint="${esc(k)}">明細をまとめて印刷（${n}件）</button>` : ''}${state.me.role === 'admin' ? `<button class="${at ? 'ghost' : 'primary'} sm" data-gfix="${esc(k || '共通')}">${at ? '確定を取り消す' : 'この事業を確定'}</button>` : ''}</div>${esc(k || '（事業なし）')}${at ? `<span class="tag">確定済み${at === true ? '' : ' ' + esc(at)}</span>` : ''}<span class="muted small">　${heads(g)}人・総支給 ${yen(g.reduce((t, r) => t + r.gross, 0))}・差引支給 ${yen(g.reduce((t, r) => t + r.net, 0))}</span></td></tr>` + g.map(line).join(''); };
  $('monthTbl').innerHTML = '<thead><tr><th>氏名</th><th class="l">区分</th><th class="l">事業</th><th>総支給</th><th>課税対象</th><th>所得税</th><th>住民税</th><th>その他</th><th>差引支給</th><th></th></tr></thead><tbody>'
    + [...new Set(rows.map(r => r.biz))].map(grp).join('')
    + (rows.length ? '' : '<tr><td colspan="10" class="empty">該当する人がいません</td></tr>') + '</tbody>';
  $('monthTbl').querySelectorAll('[data-slip]').forEach(b => b.onclick = () => latest(() => openSlips(splitBiz(state.month.rows).filter(r => r.id === b.dataset.slip && String(r.biz) === b.dataset.biz))));
  $('monthTbl').querySelectorAll('[data-gprint]').forEach(b => b.onclick = () => latest(() => openSlips(pickRows().filter(r => String(r.biz || '') === b.dataset.gprint))));
  $('monthTbl').querySelectorAll('[data-gfix]').forEach(b => b.onclick = () => fixClick(b, b.dataset.gfix));
  // 上のボタン：事業を選んでいればその事業、選んでいなければ月の全部
  const on = fb ? bizFixed(fb) : d.fixed;
  $('fixBtn').textContent = fb ? (on ? 'この事業の確定を取り消す' : 'この事業を確定') : on ? '全事業の確定を取り消す' : '全事業をまとめて確定';
  $('fixBtn').className = on ? 'ghost' : 'primary';
  fixArm = { key: '', at: 0 };
}
$('printAll').onclick = () => latest(() => openSlips(pickRows()));
// 明細は、裏で最新を確認している途中なら、それが済んでから開く（古い数字で印刷しない）
function latest(f) {
  if (!monthReady() || snapOn()) return;
  const ym = state.ym, gen = state.gen, hit = state.months[ym], p = state.pending[ym];
  if (!p || !hit || Date.now() - hit.at < STALE) return f();
  say('最新を確認してから開きます…');
  p.then(d => { if (ym !== state.ym || gen !== state.gen) return; if (state.month !== d) { state.month = d; renderMonth(); } f(); }).catch(fail);
}
// 確定・取り消し（2回押す）。biz が空なら月の全部。区分や名前で絞っていても、その事業の全員が対象
var fixArm = { key: '', at: 0 };
function fixClick(b, biz) {
  const d = state.month; if (!d) return;
  const on = biz ? bizFixed(biz) : d.fixed, key = d.ym + '|' + biz + '|' + !!on, name = biz || '全事業';
  if (fixArm.key !== key || Date.now() - fixArm.at > 4000) { fixArm = { key, at: Date.now() }; b.textContent = `もう一度押すと${name}の${on ? '確定を取り消し' : '全員分を確定'}`; return; }
  fixArm = { key: '', at: 0 };
  b.textContent = on ? '取り消し中…' : '確定中…'; say(`${name}を${on ? '取り消し中…' : '確定中…'}`);
  saveMonth(on ? 'unconfirmMonth' : 'confirmMonth', d.ym, biz).catch(e => { renderMonth(); fail(e); if (e.message !== 'auth') alert(e.message); });
}
$('fixBtn').onclick = () => fixClick($('fixBtn'), $('mBiz').value);

// ===== 給与明細 =====
// 社員・アルバイトは給与明細を1枚、業務委託は事業ごとに御支払通知書を1枚ずつ
// rows は splitBiz で事業ごとに分けた行。押した行の事業の通知書だけ出す（兼務の人のほかの事業の分は出さない）
const hasSlip = r => !r.notices || !!r.n;
function openSlips(rows) {
  rows = rows.filter(hasSlip);
  if (!rows.length) { $('slipClose').onclick(); say('出せる明細がありません', true); return; }
  state.slipKeys = rows.map(r => r.id + '|' + r.biz);
  $('slips').innerHTML = rows.map(r => r.n ? noticeHtml(r.src, r.n) : slipHtml(r.src)).join('');
  $('slips').querySelectorAll('[data-pdf]').forEach(b => b.onclick = () => savePdf([b.closest('.slip')]));
  bindSlipEdit();
  $('slipPdfAll').textContent = `PDFを保存（${$('slips').querySelectorAll('.slip').length}件）`;
  $('slipMsg').textContent = '';
  $('slipView').hidden = false; $('shell').hidden = true;
  window.scrollTo(0, 0);
}
$('slipClose').onclick = () => { $('slipView').hidden = true; $('shell').hidden = false; };
$('slipPrint').onclick = () => window.print();
$('slipPdfAll').onclick = () => savePdf([...$('slips').querySelectorAll('.slip')]);

// ===== PDFの保存先 =====
// 住宅設備は「フォート支払い通知書」、それ以外は「エナジー支払い通知書」のフォルダに入れる（2026-12-08）
// フォルダは最初に1回だけ選んでもらい、この端末のブラウザ（IndexedDB）に覚える。使えるのはパソコンの Chrome・Edge で管理者のときだけ。ほかは今までどおりダウンロード
const FORT = 'フォート支払い通知書', ENERGY = 'エナジー支払い通知書';
const pdfFolder = biz => /^住宅設備/.test(biz || '') ? FORT : ENERGY;
const canPickDir = () => !!window.showDirectoryPicker && !!window.indexedDB && state.me && state.me.role === 'admin';
// フォルダの覚え書き。v を渡すと入れる、渡さなければ出す
const dirDb = (name, v) => new Promise((ok, ng) => {
  const q = indexedDB.open('kyuyo-dirs', 1);
  q.onupgradeneeded = () => q.result.createObjectStore('dir');
  q.onerror = () => ng(q.error);
  q.onsuccess = () => {
    const db = q.result, t = db.transaction('dir', v ? 'readwrite' : 'readonly'), r = v ? t.objectStore('dir').put(v, name) : t.objectStore('dir').get(name);
    t.oncomplete = () => { db.close(); ok(v || r.result || null); };
    t.onerror = t.onabort = () => { db.close(); ng(t.error); };
  };
});
// そのフォルダに今すぐ書けるなら返す。ask＝ブラウザの許可の確認を出してよい（ボタンを押した直後だけ出せる）
async function readyDir(name, ask) {
  try {
    const h = await dirDb(name); if (!h) return null;
    const o = { mode: 'readwrite' };
    if (await h.queryPermission(o) !== 'granted' && !(ask && await h.requestPermission(o) === 'granted')) return null;
    for await (const k of h.keys()) break; // フォルダが消えた・移ったときは、ここで失敗する
    return h;
  } catch (e) { return null; }
}
// 使うフォルダを全部そろえる。足りなければ小窓で選んでもらう。返すのは {フォルダ名: フォルダ}、'download'、null（やめる）
async function askDirs(names) {
  const dirs = {};
  for (const n of names) { const h = await readyDir(n, true); if (h) dirs[n] = h; }
  if (names.every(n => dirs[n])) return dirs;
  return new Promise(done => {
    const dlg = $('dirDlg'), end = v => { dlg.onclose = null; dlg.close(); done(v); };
    const draw = () => {
      $('dirRows').innerHTML = names.map(n => `<div class="dlg-acts"><b style="flex:1">${n}</b>${dirs[n] ? '<span class="tag">選びました</span>' : `<button type="button" class="primary" data-dir="${n}">フォルダを選ぶ</button>`}</div>`).join('');
      $('dirRows').querySelectorAll('[data-dir]').forEach(b => b.onclick = async () => {
        const n = b.dataset.dir; $('dirErr').textContent = '';
        try {
          const h = await readyDir(n, true) || await window.showDirectoryPicker({ id: n === FORT ? 'fort' : 'energy', mode: 'readwrite' });
          if (h.name.normalize('NFC') !== n) { $('dirErr').textContent = `「${h.name}」が選ばれました。「${n}」を選んでください`; return; }
          await dirDb(n, h); dirs[n] = h;
          if (names.every(x => dirs[x])) end(dirs); else draw();
        } catch (e) { if (e.name !== 'AbortError') $('dirErr').textContent = 'フォルダを使えません：' + e.message; }
      });
    };
    $('dirErr').textContent = ''; draw();
    $('dirDown').onclick = () => end('download'); $('dirCancel').onclick = () => end(null); dlg.onclose = () => { if (!dlg.open) done(null); }; // Esc で閉じたとき。前に閉じた合図が遅れて届いても、開いている間は無視する
    dlg.showModal();
  });
}
// 同じ名前のファイルがあれば、新しい内容に置き換える
async function writePdf(dir, file, blob) {
  const w = await (await dir.getFileHandle(file, { create: true })).createWritable();
  try { await w.write(blob); await w.close(); } catch (e) { try { await w.abort(); } catch (e2) {} throw e; }
}

// 1枚ずつPDFファイルにする（A4。画面の幅に関係なく同じ見た目にするため、幅を決めた入れ物に写して作る）
async function savePdf(els) {
  if (!window.html2pdf) { alert('PDFの部品を読み込めませんでした。ネットにつないで開き直してください'); return; }
  const btn = $('slipPdfAll'), label = btn.textContent, count = {};
  if (btn.disabled) return;
  btn.disabled = true; $('slipMsg').textContent = '';
  try {
    const dirs = canPickDir() ? await askDirs([...new Set(els.map(x => pdfFolder(x.dataset.biz)))].sort()) : 'download';
    if (!dirs) return;
    for (let i = 0; i < els.length; i++) {
      btn.textContent = `PDFを作成中… ${i + 1}/${els.length}`;
      // 画面の位置・幅・スクロールに左右されないよう、写しを html2pdf にそのまま渡す（html2pdf が自分の入れ物で A4 幅に並べて画像にする）
      const wrap = document.createElement('div'); wrap.className = 'pdf-wrap'; const c = els[i].cloneNode(true); c.querySelectorAll('.no-print').forEach(x => x.remove()); wrap.appendChild(c);
      // 画像にしてから A4 1ページに収まるように縮めて貼る（長くても幅が広くても切れない）
      const w = html2pdf().set({ margin: 0, image: { type: 'jpeg', quality: 0.95 }, html2canvas: { scale: 2, backgroundColor: '#ffffff', scrollX: 0, scrollY: 0 }, jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' } }).from(wrap);
      const canvas = await w.toCanvas().get('canvas');
      const pdf = await w.toPdf().get('pdf');
      while (pdf.internal.getNumberOfPages() > 0) pdf.deletePage(1);
      pdf.addPage('a4', 'portrait');
      const PW = 210, PH = 297, M = 8, maxW = PW - M * 2, maxH = PH - M * 2;
      let iw = maxW, ih = canvas.height * maxW / canvas.width;
      if (ih > maxH) { ih = maxH; iw = canvas.width * maxH / canvas.height; }
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.95), 'JPEG', (PW - iw) / 2, M, iw, ih);
      const file = els[i].dataset.file + '.pdf', to = pdfFolder(els[i].dataset.biz);
      if (dirs === 'download') { pdf.save(file); await new Promise(r => setTimeout(r, 400)); }
      else { await writePdf(dirs[to], file, pdf.output('blob')); count[to] = (count[to] || 0) + 1; }
    }
    if (dirs !== 'download') $('slipMsg').textContent = '保存しました：' + Object.keys(count).map(k => `${k} ${count[k]}件`).join('、');
  } catch (e) {
    const n = Object.values(count).reduce((a, b) => a + b, 0);
    $('slipMsg').textContent = ''; alert(`PDFの保存が途中で止まりました（${els.length}件のうち${n}件は保存済み）。もう一度押してください。\n${e.message}`);
  } finally { btn.disabled = false; btn.textContent = label; }
}
const fileName = s => String(s).replace(/[\\/:*?"<>|\s]+/g, '');
const dateJa = d => { const [y, m, dd] = d.split('-'); return `${y}年${Number(m)}月${Number(dd)}日`; };

// ===== 明細の編集（その月・その人だけ。確定した月はできない） =====
const canEdit = biz => state.month && !bizFixed(biz);
function editPanel(r, items, ded, removed, biz) {
  if (!canEdit(biz) || !items.every(x => x.key)) return '';
  const row = x => `<tr data-key="${esc(x.key)}" data-name="${esc(x.name)}" data-amount="${x.amount}">
      <td>${x.fixedName ? esc(x.name) : `<input data-f="name" value="${esc(x.name)}">`}${x.edited ? `<div class="small muted">修正済み（元：${esc(x.orig.item || x.name)} ${yen(x.orig.amount)}）</div>` : ''}</td>
      <td><input data-f="amount" type="number" inputmode="numeric" value="${x.amount}"></td>
      <td>${x.fixedName ? '' : '<label class="chk"><input type="checkbox" data-f="del"> 消す</label>'}</td>
      <td>${x.edited ? '<button class="ghost sm" data-reset>元に戻す</button>' : ''}</td></tr>`;
  return `<div class="no-print slip-edit" hidden data-pid="${esc(r.id)}">
    <h3>明細を直す <span class="small muted">（${ymJa(r.ym)}分・この人だけ。保存すると合計と振込額に反映されます）</span></h3>
    <table class="tbl"><thead><tr><th class="l">項目</th><th>金額</th><th></th><th></th></tr></thead><tbody>${items.map(row).join('')}
      ${ded.length ? `<tr><td colspan="4" class="l small muted">控除（金額だけ直せます）</td></tr>` + ded.map(row).join('') : ''}</tbody></table>
    ${removed.length ? `<p class="small muted">消した行：${removed.map(x => `${esc(x.item)} ${yen(x.amount)} <button class="ghost sm" data-restore="${esc(x.key)}">戻す</button>`).join('　')}</p>` : ''}
    <p class="att-save"><button class="primary" data-save-edit>保存</button><button class="ghost" data-cancel-edit>閉じる</button><span class="small muted" data-edit-msg></span></p>
  </div>`;
}
function bindSlipEdit() {
  const send = (pid, edits, msgEl) => {
    msgEl.textContent = '保存中…';
    saveMonth('saveSlipEdits', state.ym, pid, edits).then(() => {
      const keys = state.slipKeys || [];
      openSlips(splitBiz(state.month.rows).filter(r => keys.includes(r.id + '|' + r.biz)));
    }).catch(e => { if (e.message !== 'auth') msgEl.textContent = e.message; });
  };
  $('slips').querySelectorAll('[data-edit]').forEach(b => b.onclick = () => { const p = b.closest('.slip').querySelector('.slip-edit'); p.hidden = !p.hidden; });
  $('slips').querySelectorAll('.slip-edit').forEach(panel => {
    const pid = panel.dataset.pid, msg = panel.querySelector('[data-edit-msg]');
    panel.querySelector('[data-cancel-edit]').onclick = () => { panel.hidden = true; };
    panel.querySelectorAll('[data-reset]').forEach(b => b.onclick = () => send(pid, [{ キー: b.closest('tr').dataset.key, reset: true }], msg));
    panel.querySelectorAll('[data-restore]').forEach(b => b.onclick = () => send(pid, [{ キー: b.dataset.restore, reset: true }], msg));
    panel.querySelector('[data-save-edit]').onclick = () => {
      const edits = [];
      panel.querySelectorAll('tr[data-key]').forEach(tr => {
        const nameEl = tr.querySelector('[data-f=name]'), amt = tr.querySelector('[data-f=amount]').value, del = tr.querySelector('[data-f=del]');
        const name = nameEl ? nameEl.value.trim() : tr.dataset.name;
        if (del && del.checked) edits.push({ キー: tr.dataset.key, 削除: true });
        else if (name !== tr.dataset.name || String(amt) !== String(tr.dataset.amount)) edits.push({ キー: tr.dataset.key, 項目: nameEl ? name : '', 金額: amt === '' ? 0 : Number(amt) });
      });
      if (!edits.length) { msg.textContent = '変えたところがありません'; return; }
      send(pid, edits, msg);
    };
  });
}

// 時給制の人は出勤日数・稼働時間を出す（時給の行がある通知書。兼務でなければその1枚）
function attOnNotice(r, n) {
  if (!r.att || !(r.att.days || r.att.work)) return '';
  const hasHourly = n.lines.some(l => l.src === '時給'), anyHourly = (r.notices || []).some(x => x.lines.some(l => l.src === '時給'));
  if (!hasHourly && (anyHourly || (r.notices || []).length > 1)) return '';
  return `${r.att.days ? `<tr><th>出勤日数</th><td>${r.att.days} 日</td></tr>` : ''}${r.att.work ? `<tr><th>稼働時間</th><td>${r.att.work} 時間</td></tr>` : ''}`;
}

// 御支払通知書（適格仕入明細書を兼ねる）。既存の「給与管理」の業務委託明細と同じ項目
// お振込先（人員の口座。口座は管理者だけが持っているので、責任者の画面では出ない）
function bankHtml(r, cls) {
  const p = (state.people || []).find(x => x.ID === r.id) || {};
  if (!p.金融機関 && !p.口座番号) return '';
  const br = String(p.支店 || '').trim(), brJa = br && !/(支店|出張所|営業部|本店)$/.test(br) ? br + '支店' : br;
  return `<div class="${cls}"><span>お振込先</span><b>${esc([p.金融機関, brJa, p.口座種別, p.口座番号].filter(Boolean).join('　'))}</b>${p.フリガナ ? `<small>口座名義　${esc(p.フリガナ)}</small>` : ''}</div>`;
}
function noticeHtml(r, n) {
  const is = (r.issuers && r.issuers[n.biz]) || r.issuer || {}, today = new Date().toISOString().slice(0, 10);
  const rows = n.lines.map((l, i) => `<tr><td>${i + 1}</td><td class="l">${esc(l.item || '報酬')}${l.edited ? '<span class="tag warn no-print">修正済み</span>' : ''}</td><td>${l.qty ? l.qty + (l.unit === 'h' ? ' h' : '') : '-'}</td><td>${l.price ? yen(l.price) : '-'}</td><td>${yen(l.amount)}</td><td class="l">${l.expense ? '非課税（実費立替）' : '10%（標準税率）'}</td></tr>`).join('');
  const taxNote = n.tax ? '' : '　※源泉徴収非該当';
  const file = fileName(`${r.ym}_${r.code || r.id}_${r.name}_支払通知書${splitBiz(state.month.rows).filter(x => x.id === r.id).length > 1 ? '_' + n.biz : ''}`);
  return `<article class="slip notice" data-biz="${esc(n.biz)}" data-file="${esc(file)}">
    <div class="no-print slip-one">${canEdit(n.biz) && n.lines.every(l => l.key) ? '<button class="ghost sm" data-edit>編集</button> ' : ''}<button class="ghost sm" data-pdf>この1枚をPDF</button></div>
    ${editPanel(r, n.lines.map(l => ({ key: l.key, name: l.item || '報酬', amount: l.amount, edited: l.edited, orig: l.orig })), [], (r.removed || []).filter(x => (x.biz || '共通') === n.biz), n.biz)}
    <h1 class="nt">御 支 払 通 知 書</h1>
    <div class="nt-head">
      <table class="nt-kv"><tr><th>対象月度</th><td>${ymJa(r.ym)}度</td></tr><tr><th>受託者ID</th><td>${esc(r.code || r.id)}</td></tr>
        <tr><th>受託者氏名</th><td><b>${esc(r.name)} 様</b></td></tr>${r.bizIds && r.bizIds[n.biz] ? `<tr><th>事業部ID</th><td>${esc(r.bizIds[n.biz])}</td></tr>` : ''}${r.reg ? `<tr><th>受託者登録番号</th><td>${esc(r.reg)}</td></tr>` : ''}<tr><th>契約業務区分</th><td>${esc(n.contract)}</td></tr>${attOnNotice(r, n)}<tr><th>事業</th><td>${esc(n.biz)}</td></tr></table>
      <table class="nt-kv"><tr><th>発行日</th><td>${dateJa(today)}</td></tr><tr><th>発行元</th><td>${esc(is.name || '')}</td></tr><tr><th>登録番号</th><td>${esc(is.reg || '')}</td></tr>
        <tr><th>本社所在地</th><td>${esc(is.addr || '')}</td></tr><tr><th>代表</th><td>${esc(is.rep || '')}</td></tr><tr><th>連絡先</th><td>${esc(is.tel || '')}</td></tr></table>
    </div>
    <p class="nt-msg">平素は格別のお引き立てを賜り、厚く御礼申し上げます。下記のとおり業務委託報酬の御支払内容をご通知いたします（本通知書は適格請求書等保存方式に基づく適格仕入明細書を兼ねております）。</p>
    <div class="nt-pay"><div><span>今回御支払金額（差引振込額）</span><b>${yen(n.pay)}</b><small>（業務報酬 ＋ 立替実費${n.tax ? ' − 源泉所得税' : ''}${n.other ? ' − その他控除' : ''}）${taxNote}</small></div>
      <div><span>お支払期日（振込予定日）</span><b class="d">${dateJa(r.payDate)}</b></div></div>
    ${bankHtml(r, 'nt-bank')}
    <table class="tbl nt-t"><thead><tr><th>No.</th><th class="l">業務項目・品名</th><th>数量 / 時間</th><th>単価（税込）</th><th>金額（税込）</th><th class="l">消費税率 / 区分</th></tr></thead><tbody>${rows}</tbody></table>
    <table class="tbl nt-sum">
      <tr><td>業務報酬小計（10%対象・税込）</td><td>${yen(n.fee)}</td></tr>
      <tr><td>うち消費税額（10%）</td><td>${yen(n.consumption)}</td></tr>
      ${n.expense ? `<tr><td>立替実費（非課税）</td><td>${yen(n.expense)}</td></tr>` : ''}
      ${n.tax ? `<tr><td>源泉所得税</td><td>−${yen(n.tax)}</td></tr>` : ''}
      ${n.other ? `<tr><td>その他控除</td><td>−${yen(n.other)}</td></tr>` : ''}
      <tr class="total"><td>今回御支払金額</td><td>${yen(n.pay)}</td></tr>
    </table>
  </article>`;
}

function slipHtml(r) {
  const isFee = r.kind === '業務委託';
  const title = isFee ? '報酬支払明細書' : '給与明細書';
  const payRows = r.pay.map(p => `<tr><td>${esc(p.k)}${p.note ? `<span class="muted small"> ${esc(p.note)}</span>` : ''}${p.edited ? '<span class="tag warn no-print">修正済み</span>' : ''}</td><td>${yen(p.v)}</td></tr>`).join('');
  const de = r.dedEd || {};
  const ded = [[r.taxLabel, r.tax, de.所得税]].concat(isFee ? [] : [['住民税', r.resident, de.住民税]]).concat(r.other || de.その他控除 ? [['その他控除', r.other, de.その他控除]] : []);
  const edits = isFee ? '' : editPanel(r, r.pay.map(p => ({ key: p.key, name: p.k, amount: p.v, edited: p.edited, orig: p.orig })),
    [['所得税', r.tax], ['住民税', r.resident], ['その他控除', r.other]].map(([k, v]) => ({ key: 'ded:' + k, name: k, amount: v, fixedName: true, edited: !!de[k], orig: de[k] ? { item: k, amount: de[k].orig } : null })), r.removed || [], r.biz);
  const att = r.att ? `<table class="tbl slip-t"><thead><tr><th>勤怠</th><th></th></tr></thead><tbody>
    <tr><td>出勤日数</td><td>${r.att.days} 日</td></tr><tr><td>勤務時間</td><td>${r.att.work} 時間</td></tr>
    <tr><td>残業時間</td><td>${r.att.ot} 時間</td></tr><tr><td>深夜時間</td><td>${r.att.night} 時間</td></tr><tr><td>休日時間</td><td>${r.att.hol} 時間</td></tr></tbody></table>` : '';
  return `<article class="slip" data-biz="${esc(r.biz || '')}" data-file="${esc(fileName(`${r.ym}_${r.code || r.id}_${r.name}_給与明細`))}">
    <div class="no-print slip-one">${edits ? '<button class="ghost sm" data-edit>編集</button> ' : ''}<button class="ghost sm" data-pdf>この1枚をPDF</button></div>
    ${edits}
    <header><div><h1>${title}</h1><div class="muted">${ymJa(r.ym)}分　支給日 ${r.payDate.replace(/-/g, '/')}</div></div>
      <div class="r"><div class="nm">${esc(r.name)} 様</div><div class="muted small">${esc(r.id)}・${r.kind}・${esc(r.biz)}</div></div></header>
    <div class="slip-grid">
      <table class="tbl slip-t"><thead><tr><th>支給</th><th></th></tr></thead><tbody>${payRows}<tr class="total"><td>${isFee ? '報酬合計' : '総支給額'}</td><td>${yen(r.gross)}</td></tr></tbody></table>
      <table class="tbl slip-t"><thead><tr><th>控除</th><th></th></tr></thead><tbody>${ded.map(x => `<tr><td>${x[0]}${x[2] ? '<span class="tag warn no-print">修正済み</span>' : ''}</td><td>${yen(x[1])}</td></tr>`).join('')}<tr class="total"><td>控除合計</td><td>${yen(r.dedTotal)}</td></tr></tbody></table>
      ${att}
    </div>
    <div class="slip-net"><span>差引支給額</span><b>${yen(r.net)}</b></div>
    ${bankHtml(r, 'nt-bank slip-bank')}
    <footer class="muted small">${esc(r.company || '')}${isFee ? '' : '　課税対象額 ' + yen(r.taxable)}</footer>
  </article>`;
}

// ===== 勤怠 =====
const ATT_COLS = [['出勤日数', '日数'], ['勤務時間', '勤務h'], ['残業時間', '残業h'], ['深夜時間', '深夜h'], ['休日時間', '休日h'], ['臨時手当', '臨時手当'], ['インセンティブ', 'インセンティブ'], ['その他控除', 'その他控除'], ['交通費', '交通費'], ['所得税（手入力）', '所得税'], ['住民税（手入力）', '住民税']];
// 事業部で絞って人を選び、1人ずつ入れる。業務委託（時給制）は使う欄だけ出す
const ATT_FEE_COLS = ['時給', '出勤日数', '勤務時間', 'インセンティブ', '臨時手当', 'その他控除', '交通費'];
const ATT_LABEL = { 時給: 'この月の時給（空＝人員の時給）', 出勤日数: '出勤日数', 勤務時間: '勤務時間（h）', 残業時間: '残業（h）', 深夜時間: '深夜（h）', 休日時間: '休日（h）', 臨時手当: '臨時手当（業務委託は調整額）', インセンティブ: 'インセンティブ', その他控除: 'その他控除', 交通費: '交通費（実費）', '所得税（手入力）': '所得税（空＝自動）', '住民税（手入力）': '住民税（空＝自動）' };
$('aBiz').onchange = () => { state.attPerson = null; renderAtt(); };
// 1人ずつ／一覧（時給の人）の切り替え。選んだ方を覚えておく
state.attMode = store.get('kyAttMode', 'one');
document.querySelectorAll('#aMode button').forEach(b => b.onclick = () => {
  if (state.attMode === 'list' && gridDirty() && !confirm('保存していない入力があります。切り替えますか？')) return;
  state.attMode = b.dataset.m; store.set('kyAttMode', state.attMode); renderAtt();
});
const GRID_COLS = [['出勤日数', '日数'], ['勤務時間', '勤務h'], ['残業時間', '残業h'], ['深夜時間', '深夜h'], ['休日時間', '休日h'], ['交通費', '交通費'], ['インセンティブ', 'インセンティブ'], ['臨時手当', '臨時手当'], ['その他控除', 'その他控除']];
const FEE_OFF = ['残業時間', '深夜時間', '休日時間']; // 時給制の業務委託は使わない
const gridDirty = () => [...$('attGrid').querySelectorAll('input')].some(i => i.value !== i.defaultValue);
function renderGrid(list, att, d) {
  const hourly = list.filter(p => Number(p.時給) > 0);
  $('attGrid').innerHTML = `<thead><tr><th>氏名</th><th>時給</th>${GRID_COLS.map(c => `<th>${c[1]}</th>`).join('')}</tr></thead><tbody>`
    + hourly.map(p => { const a = att[p.ID] || {}, fee = p.区分 === '業務委託', fixed = bizFixed(p.所属事業, d);
      return `<tr data-id="${esc(p.ID)}"><td>${a.人ID ? '✓ ' : ''}${esc(p.氏名)}<div class="muted small">${fee ? '委託（時給）' : p.区分}・${esc(p.所属事業)}</div></td><td><input type="number" step="any" inputmode="decimal" data-k="時給" value="${esc(a.時給 == null ? '' : a.時給)}" placeholder="${esc(p.時給)}" ${fixed ? 'disabled' : ''}></td>`
        + GRID_COLS.map(c => { const off = fee && FEE_OFF.includes(c[0]); return `<td><input type="number" step="any" inputmode="decimal" data-k="${c[0]}" value="${off ? '' : esc(a[c[0]] == null ? '' : a[c[0]])}" ${fixed || off ? 'disabled' : ''}></td>`; }).join('') + '</tr>'; }).join('')
    + (hourly.length ? '' : `<tr><td colspan="${GRID_COLS.length + 2}" class="empty">時給のある人がいません（人員で時給を入れてください）</td></tr>`) + '</tbody>';
  $('saveGrid').disabled = !hourly.some(p => !bizFixed(p.所属事業, d));
  $('gridMsg').textContent = d.fixed ? 'この月は確定済みです' : `${hourly.filter(p => att[p.ID]).length} / ${hourly.length} 人 入力済み`;
  // Enter で同じ列の下の人へ
  $('attGrid').querySelectorAll('input').forEach(i => i.onkeydown = e => {
    if (e.key !== 'Enter') return; e.preventDefault();
    const tr = i.closest('tr').nextElementSibling, nx = tr && tr.querySelector(`[data-k="${i.dataset.k}"]:not([disabled])`);
    if (nx) { nx.focus(); nx.select(); }
  });
}
$('saveGrid').onclick = () => {
  const rows = [...$('attGrid').querySelectorAll('tbody tr[data-id]')].filter(tr => [...tr.querySelectorAll('input')].some(i => i.value !== i.defaultValue)).map(tr => {
    const o = { 人ID: tr.dataset.id };
    tr.querySelectorAll('input:not([disabled])').forEach(i => o[i.dataset.k] = numOrBlank(i.value));
    return o;
  });
  if (!rows.length) { $('gridMsg').textContent = '変えたところがありません'; return; }
  $('gridMsg').textContent = `${rows.length}人分を保存中…`;
  saveMonth('saveAttendance', state.ym, rows).then(() => { $('gridMsg').textContent = `${rows.length}人分を保存しました　` + $('gridMsg').textContent; })
    .catch(e => { if (e.message !== 'auth') $('gridMsg').textContent = e.message; });
};
$('aPerson').onchange = () => { state.attPerson = $('aPerson').value; renderAtt(); };
const attList = () => {
  const d = state.month, biz = $('aBiz').value, att = {};
  (d ? d.att : []).forEach(a => att[a.人ID] = a);
  return state.people.filter(p => (p.区分 !== '業務委託' || Number(p.時給) > 0) && (p.状態 === '在籍' || att[p.ID]) && (!biz || inBiz(p, biz)))
    .sort((a, b) => a.区分.localeCompare(b.区分) || a.氏名.localeCompare(b.氏名, 'ja'));
};
function moveAtt(k) {
  const list = attList(), i = list.findIndex(p => p.ID === state.attPerson);
  if (!list.length) return;
  state.attPerson = list[Math.min(list.length - 1, Math.max(0, i + k))].ID; renderAtt();
}
$('aPrev').onclick = () => moveAtt(-1);
$('aNextBtn').onclick = () => moveAtt(1);
function renderAtt() {
  const d = state.month; if (!d) return;
  const att = {}; d.att.forEach(a => att[a.人ID] = a);
  const list = attList();
  const isList = state.attMode === 'list';
  document.querySelectorAll('#aMode button').forEach(b => b.classList.toggle('on', b.dataset.m === state.attMode));
  document.querySelectorAll('#tab-att .one-only').forEach(e => e.hidden = isList);
  document.querySelectorAll('#tab-att .list-only').forEach(e => e.hidden = !isList);
  if (isList) renderGrid(list, att, d);
  if (!list.some(p => p.ID === state.attPerson)) state.attPerson = list[0] ? list[0].ID : null;
  $('aPerson').innerHTML = list.map(p => `<option value="${esc(p.ID)}">${att[p.ID] ? '✓ ' : '　'}${esc(p.氏名)}（${p.区分 === '業務委託' ? '委託・時給' : p.区分}）</option>`).join('') || '<option value="">対象の人がいません</option>';
  if (state.attPerson) $('aPerson').value = state.attPerson;
  const p = list.find(x => x.ID === state.attPerson), a = (p && att[p.ID]) || {};
  $('attWho').innerHTML = p ? `<b>${esc(p.氏名)}</b> <span class="muted small">${esc(p.受託者ID || p.ID)}・${p.区分}・${esc(p.所属事業)}${p.時給 ? '・時給 ' + yen(p.時給) : ''}${p.基本給 ? '・基本給 ' + yen(p.基本給) : ''}${p.通勤手当 ? '・交通費の定額 ' + yen(p.通勤手当) : ''}</span>` : '<span class="muted">社員・アルバイト・時給制の業務委託を「人員」で追加してください</span>';
  const fx = !!p && !!bizFixed(p.所属事業, d);
  const cols = !p ? [] : p.区分 === '業務委託' ? ATT_FEE_COLS : (p.区分 === 'アルバイト' ? ['時給'] : []).concat(ATT_COLS.map(c => c[0]));
  $('attForm').innerHTML = cols.map(k => `<label>${ATT_LABEL[k]}<input type="number" step="any" inputmode="decimal" data-k="${k}" value="${esc(a[k] == null ? '' : a[k])}"${k === '時給' && p.時給 ? ` placeholder="${esc(p.時給)}"` : ''} ${fx ? 'disabled' : ''}></label>`).join('');
  $('saveAtt').disabled = fx || !p;
  $('attMsg').textContent = d.fixed ? 'この月は確定済みです' : fx ? `${p.所属事業 || '共通'}は確定済みです` : '';
  // 入力状況
  const done = list.filter(x => att[x.ID]);
  $('attCount').textContent = `${done.length} / ${list.length} 人`;
  $('attTbl').innerHTML = '<thead><tr><th>氏名</th><th class="l">区分</th><th>日数</th><th>勤務h</th><th>残業h</th><th>交通費</th><th>インセンティブ</th><th>臨時手当</th></tr></thead><tbody>'
    + list.map(x => { const v = att[x.ID]; return `<tr data-id="${esc(x.ID)}" class="${x.ID === state.attPerson ? 'sel' : ''}"><td>${v ? '✓ ' : '<span class="muted">未 </span>'}${esc(x.氏名)}</td><td class="l">${x.区分 === '業務委託' ? '委託（時給）' : x.区分}</td>`
      + (v ? `<td>${v.出勤日数 || ''}</td><td>${v.勤務時間 || ''}</td><td>${v.残業時間 || ''}</td><td>${v.交通費 !== '' && v.交通費 != null ? yen(v.交通費) : ''}</td><td>${v.インセンティブ ? yen(v.インセンティブ) : ''}</td><td>${v.臨時手当 ? yen(v.臨時手当) : ''}</td>` : '<td>—</td><td>—</td><td>—</td><td>—</td><td>—</td><td>—</td>'.replace(/<td>/g, '<td class="na">')) + '</tr>'; }).join('')
    + (list.length ? '' : '<tr><td colspan="8" class="empty">対象の人がいません</td></tr>') + '</tbody>';
  $('attTbl').querySelectorAll('tr[data-id]').forEach(tr => tr.onclick = () => { state.attPerson = tr.dataset.id; renderAtt(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
}
$('saveAtt').onclick = () => {
  const id = state.attPerson; if (!id) return;
  const o = { 人ID: id };
  $('attForm').querySelectorAll('input').forEach(i => o[i.dataset.k] = numOrBlank(i.value));
  $('attMsg').textContent = '保存中…';
  saveMonth('saveAttendance', state.ym, [o]).then(() => {
    const name = (state.people.find(p => p.ID === id) || {}).氏名 || '';
    if ($('aAuto').checked) moveAtt(1);
    $('attMsg').textContent = `${name} を保存しました`;
  }).catch(e => { if (e.message !== 'auth') $('attMsg').textContent = e.message; });
};

// ===== 業務委託 =====
// 1人分の手入力の報酬を表で（何行でも）
const feeList = () => { const b = $('fBiz').value; return state.people.filter(p => p.区分 === '業務委託' && p.状態 === '在籍' && (!b || inBiz(p, b))).sort((x, y) => String(x.受託者ID).localeCompare(String(y.受託者ID))); };
$('fBiz').onchange = () => { state.feePerson = null; renderFee(); };
$('fPerson').onchange = () => { state.feePerson = $('fPerson').value; renderFee(); };
const moveFee = k => { const l = feeList(), i = l.findIndex(p => p.ID === state.feePerson); if (l.length) { state.feePerson = l[Math.min(l.length - 1, Math.max(0, i + k))].ID; renderFee(); } };
$('fPrev').onclick = () => moveFee(-1);
$('fNext').onclick = () => moveFee(1);
// 確定済みの事業は、新しく選べない（もうその事業の行には出す）
const feeOpen = p => [p.所属事業].concat(kenList(p)).filter(Boolean).filter(b => !bizFixed(b));
const feeBizOpts = (p, sel) => { const bs = feeOpen(p); if (sel && !bs.includes(sel)) bs.push(sel); return bs.map(b => `<option ${b === sel ? 'selected' : ''}>${esc(b)}</option>`).join(''); };
function feeRowHtml(p, f, fixed) {
  const dis = fixed ? 'disabled' : '';
  return `<tr data-id="${esc(f.ID || '')}"><td><select data-k="事業" ${dis}>${feeBizOpts(p, f.事業 || (f.ID ? p.所属事業 : feeOpen(p)[0]))}</select></td>
    <td><input data-k="項目" list="feeItems" value="${esc(f.項目 || '')}" placeholder="例：成約報酬" ${dis} style="width:160px"></td>
    <td><input data-k="件数" type="number" step="any" inputmode="decimal" value="${esc(f.件数 == null ? '' : f.件数)}" ${dis}></td>
    <td><input data-k="単価" type="number" inputmode="numeric" value="${esc(f.単価 == null ? '' : f.単価)}" ${dis}></td>
    <td><input data-k="金額" type="number" inputmode="numeric" value="${esc(f.金額 == null || f.金額 === 0 && !f.ID ? '' : f.金額)}" placeholder="件数×単価" ${dis} style="width:110px"></td>
    <td>${fixed ? '' : '<button class="del" data-rm>削除</button>'}</td></tr>`;
}
function feeTotal() {
  let t = 0;
  $('feeEdit').querySelectorAll('tbody tr[data-id]').forEach(tr => { const g = k => tr.querySelector(`[data-k="${k}"]`).value; t += g('金額') !== '' ? Number(g('金額')) : (Number(g('件数')) || 0) * (Number(g('単価')) || 0); });
  const f = $('feeEdit').querySelector('tfoot td.sum'); if (f) f.textContent = yen(t);
}
function renderFeeEditor(p, d) {
  const mine = d.fees.filter(f => f.人ID === p.ID), shut = d.fixed || (!feeOpen(p).length && !!bizFixed(p.所属事業, d)); // shut＝足せる事業がない
  $('feeEdit').innerHTML = '<thead><tr><th class="l">事業</th><th class="l">項目</th><th>件数</th><th>単価</th><th>金額</th><th></th></tr></thead><tbody>'
    + mine.map(f => feeRowHtml(p, f, !!bizFixed(f.事業 || p.所属事業, d))).join('') + (shut || mine.length ? '' : feeRowHtml(p, {}, false))
    + `</tbody><tfoot><tr class="total"><td colspan="4">手入力の合計</td><td class="sum"></td><td></td></tr></tfoot>`;
  $('feeEdit').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { b.closest('tr').remove(); feeTotal(); });
  $('feeEdit').querySelectorAll('input').forEach(i => i.oninput = feeTotal);
  feeTotal();
  // 自動で入っている分（Webマの明細・時給・勤怠）
  const auto = d.rows.filter(x => x.id === p.ID).flatMap(x => x.lines || []).filter(l => l.src !== '手入力');
  $('feeAuto').innerHTML = auto.length ? `<p class="small muted">自動で入っている分（ここでは直せません。明細の「編集」で直せます）：${auto.map(l => `${esc(l.item)} ${yen(l.amount)}`).join('・')}</p>` : '';
  $('feeAddRow').disabled = $('saveFees').disabled = shut;
  document.querySelectorAll('[data-add-item]').forEach(b => b.disabled = shut);
}
function addFeeRow(item) {
  const p = byId(state.feePerson); if (!p.ID || (state.month && state.month.fixed)) return;
  // 空の行が1つだけあればそこに入れる
  const rows = [...$('feeEdit').querySelectorAll('tbody tr[data-id]')];
  let tr = rows.length === 1 && !rows[0].dataset.id && ![...rows[0].querySelectorAll('input')].some(i => i.value) ? rows[0] : null;
  if (!tr) { $('feeEdit').querySelector('tbody').insertAdjacentHTML('beforeend', feeRowHtml(p, {}, false)); tr = $('feeEdit').querySelector('tbody tr:last-child'); }
  tr.querySelector('[data-rm]').onclick = () => { tr.remove(); feeTotal(); };
  tr.querySelectorAll('input').forEach(i => i.oninput = feeTotal);
  if (item) { tr.querySelector('[data-k=項目]').value = item; tr.querySelector('[data-k=金額]').focus(); } else tr.querySelector('[data-k=項目]').focus();
}
$('feeAddRow').onclick = () => addFeeRow('');
document.querySelectorAll('[data-add-item]').forEach(b => b.onclick = () => addFeeRow(b.dataset.addItem));
$('saveFees').onclick = () => {
  const pid = state.feePerson; if (!pid) return;
  const rows = [...$('feeEdit').querySelectorAll('tbody tr[data-id]')].map(tr => { const o = { ID: tr.dataset.id }; tr.querySelectorAll('[data-k]').forEach(el => o[el.dataset.k] = el.tagName === 'SELECT' || el.dataset.k === '項目' ? el.value.trim() : numOrBlank(el.value)); return o; });
  $('feeErr').textContent = '保存中…';
  saveMonth('saveFees', state.ym, pid, rows).then(() => { $('feeErr').textContent = `${byId(pid).氏名} の報酬を保存しました`; })
    .catch(e => { if (e.message !== 'auth') $('feeErr').textContent = e.message; });
};
function renderFee() {
  const d = state.month; if (!d) return;
  const fp = feeList();
  if (!fp.some(p => p.ID === state.feePerson)) state.feePerson = fp[0] ? fp[0].ID : null;
  const has = {}; d.fees.forEach(f => has[f.人ID] = 1);
  $('fPerson').innerHTML = fp.map(p => `<option value="${esc(p.ID)}">${has[p.ID] ? '✓ ' : '　'}${esc(p.氏名)}（${esc(p.受託者ID)}）</option>`).join('') || '<option value="">業務委託の人がいません</option>';
  if (state.feePerson) { $('fPerson').value = state.feePerson; renderFeeEditor(byId(state.feePerson), d); } else { $('feeEdit').innerHTML = ''; $('feeAuto').innerHTML = ''; }
  $('stNote').innerHTML = d.stNote ? `<div class="notice">${esc(d.stNote)}</div>` : '';
  const rows = d.rows.filter(r => r.kind === '業務委託');
  const lines = [];
  rows.forEach(r => (r.lines || []).forEach(l => lines.push(Object.assign({ name: r.name }, l))));
  const unknown = d.statements.filter(s => !state.people.some(p => (p.シートID || p.受託者ID) === s.受託者ID));
  // 事業ごとに分けて出す（上の「事業部」で選んだ事業だけにも絞る）
  const fb = $('fBiz').value, bizOrd = k => { const i = state.biz.indexOf(k); return i < 0 ? 999 : i; };
  const all = lines.map(l => ({ biz: l.biz || '', amt: Number(l.amount) || 0, name: l.name, html: `<tr><td>${esc(l.name)}</td><td class="l">${l.src}</td><td class="l">${esc(l.biz)}</td><td class="l">${esc(l.item)}</td><td>${l.qty || ''}</td><td>${l.price ? yen(l.price) : ''}</td><td>${yen(l.amount)}</td><td>${l.id && !bizFixed(l.biz, d) ? `<button class="del" data-del="${esc(l.id)}">削除</button>` : ''}</td></tr>` }))
    .concat(unknown.map(s => ({ biz: s.事業 || '', amt: Number(s.金額) || 0, name: s.受託者ID || s.名前 || '', html: `<tr class="na"><td>${s.受託者ID ? 'ID ' + esc(s.受託者ID) : esc(s.名前 || '')}（人員に見つからない）</td><td class="l">明細</td><td class="l">${esc(s.事業)}</td><td class="l">${esc(s.項目)}</td><td>${s.件数 || ''}</td><td>${s.単価 ? yen(s.単価) : ''}</td><td>${yen(s.金額)}</td><td></td></tr>` })))
    .filter(x => !fb || x.biz === fb);
  const groups = {}; all.forEach(x => (groups[x.biz] = groups[x.biz] || []).push(x));
  const feeBody = Object.keys(groups).sort((a, b) => bizOrd(a) - bizOrd(b) || a.localeCompare(b)).map(k => {
    const g = groups[k], n = new Set(g.map(x => x.name)).size, tot = g.reduce((t, x) => t + x.amt, 0);
    return `<tr class="grp"><td colspan="8">${esc(k || '（事業なし）')}<span class="muted small">　${n}人・${yen(tot)}</span></td></tr>` + g.map(x => x.html).join('');
  }).join('');
  $('feeTbl').innerHTML = '<thead><tr><th>氏名</th><th class="l">元</th><th class="l">事業</th><th class="l">項目</th><th>件数</th><th>単価</th><th>金額</th><th></th></tr></thead><tbody>'
    + feeBody
    + (all.length ? '' : `<tr><td colspan="8" class="empty">${fb ? 'この事業の報酬はまだありません' : 'この月の報酬はまだありません'}</td></tr>`) + '</tbody>';
  $('feeTbl').querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
    if (!b.classList.contains('arm')) { b.classList.add('arm'); b.textContent = '本当に削除'; return; }
    saveMonth('deleteFee', b.dataset.del).catch(fail);
  });
}

// ===== 人員 =====
['pSearch', 'pKind', 'pBiz', 'pState'].forEach(id => $(id).oninput = renderPeople);
function renderPeople() {
  const q = $('pSearch').value.trim(), k = $('pKind').value, b = $('pBiz').value, s = $('pState').value;
  const hay = p => [p.氏名, p.フリガナ, p.ID, p.受託者ID, p.事業部ID, p.電話].join(' ');
  const list = state.people.filter(p => (!q || hay(p).includes(q)) && (!k || p.区分 === k) && (!b || inBiz(p, b)) && (!s || p.状態 === s))
    .sort((x, y) => String(x.受託者ID).localeCompare(String(y.受託者ID)));
  $('pCount').textContent = `${list.length} / ${state.people.length} 人`;
  // 名簿登録フォームから来た承認待ちの人
  const pend = state.people.filter(p => p.状態 === '承認待ち');
  $('pendNote').innerHTML = pend.length && s !== '承認待ち' ? `<div class="notice">名簿登録フォームから <b>${pend.length}人</b> が承認待ちです（${pend.map(p => esc(p.氏名)).join('・')}）。<button class="ghost sm" id="showPend">承認待ちを見る</button></div>` : '';
  if ($('showPend')) $('showPend').onclick = () => { $('pState').value = '承認待ち'; renderPeople(); };
  $('peopleTbl').innerHTML = '<thead><tr><th>氏名</th><th>全社ID</th><th>事業部ID</th><th>区分</th><th>所属・兼務</th><th>入社日</th><th>基本給・時給</th><th>電話</th><th>状態</th></tr></thead><tbody>'
    + list.map(p => { const ids = bizIds(p); return `<tr data-id="${esc(p.ID)}"><td>${esc(p.氏名)}${p.フリガナ ? `<div class="muted small">${esc(p.フリガナ)}</div>` : ''}</td><td class="l">${esc(p.受託者ID)}</td>
      <td class="l">${Object.keys(ids).map(x => `<span class="tag" title="${esc(x)}">${esc(ids[x])}</span>`).join(' ')}</td><td class="l">${p.区分}</td>
      <td class="l">${esc(p.所属事業)}${kenList(p).length ? `<div class="muted small">兼務：${kenList(p).map(esc).join('・')}</div>` : ''}</td><td class="l">${esc(p.入社日 || '')}</td>
      <td>${p.区分 === '社員' ? yen(p.基本給) : Number(p.時給) ? yen(p.時給) + '/時' : '—'}</td><td class="l">${esc(p.電話 || '')}</td><td class="l">${p.状態}</td></tr>`; }).join('')
    + (list.length ? '' : '<tr><td colspan="9" class="empty">該当する人がいません</td></tr>') + '</tbody>';
  $('peopleTbl').querySelectorAll('tr[data-id]').forEach(tr => tr.onclick = () => editPerson(byId(tr.dataset.id)));
}
$('newPerson').onclick = () => editPerson({ 区分: '社員', 状態: '在籍', 税区分: '甲', 源泉: 'なし', 所属事業: state.biz[0] });
let editing = null, delArm = 0;
const kenList = p => String(p.兼務事業 || '').split(/[,、]/).map(x => x.trim()).filter(Boolean);
const inBiz = (p, b) => p.所属事業 === b || kenList(p).includes(b);
const bizIds = p => { const o = {}; String(p.事業部ID || '').split(',').forEach(x => { const i = x.lastIndexOf(':'); if (i > 0) o[x.slice(0, i).trim()] = x.slice(i + 1).trim(); }); return o; };
function editPerson(p) {
  editing = p;
  const f = document.querySelector('#pDlg form');
  // 紹介者の候補（自分以外。担当外で一覧にない人が選ばれていても消えないように残す）
  const refSel = f.querySelector('[name=紹介者]'), cand = state.people.filter(x => x.ID !== p.ID).sort((a, b) => String(a.受託者ID).localeCompare(String(b.受託者ID)));
  refSel.innerHTML = '<option value="">（なし）</option>' + cand.map(x => `<option value="${esc(x.ID)}">${esc(x.氏名)}（${esc(x.受託者ID || x.ID)}）</option>`).join('')
    + (p.紹介者 && !cand.some(x => x.ID === String(p.紹介者)) ? `<option value="${esc(p.紹介者)}">${esc(p.紹介者)}</option>` : '');
  f.querySelectorAll('[name]').forEach(el => el.value = p[el.name] == null ? '' : p[el.name]);
  const ids = bizIds(p), ken = kenList(p);
  $('pIds').innerHTML = p.ID ? `<span>全社ID <b>${esc(p.受託者ID || '—')}</b></span>` + (p.シートID && p.シートID !== p.受託者ID ? `<span class="muted">給与管理シートの番号 ${esc(p.シートID)}</span>` : '') + Object.keys(ids).map(b => `<span>${esc(b)} <b>${esc(ids[b])}</b></span>`).join('') : '<span class="muted">全社ID・事業部IDは保存すると自動で振られます</span>';
  $('pKen').innerHTML = state.biz.map(b => `<label class="chk"><input type="checkbox" data-ken="${esc(b)}" ${ken.includes(b) ? 'checked' : ''}> ${esc(b)}</label>`).join('');
  document.querySelector('#pDlg .admin-only').hidden = state.me.role !== 'admin';
  $('pDlgTitle').textContent = p.ID ? `${p.氏名}（${p.ID}）` : '人員を追加';
  $('pDel').hidden = !p.ID || state.me.role !== 'admin'; $('pDel').textContent = '削除'; $('pErr').textContent = '';
  $('pRetire').hidden = !p.ID || p.状態 !== '在籍'; $('pRetire').textContent = '退職にする';
  $('pApprove').hidden = !p.ID || p.状態 !== '承認待ち';
  kindFields(); $('pDlg').showModal();
}
function kindFields() {
  const k = document.querySelector('#pDlg [name=区分]').value;
  document.querySelectorAll('#pDlg [data-k]').forEach(l => l.hidden = !l.dataset.k.split(' ').includes(k));
}
document.querySelector('#pDlg [name=区分]').onchange = kindFields;
$('pCancel').onclick = () => $('pDlg').close();
$('pSave').onclick = () => {
  const p = Object.assign({}, editing);
  document.querySelectorAll('#pDlg [name]').forEach(el => { if (!el.closest('[hidden]')) p[el.name] = el.type === 'number' ? numOrBlank(el.value) : el.value.trim(); });
  p.兼務事業 = [...$('pKen').querySelectorAll('[data-ken]:checked')].map(c => c.dataset.ken).filter(b => b !== p.所属事業).join(',');
  $('pErr').textContent = '保存中…';
  if (p.ID) p._orig = Object.assign({}, editing);
  api('savePerson', p).then(saved => {
    invalidate();
    const i = state.people.findIndex(x => x.ID === saved.ID);
    if (i >= 0) state.people[i] = saved; else state.people.push(saved);
    $('pDlg').close(); renderPeople();
    $('pCount').textContent += saved.warn ? `　⚠ ${saved.warn}` : `　${saved.氏名}（${saved.受託者ID}）を保存しました`;
  }).catch(e => { if (e.message !== 'auth') $('pErr').textContent = e.message; });
};
// 承認：名簿登録フォームから来た人を在籍にする（受託者ID・事業部IDを振り、従業員マスタに書く）
$('pApprove').onclick = () => {
  $('pErr').textContent = '承認中…';
  api('approvePerson', editing.ID).then(saved => {
    invalidate();
    const i = state.people.findIndex(x => x.ID === saved.ID);
    if (i >= 0) state.people[i] = saved; else state.people.push(saved);
    $('pDlg').close(); renderPeople();
    $('pCount').textContent += saved.warn ? `　⚠ ${saved.warn}` : `　${saved.氏名} を在籍にしました（${saved.受託者ID}）`;
  }).catch(e => { if (e.message !== 'auth') $('pErr').textContent = e.message; });
};
// 退職：退職日の欄が空なら今日。その日より後の月は計算しない
let retireArm = 0;
$('pRetire').onclick = () => {
  const d = document.querySelector('#pDlg [name=退職日]').value || new Date().toISOString().slice(0, 10);
  if (Date.now() - retireArm > 4000) { retireArm = Date.now(); $('pRetire').textContent = `${d} で退職にする（もう一度押す）`; return; }
  $('pErr').textContent = '保存中…';
  api('retirePerson', editing.ID, d).then(saved => {
    invalidate();
    const i = state.people.findIndex(x => x.ID === saved.ID);
    if (i >= 0) state.people[i] = saved;
    $('pDlg').close(); renderPeople();
  }).catch(e => { if (e.message !== 'auth') $('pErr').textContent = e.message; });
};
$('pDel').onclick = () => {
  if (Date.now() - delArm > 4000) { delArm = Date.now(); $('pDel').textContent = 'もう一度押すと削除'; return; }
  api('deletePerson', editing.ID).then(() => { invalidate(); state.people = state.people.filter(x => x.ID !== editing.ID); $('pDlg').close(); renderPeople(); })
    .catch(e => { if (e.message !== 'auth') $('pErr').textContent = e.message; });
};

// ===== 年間 =====
$('yYear').onchange = () => { state.year = Number($('yYear').value); loadYear(); };
document.querySelectorAll('#yMetric button').forEach(b => b.onclick = () => {
  state.metric = b.dataset.m;
  document.querySelectorAll('#yMetric button').forEach(x => x.classList.toggle('on', x === b));
  renderYear();
});
function loadYear(fresh) {
  const y = state.year, a = state.annual;
  if (a && a.year === y && !fresh && Date.now() - state.annualAt < STALE) { renderYear(); return Promise.resolve(); }
  const gen = state.gen;
  if (!(a && a.year === y)) $('yNote').textContent = '読み込み中…';
  return api('annual', y, !!fresh).then(d => { if (y !== state.year || gen !== state.gen) return; state.annual = d; state.annualAt = Date.now() - (d.age || 0); renderYear(); if (!fresh && d.age > STALE && state.tab === 'year') { $('yNote').textContent += '　最新を確認中…'; return loadYear(true); } }).catch(e => { if (e.message !== 'auth') $('yNote').textContent = e.message; });
}
function renderYear() {
  const d = state.annual; if (!d) return;
  $('yNote').textContent = (d.lag ? '翌月払い：支払月の前の月の給与で数えています。' : '') + (d.unfixed.length ? `未確定の分がある月（その場で計算）：${d.unfixed.map(ymJa).join('、')}` : '');
  const m = state.metric, mons = d.months;
  const people = d.people.slice().sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name, 'ja'));
  const colSum = pay => people.reduce((s, p) => s + ((p.m[pay] || {})[m] || 0), 0);
  $('yearTbl').innerHTML = `<thead><tr><th>氏名</th><th>区分</th>${mons.map(x => `<th>${Number(x.pay.slice(5))}月</th>`).join('')}<th>合計</th></tr></thead><tbody>`
    + people.map(p => `<tr><td>${esc(p.name)}</td><td class="l">${p.kind}</td>${mons.map(x => `<td>${p.m[x.pay] ? yen(p.m[x.pay][m]) : '<span class="muted">—</span>'}</td>`).join('')}<td><b>${yen(p.total[m])}</b></td></tr>`).join('')
    + (people.length ? `<tr class="total"><td>合計</td><td></td>${mons.map(x => `<td>${yen(colSum(x.pay))}</td>`).join('')}<td>${yen(people.reduce((s, p) => s + p.total[m], 0))}</td></tr>` : `<tr><td colspan="15" class="empty">この年のデータはまだありません</td></tr>`) + '</tbody>';
  const bk = Object.keys(d.biz).sort((a, b) => state.biz.indexOf(a) - state.biz.indexOf(b));
  $('yBizTbl').innerHTML = `<thead><tr><th>事業</th>${mons.map(x => `<th>${Number(x.ym.slice(5))}月</th>`).join('')}<th>合計</th></tr></thead><tbody>`
    + bk.map(k => `<tr><td>${esc(k)}</td>${mons.map(x => `<td>${d.biz[k][x.ym] ? yen(d.biz[k][x.ym]) : '<span class="muted">—</span>'}</td>`).join('')}<td><b>${yen(mons.reduce((s, x) => s + (d.biz[k][x.ym] || 0), 0))}</b></td></tr>`).join('')
    + (bk.length ? '' : '<tr><td colspan="14" class="empty">—</td></tr>') + '</tbody>';
}

// ===== 設定 =====
const SET_KEYS = [['所定労働時間', 'number'], ['残業割増', 'number'], ['深夜割増', 'number'], ['休日割増', 'number'], ['支払月ずれ', 'number'], ['支給日', 'number'], ['委託支払日', 'number'], ['時給の委託支払日', 'text'], ['明細ブックID', 'text'], ['明細タブ', 'text'], ['住宅売上ブックID', 'text'], ['住宅売上の事業', 'text'], ['WebマブックID', 'text'], ['Webマの事業', 'text'], ['紹介料の率', 'number']];
const SET_HELP = { 支払月ずれ: '0＝当月払い／1＝翌月払い', 委託支払日: '業務委託（フルコミ）の支払日', 時給の委託支払日: '業務委託（時給制）。「末」＝末日、数字＝その日', 支給日: '社員・アルバイトの支給日', 明細ブックID: '既存の「給与管理」の URL の /d/ と /edit の間', 明細タブ: '「タブ名:事業」をカンマ区切り（例：給料計算（Webマ）:Webマーケティング）', 住宅売上ブックID: '住宅設備事売上管理の URL の /d/ と /edit の間。各月タブの右の CL・AP の表から報酬を読む（空なら読まない）', 住宅売上の事業: 'その報酬を載せる事業', WebマブックID: 'WEBマーケの URL の /d/ と /edit の間。口コミっと君・月Pay・chat boost mini・MNP の件数を読み、単価表（Webマ）で計算する（空なら明細タブから読む）', Webマの事業: 'その報酬を載せる事業', 紹介料の率: '%。紹介した人の住宅設備の売上 × この率が紹介者に付く' };
// ===== 事業責任者（管理者だけ） =====
let mgrs = [];
function loadManagers() {
  $('mgrMsg').textContent = '読み込み中…';
  api('managers').then(l => { mgrs = l; renderManagers(); $('mgrMsg').textContent = ''; }).catch(e => { if (e.message !== 'auth') $('mgrMsg').textContent = e.message; });
}
function readManagers() {
  return [...$('mgrRows').querySelectorAll('.mgr-row')].map(r => ({
    名前: r.querySelector('[data-k=名前]').value, 合言葉: r.querySelector('[data-k=合言葉]').value,
    担当事業: [...r.querySelectorAll('[data-biz]:checked')].map(c => c.dataset.biz).join(','),
  }));
}
function renderManagers() {
  $('mgrRows').innerHTML = mgrs.map((m, i) => { const mine = String(m.担当事業).split(/[,、]/).map(s => s.trim());
    return `<div class="mgr-row" data-i="${i}"><div class="mgr-top"><input data-k="名前" placeholder="名前" value="${esc(m.名前)}">
      <input data-k="合言葉" placeholder="合言葉（6文字以上）" value="${esc(m.合言葉)}" autocomplete="off"><button class="ghost sm" data-gen>自動</button><button class="del" data-rm>削除</button></div>
      <div class="mgr-biz">${state.biz.map(b => `<label class="chk"><input type="checkbox" data-biz="${esc(b)}" ${mine.includes(b) ? 'checked' : ''}> ${esc(b)}</label>`).join('')}</div></div>`; }).join('')
    || '<p class="muted small">まだいません</p>';
  $('mgrRows').querySelectorAll('[data-gen]').forEach(b => b.onclick = () => { const a = 'abcdefghjkmnpqrstuvwxyz23456789'; let s = ''; for (let i = 0; i < 8; i++) s += a[Math.floor(Math.random() * a.length)]; b.parentNode.querySelector('[data-k=合言葉]').value = s; });
  $('mgrRows').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { mgrs = readManagers(); mgrs.splice(Number(b.closest('.mgr-row').dataset.i), 1); renderManagers(); });
}
$('addMgr').onclick = () => { mgrs = readManagers(); mgrs.push({ 名前: '', 担当事業: '', 合言葉: '' }); renderManagers(); };
$('saveMgr').onclick = () => {
  $('mgrMsg').textContent = '保存中…';
  api('saveManagers', readManagers()).then(l => { mgrs = l; renderManagers(); $('mgrMsg').textContent = `保存しました（${l.length}人）`; }).catch(e => { if (e.message !== 'auth') $('mgrMsg').textContent = e.message; });
};

function renderSettings() {
  $('setList').innerHTML = SET_KEYS.map(([k, t]) => `<label><span>${k}${SET_HELP[k] ? `<br><span class="muted small">${SET_HELP[k]}</span>` : ''}</span><input data-k="${k}" type="${t}" step="any" value="${esc(state.settings[k])}"></label>`).join('');
  bizRows = (state.bizInfo || state.biz.map(b => ({ 事業: b, 頭文字: '', 発行元: '' }))).map(x => Object.assign({}, x));
  renderBizRows();
  issRows = (state.issuers || []).map(x => Object.assign({}, x));
  renderIssRows();
}
$('saveSet').onclick = () => {
  const o = {}; $('setList').querySelectorAll('input').forEach(i => o[i.dataset.k] = i.type === 'number' ? Number(i.value) : i.value.trim());
  $('setMsg').textContent = '保存中…';
  api('saveSettings', o).then(s => { invalidate(); state.settings = s; markClean('setList'); $('setMsg').textContent = '保存しました'; }).catch(e => { if (e.message !== 'auth') $('setMsg').textContent = e.message; });
};
// 事業（名前・頭文字・発行元）
let bizRows = [], issRows = [];
const issOpts = sel => '<option value="">（既定の会社）</option>' + (state.issuers || []).map(x => `<option ${x.name === sel ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
function readBizRows() { return [...$('bizRows').querySelectorAll('.biz-row')].map(r => ({ 事業: r.querySelector('[data-k=事業]').value.trim(), 頭文字: r.querySelector('[data-k=頭文字]').value.trim(), 発行元: r.querySelector('[data-k=発行元]').value })); }
function renderBizRows() {
  $('bizRows').innerHTML = bizRows.map((x, i) => `<div class="biz-row" data-i="${i}"><input data-k="事業" value="${esc(x.事業)}" placeholder="事業名"><input data-k="頭文字" value="${esc(x.頭文字)}" placeholder="JO"><select data-k="発行元">${issOpts(x.発行元)}</select><button class="del" data-rm>削除</button></div>`).join('');
  $('bizRows').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { bizRows = readBizRows(); bizRows.splice(Number(b.parentNode.dataset.i), 1); renderBizRows(); });
}
$('addBiz').onclick = () => { bizRows = readBizRows(); bizRows.push({ 事業: '', 頭文字: '', 発行元: '' }); renderBizRows(); };
// 発行元の会社
function readIssRows() { return [...$('issRows').querySelectorAll('.mgr-row')].map(r => { const o = {}; r.querySelectorAll('[data-k]').forEach(el => o[el.dataset.k] = el.type === 'radio' ? el.checked : el.value.trim()); return o; }); }
function renderIssRows() {
  $('issRows').innerHTML = issRows.map((x, i) => `<div class="mgr-row" data-i="${i}"><div class="iss-grid">
    <label>会社名<input data-k="name" value="${esc(x.name)}"></label><label>登録番号<input data-k="reg" value="${esc(x.reg)}" placeholder="T＋13桁（なければ空）"></label>
    <label class="wide">本社所在地<input data-k="addr" value="${esc(x.addr)}"></label><label>代表者<input data-k="rep" value="${esc(x.rep)}"></label><label>連絡先<input data-k="tel" value="${esc(x.tel)}"></label>
    <label class="chk"><input type="radio" name="issDef" data-k="def" ${x.def ? 'checked' : ''}> 既定</label><button class="del" data-rm>削除</button></div></div>`).join('');
  $('issRows').querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { issRows = readIssRows(); issRows.splice(Number(b.closest('.mgr-row').dataset.i), 1); renderIssRows(); });
}
$('addIss').onclick = () => { issRows = readIssRows(); issRows.push({ name: '', reg: '', addr: '', rep: '', tel: '', def: false }); renderIssRows(); };
$('saveIss').onclick = () => {
  $('issMsg').textContent = '保存中…';
  api('saveIssuers', readIssRows()).then(l => { invalidate(); state.issuers = l; issRows = l.map(x => Object.assign({}, x)); renderIssRows(); bizRows = readBizRows(); renderBizRows(); setInit({ people: state.people, biz: state.biz, settings: state.settings }); $('issMsg').textContent = '保存しました'; })
    .catch(e => { if (e.message !== 'auth') $('issMsg').textContent = e.message; });
};
$('saveBiz').onclick = () => {
  $('bizMsg').textContent = '保存中…';
  api('saveBiz', readBizRows().filter(x => x.事業)).then(r => { invalidate(); state.bizInfo = r.bizInfo; markClean('bizRows'); setInit({ people: state.people, biz: r.biz, settings: state.settings }); $('bizMsg').textContent = '保存しました'; })
    .catch(e => { if (e.message !== 'auth') $('bizMsg').textContent = e.message; });
};

// ===== 起動 =====
if (store.get(KEY.pass, '')) {
  const snap = startSnap();
  // 途中で「更新」を押して先に最新になっていたら、遅れて届いた分は使わない
  boot(snap).then(d => { if (snap && !state.snapInit) return; start(d); if (snap && monthReady()) showMonth(state.month); }).catch(e => { if (e.message === 'auth') return; if (!snap) showLogin(e.message); else if (state.snapInit) { state.snapErr = true; snapSay(); } });
}
else showLogin();
