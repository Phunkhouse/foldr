mod access;
mod browse;
mod commands;
mod copying;
mod error;
mod file_ops;
mod library;
mod path_text;
mod platform;
mod registry;
mod store;
mod watch;
mod window;

use commands::{Foldr, Shared};
use library::WindowBox;
use std::sync::Arc;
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

/// The settings, permissions and UI built into the app.
fn context<R: Runtime>() -> Context<R> {
    tauri::generate_context!()
}

/// Add the commands the UI can use.
fn with_commands<R: Runtime>(builder: Builder<R>) -> Builder<R> {
    builder.invoke_handler(tauri::generate_handler![
        commands::list_folder,
        commands::open_entry,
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
        commands::delete_pair,
        commands::move_pair,
        commands::save_prefs,
        commands::save_session,
        commands::access_status,
        commands::open_access_settings,
        commands::show_app,
        commands::skip_access,
    ])
}

pub fn run() {
    let app = with_commands(Builder::default())
        .setup(|app| {
            // Development and tests can use a separate settings folder.
            let data = match std::env::var_os("FOLDR_DATA_DIR") {
                Some(folder) => folder.into(),
                None => app.path().app_data_dir()?,
            };
            let foldr: Shared = Arc::new(Foldr::new(app.path().home_dir()?, &data));
            app.manage(foldr.clone());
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
