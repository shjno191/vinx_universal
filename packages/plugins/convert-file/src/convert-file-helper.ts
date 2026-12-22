import * as XLSX from 'xlsx';

export type ConvertOutputFormat = 'md' | 'csv';

export interface ExcelSheetData {
  name: string;
  rows: string[][];
}

/**
 * Decodes a base64 string into a Uint8Array.
 */
export function base64ToUint8Array(base64: string): Uint8Array {
  const binaryString = atob(base64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

/**
 * Normalizes binary data returned by Tauri `read_file_binary` (Vec<u8> -> number[]/Uint8Array)
 * or base64 strings into a Uint8Array for SheetJS.
 */
export function toUint8Array(data: unknown): Uint8Array {
  if (data instanceof Uint8Array) return data;
  if (Array.isArray(data)) return new Uint8Array(data);
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (data && typeof data === 'object' && 'buffer' in data) {
    return new Uint8Array((data as { buffer: ArrayBuffer }).buffer);
  }
  if (typeof data === 'string' && data.length > 0) {
    return base64ToUint8Array(data);
  }
  return new Uint8Array(0);
}

/**
 * Converts a 0-based column index into an Excel column label (0 -> A, 25 -> Z, 26 -> AA).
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
 * Normalizes a 2D cell grid by trimming trailing empty rows and padding/trimming
 * columns consistently so Markdown tables and CSV output stay clean.
 */
export function normalizeSheetRows(rawRows: unknown[][]): string[][] {
  if (!Array.isArray(rawRows) || rawRows.length === 0) return [];

  const stringRows = rawRows.map((row) =>
    Array.isArray(row) ? row.map((cell) => (cell === null || cell === undefined ? '' : String(cell))) : []
  );

  // Trim trailing completely empty rows
  let lastNonEmptyRow = stringRows.length - 1;
  while (
    lastNonEmptyRow >= 0 &&
    stringRows[lastNonEmptyRow].every((cell) => cell.trim() === '')
  ) {
    lastNonEmptyRow--;
  }

  if (lastNonEmptyRow < 0) return [];
  const trimmedRows = stringRows.slice(0, lastNonEmptyRow + 1);

  // Determine the rightmost non-empty column across all remaining rows
  let maxColCount = 0;
  for (const row of trimmedRows) {
    for (let c = row.length - 1; c >= 0; c--) {
      if (row[c].trim() !== '') {
        maxColCount = Math.max(maxColCount, c + 1);
        break;
      }
    }
  }

  if (maxColCount === 0) return [];

  return trimmedRows.map((row) => {
    const normalized: string[] = [];
    for (let c = 0; c < maxColCount; c++) {
      normalized.push(row[c] ?? '');
    }
    return normalized;
  });
}

/**
 * Parses an Excel workbook buffer (xlsx, xls, xlsm, xlsb) into sheet data.
 */
export function parseExcelWorkbook(data: Uint8Array): ExcelSheetData[] {
  const workbook = XLSX.read(data, {
    type: 'array',
    cellStyles: false,
    cellHTML: false,
    cellNF: false,
  });

  return workbook.SheetNames.map((name) => {
    const worksheet = workbook.Sheets[name];
    if (!worksheet) {
      return { name, rows: [] };
    }
    const rawRows = XLSX.utils.sheet_to_json(worksheet, {
      header: 1,
      defval: '',
      raw: false,
    }) as unknown[][];

    return {
      name,
      rows: normalizeSheetRows(rawRows),
    };
  });
}

function escapeMarkdownCell(value: string): string {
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
 * Converts a 2D string array into a compact GitHub-Flavored Markdown table,
 * dropping completely empty rows/columns and trimming trailing empty cells per row.
 */
export function convertRowsToMarkdown(rows: string[][]): string {
  if (!rows || rows.length === 0) return '';

  const maxCols = rows.reduce((max, row) => Math.max(max, row.length), 0);
  if (maxCols === 0) return '';

  const cleanedRows = rows
    .map((row) => {
      const cells: string[] = [];
      for (let c = 0; c < maxCols; c++) {
        cells.push(escapeMarkdownCell(row[c] ?? ''));
      }
      return cells;
    })
    .filter((row) => row.some((cell) => cell !== ''));

  if (cleanedRows.length === 0) return '';

  const nonEmptyColIndices: number[] = [];
  for (let c = 0; c < maxCols; c++) {
    if (cleanedRows.some((row) => row[c] !== '')) {
      nonEmptyColIndices.push(c);
    }
  }

  if (nonEmptyColIndices.length === 0) return '';

  const compactedRows = cleanedRows.map((row) =>
    nonEmptyColIndices.map((c) => row[c])
  );

  const formatRow = (row: string[]) => `| ${row.join(' | ')} |`;

  const headerCells = trimTrailingEmptyCells(compactedRows[0]);
  const headerLine = formatRow(headerCells);
  const separatorLine = `| ${Array(headerCells.length).fill('---').join(' | ')} |`;
  const bodyLines = compactedRows
    .slice(1)
    .map((row) => formatRow(trimTrailingEmptyCells(row)));

  return [headerLine, separatorLine, ...bodyLines].join('\n');
}

/**
 * Converts a 2D string array into RFC-4180 CSV text.
 */
export function convertRowsToCsv(rows: string[][]): string {
  if (!rows || rows.length === 0) return '';

  return rows
    .map((row) =>
      row
        .map((cell) => {
          const val = cell ?? '';
          if (val.includes(',') || val.includes('"') || val.includes('\n') || val.includes('\r')) {
            return `"${val.replace(/"/g, '""')}"`;
          }
          return val;
        })
        .join(',')
    )
    .join('\n');
}

/**
 * Converts selected sheet(s) to Markdown or CSV.
 */
export function convertSheetsToOutput(
  sheets: ExcelSheetData[],
  selectedSheetName: string,
  format: ConvertOutputFormat
): string {
  if (!sheets || sheets.length === 0) return '';

  if (selectedSheetName === '__ALL__') {
    if (format === 'csv') {
      return sheets
        .map((sheet) => {
          const csvText = convertRowsToCsv(sheet.rows);
          return csvText ? `# ${sheet.name}\n${csvText}` : `# ${sheet.name}\n(Empty sheet)`;
        })
        .join('\n\n');
    }

    return sheets
      .map((sheet) => {
        const mdTable = convertRowsToMarkdown(sheet.rows);
        return mdTable ? `## ${sheet.name}\n\n${mdTable}` : `## ${sheet.name}\n\n_(Empty sheet)_`;
      })
      .join('\n\n');
  }

  const target =
    sheets.find((s) => s.name === selectedSheetName) ?? sheets[0];
  if (!target) return '';

  return format === 'csv'
    ? convertRowsToCsv(target.rows)
    : convertRowsToMarkdown(target.rows);
}

/**
 * Builds a default output file path from the source Excel path and target format.
 */
export function buildDefaultOutputPath(sourcePath: string, format: ConvertOutputFormat): string {
  if (!sourcePath) return `converted.${format}`;
  const withoutExt = sourcePath.replace(/\.[^/.\\]+$/, '');
  return `${withoutExt}.${format}`;
}
