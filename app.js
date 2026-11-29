'use strict';

const KEY = 'gomi-calendar-v1';
const MONTHS = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
const MONTHS_G = ['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря'];
const WD = ['вс','пн','вт','ср','чт','пт','сб'];
const WEEK_ORDER = [1,2,3,4,5,6,0];
const ICS_DAY = ['SU','MO','TU','WE','TH','FR','SA'];

let S = load();
const ui = { view: S.cats ? 'main' : 'address', month: null, selected: null, results: [], status: '', busy: false, draft: null };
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
const fmtDate = d => `${d.getDate()} ${MONTHS_G[d.getMonth()]}, ${WD[d.getDay()]}`;
const presetById = id => PRESETS.find(p => p.id === id) || PRESETS[PRESETS.length - 1];
const joinRu = a => a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' и ' + a[a.length - 1];
const listDays = arr => joinRu(WEEK_ORDER.filter(x => arr.includes(x)).map(x => WD[x]));

function matches(rule, d) {
  if (!rule) return false;
  if (rule.t === 'w') return rule.d.includes(d.getDay());
  if (rule.t === 'm') return rule.d.includes(d.getDay()) && rule.n.includes(Math.ceil(d.getDate() / 7));
  return false;
}
const catsOn = (d, cats = S.cats || []) => cats.filter(x => CATS[x.c] && matches(x.rule, d));
const isNewYear = d => (d.getMonth() === 11 && d.getDate() >= 29) || (d.getMonth() === 0 && d.getDate() <= 3);

function ruleText(r) {
  if (!r) return '';
  if (r.t === 'w') return r.d.length ? (r.d.length === 7 ? 'Каждый день' : 'Каждую неделю: ' + listDays(r.d)) : 'Дни не выбраны';
  if (r.t === 'm') return (r.n.length && r.d.length) ? joinRu([...r.n].sort().map(n => n + '-й')) + ' ' + listDays(r.d) + ' месяца' : 'Дни не выбраны';
  if (r.t === 'r') return 'По предварительной заявке';
  return 'Не вывозится';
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
  if (ui.view === 'address') app.innerHTML = viewAddress();
  else if (ui.view === 'schedule') app.innerHTML = viewSchedule();
  else app.innerHTML = viewMain();
}

function viewAddress() {
  const results = ui.results.map((p, i) => `
    <button class="result" data-pick="${i}">
      <span class="result-main">${esc(p.label)}</span>
      <span class="result-sub">Шаблон: ${esc(presetById(p.preset).name)}</span>
    </button>`).join('');
  return `
  <header class="top"><div class="brand">🗑️ Мусор по графику</div></header>
  <section class="card intro">
    <div class="intro-art">🏙️🗓️♻️</div>
    <h1>Где вы живёте?</h1>
    <p class="muted">Введите адрес иероглифами, ромадзи или почтовым индексом — или поделитесь геолокацией. Укажите адрес <b>до 番</b>: график может отличаться даже внутри одного 丁目.</p>
    <form id="search-form" class="search">
      <input id="q" type="search" enterkeyhint="search" autocomplete="street-address" autocapitalize="off"
        placeholder="世田谷区三軒茶屋1-12-3 · 1-12-3 Sangenjaya, Setagaya" value="${esc(ui.lastQuery || '')}">
      <button class="btn primary" type="submit" ${ui.busy ? 'disabled' : ''}>Найти</button>
    </form>
    <button id="geo" class="btn ghost wide" ${ui.busy ? 'disabled' : ''}>📍 Определить по геолокации</button>
    ${ui.status ? `<div class="status">${ui.busy ? '<span class="spin"></span>' : ''}${esc(ui.status)}</div>` : ''}
    ${results ? `<div class="results">${results}</div>` : ''}
  </section>
  ${S.cats ? '<button class="btn ghost wide" data-go="main">← Вернуться к календарю</button>' : ''}
  <footer class="foot">Поиск адресов: © OpenStreetMap, 国土地理院, zipcloud</footer>`;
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
    const seg = [['w','Каждую неделю'],['m','По неделям'],['r','По заявке'],['off','Нет']]
      .map(([t, l]) => `<button class="${r.t === t ? 'on' : ''}" data-mode="${i}:${t}">${l}</button>`).join('');
    const weeks = r.t === 'm' ? `<div class="chips">${[1,2,3,4,5].map(n => `<button class="chip ${r.n.includes(n) ? 'on' : ''}" data-week="${i}:${n}">${n}-я</button>`).join('')}</div>` : '';
    const days = (r.t === 'w' || r.t === 'm') ? `<div class="chips">${WEEK_ORDER.map(w => `<button class="chip ${r.d.includes(w) ? 'on' : ''} ${w === 0 || w === 6 ? 'we' : ''}" data-day="${i}:${w}">${WD[w]}</button>`).join('')}</div>` : '';
    return `
    <div class="cat-row" style="--c:${C.color}">
      <div class="cat-head">
        <button class="cat-ico" data-info="${x.c}" data-ja="${esc(x.ja)}">${C.icon}</button>
        <button class="cat-title" data-info="${x.c}" data-ja="${esc(x.ja)}"><b>${C.full}</b><span>${esc(x.ja)} · ⓘ</span></button>
        <button class="x" data-del="${i}" aria-label="Удалить">✕</button>
      </div>
      <div class="seg">${seg}</div>
      ${weeks}${days}
      <div class="rule-text">${ruleText(r)}</div>
    </div>`;
  }).join('');
  return `
  <header class="top">
    <button class="icon-btn" data-go="${S.cats ? 'main' : 'address'}" aria-label="Назад">‹</button>
    <div class="brand small">Настройка графика</div><span style="width:40px"></span>
  </header>
  <section class="card">
    <div class="eyebrow">📍 Адрес</div>
    <div class="addr-label" id="addr-label">${esc(P.label)}</div>
    <div class="blk">${blkInput('chome', '丁目', '1')}${blkInput('ban', '番', '12')}${blkInput('go', '号', '3')}</div>
    <div class="warn small" id="ban-warn" ${P.ban ? 'hidden' : ''}>📌 Укажите <b>番</b> — дни вывоза могут отличаться даже внутри одного 丁目.</div>
    <h2 style="margin-top:14px">${esc(preset.name)}</h2>
    <p class="muted">${esc(preset.note)}</p>
    <div class="warn">⚠️ Дни вывоза заполнены <b>примерно</b>. Откройте официальную таблицу района и найдите строку с вашим 丁目 и 番 — там часто указаны диапазоны, например «1〜15番». Поправьте дни ниже.</div>
    <a class="btn ghost wide" href="https://www.google.com/search?q=${q}" target="_blank" rel="noopener">🔎 Найти официальный график района</a>
    <button class="btn ghost wide" data-go="address">✏️ Изменить адрес</button>
  </section>
  ${rows}
  ${free.length ? `<label class="add-cat">＋ Добавить тип мусора
    <select id="add-cat"><option value="">Выбрать…</option>${free.map(k => `<option value="${k}">${CATS[k].icon} ${CATS[k].full}</option>`).join('')}</select></label>` : ''}
  <div class="sticky-save"><button id="save" class="btn primary wide big">Сохранить и открыть календарь</button></div>`;
}

function dayChips(cats) {
  if (!cats.length) return '<div class="none">Вывоза нет 🎉</div>';
  return `<div class="pills">${cats.map(x => `<button class="pill" style="--c:${CATS[x.c].color}" data-info="${x.c}" data-ja="${esc(x.ja)}">${CATS[x.c].icon} ${CATS[x.c].ru}</button>`).join('')}</div>`;
}

function viewMain() {
  const t = today();
  if (!ui.month) ui.month = new Date(t.getFullYear(), t.getMonth(), 1);
  if (!ui.selected) ui.selected = t;
  const preset = presetById(S.presetId);
  const place = S.place;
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
    cells += `<button class="day ${sameDay(d, t) ? 'today' : ''} ${sameDay(d, ui.selected) ? 'sel' : ''} ${d < t ? 'past' : ''} ${isNewYear(d) ? 'ny' : ''}" data-date="${isoD(d)}">
      <span class="num">${n}</span>
      <span class="dots">${cs.slice(0, 4).map(x => `<i style="background:${CATS[x.c].color}"></i>`).join('')}</span>
    </button>`;
  }

  // ближайшие
  const upcoming = [];
  for (let i = 0; i < 60 && upcoming.length < 7; i++) {
    const d = addDays(t, i);
    const cs = catsOn(d);
    if (cs.length) upcoming.push([d, cs]);
  }

  const showNY = (t.getMonth() === 10 && t.getDate() >= 20) || t.getMonth() === 11 || (t.getMonth() === 0 && t.getDate() <= 5);
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const showInstall = isIOS && !navigator.standalone && !S.hideInstall;
  const sel = ui.selected;

  return `
  <header class="top">
    <div class="head-text">
      <div class="eyebrow">📍 ${esc(short || place.label)}</div>
      <div class="brand">Вывоз мусора</div>
    </div>
    <button class="icon-btn" id="settings" aria-label="Настройки">⚙️</button>
  </header>

  ${showInstall ? `<div class="banner install">📲 <div>Установите на экран «Домой»: нажмите <b>Поделиться</b> <span class="share">⬆︎</span> в Safari → <b>На экран «Домой»</b>.</div><button class="x" id="hide-install">✕</button></div>` : ''}
  ${showNY ? `<div class="banner ny">🎍 <div>На новогодние праздники (примерно с 29–31 декабря по 3–4 января) вывоз обычно приостанавливается. Уточните график своего города.</div></div>` : ''}

  <section class="duo">
    <div class="card daycard ${catsOn(t).length ? 'has' : ''}">
      <div class="dc-label">Сегодня</div><div class="dc-date">${fmtDate(t)}</div>${dayChips(catsOn(t))}
    </div>
    <div class="card daycard ${catsOn(addDays(t, 1)).length ? 'has' : ''}">
      <div class="dc-label">Завтра</div><div class="dc-date">${fmtDate(addDays(t, 1))}</div>${dayChips(catsOn(addDays(t, 1)))}
    </div>
  </section>

  <section class="card cal">
    <div class="cal-head">
      <button class="icon-btn" data-month="-1" aria-label="Предыдущий месяц">‹</button>
      <div class="cal-title">${MONTHS[m.getMonth()]} ${m.getFullYear()}</div>
      <button class="icon-btn" data-month="1" aria-label="Следующий месяц">›</button>
    </div>
    <div class="grid wd">${WEEK_ORDER.map(w => `<span class="${w === 0 || w === 6 ? 'we' : ''}">${WD[w]}</span>`).join('')}</div>
    <div class="grid days">${cells}</div>
    <div class="selday">
      <div class="sd-date">${sameDay(sel, t) ? 'Сегодня, ' : ''}${fmtDate(sel)}</div>
      ${isNewYear(sel) ? '<div class="muted small">🎍 Праздничные дни — вывоз может не работать.</div>' : ''}
      ${dayChips(catsOn(sel))}
    </div>
  </section>

  <section class="card">
    <h3>Типы мусора <span class="muted small">— нажмите для справки</span></h3>
    <div class="types">
      ${S.cats.map(x => `<button class="type" style="--c:${CATS[x.c].color}" data-info="${x.c}" data-ja="${esc(x.ja)}">
        <span class="type-ico">${CATS[x.c].icon}</span>
        <span class="type-text"><b>${CATS[x.c].full}</b><span class="ja">${esc(x.ja)}</span><span class="rt">${ruleText(x.rule)}</span></span>
        <span class="chev">›</span></button>`).join('')}
    </div>
  </section>

  <section class="card">
    <h3>Ближайшие вывозы</h3>
    ${upcoming.length ? `<div class="up">${upcoming.map(([d, cs]) => `<div class="up-row"><div class="up-date"><b>${d.getDate()}</b><span>${MONTHS_G[d.getMonth()].slice(0, 3)}, ${WD[d.getDay()]}</span></div>${dayChips(cs)}</div>`).join('')}</div>` : '<p class="muted">Настройте дни вывоза в ⚙️.</p>'}
  </section>

  <button id="ics" class="btn primary wide big">📅 Добавить в Календарь iPhone</button>
  <p class="muted small center">Повторяющиеся события с напоминанием накануне в 20:00.</p>
  <footer class="foot">Шаблон: ${esc(preset.name)} · Дни заполнены вами — сверяйтесь с официальным графиком района.</footer>`;
}

/* ---------- окно справки ---------- */
function openInfo(id, jaLocal) {
  const C = CATS[id];
  if (!C) return;
  const tiles = arr => arr.map(([e, t]) => `<div class="tile"><span class="e">${e}</span><span>${esc(t)}</span></div>`).join('');
  const sheet = document.getElementById('sheet');
  sheet.innerHTML = `
    <div class="backdrop" data-close></div>
    <div class="panel" role="dialog" aria-modal="true" style="--c:${C.color}">
      <div class="grab"></div>
      <div class="sh-head">
        <div class="sh-ico">${C.icon}</div>
        <div><h2>${C.full}</h2><div class="ja">${esc(jaLocal || C.ja)}</div></div>
        <button class="x" data-close aria-label="Закрыть">✕</button>
      </div>
      <p>${C.desc}</p>
      <h4>✅ Сюда подходит</h4><div class="tiles">${tiles(C.ok)}</div>
      <h4>🚫 Сюда не кладите</h4><div class="tiles ng">${tiles(C.ng)}</div>
      <h4>💡 Советы</h4><ul class="tips">${C.tips.map(t => `<li>${esc(t)}</li>`).join('')}</ul>
      <p class="muted small">Правила сортировки немного отличаются в каждом городе — при сомнениях смотрите памятку вашего района.</p>
    </div>`;
  sheet.hidden = false;
  requestAnimationFrame(() => sheet.classList.add('open'));
  document.body.style.overflow = 'hidden';
}
function closeInfo() {
  const sheet = document.getElementById('sheet');
  sheet.classList.remove('open');
  document.body.style.overflow = '';
  setTimeout(() => { sheet.hidden = true; sheet.innerHTML = ''; }, 250);
}

/* ---------- ICS ---------- */
function icsEsc(s) { return String(s).replace(/\\/g, '\\\\').replace(/([,;])/g, '\\$1').replace(/\n/g, '\\n'); }
function buildICS() {
  const t = today();
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const ymd = d => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Gomi Calendar//RU', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Вывоз мусора', 'X-WR-TIMEZONE:Asia/Tokyo'];
  S.cats.forEach((x, i) => {
    const r = x.rule, C = CATS[x.c];
    if (!(r.t === 'w' || r.t === 'm') || !r.d.length || (r.t === 'm' && !r.n.length)) return;
    let first = null;
    for (let k = 0; k < 400; k++) { const d = addDays(t, k); if (matches(r, d)) { first = d; break; } }
    if (!first) return;
    const byday = r.t === 'w' ? r.d.map(w => ICS_DAY[w]).join(',') : r.n.flatMap(n => r.d.map(w => n + ICS_DAY[w])).join(',');
    L.push('BEGIN:VEVENT',
      `UID:gomi-${x.c}-${i}-${stamp}@gomi-calendar`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${ymd(first)}`,
      `DTEND;VALUE=DATE:${ymd(addDays(first, 1))}`,
      `RRULE:FREQ=${r.t === 'w' ? 'WEEKLY' : 'MONTHLY'};BYDAY=${byday}`,
      `SUMMARY:${icsEsc(C.icon + ' ' + C.full + ' (' + x.ja + ')')}`,
      `DESCRIPTION:${icsEsc(C.desc + '\nВыставить утром до 8:00.')}`,
      'TRANSP:TRANSPARENT',
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEsc('Завтра вывоз: ' + C.full)}`, 'TRIGGER:-PT4H', 'END:VALARM',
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

/* ---------- действия ---------- */
function pickPlace(place) {
  const preset = presetById(place.preset);
  const keep = S.cats && S.place && S.presetId === preset.id && S.place.label === place.label;
  ui.draft = { place, presetId: preset.id, cats: keep ? clone(S.cats) : clone(preset.cats) };
  ui.view = 'schedule';
  render();
  window.scrollTo(0, 0);
}

async function doSearch(q) {
  if (!q.trim()) return;
  ui.lastQuery = q; ui.busy = true; ui.status = 'Ищу адрес…'; ui.results = []; render();
  try {
    const res = await geocode(q);
    ui.results = res;
    ui.status = res.length ? (res.length === 1 ? '' : 'Выберите подходящий вариант:') : 'Ничего не нашлось. Попробуйте короче: город + район, например «Setagaya» или «世田谷区».';
    if (res.length === 1) { ui.busy = false; return pickPlace(res[0]); }
  } catch (e) {
    ui.status = 'Не удалось связаться с сервисом поиска. Проверьте интернет и попробуйте снова.';
  }
  ui.busy = false; render();
}

function doGeo() {
  if (!navigator.geolocation) { ui.status = 'Геолокация недоступна на этом устройстве.'; return render(); }
  ui.busy = true; ui.status = 'Определяю местоположение…'; ui.results = []; render();
  navigator.geolocation.getCurrentPosition(async pos => {
    try {
      const place = await reverseGeocode(pos.coords.latitude, pos.coords.longitude);
      ui.busy = false; ui.status = '';
      ui.results = [place];
      render();
    } catch (e) {
      ui.busy = false; ui.status = 'Не удалось определить адрес в Японии по геолокации. Введите его вручную.'; render();
    }
  }, err => {
    ui.busy = false;
    ui.status = err.code === 1 ? 'Доступ к геолокации запрещён. Разрешите его в Настройки → Конфиденциальность → Службы геолокации.' : 'Не удалось получить координаты. Попробуйте ещё раз или введите адрес.';
    render();
  }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 });
}

app.addEventListener('submit', e => {
  if (e.target.id === 'search-form') { e.preventDefault(); doSearch(document.getElementById('q').value); }
});

app.addEventListener('input', e => {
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
  if (ds.info) return openInfo(ds.info, ds.ja);
  if (b.id === 'geo') return doGeo();
  if (ds.pick) return pickPlace(ui.results[+ds.pick]);
  if (ds.go) {
    if (ds.go === 'address') { ui.results = []; ui.status = ''; }
    ui.view = ds.go; render(); window.scrollTo(0, 0); return;
  }
  if (b.id === 'settings') {
    ui.draft = { place: S.place, presetId: S.presetId, cats: clone(S.cats) };
    ui.view = 'schedule'; render(); window.scrollTo(0, 0); return;
  }
  if (b.id === 'hide-install') { S.hideInstall = true; save(); return render(); }
  if (b.id === 'ics') return downloadICS();
  if (ds.month) { ui.month = new Date(ui.month.getFullYear(), ui.month.getMonth() + +ds.month, 1); return render(); }
  if (ds.date) { ui.selected = fromIso(ds.date); return render(); }

  // редактор графика
  const cats = ui.draft && ui.draft.cats;
  if (ds.mode) {
    const [i, t] = ds.mode.split(':'); const r = cats[+i].rule;
    const d = r.d || [];
    cats[+i].rule = t === 'w' ? { t, d } : t === 'm' ? { t, n: r.n || [2, 4], d } : { t };
    return render();
  }
  if (ds.day) { const [i, w] = ds.day.split(':').map(Number); const r = cats[i].rule; r.d = r.d.includes(w) ? r.d.filter(x => x !== w) : [...r.d, w]; return render(); }
  if (ds.week) { const [i, n] = ds.week.split(':').map(Number); const r = cats[i].rule; r.n = r.n.includes(n) ? r.n.filter(x => x !== n) : [...r.n, n]; return render(); }
  if (ds.del) { cats.splice(+ds.del, 1); return render(); }
  if (b.id === 'save') {
    if (!cats.some(x => (x.rule.t === 'w' && x.rule.d.length) || (x.rule.t === 'm' && x.rule.d.length && x.rule.n.length))) {
      alert('Выберите дни вывоза хотя бы для одного типа мусора.'); return;
    }
    S.place = ui.draft.place; S.presetId = ui.draft.presetId; S.cats = ui.draft.cats; save();
    ui.view = 'main'; ui.month = null; ui.selected = null; render(); window.scrollTo(0, 0);
  }
});

document.addEventListener('click', e => { if (e.target.closest('#sheet [data-close]')) closeInfo(); });
document.addEventListener('click', e => {
  const b = e.target.closest('#sheet [data-info]'); if (b) openInfo(b.dataset.info, b.dataset.ja);
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeInfo(); });

// обновить «сегодня», если приложение долго висело в фоне
document.addEventListener('visibilitychange', () => { if (!document.hidden && ui.view === 'main') { ui.month = null; ui.selected = null; render(); } });

// миграция адреса, сохранённого прошлой версией (без 丁目/番)
if (S.place && S.place.ban === undefined) {
  const sb = splitBlock(S.place.area || '');
  Object.assign(S.place, { area: sb.base.replace(/\s/g, '').replace(/^(.{2,})\1/, '$1'), chome: sb.chome, ban: sb.ban, go: sb.go });
  relabel(S.place); save();
}

render();

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}
