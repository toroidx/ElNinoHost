import { ProjectFile } from './types';

export const manifestAndDocsFiles: ProjectFile[] = [
  {
    path: 'app/src/main/AndroidManifest.xml',
    category: 'Manifest & Resources',
    language: 'xml',
    description: 'Android 8–17 compatible manifest with offline network permissions, Nearby Wi-Fi Devices, and specialUse foreground service.',
    content: `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:tools="http://schemas.android.com/tools">

    <!-- Local LAN/hotspot socket access -->
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.ACCESS_WIFI_STATE" />
    <uses-permission android:name="android.permission.CHANGE_WIFI_STATE" />

    <!-- Optional LocalOnlyHotspot API (Android 8-12 requires fine location; 13+ uses NEARBY_WIFI_DEVICES) -->
    <uses-permission
        android:name="android.permission.NEARBY_WIFI_DEVICES"
        android:usesPermissionFlags="neverForLocation"
        tools:targetApi="33" />
    <uses-permission
        android:name="android.permission.ACCESS_FINE_LOCATION"
        android:maxSdkVersion="32" />
    <uses-permission
        android:name="android.permission.ACCESS_COARSE_LOCATION"
        android:maxSdkVersion="32" />

    <!-- Keep embedded Node.js HTTP/HTTPS & DNS servers alive while screen is locked -->
    <uses-permission android:name="android.permission.WAKE_LOCK" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_SPECIAL_USE" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />

    <application
        android:name=".ElNinoApplication"
        android:allowBackup="false"
        android:icon="@mipmap/ic_launcher"
        android:label="@string/app_name"
        android:networkSecurityConfig="@xml/network_security_config"
        android:roundIcon="@mipmap/ic_launcher"
        android:supportsRtl="true"
        android:theme="@style/Theme.ElNinoHost">

        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:launchMode="singleTop"
            android:windowSoftInputMode="adjustResize">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>

        <service
            android:name=".service.ElNinoForegroundService"
            android:enabled="true"
            android:exported="false"
            android:foregroundServiceType="specialUse">
            <property
                android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE"
                android:value="Local offline Node.js HTTP/HTTPS server and DNS diagnostics over device Wi-Fi hotspot or LAN." />
        </service>
    </application>
</manifest>
`,
  },
  {
    path: 'app/src/main/res/xml/network_security_config.xml',
    category: 'Manifest & Resources',
    language: 'xml',
    description: 'Permits loopback IPC traffic and local LAN diagnostic probes without disabling global TLS checks.',
    content: `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <domain-config cleartextTrafficPermitted="true">
        <domain includeSubdomains="false">127.0.0.1</domain>
        <domain includeSubdomains="false">localhost</domain>
    </domain-config>
    <!-- Cleartext HTTP probes to RFC1918 hotspot/LAN IPs are executed via java.net.Socket/HttpURLConnection -->
    <base-config cleartextTrafficPermitted="true" />
</network-security-config>
`,
  },
  {
    path: 'app/src/main/res/values/strings.xml',
    category: 'Manifest & Resources',
    language: 'xml',
    description: 'App display name and notification channel strings.',
    content: `<resources>
    <string name="app_name">ElNino Host</string>
    <string name="service_channel_name">Local Host Service</string>
    <string name="service_channel_desc">Keeps embedded ElNino Node.js HTTP, HTTPS, and DNS diagnostic services active on the local network.</string>
</resources>
`,
  },
  {
    path: 'app/src/main/res/values/themes.xml',
    category: 'Manifest & Resources',
    language: 'xml',
    description: 'Dark Material window theme preventing white launch flash.',
    content: `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <style name="Theme.ElNinoHost" parent="android:Theme.Material.NoActionBar">
        <item name="android:windowBackground">#FF090B0E</item>
        <item name="android:statusBarColor">#FF090B0E</item>
        <item name="android:navigationBarColor">#FF0D1016</item>
    </style>
</resources>
`,
  },
  {
    path: 'app/src/main/res/drawable/ic_launcher_foreground.xml',
    category: 'Manifest & Resources',
    language: 'xml',
    description: 'Clean monochrome vector launcher foreground glyph.',
    content: `<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <path
        android:fillColor="#00000000"
        android:pathData="M34,42 L54,30 L74,42 L74,66 L54,78 L34,66 Z"
        android:strokeWidth="4"
        android:strokeColor="#3B82F6"
        android:strokeLineJoin="round" />
    <path
        android:fillColor="#00000000"
        android:pathData="M45,54 L63,54 M54,45 L54,63"
        android:strokeWidth="4"
        android:strokeColor="#E8ECF2"
        android:strokeLineCap="round" />
</vector>
`,
  },
  {
    path: 'app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml',
    category: 'Manifest & Resources',
    language: 'xml',
    description: 'Adaptive launcher icon definition.',
    content: `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@android:color/black" />
    <foreground android:drawable="@drawable/ic_launcher_foreground" />
</adaptive-icon>
`,
  },
  {
    path: 'ANDROID_COMPATIBILITY.md',
    category: 'Documentation',
    language: 'markdown',
    description: 'Detailed Android 17 (stock unrooted OnePlus 13R) investigation covering DHCP, DNS, privileged ports, local network access, VpnService, and tethering routing.',
    content: `# Android 17 Compatibility & Networking Investigation (OnePlus 13R, Unrooted)

## 1. Hotspot DHCP Behaviour
- When Personal Hotspot is enabled on OxygenOS (Android 15–17), \`netd\` / \`tethering\` starts an embedded \`dnsmasq\` instance bound to the downstream AP interface (\`ap0\`, \`swlan0\`, or \`wlan1\`, commonly \`192.168.43.1\` or \`192.168.137.1\` or \`10.x.x.1\`).
- DHCP leases push the **phone gateway IP** as both default router (Option 3) and DNS server (Option 6) — on **standard UDP/TCP port 53**.
- **Restriction:** Android exposes **no public API** for third-party apps to change DHCP Option 6, inject custom DNS records into \`dnsmasq\`, or advertise a non-53 DNS port.

## 2. DNS Configuration Restrictions & Port 53
- Linux/Android enforces \`CAP_NET_BIND_SERVICE\` for all ports \`< 1024\`, and SELinux denies it to \`untrusted_app\` domains.
- Calling \`DatagramSocket.bind(53)\` or Node \`dgram.bind(53)\` fails with \`EACCES (Permission denied)\`.
- Even without \`EACCES\`, Android’s own \`dnsmasq\` already holds UDP/TCP port 53 on the hotspot interface (\`EADDRINUSE\`).
- **What works:** Binding an unprivileged DNS socket (default UDP \`8053\`) and sending raw RFC 1035 DNS queries via \`DnsDiagnosticsEngine\` to verify both \`<hotspot-ip>:53\` (system \`dnsmasq\`) and \`<hotspot-ip>:8053\` (app socket).

## 3. Privileged Ports (80 / 443 vs 8080 / 8443)
- TCP \`80\` and \`443\` fail with \`EACCES\` on stock unrooted devices.
- Unprivileged ports \`8080\` (HTTP) and \`8443\` (HTTPS) bind cleanly on \`0.0.0.0\` and are reachable from other devices connected to the hotspot using \`http://<hotspot-ip>:8080/\` and \`https://<hotspot-ip>:8443/\`.

## 4. Local Network Access (Android 16 / 17)
- Android enforces stricter local-network permission scoping on newer target SDKs (\`targetSdk 36/37\`).
- Inbound connections from hotspot peers to a listening server socket (\`0.0.0.0:8080/8443\`) are governed by normal \`INTERNET\` permission and OxygenOS firewall/tethering isolation policies.
- Note: **AP Client Isolation** on some carrier/enterprise firmware or guest hotspots blocks peer-to-peer traffic between tethered clients, though client-to-gateway (client → phone IP) usually works. Verify from a real second device!

## 5. VpnService Limitations
- \`VpnService\` creates a \`tun0\` interface for **on-device app traffic only** (routing via UID/fwmark rules).
- It **cannot** intercept, inspect, or redirect packets arriving from hotspot-tethered clients.

## 6. Tethered-Device Traffic Routing
- Packets entering \`ap0\`/\`swlan0\` are handled by kernel forwarding (\`tetherctrl_FORWARD\`, \`oem_fwd\`, BPF tether offload).
- An unrooted app cannot alter \`ip rule\`, \`iptables\`, \`nftables\`, or eBPF tethering programs.

## 7. Reachability Verification Standard
This project strictly separates three distinct states and never collapses them:
1. **Tier 1 — Local Loopback (\`127.0.0.1:<port>\`)**: Confirms Node.js is listening inside the app process.
2. **Tier 2 — Hotspot/LAN Interface (\`<hotspot-ip>:<port>\`)**: Confirms the socket responds on the AP interface IP from the phone itself (does not prove another device can traverse Wi-Fi/firewall).
3. **Tier 3 — External Hotspot Client**: Marked **Verified** *only* after an actual HTTP/HTTPS/DNS packet arrives from a **remote IP ≠ phone IP and ≠ 127.0.0.1**.
`,
  },
  {
    path: 'README.md',
    category: 'Documentation',
    language: 'markdown',
    description: 'Overview, honest unrooted Android networking limits, and architecture notes.',
    content: `# ElNino Host (Android / Kotlin / ARM64)

Native Android application project targeting **OnePlus 13R (ARM64, Android 8.0–17, stock & unrooted)** to host an embedded Node.js HTTP/HTTPS server and run honest DNS/hotspot diagnostics offline.

See:
- **ANDROID_COMPATIBILITY.md** — full Android 17 DHCP, DNS, port, VpnService, and tethering findings.
- **BUILD_INSTRUCTIONS.md** — missing dependencies, 16 KB ELF alignment, Gradle build, and real hotspot verification steps.
`,
  },
  {
    path: 'BUILD_INSTRUCTIONS.md',
    category: 'Documentation',
    language: 'markdown',
    description: 'Updated Android Studio build guide including missing dependencies checklist, 16 KB ARM64 libnode.so verification, and 3-tier hotspot testing.',
    content: `# Build Instructions — ElNino Host

## 1. Missing External Dependencies (Required Before Full APK Runtime)
These binary/external artifacts cannot be generated inside a source-only export and must be added locally before building the runtime APK:

| Dependency | Expected Location | Purpose |
| --- | --- | --- |
| \`libnode.so\` (Node 20/22 LTS, \`arm64-v8a\`) | \`app/src/main/jniLibs/arm64-v8a/libnode.so\` | Embedded offline Node.js runtime |
| Node.js C/C++ headers (\`node.h\`, etc.) | \`app/src/main/cpp/include/node/\` | Required by CMake to compile \`ELNINO_HAS_LIBNODE=1\` |
| Gradle Wrapper (\`gradlew\`, \`gradle-wrapper.jar\`) | Root \`ElNinoHost/\` | Generated automatically by Android Studio on sync or via \`gradle wrapper --gradle-version 8.11.1\` |
| Existing ElNino Node.js host files | \`app/src/main/assets/elnino-host/\` | Unmodified server, DNS, and static assets (falls back to honest \`bridge-selftest.js\` if absent) |
| Android SDK 36 (or 37) + NDK r27+ + CMake 3.22.1 | Android Studio SDK Manager | Compiles Kotlin/Compose and native JNI bridge |

## 2. Verify ARM64 & 16 KB ELF Alignment
Android 15/16/17 devices configured with 16 KB memory pages require \`LOAD\` segment alignment >= \`0x4000\` (\`16384\`):
\`\`\`bash
$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/*/bin/llvm-readelf -l \\
  app/src/main/jniLibs/arm64-v8a/libnode.so | grep -A1 LOAD
\`\`\`
Confirm \`Align\` shows \`0x4000\` (or higher). The native bridge (\`CMakeLists.txt\`) already links with \`-Wl,-z,max-page-size=16384\`.

## 3. Add Your Existing ElNino Node.js Files (Unmodified)
Copy your files into \`app/src/main/assets/elnino-host/\` and keep \`android-bridge.js\` + \`bridge-selftest.js\`.
Optionally create \`elnino.config.json\`:
\`\`\`json
{
  "entryFile": "server.js",
  "mode": "passthrough",
  "dnsPortEnv": "DNS_PORT",
  "httpsPortEnv": "HTTPS_PORT",
  "httpPortEnv": "HTTP_PORT",
  "hostEnv": "HOST",
  "certPathEnv": "SSL_CERT_PATH",
  "keyPathEnv": "SSL_KEY_PATH"
}
\`\`\`

## 4. Build & Install on OnePlus 13R
\`\`\`bash
# Optional: generate Gradle wrapper if opening via CLI
gradle wrapper --gradle-version 8.11.1

./gradlew assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
\`\`\`
Note: Compiling **without** \`libnode.so\` intentionally succeeds in diagnostic stub mode (\`ELNINO_HAS_LIBNODE=0\`). The app’s Dashboard and Diagnostics tabs remain functional (hotspot detection, port probes, DNS resolution probes, TLS cert generation) and explicitly report \`Missing libnode.so\`.

## 5. Three-Tier Verification Procedure
1. Enable **Personal Hotspot** on the OnePlus 13R (mobile data can be OFF).
2. Confirm **Dashboard** shows hotspot state \`ENABLED\`, AP interface name, and gateway IP (e.g. \`192.168.43.1\`).
3. Start **HTTP**, **HTTPS**, and **DNS** services.
4. Open **Probe** tab and tap **Run Full Diagnostics**:
   - Tier 1 (**Local Loopback**) verifies \`127.0.0.1:<port>\`.
   - Tier 2 (**Interface IP**) verifies \`<hotspot-ip>:<port>\`.
   - DNS probe tests bind on \`53\` (expect \`EACCES\`), bind on \`8053\` (expect \`BINDABLE\`), and sends a real RFC 1035 query to \`<hotspot-ip>:53\` (system \`dnsmasq\`).
5. From a **second device connected to the hotspot**, visit:
   - \`http://<hotspot-ip>:8080/health\`
   - \`https://<hotspot-ip>:8443/health\` (accept self-signed cert)
   - \`dig -p 8053 @<hotspot-ip> manuals.playstation.net\`
6. Once the phone receives a real packet from a non-loopback remote IP, **Tier 3 — External Hotspot Client** updates with that client’s IP, protocol, and timestamp.
`,
  },
];
