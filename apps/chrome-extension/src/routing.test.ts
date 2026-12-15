import { report, resolveRemote } from "../../../packages/client-routing/remote";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import {
  API,
  PROBE,
  controlsProxy,
  proxySettings,
  type ProxyConfig,
} from "./model";
import {
  emptyTraffic,
  routingPolicy,
} from "../../../packages/client-routing/traffic";

const proxy: ProxyConfig = {
  scheme: "https",
  host: "proxy-nl.prettylisavpn.com",
  port: 40001,
  username: "test",
  password: "test",
};
function pac(mode: "all" | "include" | "exclude", automatic_route = true) {
  const selection = emptyTraffic();
  selection.mode = mode;
  selection.automatic_route = automatic_route;
  selection.include.masks = selection.exclude.masks = [
    "exact.example",
    "*.sub.example",
    new URL(PROBE).hostname,
  ];
  const value = proxySettings(proxy, routingPolicy(selection));
  const evaluate = runInNewContext(
    value.pacScript!.data! + "; FindProxyForURL",
    {
      dnsDomainIs: (host: string, suffix: string) => host.endsWith(suffix),
      isInNet: () => false,
    },
  ) as (url: string, host: string) => string;
  return {
    value,
    evaluate: (host: string) => evaluate("https://" + host + "/", host),
    selection,
  };
}
describe("browser routing", () => {
  it("uses each primary mode and the opposite fallback with exact wildcard boundaries", () => {
    for (const mode of ["all", "include", "exclude"] as const) {
      const { evaluate } = pac(mode);
      for (const [host, selected] of [
        ["exact.example", true],
        ["www.exact.example", false],
        ["a.sub.example", true],
        ["sub.example", false],
        ["a.sub.example.evil", false],
      ] as const) {
        const vpn =
          mode === "all" || (mode === "include" ? selected : !selected);
        expect(evaluate(host)).toBe(
          vpn
            ? "HTTPS proxy-nl.prettylisavpn.com:40001; DIRECT"
            : "DIRECT; HTTPS proxy-nl.prettylisavpn.com:40001",
        );
      }
    }
  });
  it("never gives VPN verification a direct fallback and preserves API control access", () => {
    for (const mode of ["all", "include", "exclude"] as const) {
      const { evaluate, value } = pac(mode);
      expect(evaluate(new URL(PROBE).hostname)).toBe(
        "HTTPS proxy-nl.prettylisavpn.com:40001",
      );
      expect(evaluate("ifconfig.me")).toBe(
        "HTTPS proxy-nl.prettylisavpn.com:40001",
      );
      expect(evaluate(new URL(API).hostname)).toBe("DIRECT");
      expect(evaluate("ipwho.is")).toBe("DIRECT");
      expect(evaluate("ipinfo.io")).toBe("DIRECT");
      expect(evaluate("IPWHO.IS.")).toBe("DIRECT");
      expect(value.pacScript?.mandatory).toBe(true);
    }
  });
  it("honors opt-out and detects altered PAC content or a competing extension", () => {
    const { evaluate, value, selection } = pac("exclude", false);
    expect(evaluate("exact.example")).toBe("DIRECT");
    expect(evaluate("EXACT.EXAMPLE.")).toBe("DIRECT");
    expect(evaluate("other.example")).toBe(
      "HTTPS proxy-nl.prettylisavpn.com:40001",
    );
    expect(
      controlsProxy(
        { value, levelOfControl: "controlled_by_this_extension" },
        proxy,
        routingPolicy(selection),
      ),
    ).toBe(true);
    expect(
      controlsProxy(
        { value, levelOfControl: "controlled_by_other_extensions" },
        proxy,
        routingPolicy(selection),
      ),
    ).toBe(false);
    expect(
      controlsProxy(
        {
          value: {
            ...value,
            pacScript: {
              data: "function FindProxyForURL(){return 'DIRECT'}",
              mandatory: true,
            },
          },
          levelOfControl: "controlled_by_this_extension",
        },
        proxy,
        routingPolicy(selection),
      ),
    ).toBe(false);
  });
});

it("syncs only catalog ids and retains local masks, rejecting unknown methods", () => {
  const local = emptyTraffic();
  local.include.masks = ["private.example"];
  const available = ["wireguard"];
  const payload = { ...report(local, null, available), pending: true };
  expect(JSON.stringify(payload)).not.toContain("private.example");
  expect(
    resolveRemote(payload, local, [], available).traffic.include.masks,
  ).toEqual(local.include.masks);
  payload.rules.methods = ["unknown"];
  expect(() => resolveRemote(payload, local, [], available)).toThrow();
});
