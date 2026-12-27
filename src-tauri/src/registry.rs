//! Temporary IDs for the UI, so it never has to send back a path.
use crate::error::{AppError, Result};
use std::{
    collections::HashMap,
    fs,
    os::unix::fs::MetadataExt,
    path::{Path, PathBuf},
    sync::Mutex,
};

/// Identifies a file or folder even if its name is reused.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Identity {
    pub dev: u64,
    pub ino: u64,
}

impl Identity {
    pub fn of(m: &fs::Metadata) -> Self {
        Self {
            dev: m.dev(),
            ino: m.ino(),
        }
    }

    /// Check that this is still the item at this path.
    pub fn check(self, path: &Path) -> Result<()> {
        match fs::symlink_metadata(path) {
            Ok(m) if Self::of(&m) == self => Ok(()),
            Ok(_) => Err(AppError::Changed),
            Err(e) => match AppError::from(e) {
                AppError::NotFound => Err(AppError::Changed),
                other => Err(other),
            },
        }
    }
}

#[derive(Debug, Clone)]
enum Handle {
    /// A location to browse. It may be missing, for example if its disk isn't connected.
    Place(PathBuf),
    /// An item listed in a pane. It must still be the same item when it's used.
    Entry {
        path: PathBuf,
        identity: Identity,
        slot: u8,
        list: u64,
    },
}

#[derive(Default)]
struct Listed {
    /// Counts how many times the pane has been listed.
    count: u64,
    request: u64,
}

#[derive(Default)]
struct Inner {
    next: u64,
    /// Each pane's newest list.
    lists: HashMap<u8, Listed>,
    handles: HashMap<u64, Handle>,
    places: HashMap<PathBuf, u64>,
}

impl Inner {
    fn add(&mut self, handle: Handle) -> u64 {
        self.next += 1;
        self.handles.insert(self.next, handle);
        self.next
    }
}

#[derive(Default)]
pub struct Registry(Mutex<Inner>);

impl Registry {
    fn lock(&self) -> std::sync::MutexGuard<'_, Inner> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// The same location always gets the same ID while Foldr is running. These IDs are kept until
    /// Foldr quits, because there is only one for each folder the user visits and its parents.
    pub fn place(&self, path: &Path) -> u64 {
        let mut inner = self.lock();
        if let Some(id) = inner.places.get(path) {
            return *id;
        }
        let id = inner.add(Handle::Place(path.to_path_buf()));
        inner.places.insert(path.to_path_buf(), id);
        id
    }

    pub fn place_path(&self, id: u64) -> Result<PathBuf> {
        match self.lock().handles.get(&id) {
            Some(Handle::Place(path)) => Ok(path.clone()),
            _ => Err(AppError::Changed),
        }
    }

    /// Add IDs for a pane's new list. The previous list's IDs still work until the UI shows the new one.
    /// A slow folder can finish after a newer request. Then its IDs never work, and the newer list stays.
    pub fn replace_entries(
        &self,
        slot: u8,
        request: u64,
        items: impl Iterator<Item = (PathBuf, Identity)>,
    ) -> Vec<u64> {
        let mut inner = self.lock();
        let newest = inner.lists.entry(slot).or_default();
        if request < newest.request {
            return items
                .map(|_| {
                    inner.next += 1;
                    inner.next
                })
                .collect();
        }
        newest.request = request;
        newest.count += 1;
        let list = newest.count;
        inner.handles.retain(|_, h| !matches!(h, Handle::Entry { slot: s, list: l, .. } if *s == slot && *l + 1 < list));
        items
            .map(|(path, identity)| {
                inner.add(Handle::Entry {
                    path,
                    identity,
                    slot,
                    list,
                })
            })
            .collect()
    }

    /// Get an item as it was listed. Check its identity right before using it.
    pub fn entry(&self, id: u64) -> Result<(PathBuf, Identity)> {
        match self.lock().handles.get(&id) {
            Some(Handle::Entry { path, identity, .. }) => Ok((path.clone(), *identity)),
            _ => Err(AppError::Changed),
        }
    }

    /// Get an item's path only if it's still the item that was listed.
    pub fn entry_path(&self, id: u64) -> Result<PathBuf> {
        let (path, identity) = self.entry(id)?;
        identity.check(&path)?;
        Ok(path)
    }
}

#[cfg(test)]
#[allow(clippy::disallowed_methods)]
mod tests {
    use super::*;

    fn entry(path: &Path) -> (PathBuf, Identity) {
        (
            path.to_path_buf(),
            Identity::of(&fs::symlink_metadata(path).unwrap()),
        )
    }

    #[test]
    fn rejects_a_different_item_with_the_same_name() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.txt");
        fs::write(&file, "old").unwrap();
        let registry = Registry::default();
        let id = registry.replace_entries(0, 1, [entry(&file)].into_iter())[0];
        assert_eq!(registry.entry_path(id), Ok(file.clone()));

        let other = dir.path().join("b.txt");
        fs::write(&other, "new").unwrap();
        fs::rename(&other, &file).unwrap();
        assert_eq!(registry.entry_path(id), Err(AppError::Changed));
        fs::remove_file(&file).unwrap();
        assert_eq!(registry.entry_path(id), Err(AppError::Changed));
    }

    #[test]
    fn each_pane_has_its_own_ids() {
        let dir = tempfile::tempdir().unwrap();
        let registry = Registry::default();
        let left = registry.replace_entries(0, 1, [entry(dir.path())].into_iter())[0];
        let right = registry.replace_entries(1, 1, [entry(dir.path())].into_iter())[0];
        registry.replace_entries(0, 1, std::iter::empty());
        assert!(
            registry.entry_path(left).is_ok(),
            "the previous list must still work"
        );
        registry.replace_entries(0, 1, std::iter::empty());
        assert_eq!(registry.entry_path(left), Err(AppError::Changed));
        assert!(registry.entry_path(right).is_ok());
    }

    #[test]
    fn late_lists_do_not_replace_a_newer_one() {
        let registry = Registry::default();
        let list = |slot, request| {
            let found = [entry(Path::new("/"))].into_iter();
            registry.replace_entries(slot, request, found)[0]
        };
        // The user left two slow folders, and they finish after the third.
        let shown = list(0, 3);
        let late = [list(0, 1), list(0, 2)];
        assert!(registry.entry_path(shown).is_ok());
        for id in late {
            assert_eq!(registry.entry_path(id), Err(AppError::Changed));
        }
        assert!(late[0] != shown && late[1] != shown && late[0] != late[1]);
        // The other pane has its own order, and newer lists still replace this one.
        assert!(registry.entry_path(list(1, 1)).is_ok());
        assert!(registry.entry_path(list(0, 4)).is_ok());
        assert!(registry.entry_path(list(0, 5)).is_ok());
        assert_eq!(registry.entry_path(shown), Err(AppError::Changed));
    }

    #[test]
    fn unknown_and_mismatched_ids_are_rejected() {
        let registry = Registry::default();
        let place = registry.place(Path::new("/"));
        assert_eq!(registry.place(Path::new("/")), place);
        assert_eq!(registry.entry_path(place), Err(AppError::Changed));
        assert_eq!(registry.place_path(place + 100), Err(AppError::Changed));
        let entry = registry.replace_entries(0, 1, [entry(Path::new("/"))].into_iter())[0];
        assert_eq!(registry.place_path(entry), Err(AppError::Changed));
    }
}
