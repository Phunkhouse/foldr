//! Dates and tags that macOS keeps apart from an item's basic information. This only reads them.
use objc2::{rc::Retained, runtime::AnyObject, AnyThread};
use objc2_core_services::{MDItemsCopyAttributes, MDItemsCreateWithURLs};
use objc2_foundation::{
    NSArray, NSData, NSDate, NSDictionary, NSMetadataItem, NSMetadataItemLastUsedDateKey, NSNull,
    NSPropertyListReadOptions, NSPropertyListSerialization, NSString, NSURL,
};
use serde::Serialize;
use std::{
    collections::HashMap,
    ffi::{c_void, CStr, CString},
    fs::Metadata,
    os::{macos::fs::MetadataExt, unix::ffi::OsStrExt},
    path::{Path, PathBuf},
    ptr::null_mut,
};

const TAGS: &CStr = c"com.apple.metadata:_kMDItemUserTags";
const LAST_USED: &CStr = c"com.apple.lastuseddate#PS";

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Tag {
    pub name: String,
    /// Finder's color number, from 1 to 7, or 0 for none.
    pub color: u8,
}

/// The value of one extended attribute. Most items don't have it, and asking for a missing one is
/// slower than listing the names.
fn attribute(path: &CStr, name: &CStr) -> Option<Vec<u8>> {
    let flag = libc::XATTR_NOFOLLOW;
    let mut names = [0u8; 1024];
    // SAFETY: both strings end with a zero byte, and each size matches its buffer.
    unsafe {
        let length = libc::listxattr(path.as_ptr(), names.as_mut_ptr().cast(), names.len(), flag);
        // Without a length, the names may only be too long for the buffer.
        if let Ok(length) = usize::try_from(length) {
            let mut names = names[..length].split(|b| *b == 0);
            names.find(|n| *n == name.to_bytes())?;
        }
        let read =
            |to: *mut c_void, size| libc::getxattr(path.as_ptr(), name.as_ptr(), to, size, 0, flag);
        let mut value = vec![0u8; usize::try_from(read(null_mut(), 0)).ok()?];
        let length = usize::try_from(read(value.as_mut_ptr().cast(), value.len())).ok()?;
        value.truncate(length);
        Some(value)
    }
}

fn text(path: &Path) -> Option<CString> {
    CString::new(path.as_os_str().as_bytes()).ok()
}

/// In the order Finder keeps them.
pub fn tags(path: &Path) -> Vec<Tag> {
    let read = || {
        let data = NSData::with_bytes(&attribute(&text(path)?, TAGS)?);
        // SAFETY: the format isn't needed, so it may be null.
        let list = unsafe {
            NSPropertyListSerialization::propertyListWithData_options_format_error(
                &data,
                NSPropertyListReadOptions::empty(),
                null_mut(),
            )
        };
        list.ok()?.downcast::<NSArray>().ok()
    };
    let Some(list) = read() else { return vec![] };
    list.iter()
        .filter_map(|tag| Some(parse_tag(&tag.downcast::<NSString>().ok()?.to_string())))
        .filter(|tag| !tag.name.is_empty())
        .collect()
}

/// macOS stores the color number on a second line.
fn parse_tag(text: &str) -> Tag {
    let (name, color) = text.split_once('\n').unwrap_or((text, ""));
    Tag {
        name: name.into(),
        color: color.parse().ok().filter(|c| *c <= 7).unwrap_or(0),
    }
}

/// When the item was put in its folder. Not every disk format keeps this.
pub fn added(path: &Path) -> Option<i64> {
    #[repr(C, packed(4))]
    #[derive(Default)]
    struct Reply {
        length: u32,
        returned: [u32; 5],
        seconds: i64,
        nanoseconds: i64,
    }
    let path = text(path)?;
    let mut reply = Reply::default();
    let mut ask = libc::attrlist {
        bitmapcount: libc::ATTR_BIT_MAP_COUNT,
        reserved: 0,
        commonattr: libc::ATTR_CMN_RETURNED_ATTRS | libc::ATTR_CMN_ADDEDTIME,
        volattr: 0,
        dirattr: 0,
        fileattr: 0,
        forkattr: 0,
    };
    // SAFETY: the reply has room for both attributes, in the order macOS returns them.
    let result = unsafe {
        libc::getattrlist(
            path.as_ptr(),
            (&raw mut ask).cast(),
            (&raw mut reply).cast(),
            size_of::<Reply>(),
            libc::FSOPT_NOFOLLOW,
        )
    };
    let (returned, seconds, nanoseconds) = (reply.returned, reply.seconds, reply.nanoseconds);
    (result == 0 && returned[0] & libc::ATTR_CMN_ADDEDTIME != 0)
        .then(|| millis(seconds, nanoseconds))
        .flatten()
}

/// When the user last opened each item. macOS notes this on files. For folders and apps, only Spotlight
/// knows, and it's asked about all of them at once.
pub fn last_opened(items: &[(PathBuf, Metadata)]) -> Vec<Option<i64>> {
    let mut dates = vec![None; items.len()];
    // The same app can be here more than once, because of links to it. Spotlight would give its date only
    // once, so ask about it once and use the date for all of them.
    let mut ask: HashMap<_, Vec<usize>> = HashMap::new();
    for (i, (path, meta)) in items.iter().enumerate() {
        match text(path).and_then(|path| attribute(&path, LAST_USED)) {
            Some(value) => dates[i] = noted_date(&value),
            None if meta.is_dir() => ask
                .entry((meta.st_dev(), meta.st_ino()))
                .or_default()
                .push(i),
            None => {}
        }
    }
    let same: Vec<_> = ask.into_values().collect();
    let paths: Vec<_> = same.iter().map(|same| items[same[0]].0.as_path()).collect();
    for (same, date) in same.iter().zip(spotlight_dates(&paths)) {
        for i in same {
            dates[*i] = date.filter(|date| !is_replacement(*date, &items[*i].1));
        }
    }
    dates
}

fn noted_date(value: &[u8]) -> Option<i64> {
    let part = |i: usize| Some(i64::from_le_bytes(value.get(i..i + 8)?.try_into().ok()?));
    millis(part(0)?, part(8)?)
}

/// For items it hasn't indexed, Spotlight returns one of the item's other dates instead.
fn is_replacement(opened: i64, meta: &Metadata) -> bool {
    let other = [
        millis(meta.st_atime(), meta.st_atime_nsec()),
        millis(meta.st_birthtime(), meta.st_birthtime_nsec()),
        millis(meta.st_mtime(), meta.st_mtime_nsec()),
    ];
    let mut other = other.into_iter().flatten();
    other.any(|date| date.abs_diff(opened) <= 1)
}

fn spotlight_dates(paths: &[&Path]) -> Vec<Option<i64>> {
    if paths.is_empty() {
        return vec![];
    }
    all_dates(paths).unwrap_or_else(|| paths.iter().map(|path| one_date(path)).collect())
}

/// About ten times faster than asking about each item. Apple's header says that each answer is an array,
/// but it's a dictionary (macOS 27). Returns nothing if macOS answers in any other way.
fn all_dates(paths: &[&Path]) -> Option<Vec<Option<i64>>> {
    let urls: Option<Vec<_>> = paths.iter().map(|path| file_url(path)).collect();
    let urls = NSArray::from_retained_slice(&urls?);
    // SAFETY: arrays are the same in Foundation and Core Foundation, and this one holds file addresses.
    let items = unsafe { MDItemsCreateWithURLs(None, Some(&*(&raw const *urls).cast())) }?;
    // SAFETY: as above.
    let items = unsafe { &*(&raw const *items).cast::<NSArray>() };
    if items.len() != paths.len() {
        return None;
    }
    // An item that Spotlight can't find is null.
    let (known, items): (Vec<_>, Vec<_>) = items
        .iter()
        .enumerate()
        .filter(|(_, item)| item.downcast_ref::<NSNull>().is_none())
        .unzip();
    // SAFETY: this is a constant from Foundation.
    let name = unsafe { NSMetadataItemLastUsedDateKey };
    let (items, names) = (
        NSArray::from_retained_slice(&items),
        NSArray::from_slice(&[name]),
    );
    // SAFETY: as above. The items came from Spotlight, and the name is text.
    let answers = unsafe {
        MDItemsCopyAttributes(
            Some(&*(&raw const *items).cast()),
            Some(&*(&raw const *names).cast()),
        )
    }?;
    // SAFETY: as above.
    let answers = unsafe { &*(&raw const *answers).cast::<NSArray>() };
    if answers.len() != known.len() {
        return None;
    }
    let mut dates = vec![None; paths.len()];
    for (i, answer) in known.into_iter().zip(answers.iter()) {
        if answer.downcast_ref::<NSNull>().is_none() {
            let answer = answer.downcast::<NSDictionary>().ok()?;
            dates[i] = answer.objectForKey(name).and_then(date_value);
        }
    }
    Some(dates)
}

fn one_date(path: &Path) -> Option<i64> {
    let item = NSMetadataItem::initWithURL(NSMetadataItem::alloc(), &*file_url(path)?)?;
    // SAFETY: this is a constant from Foundation.
    date_value(item.valueForAttribute(unsafe { NSMetadataItemLastUsedDateKey })?)
}

fn date_value(value: Retained<AnyObject>) -> Option<i64> {
    let date: Retained<NSDate> = value.downcast().ok()?;
    Some((date.timeIntervalSince1970() * 1000.0).round() as i64)
}

fn file_url(path: &Path) -> Option<Retained<NSURL>> {
    Some(NSURL::fileURLWithPath(&NSString::from_str(path.to_str()?)))
}

/// Disks without a date often return zero.
fn millis(seconds: i64, nanoseconds: i64) -> Option<i64> {
    let ms = seconds
        .checked_mul(1000)?
        .checked_add(nanoseconds / 1_000_000)?;
    (ms != 0).then_some(ms)
}

#[cfg(test)]
#[allow(clippy::disallowed_methods)]
mod tests {
    use super::*;
    use std::fs;

    fn set(path: &Path, name: &CStr, value: &[u8]) {
        let path = text(path).unwrap();
        let (to, size) = (value.as_ptr().cast(), value.len());
        let done = unsafe { libc::setxattr(path.as_ptr(), name.as_ptr(), to, size, 0, 0) };
        assert_eq!(done, 0);
    }

    #[test]
    fn reads_tags_with_their_colors() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.txt");
        fs::write(&file, "").unwrap();
        assert_eq!(tags(&file), []);
        set(
            &file,
            TAGS,
            "<plist version=\"1.0\"><array><string>Práce\n4</string><string>Plain</string><string>Odd\n99</string></array></plist>"
                .as_bytes(),
        );
        let found = tags(&file);
        let found: Vec<_> = found.iter().map(|t| (t.name.as_str(), t.color)).collect();
        assert_eq!(found, [("Práce", 4), ("Plain", 0), ("Odd", 0)]);
        set(&file, TAGS, b"not a list");
        assert_eq!(tags(&file), []);
    }

    #[test]
    fn reads_when_an_item_was_added_and_opened() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.txt");
        fs::write(&file, "").unwrap();
        let opened =
            |path: &Path| last_opened(&[(path.into(), fs::symlink_metadata(path).unwrap())])[0];
        assert!(added(&file).is_some_and(|ms| ms > 1_600_000_000_000));
        assert_eq!(added(&dir.path().join("gone")), None);

        assert_eq!(opened(&file), None);
        let date = [1_700_000_000i64.to_le_bytes(), 5_000_000i64.to_le_bytes()].concat();
        set(&file, LAST_USED, &date);
        assert_eq!(opened(&file), Some(1_700_000_000_005));
        set(&file, LAST_USED, b"short");
        assert_eq!(opened(&file), None);
        // Spotlight doesn't index temporary folders, and its replacement date must not be used.
        assert_eq!(opened(dir.path()), None);

        // After a change, the replacement is the modified date.
        let changed = dir.path().join("changed");
        fs::create_dir(&changed).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(20));
        fs::write(changed.join("new"), "").unwrap();
        assert_eq!(opened(&changed), None);
    }

    fn installed_apps() -> Vec<(PathBuf, Metadata)> {
        ["/Applications", "/System/Applications"]
            .iter()
            .flat_map(|folder| fs::read_dir(folder).unwrap())
            .map(|item| item.unwrap().path())
            .map(|path| (path.clone(), fs::symlink_metadata(path).unwrap()))
            // Foldr asks about what a link leads to, never about the link.
            .filter(|(_, meta)| meta.is_dir())
            .collect()
    }

    #[test]
    fn asking_about_all_items_gives_the_same_dates() {
        let dir = tempfile::tempdir().unwrap();
        let mut paths: Vec<_> = installed_apps().into_iter().map(|(path, _)| path).collect();
        // An item that is gone must not move the dates of the others.
        paths.insert(1, dir.path().join("gone"));
        let paths: Vec<_> = paths.iter().map(PathBuf::as_path).collect();
        let one_by_one: Vec<_> = paths.iter().map(|path| one_date(path)).collect();
        assert_eq!(all_dates(&paths), Some(one_by_one));
    }

    #[test]
    fn an_app_and_its_links_have_the_same_date() {
        let once = installed_apps();
        // Several links in a folder can lead to the same app, so it's listed more than once.
        let twice = [once.clone(), once.clone()].concat();
        let dates = last_opened(&once);
        assert_eq!(last_opened(&twice), [dates.clone(), dates].concat());
    }

    #[test]
    fn keeps_the_order_of_files_and_folders() {
        let dir = tempfile::tempdir().unwrap();
        let mut items = vec![];
        for (i, name) in ["a", "b.txt", "c", "d.txt"].iter().enumerate() {
            let path = dir.path().join(name);
            if i % 2 == 0 {
                fs::create_dir(&path).unwrap();
            } else {
                fs::write(&path, "").unwrap();
                let seconds = 1_700_000_000 + i as i64;
                let date = [seconds.to_le_bytes(), 0i64.to_le_bytes()].concat();
                set(&path, LAST_USED, &date);
            }
            let meta = fs::symlink_metadata(&path).unwrap();
            items.push((path, meta));
        }
        let expected = [None, Some(1_700_000_001_000), None, Some(1_700_000_003_000)];
        assert_eq!(last_opened(&items), expected);
        assert_eq!(last_opened(&[]), []);
    }
}
