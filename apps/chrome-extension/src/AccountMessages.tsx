import { useEffect, useRef, useState } from "react";
import { Modal } from "./Modal";
import { translate, type Language } from "./i18n";
import {
  messageExpired,
  messageKey,
  type AccountMessage,
  type MessageAction,
} from "./messages";
async function send<T>(
  type: string,
  fields: Record<string, unknown>,
): Promise<T> {
  const result = await chrome.runtime.sendMessage({ type, ...fields });
  if (!result?.ok) throw Error(result?.code ?? "UNAVAILABLE");
  return result.value;
}
export function AccountMessages({
  session,
  language,
  navigate,
}: {
  session: string;
  language: Language;
  navigate(type: MessageAction["type"]): void;
}) {
  const [queue, setQueue] = useState<readonly AccountMessage[]>([]);
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const seen = useRef(new Set<string>());
  const alive = useRef(true);
  const working = useRef(false);
  const message = queue[0];
  const current = useRef(message);
  current.current = message;
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    let disposed = false,
      loading = false,
      retry = true;
    let last = -Infinity;
    const load = async () => {
      if (disposed || loading || !retry || Date.now() - last < 10000) return;
      last = Date.now();
      loading = true;
      try {
        const next = await send<readonly AccountMessage[]>("messages", {
          session,
          language,
        });
        if (disposed) return;
        const visible = next.filter(
          (item) =>
            !messageExpired(item) && !seen.current.has(messageKey(item)),
        );
        retry = visible.some((item) => item.dismissal_mode === "REQUIRE_LINK");
        setQueue(visible);
      } catch {
        // A transport failure never removes an already visible required notice.
      } finally {
        loading = false;
      }
    };
    void load();
    const reload = () => {
      void load();
    };
    window.addEventListener("focus", reload);
    window.addEventListener("online", reload);
    const timer = setInterval(reload, 30000);
    return () => {
      disposed = true;
      clearInterval(timer);
      window.removeEventListener("focus", reload);
      window.removeEventListener("online", reload);
    };
  }, [session, language]);
  useEffect(() => {
    const check = () => {
      setQueue((items) =>
        items.some(messageExpired)
          ? items.filter((item) => !messageExpired(item))
          : items,
      );
      setBlocked(
        Boolean(
          document.querySelector("dialog[open]:not(.account-message dialog)"),
        ),
      );
    };
    const timer = setInterval(check, 250);
    return () => clearInterval(timer);
  }, []);
  const key = message ? messageKey(message) : "";
  const canClose =
    message?.dismissal_mode !== "REQUIRE_LINK" || opened.has(key);
  const remove = (item: AccountMessage) => {
    seen.current.add(messageKey(item));
    setQueue((items) =>
      items.filter((next) => messageKey(next) !== messageKey(item)),
    );
    setError(false);
  };
  const close = async (action?: MessageAction, confirmLegacy = false) => {
    if (!message || !canClose || working.current || messageExpired(message))
      return;
    if (
      message.dismissal_mode !== "ONCE" &&
      !(message.dismissal_mode === "LEGACY" && confirmLegacy)
    ) {
      remove(message);
      return;
    }
    working.current = true;
    setPending(true);
    setError(false);
    try {
      if (action)
        await send("targetMessage", {
          session,
          id: message.id,
          revision: message.revision,
          target: "PRIMARY",
        }).catch(() => {});
      await send("ackMessage", {
        session,
        id: message.id,
        revision: message.revision,
      });
      if (
        !alive.current ||
        !current.current ||
        messageKey(current.current) !== key ||
        messageExpired(message)
      )
        return;
      remove(message);
      if (action) navigate(action.type);
    } catch {
      if (alive.current) setError(true);
    } finally {
      working.current = false;
      if (alive.current) setPending(false);
    }
  };
  if (!message || messageExpired(message) || blocked) return null;
  return (
    <div className="account-message">
      <Modal
        title={message.title}
        close={() => {
          void close();
        }}
      >
        <div className="message-content">
          {message.blocks.map((block, i) =>
            block.type === "paragraph" ? (
              <p key={i}>{block.text}</p>
            ) : (
              <ul key={i}>
                {block.items.map((item, j) => (
                  <li key={j}>{item}</li>
                ))}
              </ul>
            ),
          )}
        </div>
        {error && (
          <p className="error" role="alert">
            {translate("messageError", language)}
          </p>
        )}
        {message.links.map((link, i) => (
          <button
            key={i}
            disabled={pending}
            onClick={() => {
              setError(false);
              void send("openMessageLink", {
                session,
                id: message.id,
                revision: message.revision,
                url: link.url,
              })
                .then(() => {
                  if (alive.current)
                    setOpened((keys) => new Set(keys).add(key));
                })
                .catch(() => {
                  if (alive.current) setError(true);
                });
            }}
          >
            {link.label}
          </button>
        ))}
        {!canClose && <p>{translate("messageRequired", language)}</p>}
        {message.primary_action && (
          <button
            disabled={pending}
            onClick={() => {
              void close(message.primary_action!, true);
            }}
          >
            {message.primary_action.label}
          </button>
        )}
        {message.dismissal_mode === "LEGACY" && (
          <button
            disabled={pending}
            onClick={() => {
              void close();
            }}
          >
            {translate("messageLater", language)}
          </button>
        )}
        <button
          disabled={!canClose || pending}
          onClick={() => {
            void close(undefined, true);
          }}
        >
          {message.dismiss_label}
        </button>
      </Modal>
    </div>
  );
}
