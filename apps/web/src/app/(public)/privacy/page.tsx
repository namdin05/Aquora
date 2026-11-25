import { PublicShell } from '@/shells/PublicShell';
import {
  LEGAL_TERMS_EFFECTIVE_DATE,
  LEGAL_TERMS_VERSION,
} from '@aquora/contracts';

export default function PrivacyPage() {
  return (
    <PublicShell width={900}>
      <article style={{ padding: 24 }}>
        <h1 className="h1">Chính sách quyền riêng tư</h1>
        <p>
          Phiên bản {LEGAL_TERMS_VERSION} · Hiệu lực{' '}
          {LEGAL_TERMS_EFFECTIVE_DATE}
        </p>
        <p>
          Áp dụng cho giáo viên, người học và khách tham gia quiz live tại
          HCMUS. Bản này được soạn theo{' '}
          <code>docs/operations/data-policy.md</code> và cần chủ sản phẩm cùng
          giảng viên hướng dẫn duyệt trước khi áp dụng chính thức.
        </p>
        <h2 className="h3">Dữ liệu và mục đích</h2>
        <p>
          Aquora xử lý email, tên hiển thị, vai trò tổ chức, lớp, mã sinh viên
          nếu được nhập, bài làm, câu trả lời, điểm, dữ liệu phiên live và thông
          tin điều khoản đã đồng ý để cung cấp đăng nhập, dạy học, chấm điểm và
          báo cáo. Khách vào live bằng PIN không cần email hay tài khoản.
        </p>
        <h2 className="h3">Ai được xem</h2>
        <p>
          Giáo viên xem dữ liệu lớp, bài và báo cáo thuộc phạm vi của mình.
          Người học xem dữ liệu và kết quả của mình theo trạng thái công bố.
          Email không hiển thị trong bảng xếp hạng hoặc quiz công khai.
        </p>
        <h2 className="h3">Lưu trữ và bên cung cấp</h2>
        <p>
          Dữ liệu ứng dụng lưu ở Supabase tại Singapore; API và giao diện được
          vận hành qua các nhà cung cấp nêu trong chính sách dữ liệu của dự án.
          Kết nối dùng HTTPS và quyền truy cập được giới hạn theo vai trò.
        </p>
        <h2 className="h3">Lưu giữ và quyền kiểm soát</h2>
        <p>
          Thời hạn lưu giữ cụ thể đang chờ chủ sản phẩm chốt trong chính sách dữ
          liệu. Bạn có thể tải dữ liệu JSON hoặc tự yêu cầu xoá tài khoản trong
          mục Tài khoản. Khi xoá, tên và email được ẩn danh; bản ghi kết quả
          được giữ để bảo toàn báo cáo của lớp. Một số trường hợp đang quản trị
          tổ chức, mở live, bài giao hoặc bài kiểm tra sẽ tạm thời không thể
          xoá.
        </p>
        <h2 className="h3">Liên hệ và cập nhật</h2>
        <p>
          Liên hệ nhóm quản lý Aquora/HCMUS để hỏi về dữ liệu cá nhân hoặc gửi
          yêu cầu. Phiên bản mới sẽ được thông báo và cần bạn đồng ý trước khi
          tiếp tục sử dụng khu vực làm việc.
        </p>
      </article>
    </PublicShell>
  );
}
