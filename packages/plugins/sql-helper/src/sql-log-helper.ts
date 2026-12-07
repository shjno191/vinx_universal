/**
 * Utilities for extracting SQL queries from logs, binding PreparedStatement
 * parameters safely (ignoring `?` inside comments and string literals),
 * and optionally stripping SQL comments.
 */

export interface ExtractSqlOptions {
  removeComments?: boolean;
}

interface SqlScanOptions {
  stripComments?: boolean;
  onPlaceholder?: () => string | null;
}

function findQuotedEnd(sql: string, start: number, quote: string): number {
  let j = start + 1;
  while (j < sql.length) {
    if (sql[j] === quote && sql[j + 1] === quote) {
      j += 2;
    } else if (sql[j] === quote) {
      return j + 1;
    } else {
      j++;
    }
  }
  return sql.length;
}

function scanSql(sql: string, options: SqlScanOptions): string {
  if (!sql) return '';

  let out = '';
  let i = 0;
  const len = sql.length;

  while (i < len) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (ch === "'" || ch === '"') {
      const end = findQuotedEnd(sql, i, ch);
      out += sql.slice(i, end);
      i = end;
      continue;
    }

    if (ch === '/' && next === '*') {
      const closeIdx = sql.indexOf('*/', i + 2);
      const end = closeIdx === -1 ? len : closeIdx + 2;
      out += options.stripComments ? ' ' : sql.slice(i, end);
      i = end;
      continue;
    }

    if (ch === '-' && next === '-') {
      let j = i + 2;
      while (j < len && sql[j] !== '\n' && sql[j] !== '\r') {
        j++;
      }
      out += options.stripComments ? ' ' : sql.slice(i, j);
      i = j;
      continue;
    }

    if (ch === '?' && options.onPlaceholder) {
      const replacement = options.onPlaceholder();
      if (replacement !== null) {
        out += replacement;
        i++;
        continue;
      }
    }

    out += ch;
    i++;
  }

  return out;
}

/**
 * Strips SQL block comments (`/* ... *\/`) and line comments (`-- ...`)
 * while preserving single-quoted string literals and double-quoted identifiers.
 */
export function stripSqlComments(sql: string): string {
  return scanSql(sql, { stripComments: true });
}

/**
 * Replaces `?` placeholders in SQL with formatted parameter values,
 * ignoring any `?` inside SQL comments (`/* ... *\/`, `-- ...`) or quoted literals.
 */
export function bindSqlParams(sql: string, params: string[]): string {
  if (!sql || params.length === 0) return sql;
  let paramIdx = 0;
  return scanSql(sql, {
    onPlaceholder: () => (paramIdx < params.length ? `'${params[paramIdx++]}'` : null),
  });
}

/**
 * Extracts and binds SQL for a given PreparedStatement ID from raw log text.
 */
export function extractSqlFromLog(
  logContent: string,
  searchId: string,
  options: ExtractSqlOptions = {}
): string {
  const idToFind = searchId.trim().toLowerCase();
  if (!idToFind) return '';

  const lines = logContent.split(/\r?\n/);
  let foundSql = '';
  let foundParams = '';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const lowerLine = line.toLowerCase();
    const isIdMatch =
      lowerLine.includes(`id=${idToFind}`) || lowerLine.includes(`id=(${idToFind})`);

    if (isIdMatch) {
      const sqlMatch = line.match(/sql\s*=\s*(.+?)(?=\s*,\s*\w+\s*=|$)/i);
      if (sqlMatch) foundSql = sqlMatch[1];

      const paramsMatch = line.match(/params\s*=\s*\[(.+?)\](?=\s*,\s*\w+\s*=|$)/i);
      if (paramsMatch) foundParams = paramsMatch[1];
    }
  }

  if (!foundSql) {
    return '-- No SQL found for this ID';
  }

  let result = foundSql;
  if (options.removeComments) {
    result = stripSqlComments(result);
  }

  if (foundParams) {
    const paramParts = foundParams.match(/\[?([^\]\[]+)\]?/g) || foundParams.split(',');
    const formattedParams = paramParts.map((p) => {
      const clean = p.replace(/[\[\]]/g, '').trim();
      const parts = clean.split(':');
      if (parts.length >= 3) return parts.slice(2).join(':');
      return clean;
    });
    result = bindSqlParams(result, formattedParams);
  }

  const decoded = result
    .replace(/&#039;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/#039;/g, "'");

  return decoded.replace(/\s+/g, ' ').trim();
}

/**
 * Parses a comma-separated list of PreparedStatement IDs,
 * trimming whitespace, dropping empty entries, and deduplicating case-insensitively.
 */
export function parseSearchIds(input: string): string[] {
  if (!input || !input.trim()) return [];
  const seen = new Set<string>();
  const ids: string[] = [];

  for (const raw of input.split(',')) {
    const clean = raw.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    ids.push(clean);
  }

  return ids;
}

/**
 * Joins multiple extracted SQL statements for Copy All,
 * skipping empty entries and placeholder not-found messages.
 */
export function joinExtractedSqls(sqlList: string[]): string {
  const valid = sqlList
    .map((sql) => sql.trim())
    .filter((sql) => sql.length > 0 && !sql.startsWith('-- No SQL found'));

  if (valid.length === 0) return '';

  return valid
    .map((sql) => (sql.endsWith(';') ? sql : `${sql};`))
    .join('\n\n');
}
