/**
 * U-FIT: ระบบหลังบ้านบน Google Apps Script
 * เก็บออร์เดอร์ใน Google Sheets และเก็บสลิปใน Google Drive ของเจ้าของร้าน (ไม่แชร์สาธารณะ)
 *
 * ติดตั้ง: เลือกฟังก์ชัน setup แล้วกด Run หนึ่งครั้ง รหัส PIN จะแสดงใน Execution log
 * ลืม PIN: เลือกฟังก์ชัน resetPin แล้วกด Run
 */
var SHEET_NAME = 'Orders';
var STOCK_SHEET = 'Stock';
var HOLD_HOURS = 24;        // ออร์เดอร์ที่ยังไม่แนบสลิป กันสต็อกไว้ให้กี่ชั่วโมง
var MAX_PER_PHONE = 3;      // เบอร์เดียวกันค้าง "รอดำเนินการ" ได้กี่ออร์เดอร์ใน 24 ชม.
var MAX_PER_10_MIN = 40;    // กันบอตยิงออร์เดอร์รัว ๆ
var HEADERS = ['id', 'createdAt', 'date', 'name', 'phone', 'address', 'region', 'province',
  'qty', 'meals', 'price', 'shipping', 'total', 'status', 'slipId', 'requestId', 'stockCut'];
var NUMERIC = ['qty', 'meals', 'price', 'shipping', 'total'];
var STATUSES = ['pending', 'paid', 'shipped', 'cancelled'];
var REGIONS = ['ภาคกลาง', 'ภาคเหนือ', 'ภาคอีสาน', 'ภาคตะวันออก', 'ภาคตะวันตก', 'ภาคใต้'];
var TZ = 'Asia/Bangkok';
var MAX_IMAGE_CHARS = 4000000;
var DEFAULTS = {
  promptPay: '',
  accountName: 'U-FIT FIT FOR U',
  packages: [{ price: 1190, shipping: 0 }, { price: 2180, shipping: 0 }, { price: 3270, shipping: 0 }]
};

/* ---------- ติดตั้ง ---------- */

function setup() {
  var p = props_();
  if (!p.getProperty('SHEET_ID')) {
    var active = SpreadsheetApp.getActiveSpreadsheet();
    p.setProperty('SHEET_ID', (active || SpreadsheetApp.create('U-FIT Orders')).getId());
  }
  if (!p.getProperty('FOLDER_ID')) {
    p.setProperty('FOLDER_ID', DriveApp.createFolder('U-FIT Files').getId());
  }
  sheet_();
  stock_();
  Logger.log('ลิงก์ชีตสำหรับวางในหน้าสต็อก: ' + SpreadsheetApp.openById(p.getProperty('SHEET_ID')).getUrl());
  if (p.getProperty('PIN_HASH')) {
    Logger.log('ติดตั้งไว้แล้ว ใช้ PIN เดิมได้เลย (ถ้าลืม ให้รัน resetPin)');
  } else {
    resetPin();
  }
}

function resetPin() {
  var n = parseInt(Utilities.getUuid().replace(/-/g, '').slice(0, 8), 16) % 1000000;
  var pin = ('000000' + n).slice(-6);
  storePin_(pin);
  CacheService.getScriptCache().remove('fails');
  Logger.log('PIN หลังบ้านของคุณคือ: ' + pin + ' (เปลี่ยนได้ในหน้าตั้งค่า)');
}

/* ---------- รับคำขอ ---------- */

function doGet() {
  return json_({ ok: true, data: 'U-FIT API พร้อมใช้งาน' });
}

function doPost(e) {
  try {
    var req = JSON.parse(e.postData.contents);
    var pub = { stock: getStock_, config: getConfig_, images: getImages_, order: createOrder_, login: login_ };
    var adm = {
      list: listOrders_, status: setStatus_, remove: removeOrder_, slip: getSlip_,
      saveSettings: saveSettings_, 'import': importOrders_, logout: logout_
    };
    var action = String(req.action);
    if (Object.prototype.hasOwnProperty.call(pub, action)) {
      return json_({ ok: true, data: pub[action](req) });
    }
    if (Object.prototype.hasOwnProperty.call(adm, action)) {
      requireAdmin_(req.token);
      return json_({ ok: true, data: adm[action](req) });
    }
    fail_('ไม่รู้จักคำสั่งนี้');
  } catch (err) {
    if (err && err.userMessage) return json_({ ok: false, error: err.userMessage, code: err.code || '' });
    console.error(err && err.stack || err);
    return json_({ ok: false, error: 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง', code: 'SERVER' });
  }
}

/* ---------- ฝั่งลูกค้า ---------- */

function getConfig_() {
  var raw = props_().getProperty('SETTINGS');
  return raw ? JSON.parse(raw) : DEFAULTS;
}

function getImages_() {
  return [1, 2, 3].map(function (n) {
    var id = props_().getProperty('IMAGE_' + n);
    return id ? fileDataUrl_(id) : '';
  });
}

function createOrder_(req) {
  var o = req.order || {};
  var qty = Number(o.qty);
  if ([1, 2, 3].indexOf(qty) < 0) fail_('กรุณาเลือกเซตอาหาร');
  var name = text_(o.name, 100), address = text_(o.address, 500), province = text_(o.province, 200);
  var phone = String(o.phone || '').replace(/\D/g, '');
  if (!name || !address || !province) fail_('กรุณากรอกข้อมูลจัดส่งให้ครบ');
  if (!/^0\d{8,9}$/.test(phone)) fail_('เบอร์โทรศัพท์ไม่ถูกต้อง');
  if (REGIONS.indexOf(o.region) < 0) fail_('กรุณาเลือกภูมิภาค');
  var requestId = text_(o.requestId, 60);
  if (!requestId) fail_('คำสั่งซื้อไม่สมบูรณ์ กรุณาโหลดหน้าใหม่');

  return locked_(function () {
    // กดซ้ำหรือเน็ตหลุดแล้วส่งใหม่ จะได้ออร์เดอร์เดิม ไม่เกิดรายการซ้ำ
    var all = readAll_();
    var dup = all.filter(function (x) { return x.requestId === requestId; })[0];
    if (dup) return publicOrder_(dup);
    checkLimits_(all, phone);

    // กันขายเกินสต็อก: เช็กภายใน lock เดียวกับการบันทึก
    var left = setsLeft_(all);
    if (left !== null && qty > left) {
      fail_(left > 0 ? 'ตอนนี้เหลือ ' + left + ' เซต กรุณาลดจำนวน' : 'ขออภัย สินค้าหมดชั่วคราว', 'STOCK');
    }

    // ราคาคิดจากค่าที่ร้านตั้งไว้เสมอ ไม่เชื่อตัวเลขจากเบราว์เซอร์
    var pack = getConfig_().packages[qty - 1];
    var total = pack.price + pack.shipping;
    if (Number(o.total) !== total) fail_('ราคามีการเปลี่ยนแปลง กรุณาโหลดหน้าใหม่แล้วตรวจสอบยอดอีกครั้ง', 'PRICE');

    var now = new Date();
    var order = {
      id: 'UF-' + Utilities.formatDate(now, TZ, 'yyMMdd') + '-' +
        Utilities.getUuid().replace(/-/g, '').slice(0, 5).toUpperCase(),
      createdAt: now.toISOString(),
      date: Utilities.formatDate(now, TZ, 'yyyy-MM-dd'),
      name: name, phone: phone, address: address, region: o.region, province: province,
      qty: qty, meals: qty * 7, price: pack.price, shipping: pack.shipping, total: total,
      status: 'pending', slipId: '', requestId: requestId, stockCut: ''
    };
    if (o.slip) order.slipId = saveImage_(o.slip, 'slip-' + order.id);
    append_([order]);
    CacheService.getScriptCache().remove('stock');
    return publicOrder_(order);
  });
}

function checkLimits_(all, phone) {
  var now = Date.now(), same = 0, recent = 0;
  all.forEach(function (o) {
    var age = now - Date.parse(o.createdAt);
    if (age < 600000) recent++;
    if (age < 86400000 && o.phone === phone && o.status === 'pending') same++;
  });
  if (same >= MAX_PER_PHONE) fail_('เบอร์นี้มีออร์เดอร์รอตรวจสอบอยู่หลายรายการ กรุณารอร้านติดต่อกลับ', 'LIMIT');
  if (recent >= MAX_PER_10_MIN) fail_('มีคนสั่งเข้ามาจำนวนมาก กรุณาลองใหม่ในอีกไม่กี่นาที', 'LIMIT');
}

/* ---------- สต็อก (หน้าสต็อกเป็นคนเขียนชีต Stock) ----------
 * B1 = จำนวนเซตที่ประกอบได้จากสต็อกจริง, B2 = เวลาอัปเดต (ms), B3 = รายการเมนู (JSON)
 * B1 ว่าง = ยังไม่ได้เชื่อมหน้าสต็อก จึงไม่จำกัดจำนวน */
function setsLeft_(orders) {
  var v = stock_().getRange('B1').getValue();
  if (v === '' || isNaN(Number(v))) return null;
  var held = orders.reduce(function (n, o) {
    if (o.status === 'cancelled' || o.stockCut === 'yes') return n;
    var old = Date.now() - Date.parse(o.createdAt) > HOLD_HOURS * 3600000;
    return o.status === 'pending' && !o.slipId && old ? n : n + o.qty;
  }, 0);
  return Math.max(0, Math.floor(Number(v)) - held);
}

function getStock_() {
  var cache = CacheService.getScriptCache(), hit = cache.get('stock');
  if (hit) return JSON.parse(hit);
  var left = setsLeft_(readAll_()), menus = [];
  try { menus = JSON.parse(String(stock_().getRange('B3').getValue() || '[]')); } catch (e) { console.warn(e); }
  // บอกลูกค้าแค่ว่าสั่งได้ถึงกี่เซต (สูงสุด 3) ไม่เปิดเผยยอดสต็อกจริง
  var out = { sets: left === null ? null : Math.min(left, 3), menus: Array.isArray(menus) ? menus.slice(0, 60) : [] };
  var s = JSON.stringify(out);
  if (s.length < 30000) cache.put('stock', s, 30);
  return out;
}

function publicOrder_(o) {
  var c = {};
  Object.keys(o).forEach(function (k) { if (['slipId', 'requestId', 'stockCut'].indexOf(k) < 0) c[k] = o[k]; });
  c.hasSlip = !!o.slipId;
  return c;
}

/* ---------- เข้าสู่ระบบ ---------- */

function login_(req) {
  return locked_(function () {
    var cache = CacheService.getScriptCache();
    var fails = Number(cache.get('fails') || 0);
    if (fails >= 5) fail_('ใส่ PIN ผิดหลายครั้ง ระบบพักการเข้าใช้ 15 นาที', 'LOCKED');
    var saved = props_().getProperty('PIN_HASH');
    if (!saved) fail_('ยังไม่ได้ติดตั้งหลังบ้าน ให้รันฟังก์ชัน setup ใน Apps Script ก่อน');
    if (hash_(String(req.pin || '')) !== saved) {
      cache.put('fails', String(fails + 1), 900);
      fail_('PIN ไม่ถูกต้อง');
    }
    cache.remove('fails');
    var token = Utilities.getUuid() + Utilities.getUuid();
    cache.put('t_' + token, epoch_(), 21600);
    return { token: token };
  });
}

function requireAdmin_(token) {
  var v = token && CacheService.getScriptCache().get('t_' + String(token).slice(0, 100));
  if (!v || v !== epoch_()) fail_('หมดเวลาใช้งาน กรุณาใส่ PIN อีกครั้ง', 'AUTH');
}

function logout_(req) {
  CacheService.getScriptCache().remove('t_' + String(req.token).slice(0, 100));
  return true;
}

// เปลี่ยน PIN แล้ว ทุกเครื่องที่เข้าระบบค้างไว้จะต้องใส่ PIN ใหม่
function epoch_() { return props_().getProperty('PIN_EPOCH') || '0'; }

function storePin_(pin) {
  var p = props_();
  p.setProperty('PIN_SALT', Utilities.getUuid());
  p.setProperty('PIN_HASH', hash_(pin));
  p.setProperty('PIN_EPOCH', Utilities.getUuid());
}

function hash_(pin) {
  var salt = props_().getProperty('PIN_SALT') || '';
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + pin));
}

/* ---------- ฝั่งผู้ดูแล ---------- */

function listOrders_() {
  return readAll_().map(function (o) {
    o.hasSlip = !!o.slipId;
    return o;
  });
}

function setStatus_(req) {
  if (STATUSES.indexOf(req.status) < 0) fail_('สถานะไม่ถูกต้อง');
  return locked_(function () {
    var row = findRow_(req.id);
    sheet_().getRange(row, HEADERS.indexOf('status') + 1).setValue(req.status);
    return true;
  });
}

function removeOrder_(req) {
  return locked_(function () {
    var row = findRow_(req.id);
    var order = readAll_()[row - 2];
    if (order.stockCut === 'yes' && order.status !== 'shipped') {
      fail_('ออร์เดอร์นี้ตัดสต็อกแล้ว ให้กดยกเลิกและคืนสต็อกในหน้าสต็อกก่อน จึงจะลบได้');
    }
    sheet_().deleteRow(row);
    if (order.slipId) trashFile_(order.slipId);
    return true;
  });
}

function getSlip_(req) {
  var o = readAll_()[findRow_(req.id) - 2];
  if (!o.slipId) fail_('ออร์เดอร์นี้ไม่มีสลิป');
  return fileDataUrl_(o.slipId);
}

function saveSettings_(req) {
  return locked_(function () {
    var s = req.settings || {};
    var packages = (s.packages || []).map(function (p) {
      var price = Number(p.price), shipping = Number(p.shipping);
      if (!(price > 0) || !(shipping >= 0)) fail_('ราคาหรือค่าส่งไม่ถูกต้อง');
      return { price: price, shipping: shipping };
    });
    if (packages.length !== 3) fail_('ต้องมีราคาครบ 3 เซต');
    if (req.newPin && !/^\d{6}$/.test(String(req.newPin))) fail_('PIN ต้องเป็นตัวเลข 6 หลัก');
    var clean = {
      promptPay: String(s.promptPay || '').replace(/[^\d]/g, '').slice(0, 20),
      accountName: text_(s.accountName, 100),
      packages: packages
    };
    props_().setProperty('SETTINGS', JSON.stringify(clean));
    (req.images || []).slice(0, 3).forEach(function (img, i) {
      if (!img) return;
      var key = 'IMAGE_' + (i + 1), old = props_().getProperty(key);
      if (img === 'remove') props_().deleteProperty(key);
      else props_().setProperty(key, saveImage_(img, 'menu-' + (i + 1)));
      if (old) trashFile_(old);
    });
    if (req.newPin) storePin_(String(req.newPin));
    return clean;
  });
}

function importOrders_(req) {
  return locked_(function () {
    var have = {};
    readAll_().forEach(function (o) { have[o.id] = true; });
    var rows = (req.orders || []).slice(0, 5000).filter(function (o) {
      if (!o || !/^[\w-]{3,40}$/.test(o.id) || have[o.id] || isNaN(Date.parse(o.createdAt))) return false;
      have[o.id] = true;
      return true;
    }).map(function (o) {
      var created = new Date(o.createdAt);
      return {
        id: o.id, createdAt: created.toISOString(), date: Utilities.formatDate(created, TZ, 'yyyy-MM-dd'),
        name: text_(o.name, 100), phone: String(o.phone || '').replace(/\D/g, '').slice(0, 15),
        address: text_(o.address, 500), region: text_(o.region, 50), province: text_(o.province, 200),
        qty: Number(o.qty) || 0, meals: Number(o.meals) || 0, price: Number(o.price) || 0,
        shipping: Number(o.shipping) || 0, total: Number(o.total) || 0,
        status: STATUSES.indexOf(o.status) < 0 ? 'pending' : o.status,
        slipId: '', requestId: 'import-' + o.id,
        // ออร์เดอร์เก่าที่ชำระ/ส่งแล้ว ถือว่าตัดสต็อกไปแล้ว ไม่ตัดซ้ำ
        stockCut: o.stockCut === 'yes' || o.status === 'paid' || o.status === 'shipped' ? 'yes' : ''
      };
    });
    if (rows.length) append_(rows);
    return { added: rows.length };
  });
}

/* ---------- ชีตและไฟล์ ---------- */

function sheet_() {
  var id = props_().getProperty('SHEET_ID');
  if (!id) fail_('ยังไม่ได้ติดตั้งหลังบ้าน ให้รันฟังก์ชัน setup ใน Apps Script ก่อน');
  var ss = SpreadsheetApp.openById(id);
  var sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) {
    sh = ss.insertSheet(SHEET_NAME);
    sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    sh.setFrozenRows(1);
  } else if (String(sh.getRange(1, HEADERS.length).getValue()) !== HEADERS[HEADERS.length - 1]) {
    // ชีตจากเวอร์ชันก่อน: เติมหัวคอลัมน์ใหม่ ข้อมูลเดิมไม่เปลี่ยน
    if (sh.getMaxColumns() < HEADERS.length) sh.insertColumnsAfter(sh.getMaxColumns(), HEADERS.length - sh.getMaxColumns());
    sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
  }
  return sh;
}

function stock_() {
  sheet_();
  var ss = SpreadsheetApp.openById(props_().getProperty('SHEET_ID'));
  var sh = ss.getSheetByName(STOCK_SHEET);
  if (!sh) {
    sh = ss.insertSheet(STOCK_SHEET);
    sh.getRange('A1:A3').setValues([['sets'], ['updatedAt'], ['menus']]);
    sh.getRange('B3').setNumberFormat('@');
  }
  return sh;
}

function readAll_() {
  var sh = sheet_(), last = sh.getLastRow();
  if (last < 2) return [];
  return sh.getRange(2, 1, last - 1, HEADERS.length).getValues().map(function (r) {
    var o = {};
    HEADERS.forEach(function (h, i) {
      o[h] = NUMERIC.indexOf(h) >= 0 ? Number(r[i]) || 0 : String(r[i]).replace(/^'(?=[=+\-@])/, '');
    });
    return o;
  });
}

function append_(orders) {
  var sh = sheet_(), start = sh.getLastRow() + 1;
  var need = start + orders.length - 1 - sh.getMaxRows();
  if (need > 0) sh.insertRowsAfter(sh.getMaxRows(), need);
  var range = sh.getRange(start, 1, orders.length, HEADERS.length);
  range.setNumberFormats(orders.map(function () {
    return HEADERS.map(function (h) { return NUMERIC.indexOf(h) >= 0 ? '0' : '@'; });
  }));
  range.setValues(orders.map(function (o) {
    return HEADERS.map(function (h) {
      if (NUMERIC.indexOf(h) >= 0) return o[h];
      // กันข้อความจากลูกค้าถูกตีความเป็นสูตรในชีต
      return /^[=+\-@]/.test(o[h]) ? "'" + o[h] : o[h];
    });
  }));
}

function findRow_(id) {
  var all = readAll_();
  for (var i = 0; i < all.length; i++) if (all[i].id === id) return i + 2;
  fail_('ไม่พบออร์เดอร์นี้ อาจถูกลบไปแล้ว');
}

function saveImage_(dataUrl, name) {
  var m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+\/=]+)$/.exec(String(dataUrl));
  if (!m || dataUrl.length > MAX_IMAGE_CHARS) fail_('ไฟล์รูปไม่ถูกต้องหรือใหญ่เกินไป');
  var blob = Utilities.newBlob(Utilities.base64Decode(m[2]), m[1], name);
  return DriveApp.getFolderById(props_().getProperty('FOLDER_ID')).createFile(blob).getId();
}

function fileDataUrl_(id) {
  try {
    var b = DriveApp.getFileById(id).getBlob();
    return 'data:' + b.getContentType() + ';base64,' + Utilities.base64Encode(b.getBytes());
  } catch (e) { return ''; }
}

function trashFile_(id) {
  try { DriveApp.getFileById(id).setTrashed(true); } catch (e) { console.warn(e); }
}

/* ---------- ตัวช่วย ---------- */

function props_() { return PropertiesService.getScriptProperties(); }
function text_(v, max) { return String(v == null ? '' : v).trim().slice(0, max); }
function fail_(msg, code) { throw { userMessage: msg, code: code }; }
function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
function locked_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) fail_('มีคนสั่งพร้อมกันหลายคน กรุณากดอีกครั้ง');
  try {
    var out = fn();
    SpreadsheetApp.flush();
    return out;
  } finally { lock.releaseLock(); }
}
