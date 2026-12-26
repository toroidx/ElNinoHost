package com.elnino.host.core

import android.annotation.SuppressLint
import android.content.Context
import android.net.wifi.SoftApConfiguration
import android.net.wifi.WifiManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import com.elnino.host.data.LogStore
import com.elnino.host.model.LocalHotspotState
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

class LocalHotspotController(private val context: Context) {

    private val wifiManager = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
    private var reservation: WifiManager.LocalOnlyHotspotReservation? = null
    private val _state = MutableStateFlow(LocalHotspotState())
    val state: StateFlow<LocalHotspotState> = _state.asStateFlow()

    @SuppressLint("MissingPermission")
    fun start() {
        try {
            wifiManager.startLocalOnlyHotspot(
                object : WifiManager.LocalOnlyHotspotCallback() {
                    override fun onStarted(res: WifiManager.LocalOnlyHotspotReservation) {
                        reservation = res
                        val (ssid, pass) = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                            val cfg: SoftApConfiguration = res.softApConfiguration
                            cfg.ssid to cfg.passphrase
                        } else {
                            @Suppress("DEPRECATION")
                            val cfg = res.wifiConfiguration
                            cfg?.SSID to cfg?.preSharedKey
                        }
                        _state.value = LocalHotspotState(true, ssid, pass, null)
                        LogStore.info("Hotspot", "LocalOnlyHotspot started: SSID=$ssid")
                    }

                    override fun onStopped() {
                        reservation = null
                        _state.value = LocalHotspotState(false)
                        LogStore.info("Hotspot", "LocalOnlyHotspot stopped.")
                    }

                    override fun onFailed(reason: Int) {
                        reservation = null
                        val label = when (reason) {
                            ERROR_NO_CHANNEL -> "ERROR_NO_CHANNEL"
                            ERROR_GENERIC -> "ERROR_GENERIC"
                            ERROR_INCOMPATIBLE_MODE -> "ERROR_INCOMPATIBLE_MODE"
                            ERROR_TETHERING_DISALLOWED -> "ERROR_TETHERING_DISALLOWED"
                            else -> "CODE_$reason"
                        }
                        _state.value = LocalHotspotState(false, error = label)
                        LogStore.error("Hotspot", "LocalOnlyHotspot failed: $label")
                    }
                },
                Handler(Looper.getMainLooper())
            )
        } catch (se: SecurityException) {
            _state.value = LocalHotspotState(false, error = "Missing Wi-Fi/Location permission")
            LogStore.error("Hotspot", "SecurityException: ${se.message}")
        }
    }

    fun stop() {
        try { reservation?.close() } catch (_: Exception) {}
        reservation = null
        _state.value = LocalHotspotState(false)
    }
}
