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
        "1. Enable Personal Hotspot (Offline OK)" to
            "Turn on Personal Hotspot on the phone (mobile data off). Confirm the Dashboard displays your hotspot IP ($ip).",
        "2. Tap START & Verify Listening Sockets" to
            "Confirm HTTP (${config.httpPort}), HTTPS (${config.httpsPort}), and DNS (${config.dnsPort}) show real listening bound addresses. Unrooted Android blocks ports < 1024 (53, 80, 443).",
        "3. Configure PS5 Manual HTTP Proxy (Experimental)" to
            "On PS5: Settings → Network → Settings → Set Up Internet Connection → connect to the phone hotspot → Options → Advanced Settings → Proxy Server → Use.\n• Proxy Server: $ip\n• Port Number: ${config.httpPort}",
        "4. Open User's Guide & Note Self-Signed Cert Caveat" to
            "Open PS5 Settings → User's Guide. The proxy tunnels manuals.playstation.net:443 to the local ElNino HTTPS server (:${config.httpsPort}). Because certs/localhost.pem is self-signed, PS5 browser/elfldr trust is unverified until tested on actual hardware."
    )

    Column(modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("Hotspot & PS5 Setup", fontSize = 22.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
        Text("Experimental unrooted mode uses an HTTP CONNECT proxy ($ip:${config.httpPort}) because PS5 DNS port 53 is blocked on unrooted Android. For automatic :53/:443 redirection without proxy settings, an offline LAN router forwarding :53 → :${config.dnsPort} and :443 → :${config.httpsPort} is still required.", fontSize = 13.sp, color = StateWarn)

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
                Text("PS5 Manual Proxy & Local Endpoints", fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
                Text("PS5 Proxy: $ip   Port: ${config.httpPort}", fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = InkPrimary)
                Text("HTTPS:     https://$ip:${config.httpsPort}/", fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = InkMuted)
                Text("DNS diag:  dig -p ${config.dnsPort} @$ip manuals.playstation.net", fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = InkMuted)
            }
        }
    }
}
