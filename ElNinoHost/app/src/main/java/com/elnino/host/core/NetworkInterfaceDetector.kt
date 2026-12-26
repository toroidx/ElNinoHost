package com.elnino.host.core

import android.content.Context
import android.net.ConnectivityManager
import com.elnino.host.model.HotspotLifecycleState
import com.elnino.host.model.NetworkAddressInfo
import com.elnino.host.model.NetworkSnapshot
import java.net.Inet4Address
import java.net.NetworkInterface
import java.util.Collections

object NetworkInterfaceDetector {

    private val hotspotPrefixes = listOf(
        "ap", "swlan", "softap", "wlan1", "wlan2", "rndis", "tether"
    )

    fun scan(
        context: Context? = null,
        lifecycleHint: HotspotLifecycleState = HotspotLifecycleState.UNKNOWN,
        lastChangeMs: Long? = null
    ): NetworkSnapshot {
        val found = mutableListOf<NetworkAddressInfo>()
        try {
            val interfaces = Collections.list(NetworkInterface.getNetworkInterfaces())
            for (nif in interfaces) {
                if (!nif.isUp) continue
                val name = nif.name.lowercase()
                val mtu = runCatching { nif.mtu }.getOrDefault(0)
                val multicast = runCatching { nif.supportsMulticast() }.getOrDefault(false)
                for (ifaceAddr in nif.interfaceAddresses) {
                    val addr = ifaceAddr.address
                    if (addr is Inet4Address) {
                        val ip = addr.hostAddress ?: continue
                        val likelyHotspot = hotspotPrefixes.any { name.startsWith(it) } ||
                            ip.startsWith("192.168.43.") || ip.startsWith("192.168.137.")
                        found.add(
                            NetworkAddressInfo(
                                interfaceName = nif.name,
                                ipAddress = ip,
                                isHotspotLikely = likelyHotspot,
                                isLoopback = addr.isLoopbackAddress,
                                prefixLength = ifaceAddr.networkPrefixLength.toInt(),
                                mtu = mtu,
                                supportsMulticast = multicast,
                                broadcastAddress = ifaceAddr.broadcast?.hostAddress
                            )
                        )
                    }
                }
            }
        } catch (_: Exception) {
            return NetworkSnapshot(null, null, false, lifecycleHint, lastChangeMs, emptyList(), emptyList(), System.currentTimeMillis())
        }

        val systemDns = if (context != null) readSystemDnsServers(context) else emptyList()
        val hotspot = found.firstOrNull { it.isHotspotLikely && !it.isLoopback }
        val lan = found.firstOrNull {
            !it.isLoopback && (it.interfaceName.startsWith("wlan") || it.interfaceName.startsWith("eth"))
        }
        val chosen = hotspot ?: lan ?: found.firstOrNull { !it.isLoopback }
        val resolvedLifecycle = when {
            hotspot != null -> HotspotLifecycleState.ENABLED
            lifecycleHint != HotspotLifecycleState.UNKNOWN -> lifecycleHint
            else -> HotspotLifecycleState.DISABLED
        }

        return NetworkSnapshot(
            primaryIp = chosen?.ipAddress,
            primaryInterface = chosen?.interfaceName,
            hotspotActive = hotspot != null || resolvedLifecycle == HotspotLifecycleState.ENABLED,
            hotspotLifecycle = resolvedLifecycle,
            lastLifecycleChangeMs = lastChangeMs,
            systemDnsServers = systemDns,
            addresses = found.sortedWith(
                compareByDescending<NetworkAddressInfo> { it.isHotspotLikely }
                    .thenBy { it.isLoopback }
                    .thenBy { it.interfaceName }
            ),
            updatedAtMs = System.currentTimeMillis()
        )
    }

    private fun readSystemDnsServers(context: Context): List<String> {
        return try {
            val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
            val network = cm.activeNetwork ?: return emptyList()
            val props = cm.getLinkProperties(network) ?: return emptyList()
            props.dnsServers.mapNotNull { it.hostAddress }.distinct()
        } catch (_: Exception) {
            emptyList()
        }
    }
}
