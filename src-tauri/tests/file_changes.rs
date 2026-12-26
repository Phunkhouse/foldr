//! Clippy blocks functions that change files (see `clippy.toml`). This checks which code is exempt.
use std::{
    fs,
    path::{Path, PathBuf},
};

/// `store.rs` saves Foldr's own settings. `file_ops` is the only code that may change the user's files.
const APPROVED: [&str; 3] = ["store.rs", "file_ops.rs", "file_ops"];

const TESTS: &str = "#[cfg(test)]\n#[allow(clippy::disallowed_methods)]\nmod tests {";

/// These turn the rule off, or declare a system function that Clippy doesn't know.
const BYPASSES: [&str; 6] = [
    "disallowed_methods",
    "clippy::all",
    "clippy::style",
    "extern \"C\"",
    "extern {",
    "dlsym",
];

fn approved(path: &Path) -> bool {
    path.components()
        .next()
        .is_some_and(|first| APPROVED.iter().any(|a| first.as_os_str() == *a))
}

/// What a file outside the approved code may not contain. Its own tests may be exempt.
fn bypasses(code: &str) -> Vec<&'static str> {
    let code = code.replace(TESTS, "");
    BYPASSES.into_iter().filter(|b| code.contains(b)).collect()
}

fn rust_files(folder: &Path, found: &mut Vec<PathBuf>) {
    for entry in fs::read_dir(folder).unwrap() {
        let path = entry.unwrap().path();
        if path.is_dir() {
            rust_files(&path, found);
        } else if path.extension().is_some_and(|e| e == "rs") {
            found.push(path);
        }
    }
}

#[test]
fn only_approved_code_may_change_files() {
    let src = Path::new(env!("CARGO_MANIFEST_DIR")).join("src");
    let mut files = Vec::new();
    rust_files(&src, &mut files);
    assert!(files.contains(&src.join("store.rs")));
    for file in files {
        let name = file.strip_prefix(&src).unwrap();
        let found = bypasses(&fs::read_to_string(&file).unwrap());
        assert!(
            approved(name) || found.is_empty(),
            "{} isn't approved to change files, but contains {found:?}",
            name.display()
        );
    }
}

#[test]
fn finds_exemptions_outside_tests() {
    assert_eq!(
        bypasses("#[allow(clippy::disallowed_methods)]\nfn delete() {}"),
        ["disallowed_methods"]
    );
    assert_eq!(bypasses("#![allow(clippy::all)]"), ["clippy::all"]);
    assert_eq!(
        bypasses("unsafe extern \"C\" {\n    fn unlink();\n}"),
        ["extern \"C\""]
    );
    assert!(bypasses(&format!("fn list() {{}}\n\n{TESTS}\n}}")).is_empty());

    assert!(approved(Path::new("store.rs")));
    assert!(approved(Path::new("file_ops/macos.rs")));
    assert!(!approved(Path::new("commands.rs")));
    assert!(!approved(Path::new("platform/store.rs")));
}
