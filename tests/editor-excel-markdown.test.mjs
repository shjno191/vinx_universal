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
import {
  computeVirtualRowWindow,
} from '../packages/plugins/editor/src/utils/excel-virtual-helper.ts';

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

  it('detects tabular text and converts Excel/CSV grids into compact Markdown tables', () => {
    const tsv = 'Code\tName\tPrice\nA01\tItem|One\t100\nB02\t"Multi\nLine"\t200';
    expect(isTabularText(tsv)).toBe(true);

    const md = convertContentToMarkdown({
      text: tsv,
      isExcelMode: true,
      fileName: 'untitled.s',
      language: 'boi-script',
    });

    expect(md).toBe(
      [
        '| Code | Name | Price |',
        '| --- | --- | --- |',
        '| A01 | Item\\|One | 100 |',
        '| B02 | Multi<br>Line | 200 |',
      ].join('\n')
    );
  });

  it('compacts excess spaces (including full-width) and drops empty rows and columns in Excel-to-MD', () => {
    const tsvWithSpaces = [
      '\u3000Code\u3000\t  \t  Name   Detail  \t   ',
      '   \t   \t   \t   ',
      ' A01 \t \u00A0 \t"  First   Line  \n\n  Second\u3000\u3000Line  "\t ',
    ].join('\n');

    const md = convertContentToMarkdown({
      text: tsvWithSpaces,
      isExcelMode: true,
    });

    expect(md).toBe(
      [
        '| Code | Name Detail |',
        '| --- | --- |',
        '| A01 | First Line<br>Second Line |',
      ].join('\n')
    );

    // Trims trailing empty cells per row even when another row is wider
    const raggedGrid = [
      ['No', 'Table', 'Type', 'Extra1', 'Extra2', 'Extra3'],
      ['', 'R_BUNRUI2', 'USER_TABLE', '', '', '\u200B'],
    ];
    expect(gridToMarkdownTable(raggedGrid)).toBe(
      [
        '| No | Table | Type | Extra1 | Extra2 | Extra3 |',
        '| --- | --- | --- | --- | --- | --- |',
        '|  | R_BUNRUI2 | USER_TABLE |',
      ].join('\n')
    );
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
    expect(gridMd).toBe('| Col1 | Col2 |\n| --- | --- |\n| V1 | V2 |');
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

  it('computes virtual row window and spacer heights accurately for large Excel grids', () => {
    const empty = computeVirtualRowWindow(0, 0, 600, 28, 10);
    expect(empty.startRow).toBe(0);
    expect(empty.endRow).toBe(0);
    expect(empty.totalHeight).toBe(0);

    const top = computeVirtualRowWindow(5000, 0, 560, 28, 10);
    expect(top.startRow).toBe(0);
    expect(top.endRow).toBe(30);
    expect(top.topSpacerHeight).toBe(0);
    expect(top.bottomSpacerHeight).toBe((5000 - 30) * 28);

    const mid = computeVirtualRowWindow(5000, 28000, 560, 28, 10);
    expect(mid.startRow).toBe(990);
    expect(mid.endRow).toBe(1030);
    expect(mid.topSpacerHeight).toBe(990 * 28);
    expect(mid.bottomSpacerHeight).toBe((5000 - 1030) * 28);
  });
});
