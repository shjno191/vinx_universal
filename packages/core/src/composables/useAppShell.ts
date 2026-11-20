import { ref, reactive, watch } from 'vue';
import { invoke } from '@tauri-apps/api/core';
import { check } from '@tauri-apps/plugin-updater';
import { ask } from '@tauri-apps/plugin-dialog';
import { relaunch } from '@tauri-apps/plugin-process';
import { 
  globalShortcuts, 
  projectRootPath, 
  gitTabRepoPath, 
  advancedTranslateGroups,
  globalDictionaryPath,
  translateSettings,
  revertTKSettings,
  loadingTheme,
  editorSettings,
  chillSettings,
  activeTab,
  matchShortcut,
  useSettings,
  theme as sdkTheme
} from '@vinx/sdk';

export function useAppShell() {
  const { settings } = useSettings();
  const currentTab = ref('');
  const allTabs = ref<string[]>([]);
  
  const currentTheme = ref('dark');
  const showSettingsModal = ref(false);
  
  const initializedTabs = reactive<Record<string, boolean>>({});

  watch(currentTab, (newTab) => {
    activeTab.value = newTab;
    if (!initializedTabs[newTab]) {
      initializedTabs[newTab] = true;
    }
  }, { immediate: true });

  const applyTheme = (themeName: string) => {
    currentTheme.value = themeName;
    sdkTheme.value = themeName as any;
    document.documentElement.classList.remove('theme-95', 'theme-light', 'theme-dark');
    if (themeName === '95') document.documentElement.classList.add('theme-95');
    else if (themeName === 'light') document.documentElement.classList.add('theme-light');
    else document.documentElement.classList.add('theme-dark');
  };

  const loadSettings = async () => {
    try {
      const raw = await invoke('get_settings') as string;
      const s = JSON.parse(raw || '{}');
      if (!s || Object.keys(s).length === 0) return;

      // Update singleton settings
      settings.value = { ...settings.value, ...s };

      if (s.theme) applyTheme(s.theme);
      if (s.loading_theme) loadingTheme.value = s.loading_theme;
      if (s.shortcuts) {
        globalShortcuts.value = { ...globalShortcuts.value, ...s.shortcuts };
      }
      if (s.last_project_root) projectRootPath.value = s.last_project_root;
      if (s.last_git_repo) gitTabRepoPath.value = s.last_git_repo;
      if (s.dictionary_path) globalDictionaryPath.value = s.dictionary_path;
      if (s.advanced_translate_groups && s.advanced_translate_groups.length > 0) {
        advancedTranslateGroups.value = s.advanced_translate_groups;
      } else if (Array.isArray(s.advanced_translate_paths) && s.advanced_translate_paths.length > 0) {
        const migratedGroup = {
          id: 'default-' + Date.now(),
          name: 'Default Group',
          active: true,
          paths: s.advanced_translate_paths.map((p: string) => ({
            path: p,
            type: /\.(xlsx|xlsm|xls)$/i.test(p) ? 'file' : 'folder'
          }))
        };
        settings.value.advanced_translate_groups = [migratedGroup];
        settings.value.advanced_translate_paths = [];
        advancedTranslateGroups.value = [migratedGroup];
      } else if (s.advanced_translate_groups) {
        advancedTranslateGroups.value = s.advanced_translate_groups;
      }
      if (s.translate) translateSettings.value = { ...translateSettings.value, ...s.translate };
      if (s.revert_tk) revertTKSettings.value = { ...revertTKSettings.value, ...s.revert_tk };
      if (s.editor) editorSettings.value = { ...editorSettings.value, ...s.editor };
      if (s.chill) chillSettings.value = { ...chillSettings.value, ...s.chill };
    } catch (e) {
      console.error('Failed to load settings:', e);
    }
  };

  const saveSettings = async (updates: any) => {
    try {
      // Merge with the latest settings from memory to avoid unnecessary disk reads 
      // when we already have the state. However, to ensure we don't overwrite 
      // settings saved by other parts of the app, we still fetch the latest.
      const raw = await invoke('get_settings') as string;
      const current = JSON.parse(raw || '{}');
      const next = { ...current, ...updates };
      
      // Update local ref first for immediate UI feedback
      settings.value = { ...settings.value, ...updates };
      
      await invoke('save_settings', { settings: JSON.stringify(next, null, 2) });
    } catch (e) {
      console.error('Failed to save settings:', e);
    }
  };

  const checkForUpdates = async () => {
    try {
      const lastCheck = localStorage.getItem('last_update_check_date');
      const today = new Date().toDateString();
      if (lastCheck === today) return;

      const update = await check();
      if (update) {
        const yes = await ask(
          `A new version (${update.version}) is available.\n\nDo you want to update now?`,
          { title: 'Update Available', kind: 'info' }
        );
        if (yes) {
          await update.downloadAndInstall();
          await relaunch();
        } else {
          localStorage.setItem('last_update_check_date', today);
        }
      }
    } catch (e) {
      console.error('Update check failed:', e);
    }
  };


  return {
    currentTab,
    allTabs,
    currentTheme,
    showSettingsModal,
    initializedTabs,
    applyTheme,
    loadSettings,
    saveSettings,
    checkForUpdates,
    matchShortcut
  };
}
