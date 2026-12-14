package com.gami13.gamimediaharvester.data

import android.content.Context
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map

private val Context.dataStore by preferencesDataStore("harvester_settings")
private val KEY_URL = stringPreferencesKey("server_url")
private val KEY_API = stringPreferencesKey("api_key")

data class AppSettings(val serverUrl: String = DEFAULT_SERVER_URL, val apiKey: String = "") {
    companion object { const val DEFAULT_SERVER_URL = "https://download.gami.ovh" }
}

class SettingsStore(private val context: Context) {
    val flow = context.dataStore.data.map { p ->
        AppSettings((p[KEY_URL] ?: AppSettings.DEFAULT_SERVER_URL).trim().trimEnd('/'), (p[KEY_API] ?: "").trim())
    }

    suspend fun current(): AppSettings = flow.first()

    suspend fun save(serverUrl: String, apiKey: String) {
        context.dataStore.edit { p ->
            p[KEY_URL] = serverUrl.trim().trimEnd('/').ifEmpty { AppSettings.DEFAULT_SERVER_URL }
            p[KEY_API] = apiKey.trim()
        }
    }
}
