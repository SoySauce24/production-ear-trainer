# Ear Trainer

A browser app that trains you to hear compression: whether it's there, how much, attack, release, and ratio vs. limiting. Each drill adapts to you (2-down/1-up staircase) and records your threshold over time, separately for headphones and monitors.

It runs as one Cloudflare Worker on the **free Workers plan, with no card needed**:

- `public/index.html` is the whole app (no build step). It also works when opened straight from disk, but then audio can only be stored in that browser.
- `src/worker.js` serves the app and a small private API for your audio library. The library lives in **Workers KV**, which holds 1 GB on the free plan: roughly ten edited Cambridge-MT sessions or two to three full ones. Every API request needs you to be signed in with your password.

## Use it

- **Train:** pick a step on the left and press Start. Use `1` / `2` / `3` to switch between A, B and Dry while it plays, and press `Enter` to answer with the version you're hearing.
- **Library:** drop songs, stems, a folder, or a Cambridge-MT ZIP. You choose which stems to keep, set their types (drums, bass, vocal, full mix, other), and choose whether they go to your private cloud library or stay in this browser. A session with two or more drum tracks also gets a **drum bus** source, which sums the drum tracks.
- WAV files are read a few seconds at a time with HTTP Range requests, so long songs and big sessions never have to be downloaded in full.

## One-time Cloudflare setup (free, no card)

The KV namespace `ear-trainer-audio` already exists in your account, and its id is in `wrangler.jsonc`.

1. **Deploy from GitHub.** In the Cloudflare dashboard, go to Workers & Pages, choose Create, then Import a repository, and pick this repo. Leave the build command empty and keep the deploy command as `npx wrangler deploy`. From then on, every push to `main` redeploys. The app runs at `https://production-ear-trainer.<your-subdomain>.workers.dev`.
2. **Set your password.** On the Worker, go to Settings, then Variables and Secrets, and add a **Secret** named `APP_PASSWORD`. Make it at least 12 characters; a long passphrase is best. The password never goes in the repo.
3. Open the site, go to the Library tab, and sign in. You stay signed in for 180 days on that browser. Changing the password signs every browser out.

Until the password is set, the audio API answers `503` and refuses every read and upload. The app itself still works with files stored in the browser.

### Free plan limits that matter here

- **KV storage, 1 GB.** The Library tab shows how much you've used, and the import window stops you before you go over. Remove sessions you're done with to make room.
- **KV writes, 1,000 a day.** Uploads go in 5 MB pieces, so a 500 MB session takes about 150 writes. That leaves plenty of room, but avoid uploading more than a few full sessions in a single day.
- **Worker requests, 100,000 a day.** Each question makes only a few requests.

### Optional: R2 and Cloudflare Access instead

R2 gives you 10 GB, and Cloudflare Access gives you a proper Cloudflare login instead of a password. Both are free at this size, but turning them on asks for a payment card. To switch:

1. In `wrangler.jsonc`, replace the `kv_namespaces` block with `"r2_buckets": [{ "binding": "AUDIO", "bucket_name": "ear-trainer-audio" }]`, and create that bucket in R2.
2. On the Worker, go to Settings, then Domains & Routes, and turn on **Cloudflare Access** for `workers.dev`. Allow only your email.
3. Copy the app's **AUD tag** and your **team domain** (`<team>.cloudflareaccess.com`) into `ACCESS_AUD` and `ACCESS_TEAM_DOMAIN` in `wrangler.jsonc`.

When the Access settings are filled in, the Worker uses Access instead of the password.

## Local development

```sh
npm install
npm run dev     # wrangler dev at http://localhost:8787 with local KV, sign-in check bypassed
npm test        # sign-in, KV storage and Access token tests
```

`npm run dev` sets `DEV_NO_AUTH=true` for the local server only. Never set it on the deployed Worker. To try the password sign-in locally, put `APP_PASSWORD="..."` in a `.dev.vars` file (it's gitignored) and run `npx wrangler dev`.

## About the audio

The [Cambridge-MT Mixing Secrets library](https://cambridge-mt.com/ms/mtk/) allows non-profit educational use. Keep its files in your private library for your own practice, and don't share the password. The built-in loops are synthesized inside the app, so they can be shared freely.

## Storage layout

- `library.json`: the list of your files and their analysis (type, duration, loudness envelope, WAV header).
- Audio files have keys like `audio/<session>/<id>-<name>.wav`. In KV, each file is stored as a `m:<key>` entry with its size, plus `c:<key>:<n>` entries holding 5 MB pieces. The Worker puts the pieces back together for HTTP Range reads. In R2, each file is one object, and uploads over 50 MB are sent in parts.
