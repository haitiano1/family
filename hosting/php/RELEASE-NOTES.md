**Note trong Kho hiện ngay trong Family cần xử lý, cả khi Kho khóa:** dưới tên mỗi Family (ở mọi nhóm: hôm nay, quá hạn, đang hold, sắp đến hạn) giờ hiện **Note** của tài khoản Family trong Kho, tức cột NOTE ở Kho tài khoản (ví dụ «trial 11h54»). Không cần mở Kho mới xem được.

- Nếu Family có cả Ghi chú riêng (ví dụ «FAM GH 22h28»), ghi chú đó hiện tiếp sau Note, cùng một dòng. Rê chuột lên dòng để xem đủ cả hai.
- Chỉ để xem: sửa Note vẫn làm ở Kho tài khoản như trước, sửa xong Tổng quan hiện Note mới.
- **Sau khi cập nhật, mở Kho một lần** (nhập mật khẩu Kho) để Note đang có được chép ra. Từ đó Note hiện cả khi Kho khóa.
- Để đọc được khi Kho khóa, Note được lưu thêm một bản **không mã hóa**. Mật khẩu, 2FA và mail khôi phục vẫn chỉ lưu dạng mã hóa; phần «2FA: …» và «Khôi phục: …» mà Đưa về Kho ghi vào Note (khi khóa 2FA hoặc mail khôi phục không đọc được) cũng không hiện ở Tổng quan. Ô Note trong Kho có dòng nhắc đừng ghi mật khẩu vào đó.
- File sao lưu không chứa bản Note không mã hóa; khôi phục xong, mở Kho một lần là Note hiện lại.

Dùng Cập nhật một chạm. Web tự thêm bảng `vault_notes` khi mở lần đầu sau cập nhật; dữ liệu cũ giữ nguyên.
