import { useEffect, useState } from "react";
import { translate, type Language } from "./i18n";
import type { ChromeDiagnostics } from "./diagnostics";
import type {
  PendingSupport,
  SupportImage,
  SupportInput,
  SupportReceipt,
} from "./support";

interface Props {
  email: string;
  language: Language;
  send<T>(type: string, fields?: Record<string, unknown>): Promise<T>;
  onError(value: string | null): void;
  onBusyChange(value: boolean): void;
}
type Pending = { report: PendingSupport["report"]; imageCount: number };
async function readImage(file: File): Promise<SupportImage> {
  if (
    !["image/png", "image/jpeg", "image/webp"].includes(file.type) ||
    !file.size ||
    file.size > 5 * 1024 * 1024
  )
    throw new Error("ATTACHMENT_REJECTED");
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("ATTACHMENT_REJECTED");
  }
  const valid =
    bitmap.width * bitmap.height <= 12000000 &&
    Math.max(bitmap.width, bitmap.height) <= 8192;
  bitmap.close();
  if (!valid) throw new Error("ATTACHMENT_REJECTED");
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(new Error("ATTACHMENT_REJECTED"));
    reader.readAsDataURL(file);
  });
  return { media: file.type, data };
}
export function SupportForm({
  email,
  language,
  send,
  onError,
  onBusyChange,
}: Props) {
  const t = (key: Parameters<typeof translate>[0]) => translate(key, language);
  const [subject, setSubject] = useState(""),
    [description, setDescription] = useState(""),
    [reply, setReply] = useState(email);
  const [images, setImages] = useState<SupportImage[]>([]),
    [include, setInclude] = useState(true);
  const [diagnostics, setDiagnostics] = useState<ChromeDiagnostics | null>(
    null,
  );
  const [pending, setPending] = useState<Pending | null>(null),
    [receipt, setReceipt] = useState<SupportReceipt | null>(null);
  const [busy, setBusy] = useState(true),
    [id, setId] = useState(() => crypto.randomUUID());
  const [loadFailed, setLoadFailed] = useState(false),
    [reload, setReload] = useState(0);
  useEffect(() => {
    onBusyChange(busy);
    return () => onBusyChange(false);
  }, [busy, onBusyChange]);
  const restore = async () => {
    const saved = await send<Pending | null>("supportPending");
    setPending(saved);
    if (saved) {
      setSubject(saved.report.subject);
      setDescription(saved.report.description);
      setReply(saved.report.reply_email);
      setInclude(saved.report.diagnostics !== null);
      setDiagnostics(saved.report.diagnostics);
    }
    return saved;
  };
  useEffect(() => {
    let live = true;
    setBusy(true);
    setLoadFailed(false);
    void send<Pending | null>("supportPending")
      .then(async (saved) => {
        const snapshot =
          saved?.report.diagnostics ??
          (await send<ChromeDiagnostics>("diagnostics", { language }));
        if (!live) return;
        setPending(saved);
        setDiagnostics(snapshot);
        if (saved) {
          setSubject(saved.report.subject);
          setDescription(saved.report.description);
          setReply(saved.report.reply_email);
          setInclude(saved.report.diagnostics !== null);
        }
        setBusy(false);
      })
      .catch((error) => {
        if (live) {
          setLoadFailed(true);
          setBusy(false);
          onError(error instanceof Error ? error.message : "REQUEST_FAILED");
        }
      });
    return () => {
      live = false;
    };
  }, [send, language, onError, reload]);
  const locked = busy || !!pending;
  if (loadFailed)
    return (
      <button className="primary" onClick={() => setReload(reload + 1)}>
        {t("supportRetry")}
      </button>
    );
  if (receipt)
    return (
      <div role="status">
        <p>
          {t(
            receipt.status === "FAILED" || receipt.status === "EXPIRED"
              ? "supportFailed"
              : "accepted",
          )}
        </p>
        <code>{receipt.request_id}</code>
        <p>{receipt.status}</p>
      </div>
    );
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        onError(null);
        const submission: SupportInput = {
          request_id: id,
          subject,
          description,
          reply_email: reply,
          images,
          includeDiagnostics: include,
          language,
        };
        void send<SupportReceipt>("support", { submission })
          .then(setReceipt)
          .catch(async (error) => {
            onError(error instanceof Error ? error.message : "REQUEST_FAILED");
            try {
              if (!(await restore())) setId(crypto.randomUUID());
            } catch {
              // A missing response cannot unlock a potentially accepted report.
              setPending({
                report: {
                  request_id: id,
                  subject,
                  description,
                  reply_email: reply,
                  diagnostics: include ? diagnostics : null,
                },
                imageCount: images.length,
              });
            }
          })
          .finally(() => setBusy(false));
      }}
    >
      {pending && <p className="notice">{t("supportPending")}</p>}
      <label>
        {t("subject")}
        <input
          value={subject}
          maxLength={120}
          required
          disabled={locked}
          onChange={(event) => setSubject(event.target.value)}
        />
      </label>
      <label>
        {t("description")}
        <textarea
          value={description}
          rows={5}
          maxLength={4000}
          required
          disabled={locked}
          onChange={(event) => setDescription(event.target.value)}
        />
      </label>
      <label>
        {t("replyEmail")}
        <input
          type="email"
          value={reply}
          maxLength={254}
          required
          disabled={locked}
          onChange={(event) => setReply(event.target.value)}
        />
      </label>
      <label>
        {t("screenshots")}
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          multiple
          disabled={locked}
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = "";
            if (!files.length) return;
            setBusy(true);
            onError(null);
            void (async () => {
              if (
                files.length + images.length > 3 ||
                files.reduce(
                  (sum, file) => sum + file.size,
                  images.reduce(
                    (sum, image) => sum + atob(image.data).length,
                    0,
                  ),
                ) >
                  10 * 1024 * 1024
              )
                throw new Error("ATTACHMENT_REJECTED");
              setImages([
                ...images,
                ...(await Promise.all(files.map(readImage))),
              ]);
            })()
              .catch((error) =>
                onError(
                  error instanceof Error
                    ? error.message
                    : "ATTACHMENT_REJECTED",
                ),
              )
              .finally(() => setBusy(false));
          }}
        />
      </label>
      <p className="muted">{t("screenshotLimits")}</p>
      {pending ? (
        <p>
          {t("screenshots")}: {pending.imageCount}
        </p>
      ) : (
        images.map((image, index) => (
          <div className="support-image" key={index}>
            <img
              src={`data:${image.media};base64,${image.data}`}
              alt={`${t("screenshots")} ${index + 1}`}
            />
            <button
              type="button"
              className="text"
              disabled={busy}
              onClick={() =>
                setImages(images.filter((_, item) => item !== index))
              }
            >
              {t("removeImage")} {index + 1}
            </button>
          </div>
        ))
      )}
      <label className="check-label">
        <input
          type="checkbox"
          checked={include}
          disabled={locked}
          onChange={(event) => setInclude(event.target.checked)}
        />
        {t("attachLogs")}
      </label>
      <p className="muted">{t("logsPrivacy")}</p>
      {include && diagnostics && (
        <details className="diagnostic-preview">
          <summary>{t("previewLogs")}</summary>
          <pre>{JSON.stringify(diagnostics, null, 2)}</pre>
        </details>
      )}
      <button className="primary" disabled={busy}>
        {t(pending ? "supportRetry" : "send")}
      </button>
    </form>
  );
}
