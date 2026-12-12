import { useEffect, useRef, useState } from "react";
import { usePrayers } from "./prayers";

/**
 * The prayer's one reflection, shared by the summary and the focused ayah view. Typing is saved as it goes (after
 * a short pause, and when the screen goes away), so a draft survives navigation and appearance changes. Writing a
 * reflection never shares it.
 */
export function useReflection(id: string | undefined) {
  const { prayers, update } = usePrayers();
  const prayer = prayers.find((p) => p.id === id);
  const saved = prayer?.reflection ?? "";
  const [text, setText] = useState(saved);
  const pending = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef({ prayers, update, id });
  latest.current = { prayers, update, id };

  function flush() {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const value = pending.current;
    pending.current = null;
    if (value === null) return;
    // Always the newest copy of the prayer, so a save never undoes a change made meanwhile (a rename, a share).
    const p = latest.current.prayers.find((x) => x.id === latest.current.id);
    if (p && (p.reflection ?? "") !== value) latest.current.update({ ...p, reflection: value });
  }

  // Edits made in the other view arrive here when this one isn't mid-edit.
  useEffect(() => {
    if (pending.current === null) setText(saved);
  }, [saved]);

  useEffect(() => flush, []);

  function onChange(value: string) {
    setText(value);
    pending.current = value;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, 600);
  }

  return { text, onChange, flush };
}
