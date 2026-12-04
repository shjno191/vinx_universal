import { ref, computed, watch, nextTick } from 'vue';
import {
  triggerOpenDiff,
  triggerEditorReload,
  useFileSystem
} from '@vinx/sdk';
import { alignCsv } from '../utils/csv-helper';

export interface Tab {
  id: string;
  name: string;
  content: string;
  language: string;
  path?: string;
  encoding?: string;
  isModified?: boolean;
  isDiff?: boolean;
  diffData?: { original: string; modified: string };
  pane?: 'left' | 'right';
  isTemp?: boolean;
  rawCsvContent?: string;
  isCsvFormatted?: boolean;
  isExcelMode?: boolean;
  excelUndoStack?: string[];
  excelRedoStack?: string[];
}

export function useEditorTabs() {
  const { readFileWithEncoding, writeFileWithEncoding } = useFileSystem();

  // --- State ---
  const tabs = ref<Tab[]>([
    { id: '1', name: 'untitled.s', content: '', language: 'boi-script', pane: 'left', encoding: 'UTF-8' }
  ]);
  const activeTabIdLeft = ref('1');
  const activeTabIdRight = ref('');
  const focusedPane = ref<'left' | 'right'>('left');
  const showSplit = ref(false);
  const syncScroll = ref(false);

  // --- Computed ---
  const activeTabLeft = computed(() => tabs.value.find(t => t.id === activeTabIdLeft.value) || tabs.value.find(t => t.pane === 'left' || !t.pane));
  const activeTabRight = computed(() => tabs.value.find(t => t.id === activeTabIdRight.value) || tabs.value.find(t => t.pane === 'right'));

  const tabsLeft = computed(() => tabs.value.filter(t => !t.pane || t.pane === 'left'));
  const tabsRight = computed(() => tabs.value.filter(t => t.pane === 'right'));

  const currentActiveId = computed({
    get: () => focusedPane.value === 'left' ? activeTabIdLeft.value : (activeTabIdRight.value || activeTabIdLeft.value),
    set: (val: string) => {
      if (focusedPane.value === 'left' || !showSplit.value) {
        activeTabIdLeft.value = val;
      } else {
        activeTabIdRight.value = val;
      }
    }
  });

  // --- Methods ---
  let untitledCounter = 0;
  const addTab = (
    name?: string,
    content = '',
    language = 'boi-script',
    path?: string,
    pane: 'left' | 'right' = 'left',
    isTemp: boolean = false,
    encoding: string = 'UTF-8'
  ) => {
    let finalName = name;
    if (!finalName || finalName === 'untitled.s') {
        finalName = untitledCounter === 0 ? 'untitled.s' : `untitled${untitledCounter}.s`;
        untitledCounter++;
    }

    const id = Date.now().toString() + Math.random();
    tabs.value.push({ id, name: finalName, content, language, path, pane, isTemp, encoding });
    if (pane === 'left') {
        activeTabIdLeft.value = id;
    } else {
        activeTabIdRight.value = id;
    }
    focusedPane.value = pane;
    return id;
  };

  const removeTab = (id: string) => {
    const i = tabs.value.findIndex(t => t.id === id);
    if (i === -1) return;
    tabs.value.splice(i, 1);
    if (tabs.value.length > 0 && currentActiveId.value === id) {
      const remaining = tabs.value.filter(t => t.pane === (focusedPane.value === 'left' ? 'left' : 'right') || !t.pane);
      currentActiveId.value = remaining.length > 0 ? remaining[Math.max(0, remaining.length - 1)].id : '';
    }
    if (activeTabIdRight.value === id) activeTabIdRight.value = '';
    
    // Check if right pane is empty after remove
    if (tabs.value.filter(t => t.pane === 'right').length === 0) {
        showSplit.value = false;
    }
  };

  const closeAllTabs = () => {
    tabs.value = [];
    activeTabIdLeft.value = '';
    activeTabIdRight.value = '';
    showSplit.value = false;
  };

  const moveToPane = (tabId: string, pane: 'left' | 'right') => {
    const tab = tabs.value.find(t => t.id === tabId);
    if (!tab) return;
    tab.pane = pane;
    
    if (pane === 'left') {
      activeTabIdLeft.value = tabId;
      if (activeTabIdRight.value === tabId) {
        const remainingRight = tabs.value.filter(t => t.pane === 'right' && t.id !== tabId);
        activeTabIdRight.value = remainingRight.length > 0 ? remainingRight[remainingRight.length - 1].id : '';
      }
    } else {
      activeTabIdRight.value = tabId;
      if (activeTabIdLeft.value === tabId) {
        const remainingLeft = tabs.value.filter(t => (t.pane === 'left' || !t.pane) && t.id !== tabId);
        activeTabIdLeft.value = remainingLeft.length > 0 ? remainingLeft[remainingLeft.length - 1].id : '';
      }
      showSplit.value = true;
    }
    focusedPane.value = pane;

    // Check if right pane is empty after move
    const rightCount = tabs.value.filter(t => t.pane === 'right').length;
    if (rightCount === 0) {
        showSplit.value = false;
    }
  };

  const openFileByPath = async (path: string, isTemp: boolean = false) => {
    try {
      const existing = tabs.value.find(t => t.path === path);
      if (existing) {
        if (!isTemp) existing.isTemp = false;
        currentActiveId.value = existing.id;
        return;
      }

      const { content, encoding } = await readFileWithEncoding(path);
      const name = path.split(/[/\\]/).pop() || path;
      const ext = path.split('.').pop() || '';
      
      // Second check to prevent race conditions on double-click
      const existingAfterRead = tabs.value.find(t => t.path === path);
      if (existingAfterRead) {
        if (!isTemp) existingAfterRead.isTemp = false;
        currentActiveId.value = existingAfterRead.id;
        return existingAfterRead.id;
      }
      
      if (isTemp) {
        const existingTemp = tabs.value.find(t => t.isTemp && t.pane === focusedPane.value);
        if (existingTemp) {
           removeTab(existingTemp.id);
        }
      }

      let initialContent = content;
      const isCsv = ext.toLowerCase() === 'csv' || ext.toLowerCase() === 'tsv';
      if (isCsv && initialContent) {
        try {
          initialContent = alignCsv(initialContent).text;
        } catch (_) {}
      }

      const id = addTab(name, initialContent, getFileLanguage(ext), path, focusedPane.value, isTemp, encoding || 'UTF-8');
      if (isCsv) {
        const added = tabs.value.find(t => t.id === id);
        if (added) {
          added.rawCsvContent = content;
          added.isCsvFormatted = true;
        }
      }
      return id;
    } catch (e) {
      console.error('[EditorTabs] Failed to open file:', e);
    }
  };

  const getFileLanguage = (ext: string): string => {
    const m: Record<string, string> = {
      ts: 'typescript', js: 'javascript', vue: 'html', rs: 'rust',
      py: 'python', json: 'json', md: 'markdown', css: 'css',
      html: 'html', sql: 'sql', s: 'boi-script', csv: 'csv', tsv: 'csv',
      java: 'java'
    };
    return m[ext.toLowerCase()] || 'plaintext';
  };

  const saveCurrentFile = async () => {
    const curTab = focusedPane.value === 'left' ? activeTabLeft.value : activeTabRight.value;
    if (!curTab || !curTab.path || curTab.isDiff) return;

    try {
      await writeFileWithEncoding(curTab.path, curTab.content, curTab.encoding || 'UTF-8');
      curTab.isModified = false;

      // Visual feedback
      const originalName = curTab.name;
      if (!originalName.includes('(Saved)')) {
        curTab.name = `${originalName} (Saved)`;
        setTimeout(() => { curTab.name = originalName; }, 1500);
      }
      return true;
    } catch (e) {
      console.error('[EditorTabs] Save failed:', e);
      return false;
    }
  };

  // --- Watchers ---
  watch(triggerEditorReload, async () => {
    for (const tab of tabs.value) {
      if (tab.path && !tab.isDiff) {
        try {
          const { content, encoding } = await readFileWithEncoding(tab.path);
          tab.content = content;
          tab.encoding = encoding || 'UTF-8';
        } catch (e) {
          console.warn(`[EditorTabs] Failed to reload ${tab.path}:`, e);
        }
      }
    }
  });

  watch(triggerOpenDiff, (val) => {
    if (!val) return;
    const { path, name, original, modified, label } = val;
    const tabId = `diff-${path}-${label}`;
    const existing = tabs.value.find(t => t.id === tabId);

    if (existing) {
      activeTabIdLeft.value = existing.id;
      focusedPane.value = 'left';
    } else {
      const newTab: Tab = {
        id: tabId,
        name: `${name} (${label})`,
        content: modified,
        language: getFileLanguage(path.split('.').pop() || ''),
        path: path,
        isDiff: true,
        diffData: { original, modified },
        pane: 'left'
      };
      tabs.value.push(newTab);
      activeTabIdLeft.value = newTab.id;
      focusedPane.value = 'left';
    }
    nextTick(() => { triggerOpenDiff.value = null; });
  });

  return {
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
  };
}
