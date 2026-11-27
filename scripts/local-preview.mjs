// Local preview: the website plus a pretend sightings server.
// You do not need this to use the public site.
//   node scripts/local-preview.mjs
// Then open http://127.0.0.1:8080/

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import worker from "../worker/src/index.js";
import { createMemoryKV } from "../worker/src/memory-kv.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const site = path.join(root, "site");
const port = Number(process.env.PORT || 8080);
const kv = createMemoryKV();

const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/manifest+json",
  ".png": "image/png",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json",
};

function contentType(file) {
  if (file.endsWith("manifest.json")) return "application/manifest+json";
  return types[path.extname(file)] || "application/octet-stream";
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://127.0.0.1:${port}`);
  if (url.pathname.startsWith("/api/") || url.pathname === "/api") {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (value == null) continue;
      headers.set(key, Array.isArray(value) ? value.join(", ") : value);
    }
    if (!headers.get("x-forwarded-for")) {
      headers.set("x-forwarded-for", req.socket.remoteAddress || "127.0.0.1");
    }
    const method = req.method || "GET";
    const hasBody = method !== "GET" && method !== "HEAD" && method !== "OPTIONS";
    const workerRequest = new Request(url, {
      method,
      headers,
      body: hasBody ? body : undefined,
    });
    const workerResponse = await worker.fetch(workerRequest, { SIGHTINGS: kv });
    const payload = Buffer.from(await workerResponse.arrayBuffer());
    const out = { "Content-Length": String(payload.length) };
    workerResponse.headers.forEach((value, key) => {
      out[key] = value;
    });
    res.writeHead(workerResponse.status, out);
    res.end(payload);
    return;
  }

  let rel = decodeURIComponent(url.pathname);
  if (rel.endsWith("/")) rel += "index.html";
  const file = path.normalize(path.join(site, rel));
  if (!file.startsWith(site)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    res.end("Not found");
    return;
  }
  let data = fs.readFileSync(file);
  if (file.endsWith(`${path.sep}js${path.sep}config.js`)) {
    const text = data.toString("utf8").replace(
      /API_BASE:\s*"[^"]*"/,
      `API_BASE: "http://127.0.0.1:${port}"`,
    );
    data = Buffer.from(text);
  }
  res.writeHead(200, { "Content-Type": contentType(file), "Cache-Control": "no-store" });
  res.end(data);
});

server.listen(port, "127.0.0.1", () => {
  console.log(`Snake Watch preview at http://127.0.0.1:${port}/`);
});
