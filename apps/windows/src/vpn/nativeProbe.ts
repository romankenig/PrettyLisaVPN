import { invoke } from "@tauri-apps/api/core";
import {
  diagnosticCode,
  type NativeProbeEvent,
  type ProbeObserver,
} from "./diagnostics";

export async function verifyNativeTunnel(
  sessionId: string,
  accessToken: string,
  observe?: ProbeObserver,
): Promise<boolean> {
  const report = await invoke<{
    verified: boolean;
    events: NativeProbeEvent[];
  }>("engine_verify", { sessionId, accessToken });
  for (const event of report.events) {
    try {
      observe?.(event);
    } catch {
      /* Observers never change the verification result. */
    }
  }
  const failure = report.events.find(
    (event) => event.outcome === "FAILURE" && event.stage !== "EGRESS",
  );
  if (failure) throw new Error(diagnosticCode(failure.code));
  return report.verified;
}
