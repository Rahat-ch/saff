// 16-bit PCM WAV reading for the recognizer. Pure functions, tested in test/wav.test.ts.

export type WavInfo = { sampleRate: number; channels: number; dataStart: number; dataBytes: number };

/** Finds the format and the PCM data in a 16-bit WAV. Walks chunks: iOS writes a padding (FLLR) chunk first. */
export function parseWavHeader(head: Uint8Array, fileSize: number): WavInfo {
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const tag = (o: number) => String.fromCharCode(head[o]!, head[o + 1]!, head[o + 2]!, head[o + 3]!);
  if (head.length < 12 || tag(0) !== "RIFF" || tag(8) !== "WAVE") throw new Error("Not a WAV recording");
  let fmt: { format: number; channels: number; sampleRate: number; bits: number } | null = null;
  let off = 12;
  while (off + 8 <= head.length) {
    const id = tag(off);
    const size = view.getUint32(off + 4, true);
    if (id === "fmt ") {
      fmt = {
        format: view.getUint16(off + 8, true),
        channels: view.getUint16(off + 10, true),
        sampleRate: view.getUint32(off + 12, true),
        bits: view.getUint16(off + 22, true),
      };
    } else if (id === "data") {
      if (!fmt) throw new Error("WAV has no format chunk");
      // WAVE_FORMAT_EXTENSIBLE (0xFFFE) carries PCM too.
      if ((fmt.format !== 1 && fmt.format !== 0xfffe) || fmt.bits !== 16) throw new Error("Expected 16-bit PCM audio");
      const dataStart = off + 8;
      // A recording cut off mid-prayer can have a stale size; the file's real length wins.
      const available = fileSize - dataStart;
      const dataBytes = size > 0 && size <= available ? size : available;
      return { sampleRate: fmt.sampleRate, channels: fmt.channels, dataStart, dataBytes };
    }
    off += 8 + size + (size % 2);
  }
  throw new Error("WAV has no audio data");
}

/** 16-bit little-endian PCM (interleaved) to mono float samples in [-1, 1). */
export function pcm16ToMono(bytes: Uint8Array, channels: number): Float32Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength - (bytes.byteLength % (2 * channels)));
  const frames = view.byteLength / (2 * channels);
  const out = new Float32Array(frames);
  for (let i = 0, o = 0; i < frames; i++) {
    let s = 0;
    for (let c = 0; c < channels; c++, o += 2) s += view.getInt16(o, true);
    out[i] = s / channels / 32768;
  }
  return out;
}
