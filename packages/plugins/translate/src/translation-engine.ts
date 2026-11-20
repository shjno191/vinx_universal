export interface WordSourceInfo {
  type: 'base' | 'tech' | 'composed';
  source: string;
}

export interface SheetLookupEntry {
  sheetName: string;
  logicalName?: string;
  physicalName?: string;
  mapping?: Map<string, string>;
}

export interface BuildTranslationLookupParams {
  targetLang: 'en' | 'jp' | 'vi';
  onlySelectedSheets: boolean;
  activeSheetEntries: SheetLookupEntry[];
  baseLookup: Map<string, string>;
  baseTargetWords: Set<string>;
}

export interface BuildTranslationLookupResult {
  lookup: Map<string, string>;
  sourceWordsList: string[];
  targetWordsList: string[];
  wordSourceMap: Map<string, WordSourceInfo>;
  regex: RegExp | null;
}

const JP_CHAR_REGEX = /[\u3000-\u303F\u3040-\u309F\u30A0-\u30FF\uFF00-\uFFEF\u4E00-\u9FAF]/;

/**
 * Builds translation lookup maps, highlight word lists, source attribution,
 * and compiled regex from active selected sheets and optional base dictionary.
 */
export function buildTranslationLookup({
  targetLang,
  onlySelectedSheets,
  activeSheetEntries,
  baseLookup,
  baseTargetWords
}: BuildTranslationLookupParams): BuildTranslationLookupResult {
  const sourceSet = new Set<string>();
  const targetSet = new Set<string>();
  const lookup = new Map<string, string>();
  const wordSourceMap = new Map<string, WordSourceInfo>();

  const addSheetPair = (rawLogical: string | undefined, rawPhysical: string | undefined, info: WordSourceInfo) => {
    const logical = rawLogical?.toString().trim();
    const physical = rawPhysical?.toString().trim();
    if (!logical || !physical) return;

    if (targetLang === 'vi') {
      // Strictly exclude Base Dictionary lookups when ONLY mode is enabled
      if (onlySelectedSheets) return;

      sourceSet.add(logical);
      sourceSet.add(physical);
      wordSourceMap.set(logical, info);
      wordSourceMap.set(physical, info);

      const viLogical = baseLookup.get(logical);
      const viPhysical = baseLookup.get(physical);

      if (viLogical) {
        lookup.set(logical, viLogical);
        targetSet.add(viLogical);
        wordSourceMap.set(viLogical, info);
      }
      if (viPhysical) {
        lookup.set(physical, viPhysical);
        targetSet.add(viPhysical);
        wordSourceMap.set(viPhysical, info);
      }
      return;
    }

    const source = targetLang === 'jp' ? physical : logical;
    const target = targetLang === 'jp' ? logical : physical;

    if (source && target && !lookup.has(source)) {
      lookup.set(source, target);
      sourceSet.add(source);
      targetSet.add(target);
      wordSourceMap.set(source, info);
      wordSourceMap.set(target, info);
    }
  };

  // 1. Process Active Sheets first (Insertion order = "First selected wins")
  for (const entry of activeSheetEntries) {
    const info: WordSourceInfo = { type: 'tech', source: entry.sheetName };

    if (entry.logicalName && entry.physicalName) {
      addSheetPair(entry.logicalName, entry.physicalName, info);
    }

    entry.mapping?.forEach((physical, logical) => {
      addSheetPair(logical, physical, info);
    });
  }

  // 2. Process Base Dictionary only when NOT in ONLY selected sheets mode
  if (!onlySelectedSheets) {
    const baseInfo: WordSourceInfo = { type: 'base', source: 'Base Dictionary' };

    baseLookup.forEach((target, source) => {
      if (targetLang === 'jp' && JP_CHAR_REGEX.test(source || '')) return;

      if (lookup.has(source)) {
        const existing = wordSourceMap.get(source);
        if (existing && existing.type === 'tech') {
          wordSourceMap.set(source, { ...existing, type: 'composed' });
          const mappedTarget = lookup.get(source);
          const existingTarget = mappedTarget ? wordSourceMap.get(mappedTarget) : undefined;
          if (mappedTarget && existingTarget && existingTarget.type === 'tech') {
            wordSourceMap.set(mappedTarget, { ...existingTarget, type: 'composed' });
          }
        }
      } else {
        lookup.set(source, target);
        sourceSet.add(source);
        targetSet.add(target);
        if (!wordSourceMap.has(source)) wordSourceMap.set(source, baseInfo);
        if (!wordSourceMap.has(target)) wordSourceMap.set(target, baseInfo);
      }
    });

    baseTargetWords.forEach(word => {
      targetSet.add(word);
      if (!wordSourceMap.has(word)) {
        wordSourceMap.set(word, baseInfo);
      } else {
        const existing = wordSourceMap.get(word);
        if (existing && existing.type === 'tech') {
          wordSourceMap.set(word, { ...existing, type: 'composed' });
        }
      }
    });
  }

  return {
    lookup,
    sourceWordsList: Array.from(sourceSet).sort((a, b) => b.length - a.length),
    targetWordsList: Array.from(targetSet).sort((a, b) => b.length - a.length),
    wordSourceMap,
    regex: buildTranslationRegex(lookup)
  };
}

/**
 * Builds a translation regex from a lookup map, sorted by key length descending
 * to ensure longest matches are processed first.
 */
export function buildTranslationRegex(lookup: Map<string, string>): RegExp | null {
  if (lookup.size === 0) return null;

  try {
    const sortedKeys = Array.from(lookup.keys()).sort((a, b) => b.length - a.length);
    const pattern = sortedKeys
      .map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('|');
    return new RegExp(`(${pattern})`, 'gi');
  } catch (e) {
    console.error('Failed to create translation regex:', e);
    return null;
  }
}

/**
 * Performs quick translation using the regex and lookup map in O(1) per match.
 */
export function translateText(input: string, regex: RegExp | null, lookup: Map<string, string>): string {
  if (!input) return '';
  if (!regex || lookup.size === 0) return input;

  const lowerLookup = new Map<string, string>();
  for (const [key, val] of lookup.entries()) {
    const lower = key.toLowerCase();
    if (!lowerLookup.has(lower)) {
      lowerLookup.set(lower, val);
    }
  }

  return input.replace(regex, (match) => {
    const direct = lookup.get(match);
    if (direct !== undefined) return direct;
    const lowered = lowerLookup.get(match.toLowerCase());
    return lowered !== undefined ? lowered : match;
  });
}
