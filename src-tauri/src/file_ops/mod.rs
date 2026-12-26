//! The only code that may change the user's files. Nothing here replaces an existing item.
#![allow(clippy::disallowed_methods)]

#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "macos")]
use macos::{move_to_trash, rename_without_replacing};

use crate::{
    browse::existing_folder,
    error::{explain, AppError, Result},
    registry::Identity,
};
use std::{fs, path::Path};

/// macOS checks the length and any extra limits of the disk.
fn check_name(name: &str) -> Result<()> {
    if name.trim().is_empty() {
        return Err(AppError::NameRequired);
    }
    if name == "." || name == ".." || name.contains(['/', '\0']) {
        return Err(AppError::NameInvalid);
    }
    Ok(())
}

pub fn create_folder(parent: &Path, name: &str) -> Result<()> {
    check_name(name)?;
    let path = existing_folder(parent)?.join(name);
    fs::create_dir(&path).map_err(|e| explain(parent, AppError::from_change(e)))
}

/// Rename an item in its folder. If a disk can't do this without a risk of replacing something,
/// nothing changes. Never fall back to a normal rename.
pub fn rename(path: &Path, name: &str) -> Result<()> {
    check_name(name)?;
    let (Some(parent), Some(old)) = (path.parent(), path.file_name()) else {
        return Err(AppError::NotAllowed);
    };
    if old == name {
        return Ok(());
    }
    let parent = existing_folder(parent)?;
    rename_without_replacing(&parent.join(old), &parent.join(name)).map_err(|e| {
        match AppError::from_change(e) {
            // The item was there a moment ago.
            AppError::NotFound => explain(path, AppError::Changed),
            other => other,
        }
    })
}

/// Move an item to the Trash. If that fails, never delete the item instead.
///
/// macOS takes a path. If another app replaces the item right after the check, that other item goes
/// to the Trash, where the user can still get it back.
pub fn trash(path: &Path, identity: Identity) -> Result<()> {
    identity.check(path).map_err(|e| {
        if e == AppError::Changed {
            explain(path, e)
        } else {
            e
        }
    })?;
    let moved = move_to_trash(path);
    // Report what is on the disk, whatever macOS says.
    match (moved, identity.check(path)) {
        (Ok(()), Ok(())) => Err(AppError::TrashFailed),
        (Ok(()), Err(_)) => Ok(()),
        (Err(e), Ok(())) => Err(e),
        (Err(_), Err(_)) => Err(explain(path, AppError::WhereUnknown)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        ffi::OsString,
        os::unix::fs::{symlink, MetadataExt, PermissionsExt},
        path::PathBuf,
        process::Command,
        sync::Barrier,
        thread,
    };

    fn names(folder: &Path) -> Vec<OsString> {
        let mut names: Vec<_> = fs::read_dir(folder)
            .unwrap()
            .map(|e| e.unwrap().file_name())
            .collect();
        names.sort();
        names
    }

    #[test]
    fn creates_a_folder_but_never_replaces_anything() {
        let dir = tempfile::tempdir().unwrap();
        create_folder(dir.path(), "Work 2026").unwrap();
        assert!(dir.path().join("Work 2026").is_dir());

        fs::write(dir.path().join("notes"), "keep").unwrap();
        symlink("/no/such/item", dir.path().join("link")).unwrap();
        for taken in ["Work 2026", "notes", "link"] {
            assert_eq!(create_folder(dir.path(), taken), Err(AppError::NameTaken));
        }
        assert_eq!(fs::read(dir.path().join("notes")).unwrap(), b"keep");
        assert_eq!(
            create_folder(&dir.path().join("gone"), "x"),
            Err(AppError::NotFound)
        );
        assert_eq!(
            create_folder(Path::new("/Volumes/No Such Disk 42"), "x"),
            Err(AppError::DiskOff("No Such Disk 42".into()))
        );
    }

    #[test]
    fn rejects_names_that_could_lead_elsewhere() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.txt");
        fs::write(&file, "keep").unwrap();
        let long = "a".repeat(256);
        for (name, error) in [
            ("", AppError::NameRequired),
            ("  ", AppError::NameRequired),
            (".", AppError::NameInvalid),
            ("..", AppError::NameInvalid),
            ("../b", AppError::NameInvalid),
            ("/tmp/b", AppError::NameInvalid),
            ("a\0b", AppError::NameInvalid),
            (&long, AppError::NameTooLong),
        ] {
            assert_eq!(rename(&file, name), Err(error.clone()), "{name:?}");
            assert_eq!(create_folder(dir.path(), name), Err(error), "{name:?}");
        }
        assert_eq!(names(dir.path()), ["a.txt"]);
    }

    #[test]
    fn renames_files_folders_and_links_in_place() {
        let dir = tempfile::tempdir().unwrap();
        let at = |name: &str| dir.path().join(name);
        fs::write(at("a.txt"), "a").unwrap();
        fs::create_dir(at("Folder")).unwrap();
        fs::write(at("Folder/inside"), "b").unwrap();
        symlink("a.txt", at("link")).unwrap();

        let before = fs::metadata(at("a.txt")).unwrap().ino();
        rename(&at("a.txt"), "Žluťoučký kůň.txt").unwrap();
        assert_eq!(fs::metadata(at("Žluťoučký kůň.txt")).unwrap().ino(), before);
        rename(&at("Folder"), "Other").unwrap();
        assert_eq!(fs::read(at("Other/inside")).unwrap(), b"b");
        // This renames the link, not the file it leads to.
        rename(&at("link"), "link 2").unwrap();
        assert_eq!(fs::read_link(at("link 2")).unwrap(), Path::new("a.txt"));

        rename(&at("Other"), "Other").unwrap();
        assert_eq!(rename(&at("gone"), "x"), Err(AppError::Changed));
    }

    #[test]
    fn rename_never_replaces_anything() {
        let dir = tempfile::tempdir().unwrap();
        let at = |name: &str| dir.path().join(name);
        fs::write(at("a"), "a").unwrap();
        fs::write(at("file"), "keep").unwrap();
        fs::create_dir(at("empty folder")).unwrap();
        symlink("/no/such/item", at("broken link")).unwrap();
        for taken in ["file", "empty folder", "broken link"] {
            assert_eq!(rename(&at("a"), taken), Err(AppError::NameTaken));
        }
        assert_eq!(fs::read(at("a")).unwrap(), b"a");
        assert_eq!(fs::read(at("file")).unwrap(), b"keep");
        assert!(fs::symlink_metadata(at("broken link"))
            .unwrap()
            .is_symlink());
    }

    #[test]
    fn a_name_taken_at_the_last_moment_is_safe() {
        let dir = tempfile::tempdir().unwrap();
        let (mut renamed, mut refused) = (0, 0);
        for n in 0..500 {
            let (from, to) = (
                dir.path().join(format!("{n}-from")),
                dir.path().join(format!("{n}-to")),
            );
            fs::write(&from, "mine").unwrap();
            let start = Barrier::new(2);
            let (result, created) = thread::scope(|s| {
                let other = s.spawn(|| {
                    start.wait();
                    fs::File::create_new(&to).is_ok()
                });
                start.wait();
                (rename(&from, &format!("{n}-to")), other.join().unwrap())
            });
            match result {
                Ok(()) => {
                    assert!(!created);
                    assert_eq!(fs::read(&to).unwrap(), b"mine");
                    renamed += 1;
                }
                Err(e) => {
                    assert_eq!((e, created), (AppError::NameTaken, true));
                    assert_eq!(fs::read(&from).unwrap(), b"mine");
                    refused += 1;
                }
            }
        }
        assert_eq!(renamed + refused, 500);
    }

    #[test]
    fn changes_only_letter_case_or_accents_in_place() {
        let dir = tempfile::tempdir().unwrap();
        fs::write(dir.path().join("report.txt"), "a").unwrap();
        rename(&dir.path().join("report.txt"), "Report.TXT").unwrap();
        assert_eq!(names(dir.path()), ["Report.TXT"]);
        assert_eq!(fs::read(dir.path().join("Report.TXT")).unwrap(), b"a");

        // The same name as another item, except for case, is still taken.
        fs::write(dir.path().join("b"), "b").unwrap();
        assert_eq!(
            rename(&dir.path().join("b"), "REPORT.txt"),
            Err(AppError::NameTaken)
        );
        // An accented letter can be stored in two ways.
        fs::write(dir.path().join("caf\u{e9}"), "c").unwrap();
        assert_eq!(
            rename(&dir.path().join("b"), "cafe\u{301}"),
            Err(AppError::NameTaken)
        );
        rename(&dir.path().join("caf\u{e9}"), "cafe\u{301}").unwrap();
        assert_eq!(fs::read(dir.path().join("caf\u{e9}")).unwrap(), b"c");
        assert_eq!(names(dir.path()).len(), 3);
    }

    #[test]
    fn explains_locked_items_and_folders() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("locked");
        fs::write(&file, "keep").unwrap();
        let lock = |flag: &str| {
            let done = Command::new("chflags").arg(flag).arg(&file).status();
            assert!(done.unwrap().success());
        };
        lock("uchg");
        let result = rename(&file, "b");
        lock("nouchg");
        assert_eq!(result, Err(AppError::NotAllowed));

        let mode = |m| fs::set_permissions(dir.path(), fs::Permissions::from_mode(m)).unwrap();
        mode(0o500);
        let results = [rename(&file, "b"), create_folder(dir.path(), "c")];
        mode(0o700);
        assert_eq!(
            results,
            [Err(AppError::NotAllowed), Err(AppError::NotAllowed)]
        );
        assert_eq!(names(dir.path()), ["locked"]);
    }

    /// A small temporary disk. It's hidden from Finder and removed at the end.
    struct Disk {
        dir: tempfile::TempDir,
    }

    impl Disk {
        fn new(kind: &str) -> Self {
            let dir = tempfile::tempdir().unwrap();
            fs::create_dir(dir.path().join("disk")).unwrap();
            let disk = Self { dir };
            let image = disk.image();
            disk.run(
                &["create", "-size", "20m", "-fs", kind, "-volname", "Test"],
                &image,
            );
            disk.attach(&[]);
            disk
        }

        fn image(&self) -> PathBuf {
            self.dir.path().join("test.dmg")
        }

        fn path(&self) -> PathBuf {
            self.dir.path().join("disk")
        }

        fn run(&self, args: &[&str], last: &Path) {
            let out = Command::new("hdiutil").args(args).arg(last).output();
            let out = out.unwrap();
            assert!(
                out.status.success(),
                "{}",
                String::from_utf8_lossy(&out.stderr)
            );
        }

        fn attach(&self, more: &[&str]) {
            let path = self.path();
            let mut args = vec!["attach", "-nobrowse", "-mountpoint", path.to_str().unwrap()];
            args.extend(more);
            self.run(&args, &self.image());
        }

        fn detach(&self) {
            self.run(&["detach", "-force"], &self.path());
        }
    }

    impl Drop for Disk {
        fn drop(&mut self) {
            let _ = Command::new("hdiutil")
                .args(["detach", "-force"])
                .arg(self.path())
                .output();
        }
    }

    #[test]
    fn refuses_to_rename_on_exfat_but_creates_folders() {
        let disk = Disk::new("ExFAT");
        let file = disk.path().join("a.txt");
        fs::write(&file, "keep").unwrap();
        for name in ["b.txt", "A.txt"] {
            assert_eq!(rename(&file, name), Err(AppError::RenameUnsupported));
        }
        assert_eq!(fs::read(&file).unwrap(), b"keep");
        assert!(!disk.path().join("b.txt").exists());

        create_folder(&disk.path(), "Work").unwrap();
        assert_eq!(
            create_folder(&disk.path(), "work"),
            Err(AppError::NameTaken)
        );

        disk.detach();
        disk.attach(&["-readonly"]);
        assert_eq!(create_folder(&disk.path(), "x"), Err(AppError::ReadOnly));
    }

    fn put_in_trash(path: &Path) -> Result<()> {
        trash(path, Identity::of(&fs::symlink_metadata(path).unwrap()))
    }

    /// Everything in a test disk's own Trash. These tests never use the user's Trash.
    fn trashed(disk: &Disk) -> Vec<PathBuf> {
        let user = unsafe { libc::getuid() }.to_string();
        let folder = disk.path().join(".Trashes").join(user);
        if !folder.exists() {
            return Vec::new();
        }
        let mut items: Vec<_> = names(&folder)
            .into_iter()
            // macOS adds these. On exFAT, `._` files hold details that the disk can't store.
            .filter(|n| n != ".DS_Store" && !n.as_encoded_bytes().starts_with(b"._"))
            .map(|n| folder.join(n))
            .collect();
        items.sort();
        items
    }

    #[test]
    fn moves_items_to_the_trash_unchanged() {
        for kind in ["APFS", "ExFAT"] {
            let disk = Disk::new(kind);
            let at = |name: &str| disk.path().join(name);
            for (folder, text) in [("one", "first"), ("two", "second")] {
                fs::create_dir(at(folder)).unwrap();
                fs::write(at(folder).join("Žluťoučký kůň.txt"), text).unwrap();
                put_in_trash(&at(folder).join("Žluťoučký kůň.txt")).unwrap();
                assert_eq!(names(&at(folder)), Vec::<OsString>::new());
            }
            // Two items with the same name must both survive.
            let mut texts: Vec<_> = trashed(&disk)
                .iter()
                .map(|p| fs::read_to_string(p).unwrap())
                .collect();
            texts.sort();
            assert_eq!(texts, ["first", "second"], "{kind}");

            fs::write(at("two/inside"), "deep").unwrap();
            put_in_trash(&at("two")).unwrap();
            let found = trashed(&disk).into_iter().find(|p| p.is_dir()).unwrap();
            assert_eq!(fs::read(found.join("inside")).unwrap(), b"deep");
        }
    }

    #[test]
    fn trashes_a_link_but_not_what_it_leads_to() {
        let disk = Disk::new("APFS");
        let at = |name: &str| disk.path().join(name);
        fs::create_dir(at("folder")).unwrap();
        fs::write(at("folder/inside"), "keep").unwrap();
        symlink(at("folder"), at("link")).unwrap();
        symlink("/no/such/item", at("broken")).unwrap();
        put_in_trash(&at("link")).unwrap();
        put_in_trash(&at("broken")).unwrap();
        assert_eq!(fs::read(at("folder/inside")).unwrap(), b"keep");
        let items = trashed(&disk);
        assert_eq!(items.len(), 2);
        assert!(items.iter().all(|p| p.is_symlink()));
    }

    #[test]
    fn never_trashes_a_different_item_with_the_same_name() {
        let disk = Disk::new("APFS");
        let file = disk.path().join("a");
        fs::write(&file, "old").unwrap();
        let old = Identity::of(&fs::metadata(&file).unwrap());
        fs::rename(&file, disk.path().join("b")).unwrap();
        assert_eq!(trash(&file, old), Err(AppError::Changed));
        fs::write(&file, "new").unwrap();
        assert_eq!(trash(&file, old), Err(AppError::Changed));
        assert_eq!(fs::read(&file).unwrap(), b"new");
        assert_eq!(trashed(&disk), Vec::<PathBuf>::new());
    }

    #[test]
    fn keeps_items_when_the_trash_fails() {
        let disk = Disk::new("APFS");
        let at = |name: &str| disk.path().join(name);
        fs::create_dir(at("folder")).unwrap();
        fs::write(at("folder/a"), "keep").unwrap();
        fs::write(at("locked"), "keep").unwrap();

        let mode = |m| fs::set_permissions(at("folder"), fs::Permissions::from_mode(m)).unwrap();
        mode(0o500);
        let result = put_in_trash(&at("folder/a"));
        mode(0o700);
        assert_eq!(result, Err(AppError::NotAllowed));

        let lock = |flag: &str| {
            let done = Command::new("chflags").arg(flag).arg(at("locked")).status();
            assert!(done.unwrap().success());
        };
        lock("uchg");
        let result = put_in_trash(&at("locked"));
        lock("nouchg");
        assert_eq!(result, Err(AppError::NotAllowed));

        disk.detach();
        disk.attach(&["-readonly"]);
        let result = put_in_trash(&at("locked"));
        assert!(
            matches!(result, Err(AppError::ReadOnly | AppError::TrashUnsupported)),
            "{result:?}"
        );
        for file in ["folder/a", "locked"] {
            assert_eq!(fs::read(at(file)).unwrap(), b"keep");
        }
    }

    #[test]
    fn keeps_items_when_the_disk_has_no_usable_trash() {
        let disk = Disk::new("APFS");
        let file = disk.path().join("a");
        fs::write(&file, "keep").unwrap();
        // A file in place of the disk's Trash folder.
        let folder = disk.path().join(".Trashes");
        if folder.exists() {
            fs::remove_dir_all(&folder).unwrap();
        }
        fs::write(&folder, "").unwrap();
        let result = put_in_trash(&file);
        assert_eq!(result, Err(AppError::TrashFailed));
        assert_eq!(fs::read(&file).unwrap(), b"keep");
    }

    #[test]
    fn keeps_names_apart_on_a_case_sensitive_disk() {
        let disk = Disk::new("Case-sensitive APFS");
        for name in ["a", "A", "b"] {
            fs::write(disk.path().join(name), name).unwrap();
        }
        assert_eq!(
            rename(&disk.path().join("a"), "A"),
            Err(AppError::NameTaken)
        );
        rename(&disk.path().join("b"), "B").unwrap();
        for (name, text) in [("a", "a"), ("A", "A"), ("B", "b")] {
            assert_eq!(fs::read(disk.path().join(name)).unwrap(), text.as_bytes());
        }
    }
}
