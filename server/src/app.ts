import { createWriteStream } from "node:fs";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream as WebReadableStream } from "node:stream/web";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { serveStatic } from "@hono/node-server/serve-static";
import { AudioDecodeError, loadModel, recognizeWav, TIER, toWav16k, withTempDir } from "./recognize.ts";
import { PassageError, QuranSource, SAHIH_INTERNATIONAL } from "./quran.ts";
import { summarize } from "./summarize.ts";

export const MAX_UPLOAD_BYTES = 80 * 1024 * 1024;

class TooLarge extends Error {}

/** Streams a request body to `path`, failing once it passes `limit` bytes. Returns the byte count. */
async function saveBody(body: ReadableStream<Uint8Array>, path: string, limit: number): Promise<number> {
  let bytes = 0;
  const counter = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      bytes += chunk.length;
      cb(bytes > limit ? new TooLarge() : null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(body as WebReadableStream<Uint8Array>), counter, createWriteStream(path));
  return bytes;
}

export function createApp(quran: QuranSource = QuranSource.fromEnv()) {
  const app = new Hono();
  let modelReady = false;
  let modelError: string | null = null;
  loadModel().then(
    () => (modelReady = true),
    (err: Error) => {
      modelError = err.message;
      console.error("[tilawa] model failed to load:", err);
    },
  );

  app.use("/api/*", cors());

  app.get("/api/health", (c) =>
    c.json({
      ok: true,
      model: { tier: TIER, ready: modelReady, error: modelError },
      quranSource: quran.source,
      quranEnv: quran.env,
    }),
  );

  app.post("/api/recognize", async (c) => {
    const body = c.req.raw.body;
    if (!body) return c.json({ error: "Send the audio file as the request body." }, 400);
    const t0 = performance.now();
    try {
      return await withTempDir(async (dir) => {
        const input = join(dir, "upload");
        const wav = join(dir, "audio.wav");
        const bytes = await saveBody(body, input, MAX_UPLOAD_BYTES);
        if (bytes === 0) return c.json({ error: "Empty request body." }, 400);
        await toWav16k(input, wav);
        const t1 = performance.now();
        const rec = await recognizeWav(wav);
        const t2 = performance.now();
        const summary = summarize(rec.locks);
        const processingMs = { decode: Math.round(t1 - t0), recognize: Math.round(t2 - t1), total: Math.round(t2 - t0) };
        console.log(
          `[recognize] ${(bytes / 1e6).toFixed(1)} MB, ${rec.durationSec}s audio, ${rec.locks.length} locks, ` +
            `${summary.rakahs.length} rak'ahs, ${processingMs.total} ms`,
        );
        return c.json({
          durationSec: rec.durationSec,
          model: rec.model,
          rakahs: summary.rakahs,
          ayahs: summary.ayahs.map(({ surah, ayah, timeSec }) => ({ surah, ayah, timeSec })),
          dropped: summary.dropped,
          processingMs,
        });
      });
    } catch (err) {
      if (err instanceof TooLarge) return c.json({ error: `Audio is over ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.` }, 413);
      if (err instanceof AudioDecodeError) return c.json({ error: "Could not decode the audio.", detail: err.message }, 422);
      console.error("[recognize] failed:", err);
      return c.json({ error: "Recognition failed." }, 500);
    }
  });

  app.get("/api/passage", async (c) => {
    const num = (name: string) => {
      const v = c.req.query(name);
      return v === undefined || v === "" ? undefined : Number(v);
    };
    const surah = num("surah");
    const from = num("from") ?? 1;
    const to = num("to") ?? (surah !== undefined ? 999 : undefined);
    const tr = c.req.query("translation");
    const translation = tr === "none" ? null : tr ? Number(tr) : SAHIH_INTERNATIONAL;
    if (surah === undefined || to === undefined) return c.json({ error: "surah is required" }, 400);
    if (translation !== null && !Number.isInteger(translation)) {
      return c.json({ error: "translation must be a translation id or 'none'" }, 400);
    }
    try {
      return c.json(await quran.passage(surah, from, to, translation));
    } catch (err) {
      if (err instanceof PassageError) {
        if (err.status >= 500) console.error("[passage]", err.message);
        return c.json({ error: err.message }, err.status as 400 | 404 | 502);
      }
      console.error("[passage] failed:", err);
      return c.json({ error: "Passage lookup failed." }, 502);
    }
  });

  // The web app (web/dist), served from the same origin so it can call /api without CORS.
  // WEB_DIST is relative to the working directory.
  const webDist = process.env.WEB_DIST ?? "../web/dist";
  app.use("/*", serveStatic({ root: webDist }));
  app.get("/*", serveStatic({ root: webDist, path: "index.html" }));

  return app;
}
