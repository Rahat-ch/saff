// Replays the ICF lock streams (tilawa lite, cached by server/scripts/icf-replay.ts) second by second through the
// end-of-recitation detector. The recordings aren't committed: these tests skip when the cache is absent.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { recitationOverAt, type StopContext, type WordLock } from "../src/endOfRecitation.ts";
import { summarize } from "../src/summarize.ts";

const DIR = new URL("../../recordings/icf/", import.meta.url).pathname;
const CACHE = `${DIR}cache/`;
const ISHA: StopContext = { startedAt: new Date(2026, 11, 10, 20, 15), ramadanNight: false };

type Cached = { durationSec: number; locks: WordLock[]; levels: number[] };
const load = (name: string): Cached | null =>
  existsSync(`${CACHE}${name}.locks.json`) ? JSON.parse(readFileSync(`${CACHE}${name}.locks.json`, "utf8")) : null;

/** labels.txt: "icf-1.m4a | 1:1-7, 18:1-7, 1:1-7, 100:1-11 | note" → the set of "surah:ayah" recited. */
function labels(): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  if (!existsSync(`${DIR}labels.txt`)) return out;
  for (const line of readFileSync(`${DIR}labels.txt`, "utf8").split("\n")) {
    if (!line.trim() || line.startsWith("#")) continue;
    const [file, recited] = line.split("|").map((s) => s.trim());
    const set = new Set<string>();
    for (const part of recited!.split(",")) {
      const [s, range] = part.trim().split(":");
      const [a, b] = range!.split("-").map(Number);
      for (let x = a!; x <= (b ?? a!); x++) set.add(`${s}:${x}`);
    }
    out.set(file!.replace(/\.m4a$/, ""), set);
  }
  return out;
}

/** The first second at which the detector fires, checking every second of audio as it arrives. */
function firstStop(c: Cached, ctx: StopContext): number | null {
  for (let now = 1; now <= Math.ceil(c.durationSec); now++) {
    const at = recitationOverAt(
      c.locks.filter((l) => l.timeSec <= now),
      now,
      ctx,
    );
    if (at !== null) return now;
  }
  return null;
}

const covered = (c: { locks: WordLock[]; levels: number[] }) => {
  const set = new Set<string>();
  for (const r of summarize(c.locks, { levels: c.levels }).rakahs)
    for (const s of r.segments) for (let a = s.fromAyah; a <= s.toAyah; a++) set.add(`${s.surah}:${a}`);
  return set;
};
const shape = (c: { locks: WordLock[]; levels: number[] }) =>
  summarize(c.locks, { levels: c.levels })
    .rakahs.map((r) => r.segments.map((s) => `${s.surah}:${s.fromAyah}-${s.toAyah}`).join(" "))
    .join(" | ");

for (const name of ["icf-1", "icf-2", "icf-3", "icf-4"]) {
  const c = load(name);
  test(`${name}: stops after the last labelled word, summary unchanged`, { skip: !c && "recording not cached" }, () => {
    const label = labels().get(name)!;
    assert.deepEqual([...covered(c!)].sort(), [...label].sort(), "the full analysis matches labels.txt");
    const lastLabelled = Math.max(...summarize(c!.locks).ayahs.filter((l) => label.has(`${l.surah}:${l.ayah}`)).map((l) => l.timeSec));
    const stop = firstStop(c!, ISHA);
    assert.ok(stop !== null, "stopped");
    assert.ok(stop! > lastLabelled, `stopped at ${stop}, last labelled word at ${lastLabelled}`);
    const heard = { locks: c!.locks.filter((l) => l.timeSec <= stop!), levels: c!.levels.slice(0, stop!) };
    assert.equal(shape(heard), shape(c!));
    assert.deepEqual([...covered(heard)].sort(), [...label].sort());
    console.log(`  ${name}: stop at ${stop} s of ${c!.durationSec} s (${Math.round((1 - stop! / c!.durationSec) * 100)}% cut), last labelled word ${lastLabelled} s`);
  });
}

const tarawih = load("tarawih-sim");
test("a Tarawih (icf-3, room tone, icf-1) named Tarawih never stops", { skip: !tarawih && "not cached" }, () => {
  assert.equal(firstStop(tarawih!, { ...ISHA, name: "Tarawih" }), null);
  assert.equal(firstStop(tarawih!, { ...ISHA, ramadanNight: true }), null, "unnamed, on a Ramadan night");
  // The residual risk, documented: unnamed on a night outside Ramadan, it stops after the first pair.
  const isha = firstStop(tarawih!, ISHA);
  assert.ok(isha !== null);
  console.log(`  tarawih-sim named Isha outside Ramadan: stops at ${isha} s (the residual risk)`);
});

const late = load("latecomer");
test("a latecomer who hears only rak'ah 2 (icf-3 from the second Fatiha) never stops", { skip: !late && "not cached" }, () => {
  assert.equal(firstStop(late!, ISHA), null);
});
