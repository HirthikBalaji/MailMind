import { spawn } from "child_process";

const procs = [
  spawn("npm", ["run", "dev"], { stdio: "inherit", shell: true }),
  spawn("npm", ["run", "worker"], { stdio: "inherit", shell: true }),
];

function shutdown() {
  for (const p of procs) {
    p.kill("SIGTERM");
  }
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
