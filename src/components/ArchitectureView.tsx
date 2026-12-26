import { useState } from 'react';
import { Check, AlertTriangle, XCircle } from 'lucide-react';

type NetworkMode = 'unrooted' | 'privileged' | 'router' | 'vpn';

interface ArchitectureViewProps {
  hotspotIp: string;
  httpsPort: number;
  httpPort: number;
  dnsPort: number;
  onHotspotIpChange: (ip: string) => void;
  onNavigateTab: (tab: 'files' | 'setup' | 'build') => void;
}

interface ModeSpec {
  id: NetworkMode;
  label: string;
  outcome: 'Supported' | 'Blocked' | 'Workaround';
  headline: string;
  summary: string;
  ps5DnsPath: string;
  ps5HttpsPath: string;
  kernelNote: string;
  dnsBlocked: boolean;
  httpsBlocked: boolean;
  vpnBypass: boolean;
  routerDnat: boolean;
}

const FEASIBILITY_ROWS = [
  {
    feature: 'Embedded Node.js (ARM64, offline)',
    status: 'Supported' as const,
    detail: 'Bundled libnode.so loaded via JNI inside ForegroundService. Requires 16 KB ELF page alignment on Android 15–17.',
  },
  {
    feature: 'HTTPS / HTTP static & exploit serving',
    status: 'Supported' as const,
    detail: 'Runs unmodified ElNino file server on unprivileged TCP ports (default 8443 HTTPS, 8080 HTTP).',
  },
  {
    feature: 'DNS server process inside APK',
    status: 'Conditional' as const,
    detail: 'Binds cleanly on unprivileged UDP port (default 8053). Testable with dig -p 8053, but PS5 only queries UDP 53.',
  },
  {
    feature: 'Hotspot / LAN IP detection',
    status: 'Supported' as const,
    detail: 'Scans ap*, swlan*, wlan*, softap*, rndis* IPv4 interfaces reliably with zero root or Shizuku.',
  },
  {
    feature: 'Offline self-signed TLS certificates',
    status: 'Supported' as const,
    detail: 'BouncyCastle ECDSA P-256 cert generated on-device with live IP SANs and manuals.playstation.net.',
  },
  {
    feature: 'Bind TCP ports 80 / 443 directly',
    status: 'Blocked' as const,
    detail: 'Android kernel/SELinux enforces CAP_NET_BIND_SERVICE for ports < 1024; throws BindException: EACCES.',
  },
  {
    feature: 'Bind UDP/TCP port 53 directly',
    status: 'Blocked' as const,
    detail: 'Throws EACCES on unrooted devices and collides with Android’s built-in hotspot dnsmasq proxy on port 53.',
  },
  {
    feature: 'Intercept hotspot clients via VpnService',
    status: 'Blocked' as const,
    detail: 'tun0 only captures originating on-device app traffic. Tethered PS5 packets bypass tun0 via kernel forwarding.',
  },
  {
    feature: 'Override hotspot DHCP Option 6 (DNS port)',
    status: 'Blocked' as const,
    detail: 'No public Android API lets apps alter DHCP DNS IP or supply a non-53 port to tethered clients.',
  },
];

export default function ArchitectureView({
  hotspotIp,
  httpsPort,
  httpPort,
  dnsPort,
  onHotspotIpChange,
  onNavigateTab,
}: ArchitectureViewProps) {
  const [mode, setMode] = useState<NetworkMode>('unrooted');
  const ip = hotspotIp.trim() || '192.168.43.1';

  const modes: Record<NetworkMode, ModeSpec> = {
    unrooted: {
      id: 'unrooted',
      label: 'Unrooted Stock',
      outcome: 'Supported',
      headline: 'Phone hosts ElNino on unprivileged ports (8443 / 8080 / 8053)',
      summary:
        'Embedded Node.js binds cleanly inside the APK without root or Shizuku. Another device can reach the HTTPS server and query DNS on port ' +
        dnsPort +
        ', but the PS5 cannot be auto-redirected over the stock phone hotspot alone because port 53 and port 443 are kernel-restricted.',
      ps5DnsPath: `PS5 UDP :53 → System dnsmasq (cannot reach :${dnsPort})`,
      ps5HttpsPath: `Direct URL https://${ip}:${httpsPort}/ or http://${ip}:${httpPort}/`,
      kernelNote: 'Unprivileged ports (>= 1024) pass SELinux inet socket policy with zero special permissions.',
      dnsBlocked: false,
      httpsBlocked: false,
      vpnBypass: false,
      routerDnat: false,
    },
    privileged: {
      id: 'privileged',
      label: 'Try Ports 53 / 443',
      outcome: 'Blocked',
      headline: 'Kernel returns EACCES and port 53 collides with hotspot dnsmasq',
      summary:
        'ElNino Host never fakes success. If you enter port 53, 80, or 443 in Settings, PortProbe and Node.js surface the real ErrnoException (EACCES / EADDRINUSE) directly in the dashboard and log viewer.',
      ps5DnsPath: 'UDP :53 → BindException: EACCES (Permission denied)',
      ps5HttpsPath: 'TCP :443 → BindException: EACCES (Permission denied)',
      kernelNote: 'CAP_NET_BIND_SERVICE is stripped from untrusted_app domains in Android 8–17.',
      dnsBlocked: true,
      httpsBlocked: true,
      vpnBypass: false,
      routerDnat: false,
    },
    router: {
      id: 'router',
      label: 'LAN Router DNAT',
      outcome: 'Workaround',
      headline: 'Unrooted phone + pocket/home router forwarding 53 & 443',
      summary:
        'Connect both OnePlus 13R and PS5 to a small router (e.g. OpenWrt / GL.iNet) offline. The router listens on standard port 53 and 443 and forwards traffic to the phone’s unprivileged ports while the phone runs the unmodified ElNino Node.js host.',
      ps5DnsPath: `PS5 UDP :53 → Router DNAT → ${ip}:${dnsPort}`,
      ps5HttpsPath: `PS5 TCP :443 → Router DNAT → ${ip}:${httpsPort}`,
      kernelNote: 'No root or Shizuku needed on the OnePlus 13R; router handles privileged port translation.',
      dnsBlocked: false,
      httpsBlocked: false,
      vpnBypass: false,
      routerDnat: true,
    },
    vpn: {
      id: 'vpn',
      label: 'VpnService Myth',
      outcome: 'Blocked',
      headline: 'VpnService cannot intercept hotspot-tethered PS5 traffic',
      summary:
        'Creating a local tun0 interface only routes sockets owned by apps running on the phone itself. Android’s kernel tethering tables forward ap0/swlan0 packets directly without ever traversing tun0.',
      ps5DnsPath: 'PS5 → ap0/swlan0 → Kernel tetherctrl_FORWARD (bypasses tun0)',
      ps5HttpsPath: 'tun0 only observes OnePlus 13R local apps, not PS5',
      kernelNote: 'Unrooted apps cannot modify ip rule, iptables, or nftables forwarding chains.',
      dnsBlocked: true,
      httpsBlocked: true,
      vpnBypass: true,
      routerDnat: false,
    },
  };

  const active = modes[mode];

  return (
    <div className="space-y-10">
      {/* Compact editorial hero */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-end border-b border-white/[0.08] pb-8">
        <div className="lg:col-span-8 space-y-4">
          <p className="text-[13px] text-[#939CAD] tracking-wide">
            OnePlus 13R · Android 17 (min API 26) · ARM64-v8a · No Root / No Shizuku
          </p>
          <h1 className="text-[clamp(2rem,3.6vw,3rem)] font-semibold leading-[1.12] tracking-tight text-[#E8ECF2] max-w-3xl">
            Native Kotlin wrapper and honest networking blueprint for ElNino Host
          </h1>
          <p className="text-[15px] leading-relaxed text-[#939CAD] max-w-2xl">
            Packages an embedded ARM64 Node.js runtime (<code className="text-[#E8ECF2] text-[13px]">libnode.so</code>) inside an offline Android Studio project so your existing ElNino DNS and file-serving code runs verbatim inside a sticky foreground service—with transparent reporting of every stock Android port limit.
          </p>
        </div>

        <div className="lg:col-span-4 flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-3">
          <div className="w-full sm:w-auto lg:w-full max-w-xs">
            <label htmlFor="hotspot-ip-input" className="block text-[12px] text-[#939CAD] mb-1.5">
              Preview hotspot / LAN IP
            </label>
            <input
              id="hotspot-ip-input"
              type="text"
              value={hotspotIp}
              onChange={(e) => onHotspotIpChange(e.target.value)}
              placeholder="192.168.43.1"
              className="w-full rounded-lg bg-[#11141A] border border-white/[0.1] px-3 py-2 text-[14px] font-mono text-[#E8ECF2] focus:outline-none focus:border-blue-500 transition-colors"
            />
          </div>
          <div className="flex items-center gap-4 text-[13px]">
            <button
              onClick={() => onNavigateTab('files')}
              className="text-blue-400 hover:text-blue-300 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Browse project files
            </button>
            <span className="text-white/20" aria-hidden="true">·</span>
            <button
              onClick={() => onNavigateTab('build')}
              className="text-[#939CAD] hover:text-[#E8ECF2] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Read build steps
            </button>
          </div>
        </div>
      </section>

      {/* Interactive Networking Solution Explorer */}
      <section className="space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-[20px] font-semibold text-[#E8ECF2]">Networking Topology & Constraint Explorer</h2>
            <p className="text-[13px] text-[#939CAD] mt-0.5">
              Compare how stock Android handles DNS, HTTPS, and tethering across each unrooted approach.
            </p>
          </div>

          <div
            className="flex items-center gap-1 p-1 bg-[#11141A] border border-white/[0.08] rounded-lg overflow-x-auto"
            role="tablist"
            aria-label="Networking approach"
          >
            {(Object.keys(modes) as NetworkMode[]).map((key) => {
              const selected = mode === key;
              return (
                <button
                  key={key}
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setMode(key)}
                  className={`px-3 py-1.5 text-[12px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    selected
                      ? 'bg-[#1E2430] text-[#E8ECF2]'
                      : 'text-[#939CAD] hover:text-[#E8ECF2]'
                  }`}
                >
                  {modes[key].label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Diagram + Analysis Split */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Interactive SVG Diagram */}
          <div className="lg:col-span-7 bg-[#11141A] border border-white/[0.08] rounded-xl p-5 flex flex-col justify-between">
            <div className="flex items-center justify-between text-[12px] text-[#939CAD] mb-3">
              <span>Packet Flow Diagram ({active.label})</span>
              <span className="font-mono text-[#E8ECF2]">PS5 Connectivity: Not Verified</span>
            </div>

            <svg
              viewBox="0 0 720 310"
              className="w-full h-auto"
              role="img"
              aria-label={`Network packet flow diagram for ${active.label}`}
            >
              <defs>
                <marker id="arrowBlue" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                  <path d="M0,1 L7,4 L0,7 Z" fill="#3B82F6" />
                </marker>
                <marker id="arrowGreen" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                  <path d="M0,1 L7,4 L0,7 Z" fill="#10B981" />
                </marker>
                <marker id="arrowRed" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                  <path d="M0,1 L7,4 L0,7 Z" fill="#EF4444" />
                </marker>
                <marker id="arrowAmber" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
                  <path d="M0,1 L7,4 L0,7 Z" fill="#F59E0B" />
                </marker>
              </defs>

              {/* Node 1: PS5 Console */}
              <rect x="18" y="88" width="150" height="128" rx="10" fill="#161A22" stroke="rgba(255,255,255,0.12)" />
              <text x="93" y="122" textAnchor="middle" fill="#E8ECF2" fontSize="14" fontWeight="600" fontFamily="Plus Jakarta Sans, sans-serif">
                PS5 Console
              </text>
              <text x="93" y="144" textAnchor="middle" fill="#939CAD" fontSize="11" fontFamily="JetBrains Mono, monospace">
                User’s Guide / Web
              </text>
              <line x1="34" y1="158" x2="152" y2="158" stroke="rgba(255,255,255,0.08)" />
              <text x="93" y="178" textAnchor="middle" fill="#939CAD" fontSize="11" fontFamily="JetBrains Mono, monospace">
                DNS → UDP :53
              </text>
              <text x="93" y="198" textAnchor="middle" fill="#939CAD" fontSize="11" fontFamily="JetBrains Mono, monospace">
                HTTPS → TCP :443
              </text>

              {/* Middle Node: Router / Hotspot / Kernel */}
              {active.routerDnat ? (
                <>
                  <rect x="255" y="88" width="170" height="128" rx="10" fill="#161A22" stroke="rgba(245,158,11,0.5)" />
                  <text x="340" y="122" textAnchor="middle" fill="#F59E0B" fontSize="13" fontWeight="600" fontFamily="Plus Jakarta Sans, sans-serif">
                    Travel / LAN Router
                  </text>
                  <text x="340" y="144" textAnchor="middle" fill="#939CAD" fontSize="11" fontFamily="JetBrains Mono, monospace">
                    DNAT Port Forward
                  </text>
                  <line x1="271" y1="158" x2="409" y2="158" stroke="rgba(255,255,255,0.08)" />
                  <text x="340" y="178" textAnchor="middle" fill="#E8ECF2" fontSize="11" fontFamily="JetBrains Mono, monospace">
                    :53 → :{dnsPort}
                  </text>
                  <text x="340" y="198" textAnchor="middle" fill="#E8ECF2" fontSize="11" fontFamily="JetBrains Mono, monospace">
                    :443 → :{httpsPort}
                  </text>
                </>
              ) : (
                <>
                  <rect x="255" y="42" width="170" height="220" rx="10" fill="#161A22" stroke="rgba(255,255,255,0.12)" />
                  <text x="340" y="70" textAnchor="middle" fill="#E8ECF2" fontSize="13" fontWeight="600" fontFamily="Plus Jakarta Sans, sans-serif">
                    Android Kernel
                  </text>
                  <text x="340" y="88" textAnchor="middle" fill="#939CAD" fontSize="11" fontFamily="JetBrains Mono, monospace">
                    ap0 / swlan0 · SELinux
                  </text>
                  <line x1="271" y1="100" x2="409" y2="100" stroke="rgba(255,255,255,0.08)" />

                  <rect x="271" y="114" width="138" height="36" rx="6" fill="#0F1218" stroke="rgba(239,68,68,0.4)" />
                  <text x="340" y="130" textAnchor="middle" fill="#EF4444" fontSize="10" fontWeight="600" fontFamily="JetBrains Mono, monospace">
                    dnsmasq owns :53
                  </text>
                  <text x="340" y="143" textAnchor="middle" fill="#939CAD" fontSize="10" fontFamily="JetBrains Mono, monospace">
                    Ports &lt;1024: EACCES
                  </text>

                  <rect x="271" y="164" width="138" height="36" rx="6" fill="#0F1218" stroke={active.vpnBypass ? 'rgba(239,68,68,0.6)' : 'rgba(255,255,255,0.08)'} />
                  <text x="340" y="180" textAnchor="middle" fill={active.vpnBypass ? '#EF4444' : '#939CAD'} fontSize="10" fontWeight="600" fontFamily="JetBrains Mono, monospace">
                    {active.vpnBypass ? 'tun0 BYPASSED' : 'tetherctrl_FORWARD'}
                  </text>
                  <text x="340" y="193" textAnchor="middle" fill="#646E80" fontSize="10" fontFamily="JetBrains Mono, monospace">
                    No root iptables
                  </text>

                  <rect x="271" y="214" width="138" height="34" rx="6" fill="#0F1218" stroke="rgba(16,185,129,0.35)" />
                  <text x="340" y="235" textAnchor="middle" fill="#10B981" fontSize="10" fontWeight="600" fontFamily="JetBrains Mono, monospace">
                    Ports &gt;=1024 OK
                  </text>
                </>
              )}

              {/* Right Node: OnePlus 13R ElNinoHost APK */}
              <rect x="506" y="42" width="196" height="220" rx="10" fill="#161A22" stroke="rgba(59,130,246,0.4)" />
              <text x="604" y="70" textAnchor="middle" fill="#E8ECF2" fontSize="13" fontWeight="600" fontFamily="Plus Jakarta Sans, sans-serif">
                ElNinoHost APK
              </text>
              <text x="604" y="88" textAnchor="middle" fill="#939CAD" fontSize="11" fontFamily="JetBrains Mono, monospace">
                {ip}
              </text>
              <line x1="522" y1="100" x2="686" y2="100" stroke="rgba(255,255,255,0.08)" />

              <rect x="522" y="114" width="164" height="44" rx="6" fill="#0F1218" stroke="rgba(255,255,255,0.08)" />
              <text x="604" y="133" textAnchor="middle" fill="#E8ECF2" fontSize="11" fontWeight="600" fontFamily="JetBrains Mono, monospace">
                ForegroundService
              </text>
              <text x="604" y="149" textAnchor="middle" fill="#939CAD" fontSize="10" fontFamily="JetBrains Mono, monospace">
                Kotlin + IPC 127.0.0.1
              </text>

              <rect x="522" y="170" width="164" height="78" rx="6" fill="#0F1218" stroke="rgba(59,130,246,0.3)" />
              <text x="604" y="189" textAnchor="middle" fill="#3B82F6" fontSize="11" fontWeight="600" fontFamily="JetBrains Mono, monospace">
                libnode.so (arm64)
              </text>
              <text x="604" y="207" textAnchor="middle" fill={active.dnsBlocked ? '#EF4444' : '#10B981'} fontSize="10" fontFamily="JetBrains Mono, monospace">
                DNS UDP :{active.dnsBlocked ? '53 FAIL' : dnsPort}
              </text>
              <text x="604" y="223" textAnchor="middle" fill={active.httpsBlocked ? '#EF4444' : '#10B981'} fontSize="10" fontFamily="JetBrains Mono, monospace">
                HTTPS TCP :{active.httpsBlocked ? '443 FAIL' : httpsPort}
              </text>
              <text x="604" y="239" textAnchor="middle" fill="#939CAD" fontSize="10" fontFamily="JetBrains Mono, monospace">
                HTTP TCP :{httpPort}
              </text>

              {/* Edges: PS5 -> Middle */}
              <line
                x1="168" y1="132" x2="253" y2="132"
                stroke={active.dnsBlocked ? '#EF4444' : active.routerDnat ? '#F59E0B' : '#3B82F6'}
                strokeWidth="2"
                markerEnd={active.dnsBlocked ? 'url(#arrowRed)' : active.routerDnat ? 'url(#arrowAmber)' : 'url(#arrowBlue)'}
              />
              <text x="210" y="124" textAnchor="middle" fill="#939CAD" fontSize="10" fontFamily="JetBrains Mono, monospace">
                UDP :53
              </text>

              <line
                x1="168" y1="184" x2="253" y2="184"
                stroke={active.httpsBlocked ? '#EF4444' : active.routerDnat ? '#F59E0B' : '#10B981'}
                strokeWidth="2"
                strokeDasharray={active.routerDnat ? undefined : '4 3'}
                markerEnd={active.httpsBlocked ? 'url(#arrowRed)' : active.routerDnat ? 'url(#arrowAmber)' : 'url(#arrowGreen)'}
              />
              <text x="210" y="200" textAnchor="middle" fill="#939CAD" fontSize="10" fontFamily="JetBrains Mono, monospace">
                {active.routerDnat ? 'TCP :443' : `:${httpsPort}`}
              </text>

              {/* Edges: Middle -> APK */}
              <line
                x1="425" y1="132" x2="504" y2="202"
                stroke={active.dnsBlocked ? '#EF4444' : active.routerDnat ? '#F59E0B' : '#939CAD'}
                strokeWidth="2"
                strokeDasharray={active.dnsBlocked ? '4 4' : undefined}
                markerEnd={active.dnsBlocked ? 'url(#arrowRed)' : active.routerDnat ? 'url(#arrowAmber)' : 'url(#arrowBlue)'}
              />
              <line
                x1="425" y1="226" x2="504" y2="226"
                stroke={active.httpsBlocked ? '#EF4444' : '#10B981'}
                strokeWidth="2"
                markerEnd={active.httpsBlocked ? 'url(#arrowRed)' : 'url(#arrowGreen)'}
              />

              {/* Bottom legend note */}
              <text x="18" y="294" fill="#646E80" fontSize="11" fontFamily="DM Sans, sans-serif">
                {active.vpnBypass
                  ? 'Red dashed path: kernel forwarding sends tethered client frames around tun0.'
                  : active.routerDnat
                  ? 'Amber path: router translates privileged PS5 ports to unprivileged Android ports.'
                  : active.dnsBlocked
                  ? 'Red path: stock Android refuses bind(<1024) with EACCES.'
                  : 'Green path: unprivileged Node.js sockets bind cleanly offline with zero root.'}
              </text>
            </svg>
          </div>

          {/* Honest Assessment Panel */}
          <div className="lg:col-span-5 bg-[#11141A] border border-white/[0.08] rounded-xl p-6 flex flex-col justify-between space-y-5">
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-[12px]">
                {active.outcome === 'Supported' && (
                  <span className="inline-flex items-center gap-1.5 text-emerald-400 font-medium">
                    <Check className="w-3.5 h-3.5" /> Unrooted Android Supported
                  </span>
                )}
                {active.outcome === 'Workaround' && (
                  <span className="inline-flex items-center gap-1.5 text-amber-400 font-medium">
                    <AlertTriangle className="w-3.5 h-3.5" /> No-Root Hardware Workaround
                  </span>
                )}
                {active.outcome === 'Blocked' && (
                  <span className="inline-flex items-center gap-1.5 text-red-400 font-medium">
                    <XCircle className="w-3.5 h-3.5" /> Blocked on Stock Android
                  </span>
                )}
              </div>

              <h3 className="text-[17px] font-semibold text-[#E8ECF2] leading-snug">
                {active.headline}
              </h3>
              <p className="text-[14px] leading-relaxed text-[#939CAD]">
                {active.summary}
              </p>
            </div>

            <div className="space-y-3 pt-4 border-t border-white/[0.08] text-[13px]">
              <div>
                <div className="text-[#646E80] text-[12px] mb-1">DNS Packet Path</div>
                <div className="font-mono text-[12px] text-[#E8ECF2] break-all">{active.ps5DnsPath}</div>
              </div>
              <div>
                <div className="text-[#646E80] text-[12px] mb-1">HTTPS / HTTP Path</div>
                <div className="font-mono text-[12px] text-[#E8ECF2] break-all">{active.ps5HttpsPath}</div>
              </div>
              <div>
                <div className="text-[#646E80] text-[12px] mb-1">Android Kernel Constraint</div>
                <div className="text-[13px] text-[#939CAD]">{active.kernelNote}</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Capability / Feasibility Matrix */}
      <section className="space-y-4">
        <div>
          <h2 className="text-[20px] font-semibold text-[#E8ECF2]">Stock Unrooted Android Capability Matrix</h2>
          <p className="text-[13px] text-[#939CAD] mt-0.5">
            Exact breakdown for OnePlus 13R running Android 17 (minimum Android 8.0) without root, Shizuku, or laptop dependency.
          </p>
        </div>

        <div className="bg-[#11141A] border border-white/[0.08] rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/[0.08] text-[12px] text-[#939CAD]">
                  <th className="py-3 px-4 font-medium">Capability</th>
                  <th className="py-3 px-4 font-medium w-[140px]">Stock Android</th>
                  <th className="py-3 px-4 font-medium">Engineering Explanation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06] text-[13px]">
                {FEASIBILITY_ROWS.map((row) => (
                  <tr key={row.feature} className="hover:bg-white/[0.02] transition-colors">
                    <td className="py-3 px-4 text-[#E8ECF2] font-medium whitespace-nowrap">{row.feature}</td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      {row.status === 'Supported' && (
                        <span className="text-emerald-400 font-medium">Supported</span>
                      )}
                      {row.status === 'Conditional' && (
                        <span className="text-amber-400 font-medium">Conditional</span>
                      )}
                      {row.status === 'Blocked' && (
                        <span className="text-red-400 font-medium">Blocked by OS</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-[#939CAD] leading-relaxed">{row.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Module Architecture Overview */}
      <section className="space-y-4">
        <h2 className="text-[20px] font-semibold text-[#E8ECF2]">Modular Android Project Architecture</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
          {[
            {
              index: '01',
              title: 'Compose UI Layer',
              files: 'Dashboard, Setup, Logs, Diagnostics, Settings',
              note: 'Material 3 obsidian dark UI with independent HTTP/HTTPS/DNS controls, hotspot state, and live logs.',
            },
            {
              index: '02',
              title: 'Foreground Host Service',
              files: 'ElNinoForegroundService · ServiceStateHolder',
              note: 'specialUse FGS owning HotspotMonitor, WakeLock/WifiLock, and auto TLS SAN refresh.',
            },
            {
              index: '03',
              title: 'Embedded Node Bridge',
              files: 'JNI C++ · NodeRuntimeBridge · android-bridge.js',
              note: 'Queues cold-boot IPC commands, redirects native stdout/stderr, and tracks real client IPs.',
            },
            {
              index: '04',
              title: 'DNS & 3-Tier Diagnostics',
              files: 'HotspotMonitor · DnsDiagnosticsEngine · ConnectivityTester',
              note: 'Raw RFC 1035 DNS queries, WIFI_AP_STATE_CHANGED tracking, and strict Tier 1 / 2 / 3 checks.',
            },
          ].map((mod) => (
            <div
              key={mod.index}
              className="bg-[#11141A] border border-white/[0.08] rounded-xl p-5 flex flex-col gap-2.5"
            >
              <span className="text-[12px] font-mono text-[#646E80]">{mod.index}</span>
              <h3 className="text-[15px] font-semibold text-[#E8ECF2]">{mod.title}</h3>
              <p className="text-[12px] font-mono text-[#939CAD]">{mod.files}</p>
              <p className="text-[13px] text-[#939CAD] leading-relaxed mt-1">{mod.note}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Real Audit Fixes Applied */}
      <section className="space-y-4">
        <div>
          <h2 className="text-[20px] font-semibold text-[#E8ECF2]">Project Audit Fixes Applied</h2>
          <p className="text-[13px] text-[#939CAD] mt-0.5">
            Real issues found across Kotlin, Gradle, AndroidManifest, JNI C++, and Node.js bridge files and fixed in this revision.
          </p>
        </div>
        <div className="bg-[#11141A] border border-white/[0.08] rounded-xl divide-y divide-white/[0.06]">
          {[
            ['android-bridge.js', 'Eliminated false RUNNING status in passthrough mode. Only reports RUNNING after listen callback resolves; reports UNSUPPORTED if hook missing and ERROR if file missing.'],
            ['bridge-selftest.js', 'Strictly isolated SELF-TEST MODE with isOriginalElNino: false and separate client attribution so self-test results never count as ElNino proof.'],
            ['NodeRuntimeBridge.kt', 'Full lifecycle state machine (IDLE / STARTING / READY / IPC_DISCONNECTED / EXITED_RESTART_REQUIRED / MISSING_LIBNODE), coalesced bounded queue, and stale-state invalidation.'],
            ['AssetExtractor.kt', 'Supports nested entry paths (e.g. tools/host.js), rejects .. traversal, discovers .js files, and imports folders on-device via Android SAF OpenDocumentTree.'],
            ['app/build.gradle.kts', 'Moved Kotlin 2.1 compilerOptions outside android { }, added BuildConfig.IS_STUB_BUILD, DocumentFile dependency, and elnino.allowStubBuild=false default.'],
            ['CMakeLists.txt', 'Refuses to silently emit a stub APK (FATAL_ERROR) when libnode.so or node.h is missing unless -Pelnino.allowStubBuild=true is passed explicitly.'],
            ['native-node-bridge.cpp', 'Added EINTR-safe stdout/stderr pipe threads, #include <cstdio>/<cerrno>, hasNodeBeenStarted(), and hasNodeExited() native ground-truth queries.'],
            ['AndroidManifest.xml', 'Removed deprecated android:extractNativeLibs attribute so Gradle packaging.jniLibs.useLegacyPackaging is the single source of truth.'],
          ].map(([file, fix]) => (
            <div key={file} className="px-5 py-3.5 grid grid-cols-1 md:grid-cols-12 gap-2 text-[13px]">
              <span className="md:col-span-3 font-mono text-[#E8ECF2]">{file}</span>
              <span className="md:col-span-9 text-[#939CAD] leading-relaxed">{fix}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
