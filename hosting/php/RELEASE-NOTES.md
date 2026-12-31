**Tìm kiếm nâng cao: báo cáo gọn hơn, Lịch sử báo cáo.**

- Báo cáo bỏ số thứ tự trước mỗi mail; «Xong» đổi thành **Tổng số … mail** (số mail ✓). Nếu có mail lỗi, chưa làm hoặc không thấy thì ghi riêng ở dòng «Ngoài ra».
- **🕘 Lịch sử báo cáo** (cạnh nút Tìm kiếm): mỗi lần Tải báo cáo, file được lưu lại đúng như lúc tải. Xem nội dung, tải lại, copy, xóa từng báo cáo hoặc xóa tất cả (bấm hai lần để xóa). Giữ tối đa 100 bản gần nhất.
- Lịch sử được mã hóa trong Kho cùng Nháp trial: máy tính và điện thoại thấy giống nhau, có trong file sao lưu. Báo cáo tải trước bản này không có trong lịch sử.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Tìm kiếm nâng cao: xem toàn màn hình, sắp xếp theo ngày trial, tải báo cáo gửi đối tác.**

- Nút **Toàn màn hình** ở góc phải trên bảng kết quả: chỉ còn kết quả tìm kiếm trên màn hình. Bấm lại hoặc bấm Esc để thoát.
- **Sắp xếp**: thứ tự đã dán, ngày trial cũ → mới, mới → cũ (bấm vào tiêu đề cột TRIAL cũng được). Mail không có ngày trial luôn nằm cuối.
- **Ngày trial**: chỉ xem một ngày (kèm số lượng từng ngày), hoặc các mail không có ngày trial. Các nút Copy và báo cáo theo đúng thứ tự và ngày đang chọn.
- **⬇ Tải báo cáo**: file .txt gồm tổng số, số Xong / Lỗi / Chưa làm / Không thấy, số mail xong theo từng ngày trial và danh sách Gmail theo kết quả. **Không có mật khẩu, khóa 2FA, mail khôi phục, ghi chú hay tên luồng.** Mail có ở nhiều nơi chỉ tính một lần, theo lần ✓ / ✗ gần nhất.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Sao lưu tự động qua Telegram · Dọn thống kê cũ ở Nháp trial · Đồng bộ nhẹ hơn.**

Sao lưu tự động qua Telegram:
- **Sao lưu / Chuyển dữ liệu → Cài sao lưu tự động**: bật, chọn giờ, đặt **Mật khẩu sao lưu** (ít nhất 8 ký tự). Mỗi ngày, sau giờ đã chọn (giờ Việt Nam), web gửi **1 file sao lưu** (đủ dữ liệu như nút Tải file sao lưu) về đúng Telegram của Thông báo Telegram. Có nút **Gửi ngay 1 bản** để thử.
- File được **mã hóa** (AES-256-GCM, khóa lấy từ mật khẩu sao lưu): ai cầm file mà không có mật khẩu thì không mở được. Máy chủ chỉ giữ khóa đã tính từ mật khẩu, không giữ mật khẩu. **Quên mật khẩu sao lưu là không mở được các file đã gửi**: ghi lại ở chỗ an toàn ngoài Telegram.
- Hộp sao lưu hiện lần gửi gần nhất, dung lượng, và lỗi nếu lần gửi hỏng (tự thử lại sau 30 phút).
- **Khôi phục**: chọn file `.enc.json` tải từ Telegram, nhập mật khẩu sao lưu vào ô mới. Sai mật khẩu thì báo, không khôi phục gì.
- Bản hosting: gửi khi có người mở web sau giờ đã chọn (trang quản lý đang mở cũng tính), người mở không phải chờ. Muốn đúng giờ kể cả khi không ai mở web: thêm Cron chạy mỗi giờ `php …/family-private/cron.php` (đường dẫn hiện trong hộp cài đặt). Bản máy tính/Node tự kiểm tra mỗi 5 phút.

Nháp trial: giới hạn dòng và Dọn thống kê cũ:
- Mỗi luồng giữ tối đa **3.000 dòng, tính cả dòng chỉ còn ở Thống kê**. Thống kê theo ngày giờ hiện «Luồng đang giữ X/3.000 dòng».
- Từ 80% hiện thông báo vàng «Luồng sắp đầy» ngay trên bảng; đầy thì đỏ «Luồng đã đầy» (mail dán thêm sẽ bị bỏ qua).
- Nút **🧹 Dọn thống kê cũ**: chọn giữ lại 7 / 14 / 30 / 60 / 90 ngày gần nhất, xem trước sẽ dọn bao nhiêu dòng. Chỉ dọn dòng ✓/✗ **đã rời bảng** (dòng còn trong bảng không đụng tới). Bấm **Tải file và dọn**: web tải file .txt đủ thông tin các dòng đó (Gmail, mật khẩu, mail khôi phục, 2FA, trạng thái, ngày, ghi chú) rồi xóa hẳn khỏi luồng. Không đưa vào Mail trial lưu trữ để khỏi đẩy mất mail lưu trữ cũ. Log ghi một dòng gọn; lỡ tay thì bấm ↶ Hoàn tác khi trang còn mở.

Đồng bộ nhẹ hơn:
- Trang quản lý vẫn hỏi dữ liệu mỗi 10 giây, nhưng khi không có gì thay đổi máy chủ chỉ trả lời «không đổi» (không tải lại toàn bộ dữ liệu, không vẽ lại trang). Tab đang ẩn thì tạm dừng, mở lại là cập nhật ngay. Đỡ tốn 4G và pin điện thoại.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Sửa: Toàn màn hình ngang trên điện thoại hiện không đủ bảng.**

- Lỗi: bấm Toàn màn hình trên điện thoại, bảng ngang bị hỏng — cột #, Mật khẩu… co lại gần như mất, cột Gmail đè lên cột bên cạnh, hàng công cụ (lọc, tìm…) bị ép mất ở bảng dài.
- Nguyên nhân: độ rộng cột được đo lúc bảng còn ở dạng thẻ (đầu bảng đang ẩn, đo ra 0) hoặc lúc khung đang xoay (đo nhầm chiều cao thành chiều rộng).
- Đã sửa: vào / ra Toàn màn hình thì bảng được vẽ lại và đo đúng; khi khung xoay, mọi phép đo (độ rộng cột, kéo đổi độ rộng, kéo chọn nhiều dòng, kéo di chuyển dòng, cuộn tới dòng đang chọn / mốc) đều tính theo chiều của bảng. Hàng công cụ luôn giữ chiều cao. Vẫn đứng ở đúng dòng đang xem khi chuyển qua lại.
- Bảng ngang giống máy tính: cột # và Gmail đứng yên, vuốt ngang để xem các cột còn lại.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Nháp trial: Toàn màn hình trên điện thoại hiện xoay ngang, giống máy tính.**

- Trên điện thoại, bấm nút **Toàn màn hình** ở Nháp trial: bảng hiện **như trên máy tính** (đủ cột Gmail, mật khẩu, mail khôi phục, khóa 2FA, mã 2FA, Xong/Lỗi, TRIAL, ghi chú…) thay cho dạng thẻ, và **xoay ngang**.
- Android (Chrome): màn hình tự xoay ngang thật. iPhone, hoặc máy đang khóa xoay dọc: khung bảng được xoay 90°, chỉ cần nghiêng điện thoại sang ngang để xem. Nếu tự xoay điện thoại sang ngang thì bảng cũng hiện bình thường.
- Ở chế độ này chỉ giữ bảng và một hàng công cụ (lọc, tìm, ↶ ↷, Log…; dài thì vuốt ngang); khay Dán danh sách, Tìm kiếm nâng cao và Thống kê tạm ẩn. Thông báo cũng xoay theo bảng.
- Bấm lại nút Toàn màn hình để về dạng thẻ như cũ. Máy tính, máy tính bảng không đổi.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Tìm kiếm nâng cao: đếm số mail khi dán.**

- Dán hoặc gõ vào ô Tìm kiếm nâng cao là thấy ngay số lượng, ví dụ «12 mail», cạnh nút Tìm kiếm. Mỗi dòng có chữ tính là 1 mail, dòng trống không tính.
- Chữ đang gõ được giữ lại cả khi chưa bấm Tìm kiếm (bảng làm mới từ máy khác cũng không mất).

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Nháp trial: Tìm kiếm nâng cao.**

- Ngay trên **Thống kê theo ngày** có khay thu gọn **🔍 Tìm kiếm nâng cao** (đóng sẵn, bấm mới mở, giống khay Dán danh sách). Dán danh sách Gmail (mỗi dòng một mail, dán nguyên dòng tài khoản cũng được, tối đa 500), bấm **Tìm kiếm** hoặc Ctrl + Enter. Kết quả hiện ngay bên dưới, trong khay.
- Tìm cùng lúc trong **mọi luồng** (cả dòng đang trong bảng lẫn dòng chỉ còn ở Thống kê) và **Mail trial lưu trữ**. Không phân biệt chữ hoa, chữ thường.
- Kết quả hiện thành **bảng giống bảng Nháp trial**, theo đúng thứ tự đã dán: Gmail, mật khẩu, mail khôi phục, khóa 2FA, **mã 2FA chạy theo thời gian thực**, thông tin thêm, Xong / Lỗi, ngày TRIAL, ghi chú, Ở ĐÂU (luồng nào, «· Thống kê» nếu chỉ còn ở thống kê, «Lưu trữ», «Đã vào Kho»). Dòng ✓ nền xanh, ✗ nền đỏ như bảng chính; mail không thấy là dòng đỏ «Không thấy trong Nháp trial». Bấm ô nào là copy ô đó; bấm tên luồng để mở luồng.
- Đầu kết quả: «Tìm N mail: thấy X · không thấy Y», nút **Copy cả dòng** (mỗi mail một dòng, cách bằng tab, dán Google Sheets đúng cột), **Copy Gmail thấy**, **Copy Gmail không thấy**. Trên điện thoại bảng vuốt ngang, cột Gmail đứng yên.
- Danh sách đã dán và kết quả được giữ lại khi thu khay hoặc chuyển luồng (tới khi tải lại trang); bấm **Xóa** để làm trống.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Nháp trial: cột TRIAL (ngày ✓).**

- Bảng Nháp trial có thêm cột **TRIAL** ngay sau Xong/Lỗi, hiện ngày bạn bấm ✓ (ví dụ «23/12»). Dòng chưa ✓ hoặc ✗ thì để trống; bỏ ✓ thì ngày mất.
- Cột này **chỉ để xem**: bấm vào không copy, và mọi kiểu copy (bấm ô, phím C, Ctrl+C dòng đã chọn, Copy cả dòng, Copy Gmail, thống kê theo ngày, mốc) vẫn chép đúng như cũ, không dính ngày.
- Cột kéo rộng / hẹp được như các cột khác. Trên điện thoại, ngày hiện thành nhãn «Trial 23/12» dưới nút ✓.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Nháp trial — Mốc: Copy cả dòng / Copy Gmail.**

- Dòng mốc có thêm 2 nút cạnh bộ đếm: **Copy cả dòng** và **Copy Gmail**.
- Hai nút lấy đúng các mail **✓ kể từ mốc** (từ mốc đó xuống mốc kế tiếp hoặc cuối bảng), giống số trong bộ đếm. Copy cả dòng chép đủ cột (mail, mật khẩu, khóa 2FA… cách nhau bằng tab, dán vào Google Sheet đúng ô), Copy Gmail chỉ chép tên mail, mỗi mail một dòng.
- Chưa có mail ✓ nào kể từ mốc thì web báo, không chép gì.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Kho tài khoản trên điện thoại: bảng gọn, chạm để xem đủ.**

- Trên điện thoại, Kho không còn hiện thẻ to cho từng Family. Thay vào đó là **bảng gọn** kiểu Google Sheet, mỗi Family một dòng: **#**, **Ngày trial**, **tên Family**, **Mail**, và **Note** (nếu có) ngay dưới mail. Family đang lỗi có vạch cam bên trái và nhãn «lỗi».
- **Chạm vào một dòng** để mở **popup đủ thông tin**: mật khẩu, mã 2FA (đếm giây), khóa 2FA, mail khôi phục, note, nút Sửa / Xóa, link Family. Chạm vào ô nào trong popup là copy như trước.
- Đóng popup bằng nút ×, chạm ra ngoài hoặc phím Esc. Kho tự khóa thì popup cũng đóng.
- Máy tính không đổi (vẫn bảng đầy đủ). Mục «Thông tin chưa ghép Family» vẫn dạng thẻ để chọn và xóa.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Sửa lỗi: mốc ghim trên điện thoại.**

- Trên điện thoại, mốc gần nhất khi ghim lên trên bị cắt mất phần dưới (bộ đếm, Làm mờ phía trên, Bỏ mốc) và đè lên thẻ tài khoản, vì ô mốc bị giữ cao 42px như dòng bảng.
- Giờ mốc ghim hiện đủ cả tên, bộ đếm và nút; thẻ bên dưới cuộn ngay dưới mốc.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Thao tác dễ hơn.**

- **Công tắc gạt** thay checkbox cho các tuỳ chọn bật/tắt: Bảo lưu hạn, Tự cập nhật ngày khi gia hạn, Không lưu data (thêm luồng), Làm mờ phía trên (mốc), Tùy chỉnh cột và các tuỳ chọn khi nhập Sheet ở Kho. Nhìn là biết đang bật hay tắt. Ô chọn dòng (chọn khách, chọn tài khoản) vẫn là checkbox.
- **Nút Lưu đang xử lý**: khi bấm Lưu / Khôi phục / Đã fix…, nút hiện vòng xoay và chữ «Đang lưu…» cho tới khi xong, tránh bấm lại hai lần khi mạng chậm.
- **«✓ Đã copy» ngay tại ô**: copy xong, ô vừa bấm hiện nhãn xanh «✓ Đã copy» khoảng 1 giây (chỉ hiện khi copy thật sự thành công).
- **Điện thoại**: checkbox chọn dòng ở Nháp trial, Kho, Chuyển Family, Bù ngày to hơn (22px) để khỏi bấm trượt.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Bỏ Đăng nhập nhanh.**

- **Kho tài khoản**: bỏ nút «1/3 · mail» (Đăng nhập nhanh) cạnh mail Family, cả trên máy tính và điện thoại.
- **Nháp trial**: bỏ thanh gạt Đăng nhập nhanh và các nút đi kèm trên từng dòng (↻ copy lần lượt mail → mật khẩu → 2FA, và nút Tạch).
- Copy từng ô (bấm vào ô hoặc khoảng trống trong ô) vẫn như cũ.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Nháp trial: ghim mốc gần nhất khi cuộn.**

- Khi cuộn bảng xuống qua mốc **gần nhất** (mốc thấp nhất trong bảng), dòng mốc đó cùng bộ đếm «N mail ✓ kể từ mốc» được **ghim ngay dưới tiêu đề cột**, không trôi đi.
- Chỉ mốc gần nhất được ghim; các mốc cũ hơn vẫn nằm yên trong bảng. Cuộn lên trên mốc thì mốc trở về chỗ cũ.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Sửa lỗi: bộ đếm Mốc cập nhật ngay khi ✓.**

- Trước đây bộ đếm «N mail ✓ kể từ mốc» chỉ đổi khi bảng vẽ lại (ví dụ bật/tắt Làm mờ phía trên), vì bấm ✓ chỉ vẽ lại đúng dòng đó.
- Giờ mỗi lần ✓, bỏ ✓ hay ✗, bộ đếm của mọi mốc đổi ngay.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Nháp trial — Sửa dòng: Xem thay đổi 2FA.**

- Sau khi bạn lưu Khóa 2FA mới cho một tài khoản, lần mở **Sửa dòng** sau sẽ có dòng dưới ô Khóa 2FA: **«Sửa 2FA 25 phút trước · Xem thay đổi»** (dưới 1 tiếng tính theo phút, sau đó theo tiếng).
- Qua **48 giờ** thì chỉ còn chữ **Xem thay đổi**.
- Bấm **Xem thay đổi** để thấy từng lần đổi, mới nhất trước, giống trong Log: 2FA cũ gạch đỏ → 2FA mới màu xanh, kèm giờ. Nút **Dùng 2FA cũ** đưa khóa cũ vào ô (bấm ↶ để bỏ, chỉ lưu khi bấm Lưu dòng).
- Dữ liệu lấy từ Log của Nháp trial; luồng bật «Không lưu data» thì không có lịch sử này.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Nháp trial — Sửa dòng: Dán, Reset 2FA, hoàn tác.**

- Cạnh nhãn **Khóa 2FA** trong hộp Sửa dòng có 3 nút:
  - **📋 Dán**: dán khóa 2FA bạn vừa copy vào ô (lấy dòng đầu của nội dung đã copy). Nếu trình duyệt không cho đọc bộ nhớ tạm, web chọn sẵn ô để bạn bấm Ctrl+V.
  - **Reset 2FA**: xóa trắng ô Khóa 2FA.
  - **↶ / ↷**: hoàn tác và làm lại trong hộp thoại. Lỡ bấm Reset hay dán nhầm thì bấm ↶ là có lại 2FA cũ.
- Chỉ khi bấm **Lưu dòng** thì thay đổi mới được lưu; bấm Hủy thì dòng giữ nguyên.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Tag Chưa vào cạnh tên khách.**

- Khách có trạng thái **Đã mời, chưa vào** hiện tag nhỏ màu vàng **Chưa vào** ngay cạnh tên, ở mọi bảng khách (trang Family, Khách hàng…).
- Khi bạn đổi trạng thái sang Đã vào, tag tự mất.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Nháp trial: × xóa nhanh ghi chú, tự ghi giờ ✓.**

- Ô ghi chú có nút **×** ở bên phải khi đang có chữ: bấm là xóa trắng ghi chú dòng đó.
- Ở luồng **Bên tôi**, bấm ✓ một dòng **chưa có ghi chú** thì web tự ghi giờ lúc ✓, ví dụ «13h50». Ghi chú vẫn sửa được như thường.
- Dòng đã có ghi chú thì ✓ không đổi ghi chú. Bỏ ✓ mà ghi chú vẫn đúng là giờ tự ghi thì web xóa giờ đó đi.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Nháp trial — Mốc: sửa tên, bộ đếm, tùy chọn làm mờ.**

- Bấm **✎** cạnh tên mốc để đổi tên (ví dụ «Gửi khách Lan»), Enter để lưu, Esc để thôi. Xóa trắng thì về «Đã làm đến đây».
- Mỗi mốc có **bộ đếm**: «N mail ✓ kể từ mốc», kèm số ✗ và tổng số dòng, tính từ mốc đó xuống mốc kế tiếp (hoặc cuối bảng). Đếm tự cập nhật khi bạn ✓ / ✗.
- Ô **Làm mờ phía trên** trên dòng mốc: bỏ tick thì các dòng phía trên mốc không bị làm mờ nữa. Lựa chọn lưu theo từng luồng.
- Kéo thả, xóa dòng có mốc vẫn giữ mốc như cũ, kèm cả tên mốc.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Khôi phục khách bảo lưu: điền sẵn ngày.**

- Bấm Khôi phục một khách đang bảo lưu: **Ngày mua** điền sẵn hôm nay, **Ngày hết hạn** điền sẵn hôm nay + số ngày bảo lưu. Cả hai sửa được.
- Nút cạnh dòng «Bảo lưu N ngày» hiện «↶ Bỏ cộng» (hạn đã gồm số ngày bảo lưu). Nếu bạn gõ hạn mới (ví dụ gói 1 tháng mới), nút trở về **+ Cộng vào** để cộng thêm số ngày bảo lưu khi muốn.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Bảo lưu hạn.**

- Hộp **Sửa khách** có thêm mục **Bảo lưu hạn** ngay dưới Ngày mua / Ngày hết hạn. Tick vào thì hiện **Ngày bảo lưu** (mặc định hôm nay, sửa được) và dòng tính sẵn **còn bao nhiêu ngày** tới hạn.
- Lưu xong, khách **rời Family** (trống 1 slot) và nằm trong **Khách lưu trữ** với nhãn «❄ Bảo lưu · giữ N ngày». Số ngày này giữ nguyên, không giảm theo ngày.
- Khi khách dùng lại: vào Khách lưu trữ, bấm **Khôi phục**. Hộp «Bỏ bảo lưu · khôi phục khách» cho nhập **Ngày mua** và **Ngày hết hạn** mới, kèm dòng «Bảo lưu N ngày, cộng vào?»: ô số ngày sửa được; bấm **+ Cộng vào** thì cộng số ngày đó vào Ngày hết hạn (bấm lại để bỏ cộng). Không bấm thì giữ đúng hạn bạn nhập.
- Khôi phục (mọi khách lưu trữ) giờ có **ô tìm Family** và danh sách Family kèm số slot đã dùng; Family đủ 5 khách không chọn được.
- Bảo lưu và khôi phục được ghi vào Nhật ký và hoàn tác được.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Bỏ chế độ tối.**

- Web quản lý và trang nhập mật khẩu luôn dùng **nền sáng**, cả ban đêm.
- Không còn công tắc **Tối** trên thanh trên cùng; trên điện thoại, nút Tiện ích dời vào chỗ đó.
- Trang tra cứu của khách không đổi (vốn luôn nền sáng).

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Hoàn tác trong Nhật ký.**

- Các thao tác thường có nút **↶ Hoàn tác** cạnh «Xem chi tiết» trong Nhật ký: thêm, sửa, xóa khách; sửa thanh toán; gia hạn, sửa/xóa lượt gia hạn và mua mới; chuyển Family; sửa Family (cả **Bù ngày**); thêm, sửa, xóa lỗi; khôi phục hồ sơ lưu trữ.
- Bấm Hoàn tác thì web hỏi lại, rồi đưa đúng các dòng của thao tác đó về như trước. Lần hoàn tác cũng được ghi vào Nhật ký; mục cũ hiện «Đã hoàn tác».
- An toàn: chỉ hoàn tác được trong **7 ngày**, và chỉ khi các dòng đó **chưa bị sửa tiếp** sau thao tác. Ví dụ bù 5 ngày rồi bù thêm 2 ngày thì phải hoàn tác lần bù 2 ngày trước. Nếu có gì không khớp, web báo và không đổi gì.
- Không hoàn tác được các thao tác đụng tới Kho hoặc đổi mail chủ (Fix lỗi đổi sang Gmail chủ mới, đổi email quản lý), lưu trữ/xóa Family, nhập Sheet/CSV, Đưa về Kho. Những mục này không có nút.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Nhật ký gọn, dễ đọc.**

- Cột Nội dung của Nhật ký giờ ghi mỗi thay đổi một dòng ngắn thay vì một chuỗi dài mail và tên ghép lại. Ví dụ:
  - Chuyển Family: «khách a@gmail.com: Family A → Family B».
  - Bù ngày, gia hạn: «khách a@gmail.com: chu kỳ 12/11/2026–12/12/2026 → 17/11/2026–17/12/2026».
  - Fix lỗi: «Lỗi a@gmail.com · Family A: Chờ fix → Đã fix, đổi sang b@gmail.com».
  - Sửa khách: «khách a@gmail.com: Ghi chú: — → khách quen».
  - Thêm khách, báo lỗi, lưu trữ Family… cũng một dòng.
- Tên Family (gạch chân chấm) bấm được: mở **thông tin Kho của Family đó** (cần mở Kho). Family đã lưu trữ thì chỉ hiện tên.
- Mỗi mục hiện tối đa 4 dòng; nhiều hơn thì có «+ N thay đổi khác», bấm **Xem chi tiết** để xem đủ như trước.
- Tìm kiếm vẫn tìm được theo mail và tên Family như cũ. Nhật ký cũ (trước khi có dữ liệu thay đổi) vẫn hiện như trước, bỏ chữ «Cá nhân:».

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Lấy từ Nháp trial: không còn hiện mail đã vào Kho.**

- Danh sách «Lấy từ Nháp trial» (Fix lỗi → Đổi sang Gmail chủ mới, và Family cần xử lý → Đổi Family) giờ bỏ mọi mail đã vào Kho: mail đã bấm Đưa về Kho, hoặc mail đang là chủ của bất kỳ Family nào (kể cả Family trống chưa có khách).
- Danh sách chỉ còn tài khoản ✓ ở luồng Bên tôi trong 31 ngày gần đây và chưa dùng đến.
- Nếu vẫn muốn lấy một mail đã ở Kho làm chủ mới, chọn «Không lấy, tự nhập mail chủ mới» rồi gõ mail đó: thông tin Kho của mail vẫn được dùng như trước.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Fix lỗi: ✎ sửa nội dung lỗi.**

- Mỗi thẻ lỗi có biểu tượng **✎** ngay cạnh nội dung lỗi (ví dụ «Bị quét»). Bấm vào để sửa nội dung lỗi và ghi chú trong một hộp nhỏ.
- Hộp này không đổi trạng thái lỗi (Chờ fix, Đang fix, Đã fix). Muốn đổi trạng thái hoặc xử lý thì vẫn dùng «Sửa lỗi» hay «Đã fix» như cũ.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Kho tài khoản: Copy mail.**

- Nút **Copy mail** cạnh «Tùy chỉnh cột» sao chép mọi mail Family đang hiện trong danh sách, mỗi mail một dòng, theo đúng thứ tự, để dán vào công cụ checklive.
- Nút theo tìm kiếm và bộ lọc: đang lọc «Fam đang lỗi» thì chỉ chép mail các Family đang lỗi; đang mở Kho của một Family thì chỉ chép mail Family đó.
- Thông tin chưa ghép Family không được chép.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Bấm khoảng trống trong ô cũng copy.**

- Ở Nháp trial, Kho tài khoản, Family lưu trữ và bảng khách, bấm vào chỗ trống bất kỳ trong ô (bên phải hay bên dưới chữ) cũng copy nội dung ô và highlight ô đó, như bấm vào chữ.
- Ô có nhiều dòng (tên, mail, liên hệ của khách): bấm vào dòng nào thì copy dòng đó.
- Nút, đường link, ô ghi chú và chữ đang bôi đen vẫn làm việc của nó. Ở chế độ quét chuột, kéo để chọn nhiều dòng vẫn không copy.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Highlight ô vừa copy trên toàn web.**

- Bấm vào ô nào để sao chép (mail, mật khẩu, khóa 2FA, mã 2FA, ngày trial… ở Nháp trial, Kho tài khoản, Family lưu trữ, bảng khách) thì **ô đó được tô vàng, viền cam** và **cả dòng in đậm**.
- Ở Nháp trial và Kho, dòng vẫn được đánh dấu như cũ (mail tô cam); giờ thêm ô vừa copy và chữ in đậm.
- Trong ô có nhiều dòng (tên, mail, liên hệ của khách) thì chỉ dòng vừa copy được tô.
- Highlight giữ đến lần copy tiếp theo, kể cả khi trang tự vẽ lại (mã 2FA đổi, đồng bộ). Các nút copy cả nhóm (Copy tất cả mail, Copy mail của cột) không đổi highlight.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Sửa Family: Bù ngày cho khách.**

- Hộp **Sửa Family** có thêm ô **Bù ngày cho khách** (0–365 ngày, mặc định 0 là không đổi).
- Nhập số ngày thì khách được chọn trong Family đó được cộng thêm số ngày vào cả **ngày mua** và **hạn dùng**. Ví dụ khách 12/11/2026–12/12/2026 cộng 5 ngày thành 17/11/2026–17/12/2026.
- Dưới ô là danh sách khách có hạn dùng, **mặc định tick tất cả**. Bỏ tick khách không cần bù, hoặc dùng «Chọn tất cả» để bật/tắt cả nhóm. Mỗi dòng hiện chu kỳ hiện tại → chu kỳ mới trước khi bấm Lưu.
- Nhập số ngày mà không chọn khách nào thì web báo lỗi, không lưu. Sau khi lưu, mỗi khách được bù có một dòng trong Nhật ký (hạn cũ → hạn mới).
- Mỗi lần lưu với số ngày khác 0 là cộng thêm một lần nữa; ô luôn về 0 khi mở lại.
- Lịch sử mua mới giữ nguyên ngày mua ban đầu; trang tra cứu của khách hiện hạn mới ngay.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Fix lỗi: Copy mail cả cột. Kho tự khóa sau 1 tiếng.**

- Mỗi cột Chờ fix, Đang fix, Đã fix có nút **Copy mail** cạnh tên cột. Nút này sao chép toàn bộ mail lỗi trong cột, mỗi mail một dòng, theo đúng thứ tự đang xếp. Mail trùng chỉ lấy một lần.
- Khi đang lọc hoặc tìm kiếm, nút chỉ chép các mail đang hiện trong cột.
- Cột trống thì không hiện nút.

**Kho tài khoản và Nháp trial tự khóa sau 1 tiếng** (trước là 30 phút), tính từ lúc nhập mật khẩu Kho.

- Luồng bật «Không khoá luồng» vẫn không tự khóa khi đang mở, như cũ.
- Nút **Khóa kho** vẫn khóa ngay khi bạn bấm.
- Phiên đang mở trước khi cập nhật vẫn khóa theo hạn 30 phút cũ; lần mở sau mới tính 1 tiếng.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Kho tài khoản: nút Báo lỗi nằm ở hàng nút trên cùng.**

- Nút **Báo lỗi** chuyển lên hàng nút trên cùng, cạnh Bổ sung thông tin và Nhập từ Sheet. Cột thao tác trong bảng trở lại như cũ (chỉ còn ✎ ×).
- Khi mở Kho của một Family (từ trang Family), Báo lỗi chọn sẵn Family đó. Family đang có lỗi chưa fix thì nút thành **Xem lỗi** màu đỏ.
- Khi xem tất cả Family, Báo lỗi mở hộp thoại để bạn chọn Family.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Đổi mail chủ: luôn giữ đủ thông tin mail cũ trong Family lưu trữ.**

- Trước đây, khi Fix lỗi (hoặc Đổi Family) sang một mail mới **tự gõ tay**, thông tin Kho của mail cũ bị xóa.
- Từ bản này, mail cũ cùng **mật khẩu, 2FA, mail khôi phục và Note** luôn được lưu vào **Khách lưu trữ → Family lưu trữ** với tên «Tên Family · Mail cũ». Cách này giống khi đổi sang mail lấy từ Nháp trial hay mail đã chuẩn bị sẵn.
- Xem ở Family lưu trữ không cần mật khẩu Kho (thông tin hiện sau lần mở Kho kế tiếp).
- Ghi chú của thẻ Đã fix ghi thêm «mail cũ cùng thông tin Kho được giữ trong Family lưu trữ».
- Các lần đổi mail trước bản này mà đã mất thông tin thì không lấy lại được.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Kho tài khoản: nút Báo lỗi trên mỗi mail.**

- Ở **Kho tài khoản** (cả khi mở một Family từ trang Family), mỗi mail của Family đang dùng có nút **Báo lỗi** cạnh nút sửa.
- Bấm là mở hộp thoại Báo lỗi Family giống trang Family, chọn sẵn đúng Family đó.
- Family đang có lỗi chưa fix thì nút đổi thành **Xem lỗi** (màu đỏ), bấm là tới thẻ lỗi bên Fix lỗi.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Nháp trial: bấm số trong Thống kê theo tháng để xem tài khoản.**

- Ở **Thống kê theo tháng**, bấm vào số ở cột **Xong**, **Lỗi** hoặc **Tổng** là mở bảng các tài khoản của tháng đó.
- Mỗi dòng một tài khoản, cách nhau bằng tab. Có nút **Copy cả dòng** và **Copy Gmail**; bấm Tổng thì thấy cả nhóm ✓ và nhóm ✗.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Gen mail mời mặc định Không tạo; Fix lỗi lấy được mail từ Nháp trial; Nháp trial có thống kê theo tháng.**

- **Gen mail mời cho chủ mới** mặc định là **Không tạo**, ở cả Đổi Family (Family cần xử lý) và Fix lỗi. Cần gen thì chọn số mail như cũ.
- **Fix lỗi → Hoàn tất fix lỗi → Đổi sang Gmail chủ mới**: có ô **Lấy từ Nháp trial** giống Family cần xử lý.
  - Danh sách gồm tài khoản ✓ ở luồng Bên tôi trong 31 ngày gần đây. Chọn là tự điền mail mới.
  - Bấm Xác nhận Đã fix: tài khoản được đưa vào Kho trước, rồi Family đổi sang mail đó. Kho nhận đủ mật khẩu, 2FA, mail khôi phục và Note; dòng trong Nháp trial ghi «Đã vào Kho».
  - Kho đang khóa thì nhập mật khẩu Kho ngay trong hộp thoại.
- **Nháp trial → Thống kê theo tháng**, nằm dưới Thống kê theo ngày: mỗi tháng có số ✓ Xong, ✗ Lỗi, tổng, số ngày có làm, trung bình ✓ mỗi ngày và tỉ lệ lỗi. Tháng mới nhất ở trên.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Family lưu trữ hiện thông tin tài khoản, xem không cần mật khẩu Kho; Mail trial lưu trữ có bộ lọc luồng.**

- **Family lưu trữ** giờ là bảng thông tin tài khoản giống mục «Thông tin chưa ghép Family» trong Kho: **#, Mail Family, Mật khẩu (👁 để hiện), Mã 2FA (đếm giây), Note, Mail khôi phục**. Bỏ các cột tên Family, ngày trial, số khách. Bấm vào ô nào là sao chép ô đó.
- **Không cần mật khẩu Kho để xem**: mỗi khi Kho tài khoản mở, web tự lưu lại thông tin mail chủ cũ của các Family lưu trữ. Thông tin được giữ cho tới khi bạn xóa Family khỏi lưu trữ, kể cả khi đã xóa nó trong Kho.
  - Sau khi cập nhật, **mở Kho tài khoản một lần** để web lưu thông tin các Family lưu trữ đang có.
  - Family nào lưu trữ lúc Kho đang khóa sẽ có thông tin sau lần mở Kho kế tiếp.
  - Lưu ý: ai đăng nhập được web là xem được thông tin này. Kho tài khoản vẫn cần mật khẩu Kho như cũ.
- **Mail trial lưu trữ**: bộ lọc **Tất cả · Bên tôi · Luồng khác**, mỗi nút có kèm số mail.

Dùng Cập nhật một chạm. Không đổi cấu trúc bảng dữ liệu.

---

**Kho: chọn nhiều mail để xóa ở Thông tin chưa ghép Family; Family lưu trữ hiện đủ thông tin Kho.**

- **Kho tài khoản → Thông tin chưa ghép Family**:
  - Mỗi dòng có ô tick ở cột #. Ô ở tiêu đề cột # chọn hoặc bỏ chọn tất cả.
  - Chọn xong bấm **Xóa đã chọn (N)**. Bấm **🗑** để xóa tất cả mail trong mục này.
  - Có bảng xác nhận liệt kê các mail trước khi xóa. Đã xóa thì không khôi phục được.
- **Khách lưu trữ → Family lưu trữ**: thêm cột **Thông tin Kho** cho mail chủ cũ của từng Family đã xóa, giống mục Thông tin chưa ghép Family.
  - Có mật khẩu, mã 2FA, khóa 2FA, mail khôi phục và Note. Bấm vào ô nào là sao chép ô đó; mã 2FA luôn lấy mã mới nhất.
  - Cần Kho đang mở. Kho đang khóa thì cột ghi «🔒 Mở Kho để xem».

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Lưu trữ: nút ∞ Không hết hạn.**

- Ở luồng **Lưu trữ** của Nháp trial, cột **Hết hạn** có thêm nút tròn **∞** (Không hết hạn) cạnh số ngày còn lại.
- Bấm vào là tài khoản đó được giữ mãi, không tự xóa sau 45 ngày, và nhảy lên đầu danh sách. Cột Hết hạn chỉ còn nút ∞ màu tím.
- Bấm lại vào ∞ tím để bỏ: tài khoản đếm lại 45 ngày tính từ hôm đó. Bấm nhầm thì Ctrl+Z.
- Chuyển tài khoản sang luồng khác thì lựa chọn này tự bỏ.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Nháp trial: Đưa về Kho chỉ có ở luồng Bên tôi.**

- Nút **Đưa về Kho** (trên từng dòng ✓ và trên thanh chọn) giờ chỉ hiện ở luồng **Bên tôi**.
- Các luồng khác chỉ có **Chuyển sang luồng khác**. Muốn đưa một tài khoản về Kho thì chuyển nó sang Bên tôi trước.
- Dòng đã vào Kho từ trước vẫn hiện «Đã vào Kho» như cũ ở mọi luồng.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Nháp trial: phím tắt cơ bản, cảnh báo khóa 2FA nghi lỗi, giao diện thẻ trên điện thoại.**

- **Phím tắt cơ bản** (chỉ vài phím để lỡ bấm nhầm cũng không sao; chỉ chạy khi không gõ trong ô nào và có một dòng viền xanh — bấm chuột vào dòng hoặc bấm ↓ để chọn dòng):
  - **↑ ↓**: đi lên / xuống một dòng. Lần đầu bấm ↓ là tới dòng mới đầu tiên dưới mốc cuối.
  - **Space** hoặc **Enter**: ✓ Xong rồi tự xuống dòng tiếp theo. Bấm lại trên dòng đã ✓ là bỏ ✓.
  - **X**: ✗ Lỗi (dòng xuống cuối bảng), con trỏ sang dòng kế tiếp.
  - **C**: copy cả dòng.
  - **Esc**: bỏ viền xanh; các phím trên thôi tác dụng cho tới khi chọn dòng lại.
  - **?**: mở bảng phím tắt (hoặc bấm nút ⌨ cạnh Log). Lỡ bấm nhầm: **Ctrl + Z**.
- **Cảnh báo khóa 2FA**: khóa thiếu, thừa ký tự hoặc có ký tự sai (0, 1, 8, 9…) bị tô đỏ, ghi «⚠ Khóa nghi lỗi». Cảnh báo hiện ngay trong bảng xem trước khi dán và trong bảng chính. Rê chuột vào ô đỏ để xem lý do.
- **Điện thoại**: mỗi tài khoản là một thẻ gọn: Gmail ở trên, mật khẩu và mã 2FA chữ to, khóa 2FA, nút ✓ ✗ và ghi chú. Không phải kéo ngang nữa.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Nháp trial: kéo thả để tự sắp xếp thứ tự dòng.**

- Rê chuột vào cột **#** là hiện tay nắm **⠿**. Giữ và kéo lên hoặc xuống, vạch xanh chỉ chỗ thả. Gần mép bảng thì bảng tự cuộn.
- Đang chọn nhiều dòng (tick hay Quét chuột) thì kéo một dòng trong nhóm là di chuyển **cả nhóm**, giữ nguyên thứ tự trong nhóm.
- Thanh chọn có thêm **⇡ Lên đầu** và **⇣ Xuống cuối** để đưa nhanh các dòng đã chọn lên đầu hoặc xuống cuối bảng.
- Thứ tự mới được lưu, máy khác thấy giống nhau. Kéo nhầm thì Ctrl+Z.
- Mốc «Đã làm đến đây» giữ nguyên chỗ. Thả ngay dưới dòng có mốc thì các dòng vẫn nằm trên thanh mốc.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Nháp trial: mở luồng là tới ngay mốc cuối.**

- Mở một luồng Nháp trial (kể cả bấm F5) là bảng tự cuộn tới mốc «Đã làm đến đây» cuối cùng. Thanh mốc nằm ngay dưới tiêu đề bảng, các mail mới hiện ngay bên dưới, không phải cuộn tay.
- Luồng chưa có mốc thì vẫn mở từ đầu bảng như cũ. Đang làm (✓, sửa, xóa…) thì bảng giữ nguyên chỗ, không tự nhảy.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Nháp trial: Mốc «Đã làm đến đây» để tách mail đã làm với mail mới.**

- Bấm **⚑** ở cuối một dòng để đặt mốc dưới dòng đó. Hoặc chọn các dòng (tick hay Quét chuột) rồi bấm **⚑ Đặt mốc**: mốc nằm dưới dòng chọn cuối cùng.
- Bảng chèn một thanh ngăn xanh «Đã làm đến đây · giờ ngày». Các dòng phía trên mốc cuối cùng được làm mờ, rê chuột vào là rõ lại, vẫn copy được như thường.
- Đặt được nhiều mốc, mỗi lần gửi khách một mốc. Bấm **Bỏ mốc** trên thanh, hoặc bấm lại ⚑, để xóa. Ctrl+Z hoàn tác được.
- Xóa, chuyển luồng hay ✗ dòng đang có mốc thì mốc dời lên dòng ngay trên, không bị mất.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Nháp trial cần mật khẩu Kho trở lại; mỗi luồng có công tắc Không khoá luồng.**

- **Nháp trial mở bằng mật khẩu Kho** như trước bản 0.53.0, và tự khóa sau 30 phút cùng Kho.
- **Không khoá luồng**: công tắc ngay dưới tên luồng. Bật thì luồng đó **không tự khóa** khi đang mở, kể cả khi Kho đã tự khóa sau 30 phút. Bạn làm việc liền mạch, không bị khóa giữa chừng.
  - Kho tài khoản vẫn tự khóa như cũ. Đưa về Kho và Đổi Family khi Kho đã khóa sẽ hỏi mật khẩu Kho ngay trong hộp thoại.
  - Các luồng không bật công tắc vẫn khóa theo Kho. Mở chúng lúc Kho đã khóa thì phải nhập mật khẩu.
  - Đóng tab hoặc rời luồng thì luồng tự khóa sau tối đa 30 phút.
  - Bấm **Khóa Kho** trong Nháp trial sẽ khóa ngay cả Kho lẫn Nháp trial, kể cả luồng đang bật công tắc.

Dùng Cập nhật một chạm. Không đổi cấu trúc bảng dữ liệu.

---

**Nháp trial: luồng Không lưu data.**

- Khi **Thêm luồng**, có ô **Không lưu data**. Luồng đã có thì bấm bút chì (Sửa luồng) để bật hoặc tắt.
- Bật thì ở luồng đó, xóa mail, Xóa nháp hay xóa cả luồng đều **xóa hẳn**: không vào Mail trial lưu trữ, không ghi vào Log.
- Luồng có nhãn đỏ «Không lưu data» để dễ nhận ra. Lỡ xóa nhầm thì chỉ còn Ctrl+Z khi trang còn mở.
- Luồng Lưu trữ không có lựa chọn này.

---

**Thống kê: Family đã xử lý nằm dưới cùng và thu gọn. Lưu trữ: Khôi phục tại chỗ.**

- Mục **Family đã xử lý** chuyển xuống dưới **Lịch sử gia hạn** và **Khách mua mới**.
- Mục này thu gọn sẵn, dòng tiêu đề hiện số case (ví dụ «Family đã xử lý · 12 case»). Bấm vào mới xổ danh sách.
- **Nháp trial → Lưu trữ**: bấm **Khôi phục** thì mail ở lại Lưu trữ (không chuyển sang Bên tôi nữa). Nút đổi thành **Đã khôi phục**, mail lên đầu danh sách. Mail vẫn đếm ngược và tự mất khi hết 45 ngày. Bấm nhầm thì Ctrl+Z.

Dùng Cập nhật một chạm. Không đổi cấu trúc dữ liệu.

---

**Nháp trial không cần mật khẩu Kho, thêm Log; Quét chuột copy được như cũ; bấm mail ở Family mở Kho.**

- **Nháp trial không cần mật khẩu Kho**: mở Tiện ích → Nháp trial là dùng ngay, chỉ cần đăng nhập web.
  - Lần đầu sau khi cập nhật: nhập mật khẩu Kho **một lần** để chuyển dữ liệu Nháp trial cũ sang khóa riêng. Sau đó không hỏi nữa, trên mọi máy.
  - Kho tự khóa sau 30 phút hay bấm Khóa Kho không còn đóng Nháp trial. Dòng trạng thái ghi «Đã lưu», thêm «Kho mở đến …» khi Kho đang mở.
  - **Đưa về Kho** và **Đổi Family** vẫn cần Kho vì chúng ghi thông tin vào Kho tài khoản: khi Kho đang khóa, hộp thoại có sẵn ô mật khẩu Kho, bấm nút là tự mở Kho rồi làm luôn.
  - Lưu ý: dữ liệu Nháp trial vẫn được mã hóa trên máy chủ, nhưng giờ chỉ còn được bảo vệ bằng mật khẩu đăng nhập web. File sao lưu chứa cả khóa này, nên giữ file sao lưu cẩn thận. Kho tài khoản vẫn cần mật khẩu Kho như cũ.
- **Log**: nút **Log** trên thanh của bảng. Ghi lại mọi thao tác ở Nháp trial và Mail trial lưu trữ, mới nhất trước, kèm dữ liệu trước đó.
  - Dòng bị xóa hiện đủ Gmail, mật khẩu, mail khôi phục, 2FA, ghi chú. Có nút **Copy** (cả dòng, tab giữa các cột) và **Thêm lại** (về cuối bảng của luồng cũ).
  - Dòng bị sửa hiện giá trị cũ → mới, có nút Copy bản cũ. Dòng thêm nhầm cũng hiện rõ.
  - Hoàn tác, làm lại, thêm/đổi tên/xóa luồng cũng được ghi. Log lưu trên máy chủ (mã hóa), máy tính và điện thoại thấy giống nhau, giữ khoảng 3000 thao tác gần nhất.
- **Quét chuột**: bấm một ô vẫn copy ô đó như chế độ Truyền thống. Thêm **Ctrl+C** (⌘C): copy các dòng đang chọn, như nút Copy dòng (dùng được ở cả hai chế độ).
- **Family**: bấm vào mail quản lý trong Danh sách Family để mở thông tin tài khoản đó trong Kho tài khoản. Icon bên cạnh vẫn copy mail như cũ.

Dùng Cập nhật một chạm. Không đổi cấu trúc bảng dữ liệu.
