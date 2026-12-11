import { test } from "node:test";
import assert from "node:assert/strict";
import { Analysis, LIVE_MARGIN_SEC, type ByteSource, type SessionLike } from "../src/analysis.ts";
import type { StopContext } from "../src/endOfRecitation.ts";

const RATE = 16000;
const SEC = RATE * 2;

/** A WAV like iOS writes: RIFF, a 4 KB FLLR padding chunk, fmt, then data. `dataSize` 0 is the placeholder. */
function wavHeader(dataSize: number): Uint8Array {
  const fllr = 4044;
  const h = new Uint8Array(12 + 8 + fllr + 8 + 16 + 8);
  const v = new DataView(h.buffer);
  const tag = (o: number, s: string) => [...s].forEach((c, i) => (h[o + i] = c.charCodeAt(0)));
  tag(0, "RIFF");
  v.setUint32(4, dataSize ? h.length - 8 + dataSize : 0, true);
  tag(8, "WAVE");
  tag(12, "FLLR");
  v.setUint32(16, fllr, true);
  let o = 20 + fllr;
  tag(o, "fmt ");
  v.setUint32(o + 4, 16, true);
  v.setUint16(o + 8, 1, true);
  v.setUint16(o + 10, 1, true);
  v.setUint32(o + 12, RATE, true);
  v.setUint32(o + 16, RATE * 2, true);
  v.setUint16(o + 20, 2, true);
  v.setUint16(o + 22, 16, true);
  o += 24;
  tag(o, "data");
  v.setUint32(o + 4, dataSize, true);
  return h;
}

/** Deterministic noise, so each second differs. */
function audio(bytes: number, seed = 1): Uint8Array {
  const a = new Uint8Array(bytes);
  let x = seed;
  for (let i = 0; i < bytes; i++) a[i] = (x = (x * 1103515245 + 12345) >>> 0) >>> 24;
  return a;
}

/** A file in memory that the test grows, as the recorder would. */
class GrowingFile implements ByteSource {
  bytes: Uint8Array;
  reads: [number, number][] = [];
  constructor(header: Uint8Array) {
    this.bytes = header;
  }
  append(b: Uint8Array) {
    const n = new Uint8Array(this.bytes.length + b.length);
    n.set(this.bytes);
    n.set(b, this.bytes.length);
    this.bytes = n;
  }
  /** The recorder stops: the header gets the real sizes. */
  finalize() {
    const h = wavHeader(this.bytes.length - wavHeader(0).length);
    this.bytes.set(h);
  }
  size() {
    return this.bytes.length;
  }
  async read(offset: number, length: number) {
    this.reads.push([offset, length]);
    return this.bytes.slice(offset, Math.min(this.bytes.length, offset + length));
  }
}

/**
 * Records every push (length and a checksum of the samples). `script` maps a push index to the word "locked" by the
 * end of that push, emitted as a tilawa position event, so the detector has something to act on.
 */
function fakeSession(log: string[], script: Map<number, [number, number, number]> = new Map()): SessionLike {
  let listener: ((e: any) => void) | null = null;
  let i = 0;
  return {
    subscribe(l) {
      listener = l;
      return () => {};
    },
    async pushAudio(samples, rate) {
      let sum = 0;
      for (let k = 0; k < samples.length; k++) sum = (sum + samples[k]! * (k + 1)) % 1e9;
      log.push(`${rate}:${samples.length}:${sum.toFixed(3)}`);
      const w = script.get(i);
      if (w) listener?.({ type: "position", state: "locked", timeMs: i * 1000 + 500, observed: [{ word: { surah: w[0], ayah: w[1], word: w[2] } }] });
      i++;
      return [];
    },
    async end() {
      log.push("end");
      return [];
    },
    dispose() {},
  };
}

/** Random integer in [0, n), deterministic. */
function rng(seed: number) {
  let x = seed;
  return (n: number) => ((x = (x * 1664525 + 1013904223) >>> 0) % n);
}

async function batch(file: GrowingFile, stop: StopContext | null = null, script?: Map<number, [number, number, number]>) {
  const log: string[] = [];
  const a = new Analysis(() => fakeSession(log, script), stop);
  const r = await a.finish(file);
  return { log, r };
}

/** Grows a file in random steps and polls it (sometimes several times in a row, sometimes not at all). */
async function live(total: Uint8Array, seed: number, stop: StopContext | null = null, script?: Map<number, [number, number, number]>) {
  const log: string[] = [];
  const a = new Analysis(() => fakeSession(log, script), stop);
  const file = new GrowingFile(wavHeader(0));
  const r = rng(seed);
  let written = 0;
  while (written < total.length) {
    const step = Math.min(total.length - written, r(8 * SEC) + r(1000)); // up to ~8 s, rarely whole seconds
    file.append(total.subarray(written, written + step));
    written += step;
    for (let k = r(3); k > 0; k--) {
      await a.poll(file);
      // Never reads into the last LIVE_MARGIN_SEC of a growing file.
      for (const [off, len] of file.reads) if (off > 0) assert.ok(off + len <= file.size() - LIVE_MARGIN_SEC * SEC + 1, "read too close to the end");
      file.reads = [];
    }
  }
  file.finalize();
  const result = await a.finish(file);
  return { log, r: result, analysis: a };
}

test("live polling pushes exactly the chunks one batch pass pushes", async () => {
  for (const seconds of [0.3, 1, 7.5, 61, 183.27]) {
    const data = audio(Math.floor(seconds * RATE) * 2, Math.round(seconds * 100));
    const file = new GrowingFile(wavHeader(data.length));
    file.append(data);
    const b = await batch(file);
    assert.equal(b.log.length, Math.ceil(seconds) + 1, `${seconds} s: one push per second, then end`);
    for (let seed = 1; seed <= 5; seed++) {
      const l = await live(data, seed * 7 + seconds);
      assert.deepEqual(l.log, b.log, `${seconds} s, seed ${seed}`);
      assert.deepEqual(l.r, b.r);
    }
  }
});

test("a short file (under the header size) is analyzed in finish alone", async () => {
  const data = audio(5000);
  const l = await live(data, 3);
  const file = new GrowingFile(wavHeader(data.length));
  file.append(data);
  assert.deepEqual(l.log, (await batch(file)).log);
});

test("the detector stops batch and live at the same chunk", async () => {
  // Two recited rak'ahs, one word every 2 s, then silence.
  const script = new Map<number, [number, number, number]>();
  let t = 3;
  for (const [surah, n] of [[1, 7], [87, 19], [1, 7], [100, 11]] as const) {
    for (let ayah = 1; ayah <= n; ayah++) for (let w = 1; w <= 2; w++, t += 2) script.set(t, [surah, ayah, w]);
    t += 30;
  }
  const lastWordAt = t - 30 - 2 + 0.5;
  script.set(Math.round(lastWordAt + 60), [100, 11, 2]); // a re-lock of the last word, a minute later
  const seconds = Math.ceil(lastWordAt) + 200;
  const data = audio(seconds * SEC, 9);
  const file = new GrowingFile(wavHeader(data.length));
  file.append(data);
  const ctx: StopContext = { startedAt: new Date(2026, 11, 11, 20, 0), ramadanNight: false };

  const b = await batch(file, ctx, script);
  assert.ok(b.r.stoppedAtSec !== undefined, "the batch pass stopped");
  assert.ok(b.r.stoppedAtSec! >= lastWordAt + 90 && b.r.stoppedAtSec! < lastWordAt + 90 + 5, `stopped at ${b.r.stoppedAtSec}`);
  assert.equal(b.r.stoppedAtSec! % 5, 0);
  assert.equal(b.log.length, b.r.stoppedAtSec! + 1, "nothing pushed after the stop");
  assert.equal(b.r.durationSec, seconds, "duration is still the whole recording");

  for (let seed = 1; seed <= 4; seed++) {
    const l = await live(data, seed, ctx, script);
    assert.deepEqual(l.log, b.log, `seed ${seed}`);
    assert.deepEqual(l.r, b.r);
  }
  // Excluded (Tarawih): no stop, everything analyzed.
  const tarawih = await batch(file, { ...ctx, name: "Tarawih" }, script);
  assert.equal(tarawih.r.stoppedAtSec, undefined);
  assert.equal(tarawih.log.length, seconds + 1);
});

test("finish refuses a recording whose header moved", async () => {
  const a = new Analysis(() => fakeSession([]));
  const file = new GrowingFile(wavHeader(0));
  file.append(audio(5 * SEC));
  await a.poll(file);
  assert.ok(a.secondsFed > 0);
  const moved = new GrowingFile(new Uint8Array([...wavHeader(0).subarray(0, 12)])); // no padding chunk this time
  const plain = wavHeader(4 * SEC).subarray(12 + 8 + 4044);
  moved.append(plain);
  moved.append(audio(4 * SEC));
  await assert.rejects(a.finish(moved), /header changed/);
});

test("behindSec counts unread audio", async () => {
  const a = new Analysis(() => fakeSession([]));
  const file = new GrowingFile(wavHeader(0));
  file.append(audio(10 * SEC + 100));
  assert.equal(a.behindSec(file.size()), 0, "nothing known before the header");
  await a.poll(file);
  assert.equal(a.secondsFed, 9);
  assert.ok(Math.abs(a.behindSec(file.size()) - (1 + 100 / SEC)) < 1e-9);
});

test("an interrupted poll stops between whole chunks, and finish carries on identically", async () => {
  const data = audio(30 * SEC + 777, 4);
  const full = new GrowingFile(wavHeader(data.length));
  full.append(data);
  const b = await batch(full);

  const log: string[] = [];
  const a = new Analysis(() => fakeSession(log));
  const file = new GrowingFile(wavHeader(0));
  file.append(data);
  await a.poll(file, { interrupted: () => a.secondsFed >= 7 });
  assert.equal(a.secondsFed, 7);
  assert.equal(a.bytesFed, 7 * SEC);
  file.finalize();
  assert.deepEqual(await a.finish(file), b.r);
  assert.deepEqual(log, b.log);
});
