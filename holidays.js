'use strict';
/* Государственные праздники Японии (с 2020 г.), считаются алгоритмически.
   Название: [ru, en, ja]. Применимо для 1980–2099 (формула равноденствий). */

const HOL_CACHE = {};

function jpHolidays(year) {
  if (HOL_CACHE[year]) return HOL_CACHE[year];
  const map = {};
  const iso = (m, d) => `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const nthMon = (m, n) => { const first = new Date(year, m - 1, 1).getDay(); return 1 + ((8 - first) % 7) + (n - 1) * 7; };
  const eq = base => Math.floor(base + 0.242194 * (year - 1980)) - Math.floor((year - 1980) / 4);
  const add = (m, d, name) => { map[iso(m, d)] = name; };

  add(1, 1, ['Новый год', "New Year's Day", '元日']);
  add(1, nthMon(1, 2), ['День совершеннолетия', 'Coming of Age Day', '成人の日']);
  add(2, 11, ['День основания государства', 'National Foundation Day', '建国記念の日']);
  add(2, 23, ['День рождения императора', "Emperor's Birthday", '天皇誕生日']);
  add(3, eq(20.8431), ['День весеннего равноденствия', 'Vernal Equinox Day', '春分の日']);
  add(4, 29, ['День Сёва', 'Showa Day', '昭和の日']);
  add(5, 3, ['День Конституции', 'Constitution Memorial Day', '憲法記念日']);
  add(5, 4, ['День зелени', 'Greenery Day', 'みどりの日']);
  add(5, 5, ['День детей', "Children's Day", 'こどもの日']);
  add(7, nthMon(7, 3), ['День моря', 'Marine Day', '海の日']);
  add(8, 11, ['День гор', 'Mountain Day', '山の日']);
  add(9, nthMon(9, 3), ['День почитания старших', 'Respect for the Aged Day', '敬老の日']);
  add(9, eq(23.2488), ['День осеннего равноденствия', 'Autumnal Equinox Day', '秋分の日']);
  add(10, nthMon(10, 2), ['День спорта', 'Sports Day', 'スポーツの日']);
  add(11, 3, ['День культуры', 'Culture Day', '文化の日']);
  add(11, 23, ['День благодарности труду', 'Labor Thanksgiving Day', '勤労感謝の日']);

  const dt = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const key = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const base = Object.keys(map);

  // 振替休日: праздник в воскресенье переносится на ближайший день, не являющийся праздником
  base.forEach(k => {
    const d = dt(k);
    if (d.getDay() !== 0) return;
    let n = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
    while (map[key(n)]) n = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1);
    map[key(n)] = ['Перенос праздника', 'Substitute Holiday', '振替休日'];
  });

  // 国民の休日: будний день между двумя праздниками
  for (let m = 0; m < 12; m++) {
    const last = new Date(year, m + 1, 0).getDate();
    for (let n = 2; n < last; n++) {
      const d = new Date(year, m, n);
      if (map[key(d)] || d.getDay() === 0) continue;
      const prev = new Date(year, m, n - 1), next = new Date(year, m, n + 1);
      if (map[key(prev)] && map[key(next)]) map[key(d)] = ['Народный выходной', 'Citizens’ Holiday', '国民の休日'];
    }
  }
  return (HOL_CACHE[year] = map);
}

// Название праздника на нужном языке (0 — ru, 1 — en, 2 — ja) или null
function holidayName(d, langIdx) {
  const h = jpHolidays(d.getFullYear())[`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`];
  return h ? h[langIdx] : null;
}
