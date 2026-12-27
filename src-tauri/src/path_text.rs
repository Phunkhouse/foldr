//! Turns paths into text for other apps.
use crate::error::{AppError, Result};
use serde::Deserialize;
use std::{fmt::Write, path::PathBuf};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PathFormat {
    /// Safe to paste into a shell command.
    Terminal,
    Full,
    Url,
    Name,
    Windows,
}

/// Several paths are arguments of one command in a terminal, and separate lines anywhere else.
pub fn path_text(paths: &[PathBuf], format: PathFormat) -> Result<String> {
    let texts = paths.iter().map(|path| {
        let full = path.to_str().ok_or(AppError::PathNotSupported)?;
        Ok(match format {
            PathFormat::Terminal => for_shell(full),
            PathFormat::Full => full.to_string(),
            PathFormat::Url => url(full),
            // The startup disk has no name in its path.
            PathFormat::Name => match path.file_name() {
                Some(name) => name.to_string_lossy().into_owned(),
                None => full.to_string(),
            },
            PathFormat::Windows => full.replace('/', "\\"),
        })
    });
    let between = match format {
        PathFormat::Terminal => " ",
        _ => "\n",
    };
    Ok(texts.collect::<Result<Vec<_>>>()?.join(between))
}

/// Terminal itself puts a backslash before special characters. But a new line would run the command, and
/// other control characters can do more, so names with them are written as `$'…'` with codes. Both zsh
/// and bash understand that.
fn for_shell(path: &str) -> String {
    let mut text = String::new();
    if path.chars().any(char::is_control) {
        text.push_str("$'");
        for c in path.chars() {
            match c {
                '\\' | '\'' => text.extend(['\\', c]),
                c if c.is_control() => {
                    for byte in c.encode_utf8(&mut [0; 4]).bytes() {
                        // Always three digits, so a digit after it can't become a part of the code.
                        let _ = write!(text, "\\{byte:03o}");
                    }
                }
                c => text.push(c),
            }
        }
        text.push('\'');
        return text;
    }
    for c in path.chars() {
        // Letters with accents are safe too.
        if c.is_ascii() && !c.is_ascii_alphanumeric() && !"/._-+:@%,".contains(c) {
            text.push('\\');
        }
        text.push(c);
    }
    text
}

fn url(path: &str) -> String {
    let mut text = String::from("file://");
    for byte in path.bytes() {
        if byte.is_ascii_alphanumeric() || b"/._-~".contains(&byte) {
            text.push(byte.into());
        } else {
            let _ = write!(text, "%{byte:02X}");
        }
    }
    text
}

#[cfg(test)]
#[allow(clippy::disallowed_methods)]
mod tests {
    use super::*;
    use std::process::Command;

    #[test]
    fn writes_every_format() {
        let paths = ["/Users/me/Můj plán.txt", "/Users/me/50%"].map(PathBuf::from);
        let text = |format| path_text(&paths, format).unwrap();
        assert_eq!(
            text(PathFormat::Terminal),
            r"/Users/me/Můj\ plán.txt /Users/me/50%"
        );
        assert_eq!(
            text(PathFormat::Full),
            "/Users/me/Můj plán.txt\n/Users/me/50%"
        );
        assert_eq!(
            text(PathFormat::Url),
            "file:///Users/me/M%C5%AFj%20pl%C3%A1n.txt\nfile:///Users/me/50%25"
        );
        assert_eq!(text(PathFormat::Name), "Můj plán.txt\n50%");
        assert_eq!(
            text(PathFormat::Windows),
            "\\Users\\me\\Můj plán.txt\n\\Users\\me\\50%"
        );
        let root = [PathBuf::from("/")];
        assert_eq!(path_text(&root, PathFormat::Name).unwrap(), "/");
    }

    /// Real shells must read back exactly the same paths, and run nothing.
    #[test]
    fn shells_read_the_same_paths() {
        let mut paths: Vec<_> = [
            "/a b",
            "/it's",
            "/$(touch x) `touch y` $HOME",
            "/a;b&c|d<e>f",
            "/*?[a]{b,c}!!",
            "/\"q\" \\ # ~ = ^",
            "/line\nnext",
            "/\u{1b}[31m\u{3}\t7",
            "/it's\n\\n",
            "/\u{85}žluťoučký kůň 🐎",
        ]
        .map(PathBuf::from)
        .into();
        // Every ASCII character on its own.
        paths.extend((1..128u8).map(|c| PathBuf::from(format!("/x{}y", c as char))));
        let text = path_text(&paths, PathFormat::Terminal).unwrap();
        assert!(!text.chars().any(char::is_control));
        for shell in ["/bin/zsh", "/bin/bash"] {
            let out = Command::new(shell)
                .args(["-c", &format!("printf '%s\\0' {text}")])
                .output()
                .unwrap();
            assert!(out.status.success(), "{shell}");
            let read = String::from_utf8(out.stdout).unwrap();
            let read: Vec<_> = read.split_terminator('\0').map(PathBuf::from).collect();
            assert_eq!(read, paths, "{shell}");
        }
    }
}
