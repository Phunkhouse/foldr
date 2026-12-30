//! Saved pairs, preferences and the last session. Portable settings never contain paths.
use crate::{
    access::{Access, AccessChoice},
    browse::{saved_path, Spot},
    error::{AppError, Result},
    store::{peek, Notice, Store, Versioned},
};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use std::{
    collections::BTreeMap,
    io::Read,
    path::{Path, PathBuf},
};

const MAX_NAME: usize = 80;

/// A value this version doesn't know, such as one from a newer Foldr, becomes the usual one, so it never
/// blocks the other settings.
fn known<'de, D: serde::Deserializer<'de>, T: DeserializeOwned + Default>(
    from: D,
) -> std::result::Result<T, D::Error> {
    let value = serde_json::Value::deserialize(from)?;
    Ok(serde_json::from_value(value).unwrap_or_default())
}

/// Leaves out the places this version doesn't know.
fn known_spots<'de, D: serde::Deserializer<'de>>(
    from: D,
) -> std::result::Result<Vec<Spot>, D::Error> {
    let values: Vec<serde_json::Value> = known(from)?;
    let spots = values.into_iter().map(serde_json::from_value);
    Ok(spots.filter_map(std::result::Result::ok).collect())
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Theme {
    #[default]
    System,
    Light,
    Dark,
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Language {
    #[default]
    En,
    Cs,
}

#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Prefs {
    #[serde(deserialize_with = "known")]
    pub theme: Theme,
    #[serde(deserialize_with = "known")]
    pub language: Language,
    pub show_hidden: bool,
    /// The sidebar shows only icons.
    pub sidebar_folded: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Pair {
    pub id: String,
    pub name: String,
    #[serde(flatten)]
    pub look: Look,
}

/// The names of a pair's icon and color, or nothing for the usual ones. Only the UI knows what they look like,
/// so a name from a newer version is kept.
#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Look {
    #[serde(
        deserialize_with = "look_name",
        skip_serializing_if = "Option::is_none"
    )]
    pub icon: Option<String>,
    #[serde(
        deserialize_with = "look_name",
        skip_serializing_if = "Option::is_none"
    )]
    pub color: Option<String>,
}

/// Anything that can't be a name is left out, so it never blocks the other settings.
fn look_name<'de, D: serde::Deserializer<'de>>(
    from: D,
) -> std::result::Result<Option<String>, D::Error> {
    let value = serde_json::Value::deserialize(from)?;
    let name = value.as_str().filter(|name| {
        (1..=24).contains(&name.len()) && name.bytes().all(|b| b.is_ascii_alphanumeric())
    });
    Ok(name.map(str::to_owned))
}

/// Portable settings, which could be synced later.
#[derive(Debug, Default, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub pairs: Vec<Pair>,
    pub prefs: Prefs,
}
impl Versioned for Settings {
    const VERSION: u32 = 1;
    const FILE: &'static str = "settings.json";
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Mapping {
    pub left: String,
    pub right: String,
}

/// Each pair's folders on this Mac. This is never synced.
#[derive(Debug, Default, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Device {
    pub mappings: BTreeMap<String, Mapping>,
    #[serde(deserialize_with = "known")]
    pub access: AccessChoice,
    /// Folders the user added to the sidebar.
    pub pinned: Vec<String>,
    /// Standard favorites the user took out of the sidebar.
    #[serde(deserialize_with = "known_spots")]
    pub removed: Vec<Spot>,
}
impl Versioned for Device {
    const VERSION: u32 = 1;
    const FILE: &'static str = "device.json";
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SortKey {
    #[default]
    Name,
    Size,
    Kind,
    Modified,
    Opened,
    Created,
    Added,
    Tags,
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Sort {
    #[serde(deserialize_with = "known")]
    pub key: SortKey,
    pub descending: bool,
    /// Grouping by name isn't possible.
    #[serde(deserialize_with = "group", skip_serializing_if = "Option::is_none")]
    pub group: Option<SortKey>,
}

fn group<'de, D: serde::Deserializer<'de>>(
    from: D,
) -> std::result::Result<Option<SortKey>, D::Error> {
    let key: Option<SortKey> = known(from)?;
    Ok(key.filter(|key| *key != SortKey::Name))
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TabState {
    pub path: String,
    #[serde(default)]
    pub sort: Sort,
    /// Shows thumbnails instead of the list.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub thumbnails: bool,
    #[serde(default, skip_serializing_if = "ThumbnailSize::is_usual")]
    pub size: ThumbnailSize,
}

/// The width of a thumbnail in points. Any other number becomes the nearest possible size.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(from = "u32")]
pub struct ThumbnailSize(u32);

impl ThumbnailSize {
    // The same as `SIZES` in `layout.ts`. An interface test compares them.
    pub const MIN: u32 = 64;
    pub const MAX: u32 = 224;
    pub const STEP: u32 = 16;
    pub const USUAL: u32 = 112;

    fn is_usual(&self) -> bool {
        *self == Self::default()
    }
}

impl Default for ThumbnailSize {
    fn default() -> Self {
        Self(Self::USUAL)
    }
}

impl From<u32> for ThumbnailSize {
    fn from(size: u32) -> Self {
        let size = size.clamp(Self::MIN, Self::MAX);
        Self((size + Self::STEP / 2) / Self::STEP * Self::STEP)
    }
}

#[derive(Debug, Default, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PaneState {
    pub active_tab: usize,
    pub tabs: Vec<TabState>,
}

#[derive(Debug, Default, Clone, PartialEq)]
pub struct OpenTab {
    pub path: PathBuf,
    pub sort: Sort,
    pub thumbnails: bool,
    pub size: ThumbnailSize,
}

/// One pane's tabs, with checked folders. `active` is the position of the open one.
#[derive(Debug, Default, Clone, PartialEq)]
pub struct OpenTabs {
    pub active: usize,
    pub tabs: Vec<OpenTab>,
}

/// In logical points, so it also works with Retina displays.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct WindowBox {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

/// Temporary state for this Mac. This is never synced.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Session {
    pub active_pane: u8,
    pub split: f64,
    pub panes: [PaneState; 2],
    pub window: Option<WindowBox>,
}
impl Default for Session {
    fn default() -> Self {
        Self {
            active_pane: 0,
            split: 50.0,
            panes: Default::default(),
            window: None,
        }
    }
}
impl Versioned for Session {
    const VERSION: u32 = 1;
    const FILE: &'static str = "session.json";
}

pub struct Library {
    settings: Store<Settings>,
    device: Store<Device>,
    session: Store<Session>,
}

fn clean_name(name: &str) -> Result<String> {
    let name: String = name
        .trim()
        .chars()
        .filter(|c| !c.is_control())
        .take(MAX_NAME)
        .collect();
    if name.is_empty() {
        Err(AppError::NameRequired)
    } else {
        Ok(name)
    }
}

fn path_text(path: &Path) -> Result<String> {
    path.to_str()
        .map(str::to_owned)
        .ok_or(AppError::PathNotSupported)
}

/// A permanent random ID, which doesn't depend on the pair's name or folders.
fn new_id() -> Result<String> {
    let mut bytes = [0u8; 16];
    std::fs::File::open("/dev/urandom")?.read_exact(&mut bytes)?;
    Ok(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

pub fn clean_split(split: f64) -> f64 {
    if split.is_finite() {
        split.clamp(25.0, 75.0)
    } else {
        50.0
    }
}

/// The chosen language, for a copy of Foldr that must not use these settings.
pub fn saved_language(folder: &Path) -> Language {
    peek::<Settings>(folder).prefs.language
}

impl Library {
    pub fn load(folder: &Path) -> (Self, Vec<Notice>) {
        let (settings, a) = Store::load(folder);
        let (device, b) = Store::load(folder);
        let (session, c) = Store::load(folder);
        (
            Self {
                settings,
                device,
                session,
            },
            [a, b, c].into_iter().flatten().collect(),
        )
    }

    pub fn pairs(&self) -> &[Pair] {
        &self.settings.get().pairs
    }

    pub fn prefs(&self) -> &Prefs {
        &self.settings.get().prefs
    }

    pub fn save_prefs(&mut self, prefs: Prefs) -> Result<()> {
        self.settings.save(Settings {
            prefs,
            ..self.settings.get().clone()
        })
    }

    pub fn pair_paths(&self, id: &str) -> Result<[PathBuf; 2]> {
        let mapping = self
            .device
            .get()
            .mappings
            .get(id)
            .ok_or(AppError::NotFound)?;
        match (saved_path(&mapping.left), saved_path(&mapping.right)) {
            (Some(left), Some(right)) => Ok([left, right]),
            _ => Err(AppError::InvalidPath),
        }
    }

    /// Save the folders first. If the next save fails, all that can remain is an unused mapping.
    pub fn add_pair(&mut self, name: &str, left: &Path, right: &Path, look: Look) -> Result<()> {
        let pair = Pair {
            id: new_id()?,
            name: clean_name(name)?,
            look,
        };
        let mut device = self.device.get().clone();
        device.mappings.insert(
            pair.id.clone(),
            Mapping {
                left: path_text(left)?,
                right: path_text(right)?,
            },
        );
        let mut settings = self.settings.get().clone();
        settings.pairs.push(pair);
        self.settings.check_unlocked()?;
        self.device.save(device)?;
        self.settings.save(settings)
    }

    /// Point a pair at other folders.
    pub fn replace_pair(&mut self, id: &str, left: &Path, right: &Path) -> Result<()> {
        if !self.pairs().iter().any(|p| p.id == id) {
            return Err(AppError::Changed);
        }
        let mut device = self.device.get().clone();
        let mapping = Mapping {
            left: path_text(left)?,
            right: path_text(right)?,
        };
        device.mappings.insert(id.into(), mapping);
        self.device.save(device)
    }

    pub fn rename_pair(&mut self, id: &str, name: &str) -> Result<()> {
        let name = clean_name(name)?;
        let mut settings = self.settings.get().clone();
        settings
            .pairs
            .iter_mut()
            .find(|p| p.id == id)
            .ok_or(AppError::Changed)?
            .name = name;
        self.settings.save(settings)
    }

    /// Change a pair's icon and color.
    pub fn style_pair(&mut self, id: &str, look: Look) -> Result<()> {
        let mut settings = self.settings.get().clone();
        settings
            .pairs
            .iter_mut()
            .find(|p| p.id == id)
            .ok_or(AppError::Changed)?
            .look = look;
        self.settings.save(settings)
    }

    /// Delete the pair first. If the next save fails, all that can remain is an unused mapping.
    pub fn delete_pair(&mut self, id: &str) -> Result<()> {
        let mut settings = self.settings.get().clone();
        let at = settings
            .pairs
            .iter()
            .position(|p| p.id == id)
            .ok_or(AppError::Changed)?;
        settings.pairs.remove(at);
        self.settings.save(settings)?;
        let mut device = self.device.get().clone();
        device.mappings.remove(id);
        // The pair is already deleted. An unused mapping does no harm.
        let _ = self.device.save(device);
        Ok(())
    }

    pub fn move_pair(&mut self, id: &str, to: usize) -> Result<()> {
        let mut settings = self.settings.get().clone();
        let at = settings
            .pairs
            .iter()
            .position(|p| p.id == id)
            .ok_or(AppError::Changed)?;
        let pair = settings.pairs.remove(at);
        settings.pairs.insert(to.min(settings.pairs.len()), pair);
        self.settings.save(settings)
    }

    /// The pinned folders, also those on a disconnected disk.
    pub fn pinned(&self) -> Vec<PathBuf> {
        let pinned = &self.device.get().pinned;
        pinned.iter().filter_map(|p| saved_path(p)).collect()
    }

    pub fn pin(&mut self, folder: &Path) -> Result<()> {
        let folder = path_text(folder)?;
        let mut device = self.device.get().clone();
        if device.pinned.contains(&folder) {
            return Ok(());
        }
        device.pinned.push(folder);
        self.device.save(device)
    }

    pub fn unpin(&mut self, folder: &Path) -> Result<()> {
        let mut device = self.device.get().clone();
        device.pinned.retain(|p| Path::new(p) != folder);
        self.device.save(device)
    }

    pub fn removed(&self) -> &[Spot] {
        &self.device.get().removed
    }

    /// Take a standard favorite out of the sidebar, or put it back.
    pub fn show_standard(&mut self, spot: Spot, show: bool) -> Result<()> {
        if self.removed().contains(&spot) != show {
            return Ok(());
        }
        let mut device = self.device.get().clone();
        device.removed.retain(|s| *s != spot);
        if !show {
            device.removed.push(spot);
        }
        self.device.save(device)
    }

    pub fn access_choice(&self) -> AccessChoice {
        self.device.get().access
    }

    pub fn save_access(&mut self, access: AccessChoice) -> Result<()> {
        if self.access_choice() == access {
            return Ok(());
        }
        self.device.save(Device {
            access,
            ..self.device.get().clone()
        })
    }

    /// Remember when access is on, so Foldr can explain if it's turned off later.
    pub fn note_access(&mut self, access: Access) -> Result<()> {
        match access {
            Access::On => self.save_access(AccessChoice::WasOn),
            Access::Off | Access::Unknown => Ok(()),
        }
    }

    pub fn session(&self) -> &Session {
        self.session.get()
    }

    /// Each pane's tabs. A tab without a usable folder is left out. If none is left, use the home folder.
    pub fn tabs(&self, home: &Path) -> [OpenTabs; 2] {
        std::array::from_fn(|i| {
            let pane = &self.session.get().panes[i];
            let mut open = OpenTabs::default();
            for (at, tab) in pane.tabs.iter().enumerate() {
                if let Some(path) = saved_path(&tab.path) {
                    if at == pane.active_tab {
                        open.active = open.tabs.len();
                    }
                    open.tabs.push(OpenTab {
                        path,
                        sort: tab.sort,
                        thumbnails: tab.thumbnails,
                        size: tab.size,
                    });
                }
            }
            if open.tabs.is_empty() {
                open.tabs.push(OpenTab {
                    path: home.to_path_buf(),
                    ..Default::default()
                });
            }
            open
        })
    }

    pub fn save_view(&mut self, active_pane: u8, split: f64, panes: [OpenTabs; 2]) -> Result<()> {
        let mut session = self.session.get().clone();
        session.active_pane = active_pane.min(1);
        session.split = clean_split(split);
        for (pane, open) in session.panes.iter_mut().zip(panes) {
            let tabs = open.tabs.iter().map(|tab| {
                Ok(TabState {
                    path: path_text(&tab.path)?,
                    sort: tab.sort,
                    thumbnails: tab.thumbnails,
                    size: tab.size,
                })
            });
            pane.tabs = tabs.collect::<Result<_>>()?;
            pane.active_tab = open.active.min(pane.tabs.len().saturating_sub(1));
        }
        if session == *self.session.get() {
            return Ok(());
        }
        self.session.save(session)
    }

    pub fn save_window(&mut self, window: WindowBox) -> Result<()> {
        if self.session.get().window == Some(window) {
            return Ok(());
        }
        self.session.save(Session {
            window: Some(window),
            ..self.session.get().clone()
        })
    }
}

#[cfg(test)]
#[allow(clippy::disallowed_methods)]
mod tests {
    use super::*;
    use std::fs;

    fn open(active: usize, paths: &[&str]) -> OpenTabs {
        let tabs = paths.iter().map(|p| OpenTab {
            path: PathBuf::from(p),
            ..Default::default()
        });
        OpenTabs {
            active,
            tabs: tabs.collect(),
        }
    }

    #[test]
    fn pinned_folders_stay_on_this_mac() {
        let dir = tempfile::tempdir().unwrap();
        let (mut lib, _) = Library::load(dir.path());
        lib.add_pair("Work", Path::new("/a"), Path::new("/b"), Look::default())
            .unwrap();
        for folder in ["/Volumes/Off/Trips", "/b", "/b"] {
            lib.pin(Path::new(folder)).unwrap();
        }
        let (mut lib, _) = Library::load(dir.path());
        assert_eq!(
            lib.pinned(),
            [Path::new("/Volumes/Off/Trips"), Path::new("/b")]
        );
        let portable = fs::read_to_string(dir.path().join("settings.json")).unwrap();
        assert!(!portable.contains("Trips"));
        lib.unpin(Path::new("/b")).unwrap();
        assert_eq!(lib.pinned(), [Path::new("/Volumes/Off/Trips")]);
        assert_eq!(lib.pairs().len(), 1);

        // Without a change, nothing is saved.
        let file = dir.path().join("device.json");
        fs::remove_file(&file).unwrap();
        lib.show_standard(Spot::Home, true).unwrap();
        assert!(!file.exists());
        // Removing a standard favorite twice is the same as once.
        for spot in [Spot::Pictures, Spot::Home, Spot::Pictures] {
            lib.show_standard(spot, false).unwrap();
        }
        lib.show_standard(Spot::Home, true).unwrap();
        let (lib, _) = Library::load(dir.path());
        assert_eq!(lib.removed(), [Spot::Pictures]);
    }

    #[test]
    fn a_pair_can_get_other_folders() {
        let dir = tempfile::tempdir().unwrap();
        let (mut lib, _) = Library::load(dir.path());
        lib.add_pair("Work", Path::new("/a"), Path::new("/b"), Look::default())
            .unwrap();
        let id = lib.pairs()[0].id.clone();
        lib.replace_pair(&id, Path::new("/c"), Path::new("/d"))
            .unwrap();
        let (mut lib, _) = Library::load(dir.path());
        assert_eq!(names(&lib), ["Work"]);
        assert_eq!(
            lib.pair_paths(&id).unwrap(),
            [Path::new("/c"), Path::new("/d")]
        );
        let unknown = lib.replace_pair("none", Path::new("/c"), Path::new("/d"));
        assert_eq!(unknown, Err(AppError::Changed));
    }

    #[test]
    fn an_icon_and_color_stay_with_their_pair() {
        let dir = tempfile::tempdir().unwrap();
        let look = |icon: &str, color: &str| Look {
            icon: Some(icon.into()),
            color: Some(color.into()),
        };
        let (mut lib, _) = Library::load(dir.path());
        let (a, b) = (Path::new("/a"), Path::new("/b"));
        lib.add_pair("Work", a, b, look("work", "teal")).unwrap();
        lib.add_pair("Photos", a, b, Look::default()).unwrap();
        let [work, photos] = [0, 1].map(|i| lib.pairs()[i].id.clone());
        lib.rename_pair(&work, "Projects").unwrap();
        lib.move_pair(&work, 1).unwrap();
        lib.replace_pair(&work, b, a).unwrap();
        lib.style_pair(&photos, look("camera", "red")).unwrap();
        let (mut lib, _) = Library::load(dir.path());
        assert_eq!(names(&lib), ["Photos", "Projects"]);
        assert_eq!(lib.pairs()[0].look, look("camera", "red"));
        assert_eq!(lib.pairs()[1].look, look("work", "teal"));

        // Without a choice, the pair is saved as before there were any.
        lib.style_pair(&photos, Look::default()).unwrap();
        let pair = serde_json::to_value(&lib.pairs()[0]).unwrap();
        assert_eq!(pair, serde_json::json!({ "id": photos, "name": "Photos" }));
        let unknown = lib.style_pair("none", Look::default());
        assert_eq!(unknown, Err(AppError::Changed));
    }

    #[test]
    fn an_unusable_icon_or_color_does_not_lose_the_pairs() {
        let dir = tempfile::tempdir().unwrap();
        let saved = r#"{"version":1,"pairs":[{"id":"a","name":"Old"},
            {"id":"b","name":"Newer","icon":"rocket2","color":"gold"},
            {"id":"c","name":"Bad","icon":7,"color":"red; x"},
            {"id":"d","name":"None","icon":null,"color":""}]}"#;
        fs::write(dir.path().join("settings.json"), saved).unwrap();
        let (lib, notices) = Library::load(dir.path());
        assert!(notices.is_empty(), "{notices:?}");
        assert_eq!(names(&lib), ["Old", "Newer", "Bad", "None"]);
        // The UI shows the usual icon and color for a name it doesn't know.
        assert_eq!(lib.pairs()[1].look.icon.as_deref(), Some("rocket2"));
        for i in [0, 2, 3] {
            assert_eq!(lib.pairs()[i].look, Look::default());
        }
    }

    #[test]
    fn one_value_from_a_newer_version_does_not_lose_the_rest() {
        // Every value here is known. Each check replaces one of them.
        let files = [
            (
                "settings.json",
                r#"{"version":1,"pairs":[{"id":"p","name":"Work"}],
                "prefs":{"theme":"dark","language":"cs","showHidden":true}}"#,
            ),
            (
                "device.json",
                r#"{"version":1,"mappings":{"p":{"left":"/a","right":"/b"}},"access":"skipped",
                "pinned":["/pin"],"removed":["pictures","desktop"]}"#,
            ),
            (
                "session.json",
                r#"{"version":1,"activePane":1,"panes":[{"activeTab":1,"tabs":[{"path":"/one"},
                {"path":"/two","sort":{"key":"size","descending":true,"group":"tags"}}]},{}]}"#,
            ),
        ];
        let load = |known: &str, newer: &str| {
            let dir = tempfile::tempdir().unwrap();
            let mut replaced = 0;
            for (file, text) in files {
                replaced += text.matches(known).count();
                fs::write(dir.path().join(file), text.replace(known, newer)).unwrap();
            }
            assert_eq!(replaced, 1, "{known}");
            let (lib, notices) = Library::load(dir.path());
            assert!(notices.is_empty(), "{newer}: {notices:?}");
            assert_eq!(names(&lib), ["Work"]);
            assert!(lib.prefs().show_hidden && lib.pair_paths("p").is_ok());
            assert_eq!((lib.pinned().len(), lib.session().active_pane), (1, 1));
            let left = lib.tabs(Path::new("/home"))[0].clone();
            assert_eq!((left.active, left.tabs.len()), (1, 2));
            (lib, left.tabs[1].sort)
        };

        let (lib, _) = load("\"dark\"", "\"sepia\"");
        assert_eq!(
            (lib.prefs().theme, lib.prefs().language),
            (Theme::System, Language::Cs)
        );
        let (lib, _) = load("\"cs\"", "\"de\"");
        assert_eq!(
            (lib.prefs().theme, lib.prefs().language),
            (Theme::Dark, Language::En)
        );
        let (lib, _) = load("\"skipped\"", "\"later\"");
        assert_eq!(lib.access_choice(), AccessChoice::Unset);
        let (lib, _) = load("\"pictures\"", "\"movies\"");
        assert_eq!(lib.removed(), [Spot::Desktop]);
        let sort = |key, group| Sort {
            key,
            descending: true,
            group,
        };
        let (_, found) = load("\"size\"", "\"rating\"");
        assert_eq!(found, sort(SortKey::Name, Some(SortKey::Tags)));
        let (_, found) = load("\"tags\"", "\"rating\"");
        assert_eq!(found, sort(SortKey::Size, None));
    }

    fn names(lib: &Library) -> Vec<&str> {
        lib.pairs().iter().map(|p| p.name.as_str()).collect()
    }

    #[test]
    fn pairs_survive_a_restart_and_keep_their_ids() {
        let dir = tempfile::tempdir().unwrap();
        let (mut lib, notices) = Library::load(dir.path());
        assert!(notices.is_empty());
        lib.add_pair(
            "  Work ",
            Path::new("/a"),
            Path::new("/Volumes/Off/b"),
            Look::default(),
        )
        .unwrap();
        lib.add_pair("Photos", Path::new("/c"), Path::new("/d"), Look::default())
            .unwrap();
        lib.add_pair("Backup", Path::new("/e"), Path::new("/f"), Look::default())
            .unwrap();
        let work = lib.pairs()[0].id.clone();
        assert_eq!(work.len(), 32);

        lib.rename_pair(&work, "Projects").unwrap();
        lib.move_pair(&work, 99).unwrap();
        let (mut lib, _) = Library::load(dir.path());
        assert_eq!(names(&lib), ["Photos", "Backup", "Projects"]);
        assert_eq!(lib.pairs()[2].id, work);
        // A disconnected disk doesn't remove a pair.
        assert_eq!(
            lib.pair_paths(&work),
            Ok([PathBuf::from("/a"), PathBuf::from("/Volumes/Off/b")])
        );

        lib.delete_pair(&work).unwrap();
        assert_eq!(names(&lib), ["Photos", "Backup"]);
        assert_eq!(lib.pair_paths(&work), Err(AppError::NotFound));
        assert_eq!(lib.delete_pair(&work), Err(AppError::Changed));
        assert_eq!(
            lib.add_pair(" \n ", Path::new("/a"), Path::new("/b"), Look::default()),
            Err(AppError::NameRequired)
        );
    }

    #[test]
    fn a_pair_that_cannot_be_saved_leaves_nothing_behind() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("settings.json"), r#"{"version":2}"#).unwrap();
        let (mut lib, _) = Library::load(dir.path());
        assert_eq!(
            lib.add_pair("Work", Path::new("/a"), Path::new("/b"), Look::default()),
            Err(AppError::SettingsLocked)
        );
        assert!(!dir.path().join("device.json").exists());
    }

    #[test]
    fn remembers_access_on_this_mac_without_changing_pairs() {
        let dir = tempfile::tempdir().unwrap();
        // This device file was saved before Foldr kept the access choice.
        fs::write(
            dir.path().join("device.json"),
            r#"{"version":1,"mappings":{"p":{"left":"/a","right":"/b"}}}"#,
        )
        .unwrap();
        let (mut lib, notices) = Library::load(dir.path());
        assert_eq!(
            (notices.len(), lib.access_choice()),
            (0, AccessChoice::Unset)
        );
        lib.save_access(AccessChoice::Skipped).unwrap();
        lib.note_access(Access::Off).unwrap();
        assert_eq!(lib.access_choice(), AccessChoice::Skipped);
        lib.note_access(Access::On).unwrap();
        lib.note_access(Access::Off).unwrap();

        let (lib, _) = Library::load(dir.path());
        assert_eq!(lib.access_choice(), AccessChoice::WasOn);
        assert!(lib.pair_paths("p").is_ok());
        assert!(
            !dir.path().join("settings.json").exists(),
            "the access choice must not be portable"
        );
    }

    #[test]
    fn portable_settings_contain_no_paths() {
        let dir = tempfile::tempdir().unwrap();
        let (mut lib, _) = Library::load(dir.path());
        lib.add_pair(
            "Work",
            Path::new("/private-left"),
            Path::new("/private-right"),
            Look::default(),
        )
        .unwrap();
        lib.save_view(
            1,
            60.0,
            [
                open(0, &["/private-open", "/private-tab"]),
                open(0, &["/x"]),
            ],
        )
        .unwrap();
        let settings = fs::read_to_string(dir.path().join("settings.json")).unwrap();
        assert!(!settings.contains("private"), "{settings}");
        assert!(fs::read_to_string(dir.path().join("device.json"))
            .unwrap()
            .contains("/private-left"));
    }

    #[test]
    fn unsafe_saved_folders_are_ignored() {
        let dir = tempfile::tempdir().unwrap();
        let device = r#"{"version":1,"mappings":{"p":{"left":"../x","right":"/ok"}}}"#;
        fs::write(dir.path().join("device.json"), device).unwrap();
        let session = r#"{"version":1,"split":1e999,"panes":[{"activeTab":7,"tabs":[{"path":"/kept"}]},{"activeTab":2,"tabs":[{"path":"bad"},{"path":"/a"},{"path":"/b"}]}]}"#;
        fs::write(
            dir.path().join("session.json"),
            session.replace("1e999", "999"),
        )
        .unwrap();
        let (lib, notices) = Library::load(dir.path());
        assert!(notices.is_empty(), "{notices:?}");
        assert_eq!(lib.pair_paths("p"), Err(AppError::InvalidPath));
        // The same tab stays active when one before it is left out.
        assert_eq!(
            lib.tabs(Path::new("/home")),
            [open(0, &["/kept"]), open(1, &["/a", "/b"])]
        );
        fs::write(
            dir.path().join("session.json"),
            r#"{"version":1,"panes":[{"tabs":[{"path":"bad"}]},{}]}"#,
        )
        .unwrap();
        let (empty, _) = Library::load(dir.path());
        assert_eq!(
            empty.tabs(Path::new("/home")),
            [open(0, &["/home"]), open(0, &["/home"])]
        );
        assert_eq!(clean_split(lib.session().split), 75.0);
        assert_eq!(clean_split(f64::NAN), 50.0);
    }

    #[test]
    fn tabs_and_the_window_survive_a_restart() {
        let dir = tempfile::tempdir().unwrap();
        let (mut lib, _) = Library::load(dir.path());
        let window = WindowBox {
            x: 10.0,
            y: 20.0,
            width: 900.0,
            height: 600.0,
        };
        lib.save_window(window).unwrap();
        let mut left = open(1, &["/one", "/two", "/one"]);
        left.tabs[1].thumbnails = true;
        left.tabs[1].size = 176.into();
        left.tabs[1].sort = Sort {
            group: Some(SortKey::Tags),
            key: SortKey::Size,
            descending: true,
        };
        let right = open(0, &["/right"]);
        lib.save_view(1, 40.0, [left.clone(), right.clone()])
            .unwrap();

        let (mut lib, _) = Library::load(dir.path());
        assert_eq!(lib.tabs(Path::new("/home")), [left, right.clone()]);
        assert_eq!(
            (lib.session().window, lib.session().active_pane),
            (Some(window), 1)
        );
        // Closed tabs don't come back, and a wrong position can't be saved.
        lib.save_view(0, 40.0, [open(9, &["/one", "/two"]), right])
            .unwrap();
        assert_eq!(lib.tabs(Path::new("/home"))[0], open(1, &["/one", "/two"]));
    }

    #[test]
    fn preferences_do_not_change_pairs() {
        let dir = tempfile::tempdir().unwrap();
        let (mut lib, _) = Library::load(dir.path());
        assert_eq!(lib.prefs().language, Language::En);
        lib.add_pair("Work", Path::new("/a"), Path::new("/b"), Look::default())
            .unwrap();
        let prefs = Prefs {
            theme: Theme::Dark,
            language: Language::Cs,
            show_hidden: true,
            sidebar_folded: true,
        };
        lib.save_prefs(prefs.clone()).unwrap();
        let (lib, _) = Library::load(dir.path());
        assert_eq!((lib.prefs(), names(&lib)), (&prefs, vec!["Work"]));
    }

    #[test]
    fn sorting_saves_only_a_possible_grouping() {
        let read = |text| serde_json::from_str::<Sort>(text).unwrap();
        let plain = read(r#"{"key":"size","descending":true}"#);
        assert_eq!((plain.key, plain.group), (SortKey::Size, None));
        // An earlier version can still read a tab that isn't grouped.
        assert!(!serde_json::to_string(&plain).unwrap().contains("group"));
        assert_eq!(read(r#"{"group":"tags"}"#).group, Some(SortKey::Tags));
        assert_eq!(read(r#"{"group":"name"}"#).group, None);
        assert_eq!(read(r#"{"group":null}"#).group, None);
    }

    #[test]
    fn thumbnails_have_only_the_sizes_of_the_slider() {
        let sizes = [0, 64, 71, 72, 112, 224, u32::MAX].map(|n| ThumbnailSize::from(n).0);
        assert_eq!(sizes, [64, 64, 64, 80, 112, 224, 224]);
        let read = serde_json::from_str::<ThumbnailSize>("1000").unwrap();
        assert_eq!(serde_json::to_string(&read).unwrap(), "224");
    }

    #[test]
    fn tabs_from_earlier_versions_show_the_list() {
        let old = r#"{"path":"/a","sort":{"key":"name","descending":false}}"#;
        let tab: TabState = serde_json::from_str(old).unwrap();
        assert!(!tab.thumbnails);
        assert_eq!(tab.size, 112.into());
        assert_eq!(serde_json::to_string(&tab).unwrap(), old);
    }
}
