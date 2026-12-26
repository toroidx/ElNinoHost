import JSZip from 'jszip';
import { coreKotlinFiles } from './coreKotlinFiles';
import { gradleFiles } from './gradleFiles';
import { manifestAndDocsFiles } from './manifestAndDocs';
import { releasePipelineFiles } from './releasePipelineFiles';
import { serviceAndNodeFiles } from './serviceAndNodeFiles';
import { FileCategory, ProjectFile, UserElNinoAsset } from './types';
import { uiKotlinFiles } from './uiKotlinFiles';

export type { FileCategory, ProjectFile, UserElNinoAsset } from './types';

export const ALL_PROJECT_FILES: ProjectFile[] = [
  ...gradleFiles,
  ...manifestAndDocsFiles,
  ...coreKotlinFiles,
  ...serviceAndNodeFiles,
  ...uiKotlinFiles,
  ...releasePipelineFiles,
];

export const FILE_CATEGORIES: FileCategory[] = [
  'Gradle & Native',
  'Manifest & Resources',
  'Core & Networking',
  'Node.js Runtime & Service',
  'Compose UI',
  'Release & CI',
  'Documentation',
];

export interface ZipBundleOptions {
  customAssets: UserElNinoAsset[];
  entryFile: string;
  customConfig: {
    dnsPortEnv: string;
    httpsPortEnv: string;
    httpPortEnv: string;
    hostEnv: string;
    certPathEnv: string;
    keyPathEnv: string;
  };
}

export async function exportAndroidProjectZip(options?: Partial<ZipBundleOptions>): Promise<Blob> {
  const zip = new JSZip();
  const root = zip.folder('ElNinoHost');
  if (!root) {
    throw new Error('Failed creating ZIP root folder.');
  }

  for (const file of ALL_PROJECT_FILES) {
    root.file(file.path, file.content);
  }

  // Bundle any user-attached existing ElNino Node.js files verbatim without modifying a single byte.
  if (options?.customAssets && options.customAssets.length > 0) {
    for (const asset of options.customAssets) {
      const cleanPath = asset.relativePath.replace(/^\/+/, '');
      root.file(`app/src/main/assets/elnino-host/${cleanPath}`, asset.data);
    }
    const normalizedEntry = (options.entryFile || '')
      .replace(/\\/g, '/')
      .replace(/^\.?\//, '')
      .trim();
    if (normalizedEntry && options.customConfig) {
      const cfg = {
        entryFile: normalizedEntry,
        ...options.customConfig,
      };
      root.file(
        'app/src/main/assets/elnino-host/elnino.config.json',
        JSON.stringify(cfg, null, 2)
      );
    }
  }

  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
}
