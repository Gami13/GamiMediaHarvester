package com.gami13.gamimediaharvester

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.widget.Toast
import androidx.core.app.NotificationCompat
import com.gami13.gamimediaharvester.data.HarvesterClient
import com.gami13.gamimediaharvester.data.SettingsStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import java.util.concurrent.atomic.AtomicInteger

class HarvesterApp : Application() {
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    lateinit var settings: SettingsStore
        private set

    private val mainHandler = Handler(Looper.getMainLooper())
    private val notifIds = AtomicInteger(1000)

    override fun onCreate() {
        super.onCreate()
        settings = SettingsStore(this)
        val channel = NotificationChannel(
            CHANNEL_ID,
            getString(R.string.notif_channel_name),
            NotificationManager.IMPORTANCE_DEFAULT,
        )
        getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }

    fun showToast(message: String) {
        mainHandler.post { Toast.makeText(this, message, Toast.LENGTH_SHORT).show() }
    }

    fun harvestInBackground(url: String, asGif: Boolean = false) {
        val id = notifIds.incrementAndGet()
        val nm = getSystemService(NotificationManager::class.java)

        showToast(getString(R.string.toast_downloading))
        nm.notify(
            id,
            NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(android.R.drawable.stat_sys_download)
                .setContentTitle(getString(R.string.notif_downloading_title))
                .setContentText(url)
                .setOngoing(true)
                .setProgress(0, 0, true)
                .build(),
        )

        scope.launch {
            runCatching {
                val cfg = settings.current()
                HarvesterClient.downloadAndSave(this@HarvesterApp, cfg, url, asGif)
            }.onSuccess { saved ->
                val openIntent = Intent(Intent.ACTION_VIEW).apply {
                    setDataAndType(saved.uri, saved.item.contentType)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
                }
                val pi = PendingIntent.getActivity(
                    this@HarvesterApp,
                    id,
                    openIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
                )
                val label = if (saved.item.asGif) "GIF" else "Video"
                nm.notify(
                    id,
                    NotificationCompat.Builder(this@HarvesterApp, CHANNEL_ID)
                        .setSmallIcon(android.R.drawable.stat_sys_download_done)
                        .setContentTitle(getString(R.string.notif_saved_title, label))
                        .setContentText(getString(R.string.notif_saved_body, saved.item.filename))
                        .setContentIntent(pi)
                        .setAutoCancel(true)
                        .build(),
                )
                showToast(getString(R.string.toast_saved, saved.item.filename))
            }.onFailure { err ->
                val msg = err.message ?: err.javaClass.simpleName
                nm.notify(
                    id,
                    NotificationCompat.Builder(this@HarvesterApp, CHANNEL_ID)
                        .setSmallIcon(android.R.drawable.stat_notify_error)
                        .setContentTitle(getString(R.string.notif_failed_title))
                        .setContentText(msg)
                        .setAutoCancel(true)
                        .build(),
                )
                showToast(getString(R.string.error_generic, msg))
            }
        }
    }

    companion object {
        const val CHANNEL_ID = "harvester_downloads"
    }
}
