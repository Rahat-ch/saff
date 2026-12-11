# Plan: analyze the prayer while it is being recorded

Status: **planned, not started** (written 11 Dec 2026). For a new Claude session: read this file,
`README.md`, and `app/src/recognizer.ts`, `app/src/prayers.tsx`, `app/src/wav.ts`, `app/src/store.ts` before
changing anything.

## Goal

Today the whole recording is analyzed after the user taps **Prayer finished**: a 9½-minute prayer takes
about 52 s on an iPhone 16 Pro Max, and the 15-minute Friday Fajr on 11 Dec took 116 s. Instead, feed the audio
to tilawa *while the prayer is going on*, so that when the user taps Prayer finished only the last few seconds
are left, and the results appear in about 1-3 s.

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

### 4. Optional: show what has been heard so far (listening screen)

`LiveAnalysis` could expose the current surah (`summarize(locks).rakahs`), and `app/src/app/listening.tsx`
could show "Rak'ah 1 · As-Sajdah 14". This is a product decision: it might distract during prayer. **Ask
Rahat before building it.** Off by default.

### 5. Save loudness levels with the result (small, related)

`Recognition` keeps `ayahs` but not `levels`, so improved summary rules can't be re-applied to old prayers
without the audio. Consider storing `levels` (one number per second, about 900 numbers for 15 min) in the
result, so a later app version can re-summarize old prayers. Not required for live analysis.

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

- Results show within a few seconds of Prayer finished on device, with the screen locked during the prayer.
- The summary for the test recordings is unchanged.
- Every failure path falls back to batch analysis, and the existing tests pass (`cd app && npm test`,
  `npx tsc --noEmit`).
- README and `docs/PLAN-on-device.md` mention the new behaviour and measured timings.
