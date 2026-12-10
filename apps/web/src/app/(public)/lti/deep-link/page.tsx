'use client';

// Bản thử Deep Linking LTI 1.3 (SCRUM-349, nhánh spike, không merge main). Giảng viên bấm "Chọn nội dung" khi thêm
// hoạt động Aquora trên Moodle; Moodle mở trang này trong hộp thoại (iframe) sau bước /lti/launch. Giảng viên chọn một
// bài đang mở của mình; API ký LtiDeepLinkingResponse, trang tự gửi form POST `JWT` về Moodle để điền sẵn hoạt động.
import { useEffect, useRef, useState } from 'react';
import type { AssignmentSummary, Paginated } from '@aquora/contracts';
import { api, errorMessage } from '@aquora/web-core/api';
import { Button } from '@aquora/ui';

type DeepLinkInfo = { contextTitle: string | null };
type DeepLinkResponse = { returnUrl: string; jwt: string };

// Chữ của bản thử, chưa đưa vào tệp chữ (messages) vì trang chỉ có trên nhánh spike.
const TEXT = {
  title: 'Chọn bài Aquora cho hoạt động Moodle', // i18n-ignore
  course: 'Khoá học:', // i18n-ignore
  loading: 'Đang tải bài đang mở…', // i18n-ignore
  missing:
    'Thiếu mã phiên chọn bài. Đóng hộp này rồi bấm "Select content" (Chọn nội dung) lần nữa.', // i18n-ignore
  empty:
    'Bạn chưa có bài nào đang mở. Giao bài trên Aquora trước, rồi bấm "Select content" (Chọn nội dung) lần nữa.', // i18n-ignore
  openAquora: 'Mở Aquora để giao bài', // i18n-ignore
  noClass: 'Giao bằng link', // i18n-ignore
  submitted: 'đã nộp', // i18n-ignore
  pick: 'Thêm vào Moodle', // i18n-ignore
  sending: 'Đang gửi về Moodle…', // i18n-ignore
  hint: 'Moodle sẽ điền sẵn tên hoạt động và cột điểm thang 10. Bấm lưu hoạt động trên Moodle để hoàn tất.', // i18n-ignore
};

/** Gửi JWT về Moodle bằng form POST trong cùng khung (Deep Linking 2.0 mục 4.5: trường tên `JWT`). */
function postToMoodle({ returnUrl, jwt }: DeepLinkResponse) {
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = returnUrl;
  const input = document.createElement('input');
  input.type = 'hidden';
  input.name = 'JWT';
  input.value = jwt;
  form.appendChild(input);
  document.body.appendChild(form);
  form.submit();
}

export default function LtiDeepLinkPage() {
  const [id, setId] = useState<string | null>(null);
  const [info, setInfo] = useState<DeepLinkInfo | null>(null);
  const [items, setItems] = useState<AssignmentSummary[] | null>(null);
  const [selected, setSelected] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const c = new URLSearchParams(window.location.search).get('c');
    if (!c) {
      setError(TEXT.missing);
      return;
    }
    setId(c);
    (async () => {
      try {
        const [i, list] = await Promise.all([
          api<DeepLinkInfo>(`/lti/deep-links/${encodeURIComponent(c)}`),
          api<Paginated<AssignmentSummary>>('/assignments', {
            query: { status: 'OPEN', pageSize: 100 },
          }),
        ]);
        setInfo(i);
        setItems(list.data);
        if (list.data.length === 1) setSelected(list.data[0].id);
      } catch (e) {
        setError(errorMessage(e));
      }
    })();
  }, []);

  async function submit() {
    if (!id || !selected || sending) return;
    setSending(true);
    setError('');
    try {
      postToMoodle(
        await api<DeepLinkResponse>(
          `/lti/deep-links/${encodeURIComponent(id)}/response`,
          { method: 'POST', body: { assignmentId: selected } },
        ),
      );
    } catch (e) {
      setError(errorMessage(e));
      setSending(false);
    }
  }

  return (
    <main className="mx-auto flex max-w-xl flex-col gap-4 p-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-lg font-semibold">{TEXT.title}</h1>
        {info?.contextTitle && (
          <p className="text-muted-foreground text-sm">
            {TEXT.course} {info.contextTitle}
          </p>
        )}
      </header>

      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {!error && items === null && id && (
        <p className="text-muted-foreground">{TEXT.loading}</p>
      )}

      {items && items.length === 0 && (
        <div className="flex flex-col items-start gap-3">
          <p>{TEXT.empty}</p>
          <a
            className="text-primary underline"
            href="/quizzes"
            target="_blank"
            rel="noreferrer"
          >
            {TEXT.openAquora}
          </a>
        </div>
      )}

      {items && items.length > 0 && (
        <>
          <fieldset className="flex flex-col gap-2">
            <legend className="sr-only">{TEXT.title}</legend>
            {items.map((a) => (
              <label
                key={a.id}
                className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${
                  selected === a.id ? 'border-primary bg-primary/5' : ''
                }`}
              >
                <input
                  type="radio"
                  name="assignment"
                  value={a.id}
                  checked={selected === a.id}
                  onChange={() => setSelected(a.id)}
                  className="mt-1"
                />
                <span className="flex flex-col">
                  <span className="font-medium">{a.title}</span>
                  <span className="text-muted-foreground text-sm">
                    {a.className ?? TEXT.noClass} · {a.submittedCount}/
                    {a.recipientCount} {TEXT.submitted}
                  </span>
                </span>
              </label>
            ))}
          </fieldset>
          <p className="text-muted-foreground text-sm">{TEXT.hint}</p>
          <div>
            <Button onClick={submit} disabled={!selected || sending}>
              {sending ? TEXT.sending : TEXT.pick}
            </Button>
          </div>
        </>
      )}
    </main>
  );
}
