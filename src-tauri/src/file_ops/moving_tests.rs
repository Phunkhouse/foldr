//! These tests change files only on their own temporary disks.
use super::{
    copy::{Control, Progress, Step, Stopped},
    copy_tests::{data, describe, full_folder, names, run, tag},
    macos::set_attribute,
    moving::{move_item, original_prefix, Kept, Moved},
    test_disk::Disk,
};
use crate::{error::AppError, registry::Identity};
use std::{
    cell::{Cell, RefCell},
    collections::BTreeSet,
    fs::{self, Permissions},
    os::unix::fs::{symlink, MetadataExt, PermissionsExt},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::atomic::{AtomicBool, Ordering},
    thread,
    time::{Duration, Instant},
};

type Outcome = Result<Moved, Stopped>;

const COMPLETE: Outcome = Ok(Moved {
    lost: BTreeSet::new(),
    kept: None,
    leftover: None,
    aside: None,
});

fn stopped(error: AppError) -> Outcome {
    Err(error.into())
}

fn kept(error: AppError, partly: bool) -> Outcome {
    Ok(Moved {
        lost: BTreeSet::new(),
        kept: Some(Kept { error, partly }),
        leftover: None,
        aside: None,
    })
}

fn move_with(from: &Path, folder: &Path, cancel: &AtomicBool, on: &dyn Fn(Progress)) -> Outcome {
    let identity = Identity::of(&fs::symlink_metadata(from).unwrap());
    let control = Control {
        id: "test",
        cancel,
        report: on,
    };
    move_item(from, identity, folder, "moved", &control)
}

fn simple(from: &Path, folder: &Path) -> Outcome {
    move_with(from, folder, &AtomicBool::new(false), &|_| {})
}

/// Move, and do something once when a step reaches this many bytes or items.
fn move_and(
    from: &Path,
    folder: &Path,
    (step, done): (Step, u64),
    act: impl Fn(&AtomicBool),
) -> Outcome {
    let (cancel, reached) = (AtomicBool::new(false), Cell::new(false));
    let result = move_with(from, folder, &cancel, &|p| {
        if p.step == step && p.done >= done && !reached.replace(true) {
            act(&cancel);
        }
    });
    assert!(reached.get(), "the move never reached {step:?}");
    result
}

/// The hidden folder that holds an original.
fn aside(folder: &Path) -> Option<PathBuf> {
    let prefix = original_prefix("test");
    let mut found = names(folder).into_iter().filter(|n| n.starts_with(&prefix));
    found.next().map(|n| folder.join(n))
}

/// A folder with two files in it.
fn small_folder(disk: &Disk) -> PathBuf {
    let from = disk.path().join("folder");
    fs::create_dir(&from).unwrap();
    fs::write(from.join("a"), data(3 << 20)).unwrap();
    fs::write(from.join("b"), "b").unwrap();
    from
}

/// Remove everything from `full_folder` that stops the user from deleting it.
fn unlock(top: &Path) {
    run("chflags", &["-R", "nouchg"], top);
    for name in ["empty", "nested"] {
        run("chmod", &["-N"], &top.join(name));
    }
    fs::set_permissions(top.join("empty folder"), Permissions::from_mode(0o700)).unwrap();
}

#[test]
fn moves_on_the_same_disk_in_one_step() {
    let disk = Disk::new("APFS");
    let from = disk.path().join("folder");
    full_folder(&from);
    let before = (describe(&from), fs::metadata(&from).unwrap().ino());
    let to = disk.path().join("to");
    fs::create_dir(&to).unwrap();
    let no = |p| panic!("a rename has no steps: {p:?}");
    let result = move_with(&from, &to, &AtomicBool::new(false), &no);
    assert_eq!(result, COMPLETE);
    let moved = to.join("moved");
    let after = (describe(&moved), fs::metadata(&moved).unwrap().ino());
    assert_eq!(after, before);
    assert_eq!(names(&disk.path()), ["to"]);
}

#[test]
fn moves_to_another_disk_with_all_details() {
    let (one, two) = (Disk::new("APFS"), Disk::new("Case-sensitive APFS"));
    let from = one.path().join("folder");
    full_folder(&from);
    unlock(&from);
    let before = describe(&from);
    assert_eq!(simple(&from, &two.path()), COMPLETE);
    assert_eq!(names(&two.path()), ["moved"]);
    assert_eq!(describe(&two.path().join("moved")), before);
    assert_eq!(names(&one.path()), Vec::<String>::new());

    // A link moves, but not what it leads to.
    fs::write(one.path().join("target"), "keep").unwrap();
    symlink(one.path().join("target"), one.path().join("link")).unwrap();
    let to = two.path().join("links");
    fs::create_dir(&to).unwrap();
    assert_eq!(simple(&one.path().join("link"), &to), COMPLETE);
    assert!(to.join("moved").is_symlink());
    assert_eq!(names(&one.path()), ["target"]);
}

#[test]
fn refuses_before_changing_anything() {
    let (one, two) = (Disk::new("APFS"), Disk::new("APFS"));
    let from = small_folder(&one);
    fs::create_dir(from.join("inside")).unwrap();
    assert_eq!(
        simple(&from, &from.join("inside")),
        stopped(AppError::IntoItself)
    );
    let before = names(&from);

    // The original couldn't be removed later, so don't even start to copy.
    let file = from.join("b");
    let mode = |path: &Path, m| fs::set_permissions(path, Permissions::from_mode(m)).unwrap();
    type Change<'a> = &'a dyn Fn();
    let limits: [(Change, Change); 4] = [
        (&|| drop(run("chflags", &["uchg"], &file)), &|| {
            drop(run("chflags", &["nouchg"], &file))
        }),
        (
            &|| drop(run("chmod", &["+a", "everyone deny delete"], &from)),
            &|| drop(run("chmod", &["-N"], &from)),
        ),
        (&|| mode(&from.join("inside"), 0o500), &|| {
            mode(&from.join("inside"), 0o700)
        }),
        (&|| mode(&one.path(), 0o500), &|| mode(&one.path(), 0o700)),
    ];
    for (n, (limit, free)) in limits.iter().enumerate() {
        limit();
        let nothing = |p| panic!("{n}: started anyway: {p:?}");
        let result = move_with(&from, &two.path(), &AtomicBool::new(false), &nothing);
        free();
        assert_eq!(result, stopped(AppError::NotAllowed), "{n}");
    }
    for folder in [one.path(), two.path()] {
        fs::write(folder.join("moved"), "keep").unwrap();
        assert_eq!(simple(&from, &folder), stopped(AppError::NameTaken));
        assert_eq!(fs::read(folder.join("moved")).unwrap(), b"keep");
    }
    assert_eq!(names(&from), before);
    assert_eq!(names(&two.path()), ["moved"]);
}

#[test]
fn refuses_to_move_to_or_from_exfat() {
    let (exfat, apfs) = (Disk::new("ExFAT"), Disk::new("APFS"));
    for (one, two) in [(&exfat, &apfs), (&apfs, &exfat), (&exfat, &exfat)] {
        let from = small_folder(one);
        // exFAT can also have files with details, such as `._a`.
        let before = names(&from);
        let to = two.path().join("to");
        fs::create_dir(&to).unwrap();
        assert_eq!(simple(&from, &to), stopped(AppError::MoveUnsupported));
        assert_eq!(names(&from), before);
        assert_eq!(names(&to), Vec::<String>::new());
        fs::remove_dir_all(&from).unwrap();
        fs::remove_dir(&to).unwrap();
    }
}

#[test]
fn cancelling_keeps_the_original() {
    let (one, two) = (Disk::new("APFS"), Disk::new("APFS"));
    let from = small_folder(&one);
    let before = describe(&from);
    let cancel = |c: &AtomicBool| c.store(true, Ordering::Relaxed);
    for step in [Step::Copying, Step::Checking, Step::Publishing] {
        let result = move_and(&from, &two.path(), (step, 0), cancel);
        assert_eq!(result, stopped(AppError::Cancelled), "{step:?}");
        assert_eq!(names(&two.path()), Vec::<String>::new());
    }
    // The copy is finished, so both stay.
    let result = move_and(&from, &two.path(), (Step::Removing, 0), cancel);
    assert_eq!(result, kept(AppError::Cancelled, false));
    assert_eq!(describe(&from), before);
    assert_eq!(names(&one.path()), ["folder"]);
    fs::remove_dir_all(two.path().join("moved")).unwrap();

    // Removing has started, so finish this item.
    let result = move_and(&from, &two.path(), (Step::Removing, 1), cancel);
    assert_eq!(result, COMPLETE);
    assert_eq!(names(&one.path()), Vec::<String>::new());
    assert_eq!(names(&two.path().join("moved")), ["a", "b"]);
}

#[test]
fn keeps_an_original_that_changes() {
    let (one, two) = (Disk::new("APFS"), Disk::new("APFS"));
    let changes: [&dyn Fn(&Path); 6] = [
        // Tags don't change the modified date.
        &|f| tag(f),
        &|f| tag(&f.join("b")),
        &|f| fs::write(f.join("b"), "newer").unwrap(),
        &|f| fs::write(f.join("c"), "added").unwrap(),
        &|f| {
            // Many apps save a file by replacing it.
            fs::write(f.join("new"), "B").unwrap();
            fs::rename(f.join("new"), f.join("b")).unwrap();
        },
        &|f| {
            fs::rename(f, f.with_file_name("elsewhere")).unwrap();
            fs::create_dir(f).unwrap();
        },
    ];
    for (n, change) in changes.iter().enumerate() {
        let from = small_folder(&one);
        let after = RefCell::new(Vec::new());
        let result = move_and(&from, &two.path(), (Step::Removing, 0), |_| {
            change(&from);
            *after.borrow_mut() = describe(&one.path());
        });
        assert_eq!(result, kept(AppError::Changed, false), "{n}");
        // The disk's own folder has a new date, so compare only what's in it.
        let inside = |all: Vec<String>| all.into_iter().skip(1).collect::<Vec<_>>();
        let now = inside(describe(&one.path()));
        assert_eq!(now, inside(after.into_inner()), "{n}");
        assert_eq!(names(&two.path().join("moved")), ["a", "b"]);
        for disk in [&one, &two] {
            for name in names(&disk.path()) {
                fs::remove_dir_all(disk.path().join(name)).unwrap();
            }
        }
    }
}

#[test]
fn keeps_an_original_that_gets_a_tag_while_it_is_set_aside() {
    let (one, two) = (Disk::new("APFS"), Disk::new("APFS"));
    fs::write(one.path().join("file"), "text").unwrap();
    for from in [one.path().join("file"), small_folder(&one)] {
        let to = two.path().join(from.file_name().unwrap());
        fs::create_dir(&to).unwrap();
        let tagged = Cell::new(false);
        let result = move_with(&from, &to, &AtomicBool::new(false), &|_| {
            if let Some(hidden) = aside(&one.path()).filter(|_| !tagged.get()) {
                tagged.set(true);
                tag(&hidden.join("item"));
            }
        });
        assert_eq!(result, kept(AppError::Changed, false));
        assert!(run("xattr", &[], &from).contains("_kMDItemUserTags"));
    }
    assert_eq!(names(&one.path()), ["file", "folder"]);
}

#[test]
fn keeps_the_original_if_the_copy_disappears() {
    let (one, two) = (Disk::new("APFS"), Disk::new("APFS"));
    let from = small_folder(&one);
    let copy = two.path().join("moved");
    let result = move_and(&from, &two.path(), (Step::Removing, 0), |_| {
        fs::remove_file(copy.join("b")).unwrap();
    });
    assert_eq!(result, kept(AppError::Changed, false));
    fs::remove_dir_all(&copy).unwrap();
    let result = move_and(&from, &two.path(), (Step::Removing, 0), |_| two.detach());
    assert!(
        matches!(result, Ok(Moved { kept: Some(_), .. })),
        "{result:?}"
    );
    assert_eq!(names(&from), ["a", "b"]);
    assert_eq!(names(&one.path()), ["folder"]);
}

#[test]
fn never_removes_what_was_added_or_changed_during_removal() {
    let (one, two) = (Disk::new("APFS"), Disk::new("APFS"));
    let hidden = || aside(&one.path()).unwrap().join("item");
    // Items are removed from the last to the first, so "b" is gone and "a" is next.
    let from = small_folder(&one);
    let result = move_and(&from, &two.path(), (Step::Removing, 1), |_| {
        fs::write(hidden().join("a"), "newer").unwrap();
        fs::write(hidden().join("c"), "added").unwrap();
    });
    assert_eq!(result, kept(AppError::Changed, true));
    assert_eq!(names(&from), ["a", "c"]);
    assert_eq!(fs::read(from.join("a")).unwrap(), b"newer");
    assert_eq!(names(&one.path()), ["folder"]);
    assert_eq!(names(&two.path().join("moved")), ["a", "b"]);
    fs::remove_dir_all(&from).unwrap();
    fs::remove_dir_all(two.path().join("moved")).unwrap();

    // A new item has the old name, so the rest stays in the hidden folder.
    let from = small_folder(&one);
    let result = move_and(&from, &two.path(), (Step::Removing, 1), |_| {
        fs::write(hidden().join("c"), "added").unwrap();
        fs::write(&from, "new item").unwrap();
    });
    assert_eq!(names(&hidden()), ["c"]);
    let moved = result.unwrap();
    let name = aside(&one.path()).unwrap();
    assert_eq!(moved.aside.as_deref(), name.file_name().unwrap().to_str());
    assert_eq!(moved.kept, None);
    assert_eq!(fs::read(&from).unwrap(), b"new item");
}

#[test]
fn a_new_item_with_the_old_name_is_safe() {
    let (one, two) = (Disk::new("APFS"), Disk::new("APFS"));
    let from = small_folder(&one);
    let result = move_and(&from, &two.path(), (Step::Removing, 1), |_| {
        fs::write(&from, "new item").unwrap();
    });
    assert_eq!(result, COMPLETE);
    assert_eq!(names(&one.path()), ["folder"]);
    assert_eq!(fs::read(&from).unwrap(), b"new item");
}

#[test]
fn does_not_move_if_attributes_would_be_lost() {
    let (one, two) = (Disk::new("APFS"), Disk::new("HFS+"));
    let from = small_folder(&one);
    tag(&from.join("b"));
    // The files fit on the other disk, but this attribute doesn't.
    set_attribute(&from.join("a"), b"test", &data(6 << 20)).unwrap();
    fs::write(two.path().join("full"), data(11 << 20)).unwrap();
    let before = describe(&from);
    assert_eq!(simple(&from, &two.path()), stopped(AppError::DetailsLost));
    assert_eq!(describe(&from), before);
    assert_eq!(names(&two.path()), ["full"]);

    run("xattr", &["-d", "test"], &from.join("a"));
    assert_eq!(simple(&from, &two.path()), COMPLETE);
    let kept = run("xattr", &[], &two.path().join("moved/b"));
    assert!(kept.contains("_kMDItemUserTags"));
}

/// Starts this test again as a separate process and stops it by force at different steps.
#[test]
fn a_crash_never_loses_the_only_copy() {
    const FOLDERS: &str = "FOLDR_TEST_MOVE";
    const STEPS: [(Step, u64); 6] = [
        (Step::Copying, 1),
        (Step::Checking, 1),
        (Step::Publishing, 0),
        (Step::Removing, 0),
        (Step::Removing, 1),
        (Step::Removing, 2),
    ];
    if let Ok(folders) = std::env::var(FOLDERS) {
        let parts: Vec<_> = folders.split('|').collect();
        let step = STEPS[parts[2].parse::<usize>().unwrap()];
        let ready = Path::new(parts[1]).join("ready");
        let _ = move_and(Path::new(parts[0]), Path::new(parts[1]), step, |_| {
            fs::write(&ready, "").unwrap();
            thread::sleep(Duration::from_secs(60));
        });
        return;
    }
    let (one, two) = (Disk::new("APFS"), Disk::new("APFS"));
    for n in 0..STEPS.len() {
        let from = small_folder(&one);
        let wanted = [fs::read(from.join("a")).unwrap(), b"b".to_vec()];
        let (source, target) = (one.path(), two.path());
        let mut child = Command::new(std::env::current_exe().unwrap())
            .args(["--exact"])
            .arg("file_ops::moving_tests::a_crash_never_loses_the_only_copy")
            .env(
                FOLDERS,
                format!("{}|{}|{n}", from.display(), target.display()),
            )
            .stdout(Stdio::null())
            .spawn()
            .unwrap();
        let (start, ready) = (Instant::now(), target.join("ready"));
        while !ready.exists() && start.elapsed() < Duration::from_secs(30) {
            thread::sleep(Duration::from_millis(5));
        }
        child.kill().unwrap();
        child.wait().unwrap();
        assert!(ready.exists(), "{n}");

        let whole = |folder: &Path| {
            ["a", "b"]
                .iter()
                .zip(&wanted)
                .all(|(name, text)| fs::read(folder.join(name)).is_ok_and(|found| found == *text))
        };
        assert!(whole(&from) || whole(&target.join("moved")), "{n}");
        // Only the last two steps can leave the original in a hidden folder.
        assert_eq!(aside(&source).is_some(), n >= 4, "{n}");
        for folder in [&source, &target] {
            for name in names(folder) {
                let path = folder.join(name);
                if path.is_dir() {
                    fs::remove_dir_all(path).unwrap();
                } else {
                    fs::remove_file(path).unwrap();
                }
            }
        }
    }
}
