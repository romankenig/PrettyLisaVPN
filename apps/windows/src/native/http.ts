import { isTauri } from "@tauri-apps/api/core";
import { fetch as tauriFetch } from "@tauri-apps/plugin-http";
import { createApiFailover } from "../../../../packages/client-routing/apiFailover";
import { loadConfig } from "../config/config";

export type HttpTransport = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

let shared: HttpTransport | undefined;
export function createHttpTransport(): HttpTransport {
  return (shared ??= createApiFailover(
    isTauri() ? tauriFetch : (input, init) => globalThis.fetch(input, init),
    loadConfig(import.meta.env).backendBaseUrl,
    {
      read: async () => localStorage.getItem("prettylisavpn-api-origin"),
      write: async (origin) => {
        localStorage.setItem("prettylisavpn-api-origin", origin);
      },
    },
  ));
}
