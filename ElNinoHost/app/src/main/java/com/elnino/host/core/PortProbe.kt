package com.elnino.host.core

import android.system.ErrnoException
import android.system.OsConstants
import com.elnino.host.model.PortProbeResult
import java.net.DatagramSocket
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket

object PortProbe {

    fun probeDefaultMatrix(bindHost: String, httpPort: Int, httpsPort: Int, dnsPort: Int): List<PortProbeResult> {
        val candidates = listOf(
            "TCP" to 80, "TCP" to 443, "TCP" to 53, "UDP" to 53,
            "TCP" to httpPort, "TCP" to httpsPort, "UDP" to dnsPort
        ).distinct()
        return candidates.map { (proto, port) ->
            if (proto == "TCP") probeTcp(bindHost, port) else probeUdp(bindHost, port)
        }
    }

    fun probeTcp(host: String, port: Int): PortProbeResult {
        val privileged = port < 1024
        var socket: ServerSocket? = null
        return try {
            socket = ServerSocket().apply {
                reuseAddress = true
                bind(InetSocketAddress(InetAddress.getByName(host), port))
            }
            PortProbeResult("TCP", port, privileged, true, null, "Bind succeeded on $host:$port")
        } catch (e: Exception) {
            PortProbeResult("TCP", port, privileged, false, extractErrnoName(e), e.message ?: "TCP bind failed")
        } finally {
            try { socket?.close() } catch (_: Exception) {}
        }
    }

    fun probeUdp(host: String, port: Int): PortProbeResult {
        val privileged = port < 1024
        var socket: DatagramSocket? = null
        return try {
            socket = DatagramSocket(null).apply {
                reuseAddress = true
                bind(InetSocketAddress(InetAddress.getByName(host), port))
            }
            PortProbeResult("UDP", port, privileged, true, null, "Bind succeeded on $host:$port")
        } catch (e: Exception) {
            PortProbeResult("UDP", port, privileged, false, extractErrnoName(e), e.message ?: "UDP bind failed")
        } finally {
            try { socket?.close() } catch (_: Exception) {}
        }
    }

    private fun extractErrnoName(t: Throwable): String? {
        var cur: Throwable? = t
        while (cur != null) {
            if (cur is ErrnoException) return OsConstants.errnoName(cur.errno)
            cur = cur.cause
        }
        val msg = t.message.orEmpty()
        return when {
            msg.contains("EACCES", ignoreCase = true) || msg.contains("Permission denied", ignoreCase = true) -> "EACCES"
            msg.contains("EADDRINUSE", ignoreCase = true) || msg.contains("already in use", ignoreCase = true) -> "EADDRINUSE"
            else -> t.javaClass.simpleName
        }
    }
}
