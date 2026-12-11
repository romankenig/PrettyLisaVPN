import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { readFileSync, writeFileSync } from "node:fs";
export default defineConfig({ base: "/dashboard/", plugins: [react(), {
  name: "dashboard-build-identity",
  apply: "build",
  closeBundle() {
    writeFileSync("dist/build-identity.json", JSON.stringify({
      version: JSON.parse(readFileSync("package.json", "utf8")).version,
      source_sha: process.env.GITHUB_SHA ?? "local",
      run_id: process.env.GITHUB_RUN_ID ?? "local",
      run_attempt: process.env.GITHUB_RUN_ATTEMPT ?? "local",
    }, null, 2));
  },
}] });
