import { describe, it, expect } from 'vitest';
import * as XLSX from 'xlsx';
import {
  normalizeSearchText,
  toHiragana,
  stripVietnameseDiacritics,
  toCompactIdentifier,
  parseSearchQuery,
  scoreTermAgainstText,
  matchSheetCandidate,
  scoreDictionaryEntry,
  filterAndRankFiles,
  filterAndRankFilesWithMatches,
  highlightSearchText
} from '../packages/plugins/translate/src/utils/search-utils.ts';
import {
  extractSheetMetadata,
  normalizeSheetMetadata,
  parseTechnicalSheet,
  extractRawSheetTerms,
  resolveConfigForFile,
  serializeConfig
} from '../packages/plugins/translate/src/sheet-parser.ts';
import {
  buildTranslationLookup,
  buildTranslationRegex,
  translateText
} from '../packages/plugins/translate/src/translation-engine.ts';

describe('Translate Search Utilities', () => {
  it('normalizes full-width ASCII, half-width Katakana, and spaces via NFKC', () => {
    expect(normalizeSearchText('\uff32\uff3f\uff33\uff39\uff2f\uff28\uff29\uff2e')).toBe('r_syohin');
    expect(normalizeSearchText('\uff10\uff12\u3000\uff8f\uff7d\uff80')).toBe('02 \u30de\u30b9\u30bf');
    expect(toHiragana('\u30de\u30b9\u30bf')).toBe('\u307e\u3059\u305f');
    expect(toHiragana('\uff8f\uff7d\uff80')).toBe('\u307e\u3059\u305f');
    expect(stripVietnameseDiacritics('Kh\u00e1ch h\u00e0ng \u0111\u1eb7c bi\u1ec7t')).toBe('khach hang dac biet');
    expect(toCompactIdentifier('R_SYOHIN-MST.01')).toBe('rsyohinmst01');
  });

  it('parses OR branches, AND tokens, full-width spaces, and -exclude terms', () => {
    const branches = parseSearchQuery('R_SYOHIN \u30de\u30b9\u30bf -BK | R_TENPO -OLD');
    expect(branches).toEqual([
      { includeTerms: ['R_SYOHIN', '\u30de\u30b9\u30bf'], excludeTerms: ['BK'] },
      { includeTerms: ['R_TENPO'], excludeTerms: ['OLD'] }
    ]);

    const fwSpace = parseSearchQuery('SYOHIN\u3000CODE');
    expect(fwSpace).toEqual([{ includeTerms: ['SYOHIN', 'CODE'], excludeTerms: [] }]);
  });

  it('matches sheet candidates across name, logicalName, physicalName, fileName, and columns', () => {
    const candidate = {
      name: 'R_SYOHIN',
      logicalName: '\u5546\u54c1\u30de\u30b9\u30bf',
      physicalName: 'R_SYOHIN_MST',
      fileName: '02.\u30de\u30b9\u30bf\u7ba1\u7406.xlsx',
      columns: new Map([
        ['\u5546\u54c1\u30b3\u30fc\u30c9', 'SYOHIN_CD'],
        ['\u58f2\u4fa1', 'BAIKA_VL']
      ])
    };

    // Exact sheet name
    const exact = matchSheetCandidate(candidate, parseSearchQuery('R_SYOHIN'));
    expect(exact.matched).toBe(true);
    expect(exact.score).toBe(100);

    // Full-width query against half-width sheet name
    const fwMatch = matchSheetCandidate(candidate, parseSearchQuery('\uff32\uff3f\uff33\uff39\uff2f\uff28\uff29\uff2e'));
    expect(fwMatch.matched).toBe(true);
    expect(fwMatch.score).toBe(100);

    // Hiragana query matching Katakana logicalName
    const kanaMatch = matchSheetCandidate(candidate, parseSearchQuery('\u307e\u3059\u305f'));
    expect(kanaMatch.matched).toBe(true);
    expect(kanaMatch.score).toBeGreaterThan(40);

    // Cross-field AND (physical token + Japanese logical token)
    const crossAnd = matchSheetCandidate(candidate, parseSearchQuery('SYOHIN \u30de\u30b9\u30bf'));
    expect(crossAnd.matched).toBe(true);

    // OR branch matching second branch
    const orMatch = matchSheetCandidate(candidate, parseSearchQuery('R_TENPO | BAIKA_VL'));
    expect(orMatch.matched).toBe(true);
    expect(orMatch.matchedColumns).toContain('BAIKA_VL');

    // Exclusion rejects sheet
    const excluded = matchSheetCandidate(candidate, parseSearchQuery('SYOHIN -MST'));
    expect(excluded.matched).toBe(false);

    // Fuzzy subsequence matching
    const fuzzy = matchSheetCandidate(candidate, parseSearchQuery('rsyhn'));
    expect(fuzzy.matched).toBe(true);
    expect(fuzzy.score).toBe(30);
  });

  it('ranks exact matches above prefix, substring, and fuzzy matches', () => {
    const branches = parseSearchQuery('SYOHIN');
    const exact = matchSheetCandidate({ name: 'SYOHIN', fileName: 'a.xlsx' }, branches);
    const prefix = matchSheetCandidate({ name: 'SYOHIN_MST', fileName: 'a.xlsx' }, branches);
    const contains = matchSheetCandidate({ name: 'R_SYOHIN_MST', fileName: 'a.xlsx' }, branches);
    const fileOnly = matchSheetCandidate({ name: 'OTHER_TBL', fileName: 'SYOHIN.xlsx' }, branches);

    expect(exact.score).toBeGreaterThan(prefix.score);
    expect(prefix.score).toBeGreaterThan(contains.score);
    expect(contains.score).toBeGreaterThan(fileOnly.score);
  });

  it('scores dictionary entries with Vietnamese diacritic folding and strict mode', () => {
    const entry = {
      jp: '\u9867\u5ba2\u30de\u30b9\u30bf',
      en: 'CUSTOMER_MST',
      vi: 'Kh\u00e1ch h\u00e0ng'
    };

    expect(scoreDictionaryEntry(entry, 'khach hang', false)).toBeGreaterThan(80);
    expect(scoreDictionaryEntry(entry, 'khach -mst', false)).toBe(0);
    expect(scoreDictionaryEntry(entry, '\u9867\u5ba2\u307e\u3059\u305f', false)).toBeGreaterThan(50);

    // Strict mode requires exact normalized match
    expect(scoreDictionaryEntry(entry, 'CUSTOMER', true)).toBe(0);
    expect(scoreDictionaryEntry(entry, 'CUSTOMER_MST', true)).toBe(100);
  });

  it('filters and ranks file paths cleanly', () => {
    const files = [
      'C:/docs/05.other/SYOHIN_BACKUP.xlsx',
      'C:/docs/02.master/R_SYOHIN.xlsx',
      'C:/docs/01.common/TENPO.xlsx'
    ];
    const ranked = filterAndRankFiles(files, 'syohin -backup');
    expect(ranked).toEqual(['C:/docs/02.master/R_SYOHIN.xlsx']);
  });

  it('highlights matches safely while escaping HTML and supporting NFKC/diacritics', () => {
    const xss = highlightSearchText('<script>alert("x")</script> SYOHIN', 'syohin');
    expect(xss).toContain('&lt;script&gt;');
    expect(xss).toContain('<mark class="search-hl">SYOHIN</mark>');

    const vi = highlightSearchText('Kh\u00e1ch h\u00e0ng VIP', 'khach hang', 'local-match');
    expect(vi).toBe('<mark class="local-match">Kh\u00e1ch h\u00e0ng</mark> VIP');

    const hwKana = highlightSearchText('\uff8f\uff7d\uff80\u7ba1\u7406', '\u307e\u3059\u305f');
    expect(hwKana).toBe('<mark class="search-hl">\uff8f\uff7d\uff80</mark>\u7ba1\u7406');
  });
});

describe('Sheet Parser & Translation Engine', () => {
  it('extracts metadata from explicit config, default A2/D2, and fallback table labels', () => {
    const wsDefault = XLSX.utils.aoa_to_sheet([
      ['Header1', '', '', 'Header2'],
      ['\u5546\u54c1\u30de\u30b9\u30bf', '', '', 'R_SYOHIN'],
      ['col1', 'col2']
    ]);
    expect(extractSheetMetadata(wsDefault)).toEqual({
      logicalName: '\u5546\u54c1\u30de\u30b9\u30bf',
      physicalName: 'R_SYOHIN',
      rowCount: 3
    });

    const wsCustom = XLSX.utils.aoa_to_sheet([
      ['', '', ''],
      ['', '\u5e97\u8217\u30de\u30b9\u30bf', 'R_TENPO']
    ]);
    expect(extractSheetMetadata(wsCustom, { jpNameCell: 'B2', enNameCell: 'C2' })).toEqual({
      logicalName: '\u5e97\u8217\u30de\u30b9\u30bf',
      physicalName: 'R_TENPO',
      rowCount: 2
    });

    const wsFallback = XLSX.utils.aoa_to_sheet([
      ['\u30c6\u30fc\u30d6\u30eb\u8ad6\u7406\u540d', '\u53d6\u5f15\u5148\u30de\u30b9\u30bf'],
      ['\u30c6\u30fc\u30d6\u30eb\u7269\u7406\u540d', 'R_TORIHIKISAKI'],
      ['\u30ab\u30e9\u30e0\u8ad6\u7406\u540d', '\u30ab\u30e9\u30e0\u7269\u7406\u540d']
    ]);
    expect(extractSheetMetadata(wsFallback)).toEqual({
      logicalName: '\u53d6\u5f15\u5148\u30de\u30b9\u30bf',
      physicalName: 'R_TORIHIKISAKI',
      rowCount: 3
    });
  });

  it('normalizes legacy metadata objects and parses explicit/auto technical sheets', () => {
    expect(normalizeSheetMetadata({ logical: 'JP', physical: 'EN', rowCount: 42 })).toEqual({
      logicalName: 'JP',
      physicalName: 'EN',
      rowCount: 42
    });

    const ws = XLSX.utils.aoa_to_sheet([
      ['No', 'Physical', 'Logical'],
      [1, 'SYOHIN_CD', '\u5546\u54c1\u30b3\u30fc\u30c9'],
      [2, 'BAIKA_VL', '\u58f2\u4fa1']
    ]);
    const mapping = parseTechnicalSheet(ws, { jpCol: 'C', physCol: 'B', startRow: 2 });
    expect(mapping.get('\u5546\u54c1\u30b3\u30fc\u30c9')).toBe('SYOHIN_CD');
    expect(mapping.get('\u58f2\u4fa1')).toBe('BAIKA_VL');

    const rawTerms = extractRawSheetTerms(ws);
    expect(rawTerms).toContain('SYOHIN_CD');
    expect(rawTerms).toContain('\u5546\u54c1\u30b3\u30fc\u30c9');
  });

  it('performs O(1) longest-match-first case-insensitive translation', () => {
    const lookup = new Map([
      ['SYOHIN', '\u5546\u54c1'],
      ['SYOHIN_CD', '\u5546\u54c1\u30b3\u30fc\u30c9']
    ]);
    const regex = buildTranslationRegex(lookup);
    const out = translateText('SELECT syohin_cd, SYOHIN FROM tbl', regex, lookup);
    expect(out).toBe('SELECT \u5546\u54c1\u30b3\u30fc\u30c9, \u5546\u54c1 FROM tbl');
  });

  it('extracts Japanese DB spec columns accurately in auto mode without SQL type overwrite', () => {
    const ws = XLSX.utils.aoa_to_sheet([
      ['\u30c6\u30fc\u30d6\u30eb\u8ad6\u7406\u540d', '', '', '\u30c6\u30fc\u30d6\u30eb\u7269\u7406\u540d', '', '', '', '', '', '\u30b9\u30ad\u30fc\u30de', '', '\u30c6\u30fc\u30d6\u30eb\u4e00\u89a7'],
      ['\u5546\u54c1\u30de\u30b9\u30bf', '', '', 'R_SYOHIN', '', '', '', '', '', 'dbo'],
      [],
      ['No.', '\u8ad6\u7406\u30ab\u30e9\u30e0\u540d', '\u7269\u7406\u30ab\u30e9\u30e0\u540d', '\u578b', '\u9577\u3055', '\u7cbe\u5ea6', '\u521d\u671f\u5024', '\u5fc5\u9808', 'PK', '\u5099\u8003', '', 'INDEX\u5b9a\u7fa9'],
      ['1', '\u5546\u54c1\u30b3\u30fc\u30c9', 'SYOHIN_CD', 'CHAR', '14', '', '', 'Y', '1', '', '', 'INDEX\u540d', 'UNIQUE\u5236\u7d04', '\u7269\u7406\u30ab\u30e9\u30e0\u540d', '\u30bd\u30fc\u30c8\u9806'],
      ['2', '\u6709\u52b9\u65e5', 'YUKO_DT', 'CHAR', '8', '', '', 'Y', '2', '', '', 'IDX1_R_SYOHIN', '', 'SYOHIN_CD'],
      ['3', '\u30b7\u30b9\u30c6\u30e0\u533a\u5206', 'SYSTEM_KB', 'VARCHAR', '1', '', '', 'Y', '', '', '', 'IDX2_R_SYOHIN', '', 'NEW_SYOHIN_CD'],
      ['4', '\u58f2\u4fa1', 'BAIKA_VL', 'NUMERIC', '13', '2']
    ]);

    const autoMap = parseTechnicalSheet(ws);
    expect(autoMap.get('\u5546\u54c1\u30b3\u30fc\u30c9')).toBe('SYOHIN_CD');
    expect(autoMap.get('\u6709\u52b9\u65e5')).toBe('YUKO_DT');
    expect(autoMap.get('\u30b7\u30b9\u30c6\u30e0\u533a\u5206')).toBe('SYSTEM_KB');
    expect(autoMap.get('\u58f2\u4fa1')).toBe('BAIKA_VL');
    expect(autoMap.has('\u30b9\u30ad\u30fc\u30de')).toBe(false);
    expect(autoMap.has('dbo')).toBe(false);
    expect(autoMap.has('INDEX\u540d')).toBe(false);
    expect(autoMap.has('1')).toBe(false);
    expect(autoMap.size).toBe(4);
  });

  it('strictly obeys explicit Settings column/startRow config (including swapped and lowercase/numeric)', () => {
    const ws = XLSX.utils.aoa_to_sheet([
      ['\u30c6\u30fc\u30d6\u30eb\u8ad6\u7406\u540d', '', '', '\u30c6\u30fc\u30d6\u30eb\u7269\u7406\u540d'],
      ['\u5546\u54c1\u30de\u30b9\u30bf', '', '', 'R_SYOHIN'],
      [],
      ['No.', '\u8ad6\u7406\u30ab\u30e9\u30e0\u540d', '\u7269\u7406\u30ab\u30e9\u30e0\u540d', '\u578b'],
      ['1', '\u5546\u54c1\u30b3\u30fc\u30c9', 'SYOHIN_CD', 'CHAR'],
      ['2', '\u58f2\u4fa1', 'BAIKA_VL', 'NUMERIC']
    ]);

    // Standard B -> C starting at row 5
    const explicit = parseTechnicalSheet(ws, { jpCol: 'B', physCol: 'C', startRow: 5 });
    expect(Array.from(explicit.entries())).toEqual([
      ['\u5546\u54c1\u30b3\u30fc\u30c9', 'SYOHIN_CD'],
      ['\u58f2\u4fa1', 'BAIKA_VL']
    ]);

    // Lowercase and numeric startRow string
    const normalized = parseTechnicalSheet(ws, { jpCol: ' b ', physCol: ' c ', startRow: '6' });
    expect(Array.from(normalized.entries())).toEqual([
      ['\u58f2\u4fa1', 'BAIKA_VL']
    ]);

    // Swapped explicit config C -> B strictly overrides column order
    const swapped = parseTechnicalSheet(ws, { jpCol: 'C', physCol: 'B', startRow: 5 });
    expect(Array.from(swapped.entries())).toEqual([
      ['SYOHIN_CD', '\u5546\u54c1\u30b3\u30fc\u30c9'],
      ['BAIKA_VL', '\u58f2\u4fa1']
    ]);
  });

  it('parses table-list sheet headers and headerless fallback sheets safely without SQL type pollution', () => {
    const wsTableList = XLSX.utils.aoa_to_sheet([
      ['\u30c6\u30fc\u30d6\u30eb\u4e00\u89a7'],
      [],
      [],
      ['\u8ad6\u7406\u540d', '\u7269\u7406\u540d', '\u5099\u8003'],
      ['\u65e5\u5225\u55b6\u696d\u5b9f\u7e3e\u30c7\u30fc\u30bf', 'DT_DAY_EIGYO_JISEKI', ''],
      ['\u65e5\u5272\u4e88\u7b97\u30c7\u30fc\u30bf', 'DT_HIWARI_YOSAN', '']
    ]);
    const listMap = parseTechnicalSheet(wsTableList);
    expect(listMap.has('\u8ad6\u7406\u540d')).toBe(false);
    expect(listMap.get('\u65e5\u5225\u55b6\u696d\u5b9f\u7e3e\u30c7\u30fc\u30bf')).toBe('DT_DAY_EIGYO_JISEKI');
    expect(listMap.get('\u65e5\u5272\u4e88\u7b97\u30c7\u30fc\u30bf')).toBe('DT_HIWARI_YOSAN');

    const wsHeaderless = XLSX.utils.aoa_to_sheet([
      ['\u5546\u54c1\u30b3\u30fc\u30c9', 'SYOHIN_CD', 'CHAR'],
      ['\u5e97\u8217\u30b3\u30fc\u30c9', 'TENPO_CD', 'CHAR'],
      ['\u58f2\u4fa1', 'BAIKA_VL', 'NUMERIC']
    ]);
    const headerlessMap = parseTechnicalSheet(wsHeaderless);
    expect(headerlessMap.get('\u5546\u54c1\u30b3\u30fc\u30c9')).toBe('SYOHIN_CD');
    expect(headerlessMap.get('\u5e97\u8217\u30b3\u30fc\u30c9')).toBe('TENPO_CD');
    expect(headerlessMap.get('\u58f2\u4fa1')).toBe('BAIKA_VL');
  });

  it('does not override explicit jpNameCell/enNameCell when target cell is empty', () => {
    const ws = XLSX.utils.aoa_to_sheet([
      ['\u30c6\u30fc\u30d6\u30eb\u8ad6\u7406\u540d', '\u672c\u6765\u306e\u540d\u524d'],
      ['\u5546\u54c1\u30de\u30b9\u30bf', '', '', 'R_SYOHIN']
    ]);
    const meta = extractSheetMetadata(ws, { jpNameCell: 'Z9', enNameCell: 'D2' });
    expect(meta.logicalName).toBe('');
    expect(meta.physicalName).toBe('R_SYOHIN');
  });

  it('resolves file and folder configs case-insensitively with folder boundary and specificity checks', () => {
    const groups = [
      {
        active: false,
        paths: [{ path: 'C:\\Docs\\Master', type: 'folder', jpCol: 'Z', physCol: 'Y' }]
      },
      {
        active: true,
        paths: [
          { path: 'C:\\Docs\\Sub', type: 'folder', jpCol: 'B', physCol: 'C', startRow: 5 },
          { path: 'C:\\Docs\\Sub\\Deep', type: 'folder', jpCol: 'D', physCol: 'E', startRow: 10 },
          { path: 'C:\\Docs\\Sub\\Deep\\Special.xlsx', type: 'file', jpCol: 'C', physCol: 'B', startRow: 2 }
        ]
      }
    ];

    // Exact file override wins over deepest folder
    expect(resolveConfigForFile('c:/docs/sub/deep/special.xlsx', groups)).toEqual({
      jpCol: 'C',
      physCol: 'B',
      startRow: 2,
      jpNameCell: undefined,
      enNameCell: undefined
    });

    // Deepest folder wins over parent folder
    expect(resolveConfigForFile('C:/Docs/Sub/Deep/Other.xlsx', groups)?.jpCol).toBe('D');

    // Sibling folder prefix "Sub2" does NOT falsely match "Sub"
    expect(resolveConfigForFile('C:/Docs/Sub2/Other.xlsx', groups)).toBeUndefined();

    // Config serialization canonicalizes whitespace/case/numeric columns
    expect(serializeConfig({ jpCol: ' b ', physCol: ' c ', startRow: 5 })).toBe(
      serializeConfig({ jpCol: '2', physCol: '3', startRow: '5' })
    );
  });

  it('strictly excludes Base Dictionary entries across jp, en, and vi when ONLY mode is enabled', () => {
    const activeSheetEntries = [
      {
        sheetName: 'R_SYOHIN',
        logicalName: '\u5546\u54c1\u30de\u30b9\u30bf',
        physicalName: 'R_SYOHIN',
        mapping: new Map([
          ['\u5546\u54c1\u30b3\u30fc\u30c9', 'SYOHIN_CD'],
          ['\u58f2\u4fa1', 'BAIKA_VL']
        ])
      }
    ];

    // Base dictionary contains both an overlapping key (SYOHIN_CD) and a base-only key (TENPO_CD)
    const baseLookupJp = new Map([
      ['SYOHIN_CD', '\u5546\u54c1CD(\u30d9\u30fc\u30b9)'],
      ['TENPO_CD', '\u5e97\u8217\u30b3\u30fc\u30c9']
    ]);
    const baseTargetJp = new Set(['\u5546\u54c1CD(\u30d9\u30fc\u30b9)', '\u5e97\u8217\u30b3\u30fc\u30c9']);

    // 1. ONLY mode + JP: translates sheet words only, ignores TENPO_CD, keeps SYOHIN_CD purely 'tech'
    const onlyJp = buildTranslationLookup({
      targetLang: 'jp',
      onlySelectedSheets: true,
      activeSheetEntries,
      baseLookup: baseLookupJp,
      baseTargetWords: baseTargetJp
    });
    expect(onlyJp.lookup.get('SYOHIN_CD')).toBe('\u5546\u54c1\u30b3\u30fc\u30c9');
    expect(onlyJp.lookup.get('R_SYOHIN')).toBe('\u5546\u54c1\u30de\u30b9\u30bf');
    expect(onlyJp.lookup.has('TENPO_CD')).toBe(false);
    expect(onlyJp.wordSourceMap.get('SYOHIN_CD')?.type).toBe('tech');
    expect(onlyJp.wordSourceMap.has('TENPO_CD')).toBe(false);
    expect(translateText('SELECT SYOHIN_CD, TENPO_CD FROM R_SYOHIN', onlyJp.regex, onlyJp.lookup)).toBe(
      'SELECT \u5546\u54c1\u30b3\u30fc\u30c9, TENPO_CD FROM \u5546\u54c1\u30de\u30b9\u30bf'
    );

    // 2. ONLY mode + EN: translates logical -> physical from sheet only
    const baseLookupEn = new Map([
      ['\u5546\u54c1\u30b3\u30fc\u30c9', 'SYOHIN_CD_BASE'],
      ['\u5e97\u8217\u30b3\u30fc\u30c9', 'TENPO_CD']
    ]);
    const onlyEn = buildTranslationLookup({
      targetLang: 'en',
      onlySelectedSheets: true,
      activeSheetEntries,
      baseLookup: baseLookupEn,
      baseTargetWords: new Set(['SYOHIN_CD_BASE', 'TENPO_CD'])
    });
    expect(onlyEn.lookup.get('\u5546\u54c1\u30b3\u30fc\u30c9')).toBe('SYOHIN_CD');
    expect(onlyEn.lookup.has('\u5e97\u8217\u30b3\u30fc\u30c9')).toBe(false);
    expect(onlyEn.wordSourceMap.get('\u5546\u54c1\u30b3\u30fc\u30c9')?.type).toBe('tech');
    expect(translateText('\u5546\u54c1\u30b3\u30fc\u30c9 \u5e97\u8217\u30b3\u30fc\u30c9', onlyEn.regex, onlyEn.lookup)).toBe(
      'SYOHIN_CD \u5e97\u8217\u30b3\u30fc\u30c9'
    );

    // 3. ONLY mode + VI: must NOT bridge through Base Dictionary
    const baseLookupVi = new Map([
      ['SYOHIN_CD', 'Ma san pham'],
      ['\u5546\u54c1\u30b3\u30fc\u30c9', 'Ma hang hoa'],
      ['TENPO_CD', 'Ma cua hang']
    ]);
    const onlyVi = buildTranslationLookup({
      targetLang: 'vi',
      onlySelectedSheets: true,
      activeSheetEntries,
      baseLookup: baseLookupVi,
      baseTargetWords: new Set(['Ma san pham', 'Ma cua hang'])
    });
    expect(onlyVi.lookup.size).toBe(0);
    expect(onlyVi.regex).toBeNull();
    expect(translateText('SELECT SYOHIN_CD, TENPO_CD', onlyVi.regex, onlyVi.lookup)).toBe(
      'SELECT SYOHIN_CD, TENPO_CD'
    );

    // 4. ONLY mode with zero active sheets produces empty lookup
    const onlyEmpty = buildTranslationLookup({
      targetLang: 'jp',
      onlySelectedSheets: true,
      activeSheetEntries: [],
      baseLookup: baseLookupJp,
      baseTargetWords: baseTargetJp
    });
    expect(onlyEmpty.lookup.size).toBe(0);
    expect(onlyEmpty.regex).toBeNull();
    expect(translateText('SELECT TENPO_CD', onlyEmpty.regex, onlyEmpty.lookup)).toBe('SELECT TENPO_CD');

    // 5. Normal mode (onlySelectedSheets: false): Base fallback works, collisions upgrade to 'composed', and VI bridges via Base
    const normalJp = buildTranslationLookup({
      targetLang: 'jp',
      onlySelectedSheets: false,
      activeSheetEntries,
      baseLookup: baseLookupJp,
      baseTargetWords: baseTargetJp
    });
    expect(normalJp.lookup.get('TENPO_CD')).toBe('\u5e97\u8217\u30b3\u30fc\u30c9');
    expect(normalJp.wordSourceMap.get('TENPO_CD')?.type).toBe('base');
    expect(normalJp.wordSourceMap.get('SYOHIN_CD')?.type).toBe('composed');

    const normalVi = buildTranslationLookup({
      targetLang: 'vi',
      onlySelectedSheets: false,
      activeSheetEntries,
      baseLookup: baseLookupVi,
      baseTargetWords: new Set(['Ma san pham', 'Ma cua hang'])
    });
    expect(normalVi.lookup.get('SYOHIN_CD')).toBe('Ma san pham');
    expect(normalVi.lookup.get('TENPO_CD')).toBe('Ma cua hang');
  });

  it('reads merged Japanese table-name cells, expanded Japanese table labels, and matches compact Kana names', () => {
    // 1. Merged cell resolution when jpNameCell points inside a merge range
    const wsMerged = XLSX.utils.aoa_to_sheet([
      ['\u30c6\u30fc\u30d6\u30eb\u60c5\u5831'],
      ['\u30e6\u30fc\u30b6\u30fc\u30de\u30b9\u30bf', '', '', 'M_USER']
    ]);
    wsMerged['!merges'] = [{ s: { r: 1, c: 0 }, e: { r: 1, c: 2 } }];
    const mergedMeta = extractSheetMetadata(wsMerged, { jpNameCell: 'B2', enNameCell: 'D2' });
    expect(mergedMeta.logicalName).toBe('\u30e6\u30fc\u30b6\u30fc\u30de\u30b9\u30bf');
    expect(mergedMeta.physicalName).toBe('M_USER');

    // Explicit empty cell outside merges still stays empty
    const emptyExplicit = extractSheetMetadata(wsMerged, { jpNameCell: 'Z9', enNameCell: 'D2' });
    expect(emptyExplicit.logicalName).toBe('');

    // 2. Expanded Japanese table-name labels in fallback scan
    const wsLabels = XLSX.utils.aoa_to_sheet([
      ['\u30c6\u30fc\u30d6\u30eb\u548c\u540d', '\u4ed5\u5165\u5b9f\u7e3e'],
      ['\u7269\u7406\u540d', 'DT_SHIIRE_JISEKI']
    ]);
    const labelMeta = extractSheetMetadata(wsLabels);
    expect(labelMeta.logicalName).toBe('\u4ed5\u5165\u5b9f\u7e3e');
    expect(labelMeta.physicalName).toBe('DT_SHIIRE_JISEKI');

    // 3. Kana + separator/parentheses compact matching on Japanese logicalName
    const matchRes = matchSheetCandidate(
      {
        name: 'M_USER',
        logicalName: '\u30e6\u30fc\u30b6\u30fc\uff08\u30de\u30b9\u30bf\uff09',
        physicalName: 'M_USER',
        fileName: '01.\u30de\u30b9\u30bf.xlsx'
      },
      parseSearchQuery('\u3086\u30fc\u3056\u30fc\u307e\u3059\u305f')
    );
    expect(matchRes.matched).toBe(true);
    expect(matchRes.score).toBeGreaterThanOrEqual(70);
  });

  it('filters files by embedded sheet names/JP names and restricts ALL SHEETS search to sheet and column names when includeFileName is false', () => {
    const files = [
      'C:\\Docs\\01_Master.xlsx',
      'C:\\Docs\\02_Sales.xlsx'
    ];
    const fileSheetsMap = new Map([
      [
        'C:\\Docs\\01_Master.xlsx',
        [
          { name: 'R_SHIME_KAIKEI', logicalName: '\u7de0\u4f1a\u8a08\u30de\u30b9\u30bf', physicalName: 'R_SHIME_KAIKEI' }
        ]
      ],
      [
        'C:\\Docs\\02_Sales.xlsx',
        [
          { name: 'DT_URIAGE', logicalName: '\u58f2\u4e0a\u5b9f\u7e3e', physicalName: 'DT_URIAGE' }
        ]
      ]
    ]);

    // Filter files by sheet physical name
    const bySheet = filterAndRankFilesWithMatches(files, 'R_SHIME_KAIKEI', fileSheetsMap);
    expect(bySheet.map(x => x.file)).toEqual(['C:\\Docs\\01_Master.xlsx']);
    expect(bySheet[0].matchedSheets).toContain('R_SHIME_KAIKEI');

    // Filter files by sheet Japanese logical name
    const byJpSheet = filterAndRankFiles(files, '\u58f2\u4e0a\u5b9f\u7e3e', fileSheetsMap);
    expect(byJpSheet).toEqual(['C:\\Docs\\02_Sales.xlsx']);

    // ALL SHEETS mode (includeFileName: false) ignores fileName but matches sheet & column names
    const candidate = {
      name: 'DT_URIAGE',
      logicalName: '\u58f2\u4e0a\u5b9f\u7e3e',
      physicalName: 'DT_URIAGE',
      fileName: '02_Sales.xlsx',
      columns: new Map([['\u58f2\u4e0a\u91d1\u984d', 'URIAGE_VL']])
    };
    expect(matchSheetCandidate(candidate, parseSearchQuery('Sales'), { includeFileName: false }).matched).toBe(false);
    expect(matchSheetCandidate(candidate, parseSearchQuery('DT_URIAGE'), { includeFileName: false }).matched).toBe(true);
    expect(matchSheetCandidate(candidate, parseSearchQuery('URIAGE_VL'), { includeFileName: false }).matched).toBe(true);
    expect(matchSheetCandidate(candidate, parseSearchQuery('\u58f2\u4e0a\u91d1\u984d'), { includeFileName: false }).matched).toBe(true);
  });
});
