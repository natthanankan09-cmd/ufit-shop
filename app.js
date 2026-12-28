(function () {
'use strict';

/* ---------- ค่าคงที่ ---------- */
const API = String((window.UFIT_CONFIG || {}).apiUrl || '').trim();
// ยังไม่ใส่ URL = ปิดรับออร์เดอร์ เพื่อไม่ให้ลูกค้าคิดว่าสั่งสำเร็จทั้งที่ไม่ถึงร้าน (ทดลองได้ที่ ?demo=1)
const DEMO = !API && new URLSearchParams(location.search).get('demo') === '1';
const CLOSED = !API && !DEMO;
const REGIONS = ['ภาคกลาง', 'ภาคเหนือ', 'ภาคอีสาน', 'ภาคตะวันออก', 'ภาคตะวันตก', 'ภาคใต้'];
const STATUS = { pending: 'รอดำเนินการ', paid: 'ชำระเงินแล้ว', shipped: 'จัดส่งแล้ว', cancelled: 'ยกเลิก' };
const PACKS = [
  { name: 'เซตทดลอง 7 มื้อ', note: 'เซตทดลอง Low Sodium' },
  { name: 'ซื้อ 2 คุ้มกว่า 14 มื้อ', note: 'ซื้อ 2 คุ้มกว่า' },
  { name: 'เซตคุ้มสุด 21 มื้อ', note: 'เซตคุ้มสุด' }
];
const DEFAULTS = {
  promptPay: '', accountName: 'U-FIT FIT FOR U',
  packages: [{ price: 1190, shipping: 0 }, { price: 2180, shipping: 0 }, { price: 3270, shipping: 0 }]
};

/* ---------- ตัวช่วย ---------- */
const $ = id => document.getElementById(id);
const baht = n => '฿' + Number(n).toLocaleString('en-US');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const icon = n => `<svg class="i" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const dayOf = d => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Bangkok' });
const thaiDay = s => new Date(s + 'T12:00:00+07:00').toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Bangkok' });
const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');
const err = (msg, code) => Object.assign(new Error(msg), { code });
const store = {
  get(k, d) { try { const v = localStorage.getItem('ufit.' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) {
    try { localStorage.setItem('ufit.' + k, JSON.stringify(v)); }
    catch (e) { throw err('พื้นที่จัดเก็บในเบราว์เซอร์เต็มหรือถูกปิดไว้'); }
  }
};
let toastTimer;
function toast(msg) {
  $('toast').textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').textContent = ''; }, 3500);
}
async function copy(text, done) {
  try { await navigator.clipboard.writeText(text); toast(done); }
  catch (e) { toast('คัดลอกไม่สำเร็จ กรุณาเลือกข้อความแล้วคัดลอกเอง'); }
}
function save(name, text, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
// ย่อรูปก่อนส่ง เพื่อให้อัปโหลดเร็วบนมือถือ
async function shrink(file, max) {
  if (!file.type.startsWith('image/')) throw err('กรุณาเลือกไฟล์รูปภาพ');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    try { await img.decode(); } catch (e) { throw err('เปิดรูปนี้ไม่ได้ ลองใช้ไฟล์ JPG หรือ PNG'); }
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.8);
  } finally { URL.revokeObjectURL(url); }
}

/* ---------- เชื่อมต่อข้อมูล ---------- */
let token = '';
try { token = sessionStorage.getItem('ufit.token') || ''; } catch (e) { /* ใช้ต่อได้โดยไม่จำการเข้าระบบ */ }
function setToken(t) {
  token = t;
  try { sessionStorage.setItem('ufit.token', t); } catch (e) { /* เช่นเดียวกับด้านบน */ }
}

async function api(action, data) {
  if (CLOSED) throw err('ร้านยังไม่เปิดรับออร์เดอร์ผ่านเว็บ', 'CLOSED');
  if (DEMO) return demo(action, data || {});
  let out;
  try {
    // ส่งเป็นข้อความธรรมดา เพราะ Apps Script ไม่รองรับ CORS preflight
    const r = await fetch(API, { method: 'POST', body: JSON.stringify(Object.assign({ action, token }, data)) });
    out = await r.json();
  } catch (e) { throw err('เชื่อมต่อระบบไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ตแล้วลองใหม่', 'NETWORK'); }
  if (!out.ok) throw err(out.error, out.code);
  return out.data;
}

// โหมดทดลอง: ทำงานเหมือนหลังบ้านจริง แต่เก็บในเบราว์เซอร์
function demo(action, d) {
  const orders = store.get('orders', []);
  const settings = store.get('settings', DEFAULTS);
  switch (action) {
    case 'config': return settings;
    case 'stock': return { sets: null, menus: [] };
    case 'images': return store.get('images', ['', '', '']);
    case 'order': {
      const o = d.order, p = settings.packages[o.qty - 1], now = new Date();
      const rec = {
        id: 'UF-' + dayOf(now).slice(2).replace(/-/g, '') + '-' + uid().slice(0, 5).toUpperCase(),
        createdAt: now.toISOString(), date: dayOf(now), name: o.name, phone: o.phone, address: o.address,
        region: o.region, province: o.province, qty: o.qty, meals: o.qty * 7,
        price: p.price, shipping: p.shipping, total: p.price + p.shipping,
        status: 'pending', slip: o.slip || '', hasSlip: !!o.slip
      };
      store.set('orders', orders.concat(rec));
      return rec;
    }
    case 'login':
      if (d.pin !== store.get('pin', '')) throw err('PIN ไม่ถูกต้อง');
      return { token: 'demo' };
    case 'logout': return true;
    case 'list': return orders;
    case 'status': store.set('orders', orders.map(o => o.id === d.id ? Object.assign(o, { status: d.status }) : o)); return true;
    case 'remove': store.set('orders', orders.filter(o => o.id !== d.id)); return true;
    case 'slip': return (orders.find(o => o.id === d.id) || {}).slip;
    case 'saveSettings': {
      store.set('settings', d.settings);
      const imgs = store.get('images', ['', '', '']);
      store.set('images', imgs.map((v, i) => d.images[i] === 'remove' ? '' : d.images[i] || v));
      if (d.newPin) store.set('pin', d.newPin);
      return d.settings;
    }
    case 'import': {
      const have = new Set(orders.map(o => o.id));
      const add = d.orders.filter(o => o && o.id && !have.has(o.id) && !isNaN(Date.parse(o.createdAt)))
        .map(o => Object.assign({}, o, {
          date: dayOf(o.createdAt), status: STATUS[o.status] ? o.status : 'pending',
          hasSlip: /^data:image\//.test(o.slip || '')
        }));
      store.set('orders', orders.concat(add));
      return { added: add.length };
    }
  }
}

/* ---------- พร้อมเพย์ QR ---------- */
function promptPayPayload(id, amount) {
  const n = String(id).replace(/\D/g, '');
  let sub;
  if (/^0\d{9}$/.test(n)) sub = ['01', '0066' + n.slice(1)];
  else if (n.length === 13) sub = ['02', n];
  else if (n.length === 15) sub = ['03', n];
  else return '';
  const f = (k, v) => k + String(v.length).padStart(2, '0') + v;
  const s = f('00', '01') + f('01', '12') + f('29', f('00', 'A000000677010111') + f(sub[0], sub[1])) +
    f('53', '764') + f('54', Number(amount).toFixed(2)) + f('58', 'TH') + '6304';
  let crc = 0xffff;
  for (const ch of s) {
    crc ^= ch.charCodeAt(0) << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1;
    crc &= 0xffff;
  }
  return s + crc.toString(16).toUpperCase().padStart(4, '0');
}
function qrSvg(text) {
  const q = window.qrcode(0, 'M');
  q.addData(text); q.make();
  const n = q.getModuleCount();
  let d = '';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
  return `<svg class="qr" viewBox="0 0 ${n + 8} ${n + 8}" shape-rendering="crispEdges" role="img" aria-label="คิวอาร์โค้ดพร้อมเพย์"><path d="${d}" fill="#000"/></svg>`;
}

/* ---------- หน้าร้าน ---------- */
let cfg = DEFAULTS, images = ['', '', ''], stock = { sets: null, menus: [] }, qty = 1, slip = '', requestId = uid();
const pack = () => cfg.packages[qty - 1];
const canBuy = n => !CLOSED && (stock.sets === null || n <= stock.sets);
const freeShip = i => i === 2 && !cfg.packages[i].shipping;
const total = () => pack().price + pack().shipping;

// ภาพประกอบ: กล่องอาหารเท่าจำนวนมื้อจริงในแต่ละเซต
function art(n) {
  const meals = n * 7, W = 44, H = 30, GX = 8, GY = 11;
  let boxes = '';
  for (let i = 0; i < meals; i++) {
    const x = 20 + (i % 7) * (W + GX) + 2, y = 150 - (n * (H + GY)) / 2 + Math.floor(i / 7) * (H + GY);
    boxes += `<g transform="translate(${x} ${y})"><path d="M3 9h${W - 6}l-3 21H6z" fill="#3f3f46"/><rect width="${W}" height="10" rx="3" fill="#facc15"/><path d="M15 20h14" stroke="#a1a1aa" stroke-width="2.5" stroke-linecap="round"/></g>`;
  }
  return `<svg class="art" viewBox="0 0 400 300" role="img" aria-label="กล่องอาหาร ${meals} มื้อ"><rect width="400" height="300" fill="#050505"/>${boxes}</svg>`;
}
const picture = i => images[i] ? `<img src="${esc(images[i])}" alt="${esc(PACKS[i].name)}">` : art(i + 1);

function renderMenus() {
  const list = Array.isArray(stock.menus) ? stock.menus.filter(m => m && m.name) : [];
  $('menus').hidden = !list.length;
  $('menuCount').textContent = list.length;
  $('menuList').innerHTML = list.map(m => {
    const facts = [m.kcal ? `${m.kcal} kcal` : '', m.pro ? `โปรตีน ${m.pro} ก.` : '', m.carb ? `คาร์บ ${m.carb} ก.` : '',
      m.fat ? `ไขมัน ${m.fat} ก.` : '', m.na ? `โซเดียม ${m.na} มก.` : ''].filter(Boolean).join(' · ');
    return `<li><b>${esc(m.name)}</b>${m.out ? '<span class="out">หมดชั่วคราว</span>' : ''}${facts ? `<small>${esc(facts)}</small>` : ''}${m.ing ? `<small>${esc(m.ing)}</small>` : ''}</li>`;
  }).join('');
}
let sending = false;
function renderState() {
  if (sending) return;
  const none = !CLOSED && stock.sets === 0;
  $('submit').disabled = CLOSED || none;
  $('submit').querySelector('span').textContent = CLOSED ? 'ยังไม่เปิดรับออร์เดอร์' : none ? 'สินค้าหมดชั่วคราว' : 'ยืนยันการสั่งซื้อ';
}
async function loadStock() {
  try {
    const s = await api('stock');
    const next = { sets: s && Number.isFinite(s.sets) ? s.sets : null, menus: s && s.menus || [] };
    if (JSON.stringify(next) === JSON.stringify(stock)) return;
    stock = next;
  } catch (x) { return; } // เช็กสต็อกไม่ได้ ก็ยังสั่งได้ เพราะหลังบ้านเช็กซ้ำตอนบันทึก
  if (!canBuy(qty)) qty = Math.max(1, stock.sets);
  renderShop(); renderMenus();
}

function renderShop() {
  const base = cfg.packages[0].price;
  $('promos').innerHTML = PACKS.map((p, i) => `<button type="button" class="promo" data-i="${i}">
    <span class="pic">${picture(i)}</span>
    <span class="cap"><span><strong>${p.name}</strong><small>${freeShip(i) ? 'ส่งฟรีห้องเย็น' : 'เครื่องปรุง Low Sodium'}</small></span>
    <span class="price">${baht(cfg.packages[i].price)}</span></span></button>`).join('');
  $('packs').innerHTML = PACKS.map((p, i) => {
    const full = base * (i + 1), price = cfg.packages[i].price;
    const ok = canBuy(i + 1);
    return `<label class="${ok ? '' : 'off'}"><input type="radio" name="qty" value="${i + 1}" ${qty === i + 1 && ok ? 'checked' : ''} ${ok ? '' : 'disabled'}>
      <b>${i + 1} เซต</b><small>${(i + 1) * 7} มื้อ<br>${p.note}${freeShip(i) ? ' ส่งฟรีห้องเย็น' : ''}${ok || CLOSED ? '' : '<br><b class="left">สต็อกไม่พอ</b>'}</small>
      <span class="price">${baht(price)}${full > price ? `<s>${baht(full)}</s>` : ''}</span></label>`;
  }).join('');
  renderSummary(); renderState();
}
function renderSummary() {
  const p = pack();
  $('sumRows').innerHTML = `<div><dt>เซตที่เลือก</dt><dd>${PACKS[qty - 1].name}</dd></div>
    <div><dt>การจัดส่ง</dt><dd>ห้องเย็นควบคุมอุณหภูมิ</dd></div>
    <div><dt>ราคาเซต</dt><dd>${baht(p.price)}</dd></div>` +
    (p.shipping || qty === 3 ? `<div><dt>ค่าส่ง</dt><dd>${p.shipping ? baht(p.shipping) : 'ฟรี'}</dd></div>` : '');
  $('sumTotal').textContent = baht(total());
  if (CLOSED) {
    $('payBox').innerHTML = '<div><strong>ยังไม่เปิดรับออร์เดอร์</strong><p>กรุณาอย่าโอนเงิน จนกว่าร้านจะเปิดระบบ</p></div>';
    return;
  }
  if (!cfg.promptPay) {
    $('payBox').innerHTML = '<div><strong>ยังไม่เปิดรับโอน</strong><p>ร้านยังไม่ได้ตั้งเลขพร้อมเพย์ ส่งคำสั่งซื้อไว้ก่อนได้ แล้วรอร้านติดต่อกลับ</p></div>';
    return;
  }
  const payload = promptPayPayload(cfg.promptPay, total());
  $('payBox').innerHTML = (payload ? qrSvg(payload) : '') + `<div><p>พร้อมเพย์</p>
    <strong>${esc(cfg.promptPay.replace(/^(\d{3})(\d{3})(\d{4})$/, '$1-$2-$3'))}</strong>
    <p>${esc(cfg.accountName)}<br>ยอดโอน ${baht(total())}</p>
    <button type="button" class="link" id="copyPP">${icon('copy')}คัดลอกเลข</button></div>`;
  $('copyPP').onclick = () => copy(cfg.promptPay, 'คัดลอกเลขพร้อมเพย์แล้ว');
}

$('regions').innerHTML = REGIONS.map(r => `<label><input type="radio" name="region" value="${r}">${r}</label>`).join('');
$('packs').addEventListener('change', e => { qty = Number(e.target.value); renderSummary(); });
$('promos').addEventListener('click', e => {
  const b = e.target.closest('.promo');
  if (b) showImage(picture(Number(b.dataset.i)));
});
function showImage(html) { $('imgBox').innerHTML = html; $('dImg').showModal(); }

function clearSlip() { slip = ''; $('slip').value = ''; $('slipPrev').hidden = true; }
$('slipDel').onclick = clearSlip;
$('slip').addEventListener('change', async e => {
  const file = e.target.files[0];
  $('e-slip').textContent = '';
  if (!file) return clearSlip();
  try {
    slip = await shrink(file, 1200);
    $('slipPrev').querySelector('img').src = slip;
    $('slipPrev').hidden = false;
  } catch (x) { clearSlip(); $('e-slip').textContent = x.message; }
});

function mark(id, msg) {
  $('e-' + id).textContent = msg;
  const el = $(id);
  if (el) { el.classList.toggle('bad', !!msg); el.setAttribute('aria-invalid', String(!!msg)); el.setAttribute('aria-describedby', 'e-' + id); }
  return !msg;
}
$('orderForm').addEventListener('submit', async e => {
  e.preventDefault();
  const region = document.querySelector('[name=region]:checked');
  const v = {
    name: $('name').value.trim(), phone: $('phone').value.replace(/\D/g, ''),
    address: $('address').value.trim(), province: $('province').value.trim(), region: region ? region.value : ''
  };
  const checks = [
    ['name', v.name ? '' : 'กรอกชื่อผู้รับ'],
    ['phone', /^0\d{8,9}$/.test(v.phone) ? '' : 'กรอกเบอร์โทร 9-10 หลัก ขึ้นต้นด้วย 0'],
    ['address', v.address ? '' : 'กรอกที่อยู่จัดส่ง'],
    ['region', v.region ? '' : 'เลือกภูมิภาค'],
    ['province', v.province ? '' : 'ระบุจังหวัด']
  ];
  const bad = checks.filter(c => !mark(c[0], c[1]));
  $('e-form').textContent = bad.length ? 'ยังกรอกข้อมูลจัดส่งไม่ครบ' : '';
  if (bad.length) { ($(bad[0][0]) || document.querySelector('[name=region]')).focus(); return; }

  const btn = $('submit'), label = btn.querySelector('span');
  sending = true; btn.disabled = true; label.textContent = 'กำลังบันทึก...';
  try {
    const o = await api('order', { order: Object.assign(v, { qty, total: total(), slip, requestId }) });
    $('receipt').textContent = receipt(o);
    $('dDone').showModal();
    requestId = uid();
    e.target.reset(); clearSlip(); qty = 1; renderShop(); loadStock();
  } catch (x) {
    $('e-form').textContent = x.code === 'NETWORK' ? 'ยังยืนยันไม่ได้ว่าออร์เดอร์ถึงร้าน กด “ยืนยันการสั่งซื้อ” อีกครั้งได้เลย ระบบจะไม่สร้างรายการซ้ำ' : x.message;
    if (x.code === 'STOCK') loadStock();
  }
  finally { sending = false; renderState(); }
});
function receipt(o) {
  return ['U-FIT FIT FOR U', 'เลขที่ ' + o.id,
    new Date(o.createdAt).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', dateStyle: 'medium', timeStyle: 'short' }), '',
    `${PACKS[o.qty - 1].name}  ${baht(o.price)}`, o.shipping ? 'ค่าส่งห้องเย็น  ' + baht(o.shipping) : '',
    'ยอดชำระ  ' + baht(o.total), 'สลิป: ' + (o.hasSlip ? 'แนบแล้ว รอตรวจสอบ' : 'ยังไม่ได้แนบ'), '',
    'ผู้รับ: ' + o.name, 'โทร: ' + o.phone, 'ที่อยู่: ' + o.address, `${o.region} ${o.province}`
  ].filter((l, i, a) => l || a[i - 1]).join('\n');
}
$('copyReceipt').onclick = () => copy($('receipt').textContent, 'คัดลอกใบเสร็จแล้ว');

/* ---------- สลับหน้าและ PIN ---------- */
document.querySelectorAll('[data-close]').forEach(b => { b.onclick = () => b.closest('dialog').close(); });
document.querySelectorAll('dialog').forEach(d => d.addEventListener('click', e => { if (e.target === d && d.id !== 'dDone') d.close(); }));

let orders = [], timer = null;
function view(admin) {
  $('shop').hidden = admin; $('admin').hidden = !admin;
  $(admin ? 'navAdmin' : 'navShop').setAttribute('aria-current', 'page');
  $(admin ? 'navShop' : 'navAdmin').removeAttribute('aria-current');
  clearInterval(timer);
  if (admin) timer = setInterval(() => { if (!document.hidden && !document.querySelector('dialog[open]')) load(true); }, 60000);
  window.scrollTo(0, 0);
}
$('navShop').onclick = () => view(false);
$('navAdmin').onclick = async () => {
  if (CLOSED) return toast('ยังไม่ได้เชื่อมหลังบ้าน ดูวิธีตั้งค่าใน README');
  if (!token) return openPin();
  try { await load(); view(true); } catch (x) { if (x.code !== 'AUTH') toast(x.message); }
};

let pin = '', first = '', busy = false;
const settingPin = () => DEMO && !store.get('pin', '');
function openPin() {
  pin = ''; first = ''; $('pinErr').textContent = '';
  pinText(); dots();
  if (!$('dPin').open) $('dPin').showModal();
}
function pinText() {
  $('pinTitle').textContent = !settingPin() ? 'กรอก PIN หลังบ้าน' : first ? 'กรอก PIN เดิมอีกครั้ง' : 'ตั้ง PIN หลังบ้าน 6 หลัก';
  $('pinSub').textContent = settingPin() ? 'ใช้ครั้งแรกในโหมดทดลองบนเครื่องนี้' : 'สำหรับผู้ดูแลร้าน U-FIT เท่านั้น';
}
function dots() { $('dots').innerHTML = [0, 1, 2, 3, 4, 5].map(i => `<i class="${i < pin.length ? 'on' : ''}"></i>`).join(''); }
$('keys').innerHTML = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button type="button" data-k="${n}">${n}</button>`).join('') +
  `<button type="button" data-k="clear" style="font-size:16px">ล้าง</button><button type="button" data-k="0">0</button><button type="button" data-k="back" aria-label="ลบหนึ่งตัว">${icon('delete')}</button>`;
$('keys').addEventListener('click', e => { const b = e.target.closest('button'); if (b) key(b.dataset.k); });
$('dPin').addEventListener('keydown', e => {
  if (/^\d$/.test(e.key)) key(e.key);
  else if (e.key === 'Backspace') key('back');
});
async function key(k) {
  if (busy) return;
  if (k === 'clear') pin = '';
  else if (k === 'back') pin = pin.slice(0, -1);
  else if (pin.length < 6) pin += k;
  $('pinErr').textContent = '';
  dots();
  if (pin.length < 6) return;
  busy = true;
  try {
    if (settingPin()) {
      if (!first) { first = pin; pin = ''; pinText(); dots(); return; }
      if (first !== pin) { first = ''; throw err('PIN สองครั้งไม่ตรงกัน ตั้งใหม่อีกครั้ง'); }
      store.set('pin', pin);
    }
    $('pinSub').textContent = 'กำลังตรวจสอบ...';
    setToken((await api('login', { pin })).token);
    await load();
    $('dPin').close(); view(true);
  } catch (x) { pin = ''; dots(); pinText(); $('pinErr').textContent = x.message; }
  finally { busy = false; }
}
// คำสั่งฝั่งผู้ดูแล: ถ้าหมดเวลา ให้ใส่ PIN ใหม่
async function admin(action, data) {
  try { return await api(action, data); }
  catch (x) {
    if (x.code === 'AUTH') { setToken(''); orders = []; view(false); openPin(); $('pinErr').textContent = x.message; }
    throw x;
  }
}
const guard = fn => async (...a) => { try { await fn(...a); } catch (x) { if (x.code !== 'AUTH') toast(x.message); } };

/* ---------- หลังบ้าน ---------- */
async function load(quiet) {
  try { orders = await admin('list'); renderOrders(); }
  catch (x) { if (!quiet) throw x; }
}
$('fStatus').innerHTML = '<option value="">ทุกสถานะ</option>' + Object.entries(STATUS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
$('aRefresh').onclick = guard(async () => { await load(); toast('อัปเดตรายการแล้ว'); });
$('aLock').onclick = () => {
  api('logout').catch(() => {});
  setToken(''); orders = []; $('orders').innerHTML = ''; $('settings').hidden = true; view(false);
};
['q', 'fStatus', 'fDate'].forEach(id => $(id).addEventListener('input', renderOrders));
$('fAll').onclick = () => { $('fDate').value = ''; renderOrders(); };

function visible() {
  const q = $('q').value.trim().toLowerCase(), qd = q.replace(/\D/g, ''), s = $('fStatus').value, d = $('fDate').value;
  return orders.filter(o => (!s || o.status === s) && (!d || o.date === d) &&
    (!q || (o.name + ' ' + o.id).toLowerCase().includes(q) || (/^[\d\s-]+$/.test(q) && qd && String(o.phone).includes(qd))))
    .sort((a, b) => a.createdAt < b.createdAt ? 1 : -1);
}
function renderOrders() {
  const list = visible(), live = list.filter(o => o.status !== 'cancelled');
  const sum = k => live.reduce((n, o) => n + Number(o[k] || 0), 0);
  $('stats').innerHTML = [['ออร์เดอร์', live.length], ['จำนวนเซต', sum('qty')], ['ค่าสินค้า', baht(sum('price'))],
    ['ค่าส่ง', baht(sum('shipping'))], ['ยอดสุทธิ (ไม่รวมยกเลิก)', baht(sum('total'))]]
    .map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
  if (!list.length) {
    $('orders').innerHTML = `<p class="empty">${orders.length ? 'ไม่พบออร์เดอร์ที่ตรงกับตัวกรอง' : 'ยังไม่มีออร์เดอร์ เมื่อลูกค้าสั่งซื้อ รายการจะขึ้นที่นี่'}</p>`;
    return;
  }
  const days = {};
  list.forEach(o => { (days[o.date] = days[o.date] || []).push(o); });
  $('orders').innerHTML = Object.keys(days).map(d => {
    const t = days[d].filter(o => o.status !== 'cancelled').reduce((n, o) => n + Number(o.total), 0);
    return `<h3 class="dayhead">${thaiDay(d)}<span>${days[d].length} รายการ รวม ${baht(t)}</span></h3>` + days[d].map(card).join('');
  }).join('');
}
function card(o) {
  const time = new Date(o.createdAt).toLocaleTimeString('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit' });
  const opts = Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${o.status === k ? 'selected' : ''}>${v}</option>`).join('');
  return `<article class="order ${esc(o.status)}" data-id="${esc(o.id)}">
    <div><p class="meta">${esc(o.id)} เวลา ${time} น.</p><h4>${esc(o.name)}</h4><p>${esc(o.phone)}</p>
      <p>${esc(o.address)}\n${esc(o.region)} ${esc(o.province)}</p>
      <div class="acts"><button type="button" class="link" data-do="copy">${icon('copy')}คัดลอกที่อยู่</button>
      ${o.hasSlip ? `<button type="button" class="link" data-do="slip">${icon('image')}ดูสลิป</button>` : ''}
      <button type="button" class="link del" data-do="del">${icon('trash-2')}ลบ</button></div></div>
    <div class="side"><b>${baht(o.total)}</b><span>${esc(o.qty)} เซต (${esc(o.meals)} มื้อ)</span>
      <select aria-label="สถานะของ ${esc(o.id)}">${opts}</select>${o.hasSlip ? '' : '<span class="meta">ไม่ได้แนบสลิป</span>'}
      ${o.stockCut === 'yes' ? '<span class="meta">ตัดสต็อกแล้ว</span>' : o.status === 'paid' || o.status === 'shipped' ? '<span class="meta warn">ยังไม่ตัดสต็อก</span>' : ''}</div></article>`;
}
let delId = '';
$('orders').addEventListener('click', guard(async e => {
  const b = e.target.closest('[data-do]');
  if (!b) return;
  const o = orders.find(x => x.id === b.closest('.order').dataset.id);
  if (b.dataset.do === 'copy') copy(`${o.name}\nโทร ${o.phone}\n${o.address}\n${o.region} ${o.province}\n${o.qty} เซต (${o.meals} มื้อ)`, 'คัดลอกที่อยู่แล้ว');
  if (b.dataset.do === 'slip') {
    toast('กำลังเปิดสลิป...');
    const src = await admin('slip', { id: o.id });
    if (!src) throw err('ไม่พบไฟล์สลิป');
    showImage(`<img src="${esc(src)}" alt="สลิปของ ${esc(o.id)}">`);
  }
  if (b.dataset.do === 'del') {
    delId = o.id;
    $('delText').textContent = `${o.id} ของ ${o.name} ยอด ${baht(o.total)} จะกู้คืนไม่ได้ แนะนำให้สำรอง JSON ก่อน`;
    $('dDel').showModal();
  }
}));
$('orders').addEventListener('change', guard(async e => {
  if (e.target.tagName !== 'SELECT') return;
  const o = orders.find(x => x.id === e.target.closest('.order').dataset.id), next = e.target.value;
  e.target.disabled = true;
  try { await admin('status', { id: o.id, status: next }); o.status = next; toast('เปลี่ยนสถานะเป็น ' + STATUS[next]); }
  finally { renderOrders(); }
}));
$('delYes').onclick = guard(async () => {
  $('dDel').close();
  await admin('remove', { id: delId });
  orders = orders.filter(o => o.id !== delId);
  renderOrders(); toast('ลบออร์เดอร์แล้ว');
});

/* ---------- ตั้งค่าและสำรองข้อมูล ---------- */
$('aSettings').onclick = () => {
  const open = $('settings').hidden;
  $('settings').hidden = !open;
  $('aSettings').setAttribute('aria-expanded', String(open));
  if (open) fillSettings();
};
function fillSettings() {
  $('sPP').value = cfg.promptPay; $('sAcc').value = cfg.accountName; $('sPin').value = '';
  $('sPacks').innerHTML = PACKS.map((p, i) => `<div class="set"><b>${p.name}</b>
    <label>ราคา (บาท)<input type="number" min="1" id="sPrice${i}" value="${cfg.packages[i].price}"></label>
    <label>ค่าส่ง (บาท ใส่ 0 ถ้าไม่คิด)<input type="number" min="0" id="sShip${i}" value="${cfg.packages[i].shipping}"></label>
    <label>รูปเมนู<input type="file" accept="image/*" id="sImg${i}"></label>
    ${images[i] ? `<label class="ck"><input type="checkbox" id="sRm${i}">ลบรูปปัจจุบัน</label>` : ''}</div>`).join('');
}
$('settings').addEventListener('submit', guard(async e => {
  e.preventDefault();
  const pp = $('sPP').value.replace(/\D/g, ''), newPin = $('sPin').value;
  if (pp && !promptPayPayload(pp, 1)) throw err('เลขพร้อมเพย์ต้องเป็นเบอร์มือถือ 10 หลัก หรือเลข 13 หลัก');
  if (newPin && !/^\d{6}$/.test(newPin)) throw err('PIN ต้องเป็นตัวเลข 6 หลัก');
  const packages = PACKS.map((p, i) => ({ price: Number($('sPrice' + i).value), shipping: Number($('sShip' + i).value) }));
  if (packages.some(p => !(p.price > 0) || !(p.shipping >= 0))) throw err('ตรวจสอบราคาและค่าส่งอีกครั้ง');
  const btn = e.submitter || $('settings').querySelector('.main');
  btn.disabled = true;
  try {
    const imgs = await Promise.all(PACKS.map((p, i) => {
      const f = $('sImg' + i).files[0];
      return f ? shrink(f, 1000) : $('sRm' + i) && $('sRm' + i).checked ? 'remove' : '';
    }));
    cfg = await admin('saveSettings', { settings: { promptPay: pp, accountName: $('sAcc').value.trim(), packages }, images: imgs, newPin });
    images = images.map((v, i) => imgs[i] === 'remove' ? '' : imgs[i] || v);
    if (newPin && !DEMO) setToken((await api('login', { pin: newPin })).token);
    renderShop(); fillSettings();
    toast('บันทึกการตั้งค่าแล้ว');
  } finally { btn.disabled = false; }
}));

$('xCsv').onclick = () => {
  const cols = [['id', 'เลขที่'], ['date', 'วันที่'], ['name', 'ชื่อ'], ['phone', 'โทร'], ['address', 'ที่อยู่'], ['region', 'ภูมิภาค'],
    ['province', 'จังหวัด/หมายเหตุ'], ['qty', 'เซต'], ['meals', 'มื้อ'], ['price', 'ค่าสินค้า'], ['shipping', 'ค่าส่ง'], ['total', 'ยอดสุทธิ'], ['status', 'สถานะ']];
  const cell = (o, k) => {
    let v = k === 'status' ? STATUS[o[k]] : String(o[k] == null ? '' : o[k]);
    if (k === 'phone') return `"=""${v.replace(/\D/g, '')}"""`; // ให้ Excel ไม่ตัดเลข 0 ตัวหน้า
    if (/^[=+\-@\t\r]/.test(v)) v = "'" + v;
    return '"' + v.replace(/"/g, '""') + '"';
  };
  const rows = visible().map(o => cols.map(c => cell(o, c[0])).join(','));
  save(`ufit-orders-${dayOf(new Date())}.csv`, '\ufeff' + [cols.map(c => c[1]).join(',')].concat(rows).join('\r\n'), 'text/csv');
  toast(`ส่งออก ${rows.length} รายการตามตัวกรองปัจจุบัน`);
};
$('xJson').onclick = () => save(`ufit-backup-${dayOf(new Date())}.json`, JSON.stringify({ app: 'ufit', version: 1, orders }, null, 2), 'application/json');
$('xImport').addEventListener('change', guard(async e => {
  const f = e.target.files[0];
  if (!f) return;
  let data;
  try { data = JSON.parse(await f.text()); } catch (x) { throw err('ไฟล์นี้ไม่ใช่ไฟล์สำรองของ U-FIT'); }
  finally { e.target.value = ''; }
  const list = Array.isArray(data) ? data : data && data.orders;
  if (!Array.isArray(list)) throw err('ไฟล์นี้ไม่ใช่ไฟล์สำรองของ U-FIT');
  const r = await admin('import', { orders: list });
  await load(); toast(`นำเข้า ${r.added} รายการ (ข้ามรายการที่มีอยู่แล้ว)`);
}));
$('xSample').hidden = !DEMO;
$('xSample').onclick = guard(async () => {
  const mk = (n, name, q, status, region, province) => {
    const p = cfg.packages[q - 1];
    return { id: 'SAMPLE-' + n, createdAt: new Date(Date.now() - n * 9 * 36e5).toISOString(), name, phone: '0800000000', address: 'ที่อยู่ตัวอย่าง ' + n,
      region, province, qty: q, meals: q * 7, price: p.price, shipping: p.shipping, total: p.price + p.shipping, status };
  };
  const r = await admin('import', { orders: [mk(1, 'ลูกค้าตัวอย่าง ก', 1, 'pending', REGIONS[0], 'กรุงเทพฯ'), mk(2, 'ลูกค้าตัวอย่าง ข', 3, 'paid', REGIONS[1], 'เชียงใหม่'), mk(3, 'ลูกค้าตัวอย่าง ค', 2, 'shipped', REGIONS[5], 'สงขลา')] });
  await load(); toast(r.added ? 'เพิ่มข้อมูลตัวอย่างแล้ว' : 'มีข้อมูลตัวอย่างอยู่แล้ว');
});

/* ---------- เริ่มต้น ---------- */
$('demoBar').hidden = !DEMO && !CLOSED;
if (CLOSED) $('demoBar').firstElementChild.textContent = 'ร้านยังไม่เปิดรับออร์เดอร์ผ่านเว็บ ดูเมนูและราคาได้ แต่ยังสั่งซื้อไม่ได้';
renderShop();
if (!CLOSED) {
loadStock();
setInterval(() => { if (!document.hidden && !$('shop').hidden && !document.querySelector('dialog[open]')) loadStock(); }, 120000);
api('config').then(c => { cfg = c; renderShop(); }).catch(x => { $('e-form').textContent = x.message; });
api('images').then(v => { images = v; if (images.some(Boolean)) renderShop(); }).catch(() => {});
}
})();
