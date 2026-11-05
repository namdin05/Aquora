# Tổng quan kiến trúc

Trạng thái: **bản nháp**, mô tả những gì đã có trong `main`. Stack đầy đủ (frontend, realtime, hạ tầng) chưa chốt theo BRD §6.1; mỗi quyết định khi chốt được ghi thành một [ADR](../adr/README.md).

## Monorepo

Toàn bộ code nằm trong một monorepo **Nx** quản lý bằng **pnpm workspaces** (`apps/*`, `libs/shared/*`, `packages/*`). Mọi tác vụ chạy qua Nx (`pnpm nx <target> <project>`), CI dùng `nx affected` để chỉ kiểm tra project bị ảnh hưởng.

| Project                 | Loại            | Vai trò                                                                      |
| ----------------------- | --------------- | ---------------------------------------------------------------------------- |
| `apps/api`              | NestJS 11       | Backend HTTP, prefix `/api`, cổng mặc định `3333`. Build bằng webpack.       |
| `apps/api-e2e`          | Jest            | Test e2e gọi vào API đang chạy.                                              |
| `libs/shared/contracts` | Thư viện TS     | `@aquora/contracts`: hằng số, kiểu dùng chung giữa FE và BE.                 |
| `apps/docs`             | Astro Starlight | Site tài liệu này, build từ `docs/` và `DESIGN.md`, deploy lên GitHub Pages. |

## Sơ đồ phụ thuộc

```mermaid
flowchart LR
  subgraph Clients["Client (chưa có)"]
    T[Teacher web]
    L[Learner app]
    G[Guest live]
  end
  subgraph Monorepo
    API[apps/api<br/>NestJS]
    C[libs/shared/contracts<br/>@aquora/contracts]
    E2E[apps/api-e2e]
    D[apps/docs]
  end
  DB[(Supabase / Postgres<br/>đang tích hợp)]
  T & L & G -->|HTTP /api| API
  T & L & G -.->|dùng chung kiểu| C
  API --> C
  E2E -->|HTTP| API
  API -.-> DB
```

## Contracts dùng chung

`@aquora/contracts` là nơi duy nhất định nghĩa các trạng thái nghiệp vụ, mỗi trạng thái truy ngược về quy tắc trong BRD:

| Hằng số                 | Giá trị                                                  | Quy tắc BRD  |
| ----------------------- | -------------------------------------------------------- | ------------ |
| `USER_ROLES`            | `TEACHER`, `LEARNER`                                     | Q04          |
| `QUIZ_STATUSES`         | `DRAFT`, `PUBLISHED`                                     | RB-03        |
| `LIVE_SESSION_STATUSES` | `WAITING` → `RUNNING` → `ENDED` (không quay ngược)       | RB-05        |
| `ASSIGNMENT_STATUSES`   | `OPEN` → `CLOSED` (giáo viên đóng thủ công)              | RB-12        |
| `COMPLETION_STATUSES`   | `NOT_STARTED`, `IN_PROGRESS`, `SUBMITTED`, `AUTO_CLOSED` | RB-15, RB-30 |

## Đang làm

- Module quiz, lớp học và tích hợp Supabase cho `apps/api` (nhánh `feat/quizzes-module`).

## Chưa quyết định

- Framework frontend cho ba bề mặt Teacher / Learner / Guest.
- Cơ chế realtime cho phiên live (timer, số người đã trả lời).
- Nơi host API và database cho pilot.
