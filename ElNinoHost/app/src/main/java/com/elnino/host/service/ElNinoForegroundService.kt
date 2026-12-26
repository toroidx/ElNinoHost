package com.elnino.host.service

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
            ServiceStateHolder.updateRuntime {
                it.copy(
                    httpsStatus = if (it.httpsStatus == ServiceStatus.RUNNING || it.httpsStatus == ServiceStatus.STARTING) ServiceStatus.STOPPING else it.httpsStatus,
                    dnsStatus = if (it.dnsStatus == ServiceStatus.RUNNING || it.dnsStatus == ServiceStatus.STARTING) ServiceStatus.STOPPING else it.dnsStatus
                )
            }
            NodeRuntimeBridge.sendCommand("stop_all")
            delay(300L)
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

        // Never silently run self-test or start with incomplete offline assets in Original ElNino mode.
        val isStartAction = action == ACTION_START_HTTP || action == ACTION_START_HTTPS || action == ACTION_START_DNS || action == ACTION_START_ALL
        if (isStartAction && cfg.hostMode == HostMode.ELNINO && (!bundle.entryFileFound || bundle.missingRequiredFiles.isNotEmpty())) {
            val err = if (!bundle.entryFileFound) {
                bundle.entryValidationError ?: "Original ElNino entry file missing."
            } else {
                "Missing required offline ElNino files: ${bundle.missingRequiredFiles.joinToString(", ")}"
            }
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
        val bundledPem = java.io.File(bundle.extractedDirPath, "certs/localhost.pem")
        val certGen = TlsCertGenerator(applicationContext)
        val hasBundledPem = bundledPem.exists() && bundledPem.length() > 0L
        if (!hasBundledPem && (!certGen.status().exists || (cfg.autoRegenerateCertOnIpChange && certGen.needsRegenerationForIp(currentIp)))) {
            certGen.generate(currentIp)
            LogStore.info("TLS", "Bundled certs/localhost.pem missing; generated fallback cert (SAN IP=${currentIp ?: "none"})")
        } else if (hasBundledPem && !currentIp.isNullOrBlank() && currentIp != "192.168.137.1") {
            LogStore.warn("TLS", "Using bundled certs/localhost.pem (SAN IP is 192.168.137.1, *.playstation.net; does not include $currentIp).")
        }

        val advertiseIp = currentIp?.takeIf { it.isNotBlank() && it != "127.0.0.1" }

        when (action) {
            ACTION_START_HTTP -> {
                ServiceStateHolder.updateRuntime { it.copy(httpStatus = ServiceStatus.STARTING, httpError = null, activeMode = cfg.hostMode) }
                if (NodeRuntimeBridge.ensureRuntimeStarted(bundle.extractedDirPath, certGen.certFile.absolutePath, certGen.keyFile.absolutePath, cfg)) {
                    NodeRuntimeBridge.sendCommand("start_http", cfg, advertiseIp = advertiseIp)
                }
            }
            ACTION_STOP_HTTP -> {
                ServiceStateHolder.updateRuntime { it.copy(httpStatus = ServiceStatus.STOPPING) }
                NodeRuntimeBridge.sendCommand("stop_http")
            }
            ACTION_START_HTTPS -> {
                ServiceStateHolder.updateRuntime { it.copy(httpsStatus = ServiceStatus.STARTING, httpsError = null, activeMode = cfg.hostMode) }
                if (NodeRuntimeBridge.ensureRuntimeStarted(bundle.extractedDirPath, certGen.certFile.absolutePath, certGen.keyFile.absolutePath, cfg)) {
                    NodeRuntimeBridge.sendCommand("start_https", cfg, certGen.certFile.absolutePath, certGen.keyFile.absolutePath, advertiseIp)
                }
            }
            ACTION_STOP_HTTPS -> {
                ServiceStateHolder.updateRuntime { it.copy(httpsStatus = ServiceStatus.STOPPING) }
                NodeRuntimeBridge.sendCommand("stop_https")
            }
            ACTION_START_DNS -> {
                ServiceStateHolder.updateRuntime { it.copy(dnsStatus = ServiceStatus.STARTING, dnsError = null, activeMode = cfg.hostMode) }
                if (NodeRuntimeBridge.ensureRuntimeStarted(bundle.extractedDirPath, certGen.certFile.absolutePath, certGen.keyFile.absolutePath, cfg)) {
                    NodeRuntimeBridge.sendCommand("start_dns", cfg, advertiseIp = advertiseIp)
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
                        httpError = null, httpsError = null, dnsError = null, lastError = null
                    )
                }
                if (NodeRuntimeBridge.ensureRuntimeStarted(bundle.extractedDirPath, certGen.certFile.absolutePath, certGen.keyFile.absolutePath, cfg)) {
                    NodeRuntimeBridge.sendCommand("start_all", cfg, certGen.certFile.absolutePath, certGen.keyFile.absolutePath, advertiseIp)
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
            .setContentTitle("ElNino Host$modeTag")
            .setContentText("HTTP: ${rt.httpStatus.label} · HTTPS: ${rt.httpsStatus.label} · DNS: ${rt.dnsStatus.label}")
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
