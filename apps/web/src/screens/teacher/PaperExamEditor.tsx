'use client';

import { useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  Lock,
  RefreshCw,
  Shuffle,
  Trash2,
} from 'lucide-react';
import type { PaperSheetLayout } from '@aquora/contracts';
import { useNavigate, useParams } from '@/lib/router';
import { TeacherShell } from '../../shells';
import {
  Badge,
  Button,
  Card,
  Dialog,
  Notice,
  SelectField,
  SkelCards,
  TextField,
  toast,
} from '../../ui';
import { P } from '../../routes';
import { errorMessage } from '../../lib/api';
import { useApiQuery } from '../../lib/query';
import { Gate } from './Gate';
import {
  deletePaperExam,
  downloadPaperExamPdf,
  downloadPaperSheetsPdf,
  getPaperExam,
  LAYOUT_CAPACITY,
  lockPaperExam,
  regeneratePaperVersions,
  updatePaperExam,
} from './paperApi';
import { PAPER_EXAM_STATUS } from './PaperExams';

export default function PaperExamEditor() {
  const { examId = '' } = useParams<{ examId: string }>();
  const navigate = useNavigate();

  const [busy, setBusy] = useState(false);
  const [confirmLock, setConfirmLock] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Form edit states for DRAFT
  const [title, setTitle] = useState<string | null>(null);
  const [layout, setLayout] = useState<PaperSheetLayout | null>(null);
  const [versionCount, setVersionCount] = useState<number | null>(null);

  const [activeVersionTab, setActiveVersionTab] = useState(0);

  const q = useApiQuery(['paper-exam', examId], () => getPaperExam(examId));

  const exam = q.data;

  // Initialize or synchronize local editable state with loaded exam data
  const curTitle = title ?? exam?.title ?? '';
  const curLayout = layout ?? exam?.layout ?? 'Q20';
  const curVersionCount = versionCount ?? exam?.versionCount ?? 1;

  const isDraft = exam?.status === 'DRAFT';
  const isModified =
    exam &&
    (curTitle !== exam.title ||
      curLayout !== exam.layout ||
      curVersionCount !== exam.versionCount);

  const handleSave = async () => {
    if (!exam || busy) return;
    setBusy(true);
    try {
      const updated = await updatePaperExam(exam.id, {
        title: curTitle,
        layout: curLayout,
        versionCount: curVersionCount,
      });
      q.setData(updated);
      toast('Đã lưu thay đổi bài kiểm tra.', 'success');
    } catch (e) {
      toast(errorMessage(e, 'Không lưu được bài kiểm tra.'), 'danger');
    } finally {
      setBusy(false);
    }
  };

  const handleRegenerateVersions = async () => {
    if (!exam || busy) return;
    setBusy(true);
    try {
      const updated = await regeneratePaperVersions(exam.id);
      q.setData(updated);
      toast('Đã trộn lại tất cả mã đề thành công.', 'success');
    } catch (e) {
      toast(errorMessage(e, 'Không thể trộn lại mã đề.'), 'danger');
    } finally {
      setBusy(false);
    }
  };

  const handleLock = async () => {
    if (!exam || busy) return;
    setBusy(true);
    try {
      const locked = await lockPaperExam(exam.id);
      q.setData(locked);
      setConfirmLock(false);
      toast(
        'Đã chốt đề thành công. Bây giờ có thể in và quét phiếu.',
        'success',
      );
    } catch (e) {
      toast(errorMessage(e, 'Không thể chốt đề.'), 'danger');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!exam || busy) return;
    setBusy(true);
    try {
      await deletePaperExam(exam.id);
      toast('Đã xoá bài kiểm tra giấy.', 'success');
      navigate(P.paperExams(exam.classId));
    } catch (e) {
      toast(errorMessage(e, 'Không thể xoá bài kiểm tra.'), 'danger');
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadExam = async (code: string) => {
    if (!exam) return;
    try {
      await downloadPaperExamPdf(exam.id, code);
    } catch (e) {
      toast(errorMessage(e, `Không tải được đề thi mã ${code}.`), 'danger');
    }
  };

  const handleDownloadSheets = async (kind: 'sheet' | 'roster-sheets') => {
    if (!exam) return;
    try {
      await downloadPaperSheetsPdf(exam.id, kind);
    } catch (e) {
      toast(errorMessage(e, 'Không tải được phiếu trả lời.'), 'danger');
    }
  };

  return (
    <TeacherShell
      active="Lớp"
      title={exam?.title ?? 'Chi tiết bài kiểm tra giấy'}
      sub={
        exam
          ? `Lớp: ${exam.className} · Tạo ngày ${new Date(exam.createdAt).toLocaleDateString('vi-VN')}`
          : undefined
      }
      actions={
        exam ? (
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <Button
              variant="secondary"
              icon={ArrowLeft}
              to={P.paperExams(exam.classId)}
            >
              Về danh sách
            </Button>
            {isDraft && (
              <>
                {isModified && (
                  <Button onClick={() => void handleSave()} disabled={busy}>
                    Lưu thay đổi
                  </Button>
                )}
                <Button
                  variant="secondary"
                  icon={RefreshCw}
                  onClick={() => void handleRegenerateVersions()}
                  disabled={busy}
                >
                  Trộn lại mã đề
                </Button>
                <Button
                  icon={Lock}
                  onClick={() => setConfirmLock(true)}
                  disabled={busy}
                >
                  Chốt đề
                </Button>
                <Button
                  variant="danger"
                  icon={Trash2}
                  onClick={() => setConfirmDelete(true)}
                  disabled={busy}
                >
                  Xoá bài
                </Button>
              </>
            )}
          </div>
        ) : undefined
      }
    >
      <Gate
        state={q.state}
        retry={q.retry}
        loading={
          <div style={{ display: 'grid', gap: 16 }}>
            <SkelCards n={2} />
          </div>
        }
        error={{ title: 'Không tải được thông tin bài kiểm tra giấy' }}
      >
        {exam && (
          <div style={{ display: 'grid', gap: 24 }}>
            {/* Status overview card */}
            <Card style={{ padding: 20 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 12,
                }}
              >
                <div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      marginBottom: 4,
                    }}
                  >
                    <span className="h3">{exam.title}</span>
                    <Badge bg={PAPER_EXAM_STATUS[exam.status].bg}>
                      {PAPER_EXAM_STATUS[exam.status].label}
                    </Badge>
                  </div>
                  <p className="sm muted">
                    Bố cục {exam.layout} (chứa tối đa{' '}
                    {LAYOUT_CAPACITY[exam.layout]} câu) ·{' '}
                    {exam.questions.length} câu hỏi hợp lệ ·{' '}
                    {exam.versions.length} mã đề
                  </p>
                </div>

                {exam.status === 'SCANNING' && (
                  <div
                    className="sm info"
                    style={{ display: 'flex', alignItems: 'center', gap: 6 }}
                  >
                    <CheckCircle2 size={16} />
                    <span>
                      Đề đã chốt. Sẵn sàng quét phiếu bằng app giảng viên.
                    </span>
                  </div>
                )}
              </div>

              {isDraft && (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                    gap: 16,
                    marginTop: 16,
                    paddingTop: 16,
                    borderTop: '1px solid var(--border)',
                  }}
                >
                  <TextField
                    label="Tên bài kiểm tra"
                    value={curTitle}
                    onChange={(e) => setTitle(e.target.value)}
                  />
                  <SelectField
                    label="Bố cục phiếu"
                    value={curLayout}
                    onChange={(e) =>
                      setLayout(e.target.value as PaperSheetLayout)
                    }
                    options={[
                      { value: 'Q20', label: 'Q20 (20 câu)' },
                      { value: 'Q40', label: 'Q40 (40 câu)' },
                      { value: 'Q60', label: 'Q60 (60 câu)' },
                    ]}
                  />
                  <SelectField
                    label="Số mã đề"
                    value={String(curVersionCount)}
                    onChange={(e) => setVersionCount(Number(e.target.value))}
                    options={[
                      { value: '1', label: '1 mã đề (101)' },
                      { value: '2', label: '2 mã đề (101, 102)' },
                      { value: '3', label: '3 mã đề (101 - 103)' },
                      { value: '4', label: '4 mã đề (101 - 104)' },
                    ]}
                  />
                </div>
              )}
            </Card>

            {/* In ấn & Tải PDF */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))',
                gap: 16,
              }}
            >
              {/* Xuất đề thi */}
              <Card style={{ padding: 20 }}>
                <h3
                  className="h4"
                  style={{
                    marginBottom: 8,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <Download size={18} /> Xuất PDF đề thi theo mã đề
                </h3>
                <p className="sm muted" style={{ marginBottom: 16 }}>
                  Mỗi mã đề có thứ tự câu và lựa chọn riêng (không in đáp án).
                </p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {exam.versions.map((v) => (
                    <Button
                      key={v.code}
                      variant="secondary"
                      onClick={() => void handleDownloadExam(v.code)}
                    >
                      Đề mã {v.code} (PDF)
                    </Button>
                  ))}
                </div>
              </Card>

              {/* Xuất phiếu trả lời */}
              <Card style={{ padding: 20 }}>
                <h3
                  className="h4"
                  style={{
                    marginBottom: 8,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <Download size={18} /> Xuất PDF phiếu trả lời Aquora
                </h3>
                <p className="sm muted" style={{ marginBottom: 16 }}>
                  Mẫu A4 chuẩn gồm 4 mốc góc nhận dạng, vùng QR và lưới tô MSSV,
                  mã đề.
                </p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  <Button
                    variant="secondary"
                    onClick={() => void handleDownloadSheets('sheet')}
                  >
                    Phiếu trống (1 trang)
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => void handleDownloadSheets('roster-sheets')}
                  >
                    Phiếu in sẵn cả lớp
                  </Button>
                </div>
              </Card>
            </div>

            {/* Cảnh báo câu hỏi bị loại */}
            {exam.excludedQuestions && exam.excludedQuestions.length > 0 && (
              <Notice
                tone="warning"
                title={`${exam.excludedQuestions.length} câu hỏi bị loại vì không phù hợp để chấm trên giấy:`}
              >
                <ul style={{ margin: '8px 0 0 20px', padding: 0 }}>
                  {exam.excludedQuestions.map((ex, i) => (
                    <li key={i} className="sm">
                      Câu #{ex.quizIndex + 1} ({ex.type}): {ex.text}
                    </li>
                  ))}
                </ul>
              </Notice>
            )}

            {/* Chi tiết các mã đề */}
            <Card style={{ padding: 20 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: 16,
                }}
              >
                <h3
                  className="h4"
                  style={{ display: 'flex', alignItems: 'center', gap: 6 }}
                >
                  <Shuffle size={18} /> Các mã đề thi ({exam.versions.length} mã
                  đề)
                </h3>
              </div>

              <div
                style={{
                  display: 'flex',
                  gap: 8,
                  marginBottom: 16,
                  borderBottom: '1px solid var(--border)',
                  paddingBottom: 8,
                }}
              >
                {exam.versions.map((v, idx) => (
                  <Button
                    key={v.code}
                    variant={activeVersionTab === idx ? 'primary' : 'ghost'}
                    onClick={() => setActiveVersionTab(idx)}
                  >
                    Mã đề {v.code}
                  </Button>
                ))}
              </div>

              {exam.versions[activeVersionTab] && (
                <div>
                  <p className="sm muted" style={{ marginBottom: 12 }}>
                    Thứ tự in{' '}
                    {exam.versions[activeVersionTab].questionOrder.length} câu
                    và thứ tự lựa chọn của mã{' '}
                    {exam.versions[activeVersionTab].code}:
                  </p>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns:
                        'repeat(auto-fill, minmax(180px, 1fr))',
                      gap: 8,
                    }}
                  >
                    {exam.versions[activeVersionTab].questionOrder.map(
                      (origQIdx, printIdx) => {
                        const optOrder =
                          exam.versions[activeVersionTab].optionOrders[
                            printIdx
                          ];
                        return (
                          <div
                            key={printIdx}
                            style={{
                              padding: '8px 12px',
                              background: 'var(--surface-bg, #f9fafb)',
                              borderRadius: 6,
                              fontSize: 13,
                            }}
                          >
                            <strong>Câu {printIdx + 1}</strong>: Câu gốc #
                            {origQIdx + 1}
                            {optOrder && (
                              <div className="sm muted">
                                Thứ tự đáp án: [{optOrder.join(', ')}]
                              </div>
                            )}
                          </div>
                        );
                      },
                    )}
                  </div>
                </div>
              )}
            </Card>

            {/* Danh sách câu hỏi */}
            <Card style={{ padding: 20 }}>
              <h3 className="h4" style={{ marginBottom: 16 }}>
                Nội dung câu hỏi ({exam.questions.length} câu)
              </h3>
              <div style={{ display: 'grid', gap: 16 }}>
                {exam.questions.map((qItem, idx) => (
                  <div
                    key={idx}
                    style={{
                      padding: 16,
                      borderRadius: 8,
                      border: '1px solid var(--border)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        marginBottom: 8,
                      }}
                    >
                      <strong>
                        Câu {idx + 1}: {qItem.text}
                      </strong>
                      <Badge bg="#EEF2F6">
                        {qItem.type ?? 'SINGLE_CHOICE'}
                      </Badge>
                    </div>

                    {'options' in qItem && Array.isArray(qItem.options) && (
                      <div
                        style={{
                          display: 'grid',
                          gridTemplateColumns:
                            'repeat(auto-fit, minmax(200px, 1fr))',
                          gap: 8,
                          marginTop: 8,
                        }}
                      >
                        {qItem.options.map((opt, oIdx) => {
                          const letter = String.fromCharCode(65 + oIdx);
                          const isCorrect =
                            'correctIndex' in qItem
                              ? qItem.correctIndex === oIdx
                              : 'correctIndexes' in qItem &&
                                  Array.isArray(qItem.correctIndexes)
                                ? qItem.correctIndexes.includes(oIdx)
                                : false;
                          return (
                            <div
                              key={oIdx}
                              style={{
                                padding: '6px 10px',
                                borderRadius: 4,
                                background: isCorrect
                                  ? 'var(--success-bg, #EDFDF5)'
                                  : 'var(--surface-bg, #f9fafb)',
                                border: isCorrect
                                  ? '1px solid var(--success-border, #A7F3D0)'
                                  : '1px solid transparent',
                                fontSize: 13,
                              }}
                            >
                              <strong>{letter}.</strong> {opt}{' '}
                              {isCorrect && '✓'}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {qItem.type === 'TRUE_FALSE' && (
                      <div style={{ display: 'flex', gap: 12, marginTop: 8 }}>
                        <span className="sm">
                          Đáp án đúng:{' '}
                          <strong>
                            {'correct' in qItem && qItem.correct
                              ? 'Đúng'
                              : 'Sai'}
                          </strong>
                        </span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          </div>
        )}
      </Gate>

      {/* Confirmation lock dialog */}
      {confirmLock && (
        <Dialog
          title="Chốt đề kiểm tra giấy?"
          onClose={() => setConfirmLock(false)}
          actions={
            <>
              <Button
                variant="ghost"
                onClick={() => setConfirmLock(false)}
                disabled={busy}
              >
                Huỷ
              </Button>
              <Button onClick={() => void handleLock()} disabled={busy}>
                Xác nhận chốt đề
              </Button>
            </>
          }
        >
          <p>
            Sau khi chốt đề, trạng thái sẽ chuyển sang{' '}
            <strong>Đang nhận phiếu</strong>. Bạn sẽ không thể thay đổi bố cục,
            số mã đề hoặc trộn lại câu hỏi nữa, vì các đề thi và phiếu trả lời
            đã được in ấn theo các mã đề này.
          </p>
        </Dialog>
      )}

      {/* Confirmation delete dialog */}
      {confirmDelete && (
        <Dialog
          title="Xoá bài kiểm tra giấy?"
          onClose={() => setConfirmDelete(false)}
          actions={
            <>
              <Button
                variant="ghost"
                onClick={() => setConfirmDelete(false)}
                disabled={busy}
              >
                Huỷ
              </Button>
              <Button
                variant="danger"
                onClick={() => void handleDelete()}
                disabled={busy}
              >
                Xác nhận xoá
              </Button>
            </>
          }
        >
          <p>
            Bạn có chắc chắn muốn xoá bài kiểm tra này? Thao tác này không thể
            hoàn tác.
          </p>
        </Dialog>
      )}
    </TeacherShell>
  );
}
