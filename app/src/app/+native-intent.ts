// Runs on every link that opens Saff, before the router uses it.
import { isAuthReturn } from "../authLink";

export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string | null {
  if (!isAuthReturn(path)) return path;
  // Stay on the prayer being shared. If Android closed Saff during sign-in, there is nothing to return to but home.
  return initial ? "/" : null;
}
