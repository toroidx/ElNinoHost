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
        results.add(probeHttp("Tier 1 · Loopback", "http://127.0.0.1:${config.httpPort}/health"))
        results.add(probeHttps("Tier 1 · Loopback", "https://127.0.0.1:${config.httpsPort}/health"))

        // Tier 2: Phone Hotspot / LAN Interface IP
        if (!interfaceIp.isNullOrBlank() && interfaceIp != "127.0.0.1") {
            results.add(probeHttp("Tier 2 · Interface IP", "http://$interfaceIp:${config.httpPort}/health"))
            results.add(probeHttps("Tier 2 · Interface IP", "https://$interfaceIp:${config.httpsPort}/health"))
        } else {
            results.add(
                ConnectivityCheckResult(
                    tierLabel = "Tier 2 · Interface IP",
                    protocol = "HTTP/HTTPS",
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

    private fun probeHttp(tier: String, urlStr: String): ConnectivityCheckResult {
        val startNs = System.nanoTime()
        return try {
            val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
                connectTimeout = 2000
                readTimeout = 2000
                requestMethod = "GET"
                instanceFollowRedirects = false
            }
            val code = conn.responseCode
            val body = readBodySafe(conn)
            val latency = (System.nanoTime() - startNs) / 1_000_000L
            conn.disconnect()
            val mode = extractMode(body)
            val isSelf = mode == "bridge-selftest"
            ConnectivityCheckResult(
                tierLabel = tier,
                protocol = "HTTP",
                url = urlStr,
                reachable = code in 100..599,
                httpCode = code,
                responseMode = mode,
                isSelfTest = isSelf,
                tlsInfo = null,
                latencyMs = latency,
                detail = buildDetail("HTTP", code, latency, isSelf)
            )
        } catch (e: Exception) {
            val latency = (System.nanoTime() - startNs) / 1_000_000L
            ConnectivityCheckResult(tier, "HTTP", urlStr, false, null, null, false, null, latency, "${e.javaClass.simpleName}: ${e.message}")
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
