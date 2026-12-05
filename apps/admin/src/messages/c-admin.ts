import { defineMessages } from '@aquora/web-core/i18n';

/** Màn quản trị tổ chức ở trang quản trị: thành viên, mời thành viên, nhãn vai trò. */
export const cAdmin = defineMessages(
  {
    role: {
      ADMIN: 'Quản trị',
      TEACHER: 'Giảng viên',
      LEARNER: 'Người học',
    },
    invite: {
      kind: {
        TH1: {
          note: 'Đã có tài khoản · nhận email và thông báo trong app',
          tag: 'TH1 · Mời',
        },
        TH2: {
          note: 'Chưa có tài khoản · tạo tài khoản, gửi liên kết kích hoạt',
          tag: 'TH2 · Tạo',
        },
        INVALID: {
          note: 'Chưa đúng định dạng email',
          tag: 'Sai',
        },
        BUSY: {
          note: 'Tài khoản này đang dùng để dạy hoặc học. Quản trị cần email riêng',
          tag: 'Không mời',
        },
        ADMIN: {
          note: 'Đây là tài khoản quản trị, không mời làm Giảng viên hay Người học',
          tag: 'Không mời',
        },
        SKIP: {
          note: 'Đã là thành viên hoặc đang có lời mời, sẽ bỏ qua',
          tag: 'Bỏ qua',
        },
        FAILED: {
          note: 'Chưa gửi được lời mời cho email này, thử gửi lại sau',
          tag: 'Lỗi',
        },
      },
      previewFailed: 'Chưa xem trước được danh sách email.',
      tooMany: 'Mỗi lần mời tối đa {max} email. Bớt email rồi gửi lại.',
      invalidAt: 'Email thứ {n} chưa đúng định dạng. Sửa rồi gửi lại.',
      nothingToSend: 'Không có email nào cần mời. Danh sách đã thay đổi.',
      sentOne: 'Đã gửi lời mời',
      sentMany: 'Đã gửi {count} lời mời',
      failedSome: 'Chưa gửi được lời mời cho {count} email. Thử gửi lại sau.',
      authNotConfigured:
        'Máy chủ chưa cấu hình dịch vụ đăng nhập nên chưa tạo được tài khoản cho email mới (TH2). Chỉ mời được email đã có tài khoản.',
      sendFailed: 'Chưa gửi được lời mời.',
      title: 'Mời thành viên',
      sendCount: 'Gửi lời mời ({count})',
      send: 'Gửi lời mời',
      emailsLabel: 'Email (mỗi dòng một email)',
      roleLabel: 'Vai trò trong tổ chức',
      roleHint:
        'Giảng viên và Người học đổi qua lại được. Quản trị là tài khoản riêng.',
      offline: 'Đang mất kết nối. Chờ kết nối lại rồi gửi lời mời.',
      preview: 'Xem trước · {count} email',
    },
    members: {
      roleSub: {
        ADMIN: 'Tài khoản quản trị riêng: chỉ mời và quản lý thành viên.',
        TEACHER:
          'Phân nhóm trong tổ chức; vẫn soạn quiz và tổ chức live như mọi tài khoản thường.',
        LEARNER: 'Phân nhóm trong tổ chức.',
      },
      head: {
        name: 'Tên',
        email: 'Email',
        role: 'Vai trò',
        status: 'Trạng thái',
      },
      invite: 'Mời thành viên',
      roleSaved: 'Đã lưu vai trò',
      roleSaveFailed: 'Chưa lưu được vai trò.',
      needAdmin: 'Tổ chức cần ít nhất một quản trị viên.',
      reinvited: 'Đã mời lại',
      resent: 'Đã gửi lại lời mời',
      resendFailed: 'Chưa gửi lại được lời mời.',
      removed: 'Đã loại {name} khỏi tổ chức',
      removeFailed: 'Chưa loại được thành viên.',
      loadErrorTitle: 'Không tải được danh sách thành viên',
      loadErrorText:
        'Máy chủ không phản hồi. Dữ liệu của bạn không bị mất; kiểm tra mạng rồi bấm Thử lại.',
      emptyTitle: 'Chưa có thành viên nào',
      emptyText:
        'Mời đồng nghiệp và người học bằng email. Email đã có tài khoản nhận lời mời; email chưa có sẽ được tạo tài khoản và kích hoạt.',
      statMembers: 'Thành viên',
      statMembersSub: 'đã tham gia',
      statPending: 'Chờ chấp nhận',
      statPendingSub: 'đã có tài khoản (TH1)',
      statInactive: 'Chưa kích hoạt',
      statInactiveSub: 'tài khoản do tổ chức tạo (TH2)',
      statDeclined: 'Đã từ chối',
      searchPlaceholder: 'Tìm theo tên hoặc email',
      filterLabel: 'Lọc theo vai trò',
      all: 'Tất cả',
      roleOf: 'Vai trò của {name}',
      adminFixed: 'Quản trị là tài khoản riêng, không đổi vai trò.',
      expiredOn: 'Hết hạn {date}',
      resend: 'Gửi lại',
      reinvite: 'Mời lại',
      moreActions: 'Thêm hành động cho {name}',
      noMatch: 'Không có thành viên phù hợp. Thử đổi từ khoá hoặc bộ lọc.',
      pageInfo: 'Trang {page}/{pages} · {total} thành viên',
      prevPage: 'Trang trước',
      nextPage: 'Trang sau',
      roleNote:
        'Vai trò chỉ dùng để phân nhóm trong tổ chức. Mọi tài khoản, trong hay ngoài tổ chức, đều soạn quiz, tổ chức live, giao bài và làm bài.',
      title: 'Thành viên',
      offlineSub:
        'Chưa thể mời hay đổi vai trò. Dữ liệu đang xem là bản đã tải.',
      actions: 'Hành động',
      changeRole: 'Đổi vai trò',
      remove: 'Loại khỏi tổ chức',
      lastAdmin: 'Quản trị viên cuối cùng không thể bị loại.',
      removeTitle: 'Loại {name} khỏi tổ chức?',
      removeText:
        'Quiz, lớp và kết quả do bạn ấy tạo vẫn được giữ; chỉ gỡ vai trò trong tổ chức. Bạn ấy có thể được mời lại sau.',
      roleTitle: 'Đổi vai trò của {name}',
      saveRole: 'Lưu vai trò',
      lastAdminBlocked:
        'Tổ chức cần ít nhất một quản trị viên. Chọn người khác làm quản trị trước khi đổi vai trò này.',
      roleDialogNote:
        'Giảng viên và Người học chỉ dùng để phân nhóm; đổi qua lại không đổi quyền với quiz, lớp hay kết quả của họ. Quản trị là tài khoản riêng: muốn đổi thì loại khỏi tổ chức rồi mời tài khoản khác.',
    },
  },
  {
    role: {
      ADMIN: 'Admin',
      TEACHER: 'Teacher',
      LEARNER: 'Learner',
    },
    invite: {
      kind: {
        TH1: {
          note: 'Has an account · gets an email and an in-app notification',
          tag: 'TH1 · Invite',
        },
        TH2: {
          note: 'No account · an account is created and an activation link sent',
          tag: 'TH2 · Create',
        },
        INVALID: {
          note: 'Invalid email format',
          tag: 'Invalid',
        },
        BUSY: {
          note: 'This account is used for teaching or learning. Admins need a separate email',
          tag: "Won't invite",
        },
        ADMIN: {
          note: "This is an admin account and can't be invited as a Teacher or Learner",
          tag: "Won't invite",
        },
        SKIP: {
          note: 'Already a member or has a pending invitation; will be skipped',
          tag: 'Skipped',
        },
        FAILED: {
          note: "Couldn't send the invitation to this email. Try again later",
          tag: 'Failed',
        },
      },
      previewFailed: "Couldn't preview the email list.",
      tooMany:
        'You can invite up to {max} emails at a time. Remove some, then send again.',
      invalidAt: 'Email #{n} has an invalid format. Fix it, then send again.',
      nothingToSend: 'No emails need an invitation. The list has changed.',
      sentOne: 'Invitation sent',
      sentMany: '{count} invitations sent',
      failedSome:
        "Couldn't send invitations to {count} emails. Try again later.",
      authNotConfigured:
        "The server hasn't set up the sign-in service, so accounts can't be created for new emails (TH2). Only emails with an existing account can be invited.",
      sendFailed: "Couldn't send the invitations.",
      title: 'Invite members',
      sendCount: 'Send invitations ({count})',
      send: 'Send invitations',
      emailsLabel: 'Emails (one per line)',
      roleLabel: 'Role in the organization',
      roleHint:
        'Teacher and Learner can be switched. Admin is a separate account.',
      offline:
        "You're offline. Wait for the connection to return, then send the invitations.",
      preview: 'Preview · {count, plural, one {# email} other {# emails}}',
    },
    members: {
      roleSub: {
        ADMIN: 'Dedicated admin account: only invites and manages members.',
        TEACHER:
          'Grouping within the organization; can still create quizzes and host live sessions like any regular account.',
        LEARNER: 'Grouping within the organization.',
      },
      head: {
        name: 'Name',
        email: 'Email',
        role: 'Role',
        status: 'Status',
      },
      invite: 'Invite members',
      roleSaved: 'Role saved',
      roleSaveFailed: "Couldn't save the role.",
      needAdmin: 'The organization needs at least one admin.',
      reinvited: 'Invited again',
      resent: 'Invitation resent',
      resendFailed: "Couldn't resend the invitation.",
      removed: 'Removed {name} from the organization',
      removeFailed: "Couldn't remove the member.",
      loadErrorTitle: "Couldn't load the member list",
      loadErrorText:
        "The server isn't responding. Your data isn't lost; check your connection, then select Try again.",
      emptyTitle: 'No members yet',
      emptyText:
        'Invite colleagues and learners by email. Emails with an account receive an invitation; emails without one get a new account to activate.',
      statMembers: 'Members',
      statMembersSub: 'joined',
      statPending: 'Pending',
      statPendingSub: 'has an account (TH1)',
      statInactive: 'Not activated',
      statInactiveSub: 'account created by the organization (TH2)',
      statDeclined: 'Declined',
      searchPlaceholder: 'Search by name or email',
      filterLabel: 'Filter by role',
      all: 'All',
      roleOf: 'Role of {name}',
      adminFixed: "Admin is a separate account; the role can't be changed.",
      expiredOn: 'Expired {date}',
      resend: 'Resend',
      reinvite: 'Invite again',
      moreActions: 'More actions for {name}',
      noMatch: 'No matching members. Try a different keyword or filter.',
      pageInfo: 'Page {page}/{pages} · Members: {total}',
      prevPage: 'Previous page',
      nextPage: 'Next page',
      roleNote:
        'Roles are only for grouping within the organization. Every account, in or out of an organization, can create quizzes, host live sessions, assign work and take assignments.',
      title: 'Members',
      offlineSub:
        "You can't invite or change roles right now. You're viewing the data already loaded.",
      actions: 'Actions',
      changeRole: 'Change role',
      remove: 'Remove from organization',
      lastAdmin: "The last admin can't be removed.",
      removeTitle: 'Remove {name} from the organization?',
      removeText:
        'Quizzes, classes and results they created are kept; only their role in the organization is removed. They can be invited again later.',
      roleTitle: 'Change role for {name}',
      saveRole: 'Save role',
      lastAdminBlocked:
        'The organization needs at least one admin. Make someone else an admin before changing this role.',
      roleDialogNote:
        "Teacher and Learner are only for grouping; switching doesn't change their access to their quizzes, classes or results. Admin is a separate account: to change it, remove them from the organization and invite another account.",
    },
  },
);
