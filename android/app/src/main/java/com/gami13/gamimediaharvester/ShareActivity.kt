package com.gami13.gamimediaharvester

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import com.gami13.gamimediaharvester.data.HarvesterClient

/**
 * Translucent Share Sheet target: receives a shared URL from X, Reddit, or Instagram,
 * kicks off an automatic download in HarvesterApp's background scope, and finishes immediately.
 */
class ShareActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val app = application as HarvesterApp
        val sharedText = intent?.takeIf { it.action == Intent.ACTION_SEND }?.getStringExtra(Intent.EXTRA_TEXT)
        val url = HarvesterClient.extractFirstUrl(sharedText)
        if (url != null) {
            app.harvestInBackground(url)
        } else {
            app.showToast(getString(R.string.toast_no_url))
        }
        finish()
    }
}
