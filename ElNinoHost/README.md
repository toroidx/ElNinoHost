# ElNino Host (Android ARM64)

Minimal dark Android app designed for **OnePlus 13R (Android 17, ARM64, stock & unrooted)** that embeds Node.js (`nodejs-mobile` v18.20.4 ARM64) and packages the unmodified **ElNino** server (`tools/host.js`, `certs/localhost.pem`, `elfldr.elf`, `payloads/`).

## App Interface
- **Main screen (`ElNino Host`)**: overall status (`STOPPED` / `STARTING` / `RUNNING` / `ERROR`), detected hotspot IP, large **START** and **STOP** buttons, and compact **HTTP / HTTPS / DNS** status indicators.
- **Settings**: entry file (`tools/host.js`), HTTPS port (`8443`), DNS port (`8053`), optional HTTP port (`8080`), bind host (`0.0.0.0`), and upstream DNS (`192.168.2.1`).

## How to Use
1. Install the signed ARM64 APK from **GitHub Releases**.
2. Turn on **Personal Hotspot** on your OnePlus 13R (offline works).
3. Open **ElNino Host** and tap **START**.
4. Connect the PS5 to the phone hotspot.

## Known Stock Android Limitations
- Unrooted Android blocks privileged ports `< 1024` (including `53`, `80`, and `443`) with `EACCES`.
- Hotspot DHCP points clients to Android's built-in `dnsmasq` on port `53`; apps cannot override DHCP Option 6 or intercept tethered client traffic with `VpnService`.
- Official `nodejs-mobile` v18.20.4 `libnode.so` is 4 KB (`0x1000`) aligned; strict 16 KB page-size kernels require a custom `0x4000`-aligned rebuild supplied via `LIBNODE_RELEASE_URL`.
- `tools/host.js` runs **HTTPS + UDP DNS** only, so HTTP is honestly shown as `N/A` (`UNSUPPORTED`).

## Automated GitHub Releases
Push signing secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`) in GitHub → Settings → Secrets and variables → Actions, then push a version tag (`v2.1.0`). `.github/workflows/release-apk.yml` fetches and SHA-256-verifies `nodejs-mobile-v18.20.4-android.zip`, builds the signed ARM64 release APK, verifies every packaged binary/asset, verifies the APK signature, and publishes it to GitHub Releases.
