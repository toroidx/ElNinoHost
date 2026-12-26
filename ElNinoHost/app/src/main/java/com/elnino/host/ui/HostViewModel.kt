package com.elnino.host.ui

import android.app.Application
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.net.Uri
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.elnino.host.BuildConfig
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
import com.elnino.host.model.HostMode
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

    private val _importStatus = MutableStateFlow<String?>(null)
    val importStatus: StateFlow<String?> = _importStatus.asStateFlow()

    init {
        hotspotMonitor.start()
        viewModelScope.launch(Dispatchers.IO) {
            val cfg = preferences.configFlow.first()
            ServiceStateHolder.updateBundle(extractor.ensureExtracted(cfg.entryFile, cfg.hostMode))
            if (BuildConfig.IS_STUB_BUILD || !NodeRuntimeBridge.isNodeAvailable()) {
                LogStore.warn("Runtime", "STUB APK detected (libnode.so missing). Diagnostics work, Node.js will NOT run.")
            }
            _certStatus.value = certGenerator.status()
            runFullDiagnostics()
        }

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
            LogStore.info("Network", "Scanned -> primary=${snap.primaryIp ?: "none"} (${snap.primaryInterface ?: "-"}), hotspot=${snap.hotspotLifecycle.label}")
        }
    }

    fun importElNinoFolder(treeUri: Uri) {
        viewModelScope.launch(Dispatchers.IO) {
            _importStatus.value = "Importing directory..."
            try {
                val count = extractor.importDirectoryFromUri(treeUri)
                val cfg = config.value
                val updatedBundle = extractor.inspect(cfg.entryFile, cfg.hostMode)
                ServiceStateHolder.updateBundle(updatedBundle)
                val msg = "Imported $count files into elnino-host/ (${updatedBundle.discoveredJsFiles.size} JS files found)."
                _importStatus.value = msg
                LogStore.info("Import", msg)
            } catch (e: Exception) {
                val err = "Folder import failed: ${e.message}"
                _importStatus.value = err
                LogStore.error("Import", err)
            }
        }
    }

    fun switchMode(mode: HostMode) {
        viewModelScope.launch(Dispatchers.IO) {
            val updated = config.value.copy(hostMode = mode)
            preferences.save(updated)
            ServiceStateHolder.updateBundle(extractor.inspect(updated.entryFile, updated.hostMode))
            ServiceStateHolder.updateRuntime { it.copy(activeMode = mode) }
            LogStore.warn("Mode", "Switched host mode to ${mode.label}")
        }
    }

    fun runPortProbes() {
        viewModelScope.launch(Dispatchers.IO) {
            val cfg = config.value
            val results = PortProbe.probeDefaultMatrix(cfg.bindHost, cfg.httpPort, cfg.httpsPort, cfg.dnsPort)
            _probes.value = results
            LogStore.info("Probe", "Port probes done: ${results.count { it.bindable }} bindable, ${results.count { !it.bindable }} blocked/busy.")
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
            LogStore.info("Connect", "Self-checks finished: $okCount/${checks.size} reachable (Tier 3 requires an external remote device).")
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
            LogStore.info("TLS", "Regenerated ECDSA P-256 cert for SAN IP=${ip ?: "none"}")
        }
    }

    fun saveConfig(updated: HostConfig) {
        viewModelScope.launch(Dispatchers.IO) {
            preferences.save(updated)
            val info = extractor.inspect(updated.entryFile, updated.hostMode)
            ServiceStateHolder.updateBundle(info)
            ServiceStateHolder.updateRuntime { it.copy(activeMode = updated.hostMode) }
            LogStore.info("Config", "Saved mode=${updated.hostMode.label}, entry='${updated.entryFile}', HTTP=${updated.httpPort}, HTTPS=${updated.httpsPort}, DNS=${updated.dnsPort}")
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
