//! Tells the UI when a visible folder may have changed. It's only a hint, because events can be missed.
use crate::error::{AppError, Result};
use notify::{RecommendedWatcher, RecursiveMode, Watcher};
use std::{
    path::Path,
    sync::mpsc::{self, Receiver, RecvTimeoutError},
    time::{Duration, Instant},
};

const QUIET: Duration = Duration::from_millis(150);
/// During constant changes, still update about once a second.
const LONGEST_WAIT: Duration = Duration::from_secs(1);

/// Watching stops when this is dropped.
pub struct FolderWatch(#[allow(dead_code)] RecommendedWatcher);

impl FolderWatch {
    pub fn new(folder: &Path, changed: impl Fn() + Send + 'static) -> Result<Self> {
        let (tx, rx) = mpsc::channel();
        let fail = |_| AppError::Internal("watch".into());
        let mut watcher =
            notify::recommended_watcher(move |event: notify::Result<notify::Event>| {
                // Opening or reading a file doesn't change the list.
                if !event.is_ok_and(|e| e.kind.is_access()) {
                    let _ = tx.send(());
                }
            })
            .map_err(fail)?;
        watcher
            .watch(folder, RecursiveMode::NonRecursive)
            .map_err(fail)?;
        std::thread::spawn(move || report(&rx, changed));
        Ok(Self(watcher))
    }
}

/// Group changes that arrive close together. Stop without a last update once the watch is dropped,
/// because the pane has moved on.
fn report(events: &Receiver<()>, changed: impl Fn()) {
    while events.recv().is_ok() {
        let start = Instant::now();
        while start.elapsed() < LONGEST_WAIT {
            match events.recv_timeout(QUIET) {
                Ok(()) => {}
                Err(RecvTimeoutError::Timeout) => break,
                Err(RecvTimeoutError::Disconnected) => return,
            }
        }
        changed();
    }
}

#[cfg(test)]
#[allow(clippy::disallowed_methods)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn groups_changes_and_stops_when_dropped() {
        let dir = tempfile::tempdir().unwrap();
        let (tx, rx) = mpsc::channel();
        let watch = FolderWatch::new(dir.path(), move || {
            let _ = tx.send(());
        })
        .unwrap();
        // Creating the folder can also cause an early event. Wait until it's quiet.
        while rx.recv_timeout(Duration::from_millis(1500)).is_ok() {}

        for n in 0..50 {
            fs::write(dir.path().join(format!("{n}.txt")), "x").unwrap();
        }
        rx.recv_timeout(Duration::from_secs(10))
            .expect("no change was reported");
        let mut extra = 0;
        while rx.recv_timeout(Duration::from_millis(1500)).is_ok() {
            extra += 1;
        }
        assert!(extra < 5, "50 changes caused {} updates", extra + 1);

        drop(watch);
        assert!(matches!(
            rx.recv_timeout(Duration::from_secs(5)),
            Err(mpsc::RecvTimeoutError::Disconnected)
        ));
    }

    #[test]
    fn a_dropped_watch_sends_no_last_update() {
        let (tx, rx) = mpsc::channel();
        tx.send(()).unwrap();
        drop(tx);
        report(&rx, || panic!("the pane has moved on"));
    }

    #[test]
    fn a_missing_folder_is_an_error() {
        assert!(FolderWatch::new(Path::new("/no/such/folder"), || {}).is_err());
    }
}
