import type { SupportStore, PendingSupport } from "./support";

// One account-scoped frozen report, up to 10 MiB of image bytes. IndexedDB
// avoids chrome.storage's small quota; no tokens are stored in this journal.
export const supportStore: SupportStore = {
  load: () => transact("readonly"),
  save: async (value) => {
    await transact("readwrite", value);
  },
};
function transact(
  mode: IDBTransactionMode,
  value?: PendingSupport,
): Promise<PendingSupport | undefined> {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open("prettylisavpn-support", 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore("pending");
    opening.onerror = () => reject(new Error("SUPPORT_STORAGE_UNAVAILABLE"));
    opening.onsuccess = () => {
      const db = opening.result,
        transaction = db.transaction("pending", mode),
        store = transaction.objectStore("pending");
      const request =
        mode === "readonly"
          ? store.get("current")
          : value
            ? store.put(value, "current")
            : store.delete("current");
      transaction.oncomplete = () => {
        db.close();
        resolve(mode === "readonly" ? request.result : undefined);
      };
      transaction.onabort = transaction.onerror = () => {
        db.close();
        reject(new Error("SUPPORT_STORAGE_UNAVAILABLE"));
      };
    };
  });
}
