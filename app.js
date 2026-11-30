'use strict';

const KEY = 'gomi-calendar-v1';
const WEEK_ORDER = [1,2,3,4,5,6,0];
const ICS_DAY = ['SU','MO','TU','WE','TH','FR','SA'];

let S = load();
migrate();
const ui = { view: S.profiles.length ? 'main' : 'address', month: null, selected: null, results: [], status: '', busy: false, draft: null, editIdx: null, updated: false };
const app = document.getElementById('app');

/* ---------- utils ---------- */
function load() { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } }
function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} }
const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
const clone = o => JSON.parse(JSON.stringify(o));
const today = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()); };
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const sameDay = (a, b) => a && b && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const pad = n => String(n).padStart(2, '0');
const isoD = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromIso = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const cur = () => S.profiles[S.active] || null;
const LG = () => (I[S.lang] ? S.lang : 'ru');
function t(key, vars) {
  let s = (I[LG()][key] ?? I.ru[key] ?? key);
  if (vars) for (const k in vars) s = s.split('{' + k + '}').join(vars[k]);
  return s;
}
const WDN = () => DATES[LG()].wd;
const fmtDate = d => {
  const D = DATES[LG()], l = LG();
  return l === 'ja' ? `${d.getMonth() + 1}月${d.getDate()}日(${D.wd[d.getDay()]})`
    : l === 'en' ? `${D.wd[d.getDay()]}, ${D.monthsG[d.getMonth()]} ${d.getDate()}`
    : `${d.getDate()} ${D.monthsG[d.getMonth()]}, ${D.wd[d.getDay()]}`;
};
const fmtMonth = d => {
  const D = DATES[LG()];
  return LG() === 'ja' ? `${d.getFullYear()}年${d.getMonth() + 1}月` : `${D.months[d.getMonth()]} ${d.getFullYear()}`;
};
const catShort = id => (LG() === 'ru' ? CATS[id].ru : (CAT_NAMES[LG()][id] || [CATS[id].ru])[0]);
const catFull = id => (LG() === 'ru' ? CATS[id].full : (CAT_NAMES[LG()][id] || [0, CATS[id].full])[1]);
const presetById = id => PRESETS.find(p => p.id === id) || PRESETS[PRESETS.length - 1];
const joinL = a => {
  if (LG() === 'ja') return a.join('・');
  const and = LG() === 'en' ? ' and ' : ' и ';
  return a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + and + a[a.length - 1];
};
const listDays = arr => joinL(WEEK_ORDER.filter(x => arr.includes(x)).map(x => WDN()[x]));
const ordinal = n => LG() === 'ja' ? '第' + n : LG() === 'en' ? n + (['st', 'nd', 'rd'][n - 1] || 'th') : n + '-й';

/* ---------- профили (несколько адресов) ---------- */
function migrate() {
  if (!S.lang) {
    const nl = (navigator.language || 'ru').slice(0, 2);
    S.lang = nl === 'ja' ? 'ja' : nl === 'ru' || nl === 'uk' || nl === 'be' ? 'ru' : 'en';
  }
  if (!Array.isArray(S.profiles)) {
    S.profiles = S.cats && S.place ? [{ name: (I[S.lang] || I.ru).home, place: S.place, presetId: S.presetId, cats: S.cats, skipNY: true }] : [];
    delete S.place; delete S.presetId; delete S.cats;
  }
  if (typeof S.active !== 'number' || S.active >= S.profiles.length) S.active = 0;
  save();
}
const defaultName = () => {
  const n = S.profiles.length;
  return n === 0 ? t('home') : n === 1 ? t('work') : t('addrN', { n: n + 1 });
};

function matches(rule, d) {
  if (!rule) return false;
  if (rule.t === 'w') return rule.d.includes(d.getDay());
  if (rule.t === 'm') return rule.d.includes(d.getDay()) && rule.n.includes(Math.ceil(d.getDate() / 7));
  return false;
}
const isNewYear = d => (d.getMonth() === 11 && d.getDate() >= 29) || (d.getMonth() === 0 && d.getDate() <= 3);
const nySkipped = d => isNewYear(d) && !!cur() && cur().skipNY !== false;
const catsOn = (d, cats = (cur() || {}).cats || []) => nySkipped(d) ? [] : cats.filter(x => CATS[x.c] && matches(x.rule, d));
const holiday = d => holidayName(d, LANG_IDX[LG()]);
function nextPickup(rule) {
  const t0 = today();
  for (let k = 0; k < 400; k++) { const d = addDays(t0, k); if (matches(rule, d) && !nySkipped(d)) return [d, k]; }
  return null;
}

function ruleText(r) {
  if (!r) return '';
  if (r.t === 'w') return r.d.length ? (r.d.length === 7 ? t('everyDay') : t('everyWeek', { d: listDays(r.d) })) : t('noDays');
  if (r.t === 'm') return (r.n.length && r.d.length) ? t('ofMonth', { n: joinL([...r.n].sort().map(ordinal)), d: listDays(r.d) }) : t('noDays');
  if (r.t === 'r') return t('req');
  return t('off');
}

/* ---------- геокодинг ---------- */
const hasCJK = s => /[\u3040-\u30ff\u3400-\u9fff]/.test(s);

async function fetchJSON(url, ms = 12000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal, headers: { 'Accept': 'application/json' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json();
  } finally { clearTimeout(t); }
}

function jsonp(url, ms = 10000) {
  return new Promise((resolve, reject) => {
    const cb = 'jp' + Date.now() + Math.floor(Math.random() * 1e4);
    const s = document.createElement('script');
    const done = () => { delete window[cb]; s.remove(); };
    const t = setTimeout(() => { done(); reject(new Error('timeout')); }, ms);
    window[cb] = data => { clearTimeout(t); done(); resolve(data); };
    s.onerror = () => { clearTimeout(t); done(); reject(new Error('jsonp')); };
    s.src = url + (url.includes('?') ? '&' : '?') + 'callback=' + cb;
    document.head.appendChild(s);
  });
}

function parseJa(addr) {
  let rest = (addr || '').replace(/\s/g, '').replace(/^日本(国)?/, '').replace(/^〒?\d{3}-?\d{4}/, '');
  const m = rest.match(/^(東京都|北海道|京都府|大阪府|.{2,3}県)?(.*)$/);
  const pref = m[1] || '';
  rest = m[2];
  let city = '', ward = '', mm;
  if ((mm = rest.match(/^(.+?郡.+?[町村])(.*)$/))) { city = mm[1]; rest = mm[2]; }
  else if ((mm = rest.match(/^(.+?市)(.+?区)?(.*)$/))) { city = mm[1]; ward = mm[2] || ''; rest = mm[3]; }
  else if ((mm = rest.match(/^(.+?区)(.*)$/))) { ward = mm[1]; rest = mm[2]; }
  else if ((mm = rest.match(/^(.+?[町村])(.*)$/))) { city = mm[1]; rest = mm[2]; }
  return { pref, city, ward, area: rest };
}

/* ---------- 丁目 / 番 / 号 ---------- */
const KNUM = { '〇': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 };
function kanjiNum(s) {
  if (/^\d+$/.test(s)) return +s;
  let n = 0, cur = 0;
  for (const ch of s) {
    if (ch === '十') { n += (cur || 1) * 10; cur = 0; }
    else if (ch in KNUM) cur = cur * 10 + KNUM[ch];
    else return NaN;
  }
  return n + cur;
}
function toKanji(n) {
  n = +n; const d = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
  if (!n || n > 99) return String(n || '');
  return (n >= 20 ? d[Math.floor(n / 10)] : '') + (n >= 10 ? '十' : '') + d[n % 10];
}
const toHalf = s => String(s || '')
  .replace(/[０-９Ａ-Ｚａ-ｚ]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
  .replace(/[－ー−‐―–—]/g, '-').replace(/　/g, ' ');

// Отделяет номер квартала (丁目), блока (番/番地) и дома (号) от остального адреса
function splitBlock(raw) {
  let s = toHalf(raw).replace(/〒?\s*\d{3}-\d{4}/, ' ');
  let chome = '', ban = '', go = '', m, start = -1, len = 0;
  const N = '[0-9〇一二三四五六七八九十]+';
  if ((m = s.match(new RegExp(`(${N})\\s*丁目\\s*(?:(\\d+)\\s*(?:番地?|-)?\\s*(?:(\\d+)\\s*号?)?)?`)))) {
    chome = kanjiNum(m[1]); ban = m[2] || ''; go = m[3] || '';
  } else if ((m = s.match(/(\d+)\s*-?\s*chome\b[\s,]*(?:(\d+)(?:\s*-\s*(\d+))?)?/i))) {
    chome = +m[1]; ban = m[2] || ''; go = m[3] || '';
  } else if ((m = s.match(/(\d+)\s*番地?\s*(?:(\d+)\s*号?)?/))) {
    ban = m[1]; go = m[2] || '';
  } else if ((m = s.match(/(^|[^\d-])(\d{1,2})\s*-\s*(\d{1,4})(?:\s*-\s*(\d{1,4}))?(?![\d-])/))) {
    chome = +m[2]; ban = m[3]; go = m[4] || '';
    start = m.index + m[1].length; len = m[0].length - m[1].length;
  }
  if (m) {
    if (start < 0) { start = m.index; len = m[0].length; }
    s = s.slice(0, start) + ' ' + s.slice(start + len);
  }
  if (Number.isNaN(chome)) chome = '';
  const base = s.replace(/\s+/g, ' ').replace(/ ,/g, ',').replace(/^[\s,、]+|[\s,、]+$/g, '').trim();
  return { base, chome: chome ? String(chome) : '', ban: String(ban), go: String(go) };
}

function relabel(p) {
  p.label = p.pref + p.city + p.ward + p.area +
    (p.chome ? p.chome + '丁目' : '') + (p.ban ? p.ban + '番' : '') + (p.go ? p.go + '号' : '');
  return p;
}

function mkPlace(p) {
  const sb = splitBlock(p.area || '');
  const place = { pref: p.pref || '', city: p.city || '', ward: p.ward || '', area: sb.base.replace(/\s/g, ''),
    chome: sb.chome, ban: sb.ban, go: sb.go, lat: p.lat, lon: p.lon };
  relabel(place);
  place.preset = PRESETS.find(x => x.match(place)).id;
  return place;
}

function placeFromNominatim(r) {
  const parts = (r.display_name || '').split(',').map(s => s.trim())
    .filter(s => s && s !== '日本' && !/^\d{3}-?\d{4}$/.test(s) && !/地方$/.test(s)).reverse()
    .filter((s, i, a) => !a.slice(i + 1).some(n => n.startsWith(s)));
  const p = parseJa(parts.join(''));
  return mkPlace({ ...p, lat: +r.lat, lon: +r.lon });
}

async function searchNominatim(q) {
  const url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&countrycodes=jp&limit=6&accept-language=ja&q=' + encodeURIComponent(q);
  const res = await fetchJSON(url);
  return res.map(placeFromNominatim).filter(p => p.pref || p.city || p.ward);
}

async function searchGSI(q) {
  const res = await fetchJSON('https://msearch.gsi.go.jp/address-search/AddressSearch?q=' + encodeURIComponent(q));
  return (res || []).slice(0, 6).map(f => {
    const p = parseJa(f.properties.title);
    return mkPlace({ ...p, lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] });
  }).filter(p => p.pref || p.city || p.ward);
}

async function searchZip(zip) {
  const r = await jsonp('https://zipcloud.ibsnet.co.jp/api/search?zipcode=' + zip);
  return (r.results || []).map(x => {
    const p = parseJa(x.address1 + x.address2 + x.address3);
    return mkPlace(p);
  });
}

async function geocode(q) {
  q = q.trim();
  const norm = q.replace(/[０-９]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0)).replace(/[〒\s]/g, '').replace(/[－ー−‐]/g, '-');
  if (/^\d{3}-?\d{4}$/.test(norm)) {
    try { const r = await searchZip(norm.replace('-', '')); if (r.length) return r; } catch (e) {}
  }
  // Геокодеры надёжно ищут только до 丁目 — 番 и 号 отделяем и подставляем обратно сами
  const blk = splitBlock(q);
  let res = [];
  if (hasCJK(q)) {
    const qq = blk.base.replace(/\s/g, '') + (blk.chome ? toKanji(blk.chome) + '丁目' : '');
    try { res = await searchGSI(qq); } catch (e) {}
    if (!res.length) res = await searchNominatim(qq);
    if (!res.length && blk.chome) { try { res = await searchGSI(blk.base); } catch (e) {} }
  } else {
    const qq = blk.base || q;
    res = await searchNominatim(qq);
    if (!res.length && !/japan/i.test(qq)) res = await searchNominatim(qq + ', Japan');
  }
  res.forEach(p => {
    if (blk.chome) p.chome = blk.chome;
    if (blk.ban) { p.ban = blk.ban; p.go = blk.go; }
    relabel(p);
  });
  const seen = new Set();
  return res.filter(p => !seen.has(p.label) && seen.add(p.label));
}

async function reverseGeocode(lat, lon) {
  const url = `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=17&addressdetails=1&accept-language=ja&lat=${lat}&lon=${lon}`;
  const r = await fetchJSON(url);
  if (!r || r.error) throw new Error('not found');
  const place = placeFromNominatim(r);
  if (!place.pref && !place.city && !place.ward) throw new Error('outside');
  return place;
}

/* ---------- рендер ---------- */
function render() {
  document.documentElement.lang = LG();
  document.title = t('title');
  const body = ui.view === 'address' ? viewAddress() : ui.view === 'schedule' ? viewSchedule() : viewMain();
  app.innerHTML = updateBanner() + body + (ui.view === 'schedule' ? '' : langBar());
}

function updateBanner() {
  return ui.updated ? `<div class="banner update" role="status">🔄 <div>${t('update')}</div><button class="btn primary" id="reload">${t('reload')}</button></div>` : '';
}
function langBar() {
  return `<div class="langbar" role="group" aria-label="${t('aLang')}">${LANGS.map(([k, l]) =>
    `<button data-lang="${k}" aria-pressed="${LG() === k}" class="${LG() === k ? 'on' : ''}">${l}</button>`).join('')}</div>`;
}
function presetTitle(place, preset) {
  return LG() === 'ru' ? preset.name : ((place.city || '') + (place.ward || '') || '—');
}

function viewAddress() {
  const results = ui.results.map((p, i) => `
    <button class="result" data-pick="${i}">
      <span class="result-main">${esc(p.label)}</span>
      <span class="result-sub">${t('template')}: ${esc(presetTitle(p, presetById(p.preset)))}</span>
    </button>`).join('');
  return `
  <header class="top"><div class="brand">🗑️ ${t('brand')}</div></header>
  <section class="card intro">
    <div class="intro-art" aria-hidden="true">🏙️🗓️♻️</div>
    <h1>${t('whereLive')}</h1>
    <p class="muted">${t('intro')}</p>
    <form id="search-form" class="search">
      <input id="q" type="search" enterkeyhint="search" autocomplete="street-address" autocapitalize="off" aria-label="${t('whereLive')}"
        placeholder="世田谷区三軒茶屋1-12-3 · 1-12-3 Sangenjaya, Setagaya" value="${esc(ui.lastQuery || '')}">
      <button class="btn primary" type="submit" ${ui.busy ? 'disabled' : ''}>${t('find')}</button>
    </form>
    <button id="geo" class="btn ghost wide" ${ui.busy ? 'disabled' : ''}>${t('geoBtn')}</button>
    ${ui.status ? `<div class="status" role="status">${ui.busy ? '<span class="spin"></span>' : ''}${esc(ui.status)}</div>` : ''}
    ${results ? `<div class="results">${results}</div>` : ''}
  </section>
  ${cur() ? `<button class="btn ghost wide" data-go="main">${t('backToCal')}</button>` : ''}
  ${cur() ? '' : backupCard(false)}
  <footer class="foot">${t('credits')}</footer>`;
}

function viewSchedule() {
  const d = ui.draft;
  const preset = presetById(d.presetId);
  const used = new Set(d.cats.map(x => x.c));
  const free = Object.keys(CATS).filter(k => !used.has(k));
  const P = d.place;
  const q = encodeURIComponent(`${P.city || ''}${P.ward || ''} ${P.area || ''}${P.chome ? P.chome + '丁目' : ''} ごみ 収集日`);
  const blkInput = (k, l, ph) => `<label class="blk-f"><span>${l}</span><input data-blk="${k}" inputmode="numeric" pattern="[0-9]*" maxlength="5" placeholder="${ph}" value="${esc(P[k] || '')}"></label>`;
  const rows = d.cats.map((x, i) => {
    const C = CATS[x.c];
    const r = x.rule;
    const seg = [['w', t('mWeekly')], ['m', t('mWeeks')], ['r', t('mReq')], ['off', t('mOff')]]
      .map(([k, l]) => `<button class="${r.t === k ? 'on' : ''}" aria-pressed="${r.t === k}" data-mode="${i}:${k}">${l}</button>`).join('');
    const weeks = r.t === 'm' ? `<div class="chips">${[1,2,3,4,5].map(n => `<button class="chip ${r.n.includes(n) ? 'on' : ''}" aria-pressed="${r.n.includes(n)}" data-week="${i}:${n}">${ordinal(n)}</button>`).join('')}</div>` : '';
    const days = (r.t === 'w' || r.t === 'm') ? `<div class="chips">${WEEK_ORDER.map(w => `<button class="chip ${r.d.includes(w) ? 'on' : ''} ${w === 0 || w === 6 ? 'we' : ''}" aria-pressed="${r.d.includes(w)}" data-day="${i}:${w}">${WDN()[w]}</button>`).join('')}</div>` : '';
    return `
    <div class="cat-row" style="--c:${C.color}">
      <div class="cat-head">
        <button class="cat-ico" data-info="${x.c}" data-ja="${esc(x.ja)}" aria-label="${esc(catFull(x.c))}">${C.icon}</button>
        <button class="cat-title" data-info="${x.c}" data-ja="${esc(x.ja)}"><b>${esc(catFull(x.c))}</b><span>${esc(x.ja)} · ⓘ</span></button>
        <button class="x" data-del="${i}" aria-label="${t('aDel')}">✕</button>
      </div>
      <div class="seg">${seg}</div>
      ${weeks}${days}
      <div class="rule-text">${ruleText(r)}</div>
    </div>`;
  }).join('');
  const ny = d.skipNY !== false;
  return `
  <header class="top">
    <button class="icon-btn" data-go="${cur() ? 'main' : 'address'}" aria-label="${t('aBack')}">‹</button>
    <div class="brand small">${t('setupTitle')}</div><span style="width:40px"></span>
  </header>
  <section class="card">
    <label class="blk-f name-f"><span>${t('profName')}</span><input id="prof-name" maxlength="30" value="${esc(d.name)}"></label>
    <div class="eyebrow" style="margin-top:12px">${t('addrEyebrow')}</div>
    <div class="addr-label" id="addr-label">${esc(P.label)}</div>
    <div class="blk">${blkInput('chome', '丁目', '1')}${blkInput('ban', '番', '12')}${blkInput('go', '号', '3')}</div>
    <div class="warn small" id="ban-warn" ${P.ban ? 'hidden' : ''}>${t('banWarn')}</div>
    ${LG() === 'ru' ? `<h2 style="margin-top:14px">${esc(preset.name)}</h2><p class="muted">${esc(preset.note)}</p>` : `<p class="muted" style="margin-top:14px">${t('presetNote')}</p>`}
    <div class="warn">${t('approx')}</div>
    <a class="btn ghost wide" href="https://www.google.com/search?q=${q}" target="_blank" rel="noopener">${t('findOfficial')}</a>
    <button class="btn ghost wide" data-go="address">${t('changeAddr')}</button>
  </section>
  ${rows}
  ${free.length ? `<label class="add-cat">${t('addType')}
    <select id="add-cat"><option value="">${t('choose')}</option>${free.map(k => `<option value="${k}">${CATS[k].icon} ${esc(catFull(k))}</option>`).join('')}</select></label>` : ''}
  <div class="card ny-card">
    <div><b>${t('nyToggle')}</b></div>
    <button class="btn ${ny ? 'primary' : 'ghost'}" data-ny="1" aria-pressed="${ny}">${ny ? t('nyOn') : t('nyOff')}</button>
  </div>
  ${d.idx != null ? `<button class="btn ghost wide danger" id="del-profile">${t('delAddr')}</button>` : ''}
  <div class="sticky-save"><button id="save" class="btn primary wide big">${t('saveOpen')}</button></div>`;
}

function dayChips(cats) {
  if (!cats.length) return `<div class="none">${t('noPickup')}</div>`;
  return `<div class="pills">${cats.map(x => `<button class="pill" style="--c:${CATS[x.c].color}" data-info="${x.c}" data-ja="${esc(x.ja)}">${CATS[x.c].icon} ${esc(catShort(x.c))}</button>`).join('')}</div>`;
}

function viewMain() {
  const tdy = today();
  if (!ui.month) ui.month = new Date(tdy.getFullYear(), tdy.getMonth(), 1);
  if (!ui.selected) ui.selected = tdy;
  const prof = cur();
  const preset = presetById(prof.presetId);
  const place = prof.place;
  const short = place.label.slice((place.pref || '').length);

  // календарь
  const m = ui.month;
  const first = new Date(m.getFullYear(), m.getMonth(), 1);
  const offset = (first.getDay() + 6) % 7;
  const daysIn = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
  let cells = '';
  for (let i = 0; i < offset; i++) cells += '<span class="day empty"></span>';
  for (let n = 1; n <= daysIn; n++) {
    const d = new Date(m.getFullYear(), m.getMonth(), n);
    const cs = catsOn(d);
    const hol = holiday(d);
    const label = fmtDate(d) + (hol ? ', ' + hol : '') + (isNewYear(d) ? ', 🎍' : '') + (cs.length ? ': ' + cs.map(x => catShort(x.c)).join(', ') : '');
    cells += `<button class="day ${sameDay(d, tdy) ? 'today' : ''} ${sameDay(d, ui.selected) ? 'sel' : ''} ${d < tdy ? 'past' : ''} ${isNewYear(d) ? 'ny' : ''} ${hol ? 'hol' : ''}" data-date="${isoD(d)}"
      aria-label="${esc(label)}" aria-pressed="${sameDay(d, ui.selected)}" ${sameDay(d, tdy) ? 'aria-current="date"' : ''}>
      <span class="num">${n}</span>
      <span class="dots">${cs.slice(0, 4).map(x => `<i style="background:${CATS[x.c].color}"></i>`).join('')}</span>
    </button>`;
  }

  // ближайшие
  const upcoming = [];
  for (let i = 0; i < 60 && upcoming.length < 7; i++) {
    const d = addDays(tdy, i);
    const cs = catsOn(d);
    if (cs.length) upcoming.push([d, cs]);
  }

  const showNY = (tdy.getMonth() === 10 && tdy.getDate() >= 20) || tdy.getMonth() === 11 || (tdy.getMonth() === 0 && tdy.getDate() <= 5);
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const showInstall = isIOS && !navigator.standalone && !S.hideInstall;
  const sel = ui.selected;
  const selHol = holiday(sel);

  const profs = `<div class="profs" role="tablist">${S.profiles.map((p, i) =>
    `<button class="prof ${i === S.active ? 'on' : ''}" role="tab" aria-selected="${i === S.active}" data-prof="${i}">${esc(p.name)}</button>`).join('')}
    <button class="prof add" id="add-profile">${t('addAddr')}</button></div>`;

  const nextOf = rule => {
    const np = nextPickup(rule);
    if (!np) return '';
    const when = np[1] === 0 ? t('inToday') : np[1] === 1 ? t('inTomorrow') : t('inDays', { n: np[1] });
    return `<span class="nx">${t('next')}: ${fmtDate(np[0])} · ${when}</span>`;
  };

  return `
  <header class="top">
    <div class="head-text">
      <div class="eyebrow">📍 ${esc(short || place.label)}</div>
      <div class="brand">${t('mainTitle')}</div>
    </div>
    <button class="icon-btn" id="settings" aria-label="${t('aSettings')}">⚙️</button>
  </header>
  ${profs}

  ${showInstall ? `<div class="banner install">📲 <div>${t('install')}</div><button class="x" id="hide-install" aria-label="${t('aClose')}">✕</button></div>` : ''}
  ${showNY ? `<div class="banner ny">🎍 <div>${t('nyBanner')}</div></div>` : ''}

  <section class="duo">
    <div class="card daycard ${catsOn(tdy).length ? 'has' : ''}">
      <div class="dc-label">${t('today')}</div><div class="dc-date">${fmtDate(tdy)}</div>${dayChips(catsOn(tdy))}
    </div>
    <div class="card daycard ${catsOn(addDays(tdy, 1)).length ? 'has' : ''}">
      <div class="dc-label">${t('tomorrow')}</div><div class="dc-date">${fmtDate(addDays(tdy, 1))}</div>${dayChips(catsOn(addDays(tdy, 1)))}
    </div>
  </section>

  <section class="card cal">
    <div class="cal-head">
      <button class="icon-btn" data-month="-1" aria-label="${t('aPrev')}">‹</button>
      <div class="cal-title" aria-live="polite">${fmtMonth(m)}</div>
      <button class="icon-btn" data-month="1" aria-label="${t('aNext')}">›</button>
    </div>
    <div class="grid wd" aria-hidden="true">${WEEK_ORDER.map(w => `<span class="${w === 0 || w === 6 ? 'we' : ''}">${WDN()[w]}</span>`).join('')}</div>
    <div class="grid days">${cells}</div>
    <div class="selday">
      <div class="sd-date">${sameDay(sel, tdy) ? t('today') + ', ' : ''}${fmtDate(sel)}</div>
      ${isNewYear(sel) ? `<div class="muted small">${nySkipped(sel) ? t('nySel') : t('nySelOn')}</div>` : ''}
      ${selHol ? `<div class="muted small">${t('holSel', { name: esc(selHol) })}</div>` : ''}
      ${dayChips(catsOn(sel))}
    </div>
  </section>

  <section class="card">
    <h3>${t('types')} <span class="muted small">${t('tapInfo')}</span></h3>
    <div class="types">
      ${prof.cats.map(x => `<button class="type" style="--c:${CATS[x.c].color}" data-info="${x.c}" data-ja="${esc(x.ja)}">
        <span class="type-ico">${CATS[x.c].icon}</span>
        <span class="type-text"><b>${esc(catFull(x.c))}</b><span class="ja">${esc(x.ja)}</span><span class="rt">${ruleText(x.rule)}</span>${nextOf(x.rule)}</span>
        <span class="chev" aria-hidden="true">›</span></button>`).join('')}
    </div>
  </section>

  <section class="card">
    <h3>${t('upcoming')}</h3>
    ${upcoming.length ? `<div class="up">${upcoming.map(([d, cs]) => {
      const h = holiday(d);
      return `<div class="up-row"><div class="up-date"><b>${d.getDate()}</b><span>${DATES[LG()].monthsG[d.getMonth()].slice(0, 3)}, ${WDN()[d.getDay()]}</span></div><div class="up-body">${dayChips(cs)}${h ? `<div class="hol-tag">🎌 ${esc(h)}</div>` : ''}</div></div>`;
    }).join('')}</div>` : `<p class="muted">${t('setupHint')}</p>`}
  </section>

  <button id="ics" class="btn primary wide big">${t('addIcs')}</button>
  <button id="share" class="btn ghost wide">${t('share')}</button>
  <p class="muted small center">${t('icsNote')}</p>
  ${backupCard(true)}
  <footer class="foot">${t('foot', { preset: esc(presetTitle(place, preset)) })}</footer>`;
}

/* ---------- окно справки ---------- */
function openInfo(id, jaLocal) {
  const C = CATS[id];
  if (!C) return;
  const ref = (CAT_REF[LG()] || {})[id];
  const txt = (arr, tr) => arr.map(([e, x], i) => [e, tr ? tr[i] : x]);
  const R = ref ? { desc: ref.desc, ok: txt(C.ok, ref.ok), ng: txt(C.ng, ref.ng), tips: ref.tips } : { desc: C.desc, ok: C.ok, ng: C.ng, tips: C.tips };
  const tiles = arr => arr.map(([e, tx]) => `<div class="tile"><span class="e">${e}</span><span>${esc(tx)}</span></div>`).join('');
  const sheet = document.getElementById('sheet');
  ui.lastFocus = document.activeElement;
  sheet.innerHTML = `
    <div class="backdrop" data-close></div>
    <div class="panel" role="dialog" aria-modal="true" aria-label="${esc(catFull(id))}" tabindex="-1" style="--c:${C.color}">
      <div class="grab"></div>
      <div class="sh-head">
        <div class="sh-ico" aria-hidden="true">${C.icon}</div>
        <div><h2>${esc(catFull(id))}</h2><div class="ja">${esc(jaLocal || C.ja)}</div></div>
        <button class="x" data-close aria-label="${t('aClose')}">✕</button>
      </div>
      <p>${esc(R.desc)}</p>
      <h4>${t('ok')}</h4><div class="tiles">${tiles(R.ok)}</div>
      <h4>${t('ng')}</h4><div class="tiles ng">${tiles(R.ng)}</div>
      <h4>${t('tips')}</h4><ul class="tips">${R.tips.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
      <p class="muted small">${t('cityNote')}</p>
    </div>`;
  sheet.hidden = false;
  requestAnimationFrame(() => { sheet.classList.add('open'); const p = sheet.querySelector('.panel'); if (p) p.focus({ preventScroll: true }); });
  document.body.style.overflow = 'hidden';
}
function closeInfo() {
  const sheet = document.getElementById('sheet');
  if (sheet.hidden) return;
  sheet.classList.remove('open');
  document.body.style.overflow = '';
  if (ui.lastFocus && document.contains(ui.lastFocus)) ui.lastFocus.focus({ preventScroll: true });
  setTimeout(() => { sheet.hidden = true; sheet.innerHTML = ''; }, 250);
}

/* ---------- ICS ---------- */
function icsEsc(s) { return String(s).replace(/\\/g, '\\\\').replace(/([,;])/g, '\\$1').replace(/\n/g, '\\n'); }
function buildICS() {
  const prof = cur();
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const ymd = d => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Gomi Calendar//RU', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsEsc(t('icsCal') + ' — ' + prof.name)}`, 'X-WR-TIMEZONE:Asia/Tokyo'];
  prof.cats.forEach((x, i) => {
    const r = x.rule, C = CATS[x.c];
    if (!C || !(r.t === 'w' || r.t === 'm') || !r.d.length || (r.t === 'm' && !r.n.length)) return;
    const np = nextPickup(r);
    if (!np) return;
    const start = np[0];
    const byday = r.t === 'w' ? r.d.map(w => ICS_DAY[w]).join(',') : r.n.flatMap(n => r.d.map(w => n + ICS_DAY[w])).join(',');
    // новогодний перерыв: исключаем подходящие даты на 3 года вперёд
    const ex = [];
    if (prof.skipNY !== false) {
      for (let k = 0; k < 1100; k++) { const d = addDays(start, k); if (isNewYear(d) && matches(r, d)) ex.push(ymd(d)); }
    }
    L.push('BEGIN:VEVENT',
      `UID:gomi-${S.active}-${x.c}-${i}-${stamp}@gomi-calendar`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${ymd(start)}`,
      `DTEND;VALUE=DATE:${ymd(addDays(start, 1))}`,
      `RRULE:FREQ=${r.t === 'w' ? 'WEEKLY' : 'MONTHLY'};BYDAY=${byday}`,
      ...(ex.length ? [`EXDATE;VALUE=DATE:${ex.join(',')}`] : []),
      `SUMMARY:${icsEsc(C.icon + ' ' + catFull(x.c) + ' (' + x.ja + ')')}`,
      `DESCRIPTION:${icsEsc((((CAT_REF[LG()] || {})[x.c] || C).desc) + '\n' + t('icsPut'))}`,
      'TRANSP:TRANSPARENT',
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEsc(t('icsTomorrow', { name: catFull(x.c) }))}`, 'TRIGGER:-PT4H', 'END:VALARM',
      'END:VEVENT');
  });
  L.push('END:VCALENDAR');
  return L.join('\r\n');
}
function downloadICS() {
  const blob = new Blob([buildICS()], { type: 'text/calendar;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'vyvoz-musora.ics';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
}

/* ---------- резервная копия ---------- */
function backupCard(withExport) {
  return `<section class="card backup">
    <h3>${t('backup')}</h3>
    <p class="muted small">${t('backupNote')}</p>
    <div class="backup-btns">
      ${withExport ? `<button class="btn ghost" id="export-backup">${t('backupExport')}</button>` : ''}
      <button class="btn ghost" id="import-backup">${t('backupImport')}</button>
    </div>
    <input type="file" id="import-file" accept=".json,application/json" hidden>
  </section>`;
}

async function exportBackup() {
  const data = { app: 'gomi-calendar', version: 2, exported: new Date().toISOString(), lang: S.lang, active: S.active, profiles: S.profiles };
  const name = `gomi-backup-${isoD(today())}.json`;
  const file = new File([JSON.stringify(data, null, 2)], name, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name;
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  toast(t('exportDone'));
}

// Файл недоверенный: пересобираем каждое поле, ничего не берём «как есть»
const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
const intList = (v, lo, hi) => [...new Set((Array.isArray(v) ? v : []).filter(n => Number.isInteger(n) && n >= lo && n <= hi))];
function cleanRule(r) {
  if (!r || typeof r !== 'object') return null;
  if (r.t === 'w') return { t: 'w', d: intList(r.d, 0, 6) };
  if (r.t === 'm') return { t: 'm', n: intList(r.n, 1, 5), d: intList(r.d, 0, 6) };
  if (r.t === 'r' || r.t === 'off') return { t: r.t };
  return null;
}
function cleanProfile(p) {
  if (!p || typeof p !== 'object' || !p.place || typeof p.place !== 'object' || !Array.isArray(p.cats)) return null;
  const q = p.place;
  const place = { pref: str(q.pref, 20), city: str(q.city, 40), ward: str(q.ward, 40), area: str(q.area, 60),
    chome: str(q.chome, 5).replace(/\D/g, ''), ban: str(q.ban, 5).replace(/\D/g, ''), go: str(q.go, 5).replace(/\D/g, ''), preset: str(q.preset, 20) };
  if (Number.isFinite(q.lat) && Number.isFinite(q.lon)) { place.lat = q.lat; place.lon = q.lon; }
  if (!place.pref && !place.city && !place.ward && !place.area) return null;
  relabel(place);
  const cats = p.cats.map(x => {
    const rule = x && typeof x.c === 'string' && Object.hasOwn(CATS, x.c) ? cleanRule(x.rule) : null;
    return rule ? { c: x.c, ja: str(x.ja, 40) || CATS[x.c].ja.split('・')[0], rule } : null;
  }).filter(Boolean).slice(0, 20);
  if (!cats.length) return null;
  return { name: str(p.name, 30).trim() || t('home'), place, presetId: PRESETS.some(x => x.id === p.presetId) ? p.presetId : 'default', cats, skipNY: p.skipNY !== false };
}
async function importBackup(file) {
  try {
    if (!file || file.size > 1e6) throw new Error('size');
    const data = JSON.parse(await file.text());
    if (!data || data.app !== 'gomi-calendar' || !Array.isArray(data.profiles)) throw new Error('format');
    const profiles = data.profiles.slice(0, 10).map(cleanProfile).filter(Boolean);
    if (!profiles.length) throw new Error('empty');
    if (S.profiles.length && !confirm(t('importConfirm', { n: profiles.length }))) return;
    S.profiles = profiles;
    S.active = Number.isInteger(data.active) && data.active >= 0 && data.active < profiles.length ? data.active : 0;
    if (I[data.lang]) S.lang = data.lang;
    save();
    Object.assign(ui, { view: 'main', month: null, selected: null, draft: null, editIdx: null, results: [], status: '' });
    render(); window.scrollTo(0, 0);
    toast(t('importOk', { n: profiles.length }));
  } catch (e) {
    alert(t('importBad'));
  }
}

/* ---------- поделиться ---------- */
function scheduleText() {
  const p = cur();
  const lines = [`${t('shareHead')} — ${p.name}`, p.place.label, ''];
  p.cats.filter(x => CATS[x.c]).forEach(x => lines.push(`${CATS[x.c].icon} ${catFull(x.c)} (${x.ja}): ${ruleText(x.rule)}`));
  if (p.skipNY !== false) lines.push('', t('nySel'));
  lines.push('', location.href.split('#')[0]);
  return lines.join('\n');
}
function toast(msg) {
  let el = document.getElementById('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
  el.textContent = msg; el.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), 2200);
}
async function doShare() {
  const text = scheduleText();
  if (navigator.share) {
    try { await navigator.share({ title: t('shareTitle'), text }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(text); toast(t('shareCopied')); }
  catch (e) { window.prompt(t('shareTitle'), text); }
}

/* ---------- действия ---------- */
function pickPlace(place) {
  const preset = presetById(place.preset);
  const old = ui.editIdx != null ? S.profiles[ui.editIdx] : null;
  const keep = old && old.presetId === preset.id && old.place.label === place.label;
  ui.draft = {
    idx: ui.editIdx, name: old ? old.name : defaultName(), place: clone(place), presetId: preset.id,
    cats: keep ? clone(old.cats) : clone(preset.cats), skipNY: old ? old.skipNY !== false : true,
  };
  ui.view = 'schedule';
  render();
  window.scrollTo(0, 0);
}

async function doSearch(q) {
  if (!q.trim()) return;
  ui.lastQuery = q; ui.busy = true; ui.status = t('searching'); ui.results = []; render();
  try {
    const res = await geocode(q);
    ui.results = res;
    ui.status = res.length ? (res.length === 1 ? '' : t('pickOne')) : t('notFound');
    if (res.length === 1) { ui.busy = false; return pickPlace(res[0]); }
  } catch (e) {
    ui.status = t('netErr');
  }
  ui.busy = false; render();
}

function doGeo() {
  if (!navigator.geolocation) { ui.status = t('geoNA'); return render(); }
  ui.busy = true; ui.status = t('geoLocating'); ui.results = []; render();
  navigator.geolocation.getCurrentPosition(async pos => {
    try {
      const place = await reverseGeocode(pos.coords.latitude, pos.coords.longitude);
      ui.busy = false; ui.status = '';
      ui.results = [place];
      render();
    } catch (e) {
      ui.busy = false; ui.status = t('geoOut'); render();
    }
  }, err => {
    ui.busy = false;
    ui.status = err.code === 1 ? t('geoDenied') : t('geoFail');
    render();
  }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
}

app.addEventListener('submit', e => {
  if (e.target.id === 'search-form') { e.preventDefault(); doSearch(document.getElementById('q').value); }
});

app.addEventListener('input', e => {
  if (e.target.id === 'prof-name' && ui.draft) { ui.draft.name = e.target.value; return; }
  const k = e.target.dataset.blk;
  if (!k || !ui.draft) return;
  const v = toHalf(e.target.value).replace(/\D/g, '');
  if (v !== e.target.value) e.target.value = v;
  ui.draft.place[k] = v;
  relabel(ui.draft.place);
  document.getElementById('addr-label').textContent = ui.draft.place.label;
  document.getElementById('ban-warn').hidden = !!ui.draft.place.ban;
});

app.addEventListener('change', e => {
  if (e.target.id === 'import-file') { const f = e.target.files[0]; e.target.value = ''; return importBackup(f); }
  if (e.target.id === 'add-cat' && e.target.value) {
    const k = e.target.value;
    ui.draft.cats.push({ c: k, ja: CATS[k].ja.split('・')[0], rule: k === 'bulky' ? { t: 'r' } : { t: 'w', d: [] } });
    render();
  }
});

app.addEventListener('click', e => {
  const b = e.target.closest('button, [data-info]');
  if (!b) return;
  const ds = b.dataset;
  if (ds.lang) { S.lang = ds.lang; save(); return render(); }
  if (ds.info) return openInfo(ds.info, ds.ja);
  if (b.id === 'reload') return location.reload();
  if (b.id === 'geo') return doGeo();
  if (ds.pick) return pickPlace(ui.results[+ds.pick]);
  if (ds.go) {
    if (ds.go === 'address') { ui.results = []; ui.status = ''; if (ui.draft) ui.editIdx = ui.draft.idx; }
    ui.view = ds.go; render(); window.scrollTo(0, 0); return;
  }
  if (ds.prof) { S.active = +ds.prof; save(); ui.month = null; ui.selected = null; return render(); }
  if (b.id === 'add-profile') {
    ui.editIdx = null; ui.draft = null; ui.results = []; ui.status = ''; ui.lastQuery = '';
    ui.view = 'address'; render(); window.scrollTo(0, 0); return;
  }
  if (b.id === 'settings') {
    const p = cur();
    ui.editIdx = S.active;
    ui.draft = { idx: S.active, name: p.name, place: clone(p.place), presetId: p.presetId, cats: clone(p.cats), skipNY: p.skipNY !== false };
    ui.view = 'schedule'; render(); window.scrollTo(0, 0); return;
  }
  if (b.id === 'hide-install') { S.hideInstall = true; save(); return render(); }
  if (b.id === 'ics') return downloadICS();
  if (b.id === 'share') return doShare();
  if (b.id === 'export-backup') return exportBackup();
  if (b.id === 'import-backup') return document.getElementById('import-file').click();
  if (ds.month) { ui.month = new Date(ui.month.getFullYear(), ui.month.getMonth() + +ds.month, 1); return render(); }
  if (ds.date) { ui.selected = fromIso(ds.date); return render(); }

  // редактор графика
  const cats = ui.draft && ui.draft.cats;
  if (ds.ny) { ui.draft.skipNY = ui.draft.skipNY === false; return render(); }
  if (ds.mode) {
    const [i, k] = ds.mode.split(':'); const r = cats[+i].rule;
    const d = r.d || [];
    cats[+i].rule = k === 'w' ? { t: k, d } : k === 'm' ? { t: k, n: r.n || [2, 4], d } : { t: k };
    return render();
  }
  if (ds.day) { const [i, w] = ds.day.split(':').map(Number); const r = cats[i].rule; r.d = r.d.includes(w) ? r.d.filter(x => x !== w) : [...r.d, w]; return render(); }
  if (ds.week) { const [i, n] = ds.week.split(':').map(Number); const r = cats[i].rule; r.n = r.n.includes(n) ? r.n.filter(x => x !== n) : [...r.n, n]; return render(); }
  if (ds.del) { cats.splice(+ds.del, 1); return render(); }
  if (b.id === 'del-profile') {
    const i = ui.draft.idx;
    if (!confirm(t('delConfirm', { name: S.profiles[i].name }))) return;
    S.profiles.splice(i, 1);
    S.active = Math.max(0, Math.min(S.active, S.profiles.length - 1));
    save();
    ui.draft = null; ui.editIdx = null; ui.results = []; ui.status = ''; ui.month = null; ui.selected = null;
    ui.view = S.profiles.length ? 'main' : 'address';
    render(); window.scrollTo(0, 0); return;
  }
  if (b.id === 'save') {
    if (!cats.some(x => (x.rule.t === 'w' && x.rule.d.length) || (x.rule.t === 'm' && x.rule.d.length && x.rule.n.length))) {
      alert(t('saveErr')); return;
    }
    const d = ui.draft;
    const prof = { name: (d.name || '').trim() || defaultName(), place: d.place, presetId: d.presetId, cats: d.cats, skipNY: d.skipNY !== false };
    if (d.idx == null) { S.profiles.push(prof); S.active = S.profiles.length - 1; }
    else { S.profiles[d.idx] = prof; S.active = d.idx; }
    save();
    ui.draft = null; ui.editIdx = null;
    ui.view = 'main'; ui.month = null; ui.selected = null; render(); window.scrollTo(0, 0);
  }
});

document.addEventListener('click', e => { if (e.target.closest('#sheet [data-close]')) closeInfo(); });
document.addEventListener('click', e => {
  const b = e.target.closest('#sheet [data-info]'); if (b) openInfo(b.dataset.info, b.dataset.ja);
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeInfo(); });

let swReg = null;
// обновить «сегодня», если приложение долго висело в фоне; заодно проверить новую версию
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (swReg) swReg.update().catch(() => {});
  if (ui.view === 'main') { ui.month = null; ui.selected = null; render(); }
});

// миграция адреса, сохранённого прошлой версией (без 丁目/番)
S.profiles.forEach(p => {
  if (p.place && p.place.ban === undefined) {
    const sb = splitBlock(p.place.area || '');
    Object.assign(p.place, { area: sb.base.replace(/\s/g, '').replace(/^(.{2,})\1/, '$1'), chome: sb.chome, ban: sb.ban, go: sb.go });
    relabel(p.place); save();
  }
});

render();

if ('serviceWorker' in navigator) {
  const hadController = !!navigator.serviceWorker.controller;
  // новая версия активировалась — предлагаем перезагрузить страницу
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController && !ui.updated) { ui.updated = true; if (!ui.draft) render(); else toast(t('update')); }
  });
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').then(r => { swReg = r; }).catch(() => {}));
}
