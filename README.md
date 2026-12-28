# U-FIT FIT FOR U

เว็บสั่งซื้ออาหารคลีนพร้อมหลังบ้านจัดการออร์เดอร์ หน้าเว็บอยู่บน GitHub Pages ส่วนออร์เดอร์และสลิปเก็บใน Google Sheets และ Google Drive ของร้าน

| ไฟล์ | หน้าที่ |
|---|---|
| `index.html` `style.css` `app.js` | หน้าเว็บและหลังบ้าน |
| `config.js` | ใส่ URL ของ Apps Script |
| `Code.gs` | โค้ดหลังบ้าน นำไปวางใน Google Apps Script |
| `qrcode.js` | ไลบรารีสร้าง QR (qrcode-generator, MIT License) |

## 1. เปิดเว็บบน GitHub Pages

1. เปิดหน้า repository แล้วไปที่ **Settings > Pages**
2. ช่อง Source เลือก **Deploy from a branch** ช่อง Branch เลือก **main** และ **/ (root)** แล้วกด **Save**
3. รอสักครู่ เว็บจะอยู่ที่ `https://ชื่อผู้ใช้.github.io/ชื่อ-repository/`

ตอนนี้เว็บยังอยู่ในโหมดทดลอง ออร์เดอร์จะเก็บในเครื่องที่เปิดเท่านั้น ต้องทำข้อ 2 ก่อนจึงจะรับลูกค้าจริงได้

## 2. เชื่อม Google Sheets

1. สร้าง Google Sheets ใหม่ แล้วเปิด **ส่วนขยาย > Apps Script**
2. ลบโค้ดเดิม วางโค้ดทั้งหมดจาก `Code.gs` แล้วบันทึก
3. เลือกฟังก์ชัน `setup` กด **Run** และอนุญาตสิทธิ์ รหัส PIN 6 หลักจะแสดงใน **Execution log**
4. กด **Deploy > New deployment** เลือกชนิด **Web app** ตั้ง **Execute as: Me** และ **Who has access: Anyone** แล้วกด **Deploy**
5. คัดลอก URL ที่ลงท้ายด้วย `/exec` ไปใส่ในช่อง `apiUrl` ของ `config.js` แล้ว commit

## 3. ตั้งค่าร้าน

เปิดเว็บ กด **หลังบ้าน** ใส่ PIN แล้วกด **ตั้งค่า** เพื่อใส่เลขพร้อมเพย์ ชื่อบัญชี ราคา ค่าส่ง และรูปเมนู จากนั้นสั่งซื้อทดสอบหนึ่งรายการ และสแกน QR ตรวจชื่อผู้รับเงินก่อนเปิดขาย

## ข้อควรรู้

- ลืม PIN: รันฟังก์ชัน `resetPin` ใน Apps Script
- ใส่ PIN ผิด 5 ครั้ง ระบบพักการเข้าใช้ 15 นาที
- แก้ `Code.gs` แล้วต้องกด **Deploy > Manage deployments > Edit > New version** โค้ดใหม่จึงจะมีผล
- ระบบไม่ได้ตรวจสลิปกับธนาคาร ต้องเช็กยอดเงินเข้าจริงก่อนเปลี่ยนสถานะเป็นชำระเงินแล้ว
- ไฟล์สำรอง JSON ไม่รวมรูปสลิป รูปสลิปอยู่ใน Google Drive โฟลเดอร์ U-FIT Files
- ไฟล์สำรอง JSON และ CSV มีข้อมูลส่วนตัวของลูกค้า ห้ามอัปโหลดขึ้น repository
