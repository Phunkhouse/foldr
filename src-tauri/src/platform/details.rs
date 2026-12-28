//! Dates and tags that macOS keeps apart from an item's basic information. This only reads them.
use objc2::{rc::Retained, AnyThread};
use objc2_foundation::{
    NSArray, NSData, NSDate, NSMetadataItem, NSMetadataItemLastUsedDateKey,
    NSPropertyListReadOptions, NSPropertyListSerialization, NSString, NSURL,
};
use serde::Serialize;
use std::{
    ffi::{c_void, CStr, CString},
    fs::Metadata,
    os::{macos::fs::MetadataExt, unix::ffi::OsStrExt},
    path::Path,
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

/// When the user last opened the item. macOS notes this on files. For folders and apps, only Spotlight knows.
pub fn last_opened(path: &Path, meta: &Metadata) -> Option<i64> {
    if let Some(value) = attribute(&text(path)?, LAST_USED) {
        let part = |i: usize| Some(i64::from_le_bytes(value.get(i..i + 8)?.try_into().ok()?));
        return millis(part(0)?, part(8)?);
    }
    if !meta.is_dir() {
        return None;
    }
    let url = NSURL::fileURLWithPath(&NSString::from_str(path.to_str()?));
    let item = NSMetadataItem::initWithURL(NSMetadataItem::alloc(), &url)?;
    // SAFETY: this is a constant from Foundation.
    let found: Retained<NSDate> = item
        .valueForAttribute(unsafe { NSMetadataItemLastUsedDateKey })?
        .downcast()
        .ok()?;
    let opened = (found.timeIntervalSince1970() * 1000.0).round() as i64;
    // For items it hasn't indexed, Spotlight returns one of these dates instead.
    let other = [
        millis(meta.st_atime(), meta.st_atime_nsec()),
        millis(meta.st_birthtime(), meta.st_birthtime_nsec()),
        millis(meta.st_mtime(), meta.st_mtime_nsec()),
    ];
    let same = |date: Option<i64>| date.is_some_and(|d| d.abs_diff(opened) <= 1);
    (!other.into_iter().any(same)).then_some(opened)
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
        let opened = |path: &Path| last_opened(path, &fs::symlink_metadata(path).unwrap());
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
}
