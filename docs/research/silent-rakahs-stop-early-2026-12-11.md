# Stop listening once the recited rak'ahs are over

Researched 2026-12-11. Sources are primary where possible:
- hadith on sunnah.com, and fiqh answers that quote al-Nawawi;
- Apple developer documentation (read through its JSON data endpoints) and WWDC sessions;
- tilawa's source and docs.

sunnah.com refused automated fetches (HTTP 403). Its hadith numbers were checked through search-index snippets and mirror sites; a number that wasn't checked is marked **[Unverified]**.

The measurements in §2 are mine. I ran `@tilawa/core` 2.4.0 lite (Node, 1 s chunks, the same as the app) over the four ICF recordings on 2026-12-11.

The tilawa repo was read at commit [`19bda18`](https://github.com/yazinsai/tilawa/tree/19bda188ddc7f0e4c54825e969855a7005e1f463), which was still `main` on 2026-12-11. In this document, `TW/` stands for `https://github.com/yazinsai/tilawa/blob/19bda188ddc7f0e4c54825e969855a7005e1f463/`.

This builds on [`docs/PLAN-live-analysis.md`](../PLAN-live-analysis.md) and doesn't repeat it.

---

## TL;DR: recommendations

1. **Core design: with live analysis, stop recording when the second recited rak'ah is over.** Live analysis already gives Saff, in real time, the stream of ayah locks that `summarize.ts` turns into rak'ahs.
   - **When to stop:** at least two recited rak'ahs have been seen (each one a Fatiha followed by another surah), **and** no *new* word has been locked for **T = 90 s**.
   - **Then:** stop the recorder, finish the analysis, and mark the prayer done.
2. **One rule covers Fajr, Maghrib, Isha and Jumu'ah, and the prayer name matters mainly to turn the rule off.** In all four, nothing is recited aloud after the second rak'ah's recitation (§1):
   - in Fajr and Jumu'ah, only ruku', sujud, the tashahhud and the taslim remain;
   - in Maghrib and Isha, the remaining rak'ahs are silent.

   So the name is needed only to **exclude** Tarawih, Qiyam and Witr, which have a loud rak'ah 3 after a taslim. Dhuhr and Asr are silent throughout, so the rule never arms there.
3. **Use "no new word", not "no lock".** Tilawa re-emits a lock on the **same word** long after the imam has gone silent. On ICF this happened 35 s, 52 s, 27 s and 91 s after the last recited word (§2.2). The stop clock must ignore a lock whose (surah, ayah, word) matches the previous one, or it resets for nothing.
4. **Why T = 90 s.** On the ICF recordings, the longest stretch without a new word *inside* the recited part was 47 s. That was the move from rak'ah 1 to rak'ah 2: ruku', sujud, standing up, and the start of the Fatiha before tilawa locks. 90 s is about twice that.
   - **What it saves on ICF:** stopping at "last word + 90 s" cuts **12–37%** of each recording, against when Rahat actually tapped stop.
   - **Where it saves more:** a full Isha, where two silent rak'ahs remain, and a user who forgets to tap.
5. **Fail-safe by design: if in doubt, keep recording.** Each of these leaves the rule unarmed, so Saff behaves as today:
   - a latecomer (masbuq) who heard only one recited rak'ah;
   - a missed Fatiha;
   - a Dhuhr prayer.
   - Also, a stray lock can only *delay* the stop, never cause it.
   - **Turn the rule off when** the name is Tarawih, Qiyam or Eid, and on Ramadan nights after Isha starts, where Isha flows straight into Tarawih.
6. **The prayer name by clock is unreliable.** `prayerName` uses fixed hours, so a winter Maghrib before 17:30 is named "Asr" (§1.4). The core rule doesn't need the name, only the exclusions do. Don't build anything else on the clock-based name.
7. **Battery, honestly.** Apple publishes no figure for what an open microphone costs.
   - **What Apple does say:** an awake device draws about 10x what a sleeping one does, 10% CPU doubles idle power, and recording keeps the device out of sleep ([Energy Efficiency Guide](https://developer.apple.com/library/archive/documentation/Performance/Conceptual/EnergyGuide-iOS/FundamentalConcepts.html)).
   - **Live analysis:** it adds about 9% CPU for the whole prayer.
   - **Silence isn't free:** tilawa runs its full model on every second pushed; a quiet second costs about 70% of a voiced one (§2.3).
   - **So:** stopping the **mic** early saves both the recording cost and the analysis cost. Trimming only the analysis saves CPU, not the awake time.
8. **Fallback, and phase 1: the same detector in batch.** Apply the same stop rule in today's `recognizeFile` loop: after the stop point, stop pushing audio and end the session.
   - **Cost:** zero risk to recording.
   - **Gain:** it cuts post-prayer analysis by the same 12–37% (more for Isha).
   - **Bonus:** the detector gets tested on real data before it ever controls the mic.
9. **UX: auto-finish quietly.** Stop the mic and finish the prayer, with no haptic, because the user is still praying. A *passive* local notification is optional ("Saff stopped listening after the recited rak'ahs").
   - **Restarting:** iOS can't restart recording from the background, so offer "Resume" only in the app.
   - **Settings:** add a toggle, on by default.
10. **Don't add new detectors for v1:** no SoundAnalysis, Apple Speech, Silero or takbir keyword spotting. Tilawa already tells "recited Quran" from "not Quran", which is the signal that matters.
    - Tilawa already spots takbir, "sami' Allahu liman hamidah" and the taslim internally, but doesn't emit them (§3.3).
    - A small upstream change exposing a `phrase` event is the best path to a later "stop right after the taslim" for 2-rak'ah prayers.

---

## 1. What the prayer sounds like

### 1.1 Loud and silent rak'ahs (verified)

| Prayer | Rak'ahs | Recited aloud | Source |
|---|---|---|---|
| Fajr | 2 | both | al-Nawawi, quoted in [islamqa 224152](https://islamqa.info/en/answers/224152) |
| Dhuhr, Asr | 4 | **none** (silent throughout) | same; [Bukhari 759](https://sunnah.com/bukhari:759) |
| Maghrib | 3 | rak'ahs 1–2; rak'ah 3 silent | same |
| Isha | 4 | rak'ahs 1–2; rak'ahs 3–4 silent | same |
| Jumu'ah | 2 | both | same (al-Nawawi names Jumu'ah) |
| Eid | 2 | both, with extra takbirs (7 + 5; Hanafi 3 + 3) | [Abu Dawud 1151](https://sunnah.com/abudawud:1151), [SeekersGuidance](https://seekersguidance.org/answers/hanafi-fiqh/how-does-one-perform-the-eid-prayer/) |
| Tarawih / Qiyam | pairs, a taslim after each two | all | [Bukhari 2010](https://sunnah.com/bukhari:2010); "night prayer is two by two" is Bukhari 990 **[Unverified]** |

**The schools differ in strength, not in pattern.** Loud recitation in these rak'ahs is sunnah for Shafi'is and Hanbalis ([islamqa 26268](https://islamqa.info/en/26268)) and wajib for Hanafis ([Darul Iftaa Birmingham](https://islamqa.org/hanafi/daruliftaa-birmingham/19935/loud-and-silent-recitation/)). The pattern is the same everywhere.

**In the silent rak'ahs** the imam recites al-Fatiha only ([Bukhari 776](https://sunnah.com/bukhari:776), chapter "To recite only Al-Fatiha in the last two rak'ahs").

**What Saff should do for Dhuhr and Asr: nothing special.**
- The rule never arms, because there are no recited rak'ahs.
- The Prophet sometimes let a verse be heard in Dhuhr/Asr ("at times the verses were audible", [Bukhari 759](https://sunnah.com/bukhari:759)), so an occasional audible ayah is legitimate. Keep recording and let the summary show it.
- When a prayer starts that the clock names Dhuhr/Asr, the listening screen *could* say "Dhuhr and Asr are recited silently, so Saff may hear little". This is a UX choice, not a rule.

### 1.2 The sequence after the second recited rak'ah

In order, for a 3- or 4-rak'ah prayer:

1. **The end of the surah**, then "Allahu akbar" for ruku'. This takbir is audible.
2. **Ruku'** (silent), then **"sami' Allahu liman hamidah"** (audible).
3. **The standing after ruku'**, then a takbir, then **sujud**, then a takbir, the **sitting**, a takbir, the **second sujud**, and a takbir. All the takbirs are audible; the positions are silent.
4. **The middle tashahhud**, a short silent sitting ([Bukhari 828](https://sunnah.com/bukhari:828), Abu Humayd).
   - "As if on hot stones" comes from [Abu Dawud 995](https://sunnah.com/abudawud:995) / [Tirmidhi 366](https://sunnah.com/tirmidhi:366). The chain is weak (Abu 'Ubaydah didn't hear from Ibn Mas'ud).
   - The practice of keeping it short is still well established ([commentary](https://en.tohed.com/hadith/abu-dawud/995)).
5. **A takbir to stand for rak'ah 3**, then a **long silent standing** (Fatiha read silently), then ruku' and the rest, as above.
6. **The final tashahhud**, which is longer: tashahhud, salawat, du'a. Then the **taslim**, which is audible.

That the imam voices the takbirs, the tasmi' and the taslim is universal practice, but no single URL states it **[Unverified as cited]**.

**Durations.** No source gives seconds.
- Al-Bara' reports ruku', the standing after it, sujud and the sitting between were "nearly equal", the qiyam excepted ([Bukhari 792](https://sunnah.com/bukhari:792), [Muslim 471](https://sunnah.com/muslim:471)).
- Anas describes the standing after ruku' as so long "we would say he has forgotten" ([Bukhari 821](https://sunnah.com/bukhari:821)).
- The first rak'ah is longer than the second ([Bukhari 779](https://sunnah.com/bukhari:779)).

So durations vary a lot by imam, and they have to be measured (§2).

**The audible cue that the loud part is over.**
- **The signal:** the second recited rak'ah's surah ends, then there is **no Quran recitation** for longer than any rak'ah transition, even though takbirs keep sounding.
- **Takbirs don't mark the end:** they carry on in the silent rak'ahs too, so neither energy nor a count of takbirs alone says "loud part over".
- **The best signal:** the absence of *recited Quran*, which is exactly what tilawa measures.

### 1.3 Cases that could fool a stop rule

| Case | What happens | Effect on the rule (§5) |
|---|---|---|
| **Sujud al-tilawah** | The imam prostrates mid-recitation, then stands and continues ([Bukhari 766](https://sunnah.com/bukhari:766), Abu Hurairah in Isha with al-Inshiqaq) | A gap of a few tens of seconds inside the recitation. It is under T, and if it happens in rak'ah 2 it at most delays arming |
| **The imam's pauses (saktat)** | Short pauses before and after the Fatiha ([Tirmidhi 251](https://sunnah.com/tirmidhi:251), grading disputed) | Seconds; harmless |
| **Long recitation, long ruku'/sujud** | The transition between rak'ahs is longer | Matters only before arming (rak'ah 1 to 2). After two recited rak'ahs, a long ruku' is already the "over" phase |
| **Masbuq** (joins late) | Completes the missed rak'ahs alone after the taslim ([Bukhari 635](https://sunnah.com/bukhari:635)) | Saff may hear only one recited rak'ah, so the rule **never arms**. Safe |
| **Qunut** (Witr; qunut nazilah in any prayer, said aloud after the tasmi', [Abu Dawud 1443](https://sunnah.com/abudawud:1443)) | Audible du'a, not Quran | Not "recitation", so it doesn't reset the clock. It comes after the recitation anyway, so stopping during it loses nothing |
| **Tarawih / Qiyam** | A loud rak'ah 3 follows the taslim of rak'ah 2, often within 1–3 min | **Must not stop.** Excluded by name, and on Ramadan nights (§1.4) |
| **Isha then Tarawih on one Start** | Same as above, but the prayer is named "Isha" | Excluded by the Ramadan-night check |
| **Jumu'ah started at the khutbah** | The khutbah quotes ayahs without a Fatiha | Quotes don't count as a recited rak'ah (no Fatiha before them), so they can't arm the rule |
| **Eid** | Two loud rak'ahs, then a khutbah | Stopping after rak'ah 2 is *good*: the khutbah isn't wanted. Excluded anyway in v1 to keep exclusions simple; revisit |
| **Mislabeled prayer** | E.g. Tarawih left with the default name "Isha" | The Ramadan-night check is the guard. Outside Ramadan, a Qiyam at Isha time could still be cut short (residual risk; "Resume" in the app) |

### 1.4 How Saff knows which prayer it is

`prayerName` (`app/src/surahs.ts`) uses fixed local hours:
- Maghrib 17:30–19:30;
- Isha from 19:30;
- Qiyam before 04:00;
- Jumu'ah on Friday 12:00–15:00.

The real times follow the sun. On a winter evening in Texas, sunset (Maghrib) comes before 17:30, so Maghrib is named "Asr" **[Unverified: exact sunset times not checked; the mismatch follows from the hard-coded 17.5 h boundary]**. So:

- **The core rule must not depend on Maghrib vs Isha vs Fajr vs Jumu'ah.** It doesn't need to, as §1.2 shows: after the second recited rak'ah, nothing more is recited in any of them.
- **The name is used only to turn the rule off:**
  - when the user picked Tarawih, Qiyam or Eid (renaming is possible after the prayer, which is too late, so the listening screen would need a way to set it before or during);
  - when the clock name is Qiyam (before 04:00).
- **Ramadan nights:** from the Isha hour until Fajr in Ramadan, turn the rule off.
  - **How to tell Ramadan:** use `Intl.DateTimeFormat` with the `islamic-umalqura` calendar if Hermes on iOS supports it **[Unverified: Hermes Intl calendar support not checked]**, else a small table of Ramadan start dates for the next few years.
  - **Sighting varies by a day or two:** widen the window by 2 days on each side.
- **A later option:** compute real prayer times on device (a prayer-times library plus a coarse location) to name prayers properly. It isn't needed for this feature.

---

## 2. What the ICF recordings show (measured)

**What was run:** `@tilawa/core` 2.4.0, lite tier, Node, 2 threads, 1 s chunks over 16 kHz mono, as in `recognizer.ts`. Loudness used `levelDb` per second and the floor from `summarize.ts`.

**What was measured:** for each lock event, its time and (surah, ayah, word). "New word" means a lock whose (surah, ayah, word) differs from the previous lock.

**Which prayer each recording is, is not known.** Each has two recited rak'ahs (labels in `recordings/icf/labels.txt`). The tails don't settle Fajr vs Maghrib, because they end wherever the recording was stopped.

### 2.1 Where the recitation ends and what is left

| Recording | Length | Last new word (end of recitation) | Tail after it | Share of recording |
|---|---|---|---|---|
| icf-1 (`1:1-7 18:1-7 \| 1:1-7 100:1-11`) | 565 s | 267 s (100:11) | 298 s | 53% |
| icf-2 (`1:1-7 3:189-200`) | 795 s | 608 s (3:200) | 187 s | 24% |
| icf-3 (`1:1-7 20:1-24 \| 1:1-7 87:1-19`) | 574 s | 412 s (87:19) | 162 s | 28% |
| icf-4 (`1:1-7 42:47-53`) | 630 s | 362 s (42:53) | 268 s | 43% |

**Energy alone can't find the end.** The tails are not silent. Above-floor bursts of 1–5 s (takbirs, the tasmi', people moving) come every few seconds. The longest silent gap in any tail was 45 s, and the final 12–22 s are loud (the taslim and what follows).

### 2.2 Gaps without a new word inside the recited part

| Recording | Longest gap without a new word, recited part | Where |
|---|---|---|
| icf-1 | 37 s | 18:7 to the rak'ah 2 Fatiha (the rak'ah transition) |
| icf-2 | 33 s | inside 3:195 (likely far-field misses) |
| icf-3 | 25 s | 20:24, then a stray 112:3 |
| icf-4 | **47 s** | 42:53 to the rak'ah 2 Fatiha (the rak'ah transition) |

**Same-word re-locks after the recitation ended:** 35 s (icf-1), 52 s (icf-2), 27 s (icf-3) and **91 s** (icf-4). For example, icf-4 locked 42:53 word 15 at 361.6 s and again at 452.9 s with nothing recited in between.

A rule keyed on "time since any lock" would be pushed back by up to 91 s, and the summary's last `endSec` is late by the same amount. Ignoring re-locks of the same word fixes both.

**Stop point with "two recited rak'ahs + T s without a new word", and what it would have cut:**

| T | icf-1 | icf-2 | icf-3 | icf-4 |
|---|---|---|---|---|
| 60 s | 42% | 16% | 18% | 33% |
| **90 s** | **37%** | **12%** | **13%** | **28%** |
| 120 s | 31% | 8% | 7% | 24% |

In all four, every new-word lock came before the stop point, so the summary would be unchanged. The one difference: the last segment's `endSec` would no longer carry the late re-lock.

For a real Isha, the saving is larger. Two silent rak'ahs plus the final tashahhud remain, a few minutes by any reckoning **[Unverified: no recorded Isha/Maghrib with known labels yet]**.

### 2.3 What a silent second costs the model

Per 1 s `pushAudio`, on an Apple Silicon Mac, tilawa took about 16 ms for a quiet second and about 23 ms for a voiced one, in all four recordings. So **silence costs about 70% of speech**.

**Why:** `pushAudio` runs the full model on every chunk. Tilawa's energy VAD exists, but only `listen()` uses it, and it is off by default ([TW/docs/api.md](https://github.com/yazinsai/tilawa/blob/19bda188ddc7f0e4c54825e969855a7005e1f463/docs/api.md#microphoneoptions-and-microphone-web)). The `Vad` class isn't exported from `@tilawa/core` either ([TW/packages/sdk/src/audio.ts](https://github.com/yazinsai/tilawa/blob/19bda188ddc7f0e4c54825e969855a7005e1f463/packages/sdk/src/audio.ts#L57)).

Gating silence ourselves would compress tilawa's clock and change lock times. That breaks the live plan's "identical results" requirement, so don't.

---

## 3. Detection approaches, ranked

### 3.1 Recommended: a rule over tilawa's locks (needs live analysis for the mic; works in batch today)

**Signals:**
- **New-word locks:** `position` events with `state: "locked"`, whose (surah, ayah, word) differs from the previous lock.
- **Recited rak'ahs:** a rak'ah whose segments include a Fatiha and then a *strong* non-Fatiha segment, using `summarize`'s own rules (3+ ayahs, or 2 ayahs in quick succession).
  - Running `summarize` on the locks so far every few seconds is cheap: a few hundred locks, pure functions.
  - **The Fatiha condition** excludes khutbah quotes and anything heard before the prayer.
  - **The strong-surah condition** stops a lone stray from counting.

**Reliability:** high, because it keys on the one thing Saff cares about, recited Quran.

**Effort:** small, a pure function plus wiring (§6).

**Its one blind spot:** a third loud rak'ah after a taslim (Tarawih/Qiyam), which only the exclusions in §1.4 cover.

### 3.2 Energy / VAD: useful only as a secondary guard

**Saff's per-second `levels`:** already there, and free. As §2.1 shows, the silent rak'ahs aren't quiet: takbirs and the room keep tripping any threshold. So energy can't confirm "loud part over"; tilawa's locks are the better signal.

**Tilawa's `Vad`** (energy, adaptive floor, 12 dB margin): the same limits, and not exported (§2.3).

**WebRTC VAD:** MIT ([py-webrtcvad](https://github.com/wiseman/py-webrtcvad)). **Silero VAD:** MIT, ONNX about 1.25–2.2 MB, under 1 ms per 30 ms chunk on one thread ([README](https://github.com/snakers4/silero-vad), [performance wiki](https://github.com/snakers4/silero-vad/wiki/Performance-Metrics)).
- Both tell speech from non-speech. Neither tells Quran from a takbir or a cough, so they don't answer the question.
- Useful only to *pause the model* on silence, and that breaks identical results (§2.3).

**Apple SoundAnalysis** (`SNClassifySoundRequest`, `.version1`, iOS 15+): "over 300 categories" incl. speech and singing, on-device ([WWDC21 10036](https://developer.apple.com/videos/play/wwdc2021/10036/)).
- The label list isn't published; `knownClassifications` has to be printed on a device ([docs](https://developer.apple.com/tutorials/data/documentation/soundanalysis/snclassifysoundrequest/knownclassifications.json)).
- No energy figures were found.
- It would need a native module.
- It can't tell recitation from a takbir either. Skip.

### 3.3 Takbir and taslim spotting: the best *later* addition

**Tilawa already detects these phrases phonetically.**
- Its bundled `phrases-v1` holds isti'adha, **takbir**, **tasmi'**, tahmid, the ruku'/sujud tasbih, **taslim** and amin ([TW/docs/api.md](https://github.com/yazinsai/tilawa/blob/19bda188ddc7f0e4c54825e969855a7005e1f463/docs/api.md#tilawaoptions-all-platforms), `phrases` option).
- The tracker matches them and, for example, sets `fatihaNext` after a takbir ([TW/packages/core/src/tracker.ts#L1869](https://github.com/yazinsai/tilawa/blob/19bda188ddc7f0e4c54825e969855a7005e1f463/packages/core/src/tracker.ts#L1869)).
- **But it emits no event for them.** The public event types are only `position`, `checker` and `capabilities`.
- **The path:** a small upstream PR, or a local `patch-package`, adding a `phrase` event (name, timeMs).

**What that would enable:**
- **2-rak'ah prayers** (Fajr, Jumu'ah, Eid): stop right after the taslim.
- **Tarawih:** a reliable sign that a new pair is coming (a taslim, then a takbir, then a Fatiha).
- **Takbir counting** as a cross-check.

**Unknown:** how well these short phrases are caught far-field. Our own FastConformer caught only 0–4 takbirs per far-field prayer (see [`takbir-widget-and-hackathon-plan-2026-12-10.md`](takbir-widget-and-hackathon-plan-2026-12-10.md) §3.3). Measure before relying on it.

**A custom takbir keyword spotter isn't worth it now.**
- No open takbir model exists.
- Feasibility references: TFLite Micro's micro_speech is a model under 20 kB for 2 keywords ([README](https://github.com/tensorflow/tflite-micro/blob/main/tensorflow/lite/micro/examples/micro_speech/README.md)); there is an Arabic Speech Commands dataset under CC BY 4.0 ([Zenodo](https://zenodo.org/records/4662481)). We'd still need far-field takbir training data.
- Apple's own low-power trigger runs on the Always On Processor ([Hey Siri](https://machinelearning.apple.com/research/hey-siri)). No public API exposes it, so a third-party keyword spotter runs on the main CPU anyway.

### 3.4 Apple Speech framework: not suitable

**SFSpeechRecognizer:**
- **Arabic on-device is undocumented:** Apple publishes no list of on-device locales, so it has to be checked on a device ([`supportsOnDeviceRecognition`](https://developer.apple.com/tutorials/data/documentation/speech/sfspeechrecognizer/supportsondevicerecognition.json)).
- **Time limits:** the class doc says to plan for a one-minute limit per task ([SFSpeechRecognizer](https://developer.apple.com/tutorials/data/documentation/speech/sfspeechrecognizer.json)). WWDC19 says that limit doesn't apply on-device ([WWDC19 256](https://developer.apple.com/videos/play/wwdc2019/256/)).
- **No keyword spotting:** `contextualStrings` only biases the recognizer ([docs](https://developer.apple.com/tutorials/data/documentation/speech/sfspeechrecognitionrequest/contextualstrings.json)).

**iOS 26 SpeechTranscriber:** locales come from `supportedLocales` at runtime ([docs](https://developer.apple.com/tutorials/data/documentation/speech/speechtranscriber/supportedlocales.json)). Developers report Arabic listed but failing with "asset not found" ([forum, secondary](https://developer.apple.com/forums/thread/797835)).

**Verdict:** this would be a second always-on recognizer, uncertain for Arabic. Skip.

---

## 4. Battery: what stopping early really saves

**What Apple says.** The Energy Efficiency Guide's rules of thumb ([Fundamental Concepts](https://developer.apple.com/library/archive/documentation/Performance/Conceptual/EnergyGuide-iOS/FundamentalConcepts.html)):
- idle draws about **10x sleep**;
- 1% CPU adds about 10% over idle; **10% CPU doubles it**; 100% is about 10x;
- "iOS devices rely on sleep for great battery life".

An app in a declared background mode isn't suspended while it does that work ([Work Less in the Background](https://developer.apple.com/library/archive/documentation/Performance/Conceptual/EnergyGuide-iOS/WorkLessInTheBackground.html)).

**So recording keeps the phone awake.** Apple publishes no figure for what the mic and audio session cost on their own **[not found]**. The only measurements are old and secondary: about 4–8% of battery per 70–90 min of Voice Memos on an iPhone 3G/3GS ([Apple Community](https://discussions.apple.com/thread/2170508)).

**Saff today** records for the whole prayer (awake, CPU near idle), then analyzes in one burst of 52–116 s at 2 threads.

**With live analysis**, about 9% of one core runs for the whole prayer (real-time factor 0.09, `PLAN-live-analysis.md`). By Apple's rule of thumb, that is about double the idle power for the whole prayer.

| Option | Saves | Doesn't save |
|---|---|---|
| (a) **Stop the mic early** (live) | Awake time **and** analysis CPU for the tail. The orange indicator goes off ([Apple](https://support.apple.com/108331)) | Nothing; it's the full saving |
| (b) **Trim the tail before batch analysis** | The analysis burst for the tail (12–37% on ICF, more for Isha); results come sooner | The awake/recording time for the tail |
| (c) Keep the mic, pause analysis | Analysis CPU only | Awake time, and Tarawih still needs the mic. Only useful as the cautious mode |

**What this means in practice:**
- **The minutes are small:** a few minutes of an awake phone per prayer.
- **The forgotten tap is the big case.** A user who forgets "Prayer finished" today records until they remember, perhaps an hour of an awake phone and an hour of audio to analyze. The same rule ends that.
- **Recommendation:** treat the battery gain as real but modest, and measure it on device with MetricKit or Xcode's energy gauge. Don't promise a number.

---

## 5. Risks and fail-safes

**Fail toward listening.** Each condition below must hold before Saff stops; if any fails, it keeps recording exactly as today.
1. **Two recited rak'ahs were seen** (Fatiha, then a strong non-Fatiha segment, each). Covers latecomers who caught one, Dhuhr/Asr, missed recognition, and khutbah quotes.
2. **No new word for T = 90 s since the last one, ignoring same-word re-locks.** Covers sujud al-tilawah, pauses, and a long ruku' in rak'ah 2.
3. **Not excluded:** the name isn't Tarawih, Qiyam or Eid, and it isn't a Ramadan night from the Isha hour until Fajr. Covers the third loud rak'ah after a taslim.
4. **Live analysis is healthy** (not `failed`, not behind by more than about 10 s). If live fell behind, "90 s without a word" might just be audio it hasn't read yet.
5. **The user setting** "Stop listening after the recited rak'ahs" is on (default on).

**What "stop" does:**
- Call the same path as the "Prayer finished" tap: `recorder.stop()`, then deactivate the session.
  - Stop the recorder *before* deactivating; deactivating with a running recorder returns `isBusy` ([setActive](https://developer.apple.com/tutorials/data/documentation/avfaudio/avaudiosession/setactive(_:options:).json)).
  - Then `finishRecording`, then `live.finish`.
- So the result is ready while the user is still in the last rak'ahs.
- Record `autoStopped: true` and the stop time on the prayer, so the result page can say "Saff stopped listening at 6:02, after the recited rak'ahs".

**What it must not do:**
- **No haptic, no sound**: the user is praying.
- **If posting a notification:** it must be passive (no sound or vibration). Posting from the background is supported ([scheduling locally](https://developer.apple.com/tutorials/data/documentation/usernotifications/scheduling-a-notification-locally-from-your-app.json)).
- Saff has no notification code yet. Adding it means `expo-notifications` and a permission prompt. **This is optional for v1:** the result is simply there when the user opens the app.

**Resume:**
- **Not from the lock screen.** Once the session is off, a backgrounded app generally can't start recording again (`cannotStartRecording` / `cannotInterruptOthers`, [docs](https://developer.apple.com/tutorials/data/documentation/coreaudiotypes/avaudiosession/errorcode/cannotinterruptothers.json); developer reports of `'!rec'` since iOS 13, [forum, secondary](https://developer.apple.com/forums/thread/120038)).
- **In the app:** the auto-stopped prayer gets a "That wasn't the end, keep listening" button that starts a new recording. Merging it into the same prayer can wait.

**Residual risk:** a mislabeled Qiyam outside Ramadan, or an imam who pauses more than 90 s in the middle of rak'ah 2. Both lose recitation.
- The setting and the "stopped at" note make it visible.
- Tune T on real recordings, and prefer a later stop to an early one.

---

## 6. Recommended design for Saff

### Phase 1: the detector, used in batch (fallback and test bed)

Add `app/src/endOfRecitation.ts`, a pure function with no I/O, unit-tested like `summarize.ts`:

```ts
export const STOP_AFTER_SILENT_SEC = 90;     // tune on recordings; never below ~2x the longest in-recitation gap
export const MIN_RECITED_RAKAHS = 2;

export interface StopContext { name?: string; startedAt: Date; ramadanNight: boolean }

/** The time (s) at which nothing more will be recited, or null if it can't be known yet. */
export function recitationOverAt(locks: LockWithWord[], nowSec: number, ctx: StopContext): number | null
// - drops same-word re-locks (needs `word` on Lock: add it in recognizer.ts, e.g. Lock.word?: number)
// - null if excluded (Tarawih/Qiyam/Eid name, clock says Qiyam, ramadanNight)
// - null unless summarize(locks).rakahs has >= 2 rak'ahs with a Fatiha segment and a strong non-Fatiha segment
// - else lastNewWordSec + T if nowSec >= that, else null
```

In `recognizeFile`:
- **During the loop:** every 5 s of audio, call it. Once it returns a time, stop reading the file, `session.end()`, and summarize.
- **The gain:** analysis time drops by the tail share (§2.2).
- **The summary:** identical except for the last `endSec` (re-locks gone). Saving `levels` and `stoppedAtSec` with the result helps later re-summaries.

### Phase 2: stop the mic (adopt into PLAN-live-analysis.md)

See the addendum below.

### Phase 3 (optional): phrase events from tilawa

Upstream a `phrase` event, then:
- stop right after the taslim in Fajr, Jumu'ah and Eid;
- use "taslim, then takbir, then Fatiha" to recognize Tarawih pairs, which would let the Ramadan exclusion relax.

### Testing with the ICF recordings

The recordings live in `recordings/icf/` (gitignored), with labels in `recordings/icf/labels.txt`. Tests that need them skip when the files are absent.

1. **Unit tests** (`app/test/endOfRecitation.test.ts`, no audio):
   - lock lists hand-made from the measured timelines in §2: the icf-4 91 s re-lock must not delay the stop;
   - a masbuq case (rak'ah 2 only) never stops;
   - names Tarawih and Qiyam, and a Ramadan night, never stop;
   - a 45 s rak'ah transition with only one recited rak'ah doesn't stop;
   - a sujud al-tilawah gap of 40 s inside rak'ah 2 doesn't stop.
2. **Node replay** (like `server/`, `@tilawa/core/node`, lite, 1 s chunks):
   - For each ICF file, record the lock stream once and cache it as JSON.
   - Replay it through `recitationOverAt` second by second. Assert that the stop fires after the last label ayah's final word, that `summarize(locks before stop)` equals the label for every rak'ah, and log the stop time and the share cut (expect about 357, 698, 502 and 452 s at T = 90).
3. **A Tarawih simulation:** concatenate icf-3 and icf-1 with 120 s of room tone from an icf tail in between (ffmpeg).
   - Named "Tarawih": must not stop.
   - Named "Isha" outside Ramadan: it *will* stop after the first pair. This documents the residual risk.
4. **Masbuq simulation:** cut icf-3 to start at the rak'ah 2 Fatiha (about 300 s). The rule must never fire.
5. **New labelled recordings:** record a real Maghrib and a real Isha (and a Dhuhr) at ICF. These give the first measured silent-rak'ah tails, and are the data T should be tuned on. Prefer the largest T that still stops inside the first silent rak'ah.
6. **On device:** play icf-3 from the Mac speakers with the screen locked.
   - Check that the orange dot goes away about 90 s after 87:19, and that the result shows without a tap.
   - Compare battery and energy over a few 15-minute runs with and without auto-stop.

---

## Addendum proposed for `docs/PLAN-live-analysis.md`

*(Proposed text for that plan; the plan itself is not edited here.)*

### 7. Stop listening when the recited rak'ahs are over

**Goal.** In Fajr, Maghrib, Isha and Jumu'ah, nothing is recited aloud after the second rak'ah's recitation. Stop the recorder at that point to save battery and finish sooner. Keep listening whenever that can't be known.

**Detector.** `recitationOverAt(locks, nowSec, ctx)` in `app/src/endOfRecitation.ts` (see `docs/research/silent-rakahs-stop-early-2026-12-11.md` §6). It returns a time once all of these hold:
- at least 2 recited rak'ahs (a Fatiha plus a strong non-Fatiha segment, by `summarize`);
- 90 s with no *new* word (same-word re-locks ignored);
- the prayer isn't excluded (named Tarawih, Qiyam or Eid; the clock says Qiyam; or a Ramadan night from the Isha hour until Fajr).

Locks must carry `word` for the re-lock check.

**Wiring:**
- After each `poll()` that fed audio, if `live.healthy && !live.behind(10 s) && settings.autoStop`, call `recitationOverAt(live.locks, live.secondsFed, ctx)`.
- On a non-null result, call `stop({ auto: true })`. This is the same path as the "Prayer finished" tap.
  - Stop the recorder, then deactivate the audio session.
  - Then `finishRecording` and `live.finish`.
  - Save `autoStoppedAtSec`.
  - **No haptic.**
- If live analysis isn't healthy, never auto-stop. The batch path applies the same detector to trim analysis (phase 1).

**UX:**
- The result page says "Saff stopped listening at m:ss, after the recited rak'ahs" with a "Keep listening" button that starts a new recording.
- A passive local notification is optional; it needs `expo-notifications` and a permission prompt.
- Add a setting "Stop listening after the recited rak'ahs", on by default.

**Tests:**
- unit tests for the detector (re-locks, masbuq, exclusions, gaps);
- a Node replay over `recordings/icf/*` asserting the summary is unchanged and logging the stop times;
- a concatenated "Tarawih" file that must not stop when named Tarawih;
- on device, screen locked: the mic stops about 90 s after the last ayah, and the result is ready without a tap.

**Done when:**
- on ICF replays, the stop happens after the last labelled word and the summaries match `labels.txt`;
- on device, the mic indicator goes off by itself in a recited prayer and never in a Tarawih-named one;
- every failure leaves Saff recording until the user taps, as today.
