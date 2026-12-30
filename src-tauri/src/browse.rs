//! Read-only browsing: folder contents, locations and paths typed by the user.
use crate::{
    error::{explain, AppError, Result},
    library::SortKey,
    platform,
    registry::{Identity, Registry},
};
use serde::{Deserialize, Serialize};
use std::{
    collections::HashMap,
    ffi::OsString,
    fs,
    os::unix::fs::{MetadataExt, PermissionsExt},
    path::{Component, Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Kind {
    Folder,
    /// A folder that Finder treats as a single file, such as an app.
    Package,
    File,
}

/// What the list is sorted or grouped by, if it isn't in every entry.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(untagged)]
pub enum Detail {
    Date(i64),
    Text(String),
    Tags(Vec<platform::Tag>),
}

#[derive(Debug)]
pub struct Found {
    pub name: OsString,
    pub path: PathBuf,
    pub identity: Identity,
    pub kind: Kind,
    pub link: bool,
    pub hidden: bool,
    pub size: Option<u64>,
    pub modified: Option<i64>,
    pub detail: Option<Detail>,
    pub group: Option<Detail>,
    /// Only for apps. It changes when the app does, so the UI knows when to load the icon again.
    pub icon: Option<String>,
    /// The same for files that can have a preview.
    pub preview: Option<String>,
    /// The contents are only in the cloud, so nothing may read them without the user's wish.
    pub away: bool,
    /// Where a link to a package leads.
    pub target: Option<PathBuf>,
}

impl Found {
    /// What macOS should be asked about. For a link to an app, that's the app.
    pub fn real(&self) -> &Path {
        self.target.as_deref().unwrap_or(&self.path)
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub id: u64,
    pub name: String,
    pub kind: Kind,
    pub link: bool,
    pub hidden: bool,
    pub size: Option<u64>,
    pub modified: Option<i64>,
    pub detail: Option<Detail>,
    pub group: Option<Detail>,
    pub icon: Option<String>,
    pub preview: Option<String>,
    pub away: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Crumb {
    pub id: u64,
    pub name: String,
}

/// A location shown in a pane. The path is only for display.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Place {
    pub id: u64,
    pub name: String,
    pub path: String,
    /// From the disk to this folder.
    pub crumbs: Vec<Crumb>,
}

/// What a place in the sidebar is, so the UI can choose its icon.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Spot {
    Home,
    Desktop,
    Documents,
    Downloads,
    Pictures,
    Applications,
    /// A folder the user pinned.
    Folder,
    Cloud,
    Disk,
}

#[derive(Debug, Serialize)]
pub struct Shortcut {
    pub place: Place,
    pub spot: Spot,
    /// Free space in bytes, only for disks.
    pub free: Option<u64>,
    pub ejectable: bool,
}

#[derive(Debug, Serialize)]
pub struct Places {
    pub favorites: Vec<Shortcut>,
    pub locations: Vec<Shortcut>,
}

/// Where macOS keeps the files of iCloud Drive.
const CLOUD: &str = "Library/Mobile Documents/com~apple~CloudDocs";

/// The favorites Foldr starts with.
pub fn standard_folders(home: &Path) -> [(PathBuf, Spot); 6] {
    [
        (home.to_path_buf(), Spot::Home),
        (home.join("Desktop"), Spot::Desktop),
        (home.join("Documents"), Spot::Documents),
        (home.join("Downloads"), Spot::Downloads),
        (home.join("Pictures"), Spot::Pictures),
        (PathBuf::from("/Applications"), Spot::Applications),
    ]
}

/// The places in the sidebar, without the standard ones the user removed. This only checks that they exist and never reads what's inside, so macOS
/// has no reason to ask for access.
pub fn places(
    registry: &Registry,
    volumes: &[PathBuf],
    home: &Path,
    pinned: &[PathBuf],
    removed: &[Spot],
) -> Places {
    let shortcut = |path: &Path, spot, free| Shortcut {
        place: describe(registry, volumes, path),
        spot,
        free,
        ejectable: spot == Spot::Disk && platform::is_ejectable(path),
    };
    let cloud = home.join(CLOUD);
    let cloud = cloud.is_dir().then(|| shortcut(&cloud, Spot::Cloud, None));
    let disks = volumes
        .iter()
        .map(|disk| shortcut(disk, Spot::Disk, platform::free_space(disk)));
    Places {
        favorites: standard_folders(home)
            .iter()
            .filter(|(path, spot)| !removed.contains(spot) && path.is_dir())
            .map(|(path, spot)| shortcut(path, *spot, None))
            // These stay in the list even if their disk isn't connected.
            .chain(pinned.iter().map(|p| shortcut(p, Spot::Folder, None)))
            .collect(),
        locations: cloud.into_iter().chain(disks).collect(),
    }
}

/// Items with the same extension usually have the same type, and asking macOS about each one is slow.
type Types = HashMap<(Option<OsString>, Kind, bool, bool), Option<String>>;

/// Everything in a folder. `sort` and `group` add the details for this sorting and grouping, because
/// reading all of them is slow.
pub fn read_folder(path: &Path, sort: SortKey, group: Option<SortKey>) -> Result<Vec<Found>> {
    let fail = |e| explain(path, AppError::from(e));
    let mut found = Vec::new();
    let (mut names, mut groups) = (Types::new(), Types::new());
    let by_opened = sort == SortKey::Opened || group == Some(SortKey::Opened);
    let mut opened = Vec::new();
    for item in fs::read_dir(path).map_err(fail)? {
        let item = item.map_err(fail)?;
        // An item can disappear while its folder is being read, so skip it.
        let Ok(meta) = item.metadata() else { continue };
        let mut item = describe_item(item.file_name(), item.path(), &meta);
        item.detail = detail(&item, &meta, sort, &mut names, platform::type_name);
        item.group = match group {
            // There are too many type names to group by, so use general ones.
            Some(SortKey::Kind) => detail(&item, &meta, SortKey::Kind, &mut groups, |path| {
                platform::type_group(path).map(Into::into)
            }),
            Some(key) if key == sort => item.detail.clone(),
            Some(key) => detail(&item, &meta, key, &mut names, platform::type_name),
            None => None,
        };
        if by_opened {
            // For a link to an app, ask about the app.
            let real = item.target.as_ref();
            let real = real.and_then(|app| Some((app.clone(), fs::metadata(app).ok()?)));
            opened.push(real.unwrap_or_else(|| (item.path.clone(), meta)));
        }
        found.push(item);
    }
    // Asking macOS about each item is slow, so this is done once for the whole folder.
    for (item, date) in found.iter_mut().zip(platform::last_opened(&opened)) {
        let date = date.map(Detail::Date);
        if group == Some(SortKey::Opened) {
            item.group.clone_from(&date);
        }
        if sort == SortKey::Opened {
            item.detail = date;
        }
    }
    Ok(found)
}

fn detail(
    item: &Found,
    meta: &fs::Metadata,
    sort: SortKey,
    types: &mut Types,
    type_of: impl Fn(&Path) -> Option<String>,
) -> Option<Detail> {
    let path = &item.path;
    match sort {
        // `read_folder` adds when items were opened.
        SortKey::Name | SortKey::Size | SortKey::Modified | SortKey::Opened => None,
        SortKey::Kind => {
            // Without an extension, a file that can run is a different type.
            let runs = item.kind == Kind::File && meta.permissions().mode() & 0o111 != 0;
            let extension = item.real().extension().map(|e| e.to_ascii_lowercase());
            types
                .entry((extension, item.kind, item.link, runs))
                .or_insert_with(|| type_of(item.real()))
                .clone()
                .map(Detail::Text)
        }
        SortKey::Created => millis(meta.created()).map(Detail::Date),
        SortKey::Added => platform::added(path).map(Detail::Date),
        SortKey::Tags => Some(platform::tags(path))
            .filter(|tags| !tags.is_empty())
            .map(Detail::Tags),
    }
}

fn millis(time: std::io::Result<SystemTime>) -> Option<i64> {
    match time.ok()?.duration_since(UNIX_EPOCH) {
        Ok(d) => i64::try_from(d.as_millis()).ok(),
        Err(e) => i64::try_from(e.duration().as_millis()).ok().map(|ms| -ms),
    }
}

/// One item, without reading its folder.
pub fn find(path: &Path) -> Result<Found> {
    let meta = fs::symlink_metadata(path).map_err(|e| explain(path, e.into()))?;
    let name = path.file_name().unwrap_or_default().to_owned();
    Ok(describe_item(name, path.to_path_buf(), &meta))
}

fn describe_item(name: OsString, path: PathBuf, meta: &fs::Metadata) -> Found {
    let link = meta.is_symlink();
    // Show a link as a folder if it leads to one. A broken link is shown as a file.
    let led = link.then(|| fs::metadata(&path).ok()).flatten();
    let real = led.as_ref().unwrap_or(meta);
    let folder = real.is_dir();
    let leads = link.then(|| fs::canonicalize(&path).ok()).flatten();
    let target = leads
        .clone()
        .filter(|real| folder && platform::is_package(real));
    let kind = match folder {
        true if target.is_some() || platform::is_package(&path) => Kind::Package,
        true => Kind::Folder,
        false => Kind::File,
    };
    // macOS keeps Safari elsewhere, with a hidden link among the other apps. Finder shows it as an app.
    let system_app = target.is_some() && platform::is_protected(meta);
    let away = kind != Kind::Folder && platform::is_away(real);
    // Links to files count as the file they lead to, whatever their own name says.
    let pictured = match kind {
        Kind::File => leads.as_deref(),
        _ => target.as_deref(),
    };
    let (icon, preview) = picture_marks(pictured.unwrap_or(&path), kind, real, away);
    Found {
        hidden: !system_app && platform::is_hidden(&name, meta),
        identity: Identity::of(meta),
        size: (kind == Kind::File).then_some(meta.len()),
        name,
        path,
        kind,
        link: link && !system_app,
        modified: millis(meta.modified()),
        detail: None,
        group: None,
        icon,
        preview,
        away,
        target,
    }
}

fn icon_mark(package: &Path, meta: &fs::Metadata) -> Option<String> {
    if !package.extension()?.eq_ignore_ascii_case("app") {
        return None;
    }
    // Some updates replace only files inside the app. A new version always changes this one.
    let inside = fs::metadata(package.join("Contents/Info.plist"));
    let inside = inside.map(|m| version(&m)).unwrap_or_default();
    Some(format!("{}-{inside}", version(meta)))
}

/// The marks of an app icon and of a preview. An item has at most one of them. Items that are only in
/// the cloud have none, because reading them would download them.
fn picture_marks(
    path: &Path,
    kind: Kind,
    real: &fs::Metadata,
    away: bool,
) -> (Option<String>, Option<String>) {
    match kind {
        _ if away => (None, None),
        Kind::Package => (icon_mark(path, real), None),
        Kind::File if real.is_file() => (None, preview_mark(path, real)),
        _ => (None, None),
    }
}

/// Images, PDFs and videos, the same as in `fileType.ts`. An interface test compares them. If macOS can't
/// read one, it keeps the icon of its type.
const PREVIEWS: &str = "pdf \
    png jpg jpeg heic heif gif webp avif svg tif tiff bmp ico icns psd raw dng cr2 cr3 nef arw \
    mov mp4 m4v mkv avi webm mpg mpeg wmv";

fn preview_mark(path: &Path, meta: &fs::Metadata) -> Option<String> {
    let extension = path.extension()?.to_str()?;
    let known = PREVIEWS
        .split_ascii_whitespace()
        .any(|known| known.eq_ignore_ascii_case(extension));
    known.then(|| version(meta))
}

/// Different for each item, and changes when its contents do.
fn version(meta: &fs::Metadata) -> String {
    let Identity { dev, ino } = Identity::of(meta);
    let (seconds, rest) = (meta.mtime(), meta.mtime_nsec());
    format!("{dev}-{ino}-{seconds}-{rest}-{}", meta.len())
}

/// Give listed items temporary IDs for one pane. Later requests have higher numbers.
pub fn register(registry: &Registry, slot: u8, request: u64, found: Vec<Found>) -> Vec<Entry> {
    let ids = registry.replace_entries(
        slot,
        request,
        found.iter().map(|f| (f.path.clone(), f.identity)),
    );
    found
        .into_iter()
        .zip(ids)
        .map(|(f, id)| Entry {
            id,
            name: f.name.to_string_lossy().into_owned(),
            kind: f.kind,
            link: f.link,
            hidden: f.hidden,
            size: f.size,
            modified: f.modified,
            detail: f.detail,
            group: f.group,
            icon: f.icon,
            preview: f.preview,
            away: f.away,
        })
        .collect()
}

/// Describe a location even if it isn't available right now.
pub fn describe(registry: &Registry, volumes: &[PathBuf], path: &Path) -> Place {
    let root = Path::new("/");
    let volume = volumes
        .iter()
        .filter(|v| path.starts_with(v))
        .max_by_key(|v| v.components().count())
        .map_or(root, PathBuf::as_path);
    let name = |p: &Path| {
        let plain = p.file_name().map(|n| n.to_string_lossy().into_owned());
        if p == volume {
            platform::display_name(p)
                .or(plain)
                .unwrap_or_else(|| "/".into())
        } else if p.ends_with(CLOUD) {
            "iCloud Drive".into()
        } else {
            plain.unwrap_or_else(|| "/".into())
        }
    };
    let mut crumbs: Vec<Crumb> = path
        .ancestors()
        .take_while(|p| p.starts_with(volume))
        .map(|p| Crumb {
            id: registry.place(p),
            name: name(p),
        })
        .collect();
    crumbs.reverse();
    Place {
        id: registry.place(path),
        name: name(path),
        path: path.to_string_lossy().into_owned(),
        crumbs,
    }
}

/// Check a path typed by the user and return the real folder it leads to.
pub fn typed_path(text: &str, home: &Path) -> Result<PathBuf> {
    let text = text.trim();
    let path = match text.strip_prefix('~') {
        Some("") => home.to_path_buf(),
        Some(rest) if rest.starts_with('/') => home.join(rest.trim_start_matches('/')),
        _ => PathBuf::from(text),
    };
    if !path.is_absolute() || text.contains('\0') {
        return Err(AppError::InvalidPath);
    }
    existing_folder(&path)
}

/// Follow any links to a real folder.
pub fn existing_folder(path: &Path) -> Result<PathBuf> {
    let real = fs::canonicalize(path).map_err(|e| explain(path, e.into()))?;
    if fs::metadata(&real)
        .map_err(|e| explain(&real, e.into()))?
        .is_dir()
    {
        Ok(real)
    } else {
        Err(AppError::NotFolder)
    }
}

/// Only plain, full paths are accepted from Foldr's saved files.
pub fn saved_path(text: &str) -> Option<PathBuf> {
    let path = PathBuf::from(text);
    let plain = path
        .components()
        .all(|c| matches!(c, Component::RootDir | Component::Normal(_)));
    (path.is_absolute() && plain && !text.contains('\0')).then_some(path)
}

#[cfg(test)]
#[allow(clippy::disallowed_methods)]
mod tests {
    use super::*;
    use std::os::unix::fs::{symlink, PermissionsExt};

    #[test]
    fn places_leave_out_missing_folders_and_name_icloud_drive() {
        let home = tempfile::tempdir().unwrap();
        for folder in ["Desktop", CLOUD, "Library/Other"] {
            fs::create_dir_all(home.path().join(folder)).unwrap();
        }
        fs::write(home.path().join("Pictures"), "a file").unwrap();
        let registry = Registry::default();
        let pinned = [PathBuf::from("/Volumes/No Such Disk/Trips")];
        let found = places(&registry, &[PathBuf::from("/")], home.path(), &pinned, &[]);
        let spots: Vec<_> = found.favorites.iter().map(|s| s.spot).collect();
        assert_eq!(
            spots,
            [Spot::Home, Spot::Desktop, Spot::Applications, Spot::Folder]
        );
        assert!(found.locations.iter().all(|l| !l.ejectable));
        let [cloud, disk] = &found.locations[..] else {
            panic!("{:?}", found.locations)
        };
        assert_eq!((cloud.spot, disk.spot), (Spot::Cloud, Spot::Disk));
        assert_eq!(cloud.place.name, "iCloud Drive");
        assert!(cloud.free.is_none() && disk.free.is_some());

        // A folder inside keeps the readable name in its path, and the same ID as in the sidebar.
        let inside = describe(
            &registry,
            &[PathBuf::from("/")],
            &home.path().join(CLOUD).join("Trip"),
        );
        let above = &inside.crumbs[inside.crumbs.len() - 2];
        assert_eq!(
            (above.id, above.name.as_str()),
            (cloud.place.id, "iCloud Drive")
        );
    }

    fn find<'a>(found: &'a [Found], name: &str) -> &'a Found {
        found
            .iter()
            .find(|f| f.name == name)
            .unwrap_or_else(|| panic!("{name} is missing"))
    }

    #[test]
    fn lists_files_folders_links_and_hidden_items() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path();
        fs::write(p.join("file.txt"), "hello").unwrap();
        fs::write(p.join(".secret"), "").unwrap();
        fs::create_dir(p.join("folder")).unwrap();
        fs::create_dir(p.join("Tool.app")).unwrap();
        symlink(p.join("folder"), p.join("to-folder")).unwrap();
        symlink("/no/such/place", p.join("broken")).unwrap();

        let found = read_folder(p, SortKey::Name, None).unwrap();
        assert_eq!(found.len(), 6);
        let file = find(&found, "file.txt");
        assert_eq!(
            (file.kind, file.size, file.hidden, file.link),
            (Kind::File, Some(5), false, false)
        );
        assert!(file.modified.is_some_and(|ms| ms > 1_600_000_000_000));
        assert!(find(&found, ".secret").hidden);
        assert_eq!(
            (find(&found, "folder").kind, find(&found, "folder").size),
            (Kind::Folder, None)
        );
        assert_eq!(find(&found, "Tool.app").kind, Kind::Package);
        assert_eq!(
            (
                find(&found, "to-folder").kind,
                find(&found, "to-folder").link
            ),
            (Kind::Folder, true)
        );
        assert_eq!(
            (find(&found, "broken").kind, find(&found, "broken").link),
            (Kind::File, true)
        );
    }

    #[test]
    fn a_link_to_an_app_is_an_app() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path();
        fs::create_dir(p.join("Tool.app")).unwrap();
        fs::create_dir(p.join("plain")).unwrap();
        symlink("Tool.app", p.join("My tool")).unwrap();
        symlink("plain", p.join("Fake.app")).unwrap();

        let found = read_folder(p, SortKey::Kind, None).unwrap();
        let (tool, link) = (find(&found, "Tool.app"), find(&found, "My tool"));
        assert_eq!(
            (link.kind, link.link, link.hidden),
            (Kind::Package, true, false)
        );
        assert!(tool.icon.is_some() && tool.detail.is_some());
        assert_eq!((&link.icon, &link.detail), (&tool.icon, &tool.detail));
        // Everything that changes files uses these, so they must belong to the link.
        assert_eq!(link.path, p.join("My tool"));
        assert_ne!(link.identity, tool.identity);
        let fake = find(&found, "Fake.app");
        assert_eq!((fake.kind, &fake.icon), (Kind::Folder, &None));
    }

    #[test]
    fn images_pdfs_and_videos_can_have_a_preview() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path();
        for name in ["a.JPG", "b.pdf", "c.mov", "d.txt", "e", ".png"] {
            fs::write(p.join(name), "1").unwrap();
        }
        fs::create_dir(p.join("folder.jpg")).unwrap();
        symlink("a.JPG", p.join("link.jpg")).unwrap();
        symlink("missing", p.join("broken.jpg")).unwrap();
        // What a link leads to decides, not its own name.
        symlink("a.JPG", p.join("photo")).unwrap();
        symlink("d.txt", p.join("text.jpg")).unwrap();
        let read = || read_folder(p, SortKey::Name, None).unwrap();
        let found = read();
        let mark = |name: &str| find(&found, name).preview.clone();
        for name in ["a.JPG", "b.pdf", "c.mov"] {
            assert!(mark(name).is_some(), "{name}");
        }
        for name in ["d.txt", "e", ".png", "folder.jpg", "broken.jpg", "text.jpg"] {
            assert_eq!(mark(name), None, "{name}");
        }
        assert_eq!(mark("link.jpg"), mark("a.JPG"));
        assert_eq!(mark("photo"), mark("a.JPG"));
        assert_ne!(mark("b.pdf"), mark("a.JPG"));
        assert!(found.iter().all(|f| !f.away && f.icon.is_none()));

        // A changed file needs a new preview.
        fs::write(p.join("a.JPG"), "12").unwrap();
        let changed = read();
        assert_ne!(find(&changed, "a.JPG").preview, mark("a.JPG"));
        assert_eq!(find(&changed, "b.pdf").preview, mark("b.pdf"));
    }

    #[test]
    fn items_only_in_the_cloud_have_no_picture() {
        let dir = tempfile::tempdir().unwrap();
        let (photo, app) = (dir.path().join("a.jpg"), dir.path().join("Tool.app"));
        fs::write(&photo, "1").unwrap();
        fs::create_dir(&app).unwrap();
        for (path, kind) in [(&photo, Kind::File), (&app, Kind::Package)] {
            let marks = |away| {
                let (icon, preview) = picture_marks(path, kind, &fs::metadata(path).unwrap(), away);
                icon.is_some() || preview.is_some()
            };
            assert!(marks(false));
            assert!(!marks(true));
        }
    }

    #[test]
    fn an_update_inside_an_app_changes_its_icon_mark() {
        let dir = tempfile::tempdir().unwrap();
        let app = dir.path().join("Tool.app");
        let info = app.join("Contents/Info.plist");
        fs::create_dir_all(info.parent().unwrap()).unwrap();
        fs::write(&info, "1").unwrap();
        symlink("Tool.app", dir.path().join("My tool")).unwrap();
        let icons = || {
            let found = read_folder(dir.path(), SortKey::Name, None).unwrap();
            ["Tool.app", "My tool"].map(|name| find(&found, name).icon.clone().unwrap())
        };
        let before = icons();
        assert_eq!(before, icons());

        let folder_changed = fs::metadata(&app).unwrap().modified().unwrap();
        let later = SystemTime::now() + std::time::Duration::from_secs(5);
        let file = fs::File::options().write(true).open(&info).unwrap();
        file.set_modified(later).unwrap();
        assert_eq!(
            fs::metadata(&app).unwrap().modified().unwrap(),
            folder_changed
        );
        let after = icons();
        assert_ne!(before[0], after[0]);
        assert_eq!(after[0], after[1]);
    }

    #[test]
    fn safari_is_listed_as_an_ordinary_app() {
        let path = Path::new("/Applications/Safari.app");
        let safari = super::find(path).unwrap();
        assert_eq!(
            (safari.kind, safari.link, safari.hidden),
            (Kind::Package, false, false)
        );
        assert!(safari.icon.is_some());
        assert_eq!(safari.path, path);
        assert!(safari.identity.check(path).is_ok());
    }

    #[test]
    fn adds_only_the_detail_for_the_sorting() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path();
        for name in ["a.txt", "b.TXT", "tool", "plain"] {
            fs::write(p.join(name), "").unwrap();
        }
        fs::set_permissions(p.join("tool"), fs::Permissions::from_mode(0o755)).unwrap();
        fs::create_dir(p.join("folder")).unwrap();
        for sort in [SortKey::Name, SortKey::Size, SortKey::Modified] {
            let found = read_folder(p, sort, None).unwrap();
            assert!(found.iter().all(|f| f.detail.is_none()));
        }
        for sort in [SortKey::Created, SortKey::Added] {
            let found = read_folder(p, sort, None).unwrap();
            assert!(found
                .iter()
                .all(|f| matches!(f.detail, Some(Detail::Date(ms)) if ms > 1_600_000_000_000)));
        }
        for sort in [SortKey::Opened, SortKey::Tags] {
            assert_eq!(
                find(&read_folder(p, sort, None).unwrap(), "a.txt").detail,
                None
            );
        }
        let found = read_folder(p, SortKey::Kind, None).unwrap();
        let kind = |name| find(&found, name).detail.clone().unwrap();
        assert_eq!(kind("a.txt"), kind("b.TXT"));
        assert_ne!(kind("a.txt"), kind("folder"));
        assert_ne!(kind("tool"), kind("plain"));
        assert!(matches!(kind("folder"), Detail::Text(name) if !name.is_empty()));
    }

    #[test]
    fn adds_the_detail_for_the_grouping() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path();
        for name in ["a.txt", "b.jpg", "c.png", "plain"] {
            fs::write(p.join(name), "").unwrap();
        }
        fs::create_dir(p.join("folder")).unwrap();
        let found = read_folder(p, SortKey::Created, Some(SortKey::Kind)).unwrap();
        let group = |name| match find(&found, name).group.clone() {
            Some(Detail::Text(group)) => group,
            other => panic!("{other:?}"),
        };
        assert_eq!(group("a.txt"), "document");
        assert_eq!(
            (group("b.jpg"), group("c.png")),
            ("image".into(), "image".into())
        );
        assert_eq!(find(&found, "plain").group, None);
        assert!(found
            .iter()
            .all(|f| matches!(f.detail, Some(Detail::Date(_)))));

        // The name of the kind is for sorting.
        let found = read_folder(p, SortKey::Kind, Some(SortKey::Kind)).unwrap();
        assert_ne!(find(&found, "b.jpg").detail, find(&found, "b.jpg").group);
        let found = read_folder(p, SortKey::Added, Some(SortKey::Added)).unwrap();
        assert!(found
            .iter()
            .all(|f| f.group.is_some() && f.group == f.detail));
        let found = read_folder(p, SortKey::Name, Some(SortKey::Size)).unwrap();
        assert!(found
            .iter()
            .all(|f| f.group.is_none() && f.detail.is_none()));
    }

    #[test]
    fn adds_when_items_were_opened() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path();
        for name in ["a.txt", "b.txt", "c.txt"] {
            fs::write(p.join(name), "").unwrap();
        }
        fs::create_dir(p.join("folder")).unwrap();
        // The seconds and nanoseconds that macOS saves for 1,700,000,000.
        let date = "00F1536500000000 0000000000000000";
        let saved = std::process::Command::new("/usr/bin/xattr")
            .args(["-wx", "com.apple.lastuseddate#PS", date])
            .arg(p.join("b.txt"))
            .status();
        assert!(saved.unwrap().success());
        let opened = Some(Detail::Date(1_700_000_000_000));
        for (sort, group, expected) in [
            (SortKey::Opened, None, (opened.clone(), None)),
            (SortKey::Name, Some(SortKey::Opened), (None, opened.clone())),
            (
                SortKey::Opened,
                Some(SortKey::Opened),
                (opened.clone(), opened.clone()),
            ),
        ] {
            for item in read_folder(p, sort, group).unwrap() {
                let expected = if item.name == "b.txt" {
                    expected.clone()
                } else {
                    (None, None)
                };
                assert_eq!((item.detail, item.group), expected, "{:?}", item.name);
            }
        }
        // The other detail stays when only one of them is about opening.
        let found = read_folder(p, SortKey::Created, Some(SortKey::Opened)).unwrap();
        assert!(found.iter().all(|f| f.detail.is_some()));
        assert_eq!(find(&found, "b.txt").group, opened);
    }

    #[test]
    fn explains_why_a_folder_cannot_be_read() {
        let dir = tempfile::tempdir().unwrap();
        let (file, locked) = (dir.path().join("file"), dir.path().join("locked"));
        fs::write(&file, "").unwrap();
        fs::create_dir(&locked).unwrap();
        fs::set_permissions(&locked, fs::Permissions::from_mode(0o000)).unwrap();
        let denied = read_folder(&locked, SortKey::Name, None).map(|_| ());
        fs::set_permissions(&locked, fs::Permissions::from_mode(0o700)).unwrap();

        assert_eq!(denied, Err(AppError::NoAccess));
        assert_eq!(
            read_folder(&file, SortKey::Name, None).map(|_| ()),
            Err(AppError::NotFolder)
        );
        assert_eq!(
            read_folder(&dir.path().join("missing"), SortKey::Name, None).map(|_| ()),
            Err(AppError::NotFound)
        );
        let off =
            read_folder(Path::new("/Volumes/No Such Disk 42/x"), SortKey::Name, None).map(|_| ());
        assert_eq!(off, Err(AppError::DiskOff("No Such Disk 42".into())));
    }

    #[test]
    fn checks_typed_paths() {
        let home = tempfile::tempdir().unwrap();
        let real_home = fs::canonicalize(home.path()).unwrap();
        fs::create_dir(home.path().join("Work")).unwrap();
        fs::write(home.path().join("file"), "").unwrap();
        symlink(home.path().join("Work"), home.path().join("link")).unwrap();

        assert_eq!(typed_path("  ~ ", home.path()), Ok(real_home.clone()));
        assert_eq!(
            typed_path("~/Work/", home.path()),
            Ok(real_home.join("Work"))
        );
        assert_eq!(
            typed_path("~/Work/../Work", home.path()),
            Ok(real_home.join("Work"))
        );
        assert_eq!(
            typed_path("~/link", home.path()),
            Ok(real_home.join("Work"))
        );
        assert_eq!(typed_path("~/file", home.path()), Err(AppError::NotFolder));
        assert_eq!(typed_path("~/none", home.path()), Err(AppError::NotFound));
        for bad in ["", "Work", "./Work", "~other/Work", "/tmp\0/x"] {
            assert_eq!(
                typed_path(bad, home.path()),
                Err(AppError::InvalidPath),
                "{bad:?}"
            );
        }
    }

    #[test]
    fn describes_places_from_their_disk() {
        let registry = Registry::default();
        let volumes = [PathBuf::from("/"), PathBuf::from("/Volumes/USB")];
        let names = |p: &Place| p.crumbs.iter().map(|c| c.name.clone()).collect::<Vec<_>>();

        let usb = describe(&registry, &volumes, Path::new("/Volumes/USB/Photos"));
        assert_eq!((usb.crumbs.len(), usb.name.as_str()), (2, "Photos"));
        assert_eq!(usb.crumbs[1].id, usb.id);
        // This isn't on the USB disk, even though the names start the same way.
        let other = describe(&registry, &volumes, Path::new("/Volumes/USB 2/Photos"));
        assert_eq!(names(&other)[1..], ["Volumes", "USB 2", "Photos"]);
        assert_eq!(
            describe(&registry, &volumes, Path::new("/")).crumbs.len(),
            1
        );
    }

    #[test]
    fn rejects_unsafe_saved_paths() {
        assert_eq!(
            saved_path("/Users/me/Work"),
            Some(PathBuf::from("/Users/me/Work"))
        );
        for bad in ["", "Work", "../x", "/a/../b", "/a\0b"] {
            assert_eq!(saved_path(bad), None, "{bad:?}");
        }
    }
}
