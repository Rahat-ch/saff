// The appearance control shared by the landing page, the web app and the privacy page. The choice is kept in this
// browser only (independent of the iPhone app); each page's <head> applies it before first paint.
export type Appearance = "mihrab" | "folio" | "isha";
const KEY = "saff-appearance";
const LABELS: Record<Appearance, string> = { mihrab: "Mihrab", folio: "Folio", isha: "Isha" };
const THEME_COLOR: Record<Appearance, string> = { mihrab: "#0C1D17", folio: "#FFFAF0", isha: "#10152C" };

export function current(): Appearance {
  const t = document.documentElement.dataset.theme;
  return t === "folio" || t === "isha" ? t : "mihrab";
}

export function setAppearance(a: Appearance) {
  if (a === "mihrab") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = a;
  try {
    localStorage.setItem(KEY, a);
  } catch {}
  sync();
}

function sync() {
  const a = current();
  document.querySelectorAll<HTMLElement>("[data-appearance]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.appearance === a)));
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLOR[a]);
}

/** Fills each empty `.appearance` group with three swatches, and wires every [data-appearance] button. */
function init() {
  document.querySelectorAll<HTMLElement>(".appearance").forEach((group) => {
    if (group.children.length) return;
    for (const a of Object.keys(LABELS) as Appearance[]) {
      const b = document.createElement("button");
      b.type = "button";
      b.dataset.appearance = a;
      b.setAttribute("role", "radio");
      b.setAttribute("aria-label", LABELS[a]);
      b.title = LABELS[a];
      group.appendChild(b);
    }
  });
  document.querySelectorAll<HTMLElement>("[data-appearance]").forEach((b) => {
    b.addEventListener("click", () => setAppearance(b.dataset.appearance as Appearance));
  });
  sync();
}

init();
