/* Карта лагерей · Штаб лагерей
   Работает и как мини-приложение Telegram, и как обычная страница.
   Ники берутся из residents.json. Личных данных страница не собирает и никуда не отправляет. */
(function () {
  'use strict';

  /* ---------- Telegram ---------- */
  const tg = window.Telegram && window.Telegram.WebApp;
  const inTg = !!(tg && tg.initData);
  if (tg) {
    try {
      tg.ready();
      tg.expand();
      if (inTg) document.documentElement.classList.add('in-tg');
      applyTheme();
      tg.onEvent && tg.onEvent('themeChanged', applyTheme);
    } catch (e) { /* старый клиент Telegram: работаем как обычная страница */ }
  }
  function applyTheme() {
    if (!tg) return;
    const p = tg.themeParams || {};
    const root = document.documentElement.style;
    /* Карта задумана тёмной. В тёмной теме Telegram берём его цвета, в светлой оставляем свою ночь. */
    if (tg.colorScheme === 'dark') {
      if (p.bg_color) { root.setProperty('--bg', p.bg_color); root.setProperty('--outer', p.bg_color); }
      if (p.secondary_bg_color) root.setProperty('--panel', p.secondary_bg_color);
      if (p.text_color) root.setProperty('--ink', p.text_color);
      if (p.hint_color) root.setProperty('--mute', p.hint_color);
    }
    const bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#111315';
    try { tg.setHeaderColor && tg.setHeaderColor(bg); tg.setBackgroundColor && tg.setBackgroundColor(bg); } catch (e) {}
  }

  /* ---------- Постоянные данные ---------- */
  const DIST = [
    { k: 'СТ', n: 'Стена', pn: 'Дамба', what: 'ворота, вышки, караул', day: 1 },
    { k: 'МС', n: 'Мастерская', pn: 'Турбинный зал', what: 'постройки по заявкам', day: 2 },
    { k: 'ЛЗ', n: 'Лазарет', what: 'раненые и лекарства', day: 3 },
    { k: 'КС', n: 'Кухня и склад', what: 'еда, вода, патроны', day: 4 },
    { k: 'РЗ', n: 'Разведка', what: 'вылазки и рация', day: 5 }
  ];
  const DAYS = [
    { s: 'Пн', full: 'понедельник', acc: 'понедельник' }, { s: 'Вт', full: 'вторник', acc: 'вторник' },
    { s: 'Ср', full: 'среда', acc: 'среду' }, { s: 'Чт', full: 'четверг', acc: 'четверг' },
    { s: 'Пт', full: 'пятница', acc: 'пятницу' }, { s: 'Сб', full: 'суббота', acc: 'субботу' },
    { s: 'Вс', full: 'воскресенье', acc: 'воскресенье' }
  ];
  const EXTRA = {
    6: 'Смотр новеньких: все, кто пришёл за неделю, получают нашивки районов',
    7: 'Сводка мира и Битва лагерей: облёт всего лагеря и счёт'
  };
  const BOX = { СТ: [20, 14, 320, 62], МС: [20, 92, 155, 94], ЛЗ: [185, 92, 155, 94], КС: [20, 198, 155, 88], РЗ: [185, 198, 155, 88] };
  const MAX_SEATS = 10;

  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const pad = n => String(n).padStart(2, '0');
  const safeColor = c => (/^#[0-9a-f]{3,8}$/i.test(c || '') ? c : '#777777');
  const dutyDist = day => DIST.find(d => d.day === day);
  const todayIdx = (new Date().getDay() + 6) % 7 + 1; /* 1 = Пн … 7 = Вс */

  let CAMPS = {}, PEOPLE = {}, ALL = [];
  const st = { camp: 'N', dist: null, z: 1, day: todayIdx, me: null };
  const dname = (c, d) => (c === 'P' && d.pn ? d.pn : d.n);
  const addr = p => `${CAMPS[p.c].pre}-${p.d.k}-${p.z}-${pad(p.seat)}`;
  const zvCount = (c, k) => Math.max(1, Math.ceil(ALL.filter(p => p.c === c && p.d.k === k).length / MAX_SEATS));
  const plural = (n, a, b, c) => { const m = n % 10, h = n % 100; return m === 1 && h !== 11 ? a : (m >= 2 && m <= 4 && (h < 12 || h > 14) ? b : c); };

  /* ---------- Загрузка жителей ---------- */
  fetch('residents.json', { cache: 'no-cache' })
    .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(init)
    .catch(() => { $('sub').textContent = 'Не получилось загрузить жителей. Закрой карту и открой ещё раз.'; });

  function init(data) {
    for (const [k, c] of Object.entries(data.camps || {})) {
      CAMPS[k] = {
        name: String(c.name || k), pre: String(c.pre || k), col: safeColor(c.color), where: String(c.where || ''),
        count: Number.isFinite(c.count) ? c.count : null
      };
      CAMPS[k].total = CAMPS[k].count == null ? 'скоро' : `${CAMPS[k].count} ${plural(CAMPS[k].count, 'житель', 'жителя', 'жителей')}`;
    }
    PEOPLE = data.people || {};
    ALL = [];
    for (const c in CAMPS) for (const d of DIST) {
      /* Мест в районе сколько угодно: каждые 10 ников — новое звено (11-й = звено 2, место 01) */
      let i = 0;
      for (let nick of ((PEOPLE[c] || {})[d.k] || [])) {
        nick = String(nick).trim();
        if (!nick) continue;
        ALL.push({ nick, c, d, place: i + 1, z: Math.floor(i / MAX_SEATS) + 1, seat: i % MAX_SEATS + 1 });
        i++;
      }
    }
    const w = data.week || {};
    $('sub').textContent = `Неделя ${w.n || 1} · ${w.label || ''} · найди себя по нику`.replace(' ·  ·', ' ·');
    $('battleTitle').textContent = `Битва лагерей · жителей на ${data.updated || 'сегодня'}`;
    battle();

    const dd = dutyDist(todayIdx);
    st.dist = dd ? dd.k : 'СТ';
    draw();

    /* Ник из ссылки: t.me/<бот>/karta?startapp=Romzik или карта.html?nick=Romzik */
    let start = '';
    try { start = (tg && tg.initDataUnsafe && tg.initDataUnsafe.start_param) || new URLSearchParams(location.search).get('nick') || ''; } catch (e) {}
    try { start = decodeURIComponent(start); } catch (e) {}
    start = start.trim().toLowerCase();
    if (start) {
      /* В ссылке Telegram нельзя пробел, поэтому «Матвей_67» = «Матвей 67» */
      const exact = ALL.find(p => p.nick.toLowerCase() === start) ||
        ALL.find(p => p.nick.toLowerCase() === start.replace(/_/g, ' '));
      if (exact) { $('q').value = exact.nick; pick(exact); }
    }
  }

  function battle() {
    const vals = Object.values(CAMPS).map(c => c.count || 0), max = Math.max(1, ...vals);
    $('battle').innerHTML = Object.values(CAMPS).map(c => {
      const w = c.count ? Math.max(3, Math.round(c.count / max * 100)) : 2;
      return `<div class="row"><span>${esc(c.name)}</span><div class="bar"><i style="width:${w}%;background:${c.col}"></i></div><em style="color:${c.col}">${c.count == null ? 'скоро' : c.count}</em></div>`;
    }).join('');
  }

  /* ---------- Отрисовка ---------- */
  function week() {
    $('week').innerHTML = DAYS.map((d, i) => {
      const n = i + 1, dd = dutyDist(n);
      return `<button data-d="${n}" class="${n === st.day ? 'on' : ''}" aria-pressed="${n === st.day}"><b>${d.s}</b>${n === todayIdx ? 'сегодня' : (dd ? dd.k : (n === 6 ? 'смотр' : 'сводка'))}</button>`;
    }).join('');
    const dd = dutyDist(st.day), label = st.day === todayIdx ? 'Сегодня' : 'В ' + DAYS[st.day - 1].acc;
    $('duty').innerHTML = dd
      ? `${label} дежурит <b>${esc(dname(st.camp, dd))}</b>: этот район в серии, в сцене или в титрах.`
      : `${label}: <b>${esc(EXTRA[st.day])}</b>.`;
  }
  function tabs() {
    $('tabs').innerHTML = Object.entries(CAMPS).map(([k, c]) =>
      `<button data-c="${esc(k)}" aria-pressed="${k === st.camp}" style="border-color:${k === st.camp ? c.col : 'transparent'};${k === st.camp ? 'background:' + c.col + '22' : ''}">${esc(c.name)}<small>${esc(c.where)} · ${esc(c.total)}</small></button>`
    ).join('');
  }
  const countIn = (c, k) => ALL.filter(p => p.c === c && p.d.k === k).length;
  function map() { if (window.Iso) window.Iso.update(); }
  function panel() {
    const c = CAMPS[st.camp], d = DIST.find(x => x.k === (st.dist || 'СТ'));
    const nz = zvCount(st.camp, d.k), z = Math.min(Math.max(1, st.z || 1), nz);
    const list = ALL.filter(p => p.c === st.camp && p.d.k === d.k && p.z === z);
    const inDist = ALL.filter(p => p.c === st.camp && p.d.k === d.k).length;
    const listed = ALL.filter(p => p.c === st.camp).length;
    let seats = '', zv = '';
    if (nz > 1) {
      zv = '<div class="zvs">';
      for (let i = 1; i <= nz; i++) {
        const n = ALL.filter(p => p.c === st.camp && p.d.k === d.k && p.z === i).length, mine = st.me && st.me.c === st.camp && st.me.d.k === d.k && st.me.z === i;
        zv += `<button data-z="${i}" aria-pressed="${i === z}" class="${i === z ? 'on' : ''} ${mine ? 'mine' : ''}" style="${i === z ? 'border-color:' + c.col + ';background:' + c.col + '33' : ''}">Звено ${i}<small>${n}/${MAX_SEATS}</small></button>`;
      }
      zv += '</div>';
    }
    for (let i = 1; i <= MAX_SEATS; i++) {
      const p = list.find(x => x.seat === i), me = p && st.me === p;
      seats += p ? `<div class="seat ${me ? 'me' : ''}"><i>${pad(i)}</i>${esc(p.nick)}</div>` : `<div class="seat empty"><i>${pad(i)}</i>свободно</div>`;
    }
    const day = DAYS[d.day - 1], every = ['среда', 'пятница', 'суббота'].includes(day.full) ? 'каждую' : 'каждый';
    let note = '';
    if (c.count == null) note = `<p class="note">${esc(c.name)} откроется вместе с площадкой ${esc(c.where)}.</p>`;
    else if (c.count > listed) note = `<p class="note">На карте пока ${listed} из ${c.count}. Остальных добавим в следующих обновлениях.</p>`;
    $('panel').innerHTML = `<h3>${esc(dname(st.camp, d))}<span class="code" style="background:${c.col}">${esc(c.pre)}-${d.k} · ${day.s}</span></h3>
      <p class="what">${esc(d.what)} · в серии ${every} ${esc(day.acc)}</p>
      <p class="what">${inDist} ${plural(inDist, 'житель', 'жителя', 'жителей')} · ${nz} ${plural(nz, 'звено', 'звена', 'звеньев')}</p>${zv}
      <div class="zv" style="color:${c.col}">Звено ${z}</div><div class="seats">${seats}</div>${note}`;
  }
  function card() {
    const p = st.me;
    if (!p) { $('card').innerHTML = ''; return; }
    const c = CAMPS[p.c], day = DAYS[p.d.day - 1], mine = p.d.day === todayIdx;
    $('card').innerHTML = `<div class="pass" style="background:linear-gradient(135deg,${c.col},#1b1e21 140%)">
      <button class="x" id="close" aria-label="Закрыть карточку">×</button>
      <p class="t">Паспорт выжившего · ${esc(c.name)}</p>
      <div class="nick">${esc(p.nick)}</div>
      <dl><dt>Адрес</dt><dd>${esc(addr(p))}</dd><dt>Район</dt><dd>${esc(dname(p.c, p.d))}, звено ${p.z}, место ${pad(p.seat)}</dd><dt>Ранг</dt><dd>житель</dd></dl>
      <div class="big">${mine ? 'Сегодня твой день в серии' : 'Твой день в серии: ' + esc(day.full)}</div>
    </div>`;
    if (inTg && tg.HapticFeedback) { try { tg.HapticFeedback.notificationOccurred('success'); } catch (e) {} }
  }
  function hits() {
    const raw = $('q').value.trim(), q = raw.toLowerCase();
    if (!q) { $('hits').innerHTML = ''; return; }
    const f = ALL.filter(p => p.nick.toLowerCase().includes(q));
    if (!f.length) {
      $('hits').innerHTML = '';
      $('card').innerHTML = `<div class="miss">Ника «${esc(raw)}» пока нет на карте. Напиши ник и лагерь в комментариях под серией: попадёшь в район того дня, когда пришёл.</div>`;
      st.me = null; draw(false); return;
    }
    if (f.length === 1 && f[0].nick.toLowerCase() === q) { pick(f[0]); $('hits').innerHTML = ''; return; }
    $('hits').innerHTML = f.slice(0, 20).map(p => `<button data-h="${ALL.indexOf(p)}">${esc(p.nick)} · ${esc(addr(p))}</button>`).join('');
    if (st.me && !f.includes(st.me)) { st.me = null; card(); draw(false); }
  }
  function pick(p) { st.me = p; st.camp = p.c; st.dist = p.d.k; st.z = p.z; window.Iso && window.Iso.focus(p.d.k, p.z); card(); draw(false); }
  function draw(w = true) { if (w) week(); tabs(); map(); panel(); }

  /* ---------- События ---------- */
  $('week').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; st.day = +b.dataset.d; week(); map(); });
  $('tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; st.camp = b.dataset.c; st.dist = null; st.z = 1; window.Iso && window.Iso.overview(); week(); draw(false); });
  /* Объёмная карта (iso.js) зовёт сюда, когда нажали на район или на жителя */
  window.Iso && window.Iso.init({
    st, DIST, MAX_SEATS, dname, dutyDist,
    camps: () => CAMPS, all: () => ALL,
    onZone: (k, z) => { st.dist = k; st.z = z || 1; panel(); },
    onPerson: p => { $('q').value = p.nick; $('hits').innerHTML = ''; pick(p); }
  });
  $('hits').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; const p = ALL[+b.dataset.h]; $('q').value = p.nick; $('hits').innerHTML = ''; pick(p); });
  $('card').addEventListener('click', e => { if (e.target.id === 'close') { st.me = null; $('q').value = ''; card(); draw(false); } });
  $('q').addEventListener('input', hits);
  $('panel').addEventListener('click', e => { const b = e.target.closest('button[data-z]'); if (!b) return; st.z = +b.dataset.z; panel(); window.Iso && window.Iso.focus(st.dist || (dutyDist(st.day) || DIST[0]).k, st.z); });
})();
