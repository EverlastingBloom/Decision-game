// Desktop shell for Mandate (D-053). It hosts the client in WebView2, keeps the game's files
// (store.rs, D-141) and closes the window once they are written. The simulation stays in
// TypeScript (packages/core), so determinism is unchanged.

// Release builds run without a console window on Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod store;

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use store::{Code, Store, UNKNOWN};
use tauri::{Emitter, Manager, State, WebviewWindow, WindowEvent};

/// Set to a folder to keep the game's files there instead (tests of the release build).
const DATA_DIR_VAR: &str = "MANDATE_DATA_DIR";
/// Tells the page that the player wants to close the window (tauri.ts).
const CLOSING: &str = "mandate-closing";
/// How long the page may take to finish its saves before the window closes anyway.
const CLOSE_WAIT: Duration = Duration::from_secs(2);

struct Shell {
    /// Or the reason there is none; every command then answers with it and the page says so.
    store: Result<Store, Code>,
    closing: AtomicBool,
}

impl Shell {
    fn store(&self) -> Result<&Store, Code> {
        self.store.as_ref().map_err(|code| *code)
    }
}

// `async` runs a command off the window's thread, so a slow disk never freezes the picture.

#[tauri::command(async)]
fn store_read(shell: State<Shell>, name: String) -> Result<Option<String>, Code> {
    shell.store()?.read(&name)
}

#[tauri::command(async)]
fn store_write(shell: State<Shell>, name: String, text: String) -> Result<(), Code> {
    shell.store()?.write(&name, &text)
}

#[tauri::command(async)]
fn store_append(shell: State<Shell>, name: String, line: String) -> Result<(), Code> {
    shell.store()?.append(&name, &line)
}

#[tauri::command(async)]
fn store_remove(shell: State<Shell>, name: String) -> Result<(), Code> {
    shell.store()?.remove(&name)
}

#[tauri::command(async)]
fn store_list(shell: State<Shell>, prefix: String) -> Result<Vec<String>, Code> {
    shell.store()?.list(&prefix)
}

/// The page has finished its saves and the window may go.
#[tauri::command]
fn shell_close(window: WebviewWindow) {
    let _ = window.destroy();
}

fn data_dir(app: &tauri::App) -> Option<PathBuf> {
    if let Some(dir) = std::env::var_os(DATA_DIR_VAR).filter(|d| !d.is_empty()) {
        return Some(dir.into());
    }
    let dir = app.path().app_data_dir().ok()?;
    // A development build must not touch the saves of the installed game.
    Some(if cfg!(debug_assertions) {
        dir.join("dev")
    } else {
        dir
    })
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let store = data_dir(app).ok_or(UNKNOWN).and_then(Store::open);
            app.manage(Shell {
                store,
                closing: AtomicBool::new(false),
            });
            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                if window.state::<Shell>().closing.swap(true, Ordering::SeqCst) {
                    return;
                }
                let _ = window.emit(CLOSING, ());
                let window = window.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(CLOSE_WAIT);
                    let _ = window.destroy();
                });
            }
        })
        .invoke_handler(tauri::generate_handler![
            store_read,
            store_write,
            store_append,
            store_remove,
            store_list,
            shell_close
        ])
        .run(tauri::generate_context!())
        .expect("error while running Mandate");
}
