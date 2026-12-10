use tauri::{App, Url, WebviewUrl, WebviewWindowBuilder};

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

pub fn run() {
    tauri::Builder::default()
        .setup(|app| Ok(open_window(app)?))
        .run(tauri::generate_context!())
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
