use crate::error::{AppError, Result};
use objc2_foundation::{
    NSCocoaErrorDomain, NSError, NSFeatureUnsupportedError, NSFileManager, NSFileNoSuchFileError,
    NSFileWriteNoPermissionError, NSFileWriteVolumeReadOnlyError, NSString, NSURL,
};
use std::{ffi::CString, io, os::unix::ffi::OsStrExt, path::Path};

/// From macOS's `sys/stdio.h`: fail if any part of either path is a link. `libc` doesn't have it.
const RENAME_NOFOLLOW_ANY: libc::c_uint = 0x10;

/// macOS checks the new name and renames in one step, so nothing can take the name in between.
/// Disks that can't do this, such as exFAT, return an error and nothing changes.
pub fn rename_without_replacing(from: &Path, to: &Path) -> io::Result<()> {
    let text = |p: &Path| CString::new(p.as_os_str().as_bytes()).map_err(io::Error::from);
    let (from, to) = (text(from)?, text(to)?);
    let flags = libc::RENAME_EXCL | RENAME_NOFOLLOW_ANY;
    // Both strings are valid until the call returns.
    if unsafe { libc::renamex_np(from.as_ptr(), to.as_ptr(), flags) } == 0 {
        Ok(())
    } else {
        Err(io::Error::last_os_error())
    }
}

/// Use the Trash of the item's own disk. This never asks Finder, so it needs no extra permission.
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
