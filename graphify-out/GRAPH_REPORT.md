# Graph Report - vinx_universal  (2026-12-22)

## Corpus Check
- 167 files · ~139,424 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 6 file(s) not represented in the graph (top: (none) 2, .xml 2, .icns 1)

## Summary
- 2445 nodes · 3585 edges · 135 communities (124 shown, 11 thin omitted)
- Extraction: 98% EXTRACTED · 2% INFERRED · 0% AMBIGUOUS · INFERRED: 87 edges (avg confidence: 0.89)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `cfb48a1e`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- EditorTab.vue
- BatchTab.vue
- CompareTab.vue
- core/package.json
- GitTab.vue
- ImageCompare.vue
- RevertTKTab.vue
- useTranslateManager.ts
- TranslateTab.vue
- lib.rs
- 🔧 Functions
- TranslationPane.vue
- Technology Stack — Selection & Standards
- store.ts
- useSettings
- Deployment Workflow
- search.rs
- steps
- App.vue
- SQLHelperTab.vue
- showEditorToast
- search-utils.ts
- System Design Rules
- ExplorerNode.vue
- useTranslateManager
- Monitoring & Observability
- ref_vue
- ConvertFileTab.vue
- sdk/src/index.ts
- UI/UX Designer Agent
- tauri.conf.json
- handleKeyDown
- Copywriter & SEO Agent
- Incremental Implementation Skill
- function-navigation.ts
- Backend Developer Agent
- /debug — Debugging & Error Recovery
- /simplify — Code Simplification
- /test — Test-Driven Development
- Naming Conventions
- csv-helper.ts
- Frontend Developer Agent
- Test-Driven Development Skill
- compare/package.json
- editor/package.json
- translate/package.json
- useFileSystem
- Claude AI Agent Configuration
- Accessibility Checklist (WCAG 2.1 AA)
- Code Review & Quality Skill
- compilerOptions
- convert-file/package.json
- convert-file-helper.ts
- excel-markdown-helper.ts
- git/package.json
- Security Auditor Agent
- Systems Architect Agent
- useAppShell.ts
- sheet-parser.ts
- /build — Incremental Implementation
- batch/package.json
- chill/package.json
- ref_tauri_apps_api
- sql-helper/package.json
- QA Engineer Agent
- vitest
- components/Cigarette.vue
- useSQLHelper
- compilerOptions
- Test Engineer Agent
- Performance Checklist
- DictionaryTable.vue
- sdk/package.json
- SQL Helper Improvements
- Code Reviewer Agent
- Project Manager Agent
- system_control.rs
- sql-log-helper.ts
- Testing Patterns Reference
- Steps
- src/FunctionUsagesModal.vue
- /plan — Planning & Task Breakdown
- Review Checklist
- Security Checklist
- 詳細設計書：マスタ管理―共通_システムコントロール取得処理
- SettingsTab.vue
- plugin-manager.ts
- large-paste-helper.ts
- compilerOptions
- Process
- JavaScript / TypeScript
- Security Rules
- useGlobalLoading
- editor-search-helper.ts
- java-definition.test.mjs
- Deploy Command
- REST API Design Standards
- Git Workflow
- Checklist
- useEditorTabs
- /spec — Specification-Driven Development
- Testing Standards
- db.rs
- run
- matchShortcut
- components/FunctionUsagesModal.vue
- cleanAndFormatSql
- database.md
- Error Handling
- ? Language Policy ? ALWAYS ON
- Workflow Orchestration
- compilerOptions
- TabContextMenu.vue
- sql-editor-helper.ts
- lesson.md
- useExplorer
- excel-virtual-helper.ts
- Project Structure
- default.json
- showToast
- csv-align.test.mjs
- setZoomCenter
- loadWorkspace
- closeExcelContextMenu
- getExcelGrid
- getSheetsForFile
- consumePendingEditorDrops
- handleCopyFeedback
- listSystemControls
- vinx_universal

## God Nodes (most connected - your core abstractions)
1. `useSettings()` - 26 edges
2. `useTranslateManager()` - 24 edges
3. `SQL Helper Improvements` - 24 edges
4. `useGit()` - 21 edges
5. `showEditorToast()` - 19 edges
6. `getTabByPane()` - 18 edges
7. `parseDelimitedGrid()` - 17 edges
8. `Icons` - 17 edges
9. `compilerOptions` - 16 edges
10. `useFileSystem()` - 16 edges

## Surprising Connections (you probably didn't know these)
- `Java Method Navigation (Ctrl + Click Go to Definition)` --references--> `setupCtrlClick()`  [INFERRED]
  task/todo.md → packages/plugins/editor/src/EditorTab.vue
- `Full Keyboard Navigation & Cursor Non-Blocking Lessons` --references--> `handleNavIntoFunction()`  [INFERRED]
  task/lesson.md → packages/plugins/editor/src/EditorTab.vue
- `Fix Navigation Freeze on Ctrl + Right / Left / Up / Down (Sep 29, 2026)` --references--> `handleNavIntoFunction()`  [INFERRED]
  task/todo.md → packages/plugins/editor/src/EditorTab.vue
- `TDD: Japanese East-Asian Character Alignment, Unscoped Monaco CSS & Drag-and-Drop Auto-Format` --references--> `getStringVisualWidth()`  [INFERRED]
  task/todo.md → packages/plugins/editor/src/utils/csv-helper.ts
- `1. Workspace Architecture` --references--> `useFileSystem()`  [INFERRED]
  AGENTS.md → packages/sdk/src/composables/useFileSystem.ts

## Import Cycles
- None detected.

## Communities (135 total, 11 thin omitted)

### Community 0 - "EditorTab.vue"
Cohesion: 0.02
Nodes (74): activeEditorTheme, activeSidebar, allCurrentFileFunctions, allCurrentUsages, collapsedSearchFiles, { copyToClipboard, readFromClipboard }, currentActiveTabPath, currentBranchName (+66 more)

### Community 1 - "BatchTab.vue"
Cohesion: 0.05
Nodes (48): analysis, cancelInlineEdit(), clearLog(), CLUSTER_PALETTES, ClusterPalette, commitInlineEdit(), editingLineNum, editingLineValue (+40 more)

### Community 2 - "CompareTab.vue"
Cohesion: 0.06
Nodes (39): activeCompareTheme, activeMode, compareContainerRef, currentOptions, dragCounter, dragTargetSide, editorWrapperRef, getImageUrl() (+31 more)

### Community 3 - "core/package.json"
Cohesion: 0.06
Nodes (47): dependencies, dompurify@^3.4.1, @guolao/vue-monaco-editor@^1.6.0, monaco-editor@^0.55.1, @tauri-apps/api@^2.10.1, @tauri-apps/plugin-clipboard-manager@^2.3.2, @tauri-apps/plugin-dialog@^2.6.0, @tauri-apps/plugin-opener@^2 (+39 more)

### Community 4 - "GitTab.vue"
Cohesion: 0.05
Nodes (36): currentDiffFile, diffCompareTarget, diffContent, diffLines, diffModifiedContent, diffOriginalContent, diffSource, filteredChangedFiles (+28 more)

### Community 5 - "ImageCompare.vue"
Cohesion: 0.04
Nodes (30): activePane, activeSlot, currentWsId, hasAnyImage, images, img1, img2, isDragging (+22 more)

### Community 6 - "RevertTKTab.vue"
Cohesion: 0.06
Nodes (35): activeSubTab, colWidths, copyPos, { copyToClipboard }, decorations, editorRef, escapeRegExp(), extractItemsFromCell() (+27 more)

### Community 7 - "useTranslateManager.ts"
Cohesion: 0.06
Nodes (37): buildTranslationLookup(), BuildTranslationLookupParams, BuildTranslationLookupResult, buildTranslationRegex(), SheetLookupEntry, translateText(), WordSourceInfo, activeSheets (+29 more)

### Community 8 - "TranslateTab.vue"
Cohesion: 0.05
Nodes (24): advancedTranslateConfigSignature, copyPos, { copyToClipboard }, dictionaryFilteredCount, dictionarySearchInput, editBuffer, editingIdx, highlightedInput (+16 more)

### Community 9 - "lib.rs"
Cohesion: 0.08
Nodes (19): build_node(), clear_translate_cache(), collect_excel_files(), decode_with_detected_encoding(), escape_ps_single_quoted(), FileMetadata, FileNode, FileReadResult (+11 more)

### Community 10 - "🔧 Functions"
Cohesion: 0.06
Nodes (35): ✅ 2 arguments or fewer — use object destructuring for more, ✅ Avoid mental mapping — be explicit, ✅ Avoid negative conditionals, ✅ Avoid Side Effects, 🏛️ Classes, Clean Code — JavaScript Rules, 🗒️ Comments, ⚡ Concurrency (+27 more)

### Community 11 - "TranslationPane.vue"
Cohesion: 0.09
Nodes (32): activeResizer, closeContextMenu(), colWidths, contextMenu, copyFromSheetContext(), emit, fileSheetsLookup, filteredFiles (+24 more)

### Community 12 - "Technology Stack — Selection & Standards"
Cohesion: 0.06
Nodes (32): API Documentation — OpenAPI / Swagger, Architecture Diagrams (docs/architecture/), BullMQ — Default (Redis-backed), Cache Helper, ⚡ Cache — Redis + ioredis, Code Documentation, 🗄️ Database — PostgreSQL + Prisma, Decision Table (+24 more)

### Community 13 - "store.ts"
Cohesion: 0.09
Nodes (25): GitCommit, activeTab, cursorHistory, cursorHistoryIndex, gitBranches, gitStatus, GlobalDropQueue, lastSelectedPath (+17 more)

### Community 14 - "useSettings"
Cohesion: 0.08
Nodes (22): 1. Workspace Architecture, 2. Graphify Knowledge-Graph Workflow, 3. Build, Test, and Development Commands, 4. Coding & Communication Conventions, Agent Usage Rules, CLI Invocation on Windows, Repository Agent Instructions (`vinx_universal`), Standard Graphify Commands (+14 more)

### Community 15 - "Deployment Workflow"
Cohesion: 0.06
Nodes (31): 1. Local Development, 2.1 Branch Strategy, 2.2 Branch Protection Rules (main), 2.3 CI Workflow (ci.yml), 2.4 Deploy Workflow (deploy.yml), 2. GitHub CI/CD, 3. GHCR Registry, 4.1 Directory Structure (+23 more)

### Community 16 - "search.rs"
Cohesion: 0.10
Nodes (21): BINARY_EXTENSIONS, BINARY_PROBE_BYTES, build_preview(), decode_text_fast(), DEFAULT_MAX_RESULTS, find_line_matches(), HARD_MAX_RESULTS, is_binary_extension() (+13 more)

### Community 17 - "steps"
Cohesion: 0.07
Nodes (29): GITHUB_TOKEN, TAURI_SIGNING_PRIVATE_KEY, TAURI_SIGNING_PRIVATE_KEY_PASSWORD, jobs, publish-tauri, platform, name, on (+21 more)

### Community 18 - "App.vue"
Cohesion: 0.10
Nodes (23): {
  currentTab,
  allTabs,
  currentTheme,
  showSettingsModal,
  initializedTabs,
  applyTheme,
  loadSettings,
  saveSettings,
  checkForUpdates
}, filteredTabs, handleDroppedPaths(), handleGlobalDrop(), isDraggingExternalFile, { loadPlugins, plugins }, settingsRef, showTabsPalette (+15 more)

### Community 19 - "SQLHelperTab.vue"
Cohesion: 0.09
Nodes (23): formatSqlInEditor(), activeSubTab, clearSqlEditor(), consumeDroppedSqlLog(), copyAllFeedback, copyFeedback, handleFormatSqlEditor(), handleSqlDropEvent() (+15 more)

### Community 20 - "showEditorToast"
Cohesion: 0.18
Nodes (28): addExcelCol(), addExcelRow(), applyPastedExcelText(), clearExcelSelections(), clearSelectedExcelRangeCells(), commitExcelCellEdit(), convertTabEncoding(), copyExcelAsTsv() (+20 more)

### Community 21 - "search-utils.ts"
Cohesion: 0.16
Nodes (26): filteredSheets, otherFilesMatchCount, matchTermsAgainstBranches(), buildNormalizedSpans(), CharSpan, FileSheetSummary, filterAndRankFiles(), filterAndRankFilesWithMatches() (+18 more)

### Community 22 - "System Design Rules"
Cohesion: 0.07
Nodes (26): 🌐 API Design Patterns, 🔄 Async Patterns, 📊 Back-of-Envelope Estimation, Caching Strategies, CAP Theorem, Circuit Breaker States, 🏗️ Core Principles, 🗄️ Database Design (+18 more)

### Community 23 - "ExplorerNode.vue"
Cohesion: 0.12
Nodes (23): closeMenu(), emit, handleCompareBranch(), handleCompareCommit(), handleCompareLocal(), handleCopyPath(), handleHide(), handleOpen() (+15 more)

### Community 24 - "useTranslateManager"
Cohesion: 0.23
Nodes (25): extractSheetMetadata(), normalizeSheetMetadata(), serializeConfig(), isExcelFileName(), makeSheetKey(), normalizeFilePath(), toUint8Array(), useTranslateManager() (+17 more)

### Community 25 - "Monitoring & Observability"
Cohesion: 0.08
Nodes (25): Alert Naming Convention, 🚨 Alerting Rules, Dashboard Naming, 🔍 Distributed Tracing (OpenTelemetry), Express Middleware for Metrics, 📈 Grafana Dashboard Design, Labels (Dimensions), Log Format — Structured JSON (always!) (+17 more)

### Community 26 - "ref_vue"
Cohesion: 0.09
Nodes (15): *.vue, ashPixels, burnProgress, createSmoke(), currentBodyWidth, isFlicking, isSmoking, isWindowFocused (+7 more)

### Community 27 - "ConvertFileTab.vue"
Cohesion: 0.08
Nodes (19): buildDefaultOutputPath(), activeSheetStats, convertedOutput, copyFeedback, csvPreviewLines, currentTheme, errorMessage, isLoading (+11 more)

### Community 28 - "sdk/src/index.ts"
Cohesion: 0.12
Nodes (13): plugin, plugin, plugin, plugin, Tab, plugin, plugin, plugin (+5 more)

### Community 29 - "UI/UX Designer Agent"
Cohesion: 0.08
Nodes (23): 1. User Research, 2. Information Architecture, 3. Design Tokens, Accessibility Requirements, ARIA, Collaboration, Color, Core Principles (+15 more)

### Community 30 - "tauri.conf.json"
Cohesion: 0.08
Nodes (23): app, security, windows, build, beforeBuildCommand, beforeDevCommand, devUrl, frontendDist (+15 more)

### Community 31 - "handleKeyDown"
Cohesion: 0.13
Nodes (24): confirmUsage(), formatRemoveTabs(), handleEditorMount(), handleEditorMouseUp(), handleFormat(), handleGlobalSearchClick(), handleKeyDown(), handleMoveToTranslate() (+16 more)

### Community 32 - "Copywriter & SEO Agent"
Cohesion: 0.09
Nodes (22): Always (Voice), Brand Voice, Buttons, By Context (Tone), Collaboration, Content Quality Checklist, Copywriter & SEO Agent, Empty States (+14 more)

### Community 33 - "Incremental Implementation Skill"
Cohesion: 0.09
Nodes (22): 1. Happy Path First, 2. Risk-First, 3. Contract-First, Commit Strategy, Feature Flags for Incomplete Work, Horizontal Slices (Anti-pattern), Incremental Implementation Skill, Keep It Building (+14 more)

### Community 34 - "function-navigation.ts"
Cohesion: 0.15
Nodes (21): handleJumpFunctionOrUsages(), openFunctionPalette(), escapeRegex(), extractFunctionsFromContent(), findFunctionDefinition(), findFunctionEndLine(), findFunctionUsages(), FunctionCallSite (+13 more)

### Community 35 - "Backend Developer Agent"
Cohesion: 0.09
Nodes (21): API Response Envelope, Architecture Flow, Authentication, Backend Developer Agent, Background Jobs (BullMQ), Code Patterns, Collaboration, Controller (Thin) (+13 more)

### Community 36 - "/debug — Debugging & Error Recovery"
Cohesion: 0.09
Nodes (21): 6-Step Triage Process, Build Error, Common Rationalizations (Avoid These), Console Logging (Temporary), /debug — Debugging & Error Recovery, Debugging Tools, Error-Specific Triage Trees, Git Bisect (+13 more)

### Community 37 - "/simplify — Code Simplification"
Cohesion: 0.09
Nodes (21): Chesterton's Fence, Common Simplifications, Extract Guard Clauses, Extract Named Functions, Next Step, Output, Principles, Purpose (+13 more)

### Community 38 - "/test — Test-Driven Development"
Cohesion: 0.09
Nodes (21): Anti-Patterns to Avoid, Arrange-Act-Assert Pattern, DAMP Over DRY, Descriptive Test Names, For Bug Fixes: Prove-It Pattern, For New Features: RED-GREEN-REFACTOR, GREEN: Write Minimal Code to Pass, One Behavior Per Test (+13 more)

### Community 39 - "Naming Conventions"
Cohesion: 0.09
Nodes (21): 🔑 Cache Key Naming, Columns, 🗄️ Database Naming, Dead Letter Queues (DLQ), 🌍 Environment Variables, Event Names (Domain Events), Examples, 📁 File & Folder Naming (+13 more)

### Community 40 - "csv-helper.ts"
Cohesion: 0.16
Nodes (18): alignCsv(), compactCsv(), CsvCellToken, CsvLineTokens, generateRainbowDecorations(), getCharVisualWidth(), getStringVisualWidth(), isCsvAligned() (+10 more)

### Community 41 - "Frontend Developer Agent"
Cohesion: 0.10
Nodes (20): Accessibility Checklist, Client Component (TanStack Query), Collaboration, Component Template, Core Principles, Data Fetching Patterns, Folder Decision Guide, Form Pattern (+12 more)

### Community 42 - "Test-Driven Development Skill"
Cohesion: 0.10
Nodes (20): Anti-Patterns, Core Cycle: RED-GREEN-REFACTOR, DAMP > DRY in Tests, GREEN Phase, Naming Conventions, Overview, Prove-It Pattern (Bug Fixes), RED Phase (+12 more)

### Community 43 - "compare/package.json"
Cohesion: 0.12
Nodes (20): dependencies, @guolao/vue-monaco-editor@^1.6.0, monaco-editor@^0.55.1, @vinx/sdk@*, devDependencies, vite@^6.0.3, @vitejs/plugin-vue@^5.2.1, vue@^3.5.13 (+12 more)

### Community 44 - "editor/package.json"
Cohesion: 0.12
Nodes (20): dependencies, @guolao/vue-monaco-editor@^1.6.0, monaco-editor@^0.55.1, @vinx/sdk@*, devDependencies, vite@^6.0.3, @vitejs/plugin-vue@^5.2.1, vue@^3.5.13 (+12 more)

### Community 45 - "translate/package.json"
Cohesion: 0.12
Nodes (20): dependencies, dompurify@^3.4.1, @vinx/sdk@*, xlsx@^0.18.5, devDependencies, vite@^6.0.3, @vitejs/plugin-vue@^5.2.1, vue@^3.5.13 (+12 more)

### Community 46 - "useFileSystem"
Cohesion: 0.14
Nodes (15): SheetMetadata, FilteredSheetItem, CACHE_VERSION, DictionaryCache, fnv1aHash(), RustFileMetadata, UnifiedExcelCache, useCacheManager() (+7 more)

### Community 47 - "Claude AI Agent Configuration"
Cohesion: 0.10
Nodes (19): Agent Behavior Guidelines, Architecture & Design, Available Agents, Available Skills, Claude AI Agent Configuration, Code Quality, Code Quality, Core Principles (+11 more)

### Community 48 - "Accessibility Checklist (WCAG 2.1 AA)"
Cohesion: 0.11
Nodes (18): Accessibility Checklist (WCAG 2.1 AA), ARIA, ARIA Roles Quick Reference, Buttons & Links, Color, Common Issues, Forms, Interactive Components (+10 more)

### Community 49 - "Code Review & Quality Skill"
Cohesion: 0.11
Nodes (18): Axis 1: Correctness, Axis 2: Readability & Simplicity, Axis 3: Architecture, Axis 4: Security, Axis 5: Performance, Change Sizing Guidelines, Code Review & Quality Skill, Comment Severity Labels (+10 more)

### Community 50 - "compilerOptions"
Cohesion: 0.11
Nodes (18): compilerOptions, allowImportingTsExtensions, isolatedModules, jsx, lib, module, moduleResolution, noEmit (+10 more)

### Community 51 - "convert-file/package.json"
Cohesion: 0.13
Nodes (18): dependencies, @vinx/sdk@*, xlsx@^0.18.5, devDependencies, vite@^6.0.3, @vitejs/plugin-vue@^5.2.1, vue@^3.5.13, @vinx/sdk (+10 more)

### Community 52 - "convert-file-helper.ts"
Cohesion: 0.20
Nodes (15): base64ToUint8Array(), ConvertOutputFormat, convertRowsToCsv(), convertRowsToMarkdown(), convertSheetsToOutput(), escapeMarkdownCell(), ExcelSheetData, getExcelColumnLabel() (+7 more)

### Community 53 - "excel-markdown-helper.ts"
Cohesion: 0.18
Nodes (16): detectDelimiter(), CODE_LANGUAGES, convertContentToMarkdown(), deleteGridColumns(), deleteGridRows(), extractCellRangeAsTsv(), extractColumnsAsTsv(), formatMarkdownCell() (+8 more)

### Community 54 - "git/package.json"
Cohesion: 0.13
Nodes (18): dependencies, @guolao/vue-monaco-editor@^1.6.0, @vinx/sdk@*, devDependencies, vite@^6.0.3, @vitejs/plugin-vue@^5.2.1, vue@^3.5.13, @guolao/vue-monaco-editor (+10 more)

### Community 55 - "Security Auditor Agent"
Cohesion: 0.11
Nodes (17): 1. Pre-Commit Checks, 2. Authentication Review, 3. Authorization Review, 4. Input Validation, 5. Infrastructure, Invoke When, Output Format, OWASP Top 10 Checklist (+9 more)

### Community 56 - "Systems Architect Agent"
Cohesion: 0.11
Nodes (17): 1. Requirements Analysis, 2. High-Level Design, 3. Data Model Design, 4. API Contract, Architecture Decision Record (ADR), Collaboration, Common Patterns, Decision Framework (+9 more)

### Community 57 - "useAppShell.ts"
Cohesion: 0.16
Nodes (15): { globalLoading }, isRecording, Settings, settings, shortcutInputRef, advancedTranslateGroups, chillSettings, editorSettings (+7 more)

### Community 58 - "sheet-parser.ts"
Cohesion: 0.18
Nodes (17): ConfigGroup, ConfigGroupPathEntry, extractRawSheetTerms(), getCellValue(), getCellText(), getWorksheetMaxRow(), isGenericColumnHeader(), isGenericHeaderLabel() (+9 more)

### Community 59 - "/build — Incremental Implementation"
Cohesion: 0.12
Nodes (16): /build — Incremental Implementation, For Each Task, Next Step, Output, Prerequisites, Purpose, Red Flags, Rules (+8 more)

### Community 60 - "batch/package.json"
Cohesion: 0.15
Nodes (16): dependencies, @vinx/sdk@*, devDependencies, vite@^6.0.3, @vitejs/plugin-vue@^5.2.1, vue@^3.5.13, @vinx/sdk, vite (+8 more)

### Community 61 - "chill/package.json"
Cohesion: 0.15
Nodes (16): dependencies, @vinx/sdk@*, devDependencies, vite@^6.0.3, @vitejs/plugin-vue@^5.2.1, vue@^3.5.13, @vinx/sdk, vite (+8 more)

### Community 62 - "ref_tauri_apps_api"
Cohesion: 0.13
Nodes (12): commits, filter, filteredBranches, filteredCommits, isLoading, localBranches, props, remoteBranches (+4 more)

### Community 63 - "sql-helper/package.json"
Cohesion: 0.15
Nodes (16): dependencies, @vinx/sdk@*, devDependencies, vite@^6.0.3, @vitejs/plugin-vue@^5.2.1, vue@^3.5.13, @vinx/sdk, vite (+8 more)

### Community 64 - "QA Engineer Agent"
Cohesion: 0.12
Nodes (15): Bug Report Template, Collaboration, Coverage Rules, E2E Test (Playwright), Integration Test, Philosophy, QA Engineer Agent, Red Flags (+7 more)

### Community 65 - "vitest"
Cohesion: 0.15
Nodes (15): devDependencies, typescript@~5.6.2, vitest@^4.1.6, @vitest/ui@^4.1.6, typescript, name, private, scripts (+7 more)

### Community 66 - "components/Cigarette.vue"
Cohesion: 0.13
Nodes (10): ashPixels, burnProgress, createSmoke(), currentBodyWidth, isFlicking, isSmoking, isWindowFocused, props (+2 more)

### Community 67 - "useSQLHelper"
Cohesion: 0.21
Nodes (12): useSQLHelper(), chooseFile(), clearAllExtractions(), extractById(), extractByIds(), formatSql(), highlightSql(), loadFromFile() (+4 more)

### Community 68 - "compilerOptions"
Cohesion: 0.12
Nodes (15): compilerOptions, esModuleInterop, jsx, lib, module, moduleResolution, paths, resolveJsonModule (+7 more)

### Community 69 - "Test Engineer Agent"
Cohesion: 0.13
Nodes (14): For Bug Fixes (Prove-It Pattern), For New Features, Invoke When, Output Format, Philosophy, Quality Gates, Responsibilities, Role (+6 more)

### Community 70 - "Performance Checklist"
Cohesion: 0.13
Nodes (14): API, Backend Performance, Caching, Core Web Vitals Targets, Critical Render Path, Database, Frontend Performance, Images (+6 more)

### Community 71 - "DictionaryTable.vue"
Cohesion: 0.17
Nodes (12): { copyToClipboard }, DictionaryEntry, displayLimit, emit, filteredData, handleCellClick(), highlightMatch(), props (+4 more)

### Community 72 - "sdk/package.json"
Cohesion: 0.16
Nodes (14): dependencies, @tauri-apps/api@^2.10.1, @tauri-apps/plugin-dialog@^2.6.0, vue@^3.5.13, @tauri-apps/api, @tauri-apps/plugin-dialog, vue, main (+6 more)

### Community 73 - "SQL Helper Improvements"
Cohesion: 0.13
Nodes (14): Build & Compilation Fixes (May 12, 2026), Code Review & Quality Assessment (May 12, 2026), Code Review & Quality Assessment (May 15, 2026), Compare Tab Drag & Drop File Support (Sep 29, 2026), Compare Tab Theme Fix & Ctrl+Up Function Navigation (Sep 29, 2026), Enable Default Word Wrap on Left Compare Tab (Oct 5, 2026), Fix Drag & Drop in Both Editor and Compare Tabs (Sep 29, 2026), Fix SQL-Helper Sub-Tab Freeze & Editor CSV Format Toggle (TDD) (Nov 8, 2026) (+6 more)

### Community 74 - "Code Reviewer Agent"
Cohesion: 0.14
Nodes (13): 1. Correctness, 2. Readability & Simplicity, 3. Architecture, 4. Security, 5. Performance, Code Reviewer Agent, Comment Severity Labels, Five-Axis Review Framework (+5 more)

### Community 75 - "Project Manager Agent"
Cohesion: 0.14
Nodes (13): Collaboration, Communication Rules, Core Responsibilities, Philosophy, Project Manager Agent, Red Flags, Role, Sprint Planning Template (+5 more)

### Community 76 - "system_control.rs"
Cohesion: 0.24
Nodes (6): get_connection(), get_system_control(), list_system_controls(), set_system_control(), SYSTEM_CONTROL_CACHE, SystemControl

### Community 77 - "sql-log-helper.ts"
Cohesion: 0.27
Nodes (11): bindSqlParams(), extractSqlFromLog(), ExtractSqlOptions, findQuotedEnd(), joinExtractedSqls(), parseSearchIds(), scanSql(), SqlScanOptions (+3 more)

### Community 78 - "Testing Patterns Reference"
Cohesion: 0.15
Nodes (12): Anti-Patterns, Commands, Coverage Thresholds, E2E Test Example (Playwright), Integration Test Example, Naming Convention, React Component Test, Test Doubles (+4 more)

### Community 79 - "Steps"
Cohesion: 0.15
Nodes (12): 1. Verify Clean State, 2. Run Tests, 3. Build, 4. Deploy by Environment, 5. Health Check, 6. Tail Logs (first 30 seconds), Deploy Skill, Prerequisites (+4 more)

### Community 80 - "src/FunctionUsagesModal.vue"
Cohesion: 0.23
Nodes (11): emit, handleItemClick(), handleKeyDown(), listContainerRef, modalContainerRef, props, closeUsagesPalette(), handleUsagesPaletteKeyDown() (+3 more)

### Community 81 - "/plan — Planning & Task Breakdown"
Cohesion: 0.17
Nodes (11): Next Step, Output, Phase 1: Analysis (Read-Only), Phase 2: Vertical Slicing, Phase 3: Task Definition, Phase 4: Ordering, Phase 5: Checkpoints, /plan — Planning & Task Breakdown (+3 more)

### Community 82 - "Review Checklist"
Cohesion: 0.17
Nodes (11): API, Code Quality, Database, Description, Error Handling, Output Format, Review Checklist, Review Command (+3 more)

### Community 83 - "Security Checklist"
Cohesion: 0.17
Nodes (11): Authentication, Authorization, CORS, Data Protection, Dependencies, Error Handling, Input Validation, OWASP Top 10 Quick Check (+3 more)

### Community 84 - "詳細設計書：マスタ管理―共通_システムコントロール取得処理"
Cohesion: 0.17
Nodes (11): 1. 目的, 2. 処理概要, 3.1. 入力パラメータ (Input), 3.2. 出力パラメータ (Output), 3. インターフェース定義, 4.1. システムコントロールマスタ (`M_SYSTEM_CONTROL`), 4. テーブル定義 (参照), 5.1. 取得フロー (+3 more)

### Community 85 - "SettingsTab.vue"
Cohesion: 0.18
Nodes (6): {
  currentCategory,
  settings,
  categories,
  isRecording,
  shortcutInputRef,
  refreshSettings,
  saveSettings,
  openSettingsFile,
  pickDictionary,
  addTranslateGroup,
  removeTranslateGroup,
  renameTranslateGroup,
  toggleGroupActive,
  addPathToGroup,
  removePathFromGroup,
  downloadTemplate,
  pickLengthExcel,
  downloadLengthTemplate,
  openLengthFile,
  startRecording,
  formatShortcut,
  handleShortcutKey
}, emit, handleSaveAndEmit(), { simulateLoading }, showSettingsTrigger, Icons

### Community 86 - "plugin-manager.ts"
Cohesion: 0.18
Nodes (9): activePluginId, plugins, RegisteredPlugin, usePluginManager(), loadPlugins(), registerPlugin(), theme, Theme (+1 more)

### Community 87 - "large-paste-helper.ts"
Cohesion: 0.20
Nodes (10): handleMonacoPasteCapture(), runLargePasteWithModal(), ChunkedPasteParams, ChunkedPasteResult, formatPasteSize(), LARGE_PASTE_THRESHOLD, PASTE_CHUNK_SIZE, PasteProgressInfo (+2 more)

### Community 88 - "compilerOptions"
Cohesion: 0.17
Nodes (11): compilerOptions, allowSyntheticDefaultImports, declaration, esModuleInterop, lib, module, moduleResolution, outDir (+3 more)

### Community 89 - "Process"
Cohesion: 0.18
Nodes (10): 1. Understand the Issue, 2. Root Cause Analysis, 3. Plan the Fix, 4. Implement, 5. Verify, 6. Commit, Description, Fix Issue Command (+2 more)

### Community 90 - "JavaScript / TypeScript"
Cohesion: 0.18
Nodes (10): Async/Await, Code Style Guide, Comments, File Organization, Formatting, Functions, General Principles, Imports (+2 more)

### Community 91 - "Security Rules"
Cohesion: 0.18
Nodes (10): Authentication, Authorization, 🚨 CRITICAL — Never Violate These, Dependency Security, Environment Variables, HTTP Security Headers, Input Validation, Rate Limiting (+2 more)

### Community 92 - "useGlobalLoading"
Cohesion: 0.22
Nodes (6): useEditorFeatures(), globalLoading, useGlobalLoading(), showLoading(), simulateLoading(), updateProgress()

### Community 93 - "editor-search-helper.ts"
Cohesion: 0.25
Nodes (9): groupedSearchResults, performGlobalSearch(), EditorSearchMatch, escapeHtml(), GroupedSearchFile, groupSearchMatchesByFile(), normalizeSearchRoot(), renderHighlightedPreview() (+1 more)

### Community 94 - "java-definition.test.mjs"
Cohesion: 0.20
Nodes (9): findJavaDefinitionInText(), JAVA_KEYWORDS, JavaDefinitionLocation, defAbstract, defConstructor, defDefault, defFilter, defProcess (+1 more)

### Community 95 - "Deploy Command"
Cohesion: 0.20
Nodes (9): 1. Pre-deploy Checklist, 2. Build, 3. Deploy, 4. Post-deploy Verification, Deploy Command, Description, Rollback, Steps (+1 more)

### Community 96 - "REST API Design Standards"
Cohesion: 0.20
Nodes (9): API Conventions, Documentation, Filtering & Pagination, HTTP Methods, HTTP Status Codes, Naming Conventions, Request/Response Format, REST API Design Standards (+1 more)

### Community 97 - "Git Workflow"
Cohesion: 0.20
Nodes (9): Branch Naming, Branch Strategy (Git Flow), Commit Best Practices, Commit Message Format (Conventional Commits), Examples, Git Workflow, Pull Request Rules, Tags & Releases (+1 more)

### Community 98 - "Checklist"
Cohesion: 0.20
Nodes (9): Checklist, Commands, 🔴 Critical (Check First), 🟡 High Priority, ℹ️ Low / Informational, 🟢 Medium Priority, Output Format, Purpose (+1 more)

### Community 99 - "useEditorTabs"
Cohesion: 0.27
Nodes (7): useEditorTabs(), addTab(), getFileLanguage(), openFileByPath(), removeTab(), CSV Editor Formatting & Rainbow Highlighting (Sep 18, 2026), Java Method Navigation (Ctrl + Click Go to Definition)

### Community 100 - "/spec — Specification-Driven Development"
Cohesion: 0.22
Nodes (8): Next Step, Output, Phase 1: Discovery (Ask Questions), Phase 2: Generate Specification, Phase 3: Review & Confirm, Purpose, /spec — Specification-Driven Development, Workflow

### Community 101 - "Testing Standards"
Cohesion: 0.22
Nodes (8): Integration Test Example, Naming Conventions, Requirements, Test Commands, Test File Organization, Testing Pyramid, Testing Standards, Unit Test Example (Jest)

### Community 103 - "run"
Cohesion: 0.25
Nodes (7): collect_cli_file_paths(), instance_port_file(), run(), start_drop_ipc_server(), StartupDropFiles, take_startup_files(), try_forward_to_running_instance()

### Community 104 - "matchShortcut"
Cohesion: 0.25
Nodes (6): handleGlobalKeyDown(), useAppShell(), applyTheme(), loadSettings(), matchShortcut(), Fix Function Usages Modal (>2 usages), Next/Prev Tab Shortcuts, and Restore Settings (Sep 29, 2026)

### Community 105 - "components/FunctionUsagesModal.vue"
Cohesion: 0.28
Nodes (7): emit, handleItemClick(), handleKeyDown(), listContainerRef, modalContainerRef, props, FunctionUsageItem

### Community 106 - "cleanAndFormatSql"
Cohesion: 0.31
Nodes (8): formatInputText(), cleanAndFormatSql(), findMatchingParen(), formatInlineParen(), MAJOR_KEYWORDS, MINOR_KEYWORDS, NON_FUNCTION_PREV_KEYWORDS, shouldInlineParen()

### Community 108 - "database.md"
Cohesion: 0.25
Nodes (7): Connection Management, General Rules, Migrations, Naming Conventions, Query Best Practices, Security, Transactions

### Community 109 - "Error Handling"
Cohesion: 0.25
Nodes (7): Async Error Handling, Core Principles, Custom Error Class, Error Handling, Global Error Handler (Express), Throwing Errors, Validation Errors

### Community 110 - "? Language Policy ? ALWAYS ON"
Cohesion: 0.25
Nodes (7): Agent Rules, Artifacts & File Writes (English Only), Code, Example of correct behavior, Explanations & Responses (Chat Messages Only), ? Language Policy ? ALWAYS ON, ? Trigger Condition

### Community 111 - "Workflow Orchestration"
Cohesion: 0.25
Nodes (7): 1. Plan Node Default, 3. Self-Improvement Loop, 4. Verification Before Done, 5. Demand Elegance (Balanced), 6. Autonomous Bug Fizing, Core Principles, Workflow Orchestration

### Community 112 - "compilerOptions"
Cohesion: 0.25
Nodes (7): compilerOptions, allowSyntheticDefaultImports, composite, module, moduleResolution, skipLibCheck, include

### Community 113 - "TabContextMenu.vue"
Cohesion: 0.50
Nodes (7): closeMenu(), emit, handleCloseAll(), handleMoveLeft(), handleMoveRight(), onGlobalClick(), activeTabContextMenu

### Community 114 - "sql-editor-helper.ts"
Cohesion: 0.29
Nodes (7): computeLineCount(), escapeHtml(), highlightSqlForEditor(), SqlEditorFormatInput, SqlEditorFormatResult, highlightedSqlEditorHtml, sqlEditorLineCount

### Community 115 - "lesson.md"
Cohesion: 0.25
Nodes (7): detectScriptLanguage(), Compare Tab Navigation & Shared Architecture Lessons, Modal Scrolling & Shortcut Normalization Lessons, Non-Blocking Keyboard Handlers & Fast Localized AST Navigation Lessons, SQL Helper Logic Fix Lessons, SQL-Helper Sub-Tab Freeze Prevention & Vue 3 Monaco Reactivity Lessons, Usages Modal Freeze / Stun Root Cause & Permanent Solution (Usages Palette)

### Community 117 - "excel-virtual-helper.ts"
Cohesion: 0.29
Nodes (6): excelVirtualLeft, excelVirtualRight, computeVirtualRowWindow(), EXCEL_DEFAULT_OVERSCAN, EXCEL_DEFAULT_ROW_HEIGHT, VirtualRowWindow

### Community 118 - "Project Structure"
Cohesion: 0.33
Nodes (5): Environment Files, File Naming, Layered Architecture, Project Structure, Standard Folder Layout

### Community 119 - "default.json"
Cohesion: 0.33
Nodes (5): description, identifier, permissions, $schema, windows

### Community 120 - "showToast"
Cohesion: 0.33
Nodes (6): deleteEntry(), handleRefresh(), handleRefreshTechnical(), pickQuickTranslateFolder(), saveModalData(), showToast()

### Community 121 - "csv-align.test.mjs"
Cohesion: 0.47
Nodes (5): aligned, delimiterPositionsPerLine, getCharVisualWidth(), getVisualWidth(), lines

### Community 123 - "setZoomCenter"
Cohesion: 0.50
Nodes (5): handleWheel(), resetZoom(), setZoomCenter(), zoomIn(), zoomOut()

### Community 124 - "loadWorkspace"
Cohesion: 0.67
Nodes (4): createWorkspace(), deleteWorkspace(), loadWorkspace(), saveCurrentWorkspace()

### Community 125 - "closeExcelContextMenu"
Cohesion: 0.50
Nodes (4): closeExcelContextMenu(), onExcelCellMouseDown(), onExcelColMouseDown(), selectExcelColumn()

### Community 126 - "getExcelGrid"
Cohesion: 0.50
Nodes (4): excelGridLeft, excelGridRight, getExcelGrid(), getParsedExcelGrid()

### Community 127 - "getSheetsForFile"
Cohesion: 0.67
Nodes (3): aggregatedSheets, allAvailableSheets, getSheetsForFile()

## Knowledge Gaps
- **4 isolated node(s):** `vinx_universal`, `RFC-4180`, `RFC-4180`, `RFC-4180`
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 1413 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **11 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Icons` connect `SettingsTab.vue` to `EditorTab.vue`, `BatchTab.vue`, `CompareTab.vue`, `GitTab.vue`, `ImageCompare.vue`, `RevertTKTab.vue`, `DictionaryTable.vue`, `TranslateTab.vue`, `TranslationPane.vue`, `TabContextMenu.vue`, `App.vue`, `SQLHelperTab.vue`, `ExplorerNode.vue`, `ConvertFileTab.vue`, `ref_tauri_apps_api`?**
  _High betweenness centrality (0.019) - this node is a cross-community bridge._
- **What connects `vinx_universal`, `RFC-4180`, `RFC-4180` to the rest of the system?**
  _4 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `EditorTab.vue` be split into smaller, more focused modules?**
  _Cohesion score 0.020828950136755734 - nodes in this community are weakly interconnected._
- **Why does `useFileSystem()` connect `useFileSystem` to `EditorTab.vue`, `CompareTab.vue`, `useEditorTabs`, `useTranslateManager.ts`, `useSettings`, `useTranslateManager`, `ConvertFileTab.vue`, `sdk/src/index.ts`, `ref_tauri_apps_api`?**
  _High betweenness centrality (0.015) - this node is a cross-community bridge._
- **Should `BatchTab.vue` be split into smaller, more focused modules?**
  _Cohesion score 0.0544464609800363 - nodes in this community are weakly interconnected._
- **Why does `SQL Helper Improvements` connect `SQL Helper Improvements` to `function-navigation.ts`, `useEditorTabs`, `matchShortcut`, `csv-helper.ts`, `src/FunctionUsagesModal.vue`, `handleKeyDown`?**
  _High betweenness centrality (0.014) - this node is a cross-community bridge._
- **Should `CompareTab.vue` be split into smaller, more focused modules?**
  _Cohesion score 0.061224489795918366 - nodes in this community are weakly interconnected._