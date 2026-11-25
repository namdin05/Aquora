import { PublicShell } from '@/shells/PublicShell';
import {
  LEGAL_TERMS_EFFECTIVE_DATE,
  LEGAL_TERMS_VERSION,
} from '@aquora/contracts';

export default function TermsPage() {
  return (
    <PublicShell width={900}>
      <article style={{ padding: 24 }}>
        <h1 className="h1">Điều khoản sử dụng</h1>
        <p>
          Phiên bản {LEGAL_TERMS_VERSION} · Hiệu lực{' '}
          {LEGAL_TERMS_EFFECTIVE_DATE}
        </p>
        <p>
          Khi sử dụng Aquora, bạn đồng ý dùng nền tảng cho hoạt động dạy và học
          hợp pháp, cung cấp thông tin chính xác và bảo vệ thông tin đăng nhập
          của mình.
        </p>
        <h2 className="h3">Tài khoản và nội dung</h2>
        <p>
          Bạn chịu trách nhiệm với hoạt động trên tài khoản và nội dung mình
          tạo. Không đăng tải nội dung vi phạm pháp luật, quyền của người khác
          hoặc gây mất an toàn cho người dùng.
        </p>
        <h2 className="h3">Dữ liệu và quyền của bạn</h2>
        <p>
          Aquora xử lý dữ liệu để xác thực, vận hành lớp học, tổ chức quiz, chấm
          điểm và cung cấp báo cáo. Bạn có thể xem Chính sách quyền riêng tư,
          tải bản sao dữ liệu và yêu cầu xoá tài khoản trong mục Tài khoản.
        </p>
        <h2 className="h3">Thay đổi và liên hệ</h2>
        <p>
          Khi điều khoản thay đổi, Aquora sẽ yêu cầu bạn xem và đồng ý phiên bản
          mới trước khi tiếp tục vào khu vực làm việc. Liên hệ nhóm quản lý
          Aquora/HCMUS để gửi yêu cầu hỗ trợ.
        </p>
      </article>
    </PublicShell>
  );
}
