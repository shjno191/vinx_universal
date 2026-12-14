import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import {
  buildDefaultOutputPath,
  convertRowsToCsv,
  convertRowsToMarkdown,
  convertSheetsToOutput,
  getExcelColumnLabel,
  normalizeSheetRows,
  parseExcelWorkbook,
  toUint8Array,
} from '../packages/plugins/convert-file/src/convert-file-helper.ts';

describe('convert-file-helper', () => {
  it('normalizes trailing empty rows and columns', () => {
    const raw = [
      ['Name', 'Role', '', ''],
      ['Alice', 'Dev', ''],
      ['', '', ''],
    ];
    expect(normalizeSheetRows(raw)).toEqual([
      ['Name', 'Role'],
      ['Alice', 'Dev'],
    ]);
  });

  it('converts rows to Markdown table escaping pipes and newlines', () => {
    const rows = [
      ['Col A', 'Col | B'],
      ['line1\nline2', 'ok'],
    ];
    expect(convertRowsToMarkdown(rows)).toBe(
      ['| Col A | Col \\| B |', '| --- | --- |', '| line1<br>line2 | ok |'].join('\n')
    );
  });

  it('strips empty rows/columns and collapses excess spaces in convertRowsToMarkdown', () => {
    const rows = [
      ['  \u3000Header\u00A0A  ', '   ', 'Header   B\u3000'],
      ['\u3000', '', '  '],
      [' val   1 ', '\u00A0', ' line1  \n\n  \u3000line2\u3000 '],
    ];
    expect(convertRowsToMarkdown(rows)).toBe(
      ['| Header A | Header B |', '| --- | --- |', '| val 1 | line1<br>line2 |'].join('\n')
    );
  });

  it('converts rows to RFC-4180 CSV', () => {
    const rows = [
      ['Name', 'Note'],
      ['Bob', 'a, "b"\nc'],
    ];
    expect(convertRowsToCsv(rows)).toBe('Name,Note\nBob,"a, ""b""\nc"');
  });

  it('parses an Excel workbook and converts sheets to md or csv', () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ['ID', 'Title'],
        [1, 'Hello'],
      ]),
      'Sheet1'
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.aoa_to_sheet([
        ['Code', 'Value'],
        ['A', '100,200'],
      ]),
      'Sheet2'
    );

    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
    const sheets = parseExcelWorkbook(new Uint8Array(buf));

    expect(sheets).toHaveLength(2);
    expect(convertSheetsToOutput(sheets, 'Sheet1', 'md')).toBe(
      '| ID | Title |\n| --- | --- |\n| 1 | Hello |'
    );
    expect(convertSheetsToOutput(sheets, '__ALL__', 'md')).toBe(
      '## Sheet1\n\n| ID | Title |\n| --- | --- |\n| 1 | Hello |\n\n## Sheet2\n\n| Code | Value |\n| --- | --- |\n| A | 100,200 |'
    );
    expect(convertSheetsToOutput(sheets, 'Sheet2', 'csv')).toBe(
      'Code,Value\nA,"100,200"'
    );
    expect(convertSheetsToOutput(sheets, '__ALL__', 'csv')).toBe(
      '# Sheet1\nID,Title\n1,Hello\n\n# Sheet2\nCode,Value\nA,"100,200"'
    );
  });

  it('builds default output path matching target extension', () => {
    expect(buildDefaultOutputPath('C:\\docs\\report.xlsx', 'md')).toBe('C:\\docs\\report.md');
    expect(buildDefaultOutputPath('C:\\docs\\report.xls', 'csv')).toBe('C:\\docs\\report.csv');
  });

  it('normalizes Vec<u8> number arrays and generates Excel column labels', () => {
    const bytes = toUint8Array([80, 75, 3, 4]);
    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(Array.from(bytes)).toEqual([80, 75, 3, 4]);

    expect(getExcelColumnLabel(0)).toBe('A');
    expect(getExcelColumnLabel(25)).toBe('Z');
    expect(getExcelColumnLabel(26)).toBe('AA');
  });
});
