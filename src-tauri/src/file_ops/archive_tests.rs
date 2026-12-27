//! These tests change files only in their own temporary folders and disks.
use super::{
    archive::{compress, extract, safe_path, Archived, DOWNLOADED},
    copy::{Control, Progress, Step, Stopped},
    copy_tests::{data, names, run, tag},
    macos::{attributes, set_attribute},
    test_disk::Disk,
};
use crate::{error::AppError, registry::Identity};
use std::{
    cell::Cell,
    fs::{self, FileTimes, Permissions},
    io::Write,
    os::unix::fs::{symlink, MetadataExt, PermissionsExt},
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, UNIX_EPOCH},
};
use zip::{write::SimpleFileOptions, System, ZipWriter};

type Outcome = Result<Archived, Stopped>;

fn finished(name: &str) -> Outcome {
    Ok(Archived {
        name: name.into(),
        details_lost: false,
        leftover: None,
    })
}

/// The same, but some details couldn't be kept.
fn incomplete(name: &str) -> Outcome {
    finished(name).map(|a| Archived {
        details_lost: true,
        ..a
    })
}

fn stopped(error: AppError) -> Outcome {
    Err(error.into())
}

fn identity(path: &Path) -> Identity {
    Identity::of(&fs::symlink_metadata(path).unwrap())
}

/// Do something once when a step is reached.
fn with<T>(step: Step, act: impl Fn(&AtomicBool), work: impl FnOnce(&Control) -> T) -> T {
    let (cancel, reached) = (AtomicBool::new(false), Cell::new(false));
    let report = |p: Progress| {
        if p.step == step && !reached.replace(true) {
            act(&cancel);
        }
    };
    let result = work(&Control {
        id: "test",
        cancel: &cancel,
        report: &report,
    });
    assert!(reached.get(), "never reached {step:?}");
    result
}

fn simple<T>(work: impl FnOnce(&Control) -> T) -> T {
    work(&Control {
        id: "test",
        cancel: &AtomicBool::new(false),
        report: &|_| {},
    })
}

fn zip_up(items: &[&Path], name: &str) -> Outcome {
    let items: Vec<_> = items
        .iter()
        .map(|p| (p.to_path_buf(), identity(p)))
        .collect();
    simple(|control| compress(&items, name, control))
}

fn unzip(archive: &Path) -> Outcome {
    simple(|control| extract(archive, identity(archive), control))
}

struct Folder {
    _dir: tempfile::TempDir,
    top: PathBuf,
}

impl Folder {
    fn new() -> Self {
        let dir = tempfile::tempdir().unwrap();
        // The archive tests look for anything written above this folder.
        let top = fs::canonicalize(dir.path()).unwrap().join("in");
        fs::create_dir(&top).unwrap();
        Self { _dir: dir, top }
    }

    fn at(&self, path: &str) -> PathBuf {
        self.top.join(path)
    }

    /// Make an archive without any checks.
    fn archive(&self, build: impl FnOnce(&mut ZipWriter<fs::File>)) -> PathBuf {
        let path = self.at("test.zip");
        let mut zip = ZipWriter::new(fs::File::create(&path).unwrap());
        build(&mut zip);
        zip.finish().unwrap();
        path
    }

    /// Only these items are left, and nothing appeared outside.
    fn has(&self, expected: &[&str]) {
        assert_eq!(names(&self.top), expected);
        assert_eq!(names(self.top.parent().unwrap()), ["in"]);
    }
}

fn add(zip: &mut ZipWriter<fs::File>, name: &str, text: &str) {
    zip.start_file(name, SimpleFileOptions::default()).unwrap();
    zip.write_all(text.as_bytes()).unwrap();
}

/// Everything an archive must keep.
fn describe(top: &Path) -> Vec<String> {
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
            waiting.extend(fs::read_dir(&path).unwrap().map(|e| e.unwrap().path()));
            "folder".into()
        } else {
            run("shasum", &["-b"], &path)[..40].to_string()
        };
        found.push(format!("{inside} {contents} {:o} {}", m.mode(), m.mtime()));
    }
    found.sort();
    found
}

/// A folder with everything that is easy to lose.
fn sample(top: &Path) {
    fs::create_dir_all(top.join("Žluťoučký kůň/empty")).unwrap();
    fs::write(top.join("Žluťoučký kůň/ďábel.txt"), "ódy").unwrap();
    fs::write(top.join("nothing"), "").unwrap();
    fs::write(top.join(".hidden"), "x").unwrap();
    fs::write(top.join("big"), data(3 << 20)).unwrap();
    fs::write(top.join("run"), "#!/bin/sh").unwrap();
    fs::set_permissions(top.join("run"), Permissions::from_mode(0o755)).unwrap();
    fs::write(top.join("private"), "x").unwrap();
    fs::set_permissions(top.join("private"), Permissions::from_mode(0o600)).unwrap();
    symlink("Žluťoučký kůň/ďábel.txt", top.join("link")).unwrap();
    symlink("/no/such/item", top.join("broken")).unwrap();
    // An odd second and another season, so summer time and rounding would show.
    for (n, name) in [
        "nothing",
        "big",
        "run",
        "Žluťoučký kůň/empty",
        "Žluťoučký kůň",
        "",
    ]
    .iter()
    .enumerate()
    {
        let time = UNIX_EPOCH + Duration::from_secs(1_750_000_001 + n as u64 * 15_000_000);
        let file = fs::File::open(top.join(name)).unwrap();
        file.set_times(FileTimes::new().set_modified(time)).unwrap();
    }
}

#[test]
fn a_folder_comes_back_the_same() {
    let f = Folder::new();
    fs::create_dir(f.at("Work v1.2")).unwrap();
    sample(&f.at("Work v1.2"));
    let before = describe(&f.at("Work v1.2"));
    assert_eq!(
        zip_up(&[&f.at("Work v1.2")], "Work v1.2.zip"),
        finished("Work v1.2.zip")
    );
    assert_eq!(describe(&f.at("Work v1.2")), before);
    f.has(&["Work v1.2", "Work v1.2.zip"]);

    // The dot doesn't start an extension in a folder's name.
    assert_eq!(unzip(&f.at("Work v1.2.zip")), finished("Work v1.2 2"));
    assert_eq!(describe(&f.at("Work v1.2 2")), before);

    // The tools in macOS can read it too.
    run("unzip", &["-tqq"], &f.at("Work v1.2.zip"));
    fs::create_dir(f.at("ditto")).unwrap();
    let archive = f.at("Work v1.2.zip");
    run(
        "ditto",
        &["-x", "-k", archive.to_str().unwrap()],
        &f.at("ditto"),
    );
    // But ditto doesn't read the exact dates.
    let dateless = |lines: Vec<String>| -> Vec<String> {
        let cut = |l: String| match l.rsplit_once(' ') {
            Some((start, date)) if date.parse::<i64>().is_ok() => start.to_string(),
            _ => l,
        };
        lines.into_iter().map(cut).collect()
    };
    assert_eq!(
        dateless(describe(&f.at("ditto/Work v1.2"))),
        dateless(before)
    );
}

#[test]
fn several_items_go_into_a_new_folder() {
    let f = Folder::new();
    for name in ["a.txt", "b.txt"] {
        fs::write(f.at(name), name).unwrap();
    }
    let items = [f.at("a.txt"), f.at("b.txt")];
    let items = [items[0].as_path(), items[1].as_path()];
    assert_eq!(zip_up(&items, "Archive.zip"), finished("Archive.zip"));
    let first = fs::read(f.at("Archive.zip")).unwrap();
    // Nothing is replaced, and the next free name is used.
    assert_eq!(zip_up(&items, "Archive.zip"), finished("Archive 2.zip"));
    assert_eq!(fs::read(f.at("Archive.zip")).unwrap(), first);

    assert_eq!(unzip(&f.at("Archive.zip")), finished("Archive"));
    assert_eq!(names(&f.at("Archive")), ["a.txt", "b.txt"]);
    fs::write(f.at("Archive/a.txt"), "keep").unwrap();
    assert_eq!(unzip(&f.at("Archive.zip")), finished("Archive 2"));
    assert_eq!(fs::read(f.at("Archive/a.txt")).unwrap(), b"keep");
    assert_eq!(fs::read(f.at("Archive 2/a.txt")).unwrap(), b"a.txt");
}

#[test]
fn one_file_keeps_its_name_and_never_replaces() {
    let f = Folder::new();
    fs::write(f.at("notes.txt"), "old").unwrap();
    assert_eq!(
        zip_up(&[&f.at("notes.txt")], "notes.txt.zip"),
        finished("notes.txt.zip")
    );
    fs::write(f.at("notes.txt"), "new").unwrap();
    assert_eq!(unzip(&f.at("notes.txt.zip")), finished("notes 2.txt"));
    assert_eq!(fs::read(f.at("notes.txt")).unwrap(), b"new");
    assert_eq!(fs::read(f.at("notes 2.txt")).unwrap(), b"old");
    f.has(&["notes 2.txt", "notes.txt", "notes.txt.zip"]);
}

#[test]
fn reads_archives_from_finder() {
    let f = Folder::new();
    fs::create_dir(f.at("Work")).unwrap();
    sample(&f.at("Work"));
    // Finder's archives keep tags in a separate folder.
    tag(&f.at("Work/big"));
    // ditto writes dates in steps of two seconds.
    for name in [
        "Work/nothing",
        "Work/.hidden",
        "Work/private",
        "Work/run",
        "Work/big",
        "Work/Žluťoučký kůň/ďábel.txt",
        "Work/Žluťoučký kůň/empty",
        "Work/Žluťoučký kůň",
        "Work",
    ] {
        let time = UNIX_EPOCH + Duration::from_secs(1_750_000_000);
        let file = fs::File::open(f.at(name)).unwrap();
        file.set_times(FileTimes::new().set_modified(time)).unwrap();
    }
    let before = describe(&f.at("Work"));
    let work = f.at("Work");
    let args = ["-c", "-k", "--sequesterRsrc", "--keepParent"];
    let args = [&args[..], &[work.to_str().unwrap()]].concat();
    run("ditto", &args, &f.at("Work.zip"));
    // The archive really has what this tests.
    find(&fs::read(f.at("Work.zip")).unwrap(), b"__MACOSX/");
    assert_eq!(unzip(&f.at("Work.zip")), incomplete("Work 2"));
    assert_eq!(describe(&f.at("Work 2")), before);

    // Without that option, they are beside each file.
    let args = ["-c", "-k", "--keepParent", work.to_str().unwrap()];
    run("ditto", &args, &f.at("Beside.zip"));
    find(&fs::read(f.at("Beside.zip")).unwrap(), b"Work/._big");
    assert_eq!(unzip(&f.at("Beside.zip")), incomplete("Work 3"));
    assert_eq!(describe(&f.at("Work 3")), before);
    // But a file that only looks like that is the user's.
    let archive = f.archive(|zip| add(zip, "._alone", "x"));
    assert_eq!(unzip(&archive), finished("._alone"));
}

#[test]
fn says_that_tags_are_not_in_the_archive() {
    let f = Folder::new();
    fs::create_dir(f.at("Work")).unwrap();
    fs::write(f.at("Work/a"), "a").unwrap();
    tag(&f.at("Work/a"));
    let made = zip_up(&[&f.at("Work")], "Work.zip").unwrap();
    assert!(made.details_lost);
}

#[test]
fn says_which_extracted_details_are_missing() {
    let f = Folder::new();
    let cases = [
        ("com.apple.ResourceFork", true),
        ("com.apple.metadata:_kMDItemUserTags", true),
        // Nobody would miss this one.
        ("test.other", false),
    ];
    for (n, (name, lost)) in cases.into_iter().enumerate() {
        let item = f.at(&format!("item {n}"));
        fs::write(&item, "x").unwrap();
        set_attribute(&item, name.as_bytes(), b"some value").unwrap();
        for option in ["--sequesterRsrc", "--rsrc"] {
            let archive = f.at("made.zip");
            let args = ["-c", "-k", option, item.to_str().unwrap()];
            run("ditto", &args, &archive);
            find(&fs::read(&archive).unwrap(), b"._item");
            assert_eq!(
                unzip(&archive).unwrap().details_lost,
                lost,
                "{name} {option}"
            );
            fs::remove_file(&archive).unwrap();
        }
    }
}

#[test]
fn compressing_keeps_the_download_mark() {
    let mark = |path: &Path| attributes(path).unwrap().remove(DOWNLOADED);
    let f = Folder::new();
    fs::create_dir_all(f.at("Work/deep")).unwrap();
    fs::write(f.at("Work/deep/app"), "x").unwrap();
    fs::write(f.at("Work/approved"), "x").unwrap();
    assert_eq!(zip_up(&[&f.at("Work")], "Plain.zip"), finished("Plain.zip"));
    assert_eq!(mark(&f.at("Plain.zip")), None);

    // The user already opened the first one, but not the second. The archive gets the stricter mark.
    let (approved, new) = (b"00c3;5f0;Safari;", b"0083;5f0;Safari;");
    set_attribute(&f.at("Work/approved"), DOWNLOADED, approved).unwrap();
    assert_eq!(zip_up(&[&f.at("Work")], "One.zip"), finished("One.zip"));
    assert_eq!(mark(&f.at("One.zip")).unwrap(), approved);
    set_attribute(&f.at("Work/deep/app"), DOWNLOADED, new).unwrap();
    assert_eq!(zip_up(&[&f.at("Work")], "Both.zip"), finished("Both.zip"));
    assert_eq!(mark(&f.at("Both.zip")).unwrap(), new);

    assert_eq!(unzip(&f.at("Both.zip")), finished("Work 2"));
    for path in ["Work 2", "Work 2/approved", "Work 2/deep/app"] {
        assert_eq!(mark(&f.at(path)).unwrap(), new, "{path}");
    }
    assert_eq!(unzip(&f.at("Plain.zip")), finished("Work 3"));
    assert_eq!(mark(&f.at("Work 3/deep/app")), None);
}

#[test]
fn downloaded_files_stay_marked() {
    let f = Folder::new();
    let archive = f.archive(|zip| {
        zip.add_directory("Work/", SimpleFileOptions::default())
            .unwrap();
        add(zip, "Work/new/app", "x");
        // The mark must be there even if the file can't be changed afterwards.
        let locked = SimpleFileOptions::default().unix_permissions(0o444);
        zip.start_file("Work/locked", locked).unwrap();
        let options = SimpleFileOptions::default();
        zip.add_symlink("Work/link", "/no/such/item", options)
            .unwrap();
    });
    let mark = b"0083;5f0;Safari;";
    set_attribute(&archive, DOWNLOADED, mark).unwrap();
    assert_eq!(unzip(&archive), finished("Work"));
    for path in [
        "Work",
        "Work/new",
        "Work/new/app",
        "Work/locked",
        "Work/link",
    ] {
        let found = attributes(&f.at(path)).unwrap();
        assert_eq!(found.get(DOWNLOADED).unwrap(), mark, "{path}");
    }
}

#[test]
fn reads_backslashes_only_from_windows() {
    let windows = |name: &'static str| {
        move |zip: &mut ZipWriter<fs::File>| {
            let options = SimpleFileOptions::default().system(System::Dos);
            zip.start_file(name, options).unwrap();
        }
    };
    let f = Folder::new();
    assert_eq!(
        unzip(&f.archive(windows("Work\\new\\a.txt"))),
        finished("Work")
    );
    assert!(f.at("Work/new/a.txt").is_file());
    let archive = f.archive(windows("..\\evil"));
    assert_eq!(unzip(&archive), stopped(AppError::ArchiveUnsafe));
    f.has(&["Work", "test.zip"]);
    // On a Mac, it can be a part of the name.
    let archive = f.archive(|zip| add(zip, "a\\b", "x"));
    assert_eq!(unzip(&archive), finished("a\\b"));
}

#[test]
fn paths_stay_inside() {
    for bad in ["/a", "../a", "a/../../b", "a/..", "..", "a\0b", "//a"] {
        assert_eq!(safe_path(bad), Err(AppError::ArchiveUnsafe), "{bad:?}");
    }
    for (name, path) in [
        ("./a//b/", "a/b"),
        ("..a/b..", "..a/b.."),
        ("a\\..\\b", "a\\..\\b"),
    ] {
        assert_eq!(safe_path(name), Ok(Some(path.into())));
    }
    for skipped in ["", "./", "__MACOSX/", "__MACOSX/a/._b"] {
        assert_eq!(safe_path(skipped), Ok(None), "{skipped:?}");
    }
}

#[test]
fn a_dangerous_archive_leaves_nothing() {
    let options = SimpleFileOptions::default();
    type Build = fn(&mut ZipWriter<fs::File>, &str, SimpleFileOptions);
    let cases: [(&str, Build, AppError); 7] = [
        (
            "a path to a folder above",
            |zip, _, _| {
                add(zip, "good", "x");
                add(zip, "../evil", "x");
            },
            AppError::ArchiveUnsafe,
        ),
        (
            "a full path",
            |zip, outside, _| add(zip, &format!("{outside}/evil"), "x"),
            AppError::ArchiveUnsafe,
        ),
        (
            "a file through a link",
            |zip, outside, o| {
                zip.add_symlink("way", outside, o).unwrap();
                add(zip, "way/evil", "x");
            },
            AppError::NamesClash,
        ),
        (
            "a file over a link with another case",
            |zip, outside, o| {
                zip.add_symlink("way", format!("{outside}/evil"), o)
                    .unwrap();
                add(zip, "WAY", "x");
            },
            AppError::NamesClash,
        ),
        (
            "two files with the same name on this disk",
            |zip, _, _| {
                add(zip, "a", "x");
                add(zip, "A", "y");
            },
            AppError::NamesClash,
        ),
        (
            "two folders with the same name on this disk",
            |zip, _, _| {
                add(zip, "a/1", "x");
                add(zip, "A/2", "y");
            },
            AppError::NamesClash,
        ),
        (
            "a link that is too long",
            |zip, _, o| zip.add_symlink("way", "a".repeat(2000), o).unwrap(),
            AppError::ArchiveDamaged,
        ),
    ];
    for (what, build, error) in cases {
        let f = Folder::new();
        let outside = f.top.parent().unwrap().to_str().unwrap().to_string();
        let archive = f.archive(|zip| build(zip, &outside, options));
        assert_eq!(unzip(&archive), stopped(error), "{what}");
        f.has(&["test.zip"]);
    }
}

#[test]
fn never_gives_a_file_another_users_rights() {
    let f = Folder::new();
    let archive = f.archive(|zip| {
        let options = SimpleFileOptions::default().unix_permissions(0o777);
        zip.start_file("a", options).unwrap();
    });
    // The package can't write these rights, so change them in the list at the end of the archive.
    let mut bytes = fs::read(&archive).unwrap();
    let at = find(&bytes, b"PK\x01\x02") + 40;
    bytes[at..at + 2].copy_from_slice(&0o106_777u16.to_le_bytes());
    fs::write(&archive, bytes).unwrap();
    assert_eq!(unzip(&archive), finished("a"));
    assert_eq!(fs::metadata(f.at("a")).unwrap().mode() & 0o7777, 0o755);
}

fn find(bytes: &[u8], wanted: &[u8]) -> usize {
    bytes
        .windows(wanted.len())
        .position(|w| w == wanted)
        .unwrap()
}

#[test]
fn a_damaged_archive_leaves_nothing() {
    let text = "some text that is long enough to compress ".repeat(50);
    let f = Folder::new();
    let archive = f.archive(|zip| {
        add(zip, "good", "x");
        add(zip, "text", &text);
    });
    let good = fs::read(&archive).unwrap();
    let second = find(&good, b"text");
    let list = good.windows(4).rposition(|w| w == b"PK\x01\x02").unwrap();
    let change = |at: usize, bytes: &[u8]| {
        let mut bad = good.clone();
        bad[at..at + bytes.len()].copy_from_slice(bytes);
        bad
    };
    let cases = [
        ("changed data", change(second + 12, &[0xFF; 8])),
        ("a wrong checksum", change(list + 16, &[1, 2, 3, 4])),
        ("a size that is too small", change(list + 24, &[1, 0, 0, 0])),
        ("a size that is too big", change(list + 24, &[0, 0, 1, 0])),
        ("only the first half", good[..good.len() / 2].to_vec()),
        ("something else", b"not an archive".to_vec()),
        ("nothing", vec![]),
    ];
    for (what, bytes) in cases {
        fs::write(&archive, bytes).unwrap();
        assert_eq!(unzip(&archive), stopped(AppError::ArchiveDamaged), "{what}");
        f.has(&["test.zip"]);
    }
    // The mark for a password.
    let mut locked = good.clone();
    locked[list + 8] |= 1;
    fs::write(&archive, locked).unwrap();
    assert_eq!(unzip(&archive), stopped(AppError::ArchiveUnsupported));
    // A format that Foldr doesn't read.
    fs::write(&archive, change(list + 10, &[93, 0])).unwrap();
    assert_eq!(unzip(&archive), stopped(AppError::ArchiveUnsupported));
    f.has(&["test.zip"]);
}

#[test]
fn canceling_leaves_nothing() {
    let f = Folder::new();
    fs::write(f.at("big"), data(3 << 20)).unwrap();
    let cancel = |c: &AtomicBool| c.store(true, Ordering::Relaxed);
    let items = [(f.at("big"), identity(&f.at("big")))];
    for step in [Step::Compressing, Step::Checking, Step::Publishing] {
        let result = with(step, cancel, |c| compress(&items, "big.zip", c));
        assert_eq!(result, stopped(AppError::Cancelled), "{step:?}");
        f.has(&["big"]);
    }
    zip_up(&[&f.at("big")], "big.zip").unwrap();
    fs::remove_file(f.at("big")).unwrap();
    let archive = f.at("big.zip");
    for step in [Step::Extracting, Step::Publishing] {
        let result = with(step, cancel, |c| extract(&archive, identity(&archive), c));
        assert_eq!(result, stopped(AppError::Cancelled), "{step:?}");
        f.has(&["big.zip"]);
    }
}

#[test]
fn a_change_while_compressing_stops_it() {
    let f = Folder::new();
    fs::create_dir(f.at("Work")).unwrap();
    fs::write(f.at("Work/a"), "a").unwrap();
    let items = [(f.at("Work"), identity(&f.at("Work")))];
    let changes: [(Step, &dyn Fn()); 3] = [
        (Step::Compressing, &|| {
            fs::write(f.at("Work/a"), "longer").unwrap()
        }),
        (Step::Checking, &|| {
            fs::write(f.at("Work/a"), "again").unwrap()
        }),
        (Step::Checking, &|| fs::write(f.at("Work/new"), "").unwrap()),
    ];
    for (step, change) in changes {
        let result = with(step, |_| change(), |c| compress(&items, "Work.zip", c));
        assert_eq!(result, stopped(AppError::Changed));
        f.has(&["Work"]);
    }
}

#[test]
fn a_name_taken_at_the_last_moment_is_kept() {
    let f = Folder::new();
    fs::write(f.at("a"), "a").unwrap();
    let items = [(f.at("a"), identity(&f.at("a")))];
    let take = |_: &AtomicBool| fs::write(f.at("a.zip"), "keep").unwrap();
    let result = with(Step::Publishing, take, |c| compress(&items, "a.zip", c));
    assert_eq!(result, finished("a 2.zip"));
    assert_eq!(fs::read(f.at("a.zip")).unwrap(), b"keep");
}

#[test]
fn refuses_what_an_archive_cannot_hold() {
    let f = Folder::new();
    fs::create_dir(f.at("Work")).unwrap();
    run("mkfifo", &[], &f.at("Work/pipe"));
    assert_eq!(
        zip_up(&[&f.at("Work")], "Work.zip"),
        stopped(AppError::SpecialItem)
    );
    // Items must be together, and the archive's name can't lead elsewhere.
    fs::write(f.at("a"), "a").unwrap();
    fs::write(f.at("Work/b"), "b").unwrap();
    assert_eq!(
        zip_up(&[&f.at("a"), &f.at("Work/b")], "x.zip"),
        stopped(AppError::NotAllowed)
    );
    assert_eq!(
        zip_up(&[&f.at("a")], "../x.zip"),
        stopped(AppError::NameInvalid)
    );
    f.has(&["Work", "a"]);
}

#[test]
fn a_full_disk_leaves_nothing() {
    let disk = Disk::new("APFS");
    let top = fs::canonicalize(disk.path()).unwrap();
    // This doesn't compress well, so the archive can't fit.
    let noise = |seed: u64| {
        let mut x = seed;
        let next = move |_| {
            x ^= x << 13;
            x ^= x >> 7;
            x ^= x << 17;
            x as u8
        };
        (0..10 << 20).map(next).collect::<Vec<_>>()
    };
    fs::write(top.join("big"), noise(42)).unwrap();
    assert_eq!(
        zip_up(&[&top.join("big")], "big.zip"),
        stopped(AppError::DiskFull)
    );
    assert_eq!(names(&top), ["big"]);

    // A small archive that would become much bigger than the disk.
    let file = fs::File::create(top.join("bomb.zip")).unwrap();
    let mut zip = ZipWriter::new(file);
    zip.start_file("zeros", SimpleFileOptions::default())
        .unwrap();
    for _ in 0..100 {
        zip.write_all(&[0; 1 << 20]).unwrap();
    }
    zip.finish().unwrap();
    assert_eq!(unzip(&top.join("bomb.zip")), stopped(AppError::DiskFull));
    assert_eq!(names(&top), ["big", "bomb.zip"]);
}

#[test]
fn refuses_a_disk_without_safe_renaming() {
    let disk = Disk::new("ExFAT");
    let top = fs::canonicalize(disk.path()).unwrap();
    fs::write(top.join("a"), "a").unwrap();
    assert_eq!(
        zip_up(&[&top.join("a")], "a.zip"),
        stopped(AppError::CopyUnsupported)
    );
    run(
        "ditto",
        &["-c", "-k", top.join("a").to_str().unwrap()],
        &top.join("b.zip"),
    );
    assert_eq!(
        unzip(&top.join("b.zip")),
        stopped(AppError::CopyUnsupported)
    );
}
