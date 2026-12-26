package com.elnino.host.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.elnino.host.model.ElNinoBundleInfo
import com.elnino.host.model.HostConfig
import com.elnino.host.ui.theme.AccentBlue
import com.elnino.host.ui.theme.CanvasBg
import com.elnino.host.ui.theme.InkMuted
import com.elnino.host.ui.theme.InkPrimary
import com.elnino.host.ui.theme.LineHairline
import com.elnino.host.ui.theme.StateErr
import com.elnino.host.ui.theme.StateOk
import com.elnino.host.ui.theme.SurfaceCard

@Composable
fun SettingsScreen(
    config: HostConfig,
    bundle: ElNinoBundleInfo?,
    onSave: (HostConfig) -> Unit,
    onBack: () -> Unit
) {
    var entryFile by remember(config.entryFile) { mutableStateOf(config.entryFile) }
    var httpsPort by remember(config.httpsPort) { mutableStateOf(config.httpsPort.toString()) }
    var dnsPort by remember(config.dnsPort) { mutableStateOf(config.dnsPort.toString()) }
    var httpPort by remember(config.httpPort) { mutableStateOf(config.httpPort.toString()) }
    var bindHost by remember(config.bindHost) { mutableStateOf(config.bindHost) }
    var upstreamDns by remember(config.upstreamDns) { mutableStateOf(config.upstreamDns) }

    val fieldColors = OutlinedTextFieldDefaults.colors(
        focusedTextColor = InkPrimary,
        unfocusedTextColor = InkPrimary,
        focusedBorderColor = AccentBlue,
        unfocusedBorderColor = LineHairline,
        focusedLabelColor = AccentBlue,
        unfocusedLabelColor = InkMuted,
        cursorColor = AccentBlue
    )

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(CanvasBg)
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 20.dp, vertical = 16.dp),
        verticalArrangement = Arrangement.spacedBy(16.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically
        ) {
            IconButton(onClick = onBack) {
                Icon(
                    imageVector = Icons.AutoMirrored.Outlined.ArrowBack,
                    contentDescription = "Back",
                    tint = InkPrimary
                )
            }
            Text(
                text = "Settings",
                color = InkPrimary,
                fontSize = 22.sp,
                fontWeight = FontWeight.SemiBold
            )
        }

        Surface(
            modifier = Modifier.fillMaxWidth(),
            color = SurfaceCard,
            shape = RoundedCornerShape(16.dp),
            border = BorderStroke(1.dp, LineHairline)
        ) {
            Column(
                modifier = Modifier.padding(18.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp)
            ) {
                OutlinedTextField(
                    value = entryFile,
                    onValueChange = { entryFile = it },
                    label = { Text("Entry File") },
                    placeholder = { Text("tools/host.js") },
                    singleLine = true,
                    colors = fieldColors,
                    modifier = Modifier.fillMaxWidth()
                )

                if (bundle != null) {
                    Text(
                        text = if (bundle.offlineAssetsVerified) {
                            "Offline assets verified (${bundle.fileCount} files): elnino-host/${bundle.entryFileName}"
                        } else if (!bundle.entryFileFound) {
                            bundle.entryValidationError ?: "Entry file not found."
                        } else {
                            "Missing offline files: ${bundle.missingRequiredFiles.joinToString(", ")}"
                        },
                        color = if (bundle.offlineAssetsVerified) StateOk else StateErr,
                        fontSize = 12.sp,
                        fontFamily = FontFamily.Monospace
                    )
                }

                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    OutlinedTextField(
                        value = httpsPort,
                        onValueChange = { httpsPort = it.filter(Char::isDigit) },
                        label = { Text("HTTPS Port") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        colors = fieldColors,
                        modifier = Modifier.weight(1f)
                    )
                    OutlinedTextField(
                        value = dnsPort,
                        onValueChange = { dnsPort = it.filter(Char::isDigit) },
                        label = { Text("DNS Port") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        colors = fieldColors,
                        modifier = Modifier.weight(1f)
                    )
                }

                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    OutlinedTextField(
                        value = httpPort,
                        onValueChange = { httpPort = it.filter(Char::isDigit) },
                        label = { Text("HTTP Port (optional)") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        colors = fieldColors,
                        modifier = Modifier.weight(1f)
                    )
                    OutlinedTextField(
                        value = bindHost,
                        onValueChange = { bindHost = it },
                        label = { Text("Bind Host") },
                        singleLine = true,
                        colors = fieldColors,
                        modifier = Modifier.weight(1f)
                    )
                }

                OutlinedTextField(
                    value = upstreamDns,
                    onValueChange = { upstreamDns = it },
                    label = { Text("Upstream DNS") },
                    singleLine = true,
                    colors = fieldColors,
                    modifier = Modifier.fillMaxWidth()
                )
            }
        }

        Text(
            text = "Stock unrooted Android blocks privileged ports below 1024 (including 53, 80, and 443) and routes hotspot DNS through Android's built-in dnsmasq. DNS on port 8053 is NOT sufficient for direct PS5 compatibility because PS5 only queries port 53; an offline router forwarding :53 → :8053 and :443 → :8443 is required without root.",
            color = InkMuted,
            fontSize = 12.sp,
            lineHeight = 18.sp
        )

        Button(
            onClick = {
                val updated = config.copy(
                    entryFile = entryFile.trim().replace('\\', '/').removePrefix("./").removePrefix("/"),
                    httpsPort = httpsPort.toIntOrNull()?.coerceIn(1, 65535) ?: config.httpsPort,
                    dnsPort = dnsPort.toIntOrNull()?.coerceIn(1, 65535) ?: config.dnsPort,
                    httpPort = httpPort.toIntOrNull()?.coerceIn(1, 65535) ?: config.httpPort,
                    bindHost = bindHost.trim().ifEmpty { "0.0.0.0" },
                    upstreamDns = upstreamDns.trim().ifEmpty { "127.0.0.1" }
                )
                onSave(updated)
                onBack()
            },
            modifier = Modifier
                .fillMaxWidth()
                .height(52.dp),
            shape = RoundedCornerShape(12.dp),
            colors = ButtonDefaults.buttonColors(
                containerColor = AccentBlue,
                contentColor = Color.White
            )
        ) {
            Text(
                text = "SAVE",
                fontSize = 15.sp,
                fontWeight = FontWeight.SemiBold,
                letterSpacing = 0.8.sp
            )
        }
    }
}
