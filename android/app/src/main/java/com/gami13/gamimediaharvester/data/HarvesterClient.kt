package com.gami13.gamimediaharvester.data

import android.content.Context
import android.net.Uri
import android.os.Environment
import android.provider.MediaStore
import androidx.core.content.contentValuesOf
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

@Serializable
data class HealthResponse(
    val status: String = "",
    val version: String = "",
    val ytDlpVersion: String = "",
    val cacheItems: Long = 0,
    val authRequired: Boolean = false,
    val cookiesConfigured: Boolean = false,
)

@Serializable
data class MediaItem(
    val id: String = "",
    val filename: String = "",
    val contentType: String = "video/mp4",
    val sizeBytes: Long = 0,
    val cached: Boolean = false,
    val asGif: Boolean = false,
    val site: String = "",
    val title: String = "",
    val sourceUrl: String = "",
    val downloadUrl: String = "",
)

@Serializable private data class DownloadMediaRequest(val url: String, val asGif: Boolean = false)
@Serializable private data class DownloadMediaResponse(val item: MediaItem? = null)
@Serializable private data class ListCacheRequest(val limit: Int = 20)
@Serializable private data class ListCacheResponse(val items: List<MediaItem> = emptyList())
@Serializable private data class RpcError(val message: String? = null, val error: String? = null)

data class SavedMedia(val item: MediaItem, val uri: Uri)

object HarvesterClient {
    private const val SERVICE_PREFIX = "/harvester.v1.HarvesterService"
    private val URL_REGEX = Regex("""https?://[^\s<>"']+""")
    private val json = Json { ignoreUnknownKeys = true; isLenient = true; coerceInputValues = true }

    fun extractFirstUrl(text: String?): String? =
        text?.let { URL_REGEX.find(it)?.value?.trimEnd('.', ',', ')', ']') }

    fun formatSize(bytes: Long): String = when {
        bytes <= 0 -> ""
        bytes < 1_048_576 -> "${bytes / 1024} KB"
        else -> String.format("%.1f MB", bytes / 1_048_576.0)
    }

    suspend fun health(settings: AppSettings): HealthResponse = postRpc(settings, "Health", "{}")

    suspend fun listCache(settings: AppSettings, limit: Int = 20): List<MediaItem> =
        postRpc<ListCacheResponse>(settings, "ListCache", json.encodeToString(ListCacheRequest(limit))).items

    suspend fun downloadAndSave(context: Context, settings: AppSettings, url: String, asGif: Boolean = false): SavedMedia {
        val item = postRpc<DownloadMediaResponse>(settings, "DownloadMedia", json.encodeToString(DownloadMediaRequest(url, asGif)))
            .item ?: throw IOException("Server returned an empty media item")
        return SavedMedia(item, saveItemToDownloads(context, settings, item))
    }

    suspend fun saveItemToDownloads(context: Context, settings: AppSettings, item: MediaItem): Uri =
        openConnection("${settings.serverUrl.trimEnd('/')}/${item.downloadUrl.trimStart('/')}", settings) { conn ->
            if (conn.responseCode !in 200..299) throw IOException("File download failed (HTTP ${conn.responseCode})")
            val resolver = context.contentResolver
            val values = contentValuesOf(
                MediaStore.Downloads.DISPLAY_NAME to item.filename.ifEmpty { "${item.id}.mp4" },
                MediaStore.Downloads.MIME_TYPE to item.contentType.ifEmpty { "video/mp4" },
                MediaStore.Downloads.RELATIVE_PATH to "${Environment.DIRECTORY_DOWNLOADS}/GamiMediaHarvester",
                MediaStore.Downloads.IS_PENDING to 1,
            )
            val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                ?: throw IOException("Could not create MediaStore entry")
            try {
                resolver.openOutputStream(uri)?.use { out -> conn.inputStream.use { it.copyTo(out) } }
                    ?: throw IOException("Could not open output stream")
                resolver.update(uri, contentValuesOf(MediaStore.Downloads.IS_PENDING to 0), null, null)
                uri
            } catch (e: Exception) {
                resolver.delete(uri, null, null)
                throw e
            }
        }

    private suspend inline fun <reified T> postRpc(settings: AppSettings, procedure: String, body: String): T =
        openConnection("${settings.serverUrl.trimEnd('/')}$SERVICE_PREFIX/$procedure", settings, method = "POST", readTimeoutMs = 300_000) { conn ->
            conn.setRequestProperty("Content-Type", "application/json")
            conn.doOutput = true
            conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            val code = conn.responseCode
            val text = (if (code in 200..299) conn.inputStream else conn.errorStream)?.bufferedReader()?.use { it.readText() }.orEmpty()
            if (code !in 200..299) {
                val err = runCatching { json.decodeFromString<RpcError>(text) }.getOrNull()
                throw IOException(err?.message ?: err?.error ?: "Server error (HTTP $code)")
            }
            json.decodeFromString<T>(text)
        }

    private suspend inline fun <R> openConnection(
        url: String,
        settings: AppSettings,
        method: String = "GET",
        readTimeoutMs: Int = 180_000,
        crossinline block: (HttpURLConnection) -> R,
    ): R = withContext(Dispatchers.IO) {
        val conn = (URL(url).openConnection() as HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = 15_000
            readTimeout = readTimeoutMs
            if (settings.apiKey.isNotEmpty()) setRequestProperty("Authorization", "Bearer ${settings.apiKey}")
        }
        try { block(conn) } finally { conn.disconnect() }
    }
}
