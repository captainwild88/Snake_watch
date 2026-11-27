import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { writeApiBase } from "../scripts/write-config.mjs";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

test("writeApiBase only accepts the snake-watch workers.dev address", () => {
  const file = path.join(os.tmpdir(), `snake-watch-config-${process.pid}.js`);
  fs.writeFileSync(file, 'window.SNAKE_WATCH_CONFIG = {\n  API_BASE: "",\n};\n');
  writeApiBase(file, "https://snake-watch.example-name.workers.dev");
  assert.match(fs.readFileSync(file, "utf8"), /API_BASE: "https:\/\/snake-watch\.example-name\.workers\.dev"/);
  assert.throws(() => writeApiBase(file, "https://evil.example/hook.js"));
  assert.throws(() => writeApiBase(file, "http://snake-watch.example-name.workers.dev"));
  fs.unlinkSync(file);
});

test("deploy script tells you when the Cloudflare secrets are missing", async () => {
  const script = path.join(repoRoot, "worker", "scripts", "deploy.mjs");
  const child = spawn(process.execPath, [script], {
    cwd: repoRoot,
    env: { ...process.env, CLOUDFLARE_API_TOKEN: "", CLOUDFLARE_ACCOUNT_ID: "" },
  });
  let output = "";
  child.stdout.on("data", (buf) => {
    output += buf;
  });
  child.stderr.on("data", (buf) => {
    output += buf;
  });
  const code = await new Promise((resolve) => child.on("close", resolve));
  assert.equal(code, 1);
  assert.match(output, /SETUP\.md/);
  assert.match(output, /CLOUDFLARE_API_TOKEN/);
  assert.doesNotMatch(output, /Bearer /);
});
