# Saff

Hear, understand, and reflect on what the imam recites.

You pray behind the imam and don't always catch what he recited. Tap **Start prayer** as you join the row,
lock your phone, and pray. After the salam, Saff shows each rak'ah and every surah and ayah the imam recited,
with the Arabic, the English meaning, and a place to write a reflection.

Built during the [BuildGood](https://build.launchgood.com/) hackathon, December 2026 (Quran track).

## What's here

| Folder | What it is |
|---|---|
| `app/` | iPhone app (Expo / React Native). Records the whole prayer with the screen locked, then shows the results. Home Screen widget, Lock Screen widgets and an iOS 18 Control Center / Action Button control start a prayer with one tap (`app/targets/widget`). |
| `server/` | Recognizes the recitation in a recording with Tilawa's speech model, groups it by rak'ah, and serves Quran text and translations from the Quran Foundation Content API. Also serves the web app. |
| `web/` | Browser version: record or upload a prayer and see what was recited. |
| `docs/` | Research and the model accuracy test. |

## Accuracy

On 20 real mosque recordings (8 recorded on a phone in the congregation), Tilawa's model caught 89–94% of the
ayahs recited on phone recordings, with about 98% precision. See [`docs/model-gate-2026-12-10.md`](docs/model-gate-2026-12-10.md).

## Run it

```sh
cd server && npm install && npm start      # http://localhost:8787 (needs Node 24 and ffmpeg)
cd web && npm install && npm run build     # served by the server at /
cd app && npm install && npx expo run:ios  # set EXPO_PUBLIC_API_URL to the server's URL
```

Set `QF_CLIENT_ID` and `QF_CLIENT_SECRET` for the Quran Foundation API. See `server/README.md`.

## Credits

**Saff is built on [Tilawa](https://tilawa.dev)** by Yazin ([@yazinsai](https://github.com/yazinsai),
[github.com/yazinsai/tilawa](https://github.com/yazinsai/tilawa)). Tilawa's speech model and tracker do the work of
hearing the recitation and finding where it is in the Quran; Saff runs them over a whole congregational prayer and
turns the result into rak'ahs, surahs and ayahs. `@tilawa/core` is MIT licensed; the v3 models are CC BY 4.0,
credited as "Tilawa (tilawa.dev)" with the sources listed in its
[model card](https://github.com/yazinsai/tilawa/blob/main/docs/model-card.md).

Also used:

- **Quran text and translation:** [Quran Foundation](https://quran.foundation) Content API; Sahih International English translation.
- **Quran reference text:** [Tanzil](https://tanzil.net) (through Tilawa's reference).
- **Runtime:** ONNX Runtime (MIT), Expo, React Native, Hono.
- **Widget tooling:** [@bacons/apple-targets](https://github.com/EvanBacon/expo-apple-targets).

## Prior work and tools (disclosure)

- Before the event, I researched the idea and evaluated speech models on mosque recordings in a separate, private
  folder. No code or recordings from it are in this repo. The accuracy test in `docs/` was run during the event,
  using that earlier evaluation tool and its labelled recordings.
- Built with Claude Code (AI coding assistant).
