package com.elnino.host.core

import android.annotation.SuppressLint
import com.elnino.host.model.ConnectivityCheckResult
import com.elnino.host.model.HostConfig
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.security.SecureRandom
import java.security.cert.X509Certificate
import javax.net.ssl.HostnameVerifier
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLContext
import javax.net.ssl.TrustManager
import javax.net.ssl.X509TrustManager

object ConnectivityTester {

    fun runSelfChecks(config: HostConfig, interfaceIp: String?): List<ConnectivityCheckResult> {
        val results = mutableListOf<ConnectivityCheckResult>()

        // Tier 1: Local Loopback
        results.add(probeHttpConnectProxy("Tier 1 · Loopback", "127.0.0.1", config.httpPort))
        results.add(probeHttps("Tier 1 · Loopback", "https://127.0.0.1:${config.httpsPort}/"))

        // Tier 2: Phone Hotspot / LAN Interface IP
        if (!interfaceIp.isNullOrBlank() && interfaceIp != "127.0.0.1") {
            results.add(probeHttpConnectProxy("Tier 2 · Interface IP", interfaceIp, config.httpPort))
            results.add(probeHttps("Tier 2 · Interface IP", "https://$interfaceIp:${config.httpsPort}/"))
        } else {
            results.add(
                ConnectivityCheckResult(
                    tierLabel = "Tier 2 · Interface IP",
                    protocol = "HTTP-PROXY/HTTPS",
                    url = "No active hotspot/LAN IP",
                    reachable = false,
                    httpCode = null,
                    responseMode = null,
                    isSelfTest = false,
                    tlsInfo = null,
                    latencyMs = 0L,
                    detail = "Enable Personal Hotspot or Wi-Fi to test interface reachability."
                )
            )
        }
        return results
    }

    private fun probeHttpConnectProxy(tier: String, host: String, port: Int): ConnectivityCheckResult {
        val urlStr = "http://$host:$port (CONNECT manuals.playstation.net:443)"
        val startNs = System.nanoTime()
        return try {
            java.net.Socket().use { socket ->
                socket.connect(java.net.InetSocketAddress(host, port), 2000)
                socket.soTimeout = 2500
                val req = "CONNECT manuals.playstation.net:443 HTTP/1.1\r\nHost: manuals.playstation.net:443\r\n\r\n"
                socket.getOutputStream().write(req.toByteArray(Charsets.US_ASCII))
                socket.getOutputStream().flush()
                val statusLine = BufferedReader(InputStreamReader(socket.getInputStream(), Charsets.US_ASCII)).readLine().orEmpty()
                val latency = (System.nanoTime() - startNs) / 1_000_000L
                val code = Regex("HTTP/\\d\\.\\d\\s+(\\d{3})").find(statusLine)?.groupValues?.get(1)?.toIntOrNull()
                val ok = code == 200
                ConnectivityCheckResult(
                    tierLabel = tier,
                    protocol = "HTTP-PROXY",
                    url = urlStr,
                    reachable = ok,
                    httpCode = code,
                    responseMode = "http-connect-proxy",
                    isSelfTest = false,
                    tlsInfo = null,
                    latencyMs = latency,
                    detail = if (ok) "CONNECT 200 tunnel established in ${latency}ms" else "Unexpected proxy response: ${statusLine.ifBlank { "empty" }}"
                )
            }
        } catch (e: Exception) {
            val latency = (System.nanoTime() - startNs) / 1_000_000L
            ConnectivityCheckResult(tier, "HTTP-PROXY", urlStr, false, null, null, false, null, latency, "${e.javaClass.simpleName}: ${e.message}")
        }
    }

    private fun probeHttps(tier: String, urlStr: String): ConnectivityCheckResult {
        val startNs = System.nanoTime()
        return try {
            val ctx = buildLocalDiagnosticSslContext()
            val conn = (URL(urlStr).openConnection() as HttpsURLConnection).apply {
                sslSocketFactory = ctx.socketFactory
                hostnameVerifier = HostnameVerifier { _, _ -> true }
                connectTimeout = 2500
                readTimeout = 2500
                requestMethod = "GET"
                instanceFollowRedirects = false
            }
            val code = conn.responseCode
            val cipher = conn.cipherSuite
            val body = readBodySafe(conn)
            val latency = (System.nanoTime() - startNs) / 1_000_000L
            conn.disconnect()
            val mode = extractMode(body)
            val isSelf = mode == "bridge-selftest"
            ConnectivityCheckResult(
                tierLabel = tier,
                protocol = "HTTPS",
                url = urlStr,
                reachable = code in 100..599,
                httpCode = code,
                responseMode = mode,
                isSelfTest = isSelf,
                tlsInfo = "Self-signed OK (diag) · $cipher",
                latencyMs = latency,
                detail = buildDetail("HTTPS", code, latency, isSelf)
            )
        } catch (e: Exception) {
            val latency = (System.nanoTime() - startNs) / 1_000_000L
            ConnectivityCheckResult(tier, "HTTPS", urlStr, false, null, null, false, null, latency, "${e.javaClass.simpleName}: ${e.message}")
        }
    }

    private fun buildDetail(proto: String, code: Int, latencyMs: Long, isSelfTest: Boolean): String {
        val suffix = if (isSelfTest) " · SELF-TEST (not ElNino)" else ""
        return "$proto $code in ${latencyMs}ms$suffix"
    }

    private fun readBodySafe(conn: HttpURLConnection): String {
        return try {
            val stream = if (conn.responseCode in 200..399) conn.inputStream else conn.errorStream
            if (stream == null) return ""
            BufferedReader(InputStreamReader(stream, Charsets.UTF_8)).use { it.readText().take(2048) }
        } catch (_: Exception) {
            ""
        }
    }

    private fun extractMode(body: String): String? {
        if (!body.trimStart().startsWith("{")) return null
        return runCatching { JSONObject(body).optString("mode").ifBlank { null } }.getOrNull()
    }

    @SuppressLint("CustomX509TrustManager")
    private fun buildLocalDiagnosticSslContext(): SSLContext {
        val trustAll = arrayOf<TrustManager>(
            object : X509TrustManager {
                @SuppressLint("TrustAllX509TrustManager")
                override fun checkClientTrusted(chain: Array<X509Certificate>, authType: String) {}
                @SuppressLint("TrustAllX509TrustManager")
                override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String) {}
                override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()
            }
        )
        return SSLContext.getInstance("TLS").apply { init(null, trustAll, SecureRandom()) }
    }
}
