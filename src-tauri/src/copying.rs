//! Copies the selected items one by one: names, conflicts, progress and the result. The files
//! themselves are changed only in `file_ops`.
use crate::{
    browse::existing_folder,
    error::{AppError, Result},
    file_ops::copy::{can_copy_to, copy, hidden_prefix, Control, Progress, Step},
    platform,
    registry::Identity,
    store::{Notice, Store, Versioned},
};
use serde::{Deserialize, Serialize};
use std::{
    cell::Cell,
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
/// The longest file name on macOS disks.
const LONGEST_NAME: usize = 255;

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
        checking: bool,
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
    /// Names of the copies.
    pub copied: Vec<String>,
    pub skipped: usize,
    pub failed: Vec<Failed>,
    pub not_started: usize,
    pub cancelled: bool,
    /// Some copies lost details such as tags or permissions.
    pub details_lost: bool,
    /// A hidden folder with an unfinished copy is, or may still be, at the destination.
    pub leftover: bool,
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
}

/// A free name such as `notes 2.txt`. Copying still checks that it's free at the last moment.
fn free_name(item: &Item, folder: &Path) -> String {
    let name = item.name();
    // A dot in a folder's name doesn't start an extension, except for packages such as apps.
    let whole = fs::symlink_metadata(&item.path).is_ok_and(|m| m.is_dir())
        && !platform::is_package(&item.path);
    let dot = name.rfind('.').filter(|at| *at > 0 && !whole);
    let (stem, extension) = name.split_at(dot.unwrap_or(name.len()));
    let mut number = 2;
    loop {
        let end = format!(" {number}{extension}");
        let mut stem = stem;
        while stem.len() + end.len() > LONGEST_NAME && !stem.is_empty() {
            let last = stem.chars().next_back().map_or(0, char::len_utf8);
            stem = &stem[..stem.len() - last];
        }
        let free = format!("{stem}{end}");
        if fs::symlink_metadata(folder.join(&free)).is_err() {
            return free;
        }
        number += 1;
    }
}

/// Copy items into a folder. Items are independent: if one fails, the others are still copied.
/// `id` is part of the name of the hidden folders, so leftovers can be found later.
pub fn copy_all(
    items: &[Item],
    folder: &Path,
    id: &str,
    cancel: &AtomicBool,
    ask: &dyn Fn(Event) -> Answer,
    tell: &dyn Fn(Event),
) -> Result<Report> {
    let folder = existing_folder(folder)?;
    // Don't ask about names if nothing can be copied here.
    can_copy_to(&folder)?;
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
                    Answer::KeepBoth => wanted = free_name(item, &folder),
                    Answer::Cancel => continue,
                }
            }
            let on_progress = |p: Progress| {
                let now = Instant::now();
                if last_told
                    .get()
                    .is_some_and(|t| now.duration_since(t) < PROGRESS_EVERY)
                {
                    return;
                }
                last_told.set(Some(now));
                tell(Event::Progress {
                    name: name.clone(),
                    item: at + 1,
                    items: items.len(),
                    checking: p.step != Step::Copying,
                    done: p.done,
                    total: p.total,
                });
            };
            let control = Control {
                id,
                cancel,
                report: &on_progress,
            };
            match copy(&item.path, item.identity, &folder, &wanted, &control) {
                Ok(done) => {
                    report.details_lost |= !done.lost.is_empty();
                    report.leftover |= done.leftover.is_some();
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
}

impl Versioned for Unfinished {
    const VERSION: u32 = 1;
    const FILE: &'static str = "copies.json";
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

    /// Copy items, and wait for `answer` when names are taken.
    pub fn run(&self, items: &[Item], folder: &Path, tell: &dyn Fn(Event)) -> Result<Report> {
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
        };
        // If this can't be saved, copy anyway. A full startup disk must not stop a copy to
        // another disk. Then Foldr just can't find an unfinished copy later.
        self.change(|copies| copies.push(started.clone()));
        let ask = |event| {
            // An earlier second click must not answer this question.
            while answered.try_recv().is_ok() {}
            if cancel.load(Ordering::Relaxed) {
                return Answer::Cancel;
            }
            tell(event);
            answered.recv().unwrap_or(Answer::Cancel)
        };
        let result = copy_all(items, folder, &started.id, &cancel, &ask, tell);
        if !result.as_ref().is_ok_and(|r| r.leftover) {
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
    pub fn leftovers(&self) -> Vec<(PathBuf, Identity)> {
        if lock(&self.unfinished).get().copies.is_empty() || lock(&self.running).is_some() {
            return Vec::new();
        }
        let mut found = Vec::new();
        let mut empty = Vec::new();
        for started in &lock(&self.unfinished).get().copies {
            let Ok(entries) = fs::read_dir(&started.folder) else {
                continue;
            };
            let prefix = hidden_prefix(&started.id);
            let before = found.len();
            for entry in entries.flatten() {
                let ours = entry.file_name().to_string_lossy().starts_with(&prefix);
                match fs::symlink_metadata(entry.path()) {
                    Ok(m) if ours && m.is_dir() => found.push((entry.path(), Identity::of(&m))),
                    _ => {}
                }
            }
            if found.len() == before {
                empty.push(started.clone());
            }
        }
        if !empty.is_empty() {
            self.change(|copies| copies.retain(|c| !empty.contains(c)));
        }
        found
    }

    /// The user wants to keep these leftovers, so don't mention them again.
    pub fn forget(&self, leftovers: &[(PathBuf, Identity)]) {
        self.change(|copies| {
            copies.retain(|c| {
                !leftovers
                    .iter()
                    .any(|(path, _)| path.parent() == Some(&c.folder))
            });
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
        let report = copy_all(&f.items(names), &f.to, "test", &go, &ask, &|_| {}).unwrap();
        (report, asked.into_inner())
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
            .map(|i| free_name(i, &f.to))
            .collect();
        assert_eq!(free[..4], ["v1.2 2", "Tool 2.app", ".env 2", "a.tar 2.gz"]);
        assert_eq!(free[4], format!("{} 2.txt", "ž".repeat(124)));
        assert!(free[4].len() <= LONGEST_NAME);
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
        let report = copy_all(&f.items(&["a"]), &f.to, "test", &go, &ask, &tell).unwrap();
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
        let report = copy_all(&items, &f.to, "test", &go, &no, &|_| {}).unwrap();
        assert_eq!(report.copied, ["a", "c"]);
        let failed = Failed {
            name: "b".into(),
            error: AppError::Changed,
        };
        assert_eq!(report.failed, [failed]);

        fs::remove_dir_all(&f.to).unwrap();
        let gone = copy_all(&items, &f.to, "test", &go, &no, &|_| {});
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
                copying.run(&items, &f.to, &|e| asked.send(e).unwrap())
            });
            assert!(matches!(question.recv().unwrap(), Event::Conflict { .. }));
            assert_eq!(copying.run(&[], &f.to, &|_| {}), Err(AppError::Busy));
            // Quitting also stops a copy that waits for an answer.
            copying.stop(Duration::from_secs(20));
            assert!(lock(&copying.running).is_none());
            assert!(first.join().unwrap().unwrap().cancelled);
        });
        // The next one can start.
        assert!(copying.run(&[], &f.to, &|_| {}).is_ok());
        assert_eq!(f.names(), ["a"]);
    }

    #[test]
    fn finds_what_an_unfinished_copy_left() {
        let f = folders();
        let data = f.from.join("settings");
        let (copying, _) = Copying::new(&data);
        copying.run(&f.items(&["a"]), &f.to, &|_| {}).unwrap();
        assert!(lock(&copying.unfinished).get().copies.is_empty());

        // As if Foldr stopped during a copy.
        let started = |folder: &str| Started {
            id: "1-2".into(),
            folder: f.to.join(folder),
        };
        copying.change(|c| c.extend([started(""), started("disk that is off")]));
        let left = f.to.join(format!("{}0", hidden_prefix("1-2")));
        fs::create_dir(&left).unwrap();
        fs::create_dir(f.to.join(format!("{}0", hidden_prefix("1-23")))).unwrap();

        let (copying, _) = Copying::new(&data);
        let found = copying.leftovers();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].0, left);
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
            let _ = copying.run(&[item(folder.join("from/a"))], &to, &wait);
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
        assert_eq!(Some(&found[0].0), hidden(&f.to).as_ref());
        assert_eq!(fs::read(f.from.join("a")).unwrap(), b"new a");
        assert!(!f.to.join("a").exists());
    }
}
