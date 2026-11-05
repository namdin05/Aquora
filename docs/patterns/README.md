# Design pattern và quy ước code

Trạng thái: **bản nháp**. Ghi lại pattern đã dùng trong code; pattern mới được thêm khi được áp dụng lần đầu (kèm ADR nếu có đánh đổi lớn).

## Trạng thái nghiệp vụ là hằng số trong contracts

Mỗi tập trạng thái khai báo một lần trong `@aquora/contracts` dưới dạng mảng `as const`, kiểu TypeScript suy ra từ mảng:

```ts
// Vòng đời phiên live: CHỜ → ĐANG CHẠY → KẾT THÚC, không quay ngược (RB-05).
export const LIVE_SESSION_STATUSES = ['WAITING', 'RUNNING', 'ENDED'] as const;
export type LiveSessionStatus = (typeof LIVE_SESSION_STATUSES)[number];
```

- Mảng dùng được lúc chạy (validate, vẽ dropdown), kiểu dùng lúc biên dịch; không bao giờ lệch nhau.
- Comment ghi mã quy tắc BRD để truy ngược.
- FE và BE cùng import, không tự định nghĩa lại chuỗi trạng thái.

## Mỗi tính năng là một Nest module

Backend chia theo tính năng nghiệp vụ (quiz, lớp, phiên live…; áp dụng từ module quiz và lớp đang làm), mỗi tính năng một module NestJS gồm controller, service và DTO riêng, đăng ký vào `AppModule`. Controller chỉ nhận và trả dữ liệu; quy tắc nghiệp vụ nằm trong service.

## Cần bổ sung

- Xử lý lỗi và định dạng response lỗi thống nhất.
- Validate DTO.
- Truy cập dữ liệu và phân quyền theo chủ sở hữu (BRD 7.2 "phạm vi truy cập tối thiểu").
- Idempotency cho thao tác gửi câu trả lời / nộp bài (BR-07, BR-08).
