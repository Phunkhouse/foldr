//! Moves one item. On the same disk this is a single rename. Between disks, the item is copied and
//! checked first, and only then is the original removed.
use super::{
    copy::{
        check_structure, gone, hidden_name, list, make, prepare, unchanged, Control, Detail, Item,
        Kind, Made, Progress, Step, Stopped,
    },
    macos::{attributes, rename_without_replacing, volume},
};
use crate::{
    error::{AppError, Result},
    registry::Identity,
};
use std::{
    collections::BTreeSet,
    fs::{self, DirBuilder, File, Metadata},
    os::unix::fs::{DirBuilderExt, MetadataExt},
    path::Path,
    sync::atomic::AtomicBool,
};

/// The item is at its new place.
#[derive(Debug, PartialEq, Eq)]
pub struct Moved {
    pub lost: BTreeSet<Detail>,
    /// The original is still in its place, so there are two now.
    pub kept: Option<Kept>,
    /// The hidden folder of the copy, if it couldn't be removed.
    pub leftover: Option<String>,
    /// The original, or a part of it, is in this hidden folder beside its old place.
    pub aside: Option<String>,
}

/// Why an original wasn't removed.
#[derive(Debug, PartialEq, Eq)]
pub struct Kept {
    pub error: AppError,
    /// Some of its contents were removed. They are all in the copy.
    pub partly: bool,
}

/// The start of the names of hidden folders that hold an original while it's removed.
pub fn original_prefix(id: &str) -> String {
    format!(".foldr-original-{id}-")
}

/// Check that both disks can rename without a risk of replacing something.
pub fn can_move(from: &Path, to: &Path) -> Result<()> {
    if volume(from)?.safe_rename && volume(to)?.safe_rename {
        Ok(())
    } else {
        Err(AppError::MoveUnsupported)
    }
}

/// Move an item into another folder under a new or the same name. This never replaces anything.
/// On an error, the original is still in its place.
///
/// macOS takes a path. If another app replaces the item right after the check, a move on the same
/// disk moves that other item. Nothing is lost.
pub fn move_item(
    from: &Path,
    identity: Identity,
    folder: &Path,
    name: &str,
    control: &Control,
) -> std::result::Result<Moved, Stopped> {
    let place = prepare(from, identity, folder, name)?;
    let parent = place.from.parent().unwrap_or(&place.from);
    can_move(parent, &place.folder)?;
    let new_folder = fs::metadata(&place.folder).map_err(AppError::from)?;
    if Identity::of(&new_folder).dev == identity.dev {
        control.check()?;
        rename_without_replacing(&place.from, &place.target)
            .map_err(|e| gone(&place.from, AppError::from_change(e)))?;
        return Ok(Moved {
            lost: BTreeSet::new(),
            kept: None,
            leftover: None,
            aside: None,
        });
    }

    let made = make(place, identity, control, true)?;
    let removed = remove_original(&made, control);
    let (kept, aside) = match removed {
        Removed::All => (None, None),
        Removed::Kept(kept) => (Some(kept), None),
        Removed::Aside(name) => (None, Some(name)),
    };
    Ok(Moved {
        lost: made.copied.lost,
        kept,
        leftover: made.copied.leftover,
        aside,
    })
}

enum Removed {
    All,
    Kept(Kept),
    /// It couldn't be put back, for example because a new item has its name.
    Aside(String),
}

/// Remove the original after its copy was checked and got its name.
///
/// First, the whole original is set aside in one step. Something saved at the old place after that
/// is a different item and isn't touched. Then only the items that were copied are removed. An app
/// that still has an old file open could write to it at the last moment. Foldr can't prevent that.
fn remove_original(made: &Made, control: &Control) -> Removed {
    let (from, items) = (&made.place.from, &made.items);
    let report = |done: usize| {
        (control.report)(Progress {
            step: Step::Removing,
            done: done as u64,
            total: items.len() as u64,
        });
    };
    let aside_name = hidden_name(&original_prefix(control.id));
    let aside = from.with_file_name(&aside_name);
    let item = aside.join("item");
    let set_aside = || -> Result<()> {
        // The disk must store the copy's name before the original goes.
        File::open(&made.place.folder)?.sync_all()?;
        report(0);
        check_copy(made, control)?;
        let now = fs::symlink_metadata(from)?;
        if !items.first().is_some_and(|top| untouched(&top.meta, &now)) {
            return Err(AppError::Changed);
        }
        DirBuilder::new()
            .mode(0o700)
            .create(&aside)
            .map_err(AppError::from_change)?;
        rename_without_replacing(from, &item).map_err(|e| {
            let _ = fs::remove_dir(&aside);
            AppError::from_change(e)
        })
    };
    if let Err(error) = set_aside() {
        return Removed::Kept(Kept {
            error: gone(from, error),
            partly: false,
        });
    }
    let put_back = |error: AppError, partly: bool| {
        if rename_without_replacing(&item, from).is_ok() {
            let _ = fs::remove_dir(&aside);
            Removed::Kept(Kept { error, partly })
        } else {
            Removed::Aside(aside_name.clone())
        }
    };
    // Don't stop for a cancellation from here on. That would leave only a part of the original.
    let never = AtomicBool::new(false);
    let control = Control {
        cancel: &never,
        ..*control
    };
    report(0);
    // Setting it aside changed the top item's status time, so compare its tags with the copy's.
    let same_tags =
        || matches!((attributes(&item), attributes(&made.place.target)), (Ok(a), Ok(b)) if a == b);
    match list(&item, true, &control) {
        Ok(now) if unchanged(items, &now) && same_files(items, &now) && same_tags() => {}
        Ok(_) => return put_back(AppError::Changed, false),
        Err(error) => return put_back(error, false),
    }
    // Contents first. A folder is removed only if it's empty.
    for (done, original) in items.iter().rev().enumerate() {
        if let Err(error) = remove(original, &item) {
            return put_back(error, done > 0);
        }
        report(done + 1);
    }
    if fs::remove_dir(&aside).is_ok() {
        Removed::All
    } else {
        Removed::Aside(aside_name)
    }
}

/// The copy must still be there and complete.
fn check_copy(made: &Made, control: &Control) -> Result<()> {
    let (from, to) = (&made.place.from, &made.place.target);
    let apple_format = volume(&made.place.folder)?.apple_format;
    match check_structure(&made.items, from, to, apple_format, control) {
        Err(AppError::CopyDiffers) => Err(AppError::Changed),
        result => result,
    }
}

/// The same items inside, without new tags or permissions. The top item is checked separately.
fn same_files(before: &[Item], now: &[Item]) -> bool {
    let mut inside = before.iter().zip(now).skip(1);
    inside.all(|(a, b)| untouched(&a.meta, &b.meta))
}

/// Every change to an item sets its status time, even a new tag.
fn untouched(before: &Metadata, now: &Metadata) -> bool {
    let time = |m: &Metadata| (m.ctime(), m.ctime_nsec());
    Identity::of(before) == Identity::of(now) && time(before) == time(now)
}

/// Remove one item, but only if it's still the one that was copied.
fn remove(original: &Item, top: &Path) -> Result<()> {
    let path = original.at(top);
    let now = fs::symlink_metadata(&path)?;
    if Identity::of(&now) != Identity::of(&original.meta) {
        return Err(AppError::Changed);
    }
    if original.kind == Kind::Folder {
        return fs::remove_dir(&path).map_err(AppError::from_change);
    }
    let same = now.len() == original.meta.len() && now.modified()? == original.meta.modified()?;
    if !same {
        return Err(AppError::Changed);
    }
    fs::remove_file(&path).map_err(AppError::from_change)
}
