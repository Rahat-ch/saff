import { test } from "node:test";
import assert from "node:assert/strict";
import { parseWavHeader, pcm16ToMono } from "../src/wav.ts";

function wav(opts: { channels?: number; rate?: number; samples: number[]; fllr?: number; dataSize?: number }) {
  const ch = opts.channels ?? 1;
  const rate = opts.rate ?? 16000;
  const fllr = opts.fllr ?? 0;
  const data = opts.samples.length * 2;
  const head = 12 + 24 + (fllr ? 8 + fllr : 0) + 8;
  const b = new Uint8Array(head + data);
  const v = new DataView(b.buffer);
  const str = (o: number, s: string) => [...s].forEach((c, i) => (b[o + i] = c.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, b.length - 8, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, ch, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * ch * 2, true);
  v.setUint16(32, ch * 2, true);
  v.setUint16(34, 16, true);
  let o = 36;
  if (fllr) {
    str(o, "FLLR");
    v.setUint32(o + 4, fllr, true);
    o += 8 + fllr;
  }
  str(o, "data");
  v.setUint32(o + 4, opts.dataSize ?? data, true);
  opts.samples.forEach((s, i) => v.setInt16(o + 8 + i * 2, s, true));
  return b;
}

test("finds data after an iOS padding chunk", () => {
  const b = wav({ samples: [1, 2, 3], fllr: 4044 });
  const info = parseWavHeader(b, b.length);
  assert.deepEqual(info, { sampleRate: 16000, channels: 1, dataStart: b.length - 6, dataBytes: 6 });
});

test("a cut-off recording's stale data size falls back to the file length", () => {
  const b = wav({ samples: [1, 2, 3, 4], dataSize: 0 });
  assert.equal(parseWavHeader(b, b.length).dataBytes, 8);
  const c = wav({ samples: [1, 2], dataSize: 0xffffffff });
  assert.equal(parseWavHeader(c, c.length).dataBytes, 4);
});

test("rejects what isn't 16-bit PCM WAV", () => {
  assert.throws(() => parseWavHeader(new Uint8Array(64), 64), /Not a WAV/);
});

test("pcm16ToMono scales and averages channels", () => {
  const b = wav({ channels: 2, samples: [16384, -16384, 32767, 32767] });
  const info = parseWavHeader(b, b.length);
  const out = pcm16ToMono(b.subarray(info.dataStart), 2);
  assert.equal(out.length, 2);
  assert.equal(out[0], 0);
  assert.ok(Math.abs(out[1]! - 32767 / 32768) < 1e-6);
});

test("pcm16ToMono ignores a trailing half sample", () => {
  const out = pcm16ToMono(new Uint8Array([0, 64, 7]), 1);
  assert.deepEqual([...out], [0.5]);
});
