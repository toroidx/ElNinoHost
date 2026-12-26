package com.elnino.host.core

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.ConnectivityManager
import android.net.Network
import android.os.Build
import com.elnino.host.data.LogStore
import com.elnino.host.model.HotspotLifecycleState
import com.elnino.host.model.NetworkSnapshot
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

class HotspotMonitor(private val context: Context) {

    private var lastLifecycle: HotspotLifecycleState = HotspotLifecycleState.UNKNOWN
    private var lastChangeMs: Long? = null
    private var registered = false

    private val _snapshot = MutableStateFlow(NetworkInterfaceDetector.scan(context))
    val snapshot: StateFlow<NetworkSnapshot> = _snapshot.asStateFlow()

    private val connectivityManager =
        context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager

    private val networkCallback = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) = refresh("Network available")
        override fun onLost(network: Network) = refresh("Network lost")
    }

    private val apStateReceiver = object : BroadcastReceiver() {
        override fun onReceive(ctx: Context?, intent: Intent?) {
            if (intent?.action != ACTION_WIFI_AP_STATE_CHANGED) return
            val rawState = intent.getIntExtra(EXTRA_WIFI_AP_STATE, -1)
            val mapped = when (rawState) {
                10 -> HotspotLifecycleState.DISABLING
                11 -> HotspotLifecycleState.DISABLED
                12 -> HotspotLifecycleState.ENABLING
                13 -> HotspotLifecycleState.ENABLED
                14 -> HotspotLifecycleState.FAILED
                else -> HotspotLifecycleState.UNKNOWN
            }
            if (mapped != lastLifecycle) {
                lastLifecycle = mapped
                lastChangeMs = System.currentTimeMillis()
                LogStore.info("Hotspot", "State changed -> ${mapped.label} (raw=$rawState)")
            }
            refresh()
        }
    }

    fun start() {
        if (registered) return
        val filter = IntentFilter(ACTION_WIFI_AP_STATE_CHANGED)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            context.registerReceiver(apStateReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            context.registerReceiver(apStateReceiver, filter)
        }
        runCatching { connectivityManager.registerDefaultNetworkCallback(networkCallback) }
        registered = true
        refresh("Monitor started")
    }

    fun stop() {
        if (!registered) return
        runCatching { context.unregisterReceiver(apStateReceiver) }
        runCatching { connectivityManager.unregisterNetworkCallback(networkCallback) }
        registered = false
    }

    fun refresh(reason: String? = null) {
        val prevIp = _snapshot.value.primaryIp
        val prevActive = _snapshot.value.hotspotActive
        val next = NetworkInterfaceDetector.scan(context, lastLifecycle, lastChangeMs)
        _snapshot.value = next

        if (next.hotspotActive != prevActive) {
            lastChangeMs = System.currentTimeMillis()
            LogStore.info(
                "Hotspot",
                if (next.hotspotActive) "Hotspot interface detected: ${next.primaryInterface} (${next.primaryIp})"
                else "Hotspot interface stopped."
            )
        } else if (next.primaryIp != prevIp && next.primaryIp != null) {
            LogStore.info("Network", "Primary IP updated: ${next.primaryIp} (${next.primaryInterface})")
        } else if (reason != null) {
            LogStore.debug("Network", "$reason -> primary=${next.primaryIp ?: "none"}")
        }
    }

    companion object {
        private const val ACTION_WIFI_AP_STATE_CHANGED = "android.net.wifi.WIFI_AP_STATE_CHANGED"
        private const val EXTRA_WIFI_AP_STATE = "wifi_state"
    }
}
