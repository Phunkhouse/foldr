/// Every command must be listed here. A command then works only if a capability allows it.
const COMMANDS: &[&str] = &[];

fn main() {
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(COMMANDS)),
    )
    .expect("failed to prepare the Tauri build");
}
