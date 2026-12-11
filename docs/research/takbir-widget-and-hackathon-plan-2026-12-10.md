# Prayer mode on iOS, tilawa reuse, and a 3-day BuildGood plan

Researched 2026-12-10. Sources are primary where possible: the hackathon site, Apple developer documentation (read through its JSON data endpoints, since the HTML pages are script-rendered), Expo docs, App Store Connect help, the Quran Foundation docs, and tilawa's source and docs. Anything I couldn't trace to a primary source is marked **[Unverified]**.

This builds on `model-eval-2026-10-26.md` and `app-feasibility-and-monetization.md`. It doesn't repeat them.

The tilawa repo was read at commit [`19bda18`](https://github.com/yazinsai/tilawa/tree/19bda188ddc7f0e4c54825e969855a7005e1f463) (2026-12-10, `@tilawa/core` 2.4.0 on npm). In this document, `TW/` stands for `https://github.com/yazinsai/tilawa/blob/19bda188ddc7f0e4c54825e969855a7005e1f463/`.

---

## TL;DR: recommendations

1. **The licensing premise has changed, for the better.** Tilawa no longer ships the NPL-licensed Quran-Lab Zipformer. Since 1.0, its default models are its own Zipformers trained clean-room, and the weights are **CC BY 4.0** ([TW/docs/model-card.md](https://github.com/yazinsai/tilawa/blob/19bda188ddc7f0e4c54825e969855a7005e1f463/docs/model-card.md#licence)). The NPL model survives only as a 0.x GitHub release ([TW/NOTICE.md](https://github.com/yazinsai/tilawa/blob/19bda188ddc7f0e4c54825e969855a7005e1f463/NOTICE.md)).
   - **Use the current v3 models through the tilawa SDK.** They are free of NPL terms, and they would even allow a paid app.
   - **Do not reach for the old NPL model.** It would add share-alike and App Store conflicts (§5) and buys nothing.
   - The October concerns about `slip-weights.json` and the unlicensed FastConformer ONNX applied to 0.x. 1.x and 2.x dropped both.
2. **Reuse tilawa as libraries, not by forking an app.** No tilawa mobile app is public. The "Tilawa reference app" mentioned in its docs isn't in any public repo. What exists:
   - `@tilawa/core` 2.4.0 (web, Node, and React Native, which is experimental);
   - a Swift package with a small SwiftUI example app;
   - the tilawa.dev web demo.

   Depend on the Swift package for iOS and on `@tilawa/core/web` for the web link. Copy the Swift example app's structure. There's no need to fork the engine.
3. **The hackathon fixes the shape of the entry.** These are hard rules from [build.launchgood.com](https://build.launchgood.com/):
   - **Deadline:** Sun 13 Dec 2026, 11:59 PM EST.
   - **A live public link judges can open and sign in to.** "If judges can't get in, the project can't be judged."
   - **A demo video of 4 minutes or less, plus shared code.**
   - **The Quran track requires Quran Foundation's Content API or MCP.**
   - **The project must be new.** "Everyone starts from a blank project at kickoff", "Judges check the commit history to see the build started during build week", and anything made before the event must be disclosed.

   Hence a new name, folder and repo (a private repo is allowed). Pull in only the pieces §1.4 clears.

   So ship **two surfaces**:
   - **A web app**, which is the judged live link. It listens in the browser, or plays a sample prayer, and shows ayahs and translations from the Quran Foundation API.
   - **The native iOS app with prayer mode**, via a public TestFlight link, as the headline feature in the video.
4. **"Activated by takbir" isn't realistic as an always-on trigger. Arm it from a control instead.** iOS 18's `AudioRecordingIntent` lets a Control Center or Lock Screen control, the Action Button, or Siri start recording **without opening the app**, as long as a Live Activity runs for the whole recording ([Apple](https://developer.apple.com/documentation/appintents/audiorecordingintent)).
   - **Flow:** the user taps "Prayer mode" as the iqama starts, and the app records and tracks the whole salah.
   - **Live Activity:** it shows "Listening… Al-A'la 87:6".
   - **Results:** after the taslim, or a manual stop, the app shows what was recited.
   - **Takbir:** treat it as a timeline marker, not the trigger. Our own FastConformer transcripts catch only 0–4 takbirs per far-field prayer (§3.3).
5. **Build the iOS app natively in SwiftUI, not Expo.** Expo needs a native Swift module for each of the feature's key parts (control widget, `AudioRecordingIntent`, Live Activity), and none of them is covered by an Expo package. The React Native ORT path also needs four build fixes. Tilawa's Swift SDK already does mic capture, background-safe audio session setup and interruption handling. Upload from Xcode (Archive, then Distribute). EAS adds nothing here.
6. **TestFlight timing is the critical path.**
   - **Internal testing:** needs no review, but testers must be App Store Connect users, so judges can't use it.
   - **Public link:** needs external testing, and the first external build goes to Beta App Review ([App Store Connect help](https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview/)). Apple reviews "at least 50% of submissions in less than 24 hours and 90% in less than 48 hours" ([App Review](https://developer.apple.com/distribute/app-review/)).
   - **So:** upload a minimal honest build by Friday evening at the latest.
7. **The biggest unknown is still far-field accuracy, and tilawa's models weren't in our eval.** Day 1 starts with a 1–2 hour gate:
   - **Test:** run `@tilawa/core/node` (v3 `lite` and `full`) over our 20 mosque recordings and score it with `qeval`'s scorer.
   - **Where this runs:** the gate is evaluation tooling, so it stays in the old `qurandetect/eval` folder and never enters the new repo.
   - **If v3 is much worse than FastConformer's 73%/88% far-field recall:** fall back to on-device recording plus post-prayer server recognition with FastConformer. The server code must be rewritten in the new repo during the event, not copied from the harness, and disclosed as based on pre-event research (§1.4).

---

## 1. The hackathon (BuildGood by LaunchGood)

| Item | What the site says | Source |
|---|---|---|
| Event | BuildGood, a free, week-long online "Ramadan Global Buildathon" for Muslim builders, hosted by LaunchGood with Replit as partner | [home](https://build.launchgood.com/) |
| Dates | Build week Mon 7 to Sun 13 Dec 2026. The kickoff (Tue 8 Dec) is recorded on YouTube | [guide](https://build.launchgood.com/guide.md) |
| **Deadline** | **Sun 13 Dec 2026, 11:59 PM EST**, the same for all time zones | [FAQ](https://build.launchgood.com/faq.md) |
| Apply | build.launchgood.com/apply (name, email, country, experience; idea optional). A person reviews each application | [home](https://build.launchgood.com/) |
| Eligibility | Open to anyone; teams allowed (each member applies, and each person can be on one team only); under 18s need a guardian's permission. "More information on eligibility is coming soon." No country rules yet | [FAQ](https://build.launchgood.com/faq.md), [terms](https://build.launchgood.com/terms.md) |
| **Submit** | "a live app link, a way for judges to sign in, a demo video of four minutes or less, and a short note". The guide also asks for "a link to its code". Code must be shared for every track except Physical Product. List the AI and coding tools used | [home](https://build.launchgood.com/index.md), [guide](https://build.launchgood.com/guide.md), [FAQ](https://build.launchgood.com/faq.md) |
| **Live link** | "The app must be live: published at a public link judges can open." "If judges can't get in, the project can't be judged." **The site never mentions TestFlight, native or mobile apps** | [home](https://build.launchgood.com/index.md) |
| Freeze | "Apps and code stay as they were at the deadline until the winners are announced" | [home](https://build.launchgood.com/index.md) |
| **New work only** | "Your project can't be an app, product or business that already exists, yours or anyone else's." "Build your project during the event. Everyone starts from a blank project at kickoff." "If you reuse anything made before the event, say so in your submission." "Judges check the commit history to see the build started during build week." The terms page is marked "Draft for review… Last updated 2 December 2026". Full analysis in §1.4 | [terms](https://build.launchgood.com/terms.md), [FAQ](https://build.launchgood.com/faq.md) |
| Code link | "Include a link to your code when you submit." "A private repo is fine." | [FAQ](https://build.launchgood.com/faq.md) |
| Judging | Five questions, each scored 1–5 with a reason: Useful, Works ("Did we see it work?"), Clear (the demo), Creative, plus a track question. Code quality, polish and English aren't scored. AI may be used for preliminary screening; finalists are judged by humans | [tracks](https://build.launchgood.com/tracks.md), [terms](https://build.launchgood.com/terms.md) |
| Prizes | $2,000 in Replit credits per winning track project (needs an active Replit Core plan; credits expire after 3 months). Bonus awards for Best Design and Best Social Reach | [guide](https://build.launchgood.com/guide.md) |

### 1.1 Quran track ([brief](https://build.launchgood.com/tracks/quran.md))

- **Required:** use Quran Foundation's **Content API or MCP server**, and take Quran text and translations from it, not from AI or other sites.
- **Optional extra points:**
  - Quran ID ("strongly encouraged");
  - User APIs (bookmarks and progress across apps);
  - QuranReflect.
- **Weighting:**
  - community impact 30%;
  - use of Quran Foundation APIs 25%;
  - product quality 25%;
  - innovation 20%.
- **Track question:** "Does it deepen people's connection with the Quran and create lasting benefit for their communities?" ([tracks](https://build.launchgood.com/tracks.md))
- **Fit:** strong. The app tells a congregant what the imam recited and what it means. The weak spot is the 30% "community" weight. A cheap community hook is a shareable "Tonight's Isha at <masjid>" results page.

### 1.2 Quran Foundation Content API: what it takes

- **Credentials:** create a project in the [developer console](https://dev-console.quran.foundation/projects/new). It issues pre-live and production credentials immediately ([quickstart](https://api-docs.quran.foundation/docs/quickstart/)).
- **Auth:** OAuth2 `client_credentials`. Tokens last 3600 s. Send `x-auth-token` and `x-client-id` on every call.
  - **Production:** `https://oauth2.quran.foundation/oauth2/token`, with API base `https://apis.quran.foundation`.
- **A backend is required.** "A browser or mobile app must not embed a Content API `client_secret`" ([quickstart](https://api-docs.quran.foundation/docs/quickstart/)). This fits the plan: the web app's server route doubles as the proxy for the iOS app.
- **Pre-live data** "includes only Al-Fatihah (surah 1) and Al-Baqarah (surah 2)". Use production credentials for the demo.
- **Endpoints:** the docs list Verses (by chapter, by key and more), Translations, Audio and Tafsirs ([Content APIs](https://api-docs.quran.foundation/docs/category/content-apis/)). I couldn't read the exact paths and parameters because the pages are script-rendered **[Unverified: check `verses/by_key` and its `translations` parameter in the console]**.
- **This also solves translations.** The October research flagged translation licensing as hard. For the hackathon, Quran Foundation serves the translation, so nothing is bundled.

### 1.3 What this means for the entry

- **The judged link must be a web app.**
  - Judges may not have iPhones.
  - A TestFlight public link needs the TestFlight app and an approved build.
  - The site never says native apps count.
  - The iOS app is the differentiator shown in the video, offered as a second link.
- **Apply now** if Rahat hasn't already (the site says each application is reviewed by a person).
- **Disclose prior work** in the submission, as listed in §1.4.
- **Make the app clearly new, not a re-skin of tilawa.dev.** Tilawa follows one reciter for hifz practice; this app reports what an imam recited across a whole congregational prayer. Use tilawa as an SDK dependency, and don't copy its web demo UI.

### 1.4 The "built during the event" rule: what it allows

**What the rules say, verbatim:**
- "Build your project during the event. Everyone starts from a blank project at kickoff." ([terms](https://build.launchgood.com/terms.md))
- "Your project can't be an app, product or business that already exists, yours or anyone else's." ([terms](https://build.launchgood.com/terms.md)) The FAQ puts it as "has to be a new idea, not an app, product or business that already exists" ([FAQ](https://build.launchgood.com/faq.md)).
- "If you reuse anything made before the event, say so in your submission." ([terms](https://build.launchgood.com/terms.md))
- Before 7 Dec: "Not the app itself. Before then, talk to the people you want to help, sketch your idea and learn your tools." ([FAQ](https://build.launchgood.com/faq.md))
- "Judges check the commit history to see the build started during build week." "A private repo is fine." ([FAQ](https://build.launchgood.com/faq.md))
- "AI tools are welcome. Name the tools, services and datasets you used." "You may use tools, services and perks from other companies while you build." ([terms](https://build.launchgood.com/terms.md))
- "Don't copy someone else's work and present it as yours." "Respect the licences of any code, data, images or other assets you use, and credit them." ([terms](https://build.launchgood.com/terms.md))

**What they don't say:**
- Neither page mentions open-source libraries, frameworks, templates, starter kits or models.
- Datasets come up only under "name the… datasets you used".
- The terms are still a draft.

**My reading** of what's allowed **[Unverified: the rules are silent on libraries, so this is an inference; confirm in the BuildGood Discord]**:
- The rules care about *the project* being new, with a visible commit history.
- Licensed third-party building blocks, credited and named, are in the same class as the "tools, services… from other companies" the terms explicitly allow.
- Pre-event material is allowed only with disclosure, and the safest reading keeps it out of the new repo's code.

| Item | Status | Safest handling |
|---|---|---|
| **Tilawa SDK** (`@tilawa/core` from npm, `Tilawa` Swift package) | Dependency, **allowed [Unverified]** + credit | Pull it in through npm or SwiftPM, never vendored into the repo. Credit "Tilawa (tilawa.dev), MIT" in the README, about screen and submission |
| **Tilawa v3 models** (CC BY 4.0) | Dependency + **credit required by the licence** | Let the SDK download them from tilawa.dev rather than committing them. Credit per the model card. Name them under "datasets/models used" |
| **Tilawa Swift example app code** | Someone else's code: copying is allowed by MIT, but "don't… present it as yours" | Prefer writing our own view model with the example as a reference. If any file is copied, keep the MIT header, add a "Copied from tilawa…" comment, and list it in the submission |
| **onnxruntime** (MIT) | Dependency, **allowed [Unverified]** | Arrives transitively through the tilawa package; credit in the notices |
| **NVIDIA FastConformer** (CC BY 4.0) | Third-party model, **allowed [Unverified]** + credit | Only needed for the server fallback (§6). Download it from Hugging Face at deploy time and credit it |
| **Quran Foundation Content API** | Required for the Quran track | Name it as a service used |
| **Quran text** (Tanzil, through tilawa's `ref-v3`) and **translations** (through the Quran Foundation API) | Datasets: allowed, but must be **named and credited** | Credit Tanzil with a link to tanzil.net, as Tanzil requires. Name the translation used. Don't bundle Quran Foundation content |
| **QUL data in `~/dev/qul/data`** | Licence unstated (see `qul/data/README.md`) | Don't use it. The Quran Foundation API covers the same need |
| **October research docs** (`qurandetect/research/*.md`) | Preparation ("sketch your idea and learn your tools") | Allowed. Keep them out of the new repo. Mention in the submission that design research was done before the event |
| **`qurandetect/eval` harness** (Python, pre-event code) | Pre-event work: **disclose if used** | Use it only as an offline evaluation tool, run from the old folder; it isn't part of the app. Disclose it ("model choice was evaluated with a harness I wrote in October"). **Don't copy its code into the new repo** |
| **Matcher logic** (`qeval/matcher.py`) | Pre-event code | Not needed if tilawa's tracker does the matching. If the FastConformer fallback is needed, re-implement it in the new repo during the event and disclose that the design came from pre-event research **[Unverified whether a disclosed copy would also pass; rewriting is the safe side]** |
| **Eval recordings** (YouTube and archive.org clips) | Third-party audio we have no right to redistribute ("only submit work you have the right to share") | Never commit them to the repo or use them in the demo. They stay local for the Day 1 gate |
| **A new recording of a local prayer** | Made during the event | Record it during build week, with the masjid's permission, for the demo sample and video |
| **The idea and the name `qurandetect`** | The idea in `notes.md` predates the event, but sketching is allowed | Fine. Use the new name and repo as planned, so nothing looks like a pre-existing product |
| **Code from `~/dev/ilm`** (non-commercial bot) | Pre-event, and not relevant | Don't use it |

---

## 2. Tilawa today: what's reusable, and under what licence

### 2.1 What the repo contains now

| Piece | State | Reuse for us |
|---|---|---|
| `@tilawa/core` 2.4.0 (npm, MIT) | Streaming engine: `startFreeRecitation()`, `position` events with `{surah, ayah, word}`, and `ayahsRecited(events)` to list the ayahs recited in order ([TW/README.md](https://github.com/yazinsai/tilawa/blob/19bda188ddc7f0e4c54825e969855a7005e1f463/README.md), [TW/packages/tilawa-core/src/recited.ts](https://github.com/yazinsai/tilawa/blob/19bda188ddc7f0e4c54825e969855a7005e1f463/packages/tilawa-core/src/recited.ts)) | **Web app:** `@tilawa/core/web` gives model caching, mic capture and sessions. **Day 1 gate:** `@tilawa/core/node` with `readWav` scores our recordings |
| Swift package `Tilawa` (repo root `Package.swift`, iOS 15.4+) | "**Experimental**: tested on the iOS Simulator and macOS, not yet on an iPhone." Runs the JS engine in JavaScriptCore with ONNX Runtime 1.24.3 from a pinned re-host ([TW/packages/tilawa-swift/README.md](https://github.com/yazinsai/tilawa/blob/19bda188ddc7f0e4c54825e969855a7005e1f463/packages/tilawa-swift/README.md)) | **iOS app engine.** `Tilawa.create()`, `startFreeRecitation()`, `listen(session)` and `session.events` |
| `Microphone.swift` in the Swift package | Sets `.playAndRecord`, mode `.measurement` (turns off AGC and noise suppression, which the models weren't trained with), and handles interruptions and route changes ([source](https://github.com/yazinsai/tilawa/blob/19bda188ddc7f0e4c54825e969855a7005e1f463/packages/tilawa-swift/Sources/Tilawa/Microphone.swift)) | `.playAndRecord` plus `UIBackgroundModes: audio` is the background-recording setup Apple documents (§3.1). Use as is |
| Swift example app (`packages/tilawa-swift/Example`, SwiftUI, xcodegen `project.yml`) | Loads the engine, runs one session, shows the position, the ayahs recited and mistakes. Has a "Play sample" button for the simulator ([source](https://github.com/yazinsai/tilawa/blob/19bda188ddc7f0e4c54825e969855a7005e1f463/packages/tilawa-swift/Example/TilawaExample/TilawaExampleApp.swift)) | **The closest thing to fork.** Copy its `Reciter` view model pattern into our app, and credit it in the disclosure |
| `@tilawa/core/react-native` | "Experimental, not yet validated on devices." No mic helper. `onnxruntime-react-native` 1.24.3 needs four build fixes; one is that the iOS pod archive host `download.onnxruntime.ai` returned 404 from 2026-11-30 ([TW/docs/support.md](https://github.com/yazinsai/tilawa/blob/19bda188ddc7f0e4c54825e969855a7005e1f463/docs/support.md)) | Avoid for this build (§4) |
| Android, Flutter SDKs | Experimental | Out of scope |
| tilawa.dev web demo (`web/frontend`, Vite) | MIT | Read for reference, but don't fork it as our app (§1.3) |
| `phrases-v1.json` | Phonemized takbir, tasmi', tahmid, ruku and sujud tasbih, taslim, amin and isti'adha ([TW/docs/api.md](https://github.com/yazinsai/tilawa/blob/19bda188ddc7f0e4c54825e969855a7005e1f463/docs/api.md)) | The tracker recognizes these and **skips** them (`tracker.ts`, `PHRASE_MAX_COST`). It doesn't emit an event for them. Exposing "takbir heard" or "taslim heard" would need an engine patch, and the engine is vendored from `packages/core` and marked "Don't edit them by hand" ([TW/README.md](https://github.com/yazinsai/tilawa/blob/19bda188ddc7f0e4c54825e969855a7005e1f463/README.md#this-repository)). It's a stretch goal only |

**Telemetry:** the SDKs send anonymous usage counts to tilawa.dev by default: sessions, lengths, bundle id, errors, and a random install id. They never send audio or positions. Turn this off with `TilawaOptions(telemetry: false)` / `createTilawa({ telemetry: false })`, or keep it and say so in the privacy note ([TW/docs/telemetry.md](https://github.com/yazinsai/tilawa/blob/19bda188ddc7f0e4c54825e969855a7005e1f463/docs/telemetry.md)).

**First-run download:** the first launch downloads the 25 MB lite model and the 8.5 MB reference from tilawa.dev, so it needs a network connection at home, not at the masjid. `modelDirectory` can load a bundled copy instead ([Swift README](https://github.com/yazinsai/tilawa/blob/19bda188ddc7f0e4c54825e969855a7005e1f463/packages/tilawa-swift/README.md)).

### 2.2 Licences of what we would ship

| Component | Licence | Obligations |
|---|---|---|
| Tilawa SDK code (`@tilawa/core`, Swift package) | MIT ([TW/LICENSE](https://github.com/yazinsai/tilawa/blob/19bda188ddc7f0e4c54825e969855a7005e1f463/LICENSE)) | Keep the copyright notice |
| v3 models (`tilawa-v3-lite/full-c16-l256-int8@1`) | **CC BY 4.0**. "Credit 'Tilawa (tilawa.dev)' and the sources above when you redistribute them" ([model card](https://github.com/yazinsai/tilawa/blob/19bda188ddc7f0e4c54825e969855a7005e1f463/docs/model-card.md#licence)) | An attribution screen in the app and a credits line on the web. Training excluded Quran-Lab/NPL data and non-commercial sets |
| `ref-v3.json` Quran reference | Derived from Tanzil text and quran-transcript (MIT) | Tanzil asks for verbatim text, credit, and a link to tanzil.net ([TW/NOTICE.md](https://github.com/yazinsai/tilawa/blob/19bda188ddc7f0e4c54825e969855a7005e1f463/NOTICE.md)) |
| ONNX Runtime | MIT | Notice |
| Quran Foundation content | QF terms. Don't embed the secret, and don't bundle (see the October doc §2.4) | Fetch at runtime through our backend |

---

## 3. iOS: what "activated by takbir" can and can't be

### 3.1 Which entry points can start the microphone?

| Entry point | Can it start recording without opening the app? | Notes |
|---|---|---|
| **Home Screen widget (WidgetKit)** | **No, not by itself.** Widget code "runs in an independent process that's separate from your app". A plain `AppIntent` runs in the widget extension's process ([Apple](https://developer.apple.com/documentation/widgetkit/adding-interactivity-to-widgets-and-live-activities)) | A widget button can run an intent **in the app's process** if the intent is a `LiveActivityIntent`, `AudioPlaybackIntent`, `ForegroundContinuableIntent` or `PushToTalkTransmissionIntent`, or has `openAppWhenRun` (same page). "On a locked device, buttons and toggles are inactive… unless a person authenticates." Good as a results display; weak as a trigger |
| **Control Center / Lock Screen control (iOS 18 `ControlWidgetButton`)** | **Yes, with `AudioRecordingIntent` (iOS 18+)** | Controls run an `AppIntent` or `OpenIntent`. "A control button performs an action… start a live activity, or take someone to a specific area of your app" ([Apple](https://developer.apple.com/documentation/widgetkit/creating-controls-to-perform-actions-across-the-system)). `OpenIntent` foregrounds the app ([Apple](https://developer.apple.com/documentation/appintents/openintent)). The Xcode Widget Extension template has an "Include Control" checkbox |
| **Action Button** (iPhone 15 Pro and later) | **Yes**, the same as a control. The Action Button can be set to "Controls" or "Shortcut" ([Apple Support](https://support.apple.com/guide/iphone/use-and-customize-the-action-button-iphe89d61d66/ios)) | The best ergonomics: press it when the iqama starts |
| **Siri / Shortcuts (App Intent / App Shortcut)** | Yes, with `AudioRecordingIntent` | "Hey Siri, start prayer mode" while walking in |
| **Live Activity** | It can't start the mic, but it's **mandatory** while an `AudioRecordingIntent` records. A `LiveActivityIntent` can **start** a Live Activity from the background: "the system launches your app process without opening the app" ([Apple](https://developer.apple.com/documentation/appintents/liveactivityintent)) | Buttons in the Live Activity (Stop, or Mark rak'ah) run `LiveActivityIntent`s in the app process. A Live Activity can last up to 8 hours ([Apple](https://developer.apple.com/documentation/activitykit/displaying-live-data-with-live-activities)) |
| **In-app button** | Yes | The universal fallback, and the only path on iOS 17 and earlier |

**The key Apple rule** is in [`AudioRecordingIntent`](https://developer.apple.com/documentation/appintents/audiorecordingintent) (iOS 18.0+, watchOS 11.0+): "As a result of this intent, the system displays an audio recording indicator. In iOS, iPadOS, and watchOS… you must start a Live Activity when you begin the audio recording and keep it active as long as you record audio. **If you don't start a Live Activity, the audio recording stops.**"

**Design:** declare one intent that conforms to both `AudioRecordingIntent` and `LiveActivityIntent`.
- Conforming to `LiveActivityIntent` makes the system run it in the app's process and lets it start the Live Activity from the background.
- In `perform()`, start the Live Activity, then start `Microphone`.
- **[Unverified]:** that combining the two protocols in one intent works as described. Apple documents each protocol separately. Test it on a device on Day 1. The fallback is an `OpenIntent` control that opens the app and auto-starts, which costs one extra glance at the screen.

**Background continuation:**
- **Apple's rule:** "To continue recording audio when your app transitions to the background (for example, when the screen locks), add the `audio` value to the `UIBackgroundModes` key" ([Apple](https://developer.apple.com/documentation/avfaudio/avaudiosession/category-swift.struct/record)).
- **Interruptions:** the category "doesn't prevent phone calls, alarms… from interrupting". Tilawa's `Microphone` resumes after interruptions when the system allows.
- **Microphone permission:** `NSMicrophoneUsageDescription` is required ([Apple](https://developer.apple.com/documentation/bundleresources/information-property-list/nsmicrophoneusagedescription)).
- **App Review:** Guidelines 2.5.4 and 2.5.14 (background audio for its intended purpose, plus a clear recording indication) were covered in the October doc §4.1. The Live Activity plus the system indicator satisfies them.

### 3.2 Always listening for a takbir: possible, but not advisable

- **Technically:** an app that started recording, in the foreground or through `AudioRecordingIntent`, can keep the mic open with the screen locked for a 5–20 minute prayer. That's how the October doc's prayer mode works.
- **The problem is listening for hours before a prayer.**
  - **Indicator:** the orange recording indicator would be on constantly.
  - **Live Activity:** an `AudioRecordingIntent` recording needs a Live Activity, and those end after 8 hours.
  - **Review risk:** passive listening is what Guideline 2.5.4 targets.
  - **Battery:** "Background recording can significantly impact battery life" ([Expo audio docs](https://docs.expo.dev/versions/latest/sdk/audio/)).
- **Cost of running tilawa:** a session "costs about a tenth to a fifth of one phone core". JavaScriptCore runs without a JIT on iPhone, so expect "about 45 ms of JavaScript per audio second on an M4-class core, and two to three times that on a phone" ([Swift README](https://github.com/yazinsai/tilawa/blob/19bda188ddc7f0e4c54825e969855a7005e1f463/packages/tilawa-swift/README.md)).
  - That's fine for 20 minutes.
  - It's wasteful for hours.
  - **[Unverified]:** thermal behaviour, until measured on a device.
- **Conclusion:** the user arms prayer mode, and recording runs for one salah only.

### 3.3 Spotting the takbir on device: options

| Option | Effort | Likely reliability far-field | Verdict |
|---|---|---|---|
| **Our FastConformer transcripts** (already computed, `eval/results/transcripts/fixed/fastconformer-ctc`) | 0 (measured) | Text containing "الله أكبر" appears in only 0–4 of the 20 s chunks in each far-field clip:<ul><li>chest cam Maghrib: 3</li><li>chest cam Fajr: 3</li><li>Isha phone: **0**</li><li>Jumu'ah phone: 2</li><li>Qamar phone: 2</li><li>2013 iPhone: 4</li></ul>A full prayer has roughly 11 (Fajr) to 17 (Maghrib) takbirs (my count). Broadcast Isha: 18 chunks. "السلام عليكم" appears in only 2 of the 5 far-field clips that include the taslim | **Unreliable as a trigger.** The imam's takbir is short and often swamped by the congregation's movement |
| **Tilawa's phrase matcher** | Engine patch to emit a `phrase` event. The engine is vendored, so the patch goes in `packages/core` and gets re-vendored | Unknown. It matches phonemes against `phrases-v1` | Stretch goal. Most useful for detecting the **taslim** to auto-end the session |
| **Create ML `MLSoundClassifier`** + SoundAnalysis `SNClassifySoundRequest` | Needs "at least 10 audio examples of each sound category… plus at least one negative class" ([Apple](https://developer.apple.com/documentation/createml/mlsoundclassifier), [SNClassifySoundRequest](https://developer.apple.com/documentation/soundanalysis/snclassifysoundrequest)). Takbirs could be cut from our broadcast recordings | Plausible but untested on far-field audio | Post-hackathon |
| **Apple Speech (`SpeechAnalyzer` / `SpeechTranscriber`, iOS 26; `SFSpeechRecognizer`)** | Low code | Supported locales are queried at runtime ([SpeechTranscriber](https://developer.apple.com/documentation/speech/speechtranscriber)). On-device mode only if `supportsOnDeviceRecognition` is true ([Apple](https://developer.apple.com/documentation/speech/sfspeechrecognizer/supportsondevicerecognition)). **[Unverified]:** whether Arabic is on-device, and how it handles takbir in reverb | Not worth it. Apple's `SpeechDetector` VAD also only works together with a transcriber ([Apple](https://developer.apple.com/documentation/speech/speechdetector)) |
| A small keyword-spotting model | Training data and time | Unknown | No |

**Recommendation for the 3-day build:** no takbir gate. The user arms prayer mode, and the app records and tracks everything. Takbir and taslim words never match an ayah anyway, so the summary stays correct without them: both tilawa and our matcher filter them out ([`eval/qeval/matcher.py`](../eval/qeval/matcher.py) `PRAYER_PHRASES`).

**Honest pitch:** "Arm it with one press of the Action Button or a Control Center control as you join the row. It follows the imam and gives you the recitation after the salam."

### 3.4 Detecting the end of the prayer

- **Taslim detection:** unreliable far-field (2 of 5 clips, §3.3) without a dedicated detector.
- **Silence is a trap.** Isha's 3rd and 4th rak'ahs, and Maghrib's 3rd, are silent for several minutes. Dhuhr and Asr are silent throughout, so the app has nothing to show for them; say so in the app.
- **Fallback chain for the hackathon:**
  1. a Stop button on the Live Activity (`LiveActivityIntent`) and in the app;
  2. auto-stop after **N minutes with no `locked` position since the last one** (start around 8 minutes, tuned on our recordings);
  3. a hard cap of 30 minutes (configurable for Tarawih).
- **Then:** end the session, compute `ayahsRecited`, update the Live Activity to "Al-A'la 1–19, Al-Ghashiyah 1–26. Tap to read", and send a local notification.

### 3.5 Apple Watch (briefly)

- **Platform:** `AudioRecordingIntent` exists on watchOS 11 ([Apple](https://developer.apple.com/documentation/appintents/audiorecordingintent)).
- **Tilawa:** the Swift package declares only iOS and macOS ([TW/Package.swift](https://github.com/yazinsai/tilawa/blob/19bda188ddc7f0e4c54825e969855a7005e1f463/Package.swift)), so on-watch recognition isn't available.
- **Possible role:** a watch complication or Shortcut that triggers the phone's prayer mode. That is plausible, but out of scope for 3 days.
- **Placement:** a wrist mic at the side during salah is probably a poor placement **[Unverified]**.

---

## 4. Fastest path to TestFlight on an individual account

### 4.1 Native SwiftUI vs Expo

| | Native SwiftUI + Tilawa SwiftPM | Expo (SDK 58) + `@tilawa/core/react-native` |
|---|---|---|
| Recognition engine | Swift package, mic included. Experimental and untested on iPhone | Experimental and "not yet validated on devices". You record PCM yourself. Four ORT build fixes, including the dead pod host ([TW/docs/support.md](https://github.com/yazinsai/tilawa/blob/19bda188ddc7f0e4c54825e969855a7005e1f463/docs/support.md)) |
| Control + `AudioRecordingIntent` | Xcode template ("Include Control"); the intent lives in the app target | `@bacons/apple-targets` can generate widget targets; "Control widget intents must be added to the WidgetBundle manually", and the author has tested end-to-end signing "with one widget" ([repo](https://github.com/EvanBacon/expo-apple-targets)). The `AudioRecordingIntent` and the mic start would still be Swift in a local Expo module |
| Live Activity | Xcode template ("Include Live Activity") plus ActivityKit | `expo-widgets` supports Live Activities but doesn't mention controls. Its widget code "can't use React hooks, state, context, async work, or imports" ([Expo](https://docs.expo.dev/versions/latest/sdk/widgets/)) |
| Background audio | `UIBackgroundModes: audio`, and tilawa's session category | `expo-audio` `enableBackgroundRecording`. Whether `AudioStream` keeps running in the background is undocumented ([Expo](https://docs.expo.dev/versions/latest/sdk/audio/)) |
| Upload | Xcode: Product > Archive > Distribute > App Store Connect | `npx testflight` builds, signs, submits and enables internal testing ([Expo](https://docs.expo.dev/build-reference/npx-testflight/)) |
| Verdict | **Choose this.** One language for every iOS piece the feature needs | Every key piece would be Swift anyway, plus RN build risk |

### 4.2 TestFlight facts

- **Internal testers:** up to 100 "App Store Connect users with access to your content". Review is tied to external testers: "If you invite external testers, your beta build may require review."
- **External testers:** up to 10,000, by email or **public link**. "A review is required only for the first build… Subsequent builds may not require a full review." Builds expire after 90 days.
- **Testers** need the free TestFlight app.
- Source for all of the above: [TestFlight overview](https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview/).
- **Review time:** typically 50% within 24 hours and 90% within 48 hours. An expedited review can be requested for an app "associated with an event" ([App Review](https://developer.apple.com/distribute/app-review/)).
- **[Unverified]:** whether expedited review covers TestFlight beta review. Also unverified: the exact external-testing "Test Information" fields (beta description, feedback email, possibly a privacy policy URL). Have a privacy URL ready on the web app anyway.

### 4.3 Things that can block a same-day build

- **Export compliance:** set `ITSAppUsesNonExemptEncryption = NO`. Without it, App Store Connect "walks you through an export compliance questionnaire every time you upload" ([Apple](https://developer.apple.com/documentation/bundleresources/information-property-list/itsappusesnonexemptencryption)). HTTPS-only use is normally exempt **[Unverified for our case; check the questionnaire]**.
- **Info.plist keys:**
  - `NSMicrophoneUsageDescription`;
  - `UIBackgroundModes` with `audio`;
  - `NSSupportsLiveActivities = YES` ([Apple](https://developer.apple.com/documentation/activitykit/displaying-live-data-with-live-activities)).
- **Deployment target:** iOS 18.0 for the control and `AudioRecordingIntent`. This drops iOS 17 users, which is acceptable for a demo.
- **Bundle IDs:** one each for the app and the widget extension, plus an App Group if the widget shows the last result. Xcode automatic signing creates them. Create the App Store Connect app record first.
- **App icon:** a 1024 px icon is needed for upload validation **[Unverified, but standard]**.
- **Tilawa SwiftPM:** the first resolve downloads ONNX Runtime (52 MB) from tilawa's GitHub release ([Swift README](https://github.com/yazinsai/tilawa/blob/19bda188ddc7f0e4c54825e969855a7005e1f463/packages/tilawa-swift/README.md)).
- **Device risk:** the Swift SDK has never been run on an iPhone. **Run it on Rahat's phone in the first two hours of Day 1.**
- **Developer name:** on an individual account, TestFlight and the store show Rahat's legal name as the developer. That's fine, but expect it.

---

## 5. If the old NPL Zipformer were used anyway: obligations for a free app

This is moot if we use the v3 models. It's here because the question was asked. Terms are from [TW/licenses/NPL-1.2.txt](https://github.com/yazinsai/tilawa/blob/19bda188ddc7f0e4c54825e969855a7005e1f463/licenses/NPL-1.2.txt). Legal readings are mine **[Unverified legal assessment]**.

| Topic | NPL-1.2 text | For a free app or hackathon entry |
|---|---|---|
| Ads | "Charge" includes "advertising revenue earned on a feature the Work powers"; §3: no feature it powers may sit behind "advertising" | No ads anywhere near recognition |
| Donations, tip jars | "Charge" means "requiring or accepting payment of any kind for the Work, for access to the Work, or for any feature…" | A voluntary tip that unlocks nothing is arguably not payment for the Work. Anything unlocked by paying is a Charge. Risky wording; avoid a tip jar in the app |
| Sponsorship | Same definition. §3 allows an organisation to "earn from products… that do not include the Work" | Sponsorship of the app that powers recognition is grey; avoid it |
| **Hackathon prize** | Nothing addresses prizes. The test is payment "for the Work… or for any feature… the Work provides" | A prize for the project, much of whose value is recognition, is arguably payment for a feature it powers. Low but real risk. **Another reason to use the CC BY v3 models** |
| Attribution | §6: "No credit… is required"; but "You must retain this License file when you distribute the Work or a Derivative" | Ship `NPL-1.2.txt` inside the app |
| Share-alike | §7: every Derivative must be under NPL with "no additional or different terms". A Derivative includes "any machine-learning model trained, fine-tuned, aligned, or **evaluated** using the Work or its outputs" | If the app binary counts as "based on the Work", the whole app would have to be NPL. Evaluating our FastConformer pipeline against the NPL model's outputs could also taint it. NPL doesn't itself require publishing source |
| App Store distribution | §7 forbids "additional or different terms" | Apple's standard licence agreement adds terms to every App Store app, the same tension GPL apps hit **[Unverified legal]**. TestFlight is the same channel |
| Hosted web demo | §5: free or cost recovery only | A free web app is fine |
| Termination | §10: any breach ends the licence automatically | The stakes are high for a long-lived product |

---

## 6. Recognition model for this build: tilawa v3 vs FastConformer

| | Tilawa v3 Zipformer (`lite` / `full`) | NVIDIA FastConformer CTC (our October pick) |
|---|---|---|
| Licence | CC BY 4.0 ([model card](https://github.com/yazinsai/tilawa/blob/19bda188ddc7f0e4c54825e969855a7005e1f463/docs/model-card.md)) | CC BY 4.0 ([HF](https://huggingface.co/nvidia/stt_ar_fastconformer_hybrid_large_pcd_v1.0)). We would have to re-export the ONNX ourselves (October doc §1.5) |
| Size | 25 MB `lite` (default on iPhone) / 68 MB `full` | ~115M parameters; the 88 MB mixed-precision ONNX from tilawa 0.x isn't cleanly licensed |
| Output | Phonemes every 40 ms, plus a `speech_state` head (silence / speech / non-speech). Streaming | Arabic text from 20 s windows (batch) |
| **In our far-field eval?** | **No. Not evaluated.** | **Yes.** 100% precision, 73.4% far-field verse recall (87.6% with gap filling), correct surah in every clip ([model-eval-2026-10-26.md](model-eval-2026-10-26.md)) |
| Tilawa's own numbers | Phone-audio phoneme error rate (PER) 15.4% (`full`) / 16.1% (`lite`); `qud-alignment` noisy PER 5.89% (`full`); 100% precision on free recitation of 225 clean learner clips. The model card notes "Noise, echo, distance from the microphone… reduce accuracy". **No masjid or far-field set** | NVIDIA reports 7.61 word error rate (WER) on EveryAyah |
| Speed on device | "A tenth to a fifth of one phone core" per session, streaming ([Swift README](https://github.com/yazinsai/tilawa/blob/19bda188ddc7f0e4c54825e969855a7005e1f463/packages/tilawa-swift/README.md)) | Real-time factor (RTF) 0.019 on a Mac; phone not measured |
| Ready to drop into iOS | **Yes:** SwiftPM product, mic, events, `ayahsRecited`. Experimental | **No:** ONNX re-export, mel features, CTC decode, and porting our Python matcher to Swift. Two or more days |
| Matching | Built in: tracker over the whole Quran, phrase skipping, look-alike ayah handling | Our `qeval/matcher.py` seed-and-vote, with fill-gaps |

**Decision:** build on tilawa v3, gated by a far-field test on Day 1 morning.

**The test:**
1. Install `@tilawa/core` and `onnxruntime-node`.
2. For each recording in `eval/recordings/online`, convert it to 16 kHz WAV and push it into `startFreeRecitation()`.
3. Collect `ayahsRecited(events)` and the `timeMs` of each locked position.
4. Write the detections in the shape `qeval/score.py` expects, and score both tiers against the same `labels.txt`.

**Branch on the result:**
- **v3 far-field recall within ~10 points of FastConformer's 73% (raw):** go fully on-device.
- **Much lower:** keep on-device recording and tracking for the live Live Activity, and also save the audio. After the prayer, upload it to a backend running FastConformer. Show the union, or FastConformer's result.
  - Write the backend fresh in the new repo: NeMo or ONNX inference over 20 s windows with 4 s overlap, plus a matcher re-implemented from the October design (§1.4).
  - Expect most of a day of extra work.
  - It needs a privacy note ("audio is sent for recognition and deleted"), plus disclosure.
  - **[Unverified]:** server speed on a small cloud CPU. Measure it the same day.

---

## 7. The 3-day plan

**Assumptions:**
- Today is Thu 10 Dec (evening). The build days are Fri 11, Sat 12 and Sun 13, and submission is due by Sunday 11:59 PM EST.
- Claude Code writes most of the code.
- Everything below is new code in a **new, empty repo under a new name**, created after kickoff. It depends on tilawa and Quran Foundation only as packages and services, and copies nothing from `qurandetect`.

### Day 0: Thu 10 Dec evening (about 1 hour, mostly admin)

- **New repo:** pick the name. Create a new folder outside `~/dev/qurandetect` (e.g. `~/dev/<newname>`) and a new GitHub repo (private is fine).
  - The first commit is just a README with the idea and a "Credits and prior work" section to fill in as you go.
  - Monorepo layout: `ios/` (Xcode project), `web/` (Vite app plus the API route), `docs/`.
  - Commit early and often: judges read the history.
- **BuildGood:** confirm the application was accepted, and join the Discord #quran channel. Ask there whether open-source SDKs and models count as allowed dependencies (§1.4).
- **Quran Foundation:** create a project in the dev console and get production client credentials.
- **App Store Connect:**
  - create the app record (bundle ID `…qurandetect`);
  - create an internal group;
  - fill in TestFlight Test Information.
- **Recording:** record one real local-masjid prayer on Rahat's phone with permission. It becomes the demo sample, since the YouTube clips in our eval set aren't ours to redistribute.

### Day 1: Fri 11 Dec (de-risk and get a build into review)

1. **(2 h) Accuracy gate (§6).** Run tilawa v3 `lite` and `full` through `qeval` scoring and decide: on-device only, or with the server fallback.
   - Do this inside the old `qurandetect/eval` folder, as offline evaluation, and record the outcome in the new repo's `docs/`.
   - None of the harness code or recordings move to the new repo.
2. **(2 h) iPhone smoke test.**
   - In the new repo, create a SwiftUI app with the Tilawa package added through SwiftPM, `NSMicrophoneUsageDescription`, `UIBackgroundModes: audio`, and `telemetry: false` (or disclosed).
   - Write our own view model, using the example app's `Reciter` as a reference. If anything is copied, keep its MIT header and credit it.
   - Confirm `listen()` works on a real iPhone with the screen locked for 15 minutes. Play a prayer from a laptop speaker across the room.
3. **(3 h) Prayer mode in the app.**
   - Start, the live position, and Stop.
   - Auto-stop: N minutes without a lock, plus a 30-minute cap.
   - Results list from `ayahsRecited`, grouped into surah ranges and saved locally.
4. **(1 h) Backend plus Quran Foundation.**
   - One server route (on Replit, the partner, or any host) that exchanges credentials for a token, caches it, and proxies "verses by key with translation".
   - The results screen shows Arabic and the English translation from it.
5. **(1 h) First TestFlight upload.**
   - Archive and upload, then add it to an external group with a public link and submit for Beta App Review.
   - It only needs to be honest and working: in-app prayer mode plus results. The control and Live Activity come in later builds, which "may not require a full review".

### Day 2: Sat 12 Dec (the headline feature, and the judged web link)

1. **(4 h) Control, Live Activity and intent (iOS 18).**
   - **Widget extension:** add one with Control and Live Activity.
   - **Intent:** `StartPrayerModeIntent: AudioRecordingIntent, LiveActivityIntent` (§3.1).
   - **Live Activity:** shows the state ("Waiting for recitation…", then "Al-A'la 87:6") from `position` events, with a Stop button.
   - **Ending:** on stop, the Live Activity ends showing the summary.
   - **Entry points:** test from Control Center, the Lock Screen and the Action Button.
   - **Fallback** if the combined intent misbehaves: an `OpenIntent` control that opens the app straight into prayer mode.
2. **(4 h) Web app (the live link).** Use Vite plus `@tilawa/core/web` and the same backend.
   - **"Listen now"** (browser mic, foreground) and **"Play a sample prayer"** (Rahat's own recording), both showing ayahs live.
   - **Results page** with translations from Quran Foundation, and a link to each ayah on quran.com.
   - **"Share tonight's recitation" link:** a results URL, which is the community angle.
   - No sign-in, which meets the "way for judges to sign in" rule.
   - **[Unverified]:** whether mobile Safari keeps `getUserMedia` running with the screen locked. Don't rely on it, because that is what the iOS app is for.
3. **(1 h)** Upload iOS build 2 to TestFlight.

### Day 3: Sun 13 Dec (polish, proof, submit by about 8 PM EST)

1. **(2 h) Real-world test.** Take the phone to a jahri prayer (Fajr, Maghrib or Isha) and fix what breaks. Keep that recording, with permission, for the video.
2. **(2 h) Stretch, pick at most one:**
   - **Quran ID sign-in plus a "save these ayahs" bookmark** via the User APIs. This adds points on the 25% API criterion, but needs OAuth.
   - **Taslim auto-stop** via tilawa's phrase matcher, patched in a fork.
   - **Per-rak'ah grouping**, using gaps between recitation runs.
3. **(2 h) Demo video (4 minutes or less).**
   - Problem: "you prayed behind the imam and didn't know what he recited".
   - Press the Action Button as the iqama starts, pocket the phone, and show the Live Activity on the Lock Screen.
   - After the salam, show the results, translation and share link.
   - Then the web link.
4. **(1 h) Submission.**
   - Live web link, TestFlight public link, repo link, video, and note.
   - **Disclosure:**
     - pre-event work: October design research, and the eval harness used offline to choose the model (not in the repo);
     - tilawa SDK (MIT) and models (CC BY 4.0, "Tilawa (tilawa.dev)"), plus ONNX Runtime (MIT);
     - FastConformer (CC BY 4.0), if the fallback was used;
     - Quran Foundation API and the translation used;
     - Tanzil text credit;
     - AI tools used (Claude Code).
   - Freeze afterwards: no pushes until the winners are announced.

### Scope cuts, in the order to drop them

1. Quran ID and User APIs.
2. Taslim detection; keep the timer and Stop button.
3. Lock Screen widget showing the last prayer.
4. The share page; keep the plain results page.
5. The combined `AudioRecordingIntent` control; fall back to an `OpenIntent` control.

**Never cut:**
- the web live link;
- background recording through a locked screen;
- results with translation from Quran Foundation;
- the demo video.

---

## Open questions

1. How tilawa v3 performs far-field. This is the Day 1 gate, and it decides on-device-only vs the server fallback.
2. Whether `AudioRecordingIntent` plus `LiveActivityIntent` in one intent starts recording from a locked phone on iOS 18 and 26 without opening the app. Apple documents both protocols but not the combination.
3. How long Beta App Review takes for the first external build this weekend. This decides whether the TestFlight link is live by Sunday. The web link is the safety net.
4. Whether the judges accept a TestFlight-only native component. The site is silent, so ask in Discord on Day 1.
5. Whether open-source SDKs and pretrained models count as allowed dependencies under "starts from a blank project". The rules never mention libraries (§1.4), so ask in Discord on Day 0 or Day 1.
