// Vai trò tài khoản (BRD Q04). Khách live không phải vai trò tài khoản.
export const USER_ROLES = ['TEACHER', 'LEARNER'] as const;
export type UserRole = (typeof USER_ROLES)[number];

// Vòng đời phiên live: CHỜ → ĐANG CHẠY → KẾT THÚC, không quay ngược (RB-05).
export const LIVE_SESSION_STATUSES = ['WAITING', 'RUNNING', 'ENDED'] as const;
export type LiveSessionStatus = (typeof LIVE_SESSION_STATUSES)[number];

// Vòng đời bài được giao: MỞ → ĐÓNG, giáo viên đóng thủ công (RB-12).
export const ASSIGNMENT_STATUSES = ['OPEN', 'CLOSED'] as const;
export type AssignmentStatus = (typeof ASSIGNMENT_STATUSES)[number];

// Trạng thái hoàn thành của người được giao (RB-15, RB-30).
// NOT_STARTED không có lượt làm nên không bị tính điểm 0.
export const COMPLETION_STATUSES = [
  'NOT_STARTED',
  'IN_PROGRESS',
  'SUBMITTED',
  'AUTO_CLOSED',
] as const;
export type CompletionStatus = (typeof COMPLETION_STATUSES)[number];

// Quiz chỉ mở được hoạt động khi đã xuất bản (RB-03).
export const QUIZ_STATUSES = ['DRAFT', 'PUBLISHED'] as const;
export type QuizStatus = (typeof QUIZ_STATUSES)[number];
