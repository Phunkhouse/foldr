//! Code that depends on the operating system. Windows will get its own version of this API later.
#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "macos")]
pub use macos::{
    display_name, is_hidden, is_package, mounted_volumes, open_access_settings, open_file,
    show_in_finder,
};
