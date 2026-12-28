//! The menu bar. It has the same items as Tauri's default menu, plus Settings, in Foldr's language.
use crate::library::Language;
use tauri::{
    menu::{
        AboutMetadata, Menu, MenuItem, PredefinedMenuItem as Item, Submenu, HELP_SUBMENU_ID,
        WINDOW_SUBMENU_ID,
    },
    AppHandle, Runtime,
};

pub const SETTINGS: &str = "settings";

/// macOS runs the standard items itself, so only their names are here. The Czech ones follow macOS, except Copy, which matches Foldr's right-click menu.
struct Texts {
    about: &'static str,
    settings: &'static str,
    services: &'static str,
    hide: &'static str,
    hide_others: &'static str,
    quit: &'static str,
    file: &'static str,
    close: &'static str,
    edit: &'static str,
    undo: &'static str,
    redo: &'static str,
    cut: &'static str,
    copy: &'static str,
    paste: &'static str,
    select_all: &'static str,
    view: &'static str,
    full_screen: &'static str,
    window: &'static str,
    minimize: &'static str,
    zoom: &'static str,
    help: &'static str,
}

const EN: Texts = Texts {
    about: "About Foldr",
    settings: "Settings…",
    services: "Services",
    hide: "Hide Foldr",
    hide_others: "Hide Others",
    quit: "Quit Foldr",
    file: "File",
    close: "Close Window",
    edit: "Edit",
    undo: "Undo",
    redo: "Redo",
    cut: "Cut",
    copy: "Copy",
    paste: "Paste",
    select_all: "Select All",
    view: "View",
    full_screen: "Toggle Full Screen",
    window: "Window",
    minimize: "Minimize",
    zoom: "Zoom",
    help: "Help",
};

const CS: Texts = Texts {
    about: "O aplikaci Foldr",
    settings: "Nastavení…",
    services: "Služby",
    hide: "Skrýt Foldr",
    hide_others: "Skrýt ostatní",
    quit: "Ukončit Foldr",
    file: "Soubor",
    close: "Zavřít okno",
    edit: "Úpravy",
    undo: "Odvolat akci",
    redo: "Opakovat akci",
    cut: "Vyjmout",
    copy: "Kopírovat",
    paste: "Vložit",
    select_all: "Vybrat vše",
    view: "Zobrazení",
    full_screen: "Přepnout režim celé obrazovky",
    window: "Okno",
    minimize: "Minimalizovat",
    zoom: "Přepnout velikost",
    help: "Nápověda",
};

/// Replace the menu bar. This works from any thread.
pub fn set<R: Runtime>(app: &AppHandle<R>, language: Language) -> tauri::Result<()> {
    let t = match language {
        Language::En => &EN,
        Language::Cs => &CS,
    };
    let info = app.package_info();
    let about = AboutMetadata {
        name: Some(info.name.clone()),
        version: Some(info.version.to_string()),
        ..Default::default()
    };
    let line = || Item::separator(app);
    let foldr = Submenu::with_items(
        app,
        &info.name,
        true,
        &[
            &Item::about(app, Some(t.about), Some(about))?,
            &line()?,
            &MenuItem::with_id(app, SETTINGS, t.settings, true, Some("Cmd+,"))?,
            &line()?,
            &Item::services(app, Some(t.services))?,
            &line()?,
            &Item::hide(app, Some(t.hide))?,
            &Item::hide_others(app, Some(t.hide_others))?,
            &line()?,
            &Item::quit(app, Some(t.quit))?,
        ],
    )?;
    let file = Submenu::with_items(
        app,
        t.file,
        true,
        &[&Item::close_window(app, Some(t.close))?],
    )?;
    let edit = Submenu::with_items(
        app,
        t.edit,
        true,
        &[
            &Item::undo(app, Some(t.undo))?,
            &Item::redo(app, Some(t.redo))?,
            &line()?,
            &Item::cut(app, Some(t.cut))?,
            &Item::copy(app, Some(t.copy))?,
            &Item::paste(app, Some(t.paste))?,
            &Item::select_all(app, Some(t.select_all))?,
        ],
    )?;
    let view = Submenu::with_items(
        app,
        t.view,
        true,
        &[&Item::fullscreen(app, Some(t.full_screen))?],
    )?;
    // macOS adds the open windows and its own items to the menus with these IDs.
    let window = Submenu::with_id_and_items(
        app,
        WINDOW_SUBMENU_ID,
        t.window,
        true,
        &[
            &Item::minimize(app, Some(t.minimize))?,
            &Item::maximize(app, Some(t.zoom))?,
            &line()?,
            &Item::close_window(app, Some(t.close))?,
        ],
    )?;
    let help = Submenu::with_id_and_items(app, HELP_SUBMENU_ID, t.help, true, &[])?;
    app.set_menu(Menu::with_items(
        app,
        &[&foldr, &file, &edit, &view, &window, &help],
    )?)?;
    Ok(())
}
