# Set up Snake Watch

This is for Brody. You do not need to write code.

The phone numbers are ready. GitHub still needs you to switch the website on (step A, about one minute). The shared snake map needs two Cloudflare secrets after that (steps 1 to 4).

## A. Switch the website on

GitHub will not publish until this repository has a Pages site. Choosing **GitHub Actions** in the menu is not enough if the page never shows a site address. GitHub's own record for this repo still says Pages is off, which is why publish answers "Not Found".

1. Open [Pages settings](https://github.com/captainwild88/Snake_watch/settings/pages).
2. Under **Build and deployment**, set **Source** to **Deploy from a branch**.
3. Branch: **main**, folder: **/ (root)**. Click **Save**.
4. Wait until the page shows a site address (it can say the site is being built).
5. Set **Source** back to **GitHub Actions**. Leave it there.
6. Open [Deploy website](https://github.com/captainwild88/Snake_watch/actions/workflows/pages.yml). Click **Run workflow**, branch **main**, then the green **Run workflow**. Do not re-run an older failed run. That repeats the old steps.
7. Wait until that newest row is a green tick.
8. Open the address GitHub shows on the Pages settings page:
   - https://captainwild88.github.io/snake_watch/
   - https://captainwild88.github.io/Snake_watch/

The catcher list and **Call** buttons work as soon as that page loads. The map says sightings are not connected yet. That is normal until step 4.

## B. Turn on the shared map

You need:

- The Cloudflare account you already have
- The API token from the **Edit Cloudflare Workers** template (or a new one, if you did not save the old one)
- About 10 minutes

The map uses **Workers KV** (a small store Cloudflare includes with Workers). It does **not** use D1. You do not add a D1 permission.

## 1. Copy your Cloudflare Account ID

1. Open [https://dash.cloudflare.com/](https://dash.cloudflare.com/).
2. Click **Workers & Pages**.
3. On the right-hand side, copy **Account ID**. It is 32 letters and numbers.
4. If you cannot see it, use Cloudflare's picture guide: [Find your account ID](https://developers.cloudflare.com/fundamentals/account/find-account-and-zone-ids/).

This is not a password. The API token is the secret. The Account ID just says which account to use. They must be from the same Cloudflare account.

## 2. Add two secrets on GitHub

Secrets stay locked on GitHub. They are not put in the website and they are not written into the code.

1. Open [the secrets page](https://github.com/captainwild88/snake_watch/settings/secrets/actions).
2. Click the green **New repository secret** button.
3. Name: `CLOUDFLARE_API_TOKEN`
4. Secret: paste your Cloudflare API token.
5. Click **Add secret**.
6. Click **New repository secret** again.
7. Name: `CLOUDFLARE_ACCOUNT_ID`
8. Secret: paste the Account ID from step 1.
9. Click **Add secret**.

The names have to match exactly, all capitals, with the underscores.

You should now see two secrets in the list. GitHub hides the values. That is normal.

### If you do not still have the token

Cloudflare only shows a token once, when you create it. If you did not save it:

1. Open [API tokens](https://dash.cloudflare.com/profile/api-tokens).
2. Click **Create Token**.
3. Find **Edit Cloudflare Workers** and click **Use template**.
4. Leave the permissions as they are. Click **Continue to summary**, then **Create Token**.
5. Copy the token immediately and paste it as `CLOUDFLARE_API_TOKEN` above.

That template already includes the two permissions this project needs:

- **Account → Workers Scripts → Edit** (so GitHub can upload the sightings program)
- **Account → Workers KV Storage → Edit** (so GitHub can create the pin storage)

No extra permission is required. Do not add **D1**. If a later project asked for D1, that extra permission would be **Account → D1 → Edit**. Snake Watch does not need it.

### Only if Deploy Worker fails and the log mentions KV or permissions

Your template token should already work. If you built a custom token and removed storage, edit the token:

1. Open [API tokens](https://dash.cloudflare.com/profile/api-tokens).
2. Click the three dots on the token, then **Edit**.
3. Click **Add more**.
4. Add **Workers KV Storage**, resource **Account**, access **Edit**.
5. Also check **Workers Scripts** is **Edit** on **Account**.
6. Save. If Cloudflare shows a new token value, paste it into the `CLOUDFLARE_API_TOKEN` secret (open the secret, **Update**).
7. Run the workflow again (step 3).

## 3. Run Deploy Worker

1. Open [Deploy Worker](https://github.com/captainwild88/snake_watch/actions/workflows/worker.yml).
2. Click **Run workflow** on the right.
3. Branch: **main**.
4. Click the green **Run workflow** button.
5. A new row appears at the top. Click it and wait until the yellow dot turns into a green tick. This usually takes one or two minutes.

The first automatic run, before the secrets exist, is red. That is expected. The phone list still works. After the secrets are saved, use **Run workflow** (or open the red run and click **Re-run jobs**).

### If it says there is no workers.dev subdomain

The first time an account uses Workers, Cloudflare asks you to pick a name.

1. Open [Cloudflare](https://dash.cloudflare.com/) → **Workers & Pages**.
2. Choose a subdomain when it asks. Anything is fine, for example `brody-northam`. You will get an address ending in `.workers.dev`.
3. Come back to the failed run and click **Re-run jobs**.

## 4. Check it on your phone

1. Open [https://captainwild88.github.io/snake_watch/](https://captainwild88.github.io/snake_watch/).
2. The map should say **Live** instead of "Sightings aren't connected yet".
3. Tap **Report snake**, tap the map, tap **Submit report**.
4. Open the same page on another phone, or ask someone nearby. The pin can take up to a minute to show. That delay is normal.
5. Tap **Report** on your test pin if you want to flag it. Three flags hide a pin. It also disappears 24 hours after the last "Still there".

To put the icon on your home screen: on Android, use **Add Snake Watch to your home screen** if it appears, or the browser menu. On iPhone, tap Share, then **Add to Home Screen**. After you have opened the page once online, the catcher numbers still show if you later have no signal. The map itself needs a connection.

## Change a phone number

1. Open [site/data/contacts.js](https://github.com/captainwild88/snake_watch/blob/main/site/data/contacts.js).
2. Click the pencil (**Edit this file**).
3. Change the number inside the quotes. You can keep the spaces.
4. Click **Commit changes**. Leave the branch as **main**.
5. Wait about two minutes, then refresh the website.

The **Deploy website** action does this for you. You can watch it under [Actions](https://github.com/captainwild88/snake_watch/actions).

## Add your own web address later

You can keep using the GitHub address. When you have a domain:

1. Open [Pages settings](https://github.com/captainwild88/snake_watch/settings/pages).
2. Under **Custom domain**, type the domain (for example `snakes.example.com`) and click **Save**.
3. GitHub shows DNS records. At the place you bought the domain, add the records GitHub lists. Their guide, with pictures: [Managing a custom domain](https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site).
4. Wait until GitHub says the DNS check succeeded. Turn on **Enforce HTTPS** when it is offered.
5. Let the snake map accept the new address:
   1. Open [worker/src/index.js](https://github.com/captainwild88/snake_watch/blob/main/worker/src/index.js).
   2. Click the pencil.
   3. Find `ALLOWED_ORIGINS`.
   4. Add a new line with your address in quotes, including `https://`, and a comma at the end. No path on the end. If you use both `www` and the bare name, add both lines.

      ```javascript
      "https://snakes.example.com",
      "https://www.snakes.example.com",
      ```

   5. Click **Commit changes** on the `main` branch.
6. **Deploy Worker** starts on its own because that file lives in `worker/`. Wait for the green tick. Reporting then works on the new address as well as on the GitHub address.

You do not change any file paths. The same website files work in the GitHub folder (`/snake_watch/`) and at the root of your domain.

## If something looks wrong

| What you see | What to do |
| --- | --- |
| **Deploy website** is red and says Pages has not been enabled, or "Not Found" | Do step A above. Set **Source** to **GitHub Actions**, then **Re-run jobs**. |
| **Deploy Worker** is red and says secrets are needed | Do steps 1 and 2, then **Re-run jobs**. The phone numbers still work. |
| **Deploy Worker** mentions KV, authentication, or permission | Add **Account → Workers KV Storage → Edit** as described in step 2, then re-run. Do not add D1. |
| **Deploy Worker** says there is no workers.dev address | Pick a subdomain in Cloudflare (step 3), then re-run. |
| The map says sightings aren't connected | Deploy Worker has not finished green yet, or the page is an old copy. Wait a minute and refresh. |
| A new pin is slow to appear on another phone | Normal. Allow up to a minute. |
| A call button does nothing | The number is in `site/data/contacts.js`. Check it still has quotes around it. |

## What is stored

There are no accounts. A pin stores the spot, the snake type, the note, and the time. For spam control the server also stores a scrambled code for the network address, not the address itself and not a name. Pins and those codes are removed when the pin expires (24 hours, or sooner if people flag it).
