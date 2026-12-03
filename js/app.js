const DIRECTIONS = ['', 'צפון', 'דרום', 'מזרח', 'מערב', 'צפון-מזרח', 'צפון-מערב', 'דרום-מזרח', 'דרום-מערב'];
const TYPES = ['רגילה', 'דירת גן', 'פנטהאוז', 'מיני פנטהאוז', 'דופלקס'];
const CFG = window.VAAD_CONFIG || {};
const IS_DEMO = !(CFG.supabaseUrl && CFG.supabaseAnonKey && !/YOUR_/.test(CFG.supabaseUrl + CFG.supabaseAnonKey) && window.supabase);
const sb = IS_DEMO ? null : window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey);
let userEmail = '';

let state = { building: {}, apartments: [] };
let wiz = { name: '', address: '', elevator: false, ground: false, numbering: 'running',
  floors: [{ floor: 1, count: 3 }, { floor: 2, count: 3 }, { floor: 3, count: 4 }] };

// ---------- גישה לשרת (או מצב תצוגה בלי שרת) ----------
const Mock = (() => {
  let b = {}, a = [], n = 0;
  const copy = () => JSON.parse(JSON.stringify({ building: b, apartments: a }));
  const dup = apt => a.some(x => String(x.number) === String(apt.number).trim() && x.id !== apt.id);
  return {
    getData: () => copy(),
    saveBuilding: o => { b = { name: o.name, address: o.address, elevator: !!o.elevator }; return copy(); },
    generateApartments: list => { if (a.length) throw new Error('כבר קיימות דירות בבניין');
      a = list.map(x => Object.assign({}, x, { id: 'm' + (++n) })); return copy(); },
    saveApartment: apt => { if (dup(apt)) throw new Error('כבר קיימת דירה מספר ' + apt.number);
      if (apt.id) a = a.map(x => x.id === apt.id ? apt : x); else a.push(Object.assign({}, apt, { id: 'm' + (++n) }));
      return copy(); },
    deleteApartment: id => { a = a.filter(x => x.id !== id); return copy(); }
  };
})();

// ---------- שרת: Supabase ----------
function chk(r) {
  if (r.error) {
    if (r.error.code === '23505') throw new Error('כבר קיימת דירה עם המספר הזה');
    throw new Error(r.error.message);
  }
  return r;
}
const toRow = a => ({
  number: String(a.number).trim(), floor: Number(a.floor), direction: a.direction || null,
  type: a.type || 'רגילה', rooms: a.rooms === '' || a.rooms == null ? null : Number(a.rooms),
  parking: a.parking || null, storage: a.storage || null, notes: a.notes || null
});
const fromRow = r => ({
  id: r.id, number: r.number, floor: r.floor, direction: r.direction || '', type: r.type || 'רגילה',
  rooms: r.rooms == null ? '' : Number(r.rooms), parking: r.parking || '', storage: r.storage || '', notes: r.notes || ''
});
const Remote = {
  async getData() {
    const [b, a] = await Promise.all([
      sb.from('building').select('*').eq('id', 1).maybeSingle(),
      sb.from('apartments').select('*')
    ]);
    chk(b); chk(a);
    return {
      building: b.data ? { name: b.data.name, address: b.data.address || '', elevator: !!b.data.elevator } : {},
      apartments: a.data.map(fromRow)
    };
  },
  async saveBuilding(o) {
    chk(await sb.from('building').upsert({ id: 1, name: o.name, address: o.address, elevator: !!o.elevator }));
    return Remote.getData();
  },
  async generateApartments(list) {
    const c = chk(await sb.from('apartments').select('id', { count: 'exact', head: true }));
    if (c.count > 0) throw new Error('כבר קיימות דירות בבניין');
    chk(await sb.from('apartments').insert(list.map(toRow)));
    return Remote.getData();
  },
  async saveApartment(apt) {
    chk(apt.id ? await sb.from('apartments').update(toRow(apt)).eq('id', apt.id)
               : await sb.from('apartments').insert(toRow(apt)));
    return Remote.getData();
  },
  async deleteApartment(id) {
    chk(await sb.from('apartments').delete().eq('id', id));
    return Remote.getData();
  }
};

function api(name, ...args) {
  return new Promise((resolve, reject) => {
    try { Promise.resolve((IS_DEMO ? Mock : Remote)[name](...args)).then(resolve, reject); }
    catch (e) { reject(e); }
  });
}

// ---------- עזר ----------
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const floorName = f => Number(f) === 0 ? 'קרקע' : 'קומה ' + f;
const $ = id => document.getElementById(id);
function toast(msg) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), 2200);
}
function fail(e) { toast((e && e.message) || 'שגיאה'); }
function closeModal() { $('modal').innerHTML = ''; }
function opts(list, sel) { return list.map(v => `<option value="${esc(v)}" ${v === sel ? 'selected' : ''}>${v === '' ? '—' : esc(v)}</option>`).join(''); }

// ---------- תצוגה ראשית ----------
function render() {
  const b = state.building;
  $('hdr').innerHTML = `<div><b>${esc(b.name || 'ועד בית')}</b>${b.address ? `<small>${esc(b.address)}</small>` : ''}</div>`
    + (userEmail ? `<button class="logout" onclick="logout()">יציאה</button>` : '');
  const demo = IS_DEMO ? '<div class="demo">מצב תצוגה — הנתונים לא נשמרים. אחרי חיבור ל-Supabase הם יישמרו ויהיו משותפים לכל הוועד.</div>' : '';
  $('app').innerHTML = demo + (state.apartments.length ? buildingView() : wizardView());
}

// ---------- אשף הקמת בניין ----------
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

function wizardView() {
  const top = wiz.floors.filter(f => f.floor > 0).length;
  const plan = planApts();
  const floorsDesc = wiz.floors.slice().sort((x, y) => y.floor - x.floor);
  return `
  <div class="card">
    <h2>פרטי הבניין</h2>
    <label>שם הבניין</label><input value="${esc(wiz.name)}" oninput="wiz.name=this.value" placeholder="למשל: הרצל 12">
    <label>כתובת</label><input value="${esc(wiz.address)}" oninput="wiz.address=this.value">
    <label class="check"><input type="checkbox" ${wiz.elevator ? 'checked' : ''} onchange="wiz.elevator=this.checked"> יש מעלית</label>
  </div>
  <div class="card">
    <h2>קומות ודירות</h2>
    <div class="row">
      <div><label>קומות מגורים מעל הקרקע</label>
        <div class="stepper"><button onclick="setFloors(${top + 1})">+</button><span>${top}</span><button onclick="setFloors(${top - 1})">−</button></div></div>
    </div>
    <label class="check"><input type="checkbox" ${wiz.ground ? 'checked' : ''} onchange="setGround(this.checked)"> יש דירות בקומת הקרקע</label>
    <p class="muted">כמה דירות בכל קומה:</p>
    ${floorsDesc.map(f => `
      <div class="floor-row"><span>${floorName(f.floor)}</span>
        <div class="stepper"><button onclick="setCount(${f.floor},1)">+</button><span>${f.count}</span><button onclick="setCount(${f.floor},-1)">−</button></div>
      </div>`).join('')}
    <label>מספור הדירות</label>
    <div class="seg">
      <button class="${wiz.numbering === 'running' ? 'on' : ''}" onclick="wiz.numbering='running';render()">רץ: 1, 2, 3…</button>
      <button class="${wiz.numbering === 'floor' ? 'on' : ''}" onclick="wiz.numbering='floor';render()">לפי קומה: 101, 102…</button>
    </div>
    <p class="muted">סה״כ ${plan.length} דירות${plan.length ? ` · מספרים: ${plan.map(a => a.number).join(', ')}` : ''}</p>
    <p class="muted">אפשר לשנות כל מספר אחר כך בכרטיס הדירה.</p>
    <button class="btn block" onclick="createBuilding()" ${plan.length ? '' : 'disabled'}>צור את הבניין</button>
  </div>`;
}

function setFloors(n) {
  if (n < 0 || n > 60) return;
  const keep = {}; wiz.floors.forEach(f => keep[f.floor] = f.count);
  const floors = [];
  if (wiz.ground) floors.push({ floor: 0, count: keep[0] != null ? keep[0] : 2 });
  for (let i = 1; i <= n; i++) floors.push({ floor: i, count: keep[i] != null ? keep[i] : 3 });
  wiz.floors = floors; render();
}
function setGround(on) {
  wiz.ground = on;
  setFloors(wiz.floors.filter(f => f.floor > 0).length);
}
function setCount(floor, d) {
  const f = wiz.floors.find(x => x.floor === floor);
  f.count = Math.max(0, Math.min(20, f.count + d)); render();
}
function createBuilding() {
  if (!wiz.name.trim()) return toast('נא למלא שם בניין');
  api('saveBuilding', { name: wiz.name.trim(), address: wiz.address.trim(), elevator: wiz.elevator })
    .then(() => api('generateApartments', planApts()))
    .then(d => { state = d; render(); toast('הבניין נוצר'); })
    .catch(fail);
}

// ---------- תצוגת הבניין ----------
function buildingView() {
  const b = state.building;
  const byFloor = {};
  state.apartments.forEach(a => (byFloor[a.floor] = byFloor[a.floor] || []).push(a));
  const floors = Object.keys(byFloor).map(Number).sort((x, y) => y - x);
  const numSort = (x, y) => (parseFloat(x.number) - parseFloat(y.number)) || String(x.number).localeCompare(String(y.number));
  return `
  <div class="card">
    <div class="head-row"><h2>${esc(b.name || 'הבניין')}</h2><button class="btn2" onclick="editBuilding()">עריכה</button></div>
    <div class="summary">
      <div><b>${state.apartments.length}</b>דירות</div>
      <div><b>${floors.length}</b>קומות</div>
      <div><b>${b.elevator ? 'יש' : 'אין'}</b>מעלית</div>
    </div>
  </div>
  <div class="card">
    <div class="head-row"><h2>הדירות</h2><button class="btn2" onclick="openApt()">+ דירה</button></div>
    <p class="muted">לחץ על דירה כדי לערוך את הפרטים שלה.</p>
    ${floors.map(f => `
      <div class="floor"><div class="floor-label">${floorName(f)}</div>
        <div class="apts">${byFloor[f].sort(numSort).map(aptCell).join('')}</div>
      </div>`).join('')}
  </div>`;
}

function aptCell(a) {
  const meta = [a.rooms !== '' ? a.rooms + ' חד׳' : '', a.direction].filter(Boolean).join(' · ');
  return `<div class="apt" onclick="openApt('${esc(a.id)}')"><b>${esc(a.number)}</b>
    <div class="meta">${esc(meta) || '&nbsp;'}</div>
    ${a.type && a.type !== 'רגילה' ? `<span class="tag">${esc(a.type)}</span>` : ''}</div>`;
}

// ---------- עריכת דירה ----------
function openApt(id) {
  const a = state.apartments.find(x => x.id === id) ||
    { id: '', number: '', floor: '', direction: '', type: 'רגילה', rooms: '', parking: '', storage: '', notes: '' };
  $('modal').innerHTML = `
  <div class="sheet-bg" onclick="if(event.target===this)closeModal()"><div class="sheet">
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
    id: id, number: $('f_number').value.trim(), floor: $('f_floor').value,
    direction: $('f_direction').value, type: $('f_type').value, rooms: $('f_rooms').value,
    parking: $('f_parking').value.trim(), storage: $('f_storage').value.trim(), notes: $('f_notes').value.trim()
  };
  if (!apt.number) return toast('חסר מספר דירה');
  if (apt.floor === '' || isNaN(Number(apt.floor))) return toast('חסרה קומה');
  apt.floor = Number(apt.floor);
  apt.rooms = apt.rooms === '' ? '' : Number(apt.rooms);
  api('saveApartment', apt).then(d => { state = d; closeModal(); render(); toast('נשמר'); }).catch(fail);
}

function delApt(id) {
  const a = state.apartments.find(x => x.id === id);
  if (!confirm('למחוק את דירה ' + a.number + '?')) return;
  api('deleteApartment', id).then(d => { state = d; closeModal(); render(); toast('נמחק'); }).catch(fail);
}

// ---------- עריכת פרטי בניין ----------
function editBuilding() {
  const b = state.building;
  $('modal').innerHTML = `
  <div class="sheet-bg" onclick="if(event.target===this)closeModal()"><div class="sheet">
    <h2>פרטי הבניין</h2>
    <label>שם הבניין</label><input id="b_name" value="${esc(b.name)}">
    <label>כתובת</label><input id="b_address" value="${esc(b.address)}">
    <label class="check"><input id="b_elevator" type="checkbox" ${b.elevator ? 'checked' : ''}> יש מעלית</label>
    <div class="actions">
      <button class="btn" onclick="saveB()">שמירה</button>
      <button class="btn2" onclick="closeModal()">ביטול</button>
    </div>
  </div></div>`;
}
function saveB() {
  const o = { name: $('b_name').value.trim(), address: $('b_address').value.trim(), elevator: $('b_elevator').checked };
  if (!o.name) return toast('נא למלא שם בניין');
  api('saveBuilding', o).then(d => { state = d; closeModal(); render(); toast('נשמר'); }).catch(fail);
}

// ---------- כניסה ----------
function loginView(msg) {
  $('hdr').innerHTML = '<b>ועד בית</b>';
  $('app').innerHTML = `
  <div class="card">
    <h2>כניסה</h2>
    <p class="muted">הכנס את כתובת האימייל שלך, ונשלח אליך קישור כניסה.</p>
    <label>אימייל</label><input id="l_email" type="email" inputmode="email" autocomplete="email" dir="ltr">
    <button class="btn block" id="l_btn" onclick="sendLink()">שלח קישור כניסה</button>
    ${msg ? `<p class="muted">${msg}</p>` : ''}
  </div>`;
}
async function sendLink() {
  const email = $('l_email').value.trim();
  if (!email) return toast('נא להזין אימייל');
  $('l_btn').disabled = true;
  const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname } });
  if (error) { $('l_btn').disabled = false; return toast(error.message); }
  loginView('נשלח קישור ל-' + esc(email) + '. פתח אותו מהמייל באותו מכשיר.');
}
async function logout() { await sb.auth.signOut(); userEmail = ''; loginView(); }

function showError(e) { $('app').innerHTML = '<div class="card">שגיאה: ' + esc((e && e.message) || e) + '</div>'; }

async function start() {
  try {
    if (!IS_DEMO) {
      const { data } = await sb.auth.getSession();
      if (!data.session) return loginView();
      userEmail = data.session.user.email;
      const m = await sb.rpc('is_member');
      if (m.error) throw m.error;
      if (!m.data) {
        $('hdr').innerHTML = '<b>ועד בית</b><button class="logout" onclick="logout()">יציאה</button>';
        $('app').innerHTML = `<div class="card"><h2>אין הרשאה</h2><p class="muted">המשתמש ${esc(userEmail)} עדיין לא הוגדר כחבר ועד. בקש ממנהל המערכת להוסיף אותך.</p></div>`;
        return;
      }
    }
    state = await api('getData');
    render();
  } catch (e) { showError(e); }
}
start();
