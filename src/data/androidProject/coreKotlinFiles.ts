import { ProjectFile } from './types';

export const coreKotlinFiles: ProjectFile[] = [
  {
    path: 'app/src/main/java/com/elnino/host/ElNinoApplication.kt',
    category: 'Core & Networking',
    language: 'kotlin',
    description: 'Application entry point registering the BouncyCastle provider and initializing shared notification channel.',
    content: `package com.elnino.host

import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.os.Build
import org.bouncycastle.jce.provider.BouncyCastleProvider
import java.security.Security

class ElNinoApplication : Application() {

    override fun onCreate() {
        super.onCreate()
        registerSecurityProvider()
        createNotificationChannel()
    }

    private fun registerSecurityProvider() {
        Security.removeProvider(BouncyCastleProvider.PROVIDER_NAME)
        Security.insertProviderAt(BouncyCastleProvider(), 1)
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_HOST_SERVICE,
                getString(R.string.service_channel_name),
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = getString(R.string.service_channel_desc)
                setShowBadge(false)
            }
            val manager = getSystemService(NotificationManager::class.java)
            manager.createNotificationChannel(channel)
        }
    }

    companion object {
        const val CHANNEL_HOST_SERVICE = "elnino_host_service"
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/elnino/host/model/HostModels.kt',
    category: 'Core & Networking',
    language: 'kotlin',
    description: 'Immutable state models with explicit UNSUPPORTED/STOPPING states, HostMode (ELNINO vs SELF_TEST), NodeLifecycleState, and self-test attribution on connectivity checks.',
    content: `package com.elnino.host.model

import com.elnino.host.BuildConfig

enum class ServiceStatus(val label: String) {
    STOPPED("Stopped"),
    STARTING("Starting"),
    STOPPING("Stopping"),
    RUNNING("Running"),
    ERROR("Error"),
    UNSUPPORTED("Unsupported")
}

enum class HostMode(val label: String) {
    ELNINO("Original ElNino"),
    SELF_TEST("SELF-TEST MODE")
}

enum class NodeLifecycleState(val label: String) {
    IDLE("Idle"),
    STARTING("Starting"),
    READY("Ready"),
    IPC_DISCONNECTED("IPC Disconnected"),
    EXITED_RESTART_REQUIRED("Exited (Restart App)"),
    FAILED("Failed"),
    MISSING_LIBNODE("Missing libnode.so (Stub)")
}

enum class HotspotLifecycleState(val label: String) {
    DISABLED("Off"),
    ENABLING("Starting"),
    ENABLED("Active"),
    DISABLING("Stopping"),
    FAILED("Failed"),
    UNKNOWN("Unknown")
}

enum class LogLevel(val label: String) {
    DEBUG("DEBUG"),
    INFO("INFO"),
    WARN("WARN"),
    ERROR("ERROR")
}

data class LogEntry(
    val id: Long,
    val timestampMs: Long,
    val level: LogLevel,
    val source: String,
    val message: String
)

data class NetworkAddressInfo(
    val interfaceName: String,
    val ipAddress: String,
    val isHotspotLikely: Boolean,
    val isLoopback: Boolean,
    val prefixLength: Int,
    val mtu: Int,
    val supportsMulticast: Boolean,
    val broadcastAddress: String?
)

data class NetworkSnapshot(
    val primaryIp: String?,
    val primaryInterface: String?,
    val hotspotActive: Boolean,
    val hotspotLifecycle: HotspotLifecycleState,
    val lastLifecycleChangeMs: Long?,
    val systemDnsServers: List<String>,
    val addresses: List<NetworkAddressInfo>,
    val updatedAtMs: Long
)

data class HostConfig(
    val hostMode: HostMode = HostMode.ELNINO,
    val bindHost: String = "0.0.0.0",
    val httpPort: Int = 8080,
    val httpsPort: Int = 8443,
    val dnsPort: Int = 8053,
    // Defaults to packaged entry point ("tools/host.js"); overridable in Settings.
    val entryFile: String = BuildConfig.ELNINO_DEFAULT_ENTRY_FILE,
    val enableWakeLock: Boolean = true,
    val autoRegenerateCertOnIpChange: Boolean = true
)

data class ElNinoBundleInfo(
    val extractedDirPath: String,
    val entryFileFound: Boolean,
    val entryFileName: String,
    val entryValidationError: String?,
    val discoveredJsFiles: List<String>,
    val fileCount: Int,
    val activeHostMode: HostMode
)

data class CertStatus(
    val exists: Boolean,
    val certPath: String,
    val keyPath: String,
    val sanList: List<String>,
    val expiresAtMs: Long?,
    val fingerprintSha256: String?
)

data class PortProbeResult(
    val protocol: String,
    val port: Int,
    val privileged: Boolean,
    val bindable: Boolean,
    val errnoName: String?,
    val message: String
)

data class DnsProbeResult(
    val targetLabel: String,
    val targetIp: String,
    val targetPort: Int,
    val queryDomain: String,
    val reachable: Boolean,
    val rcode: String?,
    val resolvedIps: List<String>,
    val latencyMs: Long,
    val error: String?
)

data class DnsDiagnosticsReport(
    val port53UdpBindable: Boolean,
    val port53Error: String?,
    val customPortBindable: Boolean,
    val customPort: Int,
    val customPortError: String?,
    val probes: List<DnsProbeResult>,
    val systemDnsServers: List<String>,
    val summary: String,
    val testedAtMs: Long
)

data class ConnectivityCheckResult(
    val tierLabel: String,
    val protocol: String,
    val url: String,
    val reachable: Boolean,
    val httpCode: Int?,
    val responseMode: String?,
    val isSelfTest: Boolean,
    val tlsInfo: String?,
    val latencyMs: Long,
    val detail: String
)

data class ObservedClientEvent(
    val id: Long,
    val timestampMs: Long,
    val clientIp: String,
    val protocol: String,
    val path: String,
    val userAgent: String?,
    val isExternalToPhone: Boolean,
    val isSelfTest: Boolean
)

data class LocalHotspotState(
    val active: Boolean = false,
    val ssid: String? = null,
    val passphrase: String? = null,
    val error: String? = null
)

data class RuntimeSnapshot(
    val embeddedNodeCompiled: Boolean = false,
    val nativeAbi: String = "unknown",
    val nodeLifecycle: NodeLifecycleState = NodeLifecycleState.IDLE,
    val nodeProcessAlive: Boolean = false,
    val nodeVersion: String? = null,
    val lastExitCode: Int? = null,
    val activeMode: HostMode = HostMode.ELNINO,
    val lastError: String? = null,
    val httpStatus: ServiceStatus = ServiceStatus.STOPPED,
    val httpError: String? = null,
    val httpBoundAddress: String? = null,
    val httpsStatus: ServiceStatus = ServiceStatus.STOPPED,
    val httpsError: String? = null,
    val httpsBoundAddress: String? = null,
    val dnsStatus: ServiceStatus = ServiceStatus.STOPPED,
    val dnsError: String? = null,
    val dnsBoundAddress: String? = null,
    val httpRequestCount: Long = 0,
    val httpsRequestCount: Long = 0,
    val dnsQueryCount: Long = 0,
    val externalClientCount: Long = 0,
    val externalElNinoClientCount: Long = 0
)
`,
  },
  {
    path: 'app/src/main/java/com/elnino/host/data/HostPreferences.kt',
    category: 'Core & Networking',
    language: 'kotlin',
    description: 'DataStore persistence for HostMode, nested entryFile path (no server.js assumption), ports, and wake lock.',
    content: `package com.elnino.host.data

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.elnino.host.BuildConfig
import com.elnino.host.model.HostConfig
import com.elnino.host.model.HostMode
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

private val Context.hostDataStore: DataStore<Preferences> by preferencesDataStore(name = "elnino_host_config")

class HostPreferences(private val context: Context) {

    private object Keys {
        val HOST_MODE = stringPreferencesKey("host_mode")
        val BIND_HOST = stringPreferencesKey("bind_host")
        val HTTP_PORT = intPreferencesKey("http_port")
        val HTTPS_PORT = intPreferencesKey("https_port")
        val DNS_PORT = intPreferencesKey("dns_port")
        val ENTRY_FILE = stringPreferencesKey("entry_file")
        val WAKE_LOCK = booleanPreferencesKey("wake_lock")
        val AUTO_CERT = booleanPreferencesKey("auto_cert_on_ip_change")
    }

    val configFlow: Flow<HostConfig> = context.hostDataStore.data.map { prefs ->
        val rawMode = prefs[Keys.HOST_MODE]
        val mode = runCatching { HostMode.valueOf(rawMode ?: HostMode.ELNINO.name) }
            .getOrDefault(HostMode.ELNINO)
        HostConfig(
            hostMode = mode,
            bindHost = prefs[Keys.BIND_HOST] ?: "0.0.0.0",
            httpPort = prefs[Keys.HTTP_PORT] ?: 8080,
            httpsPort = prefs[Keys.HTTPS_PORT] ?: 8443,
            dnsPort = prefs[Keys.DNS_PORT] ?: 8053,
            entryFile = prefs[Keys.ENTRY_FILE] ?: BuildConfig.ELNINO_DEFAULT_ENTRY_FILE,
            enableWakeLock = prefs[Keys.WAKE_LOCK] ?: true,
            autoRegenerateCertOnIpChange = prefs[Keys.AUTO_CERT] ?: true
        )
    }

    suspend fun save(config: HostConfig) {
        context.hostDataStore.edit { prefs ->
            prefs[Keys.HOST_MODE] = config.hostMode.name
            prefs[Keys.BIND_HOST] = config.bindHost.trim().ifEmpty { "0.0.0.0" }
            prefs[Keys.HTTP_PORT] = config.httpPort.coerceIn(1, 65535)
            prefs[Keys.HTTPS_PORT] = config.httpsPort.coerceIn(1, 65535)
            prefs[Keys.DNS_PORT] = config.dnsPort.coerceIn(1, 65535)
            prefs[Keys.ENTRY_FILE] = config.entryFile.trim().replace('\\\\', '/').removePrefix("./").removePrefix("/")
            prefs[Keys.WAKE_LOCK] = config.enableWakeLock
            prefs[Keys.AUTO_CERT] = config.autoRegenerateCertOnIpChange
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/elnino/host/data/LogStore.kt',
    category: 'Core & Networking',
    language: 'kotlin',
    description: 'Thread-safe bounded ring buffer holding live Kotlin, JNI, HTTP, HTTPS, DNS, and hotspot lifecycle logs.',
    content: `package com.elnino.host.data

import com.elnino.host.model.LogEntry
import com.elnino.host.model.LogLevel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.atomic.AtomicLong

object LogStore {
    private const val MAX_ENTRIES = 1200
    private val nextId = AtomicLong(1L)
    private val lock = Any()
    private val buffer = ArrayDeque<LogEntry>(MAX_ENTRIES)

    private val _logs = MutableStateFlow<List<LogEntry>>(emptyList())
    val logs: StateFlow<List<LogEntry>> = _logs.asStateFlow()

    fun append(level: LogLevel, source: String, message: String) {
        val entry = LogEntry(
            id = nextId.getAndIncrement(),
            timestampMs = System.currentTimeMillis(),
            level = level,
            source = source,
            message = message.trimEnd()
        )
        synchronized(lock) {
            if (buffer.size >= MAX_ENTRIES) buffer.removeFirst()
            buffer.addLast(entry)
            _logs.value = buffer.toList()
        }
    }

    fun info(source: String, message: String) = append(LogLevel.INFO, source, message)
    fun warn(source: String, message: String) = append(LogLevel.WARN, source, message)
    fun error(source: String, message: String) = append(LogLevel.ERROR, source, message)
    fun debug(source: String, message: String) = append(LogLevel.DEBUG, source, message)

    fun clear() {
        synchronized(lock) {
            buffer.clear()
            _logs.value = emptyList()
        }
    }

    fun exportPlainText(): String {
        val fmt = SimpleDateFormat("yyyy-MM-dd HH:mm:ss.SSS", Locale.US)
        return synchronized(lock) {
            buffer.joinToString("\\n") { entry ->
                "\${fmt.format(Date(entry.timestampMs))} [\${entry.level.label}] [\${entry.source}] \${entry.message}"
            }
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/elnino/host/core/NetworkInterfaceDetector.kt',
    category: 'Core & Networking',
    language: 'kotlin',
    description: 'Enumerates real IPv4 hotspot/AP and LAN addresses with MTU, multicast, CIDR, broadcast, and active LinkProperties DNS servers.',
    content: `package com.elnino.host.core

import android.content.Context
import android.net.ConnectivityManager
import com.elnino.host.model.HotspotLifecycleState
import com.elnino.host.model.NetworkAddressInfo
import com.elnino.host.model.NetworkSnapshot
import java.net.Inet4Address
import java.net.NetworkInterface
import java.util.Collections

object NetworkInterfaceDetector {

    private val hotspotPrefixes = listOf(
        "ap", "swlan", "softap", "wlan1", "wlan2", "rndis", "tether"
    )

    fun scan(
        context: Context? = null,
        lifecycleHint: HotspotLifecycleState = HotspotLifecycleState.UNKNOWN,
        lastChangeMs: Long? = null
    ): NetworkSnapshot {
        val found = mutableListOf<NetworkAddressInfo>()
        try {
            val interfaces = Collections.list(NetworkInterface.getNetworkInterfaces())
            for (nif in interfaces) {
                if (!nif.isUp) continue
                val name = nif.name.lowercase()
                val mtu = runCatching { nif.mtu }.getOrDefault(0)
                val multicast = runCatching { nif.supportsMulticast() }.getOrDefault(false)
                for (ifaceAddr in nif.interfaceAddresses) {
                    val addr = ifaceAddr.address
                    if (addr is Inet4Address) {
                        val ip = addr.hostAddress ?: continue
                        val likelyHotspot = hotspotPrefixes.any { name.startsWith(it) } ||
                            ip.startsWith("192.168.43.") || ip.startsWith("192.168.137.")
                        found.add(
                            NetworkAddressInfo(
                                interfaceName = nif.name,
                                ipAddress = ip,
                                isHotspotLikely = likelyHotspot,
                                isLoopback = addr.isLoopbackAddress,
                                prefixLength = ifaceAddr.networkPrefixLength.toInt(),
                                mtu = mtu,
                                supportsMulticast = multicast,
                                broadcastAddress = ifaceAddr.broadcast?.hostAddress
                            )
                        )
                    }
                }
            }
        } catch (_: Exception) {
            return NetworkSnapshot(null, null, false, lifecycleHint, lastChangeMs, emptyList(), emptyList(), System.currentTimeMillis())
        }

        val systemDns = if (context != null) readSystemDnsServers(context) else emptyList()
        val hotspot = found.firstOrNull { it.isHotspotLikely && !it.isLoopback }
        val lan = found.firstOrNull {
            !it.isLoopback && (it.interfaceName.startsWith("wlan") || it.interfaceName.startsWith("eth"))
        }
        val chosen = hotspot ?: lan ?: found.firstOrNull { !it.isLoopback }
        val resolvedLifecycle = when {
            hotspot != null -> HotspotLifecycleState.ENABLED
            lifecycleHint != HotspotLifecycleState.UNKNOWN -> lifecycleHint
            else -> HotspotLifecycleState.DISABLED
        }

        return NetworkSnapshot(
            primaryIp = chosen?.ipAddress,
            primaryInterface = chosen?.interfaceName,
            hotspotActive = hotspot != null || resolvedLifecycle == HotspotLifecycleState.ENABLED,
            hotspotLifecycle = resolvedLifecycle,
            lastLifecycleChangeMs = lastChangeMs,
            systemDnsServers = systemDns,
            addresses = found.sortedWith(
                compareByDescending<NetworkAddressInfo> { it.isHotspotLikely }
                    .thenBy { it.isLoopback }
                    .thenBy { it.interfaceName }
            ),
            updatedAtMs = System.currentTimeMillis()
        )
    }

    private fun readSystemDnsServers(context: Context): List<String> {
        return try {
            val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
            val network = cm.activeNetwork ?: return emptyList()
            val props = cm.getLinkProperties(network) ?: return emptyList()
            props.dnsServers.mapNotNull { it.hostAddress }.distinct()
        } catch (_: Exception) {
            emptyList()
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/elnino/host/core/HotspotMonitor.kt',
    category: 'Core & Networking',
    language: 'kotlin',
    description: 'Detects hotspot start/stop transitions immediately via WIFI_AP_STATE_CHANGED broadcast plus ConnectivityManager callbacks.',
    content: `package com.elnino.host.core

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.ConnectivityManager
import android.net.Network
import android.os.Build
import com.elnino.host.data.LogStore
import com.elnino.host.model.HotspotLifecycleState
import com.elnino.host.model.NetworkSnapshot
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

class HotspotMonitor(private val context: Context) {

    private var lastLifecycle: HotspotLifecycleState = HotspotLifecycleState.UNKNOWN
    private var lastChangeMs: Long? = null
    private var registered = false

    private val _snapshot = MutableStateFlow(NetworkInterfaceDetector.scan(context))
    val snapshot: StateFlow<NetworkSnapshot> = _snapshot.asStateFlow()

    private val connectivityManager =
        context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager

    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) = refresh("Network available")
        override fun onLost(network: Network) = refresh("Network lost")
    }

    private val apStateReceiver = object : BroadcastReceiver() {
        override fun onReceive(ctx: Context?, intent: Intent?) {
            if (intent?.action != ACTION_WIFI_AP_STATE_CHANGED) return
            val rawState = intent.getIntExtra(EXTRA_WIFI_AP_STATE, -1)
            val mapped = when (rawState) {
                10 -> HotspotLifecycleState.DISABLING
                11 -> HotspotLifecycleState.DISABLED
                12 -> HotspotLifecycleState.ENABLING
                13 -> HotspotLifecycleState.ENABLED
                14 -> HotspotLifecycleState.FAILED
                else -> HotspotLifecycleState.UNKNOWN
            }
            if (mapped != lastLifecycle) {
                lastLifecycle = mapped
                lastChangeMs = System.currentTimeMillis()
                LogStore.info("Hotspot", "State changed -> \${mapped.label} (raw=\$rawState)")
            }
            refresh()
        }
    }

    fun start() {
        if (registered) return
        val filter = IntentFilter(ACTION_WIFI_AP_STATE_CHANGED)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            context.registerReceiver(apStateReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            context.registerReceiver(apStateReceiver, filter)
        }
        runCatching { connectivityManager.registerDefaultNetworkCallback(networkCallback) }
        registered = true
        refresh("Monitor started")
    }

    fun stop() {
        if (!registered) return
        runCatching { context.unregisterReceiver(apStateReceiver) }
        runCatching { connectivityManager.unregisterNetworkCallback(networkCallback) }
        registered = false
    }

    fun refresh(reason: String? = null) {
        val prevIp = _snapshot.value.primaryIp
        val prevActive = _snapshot.value.hotspotActive
        val next = NetworkInterfaceDetector.scan(context, lastLifecycle, lastChangeMs)
        _snapshot.value = next

        if (next.hotspotActive != prevActive) {
            lastChangeMs = System.currentTimeMillis()
            LogStore.info(
                "Hotspot",
                if (next.hotspotActive) "Hotspot interface detected: \${next.primaryInterface} (\${next.primaryIp})"
                else "Hotspot interface stopped."
            )
        } else if (next.primaryIp != prevIp && next.primaryIp != null) {
            LogStore.info("Network", "Primary IP updated: \${next.primaryIp} (\${next.primaryInterface})")
        } else if (reason != null) {
            LogStore.debug("Network", "\$reason -> primary=\${next.primaryIp ?: "none"}")
        }
    }

    companion object {
        private const val ACTION_WIFI_AP_STATE_CHANGED = "android.net.wifi.WIFI_AP_STATE_CHANGED"
        private const val EXTRA_WIFI_AP_STATE = "wifi_state"
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/elnino/host/core/AssetExtractor.kt',
    category: 'Core & Networking',
    language: 'kotlin',
    description: 'Extracts bridge scripts cleanly, supports nested entry paths (e.g. tools/host.js) with path-traversal protection, discovers .js files, and imports original ElNino folders via Android SAF.',
    content: `package com.elnino.host.core

import android.content.Context
import android.net.Uri
import androidx.documentfile.provider.DocumentFile
import com.elnino.host.BuildConfig
import com.elnino.host.data.LogStore
import com.elnino.host.model.ElNinoBundleInfo
import com.elnino.host.model.HostMode
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

class AssetExtractor(private val context: Context) {

    val targetRoot: File
        get() = File(context.filesDir, "elnino-host")

    private val stampFile: File
        get() = File(targetRoot, ".extract_version")

    private val bridgeFiles = setOf("android-bridge.js", "bridge-selftest.js", "DROP_ELNINO_FILES_HERE.txt")

    fun ensureExtracted(configuredEntry: String, activeMode: HostMode): ElNinoBundleInfo {
        val currentVersion = "\${BuildConfig.VERSION_CODE}-\${BuildConfig.VERSION_NAME}"
        val needsExtract = !targetRoot.exists() ||
            !stampFile.exists() ||
            stampFile.readText().trim() != currentVersion

        if (needsExtract) {
            targetRoot.mkdirs()
            val copied = copyAssetTree("elnino-host", targetRoot)
            stampFile.writeText(currentVersion)
            LogStore.info("Assets", "Extracted \$copied files into \${targetRoot.absolutePath}")
        }

        return inspect(configuredEntry, activeMode)
    }

    fun inspect(configuredEntry: String, activeMode: HostMode): ElNinoBundleInfo {
        targetRoot.mkdirs()
        val resolvedRaw = resolveEntryFileName(configuredEntry)
        val normalized = normalizeRelativePath(resolvedRaw)
        val discoveredJs = targetRoot.walkTopDown()
            .filter { it.isFile && it.extension.equals("js", ignoreCase = true) }
            .map { it.relativeTo(targetRoot).path.replace('\\\\', '/') }
            .filter { !bridgeFiles.contains(it) }
            .sorted()
            .toList()

        val totalFiles = targetRoot.walkTopDown()
            .filter { it.isFile && !it.name.startsWith(".") }
            .count()

        val (valid, error) = validateEntry(normalized)
        return ElNinoBundleInfo(
            extractedDirPath = targetRoot.absolutePath,
            entryFileFound = valid,
            entryFileName = normalized,
            entryValidationError = error,
            discoveredJsFiles = discoveredJs,
            fileCount = totalFiles,
            activeHostMode = activeMode
        )
    }

    fun validateEntry(relativePath: String): Pair<Boolean, String?> {
        val clean = normalizeRelativePath(relativePath)
        if (clean.isBlank()) {
            return false to "No entry file configured. Set a relative path such as tools/host.js or import your ElNino folder."
        }
        if (clean.contains("..")) {
            return false to "Invalid entry path '\$clean': parent traversal (..) is not permitted."
        }
        val rootCanonical = targetRoot.canonicalFile
        val targetFile = File(targetRoot, clean).canonicalFile
        if (!targetFile.path.startsWith(rootCanonical.path + File.separator)) {
            return false to "Entry path '\$clean' escapes elnino-host directory."
        }
        if (!targetFile.exists()) {
            return false to "Entry file not found: elnino-host/\$clean"
        }
        if (!targetFile.isFile) {
            return false to "Entry path is a directory, not a file: elnino-host/\$clean"
        }
        return true to null
    }

    /**
     * Imports an entire original ElNino directory selected via Android Storage Access Framework
     * (ActivityResultContracts.OpenDocumentTree) into filesDir/elnino-host/ without overwriting bridge scripts.
     */
    fun importDirectoryFromUri(treeUri: Uri): Int {
        val docRoot = DocumentFile.fromTreeUri(context, treeUri)
            ?: throw IllegalArgumentException("Could not open selected directory URI.")
        targetRoot.mkdirs()
        return copyDocumentTree(docRoot, targetRoot, "")
    }

    private fun copyDocumentTree(node: DocumentFile, destDir: File, relPrefix: String): Int {
        var count = 0
        for (child in node.listFiles()) {
            val name = child.name ?: continue
            val relPath = if (relPrefix.isEmpty()) name else "\$relPrefix/\$name"
            if (child.isDirectory) {
                if (name == ".git" || name == "node_modules") continue
                val subDir = File(destDir, name).apply { mkdirs() }
                count += copyDocumentTree(child, subDir, relPath)
            } else if (child.isFile) {
                if (bridgeFiles.contains(relPath)) continue
                val outFile = File(destDir, name)
                outFile.parentFile?.mkdirs()
                context.contentResolver.openInputStream(child.uri)?.use { input ->
                    FileOutputStream(outFile).use { output -> input.copyTo(output) }
                }
                count++
            }
        }
        return count
    }

    fun normalizeRelativePath(raw: String): String {
        return raw.trim()
            .replace('\\\\', '/')
            .removePrefix("./")
            .removePrefix("/")
    }

    private fun resolveEntryFileName(configured: String): String {
        if (configured.isNotBlank()) return configured
        val cfg = File(targetRoot, "elnino.config.json")
        if (!cfg.exists()) return ""
        return try {
            val json = JSONObject(cfg.readText())
            json.optString("entryFile", "")
        } catch (_: Exception) {
            ""
        }
    }

    private fun copyAssetTree(assetPath: String, destDir: File): Int {
        val children = context.assets.list(assetPath) ?: return 0
        if (children.isEmpty()) {
            destDir.parentFile?.mkdirs()
            context.assets.open(assetPath).use { input ->
                FileOutputStream(destDir).use { output -> input.copyTo(output) }
            }
            return 1
        }
        destDir.mkdirs()
        var count = 0
        for (child in children) {
            count += copyAssetTree("\$assetPath/\$child", File(destDir, child))
        }
        return count
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/elnino/host/core/DnsDiagnosticsEngine.kt',
    category: 'Core & Networking',
    language: 'kotlin',
    description: 'Real DNS diagnostic engine testing port 53 bind restrictions, custom DNS port binding, and raw RFC 1035 UDP queries.',
    content: `package com.elnino.host.core

import com.elnino.host.model.DnsDiagnosticsReport
import com.elnino.host.model.DnsProbeResult
import com.elnino.host.model.NetworkSnapshot
import java.io.ByteArrayOutputStream
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.nio.ByteBuffer
import kotlin.random.Random

object DnsDiagnosticsEngine {

    fun runDiagnostics(
        bindHost: String,
        customDnsPort: Int,
        network: NetworkSnapshot,
        testDomain: String = "manuals.playstation.net"
    ): DnsDiagnosticsReport {
        val p53 = PortProbe.probeUdp(bindHost, 53)
        val pCustom = PortProbe.probeUdp(bindHost, customDnsPort)

        val probes = mutableListOf<DnsProbeResult>()
        val targetIp = network.primaryIp ?: "127.0.0.1"

        probes.add(sendRawDnsQuery("Hotspot dnsmasq (system :53)", targetIp, 53, testDomain))
        probes.add(sendRawDnsQuery("App DNS socket (:\$customDnsPort)", "127.0.0.1", customDnsPort, testDomain))

        val sysDns = network.systemDnsServers.firstOrNull()
        if (!sysDns.isNullOrBlank() && sysDns != targetIp) {
            probes.add(sendRawDnsQuery("System LinkProperties DNS", sysDns, 53, testDomain))
        }

        val summary = buildString {
            append(if (!p53.bindable) "Port 53 blocked (\${p53.errnoName ?: "EACCES"}). " else "Port 53 bindable. ")
            append(if (pCustom.bindable) "UDP :\$customDnsPort is bindable." else "UDP :\$customDnsPort unavailable (\${pCustom.errnoName ?: "BUSY"}).")
        }

        return DnsDiagnosticsReport(
            port53UdpBindable = p53.bindable,
            port53Error = if (p53.bindable) null else "\${p53.errnoName}: \${p53.message}",
            customPortBindable = pCustom.bindable,
            customPort = customDnsPort,
            customPortError = if (pCustom.bindable) null else "\${pCustom.errnoName}: \${pCustom.message}",
            probes = probes,
            systemDnsServers = network.systemDnsServers,
            summary = summary,
            testedAtMs = System.currentTimeMillis()
        )
    }

    private fun sendRawDnsQuery(label: String, serverIp: String, port: Int, domain: String, timeoutMs: Int = 1800): DnsProbeResult {
        val startNs = System.nanoTime()
        return try {
            val packetBytes = encodeAQuery(domain)
            val txId = ((packetBytes[0].toInt() and 0xFF) shl 8) or (packetBytes[1].toInt() and 0xFF)
            DatagramSocket().use { socket ->
                socket.soTimeout = timeoutMs
                socket.send(DatagramPacket(packetBytes, packetBytes.size, InetAddress.getByName(serverIp), port))
                val recvBuf = ByteArray(1024)
                val recvPacket = DatagramPacket(recvBuf, recvBuf.size)
                socket.receive(recvPacket)
                val elapsedMs = (System.nanoTime() - startNs) / 1_000_000L
                val (rcodeName, ips) = parseDnsResponse(recvBuf, recvPacket.length, txId)
                DnsProbeResult(label, serverIp, port, domain, true, rcodeName, ips, elapsedMs, null)
            }
        } catch (e: Exception) {
            val elapsedMs = (System.nanoTime() - startNs) / 1_000_000L
            DnsProbeResult(label, serverIp, port, domain, false, null, emptyList(), elapsedMs, "\${e.javaClass.simpleName}: \${e.message}")
        }
    }

    private fun encodeAQuery(domain: String): ByteArray {
        val out = ByteArrayOutputStream()
        val id = Random.nextInt(1, 65535)
        out.write((id shr 8) and 0xFF)
        out.write(id and 0xFF)
        out.write(byteArrayOf(0x01, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00))
        for (label in domain.trim('.').split('.')) {
            val bytes = label.toByteArray(Charsets.US_ASCII)
            out.write(bytes.size)
            out.write(bytes)
        }
        out.write(0x00)
        out.write(byteArrayOf(0x00, 0x01, 0x00, 0x01))
        return out.toByteArray()
    }

    private fun parseDnsResponse(data: ByteArray, length: Int, expectedTxId: Int): Pair<String, List<String>> {
        if (length < 12) return "TRUNCATED" to emptyList()
        val buf = ByteBuffer.wrap(data, 0, length)
        val rxId = buf.short.toInt() and 0xFFFF
        val flags = buf.short.toInt() and 0xFFFF
        val qdCount = buf.short.toInt() and 0xFFFF
        val anCount = buf.short.toInt() and 0xFFFF
        buf.short; buf.short
        if (rxId != expectedTxId) return "TXID_MISMATCH" to emptyList()
        val rcode = when (flags and 0x0F) {
            0 -> "NOERROR"; 1 -> "FORMERR"; 2 -> "SERVFAIL"; 3 -> "NXDOMAIN"; 5 -> "REFUSED"
            else -> "RCODE_\${flags and 0x0F}"
        }
        var offset = 12
        repeat(qdCount) { offset = skipDnsName(data, offset, length) + 4 }
        val ips = mutableListOf<String>()
        repeat(anCount) {
            if (offset >= length) return rcode to ips
            offset = skipDnsName(data, offset, length)
            if (offset + 10 > length) return rcode to ips
            val type = ((data[offset].toInt() and 0xFF) shl 8) or (data[offset + 1].toInt() and 0xFF)
            val rdLength = ((data[offset + 8].toInt() and 0xFF) shl 8) or (data[offset + 9].toInt() and 0xFF)
            offset += 10
            if (type == 1 && rdLength == 4 && offset + 4 <= length) {
                ips.add((0..3).joinToString(".") { i -> (data[offset + i].toInt() and 0xFF).toString() })
            }
            offset += rdLength
        }
        return rcode to ips
    }

    private fun skipDnsName(data: ByteArray, start: Int, length: Int): Int {
        var idx = start
        while (idx < length) {
            val len = data[idx].toInt() and 0xFF
            if (len == 0) return idx + 1
            if ((len and 0xC0) == 0xC0) return idx + 2
            idx += 1 + len
        }
        return length
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/elnino/host/core/ConnectivityTester.kt',
    category: 'Core & Networking',
    language: 'kotlin',
    description: 'Strict 3-tier HTTP/HTTPS reachability checker that parses /health mode and never reports self-test responses as original ElNino success.',
    content: `package com.elnino.host.core

import android.annotation.SuppressLint
import com.elnino.host.model.ConnectivityCheckResult
import com.elnino.host.model.HostConfig
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.security.SecureRandom
import java.security.cert.X509Certificate
import javax.net.ssl.HostnameVerifier
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLContext
import javax.net.ssl.TrustManager
import javax.net.ssl.X509TrustManager

object ConnectivityTester {

    fun runSelfChecks(config: HostConfig, interfaceIp: String?): List<ConnectivityCheckResult> {
        val results = mutableListOf<ConnectivityCheckResult>()

        // Tier 1: Local Loopback
        results.add(probeHttp("Tier 1 · Loopback", "http://127.0.0.1:\${config.httpPort}/health"))
        results.add(probeHttps("Tier 1 · Loopback", "https://127.0.0.1:\${config.httpsPort}/health"))

        // Tier 2: Phone Hotspot / LAN Interface IP
        if (!interfaceIp.isNullOrBlank() && interfaceIp != "127.0.0.1") {
            results.add(probeHttp("Tier 2 · Interface IP", "http://\$interfaceIp:\${config.httpPort}/health"))
            results.add(probeHttps("Tier 2 · Interface IP", "https://\$interfaceIp:\${config.httpsPort}/health"))
        } else {
            results.add(
                ConnectivityCheckResult(
                    tierLabel = "Tier 2 · Interface IP",
                    protocol = "HTTP/HTTPS",
                    url = "No active hotspot/LAN IP",
                    reachable = false,
                    httpCode = null,
                    responseMode = null,
                    isSelfTest = false,
                    tlsInfo = null,
                    latencyMs = 0L,
                    detail = "Enable Personal Hotspot or Wi-Fi to test interface reachability."
                )
            )
        }
        return results
    }

    private fun probeHttp(tier: String, urlStr: String): ConnectivityCheckResult {
        val startNs = System.nanoTime()
        return try {
            val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                connectTimeout = 2000
                readTimeout = 2000
                requestMethod = "GET"
                instanceFollowRedirects = false
            }
            val code = conn.responseCode
            val body = readBodySafe(conn)
            val latency = (System.nanoTime() - startNs) / 1_000_000L
            conn.disconnect()
            val mode = extractMode(body)
            val isSelf = mode == "bridge-selftest"
            ConnectivityCheckResult(
                tierLabel = tier,
                protocol = "HTTP",
                url = urlStr,
                reachable = code in 100..599,
                httpCode = code,
                responseMode = mode,
                isSelfTest = isSelf,
                tlsInfo = null,
                latencyMs = latency,
                detail = buildDetail("HTTP", code, latency, isSelf)
            )
        } catch (e: Exception) {
            val latency = (System.nanoTime() - startNs) / 1_000_000L
            ConnectivityCheckResult(tier, "HTTP", urlStr, false, null, null, false, null, latency, "\${e.javaClass.simpleName}: \${e.message}")
        }
    }

    private fun probeHttps(tier: String, urlStr: String): ConnectivityCheckResult {
        val startNs = System.nanoTime()
        return try {
            val ctx = buildLocalDiagnosticSslContext()
            val conn = (URL(urlStr).openConnection() as HttpsURLConnection).apply {
                sslSocketFactory = ctx.socketFactory
                hostnameVerifier = HostnameVerifier { _, _ -> true }
                connectTimeout = 2500
                readTimeout = 2500
                requestMethod = "GET"
                instanceFollowRedirects = false
            }
            val code = conn.responseCode
            val cipher = conn.cipherSuite
            val body = readBodySafe(conn)
            val latency = (System.nanoTime() - startNs) / 1_000_000L
            conn.disconnect()
            val mode = extractMode(body)
            val isSelf = mode == "bridge-selftest"
            ConnectivityCheckResult(
                tierLabel = tier,
                protocol = "HTTPS",
                url = urlStr,
                reachable = code in 100..599,
                httpCode = code,
                responseMode = mode,
                isSelfTest = isSelf,
                tlsInfo = "Self-signed OK (diag) · \$cipher",
                latencyMs = latency,
                detail = buildDetail("HTTPS", code, latency, isSelf)
            )
        } catch (e: Exception) {
            val latency = (System.nanoTime() - startNs) / 1_000_000L
            ConnectivityCheckResult(tier, "HTTPS", urlStr, false, null, null, false, null, latency, "\${e.javaClass.simpleName}: \${e.message}")
        }
    }

    private fun buildDetail(proto: String, code: Int, latencyMs: Long, isSelfTest: Boolean): String {
        val suffix = if (isSelfTest) " · SELF-TEST (not ElNino)" else ""
        return "\$proto \$code in \${latencyMs}ms\$suffix"
    }

    private fun readBodySafe(conn: HttpURLConnection): String {
        return try {
            val stream = if (conn.responseCode in 200..399) conn.inputStream else conn.errorStream
            if (stream == null) return ""
            BufferedReader(InputStreamReader(stream, Charsets.UTF_8)).use { it.readText().take(2048) }
        } catch (_: Exception) {
            ""
        }
    }

    private fun extractMode(body: String): String? {
        if (!body.trimStart().startsWith("{")) return null
        return runCatching { JSONObject(body).optString("mode").ifBlank { null } }.getOrNull()
    }

    @SuppressLint("CustomX509TrustManager")
    private fun buildLocalDiagnosticSslContext(): SSLContext {
        val trustAll = arrayOf<TrustManager>(
            object : X509TrustManager {
                @SuppressLint("TrustAllX509TrustManager")
                override fun checkClientTrusted(chain: Array<X509Certificate>, authType: String) {}
                @SuppressLint("TrustAllX509TrustManager")
                override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String) {}
                override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
            }
        )
        return SSLContext.getInstance("TLS").apply { init(null, trustAll, SecureRandom()) }
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/elnino/host/core/TlsCertGenerator.kt',
    category: 'Core & Networking',
    language: 'kotlin',
    description: 'Offline BouncyCastle ECDSA P-256 self-signed X.509 generator with automatic stale-IP detection and SAN regeneration.',
    content: `package com.elnino.host.core

import android.content.Context
import com.elnino.host.model.CertStatus
import org.bouncycastle.asn1.x500.X500Name
import org.bouncycastle.asn1.x509.BasicConstraints
import org.bouncycastle.asn1.x509.Extension
import org.bouncycastle.asn1.x509.GeneralName
import org.bouncycastle.asn1.x509.GeneralNames
import org.bouncycastle.asn1.x509.KeyUsage
import org.bouncycastle.cert.jcajce.JcaX509CertificateConverter
import org.bouncycastle.cert.jcajce.JcaX509v3CertificateBuilder
import org.bouncycastle.jce.provider.BouncyCastleProvider
import org.bouncycastle.openssl.jcajce.JcaPEMWriter
import org.bouncycastle.operator.jcajce.JcaContentSignerBuilder
import java.io.File
import java.io.FileInputStream
import java.io.FileWriter
import java.math.BigInteger
import java.security.KeyPairGenerator
import java.security.MessageDigest
import java.security.SecureRandom
import java.security.cert.CertificateFactory
import java.security.cert.X509Certificate
import java.security.spec.ECGenParameterSpec
import java.util.Date

class TlsCertGenerator(private val context: Context) {

    private val certDir: File get() = File(context.filesDir, "certs").apply { mkdirs() }
    val certFile: File get() = File(certDir, "cert.pem")
    val keyFile: File get() = File(certDir, "key.pem")

    fun status(): CertStatus {
        if (!certFile.exists() || !keyFile.exists()) {
            return CertStatus(false, certFile.absolutePath, keyFile.absolutePath, emptyList(), null, null)
        }
        return try {
            val cf = CertificateFactory.getInstance("X.509")
            val cert = FileInputStream(certFile).use { cf.generateCertificate(it) as X509Certificate }
            val sans = cert.subjectAlternativeNames?.mapNotNull { entry ->
                val value = entry.getOrNull(1)?.toString()
                val type = entry.getOrNull(0) as? Int
                when (type) { 2 -> "DNS:\$value"; 7 -> "IP:\$value"; else -> value }
            } ?: emptyList()
            val fp = MessageDigest.getInstance("SHA-256").digest(cert.encoded).joinToString(":") { "%02X".format(it) }
            CertStatus(true, certFile.absolutePath, keyFile.absolutePath, sans, cert.notAfter.time, fp)
        } catch (_: Exception) {
            CertStatus(false, certFile.absolutePath, keyFile.absolutePath, emptyList(), null, null)
        }
    }

    fun needsRegenerationForIp(hotspotIp: String?): Boolean {
        val current = status()
        if (!current.exists) return true
        if (current.expiresAtMs != null && current.expiresAtMs < System.currentTimeMillis() + 86_400_000L) return true
        if (!hotspotIp.isNullOrBlank() && hotspotIp != "127.0.0.1") {
            return !current.sanList.contains("IP:\$hotspotIp")
        }
        return false
    }

    fun generate(hotspotIp: String?): CertStatus {
        val kpg = KeyPairGenerator.getInstance("EC", BouncyCastleProvider.PROVIDER_NAME)
        kpg.initialize(ECGenParameterSpec("secp256r1"), SecureRandom())
        val keyPair = kpg.generateKeyPair()

        val now = System.currentTimeMillis()
        val notBefore = Date(now - 24L * 60 * 60 * 1000)
        val notAfter = Date(now + 365L * 2 * 24 * 60 * 60 * 1000)
        val subject = X500Name("CN=manuals.playstation.net, O=ElNino Host Local")
        val builder = JcaX509v3CertificateBuilder(subject, BigInteger(128, SecureRandom()).abs(), notBefore, notAfter, subject, keyPair.public)

        val names = mutableListOf(
            GeneralName(GeneralName.dNSName, "manuals.playstation.net"),
            GeneralName(GeneralName.dNSName, "localhost"),
            GeneralName(GeneralName.iPAddress, "127.0.0.1")
        )
        if (!hotspotIp.isNullOrBlank() && hotspotIp != "127.0.0.1") {
            names.add(GeneralName(GeneralName.iPAddress, hotspotIp))
        }
        builder.addExtension(Extension.subjectAlternativeName, false, GeneralNames(names.toTypedArray()))
        builder.addExtension(Extension.basicConstraints, true, BasicConstraints(true))
        builder.addExtension(Extension.keyUsage, true, KeyUsage(KeyUsage.digitalSignature or KeyUsage.keyCertSign))

        val signer = JcaContentSignerBuilder("SHA256withECDSA").setProvider(BouncyCastleProvider.PROVIDER_NAME).build(keyPair.private)
        val cert = JcaX509CertificateConverter().setProvider(BouncyCastleProvider.PROVIDER_NAME).getCertificate(builder.build(signer))

        JcaPEMWriter(FileWriter(certFile)).use { it.writeObject(cert) }
        JcaPEMWriter(FileWriter(keyFile)).use { it.writeObject(keyPair.private) }
        return status()
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/elnino/host/core/PortProbe.kt',
    category: 'Core & Networking',
    language: 'kotlin',
    description: 'Real TCP/UDP bind probes surfacing exact ErrnoException values (EACCES, EADDRINUSE).',
    content: `package com.elnino.host.core

import android.system.ErrnoException
import android.system.OsConstants
import com.elnino.host.model.PortProbeResult
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket

object PortProbe {

    fun probeDefaultMatrix(bindHost: String, httpPort: Int, httpsPort: Int, dnsPort: Int): List<PortProbeResult> {
        val candidates = listOf(
            "TCP" to 80, "TCP" to 443, "TCP" to 53, "UDP" to 53,
            "TCP" to httpPort, "TCP" to httpsPort, "UDP" to dnsPort
        ).distinct()
        return candidates.map { (proto, port) ->
            if (proto == "TCP") probeTcp(bindHost, port) else probeUdp(bindHost, port)
        }
    }

    fun probeTcp(host: String, port: Int): PortProbeResult {
        val privileged = port < 1024
        var socket: ServerSocket? = null
        return try {
            socket = ServerSocket().apply {
                reuseAddress = true
                bind(InetSocketAddress(InetAddress.getByName(host), port))
            }
            PortProbeResult("TCP", port, privileged, true, null, "Bind succeeded on \$host:\$port")
        } catch (e: Exception) {
            PortProbeResult("TCP", port, privileged, false, extractErrnoName(e), e.message ?: "TCP bind failed")
        } finally {
            try { socket?.close() } catch (_: Exception) {}
        }
    }

    fun probeUdp(host: String, port: Int): PortProbeResult {
        val privileged = port < 1024
        var socket: DatagramSocket? = null
        return try {
            socket = DatagramSocket(null).apply {
                reuseAddress = true
                bind(InetSocketAddress(InetAddress.getByName(host), port))
            }
            PortProbeResult("UDP", port, privileged, true, null, "Bind succeeded on \$host:\$port")
        } catch (e: Exception) {
            PortProbeResult("UDP", port, privileged, false, extractErrnoName(e), e.message ?: "UDP bind failed")
        } finally {
            try { socket?.close() } catch (_: Exception) {}
        }
    }

    private fun extractErrnoName(t: Throwable): String? {
        var cur: Throwable? = t
        while (cur != null) {
            if (cur is ErrnoException) return OsConstants.errnoName(cur.errno)
            cur = cur.cause
        }
        val msg = t.message.orEmpty()
        return when {
            msg.contains("EACCES", ignoreCase = true) || msg.contains("Permission denied", ignoreCase = true) -> "EACCES"
            msg.contains("EADDRINUSE", ignoreCase = true) || msg.contains("already in use", ignoreCase = true) -> "EADDRINUSE"
            else -> t.javaClass.simpleName
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/elnino/host/core/LocalHotspotController.kt',
    category: 'Core & Networking',
    language: 'kotlin',
    description: 'Optional WifiManager.startLocalOnlyHotspot() helper for offline AP creation without cellular/internet data.',
    content: `package com.elnino.host.core

import android.annotation.SuppressLint
import android.content.Context
import android.net.wifi.SoftApConfiguration
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import com.elnino.host.data.LogStore
import com.elnino.host.model.LocalHotspotState
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

class LocalHotspotController(private val context: Context) {

    private val wifiManager = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
    private var reservation: WifiManager.LocalOnlyHotspotReservation? = null
    private val _state = MutableStateFlow(LocalHotspotState())
    val state: StateFlow<LocalHotspotState> = _state.asStateFlow()

    @SuppressLint("MissingPermission")
    fun start() {
        try {
            wifiManager.startLocalOnlyHotspot(
                object : WifiManager.LocalOnlyHotspotCallback() {
                    override fun onStarted(res: WifiManager.LocalOnlyHotspotReservation) {
                        reservation = res
                        val (ssid, pass) = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                            val cfg: SoftApConfiguration = res.softApConfiguration
                            cfg.ssid to cfg.passphrase
                        } else {
                            @Suppress("DEPRECATION")
                            val cfg = res.wifiConfiguration
                            cfg?.SSID to cfg?.preSharedKey
                        }
                        _state.value = LocalHotspotState(true, ssid, pass, null)
                        LogStore.info("Hotspot", "LocalOnlyHotspot started: SSID=\$ssid")
                    }

                    override fun onStopped() {
                        reservation = null
                        _state.value = LocalHotspotState(false)
                        LogStore.info("Hotspot", "LocalOnlyHotspot stopped.")
                    }

                    override fun onFailed(reason: Int) {
                        reservation = null
                        val label = when (reason) {
                            ERROR_NO_CHANNEL -> "ERROR_NO_CHANNEL"
                            ERROR_GENERIC -> "ERROR_GENERIC"
                            ERROR_INCOMPATIBLE_MODE -> "ERROR_INCOMPATIBLE_MODE"
                            ERROR_TETHERING_DISALLOWED -> "ERROR_TETHERING_DISALLOWED"
                            else -> "CODE_\$reason"
                        }
                        _state.value = LocalHotspotState(false, error = label)
                        LogStore.error("Hotspot", "LocalOnlyHotspot failed: \$label")
                    }
                },
                Handler(Looper.getMainLooper())
            )
        } catch (se: SecurityException) {
            _state.value = LocalHotspotState(false, error = "Missing Wi-Fi/Location permission")
            LogStore.error("Hotspot", "SecurityException: \${se.message}")
        }
    }

    fun stop() {
        try { reservation?.close() } catch (_: Exception) {}
        reservation = null
        _state.value = LocalHotspotState(false)
    }
}
`,
  },
];
