# Snake Watch

Phone numbers for snake catchers around Northam, Western Australia, and a shared map of recent sightings.

**Website (after the one-time Pages switch in [SETUP.md](SETUP.md)):** https://captainwild88.github.io/snake_watch/

The catcher list and the **Call** buttons work as soon as that page is up. The live map turns on after the Cloudflare steps in [SETUP.md](SETUP.md). No account and no login.

## On the site

- Tap **Call** to ring a catcher. Jaydes is first, with a Shire recommended badge.
- Tap **Call 000** for a snakebite. Short first-aid notes are on the red strip.
- See Northam, Toodyay, York, Bakers Hill, Grass Valley, Clackline and Beverley on the map.
- Tap **Report snake** to drop a pin. Pins show how long ago they were reported, fade, and disappear after 24 hours.
- **Still there** keeps a pin for another 24 hours. **Report** flags junk. Three flags hide a pin.

## Change a phone number

Edit [site/data/contacts.js](site/data/contacts.js), commit it to `main`, and wait a couple of minutes. Click-by-click steps are in [SETUP.md](SETUP.md).

## Turn on live sightings

Follow [SETUP.md](SETUP.md). You paste two secrets and press one button. You do not write any code.

Until that is done, the map says sightings aren't connected yet. The phone numbers still work.

## Your own web address later

The site uses relative links, so the same files work at `https://captainwild88.github.io/snake_watch/` and at the root of a domain you add later. Steps are in [SETUP.md](SETUP.md).

## For someone technical

- Website files are in `site/`. There is no build step.
- The sightings API is in `worker/`. It uses Workers KV (one key), not D1.
- Tests: `npm test`
- Local preview with a pretend sightings server: `npm run preview` then open http://127.0.0.1:8080/
- Map library: [Leaflet 1.9.4](https://leafletjs.com/) (BSD-2-Clause), in `site/vendor/leaflet/`. Tiles © OpenStreetMap contributors.
