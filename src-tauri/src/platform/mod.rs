//! Code that depends on the operating system. Windows will get its own version of this API later.
#[cfg(target_os = "macos")]
mod apps;
#[cfg(target_os = "macos")]
mod details;
#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "macos")]
mod menu;
#[cfg(target_os = "macos")]
mod picture;
#[cfg(target_os = "macos")]
pub use apps::{apps_for, choose_app, open_in_app, share, type_group, type_name};
#[cfg(target_os = "macos")]
pub use details::{added, last_opened, tags, Tag};
#[cfg(target_os = "macos")]
pub use macos::{
    clipboard_files, clipboard_has_files, copy_files, copy_text, display_name, eject, free_space,
    is_away, is_ejectable, is_hidden, is_package, is_protected, mounted_volumes,
    open_access_settings, open_file, show_alert, show_in_finder,
};
#[cfg(target_os = "macos")]
pub use menu::{show_menu, Chosen, MenuItem};
#[cfg(target_os = "macos")]
pub use picture::{app_icon, preview, Picture, PictureSize};
