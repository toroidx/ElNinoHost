import { useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, FileCode, FolderUp, Search, Trash2 } from 'lucide-react';
import {
  ALL_PROJECT_FILES,
  FILE_CATEGORIES,
  FileCategory,
  ProjectFile,
  UserElNinoAsset,
} from '../data/androidProject';

interface ProjectExplorerViewProps {
  customAssets: UserElNinoAsset[];
  entryFile: string;
  onAddAssets: (files: FileList | File[]) => void;
  onClearAssets: () => void;
  onEntryFileChange: (name: string) => void;
  onDownloadZip: () => void;
  isExporting: boolean;
}

export default function ProjectExplorerView({
  customAssets,
  entryFile,
  onAddAssets,
  onClearAssets,
  onEntryFileChange,
  onDownloadZip,
  isExporting,
}: ProjectExplorerViewProps) {
  const [selectedCategory, setSelectedCategory] = useState<'All' | FileCategory>('All');
  const [query, setQuery] = useState('');
  const [activePath, setActivePath] = useState<string>(ALL_PROJECT_FILES[0].path);
  const [copied, setCopied] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);

  const filteredFiles = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ALL_PROJECT_FILES.filter((f) => {
      const catOk = selectedCategory === 'All' || f.category === selectedCategory;
      const qOk =
        !q ||
        f.path.toLowerCase().includes(q) ||
        f.description.toLowerCase().includes(q) ||
        f.content.toLowerCase().includes(q);
      return catOk && qOk;
    });
  }, [selectedCategory, query]);

  const activeFile: ProjectFile =
    ALL_PROJECT_FILES.find((f) => f.path === activePath) ?? filteredFiles[0] ?? ALL_PROJECT_FILES[0];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Fallback ignored inside restricted iframes
    }
  };

  const handleDownloadSingle = () => {
    const blob = new Blob([activeFile.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = activeFile.path.split('/').pop() || 'file.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  const totalBytes = customAssets.reduce((sum, a) => sum + a.size, 0);
  const lineCount = activeFile.content.split('\n').length;
  const attachedJsPaths = customAssets
    .map((a) => a.relativePath)
    .filter((p) => p.toLowerCase().endsWith('.js'))
    .sort();
  const normalizedEntry = entryFile.trim().replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '');
  const entryValid =
    customAssets.length > 0 &&
    normalizedEntry.length > 0 &&
    !normalizedEntry.includes('..') &&
    customAssets.some((a) => a.relativePath === normalizedEntry);

  return (
    <div className="space-y-6">
      {/* Unmodified ElNino Node.js Drop-in Bundler */}
      <section className="bg-[#11141A] border border-white/[0.08] rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-2 max-w-2xl">
          <h2 className="text-[16px] font-semibold text-[#E8ECF2]">
            Import original ElNino directory (nested paths supported)
          </h2>
          <p className="text-[13px] text-[#939CAD] leading-relaxed">
            Import your full ElNino directory verbatim—including nested entry files like <code className="text-[#E8ECF2]">tools/host.js</code>—into{' '}
            <code className="text-[#E8ECF2]">app/src/main/assets/elnino-host/</code> inside your downloaded ZIP. Nothing leaves your browser.
          </p>
          {customAssets.length > 0 && (
            <div className="space-y-2 pt-1">
              <div className="flex flex-wrap items-center gap-3 text-[12px] font-mono text-emerald-400">
                <span>{customAssets.length} files attached</span>
                <span className="text-white/20" aria-hidden="true">·</span>
                <span>{(totalBytes / 1024).toFixed(1)} KB</span>
                <span className="text-white/20" aria-hidden="true">·</span>
                <span className={entryValid ? 'text-emerald-400' : 'text-amber-400'}>
                  {entryValid ? `Entry verified: ${normalizedEntry}` : 'Select or enter a valid entry .js path'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[12px]">
                <input
                  type="text"
                  list="elnino-js-entries"
                  value={entryFile}
                  onChange={(e) => onEntryFileChange(e.target.value)}
                  placeholder="tools/host.js"
                  className="bg-[#090B0E] border border-white/[0.12] rounded px-2.5 py-1 text-[#E8ECF2] font-mono w-64 focus:outline-none focus:border-blue-500"
                />
                <datalist id="elnino-js-entries">
                  {attachedJsPaths.map((p) => (
                    <option key={p} value={p} />
                  ))}
                </datalist>
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                onAddAssets(e.target.files);
                e.target.value = '';
              }
            }}
          />
          <input
            ref={folderInputRef}
            type="file"
            multiple
            {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                onAddAssets(e.target.files);
                e.target.value = '';
              }
            }}
          />
          <button
            onClick={() => folderInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-[13px] font-medium text-[#E8ECF2] bg-[#171B22] hover:bg-[#1E2430] border border-white/[0.1] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FolderUp className="w-4 h-4" />
            Import Folder
          </button>
          <button
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-3 py-2 text-[13px] text-[#939CAD] hover:text-[#E8ECF2] border border-white/[0.08] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Add Files
          </button>
          {customAssets.length > 0 && (
            <button
              onClick={onClearAssets}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-[13px] text-[#939CAD] hover:text-red-400 border border-white/[0.08] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              title="Remove attached files"
            >
              <Trash2 className="w-4 h-4" />
              Clear
            </button>
          )}
          <button
            onClick={onDownloadZip}
            disabled={isExporting}
            className="inline-flex items-center gap-2 px-4 py-2 text-[13px] font-medium text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            {isExporting ? 'Packaging…' : 'Download Project ZIP'}
          </button>
        </div>
      </section>

      {/* Filter Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-[#11141A] border border-white/[0.08] rounded-lg overflow-x-auto">
          {(['All', ...FILE_CATEGORIES] as const).map((cat) => {
            const active = selectedCategory === cat;
            return (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`px-3 py-1.5 text-[12px] font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active ? 'bg-[#1E2430] text-[#E8ECF2]' : 'text-[#939CAD] hover:text-[#E8ECF2]'
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>

        <div className="relative w-full lg:w-72 shrink-0">
          <Search className="w-4 h-4 text-[#646E80] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search files or symbols…"
            className="w-full rounded-lg bg-[#11141A] border border-white/[0.08] pl-9 pr-3 py-2 text-[13px] text-[#E8ECF2] placeholder:text-[#646E80] focus:outline-none focus:border-blue-500 transition-colors"
          />
        </div>
      </div>

      {/* File Tree + Code Viewer */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch min-h-[580px]">
        {/* File List */}
        <aside className="lg:col-span-4 bg-[#11141A] border border-white/[0.08] rounded-xl overflow-hidden flex flex-col max-h-[720px]">
          <div className="px-4 py-3 border-b border-white/[0.08] flex items-center justify-between text-[12px] text-[#939CAD]">
            <span>ElNinoHost Project Files</span>
            <span className="font-mono">{filteredFiles.length} / {ALL_PROJECT_FILES.length}</span>
          </div>
          <div className="overflow-y-auto code-scroll divide-y divide-white/[0.05] flex-1">
            {filteredFiles.length === 0 ? (
              <div className="p-6 text-[13px] text-[#939CAD]">No files match your filter.</div>
            ) : (
              filteredFiles.map((file) => {
                const selected = file.path === activeFile.path;
                const fileName = file.path.split('/').pop();
                const dir = file.path.includes('/')
                  ? file.path.slice(0, file.path.lastIndexOf('/'))
                  : '/';
                return (
                  <button
                    key={file.path}
                    onClick={() => setActivePath(file.path)}
                    className={`w-full text-left px-4 py-3 transition-colors cursor-pointer ${
                      selected ? 'bg-[#19202C] text-[#E8ECF2]' : 'hover:bg-white/[0.025] text-[#939CAD]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <FileCode className={`w-3.5 h-3.5 shrink-0 ${selected ? 'text-blue-400' : 'text-[#646E80]'}`} />
                      <span className="text-[13px] font-mono font-medium truncate text-[#E8ECF2]">
                        {fileName}
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-[#646E80] truncate mt-0.5 pl-5.5">
                      {dir}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Code Viewer */}
        <div className="lg:col-span-8 bg-[#0D1016] border border-white/[0.08] rounded-xl overflow-hidden flex flex-col max-h-[720px]">
          <div className="px-4 py-3 border-b border-white/[0.08] bg-[#11141A] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[13px] font-mono font-medium text-[#E8ECF2] truncate">
                {activeFile.path}
              </div>
              <div className="text-[12px] text-[#939CAD] truncate mt-0.5">
                {activeFile.description} · {lineCount} lines
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium text-[#E8ECF2] bg-[#171B22] hover:bg-[#1E2430] border border-white/[0.1] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
              <button
                onClick={handleDownloadSingle}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12px] font-medium text-[#939CAD] hover:text-[#E8ECF2] border border-white/[0.08] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Save
              </button>
            </div>
          </div>

          <div className="overflow-auto code-scroll flex-1 p-4">
            <table className="w-full border-collapse font-mono text-[12.5px] leading-[1.6]">
              <tbody>
                {activeFile.content.split('\n').map((line, idx) => (
                  <tr key={idx}>
                    <td className="select-none pr-4 text-right align-top text-[#4B5565] w-[42px] tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="whitespace-pre text-[#D6DCE6]">{line || ' '}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
