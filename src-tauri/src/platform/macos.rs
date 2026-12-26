use objc2_app_kit::NSWorkspace;
use objc2_foundation::{NSArray, NSFileManager, NSString, NSURL};
use std::{
    ffi::{CStr, OsStr},
    fs::Metadata,
    os::{macos::fs::MetadataExt, unix::ffi::OsStrExt},
    path::{Path, PathBuf},
};

const UF_HIDDEN: u32 = 0x8000;

/// Hidden by a leading dot or by the macOS hidden flag.
pub fn is_hidden(name: &OsStr, m: &Metadata) -> bool {
    name.as_bytes().starts_with(b".") || m.st_flags() & UF_HIDDEN != 0
}

/// Finder shows some folders, such as apps, as single files.
pub fn is_package(path: &Path) -> bool {
    path.extension().is_some()
        && path.to_str().is_some_and(|p| {
            NSWorkspace::sharedWorkspace().isFilePackageAtPath(&NSString::from_str(p))
        })
}

/// The name Finder shows, such as "Macintosh HD" for `/`.
pub fn display_name(path: &Path) -> Option<String> {
    let path = NSString::from_str(path.to_str()?);
    Some(
        NSFileManager::defaultManager()
            .displayNameAtPath(&path)
            .to_string(),
    )
}

/// Open a file in its default app. Returns false if macOS refuses. Call this on the main thread.
pub fn open_file(path: &Path) -> bool {
    let Some(path) = path.to_str() else {
        return false;
    };
    NSWorkspace::sharedWorkspace().openURL(&NSURL::fileURLWithPath(&NSString::from_str(path)))
}

/// Open Full Disk Access in System Settings. Some macOS versions open Privacy & Security instead.
/// This address never changes and never includes input from the UI. Call this on the main thread.
pub fn open_access_settings() -> bool {
    let address = NSString::from_str(
        "x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles",
    );
    NSURL::URLWithString(&address).is_some_and(|url| NSWorkspace::sharedWorkspace().openURL(&url))
}

/// Select an item in Finder. Call this on the main thread.
pub fn show_in_finder(path: &Path) -> bool {
    let Some(path) = path.to_str() else {
        return false;
    };
    let url = NSURL::fileURLWithPath(&NSString::from_str(path));
    NSWorkspace::sharedWorkspace()
        .activateFileViewerSelectingURLs(&NSArray::from_retained_slice(&[url]));
    true
}

/// Local disks that Finder shows. This leaves out network drives and hidden system volumes.
pub fn mounted_volumes() -> Vec<PathBuf> {
    // A disk can be connected between the two calls, so leave room for a few more.
    let count = unsafe { libc::getfsstat(std::ptr::null_mut(), 0, libc::MNT_NOWAIT) };
    if count <= 0 {
        return vec![PathBuf::from("/")];
    }
    let room = count as usize + 8;
    let mut stats: Vec<libc::statfs> = Vec::with_capacity(room);
    let bytes = (room * std::mem::size_of::<libc::statfs>()) as libc::c_int;
    let found = unsafe { libc::getfsstat(stats.as_mut_ptr(), bytes, libc::MNT_NOWAIT) };
    if found <= 0 {
        return vec![PathBuf::from("/")];
    }
    // macOS filled in this many entries. `bytes` stops it from writing more than there is room for.
    unsafe { stats.set_len((found as usize).min(room)) };
    let mut volumes: Vec<PathBuf> = stats
        .iter()
        .filter(|s| s.f_flags & libc::MNT_LOCAL as u32 != 0)
        .map(|s| {
            let name = unsafe { CStr::from_ptr(s.f_mntonname.as_ptr()) };
            (s, PathBuf::from(OsStr::from_bytes(name.to_bytes())))
        })
        .filter(|(s, path)| path == Path::new("/") || s.f_flags & libc::MNT_DONTBROWSE as u32 == 0)
        .map(|(_, path)| path)
        .collect();
    volumes.sort();
    volumes.dedup();
    volumes
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn startup_disk_is_listed_and_named() {
        let volumes = mounted_volumes();
        assert!(volumes.contains(&PathBuf::from("/")));
        assert!(
            !volumes.iter().any(|v| v.starts_with("/System/Volumes")),
            "{volumes:?}"
        );
        assert!(display_name(Path::new("/")).is_some_and(|n| !n.is_empty() && n != "/"));
    }

    #[test]
    fn apps_are_packages_but_plain_folders_are_not() {
        assert!(is_package(Path::new("/System/Applications/Calculator.app")));
        assert!(!is_package(Path::new("/System/Applications")));
        let dir = tempfile::Builder::new().suffix(".2026").tempdir().unwrap();
        assert!(!is_package(dir.path()));
    }
}
