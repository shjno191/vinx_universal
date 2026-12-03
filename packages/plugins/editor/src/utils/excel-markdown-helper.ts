import {
  detectDelimiter,
  getStringVisualWidth,
  padVisualEnd,
} from './csv-helper';

export const SUPPORTED_ENCODINGS = [
  'UTF-8',
  'UTF-8 BOM',
  'Shift_JIS',
  'EUC-JP',
  'UTF-16LE',
  'UTF-16BE',
  'ISO-2022-JP',
  'Windows-1252',
] as const;

export type SupportedEncoding = (typeof SUPPORTED_ENCODINGS)[number];

/**
 * Converts 0-based column index to Excel-style column letter (0 -> A, 25 -> Z, 26 -> AA).
 */
export function getExcelColumnLabel(index: number): string {
  let label = '';
  let n = index;
  while (n >= 0) {
    label = String.fromCharCode((n % 26) + 65) + label;
    n = Math.floor(n / 26) - 1;
  }
  return label;
}

/**
 * Splits delimited text (Excel TSV or CSV) into logical records while respecting
 * quoted multi-line cells (RFC 4180).
 */
function parseRecordsWithQuotes(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;
  let i = 0;

  // Strip trailing single newline copied from Excel
  const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n$/, '');
  if (!normalized) return [];

  while (i < normalized.length) {
    const ch = normalized[i];

    if (ch === '"') {
      if (inQuotes && normalized[i + 1] === '"') {
        currentCell += '"';
        i += 2;
        continue;
      }
      if (!inQuotes && currentCell.length === 0) {
        inQuotes = true;
        i++;
        continue;
      }
      if (inQuotes) {
        inQuotes = false;
        i++;
        continue;
      }
      currentCell += ch;
      i++;
      continue;
    }

    if (!inQuotes && normalized.startsWith(delimiter, i)) {
      currentRow.push(currentCell.trim());
      currentCell = '';
      i += delimiter.length;
      continue;
    }

    if (!inQuotes && ch === '\n') {
      currentRow.push(currentCell.trim());
      rows.push(currentRow);
      currentRow = [];
      currentCell = '';
      i++;
      continue;
    }

    currentCell += ch;
    i++;
  }

  currentRow.push(currentCell.trim());
  rows.push(currentRow);

  return rows;
}

/**
 * Parses Excel clipboard text (TSV) or CSV/delimited text into a uniform 2D grid.
 */
export function parseDelimitedGrid(
  text: string,
  customDelimiter?: string
): { rows: string[][]; delimiter: string } {
  if (!text || !text.trim()) {
    return { rows: [], delimiter: '\t' };
  }

  const delimiter =
    customDelimiter ??
    (text.includes('\t') ? '\t' : detectDelimiter(text));

  const rawRows = parseRecordsWithQuotes(text, delimiter);
  const maxCols = rawRows.reduce((max, r) => Math.max(max, r.length), 0);

  const rows = rawRows.map((row) => {
    const padded = [...row];
    while (padded.length < maxCols) {
      padded.push('');
    }
    return padded;
  });

  return { rows, delimiter };
}

/**
 * Serializes a 2D grid back to delimited text (default TSV for Excel compatibility).
 */
export function gridToDelimitedText(rows: string[][], delimiter: string = '\t'): string {
  return rows
    .map((row) =>
      row
        .map((cell) => {
          const val = cell ?? '';
          if (val.includes(delimiter) || val.includes('"') || val.includes('\n')) {
            return `"${val.replace(/"/g, '""')}"`;
          }
          return val;
        })
        .join(delimiter)
    )
    .join('\n');
}

/**
 * Detects whether text looks like tabular Excel/CSV data.
 */
export function isTabularText(text: string): boolean {
  if (!text || !text.trim()) return false;
  if (text.includes('\t')) return true;

  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .slice(0, 20);

  if (lines.length < 2) return false;

  const delim = detectDelimiter(text);
  const counts = lines.map((line) => {
    let count = 0;
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') i++;
        else inQuotes = !inQuotes;
      } else if (!inQuotes && ch === delim) {
        count++;
      }
    }
    return count;
  });

  const nonZero = counts.filter((c) => c > 0);
  if (nonZero.length < 2) return false;
  const first = nonZero[0];
  const consistent = nonZero.filter((c) => c === first).length;
  return consistent >= Math.ceil(lines.length * 0.7);
}

/**
 * Escapes Markdown table cell content.
 */
function formatMarkdownCell(value: string): string {
  return (value ?? '')
    .replace(/\r?\n/g, '<br>')
    .replace(/\|/g, '\\|')
    .trim();
}

/**
 * Converts a 2D table grid into a clean, visually aligned GitHub-Flavored Markdown table.
 */
export function gridToMarkdownTable(rows: string[][]): string {
  if (rows.length === 0) return '';

  const maxCols = rows.reduce((max, r) => Math.max(max, r.length), 0);
  if (maxCols === 0) return '';

  const normalizedRows = rows.map((r) => {
    const out: string[] = [];
    for (let c = 0; c < maxCols; c++) {
      out.push(formatMarkdownCell(r[c] ?? ''));
    }
    return out;
  });

  const colWidths = Array.from({ length: maxCols }, (_, colIdx) => {
    let maxW = 3; // minimum '---'
    for (const row of normalizedRows) {
      maxW = Math.max(maxW, getStringVisualWidth(row[colIdx] || ''));
    }
    return maxW;
  });

  const renderRow = (cells: string[]) =>
    `| ${cells.map((cell, idx) => padVisualEnd(cell, colWidths[idx])).join(' | ')} |`;

  const headerLine = renderRow(normalizedRows[0]);
  const separatorLine = `| ${colWidths.map((w) => '-'.repeat(w)).join(' | ')} |`;
  const bodyLines = normalizedRows.slice(1).map(renderRow);

  return [headerLine, separatorLine, ...bodyLines].join('\n');
}

const CODE_LANGUAGES = new Set([
  'java',
  'sql',
  'typescript',
  'javascript',
  'python',
  'json',
  'rust',
  'html',
  'css',
  'boi-script',
]);

/**
 * Converts either tabular Excel/CSV content or plain/code text into readable Markdown.
 */
export function convertContentToMarkdown(params: {
  text: string;
  isExcelMode?: boolean;
  fileName?: string;
  language?: string;
}): string {
  const { text, isExcelMode = false, fileName, language } = params;
  if (!text || !text.trim()) return '';

  if (isExcelMode || isTabularText(text)) {
    const { rows } = parseDelimitedGrid(text);
    const mdTable = gridToMarkdownTable(rows);
    if (mdTable) return mdTable;
  }

  const trimmed = text.replace(/\r\n/g, '\n').trim();
  const title =
    fileName && !fileName.startsWith('untitled')
      ? `# ${fileName.replace(/\.[^/.]+$/, '')}\n\n`
      : '';

  if (language && CODE_LANGUAGES.has(language)) {
    const fenceLang = language === 'boi-script' ? 'text' : language;
    return `${title}\`\`\`${fenceLang}\n${trimmed}\n\`\`\``;
  }

  if (language === 'markdown') {
    return trimmed;
  }

  // Plain text: format key-value lines cleanly or preserve paragraphs
  const lines = trimmed.split('\n').map((l) => l.trimEnd());
  return `${title}${lines.join('\n')}`;
}
