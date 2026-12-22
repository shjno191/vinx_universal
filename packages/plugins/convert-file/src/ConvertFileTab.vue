<script setup lang="ts">
import { ref, computed, watch } from 'vue';
import { open, save } from '@tauri-apps/plugin-dialog';
import { Icons, theme as globalTheme, useFileSystem } from '@vinx/sdk';
import {
  buildDefaultOutputPath,
  convertSheetsToOutput,
  getExcelColumnLabel,
  parseExcelWorkbook,
  toUint8Array,
  type ConvertOutputFormat,
  type ExcelSheetData,
} from './convert-file-helper';

const props = defineProps<{ theme?: string; isActive?: boolean; active?: boolean }>();

const { readBinary, writeFile } = useFileSystem();

const sourcePath = ref('');
const sheets = ref<ExcelSheetData[]>([]);
const selectedSheet = ref('');
const outputFormat = ref<ConvertOutputFormat>('md');
const previewMode = ref<'preview' | 'raw'>('preview');
const convertedOutput = ref('');
const isLoading = ref(false);
const errorMessage = ref('');
const copyFeedback = ref(false);
const saveFeedback = ref('');

const previewRowLimit = ref(200);
const currentTheme = computed(() => props.theme || globalTheme.value || 'dark');

const getPreviewRows = (rows: string[][]) => rows.slice(0, previewRowLimit.value);
const showMorePreviewRows = () => {
  previewRowLimit.value += 200;
};
const showAllPreviewRows = () => {
  previewRowLimit.value = Math.max(previewRowLimit.value, activeSheetStats.value.rows + 1);
};

const visibleSheets = computed<ExcelSheetData[]>(() => {
  if (sheets.value.length === 0) return [];
  if (selectedSheet.value === '__ALL__') {
    return sheets.value;
  }
  const match = sheets.value.find((s) => s.name === selectedSheet.value) ?? sheets.value[0];
  return match ? [match] : [];
});

const activeSheetStats = computed(() => {
  if (visibleSheets.value.length === 0) return { rows: 0, cols: 0 };
  const totalRows = visibleSheets.value.reduce((acc, s) => acc + s.rows.length, 0);
  const maxCols = visibleSheets.value.reduce(
    (acc, s) => Math.max(acc, s.rows[0]?.length ?? 0),
    0
  );
  return { rows: totalRows, cols: maxCols };
});

const csvPreviewLines = computed(() => {
  if (!convertedOutput.value) return [];
  return convertedOutput.value.split('\n').slice(0, previewRowLimit.value);
});

const runConversion = () => {
  if (sheets.value.length === 0) {
    convertedOutput.value = '';
    return;
  }
  convertedOutput.value = convertSheetsToOutput(
    sheets.value,
    selectedSheet.value,
    outputFormat.value
  );
};

watch([selectedSheet, outputFormat], () => {
  runConversion();
});

const chooseExcelFile = async () => {
  try {
    const selected = await open({
      multiple: false,
      filters: [{ name: 'Excel Files', extensions: ['xlsx', 'xls', 'xlsm', 'xlsb'] }],
    });
    if (!selected || typeof selected !== 'string') return;

    isLoading.value = true;
    errorMessage.value = '';
    saveFeedback.value = '';
    sourcePath.value = selected;

    const rawBytes = await readBinary(selected);
    const bytes = toUint8Array(rawBytes);
    if (bytes.length === 0) {
      throw new Error('Could not read Excel file or file is empty');
    }

    const parsedSheets = parseExcelWorkbook(bytes);
    if (parsedSheets.length === 0) {
      throw new Error('No sheets found in Excel workbook');
    }

    sheets.value = parsedSheets;
    selectedSheet.value =
      parsedSheets.length > 1 ? '__ALL__' : parsedSheets[0].name;
    runConversion();
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : String(err);
    sheets.value = [];
    convertedOutput.value = '';
  } finally {
    isLoading.value = false;
  }
};

const setFormat = (fmt: ConvertOutputFormat) => {
  outputFormat.value = fmt;
};

const copyOutput = async () => {
  if (!convertedOutput.value) return;
  await navigator.clipboard.writeText(convertedOutput.value);
  copyFeedback.value = true;
  setTimeout(() => {
    copyFeedback.value = false;
  }, 1500);
};

const saveOutputFile = async () => {
  if (!convertedOutput.value) return;
  try {
    const ext = outputFormat.value;
    const defaultPath = buildDefaultOutputPath(sourcePath.value, ext);
    const targetPath = await save({
      defaultPath,
      filters: [
        {
          name: ext === 'md' ? 'Markdown' : 'CSV',
          extensions: [ext],
        },
      ],
    });
    if (!targetPath) return;

    await writeFile(targetPath, convertedOutput.value);
    saveFeedback.value = `Saved to ${targetPath}`;
    setTimeout(() => {
      saveFeedback.value = '';
    }, 3000);
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : String(err);
  }
};

const clearAll = () => {
  sourcePath.value = '';
  sheets.value = [];
  selectedSheet.value = '';
  convertedOutput.value = '';
  errorMessage.value = '';
  saveFeedback.value = '';
};
</script>

<template>
  <div class="convert-file-container" :class="`theme-${currentTheme}`">
    <div class="convert-header glass">
      <div class="header-left-group">
        <button @click="chooseExcelFile" class="theme-button primary-btn" :disabled="isLoading">
          <span v-html="Icons.Folder" class="btn-icon"></span>
          {{ isLoading ? 'Loading...' : 'Choose Excel' }}
        </button>

        <span v-if="sourcePath" class="file-path-pill" :title="sourcePath">
          {{ sourcePath }}
        </span>
        <span v-else class="empty-path-hint">
          Select .xlsx, .xls, .xlsm, or .xlsb file
        </span>
      </div>

      <div class="header-right-group">
        <div v-if="sheets.length > 0" class="sheet-select-wrap">
          <label class="control-label" for="convert-sheet-select">Sheet</label>
          <select id="convert-sheet-select" v-model="selectedSheet" class="sheet-select">
            <option v-if="sheets.length > 1" value="__ALL__">
              All Sheets ({{ sheets.length }})
            </option>
            <option v-for="sheet in sheets" :key="sheet.name" :value="sheet.name">
              {{ sheet.name }}
            </option>
          </select>
        </div>

        <div class="format-toggle-group" role="group" aria-label="Output format">
          <button
            @click="setFormat('md')"
            class="format-pill-btn"
            :class="{ active: outputFormat === 'md' }"
            title="Convert to Markdown (.md)"
          >
            .md
          </button>
          <button
            @click="setFormat('csv')"
            class="format-pill-btn"
            :class="{ active: outputFormat === 'csv' }"
            title="Convert to CSV (.csv)"
          >
            .csv
          </button>
        </div>

        <button
          @click="copyOutput"
          class="theme-button"
          :disabled="!convertedOutput"
          title="Copy converted output"
        >
          <span v-html="Icons.Copy" class="btn-icon"></span>
          {{ copyFeedback ? 'Copied!' : 'Copy' }}
        </button>

        <button
          @click="saveOutputFile"
          class="theme-button save-btn"
          :disabled="!convertedOutput"
          title="Export converted file"
        >
          Export File
        </button>

        <button
          v-if="sourcePath || convertedOutput"
          @click="clearAll"
          class="theme-button clear-btn"
          title="Clear"
        >
          <span v-html="Icons.Trash" class="btn-icon"></span>
          Clear
        </button>
      </div>
    </div>

    <div v-if="errorMessage" class="status-banner error-banner">
      {{ errorMessage }}
    </div>
    <div v-else-if="saveFeedback" class="status-banner success-banner">
      {{ saveFeedback }}
    </div>

    <div v-if="sheets.length === 0" class="convert-empty-panel glass" @click="chooseExcelFile">
      <div class="empty-box">
        <div class="empty-title">Choose an Excel file to preview and convert</div>
        <div class="empty-sub">
          Excel data will be displayed in a spreadsheet grid on the left, with simulated
          <code>.{{ outputFormat }}</code> output preview on the right.
        </div>
      </div>
    </div>

    <div v-else class="convert-split">
      <!-- Left Pane: Excel Data Grid (Editor style) -->
      <div class="split-pane glass">
        <div class="pane-header glass-header">
          <div class="pane-title-group">
            <span class="excel-mode-pill">EXCEL DATA</span>
            <span class="meta-badge">
              {{ activeSheetStats.rows }} rows &times; {{ activeSheetStats.cols }} cols
            </span>
          </div>
          <span class="pane-sub-hint">
            {{ selectedSheet === '__ALL__' ? `${sheets.length} sheets` : selectedSheet }}
          </span>
        </div>

        <div v-if="sheets.length > 1" class="excel-sheet-tabs">
          <button
            class="excel-sheet-tab"
            :class="{ active: selectedSheet === '__ALL__' }"
            @click="selectedSheet = '__ALL__'"
          >
            All Sheets ({{ sheets.length }})
          </button>
          <button
            v-for="sheet in sheets"
            :key="`tab-${sheet.name}`"
            class="excel-sheet-tab"
            :class="{ active: selectedSheet === sheet.name }"
            @click="selectedSheet = sheet.name"
          >
            {{ sheet.name }}
          </button>
        </div>

        <div class="excel-scroll-area">
          <div v-for="sheet in visibleSheets" :key="sheet.name" class="excel-sheet-block">
            <div v-if="visibleSheets.length > 1" class="sheet-divider-title">
              {{ sheet.name }}
            </div>

            <div v-if="sheet.rows.length === 0" class="sheet-empty-note">
              (Empty sheet)
            </div>

            <table v-else class="excel-table">
              <thead>
                <tr>
                  <th class="excel-corner-cell">#</th>
                  <th
                    v-for="(_col, cIdx) in sheet.rows[0]"
                    :key="`col-${sheet.name}-${cIdx}`"
                    class="excel-col-header"
                  >
                    {{ getExcelColumnLabel(cIdx) }}
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(row, rIdx) in getPreviewRows(sheet.rows)" :key="`row-${sheet.name}-${rIdx}`">
                  <th class="excel-row-header">{{ rIdx + 1 }}</th>
                  <td
                    v-for="(cell, cIdx) in row"
                    :key="`cell-${sheet.name}-${rIdx}-${cIdx}`"
                    class="excel-cell"
                    :class="{ 'is-header-row': rIdx === 0 }"
                  >
                    {{ cell }}
                  </td>
                </tr>
              </tbody>
            </table>
            <div v-if="sheet.rows.length > previewRowLimit" class="preview-truncation-bar">
              <span>Showing {{ previewRowLimit }} of {{ sheet.rows.length }} rows (Export still includes all rows)</span>
              <button class="mini-switch-btn" @click="showMorePreviewRows">+200 rows</button>
              <button class="mini-switch-btn" @click="showAllPreviewRows">Show all</button>
            </div>
          </div>
        </div>
      </div>

      <!-- Right Pane: Simulated Output Preview / Raw -->
      <div class="split-pane glass">
        <div class="pane-header glass-header">
          <div class="pane-title-group">
            <span class="pane-title">OUTPUT ({{ outputFormat.toUpperCase() }})</span>
            <span class="meta-badge">
              {{ previewMode === 'preview' ? 'Simulated Preview' : 'Raw Text' }}
            </span>
          </div>

          <div class="preview-mode-switch">
            <button
              @click="previewMode = 'preview'"
              class="mini-switch-btn"
              :class="{ active: previewMode === 'preview' }"
            >
              Preview
            </button>
            <button
              @click="previewMode = 'raw'"
              class="mini-switch-btn"
              :class="{ active: previewMode === 'raw' }"
            >
              Raw
            </button>
          </div>
        </div>

        <!-- Simulated Markdown Preview -->
        <div
          v-if="previewMode === 'preview' && outputFormat === 'md'"
          class="simulated-preview-area md-preview"
        >
          <div v-for="sheet in visibleSheets" :key="`md-${sheet.name}`" class="md-sheet-section">
            <h2 v-if="selectedSheet === '__ALL__'" class="md-heading">{{ sheet.name }}</h2>
            <p v-if="sheet.rows.length === 0" class="md-empty-note"><em>(Empty sheet)</em></p>
            <div v-else class="md-table-wrap">
              <table class="md-table">
                <thead>
                  <tr>
                    <th v-for="(cell, cIdx) in sheet.rows[0]" :key="`md-h-${cIdx}`">
                      {{ cell || '\u00A0' }}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(row, rIdx) in getPreviewRows(sheet.rows).slice(1)" :key="`md-r-${rIdx}`">
                    <td v-for="(cell, cIdx) in row" :key="`md-c-${rIdx}-${cIdx}`">
                      {{ cell }}
                    </td>
                  </tr>
                </tbody>
              </table>
              <div v-if="sheet.rows.length > previewRowLimit" class="preview-truncation-bar">
                <span>Preview capped at {{ previewRowLimit }} of {{ sheet.rows.length }} rows for speed</span>
                <button class="mini-switch-btn" @click="showMorePreviewRows">+200 rows</button>
              </div>
            </div>
          </div>
        </div>

        <!-- Simulated CSV Preview -->
        <div
          v-else-if="previewMode === 'preview' && outputFormat === 'csv'"
          class="simulated-preview-area csv-preview"
        >
          <div
            v-for="(line, idx) in csvPreviewLines"
            :key="`csv-line-${idx}`"
            class="csv-preview-row"
            :class="{ 'is-csv-header': idx === 0 }"
          >
            <span class="csv-line-num">{{ idx + 1 }}</span>
            <span class="csv-line-text">{{ line }}</span>
          </div>
        </div>

        <!-- Raw Text Output -->
        <textarea
          v-else
          v-model="convertedOutput"
          class="output-textarea"
          spellcheck="false"
          placeholder="Converted output will appear here..."
        ></textarea>
      </div>
    </div>
  </div>
</template>

<style scoped>
.convert-file-container {
  height: 100%;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px 15px;
  box-sizing: border-box;
  background: var(--bg-color);
  color: var(--text-color);
  overflow: hidden;
}

.glass {
  background: rgba(128, 128, 128, 0.05);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
  border: 1px solid rgba(128, 128, 128, 0.15);
  border-radius: 12px;
}

.glass-header {
  background: rgba(128, 128, 128, 0.08);
  border-bottom: 1px solid rgba(128, 128, 128, 0.14);
  border-radius: 12px 12px 0 0;
}

.convert-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding: 10px 14px;
  flex-shrink: 0;
  flex-wrap: wrap;
}

.header-left-group,
.header-right-group {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  flex-wrap: wrap;
}

.header-left-group {
  flex: 1;
}

.file-path-pill {
  font-size: 0.75rem;
  font-family: 'Fira Code', 'Consolas', monospace;
  padding: 4px 10px;
  border-radius: 8px;
  background: rgba(128, 128, 128, 0.12);
  border: 1px solid rgba(128, 128, 128, 0.2);
  max-width: 420px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.empty-path-hint {
  font-size: 0.78rem;
  opacity: 0.6;
}

.sheet-select-wrap {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.control-label {
  font-size: 0.72rem;
  font-weight: 700;
  opacity: 0.75;
}

.sheet-select {
  background: rgba(128, 128, 128, 0.12);
  border: 1px solid rgba(128, 128, 128, 0.25);
  color: var(--text-color);
  border-radius: 8px;
  padding: 5px 10px;
  font-size: 0.76rem;
  outline: none;
  max-width: 220px;
}

.format-toggle-group,
.preview-mode-switch {
  display: inline-flex;
  padding: 3px;
  border-radius: 9px;
  background: rgba(128, 128, 128, 0.12);
  border: 1px solid rgba(128, 128, 128, 0.2);
  gap: 2px;
}

.format-pill-btn,
.mini-switch-btn {
  border: none;
  background: transparent;
  color: var(--text-color);
  opacity: 0.7;
  padding: 4px 12px;
  border-radius: 7px;
  font-size: 0.74rem;
  font-weight: 800;
  cursor: pointer;
  transition: all 0.2s;
}

.format-pill-btn.active,
.mini-switch-btn.active {
  background: var(--accent-color);
  color: #ffffff;
  opacity: 1;
}

.theme-button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 8px;
  border: 1px solid rgba(128, 128, 128, 0.25);
  background: rgba(128, 128, 128, 0.1);
  color: var(--text-color);
  font-size: 0.76rem;
  font-weight: 700;
  cursor: pointer;
  transition: all 0.2s;
}

.theme-button:hover:not(:disabled) {
  background: rgba(128, 128, 128, 0.2);
}

.theme-button:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.primary-btn {
  background: rgba(99, 102, 241, 0.15);
  border-color: rgba(99, 102, 241, 0.38);
  color: var(--accent-color);
}

.save-btn {
  background: rgba(16, 185, 129, 0.14);
  border-color: rgba(16, 185, 129, 0.35);
  color: #10b981;
}

.clear-btn {
  color: #f43f5e;
  border-color: rgba(244, 63, 94, 0.3);
}

.btn-icon {
  display: inline-flex;
  align-items: center;
}

.status-banner {
  padding: 8px 12px;
  border-radius: 8px;
  font-size: 0.78rem;
  font-weight: 600;
  flex-shrink: 0;
}

.error-banner {
  background: rgba(244, 63, 94, 0.12);
  border: 1px solid rgba(244, 63, 94, 0.35);
  color: #f43f5e;
}

.success-banner {
  background: rgba(16, 185, 129, 0.12);
  border: 1px solid rgba(16, 185, 129, 0.35);
  color: #10b981;
}

.convert-empty-panel {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  cursor: pointer;
}

.empty-box {
  border: 2px dashed rgba(128, 128, 128, 0.25);
  border-radius: 14px;
  padding: 40px 32px;
  text-align: center;
  opacity: 0.8;
}

.empty-title {
  font-size: 0.95rem;
  font-weight: 800;
  margin-bottom: 6px;
}

.empty-sub {
  font-size: 0.8rem;
  opacity: 0.75;
}

.convert-split {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.split-pane {
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--container-bg, rgba(128, 128, 128, 0.05));
}

.pane-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 14px;
  min-height: 40px;
  flex-shrink: 0;
  gap: 10px;
}

.pane-title-group {
  display: flex;
  align-items: center;
  gap: 10px;
}

.pane-title {
  font-size: 0.72rem;
  font-weight: 900;
  letter-spacing: 0.08em;
  color: var(--accent-color);
}

.excel-mode-pill {
  font-size: 0.65rem;
  font-weight: 900;
  letter-spacing: 0.06em;
  color: #10b981;
  background: rgba(16, 185, 129, 0.15);
  border: 1px solid rgba(16, 185, 129, 0.35);
  padding: 2px 8px;
  border-radius: 5px;
}

.meta-badge {
  font-size: 0.7rem;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(99, 102, 241, 0.12);
  color: var(--accent-color);
  font-weight: 700;
}

.pane-sub-hint {
  font-size: 0.72rem;
  opacity: 0.65;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* Excel Grid View (Editor style) */
.excel-sheet-tabs {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 6px 10px;
  border-bottom: 1px solid rgba(128, 128, 128, 0.16);
  background: rgba(128, 128, 128, 0.04);
  overflow-x: auto;
  flex-shrink: 0;
}
.excel-sheet-tab {
  border: 1px solid rgba(128, 128, 128, 0.22);
  background: rgba(128, 128, 128, 0.08);
  color: var(--text-color);
  font-size: 0.72rem;
  font-weight: 700;
  padding: 3px 10px;
  border-radius: 6px;
  cursor: pointer;
  white-space: nowrap;
  transition: all 0.15s;
}
.excel-sheet-tab:hover {
  background: rgba(128, 128, 128, 0.18);
}
.excel-sheet-tab.active {
  background: var(--accent-color);
  color: #ffffff;
  border-color: var(--accent-color);
}
.excel-scroll-area {
  flex: 1;
  overflow: auto;
}

.excel-sheet-block + .excel-sheet-block {
  margin-top: 12px;
}

.sheet-divider-title {
  padding: 6px 12px;
  font-size: 0.74rem;
  font-weight: 800;
  color: var(--accent-color);
  background: rgba(99, 102, 241, 0.08);
  border-top: 1px solid rgba(128, 128, 128, 0.18);
  border-bottom: 1px solid rgba(128, 128, 128, 0.18);
}

.sheet-empty-note {
  padding: 16px;
  font-size: 0.8rem;
  opacity: 0.6;
  font-style: italic;
}

.excel-table {
  border-collapse: collapse;
  width: max-content;
  min-width: 100%;
  font-family: Consolas, monospace;
  font-size: 12.5px;
}

.excel-corner-cell,
.excel-col-header,
.excel-row-header {
  background: rgba(128, 128, 128, 0.1);
  border: 1px solid rgba(128, 128, 128, 0.22);
  color: var(--text-color);
  opacity: 0.78;
  font-size: 11px;
  font-weight: 700;
  text-align: center;
  user-select: none;
  padding: 4px 8px;
}

.excel-corner-cell,
.excel-row-header {
  width: 38px;
  min-width: 38px;
}

.excel-cell {
  border: 1px solid rgba(128, 128, 128, 0.2);
  padding: 4px 8px;
  min-width: 90px;
  max-width: 320px;
  white-space: pre-wrap;
  word-break: break-word;
  vertical-align: top;
}

.excel-cell.is-header-row {
  font-weight: 700;
  background: rgba(99, 102, 241, 0.06);
}

/* Simulated Output Preview */
.simulated-preview-area {
  flex: 1;
  overflow: auto;
  padding: 14px;
}

.md-sheet-section + .md-sheet-section {
  margin-top: 20px;
}

.md-heading {
  font-size: 1rem;
  font-weight: 800;
  margin: 0 0 10px;
  padding-bottom: 6px;
  border-bottom: 1px solid rgba(128, 128, 128, 0.25);
}

.md-table-wrap {
  overflow-x: auto;
}

.md-table {
  border-collapse: collapse;
  width: 100%;
  font-size: 0.8rem;
}

.md-table th,
.md-table td {
  border: 1px solid rgba(128, 128, 128, 0.28);
  padding: 6px 10px;
  text-align: left;
  vertical-align: top;
}

.md-table thead th {
  background: rgba(128, 128, 128, 0.14);
  font-weight: 800;
}

.md-table tbody tr:nth-child(even) {
  background: rgba(128, 128, 128, 0.05);
}

.csv-preview {
  font-family: 'Fira Code', 'Consolas', monospace;
  font-size: 0.8rem;
  line-height: 1.55;
  padding: 10px 0;
}

.csv-preview-row {
  display: flex;
  align-items: flex-start;
  padding: 2px 14px;
  gap: 12px;
}

.csv-preview-row:hover {
  background: rgba(128, 128, 128, 0.08);
}

.csv-preview-row.is-csv-header {
  font-weight: 700;
  background: rgba(99, 102, 241, 0.08);
}

.csv-line-num {
  min-width: 28px;
  text-align: right;
  opacity: 0.45;
  user-select: none;
}

.csv-line-text {
  white-space: pre-wrap;
  word-break: break-all;
}

.output-textarea {
  flex: 1;
  width: 100%;
  resize: none;
  border: none;
  outline: none;
  padding: 14px;
  box-sizing: border-box;
  background: transparent;
  color: var(--text-color);
  font-family: 'Fira Code', 'Consolas', monospace;
  font-size: 0.82rem;
  line-height: 1.5;
}

/* Light Theme Overrides */
.theme-light .glass {
  background: rgba(255, 255, 255, 0.88);
  border-color: rgba(0, 0, 0, 0.1);
}

.theme-light .split-pane {
  background: #ffffff;
}

.preview-truncation-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  font-size: 12px;
  opacity: 0.85;
  border-top: 1px solid rgba(128, 128, 128, 0.2);
}

/* Windows 95 Theme Overrides */
.theme-95 {
  background: #c0c0c0 !important;
  color: #000000 !important;
}

.theme-95 .glass,
.theme-95 .glass-header,
.theme-95 .split-pane {
  background: #c0c0c0 !important;
  border: 2px solid !important;
  border-color: #fff #808080 #808080 #fff !important;
  border-radius: 0 !important;
  backdrop-filter: none !important;
}

.theme-95 .excel-scroll-area,
.theme-95 .simulated-preview-area,
.theme-95 .output-textarea {
  background: #ffffff !important;
  color: #000000 !important;
}

.theme-95 .theme-button,
.theme-95 .format-pill-btn,
.theme-95 .mini-switch-btn,
.theme-95 .sheet-select {
  border: 2px solid !important;
  border-color: #fff #808080 #808080 #fff !important;
  border-radius: 0 !important;
  background: #c0c0c0 !important;
  color: #000000 !important;
}

.theme-95 .format-pill-btn.active,
.theme-95 .mini-switch-btn.active,
.theme-95 .excel-sheet-tab.active {
  background: #000080 !important;
  color: #ffffff !important;
  border-color: #808080 #fff #fff #808080 !important;
}
</style>
