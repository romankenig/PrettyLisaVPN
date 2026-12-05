import { expect, it } from "vitest";
import { displayVersion } from "./version";
it("shows SemVer only while accepting actual release and preview runtime identities", () => {
  expect(displayVersion("1.4.1+g8addb8d")).toBe("1.4.1");
  expect(displayVersion("1.4.1-dev.123+gabc")).toBe("1.4.1");
  expect(displayVersion("1.0.1")).toBe("1.0.1");
  expect(displayVersion("unavailable")).toBeUndefined();
  expect(displayVersion(undefined)).toBeUndefined();
});
