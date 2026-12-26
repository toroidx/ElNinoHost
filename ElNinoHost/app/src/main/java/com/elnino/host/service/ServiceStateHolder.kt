package com.elnino.host.service

import com.elnino.host.model.ConnectivityCheckResult
import com.elnino.host.model.DnsDiagnosticsReport
import com.elnino.host.model.ElNinoBundleInfo
import com.elnino.host.model.ObservedClientEvent
import com.elnino.host.model.RuntimeSnapshot
import com.elnino.host.model.ServiceStatus
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import java.util.concurrent.atomic.AtomicLong

object ServiceStateHolder {
    private const val MAX_CLIENT_EVENTS = 100
    private val nextEventId = AtomicLong(1L)

    private val _runtime = MutableStateFlow(RuntimeSnapshot())
    val runtime: StateFlow<RuntimeSnapshot> = _runtime.asStateFlow()

    private val _bundleInfo = MutableStateFlow<ElNinoBundleInfo?>(null)
    val bundleInfo: StateFlow<ElNinoBundleInfo?> = _bundleInfo.asStateFlow()

    private val _dnsReport = MutableStateFlow<DnsDiagnosticsReport?>(null)
    val dnsReport: StateFlow<DnsDiagnosticsReport?> = _dnsReport.asStateFlow()

    private val _connectivityChecks = MutableStateFlow<List<ConnectivityCheckResult>>(emptyList())
    val connectivityChecks: StateFlow<List<ConnectivityCheckResult>> = _connectivityChecks.asStateFlow()

    private val _observedClients = MutableStateFlow<List<ObservedClientEvent>>(emptyList())
    val observedClients: StateFlow<List<ObservedClientEvent>> = _observedClients.asStateFlow()

    fun updateRuntime(transform: (RuntimeSnapshot) -> RuntimeSnapshot) {
        _runtime.update(transform)
    }

    fun updateBundle(info: ElNinoBundleInfo) {
        _bundleInfo.value = info
    }

    fun updateDnsReport(report: DnsDiagnosticsReport) {
        _dnsReport.value = report
    }

    fun updateConnectivityChecks(checks: List<ConnectivityCheckResult>) {
        _connectivityChecks.value = checks
    }

    fun recordClientEvent(
        clientIp: String,
        protocol: String,
        path: String,
        userAgent: String?,
        phoneIps: Set<String>,
        isSelfTest: Boolean
    ) {
        val cleanIp = clientIp.removePrefix("::ffff:")
        val isExternal = cleanIp != "127.0.0.1" && cleanIp != "::1" && !phoneIps.contains(cleanIp)
        val event = ObservedClientEvent(
            id = nextEventId.getAndIncrement(),
            timestampMs = System.currentTimeMillis(),
            clientIp = cleanIp,
            protocol = protocol,
            path = path,
            userAgent = userAgent,
            isExternalToPhone = isExternal,
            isSelfTest = isSelfTest
        )
        _observedClients.update { prev -> (listOf(event) + prev).take(MAX_CLIENT_EVENTS) }
        if (isExternal) {
            _runtime.update {
                it.copy(
                    externalClientCount = it.externalClientCount + 1,
                    externalElNinoClientCount = if (!isSelfTest) it.externalElNinoClientCount + 1 else it.externalElNinoClientCount
                )
            }
        }
    }

    fun invalidateActiveServices(reason: String) {
        _runtime.update { cur ->
            fun invalid(s: ServiceStatus) =
                if (s == ServiceStatus.RUNNING || s == ServiceStatus.STARTING || s == ServiceStatus.STOPPING) ServiceStatus.ERROR else s
            cur.copy(
                nodeProcessAlive = false,
                lastError = reason,
                httpStatus = invalid(cur.httpStatus),
                httpError = if (invalid(cur.httpStatus) == ServiceStatus.ERROR) reason else cur.httpError,
                httpBoundAddress = null,
                httpsStatus = invalid(cur.httpsStatus),
                httpsError = if (invalid(cur.httpsStatus) == ServiceStatus.ERROR) reason else cur.httpsError,
                httpsBoundAddress = null,
                dnsStatus = invalid(cur.dnsStatus),
                dnsError = if (invalid(cur.dnsStatus) == ServiceStatus.ERROR) reason else cur.dnsError,
                dnsBoundAddress = null
            )
        }
    }

    fun resetServicesStopped() {
        _runtime.update {
            it.copy(
                httpStatus = ServiceStatus.STOPPED,
                httpBoundAddress = null,
                httpError = null,
                httpsStatus = ServiceStatus.STOPPED,
                httpsBoundAddress = null,
                httpsError = null,
                dnsStatus = ServiceStatus.STOPPED,
                dnsBoundAddress = null,
                dnsError = null
            )
        }
    }
}
