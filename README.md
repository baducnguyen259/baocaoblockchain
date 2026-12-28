# Quản lý và xác minh bảng điểm sinh viên bằng Blockchain

DApp minh họa quy trình cấp bảng điểm học kỳ bằng giao diện React JS. Phòng đào tạo hoặc giáo vụ nhập kết quả, phát hành mã xác thực lên Ethereum và lấy tệp JSON để gửi cho sinh viên. Sinh viên chia sẻ tệp đó với bên cần đối chiếu. Bên tiếp nhận dùng tệp để xác minh mà không cần ký giao dịch.

## Chạy bản demo

Yêu cầu Node.js 22.13 trở lên. Chạy các lệnh sau bằng PowerShell tại thư mục dự án.

```powershell
npm.cmd ci
npm.cmd run dev:demo
```

Mở địa chỉ được in trong terminal, mặc định là `http://127.0.0.1:5173/`. Cổng web có thể đổi bằng biến `TRANSCRIPT_WEB_PORT`. Lệnh `dev:demo` khởi động mạng Hardhat cục bộ, tạo sổ khi chạy lần đầu rồi phục hồi giao dịch khi mở lại. Tài khoản thử nghiệm đã có ETH giả lập. Đặt `TRANSCRIPT_VERIFY_HOST` bằng địa chỉ IPv4 Wi-Fi của máy trước khi chạy demo để điện thoại cùng mạng mở trang xác minh chỉ đọc ở cổng kế tiếp.

## Chạy trên Sepolia

1. Bật Sepolia trong MetaMask và chọn ví testnet có SepoliaETH. Ví ký giao dịch triển khai sẽ là quản trị viên của sổ và có quyền phát hành. [Mạng Sepolia và các faucet](https://ethereum.org/developers/docs/networks/#sepolia)
2. Chạy `npm.cmd run deploy:sepolia:wallet`. Mở địa chỉ được in trong terminal bằng Chrome có MetaMask, bấm **Ký triển khai bằng MetaMask** và kiểm tra mạng, tài khoản, phí gas trước khi xác nhận. Script chờ giao dịch thành công rồi lưu địa chỉ hợp đồng, ABI, ID sổ và hash giao dịch vào `frontend/public/deployment.json`.
3. Tạo `.env.local` nếu chưa có và đặt `VITE_RPC_URL=https://ethereum-sepolia-rpc.publicnode.com`. Biến `VITE_RPC_URL` đi vào bản build, nên dùng endpoint công khai. Có thể đặt `SEPOLIA_RPC_URL` trong `.env` để đổi RPC của script triển khai. [Biến môi trường của Vite](https://vite.dev/guide/env-and-mode)
4. Chạy `npm.cmd run build` và cấu hình máy chủ ở mục **Khu vực phòng đào tạo**. Người phát hành đăng nhập, kết nối MetaMask và ký giao dịch. Người nhận mở QR trực tiếp hoặc dùng tệp JSON để đối chiếu điểm.
5. Để người khác quét QR trên thiết bị của họ, mở DApp qua tên miền HTTPS công khai trước khi tạo QR. QR tạo tại `127.0.0.1` chỉ mở được trên máy đang chạy ứng dụng.

Lệnh `npm.cmd run deploy:sepolia` hỗ trợ triển khai bằng `DEPLOYER_PRIVATE_KEY` của một ví testnet riêng trong `.env`. Lệnh `deploy:sepolia:wallet` ký trực tiếp trong MetaMask. Giữ lại `frontend/public/deployment.json` để chạy lại đúng sổ đã cấp các bảng điểm.

Blockchain Sepolia giữ mã xác thực và thông tin giao dịch. Hồ sơ chi tiết của phòng đào tạo nằm trong PostgreSQL.

## Khu vực phòng đào tạo

1. Tạo database PostgreSQL riêng và đặt `DATABASE_URL` trong `.env`. Tài khoản database cần quyền tạo bảng khi chạy lần đầu. Đặt `OFFICE_ORIGIN` đúng với địa chỉ truy cập, chẳng hạn `http://127.0.0.1:8080` khi thử trên máy.
2. Tạo tài khoản cán bộ và liên kết với địa chỉ ví đã được cấp quyền phát hành trên sổ. Cùng lệnh này có thể đổi mật khẩu hoặc ví, đồng thời hủy các phiên đăng nhập cũ của tài khoản. Hồ sơ đã phát hành vẫn thuộc ví đã lưu chúng.

   ```powershell
   Read-Host "Mật khẩu cán bộ" -MaskInput | npm.cmd run office:user -- phongdaotao 0xDIA_CHI_VI
   ```

3. Chạy `npm.cmd run build` rồi `npm.cmd start`. Máy chủ Node phục vụ giao diện, API phòng đào tạo và API chia sẻ trên cùng địa chỉ. Khi triển khai công khai, đặt reverse proxy HTTPS trước máy chủ, dùng origin HTTPS và cấu hình sao lưu PostgreSQL.
4. Đăng nhập, kết nối đúng ví trong MetaMask, nhập hoặc tải CSV và ký phát hành. Trong **Hồ sơ**, Phòng đào tạo xem và tải mọi bảng điểm trong sổ. Giảng viên được xem và tải tất cả bảng điểm của sinh viên thuộc khoa được phân công, kể cả bảng điểm do người khác nhập. Khi xác nhận bị gián đoạn, bấm **Đối soát** để kiểm tra hồ sơ với blockchain.

Chạy bản demo Hardhat bằng `npm.cmd run dev:demo`. Trong bản demo, `phongdaotao` dùng mật khẩu `123456789`, còn `giaovu` dùng mật khẩu mới hiển thị trong cửa sổ lệnh mỗi lần khởi động. Tài khoản tạo thêm và bảng điểm được lưu trên máy. Chỉ dùng dữ liệu giả trên mạng demo. Trang xác minh của môi trường Sepolia công khai trạng thái và đơn vị cấp. Người nhận dùng JSON hoặc link chia sẻ riêng để xem điểm.

## Sinh viên và xác minh

1. Phòng đào tạo thêm và sửa hồ sơ trong **Sinh viên**, nhập khoa, thiết lập hoặc khóa tài khoản sinh viên. Mỗi hồ sơ được nhận diện theo đơn vị đào tạo và mã sinh viên. Giảng viên chỉ tra cứu sinh viên cùng khoa, kể cả sinh viên chưa có điểm, và xem điểm của các học kỳ trong khoa. Trong **Phát hành**, giảng viên chọn **Tra hồ sơ** để điền thông tin. Khi nhập CSV, đơn vị đào tạo, mã sinh viên, họ tên và chương trình phải khớp hồ sơ cùng khoa. Giảng viên không được sửa thông tin sinh viên.
2. **Cổng sinh viên** có phiên đăng nhập riêng. Sinh viên xem các kỳ, in chung, tải JSON, tải PDF có mã kiểm tra và tạo liên kết xem điểm. Đăng xuất riêng sau khi dùng máy chung.
3. GPA tham khảo tính theo tín chỉ. Ngưỡng A/B/C/D lần lượt là 8,5/7/5,5/4, tương ứng 4/3/2/1 điểm, thấp hơn nhận 0. GPA hệ 4 từ 3,6/3,2/2,5/2/1 lần lượt xếp xuất sắc/giỏi/khá/trung bình/yếu, thấp hơn xếp kém. Tính mọi lần học có điểm thuộc bản còn hiệu lực, kể cả điểm 0. Không áp dụng quy định riêng về học lại hay hạ bậc tốt nghiệp.
4. **Nhật ký → Đính chính** yêu cầu lý do. Hồ sơ hiển thị các thay đổi giữa hai bản trong cùng hồ sơ sinh viên. Quan hệ thay thế nằm trên blockchain, lý do và tài khoản thao tác nằm trên máy chủ.
5. **Đồng ký** mặc định tắt. Quản trị viên có thể bật khi có ít nhất hai ví được cấp quyền. Giảng viên đề xuất, Phòng đào tạo kiểm tra và ký duyệt. Giảng viên không xem được đề xuất của người khác. Thay đổi chế độ làm mất hiệu lực đề xuất cũ. Mở lại **Đồng ký** để đối soát nếu giao dịch đã ký nhưng máy chủ bị ngắt. Sổ Sepolia cũ cần triển khai hợp đồng mới để sử dụng tính năng này. Giữ nguyên trang tra cứu cho sổ cũ.
6. **Giao dịch** hiển thị các giao dịch phát sinh sự kiện từ hợp đồng theo từng nhóm tối đa 500 khối. Phí bằng gas sử dụng nhân đơn giá thực tế.
7. **Tải PDF có mã kiểm tra** tạo PDF một kỳ trên máy chủ. Máy chủ lưu liên kết giữa SHA-256 của PDF và mã bảng điểm. **Xác minh** tính mã ngay trên trình duyệt rồi tra trạng thái trên chuỗi. Cần tin cậy máy chủ đăng ký PDF. Bản in qua trình duyệt không có mã băm đăng ký. **Xác minh lô & PDF** nhận nhiều JSON, PDF, xuất kết quả từng bảng điểm ra CSV.
8. Có thể tạo QR xem điểm 1, 3, 7 hoặc 30 ngày. Mở liên kết trong mục chia sẻ trên trình duyệt đã tạo để cập nhật số lượt đọc hoặc thu hồi. Mã quản lý lưu trong localStorage. Xóa dữ liệu trình duyệt sẽ mất quyền quản lý link. Bản mã nằm trong thư mục tạm của máy chủ nên có thể mất sớm nếu hệ điều hành dọn tệp. Thu hồi link không xóa bản đã tải hay thu hồi bảng điểm. Trang Wi-Fi tùy chọn của demo vẫn cho xem điểm qua mã gốc, chỉ bật khi trình diễn dữ liệu giả.

Sao lưu cả thư mục `database/demo/` và các tệp `database/campus-*.sqlite` khi đã dừng máy chủ. Máy chủ Sepolia dùng PostgreSQL cho hồ sơ phát hành và SQLite cho hồ sơ sinh viên, lý do, hàng đợi đồng ký và đăng ký PDF. Cần ổ đĩa lưu bền và quyền ghi thư mục `database/`. Có thể đặt `DEMO_DATA_DIR` trước khi chạy để thử trên một sổ riêng.

## Kịch bản trình bày

1. Phòng đào tạo mở **Giảng viên**, chọn khoa từ danh sách khoa trong hồ sơ sinh viên, nhập tên đăng nhập, mật khẩu từ 8 ký tự và xác nhận mật khẩu, rồi chọn **Cấp tài khoản giảng viên**. Với tài khoản cũ chưa có khoa, chọn khoa ở dòng tương ứng rồi bấm **Gán khoa**. Để thay đổi phân công, chọn **Gỡ khoa**, xác nhận rồi gán khoa mới. Gỡ khoa giữ nguyên tài khoản, ví và bảng điểm đã phát hành. Bản demo tự gán ví và cấp quyền. Trên Sepolia, giảng viên đăng nhập ở mục **Cán bộ**, kết nối MetaMask và ký thông điệp liên kết ví. Phòng đào tạo chọn **Làm mới** trong danh sách giảng viên, đối chiếu địa chỉ ví rồi chọn **Cấp quyền** và ký giao dịch. Sau khi giao dịch được xác nhận, giảng viên chọn **Kiểm tra quyền** để bắt đầu phát hành.
2. Trong **Phát hành**, nhập thông tin sinh viên, học kỳ và điểm hoặc chọn tệp CSV, phát hành và tải tệp JSON. Đăng xuất, mở **Xác minh** và chọn tệp vừa tải. Kết quả hợp lệ hiện cùng họ tên, học phần, điểm, mã xác thực và địa chỉ phát hành.
3. Tạo một bản sao của tệp, sửa một `scoreHundredths` nhưng giữ nguyên mã xác thực. Xác minh bản sao để thấy hệ thống phát hiện nội dung bị thay đổi. Giá trị 850 biểu diễn điểm 8,50.
4. Đăng nhập lại bằng tài khoản vừa cấp bảng điểm, mở **Nhật ký**, đối chiếu mã xác thực rồi thu hồi bản vừa cấp. Xác minh lại tệp gốc để thấy trạng thái **Đã thu hồi**.

Điểm trung bình tính theo số tín chỉ trên thang 10. Giao diện cho tải tệp sau khi blockchain xác nhận giao dịch. Hãy giữ bản JSON đã tải, vì nhật ký chỉ lưu mã xác thực và không thể tái tạo họ tên hay điểm từ mã đó.

## Kiến trúc

Dự án dùng chung một `package.json`. Chạy các lệnh npm từ thư mục gốc và giữ `.env` cùng `.env.local` tại đây.

| Thư mục | Trách nhiệm |
| --- | --- |
| `frontend/src/` | Giao diện React. Các trang nằm trong `pages/`, phần kết nối ví và in PDF trong `hooks/`, thao tác API và blockchain trong `services/`. |
| `backend/` | Máy chủ Node.js. `routes/` định tuyến, `middlewares/` kiểm tra phiên, `controllers/` xử lý yêu cầu, `services/` kiểm tra mật khẩu và blockchain, `repositories/` truy vấn PostgreSQL. |
| `blockchain/` | Hợp đồng Solidity, cấu hình Hardhat, mã triển khai và kiểm thử hợp đồng. |
| `shared/` | Các quy tắc dùng chung về bảng điểm, học kỳ, mã xác minh và định dạng. Mã nguồn nhập qua `#shared/*`. |
| `database/schema.sql` | Khởi tạo bảng và chỉ mục còn thiếu khi backend mở kết nối. |
| `demo/` | Hardhat cục bộ, tài khoản và hồ sơ lưu cục bộ, trang xác minh chỉ đọc qua Wi-Fi. |
| `tests/` | Kiểm thử API, dữ liệu bảng điểm và luồng xử lý CSV. |

`npm.cmd run dev` chạy Vite cho Sepolia khi có `frontend/public/deployment.json`, nếu thiếu sẽ chuyển sang demo. Dùng `npm.cmd run dev:demo` để luôn chạy demo. Với Sepolia, chạy `npm.cmd run build` rồi `npm.cmd start` để máy chủ phục vụ cả `dist/` và API phòng đào tạo.

```mermaid
flowchart LR
    Staff[Cán bộ] --> UI[React]
    Guest[Khách xác minh] --> UI
    UI -->|Đăng nhập và lưu hồ sơ| API[Node.js]
    API --> DB[(PostgreSQL)]
    API -->|Đối soát người cấp| Registry[TranscriptRegistry]
    UI -->|Ký giao dịch trên Sepolia| Wallet[MetaMask]
    Wallet --> Registry
    UI -->|Tra cứu mã| Registry
```

- **Dữ liệu ngoài chuỗi** gồm đơn vị, sinh viên, học kỳ và điểm. Tệp được tính SHA-256 trên một biểu diễn JSON cố định của dữ liệu, phiên bản, mã sổ và chuỗi 32 byte. Khi phát hành qua giao diện, chuỗi này được sinh ngẫu nhiên. Thứ tự thuộc tính và định dạng JSON bên ngoài không làm đổi kết quả. Thứ tự học phần là một phần của nội dung.
- **Dữ liệu trên chuỗi** gồm mã xác thực, địa chỉ phát hành, thời gian cấp và thời gian thu hồi. Sự kiện hợp đồng cung cấp lịch sử giao dịch. Chỉ tài khoản được cấp quyền mới phát hành. Quản trị viên hoặc đơn vị phát hành còn quyền mới có thể thu hồi bảng điểm tương ứng.
- **Xác minh** dành cho bên đã nhận tệp. Giao diện tính lại mã từ nội dung tệp, đối chiếu với mã trong tệp rồi tra hợp đồng. Sự khớp mã xác nhận nội dung do địa chỉ được cấp quyền phát hành trong sổ này. Việc đối chiếu danh tính đơn vị ngoài đời phụ thuộc vào địa chỉ hợp đồng được nhà trường công bố.
- **Phát hành CSV** kiểm tra các dòng trước khi ký. Khi hợp lệ, màn hình hiển thị số sinh viên, số bảng điểm và học phần của bản đang xem trước.
- **Đính chính** bắt đầu từ bảng điểm còn hiệu lực trong **Nhật ký**. Ví đã phát hành nạp JSON gốc, sửa dữ liệu rồi ký một giao dịch để cấp mã mới và đánh dấu mã cũ đã được thay thế. QR cũ hiển thị ngày thay thế và liên kết xác minh bản mới.
- **Tên đơn vị cấp** do quản trị viên xác nhận trong **Nhật ký** cho từng ví đã có quyền phát hành. Trang xác minh hiển thị tên đã xác nhận cùng địa chỉ ví.

Đính chính và xác nhận tên đơn vị cần hợp đồng phiên bản mới. Sổ Sepolia dùng hợp đồng cũ vẫn xác minh được hồ sơ của chính sổ đó. Nếu triển khai sổ mới, giữ cấu hình và địa chỉ trang xác minh của sổ cũ để các QR đã phát hành tiếp tục hoạt động.

Bản demo dùng tài khoản đăng nhập gắn với ví Hardhat và blockchain cục bộ. Máy chủ lưu giao dịch đã ký và thời gian từng khối trong SQLite, sau đó phát lại khi khởi động để giữ nguyên mã sổ, hợp đồng và mã giao dịch. Không thể khôi phục các phiên cũ trước khi có cơ chế lưu. Demo chưa tích hợp hệ thống quản lý đào tạo hoặc ví trình duyệt của người dùng.

## Kiểm thử

```powershell
npm.cmd test
npm.cmd run build
```

Các bài kiểm tra bao gồm quy tắc tính mã, dữ liệu bị thay đổi, phân quyền, phát hành trùng và thu hồi. Bản build là giao diện Sepolia và cần `frontend/public/deployment.json` của sổ đã triển khai.

Phần lý thuyết dựa trên *Beginning Blockchain* (Singhal, Dhameja và Panda, 2018), chương 2 về hàm băm, chương 4 về Ethereum và chương 5–6 về phát triển DApp. [Hardhat 3](https://hardhat.org/docs/guides/hardhat-node) · [ethers](https://docs.ethers.org/v6/api/providers/) · [Solidity](https://docs.soliditylang.org/en/latest/using-the-compiler.html)
# baocaoblockchain
