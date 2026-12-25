use std::fs;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;
use serde::{Deserialize, Serialize};
use tauri::{Emitter, Manager};
mod db;
mod search;
mod system_control;

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct FileNode {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub children: Vec<FileNode>,
    pub extension: String,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct FileMetadata {
    pub size: u64,
    pub modified_ms: u64,
}

#[tauri::command]
fn get_app_config_dir(app: tauri::AppHandle) -> Result<String, String> {
    let path = app.path().config_dir()
        .map_err(|e: tauri::Error| e.to_string())?
        .join("vinx_universal");
    if !path.exists() {
        fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    }
    Ok(path.to_string_lossy().to_string())
}


#[tauri::command]
fn get_settings(app: tauri::AppHandle) -> Result<String, String> {
    let path = app.path().config_dir()
        .map_err(|e: tauri::Error| e.to_string())?
        .join("vinx_universal")
        .join("settings.json");
    if !path.exists() {
        return Ok("{}".to_string());
    }
    fs::read_to_string(path).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_settings(app: tauri::AppHandle, settings: String) -> Result<(), String> {
    let path = app.path().config_dir()
        .map_err(|e: tauri::Error| e.to_string())?
        .join("vinx_universal");
    if !path.exists() {
        fs::create_dir_all(&path).map_err(|e| e.to_string())?;
    }
    fs::write(path.join("settings.json"), settings).map_err(|e| e.to_string())
}

#[tauri::command]
fn open_settings_file(app: tauri::AppHandle) -> Result<(), String> {
    let path = app.path().config_dir()
        .map_err(|e: tauri::Error| e.to_string())?
        .join("vinx_universal")
        .join("settings.json");
    if path.exists() {
        opener::reveal(&path).map_err(|e: opener::OpenError| e.to_string())?;
    }
    Ok(())
}

#[derive(serde::Serialize)]
struct FileReadResult {
    content: String,
    encoding: String,
}

fn decode_with_detected_encoding(bytes: &[u8]) -> FileReadResult {
    // Support BOM detection for UTF-8, UTF-16LE, UTF-16BE
    if bytes.len() >= 3 && bytes[0] == 0xef && bytes[1] == 0xbb && bytes[2] == 0xbf {
        return FileReadResult {
            content: String::from_utf8_lossy(&bytes[3..]).to_string(),
            encoding: "UTF-8 BOM".to_string(),
        };
    }
    if bytes.len() >= 2 {
        if bytes[0] == 0xff && bytes[1] == 0xfe {
            let (res, _, _) = encoding_rs::UTF_16LE.decode(&bytes[2..]);
            return FileReadResult {
                content: res.into_owned(),
                encoding: "UTF-16LE".to_string(),
            };
        }
        if bytes[0] == 0xfe && bytes[1] == 0xff {
            let (res, _, _) = encoding_rs::UTF_16BE.decode(&bytes[2..]);
            return FileReadResult {
                content: res.into_owned(),
                encoding: "UTF-16BE".to_string(),
            };
        }
    }

    // No BOM: try UTF-8 first
    let (res, _, has_errors) = encoding_rs::UTF_8.decode(bytes);
    if !has_errors {
        return FileReadResult {
            content: res.into_owned(),
            encoding: "UTF-8".to_string(),
        };
    }

    // Try Shift_JIS (common for Japanese files)
    let (res, _, has_errors) = encoding_rs::SHIFT_JIS.decode(bytes);
    if !has_errors {
        return FileReadResult {
            content: res.into_owned(),
            encoding: "Shift_JIS".to_string(),
        };
    }

    // Try EUC-JP
    let (res, _, has_errors) = encoding_rs::EUC_JP.decode(bytes);
    if !has_errors {
        return FileReadResult {
            content: res.into_owned(),
            encoding: "EUC-JP".to_string(),
        };
    }

    // Try ISO-2022-JP
    let (res, _, has_errors) = encoding_rs::ISO_2022_JP.decode(bytes);
    if !has_errors {
        return FileReadResult {
            content: res.into_owned(),
            encoding: "ISO-2022-JP".to_string(),
        };
    }

    // Fallback to Windows-1252
    let (res, _, _) = encoding_rs::WINDOWS_1252.decode(bytes);
    FileReadResult {
        content: res.into_owned(),
        encoding: "Windows-1252".to_string(),
    }
}

#[tauri::command]
fn read_file_content(path: String) -> Result<String, String> {
    let bytes = fs::read(&path).map_err(|e| e.to_string())?;
    Ok(decode_with_detected_encoding(&bytes).content)
}

#[tauri::command]
fn read_file_with_encoding(path: String) -> Result<FileReadResult, String> {
    let bytes = fs::read(&path).map_err(|e| e.to_string())?;
    Ok(decode_with_detected_encoding(&bytes))
}

#[tauri::command]
fn save_file_with_encoding(path: String, content: String, encoding: String) -> Result<(), String> {
    let normalized = encoding.trim().to_uppercase();
    let out_bytes: Vec<u8> = match normalized.as_str() {
        "UTF-8 BOM" => {
            let mut buf = Vec::with_capacity(3 + content.len());
            buf.extend_from_slice(&[0xef, 0xbb, 0xbf]);
            buf.extend_from_slice(content.as_bytes());
            buf
        }
        "SHIFT_JIS" | "SHIFT-JIS" | "SJIS" => {
            let (cow, _, _) = encoding_rs::SHIFT_JIS.encode(&content);
            cow.into_owned()
        }
        "EUC-JP" | "EUC_JP" => {
            let (cow, _, _) = encoding_rs::EUC_JP.encode(&content);
            cow.into_owned()
        }
        "ISO-2022-JP" => {
            let (cow, _, _) = encoding_rs::ISO_2022_JP.encode(&content);
            cow.into_owned()
        }
        "WINDOWS-1252" | "WIN-1252" => {
            let (cow, _, _) = encoding_rs::WINDOWS_1252.encode(&content);
            cow.into_owned()
        }
        "UTF-16LE" => {
            let mut buf = vec![0xff, 0xfe];
            for u in content.encode_utf16() {
                buf.extend_from_slice(&u.to_le_bytes());
            }
            buf
        }
        "UTF-16BE" => {
            let mut buf = vec![0xfe, 0xff];
            for u in content.encode_utf16() {
                buf.extend_from_slice(&u.to_be_bytes());
            }
            buf
        }
        _ => content.into_bytes(),
    };
    fs::write(path, out_bytes).map_err(|e| e.to_string())
}

#[tauri::command]
fn read_file_binary(path: String) -> Result<Vec<u8>, String> {
    fs::read(path).map_err(|e| e.to_string())
}

#[tauri::command]
fn write_file_binary(path: String, data: Vec<u8>) -> Result<(), String> {
    fs::write(path, data).map_err(|e| e.to_string())
}

#[tauri::command]
fn open_file_path(path: String) -> Result<(), String> {
    opener::reveal(Path::new(&path)).map_err(|e: opener::OpenError| e.to_string())
}

#[tauri::command]
fn open_path(path: String) -> Result<(), String> {
    opener::open(Path::new(&path)).map_err(|e: opener::OpenError| e.to_string())
}

#[tauri::command]
fn get_file_metadata(path: String) -> Result<FileMetadata, String> {
    let metadata = fs::metadata(&path).map_err(|e| e.to_string())?;
    let modified_ms = metadata
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    Ok(FileMetadata {
        size: metadata.len(),
        modified_ms,
    })
}

#[tauri::command]
fn read_dir_tree(path: String, depth: u32) -> Result<FileNode, String> {
    let root_path = Path::new(&path);
    if !root_path.exists() {
        return Err("Path does not exist".to_string());
    }
    build_node(root_path, 0, depth)
}

fn collect_excel_files(dir: &Path, out: &mut Vec<String>) {
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let entry_path = entry.path();
            let entry_name = entry_path
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_default();

            if entry_path.is_dir() {
                if entry_name.starts_with('.')
                    || entry_name == "node_modules"
                    || entry_name == "target"
                    || entry_name == "dist"
                {
                    continue;
                }
                collect_excel_files(&entry_path, out);
            } else if entry_path.is_file() {
                // Skip Office temporary lock files (e.g., ~$workbook.xlsx)
                if entry_name.starts_with("~$") {
                    continue;
                }
                if let Some(ext) = entry_path.extension() {
                    let ext_lower = ext.to_string_lossy().to_lowercase();
                    if ext_lower == "xlsx" || ext_lower == "xlsm" || ext_lower == "xls" {
                        out.push(entry_path.to_string_lossy().replace('\\', "/"));
                    }
                }
            }
        }
    }
}

#[tauri::command]
fn list_excel_files(path: String) -> Result<Vec<String>, String> {
    let root_path = Path::new(&path);
    if !root_path.exists() || !root_path.is_dir() {
        return Err("Path does not exist or is not a directory".to_string());
    }
    let mut files = vec![];
    collect_excel_files(root_path, &mut files);
    files.sort_by(|a, b| a.to_lowercase().cmp(&b.to_lowercase()));
    Ok(files)
}

fn remove_json_files_recursive(dir: &Path) -> u32 {
    let mut removed = 0;
    if let Ok(entries) = fs::read_dir(dir) {
        for entry in entries.flatten() {
            let entry_path = entry.path();
            if entry_path.is_dir() {
                removed += remove_json_files_recursive(&entry_path);
            } else if entry_path.is_file() {
                let is_json = entry_path
                    .extension()
                    .map(|e| e.to_string_lossy().eq_ignore_ascii_case("json"))
                    .unwrap_or(false);
                if is_json && fs::remove_file(&entry_path).is_ok() {
                    removed += 1;
                }
            }
        }
    }
    removed
}

#[tauri::command]
fn clear_translate_cache(app: tauri::AppHandle) -> Result<u32, String> {
    let config_dir = app
        .path()
        .config_dir()
        .map_err(|e: tauri::Error| e.to_string())?
        .join("vinx_universal");
    if !config_dir.exists() {
        return Ok(0);
    }

    let mut count = 0;
    let translate_cache_dir = config_dir.join("translate_cache");
    if translate_cache_dir.exists() {
        count += remove_json_files_recursive(&translate_cache_dir);
    }

    let legacy_cache_dir = config_dir.join("cache");
    if legacy_cache_dir.exists() {
        count += remove_json_files_recursive(&legacy_cache_dir);
    }

    // Remove legacy top-level JSON cache files while preserving settings.json and history.json
    if let Ok(entries) = fs::read_dir(&config_dir) {
        for entry in entries.flatten() {
            let entry_path = entry.path();
            if !entry_path.is_file() {
                continue;
            }
            let is_json = entry_path
                .extension()
                .map(|e| e.to_string_lossy().eq_ignore_ascii_case("json"))
                .unwrap_or(false);
            if !is_json {
                continue;
            }
            let file_name = entry_path
                .file_name()
                .map(|n| n.to_string_lossy().to_lowercase())
                .unwrap_or_default();
            if file_name == "settings.json" || file_name == "history.json" {
                continue;
            }
            if fs::remove_file(&entry_path).is_ok() {
                count += 1;
            }
        }
    }

    Ok(count)
}

#[tauri::command]
fn list_files_in_dir(path: String, extension: String) -> Result<Vec<String>, String> {
    let root_path = Path::new(&path);
    if !root_path.exists() || !root_path.is_dir() {
        return Err("Path does not exist or is not a directory".to_string());
    }
    
    let mut files = vec![];
    if let Ok(entries) = fs::read_dir(root_path) {
        for entry in entries.flatten() {
            let entry_path = entry.path();
            if entry_path.is_file() {
                if let Some(ext) = entry_path.extension() {
                    if ext.to_string_lossy().to_lowercase() == extension.to_lowercase() {
                        if let Some(full_path) = entry_path.to_str() {
                            files.push(full_path.to_string());
                        }
                    }
                }
            }
        }
    }
    
    files.sort();
    Ok(files)
}

fn build_node(path: &Path, depth: u32, max_depth: u32) -> Result<FileNode, String> {
    let name = path.file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "/".to_string());
    let path_str = path.to_string_lossy().to_string();
    let is_dir = path.is_dir();
    let extension = path.extension()
        .map(|e| e.to_string_lossy().to_string())
        .unwrap_or_default();

    let mut children = vec![];

    if is_dir && depth < max_depth {
        if let Ok(entries) = fs::read_dir(path) {
            for entry in entries.flatten() {
                let entry_path = entry.path();
                let entry_name = entry_path.file_name()
                    .map(|n| n.to_string_lossy().to_string())
                    .unwrap_or_default();
                // Filter out Git internals and common build artifacts
                if entry_name == ".git" || entry_name == "node_modules" || entry_name == "target" || entry_name == "dist" {
                    continue;
                }

                
                if let Ok(child) = build_node(&entry_path, depth + 1, max_depth) {
                    children.push(child);
                }
            }
        }
    }

    children.sort_by(|a, b| {
        if a.is_dir != b.is_dir {
            b.is_dir.cmp(&a.is_dir)
        } else {
            a.name.to_lowercase().cmp(&b.name.to_lowercase())
        }
    });

    Ok(FileNode { name, path: path_str, is_dir, children, extension })
}

#[tauri::command]
fn git_execute(args: Vec<String>, cwd: String) -> Result<String, String> {
    use std::process::Command;
    let mut command = Command::new("git");

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        command.creation_flags(CREATE_NO_WINDOW);
    }

    let full_command = format!("git {}", args.join(" "));
    let output = command
        .args(&args)
        .current_dir(&cwd)
        .output()
        .map_err(|e| format!("Failed to execute '{}': {}", full_command, e))?;

    let decode_output = |bytes: &[u8]| -> String {
        // Try UTF-8 first
        let (res, _, has_errors) = encoding_rs::UTF_8.decode(bytes);
        if !has_errors {
            return res.into_owned();
        }
        // Fall back to Shift-JIS for Japanese Windows environments
        let (res, _, has_errors) = encoding_rs::SHIFT_JIS.decode(bytes);
        if !has_errors {
            return res.into_owned();
        }
        // Last resort: lossy UTF-8
        String::from_utf8_lossy(bytes).to_string()
    };

    if output.status.success() {
        Ok(decode_output(&output.stdout).trim_end().to_string())
    } else {
        Err(decode_output(&output.stderr).trim_end().to_string())
    }
}

#[tauri::command]
fn save_file_content(path: String, content: String) -> Result<(), String> {
    fs::write(path, content).map_err(|e| e.to_string())
}

fn escape_ps_single_quoted(val: &str) -> String {
    val.replace('\'', "''")
}

#[tauri::command]
fn open_excel_at_sheet(path: String, sheet_name: String) -> Result<(), String> {
    use std::process::Command;

    // Normalize path for Windows and escape single quotes for PowerShell single-quoted strings
    let normalized_path = escape_ps_single_quoted(&path.replace('/', "\\"));
    let escaped_sheet = escape_ps_single_quoted(&sheet_name);

    // Create a temporary PowerShell script to use COM automation
    let ps_script = format!(r#"
        $ErrorActionPreference = "Stop"
        $targetPath = '{}'
        $targetSheet = '{}'
        try {{
            $excel = [System.Runtime.InteropServices.Marshal]::GetActiveObject("Excel.Application")
            $excelWasRunning = $true
        }} catch {{
            $excel = New-Object -ComObject Excel.Application
            $excelWasRunning = $false
        }}

        $excel.Visible = $true
        $workbook = $null

        # Check if the file is already open
        foreach ($wb in $excel.Workbooks) {{
            if ($wb.FullName -eq $targetPath) {{
                $workbook = $wb
                break
            }}
        }}

        # If not open, open it
        if ($null -eq $workbook) {{
            $workbook = $excel.Workbooks.Open($targetPath)
        }}

        # Activate the specific sheet
        try {{
            $sheet = $workbook.Sheets.Item($targetSheet)
            $sheet.Activate()
            # Bring Excel to front (using shell application)
            $wshell = New-Object -ComObject Wscript.Shell
            $wshell.AppActivate($excel.Caption)
        }} catch {{
            Write-Error "Sheet not found"
        }}
    "#, normalized_path, escaped_sheet);
    
    let mut command = Command::new("powershell");
    command.arg("-NoProfile")
           .arg("-Command")
           .arg(&ps_script);
           
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        command.creation_flags(CREATE_NO_WINDOW);
    }
    
    match command.output() {
        Ok(output) => {
            if output.status.success() {
                Ok(())
            } else {
                let err = String::from_utf8_lossy(&output.stderr);
                Err(format!("PowerShell error: {}", err))
            }
        },
        Err(e) => Err(format!("Failed to execute PowerShell: {}", e)),
    }
}


struct StartupDropFiles(Mutex<Vec<String>>);

fn instance_port_file() -> PathBuf {
    std::env::temp_dir().join("vinx_universal_drop_ipc.port")
}

fn collect_cli_file_paths() -> Vec<String> {
    std::env::args()
        .skip(1)
        .filter_map(|arg| {
            let trimmed = arg.trim().trim_matches('"').to_string();
            if trimmed.is_empty() || trimmed.starts_with('-') {
                return None;
            }
            if Path::new(&trimmed).is_file() {
                Some(trimmed)
            } else {
                None
            }
        })
        .collect()
}

fn try_forward_to_running_instance(paths: &[String]) -> bool {
    if paths.is_empty() {
        return false;
    }
    let port_str = match fs::read_to_string(instance_port_file()) {
        Ok(s) => s,
        Err(_) => return false,
    };
    let port: u16 = match port_str.trim().parse() {
        Ok(p) if p > 0 => p,
        _ => return false,
    };
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    let mut stream = match TcpStream::connect_timeout(&addr, Duration::from_millis(250)) {
        Ok(s) => s,
        Err(_) => return false,
    };
    let _ = stream.set_write_timeout(Some(Duration::from_millis(500)));
    let payload = match serde_json::to_vec(paths) {
        Ok(v) => v,
        Err(_) => return false,
    };
    stream.write_all(&payload).is_ok()
}

fn start_drop_ipc_server(app_handle: tauri::AppHandle) {
    let listener = match TcpListener::bind("127.0.0.1:0") {
        Ok(l) => l,
        Err(_) => return,
    };
    let port = match listener.local_addr() {
        Ok(addr) => addr.port(),
        Err(_) => return,
    };
    let _ = fs::write(instance_port_file(), port.to_string());

    std::thread::spawn(move || {
        for incoming in listener.incoming() {
            let stream = match incoming {
                Ok(s) => s,
                Err(_) => continue,
            };
            let _ = stream.set_read_timeout(Some(Duration::from_millis(500)));
            let mut buf = Vec::new();
            if stream.take(65536).read_to_end(&mut buf).is_err() {
                continue;
            }
            let paths: Vec<String> = match serde_json::from_slice(&buf) {
                Ok(p) => p,
                Err(_) => continue,
            };
            let valid_paths: Vec<String> = paths
                .into_iter()
                .filter(|p| Path::new(p).is_file())
                .collect();
            if valid_paths.is_empty() {
                continue;
            }
            if let Some(window) = app_handle.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
            let _ = app_handle.emit("external-file-drop", valid_paths);
        }
    });
}

#[tauri::command]
fn take_startup_files(state: tauri::State<'_, StartupDropFiles>) -> Vec<String> {
    let mut guard = state.0.lock().unwrap_or_else(|e| e.into_inner());
    std::mem::take(&mut *guard)
}

#[tauri::command]
fn copy_files_to_clipboard(paths: Vec<String>) -> Result<usize, String> {
    let valid_paths: Vec<String> = paths
        .into_iter()
        .map(|p| p.trim().to_string())
        .filter(|p| !p.is_empty() && Path::new(p).exists())
        .collect();

    if valid_paths.is_empty() {
        return Err("No valid files or folders to copy".to_string());
    }

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        use std::process::Command;
        const CREATE_NO_WINDOW: u32 = 0x08000000;

        let joined = valid_paths.join("\n");
        let ps_script = "$paths = @($env:VINX_CLIPBOARD_PATHS -split \"`r?`n\" | Where-Object { $_ -ne '' }); if ($paths.Count -gt 0) { Set-Clipboard -LiteralPath $paths }";

        let mut command = Command::new("powershell");
        command
            .arg("-NoProfile")
            .arg("-STA")
            .arg("-Command")
            .arg(ps_script)
            .env("VINX_CLIPBOARD_PATHS", joined)
            .creation_flags(CREATE_NO_WINDOW);

        let output = command.output().map_err(|e| format!("Failed to invoke PowerShell: {}", e))?;
        if !output.status.success() {
            let err = String::from_utf8_lossy(&output.stderr);
            return Err(format!("Failed to copy files to clipboard: {}", err.trim()));
        }
    }

    Ok(valid_paths.len())
}

#[tauri::command]
fn create_dir_all(path: String) -> Result<(), String> {
    fs::create_dir_all(path).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let startup_files = collect_cli_file_paths();
    if try_forward_to_running_instance(&startup_files) {
        return;
    }

    tauri::Builder::default()
        .manage(StartupDropFiles(Mutex::new(startup_files)))
        .setup(|app| {
            db::init_db(app.handle())?;
            start_drop_ipc_server(app.handle().clone());
            Ok(())
        })
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .invoke_handler(tauri::generate_handler![
            get_settings,
            save_settings,
            get_app_config_dir,
            take_startup_files,
            save_file_content,
            copy_files_to_clipboard,
            create_dir_all,
            open_excel_at_sheet,
            open_settings_file,
            read_file_content,
            read_file_with_encoding,
            save_file_with_encoding,
            read_file_binary,
            write_file_binary,
            open_file_path,
            open_path,
            read_dir_tree,
            git_execute,
            list_files_in_dir,
            list_excel_files,
            search::search_in_files,
            get_file_metadata,
            clear_translate_cache,
            system_control::get_system_control,
            system_control::list_system_controls,
            system_control::set_system_control
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}