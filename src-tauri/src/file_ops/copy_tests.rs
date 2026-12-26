//! These tests change files only on their own temporary disks.
use super::{
    copy::{copy, Control, Copied, Detail, Progress, Step, Stopped},
    macos::{set_attribute, set_flags},
    test_disk::Disk,
};
use crate::{error::AppError, registry::Identity};
use std::{
    cell::Cell,
    collections::BTreeSet,
    fs::{self, FileTimes, Permissions},
    os::{
        macos::fs::MetadataExt as _,
        unix::fs::{symlink, FileExt, MetadataExt, PermissionsExt},
    },
    path::{Path, PathBuf},
    process::Command,
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, UNIX_EPOCH},
};

type Outcome = Result<Copied, Stopped>;

const COMPLETE: Outcome = Ok(Copied {
    lost: BTreeSet::new(),
    leftover: None,
});

fn stopped(error: AppError) -> Outcome {
    Err(error.into())
}

pub(super) fn run(program: &str, args: &[&str], last: &Path) -> String {
    let out = Command::new(program).args(args).arg(last).output().unwrap();
    let error = String::from_utf8_lossy(&out.stderr);
    assert!(out.status.success(), "{program} {args:?}: {error}");
    String::from_utf8(out.stdout).unwrap()
}

fn copy_with(from: &Path, folder: &Path, cancel: &AtomicBool, on: &dyn Fn(Progress)) -> Outcome {
    let identity = Identity::of(&fs::symlink_metadata(from).unwrap());
    let control = Control {
        id: "test",
        cancel,
        report: on,
    };
    copy(from, identity, folder, "copy", &control)
}

fn simple(from: &Path, folder: &Path) -> Outcome {
    copy_with(from, folder, &AtomicBool::new(false), &|_| {})
}

/// Copy, and do something once when a step is reached and some of its bytes are finished.
fn copy_and(from: &Path, folder: &Path, step: Step, act: impl Fn(&AtomicBool)) -> Outcome {
    let (cancel, reached) = (AtomicBool::new(false), Cell::new(false));
    let result = copy_with(from, folder, &cancel, &|p| {
        if p.step == step && (p.done > 0 || step == Step::Checking) && !reached.replace(true) {
            act(&cancel);
        }
    });
    assert!(reached.get(), "the copy never reached {step:?}");
    result
}

/// Data without empty parts.
pub(super) fn data(size: usize) -> Vec<u8> {
    (0..size as u32)
        .map(|i| (i.wrapping_mul(2_654_435_761) >> 24) as u8 | 1)
        .collect()
}

pub(super) fn names(folder: &Path) -> Vec<String> {
    let mut names: Vec<_> = fs::read_dir(folder)
        .unwrap()
        .map(|e| e.unwrap().file_name().into_string().unwrap())
        // macOS adds these to a new disk.
        .filter(|n| n != ".fseventsd" && n != ".Trashes" && n != ".Spotlight-V100")
        .collect();
    names.sort();
    names
}

/// Everything that must be the same in the copy, read without the code being tested.
pub(super) fn describe(top: &Path) -> Vec<String> {
    let mut found = Vec::new();
    let mut waiting = vec![top.to_path_buf()];
    while let Some(path) = waiting.pop() {
        let m = fs::symlink_metadata(&path).unwrap();
        let inside = path.strip_prefix(top).unwrap().display().to_string();
        if m.is_symlink() {
            found.push(format!("{inside} -> {:?}", fs::read_link(&path).unwrap()));
            continue;
        }
        let contents = if m.is_dir() {
            for entry in fs::read_dir(&path).unwrap() {
                waiting.push(entry.unwrap().path());
            }
            "folder".into()
        } else {
            run("shasum", &["-b"], &path)[..40].to_string()
        };
        // The access rules follow the first line.
        let rules = run("ls", &["-lde"], &path);
        let rules: Vec<_> = rules.lines().skip(1).collect();
        // The compression flag belongs to the disk.
        let flags = m.st_flags() & !0x20;
        found.push(format!(
            "{inside} {contents} {:o} {flags:x} {:?} {:?} {rules:?} {}",
            m.mode(),
            m.modified().unwrap(),
            m.created().unwrap(),
            attributes(&path)
        ));
    }
    found.sort();
    found
}

fn attributes(path: &Path) -> String {
    let all = run("xattr", &[], path);
    let mut text = String::new();
    // macOS manages this one.
    for name in all.lines().filter(|n| *n != "com.apple.provenance") {
        text += &format!("{name}={}", run("xattr", &["-px", name], path));
    }
    text
}

pub(super) fn tag(path: &Path) {
    let name = "com.apple.metadata:_kMDItemUserTags";
    run("xattr", &["-w", name, "test tag"], path);
}

/// A folder with everything a copy must keep.
pub(super) fn full_folder(top: &Path) {
    let at = |name: &str| top.join(name);
    fs::create_dir_all(at("nested/deep")).unwrap();
    fs::create_dir(at("empty folder")).unwrap();
    fs::write(at("empty"), "").unwrap();
    fs::write(at("big"), data(3 * (1 << 20) + 123)).unwrap();
    fs::write(at("nested/Žluťoučký kůň.txt"), "text").unwrap();
    fs::write(at("nested/deep/last"), "last").unwrap();
    fs::write(at(&"n".repeat(255)), "long name").unwrap();
    fs::write(at("._own"), "a normal file").unwrap();
    symlink("nested", at("link")).unwrap();
    symlink("/no/such/item", at("broken link")).unwrap();
    symlink("..", at("nested/loop")).unwrap();
    fs::hard_link(at("big"), at("hard link")).unwrap();
    // A file with a large empty part.
    let sparse = fs::File::create(at("sparse")).unwrap();
    sparse.write_all_at(b"start", 0).unwrap();
    sparse.write_all_at(b"end", 12 << 20).unwrap();

    tag(&at("nested"));
    tag(&at("empty"));
    let fork = "com.apple.ResourceFork";
    run("xattr", &["-w", fork, "a resource fork"], &at("big"));
    let quarantine = "0081;65920080;Safari;";
    let args = ["-w", "com.apple.quarantine", quarantine];
    run("xattr", &args, &at("nested/deep/last"));

    for (name, mode) in [
        ("empty", 0o600),
        ("big", 0o755),
        ("nested/deep/last", 0o444),
    ] {
        fs::set_permissions(at(name), Permissions::from_mode(mode)).unwrap();
    }
    run("chmod", &["+a", "everyone deny delete"], &at("empty"));
    run("chmod", &["+a", "everyone deny delete"], &at("nested"));
    let old = UNIX_EPOCH + Duration::new(1_000_000_000, 123_456_789);
    let nested = fs::File::open(at("nested/deep")).unwrap();
    nested
        .set_times(FileTimes::new().set_modified(old))
        .unwrap();
    run("chflags", &["hidden"], &at("sparse"));
    run("chflags", &["uchg"], &at("nested/deep/last"));
    run("chflags", &["uchg"], &at("nested/deep"));
    fs::set_permissions(at("empty folder"), Permissions::from_mode(0o500)).unwrap();
}

#[test]
fn keeps_contents_and_details() {
    let (one, two) = (Disk::new("APFS"), Disk::new("Case-sensitive APFS"));
    let from = one.path().join("folder");
    full_folder(&from);
    // Also protect the folder itself, as macOS does with Documents.
    run("chmod", &["+a", "everyone deny delete"], &from);
    fs::set_permissions(&from, Permissions::from_mode(0o500)).unwrap();
    run("chflags", &["uchg"], &from);
    let before = describe(&from);

    for (disk, kind) in [(&one, "same disk"), (&two, "other disk")] {
        let folder = disk.path().join("to");
        fs::create_dir(&folder).unwrap();
        assert_eq!(simple(&from, &folder), COMPLETE, "{kind}");
        assert_eq!(names(&folder), ["copy"], "{kind}");
        assert_eq!(describe(&folder.join("copy")), before, "{kind}");
        let sparse = fs::metadata(folder.join("copy/sparse")).unwrap();
        assert!(sparse.blocks() * 512 < 4 << 20, "{kind}: {sparse:?}");
    }
    assert_eq!(describe(&from), before);

    // Changing the copy must not change the original.
    let copied = one.path().join("to/copy/big");
    fs::write(copied, "new").unwrap();
    assert_eq!(describe(&from), before);
}

/// macOS compresses files by keeping their data in a hidden attribute. System files use this.
fn compressed_file(path: &Path) {
    let text = b"kept in an attribute";
    // The mark, the kind (3: inside the attribute), the size, and 0xff for data stored as it is.
    let mut value = b"fpmc\x03\0\0\0".to_vec();
    value.extend((text.len() as u64).to_le_bytes());
    value.push(0xff);
    value.extend(text);
    fs::write(path, "").unwrap();
    set_attribute(path, b"com.apple.decmpfs", &value).unwrap();
    set_flags(path, 0x20).unwrap();
    assert_eq!(fs::read(path).unwrap(), text);
    assert_ne!(fs::metadata(path).unwrap().st_flags() & 0x20, 0);
}

#[test]
fn copies_single_items() {
    let (one, two) = (Disk::new("APFS"), Disk::new("APFS"));
    let at = |name: &str| one.path().join(name);
    fs::write(at("locked"), "locked").unwrap();
    fs::set_permissions(at("locked"), Permissions::from_mode(0o400)).unwrap();
    run("chmod", &["+a", "everyone deny delete"], &at("locked"));
    run("chflags", &["uchg"], &at("locked"));
    fs::write(at("empty"), "").unwrap();
    symlink("/no/such/item", at("link")).unwrap();
    compressed_file(&at("compressed"));

    for name in ["locked", "empty", "link", "compressed"] {
        for disk in [&one, &two] {
            let folder = disk.path().join(format!("to {name}"));
            fs::create_dir(&folder).unwrap();
            assert_eq!(simple(&at(name), &folder), COMPLETE, "{name}");
            assert_eq!(names(&folder), ["copy"]);
            assert_eq!(describe(&folder.join("copy")), describe(&at(name)));
        }
    }
}

#[test]
fn reports_progress_in_order() {
    let (one, two) = (Disk::new("APFS"), Disk::new("APFS"));
    let from = one.path().join("folder");
    fs::create_dir(&from).unwrap();
    fs::write(from.join("a"), data(5 << 20)).unwrap();
    fs::write(from.join("b"), data(10)).unwrap();
    let total = (5 << 20) + 10;
    for disk in [&one, &two] {
        let seen = std::cell::RefCell::new(Vec::new());
        let result = copy_with(&from, &disk.path(), &AtomicBool::new(false), &|p| {
            assert_eq!(p.total, total);
            seen.borrow_mut().push((p.step as u8, p.done));
        });
        assert_eq!(result, COMPLETE);
        let seen = seen.into_inner();
        assert!(seen.is_sorted(), "{seen:?}");
        assert_eq!(seen.first(), Some(&(Step::Copying as u8, 0)));
        assert!(seen.contains(&(Step::Copying as u8, total)));
        assert!(seen.contains(&(Step::Checking as u8, total)));
        assert_eq!(seen.last(), Some(&(Step::Publishing as u8, total)));
    }
}

#[test]
fn copies_from_exfat_but_not_to_it() {
    let (exfat, apfs) = (Disk::new("ExFAT"), Disk::new("APFS"));
    let from = exfat.path().join("folder");
    fs::create_dir(&from).unwrap();
    fs::write(from.join("Žluťoučký kůň.txt"), data(2 << 20)).unwrap();
    tag(&from.join("Žluťoučký kůň.txt"));
    fs::write(from.join("._own"), "a normal file").unwrap();
    // exFAT keeps the tag in a separate file. The letters can be stored in two ways.
    assert_eq!(names(&from).len(), 3);

    let result = simple(&from, &apfs.path());
    assert_eq!(result, COMPLETE);
    let copied = apfs.path().join("copy");
    // The file with the tag became a real tag.
    let mut expected = names(&from);
    expected.retain(|n| n == "._own" || !n.starts_with("._"));
    assert_eq!(names(&copied), expected);
    for name in names(&copied) {
        let (a, b) = (from.join(&name), copied.join(&name));
        assert_eq!(fs::read(&a).unwrap(), fs::read(&b).unwrap());
        // exFAT doesn't allow attributes on `._` files.
        if name != "._own" {
            assert_eq!(attributes(&a), attributes(&b));
        }
        let modified = |p: &Path| fs::metadata(p).unwrap().modified().unwrap();
        assert_eq!(modified(&a), modified(&b));
    }

    let before = names(&exfat.path());
    for item in [&copied, &from] {
        let result = simple(item, &exfat.path());
        assert_eq!(result, stopped(AppError::CopyUnsupported));
    }
    assert_eq!(names(&exfat.path()), before);
}

#[test]
fn refuses_before_changing_anything() {
    let (one, two) = (Disk::new("APFS"), Disk::new("APFS"));
    let at = |name: &str| one.path().join(name);
    let to = two.path();
    fs::create_dir_all(at("folder/inside")).unwrap();
    fs::write(at("folder/a"), "a").unwrap();
    symlink(at("folder"), at("alias")).unwrap();

    for folder in ["folder", "folder/inside", "alias", "alias/inside"] {
        let result = simple(&at("folder"), &at(folder));
        assert_eq!(result, stopped(AppError::IntoItself), "{folder}");
    }
    assert_eq!(names(&at("folder")), ["a", "inside"]);

    // Something else took the name of the listed item.
    let old = Identity::of(&fs::metadata(at("folder/a")).unwrap());
    fs::rename(at("folder/a"), at("folder/b")).unwrap();
    fs::write(at("folder/a"), "new").unwrap();
    let (cancel, report) = (AtomicBool::new(false), |_| {});
    let control = Control {
        id: "test",
        cancel: &cancel,
        report: &report,
    };
    let result = copy(&at("folder/a"), old, &to, "copy", &control);
    assert_eq!(result, stopped(AppError::Changed));
    for (name, error) in [
        ("", AppError::NameRequired),
        ("../copy", AppError::NameInvalid),
    ] {
        let result = copy(&at("folder/a"), old, &to, name, &control);
        assert_eq!(result, stopped(error));
    }

    let missing = simple(&at("folder"), &at("gone"));
    assert_eq!(missing, stopped(AppError::NotFound));

    fs::create_dir(at("pipes")).unwrap();
    run("mkfifo", &[], &at("pipes/pipe"));
    for name in ["pipes", "pipes/pipe"] {
        let result = simple(&at(name), &to);
        assert_eq!(result, stopped(AppError::SpecialItem));
    }

    let mode = |m| fs::set_permissions(at("folder/inside"), Permissions::from_mode(m)).unwrap();
    mode(0o000);
    let result = simple(&at("folder"), &to);
    mode(0o755);
    assert_eq!(result, stopped(AppError::NoAccess));

    fs::create_dir(at("not allowed")).unwrap();
    fs::set_permissions(at("not allowed"), Permissions::from_mode(0o500)).unwrap();
    let result = simple(&at("folder"), &at("not allowed"));
    assert_eq!(result, stopped(AppError::NotAllowed));
    assert_eq!(names(&to), Vec::<String>::new());
}

#[test]
fn refuses_a_folder_with_another_disk_inside() {
    let (one, two) = (Disk::new("APFS"), Disk::new("APFS"));
    let outer = one.path().parent().unwrap().to_path_buf();
    assert_eq!(simple(&outer, &two.path()), stopped(AppError::DiskInside));
    assert_eq!(names(&two.path()), Vec::<String>::new());
}

#[test]
fn never_replaces_anything() {
    let disk = Disk::new("APFS");
    let from = disk.path().join("from");
    full_folder(&from);
    let make: [fn(&Path); 3] = [
        |p| fs::write(p, "keep").unwrap(),
        |p| fs::create_dir(p).unwrap(),
        |p| symlink("/no/such/item", p).unwrap(),
    ];
    for (n, make) in make.iter().enumerate() {
        for late in [false, true] {
            let folder = disk.path().join(format!("{n} {late}"));
            fs::create_dir(&folder).unwrap();
            let target = folder.join("copy");
            let result = if late {
                // The name is taken right before the copy would get it.
                copy_and(&from, &folder, Step::Publishing, |_| make(&target))
            } else {
                make(&target);
                simple(&from, &folder)
            };
            assert_eq!(result, stopped(AppError::NameTaken));
            // The hidden folder is gone, although the copy has locked items in it.
            assert_eq!(names(&folder), ["copy"]);
            let kept = fs::symlink_metadata(&target).unwrap();
            match n {
                0 => assert_eq!(fs::read(&target).unwrap(), b"keep"),
                1 => assert!(kept.is_dir() && names(&target).is_empty()),
                _ => assert!(kept.is_symlink()),
            }
        }
    }
}

#[test]
fn stops_when_two_names_clash() {
    let (one, two) = (Disk::new("Case-sensitive APFS"), Disk::new("APFS"));
    let from = one.path().join("folder");
    fs::create_dir(&from).unwrap();
    fs::write(from.join("a"), "a").unwrap();
    fs::write(from.join("A"), "A").unwrap();
    let result = simple(&from, &two.path());
    assert_eq!(result, stopped(AppError::NamesClash));
    assert_eq!(names(&two.path()), Vec::<String>::new());
}

#[test]
fn cancelling_leaves_nothing_behind() {
    let (one, two) = (Disk::new("APFS"), Disk::new("APFS"));
    let from = one.path().join("folder");
    full_folder(&from);
    let before = describe(&from);
    for step in [Step::Copying, Step::Checking, Step::Publishing] {
        let result = copy_and(&from, &two.path(), step, |cancel| {
            cancel.store(true, Ordering::Relaxed);
        });
        assert_eq!(result, stopped(AppError::Cancelled), "{step:?}");
        assert_eq!(names(&two.path()), Vec::<String>::new(), "{step:?}");
    }
    assert_eq!(describe(&from), before);
}

#[test]
fn never_publishes_a_wrong_or_outdated_copy() {
    let (one, two) = (Disk::new("APFS"), Disk::new("APFS"));
    let from = one.path().join("folder");
    fs::create_dir(&from).unwrap();
    fs::write(from.join("a"), data(3 << 20)).unwrap();
    fs::write(from.join("b"), "b").unwrap();
    let made = || -> PathBuf {
        let hidden = names(&two.path());
        two.path().join(&hidden[0]).join("item")
    };
    let nothing_left = |result: Outcome, error: AppError| {
        assert_eq!(result, stopped(error));
        assert_eq!(names(&two.path()), Vec::<String>::new());
    };

    // One wrong byte in the copy.
    let result = copy_and(&from, &two.path(), Step::Checking, |_| {
        let copy = fs::OpenOptions::new().write(true).open(made().join("a"));
        copy.unwrap().write_all_at(&[0], 2 << 20).unwrap();
    });
    nothing_left(result, AppError::CopyDiffers);
    // An item is missing from the copy.
    let result = copy_and(&from, &two.path(), Step::Checking, |_| {
        fs::write(made().join("extra"), "").unwrap();
    });
    nothing_left(result, AppError::CopyDiffers);
    // The original changes while it's being copied.
    let result = copy_and(&from, &two.path(), Step::Copying, |_| {
        fs::write(from.join("b"), "c").unwrap();
    });
    nothing_left(result, AppError::Changed);
    let result = copy_and(&from, &two.path(), Step::Checking, |_| {
        fs::write(from.join("new"), "").unwrap();
    });
    nothing_left(result, AppError::Changed);
    // The original is replaced with a link to another file.
    let result = copy_and(&from, &two.path(), Step::Copying, |_| {
        fs::remove_file(from.join("b")).unwrap();
        symlink("a", from.join("b")).unwrap();
    });
    nothing_left(result, AppError::Changed);
    assert_eq!(names(&from), ["a", "b", "new"]);
}

#[test]
fn stops_when_the_disk_is_full() {
    let (one, two) = (Disk::new("APFS"), Disk::new("APFS"));
    let from = one.path().join("big");
    fs::write(&from, data(8 << 20)).unwrap();
    // Another app fills the disk during the copy.
    let filler = two.path().join("filler");
    let result = copy_and(&from, &two.path(), Step::Copying, |_| {
        let mut size = 16 << 20;
        let file = fs::File::create(&filler).unwrap();
        let (mut at, block) = (0, data(16 << 20));
        while size >= 4096 {
            match file.write_all_at(&block[..size], at) {
                Ok(()) => at += size as u64,
                Err(_) => size /= 2,
            }
        }
        file.sync_all().unwrap();
    });
    assert_eq!(result, stopped(AppError::DiskFull));
    assert_eq!(names(&two.path()), ["filler"]);
    // This time it's known before the copy starts.
    let result = copy_with(&from, &two.path(), &AtomicBool::new(false), &|_| {
        panic!("the copy must not start");
    });
    assert_eq!(result, stopped(AppError::DiskFull));
    assert_eq!(fs::read(&from).unwrap(), data(8 << 20));
}

#[test]
fn says_what_may_be_left_when_the_disk_disconnects() {
    let (one, two) = (Disk::new("APFS"), Disk::new("APFS"));
    let from = one.path().join("big");
    fs::write(&from, data(8 << 20)).unwrap();
    let result = copy_and(&from, &two.path(), Step::Copying, |_| two.detach());
    let Err(Stopped { error, leftover }) = result else {
        panic!("{result:?}");
    };
    assert_eq!(error, AppError::NotFound);
    let leftover = leftover.expect("something may be left on the disk");
    assert_eq!(fs::read(&from).unwrap(), data(8 << 20));
    two.attach(&[]);
    let found = names(&two.path());
    assert!(found.iter().all(|n| *n == leftover), "{found:?}");

    // The original's disk disconnects. The other disk is still there and must be clean.
    let clean = Disk::new("APFS");
    let result = copy_and(&from, &clean.path(), Step::Copying, |_| one.detach());
    assert_eq!(result, stopped(AppError::Changed));
    assert_eq!(names(&clean.path()), Vec::<String>::new());
    one.attach(&[]);
    assert_eq!(fs::read(&from).unwrap(), data(8 << 20));
}

#[test]
fn reports_details_it_could_not_keep() {
    let disk = Disk::new("APFS");
    let from = disk.path().join("program");
    fs::write(&from, "program").unwrap();
    fs::set_permissions(&from, Permissions::from_mode(0o4755)).unwrap();
    let copied = simple(&from, &disk.path()).unwrap();
    assert_eq!(copied.lost, BTreeSet::from([Detail::Permissions]));
    let mode = fs::metadata(disk.path().join("copy")).unwrap().mode();
    assert_eq!(mode & 0o7777, 0o755);
}

#[test]
fn copies_on_a_disk_that_cannot_clone() {
    // The older Mac format has safe renames, but every copy needs its own space.
    let (disk, other) = (Disk::new("HFS+"), Disk::new("APFS"));
    let from = disk.path().join("folder");
    full_folder(&from);
    // This format has no files with empty parts.
    fs::remove_file(from.join("sparse")).unwrap();
    let before = describe(&from);
    fs::create_dir(disk.path().join("to")).unwrap();
    assert_eq!(simple(&from, &disk.path().join("to")), COMPLETE);
    assert_eq!(describe(&disk.path().join("to/copy")), before);

    let big = disk.path().join("big");
    fs::write(&big, data(6 << 20)).unwrap();
    let kept = names(&disk.path());
    let result = copy_with(&big, &disk.path(), &AtomicBool::new(false), &|_| {
        panic!("the copy must not start");
    });
    assert_eq!(result, stopped(AppError::DiskFull));
    assert_eq!(names(&disk.path()), kept);

    // Between the two Mac formats. The older one keeps only whole seconds.
    assert_eq!(simple(&from, &other.path()), COMPLETE);
    assert_eq!(describe(&other.path().join("copy")), before);
    let small = other.path().join("small");
    fs::write(&small, "small").unwrap();
    tag(&small);
    assert_eq!(simple(&small, &disk.path()), COMPLETE);
    let copied = disk.path().join("copy");
    assert_eq!(fs::read(&copied).unwrap(), b"small");
    assert_eq!(attributes(&copied), attributes(&small));
}
