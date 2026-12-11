# Plan: analyze the prayer while it is being recorded

Status: **built** (11 Dec 2026): section 6 phase A, sections 1-3, section 6 phase B. First real-prayer test
passed (Jumu'ah, 11 Dec; see "Results" at the end). For a new Claude session: read this file,
`README.md`, and `app/src/recognizer.ts`, `app/src/prayers.tsx`, `app/src/wav.ts`, `app/src/store.ts` before
changing anything.

## Goal

Today the whole recording is analyzed after the user taps **Prayer finished**: a 9½-minute prayer takes
about 52 s on an iPhone 16 Pro Max, and the 15-minute Friday Fajr on 11 Dec took 116 s. Instead, feed the audio
to tilawa *while the prayer is going on*, so that when the user taps Prayer finished only the last few seconds
are left, and the results appear in about 1-3 s. Then, in Maghrib, Isha and other prayers with two recited
rak'ahs, stop listening by itself once the recited rak'ahs are over (section 6), so the silent rak'ahs cost no
battery.

Requirements:

- Results must be **identical** to analyzing the finished file. The summary depends on the exact sequence of
  locks, so live analysis must push exactly the same 1 s chunks the batch path pushes.
- Whenever live analysis can't be trusted (it failed, fell behind, the app was closed, another analysis held
  the recognizer), fall back to today's batch path. That path stays as it is.
- Nothing leaves the phone, and the audio is still deleted after analysis.

## Why it is feasible

- Recording is already 16 kHz mono 16-bit **WAV** (`RECORDING` in `app/src/prayers.tsx`), written to a file
  in Documents while recording (`Prayer.tempUri`). WAV is readable while it grows: recovering interrupted
  prayers already depends on this (`repairWav` in `app/src/store.ts`). AAC/m4a would not work.
- Recognition is about 11x faster than real time on device (574 s in 52 s), so keeping up live uses roughly
  10% of one core's time.
- `warmUp()` already loads the model when recording starts (`prayers.tsx` `start()`), so the session can start
  right away.
- The app keeps running in the background while recording (`allowsBackgroundRecording`, audio background mode),
  so JS timers keep firing with the screen locked. **Verify this on device** (step 6).

## Design

### 1. Split `recognizeFile` into a reusable incremental analyzer (`app/src/recognizer.ts`)

Extract the body of `recognizeFile` into a class, for example `Analysis`:

```ts
class Analysis {
  // Created with a tilawa instance; starts the session and subscribes to "locked" position events.
  constructor(tilawa, sampleRate, channels)
  locks: Lock[]; levels: number[]; bytesFed: number
  feed(bytes: Uint8Array): Promise<void>  // whole 1 s chunks only: pcm16ToMono, levelDb, pushAudio
  finish(lastBytes: Uint8Array): Promise<Recognition>  // pushes the final partial chunk, end(), summarize
  dispose(): void
}
```

`recognizeFile` becomes: open the file, parse the header, `new Analysis`, feed 1 s chunks in a loop (with the
existing `yieldToUi` and progress), then `finish`. Its behaviour must not change: the existing
`test/summarize.test.ts` and an on-device run of a known recording must give the same result.

Chunking rule (the key to identical results): the batch loop pushes `chunkBytes = sampleRate * 2 * channels`
bytes at a time, and only the last chunk may be shorter. The live path must do the same: only ever feed whole
1 s chunks while recording, and the shorter remainder once, in `finish`.

### 2. Live analysis while recording (`app/src/recognizer.ts`)

```ts
export function startLiveAnalysis(uri: string): LiveAnalysis
interface LiveAnalysis {
  poll(): Promise<void>   // reads newly written whole seconds from the growing file and feeds them
  finish(): Promise<Recognition>  // after the recorder stops: reads to EOF, feeds the remainder, summarizes
  cancel(): void
  readonly failed: boolean
}
```

- **Header:** while recording, the WAV header's data size is a placeholder. Parse the header once, when the file
  has at least 4-16 KB (iOS writes a FLLR padding chunk first; `parseWavHeader` already walks chunks), and keep
  only `dataStart`, `sampleRate`, `channels`. Always use the **file's current length**, never the header's data
  size, to know how much audio exists. `parseWavHeader` already falls back to the file length when the size is
  0 or too big; check what iOS really writes there while recording (log it once).
- **Poll:** every ~5 s, `size = file.size`; `available = size - dataStart - bytesFed`; feed
  `floor(available / chunkBytes)` whole chunks from offset `dataStart + bytesFed`. Open the file per poll with
  `file.open()` and close it after: don't hold a handle the recorder is writing to.
- **Stay a little behind:** don't read the last ~0.5 s before EOF while recording, in case the recorder's last
  buffer is only partly flushed. Whole-second chunks with a 1 s margin are simplest.
- **Finish:** after `recorder.stop()` (iOS finalizes the header) the file may have moved (`finishRecording` moves
  `tempUri` into `Documents/prayers/<id>.wav`). So `finish(uriAfterMove)` takes the new path, re-parses the header
  (now with the real data size), checks `dataStart` is unchanged, and feeds from `bytesFed` to the end.
  If `dataStart` changed or anything doesn't line up, mark it failed and use the batch path.
- **Queue:** `recognizeFile` runs jobs one at a time (`queue`). Live analysis must hold that queue for the whole
  prayer, or simply not start if a batch job is running (for example the launch-time backlog). Simplest: on
  start, if a batch job is running, skip live analysis for this prayer (it falls back to batch at the end). If
  the user starts a prayer while the backlog is still running, the backlog waits until this prayer is done.
- **Errors:** any exception inside `poll` sets `failed = true`, disposes the session, and stops polling.
  Never surface live errors to the user; the batch path handles it.

### 3. Wire it into recording (`app/src/prayers.tsx`)

- `start()`: after `beginRecording(...)`, call `live.current = startLiveAnalysis(recorder.uri)` and start a
  `setInterval(() => live.current?.poll(), 5000)`. Guard against overlapping polls (skip if one is in flight).
- `stop()`: clear the interval; after `finishRecording` (file moved), if `live.current` is healthy:
  `update({...p, status: "analyzing"})`, `result = await live.current.finish(audioFile(p).uri)`, then the same
  success path as `analyze()` (status "done", delete the audio, haptic). If live failed or `finish` throws,
  call the existing `analyze(p)`.
- Interrupted prayers (app killed while recording) don't have a live session after relaunch:
  `recoverInterrupted` and the launch backlog still analyze them in batch, unchanged.
- Progress on the prayer page: while finishing live, `progress[p.id]` can go straight to ~0.98, then 1.

### 4. Decided: no "heard so far" display

Rahat decided (2026-12-11) not to show the current surah or ayah on the listening screen: it would distract
during prayer. Do not build it; the listening screen stays as it is.

### 5. Save loudness levels with the result (small, related)

`Recognition` keeps `ayahs` but not `levels`, so improved summary rules can't be re-applied to old prayers
without the audio. Consider storing `levels` (one number per second, about 900 numbers for 15 min) in the
result, so a later app version can re-summarize old prayers. Not required for live analysis.

### 6. Stop listening after the recited rak'ahs (Maghrib, Isha, and other 2-loud-rak'ah prayers)

Decided by Rahat (2026-12-11): this is the goal of the live analysis for 3- and 4-rak'ah prayers. Once the two
recited rak'ahs are over, stop the mic, so the silent rak'ahs are never recorded or analyzed. Research, measurements
and sources: `docs/research/silent-rakahs-stop-early-2026-12-11.md` (read §2, §5 and §6 before building).

**Already in the app (2026-12-11, commit 300c770), so don't rebuild them:**
- Dhuhr and Asr (silent throughout): Saff asks before listening (`confirmAudiblePrayer` in `app/src/prayerActions.ts`).
- A 30-minute cap (`MAX_LISTEN_MIN` in `app/src/surahs.ts`), enforced in `listening.tsx` and in `prayers.tsx`.
- Guidance to start right before the takbir, and on long nights to start a new one before each set of rak'ahs.

**Detector (pure, unit-tested): `app/src/endOfRecitation.ts`**

```ts
export const STOP_AFTER_SILENT_SEC = 90; // tune on recordings; never below ~2x the longest in-recitation gap (47 s on ICF)
export const MIN_RECITED_RAKAHS = 2;
export interface StopContext { name?: string; startedAt: Date; ramadanNight: boolean }
/** The time (s) at which nothing more will be recited, or null if that can't be known yet. */
export function recitationOverAt(locks: Lock[], nowSec: number, ctx: StopContext): number | null
```

It returns a time only when all of these hold:
- at least 2 recited rak'ahs: each a Fatiha segment plus a strong non-Fatiha segment, by `summarize`'s rules;
- `STOP_AFTER_SILENT_SEC` with no *new* word. Ignore re-locks of the same word: tilawa re-emits the last word
  27–91 s after the imam stops, in all 4 ICF recordings. This needs `word` on `Lock` (add it in `recognizer.ts`);
- the prayer isn't excluded: named Tarawih, Qiyam or Eid; or the clock says Qiyam; or a Ramadan night from the
  Isha hour until Fajr (Isha runs into Tarawih). Witr's third rak'ah is recited aloud, which is another reason for
  the night exclusions. The 30-minute cap still bounds excluded prayers.

**Phase A: use it in today's batch analysis first** (cheap, and tests the rule on real prayers before it controls
the mic). In `recognizeFile`, call the detector every 5 s of audio. Once it returns a time, stop feeding, end the
session and summarize. Analysis gets shorter by the silent tail (12–37% on the ICF recordings), and the summary is
unchanged except that the last `endSec` no longer includes re-locks. Save `stoppedAtSec` with the result.

**Phase B: stop the mic, with live analysis.**
- After each `poll()` that fed audio, if the live analysis is healthy, not behind by more than 10 s, and the
  setting is on, call `recitationOverAt(live.locks, live.secondsFed, ctx)`.
- On a result, call `stop({ auto: true })`: the same path as tapping Prayer finished (stop the recorder, deactivate
  the audio session, `finishRecording`, `live.finish`). Save `autoStoppedAtSec`. **No haptic or sound**: the user is
  still praying.
- If live analysis isn't healthy, never auto-stop. Every failure leaves Saff recording until the tap or the cap.

**UX**
- The prayer page says "Saff stopped listening at m:ss, after the recited rak'ahs".
- A setting "Stop listening after the recited rak'ahs", on by default.
- A local notification is optional (needs `expo-notifications` and a permission prompt). Ask Rahat first.

**Later (optional):** tilawa already recognizes takbir, "sami' Allahu liman hamidah" and the taslim internally but
doesn't report them. An upstream `phrase` event would allow stopping right after the taslim in Fajr, Jumu'ah and
each Tarawih set.

**Tests**
1. Unit (`app/test/endOfRecitation.test.ts`, no audio): the 91 s re-lock doesn't delay the stop; a latecomer who
   hears only rak'ah 2 never stops; Tarawih, Qiyam and Ramadan nights never stop; a 45 s gap between rak'ahs with one
   recited rak'ah doesn't stop; a 40 s sajdah of recitation inside rak'ah 2 doesn't stop.
2. Node replay over `recordings/icf/*` (gitignored; skip when absent): cache each lock stream as JSON, replay it
   second by second, assert the stop comes after the last labelled word and `summarize` still matches
   `labels.txt`. Log the stop times (expected about 357, 698, 502 and 452 s at 90 s).
3. A fake Tarawih (icf-3 + 120 s of room tone + icf-1, with ffmpeg): named Tarawih it must not stop.
4. A latecomer (icf-3 cut to start at the rak'ah 2 Fatiha, about 300 s): it must never stop.
5. New labelled recordings of a real Maghrib and Isha: the first measured silent tails, to tune the 90 s.
6. Device, screen locked, icf-3 played from the Mac: the orange mic dot goes off about 90 s after 87:19 and the
   result is ready without a tap. Compare battery over a few 15-minute runs with and without auto-stop.

## Testing

1. **Unit test (Node, `app/test`)**: make `Analysis` independent of expo-file-system (it takes bytes), so it
   can be tested with a fake session. Test: feeding a recording in whole-second chunks across many `poll`
   calls (random numbers of chunks per poll) produces exactly the same `pushAudio` calls as one batch pass.
2. **Node equivalence with the real model**: like the accuracy checks (see `docs/model-gate-2026-12-10.md`; the
   ICF recordings are in `recordings/icf/`, labels in `recordings/icf/labels.txt`, not committed). Run tilawa
   lite (`@tilawa/core/node`, as in `server/`) over each recording twice, once in one pass and once
   simulating a growing file (write the WAV progressively to a temp file while a poller reads it), and assert
   the locks are identical.
3. **Simulator**: start a prayer and play a recitation; check the console logs (`[saff]`) show polls keeping up
   and the time from Prayer finished to results.
4. **Device** (the important one), Rahat's iPhone 16 Pro Max. Build and install with the device commands in
   `docs/PLAN-on-device.md`, signing only with team WQML2ZS3F2 (never Yabai Labs).
   - Play `icf-3` (574 s) from the Mac speakers next to the phone, with the **screen locked** for most of it.
     Expect results 1-3 s after Prayer finished (today: ~52 s), and the same summary as before:
     `1:1-7 20:1-24 | 1:1-7 87:1-19`.
   - Check battery drain and heat over a 15-20 minute recording compared with recording alone.
   - Kill the app mid-recording, relaunch: the prayer must still be recovered and analyzed in batch.
   - Start a prayer while an old one is still being analyzed: no crash, and a correct result.
   - Very long prayer (Tarawih, 1-2 hours): memory stays flat (locks and levels only, no audio kept in memory).

## Risks and open questions

- **Background execution**: if iOS throttles or pauses JS timers with the screen locked despite the audio
  session, live analysis falls behind. That's acceptable: `finish` then has more left to do, but never more than
  today. Measure it.
- **File flushing**: if AVAudioRecorder buffers several seconds before writing, polls just see less audio;
  the 1 s margin and EOF reads in `finish` cover it. Confirm `dataStart` before and after stop is the same.
- **Thermals and battery**: about 10% CPU for the length of the prayer. Probably fine; measure it.
- **Identical results**: if tilawa's output depends on anything other than the chunk sequence (timing,
  threads), the equivalence test in step 2 will show it. If results differ, stop and report rather than
  accepting a different summary.

## Done when

For section 6:
- On the ICF replays, the stop comes after the last labelled word and the summaries match `labels.txt`.
- On device, the mic turns off by itself in a recited prayer and never in a Tarawih-named one.

For the rest:

- Results show within a few seconds of Prayer finished on device, with the screen locked during the prayer.
- The summary for the test recordings is unchanged.
- Every failure path falls back to batch analysis, and the existing tests pass (`cd app && npm test`,
  `npx tsc --noEmit`).
- README and `docs/PLAN-on-device.md` mention the new behaviour and measured timings.

## Results (11 Dec 2026)

**What was built:**
- `app/src/endOfRecitation.ts`: `recitationOverAt`, `isRamadanNight` (Umm al-Qura table 2026-2035, one day of
  sighting slack each side; past the table it counts every night as Ramadan, so Saff keeps listening), tests in
  `app/test/endOfRecitation.test.ts`.
- `app/src/analysis.ts`: `Analysis`, the one chunk feeder for both paths. It reads through a `ByteSource`, so the
  same code runs on the phone and in Node. The detector runs inside it every 5 s of audio, so batch and live stop
  at the same chunk. `recognizeFile` is `analysis.finish(file)` from byte 0; live analysis is `poll()` every 5 s
  while recording, then `finish()` on the moved file. Polls can be interrupted between whole chunks, so `stop()`
  never moves the file during a read.
- `startLiveAnalysis` (`recognizer.ts`) and the wiring in `prayers.tsx`. Phase B: `stop({ auto: true })` when the
  detector fired, live is healthy, and the poll in which it fired started at most 10 s behind (measured then,
  because once the analysis stops feeding, "behind" only grows). No haptic. `Prayer.autoStoppedAtSec`; the prayer
  page shows it; the listening screen moves to the result.
- Setting "Stop listening after the recited rak'ahs" (home screen, on by default, `Documents/settings.json`).
  Off also turns off the batch trim.
- Results now save `levels` (dBFS per second, rounded to 0.1) and `stoppedAtSec`.

**Node, tilawa lite, 2 threads (`server/scripts/icf-replay.ts`, `app/test/icfReplay.test.ts`):**
- Live equals batch: one pass vs. a poller on a growing WAV (header with placeholder sizes, a writer on a timer
  at 25-40x real time, uneven steps), with and without the stop: **identical locks, words, times, levels and stop
  point in all 16 runs.**
- Phase A stop (detector every 5 s): icf-1 360 s (36% of the audio not analyzed), icf-2 700 s (12%),
  icf-3 505 s (12%), icf-4 455 s (28%). Summaries unchanged.
- Replayed second by second: 358, 699, 502 and 452 s; each 90-110 s after the last labelled word, summaries
  match `labels.txt`.
- Fake Tarawih (icf-3 + 120 s room tone + icf-1): named Tarawih, or on a Ramadan night, it never stops. Unnamed on
  a night outside Ramadan it stops at 502 s, after the first pair (the documented residual risk).
- Latecomer (icf-3 from 300 s, the rak'ah 2 Fatiha): never stops.
- Note: icf-4's summary is `1:1-7 42:47-53 | 1:1-7 42:50-53` with or without the stop (lite model, before this
  work too); the ayah coverage matches the labels.

**Simulator:** the header iOS writes while recording: audio at byte 4096 (after the FLLR chunk), and the header's
data size already matched the file length at the first read. A 30-minute recording (Release build, the Mac mic
barely heard the speakers, so no locks) stopped by the cap: 1795 of 1800 s analyzed while recording (354 polls, at
most 16.9 s behind, likely the first poll while the model loaded), **results 1.2 s after the stop**.

**Device, Jumu'ah 11 Dec (iPhone 16 Pro Max, dev build):** the mic stopped by itself after the recited rak'ahs and
the surahs were right. The stop time and results delay were not noted.

**Still to do on device:** auto-stop with the screen locked for a whole prayer, noting the stop time; battery over 15-20 minutes with and without auto-stop; kill mid-recording and
relaunch; start a prayer while an old one is analyzing.
