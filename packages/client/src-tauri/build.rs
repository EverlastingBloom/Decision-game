fn main() {
    // Naming the commands makes each one need a permission (capabilities/default.json).
    let commands = &[
        "store_read",
        "store_write",
        "store_append",
        "store_remove",
        "store_list",
        "shell_close",
    ];
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(commands)),
    )
    .expect("failed to run tauri-build");
}
