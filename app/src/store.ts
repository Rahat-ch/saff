import { Directory, File, Paths } from "expo-file-system";
import type { Recognition } from "./api";

// Each prayer is two files in Documents/prayers: <id>.m4a (audio) and <id>.json (this record).
export type Prayer = {
  id: string;
  startedAt: string; // ISO
  durationSec: number;
  status: "recorded" | "analyzing" | "done" | "error";
  error?: string;
  result?: Recognition;
  reflection?: string;
};

const dir = new Directory(Paths.document, "prayers");

function ensureDir() {
  if (!dir.exists) dir.create({ intermediates: true });
}

export function audioFile(id: string) {
  return new File(dir, `${id}.m4a`);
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

export async function addRecording(tempUri: string, startedAt: Date, durationSec: number): Promise<Prayer> {
  ensureDir();
  const id = startedAt.toISOString().replace(/[:.]/g, "-");
  await new File(tempUri).move(audioFile(id));
  const p: Prayer = { id, startedAt: startedAt.toISOString(), durationSec, status: "recorded" };
  await savePrayer(p);
  return p;
}

export function deletePrayer(id: string) {
  for (const f of [audioFile(id), recordFile(id)]) if (f.exists) f.delete();
}
