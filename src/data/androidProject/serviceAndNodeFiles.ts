import { ProjectFile } from './types';

export const serviceAndNodeFiles: ProjectFile[] = [
  {
    path: 'app/src/main/java/com/elnino/host/service/ServiceStateHolder.kt',
    category: 'Node.js Runtime & Service',
    language: 'kotlin',
    description: 'Process-wide StateFlow holder for runtime states, bundle info, DNS diagnostics, connectivity checks, and real observed external clients.',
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

    fun recordClientEvent(clientIp: String, protocol: String, path: String, userAgent: String?, phoneIps: Set<String>) {
        val cleanIp = clientIp.removePrefix("::ffff:")
        val isExternal = cleanIp != "127.0.0.1" && cleanIp != "::1" && !phoneIps.contains(cleanIp)
        val event = ObservedClientEvent(
            id = nextEventId.getAndIncrement(),
            timestampMs = System.currentTimeMillis(),
            clientIp = cleanIp,
            protocol = protocol,
            path = path,
            userAgent = userAgent,
            isExternalToPhone = isExternal
        )
        _observedClients.update { prev ->
            (listOf(event) + prev).take(MAX_CLIENT_EVENTS)
        }
        if (isExternal) {
            _runtime.update { it.copy(externalClientCount = it.externalClientCount + 1) }
        }
    }

    fun resetServicesStopped() {
        _runtime.update {
            it.copy(
                httpStatus = ServiceStatus.STOPPED,
                httpBoundAddress = null,
                httpsStatus = ServiceStatus.STOPPED,
                httpsBoundAddress = null,
                dnsStatus = ServiceStatus.STOPPED,
                dnsBoundAddress = null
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
    description: 'Thread-safe JNI Node.js bridge with queued IPC command delivery (fixes cold-boot race), independent HTTP/HTTPS/DNS state, and real client tracking.',
    content: `package com.elnino.host.runtime

import com.elnino.host.core.NetworkInterfaceDetector
import com.elnino.host.data.LogStore
import com.elnino.host.model.HostConfig
import com.elnino.host.model.LogLevel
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
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.atomic.AtomicBoolean

object NodeRuntimeBridge {

    private var nativeLoaded = false
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val bootRequested = AtomicBoolean(false)
    private val pendingCommands = ConcurrentLinkedQueue<String>()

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
            LogStore.error("JNI", "Failed to load libelnino-node-bridge.so: \${t.message}")
        }
        val compiled = if (nativeLoaded) {
            try { isEmbeddedNodeCompiled() } catch (_: Throwable) { false }
        } else false
        val abi = if (nativeLoaded) {
            try { getNativeAbiInfo() } catch (_: Throwable) { "unknown" }
        } else "unavailable"

        ServiceStateHolder.updateRuntime {
            it.copy(embeddedNodeCompiled = compiled, nativeAbi = abi)
        }
    }

    private external fun isEmbeddedNodeCompiled(): Boolean
    private external fun getNativeAbiInfo(): String
    private external fun startNodeWithArguments(arguments: Array<String>): Int

    fun isNodeAvailable(): Boolean {
        return nativeLoaded && ServiceStateHolder.runtime.value.embeddedNodeCompiled
    }

    fun ensureRuntimeStarted(
        dataDirPath: String,
        certPath: String,
        keyPath: String,
        config: HostConfig
    ): Boolean {
        if (!isNodeAvailable()) {
            val msg = "Embedded libnode.so is not bundled in this APK (ABI=\${ServiceStateHolder.runtime.value.nativeAbi}). See BUILD_INSTRUCTIONS.md."
            LogStore.error("Node", msg)
            ServiceStateHolder.updateRuntime {
                it.copy(
                    embeddedNodeCompiled = false,
                    nodeProcessAlive = false,
                    httpStatus = ServiceStatus.ERROR,
                    httpError = msg,
                    httpsStatus = ServiceStatus.ERROR,
                    httpsError = msg,
                    dnsStatus = ServiceStatus.ERROR,
                    dnsError = msg
                )
            }
            return false
        }

        if (bootRequested.getAndSet(true)) {
            return true
        }

        startIpcServer()
        val bridgeScript = "\$dataDirPath/android-bridge.js"

        val thread = Thread({
            LogStore.info("Node", "Launching embedded Node.js runtime -> \$bridgeScript")
            val args = arrayOf(
                "node",
                bridgeScript,
                "--ipc-port=\$ipcPort",
                "--data-dir=\$dataDirPath",
                "--entry=\${config.entryFile}",
                "--host=\${config.bindHost}",
                "--http-port=\${config.httpPort}",
                "--https-port=\${config.httpsPort}",
                "--dns-port=\${config.dnsPort}",
                "--cert=\$certPath",
                "--key=\$keyPath"
            )
            val exitCode = startNodeWithArguments(args)
            LogStore.warn("Node", "Embedded Node.js exited with code \$exitCode")
            ServiceStateHolder.updateRuntime {
                it.copy(
                    nodeProcessAlive = false,
                    httpStatus = ServiceStatus.STOPPED,
                    httpsStatus = ServiceStatus.STOPPED,
                    dnsStatus = ServiceStatus.STOPPED
                )
            }
        }, "elnino-node-main")
        thread.isDaemon = false
        thread.start()
        return true
    }

    fun sendCommand(action: String, config: HostConfig? = null, certPath: String? = null, keyPath: String? = null) {
        val payload = JSONObject().apply {
            put("cmd", action)
            if (config != null) {
                put("host", config.bindHost)
                put("httpPort", config.httpPort)
                put("httpsPort", config.httpsPort)
                put("dnsPort", config.dnsPort)
                put("entryFile", config.entryFile)
            }
            if (certPath != null) put("certPath", certPath)
            if (keyPath != null) put("keyPath", keyPath)
        }.toString()

        val writer = clientWriter
        if (writer == null) {
            // Queue until Node.js finishes V8 boot and opens the loopback IPC socket.
            pendingCommands.add(payload)
            LogStore.debug("IPC", "Queued '\$action' waiting for embedded Node.js IPC ready.")
            return
        }
        scope.launch { writeLineSafe(writer, payload, action) }
    }

    private fun flushPendingCommands(writer: BufferedWriter) {
        scope.launch {
            while (true) {
                val next = pendingCommands.poll() ?: break
                writeLineSafe(writer, next, "queued")
            }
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
            LogStore.error("IPC", "Failed sending '\$label': \${e.message}")
        }
    }

    private fun startIpcServer() {
        val server = ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"))
        ipcServer = server
        ipcPort = server.localPort
        LogStore.info("IPC", "Listening for Node.js control socket on 127.0.0.1:\$ipcPort")

        scope.launch {
            while (!server.isClosed) {
                try {
                    val sock = server.accept()
                    clientSocket = sock
                    val writer = BufferedWriter(OutputStreamWriter(sock.getOutputStream(), Charsets.UTF_8))
                    clientWriter = writer
                    BufferedReader(InputStreamReader(sock.getInputStream(), Charsets.UTF_8)).use { reader ->
                        var line: String?
                        while (reader.readLine().also { line = it } != null) {
                            handleIncomingEvent(line!!, writer)
                        }
                    }
                } catch (e: Exception) {
                    if (!server.isClosed) {
                        LogStore.error("IPC", "Control channel closed: \${e.message}")
                    }
                }
            }
        }
    }

    private fun handleIncomingEvent(rawLine: String, writer: BufferedWriter) {
        try {
            val json = JSONObject(rawLine)
            when (json.optString("type")) {
                "ready" -> {
                    val ver = json.optString("nodeVersion", "unknown")
                    val arch = json.optString("arch", "unknown")
                    ServiceStateHolder.updateRuntime {
                        it.copy(nodeProcessAlive = true, nodeVersion = "\$ver (\$arch)")
                    }
                    LogStore.info("Node", "IPC ready (Node \$ver, arch=\$arch)")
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
                    val phoneIps = NetworkInterfaceDetector.scan().addresses.map { it.ipAddress }.toSet()
                    ServiceStateHolder.recordClientEvent(remoteIp, proto, path, ua, phoneIps)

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
    description: 'Foreground Service with independent HTTP, HTTPS, and DNS actions, HotspotMonitor lifecycle tracking, and automatic TLS SAN refresh.',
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
import com.elnino.host.ElNinoApplication
import com.elnino.host.MainActivity
import com.elnino.host.core.AssetExtractor
import com.elnino.host.core.HotspotMonitor
import com.elnino.host.core.TlsCertGenerator
import com.elnino.host.data.HostPreferences
import com.elnino.host.data.LogStore
import com.elnino.host.model.HostConfig
import com.elnino.host.model.ServiceStatus
import com.elnino.host.runtime.NodeRuntimeBridge
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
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
        val action = intent?.action ?: ACTION_START_ALL

        scope.launch {
            val prefs = HostPreferences(applicationContext)
            val cfg = prefs.configFlow.first()
            handleAction(action, cfg)
            updateNotification()
        }

        return START_STICKY
    }

    private suspend fun handleAction(action: String, cfg: HostConfig) {
        if (action == ACTION_STOP_ALL) {
            NodeRuntimeBridge.sendCommand("stop_http")
            NodeRuntimeBridge.sendCommand("stop_https")
            NodeRuntimeBridge.sendCommand("stop_dns")
            releaseLocks()
            ServiceStateHolder.resetServicesStopped()
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
            return
        }

        if (cfg.enableWakeLock) acquireLocks() else releaseLocks()

        val extractor = AssetExtractor(applicationContext)
        val bundle = extractor.ensureExtracted(cfg.entryFile)
        ServiceStateHolder.updateBundle(bundle)

        val currentIp = hotspotMonitor?.snapshot?.value?.primaryIp
        val certGen = TlsCertGenerator(applicationContext)
        if (!certGen.status().exists || (cfg.autoRegenerateCertOnIpChange && certGen.needsRegenerationForIp(currentIp))) {
            certGen.generate(currentIp)
            LogStore.info("TLS", "Generated self-signed ECDSA P-256 certificate (SAN IP=\${currentIp ?: "none"})")
        }

        when (action) {
            ACTION_START_HTTP -> {
                ServiceStateHolder.updateRuntime { it.copy(httpStatus = ServiceStatus.STARTING, httpError = null) }
                if (NodeRuntimeBridge.ensureRuntimeStarted(bundle.extractedDirPath, certGen.certFile.absolutePath, certGen.keyFile.absolutePath, cfg)) {
                    NodeRuntimeBridge.sendCommand("start_http", cfg)
                }
            }
            ACTION_STOP_HTTP -> {
                NodeRuntimeBridge.sendCommand("stop_http")
                ServiceStateHolder.updateRuntime { it.copy(httpStatus = ServiceStatus.STOPPED, httpBoundAddress = null) }
            }
            ACTION_START_HTTPS -> {
                ServiceStateHolder.updateRuntime { it.copy(httpsStatus = ServiceStatus.STARTING, httpsError = null) }
                if (NodeRuntimeBridge.ensureRuntimeStarted(bundle.extractedDirPath, certGen.certFile.absolutePath, certGen.keyFile.absolutePath, cfg)) {
                    NodeRuntimeBridge.sendCommand("start_https", cfg, certGen.certFile.absolutePath, certGen.keyFile.absolutePath)
                }
            }
            ACTION_STOP_HTTPS -> {
                NodeRuntimeBridge.sendCommand("stop_https")
                ServiceStateHolder.updateRuntime { it.copy(httpsStatus = ServiceStatus.STOPPED, httpsBoundAddress = null) }
            }
            ACTION_START_DNS -> {
                ServiceStateHolder.updateRuntime { it.copy(dnsStatus = ServiceStatus.STARTING, dnsError = null) }
                if (NodeRuntimeBridge.ensureRuntimeStarted(bundle.extractedDirPath, certGen.certFile.absolutePath, certGen.keyFile.absolutePath, cfg)) {
                    NodeRuntimeBridge.sendCommand("start_dns", cfg)
                }
            }
            ACTION_STOP_DNS -> {
                NodeRuntimeBridge.sendCommand("stop_dns")
                ServiceStateHolder.updateRuntime { it.copy(dnsStatus = ServiceStatus.STOPPED, dnsBoundAddress = null) }
            }
            ACTION_START_ALL -> {
                ServiceStateHolder.updateRuntime {
                    it.copy(
                        httpStatus = ServiceStatus.STARTING,
                        httpsStatus = ServiceStatus.STARTING,
                        dnsStatus = ServiceStatus.STARTING,
                        httpError = null,
                        httpsError = null,
                        dnsError = null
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
        val notification = buildNotification()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
    }

    private fun updateNotification() {
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as android.app.NotificationManager
        manager.notify(NOTIFICATION_ID, buildNotification())
    }

    private fun buildNotification(): Notification {
        val rt = ServiceStateHolder.runtime.value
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
            .setContentTitle("ElNino Host")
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
            val mode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                WifiManager.WIFI_MODE_FULL_LOW_LATENCY
            } else {
                @Suppress("DEPRECATION")
                WifiManager.WIFI_MODE_FULL_HIGH_PERF
            }
            wifiLock = wm.createWifiLock(mode, "ElNinoHost::WifiLock").apply { acquire() }
        }
    }

    private fun releaseLocks() {
        try { if (wakeLock?.isHeld == true) wakeLock?.release() } catch (_: Exception) {}
        try { if (wifiLock?.isHeld == true) wifiLock?.release() } catch (_: Exception) {}
        wakeLock = null
        wifiLock = null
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
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent)
            } else {
                context.startService(intent)
            }
        }
    }
}
`,
  },
  {
    path: 'app/src/main/assets/elnino-host/android-bridge.js',
    category: 'Node.js Runtime & Service',
    language: 'javascript',
    description: 'Embedded Node.js supervisor supporting independent HTTP/HTTPS/DNS lifecycle, client IP telemetry for 3-tier verification, and unmodified ElNino passthrough.',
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
const dataDir = args['data-dir'] || __dirname;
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

function reportClient(remoteAddress, protocol, reqPath, userAgent) {
  sendEvent({
    type: 'client',
    remoteAddress: remoteAddress || 'unknown',
    protocol,
    path: reqPath || '/',
    userAgent: userAgent || ''
  });
}

const origLog = console.log;
const origWarn = console.warn;
const origErr = console.error;
console.log = (...a) => { log('info', 'ElNino', a.map(String).join(' ')); origLog.apply(console, a); };
console.warn = (...a) => { log('warn', 'ElNino', a.map(String).join(' ')); origWarn.apply(console, a); };
console.error = (...a) => { log('error', 'ElNino', a.map(String).join(' ')); origErr.apply(console, a); };

process.on('uncaughtException', (err) => log('error', 'NodeUncaught', err.stack || err.message));
process.on('unhandledRejection', (err) => log('error', 'NodeRejection', err && err.stack ? err.stack : String(err)));

const selfTest = require(path.join(dataDir, 'bridge-selftest.js'));
let userEntryLoaded = false;
let userModule = null;

function resolveEntryPath(cmd) {
  const candidate = fileConfig.entryFile || cmd.entryFile || args.entry || 'server.js';
  return path.join(dataDir, candidate);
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

function loadUserEntryIfPresent(cmd) {
  const entryPath = resolveEntryPath(cmd);
  if (!fs.existsSync(entryPath)) return null;
  applyEnvironment(cmd);
  if (!userEntryLoaded) {
    userEntryLoaded = true;
    log('info', 'Bridge', 'Loading unmodified ElNino entry file: ' + entryPath);
    userModule = require(entryPath);
  }
  return userModule || true;
}

async function handleCommand(cmd) {
  const entryPath = resolveEntryPath(cmd);
  const hasUserEntry = fs.existsSync(entryPath);

  if (cmd.cmd === 'start_http') {
    if (hasUserEntry) {
      try {
        const mod = loadUserEntryIfPresent(cmd);
        if (mod && typeof mod.startHttp === 'function') {
          const bound = await mod.startHttp({ host: cmd.host, port: cmd.httpPort });
          setServiceState('http', 'RUNNING', { bound: bound || \`\${cmd.host}:\${cmd.httpPort}\` });
        } else {
          setServiceState('http', 'RUNNING', { bound: \`passthrough (env HTTP_PORT=\${cmd.httpPort})\` });
        }
      } catch (err) {
        log('error', 'HTTP', err.code ? \`\${err.code}: \${err.message}\` : err.message);
        setServiceState('http', 'ERROR', { error: err.message });
      }
      return;
    }
    selfTest.startHttp({
      host: cmd.host || '0.0.0.0',
      port: Number(cmd.httpPort || 8080),
      onClient: reportClient,
      onLog: log,
      onState: setServiceState
    });
  } else if (cmd.cmd === 'stop_http') {
    if (userModule && typeof userModule.stopHttp === 'function') await userModule.stopHttp();
    else selfTest.stopHttp(setServiceState, log);
  } else if (cmd.cmd === 'start_https') {
    if (hasUserEntry) {
      try {
        const mod = loadUserEntryIfPresent(cmd);
        if (mod && typeof mod.startHttps === 'function') {
          const bound = await mod.startHttps({
            host: cmd.host, port: cmd.httpsPort, certPath: cmd.certPath, keyPath: cmd.keyPath
          });
          setServiceState('https', 'RUNNING', { bound: bound || \`\${cmd.host}:\${cmd.httpsPort}\` });
        } else {
          setServiceState('https', 'RUNNING', { bound: \`passthrough (env HTTPS_PORT=\${cmd.httpsPort})\` });
        }
      } catch (err) {
        log('error', 'HTTPS', err.code ? \`\${err.code}: \${err.message}\` : err.message);
        setServiceState('https', 'ERROR', { error: err.message });
      }
      return;
    }
    selfTest.startHttps({
      host: cmd.host || '0.0.0.0',
      port: Number(cmd.httpsPort || 8443),
      certPath: cmd.certPath,
      keyPath: cmd.keyPath,
      onClient: reportClient,
      onLog: log,
      onState: setServiceState
    });
  } else if (cmd.cmd === 'stop_https') {
    if (userModule && typeof userModule.stopHttps === 'function') await userModule.stopHttps();
    else selfTest.stopHttps(setServiceState, log);
  } else if (cmd.cmd === 'start_dns') {
    if (hasUserEntry) {
      try {
        const mod = loadUserEntryIfPresent(cmd);
        if (mod && typeof mod.startDns === 'function') {
          const bound = await mod.startDns({ host: cmd.host, port: cmd.dnsPort });
          setServiceState('dns', 'RUNNING', { bound: bound || \`\${cmd.host}:\${cmd.dnsPort}\` });
        } else {
          setServiceState('dns', 'RUNNING', { bound: \`passthrough (env DNS_PORT=\${cmd.dnsPort})\` });
        }
      } catch (err) {
        log('error', 'DNS', err.code ? \`\${err.code}: \${err.message}\` : err.message);
        setServiceState('dns', 'ERROR', { error: err.message });
      }
      return;
    }
    selfTest.startDns({
      host: cmd.host || '0.0.0.0',
      port: Number(cmd.dnsPort || 8053),
      onClient: reportClient,
      onLog: log,
      onState: setServiceState
    });
  } else if (cmd.cmd === 'stop_dns') {
    if (userModule && typeof userModule.stopDns === 'function') await userModule.stopDns();
    else selfTest.stopDns(setServiceState, log);
  }
}

function connectIpc() {
  if (!ipcPort) return;
  ipcSocket = net.createConnection({ host: '127.0.0.1', port: ipcPort }, () => {
    sendEvent({ type: 'ready', nodeVersion: process.version, arch: process.arch });
    if (fileConfig._parseError) {
      log('error', 'Bridge', 'Failed parsing elnino.config.json: ' + fileConfig._parseError);
    }
    const entryPath = resolveEntryPath({});
    if (!fs.existsSync(entryPath)) {
      log('warn', 'Bridge', 'No existing ElNino entry file at ' + entryPath + '. Using self-test host (/health) until ElNino files are added.');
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
    description: 'Honest embedded runtime host providing GET /health JSON + HTML diagnostic page and UDP DNS echo-SERVFAIL test until real ElNino files are bundled.',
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
  onClient(remoteIp, protocol, req.url || '/', ua);
  onLog('info', protocol, \`\${remoteIp} \${req.method} \${req.url}\`);

  if (req.url === '/health') {
    const payload = JSON.stringify({
      ok: true,
      mode: 'bridge-selftest',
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
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ElNino Host Diagnostic</title></head>
<body style="font-family:system-ui;background:#090b0e;color:#e8ecf2;padding:2rem;line-height:1.5">
  <h1 style="margin:0 0 0.5rem">ElNino Host — Embedded Node.js Reachable</h1>
  <p style="color:#939cad">Protocol: <strong>\${protocol}</strong> · Bound: <code>\${host}:\${port}</code> · Node: <code>\${process.version} (\${process.arch})</code></p>
  <p style="color:#939cad">Client IP observed by phone: <code>\${remoteIp}</code></p>
  <p style="color:#f59e0b">Self-test mode active: copy your unmodified ElNino Node.js files into <code>assets/elnino-host/</code> to serve ElNino.</p>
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
      onLog('error', 'HTTP', msg);
      onState('http', 'ERROR', { error: msg });
    });
    httpServer.listen(port, host, () => {
      const bound = \`\${host}:\${port}\`;
      onLog('info', 'HTTP', 'Listening on http://' + bound);
      onState('http', 'RUNNING', { bound });
    });
  } catch (err) {
    onLog('error', 'HTTP', err.message);
    onState('http', 'ERROR', { error: err.message });
  }
}

function stopHttp(onState, onLog) {
  if (httpServer) { httpServer.close(); httpServer = null; }
  onLog('info', 'HTTP', 'Stopped.');
  onState('http', 'STOPPED');
}

function startHttps({ host, port, certPath, keyPath, onClient, onLog, onState }) {
  try {
    if (httpsServer) { httpsServer.close(); httpsServer = null; }
    const options = { key: fs.readFileSync(keyPath), cert: fs.readFileSync(certPath) };
    httpsServer = https.createServer(options, (req, res) => handleWebRequest('HTTPS', host, port, req, res, onClient, onLog));
    httpsServer.on('error', (err) => {
      const msg = \`\${err.code || 'ERROR'}: \${err.message}\`;
      onLog('error', 'HTTPS', msg);
      onState('https', 'ERROR', { error: msg });
    });
    httpsServer.listen(port, host, () => {
      const bound = \`\${host}:\${port}\`;
      onLog('info', 'HTTPS', 'Listening on https://' + bound);
      onState('https', 'RUNNING', { bound });
    });
  } catch (err) {
    onLog('error', 'HTTPS', err.message);
    onState('https', 'ERROR', { error: err.message });
  }
}

function stopHttps(onState, onLog) {
  if (httpsServer) { httpsServer.close(); httpsServer = null; }
  onLog('info', 'HTTPS', 'Stopped.');
  onState('https', 'STOPPED');
}

function startDns({ host, port, onClient, onLog, onState }) {
  try {
    if (dnsSocket) { dnsSocket.close(); dnsSocket = null; }
    dnsSocket = dgram.createSocket('udp4');
    dnsSocket.on('error', (err) => {
      const msg = \`\${err.code || 'ERROR'}: \${err.message}\`;
      onLog('error', 'DNS', msg);
      onState('dns', 'ERROR', { error: msg });
    });
    dnsSocket.on('message', (msg, rinfo) => {
      onClient(rinfo.address, 'DNS', 'UDP/' + msg.length + 'B', '');
      onLog('info', 'DNS', \`Received \${msg.length}B UDP DNS packet from \${rinfo.address}:\${rinfo.port}\`);
      // Intentionally replies SERVFAIL in self-test mode so we never mimic or rewrite real ElNino DNS logic.
      if (msg.length >= 12) {
        const resp = Buffer.from(msg);
        resp[2] = (msg[2] | 0x80) & 0xff;
        resp[3] = 0x82; // RA=1, RCODE=2 (SERVFAIL)
        dnsSocket.send(resp, rinfo.port, rinfo.address);
      }
    });
    dnsSocket.bind(port, host, () => {
      const bound = \`\${host}:\${port} (UDP)\`;
      onLog('info', 'DNS', 'Bound UDP socket on ' + bound);
      onState('dns', 'RUNNING', { bound });
    });
  } catch (err) {
    onLog('error', 'DNS', err.message);
    onState('dns', 'ERROR', { error: err.message });
  }
}

function stopDns(onState, onLog) {
  if (dnsSocket) { dnsSocket.close(); dnsSocket = null; }
  onLog('info', 'DNS', 'Stopped.');
  onState('dns', 'STOPPED');
}

module.exports = { startHttp, stopHttp, startHttps, stopHttps, startDns, stopDns };
`,
  },
  {
    path: 'app/src/main/assets/elnino-host/DROP_ELNINO_FILES_HERE.txt',
    category: 'Node.js Runtime & Service',
    language: 'text',
    description: 'Drop-in instructions inside assets/elnino-host/ for integrating the existing unmodified ElNino Node.js host.',
    content: `Place your existing ElNino Node.js host implementation inside this directory:

  app/src/main/assets/elnino-host/

Preserve all original DNS response files, static HTML/JS payloads, and helper modules.
Keep android-bridge.js and bridge-selftest.js untouched.

Optional: add elnino.config.json next to your entry file:
{
  "entryFile": "server.js",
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
