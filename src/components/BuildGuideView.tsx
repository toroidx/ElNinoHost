import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

interface BuildStep {
  num: string;
  title: string;
  body: string;
  code?: string;
}

const BUILD_STEPS: BuildStep[] = [
  {
    num: '01',
    title: 'Install Android Studio & SDK Toolchain',
    body: 'Install Android Studio Meerkat (2024.3+) or newer, JDK 17, Android SDK Platform 36 (bump compileSdk/targetSdk to 37 when Android 17 SDK is installed), NDK r27+, and CMake 3.22.1 via SDK Manager → SDK Tools.',
  },
  {
    num: '02',
    title: 'Verify Missing External Dependencies (ARM64, 16 KB Aligned)',
    body: 'Source exports do not include compiled native binaries. Gradle/CMake fails fast by default (elnino.allowStubBuild=false) so a stub is never mistaken for a functional Node.js APK. Add arm64-v8a libnode.so + matching headers and check 16 KB ELF alignment (>= 0x4000).',
    code: `# Required binary artifacts
ElNinoHost/app/src/main/jniLibs/arm64-v8a/libnode.so
ElNinoHost/app/src/main/cpp/include/node/node.h

# Verify 16 KB page alignment
$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/*/bin/llvm-readelf -l \\
  app/src/main/jniLibs/arm64-v8a/libnode.so | grep -A1 LOAD`,
  },
  {
    num: '03',
    title: 'Import Original ElNino Directory (Nested Paths OK)',
    body: 'Use Project Files → Import Folder before downloading the ZIP, copy directly into app/src/main/assets/elnino-host/, or import on-device via Settings → Import ElNino Folder (Android SAF). Nested entry files such as tools/host.js are supported without assuming server.js.',
    code: `{
  "entryFile": "tools/host.js",
  "dnsPortEnv": "DNS_PORT",
  "httpsPortEnv": "HTTPS_PORT",
  "httpPortEnv": "HTTP_PORT",
  "hostEnv": "HOST",
  "certPathEnv": "SSL_CERT_PATH",
  "keyPathEnv": "SSL_KEY_PATH"
}`,
  },
  {
    num: '04',
    title: 'Generate Gradle Wrapper, Build & Install on OnePlus 13R',
    body: 'Repo: https://github.com/toroidx/ElNinoHost. Run assembleDebug only after supplying libnode.so and node headers (or pass -Pelnino.allowStubBuild=true strictly for diagnostics without Node.js).',
    code: `gradle wrapper --gradle-version 8.11.1
./gradlew clean assembleDebug

# Diagnostics-only APK (NO Node.js runtime, displays STUB APK banner):
# ./gradlew assembleDebug -Pelnino.allowStubBuild=true

adb install -r app/build/outputs/apk/debug/app-debug.apk`,
  },
  {
    num: '05',
    title: 'Configure OnePlus OxygenOS Background Permissions',
    body: 'Open App info → Battery usage → Allow background activity so OxygenOS does not suspend the foreground Node.js service when the screen locks.',
  },
  {
    num: '06',
    title: 'Run 3-Tier Verification (Never Count Self-Test as ElNino)',
    body: 'Enable Personal Hotspot, start HTTP/HTTPS/DNS, and run Diagnostics → Run All Tests. Tier 1 checks 127.0.0.1, Tier 2 checks the AP interface IP, and Tier 3 requires an actual connection from a second device on the hotspot with SELF-TEST MODE turned off.',
    code: `http://<hotspot-ip>:8080/health
https://<hotspot-ip>:8443/health
dig -p 8053 @<hotspot-ip> manuals.playstation.net`,
  },
];

export default function BuildGuideView() {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // ignore
    }
  };

  return (
    <div className="max-w-4xl space-y-8">
      <div className="space-y-2 border-b border-white/[0.08] pb-6">
        <h2 className="text-[24px] font-semibold text-[#E8ECF2]">Android Studio Build & Deployment Guide</h2>
        <p className="text-[14px] text-[#939CAD] leading-relaxed">
          Complete offline build pipeline for <code className="text-[#E8ECF2]">com.elnino.host</code> targeting <strong className="text-[#E8ECF2] font-medium">OnePlus 13R (arm64-v8a)</strong> with minimum Android 8.0 (API 26).
        </p>
      </div>

      <div className="divide-y divide-white/[0.08]">
        {BUILD_STEPS.map((step) => (
          <section key={step.num} className="py-6 grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-4 space-y-1">
              <div className="text-[12px] font-mono text-[#646E80]">{step.num}</div>
              <h3 className="text-[16px] font-semibold text-[#E8ECF2] leading-snug">{step.title}</h3>
            </div>
            <div className="md:col-span-8 space-y-3">
              <p className="text-[14px] leading-relaxed text-[#939CAD]">{step.body}</p>
              {step.code && (
                <div className="bg-[#0D1016] border border-white/[0.08] rounded-xl p-4 flex items-start justify-between gap-4">
                  <pre className="font-mono text-[12.5px] leading-relaxed text-[#D6DCE6] overflow-x-auto">
                    {step.code}
                  </pre>
                  <button
                    onClick={() => handleCopy(step.num, step.code!)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11.5px] text-[#939CAD] hover:text-[#E8ECF2] border border-white/[0.08] rounded-md shrink-0 cursor-pointer"
                  >
                    {copiedId === step.num ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedId === step.num ? 'Copied' : 'Copy'}
                  </button>
                </div>
              )}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
