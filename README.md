# Khai báo lưu trú

Trang web đọc mã QR trên thẻ CCCD ngay trong trình duyệt và xuất danh sách khai báo lưu trú ra file Excel đúng mẫu.
Ảnh và thông tin khách không được gửi đi đâu.

- Trang web: thư mục `web/`, được đưa lên nhánh `gh-pages`.
- Cài lên iPhone: mở trang bằng Safari, bấm Chia sẻ, chọn Thêm vào MH chính. Cần có mạng khi mở app.
- Chạy kiểm tra: `npm install` rồi `npm test`.
- Mục Google Sheet ẩn đi khi đã kết nối, chỉ hiện khi có khách chưa gửi được. Mở lại: thêm `?caidat` vào cuối đường dẫn trang.
- Trước khi đưa trang lên: `npm run stamp`, để trình duyệt không dùng lại file cũ.
- Cập nhật thư viện và file mẫu: `node build-vendor.mjs`.
- Cập nhật bảng xã cũ → xã mới (`web/wards.js`): `node build-wards.mjs`. Nguồn: [vietnamadminunits](https://github.com/tranngocminhhieu/vietnamadminunits) (MIT) và [Dorabot](https://dorabot.io/dia-chi/sap-nhap/), chép từ nghị quyết của Ủy ban Thường vụ Quốc hội (CC BY 4.0).

**Không đưa ảnh giấy tờ hay file có thông tin khách vào repo này.**
