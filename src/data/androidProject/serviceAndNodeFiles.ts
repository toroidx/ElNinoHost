import { ProjectFile } from './types';

export const serviceAndNodeFiles: ProjectFile[] = [
  {
    path: 'app/src/main/java/com/elnino/host/service/ServiceStateHolder.kt',
    category: 'Node.js Runtime & Service',
    language: 'kotlin',
    description: 'Process-wide StateFlow holder separating external ElNino client hits from self-test traffic and tracking Node lifecycle.',
    content: `package com.elnino.host.service

import com.elnino.host.model.ConnectivityCheckResult
import com.elnino.host.model.DnsDiagnosticsReport
import com.elnino.host.model.ElNinoBundleInfo
import com.elnino.host.model.ObservedClientEvent
import com.elnino.host.model.RuntimeSnapshot
import com.elnino.host.model.ServiceStatus
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import java.util.concurrent.atomic.AtomicLong

object ServiceStateHolder {
    private const val MAX_CLIENT_EVENTS = 100
    private val nextEventId = AtomicLong(1L)

    private val _runtime = MutableStateFlow(RuntimeSnapshot())
    val runtime: StateFlow<RuntimeSnapshot> = _runtime.asStateFlow()

    private val _bundleInfo = MutableStateFlow<ElNinoBundleInfo?>(null)
    val bundleInfo: StateFlow<ElNinoBundleInfo?> = _bundleInfo.asStateFlow()

    private val _dnsReport = MutableStateFlow<DnsDiagnosticsReport?>(null)
    val dnsReport: StateFlow<DnsDiagnosticsReport?> = _dnsReport.asStateFlow()

    private val _connectivityChecks = MutableStateFlow<List<ConnectivityCheckResult>>(emptyList())
    val connectivityChecks: StateFlow<List<ConnectivityCheckResult>> = _connectivityChecks.asStateFlow()

    private val _observedClients = MutableStateFlow<List<ObservedClientEvent>>(emptyList())
    val observedClients: StateFlow<List<ObservedClientEvent>> = _observedClients.asStateFlow()

    fun updateRuntime(transform: (RuntimeSnapshot) -> RuntimeSnapshot) {
        _runtime.update(transform)
    }

    fun updateBundle(info: ElNinoBundleInfo) {
        _bundleInfo.value = info
    }

    fun updateDnsReport(report: DnsDiagnosticsReport) {
        _dnsReport.value = report
    }

    fun updateConnectivityChecks(checks: List<ConnectivityCheckResult>) {
        _connectivityChecks.value = checks
    }

    fun recordClientEvent(
        clientIp: String,
        protocol: String,
        path: String,
        userAgent: String?,
        phoneIps: Set<String>,
        isSelfTest: Boolean
    ) {
        val cleanIp = clientIp.removePrefix("::ffff:")
        val isExternal = cleanIp != "127.0.0.1" && cleanIp != "::1" && !phoneIps.contains(cleanIp)
        val event = ObservedClientEvent(
            id = nextEventId.getAndIncrement(),
            timestampMs = System.currentTimeMillis(),
            clientIp = cleanIp,
            protocol = protocol,
            path = path,
            userAgent = userAgent,
            isExternalToPhone = isExternal,
            isSelfTest = isSelfTest
        )
        _observedClients.update { prev -> (listOf(event) + prev).take(MAX_CLIENT_EVENTS) }
        if (isExternal) {
            _runtime.update {
                it.copy(
                    externalClientCount = it.externalClientCount + 1,
                    externalElNinoClientCount = if (!isSelfTest) it.externalElNinoClientCount + 1 else it.externalElNinoClientCount
                )
            }
        }
    }

    fun invalidateActiveServices(reason: String) {
        _runtime.update { cur ->
            fun invalid(s: ServiceStatus) =
                if (s == ServiceStatus.RUNNING || s == ServiceStatus.STARTING || s == ServiceStatus.STOPPING) ServiceStatus.ERROR else s
            cur.copy(
                nodeProcessAlive = false,
                lastError = reason,
                httpStatus = invalid(cur.httpStatus),
                httpError = if (invalid(cur.httpStatus) == ServiceStatus.ERROR) reason else cur.httpError,
                httpBoundAddress = null,
                httpsStatus = invalid(cur.httpsStatus),
                httpsError = if (invalid(cur.httpsStatus) == ServiceStatus.ERROR) reason else cur.httpsError,
                httpsBoundAddress = null,
                dnsStatus = invalid(cur.dnsStatus),
                dnsError = if (invalid(cur.dnsStatus) == ServiceStatus.ERROR) reason else cur.dnsError,
                dnsBoundAddress = null
            )
        }
    }

    fun resetServicesStopped() {
        _runtime.update {
            it.copy(
                httpStatus = ServiceStatus.STOPPED,
                httpBoundAddress = null,
                httpError = null,
                httpsStatus = ServiceStatus.STOPPED,
                httpsBoundAddress = null,
                httpsError = null,
                dnsStatus = ServiceStatus.STOPPED,
                dnsBoundAddress = null,
                dnsError = null
            )
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/elnino/host/runtime/NodeRuntimeBridge.kt',
    category: 'Node.js Runtime & Service',
    language: 'kotlin',
    description: 'Hardened JNI Node.js lifecycle manager handling startup failures, IPC disconnect cleanup, coalesced command queue, unexpected exit recovery, and clean shutdown.',
    content: `package com.elnino.host.runtime

import com.elnino.host.core.NetworkInterfaceDetector
import com.elnino.host.data.LogStore
import com.elnino.host.model.HostConfig
import com.elnino.host.model.HostMode
import com.elnino.host.model.LogLevel
import com.elnino.host.model.NodeLifecycleState
import com.elnino.host.model.ServiceStatus
import com.elnino.host.service.ServiceStateHolder
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.io.BufferedReader
import java.io.BufferedWriter
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket

object NodeRuntimeBridge {

    private const val MAX_QUEUED_COMMANDS = 32
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val lock = Any()
    private val pendingCommands = ArrayDeque<Pair<String, String>>()

    private var nativeLoaded = false
    private var intentionalShutdown = false
    @Volatile private var ipcServer: ServerSocket? = null
    @Volatile private var ipcPort: Int = -1
    @Volatile private var clientSocket: Socket? = null
    @Volatile private var clientWriter: BufferedWriter? = null

    init {
        try {
            System.loadLibrary("elnino-node-bridge")
            nativeLoaded = true
        } catch (t: UnsatisfiedLinkError) {
            nativeLoaded = false
            LogStore.error("JNI", "Failed loading libelnino-node-bridge.so: \${t.message}")
        }
        val compiled = if (nativeLoaded) runCatching { isEmbeddedNodeCompiled() }.getOrDefault(false) else false
        val abi = if (nativeLoaded) runCatching { getNativeAbiInfo() }.getOrDefault("unknown") else "unavailable"
        val initialLifecycle = if (compiled) NodeLifecycleState.IDLE else NodeLifecycleState.MISSING_LIBNODE

        ServiceStateHolder.updateRuntime {
            it.copy(
                embeddedNodeCompiled = compiled,
                nativeAbi = abi,
                nodeLifecycle = initialLifecycle
            )
        }
    }

    private external fun isEmbeddedNodeCompiled(): Boolean
    private external fun hasNodeBeenStarted(): Boolean
    private external fun hasNodeExited(): Boolean
    private external fun getNativeAbiInfo(): String
    private external fun startNodeWithArguments(arguments: Array<String>): Int

    fun isNodeAvailable(): Boolean = nativeLoaded && ServiceStateHolder.runtime.value.embeddedNodeCompiled

    fun ensureRuntimeStarted(
        dataDirPath: String,
        certPath: String,
        keyPath: String,
        config: HostConfig
    ): Boolean {
        if (!isNodeAvailable()) {
            val msg = "Stub build: libnode.so is not linked (ABI=\${ServiceStateHolder.runtime.value.nativeAbi}). Rebuild without -Pelnino.allowStubBuild=true after adding arm64-v8a/libnode.so."
            LogStore.error("Node", msg)
            ServiceStateHolder.updateRuntime {
                it.copy(
                    nodeLifecycle = NodeLifecycleState.MISSING_LIBNODE,
                    nodeProcessAlive = false,
                    lastError = msg
                )
            }
            return false
        }

        synchronized(lock) {
            if (hasNodeExited()) {
                val msg = "Embedded Node.js previously exited. V8 cannot re-initialize inside the same OS process — force-stop and reopen the app to restart Node.js."
                LogStore.error("Node", msg)
                ServiceStateHolder.updateRuntime {
                    it.copy(
                        nodeLifecycle = NodeLifecycleState.EXITED_RESTART_REQUIRED,
                        nodeProcessAlive = false,
                        lastError = msg
                    )
                }
                return false
            }

            if (hasNodeBeenStarted()) {
                return true
            }

            intentionalShutdown = false
            if (!startIpcServerLocked()) {
                return false
            }

            ServiceStateHolder.updateRuntime {
                it.copy(
                    nodeLifecycle = NodeLifecycleState.STARTING,
                    activeMode = config.hostMode,
                    lastError = null
                )
            }

            val bridgeScript = "\$dataDirPath/android-bridge.js"
            val args = arrayOf(
                "node",
                bridgeScript,
                "--ipc-port=\$ipcPort",
                "--data-dir=\$dataDirPath",
                "--mode=\${if (config.hostMode == HostMode.SELF_TEST) "selftest" else "elnino"}",
                "--entry=\${config.entryFile}",
                "--host=\${config.bindHost}",
                "--http-port=\${config.httpPort}",
                "--https-port=\${config.httpsPort}",
                "--dns-port=\${config.dnsPort}",
                "--cert=\$certPath",
                "--key=\$keyPath"
            )

            Thread({
                LogStore.info("Node", "Starting embedded Node.js (\${config.hostMode.label}) -> \$bridgeScript")
                val exitCode = startNodeWithArguments(args)
                LogStore.warn("Node", "Embedded Node.js terminated with exit code \$exitCode")

                synchronized(lock) {
                    closeClientLocked()
                    pendingCommands.clear()
                }
                ServiceStateHolder.invalidateActiveServices(
                    "Node.js exited (code \$exitCode). Restart app process to boot a fresh V8 isolate."
                )
                ServiceStateHolder.updateRuntime {
                    it.copy(
                        nodeLifecycle = NodeLifecycleState.EXITED_RESTART_REQUIRED,
                        lastExitCode = exitCode
                    )
                }
            }, "elnino-node-main").apply { isDaemon = false }.start()

            return true
        }
    }

    fun sendCommand(action: String, config: HostConfig? = null, certPath: String? = null, keyPath: String? = null) {
        val state = ServiceStateHolder.runtime.value.nodeLifecycle
        if (state == NodeLifecycleState.EXITED_RESTART_REQUIRED || state == NodeLifecycleState.MISSING_LIBNODE) {
            LogStore.warn("IPC", "Dropped '\$action' because Node runtime state is \${state.label}.")
            return
        }

        val payload = JSONObject().apply {
            put("cmd", action)
            if (config != null) {
                put("mode", if (config.hostMode == HostMode.SELF_TEST) "selftest" else "elnino")
                put("host", config.bindHost)
                put("httpPort", config.httpPort)
                put("httpsPort", config.httpsPort)
                put("dnsPort", config.dnsPort)
                put("entryFile", config.entryFile)
            }
            if (certPath != null) put("certPath", certPath)
            if (keyPath != null) put("keyPath", keyPath)
        }.toString()

        val writer = synchronized(lock) {
            val w = clientWriter
            if (w == null) {
                // Coalesce duplicate commands targeting the same service key so rapid taps never replay stale actions.
                val key = serviceKeyFor(action)
                if (key != null) pendingCommands.removeAll { it.first == key }
                if (pendingCommands.size >= MAX_QUEUED_COMMANDS) pendingCommands.removeFirst()
                pendingCommands.addLast((key ?: action) to payload)
                LogStore.debug("IPC", "Queued '\$action' awaiting IPC ready.")
                null
            } else w
        }

        if (writer != null) {
            scope.launch { writeLineSafe(writer, payload, action) }
        }
    }

    fun markIntentionalShutdown() {
        synchronized(lock) {
            intentionalShutdown = true
            pendingCommands.clear()
        }
    }

    private fun serviceKeyFor(action: String): String? = when {
        action.endsWith("_http") -> "http"
        action.endsWith("_https") -> "https"
        action.endsWith("_dns") -> "dns"
        else -> null
    }

    private fun flushPendingCommands(writer: BufferedWriter) {
        val batch = synchronized(lock) {
            val copy = pendingCommands.map { it.second }
            pendingCommands.clear()
            copy
        }
        scope.launch {
            for (cmd in batch) writeLineSafe(writer, cmd, "queued")
        }
    }

    private fun writeLineSafe(writer: BufferedWriter, line: String, label: String) {
        try {
            synchronized(writer) {
                writer.write(line)
                writer.write("\\n")
                writer.flush()
            }
        } catch (e: Exception) {
            LogStore.error("IPC", "Write failed for '\$label': \${e.message}")
            handleIpcDisconnected("IPC write failed: \${e.message}")
        }
    }

    private fun startIpcServerLocked(): Boolean {
        if (ipcServer != null && ipcServer?.isClosed == false) return true
        return try {
            val server = ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"))
            ipcServer = server
            ipcPort = server.localPort
            LogStore.info("IPC", "Control socket listening on 127.0.0.1:\$ipcPort")
            launchAcceptLoop(server)
            true
        } catch (e: Exception) {
            val msg = "Failed binding loopback IPC socket: \${e.message}"
            LogStore.error("IPC", msg)
            ServiceStateHolder.updateRuntime {
                it.copy(nodeLifecycle = NodeLifecycleState.FAILED, lastError = msg)
            }
            false
        }
    }

    private fun launchAcceptLoop(server: ServerSocket) {
        scope.launch {
            while (!server.isClosed) {
                var accepted: Socket? = null
                try {
                    accepted = server.accept()
                    val writer = BufferedWriter(OutputStreamWriter(accepted.getOutputStream(), Charsets.UTF_8))
                    synchronized(lock) {
                        clientSocket = accepted
                        clientWriter = writer
                    }
                    BufferedReader(InputStreamReader(accepted.getInputStream(), Charsets.UTF_8)).use { reader ->
                        var line: String?
                        while (reader.readLine().also { line = it } != null) {
                            handleIncomingEvent(line!!, writer)
                        }
                    }
                } catch (e: Exception) {
                    if (!server.isClosed && !intentionalShutdown) {
                        LogStore.error("IPC", "Control channel error: \${e.message}")
                    }
                } finally {
                    synchronized(lock) {
                        if (clientSocket === accepted) closeClientLocked()
                    }
                    if (!intentionalShutdown && !server.isClosed) {
                        handleIpcDisconnected("Node.js IPC socket disconnected unexpectedly.")
                    }
                }
            }
        }
    }

    private fun handleIpcDisconnected(reason: String) {
        if (intentionalShutdown) return
        LogStore.warn("IPC", reason)
        ServiceStateHolder.invalidateActiveServices(reason)
        ServiceStateHolder.updateRuntime { cur ->
            val nextLifecycle = if (cur.nodeLifecycle == NodeLifecycleState.EXITED_RESTART_REQUIRED) {
                NodeLifecycleState.EXITED_RESTART_REQUIRED
            } else NodeLifecycleState.IPC_DISCONNECTED
            cur.copy(nodeLifecycle = nextLifecycle, nodeProcessAlive = false, lastError = reason)
        }
    }

    private fun closeClientLocked() {
        runCatching { clientWriter?.close() }
        runCatching { clientSocket?.close() }
        clientWriter = null
        clientSocket = null
    }

    private fun handleIncomingEvent(rawLine: String, writer: BufferedWriter) {
        try {
            val json = JSONObject(rawLine)
            when (json.optString("type")) {
                "ready" -> {
                    val ver = json.optString("nodeVersion", "unknown")
                    val arch = json.optString("arch", "unknown")
                    val mode = if (json.optString("mode") == "selftest") HostMode.SELF_TEST else HostMode.ELNINO
                    ServiceStateHolder.updateRuntime {
                        it.copy(
                            nodeLifecycle = NodeLifecycleState.READY,
                            nodeProcessAlive = true,
                            nodeVersion = "\$ver (\$arch)",
                            activeMode = mode,
                            lastError = null
                        )
                    }
                    LogStore.info("Node", "IPC ready (Node \$ver, arch=\$arch, mode=\${mode.label})")
                    flushPendingCommands(writer)
                }
                "log" -> {
                    val lvl = when (json.optString("level").lowercase()) {
                        "error" -> LogLevel.ERROR
                        "warn" -> LogLevel.WARN
                        "debug" -> LogLevel.DEBUG
                        else -> LogLevel.INFO
                    }
                    LogStore.append(lvl, json.optString("source", "Node"), json.optString("message"))
                }
                "service" -> {
                    val name = json.optString("service")
                    val status = runCatching { ServiceStatus.valueOf(json.optString("status").uppercase()) }
                        .getOrDefault(ServiceStatus.ERROR)
                    val err = json.optString("error").ifBlank { null }
                    val bound = json.optString("bound").ifBlank { null }
                    ServiceStateHolder.updateRuntime { cur ->
                        when (name) {
                            "http" -> cur.copy(httpStatus = status, httpError = err, httpBoundAddress = bound)
                            "https" -> cur.copy(httpsStatus = status, httpsError = err, httpsBoundAddress = bound)
                            "dns" -> cur.copy(dnsStatus = status, dnsError = err, dnsBoundAddress = bound)
                            else -> cur
                        }
                    }
                }
                "client" -> {
                    val remoteIp = json.optString("remoteAddress", "unknown")
                    val proto = json.optString("protocol", "HTTP")
                    val path = json.optString("path", "/")
                    val ua = json.optString("userAgent").ifBlank { null }
                    val isSelf = json.optBoolean("isSelfTest", false)
                    val phoneIps = NetworkInterfaceDetector.scan().addresses.map { it.ipAddress }.toSet()
                    ServiceStateHolder.recordClientEvent(remoteIp, proto, path, ua, phoneIps, isSelf)
                    ServiceStateHolder.updateRuntime { cur ->
                        when (proto.uppercase()) {
                            "HTTP" -> cur.copy(httpRequestCount = cur.httpRequestCount + 1)
                            "HTTPS" -> cur.copy(httpsRequestCount = cur.httpsRequestCount + 1)
                            "DNS" -> cur.copy(dnsQueryCount = cur.dnsQueryCount + 1)
                            else -> cur
                        }
                    }
                }
            }
        } catch (_: Exception) {
            LogStore.debug("NodeRaw", rawLine)
        }
    }
}
`,
  },
  {
    path: 'app/src/main/java/com/elnino/host/service/ElNinoForegroundService.kt',
    category: 'Node.js Runtime & Service',
    language: 'kotlin',
    description: 'Foreground Service validating entry files before startup, never silently substituting self-test, using STOPPING state, and flagging STUB / SELF-TEST in notifications.',
    content: `package com.elnino.host.service

import android.app.Notification
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import com.elnino.host.BuildConfig
import com.elnino.host.ElNinoApplication
import com.elnino.host.MainActivity
import com.elnino.host.core.AssetExtractor
import com.elnino.host.core.HotspotMonitor
import com.elnino.host.core.TlsCertGenerator
import com.elnino.host.data.HostPreferences
import com.elnino.host.data.LogStore
import com.elnino.host.model.HostConfig
import com.elnino.host.model.HostMode
import com.elnino.host.model.ServiceStatus
import com.elnino.host.runtime.NodeRuntimeBridge
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

class ElNinoForegroundService : Service() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var wakeLock: PowerManager.WakeLock? = null
    private var wifiLock: WifiManager.WifiLock? = null
    private var hotspotMonitor: HotspotMonitor? = null

    override fun onCreate() {
        super.onCreate()
        hotspotMonitor = HotspotMonitor(applicationContext).also { it.start() }
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        startForegroundSafe()
        val action = intent?.action ?: return START_NOT_STICKY

        scope.launch {
            val cfg = HostPreferences(applicationContext).configFlow.first()
            handleAction(action, cfg)
            updateNotification(cfg)
        }
        return START_STICKY
    }

    private suspend fun handleAction(action: String, cfg: HostConfig) {
        if (action == ACTION_STOP_ALL) {
            NodeRuntimeBridge.markIntentionalShutdown()
            NodeRuntimeBridge.sendCommand("stop_http")
            NodeRuntimeBridge.sendCommand("stop_https")
            NodeRuntimeBridge.sendCommand("stop_dns")
            delay(250L)
            releaseLocks()
            ServiceStateHolder.resetServicesStopped()
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
            return
        }

        if (cfg.enableWakeLock) acquireLocks() else releaseLocks()

        val extractor = AssetExtractor(applicationContext)
        val bundle = extractor.ensureExtracted(cfg.entryFile, cfg.hostMode)
        ServiceStateHolder.updateBundle(bundle)

        // Never silently run self-test when user selected Original ElNino mode.
        val isStartAction = action == ACTION_START_HTTP || action == ACTION_START_HTTPS || action == ACTION_START_DNS || action == ACTION_START_ALL
        if (isStartAction && cfg.hostMode == HostMode.ELNINO && !bundle.entryFileFound) {
            val err = bundle.entryValidationError ?: "Original ElNino entry file missing."
            LogStore.error("Service", err)
            ServiceStateHolder.updateRuntime { cur ->
                cur.copy(
                    activeMode = HostMode.ELNINO,
                    lastError = err,
                    httpStatus = if (action == ACTION_START_HTTP || action == ACTION_START_ALL) ServiceStatus.ERROR else cur.httpStatus,
                    httpError = if (action == ACTION_START_HTTP || action == ACTION_START_ALL) err else cur.httpError,
                    httpsStatus = if (action == ACTION_START_HTTPS || action == ACTION_START_ALL) ServiceStatus.ERROR else cur.httpsStatus,
                    httpsError = if (action == ACTION_START_HTTPS || action == ACTION_START_ALL) err else cur.httpsError,
                    dnsStatus = if (action == ACTION_START_DNS || action == ACTION_START_ALL) ServiceStatus.ERROR else cur.dnsStatus,
                    dnsError = if (action == ACTION_START_DNS || action == ACTION_START_ALL) err else cur.dnsError
                )
            }
            return
        }

        val currentIp = hotspotMonitor?.snapshot?.value?.primaryIp
        val certGen = TlsCertGenerator(applicationContext)
        if (!certGen.status().exists || (cfg.autoRegenerateCertOnIpChange && certGen.needsRegenerationForIp(currentIp))) {
            certGen.generate(currentIp)
            LogStore.info("TLS", "Generated self-signed ECDSA P-256 cert (SAN IP=\${currentIp ?: "none"})")
        }

        when (action) {
            ACTION_START_HTTP -> {
                ServiceStateHolder.updateRuntime { it.copy(httpStatus = ServiceStatus.STARTING, httpError = null, activeMode = cfg.hostMode) }
                if (NodeRuntimeBridge.ensureRuntimeStarted(bundle.extractedDirPath, certGen.certFile.absolutePath, certGen.keyFile.absolutePath, cfg)) {
                    NodeRuntimeBridge.sendCommand("start_http", cfg)
                }
            }
            ACTION_STOP_HTTP -> {
                ServiceStateHolder.updateRuntime { it.copy(httpStatus = ServiceStatus.STOPPING) }
                NodeRuntimeBridge.sendCommand("stop_http")
            }
            ACTION_START_HTTPS -> {
                ServiceStateHolder.updateRuntime { it.copy(httpsStatus = ServiceStatus.STARTING, httpsError = null, activeMode = cfg.hostMode) }
                if (NodeRuntimeBridge.ensureRuntimeStarted(bundle.extractedDirPath, certGen.certFile.absolutePath, certGen.keyFile.absolutePath, cfg)) {
                    NodeRuntimeBridge.sendCommand("start_https", cfg, certGen.certFile.absolutePath, certGen.keyFile.absolutePath)
                }
            }
            ACTION_STOP_HTTPS -> {
                ServiceStateHolder.updateRuntime { it.copy(httpsStatus = ServiceStatus.STOPPING) }
                NodeRuntimeBridge.sendCommand("stop_https")
            }
            ACTION_START_DNS -> {
                ServiceStateHolder.updateRuntime { it.copy(dnsStatus = ServiceStatus.STARTING, dnsError = null, activeMode = cfg.hostMode) }
                if (NodeRuntimeBridge.ensureRuntimeStarted(bundle.extractedDirPath, certGen.certFile.absolutePath, certGen.keyFile.absolutePath, cfg)) {
                    NodeRuntimeBridge.sendCommand("start_dns", cfg)
                }
            }
            ACTION_STOP_DNS -> {
                ServiceStateHolder.updateRuntime { it.copy(dnsStatus = ServiceStatus.STOPPING) }
                NodeRuntimeBridge.sendCommand("stop_dns")
            }
            ACTION_START_ALL -> {
                ServiceStateHolder.updateRuntime {
                    it.copy(
                        activeMode = cfg.hostMode,
                        httpStatus = ServiceStatus.STARTING,
                        httpsStatus = ServiceStatus.STARTING,
                        dnsStatus = ServiceStatus.STARTING,
                        httpError = null, httpsError = null, dnsError = null
                    )
                }
                if (NodeRuntimeBridge.ensureRuntimeStarted(bundle.extractedDirPath, certGen.certFile.absolutePath, certGen.keyFile.absolutePath, cfg)) {
                    NodeRuntimeBridge.sendCommand("start_http", cfg)
                    NodeRuntimeBridge.sendCommand("start_https", cfg, certGen.certFile.absolutePath, certGen.keyFile.absolutePath)
                    NodeRuntimeBridge.sendCommand("start_dns", cfg)
                }
            }
        }
    }

    private fun startForegroundSafe() {
        val notification = buildNotification(null)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun updateNotification(cfg: HostConfig) {
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as android.app.NotificationManager
        manager.notify(NOTIFICATION_ID, buildNotification(cfg))
    }

    private fun buildNotification(cfg: HostConfig?): Notification {
        val rt = ServiceStateHolder.runtime.value
        val modeTag = buildString {
            if (BuildConfig.IS_STUB_BUILD) append(" [STUB APK]")
            if ((cfg?.hostMode ?: rt.activeMode) == HostMode.SELF_TEST) append(" [SELF-TEST]")
        }
        val openIntent = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val stopIntent = PendingIntent.getService(
            this, 1, Intent(this, ElNinoForegroundService::class.java).apply { action = ACTION_STOP_ALL },
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        return NotificationCompat.Builder(this, ElNinoApplication.CHANNEL_HOST_SERVICE)
            .setSmallIcon(android.R.drawable.stat_sys_upload_done)
            .setContentTitle("ElNino Host\$modeTag")
            .setContentText("HTTP: \${rt.httpStatus.label} · HTTPS: \${rt.httpsStatus.label} · DNS: \${rt.dnsStatus.label}")
            .setContentIntent(openIntent)
            .setOngoing(true)
            .addAction(0, "Stop All", stopIntent)
            .build()
    }

    private fun acquireLocks() {
        if (wakeLock?.isHeld != true) {
            val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ElNinoHost::NodeLock").apply {
                acquire(12 * 60 * 60 * 1000L)
            }
        }
        if (wifiLock?.isHeld != true) {
            val wm = applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
            val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) WifiManager.WIFI_MODE_FULL_LOW_LATENCY
            else @Suppress("DEPRECATION") WifiManager.WIFI_MODE_FULL_HIGH_PERF
            wifiLock = wm.createWifiLock(mode, "ElNinoHost::WifiLock").apply { acquire() }
        }
    }

    private fun releaseLocks() {
        try { if (wakeLock?.isHeld == true) wakeLock?.release() } catch (_: Exception) {}
        try { if (wifiLock?.isHeld == true) wifiLock?.release() } catch (_: Exception) {}
        wakeLock = null; wifiLock = null
    }

    override fun onDestroy() {
        hotspotMonitor?.stop()
        releaseLocks()
        scope.cancel()
        super.onDestroy()
    }

    companion object {
        private const val NOTIFICATION_ID = 1042
        const val ACTION_START_ALL = "com.elnino.host.START_ALL"
        const val ACTION_STOP_ALL = "com.elnino.host.STOP_ALL"
        const val ACTION_START_HTTP = "com.elnino.host.START_HTTP"
        const val ACTION_STOP_HTTP = "com.elnino.host.STOP_HTTP"
        const val ACTION_START_HTTPS = "com.elnino.host.START_HTTPS"
        const val ACTION_STOP_HTTPS = "com.elnino.host.STOP_HTTPS"
        const val ACTION_START_DNS = "com.elnino.host.START_DNS"
        const val ACTION_STOP_DNS = "com.elnino.host.STOP_DNS"

        fun dispatch(context: Context, action: String) {
            val intent = Intent(context, ElNinoForegroundService::class.java).apply { this.action = action }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent)
            else context.startService(intent)
        }
    }
}
`,
  },
  {
    path: 'app/src/main/assets/elnino-host/android-bridge.js',
    category: 'Node.js Runtime & Service',
    language: 'javascript',
    description: 'Strict Node.js supervisor: only reports RUNNING after confirmed bind, reports UNSUPPORTED when hooks are missing, validates nested paths, never silently falls back to self-test.',
    content: `'use strict';

const fs = require('fs');
const net = require('net');
const path = require('path');

function parseArgs(argv) {
  const out = {};
  for (const arg of argv.slice(2)) {
    if (!arg.startsWith('--')) continue;
    const idx = arg.indexOf('=');
    if (idx === -1) out[arg.slice(2)] = 'true';
    else out[arg.slice(2, idx)] = arg.slice(idx + 1);
  }
  return out;
}

const args = parseArgs(process.argv);
const ipcPort = Number(args['ipc-port'] || 0);
const dataDir = path.resolve(args['data-dir'] || __dirname);
const bootMode = args['mode'] === 'selftest' ? 'selftest' : 'elnino';
const configPath = path.join(dataDir, 'elnino.config.json');

let fileConfig = {};
if (fs.existsSync(configPath)) {
  try {
    fileConfig = JSON.parse(fs.readFileSync(configPath, 'utf8'));
  } catch (err) {
    fileConfig = { _parseError: err.message };
  }
}

let ipcSocket = null;
function sendEvent(obj) {
  if (!ipcSocket || ipcSocket.destroyed) return;
  try { ipcSocket.write(JSON.stringify(obj) + '\\n'); } catch (_) {}
}

function log(level, source, message) {
  sendEvent({ type: 'log', level, source, message: String(message) });
}

function setServiceState(service, status, extra = {}) {
  sendEvent({ type: 'service', service, status, ...extra });
}

function reportClient(remoteAddress, protocol, reqPath, userAgent, isSelfTest) {
  sendEvent({
    type: 'client',
    remoteAddress: remoteAddress || 'unknown',
    protocol,
    path: reqPath || '/',
    userAgent: userAgent || '',
    isSelfTest: Boolean(isSelfTest)
  });
}

const origLog = console.log;
const origWarn = console.warn;
const origErr = console.error;
console.log = (...a) => { log('info', 'Node', a.map(String).join(' ')); origLog.apply(console, a); };
console.warn = (...a) => { log('warn', 'Node', a.map(String).join(' ')); origWarn.apply(console, a); };
console.error = (...a) => { log('error', 'Node', a.map(String).join(' ')); origErr.apply(console, a); };

process.on('uncaughtException', (err) => log('error', 'NodeUncaught', err.stack || err.message));
process.on('unhandledRejection', (err) => log('error', 'NodeRejection', err && err.stack ? err.stack : String(err)));

const selfTest = require(path.join(dataDir, 'bridge-selftest.js'));
let userEntryLoadedPath = null;
let userModule = null;

function resolveAndValidateEntry(rawEntry) {
  const rel = String(rawEntry || fileConfig.entryFile || args.entry || '')
    .trim()
    .replace(/\\\\/g, '/')
    .replace(/^\\.\\//, '')
    .replace(/^\\/+/, '');

  if (!rel) {
    return { ok: false, error: 'No ElNino entry file configured (e.g. tools/host.js).' };
  }
  if (rel.includes('..')) {
    return { ok: false, error: \`Rejected entry path '\${rel}': parent directory traversal is forbidden.\` };
  }
  const full = path.resolve(dataDir, rel);
  const rootPrefix = dataDir.endsWith(path.sep) ? dataDir : dataDir + path.sep;
  if (!full.startsWith(rootPrefix)) {
    return { ok: false, error: \`Entry path '\${rel}' escapes elnino-host directory.\` };
  }
  if (!fs.existsSync(full)) {
    return { ok: false, error: \`Entry file not found: elnino-host/\${rel}\` };
  }
  if (!fs.statSync(full).isFile()) {
    return { ok: false, error: \`Entry path is not a file: elnino-host/\${rel}\` };
  }
  return { ok: true, fullPath: full, relativePath: rel };
}

function applyEnvironment(cmd) {
  process.env[fileConfig.hostEnv || 'HOST'] = cmd.host || args.host || '0.0.0.0';
  process.env[fileConfig.httpPortEnv || 'HTTP_PORT'] = String(cmd.httpPort || args['http-port'] || 8080);
  process.env[fileConfig.httpsPortEnv || 'HTTPS_PORT'] = String(cmd.httpsPort || args['https-port'] || 8443);
  process.env[fileConfig.dnsPortEnv || 'DNS_PORT'] = String(cmd.dnsPort || args['dns-port'] || 8053);
  if (cmd.certPath || args.cert) process.env[fileConfig.certPathEnv || 'SSL_CERT_PATH'] = cmd.certPath || args.cert;
  if (cmd.keyPath || args.key) process.env[fileConfig.keyPathEnv || 'SSL_KEY_PATH'] = cmd.keyPath || args.key;
  process.env.ELNINO_DATA_DIR = dataDir;
}

function loadUserEntry(cmd) {
  const check = resolveAndValidateEntry(cmd.entryFile);
  if (!check.ok) {
    return { ok: false, error: check.error };
  }
  applyEnvironment(cmd);
  if (userEntryLoadedPath !== check.fullPath) {
    log('info', 'Bridge', 'Loading original ElNino entry: ' + check.relativePath);
    userModule = require(check.fullPath);
    userEntryLoadedPath = check.fullPath;
  }
  return { ok: true, mod: userModule, relativePath: check.relativePath };
}

async function handleElNinoServiceStart(service, fnName, stopArgs, cmd) {
  const loaded = loadUserEntry(cmd);
  if (!loaded.ok) {
    log('error', service.toUpperCase(), loaded.error);
    setServiceState(service, 'ERROR', { error: loaded.error });
    return;
  }
  const mod = loaded.mod;
  if (!mod || typeof mod[fnName] !== 'function') {
    const msg = \`Entry '\${loaded.relativePath}' does not export \${fnName}(). Cannot confirm listening state without this hook.\`;
    log('warn', service.toUpperCase(), msg);
    setServiceState(service, 'UNSUPPORTED', { error: msg });
    return;
  }
  try {
    const bound = await mod[fnName](stopArgs);
    if (!bound) {
      const msg = \`\${fnName}() returned no bound endpoint confirmation.\`;
      setServiceState(service, 'ERROR', { error: msg });
      return;
    }
    log('info', service.toUpperCase(), 'Confirmed listening: ' + String(bound));
    setServiceState(service, 'RUNNING', { bound: String(bound) });
  } catch (err) {
    const msg = err && err.code ? \`\${err.code}: \${err.message}\` : (err ? err.message : String(err));
    log('error', service.toUpperCase(), msg);
    setServiceState(service, 'ERROR', { error: msg });
  }
}

async function handleElNinoServiceStop(service, fnName) {
  if (!userModule || typeof userModule[fnName] !== 'function') {
    setServiceState(service, 'UNSUPPORTED', { error: \`Missing \${fnName}() export; cannot confirm stop.\` });
    return;
  }
  try {
    await userModule[fnName]();
    setServiceState(service, 'STOPPED');
  } catch (err) {
    setServiceState(service, 'ERROR', { error: err ? err.message : String(err) });
  }
}

async function handleCommand(cmd) {
  const mode = cmd.mode === 'selftest' ? 'selftest' : (cmd.mode === 'elnino' ? 'elnino' : bootMode);

  if (mode === 'selftest') {
    if (cmd.cmd === 'start_http') {
      selfTest.startHttp({ host: cmd.host || '0.0.0.0', port: Number(cmd.httpPort || 8080), onClient: reportClient, onLog: log, onState: setServiceState });
    } else if (cmd.cmd === 'stop_http') {
      selfTest.stopHttp(setServiceState, log);
    } else if (cmd.cmd === 'start_https') {
      selfTest.startHttps({ host: cmd.host || '0.0.0.0', port: Number(cmd.httpsPort || 8443), certPath: cmd.certPath, keyPath: cmd.keyPath, onClient: reportClient, onLog: log, onState: setServiceState });
    } else if (cmd.cmd === 'stop_https') {
      selfTest.stopHttps(setServiceState, log);
    } else if (cmd.cmd === 'start_dns') {
      selfTest.startDns({ host: cmd.host || '0.0.0.0', port: Number(cmd.dnsPort || 8053), onClient: reportClient, onLog: log, onState: setServiceState });
    } else if (cmd.cmd === 'stop_dns') {
      selfTest.stopDns(setServiceState, log);
    }
    return;
  }

  // Original ElNino mode — never silently substitute self-test.
  if (cmd.cmd === 'start_http') {
    await handleElNinoServiceStart('http', 'startHttp', { host: cmd.host, port: Number(cmd.httpPort) }, cmd);
  } else if (cmd.cmd === 'stop_http') {
    await handleElNinoServiceStop('http', 'stopHttp');
  } else if (cmd.cmd === 'start_https') {
    await handleElNinoServiceStart('https', 'startHttps', { host: cmd.host, port: Number(cmd.httpsPort), certPath: cmd.certPath, keyPath: cmd.keyPath }, cmd);
  } else if (cmd.cmd === 'stop_https') {
    await handleElNinoServiceStop('https', 'stopHttps');
  } else if (cmd.cmd === 'start_dns') {
    await handleElNinoServiceStart('dns', 'startDns', { host: cmd.host, port: Number(cmd.dnsPort) }, cmd);
  } else if (cmd.cmd === 'stop_dns') {
    await handleElNinoServiceStop('dns', 'stopDns');
  }
}

function connectIpc() {
  if (!ipcPort) return;
  ipcSocket = net.createConnection({ host: '127.0.0.1', port: ipcPort }, () => {
    sendEvent({ type: 'ready', nodeVersion: process.version, arch: process.arch, mode: bootMode });
    if (fileConfig._parseError) {
      log('error', 'Bridge', 'Failed parsing elnino.config.json: ' + fileConfig._parseError);
    }
    if (bootMode === 'selftest') {
      log('warn', 'Bridge', 'SELF-TEST MODE active — NOT running original ElNino files.');
    }
  });

  let buf = '';
  ipcSocket.on('data', (chunk) => {
    buf += chunk.toString('utf8');
    let idx;
    while ((idx = buf.indexOf('\\n')) !== -1) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      try { handleCommand(JSON.parse(line)); }
      catch (err) { log('error', 'IPC', 'Invalid JSON command: ' + err.message); }
    }
  });
  ipcSocket.on('error', () => {});
}

connectIpc();
`,
  },
  {
    path: 'app/src/main/assets/elnino-host/bridge-selftest.js',
    category: 'Node.js Runtime & Service',
    language: 'javascript',
    description: 'Strictly isolated SELF-TEST server clearly labeled as diagnostic-only (never masquerades as original ElNino).',
    content: `'use strict';

const dgram = require('dgram');
const fs = require('fs');
const http = require('http');
const https = require('https');

let httpServer = null;
let httpsServer = null;
let dnsSocket = null;

function handleWebRequest(protocol, host, port, req, res, onClient, onLog) {
  const remoteIp = req.socket.remoteAddress || 'unknown';
  const ua = req.headers['user-agent'] || '';
  onClient(remoteIp, protocol, req.url || '/', ua, true);
  onLog('info', protocol + '-SELF-TEST', \`\${remoteIp} \${req.method} \${req.url}\`);

  if (req.url === '/health') {
    const payload = JSON.stringify({
      ok: true,
      mode: 'bridge-selftest',
      isOriginalElNino: false,
      protocol,
      nodeVersion: process.version,
      arch: process.arch,
      bound: \`\${host}:\${port}\`,
      remoteAddress: remoteIp,
      timestamp: new Date().toISOString()
    });
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(payload);
    return;
  }

  const html = \`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SELF-TEST MODE — Not Original ElNino</title></head>
<body style="font-family:system-ui;background:#090b0e;color:#e8ecf2;padding:2rem;line-height:1.5">
  <p style="color:#f59e0b;font-weight:600;margin:0 0 0.5rem">SELF-TEST MODE — NOT ORIGINAL ELNINO</p>
  <h1 style="margin:0 0 0.75rem">Embedded Node.js Diagnostic Server</h1>
  <p style="color:#939cad">Protocol: <strong>\${protocol}</strong> · Bound: <code>\${host}:\${port}</code> · Node: <code>\${process.version} (\${process.arch})</code></p>
  <p style="color:#939cad">Remote IP observed by phone: <code>\${remoteIp}</code></p>
  <p style="color:#939cad">This response confirms embedded Node.js networking only. It does NOT prove the original ElNino server works.</p>
  <p><a href="/health" style="color:#60a5fa">Inspect /health JSON</a></p>
</body>
</html>\`;
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}

function startHttp({ host, port, onClient, onLog, onState }) {
  try {
    if (httpServer) { httpServer.close(); httpServer = null; }
    httpServer = http.createServer((req, res) => handleWebRequest('HTTP', host, port, req, res, onClient, onLog));
    httpServer.on('error', (err) => {
      const msg = \`\${err.code || 'ERROR'}: \${err.message}\`;
      onLog('error', 'HTTP-SELF-TEST', msg);
      onState('http', 'ERROR', { error: msg });
    });
    httpServer.listen(port, host, () => {
      const bound = \`\${host}:\${port} (SELF-TEST)\`;
      onLog('info', 'HTTP-SELF-TEST', 'Listening on http://' + bound);
      onState('http', 'RUNNING', { bound });
    });
  } catch (err) {
    onLog('error', 'HTTP-SELF-TEST', err.message);
    onState('http', 'ERROR', { error: err.message });
  }
}

function stopHttp(onState, onLog) {
  if (!httpServer) { onState('http', 'STOPPED'); return; }
  const srv = httpServer;
  httpServer = null;
  srv.close(() => {
    onLog('info', 'HTTP-SELF-TEST', 'Stopped cleanly.');
    onState('http', 'STOPPED');
  });
}

function startHttps({ host, port, certPath, keyPath, onClient, onLog, onState }) {
  try {
    if (httpsServer) { httpsServer.close(); httpsServer = null; }
    const options = { key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) };
    httpsServer = https.createServer(options, (req, res) => handleWebRequest('HTTPS', host, port, req, res, onClient, onLog));
    httpsServer.on('error', (err) => {
      const msg = \`\${err.code || 'ERROR'}: \${err.message}\`;
      onLog('error', 'HTTPS-SELF-TEST', msg);
      onState('https', 'ERROR', { error: msg });
    });
    httpsServer.listen(port, host, () => {
      const bound = \`\${host}:\${port} (SELF-TEST)\`;
      onLog('info', 'HTTPS-SELF-TEST', 'Listening on https://' + bound);
      onState('https', 'RUNNING', { bound });
    });
  } catch (err) {
    onLog('error', 'HTTPS-SELF-TEST', err.message);
    onState('https', 'ERROR', { error: err.message });
  }
}

function stopHttps(onState, onLog) {
  if (!httpsServer) { onState('https', 'STOPPED'); return; }
  const srv = httpsServer;
  httpsServer = null;
  srv.close(() => {
    onLog('info', 'HTTPS-SELF-TEST', 'Stopped cleanly.');
    onState('https', 'STOPPED');
  });
}

function startDns({ host, port, onClient, onLog, onState }) {
  try {
    if (dnsSocket) { dnsSocket.close(); dnsSocket = null; }
    dnsSocket = dgram.createSocket('udp4');
    dnsSocket.on('error', (err) => {
      const msg = \`\${err.code || 'ERROR'}: \${err.message}\`;
      onLog('error', 'DNS-SELF-TEST', msg);
      onState('dns', 'ERROR', { error: msg });
    });
    dnsSocket.on('message', (msg, rinfo) => {
      onClient(rinfo.address, 'DNS', 'UDP/' + msg.length + 'B', '', true);
      onLog('info', 'DNS-SELF-TEST', \`Received \${msg.length}B UDP packet from \${rinfo.address}:\${rinfo.port}\`);
      // Always returns SERVFAIL in self-test so we never fabricate DNS answers.
      if (msg.length >= 12) {
        const resp = Buffer.from(msg);
        resp[2] = (msg[2] | 0x80) & 0xff;
        resp[3] = 0x82;
        dnsSocket.send(resp, rinfo.port, rinfo.address);
      }
    });
    dnsSocket.bind(port, host, () => {
      const bound = \`\${host}:\${port} (UDP SELF-TEST)\`;
      onLog('info', 'DNS-SELF-TEST', 'Bound UDP socket on ' + bound);
      onState('dns', 'RUNNING', { bound });
    });
  } catch (err) {
    onLog('error', 'DNS-SELF-TEST', err.message);
    onState('dns', 'ERROR', { error: err.message });
  }
}

function stopDns(onState, onLog) {
  if (!dnsSocket) { onState('dns', 'STOPPED'); return; }
  const sock = dnsSocket;
  dnsSocket = null;
  sock.close(() => {
    onLog('info', 'DNS-SELF-TEST', 'Stopped cleanly.');
    onState('dns', 'STOPPED');
  });
}

module.exports = { startHttp, stopHttp, startHttps, stopHttps, startDns, stopDns };
`,
  },
  {
    path: 'app/src/main/assets/elnino-host/DROP_ELNINO_FILES_HERE.txt',
    category: 'Node.js Runtime & Service',
    language: 'text',
    description: 'Drop-in guide supporting nested entry paths such as tools/host.js.',
    content: `Place your original unmodified ElNino Node.js directory here:

  app/src/main/assets/elnino-host/

Nested paths are supported (for example: app/src/main/assets/elnino-host/tools/host.js).
Do NOT delete android-bridge.js or bridge-selftest.js.

Or import your directory directly on the phone via:
  Settings -> Import ElNino Folder (uses Android Storage Access Framework).

Optional elnino.config.json example:
{
  "entryFile": "tools/host.js",
  "hostEnv": "HOST",
  "httpPortEnv": "HTTP_PORT",
  "httpsPortEnv": "HTTPS_PORT",
  "dnsPortEnv": "DNS_PORT",
  "certPathEnv": "SSL_CERT_PATH",
  "keyPathEnv": "SSL_KEY_PATH"
}
`,
  },
];
