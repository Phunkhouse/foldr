use block2::RcBlock;
use objc2::{rc::Retained, runtime::ProtocolObject, ClassType};
use objc2_app_kit::{
    NSAlert, NSApplication, NSPasteboard, NSPasteboardTypeString,
    NSPasteboardURLReadingFileURLsOnlyKey, NSPasteboardWriting, NSWorkspace,
};
use objc2_foundation::{
    MainThreadMarker, NSArray, NSDictionary, NSError, NSFileManager, NSFileManagerUnmountOptions,
    NSNumber, NSString, NSURLResourceKey, NSURLVolumeAvailableCapacityForImportantUsageKey,
    NSURLVolumeAvailableCapacityKey, NSURLVolumeIsEjectableKey, NSURLVolumeIsInternalKey,
    NSURLVolumeIsRemovableKey, NSURL,
};
use std::{
    ffi::{CStr, OsStr},
    fs::Metadata,
    os::{macos::fs::MetadataExt, unix::ffi::OsStrExt},
    path::{Path, PathBuf},
    sync::mpsc,
    time::Duration,
};

/// A slow disk may still have a lot to write.
const EJECT_WAIT: Duration = Duration::from_secs(60);
const UF_HIDDEN: u32 = 0x8000;
/// Only macOS itself can set this.
const SF_RESTRICTED: u32 = 0x80000;
const SF_DATALESS: u32 = 0x4000_0000;

/// Hidden by a leading dot or by the macOS hidden flag.
pub fn is_hidden(name: &OsStr, m: &Metadata) -> bool {
    name.as_bytes().starts_with(b".") || m.st_flags() & UF_HIDDEN != 0
}

/// Whether this is a part of macOS that nobody else can change, such as its link to Safari.
pub fn is_protected(m: &Metadata) -> bool {
    m.st_flags() & SF_RESTRICTED != 0
}

/// Whether the contents are only in iCloud or another cloud. Reading them would start a download.
pub fn is_away(m: &Metadata) -> bool {
    m.st_flags() & SF_DATALESS != 0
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

/// Show a message without Foldr's window, and wait until the user closes it. Call this on the main thread.
pub fn show_alert(title: &str, text: &str) {
    let Some(main) = MainThreadMarker::new() else {
        return;
    };
    // The message could otherwise stay behind other windows.
    NSApplication::sharedApplication(main).activate();
    let alert = NSAlert::new(main);
    alert.setMessageText(&NSString::from_str(title));
    alert.setInformativeText(&NSString::from_str(text));
    alert.runModal();
}

/// Select items in Finder. Call this on the main thread.
pub fn show_in_finder(paths: &[PathBuf]) -> bool {
    let url = |path: &PathBuf| {
        let path = NSString::from_str(path.to_str()?);
        Some(NSURL::fileURLWithPath(&path))
    };
    let Some(urls) = paths.iter().map(url).collect::<Option<Vec<_>>>() else {
        return false;
    };
    NSWorkspace::sharedWorkspace()
        .activateFileViewerSelectingURLs(&NSArray::from_retained_slice(&urls));
    true
}

/// The clipboard that Finder uses too. Tests of the app can use a separate one, so they don't replace
/// what the user copied.
fn clipboard() -> Retained<NSPasteboard> {
    match std::env::var("FOLDR_CLIPBOARD") {
        Ok(name) => NSPasteboard::pasteboardWithName(&NSString::from_str(&name)),
        Err(_) => NSPasteboard::generalPasteboard(),
    }
}

/// Put files on the clipboard. Returns false if macOS refuses. Call this on the main thread.
pub fn copy_files(paths: &[PathBuf]) -> bool {
    write_files(&clipboard(), paths)
}

/// Put text on the clipboard. Returns false if macOS refuses. Call this on the main thread.
pub fn copy_text(text: &str) -> bool {
    write_text(&clipboard(), text)
}

/// The paths of the files on the clipboard. Any app can put anything there, so check them before use.
/// Read them only when the user pastes, on the main thread.
pub fn clipboard_files() -> Vec<PathBuf> {
    read_files(&clipboard())
}

/// Whether the clipboard has files, without reading which ones. Call this on the main thread.
pub fn clipboard_has_files() -> bool {
    has_files(&clipboard())
}

fn has_files(board: &NSPasteboard) -> bool {
    let kind = NSString::from_str("public.file-url");
    board
        .availableTypeFromArray(&NSArray::from_slice(&[&*kind]))
        .is_some()
}

fn write_files(board: &NSPasteboard, paths: &[PathBuf]) -> bool {
    let mut urls: Vec<Retained<ProtocolObject<dyn NSPasteboardWriting>>> = Vec::new();
    for path in paths {
        // Keep what is on the clipboard if one of the names can't be used.
        let Some(path) = path.to_str() else {
            return false;
        };
        let url = NSURL::fileURLWithPath(&NSString::from_str(path));
        urls.push(ProtocolObject::from_retained(url));
    }
    board.clearContents();
    board.writeObjects(&NSArray::from_retained_slice(&urls))
}

fn write_text(board: &NSPasteboard, text: &str) -> bool {
    board.clearContents();
    board.setString_forType(&NSString::from_str(text), unsafe { NSPasteboardTypeString })
}

fn read_files(board: &NSPasteboard) -> Vec<PathBuf> {
    let classes = NSArray::from_slice(&[NSURL::class()]);
    let yes = NSNumber::new_bool(true);
    let only_files = unsafe { NSPasteboardURLReadingFileURLsOnlyKey };
    let options = NSDictionary::from_slices(&[only_files], &[yes.as_ref()]);
    let found = unsafe { board.readObjectsForClasses_options(&classes, Some(&options)) };
    found.map_or_else(Vec::new, |found| {
        found
            .iter()
            .filter_map(|item| item.downcast::<NSURL>().ok()?.filePathURL()?.path())
            .map(|path| PathBuf::from(path.to_string()))
            .collect()
    })
}

/// Free space in bytes, as Finder counts it: with what macOS can clear by itself. Other disks than APFS
/// may only know the plain number.
pub fn free_space(volume: &Path) -> Option<u64> {
    let url = NSURL::fileURLWithPath(&NSString::from_str(volume.to_str()?));
    let keys = unsafe {
        [
            NSURLVolumeAvailableCapacityForImportantUsageKey,
            NSURLVolumeAvailableCapacityKey,
        ]
    };
    let found = url
        .resourceValuesForKeys_error(&NSArray::from_slice(&keys))
        .ok()?;
    let bytes = |key| {
        Some(
            found
                .objectForKey(key)?
                .downcast::<NSNumber>()
                .ok()?
                .as_u64(),
        )
    };
    bytes(keys[0]).filter(|n| *n > 0).or_else(|| bytes(keys[1]))
}

/// Whether the user can eject this disk. An external SSD isn't "ejectable" for macOS, but it isn't
/// internal either.
pub fn is_ejectable(volume: &Path) -> bool {
    let keys = unsafe {
        [
            NSURLVolumeIsEjectableKey,
            NSURLVolumeIsRemovableKey,
            NSURLVolumeIsInternalKey,
        ]
    };
    let Some([ejectable, removable, internal]) = volume_facts(volume, keys) else {
        return false;
    };
    volume != Path::new("/")
        && (ejectable == Some(true) || removable == Some(true) || internal == Some(false))
}

fn volume_facts<const N: usize>(
    volume: &Path,
    keys: [&NSURLResourceKey; N],
) -> Option<[Option<bool>; N]> {
    let url = NSURL::fileURLWithPath(&NSString::from_str(volume.to_str()?));
    let found = url
        .resourceValuesForKeys_error(&NSArray::from_slice(&keys))
        .ok()?;
    Some(keys.map(|key| {
        Some(
            found
                .objectForKey(key)?
                .downcast::<NSNumber>()
                .ok()?
                .as_bool(),
        )
    }))
}

/// Unmount and eject a disk, together with the other disks on the same device. If one of them is in use,
/// this fails, but the others may already be unmounted. `NSWorkspace` also has a function for this, but
/// it leaves the device connected.
pub fn eject(volume: &Path) -> bool {
    let Some(path) = volume.to_str() else {
        return false;
    };
    let url = NSURL::fileURLWithPath(&NSString::from_str(path));
    let (tx, rx) = mpsc::channel();
    let done = RcBlock::new(move |error: *mut NSError| {
        let _ = tx.send(error.is_null());
    });
    let options = NSFileManagerUnmountOptions::AllPartitionsAndEjectDisk
        | NSFileManagerUnmountOptions::WithoutUI;
    // The block only sends a message, which is safe from any thread.
    unsafe {
        NSFileManager::defaultManager()
            .unmountVolumeAtURL_options_completionHandler(&url, options, &done);
    }
    // Without an answer, nobody should be told to unplug the disk.
    rx.recv_timeout(EJECT_WAIT).unwrap_or(false)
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
#[allow(clippy::disallowed_methods)]
mod tests {
    use super::*;
    use crate::file_ops::test_disk::Disk;
    use std::fs;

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
    fn ejects_a_disk_unless_a_file_is_open() {
        let disk = Disk::new("APFS");
        let device = |path: &Path| fs::metadata(path).unwrap().st_dev();
        assert!(is_ejectable(&disk.path()) && !is_ejectable(Path::new("/")));
        let open = fs::File::create(disk.path().join("open")).unwrap();
        assert!(!eject(&disk.path()));
        assert_eq!(open.metadata().unwrap().st_dev(), device(&disk.path()));
        drop(open);
        assert!(eject(&disk.path()));
        assert!(!disk.path().join("open").exists());
        // Unmounting isn't enough. The device must be gone too.
        let attached = std::process::Command::new("hdiutil")
            .arg("info")
            .output()
            .unwrap();
        let attached = String::from_utf8_lossy(&attached.stdout).into_owned();
        assert!(!attached.contains(disk.image().parent().unwrap().to_str().unwrap()));
    }

    #[test]
    fn free_space_is_known_for_the_startup_disk() {
        assert!(free_space(Path::new("/")).is_some_and(|n| n > 0));
        assert_eq!(free_space(Path::new("/no/such/disk")), None);
    }

    /// These use private clipboards, never the user's.
    #[test]
    fn files_survive_the_clipboard() {
        let dir = tempfile::tempdir().unwrap();
        let names = [
            "plain.txt",
            "Žluťoučký kůň.txt",
            "100% #1?.txt",
            "a:b",
            "line\nbreak",
        ];
        let paths: Vec<_> = names.iter().map(|n| dir.path().join(n)).collect();
        for path in &paths {
            std::fs::write(path, "").unwrap();
        }
        let board = NSPasteboard::pasteboardWithUniqueName();
        assert!(write_files(&board, &paths));
        let back = read_files(&board);
        assert_eq!(back.len(), paths.len());
        // macOS may spell accents differently, so compare the items themselves.
        for (a, b) in back.iter().zip(&paths) {
            use std::os::unix::fs::MetadataExt;
            let id = |p: &PathBuf| std::fs::symlink_metadata(p).unwrap().ino();
            assert_eq!(id(a), id(b), "{b:?}");
        }
    }

    #[test]
    fn text_and_web_addresses_are_not_files() {
        let board = NSPasteboard::pasteboardWithUniqueName();
        assert!(read_files(&board).is_empty());
        let web = NSURL::URLWithString(&NSString::from_str("https://example.com/a")).unwrap();
        let text = NSString::from_str("/etc/hosts");
        let items: [Retained<ProtocolObject<dyn NSPasteboardWriting>>; 2] = [
            ProtocolObject::from_retained(text),
            ProtocolObject::from_retained(web),
        ];
        board.clearContents();
        assert!(board.writeObjects(&NSArray::from_retained_slice(&items)));
        assert!(read_files(&board).is_empty());
    }

    #[test]
    fn copied_text_replaces_the_files() {
        let board = NSPasteboard::pasteboardWithUniqueName();
        assert!(write_files(&board, &[PathBuf::from("/etc/hosts")]));
        assert!(write_text(&board, "/a\\ b č"));
        let kind = unsafe { NSPasteboardTypeString };
        assert_eq!(board.stringForType(kind).unwrap().to_string(), "/a\\ b č");
        assert!(!has_files(&board));
    }

    #[test]
    fn a_name_that_is_not_unicode_leaves_the_clipboard_alone() {
        let board = NSPasteboard::pasteboardWithUniqueName();
        let good = PathBuf::from("/etc/hosts");
        assert!(write_files(&board, std::slice::from_ref(&good)));
        let bad = PathBuf::from(OsStr::from_bytes(b"/tmp/\xff"));
        assert!(!write_files(&board, &[good.clone(), bad]));
        assert_eq!(read_files(&board), [good]);
    }

    #[test]
    fn apps_are_packages_but_plain_folders_are_not() {
        assert!(is_package(Path::new("/System/Applications/Calculator.app")));
        assert!(!is_package(Path::new("/System/Applications")));
        let dir = tempfile::Builder::new().suffix(".2026").tempdir().unwrap();
        assert!(!is_package(dir.path()));
    }
}
