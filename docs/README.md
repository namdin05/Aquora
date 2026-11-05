# Tài liệu dự án Aquora (IAP)

Toàn bộ tài liệu được build thành site tại **https://namdin05.github.io/Aquora/** (`apps/docs`, xem [ADR 0001](adr/0001-docs-site-github-pages.md)). Site **công khai**: không ghi secret hay dữ liệu thật vào các file ở đây.

- `brd/` — Đặc tả yêu cầu nghiệp vụ (BRD). Bản hiện tại: `IAP_BRD_MVP_v0.4.md` (v0.3 giữ lại để đối chiếu).
- `srs/` — Đặc tả yêu cầu phần mềm theo từng lát cắt.
- `features/` — Danh mục tính năng, truy ngược về mã BRD.
- `architecture/` — Kiến trúc hệ thống.
- `patterns/` — Design pattern và quy ước code.
- `adr/` — Architecture Decision Records: mỗi quyết định kỹ thuật có đánh đổi quan trọng ghi một file `NNNN-tieu-de.md`.
- `design/` — Khảo sát skill AI cho design FE/Figma, kế hoạch tái cấu trúc design cho MVP và đối chiếu file Figma hiện tại. Foundations: `DESIGN.md` ở gốc repo.

Thêm trang mới: tạo file `.md` trong thư mục tương ứng (dòng `# Tiêu đề` đầu tiên thành tiêu đề trang; `README.md` thành trang mở đầu của mục). Xem trước: `pnpm nx dev @aquora/docs`.
