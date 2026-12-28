// Quran ID sends people back to saff://auth?code=… . On iPhone the sign-in sheet catches that itself. On Android it
// arrives as an ordinary link: quranId.ts reads it, but the router would also open it and find no such screen.

/** True for the link that ends a Quran ID sign-in, as a full URL or as the router's path. */
export function isAuthReturn(path: string): boolean {
  return /^(?:[a-z][a-z0-9+.-]*:\/\/)?\/*auth\/?(?:[?#]|$)/i.test(path);
}
