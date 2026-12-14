import * as XLSX from 'xlsx';

export interface SheetMetadata {
  logicalName: string;
  physicalName: string;
  rowCount: number;
}

export interface SheetConfig {
  jpCol?: string;
  physCol?: string;
  startRow?: number;
  jpNameCell?: string;
  enNameCell?: string;
}

export interface ConfigGroupPathEntry extends SheetConfig {
  path: string;
  type: string;
}

export interface ConfigGroup {
  active: boolean;
  paths: ConfigGroupPathEntry[];
}

function normalizePathForConfig(p: string): string {
  return String(p || '').replace(/\\/g, '/').replace(/\/+$/, '');
}

/**
 * Serializes a SheetConfig into a canonical cache key string.
 */
export function serializeConfig(config?: SheetConfig): string {
  if (!config) return '';
  const normalized = {
    jpCol: normalizeColLetter(config.jpCol),
    physCol: normalizeColLetter(config.physCol),
    startRow: normalizeStartRow(config.startRow),
    jpNameCell: (config.jpNameCell || '').trim().toUpperCase(),
    enNameCell: (config.enNameCell || '').trim().toUpperCase()
  };
  if (
    !normalized.jpCol &&
    !normalized.physCol &&
    !normalized.startRow &&
    !normalized.jpNameCell &&
    !normalized.enNameCell
  ) {
    return '';
  }
  return JSON.stringify(normalized);
}

/**
 * Resolves the effective SheetConfig for a given Excel file path from active config groups.
 * Exact file matches take priority over folder matches; deepest matching folder wins.
 */
export function resolveConfigForFile(
  filePath: string,
  groups: ConfigGroup[]
): SheetConfig | undefined {
  if (!filePath || !Array.isArray(groups)) return undefined;
  const normFileLower = normalizePathForConfig(filePath).toLowerCase();

  let bestFolderMatchLen = -1;
  let bestFolderConfig: SheetConfig | undefined;

  for (const group of groups) {
    if (!group.active) continue;
    for (const p of group.paths || []) {
      const normCfg = normalizePathForConfig(p.path || '').toLowerCase();
      if (!normCfg) continue;

      const cfgObj: SheetConfig = {
        jpCol: p.jpCol,
        physCol: p.physCol,
        startRow: p.startRow,
        jpNameCell: p.jpNameCell,
        enNameCell: p.enNameCell
      };

      if (p.type === 'file' && normCfg === normFileLower) {
        return cfgObj;
      }

      if (
        p.type === 'folder' &&
        (normFileLower === normCfg || normFileLower.startsWith(`${normCfg}/`))
      ) {
        if (normCfg.length > bestFolderMatchLen) {
          bestFolderMatchLen = normCfg.length;
          bestFolderConfig = cfgObj;
        }
      }
    }
  }

  return bestFolderConfig;
}

const SQL_DATA_TYPES_AND_FLAGS = new Set([
  'CHAR', 'NCHAR', 'VARCHAR', 'VARCHAR2', 'NVARCHAR', 'NVARCHAR2',
  'NUMERIC', 'NUMBER', 'DECIMAL', 'DEC', 'INT', 'INTEGER', 'BIGINT',
  'SMALLINT', 'TINYINT', 'FLOAT', 'DOUBLE', 'REAL', 'DATE', 'DATETIME',
  'DATETIME2', 'SMALLDATETIME', 'TIMESTAMP', 'TIME', 'BIT', 'BOOLEAN',
  'BOOL', 'TEXT', 'NTEXT', 'CLOB', 'NCLOB', 'BLOB', 'BINARY', 'VARBINARY',
  'MONEY', 'XML', 'JSON', 'JSONB', 'UUID', 'UNIQUEIDENTIFIER',
  'NULL', 'NOT', 'PK', 'FK', 'UK', 'Y', 'N', 'YES', 'NO',
  'TRUE', 'FALSE', 'ASC', 'DESC', 'UNIQUE', 'INDEX', 'DBO'
]);

const JP_CHAR_REGEX = /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FAF]/;

/**
 * Normalizes a column specification (e.g., "b", " B ", or 1-based "2") to an Excel column letter.
 */
export function normalizeColLetter(col?: string | number): string {
  const s = String(col ?? '').trim().toUpperCase();
  if (!s) return '';
  if (/^\d+$/.test(s)) {
    const n = parseInt(s, 10);
    return n >= 1 ? XLSX.utils.encode_col(n - 1) : '';
  }
  return s.replace(/[^A-Z]/g, '');
}

/**
 * Normalizes a 1-based start row setting. Returns 0 when unspecified or invalid.
 */
export function normalizeStartRow(startRow?: number | string): number {
  const n = parseInt(String(startRow ?? ''), 10);
  return Number.isFinite(n) && n >= 1 ? n : 0;
}

function getCellText(cell: XLSX.CellObject | undefined): string {
  if (!cell) return '';
  if (cell.v !== undefined && cell.v !== null) return String(cell.v).trim();
  if (cell.w !== undefined && cell.w !== null) return String(cell.w).trim();
  return '';
}

function getWorksheetMaxRow(worksheet: XLSX.WorkSheet): number {
  if (!worksheet) return 0;
  if (worksheet['!ref']) {
    const range = XLSX.utils.decode_range(worksheet['!ref']);
    return range.e.r + 1;
  }
  let maxRow = -1;
  for (const key of Object.keys(worksheet)) {
    if (key.startsWith('!')) continue;
    const decoded = XLSX.utils.decode_cell(key);
    if (decoded && decoded.r > maxRow) maxRow = decoded.r;
  }
  return maxRow >= 0 ? maxRow + 1 : 0;
}

function isPureNumericOrFlag(s: string): boolean {
  return /^\d+(?:\.\d+)?$/.test(s) || (s.length === 1 && /^[A-Za-z0-9]$/.test(s));
}

function isGenericColumnHeader(s: string): boolean {
  const norm = s.replace(/[\s\u3000]+/g, '').toLowerCase();
  return /^(\u8ad6\u7406\u540d|\u7269\u7406\u540d|\u8ad6\u7406\u30ab\u30e9\u30e0\u540d|\u7269\u7406\u30ab\u30e9\u30e0\u540d|\u30ab\u30e9\u30e0\u8ad6\u7406\u540d|\u30ab\u30e9\u30e0\u7269\u7406\u540d|\u9805\u76ee\u8ad6\u7406\u540d|\u9805\u76ee\u7269\u7406\u540d|\u9805\u76ee\u540d|no\.?|\u756a\u53f7)$/.test(norm);
}

/**
 * Checks whether a string looks like a physical DB identifier rather than a SQL type or flag.
 */
function isPhysicalLike(s: string): boolean {
  if (!s || s.length < 2) return false;
  if (/^\d+$/.test(s)) return false;
  if (!/^[A-Za-z0-9_$#.]+$/.test(s) || !/[A-Za-z]/.test(s)) return false;
  const base = s.replace(/\([^)]*\)$/, '').toUpperCase();
  if (SQL_DATA_TYPES_AND_FLAGS.has(base)) return false;
  return true;
}

/**
 * Parses a worksheet to extract logical-to-physical column mappings.
 * Respects explicit Settings column/startRow config first, then falls back to
 * header-row detection and finally a single best-pair content profiler.
 */
export function parseTechnicalSheet(worksheet: XLSX.WorkSheet, config?: SheetConfig): Map<string, string> {
  const mapping = new Map<string, string>();
  if (!worksheet) return mapping;

  const jpCol = normalizeColLetter(config?.jpCol);
  const physCol = normalizeColLetter(config?.physCol);
  const explicitStartRow = normalizeStartRow(config?.startRow);

  // Stage 1: Explicit Configuration Mode (both JP and Physical columns specified)
  if (jpCol && physCol) {
    const startRow = explicitStartRow || 1;
    const endRow = getWorksheetMaxRow(worksheet);

    for (let r = startRow; r <= endRow; r++) {
      const logical = getCellText(worksheet[`${jpCol}${r}`]);
      const physical = getCellText(worksheet[`${physCol}${r}`]);

      if (!logical || !physical || logical === physical || logical.length >= 200) continue;
      if (isPureNumericOrFlag(logical)) continue;
      if (isGenericColumnHeader(logical) && isGenericColumnHeader(physical)) continue;

      if (!mapping.has(logical)) {
        mapping.set(logical, physical);
      }
    }
    return mapping;
  }

  const jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 1 }) as any[][];
  if (!jsonData || jsonData.length === 0) return mapping;

  const explicitJpIdx = jpCol ? XLSX.utils.decode_col(jpCol) : -1;
  const explicitPhysIdx = physCol ? XLSX.utils.decode_col(physCol) : -1;

  // Stage 2: Header-Row Detection Mode
  let bestRowScore = -1;
  let headerRowIndex = -1;
  let headerLogicalCol = -1;
  let headerPhysicalCol = -1;

  const headerScanLimit = Math.min(jsonData.length, 30);
  for (let i = 0; i < headerScanLimit; i++) {
    const row = jsonData[i] || [];
    const logicalCandidates: number[] = [];
    const physicalCandidates: number[] = [];
    let rowBonus = 0;

    for (let idx = 0; idx < row.length; idx++) {
      const s = String(row[idx] ?? '').trim().toLowerCase();
      if (!s) continue;

      if (s === 'no.' || s === 'no' || s === '\u756a\u53f7') rowBonus += 3;
      if (s === '\u578b' || s.includes('\u30bf\u30a4\u30d7') || s.includes('\u9577\u3055') || s.includes('\u7cbe\u5ea6')) rowBonus += 2;
      if (s.includes('\u5fc5\u9808') || s === 'pk') rowBonus += 1;

      // Ignore table-level metadata headers and index blocks
      if (s.includes('\u30c6\u30fc\u30d6\u30eb') || s.includes('table') || s.includes('index')) {
        if (s.includes('\u30c6\u30fc\u30d6\u30eb') && s.includes('\u540d')) rowBonus -= 20;
        continue;
      }

      const isLogicalHdr =
        (s.includes('\u8ad6\u7406') && (s.includes('\u540d') || s.includes('\u30ab\u30e9\u30e0') || s.includes('\u9805\u76ee'))) ||
        s === '\u8ad6\u7406' || s === 'jp' || s === 'japanese' || s === 'logical' || s === '\u9805\u76ee\u540d';
      const isPhysicalHdr =
        (s.includes('\u7269\u7406') && (s.includes('\u540d') || s.includes('\u30ab\u30e9\u30e0') || s.includes('\u9805\u76ee'))) ||
        s === '\u7269\u7406' || s === 'en' || s === 'english' || s === 'physical';

      if (isLogicalHdr) {
        logicalCandidates.push(idx);
        rowBonus += (s.includes('\u30ab\u30e9\u30e0') || s.includes('column') || s.includes('\u9805\u76ee')) ? 10 : 4;
      }
      if (isPhysicalHdr) {
        physicalCandidates.push(idx);
        rowBonus += (s.includes('\u30ab\u30e9\u30e0') || s.includes('column') || s.includes('\u9805\u76ee')) ? 10 : 4;
      }
    }

    if (logicalCandidates.length > 0 && physicalCandidates.length > 0) {
      let bestLi = -1;
      let bestPi = -1;
      let minDist = Infinity;

      for (const li of logicalCandidates) {
        for (const pi of physicalCandidates) {
          if (li === pi) continue;
          const dist = Math.abs(li - pi);
          if (dist < minDist) {
            minDist = dist;
            bestLi = li;
            bestPi = pi;
          }
        }
      }

      if (bestLi !== -1 && bestPi !== -1) {
        const proximityBonus = minDist === 1 ? 6 : 0;
        const totalScore = rowBonus + proximityBonus;
        if (totalScore > bestRowScore) {
          bestRowScore = totalScore;
          headerRowIndex = i;
          headerLogicalCol = bestLi;
          headerPhysicalCol = bestPi;
        }
      }
    }
  }

  if (headerRowIndex !== -1) {
    const finalLi = explicitJpIdx >= 0 ? explicitJpIdx : headerLogicalCol;
    const finalPi = explicitPhysIdx >= 0 ? explicitPhysIdx : headerPhysicalCol;
    if (finalLi !== finalPi) {
      const dataStartIdx =
        explicitStartRow > 0
          ? Math.max(headerRowIndex + 1, explicitStartRow - 1)
          : headerRowIndex + 1;

      for (let r = dataStartIdx; r < jsonData.length; r++) {
        const row = jsonData[r] || [];
        const logical = String(row[finalLi] ?? '').trim();
        const physical = String(row[finalPi] ?? '').trim();

        if (!logical || !physical || logical === physical || logical.length >= 200) continue;
        if (isPureNumericOrFlag(logical)) continue;
        if (isGenericColumnHeader(logical) && isGenericColumnHeader(physical)) continue;

        if (!mapping.has(logical)) {
          mapping.set(logical, physical);
        }
      }
      return mapping;
    }
  }

  // Stage 3: Safe 1-to-1 Fallback Profiler for headerless sheets
  const startIdx = explicitStartRow > 0 ? explicitStartRow - 1 : 0;
  interface ColProfile {
    jp: number;
    en: number;
    total: number;
    distinctEn: Set<string>;
    underscoreEn: number;
  }
  const colProfiles: Record<number, ColProfile> = {};

  const sampleLimit = Math.min(jsonData.length, startIdx + 100);
  for (let i = startIdx; i < sampleLimit; i++) {
    const row = jsonData[i] || [];
    row.forEach((cell, colIdx) => {
      const s = String(cell ?? '').trim();
      if (!s) return;

      if (!colProfiles[colIdx]) {
        colProfiles[colIdx] = { jp: 0, en: 0, total: 0, distinctEn: new Set(), underscoreEn: 0 };
      }
      colProfiles[colIdx].total++;

      if (JP_CHAR_REGEX.test(s)) {
        if (s.length < 50 && !isPureNumericOrFlag(s)) {
          colProfiles[colIdx].jp++;
        }
      } else if (isPhysicalLike(s)) {
        colProfiles[colIdx].en++;
        colProfiles[colIdx].distinctEn.add(s);
        if (s.includes('_')) colProfiles[colIdx].underscoreEn++;
      }
    });
  }

  const jpCols: number[] = [];
  const enCols: number[] = [];

  for (const colIdxStr of Object.keys(colProfiles)) {
    const colIdx = parseInt(colIdxStr, 10);
    const prof = colProfiles[colIdx];
    if (prof.jp > prof.total * 0.15 && prof.jp >= 2) jpCols.push(colIdx);
    if (prof.en > prof.total * 0.15 && prof.en >= 2) enCols.push(colIdx);
  }

  const candidateJpCols = explicitJpIdx >= 0 ? [explicitJpIdx] : jpCols;
  const candidateEnCols = explicitPhysIdx >= 0 ? [explicitPhysIdx] : enCols;

  let bestPair: { jp: number; en: number; score: number } | null = null;
  for (const jpIdx of candidateJpCols) {
    for (const enIdx of candidateEnCols) {
      if (jpIdx === enIdx) continue;
      let pairedCount = 0;
      for (let i = startIdx; i < sampleLimit; i++) {
        const row = jsonData[i] || [];
        const l = String(row[jpIdx] ?? '').trim();
        const p = String(row[enIdx] ?? '').trim();
        if (l && p && l !== p && !isPureNumericOrFlag(l)) pairedCount++;
      }
      if (pairedCount === 0) continue;

      const dist = Math.abs(jpIdx - enIdx);
      const proximityScore = dist === 1 ? 50 : Math.max(0, 20 - dist * 3);
      const profEn = colProfiles[enIdx];
      const distinctScore = profEn ? Math.min(30, profEn.distinctEn.size * 2) : 0;
      const underscoreScore = profEn ? profEn.underscoreEn * 2 : 0;
      const totalScore = pairedCount * 2 + proximityScore + distinctScore + underscoreScore;

      if (!bestPair || totalScore > bestPair.score) {
        bestPair = { jp: jpIdx, en: enIdx, score: totalScore };
      }
    }
  }

  if (bestPair) {
    for (let r = startIdx; r < jsonData.length; r++) {
      const row = jsonData[r] || [];
      const logical = String(row[bestPair.jp] ?? '').trim();
      const physical = String(row[bestPair.en] ?? '').trim();
      if (!logical || !physical || logical === physical || logical.length >= 200) continue;
      if (isPureNumericOrFlag(logical)) continue;
      if (isGenericColumnHeader(logical) && isGenericColumnHeader(physical)) continue;

      if (!mapping.has(logical)) {
        mapping.set(logical, physical);
      }
    }
  }

  return mapping;
}

/**
 * Normalizes raw or legacy metadata objects into a consistent SheetMetadata shape.
 */
export function normalizeSheetMetadata(raw: any): SheetMetadata {
  if (!raw || typeof raw !== 'object') {
    return { logicalName: '', physicalName: '', rowCount: 0 };
  }
  const logicalName = String(raw.logicalName ?? raw.logical ?? raw.jp ?? '').trim();
  const physicalName = String(raw.physicalName ?? raw.physical ?? raw.en ?? '').trim();
  const rowCount = Number(raw.rowCount) || 0;
  return { logicalName, physicalName, rowCount };
}

function isGenericHeaderLabel(val: string): boolean {
  const normalized = val.replace(/[\s\u3000]+/g, '').toLowerCase();
  return /^(\u8ad6\u7406\u540d|\u7269\u7406\u540d|\u30c6\u30fc\u30d6\u30eb\u8ad6\u7406\u540d|\u30c6\u30fc\u30d6\u30eb\u7269\u7406\u540d|\u8ad6\u7406\u30c6\u30fc\u30d6\u30eb\u540d|\u7269\u7406\u30c6\u30fc\u30d6\u30eb\u540d|\u30c6\u30fc\u30d6\u30eb\u540d|no\.?|\u756a\u53f7|\u9805\u76ee\u540d)$/.test(normalized);
}

/**
 * Extracts basic metadata (logical/physical table names) from a technical sheet.
 * Respects explicit jpNameCell / enNameCell settings without falling back to unrelated cells.
 */
export function extractSheetMetadata(worksheet: XLSX.WorkSheet, config?: SheetConfig): SheetMetadata {
  if (!worksheet) {
    return { logicalName: '', physicalName: '', rowCount: 0 };
  }

  const getCellValue = (cellAddress: string) => {
    const addr = cellAddress.trim().toUpperCase();
    if (!addr) return '';
    const direct = getCellText(worksheet[addr]);
    if (direct) return direct;

    const merges = worksheet['!merges'];
    if (!Array.isArray(merges) || merges.length === 0) return '';

    const pos = XLSX.utils.decode_cell(addr);
    for (const merge of merges) {
      if (
        pos.r >= merge.s.r &&
        pos.r <= merge.e.r &&
        pos.c >= merge.s.c &&
        pos.c <= merge.e.c
      ) {
        const originAddr = XLSX.utils.encode_cell(merge.s);
        return getCellText(worksheet[originAddr]);
      }
    }
    return '';
  };

  const explicitJpCell = config?.jpNameCell ? config.jpNameCell.trim().toUpperCase() : '';
  const explicitEnCell = config?.enNameCell ? config.enNameCell.trim().toUpperCase() : '';

  let logicalName = explicitJpCell ? getCellValue(explicitJpCell) : '';
  let physicalName = explicitEnCell ? getCellValue(explicitEnCell) : '';

  // Fallback 1: check default A2 (logical) and D2 (physical) only when not explicitly configured
  if (!explicitJpCell && !logicalName) {
    const candidateA2 = getCellValue('A2');
    if (candidateA2 && !isGenericHeaderLabel(candidateA2)) {
      logicalName = candidateA2;
    }
  }
  if (!explicitEnCell && !physicalName) {
    const candidateD2 = getCellValue('D2');
    if (candidateD2 && !isGenericHeaderLabel(candidateD2)) {
      physicalName = candidateD2;
    }
  }

  // Fallback 2: scan first 15 rows for table-level labels for unconfigured fields
  if ((!explicitJpCell && !logicalName) || (!explicitEnCell && !physicalName)) {
    const rows = XLSX.utils.sheet_to_json(worksheet, { header: 1, range: 0 }) as any[][];
    const rowLimit = Math.min(rows.length, 15);
    for (let r = 0; r < rowLimit; r++) {
      const row = rows[r] || [];
      for (let c = 0; c < row.length; c++) {
        const label = String(row[c] ?? '').trim();
        if (!label) continue;
        if (label.includes('\u30ab\u30e9\u30e0') || label.includes('\u9805\u76ee')) continue;

        const isTableLogicalLabel =
          (label.includes('\u30c6\u30fc\u30d6\u30eb') && label.includes('\u8ad6\u7406')) ||
          /^\u8ad6\u7406(?:\u30c6\u30fc\u30d6\u30eb)?\u540d(?:\u79f0)?/.test(label) ||
          /^(?:\u30c6\u30fc\u30d6\u30eb|\u8868|\u30a8\u30f3\u30c6\u30a3\u30c6\u30a3)(?:\u548c|\u8ad6\u7406)?\u540d(?:\u79f0)?(?:[\uff08(]\u8ad6\u7406[\uff09)])?/.test(label) ||
          /^(?:\u65e5\u672c\u8a9e\u540d|\u548c\u540d)$/.test(label);
        const isTablePhysicalLabel =
          (label.includes('\u30c6\u30fc\u30d6\u30eb') && label.includes('\u7269\u7406')) ||
          /^\u7269\u7406(?:\u30c6\u30fc\u30d6\u30eb)?\u540d/.test(label);

        if (!isTableLogicalLabel && !isTablePhysicalLabel) continue;

        let foundVal = '';
        for (let offset = 1; offset <= 3 && c + offset < row.length; offset++) {
          const rightCell = String(row[c + offset] ?? '').trim();
          if (rightCell && !isGenericHeaderLabel(rightCell)) {
            foundVal = rightCell;
            break;
          }
        }
        if (!foundVal && r + 1 < rows.length) {
          const belowCell = String((rows[r + 1] || [])[c] ?? '').trim();
          if (belowCell && !isGenericHeaderLabel(belowCell)) {
            foundVal = belowCell;
          }
        }

        if (!explicitJpCell && isTableLogicalLabel && !logicalName && foundVal) logicalName = foundVal;
        if (!explicitEnCell && isTablePhysicalLabel && !physicalName && foundVal) physicalName = foundVal;
      }
      if ((explicitJpCell || logicalName) && (explicitEnCell || physicalName)) break;
    }
  }

  return {
    logicalName,
    physicalName,
    rowCount: getWorksheetMaxRow(worksheet)
  };
}

/**
 * Extracts unique non-empty cell values from a worksheet for deep-search fallback
 * on sheets that do not follow a standard logical/physical column layout.
 */
export function extractRawSheetTerms(worksheet: XLSX.WorkSheet, maxCells = 1500): string[] {
  if (!worksheet) return [];
  const terms = new Set<string>();
  let scanned = 0;

  for (const key of Object.keys(worksheet)) {
    if (key.startsWith('!')) continue;
    scanned++;
    if (scanned > maxCells) break;

    const text = getCellText(worksheet[key]);
    if (text.length >= 2 && text.length <= 120) {
      terms.add(text);
    }
  }

  return Array.from(terms);
}
