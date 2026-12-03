import { describe, it, expect } from "vitest";
import {
  allMethods,
  parseMethods,
  candidateMethods,
  type Method,
} from "./methods";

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
      "wireguard_relay",
      "amneziawg",
    ]);
  });
  it("prefers a proven checked method, filters unavailable native methods", () => {
    expect(candidateMethods(allMethods, true, "vmess")[0]).toBe("vmess");
    expect(candidateMethods(allMethods, true)[0]).toBe("wireguard");
    expect(candidateMethods(allMethods, false)).toEqual(["https_proxy"]);
    expect(candidateMethods(["wireguard"], false)).toEqual([]);
  });
});

it("keeps all direct/relay pairs together, with proven success first", () => {
  const expected: Method[] = [
    ...allMethods.filter((id) => id !== "https_proxy"),
    "https_proxy",
  ];
  expect(candidateMethods(allMethods, true)).toEqual(expected);
  expect(expected.slice(0, 4)).toEqual([
    "wireguard",
    "wireguard_relay",
    "amneziawg",
    "amneziawg_relay",
  ]);
  expect(candidateMethods(allMethods, true, "vless_relay")).toEqual([
    "vless_relay",
    ...expected.filter((id) => id !== "vless_relay"),
  ]);
  expect(
    candidateMethods(["wireguard", "wireguard_relay"], true, "vless_reality"),
  ).toEqual(["wireguard", "wireguard_relay"]);
});
