# Saff server

Backend for Saff. It takes a recording of a congregational prayer and says which ayahs the imam
recited, rak'ah by rak'ah, and it serves those passages (Arabic + translation) from the Quran
Foundation Content API.

Node 24 + TypeScript (run directly with Node's type stripping, no build step), [Hono](https://hono.dev),
[tilawa](https://tilawa.dev) on `onnxruntime-node`, and `ffmpeg`.

## Run

Needs Node 24+ and `ffmpeg` on the `PATH`.

```sh
cd server
npm install
npm start            # http://0.0.0.0:8787
npm test             # unit tests (node:test)
npm run typecheck
```

The first start downloads the tilawa `full` model (68 MB) into `~/.cache/tilawa`; later starts load it
from there. `npm run fetch-model` does the download ahead of time.

Docker (ffmpeg included, model baked into the image):

```sh
docker build -t saff-server .
docker run -p 8787:8787 -e QF_CLIENT_ID=... -e QF_CLIENT_SECRET=... saff-server
```

## Environment

| Variable | Default | |
|---|---|---|
| `PORT` | `8787` | |
| `HOST` | `0.0.0.0` | Listens on all interfaces so a phone on the LAN can reach it. |
| `QF_CLIENT_ID`, `QF_CLIENT_SECRET` | unset | Quran Foundation Backend/server app credentials. Unset: passages come from the public `api.quran.com/api/v4` and a warning is logged. |
| `QF_ENV` | `production` | `prelive` uses the pre-live hosts (its dataset only has surahs 1 and 2). |
| `QF_SCOPE` | auto | Token scope. By default it asks for `content.quran.read content.translations.read` (new apps) and falls back to `content` (older apps) on `invalid_scope`. |
| `TILAWA_CACHE_DIR` | `~/.cache/tilawa` | Where the model is downloaded. |
| `TILAWA_TELEMETRY` | off | tilawa's anonymous usage counts are off; set `1` to turn them on. |

## Endpoints

CORS is open on `/api/*`.

### `POST /api/recognize`

The request body is the raw audio file (m4a/aac from the iPhone, or anything ffmpeg reads), up to 80 MB.

```sh
curl -X POST --data-binary @prayer.m4a -H "Content-Type: audio/mp4" http://localhost:8787/api/recognize
```

```jsonc
{
  "durationSec": 574.1,
  "model": { "id": "tilawa-v3-full-c16-l256-int8", "tier": "full" },
  "rakahs": [
    {
      "index": 1,
      "segments": [
        { "surah": 1, "fromAyah": 4, "toAyah": 7, "startSec": 45.08, "endSec": 55.88, "isFatiha": true },
        { "surah": 20, "fromAyah": 2, "toAyah": 24, "startSec": 80.8, "endSec": 238.44, "isFatiha": false }
      ]
    }
  ],
  "ayahs": [{ "surah": 1, "ayah": 4, "timeSec": 45.08 }],    // kept locks, in time order
  "dropped": [{ "surah": 112, "ayah": 3, "timeSec": 302.84 }], // locks dropped as likely false hits
  "processingMs": { "decode": 299, "recognize": 17592, "total": 17891 }
}
```

`startSec` / `endSec` are the times of the first and last lock in the segment. Errors: `400` empty body,
`413` too large, `422` audio ffmpeg can't decode, `500` recognition failed. Recordings are processed one
at a time; the temp files are deleted after each request.

How the summary is built (`src/summarize.ts`):

1. tilawa's locked positions, deduplicated when the same ayah repeats back to back.
2. Runs of consecutive locks in one surah are split into segments. A forward step that skips up to 8
   ayahs is filled in (87:3 then 87:6 gives 87:3-6); a step back or a bigger jump starts a new segment.
3. Likely false hits are dropped: a weak segment (one ayah, or two ayahs locked more than 60 s apart) in
   a surah with no stronger segment in the prayer; a one-ayah run sandwiched inside another surah; a
   one-ayah jump inside a longer run. Al-Fatiha is exempt from the first two.
4. Segments are rebuilt without the dropped locks, so a run split by a stray hit joins back up.
5. Each Al-Fatiha segment starts a new rak'ah; anything before the first Fatiha is rak'ah 1.

### `GET /api/passage?surah=87&from=1&to=19&translation=20`

`from` defaults to 1, `to` to the end of the surah (clamped to the surah's length). `translation` is a
translation id (default `20`, Sahih International) or `none`. Responses are cached in memory.

```jsonc
{
  "surah": {
    "number": 87, "nameSimple": "Al-A'la", "nameArabic": "الأعلى", "translatedName": "The Most High",
    "revelationPlace": "makkah", "versesCount": 19
  },
  "verses": [
    { "ayah": 1, "key": "87:1", "textUthmani": "سَبِّحِ ٱسْمَ رَبِّكَ ٱلْأَعْلَى", "translation": "Exalt the name of your Lord, the Most High," }
  ]
}
```

It calls the Content API's `GET /chapters/{id}` and `GET /verses/by_chapter/{id}`
(`fields=text_uthmani`, `translations=<id>`, `per_page=50`, only the pages that cover the range), with an
OAuth2 client-credentials token cached until a minute before it expires and one retry on `401`.
Footnote markers (`<sup>…</sup>`) and other tags are stripped from translations.

### `GET /api/health`

```json
{ "ok": true, "model": { "tier": "full", "ready": true, "error": null }, "quranSource": "quran-foundation", "quranEnv": "production" }
```

`quranSource` is `quran.com-public` when the QF credentials aren't set.

## Credits

- Recitation tracking: [Tilawa (tilawa.dev)](https://tilawa.dev), `@tilawa/core` (MIT); the v3 models are CC BY 4.0.
- [ONNX Runtime](https://onnxruntime.ai) (`onnxruntime-node`), MIT.
- Quran text and translations: [Quran Foundation Content API](https://api-docs.quran.foundation)
  (Sahih International translation by default).
- [Hono](https://hono.dev), MIT. [FFmpeg](https://ffmpeg.org) for audio decoding.
