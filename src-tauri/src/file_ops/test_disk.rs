//! Temporary disks for tests.
use std::{
    fs,
    path::{Path, PathBuf},
    process::Command,
    thread,
    time::Duration,
};

/// A small temporary disk. It's hidden from Finder and removed at the end.
pub struct Disk {
    dir: tempfile::TempDir,
}

impl Disk {
    pub fn new(kind: &str) -> Self {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join("disk")).unwrap();
        let disk = Self { dir };
        let image = disk.image();
        disk.run(
            &[
                "create", "-ov", "-size", "20m", "-fs", kind, "-volname", "Test",
            ],
            &image,
        );
        disk.attach(&[]);
        disk
    }

    pub fn image(&self) -> PathBuf {
        self.dir.path().join("test.dmg")
    }

    pub fn path(&self) -> PathBuf {
        self.dir.path().join("disk")
    }

    /// macOS is sometimes too busy to work with disk images, mostly on GitHub's Macs. Then wait and
    /// try again. Any other problem fails the test at once.
    fn run(&self, args: &[&str], last: &Path) {
        for tries_left in (0..15).rev() {
            let out = Command::new("hdiutil").args(args).arg(last).output();
            let out = out.unwrap();
            if out.status.success() {
                return;
            }
            let error = String::from_utf8_lossy(&out.stderr);
            assert!(tries_left > 0 && error.contains("Resource busy"), "{error}");
            thread::sleep(Duration::from_secs(2));
        }
    }

    pub fn attach(&self, more: &[&str]) {
        let path = self.path();
        let mut args = vec!["attach", "-nobrowse", "-mountpoint", path.to_str().unwrap()];
        args.extend(more);
        self.run(&args, &self.image());
    }

    pub fn detach(&self) {
        self.run(&["detach", "-force"], &self.path());
    }
}

impl Drop for Disk {
    fn drop(&mut self) {
        let _ = Command::new("hdiutil")
            .args(["detach", "-force"])
            .arg(self.path())
            .output();
    }
}
