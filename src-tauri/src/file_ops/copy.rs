//! Copies one item. The copy is made and checked in a hidden folder at the destination. Only then
//! does it get its final name, in one step that can't replace anything.
use super::{
    check_name,
    macos::{
        attributes, can_change_folder, can_delete, clear_access_list, clone_file, copy_access_list,
        rename_without_replacing, send_to_disk, set_attribute, set_flags, skip_cache, volume,
        Volume,
    },
};
use crate::{
    browse::existing_folder,
    error::{explain, AppError, Result},
    registry::Identity,
};
use serde::Serialize;
use std::{
    collections::BTreeSet,
    fs::{self, DirBuilder, File, FileTimes, Metadata, OpenOptions, Permissions},
    io::{self, Read, Seek, SeekFrom, Write},
    os::{
        macos::fs::{FileTimesExt, MetadataExt as _},
        unix::fs::{symlink, DirBuilderExt, MetadataExt, OpenOptionsExt, PermissionsExt},
    },
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, AtomicU64, Ordering},
    time::Duration,
};

pub(super) const CHUNK: usize = 1 << 20;
const LOCKED: u32 = libc::UF_IMMUTABLE | libc::UF_APPEND;
/// Flags that belong to the item. The disk manages others, such as the one for compressed files.
const FLAGS: u32 = LOCKED | libc::UF_HIDDEN | libc::UF_NODUMP | libc::UF_OPAQUE;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Step {
    Copying,
    Compressing,
    Extracting,
    Checking,
    /// Everything is checked. The copy is about to get its final name.
    Publishing,
    /// The copy is done, and the original is being removed. This step counts items, not bytes.
    Removing,
}

/// Bytes finished in the current step.
#[derive(Debug, Clone, Copy)]
pub struct Progress {
    pub step: Step,
    pub done: u64,
    pub total: u64,
}

pub struct Control<'a> {
    /// Part of the hidden folder's name, so it can be found if Foldr stops.
    pub id: &'a str,
    pub cancel: &'a AtomicBool,
    pub report: &'a dyn Fn(Progress),
}

impl Control<'_> {
    pub(super) fn check(&self) -> Result<()> {
        if self.cancel.load(Ordering::Relaxed) {
            Err(AppError::Cancelled)
        } else {
            Ok(())
        }
    }
}

/// Details that a copy may lose without failing. Contents, names, folders and links must match.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum Detail {
    /// Extended attributes, such as Finder tags.
    Attributes,
    Dates,
    /// Permissions and access rules.
    Permissions,
    /// Flags, such as locked and hidden.
    Flags,
}

#[derive(Debug, PartialEq, Eq)]
pub struct Copied {
    pub lost: BTreeSet<Detail>,
    /// The hidden folder, if it couldn't be removed.
    pub leftover: Option<String>,
}

/// There is no copy with the final name, and the original wasn't changed.
#[derive(Debug, PartialEq, Eq)]
pub struct Stopped {
    pub error: AppError,
    /// The hidden folder that is, or may still be, at the destination.
    pub leftover: Option<String>,
}

impl From<AppError> for Stopped {
    fn from(error: AppError) -> Self {
        Self {
            error,
            leftover: None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Kind {
    File,
    Folder,
    Link,
}

pub(super) struct Item {
    /// Path inside the copied item. It's empty for the item itself.
    pub(super) path: PathBuf,
    pub(super) kind: Kind,
    pub(super) meta: Metadata,
}

impl Item {
    pub(super) fn size(&self) -> u64 {
        if self.kind == Kind::File {
            self.meta.len()
        } else {
            0
        }
    }

    fn modified(&self) -> (i64, i64) {
        (self.meta.mtime(), self.meta.mtime_nsec())
    }

    pub(super) fn is_top(&self) -> bool {
        self.path.as_os_str().is_empty()
    }

    pub(super) fn at(&self, top: &Path) -> PathBuf {
        if self.is_top() {
            top.to_path_buf()
        } else {
            top.join(&self.path)
        }
    }
}

/// An item that was there a moment ago is gone or was replaced with a link.
pub(super) fn reading(e: io::Error) -> AppError {
    match e.raw_os_error() {
        Some(libc::ENOENT | libc::ENOTDIR | libc::ELOOP) => AppError::Changed,
        _ => e.into(),
    }
}

/// Only this copy uses the hidden folder, so a name can be taken only by another copied item.
pub(super) fn writing(e: io::Error) -> AppError {
    match AppError::from_change(e) {
        AppError::NameTaken => AppError::NamesClash,
        other => other,
    }
}

/// List an item and everything in it, with each folder before its contents. Links aren't followed.
pub(super) fn list(top: &Path, apple_format: bool, control: &Control) -> Result<Vec<Item>> {
    let mut items = Vec::new();
    let mut waiting = vec![PathBuf::new()];
    while let Some(path) = waiting.pop() {
        control.check()?;
        let mut item = Item {
            meta: fs::symlink_metadata(if path.as_os_str().is_empty() {
                top.to_path_buf()
            } else {
                top.join(&path)
            })
            .map_err(reading)?,
            kind: Kind::File,
            path,
        };
        let kind = item.meta.file_type();
        if kind.is_dir() {
            item.kind = Kind::Folder;
            let mut names = Vec::new();
            for entry in fs::read_dir(item.at(top)).map_err(reading)? {
                names.push(entry.map_err(reading)?.file_name());
            }
            names.sort();
            for name in &names {
                let bytes = name.as_encoded_bytes();
                // These files hold the attributes of the item beside them, which are copied with it.
                let details = !apple_format
                    && bytes.strip_prefix(b"._").is_some_and(|other| {
                        names
                            .binary_search_by(|n| n.as_encoded_bytes().cmp(other))
                            .is_ok()
                    });
                if !details {
                    waiting.push(item.path.join(name));
                }
            }
        } else if kind.is_symlink() {
            item.kind = Kind::Link;
        } else if !kind.is_file() {
            return Err(AppError::SpecialItem);
        }
        items.push(item);
    }
    items.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(items)
}

pub(super) fn open(path: &Path) -> io::Result<File> {
    // If the file was replaced with a link or a pipe, don't follow it or wait for it.
    OpenOptions::new()
        .read(true)
        .custom_flags(libc::O_NOFOLLOW | libc::O_NONBLOCK)
        .open(path)
}

/// Read until the buffer is full or the file ends.
pub(super) fn fill(file: &mut impl Read, buffer: &mut [u8]) -> io::Result<usize> {
    let mut length = 0;
    while length < buffer.len() {
        match file.read(&mut buffer[length..]) {
            Ok(0) => break,
            Ok(n) => length += n,
            Err(e) if e.kind() == io::ErrorKind::Interrupted => {}
            Err(e) => return Err(e),
        }
    }
    Ok(length)
}

/// Open a listed file, if it hasn't changed since then.
pub(super) fn open_unchanged(item: &Item, top: &Path) -> Result<(File, Metadata)> {
    let file = open(&item.at(top)).map_err(reading)?;
    let now = file.metadata().map_err(reading)?;
    if !now.is_file()
        || now.len() != item.size()
        || (now.mtime(), now.mtime_nsec()) != item.modified()
    {
        return Err(AppError::Changed);
    }
    Ok((file, now))
}

struct Job<'a> {
    from: &'a Path,
    to: &'a Path,
    items: &'a [Item],
    total: u64,
    /// Files can share their data with the original.
    clones: bool,
    control: &'a Control<'a>,
}

impl Job<'_> {
    fn report(&self, step: Step, done: u64) {
        let total = self.total;
        (self.control.report)(Progress { step, done, total });
    }

    /// Returns true if the copy shares its data with the original.
    fn copy_file(&self, item: &Item, done: &mut u64) -> Result<bool> {
        let to = item.at(self.to);
        let (mut from, now) = open_unchanged(item, self.from)?;
        if self.clones && clone_file(&from, &to).is_ok() {
            // A clone is locked if the original is. `finish` locks it again.
            if now.st_flags() & LOCKED != 0 {
                set_flags(&to, now.st_flags() & !LOCKED).map_err(writing)?;
            }
            *done += item.size();
            self.report(Step::Copying, *done);
            return Ok(true);
        }
        let mut copy = File::create_new(&to).map_err(writing)?;
        skip_cache(&from);
        skip_cache(&copy);
        let mut buffer = vec![0; CHUNK];
        let mut length = 0;
        loop {
            self.control.check()?;
            let n = fill(&mut from, &mut buffer).map_err(reading)?;
            if n == 0 {
                break;
            }
            // Leave empty parts out, so they take no space on the disk.
            if buffer[..n].iter().all(|b| *b == 0) {
                copy.seek(SeekFrom::Current(n as i64)).map_err(writing)?;
            } else {
                copy.write_all(&buffer[..n]).map_err(writing)?;
            }
            length += n as u64;
            *done += n as u64;
            self.report(Step::Copying, *done);
        }
        if length != item.size() {
            return Err(AppError::Changed);
        }
        copy.set_len(length).map_err(writing)?;
        send_to_disk(&copy).map_err(writing)?;
        Ok(false)
    }

    /// Copy everything except details. Returns the files that need their contents checked.
    fn copy_contents(&self) -> Result<Vec<&Item>> {
        let mut unchecked = Vec::new();
        let mut done = 0;
        for item in self.items {
            self.control.check()?;
            let to = item.at(self.to);
            match item.kind {
                Kind::Folder => fs::create_dir(&to).map_err(writing)?,
                Kind::Link => {
                    let target = fs::read_link(item.at(self.from)).map_err(reading)?;
                    symlink(target, &to).map_err(writing)?;
                }
                Kind::File => {
                    if !self.copy_file(item, &mut done)? {
                        unchecked.push(item);
                    }
                }
            }
        }
        Ok(unchecked)
    }

    /// Read both files again and compare them.
    fn check_contents(&self, files: &[&Item]) -> Result<()> {
        let (mut a, mut b) = (vec![0; CHUNK], vec![0; CHUNK]);
        let mut done = self.total - files.iter().map(|i| i.size()).sum::<u64>();
        self.report(Step::Checking, done);
        for item in files {
            let mut from = open(&item.at(self.from)).map_err(reading)?;
            let mut copy = open(&item.at(self.to)).map_err(reading)?;
            skip_cache(&from);
            skip_cache(&copy);
            loop {
                self.control.check()?;
                let n = fill(&mut from, &mut a).map_err(reading)?;
                if n != fill(&mut copy, &mut b).map_err(reading)? || a[..n] != b[..n] {
                    return Err(AppError::CopyDiffers);
                }
                if n == 0 {
                    break;
                }
                done += n as u64;
                self.report(Step::Checking, done);
            }
        }
        Ok(())
    }

    /// Copy tags, dates, permissions and flags. The top item gets the ones that could stop it from
    /// being renamed later, in `finish`.
    fn copy_details(&self, item: &Item, lost: &mut BTreeSet<Detail>) {
        let (from, to) = (item.at(self.from), item.at(self.to));
        if !keep_attributes(&from, &to).unwrap_or(false) {
            lost.insert(Detail::Attributes);
        }
        if item.kind == Kind::Link {
            return;
        }
        let dates = || -> io::Result<bool> {
            let mut times = FileTimes::new()
                .set_accessed(item.meta.accessed()?)
                .set_modified(item.meta.modified()?);
            if let Ok(created) = item.meta.created() {
                times = times.set_created(created);
            }
            open(&to)?.set_times(times)?;
            // Some disks keep only whole seconds.
            let (now, wanted) = (
                fs::symlink_metadata(&to)?.modified()?,
                item.meta.modified()?,
            );
            let gap = now.duration_since(wanted).unwrap_or_else(|e| e.duration());
            Ok(gap < Duration::from_secs(1))
        };
        if !dates().unwrap_or(false) {
            lost.insert(Detail::Dates);
        }
        // `finish` sets the top item's permissions again and reports any problem.
        if !item.is_top() {
            self.finish(item, &to, lost);
        } else if item.kind == Kind::Folder {
            // Foldr must be able to move it out of the hidden folder.
            let mode = item.meta.mode() & 0o777 | 0o700;
            let _ = fs::set_permissions(&to, Permissions::from_mode(mode));
        } else {
            // The copy must not be readable by more people than the original, even for a moment.
            let mode = item.meta.mode() & 0o777;
            let _ = fs::set_permissions(&to, Permissions::from_mode(mode));
        }
    }

    /// Copy the details that can lock an item.
    fn finish(&self, item: &Item, to: &Path, lost: &mut BTreeSet<Detail>) {
        if item.kind == Kind::Link {
            return;
        }
        if copy_access_list(&item.at(self.from), to).is_err() {
            lost.insert(Detail::Permissions);
        }
        // Like Finder and `cp`, don't let the copy run with another user's rights.
        let mode = item.meta.mode() & 0o1777;
        let _ = fs::set_permissions(to, Permissions::from_mode(mode));
        let flags = item.meta.st_flags() & FLAGS;
        if let Ok(now) = fs::symlink_metadata(to) {
            if now.st_flags() & FLAGS != flags {
                let _ = set_flags(to, now.st_flags() & !FLAGS | flags);
            }
        }
        match fs::symlink_metadata(to) {
            Ok(now) => {
                if now.mode() & 0o7777 != item.meta.mode() & 0o7777 {
                    lost.insert(Detail::Permissions);
                }
                if now.st_flags() & FLAGS != flags {
                    lost.insert(Detail::Flags);
                }
            }
            Err(_) => lost.extend([Detail::Permissions, Detail::Flags]),
        }
    }
}

/// The copy must have the same names, folders, sizes and links as the original.
pub(super) fn check_structure(
    items: &[Item],
    from: &Path,
    to: &Path,
    apple_format: bool,
    control: &Control,
) -> Result<()> {
    let copy = list(to, apple_format, control)?;
    let same_link = |a: &Item, b: &Item| {
        matches!(
            (fs::read_link(a.at(to)), fs::read_link(b.at(from))),
            (Ok(a), Ok(b)) if a == b
        )
    };
    let same = copy.len() == items.len()
        && copy.iter().zip(items).all(|(a, b)| {
            a.path == b.path
                && a.kind == b.kind
                && a.size() == b.size()
                && (a.kind != Kind::Link || same_link(a, b))
        });
    if same {
        Ok(())
    } else {
        Err(AppError::CopyDiffers)
    }
}

/// Copy extended attributes that aren't the same yet. Returns whether they all are now.
fn keep_attributes(from: &Path, to: &Path) -> io::Result<bool> {
    let (wanted, now) = (attributes(from)?, attributes(to)?);
    if wanted == now {
        return Ok(true);
    }
    for (name, value) in &wanted {
        if now.get(name) != Some(value) {
            set_attribute(to, name, value)?;
        }
    }
    Ok(attributes(to)? == wanted)
}

pub(super) fn unchanged(before: &[Item], now: &[Item]) -> bool {
    before.len() == now.len()
        && before.iter().zip(now).all(|(a, b)| {
            a.path == b.path
                && a.kind == b.kind
                && a.size() == b.size()
                && a.modified() == b.modified()
        })
}

/// The start of the names of all hidden folders with this ID.
pub fn hidden_prefix(id: &str) -> String {
    format!(".foldr-copy-{id}-")
}

/// A name that no other copy uses. Creating the folder fails if it exists anyway.
pub(super) fn hidden_name(prefix: &str) -> String {
    static COUNT: AtomicU64 = AtomicU64::new(0);
    let count = COUNT.fetch_add(1, Ordering::Relaxed);
    format!("{prefix}{count}")
}

/// Remove the hidden folder and the unfinished copy in it. Returns false if something is left.
fn discard(hidden: &Path, identity: Identity) -> bool {
    match identity.check(hidden) {
        Ok(()) => {}
        Err(_) => return false,
    }
    if fs::remove_dir_all(hidden).is_ok() {
        return true;
    }
    // Copied locks and access rules can prevent this, so remove them from the copy first.
    let mut waiting = vec![hidden.to_path_buf()];
    while let Some(path) = waiting.pop() {
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        if meta.st_flags() & LOCKED != 0 {
            let _ = set_flags(&path, meta.st_flags() & !LOCKED);
        }
        if meta.is_symlink() {
            continue;
        }
        let _ = clear_access_list(&path);
        if meta.is_dir() {
            let _ = fs::set_permissions(&path, Permissions::from_mode(0o700));
            if let Ok(entries) = fs::read_dir(&path) {
                waiting.extend(entries.flatten().map(|e| e.path()));
            }
        }
    }
    fs::remove_dir_all(hidden).is_ok()
}

/// Do some work in a new hidden folder inside `folder`. If the work fails, the hidden folder and
/// everything in it is removed. Otherwise the work must leave it empty. Returns its name if it's still there.
pub(super) fn in_hidden_folder<T>(
    folder: &Path,
    control: &Control,
    work: impl FnOnce(&Path) -> Result<T>,
) -> std::result::Result<(T, Option<String>), Stopped> {
    let folder_identity = Identity::of(&fs::metadata(folder).map_err(AppError::from)?);
    let name = hidden_name(&hidden_prefix(control.id));
    let hidden = folder.join(&name);
    DirBuilder::new()
        .mode(0o700)
        .create(&hidden)
        .map_err(|e| explain(folder, AppError::from_change(e)))?;
    let identity = fs::symlink_metadata(&hidden).map(|m| Identity::of(&m));
    match work(&hidden) {
        Ok(done) => {
            let left = fs::remove_dir(&hidden).is_err().then_some(name);
            Ok((done, left))
        }
        Err(error) => {
            // If the disk is gone, the hidden folder may still be on it.
            let connected = folder_identity.check(folder).is_ok();
            let clean = connected && identity.is_ok_and(|id| discard(&hidden, id));
            Err(Stopped {
                error: if connected {
                    error
                } else {
                    explain(folder, AppError::NotFound)
                },
                leftover: (!clean).then_some(name),
            })
        }
    }
}

/// Make the disk store everything in the hidden folder, before anything in it gets its final name.
pub(super) fn store_all(hidden: &Path) -> Result<()> {
    File::open(hidden)
        .and_then(|f| f.sync_all())
        .map_err(writing)
}

/// Check that the folder's disk can take a copy without a risk of replacing something.
pub fn can_copy_to(folder: &Path) -> Result<Volume> {
    let disk = volume(folder)?;
    if disk.safe_rename {
        Ok(disk)
    } else {
        Err(AppError::CopyUnsupported)
    }
}

/// Copy an item into a folder under a new or the same name. This never replaces anything, and never
/// changes the original.
///
/// Files with several hard links become separate files. The user owns the copy.
pub fn copy(
    from: &Path,
    identity: Identity,
    folder: &Path,
    name: &str,
    control: &Control,
) -> std::result::Result<Copied, Stopped> {
    let place = prepare(from, identity, folder, name)?;
    make(place, identity, control, false).map(|made| made.copied)
}

/// Where an item is and where it goes.
pub(super) struct Prepared {
    pub from: PathBuf,
    pub folder: PathBuf,
    pub target: PathBuf,
}

/// Check everything that doesn't need the item to be read.
pub(super) fn prepare(
    from: &Path,
    identity: Identity,
    folder: &Path,
    name: &str,
) -> Result<Prepared> {
    check_name(name)?;
    let folder = existing_folder(folder)?;
    let (Some(parent), Some(old)) = (from.parent(), from.file_name()) else {
        return Err(AppError::NotAllowed);
    };
    let from = existing_folder(parent)?.join(old);
    identity.check(&from).map_err(|e| gone(&from, e))?;
    let target = folder.join(name);
    if fs::symlink_metadata(&target).is_ok() {
        return Err(AppError::NameTaken);
    }
    // Compare the folders themselves, because one folder can have several paths.
    for above in folder.ancestors() {
        if identity.check(above).is_ok() {
            return Err(AppError::IntoItself);
        }
    }
    Ok(Prepared {
        from,
        folder,
        target,
    })
}

/// Check that the original can be removed later. Find that out before copying anything.
fn can_remove(from: &Path, items: &[Item]) -> Result<()> {
    if items.iter().any(|i| i.meta.st_flags() & LOCKED != 0) {
        return Err(AppError::NotAllowed);
    }
    let inside = items.iter().filter(|i| i.kind == Kind::Folder);
    let parent = from.parent().map(Path::to_path_buf);
    for folder in parent.into_iter().chain(inside.map(|i| i.at(from))) {
        can_change_folder(&folder).map_err(AppError::from_change)?;
    }
    for item in items {
        can_delete(&item.at(from)).map_err(AppError::from_change)?;
    }
    Ok(())
}

/// A finished copy, and what it was made from.
pub(super) struct Made {
    pub copied: Copied,
    pub place: Prepared,
    pub items: Vec<Item>,
}

/// Make the copy. If the original will be removed, the copy must also keep its tags and dates.
pub(super) fn make(
    place: Prepared,
    identity: Identity,
    control: &Control,
    moving: bool,
) -> std::result::Result<Made, Stopped> {
    let Prepared {
        from,
        folder,
        target,
    } = &place;
    let disk = can_copy_to(folder)?;
    let apple_format = volume(from.parent().unwrap_or(from))
        .map_err(AppError::from)?
        .apple_format;
    let items = list(from, apple_format, control)?;
    if items.iter().any(|i| i.meta.dev() != identity.dev) {
        return Err(AppError::DiskInside.into());
    }
    if moving {
        can_remove(from, &items)?;
    }
    let same_disk = fs::metadata(folder).map_err(AppError::from)?.dev() == identity.dev;
    // Files with empty parts and compressed files use less space than their size.
    let needed: u64 = items
        .iter()
        .map(|i| i.size().min(i.meta.blocks() * 512))
        .sum();
    let clones = same_disk && disk.clones;
    if !clones && needed > disk.free {
        return Err(AppError::DiskFull.into());
    }

    let mut lost = BTreeSet::new();
    let mut work = |hidden: &Path| -> Result<()> {
        let made = hidden.join("item");
        let job = Job {
            from,
            to: &made,
            items: &items,
            total: items.iter().map(Item::size).sum(),
            clones,
            control,
        };
        job.report(Step::Copying, 0);
        let unchecked = job.copy_contents()?;
        job.check_contents(&unchecked)?;
        // Contents first, because finishing a folder can lock it.
        for item in items.iter().rev() {
            control.check()?;
            job.copy_details(item, &mut lost);
        }
        if moving && (lost.contains(&Detail::Attributes) || lost.contains(&Detail::Dates)) {
            return Err(AppError::DetailsLost);
        }
        check_structure(&items, from, &made, disk.apple_format, control)?;
        if !unchanged(&items, &list(from, apple_format, control)?) {
            return Err(AppError::Changed);
        }
        identity.check(from)?;
        store_all(hidden)?;
        job.report(Step::Publishing, job.total);
        control.check()?;
        rename_without_replacing(&made, target).map_err(AppError::from_change)
    };
    let ((), leftover) = in_hidden_folder(folder, control, |hidden| {
        work(hidden).map_err(|e| gone(from, e))
    })?;
    if let Some(top) = items.first() {
        let job = Job {
            from,
            to: target,
            items: &items,
            total: 0,
            clones,
            control,
        };
        job.finish(top, target, &mut lost);
    }
    let copied = Copied { lost, leftover };
    Ok(Made {
        copied,
        place,
        items,
    })
}

/// If the original's disk isn't connected any more, say so.
pub(super) fn gone(from: &Path, error: AppError) -> AppError {
    if error == AppError::Cancelled {
        return error;
    }
    match fs::symlink_metadata(from) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => match explain(from, AppError::NotFound) {
            AppError::NotFound => AppError::Changed,
            other => other,
        },
        _ => error,
    }
}
