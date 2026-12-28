//! Opening files in a chosen app, sharing them, and what macOS calls each kind of file.
use super::{display_name, menu};
use crate::library::Theme;
use block2::RcBlock;
use objc2::{rc::Retained, AllocAnyThread};
use objc2_app_kit::{
    NSAppearanceCustomization, NSModalResponseOK, NSOpenPanel, NSRunningApplication,
    NSSharingServicePicker, NSWindow, NSWorkspace, NSWorkspaceOpenConfiguration,
};
use objc2_foundation::{
    MainThreadMarker, NSArray, NSError, NSPoint, NSRect, NSRectEdge, NSSize, NSString,
    NSURLLocalizedTypeDescriptionKey, NSURL,
};
use std::{
    cell::RefCell,
    path::{Path, PathBuf},
    sync::mpsc,
    time::Duration,
};
use tauri::{Runtime, WebviewWindow};

/// A longer list would be hard to use. "Other…" can still reach every app.
const MAX_APPS: usize = 25;
/// Some apps start slowly, and macOS may first ask whether to open a new one.
const OPEN_WAIT: Duration = Duration::from_secs(60);

#[derive(Debug, Clone)]
pub struct App {
    pub path: PathBuf,
    pub name: String,
}

fn file_url(path: &Path) -> Option<Retained<NSURL>> {
    Some(NSURL::fileURLWithPath(&NSString::from_str(path.to_str()?)))
}

fn url_path(url: &NSURL) -> Option<PathBuf> {
    Some(url.path()?.to_string().into())
}

/// The apps that can open this file. The first one is the default app, and the others are in order of
/// their names.
pub fn apps_for(path: &Path) -> Vec<App> {
    let Some(url) = file_url(path) else {
        return vec![];
    };
    let app = |url: &NSURL| {
        let path = url_path(url)?;
        let name = display_name(&path)?;
        let name = name.strip_suffix(".app").unwrap_or(&name).to_string();
        Some(App { path, name })
    };
    let workspace = NSWorkspace::sharedWorkspace();
    let first = workspace
        .URLForApplicationToOpenURL(&url)
        .and_then(|url| app(&url));
    let Some(first) = first else {
        return vec![];
    };
    let mut others: Vec<_> = workspace
        .URLsForApplicationsToOpenURL(&url)
        .iter()
        .filter_map(|url| app(&url))
        .filter(|a| a.path != first.path)
        .take(MAX_APPS - 1)
        .collect();
    others.sort_by_key(|a| a.name.to_lowercase());
    [vec![first], others].concat()
}

/// Open a file in this app and wait until macOS says whether it worked. Don't call this on the main thread.
pub fn open_in_app(path: &Path, app: &Path) -> bool {
    let (Some(file), Some(app)) = (file_url(path), file_url(app)) else {
        return false;
    };
    let (tx, rx) = mpsc::channel();
    let done = RcBlock::new(move |app: *mut NSRunningApplication, _: *mut NSError| {
        let _ = tx.send(!app.is_null());
    });
    NSWorkspace::sharedWorkspace().openURLs_withApplicationAtURL_configuration_completionHandler(
        &NSArray::from_retained_slice(&[file]),
        &app,
        &NSWorkspaceOpenConfiguration::configuration(),
        Some(&done),
    );
    rx.recv_timeout(OPEN_WAIT).unwrap_or(false)
}

/// Let the user choose any app. Returns nothing if they cancel. Call this on the main thread.
pub fn choose_app(message: &str, theme: Theme) -> Option<PathBuf> {
    let main = MainThreadMarker::new()?;
    let panel = NSOpenPanel::openPanel(main);
    panel.setCanChooseFiles(true);
    panel.setCanChooseDirectories(false);
    panel.setAllowsMultipleSelection(false);
    panel.setCanCreateDirectories(false);
    panel.setMessage(Some(&NSString::from_str(message)));
    panel.setDirectoryURL(file_url(Path::new("/Applications")).as_deref());
    // The newer way needs another package just to name this one type.
    #[allow(deprecated)]
    panel.setAllowedFileTypes(Some(&NSArray::from_retained_slice(&[NSString::from_str(
        "app",
    )])));
    if let Some(look) = menu::appearance(theme) {
        panel.setAppearance(Some(&look));
    }
    if panel.runModal() != NSModalResponseOK {
        return None;
    }
    url_path(&*panel.URL()?)
}

thread_local! {
    /// macOS doesn't keep the picker, but it must exist until the user has chosen.
    static PICKER: RefCell<Option<Retained<NSSharingServicePicker>>> = const { RefCell::new(None) };
}

/// Show the macOS share menu for these items. `x` and `y` are in points from the top left of the window.
/// Call this on the main thread.
pub fn share<R: Runtime>(window: &WebviewWindow<R>, paths: &[PathBuf], (x, y): (f64, f64)) -> bool {
    let show = || {
        let urls = paths
            .iter()
            .map(|p| file_url(p))
            .collect::<Option<Vec<_>>>()?;
        // SAFETY: Tauri returns its own open window, and this is the main thread.
        let window: &NSWindow = unsafe { window.ns_window().ok()?.cast::<NSWindow>().as_ref()? };
        let view = window.contentView()?;
        let y = if view.isFlipped() {
            y
        } else {
            view.bounds().size.height - y
        };
        // SAFETY: file URLs can be shared.
        let picker = unsafe {
            NSSharingServicePicker::initWithItems(
                NSSharingServicePicker::alloc(),
                NSArray::from_retained_slice(&urls).cast_unchecked(),
            )
        };
        let at = NSRect::new(NSPoint::new(x, y), NSSize::new(1.0, 1.0));
        picker.showRelativeToRect_ofView_preferredEdge(at, &view, NSRectEdge::MaxX);
        PICKER.set(Some(picker));
        Some(())
    };
    show().is_some()
}

/// What macOS calls this kind of item, such as "PDF document".
pub fn type_name(path: &Path) -> Option<String> {
    let mut value = None;
    // SAFETY: this key's value is a string.
    unsafe {
        file_url(path)?
            .getResourceValue_forKey_error(&mut value, NSURLLocalizedTypeDescriptionKey)
            .ok()?;
    }
    let name = value?.downcast::<NSString>().ok()?;
    Some(name.to_string())
}

/// A general group for this kind of item, such as "image". None if it doesn't fit any.
pub fn type_group(path: &Path) -> Option<&'static str> {
    // Some types fit more groups, so the order matters. A disk image is also an archive, for example.
    const GROUPS: [(&str, &str); 12] = [
        ("com.apple.application", "app"),
        ("public.disk-image", "diskImage"),
        ("public.image", "image"),
        ("public.movie", "movie"),
        ("public.audio", "audio"),
        ("public.archive", "archive"),
        ("public.text", "document"),
        ("public.composite-content", "document"),
        ("public.spreadsheet", "document"),
        ("public.presentation", "document"),
        ("public.calendar-event", "document"),
        ("public.contact", "document"),
    ];
    let mut value = None;
    // SAFETY: this key's value is a string. Its replacement is UTType, which needs the
    // UniformTypeIdentifiers framework and its package.
    #[allow(deprecated)]
    unsafe {
        file_url(path)?
            .getResourceValue_forKey_error(&mut value, objc2_foundation::NSURLTypeIdentifierKey)
            .ok()?;
    }
    let found = value?.downcast::<NSString>().ok()?;
    let workspace = NSWorkspace::sharedWorkspace();
    #[allow(deprecated)]
    let fits = |known: &str| workspace.type_conformsToType(&found, &NSString::from_str(known));
    GROUPS
        .iter()
        .find(|(known, _)| fits(known))
        .map(|(_, group)| *group)
}

#[cfg(test)]
#[allow(clippy::disallowed_methods)]
mod tests {
    use super::*;

    #[test]
    fn puts_common_files_in_groups() {
        let dir = tempfile::tempdir().unwrap();
        let group = |name: &str| {
            let path = dir.path().join(name);
            std::fs::write(&path, "").unwrap();
            type_group(&path)
        };
        for (names, expected) in [
            (
                "a.pdf a.txt a.md a.csv a.docx a.xlsx a.pptx a.rtf a.html a.json",
                Some("document"),
            ),
            ("a.jpg a.png a.heic a.svg", Some("image")),
            ("a.mp4 a.mov", Some("movie")),
            ("a.mp3 a.wav", Some("audio")),
            ("a.zip a.tar a.gz", Some("archive")),
            ("a.dmg a.iso", Some("diskImage")),
            ("a a.unknown-to-macos", None),
        ] {
            for name in names.split(' ') {
                assert_eq!(group(name), expected, "{name}");
            }
        }
        let app = dir.path().join("Tool.app");
        std::fs::create_dir(&app).unwrap();
        assert_eq!(type_group(&app), Some("app"));
    }

    #[test]
    fn finds_apps_and_a_type_for_a_text_file() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.txt");
        std::fs::write(&file, "text").unwrap();
        let apps = apps_for(&file);
        // Every Mac has at least TextEdit.
        assert!(!apps.is_empty() && apps.len() <= MAX_APPS);
        let first = &apps[0].path;
        assert_eq!(apps.iter().filter(|a| &a.path == first).count(), 1);
        assert!(apps.iter().all(|a| !a.name.ends_with(".app")));
        assert!(type_name(&file).is_some_and(|name| !name.is_empty()));
        assert!(apps_for(&dir.path().join("gone.txt")).is_empty());
    }
}
