# saff-quran (Cloudflare Worker)

Quran text and translation for Saff, from the [Quran Foundation](https://quran.foundation) Content API.
Recognition runs on the phone or in the browser; this Worker exists only so the QF `client_secret` never ships in an app.

- `GET /passage?surah=87&from=1&to=19` → `{ surah, verses: [{ ayah, key, textUthmani, translation }] }`
- `GET /health` → which source and translation are in use

Responses carry `X-Saff-Source`. Quran text only ever comes from the Quran Foundation Content API: if QF can't
answer, the Worker returns an error rather than use another source. Answers are cached at the edge for 7 days, the
longest QF's terms allow.

```sh
npm install
npm run dev        # local, reads .dev.vars (QF_CLIENT_ID, QF_CLIENT_SECRET, QF_ENV)
npm test
npm run deploy     # then, once: npx wrangler secret put QF_CLIENT_ID / QF_CLIENT_SECRET
```

`QF_ENV` (`production`) and `QF_TRANSLATION` (85, M.A.S. Abdel Haleem) are in `wrangler.jsonc`.
