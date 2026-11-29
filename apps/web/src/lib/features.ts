/**
 * Cờ tính năng của web, đọc lúc build từ biến NEXT_PUBLIC_*.
 *
 * - `paperExams`: bài kiểm tra giấy (trắc nghiệm F21, tự luận F28 đến F30). Cần app giảng viên để quét phiếu, mà app
 *   thuộc v1.1, nên bản v1.0 ẩn mọi lối vào và trả 404 cho các trang này. Đặt `NEXT_PUBLIC_PAPER_EXAMS=on` để bật.
 */
export const FEATURES = {
  paperExams: process.env.NEXT_PUBLIC_PAPER_EXAMS?.trim() === 'on',
} as const;
