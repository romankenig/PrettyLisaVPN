import { createConnectionStatistics } from "../vpn/connectionStatistics";
// Test-only adapters exercise the real executor without starting a VPN.
import { createVpnConnectionManager } from "../vpn/connection";
import { placeholderAdapters } from "./placeholders";
import { createVpnDiagnosticJournal } from "../vpn/diagnostics";
export const createReviewVpnConnection = () => {
  const journal = createVpnDiagnosticJournal(createConnectionStatistics());
  return createVpnConnectionManager(
    placeholderAdapters().map((adapter) => ({
      ...adapter,
      async connect(selection, signal) {
        const data = document.documentElement.dataset;
        if (data.vpnReviewConnect !== "1")
          return adapter.connect(selection, signal);
        data.vpnReviewAttempts = [data.vpnReviewAttempts, adapter.id]
          .filter(Boolean)
          .join(",");
        const trace = journal.begin(adapter.id);
        trace.record("CONNECTION", "STARTED");
        trace.record(
          "CONNECTION",
          adapter.id === "amneziawg" ? "SUCCESS" : "FAILURE",
          {
            code: adapter.id === "amneziawg" ? undefined : "VPN_SETUP_FAILED",
            fatal: adapter.id !== "amneziawg",
          },
        );
        if (adapter.id !== "amneziawg") return { connected: false };
        return {
          connected: true,
          internetVerified: true,
          details: {
            protocol: "AmneziaWG",
            transport: "synthetic",
            server: "fixture",
            encryption: "synthetic",
            obfuscation: "synthetic",
          },
        };
      },
    })),
    undefined,
    undefined,
    undefined,
    journal,
  );
};
