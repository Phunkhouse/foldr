//! Makes and extracts zip archives. Like a copy, the result is made in a hidden folder and only then gets
//! its final name, in one step that can't replace anything. The originals and the archive never change.
//!
//! The `zip` package only reads and writes the archive's data. It never gets to choose where files go.
use super::{
    check_name,
    copy::{
        can_copy_to, fill, gone, in_hidden_folder, list, open, open_unchanged, reading, store_all,
        unchanged, writing, Control, Item, Kind, Progress, Step, Stopped, CHUNK,
    },
    free_name,
    macos::{attributes, rename_without_replacing, send_to_disk, set_attribute},
};
use crate::{
    browse::existing_folder,
    error::{AppError, Result},
    platform,
    registry::Identity,
};
use std::{
    collections::HashSet,
    ffi::OsStr,
    fs::{self, File, OpenOptions, Permissions},
    io::{self, BufReader, BufWriter, Read, Write},
    mem::zeroed,
    os::unix::{
        ffi::OsStrExt,
        fs::{symlink, MetadataExt, PermissionsExt},
    },
    path::{Path, PathBuf},
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use zip::{
    result::ZipError,
    write::{ExtendedFileOptions, FileOptions},
    CompressionMethod, DateTime, ExtraField, System, ZipArchive, ZipWriter,
};

/// macOS marks downloaded files with this, and checks apps that have it before they first open.
pub(super) const DOWNLOADED: &[u8] = b"com.apple.quarantine";
/// Details a zip archive can't keep, but the user would miss: Finder tags and old-style resources.
const MISSED: [&[u8]; 2] = [
    b"com.apple.metadata:_kMDItemUserTags",
    b"com.apple.ResourceFork",
];
/// Set in a mark once the user agreed to open the item.
const APPROVED: u32 = 0x40;
/// Finder keeps extra details in this folder of its archives. It isn't one of the user's folders.
const FINDER_DETAILS: &str = "__MACOSX";
/// The names of the details are at the start of a details file, so this is more than enough.
const DETAILS_START: u64 = 1 << 16;
/// The size of the empty resource fork that macOS adds to some details files.
const EMPTY_FORK: u32 = 286;
/// Files near 4 GB need a newer kind of entry. Compressed data can be a bit longer than the file.
const LARGE: u64 = 0xF000_0000;
/// The longest path macOS allows, so no link can lead further.
const LONGEST_PATH: u64 = 1024;

#[derive(Debug, PartialEq, Eq)]
pub struct Archived {
    /// The name of the new item.
    pub name: String,
    pub details_lost: bool,
    /// The hidden folder, if it couldn't be removed.
    pub leftover: Option<String>,
}

type Outcome = std::result::Result<Archived, Stopped>;

/// Give a finished item its final name, or the next free one if that's taken.
fn publish(made: &Path, folder: &Path, name: &str, whole: bool) -> Result<String> {
    let mut free = name.to_string();
    loop {
        match rename_without_replacing(made, &folder.join(&free)).map_err(AppError::from_change) {
            Err(AppError::NameTaken) => free = free_name(name, whole, folder),
            result => return result.map(|()| free),
        }
    }
}

struct Source {
    top: PathBuf,
    name: String,
    identity: Identity,
    items: Vec<Item>,
}

impl Source {
    /// The path inside the archive.
    fn name(&self, item: &Item) -> Result<String> {
        let path = item.path.to_str().ok_or(AppError::PathNotSupported)?;
        Ok(match (item.is_top(), item.kind) {
            (true, Kind::Folder) => format!("{}/", self.name),
            (true, _) => self.name.clone(),
            (false, Kind::Folder) => format!("{}/{path}/", self.name),
            (false, _) => format!("{}/{path}", self.name),
        })
    }
}

/// Make a zip archive of items beside them. `name` is the archive's name, with `.zip`.
pub fn compress(items: &[(PathBuf, Identity)], name: &str, control: &Control) -> Outcome {
    check_name(name)?;
    let parent = items.first().and_then(|(path, _)| path.parent());
    let parent = parent.ok_or(AppError::NotAllowed)?;
    let folder = existing_folder(parent)?;
    let disk = can_copy_to(&folder)?;
    let mut sources = Vec::new();
    for (path, identity) in items {
        let old = path.file_name().filter(|_| path.parent() == Some(parent));
        let old = old.ok_or(AppError::NotAllowed)?;
        let top = folder.join(old);
        identity.check(&top).map_err(|e| gone(&top, e))?;
        let items = list(&top, disk.apple_format, control)?;
        if items.iter().any(|i| i.meta.dev() != identity.dev) {
            return Err(AppError::DiskInside.into());
        }
        sources.push(Source {
            name: old.to_str().ok_or(AppError::PathNotSupported)?.into(),
            top,
            identity: *identity,
            items,
        });
    }
    let all = || {
        sources
            .iter()
            .flat_map(|s| s.items.iter().map(move |i| (s, i)))
    };
    let total = all().map(|(_, i)| i.size()).sum();
    let (mut details_lost, mut marks) = (false, Vec::new());
    for (source, item) in all() {
        control.check()?;
        let mut found =
            attributes(&item.at(&source.top)).map_err(|e| gone(&source.top, reading(e)))?;
        details_lost |= MISSED.iter().any(|m| found.contains_key(*m));
        marks.extend(found.remove(DOWNLOADED));
    }
    // One approved item must not make macOS skip its check of the others.
    let mark = marks.into_iter().min_by_key(|m| approved(m));
    let work = |hidden: &Path| {
        let made = hidden.join("item");
        write_archive(&made, &sources, total, control)?;
        if let Some(mark) = &mark {
            set_attribute(&made, DOWNLOADED, mark).map_err(writing)?;
        }
        check_archive(&made, &sources, total, control)?;
        for source in &sources {
            if !unchanged(
                &source.items,
                &list(&source.top, disk.apple_format, control)?,
            ) {
                return Err(AppError::Changed);
            }
            source.identity.check(&source.top)?;
        }
        store_all(hidden)?;
        report(control, Step::Publishing, total, total);
        control.check()?;
        publish(&made, &folder, name, false)
    };
    let (name, leftover) = in_hidden_folder(&folder, control, |hidden| {
        work(hidden).map_err(|e| sources.iter().fold(e, |e, source| gone(&source.top, e)))
    })?;
    Ok(Archived {
        name,
        details_lost,
        leftover,
    })
}

/// A mark starts with its flags as a hexadecimal number.
fn approved(mark: &[u8]) -> bool {
    let flags = mark.split(|b| *b == b';').next().unwrap_or_default();
    let flags = std::str::from_utf8(flags).ok();
    flags
        .and_then(|f| u32::from_str_radix(f, 16).ok())
        .is_some_and(|f| f & APPROVED != 0)
}

fn report(control: &Control, step: Step, done: u64, total: u64) {
    (control.report)(Progress { step, done, total });
}

/// The package wraps errors from the disk in its own.
fn zip_writing(e: ZipError) -> AppError {
    match e {
        ZipError::Io(e) => writing(e),
        e => AppError::Internal(e.to_string()),
    }
}

fn write_archive(made: &Path, sources: &[Source], total: u64, control: &Control) -> Result<()> {
    let file = File::create_new(made).map_err(writing)?;
    let mut zip = ZipWriter::new(BufWriter::with_capacity(CHUNK, file));
    let mut buffer = vec![0; CHUNK];
    let mut done = 0;
    report(control, Step::Compressing, done, total);
    for source in sources {
        for item in &source.items {
            control.check()?;
            let name = source.name(item)?;
            let options = options(item)?;
            match item.kind {
                Kind::Folder => zip.add_directory(name, options).map_err(zip_writing)?,
                Kind::Link => {
                    let target = fs::read_link(item.at(&source.top)).map_err(reading)?;
                    let target = target.to_str().ok_or(AppError::PathNotSupported)?;
                    zip.add_symlink(name, target, options)
                        .map_err(zip_writing)?;
                }
                Kind::File => {
                    let (mut from, _) = open_unchanged(item, &source.top)?;
                    zip.start_file(name, options).map_err(zip_writing)?;
                    let mut length = 0;
                    loop {
                        control.check()?;
                        let n = fill(&mut from, &mut buffer).map_err(reading)?;
                        if n == 0 {
                            break;
                        }
                        length += n as u64;
                        // The file grew, and its entry may be too small for it.
                        if length > item.size() {
                            return Err(AppError::Changed);
                        }
                        zip.write_all(&buffer[..n]).map_err(writing)?;
                        done += n as u64;
                        report(control, Step::Compressing, done, total);
                    }
                    if length != item.size() {
                        return Err(AppError::Changed);
                    }
                }
            }
        }
    }
    let file = zip.finish().map_err(zip_writing)?;
    let file = file.into_inner().map_err(|e| writing(e.into_error()))?;
    send_to_disk(&file).map_err(writing)
}

fn options(item: &Item) -> Result<FileOptions<'static, 'static, ExtendedFileOptions>> {
    let mut options = FileOptions::<ExtendedFileOptions>::default()
        .compression_method(CompressionMethod::Deflated)
        .unix_permissions(item.meta.mode())
        .large_file(item.size() >= LARGE);
    let modified = item.meta.mtime();
    if let Some(local) = local_date(modified) {
        options = options.last_modified_time(local);
    }
    // The usual date is in local time and in steps of two seconds. This one is exact.
    let exact = u32::try_from(modified).ok();
    options
        .with_extended_timestamp(exact, None, None)
        .map_err(zip_writing)
}

/// Read the whole archive again. The package compares every file with its checksum.
fn check_archive(made: &Path, sources: &[Source], total: u64, control: &Control) -> Result<()> {
    let differs = |_| AppError::CopyDiffers;
    let file = open(made).map_err(reading)?;
    let mut zip = ZipArchive::new(BufReader::new(file)).map_err(differs)?;
    let count: usize = sources.iter().map(|s| s.items.len()).sum();
    if zip.len() != count {
        return Err(AppError::CopyDiffers);
    }
    let mut buffer = vec![0; CHUNK];
    let (mut index, mut done) = (0, 0);
    report(control, Step::Checking, done, total);
    for source in sources {
        for item in &source.items {
            let mut entry = zip.by_index(index).map_err(differs)?;
            index += 1;
            if entry.name_raw() != source.name(item)?.as_bytes()
                || (item.kind == Kind::File && entry.size() != item.size())
            {
                return Err(AppError::CopyDiffers);
            }
            loop {
                control.check()?;
                let n = fill(&mut entry, &mut buffer).map_err(|_| AppError::CopyDiffers)?;
                if n == 0 {
                    break;
                }
                if item.kind == Kind::File {
                    done += n as u64;
                    report(control, Step::Checking, done, total);
                }
            }
        }
    }
    Ok(())
}

/// Something in the archive that will be extracted.
struct Entry {
    index: usize,
    path: PathBuf,
    kind: Kind,
    size: u64,
    mode: Option<u32>,
    modified: Option<SystemTime>,
}

/// Extract a zip archive beside it. One item keeps its own name. Several items go into a new folder
/// named after the archive.
pub fn extract(archive: &Path, identity: Identity, control: &Control) -> Outcome {
    let (Some(parent), Some(old)) = (archive.parent(), archive.file_name()) else {
        return Err(AppError::NotAllowed.into());
    };
    let folder = existing_folder(parent)?;
    let from = folder.join(old);
    identity.check(&from).map_err(|e| gone(&from, e))?;
    let disk = can_copy_to(&folder)?;
    // The archive itself may be a link.
    let real = fs::canonicalize(&from).map_err(|e| gone(&from, reading(e)))?;
    let file = open(&real).map_err(reading)?;
    if !file.metadata().map_err(reading)?.is_file() {
        return Err(AppError::ArchiveDamaged.into());
    }
    let mark = attributes(&real).map_err(reading)?.remove(DOWNLOADED);
    let mut zip = ZipArchive::new(BufReader::new(file)).map_err(zip_reading)?;
    let (entries, details) = entries(&mut zip)?;
    let total = entries
        .iter()
        .try_fold(0u64, |sum, e| sum.checked_add(e.size))
        .filter(|total| *total <= disk.free)
        .ok_or(AppError::DiskFull)?;
    let mut details_lost = false;
    for index in details {
        control.check()?;
        details_lost = details_lost || has_missed_details(&mut zip, index);
    }
    let old = old.to_string_lossy();
    let stem = match old
        .len()
        .checked_sub(4)
        .and_then(|at| old.split_at_checked(at))
    {
        Some((stem, end)) if !stem.is_empty() && end.eq_ignore_ascii_case(".zip") => stem,
        _ => &old,
    };

    let mut work = |hidden: &Path| {
        let root = hidden.join("item");
        let mut target = Target {
            root: &root,
            mark: mark.as_deref(),
            folders: HashSet::new(),
        };
        target.add_folder(Path::new(""))?;
        write_entries(&mut zip, &entries, &mut target, total, control)?;
        identity.check(&from)?;
        store_all(hidden)?;
        report(control, Step::Publishing, total, total);
        control.check()?;
        let mut tops = fs::read_dir(&root).map_err(reading)?;
        if let (Some(Ok(only)), None) = (tops.next(), tops.next()) {
            let (made, name) = (only.path(), only.file_name());
            let whole = only.file_type().is_ok_and(|t| t.is_dir()) && !platform::is_package(&made);
            let name = publish(&made, &folder, &name.to_string_lossy(), whole)?;
            let _ = fs::remove_dir(&root);
            return Ok(name);
        }
        publish(&root, &folder, stem, true)
    };
    let (name, leftover) = in_hidden_folder(&folder, control, |hidden| {
        work(hidden).map_err(|e| gone(&from, e))
    })?;
    Ok(Archived {
        name,
        details_lost,
        leftover,
    })
}

fn zip_reading(e: ZipError) -> AppError {
    match e {
        ZipError::Io(e) => entry_reading(e),
        ZipError::UnsupportedArchive(_)
        | ZipError::InvalidPassword
        | ZipError::CompressionMethodNotSupported(_) => AppError::ArchiveUnsupported,
        _ => AppError::ArchiveDamaged,
    }
}

/// Only errors from macOS have a number. The others are about the data in the archive.
fn entry_reading(e: io::Error) -> AppError {
    if e.raw_os_error().is_some() {
        reading(e)
    } else {
        AppError::ArchiveDamaged
    }
}

/// Where an entry goes inside the new folder. Returns nothing for entries that aren't the user's files.
pub(super) fn safe_path(name: &str) -> Result<Option<PathBuf>> {
    if name.starts_with('/') || name.contains('\0') {
        return Err(AppError::ArchiveUnsafe);
    }
    let mut path = PathBuf::new();
    for part in name.split('/') {
        match part {
            "" | "." => {}
            ".." => return Err(AppError::ArchiveUnsafe),
            part => path.push(part),
        }
    }
    let skip = path.as_os_str().is_empty() || path.starts_with(FINDER_DETAILS);
    Ok((!skip).then_some(path))
}

/// Whether a details file has something the user would miss. macOS writes these files in the
/// AppleDouble format (RFC 1740): a list of parts with their type, place and length. Tags are in
/// one of the parts, under their name. A file that can't be read isn't extracted, so it's no error.
fn has_missed_details<R: Read + io::Seek>(zip: &mut ZipArchive<R>, index: usize) -> bool {
    const RESOURCES: u32 = 2;
    let mut start = Vec::new();
    let Ok(file) = zip.by_index(index) else {
        return false;
    };
    if file.take(DETAILS_START).read_to_end(&mut start).is_err()
        || !start.starts_with(&[0, 5, 0x16, 7])
    {
        return false;
    }
    let count = start
        .get(24..26)
        .map_or(0, |n| u16::from_be_bytes([n[0], n[1]]));
    let (parts, _) = start.get(26..).unwrap_or_default().as_chunks::<12>();
    let number = |b: &[u8]| u32::from_be_bytes([b[0], b[1], b[2], b[3]]);
    parts
        .iter()
        .take(count.into())
        .any(|part| number(part) == RESOURCES && ![0, EMPTY_FORK].contains(&number(&part[8..])))
        || MISSED
            .iter()
            .any(|name| start.windows(name.len()).any(|w| w == *name))
}

/// Check every entry before anything is written. Also returns the places of files that only hold
/// details of other files, which aren't extracted.
fn entries<R: Read + io::Seek>(zip: &mut ZipArchive<R>) -> Result<(Vec<Entry>, Vec<usize>)> {
    let (mut found, mut details) = (Vec::new(), Vec::new());
    for index in 0..zip.len() {
        let entry = zip.by_index_raw(index).map_err(zip_reading)?;
        // Finder writes UTF-8 names without saying so.
        let mut name = match std::str::from_utf8(entry.name_raw()) {
            Ok(name) => name.to_string(),
            Err(_) => entry.name().map_err(zip_reading)?.into_owned(),
        };
        // Some old Windows tools separate folders with a backslash. On a Mac, it's a normal character.
        if entry.system() == System::Dos && !name.contains('/') {
            name = name.replace('\\', "/");
        }
        let Some(path) = safe_path(&name)? else {
            if !name.ends_with('/') {
                details.push(index);
            }
            continue;
        };
        let known = [CompressionMethod::Stored, CompressionMethod::Deflated];
        if entry.encrypted() || !known.contains(&entry.compression()) {
            return Err(AppError::ArchiveUnsupported);
        }
        let mode = entry.unix_mode();
        let kind = match mode.unwrap_or(0) as libc::mode_t & libc::S_IFMT {
            _ if name.ends_with('/') => Kind::Folder,
            libc::S_IFDIR => Kind::Folder,
            libc::S_IFLNK => Kind::Link,
            libc::S_IFREG | 0 => Kind::File,
            _ => return Err(AppError::SpecialItem),
        };
        let exact = entry.extra_data_fields().find_map(|field| match field {
            ExtraField::ExtendedTimestamp(times) => times.mod_time(),
            _ => None,
        });
        let modified = match exact {
            Some(seconds) => Some(i64::from(seconds)),
            None => entry.last_modified().and_then(from_local_date),
        };
        found.push(Entry {
            index,
            path,
            kind,
            size: if kind == Kind::Folder {
                0
            } else {
                entry.size()
            },
            mode,
            modified: modified
                .and_then(|s| u64::try_from(s).ok())
                .map(|s| UNIX_EPOCH + Duration::from_secs(s)),
        });
    }
    // Some Mac tools keep a file's extra details beside it, in a file with this prefix.
    let paths: HashSet<_> = found.iter().map(|e| e.path.clone()).collect();
    found.retain(|e| {
        let name = e.path.file_name().and_then(OsStr::to_str);
        let owner = name.and_then(|n| n.strip_prefix("._"));
        let keep = e.kind != Kind::File
            || !owner.is_some_and(|o| paths.contains(&e.path.with_file_name(o)));
        if !keep {
            details.push(e.index);
        }
        keep
    });
    Ok((found, details))
}

struct Target<'a> {
    root: &'a Path,
    mark: Option<&'a [u8]>,
    /// Folders made here. Files go only into these, so nothing is written through a link.
    folders: HashSet<PathBuf>,
}

impl Target<'_> {
    fn at(&self, path: &Path) -> PathBuf {
        // Joining an empty path would add a slash.
        if path.as_os_str().is_empty() {
            self.root.to_path_buf()
        } else {
            self.root.join(path)
        }
    }

    fn mark(&self, at: &Path) -> Result<()> {
        // Without the mark, macOS wouldn't check a downloaded app. So don't extract it at all.
        match self.mark {
            Some(value) => set_attribute(at, DOWNLOADED, value).map_err(writing),
            None => Ok(()),
        }
    }

    /// Make a folder and the folders above it, unless they were already made here.
    fn add_folder(&mut self, path: &Path) -> Result<()> {
        if self.folders.contains(path) {
            return Ok(());
        }
        if let Some(parent) = path.parent() {
            self.add_folder(parent)?;
        }
        let at = self.at(path);
        fs::create_dir(&at).map_err(writing)?;
        self.mark(&at)?;
        self.folders.insert(path.to_path_buf());
        Ok(())
    }
}

fn write_entries<R: Read + io::Seek>(
    zip: &mut ZipArchive<R>,
    entries: &[Entry],
    target: &mut Target,
    total: u64,
    control: &Control,
) -> Result<()> {
    let mut buffer = vec![0; CHUNK];
    let mut done = 0;
    report(control, Step::Extracting, done, total);
    for entry in entries {
        control.check()?;
        if entry.kind == Kind::Folder {
            target.add_folder(&entry.path)?;
            continue;
        }
        target.add_folder(entry.path.parent().unwrap_or(Path::new("")))?;
        if entry.kind == Kind::Link {
            continue;
        }
        let at = target.at(&entry.path);
        let mut from = zip.by_index(entry.index).map_err(zip_reading)?;
        let mut file = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&at)
            .map_err(writing)?;
        target.mark(&at)?;
        let mut length = 0;
        loop {
            control.check()?;
            let n = fill(&mut from, &mut buffer).map_err(entry_reading)?;
            if n == 0 {
                break;
            }
            length += n as u64;
            // The free space was checked for the size the archive gave.
            if length > entry.size {
                return Err(AppError::ArchiveDamaged);
            }
            file.write_all(&buffer[..n]).map_err(writing)?;
            done += n as u64;
            report(control, Step::Extracting, done, total);
        }
        if length != entry.size {
            return Err(AppError::ArchiveDamaged);
        }
        send_to_disk(&file).map_err(writing)?;
        if let Some(modified) = entry.modified {
            file.set_modified(modified).map_err(writing)?;
        }
        if let Some(mode) = entry.mode {
            // Don't let it run with another user's rights, or let other users change it.
            let mode = mode & 0o755 | 0o600;
            file.set_permissions(Permissions::from_mode(mode))
                .map_err(writing)?;
        }
    }
    // Links last, so nothing above could follow one.
    for entry in entries.iter().filter(|e| e.kind == Kind::Link) {
        control.check()?;
        if entry.size > LONGEST_PATH {
            return Err(AppError::ArchiveDamaged);
        }
        let mut link = Vec::new();
        let from = zip.by_index(entry.index).map_err(zip_reading)?;
        from.take(LONGEST_PATH + 1)
            .read_to_end(&mut link)
            .map_err(entry_reading)?;
        if link.is_empty() || link.contains(&0) || link.len() as u64 != entry.size {
            return Err(AppError::ArchiveDamaged);
        }
        let at = target.at(&entry.path);
        symlink(OsStr::from_bytes(&link), &at).map_err(writing)?;
        target.mark(&at)?;
    }
    // Adding items changes a folder's date, so set it at the end, starting with the deepest folders.
    let mut folders: Vec<_> = entries.iter().filter(|e| e.kind == Kind::Folder).collect();
    folders.sort_by(|a, b| b.path.cmp(&a.path));
    for entry in folders {
        let at = target.at(&entry.path);
        let folder = File::open(&at).map_err(reading)?;
        if let Some(modified) = entry.modified {
            folder.set_modified(modified).map_err(writing)?;
        }
        if let Some(mode) = entry.mode {
            let mode = mode & 0o755 | 0o700;
            folder
                .set_permissions(Permissions::from_mode(mode))
                .map_err(writing)?;
        }
    }
    Ok(())
}

/// Zip archives store dates in local time.
fn local_date(seconds: i64) -> Option<DateTime> {
    // It's plain data, so zeros are valid. macOS fills it in.
    let mut date: libc::tm = unsafe { zeroed() };
    if unsafe { libc::localtime_r(&seconds, &mut date) }.is_null() {
        return None;
    }
    DateTime::from_date_and_time(
        u16::try_from(date.tm_year + 1900).ok()?,
        date.tm_mon as u8 + 1,
        date.tm_mday as u8,
        date.tm_hour as u8,
        date.tm_min as u8,
        date.tm_sec as u8,
    )
    .ok()
}

fn from_local_date(date: DateTime) -> Option<i64> {
    let mut parts: libc::tm = unsafe { zeroed() };
    parts.tm_year = i32::from(date.year()) - 1900;
    parts.tm_mon = i32::from(date.month()) - 1;
    parts.tm_mday = i32::from(date.day());
    parts.tm_hour = i32::from(date.hour());
    parts.tm_min = i32::from(date.minute());
    parts.tm_sec = i32::from(date.second());
    // Let macOS decide whether it was summer time.
    parts.tm_isdst = -1;
    match unsafe { libc::mktime(&mut parts) } {
        -1 => None,
        seconds => Some(seconds),
    }
}
