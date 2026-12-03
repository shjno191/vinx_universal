/**
 * SQL Formatter Utility
 * Handles cleaning Java/StringBuilder noise and formatting SQL with 4-space indentation,
 * leading commas, compact function calls, and inline BETWEEN ... AND ... clauses.
 */

const INDENT = '    ';

const MAJOR_KEYWORDS = new Set([
  'SELECT',
  'FROM',
  'WHERE',
  'GROUP BY',
  'ORDER BY',
  'HAVING',
  'UPDATE',
  'SET',
  'INSERT INTO',
  'DELETE FROM',
  'UNION',
  'UNION ALL',
  'VALUES',
  'LIMIT',
  'OFFSET',
]);

const MINOR_KEYWORDS = new Set([
  'AND',
  'OR',
  'JOIN',
  'LEFT JOIN',
  'RIGHT JOIN',
  'INNER JOIN',
  'OUTER JOIN',
  'CROSS JOIN',
  'LEFT OUTER JOIN',
  'RIGHT OUTER JOIN',
  'FULL OUTER JOIN',
  'ON',
  'CASE',
  'WHEN',
  'THEN',
  'ELSE',
  'END',
]);

const NON_FUNCTION_PREV_KEYWORDS = new Set([
  'SELECT',
  'FROM',
  'WHERE',
  'AND',
  'OR',
  'NOT',
  'IN',
  'EXISTS',
  'ON',
  'SET',
  'VALUES',
  'INTO',
  'AS',
  'CASE',
  'WHEN',
  'THEN',
  'ELSE',
  'BETWEEN',
  'JOIN',
  'UNION',
  'ALL',
  'DISTINCT',
  '(',
  ',',
  '=',
  '<>',
  '!=',
  '<',
  '>',
  '<=',
  '>=',
  '+',
  '-',
  '*',
  '/',
]);

function findMatchingParen(tokens: string[], openIdx: number): number {
  let depth = 0;
  for (let i = openIdx; i < tokens.length; i++) {
    if (tokens[i] === '(') depth++;
    else if (tokens[i] === ')') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function shouldInlineParen(tokens: string[], openIdx: number, closeIdx: number): boolean {
  if (closeIdx === -1) return false;
  const inner = tokens.slice(openIdx + 1, closeIdx);
  if (inner.length === 0) return true;

  let approxLen = 0;
  for (const tok of inner) {
    const upper = tok.toUpperCase();
    if (
      upper === 'SELECT' ||
      upper === 'FROM' ||
      upper === 'WHERE' ||
      upper === 'UNION' ||
      upper === 'CASE'
    ) {
      return false;
    }
    approxLen += tok.length + 1;
  }

  return approxLen <= 90;
}

function formatInlineParen(tokens: string[]): string {
  let out = '';
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const prev = i > 0 ? tokens[i - 1] : '';
    if (tok === ',') {
      out = out.trimEnd() + ', ';
    } else if (tok === ')') {
      out = out.trimEnd() + ')';
    } else if (tok === '(') {
      const noSpace =
        prev !== '' &&
        /^[A-Za-z0-9_.$]+$/.test(prev) &&
        !NON_FUNCTION_PREV_KEYWORDS.has(prev.toUpperCase());
      out = noSpace ? out.trimEnd() + '(' : out + '(';
    } else if (prev === '(') {
      out += tok;
    } else {
      out += (out.endsWith(' ') || out.endsWith('(') || out === '' ? '' : ' ') + tok;
    }
  }
  return out;
}

export function cleanAndFormatSql(input: string): string {
  let sql = input;
  if (!sql) return '';

  // 1. Pre-cleaning (Java append / concatenations)
  const isJavaStyle =
    sql.includes('.append(') || (sql.includes('"') && (sql.includes('+') || sql.includes(';')));

  const lines = sql.split('\n');
  sql = lines
    .map((line) => {
      let l = line.trim();

      // Discard trailing comments (either // or --)
      const javaCommentIdx = l.lastIndexOf('//');
      const sqlCommentIdx = l.lastIndexOf('--');
      const commentIdx = Math.max(javaCommentIdx, sqlCommentIdx);

      if (commentIdx !== -1) {
        l = l.substring(0, commentIdx).trim();
      }

      if (isJavaStyle) {
        l = l.replace(/^.*\.?append\s*\(\s*"/i, '');
        l = l.replace(/^.*?\+?=\s*"/i, '');
        l = l.replace(/"\s*\)\s*;?$/, '');
        l = l.replace(/"\s*;?$/, '');
        l = l.replace(/"\s*\+\s*[^"+]+\s*\+\s*"/g, ' ? ');
        l = l.replace(/"\s*\+\s*[^"+]+$/g, ' ?');
        l = l.replace(/^[^"+]+\s*\+\s*"/g, '? ');
      }

      return l;
    })
    .join(' ');

  if (!sql.trim()) return '';

  // 2. Protect string literals before tokenizing
  const stringLiterals: string[] = [];
  sql = sql.replace(/'(?:''|[^'])*'/g, (match) => {
    const idx = stringLiterals.length;
    stringLiterals.push(match);
    return `__SQL_FMT_STR_${idx}__`;
  });

  // 3. Tokenize
  sql = sql
    .replace(/\(/g, ' ( ')
    .replace(/\)/g, ' ) ')
    .replace(/,/g, ' , ')
    .replace(/\s+/g, ' ')
    .trim();

  const tokens = sql.split(' ').filter(Boolean);

  // 4. Format tokens
  let result = '';
  let indentLevel = 0;
  let inBetween = false;
  let prevFormattedToken = '';

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    const upperToken = token.toUpperCase();

    // Combine multi-word keywords
    let combinedToken = token;
    const nextUpper = tokens[i + 1]?.toUpperCase();
    const nextNextUpper = tokens[i + 2]?.toUpperCase();

    if ((upperToken === 'GROUP' || upperToken === 'ORDER') && nextUpper === 'BY') {
      combinedToken += ' ' + tokens[++i];
    } else if (upperToken === 'INSERT' && nextUpper === 'INTO') {
      combinedToken += ' ' + tokens[++i];
    } else if (upperToken === 'DELETE' && nextUpper === 'FROM') {
      combinedToken += ' ' + tokens[++i];
    } else if (upperToken === 'UNION' && nextUpper === 'ALL') {
      combinedToken += ' ' + tokens[++i];
    } else if (
      ['LEFT', 'RIGHT', 'FULL'].includes(upperToken) &&
      nextUpper === 'OUTER' &&
      nextNextUpper === 'JOIN'
    ) {
      combinedToken += ' ' + tokens[++i] + ' ' + tokens[++i];
    } else if (
      ['LEFT', 'RIGHT', 'INNER', 'OUTER', 'CROSS'].includes(upperToken) &&
      nextUpper === 'JOIN'
    ) {
      combinedToken += ' ' + tokens[++i];
    }

    const upperCombined = combinedToken.toUpperCase();

    if (upperCombined === 'BETWEEN') {
      inBetween = true;
      result += 'BETWEEN ';
      prevFormattedToken = 'BETWEEN';
      continue;
    }

    if (upperCombined === 'AND' && inBetween) {
      inBetween = false;
      result += 'AND ';
      prevFormattedToken = 'AND';
      continue;
    }

    if (MAJOR_KEYWORDS.has(upperCombined)) {
      inBetween = false;
      if (result.length > 0) {
        result = result.trimEnd() + '\n' + INDENT.repeat(indentLevel);
      }
      result += upperCombined + '\n' + INDENT.repeat(indentLevel + 1);
      prevFormattedToken = upperCombined;
    } else if (MINOR_KEYWORDS.has(upperCombined)) {
      inBetween = false;
      result = result.trimEnd() + '\n' + INDENT.repeat(indentLevel + 1) + upperCombined + ' ';
      prevFormattedToken = upperCombined;
    } else if (token === '(') {
      const closeIdx = findMatchingParen(tokens, i);
      const isFunctionCall =
        prevFormattedToken !== '' &&
        /^[A-Za-z0-9_.$]+$/.test(prevFormattedToken) &&
        !NON_FUNCTION_PREV_KEYWORDS.has(prevFormattedToken.toUpperCase());

      if (shouldInlineParen(tokens, i, closeIdx)) {
        const inlineStr = formatInlineParen(tokens.slice(i, closeIdx + 1));
        if (isFunctionCall) {
          result = result.trimEnd() + inlineStr + ' ';
        } else {
          result += inlineStr + ' ';
        }
        i = closeIdx;
        prevFormattedToken = ')';
      } else {
        if (isFunctionCall) {
          result = result.trimEnd() + '(\n' + INDENT.repeat(++indentLevel + 1);
        } else {
          result = result.trimEnd() + ' (\n' + INDENT.repeat(++indentLevel + 1);
        }
        prevFormattedToken = '(';
      }
    } else if (token === ')') {
      inBetween = false;
      indentLevel = Math.max(0, indentLevel - 1);
      result = result.trimEnd() + '\n' + INDENT.repeat(indentLevel + 1) + ') ';
      prevFormattedToken = ')';
    } else if (token === ',') {
      inBetween = false;
      result = result.trimEnd() + '\n' + INDENT.repeat(indentLevel + 1) + ', ';
      prevFormattedToken = ',';
    } else {
      result += token + ' ';
      prevFormattedToken = token;
    }
  }

  // 5. Restore string literals and clean trailing spaces
  let formatted = result
    .trim()
    .replace(/\n\s*\n/g, '\n')
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n');

  formatted = formatted.replace(/__SQL_FMT_STR_(\d+)__/g, (_m, idxStr) => {
    const idx = parseInt(idxStr, 10);
    return stringLiterals[idx] ?? '';
  });

  return formatted;
}
