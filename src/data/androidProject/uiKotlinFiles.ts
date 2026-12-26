import { ProjectFile } from './types';

export const uiKotlinFiles: ProjectFile[] = [
  {
    path: 'app/src/main/java/com/elnino/host/ui/theme/Theme.kt',
    category: 'Compose UI',
    language: 'kotlin',
    description: 'Obsidian dark Material 3 palette matching the ElNino Host engineering aesthetic.',
    content: `package com.elnino.host.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

val CanvasBg = Color(0xFF090B0E)
val SurfaceCard = Color(0xFF11141A)
val SurfaceElevated = Color(0xFF171B22)
val LineHairline = Color(0x14FFFFFF)
val InkPrimary = Color(0xFFE8ECF2)
val InkMuted = Color(0xFF939CAD)
val AccentBlue = Color(0xFF3B82F6)
val StateOk = Color(0xFF10B981)
val StateWarn = Color(0xFFF59E0B)
val StateErr = Color(0xFFEF4444)

private val ElNinoDarkColors = darkColorScheme(
    primary = AccentBlue,
    onPrimary = Color.White,
    background = CanvasBg,
    onBackground = InkPrimary,
    surface = SurfaceCard,
    onSurface = InkPrimary,
    surfaceVariant = SurfaceElevated,
    onSurfaceVariant = InkMuted,
    outline = LineHairline,
    error = StateErr,
    onError = Color.White
)

@Composable
fun ElNinoHostTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = ElNinoDarkColors,
        content = content
    )
}
`,
  },
  {
    path: 'app/src/main/java/com/elnino/host/ui/HostViewModel.kt',
    category: 'Compose UI',
    language: 'kotlin',
    description: 'AndroidViewModel managing HotspotMonitor, DnsDiagnosticsEngine, ConnectivityTester, PortProbe, TLS certs, logs, and independent HTTP/HTTPS/DNS actions.',
    content: `package com.elnino.host.ui

import android.app.Application
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.elnino.host.core.AssetExtractor
import com.elnino.host.core.ConnectivityTester
import com.elnino.host.core.DnsDiagnosticsEngine
import com.elnino.host.core.HotspotMonitor
import com.elnino.host.core.LocalHotspotController
import com.elnino.host.core.PortProbe
import com.elnino.host.core.TlsCertGenerator
import com.elnino.host.data.HostPreferences
import com.elnino.host.data.LogStore
import com.elnino.host.model.CertStatus
import com.elnino.host.model.HostConfig
import com.elnino.host.model.PortProbeResult
import com.elnino.host.runtime.NodeRuntimeBridge
import com.elnino.host.service.ElNinoForegroundService
import com.elnino.host.service.ServiceStateHolder
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

class HostViewModel(app: Application) : AndroidViewModel(app) {

    private val ctx: Context get() = getApplication<Application>().applicationContext
    private val preferences = HostPreferences(ctx)
    private val certGenerator = TlsCertGenerator(ctx)
    private val extractor = AssetExtractor(ctx)
    private val hotspotController = LocalHotspotController(ctx)
    private val hotspotMonitor = HotspotMonitor(ctx)

    val config: StateFlow<HostConfig> = preferences.configFlow.stateIn(
        viewModelScope, SharingStarted.WhileSubscribed(5000), HostConfig()
    )

    val runtime = ServiceStateHolder.runtime
    val bundleInfo = ServiceStateHolder.bundleInfo
    val dnsReport = ServiceStateHolder.dnsReport
    val connectivityChecks = ServiceStateHolder.connectivityChecks
    val observedClients = ServiceStateHolder.observedClients
    val logs = LogStore.logs
    val localHotspot = hotspotController.state
    val network = hotspotMonitor.snapshot

    private val _certStatus = MutableStateFlow(certGenerator.status())
    val certStatus: StateFlow<CertStatus> = _certStatus.asStateFlow()

    private val _probes = MutableStateFlow<List<PortProbeResult>>(emptyList())
    val probes: StateFlow<List<PortProbeResult>> = _probes.asStateFlow()

    init {
        hotspotMonitor.start()
        viewModelScope.launch(Dispatchers.IO) {
            val cfg = preferences.configFlow.first()
            ServiceStateHolder.updateBundle(extractor.ensureExtracted(cfg.entryFile))
            if (!NodeRuntimeBridge.isNodeAvailable()) {
                LogStore.warn("Runtime", "libnode.so missing — network/DNS diagnostics stay active; Node server requires arm64-v8a/libnode.so.")
            }
            _certStatus.value = certGenerator.status()
            runFullDiagnostics()
        }

        // Poll interface list periodically to catch IP assignment quickly after hotspot toggle.
        viewModelScope.launch(Dispatchers.IO) {
            while (isActive) {
                hotspotMonitor.refresh()
                delay(2500L)
            }
        }
    }

    fun refreshNetwork() {
        viewModelScope.launch(Dispatchers.IO) {
            hotspotMonitor.refresh("Manual scan")
            val snap = network.value
            LogStore.info("Network", "Scanned -> primary=\${snap.primaryIp ?: "none"} (\${snap.primaryInterface ?: "-"}), hotspot=\${snap.hotspotLifecycle.label}")
        }
    }

    fun runPortProbes() {
        viewModelScope.launch(Dispatchers.IO) {
            val cfg = config.value
            val results = PortProbe.probeDefaultMatrix(cfg.bindHost, cfg.httpPort, cfg.httpsPort, cfg.dnsPort)
            _probes.value = results
            LogStore.info("Probe", "Port probes done: \${results.count { it.bindable }} bindable, \${results.count { !it.bindable }} blocked/busy.")
        }
    }

    fun runDnsDiagnostics() {
        viewModelScope.launch(Dispatchers.IO) {
            val cfg = config.value
            val report = DnsDiagnosticsEngine.runDiagnostics(cfg.bindHost, cfg.dnsPort, network.value)
            ServiceStateHolder.updateDnsReport(report)
            LogStore.info("DNS-Diag", report.summary)
        }
    }

    fun runConnectivityTests() {
        viewModelScope.launch(Dispatchers.IO) {
            val cfg = config.value
            val checks = ConnectivityTester.runSelfChecks(cfg, network.value.primaryIp)
            ServiceStateHolder.updateConnectivityChecks(checks)
            val okCount = checks.count { it.reachable }
            LogStore.info("Connect", "Self-checks finished: \$okCount/\${checks.size} reachable (Tier 3 requires an external hotspot client).")
        }
    }

    fun runFullDiagnostics() {
        runPortProbes()
        runDnsDiagnostics()
        runConnectivityTests()
    }

    fun regenerateCert() {
        viewModelScope.launch(Dispatchers.IO) {
            val ip = network.value.primaryIp
            _certStatus.value = certGenerator.generate(ip)
            LogStore.info("TLS", "Regenerated ECDSA P-256 cert for SAN IP=\${ip ?: "none"}")
        }
    }

    fun saveConfig(updated: HostConfig) {
        viewModelScope.launch(Dispatchers.IO) {
            preferences.save(updated)
            ServiceStateHolder.updateBundle(extractor.ensureExtracted(updated.entryFile))
            LogStore.info("Config", "Saved HTTP=\${updated.httpPort}, HTTPS=\${updated.httpsPort}, DNS=\${updated.dnsPort}, entry=\${updated.entryFile}")
            runFullDiagnostics()
        }
    }

    fun startHttp() = ElNinoForegroundService.dispatch(ctx, ElNinoForegroundService.ACTION_START_HTTP)
    fun stopHttp() = ElNinoForegroundService.dispatch(ctx, ElNinoForegroundService.ACTION_STOP_HTTP)
    fun startHttps() = ElNinoForegroundService.dispatch(ctx, ElNinoForegroundService.ACTION_START_HTTPS)
    fun stopHttps() = ElNinoForegroundService.dispatch(ctx, ElNinoForegroundService.ACTION_STOP_HTTPS)
    fun startDns() = ElNinoForegroundService.dispatch(ctx, ElNinoForegroundService.ACTION_START_DNS)
    fun stopDns() = ElNinoForegroundService.dispatch(ctx, ElNinoForegroundService.ACTION_STOP_DNS)
    fun startAll() = ElNinoForegroundService.dispatch(ctx, ElNinoForegroundService.ACTION_START_ALL)
    fun stopAll() = ElNinoForegroundService.dispatch(ctx, ElNinoForegroundService.ACTION_STOP_ALL)

    fun startLocalOnlyHotspot() = hotspotController.start()
    fun stopLocalOnlyHotspot() = hotspotController.stop()
    fun clearLogs() = LogStore.clear()

    fun copyToClipboard(label: String, text: String) {
        val cm = ctx.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        cm.setPrimaryClip(ClipData.newPlainText(label, text))
    }

    override fun onCleared() {
        hotspotMonitor.stop()
        hotspotController.stop()
        super.onCleared()
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/elnino/host/ui/screens/DashboardScreen.kt',
    category: 'Compose UI',
    language: 'kotlin',
    description: 'Dark dashboard featuring hotspot status, IP/interface metadata, Node runtime state, independent HTTP/HTTPS/DNS controls, DNS diagnostic status, 3-tier connectivity summary, and live logs.',
    content: `package com.elnino.host.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ContentCopy
import androidx.compose.material.icons.outlined.Refresh
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.elnino.host.model.ConnectivityCheckResult
import com.elnino.host.model.DnsDiagnosticsReport
import com.elnino.host.model.ElNinoBundleInfo
import com.elnino.host.model.HostConfig
import com.elnino.host.model.LogEntry
import com.elnino.host.model.LogLevel
import com.elnino.host.model.NetworkSnapshot
import com.elnino.host.model.ObservedClientEvent
import com.elnino.host.model.RuntimeSnapshot
import com.elnino.host.model.ServiceStatus
import com.elnino.host.ui.theme.AccentBlue
import com.elnino.host.ui.theme.InkMuted
import com.elnino.host.ui.theme.InkPrimary
import com.elnino.host.ui.theme.LineHairline
import com.elnino.host.ui.theme.StateErr
import com.elnino.host.ui.theme.StateOk
import com.elnino.host.ui.theme.StateWarn
import com.elnino.host.ui.theme.SurfaceCard

@Composable
fun DashboardScreen(
    network: NetworkSnapshot,
    config: HostConfig,
    runtime: RuntimeSnapshot,
    bundle: ElNinoBundleInfo?,
    dnsReport: DnsDiagnosticsReport?,
    connectivityChecks: List<ConnectivityCheckResult>,
    observedClients: List<ObservedClientEvent>,
    logs: List<LogEntry>,
    onRefreshNetwork: () -> Unit,
    onRunChecks: () -> Unit,
    onCopyIp: (String) -> Unit,
    onStartHttp: () -> Unit,
    onStopHttp: () -> Unit,
    onStartHttps: () -> Unit,
    onStopHttps: () -> Unit,
    onStartDns: () -> Unit,
    onStopDns: () -> Unit,
    onStartAll: () -> Unit,
    onStopAll: () -> Unit
) {
    val externalVerified = observedClients.any { it.isExternalToPhone }
    val primaryAddr = network.addresses.firstOrNull { it.ipAddress == network.primaryIp }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Text("ElNino Host", fontSize = 24.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
        Text("OnePlus 13R · Android 17 · ARM64 · Unrooted", fontSize = 13.sp, color = InkMuted)

        // Hotspot Status & Local IP
        Surface(
            color = SurfaceCard,
            shape = RoundedCornerShape(12.dp),
            border = BorderStroke(1.dp, LineHairline),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "Hotspot: \${network.hotspotLifecycle.label}",
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Medium,
                            color = if (network.hotspotActive) StateOk else StateWarn
                        )
                        Spacer(Modifier.height(2.dp))
                        Text(
                            text = network.primaryIp ?: "No AP / LAN IP",
                            fontSize = 24.sp,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.Medium,
                            color = InkPrimary
                        )
                    }
                    Row {
                        if (network.primaryIp != null) {
                            IconButton(onClick = { onCopyIp(network.primaryIp) }) {
                                Icon(Icons.Outlined.ContentCopy, contentDescription = "Copy IP", tint = InkMuted)
                            }
                        }
                        IconButton(onClick = onRefreshNetwork) {
                            Icon(Icons.Outlined.Refresh, contentDescription = "Refresh network", tint = InkMuted)
                        }
                    }
                }
                Text(
                    text = "Interface: \${network.primaryInterface ?: "none"} · CIDR: /\${primaryAddr?.prefixLength ?: "-"} · MTU: \${primaryAddr?.mtu ?: "-"}",
                    fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = InkMuted
                )
            }
        }

        // Batch controls
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Button(
                onClick = onStartAll,
                colors = ButtonDefaults.buttonColors(containerColor = AccentBlue),
                shape = RoundedCornerShape(10.dp),
                modifier = Modifier.weight(1f)
            ) { Text("Start All") }
            OutlinedButton(
                onClick = onStopAll,
                border = BorderStroke(1.dp, LineHairline),
                shape = RoundedCornerShape(10.dp),
                modifier = Modifier.weight(1f)
            ) { Text("Stop All", color = InkPrimary) }
        }

        // Node.js Runtime Status
        Surface(
            color = SurfaceCard,
            shape = RoundedCornerShape(12.dp),
            border = BorderStroke(1.dp, LineHairline),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("Node.js Runtime & Bundle", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
                HorizontalDivider(color = LineHairline)
                KvRow("Native Bridge ABI", runtime.nativeAbi, InkMuted)
                KvRow(
                    "Embedded libnode.so",
                    when {
                        runtime.nodeProcessAlive -> "Running (\${runtime.nodeVersion ?: "active"})"
                        runtime.embeddedNodeCompiled -> "Compiled (idle)"
                        else -> "Missing at build"
                    },
                    when {
                        runtime.nodeProcessAlive -> StateOk
                        runtime.embeddedNodeCompiled -> InkPrimary
                        else -> StateWarn
                    }
                )
                KvRow(
                    "ElNino Entry",
                    if (bundle?.entryFileFound == true) "\${bundle.entryFileName} (passthrough)" else "Self-test (/health)",
                    if (bundle?.entryFileFound == true) StateOk else StateWarn
                )
            }
        }

        // Independent HTTP / HTTPS / DNS controls
        ServiceCard(
            title = "HTTP Server",
            endpoint = "\${config.bindHost}:\${config.httpPort}",
            status = runtime.httpStatus,
            bound = runtime.httpBoundAddress,
            error = runtime.httpError,
            counter = "Requests: \${runtime.httpRequestCount}",
            onStart = onStartHttp,
            onStop = onStopHttp
        )
        ServiceCard(
            title = "HTTPS Server",
            endpoint = "\${config.bindHost}:\${config.httpsPort}",
            status = runtime.httpsStatus,
            bound = runtime.httpsBoundAddress,
            error = runtime.httpsError,
            counter = "Requests: \${runtime.httpsRequestCount}",
            onStart = onStartHttps,
            onStop = onStopHttps
        )
        ServiceCard(
            title = "DNS Server (Unprivileged UDP)",
            endpoint = "\${config.bindHost}:\${config.dnsPort}",
            status = runtime.dnsStatus,
            bound = runtime.dnsBoundAddress,
            error = runtime.dnsError,
            counter = "Queries: \${runtime.dnsQueryCount}",
            onStart = onStartDns,
            onStop = onStopDns
        )

        // DNS Diagnostic Status
        Surface(
            color = SurfaceCard,
            shape = RoundedCornerShape(12.dp),
            border = BorderStroke(1.dp, LineHairline),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("DNS Diagnostics", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
                HorizontalDivider(color = LineHairline)
                KvRow(
                    "Port 53 Bind",
                    if (dnsReport == null) "Not probed" else if (dnsReport.port53UdpBindable) "Bindable" else "Blocked (EACCES)",
                    if (dnsReport?.port53UdpBindable == true) StateOk else StateErr
                )
                KvRow(
                    "UDP :\${config.dnsPort} Bind",
                    if (dnsReport == null) "Not probed" else if (dnsReport.customPortBindable) "Bindable" else "Unavailable",
                    if (dnsReport?.customPortBindable == true) StateOk else StateWarn
                )
                if (dnsReport != null) {
                    Text(dnsReport.summary, fontSize = 12.sp, color = InkMuted)
                }
            }
        }

        // 3-Tier Connectivity Summary
        Surface(
            color = SurfaceCard,
            shape = RoundedCornerShape(12.dp),
            border = BorderStroke(1.dp, LineHairline),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("3-Tier Reachability", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
                    OutlinedButton(onClick = onRunChecks, border = BorderStroke(1.dp, LineHairline)) {
                        Text("Run Test", color = InkPrimary, fontSize = 12.sp)
                    }
                }
                val t1Ok = connectivityChecks.any { it.tierLabel.startsWith("Tier 1") && it.reachable }
                val t2Ok = connectivityChecks.any { it.tierLabel.startsWith("Tier 2") && it.reachable }
                KvRow("Tier 1 · Local Loopback", if (t1Ok) "Reachable" else "Not reachable", if (t1Ok) StateOk else InkMuted)
                KvRow("Tier 2 · Interface IP", if (t2Ok) "Reachable" else "Not reachable", if (t2Ok) StateOk else InkMuted)
                KvRow(
                    "Tier 3 · External Hotspot Client",
                    if (externalVerified) "\${runtime.externalClientCount} inbound" else "Awaiting remote client",
                    if (externalVerified) StateOk else StateWarn
                )
            }
        }

        // Recent Live Logs preview
        Surface(
            color = SurfaceCard,
            shape = RoundedCornerShape(12.dp),
            border = BorderStroke(1.dp, LineHairline),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("Recent Logs", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
                HorizontalDivider(color = LineHairline)
                val recent = logs.takeLast(5).asReversed()
                if (recent.isEmpty()) {
                    Text("No events logged yet.", fontSize = 12.sp, color = InkMuted)
                } else {
                    recent.forEach { entry ->
                        val c = when (entry.level) {
                            LogLevel.ERROR -> StateErr
                            LogLevel.WARN -> StateWarn
                            else -> InkMuted
                        }
                        Text(
                            "[\${entry.source}] \${entry.message}",
                            fontSize = 11.sp,
                            fontFamily = FontFamily.Monospace,
                            color = c,
                            maxLines = 2
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun ServiceCard(
    title: String,
    endpoint: String,
    status: ServiceStatus,
    bound: String?,
    error: String?,
    counter: String,
    onStart: () -> Unit,
    onStop: () -> Unit
) {
    val color = when (status) {
        ServiceStatus.RUNNING -> StateOk
        ServiceStatus.STARTING -> StateWarn
        ServiceStatus.ERROR -> StateErr
        ServiceStatus.STOPPED -> InkMuted
    }
    Surface(
        color = SurfaceCard,
        shape = RoundedCornerShape(12.dp),
        border = BorderStroke(1.dp, LineHairline),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Column {
                    Text(title, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
                    Text(endpoint, fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = InkMuted)
                }
                Text(status.label, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = color)
            }
            if (bound != null) Text("Bound: \$bound", fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = StateOk)
            if (error != null) Text("Error: \$error", fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = StateErr)
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text(counter, fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = InkMuted)
                if (status == ServiceStatus.RUNNING || status == ServiceStatus.STARTING) {
                    OutlinedButton(onClick = onStop, border = BorderStroke(1.dp, LineHairline)) { Text("Stop", color = InkPrimary) }
                } else {
                    Button(onClick = onStart, colors = ButtonDefaults.buttonColors(containerColor = AccentBlue)) { Text("Start") }
                }
            }
        }
    }
}

@Composable
private fun KvRow(label: String, value: String, valueColor: Color) {
    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(label, fontSize = 12.5.sp, color = InkMuted)
        Text(value, fontSize = 12.5.sp, fontFamily = FontFamily.Monospace, color = valueColor)
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/elnino/host/ui/screens/SetupGuideScreen.kt',
    category: 'Compose UI',
    language: 'kotlin',
    description: 'Guided setup flow dynamically displaying live hotspot IP, HTTP/HTTPS/DNS URLs, and 3-tier verification instructions.',
    content: `package com.elnino.host.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.elnino.host.model.HostConfig
import com.elnino.host.model.NetworkSnapshot
import com.elnino.host.ui.theme.InkMuted
import com.elnino.host.ui.theme.InkPrimary
import com.elnino.host.ui.theme.LineHairline
import com.elnino.host.ui.theme.StateWarn
import com.elnino.host.ui.theme.SurfaceCard

@Composable
fun SetupGuideScreen(network: NetworkSnapshot, config: HostConfig) {
    val ip = network.primaryIp ?: "<phone-hotspot-ip>"
    val steps = listOf(
        "1. Enable Personal Hotspot (Offline OK)" to
            "Turn on Personal Hotspot in OxygenOS Settings (mobile data can stay OFF). Confirm Dashboard shows Hotspot: Active and IP \$ip.",
        "2. Start HTTP, HTTPS & DNS Services" to
            "Use unprivileged ports (\${config.httpPort} HTTP, \${config.httpsPort} HTTPS, \${config.dnsPort} UDP DNS). Privileged ports 53/80/443 return EACCES on stock unrooted Android.",
        "3. Connect a Second Device or PS5 to the Hotspot" to
            "Connect the client device to the OnePlus 13R Wi-Fi hotspot. Open http://\$ip:\${config.httpPort}/health or https://\$ip:\${config.httpsPort}/health to confirm Tier 3 external reachability.",
        "4. PS5 DNS Port Limitation" to
            "PS5 only sends DNS queries to UDP port 53 (owned by Android’s built-in dnsmasq). A stock unrooted phone cannot intercept port 53 for tethered clients unless an offline LAN/travel router forwards :53 → :\${config.dnsPort} and :443 → :\${config.httpsPort}."
    )

    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Text("Hotspot & PS5 Setup", fontSize = 22.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
        Text("Verify Tier 3 with a real client connected to the hotspot before claiming PS5 support.", fontSize = 13.sp, color = StateWarn)

        steps.forEach { (title, body) ->
            Surface(color = SurfaceCard, shape = RoundedCornerShape(12.dp), border = BorderStroke(1.dp, LineHairline), modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(title, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
                    Text(body, fontSize = 13.sp, lineHeight = 19.sp, color = InkMuted)
                }
            }
        }

        Surface(color = SurfaceCard, shape = RoundedCornerShape(12.dp), border = BorderStroke(1.dp, LineHairline), modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("Live Hotspot Endpoints", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
                Text("HTTP:  http://\$ip:\${config.httpPort}/health", fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = InkMuted)
                Text("HTTPS: https://\$ip:\${config.httpsPort}/health", fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = InkMuted)
                Text("DNS:   dig -p \${config.dnsPort} @\$ip manuals.playstation.net", fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = InkMuted)
            }
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/elnino/host/ui/screens/LogsScreen.kt',
    category: 'Compose UI',
    language: 'kotlin',
    description: 'Live searchable log viewer with level filters, clear action, and clipboard export.',
    content: `package com.elnino.host.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.FilterChip
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.elnino.host.data.LogStore
import com.elnino.host.model.LogEntry
import com.elnino.host.model.LogLevel
import com.elnino.host.ui.theme.InkMuted
import com.elnino.host.ui.theme.InkPrimary
import com.elnino.host.ui.theme.LineHairline
import com.elnino.host.ui.theme.StateErr
import com.elnino.host.ui.theme.StateWarn
import com.elnino.host.ui.theme.SurfaceCard
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@Composable
fun LogsScreen(logs: List<LogEntry>, onClear: () -> Unit, onCopyAll: (String) -> Unit) {
    var query by remember { mutableStateOf("") }
    var filterLevel by remember { mutableStateOf<LogLevel?>(null) }
    val fmt = remember { SimpleDateFormat("HH:mm:ss", Locale.US) }

    val filtered = remember(logs, query, filterLevel) {
        logs.asReversed().filter { entry ->
            (filterLevel == null || entry.level == filterLevel) &&
                (query.isBlank() || entry.message.contains(query, ignoreCase = true) || entry.source.contains(query, ignoreCase = true))
        }
    }

    Column(modifier = Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text("Service Logs (\${filtered.size})", fontSize = 20.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { onCopyAll(LogStore.exportPlainText()) }, border = BorderStroke(1.dp, LineHairline)) { Text("Copy", color = InkPrimary) }
                OutlinedButton(onClick = onClear, border = BorderStroke(1.dp, LineHairline)) { Text("Clear", color = InkPrimary) }
            }
        }
        OutlinedTextField(value = query, onValueChange = { query = it }, placeholder = { Text("Filter logs...") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf(null to "All", LogLevel.ERROR to "Errors", LogLevel.WARN to "Warn", LogLevel.INFO to "Info").forEach { (lvl, label) ->
                FilterChip(selected = filterLevel == lvl, onClick = { filterLevel = lvl }, label = { Text(label) })
            }
        }
        Surface(color = SurfaceCard, shape = RoundedCornerShape(12.dp), border = BorderStroke(1.dp, LineHairline), modifier = Modifier.weight(1f).fillMaxWidth()) {
            if (filtered.isEmpty()) {
                Column(modifier = Modifier.padding(20.dp)) { Text("No matching log entries.", color = InkMuted, fontSize = 13.sp) }
            } else {
                LazyColumn(modifier = Modifier.fillMaxSize().padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    items(filtered, key = { it.id }) { entry ->
                        val color = when (entry.level) { LogLevel.ERROR -> StateErr; LogLevel.WARN -> StateWarn; else -> InkPrimary }
                        Text("\${fmt.format(Date(entry.timestampMs))} [\${entry.level.label}] \${entry.source}: \${entry.message}", fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = color, lineHeight = 16.sp)
                    }
                }
            }
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/elnino/host/ui/screens/DiagnosticsScreen.kt',
    category: 'Compose UI',
    language: 'kotlin',
    description: 'Comprehensive diagnostics screen: port bind probes, raw RFC 1035 DNS resolution probes, Tier 1/2 HTTP/HTTPS checks, observed external hotspot clients, TLS cert SANs, and interfaces.',
    content: `package com.elnino.host.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.elnino.host.model.CertStatus
import com.elnino.host.model.ConnectivityCheckResult
import com.elnino.host.model.DnsDiagnosticsReport
import com.elnino.host.model.NetworkSnapshot
import com.elnino.host.model.ObservedClientEvent
import com.elnino.host.model.PortProbeResult
import com.elnino.host.ui.theme.AccentBlue
import com.elnino.host.ui.theme.InkMuted
import com.elnino.host.ui.theme.InkPrimary
import com.elnino.host.ui.theme.LineHairline
import com.elnino.host.ui.theme.StateErr
import com.elnino.host.ui.theme.StateOk
import com.elnino.host.ui.theme.StateWarn
import com.elnino.host.ui.theme.SurfaceCard

@Composable
fun DiagnosticsScreen(
    probes: List<PortProbeResult>,
    dnsReport: DnsDiagnosticsReport?,
    connectivityChecks: List<ConnectivityCheckResult>,
    observedClients: List<ObservedClientEvent>,
    network: NetworkSnapshot,
    certStatus: CertStatus,
    onRunFullDiagnostics: () -> Unit,
    onRegenerateCert: () -> Unit
) {
    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text("Diagnostics", fontSize = 22.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
            Button(onClick = onRunFullDiagnostics, colors = ButtonDefaults.buttonColors(containerColor = AccentBlue)) {
                Text("Run All Tests")
            }
        }

        // Connectivity Tier 1 & 2 Probes
        Surface(color = SurfaceCard, shape = RoundedCornerShape(12.dp), border = BorderStroke(1.dp, LineHairline), modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("HTTP / HTTPS Reachability Checks", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
                HorizontalDivider(color = LineHairline)
                if (connectivityChecks.isEmpty()) {
                    Text("Tap Run All Tests to probe loopback & interface IP.", fontSize = 12.sp, color = InkMuted)
                } else {
                    connectivityChecks.forEach { c ->
                        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Text("\${c.tierLabel} · \${c.protocol}", fontSize = 12.sp, color = InkPrimary, fontWeight = FontWeight.Medium)
                                Text(if (c.reachable) "OK" else "FAIL", fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = if (c.reachable) StateOk else StateErr)
                            }
                            Text(c.url, fontSize = 11.sp, fontFamily = FontFamily.Monospace, color = InkMuted)
                            Text(c.detail, fontSize = 11.sp, color = InkMuted)
                        }
                    }
                }
            }
        }

        // Tier 3: Real Observed Inbound Clients
        Surface(color = SurfaceCard, shape = RoundedCornerShape(12.dp), border = BorderStroke(1.dp, LineHairline), modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("Observed Inbound Clients (Tier 3 Proof)", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
                HorizontalDivider(color = LineHairline)
                if (observedClients.isEmpty()) {
                    Text("No inbound packets observed yet. Open http://<hotspot-ip>:<port>/health from another device.", fontSize = 12.sp, color = StateWarn)
                } else {
                    observedClients.take(8).forEach { ev ->
                        Text(
                            "\${ev.clientIp} · \${ev.protocol} \${ev.path}\${if (ev.isExternalToPhone) " [EXTERNAL]" else " [local]"}",
                            fontSize = 11.5.sp, fontFamily = FontFamily.Monospace,
                            color = if (ev.isExternalToPhone) StateOk else InkMuted
                        )
                    }
                }
            }
        }

        // DNS Diagnostics (RFC 1035)
        Surface(color = SurfaceCard, shape = RoundedCornerShape(12.dp), border = BorderStroke(1.dp, LineHairline), modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("DNS Resolution & Port 53 Audit", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
                HorizontalDivider(color = LineHairline)
                if (dnsReport == null) {
                    Text("No DNS report yet.", fontSize = 12.sp, color = InkMuted)
                } else {
                    Text(dnsReport.summary, fontSize = 12.sp, color = InkPrimary)
                    dnsReport.probes.forEach { p ->
                        Column {
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Text("\${p.targetLabel}", fontSize = 12.sp, color = InkPrimary)
                                Text(if (p.reachable) (p.rcode ?: "OK") else "NO REPLY", fontSize = 11.5.sp, fontFamily = FontFamily.Monospace, color = if (p.reachable) StateOk else StateErr)
                            }
                            Text(
                                "\${p.targetIp}:\${p.targetPort} · \${p.latencyMs}ms · \${if (p.resolvedIps.isNotEmpty()) p.resolvedIps.joinToString(",") else (p.error ?: "no A records")}",
                                fontSize = 11.sp, fontFamily = FontFamily.Monospace, color = InkMuted
                            )
                        }
                    }
                }
            }
        }

        // Raw Socket Bind Probes
        Surface(color = SurfaceCard, shape = RoundedCornerShape(12.dp), border = BorderStroke(1.dp, LineHairline), modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Socket Bind Probes", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
                HorizontalDivider(color = LineHairline)
                probes.forEach { p ->
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("\${p.protocol} :\${p.port}", fontSize = 13.sp, fontFamily = FontFamily.Monospace, color = InkPrimary)
                            Text(p.message, fontSize = 11.sp, color = InkMuted)
                        }
                        Text(
                            if (p.bindable) "BINDABLE" else (p.errnoName ?: "BLOCKED"),
                            fontSize = 12.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.SemiBold,
                            color = if (p.bindable) StateOk else StateErr
                        )
                    }
                }
            }
        }

        // TLS Cert Inspector
        Surface(color = SurfaceCard, shape = RoundedCornerShape(12.dp), border = BorderStroke(1.dp, LineHairline), modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("TLS Certificate", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
                    OutlinedButton(onClick = onRegenerateCert, border = BorderStroke(1.dp, LineHairline)) { Text("Regenerate", color = InkPrimary) }
                }
                Text("SANs: \${certStatus.sanList.joinToString(", ").ifEmpty { "None" }}", fontSize = 11.5.sp, fontFamily = FontFamily.Monospace, color = InkMuted)
                Text("SHA-256: \${certStatus.fingerprintSha256?.take(29) ?: "N/A"}", fontSize = 11.5.sp, fontFamily = FontFamily.Monospace, color = InkMuted)
            }
        }

        // Active IPv4 Interfaces
        Surface(color = SurfaceCard, shape = RoundedCornerShape(12.dp), border = BorderStroke(1.dp, LineHairline), modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("Active IPv4 Interfaces", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
                network.addresses.forEach { addr ->
                    Text(
                        "\${addr.interfaceName.padEnd(9)} \${addr.ipAddress}/\${addr.prefixLength} mtu=\${addr.mtu}\${if (addr.isHotspotLikely) " [AP]" else ""}",
                        fontSize = 11.5.sp, fontFamily = FontFamily.Monospace,
                        color = if (addr.isHotspotLikely) StateOk else InkMuted
                    )
                }
                if (network.systemDnsServers.isNotEmpty()) {
                    Text("System DNS: \${network.systemDnsServers.joinToString(", ")}", fontSize = 11.5.sp, fontFamily = FontFamily.Monospace, color = InkMuted)
                }
            }
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/elnino/host/ui/screens/SettingsScreen.kt',
    category: 'Compose UI',
    language: 'kotlin',
    description: 'Editable bind host, HTTP/HTTPS/DNS ports, ElNino entry file path, WakeLock toggle, auto-cert SAN refresh, and LocalOnlyHotspot control.',
    content: `package com.elnino.host.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.elnino.host.model.HostConfig
import com.elnino.host.model.LocalHotspotState
import com.elnino.host.ui.theme.AccentBlue
import com.elnino.host.ui.theme.InkMuted
import com.elnino.host.ui.theme.InkPrimary
import com.elnino.host.ui.theme.LineHairline
import com.elnino.host.ui.theme.StateErr
import com.elnino.host.ui.theme.SurfaceCard

@Composable
fun SettingsScreen(
    config: HostConfig,
    localHotspot: LocalHotspotState,
    onSave: (HostConfig) -> Unit,
    onStartHotspot: () -> Unit,
    onStopHotspot: () -> Unit
) {
    var bindHost by remember(config) { mutableStateOf(config.bindHost) }
    var httpPort by remember(config) { mutableStateOf(config.httpPort.toString()) }
    var httpsPort by remember(config) { mutableStateOf(config.httpsPort.toString()) }
    var dnsPort by remember(config) { mutableStateOf(config.dnsPort.toString()) }
    var entryFile by remember(config) { mutableStateOf(config.entryFile) }
    var wakeLock by remember(config) { mutableStateOf(config.enableWakeLock) }
    var autoCert by remember(config) { mutableStateOf(config.autoRegenerateCertOnIpChange) }

    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Text("Host Settings", fontSize = 22.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)

        Surface(color = SurfaceCard, shape = RoundedCornerShape(12.dp), border = BorderStroke(1.dp, LineHairline), modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                OutlinedTextField(value = bindHost, onValueChange = { bindHost = it }, label = { Text("Bind Host") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedTextField(value = httpPort, onValueChange = { httpPort = it }, label = { Text("HTTP Port") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true, modifier = Modifier.weight(1f))
                    OutlinedTextField(value = httpsPort, onValueChange = { httpsPort = it }, label = { Text("HTTPS Port") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true, modifier = Modifier.weight(1f))
                }
                OutlinedTextField(value = dnsPort, onValueChange = { dnsPort = it }, label = { Text("DNS Diagnostic Port (UDP)") }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = entryFile, onValueChange = { entryFile = it }, label = { Text("ElNino Node.js Entry File") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("Keep CPU & Wi-Fi Awake", color = InkPrimary, fontSize = 14.sp)
                    Switch(checked = wakeLock, onCheckedChange = { wakeLock = it })
                }
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("Auto-refresh TLS SAN on IP change", color = InkPrimary, fontSize = 14.sp)
                    Switch(checked = autoCert, onCheckedChange = { autoCert = it })
                }
                Button(
                    onClick = {
                        onSave(
                            HostConfig(
                                bindHost = bindHost,
                                httpPort = httpPort.toIntOrNull() ?: 8080,
                                httpsPort = httpsPort.toIntOrNull() ?: 8443,
                                dnsPort = dnsPort.toIntOrNull() ?: 8053,
                                entryFile = entryFile,
                                enableWakeLock = wakeLock,
                                autoRegenerateCertOnIpChange = autoCert
                            )
                        )
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = AccentBlue),
                    modifier = Modifier.fillMaxWidth()
                ) { Text("Save & Re-Run Diagnostics") }
            }
        }

        Surface(color = SurfaceCard, shape = RoundedCornerShape(12.dp), border = BorderStroke(1.dp, LineHairline), modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Offline LocalOnlyHotspot Helper", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
                Text("Starts a randomized local AP with no internet. System Personal Hotspot is preferred for stable SSID/password.", fontSize = 12.sp, color = InkMuted)
                if (localHotspot.active) {
                    Text("SSID: \${localHotspot.ssid}", fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = InkPrimary)
                    Text("Pass: \${localHotspot.passphrase}", fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = InkPrimary)
                    OutlinedButton(onClick = onStopHotspot, border = BorderStroke(1.dp, LineHairline)) { Text("Stop Local Hotspot", color = InkPrimary) }
                } else {
                    OutlinedButton(onClick = onStartHotspot, border = BorderStroke(1.dp, LineHairline)) { Text("Start Local Hotspot", color = InkPrimary) }
                }
                if (localHotspot.error != null) Text(localHotspot.error, fontSize = 12.sp, color = StateErr)
            }
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/elnino/host/MainActivity.kt',
    category: 'Compose UI',
    language: 'kotlin',
    description: 'Single-activity Compose host wiring runtime permissions and all 5 dark navigation tabs with real StateFlow data.',
    content: `package com.elnino.host

import android.Manifest
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Dashboard
import androidx.compose.material.icons.outlined.MenuBook
import androidx.compose.material.icons.outlined.NetworkCheck
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material.icons.outlined.Terminal
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import com.elnino.host.ui.HostViewModel
import com.elnino.host.ui.screens.DashboardScreen
import com.elnino.host.ui.screens.DiagnosticsScreen
import com.elnino.host.ui.screens.LogsScreen
import com.elnino.host.ui.screens.SettingsScreen
import com.elnino.host.ui.screens.SetupGuideScreen
import com.elnino.host.ui.theme.CanvasBg
import com.elnino.host.ui.theme.ElNinoHostTheme

private enum class HostTab(val label: String) {
    DASHBOARD("Dashboard"),
    SETUP("Setup"),
    LOGS("Logs"),
    DIAG("Probe"),
    SETTINGS("Settings")
}

class MainActivity : ComponentActivity() {

    private val vm: HostViewModel by viewModels()

    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { vm.refreshNetwork() }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        requestRecommendedPermissions()

        setContent {
            ElNinoHostTheme {
                var currentTab by remember { mutableStateOf(HostTab.DASHBOARD) }

                val network by vm.network.collectAsState()
                val config by vm.config.collectAsState()
                val runtime by vm.runtime.collectAsState()
                val bundle by vm.bundleInfo.collectAsState()
                val dnsReport by vm.dnsReport.collectAsState()
                val connectivityChecks by vm.connectivityChecks.collectAsState()
                val observedClients by vm.observedClients.collectAsState()
                val logs by vm.logs.collectAsState()
                val probes by vm.probes.collectAsState()
                val certStatus by vm.certStatus.collectAsState()
                val hotspot by vm.localHotspot.collectAsState()

                Scaffold(
                    containerColor = CanvasBg,
                    bottomBar = {
                        NavigationBar(containerColor = Color(0xFF0D1016)) {
                            HostTab.entries.forEach { tab ->
                                val icon = when (tab) {
                                    HostTab.DASHBOARD -> Icons.Outlined.Dashboard
                                    HostTab.SETUP -> Icons.Outlined.MenuBook
                                    HostTab.LOGS -> Icons.Outlined.Terminal
                                    HostTab.DIAG -> Icons.Outlined.NetworkCheck
                                    HostTab.SETTINGS -> Icons.Outlined.Settings
                                }
                                NavigationBarItem(
                                    selected = currentTab == tab,
                                    onClick = { currentTab = tab },
                                    icon = { Icon(icon, contentDescription = tab.label) },
                                    label = { Text(tab.label) }
                                )
                            }
                        }
                    }
                ) { padding ->
                    Box(modifier = Modifier.padding(padding)) {
                        when (currentTab) {
                            HostTab.DASHBOARD -> DashboardScreen(
                                network = network,
                                config = config,
                                runtime = runtime,
                                bundle = bundle,
                                dnsReport = dnsReport,
                                connectivityChecks = connectivityChecks,
                                observedClients = observedClients,
                                logs = logs,
                                onRefreshNetwork = vm::refreshNetwork,
                                onRunChecks = vm::runFullDiagnostics,
                                onCopyIp = { vm.copyToClipboard("Hotspot IP", it) },
                                onStartHttp = vm::startHttp,
                                onStopHttp = vm::stopHttp,
                                onStartHttps = vm::startHttps,
                                onStopHttps = vm::stopHttps,
                                onStartDns = vm::startDns,
                                onStopDns = vm::stopDns,
                                onStartAll = vm::startAll,
                                onStopAll = vm::stopAll
                            )
                            HostTab.SETUP -> SetupGuideScreen(network = network, config = config)
                            HostTab.LOGS -> LogsScreen(
                                logs = logs,
                                onClear = vm::clearLogs,
                                onCopyAll = { vm.copyToClipboard("ElNino Logs", it) }
                            )
                            HostTab.DIAG -> DiagnosticsScreen(
                                probes = probes,
                                dnsReport = dnsReport,
                                connectivityChecks = connectivityChecks,
                                observedClients = observedClients,
                                network = network,
                                certStatus = certStatus,
                                onRunFullDiagnostics = vm::runFullDiagnostics,
                                onRegenerateCert = vm::regenerateCert
                            )
                            HostTab.SETTINGS -> SettingsScreen(
                                config = config,
                                localHotspot = hotspot,
                                onSave = vm::saveConfig,
                                onStartHotspot = vm::startLocalOnlyHotspot,
                                onStopHotspot = vm::stopLocalOnlyHotspot
                            )
                        }
                    }
                }
            }
        }
    }

    private fun requestRecommendedPermissions() {
        val perms = mutableListOf<String>()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            perms.add(Manifest.permission.POST_NOTIFICATIONS)
            perms.add(Manifest.permission.NEARBY_WIFI_DEVICES)
        } else {
            perms.add(Manifest.permission.ACCESS_FINE_LOCATION)
        }
        permissionLauncher.launch(perms.toTypedArray())
    }
}
`,
  },
];
