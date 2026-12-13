// Prayer naming by time of day (local), used as a default title.
export function prayerName(d: Date): string {
  const h = d.getHours() + d.getMinutes() / 60;
  if (d.getDay() === 5 && h >= 12 && h < 15) return "Jumu'ah";
  if (h < 4) return "Qiyam";
  if (h < 7.5) return "Fajr";
  if (h < 15) return "Dhuhr";
  if (h < 17.5) return "Asr";
  if (h < 19.5) return "Maghrib";
  return "Isha";
}

/** Prayers whose recitation is silent in congregation: Saff has nothing to hear, so it only costs battery. */
export const SILENT_PRAYERS = ["Dhuhr", "Asr"];

/** Saff stops listening after this long. Long nights (Tarawih, Qiyam) are recorded one set of rak'ahs at a time. */
export const MAX_LISTEN_MIN = 30;

/** Names offered when renaming a prayer. */
export const PRAYER_NAMES = ["Fajr", "Dhuhr", "Asr", "Maghrib", "Isha", "Jumu'ah", "Tarawih", "Qiyam", "Eid"];

/** A prayer's title: the name the user chose, or one guessed from the time it started. */
export function prayerTitle(p: { name?: string; startedAt: string }): string {
  return p.name?.trim() || prayerName(new Date(p.startedAt));
}

export function rangeLabel(surah: number, from: number, to: number) {
  return from === to ? `${surah}:${from}` : `${surah}:${from}–${to}`;
}

export function clock(sec: number) {
  const s = Math.max(0, Math.floor(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

// Transliterated surah names, 1-indexed (index 0 unused).
export const SURAH_NAMES = [
  "",
  "Al-Fatiha", "Al-Baqarah", "Al Imran", "An-Nisa", "Al-Ma'idah", "Al-An'am", "Al-A'raf", "Al-Anfal", "At-Tawbah", "Yunus",
  "Hud", "Yusuf", "Ar-Ra'd", "Ibrahim", "Al-Hijr", "An-Nahl", "Al-Isra", "Al-Kahf", "Maryam", "Ta-Ha",
  "Al-Anbiya", "Al-Hajj", "Al-Mu'minun", "An-Nur", "Al-Furqan", "Ash-Shu'ara", "An-Naml", "Al-Qasas", "Al-'Ankabut", "Ar-Rum",
  "Luqman", "As-Sajdah", "Al-Ahzab", "Saba", "Fatir", "Ya-Sin", "As-Saffat", "Sad", "Az-Zumar", "Ghafir",
  "Fussilat", "Ash-Shura", "Az-Zukhruf", "Ad-Dukhan", "Al-Jathiyah", "Al-Ahqaf", "Muhammad", "Al-Fath", "Al-Hujurat", "Qaf",
  "Adh-Dhariyat", "At-Tur", "An-Najm", "Al-Qamar", "Ar-Rahman", "Al-Waqi'ah", "Al-Hadid", "Al-Mujadilah", "Al-Hashr", "Al-Mumtahanah",
  "As-Saff", "Al-Jumu'ah", "Al-Munafiqun", "At-Taghabun", "At-Talaq", "At-Tahrim", "Al-Mulk", "Al-Qalam", "Al-Haqqah", "Al-Ma'arij",
  "Nuh", "Al-Jinn", "Al-Muzzammil", "Al-Muddaththir", "Al-Qiyamah", "Al-Insan", "Al-Mursalat", "An-Naba", "An-Nazi'at", "'Abasa",
  "At-Takwir", "Al-Infitar", "Al-Mutaffifin", "Al-Inshiqaq", "Al-Buruj", "At-Tariq", "Al-A'la", "Al-Ghashiyah", "Al-Fajr", "Al-Balad",
  "Ash-Shams", "Al-Layl", "Ad-Duha", "Ash-Sharh", "At-Tin", "Al-'Alaq", "Al-Qadr", "Al-Bayyinah", "Az-Zalzalah", "Al-'Adiyat",
  "Al-Qari'ah", "At-Takathur", "Al-'Asr", "Al-Humazah", "Al-Fil", "Quraysh", "Al-Ma'un", "Al-Kawthar", "Al-Kafirun", "An-Nasr",
  "Al-Masad", "Al-Ikhlas", "Al-Falaq", "An-Nas",
];
