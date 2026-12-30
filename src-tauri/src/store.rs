//! Safe saving for Foldr's own settings. Only this module and `file_ops` may change files.
#![allow(clippy::disallowed_methods)]

use crate::error::{AppError, Result};
use serde::{de::DeserializeOwned, Serialize};
use std::{
    fs::{self, File, TryLockError},
    io::{self, Write},
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

pub trait Versioned: Serialize + DeserializeOwned + Default + Clone {
    /// An older Foldr doesn't touch a file with a higher version, so raise this only for changes that it
    /// must not read or save. It can already read a file with new fields or new choices.
    const VERSION: u32;
    const FILE: &'static str;
}

/// Holds a settings folder for one open copy of Foldr.
pub struct FolderLock {
    _file: Option<File>,
}

const LOCK_FILE: &str = "foldr.lock";

/// Take the settings folder before reading or saving anything in it. Two open copies would overwrite each
/// other's settings. Returns nothing if another copy has it. macOS frees it when that copy closes, even
/// after a crash.
pub fn lock_folder(folder: &Path) -> Option<FolderLock> {
    let open = || {
        fs::create_dir_all(folder)?;
        File::options()
            .create(true)
            .truncate(false)
            .write(true)
            .open(folder.join(LOCK_FILE))
    };
    let locked = open().map(|file| (file.try_lock(), file));
    match locked {
        Ok((Ok(()), file)) => Some(FolderLock { _file: Some(file) }),
        Ok((Err(TryLockError::WouldBlock), _)) => None,
        // For example, on a full disk. Foldr must still open, even if it can't save its settings.
        Ok((Err(TryLockError::Error(_)), _)) | Err(_) => Some(FolderLock { _file: None }),
    }
}

/// Something to tell the user after loading settings.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "code", content = "file", rename_all = "camelCase")]
pub enum Notice {
    /// The file was damaged, so the last backup was used.
    Recovered(&'static str),
    /// The file was damaged and there was no usable backup. A copy of the damaged file was kept.
    Reset(&'static str),
    /// The file can't be read or comes from a newer Foldr version. It won't be overwritten.
    Locked(&'static str),
}

pub struct Store<T> {
    path: PathBuf,
    value: T,
    locked: bool,
    /// Never replace a good backup with a damaged file.
    main_is_good: bool,
}

enum Read<T> {
    Good(T),
    Missing,
    Damaged,
    Locked,
}

fn read<T: Versioned>(path: &Path) -> Read<T> {
    let bytes = match fs::read(path) {
        Ok(b) => b,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Read::Missing,
        Err(_) => return Read::Locked,
    };
    let Ok(json) = serde_json::from_slice::<serde_json::Value>(&bytes) else {
        return Read::Damaged;
    };
    match json.get("version").and_then(serde_json::Value::as_u64) {
        Some(v) if v > u64::from(T::VERSION) => Read::Locked,
        Some(v) if v == u64::from(T::VERSION) => {
            serde_json::from_value(json).map_or(Read::Damaged, Read::Good)
        }
        // Version 1 is the first format, so there are no older files to convert yet.
        _ => Read::Damaged,
    }
}

fn sync_folder(path: &Path) -> io::Result<()> {
    File::open(path.parent().unwrap_or(Path::new("/")))?.sync_all()
}

/// Read one saved file without changing anything. Anything that can't be used gives the default.
pub fn peek<T: Versioned>(folder: &Path) -> T {
    match read(&folder.join(T::FILE)) {
        Read::Good(value) => value,
        Read::Missing | Read::Damaged | Read::Locked => T::default(),
    }
}

impl<T: Versioned> Store<T> {
    pub fn load(folder: &Path) -> (Self, Option<Notice>) {
        let path = folder.join(T::FILE);
        let store = |value, locked, main_is_good| Self {
            path: path.clone(),
            value,
            locked,
            main_is_good,
        };
        let main = read::<T>(&path);
        match main {
            Read::Good(value) => return (store(value, false, true), None),
            Read::Locked => {
                return (
                    store(T::default(), true, false),
                    Some(Notice::Locked(T::FILE)),
                )
            }
            Read::Damaged if keep_damaged(&path).is_err() => {
                // If a copy can't be kept, leave the damaged file alone.
                return (
                    store(T::default(), true, false),
                    Some(Notice::Locked(T::FILE)),
                );
            }
            Read::Damaged | Read::Missing => {}
        }
        match read::<T>(&path.with_extension("bak")) {
            Read::Good(value) => (store(value, false, false), Some(Notice::Recovered(T::FILE))),
            Read::Locked => (
                store(T::default(), true, false),
                Some(Notice::Locked(T::FILE)),
            ),
            // A first launch has neither file. This isn't an error.
            Read::Missing if matches!(main, Read::Missing) => {
                (store(T::default(), false, false), None)
            }
            Read::Missing | Read::Damaged => (
                store(T::default(), false, false),
                Some(Notice::Reset(T::FILE)),
            ),
        }
    }

    pub fn get(&self) -> &T {
        &self.value
    }

    /// Check this before saving another file that depends on this one.
    pub fn check_unlocked(&self) -> Result<()> {
        if self.locked {
            return Err(AppError::SettingsLocked);
        }
        Ok(())
    }

    /// Save to disk first. If saving fails, the current value doesn't change.
    pub fn save(&mut self, value: T) -> Result<()> {
        self.check_unlocked()?;
        self.write(&value).map_err(|_| AppError::SaveFailed)?;
        self.value = value;
        self.main_is_good = true;
        Ok(())
    }

    fn write(&self, value: &T) -> io::Result<()> {
        let mut json = serde_json::to_value(value)?;
        json["version"] = T::VERSION.into();
        if let Some(folder) = self.path.parent() {
            fs::create_dir_all(folder)?;
        }
        let new = self.path.with_extension("new");
        let mut file = File::create(&new)?;
        file.write_all(&serde_json::to_vec_pretty(&json)?)?;
        file.sync_all()?;
        if self.main_is_good && self.path.exists() {
            let backup = self.path.with_extension("bak.new");
            fs::copy(&self.path, &backup)?;
            File::open(&backup)?.sync_all()?;
            fs::rename(&backup, self.path.with_extension("bak"))?;
        }
        fs::rename(&new, &self.path)?;
        sync_folder(&self.path)
    }
}

/// Keep a copy of a damaged file, never replacing an earlier copy.
/// The file stays damaged until the next save, so don't copy it again each time Foldr opens.
fn keep_damaged(path: &Path) -> io::Result<()> {
    let bytes = fs::read(path)?;
    if has_copy(path, &bytes) {
        return Ok(());
    }
    let time = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_nanos());
    let copy = path.with_extension(format!("damaged-{time}.json"));
    let mut file = File::create_new(copy)?;
    file.write_all(&bytes)?;
    file.sync_all()
}

fn has_copy(path: &Path, bytes: &[u8]) -> bool {
    let (Some(folder), Some(stem)) = (path.parent(), path.file_stem()) else {
        return false;
    };
    let start = format!("{}.damaged-", stem.to_string_lossy());
    fs::read_dir(folder)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.file_name().to_string_lossy().starts_with(&start))
        .any(|e| fs::read(e.path()).is_ok_and(|copy| copy == bytes))
}

/// Tries again for a while after a lock was freed. A program that another test is starting can hold a
/// copy of it for a moment.
#[cfg(test)]
pub fn once_free<T>(open: impl Fn() -> Option<T>) -> Option<T> {
    let start = std::time::Instant::now();
    loop {
        let found = open();
        if found.is_some() || start.elapsed().as_secs() >= 10 {
            return found;
        }
        std::thread::sleep(std::time::Duration::from_millis(5));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde::Deserialize;
    use std::{
        thread,
        time::{Duration, Instant},
    };

    #[derive(Debug, Default, Clone, PartialEq, Serialize, Deserialize)]
    struct Data {
        name: String,
    }
    impl Versioned for Data {
        const VERSION: u32 = 1;
        const FILE: &'static str = "data.json";
    }
    fn data(name: &str) -> Data {
        Data { name: name.into() }
    }
    fn damaged_copies(dir: &Path) -> usize {
        let names = fs::read_dir(dir)
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap());
        names.filter(|n| n.starts_with("data.damaged-")).count()
    }

    /// Starts this test again as a separate process, which holds the folder until it's stopped by force.
    #[test]
    fn only_one_process_has_the_folder() {
        const FOLDER: &str = "FOLDR_TEST_LOCK";
        if let Some(folder) = std::env::var_os(FOLDER) {
            let folder = PathBuf::from(folder);
            let _lock = lock_folder(&folder).unwrap();
            File::create(folder.join("ready")).unwrap();
            thread::sleep(Duration::from_secs(60));
            return;
        }
        let dir = tempfile::tempdir().unwrap();
        // The first launch has no folder yet.
        let folder = dir.path().join("new/folder");
        let mut other = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "store::tests::only_one_process_has_the_folder"])
            .env(FOLDER, &folder)
            .stdout(std::process::Stdio::null())
            .spawn()
            .unwrap();
        let start = Instant::now();
        while !folder.join("ready").exists() && start.elapsed() < Duration::from_secs(20) {
            thread::sleep(Duration::from_millis(5));
        }
        let refused = lock_folder(&folder).is_none();
        let elsewhere = lock_folder(dir.path()).is_some();
        other.kill().unwrap();
        other.wait().unwrap();
        assert!(folder.join("ready").exists() && refused && elsewhere);
        // Nothing has to be cleaned up after a crash.
        let lock = lock_folder(&folder);
        assert!(lock.is_some() && lock_folder(&folder).is_none());
        drop(lock);
        assert!(once_free(|| lock_folder(&folder)).is_some());
    }

    #[test]
    fn a_folder_that_cannot_be_locked_does_not_stop_foldr() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("file");
        fs::write(&file, "").unwrap();
        assert!(lock_folder(&file).is_some());
    }

    #[test]
    fn peeking_changes_nothing() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(peek::<Data>(dir.path()), data(""));
        fs::write(dir.path().join("data.json"), "{ cut off").unwrap();
        assert_eq!(peek::<Data>(dir.path()), data(""));
        assert_eq!(damaged_copies(dir.path()), 0);
        Store::<Data>::load(dir.path()).0.save(data("one")).unwrap();
        assert_eq!(peek::<Data>(dir.path()), data("one"));
    }

    #[test]
    fn saves_and_loads() {
        let dir = tempfile::tempdir().unwrap();
        let folder = dir.path().join("new/folder");
        let (mut store, notice) = Store::<Data>::load(&folder);
        assert_eq!((store.get(), notice), (&data(""), None));
        store.save(data("one")).unwrap();
        let (loaded, notice) = Store::<Data>::load(&folder);
        assert_eq!((loaded.get(), notice), (&data("one"), None));
        assert!(!folder.join("data.new").exists());
    }

    #[test]
    fn recovers_a_damaged_file_from_its_backup() {
        let dir = tempfile::tempdir().unwrap();
        let (mut store, _) = Store::<Data>::load(dir.path());
        store.save(data("one")).unwrap();
        store.save(data("two")).unwrap();
        fs::write(dir.path().join("data.json"), "{ cut off").unwrap();

        let (mut store, notice) = Store::<Data>::load(dir.path());
        assert_eq!(
            (store.get(), notice),
            (&data("one"), Some(Notice::Recovered("data.json")))
        );
        assert_eq!(damaged_copies(dir.path()), 1);
        // The first save must not replace the good backup with the damaged file.
        store.save(data("three")).unwrap();
        assert!(fs::read_to_string(dir.path().join("data.bak"))
            .unwrap()
            .contains("one"));
    }

    #[test]
    fn recovers_if_only_the_backup_remains() {
        let dir = tempfile::tempdir().unwrap();
        let (mut store, _) = Store::<Data>::load(dir.path());
        store.save(data("one")).unwrap();
        store.save(data("two")).unwrap();
        fs::remove_file(dir.path().join("data.json")).unwrap();
        let (store, notice) = Store::<Data>::load(dir.path());
        assert_eq!(
            (store.get(), notice),
            (&data("one"), Some(Notice::Recovered("data.json")))
        );
    }

    #[test]
    fn keeps_damaged_files_when_there_is_no_backup() {
        let dir = tempfile::tempdir().unwrap();
        for (n, bad) in ["", "[]", r#"{"version":0,"name":"x"}"#, r#"{"version":1}"#]
            .iter()
            .enumerate()
        {
            fs::write(dir.path().join("data.json"), bad).unwrap();
            let (store, notice) = Store::<Data>::load(dir.path());
            assert_eq!(
                (store.get(), notice),
                (&data(""), Some(Notice::Reset("data.json"))),
                "{bad}"
            );
            assert_eq!(damaged_copies(dir.path()), n + 1);
            // Opening Foldr again before anything is saved doesn't add another copy.
            Store::<Data>::load(dir.path());
            assert_eq!(damaged_copies(dir.path()), n + 1);
        }
    }

    #[test]
    fn never_overwrites_a_newer_format() {
        let dir = tempfile::tempdir().unwrap();
        let newer = r#"{"version":2,"name":"future","extra":true}"#;
        for file in ["data.json", "data.bak"] {
            fs::write(dir.path().join(file), newer).unwrap();
            let (mut store, notice) = Store::<Data>::load(dir.path());
            assert_eq!(notice, Some(Notice::Locked("data.json")), "{file}");
            assert_eq!(store.save(data("old")), Err(AppError::SettingsLocked));
            assert_eq!(fs::read_to_string(dir.path().join(file)).unwrap(), newer);
            fs::remove_file(dir.path().join(file)).unwrap();
        }
    }

    #[test]
    fn a_failed_save_changes_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let (mut store, _) = Store::<Data>::load(dir.path());
        store.save(data("one")).unwrap();
        // A folder with this name makes writing the new file fail.
        fs::create_dir(dir.path().join("data.new")).unwrap();
        assert_eq!(store.save(data("two")), Err(AppError::SaveFailed));
        assert_eq!(store.get(), &data("one"));
        assert_eq!(Store::<Data>::load(dir.path()).0.get(), &data("one"));
    }
}
