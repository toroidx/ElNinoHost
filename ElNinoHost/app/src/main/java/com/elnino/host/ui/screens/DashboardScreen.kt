package com.elnino.host.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Settings
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.elnino.host.BuildConfig
import com.elnino.host.model.HostConfig
import com.elnino.host.model.NetworkSnapshot
import com.elnino.host.model.RuntimeSnapshot
import com.elnino.host.model.ServiceStatus
import com.elnino.host.ui.theme.AccentBlue
import com.elnino.host.ui.theme.CanvasBg
import com.elnino.host.ui.theme.InkMuted
import com.elnino.host.ui.theme.InkPrimary
import com.elnino.host.ui.theme.LineHairline
import com.elnino.host.ui.theme.StateErr
import com.elnino.host.ui.theme.StateOk
import com.elnino.host.ui.theme.StateWarn
import com.elnino.host.ui.theme.SurfaceCard
import com.elnino.host.ui.theme.SurfaceElevated

private data class OverallHostState(
    val label: String,
    val color: Color,
    val detail: String?
)

private fun computeOverallState(rt: RuntimeSnapshot): OverallHostState {
    if (BuildConfig.IS_STUB_BUILD || !rt.embeddedNodeCompiled) {
        return OverallHostState(
            label = "ERROR",
            color = StateErr,
            detail = "Embedded Node.js runtime (libnode.so) is missing in this build."
        )
    }

    val coreStatuses = listOf(rt.httpsStatus, rt.dnsStatus)
    val errorMsg = rt.httpsError ?: rt.dnsError ?: rt.lastError

    return when {
        coreStatuses.any { it == ServiceStatus.ERROR } -> OverallHostState(
            label = "ERROR",
            color = StateErr,
            detail = errorMsg ?: "One or more services failed to start."
        )
        coreStatuses.any { it == ServiceStatus.STARTING || it == ServiceStatus.STOPPING } -> OverallHostState(
            label = "STARTING",
            color = StateWarn,
            detail = null
        )
        rt.httpsStatus == ServiceStatus.RUNNING && rt.dnsStatus == ServiceStatus.RUNNING -> OverallHostState(
            label = "RUNNING",
            color = StateOk,
            detail = null
        )
        rt.httpsStatus == ServiceStatus.RUNNING || rt.dnsStatus == ServiceStatus.RUNNING -> OverallHostState(
            label = "STARTING",
            color = StateWarn,
            detail = "Waiting for all active listeners to confirm ready."
        )
        !rt.lastError.isNullOrBlank() -> OverallHostState(
            label = "ERROR",
            color = StateErr,
            detail = rt.lastError
        )
        else -> OverallHostState(
            label = "STOPPED",
            color = InkMuted,
            detail = null
        )
    }
}

private fun statusColor(status: ServiceStatus): Color = when (status) {
    ServiceStatus.RUNNING -> StateOk
    ServiceStatus.STARTING, ServiceStatus.STOPPING -> StateWarn
    ServiceStatus.ERROR -> StateErr
    ServiceStatus.UNSUPPORTED -> InkMuted
    ServiceStatus.STOPPED -> Color(0xFF4B5563)
}

@Composable
fun DashboardScreen(
    network: NetworkSnapshot,
    config: HostConfig,
    runtime: RuntimeSnapshot,
    onCopyIp: (String) -> Unit,
    onStartAll: () -> Unit,
    onStopAll: () -> Unit,
    onOpenSettings: () -> Unit
) {
    val overall = computeOverallState(runtime)
    val ipText = network.primaryIp ?: "Not detected"
    val ipSub = when {
        network.hotspotActive && network.primaryInterface != null -> "Hotspot · ${network.primaryInterface}"
        network.primaryInterface != null -> "Interface · ${network.primaryInterface}"
        else -> "Turn on Personal Hotspot"
    }
    val canStart = runtime.httpsStatus != ServiceStatus.STARTING && runtime.dnsStatus != ServiceStatus.STARTING
    val canStop = runtime.httpsStatus != ServiceStatus.STOPPED || runtime.dnsStatus != ServiceStatus.STOPPED

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(CanvasBg)
            .padding(horizontal = 24.dp, vertical = 20.dp),
        verticalArrangement = Arrangement.SpaceBetween
    ) {
        // Minimal top header
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Text(
                text = "ElNino Host",
                color = InkPrimary,
                fontSize = 24.sp,
                fontWeight = FontWeight.SemiBold
            )
            IconButton(onClick = onOpenSettings) {
                Icon(
                    imageVector = Icons.Outlined.Settings,
                    contentDescription = "Settings",
                    tint = InkMuted
                )
            }
        }

        // Center status + IP + START / STOP controls
        Column(
            modifier = Modifier.fillMaxWidth(),
            verticalArrangement = Arrangement.spacedBy(18.dp)
        ) {
            // Overall status card
            Surface(
                modifier = Modifier.fillMaxWidth(),
                color = SurfaceCard,
                shape = RoundedCornerShape(16.dp),
                border = BorderStroke(1.dp, LineHairline)
            ) {
                Column(
                    modifier = Modifier.padding(22.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Text(
                        text = "STATUS",
                        color = InkMuted,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.Medium,
                        letterSpacing = 1.sp
                    )
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Box(
                            modifier = Modifier
                                .size(12.dp)
                                .clip(CircleShape)
                                .background(overall.color)
                        )
                        Spacer(modifier = Modifier.width(10.dp))
                        Text(
                            text = overall.label,
                            color = InkPrimary,
                            fontSize = 28.sp,
                            fontWeight = FontWeight.SemiBold,
                            fontFamily = FontFamily.Monospace
                        )
                    }
                    if (!overall.detail.isNullOrBlank()) {
                        Text(
                            text = overall.detail,
                            color = StateErr,
                            fontSize = 13.sp,
                            lineHeight = 18.sp
                        )
                    }
                }
            }

            // Hotspot IP card
            Surface(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable(enabled = network.primaryIp != null) {
                        network.primaryIp?.let(onCopyIp)
                    },
                color = SurfaceCard,
                shape = RoundedCornerShape(16.dp),
                border = BorderStroke(1.dp, LineHairline)
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 20.dp, vertical = 18.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(
                            text = "HOTSPOT IP",
                            color = InkMuted,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Medium,
                            letterSpacing = 1.sp
                        )
                        Text(
                            text = ipText,
                            color = InkPrimary,
                            fontSize = 22.sp,
                            fontWeight = FontWeight.Medium,
                            fontFamily = FontFamily.Monospace
                        )
                        Text(
                            text = ipSub,
                            color = InkMuted,
                            fontSize = 12.sp
                        )
                    }
                    if (network.primaryIp != null) {
                        Text(
                            text = "COPY",
                            color = AccentBlue,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.SemiBold,
                            letterSpacing = 0.8.sp
                        )
                    }
                }
            }

            // Large START & STOP buttons
            Button(
                onClick = onStartAll,
                enabled = canStart,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(64.dp),
                shape = RoundedCornerShape(14.dp),
                colors = ButtonDefaults.buttonColors(
                    containerColor = AccentBlue,
                    contentColor = Color.White,
                    disabledContainerColor = SurfaceElevated,
                    disabledContentColor = InkMuted
                )
            ) {
                Text(
                    text = "START",
                    fontSize = 18.sp,
                    fontWeight = FontWeight.SemiBold,
                    letterSpacing = 1.sp
                )
            }

            OutlinedButton(
                onClick = onStopAll,
                enabled = canStop,
                modifier = Modifier
                    .fillMaxWidth()
                    .height(60.dp),
                shape = RoundedCornerShape(14.dp),
                border = BorderStroke(1.dp, if (canStop) StateErr.copy(alpha = 0.65f) else LineHairline),
                colors = ButtonDefaults.outlinedButtonColors(
                    contentColor = InkPrimary,
                    disabledContentColor = InkMuted
                )
            ) {
                Text(
                    text = "STOP",
                    fontSize = 17.sp,
                    fontWeight = FontWeight.SemiBold,
                    letterSpacing = 1.sp
                )
            }
        }

        // Small service indicators for HTTP, HTTPS, and DNS
        Surface(
            modifier = Modifier.fillMaxWidth(),
            color = SurfaceCard,
            shape = RoundedCornerShape(14.dp),
            border = BorderStroke(1.dp, LineHairline)
        ) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 14.dp),
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                ServiceIndicator(label = "HTTP", port = config.httpPort, status = runtime.httpStatus, bound = runtime.httpBoundAddress)
                ServiceIndicator(label = "HTTPS", port = config.httpsPort, status = runtime.httpsStatus, bound = runtime.httpsBoundAddress)
                ServiceIndicator(label = "DNS", port = config.dnsPort, status = runtime.dnsStatus, bound = runtime.dnsBoundAddress)
            }
        }
    }
}

@Composable
private fun ServiceIndicator(
    label: String,
    port: Int,
    status: ServiceStatus,
    bound: String?
) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(4.dp)
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(
                modifier = Modifier
                    .size(8.dp)
                    .clip(CircleShape)
                    .background(statusColor(status))
            )
            Spacer(modifier = Modifier.width(6.dp))
            Text(
                text = label,
                color = InkPrimary,
                fontSize = 13.sp,
                fontWeight = FontWeight.SemiBold
            )
        }
        Text(
            text = when (status) {
                ServiceStatus.UNSUPPORTED -> "N/A"
                ServiceStatus.RUNNING -> if (!bound.isNullOrBlank()) bound else "LISTENING · :$port"
                else -> "${status.label.uppercase()} · :$port"
            },
            color = if (status == ServiceStatus.ERROR) StateErr else InkMuted,
            fontSize = 10.5.sp,
            fontFamily = FontFamily.Monospace
        )
    }
}
