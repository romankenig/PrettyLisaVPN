import { describe, it, expect } from "vitest";
import { allMethods, parseMethods, candidateMethods } from "./methods";

describe("method selection", () => {
  it.each([[], null, ["unknown"], ["https_proxy", "invalid"]])(
    "rejects empty or invalid choices %j",
    (value) => {
      expect(() => parseMethods(value)).toThrow("INVALID_REQUEST");
    },
  );
  it("deduplicates and never adds an unchecked method", () => {
    expect(parseMethods(["wireguard", "wireguard"])).toEqual(["wireguard"]);
    expect(candidateMethods(["wireguard_relay", "amneziawg"], true)).toEqual([
      "amneziawg",
      "wireguard_relay",
    ]);
  });
  it("prefers a proven checked method, filters unavailable native methods", () => {
    expect(candidateMethods(allMethods, true, "vmess")[0]).toBe("vmess");
    expect(candidateMethods(allMethods, true)[0]).toBe("vless_reality");
    expect(candidateMethods(allMethods, false)).toEqual(["https_proxy"]);
    expect(candidateMethods(["wireguard"], false)).toEqual([]);
  });
});
