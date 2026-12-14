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
        getSystemService(NotificationManager::class.java).createNotificationChannel(
            NotificationChannel(CHANNEL_ID, getString(R.string.notif_channel_name), NotificationManager.IMPORTANCE_DEFAULT)
        )
    }

    fun showToast(message: String) = mainHandler.post { Toast.makeText(this, message, Toast.LENGTH_SHORT).show() }

    private fun notify(id: Int, icon: Int, title: String, text: String, ongoing: Boolean = false, intent: PendingIntent? = null) {
        val builder = NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(icon).setContentTitle(title).setContentText(text)
            .setOngoing(ongoing).setAutoCancel(!ongoing)
        if (ongoing) builder.setProgress(0, 0, true)
        if (intent != null) builder.setContentIntent(intent)
        getSystemService(NotificationManager::class.java).notify(id, builder.build())
    }

    fun harvestInBackground(url: String, asGif: Boolean = false) {
        val id = notifIds.incrementAndGet()
        showToast(getString(R.string.toast_downloading))
        notify(id, android.R.drawable.stat_sys_download, getString(R.string.notif_downloading_title), url, ongoing = true)

        scope.launch {
            runCatching { HarvesterClient.downloadAndSave(this@HarvesterApp, settings.current(), url, asGif) }
                .onSuccess { saved ->
                    val open = Intent(Intent.ACTION_VIEW).setDataAndType(saved.uri, saved.item.contentType)
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
                    val pi = PendingIntent.getActivity(this@HarvesterApp, id, open, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
                    val label = if (saved.item.asGif) "GIF" else "Video"
                    notify(id, android.R.drawable.stat_sys_download_done, getString(R.string.notif_saved_title, label), getString(R.string.notif_saved_body, saved.item.filename), intent = pi)
                    showToast(getString(R.string.toast_saved, saved.item.filename))
                }
                .onFailure { err ->
                    val msg = err.message ?: err.javaClass.simpleName
                    notify(id, android.R.drawable.stat_notify_error, getString(R.string.notif_failed_title), msg)
                    showToast(getString(R.string.error_generic, msg))
                }
        }
    }

    companion object { const val CHANNEL_ID = "harvester_downloads" }
}
