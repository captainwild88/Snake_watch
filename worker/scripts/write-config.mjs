import fs from "node:fs";

const URL_RE = /^https:\/\/snake-watch\.[a-z0-9-]+\.workers\.dev$/;

// Writes the public Worker address into the website. The address is not a secret.
export function writeApiBase(file, url) {
  if (!URL_RE.test(url)) {
    throw new Error("Worker URL was not a snake-watch workers.dev address.");
  }
  const text = fs.readFileSync(file, "utf8");
  const replacement = `API_BASE: ${JSON.stringify(url)}`;
  if (!/API_BASE:\s*"[^"]*"/.test(text)) {
    throw new Error("Could not find API_BASE in site/js/config.js");
  }
  const next = text.replace(/API_BASE:\s*"[^"]*"/, replacement);
  fs.writeFileSync(file, next);
}
