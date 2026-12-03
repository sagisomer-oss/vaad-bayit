// ===================== גבייה =====================
const FREQ = {
  monthly: { n: 1, l: 'חודשי' }, bimonthly: { n: 2, l: 'דו־חודשי' }, quarterly: { n: 3, l: 'רבעוני' },
  semiannual: { n: 6, l: 'חצי שנתי' }, annual: { n: 12, l: 'שנתי' }
};
const FREQ_KEYS = ['monthly', 'bimonthly', 'quarterly', 'semiannual', 'annual'];
const GRACE_DAYS = 5;
function allowedFreqs(b) {
  if (b.allowed_frequencies && b.allowed_frequencies.length) return FREQ_KEYS.filter(k => b.allowed_frequencies.includes(k));
  return b.billing_frequency === 'flexible' ? FREQ_KEYS.slice() : [FREQ[b.billing_frequency] ? b.billing_frequency : 'monthly'];
}
const allowedMethods = b => { const m = [...new Set((b.payment_methods && b.payment_methods.length ? b.payment_methods : ['bank']).map(x => x === 'standing' ? 'bank' : x))]; return PAY_METHODS.filter(k => m.includes(k)); };
const freqOf = (a, b) => { const al = allowedFreqs(b); return al.includes(a.pay_frequency) ? a.pay_frequency : al[0]; };
const addDays = (d, n) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return x.toISOString().slice(0, 10); };
const daysBetween = (a, b) => Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000);
// מועד התשלום של תקופה: היום שבו יורדת הוראת הקבע, או ה-1 בחודש
function dueDateOf(a, periodKey) {
  const [y, m] = periodKey.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const day = isStanding(a) && a.so_day ? Math.min(Number(a.so_day), last) : 1;
  return periodKey + '-' + String(day).padStart(2, '0');
}
function planText(pl) {
  const parts = [];
  const so = pl.standing || pl.method === 'standing';
  if (pl.method) parts.push((METHODS[pl.method === 'standing' ? 'bank' : pl.method] || pl.method) + (so ? ' בהוראת קבע' : ''));
  if (pl.frequency) parts.push(FREQ[pl.frequency] ? FREQ[pl.frequency].l : pl.frequency);
  if (so && pl.so_day) parts.push('יורדת ב-' + pl.so_day + ' לחודש');
  if (so) parts.push(pl.so_end ? 'עד ' + monthLong(String(pl.so_end).slice(0, 7)) : 'ללא תאריך סיום');
  return esc(parts.join(' · '));
}
const METHODS = { bank: 'העברה בנקאית', bit: 'ביט', paybox: 'פייבוקס', cash: 'מזומן', check: 'צ׳ק', credit: 'אשראי', standing: 'הוראת קבע' };
const PAY_METHODS = ['bank', 'bit', 'paybox', 'cash', 'check', 'credit'];
const SO_METHODS = ['bank', 'credit']; // אמצעים שאפשר לשלם בהם בהוראת קבע
const isStanding = a => !!a.standing_order || a.preferred_method === 'standing';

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
const reportsOf = aptId => (state.reports || []).filter(r => r.apartment_id === aptId && r.status === 'pending');
const reportsInBuilding = bid => { const ids = new Set(aptsOf(bid).map(a => a.id)); return (state.reports || []).filter(r => r.status === 'pending' && ids.has(r.apartment_id)); };
const payUrl = (a, amt) => location.origin + location.pathname + '?pay=' + encodeURIComponent(a.invite_token) + (amt > 0 ? '&amt=' + amt : '');
function bankLines(b) {
  const L = [];
  if (b.bank_account) L.push(`🏦 ${b.bank_name || 'בנק'}${b.bank_branch ? ', סניף ' + b.bank_branch : ''}, חשבון ${b.bank_account}${b.bank_holder ? '\nע״ש ' + b.bank_holder : ''}`);
  if (b.bit_phone) L.push(`📱 ביט / פייבוקס: ${b.bit_phone}`);
  if (b.payment_info) L.push(b.payment_info);
  return L.join('\n');
}
// סכום שנדרש כדי לכסות עוד N חודשים מעבר למה שכבר שולם
function amountForMonths(apt, b, n) {
  const l = ledger(apt, b);
  const first = l.months.findIndex(m => m.amt > 0 && m.st !== 'paid');
  if (first < 0) return { amount: 0, until: null };
  let target = first, cnt = 0;
  for (let i = first; i < l.months.length && cnt < n; i++) { if (l.months[i].amt > 0) { cnt++; target = i; } }
  const need = l.months.slice(0, target + 1).reduce((s, m) => s + m.amt, 0) - l.paid;
  return { amount: Math.max(0, Math.round(need * 100) / 100), until: l.months[target].k };
}
const paymentsOf = aptId => state.payments.filter(p => p.apartment_id === aptId).sort((x, y) => (y.received_at + y.created_at).localeCompare(x.received_at + x.created_at));

function ledger(apt, b, extra = 0) {
  if (apt.dues_exempt) return { start: curMonth(), cur: curMonth(), months: [], dueNow: 0, paid: 0, balance: 0, paidThrough: null,
    status: 'exempt', periodAmount: 0, freq: freqOf(apt, b), dueDate: today(), graceDate: today(), p0: 0, monthly: 0 };
  const start = (b.billing_start || curMonth() + '-01').slice(0, 7);
  const cur = curMonth();
  const fk = freqOf(apt, b);
  const f = FREQ[fk];
  const idx = monthDiff(start, cur);
  const horizon = Math.max(idx, 0) + 24;
  const months = [];
  for (let i = 0; i <= horizon; i++) { const k = addMonths(start, i); months.push({ k, amt: rateFor(apt.id, k) }); }
  let dueEnd = -1;
  const p0 = idx >= 0 ? Math.floor(idx / f.n) * f.n : 0;
  const periodKey = addMonths(start, p0);
  const dueDate = dueDateOf(apt, periodKey);
  const graceDate = addDays(dueDate, GRACE_DAYS);
  if (idx >= 0) dueEnd = today() > graceDate ? p0 + f.n - 1 : p0 - 1;
  const dueNow = months.slice(0, dueEnd + 1).reduce((s, m) => s + m.amt, 0);
  const pStart = p0;
  const periodAmount = months.slice(pStart, pStart + f.n).reduce((s, m) => s + m.amt, 0);
  const paid = state.payments.filter(p => p.apartment_id === apt.id && !p.voided_at).reduce((s, p) => s + Number(p.amount), 0) + extra;
  let rem = paid, paidThrough = null, broken = false;
  months.forEach(m => {
    if (!m.amt) { m.st = 'none'; return; }
    if (rem >= m.amt - 0.001) { m.st = 'paid'; rem -= m.amt; if (!broken) paidThrough = m.k; }
    else if (rem > 0) { m.st = 'partial'; rem = 0; broken = true; }
    else { m.st = 'unpaid'; broken = true; }
  });
  months.forEach((m, i) => { if (i > dueEnd && m.st === 'unpaid') m.st = i >= pStart && i < pStart + f.n && idx >= 0 ? 'due' : 'future'; });
  const balance = Math.round((paid - dueNow) * 100) / 100;
  let status = 'ok';
  if (!hasRate(apt.id)) status = 'norate';
  else if (balance < 0) status = -balance < periodAmount ? 'partial' : 'late';
  else if (idx >= 0 && months[pStart] && months[pStart].amt > 0 && months[pStart].st !== 'paid') status = 'due';
  return { start, cur, months, dueNow, paid, balance, paidThrough, status, periodAmount, freq: fk, dueDate, graceDate, p0: pStart,
    monthly: rateFor(apt.id, cur) || rateFor(apt.id, start) };
}

const STATUS = {
  ok: { c: 'ok', l: l => l.paidThrough ? '✓ שולם עד ' + monthShort(l.paidThrough) + (l.paidThrough.slice(2, 4) !== l.cur.slice(2, 4) ? ' ' + l.paidThrough.slice(2, 4) : '') : '✓ מעודכן' },
  partial: { c: 'partial', l: l => 'חסר ' + nis(-l.balance) },
  late: { c: 'late', l: l => 'חוב ' + nis(-l.balance) },
  flex: { c: 'flex', l: l => l.paidThrough ? 'שולם עד ' + monthShort(l.paidThrough) : 'טרם שולם' },
  due: { c: 'flex', l: l => 'צפוי עד ' + fmtDate(l.graceDate).slice(0, -5) },
  norate: { c: 'none', l: () => 'לא הוגדר תעריף' },
  exempt: { c: 'none', l: () => 'פטורה' }
};

// ---------- לשונית גבייה ----------
function collectionView(b) {
  const apts = aptsOf(b.id);
  const rows = apts.map(a => ({ a, l: ledger(a, b) }));
  const configured = rows.filter(r => r.l.status !== 'norate' && r.l.status !== 'exempt');
  const ok = configured.filter(r => r.l.status === 'ok').length;
  const debt = configured.reduce((s, r) => s + (r.l.balance < 0 ? -r.l.balance : 0), 0);
  const cm = curMonth();
  const ids = new Set(apts.map(a => a.id));
  const collected = state.payments.filter(p => ids.has(p.apartment_id) && !p.voided_at && p.received_at.slice(0, 7) === cm).reduce((s, p) => s + Number(p.amount), 0);
  const order = { late: 0, partial: 1, due: 2, flex: 2, norate: 3, ok: 4, exempt: 5 };
  rows.sort((x, y) => (order[x.l.status] - order[y.l.status]) || (parseFloat(x.a.number) - parseFloat(y.a.number)));
  const pct = configured.length ? Math.round(ok / configured.length * 100) : 0;
  if (!configured.length) {
    return `<div class="card empty-box">
      <div class="empty-em">💰</div><h2>בוא נגדיר את דמי הוועד</h2>
      <p>קובעים כמה כל דירה משלמת בחודש, לפי מספר חדרים או סוג דירה.</p>
      ${canPay() ? `<button class="btn" onclick="openDuesTemplate()">הגדרת תעריפים</button>
      <button class="btn2 block" onclick="openBillingSettings()">⚙️ הגדרות גבייה</button>` : '<p class="muted">רק הגזבר יכול להגדיר תעריפים.</p>'}
    </div>`;
  }
  const reps = reportsInBuilding(b.id).length;
  return `
  ${reps ? `<button class="pending-banner" onclick="openReports()">💸 ${reps === 1 ? 'דייר אחד דיווח' : reps + ' דיירים דיווחו'} "שילמתי". לחץ לבדיקה<span>${reps}</span></button>` : ''}
  <div class="card pay-sum">
    <div class="head-row"><h2>${monthLong(cm)}</h2>${canPay() ? '<button class="btn2" onclick="openBillingSettings()">⚙️</button>' : ''}</div>
    <div class="ring-row">
      <div class="ring" style="--p:${pct}"><b>${ok}/${configured.length}</b><small>מעודכנים</small></div>
      <div class="sum-list">
        <div><span>נגבה החודש</span><b>${nis(collected)}</b></div>
        <div><span>סה״כ חובות</span><b class="${debt ? 'red' : ''}">${nis(debt)}</b></div>
        <div><span>תדירויות</span><b class="small">${allowedFreqs(b).map(k => FREQ[k].l).join(', ')}</b></div>
      </div>
    </div>
    ${canPay() ? `<div class="res-actions"><button class="btn2" onclick="openDuesTemplate()">🏷️ תעריפים</button><button class="btn" onclick="openPayment()">+ רשום תשלום</button></div>` : ''}
  </div>
  <div class="card">
    <h2>דירות</h2>
    ${rows.map(({ a, l }) => `
      <div class="prow" onclick="goApt('${esc(a.id)}')">
        <span class="pnum st-${STATUS[l.status].c}">${esc(a.number)}</span>
        <div class="pinfo"><b>${a.family_name ? esc(a.family_name) : 'דירה ' + esc(a.number)}</b><small>${a.dues_exempt ? 'פטורה מדמי ועד' + (a.exempt_reason ? ' · ' + esc(a.exempt_reason) : '') : l.monthly ? nis(l.monthly) + ' לחודש · ' + FREQ[l.freq].l + (isStanding(a) ? ' · הו״ק' : '') : '—'}</small></div>
        <span class="chip-st st-${STATUS[l.status].c}">${STATUS[l.status].l(l)}</span>
        ${canPay() && l.status !== 'norate' && l.status !== 'exempt' ? `<button class="plus" onclick="event.stopPropagation();openPayment('${esc(a.id)}')" aria-label="רשום תשלום">+</button>` : ''}
      </div>`).join('')}
  </div>`;
}

// ---------- כרטיס דמי ועד בעמוד הדירה ----------
function duesCard(a, b) {
  if (a.dues_exempt) {
    return `<div class="card"><div class="head-row"><h2>💰 דמי ועד</h2>${canPay() ? `<button class="edit-ic" onclick="goAptSet('${esc(a.id)}')" aria-label="עריכה">✏️</button>` : ''}</div>
      <div class="exempt-box">🕊️ הדירה פטורה מדמי ועד${a.exempt_reason ? `<small>${esc(a.exempt_reason)}</small>` : ''}</div></div>`;
  }
  const l = ledger(a, b);
  if (l.status === 'norate') {
    return `<div class="card"><div class="head-row"><h2>💰 דמי ועד</h2>${canPay() ? `<button class="edit-ic" onclick="goAptSet('${esc(a.id)}')" aria-label="עריכה">✏️</button>` : ''}</div>
      <p class="muted">עוד לא הוגדר תעריף לדירה.</p></div>`;
  }
  const from = l.months.findIndex(m => m.k === addMonths(l.cur, -5));
  const strip = l.months.slice(Math.max(0, from), Math.max(0, from) + 12).filter(m => m.k >= l.start);
  const pays = paymentsOf(a.id);
  const big = l.balance < 0 ? `<div class="bal st-${STATUS[l.status].c}"><small>לתשלום</small><b>${nis(-l.balance)}</b></div>`
    : l.status === 'due' ? `<div class="bal st-flex"><small>תשלום צפוי עד ${fmtDate(l.graceDate)}</small><b>${nis(l.periodAmount)}</b></div>`
    : `<div class="bal st-ok"><small>${l.balance > 0 ? 'שולם מראש' : 'מעודכן'}</small><b>${l.balance > 0 ? nis(l.balance) : '✓'}</b></div>`;
  const reps = reportsOf(a.id).length;
  return `${reps ? `<button class="pending-banner" onclick="openReports('${esc(a.id)}')">💸 הדייר דיווח "שילמתי". לחץ לבדיקה<span>${reps}</span></button>` : ''}
  <div class="card">
    <div class="head-row"><h2>💰 דמי ועד <span class="rate-tag">${nis(l.monthly)} לחודש</span></h2>${canPay() ? `<button class="edit-ic" onclick="goAptSet('${esc(a.id)}')" aria-label="עריכה">✏️</button>` : ''}</div>
    <div class="bal-row">${big}
      <div class="bal-side"><span>שולם עד</span><b>${l.paidThrough ? monthLong(l.paidThrough) : '—'}</b></div></div>
    ${planBox(a, l)}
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

// ---------- כרטיס דמי ועד בהגדרות הדירה ----------
function duesSettingsCard(a, b) {
  const pen = canPay() ? `<button class="edit-ic" onclick="openSetRate('${esc(a.id)}')" aria-label="עריכה">✏️</button>` : '';
  if (a.dues_exempt) return `<div class="card"><div class="head-row"><h2>💰 דמי ועד</h2>${pen}</div>
      <div class="exempt-box">🕊️ הדירה פטורה מדמי ועד${a.exempt_reason ? `<small>${esc(a.exempt_reason)}</small>` : ''}</div></div>`;
  const l = ledger(a, b);
  return `<div class="card">
    <div class="head-row"><h2>💰 דמי ועד ${hasRate(a.id) ? `<span class="rate-tag">${nis(l.monthly)} לחודש</span>` : ''}</h2>${pen}</div>
    ${hasRate(a.id) ? '' : '<p class="muted">עוד לא הוגדר תעריף לדירה.</p>'}
    ${planBox(a, l)}
  </div>`;
}

// ---------- הסדר התשלום של הדירה (תצוגה ברורה לגזבר) ----------
function planBox(a, l) {
  const so = isStanding(a);
  const m = a.preferred_method === 'standing' ? 'bank' : a.preferred_method;
  let endTxt = '—', endCls = '';
  if (so) {
    if (a.so_end) {
      const end = String(a.so_end).slice(0, 10), d = daysBetween(today(), end);
      endTxt = monthLong(end.slice(0, 7));
      if (d < 0) { endTxt += ' · פג תוקף'; endCls = 'bad'; } else if (d <= 31) { endTxt += ' · בקרוב'; endCls = 'warn'; }
    } else endTxt = 'ללא תאריך סיום';
  }
  const cell = (label, value, cls = '') => `<div class="pb-cell ${cls}"><span>${label}</span><b>${value}</b></div>`;
  return `<div class="plan-box">
    <div class="pb-head"><span>💳 הסדר תשלום</span></div>
    <div class="pb-grid">
      ${cell('אמצעי תשלום', m ? esc(METHODS[m] || m) : 'לא הוגדר', m ? '' : 'muted')}
      ${cell('תדירות', esc(FREQ[l.freq].l))}
      ${cell('הוראת קבע', so ? '✓ כן' : 'לא', so ? 'good' : '')}
      ${so ? cell('יום ירידה', a.so_day ? 'ה-' + esc(a.so_day) + ' בחודש' : 'לא הוגדר', a.so_day ? '' : 'muted') : ''}
      ${so ? cell('בתוקף עד', endTxt, endCls) : ''}
    </div>
  </div>`;
}

// ---------- רישום תשלום ----------
let payCtx = null;
function openPayment(aptId, prefill) {
  const b = current();
  const apts = aptsOf(b.id).filter(a => hasRate(a.id) && !a.dues_exempt).sort((x, y) => parseFloat(x.number) - parseFloat(y.number));
  if (!apts.length) return toast('קודם צריך להגדיר תעריפים');
  const a = apts.find(x => x.id === aptId) || apts[0];
  payCtx = Object.assign({ reportId: null }, prefill || {});
  const methods = (b.payment_methods && b.payment_methods.length ? b.payment_methods : ['bank']);
  $('modal').innerHTML = `
  <div class="sheet-bg" onclick="if(event.target===this)cancelModal()"><div class="sheet">
    <div class="grip"></div>
    <h2>💰 ${payCtx.reportId ? 'אישור תשלום שדווח' : 'רישום תשלום'}</h2>
    <label>דירה</label>
    <select id="p_apt" onchange="payDefaults(true)" ${payCtx.reportId ? 'disabled' : ''}>${apts.map(x => `<option value="${esc(x.id)}" ${x.id === a.id ? 'selected' : ''}>דירה ${esc(x.number)}${x.family_name ? ' · ' + esc(x.family_name) : ''}</option>`).join('')}</select>
    <label>כמה חודשים התשלום מכסה?</label>
    <div class="chips" id="p_months">${[1, 2, 3, 6, 12].map(n => `<button class="mchip" data-n="${n}" onclick="payMonths(${n})">${n === 1 ? 'חודש' : n === 12 ? 'שנה' : n + ' חודשים'}</button>`).join('')}</div>
    <div class="row">
      <div><label>סכום (₪)</label><input id="p_amount" type="number" inputmode="decimal" min="0" step="0.01" oninput="markMonths(0);payPreview()"></div>
      <div><label>תאריך קבלת הכסף</label><input id="p_date" type="date" max="${today()}"></div>
    </div>
    <label>אמצעי תשלום</label>
    <div class="seg wrap" id="p_method">${methods.map(m => `<button data-k="${m}" onclick="pickRole(this,'${m}')">${METHODS[m] || m}</button>`).join('')}</div>
    <label>אסמכתא (לא חובה)</label><input id="p_ref" placeholder="מספר העברה / צ׳ק" autocomplete="off">
    <label>הערה (לא חובה)</label><input id="p_notes" autocomplete="off">
    <div class="pay-preview" id="p_preview"></div>
    <div class="actions">
      <button class="btn" id="p_save" onclick="savePayment()">אישור ורישום ✓</button>
      <button class="btn2" onclick="cancelModal()">ביטול</button>
    </div>
  </div></div>`;
  payDefaults(false);
}
function payApt() { return state.apartments.find(x => x.id === $('p_apt').value); }
function payDefaults(changedApt) {
  const a = payApt(), b = current();
  const methods = [...document.querySelectorAll('#p_method button')].map(x => x.dataset.k);
  const m = payCtx.method && methods.includes(payCtx.method) ? payCtx.method : (a.preferred_method && methods.includes(a.preferred_method) ? a.preferred_method : methods[0]);
  const btn = document.querySelector(`#p_method button[data-k="${m}"]`); pickRole(btn, m);
  $('p_date').value = (!changedApt && payCtx.date) || today();
  $('p_ref').value = (!changedApt && payCtx.reference) || '';
  $('p_notes').value = (!changedApt && payCtx.note) || '';
  if (!changedApt && payCtx.amount) { $('p_amount').value = payCtx.amount; markMonths(0); payPreview(); return; }
  const l = ledger(a, b);
  if (l.balance < 0) { $('p_amount').value = -l.balance; markMonths(0); payPreview(); }
  else payMonths(FREQ[l.freq].n);
}
function markMonths(n) { document.querySelectorAll('#p_months .mchip').forEach(x => x.classList.toggle('on', Number(x.dataset.n) === n)); }
function payMonths(n) {
  const r = amountForMonths(payApt(), current(), n);
  $('p_amount').value = r.amount || '';
  markMonths(n); payPreview();
}
function payPreview() {
  const a = payApt();
  const amt = Number($('p_amount').value) || 0;
  const before = ledger(a, current());
  const after = ledger(a, current(), amt);
  let txt = `עכשיו: ${before.paidThrough ? 'שולם עד ' + monthLong(before.paidThrough) : 'לא שולם'}`;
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
  const rid = payCtx.reportId;
  api('addPayment', p)
    .then(d => rid ? api('resolveReport', rid, 'approved', d.newId) : d)
    .then(d => { state = d; closeModal(); render(); toast(rid ? 'הדיווח אושר והתשלום נרשם ✓' : 'התשלום נרשם ✓'); })
    .catch(e => { $('p_save').disabled = false; fail(e); });
}

// ---------- דיווחי "שילמתי" ----------
function openReports(aptId) {
  const list = (aptId ? reportsOf(aptId) : reportsInBuilding(currentId)).map(r => ({ r, a: state.apartments.find(x => x.id === r.apartment_id) }));
  if (!list.length) { closeModal(); return toast('אין דיווחים ממתינים'); }
  $('modal').innerHTML = `
  <div class="sheet-bg" onclick="if(event.target===this)cancelModal()"><div class="sheet">
    <div class="grip"></div>
    <h2>💸 דיווחי "שילמתי" (${list.length})</h2>
    <p class="muted">בדוק בבנק שהכסף נכנס. באישור תזין את תאריך הקבלה והאסמכתא, והתשלום יירשם.</p>
    ${list.map(({ r, a }) => `<div class="sub">
      <div class="sub-head"><span class="sub-num">${esc(a.number)}</span><div><b>${r.amount ? nis(r.amount) : 'סכום לא צוין'}</b>
        <small>${a.family_name ? esc(a.family_name) + ' · ' : ''}${r.paid_on ? 'שולם ב-' + fmtDate(r.paid_on) : ''}${r.method ? ' · ' + (METHODS[r.method] || esc(r.method)) : ''}</small></div></div>
      ${r.reference ? `<div class="sub-fill">אסמכתא: ${esc(r.reference)}</div>` : ''}
      ${r.note ? `<div class="sub-fill">📝 ${esc(r.note)}</div>` : ''}
      <small class="muted">דווח ${fmtDate(r.created_at)}</small>
      ${canPay() ? `<div class="actions">
        <button class="btn" onclick="approveReport('${esc(r.id)}')">✓ אישור ורישום</button>
        <button class="btn-danger" onclick="rejectReport('${esc(r.id)}','${aptId ? esc(aptId) : ''}')">דחייה</button></div>` : ''}
    </div>`).join('')}
  </div></div>`;
}
function approveReport(id) {
  const r = state.reports.find(x => x.id === id);
  openPayment(r.apartment_id, { reportId: id, amount: r.amount, date: r.paid_on && r.paid_on <= today() ? r.paid_on : today(), method: r.method, reference: r.reference, note: r.note ? 'מהדייר: ' + r.note : '' });
}
function rejectReport(id, aptId) {
  if (!confirm('לדחות את הדיווח? לא יירשם תשלום.')) return;
  api('resolveReport', id, 'rejected').then(d => {
    state = d; render(); toast('הדיווח נדחה');
    if ((aptId ? reportsOf(aptId) : reportsInBuilding(currentId)).length) openReports(aptId || null); else closeModal();
  }).catch(fail);
}

function openVoid(id) {
  const p = state.payments.find(x => x.id === id);
  const reason = prompt(`לבטל את התשלום של ${nis(p.amount)} מ-${fmtDate(p.received_at)}?\nהתשלום יישאר בהיסטוריה כמבוטל.\nסיבת הביטול:`);
  if (reason == null) return;
  api('voidPayment', id, reason.trim()).then(d => { state = d; render(); toast('התשלום בוטל'); }).catch(fail);
}

// ---------- הגדרות תשלום לדירה (תעריף + הסדר תשלום) ----------
function openSetRate(aptId) {
  const a = state.apartments.find(x => x.id === aptId);
  const b = current();
  const from = hasRate(aptId) ? curMonth() : b.billing_start.slice(0, 7);
  const cur = rateFor(aptId, curMonth()) || rateFor(aptId, b.billing_start.slice(0, 7));
  const methods = allowedMethods(b), freqs = allowedFreqs(b);
  const pm = a.preferred_method === 'standing' ? 'bank' : a.preferred_method;
  const m0 = methods.includes(pm) ? pm : (methods.length === 1 ? methods[0] : '');
  const so0 = isStanding(a);
  $('modal').innerHTML = `
  <div class="sheet-bg" onclick="if(event.target===this)cancelModal()"><div class="sheet">
    <div class="grip"></div>
    <h2>הגדרות תשלום · דירה ${esc(a.number)}</h2>
    <div class="toggle" onclick="const s=this.querySelector('.sw');s.classList.toggle('on');$('r_body').style.display=s.classList.contains('on')?'none':'';$('r_exempt_box').style.display=s.classList.contains('on')?'':'none'">
      <span>🕊️ הדירה פטורה מדמי ועד</span><span class="sw ${a.dues_exempt ? 'on' : ''}" id="r_exempt"></span></div>
    <div id="r_exempt_box" style="${a.dues_exempt ? '' : 'display:none'}"><label>סיבה (לא חובה)</label><input id="r_reason" value="${esc(a.exempt_reason)}" placeholder="למשל: דירת השוער"></div>
    <div id="r_body" style="${a.dues_exempt ? 'display:none' : ''}">
    <div class="row">
      <div><label>סכום חודשי (₪)</label><input id="r_amount" type="number" inputmode="decimal" min="0" step="0.01" value="${cur || ''}" data-orig="${cur || ''}"></div>
      <div><label>החל מחודש</label><input id="r_from" type="month" value="${from}"></div>
    </div>
    <p class="sec">💳 הסדר תשלום</p>
    <label>אמצעי תשלום</label>
    ${methods.length === 1 ? `<div class="fixed">${METHODS[methods[0]]} <small>(היחיד שהבניין מאשר)</small></div><input type="hidden" id="r_method" value="${methods[0]}">`
      : `<select id="r_method" onchange="$('r_sobox').style.display=SO_METHODS.includes(this.value)?'':'none'"><option value="">לא ידוע</option>${methods.map(k => `<option value="${k}" ${m0 === k ? 'selected' : ''}>${METHODS[k]}</option>`).join('')}</select>`}
    <label>כל כמה זמן</label>
    ${freqs.length === 1 ? `<div class="fixed">${FREQ[freqs[0]].l}</div><input type="hidden" id="r_freq" value="${freqs[0]}">`
      : `<select id="r_freq">${freqs.map(k => `<option value="${k}" ${freqOf(a, b) === k ? 'selected' : ''}>${FREQ[k].l}</option>`).join('')}</select>`}
    <div id="r_sobox" style="${SO_METHODS.includes(m0) ? '' : 'display:none'}">
    <div class="toggle" onclick="const s=this.querySelector('.sw');s.classList.toggle('on');$('r_so').style.display=s.classList.contains('on')?'':'none'">
      <span>🔁 משלמים בהוראת קבע</span><span class="sw ${so0 ? 'on' : ''}" id="r_standing"></span></div>
    <div id="r_so" style="${so0 ? '' : 'display:none'}">
      <div class="row">
        <div><label>יום ירידה בחודש</label><input id="r_soday" type="number" inputmode="numeric" min="1" max="31" value="${esc(a.so_day)}" placeholder="למשל 10"></div>
        <div><label>מסתיימת בחודש</label><input id="r_soend" type="month" value="${a.so_end ? String(a.so_end).slice(0, 7) : ''}"></div>
      </div>
      <p class="muted">השאר "מסתיימת" ריק אם אין תאריך סיום.</p>
    </div>
    </div>
    </div>
    <div class="actions"><button class="btn" onclick="saveRate('${esc(aptId)}')">שמירה</button><button class="btn2" onclick="cancelModal()">ביטול</button></div>
  </div></div>`;
}
function saveRate(aptId) {
  const a0 = state.apartments.find(x => x.id === aptId);
  const exempt = $('r_exempt').classList.contains('on');
  if (exempt || a0.dues_exempt) {
    const reason = $('r_reason').value.trim();
    if (exempt) {
      if (a0.dues_exempt && (a0.exempt_reason || '') === reason) return closeModal();
      return api('saveApartment', Object.assign({}, a0, { dues_exempt: true, exempt_reason: reason }))
        .then(d => { state = d; closeModal(); render(); toast('הדירה סומנה כפטורה ✓'); }).catch(fail);
    }
  }
  const el = $('r_amount'), amount = Number(el.value), from = $('r_from').value;
  if (el.value === '' || !(amount >= 0)) return toast('נא להזין סכום');
  if (!from) return toast('נא לבחור חודש');
  const method = $('r_method').value, freq = $('r_freq').value;
  const standing = SO_METHODS.includes(method) && $('r_standing').classList.contains('on');
  const soDay = standing && $('r_soday').value ? Number($('r_soday').value) : null;
  if (soDay != null && !(soDay >= 1 && soDay <= 31)) return toast('יום ירידה צריך להיות בין 1 ל-31');
  const soEnd = standing && $('r_soend').value ? $('r_soend').value + '-01' : null;
  const a = state.apartments.find(x => x.id === aptId);
  const rateChanged = el.value !== el.dataset.orig || !hasRate(aptId);
  const plan = { preferred_method: method, pay_frequency: freq, standing_order: standing, so_day: soDay, so_end: soEnd, dues_exempt: false, exempt_reason: null };
  const planChanged = a.dues_exempt || isStanding(a) !== standing || (a.preferred_method || '') !== method || (a.pay_frequency || '') !== freq || String(a.so_day || '') !== String(soDay || '') || String(a.so_end || '').slice(0, 7) !== String(soEnd || '').slice(0, 7);
  let chain = Promise.resolve(state);
  if (rateChanged) chain = chain.then(() => api('setDues', [{ apartment_id: aptId, amount, effective_from: from + '-01' }]));
  if (planChanged) chain = chain.then(d => api('saveApartment', Object.assign({}, (d.apartments || []).find(x => x.id === aptId) || a, plan)));
  chain.then(d => { state = d; closeModal(); render(); toast('נשמר ✓'); }).catch(fail);
}

// ---------- התראות לגזבר ----------
function computeAlerts(b) {
  const out = [];
  const t = today();
  aptsOf(b.id).forEach(a => {
    if (!hasRate(a.id) || a.dues_exempt) return;
    const l = ledger(a, b);
    const who = 'דירה ' + a.number + (a.family_name ? ' (' + a.family_name + ')' : '');
    const standing = isStanding(a);
    if (standing && a.so_end) {
      const end = String(a.so_end).slice(0, 10), d = daysBetween(t, end);
      if (d < 0) out.push({ sev: 2, apt: a.id, icon: '🔚', text: `הוראת הקבע של ${who} הסתיימה ב-${fmtDate(end)}. כדאי לבקש חידוש או לעדכן הסדר.` });
      else if (d <= 31) out.push({ sev: 1, apt: a.id, icon: '⏳', text: `הוראת הקבע של ${who} מסתיימת ב-${fmtDate(end)}.` });
    }
    const curPeriodPaid = l.months[l.p0] && l.months[l.p0].st === 'paid';
    if (standing && l.balance < 0) {
      out.push({ sev: 3, apt: a.id, icon: '⚠️', text: `הוראת הקבע של ${who} לא נקלטה${a.so_day ? ' (יורדת ב-' + a.so_day + ' לחודש)' : ''}. חסרים ${nis(-l.balance)}.` });
    } else if (!standing && (l.status === 'late' || l.status === 'partial')) {
      out.push({ sev: 2, apt: a.id, icon: '🔴', text: `${who} ${l.status === 'late' ? 'בפיגור' : 'שילמה חלקית'}: ${nis(-l.balance)} לתשלום.` });
    }
    if (!standing && FREQ[l.freq].n > 1 && l.paidThrough === l.cur && daysBetween(t, addMonths(l.cur, 1) + '-01') <= 10) {
      out.push({ sev: 0, apt: a.id, icon: '📅', text: `${who} משלמת ${FREQ[l.freq].l}. התשלום הבא צפוי ב-${fmtDate(addMonths(l.cur, 1) + '-01')}.` });
    }
  });
  const subs = pendingInBuilding(b.id);
  subs.forEach(s => {
    const a = state.apartments.find(x => x.id === s.apartment_id);
    out.push({ sev: 1, apt: a.id, go: 'res', icon: '📥', text: `דירה ${a.number} שלחה פרטים שממתינים לאישור.` });
  });
  return out.sort((x, y) => y.sev - x.sev);
}
function bellButton(b) {
  const n = computeAlerts(b).filter(x => x.sev > 0).length;
  try { if (navigator.setAppBadge) n ? navigator.setAppBadge(n) : navigator.clearAppBadge(); } catch (e) { /* לא נתמך */ }
  return `<button class="bell" onclick="openAlerts()" aria-label="התראות">🔔${n ? `<span>${n}</span>` : ''}</button>`;
}
function openAlerts() {
  const list = computeAlerts(current());
  $('modal').innerHTML = `
  <div class="sheet-bg" onclick="if(event.target===this)cancelModal()"><div class="sheet">
    <div class="grip"></div>
    <h2>🔔 התראות</h2>
    ${list.length ? list.map(x => `<button class="alert-row sev${x.sev}" onclick="${x.go === 'res' ? 'goRes' : 'goApt'}('${esc(x.apt)}')"><span>${x.icon}</span><div>${esc(x.text)}</div><span class="chev">‹</span></button>`).join('')
      : '<div class="empty-box"><div class="empty-em">🎉</div><p>אין התראות. הכול מעודכן.</p></div>'}
  </div></div>`;
}

// ---------- תבנית תעריפים ----------
function openDuesTemplate() {
  const b = current();
  const apts = aptsOf(b.id).filter(a => !a.dues_exempt);
  const groupBy = key => { const g = {}; apts.forEach(a => { const k = key(a); (g[k] = g[k] || []).push(a); }); return g; };
  const byRooms = groupBy(a => a.rooms === '' ? '' : String(a.rooms));
  const byType = groupBy(a => a.type || 'רגילה');
  const common = list => { const v = [...new Set(list.map(a => rateFor(a.id, curMonth())))]; return v.length === 1 && v[0] ? v[0] : ''; };
  const roomKeys = Object.keys(byRooms).sort((x, y) => (x === '' ? 99 : Number(x)) - (y === '' ? 99 : Number(y)));
  const special = Object.keys(byType).filter(t => t !== 'רגילה');
  const anyRate = apts.some(a => hasRate(a.id));
  $('modal').innerHTML = `
  <div class="sheet-bg" onclick="if(event.target===this)cancelModal()"><div class="sheet">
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
    <div class="actions"><button class="btn" onclick="applyTemplate()">החלה ✓</button><button class="btn2" onclick="cancelModal()">ביטול</button></div>
  </div></div>`;
}
function applyTemplate() {
  const rooms = {}, types = {};
  document.querySelectorAll('.t-in').forEach(i => { if (i.value !== '') (i.dataset.kind === 'rooms' ? rooms : types)[i.dataset.key] = Number(i.value); });
  const from = $('t_from').value;
  if (!from) return toast('נא לבחור חודש');
  const list = [];
  aptsOf(currentId).forEach(a => {
    if (a.dues_exempt) return;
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
  <div class="sheet-bg" onclick="if(event.target===this)cancelModal()"><div class="sheet">
    <div class="grip"></div>
    <h2>⚙️ הגדרות גבייה · ${esc(b.name)}</h2>
    <label>מתחילים לגבות מ</label><input id="g_start" type="month" value="${b.billing_start.slice(0, 7)}">
    <label>תדירויות תשלום מותרות</label>
    <div class="chips" id="g_freqs">${FREQ_KEYS.map(k => `<button class="mchip ${allowedFreqs(b).includes(k) ? 'on' : ''}" data-k="${k}" onclick="this.classList.toggle('on')">${FREQ[k].l}</button>`).join('')}</div>
    <p class="muted">כל דירה בוחרת מתוכן. הראשונה ברשימה היא ברירת המחדל.</p>
    <label>אמצעי תשלום מקובלים</label>
    <div class="chips" id="g_methods">${PAY_METHODS.map(k => `<button class="mchip ${sel.has(k) || (k === 'bank' && sel.has('standing')) ? 'on' : ''}" data-k="${k}" onclick="this.classList.toggle('on')">${METHODS[k]}</button>`).join('')}</div>
    <p class="sec">🏦 חשבון הבנק של הבניין</p>
    <div class="row">
      <div><label>בנק</label><input id="g_bank" value="${esc(b.bank_name)}" placeholder="למשל: הפועלים"></div>
      <div><label>סניף</label><input id="g_branch" value="${esc(b.bank_branch)}" inputmode="numeric"></div>
    </div>
    <div class="row">
      <div><label>מספר חשבון</label><input id="g_account" value="${esc(b.bank_account)}" inputmode="numeric" dir="ltr"></div>
      <div><label>על שם</label><input id="g_holder" value="${esc(b.bank_holder)}" placeholder="ועד הבית"></div>
    </div>
    <label>טלפון לביט / פייבוקס (לא חובה)</label><input id="g_bit" type="tel" inputmode="tel" dir="ltr" value="${esc(b.bit_phone)}">
    <label>הערה נוספת לדיירים (לא חובה)</label>
    <textarea id="g_info" placeholder="למשל: נא לציין מספר דירה בהעברה">${esc(b.payment_info || '')}</textarea>
    <p class="muted">הפרטים יופיעו בתזכורות ובדף "שילמתי" של הדייר.</p>
    <div class="actions"><button class="btn" onclick="saveBilling()">שמירה</button><button class="btn2" onclick="cancelModal()">ביטול</button></div>
  </div></div>`;
}
function saveBilling() {
  const methods = [...document.querySelectorAll('#g_methods .mchip.on')].map(x => x.dataset.k);
  if (!methods.length) return toast('צריך לפחות אמצעי תשלום אחד');
  const freqs = [...document.querySelectorAll('#g_freqs .mchip.on')].map(x => x.dataset.k);
  if (!freqs.length) return toast('צריך לפחות תדירות אחת');
  const s = { allowed_frequencies: freqs, billing_frequency: freqs[0], billing_start: $('g_start').value + '-01', payment_methods: methods, payment_info: $('g_info').value.trim(),
    bank_name: $('g_bank').value.trim(), bank_branch: $('g_branch').value.trim(), bank_account: $('g_account').value.trim(),
    bank_holder: $('g_holder').value.trim(), bit_phone: $('g_bit').value.trim() };
  if (!$('g_start').value) return toast('נא לבחור חודש התחלה');
  api('saveBilling', currentId, s).then(d => { state = d; closeModal(); render(); toast('נשמר ✓'); }).catch(fail);
}

// ---------- תזכורת ידנית ----------
function openReminder(aptId) {
  const a = state.apartments.find(x => x.id === aptId);
  const b = state.buildings.find(x => x.id === a.building_id);
  const l = ledger(a, b);
  const people = contactsOf(aptId).filter(c => c.active && c.phone).sort((x, y) => y.is_primary - x.is_primary);
  const bank = bankLines(b);
  const link = payUrl(a, -l.balance);
  const msg = c => `שלום ${c.name.split(' ')[0]} 👋\nתזכורת ידידותית מוועד הבית ${b.name}: לדירה ${a.number} יש יתרה לתשלום של ${nis(-l.balance)} עבור דמי ועד.` +
    (bank ? `\n\nפרטי תשלום:\n${bank}` : '') + `\n\nאחרי התשלום, נשמח שתאשרו כאן בלחיצה:\n${link}\n\nתודה! 🙏`;
  $('modal').innerHTML = `
  <div class="sheet-bg" onclick="if(event.target===this)cancelModal()"><div class="sheet">
    <div class="grip"></div>
    <h2>📣 תזכורת לדירה ${esc(a.number)}</h2>
    <p class="muted">יתרה לתשלום: <b>${nis(-l.balance)}</b>. בחר למי לשלוח, ונפתח וואטסאפ עם הודעה מוכנה. ההודעה לא נשלחת עד שתלחץ שליחה בוואטסאפ.</p>
    ${people.length ? people.map(c => `
      <button class="brow" onclick="openWhatsApp(decodeURIComponent('${encodeURIComponent(msg(c))}'),'${esc(c.phone)}')">
        <span class="em">💬</span><span class="bt"><b>${esc(c.name)} ${c.is_primary ? '⭐' : ''}</b><small>${ROLES[c.role] || ''} · ${esc(c.phone)}</small></span></button>`).join('')
      : `<p class="muted">אין בדירה אנשי קשר עם טלפון.</p><button class="btn2 block" onclick="closeModal();shareApt('${esc(aptId)}')">שלח לדייר קישור למילוי פרטים</button>`}
  </div></div>`;
}
