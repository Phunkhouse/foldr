//! Safe saving for Foldr's own settings. Only this module and `file_ops` may change files.
#![allow(clippy::disallowed_methods)]

use crate::error::{AppError, Result};
use serde::{de::DeserializeOwned, Serialize};
use std::{
    fs::{self, File},
    io::{self, Write},
    path::{Path, PathBuf},
    time::{SystemTime, UNIX_EPOCH},
};

pub trait Versioned: Serialize + DeserializeOwned + Default + Clone {
    const VERSION: u32;
    const FILE: &'static str;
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

#[cfg(test)]
mod tests {
    use super::*;
    use serde::Deserialize;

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
