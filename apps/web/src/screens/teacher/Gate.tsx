'use client';

import { Navigate } from '@/lib/router';
import { ErrorState } from '../../ui';
import { P } from '../../routes';
import { useMe } from '../../lib/session';
import type { QueryState } from '../../lib/query';
import { isApiError } from '../../lib/api';
import { useT } from '../../lib/i18n';
import { dTeacherShared } from '../../lib/i18n/messages/d-teacher-shared';

/** Chọn thân trang theo trạng thái truy vấn: đang tải, lỗi, rỗng hoặc có dữ liệu. */
export function Gate({
  state,
  retry,
  loading,
  empty,
  error,
  children,
}: {
  state: QueryState;
  retry: () => void;
  loading: React.ReactNode;
  empty?: React.ReactNode;
  error?: { title: string; text?: string };
  children: React.ReactNode;
}) {
  const t = useT(dTeacherShared);
  if (state === 'loading') return <>{loading}</>;
  if (state === 'error')
    return (
      <ErrorState
        title={error?.title}
        text={error?.text ?? t('gate.errorText')}
        onRetry={retry}
      />
    );
  if (state === 'empty' && empty) return <>{empty}</>;
  return <>{children}</>;
}

/** Chỉ chủ sở hữu thấy dữ liệu: người khác sang trang Không có quyền (RB-19). */
export function useIsOwner(ownerId: string | undefined) {
  const me = useMe();
  return !!me && ownerId === me.id;
}

/**
 * Sang trang Không có quyền theo mã lỗi API: thiếu vai trò Giảng viên trong tổ chức (ORG_ROLE_REQUIRED, RB-46)
 * thì báo cần vai trò; còn lại là nội dung của giảng viên khác (NOT_OWNER, RB-19): `class` cho màn lớp,
 * `generic` cho bài giao, báo cáo.
 */
export function Forbidden({
  error,
  kind = 'generic',
}: {
  error?: unknown;
  kind?: 'class' | 'generic';
}) {
  const to = isApiError(error, 'ORG_ROLE_REQUIRED')
    ? P.forbiddenNeed('teacher')
    : kind === 'class'
      ? P.forbiddenClass
      : P.forbiddenGeneric;
  return <Navigate to={to} replace />;
}
