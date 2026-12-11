# saff-quran (Cloudflare Worker)

Quran text and translation for Saff, from the [Quran Foundation](https://quran.foundation) Content API.
Recognition runs on the phone or in the browser; this Worker exists only so the QF `client_secret` never ships in an app.

- `GET /passage?surah=87&from=1&to=19` → `{ surah, verses: [{ ayah, key, textUthmani, translation }] }`
- `GET /health` → which source and translation are in use

Responses carry `X-Saff-Source`. If QF can't serve a passage (pre-live only holds surahs 1 and 2), the Worker falls
back to the public api.quran.com v4 API, which has the same shapes, with the same translation. QF answers are cached
at the edge for 30 days.

```sh
npm install
npm run dev        # local, reads .dev.vars (QF_CLIENT_ID, QF_CLIENT_SECRET, QF_ENV)
npm test
npm run deploy     # then, once: npx wrangler secret put QF_CLIENT_ID / QF_CLIENT_SECRET
```

`QF_ENV` and `QF_TRANSLATION` are in `wrangler.jsonc`. Pre-live's only English translation is 85 (M.A.S. Abdel
Haleem). When production access is approved: set `QF_ENV` to `production`, put the production credentials, and check
whether 20 (Sahih International) is offered.
