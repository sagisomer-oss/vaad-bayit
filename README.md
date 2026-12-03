# ועד בית

אפליקציית ווב לניהול ועד בית: בניין ודירות, דיירים, גבייה, תחזוקה והוצאות.
עובדת מהמחשב ומהטלפון (אפשר להוסיף למסך הבית).

- **ממשק:** אתר סטטי (HTML/JS) שמתארח ב-GitHub Pages
- **נתונים והתחברות:** Supabase (מסד נתונים + כניסה בקישור למייל)

## מצב נוכחי
- [x] שלב 1: הגדרת הבניין, הקומות והדירות (כולל תמיכה בכמה בניינים)
- [x] שלב 2: דיירים, אנשי קשר, היסטוריה וטופס מילוי עצמי לדיירים (עם אישור ועד)
- [x] שלב 3: גבייה: תעריפים לפי תבנית, רישום תשלומים (גזבר בלבד), יתרות, תזכורות ידניות ואישור "שילמתי" מהדייר
- [ ] שלב 4: הוצאות וספקים
- [ ] שלב 5: משימות תחזוקה

## התקנה (פעם אחת)

### 1. Supabase
1. נרשמים ב-supabase.com ויוצרים פרויקט חדש (אזור: Frankfurt / Europe).
2. **SQL Editor ← New query** — מדביקים את `supabase/schema.sql`, מחליפים את `YOUR_EMAIL@example.com` באימייל שלך, ולוחצים **Run**.
   אחר כך מריצים באותו אופן את העדכונים לפי הסדר: `supabase/002_multi_buildings.sql`, `supabase/003_residents.sql`, `supabase/004_payments.sql`, `supabase/005_bank_and_reports.sql`, `supabase/006_payment_plans.sql`, `supabase/007_dues_exempt.sql`, `supabase/008_standing_and_prefill.sql`.
3. **Authentication ← URL Configuration** — ב-Site URL וב-Redirect URLs שמים את כתובת האתר (ראו שלב 2).
4. **Project Settings ← API** — מעתיקים את Project URL ואת המפתח הציבורי (anon / publishable) לקובץ `js/config.js`.

### 2. GitHub Pages
**Settings ← Pages ← Source: Deploy from a branch ← main / (root) ← Save.**
אחרי דקה-שתיים האתר זמין ב-`https://<user>.github.io/vaad-bayit/`.

### 3. הוספת חברי ועד
ב-SQL Editor:
```sql
insert into public.members (email, name, role) values ('someone@gmail.com', 'שם', 'member');
```
תפקידים: `admin` (מנהל), `treasurer` (גזבר), `member` (חבר ועד).

## אבטחה
המפתח הציבורי של Supabase גלוי בקוד בכוונה. הנתונים מוגנים בהרשאות (RLS) במסד הנתונים:
רק מי שמופיע בטבלת `members` ונכנס עם האימייל שלו יכול לראות ולערוך.
