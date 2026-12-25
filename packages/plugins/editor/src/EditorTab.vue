<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch, nextTick } from 'vue';
import * as monaco from 'monaco-editor';
import { VueMonacoEditor, VueMonacoDiffEditor, loader } from '@guolao/vue-monaco-editor';

import {
  registerEnhancedJavaAndJspLanguages,
  buildEditorThemeRules
} from './utils/monaco-languages-helper';

// Unify Monaco instance so registered languages and themes take effect
loader.config({ monaco });
registerEnhancedJavaAndJspLanguages(monaco);

import { open, ask } from '@tauri-apps/plugin-dialog';
import { invoke } from '@tauri-apps/api/core';

// Composables & Utils
import { useEditorTabs, type Tab } from './composables/useEditorTabs';
import { useExplorer } from './composables/useExplorer';
import { useEditorFeatures } from './composables/useEditorFeatures';
import { useGit } from '@vinx/sdk';
import {
  SUPPORTED_ENCODINGS,
  getExcelColumnLabel,
  parseDelimitedGrid,
  gridToDelimitedText,
  extractColumnsAsTsv,
  extractCellRangeAsTsv,
  deleteGridRows,
  deleteGridColumns,
  convertContentToMarkdown
} from './utils/excel-markdown-helper';
import {
  computeVirtualRowWindow,
  EXCEL_DEFAULT_ROW_HEIGHT,
  EXCEL_DEFAULT_OVERSCAN
} from './utils/excel-virtual-helper';
import {
  normalizeSearchRoot,
  groupSearchMatchesByFile,
  renderHighlightedPreview,
  parseIncludePatterns,
  isPathIncluded,
  parseExcludePatterns,
  isPathExcluded,
  type EditorSearchMatch,
  type SearchInFilesResponse
} from './utils/editor-search-helper';
import {
  LARGE_PASTE_THRESHOLD,
  formatPasteSize,
  runChunkedPaste
} from './utils/large-paste-helper';
import { findJavaDefinitionInText } from './utils/java-definition-helper';

// Sub-components
import ExplorerNode from './components/ExplorerNode.vue';
import ExplorerContextMenu from './components/ExplorerContextMenu.vue';
import TabContextMenu from './components/TabContextMenu.vue';
import GitSelectionModal from './components/GitSelectionModal.vue';
import { 
  projectRootPath, 
  theme as globalTheme, 
  activeTab,
  activeTabContextMenu, 
  gitTabRepoPath, 
  gitBranches, 
  triggerGitRefresh, 
  triggerCloseModals, 
  cursorHistory, 
  cursorHistoryIndex, 
  editorSettings,
  hiddenExplorerPaths,
  selectedExplorerPaths,
  lastSelectedPath,
  Icons,
  globalShortcuts,
  matchShortcut,
  useSettings,
  useFileSystem,
  useClipboard,
  requestNavigateTab,
  pendingEditorDropPaths,
  consumeEditorDropPaths,
  enqueueSqlHelperLogPath,
  translateInput,
  extractFunctionsFromContent,
  getCurrentFunctionAtCursor,
  findFunctionUsages,
  findFunctionCallsOnLine,
  findFunctionDefinition,
  getFunctionUsagesModalAction,
  cycleUsageIndex,
  type FunctionSymbolItem,
  type FunctionUsageItem
} from '@vinx/sdk';

const props = defineProps<{ theme?: string; isActive?: boolean; active?: boolean }>();
const editorContainerRef = ref<HTMLElement | null>(null);

const isTabActive = () => {
  if (props.isActive !== undefined) return props.isActive;
  if (props.active !== undefined) return props.active;
  if (editorContainerRef.value) {
    if (typeof editorContainerRef.value.checkVisibility === 'function') {
      return editorContainerRef.value.checkVisibility();
    }
    return editorContainerRef.value.offsetWidth > 0 || editorContainerRef.value.offsetHeight > 0 || editorContainerRef.value.offsetParent !== null;
  }
  return true;
};

const { searchRepoFiles } = useGit();
const { readFile, readFileWithEncoding, writeFileWithEncoding } = useFileSystem();
const { copyToClipboard, readFromClipboard } = useClipboard();
const { saveSettings } = useSettings();


// --- Initialization ----------------------------------------------------------
const {
  tabs,
  tabsLeft,
  tabsRight,
  activeTabIdLeft,
  activeTabIdRight,
  activeTabLeft,
  activeTabRight,
  focusedPane,
  showSplit,
  syncScroll,
  currentActiveId,
  addTab,
  removeTab,
  closeAllTabs,
  moveToPane,
  openFileByPath,
  saveCurrentFile,
  getFileLanguage
} = useEditorTabs();

const {
  projectRoot,
  expandedPaths,
  showExplorer,
  sidebarWidth,
  refreshTree,
  toggleFolder,
  closeProject,
  handleSidebarResize
} = useExplorer();

const {
  selectionModal,
  showBranchSwitcher,
  handleGitCompare,
  onGitSelection,
  switchBranch
} = useEditorFeatures();

// --- Local State -------------------------------------------------------------
const searchQuery = ref('');
const activeSidebar = ref<'explorer' | 'search'>('explorer');
const searchContentQuery = ref('');
const searchContentResults = ref<EditorSearchMatch[]>([]);
const isSearchingContent = ref(false);
const searchCaseSensitive = ref(false);
const searchWholeWord = ref(false);
const SEARCH_INCLUDE_STORAGE_KEY = 'vinx_editor_search_include_pattern';
const SEARCH_EXCLUDE_STORAGE_KEY = 'vinx_editor_search_exclude_pattern';
const loadSavedStorageString = (key: string): string => {
  try {
    return localStorage.getItem(key) || '';
  } catch {
    return '';
  }
};
const searchIncludePattern = ref(loadSavedStorageString(SEARCH_INCLUDE_STORAGE_KEY));
const searchExcludePattern = ref(loadSavedStorageString(SEARCH_EXCLUDE_STORAGE_KEY));
watch(searchIncludePattern, (val) => {
  try {
    localStorage.setItem(SEARCH_INCLUDE_STORAGE_KEY, val || '');
  } catch {
    // Ignore storage quota errors
  }
});
watch(searchExcludePattern, (val) => {
  try {
    localStorage.setItem(SEARCH_EXCLUDE_STORAGE_KEY, val || '');
  } catch {
    // Ignore storage quota errors
  }
});
const searchError = ref('');
const searchStats = ref<{
  totalMatches: number;
  fileCount: number;
  scannedFiles: number;
  truncated: boolean;
  elapsedMs: number;
} | null>(null);
const collapsedSearchFiles = ref<Set<string>>(new Set());
const groupedSearchResults = computed(() => groupSearchMatchesByFile(searchContentResults.value));
let searchRequestSeq = 0;
let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;

const activeEditorTheme = ref(globalTheme.value === 'dark' ? 'vs-dark' : 'vs-light');
const editors = { left: null as any, right: null as any };

let isNavigatingCursorHistory = false;
let isPreviewingUsage = false;

// --- Palette state ---
const showFilePalette = ref(false);
const paletteQuery = ref('');
const paletteResults = ref<string[]>([]);
const paletteSelectedIndex = ref(0);
const paletteInput = ref<HTMLInputElement | null>(null);

// --- Function Palette state ---
const showFunctionPalette = ref(false);
const functionPaletteQuery = ref('');
const functionPaletteResults = ref<FunctionSymbolItem[]>([]);
const functionPaletteSelectedIndex = ref(0);
const functionPaletteInput = ref<HTMLInputElement | null>(null);
const allCurrentFileFunctions = ref<FunctionSymbolItem[]>([]);

// --- Function Usages Palette state & handlers ---
const showUsagesPalette = ref(false);
const usagesPaletteQuery = ref('');
const usagesPaletteResults = ref<FunctionUsageItem[]>([]);
const usagesPaletteSelectedIndex = ref(0);
const usagesPaletteInput = ref<HTMLInputElement | null>(null);
const allCurrentUsages = ref<FunctionUsageItem[]>([]);
const currentUsageFunctionName = ref('');
let preUsagesCursorPos: { pane: 'left' | 'right'; line: number; column: number } | null = null;

const editorToast = ref<{ message: string; type: string } | null>(null);
let editorToastTimer: any = null;
const showEditorToast = (message: string, type: 'info' | 'success' | 'warn' | 'error' = 'info') => {
  editorToast.value = { message, type };
  if (editorToastTimer) clearTimeout(editorToastTimer);
  editorToastTimer = setTimeout(() => {
    editorToast.value = null;
  }, 2500);
};

const isRefreshingExplorer = ref(false);
const handleRefreshExplorer = async () => {
  if (isRefreshingExplorer.value) return;
  isRefreshingExplorer.value = true;
  const spinPromise = new Promise((resolve) => setTimeout(resolve, 450));
  let reloadedCount = 0;
  let skippedCount = 0;

  try {
    await Promise.resolve(refreshTree());

    const openFileTabs = tabs.value.filter((t) => Boolean(t.path) && !t.isDiff);
    for (const tab of openFileTabs) {
      if (!tab.path) continue;
      try {
        let diskContent = '';
        let diskEncoding = tab.encoding || 'UTF-8';
        try {
          const res = await readFileWithEncoding(tab.path);
          diskContent = res.content;
          diskEncoding = res.encoding || 'UTF-8';
        } catch {
          diskContent = await readFile(tab.path);
        }

        if (tab.isModified && tab.content !== diskContent) {
          const confirmReload = await ask(
            `File "${tab.name}" has unsaved changes.\n\nReload from disk and discard your unsaved changes?`,
            {
              title: 'Unsaved Changes',
              kind: 'warning',
              okLabel: 'Reload',
              cancelLabel: 'Keep Local'
            }
          );
          if (!confirmReload) {
            skippedCount++;
            continue;
          }
        }

        tab.content = diskContent;
        tab.encoding = diskEncoding;
        tab.isModified = false;
        reloadedCount++;
      } catch (err) {
        console.warn(`[Editor] Failed to reload ${tab.path}:`, err);
      }
    }

    await spinPromise;

    if (reloadedCount > 0 && skippedCount > 0) {
      showEditorToast(`Reloaded ${reloadedCount} file(s), kept ${skippedCount} unsaved`, 'info');
    } else if (reloadedCount > 0) {
      showEditorToast(`Refreshed & reloaded ${reloadedCount} file(s) from disk`, 'success');
    } else if (skippedCount > 0) {
      showEditorToast(`Kept ${skippedCount} unsaved file(s)`, 'info');
    } else {
      showEditorToast(
        projectRoot.value ? 'Refreshed Explorer' : 'Nothing to refresh',
        projectRoot.value ? 'success' : 'info'
      );
    }
  } finally {
    isRefreshingExplorer.value = false;
  }
};

const highlightLineBriefly = (editor: any, lineNumber: number) => {
  try {
    const model = editor?.getModel();
    if (!model) return;
    const range = new monaco.Range(lineNumber, 1, lineNumber, 1);
    const oldDecs = model.deltaDecorations([], [
      { range, options: { isWholeLine: true, className: 'custom-jump-highlight' } }
    ]);
    setTimeout(() => {
      try { model.deltaDecorations(oldDecs, []); } catch (_) {}
    }, 1200);
  } catch (err) {
    console.warn('highlightLineBriefly failed:', err);
  }
};

watch(showUsagesPalette, (val) => {
  if (val) {
    nextTick(() => {
      if (usagesPaletteInput.value) {
        usagesPaletteInput.value.focus();
        usagesPaletteInput.value.select();
      }
    });
  }
});

watch(usagesPaletteQuery, (query) => {
  const q = query.trim().toLowerCase();
  if (!q) {
    usagesPaletteResults.value = allCurrentUsages.value;
  } else {
    usagesPaletteResults.value = allCurrentUsages.value.filter(u => 
      u.preview.toLowerCase().includes(q) || String(u.line).includes(q)
    );
  }
  usagesPaletteSelectedIndex.value = 0;
});

const usagesPaletteResultsRef = ref<HTMLElement | null>(null);

watch(usagesPaletteSelectedIndex, () => {
  nextTick(() => {
    const container = usagesPaletteResultsRef.value;
    if (!container) return;
    const activeEl = container.querySelector('.palette-item.active') as HTMLElement;
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  });
});

const handleUsagesPaletteKeyDown = (e: KeyboardEvent) => {
  const result = getFunctionUsagesModalAction(e);
  if (result.action !== 'none') {
    e.preventDefault();
    e.stopPropagation();
    if (result.action === 'next') {
      if (usagesPaletteResults.value.length > 0) {
        usagesPaletteSelectedIndex.value = cycleUsageIndex(usagesPaletteSelectedIndex.value, usagesPaletteResults.value.length, 'next');
      }
    } else if (result.action === 'prev') {
      if (usagesPaletteResults.value.length > 0) {
        usagesPaletteSelectedIndex.value = cycleUsageIndex(usagesPaletteSelectedIndex.value, usagesPaletteResults.value.length, 'prev');
      }
    } else if (result.action === 'confirm') {
      const selected = usagesPaletteResults.value[usagesPaletteSelectedIndex.value];
      if (selected) confirmUsage(selected);
    } else if (result.action === 'close') {
      closeUsagesPalette();
    }
  }
};

const confirmUsage = (u: FunctionUsageItem) => {
  showUsagesPalette.value = false;
  const editor = editors[focusedPane.value] || editors.left;
  if (!editor || !u) return;
  if (preUsagesCursorPos) {
    recordCursorPosition(preUsagesCursorPos.pane, preUsagesCursorPos.line, preUsagesCursorPos.column);
    preUsagesCursorPos = null;
  }
  editor.setPosition({ lineNumber: u.line, column: u.column });
  editor.revealPositionInCenter({ lineNumber: u.line, column: u.column }, monaco.editor.ScrollType.Immediate);
  editor.focus();
  highlightLineBriefly(editor, u.line);
  showEditorToast(`Jumped to usage of "${u.name}" at Line ${u.line}`, 'success');
};

const closeUsagesPalette = () => {
  showUsagesPalette.value = false;
  const editor = editors[focusedPane.value] || editors.left;
  if (editor && preUsagesCursorPos) {
    editor.setPosition({ lineNumber: preUsagesCursorPos.line, column: preUsagesCursorPos.column });
    editor.revealPositionInCenter({ lineNumber: preUsagesCursorPos.line, column: preUsagesCursorPos.column }, monaco.editor.ScrollType.Immediate);
    editor.focus();
  }
  preUsagesCursorPos = null;
};

const handleJumpFunctionOrUsages = (): boolean => {
  // If usages palette is already open, advance selection in palette
  if (showUsagesPalette.value && usagesPaletteResults.value.length > 0) {
    usagesPaletteSelectedIndex.value = cycleUsageIndex(usagesPaletteSelectedIndex.value, usagesPaletteResults.value.length, 'next');
    return true;
  }

  try {
    const editor = editors[focusedPane.value] || editors.left;
    if (!editor) return false;
    const model = editor.getModel();
    if (!model) return false;
    const pos = editor.getPosition();
    if (!pos) return false;

    const content = model.getValue();
    const cursorLine = pos.lineNumber;
    const activeTab = focusedPane.value === 'left' ? activeTabLeft.value : (activeTabRight.value || activeTabLeft.value);
    const lang = activeTab?.language || '';

    const { fn, isAtDefinition, isInsideBody } = getCurrentFunctionAtCursor(content, cursorLine, lang);

    // Case 2.1: Inside function body -> jump to function definition line
    if (isInsideBody && fn) {
      recordCursorPosition(focusedPane.value, pos.lineNumber, pos.column);
      editor.setPosition({ lineNumber: fn.line, column: fn.column });
      editor.revealPositionInCenter({ lineNumber: fn.line, column: fn.column }, monaco.editor.ScrollType.Immediate);
      editor.focus();
      highlightLineBriefly(editor, fn.line);
      showEditorToast(`Jumped to function "${fn.name}"`, 'success');
      return true;
    }

    // Case 2.2: On function definition line -> jump to usage or open usages palette
    if (isAtDefinition && fn) {
      const usages = findFunctionUsages(content, fn.name, fn.line);
      if (usages.length === 0) {
        showEditorToast(`No other usages found for "${fn.name}" in this file`, 'info');
        return true;
      }
      if (usages.length === 1) {
        recordCursorPosition(focusedPane.value, pos.lineNumber, pos.column);
        const target = usages[0];
        editor.setPosition({ lineNumber: target.line, column: target.column });
        editor.revealPositionInCenter({ lineNumber: target.line, column: target.column }, monaco.editor.ScrollType.Immediate);
        editor.focus();
        highlightLineBriefly(editor, target.line);
        showEditorToast(`Jumped to usage of "${fn.name}"`, 'success');
        return true;
      }

      // Multiple usages -> open Usages Palette
      preUsagesCursorPos = {
        pane: focusedPane.value,
        line: pos.lineNumber,
        column: pos.column
      };
      currentUsageFunctionName.value = fn.name;
      allCurrentUsages.value = usages;
      usagesPaletteQuery.value = '';
      usagesPaletteResults.value = usages;
      usagesPaletteSelectedIndex.value = 0;
      showUsagesPalette.value = true;
      return true;
    }

    return false;
  } catch (err) {
    console.error('Error handling jump function or usages:', err);
    return false;
  }
};

const openFunctionPalette = () => {
  const activeTab = focusedPane.value === 'left' ? activeTabLeft.value : (activeTabRight.value || activeTabLeft.value);
  const currentContent = activeTab?.content || '';
  allCurrentFileFunctions.value = extractFunctionsFromContent(currentContent, activeTab?.language);
  functionPaletteQuery.value = '';
  functionPaletteResults.value = allCurrentFileFunctions.value;
  functionPaletteSelectedIndex.value = 0;
  showFunctionPalette.value = true;
};

watch(showFunctionPalette, (val) => {
  if (val) {
    nextTick(() => {
      if (functionPaletteInput.value) {
        functionPaletteInput.value.focus();
        functionPaletteInput.value.select();
      }
    });
  }
});

watch(functionPaletteQuery, (query) => {
  const q = query.trim().toLowerCase();
  if (!q) {
    functionPaletteResults.value = allCurrentFileFunctions.value;
  } else {
    functionPaletteResults.value = allCurrentFileFunctions.value.filter(fn => 
      fn.name.toLowerCase().includes(q) || fn.preview.toLowerCase().includes(q)
    );
  }
  functionPaletteSelectedIndex.value = 0;
});

const handleFunctionPaletteKeyDown = (e: KeyboardEvent) => {
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    if (functionPaletteResults.value.length > 0) {
      functionPaletteSelectedIndex.value = (functionPaletteSelectedIndex.value + 1) % functionPaletteResults.value.length;
    }
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    if (functionPaletteResults.value.length > 0) {
      functionPaletteSelectedIndex.value = (functionPaletteSelectedIndex.value - 1 + functionPaletteResults.value.length) % functionPaletteResults.value.length;
    }
  } else if (e.key === 'Enter') {
    e.preventDefault();
    if (functionPaletteResults.value[functionPaletteSelectedIndex.value]) {
      jumpToFunction(functionPaletteResults.value[functionPaletteSelectedIndex.value]);
    }
  } else if (e.key === 'Escape') {
    e.preventDefault();
    showFunctionPalette.value = false;
  }
};

const jumpToFunction = (fn: FunctionSymbolItem) => {
  showFunctionPalette.value = false;
  const editor = editors[focusedPane.value] || editors.left;
  if (editor) {
    editor.setPosition({ lineNumber: fn.line, column: fn.column });
    editor.revealPositionInCenter({ lineNumber: fn.line, column: fn.column }, monaco.editor.ScrollType.Smooth);
    editor.focus();
  }
};



const searchFiles = async (
    query: string,
    includeRaw: string = searchIncludePattern.value,
    excludeRaw: string = searchExcludePattern.value
) => {
    const includePatterns = parseIncludePatterns(includeRaw);
    const excludePatterns = parseExcludePatterns(excludeRaw);
    let results: string[] = [];
    if (gitTabRepoPath.value && query.trim()) {
        const repoResults = await searchRepoFiles(query);
        results = repoResults.filter((relPath) => {
            const fullPath = projectRootPath.value ? `${projectRootPath.value}/${relPath}` : relPath;
            if (excludePatterns.length > 0 && isPathExcluded(relPath, excludePatterns, fullPath)) {
                return false;
            }
            if (includePatterns.length > 0 && !isPathIncluded(relPath, includePatterns, fullPath)) {
                return false;
            }
            return true;
        });
    }
    
    if (results.length === 0 && projectRoot.value) {
        const q = query.toLowerCase().replace(/\\/g, '/');
        const all: string[] = [];
        const traverse = (node: any) => {
            if (all.length >= 100) return;
            if (hiddenExplorerPaths.value.includes(node.path)) return;
            const relPath = node.path.length > projectRootPath.value.length
                ? node.path.substring(projectRootPath.value.length + 1).replace(/\\/g, '/')
                : '';
            if (relPath && excludePatterns.length > 0 && isPathExcluded(relPath, excludePatterns, node.path)) {
                return;
            }
            if (!node.is_dir) {
                if (includePatterns.length > 0 && !isPathIncluded(relPath, includePatterns, node.path)) {
                    return;
                }
                if (!q || relPath.toLowerCase().includes(q) || node.name.toLowerCase().includes(q)) {
                    all.push(relPath);
                }
            } else if (node.children) {
                node.children.forEach(traverse);
            }
        };
        traverse(projectRoot.value);
        results = all;
    }
    return results;
};

watch(showFilePalette, async (val) => {
    if (val) {
        paletteResults.value = await searchFiles(
            paletteQuery.value,
            searchIncludePattern.value,
            searchExcludePattern.value
        );
        paletteSelectedIndex.value = 0;
        nextTick(() => {
            if (paletteInput.value) {
                paletteInput.value.focus();
                paletteInput.value.select();
            }
        });
    }
});

watch([paletteQuery, searchIncludePattern, searchExcludePattern], async ([val, incl, excl]) => {
    if (!showFilePalette.value) return;
    paletteResults.value = await searchFiles(val, incl, excl);
    paletteSelectedIndex.value = 0;
});

// Watch for editor settings changes (indentation, etc.)
watch(() => editorSettings.value, (newSettings) => {
    Object.values(editors).forEach(editor => {
        if (editor) {
            editor.updateOptions({
                tabSize: newSettings.indentSize,
                insertSpaces: newSettings.insertSpaces,
                renderWhitespace: newSettings.renderWhitespace ? 'all' : 'selection'
            });
        }
    });
}, { deep: true });



const isHiddenGroupExpanded = ref(false);

const visibleChildren = computed(() => {
  if (!projectRoot.value || !projectRoot.value.children) return [];
  return projectRoot.value.children.filter(child => !hiddenExplorerPaths.value.includes(child.path));
});

const hiddenNodes = computed(() => {
  if (!projectRoot.value) return [];
  const list: any[] = [];
  const findHidden = (node: any) => {
    if (hiddenExplorerPaths.value.includes(node.path)) {
      list.push(node);
      return; // Stop recursion for hidden items
    }
    if (node.children) {
      node.children.forEach(findHidden);
    }
  };
  if (projectRoot.value.children) {
    projectRoot.value.children.forEach(findHidden);
  }
  return list;
});

const handleUnhide = (path: string) => {
  hiddenExplorerPaths.value = hiddenExplorerPaths.value.filter(p => p !== path);
};


// --- Computed ----------------------------------------------------------------
const currentBranchName = computed(() => gitBranches.value.find(b => b.isCurrent)?.name || '');

const editorOptions = computed(() => ({
    tabSize: editorSettings.value.indentSize,
    insertSpaces: editorSettings.value.insertSpaces,
    detectIndentation: true,
    autoIndent: 'keep' as const,
    formatOnPaste: false,
    formatOnType: false,
    renderWhitespace: editorSettings.value.renderWhitespace !== false ? ('all' as const) : ('selection' as const),
    guides: {
      indentation: true,
      highlightActiveIndentation: true
    },
    automaticLayout: true,
    scrollBeyondLastLine: false,
    fontSize: 13,
    fontFamily: "'JetBrains Mono', 'Fira Code', 'Consolas', monospace",
    minimap: { enabled: true }
}));


// --- Methods -----------------------------------------------------------------
const normalizeFolderPath = (p: string) =>
  (p || '').trim().replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();

const openProject = async () => {
  const selected = await open({ directory: true, multiple: false, title: 'Open Project' });
  if (selected && typeof selected === 'string') {
    projectRootPath.value = selected;
    showExplorer.value = true;
    try {
      const toplevel = await invoke<string>('git_execute', {
        args: ['rev-parse', '--show-toplevel'],
        cwd: selected
      });
      // Only enable git if the selected folder itself is a git repository root
      if (toplevel && normalizeFolderPath(toplevel) === normalizeFolderPath(selected)) {
        gitTabRepoPath.value = selected;
      } else {
        gitTabRepoPath.value = '';
        gitBranches.value = [];
      }
    } catch (_) {
      gitTabRepoPath.value = '';
      gitBranches.value = [];
    }
    setupEditorTheme();
  }
};

const openFile = async () => {
  const selected = await open({ multiple: true, filters: [{ name: 'All Files', extensions: ['*'] }] });
  if (!selected) return;
  const paths = Array.isArray(selected) ? selected : [selected];
  for (const p of paths) await openFileByPath(p);
};

const setupEditorTheme = async () => {
    monaco.editor.defineTheme('vinx-dark', {
        base: 'vs-dark',
        inherit: true,
        colors: {},
        rules: buildEditorThemeRules('dark', editorSettings.value?.colors)
    });
    monaco.editor.defineTheme('vinx-light', {
        base: 'vs',
        inherit: true,
        colors: {},
        rules: buildEditorThemeRules('light', editorSettings.value?.colors)
    });
    activeEditorTheme.value = globalTheme.value === 'dark' ? 'vinx-dark' : 'vinx-light';
    monaco.editor.setTheme(activeEditorTheme.value);
};

const formatRemoveTabs = (editor: any) => {
    if (!editor) return;
    const model = editor.getModel();
    if (!model) return;
    
    const selection = editor.getSelection();
    if (selection && !selection.isEmpty()) {
        const text = model.getValueInRange(selection);
        const newText = text.replace(/\t/g, '');
        editor.executeEdits('format-tabs', [{range: selection, text: newText, forceMoveMarkers: true}]);
    } else {
        const text = model.getValue();
        const newText = text.replace(/\t/g, '');
        const fullRange = model.getFullModelRange();
        editor.executeEdits('format-tabs', [{range: fullRange, text: newText, forceMoveMarkers: true}]);
    }
};

const handleFormat = (pane: 'left' | 'right') => {
    if (editors[pane]) {
        formatRemoveTabs(editors[pane]);
    }
};

// --- Footer Cursor, Encoding & Excel / Markdown Modes ---
const cursorPosition = ref<{ line: number; column: number }>({ line: 1, column: 1 });
const showEncodingModal = ref(false);
const selectedEncoding = ref<string>('UTF-8');

const currentFocusedTab = computed<Tab | undefined>(() => {
  if (focusedPane.value === 'right' && showSplit.value && activeTabRight.value) {
    return activeTabRight.value;
  }
  return activeTabLeft.value;
});

const getTabByPane = (pane: 'left' | 'right'): Tab | undefined => {
  return pane === 'left' ? activeTabLeft.value : activeTabRight.value;
};

const openEncodingModal = () => {
  const tab = currentFocusedTab.value;
  if (!tab) return;
  selectedEncoding.value = tab.encoding || 'UTF-8';
  showEncodingModal.value = true;
};

const convertTabEncoding = async () => {
  const tab = currentFocusedTab.value;
  if (!tab) {
    showEncodingModal.value = false;
    return;
  }

  const targetEncoding = selectedEncoding.value || 'UTF-8';
  tab.encoding = targetEncoding;
  showEncodingModal.value = false;

  if (tab.path && !tab.isDiff) {
    try {
      await writeFileWithEncoding(tab.path, tab.content, targetEncoding);
      tab.isModified = false;
      showEditorToast(`Converted & saved as ${targetEncoding}`, 'success');
    } catch (err) {
      console.error('[EditorTab] Encoding conversion save failed:', err);
      showEditorToast(`Failed to save as ${targetEncoding}`, 'error');
    }
  } else {
    showEditorToast(`Encoding converted to ${targetEncoding}`, 'success');
  }
};

watch(triggerCloseModals, () => {
  showEncodingModal.value = false;
  closeExcelContextMenu();
});

const selectedExcelCols = ref<Record<'left' | 'right', Set<number>>>({
  left: new Set<number>(),
  right: new Set<number>()
});
const selectedExcelRows = ref<Record<'left' | 'right', Set<number>>>({
  left: new Set<number>(),
  right: new Set<number>()
});
const lastSelectedExcelCol: Record<'left' | 'right', number | null> = {
  left: null,
  right: null
};
const lastSelectedExcelRow: Record<'left' | 'right', number | null> = {
  left: null,
  right: null
};
const isDraggingExcelCols: Record<'left' | 'right', boolean> = {
  left: false,
  right: false
};
const selectedExcelRange = ref<
  Record<
    'left' | 'right',
    { startRow: number; startCol: number; endRow: number; endCol: number } | null
  >
>({
  left: null,
  right: null
});
const isDraggingExcelCells: Record<'left' | 'right', boolean> = {
  left: false,
  right: false
};
const excelContextMenu = ref<{
  show: boolean;
  x: number;
  y: number;
  pane: 'left' | 'right';
  type: 'row' | 'col';
  index: number;
}>({
  show: false,
  x: 0,
  y: 0,
  pane: 'left',
  type: 'row',
  index: 0
});
const excelViewRefs: Record<'left' | 'right', HTMLElement | null> = {
  left: null,
  right: null
};
let lastExcelCellUndoKey: string | null = null;
let lastExcelCellUndoAt = 0;

const closeExcelContextMenu = () => {
  if (excelContextMenu.value.show) {
    excelContextMenu.value.show = false;
  }
};

const handleExcelGlobalMouseUp = () => {
  isDraggingExcelCols.left = false;
  isDraggingExcelCols.right = false;
  isDraggingExcelCells.left = false;
  isDraggingExcelCells.right = false;
};

watch(triggerCloseModals, () => {
  showEncodingModal.value = false;
  closeExcelContextMenu();
});

const pushExcelUndoSnapshot = (tab: Tab, snapshotContent?: string) => {
  const snap = snapshotContent !== undefined ? snapshotContent : tab.content;
  if (!tab.excelUndoStack) tab.excelUndoStack = [];
  if (tab.excelUndoStack[tab.excelUndoStack.length - 1] !== snap) {
    tab.excelUndoStack.push(snap);
    if (tab.excelUndoStack.length > 100) tab.excelUndoStack.shift();
  }
  tab.excelRedoStack = [];
};

const undoExcelEdit = (pane: 'left' | 'right') => {
  const tab = getTabByPane(pane);
  if (!tab || !tab.excelUndoStack || tab.excelUndoStack.length === 0) return;
  const prev = tab.excelUndoStack.pop()!;
  if (!tab.excelRedoStack) tab.excelRedoStack = [];
  tab.excelRedoStack.push(tab.content);
  tab.content = prev;
  tab.isModified = true;
  lastExcelCellUndoKey = null;
  showEditorToast('Undo', 'info');
};

const redoExcelEdit = (pane: 'left' | 'right') => {
  const tab = getTabByPane(pane);
  if (!tab || !tab.excelRedoStack || tab.excelRedoStack.length === 0) return;
  const next = tab.excelRedoStack.pop()!;
  if (!tab.excelUndoStack) tab.excelUndoStack = [];
  tab.excelUndoStack.push(tab.content);
  tab.content = next;
  tab.isModified = true;
  lastExcelCellUndoKey = null;
  showEditorToast('Redo', 'info');
};

const selectExcelColumn = (pane: 'left' | 'right', colIdx: number, e: MouseEvent) => {
  selectedExcelRows.value[pane] = new Set<number>();
  selectedExcelRange.value[pane] = null;

  const next = new Set(selectedExcelCols.value[pane]);
  if (e.shiftKey) {
    const anchor = lastSelectedExcelCol[pane] !== null ? lastSelectedExcelCol[pane]! : 0;
    const start = Math.min(anchor, colIdx);
    const end = Math.max(anchor, colIdx);
    if (!e.ctrlKey && !e.metaKey) next.clear();
    for (let c = start; c <= end; c++) next.add(c);
  } else if (e.ctrlKey || e.metaKey) {
    if (next.has(colIdx)) next.delete(colIdx);
    else next.add(colIdx);
    lastSelectedExcelCol[pane] = colIdx;
  } else {
    next.clear();
    next.add(colIdx);
    lastSelectedExcelCol[pane] = colIdx;
  }
  selectedExcelCols.value[pane] = next;
  nextTick(() => excelViewRefs[pane]?.focus());
};

const onExcelColMouseDown = (pane: 'left' | 'right', colIdx: number, e: MouseEvent) => {
  if (e.button !== 0) return;
  closeExcelContextMenu();
  selectExcelColumn(pane, colIdx, e);
  if (!e.shiftKey && !e.ctrlKey && !e.metaKey) {
    isDraggingExcelCols[pane] = true;
  }
};

const onExcelColMouseEnter = (pane: 'left' | 'right', colIdx: number) => {
  if (!isDraggingExcelCols[pane] || lastSelectedExcelCol[pane] === null) return;
  const anchor = lastSelectedExcelCol[pane]!;
  const start = Math.min(anchor, colIdx);
  const end = Math.max(anchor, colIdx);
  const next = new Set<number>();
  for (let c = start; c <= end; c++) next.add(c);
  selectedExcelCols.value[pane] = next;
};

const selectExcelRow = (pane: 'left' | 'right', rowIdx: number, e: MouseEvent) => {
  selectedExcelCols.value[pane] = new Set<number>();
  selectedExcelRange.value[pane] = null;

  const next = new Set(selectedExcelRows.value[pane]);
  if (e.shiftKey) {
    const anchor = lastSelectedExcelRow[pane] !== null ? lastSelectedExcelRow[pane]! : 0;
    const start = Math.min(anchor, rowIdx);
    const end = Math.max(anchor, rowIdx);
    if (!e.ctrlKey && !e.metaKey) next.clear();
    for (let r = start; r <= end; r++) next.add(r);
  } else if (e.ctrlKey || e.metaKey) {
    if (next.has(rowIdx)) next.delete(rowIdx);
    else next.add(rowIdx);
    lastSelectedExcelRow[pane] = rowIdx;
  } else {
    next.clear();
    next.add(rowIdx);
    lastSelectedExcelRow[pane] = rowIdx;
  }
  selectedExcelRows.value[pane] = next;
  nextTick(() => excelViewRefs[pane]?.focus());
};

const onExcelCellMouseDown = (
  pane: 'left' | 'right',
  rowIdx: number,
  colIdx: number,
  e: MouseEvent
) => {
  closeExcelContextMenu();
  if (e.button !== 0) return;

  selectedExcelCols.value[pane] = new Set<number>();
  selectedExcelRows.value[pane] = new Set<number>();
  lastSelectedExcelCol[pane] = colIdx;
  lastSelectedExcelRow[pane] = rowIdx;

  const existing = selectedExcelRange.value[pane];
  if (e.shiftKey && existing) {
    e.preventDefault();
    selectedExcelRange.value[pane] = {
      startRow: existing.startRow,
      startCol: existing.startCol,
      endRow: rowIdx,
      endCol: colIdx
    };
    window.getSelection()?.removeAllRanges();
    nextTick(() => excelViewRefs[pane]?.focus());
    return;
  }

  isDraggingExcelCells[pane] = true;
  selectedExcelRange.value[pane] = {
    startRow: rowIdx,
    startCol: colIdx,
    endRow: rowIdx,
    endCol: colIdx
  };
  if (!isEditingExcelCell(pane, rowIdx, colIdx)) {
    nextTick(() => excelViewRefs[pane]?.focus());
  }
};

const onExcelCellMouseEnter = (pane: 'left' | 'right', rowIdx: number, colIdx: number) => {
  if (!isDraggingExcelCells[pane]) return;
  const cur = selectedExcelRange.value[pane];
  if (!cur) return;
  selectedExcelRange.value[pane] = {
    ...cur,
    endRow: rowIdx,
    endCol: colIdx
  };
  if (rowIdx !== cur.startRow || colIdx !== cur.startCol) {
    window.getSelection()?.removeAllRanges();
    if (document.activeElement instanceof HTMLInputElement) {
      document.activeElement.blur();
    }
    excelViewRefs[pane]?.focus();
  }
};

const hasMultiCellRange = (pane: 'left' | 'right'): boolean => {
  const r = selectedExcelRange.value[pane];
  return Boolean(r && (r.startRow !== r.endRow || r.startCol !== r.endCol));
};

const getSelectedRangeSummary = (pane: 'left' | 'right'): string => {
  const r = selectedExcelRange.value[pane];
  if (!r || (r.startRow === r.endRow && r.startCol === r.endCol)) return '';
  const rowCount = Math.abs(r.endRow - r.startRow) + 1;
  const colCount = Math.abs(r.endCol - r.startCol) + 1;
  return `${rowCount}x${colCount}`;
};

const getFocusedExcelCellAddress = (pane: 'left' | 'right'): string => {
  const r = selectedExcelRange.value[pane];
  if (!r) return '';
  return `${getExcelColumnLabel(r.startCol)}${r.startRow + 1}`;
};

const isExcelActiveCell = (pane: 'left' | 'right', rowIdx: number, colIdx: number): boolean => {
  const r = selectedExcelRange.value[pane];
  return Boolean(r && r.startRow === rowIdx && r.startCol === colIdx);
};

const isExcelColFocused = (pane: 'left' | 'right', colIdx: number): boolean => {
  const r = selectedExcelRange.value[pane];
  if (!r) return false;
  const cMin = Math.min(r.startCol, r.endCol);
  const cMax = Math.max(r.startCol, r.endCol);
  return colIdx >= cMin && colIdx <= cMax;
};

const isExcelRowFocused = (pane: 'left' | 'right', rowIdx: number): boolean => {
  const r = selectedExcelRange.value[pane];
  if (!r) return false;
  const rMin = Math.min(r.startRow, r.endRow);
  const rMax = Math.max(r.startRow, r.endRow);
  return rowIdx >= rMin && rowIdx <= rMax;
};

const isExcelCrosshairCell = (pane: 'left' | 'right', rowIdx: number, colIdx: number): boolean => {
  const r = selectedExcelRange.value[pane];
  if (!r || r.startRow !== r.endRow || r.startCol !== r.endCol) return false;
  if (r.startRow === rowIdx && r.startCol === colIdx) return false;
  return rowIdx === r.startRow || colIdx === r.startCol;
};

const isExcelCellInSelection = (
  pane: 'left' | 'right',
  rowIdx: number,
  colIdx: number
): boolean => {
  if (selectedExcelCols.value[pane].has(colIdx)) return true;
  if (selectedExcelRows.value[pane].has(rowIdx)) return true;
  const r = selectedExcelRange.value[pane];
  if (!r || (r.startRow === r.endRow && r.startCol === r.endCol)) return false;
  const rMin = Math.min(r.startRow, r.endRow);
  const rMax = Math.max(r.startRow, r.endRow);
  const cMin = Math.min(r.startCol, r.endCol);
  const cMax = Math.max(r.startCol, r.endCol);
  return rowIdx >= rMin && rowIdx <= rMax && colIdx >= cMin && colIdx <= cMax;
};

const clearExcelSelections = (pane: 'left' | 'right') => {
  selectedExcelCols.value[pane] = new Set<number>();
  selectedExcelRows.value[pane] = new Set<number>();
  selectedExcelRange.value[pane] = null;
};

const openExcelIndexContextMenu = (
  e: MouseEvent,
  pane: 'left' | 'right',
  type: 'row' | 'col',
  index: number
) => {
  e.preventDefault();
  e.stopPropagation();

  if (type === 'row') {
    if (!selectedExcelRows.value[pane].has(index)) {
      selectedExcelRows.value[pane] = new Set<number>([index]);
      lastSelectedExcelRow[pane] = index;
    }
    selectedExcelCols.value[pane] = new Set<number>();
    selectedExcelRange.value[pane] = null;
  } else {
    if (!selectedExcelCols.value[pane].has(index)) {
      selectedExcelCols.value[pane] = new Set<number>([index]);
      lastSelectedExcelCol[pane] = index;
    }
    selectedExcelRows.value[pane] = new Set<number>();
    selectedExcelRange.value[pane] = null;
  }

  excelContextMenu.value = {
    show: true,
    x: e.clientX,
    y: e.clientY,
    pane,
    type,
    index
  };
};

const deleteExcelContextTarget = () => {
  const ctx = excelContextMenu.value;
  if (!ctx.show) return;
  const tab = getTabByPane(ctx.pane);
  closeExcelContextMenu();
  if (!tab) return;

  const parsed = parseDelimitedGrid(tab.content);
  if (parsed.rows.length === 0) return;

  pushExcelUndoSnapshot(tab);
  let nextRows: string[][];
  let toastLabel = '';

  if (ctx.type === 'row') {
    const indices =
      selectedExcelRows.value[ctx.pane].size > 0
        ? Array.from(selectedExcelRows.value[ctx.pane])
        : [ctx.index];
    nextRows = deleteGridRows(parsed.rows, indices);
    toastLabel = indices.length === 1 ? `Deleted row ${indices[0] + 1}` : `Deleted ${indices.length} rows`;
  } else {
    const indices =
      selectedExcelCols.value[ctx.pane].size > 0
        ? Array.from(selectedExcelCols.value[ctx.pane])
        : [ctx.index];
    nextRows = deleteGridColumns(parsed.rows, indices);
    toastLabel =
      indices.length === 1
        ? `Deleted column ${getExcelColumnLabel(indices[0])}`
        : `Deleted ${indices.length} columns`;
  }

  tab.content = gridToDelimitedText(nextRows, parsed.delimiter === ',' ? ',' : '\t');
  tab.isModified = true;
  clearExcelSelections(ctx.pane);
  showEditorToast(toastLabel, 'info');
};

const copySelectedExcelColumns = async (pane: 'left' | 'right') => {
  const tab = getTabByPane(pane);
  const cols = selectedExcelCols.value[pane];
  if (!tab || cols.size === 0) return;
  const { rows } = parseDelimitedGrid(tab.content);
  const tsv = extractColumnsAsTsv(rows, Array.from(cols));
  if (!tsv) return;
  const ok = await copyToClipboard(tsv);
  if (ok) {
    const label =
      cols.size === 1
        ? `column ${getExcelColumnLabel(Array.from(cols)[0])}`
        : `${cols.size} columns`;
    showEditorToast(`Copied ${label} for Excel`, 'success');
  }
};

const copySelectedExcelRows = async (pane: 'left' | 'right') => {
  const tab = getTabByPane(pane);
  const rowSet = selectedExcelRows.value[pane];
  if (!tab || rowSet.size === 0) return;
  const { rows } = parseDelimitedGrid(tab.content);
  const sorted = Array.from(rowSet).sort((a, b) => a - b);
  const picked = sorted.map((r) => rows[r]).filter(Boolean);
  if (picked.length === 0) return;
  const ok = await copyToClipboard(gridToDelimitedText(picked, '\t'));
  if (ok) {
    showEditorToast(
      `Copied ${picked.length === 1 ? `row ${sorted[0] + 1}` : `${picked.length} rows`} for Excel`,
      'success'
    );
  }
};

const copySelectedExcelRange = async (pane: 'left' | 'right') => {
  const tab = getTabByPane(pane);
  const range = selectedExcelRange.value[pane];
  if (!tab || !range) return;
  const { rows } = parseDelimitedGrid(tab.content);
  const tsv = extractCellRangeAsTsv(rows, range.startRow, range.startCol, range.endRow, range.endCol);
  if (!tsv) return;
  const ok = await copyToClipboard(tsv);
  if (ok) {
    showEditorToast(`Copied ${getSelectedRangeSummary(pane)} cells for Excel`, 'success');
  }
};

const clearSelectedExcelRangeCells = (pane: 'left' | 'right') => {
  const tab = getTabByPane(pane);
  const range = selectedExcelRange.value[pane];
  if (!tab || !range) return;
  const parsed = parseDelimitedGrid(tab.content);
  if (parsed.rows.length === 0) return;
  pushExcelUndoSnapshot(tab);
  const rows = parsed.rows.map((r) => [...r]);
  const rMin = Math.max(0, Math.min(range.startRow, range.endRow));
  const rMax = Math.min(rows.length - 1, Math.max(range.startRow, range.endRow));
  const cMin = Math.max(0, Math.min(range.startCol, range.endCol));
  const cMax = Math.min((rows[0]?.length || 1) - 1, Math.max(range.startCol, range.endCol));
  for (let r = rMin; r <= rMax; r++) {
    for (let c = cMin; c <= cMax; c++) {
      rows[r][c] = '';
    }
  }
  tab.content = gridToDelimitedText(rows, parsed.delimiter === ',' ? ',' : '\t');
  tab.isModified = true;
  showEditorToast('Cleared selected cells', 'info');
};

const handleExcelKeyDown = (e: KeyboardEvent, pane: 'left' | 'right') => {
  const isMod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();

  if (isMod && !e.altKey && !e.shiftKey && key === 'z') {
    e.preventDefault();
    e.stopPropagation();
    undoExcelEdit(pane);
    return;
  }

  if (isMod && !e.altKey && (key === 'y' || (e.shiftKey && key === 'z'))) {
    e.preventDefault();
    e.stopPropagation();
    redoExcelEdit(pane);
    return;
  }

  if (isMod && !e.altKey && !e.shiftKey && key === 'c') {
    const target = e.target;
    if (
      target instanceof HTMLInputElement &&
      target.selectionStart !== null &&
      target.selectionEnd !== null &&
      target.selectionStart !== target.selectionEnd
    ) {
      return;
    }

    if (selectedExcelCols.value[pane].size > 0) {
      e.preventDefault();
      e.stopPropagation();
      void copySelectedExcelColumns(pane);
      return;
    }
    if (selectedExcelRows.value[pane].size > 0) {
      e.preventDefault();
      e.stopPropagation();
      void copySelectedExcelRows(pane);
      return;
    }
    if (selectedExcelRange.value[pane]) {
      e.preventDefault();
      e.stopPropagation();
      void copySelectedExcelRange(pane);
      return;
    }
  }

  if (!(e.target instanceof HTMLInputElement)) {
    const range = selectedExcelRange.value[pane];
    const grid = pane === 'left' ? excelGridLeft.value : excelGridRight.value;
    const maxRow = grid.length - 1;
    const maxCol = (grid[0]?.length || 0) - 1;

    if ((e.key === 'Delete' || e.key === 'Backspace') && range) {
      e.preventDefault();
      e.stopPropagation();
      clearSelectedExcelRangeCells(pane);
      return;
    }

    if ((e.key === 'Enter' || e.key === 'F2') && range && maxRow >= 0 && maxCol >= 0) {
      e.preventDefault();
      e.stopPropagation();
      const val = grid[range.startRow]?.[range.startCol] ?? '';
      startExcelCellEdit(pane, range.startRow, range.startCol, val);
      return;
    }

    if (
      range &&
      maxRow >= 0 &&
      maxCol >= 0 &&
      (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Tab')
    ) {
      e.preventDefault();
      e.stopPropagation();
      const baseRow = e.shiftKey ? range.endRow : range.startRow;
      const baseCol = e.shiftKey ? range.endCol : range.startCol;
      let nextRow = baseRow;
      let nextCol = baseCol;
      if (e.key === 'ArrowUp') nextRow = Math.max(0, baseRow - 1);
      else if (e.key === 'ArrowDown') nextRow = Math.min(maxRow, baseRow + 1);
      else if (e.key === 'ArrowLeft') nextCol = Math.max(0, baseCol - 1);
      else if (e.key === 'ArrowRight' || e.key === 'Tab') nextCol = Math.min(maxCol, baseCol + 1);

      selectedExcelCols.value[pane] = new Set<number>();
      selectedExcelRows.value[pane] = new Set<number>();
      if (e.shiftKey && e.key !== 'Tab') {
        selectedExcelRange.value[pane] = {
          startRow: range.startRow,
          startCol: range.startCol,
          endRow: nextRow,
          endCol: nextCol,
        };
      } else {
        selectedExcelRange.value[pane] = {
          startRow: nextRow,
          startCol: nextCol,
          endRow: nextRow,
          endCol: nextCol,
        };
      }
      return;
    }
  }

  if (e.key === 'Escape') {
    clearExcelSelections(pane);
    closeExcelContextMenu();
  }
};

const excelGridCache = new WeakMap<Tab, { content: string; rows: string[][]; delimiter: string }>();

const getParsedExcelGrid = (tab?: Tab): { rows: string[][]; delimiter: string } => {
  if (!tab || !tab.content || !tab.content.trim()) {
    return { rows: [], delimiter: '\t' };
  }
  const cached = excelGridCache.get(tab);
  if (cached && cached.content === tab.content) {
    return { rows: cached.rows, delimiter: cached.delimiter };
  }
  const parsed = parseDelimitedGrid(tab.content);
  excelGridCache.set(tab, {
    content: tab.content,
    rows: parsed.rows,
    delimiter: parsed.delimiter,
  });
  return parsed;
};

const getExcelGrid = (tab?: Tab): string[][] => {
  return getParsedExcelGrid(tab).rows;
};

const excelGridLeft = computed<string[][]>(() => {
  const tab = activeTabLeft.value;
  if (!tab || !tab.isExcelMode) return [];
  return getExcelGrid(tab);
});

const excelGridRight = computed<string[][]>(() => {
  const tab = activeTabRight.value;
  if (!tab || !tab.isExcelMode) return [];
  return getExcelGrid(tab);
});

const excelScrollTop = ref<{ left: number; right: number }>({ left: 0, right: 0 });
const excelViewportHeight = ref<{ left: number; right: number }>({ left: 600, right: 600 });
const excelScrollRaf: { left: number; right: number } = { left: 0, right: 0 };

const handleExcelScroll = (pane: 'left' | 'right', e: Event) => {
  const el = e.target as HTMLElement | null;
  if (!el) return;
  if (excelScrollRaf[pane]) return;
  excelScrollRaf[pane] = requestAnimationFrame(() => {
    excelScrollRaf[pane] = 0;
    excelScrollTop.value[pane] = el.scrollTop;
    if (el.clientHeight > 0) {
      excelViewportHeight.value[pane] = el.clientHeight;
    }
  });
};

const excelVirtualLeft = computed(() =>
  computeVirtualRowWindow(
    excelGridLeft.value.length,
    excelScrollTop.value.left,
    excelViewportHeight.value.left,
    EXCEL_DEFAULT_ROW_HEIGHT,
    EXCEL_DEFAULT_OVERSCAN
  )
);

const excelVirtualRight = computed(() =>
  computeVirtualRowWindow(
    excelGridRight.value.length,
    excelScrollTop.value.right,
    excelViewportHeight.value.right,
    EXCEL_DEFAULT_ROW_HEIGHT,
    EXCEL_DEFAULT_OVERSCAN
  )
);

const excelVisibleRowsLeft = computed(() => {
  const rows = excelGridLeft.value;
  const { startRow, endRow } = excelVirtualLeft.value;
  return rows.slice(startRow, endRow).map((row, idx) => ({ row, rIdx: startRow + idx }));
});

const excelVisibleRowsRight = computed(() => {
  const rows = excelGridRight.value;
  const { startRow, endRow } = excelVirtualRight.value;
  return rows.slice(startRow, endRow).map((row, idx) => ({ row, rIdx: startRow + idx }));
});

const editingExcelCell = ref<{
  left: { row: number; col: number } | null;
  right: { row: number; col: number } | null;
}>({ left: null, right: null });
const editingExcelDraft = ref<{ left: string; right: string }>({ left: '', right: '' });

const isEditingExcelCell = (pane: 'left' | 'right', rIdx: number, cIdx: number) => {
  const cur = editingExcelCell.value[pane];
  return Boolean(cur && cur.row === rIdx && cur.col === cIdx);
};

const startExcelCellEdit = (pane: 'left' | 'right', rIdx: number, cIdx: number, currentValue: string) => {
  editingExcelCell.value[pane] = { row: rIdx, col: cIdx };
  editingExcelDraft.value[pane] = currentValue ?? '';
  nextTick(() => {
    const host = excelViewRefs[pane];
    const input = host?.querySelector('.excel-cell-input') as HTMLInputElement | null;
    if (input) {
      input.focus();
      input.select();
    }
  });
};

const commitExcelCellEdit = (pane: 'left' | 'right') => {
  const cur = editingExcelCell.value[pane];
  if (!cur) return;
  const grid = pane === 'left' ? excelGridLeft.value : excelGridRight.value;
  const prevVal = grid[cur.row]?.[cur.col] ?? '';
  const nextVal = editingExcelDraft.value[pane];
  editingExcelCell.value[pane] = null;
  if (nextVal !== prevVal) {
    updateExcelCell(pane, cur.row, cur.col, nextVal);
  }
};

const cancelExcelCellEdit = (pane: 'left' | 'right') => {
  editingExcelCell.value[pane] = null;
  nextTick(() => excelViewRefs[pane]?.focus());
};

const toggleExcelMode = (pane: 'left' | 'right') => {
  const tab = getTabByPane(pane);
  if (!tab || tab.isDiff) return;
  tab.isExcelMode = !tab.isExcelMode;
  selectedExcelCols.value[pane] = new Set<number>();
  lastSelectedExcelCol[pane] = null;
  editingExcelCell.value[pane] = null;
  excelScrollTop.value[pane] = 0;
  if (tab.isExcelMode) {
    nextTick(() => excelViewRefs[pane]?.focus());
    showEditorToast('Excel mode enabled (double-click cell to edit, Ctrl+V to paste)', 'info');
  } else {
    showEditorToast('Returned to text editor', 'info');
  }
};

const updateExcelCell = (pane: 'left' | 'right', rowIdx: number, colIdx: number, value: string) => {
  const tab = getTabByPane(pane);
  if (!tab) return;
  const now = Date.now();
  const cellKey = `${tab.id}:${rowIdx}:${colIdx}`;
  if (lastExcelCellUndoKey !== cellKey || now - lastExcelCellUndoAt > 800) {
    pushExcelUndoSnapshot(tab);
  }
  lastExcelCellUndoKey = cellKey;
  lastExcelCellUndoAt = now;

  const parsed = parseDelimitedGrid(tab.content);
  const rows = parsed.rows.length > 0 ? parsed.rows.map((r) => [...r]) : [['']];
  while (rows.length <= rowIdx) {
    rows.push(new Array(rows[0]?.length || 1).fill(''));
  }
  const colCount = Math.max(rows[0]?.length || 1, colIdx + 1);
  for (const r of rows) {
    while (r.length < colCount) r.push('');
  }
  rows[rowIdx][colIdx] = value;
  tab.content = gridToDelimitedText(rows, parsed.delimiter === ',' ? ',' : '\t');
  tab.isModified = true;
};

const applyPastedExcelText = (
  tab: Tab,
  pastedText: string,
  startRow: number = 0,
  startCol: number = 0,
  mergeAtCell: boolean = false
) => {
  const { rows: pastedRows } = parseDelimitedGrid(pastedText);
  if (pastedRows.length === 0) return;

  pushExcelUndoSnapshot(tab);
  lastExcelCellUndoKey = null;

  const existing = parseDelimitedGrid(tab.content);
  if (!mergeAtCell || existing.rows.length === 0) {
    tab.content = gridToDelimitedText(pastedRows, '\t');
    tab.isModified = true;
    return;
  }

  const targetRows = existing.rows.map((r) => [...r]);
  const neededRows = startRow + pastedRows.length;
  const neededCols = Math.max(
    targetRows[0]?.length || 0,
    startCol + (pastedRows[0]?.length || 0)
  );

  while (targetRows.length < neededRows) {
    targetRows.push(new Array(neededCols).fill(''));
  }
  for (const r of targetRows) {
    while (r.length < neededCols) r.push('');
  }

  for (let r = 0; r < pastedRows.length; r++) {
    for (let c = 0; c < pastedRows[r].length; c++) {
      targetRows[startRow + r][startCol + c] = pastedRows[r][c];
    }
  }

  tab.content = gridToDelimitedText(targetRows, '\t');
  tab.isModified = true;
};

const largePasteState = ref<{
  visible: boolean;
  percent: number;
  processedLabel: string;
  totalLabel: string;
  modeLabel: string;
}>({
  visible: false,
  percent: 0,
  processedLabel: '0 chars',
  totalLabel: '0 chars',
  modeLabel: 'Text Editor'
});
let largePasteCancelRequested = false;

const cancelLargePaste = () => {
  largePasteCancelRequested = true;
};

const runLargePasteWithModal = async (
  rawText: string,
  modeLabel: string,
  onCommit: (finalText: string) => void
) => {
  largePasteCancelRequested = false;
  largePasteState.value = {
    visible: true,
    percent: 0,
    processedLabel: '0 chars',
    totalLabel: formatPasteSize(rawText.length),
    modeLabel
  };

  try {
    const result = await runChunkedPaste({
      text: rawText,
      onProgress: (info) => {
        largePasteState.value.percent = info.percent;
        largePasteState.value.processedLabel = formatPasteSize(info.processedChars);
      },
      isCancelled: () => largePasteCancelRequested
    });

    if (result.cancelled) {
      showEditorToast('Paste cancelled', 'warn');
      return;
    }

    onCommit(result.text);
    showEditorToast(`Pasted ${formatPasteSize(result.text.length)} successfully`, 'success');
  } finally {
    largePasteState.value.visible = false;
  }
};

const handleMonacoPasteCapture = (e: ClipboardEvent, pane: 'left' | 'right') => {
  const targetEl = e.target as HTMLElement | null;
  // Do not intercept paste inside Monaco's Find/Replace or Rename input boxes
  if (targetEl?.closest('.find-widget, .rename-box, .quick-input-widget')) return;

  const pasted = e.clipboardData?.getData('text/plain');
  if (!pasted) return;

  const tab = getTabByPane(pane);
  if (!tab || tab.isDiff || tab.isExcelMode) return;

  const editor = editors[pane];
  const model = editor?.getModel?.();
  const selection = editor?.getSelection?.();

  e.preventDefault();
  e.stopPropagation();

  // Normal paste: insert verbatim via executeEdits so tabs and spaces stay 100% identical to source
  if (pasted.length < LARGE_PASTE_THRESHOLD) {
    if (editor && model && selection) {
      editor.pushUndoStop();
      editor.executeEdits('exact-paste', [
        {
          range: selection,
          text: pasted,
          forceMoveMarkers: true
        }
      ]);
      editor.pushUndoStop();
      tab.isModified = true;
    } else {
      tab.content = (tab.content || '') + pasted;
      tab.isModified = true;
    }
    return;
  }

  void runLargePasteWithModal(pasted, 'Text Editor', (finalText) => {
    if (editor && model && selection) {
      const startOffset = model.getOffsetAt(selection.getStartPosition());
      const endOffset = model.getOffsetAt(selection.getEndPosition());
      const currentValue = model.getValue();
      const nextValue =
        currentValue.slice(0, startOffset) + finalText + currentValue.slice(endOffset);
      tab.content = nextValue;
      tab.isModified = true;
      nextTick(() => {
        const endPos = model.getPositionAt(startOffset + finalText.length);
        editor.setPosition(endPos);
        editor.revealPositionInCenterIfOutsideViewport(endPos);
      });
    } else {
      tab.content = (tab.content || '') + finalText;
      tab.isModified = true;
    }
  });
};

const handleExcelPaste = (
  e: ClipboardEvent,
  pane: 'left' | 'right',
  startRow: number = 0,
  startCol: number = 0,
  isCellInput: boolean = false
) => {
  const tab = getTabByPane(pane);
  if (!tab) return;
  const pasted = e.clipboardData?.getData('text/plain') || '';
  if (!pasted) return;

  const isMultiCell = pasted.includes('\t') || /\r?\n/.test(pasted.replace(/\r?\n$/, ''));
  if (isCellInput && !isMultiCell && pasted.length < LARGE_PASTE_THRESHOLD) {
    // Allow normal single-cell text paste
    return;
  }

  e.preventDefault();
  e.stopPropagation();

  if (pasted.length >= LARGE_PASTE_THRESHOLD) {
    void runLargePasteWithModal(pasted, 'Excel Table', (finalText) => {
      applyPastedExcelText(tab, finalText, startRow, startCol, isCellInput);
    });
    return;
  }

  applyPastedExcelText(tab, pasted, startRow, startCol, isCellInput);
  showEditorToast('Pasted Excel table data', 'success');
};

const pasteClipboardToExcel = async (pane: 'left' | 'right') => {
  const tab = getTabByPane(pane);
  if (!tab) return;
  const text = await readFromClipboard();
  if (!text || !text.trim()) {
    showEditorToast('Clipboard is empty', 'warn');
    return;
  }

  if (text.length >= LARGE_PASTE_THRESHOLD) {
    await runLargePasteWithModal(text, 'Excel Table', (finalText) => {
      applyPastedExcelText(tab, finalText, 0, 0, false);
    });
    return;
  }

  applyPastedExcelText(tab, text, 0, 0, false);
  showEditorToast('Pasted Excel data from clipboard', 'success');
};

const addExcelRow = (pane: 'left' | 'right') => {
  const tab = getTabByPane(pane);
  if (!tab) return;
  pushExcelUndoSnapshot(tab);
  const parsed = parseDelimitedGrid(tab.content);
  const colCount = parsed.rows[0]?.length || 3;
  const rows = [...parsed.rows.map((r) => [...r]), new Array(colCount).fill('')];
  tab.content = gridToDelimitedText(rows, parsed.delimiter === ',' ? ',' : '\t');
  tab.isModified = true;
};

const addExcelCol = (pane: 'left' | 'right') => {
  const tab = getTabByPane(pane);
  if (!tab) return;
  pushExcelUndoSnapshot(tab);
  const parsed = parseDelimitedGrid(tab.content);
  const rows = parsed.rows.length > 0 ? parsed.rows.map((r) => [...r, '']) : [['', '', '']];
  tab.content = gridToDelimitedText(rows, parsed.delimiter === ',' ? ',' : '\t');
  tab.isModified = true;
};

const createDefaultExcelTable = (pane: 'left' | 'right') => {
  const tab = getTabByPane(pane);
  if (!tab) return;
  pushExcelUndoSnapshot(tab);
  tab.content = gridToDelimitedText(
    [
      ['Column A', 'Column B', 'Column C'],
      ['', '', ''],
      ['', '', '']
    ],
    '\t'
  );
  tab.isModified = true;
};

const copyExcelAsTsv = async (pane: 'left' | 'right') => {
  const tab = getTabByPane(pane);
  if (!tab || !tab.content.trim()) return;
  const { rows } = parseDelimitedGrid(tab.content);
  const ok = await copyToClipboard(gridToDelimitedText(rows, '\t'));
  if (ok) {
    showEditorToast('Copied table for Excel (TSV)', 'success');
  }
};

const handleConvertToMarkdown = (pane: 'left' | 'right') => {
  const tab = getTabByPane(pane);
  if (!tab || tab.isDiff) return;

  if (tab.preMarkdownSnapshot) {
    const snap = tab.preMarkdownSnapshot;
    tab.content = snap.content;
    tab.language = snap.language;
    tab.isExcelMode = false;
    tab.isModified = snap.isModified;
    tab.preMarkdownSnapshot = undefined;
    editingExcelCell.value[pane] = null;
    clearExcelSelections(pane);

    nextTick(() => {
      editors[pane]?.layout();
    });
    showEditorToast('Returned to base text view', 'info');
    return;
  }

  if (!tab.content.trim()) {
    showEditorToast('Nothing to convert to Markdown', 'warn');
    return;
  }

  const md = convertContentToMarkdown({
    text: tab.content,
    isExcelMode: Boolean(tab.isExcelMode),
    fileName: tab.name,
    language: tab.language
  });

  tab.preMarkdownSnapshot = {
    content: tab.content,
    language: tab.language,
    isExcelMode: Boolean(tab.isExcelMode),
    isModified: Boolean(tab.isModified)
  };
  tab.isExcelMode = false;
  tab.content = md;
  tab.language = 'markdown';
  tab.isModified = true;

  showEditorToast('Converted to Markdown (.md) - click MD again to revert', 'success');
};




const handleMoveToTranslate = (editor: any) => {
  const model = editor.getModel();
  const selection = editor.getSelection();
  if (!model) return;

  let text = '';
  if (selection && !selection.isEmpty()) {
    text = model.getValueInRange(selection);
  } else {
    text = model.getValue();
  }

  translateInput.value = text;
  requestNavigateTab.value = 'Translate';
};

const recordCursorPosition = (pane: 'left' | 'right', line: number, column: number) => {
  if (isNavigatingCursorHistory) return;
  const tabId = pane === 'left' ? activeTabIdLeft.value : activeTabIdRight.value;
  if (!tabId) return;
  const current = cursorHistory.value[cursorHistoryIndex.value];
  if (current && current.tabId === tabId && current.line === line && current.column === column) return;

  if (cursorHistoryIndex.value < cursorHistory.value.length - 1) {
    cursorHistory.value = cursorHistory.value.slice(0, cursorHistoryIndex.value + 1);
  }
  cursorHistory.value.push({ tabId, line, column });
  if (cursorHistory.value.length > 100) cursorHistory.value.shift();
  cursorHistoryIndex.value = cursorHistory.value.length - 1;
};

const handleEditorMount = (editor: any, pane: 'left' | 'right') => {
  editors[pane] = editor;
  setupCtrlClick(editor);
  const initialModel = editor.getModel?.();
  if (initialModel && initialModel.getValueLength() > 0) {
    initialModel.detectIndentation(editorSettings.value.insertSpaces, editorSettings.value.indentSize);
  }
  editor.onDidFocusEditorText(() => { focusedPane.value = pane; });
  
  editor.onMouseDown((e: any) => {
    if (e.event?.leftButton && e.target?.position) {
      recordCursorPosition(pane, e.target.position.lineNumber, e.target.position.column);
    }
  });

  editor.onDidChangeCursorPosition((e: any) => {
    cursorPosition.value = { line: e.position.lineNumber, column: e.position.column };
    if (isNavigatingCursorHistory || isPreviewingUsage) return;
    const tabId = pane === 'left' ? activeTabIdLeft.value : activeTabIdRight.value;
    const newPos = { tabId, line: e.position.lineNumber, column: e.position.column };
    const current = cursorHistory.value[cursorHistoryIndex.value];
    if (current && current.tabId === newPos.tabId && current.line === newPos.line) return;
    if (cursorHistoryIndex.value < cursorHistory.value.length - 1) cursorHistory.value = cursorHistory.value.slice(0, cursorHistoryIndex.value + 1);
    cursorHistory.value.push(newPos);
    if (cursorHistory.value.length > 100) cursorHistory.value.shift();
    cursorHistoryIndex.value = cursorHistory.value.length - 1;
  });

  editor.onDidChangeModelContent(() => {
    if (!editor.hasTextFocus()) return; // Ignore programmatic changes like tab switching

    const curTab = pane === 'left' ? activeTabLeft.value : activeTabRight.value;
    if (curTab) {
      curTab.isModified = true;
      if (curTab.isTemp) {
        curTab.isTemp = false;
      }
    }
  });

  editor.onDidScrollChange((e: any) => {
    if (!syncScroll.value) return;
    const other = editors[pane === 'left' ? 'right' : 'left'];
    if (other) { other.setScrollTop(e.scrollTop); other.setScrollLeft(e.scrollLeft); }
  });

  editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => handleSave());
  
  editor.addAction({
    id: 'move-to-translate',
    label: 'Move to Translate',
    contextMenuGroupId: 'navigation',
    contextMenuOrder: 1.5,
    run: function (ed: any) {
      handleMoveToTranslate(ed);
    }
  });

};

const handleSave = async () => {
  const success = await saveCurrentFile();
  if (success) triggerGitRefresh.value++;
};

const jumpToHistory = (pos: any) => {
  if (!pos) return;
  isNavigatingCursorHistory = true;
  const isRight = tabsRight.value.some(t => t.id === pos.tabId);
  const targetPane = isRight ? 'right' : 'left';
  if (targetPane === 'left' && activeTabIdLeft.value !== pos.tabId) {
    activeTabIdLeft.value = pos.tabId;
  } else if (targetPane === 'right' && activeTabIdRight.value !== pos.tabId) {
    activeTabIdRight.value = pos.tabId;
  }
  focusedPane.value = targetPane;

  nextTick(() => {
    const editor = editors[targetPane];
    if (editor) {
      editor.setPosition({ lineNumber: pos.line, column: pos.column });
      editor.revealPositionInCenter({ lineNumber: pos.line, column: pos.column }, monaco.editor.ScrollType.Immediate);
      editor.focus();
      highlightLineBriefly(editor, pos.line);
    }
    setTimeout(() => { isNavigatingCursorHistory = false; }, 100);
  });
};

const handleEditorMouseDown = (e: MouseEvent) => {
  // Prevent browser default back/forward navigation in WebView2 when clicking mouse buttons 3/4
  if (e.button === 3 || e.button === 4) {
    if (editorSettings.value?.mouseNavHistory ?? true) {
      e.preventDefault();
    }
  }
};

const handleEditorMouseUp = (e: MouseEvent) => {
  if (editorSettings.value?.mouseNavHistory === false) return;
  if (!isTabActive()) return;

  if (e.button === 3) {
    // Mouse button 4 / 5 (Browser Back) -> Navigate back in cursor position history
    e.preventDefault();
    e.stopPropagation();
    handleNavBack();
  } else if (e.button === 4) {
    // Mouse button 5 / 6 (Browser Forward) -> Navigate forward in cursor position history
    e.preventDefault();
    e.stopPropagation();
    handleNavForward();
  }
};

const handleTabDoubleClick = (tab: Tab) => {
  tab.isTemp = false;
  const isUntitled = !tab.path || /^unitl?e/i.test(tab.name) || tab.name.toLowerCase().includes('untitled');
  if (isUntitled) {
    showExplorer.value = false;
  }
};

const setupCtrlClick = (editor: any) => {
  editor.onMouseDown(async (e: any) => {
    if (!e.event.ctrlKey) return;
    const model = editor.getModel();
    const pos = e.target.position;
    if (!model || !pos) return;
    const line = model.getLineContent(pos.lineNumber);
    const m = /(?:from\s+['"]|require\s*\(\s*['"]|import\s*['"])([^'"]+)['"]/.exec(line);
    if (m) {
      resolveAndOpenPath(m[1]);
      return;
    }

    // Java import statement: import com.example.service.UserService;
    const javaImportMatch = /^\s*import\s+(?:static\s+)?([\w.]+)\s*;/.exec(line);
    if (javaImportMatch && projectRootPath.value) {
      const fullClassName = javaImportMatch[1];
      const simpleName = fullClassName.split('.').pop() || '';
      if (simpleName) {
        const matches = await searchFiles(simpleName + '.java');
        if (matches.length > 0) {
          const fullPath = matches[0].includes(':') || matches[0].startsWith('/') 
            ? matches[0] 
            : projectRootPath.value + '/' + matches[0];
          await openFileByPath(fullPath);
          return;
        }
      }
    }
  });
};

const resolveAndOpenPath = async (rawPath: string) => {
  try {
    await openFileByPath(rawPath);
  } catch (_) {
    const cur = tabs.value.find(t => t.id === currentActiveId.value);
    const base = cur?.path ? cur.path.replace(/[/\\][^/\\]+$/, '') : projectRootPath.value;
    if (!base) return;
    const exts = rawPath.includes('.') ? [rawPath] : [rawPath, rawPath+'.ts', rawPath+'.tsx', rawPath+'.js', rawPath+'.jsx', rawPath+'.vue'];
    const sep = base.includes('/') ? '/' : '\\';
    for (const t of exts) {
      const parts = [...base.split(/[/\\]/), ...t.split(/[/\\]/)];
      const norm: string[] = [];
      for (const p of parts) { if (p === '..') norm.pop(); else if (p && p !== '.') norm.push(p); }
      const res = norm.join(sep);
      try {
        await openFileByPath(res);
        return;
      } catch (_) {}
    }
  }
};

// --- Navigation: Jump into the definition of the function call nearest to cursor ---
const handleNavIntoFunction = (): boolean => {
  try {
    const editor = editors[focusedPane.value] || editors.left;
    if (!editor) return false;
    const model = editor.getModel();
    if (!model) return false;
    const pos = editor.getPosition();
    if (!pos) return false;

    const lineText = model.getLineContent(pos.lineNumber);
    const calls = findFunctionCallsOnLine(lineText, pos.column);
    if (calls.length === 0) {
      return false; // Allow standard word movement if not on a function call
    }

    const curTab = focusedPane.value === 'left' ? activeTabLeft.value : (activeTabRight.value || activeTabLeft.value);
    const lang = curTab?.language || '';
    const content = model.getValue();

    for (const call of calls) {
      const def = findFunctionDefinition(content, call.name, lang);
      if (def && def.line !== pos.lineNumber) {
        recordCursorPosition(focusedPane.value, pos.lineNumber, pos.column);
        editor.setPosition({ lineNumber: def.line, column: def.column });
        editor.revealPositionInCenter({ lineNumber: def.line, column: def.column }, monaco.editor.ScrollType.Immediate);
        editor.focus();
        highlightLineBriefly(editor, def.line);
        showEditorToast(`Jumped into "${def.name}"`, 'success');
        return true;
      }
    }

    // Do NOT block cursor movement if no external definition exists in this file
    return false;
  } catch (err) {
    console.error('Error in nav_into_function:', err);
    return false;
  }
};

// --- Navigation: Go back in cursor history ---
const handleNavBack = (): boolean => {
  let idx = cursorHistoryIndex.value - 1;
  while (idx >= 0 && (cursorHistory.value[idx]?.tabId?.startsWith('compare') ?? false)) {
    idx--;
  }
  if (idx >= 0) {
    cursorHistoryIndex.value = idx;
    jumpToHistory(cursorHistory.value[idx]);
    return true;
  }
  return false;
};

const handleNavForward = (): boolean => {
  let idx = cursorHistoryIndex.value + 1;
  while (idx < cursorHistory.value.length && (cursorHistory.value[idx]?.tabId?.startsWith('compare') ?? false)) {
    idx++;
  }
  if (idx < cursorHistory.value.length) {
    cursorHistoryIndex.value = idx;
    jumpToHistory(cursorHistory.value[idx]);
    return true;
  }
  return false;
};

// --- Handlers ---
const handleKeyDown = (e: KeyboardEvent) => {
  if (!isTabActive()) return;

  // 1. If Usages Palette is open, handle navigation keys safely
  if (showUsagesPalette.value) {
    const actionResult = getFunctionUsagesModalAction(e);
    if (actionResult.action !== 'none') {
      e.preventDefault();
      e.stopPropagation();
      if (actionResult.action === 'next') {
        if (usagesPaletteResults.value.length > 0) {
          usagesPaletteSelectedIndex.value = cycleUsageIndex(usagesPaletteSelectedIndex.value, usagesPaletteResults.value.length, 'next');
        }
      } else if (actionResult.action === 'prev') {
        if (usagesPaletteResults.value.length > 0) {
          usagesPaletteSelectedIndex.value = cycleUsageIndex(usagesPaletteSelectedIndex.value, usagesPaletteResults.value.length, 'prev');
        }
      } else if (actionResult.action === 'confirm') {
        const selected = usagesPaletteResults.value[usagesPaletteSelectedIndex.value];
        if (selected) confirmUsage(selected);
      } else if (actionResult.action === 'close') {
        closeUsagesPalette();
      }
      return;
    }
    // Allow query typing into the palette filter input
    return;
  }

  const shortcuts = globalShortcuts.value;

  // Ctrl+Up / Ctrl+Left -> Navigate Up (jump to function definition or usages)
  if (
    matchShortcut(e, shortcuts.jump_function || 'ctrl+arrowup') ||
    matchShortcut(e, 'ctrl+up') ||
    matchShortcut(e, 'ctrl+arrowleft') ||
    matchShortcut(e, 'ctrl+left')
  ) {
    const handled = handleJumpFunctionOrUsages();
    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
    return;
  }

  // Ctrl+Down -> Navigate Back (go back to previous cursor position)
  if (
    matchShortcut(e, shortcuts.nav_back || 'ctrl+arrowdown') ||
    matchShortcut(e, 'ctrl+down')
  ) {
    const handled = handleNavBack();
    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
    return;
  }

  // Ctrl+Right -> Navigate Into Function (jump into function call definition)
  if (matchShortcut(e, shortcuts.nav_into_function || 'ctrl+arrowright') || matchShortcut(e, 'ctrl+right')) {
    const handled = handleNavIntoFunction();
    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
    return;
  }

  // Ctrl+P opens Function Palette
  if (matchShortcut(e, 'ctrl+p')) {
    e.preventDefault();
    e.stopPropagation();
    openFunctionPalette();
    return;
  }

  // Ctrl+O triggers open file dialog
  if (matchShortcut(e, 'ctrl+o') || matchShortcut(e, shortcuts.open_file || 'ctrl+o')) {
    e.preventDefault();
    e.stopPropagation();
    openFile();
    return;
  }

  // Ctrl+C copies selected file(s) in Explorer to Windows clipboard
  if (
    (e.ctrlKey || e.metaKey) &&
    !e.altKey &&
    !e.shiftKey &&
    e.key.toLowerCase() === 'c' &&
    activeSidebar.value === 'explorer' &&
    selectedExplorerPaths.value.size > 0
  ) {
    const activeEl = document.activeElement as HTMLElement | null;
    const isEditingText =
      activeEl instanceof HTMLInputElement ||
      activeEl instanceof HTMLTextAreaElement ||
      Boolean(activeEl?.closest('.monaco-editor')) ||
      Boolean(activeEl?.closest('.excel-mode-view'));
    const hasDomSelection = Boolean(window.getSelection()?.toString());
    if (!isEditingText && !hasDomSelection) {
      e.preventDefault();
      e.stopPropagation();
      void copyExplorerFiles(Array.from(selectedExplorerPaths.value));
      return;
    }
  }

  // F5 refreshes explorer tree (same as clicking Refresh button)
  if (e.key === 'F5' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
    e.preventDefault();
    e.stopPropagation();
    void handleRefreshExplorer();
    return;
  }

  // Ctrl+Shift+R or Ctrl+Shift+P opens File Search palette
  if (matchShortcut(e, 'ctrl+shift+p') || matchShortcut(e, 'ctrl+shift+r')) {
    e.preventDefault();
    e.stopPropagation();
    showFilePalette.value = true;
    return;
  }


  if (matchShortcut(e, shortcuts.save_file || 'ctrl+s')) {
    e.preventDefault();
    e.stopPropagation();
    handleSave();
    return;
  }

  if (matchShortcut(e, shortcuts.close_tab || 'ctrl+w')) {
    e.preventDefault();
    e.stopPropagation();
    if (currentActiveId.value) {
      removeTab(currentActiveId.value);
    }
    return;
  }

  if (matchShortcut(e, shortcuts.close_all_tabs || 'ctrl+shift+w')) {
    e.preventDefault();
    e.stopPropagation();
    closeAllTabs();
    return;
  }

  if (matchShortcut(e, shortcuts.new_tab || 'ctrl+n')) {
    e.preventDefault();
    e.stopPropagation();
    addTab(undefined, undefined, undefined, undefined, focusedPane.value);
    return;
  }


  if (matchShortcut(e, shortcuts.format_code || 'ctrl+alt+f')) {
    e.preventDefault();
    e.stopPropagation();
    if (focusedPane.value && editors[focusedPane.value]) {
        formatRemoveTabs(editors[focusedPane.value]);
    }
    return;
  }

  if (matchShortcut(e, shortcuts.comment_code || 'ctrl+shift+/')) {
    e.preventDefault();
    e.stopPropagation();
    if (focusedPane.value && editors[focusedPane.value]) {
        editors[focusedPane.value].trigger('keyboard', 'editor.action.commentLine', null);
    }
    return;
  }

  if (matchShortcut(e, shortcuts.move_to_translate || 'ctrl+t')) {
    e.preventDefault();
    e.stopPropagation();
    if (focusedPane.value && editors[focusedPane.value]) {
        handleMoveToTranslate(editors[focusedPane.value]);
    }
    return;
  }


  // Global Search (Ctrl+Shift+F or Ctrl+H)
  if (matchShortcut(e, shortcuts.global_search || 'ctrl+shift+f') || matchShortcut(e, 'ctrl+h')) {
    e.preventDefault();
    e.stopPropagation();
    activeSidebar.value = 'search';
    showExplorer.value = true;
    nextTick(() => {
        document.getElementById('global-search-input')?.focus();
    });
    return;
  }


  if (e.ctrlKey || e.metaKey) {
    if (e.shiftKey && e.key.toLowerCase() === 'e') { 
      e.preventDefault(); 
      e.stopPropagation();
      activeSidebar.value = 'explorer'; 
      showExplorer.value = true; 
    }
  }
};

const clearGlobalSearch = () => {
    if (searchDebounceTimer) {
        clearTimeout(searchDebounceTimer);
        searchDebounceTimer = null;
    }
    searchRequestSeq++;
    searchContentQuery.value = '';
    searchContentResults.value = [];
    searchStats.value = null;
    searchError.value = '';
    collapsedSearchFiles.value = new Set();
    isSearchingContent.value = false;
};

const toggleSearchFileCollapse = (filePath: string) => {
    const next = new Set(collapsedSearchFiles.value);
    if (next.has(filePath)) {
        next.delete(filePath);
    } else {
        next.add(filePath);
    }
    collapsedSearchFiles.value = next;
};

const performGlobalSearch = async () => {
    if (searchDebounceTimer) {
        clearTimeout(searchDebounceTimer);
        searchDebounceTimer = null;
    }

    const query = searchContentQuery.value.trim();
    const root = normalizeSearchRoot(projectRootPath.value, gitTabRepoPath.value);

    if (!query) {
        searchRequestSeq++;
        searchContentResults.value = [];
        searchStats.value = null;
        searchError.value = '';
        isSearchingContent.value = false;
        return;
    }

    if (!root) {
        searchContentResults.value = [];
        searchStats.value = null;
        searchError.value = 'Open a project folder in Explorer before searching.';
        isSearchingContent.value = false;
        return;
    }

    const reqId = ++searchRequestSeq;
    isSearchingContent.value = true;
    searchError.value = '';

    try {
        const res = await invoke<SearchInFilesResponse>('search_in_files', {
            request: {
                rootPath: root,
                query,
                caseSensitive: searchCaseSensitive.value,
                wholeWord: searchWholeWord.value,
                includePattern: searchIncludePattern.value.trim(),
                excludePattern: searchExcludePattern.value.trim(),
                maxResults: 500
            }
        });

        if (reqId !== searchRequestSeq) return;

        searchContentResults.value = res.matches || [];
        collapsedSearchFiles.value = new Set();
        const fileCount = new Set(searchContentResults.value.map(m => m.path)).size;
        searchStats.value = {
            totalMatches: res.totalMatches,
            fileCount,
            scannedFiles: res.scannedFiles,
            truncated: res.truncated,
            elapsedMs: res.elapsedMs
        };
    } catch (e) {
        if (reqId !== searchRequestSeq) return;
        console.error('Global search failed:', e);
        searchContentResults.value = [];
        searchStats.value = null;
        searchError.value = e instanceof Error ? e.message : String(e);
    } finally {
        if (reqId === searchRequestSeq) {
            isSearchingContent.value = false;
        }
    }
};

watch(
    [searchContentQuery, searchCaseSensitive, searchWholeWord, searchIncludePattern, searchExcludePattern],
    ([q]) => {
        if (activeSidebar.value !== 'search') return;
        if (searchDebounceTimer) {
            clearTimeout(searchDebounceTimer);
            searchDebounceTimer = null;
        }
        const trimmed = (q || '').trim();
        if (!trimmed) {
            searchRequestSeq++;
            searchContentResults.value = [];
            searchStats.value = null;
            searchError.value = '';
            isSearchingContent.value = false;
            return;
        }
        if (trimmed.length < 2) return;
        searchDebounceTimer = setTimeout(() => {
            performGlobalSearch();
        }, 250);
    }
);

const handleGlobalSearchClick = async (res: EditorSearchMatch) => {
    await openFileByPath(res.fullPath);
    await nextTick();
    const targetPane = focusedPane.value || 'left';
    const editor = editors[targetPane] || editors.left;
    if (!editor) return;

    const lineNumber = Math.max(1, res.line || 1);
    const column = Math.max(1, res.column || 1);
    const endColumn = column + Math.max(1, res.matchLength || 1);

    editor.setPosition({ lineNumber, column });
    editor.setSelection(new monaco.Range(lineNumber, column, lineNumber, endColumn));
    editor.revealPositionInCenter({ lineNumber, column }, monaco.editor.ScrollType.Smooth);
    editor.focus();
    highlightLineBriefly(editor, lineNumber);
};

const handleSidebarClick = (sidebar: 'explorer' | 'search') => {
    activeSidebar.value = sidebar;
    showExplorer.value = true;
    if (sidebar === 'search') {
        nextTick(() => {
            document.getElementById('global-search-input')?.focus();
        });
    }
};

const handlePaletteKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
        e.preventDefault();
        if (paletteResults.value.length > 0) {
            paletteSelectedIndex.value = (paletteSelectedIndex.value + 1) % paletteResults.value.length;
        }
    } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        if (paletteResults.value.length > 0) {
            paletteSelectedIndex.value = (paletteSelectedIndex.value - 1 + paletteResults.value.length) % paletteResults.value.length;
        }
    } else if (e.key === 'Enter') {
        if (paletteResults.value[paletteSelectedIndex.value]) {
            openFileByPath(projectRootPath.value + '/' + paletteResults.value[paletteSelectedIndex.value]);
            showFilePalette.value = false;
        }
    } else if (e.key === 'Escape') {
        showFilePalette.value = false;
    }
};


const showTabContextMenu = (e: MouseEvent, tab: Tab) => {
  if (tab.isDiff) return;
  activeTabContextMenu.value = { x: e.clientX, y: e.clientY, tab };
};

watch(triggerCloseModals, () => {
    activeTabContextMenu.value = null; 
});

const handleExplorerCompare = async (mode: 'branch' | 'local' | 'commit', node: any) => {
  await openFileByPath(node.path);
  const tab = tabs.value.find(t => t.path === node.path);
  if (tab) {
    handleGitCompare(mode, tab);
  }
};

const copyExplorerFiles = async (paths: string[]) => {
  const cleanPaths = (paths || []).filter(Boolean);
  if (cleanPaths.length === 0) return;
  try {
    const count = await invoke<number>('copy_files_to_clipboard', { paths: cleanPaths });
    showEditorToast(
      count === 1 ? 'Copied file to clipboard' : `Copied ${count} files to clipboard`,
      'success'
    );
  } catch (err) {
    console.error('[Explorer] Failed to copy files:', err);
    showEditorToast('Failed to copy file to clipboard', 'error');
  }
};

const handleExplorerSelect = (node: any, e: MouseEvent) => {
  if (e.shiftKey && lastSelectedPath.value) {
    // Range selection
    const allNodes: any[] = [];
    const flatten = (n: any) => {
      if (hiddenExplorerPaths.value.includes(n.path)) return;
      allNodes.push(n);
      if (n.is_dir && expandedPaths.value.has(n.path) && n.children) {
        n.children.forEach(flatten);
      }
    };
    if (projectRoot.value) flatten(projectRoot.value);

    const idx1 = allNodes.findIndex(n => n.path === lastSelectedPath.value);
    const idx2 = allNodes.findIndex(n => n.path === node.path);
    if (idx1 !== -1 && idx2 !== -1) {
      const start = Math.min(idx1, idx2);
      const end = Math.max(idx1, idx2);
      for (let i = start; i <= end; i++) {
        selectedExplorerPaths.value.add(allNodes[i].path);
      }
    }
  } else if (e.ctrlKey || e.metaKey) {
    // Multi-select toggle
    if (selectedExplorerPaths.value.has(node.path)) {
      selectedExplorerPaths.value.delete(node.path);
    } else {
      selectedExplorerPaths.value.add(node.path);
    }
    lastSelectedPath.value = node.path;
  } else {
    // Single select
    selectedExplorerPaths.value.clear();
    selectedExplorerPaths.value.add(node.path);
    lastSelectedPath.value = node.path;
  }
};

// Auto-save hidden paths to system settings
watch(hiddenExplorerPaths, () => {
    saveSettings();
}, { deep: true });

const currentActiveTabPath = computed(() => {
  return lastSelectedPath.value;
});

watch([currentActiveId, projectRoot], ([newId, newRoot]) => {
  if (!newId || !newRoot) return;
  const tab = tabs.value.find(t => t.id === newId);
  if (tab && tab.path) {
    const targetPath = tab.path.replace(/\\/g, '/').toLowerCase();
    
    const pathStack: string[] = [];
    let foundNodePath = '';
    
    const traverse = (node: any, currentStack: string[]) => {
      if (foundNodePath) return;
      const nodePathNormal = node.path.replace(/\\/g, '/').toLowerCase();
      
      if (nodePathNormal === targetPath) {
        foundNodePath = node.path;
        pathStack.push(...currentStack);
        return;
      }
      
      if (node.is_dir && node.children && targetPath.startsWith(nodePathNormal + '/')) {
        currentStack.push(node.path);
        for (const child of node.children) {
          traverse(child, currentStack);
          if (foundNodePath) return;
        }
        currentStack.pop();
      }
    };
    
    traverse(newRoot, []);
    
    if (foundNodePath) {
      let added = false;
      for (const p of pathStack) {
        if (!expandedPaths.value.has(p)) {
          expandedPaths.value.add(p);
          added = true;
        }
      }
      if (added) {
        expandedPaths.value = new Set(expandedPaths.value);
      }
      
      selectedExplorerPaths.value.clear();
      selectedExplorerPaths.value.add(foundNodePath);
      lastSelectedPath.value = foundNodePath;
    } else {
      selectedExplorerPaths.value.clear();
      selectedExplorerPaths.value.add(tab.path);
      lastSelectedPath.value = tab.path;
    }
  }
}, { immediate: true });

// Layout refresh for Monaco when UI layout changes
watch([showExplorer, showSplit, sidebarWidth], () => {
  nextTick(() => {
    editors.left?.layout();
    editors.right?.layout();
  });
});

watch(projectRootPath, () => { setupEditorTheme(); });
watch(globalTheme, (nt) => { 
    setupEditorTheme(); 
    if (activeEditorTheme.value !== 'vscode-custom') {
        activeEditorTheme.value = nt === 'dark' ? 'vinx-dark' : 'vinx-light';
    }
    monaco.editor.setTheme(activeEditorTheme.value); 
});

watch(() => editorSettings.value?.colors, () => {
    setupEditorTheme();
    monaco.editor.setTheme(activeEditorTheme.value);
}, { deep: true });

onMounted(async () => { 
    window.addEventListener('keydown', handleKeyDown, true); 
    window.addEventListener('mousedown', handleEditorMouseDown, true);
    window.addEventListener('mouseup', handleEditorMouseUp, true);
    window.addEventListener('mouseup', handleExcelGlobalMouseUp);
    window.addEventListener('click', closeExcelContextMenu); 

    // Register BOI Script language if not already registered
    if (!monaco.languages.getLanguages().some(lang => lang.id === 'boi-script')) {
        monaco.languages.register({ id: 'boi-script' });
    }

    // Register CSV language if not already registered
    if (!monaco.languages.getLanguages().some(lang => lang.id === 'csv')) {
        monaco.languages.register({ id: 'csv' });
    }
    
    // Setup Monarch tokenizer for boi-script syntax highlighting
    monaco.languages.setMonarchTokensProvider('boi-script', {
        tokenizer: {
            root: [
                // Comments
                [/\/\/.*$/, 'comment'],
                
                // Functions declaration keyword
                [/\bfunction\b/, 'keyword'],
                
                // Function calls and names
                [/\b[a-zA-Z_]\w*(?=\s*\()/, 'function'],
                
                // Variables (starting with $ or #)
                [/[$\#][a-zA-Z_]\w*/, 'variable'],
                
                // Keywords
                [/\b(if|endif|while|endwhile|return|else)\b/, 'keyword'],
                
                // Numbers
                [/\b\d+\b/, 'number'],
                
                // Strings
                [/"([^"\\]|\\.)*$/, 'string.invalid' ],
                [/"/, { token: 'string.quote', bracket: '@open', next: '@string' } ],
            ],
            string: [
                [/[^\\"]+/,  'string'],
                [/\\./,      'string.escape.invalid'],
                [/"/,        { token: 'string.quote', bracket: '@close', next: '@pop' } ]
            ],
        }
    });

    // Configure language settings for correct word selection
    monaco.languages.setLanguageConfiguration('boi-script', {
        wordPattern: /[#$a-zA-Z_]\w*/
    });

    // Register Go to Definition Provider for Ctrl+Click
    monaco.languages.registerDefinitionProvider('boi-script', {
        provideDefinition: (model, position, token) => {
            const wordInfo = model.getWordAtPosition(position);
            if (!wordInfo) return null;
            
            let word = wordInfo.word;
            
            // Fallback for when word doesn't include the prefix (e.g., cursor exactly on a letter)
            if (!word.startsWith('$') && !word.startsWith('#')) {
                const lineContent = model.getLineContent(position.lineNumber);
                if (wordInfo.startColumn > 1) {
                    const charBefore = lineContent.charAt(wordInfo.startColumn - 2);
                    if (charBefore === '$' || charBefore === '#') {
                        word = charBefore + word;
                    }
                }
            }
            
            const text = model.getValue();
            const lines = text.split('\n');
            
            let targetLine = -1;
            let targetCol = -1;
            
            // If it's a variable (starts with $ or #)
            if (word.startsWith('$') || word.startsWith('#')) {
                // Escape $ for regex
                const escapedWord = word.replace('$', '\\$').replace('#', '\\#');
                // Find first assignment or declaration, ignoring equality checks (==)
                const regex = new RegExp(`(?:int|string|float)\\s+${escapedWord}\\b|${escapedWord}\\s*=(?!=)`);
                
                // 1. Search locally upwards from the current line
                for (let i = position.lineNumber - 1; i >= 0; i--) {
                    const match = lines[i].match(regex);
                    if (match) {
                        targetLine = i + 1;
                        targetCol = match.index! + 1;
                        break;
                    }
                    // Stop if we hit the function signature (boundary of local scope)
                    if (/^\s*function\b/.test(lines[i])) {
                        break;
                    }
                }
                
                // 2. If not found locally, search globally at the top of the file
                if (targetLine === -1) {
                    for (let i = 0; i < lines.length; i++) {
                        // Stop if we hit the first function (end of global scope)
                        if (/^\s*function\b/.test(lines[i])) {
                            break;
                        }
                        const match = lines[i].match(regex);
                        if (match) {
                            targetLine = i + 1;
                            targetCol = match.index! + 1;
                            break;
                        }
                    }
                }
            } else {
                // Otherwise assume function name
                const regex = new RegExp(`\\bfunction\\s+${word}\\b`);
                for (let i = 0; i < lines.length; i++) {
                    const match = lines[i].match(regex);
                    if (match) {
                        targetLine = i + 1;
                        targetCol = match.index! + 1;
                        break;
                    }
                }
            }
            
            if (targetLine !== -1) {
                const range = new monaco.Range(targetLine, targetCol, targetLine, targetCol + word.length);
                
                // Add a custom highlight decoration that persists for 2 seconds
                const oldDecorations = model.deltaDecorations([], [
                    {
                        range: range,
                        options: {
                            isWholeLine: true,
                            className: 'custom-jump-highlight'
                        }
                    }
                ]);
                
                setTimeout(() => {
                    model.deltaDecorations(oldDecorations, []);
                }, 2000);

                return {
                    uri: model.uri,
                    range: range
                };
            }
            
            return null; // Return null so hover underline doesn't show
        }
    });

    // Register Go to Definition Provider for Java (Ctrl + Click)
    const javaDefinitionProvider: monaco.languages.DefinitionProvider = {
        provideDefinition: async (model, position, token) => {
            const wordInfo = model.getWordAtPosition(position);
            if (!wordInfo) return null;
            const word = wordInfo.word;

            // 1. Search locally in the current Java file
            const text = model.getValue();
            const localDef = findJavaDefinitionInText(text, word);
            if (localDef) {
                const range = new monaco.Range(localDef.line, localDef.col, localDef.line, localDef.col + localDef.length);

                // Visual jump highlight for 2 seconds
                const oldDecorations = model.deltaDecorations([], [
                    {
                        range: range,
                        options: {
                            isWholeLine: true,
                            className: 'custom-jump-highlight'
                        }
                    }
                ]);
                setTimeout(() => {
                    model.deltaDecorations(oldDecorations, []);
                }, 2000);

                return {
                    uri: model.uri,
                    range: range
                };
            }

            // 2. Search in other open Java tabs
            for (const tab of tabs.value) {
                if (tab.content && (tab.language === 'java' || tab.name.endsWith('.java') || tab.path?.endsWith('.java'))) {
                    const otherDef = findJavaDefinitionInText(tab.content, word);
                    if (otherDef) {
                        currentActiveId.value = tab.id;
                        await nextTick();
                        const activeEd = editors[focusedPane.value] || editors.left;
                        if (activeEd) {
                            activeEd.setPosition({ lineNumber: otherDef.line, column: otherDef.col });
                            activeEd.revealPositionInCenter({ lineNumber: otherDef.line, column: otherDef.col }, monaco.editor.ScrollType.Smooth);
                            const otherModel = activeEd.getModel();
                            if (otherModel) {
                                const targetRange = new monaco.Range(otherDef.line, otherDef.col, otherDef.line, otherDef.col + otherDef.length);
                                const oldDecs = otherModel.deltaDecorations([], [
                                    { range: targetRange, options: { isWholeLine: true, className: 'custom-jump-highlight' } }
                                ]);
                                setTimeout(() => { otherModel.deltaDecorations(oldDecs, []); }, 2000);
                            }
                        }
                        return null;
                    }
                }
            }

            // 3. Search project files if word looks like a Class (PascalCase)
            if (/^[A-Z]\w+$/.test(word) && projectRootPath.value) {
                const candidateFiles = await searchFiles(word + '.java');
                if (candidateFiles.length > 0) {
                    const fullPath = candidateFiles[0].includes(':') || candidateFiles[0].startsWith('/') 
                        ? candidateFiles[0] 
                        : projectRootPath.value + '/' + candidateFiles[0];
                    await openFileByPath(fullPath);
                    await nextTick();
                    const curTab = tabs.value.find(t => t.id === currentActiveId.value);
                    if (curTab) {
                        const classDef = findJavaDefinitionInText(curTab.content, word);
                        if (classDef) {
                            const activeEd = editors[focusedPane.value] || editors.left;
                            if (activeEd) {
                                activeEd.setPosition({ lineNumber: classDef.line, column: classDef.col });
                                activeEd.revealPositionInCenter({ lineNumber: classDef.line, column: classDef.col }, monaco.editor.ScrollType.Smooth);
                            }
                        }
                    }
                }
            }

            return null;
        }
    };

    monaco.languages.registerDefinitionProvider('java', javaDefinitionProvider);
    monaco.languages.registerDefinitionProvider('plaintext', {
        provideDefinition: async (model, position, token) => {
            const uri = model.uri.toString();
            if (uri.endsWith('.java')) {
                return javaDefinitionProvider.provideDefinition(model, position, token);
            }
            return null;
        }
    });

    window.addEventListener('vinx:editor-drop-files', handleEditorDropEvent);

    const { refreshSettings } = useSettings();
    await refreshSettings();
    await setupEditorTheme();
    await consumePendingEditorDrops();
});

let isConsumingEditorDrops = false;
const consumePendingEditorDrops = async () => {
  if (isConsumingEditorDrops) return;
  const toOpen = consumeEditorDropPaths();
  if (toOpen.length === 0) return;
  isConsumingEditorDrops = true;
  try {
    for (const filePath of toOpen) {
      const openedId = await openFileByPath(filePath);
      const fileName = filePath.split(/[/\\]/).pop() || filePath;
      if (openedId) {
        showEditorToast(`Opened ${fileName}`, 'success');
      } else {
        const existing = tabs.value.find(t => t.path === filePath);
        if (existing) {
          showEditorToast(`Switched to ${fileName}`, 'info');
        } else {
          showEditorToast(`Failed to open ${fileName}`, 'error');
        }
      }
    }
    await nextTick();
    editors.left?.layout();
    editors.right?.layout();
  } finally {
    isConsumingEditorDrops = false;
    // Drain any additional files dropped while opening
    if (pendingEditorDropPaths.value.length > 0) {
      void consumePendingEditorDrops();
    }
  }
};

const handleEditorDropEvent = () => {
  void consumePendingEditorDrops();
};

watch(
  pendingEditorDropPaths,
  async (paths) => {
    if (!paths || paths.length === 0) return;
    await consumePendingEditorDrops();
  },
  { immediate: true }
);

onUnmounted(() => { 
  window.removeEventListener('keydown', handleKeyDown, true); 
  window.removeEventListener('mousedown', handleEditorMouseDown, true);
  window.removeEventListener('mouseup', handleEditorMouseUp, true);
  window.removeEventListener('mouseup', handleExcelGlobalMouseUp);
  window.removeEventListener('click', closeExcelContextMenu);
  window.removeEventListener('vinx:editor-drop-files', handleEditorDropEvent);
});

const handleContainerDragOver = (e: DragEvent) => {
  e.preventDefault();
  if (e.dataTransfer) {
    e.dataTransfer.dropEffect = 'copy';
  }
};

const handleContainerDrop = async (e: DragEvent) => {
  // If internal tab reordering, let the tab bar handle it
  if (e.dataTransfer?.types.includes('text/plain') && (!e.dataTransfer.files || e.dataTransfer.files.length === 0)) {
    return;
  }
  e.preventDefault();
  const files = e.dataTransfer?.files;
  if (files && files.length > 0) {
    for (let i = 0; i < files.length; i++) {
      const file = files[i] as any;
      if (file.path) {
        if (/\.log$/i.test(file.path)) {
          enqueueSqlHelperLogPath(file.path);
          requestNavigateTab.value = 'SQL-Helper';
        } else {
          await openFileByPath(file.path);
        }
      } else {
        const text = await file.text();
        const ext = file.name.split('.').pop() || '';
        addTab(file.name, text, getFileLanguage(ext), undefined, focusedPane.value);
      }
    }
  }
};
</script>

<template>
  <div 
    ref="editorContainerRef" 
    class="editor-tab-container"
    @dragover="handleContainerDragOver"
    @dragenter="handleContainerDragOver"
    @drop="handleContainerDrop"
  >
    <div class="activity-bar">
      <div class="activity-item" :class="{ active: activeSidebar === 'explorer' && showExplorer }" 
           @click="handleSidebarClick('explorer')" title="Explorer (Ctrl+Shift+E)">
        <span v-html="Icons.Folder"></span>
      </div>
      <div class="activity-item" :class="{ active: activeSidebar === 'search' && showExplorer }" 
           @click="handleSidebarClick('search')" title="Search (Ctrl+Shift+F)">
        <span v-html="Icons.Search"></span>
      </div>
    </div>

    <div v-if="showExplorer" class="sidebar-panel" :style="{ width: sidebarWidth + 'px' }">
      <!-- Explorer Sidebar -->
      <template v-if="activeSidebar === 'explorer'">
        <div class="explorer-header">
          <span class="explorer-title">EXPLORER</span>
          <div class="explorer-actions">
            <button class="explorer-icon-btn" @click="openProject" title="Open Folder" v-html="Icons.Folder"></button>
            <button class="explorer-icon-btn" :class="{ 'is-refreshing': isRefreshingExplorer }" @click="handleRefreshExplorer" title="Refresh (F5)" v-html="Icons.Refresh"></button>
            <button class="explorer-icon-btn danger-hover" @click="closeProject" title="Close Project" v-html="Icons.Close"></button>
          </div>
        </div>
        
        <div class="explorer-body" tabindex="0">
          <div class="explorer-root-label" v-if="projectRoot" @click="toggleFolder(projectRoot)">
            <span class="explorer-folder-arrow" v-html="expandedPaths.has(projectRoot.path) ? Icons.ChevronDown : Icons.ChevronRight"></span>
            <span class="root-icon" v-html="expandedPaths.has(projectRoot.path) ? Icons.FolderOpen : Icons.Folder"></span>
            <span class="explorer-name">{{ projectRoot.name }}</span>
          </div>

          <template v-if="projectRoot && (expandedPaths.has(projectRoot.path) || searchQuery)">
            <ExplorerNode
              v-for="child in visibleChildren"
              :key="child.path"
              :node="child"
              :expanded-paths="expandedPaths"
              :depth="1"
              :search-query="searchQuery"
              :active-path="currentActiveTabPath"
              @open="(node, isTemp) => node.is_dir ? toggleFolder(node) : openFileByPath(node.path, isTemp)"
              @toggle="toggleFolder"
              @select="handleExplorerSelect"
            />
          </template>

          <div v-if="projectRoot && hiddenNodes.length > 0" class="hidden-group">
            <div class="hidden-header" @click="isHiddenGroupExpanded = !isHiddenGroupExpanded">
              <span class="explorer-folder-arrow" v-html="isHiddenGroupExpanded ? Icons.ChevronDown : Icons.ChevronRight"></span>
              <span class="hidden-label">HIDDEN ({{ hiddenNodes.length }})</span>
            </div>
            <div v-if="isHiddenGroupExpanded" class="hidden-content">
              <div v-for="node in hiddenNodes" :key="node.path" class="hidden-item">
                <span class="node-icon" :class="node.is_dir ? 'icon-folder' : 'icon-file'" v-html="node.is_dir ? Icons.Folder : Icons.File"></span>
                <span class="hidden-name" @click="node.is_dir ? toggleFolder(node) : openFileByPath(node.path, true)">{{ node.name }}</span>
                <button class="unhide-btn" title="Unhide" @click.stop="handleUnhide(node.path)">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                </button>
              </div>
            </div>
          </div>
          
          <div v-if="!projectRoot" class="explorer-empty">
            <p>No project folder open</p>
            <button class="open-folder-btn-minimal" @click="openProject">Open Folder</button>
          </div>
        </div>

        <div class="explorer-footer" v-if="currentBranchName" title="Switch Branch" @click="showBranchSwitcher = true">
            <span class="footer-icon" v-html="Icons.Branch"></span>
            <span class="footer-branch">{{ currentBranchName }}</span>
        </div>
      </template>

      <!-- Global Search Sidebar -->
      <template v-else-if="activeSidebar === 'search'">
        <div class="explorer-header">
          <span class="explorer-title">SEARCH</span>
          <button
            v-if="searchContentQuery || searchContentResults.length > 0"
            class="explorer-action-btn"
            @click="clearGlobalSearch"
            title="Clear search"
          >
            <span v-html="Icons.Trash"></span>
          </button>
        </div>
        <div class="search-sidebar-body">
          <div class="search-input-container">
            <input
              id="global-search-input"
              v-model="searchContentQuery"
              class="search-content-input"
              placeholder="Search in files..."
              @keydown.enter="performGlobalSearch"
              @keydown.escape="clearGlobalSearch"
            />
            <button
              class="search-opt-btn"
              :class="{ active: searchCaseSensitive }"
              @click="searchCaseSensitive = !searchCaseSensitive"
              title="Match Case (Aa)"
            >
              Aa
            </button>
            <button
              class="search-opt-btn"
              :class="{ active: searchWholeWord }"
              @click="searchWholeWord = !searchWholeWord"
              title="Match Whole Word"
            >
              W
            </button>
            <button
              class="search-btn"
              @click="performGlobalSearch"
              :disabled="isSearchingContent || !searchContentQuery.trim()"
              title="Search (Enter)"
            >
              <span v-if="isSearchingContent" class="spinner-small"></span>
              <span v-else v-html="Icons.Search"></span>
            </button>
          </div>

          <div class="search-filter-row">
            <input
              v-model="searchIncludePattern"
              class="search-include-input"
              placeholder="Files to include (e.g. *.java, *.vue, .sql)"
              @keydown.enter="performGlobalSearch"
            />
          </div>

          <div class="search-filter-row">
            <input
              v-model="searchExcludePattern"
              class="search-include-input"
              placeholder="Paths to exclude (e.g. legacy, dist | *.min.js)"
              title="Skip files or folders matching these paths (separate multiple entries with , or |)"
              @keydown.enter="performGlobalSearch"
            />
          </div>

          <div v-if="searchError" class="search-error-banner">
            {{ searchError }}
          </div>
          <div v-else-if="searchStats" class="search-summary-bar">
            <span>
              {{ searchStats.totalMatches }} {{ searchStats.totalMatches === 1 ? 'result' : 'results' }}
              in {{ searchStats.fileCount }} {{ searchStats.fileCount === 1 ? 'file' : 'files' }}
              ({{ searchStats.elapsedMs }}ms)
            </span>
            <span v-if="searchStats.truncated" class="search-truncated-badge" title="Showing first 500 matches">
              500+
            </span>
          </div>

          <div class="search-results-list">
            <div v-if="!normalizeSearchRoot(projectRootPath, gitTabRepoPath)" class="no-results">
              Open a folder in Explorer to search
            </div>
            <div v-else-if="groupedSearchResults.length === 0 && !isSearchingContent && !searchError" class="no-results">
              {{ searchContentQuery.trim() ? 'No results found' : 'Type 2+ chars or press Enter to search...' }}
            </div>

            <div
              v-for="group in groupedSearchResults"
              :key="group.path"
              class="search-file-group"
            >
              <div
                class="search-file-header"
                @click="toggleSearchFileCollapse(group.path)"
                :title="group.path"
              >
                <span class="search-chevron">{{ collapsedSearchFiles.has(group.path) ? '>' : 'v' }}</span>
                <span class="file-icon" v-html="Icons.File"></span>
                <span class="search-file-name">{{ group.fileName }}</span>
                <span v-if="group.dirPath" class="search-file-dir">{{ group.dirPath }}</span>
                <span class="search-file-count">{{ group.matches.length }}</span>
              </div>

              <div v-if="!collapsedSearchFiles.has(group.path)" class="search-file-matches">
                <div
                  v-for="(res, idx) in group.matches"
                  :key="`${group.path}:${res.line}:${res.column}:${idx}`"
                  class="search-result-line"
                  @click="handleGlobalSearchClick(res)"
                >
                  <span class="line-number">{{ res.line }}</span>
                  <span
                    class="content-preview"
                    v-html="renderHighlightedPreview(res.preview, res.previewMatchStart, res.matchLength)"
                  ></span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </template>
    </div>

    <div class="sidebar-resizer" v-if="showExplorer" @mousedown="handleSidebarResize"></div>

    <ExplorerContextMenu @open="(node) => openFileByPath(node.path)" @compare="handleExplorerCompare" @copy-files="copyExplorerFiles" />
    <TabContextMenu @close-all="closeAllTabs" @move-left="moveToPane($event, 'left')" @move-right="moveToPane($event, 'right')" />
    
    <GitSelectionModal 
      v-if="selectionModal" 
      :mode="selectionModal.mode" 
      :file-path="selectionModal.tab.path?.replace(gitTabRepoPath || projectRootPath, '').replace(/^[\\\/]/, '').replace(/\\/g, '/') || ''"
      :on-select="onGitSelection" 
      :on-close="() => selectionModal = null" 
    />

    <GitSelectionModal 
      v-if="showBranchSwitcher" 
      mode="branch" 
      action="checkout" 
      file-path=""
      :on-select="switchBranch" 
      :on-close="() => showBranchSwitcher = false" 
    />

    <!-- Command Palette -->
    <Teleport to="body">
        <transition name="fade">
            <div v-if="showFilePalette" class="palette-backdrop" @click.self="showFilePalette = false">
                <div class="palette-container glass-effect">
                    <div class="palette-input-wrapper">
                        <span class="palette-icon" v-html="Icons.Search"></span>
                        <input 
                            ref="paletteInput"
                            v-model="paletteQuery" 
                            class="palette-input" 
                            placeholder="Search files..." 
                            autofocus
                            @keydown="handlePaletteKeyDown"
                        />
                        <span class="palette-count" v-if="paletteResults.length">{{ paletteResults.length }}</span>
                    </div>
                    <div class="palette-exclude-wrapper">
                        <span class="palette-exclude-label">Include</span>
                        <input
                            v-model="searchIncludePattern"
                            class="palette-exclude-input"
                            placeholder="Files/paths to include (separate by , or | e.g. *.java, *.jsp | src/main)"
                            title="Only include files or folders matching these paths (separate multiple entries with , or |)"
                            @keydown="handlePaletteKeyDown"
                        />
                    </div>
                    <div class="palette-exclude-wrapper">
                        <span class="palette-exclude-label">Exclude</span>
                        <input
                            v-model="searchExcludePattern"
                            class="palette-exclude-input"
                            placeholder="Paths to exclude (separate by , or | e.g. legacy, dist | *.min.js)"
                            title="Skip files or folders matching these paths (separate multiple entries with , or |)"
                            @keydown="handlePaletteKeyDown"
                        />
                    </div>
                    <div v-if="paletteResults.length > 0" class="palette-results">
                        <div 
                            v-for="(res, idx) in paletteResults" 
                            :key="res" 
                            class="palette-item"
                            :class="{ active: idx === paletteSelectedIndex }"
                            @click="openFileByPath(projectRootPath + '/' + res); showFilePalette = false"
                        >
                            <span class="file-icon" v-html="Icons.File"></span>
                            <div class="file-info">
                                <div class="file-name">{{ res.split('/').pop() }}</div>
                                <div class="file-path">{{ res }}</div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </transition>


    </Teleport>

    <!-- Function Palette Modal -->
    <Teleport to="body">
        <transition name="fade">
            <div v-if="showFunctionPalette" class="palette-backdrop" @click.self="showFunctionPalette = false">
                <div class="palette-container glass-effect">
                    <div class="palette-input-wrapper">
                        <span class="palette-icon fn-symbol">fn</span>
                        <input 
                            ref="functionPaletteInput"
                            v-model="functionPaletteQuery" 
                            class="palette-input" 
                            placeholder="Search function (@function_name)..." 
                            autofocus
                            @keydown="handleFunctionPaletteKeyDown"
                        />
                        <span class="palette-count" v-if="functionPaletteResults.length">{{ functionPaletteResults.length }}</span>
                    </div>
                    <div v-if="functionPaletteResults.length > 0" class="palette-results">
                        <div 
                            v-for="(fn, idx) in functionPaletteResults" 
                            :key="fn.name + ':' + fn.line" 
                            class="palette-item"
                            :class="{ active: idx === functionPaletteSelectedIndex }"
                            @click="jumpToFunction(fn)"
                        >
                            <span class="fn-badge">fn</span>
                            <div class="file-info">
                                <div class="file-name fn-name">
                                  {{ fn.name }}
                                  <span class="fn-line-tag">Line {{ fn.line }}</span>
                                </div>
                                <div class="file-path fn-preview">{{ fn.preview }}</div>
                            </div>
                        </div>
                    </div>
                    <div v-else class="palette-empty">
                      <span>No functions found</span>
                    </div>
                </div>
            </div>
        </transition>
    </Teleport>

    <!-- Function Usages Palette -->
    <Teleport to="body">
      <transition name="fade">
        <div v-if="showUsagesPalette" class="palette-backdrop" @click.self="closeUsagesPalette">
          <div class="palette-container glass-effect">
            <div class="palette-input-wrapper">
              <span class="palette-icon usages-symbol">#</span>
              <input 
                ref="usagesPaletteInput"
                v-model="usagesPaletteQuery" 
                class="palette-input" 
                :placeholder="`Usages of ${currentUsageFunctionName} (${usagesPaletteResults.length} found)...`" 
                autofocus
                @keydown="handleUsagesPaletteKeyDown"
              />
              <span class="palette-count" v-if="usagesPaletteResults.length">{{ usagesPaletteResults.length }}</span>
            </div>
            <div v-if="usagesPaletteResults.length > 0" class="palette-results" ref="usagesPaletteResultsRef">
              <div 
                v-for="(item, idx) in usagesPaletteResults" 
                :key="item.name + ':' + item.line + ':' + item.column" 
                class="palette-item"
                :class="{ active: idx === usagesPaletteSelectedIndex }"
                @click="confirmUsage(item)"
              >
                <span class="fn-badge usage-badge">Line {{ item.line }}</span>
                <div class="file-info">
                  <div class="file-name usage-name">
                    {{ item.name }}
                    <span class="fn-line-tag">Col {{ item.column }}</span>
                  </div>
                  <div class="file-path fn-preview">{{ item.preview }}</div>
                </div>
              </div>
            </div>
            <div v-else class="palette-empty">
              <span>No usages found</span>
            </div>
          </div>
        </div>
      </transition>
    </Teleport>

    <!-- Excel Index Context Menu -->
    <Teleport to="body">
      <div
        v-if="excelContextMenu.show"
        class="excel-context-menu"
        :style="{ left: excelContextMenu.x + 'px', top: excelContextMenu.y + 'px' }"
        @click.stop
      >
        <button
          type="button"
          class="excel-ctx-item"
          @click="excelContextMenu.type === 'row' ? copySelectedExcelRows(excelContextMenu.pane) : copySelectedExcelColumns(excelContextMenu.pane); closeExcelContextMenu();"
        >
          {{ excelContextMenu.type === 'row'
            ? (selectedExcelRows[excelContextMenu.pane].size > 1 ? `Copy ${selectedExcelRows[excelContextMenu.pane].size} Rows` : `Copy Row ${excelContextMenu.index + 1}`)
            : (selectedExcelCols[excelContextMenu.pane].size > 1 ? `Copy ${selectedExcelCols[excelContextMenu.pane].size} Columns` : `Copy Column ${getExcelColumnLabel(excelContextMenu.index)}`)
          }}
        </button>
        <button type="button" class="excel-ctx-item danger" @click="deleteExcelContextTarget">
          {{ excelContextMenu.type === 'row'
            ? (selectedExcelRows[excelContextMenu.pane].size > 1 ? `Delete ${selectedExcelRows[excelContextMenu.pane].size} Rows` : `Delete Row ${excelContextMenu.index + 1}`)
            : (selectedExcelCols[excelContextMenu.pane].size > 1 ? `Delete ${selectedExcelCols[excelContextMenu.pane].size} Columns` : `Delete Column ${getExcelColumnLabel(excelContextMenu.index)}`)
          }}
        </button>
      </div>
    </Teleport>

    <!-- Encoding Modal -->
    <Teleport to="body">
      <transition name="fade">
        <div v-if="showEncodingModal" class="palette-backdrop" @click.self="showEncodingModal = false">
          <div class="encoding-modal glass-effect">
            <div class="encoding-modal-header">
              <span>Select File Encoding</span>
              <button class="encoding-close-btn" @click="showEncodingModal = false">&times;</button>
            </div>
            <div class="encoding-modal-sub">
              Current: <strong>{{ currentFocusedTab?.encoding || 'UTF-8' }}</strong>
            </div>
            <div class="encoding-options-list">
              <label
                v-for="enc in SUPPORTED_ENCODINGS"
                :key="enc"
                class="encoding-option-item"
                :class="{ selected: selectedEncoding === enc }"
              >
                <input type="radio" v-model="selectedEncoding" :value="enc" />
                <span>{{ enc }}</span>
              </label>
            </div>
            <div class="encoding-modal-actions">
              <button class="enc-btn secondary" @click="showEncodingModal = false">Cancel</button>
              <button class="enc-btn primary" @click="convertTabEncoding">Convert</button>
            </div>
          </div>
        </div>
      </transition>
    </Teleport>

    <!-- Editor Toast Notification -->
    <!-- Large Paste Blocking Progress Modal -->
    <Teleport to="body">
      <div
        v-if="largePasteState.visible"
        class="large-paste-backdrop"
        @click.stop.prevent
        @mousedown.stop.prevent
        @keydown.stop.prevent
      >
        <div class="large-paste-modal glass-effect">
          <div class="large-paste-header">
            <span class="large-paste-title">Pasting Large Data...</span>
            <span class="large-paste-mode-badge">{{ largePasteState.modeLabel }}</span>
          </div>
          <div class="large-paste-progress-track">
            <div
              class="large-paste-progress-fill"
              :style="{ width: largePasteState.percent + '%' }"
            ></div>
          </div>
          <div class="large-paste-meta">
            <span class="large-paste-percent">{{ largePasteState.percent }}%</span>
            <span class="large-paste-size">
              {{ largePasteState.processedLabel }} / {{ largePasteState.totalLabel }}
            </span>
          </div>
          <div class="large-paste-actions">
            <button class="large-paste-cancel-btn" @click.stop="cancelLargePaste">
              Cancel
            </button>
          </div>
        </div>
      </div>
    </Teleport>

    <Teleport to="body">
      <transition name="toast-fade">
        <div v-if="editorToast" class="editor-toast glass" :class="[editorToast.type, { 'win95-toast': props.theme === '95' }]">
          <span class="toast-icon">
            <span v-if="editorToast.type === 'error' || editorToast.type === 'warn'">[!]</span>
            <span v-else-if="editorToast.type === 'success'">[OK]</span>
            <span v-else>[i]</span>
          </span>
          <span class="toast-message">{{ editorToast.message }}</span>
        </div>
      </transition>
    </Teleport>

    <div class="editor-main-area"
         @dragover="handleContainerDragOver"
         @dragenter="handleContainerDragOver"
         @drop="handleContainerDrop">

      <div class="editor-view-area" :class="{ 'split-view': showSplit }" @mouseup="handleEditorMouseUp">
        
        <div class="editor-pane" :class="{ focused: focusedPane === 'left' }" @mousedown="focusedPane = 'left'">
          <div class="editor-tabs-bar" 
               @dblclick="addTab(undefined, undefined, undefined, undefined, 'left')"
               @dragover.prevent 
               @dragenter.prevent 
               @drop="(e) => moveToPane(e.dataTransfer?.getData('text/plain') || '', 'left')">
            <div class="tabs-scroll-area">
              <div v-for="tab in tabsLeft" :key="tab.id" class="editor-tab" :class="{ active: tab.id === activeTabIdLeft, 'is-diff': tab.isDiff, 'is-temp': tab.isTemp }" 
                   :title="tab.path || tab.name"
                   @click="currentActiveId = tab.id" @mouseup.middle.prevent="removeTab(tab.id)" @contextmenu.prevent.stop="showTabContextMenu($event, tab)"
                   @dblclick.stop="handleTabDoubleClick(tab)"
                   draggable="true"
                   @dragstart="(e) => e.dataTransfer?.setData('text/plain', tab.id)">
                <span class="tab-name" :title="tab.path || tab.name">{{ tab.name }}</span>
                <span class="tab-close" @click.stop="removeTab(tab.id)">&times;</span>
              </div>
            </div>
            <div class="tab-bar-actions" v-if="!showSplit">
              <button class="action-btn" @click="handleFormat('left')" :title="`Format (${globalShortcuts.format_code || 'Ctrl+Alt+F'})`">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="21" y1="6" x2="3" y2="6"></line><line x1="21" y1="12" x2="3" y2="12"></line><line x1="21" y1="18" x2="3" y2="18"></line></svg>
              </button>
              <button
                class="action-btn excel-btn"
                :class="{ active: activeTabLeft?.isExcelMode }"
                @click="toggleExcelMode('left')"
                title="Excel Mode (Smart Excel Paste & Table View)"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/><path d="M9 3v18"/><path d="M13 13l4 5"/><path d="M17 13l-4 5"/></svg>
              </button>
              <button
                class="action-btn md-btn"
                :class="{ active: Boolean(activeTabLeft?.preMarkdownSnapshot) }"
                @click="handleConvertToMarkdown('left')"
                :title="activeTabLeft?.preMarkdownSnapshot ? 'Revert from Markdown to original' : 'Convert Excel / Text to Markdown (.md)'"
              >
                <span class="md-badge">MD</span>
              </button>
              <button class="action-btn" @click="handleSave" title="Save File" v-html="Icons.Save"></button>
              <button class="action-btn" @click="openFile" title="Open File" v-html="Icons.File"></button>
              <button class="action-btn folder-btn" @click="showExplorer = !showExplorer" :class="{ active: showExplorer }" title="Explorer" v-html="Icons.Project"></button>
              <button class="action-btn" @click="showSplit = !showSplit" :class="{ active: showSplit }" title="Split Screen" v-html="Icons.CompareInline"></button>
            </div>
          </div>
          
          <template v-if="activeTabLeft?.isDiff && activeTabLeft.diffData">
            <div class="diff-editor-pane">
              <VueMonacoDiffEditor 
                :key="activeTabLeft.id" 
                :original="activeTabLeft.diffData.original" 
                :modified="activeTabLeft.diffData.modified"
                :language="getFileLanguage(activeTabLeft.path?.split('.').pop() || '')" 
                :theme="activeEditorTheme" 
                :options="editorOptions"
                class="monaco-instance" 
              />
            </div>
          </template>
          <template v-else-if="activeTabLeft?.isExcelMode">
            <div
              class="excel-mode-view"
              tabindex="0"
              :ref="(el) => { excelViewRefs.left = el as HTMLElement | null; }"
              @paste="handleExcelPaste($event, 'left')"
              @keydown="handleExcelKeyDown($event, 'left')"
            >
              <div class="excel-toolbar">
                <div class="excel-toolbar-left">
                  <span class="excel-mode-pill">EXCEL MODE</span>
                  <span class="excel-cell-badge" v-if="getFocusedExcelCellAddress('left')">
                    {{ getFocusedExcelCellAddress('left') }}
                  </span>
                  <span class="excel-stats" v-if="excelGridLeft.length > 0">
                    {{ excelGridLeft.length }} rows &times; {{ excelGridLeft[0]?.length || 0 }} cols
                  </span>
                </div>
                <div class="excel-toolbar-actions">
                  <button
                    v-if="selectedExcelCols.left.size > 0"
                    class="excel-tool-btn accent"
                    @click="copySelectedExcelColumns('left')"
                    title="Copy selected column(s) for Excel (Ctrl+C)"
                  >
                    Copy {{ selectedExcelCols.left.size === 1 ? 'Col ' + getExcelColumnLabel(Array.from(selectedExcelCols.left)[0]) : selectedExcelCols.left.size + ' Cols' }}
                  </button>
                  <button
                    v-else-if="selectedExcelRows.left.size > 0"
                    class="excel-tool-btn accent"
                    @click="copySelectedExcelRows('left')"
                    title="Copy selected row(s) for Excel (Ctrl+C)"
                  >
                    Copy {{ selectedExcelRows.left.size === 1 ? 'Row ' + (Array.from(selectedExcelRows.left)[0] + 1) : selectedExcelRows.left.size + ' Rows' }}
                  </button>
                  <button
                    v-else-if="hasMultiCellRange('left')"
                    class="excel-tool-btn accent"
                    @click="copySelectedExcelRange('left')"
                    title="Copy selected cells for Excel (Ctrl+C)"
                  >
                    Copy {{ getSelectedRangeSummary('left') }}
                  </button>
                  <button class="excel-tool-btn" @click="undoExcelEdit('left')" :disabled="!activeTabLeft.excelUndoStack?.length" title="Undo (Ctrl+Z)">Undo</button>
                  <button class="excel-tool-btn" @click="pasteClipboardToExcel('left')" title="Paste Excel data from clipboard">Paste Excel</button>
                  <button class="excel-tool-btn" @click="addExcelRow('left')">+ Row</button>
                  <button class="excel-tool-btn" @click="addExcelCol('left')">+ Col</button>
                  <button class="excel-tool-btn" @click="copyExcelAsTsv('left')" title="Copy table as TSV for Excel">Copy TSV</button>
                  <button class="excel-tool-btn accent" @click="handleConvertToMarkdown('left')" title="Convert table to Markdown">To .MD</button>
                  <button class="excel-tool-btn" @click="toggleExcelMode('left')">Text View</button>
                </div>
              </div>
              <div v-if="excelGridLeft.length === 0" class="excel-empty-state" @click="pasteClipboardToExcel('left')">
                <div class="excel-empty-card">
                  <div class="excel-empty-title">Paste from Excel (Ctrl + V)</div>
                  <div class="excel-empty-sub">Copy cells in Excel and paste here, or click to paste from clipboard</div>
                  <button class="excel-tool-btn" @click.stop="createDefaultExcelTable('left')">Create Empty Table</button>
                </div>
              </div>
              <div v-else class="excel-table-scroll" @scroll.passive="handleExcelScroll('left', $event)">
                <table class="excel-table">
                  <thead>
                    <tr>
                      <th class="excel-corner-cell" @click="clearExcelSelections('left')" title="Clear selection">#</th>
                      <th
                        v-for="(_col, cIdx) in excelGridLeft[0]"
                        :key="'col-' + cIdx"
                        class="excel-col-header"
                        :class="{ selected: selectedExcelCols.left.has(cIdx), focused: !selectedExcelCols.left.has(cIdx) && isExcelColFocused('left', cIdx) }"
                        @mousedown="onExcelColMouseDown('left', cIdx, $event)"
                        @mouseenter="onExcelColMouseEnter('left', cIdx)"
                        @contextmenu="openExcelIndexContextMenu($event, 'left', 'col', cIdx)"
                        title="Click/Drag or Shift+Click to select column(s); Right-click to delete"
                      >
                        {{ getExcelColumnLabel(cIdx) }}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-if="excelVirtualLeft.topSpacerHeight > 0" class="excel-spacer-row" aria-hidden="true">
                      <td :colspan="(excelGridLeft[0]?.length || 0) + 1" :style="{ height: excelVirtualLeft.topSpacerHeight + 'px' }"></td>
                    </tr>
                    <tr v-for="{ row, rIdx } in excelVisibleRowsLeft" :key="'row-' + rIdx" class="excel-data-row" :class="{ 'is-header-row': rIdx === 0 }">
                      <td
                        class="excel-row-header"
                        :class="{ selected: selectedExcelRows.left.has(rIdx), focused: !selectedExcelRows.left.has(rIdx) && isExcelRowFocused('left', rIdx) }"
                        @click="selectExcelRow('left', rIdx, $event)"
                        @contextmenu="openExcelIndexContextMenu($event, 'left', 'row', rIdx)"
                        title="Click or Shift+Click to select row(s); Right-click to delete"
                      >
                        {{ rIdx + 1 }}
                      </td>
                      <td
                        v-for="(cell, cIdx) in row"
                        :key="'cell-' + rIdx + '-' + cIdx"
                        class="excel-cell"
                        :class="{ 'col-selected': isExcelCellInSelection('left', rIdx, cIdx), 'active-cell': isExcelActiveCell('left', rIdx, cIdx), 'crosshair-cell': isExcelCrosshairCell('left', rIdx, cIdx) }"
                        @mousedown="onExcelCellMouseDown('left', rIdx, cIdx, $event)"
                        @mouseenter="onExcelCellMouseEnter('left', rIdx, cIdx)"
                        @dblclick.stop="startExcelCellEdit('left', rIdx, cIdx, cell)"
                      >
                        <input
                          v-if="isEditingExcelCell('left', rIdx, cIdx)"
                          type="text"
                          class="excel-cell-input"
                          v-model="editingExcelDraft.left"
                          @blur="commitExcelCellEdit('left')"
                          @keydown.enter.stop="commitExcelCellEdit('left')"
                          @keydown.escape.stop="cancelExcelCellEdit('left')"
                          @paste.stop="handleExcelPaste($event, 'left', rIdx, cIdx, true)"
                        />
                        <div v-else class="excel-cell-text" :title="cell">{{ cell }}</div>
                      </td>
                    </tr>
                    <tr v-if="excelVirtualLeft.bottomSpacerHeight > 0" class="excel-spacer-row" aria-hidden="true">
                      <td :colspan="(excelGridLeft[0]?.length || 0) + 1" :style="{ height: excelVirtualLeft.bottomSpacerHeight + 'px' }"></td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </template>
          <template v-else-if="activeTabLeft">
            <div class="monaco-paste-host" @paste.capture="handleMonacoPasteCapture($event, 'left')">
              <VueMonacoEditor 
                v-model:value="activeTabLeft.content" 
                :language="activeTabLeft.language" 
                :theme="activeEditorTheme"
                :options="editorOptions"
                class="monaco-instance" 
                @mount="handleEditorMount($event, 'left')" 
              />
            </div>
          </template>
        </div>

        <div v-if="showSplit" class="editor-pane" :class="{ focused: focusedPane === 'right' }" @mousedown="focusedPane = 'right'">
          <div class="editor-tabs-bar" 
               @dblclick="addTab(undefined, undefined, undefined, undefined, 'right')"
               @dragover.prevent 
               @dragenter.prevent 
               @drop="(e) => moveToPane(e.dataTransfer?.getData('text/plain') || '', 'right')">
            <div class="tabs-scroll-area">
              <div v-for="tab in tabsRight" :key="tab.id" class="editor-tab" :class="{ active: tab.id === activeTabIdRight, 'is-diff': tab.isDiff, 'is-temp': tab.isTemp }" 
                   :title="tab.path || tab.name"
                   @click="currentActiveId = tab.id" @mouseup.middle.prevent="removeTab(tab.id)" @contextmenu.prevent.stop="showTabContextMenu($event, tab)"
                   @dblclick.stop="handleTabDoubleClick(tab)"
                   draggable="true"
                   @dragstart="(e) => e.dataTransfer?.setData('text/plain', tab.id)">
                <span class="tab-name" :title="tab.path || tab.name">{{ tab.name }}</span>
                <span class="tab-close" @click.stop="removeTab(tab.id)">&times;</span>
              </div>
            </div>
            <div class="tab-bar-actions">
              <button class="action-btn" @click="handleFormat('right')" :title="`Format (${globalShortcuts.format_code || 'Ctrl+Alt+F'})`">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="21" y1="6" x2="3" y2="6"></line><line x1="21" y1="12" x2="3" y2="12"></line><line x1="21" y1="18" x2="3" y2="18"></line></svg>
              </button>
              <button
                class="action-btn excel-btn"
                :class="{ active: activeTabRight?.isExcelMode }"
                @click="toggleExcelMode('right')"
                title="Excel Mode (Smart Excel Paste & Table View)"
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/><path d="M9 3v18"/><path d="M13 13l4 5"/><path d="M17 13l-4 5"/></svg>
              </button>
              <button
                class="action-btn md-btn"
                :class="{ active: Boolean(activeTabRight?.preMarkdownSnapshot) }"
                @click="handleConvertToMarkdown('right')"
                :title="activeTabRight?.preMarkdownSnapshot ? 'Revert from Markdown to original' : 'Convert Excel / Text to Markdown (.md)'"
              >
                <span class="md-badge">MD</span>
              </button>
              <button class="action-btn" @click="handleSave" title="Save File" v-html="Icons.Save"></button>
              <button class="action-btn" @click="openFile" title="Open File" v-html="Icons.File"></button>
              <button class="action-btn folder-btn" @click="showExplorer = !showExplorer" :class="{ active: showExplorer }" title="Explorer" v-html="Icons.Project"></button>
              <button class="action-btn" @click="showSplit = !showSplit" :class="{ active: showSplit }" title="Split Screen" v-html="Icons.CompareInline"></button>
            </div>
          </div>
          
          <template v-if="activeTabRight?.isDiff && activeTabRight.diffData">
            <div class="diff-editor-pane">
              <VueMonacoDiffEditor 
                :key="activeTabRight.id" 
                :original="activeTabRight.diffData.original" 
                :modified="activeTabRight.diffData.modified"
                :language="getFileLanguage(activeTabRight.path?.split('.').pop() || '')" 
                :theme="activeEditorTheme" 
                :options="editorOptions"
                class="monaco-instance" 
              />
            </div>
          </template>
          <template v-else-if="activeTabRight?.isExcelMode">
            <div
              class="excel-mode-view"
              tabindex="0"
              :ref="(el) => { excelViewRefs.right = el as HTMLElement | null; }"
              @paste="handleExcelPaste($event, 'right')"
              @keydown="handleExcelKeyDown($event, 'right')"
            >
              <div class="excel-toolbar">
                <div class="excel-toolbar-left">
                  <span class="excel-mode-pill">EXCEL MODE</span>
                  <span class="excel-cell-badge" v-if="getFocusedExcelCellAddress('right')">
                    {{ getFocusedExcelCellAddress('right') }}
                  </span>
                  <span class="excel-stats" v-if="excelGridRight.length > 0">
                    {{ excelGridRight.length }} rows &times; {{ excelGridRight[0]?.length || 0 }} cols
                  </span>
                </div>
                <div class="excel-toolbar-actions">
                  <button
                    v-if="selectedExcelCols.right.size > 0"
                    class="excel-tool-btn accent"
                    @click="copySelectedExcelColumns('right')"
                    title="Copy selected column(s) for Excel (Ctrl+C)"
                  >
                    Copy {{ selectedExcelCols.right.size === 1 ? 'Col ' + getExcelColumnLabel(Array.from(selectedExcelCols.right)[0]) : selectedExcelCols.right.size + ' Cols' }}
                  </button>
                  <button
                    v-else-if="selectedExcelRows.right.size > 0"
                    class="excel-tool-btn accent"
                    @click="copySelectedExcelRows('right')"
                    title="Copy selected row(s) for Excel (Ctrl+C)"
                  >
                    Copy {{ selectedExcelRows.right.size === 1 ? 'Row ' + (Array.from(selectedExcelRows.right)[0] + 1) : selectedExcelRows.right.size + ' Rows' }}
                  </button>
                  <button
                    v-else-if="hasMultiCellRange('right')"
                    class="excel-tool-btn accent"
                    @click="copySelectedExcelRange('right')"
                    title="Copy selected cells for Excel (Ctrl+C)"
                  >
                    Copy {{ getSelectedRangeSummary('right') }}
                  </button>
                  <button class="excel-tool-btn" @click="undoExcelEdit('right')" :disabled="!activeTabRight.excelUndoStack?.length" title="Undo (Ctrl+Z)">Undo</button>
                  <button class="excel-tool-btn" @click="pasteClipboardToExcel('right')" title="Paste Excel data from clipboard">Paste Excel</button>
                  <button class="excel-tool-btn" @click="addExcelRow('right')">+ Row</button>
                  <button class="excel-tool-btn" @click="addExcelCol('right')">+ Col</button>
                  <button class="excel-tool-btn" @click="copyExcelAsTsv('right')" title="Copy table as TSV for Excel">Copy TSV</button>
                  <button class="excel-tool-btn accent" @click="handleConvertToMarkdown('right')" title="Convert table to Markdown">To .MD</button>
                  <button class="excel-tool-btn" @click="toggleExcelMode('right')">Text View</button>
                </div>
              </div>
              <div v-if="excelGridRight.length === 0" class="excel-empty-state" @click="pasteClipboardToExcel('right')">
                <div class="excel-empty-card">
                  <div class="excel-empty-title">Paste from Excel (Ctrl + V)</div>
                  <div class="excel-empty-sub">Copy cells in Excel and paste here, or click to paste from clipboard</div>
                  <button class="excel-tool-btn" @click.stop="createDefaultExcelTable('right')">Create Empty Table</button>
                </div>
              </div>
              <div v-else class="excel-table-scroll" @scroll.passive="handleExcelScroll('right', $event)">
                <table class="excel-table">
                  <thead>
                    <tr>
                      <th class="excel-corner-cell" @click="clearExcelSelections('right')" title="Clear selection">#</th>
                      <th
                        v-for="(_col, cIdx) in excelGridRight[0]"
                        :key="'rcol-' + cIdx"
                        class="excel-col-header"
                        :class="{ selected: selectedExcelCols.right.has(cIdx), focused: !selectedExcelCols.right.has(cIdx) && isExcelColFocused('right', cIdx) }"
                        @mousedown="onExcelColMouseDown('right', cIdx, $event)"
                        @mouseenter="onExcelColMouseEnter('right', cIdx)"
                        @contextmenu="openExcelIndexContextMenu($event, 'right', 'col', cIdx)"
                        title="Click/Drag or Shift+Click to select column(s); Right-click to delete"
                      >
                        {{ getExcelColumnLabel(cIdx) }}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr v-if="excelVirtualRight.topSpacerHeight > 0" class="excel-spacer-row" aria-hidden="true">
                      <td :colspan="(excelGridRight[0]?.length || 0) + 1" :style="{ height: excelVirtualRight.topSpacerHeight + 'px' }"></td>
                    </tr>
                    <tr v-for="{ row, rIdx } in excelVisibleRowsRight" :key="'rrow-' + rIdx" class="excel-data-row" :class="{ 'is-header-row': rIdx === 0 }">
                      <td
                        class="excel-row-header"
                        :class="{ selected: selectedExcelRows.right.has(rIdx), focused: !selectedExcelRows.right.has(rIdx) && isExcelRowFocused('right', rIdx) }"
                        @click="selectExcelRow('right', rIdx, $event)"
                        @contextmenu="openExcelIndexContextMenu($event, 'right', 'row', rIdx)"
                        title="Click or Shift+Click to select row(s); Right-click to delete"
                      >
                        {{ rIdx + 1 }}
                      </td>
                      <td
                        v-for="(cell, cIdx) in row"
                        :key="'rcell-' + rIdx + '-' + cIdx"
                        class="excel-cell"
                        :class="{ 'col-selected': isExcelCellInSelection('right', rIdx, cIdx), 'active-cell': isExcelActiveCell('right', rIdx, cIdx), 'crosshair-cell': isExcelCrosshairCell('right', rIdx, cIdx) }"
                        @mousedown="onExcelCellMouseDown('right', rIdx, cIdx, $event)"
                        @mouseenter="onExcelCellMouseEnter('right', rIdx, cIdx)"
                        @dblclick.stop="startExcelCellEdit('right', rIdx, cIdx, cell)"
                      >
                        <input
                          v-if="isEditingExcelCell('right', rIdx, cIdx)"
                          type="text"
                          class="excel-cell-input"
                          v-model="editingExcelDraft.right"
                          @blur="commitExcelCellEdit('right')"
                          @keydown.enter.stop="commitExcelCellEdit('right')"
                          @keydown.escape.stop="cancelExcelCellEdit('right')"
                          @paste.stop="handleExcelPaste($event, 'right', rIdx, cIdx, true)"
                        />
                        <div v-else class="excel-cell-text" :title="cell">{{ cell }}</div>
                      </td>
                    </tr>
                    <tr v-if="excelVirtualRight.bottomSpacerHeight > 0" class="excel-spacer-row" aria-hidden="true">
                      <td :colspan="(excelGridRight[0]?.length || 0) + 1" :style="{ height: excelVirtualRight.bottomSpacerHeight + 'px' }"></td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </template>
          <template v-else-if="activeTabRight">
            <div class="monaco-paste-host" @paste.capture="handleMonacoPasteCapture($event, 'right')">
              <VueMonacoEditor 
                v-model:value="activeTabRight.content" 
                :language="activeTabRight.language" 
                :theme="activeEditorTheme"
                :options="editorOptions"
                class="monaco-instance" 
                @mount="handleEditorMount($event, 'right')" 
              />
            </div>
          </template>
        </div>
      </div>

      <!-- Editor Status Footer -->
      <footer class="editor-footer" v-if="currentFocusedTab">
        <div class="editor-footer-left">
          <span class="footer-file-path" :title="currentFocusedTab.path || currentFocusedTab.name">
            {{ currentFocusedTab.path || currentFocusedTab.name }}
          </span>
        </div>
        <div class="editor-footer-right">
          <span class="footer-meta-item" v-if="!currentFocusedTab.isExcelMode && !currentFocusedTab.isDiff">
            Ln {{ cursorPosition.line }}, Col {{ cursorPosition.column }}
          </span>
          <span class="footer-meta-item">
            {{ currentFocusedTab.isExcelMode ? 'EXCEL' : currentFocusedTab.language.toUpperCase() }}
          </span>
          <button
            type="button"
            class="footer-encoding-btn"
            @click="openEncodingModal"
            title="Click to convert file encoding"
          >
            {{ currentFocusedTab.encoding || 'UTF-8' }}
          </button>
        </div>
      </footer>
    </div>
  </div>
</template>

<style scoped>
.editor-tab-container { display: flex; height: 100%; background: var(--container-bg); }
.activity-bar { width: 48px; background: rgba(0,0,0,0.2); border-right: var(--border-style); display: flex; flex-direction: column; align-items: center; padding-top: 10px; flex-shrink: 0; }
.activity-item { width: 32px; height: 32px; display: flex; align-items: center; justify-content: center; color: var(--text-color); opacity: 0.4; cursor: pointer; transition: 0.2s; position: relative; margin-bottom: 10px; border-radius: 8px; }
.activity-item:hover { opacity: 1; background: rgba(128,128,128,0.1); }
.activity-item.active { opacity: 1; color: var(--accent-color); background: rgba(99, 102, 241, 0.1); }
.sidebar-panel { border-right: none; display: flex; flex-direction: column; background: var(--container-bg); z-index: 10; flex-shrink: 0; }
.sidebar-resizer { width: 4px; cursor: col-resize; background: transparent; transition: background 0.2s; z-index: 20; border-right: var(--border-style); }
.sidebar-resizer:hover, .sidebar-resizer:active { background: var(--accent-color); }
.explorer-header { height: 35px; display: flex; align-items: center; justify-content: space-between; padding: 0 12px; border-bottom: var(--border-style); flex-shrink: 0; }
.explorer-title { font-size: 0.65rem; font-weight: 900; opacity: 0.6; letter-spacing: 0.1em; }
.explorer-actions { display: flex; gap: 4px; }
.explorer-icon-btn { background: transparent; border: none; color: var(--text-color); opacity: 0.5; padding: 4px; cursor: pointer; border-radius: 4px; display: flex; align-items: center; justify-content: center; transition: 0.2s; }
.explorer-icon-btn:hover { opacity: 1; background: rgba(128,128,128,0.1); }
.danger-hover:hover { color: #f43f5e; }
.explorer-body { flex: 1; overflow-y: auto; padding-top: 10px; }

/* HIDDEN GROUP STYLES */
.hidden-group { border-top: 1px solid rgba(128,128,128,0.05); margin-top: 10px; }
.hidden-header { display: flex; align-items: center; gap: 8px; padding: 10px 12px; cursor: pointer; opacity: 0.35; transition: 0.2s; font-size: 0.65rem; font-weight: 950; }
.hidden-header:hover { opacity: 0.8; background: rgba(255,255,255,0.03); }
.hidden-label { letter-spacing: 0.08em; }
.hidden-content { display: flex; flex-direction: column; padding-bottom: 20px; }
.hidden-item { display: flex; align-items: center; gap: 8px; height: 28px; padding: 0 15px 0 34px; font-size: 0.75rem; opacity: 0.5; transition: 0.2s; cursor: pointer; }
.hidden-item:hover { opacity: 1; background: rgba(255,255,255,0.05); }
.hidden-name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.unhide-btn { background: transparent; border: none; padding: 4px; color: var(--accent-color); cursor: pointer; opacity: 0; transition: 0.2s; display: flex; }
.hidden-item:hover .unhide-btn { opacity: 1; }
.icon-folder { color: #fbbf24; }
.icon-file { color: #60a5fa; }

.explorer-root-label { display: flex; align-items: center; gap: 6px; padding: 4px 12px; cursor: pointer; font-size: 0.72rem; font-weight: 800; transition: background 0.2s; }
.explorer-root-label:hover { background: rgba(128,128,128,0.05); }
.explorer-folder-arrow { display: flex; align-items: center; width: 12px; opacity: 0.4; }
.root-icon { color: var(--accent-color); opacity: 0.8; }
.explorer-empty { padding: 40px 20px; text-align: center; opacity: 0.3; font-style: italic; font-size: 0.7rem; }
.open-folder-btn-minimal { margin-top: 15px; background: var(--accent-color); color: white; border: none; padding: 6px 15px; border-radius: 6px; font-weight: 800; font-size: 0.65rem; cursor: pointer; }
.explorer-footer { height: 28px; border-top: var(--border-style); display: flex; align-items: center; padding: 0 12px; gap: 6px; cursor: pointer; background: rgba(0,0,0,0.1); transition: background 0.2s; }
.explorer-footer:hover { background: rgba(99, 102, 241, 0.1); }
.footer-icon { color: var(--accent-color); }
.footer-branch { font-size: 0.65rem; font-weight: 800; opacity: 0.8; }
.editor-main-area { flex: 1; display: flex; flex-direction: column; overflow: hidden; }
.editor-tabs-bar { min-height: 35px; height: auto; background: rgba(0,0,0,0.1); display: flex; justify-content: space-between; align-items: flex-start; padding-right: 10px; border-bottom: var(--border-style); }
.tabs-scroll-area { flex: 1; display: flex; flex-wrap: wrap; overflow-x: visible; height: auto; }
.tabs-scroll-area::-webkit-scrollbar { display: none; }
.editor-tab { display: flex; align-items: center; gap: 10px; padding: 0 15px; height: 35px; border-right: var(--border-style); border-bottom: var(--border-style); background: rgba(0,0,0,0.05); cursor: pointer; transition: 0.2s; position: relative; flex-shrink: 0; }
.editor-tab.active { background: var(--container-bg); border-top: 2px solid var(--accent-color); height: 34px; }
.tab-name { font-size: 0.72rem; font-weight: 650; white-space: nowrap; opacity: 0.7; }
.active .tab-name { opacity: 1; }
.tab-close { font-size: 1.1rem; opacity: 0; transition: 0.2s; }
.editor-tab:hover .tab-close { opacity: 0.5; }
.tab-close:hover { opacity: 1; color: #f43f5e; }
.tab-bar-actions { display: flex; gap: 8px; margin-left: 10px; padding-top: 5px; }
.action-btn { background: transparent; border: none; color: var(--text-color); opacity: 0.4; padding: 4px; cursor: pointer; transition: 0.2s; display: flex; align-items: center; }
.action-btn:hover { opacity: 1; }
.action-btn.active { color: var(--accent-color); opacity: 1; }
.action-btn.disabled, .action-btn:disabled { opacity: 0.18 !important; cursor: not-allowed !important; pointer-events: none !important; }
.editor-view-area { flex: 1; display: flex; overflow: hidden; position: relative; }
.editor-pane { flex: 1; display: flex; flex-direction: column; overflow: hidden; }
.split-view .editor-pane:first-child { border-right: var(--border-style); }
.editor-pane.focused { box-shadow: inset 0 0 0 1px var(--accent-color); }
.pane-header { height: 28px; background: rgba(0,0,0,0.1); display: flex; align-items: center; padding: 0 10px; }
.tab-select { background: transparent; border: none; color: var(--text-color); font-size: 0.65rem; font-weight: 800; outline: none; }
.monaco-instance { width: 100%; height: 100%; }
.diff-editor-pane { flex: 1; width: 100%; height: 100%; }

/* Command Palette */
.palette-backdrop { position: fixed; top: 0; left: 0; right: 0; bottom: 0; background: rgba(0,0,0,0.4); display: flex; justify-content: center; padding-top: 10vh; z-index: 10000; }
.palette-container { width: 600px; max-width: 90%; background: var(--container-bg); border: 1px solid var(--accent-color); border-radius: 12px; box-shadow: 0 10px 40px rgba(0,0,0,0.6); display: flex; flex-direction: column; overflow: hidden; height: fit-content; max-height: 400px; }
.palette-input-wrapper { padding: 15px; border-bottom: 1px solid rgba(128,128,128,0.1); display: flex; align-items: center; gap: 12px; }
.palette-input { flex: 1; background: var(--input-bg); border: none; color: var(--text-color); font-size: 0.9rem; outline: none; padding: 6px; border-radius: 4px; }
.palette-results { overflow-y: auto; }
.palette-item { padding: 10px 15px; display: flex; align-items: center; gap: 12px; cursor: pointer; border-bottom: 1px solid rgba(128,128,128,0.05); transition: 0.2s; }
.palette-item:hover, .palette-item.active { background: rgba(99, 102, 241, 0.15); }
.file-info { display: flex; flex-direction: column; gap: 2px; }
.file-name { font-size: 0.85rem; font-weight: 700; color: var(--text-color); }
.file-path { font-size: 0.65rem; opacity: 0.4; }
.palette-icon { opacity: 0.5; display: flex; }
.search-sidebar-body { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden; padding: 8px; gap: 6px; }
.search-input-container { display: flex; gap: 4px; align-items: center; }
.search-content-input { flex: 1; min-width: 0; background: var(--input-bg); border: 1px solid rgba(128,128,128,0.25); border-radius: 4px; color: var(--text-color); padding: 4px 8px; font-size: 0.75rem; outline: none; }
.search-content-input:focus { border-color: var(--accent-color); }
.search-opt-btn { background: rgba(128,128,128,0.12); color: var(--text-color); border: 1px solid rgba(128,128,128,0.22); border-radius: 4px; min-width: 24px; height: 26px; font-size: 0.68rem; font-weight: 800; cursor: pointer; opacity: 0.7; transition: all 0.15s; }
.search-opt-btn:hover { opacity: 1; background: rgba(128,128,128,0.22); }
.search-opt-btn.active { background: var(--accent-color); color: #ffffff; border-color: var(--accent-color); opacity: 1; }
.search-btn { background: var(--accent-color); color: white; border: none; border-radius: 4px; width: 26px; height: 26px; display: flex; align-items: center; justify-content: center; cursor: pointer; flex-shrink: 0; }
.search-btn:disabled { opacity: 0.5; cursor: not-allowed; }
.search-filter-row { display: flex; }
.search-include-input { flex: 1; min-width: 0; background: var(--input-bg); border: 1px solid rgba(128,128,128,0.2); border-radius: 4px; color: var(--text-color); padding: 3px 8px; font-size: 0.7rem; outline: none; opacity: 0.85; }
.search-include-input:focus { border-color: var(--accent-color); opacity: 1; }
.search-summary-bar { display: flex; align-items: center; justify-content: space-between; font-size: 0.68rem; opacity: 0.7; padding: 2px 4px; border-bottom: 1px solid rgba(128,128,128,0.15); }
.search-truncated-badge { background: rgba(245,158,11,0.2); color: #f59e0b; padding: 1px 6px; border-radius: 999px; font-weight: 800; font-size: 0.65rem; }
.search-error-banner { font-size: 0.72rem; color: #f43f5e; background: rgba(244,63,94,0.12); border: 1px solid rgba(244,63,94,0.3); border-radius: 6px; padding: 6px 8px; }
.search-results-list { flex: 1; min-height: 0; overflow-y: auto; display: flex; flex-direction: column; gap: 6px; padding-bottom: 12px; }
.no-results { text-align: center; opacity: 0.5; font-size: 0.74rem; margin-top: 20px; padding: 0 8px; }
.search-file-group { flex-shrink: 0; display: flex; flex-direction: column; border-radius: 6px; background: rgba(128,128,128,0.05); border: 1px solid rgba(128,128,128,0.12); }
.search-file-header { flex-shrink: 0; display: flex; align-items: center; gap: 5px; padding: 5px 7px; cursor: pointer; user-select: none; font-size: 0.72rem; background: rgba(128,128,128,0.08); border-radius: 5px 5px 0 0; }
.search-file-header:hover { background: rgba(128,128,128,0.15); }
.search-chevron { font-family: monospace; font-size: 0.68rem; opacity: 0.6; width: 10px; text-align: center; flex-shrink: 0; }
.search-file-name { font-weight: 700; color: var(--text-color); white-space: nowrap; }
.search-file-dir { font-size: 0.66rem; opacity: 0.5; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1; min-width: 0; }
.search-file-count { font-size: 0.64rem; font-weight: 800; background: rgba(99,102,241,0.18); color: var(--accent-color); padding: 1px 6px; border-radius: 999px; flex-shrink: 0; margin-left: auto; }
.search-file-matches { flex-shrink: 0; display: flex; flex-direction: column; padding: 2px 0; }
.search-result-line { flex-shrink: 0; display: flex; align-items: baseline; gap: 8px; padding: 4px 8px 4px 18px; cursor: pointer; font-family: 'Fira Code', Consolas, monospace; font-size: 0.71rem; line-height: 1.4; transition: background 0.12s; }
.search-result-line:hover { background: rgba(99,102,241,0.14); }
.line-number { color: var(--accent-color); font-weight: 800; flex-shrink: 0; min-width: 24px; text-align: right; font-size: 0.68rem; opacity: 0.85; }
.content-preview { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; opacity: 0.85; }
:deep(.search-match-hl) { background: rgba(250, 204, 21, 0.35); color: inherit; border-radius: 2px; padding: 0 1px; font-weight: 700; }

.explorer-icon-btn.is-refreshing { color: var(--accent-color); opacity: 1; }
.explorer-icon-btn.is-refreshing :deep(svg) { animation: spin 0.6s linear infinite; }
.spinner-small { width: 12px; height: 12px; border: 2px solid rgba(255,255,255,0.3); border-top-color: white; border-radius: 50%; animation: spin 0.6s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }

/* Custom Jump Highlight */
.custom-jump-highlight {
    background-color: rgba(99, 102, 241, 0.35) !important;
    transition: background-color 0.5s ease-out;
}

.editor-tab.is-temp .tab-name {
  font-style: italic;
  opacity: 0.8;
}

.fn-symbol { font-family: serif; font-size: 1.2rem; font-weight: bold; color: var(--accent-color); opacity: 0.9; }
.palette-count { font-size: 0.75rem; opacity: 0.5; padding: 2px 6px; border-radius: 4px; background: rgba(255,255,255,0.08); }
.palette-exclude-wrapper {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 14px;
  border-bottom: 1px solid rgba(128,128,128,0.14);
  background: rgba(128,128,128,0.05);
}
.palette-exclude-label {
  font-size: 0.68rem;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  opacity: 0.6;
  width: 56px;
  flex-shrink: 0;
}
.palette-exclude-input {
  flex: 1;
  min-width: 0;
  background: transparent;
  border: none;
  color: var(--text-color);
  font-size: 0.76rem;
  outline: none;
  opacity: 0.9;
}
.fn-badge { font-size: 0.65rem; font-weight: 800; text-transform: uppercase; background: rgba(226, 122, 0, 0.2); color: #e27a00; padding: 2px 6px; border-radius: 4px; border: 1px solid rgba(226, 122, 0, 0.4); flex-shrink: 0; }
.fn-name { display: flex; align-items: center; gap: 8px; font-weight: 700; color: var(--text-color); }
.fn-line-tag { font-size: 0.65rem; font-weight: 600; opacity: 0.6; color: var(--accent-color); }
.fn-preview { font-family: monospace; font-size: 0.7rem; opacity: 0.55; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 500px; }
.palette-empty { padding: 30px; text-align: center; opacity: 0.5; font-size: 0.85rem; }

/* Editor Toast Notification */
.monaco-paste-host { flex: 1; min-height: 0; width: 100%; height: 100%; display: flex; flex-direction: column; }
.large-paste-backdrop {
  position: fixed;
  inset: 0;
  z-index: 20000;
  background: rgba(0, 0, 0, 0.58);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: all;
  user-select: none;
}
.large-paste-modal {
  width: 380px;
  max-width: 90vw;
  padding: 20px 22px;
  border-radius: 14px;
  background: var(--container-bg, #1e1e2e);
  color: var(--text-color, #ffffff);
  border: 1px solid rgba(128, 128, 128, 0.28);
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.5);
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.large-paste-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.large-paste-title {
  font-size: 0.92rem;
  font-weight: 800;
}
.large-paste-mode-badge {
  font-size: 0.68rem;
  font-weight: 800;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(99, 102, 241, 0.18);
  color: var(--accent-color, #818cf8);
}
.large-paste-progress-track {
  width: 100%;
  height: 10px;
  border-radius: 999px;
  background: rgba(128, 128, 128, 0.2);
  overflow: hidden;
}
.large-paste-progress-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--accent-color, #6366f1), #10b981);
  transition: width 0.08s linear;
}
.large-paste-meta {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 0.78rem;
  font-family: 'Fira Code', Consolas, monospace;
}
.large-paste-percent {
  font-weight: 800;
  color: var(--accent-color, #818cf8);
}
.large-paste-size {
  opacity: 0.72;
}
.large-paste-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 4px;
}
.large-paste-cancel-btn {
  background: rgba(244, 63, 94, 0.14);
  border: 1px solid rgba(244, 63, 94, 0.45);
  color: #f43f5e;
  padding: 6px 16px;
  border-radius: 8px;
  font-size: 0.78rem;
  font-weight: 800;
  cursor: pointer;
  transition: background 0.15s;
}
.large-paste-cancel-btn:hover {
  background: rgba(244, 63, 94, 0.26);
}
.editor-toast {
  position: fixed;
  bottom: 28px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 20px;
  border-radius: 10px;
  font-size: 0.85rem;
  font-weight: 600;
  z-index: 9999;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.4);
  background: rgba(24, 24, 37, 0.9);
  border: 1px solid rgba(255, 255, 255, 0.15);
  color: #fff;
  pointer-events: none;
}
.editor-toast.success { border-color: #10b981; box-shadow: 0 10px 30px rgba(16, 185, 129, 0.25); }
.editor-toast.warn, .editor-toast.error { border-color: #f43f5e; box-shadow: 0 10px 30px rgba(244, 63, 94, 0.25); }
.toast-fade-enter-active, .toast-fade-leave-active { transition: all 0.3s cubic-bezier(0.16, 1, 0.3, 1); }
.toast-fade-enter-from { opacity: 0; transform: translate(-50%, 20px) scale(0.95); }
.toast-fade-leave-to { opacity: 0; transform: translate(-50%, -10px) scale(0.95); }

/* Usages Palette Styling */
.usages-symbol { font-size: 1.2rem; color: var(--accent-color); font-weight: bold; }
.usage-badge { background: var(--accent-color); color: white; font-size: 0.65rem; font-weight: 800; padding: 2px 6px; border-radius: 4px; font-family: monospace; flex-shrink: 0; }
.usage-name { font-family: monospace; font-size: 0.8rem; }

/* Excel & MD Buttons */
.excel-btn.active { color: #10b981 !important; opacity: 1 !important; }
.md-badge { font-size: 0.62rem; font-weight: 900; letter-spacing: 0.03em; padding: 1px 4px; border-radius: 4px; border: 1px solid currentColor; line-height: 1.1; }

/* Editor Status Footer */
.editor-footer {
  height: 26px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 12px;
  border-top: var(--border-style);
  background: rgba(0, 0, 0, 0.14);
  font-size: 0.68rem;
  color: var(--text-color);
  flex-shrink: 0;
  gap: 12px;
}
.editor-footer-left { display: flex; align-items: center; min-width: 0; flex: 1; }
.footer-file-path { opacity: 0.65; font-family: Consolas, monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.editor-footer-right { display: flex; align-items: center; gap: 14px; flex-shrink: 0; }
.footer-meta-item { opacity: 0.65; font-weight: 600; }
.footer-encoding-btn {
  background: rgba(99, 102, 241, 0.14);
  border: 1px solid rgba(99, 102, 241, 0.35);
  color: var(--accent-color);
  font-size: 0.66rem;
  font-weight: 800;
  padding: 1px 8px;
  border-radius: 4px;
  cursor: pointer;
  transition: all 0.15s;
}
.footer-encoding-btn:hover { background: var(--accent-color); color: #ffffff; }

/* Encoding Modal */
.encoding-modal {
  width: 360px;
  max-width: 92%;
  background: var(--container-bg);
  border: 1px solid var(--accent-color);
  border-radius: 12px;
  padding: 16px;
  box-shadow: 0 14px 40px rgba(0, 0, 0, 0.55);
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.encoding-modal-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 0.9rem;
  font-weight: 800;
  color: var(--text-color);
}
.encoding-close-btn { background: transparent; border: none; color: var(--text-color); font-size: 1.2rem; cursor: pointer; opacity: 0.6; }
.encoding-close-btn:hover { opacity: 1; }
.encoding-modal-sub { font-size: 0.75rem; opacity: 0.75; color: var(--text-color); }
.encoding-options-list { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.encoding-option-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  border-radius: 7px;
  border: 1px solid rgba(128, 128, 128, 0.2);
  font-size: 0.75rem;
  font-weight: 600;
  color: var(--text-color);
  cursor: pointer;
  transition: all 0.15s;
}
.encoding-option-item:hover { background: rgba(99, 102, 241, 0.08); }
.encoding-option-item.selected { border-color: var(--accent-color); background: rgba(99, 102, 241, 0.15); color: var(--accent-color); }
.encoding-modal-actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 4px; }
.enc-btn { padding: 6px 14px; border-radius: 7px; font-size: 0.75rem; font-weight: 700; cursor: pointer; border: 1px solid transparent; }
.enc-btn.secondary { background: rgba(128, 128, 128, 0.12); color: var(--text-color); border-color: rgba(128, 128, 128, 0.25); }
.enc-btn.primary { background: var(--accent-color); color: #ffffff; }

/* Excel Mode View */
.excel-mode-view { flex: 1; display: flex; flex-direction: column; overflow: hidden; outline: none; background: var(--container-bg); }
.excel-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 6px 12px;
  border-bottom: var(--border-style);
  background: rgba(16, 185, 129, 0.06);
  gap: 8px;
  flex-shrink: 0;
}
.excel-toolbar-left { display: flex; align-items: center; gap: 10px; }
.excel-mode-pill { font-size: 0.65rem; font-weight: 900; letter-spacing: 0.06em; color: #10b981; background: rgba(16, 185, 129, 0.15); border: 1px solid rgba(16, 185, 129, 0.35); padding: 2px 8px; border-radius: 5px; }
.excel-stats { font-size: 0.7rem; opacity: 0.65; font-weight: 600; }
.excel-toolbar-actions { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
.excel-tool-btn {
  background: rgba(128, 128, 128, 0.1);
  border: 1px solid rgba(128, 128, 128, 0.22);
  color: var(--text-color);
  font-size: 0.7rem;
  font-weight: 700;
  padding: 3px 9px;
  border-radius: 6px;
  cursor: pointer;
  transition: all 0.15s;
}
.excel-tool-btn:hover { background: rgba(128, 128, 128, 0.2); }
.excel-tool-btn.accent { background: var(--accent-color); color: #ffffff; border-color: var(--accent-color); }

.excel-empty-state { flex: 1; display: flex; align-items: center; justify-content: center; padding: 24px; cursor: pointer; }
.excel-empty-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 32px 44px;
  border: 2px dashed rgba(16, 185, 129, 0.35);
  border-radius: 12px;
  text-align: center;
}
.excel-empty-title { font-size: 0.9rem; font-weight: 800; color: #10b981; }
.excel-empty-sub { font-size: 0.75rem; opacity: 0.65; margin-bottom: 4px; }

.excel-table-scroll { flex: 1; overflow: auto; }
.excel-table { border-collapse: collapse; width: max-content; min-width: 100%; font-family: Consolas, monospace; font-size: 12.5px; }
.excel-corner-cell,
.excel-col-header,
.excel-row-header {
  background: rgba(128, 128, 128, 0.1);
  border: 1px solid rgba(128, 128, 128, 0.22);
  color: var(--text-color);
  opacity: 0.7;
  font-size: 11px;
  font-weight: 700;
  text-align: center;
  user-select: none;
  padding: 4px 8px;
}
.excel-corner-cell,
.excel-row-header { width: 38px; min-width: 38px; cursor: pointer; transition: background 0.12s, color 0.12s; }
.excel-row-header:hover { background: rgba(99, 102, 241, 0.14); opacity: 1; }
.excel-cell-badge {
  font-size: 0.72rem;
  font-weight: 800;
  font-family: Consolas, monospace;
  padding: 2px 8px;
  border-radius: 4px;
  background: rgba(99, 102, 241, 0.18);
  color: var(--accent-color);
  border: 1px solid rgba(99, 102, 241, 0.35);
}
.excel-row-header.selected { background: var(--accent-color) !important; color: #ffffff !important; opacity: 1; }
.excel-row-header.focused {
  background: rgba(99, 102, 241, 0.24) !important;
  color: var(--accent-color) !important;
  opacity: 1;
  box-shadow: inset -2px 0 0 var(--accent-color);
}
.excel-col-header { cursor: pointer; transition: background 0.12s, color 0.12s; }
.excel-col-header:hover { background: rgba(99, 102, 241, 0.14); opacity: 1; }
.excel-col-header.selected { background: var(--accent-color) !important; color: #ffffff !important; opacity: 1; }
.excel-col-header.focused {
  background: rgba(99, 102, 241, 0.24) !important;
  color: var(--accent-color) !important;
  opacity: 1;
  box-shadow: inset 0 -2px 0 var(--accent-color);
}
.excel-cell.crosshair-cell { background: rgba(99, 102, 241, 0.055); }
.excel-cell.col-selected { background: rgba(99, 102, 241, 0.12); box-shadow: inset 1px 0 rgba(99, 102, 241, 0.35), inset -1px 0 rgba(99, 102, 241, 0.35); }
.excel-cell.active-cell {
  background: rgba(99, 102, 241, 0.14);
  box-shadow: inset 0 0 0 2px var(--accent-color);
  position: relative;
  z-index: 1;
}
.excel-tool-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.excel-context-menu {
  position: fixed;
  z-index: 10050;
  min-width: 155px;
  padding: 4px;
  border-radius: 8px;
  background: var(--container-bg);
  border: 1px solid rgba(128, 128, 128, 0.3);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.45);
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.excel-ctx-item {
  border: none;
  background: transparent;
  color: var(--text-color);
  text-align: left;
  padding: 6px 10px;
  border-radius: 5px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.excel-ctx-item:hover { background: rgba(99, 102, 241, 0.16); }
.excel-ctx-item.danger { color: #f43f5e; }
.excel-ctx-item.danger:hover { background: rgba(244, 63, 94, 0.15); }
.excel-table thead th { position: sticky; top: 0; z-index: 2; background: var(--container-bg); }
.excel-table tr.excel-data-row { height: 28px; }
.excel-table tr.excel-spacer-row td { padding: 0; border: none; background: transparent; }
.excel-table tr.is-header-row .excel-cell-input,
.excel-table tr.is-header-row .excel-cell-text { font-weight: 800; background: rgba(99, 102, 241, 0.08); }
.excel-cell { border: 1px solid rgba(128, 128, 128, 0.2); padding: 0; min-width: 120px; height: 28px; box-sizing: border-box; }
.excel-cell-text {
  width: 100%;
  min-width: 120px;
  max-width: 360px;
  height: 28px;
  line-height: 28px;
  padding: 0 8px;
  box-sizing: border-box;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  user-select: none;
  cursor: cell;
}
.excel-cell-input {
  width: 100%;
  min-width: 120px;
  height: 28px;
  box-sizing: border-box;
  border: none;
  outline: none;
  background: transparent;
  color: var(--text-color);
  font-family: inherit;
  font-size: inherit;
  padding: 0 8px;
}
.excel-cell-input:focus { background: rgba(99, 102, 241, 0.14); box-shadow: inset 0 0 0 1px var(--accent-color); }
</style>

<style>
/* Monaco Editor Rainbow CSV Column Styling - Global (Unscoped) */
.monaco-editor .csv-col-0 { color: #E5C07B !important; font-weight: 500; }
.monaco-editor .csv-col-1 { color: #61AFEF !important; font-weight: 500; }
.monaco-editor .csv-col-2 { color: #98C379 !important; font-weight: 500; }
.monaco-editor .csv-col-3 { color: #C678DD !important; font-weight: 500; }
.monaco-editor .csv-col-4 { color: #E06C75 !important; font-weight: 500; }
.monaco-editor .csv-col-5 { color: #56B6C2 !important; font-weight: 500; }
.monaco-editor .csv-col-6 { color: #D19A66 !important; font-weight: 500; }
.monaco-editor .csv-col-7 { color: #E57CBE !important; font-weight: 500; }
.monaco-editor .csv-col-8 { color: #70C0BA !important; font-weight: 500; }
.monaco-editor .csv-col-9 { color: #CE9178 !important; font-weight: 500; }
.monaco-editor .csv-delim { color: #888888 !important; opacity: 0.55; font-weight: 700; }

/* Light Theme overrides */
.theme-light .monaco-editor .csv-col-0, .vs .csv-col-0 { color: #B58900 !important; }
.theme-light .monaco-editor .csv-col-1, .vs .csv-col-1 { color: #0277BD !important; }
.theme-light .monaco-editor .csv-col-2, .vs .csv-col-2 { color: #2E7D32 !important; }
.theme-light .monaco-editor .csv-col-3, .vs .csv-col-3 { color: #7B1FA2 !important; }
.theme-light .monaco-editor .csv-col-4, .vs .csv-col-4 { color: #C62828 !important; }
.theme-light .monaco-editor .csv-col-5, .vs .csv-col-5 { color: #00838F !important; }
.theme-light .monaco-editor .csv-col-6, .vs .csv-col-6 { color: #E65100 !important; }
.theme-light .monaco-editor .csv-col-7, .vs .csv-col-7 { color: #AD1457 !important; }
.theme-light .monaco-editor .csv-col-8, .vs .csv-col-8 { color: #00695C !important; }
.theme-light .monaco-editor .csv-col-9, .vs .csv-col-9 { color: #4E342E !important; }
.theme-light .monaco-editor .csv-delim, .vs .csv-delim { color: #9E9E9E !important; opacity: 0.7; }
</style>
