import { useState } from 'react';
import { Download } from 'lucide-react';
import ArchitectureView from './components/ArchitectureView';
import BuildGuideView from './components/BuildGuideView';
import ProjectExplorerView from './components/ProjectExplorerView';
import SetupAndPreviewView from './components/SetupAndPreviewView';
import {
  ALL_PROJECT_FILES,
  exportAndroidProjectZip,
  UserElNinoAsset,
} from './data/androidProject';

type MainTab = 'architecture' | 'files' | 'setup' | 'build';

const NAV_ITEMS: { id: MainTab; label: string }[] = [
  { id: 'architecture', label: 'Architecture' },
  { id: 'files', label: 'Project Files' },
  { id: 'setup', label: 'PS5 Setup' },
  { id: 'build', label: 'Build Guide' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<MainTab>('architecture');
  const [hotspotIp, setHotspotIp] = useState('192.168.43.1');
  const [ports, setPorts] = useState({ httpsPort: 8443, httpPort: 8080, dnsPort: 8053 });
  const [customAssets, setCustomAssets] = useState<UserElNinoAsset[]>([]);
  const [entryFile, setEntryFile] = useState('tools/host.js');
  const [isExporting, setIsExporting] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);

  const handleAddAssets = async (fileList: FileList | File[]) => {
    const incoming: UserElNinoAsset[] = [];
    const arr = Array.from(fileList);
    for (const file of arr) {
      const rawRel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
      // Ignore .git or node_modules when importing an entire directory.
      if (/(^|\/)(\.git|node_modules)\//.test(rawRel)) continue;
      // Strip the single selected root folder prefix so "my-elnino/tools/host.js" becomes "tools/host.js".
      const cleanRel = rawRel.includes('/') && (file as File & { webkitRelativePath?: string }).webkitRelativePath
        ? rawRel.slice(rawRel.indexOf('/') + 1)
        : rawRel;
      const buf = new Uint8Array(await file.arrayBuffer());
      incoming.push({ relativePath: cleanRel.replace(/\\/g, '/'), size: file.size, data: buf });
    }
    setCustomAssets((prev) => {
      const map = new Map(prev.map((a) => [a.relativePath, a]));
      for (const item of incoming) map.set(item.relativePath, item);
      return Array.from(map.values());
    });
  };

  const handleDownloadZip = async () => {
    setIsExporting(true);
    setExportNotice(null);
    try {
      const blob = await exportAndroidProjectZip({
        customAssets,
        entryFile,
        customConfig: {
          dnsPortEnv: 'DNS_PORT',
          httpsPortEnv: 'HTTPS_PORT',
          httpPortEnv: 'HTTP_PORT',
          hostEnv: 'HOST',
          certPathEnv: 'SSL_CERT_PATH',
          keyPathEnv: 'SSL_KEY_PATH',
        },
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = customAssets.length > 0 ? 'ElNinoHost-with-assets.zip' : 'ElNinoHost-AndroidStudio.zip';
      a.click();
      URL.revokeObjectURL(url);
      setExportNotice(
        customAssets.length > 0
          ? `Exported ${ALL_PROJECT_FILES.length} project files + ${customAssets.length} ElNino files`
          : `Exported ${ALL_PROJECT_FILES.length} Android Studio files`
      );
      setTimeout(() => setExportNotice(null), 4000);
    } catch {
      setExportNotice('ZIP packaging failed in this browser context.');
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#090B0E] text-[#E8ECF2] flex flex-col">
      {/* Strict 3-zone top bar contract */}
      <header className="sticky top-0 z-30 bg-[#090B0E]/92 backdrop-blur-md border-b border-white/[0.08]">
        <div className="max-w-[1400px] mx-auto px-5 md:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single text brand wordmark */}
          <button
            onClick={() => setActiveTab('architecture')}
            className="text-[17px] font-semibold tracking-tight text-[#E8ECF2] whitespace-nowrap shrink-0 cursor-pointer"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            ElNino Host
          </button>

          {/* Zone 2: 4 concise single-line nav links */}
          <nav className="hidden md:flex items-center gap-7 text-[14px]" aria-label="Primary navigation">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1 whitespace-nowrap shrink-0 transition-colors cursor-pointer border-b ${
                    active
                      ? 'text-[#E8ECF2] font-medium border-blue-500'
                      : 'text-[#939CAD] hover:text-[#E8ECF2] border-transparent'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action */}
          <div className="shrink-0">
            <button
              onClick={handleDownloadZip}
              disabled={isExporting}
              className="inline-flex items-center gap-2 px-4 py-2 text-[13px] font-medium text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              {isExporting ? 'Exporting…' : 'Download ZIP'}
            </button>
          </div>
        </div>

        {/* Compact mobile tab strip */}
        <nav className="md:hidden px-4 pb-2 flex items-center gap-1 overflow-x-auto" aria-label="Mobile navigation">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`px-3 py-1.5 text-[12.5px] font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                  active ? 'bg-[#171B22] text-[#E8ECF2]' : 'text-[#939CAD]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1400px] w-full mx-auto px-5 md:px-8 py-8 md:py-10">
        {exportNotice && (
          <div className="mb-6 text-[13px] text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 rounded-lg px-4 py-2.5">
            {exportNotice}
          </div>
        )}

        {activeTab === 'architecture' && (
          <ArchitectureView
            hotspotIp={hotspotIp}
            httpsPort={ports.httpsPort}
            httpPort={ports.httpPort}
            dnsPort={ports.dnsPort}
            onHotspotIpChange={setHotspotIp}
            onNavigateTab={setActiveTab}
          />
        )}

        {activeTab === 'files' && (
          <ProjectExplorerView
            customAssets={customAssets}
            entryFile={entryFile}
            onAddAssets={handleAddAssets}
            onClearAssets={() => setCustomAssets([])}
            onEntryFileChange={setEntryFile}
            onDownloadZip={handleDownloadZip}
            isExporting={isExporting}
          />
        )}

        {activeTab === 'setup' && (
          <SetupAndPreviewView
            hotspotIp={hotspotIp}
            httpsPort={ports.httpsPort}
            httpPort={ports.httpPort}
            dnsPort={ports.dnsPort}
            onPortsChange={setPorts}
          />
        )}

        {activeTab === 'build' && <BuildGuideView />}
      </main>

      {/* Quiet minimal footer */}
      <footer className="border-t border-white/[0.08] py-5">
        <div className="max-w-[1400px] mx-auto px-5 md:px-8 flex flex-col sm:flex-row items-center justify-between gap-2 text-[12px] text-[#646E80]">
          <span>ElNino Host · Kotlin / Jetpack Compose / Embedded Node.js (ARM64)</span>
          <span>Offline Android Studio project · {ALL_PROJECT_FILES.length} source files</span>
        </div>
      </footer>
    </div>
  );
}
