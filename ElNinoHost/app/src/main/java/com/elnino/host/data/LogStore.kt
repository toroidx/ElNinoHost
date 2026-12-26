package com.elnino.host.data

import com.elnino.host.model.LogEntry
import com.elnino.host.model.LogLevel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.concurrent.atomic.AtomicLong

object LogStore {
    private const val MAX_ENTRIES = 1200
    private val nextId = AtomicLong(1L)
    private val lock = Any()
    private val buffer = ArrayDeque<LogEntry>(MAX_ENTRIES)

    private val _logs = MutableStateFlow<List<LogEntry>>(emptyList())
    val logs: StateFlow<List<LogEntry>> = _logs.asStateFlow()

    fun append(level: LogLevel, source: String, message: String) {
        val entry = LogEntry(
            id = nextId.getAndIncrement(),
            timestampMs = System.currentTimeMillis(),
            level = level,
            source = source,
            message = message.trimEnd()
        )
        synchronized(lock) {
            if (buffer.size >= MAX_ENTRIES) buffer.removeFirst()
            buffer.addLast(entry)
            _logs.value = buffer.toList()
        }
    }

    fun info(source: String, message: String) = append(LogLevel.INFO, source, message)
    fun warn(source: String, message: String) = append(LogLevel.WARN, source, message)
    fun error(source: String, message: String) = append(LogLevel.ERROR, source, message)
    fun debug(source: String, message: String) = append(LogLevel.DEBUG, source, message)

    fun clear() {
        synchronized(lock) {
            buffer.clear()
            _logs.value = emptyList()
        }
    }

    fun exportPlainText(): String {
        val fmt = SimpleDateFormat("yyyy-MM-dd HH:mm:ss.SSS", Locale.US)
        return synchronized(lock) {
            buffer.joinToString("\n") { entry ->
                "${fmt.format(Date(entry.timestampMs))} [${entry.level.label}] [${entry.source}] ${entry.message}"
            }
        }
    }
}
