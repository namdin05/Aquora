// Domain event giữa các mô-đun (@nestjs/event-emitter). Mô-đun phát sự kiện không gọi trực tiếp mô-đun nghe.
// Phát: this.events.emit(EVENTS.invitationCreated, payload). Nghe: @OnEvent(EVENTS.invitationCreated) trong service.
import type { Id, OrgRole } from '@aquora/contracts';

export const EVENTS = {
  /** organizations phát; notifications tạo thông báo, organizations gửi email. */
  invitationCreated: 'invitation.created',
  /** assignments phát khi đóng bài; notifications báo kết quả cho người học. */
  assignmentClosed: 'assignment.closed',
  /** live phát mỗi khi trạng thái phiên đổi; Gateway (thêm sau, SCRUM-94) đẩy cho trình duyệt. */
  liveChanged: 'live.changed',
} as const;

export interface InvitationCreatedEvent {
  memberId: Id;
  orgId: Id;
  orgName: string;
  email: string;
  role: OrgRole;
  /** null ở TH2 (tài khoản chưa kích hoạt): chưa tạo thông báo trong ứng dụng, chỉ gửi email. */
  accountId: Id | null;
  invitedByName: string;
  /** Chỉ có ở TH2: token gốc để ghép liên kết kích hoạt trong email. */
  activationToken: string | null;
}

export interface AssignmentClosedEvent {
  assignmentId: Id;
  title: string;
  recipientIds: Id[];
}

export interface LiveChangedEvent {
  sessionId: Id;
  reason:
    | 'participant.joined'
    | 'participant.updated'
    | 'participant.left'
    | 'answer.received'
    | 'session.started'
    | 'question.opened'
    | 'question.locked'
    | 'session.ended';
}
