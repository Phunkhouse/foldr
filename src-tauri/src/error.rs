use serde::Serialize;
use std::{io, path::Path};

/// Errors the UI can explain in the user's language. They contain no paths except a disk's name.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "code", content = "detail", rename_all = "camelCase")]
pub enum AppError {
    NotFound,
    NoAccess,
    NotFolder,
    /// The disk with this name isn't connected.
    DiskOff(String),
    /// The text isn't a full path.
    InvalidPath,
    /// The item changed or disappeared after it was listed.
    Changed,
    OpenFailed,
    NameRequired,
    /// The name has a character that isn't allowed, or it's `.` or `..`.
    NameInvalid,
    NameTooLong,
    /// Another item in the folder has this name.
    NameTaken,
    /// The item or its folder is locked, or the user may not change it.
    NotAllowed,
    ReadOnly,
    /// The disk can't rename without a risk of replacing another item.
    RenameUnsupported,
    /// The disk has no Trash.
    TrashUnsupported,
    /// macOS couldn't move the item to the Trash. It's still in its folder.
    TrashFailed,
    /// Only Finder can move this app, and Foldr may not control Finder.
    FinderDenied,
    /// Finder didn't answer in time. It may still be waiting for the password, and move the app later.
    FinderWaiting,
    /// The item isn't in its folder, but macOS didn't confirm that it's in the Trash.
    WhereUnknown,
    Cancelled,
    /// Another copy is still running.
    Busy,
    DiskFull,
    /// A folder can't be copied into itself or a folder inside it.
    IntoItself,
    /// The item is or contains something that isn't a file, folder or link, such as a socket.
    SpecialItem,
    /// Another disk is connected inside the folder.
    DiskInside,
    /// The disk can't take a copy without a risk of replacing another item.
    CopyUnsupported,
    /// One of the disks can't move an item without a risk of replacing another one.
    MoveUnsupported,
    /// The item is already in this folder.
    SameFolder,
    /// The other disk can't keep the item's tags or dates, so it wasn't moved.
    DetailsLost,
    /// Two names in the folder are the same name on the other disk, such as `a` and `A`.
    NamesClash,
    /// The copy isn't the same as the original.
    CopyDiffers,
    /// The archive can't be read, or its contents don't match its checksums.
    ArchiveDamaged,
    /// The archive has a password or uses a format Foldr can't read.
    ArchiveUnsupported,
    /// The archive has a path that leads outside the folder it's extracted to.
    ArchiveUnsafe,
    /// The clipboard has no files or folders.
    NothingToPaste,
    /// macOS didn't accept the items for the clipboard, or didn't answer.
    ClipboardFailed,
    /// macOS couldn't eject the disk, or only some of the disks on the same device.
    EjectFailed,
    /// Foldr can't save this path because it isn't valid Unicode.
    PathNotSupported,
    /// Foldr's settings couldn't be saved.
    SaveFailed,
    /// A newer Foldr version saved this file, or Foldr can't read it. Foldr won't overwrite it.
    SettingsLocked,
    Internal(String),
}

pub type Result<T> = std::result::Result<T, AppError>;

impl From<io::Error> for AppError {
    fn from(e: io::Error) -> Self {
        match e.kind() {
            io::ErrorKind::NotFound => Self::NotFound,
            io::ErrorKind::PermissionDenied => Self::NoAccess,
            io::ErrorKind::NotADirectory => Self::NotFolder,
            kind => Self::Internal(kind.to_string()),
        }
    }
}

impl AppError {
    /// Explain why a change to the user's files failed.
    pub fn from_change(e: io::Error) -> Self {
        match e.raw_os_error() {
            Some(libc::EEXIST | libc::ENOTEMPTY) => Self::NameTaken,
            Some(libc::ENAMETOOLONG) => Self::NameTooLong,
            Some(libc::EINVAL | libc::EILSEQ) => Self::NameInvalid,
            Some(libc::EPERM | libc::EACCES) => Self::NotAllowed,
            Some(libc::EROFS) => Self::ReadOnly,
            Some(libc::ENOTSUP) => Self::RenameUnsupported,
            Some(libc::ENOSPC | libc::EDQUOT) => Self::DiskFull,
            // A folder in the path was replaced with a link.
            Some(libc::ELOOP) => Self::Changed,
            _ => e.into(),
        }
    }
}

/// If a path is missing because its disk isn't connected, say so.
pub fn explain(path: &Path, error: AppError) -> AppError {
    if error != AppError::NotFound {
        return error;
    }
    let mut parts = path.components();
    let on_disk =
        parts.next().is_some() && parts.next().is_some_and(|p| p.as_os_str() == "Volumes");
    match parts.next() {
        Some(disk) if on_disk && !Path::new("/Volumes").join(disk).exists() => {
            AppError::DiskOff(disk.as_os_str().to_string_lossy().into_owned())
        }
        _ => error,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_a_disconnected_disk() {
        let off = explain(
            Path::new("/Volumes/No Such Disk 42/Work"),
            AppError::NotFound,
        );
        assert_eq!(off, AppError::DiskOff("No Such Disk 42".into()));
        assert_eq!(
            explain(Path::new("/no/such/folder"), AppError::NotFound),
            AppError::NotFound
        );
        assert_eq!(
            explain(Path::new("/Volumes/No Such Disk 42"), AppError::NoAccess),
            AppError::NoAccess
        );
    }

    #[test]
    fn errors_have_stable_codes_for_the_ui() {
        let json = serde_json::to_string(&AppError::DiskOff("USB".into())).unwrap();
        assert_eq!(json, r#"{"code":"diskOff","detail":"USB"}"#);
        assert_eq!(
            serde_json::to_string(&AppError::NotFound).unwrap(),
            r#"{"code":"notFound"}"#
        );
    }
}
