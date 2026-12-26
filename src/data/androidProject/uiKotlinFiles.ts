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
    description: 'AndroidViewModel connecting preferences, network scanner, TLS certs, port probes, LocalOnlyHotspot, logs, and foreground service.',
    content: `package com.elnino.host.ui

import android.app.Application
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.elnino.host.core.AssetExtractor
import com.elnino.host.core.LocalHotspotController
import com.elnino.host.core.NetworkInterfaceDetector
import com.elnino.host.core.PortProbe
import com.elnino.host.core.TlsCertGenerator
import com.elnino.host.data.HostPreferences
import com.elnino.host.data.LogStore
import com.elnino.host.model.CertStatus
import com.elnino.host.model.HostConfig
import com.elnino.host.model.NetworkSnapshot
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

    val config: StateFlow<HostConfig> = preferences.configFlow.stateIn(
        viewModelScope,
        SharingStarted.WhileSubscribed(5000),
        HostConfig()
    )

    val runtime = ServiceStateHolder.runtime
    val bundleInfo = ServiceStateHolder.bundleInfo
    val logs = LogStore.logs
    val localHotspot = hotspotController.state

    private val _network = MutableStateFlow(NetworkInterfaceDetector.scan())
    val network: StateFlow<NetworkSnapshot> = _network.asStateFlow()

    private val _certStatus = MutableStateFlow(certGenerator.status())
    val certStatus: StateFlow<CertStatus> = _certStatus.asStateFlow()

    private val _probes = MutableStateFlow<List<PortProbeResult>>(emptyList())
    val probes: StateFlow<List<PortProbeResult>> = _probes.asStateFlow()

    init {
        viewModelScope.launch(Dispatchers.IO) {
            val cfg = preferences.configFlow.first()
            ServiceStateHolder.updateBundle(extractor.ensureExtracted(cfg.entryFile))
            val available = NodeRuntimeBridge.isNodeAvailable()
            if (!available) {
                LogStore.warn("Runtime", "libnode.so not bundled yet. Diagnostics remain active; Node.js start controls will report the missing library.")
            }
            _certStatus.value = certGenerator.status()
            runPortProbes()
        }

        // Poll active network interfaces periodically for hotspot toggle changes.
        viewModelScope.launch(Dispatchers.IO) {
            while (isActive) {
                _network.value = NetworkInterfaceDetector.scan()
                delay(4000L)
            }
        }
    }

    fun refreshNetwork() {
        viewModelScope.launch(Dispatchers.IO) {
            _network.value = NetworkInterfaceDetector.scan()
            LogStore.info("Network", "Scanned interfaces -> primary=\${_network.value.primaryIp ?: "none"} (\${_network.value.primaryInterface ?: "-"})")
        }
    }

    fun runPortProbes() {
        viewModelScope.launch(Dispatchers.IO) {
            val cfg = config.value
            val results = PortProbe.probeDefaultMatrix(
                bindHost = cfg.bindHost,
                httpsPort = cfg.httpsPort,
                httpPort = cfg.httpPort,
                dnsPort = cfg.dnsPort
            )
            _probes.value = results
            val blocked = results.count { !it.bindable }
            LogStore.info("Probe", "Completed \${results.size} socket probes (\${blocked} blocked or busy).")
        }
    }

    fun regenerateCert() {
        viewModelScope.launch(Dispatchers.IO) {
            val ip = _network.value.primaryIp
            _certStatus.value = certGenerator.generate(ip)
            LogStore.info("TLS", "Regenerated ECDSA P-256 certificate for SAN IP=\${ip ?: "none"}")
        }
    }

    fun saveConfig(updated: HostConfig) {
        viewModelScope.launch(Dispatchers.IO) {
            preferences.save(updated)
            ServiceStateHolder.updateBundle(extractor.ensureExtracted(updated.entryFile))
            LogStore.info("Config", "Saved ports: HTTPS=\${updated.httpsPort}, HTTP=\${updated.httpPort}, DNS=\${updated.dnsPort}, entry=\${updated.entryFile}")
            runPortProbes()
        }
    }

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
    description: 'Primary dark dashboard with hotspot IP readout, independent HTTPS and DNS service controls, error banners, and asset status.',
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
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.elnino.host.model.ElNinoBundleInfo
import com.elnino.host.model.HostConfig
import com.elnino.host.model.NetworkSnapshot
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
    onRefreshNetwork: () -> Unit,
    onCopyIp: (String) -> Unit,
    onStartHttps: () -> Unit,
    onStopHttps: () -> Unit,
    onStartDns: () -> Unit,
    onStopDns: () -> Unit,
    onStartAll: () -> Unit,
    onStopAll: () -> Unit
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        Text(
            text = "ElNino Host",
            fontSize = 24.sp,
            fontWeight = FontWeight.SemiBold,
            color = InkPrimary
        )
        Text(
            text = "OnePlus 13R · ARM64 · Unrooted local host",
            fontSize = 13.sp,
            color = InkMuted
        )

        // Detected hotspot / LAN IP block
        Surface(
            color = SurfaceCard,
            shape = RoundedCornerShape(12.dp),
            border = BorderStroke(1.dp, LineHairline),
            modifier = Modifier.fillMaxWidth()
        ) {
            Row(
                modifier = Modifier.padding(16.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = if (network.hotspotActive) "Hotspot Gateway IP" else "Detected LAN IP",
                        fontSize = 12.sp,
                        color = InkMuted
                    )
                    Spacer(Modifier.height(4.dp))
                    Text(
                        text = network.primaryIp ?: "No active AP / LAN IP",
                        fontSize = 24.sp,
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.Medium,
                        color = InkPrimary
                    )
                    Text(
                        text = "Interface: \${network.primaryInterface ?: "none"} · PS5 Connectivity: Not Verified",
                        fontSize = 12.sp,
                        color = InkMuted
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
        }

        // Batch service controls
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Button(
                onClick = onStartAll,
                colors = ButtonDefaults.buttonColors(containerColor = AccentBlue),
                shape = RoundedCornerShape(10.dp),
                modifier = Modifier.weight(1f)
            ) {
                Text("Start All")
            }
            OutlinedButton(
                onClick = onStopAll,
                border = BorderStroke(1.dp, LineHairline),
                shape = RoundedCornerShape(10.dp),
                modifier = Modifier.weight(1f)
            ) {
                Text("Stop All", color = InkPrimary)
            }
        }

        // HTTPS Service Card
        ServiceControlCard(
            title = "HTTPS Server",
            endpoint = "\${config.bindHost}:\${config.httpsPort}",
            note = if (config.httpsPort < 1024) "Privileged port (<1024) — stock Android returns EACCES" else "Unprivileged port — valid without root",
            status = runtime.httpsStatus,
            boundAddress = runtime.httpsBoundAddress,
            error = runtime.httpsError,
            counterLabel = "HTTP/HTTPS requests: \${runtime.requestCount}",
            onStart = onStartHttps,
            onStop = onStopHttps
        )

        // DNS Service Card
        ServiceControlCard(
            title = "DNS Server",
            endpoint = "\${config.bindHost}:\${config.dnsPort} (UDP)",
            note = if (config.dnsPort < 1024) "Port 53 blocked on unrooted Android + occupied by hotspot dnsmasq" else "Unprivileged UDP port — PS5 cannot target custom DNS port directly",
            status = runtime.dnsStatus,
            boundAddress = runtime.dnsBoundAddress,
            error = runtime.dnsError,
            counterLabel = "DNS queries: \${runtime.dnsQueryCount}",
            onStart = onStartDns,
            onStop = onStopDns
        )

        // Embedded Node & ElNino Bundle Status
        Surface(
            color = SurfaceCard,
            shape = RoundedCornerShape(12.dp),
            border = BorderStroke(1.dp, LineHairline),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Embedded Runtime & Assets", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
                HorizontalDivider(color = LineHairline)
                KeyValueLine(
                    "Node.js Native Library",
                    if (runtime.embeddedNodeCompiled) runtime.nodeVersion ?: "Compiled (idle)" else "Missing libnode.so",
                    if (runtime.embeddedNodeCompiled) StateOk else StateWarn
                )
                KeyValueLine(
                    "ElNino Entry File",
                    if (bundle?.entryFileFound == true) "\${bundle.entryFileName} found" else "Missing (self-test mode)",
                    if (bundle?.entryFileFound == true) StateOk else StateWarn
                )
                KeyValueLine(
                    "Bundled Asset Files",
                    "\${bundle?.fileCount ?: 0} files extracted",
                    InkMuted
                )
            }
        }
    }
}

@Composable
private fun ServiceControlCard(
    title: String,
    endpoint: String,
    note: String,
    status: ServiceStatus,
    boundAddress: String?,
    error: String?,
    counterLabel: String,
    onStart: () -> Unit,
    onStop: () -> Unit
) {
    val statusColor = when (status) {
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
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text(title, fontSize = 15.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
                    Text(endpoint, fontSize = 13.sp, fontFamily = FontFamily.Monospace, color = InkMuted)
                }
                Text(status.label, fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = statusColor)
            }
            Text(note, fontSize = 12.sp, color = InkMuted)
            if (boundAddress != null) {
                Text("Bound: \$boundAddress", fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = StateOk)
            }
            if (error != null) {
                Text("Error: \$error", fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = StateErr)
            }
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(counterLabel, fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = InkMuted)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (status == ServiceStatus.RUNNING || status == ServiceStatus.STARTING) {
                        OutlinedButton(onClick = onStop, border = BorderStroke(1.dp, LineHairline)) {
                            Text("Stop", color = InkPrimary)
                        }
                    } else {
                        Button(onClick = onStart, colors = ButtonDefaults.buttonColors(containerColor = AccentBlue)) {
                            Text("Start")
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun KeyValueLine(label: String, value: String, valueColor: androidx.compose.ui.graphics.Color) {
    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(label, fontSize = 13.sp, color = InkMuted)
        Text(value, fontSize = 13.sp, fontFamily = FontFamily.Monospace, color = valueColor)
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/elnino/host/ui/screens/SetupGuideScreen.kt',
    category: 'Compose UI',
    language: 'kotlin',
    description: 'Guided PS5 setup flow dynamically displaying the live phone IP, unrooted limitations, and practical workarounds.',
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
        "1. Enable Phone Hotspot (Offline OK)" to
            "Turn on Personal Hotspot in OxygenOS Settings (mobile data can stay OFF). Return to Dashboard and confirm the detected AP IP: \$ip.",
        "2. Understand Stock Android Port Limits" to
            "Without root, Android blocks binding TCP 443/80 and UDP 53 (EACCES), and reserves port 53 for its own hotspot dnsmasq daemon. Your ElNino host runs on unprivileged HTTPS \$ip:\${config.httpsPort} and DNS \$ip:\${config.dnsPort}.",
        "3. Connect PS5 to the Hotspot" to
            "On PS5 open Settings -> Network -> Settings -> Set Up Internet Connection -> select your phone's Wi-Fi hotspot.",
        "4. Configure Manual IP & DNS (Important Caveat)" to
            "PS5 manual DNS only sends queries to UDP port 53, not \${config.dnsPort}. Setting Primary DNS to \$ip on a stock hotspot reaches Android's built-in dnsmasq rather than ElNino Host unless a LAN/travel router forwards port 53 -> \${config.dnsPort} and 443 -> \${config.httpsPort}.",
        "5. Verify Endpoint Access Before PS5 Test" to
            "From another device on the hotspot, open https://\$ip:\${config.httpsPort}/ (accept self-signed cert) and test DNS with: dig -p \${config.dnsPort} @\$ip manuals.playstation.net. If reachable, proceed to real PS5 testing."
    )

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Text("PS5 Connection Guide", fontSize = 22.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
        Text(
            text = "Status: Not tested against a physical PS5 console. Follow exact steps below based on live IP \$ip.",
            fontSize = 13.sp,
            color = StateWarn
        )

        steps.forEach { (title, body) ->
            Surface(
                color = SurfaceCard,
                shape = RoundedCornerShape(12.dp),
                border = BorderStroke(1.dp, LineHairline),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(title, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
                    Text(body, fontSize = 13.sp, lineHeight = 19.sp, color = InkMuted)
                }
            }
        }

        Surface(
            color = SurfaceCard,
            shape = RoundedCornerShape(12.dp),
            border = BorderStroke(1.dp, LineHairline),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("Quick Endpoint Reference", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
                Text("HTTPS Host: https://\$ip:\${config.httpsPort}/", fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = InkMuted)
                Text("HTTP Host:  http://\$ip:\${config.httpPort}/", fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = InkMuted)
                Text("DNS Socket: \$ip:\${config.dnsPort} (UDP)", fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = InkMuted)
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
fun LogsScreen(
    logs: List<LogEntry>,
    onClear: () -> Unit,
    onCopyAll: (String) -> Unit
) {
    var query by remember { mutableStateOf("") }
    var minLevel by remember { mutableStateOf<LogLevel?>(null) }
    val fmt = remember { SimpleDateFormat("HH:mm:ss", Locale.US) }

    val filtered = remember(logs, query, minLevel) {
        logs.asReversed().filter { entry ->
            val levelMatch = minLevel == null || entry.level == minLevel
            val textMatch = query.isBlank() ||
                entry.message.contains(query, ignoreCase = true) ||
                entry.source.contains(query, ignoreCase = true)
            levelMatch && textMatch
        }
    }

    Column(
        modifier = Modifier.fillMaxSize().padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Text("Service Logs (\${filtered.size})", fontSize = 20.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { onCopyAll(LogStore.exportPlainText()) }, border = BorderStroke(1.dp, LineHairline)) {
                    Text("Copy", color = InkPrimary)
                }
                OutlinedButton(onClick = onClear, border = BorderStroke(1.dp, LineHairline)) {
                    Text("Clear", color = InkPrimary)
                }
            }
        }

        OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            placeholder = { Text("Filter by source or message...") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf(null to "All", LogLevel.ERROR to "Errors", LogLevel.WARN to "Warn", LogLevel.INFO to "Info").forEach { (lvl, label) ->
                FilterChip(
                    selected = minLevel == lvl,
                    onClick = { minLevel = lvl },
                    label = { Text(label) }
                )
            }
        }

        Surface(
            color = SurfaceCard,
            shape = RoundedCornerShape(12.dp),
            border = BorderStroke(1.dp, LineHairline),
            modifier = Modifier.weight(1f).fillMaxWidth()
        ) {
            if (filtered.isEmpty()) {
                Column(modifier = Modifier.padding(20.dp)) {
                    Text("No matching log entries yet.", color = InkMuted, fontSize = 13.sp)
                }
            } else {
                LazyColumn(modifier = Modifier.fillMaxSize().padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    items(filtered, key = { it.id }) { entry ->
                        val color = when (entry.level) {
                            LogLevel.ERROR -> StateErr
                            LogLevel.WARN -> StateWarn
                            else -> InkPrimary
                        }
                        Text(
                            text = "\${fmt.format(Date(entry.timestampMs))} [\${entry.level.label}] \${entry.source}: \${entry.message}",
                            fontSize = 12.sp,
                            fontFamily = FontFamily.Monospace,
                            color = color,
                            lineHeight = 16.sp
                        )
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
    description: 'Runs live TCP/UDP socket bind probes, enumerates all network interfaces, and manages offline TLS certificate regeneration.',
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
import com.elnino.host.model.NetworkSnapshot
import com.elnino.host.model.PortProbeResult
import com.elnino.host.ui.theme.AccentBlue
import com.elnino.host.ui.theme.InkMuted
import com.elnino.host.ui.theme.InkPrimary
import com.elnino.host.ui.theme.LineHairline
import com.elnino.host.ui.theme.StateErr
import com.elnino.host.ui.theme.StateOk
import com.elnino.host.ui.theme.SurfaceCard

@Composable
fun DiagnosticsScreen(
    probes: List<PortProbeResult>,
    network: NetworkSnapshot,
    certStatus: CertStatus,
    onRunProbes: () -> Unit,
    onRegenerateCert: () -> Unit
) {
    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Text("Network Diagnostics", fontSize = 22.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)

        Surface(
            color = SurfaceCard,
            shape = RoundedCornerShape(12.dp),
            border = BorderStroke(1.dp, LineHairline),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("Real Socket Bind Probes", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
                    Button(onClick = onRunProbes, colors = ButtonDefaults.buttonColors(containerColor = AccentBlue)) {
                        Text("Probe Ports")
                    }
                }
                HorizontalDivider(color = LineHairline)
                probes.forEach { p ->
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("\${p.protocol} :\${p.port}", fontSize = 13.sp, fontFamily = FontFamily.Monospace, color = InkPrimary)
                            Text(p.message, fontSize = 11.sp, color = InkMuted)
                        }
                        Text(
                            text = if (p.bindable) "BINDABLE" else (p.errnoName ?: "BLOCKED"),
                            fontSize = 12.sp,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.SemiBold,
                            color = if (p.bindable) StateOk else StateErr
                        )
                    }
                }
            }
        }

        Surface(
            color = SurfaceCard,
            shape = RoundedCornerShape(12.dp),
            border = BorderStroke(1.dp, LineHairline),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("Self-Signed TLS Certificate", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
                    OutlinedButton(onClick = onRegenerateCert, border = BorderStroke(1.dp, LineHairline)) {
                        Text("Regenerate", color = InkPrimary)
                    }
                }
                Text("SANs: \${certStatus.sanList.joinToString(", ").ifEmpty { "None yet" }}", fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = InkMuted)
                Text("SHA-256: \${certStatus.fingerprintSha256?.take(29) ?: "N/A"}", fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = InkMuted)
            }
        }

        Surface(
            color = SurfaceCard,
            shape = RoundedCornerShape(12.dp),
            border = BorderStroke(1.dp, LineHairline),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("Active IPv4 Interfaces", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
                network.addresses.forEach { addr ->
                    Text(
                        text = "\${addr.interfaceName.padEnd(10)} \${addr.ipAddress}/\${addr.prefixLength}\${if (addr.isHotspotLikely) "  [hotspot]" else ""}",
                        fontSize = 12.sp,
                        fontFamily = FontFamily.Monospace,
                        color = if (addr.isHotspotLikely) StateOk else InkMuted
                    )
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
    description: 'Editable bind host, HTTPS/HTTP/DNS ports, ElNino entry file path, WakeLock toggle, and optional LocalOnlyHotspot control.',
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
    var httpsPort by remember(config) { mutableStateOf(config.httpsPort.toString()) }
    var httpPort by remember(config) { mutableStateOf(config.httpPort.toString()) }
    var dnsPort by remember(config) { mutableStateOf(config.dnsPort.toString()) }
    var entryFile by remember(config) { mutableStateOf(config.entryFile) }
    var wakeLock by remember(config) { mutableStateOf(config.enableWakeLock) }
    var httpFallback by remember(config) { mutableStateOf(config.enableHttpFallback) }

    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Text("Host Settings", fontSize = 22.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)

        Surface(
            color = SurfaceCard,
            shape = RoundedCornerShape(12.dp),
            border = BorderStroke(1.dp, LineHairline),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                OutlinedTextField(value = bindHost, onValueChange = { bindHost = it }, label = { Text("Bind Host") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedTextField(
                        value = httpsPort, onValueChange = { httpsPort = it }, label = { Text("HTTPS Port") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true, modifier = Modifier.weight(1f)
                    )
                    OutlinedTextField(
                        value = dnsPort, onValueChange = { dnsPort = it }, label = { Text("DNS Port") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true, modifier = Modifier.weight(1f)
                    )
                }
                OutlinedTextField(
                    value = httpPort, onValueChange = { httpPort = it }, label = { Text("HTTP Fallback Port") },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true, modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = entryFile, onValueChange = { entryFile = it }, label = { Text("ElNino Node.js Entry File") },
                    singleLine = true, modifier = Modifier.fillMaxWidth()
                )
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("Keep CPU & Wi-Fi Awake", color = InkPrimary, fontSize = 14.sp)
                    Switch(checked = wakeLock, onCheckedChange = { wakeLock = it })
                }
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text("Enable HTTP Fallback (self-test)", color = InkPrimary, fontSize = 14.sp)
                    Switch(checked = httpFallback, onCheckedChange = { httpFallback = it })
                }
                Button(
                    onClick = {
                        onSave(
                            HostConfig(
                                bindHost = bindHost,
                                httpsPort = httpsPort.toIntOrNull() ?: 8443,
                                httpPort = httpPort.toIntOrNull() ?: 8080,
                                dnsPort = dnsPort.toIntOrNull() ?: 8053,
                                entryFile = entryFile,
                                enableWakeLock = wakeLock,
                                enableHttpFallback = httpFallback
                            )
                        )
                    },
                    colors = ButtonDefaults.buttonColors(containerColor = AccentBlue),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text("Save & Re-Probe Ports")
                }
            }
        }

        Surface(
            color = SurfaceCard,
            shape = RoundedCornerShape(12.dp),
            border = BorderStroke(1.dp, LineHairline),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Offline LocalOnlyHotspot Helper", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
                Text(
                    "Starts a randomized local AP with no internet. System Personal Hotspot is still preferred for stable SSID/password.",
                    fontSize = 12.sp, color = InkMuted
                )
                if (localHotspot.active) {
                    Text("SSID: \${localHotspot.ssid}", fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = InkPrimary)
                    Text("Pass: \${localHotspot.passphrase}", fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = InkPrimary)
                    OutlinedButton(onClick = onStopHotspot, border = BorderStroke(1.dp, LineHairline)) {
                        Text("Stop Local Hotspot", color = InkPrimary)
                    }
                } else {
                    OutlinedButton(onClick = onStartHotspot, border = BorderStroke(1.dp, LineHairline)) {
                        Text("Start Local Hotspot", color = InkPrimary)
                    }
                }
                if (localHotspot.error != null) {
                    Text(localHotspot.error, fontSize = 12.sp, color = StateErr)
                }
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
    description: 'Single-activity Compose host with runtime permission launcher and 5-tab dark bottom navigation bar.',
    content: `package com.elnino.host

import android.Manifest
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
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
    SETUP("PS5 Setup"),
    LOGS("Logs"),
    DIAG("Probe"),
    SETTINGS("Settings")
}

class MainActivity : ComponentActivity() {

    private val vm: HostViewModel by viewModels()

    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { /* Permissions are optional until user taps LocalOnlyHotspot / foreground notification. */ }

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
                    androidx.compose.foundation.layout.Box(modifier = Modifier.padding(padding)) {
                        when (currentTab) {
                            HostTab.DASHBOARD -> DashboardScreen(
                                network = network,
                                config = config,
                                runtime = runtime,
                                bundle = bundle,
                                onRefreshNetwork = vm::refreshNetwork,
                                onCopyIp = { vm.copyToClipboard("Hotspot IP", it) },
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
                                network = network,
                                certStatus = certStatus,
                                onRunProbes = vm::runPortProbes,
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
