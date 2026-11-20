import { useFileSystem } from '@vinx/sdk';
import { invoke } from '@tauri-apps/api/core';
import type { SheetMetadata } from '../sheet-parser';

export interface UnifiedExcelCache {
  version: string;
  filePath: string;
  fileSize: number;
  fileMtimeMs: number;
  configKey: string;
  sheetNames: string[];
  sheetMetadata: Record<string, SheetMetadata>;
  sheetMappings: Record<string, Record<string, string>>;
  allSheetsParsed?: boolean;
}

export interface DictionaryCache {
  version: string;
  filePath: string;
  fileSize: number;
  fileMtimeMs: number;
  rows: any[][];
}

interface RustFileMetadata {
  size: number;
  modified_ms: number;
}

let cachedConfigDir: string | null = null;
let ensureCacheDirPromise: Promise<string> | null = null;

export const CACHE_VERSION = '2.1';

function fnv1aHash(str: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function useCacheManager() {
  const { readFile, writeFile } = useFileSystem();

  const getConfigDir = async (): Promise<string> => {
    if (cachedConfigDir) return cachedConfigDir;
    try {
      cachedConfigDir = await invoke<string>('get_app_config_dir');
      return cachedConfigDir;
    } catch (error) {
      console.error('[CacheManager] Failed to get config dir:', error);
      return '';
    }
  };

  const ensureCacheDir = async (): Promise<string> => {
    if (ensureCacheDirPromise) return ensureCacheDirPromise;
    ensureCacheDirPromise = (async () => {
      const configDir = await getConfigDir();
      if (!configDir) return '';
      const cacheDir = `${configDir}/translate_cache`.replace(/\\/g, '/');
      try {
        await invoke('create_dir_all', { path: cacheDir });
      } catch (error) {
        console.warn('[CacheManager] Failed to create translate_cache dir:', error);
      }
      return cacheDir;
    })();
    return ensureCacheDirPromise;
  };

  const getCachePath = async (excelPath: string): Promise<string> => {
    const cacheDir = await ensureCacheDir();
    const normalizedPath = excelPath.replace(/\\/g, '/').toLowerCase();
    const hash = fnv1aHash(normalizedPath);
    const filename = excelPath.split(/[/\\]/).pop() || 'cache';
    const baseName = filename
      .replace(/\.(xlsx|xlsm|xls)$/i, '')
      .replace(/[<>:"/\\|?*\s]+/g, '_')
      .slice(0, 64) || 'cache';

    if (!cacheDir) {
      return `${excelPath.replace(/\.(xlsx|xlsm|xls)$/i, '')}_${hash}.json`;
    }
    return `${cacheDir}/${baseName}_${hash}.json`.replace(/\\/g, '/');
  };

  const getFileMetaSafe = async (excelPath: string): Promise<RustFileMetadata | null> => {
    try {
      return await invoke<RustFileMetadata>('get_file_metadata', { path: excelPath });
    } catch {
      return null;
    }
  };

  const saveCache = async (excelPath: string, data: Record<string, any>) => {
    try {
      const cachePath = await getCachePath(excelPath);
      const meta = await getFileMetaSafe(excelPath);
      const payload = {
        ...data,
        version: CACHE_VERSION,
        filePath: excelPath.replace(/\\/g, '/'),
        fileSize: meta?.size ?? 0,
        fileMtimeMs: meta?.modified_ms ?? 0
      };
      await writeFile(cachePath, JSON.stringify(payload));
    } catch (error) {
      console.warn(`[CacheManager] Failed to save cache for ${excelPath}:`, error);
    }
  };

  const loadCache = async (excelPath: string, expectedConfigKey?: string): Promise<any | null> => {
    try {
      const meta = await getFileMetaSafe(excelPath);
      if (!meta) return null;

      const cachePath = await getCachePath(excelPath);
      const content = await readFile(cachePath);
      if (!content) return null;

      const data = JSON.parse(content);
      if (!data || data.version !== CACHE_VERSION) return null;
      if (data.fileSize !== meta.size || data.fileMtimeMs !== meta.modified_ms) {
        return null;
      }

      if (expectedConfigKey !== undefined && data.configKey !== expectedConfigKey) {
        return null;
      }

      // Sheet caches (non-dictionary) must have at least one valid sheet name
      if (!Array.isArray(data.rows)) {
        if (!Array.isArray(data.sheetNames) || data.sheetNames.length === 0) {
          return null;
        }
      }

      return data;
    } catch {
      return null;
    }
  };

  return {
    getCachePath,
    saveCache,
    loadCache
  };
}
