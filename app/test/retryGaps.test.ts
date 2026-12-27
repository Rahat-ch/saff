import { test } from "node:test";
import assert from "node:assert/strict";
import type { AnalysisResult, ByteSource, SessionLike } from "../src/analysis.ts";
import { findGaps, retryGaps, vote } from "../src/retryGaps.ts";
import { summarize, type Lock } from "../src/summarize.ts";

const l = (surah: number, ayah: number, timeSec: number, word = 1): Lock => ({ surah, ayah, word, timeSec });
const fatiha = (at: number) => [1, 2, 3, 4, 5, 6, 7].map((a) => l(1, a, at + a * 3));
/** Al-Kawthar, three words an ayah, starting at `at`. */
const kawthar = (at: number) => [1, 2, 3].flatMap((a) => [1, 2, 3].map((w) => l(108, a, at + a * 4 + w, w)));

/** A silent 16 kHz mono WAV of `sec` seconds. */
function wav(sec: number): ByteSource {
  const data = sec * 32000;
  const b = Buffer.alloc(44 + data);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + data, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24);
  b.writeUInt32LE(32000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(data, 40);
  return { size: () => b.length, read: async (o, n) => new Uint8Array(b.subarray(o, Math.min(b.length, o + n))) };
}

/** Sessions that emit the given locks (times from the session's start), one script per session, in order. */
function sessions(scripts: Lock[][]) {
  const seconds: number[] = [];
  const start = (): SessionLike => {
    const script = scripts[seconds.length] ?? [];
    const n = seconds.push(0) - 1;
    let emit: (e: never) => void = () => {};
    return {
      subscribe: (f) => ((emit = f as never), () => {}),
      async pushAudio() {
        seconds[n]!++;
      },
      async end() {
        for (const s of script) {
          emit({ type: "position", state: "locked", timeMs: s.timeSec * 1000, observed: [{ word: s }] } as never);
        }
      },
      dispose() {},
    };
  };
  return { start, seconds };
}

const result = (locks: Lock[], sec: number): AnalysisResult => ({ locks, levels: new Array(sec).fill(-30), durationSec: sec });
const shape = (locks: Lock[]) => summarize(locks).rakahs.map((r) => r.segments.map((s) => s.surah));

test("finds the rak'ah whose surah is missing, clear of the next Fatiha", () => {
  const locks = [...fatiha(0), ...fatiha(100), ...kawthar(130)];
  assert.deepEqual(findGaps(summarize(locks), 300), [{ fromSec: 21, toSec: 81 }]);
  const close = [...fatiha(0), ...fatiha(65), ...kawthar(95)];
  assert.deepEqual(findGaps(summarize(close), 300), [{ fromSec: 21, toSec: 48 }]);
});

test("no gap: every surah known, a scrap of a Fatiha, or no room left", () => {
  assert.deepEqual(findGaps(summarize([...fatiha(0), ...kawthar(30)]), 300), []);
  assert.deepEqual(findGaps(summarize([l(1, 5, 10), l(1, 6, 14)]), 300), []);
  assert.deepEqual(findGaps(summarize(fatiha(0)), 25), []);
});

test("vote: two of three tries must agree, on one surah only", () => {
  const k = kawthar(5);
  const other = [1, 2, 3].map((a) => l(112, a, a * 4));
  assert.equal(vote([k, [], []]), null);
  assert.deepEqual(vote([k, [], k]), k);
  assert.equal(vote([k, other, []]), null);
  assert.equal(vote([[...k, ...other.map((o) => ({ ...o, timeSec: o.timeSec + 30 }))], other, k]), null);
});

test("a surah found by two tries fills the gap, at its time in the recording", async () => {
  const locks = [...fatiha(0), ...fatiha(120), ...kawthar(150)];
  const s = sessions([kawthar(15), [], kawthar(5)]);
  const r = await retryGaps(result(locks, 300), s.start, wav(300));
  assert.deepEqual(shape(r.locks), [[1, 108], [1, 108]]);
  assert.equal(r.locks.find((x) => x.surah === 108)!.timeSec, 11 + 15 + 5);
  assert.deepEqual(s.seconds, [70, 65, 60]);
});

test("nothing agreed on, or no gap: the first pass stands", async () => {
  const gap = result(fatiha(0), 100);
  assert.equal(await retryGaps(gap, sessions([kawthar(15), [], []]).start, wav(100)), gap);
  const s = sessions([]);
  const whole = result([...fatiha(0), ...kawthar(30)], 100);
  assert.equal(await retryGaps(whole, s.start, wav(100)), whole);
  assert.equal(s.seconds.length, 0);
});
