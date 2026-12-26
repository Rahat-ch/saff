import { Directory, File, FileMode, Paths } from "expo-file-system";
import type { Recognition } from "./api";

// Each prayer is two files in Documents/prayers: <id><ext> (audio, deleted once analyzed except in Saff Dev) and <id>.json (this record).
// A prayer is saved the moment recording starts (status "recording"), so if iOS closes the app mid-prayer the
// recording is found and recovered on the next launch instead of vanishing.
export type Prayer = {
  id: string;
  startedAt: string; // ISO
  durationSec: number;
  status: "recording" | "recorded" | "analyzing" | "done" | "error";
  error?: string;
  result?: Recognition;
  reflection?: string;
  name?: string; // chosen by the user (e.g. Tarawih); otherwise named from the time it started
  ext?: string; // audio extension, ".wav" for new prayers; older ones are ".m4a"
  tempUri?: string; // where the recorder is writing while status is "recording"
  autoStoppedAtSec?: number; // Saff stopped the mic itself at this point, after the recited rak'ahs
  /** The reflection as shared with the community (a Quran Foundation note, published to QuranReflect). */
  shared?: { text: string; noteId: string | null; published: boolean; status: string; at: string; shareId?: string };
};

const dir = new Directory(Paths.document, "prayers");

function ensureDir() {
  if (!dir.exists) dir.create({ intermediates: true });
}

export function audioFile(p: Pick<Prayer, "id" | "ext">) {
  return new File(dir, `${p.id}${p.ext ?? ".m4a"}`);
}

function recordFile(id: string) {
  return new File(dir, `${id}.json`);
}

export function listPrayers(): Prayer[] {
  ensureDir();
  const out: Prayer[] = [];
  for (const f of dir.list()) {
    if (!(f instanceof File) || !f.name.endsWith(".json")) continue;
    try {
      out.push(JSON.parse(f.textSync()));
    } catch {}
  }
  return out.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

export async function savePrayer(p: Prayer) {
  ensureDir();
  const f = recordFile(p.id);
  if (!f.exists) f.create();
  await f.write(JSON.stringify(p));
}

/** Called right after the recorder starts writing to `tempUri`. */
export async function beginRecording(tempUri: string, startedAt: Date, ext: string): Promise<Prayer> {
  const p: Prayer = {
    id: startedAt.toISOString().replace(/[:.]/g, "-"),
    startedAt: startedAt.toISOString(),
    durationSec: 0,
    status: "recording",
    ext,
    tempUri,
  };
  await savePrayer(p);
  return p;
}

/** Moves the finished recording next to its record. */
export async function finishRecording(p: Prayer, durationSec: number): Promise<Prayer> {
  if (p.tempUri) {
    const src = new File(p.tempUri);
    if (src.exists) await src.move(audioFile(p));
  }
  const done: Prayer = { ...p, status: "recorded", durationSec, tempUri: undefined };
  await savePrayer(done);
  return done;
}

/**
 * Recovers prayers whose recording was cut off (the app was closed while recording).
 * WAV audio stays readable after an interruption once its header sizes are corrected.
 */
export async function recoverInterrupted(prayers: Prayer[]): Promise<Prayer[]> {
  const recovered: Prayer[] = [];
  for (const p of prayers) {
    if (p.status !== "recording") continue;
    const src = p.tempUri ? new File(p.tempUri) : null;
    if (!src?.exists) {
      const lost: Prayer = { ...p, status: "error", error: "The recording was interrupted and couldn't be saved.", tempUri: undefined };
      await savePrayer(lost);
      recovered.push(lost);
      continue;
    }
    let durationSec = 0;
    if ((p.ext ?? "") === ".wav") {
      try {
        durationSec = repairWav(src);
      } catch {}
    }
    const next = await finishRecording(p, durationSec);
    recovered.push(next);
  }
  return recovered;
}

/** Rewrites a cut-off WAV file's RIFF and data chunk sizes from its real length. Returns its duration in seconds. */
function repairWav(file: File): number {
  const h = file.open(FileMode.ReadWrite);
  try {
    const total = h.size ?? 0;
    const head = h.readBytesSync(Math.min(total, 8192));
    const view = new DataView(head.buffer);
    const tag = (o: number) => String.fromCharCode(head[o], head[o + 1], head[o + 2], head[o + 3]);
    if (tag(0) !== "RIFF" || tag(8) !== "WAVE") return 0;
    let byteRate = 32000; // 16 kHz mono 16-bit
    let off = 12;
    while (off + 8 <= head.length) {
      const id = tag(off);
      const size = view.getUint32(off + 4, true);
      if (id === "fmt ") byteRate = view.getUint32(off + 16, true) || byteRate;
      if (id === "data") {
        const dataStart = off + 8;
        const dataSize = total - dataStart;
        const patch = (pos: number, value: number) => {
          const b = new Uint8Array(4);
          new DataView(b.buffer).setUint32(0, value, true);
          h.offset = pos;
          h.writeBytesSync(b);
        };
        patch(4, total - 8);
        patch(off + 4, dataSize);
        return dataSize / byteRate;
      }
      off += 8 + size + (size % 2);
    }
    return 0;
  } finally {
    h.close();
  }
}

export function deletePrayer(p: Prayer) {
  for (const f of [audioFile(p), recordFile(p.id)]) if (f.exists) f.delete();
}
