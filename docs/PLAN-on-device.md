# Plan: move Saff to on-device recognition (no server)

Written 2026-12-10, evening. Hackathon deadline: **Sun 13 Dec 2026, 11:59 PM EST** (BuildGood, Quran track).

## Goal

Rahat decided: **no server.** Recognition runs on the iPhone, and the web app runs fully in the browser
(static hosting, e.g. GitHub Pages). The iPhone app must work at the mosque with no network after first setup.

## Where things stand

Repo `~/dev/saff` (public, github.com/Rahat-ch/saff, branch `main`). Read `README.md` and
`docs/research/takbir-widget-and-hackathon-plan-2026-12-10.md` (rules, iOS limits) and
`docs/model-gate-2026-12-10.md` (accuracy).

| Part | State |
|---|---|
| `app/` Expo SDK 58, RN 0.88.2, expo-router (`src/app/`), Reanimated, haptics | Built. Home, listening screen (breathing rings), prayer results, reflection notes. Runs in the iOS simulator. |
| `app/targets/widget` | Home Screen, Lock Screen and iOS 18 control widgets, tap-to-start via `saff://pray` (route `src/app/pray.tsx`). Builds. Untested on device. |
| `app/patches/expo-modules-jsi+58.0.24.patch` | Needed for Xcode 26.2 (Swift 6.2 data-race error). Applied on `npm install` via patch-package. |
| `app/src/api.ts` | **Still calls the server** (`EXPO_PUBLIC_API_URL`, default `http://192.168.1.91:8787`) for `/api/recognize` and `/api/passage`. This is what gets replaced. |
| `server/` | Hono server: tilawa recognition (`src/recognize.ts`), rak'ah summarizer (`src/summarize.ts`, 24 tests), Quran Foundation client with quran.com fallback (`src/quran.ts`). **Being retired**, but `summarize.ts` and `quran.ts` are the code to port. |
| `web/` | **Done: recognition fully in the browser** (`@tilawa/core/web`, upload, live mic, sample). Verified in headless Chromium: icf-3 (9:34) processed in ~55 s, same result as Node. Text from public quran.com via `web/src/quran.ts` (swap to the Worker, step 3). Builds as static files (`base: "./"`). Not tested on a phone yet. |
| Recordings | `recordings/icf/icf-1..4.m4a` (Islamic Center of Frisco, gitignored). Expected results in `recordings/icf/labels.txt`. |

Accuracy (tilawa v3, Node): lite model caught 89% of ayahs on far-field phone recordings, full model 94%, ~98% precision.
Mac real-time factor 0.024 (lite) / 0.032 (full). **Phone speed is unmeasured** (tilawa docs: "treat phone performance as unknown").

## Build commands (this Mac)

- `xcode-select` points at CommandLineTools, so prefix iOS commands with
  `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer`.
- Prebuild: `cd app && CI=1 npx expo prebuild -p ios --clean` (ios/ is gitignored).
- Simulator build that needs no Metro and no "Open in Saff?" tap (the dev launcher blocks automation):
  `cd app/ios && xcodebuild -workspace Saff.xcworkspace -scheme Saff -configuration Release -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' -derivedDataPath build CODE_SIGNING_ALLOWED=NO build`,
  then `xcrun simctl install booted build/Build/Products/Release-iphonesimulator/Saff.app` and `xcrun simctl launch booted com.rahatcodes.saff`.
- Seeding test prayers into the simulator: write `<id>.json` + `<id>.m4a` into
  `$(xcrun simctl get_app_container booted com.rahatcodes.saff data)/Documents/prayers/` (shape: `Prayer` in `app/src/store.ts`).

## Done on 2026-12-10 (late evening)

- **Working end to end on Rahat's iPhone 16 Pro Max** (via the local server for recognition): tap Start, lock the
  phone, play a prayer, unlock, Prayer finished. The listening screen survived 3.5 minutes locked, and the result was
  right (Al-Fatiha, Quraysh, Al-Fatiha, An-Nasr from the 2026-10-08 Haram Maghrib clip).
- **Step 1 below is done:** the app records 16 kHz mono 16-bit WAV into Documents (`RECORDING` in `src/prayers.tsx`).
- **Prayers can't be lost:** a prayer is saved with status `recording` when recording starts, and
  `recoverInterrupted()` in `src/store.ts` repairs the WAV header and analyzes it on the next launch. (The first device
  test lost an AAC recording when the app was reset while locked; the cause wasn't found, there was no crash report.)
- **Audio is deleted once the ayahs are found**; the recording cap is 3 hours (tahajjud, taraweeh).
- **iOS gotcha:** `setAudioModeAsync` must include `playsInSilentMode: true` with `allowsRecording: true`, or it throws.
- **Device build** (free Personal Team `WQML2ZS3F2`, never Yabai Labs `4W8B62X6MA`; `ios.appleTeamId` is set in app.json):
  `cd app/ios && DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer xcodebuild -workspace Saff.xcworkspace -scheme Saff -configuration Release -destination 'id=00008140-000610493A3B001C' -derivedDataPath build-device -allowProvisioningUpdates DEVELOPMENT_TEAM=WQML2ZS3F2 build`
  then `xcrun devicectl device install app --device 18A5D1AC-B665-5F7A-A268-1EC9F34533AD build-device/Build/Products/Release-iphoneos/Saff.app`.
  Don't delete `app/ios/build`: `pod install` writes React Native codegen there (rerun `pod install` if it's gone).
- Disk space ran out once during builds; keep an eye on `df -h ~`.

## Done on 2026-12-10 (night): steps 2, 3 and 5

- **Step 2 done: recognition runs on the phone.** `@tilawa/core@2.4.0` + `onnxruntime-react-native@1.24.3`, iOS fixes
  in `app/plugins/with-ort.js` (+ `onnxruntime-c.podspec.json`, `ort-rn-compat.h`). `src/recognizer.ts` downloads the
  lite model + `ref-v3.json` (34 MB) into `Documents/tilawa/` with progress ("Get Saff ready" card on home, or on
  first analysis), passes the reference JSON itself (Hermes has no TextDecoder), streams the WAV 1 s at a time
  (`src/wav.ts`, tested), and summarizes with `src/summarize.ts` (copied from web; tests moved to `app/test/`).
  `npm install` in `app/` needs `--force` (an unrelated react-dom peer conflict; `--legacy-peer-deps` drops
  build-critical packages, don't use it). The patch-package error for expo-modules-jsi on reinstall is harmless when
  the source patch is already applied.
- **Simulator (Release, M-series Mac): icf-3, 574 s of audio, in 43.8 s** (including model load), result identical
  to Node with the lite model: rak'ah 1 = 1:4-7, 20:2-24, 112:2-3; rak'ah 2 = 1:3-7, 87:3-19. The lite model locks a
  few ayahs late and keeps the 112 false hit; the full model (94% recall) did better on Node.
- **Summary fixes (after checking icf-3):** the audio had recitation before each first lock, so tilawa locks late.
  Now Al-Fatiha always shows 1-7; locks of another surah in the few seconds before a late Fatiha are dropped
  (misheard Fatiha: icf-3's 112:2-3); and a surah first locked at ayah 2 or 3 starts at ayah 1 when the seconds
  before were voiced (per-second loudness, passed as `levels`). With the lite model, all four ICF recordings now
  match `labels.txt` (before: icf-3 had 20:2, 112:2-3, 87:3; icf-1 had 100:2).
- **iPhone 16 Pro Max (Release, 2 threads): icf-3 in 51.9 s** (real-time factor 0.09, so a 10-minute prayer takes
  under a minute), same result as the simulator and Node. Well under the 2-minute bar: no need for live streaming.
- **Step 3 done: Worker deployed** at `https://saff-quran.rahat-19b.workers.dev` (`worker/`, secrets pushed).
  **Pre-live QF only holds surahs 1 and 2**: other surahs fall back to api.quran.com with the same translation (85),
  marked `X-Saff-Source: quran.com-public`. Production credentials fix this (set `QF_ENV=production` in
  `wrangler.jsonc`). App caches passages in `Documents/quran/`.
- **Step 5 done: web on GitHub Pages** at https://rahat-ch.github.io/saff/ (`.github/workflows/pages.yml`, on push to
  `web/**`), text from the Worker.
- **Step 4 done** in the app: nothing calls `server/` (`API_URL` is gone; `EXPO_PUBLIC_QURAN_URL` overrides the Worker).

## Done on 2026-12-11: live analysis and stopping after the recited rak'ahs

See `docs/PLAN-live-analysis.md` ("Results"). The prayer is analyzed while it is recorded (`app/src/analysis.ts`,
`startLiveAnalysis` in `recognizer.ts`), with identical results to analyzing the finished file; any failure falls
back to batch. Simulator: results 1.2 s after the stop of a 30-minute recording. Saff stops the mic about 90 s after
the last new word once two recited rak'ahs were heard (`app/src/endOfRecitation.ts`); on the ICF recordings that
skips 12-37% of the audio. Device build with both installed 2026-12-11; at Jumu'ah that day it stopped by itself and the surahs were right.

## Steps

### 1. Record WAV instead of AAC (app) — DONE

Recognition needs PCM. Record 16 kHz mono 16-bit linear PCM directly so no decoder is needed on device:
in `app/src/prayers.tsx`, replace `RecordingPresets.HIGH_QUALITY` with custom `RecordingOptions`
(`extension: ".wav"`, iOS `outputFormat: IOSOutputFormat.LINEARPCM`, `sampleRate: 16000`, `numberOfChannels: 1`,
`linearPCMBitDepth: 16`, `linearPCMIsBigEndian: false`, `linearPCMIsFloat: false`; keep `isMeteringEnabled: true`).
Check the exact option names in `node_modules/expo-audio/build/Audio.types.d.ts`. 10 minutes ≈ 19 MB, fine.
Update `store.ts` (`audioFile` uses `.m4a`; make the extension part of the record, keep old `.m4a` prayers readable).

### 2. Run tilawa on device (app) — the main risk

Use `@tilawa/core/react-native` + `onnxruntime-react-native@1.24.3`. tilawa marks this path
"Experimental, not yet validated on devices". Its docs (`docs/support.md` in yazinsai/tilawa, "Building
onnxruntime-react-native 1.24.3") list the fixes. iOS needs two, applied from **our own Expo config plugin**
(`app/plugins/with-ort.js`, written fresh, crediting tilawa's docs):

1. The `onnxruntime-c` pod archive host (`download.onnxruntime.ai`) has returned 404 since 2026-11-30. Point the pod at a
   podspec JSON whose `source` is
   `https://github.com/yazinsai/tilawa/releases/download/deps-onnxruntime-c-1.24.3/pod-archive-onnxruntime-c-1.24.3.zip`
   (sha256 `b7eedc45932bac758ffd057cac0feb3f682269e47750b159e4c865145cbf0a8e`), via
   `pod 'onnxruntime-c', :podspec => '../plugins/onnxruntime-c.podspec.json'` in the Podfile. Copy the upstream
   onnxruntime-c 1.24.3 podspec as JSON and replace only `source`.
2. `OnnxruntimeModule.mm` doesn't compile on RN 0.88 (`unknown type name 'RCTCxxBridge'`). Force-include a header
   (`ort-rn-compat.h`) declaring `@interface RCTCxxBridge : RCTBridge @property (nonatomic, readonly) void *runtime; @end`
   into the `onnxruntime-react-native` pod's `OTHER_CFLAGS` in `post_install`.

(Fixes 3 and 4 are Android only; skip.)

Then a new `app/src/recognizer.ts`:
- `createTilawa({ tier: "lite", storage, pathOf })` from `@tilawa/core/react-native`, created once and kept.
  `storage` is a `NativeModelStorage` backed by expo-file-system under `Paths.document/tilawa/` (not caches, so iOS
  doesn't purge it), with `size(key)` and `pathOf(key)` so ONNX Runtime loads the model from its file path.
  The model (~25 MB) and `ref-v3.json` (~8.5 MB) download from tilawa.dev on first use. Read `api.md` →
  "@tilawa/core/react-native" and `NativeModelStorage` in the package's type declarations.
- **First-run setup screen:** download the model with progress (`onProgress`) on Wi-Fi, before the first prayer, so
  the mosque needs no network. Show it from the home screen if the model isn't ready ("Get Saff ready · 34 MB").
- `recognizeFile(wavUri, onProgress)`: read the WAV (`File.bytes()`), parse the 44-byte header (write a tiny parser,
  check format=1, channels=1, bits=16), convert Int16 → Float32, push 1 s chunks into
  `tilawa.startFreeRecitation()`, `await session.end()`, collect `position` events with `state === "locked"`
  (`observed[0].word` + `timeMs`), exactly like `server/src/recognize.ts`. Report progress as fraction pushed.
  Yield to the UI between batches (`await new Promise(r => setTimeout(r, 0))`) so animations keep running.
- Port `server/src/summarize.ts` to `app/src/summarize.ts` (our own code from this event; copy it) and return the
  same `Recognition` shape the UI already uses (`app/src/api.ts` types). Keep `server/test/summarize.test.ts` passing
  against the copy, or move the test.
- In `prayers.tsx`, `analyze()` calls `recognizeFile` instead of `recognize`; show progress on the prayer screen
  (`Analyzing` component in `src/app/prayer/[id].tsx`: replace the cycling text with a real progress bar + text).

**Measure on the simulator first** (Release build), then on Rahat's iPhone 16 Pro Max: seconds to process
`icf-3` (574 s of audio, converted to 16 kHz WAV with ffmpeg), and check the result matches `labels.txt`.
If processing a 10-minute prayer takes over ~2 minutes on the phone, switch to **live streaming during the prayer**:
`expo-audio`'s `useAudioStream` (check the API in `build/AudioStream.d.ts`) feeding `session.pushAudio` as it records,
which also allows a live "now reciting 87:6" on the listening screen. Whether JS keeps running with the screen locked
under background audio must be tested on device; keep writing the WAV in parallel as the fallback.

**Fallback if onnxruntime-react-native won't build or crashes:** tilawa's Swift package (`packages/tilawa-swift`,
SwiftPM product `Tilawa`, experimental) wrapped in a local Expo module (`npx create-expo-module --local`), exposing
`recognize(wavPath) → events JSON`. More native work; only if step 2 is blocked after ~2 hours.

### 3. Quran text and translation: a tiny Cloudflare Worker (decided)

Decided 2026-12-10: **recognition happens on device; only the Quran text comes from the network**, through a tiny
cloud function. The Quran track requires the Quran Foundation Content API, and QF's docs say a mobile or browser app
must not embed the `client_secret`, so the secret lives in the function.

- **Cloudflare Worker** in a new `worker/` folder (free tier, no server to run, global, secrets via
  `wrangler secret put QF_CLIENT_ID` / `QF_CLIENT_SECRET`). Rahat needs to log in once: `npx wrangler login`.
  If he prefers, the same code runs as a Vercel function or on Replit (BuildGood's partner).
- One route: `GET /passage?surah=87&from=1&to=19` → the same JSON shape as today (`Passage` in `app/src/api.ts`).
  Port `server/src/quran.ts` (OAuth2 `client_credentials`, scopes `content.quran.read content.translations.read`
  with fallback to `content`, token cached until a minute before expiry, retry once on 401, quran.com public API
  fallback when no credentials). Cache responses at the edge (`caches.default`, long TTL); open CORS for the web app.
- **Credentials are in `worker/.dev.vars`** (gitignored; `QF_ENV=prelive` until production is approved). Verified
  2026-12-10: the pre-live token works with scopes `content.quran.read content.translations.read`, and
  `verses/by_key` returns `text_uthmani`. **Pre-live has no Sahih International (id 20):** its only English
  translation is **85, M.A.S. Abdel Haleem**. Make the translation id configurable (`QF_TRANSLATION`): use 85 on
  pre-live, recheck which ids production offers once approved. Push secrets with `npx wrangler secret put`
  (Wrangler is logged into Rahat's personal Cloudflare account).
- App and web: `passage()` calls the Worker URL (`EXPO_PUBLIC_QURAN_URL` / `VITE_QURAN_URL`). The app caches every
  passage to disk (`Paths.document/quran/<surah>-<from>-<to>.json`) so results reopen offline. At the mosque with no
  signal, recognition still works and the text fills in when the phone is back online; show the surah names and ayah
  ranges (from `SURAH_NAMES`) meanwhile.
- After the Worker works, delete `server/` (or keep only as reference until submission).

### 4. Remove the server dependency from the app

Delete the recognize call and `API_URL` default from the app. Nothing in the app should call `server/` once step 2 and 3 are done.

### 5. Web app, fully client-side

Done except the text source and deploy. `web/` uses `@tilawa/core/web` for recognition in the
browser (upload, record, or sample), the same summarizer, and the same passage source as step 3. Vite `base: "./"`,
deploy to GitHub Pages from the repo (no extra account needed). Judges need "a public link judges can open".

### 6. Phone, TestFlight, submission

- **On Rahat's iPhone:** needs Rahat signed into Xcode with his personal Apple ID (Xcode → Settings → Accounts; not done
  yet). Then set `ios.appleTeamId` in `app/app.json` (the widget plugin needs it) and
  `npx expo run:ios --device --configuration Release`. iPhone 16 Pro Max is paired with this Mac.
- **Apple account warning:** Rahat's Apple ID (rahat.c01@gmail.com) is also a member of **Yabai Labs, LLC**'s team.
  Always sign Saff with Rahat's personal team, never Yabai Labs. His individual enrollment was submitted 2026-12-10 and
  shows as "Rahat Chowdhury (Pending)". Until approved, phone builds use the free "Personal Team" (7-day builds).
- **TestFlight:** needs Rahat's personal Apple Developer enrollment (not Yabai Labs / bentoanime: this Mac's EAS CLI
  is logged into bentoanime; switch first). `app/eas.json` mirrors Bento's profiles; fill `submit.production.ios`.
  First external build needs Beta App Review (24–48 h), so submit by Friday evening.
- **Submission** needs: live public link (web on GitHub Pages), demo video ≤ 4 min, short note, code link, credits
  (Tilawa by Yazin, CC BY 4.0 models / MIT SDK; Quran Foundation; Tanzil), disclosure of pre-event research and the
  eval harness used for the accuracy test, and AI tools used (Claude Code). README already has credits and disclosure.

## Verification checklist

- [ ] `npx tsc --noEmit` in `app/`, Release simulator build succeeds with onnxruntime.
- [ ] Simulator: first-run model download completes; `icf-3` processes and shows Ta-Ha 20:1-24 and Al-A'la 87:1-19 in
      two rak'ahs; time recorded.
- [ ] Airplane mode after setup: a new recording is still analyzed (text may need the cache, per step 3).
- [ ] iPhone: record 10+ minutes with the screen locked, analyze, check timing and battery.
- [ ] Widget and Control Center control open `saff://pray` and start listening.
- [ ] Web: upload `icf-3` in Chrome and mobile Safari, results match.

## Open decisions for Rahat

1. ~~Quran text source~~: decided, Cloudflare Worker (step 3). Rahat: `npx wrangler login` and QF production credentials.
2. Sign into Xcode (personal Apple ID) and enroll in the Apple Developer Program.
3. Whether an Islamic Center of Frisco recording can be the public web sample (mosque's OK).
