package com.rahatcodes.saff.recorder

import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class SaffRecorderModule : Module() {
  private val context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("SaffRecorder")

    // Sent every 5 seconds of audio, with the screen locked too. JS timers stop when Saff leaves the screen.
    Events("onTick")

    OnCreate {
      // A recording left by an earlier run of the app: close it, so it is recovered like any interrupted prayer.
      appContext.reactContext?.let { RecorderService.stop(it) }
      RecorderService.onTick = { sendEvent("onTick", state(it)) }
    }

    OnDestroy {
      RecorderService.onTick = null
      appContext.reactContext?.let { RecorderService.stop(it) }
    }

    AsyncFunction("start") { path: String, maxSeconds: Int, promise: Promise ->
      if (RecorderService.recorder != null) {
        promise.reject(CodedException("ERR_SAFF_RECORDER", "Saff is already listening.", null))
        return@AsyncFunction
      }
      RecorderService.start(context, path, maxSeconds) { error ->
        if (error == null) {
          promise.resolve(null)
        } else {
          promise.reject(CodedException("ERR_SAFF_RECORDER", error.message ?: "The microphone couldn't be started.", error))
        }
      }
    }

    AsyncFunction("stop") {
      RecorderService.stop(context).toDouble()
    }

    Function("getState") {
      state(RecorderService.recorder)
    }

    // Lets JS give way to other work without a timer (setTimeout never fires with the screen locked).
    AsyncFunction("nextTick") { }
  }

  private fun state(r: WavRecorder?) = mapOf(
    "durationMillis" to (r?.durationMillis ?: 0L).toDouble(),
    "metering" to (r?.levelDb ?: WavRecorder.SILENCE_DB),
    "ended" to (r?.ended ?: false)
  )
}
