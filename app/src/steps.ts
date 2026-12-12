import type { Segment } from "./api";

/** One recited ayah: which passage it's in and where. */
export type Step = { seg: number; segment: Segment; rakah: number; ayah: number; pos: number; len: number };

/** The recited ayahs of a prayer in order (Al-Fatiha is left out, as in the summary). */
export function recitedSteps(rakahs: { index: number; segments: Segment[] }[]): Step[] {
  const steps: Step[] = [];
  let seg = 0;
  for (const r of rakahs)
    for (const s of r.segments) {
      if (s.isFatiha) continue;
      const len = s.toAyah - s.fromAyah + 1;
      for (let a = s.fromAyah; a <= s.toAyah; a++)
        steps.push({ seg, segment: s, rakah: r.index, ayah: a, pos: a - s.fromAyah + 1, len });
      seg++;
    }
  return steps;
}

/** A link to the focused view of one ayah. `seg` counts the recited (non-Fatiha) passages in the prayer. */
export function ayahHref(id: string, seg: number, ayah: number) {
  return `/prayer/${id}/ayah?seg=${seg}&ayah=${ayah}` as const;
}

