package com.elnino.host.data

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.elnino.host.BuildConfig
import com.elnino.host.model.HostConfig
import com.elnino.host.model.HostMode
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

private val Context.hostDataStore: DataStore<Preferences> by preferencesDataStore(name = "elnino_host_config")

class HostPreferences(private val context: Context) {

    private object Keys {
        val HOST_MODE = stringPreferencesKey("host_mode")
        val BIND_HOST = stringPreferencesKey("bind_host")
        val HTTP_PORT = intPreferencesKey("http_port")
        val HTTPS_PORT = intPreferencesKey("https_port")
        val DNS_PORT = intPreferencesKey("dns_port")
        val UPSTREAM_DNS = stringPreferencesKey("upstream_dns")
        val ENTRY_FILE = stringPreferencesKey("entry_file")
        val WAKE_LOCK = booleanPreferencesKey("wake_lock")
        val AUTO_CERT = booleanPreferencesKey("auto_cert_on_ip_change")
    }

    val configFlow: Flow<HostConfig> = context.hostDataStore.data.map { prefs ->
        val rawMode = prefs[Keys.HOST_MODE]
        val mode = runCatching { HostMode.valueOf(rawMode ?: HostMode.ELNINO.name) }
            .getOrDefault(HostMode.ELNINO)
        HostConfig(
            hostMode = mode,
            bindHost = prefs[Keys.BIND_HOST] ?: "0.0.0.0",
            httpPort = prefs[Keys.HTTP_PORT] ?: 8080,
            httpsPort = prefs[Keys.HTTPS_PORT] ?: 8443,
            dnsPort = prefs[Keys.DNS_PORT] ?: 8053,
            upstreamDns = prefs[Keys.UPSTREAM_DNS] ?: "192.168.2.1",
            entryFile = prefs[Keys.ENTRY_FILE] ?: BuildConfig.ELNINO_DEFAULT_ENTRY_FILE,
            enableWakeLock = prefs[Keys.WAKE_LOCK] ?: true,
            autoRegenerateCertOnIpChange = prefs[Keys.AUTO_CERT] ?: true
        )
    }

    suspend fun save(config: HostConfig) {
        context.hostDataStore.edit { prefs ->
            prefs[Keys.HOST_MODE] = config.hostMode.name
            prefs[Keys.BIND_HOST] = config.bindHost.trim().ifEmpty { "0.0.0.0" }
            prefs[Keys.HTTP_PORT] = config.httpPort.coerceIn(1, 65535)
            prefs[Keys.HTTPS_PORT] = config.httpsPort.coerceIn(1, 65535)
            prefs[Keys.DNS_PORT] = config.dnsPort.coerceIn(1, 65535)
            prefs[Keys.UPSTREAM_DNS] = config.upstreamDns.trim().ifEmpty { "192.168.2.1" }
            prefs[Keys.ENTRY_FILE] = config.entryFile.trim().replace('\\', '/').removePrefix("./").removePrefix("/")
            prefs[Keys.WAKE_LOCK] = config.enableWakeLock
            prefs[Keys.AUTO_CERT] = config.autoRegenerateCertOnIpChange
        }
    }
}
