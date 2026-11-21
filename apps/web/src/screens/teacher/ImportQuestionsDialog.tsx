'use client';

import { useState, type ChangeEvent } from 'react';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  HelpCircle,
  TriangleAlert,
  Upload,
} from 'lucide-react';
import {
  MAX_IMPORT_FILE_BYTES,
  type ImportQuestionsPreviewResponse,
  type QuizDetail,
} from '@aquora/contracts';
import { errorMessage } from '../../lib/api';
import {
  Button,
  Dialog,
  Ic,
  LETTERS,
  Notice,
  TextField,
  toast,
} from '../../ui';
import { quizApi } from './quizApi';

interface ImportQuestionsDialogProps {
  /** Truyền `quizId` khi thêm vào cuối quiz nháp đang mở (T-02); bỏ trống khi tạo quiz mới (T-01). */
  quizId?: string;
  /** Gọi trước khi gửi lệnh nhập vào `quizId` (để lưu nháp đang dở trên Editor). */
  onBeforeImport?: () => Promise<void>;
  onImported: (quiz: QuizDetail) => void;
  onClose: () => void;
}

const SAMPLE_QUESTIONS = [
  {
    type: 'SINGLE_CHOICE',
    text: 'Độ phức tạp tìm kiếm trung bình trên cây tìm kiếm nhị phân cân bằng (AVL)?',
    options: ['O(1)', 'O(log n)', 'O(n)', 'O(n log n)'],
    correctAnswer: 'B',
  },
  {
    type: 'SINGLE_CHOICE',
    text: 'Cấu trúc dữ liệu nào hoạt động theo nguyên tắc LIFO (vào sau ra trước)?',
    options: ['Queue', 'Stack', 'Linked List', 'Hash Table'],
    correctAnswer: 'B',
  },
  {
    type: 'SINGLE_CHOICE',
    text: 'Trong thuật toán sắp xếp nhanh (QuickSort), trường hợp xấu nhất có độ phức tạp là gì?',
    options: ['O(n)', 'O(n log n)', 'O(n^2)', 'O(log n)'],
    correctAnswer: 'C',
  },
];

/** Hộp thoại Nhập câu hỏi từ file .json, .csv, .xlsx kèm hướng dẫn định dạng và file mẫu (F9, SCRUM-144). */
export function ImportQuestionsDialog({
  quizId,
  onBeforeImport,
  onImported,
  onClose,
}: ImportQuestionsDialogProps) {
  const [showGuide, setShowGuide] = useState(false);
  const [fileName, setFileName] = useState('');
  const [contentBase64, setContentBase64] = useState('');
  const [title, setTitle] = useState('');
  const [preview, setPreview] = useState<ImportQuestionsPreviewResponse | null>(
    null,
  );
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [importing, setImporting] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setFileError(null);
    setPreview(null);

    if (file.size === 0) {
      setFileError('File rỗng, không có dữ liệu.');
      return;
    }
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      setFileError('File vượt quá giới hạn 2 MB.');
      return;
    }

    setLoadingPreview(true);
    try {
      const base64 = await readFileAsBase64(file);
      const res = await quizApi.previewImport({
        fileName: file.name,
        contentBase64: base64,
      });
      setFileName(file.name);
      setContentBase64(base64);
      setPreview(res);
      if (!quizId) setTitle(res.suggestedTitle);
    } catch (err) {
      setFileError(
        errorMessage(err, 'Không đọc được file. Hãy kiểm tra lại định dạng.'),
      );
    } finally {
      setLoadingPreview(false);
    }
  };

  const confirmImport = async () => {
    if (!preview || preview.errorCount > 0 || importing) return;
    setImporting(true);
    try {
      if (onBeforeImport) await onBeforeImport();
      const quiz = quizId
        ? await quizApi.importQuestionsToQuiz(quizId, {
            fileName,
            contentBase64,
          })
        : await quizApi.importNewQuiz({
            fileName,
            contentBase64,
            title: title.trim() || undefined,
          });
      toast(`Đã nhập ${preview.validCount} câu hỏi từ file`);
      onImported(quiz);
    } catch (err) {
      toast(
        errorMessage(err, 'Chưa nhập được câu hỏi. Hãy thử lại.'),
        'danger',
      );
      setImporting(false);
    }
  };

  const canImport =
    !!preview &&
    preview.errorCount === 0 &&
    preview.validCount > 0 &&
    !importing;

  return (
    <Dialog
      title={
        quizId
          ? 'Nhập thêm câu hỏi từ file'
          : 'Tạo quiz mới bằng cách nhập từ file'
      }
      onClose={onClose}
      actions={
        <>
          <Button variant="ghost" onClick={onClose} disabled={importing}>
            Huỷ
          </Button>
          <Button
            icon={Upload}
            onClick={confirmImport}
            disabled={!canImport || loadingPreview}
          >
            {importing
              ? 'Đang nhập…'
              : preview && preview.errorCount === 0
                ? `Nhập ${preview.validCount} câu hỏi`
                : 'Nhập câu hỏi'}
          </Button>
        </>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 8,
            flexWrap: 'wrap',
          }}
        >
          <span className="sm muted">
            Hỗ trợ <strong>.json</strong>, <strong>.csv (UTF-8)</strong>,{' '}
            <strong>.xlsx</strong> (sheet đầu tiên). Tối đa 2 MB và 200 câu/lần.
          </span>
          <Button
            size="sm"
            variant="ghost"
            icon={HelpCircle}
            onClick={() => setShowGuide((v) => !v)}
          >
            {showGuide ? 'Ẩn hướng dẫn' : 'Hướng dẫn định dạng'}
          </Button>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <Button
            size="sm"
            variant="secondary"
            icon={Download}
            onClick={() => downloadSampleJson()}
          >
            Tải mẫu .json
          </Button>
          <Button
            size="sm"
            variant="secondary"
            icon={Download}
            onClick={() => downloadSampleCsv()}
          >
            Tải mẫu .csv
          </Button>
          <Button
            size="sm"
            variant="secondary"
            icon={Download}
            onClick={() => downloadSampleXlsx()}
          >
            Tải mẫu .xlsx
          </Button>
        </div>

        {showGuide && (
          <div
            style={{
              padding: 12,
              borderRadius: 12,
              background: 'var(--bg-muted, #f8fafc)',
              border: '1px solid var(--border)',
              fontSize: 13,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <strong>Cấu trúc cột tối thiểu (dòng 1 là tiêu đề):</strong>
            <ul style={{ margin: 0, paddingLeft: 18, lineHeight: 1.5 }}>
              <li>
                <code>type</code> (hoặc <code>loại câu</code>): dùng{' '}
                <code>SINGLE_CHOICE</code> (sẵn sàng mở rộng cho Sprint 2).
              </li>
              <li>
                <code>text</code> (hoặc <code>nội dung câu</code>): tối đa 500
                ký tự.
              </li>
              <li>
                <code>optionA</code>, <code>optionB</code>, <code>optionC</code>
                , <code>optionD</code>: đủ 4 lựa chọn không trống, mỗi lựa chọn
                tối đa 200 ký tự.
              </li>
              <li>
                <code>correctAnswer</code> (hoặc <code>đáp án đúng</code>): ghi{' '}
                <code>A</code>, <code>B</code>, <code>C</code>, <code>D</code>{' '}
                hoặc <code>1</code>..<code>4</code>.
              </li>
            </ul>
            <span className="muted">
              File lỗi bất kỳ dòng nào sẽ không được nhập để tránh dữ liệu dở
              dang.
            </span>
          </div>
        )}

        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 8,
            padding: '18px 14px',
            borderRadius: 14,
            border: '2px dashed var(--border)',
            cursor: loadingPreview ? 'wait' : 'pointer',
            background: 'var(--bg-subtle, transparent)',
          }}
        >
          <Ic i={FileSpreadsheet} size={20} />
          <span className="md">
            {loadingPreview
              ? 'Đang đọc và kiểm tra file trên máy chủ…'
              : fileName
                ? `Đã chọn: ${fileName} (bấm để chọn file khác)`
                : 'Chọn file .json, .csv hoặc .xlsx từ máy'}
          </span>
          <input
            type="file"
            accept=".json,.csv,.xlsx"
            onChange={handleFileChange}
            disabled={loadingPreview || importing}
            style={{ display: 'none' }}
          />
        </label>

        {fileError && (
          <Notice tone="danger" title="Không đọc được file">
            {fileError}
          </Notice>
        )}

        {preview && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {!quizId && (
              <TextField
                label="Tên quiz nháp sẽ tạo"
                value={title}
                maxLength={120}
                onChange={(e) => setTitle(e.target.value)}
              />
            )}

            <div
              style={{
                display: 'flex',
                gap: 12,
                flexWrap: 'wrap',
                fontSize: 13,
              }}
            >
              <span>
                Tổng dòng: <strong>{preview.totalRows}</strong>
              </span>
              <span style={{ color: 'var(--success, #16a34a)' }}>
                Hợp lệ: <strong>{preview.validCount}</strong>
              </span>
              <span
                style={{
                  color:
                    preview.errorCount > 0
                      ? 'var(--danger, #dc2626)'
                      : 'var(--muted-foreground)',
                }}
              >
                Lỗi: <strong>{preview.errorCount}</strong>
              </span>
            </div>

            {preview.errorCount > 0 ? (
              <div
                style={{
                  maxHeight: 200,
                  overflowY: 'auto',
                  padding: 10,
                  borderRadius: 12,
                  border: '1px solid var(--danger, #dc2626)',
                  background: '#fef2f2',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  fontSize: 13,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    color: '#b91c1c',
                    fontWeight: 600,
                  }}
                >
                  <Ic i={TriangleAlert} size={15} />
                  <span>
                    Cần sửa hết {preview.errorCount} lỗi bên dưới trước khi
                    nhập:
                  </span>
                </div>
                {preview.errors.map((err, idx) => (
                  <div key={`${err.row}-${idx}`} style={{ color: '#991b1b' }}>
                    • {err.message}
                  </div>
                ))}
              </div>
            ) : (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  color: 'var(--success, #15803d)',
                  fontSize: 13,
                  fontWeight: 600,
                }}
              >
                <Ic i={CheckCircle2} size={16} />
                <span>
                  Tất cả {preview.validCount} câu hỏi đều hợp lệ và sẵn sàng
                  nhập.
                </span>
              </div>
            )}

            {preview.questions.length > 0 && (
              <div
                style={{
                  maxHeight: 220,
                  overflowY: 'auto',
                  border: '1px solid var(--border)',
                  borderRadius: 12,
                  padding: 10,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                  fontSize: 13,
                }}
              >
                {preview.questions.map((qn, idx) => (
                  <div
                    key={idx}
                    style={{
                      paddingBottom: 8,
                      borderBottom:
                        idx < preview.questions.length - 1
                          ? '1px solid var(--border)'
                          : 'none',
                    }}
                  >
                    <div style={{ fontWeight: 600 }}>
                      Câu {idx + 1}: {qn.text}
                    </div>
                    <div
                      className="muted"
                      style={{
                        display: 'flex',
                        gap: 10,
                        flexWrap: 'wrap',
                        marginTop: 4,
                      }}
                    >
                      {qn.options.map((opt, optIdx) => (
                        <span
                          key={optIdx}
                          style={{
                            fontWeight: optIdx === qn.correctIndex ? 700 : 400,
                            color:
                              optIdx === qn.correctIndex
                                ? 'var(--success, #15803d)'
                                : undefined,
                          }}
                        >
                          {LETTERS[optIdx]}. {opt}
                          {optIdx === qn.correctIndex ? ' ✓' : ''}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error('Không đọc được file.'));
    reader.readAsDataURL(file);
  });
}

function triggerDownload(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

function downloadSampleJson() {
  const payload = {
    title: 'CSC10004 · Cấu trúc dữ liệu & Giải thuật (Mẫu)',
    questions: SAMPLE_QUESTIONS,
  };
  triggerDownload(
    'mau-cau-hoi-csc10004.json',
    new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    }),
  );
}

function downloadSampleCsv() {
  const header = 'type,text,optionA,optionB,optionC,optionD,correctAnswer';
  const escape = (val: string) =>
    /[,"\r\n]/.test(val) ? `"${val.replace(/"/g, '""')}"` : val;
  const rows = SAMPLE_QUESTIONS.map((q) =>
    [q.type, q.text, ...q.options, q.correctAnswer].map(escape).join(','),
  );
  triggerDownload(
    'mau-cau-hoi-csc10004.csv',
    new Blob(['\uFEFF' + [header, ...rows].join('\r\n')], {
      type: 'text/csv;charset=utf-8',
    }),
  );
}

function downloadSampleXlsx() {
  const sheetRows = [
    [
      'type',
      'text',
      'optionA',
      'optionB',
      'optionC',
      'optionD',
      'correctAnswer',
    ],
    ...SAMPLE_QUESTIONS.map((q) => [
      q.type,
      q.text,
      ...q.options,
      q.correctAnswer,
    ]),
  ];
  const bytes = buildMinimalXlsx(sheetRows);
  triggerDownload(
    'mau-cau-hoi-csc10004.xlsx',
    new Blob([bytes.buffer as ArrayBuffer], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
  );
}

/** Tạo file .xlsx hợp lệ tối thiểu (ZIP Store không nén) để tải mẫu trực tiếp không cần thêm thư viện nặng ở trình duyệt. */
function buildMinimalXlsx(rows: string[][]): Uint8Array {
  const escXml = (s: string) =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const colName = (idx: number) => String.fromCharCode(65 + idx);
  const sheetXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
    rows
      .map(
        (r, rIdx) =>
          `<row r="${rIdx + 1}">${r
            .map(
              (cell, cIdx) =>
                `<c r="${colName(cIdx)}${rIdx + 1}" t="inlineStr"><is><t>${escXml(cell)}</t></is></c>`,
            )
            .join('')}</row>`,
      )
      .join('') +
    '</sheetData></worksheet>';

  const files: Array<{ name: string; data: Uint8Array }> = [
    {
      name: '[Content_Types].xml',
      data: utf8(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
          '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
          '<Default Extension="xml" ContentType="application/xml"/>' +
          '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
          '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
          '</Types>',
      ),
    },
    {
      name: '_rels/.rels',
      data: utf8(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
          '</Relationships>',
      ),
    },
    {
      name: 'xl/workbook.xml',
      data: utf8(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
          '<sheets><sheet name="CauHoi" sheetId="1" r:id="rId1"/></sheets>' +
          '</workbook>',
      ),
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: utf8(
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
          '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
          '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
          '</Relationships>',
      ),
    },
    { name: 'xl/worksheets/sheet1.xml', data: utf8(sheetXml) },
  ];

  return buildZipStore(files);
}

function utf8(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc ^= data[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZipStore(
  entries: Array<{ name: string; data: Uint8Array }>,
): Uint8Array {
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = utf8(entry.name);
    const crc = crc32(entry.data);
    const len = entry.data.length;

    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, len, true);
    lv.setUint32(22, len, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, len, true);
    cv.setUint32(24, len, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);

    localParts.push(local, entry.data);
    centralParts.push(central);
    offset += local.length + len;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const total = offset + centralSize + eocd.length;
  const out = new Uint8Array(total);
  let pos = 0;
  for (const p of [...localParts, ...centralParts, eocd]) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}
