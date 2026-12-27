package com.rahatcodes.saff.recorder

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import java.io.File

/**
 * Keeps the microphone and the processor on while a prayer is recorded with the screen locked. Android silences the
 * microphone of an app in the background unless it runs a foreground service of type "microphone" with a notification.
 */
class RecorderService : Service() {
  private var wakeLock: PowerManager.WakeLock? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val path = intent?.getStringExtra(EXTRA_PATH)
    val started = onStarted
    onStarted = null
    if (path == null) {
      stopSelf()
      return START_NOT_STICKY
    }
    val maxSeconds = intent.getIntExtra(EXTRA_MAX_SECONDS, 1800)
    try {
      ServiceCompat.startForeground(
        this,
        NOTIFICATION_ID,
        notification(),
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE else 0
      )
      wakeLock = (getSystemService(Context.POWER_SERVICE) as PowerManager)
        .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "saff:listening")
        .apply { acquire((maxSeconds + 120) * 1000L) }
      val next = WavRecorder(File(path), maxSeconds) { onTick?.invoke(it) }
      next.start()
      recorder = next
      started?.invoke(null)
    } catch (e: Exception) {
      shutDown()
      started?.invoke(e)
    }
    return START_NOT_STICKY
  }

  /** Swiping Saff away ends the recording, like closing the app does on iPhone. It is analyzed at the next launch. */
  override fun onTaskRemoved(rootIntent: Intent?) {
    recorder?.end()
    shutDown()
  }

  override fun onDestroy() {
    finish()
    super.onDestroy()
  }

  private fun shutDown() {
    finish()
    ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  private fun finish() {
    recorder?.stop()
    wakeLock?.let { if (it.isHeld) it.release() }
    wakeLock = null
  }

  private fun notification(): Notification {
    val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL, "Listening", NotificationManager.IMPORTANCE_LOW).apply {
          description = "Shown while Saff listens to a prayer"
          setShowBadge(false)
          enableVibration(false)
          setSound(null, null)
        }
      )
    }
    val open = packageManager.getLaunchIntentForPackage(packageName)?.let {
      PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }
    return NotificationCompat.Builder(this, CHANNEL)
      .setContentTitle("Saff is listening")
      .setContentText("Tap when the prayer is finished")
      .setSmallIcon(R.drawable.saff_listening)
      .setContentIntent(open)
      .setOngoing(true)
      .setSilent(true)
      .setCategory(NotificationCompat.CATEGORY_SERVICE)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
      .setUsesChronometer(true)
      .build()
  }

  companion object {
    private const val CHANNEL = "saff_listening"
    private const val NOTIFICATION_ID = 5717
    private const val EXTRA_PATH = "path"
    private const val EXTRA_MAX_SECONDS = "maxSeconds"

    /** The recording in progress, or the last one until it is collected by stop(). */
    @Volatile var recorder: WavRecorder? = null

    @Volatile var onTick: ((WavRecorder) -> Unit)? = null

    @Volatile private var onStarted: ((Exception?) -> Unit)? = null

    /** `started` gets null once the microphone is recording, or what went wrong. Call with Saff on screen. */
    fun start(context: Context, path: String, maxSeconds: Int, started: (Exception?) -> Unit) {
      onStarted = started
      val intent = Intent(context, RecorderService::class.java)
        .putExtra(EXTRA_PATH, path)
        .putExtra(EXTRA_MAX_SECONDS, maxSeconds)
      try {
        context.startService(intent)
      } catch (e: Exception) {
        onStarted = null
        started(e)
      }
    }

    /** Ends the recording, closes the file and removes the notification. Returns the length in milliseconds. */
    fun stop(context: Context): Long {
      val last = recorder
      last?.stop()
      recorder = null
      context.stopService(Intent(context, RecorderService::class.java))
      return last?.durationMillis ?: 0
    }
  }
}
