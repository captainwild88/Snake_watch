// Snake Watch page behaviour. Contacts come from data/contacts.js.
// The map works before sightings are connected. Reporting needs API_BASE
// in js/config.js, which the Deploy Worker action fills in.

(function () {
  // Keep these numbers identical to REGION in worker/src/index.js.
  const REGION = {
    minLat: -32.2,
    maxLat: -31.25,
    minLng: 116.15,
    maxLng: 117.15,
  };
  const POLL_MS = 30000;
  const TTL_MS = 24 * 60 * 60 * 1000;
  const TYPES = {
    brown: { label: "Brown / dugite", color: "#7a3e09" },
    tiger: { label: "Tiger", color: "#c2410c" },
    python: { label: "Python", color: "#1d4e89" },
    unsure: { label: "Not sure", color: "#3f3f46" },
  };

  const contactsEl = document.querySelector("#contacts");
  const statusEl = document.querySelector("#map-status");
  const reportBtn = document.querySelector("#report-btn");
  const locateBtn = document.querySelector("#locate-btn");
  const sheet = document.querySelector("#report-sheet");
  const form = sheet;
  const noteEl = document.querySelector("#note");
  const noteCount = document.querySelector("#note-count");
  const pinStatus = document.querySelector("#pin-status");
  const reportError = document.querySelector("#report-error");
  const listEl = document.querySelector("#sighting-list");
  const emptyEl = document.querySelector("#sighting-empty");
  const submitBtn = document.querySelector("#submit-report");
  const useLocationBtn = document.querySelector("#use-location");

  let map = null;
  let sightingLayer = null;
  let youMarker = null;
  let draftMarker = null;
  let draft = null;
  let reportMode = false;
  let sightings = [];
  let openId = null;
  let refreshing = false;
  let pollTimer = null;

  function apiBase() {
    const raw = (window.SNAKE_WATCH_CONFIG && window.SNAKE_WATCH_CONFIG.API_BASE) || "";
    return String(raw).replace(/\/$/, "");
  }

  function setStatus(text) {
    statusEl.textContent = text;
  }

  function toTel(number) {
    const digits = String(number).replace(/\D/g, "");
    if (digits.startsWith("61")) return "+" + digits;
    if (digits.startsWith("0")) return "+61" + digits.slice(1);
    return "+61" + digits;
  }

  function inRegion(lat, lng) {
    return lat >= REGION.minLat && lat <= REGION.maxLat && lng >= REGION.minLng && lng <= REGION.maxLng;
  }

  function typeLabel(type) {
    return (TYPES[type] && TYPES[type].label) || "Snake";
  }

  function formatAge(ts) {
    const min = Math.max(0, Math.round((Date.now() - ts) / 60000));
    if (min < 1) return "just now";
    if (min === 1) return "1 min ago";
    if (min < 60) return min + " min ago";
    const hr = Math.round(min / 60);
    if (hr <= 1) return "1 hr ago";
    if (hr < 24) return hr + " hr ago";
    return "24 hr ago";
  }

  function ageText(sighting) {
    const bumped = sighting.lastSeenAt - sighting.createdAt > 60000;
    const label = formatAge(sighting.lastSeenAt);
    return bumped ? "Confirmed " + label : label;
  }

  function pinOpacity(lastSeenAt) {
    const age = Date.now() - lastSeenAt;
    const t = Math.min(1, Math.max(0, age / TTL_MS));
    return 1 - t * 0.65;
  }

  function isFresh(sighting) {
    return (
      sighting &&
      typeof sighting.expiresAt === "number" &&
      sighting.expiresAt > Date.now() &&
      typeof sighting.lat === "number" &&
      typeof sighting.lng === "number"
    );
  }

  function renderContacts() {
    const people = window.SNAKE_WATCH_CONTACTS;
    if (!Array.isArray(people) || people.length === 0) {
      const p = document.createElement("p");
      p.textContent = "The catcher list didn't load. Call 000 for a snakebite.";
      contactsEl.append(p);
      return;
    }
    for (const person of people) contactsEl.append(contactCard(person));
  }

  function contactCard(person) {
    const card = document.createElement("article");
    card.className = person.referrer ? "card card-refer" : "card";
    const heading = document.createElement("h3");
    heading.textContent = person.name || "Catcher";
    card.append(heading);
    if (person.badge) {
      const badge = document.createElement("p");
      badge.className = "badge";
      badge.textContent = person.badge;
      card.append(badge);
    }
    if (person.person) {
      const line = document.createElement("p");
      line.className = "person";
      line.textContent = person.person;
      card.append(line);
    }
    if (person.area) {
      const line = document.createElement("p");
      line.className = "area";
      line.textContent = person.area;
      card.append(line);
    }
    const meta = [person.hours, person.fees].filter(Boolean).join(" · ");
    if (meta) {
      const line = document.createElement("p");
      line.className = "meta";
      line.textContent = meta;
      card.append(line);
    }
    if (person.note) {
      const line = document.createElement("p");
      line.className = "note";
      line.textContent = person.note;
      card.append(line);
    }
    for (const phone of person.phones || []) {
      const link = document.createElement("a");
      link.className = person.referrer ? "btn btn-call btn-refer" : "btn btn-call";
      link.href = "tel:" + toTel(phone.number);
      link.textContent = phone.label + " · " + phone.number;
      card.append(link);
    }
    if (person.email) {
      const link = document.createElement("a");
      link.className = "btn btn-email";
      link.href = "mailto:" + person.email;
      // Allow the address to wrap after @ or a dot, not in the middle of a word.
      link.textContent = "Email " + person.email.replace("@", "@\u200b").replaceAll(".", ".\u200b");
      card.append(link);
    }
    return card;
  }

  function pinIcon(type) {
    const color = (TYPES[type] && TYPES[type].color) || TYPES.unsure.color;
    return L.divIcon({
      className: "snake-pin",
      iconSize: [30, 30],
      iconAnchor: [15, 15],
      popupAnchor: [0, -16],
      html: '<span style="background:' + color + '"></span>',
    });
  }

  function draftIcon() {
    return L.divIcon({
      className: "draft-pin",
      iconSize: [30, 30],
      iconAnchor: [15, 15],
      html: "<span></span>",
    });
  }

  function startMap() {
    if (typeof L === "undefined") {
      document.querySelector("#map").textContent = "The map didn't load. Catcher numbers above still work.";
      setStatus("The map didn't load. Catcher numbers above still work.");
      return;
    }
    map = L.map("map", { zoomControl: true });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);
    // Northam in the middle, with Toodyay, York, Bakers Hill, Grass Valley,
    // Clackline and Beverley in the opening view.
    const view = L.latLngBounds([-32.16, 116.32], [-31.46, 117.0]);
    map.fitBounds(view, { padding: [12, 12], maxZoom: 12 });
    map.setMinZoom(9);
    map.setMaxBounds(
      L.latLngBounds(
        [REGION.minLat - 0.35, REGION.minLng - 0.35],
        [REGION.maxLat + 0.35, REGION.maxLng + 0.35],
      ),
    );
    sightingLayer = L.layerGroup().addTo(map);
    map.on("click", (event) => {
      if (!reportMode) return;
      setDraft(event.latlng.lat, event.latlng.lng);
    });
    window.addEventListener("orientationchange", () => {
      setTimeout(() => map.invalidateSize(), 250);
    });
  }

  function setDraft(lat, lng) {
    if (!inRegion(lat, lng)) {
      setReportError("That spot is outside the Northam area this map covers.");
      return;
    }
    draft = { lat: lat, lng: lng };
    if (draftMarker) map.removeLayer(draftMarker);
    draftMarker = L.marker([lat, lng], { icon: draftIcon(), zIndexOffset: 1000 }).addTo(map);
    pinStatus.textContent = "Pin set. Choose a type if you know it, then submit.";
    setReportError("");
  }

  function clearDraft() {
    draft = null;
    if (draftMarker && map) map.removeLayer(draftMarker);
    draftMarker = null;
    pinStatus.textContent = "No pin yet. Tap the map, or use your location.";
  }

  function setReportError(text) {
    reportError.textContent = text || "";
  }

  function closeReport() {
    reportMode = false;
    sheet.hidden = true;
    if (map) map.getContainer().classList.remove("picking");
    clearDraft();
    noteEl.value = "";
    noteCount.textContent = "0 / 140";
    const unsure = form.querySelector('input[value="unsure"]');
    if (unsure) unsure.checked = true;
    const trap = document.querySelector("#hp_field");
    if (trap) trap.value = "";
    setReportError("");
  }

  function bindReport() {
    reportBtn.disabled = !apiBase();
    reportBtn.addEventListener("click", () => {
      if (!apiBase()) {
        setStatus("Sightings aren't connected yet. Catcher phone numbers above still work.");
        return;
      }
      reportMode = true;
      sheet.hidden = false;
      if (map) map.getContainer().classList.add("picking");
      sheet.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
    document.querySelector("#cancel-report").addEventListener("click", closeReport);
    noteEl.addEventListener("input", () => {
      noteCount.textContent = noteEl.value.length + " / 140";
    });
    useLocationBtn.addEventListener("click", async () => {
      setReportError("");
      useLocationBtn.disabled = true;
      try {
        const pos = await getPosition();
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        if (!inRegion(lat, lng)) {
          setReportError("You're outside the Northam area this map covers. If the snake is in town, tap the map.");
          return;
        }
        if (map) map.setView([lat, lng], Math.max(map.getZoom(), 14));
        setDraft(lat, lng);
      } catch (error) {
        setReportError(error.message);
      } finally {
        useLocationBtn.disabled = false;
      }
    });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      setReportError("");
      if (!draft) {
        setReportError("Tap the map where you saw the snake, or use your location.");
        return;
      }
      const chosen = form.querySelector("input[name=type]:checked");
      const type = chosen ? chosen.value : "unsure";
      const website = document.querySelector("#hp_field");
      submitBtn.disabled = true;
      try {
        const data = await post("/api/sightings", {
          lat: draft.lat,
          lng: draft.lng,
          type: type,
          note: noteEl.value,
          hp_field: website ? website.value : "",
        });
        if (data.sighting) {
          sightings.unshift(data.sighting);
          draw();
        }
        closeReport();
        setStatus("Reported. The pin stays up for 24 hours unless people flag it.");
      } catch (error) {
        setReportError(error.message);
      } finally {
        submitBtn.disabled = false;
      }
    });
  }

  function bindLocate() {
    locateBtn.addEventListener("click", async () => {
      locateBtn.disabled = true;
      try {
        const pos = await getPosition();
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        if (!map) return;
        if (youMarker) map.removeLayer(youMarker);
        youMarker = L.circleMarker([lat, lng], {
          radius: 9,
          color: "#161616",
          weight: 3,
          fillColor: "#38bdf8",
          fillOpacity: 1,
        }).addTo(map);
        youMarker.bindPopup("You are here");
        const bounds = map.options.maxBounds;
        if (bounds && bounds.contains([lat, lng])) {
          map.setView([lat, lng], Math.max(map.getZoom(), 14));
        } else {
          setStatus("You're a long way from Northam. The map stays on the local area. You can still call a catcher.");
        }
      } catch (error) {
        setStatus(error.message);
      } finally {
        locateBtn.disabled = false;
      }
    });
  }

  function getPosition() {
    return new Promise((resolve, reject) => {
      if (!navigator.geolocation) {
        reject(new Error("This phone can't share its location. Tap the map instead."));
        return;
      }
      navigator.geolocation.getCurrentPosition(resolve, (error) => {
        if (error && error.code === 1) {
          reject(new Error("Location is blocked. Allow location for this site, or tap the map."));
        } else {
          reject(new Error("Couldn't find you. Tap the map where you saw the snake."));
        }
      }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 });
    });
  }

  async function post(path, body) {
    const base = apiBase();
    if (!base) {
      const error = new Error("Sightings aren't connected yet.");
      error.status = 0;
      throw error;
    }
    const response = await fetch(base + path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {}),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error || "That didn't work. Try again.");
      error.status = response.status;
      throw error;
    }
    return data;
  }

  function actionRow(sighting) {
    const row = document.createElement("div");
    row.className = "row";
    const still = document.createElement("button");
    still.type = "button";
    still.className = "btn btn-primary";
    still.textContent = "Still there";
    still.addEventListener("click", () => onBump(sighting.id));
    const flag = document.createElement("button");
    flag.type = "button";
    flag.className = "btn btn-secondary";
    flag.textContent = "Report";
    flag.addEventListener("click", () => onFlag(sighting.id));
    row.append(still, flag);
    return row;
  }

  function popupElement(sighting) {
    const root = document.createElement("div");
    root.className = "popup";
    const title = document.createElement("p");
    title.className = "popup-title";
    title.textContent = typeLabel(sighting.type);
    const age = document.createElement("p");
    age.textContent = ageText(sighting);
    root.append(title, age);
    if (sighting.note) {
      const note = document.createElement("p");
      note.textContent = sighting.note;
      root.append(note);
    }
    root.append(actionRow(sighting));
    return root;
  }

  function draw() {
    const stillOpen = openId;
    const fresh = sightings.filter(isFresh).sort((a, b) => b.lastSeenAt - a.lastSeenAt);
    sightings = fresh;
    if (sightingLayer) {
      sightingLayer.clearLayers();
      for (const sighting of fresh) {
        const marker = L.marker([sighting.lat, sighting.lng], {
          icon: pinIcon(sighting.type),
          opacity: pinOpacity(sighting.lastSeenAt),
        });
        marker.bindPopup(popupElement(sighting));
        marker.on("popupopen", () => {
          openId = sighting.id;
        });
        marker.on("popupclose", () => {
          if (openId === sighting.id) openId = null;
        });
        marker.addTo(sightingLayer);
        if (stillOpen === sighting.id) marker.openPopup();
      }
    }
    renderList(fresh);
  }

  function renderList(items) {
    listEl.replaceChildren();
    if (!apiBase()) {
      emptyEl.hidden = true;
      return;
    }
    emptyEl.hidden = items.length !== 0;
    for (const sighting of items) {
      const item = document.createElement("li");
      item.className = "sighting";
      const title = document.createElement("p");
      title.className = "sighting-title";
      title.textContent = typeLabel(sighting.type) + " · " + ageText(sighting);
      item.append(title);
      if (sighting.note) {
        const note = document.createElement("p");
        note.textContent = sighting.note;
        item.append(note);
      }
      item.append(actionRow(sighting));
      listEl.append(item);
    }
  }

  function liveStatus(count) {
    if (count === 0) return "Live. No reports in the last 24 hours.";
    if (count === 1) return "Live. 1 report in the last 24 hours.";
    return "Live. " + count + " reports in the last 24 hours.";
  }

  async function refresh() {
    if (refreshing) return;
    const base = apiBase();
    reportBtn.disabled = !base;
    if (!base) {
      setStatus("Sightings aren't connected yet. Catcher phone numbers above still work.");
      return;
    }
    if (navigator.onLine === false) {
      setStatus("You're offline. Catcher numbers are still on this page if it saved them. Sightings need a connection.");
      return;
    }
    refreshing = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(base + "/api/sightings", {
        signal: controller.signal,
        cache: "no-store",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Could not load sightings.");
      sightings = Array.isArray(data.sightings) ? data.sightings : [];
      draw();
      setStatus(liveStatus(sightings.length));
    } catch {
      setStatus("Couldn't load sightings. Phone numbers above still work. Trying again soon.");
    } finally {
      clearTimeout(timer);
      refreshing = false;
    }
  }

  async function onBump(id) {
    try {
      const data = await post("/api/sightings/" + id + "/bump", {});
      if (data.sighting) {
        const index = sightings.findIndex((item) => item.id === id);
        if (index >= 0) sightings[index] = data.sighting;
        else sightings.unshift(data.sighting);
        draw();
      }
      setStatus(data.already ? "You already confirmed that pin just now." : "Thanks. That pin stays up for another 24 hours.");
    } catch (error) {
      if (error.status === 404) {
        sightings = sightings.filter((item) => item.id !== id);
        draw();
      }
      setStatus(error.message);
    }
  }

  async function onFlag(id) {
    const ok = window.confirm("Report this pin as junk? It is hidden after a few people report it.");
    if (!ok) return;
    try {
      const data = await post("/api/sightings/" + id + "/flag", {});
      if (data.hidden) {
        sightings = sightings.filter((item) => item.id !== id);
        draw();
        setStatus("Thanks. That pin is hidden.");
        return;
      }
      setStatus(data.already ? "You already reported that pin." : "Thanks. If more people report it, the pin is hidden.");
    } catch (error) {
      if (error.status === 404) {
        sightings = sightings.filter((item) => item.id !== id);
        draw();
      }
      setStatus(error.message);
    }
  }

  function startPoll() {
    if (pollTimer) clearInterval(pollTimer);
    pollTimer = setInterval(() => {
      if (document.visibilityState === "hidden") return;
      refresh();
    }, POLL_MS);
  }

  function setupInstall() {
    const installBtn = document.querySelector("#install-btn");
    const iosHint = document.querySelector("#ios-hint");
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone;
    if (standalone) return;
    const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    if (ios) iosHint.hidden = false;
    let deferred = null;
    window.addEventListener("beforeinstallprompt", (event) => {
      event.preventDefault();
      deferred = event;
      installBtn.hidden = false;
    });
    installBtn.addEventListener("click", async () => {
      if (!deferred) return;
      deferred.prompt();
      await deferred.userChoice;
      deferred = null;
      installBtn.hidden = true;
    });
  }

  renderContacts();
  setupInstall();
  try {
    startMap();
  } catch {
    setStatus("The map didn't load. Catcher numbers above still work.");
  }
  bindReport();
  bindLocate();
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
  window.addEventListener("offline", () => {
    setStatus("You're offline. Catcher numbers are still on this page if it saved them. Sightings need a connection.");
  });
  window.addEventListener("online", () => refresh());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") refresh();
  });
  refresh();
  startPoll();
  setInterval(() => {
    if (sightings.length) draw();
  }, 60000);
})();
