## Mục đích

<!-- PR này làm gì và vì sao? Link BRD/ADR/issue liên quan. -->

## Thay đổi chính

-

## Cách test

<!-- Lệnh đã chạy, kịch bản đã thử. -->

- [ ] `pnpm nx format:check`
- [ ] `pnpm nx affected -t lint test build typecheck`

## Checklist

- [ ] Tiêu đề PR theo Conventional Commits (`feat(scope): ...`)
- [ ] Không commit `.env`, secret hay key Supabase
- [ ] Có migration/RLS? Đã ghi rõ cách rollback
- [ ] Quyết định kỹ thuật lớn đã có ADR trong `docs/adr/`
