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
