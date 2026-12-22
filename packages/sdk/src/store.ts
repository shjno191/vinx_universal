import { ref, shallowRef, watch, computed } from 'vue';
import type { 
    EditorSettings, 
    CursorPosition, 
    GitFile, 
    GitBranch, 
    SystemControl, 
    ChillSettings, 
    ContextMenuState, 
    TabContextMenuState,
    TranslateSettings,
    AdvancedTranslateGroup,
    RevertTKSettings
} from './types';

export type { GitFile, GitBranch };

export const theme = ref<'light' | 'dark' | '95'>('dark');

export const sharedInput = ref('');
export const sharedOutput = ref('');
export const translateInput = ref('');
export const translateOutput = ref('');
export const sharedTargetLang = ref<'en' | 'jp' | 'vi'>('jp');

export const showSettingsTrigger = ref<{ category?: string } | null>(null);
export const projectRootPath = ref('');


export const editorSettings = ref<EditorSettings>({
    middleClickClose: true,
    doubleClickNewTab: true,
    mouseNavHistory: true,
    indentSize: 4,
    insertSpaces: true,
    renderWhitespace: false
});




export const cursorHistory = shallowRef<CursorPosition[]>([]);
export const cursorHistoryIndex = ref(-1);
export const globalShortcuts = ref({
    open_settings: 'ctrl+,',
    open_file: 'ctrl+o',
    focus_search: 'ctrl+f',
    global_search: 'ctrl+shift+f',
    prev_tab: 'ctrl+shift+[',
    next_tab: 'ctrl+shift+]',
    new_tab: 'ctrl+n',
    save_file: 'ctrl+s',
    close_tab: 'ctrl+w',
    close_all_tabs: 'ctrl+shift+w',
    quick_open_tabs: 'ctrl+~',
    format_code: 'ctrl+alt+f',
    comment_code: 'ctrl+shift+/',
    move_to_translate: 'ctrl+t',
    jump_function: 'ctrl+arrowup',
    nav_back: 'ctrl+arrowdown',
    nav_into_function: 'ctrl+arrowright'
});

export const requestNavigateTab = ref<string>('');
export const pendingEditorDropPaths = ref<string[]>([]);
export const pendingSqlHelperLogPath = ref<string>('');

const GLOBAL_DROP_QUEUE_KEY = '__vinxGlobalDropQueue';

interface GlobalDropQueue {
    editorPaths: string[];
    sqlLogPath: string;
}

function getGlobalDropQueue(): GlobalDropQueue {
    const g = globalThis as Record<string, any>;
    if (!g[GLOBAL_DROP_QUEUE_KEY]) {
        g[GLOBAL_DROP_QUEUE_KEY] = { editorPaths: [], sqlLogPath: '' };
    }
    return g[GLOBAL_DROP_QUEUE_KEY] as GlobalDropQueue;
}

export function enqueueEditorDropPaths(paths: string[]) {
    const clean = (paths || []).map((p) => String(p || '').trim()).filter(Boolean);
    if (clean.length === 0) return;
    const queue = getGlobalDropQueue();
    queue.editorPaths.push(...clean);
    pendingEditorDropPaths.value = [...queue.editorPaths];
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('vinx:editor-drop-files'));
    }
}

export function consumeEditorDropPaths(): string[] {
    const queue = getGlobalDropQueue();
    const merged = [...queue.editorPaths, ...pendingEditorDropPaths.value]
        .map((p) => String(p || '').trim())
        .filter(Boolean);
    const unique = Array.from(new Set(merged));
    queue.editorPaths = [];
    if (pendingEditorDropPaths.value.length > 0) {
        pendingEditorDropPaths.value = [];
    }
    return unique;
}

export function enqueueSqlHelperLogPath(path: string) {
    const clean = String(path || '').trim();
    if (!clean) return;
    const queue = getGlobalDropQueue();
    queue.sqlLogPath = clean;
    pendingSqlHelperLogPath.value = clean;
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('vinx:sql-drop-log'));
    }
}

export function consumeSqlHelperLogPath(): string {
    const queue = getGlobalDropQueue();
    const target = (queue.sqlLogPath || pendingSqlHelperLogPath.value || '').trim();
    queue.sqlLogPath = '';
    if (pendingSqlHelperLogPath.value) {
        pendingSqlHelperLogPath.value = '';
    }
    return target;
}


// Git / Source Control State

export const gitStatus = shallowRef<GitFile[]>([]);
export const triggerOpenDiff = ref<{ path: string; name: string; original: string; modified: string; label: string } | null>(null);

// Standalone GIT Tab state
export const gitBranches = shallowRef<GitBranch[]>([]);
export const gitTabRepoPath = ref<string>('');
export const triggerGitRefresh = ref(0);
export const triggerEditorReload = ref(0);
export const triggerCloseModals = ref(0);

export const activeContextMenu = ref<ContextMenuState | null>(null);
export const hiddenExplorerPaths = ref<string[]>([]);
export const selectedExplorerPaths = ref<Set<string>>(new Set());
export const lastSelectedPath = ref<string>('');




export const activeTabContextMenu = ref<TabContextMenuState | null>(null);

//  Chill / Smoking Settings 

export const chillSettings = ref<ChillSettings>({
    shortcutSmoke: 'ctrl+space',
    shortcutFlick: 'ctrl+space+space',
    burnTimeMinutes: 5,
    enableWidget: false
});

export const isGlobalSmoking = ref(false);
export const triggerFlick = ref(0);
export const smokedCount = ref(0);
export const triggerSettingsRefresh = ref(0);
export const activeTab = ref('SQL-Helper');

// System Control State

export const systemControlSettings = ref<SystemControl[]>([]);

export const globalDictionaryPath = ref('');
export const advancedTranslateGroups = ref<AdvancedTranslateGroup[]>([]);
export const advancedTranslatePaths = computed(() => {
    const paths: string[] = [];
    advancedTranslateGroups.value.forEach(group => {
        if (group.active) {
            group.paths.forEach(p => {
                if (!paths.includes(p.path)) {
                    paths.push(p.path);
                }
            });
        }
    });
    return paths;
});

export const translateSettings = ref<TranslateSettings>({
    baseHighlightColor: '#3b82f6', // Soft Blue
    techHighlightColor: '#eab308', // Soft Yellow/Gold
    composedHighlightColor: '#10b981' // Green
});

export const revertTKSettings = ref<RevertTKSettings>({
    highlightColor: '#ffff00',
    lengthExcelPath: ''
});

export const loadingTheme = ref<'cute' | 'premium' | 'retro' | 'cyber' | 'nature' | 'orbit'>('cute');

// --- Sync Logic -------------------------------------------------------------
// Ensure Editor and Git tab always use the same repository path
watch(projectRootPath, (newVal) => {
    if (newVal) {
        const normalized = newVal.replace(/\\/g, '/');
        if (gitTabRepoPath.value !== normalized) {
            gitTabRepoPath.value = normalized;
        }
    }
});

watch(gitTabRepoPath, (newVal) => {
    if (newVal) {
        const normalized = newVal.replace(/\\/g, '/');
        if (projectRootPath.value !== normalized) {
            projectRootPath.value = normalized;
        }
    }
});


