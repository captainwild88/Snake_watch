import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { NOTE_MAX, REGION } from "../worker/src/index.js";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const root = path.join(repoRoot, "site");

test("pages assets are relative so a custom domain and GitHub Pages both work", () => {
  const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
  const refs = [...html.matchAll(/\b(?:href|src)="([^"]+)"/g)].map((match) => match[1]);
  assert.ok(refs.length > 5);
  for (const ref of refs) {
    assert.equal(ref.startsWith("/"), false, ref);
    assert.equal(ref.includes("snake_watch/"), false, ref);
  }
  assert.match(html, /href="tel:000"/);
  assert.match(html, /Do not try to catch/);
  assert.match(html, /maxlength="140"/);
  assert.equal(NOTE_MAX, 140);
  assert.doesNotMatch(html, /Brown \/ dugite|name="type"|What did it look like/);

  const manifest = JSON.parse(fs.readFileSync(path.join(root, "manifest.json"), "utf8"));
  assert.equal(manifest.start_url, "./");
  assert.equal(manifest.scope, "./");
  assert.equal(manifest.display, "standalone");
  for (const icon of manifest.icons) {
    assert.equal(icon.src.startsWith("/"), false);
    assert.equal(fs.existsSync(path.join(root, icon.src)), true, icon.src);
  }
});

test("the map box matches the Worker and config has no secret", () => {
  const app = fs.readFileSync(path.join(root, "js", "app.js"), "utf8");
  assert.doesNotMatch(app, /Brown \/ dugite|typeLabel|name=type/);
  assert.match(app, /minLat:\s*-32\.2\b/);
  assert.match(app, /maxLat:\s*-31\.25\b/);
  assert.match(app, /minLng:\s*116\.15\b/);
  assert.match(app, /maxLng:\s*117\.15\b/);
  assert.equal(REGION.minLat, -32.2);
  assert.equal(REGION.maxLat, -31.25);
  assert.equal(REGION.minLng, 116.15);
  assert.equal(REGION.maxLng, 117.15);

  const config = fs.readFileSync(path.join(root, "js", "config.js"), "utf8");
  assert.match(config, /API_BASE:\s*"(|https:\/\/snake-watch\.[a-z0-9-]+\.workers\.dev)"/);
  assert.doesNotMatch(config, /localhost|127\.0\.0\.1|CLOUDFLARE/i);

  const toml = fs.readFileSync(path.join(repoRoot, "worker", "wrangler.toml"), "utf8");
  assert.match(toml, /REPLACE_AT_DEPLOY/);
  assert.doesNotMatch(toml, /account_id/);
});
