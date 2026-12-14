package com.gami13.gamimediaharvester

import android.Manifest
import android.content.ClipboardManager
import android.content.pm.PackageManager
import android.os.Bundle
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.appcompat.app.AppCompatDelegate
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.core.os.LocaleListCompat
import com.gami13.gamimediaharvester.data.*
import com.gami13.gamimediaharvester.locales.LocaleCode
import com.gami13.gamimediaharvester.locales.formatName
import com.gami13.gamimediaharvester.locales.toListCompat
import kotlinx.coroutines.launch

class MainActivity : AppCompatActivity() {
    private val notifPermLauncher = registerForActivityResult(ActivityResultContracts.RequestPermission()) {}

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            notifPermLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
        val app = application as HarvesterApp
        setContent {
            val ctx = LocalContext.current
            MaterialTheme(colorScheme = if (isSystemInDarkTheme()) dynamicDarkColorScheme(ctx) else dynamicLightColorScheme(ctx)) {
                HarvesterScreen(app)
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun HarvesterScreen(app: HarvesterApp) {
    val scope = rememberCoroutineScope()
    val snackbar = remember { SnackbarHostState() }
    val settings by app.settings.flow.collectAsState(initial = AppSettings())

    var tab by remember { mutableIntStateOf(0) }
    var health by remember { mutableStateOf<HealthResponse?>(null) }
    var checking by remember { mutableStateOf(true) }
    var cacheItems by remember { mutableStateOf<List<MediaItem>>(emptyList()) }

    fun refreshServer(cfg: AppSettings = settings) {
        scope.launch {
            checking = true
            health = runCatching { HarvesterClient.health(cfg) }.getOrNull()
            cacheItems = if (health != null) runCatching { HarvesterClient.listCache(cfg) }.getOrDefault(emptyList()) else emptyList()
            checking = false
        }
    }

    LaunchedEffect(settings.serverUrl, settings.apiKey) { refreshServer(settings) }

    val tabs = listOf(R.string.nav_harvest to Icons.Default.Download, R.string.nav_settings to Icons.Default.Settings)
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(stringResource(R.string.app_name)) },
                actions = {
                    if (tab == 0) IconButton(onClick = { refreshServer() }) {
                        Icon(Icons.Default.Refresh, contentDescription = stringResource(R.string.btn_refresh))
                    }
                },
            )
        },
        snackbarHost = { SnackbarHost(snackbar) },
        bottomBar = {
            NavigationBar {
                tabs.forEachIndexed { i, (labelRes, icon) ->
                    NavigationBarItem(selected = tab == i, onClick = { tab = i }, icon = { Icon(icon, null) }, label = { Text(stringResource(labelRes)) })
                }
            }
        },
    ) { padding ->
        if (tab == 0) {
            HarvestTab(Modifier.padding(padding), app, settings, health, checking, cacheItems, { refreshServer() }) { msg ->
                scope.launch { snackbar.showSnackbar(msg) }
            }
        } else {
            SettingsTab(Modifier.padding(padding), settings) { url, key ->
                scope.launch {
                    app.settings.save(url, key)
                    snackbar.showSnackbar(app.getString(R.string.settings_saved))
                    refreshServer(AppSettings(url.trim().trimEnd('/'), key.trim()))
                }
            }
        }
    }
}

@Composable
private fun HarvestTab(
    modifier: Modifier,
    app: HarvesterApp,
    settings: AppSettings,
    health: HealthResponse?,
    checking: Boolean,
    cacheItems: List<MediaItem>,
    onRefresh: () -> Unit,
    onMessage: (String) -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var urlInput by remember { mutableStateOf("") }
    var forceGif by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(false) }

    fun runDownload(block: suspend () -> String) {
        scope.launch {
            runCatching { block() }
                .onSuccess { onMessage(app.getString(R.string.toast_saved, it)) }
                .onFailure { onMessage(app.getString(R.string.error_generic, it.message ?: "")) }
        }
    }

    LazyColumn(
        modifier = modifier.fillMaxSize().padding(horizontal = 16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
        contentPadding = PaddingValues(vertical = 12.dp),
    ) {
        item {
            val tint = if (health != null) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error
            ElevatedCard(Modifier.fillMaxWidth()) {
                Row(Modifier.fillMaxWidth().padding(16.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                    Column(Modifier.weight(1f)) {
                        Text(
                            when {
                                checking -> stringResource(R.string.status_checking)
                                health != null -> stringResource(R.string.status_online, health.version)
                                else -> stringResource(R.string.status_offline)
                            },
                            style = MaterialTheme.typography.titleMedium,
                            color = tint,
                        )
                        Text(
                            if (health != null) stringResource(R.string.status_detail, health.ytDlpVersion, health.cacheItems) else settings.serverUrl,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    Icon(if (health != null) Icons.Default.CloudDone else Icons.Default.CloudOff, null, tint = tint)
                }
            }
        }

        item {
            OutlinedCard(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    OutlinedTextField(
                        value = urlInput,
                        onValueChange = { urlInput = it },
                        label = { Text(stringResource(R.string.url_label)) },
                        placeholder = { Text(stringResource(R.string.url_placeholder)) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                        trailingIcon = {
                            IconButton(onClick = {
                                val clip = context.getSystemService(ClipboardManager::class.java).primaryClip?.getItemAt(0)?.coerceToText(context)?.toString()
                                HarvesterClient.extractFirstUrl(clip)?.let { urlInput = it }
                            }) { Icon(Icons.Default.ContentPaste, contentDescription = stringResource(R.string.btn_paste)) }
                        },
                    )
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween) {
                        FilterChip(
                            selected = forceGif,
                            onClick = { forceGif = !forceGif },
                            label = { Text(stringResource(R.string.force_gif)) },
                            leadingIcon = { Icon(if (forceGif) Icons.Default.Check else Icons.Default.Gif, null, Modifier.size(18.dp)) },
                        )
                        Button(
                            enabled = !busy && urlInput.isNotBlank(),
                            onClick = {
                                val target = HarvesterClient.extractFirstUrl(urlInput) ?: urlInput.trim()
                                busy = true
                                runDownload {
                                    try {
                                        HarvesterClient.downloadAndSave(app, settings, target, forceGif).item.filename.also {
                                            urlInput = ""
                                            onRefresh()
                                        }
                                    } finally { busy = false }
                                }
                            },
                        ) {
                            if (busy) CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp) else Icon(Icons.Default.Download, null, Modifier.size(18.dp))
                            Spacer(Modifier.width(8.dp))
                            Text(stringResource(if (busy) R.string.btn_downloading else R.string.btn_download))
                        }
                    }
                }
            }
        }

        item {
            Text(stringResource(R.string.recent_cache_title), style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 4.dp))
        }

        if (cacheItems.isEmpty()) {
            item { Text(stringResource(R.string.recent_cache_empty), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        } else {
            items(cacheItems, key = { it.id }) { item ->
                Card(Modifier.fillMaxWidth()) {
                    Row(Modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        AssistChip(onClick = {}, enabled = false, label = { Text(if (item.asGif) "GIF" else "MP4") })
                        Column(Modifier.weight(1f)) {
                            Text(item.filename.ifEmpty { item.id }, style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            Text(
                                listOfNotNull(item.site.ifEmpty { null }, HarvesterClient.formatSize(item.sizeBytes).ifEmpty { null }).joinToString(" · "),
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        FilledTonalIconButton(onClick = {
                            runDownload { HarvesterClient.saveItemToDownloads(app, settings, item); item.filename }
                        }) { Icon(Icons.Default.Download, contentDescription = stringResource(R.string.btn_save)) }
                    }
                }
            }
        }
    }
}

@Composable
private fun SettingsTab(modifier: Modifier, settings: AppSettings, onSave: (String, String) -> Unit) {
    var url by remember(settings.serverUrl) { mutableStateOf(settings.serverUrl) }
    var apiKey by remember(settings.apiKey) { mutableStateOf(settings.apiKey) }
    var showKey by remember { mutableStateOf(false) }
    val currentTag = AppCompatDelegate.getApplicationLocales().toLanguageTags()

    Column(modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
        Text(stringResource(R.string.settings_server_section), style = MaterialTheme.typography.titleMedium)
        OutlinedTextField(url, { url = it }, label = { Text(stringResource(R.string.settings_server_url)) }, singleLine = true, modifier = Modifier.fillMaxWidth())
        OutlinedTextField(
            value = apiKey,
            onValueChange = { apiKey = it },
            label = { Text(stringResource(R.string.settings_api_key)) },
            singleLine = true,
            visualTransformation = if (showKey) VisualTransformation.None else PasswordVisualTransformation(),
            trailingIcon = { IconButton(onClick = { showKey = !showKey }) { Icon(if (showKey) Icons.Default.VisibilityOff else Icons.Default.Visibility, null) } },
            modifier = Modifier.fillMaxWidth(),
        )
        Button(onClick = { onSave(url, apiKey) }, modifier = Modifier.align(Alignment.End)) { Text(stringResource(R.string.settings_save_test)) }

        HorizontalDivider()
        Text(stringResource(R.string.settings_language_section), style = MaterialTheme.typography.titleMedium)
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            FilterChip(
                selected = currentTag.isEmpty(),
                onClick = { AppCompatDelegate.setApplicationLocales(LocaleListCompat.getEmptyLocaleList()) },
                label = { Text(stringResource(R.string.settings_language_system)) },
            )
            LocaleCode.entries.forEach { locale ->
                FilterChip(
                    selected = currentTag.equals(locale.code, ignoreCase = true),
                    onClick = { AppCompatDelegate.setApplicationLocales(locale.toListCompat()) },
                    label = { Text(locale.formatName()) },
                )
            }
        }

        ElevatedCard(Modifier.fillMaxWidth()) {
            Row(Modifier.padding(14.dp), horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Default.Share, null, tint = MaterialTheme.colorScheme.primary)
                Text(stringResource(R.string.settings_share_hint), style = MaterialTheme.typography.bodySmall)
            }
        }
    }
}
