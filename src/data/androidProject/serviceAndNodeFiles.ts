import { ProjectFile } from './types';

export const serviceAndNodeFiles: ProjectFile[] = [
  {
    path: 'app/src/main/java/com/elnino/host/service/ServiceStateHolder.kt',
    category: 'Node.js Runtime & Service',
    language: 'kotlin',
    description: 'Process-wide StateFlow holder synchronizing ElNinoForegroundService with Jetpack Compose screens.',
    content: `package com.elnino.host.service

import com.elnino.host.model.ElNinoBundleInfo
import com.elnino.host.model.RuntimeSnapshot
import com.elnino.host.model.ServiceStatus
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update

object ServiceStateHolder {
    private val _runtime = MutableStateFlow(RuntimeSnapshot())
    val runtime: StateFlow<RuntimeSnapshot> = _runtime.asStateFlow()

    private val _bundleInfo = MutableStateFlow<ElNinoBundleInfo?>(null)
    val bundleInfo: StateFlow<ElNinoBundleInfo?> = _bundleInfo.asStateFlow()

    fun updateRuntime(transform: (RuntimeSnapshot) -> RuntimeSnapshot) {
        _runtime.update(transform)
    }

    fun updateBundle(info: ElNinoBundleInfo) {
        _bundleInfo.value = info
    }

    fun resetServicesStopped() {
        _runtime.update {
            it.copy(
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
    description: 'Loads libelnino-node-bridge.so, runs loopback TCP NDJSON control/log IPC, and sends real start/stop commands to embedded Node.js.',
    content: `package com.elnino.host.runtime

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
import java.util.concurrent.atomic.AtomicBoolean

object NodeRuntimeBridge {

    private var nativeLoaded = false
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val bootRequested = AtomicBoolean(false)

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
        } else {
            false
        }
        ServiceStateHolder.updateRuntime { it.copy(embeddedNodeCompiled = compiled) }
    }

    private external fun isEmbeddedNodeCompiled(): Boolean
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
            val msg = "Embedded libnode.so is not bundled in this APK. See BUILD_INSTRUCTIONS.md."
            LogStore.error("Node", msg)
            ServiceStateHolder.updateRuntime {
                it.copy(
                    embeddedNodeCompiled = false,
                    nodeProcessAlive = false,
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
                "--https-port=\${config.httpsPort}",
                "--http-port=\${config.httpPort}",
                "--dns-port=\${config.dnsPort}",
                "--cert=\$certPath",
                "--key=\$keyPath",
                "--http-fallback=\${config.enableHttpFallback}"
            )
            val exitCode = startNodeWithArguments(args)
            LogStore.warn("Node", "Embedded Node.js exited with code \$exitCode")
            ServiceStateHolder.updateRuntime {
                it.copy(
                    nodeProcessAlive = false,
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
        scope.launch {
            val writer = clientWriter
            if (writer == null) {
                LogStore.warn("IPC", "Node.js IPC not connected yet for command '\$action'.")
                return@launch
            }
            try {
                val payload = JSONObject().apply {
                    put("cmd", action)
                    if (config != null) {
                        put("host", config.bindHost)
                        put("httpsPort", config.httpsPort)
                        put("httpPort", config.httpPort)
                        put("dnsPort", config.dnsPort)
                        put("entryFile", config.entryFile)
                        put("httpFallback", config.enableHttpFallback)
                    }
                    if (certPath != null) put("certPath", certPath)
                    if (keyPath != null) put("keyPath", keyPath)
                }
                synchronized(writer) {
                    writer.write(payload.toString())
                    writer.write("\\n")
                    writer.flush()
                }
            } catch (e: Exception) {
                LogStore.error("IPC", "Failed sending '\$action': \${e.message}")
            }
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
                    clientWriter = BufferedWriter(OutputStreamWriter(sock.getOutputStream(), Charsets.UTF_8))
                    BufferedReader(InputStreamReader(sock.getInputStream(), Charsets.UTF_8)).use { reader ->
                        var line: String?
                        while (reader.readLine().also { line = it } != null) {
                            handleIncomingEvent(line!!)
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

    private fun handleIncomingEvent(rawLine: String) {
        try {
            val json = JSONObject(rawLine)
            when (json.optString("type")) {
                "ready" -> {
                    val ver = json.optString("nodeVersion", "unknown")
                    ServiceStateHolder.updateRuntime {
                        it.copy(nodeProcessAlive = true, nodeVersion = ver)
                    }
                    LogStore.info("Node", "IPC ready (Node \$ver, arch=\${json.optString("arch")})")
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
                    val statusStr = json.optString("status")
                    val status = runCatching { ServiceStatus.valueOf(statusStr.uppercase()) }
                        .getOrDefault(ServiceStatus.ERROR)
                    val err = json.optString("error").ifBlank { null }
                    val bound = json.optString("bound").ifBlank { null }

                    ServiceStateHolder.updateRuntime { cur ->
                        when (name) {
                            "https" -> cur.copy(httpsStatus = status, httpsError = err, httpsBoundAddress = bound)
                            "dns" -> cur.copy(dnsStatus = status, dnsError = err, dnsBoundAddress = bound)
                            else -> cur
                        }
                    }
                }
                "counter" -> {
                    val kind = json.optString("kind")
                    ServiceStateHolder.updateRuntime { cur ->
                        when (kind) {
                            "http" -> cur.copy(requestCount = cur.requestCount + 1)
                            "dns" -> cur.copy(dnsQueryCount = cur.dnsQueryCount + 1)
                            else -> cur
                        }
                    }
                }
            }
        } catch (e: Exception) {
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
    description: 'Foreground Service keeping embedded Node.js HTTPS/DNS services alive under OxygenOS background limits with WakeLock and WifiLock.',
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
import com.elnino.host.core.NetworkInterfaceDetector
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

        val net = NetworkInterfaceDetector.scan()
        val certGen = TlsCertGenerator(applicationContext)
        if (!certGen.status().exists) {
            certGen.generate(net.primaryIp)
            LogStore.info("TLS", "Generated self-signed ECDSA P-256 certificate (SAN IP=\${net.primaryIp ?: "none"})")
        }

        when (action) {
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
                        httpsStatus = ServiceStatus.STARTING,
                        dnsStatus = ServiceStatus.STARTING,
                        httpsError = null,
                        dnsError = null
                    )
                }
                if (NodeRuntimeBridge.ensureRuntimeStarted(bundle.extractedDirPath, certGen.certFile.absolutePath, certGen.keyFile.absolutePath, cfg)) {
                    NodeRuntimeBridge.sendCommand("start_https", cfg, certGen.certFile.absolutePath, certGen.keyFile.absolutePath)
                    NodeRuntimeBridge.sendCommand("start_dns", cfg)
                }
            }
        }
    }

    private fun startForegroundSafe() {
        val notification = buildNotification()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            )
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
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )
        val stopIntent = PendingIntent.getService(
            this,
            1,
            Intent(this, ElNinoForegroundService::class.java).apply { action = ACTION_STOP_ALL },
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        )

        return NotificationCompat.Builder(this, ElNinoApplication.CHANNEL_HOST_SERVICE)
            .setSmallIcon(android.R.drawable.stat_sys_upload_done)
            .setContentTitle("ElNino Host")
            .setContentText("HTTPS: \${rt.httpsStatus.label} · DNS: \${rt.dnsStatus.label}")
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
        releaseLocks()
        scope.cancel()
        super.onDestroy()
    }

    companion object {
        private const val NOTIFICATION_ID = 1042
        const val ACTION_START_ALL = "com.elnino.host.START_ALL"
        const val ACTION_STOP_ALL = "com.elnino.host.STOP_ALL"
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
    description: 'Embedded Node.js supervisor that loads your UNMODIFIED ElNino Node.js host entry file, injects env vars, and streams real logs/errors back to Kotlin.',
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
    // Reported after IPC connects.
    fileConfig = { _parseError: err.message };
  }
}

let ipcSocket = null;
function sendEvent(obj) {
  if (!ipcSocket || ipcSocket.destroyed) return;
  try {
    ipcSocket.write(JSON.stringify(obj) + '\\n');
  } catch (_) {}
}

function log(level, source, message) {
  sendEvent({ type: 'log', level, source, message: String(message) });
}

function setServiceState(service, status, extra = {}) {
  sendEvent({ type: 'service', service, status, ...extra });
}

// Forward Node stdout/stderr so unmodified ElNino logs appear directly in Android UI.
const origLog = console.log;
const origWarn = console.warn;
const origErr = console.error;
console.log = (...a) => { log('info', 'ElNino', a.map(String).join(' ')); origLog.apply(console, a); };
console.warn = (...a) => { log('warn', 'ElNino', a.map(String).join(' ')); origWarn.apply(console, a); };
console.error = (...a) => { log('error', 'ElNino', a.map(String).join(' ')); origErr.apply(console, a); };

process.on('uncaughtException', (err) => {
  log('error', 'NodeUncaught', err.stack || err.message);
});
process.on('unhandledRejection', (err) => {
  log('error', 'NodeRejection', err && err.stack ? err.stack : String(err));
});

const selfTest = require(path.join(dataDir, 'bridge-selftest.js'));
let userEntryLoaded = false;
let userModule = null;

function resolveEntryPath(cmd) {
  const candidate = fileConfig.entryFile || cmd.entryFile || args.entry || 'server.js';
  return path.join(dataDir, candidate);
}

function applyEnvironment(cmd) {
  const hostKey = fileConfig.hostEnv || 'HOST';
  const httpsKey = fileConfig.httpsPortEnv || 'HTTPS_PORT';
  const httpKey = fileConfig.httpPortEnv || 'HTTP_PORT';
  const dnsKey = fileConfig.dnsPortEnv || 'DNS_PORT';
  const certKey = fileConfig.certPathEnv || 'SSL_CERT_PATH';
  const keyKey = fileConfig.keyPathEnv || 'SSL_KEY_PATH';

  process.env[hostKey] = cmd.host || args.host || '0.0.0.0';
  process.env[httpsKey] = String(cmd.httpsPort || args['https-port'] || 8443);
  process.env[httpKey] = String(cmd.httpPort || args['http-port'] || 8080);
  process.env[dnsKey] = String(cmd.dnsPort || args['dns-port'] || 8053);
  if (cmd.certPath || args.cert) process.env[certKey] = cmd.certPath || args.cert;
  if (cmd.keyPath || args.key) process.env[keyKey] = cmd.keyPath || args.key;
  process.env.ELNINO_DATA_DIR = dataDir;
}

function loadUserEntryIfPresent(cmd) {
  const entryPath = resolveEntryPath(cmd);
  if (!fs.existsSync(entryPath)) {
    return null;
  }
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

  if (cmd.cmd === 'start_https') {
    if (hasUserEntry) {
      try {
        const mod = loadUserEntryIfPresent(cmd);
        if (mod && typeof mod.startHttps === 'function') {
          const bound = await mod.startHttps({
            host: cmd.host,
            port: cmd.httpsPort,
            certPath: cmd.certPath,
            keyPath: cmd.keyPath
          });
          setServiceState('https', 'RUNNING', { bound: bound || \`\${cmd.host}:\${cmd.httpsPort}\` });
        } else {
          // Passthrough host starts its own listener inside require(entryPath).
          setServiceState('https', 'RUNNING', {
            bound: \`passthrough (\${path.basename(entryPath)} · env HTTPS_PORT=\${cmd.httpsPort})\`
          });
          log('info', 'Bridge', 'Passthrough entry loaded. Verify actual bound port in ElNino logs above.');
        }
      } catch (err) {
        log('error', 'HTTPS', err.code ? \`\${err.code}: \${err.message}\` : err.message);
        setServiceState('https', 'ERROR', { error: err.message });
      }
      return;
    }

    // No ElNino files copied yet -> run honest bridge diagnostic server.
    selfTest.startHttps({
      host: cmd.host || '0.0.0.0',
      port: Number(cmd.httpsPort || 8443),
      httpPort: Number(cmd.httpPort || 8080),
      httpFallback: Boolean(cmd.httpFallback),
      certPath: cmd.certPath,
      keyPath: cmd.keyPath,
      onRequest: () => sendEvent({ type: 'counter', kind: 'http' }),
      onLog: log,
      onState: setServiceState
    });
  } else if (cmd.cmd === 'stop_https') {
    if (userModule && typeof userModule.stopHttps === 'function') {
      await userModule.stopHttps();
    } else {
      selfTest.stopHttps(setServiceState, log);
    }
  } else if (cmd.cmd === 'start_dns') {
    if (hasUserEntry) {
      try {
        const mod = loadUserEntryIfPresent(cmd);
        if (mod && typeof mod.startDns === 'function') {
          const bound = await mod.startDns({ host: cmd.host, port: cmd.dnsPort });
          setServiceState('dns', 'RUNNING', { bound: bound || \`\${cmd.host}:\${cmd.dnsPort}\` });
        } else {
          setServiceState('dns', 'RUNNING', {
            bound: \`passthrough (\${path.basename(entryPath)} · env DNS_PORT=\${cmd.dnsPort})\`
          });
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
      onQuery: () => sendEvent({ type: 'counter', kind: 'dns' }),
      onLog: log,
      onState: setServiceState
    });
  } else if (cmd.cmd === 'stop_dns') {
    if (userModule && typeof userModule.stopDns === 'function') {
      await userModule.stopDns();
    } else {
      selfTest.stopDns(setServiceState, log);
    }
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
      log('warn', 'Bridge', 'No existing ElNino entry file found at ' + entryPath + '. Using bridge self-test mode until you copy your ElNino Node.js files.');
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
      try {
        handleCommand(JSON.parse(line));
      } catch (err) {
        log('error', 'IPC', 'Invalid JSON command: ' + err.message);
      }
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
    description: 'Honest embedded runtime check used ONLY until the user copies their existing ElNino Node.js files. Clearly states it is NOT ElNino.',
    content: `'use strict';

const dgram = require('dgram');
const fs = require('fs');
const http = require('http');
const https = require('https');

let httpsServer = null;
let httpServer = null;
let dnsSocket = null;

function diagnosticHtml(host, port) {
  return \`<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>ElNino Host Bridge Check</title></head>
<body style="font-family:system-ui;background:#090b0e;color:#e8ecf2;padding:2rem">
  <h1>ElNino Host Bridge Active (Self-Test Only)</h1>
  <p>Embedded Node.js \${process.version} (\${process.arch}) is serving over \${host}:\${port}.</p>
  <p>This is a diagnostic placeholder because no existing ElNino Node.js files were found in <code>assets/elnino-host/</code>.</p>
  <p>Copy your unmodified ElNino host files and rebuild the APK to serve ElNino directly.</p>
</body>
</html>\`;
}

function startHttps({ host, port, httpPort, httpFallback, certPath, keyPath, onRequest, onLog, onState }) {
  try {
    if (httpsServer) {
      httpsServer.close();
      httpsServer = null;
    }
    const options = {
      key: fs.readFileSync(keyPath),
      cert: fs.readFileSync(certPath)
    };
    httpsServer = https.createServer(options, (req, res) => {
      onRequest();
      onLog('info', 'HTTPS-Test', \`\${req.socket.remoteAddress} \${req.method} \${req.url}\`);
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(diagnosticHtml(host, port));
    });
    httpsServer.on('error', (err) => {
      const msg = \`\${err.code || 'ERROR'}: \${err.message}\`;
      onLog('error', 'HTTPS-Test', msg);
      onState('https', 'ERROR', { error: msg });
    });
    httpsServer.listen(port, host, () => {
      const bound = \`\${host}:\${port} (self-test)\`;
      onLog('info', 'HTTPS-Test', 'Listening on https://' + bound);
      onState('https', 'RUNNING', { bound });
    });

    if (httpFallback) {
      if (httpServer) httpServer.close();
      httpServer = http.createServer((req, res) => {
        onRequest();
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        res.end(diagnosticHtml(host, httpPort));
      });
      httpServer.on('error', (err) => onLog('error', 'HTTP-Test', \`\${err.code}: \${err.message}\`));
      httpServer.listen(httpPort, host, () => onLog('info', 'HTTP-Test', \`Listening on http://\${host}:\${httpPort}\`));
    }
  } catch (err) {
    onLog('error', 'HTTPS-Test', err.message);
    onState('https', 'ERROR', { error: err.message });
  }
}

function stopHttps(onState, onLog) {
  if (httpsServer) { httpsServer.close(); httpsServer = null; }
  if (httpServer) { httpServer.close(); httpServer = null; }
  onLog('info', 'HTTPS-Test', 'Stopped.');
  onState('https', 'STOPPED');
}

function startDns({ host, port, onQuery, onLog, onState }) {
  try {
    if (dnsSocket) { dnsSocket.close(); dnsSocket = null; }
    dnsSocket = dgram.createSocket('udp4');
    dnsSocket.on('error', (err) => {
      const msg = \`\${err.code || 'ERROR'}: \${err.message}\`;
      onLog('error', 'DNS-Test', msg);
      onState('dns', 'ERROR', { error: msg });
    });
    dnsSocket.on('message', (msg, rinfo) => {
      onQuery();
      onLog('info', 'DNS-Test', \`Received \${msg.length}B UDP packet from \${rinfo.address}:\${rinfo.port} (self-test mode does not craft spoofed DNS replies)\`);
      // Intentionally sends SERVFAIL in self-test mode so we never mimic or replace real ElNino DNS logic.
      if (msg.length >= 12) {
        const resp = Buffer.from(msg);
        resp[2] = (msg[2] | 0x80) & 0xff; // QR=1
        resp[3] = 0x82; // RA=1, RCODE=2 (SERVFAIL)
        dnsSocket.send(resp, rinfo.port, rinfo.address);
      }
    });
    dnsSocket.bind(port, host, () => {
      const bound = \`\${host}:\${port} (UDP self-test)\`;
      onLog('info', 'DNS-Test', 'Bound UDP socket on ' + bound);
      onState('dns', 'RUNNING', { bound });
    });
  } catch (err) {
    onLog('error', 'DNS-Test', err.message);
    onState('dns', 'ERROR', { error: err.message });
  }
}

function stopDns(onState, onLog) {
  if (dnsSocket) { dnsSocket.close(); dnsSocket = null; }
  onLog('info', 'DNS-Test', 'Stopped.');
  onState('dns', 'STOPPED');
}

module.exports = { startHttps, stopHttps, startDns, stopDns };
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

Optional: add elnino.config.json next to your entry file to map environment variable names:
{
  "entryFile": "server.js",
  "hostEnv": "HOST",
  "httpsPortEnv": "HTTPS_PORT",
  "httpPortEnv": "HTTP_PORT",
  "dnsPortEnv": "DNS_PORT",
  "certPathEnv": "SSL_CERT_PATH",
  "keyPathEnv": "SSL_KEY_PATH"
}
`,
  },
];
