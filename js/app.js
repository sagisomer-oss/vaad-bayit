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
let state = { buildings: [], apartments: [], contacts: [], submissions: [], dues: [], payments: [], reports: [], role: 'admin' };
let tab = 'pay'; // settings | apts | pay
let currentId = store('get', 'vaad.building');
let mode = 'view'; // view | wizard
let page = { name: 'building' }; // building | apt
let wiz = null;
let selMode = false;
let sel = new Set();

function store(op, k, v) {
  try { return op === 'get' ? localStorage.getItem(k) : localStorage.setItem(k, v); } catch (e) { return null; }
}
const current = () => state.buildings.find(b => b.id === currentId) || state.buildings[0];
const aptsOf = id => state.apartments.filter(a => a.building_id === id);
const contactsOf = aid => state.contacts.filter(c => c.apartment_id === aid);
const pendingOf = aid => state.submissions.filter(s => s.apartment_id === aid && s.status === 'pending');
const pendingInBuilding = bid => { const ids = new Set(aptsOf(bid).map(a => a.id)); return state.submissions.filter(s => s.status === 'pending' && ids.has(s.apartment_id)); };
const today = () => new Date().toISOString().slice(0, 10);
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'x' + Math.random().toString(36).slice(2) + Date.now().toString(36));

// ===================== נתונים: מצב תצוגה =====================
const Mock = (() => {
  let B = [], A = [], C = [], S = [], D = [], P = [], R = [], n = 0;
  const id = () => 'm' + (++n);
  const copy = () => JSON.parse(JSON.stringify({ buildings: B, apartments: A, contacts: C, submissions: S, dues: D, payments: P, reports: R.filter(r => r.status === 'pending'), role: 'admin' }));
  const dup = apt => A.some(x => x.building_id === apt.building_id && String(x.number) === String(apt.number).trim() && x.id !== apt.id);
  const blankApt = { family_name: '', is_rented: false, payer: 'owner' };
  const infoApt = a => ({ number: a.number, floor: a.floor, needs_parking: !a.parking, needs_storage: !a.storage });
  return {
    getData: () => copy(),
    createBuilding: (o, list) => {
      const b = Object.assign({ id: id(), invite_token: uuid(), billing_start: today().slice(0, 7) + '-01', billing_frequency: 'monthly', payment_methods: ['bank'], allowed_frequencies: ['monthly'], payment_info: '', bank_name: '', bank_branch: '', bank_account: '', bank_holder: '', bit_phone: '' }, o); B.push(b);
      list.forEach(x => A.push(Object.assign({}, blankApt, x, { id: id(), building_id: b.id, invite_token: uuid() })));
      return Object.assign(copy(), { newId: b.id });
    },
    saveBuilding: (bid, o) => { B = B.map(b => b.id === bid ? Object.assign({}, b, o) : b); return copy(); },
    deleteBuilding: bid => { B = B.filter(b => b.id !== bid); A = A.filter(a => a.building_id !== bid); return copy(); },
    saveApartment: apt => {
      if (dup(apt)) throw new Error('כבר קיימת דירה מספר ' + apt.number);
      if (apt.id) A = A.map(x => x.id === apt.id ? Object.assign({}, x, apt) : x);
      else A.push(Object.assign({}, blankApt, apt, { id: id(), invite_token: uuid() }));
      return copy();
    },
    deleteApartment: aid => { A = A.filter(x => x.id !== aid); C = C.filter(c => c.apartment_id !== aid); return copy(); },
    bulkUpdate: (ids, patch) => { A = A.map(x => ids.includes(x.id) ? Object.assign({}, x, patch) : x); return copy(); },
    saveContact: c => {
      if (c.is_primary) C = C.map(x => x.apartment_id === c.apartment_id ? Object.assign({}, x, { is_primary: false }) : x);
      if (c.id) C = C.map(x => x.id === c.id ? Object.assign({}, x, c) : x);
      else C.push(Object.assign({ active: true, left_at: null }, c, { id: id() }));
      return copy();
    },
    contactLeft: cid => { C = C.map(x => x.id === cid ? Object.assign({}, x, { active: false, is_primary: false, left_at: today() }) : x); return copy(); },
    deleteContact: cid => { C = C.filter(x => x.id !== cid); return copy(); },
    newToken: (kind, rid) => {
      if (kind === 'building') B = B.map(b => b.id === rid ? Object.assign({}, b, { invite_token: uuid() }) : b);
      else A = A.map(a => a.id === rid ? Object.assign({}, a, { invite_token: uuid() }) : a);
      return copy();
    },
    inviteInfo: tok => {
      const a = A.find(x => x.invite_token === tok);
      if (a) {
        const b = B.find(x => x.id === a.building_id);
        const current = a.invite_prefill ? { family_name: a.family_name, is_rented: a.is_rented, parking: a.parking, storage: a.storage,
          plan: { method: a.preferred_method, frequency: a.pay_frequency, standing: a.standing_order, so_day: a.so_day, so_end: a.so_end },
          contacts: C.filter(c => c.apartment_id === a.id && c.active).map(c => ({ name: c.name, phone: c.phone, email: c.email, role: c.role })) } : null;
        return { mode: 'apartment', building: b, apartments: [Object.assign(infoApt(a), { exempt: !!a.dues_exempt })], current };
      }
      const b = B.find(x => x.invite_token === tok);
      if (b) return { mode: 'building', building: b, apartments: A.filter(x => x.building_id === b.id).map(infoApt) };
      // מצב תצוגה בדף חדש: בניין לדוגמה
      return { mode: 'building', building: { name: 'בניין לדוגמה', emoji: '🌻', color: 'violet', payment_methods: ['bank', 'standing', 'bit'],
        allowed_frequencies: ['monthly', 'quarterly', 'annual'], bank_name: 'הפועלים', bank_branch: '600', bank_account: '123456', bank_holder: 'ועד הבית' },
        apartments: [1, 2, 3, 4, 5, 6].map(k => ({ number: String(k), floor: Math.ceil(k / 2), needs_parking: k % 2 === 1, needs_storage: true })) };
    },
    submitInvite: (tok, number, payload) => {
      let a = A.find(x => x.invite_token === tok);
      if (!a) { const b = B.find(x => x.invite_token === tok); if (b) a = A.find(x => x.building_id === b.id && x.number === number); }
      if (a) S.push({ id: id(), apartment_id: a.id, payload, status: 'pending', created_at: new Date().toISOString() });
      return true;
    },
    approveSubmission: (sid, replace) => {
      const s = S.find(x => x.id === sid); const p = s.payload;
      A = A.map(a => a.id !== s.apartment_id ? a : Object.assign({}, a, {
        family_name: p.family_name || a.family_name, is_rented: p.is_rented != null ? p.is_rented : a.is_rented,
        payer: p.payer || a.payer, parking: a.parking || p.parking || '', storage: a.storage || p.storage || '' },
        p.plan && p.plan.method ? { preferred_method: p.plan.method === 'standing' ? 'bank' : p.plan.method, pay_frequency: p.plan.frequency || a.pay_frequency,
          standing_order: !!p.plan.standing || p.plan.method === 'standing',
          so_day: p.plan.standing ? p.plan.so_day || null : null, so_end: p.plan.standing ? p.plan.so_end || null : null } : {},
        p.mode === 'update' ? { parking: p.parking || '', storage: p.storage || '' } : {}, { invite_prefill: false }));
      if (p.mode === 'update' && !replace) {
        const ph = (p.contacts || []).map(c => String(c.phone || '').replace(/\D/g, '')).filter(Boolean);
        C = C.map(c => c.apartment_id === s.apartment_id && c.active && !ph.includes(String(c.phone || '').replace(/\D/g, '')) ? Object.assign({}, c, { active: false, is_primary: false, left_at: today() }) : c);
      }
      if (replace) C = C.map(c => c.apartment_id === s.apartment_id && c.active ? Object.assign({}, c, { active: false, is_primary: false, left_at: today() }) : c);
      let hasPrimary = C.some(c => c.apartment_id === s.apartment_id && c.active && c.is_primary);
      (p.contacts || []).forEach(c => {
        const digits = x => String(x || '').replace(/\D/g, '');
        const ex = C.find(x => x.apartment_id === s.apartment_id && x.active && c.phone && digits(x.phone) === digits(c.phone));
        if (ex) Object.assign(ex, { name: c.name, email: c.email || ex.email, role: c.role || ex.role });
        else { C.push({ id: id(), apartment_id: s.apartment_id, name: c.name, phone: c.phone, email: c.email || '', role: c.role, is_primary: !hasPrimary, active: true, left_at: null }); hasPrimary = true; }
      });
      s.status = 'approved';
      return copy();
    },
    setInvitePrefill: (aid, v) => { A = A.map(a => a.id === aid ? Object.assign({}, a, { invite_prefill: v }) : a); return copy(); },
    rejectSubmission: sid => { S.find(x => x.id === sid).status = 'rejected'; return copy(); },
    saveBilling: (bid, o) => { B = B.map(b => b.id === bid ? Object.assign({}, b, o) : b); return copy(); },
    setDues: list => {
      list.forEach(r => { D = D.filter(x => !(x.apartment_id === r.apartment_id && x.effective_from === r.effective_from)); D.push(Object.assign({ id: id() }, r)); });
      return copy();
    },
    addPayment: p => { const pid = id(); P.push(Object.assign({ id: pid, created_at: new Date().toISOString(), created_by: 'demo@vaad', voided_at: null }, p)); return Object.assign(copy(), { newId: pid }); },
    payLinkInfo: tok => {
      const a = A.find(x => x.invite_token === tok);
      if (!a) return { building: { name: 'בניין לדוגמה', emoji: '🌻', color: 'violet', bank_name: 'בנק הפועלים', bank_branch: '600', bank_account: '123456', bank_holder: 'ועד הבית', bit_phone: '050-0000000', payment_methods: ['bank', 'bit', 'standing'] }, apartment: { number: '4', preferred_method: 'bank' } };
      const b = B.find(x => x.id === a.building_id);
      return { building: b, apartment: { number: a.number, preferred_method: a.preferred_method } };
    },
    submitPaymentReport: (tok, payload) => {
      const a = A.find(x => x.invite_token === tok);
      if (a) R.push(Object.assign({ id: id(), apartment_id: a.id, status: 'pending', created_at: new Date().toISOString() }, payload));
      return true;
    },
    resolveReport: (rid, status, paymentId) => { R = R.map(r => r.id === rid ? Object.assign({}, r, { status, payment_id: paymentId || null }) : r); return copy(); },
    voidPayment: (pid, reason) => { P = P.map(x => x.id === pid ? Object.assign({}, x, { voided_at: new Date().toISOString(), void_reason: reason }) : x); return copy(); }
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
const fromB = r => ({ id: r.id, name: r.name, address: r.address || '', elevator: !!r.elevator, emoji: r.emoji || '🏢', color: r.color || 'violet', invite_token: r.invite_token,
  billing_start: r.billing_start || today().slice(0, 7) + '-01', billing_frequency: r.billing_frequency || 'monthly', payment_methods: r.payment_methods || ['bank'], payment_info: r.payment_info || '', allowed_frequencies: r.allowed_frequencies || null,
  bank_name: r.bank_name || '', bank_branch: r.bank_branch || '', bank_account: r.bank_account || '', bank_holder: r.bank_holder || '', bit_phone: r.bit_phone || '' });
const toRow = a => ({
  building_id: a.building_id, number: String(a.number).trim(), floor: Number(a.floor), direction: a.direction || null,
  type: a.type || 'רגילה', rooms: a.rooms === '' || a.rooms == null ? null : Number(a.rooms),
  parking: a.parking || null, storage: a.storage || null, notes: a.notes || null,
  family_name: a.family_name || null, is_rented: !!a.is_rented, payer: a.payer === 'tenant' ? 'tenant' : 'owner', preferred_method: a.preferred_method || null,
  pay_frequency: a.pay_frequency || null, so_day: a.so_day ? Number(a.so_day) : null, so_end: a.so_end || null,
  dues_exempt: !!a.dues_exempt, exempt_reason: a.exempt_reason || null, standing_order: !!a.standing_order
});
const fromRow = r => ({
  id: r.id, building_id: r.building_id, number: r.number, floor: r.floor, direction: r.direction || '', type: r.type || 'רגילה',
  rooms: r.rooms == null ? '' : Number(r.rooms), parking: r.parking || '', storage: r.storage || '', notes: r.notes || '',
  family_name: r.family_name || '', is_rented: !!r.is_rented, payer: r.payer || 'owner', invite_token: r.invite_token, preferred_method: r.preferred_method || '',
  pay_frequency: r.pay_frequency || '', so_day: r.so_day || '', so_end: r.so_end || '',
  dues_exempt: !!r.dues_exempt, exempt_reason: r.exempt_reason || '', standing_order: !!r.standing_order || r.preferred_method === 'standing'
});
const fromC = r => ({ id: r.id, apartment_id: r.apartment_id, name: r.name, phone: r.phone || '', email: r.email || '', role: r.role,
  is_primary: !!r.is_primary, active: !!r.active, left_at: r.left_at });
const Remote = {
  async getData() {
    const [b, a, c, s, d, p, r, pr] = await Promise.all([
      sb.from('buildings').select('*').order('created_at'),
      sb.from('apartments').select('*'),
      sb.from('contacts').select('*').order('created_at'),
      sb.from('submissions').select('*').eq('status', 'pending').order('created_at'),
      sb.from('apartment_dues').select('*'),
      sb.from('payments').select('*').order('received_at'),
      sb.rpc('my_role'),
      sb.from('payment_reports').select('*').eq('status', 'pending').order('created_at')
    ]);
    chk(b); chk(a); chk(c); chk(s); chk(d); chk(p); chk(r); chk(pr);
    return { buildings: b.data.map(fromB), apartments: a.data.map(fromRow), contacts: c.data.map(fromC), submissions: s.data,
      dues: d.data, payments: p.data, reports: pr.data, role: r.data || 'member' };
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
  },
  async saveContact(c) {
    const row = { apartment_id: c.apartment_id, name: c.name, phone: c.phone || null, email: c.email || null, role: c.role, is_primary: !!c.is_primary };
    if (c.is_primary) chk(await sb.from('contacts').update({ is_primary: false }).eq('apartment_id', c.apartment_id));
    chk(c.id ? await sb.from('contacts').update(row).eq('id', c.id) : await sb.from('contacts').insert(row));
    return Remote.getData();
  },
  async contactLeft(cid) { chk(await sb.from('contacts').update({ active: false, is_primary: false, left_at: today() }).eq('id', cid)); return Remote.getData(); },
  async deleteContact(cid) { chk(await sb.from('contacts').delete().eq('id', cid)); return Remote.getData(); },
  async newToken(kind, rid) {
    chk(await sb.from(kind === 'building' ? 'buildings' : 'apartments').update({ invite_token: uuid() }).eq('id', rid));
    return Remote.getData();
  },
  async inviteInfo(tok) { return chk(await sb.rpc('invite_info', { p_token: tok })).data; },
  async submitInvite(tok, number, payload) {
    return chk(await sb.rpc('submit_invite', { p_token: tok, p_number: number, p_payload: payload })).data;
  },
  async approveSubmission(sid, replace) { chk(await sb.rpc('approve_submission', { p_id: sid, p_replace: !!replace })); return Remote.getData(); },
  async saveBilling(bid, o) { chk(await sb.from('buildings').update(o).eq('id', bid)); return Remote.getData(); },
  async setDues(list) { chk(await sb.from('apartment_dues').upsert(list, { onConflict: 'apartment_id,effective_from' })); return Remote.getData(); },
  async addPayment(p) {
    const r = chk(await sb.from('payments').insert({ apartment_id: p.apartment_id, amount: p.amount, received_at: p.received_at, method: p.method,
      reference: p.reference || null, notes: p.notes || null }).select('id').single());
    return Object.assign(await Remote.getData(), { newId: r.data.id });
  },
  async payLinkInfo(tok) { return chk(await sb.rpc('pay_link_info', { p_token: tok })).data; },
  async submitPaymentReport(tok, payload) { return chk(await sb.rpc('submit_payment_report', { p_token: tok, p_payload: payload })).data; },
  async resolveReport(rid, status, paymentId) {
    chk(await sb.from('payment_reports').update({ status, payment_id: paymentId || null, reviewed_at: new Date().toISOString(), reviewed_by: userEmail }).eq('id', rid));
    return Remote.getData();
  },
  async voidPayment(pid, reason) {
    chk(await sb.from('payments').update({ voided_at: new Date().toISOString(), voided_by: userEmail, void_reason: reason || null }).eq('id', pid));
    return Remote.getData();
  },
  async setInvitePrefill(aid, v) { chk(await sb.from('apartments').update({ invite_prefill: !!v }).eq('id', aid)); return Remote.getData(); },
  async rejectSubmission(sid) {
    chk(await sb.from('submissions').update({ status: 'rejected', reviewed_at: new Date().toISOString(), reviewed_by: userEmail }).eq('id', sid));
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
const floorShort = f => Number(f) === 0 ? 'קרקע' : '<span>קומה</span><b class="fl-n">' + f + '</b>';
const $ = id => document.getElementById(id);
function toast(msg) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), 2400);
}
function fail(e) { toast((e && e.message) || 'שגיאה'); }
function closeModal() { const open = !!$('modal').firstElementChild; $('modal').innerHTML = ''; if (open && modalNav) { modalNav = false; navLeave(); } }

// ===================== כפתור "אחורה" ושינויים שלא נשמרו =====================
// כל מסך או חלון שנפתח מוסיף רשומה להיסטוריה, כך שכפתור "אחורה" של הטלפון סוגר אותו.
let modalNav = false, modalSnap = '', modalTitle = '';
function navEnter() {
  if (history.state && history.state.stale) history.replaceState({ lvl: 1 }, '');
  else history.pushState({ lvl: 1 }, '');
}
function navLeave() { history.replaceState({ stale: true }, ''); }
function formSnap() {
  const m = $('modal');
  return [...m.querySelectorAll('input,select,textarea')].map(e => e.type === 'checkbox' ? e.checked : e.value).join('\u0001') + '|' +
    [...m.querySelectorAll('.sw.on, .on')].map(e => e.id || e.dataset.k || e.dataset.n || e.textContent).join(',');
}
function isDirty() { return modalNav && !!$('modal').firstElementChild && formSnap() !== modalSnap; }
function cancelModal() {
  if (isDirty() && !confirm('יש שינויים שלא נשמרו. לצאת בלי לשמור? השינויים יימחקו.')) return;
  closeModal();
}
function watchModal() {
  new MutationObserver(() => {
    const m = $('modal');
    if (!m.firstElementChild) return;
    const t = (m.querySelector('h2') || {}).textContent || '';
    if (!modalNav) { modalNav = true; navEnter(); modalSnap = formSnap(); modalTitle = t; }
    else if (t !== modalTitle) { modalSnap = formSnap(); modalTitle = t; }
  }).observe($('modal'), { childList: true });
  window.addEventListener('popstate', () => {
    if (modalNav && $('modal').firstElementChild) {
      if (isDirty() && !confirm('יש שינויים שלא נשמרו. לצאת בלי לשמור? השינויים יימחקו.')) { navEnter(); return; }
      modalNav = false; $('modal').innerHTML = ''; return;
    }
    if (wiz && (mode === 'wizard' || !state.buildings.length)) {
      if (wiz.step > 1) return wzBack(true);
      if (state.buildings.length) return cancelWizard(true);
      return;
    }
    if (page.name !== 'building') { page = pageStack.pop() || { name: 'building' }; render(); }
  });
}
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
  if (page.name === 'apt') return renderAptPage();
  if (page.name === 'aptset') return renderAptSettings();
  if (page.name === 'res') return renderResidentPage();
  renderBuilding();
}

// ===================== אשף הקמת בניין =====================
function newWizard() {
  wiz = { step: 1, name: '', address: '', emoji: '🏢', color: 'violet', elevator: false, ground: false,
    numbering: 'running', floors: [{ floor: 1, count: 3 }, { floor: 2, count: 3 }, { floor: 3, count: 4 }], pop: null };
}
function startNewBuilding() { closeModal(); newWizard(); mode = 'wizard'; navEnter(); render(); }
function wizDirty() { return wiz && (wiz.step > 1 || wiz.name.trim() || wiz.address.trim()); }
function cancelWizard(fromBack) {
  if (wizDirty() && !confirm('יש שינויים שלא נשמרו. לצאת בלי לשמור? השינויים יימחקו.')) { if (fromBack) navEnter(); return; }
  wiz = null; mode = 'view'; if (!fromBack) navLeave(); render();
}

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
  wiz.step++; navEnter(); render(); window.scrollTo(0, 0);
}
function wzBack(fromBack) { if (wiz.step > 1) { wiz.step--; if (!fromBack) navLeave(); render(); } }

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
    <div class="hdr-actions">${bellButton(b)}${userEmail ? '<button class="logout" onclick="logout()">יציאה</button>' : ''}</div>`;
}
function renderSubHeader(title, sub) {
  $('hdr').style.display = '';
  $('hdr').innerHTML = `
    <button class="back" onclick="goBack()">→</button>
    <div class="hdr-title"><b>${title}</b><small>${sub}</small></div>
    <span style="width:40px"></span>`;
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
const demoBar = () => IS_DEMO ? '<div class="demo">מצב תצוגה, הנתונים לא נשמרים</div>' : '';

function renderBuilding() {
  const b = current();
  currentId = b.id;
  setTheme(b.color);
  renderHeader(b);
  const T = [['settings', '⚙️ הגדרות'], ['apts', '🏢 דירות'], ['pay', '💰 גבייה']];
  const tabs = selMode ? '' : `<div class="tabs">${T.map(([k, l]) => `<button class="${tab === k ? 'on' : ''}" onclick="tab='${k}';selMode=false;render()">${l}</button>`).join('')}</div>`;
  let body;
  if (tab === 'settings') body = settingsView(b);
  else if (tab === 'apts') body = statusApts(b);
  else body = collectionView(b);
  $('app').innerHTML = demoBar() + tabs + body;
}

function floorsGrid(L, cell, tappable) {
  return L.floors.length ? L.floors.map(f => `
    <div class="floor"><div class="floor-label ${tappable ? 'tappable' : ''}" ${tappable ? `onclick="toggleFloor(${f})"` : ''}>${floorShort(f)}</div>
      <div class="apts">${L.byFloor[f].map(cell).join('')}</div>
    </div>`).join('') : '<p class="muted">עדיין אין דירות.</p>';
}

// ---------- סטטוס: דירות ----------
function statusApts(b) {
  const L = layout(b.id);
  const withC = L.apts.filter(a => contactsOf(a.id).some(c => c.active)).length;
  return `
  <div class="stats">
    <div><b>${L.apts.length}</b><span>דירות</span></div>
    <div><b>${withC}</b><span>עם פרטי קשר</span></div>
    <div><b>${L.floors.length}</b><span>קומות</span></div>
  </div>
  <div class="card">
    <div class="head-row"><h2>הדירות</h2></div>
    <p class="muted">לחץ על דירה כדי לראות את המצב שלה</p>
    ${floorsGrid(L, statusCell, false)}
    <div class="legend"><span class="lg ok"></span>שולם <span class="lg partial"></span>חלקי <span class="lg late"></span>חוב <span class="lg flex"></span>צפוי</div>
  </div>`;
}
function statusCell(a) {
  const pst = hasRate(a.id) && !a.dues_exempt ? STATUS[ledger(a, current()).status].c : '';
  return `<div class="apt ${pst ? 'pay-' + pst : ''}" onclick="goApt('${esc(a.id)}')"><b>${esc(a.number)}</b>
    ${a.family_name ? `<div class="fam">${esc(a.family_name).replace(/([\/\-־,])/g, '$1&#8203;')}</div>` : '<div class="meta">&nbsp;</div>'}
    ${a.dues_exempt ? '<span class="tag">פטורה</span>' : ''}</div>`;
}

// ---------- הגדרות ----------
let stab = 'building';
function settingsView(b) {
  const S = [['building', '🏢 בניין'], ['apts', '🚪 דירות'], ['res', '👥 דיירים']];
  const sub = selMode ? '' : `<div class="subtabs">${S.map(([k, l]) => `<button class="${stab === k ? 'on' : ''}" onclick="stab='${k}';selMode=false;render()">${l}</button>`).join('')}</div>`;
  if (stab === 'apts') return sub + settingsApts(b);
  if (stab === 'res') return sub + settingsResidents(b);
  return sub + settingsBuilding(b);
}
const row = (k, v, cls = '') => `<div class="drow"><span>${k}</span><b class="${cls}">${v}</b></div>`;

function settingsBuilding(b) {
  const L = layout(b.id);
  const bank = b.bank_account ? `${esc(b.bank_name || 'בנק')}${b.bank_branch ? ', סניף ' + esc(b.bank_branch) : ''}, <span dir="ltr">${esc(b.bank_account)}</span>` : '';
  return `
  <div class="card">
    <div class="head-row"><h2>${b.emoji} פרטי הבניין</h2><button class="edit-ic" onclick="editBuilding()" aria-label="עריכה">✏️</button></div>
    ${row('שם', esc(b.name))}
    ${row('כתובת', b.address ? esc(b.address) : '—')}
    ${row('מעלית', b.elevator ? 'יש' : 'אין')}
  </div>
  <div class="card">
    <div class="head-row"><h2>🏗️ מבנה</h2></div>
    ${row('קומות', L.floors.length)}
    ${row('דירות', L.apts.length)}
    ${L.floors.map(f => row(floorName(f), L.byFloor[f].length + ' דירות · ' + L.byFloor[f].map(a => esc(a.number)).join(', '))).join('')}
    <button class="btn2 block" onclick="openApt()">+ הוספת דירה</button>
  </div>
  <div class="card">
    <div class="head-row"><h2>💰 גבייה</h2>${canPay() ? '<button class="edit-ic" onclick="openBillingSettings()" aria-label="עריכה">✏️</button>' : ''}</div>
    ${row('מתחילים לגבות', monthLong(b.billing_start.slice(0, 7)))}
    ${row('תדירויות מותרות', allowedFreqs(b).map(k => FREQ[k].l).join(', '))}
    ${row('אמצעי תשלום', allowedMethods(b).map(k => METHODS[k]).join(', '))}
    ${row('חשבון בנק', bank || 'לא הוגדר', bank ? '' : 'missing')}
    ${b.bit_phone ? row('ביט / פייבוקס', `<span dir="ltr">${esc(b.bit_phone)}</span>`) : ''}
    ${canPay() ? '<button class="btn2 block" onclick="openDuesTemplate()">🏷️ תבנית תעריפים</button>' : ''}
  </div>
  <button class="share-row" onclick="shareBuilding()"><span>🔗</span><div><b>קישור למילוי פרטים לכל הבניין</b><small>לשליחה בקבוצת הוואטסאפ של הבניין</small></div><span class="chev">‹</span></button>`;
}

function settingsApts(b) {
  const L = layout(b.id);
  const posChips = selMode && L.maxPos > 1 ? `
    <div class="chips"><span class="chips-lbl">בחר לפי מיקום בקומה:</span>
      ${Array.from({ length: L.maxPos }, (_, i) => `<button class="chip ${posAllSelected(L.byFloor, L.floors, i) ? 'on' : ''}" onclick="togglePos(${i})">${i + 1}</button>`).join('')}
    </div>` : '';
  return `
  <div class="card">
    <div class="head-row"><h2>הגדרות דירות</h2>
      <div class="head-actions">${selMode ? '' : '<button class="btn2" onclick="enterSel()">☑️ עריכה מרובה</button><button class="btn2" onclick="openApt()">+ דירה</button>'}</div></div>
    <p class="muted">${selMode ? 'סמן דירות, או לחץ על שם קומה כדי לסמן את כולה' : 'לחץ על דירה כדי לערוך את ההגדרות שלה'}</p>
    ${posChips}
    ${floorsGrid(L, settingsCell, selMode)}
  </div>
  ${selMode ? `<div class="selbar"><span><b>${sel.size}</b> נבחרו</span>
      <button class="btn2" onclick="exitSel()">ביטול</button>
      <button class="btn" onclick="openBulk()" ${sel.size ? '' : 'disabled'}>עדכון</button></div>` : ''}`;
}
function settingsCell(a) {
  const meta = [a.rooms !== '' ? a.rooms + ' חד׳' : '', a.direction].filter(Boolean).map(esc).join('<br>');
  const on = selMode && sel.has(a.id);
  const rate = a.dues_exempt ? 'פטורה' : hasRate(a.id) ? nis(rateFor(a.id, curMonth()) || rateFor(a.id, current().billing_start.slice(0, 7))) : '';
  return `<div class="apt ${on ? 'sel' : ''}" onclick="${selMode ? `toggleApt('${esc(a.id)}')` : `goAptSet('${esc(a.id)}')`}">
    ${on ? '<span class="check">✓</span>' : ''}<b>${esc(a.number)}</b>
    <div class="meta">${meta || '&nbsp;'}</div>
    ${rate ? `<span class="tag">${rate}</span>` : ''}</div>`;
}

function settingsResidents(b) {
  const apts = layout(b.id).apts.slice().sort((x, y) => parseFloat(x.number) - parseFloat(y.number));
  const withC = apts.filter(a => contactsOf(a.id).some(c => c.active)).length;
  const pend = pendingInBuilding(b.id).length;
  const pct = apts.length ? Math.round(withC / apts.length * 100) : 0;
  return `
  <div class="card residents">
    <div class="head-row"><h2>👥 דיירים</h2><span class="muted">${withC} מתוך ${apts.length} דירות עם פרטי קשר</span></div>
    <div class="progress"><span style="width:${pct}%"></span></div>
    <div class="res-actions">
      <button class="btn2" onclick="shareBuilding()">🔗 קישור לבניין</button>
      <button class="${pend ? 'btn' : 'btn2'}" onclick="openInbox()">📥 ממתינים${pend ? ` <span class="badge">${pend}</span>` : ''}</button>
    </div>
  </div>
  <div class="card">
    ${apts.map(a => {
      const cs = contactsOf(a.id).filter(c => c.active);
      const p = pendingOf(a.id).length;
      return `<div class="prow" onclick="goRes('${esc(a.id)}')">
        <span class="pnum st-none">${esc(a.number)}</span>
        <div class="pinfo"><b>${a.family_name ? esc(a.family_name) : '<span class="muted">ללא שם משפחה</span>'}</b>
          <small>${cs.length ? cs.length + ' אנשי קשר' + (a.is_rented ? ' · מושכרת' : '') : 'אין אנשי קשר'}</small></div>
        ${p ? `<span class="chip-st st-partial">📥 ${p}</span>` : ''}
        <span class="chev">‹</span>
      </div>`;
    }).join('')}
  </div>`;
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
  <div class="sheet-bg" onclick="if(event.target===this)cancelModal()"><div class="sheet">
    <div class="grip"></div>
    <h2>עדכון ${sel.size} דירות</h2>
    <p class="muted">רק שדות שתשנה יעודכנו. השאר נשארים כמו שהם.</p>
    <div class="row">
      <div><label>כיוון</label><select id="k_direction"><option value="${KEEP}">ללא שינוי</option>${opts(DIRECTIONS, null)}</select></div>
      <div><label>חדרים</label><input id="k_rooms" type="number" step="0.5" min="1" inputmode="decimal" placeholder="ללא שינוי"></div>
    </div>
    <label>סוג דירה</label><select id="k_type"><option value="${KEEP}">ללא שינוי</option>${opts(TYPES, null)}</select>
    ${canPay() ? `<div class="row"><div><label>דמי ועד חודשיים (₪)</label><input id="k_dues" type="number" inputmode="decimal" min="0" step="0.01" placeholder="ללא שינוי"></div>
      <div><label>החל מחודש</label><input id="k_from" type="month" value="${curMonth()}"></div></div>` : ''}
    <div class="actions">
      <button class="btn" onclick="saveBulk()">עדכון ✓</button>
      <button class="btn2" onclick="cancelModal()">ביטול</button>
    </div>
  </div></div>`;
}
function saveBulk() {
  const patch = {};
  const d = $('k_direction').value, t = $('k_type').value, r = $('k_rooms').value;
  if (d !== '__keep') patch.direction = d;
  if (t !== '__keep') patch.type = t;
  if (r !== '') patch.rooms = Number(r);
  const duesEl = $('k_dues');
  const duesList = duesEl && duesEl.value !== '' ? [...sel].map(id => ({ apartment_id: id, amount: Number(duesEl.value),
    effective_from: (hasRate(id) ? $('k_from').value : current().billing_start.slice(0, 7)) + '-01' })) : [];
  if (!Object.keys(patch).length && !duesList.length) return toast('לא שינית אף שדה');
  const n = sel.size;
  (Object.keys(patch).length ? api('bulkUpdate', [...sel], patch) : Promise.resolve(state))
    .then(dt => duesList.length ? (state = dt, api('setDues', duesList)) : dt).then(dt => {
    state = dt; closeModal(); sel = new Set(); render(); toast(`עודכנו ${n} דירות ✓`);
  }).catch(fail);
}

// ===================== החלפת בניין =====================
function openSwitcher() {
  $('modal').innerHTML = `
  <div class="sheet-bg" onclick="if(event.target===this)cancelModal()"><div class="sheet">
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
function pickBuilding(id) { page = { name: 'building' }; pageStack = []; selMode = false; sel = new Set(); currentId = id; store('set', 'vaad.building', id); closeModal(); render(); }

// ===================== עריכת דירה =====================
function openApt(id) {
  const a = state.apartments.find(x => x.id === id) ||
    { id: '', number: '', floor: '', direction: '', type: 'רגילה', rooms: '', parking: '', storage: '', notes: '', family_name: '', is_rented: false, payer: 'owner' };
  $('modal').innerHTML = `
  <div class="sheet-bg" onclick="if(event.target===this)cancelModal()"><div class="sheet">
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
    ${a.id ? `<button class="link-danger" onclick="delApt('${esc(a.id)}')">מחיקת הדירה</button>` : ''}
    <div class="stack">
      <button class="btn2" onclick="cancelModal()">ביטול</button>
      <button class="btn" onclick="saveApt('${esc(a.id)}')">שמירה</button>
    </div>
  </div></div>`;
}

function saveApt(id) {
  const prev = state.apartments.find(x => x.id === id) || {};
  const apt = Object.assign({}, prev, {
    invite_token: prev.invite_token, family_name: prev.family_name || '', is_rented: !!prev.is_rented,
    payer: prev.payer || 'owner',
    id: id, building_id: currentId, number: $('f_number').value.trim(), floor: $('f_floor').value,
    direction: $('f_direction').value, type: $('f_type').value, rooms: $('f_rooms').value,
    parking: $('f_parking').value.trim(), storage: $('f_storage').value.trim(), notes: $('f_notes').value.trim()
  });
  if (!apt.number) return toast('חסר מספר דירה');
  if (apt.floor === '' || isNaN(Number(apt.floor))) return toast('חסרה קומה');
  apt.floor = Number(apt.floor);
  apt.rooms = apt.rooms === '' ? '' : Number(apt.rooms);
  api('saveApartment', apt).then(d => { state = d; closeModal(); render(); toast('נשמר ✓'); }).catch(fail);
}

function delApt(id) {
  const a = state.apartments.find(x => x.id === id);
  if (!confirm('למחוק את דירה ' + a.number + '?')) return;
  api('deleteApartment', id).then(d => { state = d; page = { name: 'building' }; pageStack = []; closeModal(); render(); toast('נמחק'); }).catch(fail);
}

// ===================== ניווט בין עמודים =====================
const ROLES = { owner: 'בעלים', tenant: 'שוכר/ת', family: 'בן/בת משפחה' };
const waNum = p => { let d = String(p || '').replace(/\D/g, ''); if (d.startsWith('0')) d = '972' + d.slice(1); return d; };
const telHref = p => 'tel:' + String(p || '').replace(/[^\d+]/g, '');
const inviteUrl = tok => location.origin + location.pathname + '?invite=' + encodeURIComponent(tok);

let pageStack = [];
function goPage(p) { closeModal(); pageStack.push(page); page = p; navEnter(); render(); window.scrollTo(0, 0); }
function goApt(id) { goPage({ name: 'apt', id }); }
function goAptSet(id) { goPage({ name: 'aptset', id }); }
function goRes(id) { goPage({ name: 'res', id }); }
function goBack() { closeModal(); page = pageStack.pop() || { name: 'building' }; navLeave(); render(); }
function goBuilding() { goBack(); }
function shareFromSheet(aid) {
  if (isDirty() && !confirm('יש שינויים שלא נשמרו. להמשיך בלי לשמור? השינויים יימחקו.')) return;
  shareApt(aid);
}
function pageApt() {
  const a = state.apartments.find(x => x.id === page.id);
  if (!a) { page = { name: 'building' }; pageStack = []; return null; }
  const b = state.buildings.find(x => x.id === a.building_id);
  currentId = b.id; setTheme(b.color);
  return { a, b };
}
const detailRow = (k, v, missing) => `<div class="drow"><span>${k}</span><b class="${!v && missing ? 'missing' : ''}">${v ? esc(v) : (missing ? 'חסר' : '—')}</b></div>`;
function detailsRows(a) {
  return `${detailRow('קומה', floorName(a.floor))}${detailRow('כיוון', a.direction)}${detailRow('חדרים', a.rooms !== '' ? String(a.rooms) : '')}
    ${detailRow('סוג', a.type)}${detailRow('חניה', a.parking, true)}${detailRow('מחסן', a.storage, true)}
    ${a.notes ? `<p class="notes">${esc(a.notes)}</p>` : ''}`;
}
function heroCard(a) {
  return `<div class="apt-hero">
      <div class="apt-num">${esc(a.number)}</div>
      <div class="apt-hero-txt">
        <b>${a.family_name ? 'משפחת ' + esc(a.family_name) : 'עוד אין שם משפחה'}</b>
        <div class="pills"><span class="pill">${a.is_rented ? '🔑 מושכרת' : '🏠 גרים בעלים'}</span>${a.dues_exempt ? '<span class="pill">🕊️ פטורה</span>' : ''}</div>
      </div>
    </div>`;
}

// ---------- סטטוס דירה (קריאה בלבד, עיפרון קופץ להגדרות) ----------
function renderAptPage() {
  const r = pageApt(); if (!r) return render();
  const { a, b } = r;
  renderSubHeader(`דירה ${esc(a.number)}${a.family_name ? ' · ' + esc(a.family_name) : ''}`, `${b.emoji} ${esc(b.name)} · ${floorName(a.floor)}`);
  const active = contactsOf(a.id).filter(c => c.active).sort((x, y) => (y.is_primary - x.is_primary));
  const pend = pendingOf(a.id).length;
  $('app').innerHTML = `${demoBar()}
    ${pend ? `<button class="pending-banner" onclick="goRes('${esc(a.id)}')">📥 הדייר שלח פרטים שממתינים לאישור<span>${pend}</span></button>` : ''}
    ${heroCard(a)}
    <div class="card">
      <div class="head-row"><h2>אנשי קשר</h2><button class="edit-ic" onclick="goRes('${esc(a.id)}')" aria-label="עריכה">✏️</button></div>
      ${active.length ? active.map(c => contactRow(c, false)).join('') : '<p class="muted">עוד אין אנשי קשר בדירה.</p>'}
    </div>
    ${duesCard(a, b)}
    <div class="card">
      <div class="head-row"><h2>פרטי הדירה</h2><button class="edit-ic" onclick="goAptSet('${esc(a.id)}')" aria-label="עריכה">✏️</button></div>
      ${detailsRows(a)}
    </div>`;
}

// ---------- הגדרות דירה ----------
function renderAptSettings() {
  const r = pageApt(); if (!r) return render();
  const { a, b } = r;
  renderSubHeader(`הגדרות · דירה ${esc(a.number)}`, `${b.emoji} ${esc(b.name)} · ${floorName(a.floor)}`);
  $('app').innerHTML = `${demoBar()}
    <div class="card">
      <div class="head-row"><h2>🏠 פרטי הדירה</h2><button class="edit-ic" onclick="openApt('${esc(a.id)}')" aria-label="עריכה">✏️</button></div>
      ${detailRow('מספר דירה', a.number)}
      ${detailsRows(a)}
    </div>
    ${duesSettingsCard(a, b)}`;
}

// ---------- הגדרות דיירים לדירה ----------
function renderResidentPage() {
  const r = pageApt(); if (!r) return render();
  const { a, b } = r;
  renderSubHeader(`דיירים · דירה ${esc(a.number)}`, `${b.emoji} ${esc(b.name)}`);
  const all = contactsOf(a.id);
  const active = all.filter(c => c.active).sort((x, y) => (y.is_primary - x.is_primary));
  const past = all.filter(c => !c.active);
  const pend = pendingOf(a.id).length;
  $('app').innerHTML = `${demoBar()}
    ${pend ? `<button class="pending-banner" onclick="openInbox('${esc(a.id)}')">📥 הדייר שלח פרטים. לחץ לבדיקה ואישור<span>${pend}</span></button>` : ''}
    <div class="card">
      <div class="head-row"><h2>🏠 משק בית</h2><button class="edit-ic" onclick="openHousehold('${esc(a.id)}')" aria-label="עריכה">✏️</button></div>
      ${detailRow('מספר דירה', a.number)}
      ${detailRow('שם משפחה', a.family_name, true)}
      ${detailRow('הדירה', a.is_rented ? 'מושכרת' : 'גרים בעלים')}
    </div>
    <div class="card">
      <div class="head-row"><h2>אנשי קשר</h2><button class="edit-ic" onclick="manageContacts('${esc(a.id)}')" aria-label="עריכה">✏️</button></div>
      ${active.length ? active.map(c => contactRow(c, true)).join('') : '<p class="muted">עוד אין אנשי קשר בדירה.</p>'}
    </div>
    ${past.length ? `
    <details class="card history">
      <summary><h2>היסטוריה</h2><span class="muted">${past.length} דיירים קודמים</span></summary>
      ${past.map(c => `<div class="hrow"><div><b>${esc(c.name)}</b> <span class="role">${ROLES[c.role] || ''}</span><small>${esc(c.phone)}${c.left_at ? ' · עזב/ה ב-' + new Date(c.left_at).toLocaleDateString('he-IL') : ''}</small></div>
        <button class="link-danger small" onclick="delContact('${esc(c.id)}')">מחיקה</button></div>`).join('')}
    </details>` : ''}
    <button class="share-row" onclick="shareApt('${esc(a.id)}')"><span>💬</span><div><b>שלח לדייר בקשה לעדכון פרטים</b><small>הדייר ממלא, ואתה מאשר</small></div><span class="chev">‹</span></button>`;
}

function openHousehold(aid) {
  const a = state.apartments.find(x => x.id === aid);
  $('modal').innerHTML = `
  <div class="sheet-bg" onclick="if(event.target===this)cancelModal()"><div class="sheet">
    <div class="grip"></div>
    <h2>משק בית · דירה ${esc(a.number)}</h2>
    <label>שם משפחה</label><input id="h_family" value="${esc(a.family_name)}" autocomplete="off">
    <div class="toggle" onclick="this.querySelector('.sw').classList.toggle('on')"><span>🔑 הדירה מושכרת</span><span class="sw ${a.is_rented ? 'on' : ''}" id="h_rented"></span></div>
    <div class="stack">
      <button class="btn2" onclick="shareFromSheet('${esc(a.id)}')">💬 שלח לדייר בקשה לעדכון פרטים</button>
      <button class="btn2" onclick="cancelModal()">ביטול</button>
      <button class="btn" onclick="saveHousehold('${esc(a.id)}')">שמירה</button>
    </div>
  </div></div>`;
}
function saveHousehold(aid) {
  const a = state.apartments.find(x => x.id === aid);
  api('saveApartment', Object.assign({}, a, { family_name: $('h_family').value.trim(), is_rented: $('h_rented').classList.contains('on') }))
    .then(d => { state = d; closeModal(); render(); toast('נשמר ✓'); }).catch(fail);
}

function contactRow(c, editable) {
  const initial = (c.name || '?').trim().charAt(0);
  const click = editable ? `onclick="openContact('${esc(c.id)}')"` : '';
  return `<div class="crow">
    <span class="avatar" ${click}>${esc(initial)}</span>
    <div class="cinfo" ${click}>
      <b>${esc(c.name)} ${c.is_primary ? '<span class="star">⭐</span>' : ''}</b>
      <small><span class="role">${ROLES[c.role] || ''}</span> ${esc(c.phone)}</small>
    </div>
    ${c.phone ? `<a class="cbtn" href="${telHref(c.phone)}" aria-label="חיוג">📞</a>
    <a class="cbtn wa" href="https://wa.me/${waNum(c.phone)}" target="_blank" rel="noopener" aria-label="וואטסאפ">💬</a>` : ''}
  </div>`;
}

// ---------- איש קשר ----------
function manageContacts(aptId) {
  const list = contactsOf(aptId).filter(c => c.active).sort((x, y) => y.is_primary - x.is_primary);
  $('modal').innerHTML = `
  <div class="sheet-bg" onclick="if(event.target===this)cancelModal()"><div class="sheet">
    <div class="grip"></div>
    <h2>עריכת אנשי קשר</h2>
    ${list.length ? list.map(c => `<button class="brow" onclick="openContact('${esc(c.id)}')"><span class="em">${esc((c.name || '?').charAt(0))}</span>
      <span class="bt"><b>${esc(c.name)} ${c.is_primary ? '⭐' : ''}</b><small>${ROLES[c.role] || ''} · ${esc(c.phone)}</small></span><span class="chev">‹</span></button>`).join('')
      : '<p class="muted">עוד אין אנשי קשר בדירה.</p>'}
    <button class="btn2 block" onclick="openContact(null,'${esc(aptId)}')">+ הוספת איש קשר</button>
    <div class="stack">
      <button class="btn2" onclick="shareFromSheet('${esc(aptId)}')">💬 שלח לדייר בקשה לעדכון פרטים</button>
      <button class="btn" onclick="cancelModal()">סגירה</button>
    </div>
  </div></div>`;
}
function openContact(id, aptId) {
  const c = state.contacts.find(x => x.id === id) ||
    { id: '', apartment_id: aptId, name: '', phone: '', email: '', role: 'owner', is_primary: !contactsOf(aptId).some(x => x.active) };
  const roleBtns = Object.keys(ROLES).map(k => `<button class="${c.role === k ? 'on' : ''}" onclick="pickRole(this,'${k}')">${ROLES[k]}</button>`).join('');
  $('modal').innerHTML = `
  <div class="sheet-bg" onclick="if(event.target===this)cancelModal()"><div class="sheet">
    <div class="grip"></div>
    <h2>${c.id ? 'עריכת איש קשר' : 'איש קשר חדש'}</h2>
    <label>שם</label><input id="c_name" value="${esc(c.name)}" autocomplete="off">
    <label>טלפון</label><input id="c_phone" type="tel" inputmode="tel" dir="ltr" value="${esc(c.phone)}" placeholder="050-0000000">
    <label>אימייל (לא חובה)</label><input id="c_email" type="email" inputmode="email" dir="ltr" value="${esc(c.email)}">
    <label>תפקיד</label><div class="seg" id="c_role" data-v="${c.role}">${roleBtns}</div>
    <div class="toggle" onclick="this.querySelector('.sw').classList.toggle('on')"><span>⭐ איש קשר ראשי</span><span class="sw ${c.is_primary ? 'on' : ''}" id="c_primary"></span></div>
    ${c.id ? `<div class="actions"><button class="btn2" onclick="contactLeft('${esc(c.id)}')">🚪 עזב/ה את הדירה</button><button class="btn-danger" onclick="delContact('${esc(c.id)}')">מחיקה</button></div>` : ''}
    <div class="stack">
      <button class="btn2" onclick="cancelModal()">ביטול</button>
      <button class="btn" onclick="saveContact('${esc(c.id)}','${esc(c.apartment_id)}')">שמירה</button>
    </div>
  </div></div>`;
}
function pickRole(btn, k) {
  const seg = btn.parentElement; seg.dataset.v = k;
  seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === btn));
}
function saveContact(id, aptId) {
  const c = {
    id: id || undefined, apartment_id: aptId, name: $('c_name').value.trim(), phone: $('c_phone').value.trim(),
    email: $('c_email').value.trim(), role: $('c_role').dataset.v, is_primary: $('c_primary').classList.contains('on')
  };
  if (!c.name) return toast('חסר שם');
  if (c.phone && !validPhone(c.phone)) return toast('מספר הטלפון לא נראה תקין');
  api('saveContact', c).then(d => { state = d; closeModal(); render(); toast('נשמר ✓'); }).catch(fail);
}
function contactLeft(id) {
  const c = state.contacts.find(x => x.id === id);
  if (!confirm(c.name + ' עזב/ה את הדירה? הוא/היא יעבור/תעבור להיסטוריה.')) return;
  api('contactLeft', id).then(d => { state = d; closeModal(); render(); toast('הועבר להיסטוריה'); }).catch(fail);
}
function delContact(id) {
  if (!confirm('למחוק לגמרי את איש הקשר?')) return;
  api('deleteContact', id).then(d => { state = d; closeModal(); render(); toast('נמחק'); }).catch(fail);
}
function validPhone(p) { const d = String(p).replace(/\D/g, ''); return /^0\d{8,9}$/.test(d) || /^972\d{8,9}$/.test(d); }

// ---------- שליחת קישורים ----------
function openWhatsApp(text, phone) {
  const url = 'https://wa.me/' + (phone ? waNum(phone) : '') + '?text=' + encodeURIComponent(text);
  window.open(url, '_blank', 'noopener');
}
function copyText(t) {
  if (navigator.clipboard) navigator.clipboard.writeText(t).then(() => toast('הקישור הועתק 📋'), () => prompt('העתק את הקישור:', t));
  else prompt('העתק את הקישור:', t);
}
function shareApt(aid) {
  const a = state.apartments.find(x => x.id === aid);
  const hasData = a.family_name || contactsOf(aid).some(c => c.active) || a.preferred_method;
  if (!hasData) return api('setInvitePrefill', aid, false).then(d => { state = d; shareAptLink(aid, false); }).catch(fail);
  $('modal').innerHTML = `
  <div class="sheet-bg" onclick="if(event.target===this)cancelModal()"><div class="sheet">
    <div class="grip"></div>
    <h2>איזה טופס לשלוח לדירה ${esc(a.number)}?</h2>
    <button class="brow" onclick="pickPrefill('${esc(aid)}', true)"><span class="em">📝</span><span class="bt"><b>עם הפרטים הקיימים</b><small>הדייר רואה מה רשום אצלנו ורק מעדכן</small></span></button>
    <button class="brow" onclick="pickPrefill('${esc(aid)}', false)"><span class="em">🆕</span><span class="bt"><b>טופס ריק</b><small>הדייר ממלא הכול מחדש</small></span></button>
  </div></div>`;
}
function pickPrefill(aid, v) { api('setInvitePrefill', aid, v).then(d => { state = d; shareAptLink(aid, v); }).catch(fail); }
function shareAptLink(aid, prefill) {
  const a = state.apartments.find(x => x.id === aid);
  const b = state.buildings.find(x => x.id === a.building_id);
  const primary = contactsOf(aid).find(c => c.active && c.is_primary && c.phone);
  const url = inviteUrl(a.invite_token);
  const text = `שלום! 👋 כאן ועד הבית של ${b.name}.\nנשמח שתמלאו את פרטי הקשר של דירה ${a.number}. לוקח דקה:\n${url}`;
  $('modal').innerHTML = `
  <div class="sheet-bg" onclick="if(event.target===this)cancelModal()"><div class="sheet">
    <div class="grip"></div>
    <h2>קישור אישי לדירה ${esc(a.number)}</h2>
    <p class="muted">${prefill ? '📝 הטופס יכלול את הפרטים הקיימים. ' : '🆕 טופס ריק. '}הדייר ימלא, והפרטים יחכו לאישור שלך לפני שייכנסו לאפליקציה.</p>
    <div class="link-box" dir="ltr">${esc(url)}</div>
    ${primary ? `<button class="btn block" onclick="openWhatsApp(decodeURIComponent('${encodeURIComponent(text)}'),'${esc(primary.phone)}')">💬 שלח בוואטסאפ ל${esc(primary.name)}</button>` : ''}
    <button class="${primary ? 'btn2' : 'btn'} block" onclick="openWhatsApp(decodeURIComponent('${encodeURIComponent(text)}'))">💬 שלח בוואטסאפ (בחירת איש קשר)</button>
    <button class="btn2 block" onclick="copyText('${esc(url)}')">📋 העתקת הקישור</button>
    <button class="link-danger" onclick="regenToken('apartment','${esc(a.id)}')">ביטול הקישור ויצירת קישור חדש</button>
  </div></div>`;
}
function shareBuilding() {
  const b = current();
  const url = inviteUrl(b.invite_token);
  const text = `שלום לכל הדיירים! 👋\nאנחנו מעדכנים את פרטי הקשר של ועד הבית ב${b.name}.\nנשמח שכל דירה תמלא את הפרטים שלה בקישור. לוקח דקה:\n${url}\nתודה! 🙏`;
  $('modal').innerHTML = `
  <div class="sheet-bg" onclick="if(event.target===this)cancelModal()"><div class="sheet">
    <div class="grip"></div>
    <h2>${b.emoji} קישור לכל הבניין</h2>
    <p class="muted">שלחו אותו לקבוצת הוואטסאפ של הבניין. כל דייר בוחר את הדירה שלו וממלא, ואתה מאשר כל טופס.</p>
    <div class="link-box" dir="ltr">${esc(url)}</div>
    <button class="btn block" onclick="openWhatsApp(decodeURIComponent('${encodeURIComponent(text)}'))">💬 שלח לקבוצת הבניין</button>
    <button class="btn2 block" onclick="copyText('${esc(url)}')">📋 העתקת הקישור</button>
    <button class="link-danger" onclick="regenToken('building','${esc(b.id)}')">ביטול הקישור ויצירת קישור חדש</button>
  </div></div>`;
}
function regenToken(kind, id) {
  if (!confirm('הקישור הנוכחי יפסיק לעבוד. ליצור קישור חדש?')) return;
  api('newToken', kind, id).then(d => {
    state = d; toast('נוצר קישור חדש');
    kind === 'building' ? shareBuilding() : shareAptLink(id, !!(state.apartments.find(x => x.id === id) || {}).invite_prefill);
  }).catch(fail);
}

// ---------- תיבת אישורים ----------
function openInbox(aptId) {
  const list = (aptId ? pendingOf(aptId) : pendingInBuilding(currentId))
    .map(s => ({ s, a: state.apartments.find(x => x.id === s.apartment_id) }))
    .sort((x, y) => parseFloat(x.a.number) - parseFloat(y.a.number));
  if (!list.length) { closeModal(); return toast('אין טפסים שממתינים לאישור 🎉'); }
  $('modal').innerHTML = `
  <div class="sheet-bg" onclick="if(event.target===this)cancelModal()"><div class="sheet">
    <div class="grip"></div>
    <h2>📥 ממתינים לאישור (${list.length})</h2>
    ${list.map(({ s, a }) => subCard(s, a, aptId)).join('')}
  </div></div>`;
}
function subCard(s, a, aptId) {
  const p = s.payload || {};
  const hasActive = contactsOf(a.id).some(c => c.active);
  const fills = [];
  if (p.parking && !a.parking) fills.push('חניה ' + esc(p.parking));
  if (p.storage && !a.storage) fills.push('מחסן ' + esc(p.storage));
  return `<div class="sub">
    <div class="sub-head"><span class="sub-num">${esc(a.number)}</span><div><b>${p.family_name ? 'משפחת ' + esc(p.family_name) : 'ללא שם משפחה'}${p.mode === 'update' ? ' <span class="role">עדכון</span>' : ''}</b>
      <small>${p.is_rented ? '🔑 שוכרים' : '🏠 בעלים גרים'} · ${new Date(s.created_at).toLocaleDateString('he-IL')}</small></div></div>
    ${(p.contacts || []).map(c => `<div class="sub-c"><b>${esc(c.name)}</b> <span class="role">${ROLES[c.role] || ''}</span><small dir="ltr">${esc(c.phone)}${c.email ? ' · ' + esc(c.email) : ''}</small></div>`).join('')}
    ${fills.length ? `<div class="sub-fill">🅿️ ימולא בדירה: ${fills.join(', ')}</div>` : ''}
    ${p.plan && p.plan.method ? `<div class="sub-fill">💳 ${planText(p.plan)}</div>` : ''}
    ${p.note ? `<div class="sub-fill">📝 ${esc(p.note)}</div>` : ''}
    ${p.mode === 'update' ? '<div class="sub-fill">📝 הדייר עדכן את הפרטים הקיימים. אנשי קשר שהוסרו בטופס יעברו להיסטוריה.</div>'
      : hasActive ? `<label class="check"><input type="checkbox" id="rep_${esc(s.id)}"> להעביר את אנשי הקשר הקיימים בדירה להיסטוריה</label>` : ''}
    ${p.mode === 'update' && (p.parking || p.storage) ? `<div class="sub-fill">🅿️ חניה: ${esc(p.parking || '—')} · מחסן: ${esc(p.storage || '—')}</div>` : ''}
    <div class="actions">
      <button class="btn" onclick="approveSub('${esc(s.id)}','${aptId ? esc(aptId) : ''}')">✓ אישור</button>
      <button class="btn-danger" onclick="rejectSub('${esc(s.id)}','${aptId ? esc(aptId) : ''}')">דחייה</button>
    </div>
  </div>`;
}
function approveSub(id, aptId) {
  const box = $('rep_' + id);
  api('approveSubmission', id, box ? box.checked : false).then(d => {
    state = d; render(); toast('אושר ונשמר ✓');
    if ((aptId ? pendingOf(aptId) : pendingInBuilding(currentId)).length) openInbox(aptId || null); else closeModal();
  }).catch(fail);
}
function rejectSub(id, aptId) {
  if (!confirm('לדחות את הטופס? הפרטים לא יישמרו.')) return;
  api('rejectSubmission', id).then(d => {
    state = d; render(); toast('נדחה');
    if ((aptId ? pendingOf(aptId) : pendingInBuilding(currentId)).length) openInbox(aptId || null); else closeModal();
  }).catch(fail);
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
  <div class="sheet-bg" onclick="if(event.target===this)cancelModal()"><div class="sheet">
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
      <button class="btn2" onclick="cancelModal()">ביטול</button>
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
  const tok = new URLSearchParams(location.search).get('invite');
  if (tok) return startInvite(tok);
  const ptok = new URLSearchParams(location.search).get('pay');
  if (ptok) return startPayReport(ptok, new URLSearchParams(location.search).get('amt'));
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

