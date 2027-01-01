# API bảng điểm Blockchain

[Hướng dẫn chạy ứng dụng](../README.md) · [Bộ yêu cầu Postman](Blockchain.postman_collection.json)

Máy chủ chính có **29 cặp phương thức và đường dẫn**. Bản Hardhat có thêm 4 đường dẫn hoặc phương thức riêng. Có 38 ví dụ vì liên kết ví, gán khoa, chuẩn bị phát hành và phân trang mỗi phần có hai trường hợp. Đối soát có thể theo từng mã hoặc toàn bộ hồ sơ chờ.

## Chọn máy chủ

| Môi trường | Địa chỉ mẫu | Cách chạy |
|---|---|---|
| Sepolia, PostgreSQL | http://127.0.0.1:8080 | Cấu hình theo README, chạy `npm.cmd run build` rồi `npm.cmd start`. Dùng đúng `OFFICE_ORIGIN`. |
| Demo Hardhat | http://127.0.0.1:5173 | `npm.cmd run dev:demo`. Dùng địa chỉ và tài khoản in ở terminal. |

Bản demo dùng chung các API sinh viên, giảng viên, đăng nhập, PDF và chia sẻ. Thay `/sepolia-rpc` bằng `/rpc`. Demo cấp sẵn ví, không có `/office/wallet`, `/office/documents` hay `/office/confirm`. Trên demo, lưu tệp sau khi ký qua `PUT /demo-documents/{fingerprint}`.

## Thử nhanh bằng PowerShell 7

Chạy khối này một lần trong cửa sổ PowerShell. Đổi địa chỉ nếu cần, không thêm dấu / cuối. Lệnh đầu đọc liên kết đính chính công khai, thường trả về `{}`. Các biến và tệp cookie dùng chung trong cửa sổ hiện tại.

```powershell
$baseUrl = 'http://127.0.0.1:8080'
$OutputEncoding = [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$jar = New-TemporaryFile
$http = @('-sS','--fail-with-body','-b',$jar.FullName,'-c',$jar.FullName,
          '-H',"Origin: $baseUrl",'-H','Content-Type: application/json')
curl.exe @http "$baseUrl/office/campus/corrections"
```

Chỉ khởi tạo nhóm biến cần dùng. Ví dụ, để xem danh sách sinh viên, nhập tài khoản cán bộ rồi chạy **Đăng nhập** và **Xem danh sách sinh viên**. Dùng môi trường thử nghiệm riêng cho thao tác ghi. Không chạy lần lượt toàn bộ ví dụ vì có cả đăng xuất, thay đổi hồ sơ, gỡ khoa và thu hồi liên kết.

```powershell
$staffUser = Read-Host 'Tên đăng nhập cán bộ'
$staffPassword = Read-Host 'Mật khẩu cán bộ' -MaskInput
```

```powershell
# Chỉ dùng khi quản lý tài khoản thử nghiệm hoặc đăng nhập sinh viên.
$teacherUser = 'gv_test'
$teacherPassword = Read-Host 'Mật khẩu giảng viên mới' -MaskInput
$faculty = 'CNTT'
$previousFaculty = 'CNTT'
$studentUser = 'sv_test'
$studentPassword = Read-Host 'Mật khẩu sinh viên' -MaskInput
```

```powershell
# Dùng một tệp JSON của một học kỳ xuất từ ứng dụng, không dùng CSV hoặc cả bộ nhiều kỳ.
$fileJson = Get-Content -LiteralPath (Read-Host 'Đường dẫn JSON') -Raw -Encoding utf8 | ConvertFrom-Json -DateKind String
$fingerprint = $fileJson.fingerprint
```

Nếu dùng PowerShell trước 7.5, bỏ `-DateKind String`. Các biến còn lại có hướng dẫn ngay tại ví dụ. Dữ liệu JSON được đưa vào curl qua stdin để giữ tiếng Việt và tránh lỗi dấu nháy. Sau khi thử, đăng xuất cả hai loại phiên đã dùng, chạy `Remove-Item -LiteralPath $jar.FullName` và đóng cửa sổ để xóa biến khỏi phiên. Không đưa cookie, mật khẩu, mã chia sẻ, chữ ký hoặc tệp sinh viên vào Git.

## Dùng Postman

1. Import tệp JSON của bộ yêu cầu. Chọn một môi trường cá nhân, đặt `baseUrl` trùng máy chủ. Bật cookie jar, giữ nguyên hostname trong suốt phiên.
2. Điền biến cùng tên như PowerShell, bỏ dấu $. Để các bí mật ở giá trị cục bộ, không chia sẻ hoặc đồng bộ. Với `fileJson`, dán nguyên nội dung đối tượng JSON vào giá trị biến, không thêm dấu nháy bao ngoài. Mẫu trả về có dấu … đã rút gọn, không dùng làm đầu vào.
3. Gửi từng yêu cầu bằng **Send**. Đặt `fingerprint` từ tệp, `previous` từ bản gốc, `code` và `secret` từ phản hồi tạo liên kết. Với phân trang, nhập `before` đã mã hóa URL và `cursor` từ hàng cuối. Với `digest`, dùng mã SHA-256 của PDF. Với ví, đặt `wallet` trước rồi bổ sung `signature` sau khi ký.
4. Dùng **Tests** của từng yêu cầu để kiểm tra mã HTTP thành công. Kiểm tra nội dung để phân biệt kết quả rỗng, ví đang chờ và giao dịch đã xác nhận.

## Lưu trữ và sao lưu

- Khi khởi động máy chủ Sepolia, hệ thống nhập hồ sơ, thông tin đính chính và mã PDF từ tệp SQLite của đúng sổ vào PostgreSQL. Bảng `campus_imports` ghi nhận lần nhập thành công. SQLite gốc được giữ nguyên. Dừng máy chủ cũ trước khi chuyển để tránh ghi song song.
- Sao lưu PostgreSQL cùng thư mục `database/shares/` chứa bản mã chia sẻ. Nếu đặt `TRANSCRIPT_SHARE_DIR`, sao lưu thư mục đó. Ở đường dẫn mặc định, các tệp từ thư mục tạm cũ được sao chép khi khởi động, không ghi đè trạng thái đã có. Khi đổi đường dẫn, sao chép cả thư mục đang dùng trước khi khởi động lại.
- Hardhat tiếp tục dùng SQLite cục bộ. Sao lưu cả thư mục `database/demo/` và tệp `database/campus-*.sqlite` tương ứng với sổ demo khi máy chủ đã dừng.

## Quy ước và lỗi

- Các yêu cầu ghi dưới `/office` cần header `Origin` khớp máy chủ, kể cả đăng nhập. Mỗi thân JSON cần đúng `Content-Type: application/json`, không thêm charset. Mặc định giới hạn 8 KiB khi đọc JSON, ngoại lệ ghi ở từng phần. Nhóm chia sẻ giới hạn 257 KiB.
- Cookie cán bộ là `office_session` hoặc `__Host-office_session` trên HTTPS, demo dùng tiền tố `demo_session_`. Cookie sinh viên có tiền tố `student_`. Đăng nhập giới hạn theo tài khoản và IP trong 5 phút.
- Mỗi tệp bảng điểm tối đa 256 KiB khi kiểm tra qua validFiles. Giữ nguyên version, registryId, nonce, transcript và fingerprint. Mã bảng điểm có dạng `0x` theo sau bởi 64 ký tự hex thường. Không tự sửa điểm trong tệp đã cấp.
- API phòng đào tạo thường trả lỗi dạng `{"message":"Hãy đăng nhập vào khu vực phòng đào tạo."}`. Nhóm chia sẻ trả `null` khi lỗi. Một số API demo trả thân rỗng. Phản hồi thành công bên dưới là ví dụ rút gọn.
- 400 dữ liệu sai, 401 thiếu phiên hoặc đăng nhập sai, 403 sai nguồn hoặc thiếu quyền, 404 không tìm thấy, 405 sai phương thức, 409 xung đột, 413 quá dung lượng, 415 sai loại nội dung, 429 vượt giới hạn, 502 lỗi RPC, 503 dịch vụ tạm thời không sẵn sàng.

## Luồng phát hành trên Sepolia

1. Đăng nhập cán bộ, kiểm tra phiên và quyền ví. Lưu mảng tệp qua `POST /office/documents`.
2. Với đính chính, gửi tệp, mã cũ và lý do ở bước lưu hồ sơ. Nếu hợp đồng chỉ có hai giao dịch riêng, thực hiện bước 38 để thu hồi trước khi cấp mới.
3. Ký giao dịch bằng MetaMask trên giao diện. Hợp đồng [TranscriptRegistry.sol](../blockchain/contracts/TranscriptRegistry.sol) có các hàm phát hành `issue`, `issueWithStudent`, `issueBatch`, thay thế `replace`, thu hồi `revoke` và quản trị `setIssuer`, `setIssuerName`. Đây là hàm hợp đồng. Proxy Sepolia chỉ nhận lệnh đọc.
4. Chờ giao dịch thành công, đối soát qua `POST /office/confirm`, sau đó tải lại hồ sơ. Tạo liên kết chia sẻ và thu hồi liên kết là các thao tác riêng với dữ liệu ngoài chuỗi.

## Phiên cán bộ

### 1. Đăng nhập

`POST /office/login`

Công khai. Nhập tài khoản cán bộ hoặc giảng viên. Cookie có hạn 8 giờ. Khi chưa liên kết ví hoặc chờ cấp quyền trên Sepolia, kết quả có thêm `pending: true`.

```powershell
$body = @{ username = $staffUser; password = $staffPassword }
ConvertTo-Json -InputObject $body -Depth 100 -Compress | curl.exe @http -X POST --data-binary "@-" "$baseUrl/office/login"
```

**HTTP 200** `{"username":"phongdaotao","wallet":"0x…"}`

401 sai thông tin, 429 vượt số lần thử.

### 2. Kiểm tra phiên

`GET /office/session`

Cán bộ đã đăng nhập, kể cả khi đang chờ quyền. Kiểm tra trường `pending` trước khi phát hành.

```powershell
curl.exe @http "$baseUrl/office/session"
```

**HTTP 200** `{"username":"gv_test","wallet":null,"pending":true}`

401 nếu thiếu phiên.

### 3. Lấy thông điệp liên kết ví

`POST /office/wallet`

Chỉ Sepolia, giảng viên chưa có ví. Nhập địa chỉ ví cá nhân. Ký nguyên văn trường message bằng ví đó, giữ nguyên xuống dòng và cookie.

```powershell
$wallet = Read-Host 'Địa chỉ ví của giảng viên'
$body = @{ wallet = $wallet }
ConvertTo-Json -InputObject $body -Depth 100 -Compress | curl.exe @http -X POST --data-binary "@-" "$baseUrl/office/wallet"
```

**HTTP 200** `{"message":"Liên kết ví giảng viên trên Sepolia…"}`

400 ví rỗng, sai hoặc của quản trị viên. 409 đã liên kết.

### 4. Xác nhận chữ ký ví

`POST /office/wallet`

Cùng phiên ở bước trước. Chỉ gửi chữ ký thông điệp, không gửi khóa riêng. Phòng đào tạo còn phải cấp quyền trên hợp đồng.

```powershell
$signature = Read-Host 'Chữ ký của thông điệp vừa nhận'
$body = @{ wallet = $wallet; signature = $signature }
ConvertTo-Json -InputObject $body -Depth 100 -Compress | curl.exe @http -X POST --data-binary "@-" "$baseUrl/office/wallet"
```

**HTTP 200** `{"username":"gv_test","wallet":"0x…","pending":true}`

400 chữ ký sai, 409 ví đã dùng.

### 5. Đăng xuất cán bộ

`POST /office/logout`

Xóa phiên cán bộ và cookie, kể cả khi phiên đã hết hạn.

```powershell
$body = @{  }
ConvertTo-Json -InputObject $body -Depth 100 -Compress | curl.exe @http -X POST --data-binary "@-" "$baseUrl/office/logout"
```

**HTTP 200** `null`

403 sai Origin.

## Giảng viên

### 6. Xem giảng viên và khoa

`GET /office/registrars`

Phòng đào tạo. Lấy tên khoa từ danh sách trả về để dùng cho các yêu cầu sau.

```powershell
curl.exe @http "$baseUrl/office/registrars"
```

**HTTP 200** `{"admin":{"username":"phongdaotao","wallet":"0x…","faculty":null,"fullName":null,"position":null},"users":[{"username":"gv_test","wallet":null,"faculty":"CNTT","fullName":null,"position":null}],"faculties":["CNTT"]}`

403 nếu không phải quản trị viên.

### 7. Tạo giảng viên

`POST /office/registrars`

Phòng đào tạo. Tên 3–64 ký tự chữ không dấu, số, dấu chấm, gạch dưới hoặc gạch ngang. Mật khẩu 8–256 ký tự. Sepolia không nhận ví ở bước này.

```powershell
$body = @{ username = $teacherUser; password = $teacherPassword; faculty = $faculty }
ConvertTo-Json -InputObject $body -Depth 100 -Compress | curl.exe @http -X POST --data-binary "@-" "$baseUrl/office/registrars"
```

**HTTP 201** `{"username":"gv_test","wallet":null,"faculty":"CNTT"}`

400 khoa chưa có trong hồ sơ sinh viên, 409 trùng tên.

### 7a. Cập nhật người cấp bảng điểm

`POST /office/registrars/issuer`

Chỉ Phòng đào tạo. Chọn đúng cặp tài khoản và ví từ `admin` hoặc `users`. Họ tên và chức vụ (mỗi trường tối đa 120 ký tự) hiển thị công khai cho cả QR cũ của ví đó. Đây là hồ sơ hiện tại do trường quản lý, có thể thay đổi sau ngày ký.

```powershell
$body = @{ username = $teacherUser; wallet = $wallet; fullName = 'Nguyễn Văn An'; position = 'Giảng viên' }
ConvertTo-Json -InputObject $body -Depth 100 -Compress | curl.exe @http -X POST --data-binary "@-" "$baseUrl/office/registrars/issuer"
```

**HTTP 200** `null`. 409 nếu ví không khớp tài khoản.

### 7b. Tra cứu người cấp theo mã QR

`GET /office/issuer?fingerprint=…`

Công khai. Đối chiếu trường `wallet` với ví ký trên blockchain trước khi hiển thị hồ sơ. Với QR nhiều kỳ, tra từng mã riêng.

```powershell
curl.exe "$baseUrl/office/issuer?fingerprint=$fingerprint"
```

**HTTP 200** `{"institution":"Trường Đại học Điện lực","wallet":"0x…","fullName":"Nguyễn Văn An","position":"Giảng viên"}` hoặc `null` khi chưa có bản ghi khớp.

### 8. Gán hoặc đổi khoa

`POST /office/registrars/faculty`

Phòng đào tạo. Khoa mới phải có trong danh sách khoa hiện tại.

```powershell
$body = @{ username = $teacherUser; faculty = $faculty }
ConvertTo-Json -InputObject $body -Depth 100 -Compress | curl.exe @http -X POST --data-binary "@-" "$baseUrl/office/registrars/faculty"
```

**HTTP 200** `null`

400 khoa sai, 409 không cập nhật được tài khoản.

### 9. Gỡ khoa

`POST /office/registrars/faculty`

Phòng đào tạo. Chỉ gửi sau khi xác nhận đúng giảng viên và khoa cũ. Thao tác này làm mất quyền xem sinh viên theo khoa.

```powershell
$body = @{ username = $teacherUser; faculty = $null; previousFaculty = $previousFaculty }
ConvertTo-Json -InputObject $body -Depth 100 -Compress | curl.exe @http -X POST --data-binary "@-" "$baseUrl/office/registrars/faculty"
```

**HTTP 200** `null`

400 thiếu khoa cũ, 409 khoa đã thay đổi.

## Sinh viên

### 10. Tạo hoặc cập nhật hồ sơ

`POST /office/campus/profile`

Phòng đào tạo. Khóa là trường và mã sinh viên (tối đa 32 ký tự). Bắt buộc có họ tên và chương trình. Các trường văn bản khác tối đa 100 ký tự. Gửi đủ thông tin vì bỏ qua lớp, khoa, khóa sẽ làm trống chúng. Mật khẩu tài khoản mới dài 8–128 ký tự. Có thể bỏ username và password nếu chỉ tạo hồ sơ, hoặc gửi disable bằng true để tắt tài khoản.

```powershell
$body = @{ institution = 'Trường Đại học Điện lực'; studentId = 'TEST001'; studentName = 'Sinh viên kiểm thử'; program = 'Công nghệ thông tin'; className = 'TEST'; faculty = $faculty; cohort = '2023-2028'; username = $studentUser; password = $studentPassword }
ConvertTo-Json -InputObject $body -Depth 100 -Compress | curl.exe @http -X POST --data-binary "@-" "$baseUrl/office/campus/profile"
```

**HTTP 200** `null`

400 hồ sơ hoặc tài khoản sai, 409 trùng tên đăng nhập.

### 11. Xem danh sách sinh viên

`GET /office/campus/students`

Người có quyền phát hành. Phòng đào tạo xem toàn bộ, giảng viên chỉ thấy sinh viên thuộc khoa được giao. files chứa các phần tử file và edit của bảng điểm đã xác nhận.

```powershell
curl.exe @http "$baseUrl/office/campus/students"
```

**HTTP 200** `[{"institution":"Trường Đại học Điện lực","studentId":"TEST001","studentName":"Sinh viên kiểm thử","program":"Công nghệ thông tin","files":[]}]`

403 thiếu quyền, 200 với [] nếu chưa được gán khoa.

### 12. Đăng nhập sinh viên

`POST /office/campus/login`

Công khai. Dùng tài khoản sinh viên. Trường wallet trả về ở đây là ID nội bộ của hồ sơ. Phiên sinh viên độc lập với phiên cán bộ.

```powershell
$body = @{ username = $studentUser; password = $studentPassword }
ConvertTo-Json -InputObject $body -Depth 100 -Compress | curl.exe @http -X POST --data-binary "@-" "$baseUrl/office/campus/login"
```

**HTTP 200** `{"username":"sv_test","wallet":"…"}`

401 sai thông tin, 429 quá nhiều lần thử.

### 13. Xem hồ sơ cá nhân

`GET /office/campus/me`

Dùng cookie sinh viên. Trả về hồ sơ và bảng điểm đã xác nhận của chính sinh viên.

```powershell
curl.exe @http "$baseUrl/office/campus/me"
```

**HTTP 200** `{"studentId":"TEST001","username":"sv_test","files":[]}`

200 với null khi thiếu phiên, hết hạn hoặc mật khẩu đã thay đổi.

### 14. Đăng xuất sinh viên

`POST /office/campus/logout`

Xóa phiên và cookie sinh viên, giữ nguyên phiên cán bộ.

```powershell
$body = @{  }
ConvertTo-Json -InputObject $body -Depth 100 -Compress | curl.exe @http -X POST --data-binary "@-" "$baseUrl/office/campus/logout"
```

**HTTP 200** `null`

403 sai Origin.

## Hồ sơ và đính chính

### 15. Lưu bản chờ

`POST /office/documents`

Chỉ Sepolia, cần quyền phát hành. Thân là mảng tệp, tối đa 16 MiB. Giảng viên phải khớp trường, mã sinh viên, họ tên, chương trình và khoa. Thao tác chỉ lưu bản chờ vào PostgreSQL.

```powershell
$body = @($fileJson)
ConvertTo-Json -InputObject $body -Depth 100 -Compress | curl.exe @http -X POST --data-binary "@-" "$baseUrl/office/documents"
```

**HTTP 200** `null`

400 tệp trùng, sai mã hoặc sai sổ, 403 ngoài khoa. Máy chủ trả 409 khi cùng sinh viên và kỳ đã có bản chờ hoặc bản còn hiệu lực. Để lưu bản đính chính, gửi đối tượng `{"files":[…],"previous":"0x…","reason":"Sửa điểm theo biên bản"}` với mã gốc của ví hiện tại.

### 16. Kiểm tra trước phát hành

`POST /office/campus/prepare`

Người có quyền phát hành. Kiểm tra tệp và phạm vi khoa, tối đa 16 MiB. Không gửi giao dịch.

```powershell
$body = @{ files = @($fileJson) }
ConvertTo-Json -InputObject $body -Depth 100 -Compress | curl.exe @http -X POST --data-binary "@-" "$baseUrl/office/campus/prepare"
```

**HTTP 200** `null`

400 tệp sai, 403 ngoài khoa.

### 17. Chuẩn bị đính chính

`POST /office/campus/prepare`

Ví phát hành bản gốc. Gửi đúng một tệp mới chưa phát hành, mã cũ và lý do 1–500 ký tự. Ghi nhận yêu cầu đính chính trước khi ký giao dịch.

```powershell
$previous = Read-Host 'Fingerprint bản gốc'
$body = @{ files = @($fileJson); previous = $previous; reason = 'Điều chỉnh điểm theo biên bản kiểm thử' }
ConvertTo-Json -InputObject $body -Depth 100 -Compress | curl.exe @http -X POST --data-binary "@-" "$baseUrl/office/campus/prepare"
```

**HTTP 200** `null`

400 thiếu lý do, 409 sai ví, bản gốc hết hiệu lực hoặc đã có bản mới.

### 18. Đối soát sau khi ký

`POST /office/confirm`

Chỉ Sepolia, cần quyền phát hành. Tối đa 1 MiB. confirmed đếm mã khớp ví hiện tại trên chuỗi, kể cả mã đã xác nhận trước đó.

```powershell
$body = @{ fingerprints = @($fingerprint) }
ConvertTo-Json -InputObject $body -Depth 100 -Compress | curl.exe @http -X POST --data-binary "@-" "$baseUrl/office/confirm"
```

**HTTP 200** `{"total":1,"confirmed":1,"failed":0,"unavailable":0,"pending":0}`

400 danh sách sai. Giá trị 0 có thể do chưa phát hành hoặc khác ví.

### 19. Liệt kê hồ sơ

`GET /office/documents`

Chỉ Sepolia, cần quyền phát hành. Tối đa 50 bản ghi trong phạm vi được xem. Khi hasMore là true, lấy createdAt và fingerprint của hàng cuối cho trang sau.

```powershell
curl.exe @http "$baseUrl/office/documents"
```

**HTTP 200** `{"rows":[{"fingerprint":"0x…","wallet":"0x…","createdBy":"gv_test","studentId":"TEST001","studentName":"Sinh viên kiểm thử","term":"HK1","createdAt":"2026-01-10T08:00:00Z","confirmedAt":null}],"hasMore":false}`

401 thiếu phiên, 403 chưa có quyền.

### 20. Lấy trang tiếp theo

`GET /office/documents?before={before}&cursor={cursor}`

Chỉ Sepolia, cùng quyền như trang đầu. Mã hóa giá trị before trong URL, đặc biệt dấu cộng của múi giờ.

```powershell
$before = [uri]::EscapeDataString((Read-Host 'createdAt hàng cuối'))
$cursor = Read-Host 'fingerprint hàng cuối'
curl.exe @http "$baseUrl/office/documents?before=$before&cursor=$cursor"
```

**HTTP 200** `{"rows":[],"hasMore":false}`

400 thiếu một trong hai tham số, sai thời gian hoặc sai mã.

### 21. Tải bảng điểm JSON

`GET /office/documents/{fingerprint}`

Chỉ Sepolia, cần quyền phát hành. Nhập mã của hồ sơ thuộc phạm vi được xem. Trả về nguyên tệp, có thể dùng cho biến fileJson.

```powershell
curl.exe @http "$baseUrl/office/documents/$fingerprint"
```

**HTTP 200** `{"version":1,"registryId":"0x…","nonce":"0x…","transcript":{"studentId":"TEST001","courses":[]},"fingerprint":"0x…"}`

404 mã sai hoặc không có hồ sơ trong phạm vi.

### 22. Tra cứu bản thay thế

`GET /office/campus/corrections?previous={previous}`

Công khai với mã cũ đã thu hồi. Khi bản gốc chưa thu hồi, chỉ ví phát hành xem được liên kết. Cán bộ có thể bỏ tham số previous để lấy các liên kết được phép xem.

```powershell
$previous = Read-Host 'Fingerprint bản gốc'
curl.exe @http "$baseUrl/office/campus/corrections?previous=$previous"
```

**HTTP 200** `{"0x…mã cũ":"0x…mã mới"}`

200 với {} nếu không tìm thấy liên kết phù hợp.

## PDF

### 23. Tạo PDF có QR

`POST /office/campus/pdf`

Công khai. Gửi một tệp đã cấp hoặc mảng tệp cùng sinh viên, tối đa 32 kỳ và 10 MiB cho yêu cầu. Mỗi tệp phải còn hiệu lực và thuộc đúng sổ. Dùng mảng để tạo bản A4 ngang in chung các kỳ. data là PDF dạng Base64. Máy chủ lưu mã SHA-256 của các byte PDF. Ví dụ lưu PDF vào thư mục tạm theo đường dẫn `Join-Path $jar.DirectoryName ($jar.Name + ".pdf")`.

```powershell
$body = $fileJson
$result = ConvertTo-Json -InputObject $body -Depth 100 -Compress | curl.exe @http -X POST --data-binary "@-" "$baseUrl/office/campus/pdf"
$pdf = $result | ConvertFrom-Json
if ($pdf.data) { [IO.File]::WriteAllBytes((Join-Path $jar.DirectoryName ($jar.Name + ".pdf")), [Convert]::FromBase64String($pdf.data)) }
```

**HTTP 200** `{"data":"JVBERi0…"}`

400 tệp sai, 409 chưa cấp hoặc đã thu hồi.

### 24. Tra cứu mã PDF

`POST /office/campus/pdf-check`

Công khai. Gửi SHA-256 chữ thường, không có tiền tố 0x, tính từ chính tệp PDF do API tạo. Chỉ tra liên kết tới bảng điểm, cần kiểm tra hiệu lực trên chuỗi riêng.

```powershell
$digest = (Get-FileHash -LiteralPath (Read-Host 'Đường dẫn PDF') -Algorithm SHA256).Hash.ToLowerInvariant()
$body = @{ digest = $digest }
ConvertTo-Json -InputObject $body -Depth 100 -Compress | curl.exe @http -X POST --data-binary "@-" "$baseUrl/office/campus/pdf-check"
```

**HTTP 200** `{"fingerprint":"0x…"}`

PDF nhiều kỳ trả về `{"fingerprints":["0x…","0x…"]}` theo thứ tự học kỳ. Kiểm tra hiệu lực của từng mã. Trả về null nếu chưa đăng ký hoặc tệp đã thay đổi khi in lại.

## Chia sẻ

### 25. Tạo liên kết

`POST /transcript-sharing/create`

Công khai. Dùng tệp kiểm thử vì bất cứ ai có code đều đọc được nội dung. days nhận 1, 3, 7 hoặc 30, mặc định 7. Có thể gửi tệp trực tiếp. Giữ secret riêng để quản lý. expiresAt tính bằng mili giây Unix.

```powershell
$body = @{ file = $fileJson; days = 1 }
$result = ConvertTo-Json -InputObject $body -Depth 100 -Compress | curl.exe @http -X POST --data-binary "@-" "$baseUrl/transcript-sharing/create"
$share = $result | ConvertFrom-Json
$code = $share.code
$secret = $share.secret
```

**HTTP 201** `{"code":"bd1_…","secret":"…","expiresAt":1800000000000,"views":0}`

400 sai tệp hoặc số ngày. Không kiểm tra trạng thái trên chuỗi.

### 26. Đọc bảng điểm

`POST /transcript-sharing/read`

Người có code còn hạn. Mỗi lần đọc thành công tăng views thêm một. Trả về nguyên tệp bảng điểm.

```powershell
$body = @{ code = $code }
ConvertTo-Json -InputObject $body -Depth 100 -Compress | curl.exe @http -X POST --data-binary "@-" "$baseUrl/transcript-sharing/read"
```

**HTTP 200** `{"version":1,"registryId":"0x…","nonce":"0x…","transcript":{"studentId":"TEST001"},"fingerprint":"0x…"}`

400 sai định dạng, 404 không tồn tại, hết hạn hoặc đã thu hồi.

### 27. Kiểm tra lượt xem

`POST /transcript-sharing/status`

Cần code và secret từ cùng một lần tạo. Thao tác này không tăng lượt xem.

```powershell
$body = @{ code = $code; secret = $secret }
ConvertTo-Json -InputObject $body -Depth 100 -Compress | curl.exe @http -X POST --data-binary "@-" "$baseUrl/transcript-sharing/status"
```

**HTTP 200** `{"views":1,"expiresAt":1800000000000,"revoked":false}`

403 secret sai, 404 không tìm thấy mã.

### 28. Thu hồi liên kết

`POST /transcript-sharing/revoke`

Cần code và secret. Xóa nội dung chia sẻ, người nhận không thể đọc tiếp. Bảng điểm trên chuỗi vẫn giữ nguyên trạng thái.

```powershell
$body = @{ code = $code; secret = $secret }
ConvertTo-Json -InputObject $body -Depth 100 -Compress | curl.exe @http -X POST --data-binary "@-" "$baseUrl/transcript-sharing/revoke"
```

**HTTP 200** `{"views":1,"expiresAt":1800000000000,"revoked":true}`

403 secret sai, 404 không tìm thấy mã.

## Sepolia

### 29. Đọc chain ID

`POST /sepolia-rpc`

Chỉ Sepolia, công khai. JSON-RPC 2.0, một lệnh hoặc lô 1–100 lệnh, tối đa 256 KiB. Kiểm tra cả trường error khi HTTP 200.

```powershell
$body = @{ jsonrpc = '2.0'; id = 1; method = 'eth_chainId'; params = @() }
ConvertTo-Json -InputObject $body -Depth 100 -Compress | curl.exe @http -X POST --data-binary "@-" "$baseUrl/sepolia-rpc"
```

**HTTP 200** `{"jsonrpc":"2.0","id":1,"result":"0xaa36a7"}`

403 phương thức hoặc tham số bị chặn, 405 sai HTTP method, 502 RPC không phản hồi.

Các lệnh được phép gồm `eth_chainId` và `eth_blockNumber` với params rỗng, `eth_call` với to và `eth_getLogs` với address trùng địa chỉ hợp đồng, `eth_getBlockByNumber` với tham số thứ hai bằng false, `eth_getTransactionReceipt` và `eth_getTransactionByHash` với mã giao dịch 32 byte.

## Demo Hardhat

### 30. Đọc cấu hình demo

`GET /demo.json`

Công khai. Lấy chainId, địa chỉ hợp đồng, registryId, ABI và tài khoản demo.

```powershell
curl.exe @http "$baseUrl/demo.json"
```

**HTTP 200** `{"chainId":31337,"address":"0x…","registryId":"0x…","accounts":[{"address":"0x…","label":"Phòng đào tạo"}]}`

Nếu nhận HTML, kiểm tra lại cổng demo.

### 31. Đọc chain ID demo

`POST /rpc`

Công khai cho các lệnh đọc được phép, tối đa 1 MiB. Riêng eth_sendTransaction cần Origin và địa chỉ from viết thường khớp ví phiên cán bộ.

```powershell
$body = @{ jsonrpc = '2.0'; id = 1; method = 'eth_chainId'; params = @() }
ConvertTo-Json -InputObject $body -Depth 100 -Compress | curl.exe @http -X POST --data-binary "@-" "$baseUrl/rpc"
```

**HTTP 200** `{"jsonrpc":"2.0","id":1,"result":"0x7a69"}`

403 phương thức hoặc ví không được phép, 503 lỗi dịch vụ.

### 32. Lưu tệp đã cấp

`PUT /demo-documents/{fingerprint}`

Cần đăng nhập demo bằng ví đã phát hành và còn quyền. Gửi nguyên tệp tối đa 256 KiB, mã trên đường dẫn phải khớp nội dung.

```powershell
$body = $fileJson
ConvertTo-Json -InputObject $body -Depth 100 -Compress | curl.exe @http -X PUT --data-binary "@-" "$baseUrl/demo-documents/$fingerprint"
```

**HTTP 204** (thân rỗng)

400 sai tệp, 403 không có quyền, 404 mã sai dạng.

### 33. Đọc tệp đã cấp

`GET /demo-documents/{fingerprint}`

Cần quyền phát hành demo. Phòng đào tạo xem toàn bộ, giảng viên xem theo khoa.

```powershell
curl.exe @http "$baseUrl/demo-documents/$fingerprint"
```

**HTTP 200** `{"version":1,"registryId":"0x…","nonce":"0x…","transcript":{"studentId":"TEST001"},"fingerprint":"0x…"}`

403 thiếu quyền hoặc chưa cấp, 404 thiếu tệp hoặc ngoài khoa.

## Đối soát khi mất kết nối trên Sepolia

Sau khi đăng nhập, ứng dụng đối soát ngay, khi trình duyệt có mạng trở lại và định kỳ 45 giây khi trang còn mở. Nếu đóng trình duyệt, quá trình tiếp tục ở lần đăng nhập sau. Tài khoản cần giữ quyền phát hành và được xem hồ sơ. Hệ thống không tự ký lại.

Trong mục **Hồ sơ**, xem trạng thái, liên kết giao dịch và lịch sử. Nếu có mã giao dịch, kiểm tra biên nhận trước khi quyết định xử lý. Chỉ hủy khi chắc chắn ví không còn giao dịch đang chờ. Nếu giao dịch được ghi nhận muộn, bấm **Kiểm tra lại trên chuỗi** ở bản đã hủy. Nếu gián đoạn khi đính chính, vào **Hồ sơ → Tiếp tục đính chính** để kiểm tra và ký bước còn thiếu.

Các ví dụ dùng lại `$http`, `$baseUrl` và `$fingerprint` ở đầu tài liệu. Chạy riêng từng lệnh theo tình huống. Trong Postman, đặt biến `txHash` bằng mã giao dịch của ví.

### 34. Kiểm tra kết nối

`GET /office/health`

Cán bộ đã đăng nhập. Phiên được đọc từ PostgreSQL. Nếu RPC lỗi, trường blockchain trả về false. Nếu không đọc được phiên do lỗi database, máy chủ trả 503.

```powershell
curl.exe @http "$baseUrl/office/health"
```

**HTTP 200** `{"database":true,"blockchain":true}`

### 35. Lưu mã giao dịch

`POST /office/transactions`

Chỉ dùng cho các mã đã lưu của ví trong phiên. Gửi ngay khi MetaMask trả mã giao dịch. Mã này chỉ dùng để theo dõi, máy chủ vẫn tra ví phát hành trên hợp đồng trước khi xác nhận.

```powershell
$txHash = Read-Host "Mã giao dịch MetaMask"
$body = @{ fingerprints = @($fingerprint); txHash = $txHash }
ConvertTo-Json -InputObject $body -Depth 100 -Compress | curl.exe @http -X POST --data-binary "@-" "$baseUrl/office/transactions"
```

**HTTP 200** `null`

### 36. Đối soát toàn bộ

`POST /office/confirm`

Kiểm tra mọi hồ sơ chờ của ví trong phạm vi được phép, kể cả các trang tiếp theo. Không truyền fingerprints khi all là true. Nếu unavailable lớn hơn 0, thử lại sau khi kết nối phục hồi.

```powershell
$body = @{ all = $true }
ConvertTo-Json -InputObject $body -Depth 100 -Compress | curl.exe @http -X POST --data-binary "@-" "$baseUrl/office/confirm"
```

**HTTP 200** `{"total":9,"confirmed":8,"pending":1,"failed":0,"unavailable":0}`

### 37. Hủy một hồ sơ chờ

`POST /office/cancel`

Kiểm tra MetaMask trước khi hủy. Máy chủ từ chối với 409 nếu đã cấp, đã xác nhận hoặc đang có mã giao dịch chưa xác định là thất bại. Thao tác giữ lại lịch sử, không hủy giao dịch trên chuỗi.

```powershell
$body = @{ fingerprints = @($fingerprint) }
ConvertTo-Json -InputObject $body -Depth 100 -Compress | curl.exe @http -X POST --data-binary "@-" "$baseUrl/office/cancel"
```

**HTTP 200** `null`

### 38. Kiểm tra thu hồi và tiếp tục đính chính

`POST /office/corrections/revoke`

Dùng trên Sepolia có hai giao dịch riêng. Trước tiên, gửi tệp mới, mã gốc và lý do tới `POST /office/documents` như ví dụ 15. Ví trong phiên phải là ví đã cấp bản gốc. Hồ sơ mới có trạng thái `revoking`. Biến `$fingerprint` bên dưới là mã **bản mới**, không phải mã cần thu hồi.

```powershell
$body = @{ fingerprints = @($fingerprint) }
ConvertTo-Json -InputObject $body -Depth 100 -Compress | curl.exe @http -X POST --data-binary "@-" "$baseUrl/office/corrections/revoke"
```

**HTTP 200** `{"step":"revoke","previous":"0x…"}`

| Bước API trả về | Thao tác của ứng dụng |
|---|---|
| `revoke` | Ký thu hồi mã `previous` bằng MetaMask. Khi ví trả mã giao dịch, gọi lại API với trường `revokeHash` để lưu mã. |
| `wait` | Chờ giao dịch đang xử lý, không ký lại. |
| `issue` | Máy chủ đã thấy bản gốc bị thu hồi. Giao diện đọc lại bản gốc rồi mới yêu cầu ký cấp đúng tệp chờ. |
| `confirm` | Bản mới đã được cấp. Đối soát qua `POST /office/confirm` mà không phát hành lại. |

API không giữ khóa riêng. Chỉ việc gọi cURL không thể thay cho giao dịch thu hồi của ví. Nếu gián đoạn, vào **Hồ sơ → Tiếp tục đính chính**. Khi bản gốc đã bị thu hồi nhưng chưa cấp bản mới, sinh viên tạm thời không có bản còn hiệu lực cho kỳ đó.

HTTP 403 khi sai ví, 404 khi ngoài phạm vi, 409 khi thiếu hồ sơ đính chính hợp lệ hoặc dữ liệu đã thay đổi. Hồ sơ chờ chưa có lý do phải được bổ sung ở bước 17 trước khi thu hồi.

Hợp đồng có hàm `replace` vẫn thay thế nguyên tử trong một giao dịch. Nếu giao dịch thất bại thì trạng thái bản gốc giữ nguyên.
