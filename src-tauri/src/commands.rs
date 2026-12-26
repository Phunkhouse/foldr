//! Everything the UI can ask Rust to do. In stage 1, none of these commands changes the user's files.
use crate::{
    browse::{self, Entry, Place},
    error::{explain, AppError, Result},
    platform,
    registry::Registry,
    watch::FolderWatch,
};
use serde::Serialize;
use std::{
    path::{Path, PathBuf},
    sync::{mpsc, Arc, Mutex},
};
use tauri::{ipc::Channel, AppHandle, Runtime, State};

/// Large folders are sent to the UI in parts of this size.
const BATCH: usize = 1000;

pub struct Foldr {
    home: PathBuf,
    registry: Registry,
    /// One watch for each pane.
    watches: Mutex<[Option<FolderWatch>; 2]>,
}
pub type Shared = Arc<Foldr>;

impl Foldr {
    pub fn new(home: PathBuf) -> Self {
        Self {
            home,
            registry: Registry::default(),
            watches: Mutex::default(),
        }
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
    let (tx, rx) = mpsc::channel();
    app.run_on_main_thread(move || {
        let _ = tx.send(open());
    })
    .map_err(|_| AppError::OpenFailed)?;
    match rx.recv() {
        Ok(true) => Ok(()),
        _ => Err(AppError::OpenFailed),
    }
}

fn pane(slot: u8) -> Result<usize> {
    if slot < 2 {
        Ok(slot.into())
    } else {
        Err(AppError::Internal("pane".into()))
    }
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
    on_batch: Channel<Batch>,
    foldr: State<'_, Shared>,
) -> Result<()> {
    pane(slot)?;
    let foldr = foldr.inner().clone();
    background(move || {
        let path = foldr.registry.place_path(place)?;
        let entries = browse::register(&foldr.registry, slot, browse::read_folder(&path)?);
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
        if meta.is_dir() && !platform::is_package(&path) {
            let real = browse::existing_folder(&path)?;
            return Ok(Opened::Folder {
                place: foldr.describe(&real),
            });
        }
        on_main(&app, move || platform::open_file(&path)).map(|()| Opened::File)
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

#[cfg(test)]
#[allow(clippy::disallowed_methods)]
mod tests {
    use super::*;
    use crate::{browse::Kind, prepare};
    use serde_json::{json, Value};
    use std::fs;
    use tauri::{
        ipc::{CallbackFn, InvokeBody},
        test::{get_ipc_response, mock_builder, MockRuntime, INVOKE_KEY},
        webview::InvokeRequest,
        App, Manager, WebviewWindow, WebviewWindowBuilder,
    };

    fn app(home: &Path) -> App<MockRuntime> {
        prepare(mock_builder(), home.to_path_buf())
            .build(crate::context())
            .unwrap()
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
            let args = json!({ "slot": slot, "place": id, "onBatch": "__CHANNEL__:7" });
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

        // Items open by ID. This one is a folder, so no other app opens.
        let foldr = app.state::<Shared>();
        let found = browse::read_folder(&fs::canonicalize(home.path()).unwrap()).unwrap();
        let entry = browse::register(&foldr.registry, 0, found).remove(0).id;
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
    fn other_windows_cannot_use_any_command() {
        let home = tempfile::tempdir().unwrap();
        let app = app(home.path());
        let other = window(&app, "other");
        for (cmd, args) in [
            ("go_to_path", json!({ "text": "~" })),
            ("list_volumes", json!({})),
            ("open_entry", json!({ "entry": 1 })),
            (
                "list_folder",
                json!({ "slot": 0, "place": 1, "onBatch": "__CHANNEL__:7" }),
            ),
            (
                "watch_folder",
                json!({ "slot": 0, "place": 1, "onChange": "__CHANNEL__:7" }),
            ),
        ] {
            let error = call(&other, cmd, args).unwrap_err().to_string();
            assert!(error.contains("not allowed"), "{cmd}: {error}");
        }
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
