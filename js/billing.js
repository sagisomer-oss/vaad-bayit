// ===================== גבייה =====================
const FREQ = {
  monthly: { n: 1, l: 'חודשי' }, bimonthly: { n: 2, l: 'דו־חודשי' }, quarterly: { n: 3, l: 'רבעוני' },
  semiannual: { n: 6, l: 'חצי שנתי' }, annual: { n: 12, l: 'שנתי' }, flexible: { n: 1, l: 'גמיש (ללא הגבלה)' }
};
const METHODS = { bank: 'העברה בנקאית', bit: 'ביט', paybox: 'פייבוקס', cash: 'מזומן', check: 'צ׳ק', standing: 'הוראת קבע', credit: 'אשראי' };

const nis = n => '₪' + Number(n || 0).toLocaleString('he-IL', { maximumFractionDigits: 2 });
const curMonth = () => today().slice(0, 7);
const addMonths = (k, n) => { const [y, m] = k.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const monthDiff = (a, b) => { const [y1, m1] = a.split('-').map(Number), [y2, m2] = b.split('-').map(Number); return (y2 - y1) * 12 + (m2 - m1); };
const monthLong = k => new Date(k + '-01T12:00:00').toLocaleDateString('he-IL', { month: 'long', year: 'numeric' });
const monthShort = k => new Date(k + '-01T12:00:00').toLocaleDateString('he-IL', { month: 'short' }).replace('.', '׳');
const fmtDate = d => d ? new Date(d.length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('he-IL') : '';
const canPay = () => IS_DEMO || ['admin', 'treasurer'].includes(state.role);

function rateFor(aptId, k) {
  let best = null;
  state.dues.forEach(r => { if (r.apartment_id === aptId && r.effective_from.slice(0, 7) <= k && (!best || r.effective_from > best.effective_from)) best = r; });
  return best ? Number(best.amount) : 0;
}
const hasRate = aptId => state.dues.some(r => r.apartment_id === aptId);
const paymentsOf = aptId => state.payments.filter(p => p.apartment_id === aptId).sort((x, y) => (y.received_at + y.created_at).localeCompare(x.received_at + x.created_at));

function ledger(apt, b, extra = 0) {
  const start = (b.billing_start || curMonth() + '-01').slice(0, 7);
  const cur = curMonth();
  const f = FREQ[b.billing_frequency] || FREQ.monthly;
  const idx = monthDiff(start, cur);
  const horizon = Math.max(idx, 0) + 24;
  const months = [];
  for (let i = 0; i <= horizon; i++) { const k = addMonths(start, i); months.push({ k, amt: rateFor(apt.id, k) }); }
  let dueEnd = -1;
  if (idx >= 0) dueEnd = b.billing_frequency === 'flexible' ? idx : Math.floor(idx / f.n) * f.n + f.n - 1;
  const dueNow = months.slice(0, dueEnd + 1).reduce((s, m) => s + m.amt, 0);
  const pStart = idx >= 0 ? Math.floor(idx / f.n) * f.n : 0;
  const periodAmount = months.slice(pStart, pStart + f.n).reduce((s, m) => s + m.amt, 0);
  const paid = state.payments.filter(p => p.apartment_id === apt.id && !p.voided_at).reduce((s, p) => s + Number(p.amount), 0) + extra;
  let rem = paid, paidThrough = null, broken = false;
  months.forEach(m => {
    if (!m.amt) { m.st = 'none'; return; }
    if (rem >= m.amt - 0.001) { m.st = 'paid'; rem -= m.amt; if (!broken) paidThrough = m.k; }
    else if (rem > 0) { m.st = 'partial'; rem = 0; broken = true; }
    else { m.st = 'unpaid'; broken = true; }
  });
  months.forEach((m, i) => { if (i > dueEnd && m.st === 'unpaid') m.st = 'future'; });
  const balance = Math.round((paid - dueNow) * 100) / 100;
  let status = 'ok';
  if (!hasRate(apt.id)) status = 'norate';
  else if (b.billing_frequency === 'flexible') status = balance < 0 ? 'flex' : 'ok';
  else if (balance < 0) status = -balance < periodAmount ? 'partial' : 'late';
  return { start, cur, months, dueNow, paid, balance, paidThrough, status, periodAmount, monthly: rateFor(apt.id, cur) || rateFor(apt.id, start) };
}

const STATUS = {
  ok: { c: 'ok', l: l => l.paidThrough ? '✓ שולם עד ' + monthShort(l.paidThrough) + (l.paidThrough.slice(2, 4) !== l.cur.slice(2, 4) ? ' ' + l.paidThrough.slice(2, 4) : '') : '✓ מעודכן' },
  partial: { c: 'partial', l: l => 'חסר ' + nis(-l.balance) },
  late: { c: 'late', l: l => 'חוב ' + nis(-l.balance) },
  flex: { c: 'flex', l: l => 'יתרה ' + nis(l.balance) },
  norate: { c: 'none', l: () => 'לא הוגדר תעריף' }
};

// ---------- לשונית גבייה ----------
function collectionView(b) {
  const apts = aptsOf(b.id);
  const rows = apts.map(a => ({ a, l: ledger(a, b) }));
  const configured = rows.filter(r => r.l.status !== 'norate');
  const ok = configured.filter(r => r.l.status === 'ok').length;
  const debt = configured.reduce((s, r) => s + (r.l.balance < 0 ? -r.l.balance : 0), 0);
  const cm = curMonth();
  const ids = new Set(apts.map(a => a.id));
  const collected = state.payments.filter(p => ids.has(p.apartment_id) && !p.voided_at && p.received_at.slice(0, 7) === cm).reduce((s, p) => s + Number(p.amount), 0);
  const order = { late: 0, partial: 1, flex: 2, norate: 3, ok: 4 };
  rows.sort((x, y) => (order[x.l.status] - order[y.l.status]) || (parseFloat(x.a.number) - parseFloat(y.a.number)));
  const pct = configured.length ? Math.round(ok / configured.length * 100) : 0;
  const f = FREQ[b.billing_frequency] || FREQ.monthly;
  if (!configured.length) {
    return `<div class="card empty-box">
      <div class="empty-em">💰</div><h2>בוא נגדיר את דמי הוועד</h2>
      <p>קובעים כמה כל דירה משלמת בחודש, לפי מספר חדרים או סוג דירה.</p>
      ${canPay() ? `<button class="btn" onclick="openDuesTemplate()">הגדרת תעריפים</button>
      <button class="btn2 block" onclick="openBillingSettings()">⚙️ הגדרות גבייה</button>` : '<p class="muted">רק הגזבר יכול להגדיר תעריפים.</p>'}
    </div>`;
  }
  return `
  <div class="card pay-sum">
    <div class="head-row"><h2>${monthLong(cm)}</h2>${canPay() ? '<button class="btn2" onclick="openBillingSettings()">⚙️</button>' : ''}</div>
    <div class="ring-row">
      <div class="ring" style="--p:${pct}"><b>${ok}/${configured.length}</b><small>מעודכנים</small></div>
      <div class="sum-list">
        <div><span>נגבה החודש</span><b>${nis(collected)}</b></div>
        <div><span>סה״כ חובות</span><b class="${debt ? 'red' : ''}">${nis(debt)}</b></div>
        <div><span>תדירות</span><b>${f.l}</b></div>
      </div>
    </div>
    ${canPay() ? `<div class="res-actions"><button class="btn2" onclick="openDuesTemplate()">🏷️ תעריפים</button><button class="btn" onclick="openPayment()">+ רשום תשלום</button></div>` : ''}
  </div>
  <div class="card">
    <h2>דירות</h2>
    ${rows.map(({ a, l }) => `
      <div class="prow" onclick="goApt('${esc(a.id)}')">
        <span class="pnum st-${STATUS[l.status].c}">${esc(a.number)}</span>
        <div class="pinfo"><b>${a.family_name ? esc(a.family_name) : 'דירה ' + esc(a.number)}</b><small>${l.monthly ? nis(l.monthly) + ' לחודש' : '—'}</small></div>
        <span class="chip-st st-${STATUS[l.status].c}">${STATUS[l.status].l(l)}</span>
        ${canPay() && l.status !== 'norate' ? `<button class="plus" onclick="event.stopPropagation();openPayment('${esc(a.id)}')" aria-label="רשום תשלום">+</button>` : ''}
      </div>`).join('')}
  </div>`;
}

// ---------- כרטיס דמי ועד בעמוד הדירה ----------
function duesCard(a, b) {
  const l = ledger(a, b);
  if (l.status === 'norate') {
    return `<div class="card"><div class="head-row"><h2>💰 דמי ועד</h2></div>
      <p class="muted">עוד לא הוגדר תעריף לדירה.</p>
      ${canPay() ? `<button class="btn2 block" onclick="openSetRate('${esc(a.id)}')">הגדרת תעריף</button>` : ''}</div>`;
  }
  const from = l.months.findIndex(m => m.k === addMonths(l.cur, -5));
  const strip = l.months.slice(Math.max(0, from), Math.max(0, from) + 12).filter(m => m.k >= l.start);
  const pays = paymentsOf(a.id);
  const big = l.balance < 0 ? `<div class="bal st-${STATUS[l.status].c}"><small>${l.status === 'flex' ? 'יתרה' : 'לתשלום'}</small><b>${nis(-l.balance)}</b></div>`
    : `<div class="bal st-ok"><small>${l.balance > 0 ? 'שולם מראש' : 'מעודכן'}</small><b>${l.balance > 0 ? nis(l.balance) : '✓'}</b></div>`;
  return `<div class="card">
    <div class="head-row"><h2>💰 דמי ועד</h2>${canPay() ? `<button class="btn2" onclick="openSetRate('${esc(a.id)}')">${nis(l.monthly)} לחודש ✏️</button>` : `<span class="muted">${nis(l.monthly)} לחודש</span>`}</div>
    <div class="bal-row">${big}
      <div class="bal-side"><span>שולם עד</span><b>${l.paidThrough ? monthLong(l.paidThrough) : '—'}</b></div></div>
    <div class="mstrip">${strip.map(m => `<div class="mcell m-${m.st} ${m.k === l.cur ? 'now' : ''}"><span>${monthShort(m.k)}</span></div>`).join('')}</div>
    <div class="res-actions">
      ${canPay() ? `<button class="btn" onclick="openPayment('${esc(a.id)}')">+ רשום תשלום</button>` : ''}
      ${l.balance < 0 ? `<button class="btn2" onclick="openReminder('${esc(a.id)}')">📣 תזכורת</button>` : ''}
    </div>
    ${pays.length ? `<p class="sec">היסטוריית תשלומים</p>${pays.map(payRow).join('')}` : ''}
  </div>`;
}

function payRow(p) {
  return `<div class="payrow ${p.voided_at ? 'void' : ''}" ${canPay() && !p.voided_at ? `onclick="openVoid('${esc(p.id)}')"` : ''}>
    <div class="pay-amt">${nis(p.amount)}</div>
    <div class="pay-info"><b>${fmtDate(p.received_at)} · ${METHODS[p.method] || esc(p.method)}</b>
      <small>${p.reference ? 'אסמכתא ' + esc(p.reference) + ' · ' : ''}נרשם ${fmtDate(p.created_at)}${p.created_by ? ' ע״י ' + esc(p.created_by.split('@')[0]) : ''}</small>
      ${p.notes ? `<small>📝 ${esc(p.notes)}</small>` : ''}
      ${p.voided_at ? `<small class="red">בוטל ${fmtDate(p.voided_at)}${p.void_reason ? ': ' + esc(p.void_reason) : ''}</small>` : ''}
    </div></div>`;
}

// ---------- רישום תשלום ----------
function openPayment(aptId) {
  const b = current();
  const apts = aptsOf(b.id).filter(a => hasRate(a.id)).sort((x, y) => parseFloat(x.number) - parseFloat(y.number));
  if (!apts.length) return toast('קודם צריך להגדיר תעריפים');
  const a = apts.find(x => x.id === aptId) || apts[0];
  const methods = (b.payment_methods && b.payment_methods.length ? b.payment_methods : ['bank']);
  $('modal').innerHTML = `
  <div class="sheet-bg" onclick="if(event.target===this)closeModal()"><div class="sheet">
    <div class="grip"></div>
    <h2>💰 רישום תשלום</h2>
    <label>דירה</label>
    <select id="p_apt" onchange="payDefaults()">${apts.map(x => `<option value="${esc(x.id)}" ${x.id === a.id ? 'selected' : ''}>דירה ${esc(x.number)}${x.family_name ? ' · ' + esc(x.family_name) : ''}</option>`).join('')}</select>
    <div class="row">
      <div><label>סכום (₪)</label><input id="p_amount" type="number" inputmode="decimal" min="0" step="0.01" oninput="payPreview()"></div>
      <div><label>תאריך קבלת הכסף</label><input id="p_date" type="date" value="${today()}" max="${today()}"></div>
    </div>
    <label>אמצעי תשלום</label>
    <div class="seg wrap" id="p_method" data-v="${methods[0]}">${methods.map((m, i) => `<button class="${i === 0 ? 'on' : ''}" onclick="pickRole(this,'${m}')">${METHODS[m] || m}</button>`).join('')}</div>
    <label>אסמכתא (לא חובה)</label><input id="p_ref" placeholder="מספר העברה / צ׳ק" autocomplete="off">
    <label>הערה (לא חובה)</label><input id="p_notes" autocomplete="off">
    <div class="pay-preview" id="p_preview"></div>
    <div class="actions">
      <button class="btn" id="p_save" onclick="savePayment()">אישור ורישום ✓</button>
      <button class="btn2" onclick="closeModal()">ביטול</button>
    </div>
  </div></div>`;
  payDefaults();
}
function payDefaults() {
  const a = state.apartments.find(x => x.id === $('p_apt').value);
  const l = ledger(a, current());
  $('p_amount').value = l.balance < 0 ? -l.balance : (l.periodAmount || l.monthly || '');
  payPreview();
}
function payPreview() {
  const a = state.apartments.find(x => x.id === $('p_apt').value);
  const amt = Number($('p_amount').value) || 0;
  const before = ledger(a, current());
  const after = ledger(a, current(), amt);
  let txt = `לפני: ${before.balance < 0 ? 'חוב ' + nis(-before.balance) : 'מעודכן'}`;
  if (amt > 0) txt += ` ← אחרי: ${after.paidThrough ? 'שולם עד ' + monthLong(after.paidThrough) : 'עדיין לא מכסה חודש מלא'}`;
  $('p_preview').textContent = txt;
}
function savePayment() {
  const p = {
    apartment_id: $('p_apt').value, amount: Number($('p_amount').value), received_at: $('p_date').value,
    method: $('p_method').dataset.v, reference: $('p_ref').value.trim(), notes: $('p_notes').value.trim()
  };
  if (!(p.amount > 0)) return toast('נא להזין סכום');
  if (!p.received_at) return toast('נא לבחור תאריך קבלה');
  if (p.received_at > today()) return toast('תאריך הקבלה לא יכול להיות בעתיד');
  $('p_save').disabled = true;
  api('addPayment', p).then(d => { state = d; closeModal(); render(); toast('התשלום נרשם ✓'); })
    .catch(e => { $('p_save').disabled = false; fail(e); });
}
function openVoid(id) {
  const p = state.payments.find(x => x.id === id);
  const reason = prompt(`לבטל את התשלום של ${nis(p.amount)} מ-${fmtDate(p.received_at)}?\nהתשלום יישאר בהיסטוריה כמבוטל.\nסיבת הביטול:`);
  if (reason == null) return;
  api('voidPayment', id, reason.trim()).then(d => { state = d; render(); toast('התשלום בוטל'); }).catch(fail);
}

// ---------- תעריף לדירה ----------
function openSetRate(aptId) {
  const a = state.apartments.find(x => x.id === aptId);
  const b = current();
  const from = hasRate(aptId) ? curMonth() : b.billing_start.slice(0, 7);
  $('modal').innerHTML = `
  <div class="sheet-bg" onclick="if(event.target===this)closeModal()"><div class="sheet">
    <div class="grip"></div>
    <h2>תעריף לדירה ${esc(a.number)}</h2>
    <div class="row">
      <div><label>סכום חודשי (₪)</label><input id="r_amount" type="number" inputmode="decimal" min="0" step="0.01" value="${rateFor(aptId, curMonth()) || ''}"></div>
      <div><label>החל מחודש</label><input id="r_from" type="month" value="${from}"></div>
    </div>
    <p class="muted">שינוי תעריף חל מהחודש שבחרת והלאה. חודשים קודמים נשארים בתעריף הקודם.</p>
    <div class="actions"><button class="btn" onclick="saveRate('${esc(aptId)}')">שמירה</button><button class="btn2" onclick="closeModal()">ביטול</button></div>
  </div></div>`;
}
function saveRate(aptId) {
  const amount = Number($('r_amount').value), from = $('r_from').value;
  if (!($('r_amount').value !== '' && amount >= 0)) return toast('נא להזין סכום');
  if (!from) return toast('נא לבחור חודש');
  api('setDues', [{ apartment_id: aptId, amount, effective_from: from + '-01' }]).then(d => { state = d; closeModal(); render(); toast('התעריף נשמר ✓'); }).catch(fail);
}

// ---------- תבנית תעריפים ----------
function openDuesTemplate() {
  const b = current();
  const apts = aptsOf(b.id);
  const groupBy = key => { const g = {}; apts.forEach(a => { const k = key(a); (g[k] = g[k] || []).push(a); }); return g; };
  const byRooms = groupBy(a => a.rooms === '' ? '' : String(a.rooms));
  const byType = groupBy(a => a.type || 'רגילה');
  const common = list => { const v = [...new Set(list.map(a => rateFor(a.id, curMonth())))]; return v.length === 1 && v[0] ? v[0] : ''; };
  const roomKeys = Object.keys(byRooms).sort((x, y) => (x === '' ? 99 : Number(x)) - (y === '' ? 99 : Number(y)));
  const special = Object.keys(byType).filter(t => t !== 'רגילה');
  const anyRate = apts.some(a => hasRate(a.id));
  $('modal').innerHTML = `
  <div class="sheet-bg" onclick="if(event.target===this)closeModal()"><div class="sheet">
    <div class="grip"></div>
    <h2>🏷️ תבנית תעריפים</h2>
    <p class="muted">קבע סכום חודשי לפי מספר חדרים. לסוגי דירות מיוחדים אפשר לקבוע סכום שגובר על מספר החדרים. השאר ריק כדי לא לשנות.</p>
    <p class="sec">לפי מספר חדרים</p>
    ${roomKeys.map(k => `<div class="trow"><span>${k === '' ? 'לא הוגדר מספר חדרים' : k + ' חדרים'} <small>(${byRooms[k].length} דירות)</small></span>
      <input class="t-in" data-kind="rooms" data-key="${esc(k)}" type="number" inputmode="decimal" min="0" step="0.01" placeholder="₪" value="${common(byRooms[k])}"></div>`).join('')}
    ${special.length ? `<p class="sec">לפי סוג דירה (גובר)</p>
    ${special.map(t => `<div class="trow"><span>${esc(t)} <small>(${byType[t].length} דירות)</small></span>
      <input class="t-in" data-kind="type" data-key="${esc(t)}" type="number" inputmode="decimal" min="0" step="0.01" placeholder="₪" value=""></div>`).join('')}` : ''}
    <div class="row"><div><label>החל מחודש</label><input id="t_from" type="month" value="${anyRate ? curMonth() : b.billing_start.slice(0, 7)}"></div></div>
    <p class="muted">טיפ: לתעריף שונה לדירות בודדות, השתמש בעריכה מרובה במסך הדירות או בעמוד הדירה.</p>
    <div class="actions"><button class="btn" onclick="applyTemplate()">החלה ✓</button><button class="btn2" onclick="closeModal()">ביטול</button></div>
  </div></div>`;
}
function applyTemplate() {
  const rooms = {}, types = {};
  document.querySelectorAll('.t-in').forEach(i => { if (i.value !== '') (i.dataset.kind === 'rooms' ? rooms : types)[i.dataset.key] = Number(i.value); });
  const from = $('t_from').value;
  if (!from) return toast('נא לבחור חודש');
  const list = [];
  aptsOf(currentId).forEach(a => {
    const t = a.type || 'רגילה', r = a.rooms === '' ? '' : String(a.rooms);
    const amt = t in types ? types[t] : (r in rooms ? rooms[r] : null);
    if (amt != null && amt >= 0) list.push({ apartment_id: a.id, amount: amt, effective_from: from + '-01' });
  });
  if (!list.length) return toast('לא הוזנו סכומים');
  api('setDues', list).then(d => { state = d; closeModal(); render(); toast(`נקבע תעריף ל-${list.length} דירות ✓`); }).catch(fail);
}

// ---------- הגדרות גבייה ----------
function openBillingSettings() {
  const b = current();
  const sel = new Set(b.payment_methods && b.payment_methods.length ? b.payment_methods : ['bank']);
  $('modal').innerHTML = `
  <div class="sheet-bg" onclick="if(event.target===this)closeModal()"><div class="sheet">
    <div class="grip"></div>
    <h2>⚙️ הגדרות גבייה · ${esc(b.name)}</h2>
    <div class="row">
      <div><label>תדירות תשלום</label><select id="g_freq">${Object.keys(FREQ).map(k => `<option value="${k}" ${k === b.billing_frequency ? 'selected' : ''}>${FREQ[k].l}</option>`).join('')}</select></div>
      <div><label>מתחילים לגבות מ</label><input id="g_start" type="month" value="${b.billing_start.slice(0, 7)}"></div>
    </div>
    <label>אמצעי תשלום מקובלים</label>
    <div class="chips" id="g_methods">${Object.keys(METHODS).map(k => `<button class="mchip ${sel.has(k) ? 'on' : ''}" data-k="${k}" onclick="this.classList.toggle('on')">${METHODS[k]}</button>`).join('')}</div>
    <label>פרטי תשלום להודעות תזכורת (לא חובה)</label>
    <textarea id="g_info" placeholder="למשל: בנק הפועלים, סניף 123, חשבון 456789, ע״ש ועד הבית">${esc(b.payment_info || '')}</textarea>
    <div class="actions"><button class="btn" onclick="saveBilling()">שמירה</button><button class="btn2" onclick="closeModal()">ביטול</button></div>
  </div></div>`;
}
function saveBilling() {
  const methods = [...document.querySelectorAll('#g_methods .mchip.on')].map(x => x.dataset.k);
  if (!methods.length) return toast('צריך לפחות אמצעי תשלום אחד');
  const s = { billing_frequency: $('g_freq').value, billing_start: $('g_start').value + '-01', payment_methods: methods, payment_info: $('g_info').value.trim() };
  if (!$('g_start').value) return toast('נא לבחור חודש התחלה');
  api('saveBilling', currentId, s).then(d => { state = d; closeModal(); render(); toast('נשמר ✓'); }).catch(fail);
}

// ---------- תזכורת ידנית ----------
function openReminder(aptId) {
  const a = state.apartments.find(x => x.id === aptId);
  const b = state.buildings.find(x => x.id === a.building_id);
  const l = ledger(a, b);
  const people = contactsOf(aptId).filter(c => c.active && c.phone).sort((x, y) => y.is_primary - x.is_primary);
  const msg = c => `שלום ${c.name.split(' ')[0]} 👋\nתזכורת ידידותית מוועד הבית ${b.name}: לדירה ${a.number} יש יתרה לתשלום של ${nis(-l.balance)} עבור דמי ועד.` +
    (b.payment_info ? `\n\nפרטי תשלום:\n${b.payment_info}` : '') + `\n\nאם כבר שילמת, אפשר להתעלם מההודעה. תודה! 🙏`;
  $('modal').innerHTML = `
  <div class="sheet-bg" onclick="if(event.target===this)closeModal()"><div class="sheet">
    <div class="grip"></div>
    <h2>📣 תזכורת לדירה ${esc(a.number)}</h2>
    <p class="muted">יתרה לתשלום: <b>${nis(-l.balance)}</b>. בחר למי לשלוח, ונפתח וואטסאפ עם הודעה מוכנה. ההודעה לא נשלחת עד שתלחץ שליחה בוואטסאפ.</p>
    ${people.length ? people.map(c => `
      <button class="brow" onclick="openWhatsApp(decodeURIComponent('${encodeURIComponent(msg(c))}'),'${esc(c.phone)}')">
        <span class="em">💬</span><span class="bt"><b>${esc(c.name)} ${c.is_primary ? '⭐' : ''}</b><small>${ROLES[c.role] || ''} · ${esc(c.phone)}</small></span></button>`).join('')
      : `<p class="muted">אין בדירה אנשי קשר עם טלפון.</p><button class="btn2 block" onclick="closeModal();shareApt('${esc(aptId)}')">שלח לדייר קישור למילוי פרטים</button>`}
  </div></div>`;
}
