use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;

use ignore::{WalkBuilder, WalkState};
use serde::{Deserialize, Serialize};

const MAX_FILE_SIZE_BYTES: u64 = 3 * 1024 * 1024;
const BINARY_PROBE_BYTES: usize = 4096;
const DEFAULT_MAX_RESULTS: usize = 500;
const HARD_MAX_RESULTS: usize = 2000;
const MAX_MATCHES_PER_FILE: usize = 50;
const MAX_PREVIEW_CHARS: usize = 180;

const SKIP_DIRS: &[&str] = &[
    ".git",
    "node_modules",
    "target",
    "dist",
    "build",
    "out",
    ".next",
    ".nuxt",
    "vendor",
    "coverage",
    "__pycache__",
    ".idea",
    ".gradle",
    "obj",
];

const BINARY_EXTENSIONS: &[&str] = &[
    "png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "svgz",
    "pdf", "zip", "gz", "tar", "7z", "rar", "bz2", "xz",
    "jar", "war", "ear", "class", "exe", "dll", "so", "dylib", "o", "a", "lib", "pdb",
    "xlsx", "xls", "xlsm", "xlsb", "docx", "doc", "pptx", "ppt",
    "mp3", "mp4", "wav", "avi", "mov", "mkv", "flac", "ogg", "webm",
    "ttf", "otf", "woff", "woff2", "eot",
    "db", "sqlite", "sqlite3", "wasm", "pyc", "pyo",
];

#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SearchInFilesRequest {
    pub root_path: String,
    pub query: String,
    #[serde(default)]
    pub case_sensitive: bool,
    #[serde(default)]
    pub whole_word: bool,
    #[serde(default)]
    pub include_pattern: String,
    #[serde(default)]
    pub exclude_pattern: String,
    #[serde(default)]
    pub max_results: Option<usize>,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SearchFileMatch {
    pub path: String,
    pub full_path: String,
    pub line: usize,
    pub column: usize,
    pub match_length: usize,
    pub preview: String,
    pub preview_match_start: usize,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(rename_all = "camelCase")]
pub struct SearchInFilesResponse {
    pub matches: Vec<SearchFileMatch>,
    pub total_matches: usize,
    pub scanned_files: usize,
    pub truncated: bool,
    pub elapsed_ms: u64,
}

fn is_word_char(c: char) -> bool {
    c.is_alphanumeric() || c == '_'
}

fn is_binary_extension(path: &Path) -> bool {
    let ext = match path.extension().and_then(|e| e.to_str()) {
        Some(e) => e.to_ascii_lowercase(),
        None => return false,
    };
    BINARY_EXTENSIONS.iter().any(|&b| b == ext)
}

fn parse_include_filters(raw: &str) -> Vec<String> {
    raw.split(|c| c == ',' || c == '|')
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty())
        .collect()
}

fn parse_exclude_filters(raw: &str) -> Vec<String> {
    raw.split(|c| c == ',' || c == '|')
        .map(|s| {
            let normalized = s.trim().replace('\\', "/").to_ascii_lowercase();
            normalized
                .trim_start_matches("./")
                .trim_end_matches('/')
                .to_string()
        })
        .filter(|s| !s.is_empty())
        .collect()
}

fn matches_exclude_filters(
    rel_path_lower: &str,
    full_path_lower: &str,
    file_name_lower: &str,
    filters: &[String],
) -> bool {
    if filters.is_empty() {
        return false;
    }
    let rel = rel_path_lower.trim_start_matches('/').trim_end_matches('/');
    let full = full_path_lower.trim_end_matches('/');

    for f in filters {
        if let Some(suffix) = f.strip_prefix('*') {
            if file_name_lower.ends_with(suffix) || rel.ends_with(suffix) {
                return true;
            }
            continue;
        }
        if f.starts_with('.') && !f.contains('/') {
            if file_name_lower.ends_with(f) || file_name_lower == f {
                return true;
            }
            continue;
        }
        // Full path match (e.g. d:/project/legacy)
        if full == f || full.starts_with(&format!("{}/", f)) {
            return true;
        }
        // Relative path or folder/file segment match
        let clean_rel_filter = f.trim_start_matches('/');
        if rel == clean_rel_filter
            || rel.starts_with(&format!("{}/", clean_rel_filter))
            || rel.ends_with(&format!("/{}", clean_rel_filter))
            || rel.contains(&format!("/{}/", clean_rel_filter))
            || (clean_rel_filter.contains('/') && rel.contains(clean_rel_filter))
            || file_name_lower == clean_rel_filter
        {
            return true;
        }
    }
    false
}

fn matches_include_filters(rel_path_lower: &str, file_name_lower: &str, filters: &[String]) -> bool {
    if filters.is_empty() {
        return true;
    }
    for f in filters {
        if let Some(suffix) = f.strip_prefix('*') {
            if file_name_lower.ends_with(suffix) || rel_path_lower.ends_with(suffix) {
                return true;
            }
        } else if f.starts_with('.') {
            if file_name_lower.ends_with(f) {
                return true;
            }
        } else if rel_path_lower.contains(f) || file_name_lower.contains(f) {
            return true;
        }
    }
    false
}

fn looks_binary(bytes: &[u8]) -> bool {
    let probe_len = bytes.len().min(BINARY_PROBE_BYTES);
    bytes[..probe_len].contains(&0u8)
}

fn decode_text_fast(bytes: &[u8]) -> Option<String> {
    if looks_binary(bytes) {
        return None;
    }
    if let Ok(utf8) = std::str::from_utf8(bytes) {
        return Some(utf8.to_string());
    }
    let (decoded, _, _) = encoding_rs::SHIFT_JIS.decode(bytes);
    Some(decoded.into_owned())
}

fn build_preview(line: &str, match_char_start: usize, match_char_len: usize) -> (String, usize) {
    let chars: Vec<char> = line.chars().collect();
    let total = chars.len();

    // Trim leading horizontal whitespace while tracking char offset
    let mut lead = 0;
    while lead < total && (chars[lead] == ' ' || chars[lead] == '\t') {
        lead += 1;
    }
    let mut tail = total;
    while tail > lead && (chars[tail - 1] == ' ' || chars[tail - 1] == '\t' || chars[tail - 1] == '\r') {
        tail -= 1;
    }

    let trimmed = &chars[lead..tail];
    let adj_start = match_char_start.saturating_sub(lead);

    if trimmed.len() <= MAX_PREVIEW_CHARS {
        let preview: String = trimmed.iter().collect();
        return (preview, adj_start.min(trimmed.len()));
    }

    let context_before = 45usize;
    let win_start = adj_start.saturating_sub(context_before);
    let win_end = (win_start + MAX_PREVIEW_CHARS).min(trimmed.len());

    let mut out = String::new();
    let mut match_offset = adj_start.saturating_sub(win_start);
    if win_start > 0 {
        out.push_str("...");
        match_offset += 3;
    }
    for &c in &trimmed[win_start..win_end] {
        out.push(c);
    }
    if win_end < trimmed.len() {
        out.push_str("...");
    }

    let max_valid_start = out.chars().count().saturating_sub(match_char_len.min(out.chars().count()));
    (out, match_offset.min(max_valid_start))
}

fn find_line_matches(
    line: &str,
    query: &str,
    query_lower: &str,
    case_sensitive: bool,
    whole_word: bool,
) -> Vec<(usize, usize)> {
    let mut hits = Vec::new();
    let haystack_owned;
    let (haystack, needle): (&str, &str) = if case_sensitive {
        (line, query)
    } else {
        haystack_owned = line.to_lowercase();
        (&haystack_owned, query_lower)
    };

    if needle.is_empty() {
        return hits;
    }

    let needle_char_len = needle.chars().count();
    let mut search_byte_offset = 0usize;

    while search_byte_offset <= haystack.len() {
        let Some(rel_byte) = haystack[search_byte_offset..].find(needle) else {
            break;
        };
        let abs_byte = search_byte_offset + rel_byte;
        let end_byte = abs_byte + needle.len();

        let boundary_ok = if whole_word {
            let prev_char = haystack[..abs_byte].chars().next_back();
            let next_char = haystack[end_byte..].chars().next();
            let prev_ok = prev_char.map(|c| !is_word_char(c)).unwrap_or(true);
            let next_ok = next_char.map(|c| !is_word_char(c)).unwrap_or(true);
            prev_ok && next_ok
        } else {
            true
        };

        if boundary_ok {
            let char_col = haystack[..abs_byte].chars().count();
            hits.push((char_col, needle_char_len));
            // Limit per-line hits to keep minified lines fast
            if hits.len() >= 10 {
                break;
            }
        }

        search_byte_offset = end_byte.max(abs_byte + 1);
        while search_byte_offset < haystack.len() && !haystack.is_char_boundary(search_byte_offset) {
            search_byte_offset += 1;
        }
    }

    hits
}

fn run_search_blocking(request: SearchInFilesRequest) -> Result<SearchInFilesResponse, String> {
    let start = Instant::now();
    let query = request.query.trim().to_string();
    if query.is_empty() {
        return Ok(SearchInFilesResponse {
            matches: Vec::new(),
            total_matches: 0,
            scanned_files: 0,
            truncated: false,
            elapsed_ms: 0,
        });
    }

    let root = PathBuf::from(&request.root_path);
    if !root.exists() || !root.is_dir() {
        return Err(format!("Search root directory not found: {}", request.root_path));
    }

    let max_results = request
        .max_results
        .unwrap_or(DEFAULT_MAX_RESULTS)
        .clamp(1, HARD_MAX_RESULTS);
    let query_lower = query.to_lowercase();
    let include_filters = Arc::new(parse_include_filters(&request.include_pattern));
    let exclude_filters = Arc::new(parse_exclude_filters(&request.exclude_pattern));
    let case_sensitive = request.case_sensitive;
    let whole_word = request.whole_word;

    let results: Arc<Mutex<Vec<SearchFileMatch>>> = Arc::new(Mutex::new(Vec::with_capacity(max_results.min(256))));
    let match_count = Arc::new(AtomicUsize::new(0));
    let scanned_files = Arc::new(AtomicUsize::new(0));
    let truncated = Arc::new(AtomicBool::new(false));
    let root_arc = Arc::new(root.clone());
    let query_arc = Arc::new(query);
    let query_lower_arc = Arc::new(query_lower);

    let threads = num_cpus::get().clamp(2, 8);
    let mut builder = WalkBuilder::new(&root);
    let filter_root = Arc::clone(&root_arc);
    let filter_excludes = Arc::clone(&exclude_filters);
    builder
        .hidden(false)
        .git_ignore(true)
        .git_global(false)
        .git_exclude(true)
        .threads(threads)
        .filter_entry(move |entry| {
            if entry.depth() == 0 {
                return true;
            }
            if entry.file_type().map(|ft| ft.is_dir()).unwrap_or(false) {
                if let Some(name) = entry.file_name().to_str() {
                    if SKIP_DIRS.iter().any(|&skip| skip.eq_ignore_ascii_case(name)) {
                        return false;
                    }
                }
            }
            if !filter_excludes.is_empty() {
                let entry_path = entry.path();
                let rel_lower = entry_path
                    .strip_prefix(filter_root.as_path())
                    .unwrap_or(entry_path)
                    .to_string_lossy()
                    .replace('\\', "/")
                    .to_ascii_lowercase();
                let full_lower = entry_path
                    .to_string_lossy()
                    .replace('\\', "/")
                    .to_ascii_lowercase();
                let name_lower = entry
                    .file_name()
                    .to_str()
                    .unwrap_or("")
                    .to_ascii_lowercase();
                if matches_exclude_filters(&rel_lower, &full_lower, &name_lower, &filter_excludes) {
                    return false;
                }
            }
            true
        });

    let walker = builder.build_parallel();
    walker.run(|| {
        let results = Arc::clone(&results);
        let match_count = Arc::clone(&match_count);
        let scanned_files = Arc::clone(&scanned_files);
        let truncated = Arc::clone(&truncated);
        let root_arc = Arc::clone(&root_arc);
        let query_arc = Arc::clone(&query_arc);
        let query_lower_arc = Arc::clone(&query_lower_arc);
        let include_filters = Arc::clone(&include_filters);

        Box::new(move |entry_res| {
            if truncated.load(Ordering::Relaxed) {
                return WalkState::Quit;
            }

            let entry = match entry_res {
                Ok(e) => e,
                Err(_) => return WalkState::Continue,
            };

            if !entry.file_type().map(|ft| ft.is_file()).unwrap_or(false) {
                return WalkState::Continue;
            }

            let path = entry.path();
            if is_binary_extension(path) {
                return WalkState::Continue;
            }

            let rel_path = path
                .strip_prefix(root_arc.as_path())
                .unwrap_or(path)
                .to_string_lossy()
                .replace('\\', "/");
            let file_name_lower = path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            let rel_path_lower = rel_path.to_ascii_lowercase();

            if !matches_include_filters(&rel_path_lower, &file_name_lower, &include_filters) {
                return WalkState::Continue;
            }

            if let Ok(meta) = entry.metadata() {
                if meta.len() == 0 || meta.len() > MAX_FILE_SIZE_BYTES {
                    return WalkState::Continue;
                }
            }

            let bytes = match fs::read(path) {
                Ok(b) => b,
                Err(_) => return WalkState::Continue,
            };

            scanned_files.fetch_add(1, Ordering::Relaxed);

            let Some(content) = decode_text_fast(&bytes) else {
                return WalkState::Continue;
            };

            let full_path = path.to_string_lossy().to_string();
            let mut file_hits: Vec<SearchFileMatch> = Vec::new();

            for (idx, line) in content.lines().enumerate() {
                if file_hits.len() >= MAX_MATCHES_PER_FILE {
                    break;
                }
                let line_matches = find_line_matches(
                    line,
                    &query_arc,
                    &query_lower_arc,
                    case_sensitive,
                    whole_word,
                );
                for (char_col, match_len) in line_matches {
                    if file_hits.len() >= MAX_MATCHES_PER_FILE {
                        break;
                    }
                    let (preview, preview_match_start) = build_preview(line, char_col, match_len);
                    file_hits.push(SearchFileMatch {
                        path: rel_path.clone(),
                        full_path: full_path.clone(),
                        line: idx + 1,
                        column: char_col + 1,
                        match_length: match_len,
                        preview,
                        preview_match_start,
                    });
                }
            }

            if !file_hits.is_empty() {
                let mut guard = results.lock().unwrap();
                for hit in file_hits {
                    if guard.len() >= max_results {
                        truncated.store(true, Ordering::Relaxed);
                        return WalkState::Quit;
                    }
                    guard.push(hit);
                    match_count.fetch_add(1, Ordering::Relaxed);
                }
            }

            WalkState::Continue
        })
    });

    let mut final_matches = Arc::try_unwrap(results)
        .map(|m| m.into_inner().unwrap())
        .unwrap_or_else(|arc| arc.lock().unwrap().clone());

    final_matches.sort_by(|a, b| {
        a.path
            .cmp(&b.path)
            .then_with(|| a.line.cmp(&b.line))
            .then_with(|| a.column.cmp(&b.column))
    });

    let total_matches = final_matches.len();
    Ok(SearchInFilesResponse {
        matches: final_matches,
        total_matches,
        scanned_files: scanned_files.load(Ordering::Relaxed),
        truncated: truncated.load(Ordering::Relaxed),
        elapsed_ms: start.elapsed().as_millis() as u64,
    })
}

#[tauri::command]
pub async fn search_in_files(request: SearchInFilesRequest) -> Result<SearchInFilesResponse, String> {
    tauri::async_runtime::spawn_blocking(move || run_search_blocking(request))
        .await
        .map_err(|e| format!("Search task failed: {}", e))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_and_match_exclude_filters() {
        let filters = parse_exclude_filters("src\\legacy, dist | *.min.js | D:\\work\\proj\\ignored_dir\\");
        assert_eq!(
            filters,
            vec!["src/legacy", "dist", "*.min.js", "d:/work/proj/ignored_dir"]
        );

        assert!(matches_exclude_filters("src/legacy/foo.java", "d:/work/proj/src/legacy/foo.java", "foo.java", &filters));
        assert!(matches_exclude_filters("packages/dist/app.js", "d:/work/proj/packages/dist/app.js", "app.js", &filters));
        assert!(matches_exclude_filters("web/js/app.min.js", "d:/work/proj/web/js/app.min.js", "app.min.js", &filters));
        assert!(matches_exclude_filters("ignored_dir/a.txt", "d:/work/proj/ignored_dir/a.txt", "a.txt", &filters));
        assert!(!matches_exclude_filters("src/main/app.java", "d:/work/proj/src/main/app.java", "app.java", &filters));
    }
}
