import { describe, it, expect } from 'vitest';
import {
  getExcelColumnLabel,
  parseDelimitedGrid,
  gridToDelimitedText,
  extractColumnsAsTsv,
  extractCellRangeAsTsv,
  deleteGridRows,
  deleteGridColumns,
  isTabularText,
  gridToMarkdownTable,
  convertContentToMarkdown,
} from '../packages/plugins/editor/src/utils/excel-markdown-helper.ts';

describe('Editor Excel Mode & Markdown Conversion', () => {
  it('generates Excel-style column headers', () => {
    expect(getExcelColumnLabel(0)).toBe('A');
    expect(getExcelColumnLabel(25)).toBe('Z');
    expect(getExcelColumnLabel(26)).toBe('AA');
  });

  it('parses Excel TSV clipboard text including quoted multi-line cells', () => {
    const tsv = 'ID\tName\tNote\r\n1\tAlice\t"Line 1\nLine 2"\r\n2\tBob\tOK\r\n';
    const { rows, delimiter } = parseDelimitedGrid(tsv);
    expect(delimiter).toBe('\t');
    expect(rows).toEqual([
      ['ID', 'Name', 'Note'],
      ['1', 'Alice', 'Line 1\nLine 2'],
      ['2', 'Bob', 'OK'],
    ]);

    expect(gridToDelimitedText(rows, '\t')).toBe(
      'ID\tName\tNote\n1\tAlice\t"Line 1\nLine 2"\n2\tBob\tOK'
    );
  });

  it('detects tabular text and converts Excel/CSV grids into aligned Markdown tables', () => {
    const tsv = 'Code\tName\tPrice\nA01\tItem|One\t100\nB02\t"Multi\nLine"\t200';
    expect(isTabularText(tsv)).toBe(true);

    const md = convertContentToMarkdown({
      text: tsv,
      isExcelMode: true,
      fileName: 'untitled.s',
      language: 'boi-script',
    });

    expect(md).toContain('| Code | Name          | Price |');
    expect(md).toContain('| ---- | ------------- | ----- |');
    expect(md).toContain('| A01  | Item\\|One     | 100   |');
    expect(md).toContain('| B02  | Multi<br>Line | 200   |');
  });

  it('converts code and plain text files into readable Markdown', () => {
    const sqlMd = convertContentToMarkdown({
      text: 'SELECT * FROM users;',
      isExcelMode: false,
      fileName: 'query.sql',
      language: 'sql',
    });
    expect(sqlMd).toBe('# query\n\n```sql\nSELECT * FROM users;\n```');

    const gridMd = gridToMarkdownTable([
      ['Col1', 'Col2'],
      ['V1', 'V2'],
    ]);
    expect(gridMd).toBe('| Col1 | Col2 |\n| ---- | ---- |\n| V1   | V2   |');
  });

  it('starts data at Column A for Markdown pipe tables and leading-tab text, and extracts selected columns as TSV', () => {
    const mdTable = '| Code | Name | Price |\n| ---- | ---- | ----- |\n| A01  | Book | 100   |\n| B02  | Pen  | 20    |';
    const parsedMd = parseDelimitedGrid(mdTable);
    expect(parsedMd.rows).toEqual([
      ['Code', 'Name', 'Price'],
      ['A01', 'Book', '100'],
      ['B02', 'Pen', '20'],
    ]);

    const leadingTabTsv = '\tColA\tColB\n\t1\t2';
    const parsedTab = parseDelimitedGrid(leadingTabTsv);
    expect(parsedTab.rows).toEqual([
      ['ColA', 'ColB'],
      ['1', '2'],
    ]);

    // Single column copy for Excel
    expect(extractColumnsAsTsv(parsedMd.rows, [1])).toBe('Name\nBook\nPen');
    // Multi-column copy (unsorted input order -> sorted ascending)
    expect(extractColumnsAsTsv(parsedMd.rows, [2, 0])).toBe('Code\tPrice\nA01\t100\nB02\t20');

    // Rectangular cell range extraction (works in reverse drag direction too)
    expect(extractCellRangeAsTsv(parsedMd.rows, 2, 2, 1, 1)).toBe('Book\t100\nPen\t20');

    // Delete rows & columns
    expect(deleteGridRows(parsedMd.rows, [1])).toEqual([
      ['Code', 'Name', 'Price'],
      ['B02', 'Pen', '20'],
    ]);
    expect(deleteGridColumns(parsedMd.rows, [1])).toEqual([
      ['Code', 'Price'],
      ['A01', '100'],
      ['B02', '20'],
    ]);
  });
});
