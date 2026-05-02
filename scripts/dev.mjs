import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "..");

const viteCommand =
  process.platform === "win32"
    ? path.join(projectRoot, "node_modules", ".bin", "vite.cmd")
    : path.join(projectRoot, "node_modules", ".bin", "vite");

const serverProcess = spawn(process.execPath, ["server/server.mjs"], {
  cwd: projectRoot,
  stdio: "inherit",
});

const clientProcess = spawn(viteCommand, [], {
  cwd: projectRoot,
  stdio: "inherit",
});

function shutdown() {
  serverProcess.kill("SIGTERM");
  clientProcess.kill("SIGTERM");
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

serverProcess.on("exit", (code) => {
  if (code && code !== 0) {
    process.exitCode = code;
  }
  shutdown();
});

clientProcess.on("exit", (code) => {
  if (code && code !== 0) {
    process.exitCode = code;
  }
  shutdown();
});
