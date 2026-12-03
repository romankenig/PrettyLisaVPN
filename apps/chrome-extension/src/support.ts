import { UUID } from "./model";
import type { ChromeDiagnostics } from "./diagnostics";

export interface SupportImage {
  media: string;
  data: string;
}
export interface SupportInput {
  request_id: string;
  subject: string;
  description: string;
  reply_email: string;
  images: SupportImage[];
  includeDiagnostics: boolean;
  language: string;
}
export interface PendingSupport {
  owner: string;
  report: {
    request_id: string;
    subject: string;
    description: string;
    reply_email: string;
    diagnostics: ChromeDiagnostics | null;
  };
  images: SupportImage[];
}
export interface SupportStore {
  load(): Promise<PendingSupport | undefined>;
  save(value: PendingSupport | undefined): Promise<void>;
}
export interface SupportReceipt {
  request_id: string;
  status: string;
}
const statuses = ["ACCEPTED", "RETRYING", "SENT", "FAILED", "EXPIRED"];
function receipt(value: unknown, id: string): SupportReceipt {
  const row = value as SupportReceipt;
  if (!row || row.request_id !== id || !statuses.includes(row.status))
    throw new Error("INVALID_RESPONSE");
  return { request_id: row.request_id, status: row.status };
}
function imageBytes(image: SupportImage): Uint8Array<ArrayBuffer> {
  if (
    !image ||
    !["image/png", "image/jpeg", "image/webp"].includes(image.media) ||
    typeof image.data !== "string" ||
    image.data.length > 6990508 ||
    !/^[A-Za-z0-9+/]*={0,2}$/.test(image.data)
  )
    throw new Error("ATTACHMENT_REJECTED");
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = Uint8Array.from(atob(image.data), (c) => c.charCodeAt(0));
  } catch {
    throw new Error("ATTACHMENT_REJECTED");
  }
  if (!bytes.length || bytes.length > 5 * 1024 * 1024)
    throw new Error("ATTACHMENT_REJECTED");
  return bytes;
}
export class SupportClient {
  constructor(
    private store: SupportStore,
    private request: (path: string, options?: RequestInit) => Promise<unknown>,
  ) {}
  async pending(owner: string) {
    const value = await this.store.load();
    if (value && value.owner !== owner) {
      await this.store.save(undefined);
      return undefined;
    }
    return value;
  }
  async submit(
    owner: string,
    input: SupportInput,
    diagnostics: () => ChromeDiagnostics,
  ) {
    let pending = await this.pending(owner);
    const retrying = !!pending;
    if (!pending) {
      if (
        !input ||
        !UUID.test(input.request_id) ||
        typeof input.subject !== "string" ||
        !input.subject.trim() ||
        input.subject.length > 120 ||
        Array.from(input.subject).some(
          (c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127,
        ) ||
        typeof input.description !== "string" ||
        !input.description.trim() ||
        input.description.length > 4000 ||
        typeof input.reply_email !== "string" ||
        input.reply_email.length > 254 ||
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.reply_email) ||
        !Array.isArray(input.images) ||
        input.images.length > 3 ||
        typeof input.includeDiagnostics !== "boolean"
      )
        throw new Error("INVALID_REQUEST");
      if (
        input.images.map(imageBytes).reduce((sum, b) => sum + b.byteLength, 0) >
        10 * 1024 * 1024
      )
        throw new Error("ATTACHMENT_REJECTED");
      pending = {
        owner,
        report: {
          request_id: input.request_id,
          subject: input.subject,
          description: input.description,
          reply_email: input.reply_email,
          diagnostics: input.includeDiagnostics ? diagnostics() : null,
        },
        images: input.images.map(({ media, data }) => ({ media, data })),
      };
      // Freeze the exact report and bytes before the first network write.
      await this.store.save(pending);
    }
    try {
      const known = receipt(
        await this.request("/support/requests/" + pending.report.request_id),
        pending.report.request_id,
      );
      await this.store.save(undefined);
      return known;
    } catch (error) {
      if (!(error instanceof Error) || error.message !== "SUPPORT_NOT_FOUND")
        throw error;
    }
    const body = new FormData();
    body.append("report", JSON.stringify(pending.report));
    pending.images.forEach((image, index) =>
      body.append(
        "screenshots",
        new Blob([imageBytes(image)], { type: image.media }),
        `screenshot-${index + 1}`,
      ),
    );
    try {
      const result = receipt(
        await this.request("/support/requests", { method: "POST", body }),
        pending.report.request_id,
      );
      await this.store.save(undefined);
      return result;
    } catch (error) {
      // The POST may have committed before its response was lost. Reconcile
      // the same durable request ID once; never create/re-send another report.
      if (
        error instanceof Error &&
        ["NETWORK_ERROR", "INVALID_RESPONSE"].includes(error.message)
      ) {
        try {
          const known = receipt(
            await this.request(
              "/support/requests/" + pending.report.request_id,
            ),
            pending.report.request_id,
          );
          await this.store.save(undefined);
          return known;
        } catch {
          // Keep the original report and attachments for a later safe retry.
        }
      }
      if (
        !retrying &&
        error instanceof Error &&
        ["INVALID_REQUEST", "ATTACHMENT_REJECTED", "RATE_LIMITED"].includes(
          error.message,
        )
      )
        await this.store.save(undefined);
      throw error;
    }
  }
}
