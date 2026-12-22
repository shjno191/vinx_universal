import { detectDelimiter } from './csv-helper';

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

  let rawRows = parseRecordsWithQuotes(text, delimiter);

  // Clean Markdown pipe-table border columns (`| a | b |`) and separator rows (`| --- | --- |`)
  if (delimiter === '|' && rawRows.length > 0) {
    const nonEmptyRows = rawRows.filter((r) => r.some((c) => c !== ''));
    const allHaveLeadingEmpty = nonEmptyRows.length > 0 && nonEmptyRows.every((r) => r[0] === '');
    const allHaveTrailingEmpty =
      nonEmptyRows.length > 0 && nonEmptyRows.every((r) => r.length > 1 && r[r.length - 1] === '');

    if (allHaveLeadingEmpty || allHaveTrailingEmpty) {
      rawRows = rawRows.map((r) => {
        const start = allHaveLeadingEmpty && r.length > 0 && r[0] === '' ? 1 : 0;
        const end =
          allHaveTrailingEmpty && r.length - start > 0 && r[r.length - 1] === ''
            ? r.length - 1
            : r.length;
        return r.slice(start, end);
      });
    }

    rawRows = rawRows.filter((r) => {
      const hasContent = r.some((c) => c !== '');
      if (!hasContent) return false;
      const isMdSeparator = r.every((c) => c === '' || /^:?-{2,}:?$/.test(c));
      return !isMdSeparator;
    });
  }

  let maxCols = rawRows.reduce((max, r) => Math.max(max, r.length), 0);

  let rows = rawRows.map((row) => {
    const padded = [...row];
    while (padded.length < maxCols) {
      padded.push('');
    }
    return padded;
  });

  // Shift off leading all-empty columns when data exists (prevents data starting at Column B)
  const hasAnyData = rows.some((r) => r.some((c) => c !== ''));
  if (hasAnyData && maxCols > 1) {
    while (maxCols > 1 && rows.every((r) => r[0] === '')) {
      rows = rows.map((r) => r.slice(1));
      maxCols--;
    }
  }

  return { rows, delimiter };
}

/**
 * Extracts specific columns by 0-based index and serializes them as Excel-compatible TSV.
 */
export function extractColumnsAsTsv(rows: string[][], colIndices: number[]): string {
  if (rows.length === 0 || colIndices.length === 0) return '';
  const maxCols = rows.reduce((max, r) => Math.max(max, r.length), 0);
  const sortedCols = Array.from(new Set(colIndices))
    .filter((c) => c >= 0 && c < maxCols)
    .sort((a, b) => a - b);

  if (sortedCols.length === 0) return '';
  const projected = rows.map((row) => sortedCols.map((c) => row[c] ?? ''));
  return gridToDelimitedText(projected, '\t');
}

/**
 * Extracts a rectangular cell range (inclusive, in any drag direction) as Excel-compatible TSV.
 */
export function extractCellRangeAsTsv(
  rows: string[][],
  startRow: number,
  startCol: number,
  endRow: number,
  endCol: number
): string {
  if (rows.length === 0) return '';
  const rMin = Math.max(0, Math.min(startRow, endRow));
  const rMax = Math.min(rows.length - 1, Math.max(startRow, endRow));
  const maxCols = rows.reduce((max, r) => Math.max(max, r.length), 0);
  const cMin = Math.max(0, Math.min(startCol, endCol));
  const cMax = Math.min(maxCols - 1, Math.max(startCol, endCol));

  if (rMax < rMin || cMax < cMin) return '';
  const slice: string[][] = [];
  for (let r = rMin; r <= rMax; r++) {
    const rowSlice: string[] = [];
    for (let c = cMin; c <= cMax; c++) {
      rowSlice.push(rows[r]?.[c] ?? '');
    }
    slice.push(rowSlice);
  }
  return gridToDelimitedText(slice, '\t');
}

/**
 * Deletes the specified 0-based rows from a 2D grid.
 */
export function deleteGridRows(rows: string[][], rowIndices: number[]): string[][] {
  const removeSet = new Set(rowIndices);
  return rows.filter((_row, idx) => !removeSet.has(idx));
}

/**
 * Deletes the specified 0-based columns from a 2D grid.
 */
export function deleteGridColumns(rows: string[][], colIndices: number[]): string[][] {
  const removeSet = new Set(colIndices);
  return rows
    .map((row) => row.filter((_cell, idx) => !removeSet.has(idx)))
    .filter((row) => row.length > 0);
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
 * Cleans excess whitespace (spaces, tabs, non-breaking, full-width, zero-width chars)
 * and escapes Markdown table cell content.
 */
function formatMarkdownCell(value: string): string {
  const lines = (value ?? '')
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, '')
    .replace(/\r\n|\r/g, '\n')
    .split('\n')
    .map((line) =>
      line
        .replace(/^[ \t\u00A0\u3000]+|[ \t\u00A0\u3000]+$/g, '')
        .replace(/[ \t\u00A0\u3000]+/g, ' ')
    )
    .filter((line) => line.length > 0);

  return lines.join('<br>').replace(/\|/g, '\\|');
}

function trimTrailingEmptyCells(cells: string[]): string[] {
  let end = cells.length;
  while (end > 1 && cells[end - 1] === '') {
    end--;
  }
  return cells.slice(0, end);
}

/**
 * Converts a 2D table grid into a compact GitHub-Flavored Markdown table,
 * dropping completely empty rows/columns and trimming trailing empty cells per row.
 */
export function gridToMarkdownTable(rows: string[][]): string {
  if (rows.length === 0) return '';

  const maxCols = rows.reduce((max, r) => Math.max(max, r.length), 0);
  if (maxCols === 0) return '';

  const cleanedRows = rows
    .map((r) => {
      const out: string[] = [];
      for (let c = 0; c < maxCols; c++) {
        out.push(formatMarkdownCell(r[c] ?? ''));
      }
      return out;
    })
    .filter((r) => r.some((cell) => cell !== ''));

  if (cleanedRows.length === 0) return '';

  const nonEmptyColIndices: number[] = [];
  for (let c = 0; c < maxCols; c++) {
    if (cleanedRows.some((r) => r[c] !== '')) {
      nonEmptyColIndices.push(c);
    }
  }

  if (nonEmptyColIndices.length === 0) return '';

  const compactedRows = cleanedRows.map((r) =>
    nonEmptyColIndices.map((c) => r[c])
  );

  const renderRow = (cells: string[]) => `| ${cells.join(' | ')} |`;

  const headerCells = trimTrailingEmptyCells(compactedRows[0]);
  const headerLine = renderRow(headerCells);
  const separatorLine = `| ${Array(headerCells.length).fill('---').join(' | ')} |`;
  const bodyLines = compactedRows
    .slice(1)
    .map((row) => renderRow(trimTrailingEmptyCells(row)));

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
