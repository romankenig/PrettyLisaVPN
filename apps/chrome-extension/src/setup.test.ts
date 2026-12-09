import { describe, expect, it } from "vitest";
import { connectFiles, installerURL, packagesFor } from "./setup";
import { target } from "./deployment";

describe("component onboarding downloads", () => {
  it("selects desktop installers and does not misidentify mobile or ChromeOS as Linux", () => {
    expect(packagesFor("win", "x86-64")).toEqual(["windows"]);
    expect(packagesFor("mac", "arm64")).toEqual(["macos"]);
    expect(packagesFor("linux", "arm64")).toEqual([
      "linux_arm64_deb",
      "linux_arm64_rpm",
    ]);
    expect(packagesFor("linux", "x86-64")).toEqual([
      "linux_amd64_deb",
      "linux_amd64_rpm",
    ]);
    for (const os of ["android", "cros", "openbsd"])
      expect(packagesFor(os, "arm64")).toEqual([]);
  });
  it("only links verified files from the current channel, with no arbitrary URL or unsigned production Mac download", () => {
    const item = {
      url: "/downloads/" + connectFiles.windows,
      sha256: "a".repeat(64),
      bytes: 42,
      signing: "unsigned",
    };
    const catalog = {
      clients: {
        chrome: {
          connect: {
            windows: item,
            macos: { ...item, url: "/downloads/" + connectFiles.macos },
          },
        },
      },
    };
    expect(installerURL(catalog, "windows")).toBe(target.website + item.url);
    expect(installerURL(catalog, "macos")).toBe(
      target.api.includes(".test.")
        ? target.website + "/downloads/" + connectFiles.macos
        : null,
    );
    for (const url of [
      "https://evil.example/setup.exe",
      "/downloads/../setup.exe",
      "//evil.example/setup.exe",
    ])
      expect(
        installerURL(
          { clients: { chrome: { connect: { windows: { ...item, url } } } } },
          "windows",
        ),
      ).toBeNull();
    for (const value of [null, {}, { clients: {} }])
      expect(installerURL(value, "windows")).toBeNull();
  });
});
