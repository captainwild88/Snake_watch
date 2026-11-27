import assert from "node:assert/strict";
import test from "node:test";
import { createMemoryKV } from "../src/memory-kv.js";
import {
  ALLOWED_ORIGINS,
  BOARD_KEY,
  FLAG_HIDE_AT,
  NOTE_MAX,
  REGION,
  handleRequest,
} from "../src/index.js";

const ORIGIN = "https://captainwild88.github.io";

function call(kv, path, { method = "GET", body, origin = ORIGIN, ip = "203.0.113.8" } = {}) {
  const headers = new Headers();
  if (origin) headers.set("Origin", origin);
  if (ip) headers.set("X-Forwarded-For", ip);
  if (body !== undefined) headers.set("Content-Type", "application/json");
  return handleRequest(
    new Request("https://snake-watch.test" + path, {
      method,
      headers,
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    }),
    { SIGHTINGS: kv },
  );
}

async function create(kv, extra = {}) {
  const response = await call(kv, "/api/sightings", {
    method: "POST",
    ip: extra.ip || "203.0.113.8",
    body: {
      lat: extra.lat ?? -31.653,
      lng: extra.lng ?? 116.67,
      type: extra.type ?? "brown",
      note: extra.note ?? "On the verge",
    },
  });
  const data = await response.json();
  return { response, data };
}

test("health and friendly root do not need storage", async () => {
  const health = await handleRequest(new Request("https://snake-watch.test/api/health"), {});
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { ok: true });
  const root = await handleRequest(new Request("https://snake-watch.test/"), {});
  assert.equal(root.status, 200);
  assert.match(await root.text(), /Snake Watch/);
});

test("GitHub Pages origin is allowed and other sites are not", async () => {
  assert.ok(ALLOWED_ORIGINS.includes(ORIGIN));
  const kv = createMemoryKV();
  const ok = await call(kv, "/api/sightings");
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("access-control-allow-origin"), ORIGIN);
  assert.equal(ok.headers.get("vary"), "Origin");

  const blocked = await call(kv, "/api/sightings", { origin: "https://evil.example" });
  assert.equal(blocked.status, 403);
  assert.equal(blocked.headers.get("access-control-allow-origin"), null);

  const preflight = await call(kv, "/api/sightings", { method: "OPTIONS" });
  assert.equal(preflight.status, 204);
  assert.equal(preflight.headers.get("access-control-allow-origin"), ORIGIN);
});

test("missing storage explains itself", async () => {
  const response = await handleRequest(
    new Request("https://snake-watch.test/api/sightings", {
      headers: { Origin: ORIGIN },
    }),
    {},
  );
  assert.equal(response.status, 500);
  const data = await response.json();
  assert.match(data.error, /not connected/);
});

test("create, list, and hide private fields", async () => {
  const kv = createMemoryKV();
  const { response, data } = await create(kv, { note: "Near the river path" });
  assert.equal(response.status, 201);
  assert.equal(data.sighting.type, "brown");
  assert.equal(data.sighting.note, "Near the river path");
  assert.equal("reporterHash" in data.sighting, false);
  assert.equal("flagCount" in data.sighting, false);
  assert.doesNotMatch(JSON.stringify(data), /203\.0\.113\.8/);

  const listed = await call(kv, "/api/sightings");
  const body = await listed.json();
  assert.equal(body.sightings.length, 1);
  assert.equal(body.sightings[0].id, data.sighting.id);
});

test("rejects bad locations, types, notes, and links", async () => {
  const kv = createMemoryKV();
  const outside = await create(kv, { lat: -32.21, lng: 116.67 });
  assert.equal(outside.response.status, 400);
  const edge = await create(kv, { lat: REGION.minLat, lng: REGION.maxLng, ip: "203.0.113.9" });
  assert.equal(edge.response.status, 201);
  const north = await create(kv, { lat: REGION.maxLat + 0.01, ip: "203.0.113.10" });
  assert.equal(north.response.status, 400);

  const type = await create(kv, { type: "cobra", lng: 116.8, ip: "203.0.113.11" });
  assert.equal(type.response.status, 400);
  const omitted = await call(kv, "/api/sightings", {
    method: "POST",
    ip: "203.0.113.12",
    body: { lat: -31.7, lng: 116.6 },
  });
  assert.equal(omitted.status, 201);
  assert.equal((await omitted.json()).sighting.type, "unsure");

  const longNote = await create(kv, { note: "a".repeat(NOTE_MAX + 1), lng: 116.9, ip: "203.0.113.13" });
  assert.equal(longNote.response.status, 400);
  const okNote = await create(kv, { note: "b".repeat(NOTE_MAX), lng: 116.91, ip: "203.0.113.14" });
  assert.equal(okNote.response.status, 201);

  const link = await create(kv, { note: "see https://example.com", lng: 116.92, ip: "203.0.113.15" });
  assert.equal(link.response.status, 400);
});

test("honeypot and duplicate pin and rate limit", async () => {
  const kv = createMemoryKV();
  const spam = await call(kv, "/api/sightings", {
    method: "POST",
    body: { lat: -31.65, lng: 116.67, hp_field: "https://spam.example" },
  });
  assert.equal(spam.status, 201);
  assert.equal((await (await call(kv, "/api/sightings")).json()).sightings.length, 0);

  const first = await create(kv, { ip: "198.51.100.4" });
  assert.equal(first.response.status, 201);
  const second = await create(kv, { ip: "198.51.100.4" });
  assert.equal(second.response.status, 409);

  const limited = createMemoryKV();
  for (let i = 0; i < 8; i += 1) {
    const response = await create(limited, {
      ip: "198.51.100.20",
      lng: 116.4 + i * 0.02,
      note: "pin " + i,
    });
    assert.equal(response.response.status, 201, "create " + i);
  }
  const blocked = await create(limited, { ip: "198.51.100.20", lng: 116.8, note: "nine" });
  assert.equal(blocked.response.status, 429);
  const other = await create(limited, { ip: "198.51.100.21", lng: 116.85, note: "other" });
  assert.equal(other.response.status, 201);
});

test("bump refreshes the pin and a quick second bump does not", async () => {
  const kv = createMemoryKV();
  const { data } = await create(kv);
  await new Promise((resolve) => setTimeout(resolve, 20));
  const bump = await call(kv, `/api/sightings/${data.sighting.id}/bump`, { method: "POST", body: {} });
  assert.equal(bump.status, 200);
  const bumped = await bump.json();
  assert.equal(bumped.already, false);
  assert.ok(bumped.sighting.lastSeenAt > data.sighting.lastSeenAt);
  assert.ok(bumped.sighting.expiresAt > data.sighting.expiresAt);
  const again = await call(kv, `/api/sightings/${data.sighting.id}/bump`, { method: "POST", body: {} });
  const repeat = await again.json();
  assert.equal(repeat.already, true);
  assert.equal(repeat.sighting.lastSeenAt, bumped.sighting.lastSeenAt);
});

test("three different reports hide a pin and the same person only counts once", async () => {
  assert.equal(FLAG_HIDE_AT, 3);
  const kv = createMemoryKV();
  const { data } = await create(kv, { ip: "203.0.113.40" });
  const id = data.sighting.id;
  const once = await call(kv, `/api/sightings/${id}/flag`, { method: "POST", ip: "203.0.113.41", body: {} });
  assert.equal((await once.json()).hidden, false);
  const twiceSame = await call(kv, `/api/sightings/${id}/flag`, { method: "POST", ip: "203.0.113.41", body: {} });
  assert.equal((await twiceSame.json()).already, true);
  assert.equal((await (await call(kv, "/api/sightings")).json()).sightings.length, 1);
  await call(kv, `/api/sightings/${id}/flag`, { method: "POST", ip: "203.0.113.42", body: {} });
  const third = await call(kv, `/api/sightings/${id}/flag`, { method: "POST", ip: "203.0.113.43", body: {} });
  assert.equal((await third.json()).hidden, true);
  assert.equal((await (await call(kv, "/api/sightings")).json()).sightings.length, 0);
});

test("expired pins disappear and are removed from storage", async () => {
  const kv = createMemoryKV();
  const now = Date.now();
  await kv.put(
    BOARD_KEY,
    JSON.stringify({
      items: [
        {
          id: "11111111-1111-4111-8111-111111111111",
          lat: -31.65,
          lng: 116.67,
          type: "tiger",
          note: "old",
          createdAt: now - 48 * 60 * 60 * 1000,
          lastSeenAt: now - 48 * 60 * 60 * 1000,
          expiresAt: now - 1000,
          flagCount: 0,
          reporterHash: "abc",
        },
      ],
      marks: { "rl:old": { n: 1, exp: now - 1000 } },
    }),
  );
  const response = await call(kv, "/api/sightings");
  assert.deepEqual(await response.json(), { sightings: [] });
  const stored = JSON.parse(await kv.get(BOARD_KEY));
  assert.equal(stored.items.length, 0);
  assert.deepEqual(stored.marks, {});
});

test("bad JSON and oversized reports are refused", async () => {
  const kv = createMemoryKV();
  const bad = await call(kv, "/api/sightings", { method: "POST", body: "nope" });
  assert.equal(bad.status, 400);
  const empty = await call(kv, "/api/sightings", { method: "POST", body: "" });
  assert.equal(empty.status, 400);
  const huge = await call(kv, "/api/sightings", { method: "POST", body: "x".repeat(5000) });
  assert.equal(huge.status, 413);
  const missing = await call(kv, "/api/nope");
  assert.equal(missing.status, 404);
});
