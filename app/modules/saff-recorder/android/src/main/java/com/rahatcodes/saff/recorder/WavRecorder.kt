package com.rahatcodes.saff.recorder

import android.annotation.SuppressLint
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Process
import java.io.File
import java.io.RandomAccessFile
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.concurrent.thread
import kotlin.math.log10
import kotlin.math.sqrt

/**
 * Records the microphone to a 16 kHz mono 16-bit WAV that can be read while it grows. The sizes in the header stay 0
 * until the end: readers then take the file's real length, and a recording cut off by a crash is still recoverable.
 */
class WavRecorder(
  private val file: File,
  private val maxSeconds: Int,
  /** Called on the recording thread, every TICK_SEC seconds of audio and once when the recording ends by itself. */
  private val onTick: (WavRecorder) -> Unit
) {
  @Volatile private var running = false
  @Volatile private var bytes = 0L

  /** Loudness of the last 100 ms, in dBFS. */
  @Volatile var levelDb = SILENCE_DB
    private set

  /** The recording ended without stop(): the limit was reached, or the microphone was lost. */
  @Volatile var ended = false
    private set

  private var worker: Thread? = null

  val durationMillis: Long
    get() = bytes * 1000 / BYTE_RATE

  /** Opens the microphone and starts writing. Throws if the microphone can't be opened. */
  fun start() {
    val mic = openMic()
    val out = try {
      file.parentFile?.mkdirs()
      RandomAccessFile(file, "rw").apply {
        setLength(0)
        write(header(0))
      }
    } catch (e: Exception) {
      mic.release()
      throw e
    }
    running = true
    worker = thread(name = "saff-recorder") {
      Process.setThreadPriority(Process.THREAD_PRIORITY_URGENT_AUDIO)
      record(mic, out)
    }
  }

  /** Stops and closes the file. Safe to call twice. */
  fun stop() {
    running = false
    worker?.join(5000)
    worker = null
  }

  /** Stops from outside JS (Saff was swiped away), and reports it as a recording that ended by itself. */
  fun end() {
    if (!running) return
    stop()
    ended = true
    onTick(this)
  }

  private fun record(firstMic: AudioRecord, out: RandomAccessFile) {
    var mic: AudioRecord? = firstMic
    val buffer = ByteArray(BYTE_RATE / 10)
    var nextTick = TICK_SEC * BYTE_RATE
    var failures = 0
    try {
      while (running && bytes < maxSeconds.toLong() * BYTE_RATE) {
        val n = mic?.read(buffer, 0, buffer.size) ?: AudioRecord.ERROR_DEAD_OBJECT
        if (n <= 0) {
          // The audio system restarted or took the microphone away: open it again rather than lose the prayer.
          if (++failures > MAX_FAILURES) break
          mic?.release()
          mic = null
          Thread.sleep(500)
          mic = runCatching { openMic() }.getOrNull()
          continue
        }
        failures = 0
        out.write(buffer, 0, n)
        bytes += n
        levelDb = level(buffer, n)
        if (bytes >= nextTick) {
          nextTick += TICK_SEC * BYTE_RATE
          onTick(this)
        }
      }
    } catch (_: Exception) {
      // e.g. the disk is full: keep what was written.
    } finally {
      mic?.let {
        runCatching { it.stop() }
        it.release()
      }
      runCatching {
        out.seek(0)
        out.write(header(bytes))
        out.fd.sync()
      }
      runCatching { out.close() }
      levelDb = SILENCE_DB
      if (running) {
        running = false
        ended = true
        onTick(this)
      }
    }
  }

  @SuppressLint("MissingPermission") // asked for in JS before start; without it the state check below fails
  private fun openMic(): AudioRecord {
    val min = AudioRecord.getMinBufferSize(SAMPLE_RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
    // Two seconds of buffer, so a busy phone doesn't drop audio.
    val mic = AudioRecord(
      MediaRecorder.AudioSource.MIC,
      SAMPLE_RATE,
      AudioFormat.CHANNEL_IN_MONO,
      AudioFormat.ENCODING_PCM_16BIT,
      maxOf(min, 2 * BYTE_RATE)
    )
    try {
      check(mic.state == AudioRecord.STATE_INITIALIZED) { "The microphone couldn't be opened." }
      mic.startRecording()
      check(mic.recordingState == AudioRecord.RECORDSTATE_RECORDING) { "Another app is using the microphone." }
    } catch (e: Exception) {
      mic.release()
      throw e
    }
    return mic
  }

  private fun level(pcm: ByteArray, n: Int): Double {
    val samples = ByteBuffer.wrap(pcm, 0, n).order(ByteOrder.LITTLE_ENDIAN).asShortBuffer()
    var sum = 0.0
    val count = samples.remaining()
    if (count == 0) return SILENCE_DB
    while (samples.hasRemaining()) {
      val s = samples.get() / 32768.0
      sum += s * s
    }
    val rms = sqrt(sum / count)
    return if (rms > 0) maxOf(SILENCE_DB, 20 * log10(rms)) else SILENCE_DB
  }

  private fun header(dataBytes: Long): ByteArray =
    ByteBuffer.allocate(44).order(ByteOrder.LITTLE_ENDIAN).apply {
      put("RIFF".toByteArray())
      putInt(if (dataBytes > 0) (36 + dataBytes).toInt() else 0)
      put("WAVEfmt ".toByteArray())
      putInt(16)
      putShort(1) // PCM
      putShort(1) // mono
      putInt(SAMPLE_RATE)
      putInt(BYTE_RATE)
      putShort(2)
      putShort(16)
      put("data".toByteArray())
      putInt(dataBytes.toInt())
    }.array()

  companion object {
    const val SAMPLE_RATE = 16000
    const val BYTE_RATE = SAMPLE_RATE * 2
    const val TICK_SEC = 5L
    const val SILENCE_DB = -160.0
    private const val MAX_FAILURES = 20
  }
}
