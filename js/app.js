// ===================== הגדרות =====================
const DIRECTIONS = ['', 'צפון', 'דרום', 'מזרח', 'מערב', 'צפון-מזרח', 'צפון-מערב', 'דרום-מזרח', 'דרום-מערב'];
const TYPES = ['רגילה', 'דירת גן', 'פנטהאוז', 'מיני פנטהאוז', 'דופלקס'];
const EMOJIS = ['🏢', '🏠', '🏡', '🏘️', '🏙️', '🌴', '🌻', '🐝', '🌈', '⭐'];
const THEMES = {
  violet: ['#7c3aed', '#ec4899'],
  ocean: ['#0ea5e9', '#6366f1'],
  sunset: ['#f97316', '#e11d48'],
  mint: ['#10b981', '#0ea5e9'],
  lemon: ['#eab308', '#f97316']
};

const CFG = window.VAAD_CONFIG || {};
const IS_DEMO = !(CFG.supabaseUrl && CFG.supabaseAnonKey && !/YOUR_/.test(CFG.supabaseUrl + CFG.supabaseAnonKey) && window.supabase);
const sb = IS_DEMO ? null : window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey);

let userEmail = '';
let state = { buildings: [], apartments: [] };
let currentId = store('get', 'vaad.building');
let mode = 'view'; // view | wizard
let wiz = null;
let selMode = false;
let sel = new Set();

function store(op, k, v) {
  try { return op === 'get' ? localStorage.getItem(k) : localStorage.setItem(k, v); } catch (e) { return null; }
}
const current = () => state.buildings.find(b => b.id === currentId) || state.buildings[0];
const aptsOf = id => state.apartments.filter(a => a.building_id === id);

// ===================== נתונים: מצב תצוגה =====================
const Mock = (() => {
  let B = [], A = [], n = 0;
  const id = () => 'm' + (++n);
  const copy = () => JSON.parse(JSON.stringify({ buildings: B, apartments: A }));
  const dup = apt => A.some(x => x.building_id === apt.building_id && String(x.number) === String(apt.number).trim() && x.id !== apt.id);
  return {
    getData: () => copy(),
    createBuilding: (o, list) => {
      const b = Object.assign({ id: id() }, o); B.push(b);
      list.forEach(x => A.push(Object.assign({}, x, { id: id(), building_id: b.id })));
      return Object.assign(copy(), { newId: b.id });
    },
    saveBuilding: (bid, o) => { B = B.map(b => b.id === bid ? Object.assign({}, b, o) : b); return copy(); },
    deleteBuilding: bid => { B = B.filter(b => b.id !== bid); A = A.filter(a => a.building_id !== bid); return copy(); },
    saveApartment: apt => {
      if (dup(apt)) throw new Error('כבר קיימת דירה מספר ' + apt.number);
      if (apt.id) A = A.map(x => x.id === apt.id ? apt : x); else A.push(Object.assign({}, apt, { id: id() }));
      return copy();
    },
    deleteApartment: aid => { A = A.filter(x => x.id !== aid); return copy(); },
    bulkUpdate: (ids, patch) => { A = A.map(x => ids.includes(x.id) ? Object.assign({}, x, patch) : x); return copy(); }
  };
})();

// ===================== נתונים: Supabase =====================
function chk(r) {
  if (r.error) {
    if (r.error.code === '23505') throw new Error('כבר קיימת דירה עם המספר הזה בבניין');
    throw new Error(r.error.message);
  }
  return r;
}
const toB = o => ({ name: o.name, address: o.address || null, elevator: !!o.elevator, emoji: o.emoji || '🏢', color: o.color || 'violet' });
const fromB = r => ({ id: r.id, name: r.name, address: r.address || '', elevator: !!r.elevator, emoji: r.emoji || '🏢', color: r.color || 'violet' });
const toRow = a => ({
  building_id: a.building_id, number: String(a.number).trim(), floor: Number(a.floor), direction: a.direction || null,
  type: a.type || 'רגילה', rooms: a.rooms === '' || a.rooms == null ? null : Number(a.rooms),
  parking: a.parking || null, storage: a.storage || null, notes: a.notes || null
});
const fromRow = r => ({
  id: r.id, building_id: r.building_id, number: r.number, floor: r.floor, direction: r.direction || '', type: r.type || 'רגילה',
  rooms: r.rooms == null ? '' : Number(r.rooms), parking: r.parking || '', storage: r.storage || '', notes: r.notes || ''
});
const Remote = {
  async getData() {
    const [b, a] = await Promise.all([
      sb.from('buildings').select('*').order('created_at'),
      sb.from('apartments').select('*')
    ]);
    chk(b); chk(a);
    return { buildings: b.data.map(fromB), apartments: a.data.map(fromRow) };
  },
  async createBuilding(o, list) {
    const r = chk(await sb.from('buildings').insert(toB(o)).select().single());
    const bid = r.data.id;
    const ins = await sb.from('apartments').insert(list.map(x => toRow(Object.assign({}, x, { building_id: bid }))));
    if (ins.error) { await sb.from('buildings').delete().eq('id', bid); chk(ins); }
    return Object.assign(await Remote.getData(), { newId: bid });
  },
  async saveBuilding(bid, o) { chk(await sb.from('buildings').update(toB(o)).eq('id', bid)); return Remote.getData(); },
  async deleteBuilding(bid) { chk(await sb.from('buildings').delete().eq('id', bid)); return Remote.getData(); },
  async saveApartment(apt) {
    chk(apt.id ? await sb.from('apartments').update(toRow(apt)).eq('id', apt.id)
               : await sb.from('apartments').insert(toRow(apt)));
    return Remote.getData();
  },
  async deleteApartment(aid) { chk(await sb.from('apartments').delete().eq('id', aid)); return Remote.getData(); },
  async bulkUpdate(ids, patch) {
    const row = {};
    if ('direction' in patch) row.direction = patch.direction || null;
    if ('type' in patch) row.type = patch.type;
    if ('rooms' in patch) row.rooms = patch.rooms === '' ? null : Number(patch.rooms);
    chk(await sb.from('apartments').update(row).in('id', ids));
    return Remote.getData();
  }
};

function api(name, ...args) {
  return new Promise((resolve, reject) => {
    try { Promise.resolve((IS_DEMO ? Mock : Remote)[name](...args)).then(resolve, reject); }
    catch (e) { reject(e); }
  });
}

// ===================== עזר =====================
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const floorName = f => Number(f) === 0 ? 'קרקע' : 'קומה ' + f;
const $ = id => document.getElementById(id);
function toast(msg) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), 2400);
}
function fail(e) { toast((e && e.message) || 'שגיאה'); }
function closeModal() { $('modal').innerHTML = ''; }
function opts(list, sel) { return list.map(v => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${v === '' ? '—' : esc(v)}</option>`).join(''); }
function setTheme(color) {
  const t = THEMES[color] || THEMES.violet;
  document.documentElement.style.setProperty('--a', t[0]);
  document.documentElement.style.setProperty('--b', t[1]);
}
function confetti() {
  const bits = ['🎉', '✨', '🎊', '⭐', '💜', '🏢'];
  for (let i = 0; i < 36; i++) {
    const s = document.createElement('span');
    s.className = 'confetti';
    s.textContent = bits[i % bits.length];
    s.style.left = Math.random() * 100 + 'vw';
    s.style.animationDuration = (1.6 + Math.random() * 1.4) + 's';
    s.style.animationDelay = (Math.random() * 0.4) + 's';
    document.body.appendChild(s);
    setTimeout(() => s.remove(), 3600);
  }
}

// ===================== ניתוב ראשי =====================
function render() {
  if (!state.buildings.length || mode === 'wizard') {
    if (!wiz) newWizard();
    return renderWizard();
  }
  renderBuilding();
}

// ===================== אשף הקמת בניין =====================
function newWizard() {
  wiz = { step: 1, name: '', address: '', emoji: '🏢', color: 'violet', elevator: false, ground: false,
    numbering: 'running', floors: [{ floor: 1, count: 3 }, { floor: 2, count: 3 }, { floor: 3, count: 4 }], pop: null };
}
function startNewBuilding() { closeModal(); newWizard(); mode = 'wizard'; render(); }
function cancelWizard() { wiz = null; mode = 'view'; render(); }

function planApts() {
  const floors = wiz.floors.slice().sort((x, y) => x.floor - y.floor);
  const list = []; let n = 1;
  floors.forEach(f => {
    for (let i = 1; i <= f.count; i++) {
      const number = wiz.numbering === 'running' ? n++ : (f.floor === 0 ? i : f.floor * 100 + i);
      list.push({ number: String(number), floor: f.floor, direction: '', type: 'רגילה', rooms: '', parking: '', storage: '', notes: '' });
    }
  });
  return list;
}

function renderWizard() {
  setTheme(wiz.color);
  $('hdr').style.display = 'none';
  const steps = [wzStep1, wzStep2, wzStep3, wzStep4];
  const canCancel = state.buildings.length > 0;
  const dots = [1, 2, 3, 4].map(i => `<span class="${i === wiz.step ? 'on' : i < wiz.step ? 'done' : ''}"></span>`).join('');
  const demo = IS_DEMO ? '<div class="demo">מצב תצוגה, הנתונים לא נשמרים</div>' : '';
  const enter = wiz.shown !== wiz.step; wiz.shown = wiz.step;
  $('app').innerHTML = `
  <div class="wz">
    ${demo}
    <div class="wz-top">
      <button class="icon-btn" onclick="wzBack()" ${wiz.step === 1 ? 'style="visibility:hidden"' : ''} aria-label="חזרה">→</button>
      <div class="dots">${dots}</div>
      <button class="icon-btn" onclick="cancelWizard()" ${canCancel ? '' : 'style="visibility:hidden"'} aria-label="ביטול">✕</button>
    </div>
    <div class="wz-body ${enter ? 'enter' : ''}">${steps[wiz.step - 1]()}</div>
  </div>`;
  wiz.pop = null;
}

function wzStep1() {
  return `
    <div class="hero">${wiz.emoji}</div>
    <h1 class="wz-title">בוא נכיר את הבניין 👋</h1>
    <p class="wz-sub">איך קוראים לו ואיפה הוא גר?</p>
    <input class="big-input" id="w_name" value="${esc(wiz.name)}" oninput="wiz.name=this.value" placeholder="למשל: הרצל 12" autocomplete="off">
    <input class="big-input" value="${esc(wiz.address)}" oninput="wiz.address=this.value" placeholder="כתובת (לא חובה)" autocomplete="off">
    <p class="pick-label">בחר אימוג׳י לבניין</p>
    <div class="emoji-row">${EMOJIS.map(e => `<button class="${e === wiz.emoji ? 'on' : ''}" onclick="wiz.emoji='${e}';render()">${e}</button>`).join('')}</div>
    <p class="pick-label">ובחר צבע</p>
    <div class="color-row">${Object.keys(THEMES).map(k => `<button class="${k === wiz.color ? 'on' : ''}" style="background:linear-gradient(135deg,${THEMES[k][0]},${THEMES[k][1]})" onclick="wiz.color='${k}';render()" aria-label="${k}"></button>`).join('')}</div>
    <div class="wz-nav"><button class="cta" onclick="wzNext()">יאללה, ממשיכים ←</button></div>`;
}

function wzStep2() {
  const top = wiz.floors.filter(f => f.floor > 0).length;
  return `
    <div class="hero">🏗️</div>
    <h1 class="wz-title">כמה קומות יש?</h1>
    <p class="wz-sub">רק קומות מגורים, בלי חניון</p>
    <div class="counter">
      <button onclick="setFloors(${top + 1})" aria-label="הוסף">+</button>
      <div class="num">${top}</div>
      <button onclick="setFloors(${top - 1})" aria-label="הפחת">−</button>
    </div>
    <div class="toggle" onclick="setGround(${!wiz.ground})"><span>🌱 יש דירות בקומת הקרקע</span><span class="sw ${wiz.ground ? 'on' : ''}"></span></div>
    <div class="toggle" onclick="wiz.elevator=${!wiz.elevator};render()"><span>🛗 יש מעלית</span><span class="sw ${wiz.elevator ? 'on' : ''}"></span></div>
    <div class="wz-nav"><button class="cta" onclick="wzNext()">הבא ←</button></div>`;
}

function wzStep3() {
  const total = wiz.floors.reduce((s, f) => s + f.count, 0);
  const floorsDesc = wiz.floors.slice().sort((x, y) => y.floor - x.floor);
  const row = f => {
    const wins = Array.from({ length: f.count }, (_, i) =>
      `<span class="win ${wiz.pop === f.floor && i === f.count - 1 ? 'pop' : ''}"></span>`).join('');
    return `
      <div class="tfloor">
        <div class="lbl">${floorName(f.floor)}</div>
        <div class="windows">${wins || '<span class="empty">אין דירות</span>'}${f.floor === 0 ? '<span class="door"></span>' : ''}</div>
        <div class="mini"><button onclick="setCount(${f.floor},1)">+</button><b>${f.count}</b><button onclick="setCount(${f.floor},-1)">−</button></div>
      </div>`;
  };
  return `
    <h1 class="wz-title">כמה דירות בכל קומה? 🪟</h1>
    <p class="wz-sub">כל חלון הוא דירה. הבניין נבנה מול העיניים</p>
    <div class="tower">
      <div class="roof"><span>${wiz.emoji}</span></div>
      ${floorsDesc.map(row).join('')}
      <div class="lawn"></div>
    </div>
    <p class="total">סה״כ <b>${total}</b> דירות</p>
    <div class="wz-nav"><button class="cta" onclick="wzNext()" ${total ? '' : 'disabled'}>הבא ←</button></div>`;
}

function wzStep4() {
  const plan = planApts();
  const sample = k => {
    const keep = wiz.numbering; wiz.numbering = k;
    const s = planApts().slice(0, 5).map(a => a.number).join(' · ');
    wiz.numbering = keep; return s + (plan.length > 5 ? ' …' : '');
  };
  const floors = wiz.floors.filter(f => f.count > 0).length;
  return `
    <h1 class="wz-title">איך ממספרים? 🔢</h1>
    <p class="wz-sub">אפשר לשנות כל מספר אחר כך</p>
    <button class="choice ${wiz.numbering === 'running' ? 'on' : ''}" onclick="wiz.numbering='running';render()">
      <b>מספור רץ</b><span class="sample">${sample('running')}</span></button>
    <button class="choice ${wiz.numbering === 'floor' ? 'on' : ''}" onclick="wiz.numbering='floor';render()">
      <b>לפי קומה</b><span class="sample">${sample('floor')}</span></button>
    <div class="recap">
      <div class="recap-em">${wiz.emoji}</div>
      <div><b>${esc(wiz.name)}</b>${wiz.address ? `<small>${esc(wiz.address)}</small>` : ''}</div>
      <div class="recap-stats">
        <span><b>${floors}</b>קומות</span><span><b>${plan.length}</b>דירות</span><span><b>${wiz.elevator ? '✓' : '✗'}</b>מעלית</span>
      </div>
    </div>
    <div class="wz-nav"><button class="cta" id="w_go" onclick="createBuilding()">בוא נבנה! 🚀</button></div>`;
}

function wzNext() {
  if (wiz.step === 1 && !wiz.name.trim()) { toast('צריך לתת לבניין שם 🙂'); $('w_name').focus(); return; }
  if (wiz.step === 3 && !wiz.floors.some(f => f.count > 0)) return toast('צריך לפחות דירה אחת');
  wiz.step++; render(); window.scrollTo(0, 0);
}
function wzBack() { if (wiz.step > 1) { wiz.step--; render(); } }

function setFloors(n) {
  if (n < 0 || n > 40) return;
  const keep = {}; wiz.floors.forEach(f => keep[f.floor] = f.count);
  const floors = [];
  if (wiz.ground) floors.push({ floor: 0, count: keep[0] != null ? keep[0] : 2 });
  for (let i = 1; i <= n; i++) floors.push({ floor: i, count: keep[i] != null ? keep[i] : 3 });
  wiz.floors = floors; render();
}
function setGround(on) { wiz.ground = on; setFloors(wiz.floors.filter(f => f.floor > 0).length); }
function setCount(floor, d) {
  const f = wiz.floors.find(x => x.floor === floor);
  const next = Math.max(0, Math.min(12, f.count + d));
  if (next === f.count) return;
  f.count = next; wiz.pop = d > 0 ? floor : null; render();
}
function createBuilding() {
  const btn = $('w_go'); btn.disabled = true; btn.textContent = 'בונים… 🧱';
  const o = { name: wiz.name.trim(), address: wiz.address.trim(), elevator: wiz.elevator, emoji: wiz.emoji, color: wiz.color };
  api('createBuilding', o, planApts())
    .then(d => {
      state = d; currentId = d.newId; store('set', 'vaad.building', currentId);
      wiz = null; mode = 'view'; render(); confetti(); toast('הבניין נבנה! 🎉');
    })
    .catch(e => { btn.disabled = false; btn.textContent = 'בוא נבנה! 🚀'; fail(e); });
}

// ===================== תצוגת בניין =====================
function renderHeader(b) {
  $('hdr').style.display = '';
  $('hdr').innerHTML = `
    <button class="bswitch" onclick="openSwitcher()">
      <span class="em">${b.emoji}</span>
      <span class="bt"><b>${esc(b.name)}</b>${b.address ? `<small>${esc(b.address)}</small>` : ''}</span>
      <span class="caret">▾</span>
    </button>
    ${userEmail ? '<button class="logout" onclick="logout()">יציאה</button>' : ''}`;
}

function layout(bid) {
  const apts = aptsOf(bid);
  const byFloor = {};
  apts.forEach(a => (byFloor[a.floor] = byFloor[a.floor] || []).push(a));
  const numSort = (x, y) => (parseFloat(x.number) - parseFloat(y.number)) || String(x.number).localeCompare(String(y.number));
  Object.values(byFloor).forEach(l => l.sort(numSort));
  const floors = Object.keys(byFloor).map(Number).sort((x, y) => y - x);
  const maxPos = Math.max(0, ...floors.map(f => byFloor[f].length));
  return { apts, byFloor, floors, maxPos };
}

function renderBuilding() {
  const b = current();
  currentId = b.id;
  setTheme(b.color);
  renderHeader(b);
  const { apts, byFloor, floors, maxPos } = layout(b.id);
  const demo = IS_DEMO ? '<div class="demo">מצב תצוגה, הנתונים לא נשמרים</div>' : '';
  const posChips = selMode && maxPos > 1 ? `
    <div class="chips"><span class="chips-lbl">בחר לפי מיקום בקומה:</span>
      ${Array.from({ length: maxPos }, (_, i) => `<button class="chip ${posAllSelected(byFloor, floors, i) ? 'on' : ''}" onclick="togglePos(${i})">${i + 1}</button>`).join('')}
    </div>` : '';
  $('app').innerHTML = `${demo}
  <div class="stats">
    <div><b>${apts.length}</b><span>דירות</span></div>
    <div><b>${floors.length}</b><span>קומות</span></div>
    <div><b>${b.elevator ? 'יש' : 'אין'}</b><span>מעלית</span></div>
  </div>
  <div class="card">
    <div class="head-row"><h2>הדירות</h2>
      <div class="head-actions">
        ${selMode ? '' : '<button class="btn2" onclick="editBuilding()">⚙️</button><button class="btn2" onclick="enterSel()">☑️ עריכה מרובה</button><button class="btn2" onclick="openApt()">+ דירה</button>'}
      </div></div>
    <p class="muted">${selMode ? 'סמן דירות, או לחץ על שם קומה כדי לסמן את כולה' : 'לחץ על דירה כדי לערוך אותה'}</p>
    ${posChips}
    ${floors.length ? floors.map(f => `
      <div class="floor"><div class="floor-label ${selMode ? 'tappable' : ''}" ${selMode ? `onclick="toggleFloor(${f})"` : ''}>${floorName(f)}</div>
        <div class="apts">${byFloor[f].map(aptCell).join('')}</div>
      </div>`).join('') : '<p class="muted">עדיין אין דירות. הוסף דירה ראשונה.</p>'}
  </div>
  ${selMode ? `<div class="selbar"><span><b>${sel.size}</b> נבחרו</span>
      <button class="btn2" onclick="exitSel()">ביטול</button>
      <button class="btn" onclick="openBulk()" ${sel.size ? '' : 'disabled'}>עדכון</button></div>` : ''}`;
}

function aptCell(a) {
  const meta = [a.rooms !== '' ? a.rooms + ' חד׳' : '', a.direction].filter(Boolean).map(esc).join('<br>');
  const on = selMode && sel.has(a.id);
  return `<div class="apt ${on ? 'sel' : ''}" onclick="${selMode ? `toggleApt('${esc(a.id)}')` : `openApt('${esc(a.id)}')`}">
    ${on ? '<span class="check">✓</span>' : ''}<b>${esc(a.number)}</b>
    <div class="meta">${meta || '&nbsp;'}</div>
    ${a.type && a.type !== 'רגילה' ? `<span class="tag">${esc(a.type)}</span>` : ''}</div>`;
}

// ===================== עריכה מרובה =====================
function enterSel() { selMode = true; sel = new Set(); render(); }
function exitSel() { selMode = false; sel = new Set(); render(); }
function toggleApt(id) { sel.has(id) ? sel.delete(id) : sel.add(id); render(); }
function toggleGroup(ids) {
  const all = ids.length && ids.every(id => sel.has(id));
  ids.forEach(id => all ? sel.delete(id) : sel.add(id));
  render();
}
function toggleFloor(f) { toggleGroup(layout(currentId).byFloor[f].map(a => a.id)); }
function posIds(byFloor, floors, i) { return floors.map(f => byFloor[f][i]).filter(Boolean).map(a => a.id); }
function posAllSelected(byFloor, floors, i) { const ids = posIds(byFloor, floors, i); return ids.length && ids.every(id => sel.has(id)); }
function togglePos(i) { const L = layout(currentId); toggleGroup(posIds(L.byFloor, L.floors, i)); }

function openBulk() {
  const KEEP = '__keep';
  $('modal').innerHTML = `
  <div class="sheet-bg" onclick="if(event.target===this)closeModal()"><div class="sheet">
    <div class="grip"></div>
    <h2>עדכון ${sel.size} דירות</h2>
    <p class="muted">רק שדות שתשנה יעודכנו. השאר נשארים כמו שהם.</p>
    <div class="row">
      <div><label>כיוון</label><select id="k_direction"><option value="${KEEP}">ללא שינוי</option>${opts(DIRECTIONS, null)}</select></div>
      <div><label>חדרים</label><input id="k_rooms" type="number" step="0.5" min="1" inputmode="decimal" placeholder="ללא שינוי"></div>
    </div>
    <label>סוג דירה</label><select id="k_type"><option value="${KEEP}">ללא שינוי</option>${opts(TYPES, null)}</select>
    <div class="actions">
      <button class="btn" onclick="saveBulk()">עדכון ✓</button>
      <button class="btn2" onclick="closeModal()">ביטול</button>
    </div>
  </div></div>`;
}
function saveBulk() {
  const patch = {};
  const d = $('k_direction').value, t = $('k_type').value, r = $('k_rooms').value;
  if (d !== '__keep') patch.direction = d;
  if (t !== '__keep') patch.type = t;
  if (r !== '') patch.rooms = Number(r);
  if (!Object.keys(patch).length) return toast('לא שינית אף שדה');
  const n = sel.size;
  api('bulkUpdate', [...sel], patch).then(dt => {
    state = dt; closeModal(); sel = new Set(); render(); toast(`עודכנו ${n} דירות ✓`);
  }).catch(fail);
}

// ===================== החלפת בניין =====================
function openSwitcher() {
  $('modal').innerHTML = `
  <div class="sheet-bg" onclick="if(event.target===this)closeModal()"><div class="sheet">
    <div class="grip"></div>
    <h2>הבניינים שלי</h2>
    ${state.buildings.map(b => `
      <button class="brow ${b.id === currentId ? 'on' : ''}" onclick="pickBuilding('${esc(b.id)}')">
        <span class="em" style="background:linear-gradient(135deg,${(THEMES[b.color] || THEMES.violet)[0]},${(THEMES[b.color] || THEMES.violet)[1]})">${b.emoji}</span>
        <span class="bt"><b>${esc(b.name)}</b><small>${aptsOf(b.id).length} דירות${b.address ? ' · ' + esc(b.address) : ''}</small></span>
        ${b.id === currentId ? '<span class="tick">✓</span>' : ''}
      </button>`).join('')}
    <button class="brow add" onclick="startNewBuilding()"><span class="em">＋</span><span class="bt"><b>בניין חדש</b></span></button>
  </div></div>`;
}
function pickBuilding(id) { selMode = false; sel = new Set(); currentId = id; store('set', 'vaad.building', id); closeModal(); render(); }

// ===================== עריכת דירה =====================
function openApt(id) {
  const a = state.apartments.find(x => x.id === id) ||
    { id: '', number: '', floor: '', direction: '', type: 'רגילה', rooms: '', parking: '', storage: '', notes: '' };
  $('modal').innerHTML = `
  <div class="sheet-bg" onclick="if(event.target===this)closeModal()"><div class="sheet">
    <div class="grip"></div>
    <h2>${a.id ? 'דירה ' + esc(a.number) : 'דירה חדשה'}</h2>
    <div class="row">
      <div><label>מספר דירה</label><input id="f_number" value="${esc(a.number)}" inputmode="numeric"></div>
      <div><label>קומה (0 = קרקע)</label><input id="f_floor" type="number" value="${esc(a.floor)}" inputmode="numeric"></div>
    </div>
    <div class="row">
      <div><label>כיוון</label><select id="f_direction">${opts(DIRECTIONS, a.direction)}</select></div>
      <div><label>חדרים</label><input id="f_rooms" type="number" step="0.5" min="1" value="${esc(a.rooms)}" inputmode="decimal"></div>
    </div>
    <label>סוג דירה</label><select id="f_type">${opts(TYPES, a.type)}</select>
    <div class="row">
      <div><label>חניה</label><input id="f_parking" value="${esc(a.parking)}" placeholder="מס׳ חניה"></div>
      <div><label>מחסן</label><input id="f_storage" value="${esc(a.storage)}" placeholder="מס׳ מחסן"></div>
    </div>
    <label>הערות</label><textarea id="f_notes">${esc(a.notes)}</textarea>
    <div class="actions">
      <button class="btn" onclick="saveApt('${esc(a.id)}')">שמירה</button>
      <button class="btn2" onclick="closeModal()">ביטול</button>
      ${a.id ? `<button class="btn-danger" onclick="delApt('${esc(a.id)}')">מחיקה</button>` : ''}
    </div>
  </div></div>`;
}

function saveApt(id) {
  const apt = {
    id: id, building_id: currentId, number: $('f_number').value.trim(), floor: $('f_floor').value,
    direction: $('f_direction').value, type: $('f_type').value, rooms: $('f_rooms').value,
    parking: $('f_parking').value.trim(), storage: $('f_storage').value.trim(), notes: $('f_notes').value.trim()
  };
  if (!apt.number) return toast('חסר מספר דירה');
  if (apt.floor === '' || isNaN(Number(apt.floor))) return toast('חסרה קומה');
  apt.floor = Number(apt.floor);
  apt.rooms = apt.rooms === '' ? '' : Number(apt.rooms);
  api('saveApartment', apt).then(d => { state = d; closeModal(); render(); toast('נשמר ✓'); }).catch(fail);
}

function delApt(id) {
  const a = state.apartments.find(x => x.id === id);
  if (!confirm('למחוק את דירה ' + a.number + '?')) return;
  api('deleteApartment', id).then(d => { state = d; closeModal(); render(); toast('נמחק'); }).catch(fail);
}

// ===================== הגדרות בניין =====================
let edit = null;
function editBuilding() {
  const b = current();
  edit = { name: b.name, address: b.address, elevator: b.elevator, emoji: b.emoji, color: b.color };
  renderEdit();
}
function renderEdit() {
  $('modal').innerHTML = `
  <div class="sheet-bg" onclick="if(event.target===this)closeModal()"><div class="sheet">
    <div class="grip"></div>
    <h2>הגדרות בניין</h2>
    <label>שם הבניין</label><input value="${esc(edit.name)}" oninput="edit.name=this.value">
    <label>כתובת</label><input value="${esc(edit.address)}" oninput="edit.address=this.value">
    <label>אימוג׳י</label>
    <div class="emoji-row small">${EMOJIS.map(e => `<button class="${e === edit.emoji ? 'on' : ''}" onclick="edit.emoji='${e}';renderEdit()">${e}</button>`).join('')}</div>
    <label>צבע</label>
    <div class="color-row small">${Object.keys(THEMES).map(k => `<button class="${k === edit.color ? 'on' : ''}" style="background:linear-gradient(135deg,${THEMES[k][0]},${THEMES[k][1]})" onclick="edit.color='${k}';renderEdit()"></button>`).join('')}</div>
    <div class="toggle" onclick="edit.elevator=${!edit.elevator};renderEdit()"><span>🛗 יש מעלית</span><span class="sw ${edit.elevator ? 'on' : ''}"></span></div>
    <div class="actions">
      <button class="btn" onclick="saveB()">שמירה</button>
      <button class="btn2" onclick="closeModal()">ביטול</button>
    </div>
    <button class="link-danger" onclick="delBuilding()">מחיקת הבניין</button>
  </div></div>`;
}
function saveB() {
  if (!edit.name.trim()) return toast('נא למלא שם בניין');
  api('saveBuilding', currentId, Object.assign({}, edit, { name: edit.name.trim(), address: (edit.address || '').trim() }))
    .then(d => { state = d; closeModal(); render(); toast('נשמר ✓'); }).catch(fail);
}
function delBuilding() {
  const b = current();
  const typed = prompt('מחיקת הבניין תמחק גם את כל ' + aptsOf(b.id).length + ' הדירות שלו.\nכדי לאשר, הקלד את שם הבניין:');
  if (typed == null) return;
  if (typed.trim() !== b.name) return toast('השם לא תואם, לא נמחק');
  api('deleteBuilding', b.id).then(d => {
    state = d; currentId = state.buildings[0] ? state.buildings[0].id : null;
    closeModal(); wiz = null; render(); toast('הבניין נמחק');
  }).catch(fail);
}

// ===================== כניסה =====================
function loginView(msg) {
  setTheme('violet');
  $('hdr').style.display = 'none';
  $('app').innerHTML = `
  <div class="wz">
    <div class="wz-body">
      <div class="hero">🏢</div>
      <h1 class="wz-title">ועד בית</h1>
      <p class="wz-sub">הכנס אימייל ונשלח לך קישור כניסה</p>
      <input class="big-input" id="l_email" type="email" inputmode="email" autocomplete="email" dir="ltr" placeholder="name@gmail.com">
      ${msg ? `<p class="wz-sub">${msg}</p>` : ''}
      <div class="wz-nav"><button class="cta" id="l_btn" onclick="sendLink()">שלח קישור כניסה ✉️</button></div>
    </div>
  </div>`;
}
async function sendLink() {
  const email = $('l_email').value.trim();
  if (!email) return toast('נא להזין אימייל');
  $('l_btn').disabled = true;
  const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname } });
  if (error) { $('l_btn').disabled = false; return toast(error.message); }
  loginView('נשלח קישור ל-' + esc(email) + ' 📬<br>פתח אותו מהמייל באותו מכשיר.');
}
async function logout() { await sb.auth.signOut(); userEmail = ''; loginView(); }

function showError(e) {
  $('hdr').style.display = 'none';
  $('app').innerHTML = '<div class="card" style="margin-top:20px">שגיאה: ' + esc((e && e.message) || e) + '</div>';
}

async function start() {
  try {
    if (!IS_DEMO) {
      const { data } = await sb.auth.getSession();
      if (!data.session) return loginView();
      userEmail = data.session.user.email;
      const m = await sb.rpc('is_member');
      if (m.error) throw m.error;
      if (!m.data) {
        $('hdr').style.display = 'none';
        $('app').innerHTML = `<div class="wz"><div class="hero">🔒</div><h1 class="wz-title">אין הרשאה</h1>
          <p class="wz-sub">המשתמש ${esc(userEmail)} עדיין לא הוגדר כחבר ועד. בקש ממנהל המערכת להוסיף אותך.</p>
          <div class="wz-nav"><button class="cta" onclick="logout()">יציאה</button></div></div>`;
        return;
      }
    }
    state = await api('getData');
    render();
  } catch (e) { showError(e); }
}
start();
