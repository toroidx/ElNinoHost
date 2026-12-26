export type FileCategory =
  | 'Gradle & Native'
  | 'Manifest & Resources'
  | 'Core & Networking'
  | 'Node.js Runtime & Service'
  | 'Compose UI'
  | 'Release & CI'
  | 'Documentation';

export interface ProjectFile {
  path: string;
  category: FileCategory;
  language: 'kotlin' | 'xml' | 'gradle' | 'cpp' | 'javascript' | 'markdown' | 'toml' | 'properties' | 'text' | 'yaml' | 'shell';
  description: string;
  content: string;
}

export interface UserElNinoAsset {
  relativePath: string;
  size: number;
  data: Uint8Array;
}
