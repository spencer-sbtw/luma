import { execFileSync } from "node:child_process";
import { join } from "node:path";
import assert from "node:assert/strict";

const suffix = process.platform === "win32" ? ".exe" : "";
const output = execFileSync(join(process.env.CARGO_TARGET_DIR ?? "src-tauri/target", "debug", `luma${suffix}`), {
  timeout: 45000,
  killSignal: "SIGKILL",
  encoding: "utf8",
  stdio: ["ignore", "pipe", "inherit"],
});
assert.match(output, /^LUMA_SIMULATION_READY$/m);
