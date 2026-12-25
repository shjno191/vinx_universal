export interface EditorSearchMatch {
  path: string;
  fullPath: string;
  line: number;
  column: number;
  matchLength: number;
  preview: string;
  previewMatchStart: number;
}

export interface SearchInFilesResponse {
  matches: EditorSearchMatch[];
  totalMatches: number;
  scannedFiles: number;
  truncated: boolean;
  elapsedMs: number;
}

export interface GroupedSearchFile {
  path: string;
  fullPath: string;
  fileName: string;
  dirPath: string;
  matches: EditorSearchMatch[];
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Resolves the active root directory for workspace search,
 * preferring the folder explicitly opened in the Explorer.
 */
export function normalizeSearchRoot(
  projectRootPath?: string | null,
  gitTabRepoPath?: string | null
): string {
  const primary = (projectRootPath || '').trim();
  if (primary) return primary;
  return (gitTabRepoPath || '').trim();
}

/**
 * Groups flat search matches by file path for a collapsible VS Code-style results tree.
 */
export function groupSearchMatchesByFile(matches: EditorSearchMatch[]): GroupedSearchFile[] {
  const byFile = new Map<string, GroupedSearchFile>();

  for (const m of matches) {
    let group = byFile.get(m.path);
    if (!group) {
      const normalized = m.path.replace(/\\/g, '/');
      const lastSlash = normalized.lastIndexOf('/');
      const fileName = lastSlash === -1 ? normalized : normalized.slice(lastSlash + 1);
      const dirPath = lastSlash === -1 ? '' : normalized.slice(0, lastSlash);
      group = {
        path: m.path,
        fullPath: m.fullPath,
        fileName,
        dirPath,
        matches: [],
      };
      byFile.set(m.path, group);
    }
    group.matches.push(m);
  }

  return Array.from(byFile.values());
}

/**
 * Escapes HTML and highlights the matched character slice inside a preview line.
 */
export function renderHighlightedPreview(
  preview: string,
  matchStart: number,
  matchLength: number
): string {
  const chars = Array.from(preview || '');
  if (chars.length === 0) return '';

  const start = Math.max(0, Math.min(matchStart, chars.length));
  const len = Math.max(0, Math.min(matchLength, chars.length - start));
  if (len === 0) {
    return escapeHtml(preview);
  }

  const before = chars.slice(0, start).join('');
  const matched = chars.slice(start, start + len).join('');
  const after = chars.slice(start + len).join('');

  return `${escapeHtml(before)}<mark class="search-match-hl">${escapeHtml(matched)}</mark>${escapeHtml(after)}`;
}

/**
 * Parses comma- or pipe-separated include path/extension patterns (e.g. "*.java, *.jsp | src/main").
 */
export function parseIncludePatterns(raw?: string | null): string[] {
  return String(raw || '')
    .split(/[,|]/)
    .map((s) =>
      s
        .trim()
        .replace(/\\/g, '/')
        .toLowerCase()
        .replace(/^\.\//, '')
        .replace(/\/+$/, '')
    )
    .filter(Boolean);
}

/**
 * Checks whether a relative/full file path matches at least one include pattern.
 * Returns true when patterns is empty.
 */
export function isPathIncluded(
  relPath: string,
  patterns: string[],
  fullPath?: string
): boolean {
  if (!patterns || patterns.length === 0) return true;
  const rel = (relPath || '').replace(/\\/g, '/').toLowerCase().replace(/^\/+|\/+$/g, '');
  const full = (fullPath || '').replace(/\\/g, '/').toLowerCase().replace(/\/+$/, '');
  const fileName = rel.includes('/') ? rel.slice(rel.lastIndexOf('/') + 1) : rel;

  for (const f of patterns) {
    if (f.startsWith('*')) {
      const suffix = f.slice(1);
      if (fileName.endsWith(suffix) || rel.endsWith(suffix)) return true;
      continue;
    }
    if (f.startsWith('.') && !f.includes('/')) {
      if (fileName.endsWith(f) || fileName === f) return true;
      continue;
    }
    if (full && (full === f || full.startsWith(`${f}/`))) {
      return true;
    }
    const cleanRel = f.replace(/^\/+/, '');
    if (rel.includes(cleanRel) || fileName.includes(cleanRel)) {
      return true;
    }
  }
  return false;
}

/**
 * Parses comma- or pipe-separated exclude path patterns (e.g. "legacy, dist | *.min.js").
 */
export function parseExcludePatterns(raw?: string | null): string[] {
  return String(raw || '')
    .split(/[,|]/)
    .map((s) =>
      s
        .trim()
        .replace(/\\/g, '/')
        .toLowerCase()
        .replace(/^\.\//, '')
        .replace(/\/+$/, '')
    )
    .filter(Boolean);
}

/**
 * Checks whether a relative/full file or folder path should be excluded by the parsed patterns.
 */
export function isPathExcluded(
  relPath: string,
  patterns: string[],
  fullPath?: string
): boolean {
  if (!patterns || patterns.length === 0) return false;
  const rel = (relPath || '').replace(/\\/g, '/').toLowerCase().replace(/^\/+|\/+$/g, '');
  const full = (fullPath || '').replace(/\\/g, '/').toLowerCase().replace(/\/+$/, '');
  const fileName = rel.includes('/') ? rel.slice(rel.lastIndexOf('/') + 1) : rel;

  for (const f of patterns) {
    if (f.startsWith('*')) {
      const suffix = f.slice(1);
      if (fileName.endsWith(suffix) || rel.endsWith(suffix)) return true;
      continue;
    }
    if (f.startsWith('.') && !f.includes('/')) {
      if (fileName.endsWith(f) || fileName === f) return true;
      continue;
    }
    if (full && (full === f || full.startsWith(`${f}/`))) {
      return true;
    }
    const cleanRel = f.replace(/^\/+/, '');
    if (
      rel === cleanRel ||
      rel.startsWith(`${cleanRel}/`) ||
      rel.endsWith(`/${cleanRel}`) ||
      rel.includes(`/${cleanRel}/`) ||
      (cleanRel.includes('/') && rel.includes(cleanRel)) ||
      fileName === cleanRel
    ) {
      return true;
    }
  }
  return false;
}
