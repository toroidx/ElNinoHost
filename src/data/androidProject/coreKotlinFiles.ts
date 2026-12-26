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
    description: 'Immutable state models for service lifecycle, network interfaces, port probes, TLS certs, and logs.',
    content: `package com.elnino.host.model

enum class ServiceStatus(val label: String) {
    STOPPED("Stopped"),
    STARTING("Starting"),
    RUNNING("Running"),
    ERROR("Error")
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
    val prefixLength: Int
)

data class NetworkSnapshot(
    val primaryIp: String?,
    val primaryInterface: String?,
    val hotspotActive: Boolean,
    val addresses: List<NetworkAddressInfo>,
    val updatedAtMs: Long
)

data class HostConfig(
    val bindHost: String = "0.0.0.0",
    val httpsPort: Int = 8443,
    val httpPort: Int = 8080,
    val dnsPort: Int = 8053,
    val entryFile: String = "server.js",
    val enableWakeLock: Boolean = true,
    val enableHttpFallback: Boolean = false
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

data class LocalHotspotState(
    val active: Boolean = false,
    val ssid: String? = null,
    val passphrase: String? = null,
    val error: String? = null
)

data class RuntimeSnapshot(
    val embeddedNodeCompiled: Boolean = false,
    val nodeProcessAlive: Boolean = false,
    val nodeVersion: String? = null,
    val httpsStatus: ServiceStatus = ServiceStatus.STOPPED,
    val httpsError: String? = null,
    val httpsBoundAddress: String? = null,
    val dnsStatus: ServiceStatus = ServiceStatus.STOPPED,
    val dnsError: String? = null,
    val dnsBoundAddress: String? = null,
    val requestCount: Long = 0,
    val dnsQueryCount: Long = 0,
    val ps5Verified: Boolean = false
)
`,
  },
  {
    path: 'app/src/main/java/com/elnino/host/data/HostPreferences.kt',
    category: 'Core & Networking',
    language: 'kotlin',
    description: 'DataStore persistence for ports, bind address, entry file, and wake lock preferences.',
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
        val HTTPS_PORT = intPreferencesKey("https_port")
        val HTTP_PORT = intPreferencesKey("http_port")
        val DNS_PORT = intPreferencesKey("dns_port")
        val ENTRY_FILE = stringPreferencesKey("entry_file")
        val WAKE_LOCK = booleanPreferencesKey("wake_lock")
        val HTTP_FALLBACK = booleanPreferencesKey("http_fallback")
    }

    val configFlow: Flow<HostConfig> = context.hostDataStore.data.map { prefs ->
        HostConfig(
            bindHost = prefs[Keys.BIND_HOST] ?: "0.0.0.0",
            httpsPort = prefs[Keys.HTTPS_PORT] ?: 8443,
            httpPort = prefs[Keys.HTTP_PORT] ?: 8080,
            dnsPort = prefs[Keys.DNS_PORT] ?: 8053,
            entryFile = prefs[Keys.ENTRY_FILE] ?: "server.js",
            enableWakeLock = prefs[Keys.WAKE_LOCK] ?: true,
            enableHttpFallback = prefs[Keys.HTTP_FALLBACK] ?: false
        )
    }

    suspend fun save(config: HostConfig) {
        context.hostDataStore.edit { prefs ->
            prefs[Keys.BIND_HOST] = config.bindHost.trim().ifEmpty { "0.0.0.0" }
            prefs[Keys.HTTPS_PORT] = config.httpsPort.coerceIn(1, 65535)
            prefs[Keys.HTTP_PORT] = config.httpPort.coerceIn(1, 65535)
            prefs[Keys.DNS_PORT] = config.dnsPort.coerceIn(1, 65535)
            prefs[Keys.ENTRY_FILE] = config.entryFile.trim().ifEmpty { "server.js" }
            prefs[Keys.WAKE_LOCK] = config.enableWakeLock
            prefs[Keys.HTTP_FALLBACK] = config.enableHttpFallback
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/elnino/host/data/LogStore.kt',
    category: 'Core & Networking',
    language: 'kotlin',
    description: 'Thread-safe bounded ring buffer holding live Kotlin, JNI, HTTPS, and DNS logs.',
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
    private const val MAX_ENTRIES = 1000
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
    description: 'Enumerates real IPv4 hotspot/AP and LAN addresses across OnePlus OxygenOS interfaces (ap*, swlan*, wlan*, softap*).',
    content: `package com.elnino.host.core

import com.elnino.host.model.NetworkAddressInfo
import com.elnino.host.model.NetworkSnapshot
import java.net.Inet4Address
import java.net.NetworkInterface
import java.util.Collections

object NetworkInterfaceDetector {

    private val hotspotPrefixes = listOf(
        "ap", "swlan", "softap", "wlan1", "wlan2", "rndis", "tether"
    )

    fun scan(): NetworkSnapshot {
        val found = mutableListOf<NetworkAddressInfo>()
        try {
            val interfaces = Collections.list(NetworkInterface.getNetworkInterfaces())
            for (nif in interfaces) {
                if (!nif.isUp) continue
                val name = nif.name.lowercase()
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
                                prefixLength = ifaceAddr.networkPrefixLength.toInt()
                            )
                        )
                    }
                }
            }
        } catch (e: Exception) {
            return NetworkSnapshot(
                primaryIp = null,
                primaryInterface = null,
                hotspotActive = false,
                addresses = emptyList(),
                updatedAtMs = System.currentTimeMillis()
            )
        }

        val hotspot = found.firstOrNull { it.isHotspotLikely && !it.isLoopback }
        val lan = found.firstOrNull {
            !it.isLoopback && (it.interfaceName.startsWith("wlan") || it.interfaceName.startsWith("eth"))
        }
        val chosen = hotspot ?: lan ?: found.firstOrNull { !it.isLoopback }

        return NetworkSnapshot(
            primaryIp = chosen?.ipAddress,
            primaryInterface = chosen?.interfaceName,
            hotspotActive = hotspot != null,
            addresses = found.sortedWith(
                compareByDescending<NetworkAddressInfo> { it.isHotspotLikely }
                    .thenBy { it.isLoopback }
                    .thenBy { it.interfaceName }
            ),
            updatedAtMs = System.currentTimeMillis()
        )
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
            // Leaf asset file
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
    description: 'Offline BouncyCastle ECDSA P-256 self-signed X.509 generator with live hotspot IP and manuals.playstation.net SANs.',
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
            return CertStatus(
                exists = false,
                certPath = certFile.absolutePath,
                keyPath = keyFile.absolutePath,
                sanList = emptyList(),
                expiresAtMs = null,
                fingerprintSha256 = null
            )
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

            CertStatus(
                exists = true,
                certPath = certFile.absolutePath,
                keyPath = keyFile.absolutePath,
                sanList = sans,
                expiresAtMs = cert.notAfter.time,
                fingerprintSha256 = fp
            )
        } catch (_: Exception) {
            CertStatus(
                exists = false,
                certPath = certFile.absolutePath,
                keyPath = keyFile.absolutePath,
                sanList = emptyList(),
                expiresAtMs = null,
                fingerprintSha256 = null
            )
        }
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

        val builder = JcaX509v3CertificateBuilder(
            subject,
            serial,
            notBefore,
            notAfter,
            subject,
            keyPair.public
        )

        val names = mutableListOf(
            GeneralName(GeneralName.dNSName, "manuals.playstation.net"),
            GeneralName(GeneralName.dNSName, "localhost"),
            GeneralName(GeneralName.iPAddress, "127.0.0.1")
        )
        if (!hotspotIp.isNullOrBlank() && hotspotIp != "127.0.0.1") {
            names.add(GeneralName(GeneralName.iPAddress, hotspotIp))
        }

        builder.addExtension(
            Extension.subjectAlternativeName,
            false,
            GeneralNames(names.toTypedArray())
        )
        builder.addExtension(
            Extension.basicConstraints,
            true,
            BasicConstraints(true)
        )
        builder.addExtension(
            Extension.keyUsage,
            true,
            KeyUsage(KeyUsage.digitalSignature or KeyUsage.keyCertSign)
        )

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
    description: 'Performs real TCP and UDP bind probes to report exact Android errno results (EACCES, EADDRINUSE) with zero faking.',
    content: `package com.elnino.host.core

import android.system.ErrnoException
import android.system.OsConstants
import com.elnino.host.model.PortProbeResult
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket

object PortProbe {

    fun probeDefaultMatrix(bindHost: String, httpsPort: Int, httpPort: Int, dnsPort: Int): List<PortProbeResult> {
        val candidates = listOf(
            "TCP" to 443,
            "TCP" to 80,
            "UDP" to 53,
            "TCP" to httpsPort,
            "TCP" to httpPort,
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
            PortProbeResult(
                protocol = "TCP",
                port = port,
                privileged = privileged,
                bindable = true,
                errnoName = null,
                message = "Bind succeeded on \$host:\$port"
            )
        } catch (e: Exception) {
            val errno = extractErrnoName(e)
            PortProbeResult(
                protocol = "TCP",
                port = port,
                privileged = privileged,
                bindable = false,
                errnoName = errno,
                message = e.message ?: "TCP bind failed"
            )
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
            PortProbeResult(
                protocol = "UDP",
                port = port,
                privileged = privileged,
                bindable = true,
                errnoName = null,
                message = "Bind succeeded on \$host:\$port"
            )
        } catch (e: Exception) {
            val errno = extractErrnoName(e)
            PortProbeResult(
                protocol = "UDP",
                port = port,
                privileged = privileged,
                bindable = false,
                errnoName = errno,
                message = e.message ?: "UDP bind failed"
            )
        } finally {
            try { socket?.close() } catch (_: Exception) {}
        }
    }

    private fun extractErrnoName(t: Throwable): String? {
        var cur: Throwable? = t
        while (cur != null) {
            if (cur is ErrnoException) {
                return OsConstants.errnoName(cur.errno)
            }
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
                        _state.value = LocalHotspotState(
                            active = true,
                            ssid = ssid,
                            passphrase = pass,
                            error = null
                        )
                        LogStore.info("Hotspot", "LocalOnlyHotspot started: SSID=\$ssid (no DHCP DNS port override on Android)")
                    }

                    override fun onStopped() {
                        reservation = null
                        _state.value = LocalHotspotState(active = false)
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
                        _state.value = LocalHotspotState(active = false, error = reasonLabel)
                        LogStore.error("Hotspot", "LocalOnlyHotspot failed: \$reasonLabel")
                    }
                },
                Handler(Looper.getMainLooper())
            )
        } catch (se: SecurityException) {
            _state.value = LocalHotspotState(active = false, error = "Missing runtime Wi-Fi/Location permission")
            LogStore.error("Hotspot", "SecurityException starting LocalOnlyHotspot: \${se.message}")
        }
    }

    fun stop() {
        try {
            reservation?.close()
        } catch (_: Exception) {}
        reservation = null
        _state.value = LocalHotspotState(active = false)
    }
}
`,
  },
];
