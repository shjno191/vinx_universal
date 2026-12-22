export interface SearchBranch {
  includeTerms: string[];
  excludeTerms: string[];
}

export interface ScoreOptions {
  strict?: boolean;
  foldKana?: boolean;
  foldVietnamese?: boolean;
  allowFuzzy?: boolean;
}

export interface SheetSearchCandidate {
  name: string;
  logicalName?: string;
  physicalName?: string;
  fileName: string;
  columns?: Iterable<[string, string]> | Record<string, string>;
  deepMatchedColumns?: string[];
}

export interface SheetMatchResult {
  matched: boolean;
  score: number;
  matchedColumns: string[];
}

export interface FileSheetSummary {
  name: string;
  logicalName?: string;
  physicalName?: string;
}

export interface RankedFileMatch {
  file: string;
  score: number;
  matchedSheets: string[];
}

const COMBINING_MARKS_REGEX = /[\u0300-\u036f]/g;
const BOUNDARY_CHAR_REGEX = /[\s_\-./\\:()]/;
const COMPACT_STRIP_REGEX = /[\s_\-./\\:()]+/g;

/**
 * Normalizes text with NFKC (unifies full-width/half-width ASCII & Katakana),
 * collapses whitespace, and lowercases.
 */
export function normalizeSearchText(input: string): string {
  return String(input || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Converts Katakana characters (U+30A1-U+30F6) to Hiragana (U+3041-U+3096)
 * after NFKC normalization so Hiragana and Katakana match interchangeably.
 */
export function toHiragana(input: string): string {
  const nfkc = normalizeSearchText(input);
  let out = '';
  for (let i = 0; i < nfkc.length; i++) {
    const code = nfkc.charCodeAt(i);
    if (code >= 0x30a1 && code <= 0x30f6) {
      out += String.fromCharCode(code - 0x60);
    } else {
      out += nfkc[i];
    }
  }
  return out;
}

/**
 * Strips Vietnamese diacritics and maps d-with-stroke (\u0111/\u0110) to d after NFKC normalization.
 */
export function stripVietnameseDiacritics(input: string): string {
  return normalizeSearchText(input)
    .normalize('NFD')
    .replace(COMBINING_MARKS_REGEX, '')
    .replace(/\u0111/g, 'd');
}

/**
 * Removes common identifier separators (_, -, ., /, spaces) for compact matching.
 */
export function toCompactIdentifier(input: string): string {
  return normalizeSearchText(input).replace(COMPACT_STRIP_REGEX, '');
}

/**
 * Escapes HTML special characters to safely inject highlight markup.
 */
export function escapeHtml(unsafe: string): string {
  return String(unsafe || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Parses a search query supporting `|` (OR), space-separated tokens (AND),
 * and `-term` exclusions.
 */
export function parseSearchQuery(rawQuery: string): SearchBranch[] {
  const normalizedRaw = String(rawQuery || '').replace(/\u3000/g, ' ').trim();
  if (!normalizedRaw) return [];

  const rawBranches = normalizedRaw.split('|');
  const branches: SearchBranch[] = [];

  for (const rawBranch of rawBranches) {
    const tokens = rawBranch
      .trim()
      .split(/\s+/)
      .map(t => t.trim())
      .filter(Boolean);

    if (tokens.length === 0) continue;

    const includeTerms: string[] = [];
    const excludeTerms: string[] = [];

    for (const token of tokens) {
      if (token.startsWith('-') && token.length > 1) {
        const cleaned = token.slice(1).trim();
        if (cleaned) excludeTerms.push(cleaned);
      } else if (token !== '-') {
        includeTerms.push(token);
      }
    }

    if (includeTerms.length > 0 || excludeTerms.length > 0) {
      branches.push({ includeTerms, excludeTerms });
    }
  }

  return branches;
}

function hasBoundaryMatch(haystack: string, needle: string): boolean {
  let idx = haystack.indexOf(needle);
  while (idx !== -1) {
    if (idx === 0 || BOUNDARY_CHAR_REGEX.test(haystack[idx - 1])) {
      return true;
    }
    idx = haystack.indexOf(needle, idx + 1);
  }
  return false;
}

function isOrderedSubsequence(haystack: string, needle: string): boolean {
  if (!needle || needle.length < 3 || haystack.length > 64) return false;
  let j = 0;
  let firstMatch = -1;
  let lastMatch = -1;
  for (let i = 0; i < haystack.length && j < needle.length; i++) {
    if (haystack[i] === needle[j]) {
      if (firstMatch === -1) firstMatch = i;
      lastMatch = i;
      j++;
    }
  }
  if (j !== needle.length) return false;
  return lastMatch - firstMatch <= needle.length * 4;
}

/**
 * Scores a single query term against a candidate string.
 * Returns 0 when not matched, or up to 100 for an exact match.
 */
export function scoreTermAgainstText(
  text: string,
  rawTerm: string,
  options: ScoreOptions = {}
): number {
  const {
    strict = false,
    foldKana = true,
    foldVietnamese = true,
    allowFuzzy = false
  } = options;

  const normText = normalizeSearchText(text);
  const normTerm = normalizeSearchText(rawTerm);
  if (!normText || !normTerm) return 0;

  if (strict) {
    return normText === normTerm ? 100 : 0;
  }

  if (normText === normTerm) return 100;
  if (normText.startsWith(normTerm)) return 85;
  if (hasBoundaryMatch(normText, normTerm)) return 75;
  if (normText.includes(normTerm)) return 60;

  if (foldKana) {
    const kanaText = toHiragana(text);
    const kanaTerm = toHiragana(rawTerm);
    if (kanaText === kanaTerm) return 90;
    if (kanaText.startsWith(kanaTerm)) return 78;
    if (kanaText.includes(kanaTerm)) return 52;
  }

  if (foldVietnamese) {
    const viText = stripVietnameseDiacritics(text);
    const viTerm = stripVietnameseDiacritics(rawTerm);
    if (viText === viTerm) return 90;
    if (viText.startsWith(viTerm)) return 78;
    if (hasBoundaryMatch(viText, viTerm)) return 68;
    if (viText.includes(viTerm)) return 50;
  }

  const compactText = toCompactIdentifier(text);
  const compactTerm = toCompactIdentifier(rawTerm);
  if (compactTerm.length >= 2 && compactText) {
    if (compactText === compactTerm) return 82;
    if (compactText.startsWith(compactTerm)) return 70;
    if (compactText.includes(compactTerm)) return 45;

    if (foldKana) {
      const compactKanaText = toHiragana(compactText);
      const compactKanaTerm = toHiragana(compactTerm);
      if (compactKanaText === compactKanaTerm) return 80;
      if (compactKanaText.startsWith(compactKanaTerm)) return 68;
      if (compactKanaText.includes(compactKanaTerm)) return 44;
    }
  }

  if (allowFuzzy && /^[a-z0-9]+$/.test(compactTerm) && isOrderedSubsequence(compactText, compactTerm)) {
    return 30;
  }

  return 0;
}

function getColumnEntries(columns?: Iterable<[string, string]> | Record<string, string>): Array<[string, string]> {
  if (!columns) return [];
  if (typeof (columns as any)[Symbol.iterator] === 'function') {
    return Array.from(columns as Iterable<[string, string]>);
  }
  return Object.entries(columns as Record<string, string>);
}

/**
 * Evaluates a sheet candidate against parsed OR/AND/exclude search branches.
 */
export function matchSheetCandidate(
  candidate: SheetSearchCandidate,
  branches: SearchBranch[],
  options: { includeFileName?: boolean } = {}
): SheetMatchResult {
  const { includeFileName = true } = options;
  if (branches.length === 0) {
    return {
      matched: true,
      score: 100,
      matchedColumns: candidate.deepMatchedColumns ? [...candidate.deepMatchedColumns] : []
    };
  }

  const columnEntries = getColumnEntries(candidate.columns);
  const deepCols = candidate.deepMatchedColumns || [];

  let bestBranchScore = 0;
  let bestMatchedCols: string[] = [];

  for (const branch of branches) {
    const isExcluded = branch.excludeTerms.some(exTerm => {
      return (
        scoreTermAgainstText(candidate.name, exTerm, { allowFuzzy: false }) > 0 ||
        scoreTermAgainstText(candidate.logicalName || '', exTerm, { allowFuzzy: false }) > 0 ||
        scoreTermAgainstText(candidate.physicalName || '', exTerm, { allowFuzzy: false }) > 0 ||
        (includeFileName && scoreTermAgainstText(candidate.fileName, exTerm, { allowFuzzy: false }) > 0)
      );
    });
    if (isExcluded) continue;

    if (branch.includeTerms.length === 0) {
      if (bestBranchScore < 10) {
        bestBranchScore = 10;
        bestMatchedCols = [...deepCols];
      }
      continue;
    }

    let allTermsMatched = true;
    let totalScore = 0;
    const branchMatchedCols = new Set<string>(deepCols);

    for (const term of branch.includeTerms) {
      let termBest = 0;

      const nameScore = scoreTermAgainstText(candidate.name, term, { allowFuzzy: true });
      if (nameScore > termBest) termBest = nameScore;

      if (candidate.logicalName) {
        const logicalScore = scoreTermAgainstText(candidate.logicalName, term, { allowFuzzy: false }) * 0.98;
        if (logicalScore > termBest) termBest = logicalScore;
      }

      if (candidate.physicalName) {
        const physScore = scoreTermAgainstText(candidate.physicalName, term, { allowFuzzy: true }) * 0.98;
        if (physScore > termBest) termBest = physScore;
      }

      if (includeFileName) {
        const fileScore = scoreTermAgainstText(candidate.fileName, term, { allowFuzzy: false }) * 0.45;
        if (fileScore > termBest) termBest = fileScore;
      }

      for (const dCol of deepCols) {
        const deepScore = scoreTermAgainstText(dCol, term, { allowFuzzy: false }) * 0.55;
        if (deepScore > 0) {
          branchMatchedCols.add(dCol);
          if (deepScore > termBest) termBest = deepScore;
        }
      }

      if (columnEntries.length > 0) {
        for (const [logicalCol, physicalCol] of columnEntries) {
          const lScore = scoreTermAgainstText(logicalCol, term, { allowFuzzy: false });
          const pScore = scoreTermAgainstText(physicalCol, term, { allowFuzzy: false });
          const colRaw = Math.max(lScore, pScore);
          if (colRaw > 0) {
            const weighted = colRaw * 0.55;
            if (weighted > termBest) termBest = weighted;
            if (branchMatchedCols.size < 8) {
              branchMatchedCols.add(lScore >= pScore ? logicalCol : physicalCol);
            }
          }
        }
      }

      if (termBest <= 0) {
        allTermsMatched = false;
        break;
      }
      totalScore += termBest;
    }

    if (allTermsMatched) {
      const avgScore = Math.round(totalScore / branch.includeTerms.length);
      if (avgScore > bestBranchScore) {
        bestBranchScore = avgScore;
        bestMatchedCols = Array.from(branchMatchedCols).slice(0, 8);
      }
    }
  }

  return {
    matched: bestBranchScore > 0,
    score: bestBranchScore,
    matchedColumns: bestMatchedCols
  };
}

/**
 * Scores a base dictionary entry against a search query.
 * Returns 0 if unmatched.
 */
export function scoreDictionaryEntry(
  entry: { jp?: string; en?: string; vi?: string },
  rawQuery: string,
  isStrict = false
): number {
  const branches = parseSearchQuery(rawQuery);
  if (branches.length === 0) return 100;

  const jp = String(entry.jp || '');
  const en = String(entry.en || '');
  const vi = String(entry.vi || '');

  let bestScore = 0;

  for (const branch of branches) {
    if (!isStrict && branch.excludeTerms.length > 0) {
      const excluded = branch.excludeTerms.some(ex =>
        scoreTermAgainstText(jp, ex, { allowFuzzy: false }) > 0 ||
        scoreTermAgainstText(en, ex, { allowFuzzy: false }) > 0 ||
        scoreTermAgainstText(vi, ex, { allowFuzzy: false }) > 0
      );
      if (excluded) continue;
    }

    if (branch.includeTerms.length === 0) {
      bestScore = Math.max(bestScore, 10);
      continue;
    }

    if (isStrict) {
      // In strict mode, match the whole branch query cleanly against one field
      const fullBranchTerm = branch.includeTerms.join(' ');
      const exactScore = Math.max(
        scoreTermAgainstText(jp, fullBranchTerm, { strict: true }),
        scoreTermAgainstText(en, fullBranchTerm, { strict: true }),
        scoreTermAgainstText(vi, fullBranchTerm, { strict: true })
      );
      if (exactScore > bestScore) bestScore = exactScore;
      continue;
    }

    let allMatched = true;
    let totalScore = 0;

    for (const term of branch.includeTerms) {
      const s = Math.max(
        scoreTermAgainstText(jp, term, { allowFuzzy: false }),
        scoreTermAgainstText(en, term, { allowFuzzy: true }),
        scoreTermAgainstText(vi, term, { allowFuzzy: false })
      );
      if (s <= 0) {
        allMatched = false;
        break;
      }
      totalScore += s;
    }

    if (allMatched) {
      const avg = Math.round(totalScore / branch.includeTerms.length);
      let phraseScore = 0;
      if (branch.includeTerms.length > 1) {
        const fullPhrase = branch.includeTerms.join(' ');
        phraseScore = Math.max(
          scoreTermAgainstText(jp, fullPhrase, { allowFuzzy: false }),
          scoreTermAgainstText(en, fullPhrase, { allowFuzzy: false }),
          scoreTermAgainstText(vi, fullPhrase, { allowFuzzy: false })
        );
      }
      const branchScore = Math.max(avg, phraseScore);
      if (branchScore > bestScore) bestScore = branchScore;
    }
  }

  return bestScore;
}

/**
 * Filters and ranks Excel file paths by relevance against a search query,
 * optionally matching sheet names and Japanese/English table names inside each file.
 */
export function filterAndRankFilesWithMatches(
  files: string[],
  rawQuery: string,
  fileSheetsMap?: Map<string, FileSheetSummary[]>
): RankedFileMatch[] {
  if (!files || files.length === 0) return [];
  const branches = parseSearchQuery(rawQuery);
  if (branches.length === 0) {
    return files.filter(Boolean).map(file => ({ file, score: 100, matchedSheets: [] }));
  }

  const scored: Array<RankedFileMatch & { name: string }> = [];

  for (const file of files) {
    if (!file) continue;
    const fileName = file.split(/[/\\]/).pop() || file;
    const sheets = fileSheetsMap?.get(file) || [];
    let bestScore = 0;
    let bestMatchedSheets: string[] = [];

    for (const branch of branches) {
      const excluded = branch.excludeTerms.some(ex =>
        scoreTermAgainstText(fileName, ex, { allowFuzzy: false }) > 0 ||
        scoreTermAgainstText(file, ex, { allowFuzzy: false }) > 0
      );
      if (excluded) continue;

      if (branch.includeTerms.length === 0) {
        if (bestScore < 10) {
          bestScore = 10;
          bestMatchedSheets = [];
        }
        continue;
      }

      let allMatched = true;
      let total = 0;
      const branchSheets = new Set<string>();

      for (const term of branch.includeTerms) {
        const nameScore = scoreTermAgainstText(fileName, term, { allowFuzzy: true });
        const pathScore = scoreTermAgainstText(file, term, { allowFuzzy: false }) * 0.5;
        let bestTerm = Math.max(nameScore, pathScore);

        for (const sheet of sheets) {
          const sNameScore = scoreTermAgainstText(sheet.name, term, { allowFuzzy: true });
          const sLogScore = sheet.logicalName
            ? scoreTermAgainstText(sheet.logicalName, term, { allowFuzzy: false })
            : 0;
          const sPhysScore = sheet.physicalName
            ? scoreTermAgainstText(sheet.physicalName, term, { allowFuzzy: true })
            : 0;
          const rawSheetBest = Math.max(sNameScore, sLogScore, sPhysScore);
          if (rawSheetBest > 0) {
            const weighted = rawSheetBest * 0.85;
            if (weighted > bestTerm) bestTerm = weighted;
            if (branchSheets.size < 5) {
              const displayLabel =
                sLogScore > sNameScore && sheet.logicalName
                  ? `${sheet.name} (${sheet.logicalName})`
                  : sheet.name;
              branchSheets.add(displayLabel);
            }
          }
        }

        if (bestTerm <= 0) {
          allMatched = false;
          break;
        }
        total += bestTerm;
      }

      if (allMatched) {
        const branchScore = Math.round(total / branch.includeTerms.length);
        if (branchScore > bestScore) {
          bestScore = branchScore;
          bestMatchedSheets = Array.from(branchSheets);
        }
      }
    }

    if (bestScore > 0) {
      scored.push({
        file,
        score: bestScore,
        matchedSheets: bestMatchedSheets,
        name: fileName.toLowerCase()
      });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.name.localeCompare(b.name);
  });

  return scored.map(({ file, score, matchedSheets }) => ({ file, score, matchedSheets }));
}

/**
 * Filters and ranks Excel file paths by relevance against a search query.
 */
export function filterAndRankFiles(
  files: string[],
  rawQuery: string,
  fileSheetsMap?: Map<string, FileSheetSummary[]>
): string[] {
  return filterAndRankFilesWithMatches(files, rawQuery, fileSheetsMap).map(item => item.file);
}

interface CharSpan {
  normChar: string;
  origStart: number;
  origEnd: number;
}

function foldClusterForHighlight(cluster: string): string {
  const nfkc = cluster.normalize('NFKC').toLowerCase();
  if (/^\s+$/.test(nfkc)) return ' ';
  let kanaFolded = '';
  for (let k = 0; k < nfkc.length; k++) {
    const code = nfkc.charCodeAt(k);
    kanaFolded += code >= 0x30a1 && code <= 0x30f6 ? String.fromCharCode(code - 0x60) : nfkc[k];
  }
  return kanaFolded
    .normalize('NFD')
    .replace(COMBINING_MARKS_REGEX, '')
    .replace(/\u0111/g, 'd');
}

function buildNormalizedSpans(text: string): { normStr: string; spans: CharSpan[] } {
  const spans: CharSpan[] = [];
  let i = 0;
  let lastWasSpace = false;

  while (i < text.length) {
    const start = i;
    const cp = text.codePointAt(i)!;
    i += cp > 0xffff ? 2 : 1;

    // Attach trailing combining marks or half-width dakuten/handakuten to the base char
    while (i < text.length) {
      const nextCode = text.charCodeAt(i);
      const isCombining =
        (nextCode >= 0x0300 && nextCode <= 0x036f) ||
        nextCode === 0x3099 ||
        nextCode === 0x309a ||
        nextCode === 0xff9e ||
        nextCode === 0xff9f;
      if (!isCombining) break;
      i++;
    }

    const cluster = text.slice(start, i);
    const folded = foldClusterForHighlight(cluster);
    if (folded === ' ') {
      if (!lastWasSpace) {
        spans.push({ normChar: ' ', origStart: start, origEnd: i });
        lastWasSpace = true;
      }
      continue;
    }

    lastWasSpace = false;
    for (let k = 0; k < folded.length; k++) {
      spans.push({
        normChar: folded[k],
        origStart: start,
        origEnd: i
      });
    }
  }

  return {
    normStr: spans.map(s => s.normChar).join(''),
    spans
  };
}

/**
 * Safely escapes HTML and wraps matched query terms in `<mark>` tags.
 * Supports NFKC full-width/half-width, Kana folding, and Vietnamese diacritic matching.
 */
export function highlightSearchText(
  text: string,
  rawQuery: string,
  className = 'search-hl'
): string {
  const safeInput = String(text || '');
  if (!safeInput) return '';

  const branches = parseSearchQuery(rawQuery);
  const rawTerms: string[] = [];
  for (const b of branches) {
    if (b.includeTerms.length > 1) {
      rawTerms.push(b.includeTerms.join(' '));
    }
    rawTerms.push(...b.includeTerms);
  }
  const terms = Array.from(
    new Set(
      rawTerms
        .map(t => stripVietnameseDiacritics(toHiragana(t)))
        .filter(Boolean)
    )
  );

  if (terms.length === 0) return escapeHtml(safeInput);

  const { normStr, spans } = buildNormalizedSpans(safeInput);
  if (!normStr || spans.length === 0) return escapeHtml(safeInput);

  const rawIntervals: Array<[number, number]> = [];
  for (const term of terms) {
    let idx = normStr.indexOf(term);
    while (idx !== -1) {
      const endIdx = idx + term.length - 1;
      if (idx < spans.length && endIdx < spans.length) {
        rawIntervals.push([spans[idx].origStart, spans[endIdx].origEnd]);
      }
      idx = normStr.indexOf(term, idx + term.length);
    }
  }

  if (rawIntervals.length === 0) return escapeHtml(safeInput);

  rawIntervals.sort((a, b) => (a[0] !== b[0] ? a[0] - b[0] : b[1] - a[1]));
  const merged: Array<[number, number]> = [];
  for (const interval of rawIntervals) {
    const last = merged[merged.length - 1];
    if (!last || interval[0] > last[1]) {
      merged.push([interval[0], interval[1]]);
    } else if (interval[1] > last[1]) {
      last[1] = interval[1];
    }
  }

  let out = '';
  let cursor = 0;
  for (const [start, end] of merged) {
    if (start > cursor) {
      out += escapeHtml(safeInput.slice(cursor, start));
    }
    out += `<mark class="${escapeHtml(className)}">${escapeHtml(safeInput.slice(start, end))}</mark>`;
    cursor = end;
  }
  if (cursor < safeInput.length) {
    out += escapeHtml(safeInput.slice(cursor));
  }

  return out;
}
