/**
 * شجرة العائلة — برنامج النشر الملحق بالجدول
 *
 * يضيف إلى الجدول قائمة «شجرة العائلة» فيها:
 *   - «فحص البيانات»: يبحث عن الأخطاء ولا ينشر شيئًا.
 *   - «نشر التحديث»: يفحص، فإن سلمت البيانات حفظ نسخة جديدة يقرؤها التطبيق.
 *   - «الرجوع للنسخة السابقة»: يعيد نشر النسخة التي قبل الأخيرة.
 * ويقدّم للتطبيق آخر نسخة منشورة عبر رابط «تطبيق ويب».
 *
 * لا يُنشر: الصفوف التي في عمود «مخفي» كلمة «نعم»، ولا أرقام الهواتف (التطبيق لا يعرضها بعد).
 */

var PEOPLE = 'الأشخاص';
var LOG = 'سجل النشر';
var STORE = 'النسخ المنشورة';      // تبويب مخفي، كل صف نسخة منشورة
var CHUNK = 45000;                  // حد خانة الجدول 50 ألف حرف
var KEEP = 30;                      // عدد النسخ المحفوظة
var ROOT_ID = 'P0001';               // رقم الجد الأول الذي تبدأ منه الشجرة
var SETTINGS = 'الإعدادات';       // تبويب فيه رقم واتساب المشرف الذي تصله الملاحظات
var SUPERS = 'المشرفون';          // الاسم | الرمز | فعّال | الصفة (مالك / مشرف عام / مشرف) | ملاحظات
var OWNER = 'مالك', CHIEF = 'مشرف عام', SUP = 'مشرف';

/* ---------------- القائمة ---------------- */
function onOpen() {
  SpreadsheetApp.getUi().createMenu('شجرة العائلة')
    .addItem('فحص البيانات', 'menuCheck')
    .addItem('نشر التحديث', 'menuPublish')
    .addSeparator()
    .addItem('الرجوع للنسخة السابقة', 'menuRollback')
    .addSeparator()
    .addItem('توليد رموز المشرفين', 'menuCodes')
    .addToUi();
}

function menuCheck() {
  var r = check_();
  var ui = SpreadsheetApp.getUi();
  if (r.errors.length) ui.alert('وُجدت أخطاء (' + r.errors.length + ')', listText_(r.errors), ui.ButtonSet.OK);
  else ui.alert('البيانات سليمة', 'لا أخطاء. عدد من سيظهر في التطبيق: ' + r.data.length + (r.warnings.length ? '\n\nتنبيهات:\n' + listText_(r.warnings) : ''), ui.ButtonSet.OK);
}

function menuPublish() {
  var ui = SpreadsheetApp.getUi();
  var lock = LockService.getDocumentLock();
  if (!lock.tryLock(20000)) { ui.alert('يجري نشر آخر الآن. حاول بعد دقيقة.'); return; }
  try {
    var r = check_();
    if (r.errors.length) {
      ui.alert('لم يُنشر شيء', 'أصلح هذه الأخطاء أولًا (' + r.errors.length + '):\n\n' + listText_(r.errors), ui.ButtonSet.OK);
      return;
    }
    var prev = latest_(), old = prev ? unpack_(prev.json) : { people: [], cfg: {} };
    var diff = diff_(old.people, r.data), cfgChanged = JSON.stringify(old.cfg || {}) !== JSON.stringify(r.cfg);
    if (!diff.added && !diff.changed && !diff.removed && !cfgChanged) { ui.alert('لا جديد', 'البيانات مطابقة لآخر نسخة منشورة، فلم يُنشر شيء.', ui.ButtonSet.OK); return; }
    var ok = ui.alert('تأكيد النشر', 'سيصل للتطبيق: إضافة ' + diff.added + '، تعديل ' + diff.changed + '، إخفاء ' + diff.removed + '.' + (cfgChanged ? '\nورقم المشرف: ' + (r.cfg.wa || 'بلا رقم') : '') + '\nهل تنشر؟', ui.ButtonSet.YES_NO);
    if (ok !== ui.Button.YES) return;
    var v = save_({ people: r.data, cfg: r.cfg }, diff, cfgChanged ? 'نشر (ومعه رقم المشرف)' : 'نشر');
    ui.alert('تم النشر', 'وصلت النسخة ' + v + ' للتطبيق. ستظهر عند الناس حين يفتحونه وعندهم إنترنت.', ui.ButtonSet.OK);
  } finally { lock.releaseLock(); }
}

function menuRollback() {
  var ui = SpreadsheetApp.getUi();
  var sh = storeSheet_(), n = sh.getLastRow();
  if (n < 3) { ui.alert('لا توجد نسخة سابقة.'); return; }
  var prev = readRow_(sh, n - 1), cur = readRow_(sh, n);
  var ok = ui.alert('الرجوع للنسخة السابقة', 'سيعود التطبيق إلى النسخة ' + prev.version + ' بدل ' + cur.version + '.\nتعديلات الجدول نفسها لا تتغير. هل تتابع؟', ui.ButtonSet.YES_NO);
  if (ok !== ui.Button.YES) return;
  var data = unpack_(prev.json);
  var v = save_(data, diff_(unpack_(cur.json).people, data.people), 'رجوع إلى ' + prev.version);
  ui.alert('تم', 'التطبيق الآن على نسخة مطابقة لـ ' + prev.version + ' (رقمها الجديد ' + v + ').');
}

/* ---------------- رابط التطبيق ---------------- */
// ?v=1  → رقم آخر نسخة فقط (خفيف، يسأل به التطبيق هل عندي جديد؟)
// بدونه → النسخة كاملة {v, data}
function doGet(e) {
  var cur = latest_();
  var out;
  if (!cur) out = { v: '', data: [] };
  else if (e && e.parameter && e.parameter.v) out = { v: cur.version };
  else { var u = unpack_(cur.json); out = { v: cur.version, data: u.people, cfg: u.cfg }; }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

/* ---------------- الفحص والبناء ---------------- */
function check_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(PEOPLE);
  if (!sh) return { errors: ['لا يوجد تبويب باسم «' + PEOPLE + '».'], warnings: [], data: [] };
  var r = buildData(sh.getDataRange().getDisplayValues());
  r.cfg = readCfg_(r.errors);
  return r;
}

/** يقرأ تبويب الإعدادات: العمود A اسم الإعداد، والعمود B قيمته. */
function readCfg_(errors) {
  var cfg = {}, sh = SpreadsheetApp.getActive().getSheetByName(SETTINGS);
  if (!sh) return cfg;
  sh.getDataRange().getDisplayValues().forEach(function (r) {
    var key = String(r[0]).trim(), val = String(r[1] || '').trim();
    if (key.indexOf('واتساب المشرف') >= 0 && val) {
      var d = val.replace(/[٠-٩]/g, function (c) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(c); }).replace(/\D/g, '').replace(/^00/, '');
      if (d.length < 9 || d.length > 15) errors.push('رقم واتساب المشرف في تبويب «' + SETTINGS + '» غير صحيح: اكتبه بمفتاح الدولة، مثل +966500000000');
      else cfg.wa = d;
    }
  });
  return cfg;
}

/** النسخة المحفوظة: قديمًا قائمة الأشخاص وحدها، والآن {people, cfg}. */
function unpack_(json) {
  var o = JSON.parse(json);
  return Array.isArray(o) ? { people: o, cfg: {} } : { people: o.people || [], cfg: o.cfg || {} };
}

/** يأخذ صفوف تبويب الأشخاص (أولها العناوين) ويعيد {errors, warnings, data}. دالة نقية تُختبر خارج جوجل. */
function buildData(values) {
  var head = values[0].map(function (h) { return String(h).trim(); });
  var col = function (name) { return head.indexOf(name); };
  var need = ['id', 'الاسم', 'الجنس', 'الأب_id', 'الأم_id', 'الأزواج_id'];
  var errors = [], warnings = [];
  need.forEach(function (n) { if (col(n) < 0) errors.push('عمود «' + n + '» غير موجود في الصف الأول.'); });
  if (errors.length) return { errors: errors, warnings: warnings, data: [] };
  var C = {
    id: col('id'), n: col('الاسم'), g: col('الجنس'), f: col('الأب_id'), m: col('الأم_id'), s: col('الأزواج_id'),
    o: col('أزواج من خارج الشجرة'), d: col('متوفى'), l: col('الطبقة'), p: col('صفحات المصدر'), note: col('ملاحظات'), hide: col('مخفي')
  };
  var cell = function (r, i) { return i < 0 ? '' : String(r[i] == null ? '' : r[i]).trim(); };
  var LAYER = { 'الذرية': 0, 'ذرية': 0, 'زوج/زوجة من خارج الذرية': 1, 'أصهار': 2 };
  var REVIEW = ['يُراجع', 'يراجع', 'للتأكيد', 'غير محددة', 'تلقائي', 'غير واضح', 'للمراجعة'];
  var rows = [], byId = {}, where = {};
  for (var k = 1; k < values.length; k++) {
    var r = values[k], id = cell(r, C.id), name = cell(r, C.n);
    if (!id && !name) continue;                       // صف فارغ
    var at = 'الصف ' + (k + 1);
    if (!id) { errors.push(at + ': لا يوجد رقم (id) للاسم «' + name + '».'); continue; }
    if (!/^P\d{4,}$/.test(id)) { errors.push(at + ': الرقم «' + id + '» ليس بالشكل الصحيح (مثل P0123).'); continue; }
    if (byId[id]) { errors.push(at + ': الرقم ' + id + ' مكرر، وهو أيضًا في ' + where[id] + '.'); continue; }
    var x = { row: k + 1, id: id, name: name, g: cell(r, C.g), f: cell(r, C.f), m: cell(r, C.m),
      s: cell(r, C.s).split(/[;؛,،]/).map(function (t) { return t.trim(); }).filter(String),
      o: cell(r, C.o), d: cell(r, C.d), l: cell(r, C.l), p: cell(r, C.p), note: cell(r, C.note), hide: cell(r, C.hide) === 'نعم' };
    byId[id] = x; where[id] = at; rows.push(x);
  }
  var shown = function (id) { return byId[id] && !byId[id].hide; };
  rows.forEach(function (x) {
    var at = 'الصف ' + x.row + ' (' + x.id + ' ' + x.name + ')';
    if (x.hide) return;
    if (!x.name) errors.push(at + ': الاسم فارغ.');
    if (x.g !== 'ذكر' && x.g !== 'أنثى') errors.push(at + ': الجنس يجب أن يكون «ذكر» أو «أنثى».');
    if (x.f) { if (!byId[x.f]) errors.push(at + ': رقم الأب ' + x.f + ' غير موجود.');
      else if (byId[x.f].hide) errors.push(at + ': الأب ' + x.f + ' مخفي، فأخفِ أبناءه أيضًا أو صحّح رقم الأب.');
      else if (byId[x.f].g === 'أنثى') errors.push(at + ': الأب ' + x.f + ' ' + byId[x.f].name + ' مسجّل أنثى.'); }
    if (x.m) { if (!byId[x.m]) errors.push(at + ': رقم الأم ' + x.m + ' غير موجود.');
      else if (byId[x.m].hide) errors.push(at + ': الأم ' + x.m + ' مخفية، فأخفِ أبناءها أيضًا أو صحّح رقم الأم.');
      else if (byId[x.m].g === 'ذكر') errors.push(at + ': الأم ' + x.m + ' ' + byId[x.m].name + ' مسجّل ذكرًا.'); }
    if (x.f && x.f === x.m) errors.push(at + ': الأب والأم بالرقم نفسه.');
    x.s.forEach(function (s) {
      if (!byId[s]) errors.push(at + ': رقم الزوج/الزوجة ' + s + ' غير موجود.');
      else if (s === x.id) errors.push(at + ': الشخص مسجّل زوجًا لنفسه.');
      else if (!shown(s)) warnings.push(at + ': الزوج/الزوجة ' + s + ' مخفي، فلن يظهر.');
    });
    if (x.l && !(x.l in LAYER)) warnings.push(at + ': الطبقة «' + x.l + '» غير معروفة، فعُدّ من الذرية.');
  });
  // لا أحد جدّ لنفسه
  var state = {};
  var loopAt = function (id) {
    var stack = [id], path = [];
    // بحث بالعمق دون تكرار
    var visit = function (v) {
      if (state[v] === 2) return null; if (state[v] === 1) return v;
      state[v] = 1; var p = byId[v];
      var ups = p ? [p.f, p.m].filter(function (u) { return u && byId[u]; }) : [];
      for (var i = 0; i < ups.length; i++) { var hit = visit(ups[i]); if (hit) return hit; }
      state[v] = 2; return null;
    };
    return visit(id);
  };
  for (var i = 0; i < rows.length; i++) { var h = loopAt(rows[i].id); if (h) { errors.push('خطأ في النسب: ' + h + ' ' + byId[h].name + ' صار من أجداد نفسه. راجع رقم الأب أو الأم عنده أو عند أحد آبائه.'); break; } }
  if (!shown(ROOT_ID)) errors.push('الجد الأول (' + ROOT_ID + ') غير موجود أو مخفي.');
  // البناء بالشكل الذي يقرؤه التطبيق
  var data = [];
  rows.forEach(function (x) {
    if (x.hide) return;
    var o = { i: x.id, n: x.name, g: x.g === 'أنثى' ? 1 : 0 };
    if (x.f) o.f = x.f; if (x.m) o.m = x.m;
    var sp = x.s.filter(shown); if (sp.length) o.s = sp;
    if (x.o) o.o = x.o;
    if (x.d === 'نعم') o.d = 1;
    if (REVIEW.some(function (w) { return x.note.indexOf(w) >= 0; })) o.r = 1;
    var l = LAYER[x.l] || 0; if (l) o.l = l;
    var pg = x.p.split(',').map(function (t) { return t.trim(); }).filter(function (t) { return /^\d+$/.test(t); })
      .map(function (t) { return parseInt(t, 10) - 1; });
    pg = pg.filter(function (v, j) { return pg.indexOf(v) === j; }).sort(function (a, b) { return a - b; });
    if (pg.length) o.p = pg;
    data.push(o);
  });
  return { errors: errors, warnings: warnings, data: data };
}

function diff_(a, b) {
  var A = {}, B = {}, added = 0, changed = 0, removed = 0;
  a.forEach(function (x) { A[x.i] = JSON.stringify(x); });
  b.forEach(function (x) { B[x.i] = 1; if (!(x.i in A)) added++; else if (A[x.i] !== JSON.stringify(x)) changed++; });
  a.forEach(function (x) { if (!B[x.i]) removed++; });
  return { added: added, changed: changed, removed: removed };
}

/* ---------------- الحفظ والسجل ---------------- */
function storeSheet_() {
  var ss = SpreadsheetApp.getActive(), sh = ss.getSheetByName(STORE);
  if (!sh) { sh = ss.insertSheet(STORE); sh.appendRow(['النسخة', 'الوقت', 'بواسطة', 'عدد الأجزاء', 'البيانات…']); sh.hideSheet(); }
  return sh;
}
function logSheet_() {
  var ss = SpreadsheetApp.getActive(), sh = ss.getSheetByName(LOG);
  if (!sh) { sh = ss.insertSheet(LOG); sh.appendRow(['الوقت', 'بواسطة', 'العملية', 'النسخة', 'أُضيف', 'عُدّل', 'أُخفي', 'المجموع']); sh.setFrozenRows(1); sh.setRightToLeft(true); }
  return sh;
}
function readRow_(sh, n) {
  var cnt = Number(sh.getRange(n, 4).getValue()) || 1;
  var v = sh.getRange(n, 1, 1, 4 + cnt).getValues()[0];
  return { version: String(v[0]), json: v.slice(4, 4 + cnt).join('') };
}
function latest_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(STORE);
  if (!sh || sh.getLastRow() < 2) return null;
  return readRow_(sh, sh.getLastRow());
}
function save_(data, diff, what, by) {
  var tz = SpreadsheetApp.getActive().getSpreadsheetTimeZone();
  var now = new Date(), v = Utilities.formatDate(now, tz, 'yyyy-MM-dd HH:mm:ss');
  var who = by || Session.getActiveUser().getEmail() || '—';
  var json = JSON.stringify(data), parts = [];
  for (var i = 0; i < json.length; i += CHUNK) parts.push(json.slice(i, i + CHUNK));
  var sh = storeSheet_();
  var row = [v, now, who, parts.length].concat(parts);
  sh.getRange(sh.getLastRow() + 1, 1, 1, row.length).setNumberFormat('@').setValues([row.map(String)]);
  var extra = sh.getLastRow() - 1 - KEEP; if (extra > 0) sh.deleteRows(2, extra);
  logSheet_().appendRow([now, who, what, v, diff.added, diff.changed, diff.removed, (data.people || data).length]);
  return v;
}
function listText_(a) { return a.slice(0, 25).join('\n') + (a.length > 25 ? '\n… و' + (a.length - 25) + ' غيرها.' : ''); }


/* ================= وضع المشرف: التعديل من داخل التطبيق ================= */
// التطبيق يرسل {code, op, ...} نصًا (text/plain) فيُنفَّذ هنا باسم صاحب الجدول، ثم يُفحص ويُنشر فورًا.
function doPost(e) {
  var res;
  try { res = handle_(JSON.parse(e.postData.contents)); }
  catch (err) { res = { ok: false, error: 'تعذّر تنفيذ الطلب: ' + err.message }; }
  return ContentService.createTextOutput(JSON.stringify(res)).setMimeType(ContentService.MimeType.JSON);
}

function handle_(q) {
  var sup = checkCode_(q.code);
  if (sup.error) return { ok: false, error: sup.error, auth: true };
  if (q.op === 'login') return { ok: true, name: sup.name, role: sup.role };
  if (/^sup/.test(q.op) || q.op === 'setChief') return manage_(q, sup);
  var lock = LockService.getDocumentLock();
  if (!lock.tryLock(25000)) return { ok: false, error: 'يجري تعديل آخر الآن. حاول بعد لحظات.' };
  try {
    var before = check_();
    if (before.errors.length) return { ok: false, error: 'في الجدول أخطاء من تعديل سابق، فلم يُحفظ شيء. أخبر المسؤول عن الجدول:\n' + listText_(before.errors) };
    var t = table_(), undo = [], r;
    if (q.op === 'add') r = opAdd_(t, q, sup, undo);
    else if (q.op === 'edit') r = opEdit_(t, q, undo);
    else if (q.op === 'spouse') r = opSpouse_(t, q, sup, undo);
    else if (q.op === 'hide') r = opHide_(t, q, undo);
    else if (q.op === 'parent') r = opParent_(t, q, undo);
    else return { ok: false, error: 'عملية غير معروفة.' };
    if (r.error) { rollback_(t, undo); return { ok: false, error: r.error }; }
    SpreadsheetApp.flush();
    var after = check_();
    if (after.errors.length) { rollback_(t, undo); SpreadsheetApp.flush(); return { ok: false, error: 'لم يُحفظ التعديل:\n' + listText_(after.errors) }; }
    var prev = latest_(), old = prev ? unpack_(prev.json) : { people: [], cfg: {} };
    var v = save_({ people: after.data, cfg: after.cfg }, diff_(old.people, after.data), 'من التطبيق: ' + r.what, sup.name);
    return { ok: true, v: v, id: r.id || q.id, msg: r.what };
  } finally { lock.releaseLock(); }
}

/* --- الرموز --- */
function checkCode_(code) {
  var cache = CacheService.getScriptCache(), bad = Number(cache.get('bad') || 0);
  if (bad >= 8) return { error: 'محاولات خاطئة كثيرة. انتظر عشر دقائق ثم حاول.' };
  code = digits_(code);
  var sh = SpreadsheetApp.getActive().getSheetByName(SUPERS);
  if (sh && code.length >= 4) {
    var rows = sh.getDataRange().getDisplayValues();
    for (var i = 1; i < rows.length; i++) {
      var s = supRow_(rows[i], i + 1);
      if (s.name && s.code && s.code === code) return s.on ? s : { error: 'هذا الرمز موقوف.' };
    }
  }
  cache.put('bad', String(bad + 1), 600);
  return { error: 'الرمز غير صحيح.' };
}
function digits_(x) { return String(x || '').replace(/[٠-٩]/g, function (c) { return '٠١٢٣٤٥٦٧٨٩'.indexOf(c); }).replace(/\D/g, ''); }
function supRow_(r, row) {
  var role = String(r[3] || '').trim();
  return { row: row, name: String(r[0]).trim(), code: digits_(r[1]), on: String(r[2]).trim() !== 'لا',
           role: role === OWNER || role === CHIEF ? role : SUP };
}
function newCode_(rows) {
  var used = {}, c; rows.forEach(function (r) { used[digits_(r[1])] = 1; });
  do { c = String(100000 + Math.floor(Math.random() * 900000)); } while (used[c]);
  return c;
}

/* --- إدارة المشرفين من التطبيق ---
   المالك (صاحب الجدول): يدير الجميع ويعيّن المشرف العام، وهو صمام الأمان.
   المشرف العام (واحد فقط): يضيف مشرفًا، ويوقفه أو يعيده، ويغيّر رمزه. لا يمس المالك ولا نفسه.
   كل ما يحدث يُكتب في عمود الملاحظات، وصاحب الجدول يستطيع تغيير أي شيء من الجدول مباشرة. */
function manage_(q, me) {
  if (me.role === SUP) return { ok: false, error: 'إدارة المشرفين للمشرف العام فقط.' };
  var lock = LockService.getDocumentLock();
  if (!lock.tryLock(25000)) return { ok: false, error: 'يجري تعديل آخر الآن. حاول بعد لحظات.' };
  try {
    var sh = SpreadsheetApp.getActive().getSheetByName(SUPERS), rows = sh.getDataRange().getDisplayValues();
    var all = []; for (var i = 1; i < rows.length; i++) { var s = supRow_(rows[i], i + 1); if (s.name) all.push(s); }
    var when = Utilities.formatDate(new Date(), SpreadsheetApp.getActive().getSpreadsheetTimeZone(), 'yyyy-MM-dd');
    var note = function (row, txt) { var c = sh.getRange(row, 5), o = String(c.getValue() || ''); c.setValue((o ? o + ' | ' : '') + txt + ' (' + me.name + ' ' + when + ')'); };
    var list = function () { return all.map(function (s) { return { row: s.row, name: s.name, role: s.role, on: s.on, me: s.row === me.row }; }); };
    if (q.op === 'supList') return { ok: true, list: list(), role: me.role };
    if (q.op === 'supAdd') {
      var name = String(q.name || '').replace(/\s+/g, ' ').trim();
      if (name.length < 3) return { ok: false, error: 'اكتب اسم المشرف كاملًا.' };
      if (all.some(function (s) { return s.name === name; })) return { ok: false, error: 'هذا الاسم موجود في قائمة المشرفين.' };
      var code = newCode_(rows), row = rows.length + 1;
      sh.getRange(row, 1, 1, 4).setNumberFormat('@').setValues([[name, code, 'نعم', SUP]]);
      note(row, 'أُضيف');
      return { ok: true, name: name, code: code, msg: 'أُضيف ' + name };
    }
    var t = all.filter(function (s) { return s.row === Number(q.row) && s.name === q.name; })[0];
    if (!t) return { ok: false, error: 'لم أجد هذا المشرف. حدّث القائمة وحاول.' };
    if (t.row === me.row) return { ok: false, error: 'لا يمكنك تغيير حسابك أنت من هنا.' };
    var can = me.role === OWNER ? t.role !== OWNER : t.role === SUP;
    if (!can) return { ok: false, error: 'لا تملك صلاحية على هذا الحساب.' };
    if (q.op === 'supToggle') {
      sh.getRange(t.row, 3).setValue(t.on ? 'لا' : 'نعم'); note(t.row, t.on ? 'أُوقف' : 'أُعيد');
      return { ok: true, msg: (t.on ? 'أُوقف ' : 'أُعيد ') + t.name };
    }
    if (q.op === 'supReset') {
      var c2 = newCode_(rows); sh.getRange(t.row, 2).setNumberFormat('@').setValue(c2); note(t.row, 'غُيّر الرمز');
      return { ok: true, name: t.name, code: c2, msg: 'رمز جديد لـ' + t.name };
    }
    if (q.op === 'setChief') {
      if (me.role !== OWNER) return { ok: false, error: 'تعيين المشرف العام لصاحب الجدول فقط.' };
      all.forEach(function (s) { if (s.role === CHIEF) { sh.getRange(s.row, 4).setValue(SUP); note(s.row, 'صار مشرفًا'); } });
      sh.getRange(t.row, 4).setValue(CHIEF); if (!t.on) sh.getRange(t.row, 3).setValue('نعم'); note(t.row, 'عُيّن مشرفًا عامًا');
      return { ok: true, msg: t.name + ' هو المشرف العام الآن' };
    }
    return { ok: false, error: 'عملية غير معروفة.' };
  } finally { lock.releaseLock(); }
}

/** من القائمة: يولّد رمزًا لكل مشرف ليس له رمز في تبويب «المشرفون». */
function menuCodes() {
  var ss = SpreadsheetApp.getActive(), sh = ss.getSheetByName(SUPERS);
  if (!sh) { sh = ss.insertSheet(SUPERS); sh.appendRow(['الاسم', 'الرمز', 'فعّال', 'الصفة', 'ملاحظات']); sh.setRightToLeft(true); sh.setFrozenRows(1); }
  var rows = sh.getDataRange().getDisplayValues(), made = 0;
  for (var i = 1; i < rows.length; i++) {
    if (String(rows[i][0]).trim() && !digits_(rows[i][1])) {
      var c = newCode_(rows); rows[i][1] = c;
      sh.getRange(i + 1, 2).setNumberFormat('@').setValue(c);
      if (!String(rows[i][2]).trim()) sh.getRange(i + 1, 3).setValue('نعم');
      if (!String(rows[i][3]).trim()) sh.getRange(i + 1, 4).setValue(SUP);
      made++;
    }
  }
  SpreadsheetApp.getUi().alert(made ? 'وُلّد ' + made + ' رمز. أرسل لكل مشرف رمزه على الخاص.' : 'اكتب أسماء المشرفين في العمود الأول من تبويب «' + SUPERS + '» ثم أعد المحاولة.');
}

/* --- الجدول --- */
function table_() {
  var sh = SpreadsheetApp.getActive().getSheetByName(PEOPLE);
  var vals = sh.getDataRange().getValues(), head = vals[0].map(function (h) { return String(h).trim(); });
  var col = {}; head.forEach(function (h, i) { col[h] = i + 1; });
  var row = {}, last = 1, max = 0;
  for (var i = 1; i < vals.length; i++) {
    var id = String(vals[i][col['id'] - 1]).trim();
    if (id) { row[id] = i + 1; last = i + 1; var n = parseInt(id.slice(1), 10); if (n > max) max = n; }
  }
  return { sh: sh, col: col, row: row, last: last, max: max, vals: vals };
}
function get_(t, id, name) { return String(t.vals[t.row[id] - 1][t.col[name] - 1] || '').trim(); }
function set_(t, r, name, value, undo) {
  if (!t.col[name]) return;
  var cell = t.sh.getRange(r, t.col[name]);
  undo.push({ cell: cell, old: cell.getValue() });
  cell.setValue(value);
}
function newRow_(t, values, undo) {
  t.max++; t.last++;
  var id = 'P' + ('000' + t.max).slice(-4), r = t.last;
  t.sh.getRange(r, t.col['id']).setValue(id);
  undo.push({ row: r });
  var arr = t.vals[0].map(function () { return ''; }); arr[t.col['id'] - 1] = id;
  for (var k in values) if (t.col[k]) { t.sh.getRange(r, t.col[k]).setValue(values[k]); arr[t.col[k] - 1] = values[k]; }
  t.vals[r - 1] = arr; t.row[id] = r;
  return id;
}
function rollback_(t, undo) {
  for (var i = undo.length - 1; i >= 0; i--) {
    var u = undo[i];
    if (u.row) clearRow_(t, u.row);
    else u.cell.setValue(u.old);
  }
}
function clearRow_(t, r) {  // يمسح ما كتبناه فقط، ويترك أعمدة الصيغ
  ['id', 'الاسم', 'الجنس', 'الأب_id', 'الأم_id', 'الأزواج_id', 'أزواج من خارج الشجرة', 'متوفى', 'الطبقة', 'ملاحظات', 'مخفي']
    .forEach(function (k) { if (t.col[k]) t.sh.getRange(r, t.col[k]).clearContent(); });
}
function stamp_(sup) {
  return 'أضافه ' + sup.name + ' من التطبيق ' + Utilities.formatDate(new Date(), SpreadsheetApp.getActive().getSpreadsheetTimeZone(), 'yyyy-MM-dd');
}
function gender_(g) { return g === 'أنثى' || g === 1 || g === '1' ? 'أنثى' : 'ذكر'; }
function addSpouseId_(t, a, b, undo) {
  [[a, b], [b, a]].forEach(function (x) {
    var cur = get_(t, x[0], 'الأزواج_id').split(';').map(function (s) { return s.trim(); }).filter(String);
    if (cur.indexOf(x[1]) < 0) { cur.push(x[1]); set_(t, t.row[x[0]], 'الأزواج_id', cur.join(';'), undo); t.vals[t.row[x[0]] - 1][t.col['الأزواج_id'] - 1] = cur.join(';'); }
  });
}

/* --- العمليات --- */
// إضافة مولود: {parent, name, g, other: id | '' , otherName: اسم الوالد الآخر من خارج العائلة, d}
function opAdd_(t, q, sup, undo) {
  var name = String(q.name || '').trim();
  if (!name) return { error: 'اكتب اسم المولود.' };
  if (!t.row[q.parent]) return { error: 'الوالد غير موجود.' };
  var pg = get_(t, q.parent, 'الجنس'), f = pg === 'أنثى' ? '' : q.parent, m = pg === 'أنثى' ? q.parent : '';
  var other = q.other && t.row[q.other] ? q.other : '';
  if (!other && String(q.otherName || '').trim()) {
    other = newRow_(t, { 'الاسم': String(q.otherName).trim(), 'الجنس': pg === 'أنثى' ? 'ذكر' : 'أنثى', 'الطبقة': 'زوج/زوجة من خارج الذرية', 'ملاحظات': stamp_(sup) }, undo);
    addSpouseId_(t, q.parent, other, undo);
  }
  if (other) { if (pg === 'أنثى') f = other; else m = other; }
  var id = newRow_(t, { 'الاسم': name, 'الجنس': gender_(q.g), 'الأب_id': f, 'الأم_id': m, 'متوفى': q.d ? 'نعم' : '', 'الطبقة': 'الذرية', 'ملاحظات': stamp_(sup) }, undo);
  return { id: id, what: 'أُضيف ' + name + ' (' + id + ')' };
}
// تعديل: {id, name?, g?, d?, o?}
function opEdit_(t, q, undo) {
  if (!t.row[q.id]) return { error: 'الشخص غير موجود.' };
  var r = t.row[q.id], ch = [];
  if (q.name != null && String(q.name).trim() && String(q.name).trim() !== get_(t, q.id, 'الاسم')) { set_(t, r, 'الاسم', String(q.name).trim(), undo); ch.push('الاسم'); }
  if (q.g != null && gender_(q.g) !== get_(t, q.id, 'الجنس')) { set_(t, r, 'الجنس', gender_(q.g), undo); ch.push('الجنس'); }
  if (q.d != null && (q.d ? 'نعم' : '') !== get_(t, q.id, 'متوفى')) { set_(t, r, 'متوفى', q.d ? 'نعم' : '', undo); ch.push('الوفاة'); }
  if (q.o != null && String(q.o).trim() !== get_(t, q.id, 'أزواج من خارج الشجرة')) { set_(t, r, 'أزواج من خارج الشجرة', String(q.o).trim(), undo); ch.push('الأزواج من خارج العائلة'); }
  if (!ch.length) return { error: 'لا تغيير.' };
  return { what: 'عُدّل ' + get_(t, q.id, 'الاسم') + ' (' + q.id + '): ' + ch.join('، ') };
}
// زواج: {id, spouse: id} أو {id, spouseName}
function opSpouse_(t, q, sup, undo) {
  if (!t.row[q.id]) return { error: 'الشخص غير موجود.' };
  var other = q.spouse && t.row[q.spouse] ? q.spouse : '';
  if (!other) {
    var nm = String(q.spouseName || '').trim(); if (!nm) return { error: 'اختر الزوج أو اكتب اسمه.' };
    other = newRow_(t, { 'الاسم': nm, 'الجنس': get_(t, q.id, 'الجنس') === 'أنثى' ? 'ذكر' : 'أنثى', 'الطبقة': 'زوج/زوجة من خارج الذرية', 'ملاحظات': stamp_(sup) }, undo);
  }
  if (other === q.id) return { error: 'لا يكون الشخص زوجًا لنفسه.' };
  addSpouseId_(t, q.id, other, undo);
  return { id: other, what: 'زواج ' + get_(t, q.id, 'الاسم') + ' (' + q.id + ') و' + (q.spouseName || get_(t, other, 'الاسم')) + ' (' + other + ')' };
}
// ربط الأب أو الأم بشخص من الشجرة: {id, role: 'f'|'m', parent: id, sibs: true = وإخوته من الوالد الآخر غير المربوطين}
// يربط الوالدين زوجين، ويحذف من «أزواج من خارج الشجرة» عند كليهما الاسم المكتوب نصًا لبعضهما.
function opParent_(t, q, undo) {
  if (!t.row[q.id]) return { error: 'الشخص غير موجود.' };
  if (!t.row[q.parent]) return { error: 'اختر ' + (q.role === 'm' ? 'الأم' : 'الأب') + ' من الشجرة.' };
  if (q.parent === q.id) return { error: 'لا يكون الشخص والدًا لنفسه.' };
  var key = q.role === 'm' ? 'الأم_id' : 'الأب_id', okey = q.role === 'm' ? 'الأب_id' : 'الأم_id';
  var want = q.role === 'm' ? 'أنثى' : 'ذكر';
  if (get_(t, q.parent, 'الجنس') !== want) return { error: (q.role === 'm' ? 'الأم يجب أن تكون أنثى.' : 'الأب يجب أن يكون ذكرًا.') };
  for (var c = q.parent, n = 0; c && t.row[c] && n < 60; n++) {   // لا يكون الوالد من ذرية الشخص
    if (c === q.id) return { error: 'هذا من ذرية الشخص نفسه، فلا يكون والده.' };
    c = get_(t, c, 'الأب_id') || get_(t, c, 'الأم_id');
  }
  var cur = get_(t, q.id, key);
  if (cur === q.parent) return { error: 'مربوط به من قبل.' };
  if (cur && t.row[cur] && (get_(t, cur, 'الطبقة') || 'الذرية') === 'الذرية') return { error: 'له ' + (q.role === 'm' ? 'أم' : 'أب') + ' من الذرية مربوط من قبل؛ يُغيَّر من الجدول فقط.' };
  var other = get_(t, q.id, okey), who = [q.id];
  if (q.sibs && other) Object.keys(t.row).forEach(function (id) {
    if (id !== q.id && get_(t, id, okey) === other && !get_(t, id, key)) who.push(id);
  });
  who.forEach(function (id) {
    set_(t, t.row[id], key, q.parent, undo); t.vals[t.row[id] - 1][t.col[key] - 1] = q.parent;
  });
  var extra = '';
  if (other && t.row[other] && other !== q.parent) {
    addSpouseId_(t, q.parent, other, undo);
    var drop = function (a, b) {   // يحذف من نص أزواج a ما فيه الاسم الأول لـ b
      var first = get_(t, b, 'الاسم').split(/\s+/)[0], col = 'أزواج من خارج الشجرة';
      if (!first || !t.col[col]) return;
      var cur = get_(t, a, col); if (!cur) return;
      var keep = cur.split(';').map(function (x) { return x.trim(); }).filter(function (x) { return x && (' ' + x + ' ').indexOf(' ' + first + ' ') < 0; });
      if (keep.join(' ; ') !== cur) { set_(t, t.row[a], col, keep.join(' ; '), undo); t.vals[t.row[a] - 1][t.col[col] - 1] = keep.join(' ; '); extra = '، وحُذف الاسم المكتوب نصًا'; }
    };
    drop(other, q.parent); drop(q.parent, other);
  }
  return { what: 'رُبط ' + get_(t, q.id, 'الاسم') + ' (' + q.id + ')' + (who.length > 1 ? ' وإخوته (' + who.length + ') ب' + (q.role === 'm' ? 'أمهم ' : 'أبيهم ') : ' ب' + (q.role === 'm' ? 'أمه ' : 'أبيه ')) + get_(t, q.parent, 'الاسم') + ' (' + q.parent + ')' + (other && t.row[other] ? '، وسُجّل الزواج' : '') + extra };
}
// إخفاء: {id}
function opHide_(t, q, undo) {
  if (!t.row[q.id]) return { error: 'الشخص غير موجود.' };
  if (!t.col['مخفي']) return { error: 'لا يوجد عمود «مخفي» في الجدول.' };
  set_(t, t.row[q.id], 'مخفي', 'نعم', undo);
  return { what: 'أُخفي ' + get_(t, q.id, 'الاسم') + ' (' + q.id + ')' };
}
