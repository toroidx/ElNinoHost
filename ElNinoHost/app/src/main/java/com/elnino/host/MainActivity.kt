package com.elnino.host

import android.Manifest
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Scaffold
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import com.elnino.host.ui.HostViewModel
import com.elnino.host.ui.screens.DashboardScreen
import com.elnino.host.ui.screens.SettingsScreen
import com.elnino.host.ui.theme.CanvasBg
import com.elnino.host.ui.theme.ElNinoHostTheme

class MainActivity : ComponentActivity() {

    private val vm: HostViewModel by viewModels()

    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { vm.refreshNetwork() }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        requestRecommendedPermissions()

        setContent {
            ElNinoHostTheme {
                var showSettings by remember { mutableStateOf(false) }

                val network by vm.network.collectAsState()
                val config by vm.config.collectAsState()
                val runtime by vm.runtime.collectAsState()
                val bundle by vm.bundleInfo.collectAsState()

                Scaffold(containerColor = CanvasBg) { padding ->
                    Box(modifier = Modifier.padding(padding)) {
                        if (showSettings) {
                            SettingsScreen(
                                config = config,
                                bundle = bundle,
                                onSave = vm::saveConfig,
                                onBack = { showSettings = false }
                            )
                        } else {
                            DashboardScreen(
                                network = network,
                                config = config,
                                runtime = runtime,
                                onCopyIp = { vm.copyToClipboard("Hotspot IP", it) },
                                onStartAll = vm::startAll,
                                onStopAll = vm::stopAll,
                                onOpenSettings = { showSettings = true }
                            )
                        }
                    }
                }
            }
        }
    }

    private fun requestRecommendedPermissions() {
        val perms = mutableListOf<String>()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            perms.add(Manifest.permission.POST_NOTIFICATIONS)
            perms.add(Manifest.permission.NEARBY_WIFI_DEVICES)
        } else {
            perms.add(Manifest.permission.ACCESS_FINE_LOCATION)
        }
        permissionLauncher.launch(perms.toTypedArray())
    }
}
