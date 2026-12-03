// ===================== טופס מילוי לדייר (בלי התחברות) =====================
let inv = null;

async function startInvite(tok) {
  $('hdr').style.display = 'none';
  try {
    const info = await api('inviteInfo', tok);
    if (!info) return inviteMsg('🔗', 'הקישור לא תקין', 'ייתכן שהוועד החליף אותו. בקשו מהוועד קישור חדש.');
    inv = {
      tok, info, step: info.mode === 'apartment' ? 'form' : 'pick',
      apt: info.mode === 'apartment' ? info.apartments[0] : null,
      family_name: '', is_rented: false, parking: '', storage: '', note: '',
      contacts: [{ name: '', phone: '', email: '' }],
      owner: { name: '', phone: '', email: '' }
    };
    const bm = allowedMethods(info.building);
    const bf = info.building.allowed_frequencies && info.building.allowed_frequencies.length ? FREQ_KEYS.filter(k => info.building.allowed_frequencies.includes(k)) : ['monthly'];
    inv.methods = bm; inv.freqs = bf;
    inv.plan = { method: bm.length === 1 ? bm[0] : '', frequency: bf[0], standing: false, so_day: '', so_end: '', no_end: true };
    if (info.current) prefillInvite(info.current, bm, bf);
    setTheme(info.building.color);
    renderInvite();
  } catch (e) { inviteMsg('😕', 'משהו השתבש', 'נסו לפתוח את הקישור שוב בעוד רגע.'); }
}

function inviteMsg(em, title, sub) {
  $('app').innerHTML = `<div class="wz"><div class="wz-body enter"><div class="hero">${em}</div>
    <h1 class="wz-title">${title}</h1><p class="wz-sub">${sub}</p></div></div>`;
}

function renderInvite() {
  const b = inv.info.building;
  const demo = IS_DEMO ? '<div class="demo">מצב תצוגה, הטופס לא נשלח באמת</div>' : '';
  if (inv.step === 'pick') {
    const byFloor = {};
    inv.info.apartments.forEach(a => (byFloor[a.floor] = byFloor[a.floor] || []).push(a));
    const floors = Object.keys(byFloor).map(Number).sort((x, y) => y - x);
    $('app').innerHTML = `<div class="wz">${demo}<div class="wz-body enter">
      <div class="hero">${b.emoji}</div>
      <h1 class="wz-title">היי! 👋</h1>
      <p class="wz-sub">ועד הבית של <b>${esc(b.name)}</b> מעדכן את פרטי הקשר.<br>באיזו דירה אתם גרים?</p>
      <div class="card">
        ${floors.map(f => `<div class="floor"><div class="floor-label">${floorName(f)}</div>
          <div class="apts">${byFloor[f].map(a => `<button class="apt pick" onclick="invPick('${esc(a.number)}')"><b>${esc(a.number)}</b></button>`).join('')}</div></div>`).join('')}
      </div></div></div>`;
    return;
  }
  if (inv.step === 'done') {
    $('app').innerHTML = `<div class="wz"><div class="wz-body enter"><div class="hero">🎉</div>
      <h1 class="wz-title">תודה רבה!</h1>
      <p class="wz-sub">הפרטים של דירה ${esc(inv.apt.number)} נשלחו לוועד הבית.<br>אפשר לסגור את הדף.</p></div></div>`;
    return;
  }
  const a = inv.apt;
  const cBlock = (c, i) => `
    <div class="cblock">
      ${i > 0 ? `<button class="x" onclick="invDelContact(${i})" aria-label="הסרה">✕</button>` : ''}
      <input class="big-input" placeholder="שם מלא" value="${esc(c.name)}" oninput="inv.contacts[${i}].name=this.value" autocomplete="name">
      <input class="big-input" placeholder="טלפון" type="tel" inputmode="tel" dir="ltr" value="${esc(c.phone)}" oninput="inv.contacts[${i}].phone=this.value" autocomplete="tel">
      <input class="big-input" placeholder="אימייל (לא חובה)" type="email" inputmode="email" dir="ltr" value="${esc(c.email)}" oninput="inv.contacts[${i}].email=this.value" autocomplete="email">
    </div>`;
  $('app').innerHTML = `<div class="wz">${demo}<div class="wz-body ${inv.entered ? '' : 'enter'}">
    <div class="wz-top">
      ${inv.info.mode === 'building' ? '<button class="icon-btn" onclick="inv.step=\'pick\';inv.entered=false;renderInvite()" aria-label="חזרה">→</button>' : '<span></span>'}
      <span class="apt-chip">${b.emoji} ${esc(b.name)} · דירה ${esc(a.number)}</span><span style="width:44px"></span>
    </div>
    <h1 class="wz-title">${inv.mode === 'update' ? 'עדכון פרטים ✏️' : 'נעים להכיר 😊'}</h1>
    <p class="wz-sub">${inv.mode === 'update' ? 'אלה הפרטים שרשומים אצלנו. בדקו ועדכנו מה שצריך' : 'כמה פרטים קטנים, וסיימנו'}</p>

    <p class="sec">שם המשפחה</p>
    <input class="big-input" id="i_family" placeholder="למשל: כהן" value="${esc(inv.family_name)}" oninput="inv.family_name=this.value" autocomplete="family-name">

    <p class="sec">אתם…</p>
    <div class="choice-row">
      <button class="choice ${!inv.is_rented ? 'on' : ''}" onclick="invRented(false)"><b>🏠 בעלי הדירה</b><span class="sample">וגרים בה</span></button>
      <button class="choice ${inv.is_rented ? 'on' : ''}" onclick="invRented(true)"><b>🔑 שוכרים</b><span class="sample">את הדירה</span></button>
    </div>

    <p class="sec">מי גר בדירה? <span class="muted">(אפשר כמה אנשים)</span></p>
    ${inv.contacts.map(cBlock).join('')}
    ${inv.contacts.length < 4 ? '<button class="btn2 block" onclick="invAddContact()">+ עוד איש קשר</button>' : ''}

    ${inv.is_rented ? `
      <p class="sec">פרטי בעלי הדירה <span class="muted">(אם ידוע)</span></p>
      <div class="cblock">
        <input class="big-input" placeholder="שם בעל/ת הדירה" value="${esc(inv.owner.name)}" oninput="inv.owner.name=this.value">
        <input class="big-input" placeholder="טלפון" type="tel" inputmode="tel" dir="ltr" value="${esc(inv.owner.phone)}" oninput="inv.owner.phone=this.value">
      </div>` : ''}

    ${a.needs_parking || a.needs_storage || inv.mode === 'update' ? `
      <p class="sec">${inv.mode === 'update' ? 'חניה ומחסן 🅿️' : 'עוד פרט קטן 🅿️'} <span class="muted">(השאירו ריק אם אין)</span></p>
      <div class="row">
        ${a.needs_parking || inv.mode === 'update' ? `<input class="big-input" placeholder="מספר חניה" value="${esc(inv.parking)}" oninput="inv.parking=this.value">` : ''}
        ${a.needs_storage || inv.mode === 'update' ? `<input class="big-input" placeholder="מספר מחסן" value="${esc(inv.storage)}" oninput="inv.storage=this.value">` : ''}
      </div>` : ''}

    ${planSection(b)}

    <p class="sec">הערה לוועד <span class="muted">(לא חובה)</span></p>
    <textarea class="big-input" rows="2" oninput="inv.note=this.value">${esc(inv.note)}</textarea>

    <p class="privacy">🔒 הפרטים ישמשו את ועד הבית בלבד, ולא יוצגו לדיירים אחרים.</p>
    <div class="wz-nav"><button class="cta" id="i_send" onclick="invSubmit()">שליחה ✓</button></div>
  </div></div>`;
  inv.entered = true;
}

function planSection(b) {
  if (inv.apt && inv.apt.exempt) return '';
  const pl = inv.plan;
  const bankInfo = b.bank_account ? `<small>🏦 ${esc(b.bank_name || '')}${b.bank_branch ? ', סניף ' + esc(b.bank_branch) : ''}, חשבון <span dir="ltr">${esc(b.bank_account)}</span></small>` : '';
  const methodPart = inv.methods.length === 1
    ? `<div class="fixed big">התשלום מתבצע ב${METHODS[inv.methods[0]] || inv.methods[0]}${inv.methods[0] === 'bank' ? bankInfo : ''}</div>`
    : `<p class="q">איך תשלמו?</p><div class="seg big wrap">${inv.methods.map(m => `<button class="${pl.method === m ? 'on' : ''}" onclick="inv.plan.method='${m}';inv.entered=true;renderInvite()">${METHODS[m] || m}</button>`).join('')}</div>`;
  const freqPart = inv.freqs.length === 1
    ? `<div class="fixed big">משלמים ${FREQ[inv.freqs[0]].l}</div>`
    : `<p class="q">כל כמה זמן?</p><div class="seg big wrap">${inv.freqs.map(k => `<button class="${pl.frequency === k ? 'on' : ''}" onclick="inv.plan.frequency='${k}';inv.entered=true;renderInvite()">${FREQ[k].l}</button>`).join('')}</div>`;
  const canSo = SO_METHODS.includes(pl.method);
  const so = canSo ? `
    <div class="toggle" onclick="inv.plan.standing=${!pl.standing};inv.entered=true;renderInvite()"><span>🔁 משלמים בהוראת קבע?</span><span class="sw ${pl.standing ? 'on' : ''}"></span></div>
    ${pl.standing ? `<div class="cblock" style="margin-top:10px">
      <p class="q">באיזה יום בחודש יורדת הוראת הקבע?</p>
      <input class="big-input" type="number" inputmode="numeric" min="1" max="31" placeholder="למשל 10" value="${esc(pl.so_day)}" oninput="inv.plan.so_day=this.value">
      <div class="toggle" onclick="inv.plan.no_end=${!pl.no_end};inv.entered=true;renderInvite()"><span>ללא תאריך סיום</span><span class="sw ${pl.no_end ? 'on' : ''}"></span></div>
      ${pl.no_end ? '' : `<p class="q">באיזה חודש היא מסתיימת?</p><input class="big-input" type="month" value="${esc(pl.so_end)}" oninput="inv.plan.so_end=this.value">`}
      <div style="height:10px"></div>
    </div>` : ''}` : '';
  return `<p class="sec">איך תשלמו דמי ועד? 💳</p>${methodPart}${freqPart}${so}`;
}

function prefillInvite(cur, bm, bf) {
  inv.mode = 'update';
  inv.family_name = cur.family_name || '';
  inv.is_rented = !!cur.is_rented;
  inv.parking = cur.parking || ''; inv.storage = cur.storage || '';
  const people = (cur.contacts || []).map(c => ({ name: c.name || '', phone: c.phone || '', email: c.email || '', role: c.role }));
  const dwellers = people.filter(c => !inv.is_rented || c.role !== 'owner');
  const owner = inv.is_rented ? people.find(c => c.role === 'owner') : null;
  inv.contacts = dwellers.length ? dwellers : [{ name: '', phone: '', email: '' }];
  if (owner) inv.owner = { name: owner.name, phone: owner.phone, email: owner.email };
  const p = cur.plan || {};
  const m = p.method === 'standing' ? 'bank' : p.method;
  inv.plan = {
    method: bm.includes(m) ? m : (bm.length === 1 ? bm[0] : ''),
    frequency: bf.includes(p.frequency) ? p.frequency : bf[0],
    standing: !!p.standing || p.method === 'standing',
    so_day: p.so_day ? String(p.so_day) : '', so_end: p.so_end ? String(p.so_end).slice(0, 7) : '', no_end: !p.so_end
  };
}

function invPick(num) { inv.apt = inv.info.apartments.find(a => a.number === num); inv.step = 'form'; inv.entered = false; renderInvite(); window.scrollTo(0, 0); }
function invRented(v) { inv.is_rented = v; renderInvite(); }
function invAddContact() { inv.contacts.push({ name: '', phone: '', email: '' }); renderInvite(); }
function invDelContact(i) { inv.contacts.splice(i, 1); renderInvite(); }

function invSubmit() {
  const people = inv.contacts.map(c => ({ name: c.name.trim(), phone: c.phone.trim(), email: c.email.trim(), fam: c.role === 'family' })).filter(c => c.name || c.phone);
  if (!inv.family_name.trim()) { toast('נא למלא שם משפחה'); $('i_family').focus(); return; }
  if (!people.length || people.some(c => !c.name)) return toast('נא למלא שם לכל איש קשר');
  if (people.some(c => !validPhone(c.phone))) return toast('אחד ממספרי הטלפון לא נראה תקין');
  const role = inv.is_rented ? 'tenant' : 'owner';
  const contacts = people.map(c => ({ name: c.name, phone: c.phone, email: c.email, role: c.fam ? 'family' : role }));
  if (inv.is_rented && inv.owner.name.trim()) {
    if (inv.owner.phone.trim() && !validPhone(inv.owner.phone)) return toast('הטלפון של בעל הדירה לא נראה תקין');
    contacts.push({ name: inv.owner.name.trim(), phone: inv.owner.phone.trim(), email: '', role: 'owner' });
  }
  const pl = inv.plan;
  const exempt = inv.apt && inv.apt.exempt;
  if (!exempt && !pl.method) return toast('נא לבחור איך תשלמו');
  const soOn = SO_METHODS.includes(pl.method) && pl.standing;
  if (soOn) {
    if (pl.so_day && !(Number(pl.so_day) >= 1 && Number(pl.so_day) <= 31)) return toast('יום הירידה צריך להיות בין 1 ל-31');
    if (!pl.no_end && !pl.so_end) return toast('נא לבחור מתי הוראת הקבע מסתיימת');
  }
  const plan = { method: pl.method, frequency: pl.frequency, standing: soOn,
    so_day: soOn && pl.so_day ? String(Number(pl.so_day)) : '',
    so_end: soOn && !pl.no_end && pl.so_end ? pl.so_end + '-01' : '' };
  const payload = {
    mode: inv.mode === 'update' ? 'update' : 'new',
    plan: exempt ? {} : plan, family_name: inv.family_name.trim(), is_rented: inv.is_rented,
    parking: inv.parking.trim(), storage: inv.storage.trim(), note: inv.note.trim().slice(0, 500), contacts
  };
  const btn = $('i_send'); btn.disabled = true; btn.textContent = 'שולחים…';
  api('submitInvite', inv.tok, inv.apt.number, payload)
    .then(() => { inv.step = 'done'; renderInvite(); confetti(); })
    .catch(() => { btn.disabled = false; btn.textContent = 'שליחה ✓'; toast('השליחה נכשלה, נסו שוב'); });
}

// ===================== דף "שילמתי" לדייר (מגיע רק מקישור בתזכורת) =====================
let pr = null;

async function startPayReport(tok, amt) {
  $('hdr').style.display = 'none';
  try {
    const info = await api('payLinkInfo', tok);
    if (!info) return inviteMsg('🔗', 'הקישור לא תקין', 'בקשו מהוועד קישור חדש.');
    const b = info.building;
    const methods = b.payment_methods && b.payment_methods.length ? b.payment_methods : ['bank'];
    pr = { tok, info, amount: amt && Number(amt) > 0 ? String(Number(amt)) : '', paid_on: today(), reference: '', note: '',
      method: info.apartment.preferred_method && methods.includes(info.apartment.preferred_method) ? info.apartment.preferred_method : methods[0], done: false };
    setTheme(b.color);
    renderPayReport();
  } catch (e) { inviteMsg('😕', 'משהו השתבש', 'נסו לפתוח את הקישור שוב בעוד רגע.'); }
}

function renderPayReport() {
  const b = pr.info.building, a = pr.info.apartment;
  const demo = IS_DEMO ? '<div class="demo">מצב תצוגה, הדיווח לא נשלח באמת</div>' : '';
  if (pr.done) {
    $('app').innerHTML = `<div class="wz"><div class="wz-body enter"><div class="hero">🙏</div>
      <h1 class="wz-title">תודה!</h1><p class="wz-sub">הוועד יקבל את הדיווח ויבדוק שהתשלום התקבל.<br>אפשר לסגור את הדף.</p></div></div>`;
    return;
  }
  const methods = b.payment_methods && b.payment_methods.length ? b.payment_methods : ['bank'];
  const copyBtn = v => `<button class="copy" onclick="copyText('${esc(v)}')">העתק</button>`;
  const bank = b.bank_account ? `
    <div class="bank-card">
      <div class="bank-row"><span>בנק</span><b>${esc(b.bank_name || '')}</b></div>
      ${b.bank_branch ? `<div class="bank-row"><span>סניף</span><b>${esc(b.bank_branch)}</b>${copyBtn(b.bank_branch)}</div>` : ''}
      <div class="bank-row"><span>חשבון</span><b dir="ltr">${esc(b.bank_account)}</b>${copyBtn(b.bank_account)}</div>
      ${b.bank_holder ? `<div class="bank-row"><span>על שם</span><b>${esc(b.bank_holder)}</b></div>` : ''}
    </div>` : '';
  const bit = b.bit_phone ? `<div class="bank-card"><div class="bank-row"><span>📱 ביט / פייבוקס</span><b dir="ltr">${esc(b.bit_phone)}</b>${copyBtn(b.bit_phone)}</div></div>` : '';
  $('app').innerHTML = `<div class="wz">${demo}<div class="wz-body ${pr.entered ? '' : 'enter'}">
    <div class="wz-top"><span></span><span class="apt-chip">${b.emoji} ${esc(b.name)} · דירה ${esc(a.number)}</span><span></span></div>
    <h1 class="wz-title">אישור תשלום 💸</h1>
    <p class="wz-sub">שילמתם דמי ועד? ספרו לנו, והגזבר יאשר.</p>
    ${pr.amount ? `<div class="due-box"><small>הסכום בתזכורת</small><b>₪${Number(pr.amount).toLocaleString('he-IL')}</b></div>` : ''}
    ${bank || bit ? `<p class="sec">לאן משלמים</p>${bank}${bit}` : ''}
    <p class="sec">פרטי התשלום ששילמתם</p>
    <div class="row">
      <div><label>סכום (₪)</label><input class="big-input" type="number" inputmode="decimal" min="0" step="0.01" value="${esc(pr.amount)}" oninput="pr.amount=this.value"></div>
      <div><label>מתי שילמתם?</label><input class="big-input" type="date" max="${today()}" value="${esc(pr.paid_on)}" oninput="pr.paid_on=this.value"></div>
    </div>
    <label>איך שילמתם?</label>
    <div class="seg big wrap">${methods.map(m => `<button class="${pr.method === m ? 'on' : ''}" onclick="pr.method='${m}';pr.entered=true;renderPayReport()">${METHODS[m] || m}</button>`).join('')}</div>
    <label>אסמכתא (לא חובה)</label><input class="big-input" value="${esc(pr.reference)}" oninput="pr.reference=this.value" placeholder="מספר העברה">
    <label>הערה (לא חובה)</label><input class="big-input" value="${esc(pr.note)}" oninput="pr.note=this.value" placeholder="למשל: שילמתי לרבעון">
    <div class="wz-nav"><button class="cta" id="pr_send" onclick="sendPayReport()">שילמתי ✓</button></div>
  </div></div>`;
  pr.entered = true;
}

function sendPayReport() {
  const amount = Number(pr.amount);
  if (!(amount > 0)) return toast('נא להזין את הסכום ששילמתם');
  if (!pr.paid_on) return toast('נא לבחור תאריך');
  const btn = $('pr_send'); btn.disabled = true; btn.textContent = 'שולחים…';
  api('submitPaymentReport', pr.tok, { amount, paid_on: pr.paid_on, method: pr.method, reference: pr.reference.trim(), note: pr.note.trim().slice(0, 500) })
    .then(() => { pr.done = true; renderPayReport(); confetti(); })
    .catch(() => { btn.disabled = false; btn.textContent = 'שילמתי ✓'; toast('השליחה נכשלה, נסו שוב'); });
}
