package com.elnino.host.runtime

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
            LogStore.error("JNI", "Failed loading libelnino-node-bridge.so: ${t.message}")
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
            val msg = "Stub build: libnode.so is not linked (ABI=${ServiceStateHolder.runtime.value.nativeAbi}). Rebuild without -Pelnino.allowStubBuild=true after adding arm64-v8a/libnode.so."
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

            val bridgeScript = "$dataDirPath/android-bridge.js"
            val args = arrayOf(
                "node",
                bridgeScript,
                "--ipc-port=$ipcPort",
                "--data-dir=$dataDirPath",
                "--mode=${if (config.hostMode == HostMode.SELF_TEST) "selftest" else "elnino"}",
                "--entry=${config.entryFile}",
                "--host=${config.bindHost}",
                "--http-port=${config.httpPort}",
                "--https-port=${config.httpsPort}",
                "--dns-port=${config.dnsPort}",
                "--cert=$certPath",
                "--key=$keyPath"
            )

            Thread({
                LogStore.info("Node", "Starting embedded Node.js (${config.hostMode.label}) -> $bridgeScript")
                val exitCode = startNodeWithArguments(args)
                LogStore.warn("Node", "Embedded Node.js terminated with exit code $exitCode")

                synchronized(lock) {
                    closeClientLocked()
                    pendingCommands.clear()
                }
                ServiceStateHolder.invalidateActiveServices(
                    "Node.js exited (code $exitCode). Restart app process to boot a fresh V8 isolate."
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

    fun sendCommand(
        action: String,
        config: HostConfig? = null,
        certPath: String? = null,
        keyPath: String? = null,
        advertiseIp: String? = null
    ) {
        val state = ServiceStateHolder.runtime.value.nodeLifecycle
        if (state == NodeLifecycleState.EXITED_RESTART_REQUIRED || state == NodeLifecycleState.MISSING_LIBNODE) {
            LogStore.warn("IPC", "Dropped '$action' because Node runtime state is ${state.label}.")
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
                put("upstreamDns", config.upstreamDns)
                put("entryFile", config.entryFile)
            }
            if (!advertiseIp.isNullOrBlank()) put("advertiseIp", advertiseIp)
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
                LogStore.debug("IPC", "Queued '$action' awaiting IPC ready.")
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
                writer.write("\n")
                writer.flush()
            }
        } catch (e: Exception) {
            LogStore.error("IPC", "Write failed for '$label': ${e.message}")
            handleIpcDisconnected("IPC write failed: ${e.message}")
        }
    }

    private fun startIpcServerLocked(): Boolean {
        if (ipcServer != null && ipcServer?.isClosed == false) return true
        return try {
            val server = ServerSocket(0, 1, InetAddress.getByName("127.0.0.1"))
            ipcServer = server
            ipcPort = server.localPort
            LogStore.info("IPC", "Control socket listening on 127.0.0.1:$ipcPort")
            launchAcceptLoop(server)
            true
        } catch (e: Exception) {
            val msg = "Failed binding loopback IPC socket: ${e.message}"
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
                        LogStore.error("IPC", "Control channel error: ${e.message}")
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
                            nodeVersion = "$ver ($arch)",
                            activeMode = mode,
                            lastError = null
                        )
                    }
                    LogStore.info("Node", "IPC ready (Node $ver, arch=$arch, mode=${mode.label})")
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
