# Ear Trainer

A browser app that trains you to hear compression: whether it's there, how much, attack, release, and ratio vs. limiting. Each drill adapts to you (2-down/1-up staircase) and records your threshold over time, separately for headphones and monitors.

It runs as one Cloudflare Worker:

- `public/index.html` is the whole app (no build step). It also works when opened straight from disk, but then audio can only be stored in that browser.
- `src/worker.js` serves the app and a small private API for your audio library, which is kept in an R2 bucket. The API checks a Cloudflare Access login on every request, so only you can read or upload audio.

## Use it

- **Train:** pick a step on the left and press Start. Use `1` / `2` / `3` to switch between A, B and Dry while it plays, and press `Enter` to answer with the version you're hearing.
- **Library:** drop songs, stems, a folder, or a Cambridge-MT ZIP. You choose which stems to keep, set their types (drums, bass, vocal, full mix, other), and choose whether they go to your private cloud library or stay in this browser. A session with two or more drum tracks also gets a **drum bus** source, which sums the drum tracks.
- WAV files are read a few seconds at a time with HTTP Range requests, so long songs and big sessions never have to be downloaded in full.

## One-time Cloudflare setup

1. **Create the bucket.** In the Cloudflare dashboard, open R2 Object Storage and create a bucket named `ear-trainer-audio`. If R2 isn't enabled on the account yet, the dashboard asks you to turn it on first. The free tier includes 10 GB.
2. **Deploy from GitHub.** Go to Workers & Pages, choose Create, then Import a repository, and pick this repo. Leave the build command empty and keep the deploy command as `npx wrangler deploy`. From then on, every push to `main` redeploys. The app runs at `https://ear-trainer.<your-subdomain>.workers.dev`.
3. **Lock it to you.** On the Worker, go to Settings, then Domains & Routes, and turn on **Cloudflare Access** for the `workers.dev` route. Then open Zero Trust, Access, Applications, open the app Cloudflare just created, and make its policy allow only your own email.
4. **Tell the Worker about Access.** From that Access application, copy:
   - the **Application Audience (AUD) tag**, and
   - your **team domain**, which looks like `<team>.cloudflareaccess.com`.

   Put them in `wrangler.jsonc` as `ACCESS_AUD` and `ACCESS_TEAM_DOMAIN`, then commit. The push redeploys the Worker.

Until step 4 is done, the audio API answers `503` and refuses every read and upload. The app still works with files stored in the browser. Preview URLs and any other route without an Access login get `401`, because the Worker checks the Access token's signature, audience and expiry itself.

Optional: set `ALLOWED_EMAILS` (comma-separated) as a second check on top of the Access policy.

## Local development

```sh
npm install
npm run dev     # wrangler dev at http://localhost:8787, local R2, sign-in check bypassed
npm test        # Access token verification tests
```

`npm run dev` sets `DEV_NO_AUTH=true` for the local server only. Never set it on the deployed Worker.

## About the audio

The [Cambridge-MT Mixing Secrets library](https://cambridge-mt.com/ms/mtk/) allows non-profit educational use. Keep its files in your private bucket for your own practice, and don't share access to the site. The built-in loops are synthesized inside the app, so they can be shared freely.

## Storage layout (R2)

- `library.json`: the list of your files and their analysis (type, duration, loudness envelope, WAV header). The previous version is kept as `library.prev.json`.
- `audio/<session>/<id>-<name>.wav`: the audio files. Uploads over 50 MB are sent in parts.
