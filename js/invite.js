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
      family_name: '', is_rented: false, payer: 'owner', parking: '', storage: '', note: '',
      contacts: [{ name: '', phone: '', email: '' }],
      owner: { name: '', phone: '', email: '' }
    };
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
    <h1 class="wz-title">נעים להכיר 😊</h1>
    <p class="wz-sub">כמה פרטים קטנים, וסיימנו</p>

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
      </div>
      <p class="sec">מי משלם את דמי הוועד?</p>
      <div class="seg big">
        <button class="${inv.payer === 'tenant' ? 'on' : ''}" onclick="inv.payer='tenant';inv.entered=true;renderInvite()">אנחנו</button>
        <button class="${inv.payer !== 'tenant' ? 'on' : ''}" onclick="inv.payer='owner';inv.entered=true;renderInvite()">בעל/ת הדירה</button>
      </div>` : ''}

    ${a.needs_parking || a.needs_storage ? `
      <p class="sec">עוד פרט קטן 🅿️ <span class="muted">(השאירו ריק אם אין)</span></p>
      <div class="row">
        ${a.needs_parking ? `<input class="big-input" placeholder="מספר חניה" value="${esc(inv.parking)}" oninput="inv.parking=this.value">` : ''}
        ${a.needs_storage ? `<input class="big-input" placeholder="מספר מחסן" value="${esc(inv.storage)}" oninput="inv.storage=this.value">` : ''}
      </div>` : ''}

    <p class="sec">הערה לוועד <span class="muted">(לא חובה)</span></p>
    <textarea class="big-input" rows="2" oninput="inv.note=this.value">${esc(inv.note)}</textarea>

    <p class="privacy">🔒 הפרטים ישמשו את ועד הבית בלבד, ולא יוצגו לדיירים אחרים.</p>
    <div class="wz-nav"><button class="cta" id="i_send" onclick="invSubmit()">שליחה ✓</button></div>
  </div></div>`;
  inv.entered = true;
}

function invPick(num) { inv.apt = inv.info.apartments.find(a => a.number === num); inv.step = 'form'; inv.entered = false; renderInvite(); window.scrollTo(0, 0); }
function invRented(v) { inv.is_rented = v; if (!v) inv.payer = 'owner'; renderInvite(); }
function invAddContact() { inv.contacts.push({ name: '', phone: '', email: '' }); renderInvite(); }
function invDelContact(i) { inv.contacts.splice(i, 1); renderInvite(); }

function invSubmit() {
  const people = inv.contacts.map(c => ({ name: c.name.trim(), phone: c.phone.trim(), email: c.email.trim() })).filter(c => c.name || c.phone);
  if (!inv.family_name.trim()) { toast('נא למלא שם משפחה'); $('i_family').focus(); return; }
  if (!people.length || people.some(c => !c.name)) return toast('נא למלא שם לכל איש קשר');
  if (people.some(c => !validPhone(c.phone))) return toast('אחד ממספרי הטלפון לא נראה תקין');
  const role = inv.is_rented ? 'tenant' : 'owner';
  const contacts = people.map(c => Object.assign(c, { role }));
  if (inv.is_rented && inv.owner.name.trim()) {
    if (inv.owner.phone.trim() && !validPhone(inv.owner.phone)) return toast('הטלפון של בעל הדירה לא נראה תקין');
    contacts.push({ name: inv.owner.name.trim(), phone: inv.owner.phone.trim(), email: '', role: 'owner' });
  }
  const payload = {
    family_name: inv.family_name.trim(), is_rented: inv.is_rented, payer: inv.is_rented ? inv.payer : 'owner',
    parking: inv.parking.trim(), storage: inv.storage.trim(), note: inv.note.trim().slice(0, 500), contacts
  };
  const btn = $('i_send'); btn.disabled = true; btn.textContent = 'שולחים…';
  api('submitInvite', inv.tok, inv.apt.number, payload)
    .then(() => { inv.step = 'done'; renderInvite(); confetti(); })
    .catch(() => { btn.disabled = false; btn.textContent = 'שליחה ✓'; toast('השליחה נכשלה, נסו שוב'); });
}
