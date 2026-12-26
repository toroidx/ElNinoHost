package com.elnino.host.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.FilterChip
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.elnino.host.data.LogStore
import com.elnino.host.model.LogEntry
import com.elnino.host.model.LogLevel
import com.elnino.host.ui.theme.InkMuted
import com.elnino.host.ui.theme.InkPrimary
import com.elnino.host.ui.theme.LineHairline
import com.elnino.host.ui.theme.StateErr
import com.elnino.host.ui.theme.StateWarn
import com.elnino.host.ui.theme.SurfaceCard
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

@Composable
fun LogsScreen(logs: List<LogEntry>, onClear: () -> Unit, onCopyAll: (String) -> Unit) {
    var query by remember { mutableStateOf("") }
    var filterLevel by remember { mutableStateOf<LogLevel?>(null) }
    val fmt = remember { SimpleDateFormat("HH:mm:ss", Locale.US) }

    val filtered = remember(logs, query, filterLevel) {
        logs.asReversed().filter { entry ->
            (filterLevel == null || entry.level == filterLevel) &&
                (query.isBlank() || entry.message.contains(query, ignoreCase = true) || entry.source.contains(query, ignoreCase = true))
        }
    }

    Column(modifier = Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text("Service Logs (${filtered.size})", fontSize = 20.sp, fontWeight = FontWeight.SemiBold, color = InkPrimary)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { onCopyAll(LogStore.exportPlainText()) }, border = BorderStroke(1.dp, LineHairline)) { Text("Copy", color = InkPrimary) }
                OutlinedButton(onClick = onClear, border = BorderStroke(1.dp, LineHairline)) { Text("Clear", color = InkPrimary) }
            }
        }
        OutlinedTextField(value = query, onValueChange = { query = it }, placeholder = { Text("Filter logs...") }, singleLine = true, modifier = Modifier.fillMaxWidth())
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf(null to "All", LogLevel.ERROR to "Errors", LogLevel.WARN to "Warn", LogLevel.INFO to "Info").forEach { (lvl, label) ->
                FilterChip(selected = filterLevel == lvl, onClick = { filterLevel = lvl }, label = { Text(label) })
            }
        }
        Surface(color = SurfaceCard, shape = RoundedCornerShape(12.dp), border = BorderStroke(1.dp, LineHairline), modifier = Modifier.weight(1f).fillMaxWidth()) {
            if (filtered.isEmpty()) {
                Column(modifier = Modifier.padding(20.dp)) { Text("No matching log entries.", color = InkMuted, fontSize = 13.sp) }
            } else {
                LazyColumn(modifier = Modifier.fillMaxSize().padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    items(filtered, key = { it.id }) { entry ->
                        val color = when (entry.level) { LogLevel.ERROR -> StateErr; LogLevel.WARN -> StateWarn; else -> InkPrimary }
                        Text("${fmt.format(Date(entry.timestampMs))} [${entry.level.label}] ${entry.source}: ${entry.message}", fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = color, lineHeight = 16.sp)
                    }
                }
            }
        }
    }
}
