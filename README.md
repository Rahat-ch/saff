# Saff

Hear, understand, and reflect on what the imam recites.

You pray behind the imam and don't always catch what he recited. Tap **Start prayer** right before the takbir,
lock your phone, and pray. After the salam, Saff shows each rak'ah and every surah and ayah the imam recited,
with the Arabic, the English meaning, and a place to write a reflection.

Built during the [BuildGood](https://build.launchgood.com/) hackathon, December 2026 (Quran track).

## What's here

| Folder | What it is |
|---|---|
| `app/` | iPhone app (Expo / React Native). Records the prayer with the screen locked and recognizes it **on the phone** with Tilawa's model while it is recorded (no server, works offline after a one-time 34 MB download), so results are ready a second or two after the salam. In Fajr, Maghrib, Isha and Jumu'ah it stops listening by itself about 90 s after the recited rak'ahs (never in Tarawih, Qiyam, Eid or Ramadan nights; a setting turns it off). Home Screen widget, Lock Screen widgets and an iOS 18 Control Center / Action Button control start a prayer with one tap (`app/targets/widget`). Public beta: [TestFlight](https://testflight.apple.com/join/ZXwh3t9t). |
| `web/` | Browser version, fully client-side: record or upload a prayer and see what was recited. Live at [rahat-ch.github.io/saff/app](https://rahat-ch.github.io/saff/app/), with the landing page at [rahat-ch.github.io/saff](https://rahat-ch.github.io/saff/). |
| `worker/` | A tiny Cloudflare Worker that serves Quran text and translation from the Quran Foundation Content API, so the API secret never ships in an app. The only network piece. |
| `server/` | The first version's Node server (recognition + Quran text). Retired: kept for reference. |
| `docs/` | Research and the model accuracy test. |

## Accuracy

On 20 real mosque recordings (8 recorded on a phone in the congregation), Tilawa's model caught 89–94% of the
ayahs recited on phone recordings, with about 98% precision. See [`docs/model-gate-2026-12-10.md`](docs/model-gate-2026-12-10.md).

## Run it

```sh
cd web && npm install && npm run dev                      # browser version
cd app && npm install --force && npx expo run:ios        # iPhone app (see docs/PLAN-on-device.md for device builds)
cd worker && npm install && npm run dev                   # Quran text Worker; QF credentials in worker/.dev.vars
```

The app and web read Quran text from `EXPO_PUBLIC_QURAN_URL` / `VITE_QURAN_URL` (default: the deployed Worker).

## Credits

**Saff is built on [Tilawa](https://tilawa.dev)** by Yazin ([@yazinsai](https://github.com/yazinsai),
[github.com/yazinsai/tilawa](https://github.com/yazinsai/tilawa)). Tilawa's speech model and tracker do the work of
hearing the recitation and finding where it is in the Quran; Saff runs them over a whole congregational prayer and
turns the result into rak'ahs, surahs and ayahs. `@tilawa/core` is MIT licensed; the v3 models are CC BY 4.0,
credited as "Tilawa (tilawa.dev)" with the sources listed in its
[model card](https://github.com/yazinsai/tilawa/blob/main/docs/model-card.md).

Also used:

- **Quran text and translation:** [Quran Foundation](https://quran.foundation) Content API, through `worker/`;
  English translation by M.A.S. Abdel Haleem (the one translation on QF's pre-live environment). Until production
  access is approved, surahs pre-live doesn't hold come from the public api.quran.com API.
- **Quran reference text:** [Tanzil](https://tanzil.net) (through Tilawa's reference).
- **Runtime:** ONNX Runtime (MIT), Expo, React Native, Cloudflare Workers. The iOS build fixes for
  onnxruntime-react-native (`app/plugins/`) follow Tilawa's documentation.
- **Widget tooling:** [@bacons/apple-targets](https://github.com/EvanBacon/expo-apple-targets).

## Prior work and tools (disclosure)

- Before the event, I researched the idea and evaluated speech models on mosque recordings in a separate, private
  folder. No code or recordings from it are in this repo. The accuracy test in `docs/` was run during the event,
  using that earlier evaluation tool and its labelled recordings.
- Built with Claude Code (AI coding assistant).
