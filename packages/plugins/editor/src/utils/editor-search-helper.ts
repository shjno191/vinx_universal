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
