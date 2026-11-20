<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { sanitize, Icons, useClipboard } from '@vinx/sdk';
import {
  scoreDictionaryEntry,
  highlightSearchText,
  escapeHtml
} from '../utils/search-utils';

interface DictionaryEntry {
  jp: string;
  en: string;
  vi: string;
}

const props = defineProps<{
  data: DictionaryEntry[];
  isLoading: boolean;
  searchQuery: string;
  isStrict: boolean;
  dictionaryPath: string;
}>();

const emit = defineEmits<{
  (e: 'edit', item: DictionaryEntry): void;
  (e: 'delete', item: DictionaryEntry): void;
  (e: 'copy', text: string, event: MouseEvent): void;
  (e: 'update:filteredCount', count: number): void;
}>();

const displayLimit = ref(100);

watch([() => props.searchQuery, () => props.isStrict], () => {
  displayLimit.value = 100;
});

const { copyToClipboard } = useClipboard();
const handleCellClick = async (text: string | number, event: MouseEvent) => {
  const cleanText = text !== undefined && text !== null ? String(text).trim() : '';
  if (!cleanText) return;

  const success = await copyToClipboard(cleanText);
  if (success) {
    emit('copy', cleanText, event);
  } else {
    console.warn(`[DictionaryTable] Copy failed for: "${cleanText}"`);
  }
};

const filteredData = computed(() => {
  const rawQuery = (props.searchQuery || '').trim();
  if (!rawQuery) return props.data;

  const scored: Array<{ item: DictionaryEntry; score: number; index: number }> = [];
  for (let i = 0; i < props.data.length; i++) {
    const item = props.data[i];
    const score = scoreDictionaryEntry(item, rawQuery, props.isStrict);
    if (score > 0) {
      scored.push({ item, score, index: i });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.index - b.index;
  });

  return scored.map(entry => entry.item);
});

watch(
  () => filteredData.value.length,
  (len) => {
    emit('update:filteredCount', len);
  },
  { immediate: true }
);

const highlightMatch = (text: string) => {
  const safeText = String(text || '');
  if (!props.searchQuery || !props.searchQuery.trim() || props.isStrict) {
    return escapeHtml(safeText);
  }
  return sanitize(highlightSearchText(safeText, props.searchQuery, 'local-match'));
};
</script>

<template>
  <div class="dictionary-container">
    <div class="dict-table-wrapper glass">
      <table class="dict-table">
        <thead>
          <tr>
            <th class="col-index">#</th>
            <th>JAPANESE</th>
            <th>ENGLISH</th>
            <th>VIETNAMESE</th>
            <th class="col-actions">ACTIONS</th>
          </tr>
        </thead>
        <tbody>
          <tr v-if="isLoading">
            <td colspan="5" class="empty-state">Loading dictionary...</td>
          </tr>
          <tr v-else-if="filteredData.length === 0">
            <td colspan="5" class="empty-state">
              {{ dictionaryPath ? 'No matches found.' : 'Please configure dictionary path in Settings.' }}
            </td>
          </tr>
          <tr
            v-for="(item, idx) in filteredData.slice(0, displayLimit)"
            :key="idx + '-' + (item.jp || '').substring(0, 12) + '-' + (item.en || '').substring(0, 12)"
            v-else
          >
            <td class="col-index">{{ idx + 1 }}</td>
            <td @click="handleCellClick(item.jp, $event)" class="clickable-cell">
              <span v-html="highlightMatch(item.jp)"></span>
            </td>
            <td @click="handleCellClick(item.en, $event)" class="clickable-cell code-text">
              <span v-html="highlightMatch(item.en)"></span>
            </td>
            <td @click="handleCellClick(item.vi, $event)" class="clickable-cell">
              <span v-html="highlightMatch(item.vi || '-')"></span>
            </td>
            <td class="col-actions">
              <div class="action-icons">
                <button @click="emit('edit', item)" class="icon-action-btn edit" title="Edit">
                  <span v-html="Icons.Edit || Icons.Save"></span>
                </button>
                <button @click="emit('delete', item)" class="icon-action-btn delete" title="Delete">
                  <span v-html="Icons.Trash"></span>
                </button>
              </div>
            </td>
          </tr>
          <tr v-if="!isLoading && filteredData.length > 0">
            <td colspan="5" class="status-footer-cell">
              <span>
                Showing {{ Math.min(displayLimit, filteredData.length) }} of {{ filteredData.length }} matches
                <template v-if="filteredData.length !== data.length">(Total {{ data.length }} entries)</template>
              </span>
              <button
                v-if="filteredData.length > displayLimit"
                @click="displayLimit += 100"
                class="show-more-btn"
              >
                Show 100 more
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<style scoped>
.dictionary-container { flex: 1; display: flex; flex-direction: column; overflow: hidden; position: relative; }
.dict-table-wrapper { flex: 1; overflow-y: auto; border-radius: 12px; }
.dict-table { width: 100%; border-collapse: collapse; table-layout: fixed; }
.dict-table th { position: sticky; top: 0; background: #6366f1; color: #fff; padding: 12px 15px; text-align: left; font-size: 0.65rem; font-weight: 800; z-index: 5; }
.dict-table tbody tr { transition: background 0.2s; }
.dict-table tbody tr:hover { background-color: rgba(99, 102, 241, 0.04); }
.dict-table td { padding: 10px 15px; font-size: 0.8rem; border-bottom: 1px solid rgba(128,128,128,0.08); color: var(--text-color); position: relative; overflow: visible; }
.clickable-cell { cursor: pointer; transition: background 0.2s; }
.clickable-cell:hover { background: rgba(99, 102, 241, 0.06); }
.clickable-cell:active { background: rgba(99, 102, 241, 0.1); }
.col-index { text-align: center; opacity: 0.4; width: 40px; }
.col-actions { text-align: center; width: 80px; }
.action-icons { display: flex; justify-content: center; gap: 5px; opacity: 0; transition: opacity 0.2s; pointer-events: none; }
.dict-table tbody tr:hover .action-icons { opacity: 1; pointer-events: auto; }
.icon-action-btn { width: 28px; height: 28px; border: 1px solid rgba(128,128,128,0.15); background: var(--container-bg); color: var(--text-color); border-radius: 6px; cursor: pointer; display: flex; align-items: center; justify-content: center; transition: 0.2s; }
.icon-action-btn:hover { background: var(--button-hover); }
.icon-action-btn.edit { color: #6366f1; }
.icon-action-btn.delete { color: #f43f5e; }
.empty-state { padding: 40px !important; text-align: center; opacity: 0.5; font-style: italic; }
.status-footer-cell { padding: 12px 15px !important; text-align: center; font-size: 0.72rem; opacity: 0.75; }
.show-more-btn { margin-left: 12px; padding: 4px 12px; border-radius: 6px; border: 1px solid var(--accent-color); background: rgba(99, 102, 241, 0.1); color: var(--accent-color); font-size: 0.68rem; font-weight: 800; cursor: pointer; transition: all 0.2s; }
.show-more-btn:hover { background: var(--accent-color); color: #fff; }
.code-text { font-family: 'Consolas', monospace; color: var(--accent-color); }
:deep(.local-match) { background: #6366f1; color: white; border-radius: 2px; padding: 0 2px; }
</style>
