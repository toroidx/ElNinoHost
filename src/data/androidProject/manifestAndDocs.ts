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
    description: 'Overview of ElNino Host standalone ARM64 release APK, GitHub Releases installation, offline hotspot usage, and stock Android limitations.',
    content: `# ElNino Host (Standalone ARM64 Android APK)

Repository: https://github.com/toroidx/ElNinoHost

Self-contained Android app designed for **OnePlus 13R (Android 17, min Android 8.0, ARM64, stock & unrooted)** that bundles an embedded ARM64 Node.js runtime and your unmodified **ElNino server** (\`tools/host.js\`) for offline local hosting — no PC, Android Studio, Termux, root, or Shizuku required at runtime.

## Download & Install from GitHub Releases
1. Open **https://github.com/toroidx/ElNinoHost/releases** on your OnePlus 13R.
2. Download the latest \`ElNinoHost-<version>-arm64-v8a-release.apk\` (and optionally verify it against \`SHA256SUMS.txt\`).
3. Tap the APK to install (allow **Install unknown apps** for your browser if prompted).
4. Once installed, no extra runtime, Node.js, or server downloads are required.

## Phone-Only Offline Workflow
1. Open **ElNino Host** and grant Notification / Nearby Wi-Fi Devices permissions when prompted.
2. Open OxygenOS **Personal Hotspot** (mobile data can stay OFF).
3. Tap **Start All** in ElNino Host. A persistent notification keeps the foreground service active while hosting.
4. Connect your PS5 to the OnePlus 13R hotspot Wi-Fi.

## What Works Offline vs. Stock Android Limitations
- **Works offline:** Embedded ARM64 Node.js runtime, original \`tools/host.js\` extraction, self-signed ECDSA TLS certificate generation, HTTP/HTTPS serving on unprivileged ports (\`8080\` / \`8443\`), UDP DNS listener on unprivileged port (\`8053\`), hotspot IP detection, and 3-tier connectivity diagnostics.
- **Unavoidable on stock unrooted Android 17:** Apps cannot bind privileged ports \`53\`, \`80\`, or \`443\` (\`EACCES\`), cannot override hotspot DHCP Option 6 (which points clients to Android’s built-in \`dnsmasq\` on port \`53\`), and cannot use \`VpnService\` to intercept tethered hotspot client traffic. See **ANDROID_COMPATIBILITY.md** for details.
- **Never fakes success:** Missing original hooks report \`UNSUPPORTED\`; missing entry files report \`ERROR\`; \`SELF-TEST MODE\` is always labeled separately; Tier 3 remote reachability stays unverified until a real remote device connects.

See **BUILD_INSTRUCTIONS.md** for the GitHub Actions release pipeline and required build inputs.
`,
  },
  {
    path: 'BUILD_INSTRUCTIONS.md',
    category: 'Documentation',
    language: 'markdown',
    description: 'Reproducible standalone release build guide covering required binaries, original tools/host.js placement, GitHub Actions signing secrets, and APK verification.',
    content: `# Build & Release Instructions — ElNino Host

## 1. Required Inputs (Not Included in Source-Only Export)
The Gradle release task (\`verifyStandaloneReleaseInputs\`) and GitHub Actions workflow (\`.github/workflows/release-apk.yml\`) **fail the build** unless every item below is present:

| Required Input | Repository Path / Secret | Notes |
| --- | --- | --- |
| **ARM64 \`libnode.so\`** | \`app/src/main/jniLibs/arm64-v8a/libnode.so\` | Must be ELF64 AArch64 and 16 KB page-aligned (\`LOAD align >= 0x4000\`). Alternatively set GitHub repo variable \`LIBNODE_RELEASE_URL\` (+ optional \`LIBNODE_RELEASE_SHA256\`). |
| **Node.js C/C++ headers** | \`app/src/main/cpp/include/node/node.h\` (+ companion headers) | Must match the exact version of \`libnode.so\`. |
| **Original ElNino server** | \`app/src/main/assets/elnino-host/tools/host.js\` (+ all companion files, payloads, certs) | Packaged verbatim inside the APK. Default entry point is \`tools/host.js\`. |
| **Release signing keystore** | GitHub Secrets (never committed to Git) | \`ANDROID_KEYSTORE_BASE64\`, \`ANDROID_KEYSTORE_PASSWORD\`, \`ANDROID_KEY_ALIAS\`, \`ANDROID_KEY_PASSWORD\`. |

Toolchain pinned in GitHub Actions: JDK 17 (Temurin), Android SDK API 36, Build-Tools \`36.0.0\`, NDK \`27.2.12479018\` (r27c), CMake \`3.22.1\`, Gradle \`8.11.1\`.

## 2. Configure GitHub Actions Signed Releases
1. Generate an upload/release keystore locally (do **not** commit \`.jks\` files):
   \`\`\`bash
   keytool -genkeypair -v -keystore elnino-release.jks -alias elnino \\
     -keyalg RSA -keysize 4096 -validity 10000
   base64 -w 0 elnino-release.jks
   \`\`\`
2. Add these **Repository Secrets** in GitHub → Settings → Secrets and variables → Actions:
   - \`ANDROID_KEYSTORE_BASE64\` (base64 output above)
   - \`ANDROID_KEYSTORE_PASSWORD\`
   - \`ANDROID_KEY_ALIAS\`
   - \`ANDROID_KEY_PASSWORD\`
3. Optionally set **Repository Variables**:
   - \`LIBNODE_RELEASE_URL\` — direct URL to a 16 KB-aligned ARM64 \`libnode.so\` + headers archive (used only if not committed directly to the repo)
   - \`LIBNODE_RELEASE_SHA256\` — expected SHA-256 checksum of that archive
   - \`STRICT_16KB_ALIGN\` — defaults to \`true\` for Android 15–17 compatibility
4. Push the original ElNino directory into \`app/src/main/assets/elnino-host/\` (confirm \`tools/host.js\` exists).
5. Push a version tag to trigger an automated signed GitHub Release:
   \`\`\`bash
   git tag v2.1.0
   git push origin v2.1.0
   \`\`\`

The workflow automatically:
- Rejects \`elnino.allowStubBuild=true\`
- Verifies \`libnode.so\` is AArch64 and 16 KB aligned via \`llvm-readelf\`
- Verifies \`tools/host.js\` and \`android-bridge.js\` exist
- Builds a signed ARM64-only release APK (\`assembleRelease\`)
- Verifies the APK zip actually contains \`lib/arm64-v8a/libnode.so\`, \`lib/arm64-v8a/libelnino-node-bridge.so\`, and \`assets/elnino-host/tools/host.js\`
- Verifies the APK signature with \`apksigner\`
- Publishes the APK + \`SHA256SUMS.txt\` to GitHub Releases

## 3. Manual Local Verification & Build
\`\`\`bash
./scripts/verify-release-inputs.sh --entry tools/host.js
gradle wrapper --gradle-version 8.11.1
export ELNINO_KEYSTORE_PATH=/path/to/elnino-release.jks
export ELNINO_KEYSTORE_PASSWORD=...
export ELNINO_KEY_ALIAS=elnino
export ELNINO_KEY_PASSWORD=...
./gradlew clean assembleRelease -Pelnino.allowStubBuild=false -Pelnino.entryFile=tools/host.js
./scripts/verify-release-inputs.sh --entry tools/host.js \\
  --apk app/build/outputs/apk/release/app-release.apk
\`\`\`

## 4. Optional Original ElNino Hook Interface
If your \`tools/host.js\` exports the lifecycle hooks below, the bridge awaits actual listener bind callbacks before reporting \`RUNNING\`. Without them, the bridge reports \`UNSUPPORTED\` instead of faking \`RUNNING\`:
\`\`\`js
module.exports = {
  async startHttp({ host, port }) { return \`\${host}:\${port}\`; },
  async stopHttp() {},
  async startHttps({ host, port, certPath, keyPath }) { return \`\${host}:\${port}\`; },
  async stopHttps() {},
  async startDns({ host, port }) { return \`\${host}:\${port}\`; },
  async stopDns() {}
};
\`\`\`
`,
  },
];
