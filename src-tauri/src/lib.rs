mod browse;
mod commands;
mod error;
mod platform;
mod registry;
mod watch;

use commands::{Foldr, Shared};
use std::{path::PathBuf, sync::Arc};
use tauri::{App, Builder, Context, Runtime, Url, WebviewUrl, WebviewWindowBuilder};

/// The app may show only its own built-in UI. Development builds may also use the local dev server.
fn may_open(url: &Url, dev: bool) -> bool {
    let built_in = url.scheme() == "tauri" && url.host_str() == Some("localhost");
    let dev_server =
        url.scheme() == "http" && url.host_str() == Some("localhost") && url.port() == Some(5173);
    built_in || (dev && dev_server)
}

fn open_window(app: &App) -> tauri::Result<()> {
    let mut builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("Foldr")
        .min_inner_size(720.0, 440.0)
        .inner_size(1200.0, 760.0)
        .center()
        .on_navigation(|url| may_open(url, tauri::is_dev()));
    #[cfg(target_os = "macos")]
    {
        builder = builder
            .title_bar_style(tauri::TitleBarStyle::Overlay)
            // Centers the window buttons in Foldr's 48-point title bar.
            .traffic_light_position(tauri::LogicalPosition::new(18.0, 26.0))
            .hidden_title(true);
    }
    builder.build()?;
    Ok(())
}

/// The settings, permissions and UI built into the app.
fn context<R: Runtime>() -> Context<R> {
    tauri::generate_context!()
}

/// Add Foldr's commands and state.
fn prepare<R: Runtime>(builder: Builder<R>, home: PathBuf) -> Builder<R> {
    let foldr: Shared = Arc::new(Foldr::new(home));
    builder
        .manage(foldr)
        .invoke_handler(tauri::generate_handler![
            commands::list_folder,
            commands::open_entry,
            commands::go_to_path,
            commands::list_volumes,
            commands::watch_folder,
        ])
}

pub fn run() {
    let home = std::env::home_dir().expect("Foldr couldn't find the home folder");
    prepare(Builder::default(), home)
        .setup(|app| Ok(open_window(app)?))
        .run(context())
        .expect("Foldr couldn't start");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_built_in_ui_can_open() {
        let check = |url: &str, dev| may_open(&Url::parse(url).unwrap(), dev);
        assert!(check("tauri://localhost/index.html", false));
        assert!(check("http://localhost:5173/", true));
        for url in [
            "http://localhost:5173/",
            "https://example.com/",
            "file:///etc/hosts",
            "tauri://example.com/",
            "http://tauri.localhost/",
        ] {
            assert!(!check(url, false), "{url}");
        }
        assert!(!check("http://localhost:5174/", true));
        assert!(!check("http://localhost.example.com:5173/", true));
    }
}
