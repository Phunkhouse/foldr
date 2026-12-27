//! Copies or moves the selected items one by one: names, conflicts, progress and the result. The files
//! themselves are changed only in `file_ops`.
use crate::{
    browse::existing_folder,
    error::{AppError, Result},
    file_ops::{
        archive::{compress, extract, Archived},
        copy::{can_copy_to, copy, hidden_prefix, Control, Progress, Step, Stopped},
        free_name,
        moving::{can_move, move_item, original_prefix, Kept, Moved},
    },
    platform,
    registry::Identity,
    store::{Notice, Store, Versioned},
};
use serde::{Deserialize, Serialize};
use std::{
    cell::Cell,
    collections::BTreeSet,
    fs,
    path::{Path, PathBuf},
    sync::{
        atomic::{AtomicBool, Ordering},
        mpsc, Arc, Condvar, Mutex, MutexGuard,
    },
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

/// The UI doesn't need progress more often than this.
const PROGRESS_EVERY: Duration = Duration::from_millis(100);

/// What to do with items whose names are taken. Nothing is ever replaced.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Answer {
    Skip,
    KeepBoth,
    Cancel,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Event {
    #[serde(rename_all = "camelCase")]
    Progress {
        name: String,
        /// Starts at 1.
        item: usize,
        items: usize,
        step: Step,
        done: u64,
        total: u64,
    },
    /// The copy waits for an answer. It applies to all these items.
    Conflict {
        name: String,
        count: usize,
        items: usize,
    },
}

#[derive(Debug, PartialEq, Eq, Serialize)]
pub struct Failed {
    pub name: String,
    pub error: AppError,
}

#[derive(Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    /// Names of the finished items in the new folder.
    pub copied: Vec<String>,
    pub skipped: usize,
    pub failed: Vec<Failed>,
    pub not_started: usize,
    pub cancelled: bool,
    /// Some copies lost details such as tags or permissions.
    pub details_lost: bool,
    /// A hidden folder with an unfinished copy is, or may still be, at the destination.
    pub leftover: bool,
    /// Items that were copied instead of moved, because the original couldn't be removed.
    pub kept: Vec<Failed>,
    /// Some of the contents of a kept original were removed.
    pub partly_removed: bool,
    /// An original, or a part of it, is in a hidden folder beside its old place.
    pub aside: bool,
}

pub struct Item {
    pub path: PathBuf,
    pub identity: Identity,
}

impl Item {
    fn name(&self) -> String {
        let name = self.path.file_name().unwrap_or_default();
        name.to_string_lossy().into_owned()
    }

    /// A dot in a folder's name doesn't start an extension, except for packages such as apps.
    fn is_whole(&self) -> bool {
        fs::symlink_metadata(&self.path).is_ok_and(|m| m.is_dir())
            && !platform::is_package(&self.path)
    }
}

/// Check the paths another app put on the clipboard, before anything is copied. Every item must exist.
pub fn pasted_items(paths: Vec<PathBuf>) -> Result<Vec<Item>> {
    if paths.is_empty() {
        return Err(AppError::NothingToPaste);
    }
    let mut seen = BTreeSet::new();
    let mut items = Vec::new();
    for path in paths {
        // A whole disk such as `/`, or a path that ends in `..`, has no name here.
        let (Some(parent), Some(name)) = (path.parent(), path.file_name()) else {
            return Err(AppError::SpecialItem);
        };
        if !path.is_absolute() {
            return Err(AppError::SpecialItem);
        }
        let gone = |error| match error {
            AppError::NotFound => AppError::Changed,
            other => other,
        };
        // Follow links to the folder, but not the item itself, which may be a link.
        let path = existing_folder(parent).map_err(gone)?.join(name);
        let found = fs::symlink_metadata(&path).map_err(|e| gone(e.into()))?;
        if seen.insert(path.clone()) {
            let identity = Identity::of(&found);
            items.push(Item { path, identity });
        }
    }
    Ok(items)
}

/// Pass progress on to the UI, but not too often.
fn progress<'a>(
    name: &'a str,
    (item, items): (usize, usize),
    last_told: &'a Cell<Option<Instant>>,
    tell: &'a dyn Fn(Event),
) -> impl Fn(Progress) + 'a {
    move |p| {
        let now = Instant::now();
        if last_told
            .get()
            .is_some_and(|t| now.duration_since(t) < PROGRESS_EVERY)
        {
            return;
        }
        last_told.set(Some(now));
        tell(Event::Progress {
            name: name.to_string(),
            item,
            items,
            step: p.step,
            done: p.done,
            total: p.total,
        });
    }
}

/// Copy or move items into a folder. Items are independent: if one fails, the others are still copied.
/// `id` is part of the name of the hidden folders, so leftovers can be found later.
pub fn copy_all(
    items: &[Item],
    folder: &Path,
    moving: bool,
    id: &str,
    cancel: &AtomicBool,
    ask: &dyn Fn(Event) -> Answer,
    tell: &dyn Fn(Event),
) -> Result<Report> {
    let folder = existing_folder(folder)?;
    // Don't ask about names if nothing can be copied here.
    if moving {
        let to = Identity::of(&fs::metadata(&folder)?);
        for item in items {
            let parent = item.path.parent().unwrap_or(&item.path);
            if to.check(&existing_folder(parent)?).is_ok() {
                return Err(AppError::SameFolder);
            }
            can_move(parent, &folder)?;
        }
    } else {
        can_copy_to(&folder)?;
    }
    let taken = |item: &Item| fs::symlink_metadata(folder.join(item.name())).is_ok();
    let conflict = |name, count| Event::Conflict {
        name,
        count,
        items: items.len(),
    };
    let mut report = Report::default();
    let mut answer = None;
    let mut conflicts = items.iter().filter(|i| taken(i));
    if let Some(first) = conflicts.next() {
        answer = Some(ask(conflict(first.name(), conflicts.count() + 1)));
    }

    let last_told = Cell::new(None::<Instant>);
    for (at, item) in items.iter().enumerate() {
        let name = item.name();
        let mut wanted = name.clone();
        let error = loop {
            if answer == Some(Answer::Cancel) || cancel.load(Ordering::Relaxed) {
                break Some(AppError::Cancelled);
            }
            if fs::symlink_metadata(folder.join(&wanted)).is_ok() {
                // The name can also be taken during the copy. Then ask again.
                let choice = *answer.get_or_insert_with(|| ask(conflict(name.clone(), 1)));
                match choice {
                    Answer::Skip => {
                        report.skipped += 1;
                        break None;
                    }
                    Answer::KeepBoth => wanted = free_name(&item.name(), item.is_whole(), &folder),
                    Answer::Cancel => continue,
                }
            }
            let on_progress = progress(&name, (at + 1, items.len()), &last_told, tell);
            let control = Control {
                id,
                cancel,
                report: &on_progress,
            };
            let result = if moving {
                move_item(&item.path, item.identity, &folder, &wanted, &control)
            } else {
                copy(&item.path, item.identity, &folder, &wanted, &control).map(|done| Moved {
                    lost: done.lost,
                    kept: None,
                    leftover: done.leftover,
                    aside: None,
                })
            };
            match result {
                Ok(done) => {
                    report.details_lost |= !done.lost.is_empty();
                    report.leftover |= done.leftover.is_some();
                    report.aside |= done.aside.is_some();
                    if let Some(Kept { error, partly }) = done.kept {
                        report.partly_removed |= partly;
                        let name = name.clone();
                        report.kept.push(Failed { name, error });
                    }
                    report.copied.push(wanted);
                    break None;
                }
                Err(stopped) => {
                    report.leftover |= stopped.leftover.is_some();
                    if stopped.error != AppError::NameTaken {
                        break Some(stopped.error);
                    }
                }
            }
        };
        match error {
            None => {}
            Some(AppError::Cancelled) => {
                report.cancelled = true;
                report.not_started = items.len() - at;
                break;
            }
            Some(error) => {
                report.failed.push(Failed { name, error });
                // If the folder is gone, every other item would fail too.
                if existing_folder(&folder).is_err() {
                    report.not_started = items.len() - at - 1;
                    break;
                }
            }
        }
    }
    Ok(report)
}

/// Copies that may have left something behind, for example because Foldr stopped.
#[derive(Debug, Default, Clone, Serialize, Deserialize)]
pub struct Unfinished {
    copies: Vec<Started>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
struct Started {
    id: String,
    folder: PathBuf,
    /// The folders that items are moved from. An original can be left there.
    #[serde(default)]
    sources: BTreeSet<PathBuf>,
    /// Leftovers the user wants to keep, so Foldr doesn't mention them again.
    #[serde(default)]
    kept: BTreeSet<PathBuf>,
}

/// A hidden folder that an earlier copy or move left.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Leftover {
    pub path: PathBuf,
    pub identity: Identity,
    /// It holds an original whose copy was finished, not an unfinished copy.
    pub original: bool,
}

impl Versioned for Unfinished {
    const VERSION: u32 = 1;
    const FILE: &'static str = "copies.json";
}

/// The folder that all these items are in.
fn shared_folder(items: &[Item]) -> Result<&Path> {
    let folder = items.first().and_then(|i| i.path.parent());
    folder
        .filter(|f| items.iter().all(|i| i.path.parent() == Some(f)))
        .ok_or(AppError::NotAllowed)
}

struct Running {
    cancel: Arc<AtomicBool>,
    answers: mpsc::Sender<Answer>,
}

/// Runs one group of copies at a time and remembers unfinished ones.
pub struct Copying {
    running: Mutex<Option<Running>>,
    stopped: Condvar,
    unfinished: Mutex<Store<Unfinished>>,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|e| e.into_inner())
}

/// Clears the running copy even if copying panics.
struct Finish<'a>(&'a Copying);
impl Drop for Finish<'_> {
    fn drop(&mut self) {
        *lock(&self.0.running) = None;
        self.0.stopped.notify_all();
    }
}

impl Copying {
    pub fn new(data: &Path) -> (Self, Option<Notice>) {
        let (unfinished, notice) = Store::load(data);
        let copying = Self {
            running: Mutex::default(),
            stopped: Condvar::new(),
            unfinished: Mutex::new(unfinished),
        };
        (copying, notice)
    }

    /// Do something that must not happen during a copy. No copy can start until it's done.
    pub fn while_idle<T>(&self, work: impl FnOnce() -> T) -> Result<T> {
        {
            let mut running = lock(&self.running);
            if running.is_some() {
                return Err(AppError::Busy);
            }
            *running = Some(Running {
                cancel: Arc::default(),
                answers: mpsc::channel().0,
            });
        }
        let _finish = Finish(self);
        Ok(work())
    }

    /// Copy or move items, and wait for `answer` when names are taken.
    pub fn run(
        &self,
        items: &[Item],
        folder: &Path,
        moving: bool,
        tell: &dyn Fn(Event),
    ) -> Result<Report> {
        let sources = items
            .iter()
            .filter(|_| moving)
            .filter_map(|i| Some(i.path.parent()?.to_path_buf()))
            .collect();
        self.start(folder, sources, |id, cancel, answered| {
            let ask = |event| {
                // An earlier second click must not answer this question.
                while answered.try_recv().is_ok() {}
                if cancel.load(Ordering::Relaxed) {
                    return Answer::Cancel;
                }
                tell(event);
                answered.recv().unwrap_or(Answer::Cancel)
            };
            copy_all(items, folder, moving, id, cancel, &ask, tell)
        })
    }

    /// Copy items beside themselves, under the next free names.
    pub fn duplicate(&self, items: &[Item], tell: &dyn Fn(Event)) -> Result<Report> {
        let folder = shared_folder(items)?;
        self.start(folder, BTreeSet::new(), |id, cancel, _| {
            let ask = |_| Answer::KeepBoth;
            copy_all(items, folder, false, id, cancel, &ask, tell)
        })
    }

    /// Put items into one new zip archive beside them. `name` is used if there are several.
    pub fn compress(&self, items: &[Item], name: &str, tell: &dyn Fn(Event)) -> Result<Report> {
        let folder = shared_folder(items)?;
        let name = match items {
            [only] => only.name(),
            _ => name.to_string(),
        };
        let archive = format!("{name}.zip");
        let paths: Vec<_> = items.iter().map(|i| (i.path.clone(), i.identity)).collect();
        self.make_one(folder, &archive, tell, |control| {
            compress(&paths, &archive, control)
        })
    }

    /// Extract a zip archive beside it.
    pub fn extract(&self, item: &Item, tell: &dyn Fn(Event)) -> Result<Report> {
        let folder = shared_folder(std::slice::from_ref(item))?;
        self.make_one(folder, &item.name(), tell, |control| {
            extract(&item.path, item.identity, control)
        })
    }

    /// Make one new item and report it like a copy.
    fn make_one(
        &self,
        folder: &Path,
        name: &str,
        tell: &dyn Fn(Event),
        work: impl FnOnce(&Control) -> std::result::Result<Archived, Stopped>,
    ) -> Result<Report> {
        self.start(folder, BTreeSet::new(), |id, cancel, _| {
            let last_told = Cell::new(None);
            let control = Control {
                id,
                cancel,
                report: &progress(name, (1, 1), &last_told, tell),
            };
            let mut report = Report::default();
            match work(&control) {
                Ok(made) => {
                    report.copied.push(made.name);
                    report.details_lost = made.details_lost;
                    report.leftover = made.leftover.is_some();
                }
                Err(Stopped { error, leftover }) => {
                    report.leftover = leftover.is_some();
                    if error == AppError::Cancelled {
                        report.cancelled = true;
                        report.not_started = 1;
                    } else {
                        let name = name.to_string();
                        report.failed.push(Failed { name, error });
                    }
                }
            }
            Ok(report)
        })
    }

    /// Run one job at a time, and remember it until nothing of it can be left behind.
    fn start(
        &self,
        folder: &Path,
        sources: BTreeSet<PathBuf>,
        work: impl FnOnce(&str, &AtomicBool, &mpsc::Receiver<Answer>) -> Result<Report>,
    ) -> Result<Report> {
        let (answers, answered) = mpsc::channel();
        let cancel = Arc::new(AtomicBool::new(false));
        {
            let mut running = lock(&self.running);
            if running.is_some() {
                return Err(AppError::Busy);
            }
            *running = Some(Running {
                cancel: cancel.clone(),
                answers,
            });
        }
        let _finish = Finish(self);
        let time = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map_or(0, |t| t.as_nanos());
        let started = Started {
            id: format!("{}-{time}", std::process::id()),
            folder: folder.to_path_buf(),
            sources,
            kept: BTreeSet::new(),
        };
        // If this can't be saved, copy anyway. A full startup disk must not stop a copy to
        // another disk. Then Foldr just can't find an unfinished copy later.
        self.change(|copies| copies.push(started.clone()));
        let result = work(&started.id, &cancel, &answered);
        if !result.as_ref().is_ok_and(|r| r.leftover || r.aside) {
            self.change(|copies| copies.retain(|c| *c != started));
        }
        result
    }

    fn change(&self, change: impl FnOnce(&mut Vec<Started>)) {
        let mut store = lock(&self.unfinished);
        let mut next = store.get().clone();
        change(&mut next.copies);
        let _ = store.save(next);
    }

    pub fn answer(&self, answer: Answer) {
        if let Some(running) = &*lock(&self.running) {
            let _ = running.answers.send(answer);
        }
    }

    pub fn cancel(&self) {
        if let Some(running) = &*lock(&self.running) {
            running.cancel.store(true, Ordering::Relaxed);
            // It may be waiting for an answer.
            let _ = running.answers.send(Answer::Cancel);
        }
    }

    /// Stop copying before Foldr quits, so the unfinished copy can be removed.
    pub fn stop(&self, wait: Duration) {
        self.cancel();
        let running = lock(&self.running);
        let _ = self
            .stopped
            .wait_timeout_while(running, wait, |r| r.is_some());
    }

    /// Hidden folders left by earlier copies. Forgets copies that left nothing, but not those on
    /// a disk that isn't connected.
    pub fn leftovers(&self) -> Vec<Leftover> {
        if lock(&self.unfinished).get().copies.is_empty() || lock(&self.running).is_some() {
            return Vec::new();
        }
        let mut found = Vec::new();
        let mut empty = Vec::new();
        for started in &lock(&self.unfinished).get().copies {
            let copies = (&started.folder, hidden_prefix(&started.id), false);
            let originals = started
                .sources
                .iter()
                .map(|folder| (folder, original_prefix(&started.id), true));
            let mut done = true;
            for (folder, prefix, original) in std::iter::once(copies).chain(originals) {
                let Ok(entries) = fs::read_dir(folder) else {
                    done = false;
                    continue;
                };
                for entry in entries.flatten() {
                    let ours = entry.file_name().to_string_lossy().starts_with(&prefix);
                    match fs::symlink_metadata(entry.path()) {
                        Ok(m) if ours && m.is_dir() && !started.kept.contains(&entry.path()) => {
                            done = false;
                            found.push(Leftover {
                                path: entry.path(),
                                identity: Identity::of(&m),
                                original,
                            });
                        }
                        _ => {}
                    }
                }
            }
            if done {
                empty.push(started.clone());
            }
        }
        if !empty.is_empty() {
            self.change(|copies| copies.retain(|c| !empty.contains(c)));
        }
        found
    }

    /// The user wants to keep these leftovers, so don't mention them again. The same job may have left
    /// something else on a disk that isn't connected, so its record stays until `leftovers` has checked it.
    pub fn forget(&self, leftovers: &[Leftover]) {
        self.change(|copies| {
            for job in copies {
                let (copy, original) = (hidden_prefix(&job.id), original_prefix(&job.id));
                for Leftover { path, .. } in leftovers {
                    let (Some(folder), Some(name)) = (path.parent(), path.file_name()) else {
                        continue;
                    };
                    let name = name.to_string_lossy();
                    if (folder == job.folder && name.starts_with(&copy))
                        || (job.sources.contains(folder) && name.starts_with(&original))
                    {
                        job.kept.insert(path.clone());
                    }
                }
            }
        });
    }
}

#[cfg(test)]
#[allow(clippy::disallowed_methods)]
mod tests {
    use super::*;
    use std::{cell::RefCell, os::unix::fs::symlink, thread};

    struct Folders {
        _dir: tempfile::TempDir,
        from: PathBuf,
        to: PathBuf,
    }

    fn folders() -> Folders {
        let dir = tempfile::tempdir().unwrap();
        let real = fs::canonicalize(dir.path()).unwrap();
        let (from, to) = (real.join("from"), real.join("to"));
        fs::create_dir(&from).unwrap();
        fs::create_dir(&to).unwrap();
        Folders {
            _dir: dir,
            from,
            to,
        }
    }

    fn item(path: PathBuf) -> Item {
        let identity = Identity::of(&fs::symlink_metadata(&path).unwrap());
        Item { path, identity }
    }

    impl Folders {
        fn items(&self, names: &[&str]) -> Vec<Item> {
            let make = |name: &&str| {
                let path = self.from.join(name);
                if !path.exists() {
                    fs::write(&path, format!("new {name}")).unwrap();
                }
                item(path)
            };
            names.iter().map(make).collect()
        }

        fn names(&self) -> Vec<String> {
            let mut names: Vec<_> = fs::read_dir(&self.to)
                .unwrap()
                .map(|e| e.unwrap().file_name().into_string().unwrap())
                .collect();
            names.sort();
            names
        }
    }

    /// Copy with one answer. Returns the questions too.
    fn run(f: &Folders, names: &[&str], answer: Answer) -> (Report, Vec<Event>) {
        let asked = RefCell::new(Vec::new());
        let ask = |event| {
            asked.borrow_mut().push(event);
            answer
        };
        let go = AtomicBool::new(false);
        let report = copy_all(&f.items(names), &f.to, false, "test", &go, &ask, &|_| {}).unwrap();
        (report, asked.into_inner())
    }

    #[test]
    fn nothing_else_runs_while_a_disk_is_ejected() {
        let dir = tempfile::tempdir().unwrap();
        let (copying, _) = Copying::new(dir.path());
        let inside = copying.while_idle(|| {
            let copy = copying.run(&[], dir.path(), false, &|_| {});
            (copy.err(), copying.while_idle(|| ()).err())
        });
        assert_eq!(inside, Ok((Some(AppError::Busy), Some(AppError::Busy))));
        assert_eq!(copying.while_idle(|| 1), Ok(1));
    }

    #[test]
    fn asks_once_and_never_replaces() {
        for answer in [Answer::Skip, Answer::KeepBoth, Answer::Cancel] {
            let f = folders();
            fs::write(f.to.join("b.txt"), "old").unwrap();
            symlink("/no/such/item", f.to.join("c")).unwrap();
            let (report, asked) = run(&f, &["a", "b.txt", "c"], answer);
            let conflict = Event::Conflict {
                name: "b.txt".into(),
                count: 2,
                items: 3,
            };
            assert_eq!(asked, [conflict]);
            assert_eq!(fs::read(f.to.join("b.txt")).unwrap(), b"old");
            assert!(f.to.join("c").is_symlink());
            let expected = match answer {
                Answer::Skip => Report {
                    copied: vec!["a".into()],
                    skipped: 2,
                    ..Report::default()
                },
                Answer::KeepBoth => Report {
                    copied: vec!["a".into(), "b 2.txt".into(), "c 2".into()],
                    ..Report::default()
                },
                Answer::Cancel => Report {
                    cancelled: true,
                    not_started: 3,
                    ..Report::default()
                },
            };
            assert_eq!(report, expected);
            assert_eq!(f.names().len(), 2 + report.copied.len());
        }
    }

    #[test]
    fn checks_pasted_paths() {
        let f = folders();
        let file = f.items(&["a"]).remove(0);
        symlink("/no/such/item", f.from.join("broken")).unwrap();
        symlink(&f.from, f.to.join("link")).unwrap();
        // The same item through a linked folder counts once. A link itself isn't followed.
        let paths = vec![
            file.path.clone(),
            f.to.join("link/a"),
            f.from.join("broken"),
        ];
        let items = pasted_items(paths).unwrap();
        let found: Vec<_> = items.iter().map(|i| i.path.clone()).collect();
        assert_eq!(found, [file.path.clone(), f.from.join("broken")]);
        assert_eq!(items[0].identity, file.identity);

        let error = |path: PathBuf| pasted_items(vec![file.path.clone(), path]).err();
        assert_eq!(
            pasted_items(Vec::new()).err(),
            Some(AppError::NothingToPaste)
        );
        assert_eq!(error("/".into()), Some(AppError::SpecialItem));
        assert_eq!(error("a".into()), Some(AppError::SpecialItem));
        assert_eq!(error(f.from.join("..")), Some(AppError::SpecialItem));
        assert_eq!(error(f.from.join("gone")), Some(AppError::Changed));
        assert_eq!(error(f.from.join("gone/a")), Some(AppError::Changed));
    }

    #[test]
    fn moves_items_from_several_folders_and_finds_what_is_left_in_each() {
        let f = folders();
        let other = f.to.with_file_name("other");
        fs::create_dir(&other).unwrap();
        fs::write(other.join("b"), "b").unwrap();
        let mut items = f.items(&["a"]);
        items.push(item(other.join("b")));
        let data = tempfile::tempdir().unwrap();
        let (copying, _) = Copying::new(data.path());
        let report = copying.run(&items, &f.to, true, &|_| {}).unwrap();
        assert_eq!(report.copied, ["a", "b"]);
        assert!(!f.from.join("a").exists() && !other.join("b").exists());

        let left = Started {
            id: "x".into(),
            folder: f.to.clone(),
            sources: [f.from.clone(), other.clone()].into(),
            kept: BTreeSet::new(),
        };
        copying.change(|copies| copies.push(left));
        for folder in [&f.from, &other] {
            fs::create_dir(folder.join(format!("{}1", original_prefix("x")))).unwrap();
        }
        // It must still know both folders after Foldr is opened again.
        let (copying, _) = Copying::new(data.path());
        let found = copying.leftovers();
        assert_eq!(found.iter().filter(|l| l.original).count(), 2);
        copying.forget(&found);
        assert!(copying.leftovers().is_empty());
    }

    #[test]
    fn keeps_both_in_the_same_folder() {
        let mut f = folders();
        f.to = f.from.clone();
        let (report, _) = run(&f, &["a.txt"], Answer::KeepBoth);
        assert_eq!(report.copied, ["a 2.txt"]);
        let (report, _) = run(&f, &["a.txt"], Answer::KeepBoth);
        assert_eq!(report.copied, ["a 3.txt"]);
        assert_eq!(f.names(), ["a 2.txt", "a 3.txt", "a.txt"]);
    }

    #[test]
    fn free_names_keep_extensions_and_fit() {
        let f = folders();
        fs::create_dir(f.from.join("v1.2")).unwrap();
        fs::create_dir(f.from.join("Tool.app")).unwrap();
        let long = format!("{}.txt", "ž".repeat(125));
        let names = ["v1.2", "Tool.app", ".env", "a.tar.gz", &long];
        let free: Vec<_> = f
            .items(&names)
            .iter()
            .map(|i| free_name(&i.name(), i.is_whole(), &f.to))
            .collect();
        assert_eq!(free[..4], ["v1.2 2", "Tool 2.app", ".env 2", "a.tar 2.gz"]);
        assert_eq!(free[4], format!("{} 2.txt", "ž".repeat(124)));
        assert!(free[4].len() <= crate::file_ops::LONGEST_NAME);
    }

    #[test]
    fn asks_again_when_a_name_is_taken_during_the_copy() {
        let f = folders();
        let asked = Cell::new(0);
        let ask = |_| {
            asked.set(asked.get() + 1);
            Answer::KeepBoth
        };
        // Another app takes the name when the copy starts.
        let tell = |_| fs::write(f.to.join("a"), "other").unwrap();
        let go = AtomicBool::new(false);
        let report = copy_all(&f.items(&["a"]), &f.to, false, "test", &go, &ask, &tell).unwrap();
        assert_eq!((report.copied, asked.get()), (vec!["a 2".into()], 1));
        assert_eq!(fs::read(f.to.join("a")).unwrap(), b"other");
        assert_eq!(fs::read(f.to.join("a 2")).unwrap(), b"new a");
    }

    #[test]
    fn one_failure_does_not_stop_the_others() {
        let f = folders();
        let items = f.items(&["a", "b", "c"]);
        fs::remove_file(f.from.join("b")).unwrap();
        let go = AtomicBool::new(false);
        let no = |_| panic!("no names are taken");
        let report = copy_all(&items, &f.to, false, "test", &go, &no, &|_| {}).unwrap();
        assert_eq!(report.copied, ["a", "c"]);
        let failed = Failed {
            name: "b".into(),
            error: AppError::Changed,
        };
        assert_eq!(report.failed, [failed]);

        fs::remove_dir_all(&f.to).unwrap();
        let gone = copy_all(&items, &f.to, false, "test", &go, &no, &|_| {});
        assert_eq!(gone, Err(AppError::NotFound));
    }

    #[test]
    fn only_one_group_runs_and_waiting_can_be_cancelled() {
        let f = folders();
        let items = f.items(&["a"]);
        fs::write(f.to.join("a"), "old").unwrap();
        let (copying, _) = Copying::new(&f.from.join("settings"));
        let (asked, question) = mpsc::channel();
        thread::scope(|s| {
            let first = s.spawn(|| {
                let asked = asked;
                copying.run(&items, &f.to, false, &|e| asked.send(e).unwrap())
            });
            assert!(matches!(question.recv().unwrap(), Event::Conflict { .. }));
            assert_eq!(copying.run(&[], &f.to, false, &|_| {}), Err(AppError::Busy));
            // Quitting also stops a copy that waits for an answer.
            copying.stop(Duration::from_secs(20));
            assert!(lock(&copying.running).is_none());
            assert!(first.join().unwrap().unwrap().cancelled);
        });
        // The next one can start.
        assert!(copying.run(&[], &f.to, false, &|_| {}).is_ok());
        assert_eq!(f.names(), ["a"]);
    }

    #[test]
    fn moves_items_and_never_replaces() {
        let f = folders();
        fs::write(f.to.join("b"), "old").unwrap();
        let go = AtomicBool::new(false);
        let run = |names: &[&str], to: &Path, answer| {
            copy_all(&f.items(names), to, true, "test", &go, &|_| answer, &|_| {})
        };
        let report = run(&["a", "b"], &f.to, Answer::Skip).unwrap();
        let expected = Report {
            copied: vec!["a".into()],
            skipped: 1,
            ..Report::default()
        };
        assert_eq!(report, expected);
        assert!(!f.from.join("a").exists() && f.from.join("b").exists());
        let report = run(&["b"], &f.to, Answer::KeepBoth).unwrap();
        assert_eq!(report.copied, ["b 2"]);
        assert_eq!(fs::read(f.to.join("b")).unwrap(), b"old");
        assert_eq!(fs::read(f.to.join("b 2")).unwrap(), b"new b");
        assert!(!f.from.join("b").exists());
        // Moving within a folder would only rename the item, so refuse it before asking.
        let same = run(&["c"], &f.from, Answer::KeepBoth);
        assert_eq!(same, Err(AppError::SameFolder));
        assert!(f.from.join("c").exists());
    }

    #[test]
    fn finds_an_original_that_was_left() {
        let f = folders();
        let data = f.from.join("settings");
        let (copying, _) = Copying::new(&data);
        copying.run(&f.items(&["a"]), &f.to, true, &|_| {}).unwrap();
        assert!(lock(&copying.unfinished).get().copies.is_empty());
        let started = Started {
            id: "1-2".into(),
            folder: f.to.join("disk that is off"),
            sources: [f.from.clone()].into(),
            kept: BTreeSet::new(),
        };
        copying.change(|c| c.push(started.clone()));
        let left = f.from.join(format!("{}0", original_prefix("1-2")));
        fs::create_dir(&left).unwrap();
        let (copying, _) = Copying::new(&data);
        let found = copying.leftovers();
        assert_eq!(found.len(), 1);
        assert!(found[0].original && found[0].path == left);
        // Keeping it says nothing about the other disk, which may have an unfinished copy.
        copying.forget(&found);
        let (copying, _) = Copying::new(&data);
        assert_eq!(copying.leftovers(), []);
        let copy = started.folder.join(format!("{}1", hidden_prefix("1-2")));
        fs::create_dir_all(&copy).unwrap();
        let found = copying.leftovers();
        assert_eq!(found.len(), 1);
        assert!(!found[0].original && found[0].path == copy);
        // After the last answer, nothing is left to remember.
        copying.forget(&found);
        assert_eq!(copying.leftovers(), []);
        assert!(lock(&copying.unfinished).get().copies.is_empty());
        assert!(left.exists() && copy.exists());
    }

    #[test]
    fn keeping_a_leftover_does_not_forget_another_job_in_that_folder() {
        let f = folders();
        let data = f.from.join("settings");
        let (copying, _) = Copying::new(&data);
        let job = |id: &str, folder: &Path, sources: &[&PathBuf]| Started {
            id: id.into(),
            folder: folder.to_path_buf(),
            sources: sources.iter().map(|s| s.to_path_buf()).collect(),
            kept: BTreeSet::new(),
        };
        let off = f.to.join("disk that is off");
        // One job copied into this folder. Another moved items from it to a disk that is off.
        let moved = job("3-4", &off, &[&f.to]);
        copying.change(|c| c.extend([job("1-2", &f.to, &[]), moved.clone()]));
        fs::create_dir(f.to.join(format!("{}0", hidden_prefix("1-2")))).unwrap();
        let found = copying.leftovers();
        assert_eq!(found.len(), 1);
        copying.forget(&found);

        let (copying, _) = Copying::new(&data);
        assert_eq!(copying.leftovers(), []);
        assert_eq!(lock(&copying.unfinished).get().copies, [moved]);
        // The disk is back.
        let left = off.join(format!("{}0", hidden_prefix("3-4")));
        fs::create_dir_all(&left).unwrap();
        let found = copying.leftovers();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].path, left);
    }

    #[test]
    fn reads_records_saved_by_earlier_versions() {
        let old = r#"{ "id": "1-2", "folder": "/a", "sources": ["/b"] }"#;
        let started: Started = serde_json::from_str(old).unwrap();
        assert!(started.kept.is_empty() && started.sources.len() == 1);
    }

    #[test]
    fn finds_what_an_unfinished_copy_left() {
        let f = folders();
        let data = f.from.join("settings");
        let (copying, _) = Copying::new(&data);
        copying
            .run(&f.items(&["a"]), &f.to, false, &|_| {})
            .unwrap();
        assert!(lock(&copying.unfinished).get().copies.is_empty());

        // As if Foldr stopped during a copy.
        let started = |folder: &str| Started {
            id: "1-2".into(),
            folder: f.to.join(folder),
            sources: BTreeSet::new(),
            kept: BTreeSet::new(),
        };
        copying.change(|c| c.extend([started(""), started("disk that is off")]));
        let left = f.to.join(format!("{}0", hidden_prefix("1-2")));
        fs::create_dir(&left).unwrap();
        fs::create_dir(f.to.join(format!("{}0", hidden_prefix("1-23")))).unwrap();

        let (copying, _) = Copying::new(&data);
        let found = copying.leftovers();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].path, left);
        // Keeping it means Foldr doesn't ask again, but it still remembers the other disk.
        copying.forget(&found);
        let (copying, _) = Copying::new(&data);
        assert_eq!(copying.leftovers(), []);
        let kept = lock(&copying.unfinished).get().copies.clone();
        assert_eq!(kept, [started("disk that is off")]);
    }

    /// Starts this test again as a separate process, and stops it by force in the middle of a copy.
    #[test]
    fn finds_the_copy_after_a_crash() {
        const FOLDER: &str = "FOLDR_TEST_CRASH";
        let hidden = |folder: &Path| {
            let names = fs::read_dir(folder).unwrap().flatten();
            let mut paths = names.map(|e| e.path());
            paths.find(|p| p.to_string_lossy().contains(".foldr-copy-"))
        };
        if let Some(folder) = std::env::var_os(FOLDER) {
            let folder = PathBuf::from(folder);
            let to = folder.join("to");
            let (copying, _) = Copying::new(&folder.join("settings"));
            let wait = |_| {
                while hidden(&to).is_some() {
                    thread::sleep(Duration::from_secs(1));
                }
            };
            let _ = copying.run(&[item(folder.join("from/a"))], &to, false, &wait);
            return;
        }
        let f = folders();
        f.items(&["a"]);
        let folder = f.from.parent().unwrap();
        let mut child = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "copying::tests::finds_the_copy_after_a_crash"])
            .env(FOLDER, folder)
            .stdout(std::process::Stdio::null())
            .spawn()
            .unwrap();
        let start = Instant::now();
        while hidden(&f.to).is_none() && start.elapsed() < Duration::from_secs(20) {
            thread::sleep(Duration::from_millis(5));
        }
        child.kill().unwrap();
        child.wait().unwrap();

        let (copying, _) = Copying::new(&folder.join("settings"));
        let found = copying.leftovers();
        assert_eq!(found.len(), 1);
        assert_eq!(Some(&found[0].path), hidden(&f.to).as_ref());
        assert_eq!(fs::read(f.from.join("a")).unwrap(), b"new a");
        assert!(!f.to.join("a").exists());
    }
}
