package com.elnino.host.model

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
    // Loopback default avoids 3s DNS forwarding timeouts against unreachable LAN routers when offline.
    val upstreamDns: String = "127.0.0.1",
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
    val activeHostMode: HostMode,
    val offlineAssetsVerified: Boolean = false,
    val missingRequiredFiles: List<String> = emptyList()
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
