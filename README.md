# Saff

> **BuildGood judges:** the hackathon submission is commit
> [`eb252a3`](https://github.com/Rahat-ch/saff/tree/eb252a35389b6a0c94ae0f46e72c986add507a52) (13 December 2026).
> Everything after it, including the Android app, was built after the deadline.

Hear, understand, and reflect on what the imam recites.

You pray behind the imam and don't always catch what he recited. Tap **Start prayer** right before the takbir,
lock your phone, and pray. After the salam, Saff shows each rak'ah and every surah and ayah the imam recited,
with the Arabic, the English meaning, and a place to write a reflection.

Built during the [BuildGood](https://build.launchgood.com/) hackathon, December 2026 (Quran track).

## What's here

| Folder | What it is |
|---|---|
| `app/` | iPhone app (Expo / React Native). Records the prayer with the screen locked and recognizes it **on the phone** with Tilawa's model while it is recorded (no server, works offline after a one-time 34 MB download), so results are ready a second or two after the salam. In Fajr, Maghrib, Isha and Jumu'ah it stops listening by itself about 90 s after the recited rak'ahs (never in Tarawih, Qiyam, Eid or Ramadan nights; a setting turns it off). Home Screen widget, Lock Screen widgets and an iOS 18 Control Center / Action Button control start a prayer with one tap (`app/targets/widget`). On the [App Store](https://apps.apple.com/app/saff-prayer-companion/id6845892912). |
| `web/` | Browser version, fully client-side, with the same features as the app: record or upload a prayer (or try the sample, a real Fajr at the Islamic Center of Frisco shared with the imam's permission), see what was recited, read it one ayah at a time, read others' reflections from QuranReflect, write your own and share it with Quran ID. Prayers are kept in the browser. Live at [trysaff.com/app](https://trysaff.com/app/), with the landing page at [trysaff.com](https://trysaff.com/). |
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

- **Quran text and translation:** [Quran Foundation](https://quran.foundation) Content API (production), through `worker/`;
  English translation by M.A.S. Abdel Haleem. Quran text comes from nowhere else.
- **Quran reference text:** [Tanzil](https://tanzil.net) (through Tilawa's reference).
- **Runtime:** ONNX Runtime (MIT), Expo, React Native, Cloudflare Workers. The iOS build fixes for
  onnxruntime-react-native (`app/plugins/`) follow Tilawa's documentation.
- **Widget tooling:** [@bacons/apple-targets](https://github.com/EvanBacon/expo-apple-targets).

## Prior work and tools (disclosure)

- Before the event, I researched the idea and evaluated speech models on mosque recordings in a separate, private
  folder. No code or recordings from it are in this repo. The accuracy test in `docs/` was run during the event,
  using that earlier evaluation tool and its labelled recordings.
- Built with Claude Code (AI coding assistant).
