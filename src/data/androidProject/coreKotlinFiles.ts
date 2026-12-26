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
        // Android ships a stripped BC provider; replace it cleanly for X.509 certificate generation.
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
    description: 'Immutable state models covering hotspot lifecycle, interfaces, independent HTTP/HTTPS/DNS services, DNS diagnostics, and 3-tier connectivity.',
    content: `package com.elnino.host.model

enum class ServiceStatus(val label: String) {
    STOPPED("Stopped"),
    STARTING("Starting"),
    RUNNING("Running"),
    ERROR("Error")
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
    val bindHost: String = "0.0.0.0",
    val httpPort: Int = 8080,
    val httpsPort: Int = 8443,
    val dnsPort: Int = 8053,
    val entryFile: String = "server.js",
    val enableWakeLock: Boolean = true,
    val autoRegenerateCertOnIpChange: Boolean = true
)

data class ElNinoBundleInfo(
    val extractedDirPath: String,
    val entryFileFound: Boolean,
    val entryFileName: String,
    val fileCount: Int,
    val runningSelfTest: Boolean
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
    val isExternalToPhone: Boolean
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
    val nodeProcessAlive: Boolean = false,
    val nodeVersion: String? = null,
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
    val externalClientCount: Long = 0
)
`,
  },
  {
    path: 'app/src/main/java/com/elnino/host/data/HostPreferences.kt',
    category: 'Core & Networking',
    language: 'kotlin',
    description: 'DataStore persistence for HTTP/HTTPS/DNS ports, bind host, entry file, wake lock, and auto cert SAN refresh.',
    content: `package com.elnino.host.data

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.elnino.host.model.HostConfig
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

private val Context.hostDataStore: DataStore<Preferences> by preferencesDataStore(name = "elnino_host_config")

class HostPreferences(private val context: Context) {

    private object Keys {
        val BIND_HOST = stringPreferencesKey("bind_host")
        val HTTP_PORT = intPreferencesKey("http_port")
        val HTTPS_PORT = intPreferencesKey("https_port")
        val DNS_PORT = intPreferencesKey("dns_port")
        val ENTRY_FILE = stringPreferencesKey("entry_file")
        val WAKE_LOCK = booleanPreferencesKey("wake_lock")
        val AUTO_CERT = booleanPreferencesKey("auto_cert_on_ip_change")
    }

    val configFlow: Flow<HostConfig> = context.hostDataStore.data.map { prefs ->
        HostConfig(
            bindHost = prefs[Keys.BIND_HOST] ?: "0.0.0.0",
            httpPort = prefs[Keys.HTTP_PORT] ?: 8080,
            httpsPort = prefs[Keys.HTTPS_PORT] ?: 8443,
            dnsPort = prefs[Keys.DNS_PORT] ?: 8053,
            entryFile = prefs[Keys.ENTRY_FILE] ?: "server.js",
            enableWakeLock = prefs[Keys.WAKE_LOCK] ?: true,
            autoRegenerateCertOnIpChange = prefs[Keys.AUTO_CERT] ?: true
        )
    }

    suspend fun save(config: HostConfig) {
        context.hostDataStore.edit { prefs ->
            prefs[Keys.BIND_HOST] = config.bindHost.trim().ifEmpty { "0.0.0.0" }
            prefs[Keys.HTTP_PORT] = config.httpPort.coerceIn(1, 65535)
            prefs[Keys.HTTPS_PORT] = config.httpsPort.coerceIn(1, 65535)
            prefs[Keys.DNS_PORT] = config.dnsPort.coerceIn(1, 65535)
            prefs[Keys.ENTRY_FILE] = config.entryFile.trim().ifEmpty { "server.js" }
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
            if (buffer.size >= MAX_ENTRIES) {
                buffer.removeFirst()
            }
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
                        val likelyHotspot = hotspotPrefixes.any { prefix ->
                            name.startsWith(prefix)
                        } || ip.startsWith("192.168.43.") || ip.startsWith("192.168.137.")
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
            return NetworkSnapshot(
                primaryIp = null,
                primaryInterface = null,
                hotspotActive = false,
                hotspotLifecycle = lifecycleHint,
                lastLifecycleChangeMs = lastChangeMs,
                systemDnsServers = emptyList(),
                addresses = emptyList(),
                updatedAtMs = System.currentTimeMillis()
            )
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
    description: 'Detects hotspot start/stop transitions immediately via WIFI_AP_STATE_CHANGED broadcast plus ConnectivityManager callbacks and interface polling.',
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

    // Standard Android system broadcast emitted by AOSP/OxygenOS when Personal Hotspot toggles.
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
    path: 'app/src/main/java/com/elnino/host/core/DnsDiagnosticsEngine.kt',
    category: 'Core & Networking',
    language: 'kotlin',
    description: 'Real DNS diagnostic engine testing port 53 bind restrictions, custom DNS port binding, and raw RFC 1035 UDP queries against system dnsmasq and Node DNS.',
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

        // 1. Check whether Android's built-in hotspot dnsmasq is responding on port 53.
        probes.add(
            sendRawDnsQuery(
                label = "Hotspot dnsmasq (system :53)",
                serverIp = targetIp,
                port = 53,
                domain = testDomain
            )
        )

        // 2. Check our embedded Node.js DNS server on the configured unprivileged port.
        probes.add(
            sendRawDnsQuery(
                label = "App DNS socket (:\$customDnsPort)",
                serverIp = "127.0.0.1",
                port = customDnsPort,
                domain = testDomain
            )
        )

        // 3. Also query first upstream DNS reported by ConnectivityManager LinkProperties if present.
        val sysDns = network.systemDnsServers.firstOrNull()
        if (!sysDns.isNullOrBlank() && sysDns != targetIp) {
            probes.add(
                sendRawDnsQuery(
                    label = "System LinkProperties DNS",
                    serverIp = sysDns,
                    port = 53,
                    domain = testDomain
                )
            )
        }

        val summary = buildString {
            if (!p53.bindable) {
                append("Port 53 blocked (\${p53.errnoName ?: "EACCES"}). ")
            } else {
                append("Port 53 unexpectedly bindable. ")
            }
            if (pCustom.bindable) {
                append("Unprivileged UDP :\$customDnsPort is bindable.")
            } else {
                append("UDP :\$customDnsPort unavailable (\${pCustom.errnoName ?: "BUSY"}).")
            }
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

    private fun sendRawDnsQuery(
        label: String,
        serverIp: String,
        port: Int,
        domain: String,
        timeoutMs: Int = 1800
    ): DnsProbeResult {
        val startNs = System.nanoTime()
        return try {
            val packetBytes = encodeAQuery(domain)
            val txId = ((packetBytes[0].toInt() and 0xFF) shl 8) or (packetBytes[1].toInt() and 0xFF)

            DatagramSocket().use { socket ->
                socket.soTimeout = timeoutMs
                val addr = InetAddress.getByName(serverIp)
                socket.send(DatagramPacket(packetBytes, packetBytes.size, addr, port))

                val recvBuf = ByteArray(1024)
                val recvPacket = DatagramPacket(recvBuf, recvBuf.size)
                socket.receive(recvPacket)
                val elapsedMs = (System.nanoTime() - startNs) / 1_000_000L

                val (rcodeName, ips) = parseDnsResponse(recvBuf, recvPacket.length, txId)
                DnsProbeResult(
                    targetLabel = label,
                    targetIp = serverIp,
                    targetPort = port,
                    queryDomain = domain,
                    reachable = true,
                    rcode = rcodeName,
                    resolvedIps = ips,
                    latencyMs = elapsedMs,
                    error = null
                )
            }
        } catch (e: Exception) {
            val elapsedMs = (System.nanoTime() - startNs) / 1_000_000L
            DnsProbeResult(
                targetLabel = label,
                targetIp = serverIp,
                targetPort = port,
                queryDomain = domain,
                reachable = false,
                rcode = null,
                resolvedIps = emptyList(),
                latencyMs = elapsedMs,
                error = "\${e.javaClass.simpleName}: \${e.message}"
            )
        }
    }

    private fun encodeAQuery(domain: String): ByteArray {
        val out = ByteArrayOutputStream()
        val id = Random.nextInt(1, 65535)
        out.write((id shr 8) and 0xFF)
        out.write(id and 0xFF)
        out.write(byteArrayOf(0x01, 0x00)) // Standard query, RD=1
        out.write(byteArrayOf(0x00, 0x01)) // QDCOUNT=1
        out.write(byteArrayOf(0x00, 0x00)) // ANCOUNT=0
        out.write(byteArrayOf(0x00, 0x00)) // NSCOUNT=0
        out.write(byteArrayOf(0x00, 0x00)) // ARCOUNT=0
        for (label in domain.trim('.').split('.')) {
            val bytes = label.toByteArray(Charsets.US_ASCII)
            out.write(bytes.size)
            out.write(bytes)
        }
        out.write(0x00)
        out.write(byteArrayOf(0x00, 0x01)) // QTYPE=A
        out.write(byteArrayOf(0x00, 0x01)) // QCLASS=IN
        return out.toByteArray()
    }

    private fun parseDnsResponse(data: ByteArray, length: Int, expectedTxId: Int): Pair<String, List<String>> {
        if (length < 12) return "TRUNCATED" to emptyList()
        val buf = ByteBuffer.wrap(data, 0, length)
        val rxId = buf.short.toInt() and 0xFFFF
        val flags = buf.short.toInt() and 0xFFFF
        val qdCount = buf.short.toInt() and 0xFFFF
        val anCount = buf.short.toInt() and 0xFFFF
        buf.short // nsCount
        buf.short // arCount

        if (rxId != expectedTxId) return "TXID_MISMATCH" to emptyList()
        val rcode = when (flags and 0x0F) {
            0 -> "NOERROR"
            1 -> "FORMERR"
            2 -> "SERVFAIL"
            3 -> "NXDOMAIN"
            5 -> "REFUSED"
            else -> "RCODE_\${flags and 0x0F}"
        }

        // Skip questions
        var offset = 12
        repeat(qdCount) {
            offset = skipDnsName(data, offset, length)
            offset += 4 // QTYPE + QCLASS
        }

        val ips = mutableListOf<String>()
        repeat(anCount) {
            if (offset >= length) return rcode to ips
            offset = skipDnsName(data, offset, length)
            if (offset + 10 > length) return rcode to ips
            val type = ((data[offset].toInt() and 0xFF) shl 8) or (data[offset + 1].toInt() and 0xFF)
            val rdLength = ((data[offset + 8].toInt() and 0xFF) shl 8) or (data[offset + 9].toInt() and 0xFF)
            offset += 10
            if (type == 1 && rdLength == 4 && offset + 4 <= length) {
                val ip = (0..3).joinToString(".") { i -> (data[offset + i].toInt() and 0xFF).toString() }
                ips.add(ip)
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
    description: 'Genuine HTTP/HTTPS reachability tester clearly separating Tier 1 Loopback from Tier 2 Interface IP probes (never fakes external hotspot clients).',
    content: `package com.elnino.host.core

import android.annotation.SuppressLint
import com.elnino.host.model.ConnectivityCheckResult
import com.elnino.host.model.HostConfig
import java.net.HttpURLConnection
import java.net.URL
import java.security.SecureRandom
import java.security.cert.X509Certificate
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLContext
import javax.net.ssl.TrustManager
import javax.net.ssl.X509TrustManager

object ConnectivityTester {

    fun runSelfChecks(config: HostConfig, interfaceIp: String?): List<ConnectivityCheckResult> {
        val results = mutableListOf<ConnectivityCheckResult>()

        // Tier 1: Local Loopback (proves Node.js accepts connections inside this device)
        results.add(probeHttp("Tier 1 · Loopback", "http://127.0.0.1:\${config.httpPort}/health"))
        results.add(probeHttps("Tier 1 · Loopback", "https://127.0.0.1:\${config.httpsPort}/health"))

        // Tier 2: Phone Hotspot / LAN IP (proves socket is bound beyond loopback)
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
                    tlsInfo = null,
                    latencyMs = 0L,
                    detail = "Enable Personal Hotspot or Wi-Fi to test interface reachability."
                )
            )
        }

        // Tier 3 (external device over hotspot) is tracked strictly from real inbound non-loopback requests.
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
            val latency = (System.nanoTime() - startNs) / 1_000_000L
            conn.disconnect()
            ConnectivityCheckResult(
                tierLabel = tier,
                protocol = "HTTP",
                url = urlStr,
                reachable = code in 100..599,
                httpCode = code,
                tlsInfo = null,
                latencyMs = latency,
                detail = "HTTP \$code in \${latency}ms"
            )
        } catch (e: Exception) {
            val latency = (System.nanoTime() - startNs) / 1_000_000L
            ConnectivityCheckResult(
                tierLabel = tier,
                protocol = "HTTP",
                url = urlStr,
                reachable = false,
                httpCode = null,
                tlsInfo = null,
                latencyMs = latency,
                detail = "\${e.javaClass.simpleName}: \${e.message}"
            )
        }
    }

    private fun probeHttps(tier: String, urlStr: String): ConnectivityCheckResult {
        val startNs = System.nanoTime()
        return try {
            val ctx = buildLocalDiagnosticSslContext()
            val conn = (URL(urlStr).openConnection() as HttpsURLConnection).apply {
                sslSocketFactory = ctx.socketFactory
                // Strictly scoped to this local diagnostic probe so self-signed certs can be inspected.
                hostnameVerifier = javax.net.ssl.HostnameVerifier { _, _ -> true }
                connectTimeout = 2500
                readTimeout = 2500
                requestMethod = "GET"
                instanceFollowRedirects = false
            }
            val code = conn.responseCode
            val cipher = conn.cipherSuite
            val latency = (System.nanoTime() - startNs) / 1_000_000L
            conn.disconnect()
            ConnectivityCheckResult(
                tierLabel = tier,
                protocol = "HTTPS",
                url = urlStr,
                reachable = code in 100..599,
                httpCode = code,
                tlsInfo = "Self-signed OK (diag) · \$cipher",
                latencyMs = latency,
                detail = "HTTPS \$code in \${latency}ms"
            )
        } catch (e: Exception) {
            val latency = (System.nanoTime() - startNs) / 1_000_000L
            ConnectivityCheckResult(
                tierLabel = tier,
                protocol = "HTTPS",
                url = urlStr,
                reachable = false,
                httpCode = null,
                tlsInfo = null,
                latencyMs = latency,
                detail = "\${e.javaClass.simpleName}: \${e.message}"
            )
        }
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
    path: 'app/src/main/java/com/elnino/host/core/AssetExtractor.kt',
    category: 'Core & Networking',
    language: 'kotlin',
    description: 'Extracts assets/elnino-host/ into app-private filesDir and checks whether the user bundled their existing ElNino entry file.',
    content: `package com.elnino.host.core

import android.content.Context
import com.elnino.host.BuildConfig
import com.elnino.host.data.LogStore
import com.elnino.host.model.ElNinoBundleInfo
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

class AssetExtractor(private val context: Context) {

    private val targetRoot: File
        get() = File(context.filesDir, "elnino-host")

    private val stampFile: File
        get() = File(targetRoot, ".extract_version")

    fun ensureExtracted(configuredEntry: String): ElNinoBundleInfo {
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

        val resolvedEntry = resolveEntryFileName(configuredEntry)
        val entryExists = File(targetRoot, resolvedEntry).exists()
        val totalFiles = targetRoot.walkTopDown()
            .filter { it.isFile && !it.name.startsWith(".") }
            .count()

        return ElNinoBundleInfo(
            extractedDirPath = targetRoot.absolutePath,
            entryFileFound = entryExists,
            entryFileName = resolvedEntry,
            fileCount = totalFiles,
            runningSelfTest = !entryExists
        )
    }

    private fun resolveEntryFileName(fallback: String): String {
        val cfg = File(targetRoot, "elnino.config.json")
        if (!cfg.exists()) return fallback
        return try {
            val json = JSONObject(cfg.readText())
            json.optString("entryFile", fallback).ifBlank { fallback }
        } catch (_: Exception) {
            fallback
        }
    }

    private fun copyAssetTree(assetPath: String, destDir: File): Int {
        val children = context.assets.list(assetPath) ?: return 0
        if (children.isEmpty()) {
            destDir.parentFile?.mkdirs()
            context.assets.open(assetPath).use { input ->
                FileOutputStream(destDir).use { output ->
                    input.copyTo(output)
                }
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
                when (type) {
                    2 -> "DNS:\$value"
                    7 -> "IP:\$value"
                    else -> value
                }
            } ?: emptyList()

            val digest = MessageDigest.getInstance("SHA-256").digest(cert.encoded)
            val fp = digest.joinToString(":") { "%02X".format(it) }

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
        val serial = BigInteger(128, SecureRandom()).abs()
        val subject = X500Name("CN=manuals.playstation.net, O=ElNino Host Local")

        val builder = JcaX509v3CertificateBuilder(subject, serial, notBefore, notAfter, subject, keyPair.public)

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

        val signer = JcaContentSignerBuilder("SHA256withECDSA")
            .setProvider(BouncyCastleProvider.PROVIDER_NAME)
            .build(keyPair.private)

        val cert = JcaX509CertificateConverter()
            .setProvider(BouncyCastleProvider.PROVIDER_NAME)
            .getCertificate(builder.build(signer))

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
    description: 'Performs real TCP and UDP bind probes (80, 443, TCP/UDP 53, HTTP, HTTPS, custom DNS) surfacing exact ErrnoException values.',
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
            "TCP" to 80,
            "TCP" to 443,
            "TCP" to 53,
            "UDP" to 53,
            "TCP" to httpPort,
            "TCP" to httpsPort,
            "UDP" to dnsPort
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
            val errno = extractErrnoName(e)
            PortProbeResult("TCP", port, privileged, false, errno, e.message ?: "TCP bind failed")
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
            val errno = extractErrnoName(e)
            PortProbeResult("UDP", port, privileged, false, errno, e.message ?: "UDP bind failed")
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

    private val wifiManager =
        context.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager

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
                        val ssid: String?
                        val pass: String?
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                            val cfg: SoftApConfiguration = res.softApConfiguration
                            ssid = cfg.ssid
                            pass = cfg.passphrase
                        } else {
                            @Suppress("DEPRECATION")
                            val cfg = res.wifiConfiguration
                            ssid = cfg?.SSID
                            pass = cfg?.preSharedKey
                        }
                        _state.value = LocalHotspotState(true, ssid, pass, null)
                        LogStore.info("Hotspot", "LocalOnlyHotspot started: SSID=\$ssid (no DHCP DNS port override on Android)")
                    }

                    override fun onStopped() {
                        reservation = null
                        _state.value = LocalHotspotState(false)
                        LogStore.info("Hotspot", "LocalOnlyHotspot stopped.")
                    }

                    override fun onFailed(reason: Int) {
                        reservation = null
                        val reasonLabel = when (reason) {
                            ERROR_NO_CHANNEL -> "ERROR_NO_CHANNEL"
                            ERROR_GENERIC -> "ERROR_GENERIC"
                            ERROR_INCOMPATIBLE_MODE -> "ERROR_INCOMPATIBLE_MODE (disable system hotspot first)"
                            ERROR_TETHERING_DISALLOWED -> "ERROR_TETHERING_DISALLOWED"
                            else -> "CODE_\$reason"
                        }
                        _state.value = LocalHotspotState(false, error = reasonLabel)
                        LogStore.error("Hotspot", "LocalOnlyHotspot failed: \$reasonLabel")
                    }
                },
                Handler(Looper.getMainLooper())
            )
        } catch (se: SecurityException) {
            _state.value = LocalHotspotState(false, error = "Missing runtime Wi-Fi/Location permission")
            LogStore.error("Hotspot", "SecurityException starting LocalOnlyHotspot: \${se.message}")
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
