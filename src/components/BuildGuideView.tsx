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
    title: 'Add Embedded Node.js (libnode.so, ARM64, 16 KB Aligned)',
    body: 'Place your prebuilt nodejs-mobile / libnode.so (Node 20/22 LTS, arm64-v8a) and Node headers into the project. On Android 15–17 devices using 16 KB memory pages, link libnode.so with -Wl,-z,max-page-size=16384. If omitted, CMake still compiles in stub-check mode and reports MISSING_LIBNODE instead of crashing.',
    code: `ElNinoHost/app/src/main/jniLibs/arm64-v8a/libnode.so
ElNinoHost/app/src/main/cpp/include/node/node.h`,
  },
  {
    num: '03',
    title: 'Drop In Your Unmodified ElNino Node.js Files',
    body: 'Either attach them inside the Project Files tab before clicking Download Project ZIP, or copy your existing folder directly into app/src/main/assets/elnino-host/. Keep android-bridge.js and bridge-selftest.js untouched. Optionally add elnino.config.json to map your entry file and environment variable names.',
    code: `{
  "entryFile": "server.js",
  "mode": "passthrough",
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
    title: 'Build the Debug APK and Install on OnePlus 13R',
    body: 'Open the extracted ElNinoHost/ folder in Android Studio, allow Gradle sync to download Compose, DataStore, and BouncyCastle dependencies, then build and install over USB debugging.',
    code: `./gradlew assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk`,
  },
  {
    num: '05',
    title: 'Configure OnePlus OxygenOS Background Permissions',
    body: 'After installing on your OnePlus 13R, open App info → Battery usage → Allow background activity so OxygenOS does not suspend the foreground Node.js service when the screen locks.',
  },
  {
    num: '06',
    title: 'Validate Honestly Before PS5 Testing',
    body: 'Enable Personal Hotspot (offline is fine), check the detected AP IP, run Diagnostics → Probe Ports to confirm 8443/8080/8053 succeed and 53/443 return EACCES, then verify HTTPS and DNS from a second hotspot client before testing a physical PS5.',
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
