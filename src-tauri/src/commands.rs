//! Everything the UI can ask Rust to do. Changes to the user's files happen only in `file_ops`.
use crate::{
    access::{self, Access, AccessChoice, Intro},
    browse::{self, Entry, Found, Kind, Place, Places, Spot},
    copying::{pasted_items, Answer, Copying, Event, Item, Leftover, Report},
    error::{explain, AppError, Result},
    file_ops,
    library::{
        clean_split, Language, Library, Look, OpenTab, OpenTabs, Pair, Prefs, Sort, SortKey, Theme,
        ThumbnailSize, WindowBox,
    },
    path_text::{path_text, PathFormat},
    platform::{self, Chosen, MenuItem},
    registry::{Identity, Registry},
    settings_window,
    store::Notice,
    watch::FolderWatch,
};
use serde::{Deserialize, Serialize};
use std::{
    path::{Path, PathBuf},
    sync::{mpsc, Arc, Mutex, MutexGuard, OnceLock},
    time::Duration,
};
use tauri::{
    ipc::{Channel, Response},
    AppHandle, Manager, Runtime, State, WebviewWindow,
};

/// Large folders are sent to the UI in parts of this size.
const BATCH: usize = 1000;

pub struct Foldr {
    home: PathBuf,
    registry: Registry,
    library: Mutex<Library>,
    /// Problems found while loading the settings, for the UI to explain.
    notices: Vec<Notice>,
    /// The window's latest position. It's saved when the app closes.
    window: Mutex<Option<WindowBox>>,
    /// One watch for each pane.
    watches: Mutex<[Option<FolderWatch>; 2]>,
    /// Tells the sidebar about disks.
    disk_watch: Mutex<Option<FolderWatch>>,
    /// The last choices from the settings window. They apply until Foldr quits, even if they can't be saved.
    chosen: Mutex<Option<Choices>>,
    /// Tells the main window about settings that the settings window changes.
    prefs_watch: Mutex<Option<Channel<Choices>>>,
    /// Runs after the language changes.
    language_changed: OnceLock<Box<dyn Fn(Language) + Send + Sync>>,
    copying: Copying,
    /// The file and app chosen in the last menu, until the UI asks to open it.
    open_with: Mutex<Option<OpenWith>>,
    /// What earlier copies left behind, until the user decides what to do with it.
    leftovers: Mutex<Vec<Leftover>>,
}
pub type Shared = Arc<Foldr>;

struct OpenWith {
    file: PathBuf,
    identity: Identity,
    /// Nothing if the user wants to choose another app.
    app: Option<PathBuf>,
}

impl Foldr {
    pub fn new(home: PathBuf, data: &Path) -> Self {
        let (library, mut notices) = Library::load(data);
        let (copying, notice) = Copying::new(data);
        notices.extend(notice);
        Self {
            home,
            registry: Registry::default(),
            window: Mutex::new(library.session().window),
            library: Mutex::new(library),
            notices,
            watches: Mutex::default(),
            disk_watch: Mutex::default(),
            chosen: Mutex::default(),
            prefs_watch: Mutex::default(),
            language_changed: OnceLock::new(),
            copying,
            open_with: Mutex::default(),
            leftovers: Mutex::default(),
        }
    }

    fn library(&self) -> MutexGuard<'_, Library> {
        self.library.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// What the user chose last, even if it couldn't be saved. Use this instead of the saved settings.
    fn choices(&self) -> Choices {
        let chosen = *self.chosen.lock().unwrap_or_else(|e| e.into_inner());
        chosen.unwrap_or_else(|| self.library().prefs().into())
    }

    pub fn language(&self) -> Language {
        self.choices().language
    }

    /// Save the latest choices, including any that couldn't be saved before.
    fn store_prefs(&self, folded: Option<bool>) -> Result<()> {
        let mut library = self.library();
        // Read after locking the library, so an older choice is never saved over a newer one.
        let chosen = *self.chosen.lock().unwrap_or_else(|e| e.into_inner());
        let mut prefs = library.prefs().clone();
        if let Some(chosen) = chosen {
            prefs.theme = chosen.theme;
            prefs.language = chosen.language;
            prefs.show_hidden = chosen.show_hidden;
        }
        if let Some(folded) = folded {
            prefs.sidebar_folded = folded;
        }
        library.save_prefs(prefs)
    }

    /// Only the first call counts.
    pub fn on_language(&self, run: impl Fn(Language) + Send + Sync + 'static) {
        let _ = self.language_changed.set(Box::new(run));
    }

    pub fn saved_window(&self) -> Option<WindowBox> {
        self.library().session().window
    }

    pub fn note_window(&self, window: WindowBox) {
        *self.window.lock().unwrap_or_else(|e| e.into_inner()) = Some(window);
    }

    /// Save the window position when the app closes. A failure must not stop the app from closing.
    pub fn save_window(&self) {
        let current = *self.window.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(window) = current {
            let _ = self.library().save_window(window);
        }
    }

    /// Give an unfinished copy a moment to clean up before the app closes.
    pub fn stop_copying(&self) {
        self.copying.stop(Duration::from_secs(5));
    }

    fn places(&self) -> Places {
        let (pinned, removed) = {
            let library = self.library();
            (library.pinned(), library.removed().to_vec())
        };
        let volumes = platform::mounted_volumes();
        browse::places(&self.registry, &volumes, &self.home, &pinned, &removed)
    }

    /// Which standard favorite this folder is, if it's one.
    fn standard(&self, folder: &Path) -> Option<Spot> {
        let mut all = browse::standard_folders(&self.home).into_iter();
        all.find(|(path, _)| path == folder).map(|(_, spot)| spot)
    }

    fn describe(&self, path: &Path) -> Place {
        browse::describe(&self.registry, &platform::mounted_volumes(), path)
    }
}

/// Run slow file work away from the UI thread.
async fn background<T: Send + 'static>(
    work: impl FnOnce() -> Result<T> + Send + 'static,
) -> Result<T> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|_| AppError::Internal("task".into()))?
}

/// Ask macOS to open something from the main thread. Returns an error if macOS refuses.
fn on_main<R: Runtime>(
    app: &AppHandle<R>,
    open: impl FnOnce() -> bool + Send + 'static,
) -> Result<()> {
    match from_main(app, open) {
        Some(true) => Ok(()),
        _ => Err(AppError::OpenFailed),
    }
}

/// Run something on the main thread and wait for the result.
fn from_main<R: Runtime, T: Send + 'static>(
    app: &AppHandle<R>,
    work: impl FnOnce() -> T + Send + 'static,
) -> Option<T> {
    let (tx, rx) = mpsc::channel();
    app.run_on_main_thread(move || {
        let _ = tx.send(work());
    })
    .ok()?;
    rx.recv().ok()
}

fn pane(slot: u8) -> Result<usize> {
    if slot < 2 {
        Ok(slot.into())
    } else {
        Err(AppError::Internal("pane".into()))
    }
}

#[derive(Serialize)]
pub struct TabStart {
    place: Place,
    sort: Sort,
    thumbnails: bool,
    size: ThumbnailSize,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PaneStart {
    active_tab: usize,
    tabs: Vec<TabStart>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Start {
    pairs: Vec<Pair>,
    prefs: Prefs,
    active_pane: u8,
    split: f64,
    panes: [PaneStart; 2],
    notices: Vec<Notice>,
    access_intro: Option<Intro>,
    /// Folders where earlier copies left something behind, only for display.
    unfinished: Vec<String>,
    /// Folders where an original is still in a hidden folder after a move, only for display.
    originals: Vec<String>,
}

/// Everything the UI needs to show the last session. A folder may be missing, and its pane explains why.
#[tauri::command]
pub async fn start(foldr: State<'_, Shared>) -> Result<Start> {
    let foldr = foldr.inner().clone();
    background(move || {
        // This must run before Foldr opens any folders, so this screen appears before macOS's folder prompts.
        let access = access::check(&foldr.home);
        let access_intro = access::intro(access, foldr.library().access_choice());
        // If this can't be saved, Foldr still works. The screen just may not know that access was on before.
        let _ = foldr.library().note_access(access);
        let (pairs, prefs, active_pane, split, tabs) = {
            let lib = foldr.library();
            let s = lib.session();
            (
                lib.pairs().to_vec(),
                lib.prefs().clone(),
                s.active_pane.min(1),
                clean_split(s.split),
                lib.tabs(&foldr.home),
            )
        };
        let volumes = platform::mounted_volumes();
        let panes = tabs.map(|open| PaneStart {
            active_tab: open.active,
            tabs: open
                .tabs
                .into_iter()
                .map(|tab| TabStart {
                    place: browse::describe(&foldr.registry, &volumes, &tab.path),
                    sort: tab.sort,
                    thumbnails: tab.thumbnails,
                    size: tab.size,
                })
                .collect(),
        });
        let leftovers = foldr.copying.leftovers();
        let folders = |original| {
            let found = leftovers.iter().filter(|l| l.original == original);
            let folders = found.filter_map(|l| Some(l.path.parent()?.display().to_string()));
            let mut folders: Vec<_> = folders.collect();
            folders.sort();
            folders.dedup();
            folders
        };
        let (unfinished, originals) = (folders(false), folders(true));
        *foldr.leftovers.lock().unwrap_or_else(|e| e.into_inner()) = leftovers;
        Ok(Start {
            unfinished,
            originals,
            pairs,
            prefs,
            active_pane,
            split,
            panes,
            notices: foldr.notices.clone(),
            access_intro,
        })
    })
    .await
}

#[derive(Serialize)]
pub struct Batch {
    entries: Vec<Entry>,
    done: bool,
}

/// Send a list in parts. An empty list is still sent once, so the UI knows it's done.
fn send_batches(entries: Vec<Entry>, mut send: impl FnMut(Batch) -> Result<()>) -> Result<()> {
    let mut rest = entries.into_iter().peekable();
    loop {
        let entries = rest.by_ref().take(BATCH).collect();
        let done = rest.peek().is_none();
        send(Batch { entries, done })?;
        if done {
            return Ok(());
        }
    }
}

#[tauri::command]
pub async fn list_folder(
    slot: u8,
    place: u64,
    request: u64,
    sort: SortKey,
    group: Option<SortKey>,
    on_batch: Channel<Batch>,
    foldr: State<'_, Shared>,
) -> Result<()> {
    pane(slot)?;
    let foldr = foldr.inner().clone();
    background(move || {
        let path = foldr.registry.place_path(place)?;
        let found = browse::read_folder(&path, sort, group)?;
        let entries = browse::register(&foldr.registry, slot, request, found);
        send_batches(entries, |batch| {
            on_batch
                .send(batch)
                .map_err(|_| AppError::Internal("send".into()))
        })
    })
    .await
}

#[derive(Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Opened {
    Folder { place: Place },
    File,
}

/// Go into a folder, or open a file in its default app.
#[tauri::command]
pub async fn open_entry<R: Runtime>(
    entry: u64,
    app: AppHandle<R>,
    foldr: State<'_, Shared>,
) -> Result<Opened> {
    let foldr = foldr.inner().clone();
    background(move || {
        let path = foldr.registry.entry_path(entry)?;
        let meta = std::fs::metadata(&path).map_err(|e| explain(&path, e.into()))?;
        if meta.is_dir() && browse::find(&path)?.kind != Kind::Package {
            let real = browse::existing_folder(&path)?;
            return Ok(Opened::Folder {
                place: foldr.describe(&real),
            });
        }
        on_main(&app, move || platform::open_file(&path)).map(|()| Opened::File)
    })
    .await
}

/// The icon of a listed app, or the preview of a listed file, as pixels. `size` is the width of
/// a thumbnail in points. Without it, the picture is for the list.
#[tauri::command]
pub async fn picture(entry: u64, size: Option<u32>, foldr: State<'_, Shared>) -> Result<Response> {
    let foldr = foldr.inner().clone();
    let size = platform::PictureSize::new(size);
    background(move || {
        // This checks the item again, so a file that has moved to the cloud isn't read.
        let found = browse::find(&foldr.registry.entry_path(entry)?)?;
        let picture = if found.icon.is_some() {
            platform::app_icon(found.real(), size)
        } else if found.preview.is_some() {
            let file = std::fs::canonicalize(&found.path)?;
            platform::preview(&file, size).map_err(|_| AppError::Internal("preview".into()))?
        } else {
            None
        };
        let bytes = picture.map(platform::Picture::into_bytes);
        bytes.map(Response::new).ok_or(AppError::NotFound)
    })
    .await
}

#[tauri::command]
pub async fn create_folder(place: u64, name: String, foldr: State<'_, Shared>) -> Result<()> {
    let foldr = foldr.inner().clone();
    background(move || file_ops::create_folder(&foldr.registry.place_path(place)?, &name)).await
}

#[tauri::command]
pub async fn rename_entry(entry: u64, name: String, foldr: State<'_, Shared>) -> Result<()> {
    let foldr = foldr.inner().clone();
    background(move || file_ops::rename(&foldr.registry.entry_path(entry)?, &name)).await
}

#[derive(Debug, Serialize)]
pub struct NotTrashed {
    entry: u64,
    error: AppError,
}

/// Move items to the Trash one by one. Returns the ones that weren't moved, and why.
#[tauri::command]
pub async fn trash_entries(entries: Vec<u64>, foldr: State<'_, Shared>) -> Result<Vec<NotTrashed>> {
    let foldr = foldr.inner().clone();
    background(move || {
        // Get all the paths first. The pane can be read again meanwhile, which replaces its IDs.
        let items: Vec<_> = entries
            .into_iter()
            .map(|id| (id, foldr.registry.entry(id)))
            .collect();
        let failed = items.into_iter().filter_map(|(entry, item)| {
            let result = item.and_then(|(path, identity)| file_ops::trash(&path, identity));
            result.err().map(|error| NotTrashed { entry, error })
        });
        Ok(failed.collect())
    })
    .await
}

/// A folder the user can open in Foldr. An app is a folder too, but nothing may be put inside it.
fn listed_folder(path: &Path) -> Result<PathBuf> {
    let folder = browse::existing_folder(path)?;
    if platform::is_package(path) || platform::is_package(&folder) {
        return Err(AppError::NotFolder);
    }
    Ok(folder)
}

/// Copy or move items into a folder one by one. This finishes when all of them are done. The folder is
/// `place`, or `inside`, which is a folder listed in a pane.
#[tauri::command]
pub async fn copy_entries(
    entries: Vec<u64>,
    place: u64,
    inside: Option<u64>,
    moving: bool,
    on_event: Channel<Event>,
    foldr: State<'_, Shared>,
) -> Result<Report> {
    let foldr = foldr.inner().clone();
    background(move || {
        let folder = match inside {
            None => foldr.registry.place_path(place)?,
            Some(id) => listed_folder(&foldr.registry.entry_path(id)?)?,
        };
        let items = listed_items(&foldr, entries)?;
        foldr
            .copying
            .run(&items, &folder, moving, &|event| drop(on_event.send(event)))
    })
    .await
}

/// Get all the paths first. The pane can be read again meanwhile, which replaces its IDs.
fn listed_items(foldr: &Foldr, entries: Vec<u64>) -> Result<Vec<Item>> {
    let item = |id| {
        let (path, identity) = foldr.registry.entry(id)?;
        Ok(Item { path, identity })
    };
    entries.into_iter().map(item).collect()
}

/// Copy items beside themselves, under free names.
#[tauri::command]
pub async fn duplicate_entries(
    entries: Vec<u64>,
    on_event: Channel<Event>,
    foldr: State<'_, Shared>,
) -> Result<Report> {
    let foldr = foldr.inner().clone();
    background(move || {
        let items = listed_items(&foldr, entries)?;
        let tell = |event| drop(on_event.send(event));
        foldr.copying.duplicate(&items, &tell)
    })
    .await
}

/// Make one zip archive of items, beside them. `name` is for an archive of several items.
#[tauri::command]
pub async fn compress_entries(
    entries: Vec<u64>,
    name: String,
    on_event: Channel<Event>,
    foldr: State<'_, Shared>,
) -> Result<Report> {
    let foldr = foldr.inner().clone();
    background(move || {
        let items = listed_items(&foldr, entries)?;
        let tell = |event| drop(on_event.send(event));
        foldr.copying.compress(&items, &name, &tell)
    })
    .await
}

/// Extract a zip archive beside it.
#[tauri::command]
pub async fn extract_entry(
    entry: u64,
    on_event: Channel<Event>,
    foldr: State<'_, Shared>,
) -> Result<Report> {
    let foldr = foldr.inner().clone();
    background(move || {
        let (path, identity) = foldr.registry.entry(entry)?;
        let tell = |event| drop(on_event.send(event));
        foldr.copying.extract(&Item { path, identity }, &tell)
    })
    .await
}

/// Select items in Finder.
#[tauri::command]
pub async fn show_entries<R: Runtime>(
    entries: Vec<u64>,
    app: AppHandle<R>,
    foldr: State<'_, Shared>,
) -> Result<()> {
    let foldr = foldr.inner().clone();
    background(move || {
        let path = |id| foldr.registry.entry_path(id);
        let paths = entries.into_iter().map(path).collect::<Result<Vec<_>>>()?;
        on_main(&app, move || platform::show_in_finder(&paths))
    })
    .await
}

/// Select a folder or disk in Finder.
#[tauri::command]
pub async fn show_place<R: Runtime>(
    place: u64,
    app: AppHandle<R>,
    foldr: State<'_, Shared>,
) -> Result<()> {
    let foldr = foldr.inner().clone();
    background(move || {
        let path = browse::existing_folder(&foldr.registry.place_path(place)?)?;
        on_main(&app, move || platform::show_in_finder(&[path]))
    })
    .await
}

/// Far more than any of Foldr's menus needs.
const MENU_ITEMS: usize = 50;
const MENU_TEXT: usize = 400;

/// Show a native menu and wait for the user. Returns the number of the chosen item, counted across all
/// groups and plain submenus. After an app is chosen, `open_with` opens the file in it.
#[tauri::command]
pub async fn show_menu<R: Runtime>(
    mut groups: Vec<Vec<MenuItem>>,
    x: f64,
    y: f64,
    window: WebviewWindow<R>,
    foldr: State<'_, Shared>,
) -> Result<Option<usize>> {
    let items = groups.iter().flatten();
    let fits = items.clone().all(|i| {
        let apps = i.open_with.iter();
        let mut texts = apps
            .flat_map(|o| [&o.default_text, &o.other_text])
            .chain([&i.text])
            .chain(i.submenu.iter().map(|s| &s.text));
        texts.all(|t| t.chars().count() <= MENU_TEXT)
    });
    let count: usize = items.map(|i| 1 + i.submenu.len()).sum();
    if count == 0 || count > MENU_ITEMS || !fits || !x.is_finite() || !y.is_finite() {
        return Err(AppError::Internal("menu".into()));
    }
    let foldr = foldr.inner().clone();
    background(move || {
        let theme = foldr.choices().theme;
        *foldr.open_with() = None;
        // Finding apps can take a moment, so don't do it on the main thread. Only one item can have them.
        let mut file = None;
        for item in groups.iter_mut().flatten() {
            let Some(open_with) = &item.open_with else {
                continue;
            };
            match foldr.registry.entry(open_with.entry) {
                Ok(found) if file.is_none() => file = Some(found),
                _ => (item.enabled, item.open_with) = (false, None),
            }
        }
        let apps = file.as_ref().map(|(path, _)| platform::apps_for(path));
        let apps = apps.unwrap_or_default();
        let app = window.app_handle().clone();
        let show = move || {
            let has_files = platform::clipboard_has_files();
            for item in groups.iter_mut().flatten() {
                item.enabled &= has_files || !item.needs_files;
            }
            platform::show_menu(&window, &groups, &apps, (x, y), theme)
        };
        let (item, app) = match from_main(&app, show).ok_or(AppError::OpenFailed)? {
            None => return Ok(None),
            Some(Chosen::Item(item)) => return Ok(Some(item)),
            Some(Chosen::App(item, app)) => (item, Some(app)),
            Some(Chosen::OtherApp(item)) => (item, None),
        };
        *foldr.open_with() = file.map(|(file, identity)| OpenWith {
            file,
            identity,
            app,
        });
        Ok(Some(item))
    })
    .await
}

/// Open the file in the app that was chosen in the last menu, or let the user choose any app. The UI
/// never sees where the app is.
#[tauri::command]
pub async fn open_with<R: Runtime>(
    message: String,
    app: AppHandle<R>,
    foldr: State<'_, Shared>,
) -> Result<()> {
    let foldr = foldr.inner().clone();
    background(move || {
        let chosen = foldr.open_with().take().ok_or(AppError::Changed)?;
        let theme = foldr.choices().theme;
        let program = match chosen.app {
            Some(program) => program,
            None => {
                let message: String = message.chars().take(MENU_TEXT).collect();
                let choose = move || platform::choose_app(&message, theme);
                match from_main(&app, choose).ok_or(AppError::OpenFailed)? {
                    Some(program) => program,
                    None => return Ok(()),
                }
            }
        };
        chosen.identity.check(&chosen.file)?;
        if platform::open_in_app(&chosen.file, &program) {
            Ok(())
        } else {
            Err(AppError::OpenFailed)
        }
    })
    .await
}

/// Show the macOS share menu for these items at a point in the window.
#[tauri::command]
pub async fn share_entries<R: Runtime>(
    entries: Vec<u64>,
    x: f64,
    y: f64,
    window: WebviewWindow<R>,
    foldr: State<'_, Shared>,
) -> Result<()> {
    if entries.is_empty() || !x.is_finite() || !y.is_finite() {
        return Err(AppError::Internal("share".into()));
    }
    let foldr = foldr.inner().clone();
    background(move || {
        let path = |id| foldr.registry.entry_path(id);
        let paths = entries.into_iter().map(path).collect::<Result<Vec<_>>>()?;
        let app = window.app_handle().clone();
        on_main(&app, move || platform::share(&window, &paths, (x, y)))
    })
    .await
}

/// What the info panel can't know from the list.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Info {
    kind: Kind,
    /// What macOS calls this kind of file.
    type_name: Option<String>,
    size: Option<u64>,
    modified: Option<i64>,
    /// How many items a folder shows. Nothing if Foldr can't read it.
    items: Option<usize>,
}

impl Foldr {
    fn open_with(&self) -> MutexGuard<'_, Option<OpenWith>> {
        self.open_with.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn info(&self, path: &Path) -> Result<Info> {
        let found = browse::find(path)?;
        let hidden = self.choices().show_hidden;
        let count = |all: Vec<Found>| all.iter().filter(|f| hidden || !f.hidden).count();
        let items = match found.kind {
            Kind::Folder => browse::read_folder(path, SortKey::Name, None)
                .ok()
                .map(count),
            _ => None,
        };
        Ok(Info {
            kind: found.kind,
            type_name: platform::type_name(found.real()),
            size: found.size,
            modified: found.modified,
            items,
        })
    }
}

#[tauri::command]
pub async fn entry_info(entry: u64, foldr: State<'_, Shared>) -> Result<Info> {
    let foldr = foldr.inner().clone();
    background(move || foldr.info(&foldr.registry.entry_path(entry)?)).await
}

/// The same for the open folder.
#[tauri::command]
pub async fn place_info(place: u64, foldr: State<'_, Shared>) -> Result<Info> {
    let foldr = foldr.inner().clone();
    background(move || foldr.info(&foldr.registry.place_path(place)?)).await
}

/// Put items on the clipboard, so they can be pasted in Foldr or Finder.
#[tauri::command]
pub async fn copy_to_clipboard<R: Runtime>(
    entries: Vec<u64>,
    app: AppHandle<R>,
    foldr: State<'_, Shared>,
) -> Result<()> {
    let foldr = foldr.inner().clone();
    background(move || {
        let path = |id| foldr.registry.entry_path(id);
        let paths = entries.into_iter().map(path).collect::<Result<Vec<_>>>()?;
        match from_main(&app, move || platform::copy_files(&paths)) {
            Some(true) => Ok(()),
            _ => Err(AppError::ClipboardFailed),
        }
    })
    .await
}

/// Put the paths of items on the clipboard as text. Without items, it's the path of the open folder.
#[tauri::command]
pub async fn copy_path<R: Runtime>(
    entries: Vec<u64>,
    place: u64,
    format: PathFormat,
    app: AppHandle<R>,
    foldr: State<'_, Shared>,
) -> Result<()> {
    let foldr = foldr.inner().clone();
    background(move || {
        let path = |id| foldr.registry.entry_path(id);
        let paths = if entries.is_empty() {
            vec![foldr.registry.place_path(place)?]
        } else {
            entries.into_iter().map(path).collect::<Result<Vec<_>>>()?
        };
        let text = path_text(&paths, format)?;
        match from_main(&app, move || platform::copy_text(&text)) {
            Some(true) => Ok(()),
            _ => Err(AppError::ClipboardFailed),
        }
    })
    .await
}

/// Copy or move the files on the clipboard into a folder. The UI never sees their paths, and Foldr
/// reads the clipboard only here, when the user pastes.
#[tauri::command]
pub async fn paste_entries<R: Runtime>(
    place: u64,
    moving: bool,
    on_event: Channel<Event>,
    app: AppHandle<R>,
    foldr: State<'_, Shared>,
) -> Result<Report> {
    let foldr = foldr.inner().clone();
    background(move || {
        let folder = foldr.registry.place_path(place)?;
        let paths = from_main(&app, platform::clipboard_files).ok_or(AppError::ClipboardFailed)?;
        foldr
            .copying
            .run(&pasted_items(paths)?, &folder, moving, &|event| {
                drop(on_event.send(event))
            })
    })
    .await
}

/// Decide what to do with items whose names are taken.
#[tauri::command]
pub fn answer_copy(answer: Answer, foldr: State<'_, Shared>) {
    foldr.copying.answer(answer);
}

#[tauri::command]
pub fn cancel_copy(foldr: State<'_, Shared>) {
    foldr.copying.cancel();
}

/// Move what earlier copies and moves left behind to the Trash, or keep it and don't mention it again.
#[tauri::command]
pub async fn clear_unfinished(trash: bool, foldr: State<'_, Shared>) -> Result<()> {
    let foldr = foldr.inner().clone();
    background(move || {
        let mut leftovers = foldr.leftovers.lock().unwrap_or_else(|e| e.into_inner());
        if trash {
            // Keep the ones that fail, so the user can try again.
            let mut failed = None;
            leftovers.retain(|left| {
                let result = file_ops::trash(&left.path, left.identity);
                let keep = result.is_err();
                failed = failed.take().or(result.err());
                keep
            });
            if let Some(error) = failed {
                return Err(error);
            }
            // The saved records go when Foldr next opens and finds nothing there.
            return Ok(());
        }
        foldr.copying.forget(&leftovers);
        leftovers.clear();
        Ok(())
    })
    .await
}

/// Check a path typed by the user. `~` is the home folder, which is where the UI starts.
#[tauri::command]
pub async fn go_to_path(text: String, foldr: State<'_, Shared>) -> Result<Place> {
    let foldr = foldr.inner().clone();
    background(move || Ok(foldr.describe(&browse::typed_path(&text, &foldr.home)?))).await
}

#[tauri::command]
pub async fn list_volumes(foldr: State<'_, Shared>) -> Result<Vec<Place>> {
    let foldr = foldr.inner().clone();
    background(move || {
        let volumes = platform::mounted_volumes();
        Ok(volumes
            .iter()
            .map(|v| browse::describe(&foldr.registry, &volumes, v))
            .collect())
    })
    .await
}

/// The sidebar's favorites and locations.
#[tauri::command]
pub async fn list_places(foldr: State<'_, Shared>) -> Result<Places> {
    let foldr = foldr.inner().clone();
    background(move || Ok(foldr.places())).await
}

/// Add a folder to the sidebar's favorites.
#[tauri::command]
pub async fn pin_folder(place: u64, foldr: State<'_, Shared>) -> Result<Places> {
    let foldr = foldr.inner().clone();
    background(move || {
        let path = foldr.registry.place_path(place)?;
        browse::existing_folder(&path)?;
        if let Some(spot) = foldr.standard(&path) {
            foldr.library().show_standard(spot, true)?;
        }
        let shown = foldr.places();
        let mut shown = shown.favorites.iter().chain(&shown.locations);
        if !shown.any(|s| s.place.id == place) {
            foldr.library().pin(&path)?;
        }
        Ok(foldr.places())
    })
    .await
}

/// Take a favorite out of the sidebar. The folder itself doesn't change.
#[tauri::command]
pub async fn unpin_folder(place: u64, foldr: State<'_, Shared>) -> Result<Places> {
    let foldr = foldr.inner().clone();
    background(move || {
        let path = foldr.registry.place_path(place)?;
        match foldr.standard(&path) {
            Some(spot) => foldr.library().show_standard(spot, false)?,
            None => foldr.library().unpin(&path)?,
        }
        Ok(foldr.places())
    })
    .await
}

#[derive(Serialize)]
pub struct Ejected {
    /// Every disk that's gone. One device can have several.
    disks: Vec<Place>,
    /// Where the tabs on those disks should go.
    home: Place,
}

/// Eject a disk that the sidebar shows with an eject button, but never during a copy.
#[tauri::command]
pub async fn eject_disk(place: u64, foldr: State<'_, Shared>) -> Result<Ejected> {
    let foldr = foldr.inner().clone();
    background(move || {
        let disk = foldr.registry.place_path(place)?;
        let before = platform::mounted_volumes();
        if !before.contains(&disk) {
            return Err(AppError::Changed);
        }
        if !platform::is_ejectable(&disk) {
            return Err(AppError::EjectFailed);
        }
        // Get the names while the disks are still connected.
        let mut disks: Vec<_> = before
            .iter()
            .map(|v| (v, browse::describe(&foldr.registry, &before, v)))
            .collect();
        let ejected = foldr.copying.while_idle(|| platform::eject(&disk))?;
        let after = platform::mounted_volumes();
        if !ejected || after.contains(&disk) {
            return Err(AppError::EjectFailed);
        }
        disks.retain(|(path, _)| !after.contains(path));
        Ok(Ejected {
            disks: disks.into_iter().map(|(_, place)| place).collect(),
            home: foldr.describe(&foldr.home),
        })
    })
    .await
}

/// Tell the sidebar when a disk connects or disconnects. This replaces the earlier watch.
#[tauri::command]
pub async fn watch_disks(on_change: Channel<()>, foldr: State<'_, Shared>) -> Result<()> {
    let foldr = foldr.inner().clone();
    background(move || {
        let mut watch = foldr.disk_watch.lock().unwrap_or_else(|e| e.into_inner());
        *watch = Some(FolderWatch::disks(move || drop(on_change.send(())))?);
        Ok(())
    })
    .await
}

/// Watch one pane's folder. This replaces the pane's earlier watch.
#[tauri::command]
pub async fn watch_folder(
    slot: u8,
    place: u64,
    on_change: Channel<()>,
    foldr: State<'_, Shared>,
) -> Result<()> {
    let pane = pane(slot)?;
    let foldr = foldr.inner().clone();
    background(move || {
        let path = foldr.registry.place_path(place)?;
        let mut watches = foldr.watches.lock().unwrap_or_else(|e| e.into_inner());
        watches[pane] = None;
        watches[pane] = Some(FolderWatch::new(&path, move || drop(on_change.send(())))?);
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn open_pair(id: String, foldr: State<'_, Shared>) -> Result<[Place; 2]> {
    let foldr = foldr.inner().clone();
    background(move || {
        let paths = foldr.library().pair_paths(&id)?;
        // Return the folders even if they're missing, so each pane can explain the problem.
        Ok(paths.map(|p| foldr.describe(&p)))
    })
    .await
}

#[tauri::command]
pub async fn save_pair(
    name: String,
    left: u64,
    right: u64,
    look: Look,
    foldr: State<'_, Shared>,
) -> Result<Vec<Pair>> {
    let foldr = foldr.inner().clone();
    background(move || {
        let (left, right) = (
            foldr.registry.place_path(left)?,
            foldr.registry.place_path(right)?,
        );
        let mut lib = foldr.library();
        lib.add_pair(&name, &left, &right, look)?;
        Ok(lib.pairs().to_vec())
    })
    .await
}

/// Point a pair at two other folders.
#[tauri::command]
pub async fn replace_pair(
    id: String,
    left: u64,
    right: u64,
    foldr: State<'_, Shared>,
) -> Result<()> {
    let foldr = foldr.inner().clone();
    background(move || {
        let (left, right) = (
            foldr.registry.place_path(left)?,
            foldr.registry.place_path(right)?,
        );
        foldr.library().replace_pair(&id, &left, &right)
    })
    .await
}

#[tauri::command]
pub async fn rename_pair(id: String, name: String, foldr: State<'_, Shared>) -> Result<Vec<Pair>> {
    change_pairs(&foldr, move |lib| lib.rename_pair(&id, &name)).await
}

#[tauri::command]
pub async fn style_pair(id: String, look: Look, foldr: State<'_, Shared>) -> Result<Vec<Pair>> {
    change_pairs(&foldr, move |lib| lib.style_pair(&id, look)).await
}

#[tauri::command]
pub async fn delete_pair(id: String, foldr: State<'_, Shared>) -> Result<Vec<Pair>> {
    change_pairs(&foldr, move |lib| lib.delete_pair(&id)).await
}

#[tauri::command]
pub async fn move_pair(id: String, to: usize, foldr: State<'_, Shared>) -> Result<Vec<Pair>> {
    change_pairs(&foldr, move |lib| lib.move_pair(&id, to)).await
}

async fn change_pairs(
    foldr: &Shared,
    change: impl FnOnce(&mut Library) -> Result<()> + Send + 'static,
) -> Result<Vec<Pair>> {
    let foldr = foldr.clone();
    background(move || {
        let mut lib = foldr.library();
        change(&mut lib)?;
        Ok(lib.pairs().to_vec())
    })
    .await
}

/// The settings in the settings window. The main window saves only whether its sidebar is folded,
/// so neither window can undo a change made in the other one.
#[derive(Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Choices {
    theme: Theme,
    language: Language,
    show_hidden: bool,
}

impl From<&Prefs> for Choices {
    fn from(prefs: &Prefs) -> Self {
        Self {
            theme: prefs.theme,
            language: prefs.language,
            show_hidden: prefs.show_hidden,
        }
    }
}

#[tauri::command]
pub async fn read_prefs(foldr: State<'_, Shared>) -> Result<Choices> {
    Ok(foldr.choices())
}

#[tauri::command]
pub async fn save_prefs(choices: Choices, foldr: State<'_, Shared>) -> Result<()> {
    let foldr = foldr.inner().clone();
    background(move || {
        {
            // Held to the end of the block, so the window and the menu hear about changes in order.
            let watch = foldr.prefs_watch.lock().unwrap_or_else(|e| e.into_inner());
            let before = foldr.language();
            *foldr.chosen.lock().unwrap_or_else(|e| e.into_inner()) = Some(choices);
            if let Some(watch) = &*watch {
                let _ = watch.send(choices);
            }
            if before != choices.language {
                if let Some(run) = foldr.language_changed.get() {
                    run(choices.language);
                }
            }
        }
        foldr.store_prefs(None)
    })
    .await
}

/// Send the settings now and after each change. This replaces the earlier watch.
#[tauri::command]
pub async fn watch_prefs(on_change: Channel<Choices>, foldr: State<'_, Shared>) -> Result<()> {
    let mut watch = foldr.prefs_watch.lock().unwrap_or_else(|e| e.into_inner());
    // They may have changed since the window started.
    let _ = on_change.send(foldr.choices());
    *watch = Some(on_change);
    Ok(())
}

#[tauri::command]
pub async fn fold_sidebar(folded: bool, foldr: State<'_, Shared>) -> Result<()> {
    let foldr = foldr.inner().clone();
    background(move || foldr.store_prefs(Some(folded))).await
}

#[tauri::command]
pub async fn fit_settings<R: Runtime>(height: f64, window: WebviewWindow<R>) -> Result<()> {
    settings_window::fit(&window, height).map_err(|e| AppError::Internal(e.to_string()))
}

#[tauri::command]
pub async fn close_settings<R: Runtime>(window: WebviewWindow<R>) -> Result<()> {
    window
        .close()
        .map_err(|e| AppError::Internal(e.to_string()))
}

#[derive(Deserialize)]
pub struct TabView {
    place: u64,
    sort: Sort,
    #[serde(default)]
    thumbnails: bool,
    #[serde(default)]
    size: ThumbnailSize,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PaneView {
    active_tab: usize,
    tabs: Vec<TabView>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct View {
    active_pane: u8,
    split: f64,
    panes: [PaneView; 2],
}

#[tauri::command]
pub async fn save_session(view: View, foldr: State<'_, Shared>) -> Result<()> {
    let foldr = foldr.inner().clone();
    background(move || {
        let [left, right] = view.panes;
        let open = |pane: PaneView| -> Result<_> {
            let tabs = pane.tabs.into_iter();
            let tabs = tabs.map(|t| {
                Ok(OpenTab {
                    path: foldr.registry.place_path(t.place)?,
                    sort: t.sort,
                    thumbnails: t.thumbnails,
                    size: t.size,
                })
            });
            Ok(OpenTabs {
                active: pane.active_tab,
                tabs: tabs.collect::<Result<_>>()?,
            })
        };
        let panes = [open(left)?, open(right)?];
        foldr
            .library()
            .save_view(view.active_pane, view.split, panes)
    })
    .await
}

#[tauri::command]
pub async fn access_status(foldr: State<'_, Shared>) -> Result<Access> {
    let foldr = foldr.inner().clone();
    background(move || {
        let access = access::check(&foldr.home);
        let _ = foldr.library().note_access(access);
        Ok(access)
    })
    .await
}

#[tauri::command]
pub async fn open_access_settings<R: Runtime>(app: AppHandle<R>) -> Result<()> {
    background(move || on_main(&app, platform::open_access_settings)).await
}

/// Show the running Foldr app in Finder, so the user can add it in System Settings.
#[tauri::command]
pub async fn show_app<R: Runtime>(app: AppHandle<R>) -> Result<()> {
    background(move || {
        let program = std::env::current_exe()?;
        let bundle = program
            .ancestors()
            .find(|p| p.extension().is_some_and(|e| e == "app"));
        let path = bundle.unwrap_or(&program).to_path_buf();
        on_main(&app, move || platform::show_in_finder(&[path]))
    })
    .await
}

#[tauri::command]
pub async fn skip_access(foldr: State<'_, Shared>) -> Result<()> {
    let foldr = foldr.inner().clone();
    background(move || foldr.library().save_access(AccessChoice::Skipped)).await
}

#[cfg(test)]
#[allow(clippy::disallowed_methods)]
mod tests {
    use super::*;
    use crate::browse::Detail;
    use serde_json::{json, Value};
    use std::{collections::HashMap, fs, os::unix::fs::PermissionsExt};
    use tauri::{
        ipc::{CallbackFn, InvokeBody, InvokeResponseBody},
        test::{get_ipc_response, mock_builder, MockRuntime, INVOKE_KEY},
        webview::InvokeRequest,
        App, WebviewWindowBuilder,
    };

    /// Settings go in a separate folder inside the temporary home folder.
    fn app(home: &Path) -> App<MockRuntime> {
        let app = crate::with_commands(mock_builder())
            .build(crate::context())
            .unwrap();
        let foldr: Shared = Arc::new(Foldr::new(home.to_path_buf(), &home.join("settings")));
        app.manage(foldr);
        app
    }

    fn window(app: &App<MockRuntime>, label: &str) -> WebviewWindow<MockRuntime> {
        WebviewWindowBuilder::new(app, label, Default::default())
            .build()
            .unwrap()
    }

    fn call(
        window: &WebviewWindow<MockRuntime>,
        cmd: &str,
        args: Value,
    ) -> std::result::Result<Value, Value> {
        let request = InvokeRequest {
            cmd: cmd.into(),
            callback: CallbackFn(0),
            error: CallbackFn(1),
            url: "tauri://localhost".parse().unwrap(),
            body: InvokeBody::Json(args),
            headers: Default::default(),
            invoke_key: INVOKE_KEY.into(),
        };
        get_ipc_response(window, request).map(|body| body.deserialize().unwrap())
    }

    #[test]
    fn the_main_window_can_browse_with_ids() {
        let home = tempfile::tempdir().unwrap();
        fs::create_dir(home.path().join("Work")).unwrap();
        let app = app(home.path());
        let main = window(&app, "main");

        let place = call(&main, "go_to_path", json!({ "text": "~/Work" })).unwrap();
        assert_eq!(place["name"], "Work");
        let id = &place["id"];
        let list = |slot: u8, id: &Value| {
            let args = json!({ "slot": slot, "place": id, "request": 1, "sort": "tags", "group": "kind", "onBatch": "__CHANNEL__:7" });
            call(&main, "list_folder", args)
        };
        assert_eq!(list(0, id), Ok(Value::Null));
        assert_eq!(list(2, id).unwrap_err()["code"], "internal");
        assert_eq!(list(0, &json!(999_999)).unwrap_err()["code"], "changed");
        let watch = json!({ "slot": 1, "place": id, "onChange": "__CHANNEL__:8" });
        assert_eq!(call(&main, "watch_folder", watch), Ok(Value::Null));
        let volumes = call(&main, "list_volumes", json!({})).unwrap();
        assert!(volumes
            .as_array()
            .is_some_and(|v| v.iter().any(|v| v["path"] == "/")));

        let places = call(&main, "list_places", json!({})).unwrap();
        assert_eq!(places["favorites"][0]["spot"], "home");
        let disk = &places["locations"][0];
        assert_eq!(
            (&disk["spot"], &disk["place"]["path"]),
            (&json!("disk"), &json!("/"))
        );

        // Items open by ID. This one is a folder, so no other app opens.
        let foldr = app.state::<Shared>();
        let found =
            browse::read_folder(&fs::canonicalize(home.path()).unwrap(), SortKey::Name, None)
                .unwrap();
        let entry = browse::register(&foldr.registry, 0, 1, found).remove(0).id;
        let opened = call(&main, "open_entry", json!({ "entry": entry })).unwrap();
        assert_eq!(
            (&opened["type"], &opened["place"]["id"]),
            (&json!("folder"), id)
        );
        // A place ID isn't an item ID.
        let wrong = call(&main, "open_entry", json!({ "entry": id }));
        assert_eq!(wrong.unwrap_err()["code"], "changed");
    }

    #[test]
    fn changes_files_only_by_id() {
        let home = tempfile::tempdir().unwrap();
        let real = fs::canonicalize(home.path()).unwrap();
        let app = app(&real);
        let main = window(&app, "main");
        let place = call(&main, "go_to_path", json!({ "text": "~" })).unwrap()["id"].clone();
        let create = |place: &Value, name: &str| {
            call(
                &main,
                "create_folder",
                json!({ "place": place, "name": name }),
            )
        };
        assert_eq!(create(&place, "Work"), Ok(Value::Null));
        assert_eq!(create(&place, "Work").unwrap_err()["code"], "nameTaken");
        assert_eq!(create(&place, "../x").unwrap_err()["code"], "nameInvalid");
        assert_eq!(create(&json!(999), "x").unwrap_err()["code"], "changed");

        let foldr = app.state::<Shared>();
        let found = browse::read_folder(&real, SortKey::Name, None).unwrap();
        let id = browse::register(&foldr.registry, 0, 1, found).remove(0).id;
        let rename = |id: &Value, name: &str| {
            call(&main, "rename_entry", json!({ "entry": id, "name": name }))
        };
        assert_eq!(rename(&json!(id), "Play"), Ok(Value::Null));
        assert!(real.join("Play").is_dir() && !real.join("Work").exists());
        // The ID belongs to the old name. A new item with that name isn't the one that was listed.
        fs::create_dir(real.join("Work")).unwrap();
        assert_eq!(rename(&json!(id), "x").unwrap_err()["code"], "changed");
        assert_eq!(rename(&place, "x").unwrap_err()["code"], "changed");
    }

    #[test]
    fn reports_each_item_that_was_not_trashed() {
        // The item is gone and the ID is unknown, so nothing reaches the user's Trash.
        let home = tempfile::tempdir().unwrap();
        let real = fs::canonicalize(home.path()).unwrap();
        fs::write(real.join("a"), "").unwrap();
        let app = app(&real);
        let main = window(&app, "main");
        let foldr = app.state::<Shared>();
        let found = browse::read_folder(&real, SortKey::Name, None).unwrap();
        let id = browse::register(&foldr.registry, 0, 1, found).remove(0).id;
        fs::remove_file(real.join("a")).unwrap();
        assert_eq!(
            call(&main, "trash_entries", json!({ "entries": [id, 999] })),
            Ok(json!([
                { "entry": id, "error": { "code": "changed" } },
                { "entry": 999, "error": { "code": "changed" } },
            ]))
        );
    }

    #[test]
    fn duplicates_and_archives_items_beside_them() {
        let home = tempfile::tempdir().unwrap();
        let real = fs::canonicalize(home.path()).unwrap();
        for name in ["a.txt", "b.txt"] {
            fs::write(real.join(name), name).unwrap();
        }
        let app = app(&real);
        let main = window(&app, "main");
        let foldr = app.state::<Shared>();
        // Every list gives new IDs.
        let ids = || {
            let found = browse::read_folder(&real, SortKey::Name, None).unwrap();
            let listed = browse::register(&foldr.registry, 0, 1, found).into_iter();
            listed.map(|e| (e.name, e.id)).collect::<HashMap<_, _>>()
        };
        let id = |name: &str| ids()[name];
        let both = || {
            let ids = ids();
            json!([ids["a.txt"], ids["b.txt"]])
        };
        let run = |command: &str, mut args: Value| {
            args["onEvent"] = json!("__CHANNEL__:9");
            call(&main, command, args)
        };
        let made = |report: std::result::Result<Value, Value>| report.unwrap()["copied"].clone();
        let entries = both();
        assert_eq!(
            made(run("duplicate_entries", json!({ "entries": entries }))),
            json!(["a 2.txt", "b 2.txt"])
        );
        assert_eq!(fs::read(real.join("b 2.txt")).unwrap(), b"b.txt");
        let entries = both();
        let args = json!({ "entries": entries, "name": "Archiv" });
        assert_eq!(made(run("compress_entries", args)), json!(["Archiv.zip"]));
        let args = json!({ "entry": id("Archiv.zip") });
        assert_eq!(made(run("extract_entry", args)), json!(["Archiv"]));
        assert_eq!(fs::read(real.join("Archiv/a.txt")).unwrap(), b"a.txt");

        // The name can't lead elsewhere, and one item ignores it.
        let args = json!({ "entries": both(), "name": "../out" });
        let report = run("compress_entries", args).unwrap();
        assert_eq!(report["failed"][0]["error"]["code"], "nameInvalid");
        let args = json!({ "entries": [id("a.txt")], "name": "../out" });
        assert_eq!(made(run("compress_entries", args)), json!(["a.txt.zip"]));
        let report = run("extract_entry", json!({ "entry": id("a.txt") })).unwrap();
        assert_eq!(report["failed"][0]["error"]["code"], "archiveDamaged");
        // An old ID, or nothing at all, does nothing.
        let args = json!({ "entries": [999] });
        assert_eq!(
            run("duplicate_entries", args).unwrap_err()["code"],
            "changed"
        );
        let args = json!({ "entries": [] });
        assert_eq!(
            run("duplicate_entries", args).unwrap_err()["code"],
            "notAllowed"
        );
    }

    #[test]
    fn copies_items_by_id() {
        let home = tempfile::tempdir().unwrap();
        let real = fs::canonicalize(home.path()).unwrap();
        fs::create_dir_all(real.join("from")).unwrap();
        fs::create_dir_all(real.join("to")).unwrap();
        fs::write(real.join("from/a"), "text").unwrap();
        let app = app(&real);
        let main = window(&app, "main");
        let to = call(&main, "go_to_path", json!({ "text": "~/to" })).unwrap()["id"].clone();
        let foldr = app.state::<Shared>();
        let found = browse::read_folder(&real.join("from"), SortKey::Name, None).unwrap();
        let id = browse::register(&foldr.registry, 0, 1, found).remove(0).id;
        let send = |id: u64, place: &Value, moving: bool| {
            let channel = "__CHANNEL__:9";
            let args =
                json!({ "entries": [id], "place": place, "moving": moving, "onEvent": channel });
            call(&main, "copy_entries", args)
        };
        let copy = |id: u64, place: &Value| send(id, place, false);
        let report = copy(id, &to).unwrap();
        assert_eq!(
            (&report["copied"], &report["notStarted"]),
            (&json!(["a"]), &json!(0))
        );
        assert_eq!(fs::read(real.join("to/a")).unwrap(), b"text");
        assert_eq!(copy(999, &to).unwrap_err()["code"], "changed");
        assert_eq!(copy(id, &json!(id)).unwrap_err()["code"], "changed");
        assert!(real.join("from/a").exists());
        fs::rename(real.join("to/a"), real.join("to/b")).unwrap();
        assert_eq!(send(id, &to, true).unwrap()["copied"], json!(["a"]));
        assert_eq!(fs::read(real.join("to/a")).unwrap(), b"text");
        assert!(!real.join("from/a").exists());
        // Into a folder in the list, but not into a file or an app.
        for folder in ["to/Sub", "to/Some.app"] {
            fs::create_dir(real.join(folder)).unwrap();
        }
        fs::write(real.join("from/c"), "c").unwrap();
        let ids = |slot, name: &str| {
            let found = browse::read_folder(&real.join(name), SortKey::Name, None).unwrap();
            let listed = browse::register(&foldr.registry, slot, 1, found).into_iter();
            listed.map(|e| (e.name, e.id)).collect::<HashMap<_, _>>()
        };
        let (from, inside) = (ids(0, "from"), ids(1, "to"));
        let drop = |name: &str| {
            let args = json!({ "entries": [from["c"]], "place": to, "inside": inside[name],
                "moving": false, "onEvent": "__CHANNEL__:9" });
            call(&main, "copy_entries", args)
        };
        assert_eq!(drop("Sub").unwrap()["copied"], json!(["c"]));
        assert_eq!(fs::read(real.join("to/Sub/c")).unwrap(), b"c");
        for name in ["a", "Some.app"] {
            assert_eq!(drop(name).unwrap_err()["code"], "notFolder", "{name}");
        }
        assert!(!real.join("to/c").exists() && !real.join("to/Some.app/c").exists());
        // Nothing is running, so these do nothing.
        assert!(call(&main, "answer_copy", json!({ "answer": "keepBoth" })).is_ok());
        assert!(call(&main, "answer_copy", json!({ "answer": "replace" })).is_err());
        assert!(call(&main, "cancel_copy", json!({})).is_ok());
        assert!(call(&main, "clear_unfinished", json!({ "trash": true })).is_ok());

        // This leftover is gone, so nothing reaches the user's Trash. The user can still try again.
        let identity = Identity::of(&fs::metadata(&real).unwrap());
        let gone = Leftover {
            path: real.join("to/.foldr-copy-1-2-0"),
            identity,
            original: false,
        };
        foldr.leftovers.lock().unwrap().push(gone);
        let clear = |trash: bool| call(&main, "clear_unfinished", json!({ "trash": trash }));
        assert_eq!(clear(true).unwrap_err()["code"], "changed");
        assert_eq!(foldr.leftovers.lock().unwrap().len(), 1);
        assert!(clear(false).is_ok());
        assert!(foldr.leftovers.lock().unwrap().is_empty());
    }

    #[test]
    fn pins_folders_and_ejects_only_external_disks() {
        let home = tempfile::tempdir().unwrap();
        let real = fs::canonicalize(home.path()).unwrap();
        fs::create_dir(real.join("Trips")).unwrap();
        let app = app(&real);
        let main = window(&app, "main");
        let go = |text: &str| call(&main, "go_to_path", json!({ "text": text })).unwrap();
        let pinned = |cmd: &str, place: &Value| {
            let places = call(&main, cmd, json!({ "place": place["id"] })).unwrap();
            let all = places["favorites"].as_array().unwrap().iter();
            let pinned = all.filter(|s| s["spot"] == "folder");
            pinned
                .map(|s| s["place"]["name"].clone())
                .collect::<Vec<_>>()
        };
        let trips = go("~/Trips");
        assert_eq!(pinned("pin_folder", &trips), ["Trips"]);
        // A second time, or a folder that's always there, changes nothing.
        assert_eq!(pinned("pin_folder", &trips), ["Trips"]);
        assert_eq!(pinned("pin_folder", &go("~")), ["Trips"]);
        // A standard favorite can be removed and put back in its place.
        let first = |cmd: &str| {
            let places = call(&main, cmd, json!({ "place": go("~")["id"] })).unwrap();
            places["favorites"][0]["spot"].clone()
        };
        assert_ne!(first("unpin_folder"), "home");
        assert_eq!(first("pin_folder"), "home");
        assert!(pinned("unpin_folder", &trips).is_empty());
        assert!(real.join("Trips").exists());

        // The startup disk can't be ejected, and a folder isn't a disk.
        let eject = |place: &Value| call(&main, "eject_disk", json!({ "place": place["id"] }));
        assert_eq!(eject(&go("/")).unwrap_err()["code"], "ejectFailed");
        assert_eq!(eject(&trips).unwrap_err()["code"], "changed");
    }

    #[test]
    fn menus_must_be_reasonable() {
        let home = tempfile::tempdir().unwrap();
        let app = app(home.path());
        let main = window(&app, "main");
        let item = |text: &str| json!({ "text": text, "enabled": true, "needsFiles": false });
        let error = |groups: Value| {
            let args = json!({ "groups": groups, "x": 1, "y": 1 });
            call(&main, "show_menu", args).unwrap_err()["code"].clone()
        };
        // None of these reaches macOS.
        assert_eq!(error(json!([])), "internal");
        assert_eq!(error(json!([[], []])), "internal");
        assert_eq!(error(json!([[item(&"x".repeat(401))]])), "internal");
        assert_eq!(error(json!([vec![item("x"); 51]])), "internal");
        for submenu in [vec!["x".repeat(401)], vec!["x".into(); 50]] {
            let mut parent = item("x");
            let rows = submenu.iter().map(|text: &String| json!({ "text": text }));
            parent["submenu"] = rows.collect();
            assert_eq!(error(json!([[parent]])), "internal");
        }
        for (cmd, args) in [
            ("show_entries", json!({ "entries": [999] })),
            ("show_place", json!({ "place": 999 })),
            ("share_entries", json!({ "entries": [999], "x": 1, "y": 1 })),
            (
                "copy_path",
                json!({ "entries": [999], "place": 999, "format": "full" }),
            ),
            (
                "copy_path",
                json!({ "entries": [], "place": 999, "format": "full" }),
            ),
            // No app was chosen in a menu.
            ("open_with", json!({ "message": "" })),
        ] {
            assert_eq!(call(&main, cmd, args).unwrap_err()["code"], "changed");
        }
    }

    #[test]
    fn tells_about_items_and_folders_by_id() {
        let home = tempfile::tempdir().unwrap();
        let real = fs::canonicalize(home.path()).unwrap();
        fs::create_dir(real.join("Work")).unwrap();
        for name in ["a.txt", ".hidden"] {
            fs::write(real.join("Work").join(name), "text").unwrap();
        }
        let app = app(&real);
        let main = window(&app, "main");
        let info = |cmd: &str, args: Value| call(&main, cmd, args).unwrap();
        let place = call(&main, "go_to_path", json!({ "text": "~/Work" })).unwrap();
        let folder = info("place_info", json!({ "place": place["id"] }));
        // Hidden items count only if they're shown.
        assert_eq!(
            (&folder["kind"], &folder["items"], &folder["size"]),
            (&json!("folder"), &json!(1), &Value::Null)
        );
        let foldr = app.state::<Shared>();
        let found = browse::read_folder(&real.join("Work"), SortKey::Name, None).unwrap();
        let listed = browse::register(&foldr.registry, 0, 1, found);
        let id = listed.iter().find(|e| e.name == "a.txt").unwrap().id;
        let file = info("entry_info", json!({ "entry": id }));
        assert_eq!(
            (&file["kind"], &file["items"], &file["size"]),
            (&json!("file"), &Value::Null, &json!(4))
        );
        assert!(file["typeName"].is_string() && file["modified"].is_number());
        let wrong = call(&main, "entry_info", json!({ "entry": place["id"] }));
        assert_eq!(wrong.unwrap_err()["code"], "changed");
    }

    #[test]
    fn only_listed_apps_and_images_have_a_picture() {
        let home = tempfile::tempdir().unwrap();
        fs::create_dir(home.path().join("Tool.app")).unwrap();
        fs::write(home.path().join("a.txt"), "").unwrap();
        fs::write(home.path().join("fake.jpg"), "").unwrap();
        fs::copy("icons/icon.png", home.path().join("image.png")).unwrap();
        let app = app(home.path());
        let main = window(&app, "main");
        let foldr = app.state::<Shared>();
        let found = browse::read_folder(home.path(), SortKey::Name, None).unwrap();
        let entries = browse::register(&foldr.registry, 0, 1, found);
        let picture = |id: u64| {
            let request = InvokeRequest {
                cmd: "picture".into(),
                callback: CallbackFn(0),
                error: CallbackFn(1),
                url: "tauri://localhost".parse().unwrap(),
                body: InvokeBody::Json(json!({ "entry": id })),
                headers: Default::default(),
                invoke_key: INVOKE_KEY.into(),
            };
            get_ipc_response(&main, request)
        };
        let id = |name: &str| entries.iter().find(|e| e.name == name).unwrap().id;
        let Ok(InvokeResponseBody::Raw(pixels)) = picture(id("Tool.app")) else {
            panic!("the icon must arrive as bytes");
        };
        assert_eq!(pixels.len(), 8 + 44 * 44 * 4);
        let Ok(InvokeResponseBody::Raw(pixels)) = picture(id("image.png")) else {
            panic!("the preview must arrive as bytes");
        };
        assert_eq!(pixels[..8], [40, 0, 0, 0, 40, 0, 0, 0]);
        for name in ["a.txt", "fake.jpg"] {
            assert_eq!(picture(id(name)).unwrap_err()["code"], "notFound", "{name}");
        }
        let place = foldr.registry.place(home.path());
        assert_eq!(picture(place).unwrap_err()["code"], "changed");
        fs::remove_dir(home.path().join("Tool.app")).unwrap();
        assert_eq!(picture(id("Tool.app")).unwrap_err()["code"], "changed");
    }

    #[test]
    fn other_windows_cannot_use_any_command() {
        let home = tempfile::tempdir().unwrap();
        let app = app(home.path());
        let other = window(&app, "other");
        // Permissions are checked before the arguments, so these don't need any.
        for cmd in [
            "list_folder",
            "open_entry",
            "picture",
            "go_to_path",
            "list_volumes",
            "list_places",
            "pin_folder",
            "unpin_folder",
            "eject_disk",
            "watch_disks",
            "create_folder",
            "rename_entry",
            "trash_entries",
            "copy_entries",
            "duplicate_entries",
            "compress_entries",
            "extract_entry",
            "copy_to_clipboard",
            "copy_path",
            "show_place",
            "show_entries",
            "show_menu",
            "place_info",
            "entry_info",
            "share_entries",
            "open_with",
            "paste_entries",
            "answer_copy",
            "cancel_copy",
            "clear_unfinished",
            "watch_folder",
            "start",
            "open_pair",
            "save_pair",
            "replace_pair",
            "rename_pair",
            "style_pair",
            "delete_pair",
            "move_pair",
            "read_prefs",
            "save_prefs",
            "watch_prefs",
            "fold_sidebar",
            "fit_settings",
            "close_settings",
            "save_session",
            "access_status",
            "open_access_settings",
            "show_app",
            "skip_access",
        ] {
            let error = call(&other, cmd, json!({})).unwrap_err().to_string();
            assert!(error.contains("not allowed"), "{cmd}: {error}");
        }
    }

    #[test]
    fn the_settings_window_can_use_only_its_own_commands() {
        let home = tempfile::tempdir().unwrap();
        let app = app(home.path());
        let (main, settings) = (window(&app, "main"), window(&app, "settings"));
        let own = ["read_prefs", "save_prefs", "fit_settings", "close_settings"];
        // The main window's access screen needs these too.
        let shared = ["access_status", "open_access_settings"];
        let allowed = |window, cmd: &str| match call(window, cmd, json!({ "wrong": 1 })) {
            Ok(_) => true,
            Err(e) => !e.to_string().contains("not allowed"),
        };
        for cmd in [
            "start",
            "trash_entries",
            "go_to_path",
            "watch_prefs",
            "fold_sidebar",
        ] {
            assert!(!allowed(&settings, cmd), "{cmd}");
        }
        for cmd in own {
            assert!(!allowed(&main, cmd), "{cmd}");
        }
        assert!(allowed(&settings, shared[0]) && allowed(&main, shared[0]));
        // Without a height, this checks only the permission.
        assert!(allowed(&settings, "fit_settings"));
        let text = include_str!("../capabilities/settings.json");
        let file: Value = serde_json::from_str(text).unwrap();
        let mut expected: Vec<_> = own.iter().chain(&shared).collect();
        let allow = |p: &Value| Some(p.as_str()?.strip_prefix("allow-")?.replace('-', "_"));
        let mut found: Vec<_> = file["permissions"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(allow)
            .collect();
        expected.sort();
        found.sort();
        assert_eq!(found.iter().collect::<Vec<_>>(), expected);
    }

    #[test]
    fn a_choice_applies_even_if_it_cannot_be_saved() {
        let home = tempfile::tempdir().unwrap();
        let folder = home.path().join("settings");
        fs::create_dir(&folder).unwrap();
        // Foldr never writes over settings from a newer version.
        fs::write(folder.join("settings.json"), r#"{ "version": 99 }"#).unwrap();
        let app = app(home.path());
        let settings = window(&app, "settings");
        let foldr = app.state::<Shared>().inner().clone();
        let languages = Arc::new(Mutex::new(vec![]));
        let heard = languages.clone();
        foldr.on_language(move |language| heard.lock().unwrap().push(language));

        for theme in ["light", "dark"] {
            let choices = json!({ "theme": theme, "language": "cs", "showHidden": true });
            let saved = call(&settings, "save_prefs", json!({ "choices": choices }));
            assert_eq!(saved.unwrap_err()["code"], "settingsLocked");
            assert_eq!(call(&settings, "read_prefs", json!({})).unwrap(), choices);
        }
        // Changing only the theme doesn't rebuild the menu.
        assert_eq!(*languages.lock().unwrap(), [Language::Cs]);
        assert_eq!(foldr.language(), Language::Cs);

        // Get Info counts what the list shows.
        let shown = home.path().join("shown");
        fs::create_dir(&shown).unwrap();
        for name in [".hidden", "plain"] {
            fs::write(shown.join(name), "").unwrap();
        }
        assert_eq!(foldr.info(&shown).unwrap().items, Some(2));
    }

    #[test]
    fn folding_the_sidebar_also_saves_a_choice_that_failed_to_save() {
        let home = tempfile::tempdir().unwrap();
        // A folder in the way of the temporary file makes saving fail.
        let blocker = home.path().join("settings/settings.new");
        fs::create_dir_all(&blocker).unwrap();
        let app = app(home.path());
        let main = window(&app, "main");
        let settings = window(&app, "settings");

        let choices = json!({ "theme": "dark", "language": "cs", "showHidden": true });
        let saved = call(&settings, "save_prefs", json!({ "choices": choices }));
        assert_eq!(saved.unwrap_err()["code"], "saveFailed");
        fs::remove_dir(&blocker).unwrap();
        call(&main, "fold_sidebar", json!({ "folded": true })).unwrap();

        let file = fs::read(home.path().join("settings/settings.json")).unwrap();
        let file: Value = serde_json::from_slice(&file).unwrap();
        assert_eq!(
            file["prefs"],
            json!({ "theme": "dark", "language": "cs", "showHidden": true, "sidebarFolded": true })
        );
    }

    #[test]
    fn the_last_session_and_pairs_come_back_after_a_restart() {
        let home = tempfile::tempdir().unwrap();
        for name in ["Left", "Right"] {
            fs::create_dir(home.path().join(name)).unwrap();
        }
        let app1 = app(home.path());
        let main = window(&app1, "main");
        let first = call(&main, "start", json!({})).unwrap();
        assert_eq!(
            (&first["split"], &first["pairs"]),
            (&json!(50.0), &json!([]))
        );
        assert_eq!(
            first["panes"][0]["tabs"][0]["sort"],
            json!({ "key": "name", "descending": false })
        );
        assert!(
            !home.path().join("settings").exists(),
            "starting must not write anything"
        );

        let go = |name: &str| {
            let text = format!("~/{name}");
            call(&main, "go_to_path", json!({ "text": text })).unwrap()["id"].clone()
        };
        let (left, right) = (go("Left"), go("Right"));
        let args =
            json!({ "name": "Work", "left": left, "right": right, "look": { "icon": "work" } });
        let saved = call(&main, "save_pair", args).unwrap();
        assert_eq!(saved[0]["icon"], "work");
        let look = json!({ "icon": "camera", "color": "teal" });
        let style = json!({ "id": saved[0]["id"], "look": look });
        let pairs = call(&main, "style_pair", style).unwrap();
        assert_eq!(pairs[0]["color"], "teal");
        let prefs =
            json!({ "theme": "dark", "language": "cs", "showHidden": true, "sidebarFolded": true });
        let settings = window(&app1, "settings");
        let choices = json!({ "theme": "dark", "language": "cs", "showHidden": true });
        call(&settings, "save_prefs", json!({ "choices": choices })).unwrap();
        call(&main, "fold_sidebar", json!({ "folded": true })).unwrap();
        assert_eq!(call(&settings, "read_prefs", json!({})).unwrap(), choices);
        let size = json!({ "key": "opened", "descending": true, "group": "kind" });
        let name = json!({ "key": "name", "descending": false });
        let view = json!({ "activePane": 1, "split": 40, "panes": [
            { "activeTab": 1, "tabs": [{ "place": right, "sort": name }, { "place": left, "sort": size, "thumbnails": true, "size": 160 }] },
            { "activeTab": 0, "tabs": [{ "place": right, "sort": name }] },
        ] });
        call(&main, "save_session", json!({ "view": view })).unwrap();
        // A folder that has gone missing is kept, so its pane can explain the problem.
        fs::remove_dir(home.path().join("Right")).unwrap();

        let app2 = app(home.path());
        let main = window(&app2, "main");
        let again = call(&main, "start", json!({})).unwrap();
        assert_eq!((&again["pairs"], &again["prefs"]), (&pairs, &prefs));
        assert_eq!(
            (&again["activePane"], &again["split"]),
            (&json!(1), &json!(40.0))
        );
        let panes = &again["panes"];
        assert_eq!(panes[0]["activeTab"], 1);
        assert_eq!(panes[0]["tabs"][0]["place"]["name"], "Right");
        assert_eq!(panes[0]["tabs"][1]["place"]["name"], "Left");
        assert_eq!(panes[0]["tabs"][1]["sort"], size);
        assert_eq!(panes[0]["tabs"][0]["thumbnails"], false);
        assert_eq!(panes[0]["tabs"][1]["thumbnails"], true);
        assert_eq!(panes[0]["tabs"][0]["size"], 112);
        assert_eq!(panes[0]["tabs"][1]["size"], 160);
        assert_eq!(panes[1]["tabs"][0]["place"]["name"], "Right");
        assert_eq!(again["notices"], json!([]));
        let opened = call(&main, "open_pair", json!({ "id": pairs[0]["id"] })).unwrap();
        assert_eq!(
            (&opened[0]["name"], &opened[1]["name"]),
            (&json!("Left"), &json!("Right"))
        );
        let id = &pairs[0]["id"];
        let swap = json!({ "id": id, "left": opened[1]["id"], "right": opened[0]["id"] });
        call(&main, "replace_pair", swap).unwrap();
        let swapped = call(&main, "open_pair", json!({ "id": id })).unwrap();
        assert_eq!((&swapped[0], &swapped[1]), (&opened[1], &opened[0]));
        // The UI can't save a folder it doesn't have an ID for.
        let bad = json!({ "name": "x", "left": 999_999, "right": 999_999, "look": {} });
        assert_eq!(
            call(&main, "save_pair", bad).unwrap_err()["code"],
            "changed"
        );
    }

    #[test]
    fn the_access_screen_appears_once_and_again_only_if_access_is_lost() {
        let home = tempfile::tempdir().unwrap();
        let trash = home.path().join(".Trash");
        fs::create_dir(&trash).unwrap();
        let allow = |on: bool| {
            let mode = if on { 0o700 } else { 0o000 };
            fs::set_permissions(&trash, fs::Permissions::from_mode(mode)).unwrap();
        };
        // Each check restarts Foldr.
        let restart = || {
            let app = app(home.path());
            let main = window(&app, "main");
            let intro = call(&main, "start", json!({})).unwrap()["accessIntro"].clone();
            (app, main, intro)
        };

        allow(false);
        let (_app, main, intro) = restart();
        assert_eq!(intro, "first");
        assert_eq!(call(&main, "access_status", json!({})).unwrap(), "off");
        call(&main, "skip_access", json!({})).unwrap();
        let (_app, main, intro) = restart();
        assert_eq!(intro, Value::Null);

        allow(true);
        assert_eq!(call(&main, "access_status", json!({})).unwrap(), "on");
        allow(false);
        let (_app, _main, intro) = restart();
        allow(true);
        assert_eq!(intro, "lost");
    }

    #[test]
    fn long_lists_arrive_in_order_and_empty_ones_finish() {
        let sizes = |count: u64| {
            let entry = |id| Entry {
                id,
                name: String::new(),
                kind: Kind::File,
                link: false,
                hidden: false,
                size: None,
                modified: None,
                detail: None,
                group: None,
                icon: None,
                preview: None,
                away: false,
            };
            let (mut sizes, mut ids) = (Vec::new(), Vec::new());
            send_batches((0..count).map(entry).collect(), |b| {
                sizes.push((b.entries.len(), b.done));
                ids.extend(b.entries.iter().map(|e| e.id));
                Ok(())
            })
            .unwrap();
            assert!(ids.into_iter().eq(0..count));
            sizes
        };
        assert_eq!(sizes(0), [(0, true)]);
        assert_eq!(sizes(1000), [(1000, true)]);
        assert_eq!(sizes(2001), [(1000, false), (1000, false), (1, true)]);
    }

    /// The UI uses these names, so changing one would break it.
    #[test]
    fn data_sent_to_the_ui_has_stable_names() {
        assert_eq!(serde_json::to_value(Opened::File).unwrap()["type"], "file");
        assert_eq!(serde_json::to_value(Kind::Package).unwrap(), "package");
        let tag = Detail::Tags(vec![platform::Tag {
            name: "Work".into(),
            color: 4,
        }]);
        assert_eq!(
            json!([Detail::Date(5), Detail::Text("PDF".into()), tag]),
            json!([5, "PDF", [{ "name": "Work", "color": 4 }]])
        );
        let batch = Batch {
            entries: vec![],
            done: true,
        };
        assert_eq!(
            serde_json::to_value(batch).unwrap(),
            json!({ "entries": [], "done": true })
        );
    }
}
