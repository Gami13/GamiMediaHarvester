package com.gami13.gamimediaharvester.data

import android.content.Context
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map

private val Context.dataStore by preferencesDataStore(name = "harvester_settings")

data class AppSettings(
    val serverUrl: String = DEFAULT_SERVER_URL,
    val apiKey: String = "",
) {
    companion object {
        const val DEFAULT_SERVER_URL = "https://download.gami.ovh"
    }
}

class SettingsStore(private val context: Context) {
    private val keyServerUrl = stringPreferencesKey("server_url")
    private val keyApiKey = stringPreferencesKey("api_key")

    val flow: Flow<AppSettings> = context.dataStore.data.map { prefs ->
        AppSettings(
            serverUrl = (prefs[keyServerUrl] ?: AppSettings.DEFAULT_SERVER_URL).trim().trimEnd('/'),
            apiKey = (prefs[keyApiKey] ?: "").trim(),
        )
    }

    suspend fun current(): AppSettings = flow.first()

    suspend fun save(serverUrl: String, apiKey: String) {
        val cleanUrl = serverUrl.trim().trimEnd('/').ifEmpty { AppSettings.DEFAULT_SERVER_URL }
        context.dataStore.edit { prefs ->
            prefs[keyServerUrl] = cleanUrl
            prefs[keyApiKey] = apiKey.trim()
        }
    }
}
