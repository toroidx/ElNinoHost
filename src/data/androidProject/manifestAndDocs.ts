import { ProjectFile } from './types';

export const manifestAndDocsFiles: ProjectFile[] = [
  {
    path: 'app/src/main/AndroidManifest.xml',
    category: 'Manifest & Resources',
    language: 'xml',
    description: 'Clean Android 8–17 manifest (no deprecated extractNativeLibs) with Nearby Wi-Fi Devices, WakeLock, and specialUse foreground service.',
    content: `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:tools="http://schemas.android.com/tools">

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.ACCESS_WIFI_STATE" />
    <uses-permission android:name="android.permission.CHANGE_WIFI_STATE" />

    <!-- LocalOnlyHotspot: NEARBY_WIFI_DEVICES on API 33+, location on API 26-32 -->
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
    description: 'Permits loopback IPC and cleartext LAN diagnostic probes to RFC 1918 hotspot addresses.',
    content: `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <domain-config cleartextTrafficPermitted="true">
        <domain includeSubdomains="false">127.0.0.1</domain>
        <domain includeSubdomains="false">localhost</domain>
    </domain-config>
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
    <string name="service_channel_desc">Keeps embedded Node.js HTTP, HTTPS, and DNS diagnostic services active on the local network.</string>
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
    description: 'Stock unrooted Android 17 (OnePlus 13R) networking, DHCP, DNS, local network, VpnService, and tethering findings.',
    content: `# Android 17 Compatibility — OnePlus 13R (ARM64, Stock, Unrooted)

## Hotspot DHCP & DNS Restrictions
- OxygenOS Personal Hotspot runs an embedded \`dnsmasq\` instance bound to the AP interface (\`ap0\`, \`swlan0\`, or \`wlan1\`).
- DHCP Option 6 pushes the phone’s gateway IP on **UDP/TCP port 53**.
- Android exposes no public API to modify DHCP Option 6, inject custom DNS records, or advertise a non-53 DNS port.

## Privileged Ports (< 1024)
- \`CAP_NET_BIND_SERVICE\` is stripped from \`untrusted_app\` domains.
- TCP \`80\`, TCP \`443\`, TCP \`53\`, and UDP \`53\` fail with \`EACCES\`, and port \`53\` also collides with hotspot \`dnsmasq\`.
- Unprivileged ports (default \`8080\` HTTP, \`8443\` HTTPS, \`8053\` UDP DNS) bind cleanly without root.

## VpnService & Tethered Routing
- \`VpnService\` (\`tun0\`) captures **on-device app traffic only**.
- Tethered hotspot client traffic traverses kernel forwarding (\`tetherctrl_FORWARD\`, \`oem_fwd\`, BPF offload) and bypasses \`tun0\`.

## Local Network Access & Android 15–17 16 KB Pages
- Android 15/16/17 devices configured for 16 KB memory pages require native \`.so\` libraries aligned to \`0x4000\`.
- \`CMakeLists.txt\` links \`libelnino-node-bridge.so\` with \`-Wl,-z,max-page-size=16384\`. Your supplied \`libnode.so\` must also be 16 KB aligned.
- Android 16/17 tightens local-network access controls; test client-to-gateway reachability from an actual second device on the hotspot.

## Strict Three-Tier Reachability Model
1. **Tier 1 — Local Loopback (\`127.0.0.1:<port>\`)**: Confirms a listener is open in this process.
2. **Tier 2 — Phone Interface IP (\`<hotspot-ip>:<port>\`)**: Confirms binding beyond loopback on the phone itself.
3. **Tier 3 — External Remote Device**: Verified **only** when a real HTTP/HTTPS/DNS packet arrives from a remote IP different from \`127.0.0.1\` and all phone interface IPs.
- Self-test results (\`mode: "bridge-selftest"\`) are explicitly flagged and **never** counted as proof that the original ElNino server works.
`,
  },
  {
    path: 'README.md',
    category: 'Documentation',
    language: 'markdown',
    description: 'Accurate overview of ElNino Host v2.0.0, strict status reporting, and repo linkage.',
    content: `# ElNino Host (Kotlin / Jetpack Compose / ARM64)

Repository: https://github.com/toroidx/ElNinoHost

Native Android wrapper designed for **OnePlus 13R (Android 17, min Android 8.0, ARM64, stock & unrooted)** to run your unmodified **ElNino Node.js** host offline alongside honest hotspot and DNS diagnostics.

## Key Design Guarantees
- **No false RUNNING status:** \`android-bridge.js\` reports \`RUNNING\` only after a listener callback confirms bind success. Missing exported functions report \`UNSUPPORTED\`. Missing entry files report \`ERROR\`.
- **Separate SELF-TEST MODE:** The diagnostic host (\`bridge-selftest.js\`) never silently impersonates ElNino. Every UI card, notification, log line, and \`/health\` response explicitly displays \`SELF-TEST MODE\`.
- **Nested entry paths supported:** Configure paths like \`tools/host.js\` with path-traversal protection and on-device folder import via Android Storage Access Framework (SAF).
- **Fail-fast native build:** Gradle/CMake refuses to silently compile a stub APK unless you explicitly pass \`-Pelnino.allowStubBuild=true\`.
- **Honest 3-tier verification:** Separates Local Loopback, Phone Interface IP, and real External Remote Device traffic.

See **BUILD_INSTRUCTIONS.md** and **ANDROID_COMPATIBILITY.md** for exact setup steps and missing external dependencies.
`,
  },
  {
    path: 'BUILD_INSTRUCTIONS.md',
    category: 'Documentation',
    language: 'markdown',
    description: 'Reproducible build guide listing every missing external dependency, fail-fast stub flag, SAF import, and exact APK build commands.',
    content: `# Build Instructions — ElNino Host

## 1. Missing External Dependencies (Required for Functional APK)
Source-only exports do **not** include compiled native binaries or third-party proprietary/original host files. Supply all items below before producing a functional Node.js APK:

| Dependency | Location / Tool | Notes |
| --- | --- | --- |
| **ARM64 \`libnode.so\`** (Node 20/22 LTS) | \`app/src/main/jniLibs/arm64-v8a/libnode.so\` | Must be compiled for \`arm64-v8a\` with 16 KB ELF alignment (\`LOAD align >= 0x4000\`) |
| **Node.js C/C++ headers** | \`app/src/main/cpp/include/node/node.h\` (+ companion headers) | Must match the exact version of \`libnode.so\` |
| **Android SDK (API 36; API 37 for Android 17)** | Android Studio SDK Manager | Set \`compileSdk\` / \`targetSdk\` to \`37\` once API 37 SDK is installed |
| **Android NDK r27+** | Android Studio SDK Manager → SDK Tools | Compiles \`native-node-bridge.cpp\` |
| **CMake 3.22.1** | Android Studio SDK Manager → SDK Tools | Builds \`libelnino-node-bridge.so\` |
| **Gradle Wrapper (\`gradlew\`, \`gradle-wrapper.jar\`)** | Project root \`ElNinoHost/\` | Generated by Android Studio sync or \`gradle wrapper --gradle-version 8.11.1\` |
| **Original ElNino Node.js directory** | \`app/src/main/assets/elnino-host/\` (or import on-device via Settings → Import Folder) | Preserves original files unmodified |

## 2. Fail-Fast Build Behavior (No Silent Stubs)
By default, \`elnino.allowStubBuild=false\` in \`gradle.properties\`.
- Running \`./gradlew assembleDebug\` **fails with CMake FATAL_ERROR** if \`libnode.so\` or \`include/node/node.h\` is missing.
- To build a **diagnostics-only APK** (hotspot monitor, port probes, DNS RFC 1035 tests, TLS cert generator — **NO Node.js runtime**) explicitly opt in:
  \`\`\`bash
  ./gradlew assembleDebug -Pelnino.allowStubBuild=true
  \`\`\`
  The app banner, Dashboard, and notification prominently display **\`STUB APK — NO NODE.JS\`**.

## 3. Verify 16 KB Alignment on \`libnode.so\`
\`\`\`bash
$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/*/bin/llvm-readelf -l \\
  app/src/main/jniLibs/arm64-v8a/libnode.so | grep -A1 LOAD
\`\`\`
Ensure \`Align\` is \`0x4000\` or larger.

## 4. Integrating Original ElNino Files (Supports Nested Paths)
Option A — **Bundle into APK:** Copy the original ElNino directory into \`app/src/main/assets/elnino-host/\` (for example \`app/src/main/assets/elnino-host/tools/host.js\`).
Option B — **Import directly on OnePlus 13R:** Open **Settings → Import ElNino Folder** (Android Storage Access Framework) to copy an entire directory into \`filesDir/elnino-host/\` without rebuilding.

Then set **Entry File** (e.g. \`tools/host.js\`) in **Settings** and select **Host Mode → Original ElNino**.
Optional hook interface for strict \`RUNNING\` verification (if your entry file exports none, the bridge reports \`UNSUPPORTED\` instead of faking \`RUNNING\`):
\`\`\`js
module.exports = {
  async startHttp({ host, port }) { /* resolve only after server.listen callback */ return \`\${host}:\${port}\`; },
  async stopHttp() { /* resolve after server.close */ },
  async startHttps({ host, port, certPath, keyPath }) { return \`\${host}:\${port}\`; },
  async stopHttps() {},
  async startDns({ host, port }) { return \`\${host}:\${port}\`; },
  async stopDns() {}
};
\`\`\`

## 5. Exact Build & Install Commands
\`\`\`bash
gradle wrapper --gradle-version 8.11.1
./gradlew clean assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
\`\`\`

## 6. Verification Checklist (Real Hardware Required)
1. Confirm **no** \`STUB APK\` banner appears (requires real \`libnode.so\`).
2. Enable Personal Hotspot on OnePlus 13R and confirm AP interface + gateway IP.
3. Verify \`Tier 1\` (loopback), \`Tier 2\` (hotspot IP), and **\`Tier 3\` (second device connected to hotspot)**.
4. Check \`SELF-TEST MODE\` is OFF before treating any test as proof that the original ElNino server works.
`,
  },
];
