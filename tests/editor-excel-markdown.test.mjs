import { describe, it, expect } from 'vitest';
import {
  getExcelColumnLabel,
  parseDelimitedGrid,
  gridToDelimitedText,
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
});
