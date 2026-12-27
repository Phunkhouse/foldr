/// Every command must be listed here. A command then works only if a capability allows it.
const COMMANDS: &[&str] = &[
    "list_folder",
    "open_entry",
    "go_to_path",
    "list_volumes",
    "list_places",
    "pin_folder",
    "unpin_folder",
    "eject_disk",
    "watch_disks",
    "create_folder",
    "rename_entry",
    "trash_entries",
    "copy_entries",
    "duplicate_entries",
    "compress_entries",
    "extract_entry",
    "copy_to_clipboard",
    "copy_path",
    "show_place",
    "show_entries",
    "show_menu",
    "place_info",
    "entry_info",
    "share_entries",
    "open_with",
    "paste_entries",
    "answer_copy",
    "cancel_copy",
    "clear_unfinished",
    "watch_folder",
    "start",
    "open_pair",
    "save_pair",
    "replace_pair",
    "rename_pair",
    "delete_pair",
    "move_pair",
    "save_prefs",
    "save_session",
    "access_status",
    "open_access_settings",
    "show_app",
    "skip_access",
];

fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)),
    )
    .expect("failed to prepare the Tauri build");
}
