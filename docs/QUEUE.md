# Witness Reader — Work Queue
Do jobs top to bottom. One job = one branch = one PR. Mark a job DONE here (with the PR link) when merged.

---

## JOB 1 — Polly provider + the twins recast  ·  branch `feature/polly-twins`  ·  STATUS: DONE
**DONE 2026-10-07** — merged as PR #7 (https://github.com/kinfolk-netizen/voice-reader-app/pull/7) and
PR #8 (https://github.com/kinfolk-netizen/voice-reader-app/pull/8, deploy fix + Auren/cleon), recast by ear
(registry `1.10-polly-recast`, below).
**Branch off `feature/claude-code-workflow`** (not Kin-GitHub) so the workflow setup and this job
ship in ONE merge = one production deploy.
Background: an earlier Netlify Agent Runner built Polly (registry 1.7) but that work never reached
GitHub, so build it fresh here. Env vars are ALREADY set in Netlify:
`AWS_POLLY_ACCESS_KEY_ID`, `AWS_POLLY_SECRET_ACCESS_KEY`, `AWS_POLLY_REGION` (us-east-1).

1. **Polly adapter.** Server-side proxy (AWS SDK v3 `SynthesizeSpeech`, engine `neural`, mp3).
   Accept SSML (wrap plain text in `<speak>`, XML-escaped). Expose the en-US/en-GB neural voice list
   through the same voice-list path the other providers use, so the Casting Room can browse it.
   Errors use the existing path: retries, mark provider dark, fail over one hop to the understudy.
   Leave a clean slot for future adapters (Acapela next, Azure maybe).
2. **Liveness probe.** Add Polly to the v2.34 probe (one 9-character synthesis per tab, cached);
   show it in the status line (e.g. `· 3×POLLY`).
3. **Registry → `1.9-twins-polly`:**
   - Ka'el → polly/Justin, LOCKED. Junia → polly/Ivy, LOCKED. Remove speechify evie/rory everywhere
     and retire any twins-pair rule that sent the twins to the Narrator when Speechify was dark.
   - Auren → polly/Kevin, LOCKED (replaces speechify/archie; archie returns to the pool).
     Keep aliases AUREN and THE WATCHER; THE WATCHER must resolve to Auren, not the Ch1 elder
     "Watcher" row (make the elder row exact-match only if needed).
   - Pip (6) and Merra (8): add/keep rows with `age: "child"` and NO voice yet, so they read as Narrator.
   - Reserve Justin, Ivy, Kevin (never score-matched to anyone else).
   - A saved browser seat pointing at evie, rory or archie-for-Auren is cleared on next load.
4. **Child-safety fallback** (see CLAUDE.md): enforce in the seating passes and test it.
5. **Tests** in `devtest/` (stub the network): Polly synthesizes via the proxy and no key name appears
   in any file under `public/`; dark Polly fails over one hop; KA'EL/JUNIA/AUREN seat on Justin/Ivy/Kevin;
   PIP/MERRA seat on Narrator and never on an adult voice; THE WATCHER → Auren; collision check passes.
6. Push, give Jonathan the PR link. He listens on the Deploy Preview with
   `2026-10-03_Audition_Twins_on_Polly_Dramatized_v1.0.txt` (Jonathan HQ → 10_VOICE_READER). Merge on his yes.

**Recast 2026-10-07 by ear** (Jonathan, after listening on the PR #7 Deploy Preview) → registry `1.10-polly-recast`:
- Ka'el → polly/Kevin, LOCKED. Junia → polly/Justin, LOCKED (Justin sounds like Junia).
- Pip → polly/Ivy, LOCKED (Ivy sounds youngest; the locked seat wins over gender, which is intended).
- Auren → no voice, NOT locked; score-matched to a live non-reserved voice until Job 2 finds one.
  Aliases AUREN / THE WATCHER kept (THE WATCHER → Auren, not the elder Watcher).
- Merra stays voiceless (Narrator).
- Reserved stays Justin, Ivy, Kevin + linda. Pass 0.5 now also drops a saved seat on a reserved
  voice by anyone but its locked owner (e.g. Auren still saved on Kevin from 1.9).

---

## JOB 2 — Acapela provider (Merra) + a voice for Auren  ·  branch `feature/acapela-kids`  ·  STATUS: IN PROGRESS
**In progress on `feature/acapela-kids` (2026-10-07).** Built: Acapela adapter in `api/tts-proxy.js`
(login → cached token → re-login once on 401; `/api/command/` mp3, >3000 chars chunked), `acapela` in
`api/get-voices.js` (account list via `/api/account/`, static kids fallback), `ACA` in the probe / status
line / Casting Room, and `X AS Y` audition tags (e.g. `PIP AS HARRY`) seat on the named Acapela child
voice or else the Narrator. Tests: `devtest/test_acapela_proxy.js` + section 10 of the seating harness.
**Azure added (2026-10-07, same branch)** for more Merra candidates: Microsoft's child voices **Maisie**
(`en-GB-MaisieNeural`, British) and **Ana** (`en-US-AnaNeural`). `api/tts-proxy.js` sends SSML
(`<speak><voice name>`, locale from the ShortName) to `{region}.tts.speech.microsoft.com`, mp3 back;
`api/get-voices.js` serves the live en-GB/en-US list (Maisie/Ana tagged child, all else adult) or a
Maisie + Ana fallback; `AZ` in the probe/status line. `MERRA AS MAISIE` / `MERRA AS ANA` seat on Azure
(matched by display name or ShortName stem). Tests: `devtest/test_azure_proxy.js` + section 12 of the
seating harness. Needs Netlify env vars `AZURE_SPEECH_KEY` and `AZURE_SPEECH_REGION`.
**Locked 2026-10-07 by ear** (Jonathan, on the PR #9 Deploy Preview) → registry `1.12-kids-locked`:
- Pip → azure/`en-US-AnaNeural` (Ana), LOCKED (locked seat wins over gender, intended).
- Merra → azure/`en-GB-MaisieNeural` (Maisie), LOCKED.
- Auren → speechify/`joe`, LOCKED. Aliases AUREN / THE WATCHER kept (THE WATCHER → Auren, not the elder Watcher).
- polly/Ivy is no longer anyone's voice and returns to the pool (not reserved).
- Reserved now: Justin, Kevin, linda, Ana, Maisie, joe. Stale saved seats (Pip on Ivy, Merra on Narrator,
  Auren on anything but joe) are cleared on load.
- Dark Azure → Pip and Merra read as Narrator. Dark Speechify → Auren takes a live non-reserved teen/young
  voice, else Narrator (never adult). An `X AS Y` tag may use X's own locked voice (`MERRA AS MAISIE`).
- **Acapela kept as a provider, no seats.** Email to Acapela pending.
Blocked until Jonathan signs up at https://www.acapela-cloud.com/signup/ and adds Netlify env vars
`ACAPELA_EMAIL` and `ACAPELA_PASSWORD` (dedicated password).
- Adapter in the Polly pattern. Acapela auth is login-based: `POST /api/login/` (email + password) returns
  a token; send `Authorization: Token <token>`. Cache the token server-side; re-login on 401.
  Synthesis: `/api/command/` (mp3; ≤3000 chars per request in stream mode → chunk accordingly).
  Voice list: `GET /api/account/` returns the voices this account can use. Docs: https://www.acapela-cloud.com/docs_api/
- Add to the liveness probe and the Casting Room voice list.
- Candidates to expose: UK boys Harry, Arthur, Caleb (also Archie-Scottish, Liam-Australian);
  UK girls Rosie, Amelia, Chloe (also Amy-Northern); US fallbacks Emilio, Ella.
- Registry: ~~Merra stays voiceless (Narrator) and Auren stays score-matched until Jonathan locks them by ear.~~
  Done — locked 2026-10-07 (above).
- Audition script: `2026-10-03_Audition_Pip_Merra_The_Casting_Call_Dramatized_v1.0.txt`
  (Jonathan HQ → 10_VOICE_READER). Its tags look like `PIP AS HARRY` / `MERRA AS ROSIE`; make sure the
  Casting Room lets each of those tags be seated on its named voice.
- Note: Speechify also has a voice called `archie`. Disambiguate by provider in the UI.

---

## JOB 3 — Name pronunciation + Lira/The Man  ·  branch `feature/pronunciation-the-man`  ·  STATUS: IN REVIEW
From the 2026-10-07 roll call (Jonathan, by ear).
- **Pronunciation at the transmit layer, per provider**, server-side in `api/tts-proxy.js` (table +
  `PRONUNCIATION_ENABLED` at the top). Only the text SENT to the provider changes — displayed text,
  manuscript, cache keys (hash the original text) and highlighting are untouched. Full table and the
  per-provider method: `docs/PRONUNCIATION.md`.
  - Polly + Azure: SSML `<phoneme alphabet='ipa'>` for Ka'el, Auren, Junia, Silas.
  - Speechify: has no `<phoneme>`, so Silas only is respelled `Sylus` (same length → word marks stay 1:1).
    Ka'el is already right on Speechify and is left alone.
  - ElevenLabs untouched (it has its own `.pls` lexicon).
- **Registry → `1.13-lira-ivy-the-man`:** Lira → polly/Ivy, LOCKED (linda back to the pool).
  New row **The Man** (alias `THE MAN`) → speechify/jaime, LOCKED, adult male en-GB.
  Reserved now: Justin, Kevin, Ivy, Ana, Maisie, joe, jaime. No collisions with other rows or PANEL_BENCH.
- Tests: `devtest/test_pronunciation.js` (new), seating harness + `test_twins_polly.mjs` + `check_cast_v234.py` updated.
- **Jonathan:** listen on the Deploy Preview — Ka'el / Junia on Kevin/Justin, Ka'el on Maisie and Ana,
  Auren on Polly/Azure, Silas from the Narrator, Lira on Ivy, The Man on jaime. If Polly ignores a phoneme,
  switch that name to a respelling (Kawel / Joonia / Oren) per `docs/PRONUNCIATION.md`.

---


---

## JOB 4 - Music player (own file + its own volume slider)  ·  branch `feature/music-player`  ·  STATUS: BUILT - IN REVIEW (PR #11; chapter-matched music + in-chapter mood cues; Jonathan merges on his yes)
From the 2026-11-05 research (Martia's Muses on iPhone): iOS has one media volume and ignores `audio.volume`,
so music must play inside Witness Reader through a Web Audio GainNode to get a separate music slider.
**Step 1 (this PR): test page only** - `public/music-test.html`, nothing in `index.html` changes.
- Pick an MP3/M4A from Files -> `<audio>` -> `createMediaElementSource` -> GainNode slider. Engine B
  (decoded buffer, Web Audio only) is a fallback to compare.
- Audio mode switch: `navigator.audioSession.type` = playback / ambient / auto (the reader's current
  "mix music" box uses `ambient`, which stops when the phone locks).
- Cloud voice = one Polly line through the existing `tts-proxy`, played on a plain `new Audio()` exactly
  like the reader. Device voice = `speechSynthesis`. The page logs whether the music kept playing during
  and after each voice, and whether it kept playing while locked. "Copy results" -> paste to Claude.
- Test: `node devtest/test_music_test_page.mjs`.
- **Jonathan:** open `deploy-preview-<PR#>--witnessreader.netlify.app/music-test.html` on the iPhone,
  run the 6 steps on the page, paste the results.
**Step 2 (after the results):** build the Music panel into `index.html` with the winning engine + mode:
file picker, music slider, Media Session (lock-screen), remember the file in IndexedDB. Same branch, one merge.
## JOB 5 - Book One Drive loader  ·  branch `feature/book-one-drive-loader`  ·  STATUS: BUILT - IN REVIEW (Jonathan merges on his yes)
From the 2026-12-12 plan (Jonathan HQ → 10_VOICE_READER → `2026-12-12_Witness_Reader_Book_One_Drive_Loader_Plan_v1.0.md`).
A **Book One** card above Manuscript unlocks with a passcode and lists Ch00-Ch11 with the newest listening copy's
version and date, fetched fresh from Drive every time the card opens. Load puts that text in the reader. No chapter
text is in the repo or under `public/`.
- **Share scope: option B** (Jonathan's choice). Only the twelve chapter folders are shared with the service account,
  found through `sharedWithMe` by name (`Ch03 — Title`). **No `WR_BOOK_FOLDER_ID`.**
- Server: `api/_lib/drive.js` (RS256 JWT with Node crypto, `drive.readonly`, token cached in memory, direct children
  only so `_ARCHIVE` is never read, newest-pick: `YYYY-MM-DD_CHnn_Listening_vX.Y.txt`, text/plain, not `Copy of`,
  the CHnn must match the folder, sorted by major, then minor, then date, then modifiedTime), `api/_lib/session.js` (HMAC token, 30 days),
  `api/book-auth.js`, `api/book-chapters.js`, `api/book-chapter.js` (re-lists and picks server-side; any file id from the
  browser is ignored). All `no-store`, JSON, no CORS header; the app calls `/.netlify/functions/book-*` directly (the
  `/api/*` wildcard CORS rule in `netlify.toml` does not cover that path). Missing env → 503 "Book loader not set up".
- Client: `public/book-loader.js` (card, token in `wr-book-session`, never the passcode; 401 → passcode again; Lock).
  Place + notes keyed `vr-b1-chNN-pos` / `-notes` with a ~60-char snippet; a new version re-finds the snippet, else
  the same proportion ("Pick up near where you left off"); notes re-anchor by passage, unplaced ones listed under
  "From an earlier version"; "New version X.Y since you last listened." `wr:chapter` event → `music-player.js`
  `applyChapter(key)`. Pasted text via Load Text works as before.
- Skipped for v1: IndexedDB offline cache (optional in the plan), Blobs failure counter (stretch).
- Tests: `devtest/test_book_loader.mjs` (new, 150 checks). `test_twins_polly.mjs` re-anchored to markers (its fixed
  line ranges were already stale on Kin-GitHub).
- **Jonathan:** set four Netlify env vars for **all contexts including Deploy Previews**: `GOOGLE_SA_EMAIL`,
  `GOOGLE_SA_KEY`, `WR_BOOK_PASSCODE`, `WR_SESSION_SECRET`. Share the twelve chapter folders with the service account
  as Viewer. Then on the Deploy Preview: unlock, load Ch01 (expect v4.0), check the music bucket, Lock.

## PARKED
- `feature/sts-proxy` (Jonathan's local commit 74802fa, ElevenLabs speech-to-speech proxy, July 25):
  never pushed. Ask Jonathan before including it anywhere.
- Voice shaping (pitch/formant) from the Recorded Lines & Voice Shaping spec: only if Acapela fails.
