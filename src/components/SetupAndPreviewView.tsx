import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

interface SetupAndPreviewViewProps {
  hotspotIp: string;
  httpsPort: number;
  httpPort: number;
  dnsPort: number;
  onPortsChange: (ports: { httpsPort: number; httpPort: number; dnsPort: number }) => void;
}

type PreviewScreen = 'dashboard' | 'probe' | 'logs' | 'settings';

export default function SetupAndPreviewView({
  hotspotIp,
  httpsPort,
  httpPort,
  dnsPort,
  onPortsChange,
}: SetupAndPreviewViewProps) {
  const [screen, setScreen] = useState<PreviewScreen>('dashboard');
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);
  const ip = hotspotIp.trim() || '192.168.43.1';

  const copyCommand = async (id: string, cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmd(id);
      setTimeout(() => setCopiedCmd(null), 1500);
    } catch {
      // ignore
    }
  };

  const digCmd = `dig -p ${dnsPort} @${ip} manuals.playstation.net`;
  const curlCmd = `curl -k -i https://${ip}:${httpsPort}/health && curl -i http://${ip}:${httpPort}/health`;

  const steps = [
    {
      num: '01',
      title: 'Start Personal Hotspot on OnePlus 13R (Offline OK)',
      body: 'Open OxygenOS Settings → Connection & sharing → Personal hotspot. Mobile data can remain OFF. Confirm the detected AP IPv4 address (typically 192.168.x.1) inside ElNino Host.',
    },
    {
      num: '02',
      title: 'Verify Port Limits on Stock Android',
      body: `Without root, ElNino Host binds unprivileged ports (${httpsPort} HTTPS, ${httpPort} HTTP, ${dnsPort} DNS). Attempting port 53, 80, or 443 reports real ErrnoException (EACCES / EADDRINUSE).`,
    },
    {
      num: '03',
      title: 'Connect the PS5 Console',
      body: 'On PS5 go to Settings → Network → Settings → Set Up Internet Connection and connect to the OnePlus 13R hotspot Wi-Fi (or both devices to the same offline LAN/travel router).',
    },
    {
      num: '04',
      title: 'Manual DNS Caveat (Critical)',
      body: `PS5 only sends DNS requests to UDP port 53, not ${dnsPort}. On a stock unrooted phone hotspot, setting Primary DNS to ${ip} reaches Android’s built-in dnsmasq daemon unless an offline router forwards :53 → :${dnsPort} and :443 → :${httpsPort}.`,
    },
    {
      num: '05',
      title: 'Run Local Verification Before Claiming Success',
      body: 'From a second device on the same hotspot, run the commands below to confirm embedded Node.js serves HTTPS and receives UDP DNS queries. PS5 connectivity stays marked “Not Verified” until tested on real hardware.',
    },
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
      {/* Left: Guided PS5 Setup */}
      <div className="lg:col-span-7 space-y-6">
        <div className="space-y-2">
          <h2 className="text-[22px] font-semibold text-[#E8ECF2]">Guided PS5 Connection Setup</h2>
          <p className="text-[14px] text-[#939CAD] leading-relaxed">
            Dynamic checklist tailored to IP <code className="text-[#E8ECF2]">{ip}</code> and unprivileged ports <code className="text-[#E8ECF2]">{httpsPort} / {httpPort} / {dnsPort}</code>. Status: <span className="text-amber-400">Not tested against a physical PS5.</span>
          </p>
        </div>

        {/* Editable Ports Bar */}
        <div className="bg-[#11141A] border border-white/[0.08] rounded-xl p-4 grid grid-cols-3 gap-4">
          <label className="block">
            <span className="block text-[11px] text-[#939CAD] mb-1">HTTPS Port</span>
            <input
              type="number"
              min={1}
              max={65535}
              value={httpsPort}
              onChange={(e) => onPortsChange({ httpsPort: Number(e.target.value) || 8443, httpPort, dnsPort })}
              className="w-full rounded-md bg-[#090B0E] border border-white/[0.1] px-2.5 py-1.5 text-[13px] font-mono text-[#E8ECF2] focus:outline-none focus:border-blue-500"
            />
          </label>
          <label className="block">
            <span className="block text-[11px] text-[#939CAD] mb-1">HTTP Fallback</span>
            <input
              type="number"
              min={1}
              max={65535}
              value={httpPort}
              onChange={(e) => onPortsChange({ httpsPort, httpPort: Number(e.target.value) || 8080, dnsPort })}
              className="w-full rounded-md bg-[#090B0E] border border-white/[0.1] px-2.5 py-1.5 text-[13px] font-mono text-[#E8ECF2] focus:outline-none focus:border-blue-500"
            />
          </label>
          <label className="block">
            <span className="block text-[11px] text-[#939CAD] mb-1">DNS Port (UDP)</span>
            <input
              type="number"
              min={1}
              max={65535}
              value={dnsPort}
              onChange={(e) => onPortsChange({ httpsPort, httpPort, dnsPort: Number(e.target.value) || 8053 })}
              className="w-full rounded-md bg-[#090B0E] border border-white/[0.1] px-2.5 py-1.5 text-[13px] font-mono text-[#E8ECF2] focus:outline-none focus:border-blue-500"
            />
          </label>
        </div>

        <div className="divide-y divide-white/[0.08] border-y border-white/[0.08]">
          {steps.map((s) => (
            <div key={s.num} className="py-4 flex gap-4">
              <span className="text-[12px] font-mono text-[#646E80] pt-0.5 shrink-0">{s.num}</span>
              <div className="space-y-1">
                <h3 className="text-[15px] font-semibold text-[#E8ECF2]">{s.title}</h3>
                <p className="text-[13.5px] leading-relaxed text-[#939CAD]">{s.body}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Verification Commands */}
        <div className="space-y-3">
          <h3 className="text-[15px] font-semibold text-[#E8ECF2]">Pre-PS5 Endpoint Verification Commands</h3>
          {[
            { id: 'curl', label: 'Test HTTPS endpoint (second device on hotspot)', cmd: curlCmd },
            { id: 'dig', label: 'Test UDP DNS socket binding', cmd: digCmd },
          ].map((item) => (
            <div
              key={item.id}
              className="bg-[#11141A] border border-white/[0.08] rounded-xl p-4 flex items-center justify-between gap-4"
            >
              <div className="min-w-0">
                <div className="text-[12px] text-[#939CAD] mb-1">{item.label}</div>
                <code className="text-[12.5px] text-[#E8ECF2] font-mono break-all">{item.cmd}</code>
              </div>
              <button
                onClick={() => copyCommand(item.id, item.cmd)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] text-[#E8ECF2] bg-[#171B22] hover:bg-[#1E2430] border border-white/[0.1] rounded-md shrink-0 cursor-pointer"
              >
                {copiedCmd === item.id ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedCmd === item.id ? 'Copied' : 'Copy'}
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Right: Static Compose UI Design Reference */}
      <div className="lg:col-span-5 flex flex-col items-center space-y-4">
        <div className="text-center space-y-1">
          <div className="text-[13px] font-medium text-[#E8ECF2]">Compose UI Design Reference</div>
          <div className="text-[12px] text-[#939CAD]">
            Static layout preview of the Kotlin screens (not a live server).
          </div>
        </div>

        {/* Screen selector */}
        <div className="flex items-center gap-1 p-1 bg-[#11141A] border border-white/[0.08] rounded-lg">
          {(['dashboard', 'probe', 'logs', 'settings'] as PreviewScreen[]).map((t) => (
            <button
              key={t}
              onClick={() => setScreen(t)}
              className={`px-3 py-1 text-[12px] font-medium rounded-md capitalize transition-colors cursor-pointer ${
                screen === t ? 'bg-[#1E2430] text-[#E8ECF2]' : 'text-[#939CAD] hover:text-[#E8ECF2]'
              }`}
            >
              {t}
            </button>
          ))}
        </div>

        {/* Phone Frame */}
        <div className="w-[320px] rounded-[28px] bg-[#090B0E] border border-white/[0.14] overflow-hidden flex flex-col min-h-[600px]">
          <div className="px-5 pt-3 pb-2 flex items-center justify-between text-[11px] font-mono text-[#939CAD]">
            <span>09:41</span>
            <span>OnePlus 13R · ARM64</span>
          </div>

          <div className="flex-1 p-4 space-y-3 text-[12px]">
            {screen === 'dashboard' && (
              <>
                <div>
                  <div className="text-[18px] font-semibold text-[#E8ECF2]">ElNino Host</div>
                  <div className="text-[11px] text-[#939CAD]">OnePlus 13R · Android 17 · ARM64</div>
                </div>
                <div className="bg-amber-500/10 border border-amber-500/30 rounded-lg px-2.5 py-1.5 text-[10px] text-amber-300 leading-snug">
                  <div className="font-semibold">STUB / SELF-TEST BANNERS ACTIVE</div>
                  <div className="text-amber-200/80">Shown whenever libnode.so is stubbed or self-test mode runs.</div>
                </div>
                <div className="bg-[#11141A] border border-white/[0.08] rounded-xl p-3 space-y-1">
                  <div className="text-[10.5px] text-amber-400 font-medium">Hotspot: Unknown (ref preview)</div>
                  <div className="text-[18px] font-mono font-medium text-[#E8ECF2]">{ip}</div>
                  <div className="text-[10px] text-[#939CAD]">ap0 · CIDR /24 · MTU 1500</div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="bg-blue-600 text-white text-center py-1.5 rounded-lg font-medium">Start All</div>
                  <div className="border border-white/[0.1] text-[#E8ECF2] text-center py-1.5 rounded-lg font-medium">Stop All</div>
                </div>
                <div className="bg-[#11141A] border border-white/[0.08] rounded-xl p-2.5 space-y-1 text-[11px]">
                  <div className="flex justify-between"><span className="text-[#939CAD]">Node Lifecycle</span><span className="font-mono text-amber-400">MISSING_LIBNODE</span></div>
                  <div className="flex justify-between"><span className="text-[#939CAD]">HTTP :{httpPort}</span><span className="font-mono text-[#939CAD]">STOPPED</span></div>
                  <div className="flex justify-between"><span className="text-[#939CAD]">HTTPS :{httpsPort}</span><span className="font-mono text-[#939CAD]">STOPPED</span></div>
                  <div className="flex justify-between"><span className="text-[#939CAD]">DNS UDP :{dnsPort}</span><span className="font-mono text-[#939CAD]">UNSUPPORTED*</span></div>
                </div>
                <div className="bg-[#11141A] border border-white/[0.08] rounded-xl p-2.5 space-y-1 text-[11px]">
                  <div className="font-semibold text-[#E8ECF2]">3-Tier Reachability</div>
                  <div className="flex justify-between"><span className="text-[#939CAD]">T1 Loopback</span><span className="font-mono text-[#939CAD]">Untested</span></div>
                  <div className="flex justify-between"><span className="text-[#939CAD]">T2 Interface IP</span><span className="font-mono text-[#939CAD]">Untested</span></div>
                  <div className="flex justify-between"><span className="text-[#939CAD]">T3 ElNino Client</span><span className="font-mono text-amber-400">0 verified</span></div>
                </div>
                <div className="bg-[#11141A] border border-white/[0.08] rounded-xl p-2.5 space-y-1 text-[10px] font-mono text-[#939CAD]">
                  <div className="font-sans font-semibold text-[10.5px] text-[#E8ECF2]">*When hook export is absent</div>
                  <div>[Bridge] No fake RUNNING emitted</div>
                  <div>[DNS-Diag] Port 53 blocked (EACCES)</div>
                </div>
              </>
            )}

            {screen === 'probe' && (
              <>
                <div className="text-[17px] font-semibold text-[#E8ECF2]">Diagnostics</div>
                <div className="bg-[#11141A] border border-white/[0.08] rounded-xl p-3 space-y-2">
                  <div className="font-semibold text-[#E8ECF2]">Expected Socket Probes (Stock)</div>
                  {[
                    ['TCP :80 / :443', 'EACCES', 'text-red-400'],
                    ['TCP/UDP :53', 'EACCES', 'text-red-400'],
                    [`TCP :${httpPort}`, httpPort < 1024 ? 'EACCES' : 'BINDABLE', httpPort < 1024 ? 'text-red-400' : 'text-emerald-400'],
                    [`TCP :${httpsPort}`, httpsPort < 1024 ? 'EACCES' : 'BINDABLE', httpsPort < 1024 ? 'text-red-400' : 'text-emerald-400'],
                    [`UDP :${dnsPort}`, dnsPort < 1024 ? 'EACCES' : 'BINDABLE', dnsPort < 1024 ? 'text-red-400' : 'text-emerald-400'],
                  ].map(([p, st, color]) => (
                    <div key={p} className="flex items-center justify-between font-mono text-[10.5px] border-t border-white/[0.05] pt-1.5">
                      <span className="text-[#E8ECF2]">{p}</span>
                      <span className={color}>{st}</span>
                    </div>
                  ))}
                </div>
                <div className="bg-[#11141A] border border-white/[0.08] rounded-xl p-3 space-y-1 text-[10.5px]">
                  <div className="font-semibold text-[#E8ECF2]">RFC 1035 DNS Probes</div>
                  <div className="font-mono text-[#939CAD]">{ip}:53 (system dnsmasq)</div>
                  <div className="font-mono text-[#939CAD]">127.0.0.1:{dnsPort} (app socket)</div>
                </div>
                <div className="bg-[#11141A] border border-white/[0.08] rounded-xl p-3 space-y-1 text-[10.5px]">
                  <div className="font-semibold text-[#E8ECF2]">Observed Inbound Clients (Tier 3)</div>
                  <div className="text-amber-400">No external client observed yet.</div>
                  <div className="text-[#646E80]">Tags [EXTERNAL ELNINO] vs [EXTERNAL SELF-TEST].</div>
                </div>
              </>
            )}

            {screen === 'logs' && (
              <>
                <div className="text-[17px] font-semibold text-[#E8ECF2]">Service Logs</div>
                <div className="bg-[#11141A] border border-white/[0.08] rounded-xl p-3 space-y-2 font-mono text-[10.5px] leading-relaxed">
                  <div className="text-[#939CAD]">[INFO] Network: primary={ip} (ap0)</div>
                  <div className="text-[#939CAD]">[INFO] Assets: extracted filesDir/elnino-host</div>
                  <div className="text-amber-400">[WARN] Bridge: copy existing ElNino entry file or use self-test</div>
                  <div className="text-emerald-400">[INFO] TLS: generated ECDSA cert with SAN IP:{ip}</div>
                  <div className="text-[#939CAD]">[INFO] IPC: listening on 127.0.0.1:&lt;ephemeral&gt;</div>
                </div>
                <div className="text-[11px] text-[#646E80]">
                  Actual Android app streams real stdout, stderr, ErrnoException, DNS packets, and HTTP requests here.
                </div>
              </>
            )}

            {screen === 'settings' && (
              <>
                <div className="text-[17px] font-semibold text-[#E8ECF2]">Host Settings</div>
                <div className="bg-[#11141A] border border-white/[0.08] rounded-xl p-3 space-y-2.5 text-[11px]">
                  <div className="flex justify-between"><span className="text-[#939CAD]">Host Mode</span><span className="font-mono text-[#E8ECF2]">Original ElNino</span></div>
                  <div className="flex justify-between"><span className="text-[#939CAD]">Bind Host</span><span className="font-mono text-[#E8ECF2]">0.0.0.0</span></div>
                  <div className="flex justify-between"><span className="text-[#939CAD]">HTTPS Port</span><span className="font-mono text-[#E8ECF2]">{httpsPort}</span></div>
                  <div className="flex justify-between"><span className="text-[#939CAD]">HTTP Port</span><span className="font-mono text-[#E8ECF2]">{httpPort}</span></div>
                  <div className="flex justify-between"><span className="text-[#939CAD]">DNS Port</span><span className="font-mono text-[#E8ECF2]">{dnsPort}</span></div>
                  <div className="flex justify-between"><span className="text-[#939CAD]">Entry File</span><span className="font-mono text-[#E8ECF2]">tools/host.js</span></div>
                  <div className="flex justify-between"><span className="text-[#939CAD]">Wake & Wi-Fi Lock</span><span className="text-emerald-400">On</span></div>
                </div>
                <div className="bg-[#11141A] border border-white/[0.08] rounded-xl p-3 space-y-1">
                  <div className="font-semibold text-[#E8ECF2]">Import ElNino Folder (SAF)</div>
                  <div className="text-[10.5px] text-[#939CAD]">Pick directory via OpenDocumentTree and choose a nested .js entry file.</div>
                </div>
                <div className="bg-[#11141A] border border-white/[0.08] rounded-xl p-3 space-y-1">
                  <div className="font-semibold text-[#E8ECF2]">LocalOnlyHotspot Helper</div>
                  <div className="text-[10.5px] text-[#939CAD]">Optional Android API 26+ offline AP without mobile data.</div>
                </div>
              </>
            )}
          </div>

          {/* Bottom nav bar mock */}
          <div className="border-t border-white/[0.08] bg-[#0D1016] px-2 py-2.5 grid grid-cols-5 text-center text-[10px] text-[#939CAD]">
            <span className={screen === 'dashboard' ? 'text-blue-400 font-medium' : ''}>Dash</span>
            <span>Setup</span>
            <span className={screen === 'logs' ? 'text-blue-400 font-medium' : ''}>Logs</span>
            <span className={screen === 'probe' ? 'text-blue-400 font-medium' : ''}>Probe</span>
            <span className={screen === 'settings' ? 'text-blue-400 font-medium' : ''}>Config</span>
          </div>
        </div>
      </div>
    </div>
  );
}
