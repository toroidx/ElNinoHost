package com.elnino.host.core

import com.elnino.host.model.DnsDiagnosticsReport
import com.elnino.host.model.DnsProbeResult
import com.elnino.host.model.NetworkSnapshot
import java.io.ByteArrayOutputStream
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.InetAddress
import java.nio.ByteBuffer
import kotlin.random.Random

object DnsDiagnosticsEngine {

    fun runDiagnostics(
        bindHost: String,
        customDnsPort: Int,
        network: NetworkSnapshot,
        testDomain: String = "manuals.playstation.net"
    ): DnsDiagnosticsReport {
        val p53 = PortProbe.probeUdp(bindHost, 53)
        val pCustom = PortProbe.probeUdp(bindHost, customDnsPort)

        val probes = mutableListOf<DnsProbeResult>()
        val targetIp = network.primaryIp ?: "127.0.0.1"

        probes.add(sendRawDnsQuery("Hotspot dnsmasq (system :53)", targetIp, 53, testDomain))
        probes.add(sendRawDnsQuery("App DNS socket (:$customDnsPort)", "127.0.0.1", customDnsPort, testDomain))

        val sysDns = network.systemDnsServers.firstOrNull()
        if (!sysDns.isNullOrBlank() && sysDns != targetIp) {
            probes.add(sendRawDnsQuery("System LinkProperties DNS", sysDns, 53, testDomain))
        }

        val summary = buildString {
            append(if (!p53.bindable) "Port 53 blocked (${p53.errnoName ?: "EACCES"}). " else "Port 53 bindable. ")
            append(if (pCustom.bindable) "UDP :$customDnsPort is bindable." else "UDP :$customDnsPort unavailable (${pCustom.errnoName ?: "BUSY"}).")
        }

        return DnsDiagnosticsReport(
            port53UdpBindable = p53.bindable,
            port53Error = if (p53.bindable) null else "${p53.errnoName}: ${p53.message}",
            customPortBindable = pCustom.bindable,
            customPort = customDnsPort,
            customPortError = if (pCustom.bindable) null else "${pCustom.errnoName}: ${pCustom.message}",
            probes = probes,
            systemDnsServers = network.systemDnsServers,
            summary = summary,
            testedAtMs = System.currentTimeMillis()
        )
    }

    private fun sendRawDnsQuery(label: String, serverIp: String, port: Int, domain: String, timeoutMs: Int = 1800): DnsProbeResult {
        val startNs = System.nanoTime()
        return try {
            val packetBytes = encodeAQuery(domain)
            val txId = ((packetBytes[0].toInt() and 0xFF) shl 8) or (packetBytes[1].toInt() and 0xFF)
            DatagramSocket().use { socket ->
                socket.soTimeout = timeoutMs
                socket.send(DatagramPacket(packetBytes, packetBytes.size, InetAddress.getByName(serverIp), port))
                val recvBuf = ByteArray(1024)
                val recvPacket = DatagramPacket(recvBuf, recvBuf.size)
                socket.receive(recvPacket)
                val elapsedMs = (System.nanoTime() - startNs) / 1_000_000L
                val (rcodeName, ips) = parseDnsResponse(recvBuf, recvPacket.length, txId)
                DnsProbeResult(label, serverIp, port, domain, true, rcodeName, ips, elapsedMs, null)
            }
        } catch (e: Exception) {
            val elapsedMs = (System.nanoTime() - startNs) / 1_000_000L
            DnsProbeResult(label, serverIp, port, domain, false, null, emptyList(), elapsedMs, "${e.javaClass.simpleName}: ${e.message}")
        }
    }

    private fun encodeAQuery(domain: String): ByteArray {
        val out = ByteArrayOutputStream()
        val id = Random.nextInt(1, 65535)
        out.write((id shr 8) and 0xFF)
        out.write(id and 0xFF)
        out.write(byteArrayOf(0x01, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00))
        for (label in domain.trim('.').split('.')) {
            val bytes = label.toByteArray(Charsets.US_ASCII)
            out.write(bytes.size)
            out.write(bytes)
        }
        out.write(0x00)
        out.write(byteArrayOf(0x00, 0x01, 0x00, 0x01))
        return out.toByteArray()
    }

    private fun parseDnsResponse(data: ByteArray, length: Int, expectedTxId: Int): Pair<String, List<String>> {
        if (length < 12) return "TRUNCATED" to emptyList()
        val buf = ByteBuffer.wrap(data, 0, length)
        val rxId = buf.short.toInt() and 0xFFFF
        val flags = buf.short.toInt() and 0xFFFF
        val qdCount = buf.short.toInt() and 0xFFFF
        val anCount = buf.short.toInt() and 0xFFFF
        buf.short; buf.short
        if (rxId != expectedTxId) return "TXID_MISMATCH" to emptyList()
        val rcode = when (flags and 0x0F) {
            0 -> "NOERROR"; 1 -> "FORMERR"; 2 -> "SERVFAIL"; 3 -> "NXDOMAIN"; 5 -> "REFUSED"
            else -> "RCODE_${flags and 0x0F}"
        }
        var offset = 12
        repeat(qdCount) { offset = skipDnsName(data, offset, length) + 4 }
        val ips = mutableListOf<String>()
        repeat(anCount) {
            if (offset >= length) return rcode to ips
            offset = skipDnsName(data, offset, length)
            if (offset + 10 > length) return rcode to ips
            val type = ((data[offset].toInt() and 0xFF) shl 8) or (data[offset + 1].toInt() and 0xFF)
            val rdLength = ((data[offset + 8].toInt() and 0xFF) shl 8) or (data[offset + 9].toInt() and 0xFF)
            offset += 10
            if (type == 1 && rdLength == 4 && offset + 4 <= length) {
                ips.add((0..3).joinToString(".") { i -> (data[offset + i].toInt() and 0xFF).toString() })
            }
            offset += rdLength
        }
        return rcode to ips
    }

    private fun skipDnsName(data: ByteArray, start: Int, length: Int): Int {
        var idx = start
        while (idx < length) {
            val len = data[idx].toInt() and 0xFF
            if (len == 0) return idx + 1
            if ((len and 0xC0) == 0xC0) return idx + 2
            idx += 1 + len
        }
        return length
    }
}
