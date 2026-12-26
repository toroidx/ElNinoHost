package com.elnino.host.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.elnino.host.model.HostConfig
import com.elnino.host.model.NetworkSnapshot
import com.elnino.host.ui.theme.InkMuted
import com.elnino.host.ui.theme.InkPrimary
import com.elnino.host.ui.theme.LineHairline
import com.elnino.host.ui.theme.StateWarn
import com.elnino.host.ui.theme.SurfaceCard

@Composable
fun SetupGuideScreen(network: NetworkSnapshot, config: HostConfig) {
    val ip = network.primaryIp ?: "<phone-hotspot-ip>"
    val steps = listOf(
        "1. Import Original ElNino Directory" to
            "Open Settings → Import ElNino Folder (or bundle into assets/elnino-host/ before building). Set your exact nested entry path, such as tools/host.js.",
        "2. Enable Personal Hotspot (Offline OK)" to
            "Turn on Personal Hotspot in OxygenOS Settings. Confirm Dashboard shows Hotspot: Active and IP $ip.",
        "3. Start Services & Check Status" to
            "Unprivileged ports (${config.httpPort} HTTP, ${config.httpsPort} HTTPS, ${config.dnsPort} UDP DNS) work without root. If an exported hook is missing, status honestly reads UNSUPPORTED.",
        "4. Verify All Three Tiers Separately" to
            "Tier 1 checks 127.0.0.1. Tier 2 checks $ip from the phone itself. Tier 3 only passes when a second device on the hotspot connects — and SELF-TEST hits never count as ElNino proof."
    )

    Column(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("Hotspot & PS5 Setup", fontSize = 22.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
        Text("PS5 DNS uses UDP :53 (blocked on unrooted Android and occupied by dnsmasq). An offline LAN router forwarding :53 → :${config.dnsPort} and :443 → :${config.httpsPort} is required for automatic redirection.", fontSize = 13.sp, color = StateWarn)

        steps.forEach { (title, body) ->
            Surface(color = SurfaceCard, shape = RoundedCornerShape(12.dp), border = BorderStroke(1.dp, LineHairline), modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(title, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
                    Text(body, fontSize = 13.sp, lineHeight = 19.sp, color = InkMuted)
                }
            }
        }

        Surface(color = SurfaceCard, shape = RoundedCornerShape(12.dp), border = BorderStroke(1.dp, LineHairline), modifier = Modifier.fillMaxWidth()) {
            Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("Live Hotspot Endpoints", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
                Text("HTTP:  http://$ip:${config.httpPort}/health", fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = InkMuted)
                Text("HTTPS: https://$ip:${config.httpsPort}/health", fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = InkMuted)
                Text("DNS:   dig -p ${config.dnsPort} @$ip manuals.playstation.net", fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = InkMuted)
            }
        }
    }
}
