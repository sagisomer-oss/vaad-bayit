// גרסת האפליקציה. כשהיא משתנה ב-version.json, האפליקציה מתעדכנת לבד.
const APP_VERSION = '17';

(async function checkUpdate() {
  try {
    const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
    const { v } = await r.json();
    if (v && v !== APP_VERSION && sessionStorage.getItem('vaad.reloaded') !== v) {
      sessionStorage.setItem('vaad.reloaded', v);
      await fetch(location.pathname, { cache: 'reload' }).catch(() => {});
      location.reload();
    }
  } catch (e) { /* בלי רשת או מצב קובץ מקומי: ממשיכים כרגיל */ }
})();

watchModal();
start();
