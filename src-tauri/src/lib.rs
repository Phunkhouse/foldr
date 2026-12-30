mod access;
mod app_menu;
mod browse;
mod commands;
mod copying;
mod error;
mod file_ops;
mod library;
mod path_text;
mod platform;
mod registry;
mod settings_window;
mod store;
mod watch;
mod window;

use commands::{Foldr, Shared};
use library::{saved_language, Language, WindowBox};
use std::{
    path::{Path, PathBuf},
    sync::Arc,
};
use store::{lock_folder, FolderLock};
use tauri::{
    App, Builder, Context, Manager, RunEvent, Runtime, Url, WebviewUrl, WebviewWindow,
    WebviewWindowBuilder, WindowEvent,
};

/// The app may show only its own built-in UI. Development builds may also use the local dev server.
fn may_open(url: &Url, dev: bool) -> bool {
    let built_in = url.scheme() == "tauri" && url.host_str() == Some("localhost");
    let dev_server =
        url.scheme() == "http" && url.host_str() == Some("localhost") && url.port() == Some(5173);
    built_in || (dev && dev_server)
}

fn displays(app: &App) -> Vec<WindowBox> {
    let monitors = app.available_monitors().unwrap_or_default();
    monitors
        .iter()
        .map(|m| {
            let position = m.position().to_logical::<f64>(m.scale_factor());
            let size = m.size().to_logical::<f64>(m.scale_factor());
            WindowBox {
                x: position.x,
                y: position.y,
                width: size.width,
                height: size.height,
            }
        })
        .collect()
}

fn open_window(app: &App, foldr: &Shared) -> tauri::Result<()> {
    let mut builder = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title("Foldr")
        .min_inner_size(window::MIN_WIDTH, window::MIN_HEIGHT)
        .on_navigation(|url| may_open(url, tauri::is_dev()));
    builder = match window::restore(foldr.saved_window(), &displays(app)) {
        Some(w) => builder.position(w.x, w.y).inner_size(w.width, w.height),
        None => builder.inner_size(1200.0, 760.0).center(),
    };
    #[cfg(target_os = "macos")]
    {
        builder = builder
            .title_bar_style(tauri::TitleBarStyle::Overlay)
            // Centers the window buttons in Foldr's 48-point title bar.
            .traffic_light_position(tauri::LogicalPosition::new(18.0, 26.0))
            .hidden_title(true);
    }
    let main = builder.build()?;
    let foldr = foldr.clone();
    main.clone().on_window_event(move |event| {
        if let WindowEvent::Moved(_) | WindowEvent::Resized(_) = event {
            remember_window(&main, &foldr);
        }
        if let WindowEvent::Destroyed = event {
            settings_window::close(main.app_handle());
        }
    });
    Ok(())
}

/// Note the window's current position, unless it's full screen, zoomed or minimized.
fn remember_window(main: &WebviewWindow, foldr: &Foldr) {
    let special = [
        main.is_fullscreen(),
        main.is_maximized(),
        main.is_minimized(),
    ];
    if special.into_iter().any(|s| s.unwrap_or(true)) {
        return;
    }
    if let (Ok(scale), Ok(position), Ok(size)) = (
        main.scale_factor(),
        main.outer_position(),
        main.inner_size(),
    ) {
        let (position, size) = (
            position.to_logical::<f64>(scale),
            size.to_logical::<f64>(scale),
        );
        let window = WindowBox {
            x: position.x,
            y: position.y,
            width: size.width,
            height: size.height,
        };
        foldr.note_window(window);
    }
}

/// Load the settings, unless another open copy of Foldr uses them. Loading can already write, and that
/// copy's running job would look like a leftover, so the lock comes first.
fn open_foldr(home: PathBuf, data: &Path) -> Option<(FolderLock, Foldr)> {
    let lock = lock_folder(data)?;
    Some((lock, Foldr::new(home, data)))
}

/// For a second open copy. It has no window, so it can't use the UI's texts.
fn already_open(language: Language) -> [&'static str; 2] {
    match language {
        Language::En => [
            "Foldr is already open",
            "Use the copy that’s open, or quit it first. Two open copies would overwrite each other’s settings.",
        ],
        Language::Cs => [
            "Foldr už je otevřený",
            "Použijte kopii, která už je otevřená, nebo ji nejdřív ukončete. Dvě otevřené kopie by si navzájem přepisovaly nastavení.",
        ],
    }
}

/// The settings, permissions and UI built into the app.
fn context<R: Runtime>() -> Context<R> {
    tauri::generate_context!()
}

/// Add the commands the UI can use.
fn with_commands<R: Runtime>(builder: Builder<R>) -> Builder<R> {
    builder.invoke_handler(tauri::generate_handler![
        commands::list_folder,
        commands::open_entry,
        commands::picture,
        commands::go_to_path,
        commands::list_volumes,
        commands::list_places,
        commands::pin_folder,
        commands::unpin_folder,
        commands::eject_disk,
        commands::watch_disks,
        commands::create_folder,
        commands::rename_entry,
        commands::trash_entries,
        commands::copy_entries,
        commands::duplicate_entries,
        commands::compress_entries,
        commands::extract_entry,
        commands::copy_to_clipboard,
        commands::copy_path,
        commands::show_place,
        commands::show_entries,
        commands::show_menu,
        commands::place_info,
        commands::entry_info,
        commands::share_entries,
        commands::open_with,
        commands::paste_entries,
        commands::answer_copy,
        commands::cancel_copy,
        commands::clear_unfinished,
        commands::watch_folder,
        commands::start,
        commands::open_pair,
        commands::save_pair,
        commands::replace_pair,
        commands::rename_pair,
        commands::style_pair,
        commands::delete_pair,
        commands::move_pair,
        commands::read_prefs,
        commands::save_prefs,
        commands::watch_prefs,
        commands::fold_sidebar,
        commands::fit_settings,
        commands::close_settings,
        commands::save_session,
        commands::access_status,
        commands::open_access_settings,
        commands::show_app,
        commands::skip_access,
    ])
}

pub fn run() {
    let app = with_commands(Builder::default())
        // Foldr sets its own menu once it knows the language.
        .enable_macos_default_menu(false)
        .on_menu_event(|app, event| {
            if event.id() == app_menu::SETTINGS {
                let language = app.state::<Shared>().language();
                if let Err(e) = settings_window::open(app, language) {
                    eprintln!("The settings window didn't open: {e}");
                }
            }
        })
        .setup(|app| {
            // Development and tests can use a separate settings folder.
            let data: PathBuf = match std::env::var_os("FOLDR_DATA_DIR") {
                Some(folder) => folder.into(),
                None => app.path().app_data_dir()?,
            };
            let Some((lock, foldr)) = open_foldr(app.path().home_dir()?, &data) else {
                let [title, text] = already_open(saved_language(&data));
                platform::show_alert(title, text);
                // Nothing has started yet, so there is nothing to save or stop.
                std::process::exit(0);
            };
            app.manage(lock);
            let foldr: Shared = Arc::new(foldr);
            app.manage(foldr.clone());
            app_menu::set(app.handle(), foldr.language())?;
            let handle = app.handle().clone();
            foldr.on_language(move |language| {
                // The setting is already saved, and the next start uses it.
                let _ = app_menu::set(&handle, language);
                let _ = settings_window::set_language(&handle, language);
            });
            open_window(app, &foldr)?;
            Ok(())
        })
        .build(context())
        .expect("Foldr couldn't start");
    app.run(|app, event| {
        // This is the only event macOS sends however the app closes, including with ⌘Q.
        if let RunEvent::Exit = event {
            let foldr = app.state::<Shared>();
            foldr.save_window();
            foldr.stop_copying();
        }
    });
}

#[cfg(test)]
#[allow(clippy::disallowed_methods)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn a_second_copy_changes_nothing() {
        let home = tempfile::tempdir().unwrap();
        let data = home.path().join("settings");
        let open = || open_foldr(home.path().to_path_buf(), &data);
        let first = open().unwrap();
        fs::write(
            data.join("settings.json"),
            r#"{ "version": 1, "prefs": { "language": "cs" } }"#,
        )
        .unwrap();
        // Loading this one would keep a copy of it.
        fs::write(data.join("session.json"), "{ cut off").unwrap();
        let files = || {
            let entries = fs::read_dir(&data).unwrap().map(|e| e.unwrap().path());
            let mut files: Vec<_> = entries.map(|p| (fs::read(&p).unwrap(), p)).collect();
            files.sort();
            files
        };
        let before = files();
        assert!(open().is_none());
        // It can still say so in the chosen language.
        assert_eq!(saved_language(&data), Language::Cs);
        assert_eq!(files(), before);
        // After the first one closes, Foldr opens and loads as usual.
        drop(first);
        assert!(store::once_free(open).is_some());
        assert_eq!(files().len(), before.len() + 1);
    }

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
