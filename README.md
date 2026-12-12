# Ear Trainer

A browser app that trains you to hear what an audio engineer hears, in order: **levels first**, then **compression and EQ**, then **space, stereo and color**. Each drill adapts to you (2-down/1-up staircase) and records your threshold over time, separately for headphones and monitors.

## The training path

| Stage | Drills | Opens when |
|---|---|---|
| 1 Levels | Louder or quieter (down to 0.1 dB), Balance in the mix (one stem up vs down), Left–right balance | Always |
| 2 Compression | Compressed or not, How much, Attack, Release, Ratio buttons, FET or opto | All three Levels steps are measured |
| 3 EQ | EQ'd or flat, Boost or cut, Which frequency (octaves apart), High-pass filter | All three Levels steps are measured |
| 4 Space, stereo & color | Reverb or dry, Reverb length, Pan position, Stereo width, Saturation | The first two Compression steps and the first two EQ steps are measured |

Inside a stage, each step unlocks when the one before it has a threshold. Settings > Unlock every step skips all of this. Progress from before the path existed still counts: a stage you've already practised stays open.

Every version is loudness-matched (BS.1770, -20 LUFS) except in the level drills, which add their difference after matching. The mix drills (balance, pan, width) use a multitrack: any session in your library with three or more stems, or the built-in loop's four stems. Pan and width spread a session's mono stems across the stage first, the way a mix would.

## The visualizer

While you're answering, the canvas shows only the clip's waveform and where you are in it, so it can't give the answer away. Once you answer, it shrinks to a strip and the drill's own picture animates in:

- Levels: A and B level meters with peak hold, and both versions' level over time.
- Balance: a small mixer, with the moved fader's A and B positions and live stem meters.
- Left–right: a balance gauge with a needle per version, and live L/R meters.
- Compression: gain reduction over the clip, drawn over the waveform, and a GR meter for the version you're playing.
- EQ: each version's response curve over a live spectrum.
- Reverb: each version's decay with its RT60, and rings showing the space you're hearing.
- Pan and width: the stage from above, side-level bars, and a live vectorscope.
- Saturation: the saturator's curve and a live spectrum, to see the added harmonics.

Every compression drill runs through a model of a real unit, so what you learn carries over to the plug-ins you'll use:

- **FET 76-style**, modeled on the 1176 and plug-ins such as the BF-76: fixed threshold driven by Input, Attack 800 µs to 20 µs and Release 1.1 s to 50 ms (knobs 1 to 7, clockwise is faster), ratio buttons 4, 8, 12 and 20 with harder knees at higher ratios, all buttons in (lower threshold, folding-back curve, lagging attack, extra distortion), program-dependent release, and FET plus output-stage color.
- **Opto 2A-style**, modeled on the LA-2A and plug-ins such as the BF-2A: feedback design with a soft, program-dependent ratio (about 3:1 in Compress, much firmer in Limit), about 10 ms attack, two-stage release (the first half in about 60 ms, the rest over 1 to 15 s depending on how long and hard it has been working), and gentle tube color.

The compression stage: 1 Compressed or not and 2 How much (pick FET, opto or both mixed), 3 Attack and 4 Release on the FET's knobs, 5 Ratio buttons from 4:1 vs all buttons down to 12:1 vs 20:1, and 6 FET or opto at the same gain reduction. `test/compressor.test.mjs` checks the models' ratios, times and fold-back, and `test/processing.test.mjs` checks the EQ, pan, width, saturation, reverb and level processing.

It runs as one Cloudflare Worker on the **free Workers plan, with no card needed**:

- `public/index.html` is the whole app (no build step). It also works when opened straight from disk, but then audio can only be stored in that browser.
- `src/worker.js` serves the app and a small private API for your audio library. The library lives in **Workers KV**, which holds 1 GB on the free plan: roughly ten edited Cambridge-MT sessions or two to three full ones. Every API request needs you to be signed in with your password.

## Use it

- **Train:** pick a step on the left and press Start. Use `1` / `2` / `3` to switch between A, B and Dry while it plays, and press `Enter` to answer with the version you're hearing.
- **Library:** drop songs, stems, a folder, or a Cambridge-MT ZIP. You choose which stems to keep, set their types (drums, bass, vocal, full mix, other), and choose whether they go to your private cloud library or stay in this browser. A session with two or more drum tracks also gets a **drum bus** source, which sums the drum tracks.
- WAV files are read a few seconds at a time with HTTP Range requests, so long songs and big sessions never have to be downloaded in full.

## Live Board Trainer

Switch to **Live board** at the top of the app. It's a separate section with its own files, so the ear trainer stays as it was:

- `public/board/core.js`: the shared mixer model, show sheets, question templates, the route solver, stats and spaced repetition. No DOM, so `npm test` checks it in Node.
- `public/board/app.js` and `board.css`: the interface. They load only the first time you open Live board.
- `public/board/boards/sq7.js`, `dm7.js`, `generic.js`: one clickable mockup per desk, loaded only when you pick it. The SQ-7 and DM7 layouts are close approximations based on the public manuals, not copies of the manufacturers' artwork.

What's in it:

- **Practice:** prompts like "the drummer wants more bass in the drum fill" that you answer by clicking through the mockup. Every question is timed. You get your move count against the shortest route, and the route itself when you took a longer way. If you move the wrong control on the way (say, a house fader instead of a send), it tells you.
- **Tiers:** 1 Navigate, 2 Route & adjust, 3 Live pressure. A tier unlocks when your median time over your last 8 correct answers in the tier below is under 8 s (tier 2) or 14 s (tier 3). Stats > Unlock every tier skips that.
- **Spaced repetition:** each question type moves between five boxes. Misses and slow answers come up more often.
- **Pre-gig cram:** five minutes on the board you pick, weighted toward your weak spots, with a summary at the end.
- **Patching drills:** drag-to-patch input patch, output patch and DCA groups from a stage plot.
- **Concepts:** the ideas every desk shares and what each brand calls them, plus a timed terminology quiz.
- **Stats:** per board and question type: best, average, accuracy, longer routes, and cram history. Everything is stored in this browser (`localStorage`, key `liveBoard.v1`).

To add a board later, copy `public/board/boards/generic.js`, change its layout, `terms` and `io` names, and add it to `LB.BOARD_LIST` in `core.js`. The solver finds routes from whatever your mockup draws, so questions work on a new board without extra code, and `test/board.test.mjs` will check every question type on it.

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
npm test        # sign-in, KV storage and Access token tests, compressor model checks, plus a route check for every Live Board question on every board
```

`npm run dev` sets `DEV_NO_AUTH=true` for the local server only. Never set it on the deployed Worker. To try the password sign-in locally, put `APP_PASSWORD="..."` in a `.dev.vars` file (it's gitignored) and run `npx wrangler dev`.

## About the audio

The [Cambridge-MT Mixing Secrets library](https://cambridge-mt.com/ms/mtk/) allows non-profit educational use. Keep its files in your private library for your own practice, and don't share the password. The built-in loops are synthesized inside the app, so they can be shared freely.

## Storage layout

- `library.json`: the list of your files and their analysis (type, duration, loudness envelope, WAV header).
- Audio files have keys like `audio/<session>/<id>-<name>.wav`. In KV, each file is stored as a `m:<key>` entry with its size, plus `c:<key>:<n>` entries holding 5 MB pieces. The Worker puts the pieces back together for HTTP Range reads. In R2, each file is one object, and uploads over 50 MB are sent in parts.
