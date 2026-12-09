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
  d.innerHTML = `<form method="dialog"><h1>${esc(title)}</h1>${note ? `<p class="dim">${esc(note)}</p>` : ''}${fields.map(f => {
    const v = f.value ?? '';
    const input = f.type === 'select'
      ? `<select name="${f.key}">${f.options.map(([k, l]) => `<option value="${esc(k)}" ${k == v ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`
      : f.type === 'area' ? `<textarea name="${f.key}">${esc(v)}</textarea>`
      : `<input name="${f.key}" type="${f.type || 'text'}" ${f.type === 'number' ? 'step="any" min="0" inputmode="decimal"' : ''} ${f.required ? 'required' : ''} value="${esc(v)}">`;
    return `<label>${esc(f.label)}</label>${input}`;
  }).join('')}<div class="btns"><button class="btn primary" value="save">Save</button>
  <button class="btn" type="button" id="cancel">Cancel</button>${onDelete ? '<button class="btn bad" type="button" id="del">Delete</button>' : ''}</div></form>`;
  d.querySelector('form').onsubmit = e => {
    e.preventDefault();
    const out = {};
    for (const f of fields) {
      const v = d.querySelector(`[name="${f.key}"]`).value;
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
const chips = (act, entries, on) => `<div class="chips">${entries.map(([k, l]) => `<button class="btn ${k === on ? 'on' : ''}" data-a="${act}" data-id="${esc(k)}">${esc(l)}</button>`).join('')}</div>`;

function stopRow(r, showStatus = true) {
  const s = r.s, moved = s.bookedFor && s.bookedFor !== iso(r.arrive);
  return `<button class="row" data-a="stop" data-id="${esc(s.id)}"><span class="grow">${esc(s.name)}
    <div class="dim">${fmt(r.arrive)} – ${fmt(r.leave)} · ${s.nights}n${s.km ? ` · ${s.km}km` : ''}</div>
    ${moved ? `<div class="bad dim">Dates moved. Booked for ${fmt(parse(s.bookedFor))}</div>` : ''}</span>
    ${showStatus ? `<span class="tag ${s.status}">${STATUS[s.status]}</span>` : ''}</button>`;
}

function today() {
  const r = route(), b = budget(), now = parse(iso(new Date()));
  const start = parse(D.start), end = r.at(-1)?.leave || start;
  const i = r.findIndex(x => x.arrive <= now && now < x.leave);
  let top;
  if (now < start) top = `<div class="card now"><div class="big green">${daysBetween(now, start)} days</div><div>until you hit the road on ${fmt(start, true)}</div></div>`;
  else if (i >= 0) top = `<div class="card now"><div class="dim">Day ${daysBetween(start, now) + 1} · you're at</div><div class="big green">${esc(r[i].s.name)}</div>
    <div>Night ${daysBetween(r[i].arrive, now) + 1} of ${r[i].s.nights}</div>${r[i].s.notes ? `<div class="dim">${esc(r[i].s.notes)}</div>` : ''}</div>`;
  else top = `<div class="card now"><div class="big green">You did it!</div><div>${b.km.toLocaleString('en-AU')} km planned, ${b.nights} nights.</div></div>`;
  const next = r.find(x => x.arrive > now && x.s.nights > 0);
  const toBook = r.filter(x => x.s.status === 'todo' && x.leave > now && daysBetween(now, x.arrive) <= 180);
  return top +
    (next ? `<h2>Next stop</h2><div class="card">${stopRow(next)}<div class="btns"><a class="btn" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(next.s.name.split('/')[0] + ', Australia')}">Directions</a></div></div>` : '') +
    `<h2>Money</h2><button class="card" style="width:100%" data-a="tab" data-id="money"><div class="big ${b.gap < 0 ? 'bad' : 'green'}">${money(Math.abs(b.gap))} ${b.gap < 0 ? 'short' : 'spare'}</div>
     <div class="dim">${money(b.have)} to your name · ${money(b.left)} still to pay</div></button>
     <button class="btn primary wide" data-a="spend">+ Log spend</button>
     <h2>Book now (next 6 months): ${toBook.length}</h2><div class="card">${toBook.slice(0, 6).map(x => stopRow(x, false)).join('') || '<span class="dim">All sorted.</span>'}
     ${toBook.length > 6 ? `<button class="row green" data-a="toBook">See all ${toBook.length}</button>` : ''}</div>`;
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
  return chips('routeFilter', [['ahead','Coming up'], ['todo','To book'], ['booked','Booked'], ['all','All']], routeFilter) +
    `<div class="btns" style="margin:0 0 6px"><button class="btn primary" data-a="stop">+ Add stop</button><button class="btn" data-a="start">Start date</button></div>` +
    (rows.length ? html + '</div>' : '<p class="dim">Nothing here.</p>');
}

function costRow(c) {
  return `<div class="row">${check(c.paid, 'payCost', c.id, 'Paid: ' + c.name)}<button class="grow" data-a="cost" data-id="${esc(c.id)}"><span class="${c.paid ? 'done' : ''}">${esc(c.name)}</span>
    ${c.note ? `<div class="dim">${esc(c.note.slice(0, 80))}</div>` : ''}</button><span class="amt">${money(c.cost)}${!c.paid && c.due !== c.cost ? `<div class="dim">${money(c.due)} left</div>` : ''}</span></div>`;
}
function moneyViewHtml() {
  const b = budget();
  let html = chips('moneyView', [['overview','Overview'], ['spent','Spent'], ['costs','Planned costs'], ['settings','Assumptions']], moneyView);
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
  return chips('listView', [['buy','To buy'], ['todo','To do'], ['hikes','Hikes'], ['pack','Packing']], listView) +
    chips('section', [['', 'All'], ...sections.map(s => [s, s])], section) +
    `<input type="search" id="q" placeholder="Search this list" value="${esc(query)}"><button class="btn primary wide" data-a="item">+ Add item</button><div id="items">${itemsHtml()}</div>`;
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
  return map + D.info.map(x => `<details class="card"><summary>${esc(x.title)}</summary><pre>${esc(x.body)}</pre><div class="btns"><button class="btn" data-a="info" data-id="${esc(x.id)}">Edit</button></div></details>`).join('') +
    `<button class="btn wide" data-a="info">+ Add a note</button><h2>Backup</h2><div class="card"><p class="dim">Everything lives only on this phone. Save a backup now and then, and keep it somewhere safe like Google Drive.</p>
    <div class="btns"><button class="btn primary" data-a="backup">Download backup</button><label class="btn" style="margin:0;color:var(--text)">Restore<input type="file" id="file" accept=".json,application/json" hidden></label></div></div>`;
}

function welcome() {
  return `<div class="card"><div class="big green">G'day!</div><p>Load your adventure file to get started. It stays on this phone and is never uploaded.</p>
    <label class="btn primary wide" style="color:#04130a;margin-top:12px">Choose my file<input type="file" id="file" accept=".json,application/json" hidden></label>
    <p class="dim">Then open the Chrome menu (⋮) and tap "Add to Home screen".</p></div>`;
}

function render() {
  const views = {today, money: moneyViewHtml, route: routeView, lists: listsView, info: infoView};
  $('#view').innerHTML = D ? views[tab]() : welcome();
  $('#nav').hidden = !D;
  $('#nav').style.display = D ? '' : 'none';
  $('#nav').innerHTML = [['today','Today'], ['money','Money'], ['route','Route'], ['lists','Lists'], ['info','Info']]
    .map(([k, l]) => `<button class="${k === tab ? 'on' : ''}" data-a="tab" data-id="${k}">${l}</button>`).join('');
}

/* ---------- events ---------- */
const actions = {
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
  render();
  document.querySelectorAll('details').forEach((d, i) => d.open = was === tab && open[i]);
  if (was === tab) window.scrollTo(0, y);
});
document.addEventListener('input', e => {
  if (e.target.id === 'q') { query = e.target.value; $('#items').innerHTML = itemsHtml(); }
});
document.addEventListener('change', async e => {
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
    navigator.storage?.persist?.();
  } catch (err) { alert("That file doesn't look like an adventure file."); }
});

render();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
