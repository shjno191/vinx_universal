export type DroppedFileTarget = 'sql-helper' | 'editor' | 'ignore';

const BINARY_EXTENSIONS = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'svgz',
  'pdf', 'zip', 'gz', 'tar', '7z', 'rar', 'bz2', 'xz',
  'jar', 'war', 'ear', 'class', 'exe', 'dll', 'so', 'dylib', 'o', 'a', 'lib', 'pdb',
  'xlsx', 'xls', 'xlsm', 'xlsb', 'docx', 'doc', 'pptx', 'ppt',
  'mp3', 'mp4', 'wav', 'avi', 'mov', 'mkv', 'flac', 'ogg', 'webm',
  'ttf', 'otf', 'woff', 'woff2', 'eot',
  'db', 'sqlite', 'sqlite3', 'wasm', 'pyc', 'pyo',
]);

/**
 * Classifies a dropped file path into its target tab:
 * - `.log` files route to SQL-Helper
 * - Known binary/media/archive files are ignored
 * - Any other file (regardless of extension) routes to Editor
 */
export function classifyDroppedFile(filePath: string): DroppedFileTarget {
  const trimmed = (filePath || '').trim();
  if (!trimmed) return 'ignore';

  const fileName = trimmed.split(/[/\\]/).pop() || '';
  if (!fileName) return 'ignore';

  const dotIdx = fileName.lastIndexOf('.');
  if (dotIdx > 0 && dotIdx < fileName.length - 1) {
    const ext = fileName.slice(dotIdx + 1).toLowerCase();
    if (ext === 'log') return 'sql-helper';
    if (BINARY_EXTENSIONS.has(ext)) return 'ignore';
  }

  return 'editor';
}

export interface RoutedDroppedFiles {
  sqlLogPath: string | null;
  editorPaths: string[];
  ignoredPaths: string[];
}

/**
 * Partitions a list of dropped file paths into SQL-Helper (.log) and Editor (all text files).
 */
export function routeDroppedFiles(paths: string[]): RoutedDroppedFiles {
  let sqlLogPath: string | null = null;
  const editorPaths: string[] = [];
  const ignoredPaths: string[] = [];

  for (const p of paths || []) {
    const target = classifyDroppedFile(p);
    if (target === 'sql-helper') {
      if (!sqlLogPath) sqlLogPath = p;
    } else if (target === 'editor') {
      editorPaths.push(p);
    } else {
      ignoredPaths.push(p);
    }
  }

  return { sqlLogPath, editorPaths, ignoredPaths };
}
