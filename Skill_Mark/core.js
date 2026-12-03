const GAS_URL = 'https://script.google.com/macros/s/AKfycbz3cEWojDRihpGj1YteTHTWPM6vd4UQ6DwPF8UvBd8kDaWrkXSyGVm47R2XJeU536rnTg/exec';
const $ = (s, r = document) => r.querySelector(s);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const me = () => JSON.parse(localStorage.user || 'null');
const cache = {};

async function api(action, p = {}) {
  const r = await fetch(GAS_URL, { method: 'POST', body: JSON.stringify({ action, token: localStorage.token, ...p }) });
  const j = await r.json();
  if (j.error) { if (j.error === 'auth') logout(); throw Error(j.error); }
  return j;
}
const load = async (n, force) => (!cache[n] || force) ? (cache[n] = (await api('list', { sheet: n })).rows) : cache[n];
const save = async (n, rows) => { await api('save', { sheet: n, rows }); delete cache[n]; };
const del = async (n, id) => { await api('delete', { sheet: n, id }); delete cache[n]; };
const logout = () => { localStorage.clear(); location = 'index.html'; };
function toast(m) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = m; document.body.append(t); setTimeout(() => t.remove(), 2600); }
function theme() { document.documentElement.dataset.theme = localStorage.theme || (matchMedia('(prefers-color-scheme:dark)').matches ? 'dark' : 'light'); }
function toggleTheme() { localStorage.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; theme(); }
theme();

/* ---------- scoring ---------- */
const optList = r => String(r.options || '').split(',').filter(Boolean).map(x => { const [l, s] = x.split(':'); return { l: l.trim(), s: +s || 0 }; });
const maxOf = r => r.type === 'marks' ? +r.max || 0 : r.type === 'rating' ? +r.max || 5 : r.type === 'option' ? Math.max(0, ...optList(r).map(o => o.s)) : 0;
function score(r, v) {
  if (v === '' || v == null) return 0;
  if (r.type === 'marks') return +v || 0;
  if (r.type === 'rating') return (+v / 5) * (+r.max || 5);
  if (r.type === 'option') return +String(v).split(':').pop() || 0;
  return 0;
}
const studs = (S, mp) => S.filter(s => (mp.department === 'All' || s.department === mp.department) && s.year == mp.year && s.section == mp.section)
  .sort((a, b) => a.rollNo.localeCompare(b.rollNo, undefined, { numeric: true }));
const csv = (name, rows) => {
  const t = rows.map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + t], { type: 'text/csv' })); a.download = name; a.click();
};

/* ---------- guard + shell ---------- */
function guard(role) {
  const u = me();
  if (!u || !localStorage.token || (role !== 'faculty' && u.role !== role)) location = 'index.html';
}
function shell(tabs) {
  const u = me(), ids = Object.keys(tabs);
  const link = i => `<a data-t="${i}"><i>${tabs[i].i}</i><span>${tabs[i].l}</span></a>`;
  const back = u.role !== 'faculty' ? (location.pathname.includes('faculty') ? `<a class="btn ghost" href="${u.role}.html">Back to ${u.role}</a>` : `<a class="btn ghost" href="faculty.html">Faculty mode</a>`) : '';
  document.body.innerHTML = `<aside class="side"><div class="brand">◆ SkillMark</div>${ids.map(link).join('')}<div class="sp"></div><a onclick="logout()"><i>⎋</i><span>Logout</span></a></aside>
  <main><header><b id="ttl"></b><span class="who">${u.name}</span>${back}<button class="ic" onclick="toggleTheme()" title="Theme">🌓</button><button class="ic" onclick="logout()">⎋</button></header><section id="v"></section></main>
  <nav class="bot">${ids.map(link).join('')}</nav>`;
  document.body.onclick = e => { const a = e.target.closest('[data-t]'); if (a) go(a.dataset.t); };
  async function go(id) {
    document.querySelectorAll('[data-t]').forEach(a => a.classList.toggle('on', a.dataset.t === id));
    $('#ttl').textContent = tabs[id].l; location.hash = id;
    const v = $('#v'); v.innerHTML = '<div class="load"></div>';
    try { await tabs[id].r(v); } catch (e) { v.innerHTML = `<div class="card">⚠ ${e.message}</div>`; }
  }
  go(tabs[location.hash.slice(1)] ? location.hash.slice(1) : ids[0]);
}

/* ---------- generic CRUD with CSV template/upload ---------- */
async function crud(el, sheet, cols, o = {}) {
  const all = await load(sheet, true), rows = o.filter ? all.filter(o.filter) : all, O = {};
  for (const c of cols) if (c.o) O[c.k] = typeof c.o === 'function' ? await c.o() : c.o;
  const show = (r, c) => c.t === 'password' ? '••••' : O[c.k] ? (O[c.k].find(x => x.v == r[c.k]) || { l: r[c.k] }).l : r[c.k];
  el.innerHTML = `<div class="bar"><input id="q" placeholder="Search…"><button class="btn" id="add">＋ Add</button><button class="btn ghost" id="tpl">Template</button><label class="btn ghost">Upload CSV<input type="file" id="up" accept=".csv" hidden></label></div>
  <div class="tw"><table><thead><tr>${cols.map(c => `<th>${c.l}</th>`).join('')}<th></th></tr></thead><tbody></tbody></table></div>`;
  const draw = () => {
    const q = $('#q', el).value.toLowerCase();
    $('tbody', el).innerHTML = rows.filter(r => JSON.stringify(Object.values(r)).toLowerCase().includes(q)).map(r =>
      `<tr>${cols.map(c => `<td>${show(r, c)}</td>`).join('')}<td><button class="ic" data-e="${r.id}">✏️</button> <button class="ic" data-d="${r.id}">🗑</button></td></tr>`).join('') || `<tr><td colspan="9">Nothing here yet. Tap Add to create the first entry.</td></tr>`;
  };
  const refresh = () => crud(el, sheet, cols, o);
  const form = r => {
    const d = document.createElement('dialog');
    d.innerHTML = `<h3>${r ? 'Edit' : 'Add'}</h3>${cols.map(c => `<label>${c.l}${O[c.k] ? `<select name="${c.k}">${O[c.k].map(x => `<option value="${x.v}" ${r && r[c.k] == x.v ? 'selected' : ''}>${x.l}</option>`).join('')}</select>` : `<input name="${c.k}" type="${c.t || 'text'}" value="${r ? r[c.k] : ''}">`}</label>`).join('')}
    <div class="bar"><button class="btn" id="ok">Save</button><button class="btn ghost" id="no">Cancel</button></div>`;
    document.body.append(d); d.showModal();
    $('#no', d).onclick = () => d.remove();
    $('#ok', d).onclick = async () => {
      const v = {}; d.querySelectorAll('[name]').forEach(i => v[i.name] = i.value.trim());
      const row = { ...(o.def || {}), ...(r || {}), ...v, id: r ? r.id : uid() }; if (o.pre) o.pre(row, r); await save(sheet, [row]); d.remove(); toast('Saved'); refresh();
    };
  };
  $('#q', el).oninput = draw; $('#add', el).onclick = () => form();
  $('tbody', el).onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.e) form(rows.find(r => r.id === b.dataset.e));
    if (b.dataset.d && confirm('Delete this entry?')) { await del(sheet, b.dataset.d); toast('Deleted'); refresh(); }
  };
  $('#tpl', el).onclick = () => csv(sheet + '_template.csv', [cols.map(c => c.k)]);
  $('#up', el).onchange = async e => {
    const t = await e.target.files[0].text(), L = t.replace(/^\ufeff/, '').split(/\r?\n/).filter(Boolean).map(l => l.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map(x => x.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"')));
    const h = L.shift(), out = L.map(r => ({ ...(o.def || {}), ...Object.fromEntries(h.map((k, i) => [k.trim(), (r[i] || '').trim()])), id: uid() }));
    if (o.pre) out.forEach(x => o.pre(x));
    if (!out.length) return toast('File has no rows');
    await save(sheet, out); toast(out.length + ' rows imported'); refresh();
  };
  draw();
}

/* ---------- shared column sets ---------- */
const users = async () => (await load('Users')).filter(u => u.role !== 'faculty').map(u => ({ v: u.email, l: u.name }));
const allUsers = async () => (await load('Users')).map(u => ({ v: u.email, l: u.name }));
const courseOpts = my => async () => (await load('Courses')).filter(c => !my || c.coordinator === me().email).map(c => ({ v: c.id, l: c.code + ' – ' + c.name }));
const DEFPW = 'welcome@123';
const userOpts = { def: { password: DEFPW, changed: '' }, pre: (row, old) => { if (!row.password) row.password = DEFPW; if (!old || old.password !== row.password) row.changed = ''; } };
const mine = my => my ? { filter: r => !r.courseId || true } : {};
const COLS = {
  Users: [{ k: 'email', l: 'Mail ID' }, { k: 'name', l: 'Name' }, { k: 'password', l: 'Password', t: 'password' }, { k: 'designation', l: 'Designation' }, { k: 'department', l: 'Department' }, { k: 'role', l: 'Role', o: [{ v: 'faculty', l: 'faculty' }, { v: 'coordinator', l: 'coordinator' }, { v: 'admin', l: 'admin' }] }],
  Students: [{ k: 'rollNo', l: 'Roll No' }, { k: 'name', l: 'Name' }, { k: 'batch', l: 'Batch' }, { k: 'year', l: 'Year' }, { k: 'section', l: 'Section' }, { k: 'department', l: 'Department' }],
  Courses: my => [{ k: 'code', l: 'Course Code' }, { k: 'name', l: 'Course Name' }, { k: 'department', l: 'Department (or All)' }, { k: 'batch', l: 'Batch' }, { k: 'coordinator', l: 'Coordinator', o: my ? async () => [{ v: me().email, l: me().name }] : users }],
  Rubrics: my => [{ k: 'courseId', l: 'Course', o: courseOpts(my) }, { k: 'title', l: 'Title / Question' }, { k: 'type', l: 'Type', o: ['marks', 'rating', 'option', 'comment', 'title'].map(v => ({ v, l: v })) }, { k: 'max', l: 'Max marks (marks/rating)' }, { k: 'options', l: 'Options e.g. Good:8,Fair:5' }],
  Mapping: my => [{ k: 'courseId', l: 'Course', o: courseOpts(my) }, { k: 'faculty', l: 'Faculty', o: allUsers }, { k: 'department', l: 'Department' }, { k: 'year', l: 'Year' }, { k: 'section', l: 'Section' }],
  Groups: my => [{ k: 'courseId', l: 'Course', o: courseOpts(my) }, { k: 'name', l: 'Group name' }, { k: 'members', l: 'Roll Nos (comma separated)' }]
};
async function myScope(my) {
  const C = await load('Courses', true), ids = new Set(C.filter(c => !my || c.coordinator === me().email).map(c => c.id));
  return r => ids.has(r.courseId);
}
const dataTabs = my => ({
  Courses: { i: '📘', l: 'Courses', r: async el => crud(el, 'Courses', COLS.Courses(my), { filter: my ? c => c.coordinator === me().email : null, def: my ? { coordinator: me().email } : {} }) },
  Rubrics: { i: '🧩', l: 'Rubrics', r: async el => crud(el, 'Rubrics', COLS.Rubrics(my), { filter: await myScope(my) }) },
  Mapping: { i: '🔗', l: 'Faculty Map', r: async el => crud(el, 'Mapping', COLS.Mapping(my), { filter: await myScope(my) }) },
  Groups: { i: '👥', l: 'Groups', r: async el => crud(el, 'Groups', COLS.Groups(my), { filter: await myScope(my) }) },
  Control: { i: '📊', l: 'Reports', r: el => control(el, my) }
});

const INSTITUTION = 'Kamaraj College of Engineering and Technology';
const SIGN = ['Faculty In-charge', 'Course Coordinator', 'Head of the Department', 'Principal'];
const lib = u => document.querySelector(`script[src="${u}"]`) ? 0 : new Promise(r => { const s = document.createElement('script'); s.src = u; s.onload = r; document.head.append(s); });
const dl = (n, t, m) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([t], { type: m })); a.download = n; a.click(); };
function xls(name, title, sub, head, body) {
  const n = head.length, f = "font-family:'Times New Roman'";
  const t = `<html><head><meta charset="utf-8"></head><body><table border="1" style="border-collapse:collapse;${f}"><tr><td colspan="${n}" align="center" style="font-size:16pt"><b>${INSTITUTION}</b></td></tr><tr><td colspan="${n}" align="center"><b>${title}</b></td></tr><tr><td colspan="${n}" align="center">${sub}</td></tr><tr>${head.map(h => `<th style="background:#e6e6e6">${h}</th>`).join('')}</tr>${body.map(r => `<tr>${r.map(x => `<td align="center">${x}</td>`).join('')}</tr>`).join('')}</table></body></html>`;
  dl(name + '.xls', t, 'application/vnd.ms-excel');
}
async function pdf(name, title, sub, head, body, orient, note) {
  await lib('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js');
  await lib('https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js');
  const d = new jspdf.jsPDF({ orientation: orient, unit: 'mm', format: 'a4' }), w = d.internal.pageSize.getWidth(), h = d.internal.pageSize.getHeight();
  d.setFont('times', 'bold'); d.setFontSize(16); d.text(INSTITUTION, w / 2, 14, { align: 'center' });
  d.setFontSize(12); d.text(title, w / 2, 21, { align: 'center' }); d.setFont('times', 'normal'); d.setFontSize(10); d.text(sub, w / 2, 27, { align: 'center' });
  d.autoTable({ head: [head], body, startY: 32, theme: 'grid', styles: { font: 'times', fontSize: 10, cellPadding: 2, lineColor: 0, lineWidth: .2, textColor: 0, halign: 'center', valign: 'middle' }, headStyles: { fillColor: [230, 230, 230], textColor: 0, fontStyle: 'bold' }, columnStyles: { 2: { halign: 'left' } },
    didDrawPage: () => { d.setFontSize(9); d.text('Generated ' + new Date().toLocaleDateString(), 14, h - 8); d.text('Page ' + d.internal.getNumberOfPages(), w - 14, h - 8, { align: 'right' }); } });
  let y = d.lastAutoTable.finalY + 8; d.setFontSize(10); d.text(note, 14, y);
  y += 28; if (y > h - 15) { d.addPage(); y = 40; }
  SIGN.forEach((s, i) => { const x = 14 + i * ((w - 28) / SIGN.length); d.line(x, y, x + 38, y); d.text(s, x, y + 5); });
  d.save(name + '.pdf');
}

/* ---------- dashboard ---------- */
async function dash(el, my) {
  const [S, C, R, Mp, M] = await Promise.all(['Students', 'Courses', 'Rubrics', 'Mapping', 'Marks'].map(n => load(n, true)));
  const cs = C.filter(c => !my || c.coordinator === me().email);
  const st = [['🎓', 'Students', S.length], ['📘', 'Courses', cs.length], ['🧩', 'Rubrics', R.length], ['🔗', 'Mappings', Mp.length], ['✅', 'Entries', M.length]];
  const prog = cs.map(c => {
    const set = new Set(); Mp.filter(m => m.courseId === c.id).forEach(m => studs(S, m).forEach(s => set.add(s.rollNo)));
    const dn = new Set(M.filter(m => m.courseId === c.id && m.rubricId !== '_abs' && m.value !== '').map(m => m.roll));
    const p = set.size ? Math.round(dn.size / set.size * 100) : 0;
    return `<div class="mini" style="grid-template-columns:1fr 1fr 44px"><span>${c.code}</span><div class="prog"><div style="width:${p}%"></div></div><b>${p}%</b></div>`;
  }).join('');
  const h = new Date().getHours();
  el.innerHTML = `<div class="hello"><h2>${h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'}, ${me().name} 👋</h2><p>Courses → Rubrics → Faculty Map → Evaluate → Lock → Report.</p></div>
  <div class="cards">${st.map(s => `<div class="card stat"><i>${s[0]}</i><b>${s[2]}</b><div>${s[1]}</div></div>`).join('')}</div>
  <div class="card"><h3>📈 Evaluation progress</h3>${prog || 'No courses yet.'}</div>`;
}

/* ---------- reports ---------- */
async function control(el, my) {
  const [C, R, S, M, K, G, Mp] = await Promise.all(['Courses', 'Rubrics', 'Students', 'Marks', 'Locks', 'Groups', 'Mapping'].map(n => load(n, true)));
  const cs = C.filter(c => !my || c.coordinator === me().email);
  if (!cs.length) return el.innerHTML = '<div class="card">No courses yet.</div>';
  el.innerHTML = `<div class="bar"><select id="c">${cs.map(c => `<option value="${c.id}">${c.code} – ${c.name}</option>`).join('')}</select><select id="s"></select>
  <select id="m"><option value="rub">📋 Rubric-wise report</option><option value="tot">🧮 Total marks report</option></select>
  <select id="o"><option value="portrait">📄 Portrait</option><option value="landscape">🖼 Landscape</option></select></div><div id="out"></div>`;
  let touched = false; $('#o').onchange = () => touched = true;
  const fillSec = () => {
    const ms = Mp.filter(m => m.courseId === $('#c').value), seen = [...new Set(ms.map(m => `${m.department}|${m.year}|${m.section}`))];
    $('#s').innerHTML = seen.map(x => `<option>${x}</option>`).join('') || '<option value="">No mapping</option>'; draw();
  };
  function draw() {
    const cid = $('#c').value, c = C.find(x => x.id === cid), sec = $('#s').value, out = $('#out');
    if (!sec) return out.innerHTML = '<div class="card">Map a faculty to this course first.</div>';
    const [department, year, section] = sec.split('|'), lk = K.find(k => k.id === `${cid}|${sec}`)?.locked === 'Y';
    const rs = R.filter(r => r.courseId === cid && r.type !== 'title'), list = studs(S, { department, year, section });
    const mk = {}; M.filter(m => m.courseId === cid).forEach(m => mk[m.roll + '|' + m.rubricId] = m.value);
    const full = rs.reduce((a, r) => a + maxOf(r), 0), rd = x => Math.round(x * 100) / 100;
    const rows = list.map(s => {
      const ab = mk[s.rollNo + '|_abs'] === 'A', done = rs.some(r => mk[s.rollNo + '|' + r.id] !== undefined && mk[s.rollNo + '|' + r.id] !== '');
      const sc = rs.map(r => score(r, mk[s.rollNo + '|' + r.id])), tot = rd(sc.reduce((a, b) => a + b, 0));
      return { s, ab, done, sc, tot };
    });
    const ev = rows.filter(r => r.done && !r.ab), t = ev.map(r => r.tot);
    const avg = t.length ? rd(t.reduce((a, b) => a + b, 0) / t.length) : 0, pass = t.length ? Math.round(t.filter(x => x >= full * .5).length / t.length * 100) : 0, hi = t.length ? Math.max(...t) : 0;
    const band = [0, 0, 0, 0]; t.forEach(x => band[Math.min(3, Math.floor(x / (full || 1) * 4))]++);
    const rub = $('#m').value === 'rub';
    const head = ['S.No', 'Roll No', 'Name', ...(rub ? rs.map(r => maxOf(r) ? `${r.title} (${maxOf(r)})` : r.title) : []), `Total (${full})`, 'Status'];
    const body = rows.map((r, i) => [i + 1, r.s.rollNo, r.s.name, ...(rub ? rs.map((x, j) => x.type === 'comment' ? (mk[r.s.rollNo + '|' + x.id] || '-') : r.ab ? '-' : rd(r.sc[j])) : []), r.ab ? '-' : r.tot, r.ab ? 'Absent' : r.done ? 'Evaluated' : 'Pending']);
    if (!touched) $('#o').value = head.length > 7 ? 'landscape' : 'portrait';
    const title = `${c.code} – ${c.name} (${rub ? 'Rubric-wise' : 'Total'} Marks)`, sub = `Department: ${department} | Year: ${year} | Section: ${section}${c.batch ? ' | Batch: ' + c.batch : ''}`;
    const note = `Strength: ${rows.length}   Evaluated: ${ev.length}   Absent: ${rows.filter(r => r.ab).length}   Average: ${avg}   Highest: ${hi}   Pass %: ${pass}`;
    const rb = rs.filter(r => maxOf(r)).map(r => { const j = rs.indexOf(r), a = ev.length ? ev.reduce((s, x) => s + x.sc[j], 0) / ev.length : 0, p = Math.round(a / maxOf(r) * 100); return `<div class="mini"><span>${r.title}</span><div class="prog"><div style="width:${p}%"></div></div><b>${p}%</b></div>`; }).join('');
    out.innerHTML = `<div class="bar"><button class="btn ${lk ? 'bad' : ''}" id="lk">${lk ? '🔓 Unlock' : '🔒 Lock evaluation'}</button><button class="btn" id="pd">📕 Download PDF</button><button class="btn ghost" id="xl">📗 Download Excel</button></div>
    <div class="cards"><div class="card stat"><i>📊</i><b>${avg}</b>Average</div><div class="card stat"><i>🏆</i><b>${hi}</b>Highest</div><div class="card stat"><i>✅</i><b>${pass}%</b>Pass (≥50%)</div><div class="card stat"><i>🚫</i><b>${rows.filter(r => r.ab).length}</b>Absent</div></div>
    <div class="card"><h3>🔍 Impact analysis</h3><p>Score bands 0–25 / 25–50 / 50–75 / 75–100%: ${band.map(b => `<span class="tag">${b}</span>`).join(' ')}<br>${band[0] + band[1] > band[2] + band[3] ? '⚠ Majority below 50%: consider remedial support.' : '🎯 Majority at or above 50%: outcomes largely met.'}</p><h4 style="margin-top:10px">Rubric attainment</h4>${rb || '–'}</div>
    <div class="sheet"><h2>${INSTITUTION}</h2><h3>${title}</h3><p style="text-align:center;margin-bottom:10px">${sub}</p><div class="tw" style="box-shadow:none"><table><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${body.map(r => `<tr>${r.map(x => `<td>${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div><p style="margin-top:8px;font-size:13px">${note}</p><div class="sig">${SIGN.map(s => `<span>${s}</span>`).join('')}</div></div>`;
    const fn = `${c.code}_${section}_${rub ? 'Rubrics' : 'Total'}`;
    $('#lk').onclick = async () => { await save('Locks', [{ id: `${cid}|${sec}`, courseId: cid, section: sec, locked: lk ? '' : 'Y' }]); K.length = 0; K.push(...await load('Locks', true)); toast(lk ? '🔓 Unlocked' : '🔒 Locked'); draw(); };
    $('#xl').onclick = () => xls(fn, title, sub, head, body);
    $('#pd').onclick = async e => { e.target.textContent = 'Preparing…'; await pdf(fn, title, sub, head, body, $('#o').value, note); e.target.textContent = '📕 Download PDF'; };
  }
  $('#c').onchange = fillSec; $('#s').onchange = draw; $('#m').onchange = draw; $('#o').addEventListener('change', () => {}); fillSec();
}

/* ---------- faculty evaluation ---------- */
async function evaluate(el) {
  const u = me(), [C, Mp, R, S, G, K] = await Promise.all(['Courses', 'Mapping', 'Rubrics', 'Students', 'Groups', 'Locks'].map(n => load(n, true)));
  const my = Mp.filter(m => m.faculty === u.email);
  if (!my.length) return el.innerHTML = '<div class="card">No courses are mapped to you yet. Ask your coordinator.</div>';
  el.innerHTML = `<div class="bar"><select id="mp">${my.map(m => { const c = C.find(x => x.id === m.courseId) || {}; return `<option value="${m.id}">${c.code} · ${m.department} Y${m.year} ${m.section}</option>`; }).join('')}</select><input id="q" placeholder="🔍 Roll / name"><select id="f"><option value="">All</option><option value="p">⏳ Pending</option><option value="d">✅ Evaluated</option><option value="a">🚫 Absent</option></select></div><div class="card"><div id="pt"></div><div class="prog"><div id="pb" style="width:0"></div></div></div><div id="list"></div>`;
  const upd = () => { const a = document.querySelectorAll('#list .ev'), d = document.querySelectorAll('#list .ev.saved'); $('#pt').textContent = `${d.length} of ${a.length} saved`; $('#pb').style.width = (a.length ? d.length / a.length * 100 : 0) + '%'; };
  async function draw() {
    const M = await load('Marks', true), mp = my.find(m => m.id === $('#mp').value), cid = mp.courseId;
    const lk = K.find(k => k.id === `${cid}|${mp.department}|${mp.year}|${mp.section}`)?.locked === 'Y';
    const rs = R.filter(r => r.courseId === cid), mk = {}; M.filter(m => m.courseId === cid).forEach(m => mk[m.roll + '|' + m.rubricId] = m.value);
    const sl = studs(S, mp), gs = G.filter(g => g.courseId === cid), inG = new Set();
    let ent = gs.map(g => { const rl = g.members.split(',').map(x => x.trim()).filter(x => sl.some(s => s.rollNo === x)); rl.forEach(x => inG.add(x)); return { n: '👥 ' + g.name + ' (' + rl.join(', ') + ')', rl }; }).filter(e => e.rl.length)
      .concat(sl.filter(s => !inG.has(s.rollNo)).map(s => ({ n: s.rollNo + ' · ' + s.name, rl: [s.rollNo] })));
    ent.forEach(e => { const k = e.rl[0]; e.ab = mk[k + '|_abs'] === 'A'; e.sv = e.ab || rs.some(r => r.type !== 'title' && mk[k + '|' + r.id] !== undefined && mk[k + '|' + r.id] !== ''); });
    const q = $('#q').value.toLowerCase(), f = $('#f').value;
    ent = ent.filter(e => e.n.toLowerCase().includes(q) && (!f || (f === 'p' ? !e.sv : f === 'd' ? e.sv && !e.ab : e.ab)));
    $('#list').innerHTML = (lk ? '<div class="card">🔒 Evaluation is locked by the coordinator.</div>' : '') + ent.map(e => {
      const k = e.rl[0], dis = (e.sv || lk) ? 'disabled' : '';
      return `<div class="card ev ${e.sv ? 'saved' : ''}" data-r="${e.rl.join(',')}"><b>${e.n}</b> <span class="st">${e.ab ? '<span class="tag r">Absent</span>' : e.sv ? '<span class="tag g">✓ Saved</span>' : ''}</span>
      <label class="rb"><span><input type="checkbox" class="ab" ${e.ab ? 'checked' : ''} ${dis}> 🚫 Mark absent (evaluate later)</span></label>
      ${rs.map(r => { const v = mk[k + '|' + r.id] ?? '', n = `data-id="${r.id}"`;
        if (r.type === 'title') return `<h4>📌 ${r.title}</h4>`;
        const inp = r.type === 'marks' ? `<input type="number" min="0" max="${r.max}" step="any" value="${v}" ${n} ${dis}>` :
          r.type === 'rating' ? `<div class="stars" ${n} data-v="${v}">${[1, 2, 3, 4, 5].map(x => `<b data-s="${x}" class="${x <= +v ? 'on' : ''}">★</b>`).join('')}</div>` :
          r.type === 'option' ? `<select ${n} ${dis}><option value="">–</option>${optList(r).map(o => `<option value="${o.l}:${o.s}" ${v === o.l + ':' + o.s ? 'selected' : ''}>${o.l} (${o.s})</option>`).join('')}</select>` :
          `<textarea rows="2" ${n} ${dis}>${v}</textarea>`;
        return `<div class="rb"><span>${r.title}${r.type === 'marks' ? ` / ${r.max}` : ''}</span>${inp}</div>`; }).join('')}
      ${lk ? '' : `<button class="btn ${e.sv ? 'ghost ed' : 'sv'}">${e.sv ? '✏️ Edit' : '💾 Save'}</button>`}</div>`;
    }).join('') || '<div class="card">No students match.</div>';
    upd();
    $('#list').onclick = async ev => {
      const card = ev.target.closest('.ev'); if (!card) return;
      const star = ev.target.closest('.stars b');
      if (star) { if (card.classList.contains('saved') || lk) return; const w = star.parentNode, n = star.dataset.s; w.dataset.v = w.dataset.v === n ? '' : n; w.querySelectorAll('b').forEach(b => b.classList.toggle('on', +b.dataset.s <= +w.dataset.v)); return; }
      const b = ev.target.closest('button'); if (!b) return;
      if (b.classList.contains('ed')) { card.classList.remove('saved'); card.querySelectorAll('input,select,textarea').forEach(i => i.disabled = false); b.className = 'btn sv'; b.textContent = '💾 Save'; upd(); return; }
      if (!b.classList.contains('sv')) return;
      const rl = card.dataset.r.split(','), out = [], ab = $('.ab', card).checked;
      for (const roll of rl) {
        out.push({ id: `${cid}|${roll}|_abs`, courseId: cid, roll, rubricId: '_abs', value: ab ? 'A' : '', by: u.email });
        for (const i of card.querySelectorAll('[data-id]')) {
          const r = rs.find(x => x.id === i.dataset.id), val = i.classList.contains('stars') ? i.dataset.v : i.value;
          if (r.type === 'marks' && +val > +r.max) return toast(`⚠ ${r.title}: max is ${r.max}`);
          out.push({ id: `${cid}|${roll}|${i.dataset.id}`, courseId: cid, roll, rubricId: i.dataset.id, value: val, by: u.email });
        }
      }
      b.textContent = 'Saving…'; b.disabled = true;
      try { await save('Marks', out); } catch (e) { b.disabled = false; b.textContent = '💾 Save'; return toast('⚠ ' + e.message); }
      card.classList.add('saved'); card.querySelectorAll('input,select,textarea').forEach(i => i.disabled = true);
      $('.st', card).innerHTML = ab ? '<span class="tag r">Absent</span>' : '<span class="tag g">✓ Saved</span>';
      b.disabled = false; b.className = 'btn ghost ed'; b.textContent = '✏️ Edit'; toast('✅ Saved'); upd();
    };
  }
  $('#mp').onchange = draw; $('#q').oninput = draw; $('#f').onchange = draw; draw();
}
