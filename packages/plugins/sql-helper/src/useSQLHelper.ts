import { ref, shallowRef, computed, watch } from 'vue';
import { invoke } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';
import { sanitize, cleanAndFormatSql } from '@vinx/sdk';
import { extractSqlFromLog, parseSearchIds } from './sql-log-helper';

export interface Extraction {
  searchId: string;
  resultSql: string;
  isFormatted?: boolean;
}

export function useSQLHelper() {
  const logPath = ref('');
  const logContent = shallowRef('');
  const extractions = ref<Extraction[]>([]);
  const removeComments = ref(false);
  const displayHtml = shallowRef('');
  const isLoading = ref(false);
  const isLogTooLarge = computed(() => logContent.value.length > 200000);

  const clearLog = () => {
    logContent.value = '';
    logPath.value = '';
    displayHtml.value = '';
  };

  const detectedIds = computed(() => {
    const text = logContent.value;
    if (!text) return [];
    const ids = new Set<string>();
    const regex = /(?:uniq_id\s*=\s*\(([^)]+)\)|id\s*=\s*([a-zA-Z0-9_.-]+))/gi;
    let match;
    while ((match = regex.exec(text)) !== null) {
      const id = match[1] || match[2];
      if (id && id.trim()) {
        ids.add(id.trim());
      }
    }
    return Array.from(ids);
  });

  const isIdExtracted = (id: string) => {
    const target = id.trim().toLowerCase();
    return extractions.value.some(ex => ex.searchId.trim().toLowerCase() === target);
  };

  const extractById = (id: string) => {
    const cleanId = id.trim();
    if (!cleanId) return;

    const existingIdx = extractions.value.findIndex(
      ex => ex.searchId.trim().toLowerCase() === cleanId.toLowerCase()
    );

    if (existingIdx !== -1) {
      extractions.value.splice(existingIdx, 1);
      updateDisplayHtml();
      return;
    }

    let emptyIdx = extractions.value.findIndex(ex => !ex.searchId.trim());
    if (emptyIdx === -1) {
      extractions.value.push({ searchId: cleanId, resultSql: '' });
      emptyIdx = extractions.value.length - 1;
    } else {
      extractions.value[emptyIdx].searchId = cleanId;
    }
    processSql(emptyIdx);
    updateDisplayHtml();
  };

  const extractByIds = (rawInput: string) => {
    const ids = parseSearchIds(rawInput);
    if (ids.length === 0) return;

    ids.forEach((cleanId) => {
      const existingIdx = extractions.value.findIndex(
        ex => ex.searchId.trim().toLowerCase() === cleanId.toLowerCase()
      );
      if (existingIdx !== -1) {
        const wasFormatted = Boolean(extractions.value[existingIdx].isFormatted);
        processSql(existingIdx);
        if (wasFormatted) {
          formatSql(existingIdx);
        }
        return;
      }

      let targetIdx = extractions.value.findIndex(ex => !ex.searchId.trim());
      if (targetIdx === -1) {
        extractions.value.push({ searchId: cleanId, resultSql: '' });
        targetIdx = extractions.value.length - 1;
      } else {
        extractions.value[targetIdx].searchId = cleanId;
        extractions.value[targetIdx].isFormatted = false;
      }
      processSql(targetIdx);
    });

    updateDisplayHtml();
  };

  const pasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        logContent.value = text;
        updateDisplayHtml();
      }
    } catch (err) {
      console.error('Failed to read clipboard', err);
    }
  };

  const removeExtraction = (index: number) => {
    extractions.value.splice(index, 1);
    updateDisplayHtml();
  };

  const clearAllExtractions = () => {
    extractions.value = [];
    updateDisplayHtml();
  };

  const existingIds = computed(() => {
    const ids = new Set<string>();
    extractions.value.forEach(ex => {

      if (ex.searchId.trim()) ids.add(ex.searchId.trim().toLowerCase());
    });
    return ids;
  });

  const highlightSql = (sql: string) => {
    if (!sql || sql.startsWith('--')) return sql;
    const escapeHtml = (u: string) => u.replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]||m));

    // 1. Protect strings and block comments
    const tokens: { type: 'str' | 'cmt'; value: string }[] = [];
    let h = sql.replace(/'([^']*)'|(\/\*[\s\S]*?\*\/)/g, (match, strContent, cmtContent) => {
      tokens.push({
        type: cmtContent !== undefined ? 'cmt' : 'str',
        value: cmtContent !== undefined ? cmtContent : strContent,
      });
      return `___SQL_STR_${tokens.length - 1}___`;
    });

    h = escapeHtml(h);

    // 2. Prominently highlight table names in FROM, JOIN, UPDATE, INTO, TABLE
    h = h.replace(/\b(FROM|JOIN|UPDATE|INTO|TABLE)\s+([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)?)/gi, (_m, clause, table) => {
      return `${clause} <span class="sql-tbl">${table}</span>`;
    });

    // Also match comma-separated additional tables in FROM clause (e.g. FROM table1, table2)
    h = h.replace(/(<span class="sql-tbl">[a-zA-Z0-9_.]+<\/span>)(\s*,\s*)([a-zA-Z0-9_]+(?:\.[a-zA-Z0-9_]+)?)/gi, (_m, pre, comma, nextTable) => {
      return `${pre}${comma}<span class="sql-tbl">${nextTable}</span>`;
    });

    // 3. Highlight SQL Keywords
    const keywords = /\b(SELECT|FROM|WHERE|JOIN|LEFT|RIGHT|INNER|OUTER|CROSS|ON|AND|OR|IN|ORDER BY|GROUP BY|LIMIT|OFFSET|AS|TRIM|INSERT|INTO|UPDATE|DELETE|SET|VALUES|COUNT|AVG|SUM|MIN|MAX|HAVING|DISTINCT|UNION|ALL|EXISTS|IS|NULL|NOT|BETWEEN|CASE|WHEN|THEN|ELSE|END|ASC|DESC|LIKE|ILIKE|CREATE|DROP|ALTER|TABLE)\b/gi;
    h = h.replace(keywords, '<span class="sql-kwd">$1</span>');

    // 4. Restore strings and comments with syntax classes
    h = h.replace(/___SQL_STR_(\d+)___/g, (_m, idx) => {
      const tok = tokens[parseInt(idx, 10)];
      if (!tok) return '';
      if (tok.type === 'cmt') {
        return `<span class="sql-cmt">${escapeHtml(tok.value)}</span>`;
      }
      return `<span class="sql-str">'${escapeHtml(tok.value)}'</span>`;
    });

    return sanitize(h);
  };

  const loadFromFile = async () => {
    const trimmedPath = logPath.value.trim();
    if (!trimmedPath) return;
    try {
      isLoading.value = true;
      const content = await invoke<string>('read_file_content', { path: trimmedPath });
      logContent.value = content;
      updateDisplayHtml();
    } catch (e) {
      alert(`Error loading file: ${e}`);
    } finally {
      isLoading.value = false;
    }
  };

  const chooseFile = async () => {
    try {
      const selected = await open({
        multiple: false,
        filters: [{ name: 'Log Files', extensions: ['log', 'txt', 'sql'] }]
      });
      if (selected && typeof selected === 'string') {
        logPath.value = selected;
        await loadFromFile();
      }
    } catch (e) {
      console.error('Failed to open file dialog', e);
    }
  };

  const processSql = (index: number) => {
    if (!extractions.value[index]) return;
    const searchId = extractions.value[index].searchId.trim();
    if (!searchId) return;
    extractions.value[index].resultSql = extractSqlFromLog(logContent.value, searchId, {
      removeComments: removeComments.value,
    });
  };

  const formatSql = (index: number) => {
    if (!extractions.value[index]) return;
    const sql = extractions.value[index].resultSql;
    if (!sql || sql.startsWith('--')) return;
    extractions.value[index].resultSql = cleanAndFormatSql(sql);
    extractions.value[index].isFormatted = true;
  };

  watch(removeComments, () => {
    extractions.value.forEach((ext, index) => {
      if (!ext.searchId.trim()) return;
      const wasFormatted = Boolean(ext.isFormatted);
      processSql(index);
      if (wasFormatted) {
        formatSql(index);
      }
    });
  });

  const updateDisplayHtml = () => {
    const escapeHtml = (u: string) => u.replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]||m));
    let decoded = logContent.value.replace(/&#039;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/#039;/g, "'");
    let html = escapeHtml(decoded);
    
    if (logContent.value.length > 200000) {
      displayHtml.value = html;
      return;
    }

    html = html.replace(/(?:(uniq_id\s*=\s*\()([^)]+)(\))|(id\s*=\s*)([a-zA-Z0-9_.-]+))/gi, (_match, uniqPre, uniqId, uniqPost, idPre, idVal) => {
      const actualId = uniqId || idVal;
      const extra = existingIds.value.has(actualId.toLowerCase()) ? ' existing-id' : '';
      if (uniqId) {
        return `${uniqPre}<span class="clickable-id${extra}" data-id="${uniqId}">${uniqId}</span>${uniqPost}`;
      }
      return `${idPre}<span class="clickable-id${extra}" data-id="${idVal}">${idVal}</span>`;
    });

    displayHtml.value = sanitize(html);
  };

  return {
    logPath,
    logContent,
    extractions,
    removeComments,
    displayHtml,
    detectedIds,
    isLoading,
    isLogTooLarge,
    clearLog,
    pasteFromClipboard,
    removeExtraction,
    clearAllExtractions,
    highlightSql,
    loadFromFile,
    chooseFile,
    processSql,
    formatSql,
    updateDisplayHtml,
    extractById,
    extractByIds,
    isIdExtracted
  };
}

