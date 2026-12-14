import { ref, shallowRef, watch, nextTick } from 'vue';
import * as XLSX from 'xlsx';
import { invoke } from '@tauri-apps/api/core';
import {
  translateInput,
  translateOutput,
  sharedTargetLang,
  useFileSystem,
  useGlobalLoading,
  advancedTranslateGroups
} from '@vinx/sdk';
import {
  buildTranslationLookup,
  translateText,
  type WordSourceInfo,
  type SheetLookupEntry
} from './translation-engine';
import {
  parseTechnicalSheet,
  extractSheetMetadata,
  normalizeSheetMetadata,
  extractRawSheetTerms,
  resolveConfigForFile,
  serializeConfig,
  SheetConfig,
  SheetMetadata
} from './sheet-parser';

export { resolveConfigForFile, serializeConfig };
export type { WordSourceInfo };
import { useCacheManager } from './utils/cache-manager';
import { parseSearchQuery, scoreTermAgainstText } from './utils/search-utils';

export function normalizeFilePath(p: string): string {
  return String(p || '').replace(/\\/g, '/').replace(/\/+$/, '');
}

export function makeSheetKey(file: string, sheet: string): string {
  return `${file}::${sheet}`;
}

export function parseSheetKey(fullKey: string): { file: string; sheet: string } {
  const idx = fullKey.lastIndexOf('::');
  if (idx === -1) return { file: fullKey, sheet: '' };
  return {
    file: fullKey.slice(0, idx),
    sheet: fullKey.slice(idx + 2)
  };
}

function toUint8Array(bytes: any): Uint8Array {
  if (bytes instanceof Uint8Array) return bytes;
  if (Array.isArray(bytes)) return new Uint8Array(bytes);
  if (bytes && bytes.buffer) return new Uint8Array(bytes.buffer);
  return new Uint8Array(bytes || []);
}

function isExcelFileName(path: string): boolean {
  const baseName = path.split(/[/\\]/).pop() || '';
  if (baseName.startsWith('~$')) return false;
  return /\.(xlsx|xlsm|xls)$/i.test(baseName);
}

// --- Global Shared State (Singleton) ---
const subTab = ref<'dictionary' | 'quick-translate'>('quick-translate');
const dictionaryData = shallowRef<any[]>([]);
const isLoading = ref(false);
const localSearchQuery = ref('');

const isOnlySelectedSheets = ref(false);
const isStrict = ref(false);

const advancedDictData = shallowRef<Map<string, Map<string, string>>>(new Map());

const selectedFolder = ref<string>('');
const excelFilesInFolder = shallowRef<string[]>([]);
const selectedFiles = ref<Set<string>>(new Set());
const fileSheetsData = shallowRef<Map<string, string[]>>(new Map());
const selectedSheets = ref<Set<string>>(new Set());
const activeSheets = ref<Set<string>>(new Set());

const fileSheetCounts = shallowRef<Record<string, number>>({});
const sheetRowCounts = shallowRef<Record<string, number>>({});
const sheetMetadata = shallowRef<Record<string, SheetMetadata>>({});
const fileLoadErrors = shallowRef<Record<string, string>>({});
const loadingFiles = ref<Set<string>>(new Set());

const fileSearchQuery = ref('');
const sheetSearchQuery = ref('');
const contentSearchMatches = shallowRef<Map<string, string[]>>(new Map());
const lastDeepSearchQuery = ref('');
const isDeepSearching = ref(false);

const wordSourceMap = shallowRef<Map<string, WordSourceInfo>>(new Map());

let loadingCount = 0;
let activeScanToken = 0;
const loadedFileConfigKeys = new Map<string, string>();
const loadedSheetConfigKeys = new Map<string, string>();

const { globalLoading: loadingState } = useGlobalLoading();

export function useTranslateManager() {
  const { readBinary } = useFileSystem();
  const { loadCache, saveCache } = useCacheManager();
  const { showLoading, hideLoading, updateProgress } = useGlobalLoading();

  const startLoading = (msg: string) => {
    loadingCount++;
    showLoading(msg);
  };

  const stopLoading = () => {
    loadingCount = Math.max(0, loadingCount - 1);
    if (loadingCount === 0) {
      hideLoading();
    }
  };

  // Translation Engine State
  const debouncedInput = ref(translateInput.value);
  const cachedLookup = shallowRef<Map<string, string>>(new Map());
  const translationRegex = shallowRef<RegExp | null>(null);
  const sourceWordsList = shallowRef<string[]>([]);
  const targetWordsList = shallowRef<string[]>([]);

  // Base Dictionary Memoization
  const baseSourceWords = shallowRef<Set<string>>(new Set());
  const baseTargetWords = shallowRef<Set<string>>(new Set());
  const baseLookupPart = shallowRef<Map<string, string>>(new Map());

  // --- Internal Helpers ---

  const getConfigForFile = (filePath: string): SheetConfig | undefined => {
    return resolveConfigForFile(filePath, advancedTranslateGroups.value);
  };

  const autoSelectSheetFromInput = async (text: string) => {
    if (!text || text.trim().length < 3 || selectedSheets.value.size > 0 || isOnlySelectedSheets.value) {
      return false;
    }

    const rawTokens = text.split(/[\n\s,]+/).map(t => t.trim()).filter(t => t.length >= 3);
    const keywords = [...new Set(rawTokens)].slice(0, 30);
    if (keywords.length === 0) return false;

    let bestSheetKey = '';
    let maxScore = 0;

    for (const file of excelFilesInFolder.value) {
      const configKey = serializeConfig(getConfigForFile(file));
      const cached = await loadCache(file, configKey);
      const mappings = cached?.sheetMappings as Record<string, Record<string, string>> | undefined;
      if (!mappings) continue;

      for (const sheetName of Object.keys(mappings)) {
        const mapping = mappings[sheetName];
        if (!mapping) continue;
        let currentScore = 0;

        for (const query of keywords) {
          const searchTerm = query.toLowerCase();
          for (const [logical, physical] of Object.entries(mapping)) {
            if (
              logical.toLowerCase() === searchTerm ||
              (physical && String(physical).toLowerCase() === searchTerm)
            ) {
              currentScore++;
              break;
            }
          }
        }

        if (currentScore > maxScore) {
          maxScore = currentScore;
          bestSheetKey = makeSheetKey(file, sheetName);
        }
      }
    }

    if (bestSheetKey && maxScore > 0) {
      const { file, sheet: sheetName } = parseSheetKey(bestSheetKey);
      console.log(`[TranslateManager] Auto-selecting best sheet (Score: ${maxScore}): ${bestSheetKey}`);

      const nextSelected = new Set(selectedSheets.value);
      nextSelected.add(bestSheetKey);
      selectedSheets.value = nextSelected;

      const nextActive = new Set(activeSheets.value);
      nextActive.add(bestSheetKey);
      activeSheets.value = nextActive;

      await loadSingleSheet(file, sheetName);
      rebuildBaseDictionaryCache();
      updateCachedWords();
      return true;
    }

    return false;
  };

  let translateDebounceTimer: any = null;
  const triggerDebouncedTranslate = () => {
    if (translateDebounceTimer) clearTimeout(translateDebounceTimer);
    translateDebounceTimer = setTimeout(async () => {
      const oldLang = sharedTargetLang.value;
      const autoSelected = await autoSelectSheetFromInput(translateInput.value);

      if (sharedTargetLang.value !== oldLang || autoSelected) {
        rebuildBaseDictionaryCache();
        updateCachedWords();
      }

      debouncedInput.value = translateInput.value;
      performQuickTranslate();
    }, 450);
  };

  watch(translateInput, triggerDebouncedTranslate, { immediate: true });

  // Clear stale deep-search badges when the sheet search query changes away from the last deep search
  watch(sheetSearchQuery, (newVal) => {
    if (contentSearchMatches.value.size > 0 && newVal.trim() !== lastDeepSearchQuery.value) {
      contentSearchMatches.value = new Map();
    }
  });

  // --- Core Methods ---

  const loadDictionary = async (path: string, forceRefresh = false) => {
    try {
      if (typeof path !== 'string') {
        console.error('[TranslateManager] Dictionary path is not a string:', path);
        return null;
      }
      const cleanPath = path.trim();
      if (!cleanPath) return null;

      isLoading.value = true;
      startLoading('Parsing dictionary entries...');
      await nextTick();
      await new Promise(resolve => setTimeout(resolve, 50));

      let jsonData: any[][] = [];

      const cachedData = forceRefresh ? null : await loadCache(cleanPath);
      if (cachedData && Array.isArray(cachedData.rows)) {
        jsonData = cachedData.rows;
      } else {
        const b64 = await readBinary(cleanPath);
        if (!b64 || b64.length === 0) {
          throw new Error('Dictionary file is empty or could not be read');
        }
        const workbook = XLSX.read(toUint8Array(b64), {
          type: 'array',
          cellStyles: false,
          cellHTML: false,
          cellNF: false
        });
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];
        jsonData = XLSX.utils.sheet_to_json(worksheet, { header: 1 }) as any[][];

        await saveCache(cleanPath, { rows: jsonData });
      }

      if (jsonData.length > 0) {
        let jpIdx = 0;
        let enIdx = 1;
        let viIdx = 2;

        const headerRow = (jsonData[0] || []).map(h => String(h).toLowerCase().trim());
        const findCol = (keywords: string[]) => headerRow.findIndex(h => keywords.some(k => h.includes(k)));

        const hJp = findCol(['jp', 'japan', 'nh?t']);
        const hEn = findCol(['en', 'english', 'anh']);
        const hVi = findCol(['vi', 'viet', 'vi?t']);

        if (hJp >= 0 && hEn >= 0 && hVi >= 0 && new Set([hJp, hEn, hVi]).size === 3) {
          jpIdx = hJp; enIdx = hEn; viIdx = hVi;
        } else {
          const colProfiles: Record<number, { jp: number; en: number; vi: number }> = {};
          const sampleLimit = Math.min(jsonData.length, 100);

          for (let i = 0; i < sampleLimit; i++) {
            const row = jsonData[i] || [];
            row.forEach((cell, colIdx) => {
              const s = String(cell || '').trim();
              if (!s) return;
              if (!colProfiles[colIdx]) colProfiles[colIdx] = { jp: 0, en: 0, vi: 0 };

              if (/[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FAF]/.test(s) && s.length < 50) {
                colProfiles[colIdx].jp++;
              } else if (/[???????????????????????????????????????????????????????????????????]/i.test(s)) {
                colProfiles[colIdx].vi++;
              } else if (/^[A-Za-z0-9_$#.\s\-\/]+$/.test(s) && /[A-Za-z]/.test(s)) {
                colProfiles[colIdx].en++;
              }
            });
          }

          let bestJpIdx = 0, bestJpScore = -1;
          let bestEnIdx = 1, bestEnScore = -1;
          let bestViIdx = 2, bestViScore = -1;

          for (const [colIdxStr, prof] of Object.entries(colProfiles)) {
            const colIdx = parseInt(colIdxStr);
            if (prof.jp > bestJpScore) { bestJpScore = prof.jp; bestJpIdx = colIdx; }
            if (prof.en > bestEnScore) { bestEnScore = prof.en; bestEnIdx = colIdx; }
            if (prof.vi > bestViScore) { bestViScore = prof.vi; bestViIdx = colIdx; }
          }

          if (bestJpScore > 0) jpIdx = bestJpIdx;
          if (bestEnScore > 0 && bestEnIdx !== jpIdx) enIdx = bestEnIdx;
          if (bestViScore > 0 && bestViIdx !== jpIdx && bestViIdx !== enIdx) viIdx = bestViIdx;

          const usedCols = new Set([jpIdx, enIdx, viIdx]);
          const availableCols = Object.keys(colProfiles).map(Number).filter(c => !usedCols.has(c));

          if (usedCols.size < 3) {
            if (bestJpScore <= 0 && availableCols.length > 0) jpIdx = availableCols.shift()!;
            if (bestEnScore <= 0 && availableCols.length > 0) enIdx = availableCols.shift()!;
            if (bestViScore <= 0 && availableCols.length > 0) viIdx = availableCols.shift()!;
          }
        }

        const rawRows = jsonData.slice(1)
          .map(row => ({
            jp: (row[jpIdx] || '').toString().trim(),
            en: (row[enIdx] || '').toString().trim(),
            vi: (row[viIdx] || '').toString().trim()
          }))
          .filter(row => row.jp !== '' || row.en !== '' || row.vi !== '');

        const totalRows = rawRows.length;
        const finalRows: any[] = [];
        const uniqueMap = new Map();

        for (const [idx, row] of rawRows.entries()) {
          const key = `${row.jp}|${row.en}|${row.vi}`;
          if (!uniqueMap.has(key)) {
            uniqueMap.set(key, row);
            finalRows.push(row);
          }
          if (idx % 1000 === 0) {
            updateProgress(Math.round((idx / totalRows) * 100));
            await new Promise(resolve => setTimeout(resolve, 0));
          }
        }
        const removedCount = rawRows.length - finalRows.length;

        dictionaryData.value = finalRows;
        rebuildBaseDictionaryCache();
        updateCachedWords();

        return { total: rawRows.length, removed: removedCount, final: finalRows.length };
      }

      return { total: 0, removed: 0, final: 0 };
    } catch (error) {
      console.error(`[TranslateManager] Failed to load dictionary:`, error);
      dictionaryData.value = [];
      return null;
    } finally {
      isLoading.value = false;
      stopLoading();
    }
  };

  const saveDictionaryFile = async (path: string, entries: any[]) => {
    try {
      if (!path) return;
      const data = [
        ['Japanese (JP)', 'English (EN)', 'Vietnamese (VI)'],
        ...entries.map(e => [e.jp, e.en, e.vi])
      ];

      const ws = XLSX.utils.aoa_to_sheet(data);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Dictionary');

      const wbout = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
      const uint8 = new Uint8Array(wbout);

      await invoke('write_file_binary', {
        path,
        data: Array.from(uint8)
      });

      await saveCache(path, { rows: data });
    } catch (error) {
      console.error('[TranslateManager] Failed to save dictionary:', error);
      throw error;
    }
  };

  const discoverExcelFiles = async (folders: string[]): Promise<string[]> => {
    const fileMap = new Map<string, string>();
    for (const rawPath of folders) {
      const p = normalizeFilePath(rawPath);
      if (!p) continue;
      try {
        const node = await invoke('read_dir_tree', { path: p, depth: 0 }) as any;
        if (node.is_dir) {
          const files = await invoke<string[]>('list_excel_files', { path: p });
          for (const f of files) {
            const norm = normalizeFilePath(f);
            if (!isExcelFileName(norm)) continue;
            const lower = norm.toLowerCase();
            if (!fileMap.has(lower)) fileMap.set(lower, norm);
          }
        } else if (isExcelFileName(p)) {
          const lower = p.toLowerCase();
          if (!fileMap.has(lower)) fileMap.set(lower, p);
        }
      } catch (err) {
        console.warn(`[TranslateManager] Skip path ${p}:`, err);
      }
    }
    return Array.from(fileMap.values());
  };

  const loadFilesFromMultipleFolders = async (folders: string[], forceRefresh = false) => {
    const token = ++activeScanToken;

    if (!folders || folders.length === 0) {
      excelFilesInFolder.value = [];
      fileSheetCounts.value = {};
      fileSheetsData.value = new Map();
      sheetMetadata.value = {};
      sheetRowCounts.value = {};
      fileLoadErrors.value = {};
      selectedFiles.value = new Set();
      selectedSheets.value = new Set();
      activeSheets.value = new Set();
      advancedDictData.value = new Map();
      contentSearchMatches.value = new Map();
      loadedFileConfigKeys.clear();
      loadedSheetConfigKeys.clear();
      updateCachedWords();
      return;
    }

    startLoading('Scanning Excel folders...');
    await nextTick();
    await new Promise(resolve => setTimeout(resolve, 30));

    try {
      const uniqueFiles = await discoverExcelFiles(folders);
      if (token !== activeScanToken) return;

      excelFilesInFolder.value = uniqueFiles;

      // Prune stale selections so missing/disabled files never trap aggregatedSheets
      const lowerToCanonical = new Map(uniqueFiles.map(f => [f.toLowerCase(), f]));

      const prunedSelectedFiles = new Set<string>();
      for (const f of selectedFiles.value) {
        const canonical = lowerToCanonical.get(normalizeFilePath(f).toLowerCase());
        if (canonical) prunedSelectedFiles.add(canonical);
      }
      selectedFiles.value = prunedSelectedFiles;

      const prunedSelectedSheets = new Set<string>();
      for (const fullKey of selectedSheets.value) {
        const { file, sheet } = parseSheetKey(fullKey);
        const canonical = lowerToCanonical.get(normalizeFilePath(file).toLowerCase());
        if (canonical) prunedSelectedSheets.add(makeSheetKey(canonical, sheet));
      }
      selectedSheets.value = prunedSelectedSheets;

      const prunedActiveSheets = new Set<string>();
      for (const fullKey of activeSheets.value) {
        const { file, sheet } = parseSheetKey(fullKey);
        const canonical = lowerToCanonical.get(normalizeFilePath(file).toLowerCase());
        if (canonical) prunedActiveSheets.add(makeSheetKey(canonical, sheet));
      }
      activeSheets.value = prunedActiveSheets;

      const targetConfigByFile = new Map<string, { config: SheetConfig | undefined; configKey: string }>();
      for (const f of uniqueFiles) {
        const config = getConfigForFile(f);
        targetConfigByFile.set(f, { config, configKey: serializeConfig(config) });
      }

      const newSheetCounts: Record<string, number> = {};
      const newFileSheets = new Map<string, string[]>();
      const newMetadata: Record<string, SheetMetadata> = {};
      const newRowCounts: Record<string, number> = {};
      const newErrors: Record<string, string> = {};
      const newDictData = new Map<string, Map<string, string>>();

      // Preserve already loaded in-memory sheet mappings only when file is valid and configKey unchanged
      for (const [k, v] of advancedDictData.value.entries()) {
        const { file, sheet } = parseSheetKey(k);
        const canonical = lowerToCanonical.get(normalizeFilePath(file).toLowerCase());
        if (!canonical) continue;
        const expectedConfigKey = targetConfigByFile.get(canonical)?.configKey ?? '';
        const canonicalSheetKey = makeSheetKey(canonical, sheet);
        if (!forceRefresh && loadedSheetConfigKeys.get(canonicalSheetKey) === expectedConfigKey) {
          newDictData.set(canonicalSheetKey, v);
        }
      }

      const totalItems = uniqueFiles.length;
      for (let i = 0; i < totalItems; i++) {
        if (token !== activeScanToken) return;
        const f = uniqueFiles[i];
        const fileName = f.split(/[/\\]/).pop() || f;
        showLoading(`Analyzing file: ${i + 1}/${totalItems} (${fileName})`);
        updateProgress(Math.round(((i + 0.5) / totalItems) * 100));

        try {
          const { config, configKey } = targetConfigByFile.get(f)!;
          const cached = forceRefresh ? null : await loadCache(f, configKey);
          if (token !== activeScanToken) return;

          if (cached && Array.isArray(cached.sheetNames) && cached.sheetNames.length > 0) {
            newSheetCounts[f] = cached.sheetNames.length;
            newFileSheets.set(f, cached.sheetNames);

            for (const sheetName of cached.sheetNames) {
              const key = makeSheetKey(f, sheetName);
              const meta = normalizeSheetMetadata(cached.sheetMetadata?.[sheetName]);
              newMetadata[key] = meta;
              newRowCounts[key] = meta.rowCount;
            }

            if (cached.sheetMappings && typeof cached.sheetMappings === 'object') {
              for (const [sheetName, mapObj] of Object.entries(cached.sheetMappings)) {
                const key = makeSheetKey(f, sheetName);
                newDictData.set(key, new Map(Object.entries(mapObj as Record<string, string>)));
                loadedSheetConfigKeys.set(key, configKey);
              }
            }

            // Re-hydrate any currently selected sheets of this file that aren't in newDictData yet
            const missingSelectedSheets: string[] = [];
            for (const selKey of selectedSheets.value) {
              const parsedSel = parseSheetKey(selKey);
              if (parsedSel.file === f && !newDictData.has(selKey)) {
                missingSelectedSheets.push(parsedSel.sheet);
              }
            }
            if (missingSelectedSheets.length > 0) {
              const b64 = await readBinary(f);
              if (token !== activeScanToken) return;
              const workbook = XLSX.read(toUint8Array(b64), {
                type: 'array',
                cellStyles: false,
                cellHTML: false,
                cellNF: false
              });
              const nextMappings = { ...(cached.sheetMappings || {}) };
              for (const sName of missingSelectedSheets) {
                if (workbook.Sheets[sName]) {
                  const mapping = parseTechnicalSheet(workbook.Sheets[sName], config);
                  const sKey = makeSheetKey(f, sName);
                  newDictData.set(sKey, mapping);
                  loadedSheetConfigKeys.set(sKey, configKey);
                  nextMappings[sName] = Object.fromEntries(mapping);
                }
              }
              await saveCache(f, {
                ...cached,
                configKey,
                sheetMappings: nextMappings
              });
            }

            loadedFileConfigKeys.set(f, configKey);
          } else {
            const b64 = await readBinary(f);
            if (token !== activeScanToken) return;

            const workbook = XLSX.read(toUint8Array(b64), {
              type: 'array',
              cellStyles: false,
              cellHTML: false,
              cellNF: false
            });

            newSheetCounts[f] = workbook.SheetNames.length;
            newFileSheets.set(f, workbook.SheetNames);

            const fileMetadata: Record<string, SheetMetadata> = {};
            for (const name of workbook.SheetNames) {
              const meta = extractSheetMetadata(workbook.Sheets[name], config);
              const key = makeSheetKey(f, name);
              newMetadata[key] = meta;
              newRowCounts[key] = meta.rowCount;
              fileMetadata[name] = meta;
            }

            // Immediately re-parse any currently selected sheets using the updated config
            const sheetMappingsToSave: Record<string, Record<string, string>> = {};
            for (const selKey of selectedSheets.value) {
              const parsedSel = parseSheetKey(selKey);
              if (parsedSel.file === f && workbook.Sheets[parsedSel.sheet]) {
                const mapping = parseTechnicalSheet(workbook.Sheets[parsedSel.sheet], config);
                newDictData.set(selKey, mapping);
                loadedSheetConfigKeys.set(selKey, configKey);
                sheetMappingsToSave[parsedSel.sheet] = Object.fromEntries(mapping);
              }
            }

            await saveCache(f, {
              configKey,
              sheetNames: workbook.SheetNames,
              sheetMetadata: fileMetadata,
              sheetMappings: sheetMappingsToSave,
              allSheetsParsed: false
            });

            loadedFileConfigKeys.set(f, configKey);
          }
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : String(err);
          console.error(`[TranslateManager] Failed to scan contents for ${f}:`, err);
          newErrors[f] = errMsg;
        }

        if (token !== activeScanToken) return;

        // Progressive UI update after each file
        fileSheetCounts.value = { ...newSheetCounts };
        fileSheetsData.value = new Map(newFileSheets);
        sheetMetadata.value = { ...newMetadata };
        sheetRowCounts.value = { ...newRowCounts };
        fileLoadErrors.value = { ...newErrors };
        advancedDictData.value = new Map(newDictData);

        updateProgress(Math.round(((i + 1) / totalItems) * 100));
        await new Promise(resolve => setTimeout(resolve, 0));
      }

      if (token === activeScanToken) {
        updateCachedWords();
      }
    } catch (e) {
      console.error('[TranslateManager] Failed to load files from folders:', e);
    } finally {
      stopLoading();
    }
  };

  const selectExcelFile = async (filePath: string, forceRetry = false) => {
    const config = getConfigForFile(filePath);
    const configKey = serializeConfig(config);
    const existingSheets = fileSheetsData.value.get(filePath);
    const hasError = Boolean(fileLoadErrors.value[filePath]);
    if (
      !forceRetry &&
      existingSheets &&
      existingSheets.length > 0 &&
      !hasError &&
      loadedFileConfigKeys.get(filePath) === configKey
    ) {
      return;
    }

    const nextLoading = new Set(loadingFiles.value);
    nextLoading.add(filePath);
    loadingFiles.value = nextLoading;

    try {
      if (!forceRetry) {
        const cached = await loadCache(filePath, configKey);
        if (cached && Array.isArray(cached.sheetNames) && cached.sheetNames.length > 0) {
          const newFileSheets = new Map(fileSheetsData.value);
          newFileSheets.set(filePath, cached.sheetNames);
          fileSheetsData.value = newFileSheets;
          fileSheetCounts.value = { ...fileSheetCounts.value, [filePath]: cached.sheetNames.length };

          const newMetadata = { ...sheetMetadata.value };
          const newRowCounts = { ...sheetRowCounts.value };
          for (const sheetName of cached.sheetNames) {
            const key = makeSheetKey(filePath, sheetName);
            const meta = normalizeSheetMetadata(cached.sheetMetadata?.[sheetName]);
            newMetadata[key] = meta;
            newRowCounts[key] = meta.rowCount;
          }
          sheetMetadata.value = newMetadata;
          sheetRowCounts.value = newRowCounts;

          if (cached.sheetMappings && typeof cached.sheetMappings === 'object') {
            const newDict = new Map(advancedDictData.value);
            for (const [sheetName, mapObj] of Object.entries(cached.sheetMappings)) {
              const sKey = makeSheetKey(filePath, sheetName);
              newDict.set(
                sKey,
                new Map(Object.entries(mapObj as Record<string, string>))
              );
              loadedSheetConfigKeys.set(sKey, configKey);
            }
            advancedDictData.value = newDict;
          }

          loadedFileConfigKeys.set(filePath, configKey);
          if (fileLoadErrors.value[filePath]) {
            const nextErrors = { ...fileLoadErrors.value };
            delete nextErrors[filePath];
            fileLoadErrors.value = nextErrors;
          }
          return;
        }
      }

      const b64 = await readBinary(filePath);
      const workbook = XLSX.read(toUint8Array(b64), {
        type: 'array',
        cellStyles: false,
        cellHTML: false,
        cellNF: false
      });

      const newFileSheets = new Map(fileSheetsData.value);
      newFileSheets.set(filePath, workbook.SheetNames);
      fileSheetsData.value = newFileSheets;
      fileSheetCounts.value = { ...fileSheetCounts.value, [filePath]: workbook.SheetNames.length };

      const newMetadata = { ...sheetMetadata.value };
      const newRowCounts = { ...sheetRowCounts.value };
      const fileMetadata: Record<string, SheetMetadata> = {};

      for (const name of workbook.SheetNames) {
        const meta = extractSheetMetadata(workbook.Sheets[name], config);
        const key = makeSheetKey(filePath, name);
        newMetadata[key] = meta;
        newRowCounts[key] = meta.rowCount;
        fileMetadata[name] = meta;
      }

      sheetMetadata.value = newMetadata;
      sheetRowCounts.value = newRowCounts;

      if (fileLoadErrors.value[filePath]) {
        const nextErrors = { ...fileLoadErrors.value };
        delete nextErrors[filePath];
        fileLoadErrors.value = nextErrors;
      }

      loadedFileConfigKeys.set(filePath, configKey);

      await saveCache(filePath, {
        configKey,
        sheetNames: workbook.SheetNames,
        sheetMetadata: fileMetadata,
        sheetMappings: {},
        allSheetsParsed: false
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error(`[TranslateManager] Failed to read sheets for ${filePath}:`, e);
      fileLoadErrors.value = { ...fileLoadErrors.value, [filePath]: msg };
    } finally {
      const doneLoading = new Set(loadingFiles.value);
      doneLoading.delete(filePath);
      loadingFiles.value = doneLoading;
    }
  };

  const toggleExcelFile = async (filePath: string) => {
    const nextSelected = new Set(selectedFiles.value);
    if (nextSelected.has(filePath)) {
      nextSelected.delete(filePath);
    } else {
      nextSelected.add(filePath);
      await selectExcelFile(filePath);
    }
    selectedFiles.value = nextSelected;
    updateCachedWords();
  };

  const clearSelectedFiles = () => {
    if (selectedFiles.value.size === 0) return;
    selectedFiles.value = new Set();
  };

  const retryLoadFile = async (filePath: string) => {
    await selectExcelFile(filePath, true);
    updateCachedWords();
  };

  const rebuildTechDictionaryCache = async () => {
    startLoading('Rebuilding Technical Dictionary Cache...');

    try {
      const sourcePaths: string[] = [];
      for (const group of advancedTranslateGroups.value) {
        if (!group.active) continue;
        for (const p of group.paths) {
          if (p.path && !sourcePaths.includes(p.path)) {
            sourcePaths.push(p.path);
          }
        }
      }

      const files = sourcePaths.length > 0
        ? await discoverExcelFiles(sourcePaths)
        : excelFilesInFolder.value;

      if (files.length > 0) {
        excelFilesInFolder.value = files;
      }

      const newFileSheets = new Map(fileSheetsData.value);
      const newSheetCounts = { ...fileSheetCounts.value };
      const newMetadata = { ...sheetMetadata.value };
      const newRowCounts = { ...sheetRowCounts.value };
      const newDictData = new Map(advancedDictData.value);
      const newErrors = { ...fileLoadErrors.value };

      const total = files.length;
      for (let i = 0; i < total; i++) {
        const filePath = files[i];
        const fileName = filePath.split(/[/\\]/).pop() || filePath;
        showLoading(`Parsing cache: ${i + 1}/${total} (${fileName})`);
        updateProgress(Math.round((i / Math.max(1, total)) * 100));

        try {
          const b64 = await readBinary(filePath);
          const workbook = XLSX.read(toUint8Array(b64), {
            type: 'array',
            cellStyles: false,
            cellHTML: false,
            cellNF: false
          });
          const config = getConfigForFile(filePath);
          const configKey = serializeConfig(config);

          const fileMetadata: Record<string, SheetMetadata> = {};
          const sheetMappings: Record<string, Record<string, string>> = {};

          newFileSheets.set(filePath, workbook.SheetNames);
          newSheetCounts[filePath] = workbook.SheetNames.length;

          // Clear stale in-memory mappings for this file before re-populating
          const prefix = `${filePath}::`;
          for (const existingKey of Array.from(newDictData.keys())) {
            if (existingKey.startsWith(prefix)) newDictData.delete(existingKey);
          }
          for (const existingKey of Array.from(loadedSheetConfigKeys.keys())) {
            if (existingKey.startsWith(prefix)) loadedSheetConfigKeys.delete(existingKey);
          }

          for (const sheetName of workbook.SheetNames) {
            const worksheet = workbook.Sheets[sheetName];
            const meta = extractSheetMetadata(worksheet, config);
            const mapping = parseTechnicalSheet(worksheet, config);
            const key = makeSheetKey(filePath, sheetName);

            fileMetadata[sheetName] = meta;
            newMetadata[key] = meta;
            newRowCounts[key] = meta.rowCount;

            if (mapping.size > 0) {
              sheetMappings[sheetName] = Object.fromEntries(mapping);
              newDictData.set(key, mapping);
            }
            loadedSheetConfigKeys.set(key, configKey);
          }

          loadedFileConfigKeys.set(filePath, configKey);
          delete newErrors[filePath];

          await saveCache(filePath, {
            configKey,
            sheetNames: workbook.SheetNames,
            sheetMetadata: fileMetadata,
            sheetMappings,
            allSheetsParsed: true
          });
        } catch (e) {
          const errMsg = e instanceof Error ? e.message : String(e);
          console.error(`[TranslateManager] Failed to rebuild cache for ${filePath}:`, e);
          newErrors[filePath] = errMsg;
        }

        updateProgress(Math.round(((i + 1) / Math.max(1, total)) * 100));
        await new Promise(resolve => setTimeout(resolve, 0));
      }

      fileSheetsData.value = newFileSheets;
      fileSheetCounts.value = newSheetCounts;
      sheetMetadata.value = newMetadata;
      sheetRowCounts.value = newRowCounts;
      advancedDictData.value = newDictData;
      fileLoadErrors.value = newErrors;

      updateCachedWords();
    } catch (e) {
      console.error('[TranslateManager] Failed to rebuild tech dictionary cache:', e);
      throw e;
    } finally {
      stopLoading();
    }
  };

  const loadSingleSheet = async (filePath: string, sheetName: string) => {
    const sheetKey = makeSheetKey(filePath, sheetName);
    const config = getConfigForFile(filePath);
    const configKey = serializeConfig(config);

    if (
      advancedDictData.value.has(sheetKey) &&
      loadedSheetConfigKeys.get(sheetKey) === configKey
    ) {
      return;
    }

    try {
      startLoading(`Loading sheet: ${sheetName}...`);

      const cached = await loadCache(filePath, configKey);

      if (cached && cached.sheetMappings && cached.sheetMappings[sheetName]) {
        const mapping = new Map(Object.entries(cached.sheetMappings[sheetName] as Record<string, string>));
        const newMap = new Map(advancedDictData.value);
        newMap.set(sheetKey, mapping);
        advancedDictData.value = newMap;
        loadedSheetConfigKeys.set(sheetKey, configKey);
        return;
      }

      const b64 = await readBinary(filePath);
      const workbook = XLSX.read(toUint8Array(b64), {
        type: 'array',
        cellStyles: false,
        cellHTML: false,
        cellNF: false
      });
      const worksheet = workbook.Sheets[sheetName];
      if (!worksheet) return;

      const mapping = parseTechnicalSheet(worksheet, config);
      const meta = extractSheetMetadata(worksheet, config);

      sheetMetadata.value = { ...sheetMetadata.value, [sheetKey]: meta };
      sheetRowCounts.value = { ...sheetRowCounts.value, [sheetKey]: meta.rowCount };

      const newMap = new Map(advancedDictData.value);
      newMap.set(sheetKey, mapping);
      advancedDictData.value = newMap;
      loadedSheetConfigKeys.set(sheetKey, configKey);

      if (cached && Array.isArray(cached.sheetNames) && cached.sheetNames.length > 0) {
        const nextMappings = { ...(cached.sheetMappings || {}) };
        nextMappings[sheetName] = Object.fromEntries(mapping);
        const nextMetadata = { ...(cached.sheetMetadata || {}), [sheetName]: meta };
        await saveCache(filePath, {
          ...cached,
          configKey,
          sheetMetadata: nextMetadata,
          sheetMappings: nextMappings
        });
      } else {
        const fileMetadata: Record<string, SheetMetadata> = {};
        for (const name of workbook.SheetNames) {
          fileMetadata[name] = extractSheetMetadata(workbook.Sheets[name], config);
        }
        await saveCache(filePath, {
          configKey,
          sheetNames: workbook.SheetNames,
          sheetMetadata: fileMetadata,
          sheetMappings: { [sheetName]: Object.fromEntries(mapping) },
          allSheetsParsed: false
        });
      }
    } catch (err) {
      console.error(`[TranslateManager] Error loading sheet ${sheetName}:`, err);
    } finally {
      stopLoading();
    }
  };

  const rebuildBaseDictionaryCache = () => {
    const sourceSet = new Set<string>();
    const targetSet = new Set<string>();
    const lookup = new Map<string, string>();
    const targetKey = sharedTargetLang.value as 'jp' | 'en' | 'vi';

    dictionaryData.value.forEach(d => {
      const tVal = (d[targetKey] || '').toString().trim();

      (['jp', 'en', 'vi'] as const).forEach(l => {
        const sVal = (d[l] || '').toString().trim();
        if (sVal && sVal !== tVal) {
          lookup.set(sVal, tVal);
          sourceSet.add(sVal);
        }
      });

      if (tVal) targetSet.add(tVal);
    });

    baseSourceWords.value = sourceSet;
    baseTargetWords.value = targetSet;
    baseLookupPart.value = lookup;
  };

  const updateCachedWords = () => {
    const activeSheetEntries: SheetLookupEntry[] = [];
    activeSheets.value.forEach(fullKey => {
      const { sheet: sheetName } = parseSheetKey(fullKey);
      const meta = sheetMetadata.value[fullKey];
      activeSheetEntries.push({
        sheetName,
        logicalName: meta?.logicalName,
        physicalName: meta?.physicalName,
        mapping: advancedDictData.value.get(fullKey)
      });
    });

    const built = buildTranslationLookup({
      targetLang: sharedTargetLang.value,
      onlySelectedSheets: isOnlySelectedSheets.value,
      activeSheetEntries,
      baseLookup: baseLookupPart.value,
      baseTargetWords: baseTargetWords.value
    });

    sourceWordsList.value = built.sourceWordsList;
    targetWordsList.value = built.targetWordsList;
    cachedLookup.value = built.lookup;
    wordSourceMap.value = built.wordSourceMap;
    translationRegex.value = built.regex;

    performQuickTranslate();
  };

  const performQuickTranslate = () => {
    translateOutput.value = translateText(translateInput.value, translationRegex.value, cachedLookup.value);
  };

  const searchAllSheetsForText = async (query: string, searchAllFiles = false) => {
    const trimmed = (query || '').trim();
    if (!trimmed) {
      contentSearchMatches.value = new Map();
      lastDeepSearchQuery.value = '';
      return;
    }

    const branches = parseSearchQuery(trimmed);
    if (branches.length === 0) {
      contentSearchMatches.value = new Map();
      lastDeepSearchQuery.value = '';
      return;
    }

    const matchesMap = new Map<string, string[]>();
    isDeepSearching.value = true;
    startLoading(`Deep searching sheets for "${trimmed}"...`);

    const matchTermsAgainstBranches = (
      values: string[],
      sheetName: string,
      meta?: SheetMetadata
    ): string[] => {
      for (const branch of branches) {
        const excluded = branch.excludeTerms.some(ex =>
          scoreTermAgainstText(sheetName, ex, { allowFuzzy: false }) > 0 ||
          scoreTermAgainstText(meta?.logicalName || '', ex, { allowFuzzy: false }) > 0 ||
          scoreTermAgainstText(meta?.physicalName || '', ex, { allowFuzzy: false }) > 0
        );
        if (excluded) continue;
        if (branch.includeTerms.length === 0) continue;

        const branchHits = new Set<string>();
        let allTermsMatched = true;

        for (const incTerm of branch.includeTerms) {
          let termFound = false;
          for (const val of values) {
            if (scoreTermAgainstText(val, incTerm, { allowFuzzy: false }) > 0) {
              termFound = true;
              if (branchHits.size < 10) branchHits.add(val);
            }
          }
          if (!termFound) {
            allTermsMatched = false;
            break;
          }
        }

        if (allTermsMatched && branchHits.size > 0) {
          return Array.from(branchHits);
        }
      }
      return [];
    };

    try {
      const filesToSearch =
        !searchAllFiles && selectedFiles.value.size > 0
          ? Array.from(selectedFiles.value)
          : excelFilesInFolder.value;

      const total = filesToSearch.length;
      const updatedFileSheets = new Map(fileSheetsData.value);
      const updatedSheetCounts = { ...fileSheetCounts.value };
      const updatedMetadata = { ...sheetMetadata.value };
      const updatedRowCounts = { ...sheetRowCounts.value };
      const updatedDict = new Map(advancedDictData.value);
      let stateChanged = false;

      for (let i = 0; i < total; i++) {
        const file = filesToSearch[i];
        updateProgress(Math.round((i / Math.max(1, total)) * 100));

        const config = getConfigForFile(file);
        const configKey = serializeConfig(config);
        const cached = await loadCache(file, configKey);

        if (cached && cached.allSheetsParsed === true && cached.sheetMappings) {
          const mappings = cached.sheetMappings as Record<string, Record<string, string>>;
          for (const sheetName of cached.sheetNames || Object.keys(mappings)) {
            const fullKey = makeSheetKey(file, sheetName);
            const mapping = mappings[sheetName] || {};
            const meta =
              updatedMetadata[fullKey] ||
              normalizeSheetMetadata(cached.sheetMetadata?.[sheetName]);
            if (!updatedMetadata[fullKey] && (meta.logicalName || meta.physicalName)) {
              updatedMetadata[fullKey] = meta;
              stateChanged = true;
            }

            const candidateTerms: string[] = [sheetName];
            if (meta?.logicalName) candidateTerms.push(meta.logicalName);
            if (meta?.physicalName) candidateTerms.push(meta.physicalName);
            for (const [logical, physical] of Object.entries(mapping)) {
              if (logical) candidateTerms.push(logical);
              if (physical) candidateTerms.push(String(physical));
            }

            const matched = matchTermsAgainstBranches(candidateTerms, sheetName, meta);
            if (matched.length > 0) {
              matchesMap.set(fullKey, matched);
            }
          }
        } else {
          try {
            const b64 = await readBinary(file);
            const workbook = XLSX.read(toUint8Array(b64), {
              type: 'array',
              cellStyles: false,
              cellHTML: false,
              cellNF: false
            });

            const newMappings: Record<string, Record<string, string>> = {};
            const fileMetadata: Record<string, SheetMetadata> = {};

            updatedFileSheets.set(file, workbook.SheetNames);
            updatedSheetCounts[file] = workbook.SheetNames.length;
            stateChanged = true;

            for (const sheetName of workbook.SheetNames) {
              const worksheet = workbook.Sheets[sheetName];
              const meta = extractSheetMetadata(worksheet, config);
              const mapping = parseTechnicalSheet(worksheet, config);
              const fullKey = makeSheetKey(file, sheetName);

              fileMetadata[sheetName] = meta;
              updatedMetadata[fullKey] = meta;
              updatedRowCounts[fullKey] = meta.rowCount;

              const candidateTerms: string[] = [sheetName];
              if (meta?.logicalName) candidateTerms.push(meta.logicalName);
              if (meta?.physicalName) candidateTerms.push(meta.physicalName);
              if (mapping && mapping.size > 0) {
                const plainMapping = Object.fromEntries(mapping);
                newMappings[sheetName] = plainMapping;
                updatedDict.set(fullKey, mapping);
                loadedSheetConfigKeys.set(fullKey, configKey);

                for (const [logical, physical] of mapping) {
                  if (logical) candidateTerms.push(logical);
                  if (physical) candidateTerms.push(String(physical));
                }
              } else {
                // Fallback for non-standard freeform sheets
                candidateTerms.push(...extractRawSheetTerms(worksheet));
              }

              const matched = matchTermsAgainstBranches(candidateTerms, sheetName, meta);
              if (matched.length > 0) {
                matchesMap.set(fullKey, matched);
              }
            }

            loadedFileConfigKeys.set(file, configKey);
            await saveCache(file, {
              configKey,
              sheetNames: workbook.SheetNames,
              sheetMetadata: fileMetadata,
              sheetMappings: newMappings,
              allSheetsParsed: true
            });
          } catch (err) {
            console.warn(`[TranslateManager] Deep search failed for ${file}:`, err);
          }
        }
      }

      if (stateChanged) {
        fileSheetsData.value = updatedFileSheets;
        fileSheetCounts.value = updatedSheetCounts;
        sheetMetadata.value = updatedMetadata;
        sheetRowCounts.value = updatedRowCounts;
        advancedDictData.value = updatedDict;
      }

      lastDeepSearchQuery.value = trimmed;
      contentSearchMatches.value = matchesMap;
    } catch (err) {
      console.error('[TranslateManager] Deep search error:', err);
    } finally {
      isDeepSearching.value = false;
      stopLoading();
    }
  };

  return {
    subTab,
    dictionaryData,
    isLoading,
    localSearchQuery,
    isOnlySelectedSheets,
    isStrict,
    selectedFolder,
    excelFilesInFolder,
    selectedFiles,
    fileSheetsData,
    selectedSheets,
    activeSheets,
    fileSheetCounts,
    sheetRowCounts,
    sheetMetadata,
    fileLoadErrors,
    loadingFiles,
    advancedDictData,
    globalLoading: loadingState,
    fileSearchQuery,
    sheetSearchQuery,
    contentSearchMatches,
    lastDeepSearchQuery,
    isDeepSearching,
    debouncedInput,
    translationRegex,
    cachedLookup,
    wordSourceMap,
    sourceWordsList,
    targetWordsList,
    startLoading,
    stopLoading,
    loadDictionary,
    loadFilesFromMultipleFolders,
    rebuildTechDictionaryCache,
    selectExcelFile,
    toggleExcelFile,
    clearSelectedFiles,
    retryLoadFile,
    loadSingleSheet,
    updateCachedWords,
    performQuickTranslate,
    rebuildBaseDictionaryCache,
    saveDictionaryFile,
    searchAllSheetsForText
  };
}
