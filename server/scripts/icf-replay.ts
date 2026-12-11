// Runs the app's own analysis code (app/src/analysis.ts) over the ICF recordings with tilawa lite, as on the phone
// (1 s chunks, 2 threads), and:
//   1. caches each recording's lock stream (with words) and loudness as JSON, for app/test/icfReplay.test.ts;
//   2. checks live analysis equals batch analysis: one pass over the finished file vs. a poller reading a WAV that
//      a writer grows on a timer (header with a placeholder size, like iOS while recording), with and without the
//      end-of-recitation stop;
//   3. builds the fake Tarawih (icf-3 + 120 s of room tone + icf-1) and latecomer (icf-3 from the rak'ah 2 Fatiha)
//      recordings and caches their lock streams.
//
// Usage: node scripts/icf-replay.ts [--no-equivalence]
// Recordings: recordings/icf/*.m4a (not committed). Output: recordings/icf/cache/.
import { execFileSync } from "node:child_process";
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, rmSync, statSync, writeFileSync, writeSync, appendFileSync, fstatSync } from "node:fs";
import { join } from "node:path";
import { createTilawa, type Tilawa } from "@tilawa/core/node";
import { Analysis, type AnalysisResult, type ByteSource } from "../../app/src/analysis.ts";
import { stopContext, type StopContext } from "../../app/src/endOfRecitation.ts";
import { summarize } from "../../app/src/summarize.ts";

const ROOT = new URL("../../recordings/icf/", import.meta.url).pathname;
const CACHE = join(ROOT, "cache");
const NAMES = ["icf-1", "icf-2", "icf-3", "icf-4"];
// An Isha outside Ramadan: the detector is allowed to stop.
const ISHA: StopContext = stopContext(new Date(2026, 11, 10, 20, 15));

function sh(cmd: string, args: string[]) {
  execFileSync(cmd, args, { stdio: ["ignore", "ignore", "inherit"] });
}

function toWav(input: string, out: string, extra: string[] = []) {
  if (!existsSync(out)) sh("ffmpeg", ["-v", "error", "-nostdin", "-y", "-i", input, ...extra, "-vn", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", out]);
  return out;
}

function fileSource(path: string): ByteSource {
  return {
    size: () => statSync(path).size,
    async read(offset, length) {
      const fd = openSync(path, "r");
      try {
        const buf = Buffer.alloc(length);
        const n = readSync(fd, buf, 0, length, offset);
        return new Uint8Array(buf.buffer, buf.byteOffset, n);
      } finally {
        closeSync(fd);
      }
    },
  };
}

async function batch(tilawa: Tilawa, wav: string, stop: StopContext | null): Promise<AnalysisResult & { sec: number }> {
  const t0 = performance.now();
  const a = new Analysis(() => tilawa.startFreeRecitation(), stop);
  try {
    const r = await a.finish(fileSource(wav));
    return { ...r, sec: (performance.now() - t0) / 1000 };
  } finally {
    a.dispose();
  }
}

/** Grows a copy of `wav` on a timer (at `speed` x real time, in uneven steps) while polling it every `pollMs`. */
async function live(tilawa: Tilawa, wav: string, stop: StopContext | null, speed: number, pollMs: number): Promise<AnalysisResult & { polls: number }> {
  const src = readFileSync(wav);
  const dataStart = src.indexOf("data") + 8;
  const tmp = join(CACHE, `growing-${process.pid}.wav`);
  // While recording, iOS leaves the sizes as placeholders: zero them.
  const head = Buffer.from(src.subarray(0, dataStart));
  head.writeUInt32LE(0, 4);
  head.writeUInt32LE(0, dataStart - 4);
  writeFileSync(tmp, head);
  let written = dataStart;
  const perTick = Math.round((32000 * speed * 20) / 1000); // bytes per 20 ms tick
  let tick = 0;
  const writer = setInterval(() => {
    // Uneven steps, never aligned to samples or seconds.
    const step = Math.min(src.length - written, Math.round(perTick * (0.3 + ((tick++ * 7919) % 13) / 9)));
    if (step > 0) appendFileSync(tmp, src.subarray(written, written + step));
    written += step;
  }, 20);
  const a = new Analysis(() => tilawa.startFreeRecitation(), stop);
  let polls = 0;
  try {
    while (written < src.length) {
      await new Promise((r) => setTimeout(r, pollMs));
      await a.poll(fileSource(tmp));
      polls++;
    }
    clearInterval(writer);
    // The recorder stops: the header gets its real sizes.
    const fd = openSync(tmp, "r+");
    const size = fstatSync(fd).size;
    const fix = Buffer.alloc(4);
    fix.writeUInt32LE(size - 8);
    writeSync(fd, fix, 0, 4, 4);
    fix.writeUInt32LE(size - dataStart);
    writeSync(fd, fix, 0, 4, dataStart - 4);
    closeSync(fd);
    const r = await a.finish(fileSource(tmp));
    return { ...r, polls };
  } finally {
    clearInterval(writer);
    a.dispose();
    rmSync(tmp, { force: true });
  }
}

const shape = (r: AnalysisResult) =>
  summarize(r.locks, { levels: r.levels })
    .rakahs.map((k) => k.segments.map((s) => `${s.surah}:${s.fromAyah}-${s.toAyah}`).join(" "))
    .join(" | ");

function same(a: AnalysisResult, b: AnalysisResult): string | null {
  const ja = JSON.stringify({ locks: a.locks, levels: a.levels, durationSec: a.durationSec, stoppedAtSec: a.stoppedAtSec });
  const jb = JSON.stringify({ locks: b.locks, levels: b.levels, durationSec: b.durationSec, stoppedAtSec: b.stoppedAtSec });
  if (ja === jb) return null;
  const i = a.locks.findIndex((l, k) => JSON.stringify(l) !== JSON.stringify(b.locks[k]));
  return `locks ${a.locks.length} vs ${b.locks.length}, first difference at #${i}: ${JSON.stringify(a.locks[i])} vs ${JSON.stringify(b.locks[i])}; levels ${a.levels.length} vs ${b.levels.length}`;
}

function cache(name: string, r: AnalysisResult) {
  writeFileSync(join(CACHE, `${name}.locks.json`), JSON.stringify({ name, model: "lite", durationSec: r.durationSec, locks: r.locks, levels: r.levels }));
}

async function main() {
  if (!existsSync(join(ROOT, "icf-1.m4a"))) {
    console.log(`No recordings in ${ROOT}: nothing to do.`);
    return;
  }
  mkdirSync(CACHE, { recursive: true });
  const equivalence = !process.argv.includes("--no-equivalence");
  const tilawa = await createTilawa({ tier: "lite", threads: 2, telemetry: false });
  console.log(`model ${tilawa.model.id} (${tilawa.model.tier})`);
  let failures = 0;

  for (const name of NAMES) {
    const wav = toWav(join(ROOT, `${name}.m4a`), join(CACHE, `${name}.wav`));
    const full = await batch(tilawa, wav, null);
    cache(name, full);
    const stopped = await batch(tilawa, wav, ISHA);
    const cut = stopped.stoppedAtSec ? (1 - stopped.stoppedAtSec / full.durationSec) * 100 : 0;
    console.log(
      `${name}: ${full.durationSec} s, full pass ${full.sec.toFixed(1)} s, ${full.locks.length} locks\n` +
        `  full:    ${shape(full)}\n` +
        `  stopped: ${shape(stopped)}  (stopped at ${stopped.stoppedAtSec ?? "-"} s, ${cut.toFixed(0)}% not analyzed, ${stopped.sec.toFixed(1)} s)`,
    );
    if (shape(full) !== shape(stopped)) {
      console.log("  ✖ the stop changed the summary");
      failures++;
    }
    if (!equivalence) continue;
    for (const [stop, label] of [[null, "no stop"], [ISHA, "with stop"]] as const) {
      const ref = stop ? stopped : full;
      // Fast writer and slow polls (catching up in big reads), then a writer close to the poller.
      for (const [speed, pollMs] of [[40, 400], [25, 37]] as const) {
        const l = await live(tilawa, wav, stop, speed, pollMs);
        const diff = same(l, ref);
        console.log(`  live (${label}, ${speed}x, poll ${pollMs} ms, ${l.polls} polls): ${diff ? "✖ DIFFERENT: " + diff : "identical"}`);
        if (diff) failures++;
      }
    }
  }

  // Fake Tarawih: icf-3, 120 s of room tone from icf-1's silent tail, then icf-1.
  const tarawih = join(CACHE, "tarawih-sim.wav");
  if (!existsSync(tarawih)) {
    const tone = toWav(join(ROOT, "icf-1.m4a"), join(CACHE, "roomtone-120.wav"), ["-ss", "400", "-t", "120"]);
    sh("ffmpeg", ["-v", "error", "-nostdin", "-y", "-i", join(CACHE, "icf-3.wav"), "-i", tone, "-i", join(CACHE, "icf-1.wav"),
      "-filter_complex", "[0:a][1:a][2:a]concat=n=3:v=0:a=1", "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", tarawih]);
  }
  cache("tarawih-sim", await batch(tilawa, tarawih, null));

  // Latecomer: icf-3 from a few seconds before the rak'ah 2 Fatiha.
  const icf3 = JSON.parse(readFileSync(join(CACHE, "icf-3.locks.json"), "utf8")) as AnalysisResult;
  const r2 = icf3.locks.find((l, i) => l.surah === 1 && i > 0 && icf3.locks.slice(0, i).some((p) => p.surah === 20));
  const from = Math.max(0, Math.floor((r2?.timeSec ?? 300) - 8));
  const late = toWav(join(ROOT, "icf-3.m4a"), join(CACHE, `latecomer-${from}.wav`), ["-ss", String(from)]);
  cache("latecomer", await batch(tilawa, late, null));
  console.log(`cached tarawih-sim and latecomer (icf-3 from ${from} s)`);

  if (failures) {
    console.log(`\n${failures} FAILURE(S)`);
    process.exitCode = 1;
  } else console.log("\nall identical");
}

main();
