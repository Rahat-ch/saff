import { test } from "node:test";
import assert from "node:assert/strict";
import { dedupe, summarize, type Lock } from "../src/summarize.ts";

// Locks from a compact spec: "1:1-7" adds one lock per ayah, "87:3,87:6" adds single locks; 10 s apart.
function locks(...specs: string[]): Lock[] {
  const out: Lock[] = [];
  for (const spec of specs) {
    for (const part of spec.split(",")) {
      const [surah, range] = part.trim().split(":");
      const [a, b] = range!.split("-").map(Number);
      for (let ayah = a!; ayah <= (b ?? a!); ayah++) out.push({ surah: Number(surah), ayah, timeSec: 0 });
    }
  }
  return out.map((l, i) => ({ ...l, timeSec: i * 10 }));
}

// "1:1-7 | 18:1-7" per rak'ah, for readable assertions.
function shape(specs: string[]) {
  const s = summarize(locks(...specs));
  return s.rakahs.map((r) => r.segments.map((g) => `${g.surah}:${g.fromAyah}-${g.toAyah}`).join(" "));
}

test("dedupe drops consecutive repeats only", () => {
  const l = (surah: number, ayah: number, timeSec: number) => ({ surah, ayah, timeSec });
  assert.deepEqual(dedupe([l(1, 1, 0), l(1, 1, 1), l(1, 2, 2), l(1, 1, 3)]), [l(1, 1, 0), l(1, 2, 2), l(1, 1, 3)]);
});

test("two rak'ahs: Fatiha + surah each", () => {
  assert.deepEqual(shape(["1:1-7", "18:1-7", "1:1-7", "100:1-11"]), ["1:1-7 18:1-7", "1:1-7 100:1-11"]);
});

test("fills forward gaps of up to 8 missing ayahs", () => {
  assert.deepEqual(shape(["1:1-7", "87:1-3,87:6,87:15,87:19"]), ["1:1-7 87:1-19"]);
});

test("a forward jump of more than 8 missing ayahs starts a new segment", () => {
  assert.deepEqual(shape(["1:1-7", "2:1-5,2:20-25"]), ["1:1-7 2:1-5 2:20-25"]);
});

test("a later return to the same surah after Fatiha is a new rak'ah (Al Imran split)", () => {
  assert.deepEqual(shape(["1:1-7", "3:189-195", "1:1-7", "3:195-200"]), ["1:1-7 3:189-195", "1:1-7 3:195-200"]);
});

test("drops a lone single-ayah hit in a surah that appears nowhere else (icf-3 112:3)", () => {
  const s = summarize(locks("1:1-7", "20:1-12", "112:3", "20:13-24", "1:1-7", "87:1-19"));
  assert.deepEqual(
    s.rakahs.map((r) => r.segments.map((g) => `${g.surah}:${g.fromAyah}-${g.toAyah}`)),
    [["1:1-7", "20:1-24"], ["1:1-7", "87:1-19"]],
  );
  assert.deepEqual(s.dropped.map((l) => `${l.surah}:${l.ayah}`), ["112:3"]);
  assert.ok(!s.ayahs.some((l) => l.surah === 112));
});

test("drops a lone hit even when locked several times in a row", () => {
  assert.deepEqual(shape(["1:1-7", "42:47-50", "36:12,36:12", "42:51-53"]), ["1:1-7 42:47-53"]);
});

test("keeps a single-ayah Fatiha run", () => {
  assert.deepEqual(shape(["1:1-7", "18:1-7", "1:2", "100:1-11"]), ["1:1-7 18:1-7", "1:2-2 100:1-11"]);
});

test("keeps a single-ayah run in a surah recited elsewhere (rak'ah 2 continues Ash-Shura)", () => {
  assert.deepEqual(shape(["1:1-7", "42:47-52", "1:1-7", "42:53"]), ["1:1-7 42:47-52", "1:1-7 42:53-53"]);
});

test("drops a single-ayah run of another surah sandwiched inside one surah", () => {
  assert.deepEqual(shape(["1:1-7", "100:1-3", "18:5", "100:4-11", "1:1-7", "18:1-7"]), [
    "1:1-7 100:1-11",
    "1:1-7 18:1-7",
  ]);
});

test("drops a single-ayah jump inside a run and joins the run back up", () => {
  assert.deepEqual(shape(["1:1-7", "18:1-3,18:90,18:4-7"]), ["1:1-7 18:1-7"]);
});

test("repeats and small backtracks inside a segment don't split it", () => {
  assert.deepEqual(shape(["1:1-7", "87:1-5,87:4,87:5-8"]), ["1:1-7 87:1-8"]);
});

test("audio starting mid-surah puts it in rak'ah 1", () => {
  assert.deepEqual(shape(["20:10-24", "1:1-7", "87:1-19"]), ["20:10-24", "1:1-7 87:1-19"]);
});

test("segment times come from the first and last lock", () => {
  const s = summarize(locks("1:1-7", "87:1-3"));
  const [fatiha, alAla] = s.rakahs[0]!.segments;
  assert.deepEqual(fatiha, { surah: 1, fromAyah: 1, toAyah: 7, startSec: 0, endSec: 60, isFatiha: true });
  assert.deepEqual(alAla, { surah: 87, fromAyah: 1, toAyah: 3, startSec: 70, endSec: 90, isFatiha: false });
});

test("empty input gives an empty summary", () => {
  assert.deepEqual(summarize([]), { rakahs: [], ayahs: [], dropped: [] });
});
