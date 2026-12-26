//! Helps the user give Foldr general file access once. Only the user can turn it on, in System Settings.
use serde::{Deserialize, Serialize};
use std::{fs, io, path::Path};

/// Whether Full Disk Access seems to be on. macOS has no official way to check, so this is only a hint.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Access {
    On,
    Off,
    Unknown,
}

/// What happened on this Mac. This is never synced.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AccessChoice {
    #[default]
    Unset,
    Skipped,
    /// Access was on the last time Foldr checked.
    WasOn,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Intro {
    First,
    /// Access used to be on, but isn't now. An update may have caused this.
    Lost,
}

/// Open the Trash folder, which macOS protects, but never read its contents.
pub fn check(home: &Path) -> Access {
    match fs::read_dir(home.join(".Trash")) {
        Ok(_) => Access::On,
        Err(e) if e.kind() == io::ErrorKind::PermissionDenied => Access::Off,
        Err(_) => Access::Unknown,
    }
}

/// After the user chooses "Not now", don't show the screen again unless access was turned on later and then lost.
pub fn intro(access: Access, choice: AccessChoice) -> Option<Intro> {
    match (access, choice) {
        (Access::Off | Access::Unknown, AccessChoice::Unset) => Some(Intro::First),
        (Access::Off, AccessChoice::WasOn) => Some(Intro::Lost),
        _ => None,
    }
}

#[cfg(test)]
#[allow(clippy::disallowed_methods)]
mod tests {
    use super::*;
    use std::os::unix::fs::PermissionsExt;

    #[test]
    fn shows_the_screen_only_when_needed() {
        use {Access::*, AccessChoice::*};
        assert_eq!(intro(Off, Unset), Some(Intro::First));
        assert_eq!(intro(Unknown, Unset), Some(Intro::First));
        assert_eq!(intro(Off, WasOn), Some(Intro::Lost));
        for (access, choice) in [
            (On, Unset),
            (On, Skipped),
            (On, WasOn),
            (Off, Skipped),
            (Unknown, Skipped),
            (Unknown, WasOn),
        ] {
            assert_eq!(intro(access, choice), None, "{access:?} {choice:?}");
        }
    }

    #[test]
    fn reports_on_off_and_unknown() {
        let home = tempfile::tempdir().unwrap();
        assert_eq!(check(home.path()), Access::Unknown);
        let trash = home.path().join(".Trash");
        fs::create_dir(&trash).unwrap();
        assert_eq!(check(home.path()), Access::On);
        fs::set_permissions(&trash, fs::Permissions::from_mode(0o000)).unwrap();
        let blocked = check(home.path());
        fs::set_permissions(&trash, fs::Permissions::from_mode(0o700)).unwrap();
        assert_eq!(blocked, Access::Off);
    }
}
