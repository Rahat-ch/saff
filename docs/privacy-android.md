# Saff: Prayer Companion privacy policy

Last updated 28 December 2026

Saff listens to the imam's recitation during your prayer and shows which surahs and ayahs were recited. It was built so that your prayers stay on your phone.

## The microphone

Saff uses the microphone only after you tap Start prayer (in the app, a widget or a control), and stops when you tap Prayer finished. The recording is saved on your phone only, unless you choose to share it yourself.

## Recognition happens on your phone

Saff finds the ayahs with a speech model that runs on the phone itself. Your recording is never uploaded. Once the ayahs are found, the recording is deleted; only the result (surah and ayah numbers, with times) is kept.

## What stays on your phone

- Your prayers' results and the reflections you write. They are not sent anywhere unless you choose to share one (below).
- The recognition model and Quran reference, downloaded once from Saff's GitHub page.
- The Quran text and translation of passages you've seen, so they open offline.

## What goes over the network

- **Model download:** once, from Saff's GitHub page (github.com). Saff turns off the model's anonymous usage counts.
- **Quran text:** to show a passage, Saff asks Saff's own server (a Cloudflare Worker) for that surah and ayah range, for example "surah 87, ayahs 1 to 19". It gets the text and translation from the Quran Foundation. The request contains only those numbers: no audio, no reflections, no account. Like any web request it comes from your IP address, which Cloudflare handles to deliver it; Saff doesn't keep it or tie it to you.

## Sharing a reflection (optional)

If you tap Share on a reflection, Saff asks you to sign in with Quran ID, the Quran Foundation's account. Sign-in happens on the Quran Foundation's own page; Saff's server only completes it, and your sign-in is kept in encrypted storage on your phone (the Keychain on iPhone, the Keystore on Android). The reflection you chose, with the surahs and ayahs it is on, is then saved as a note in your Quran Foundation account and, if you choose, published on QuranReflect under your name. Saff's server passes it along and keeps only whether the share succeeded, for up to 7 days. You can sign out in Saff at any time.

Saff also shows public reflections that others posted on QuranReflect about the ayahs you prayed. Fetching them sends only surah and ayah numbers.

## Deleting your data

Saff: Prayer Companion has no account of its own, and Saff keeps no copy of your prayers or reflections.

- **On your phone:** delete a prayer in the app to remove its result and reflection. Deleting the app removes everything it stored on the phone.
- **Reflections you shared:** these are in your Quran Foundation account, so delete them there, on quran.com or quranreflect.com.
- **Your Quran ID account:** sign in at [quran.com/profile](https://quran.com/profile) and choose to delete your account. The Quran Foundation then removes the account and the personal data with it ([their privacy policy](https://quran.com/privacy)).
- **On Saff's server:** only whether a share succeeded, deleted by itself after 7 days.

## No account needed, no ads or tracking

Saff needs no sign-up (Quran ID is only for sharing), and has no advertising, no analytics and no tracking. Deleting the app deletes everything it stored.

## The web version

The web version at trysaff.com works the same way: recognition runs in your browser, and recordings you upload or make there never leave your device. Your prayers' results and reflections are kept in that browser's storage, and so is your Quran ID sign-in if you share a reflection from the web. Clearing the site's data in your browser deletes them.

## Contact

Questions or concerns: open an issue at [github.com/Rahat-ch/saff](https://github.com/Rahat-ch/saff/issues).
