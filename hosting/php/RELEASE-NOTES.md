**Nháp trial: luồng Lưu trữ cho mail chủ cũ.**

- Nháp trial có thêm luồng cố định **Lưu trữ**, cạnh Bên tôi và Làm cho người khác. Luồng này không xóa được.
- Mỗi lần **Đổi Family** ở Family cần xử lý (gõ mail mới hay lấy từ Nháp trial), **mail chủ cũ** tự vào Lưu trữ cùng mật khẩu, 2FA, mail khôi phục và Note đang có trong Kho. Ghi chú của dòng ghi rõ Family nào, đổi sang mail nào, lúc mấy giờ.
- **Gia hạn** thì không có gì vào Lưu trữ.
- Bảng Lưu trữ giống Bên tôi (mã 2FA chạy, ✓ ✗, ghi chú, sửa, xóa), thêm cột **HẾT HẠN**: «Còn 45 ngày», mỗi ngày giảm 1. Còn từ 14 ngày trở xuống thì chữ màu vàng, từ 3 ngày trở xuống thì màu đỏ. Hết 45 ngày, dòng tự mất hẳn.
- Nút **Khôi phục** đưa mail về cuối Bên tôi (trạng thái Chưa làm, giữ ghi chú) để dùng lại.
- Một mail vào Lưu trữ lần nữa thì dòng cũ được thay mới và đếm lại 45 ngày.
- Để lưu được mật khẩu và 2FA, **Đổi Family cần mở Kho**: hộp thoại có sẵn ô mật khẩu Kho, mở ngay tại đó rồi bấm Đổi Family. Chưa từng tạo Kho thì vẫn đổi như cũ.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.
