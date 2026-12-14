# Repository Agent Instructions (`vinx_universal`)

## 1. Workspace Architecture

`vinx_universal` is an npm workspaces monorepo for a Tauri + Vue 3 + TypeScript desktop utility suite:

- `packages/core/` — Application shell (`src/App.vue`, `src/composables/`, `src/components/`, `src/utils/plugin-manager.ts`) and Rust Tauri backend (`src-tauri/src/lib.rs`).
  - Workspace plugins are discovered automatically via `import.meta.glob('../../../plugins/*/src/index.ts')` in `packages/core/src/utils/plugin-manager.ts` and ordered in the tab bar (`SQL-Helper`, `Translate`, `Compare`, `RevertTK`, `Editor`, `Batch`, `Convert File`).
- `packages/sdk/` — Shared `@vinx/sdk` library exporting composables (`useFileSystem`, `useSettings`, `useClipboard`, `useGlobalLoading`, `useGit`), `cleanAndFormatSql`, `Icons`, reactive store state, security helpers, and types.
- `packages/plugins/*/` — Modular feature tabs:
  - Active tabs: `sql-helper`, `translate`, `compare`, `revert-tk`, `editor`, `batch`, `convert-file`
  - Auxiliary/hidden plugins: `config`, `chill`, `git`
- `tests/` — Vitest unit and helper test suites (`tests/*.test.mjs`).

## 2. Graphify Knowledge-Graph Workflow

This workspace is configured to work with the **Graphify** Antigravity plugin (`graphifyy` CLI) for AST-based codebase navigation and dependency analysis (`graphify-out/`).

### CLI Invocation on Windows

Use `graphify` directly if Python `Scripts` is on `PATH`, or invoke the installed executable / Python Launcher:

```powershell
# Direct executable
& 'C:\Users\09204113161\AppData\Local\Python\pythoncore-3.14-64\Scripts\graphify.exe' --help

# Python Launcher fallback
py -m graphify --help
```

### Standard Graphify Commands

- **Build or refresh the graph** (AST-only, no LLM token cost):
  ```powershell
  py -m graphify update .
  # Use --force after refactors or file deletions that shrink node counts:
  py -m graphify update . --force
  ```
- **Architecture & hub overview**:
  - Read `graphify-out/GRAPH_REPORT.md` for community clusters, architectural bridges, and high-degree hub ("god") nodes.
  - Run `py -m graphify god-nodes` or `py -m graphify cycles`.
- **Fast structural lookups (`file:line` output, cheaper than broad search)**:
  - `py -m graphify def <NAME>`
  - `py -m graphify callers <NAME>` / `py -m graphify callees <NAME>`
  - `py -m graphify chain <FROM> <TO>`
  - `py -m graphify importers <FILE_OR_MODULE>`
  - `py -m graphify tests <NAME>`
  - `py -m graphify outline <FILE>`
- **Impact & cross-file traversal**:
  - `py -m graphify query "<question>" --budget 2000 --depth 2`
  - `py -m graphify path "<NodeA>" "<NodeB>"`
  - `py -m graphify explain "<Node>"`
  - `py -m graphify affected "<Node>"`

### Agent Usage Rules

1. When `graphify-out/graph.json` exists, consult Graphify (`def`, `callers`, `affected`, `query`, or `graphify-out/GRAPH_REPORT.md`) before broad raw-file grepping, and read raw source files only for the targeted paths and line ranges returned.
2. When `graphify-out/` does not exist yet, fall back cleanly to normal targeted search (`Select-String` / `read_file`) or build the graph with `py -m graphify update .` when doing multi-module architectural exploration.
3. After structural edits (adding/removing plugins, splitting modules, or deleting files), refresh the graph with `py -m graphify update .` (or `--force` if nodes were removed).

## 3. Build, Test, and Development Commands

- **Run unit tests**:
  ```powershell
  npx vitest run
  ```
- **Type-check and build frontend (`packages/core`)**:
  ```powershell
  npm run build -w packages/core
  ```
- **Start Vite dev server**:
  ```powershell
  npm run dev
  ```
- **Run Tauri desktop CLI**:
  ```powershell
  npm run tauri -w packages/core
  ```

## 4. Coding & Communication Conventions

- Follow `.agents/CLAUDE.md` and all rules under `.agents/rules/` (`clean-code.md`, `code-style.md`, `error-handling.md`, `security.md`, `testing.md`, `reply-code.md`, etc.).
- **Language Policy (`.agents/rules/reply-code.md`)**:
  - Write **all code, identifiers, comments, markdown docs, and written files in English only** (prevents Windows non-UTF-8 encoding issues).
  - Write **chat explanations and user responses in Vietnamese**.
