package com.elnino.host.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.elnino.host.model.CertStatus
import com.elnino.host.model.ConnectivityCheckResult
import com.elnino.host.model.DnsDiagnosticsReport
import com.elnino.host.model.NetworkSnapshot
import com.elnino.host.model.ObservedClientEvent
import com.elnino.host.model.PortProbeResult
import com.elnino.host.ui.theme.AccentBlue
import com.elnino.host.ui.theme.InkMuted
import com.elnino.host.ui.theme.InkPrimary
import com.elnino.host.ui.theme.LineHairline
import com.elnino.host.ui.theme.StateErr
import com.elnino.host.ui.theme.StateOk
import com.elnino.host.ui.theme.StateWarn
import com.elnino.host.ui.theme.SurfaceCard

@Composable
fun DiagnosticsScreen(
    probes: List<PortProbeResult>,
    dnsReport: DnsDiagnosticsReport?,
    connectivityChecks: List<ConnectivityCheckResult>,
    observedClients: List<ObservedClientEvent>,
    network: NetworkSnapshot,
    certStatus: CertStatus,
    onRunFullDiagnostics: () -> Unit,
    onRegenerateCert: () -> Unit
) {
    Column(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text("Diagnostics", fontSize = 22.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
            Button(onClick = onRunFullDiagnostics, colors = ButtonDefaults.buttonColors(containerColor = AccentBlue)) { Text("Run All Tests") }
        }

        Surface(color = SurfaceCard, shape = RoundedCornerShape(12.dp), border = BorderStroke(1.dp, LineHairline), modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Tier 1 & Tier 2 HTTP / HTTPS Probes", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
                HorizontalDivider(color = LineHairline)
                if (connectivityChecks.isEmpty()) Text("Tap Run All Tests to probe loopback & interface IP.", fontSize = 12.sp, color = InkMuted)
                else connectivityChecks.forEach { c ->
                    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text("${c.tierLabel} · ${c.protocol}", fontSize = 12.sp, color = InkPrimary, fontWeight = FontWeight.Medium)
                            Text(
                                when {
                                    !c.reachable -> "FAIL"
                                    c.isSelfTest -> "SELF-TEST"
                                    else -> "OK"
                                },
                                fontSize = 12.sp, fontFamily = FontFamily.Monospace,
                                color = when {
                                    !c.reachable -> StateErr
                                    c.isSelfTest -> StateWarn
                                    else -> StateOk
                                }
                            )
                        }
                        Text(c.url, fontSize = 11.sp, fontFamily = FontFamily.Monospace, color = InkMuted)
                        Text(c.detail, fontSize = 11.sp, color = InkMuted)
                    }
                }
            }
        }

        Surface(color = SurfaceCard, shape = RoundedCornerShape(12.dp), border = BorderStroke(1.dp, LineHairline), modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("Tier 3 · Observed Inbound Clients", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
                HorizontalDivider(color = LineHairline)
                if (observedClients.isEmpty()) {
                    Text("No inbound packets observed yet. Tier 3 remains unverified until a remote device connects.", fontSize = 12.sp, color = StateWarn)
                } else {
                    observedClients.take(8).forEach { ev ->
                        val tag = when {
                            ev.isExternalToPhone && !ev.isSelfTest -> "[EXTERNAL ELNINO]"
                            ev.isExternalToPhone && ev.isSelfTest -> "[EXTERNAL SELF-TEST]"
                            else -> "[local]"
                        }
                        Text(
                            "${ev.clientIp} · ${ev.protocol} ${ev.path} $tag",
                            fontSize = 11.5.sp, fontFamily = FontFamily.Monospace,
                            color = if (ev.isExternalToPhone && !ev.isSelfTest) StateOk else if (ev.isSelfTest) StateWarn else InkMuted
                        )
                    }
                }
            }
        }

        Surface(color = SurfaceCard, shape = RoundedCornerShape(12.dp), border = BorderStroke(1.dp, LineHairline), modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("DNS Resolution & Port 53 Audit", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
                HorizontalDivider(color = LineHairline)
                if (dnsReport == null) Text("No DNS report yet.", fontSize = 12.sp, color = InkMuted)
                else {
                    Text(dnsReport.summary, fontSize = 12.sp, color = InkPrimary)
                    dnsReport.probes.forEach { p ->
                        Column {
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Text(p.targetLabel, fontSize = 12.sp, color = InkPrimary)
                                Text(if (p.reachable) (p.rcode ?: "OK") else "NO REPLY", fontSize = 11.5.sp, fontFamily = FontFamily.Monospace, color = if (p.reachable) StateOk else StateErr)
                            }
                            Text("${p.targetIp}:${p.targetPort} · ${p.latencyMs}ms · ${if (p.resolvedIps.isNotEmpty()) p.resolvedIps.joinToString(",") else (p.error ?: "no A records")}", fontSize = 11.sp, fontFamily = FontFamily.Monospace, color = InkMuted)
                        }
                    }
                }
            }
        }

        Surface(color = SurfaceCard, shape = RoundedCornerShape(12.dp), border = BorderStroke(1.dp, LineHairline), modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Socket Bind Probes", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
                HorizontalDivider(color = LineHairline)
                probes.forEach { p ->
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("${p.protocol} :${p.port}", fontSize = 13.sp, fontFamily = FontFamily.Monospace, color = InkPrimary)
                            Text(p.message, fontSize = 11.sp, color = InkMuted)
                        }
                        Text(if (p.bindable) "BINDABLE" else (p.errnoName ?: "BLOCKED"), fontSize = 12.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.SemiBold, color = if (p.bindable) StateOk else StateErr)
                    }
                }
            }
        }

        Surface(color = SurfaceCard, shape = RoundedCornerShape(12.dp), border = BorderStroke(1.dp, LineHairline), modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("TLS Certificate", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
                    OutlinedButton(onClick = onRegenerateCert, border = BorderStroke(1.dp, LineHairline)) { Text("Regenerate", color = InkPrimary) }
                }
                Text("SANs: ${certStatus.sanList.joinToString(", ").ifEmpty { "None" }}", fontSize = 11.5.sp, fontFamily = FontFamily.Monospace, color = InkMuted)
                Text("SHA-256: ${certStatus.fingerprintSha256?.take(29) ?: "N/A"}", fontSize = 11.5.sp, fontFamily = FontFamily.Monospace, color = InkMuted)
            }
        }

        Surface(color = SurfaceCard, shape = RoundedCornerShape(12.dp), border = BorderStroke(1.dp, LineHairline), modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("Active IPv4 Interfaces", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
                network.addresses.forEach { addr ->
                    Text("${addr.interfaceName.padEnd(9)} ${addr.ipAddress}/${addr.prefixLength} mtu=${addr.mtu}${if (addr.isHotspotLikely) " [AP]" else ""}", fontSize = 11.5.sp, fontFamily = FontFamily.Monospace, color = if (addr.isHotspotLikely) StateOk else InkMuted)
                }
                if (network.systemDnsServers.isNotEmpty()) Text("System DNS: ${network.systemDnsServers.joinToString(", ")}", fontSize = 11.5.sp, fontFamily = FontFamily.Monospace, color = InkMuted)
            }
        }
    }
}
