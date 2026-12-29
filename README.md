# Doe Quote Cloud v2.4

Phiên bản web nhiều thiết bị của Doe Quote: đăng nhập từ máy tính / điện thoại, dữ liệu đồng bộ giữa các thiết bị,
có app quản trị tổng và app cửa hàng.

> **Lưu ý quan trọng:** gói này chứa mã máy chủ + giao diện nhưng **không tự có hosting**. Cài trên máy tính của bạn
> thì chỉ chạy được trên máy đó (và các máy cùng mạng Wi-Fi). Muốn đăng nhập từ bất kỳ đâu qua Internet thì phải chạy gói này
> trên một máy chủ luôn bật, có tên miền + HTTPS (xem mục “Đưa lên mạng” bên dưới).

> **Muốn đưa lên mạng nhanh nhất:** làm theo `HUONG-DAN-DANG-LEN-MANG.md` (Railway, không cần biết lập trình).

## Hệ thống gồm 3 vai trò

| Vai trò | Địa chỉ | Làm được gì |
|---|---|---|
| **Quản trị** | `/admin.html` | Tạo / sửa / khóa / xóa cửa hàng, đặt lại mật khẩu chủ cửa hàng, **thống kê tổng** (lọc theo cửa hàng, BG/DH, thời gian, xuất CSV) |
| **Chủ cửa hàng** | `/` | Toàn bộ chức năng báo giá + **quản lý tài khoản nhân viên** (thêm, sửa tên, đặt lại mật khẩu, khóa, xóa) + Cài đặt thương hiệu + Sao lưu/Phục hồi |
| **Nhân viên** | `/` | Lập báo giá, xác nhận đơn, khách hàng, danh mục, thống kê của cửa hàng. Không vào được Cài đặt và Nhân viên |

Mỗi cửa hàng có dữ liệu riêng (khách hàng, danh mục, báo giá, thương hiệu). Quản trị chỉ xem số liệu tổng hợp, không mở phiếu chi tiết.

## Trang giới thiệu và danh sách chờ

Trang giới thiệu ở `/gioi-thieu`. Email đăng ký được lưu vào PostgreSQL, bảng `waitlist_signups`. Cần đặt biến
`DATABASE_URL` (trên Railway: `${{Postgres.DATABASE_URL}}`); nếu thiếu, form báo lỗi còn ứng dụng vẫn chạy bình thường.

## Chạy thử trên máy

Cần Node.js 18 trở lên.

```
npm install
npm start
```

Mở http://localhost:3000 (app cửa hàng) hoặc http://localhost:3000/admin.html (quản trị).

Lần đầu chạy, hệ thống tạo tài khoản quản trị **admin / admin123** và bắt buộc đổi mật khẩu khi đăng nhập.
Có thể đặt sẵn bằng biến môi trường `ADMIN_USER`, `ADMIN_PASS` (xem `.env.example`).

Quy trình dùng: Quản trị tạo cửa hàng (kèm tài khoản chủ) → chủ cửa hàng đăng nhập, đổi mật khẩu, tạo nhân viên →
nhân viên đăng nhập trên thiết bị của mình. Tài khoản mới / vừa được đặt lại mật khẩu đều phải đổi mật khẩu ở lần đăng nhập đầu.

## Đưa lên mạng để dùng nhiều thiết bị

Cần một máy chủ chạy Node.js liên tục và **có HTTPS** (bắt buộc để cài app trên điện thoại và để cookie đăng nhập an toàn).

**Cách 1 – VPS (khuyến nghị):**
1. Cài Node 18+, chép thư mục này lên máy chủ, chạy `npm install --omit=dev`.
2. Chạy bằng pm2: `pm2 start server.js --name doe-quote` và `pm2 save`.
3. Dùng Nginx hoặc Caddy làm reverse proxy tới cổng 3000 và cấp HTTPS (Let's Encrypt).
   Với Nginx nhớ thêm `proxy_set_header X-Forwarded-Proto $scheme;`.

**Cách 2 – Docker:** `docker build -t doe-quote .` rồi `docker run -d -p 3000:3000 -v doe-data:/data doe-quote`.

**Cách 3 – Railway / Render / Fly.io:** dùng Dockerfile có sẵn. **Bắt buộc gắn ổ đĩa bền vững (persistent volume) vào `/data`**
(hoặc đặt `DATA_DIR` trỏ tới ổ đó). Nếu không, dữ liệu sẽ mất mỗi lần máy chủ khởi động lại.

Dữ liệu nằm trong `DATA_DIR/db.json`. Hệ thống tự sao lưu mỗi ngày vào `DATA_DIR/backups/` (giữ 30 bản gần nhất).
Nên sao chép thư mục này ra nơi khác định kỳ.

## Cài như app trên điện thoại / máy tính

- **Android / Chrome, Edge (máy tính):** mở trang → menu → *Cài đặt ứng dụng / Thêm vào màn hình chính*.
- **iPhone / Safari:** nút Chia sẻ → *Thêm vào MH chính*.
- Cửa hàng và quản trị là 2 app riêng (2 biểu tượng): `/` và `/admin.html`.

## Chuyển dữ liệu từ bản cũ (file HTML trên máy)

1. Ở bản cũ: *Cài đặt & dữ liệu → Sao lưu* để tải file JSON.
2. Ở bản mới, đăng nhập bằng **tài khoản chủ cửa hàng**: *Cài đặt & dữ liệu → Phục hồi* và chọn file đó.
   Dữ liệu được đẩy lên máy chủ và mọi thiết bị khác sẽ thấy.

Lưu ý: Phục hồi sẽ **thay thế** toàn bộ dữ liệu của cửa hàng đó.

## In phiếu: A4 (PDF) và K80

Trong màn hình lập phiếu bấm **Lưu & in phiếu (A4 / K80)** để mở khung xem trước, chọn khổ rồi bấm **In / Lưu PDF**:

- **A4 · PDF:** phiếu đầy đủ có logo, màu thương hiệu và khung lưu ý. Ở hộp thoại in chọn *Lưu dưới dạng PDF* để ra file PDF.
- **K80 · 80mm:** phiếu dạng bill cho máy in nhiệt K80, in đen trắng (logo tự chuyển đen trắng), gồm tên cửa hàng, số phiếu, ngày lập phiếu,
  thời gian trả, khách hàng, từng hạng mục, tổng tiền. Có ô chọn **In lưu ý cuối phiếu** (mặc định tắt để tiết kiệm giấy).
  Khi in: chọn đúng máy in K80, khổ giấy 80mm, lề *Không (None)*.
- Lựa chọn khổ giấy được nhớ theo từng thiết bị.

## QR thanh toán trên phiếu

Vào **Cài đặt & dữ liệu → Thanh toán QR trên phiếu** (chỉ chủ cửa hàng):

- **QR tự tạo theo từng phiếu (khuyên dùng):** chọn ngân hàng, nhập số tài khoản, tên chủ tài khoản. Mỗi phiếu tự có mã QR chuẩn VietQR/NAPAS
  chứa sẵn **số tài khoản, số tiền (bằng tổng phiếu) và nội dung (số phiếu)**. Khách quét bằng app ngân hàng là số tiền và nội dung tự điền.
  Có ô *Mẫu xem trước* để quét thử, và ô *Nội dung chuyển khoản* (ví dụ `TT {so}`, tối đa 25 ký tự không dấu).
- **Ảnh QR tải lên:** dùng khi bạn chỉ có ảnh QR từ ví/app (MoMo, ZaloPay...). Ảnh QR tĩnh không thể chứa số tiền của từng phiếu,
  nên khách phải tự nhập số tiền; phiếu sẽ in rõ số tiền cần chuyển.
- Khối QR nằm cạnh *Hiệu lực / Ghi chú* trên phiếu A4 và giữa phiếu K80 (đen trắng). Trong khung xem trước có ô **In mã QR thanh toán** để bật/tắt từng lần in.
- Nếu ngân hàng không có trong danh sách, chọn *Ngân hàng khác* và nhập mã BIN 6 số.
- Phiếu đã in là QR theo số tiền tại thời điểm in; nếu sửa phiếu thì in lại để có QR mới.
- Nên tự quét thử một phiếu bằng app ngân hàng của bạn trước khi dùng thật.

## Quên mật khẩu

- Ở màn hình đăng nhập bấm **Quên mật khẩu?**, nhập tên đăng nhập. Yêu cầu được gửi tới người quản lý trực tiếp:
  **nhân viên → chủ cửa hàng**, **chủ cửa hàng → quản trị**.
- Người quản lý thấy huy hiệu cam trên mục *Nhân viên* (hoặc *Cửa hàng* ở app quản trị) và nhãn “Xin đặt lại MK”,
  bấm *Đặt lại MK* để cấp mật khẩu tạm. Người dùng sẽ phải đổi mật khẩu ở lần đăng nhập kế tiếp.
- Hệ thống luôn trả lời giống nhau dù tên đăng nhập có tồn tại hay không (không lộ tài khoản).
- **Đặt lại mật khẩu quản trị** (không có ai cấp trên): dừng máy chủ, chạy lại với
  `RESET_USER=admin RESET_PASS=MatKhauTam123 npm start`, đăng nhập rồi đổi mật khẩu; sau đó khởi động lại **không** kèm 2 biến này.

## Cách đồng bộ hoạt động

- Mỗi thay đổi được gửi lên máy chủ sau khoảng 0,3 giây; mỗi thiết bị kiểm tra thay đổi mới khoảng 5 giây một lần
  (và ngay khi mở lại ứng dụng). Góc dưới thanh bên hiển thị trạng thái *Đã đồng bộ / Đang lưu / Mất kết nối*.
- Đồng bộ theo từng bản ghi (từng phiếu, từng khách hàng). Hai người sửa **cùng một phiếu** cùng lúc thì bản lưu sau thắng.
- Hai người cùng tạo phiếu một lúc bị trùng số (ví dụ cùng BG-00005): máy chủ tự đổi số của phiếu đến sau.
  Khi bấm *Lưu và in* hoặc *Xác nhận đơn*, hệ thống đợi máy chủ xác nhận số rồi mới in.
- Khi mất mạng, thay đổi chưa gửi được giữ trong trang đang mở và tự gửi lại khi có mạng.
  **Đừng đóng trình duyệt khi còn báo “Mất kết nối”** vì dữ liệu chưa gửi sẽ mất.
- Mỗi phiếu ghi lại **người lập** (hiện ở cột *Người lập* trong danh sách báo giá).

## Bảo mật

- Mật khẩu được băm bằng scrypt; phiên đăng nhập dùng cookie HttpOnly, hết hạn sau 60 ngày không dùng.
- Khóa nhân viên hoặc khóa cửa hàng sẽ đăng xuất các thiết bị đó ngay. Đổi mật khẩu sẽ đăng xuất các thiết bị khác.
- Đăng nhập sai 8 lần sẽ bị chặn 15 phút.

## Giới hạn hiện tại

- Dữ liệu lưu trong một file JSON trên máy chủ: phù hợp vài chục cửa hàng, vài chục nghìn phiếu. Quy mô lớn hơn nên chuyển sang cơ sở dữ liệu (PostgreSQL / SQLite).
- Cần có mạng để đăng nhập và đồng bộ; giao diện được lưu đệm để mở nhanh nhưng chưa làm việc ngoại tuyến hoàn toàn.
- Quên mật khẩu: nhân viên nhờ chủ cửa hàng đặt lại; chủ cửa hàng nhờ quản trị đặt lại.
