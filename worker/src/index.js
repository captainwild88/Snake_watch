/**
 * Snake Watch sightings API (Cloudflare Worker + Workers KV).
 *
 * One KV key holds every pin. A town this size does not need a row per pin,
 * and one read per poll stays inside the free KV daily quota.
 * Raw IP addresses are never stored — only a short hash used for rate limits.
 *
 * D1 is not used.
 */

// ---------------------------------------------------------------------------
// Who is allowed to use the sightings map.
// The GitHub Pages site is already listed (the browser sends the host only,
// without /snake_watch on the end).
//
// When you add your own domain, add it here, commit, and let Deploy Worker run.
// Include https:// and no path. Add both lines if you use both addresses:
//   "https://snakes.example.com",
//   "https://www.snakes.example.com",
// ---------------------------------------------------------------------------
export const ALLOWED_ORIGINS = [
  "https://captainwild88.github.io",
  "http://127.0.0.1:8080",
  "http://localhost:8080",
];

// Keep these in sync with REGION in site/js/app.js.
// Northam, Toodyay, York, Bakers Hill, Grass Valley, Clackline, and a margin.
export const REGION = {
  minLat: -32.2,
  maxLat: -31.25,
  minLng: 116.15,
  maxLng: 117.15,
};

export const BOARD_KEY = "board";
export const NOTE_MAX = 140;
export const FLAG_HIDE_AT = 3;
export const TTL_MS = 24 * 60 * 60 * 1000;
export const MAX_ITEMS = 400;

const TYPES = new Set(["brown", "tiger", "python", "unsure"]);
const BUMP_COOLDOWN_MS = 10 * 60 * 1000;
const LIMITS = {
  create: { max: 8, windowSec: 60 * 60 },
  bump: { max: 30, windowSec: 60 * 60 },
  flag: { max: 20, windowSec: 60 * 60 },
};

export function inRegion(lat, lng) {
  return (
    typeof lat === "number" &&
    typeof lng === "number" &&
    lat >= REGION.minLat &&
    lat <= REGION.maxLat &&
    lng >= REGION.minLng &&
    lng <= REGION.maxLng
  );
}

export function publicSighting(item) {
  return {
    id: item.id,
    lat: item.lat,
    lng: item.lng,
    type: item.type,
    note: item.note || "",
    createdAt: item.createdAt,
    lastSeenAt: item.lastSeenAt,
    expiresAt: item.expiresAt,
  };
}

export function prune(data, now) {
  data.items = data.items.filter((item) => {
    if (!item || typeof item !== "object") return false;
    if (typeof item.expiresAt !== "number" || item.expiresAt <= now) return false;
    if ((item.flagCount || 0) >= FLAG_HIDE_AT) return false;
    if (!TYPES.has(item.type)) return false;
    if (!inRegion(item.lat, item.lng)) return false;
    return true;
  });
  for (const key of Object.keys(data.marks)) {
    const mark = data.marks[key];
    if (!mark || typeof mark.exp !== "number" || mark.exp <= now) {
      delete data.marks[key];
    }
  }
  const keys = Object.keys(data.marks);
  if (keys.length > 2000) {
    keys.sort((a, b) => (data.marks[a].exp || 0) - (data.marks[b].exp || 0));
    for (const key of keys.slice(0, keys.length - 2000)) delete data.marks[key];
  }
}

function emptyBoard() {
  return { items: [], marks: {} };
}

function fail(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function json(data, status, extra) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...extra,
    },
  });
}

function corsHeaders(origin) {
  const headers = {
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
    "X-Content-Type-Options": "nosniff",
  };
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

function clientIp(request) {
  const cf = request.headers.get("CF-Connecting-IP");
  const raw = (cf || request.headers.get("X-Forwarded-For") || "unknown").split(",")[0].trim();
  return raw.slice(0, 80) || "unknown";
}

async function hashIp(ip) {
  const bytes = new TextEncoder().encode(`snake-watch-v1|${ip}`);
  const buf = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(buf)]
    .slice(0, 12)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

async function readBoard(env) {
  if (!env || !env.SIGHTINGS || typeof env.SIGHTINGS.get !== "function") {
    throw fail(500, "Sightings storage is not connected.");
  }
  const raw = await env.SIGHTINGS.get(BOARD_KEY);
  if (!raw) return emptyBoard();
  try {
    const data = JSON.parse(raw);
    if (!data || typeof data !== "object" || Array.isArray(data)) return emptyBoard();
    if (!Array.isArray(data.items)) data.items = [];
    if (!data.marks || typeof data.marks !== "object" || Array.isArray(data.marks)) {
      data.marks = {};
    }
    return data;
  } catch {
    const data = emptyBoard();
    await env.SIGHTINGS.put(BOARD_KEY, JSON.stringify(data));
    return data;
  }
}

async function writeBoard(env, data) {
  prune(data, Date.now());
  await env.SIGHTINGS.put(BOARD_KEY, JSON.stringify(data));
}

async function load(env, { writeIfPruned = false } = {}) {
  const data = await readBoard(env);
  const itemsBefore = data.items.length;
  const marksBefore = Object.keys(data.marks).length;
  prune(data, Date.now());
  const changed =
    data.items.length !== itemsBefore || Object.keys(data.marks).length !== marksBefore;
  if (writeIfPruned && changed) {
    await env.SIGHTINGS.put(BOARD_KEY, JSON.stringify(data));
  }
  return data;
}

function hitLimit(data, action, ipHash, now) {
  const rule = LIMITS[action];
  const bucket = Math.floor(now / 1000 / rule.windowSec);
  const key = `rl:${action}:${ipHash}:${bucket}`;
  const exp = (bucket + 1) * rule.windowSec * 1000;
  const mark = data.marks[key] || { n: 0, exp };
  mark.n += 1;
  mark.exp = exp;
  data.marks[key] = mark;
  return mark.n > rule.max;
}

function roundCoord(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw fail(400, "The map location was missing. Tap the map or use your location.");
  }
  return Math.round(value * 1e6) / 1e6;
}

function cleanType(value) {
  if (value == null || value === "") return "unsure";
  if (typeof value !== "string" || !TYPES.has(value)) {
    throw fail(400, "Pick brown, tiger, python, or unsure.");
  }
  return value;
}

function cleanNote(input) {
  if (input == null || input === "") return "";
  if (typeof input !== "string") throw fail(400, "The note has to be plain text.");
  const cleaned = input.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim();
  if (cleaned.length > NOTE_MAX) {
    throw fail(400, `The note is too long. Keep it under ${NOTE_MAX} characters.`);
  }
  if (/https?:\/\/|www\./i.test(cleaned)) {
    throw fail(400, "Notes can't include links.");
  }
  return cleaned;
}

async function readJson(request) {
  const declared = Number(request.headers.get("Content-Length") || "0");
  if (Number.isFinite(declared) && declared > 4000) {
    throw fail(413, "That report is too large.");
  }
  const text = await request.text();
  if (text.length > 4000) throw fail(413, "That report is too large.");
  if (!text.trim()) throw fail(400, "The report was empty.");
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    throw fail(400, "The report was not understood.");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw fail(400, "The report was not understood.");
  }
  return body;
}

async function createSighting(request, env, cors) {
  const body = await readJson(request);
  if (typeof body.hp_field === "string" && body.hp_field.trim()) {
    return json({ ok: true }, 201, cors);
  }
  const lat = roundCoord(body.lat);
  const lng = roundCoord(body.lng);
  if (!inRegion(lat, lng)) {
    throw fail(400, "That spot is outside the Northam area this map covers.");
  }
  const type = cleanType(body.type);
  const note = cleanNote(body.note);
  const now = Date.now();
  const ipHash = await hashIp(clientIp(request));
  const data = await readBoard(env);
  prune(data, now);
  if (data.items.length >= MAX_ITEMS) {
    throw fail(429, "The map is full right now. Try again later.");
  }
  const duplicate = data.items.some((item) => {
    return (
      item.reporterHash === ipHash &&
      Math.abs(item.lat - lat) < 0.002 &&
      Math.abs(item.lng - lng) < 0.002 &&
      now - item.createdAt < 10 * 60 * 1000
    );
  });
  if (duplicate) {
    throw fail(409, "You already reported a snake here just now.");
  }
  if (hitLimit(data, "create", ipHash, now)) {
    await writeBoard(env, data);
    throw fail(429, "Too many reports from your network. Wait a while and try again.");
  }
  const sighting = {
    id: crypto.randomUUID(),
    lat,
    lng,
    type,
    note,
    createdAt: now,
    lastSeenAt: now,
    expiresAt: now + TTL_MS,
    flagCount: 0,
    reporterHash: ipHash,
  };
  data.items.push(sighting);
  await writeBoard(env, data);
  return json({ sighting: publicSighting(sighting) }, 201, cors);
}

async function bumpSighting(request, env, cors, id) {
  const now = Date.now();
  const ipHash = await hashIp(clientIp(request));
  const data = await readBoard(env);
  prune(data, now);
  const item = data.items.find((row) => row.id === id);
  if (!item) throw fail(404, "That pin has expired or been removed.");
  const coolKey = `bump:${id}:${ipHash}`;
  const cool = data.marks[coolKey];
  if (cool && cool.exp > now) {
    return json({ sighting: publicSighting(item), already: true }, 200, cors);
  }
  if (hitLimit(data, "bump", ipHash, now)) {
    await writeBoard(env, data);
    throw fail(429, "Too many confirmations from your network. Wait a while and try again.");
  }
  item.lastSeenAt = now;
  item.expiresAt = now + TTL_MS;
  data.marks[coolKey] = { exp: now + BUMP_COOLDOWN_MS };
  await writeBoard(env, data);
  return json({ sighting: publicSighting(item), already: false }, 200, cors);
}

async function flagSighting(request, env, cors, id) {
  const now = Date.now();
  const ipHash = await hashIp(clientIp(request));
  const data = await readBoard(env);
  prune(data, now);
  const item = data.items.find((row) => row.id === id);
  if (!item) throw fail(404, "That pin has expired or been removed.");
  const flagKey = `flag:${id}:${ipHash}`;
  if (data.marks[flagKey] && data.marks[flagKey].exp > now) {
    return json({ ok: true, already: true, hidden: false }, 200, cors);
  }
  if (hitLimit(data, "flag", ipHash, now)) {
    await writeBoard(env, data);
    throw fail(429, "Too many reports from your network. Wait a while and try again.");
  }
  data.marks[flagKey] = { exp: now + 48 * 60 * 60 * 1000 };
  item.flagCount = (item.flagCount || 0) + 1;
  const hidden = item.flagCount >= FLAG_HIDE_AT;
  await writeBoard(env, data);
  return json({ ok: true, already: false, hidden }, 200, cors);
}

export async function handleRequest(request, env) {
  const url = new URL(request.url);
  let path = url.pathname;
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  const origin = request.headers.get("Origin");
  const cors = corsHeaders(origin);

  if (origin && !ALLOWED_ORIGINS.includes(origin)) {
    return json(
      { error: "This website is not allowed to use Snake Watch sightings." },
      403,
      cors,
    );
  }

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: cors });
  }

  try {
    if (path === "/" && request.method === "GET") {
      return new Response("Snake Watch sightings are running.", {
        status: 200,
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Cache-Control": "no-store",
          ...cors,
        },
      });
    }
    if (path === "/api/health" && request.method === "GET") {
      return json({ ok: true }, 200, cors);
    }
    if (path === "/api/sightings" && request.method === "GET") {
      const data = await load(env, { writeIfPruned: true });
      const sightings = data.items
        .map(publicSighting)
        .sort((a, b) => b.lastSeenAt - a.lastSeenAt);
      return json({ sightings }, 200, cors);
    }
    if (path === "/api/sightings" && request.method === "POST") {
      return await createSighting(request, env, cors);
    }
    const bump = path.match(/^\/api\/sightings\/([0-9a-f-]{36})\/bump$/);
    if (bump && request.method === "POST") {
      return await bumpSighting(request, env, cors, bump[1]);
    }
    const flag = path.match(/^\/api\/sightings\/([0-9a-f-]{36})\/flag$/);
    if (flag && request.method === "POST") {
      return await flagSighting(request, env, cors, flag[1]);
    }
    return json({ error: "Not found." }, 404, cors);
  } catch (error) {
    const status = Number.isInteger(error.status) ? error.status : 500;
    if (!error.status) console.error(error);
    const message = error.status
      ? error.message
      : "Something went wrong. Try again in a minute.";
    return json({ error: message }, status, cors);
  }
}

export default {
  async fetch(request, env) {
    return handleRequest(request, env);
  },
};
