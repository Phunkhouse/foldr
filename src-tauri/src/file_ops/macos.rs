use crate::error::{AppError, Result};
use objc2_foundation::{
    NSAppleEventDescriptor, NSAppleEventSendOptions, NSCocoaErrorDomain, NSError,
    NSFeatureUnsupportedError, NSFileManager, NSFileNoSuchFileError, NSFileWriteNoPermissionError,
    NSFileWriteVolumeReadOnlyError, NSString, NSURL,
};
use std::{
    collections::BTreeMap,
    ffi::{c_char, c_int, c_void, CString},
    fs::File,
    io,
    mem::{size_of, zeroed},
    os::{fd::AsRawFd, unix::ffi::OsStrExt},
    path::Path,
    ptr::null_mut,
};

/// From macOS's `sys/stdio.h`: fail if any part of either path is a link. `libc` doesn't have it.
const RENAME_NOFOLLOW_ANY: libc::c_uint = 0x10;

fn text(path: &Path) -> io::Result<CString> {
    Ok(CString::new(path.as_os_str().as_bytes())?)
}

fn done(result: c_int) -> io::Result<()> {
    if result == 0 {
        Ok(())
    } else {
        Err(io::Error::last_os_error())
    }
}

/// macOS checks the new name and renames in one step, so nothing can take the name in between.
/// Disks that can't do this, such as exFAT, return an error and nothing changes.
pub fn rename_without_replacing(from: &Path, to: &Path) -> io::Result<()> {
    let (from, to) = (text(from)?, text(to)?);
    let flags = libc::RENAME_EXCL | RENAME_NOFOLLOW_ANY;
    // Both strings are valid until the call returns.
    done(unsafe { libc::renamex_np(from.as_ptr(), to.as_ptr(), flags) })
}

/// Use the Trash of the item's own disk. This doesn't ask Finder, so it needs no extra permission.
pub fn move_to_trash(path: &Path) -> Result<()> {
    let text = path.to_str().ok_or(AppError::TrashFailed)?;
    let url = NSURL::fileURLWithPath(&NSString::from_str(text));
    NSFileManager::defaultManager()
        .trashItemAtURL_resultingItemURL_error(&url, None)
        .map_err(|e| trash_error(&e))
}

fn trash_error(e: &NSError) -> AppError {
    // This is a constant from macOS.
    if &*e.domain() != unsafe { NSCocoaErrorDomain } {
        return AppError::TrashFailed;
    }
    #[allow(non_upper_case_globals)]
    match e.code() {
        NSFeatureUnsupportedError => AppError::TrashUnsupported,
        NSFileWriteNoPermissionError => AppError::NotAllowed,
        NSFileWriteVolumeReadOnlyError => AppError::ReadOnly,
        NSFileNoSuchFileError => AppError::Changed,
        _ => AppError::TrashFailed,
    }
}

/// How long Finder may wait for the user's password.
const FINDER_SECONDS: f64 = 600.0;

/// Ask Finder to move an item to the Trash, as if the user did it there. macOS asks for the password
/// itself, so Foldr never sees it. The first time, macOS also asks whether Foldr may control Finder.
pub fn ask_finder_to_trash(path: &Path) -> Result<()> {
    let code = |text: &[u8; 4]| u32::from_be_bytes(*text);
    let text = path.to_str().ok_or(AppError::TrashFailed)?;
    let url = NSURL::fileURLWithPath(&NSString::from_str(text));
    let finder = NSAppleEventDescriptor::descriptorWithBundleIdentifier(&NSString::from_str(
        "com.apple.finder",
    ));
    // Finder's `delete` command, which moves items to the Trash. -1 and 0 let macOS number the event.
    let event = NSAppleEventDescriptor::appleEventWithEventClass_eventID_targetDescriptor_returnID_transactionID(
        code(b"core"),
        code(b"delo"),
        Some(&finder),
        -1,
        0,
    );
    let item = NSAppleEventDescriptor::descriptorWithFileURL(&url);
    event.setParamDescriptor_forKeyword(&item, code(b"----"));
    let options = NSAppleEventSendOptions::WaitForReply | NSAppleEventSendOptions::CanInteract;
    let reply = event
        .sendEventWithOptions_timeout_error(options, FINDER_SECONDS)
        .map_err(|e| finder_error(e.code()))?;
    // Finder's own errors come in the reply.
    match reply.paramDescriptorForKeyword(code(b"errn")) {
        Some(error) if error.int32Value() != 0 => Err(finder_error(error.int32Value() as isize)),
        _ => Ok(()),
    }
}

/// The numbers are from macOS's `MacErrors.h`.
fn finder_error(code: isize) -> AppError {
    match code {
        // userCanceledErr
        -128 => AppError::Cancelled,
        // errAETimeout
        -1712 => AppError::FinderWaiting,
        // errAEEventNotPermitted, errAEEventWouldRequireUserConsent
        -1743 | -1744 => AppError::FinderDenied,
        _ => AppError::NotAllowed,
    }
}

pub struct Volume {
    pub free: u64,
    /// Other formats keep extended attributes in separate `._` files.
    pub apple_format: bool,
    /// Whether `rename_without_replacing` works.
    pub safe_rename: bool,
    /// Whether `clone_file` works.
    pub clones: bool,
}

pub fn volume(folder: &Path) -> io::Result<Volume> {
    #[repr(C)]
    struct Reply {
        length: u32,
        abilities: libc::vol_capabilities_attr_t,
    }
    // Both are plain numbers, so zeros are valid. macOS fills them in.
    let mut disk: libc::statfs = unsafe { zeroed() };
    let mut reply: Reply = unsafe { zeroed() };
    done(unsafe { libc::statfs(text(folder)?.as_ptr(), &mut disk) })?;
    let mut ask = libc::attrlist {
        bitmapcount: libc::ATTR_BIT_MAP_COUNT,
        reserved: 0,
        commonattr: 0,
        volattr: libc::ATTR_VOL_INFO | libc::ATTR_VOL_CAPABILITIES,
        dirattr: 0,
        fileattr: 0,
        forkattr: 0,
    };
    // macOS answers this only for the disk's top folder.
    done(unsafe {
        libc::getattrlist(
            disk.f_mntonname.as_ptr(),
            (&raw mut ask).cast(),
            (&raw mut reply).cast(),
            size_of::<Reply>(),
            0,
        )
    })?;
    let list = libc::VOL_CAPABILITIES_INTERFACES;
    let known = reply.abilities.valid[list] & reply.abilities.capabilities[list];
    let format: Vec<u8> = disk.f_fstypename.iter().map(|c| *c as u8).collect();
    Ok(Volume {
        free: disk.f_bavail * u64::from(disk.f_bsize),
        apple_format: format.starts_with(b"apfs\0") || format.starts_with(b"hfs\0"),
        safe_rename: known & libc::VOL_CAP_INT_RENAME_EXCL != 0,
        clones: known & libc::VOL_CAP_INT_CLONE != 0,
    })
}

/// Check that the user may add and remove items in this folder.
pub fn can_change_folder(folder: &Path) -> io::Result<()> {
    let allowed = libc::W_OK | libc::X_OK;
    done(unsafe { libc::access(text(folder)?.as_ptr(), allowed) })
}

/// Check that the user may delete this item. An access rule can forbid it for a single item.
pub fn can_delete(path: &Path) -> io::Result<()> {
    // From macOS's `sys/unistd.h`. `libc` doesn't have it.
    const DELETE_OK: c_int = 1 << 12;
    let (path, flag) = (text(path)?, libc::AT_SYMLINK_NOFOLLOW);
    done(unsafe { libc::faccessat(libc::AT_FDCWD, path.as_ptr(), DELETE_OK, flag) })
}

/// Make a copy that shares its data with the original until one of them changes. This is instant,
/// but works only within some disks. It never replaces anything.
pub fn clone_file(from: &File, to: &Path) -> io::Result<()> {
    let to = text(to)?;
    done(unsafe { libc::fclonefileat(from.as_raw_fd(), libc::AT_FDCWD, to.as_ptr(), 0) })
}

/// Ask macOS not to keep the file's data in memory, so checking a copy reads it from the disk.
pub fn skip_cache(file: &File) {
    // If this fails, the file still works as usual.
    unsafe { libc::fcntl(file.as_raw_fd(), libc::F_NOCACHE, 1) };
}

/// Send the file's data to the disk. `File::sync_all` also makes the disk store it, which is slow,
/// so call that once at the end.
pub fn send_to_disk(file: &File) -> io::Result<()> {
    done(unsafe { libc::fsync(file.as_raw_fd()) })
}

// From macOS's `sys/acl.h`. `libc` doesn't have these.
extern "C" {
    fn acl_init(count: c_int) -> *mut c_void;
    fn acl_get_link_np(path: *const c_char, kind: c_int) -> *mut c_void;
    fn acl_set_link_np(path: *const c_char, kind: c_int, list: *mut c_void) -> c_int;
    fn acl_free(list: *mut c_void) -> c_int;
}
const ACL_TYPE_EXTENDED: c_int = 0x100;

/// Set an access control list that macOS allocated, then free it.
fn set_access_list(path: &Path, list: *mut c_void) -> io::Result<()> {
    if list.is_null() {
        return Err(io::Error::last_os_error());
    }
    let result = text(path)
        .and_then(|p| done(unsafe { acl_set_link_np(p.as_ptr(), ACL_TYPE_EXTENDED, list) }));
    unsafe { acl_free(list) };
    result
}

/// Copy the access control list, which can hold more rules than the basic permissions. Don't use
/// `copyfile` for this, because it also changes the mark that macOS puts on downloaded files.
pub fn copy_access_list(from: &Path, to: &Path) -> io::Result<()> {
    let path = text(from)?;
    let list = unsafe { acl_get_link_np(path.as_ptr(), ACL_TYPE_EXTENDED) };
    if list.is_null() {
        let e = io::Error::last_os_error();
        return match e.raw_os_error() {
            // There are no rules, or the disk can't store any.
            Some(libc::ENOENT | libc::ENOTSUP) => Ok(()),
            _ => Err(e),
        };
    }
    set_access_list(to, list)
}

/// Remove every rule from the access control list.
pub fn clear_access_list(path: &Path) -> io::Result<()> {
    set_access_list(path, unsafe { acl_init(1) })
}

/// Set flags such as locked and hidden.
pub fn set_flags(path: &Path, flags: u32) -> io::Result<()> {
    done(unsafe { libc::lchflags(text(path)?.as_ptr(), flags) })
}

/// Read extended attributes, except those that macOS manages itself and apps can't copy.
pub fn attributes(path: &Path) -> io::Result<BTreeMap<Vec<u8>, Vec<u8>>> {
    const MANAGED: [&[u8]; 2] = [b"com.apple.provenance", b"com.apple.macl"];
    let text = text(path)?;
    // Ask for the size, then for the data.
    let read = |get: &dyn Fn(*mut c_void, usize) -> isize| -> io::Result<Vec<u8>> {
        let size = |n: isize| usize::try_from(n).map_err(|_| io::Error::last_os_error());
        let mut data = vec![0u8; size(get(null_mut(), 0))?];
        let length = size(get(data.as_mut_ptr().cast(), data.len()))?;
        data.truncate(length);
        Ok(data)
    };
    let flag = libc::XATTR_NOFOLLOW;
    let names =
        match read(&|to, size| unsafe { libc::listxattr(text.as_ptr(), to.cast(), size, flag) }) {
            // Disks that keep attributes in `._` files don't allow any on those files.
            Err(e) if e.raw_os_error() == Some(libc::EPERM) && is_details_name(path) => Vec::new(),
            names => names?,
        };
    let mut found = BTreeMap::new();
    for name in names.split(|b| *b == 0) {
        if name.is_empty() || MANAGED.contains(&name) {
            continue;
        }
        let key = CString::new(name)?;
        let value = read(&|to, size| unsafe {
            libc::getxattr(text.as_ptr(), key.as_ptr(), to, size, 0, flag)
        })?;
        found.insert(name.to_vec(), value);
    }
    Ok(found)
}

fn is_details_name(path: &Path) -> bool {
    path.file_name()
        .is_some_and(|n| n.as_bytes().starts_with(b"._"))
}

pub fn set_attribute(path: &Path, name: &[u8], value: &[u8]) -> io::Result<()> {
    let (path, name) = (text(path)?, CString::new(name)?);
    let flag = libc::XATTR_NOFOLLOW;
    done(unsafe {
        libc::setxattr(
            path.as_ptr(),
            name.as_ptr(),
            value.as_ptr().cast(),
            value.len(),
            0,
            flag,
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn explains_why_finder_did_not_move_an_app() {
        for (code, error) in [
            (-128, AppError::Cancelled),
            (-1712, AppError::FinderWaiting),
            (-1743, AppError::FinderDenied),
            (-1744, AppError::FinderDenied),
            (-5000, AppError::NotAllowed),
        ] {
            assert_eq!(finder_error(code), error, "{code}");
        }
    }
}
