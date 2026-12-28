//! The small window for settings. It has its own page and may use only the commands in `capabilities/settings.json`.
use crate::library::Language;
use tauri::{
    AppHandle, LogicalSize, Manager, Runtime, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};

pub const LABEL: &str = "settings";
const WIDTH: f64 = 540.0;
/// About right until the page measures itself.
const HEIGHT: f64 = 500.0;

fn title(language: Language) -> &'static str {
    match language {
        Language::En => "Settings",
        Language::Cs => "Nastavení",
    }
}

/// Open the window, or bring it to the front if it's already open.
pub fn open<R: Runtime>(app: &AppHandle<R>, language: Language) -> tauri::Result<()> {
    if let Some(window) = app.get_webview_window(LABEL) {
        window.show()?;
        return window.set_focus();
    }
    let mut builder =
        WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("settings.html".into()))
            .title(title(language))
            .inner_size(WIDTH, HEIGHT)
            .center()
            .resizable(false)
            .maximizable(false)
            .minimizable(false)
            .on_navigation(|url| crate::may_open(url, tauri::is_dev()));
    #[cfg(target_os = "macos")]
    {
        builder = builder
            .title_bar_style(tauri::TitleBarStyle::Overlay)
            // Centers the window buttons in the page's 44-point title bar.
            .traffic_light_position(tauri::LogicalPosition::new(16.0, 24.0))
            .hidden_title(true);
    }
    builder.build()?;
    Ok(())
}

/// The title shows in the Window menu and is read by VoiceOver.
pub fn set_language<R: Runtime>(app: &AppHandle<R>, language: Language) -> tauri::Result<()> {
    match app.get_webview_window(LABEL) {
        Some(window) => window.set_title(title(language)),
        None => Ok(()),
    }
}

/// Make the window as tall as its page, within reason.
pub fn fit<R: Runtime>(window: &WebviewWindow<R>, height: f64) -> tauri::Result<()> {
    match allowed_height(height) {
        Some(height) => window.set_size(LogicalSize::new(WIDTH, height)),
        None => Ok(()),
    }
}

fn allowed_height(height: f64) -> Option<f64> {
    height.is_finite().then(|| height.clamp(300.0, 800.0))
}

/// Foldr quits when its last window closes, so settings must not stay open alone.
pub fn close<R: Runtime>(app: &AppHandle<R>) {
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.destroy();
    }
}

#[cfg(test)]
mod tests {
    use super::allowed_height;

    #[test]
    fn the_window_stays_a_reasonable_height() {
        assert_eq!(allowed_height(492.0), Some(492.0));
        assert_eq!(allowed_height(-5.0), Some(300.0));
        assert_eq!(allowed_height(1e9), Some(800.0));
        assert_eq!(allowed_height(f64::NAN), None);
        assert_eq!(allowed_height(f64::INFINITY), None);
    }
}
