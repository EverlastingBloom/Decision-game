// Desktop shell for Mandate (D-053). It only hosts the client in WebView2;
// the simulation stays in TypeScript (packages/core), so determinism is unchanged.

// Release builds run without a console window on Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running Mandate");
}
