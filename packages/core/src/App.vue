<script setup lang="ts">
import { onMounted, onUnmounted, watch, ref as vueRef, computed, nextTick } from "vue";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { useAppShell } from "./composables/useAppShell";
import { 
  projectRootPath, 
  gitTabRepoPath, 
  triggerCloseModals, 
  showSettingsTrigger,
  isGlobalSmoking,
  chillSettings,
  globalShortcuts,
  requestNavigateTab,
  enqueueEditorDropPaths,
  enqueueSqlHelperLogPath,
  matchShortcut,
  Icons
} from "@vinx/sdk";
import { usePluginManager } from "./utils/plugin-manager";
import { routeDroppedFiles } from "./utils/drop-router";

// Components
import SettingsTab from "./components/SettingsTab.vue";
import Cigarette from "./components/Cigarette.vue";
import GlobalLoading from "./components/GlobalLoading.vue";

const { loadPlugins, plugins } = usePluginManager();

const {
  currentTab,
  allTabs,
  currentTheme,
  showSettingsModal,
  initializedTabs,
  applyTheme,
  loadSettings,
  saveSettings,
  checkForUpdates
} = useAppShell();

const settingsRef = vueRef<any>(null);

// --- Tabs Palette state ---
const showTabsPalette = vueRef(false);
const tabsPaletteQuery = vueRef('');
const tabsPaletteInput = vueRef<HTMLInputElement | null>(null);
const tabsPaletteSelectedIndex = vueRef(0);

const filteredTabs = computed(() => {
    if (!tabsPaletteQuery.value) return allTabs.value;
    const q = tabsPaletteQuery.value.toLowerCase();
    return allTabs.value.filter(t => t.toLowerCase().includes(q));
});

watch(showTabsPalette, (val) => {
    if (val) {
        tabsPaletteQuery.value = '';
        tabsPaletteSelectedIndex.value = 0;
        nextTick(() => {
            if (tabsPaletteInput.value) {
                tabsPaletteInput.value.focus();
                tabsPaletteInput.value.select();
            }
        });
    }
});

const handleTabsPaletteKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
        e.preventDefault();
        tabsPaletteSelectedIndex.value = (tabsPaletteSelectedIndex.value + 1) % filteredTabs.value.length;
    } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        tabsPaletteSelectedIndex.value = (tabsPaletteSelectedIndex.value - 1 + filteredTabs.value.length) % filteredTabs.value.length;
    } else if (e.key === 'Enter') {
        e.preventDefault();
        if (filteredTabs.value[tabsPaletteSelectedIndex.value]) {
            currentTab.value = filteredTabs.value[tabsPaletteSelectedIndex.value];
            showTabsPalette.value = false;
        }
    } else if (e.key === 'Escape') {
        e.preventDefault();
        showTabsPalette.value = false;
    }
};

// Global Key Listeners
const handleGlobalKeyDown = (e: KeyboardEvent) => {
  if (e.key === "Escape") {
    showSettingsModal.value = false;
    triggerCloseModals.value++;
    // Blur inputs
    const activeEl = document.activeElement;
    if (activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA')) {
      (activeEl as HTMLElement).blur();
    }
  }

  // Keyboard Shortcuts Check
  const shortcuts = globalShortcuts.value;
  
  // Settings shortcut
  if (matchShortcut(e, shortcuts.open_settings || 'ctrl+shift+s')) {
    e.preventDefault();
    e.stopPropagation();
    showSettingsModal.value = true;
    showSettingsTrigger.value = { category: currentTab.value === 'Translate' ? 'translate' : 'general' };
    return;
  }

  // Quick Open App Tabs
  if (matchShortcut(e, shortcuts.quick_open_tabs || 'ctrl+~')) {
    e.preventDefault();
    e.stopPropagation();
    showTabsPalette.value = true;
    return;
  }

  // Tab switching shortcuts (Global)
  if (matchShortcut(e, shortcuts.prev_tab || 'ctrl+shift+[')) {
    e.preventDefault();
    e.stopPropagation();
    const idx = allTabs.value.indexOf(currentTab.value);
    currentTab.value = allTabs.value[(idx - 1 + allTabs.value.length) % allTabs.value.length];
    return;
  }
  if (matchShortcut(e, shortcuts.next_tab || 'ctrl+shift+]')) {
    e.preventDefault();
    e.stopPropagation();
    const idx = allTabs.value.indexOf(currentTab.value);
    currentTab.value = allTabs.value[(idx + 1) % allTabs.value.length];
    return;
  }

  // Input-aware shortcuts
  const activeEl = document.activeElement;
  
  // Chill smoke logic
  // Only trigger if we are focused on the body or not in an input, to avoid breaking editor spaces.
  if (activeEl?.tagName === 'BODY') {
    if (e.code === 'Space' && !e.ctrlKey && !e.altKey && !e.shiftKey) {
      e.preventDefault();
      isGlobalSmoking.value = true;
    }
  }
};

const handleGlobalKeyUp = (e: KeyboardEvent) => {
  if (e.code === 'Space') isGlobalSmoking.value = false;
};

const isDraggingExternalFile = vueRef(false);

const handleDroppedPaths = async (paths: string[]) => {
  if (!paths || paths.length === 0) return;

  const routed = routeDroppedFiles(paths);
  if (routed.sqlLogPath) {
    enqueueSqlHelperLogPath(routed.sqlLogPath);
    if (allTabs.value.includes("SQL-Helper")) {
      initializedTabs["SQL-Helper"] = true;
      currentTab.value = "SQL-Helper";
    }
    await nextTick();
    window.dispatchEvent(new CustomEvent("vinx:sql-drop-log"));
  }

  if (routed.editorPaths.length > 0) {
    enqueueEditorDropPaths(routed.editorPaths);
    if (!routed.sqlLogPath && allTabs.value.includes("Editor")) {
      initializedTabs["Editor"] = true;
      currentTab.value = "Editor";
    }
    await nextTick();
    window.dispatchEvent(new CustomEvent("vinx:editor-drop-files"));
  }
};

const handleGlobalDragOver = (e: DragEvent) => {
  e.preventDefault();
  if (e.dataTransfer) {
    e.dataTransfer.dropEffect = 'copy';
  }
};

const handleGlobalDrop = async (e: DragEvent) => {
  e.preventDefault();
  isDraggingExternalFile.value = false;
  if (currentTab.value === "Compare") return;

  const files = e.dataTransfer?.files;
  if (!files || files.length === 0) return;

  const paths: string[] = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i] as any;
    if (f?.path && typeof f.path === "string") {
      paths.push(f.path);
    }
  }
  if (paths.length > 0) {
    await handleDroppedPaths(paths);
  }
};


// Persistence Watchers
watch([projectRootPath, gitTabRepoPath], async ([root, git]) => {
  await saveSettings({ last_project_root: root, last_git_repo: git });
});
watch(showSettingsTrigger, (val) => {
  if (val?.category) showSettingsModal.value = true;
});
watch(requestNavigateTab, (tab) => {
  if (tab && allTabs.value.includes(tab)) {
    currentTab.value = tab;
    requestNavigateTab.value = '';
  }
});

let unlistenGlobalDrop: (() => void) | null = null;
let unlistenExternalDrop: (() => void) | null = null;

onMounted(async () => {
  // Load plugins dynamically
  await loadPlugins();
  
  // Register plugins as tabs
  allTabs.value = plugins.value.map(p => p.name);
  
  // Set default tab if empty
  if (!currentTab.value && allTabs.value.length > 0) {
    currentTab.value = allTabs.value[0];
  }
  
  loadSettings();
  checkForUpdates();
  window.addEventListener("keydown", handleGlobalKeyDown, true);
  window.addEventListener("keyup", handleGlobalKeyUp, true);
  window.addEventListener("dragover", handleGlobalDragOver, false);
  window.addEventListener("dragenter", handleGlobalDragOver, false);
  window.addEventListener("drop", handleGlobalDrop, false);

  try {
    const appWindow = getCurrentWebviewWindow();
    unlistenGlobalDrop = await appWindow.onDragDropEvent((event) => {
      if (event.payload.type === "enter" || event.payload.type === "over") {
        if (currentTab.value !== "Compare") {
          isDraggingExternalFile.value = true;
        }
        return;
      }
      if (event.payload.type === "leave") {
        isDraggingExternalFile.value = false;
        return;
      }
      if (event.payload.type !== "drop") return;
      isDraggingExternalFile.value = false;
      if (currentTab.value === "Compare") return;

      const paths = event.payload.paths || [];
      if (paths.length === 0) return;

      void handleDroppedPaths(paths);
    });
  } catch (err) {
    console.warn("[App] Tauri global drag-drop listener unavailable:", err);
  }

  try {
    unlistenExternalDrop = await listen<string[]>("external-file-drop", (event) => {
      const paths = Array.isArray(event.payload) ? event.payload : [];
      if (paths.length > 0) {
        void handleDroppedPaths(paths);
      }
    });
  } catch (err) {
    console.warn("[App] External file drop listener unavailable:", err);
  }

  try {
    const startupFiles = await invoke<string[]>("take_startup_files");
    if (Array.isArray(startupFiles) && startupFiles.length > 0) {
      await handleDroppedPaths(startupFiles);
    }
  } catch (err) {
    console.warn("[App] Startup files check unavailable:", err);
  }
});

onUnmounted(() => {
  window.removeEventListener("keydown", handleGlobalKeyDown, true);
  window.removeEventListener("keyup", handleGlobalKeyUp, true);
  window.removeEventListener("dragover", handleGlobalDragOver, false);
  window.removeEventListener("dragenter", handleGlobalDragOver, false);
  window.removeEventListener("drop", handleGlobalDrop, false);
  if (unlistenGlobalDrop) {
    unlistenGlobalDrop();
    unlistenGlobalDrop = null;
  }
  if (unlistenExternalDrop) {
    unlistenExternalDrop();
    unlistenExternalDrop = null;
  }
});
</script>

<template>
  <div class="app-shell" :class="[`theme-${currentTheme}`, { 'is-win95': currentTheme === '95' }]">
    <nav class="nav-bar glass">
      <div class="tabs-container">
        <button v-for="tab in allTabs" :key="tab" 
          @click="currentTab = tab" 
          :class="['tab-btn', { 'active': currentTab === tab }, tab.toLowerCase() + '-tab']"
        >
          {{ tab }}
        </button>
      </div>
      
      <div class="nav-actions">
        <button @click="showSettingsModal = true" class="action-btn" title="Settings">
          <span v-html="Icons.Settings"></span>
        </button>
      </div>
    </nav>

    <main class="main-viewport">
      <div class="tab-content-area" :class="{ 'has-border': currentTheme === '95' }">
        <!-- Dynamic Plugins -->
        <template v-for="plugin in plugins" :key="plugin.id">
          <component 
            :is="plugin.component" 
            v-if="initializedTabs[plugin.name]" 
            v-show="currentTab === plugin.name" 
            :theme="currentTheme" 
            :is-active="currentTab === plugin.name"
            :active="currentTab === plugin.name"
          />
        </template>
      </div>
    </main>

    <Teleport to="body">
      <transition name="fade">
        <div v-if="showSettingsModal" class="modal-backdrop" @click.self="showSettingsModal = false">
          <div class="settings-modal glass" :class="{ 'win95-modal': currentTheme === '95' }">
            <header class="modal-header">
              <span class="modal-title">Settings</span>
              <div class="header-tools">
                <button @click="settingsRef?.refreshSettings()" class="tool-btn" title="Refresh"><span v-html="Icons.RefreshCw"></span></button>
                <button @click="settingsRef?.openSettingsFile()" class="tool-btn" title="Open File"><span v-html="Icons.Folder"></span></button>
                <button @click="showSettingsModal = false" class="close-btn" v-html="Icons.CloseLarge"></button>
              </div>
            </header>
            <div class="modal-body">
              <SettingsTab ref="settingsRef" @theme-changed="applyTheme" />
            </div>
          </div>
        </div>
      </transition>
    </Teleport>

    <Teleport to="body">
      <transition name="fade">
          <div v-if="showTabsPalette" class="palette-backdrop" @click.self="showTabsPalette = false">
              <div class="palette-container glass-effect">
                  <div class="palette-input-wrapper">
                      <span class="palette-icon" v-html="Icons.Search"></span>
                      <input 
                          ref="tabsPaletteInput"
                          v-model="tabsPaletteQuery" 
                          class="palette-input" 
                          placeholder="Search App Tabs..." 
                          autofocus
                          @keydown="handleTabsPaletteKeyDown"
                      />
                  </div>
                  <div v-if="filteredTabs.length > 0" class="palette-results">
                      <div 
                          v-for="(tab, idx) in filteredTabs" 
                          :key="tab" 
                          class="palette-item"
                          :class="{ active: idx === tabsPaletteSelectedIndex }"
                          @click="currentTab = tab; showTabsPalette = false"
                      >
                          <span class="file-icon" v-html="Icons.File"></span>
                          <div class="file-info">
                              <div class="file-name">{{ tab }}</div>
                          </div>
                      </div>
                  </div>
              </div>
          </div>
      </transition>
    </Teleport>

    <Teleport to="body">
      <div v-if="chillSettings?.enableWidget" class="chill-widget">
        <Cigarette :is-widget="true" :force-smoking="isGlobalSmoking" />
      </div>
    </Teleport>

    <GlobalLoading />

    <Teleport to="body">
      <transition name="fade">
        <div v-if="isDraggingExternalFile" class="global-drop-overlay">
          <div class="global-drop-card">
            <span class="global-drop-icon" v-html="Icons.File"></span>
            <div class="global-drop-title">Drop files to open</div>
            <div class="global-drop-hint">.log -> SQL-Helper &nbsp;|&nbsp; Any text file -> Editor</div>
          </div>
        </div>
      </transition>
    </Teleport>
  </div>
</template>

<style>
@import './themes.css';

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
.file-icon { opacity: 0.7; display: flex; }


html, body {
  margin: 0; padding: 0; height: 100%; overflow: hidden;
  font-family: var(--font-family);
  background: var(--bg-color);
  color: var(--text-color);
}

#app { height: 100%; }

.app-shell { display: flex; flex-direction: column; height: 100vh; overflow: hidden; }

/* Navigation */
.nav-bar {
  height: 42px; display: flex; justify-content: space-between; align-items: center;
  padding: 0 16px; flex-shrink: 0; z-index: 100;
  border-bottom: 1px solid var(--glass-border);
}

.tabs-container { display: flex; gap: 4px; height: 100%; align-items: flex-end; }

.tab-btn {
  padding: 6px 16px; border: none; background: transparent; color: var(--text-color);
  font-size: 0.75rem; font-weight: 700; cursor: pointer; opacity: 0.6;
  border-bottom: 2px solid transparent; transition: all 0.2s;
  text-transform: uppercase; letter-spacing: 0.05em;
}

.tab-btn:hover { opacity: 1; background: rgba(255,255,255,0.05); }
.tab-btn.active { opacity: 1; border-bottom-color: var(--accent-color); color: var(--accent-color); }

.git-tab.active { border-bottom-color: #10b981; color: #10b981; }
.chill-tab.active { border-bottom-color: #f43f5e; color: #f43f5e; }

.nav-actions { display: flex; align-items: center; gap: 8px; }
.action-btn { background: transparent; border: none; color: var(--text-color); padding: 6px; cursor: pointer; opacity: 0.6; display: flex; border-radius: 6px; }
.action-btn:hover { opacity: 1; background: rgba(255,255,255,0.1); }

/* Viewport */
.main-viewport { flex: 1; overflow: hidden; display: flex; flex-direction: column; }
.tab-content-area { flex: 1; overflow: hidden; position: relative; }

/* Modals */
.modal-backdrop {
  position: fixed; top: 0; left: 0; right: 0; bottom: 0;
  background: rgba(0,0,0,0.6); backdrop-filter: blur(4px);
  display: flex; justify-content: center; align-items: center; z-index: 2000;
}

.settings-modal {
  width: 60vw; height: 70vh;
  display: flex; flex-direction: column; border-radius: 16px; overflow: hidden;
  box-shadow: 0 20px 50px rgba(0,0,0,0.5);
}

.modal-header {
  padding: 12px 20px; background: var(--accent-color); color: #fff;
  display: flex; justify-content: space-between; align-items: center;
}

.modal-title { font-weight: 800; font-size: 0.9rem; letter-spacing: 0.05em; }
.header-tools { display: flex; gap: 8px; }
.tool-btn, .close-btn {
  background: rgba(255,255,255,0.15); border: none; color: #fff;
  padding: 6px; border-radius: 6px; cursor: pointer; display: flex;
}
.tool-btn:hover, .close-btn:hover { background: rgba(255,255,255,0.25); }

.modal-body { flex: 1; overflow: hidden; background: var(--container-bg); }

/* Chill Widget */
.chill-widget { position: fixed; bottom: 24px; right: 24px; z-index: 9999; pointer-events: none; filter: drop-shadow(0 10px 20px rgba(0,0,0,0.4)); }

/* Win95 Theme */
.is-win95 .nav-bar { background: #c0c0c0; border: 2px outset #fff; height: 32px; padding: 2px; }
.is-win95 .tab-btn { border: 2px outset #fff; border-radius: 0; background: #c0c0c0; text-transform: none; padding: 2px 10px; }
.is-win95 .tab-btn.active { border: 2px inset #fff; background: #d0d0d0; transform: translateY(1px); }
.is-win95 .win95-modal { border: 2px outset #fff; border-radius: 0; }
.is-win95 .modal-header { background: #000080; padding: 2px 4px; }

/* Transitions */
.fade-enter-active, .fade-leave-active { transition: opacity 0.2s ease; }
.fade-enter-from, .fade-leave-to { opacity: 0; }

/* Global Drag & Drop Overlay */
.global-drop-overlay {
  position: fixed;
  inset: 0;
  z-index: 9998;
  background: rgba(15, 23, 42, 0.55);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
}
.global-drop-card {
  padding: 28px 42px;
  border-radius: 14px;
  border: 2px dashed var(--accent-color, #6366f1);
  background: var(--container-bg, #1e293b);
  color: var(--text-color, #f8fafc);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.45);
}
.global-drop-icon {
  opacity: 0.9;
  transform: scale(1.4);
  margin-bottom: 4px;
}
.global-drop-title {
  font-size: 1rem;
  font-weight: 700;
}
.global-drop-hint {
  font-size: 0.78rem;
  opacity: 0.75;
}
</style>
