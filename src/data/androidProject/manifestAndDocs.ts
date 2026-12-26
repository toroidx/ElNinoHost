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
        android:extractNativeLibs="true"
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
                android:value="Local offline Node.js HTTP/HTTPS and DNS host over device Wi-Fi hotspot or LAN." />
        </service>
    </application>
</manifest>
`,
  },
  {
    path: 'app/src/main/res/xml/network_security_config.xml',
    category: 'Manifest & Resources',
    language: 'xml',
    description: 'Permits loopback IPC traffic inside the app process while keeping system TLS verification intact.',
    content: `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <domain-config cleartextTrafficPermitted="true">
        <domain includeSubdomains="false">127.0.0.1</domain>
        <domain includeSubdomains="false">localhost</domain>
    </domain-config>
    <base-config cleartextTrafficPermitted="false" />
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
    <string name="service_channel_desc">Keeps embedded ElNino Node.js HTTPS and DNS services active on the local network.</string>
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
    path: 'README.md',
    category: 'Documentation',
    language: 'markdown',
    description: 'Overview, honest unrooted Android networking limits, and architecture notes.',
    content: `# ElNino Host (Android / Kotlin / ARM64)

Native Android wrapper designed for **OnePlus 13R (ARM64, Android 8.0–17)** to host your existing **ElNino Node.js** implementation offline inside a single APK without root, Shizuku, or an external PC.

## Honest Unrooted Android Networking Reality

| Capability | Stock Unrooted Android | Reason |
| --- | --- | --- |
| Embedded Node.js (ARM64) | **Supported** | Bundled \`libnode.so\` inside \`jniLibs/arm64-v8a/\` via JNI |
| Offline HTTPS / HTTP hosting | **Supported (unprivileged ports)** | Default \`8443\` (HTTPS) and \`8080\` (HTTP) |
| Offline DNS server process | **Supported (unprivileged port only)** | Default \`8053\` (testable via \`dig -p 8053 @<ip>\`) |
| Hotspot / LAN IP detection | **Supported** | Enumerates \`ap*\`, \`swlan*\`, \`wlan*\`, \`softap*\`, \`rndis*\` |
| Offline TLS certificate generation | **Supported** | BouncyCastle ECDSA P-256 cert with live IP SANs |
| Binding TCP \`80\` / \`443\` | **Blocked by OS** | Requires \`CAP_NET_BIND_SERVICE\` (\`EACCES\`) |
| Binding UDP/TCP \`53\` | **Blocked by OS** | Requires \`CAP_NET_BIND_SERVICE\` + occupied by hotspot \`dnsmasq\` |
| Intercepting hotspot clients via \`VpnService\` | **Blocked by OS** | \`tun0\` only captures on-device app traffic, not tethered clients |
| Overriding hotspot DHCP DNS port | **Blocked by OS** | No public Android API exposes DHCP Option 6 or DNS port |

Because the PS5 only sends DNS queries to port \`53\` and User's Guide HTTPS traffic to port \`443\`, a completely stock unrooted Android phone **cannot** act as a drop-in port-53/443 interceptor over its own Mobile Hotspot. This app never fakes bind success: if you configure ports \`53\`, \`80\`, or \`443\`, the real socket/Node error (\`EACCES\` or \`EADDRINUSE\`) is surfaced directly in the dashboard and logs.

See **BUILD_INSTRUCTIONS.md** for setup, \`libnode.so\` placement, and dropping in your unmodified ElNino Node.js files.
`,
  },
  {
    path: 'BUILD_INSTRUCTIONS.md',
    category: 'Documentation',
    language: 'markdown',
    description: 'Complete Android Studio build guide including libnode.so ARM64 16 KB alignment and ElNino drop-in instructions.',
    content: `# Build Instructions — ElNino Host

## 1. Prerequisites
- **Android Studio** (Meerkat 2024.3+ or newer)
- **JDK 17** (bundled with Android Studio)
- **Android SDK Platform 36** (or API 37 once Android 17 SDK is released — update \`compileSdk\` / \`targetSdk\` in \`app/build.gradle.kts\`)
- **Android NDK r27+** and **CMake 3.22.1** (install via SDK Manager -> SDK Tools)
- Target device: **OnePlus 13R** (\`arm64-v8a\`), Developer Options -> USB Debugging enabled.

## 2. Add Prebuilt Embedded Node.js (\`libnode.so\`)
To run your existing ElNino Node.js files offline with zero root and zero Termux dependency:
1. Obtain or build \`nodejs-mobile\` / \`libnode.so\` for \`arm64-v8a\` (recommended Node 20/22 LTS).
   - **Important for Android 15/16/17 (16 KB page sizes)**: Link \`libnode.so\` with \`-Wl,-z,max-page-size=16384\` if targeting 16 KB page kernels.
2. Place the files here:
   - \`app/src/main/jniLibs/arm64-v8a/libnode.so\`
   - \`app/src/main/cpp/include/node/node.h\` (and the accompanying \`include/node/\` headers)
3. Note: If you compile **before** adding \`libnode.so\`, CMake intentionally succeeds in stub-check mode (\`ELNINO_HAS_LIBNODE=0\`), and the app's Diagnostics screen honestly reports \`Embedded Node.js library missing\` instead of crashing.

## 3. Add Your Existing ElNino Node.js Files (Unmodified)
Copy your existing ElNino host directory into:
\`\`\`
app/src/main/assets/elnino-host/
\`\`\`
Do **not** delete \`android-bridge.js\` or \`bridge-selftest.js\`.

Create or edit \`app/src/main/assets/elnino-host/elnino.config.json\`:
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
If your existing ElNino Node.js host hardcodes port \`53\`, \`80\`, or \`443\`, update only its port/host startup lookup to read \`process.env.DNS_PORT || 53\`, \`process.env.HTTPS_PORT || 443\`, \`process.env.HOST || "0.0.0.0"\` — leaving all DNS response logic and file-serving code untouched.

## 4. Build & Install
1. Open the \`ElNinoHost/\` folder in Android Studio.
2. Let Gradle sync (\`libs.versions.toml\` fetches Compose, DataStore, and BouncyCastle).
3. Run:
   \`\`\`bash
   ./gradlew assembleDebug
   \`\`\`
4. Install on OnePlus 13R:
   \`\`\`bash
   adb install -r app/build/outputs/apk/debug/app-debug.apk
   \`\`\`

## 5. Offline Verification Checklist (Before Testing With PS5)
1. Enable **Personal Hotspot** on the OnePlus 13R (mobile data can remain OFF).
2. Open **ElNino Host** -> verify the detected AP/hotspot IP (commonly \`192.168.x.1\`).
3. Open **Diagnostics** -> run **Probe Ports** on \`8443\`, \`8080\`, \`8053\`, and confirm \`53\` / \`443\` accurately return \`EACCES\`.
4. Return to **Dashboard** -> start **HTTPS** and **DNS** services.
5. From another phone/device on the same hotspot, verify:
   - \`https://<phone-ip>:8443/\` responds (accept self-signed cert).
   - \`dig -p 8053 @<phone-ip> manuals.playstation.net\` returns the expected DNS answer.
6. Only mark PS5 connectivity as verified after completing a real end-to-end test on the console itself.

## 6. Android 17 / OxygenOS Background Execution Notes
OnePlus OxygenOS applies aggressive background app killing. After installing:
- Set **Battery usage -> Allow background activity** for ElNino Host.
- Keep the foreground notification visible (the service uses \`FOREGROUND_SERVICE_SPECIAL_USE\`, plus \`PARTIAL_WAKE_LOCK\` and \`WIFI_MODE_FULL_HIGH_PERF\` while active).
`,
  },
];
