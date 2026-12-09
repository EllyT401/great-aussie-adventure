'use strict';
const KEY = 'gaa-data';
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = v => (v < 0 ? '-$' : '$') + Math.abs(Math.round(v)).toLocaleString('en-AU');
const sum = (a, f) => a.reduce((t, x) => t + (Number(f(x)) || 0), 0);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const iso = d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const parse = s => { const [y,m,d] = s.split('-').map(Number); return new Date(y, m-1, d, 12); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const daysBetween = (a, b) => Math.round((b - a) / 864e5);
const fmt = (d, year) => d.toLocaleDateString('en-AU', {day:'numeric', month:'short', ...(year && {year:'numeric'})});

const CATS = {camp:'Camping & stays', fuel:'Fuel', food:'Food & booze', attractions:'Tours & attractions', passes:'Passes & permits',
  equipment:'Equipment', upgrades:'Car upgrades', spares:'Spares & repairs', bills:'Home bills', incidentals:'Other / incidentals'};
const STATUS = {todo:'To book', booked:'Booked', paid:'Paid', free:'Free'};
const SETTINGS = {incidentals:'Incidentals buffer (%)', food:'Food per day ($)', booze:'Booze per month ($)', price:'Fuel price ($/L)',
  litres:'Tank size (L)', kmPerTank:'Km per tank', buffer:'Fuel buffer (%)'};

const NAV = [
  ['today', 'Today', 'sun'],
  ['route', 'Route', 'route'],
  ['money', 'Money', 'wallet'],
  ['lists', 'Lists', 'list'],
  ['info', 'Info', 'info']
];
const ICONS = {
  compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M19 5l-1.5 1.5m-11 11L5 19"/>',
  route: '<circle cx="6" cy="17" r="2"/><circle cx="18" cy="7" r="2"/><path d="M8 17h7a3 3 0 0 0 0-6H9a2 2 0 0 1 0-4h7"/>',
  wallet: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M21 10h-5a2 2 0 0 0 0 4h5"/>',
  list: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="m7 9 1 1 2-2m2 1h5m-5 6h5m-9 0h1"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v.1"/>',
  pin: '<path d="M19 10c0 5-7 10-7 10S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2"/>',
  arrow: '<path d="m9 6 6 6-6 6"/>',
  upload: '<path d="M12 16V4m-5 5 5-5 5 5M4 16v4h16v-4"/>'
};
const icon = name => '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICONS[name] + '</svg>';
const pageHeading = (title, description) => '<div class="page-heading"><h1 tabindex="-1" id="page-title">' + title + '</h1><p>' + description + '</p></div>';

let D = null, tab = 'today', moneyView = 'overview', listView = 'buy', section = '', query = '';
try { D = JSON.parse(localStorage.getItem(KEY)); } catch (e) { D = null; }

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(D)); }
  catch (e) { alert('Could not save on this phone. Download a backup from Info now.'); }
}
function commit() { save(); render(); }

/* ---------- calculations ---------- */
function route() {
  let day = parse(D.start);
  return D.stops.map(s => {
    const arrive = day;
    day = addDays(day, Number(s.nights) || 0);
    return {s, arrive, leave: day};
  });
}
const stopCost = s => (Number(s.rate) || 0) * (Number(s.nights) || 0);
const stopDue = s => s.status === 'paid' || s.status === 'free' ? 0 : (s.due ?? stopCost(s));

function budget() {
  const o = D.settings;
  const nights = sum(D.stops, s => s.nights), km = sum(D.stops, s => s.km);
  const loose = c => sum(D.spend.filter(x => x.cat === c && !x.ref), x => x.amount);
  const all = c => sum(D.spend.filter(x => x.cat === c), x => x.amount);
  const lines = {};
  const line = (c, total, due) => lines[c] = {total, left: Math.max(due - loose(c), 0), spent: all(c)};
  line('camp', sum(D.stops, stopCost), sum(D.stops, stopDue));
  const fuel = o.kmPerTank ? km / o.kmPerTank * o.litres * o.price * (1 + o.buffer / 100) : 0;
  line('fuel', fuel, fuel);
  const food = nights * o.food + nights / 30.5 * o.booze;
  line('food', food, food);
  for (const c of ['attractions','passes','equipment','upgrades','spares','bills']) {
    const items = D.costs.filter(x => x.group === c);
    line(c, sum(items, x => x.cost), sum(items, x => x.paid ? 0 : x.due));
  }
  const base = ['camp','passes','attractions','fuel','food'];
  const rate = o.incidentals / 100;
  line('incidentals', sum(base, c => lines[c].total) * rate, sum(base, c => lines[c].left) * rate);
  const funds = sum(D.funds, f => f.amount);
  const have = funds - sum(D.spend.filter(x => x.at > D.balancesAt), x => x.amount);
  const left = sum(Object.values(lines), l => l.left);
  return {lines, have, left, gap: have - left, total: sum(Object.values(lines), l => l.total), nights, km};
}

/* ---------- forms ---------- */
function form(title, fields, onSave, onDelete, note) {
  const d = $('#sheet');
  d.innerHTML = `<form method="dialog"><h2 id="sheet-title">${esc(title)}</h2>${note ? `<p class="dim">${esc(note)}</p>` : ''}${fields.map(f => {
    const v = f.value ?? '';
    const input = f.type === 'select'
      ? `<select id="field-${esc(f.key)}" name="${esc(f.key)}">${f.options.map(([k, l]) => `<option value="${esc(k)}" ${k == v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`
      : f.type === 'area' ? `<textarea id="field-${esc(f.key)}" name="${esc(f.key)}">${esc(v)}</textarea>`
      : `<input id="field-${esc(f.key)}" name="${esc(f.key)}" type="${f.type || 'text'}" ${f.type === 'number' ? 'step="any" min="0" inputmode="decimal"' : ''} ${f.required ? 'required' : ''} value="${esc(v)}">`;
    return `<label for="field-${esc(f.key)}">${esc(f.label)}</label>${input}`;
  }).join('')}<div class="btns"><button class="btn primary" value="save">Save</button>
  <button class="btn" type="button" id="cancel">Cancel</button>${onDelete ? '<button class="btn bad" type="button" id="del">Delete</button>' : ''}</div></form>`;
  d.querySelector('form').onsubmit = e => {
    e.preventDefault();
    const out = {};
    for (const f of fields) {
      const v = e.currentTarget.elements.namedItem(f.key).value;
      out[f.key] = f.type === 'number' ? Number(v) || 0 : v.trim();
    }
    d.close(); onSave(out); commit();
  };
  d.querySelector('#cancel').onclick = () => d.close();
  if (onDelete) d.querySelector('#del').onclick = () => { if (confirm('Delete this?')) { d.close(); onDelete(); commit(); } };
  d.showModal();
}
const f = (key, label, value, type, extra) => ({key, label, value, type, ...extra});

function logSpend(entry) {
  const x = entry || {date: iso(new Date()), cat: 'fuel'};
  form(entry ? 'Edit spend' : 'Log spend', [
    f('amount', 'Amount ($)', x.amount, 'number', {required: true}),
    f('cat', 'Category', x.cat, 'select', {options: Object.entries(CATS)}),
    f('note', 'Note', x.note), f('date', 'Date', x.date, 'date', {required: true})
  ], v => entry ? Object.assign(entry, v) : D.spend.push({id: uid(), at: Date.now(), ...v}),
  entry && (() => D.spend = D.spend.filter(y => y !== entry)));
}
function pay(ref, cat, name, amount, after) {
  form('Mark as paid', [f('amount', 'What did it actually cost you now? ($)', amount, 'number')], v => {
    after();
    if (v.amount > 0) D.spend.push({id: uid(), at: Date.now(), date: iso(new Date()), cat, note: name, amount: v.amount, ref});
  }, null, 'Enter 0 if this was already paid and is already out of your balances.');
}
const unlink = ref => D.spend = D.spend.filter(x => x.ref !== ref);

function editStop(id) {
  const i = D.stops.findIndex(s => s.id === id), s = D.stops[i];
  const x = s || {nights: 1, km: 0, rate: 0, status: 'todo'};
  const fields = [f('name', 'Place', x.name, 'text', {required: true}), f('nights', 'Nights', x.nights, 'number'),
    f('km', 'Km to get here', x.km, 'number'), f('rate', 'Cost per night ($)', x.rate, 'number'),
    f('status', 'Booking', x.status, 'select', {options: Object.entries(STATUS)}),
    f('booking', 'Booking details', x.booking), f('notes', 'Notes', x.notes, 'area')];
  if (!s) fields.push(f('after', 'Add after', D.stops.at(-1)?.id, 'select', {options: [['', 'The start'], ...D.stops.map(t => [t.id, t.name])]}));
  form(s ? 'Edit stop' : 'Add a stop', fields, v => {
    v.nights = Math.round(v.nights);
    const after = v.after; delete v.after;
    const t = s || {id: uid(), due: null};
    const was = t.status;
    if (s && (v.rate !== s.rate || v.nights !== s.nights)) t.due = null;
    Object.assign(t, v);
    if (!s) D.stops.splice(D.stops.findIndex(y => y.id === after) + 1, 0, t);
    if (was === 'paid' && t.status !== 'paid') unlink(t.id);
    if (['booked','paid'].includes(t.status) && !['booked','paid'].includes(was)) t.bookedFor = iso(route().find(r => r.s === t).arrive);
    if (!['booked','paid'].includes(t.status)) delete t.bookedFor;
    const moved = route().filter(r => r.s.bookedFor && r.s.bookedFor !== iso(r.arrive)).length;
    if (moved) setTimeout(() => alert(`Heads up: ${moved} booked stop(s) now have different dates. They're flagged on the Route tab.`));
  }, s && (() => D.stops.splice(i, 1)));
}
function editCost(id, group) {
  const c = D.costs.find(x => x.id === id), x = c || {group};
  const fields = [f('name', 'What', x.name, 'text', {required: true}), f('cost', 'Total cost ($)', x.cost, 'number'),
    f('group', 'Category', x.group, 'select', {options: [...Object.entries(CATS).filter(([k]) => !['camp','fuel','food','incidentals'].includes(k)), ['wishlist', 'Nice to have (not in budget)']]}),
    f('note', 'Note', x.note, 'area')];
  if (c && !c.paid) fields.splice(2, 0, f('due', 'Still to pay ($)', c.due, 'number'));
  form(c ? 'Edit' : 'Add', fields, v => {
    if (!c) D.costs.push({id: uid(), paid: false, ...v, due: v.cost});
    else { if (!c.paid && v.cost !== c.cost && v.due === c.due) v.due = v.cost; Object.assign(c, v); }
  }, c && (() => { D.costs = D.costs.filter(y => y !== c); }));
}
function editItem(id) {
  const items = D.lists[listView], it = items.find(x => x.id === id);
  const x = it || {section: section || items[0]?.section || ''};
  form(it ? 'Edit item' : 'Add item', [f('name', 'Item', x.name, 'text', {required: true}),
    f('section', 'Group', x.section, 'text', {required: true}), f('note', listView === 'todo' ? 'Where / note' : 'Note', x.note)],
    v => it ? Object.assign(it, v) : items.push({id: uid(), done: false, ...v}),
    it && (() => D.lists[listView] = items.filter(y => y !== it)));
}

/* ---------- views ---------- */
const check = (on, act, id, label) => `<button class="check ${on ? 'on' : ''}" data-a="${act}" data-id="${esc(id)}" role="checkbox" aria-checked="${!!on}" aria-label="${esc(label)}">${on ? '✓' : ''}</button>`;
const chips = (act, entries, on) => `<div class="chips">${entries.map(([k, l]) => `<button class="btn ${k === on ? 'on' : ''}" data-a="${act}" data-id="${esc(k)}" aria-pressed="${k === on}">${esc(l)}</button>`).join('')}</div>`;

function statusTag(status) {
  return `<span class="tag ${esc(status)}">${esc(STATUS[status])}</span>`;
}

function directions(s) {
  const destination = encodeURIComponent(s.name.split('/')[0] + ', Australia');
  return `<a class="btn" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${destination}">Get directions ${icon('arrow')}</a>`;
}

function stopDates({s, arrive, leave}) {
  const nights = Number(s.nights);
  const dates = nights ? `${fmt(arrive)} – ${fmt(leave)} · ${nights} ${nights === 1 ? 'night' : 'nights'}` : fmt(arrive);
  return dates + (s.km ? ` · ${Number(s.km).toLocaleString('en-AU')} km` : '');
}

function stopRow(r, showStatus = true) {
  const s = r.s, moved = s.bookedFor && s.bookedFor !== iso(r.arrive);
  return `<button class="row stop-row" data-a="stop" data-id="${esc(s.id)}">
    <span class="stop-marker">${icon('pin')}</span><span class="grow"><strong>${esc(s.name)}</strong>
    <span class="dim stop-dates">${stopDates(r)}</span>
    ${moved ? `<span class="bad dim date-alert">Date changed • booked for ${fmt(parse(s.bookedFor))}</span>` : ''}</span>
    ${showStatus ? statusTag(s.status) : ''}${icon('arrow')}</button>`;
}

/* ---------- journey map ---------- */
const pinned = s => Number.isFinite(s.lat) && Number.isFinite(s.lng);
const mapX = s => (s.lng - 112) * 8.99, mapY = s => (-9 - s.lat) * 10;

function journeyMap(r, now) {
  const total = sum(r, x => x.s.km);
  const reached = r.filter(x => x.arrive <= now);
  const done = sum(reached, x => x.s.km);
  const pins = r.filter(x => pinned(x.s));
  let ahead = '', behind = '';
  pins.slice(1).forEach((x, i) => {
    const a = pins[i].s, b = x.s;
    // A long hop with no driving distance is a flight, so no line is drawn.
    if (!Number(b.km) && Math.hypot(mapX(b) - mapX(a), mapY(b) - mapY(a)) > 30) return;
    const leg = `M${mapX(a).toFixed(1)} ${mapY(a).toFixed(1)}L${mapX(b).toFixed(1)} ${mapY(b).toFixed(1)}`;
    if (x.arrive <= now) behind += leg; else ahead += leg;
  });
  const here = reached.filter(x => pinned(x.s)).at(-1);
  const current = r.find(x => x.arrive <= now && now < x.leave);
  const km = v => Math.round(v).toLocaleString('en-AU');
  return `<section aria-labelledby="journey-heading"><h2 id="journey-heading">Your journey so far</h2><div class="card">
    <p class="big green">${km(done)} km</p><p class="dim">of ${km(total)} km · ${km(total - done)} km to go · ${reached.length} of ${r.length} stops reached</p>
    <div class="bar"><i style="width:${total ? Math.min(100, done / total * 100) : 0}%"></i></div>
    ${pins.length ? `<svg class="journey" viewBox="0 0 382 355" role="img" aria-label="Map of Australia: ${km(done)} of ${km(total)} km travelled">
      <path class="land" d="${AU_OUTLINE}"/><path class="ahead" d="${ahead}"/><path class="behind" d="${behind}"/>
      ${pins.map(x => `<circle class="${x.arrive <= now ? 'visited' : 'unvisited'}" cx="${mapX(x.s).toFixed(1)}" cy="${mapY(x.s).toFixed(1)}" r="1.8"><title>${esc(x.s.name)}</title></circle>`).join('')}
      ${here ? `<circle class="halo" cx="${mapX(here.s).toFixed(1)}" cy="${mapY(here.s).toFixed(1)}" r="9"/><circle class="here" cx="${mapX(here.s).toFixed(1)}" cy="${mapY(here.s).toFixed(1)}" r="4.5"/>` : ''}
    </svg><p class="dim">Fills in on the date you're due at each stop. Pins are approximate and lines are straight, not roads.</p>
    ${current ? `<div class="btns"><button class="btn" data-a="pinHere" data-id="${esc(current.s.id)}">${pinned(current.s) ? 'Move' : 'Add'} this stop's pin to where I am</button></div>` : ''}`
    : `<p class="dim">Your trip doesn't have map pins yet. Choose your newest trip file to add them. Nothing else changes.</p>
    <div class="btns"><button class="btn primary" data-a="choosePins">Add map pins</button><input type="file" id="pins" accept=".json,application/json" hidden></div>`}
  </div></section>`;
}

// Copies only the pin locations from a trip file onto matching stops.
async function addPins(file) {
  const data = JSON.parse(await file.text());
  const found = new Map(data.stops.filter(pinned).map(s => [s.id + '|' + s.name, s]));
  let n = 0;
  for (const s of D.stops) {
    const p = found.get(s.id + '|' + s.name);
    if (p) { s.lat = p.lat; s.lng = p.lng; n++; }
  }
  if (!n) throw new Error('no pins');
  commit();
}

function today() {
  const r = route(), b = budget(), now = parse(iso(new Date()));
  const start = parse(D.start);
  const current = r.find(x => x.arrive <= now && now < x.leave);
  const next = r.find(x => x.arrive > now || (!current && x.arrive.getTime() === now.getTime()));
  const toBook = r.filter(x => x.s.status === 'todo' && x.leave >= now && daysBetween(now, x.arrive) <= 180);
  const days = daysBetween(now, start);
  let tripStatus = `Trip complete • ${b.km.toLocaleString('en-AU')} km planned`;
  if (!r.length) tripStatus = 'Add your first stop to start planning.';
  else if (days > 0) tripStatus = `${days} ${days === 1 ? 'day' : 'days'} to go • Departs ${fmt(start, true)}`;
  else if (current) tripStatus = `On the road • Day ${daysBetween(start, now) + 1} of ${b.nights}`;
  else if (r.some(x => x.arrive >= now)) tripStatus = 'On the road';

  return `<section class="trip-hero">
    <div class="trip-hero-copy"><p class="eyebrow">${icon('compass')} AUSTRALIAN ROAD TRIP</p>
      <h1 id="page-title" tabindex="-1">Great Aussie<br>Adventure</h1>
      <p class="trip-status">${tripStatus}</p>
      <button class="btn hero-btn" data-a="tab" data-id="route">View itinerary ${icon('arrow')}</button>
    </div><div class="terrain" aria-hidden="true"></div>
  </section>
  ${r.length ? journeyMap(r, now) : ''}
  <div class="dashboard">
    <div class="dashboard-main">
      ${current ? `<section aria-labelledby="current-heading"><h2 id="current-heading">Current stop</h2><div class="card stop-card">
        ${stopRow(current)}${current.s.notes ? `<p class="current-note">${esc(current.s.notes)}</p>` : ''}
        <div class="btns">${directions(current.s)}</div></div></section>` : ''}
      <section aria-labelledby="next-heading"><h2 id="next-heading">Next stop</h2>
        <div class="card stop-card">${next ? `${stopRow(next)}<div class="btns">${directions(next.s)}</div>`
        : r.length ? '<p class="dim">There are no further stops on the itinerary.</p>'
        : '<p class="dim">Your itinerary is empty.</p><div class="btns"><button class="btn primary" data-a="stop">+ Add a stop</button></div>'}</div></section>
    </div>
    <section class="dashboard-bookings" aria-labelledby="bookings-heading">
      <h2 id="bookings-heading">Bookings to make <span class="count">${toBook.length}</span></h2>
      <div class="card booking-card"><p class="dim">Stops in the next 6 months</p>
      ${toBook.slice(0, 4).map(x => stopRow(x, false)).join('') || '<p>No stops to book in this window.</p>'}
      ${toBook.length ? `<button class="row link-row" data-a="toBook">See all stops to book ${icon('arrow')}</button>` : ''}</div>
    </section>
    <section class="dashboard-budget" aria-labelledby="budget-heading"><h2 id="budget-heading">Trip budget</h2>
      <div class="card budget-card"><p class="dim">After planned expenses</p><p class="big ${b.gap < 0 ? 'bad' : 'green'}">${money(Math.abs(b.gap))} ${b.gap < 0 ? 'short' : 'spare'}</p>
      <dl class="budget-summary"><div><dt>Available</dt><dd>${money(b.have)}</dd></div><div><dt>Still to pay</dt><dd>${money(b.left)}</dd></div></dl>
      <div class="btns"><button class="btn primary" data-a="spend">+ Log spend</button><button class="btn" data-a="tab" data-id="money">Budget details</button></div></div>
    </section>
  </div>`;
}

let routeFilter = 'ahead';
function routeView() {
  const now = parse(iso(new Date()));
  const rows = route().filter(x => routeFilter === 'all' || (routeFilter === 'ahead' ? x.leave >= now : routeFilter === 'todo' ? x.s.status === 'todo' && x.leave >= now : ['booked','paid'].includes(x.s.status)));
  let month = '', html = '';
  for (const x of rows) {
    const m = x.arrive.toLocaleDateString('en-AU', {month: 'long', year: 'numeric'});
    if (m !== month) { html += `${month ? '</div>' : ''}<h2>${m}</h2><div class="card">`; month = m; }
    html += stopRow(x);
  }
  return pageHeading('Itinerary', `${D.stops.length} ${D.stops.length === 1 ? 'stop' : 'stops'} · Starts ${fmt(parse(D.start), true)}`) + chips('routeFilter', [['ahead','Coming up'], ['todo','To book'], ['booked','Booked'], ['all','All']], routeFilter) +
    `<div class="btns" style="margin:0 0 6px"><button class="btn primary" data-a="stop">+ Add stop</button><button class="btn" data-a="start">Start date</button></div>` +
    (rows.length ? html + '</div>' : '<div class="card"><p class="dim">No stops match this filter.</p></div>');
}

function costRow(c) {
  return `<div class="row">${check(c.paid, 'payCost', c.id, 'Paid: ' + c.name)}<button class="grow" data-a="cost" data-id="${esc(c.id)}"><span class="${c.paid ? 'done' : ''}">${esc(c.name)}</span>
    ${c.note ? `<div class="dim">${esc(c.note.slice(0, 80))}</div>` : ''}</button><span class="amt">${money(c.cost)}${!c.paid && c.due !== c.cost ? `<div class="dim">${money(c.due)} left</div>` : ''}</span></div>`;
}
function moneyViewHtml() {
  const b = budget();
  let html = pageHeading('Trip budget', 'Plan costs, check your balance and log spending.') + chips('moneyView', [['overview','Overview'], ['spent','Spent'], ['costs','Planned costs'], ['settings','Assumptions']], moneyView);
  if (moneyView === 'overview') {
    html += `<div class="card"><div class="big ${b.gap < 0 ? 'bad' : 'green'}">${money(Math.abs(b.gap))} ${b.gap < 0 ? 'short' : 'spare'}</div>
      <div class="row"><span class="grow">Money you have</span><b>${money(b.have)}</b></div>
      <div class="row"><span class="grow">Still to pay</span><b>${money(b.left)}</b></div>
      <div class="row"><span class="grow dim">Whole trip plan</span><span class="dim">${money(b.total)}</span></div></div>
      <button class="btn primary wide" data-a="spend">+ Log spend</button>
      <h2>Still to pay, by category</h2><div class="card">${Object.entries(b.lines).map(([k, l]) => `<div class="row"><div class="grow">${CATS[k]}
        <div class="dim">Plan ${money(l.total)}${l.spent ? ` · logged ${money(l.spent)}` : ''}</div>
        <div class="bar"><i style="width:${l.total ? Math.max(0, Math.min(100, (1 - l.left / l.total) * 100)) : 0}%"></i></div></div><b class="amt">${money(l.left)}</b></div>`).join('')}</div>
      <h2>Savings & income</h2><div class="card">${D.funds.map(x => `<div class="row"><span class="grow">${esc(x.name)}</span><span>${money(x.amount)}</span></div>`).join('')}
      <div class="btns"><button class="btn" data-a="funds">Update balances</button><button class="btn" data-a="fund">+ Add source</button></div></div>`;
  } else if (moneyView === 'spent') {
    const list = [...D.spend].sort((a, c) => c.date.localeCompare(a.date) || c.at - a.at);
    html += `<button class="btn primary wide" data-a="spend">+ Log spend</button><div class="card">${list.map(x => `<button class="row" data-a="spend" data-id="${esc(x.id)}">
      <span class="grow">${esc(x.note || CATS[x.cat])}<div class="dim">${fmt(parse(x.date))} · ${CATS[x.cat] || ''}</div></span><b>${money(x.amount)}</b></button>`).join('') || '<span class="dim">Nothing logged yet.</span>'}</div>`;
  } else if (moneyView === 'costs') {
    for (const g of ['attractions','passes','equipment','upgrades','spares','bills','wishlist']) {
      const items = D.costs.filter(x => x.group === g);
      html += `<h2>${g === 'wishlist' ? 'Nice to have (not in budget)' : CATS[g]}</h2><div class="card">${items.map(costRow).join('')}
        <button class="row green" data-a="newCost" data-id="${g}">+ Add</button></div>`;
    }
  } else {
    html += `<div class="card">${Object.entries(SETTINGS).map(([k, l]) => `<div class="row"><span class="grow">${l}</span><b>${esc(D.settings[k])}</b></div>`).join('')}
      <div class="btns"><button class="btn" data-a="settings">Edit</button></div></div>
      <p class="dim">Route: ${b.km.toLocaleString('en-AU')} km over ${b.nights} nights. Fuel, food and booze are worked out from these. The incidentals buffer applies to stays, passes, tours, fuel and food.</p>`;
  }
  return html;
}

function listsView() {
  const items = D.lists[listView];
  const sections = [...new Set(items.map(x => x.section))];
  if (section && !sections.includes(section)) section = '';
  return pageHeading('Checklists', 'Keep track of what to buy, do and pack.') + chips('listView', [['buy','To buy'], ['todo','To do'], ['hikes','Hikes'], ['pack','Packing']], listView) +
    chips('section', [['', 'All'], ...sections.map(s => [s, s])], section) +
    `<input type="search" id="q" aria-label="Search this list" placeholder="Search this list" value="${esc(query)}"><button class="btn primary wide" data-a="item">+ Add item</button><div id="items">${itemsHtml()}</div>`;
}
function itemsHtml() {
  const q = query.toLowerCase();
  const items = D.lists[listView].filter(x => (!section || x.section === section) && (x.name + ' ' + x.note).toLowerCase().includes(q));
  let html = '';
  if (listView === 'buy' && !q && !section) {
    const gear = D.costs.filter(c => ['equipment','upgrades','spares'].includes(c.group) && !c.paid);
    html += `<details class="card"><summary>Big gear still to buy (${gear.length})</summary>${gear.map(costRow).join('')}</details>`;
  }
  for (const s of [...new Set(items.map(x => x.section))]) {
    const group = items.filter(x => x.section === s).sort((a, b) => a.done - b.done);
    const all = D.lists[listView].filter(x => x.section === s);
    html += `<h2>${esc(s)} · ${all.filter(x => x.done).length}/${all.length}</h2><div class="card">${group.map(x => `<div class="row">${check(x.done, 'tick', x.id, x.name)}
      <button class="grow" data-a="item" data-id="${esc(x.id)}"><span class="${x.done ? 'done' : ''}">${esc(x.name)}</span>${x.note ? `<div class="dim">${esc(x.note)}</div>` : ''}</button></div>`).join('')}</div>`;
  }
  return html || '<p class="dim">Nothing here.</p>';
}

function infoView() {
  const map = /^https:\/\//.test(D.map) ? `<a class="btn primary wide" target="_blank" rel="noopener" href="${esc(D.map)}">Open my route map</a>` : '';
  return pageHeading('Trip info', 'Keep your route map, notes and backup handy.') + map + D.info.map(x => `<details class="card"><summary>${esc(x.title)}</summary><pre>${esc(x.body)}</pre><div class="btns"><button class="btn" data-a="info" data-id="${esc(x.id)}">Edit</button></div></details>`).join('') +
    `<button class="btn wide" data-a="info">+ Add a note</button><h2>Backup</h2><div class="card"><p class="dim">Everything lives only on this phone. Save a backup now and then, and keep it somewhere safe like Google Drive.</p>
    <div class="btns"><button class="btn primary" data-a="backup">Download backup</button><button class="btn" data-a="chooseFile">Restore backup</button><input type="file" id="file" accept=".json,application/json" hidden></div></div>`;
}

function welcome() {
  return `<div class="welcome-layout">
    <section class="trip-hero welcome-hero"><div class="trip-hero-copy">
      <p class="eyebrow">${icon('compass')} AUSTRALIAN ROAD TRIP</p>
      <h1 id="page-title" tabindex="-1">Great Aussie<br>Adventure</h1>
      <p class="trip-status">Your itinerary, budget and checklists in one place.</p>
      </div><div class="terrain" aria-hidden="true"></div></section>
    <section class="card import-card" aria-labelledby="import-title">
      <span class="import-icon">${icon('upload')}</span>
      <h2 id="import-title">Load your trip</h2>
      <p>Choose your Great Aussie Adventure file to open your route, bookings and lists.</p>
      <button class="btn primary wide" data-a="chooseFile">Choose trip file</button>
      <input type="file" id="file" accept=".json,application/json" hidden>
      <p class="dim">Your trip stays on this device.</p>
    </section>
  </div>`;
}

function render() {
  const views = {today, money: moneyViewHtml, route: routeView, lists: listsView, info: infoView};
  $('#view').innerHTML = D ? views[tab]() : welcome();
  $('#nav').hidden = !D;
  $('#shell').classList.toggle('is-loaded', !!D);
  $('#nav').innerHTML = NAV.map(([k, label, symbol]) =>
    `<button class="${k === tab ? 'on' : ''}" data-a="tab" data-id="${k}" ${k === tab ? 'aria-current="page"' : ''}>${icon(symbol)}<span>${label}</span></button>`
  ).join('');
}

/* ---------- events ---------- */
const actions = {
  chooseFile: () => $('#file').click(),
  choosePins: () => $('#pins').click(),
  pinHere: id => {
    if (!navigator.geolocation) return alert("This device can't share its location.");
    navigator.geolocation.getCurrentPosition(({coords}) => {
      const s = D.stops.find(x => x.id === id);
      if (!s) return;
      s.lat = Math.round(coords.latitude * 100) / 100; s.lng = Math.round(coords.longitude * 100) / 100;
      commit();
    }, () => alert("Couldn't get your location. Check location is allowed for this app."), {timeout: 20000});
  },
  tab: id => { tab = id; window.scrollTo(0, 0); },
  moneyView: id => moneyView = id,
  listView: id => { listView = id; section = ''; query = ''; },
  section: id => section = id,
  routeFilter: id => routeFilter = id,
  toBook: () => { tab = 'route'; routeFilter = 'todo'; window.scrollTo(0, 0); },
  tick: id => { const x = D.lists[listView].find(y => y.id === id); x.done = !x.done; save(); },
  payCost: id => {
    const c = D.costs.find(x => x.id === id);
    if (c.paid) { if (confirm('Mark as not paid? Any spend logged by this tick is removed.')) { c.paid = false; c.due = c.due || c.cost; unlink(c.id); save(); } }
    else pay(c.id, c.group === 'wishlist' ? 'upgrades' : c.group, c.name, c.due, () => c.paid = true);
  },
  spend: id => logSpend(D.spend.find(x => x.id === id)),
  stop: id => editStop(id),
  cost: id => editCost(id),
  newCost: id => editCost(null, id),
  item: id => editItem(id),
  start: () => form('Start date', [f('start', 'First day of the trip', D.start, 'date', {required: true})], v => D.start = v.start, null, 'Every stop date moves with it.'),
  settings: () => form('Assumptions', Object.entries(SETTINGS).map(([k, l]) => f(k, l, D.settings[k], 'number')), v => Object.assign(D.settings, v)),
  funds: () => form('Update balances', D.funds.map(x => f(x.id, x.name + ' ($)', x.amount, 'number')), v => {
    D.funds.forEach(x => x.amount = v[x.id]); D.balancesAt = Date.now();
  }, null, "Enter what you have as of today. Spending you've already logged counts as already taken out."),
  fund: () => form('Add money source', [f('name', 'Name', '', 'text', {required: true}), f('amount', 'Amount ($)', '', 'number')], v => D.funds.push({id: uid(), ...v})),
  info: id => {
    const x = D.info.find(y => y.id === id);
    form(x ? 'Edit note' : 'Add a note', [f('title', 'Title', x?.title, 'text', {required: true}), f('body', 'Details', x?.body, 'area')],
      v => x ? Object.assign(x, v) : D.info.push({id: uid(), ...v}), x && (() => D.info = D.info.filter(y => y !== x)));
  },
  backup: () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(D)], {type: 'application/json'}));
    a.download = `adventure-backup-${iso(new Date())}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-a]');
  if (!el) return;
  const open = [...document.querySelectorAll('details')].map(d => d.open);
  const y = window.scrollY, was = tab;
  actions[el.dataset.a](el.dataset.id);
  if ($('#sheet').open || ['chooseFile', 'choosePins'].includes(el.dataset.a)) return;
  render();
  if (was !== tab) $('#page-title')?.focus({preventScroll: true});
  else document.querySelector(`[data-a="${el.dataset.a}"]${el.hasAttribute('data-id') ? `[data-id="${CSS.escape(el.dataset.id)}"]` : ''}`)?.focus({preventScroll: true});
  document.querySelectorAll('details').forEach((d, i) => d.open = was === tab && open[i]);
  if (was === tab) window.scrollTo(0, y);
});
document.addEventListener('input', e => {
  if (e.target.id === 'q') { query = e.target.value; $('#items').innerHTML = itemsHtml(); }
});
document.addEventListener('change', async e => {
  if (e.target.id === 'pins' && e.target.files[0]) {
    try { await addPins(e.target.files[0]); }
    catch (err) { alert('No matching map pins found in that file.'); }
    return;
  }
  if (e.target.id !== 'file' || !e.target.files[0]) return;
  try {
    const data = JSON.parse(await e.target.files[0].text());
    const ok = data.app === 'gaa' && ['stops','costs','funds','spend','info'].every(k => Array.isArray(data[k])) &&
      data.settings && ['buy','todo','hikes','pack'].every(k => Array.isArray(data.lists?.[k])) &&
      data.stops.every(s => s.status in STATUS);
    if (!ok) throw new Error('wrong file');
    if (D && !confirm('Replace everything on this phone with this file?')) return;
    D = data; tab = 'today';
    commit();
    $('#page-title')?.focus({preventScroll: true});
    navigator.storage?.persist?.();
  } catch (err) { alert("That file doesn't look like an adventure file."); }
  finally { e.target.value = ''; }
});

render();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.warn);
