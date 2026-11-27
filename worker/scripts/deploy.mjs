#!/usr/bin/env node
// Deploys the Snake Watch Worker and writes its public URL into site/js/config.js.
// Run by GitHub Actions. Needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.
// Those values stay in the environment. They are never written to a file.

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { writeApiBase } from "./write-config.mjs";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const workerDir = path.resolve(scriptDir, "..");
const rootDir = path.resolve(workerDir, "..");
const tomlPath = path.join(workerDir, "wrangler.toml");
const configPath = path.join(rootDir, "site", "js", "config.js");
const namespaceTitle = "snake-watch-sightings";

const token = (process.env.CLOUDFLARE_API_TOKEN || "").trim();
const accountId = (process.env.CLOUDFLARE_ACCOUNT_ID || "").trim();

function fail(title, message) {
  console.error(`::error title=${title}::${message}`);
  process.exit(1);
}

if (!token || !accountId) {
  fail(
    "Cloudflare secrets needed",
    "Add repository secrets CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID. Steps are in SETUP.md. Then re-run Deploy Worker.",
  );
}

if (token.length < 20) {
  fail(
    "API token looks too short",
    "Paste the full Cloudflare API token into the CLOUDFLARE_API_TOKEN secret.",
  );
}

if (!/^[a-f0-9]{32}$/i.test(accountId)) {
  fail(
    "Account ID looks wrong",
    "CLOUDFLARE_ACCOUNT_ID should be the 32-character Account ID from Cloudflare (Workers & Pages, on the right). It is not the API token. The token goes in CLOUDFLARE_API_TOKEN.",
  );
}

function permissionHelp(error) {
  const text = String(error && error.message ? error.message : error);
  console.error(text);
  if (/kv|namespace|10000|9109|10001|auth|permission|not authorized|unauthorized/i.test(text)) {
    console.error(`
The API token could not create or use Workers KV.
Snake Watch uses Workers KV, not D1. Do not add a D1 permission.

Edit the token: https://dash.cloudflare.com/profile/api-tokens
Make sure these permissions are on it (the Edit Cloudflare Workers template already has them):

- Account → Workers Scripts → Edit
- Account → Workers KV Storage → Edit
- Account → Account Settings → Read

If Workers KV Storage was removed, add it back, save, update the CLOUDFLARE_API_TOKEN secret, and re-run Deploy Worker.
`);
  }
}

async function cf(apiPath, { method = "GET", body } = {}) {
  const response = await fetch(`https://api.cloudflare.com/client/v4${apiPath}`, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = { success: false, errors: [{ message: text.slice(0, 300) }] };
  }
  if (!response.ok || data.success === false) {
    const message = (data.errors || [])
      .map((item) => [item.code, item.message].filter(Boolean).join(" "))
      .join("; ");
    throw new Error(message || `Cloudflare API answered ${response.status}`);
  }
  return data;
}

async function ensureNamespace() {
  for (let page = 1; page <= 20; page += 1) {
    const data = await cf(
      `/accounts/${accountId}/storage/kv/namespaces?per_page=100&page=${page}`,
    );
    const rows = Array.isArray(data.result) ? data.result : [];
    const found = rows.find((row) => row.title === namespaceTitle);
    if (found) return found.id;
    if (rows.length < 100) break;
  }
  const created = await cf(`/accounts/${accountId}/storage/kv/namespaces`, {
    method: "POST",
    body: { title: namespaceTitle },
  });
  return created.result && created.result.id;
}

function run(cmd, args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout.on("data", (buf) => {
      out += buf;
      process.stdout.write(buf);
    });
    child.stderr.on("data", (buf) => {
      out += buf;
      process.stderr.write(buf);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve(out);
      else reject(new Error(`wrangler deploy failed (exit ${code}).`));
    });
  });
}

function wranglerBin() {
  const pkgPath = path.join(workerDir, "node_modules", "wrangler", "package.json");
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  const binRel = typeof pkg.bin === "string" ? pkg.bin : pkg.bin.wrangler;
  return path.join(workerDir, "node_modules", "wrangler", binRel);
}

function parseWorkerUrl(output, subdomain) {
  const match = output.match(/https:\/\/snake-watch\.[a-z0-9-]+\.workers\.dev/);
  if (match) return match[0];
  if (subdomain) return `https://snake-watch.${subdomain}.workers.dev`;
  return "";
}

async function getSubdomain() {
  try {
    const data = await cf(`/accounts/${accountId}/workers/subdomain`);
    return (data.result && data.result.subdomain) || "";
  } catch (error) {
    console.warn(error.message);
    return "";
  }
}

async function enableWorkersDev() {
  try {
    await cf(`/accounts/${accountId}/workers/scripts/snake-watch/subdomain`, {
      method: "POST",
      body: { enabled: true },
    });
  } catch (error) {
    console.warn(`Could not toggle workers.dev: ${error.message}`);
  }
}

async function waitForHealth(url) {
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    try {
      const response = await fetch(`${url}/api/health`);
      if (response.ok) {
        console.log("Health check ok.");
        return;
      }
    } catch {
      // The address can take a few seconds to answer the first time.
    }
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
  console.warn("Worker deployed, but /api/health did not answer yet. The first request can take a minute.");
}

async function main() {
  let namespaceId;
  try {
    console.log(`Looking for KV namespace ${namespaceTitle}...`);
    namespaceId = await ensureNamespace();
  } catch (error) {
    permissionHelp(error);
    process.exit(1);
  }
  if (!namespaceId || !/^[a-f0-9]{32}$/i.test(namespaceId)) {
    fail("KV namespace", "Cloudflare did not return a KV namespace id.");
  }
  console.log("KV namespace is ready.");

  const original = fs.readFileSync(tomlPath, "utf8");
  if (!original.includes("REPLACE_AT_DEPLOY")) {
    fail("wrangler.toml", "worker/wrangler.toml is missing REPLACE_AT_DEPLOY.");
  }
  let output = "";
  try {
    let toml = original.replaceAll("REPLACE_AT_DEPLOY", namespaceId.toLowerCase());
    if (!/^account_id\s*=/m.test(toml)) {
      toml = `account_id = "${accountId.toLowerCase()}"\n${toml}`;
    }
    fs.writeFileSync(tomlPath, toml);
    output = await run(process.execPath, [wranglerBin(), "deploy"], workerDir);
  } catch (error) {
    permissionHelp(error);
    process.exit(1);
  } finally {
    fs.writeFileSync(tomlPath, original);
  }

  const subdomain = await getSubdomain();
  const url = parseWorkerUrl(output, subdomain);
  if (!url) {
    fail(
      "No workers.dev address",
      "The Worker uploaded, but this Cloudflare account has no workers.dev subdomain yet. Open https://dash.cloudflare.com/ → Workers & Pages, choose a subdomain when Cloudflare asks, then re-run Deploy Worker.",
    );
  }
  await enableWorkersDev();
  writeApiBase(configPath, url);
  console.log(`Worker URL: ${url}`);
  await waitForHealth(url);
}

main().catch((error) => {
  permissionHelp(error);
  process.exit(1);
});
