import { useState, useSyncExternalStore } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { ConnectionStatistics as Statistics } from "../vpn/connectionStatistics";
import { t } from "../i18n";

export function ConnectionStatistics({
  statistics,
}: {
  statistics: Statistics;
}) {
  const samples = useSyncExternalStore(
    statistics.subscribe,
    statistics.current,
  );
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState("");
  async function download() {
    if (busy) return;
    setBusy(true);
    setResult("");
    try {
      if (
        await invoke<boolean>("save_support_diagnostics", {
          diagnostics: statistics.export(),
        })
      )
        setResult("Статистика сохранена");
    } catch {
      setResult("Не удалось сохранить файл. Попробуйте ещё раз.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="connection-statistics">
      <summary>{t("Статистика подключения")}</summary>
      <p>
        {t(
          "Последние 200 попыток за 30 дней хранятся на этом компьютере между запусками. Только способы, длительности и результаты — без аккаунта, IP-адресов и сайтов. Автоматически не отправляются.",
        )}
      </p>
      <p>{t(`Сохранено попыток: ${samples.length}`)}</p>
      <div className="support-export">
        <button
          type="button"
          disabled={busy || samples.length === 0}
          onClick={() => void download()}
        >
          {t("Скачать статистику")}
        </button>
        <button
          type="button"
          disabled={busy || samples.length === 0}
          onClick={() => {
            statistics.clear();
            setResult("Статистика очищена");
          }}
        >
          {t("Очистить статистику")}
        </button>
      </div>
      {result ? <p role="status">{t(result)}</p> : null}
    </details>
  );
}
