import { defineMessages } from '@aquora/web-core/i18n';

/**
 * Chữ riêng của trang quản trị (ADR-0009): khung, đăng nhập, trang không có quyền, đồng ý
 * điều khoản (chép từ g-privacy của web). Tên mục thanh bên, chữ đăng nhập
 * chung (ô email, mật khẩu, lỗi Supabase) lấy từ nhóm dùng chung a-shell, a-auth ở @aquora/web-core.
 */
export const admin = defineMessages(
  {
    product: 'Quản trị',
    groupPlatform: 'Nền tảng',
    openWeb: 'Mở Aquora',
    openWebHint: 'Sang trang học và dạy (đăng nhập riêng)',
    login: {
      title: 'Đăng nhập trang quản trị',
      sub: 'Dành cho quản trị tổ chức và quản trị nền tảng. Dùng tài khoản Aquora của bạn.',
      notAdminHint:
        'Giảng viên và người học dùng trang Aquora, không đăng nhập ở đây.',
      toWeb: 'Sang trang Aquora',
    },
    noAccess: {
      title: 'Tài khoản này không có quyền quản trị',
      text: 'Trang quản trị chỉ dành cho quản trị tổ chức và quản trị nền tảng. Bạn đang đăng nhập bằng {email}. Dùng Aquora để học, dạy và soạn quiz, hoặc đăng nhập bằng tài khoản quản trị.',
      orgTitle: 'Trang này dành cho Quản trị tổ chức',
      orgText:
        'Thành viên và lời mời của tổ chức chỉ Quản trị tổ chức quản lý được; tài khoản {email} chưa có vai trò này. Nhờ quản trị viên của trường nếu cần.',
      platformTitle: 'Trang này dành cho Quản trị nền tảng',
      platformText:
        'Hàng chờ duyệt, báo cáo và nhật ký chỉ đội vận hành Aquora dùng được; tài khoản {email} chưa được cấp quyền này.',
      toWeb: 'Sang trang Aquora',
      switchAccount: 'Đăng nhập tài khoản khác',
      home: 'Về trang quản trị',
    },
    consent: {
      title: 'Điều khoản đã được cập nhật',
      body: 'Để tiếp tục sử dụng Aquora, vui lòng xem Điều khoản sử dụng và Chính sách quyền riêng tư phiên bản {version}.',
      terms: 'Điều khoản sử dụng',
      privacy: 'Chính sách quyền riêng tư',
      accept: 'Tôi đã đọc và đồng ý',
      failed: 'Chưa thể ghi nhận đồng ý.',
    },
  },
  {
    product: 'Admin',
    groupPlatform: 'Platform',
    openWeb: 'Open Aquora',
    openWebHint: 'Go to the learning and teaching site (separate sign-in)',
    login: {
      title: 'Sign in to Aquora admin',
      sub: 'For organization admins and platform admins. Use your Aquora account.',
      notAdminHint:
        'Teachers and learners use the Aquora site and do not sign in here.',
      toWeb: 'Go to Aquora',
    },
    noAccess: {
      title: 'This account has no admin access',
      text: 'The admin site is only for organization admins and platform admins. You are signed in as {email}. Use Aquora to learn, teach and write quizzes, or sign in with an admin account.',
      orgTitle: 'This page is for organization admins',
      orgText:
        'Only organization admins can manage members and invitations; {email} does not have this role. Ask your school administrator if you need changes.',
      platformTitle: 'This page is for platform admins',
      platformText:
        'Only the Aquora operations team can use the review queues, reports and audit log; {email} does not have this access.',
      toWeb: 'Go to Aquora',
      switchAccount: 'Sign in with another account',
      home: 'Back to admin home',
    },
    consent: {
      title: 'The terms have changed',
      body: 'To continue using Aquora, review the Terms of use and Privacy policy, version {version}.',
      terms: 'Terms of use',
      privacy: 'Privacy policy',
      accept: 'I have read and agree',
      failed: 'We could not record your consent.',
    },
  },
);
