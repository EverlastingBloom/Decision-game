//! The game's files (section 19, D-141): named text records in one folder.
//!
//! The page sends a name, never a path, and every name is checked against a small alphabet and a
//! fixed list of folders. A write goes to a temporary file, is flushed to the disk, and is then
//! renamed over the old one, so a record is always either the old text or the new one. Errors are
//! the client's `StorageErrorCode`s: no message ever holds a path, which would show the player's
//! Windows user name.

use std::fs::{self, File, OpenOptions};
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::thread::sleep;
use std::time::Duration;

/// A `StorageErrorCode` of the client (packages/client/src/storage.ts).
pub type Code = &'static str;
pub const FULL: Code = "full";
pub const DENIED: Code = "denied";
pub const MISSING: Code = "missing";
pub const CORRUPT: Code = "corrupt";
pub const BUSY: Code = "busy";
pub const UNKNOWN: Code = "unknown";

const FOLDERS: [&str; 4] = ["saves", "logs", "crash", "reports"];
/// Kept with a copy of the version before. The save index is not: it is rebuilt from the saves.
const BACKED_UP: &str = "profile.json";
const LOCK: &str = "running.lock";
const TMP: &str = ".tmp";
const BAK: &str = ".bak";
const MAX_BYTES: u64 = 32 * 1024 * 1024;
const MAX_NAME: usize = 96;
/// Virus scanners and cloud sync can hold a file for a moment: wait this long before each retry.
const RETRY_MS: [u64; 3] = [40, 120, 300];

pub struct Store {
    root: PathBuf,
    /// Held open for as long as the game runs; a second copy cannot open it.
    _lock: File,
}

fn code_of(e: &io::Error) -> Code {
    match e.raw_os_error() {
        // Windows: handle disk full, disk full, quota exceeded.
        Some(39 | 112 | 1295) if cfg!(windows) => return FULL,
        // Windows: sharing violation, lock violation (another program holds the file).
        Some(32 | 33) if cfg!(windows) => return DENIED,
        _ => {}
    }
    match e.kind() {
        // `AlreadyExists`: the folder is there, but we may not even look at it.
        io::ErrorKind::PermissionDenied | io::ErrorKind::AlreadyExists => DENIED,
        io::ErrorKind::NotFound => MISSING,
        io::ErrorKind::InvalidData => CORRUPT,
        _ => UNKNOWN,
    }
}

/// Names Windows keeps for devices, with or without an extension.
fn is_device(stem: &str) -> bool {
    if matches!(stem, "con" | "prn" | "aux" | "nul") {
        return true;
    }
    let numbered = stem
        .strip_prefix("com")
        .or_else(|| stem.strip_prefix("lpt"));
    matches!(numbered, Some(n) if n.len() == 1 && n.as_bytes()[0].is_ascii_digit())
}

/// `[a-z0-9_-]+(\.[a-z0-9]+)*`, and not a device or one of the store's own files.
fn is_file_name(name: &str) -> bool {
    let mut parts = name.split('.');
    let stem = parts.next().unwrap_or("");
    let plain = |b: u8| b.is_ascii_lowercase() || b.is_ascii_digit();
    !stem.is_empty()
        && stem.bytes().all(|b| plain(b) || b == b'_' || b == b'-')
        && !is_device(stem)
        && parts.all(|p| !p.is_empty() && p.bytes().all(plain))
        && !is_own(name)
}

/// Files the store keeps for itself: never served, listed or written by name.
fn is_own(name: &str) -> bool {
    name == LOCK || name.ends_with(TMP) || name.ends_with(BAK)
}

fn retry<T>(mut job: impl FnMut() -> io::Result<T>) -> io::Result<T> {
    for ms in RETRY_MS {
        match job() {
            Err(e) if code_of(&e) == DENIED => sleep(Duration::from_millis(ms)),
            done => return done,
        }
    }
    job()
}

/// The path with `end` added to its file name.
fn beside(path: &Path, end: &str) -> PathBuf {
    let mut p = path.as_os_str().to_owned();
    p.push(end);
    PathBuf::from(p)
}

fn read_text(path: &Path) -> io::Result<Option<String>> {
    let mut file = match retry(|| File::open(path)) {
        Ok(f) => f,
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(e),
    };
    if file.metadata()?.len() > MAX_BYTES {
        return Err(io::ErrorKind::InvalidData.into());
    }
    let mut text = String::new();
    file.read_to_string(&mut text)?;
    Ok(Some(text))
}

fn is_json(text: &str) -> bool {
    serde_json::from_str::<serde_json::Value>(text).is_ok()
}

fn write_text(path: &Path, text: &str) -> io::Result<()> {
    let tmp = beside(path, TMP);
    let done = (|| {
        let mut file = retry(|| File::create(&tmp))?;
        file.write_all(text.as_bytes())?;
        file.sync_all()?;
        drop(file);
        retry(|| fs::rename(&tmp, path))
    })();
    if done.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    done
}

#[cfg(windows)]
fn lock(path: &Path) -> io::Result<File> {
    use std::os::windows::fs::OpenOptionsExt;
    // share_mode(0): nobody else may open it until this handle closes, however the game ends.
    OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(false)
        .share_mode(0)
        .open(path)
}

#[cfg(not(windows))]
fn lock(path: &Path) -> io::Result<File> {
    OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(false)
        .open(path)
}

impl Store {
    /// Take the folder for this copy of the game (`busy` when another one has it), and clear
    /// what a write that never finished left behind.
    pub fn open(root: PathBuf) -> Result<Self, Code> {
        fs::create_dir_all(&root).map_err(|e| code_of(&e))?;
        let _lock = lock(&root.join(LOCK)).map_err(|e| match e.raw_os_error() {
            Some(32) if cfg!(windows) => BUSY,
            _ => code_of(&e),
        })?;
        let store = Self { root, _lock };
        for folder in std::iter::once("").chain(FOLDERS) {
            for name in store.names_in(folder).unwrap_or_default() {
                if name.ends_with(TMP) {
                    let _ = fs::remove_file(store.root.join(folder).join(name));
                }
            }
        }
        Ok(store)
    }

    fn path(&self, name: &str) -> Result<PathBuf, Code> {
        let (folder, file) = match name.split_once('/') {
            Some((folder, file)) if FOLDERS.contains(&folder) => (folder, file),
            Some(_) => return Err(DENIED),
            None => ("", name),
        };
        if name.len() > MAX_NAME || !is_file_name(file) {
            return Err(DENIED);
        }
        Ok(self.root.join(folder).join(file))
    }

    /// Every file name in a folder, the store's own included.
    fn names_in(&self, folder: &str) -> io::Result<Vec<String>> {
        let dir = match fs::read_dir(self.root.join(folder)) {
            Ok(dir) => dir,
            Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
            Err(e) => return Err(e),
        };
        let mut names = Vec::new();
        for entry in dir {
            let entry = entry?;
            if entry.file_type()?.is_file() {
                if let Ok(name) = entry.file_name().into_string() {
                    names.push(name);
                }
            }
        }
        Ok(names)
    }

    pub fn read(&self, name: &str) -> Result<Option<String>, Code> {
        let path = self.path(name)?;
        let main = read_text(&path);
        if name == BACKED_UP && !matches!(&main, Ok(Some(text)) if is_json(text)) {
            if let Ok(Some(old)) = read_text(&beside(&path, BAK)) {
                if is_json(&old) {
                    return Ok(Some(old));
                }
            }
        }
        main.map_err(|e| code_of(&e))
    }

    pub fn write(&self, name: &str, text: &str) -> Result<(), Code> {
        let path = self.path(name)?;
        if text.len() as u64 > MAX_BYTES {
            return Err(FULL);
        }
        let done = (|| {
            if let Some(dir) = path.parent() {
                fs::create_dir_all(dir)?;
            }
            if name == BACKED_UP {
                // Only a good version is worth keeping: a damaged one would replace the copy
                // that can still repair it.
                if let Ok(Some(old)) = read_text(&path) {
                    if is_json(&old) {
                        write_text(&beside(&path, BAK), &old)?;
                    }
                }
            }
            write_text(&path, text)
        })();
        done.map_err(|e: io::Error| code_of(&e))
    }

    pub fn append(&self, name: &str, line: &str) -> Result<(), Code> {
        let path = self.path(name)?;
        let held = fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
        if held + line.len() as u64 + 1 > MAX_BYTES {
            return Err(FULL);
        }
        let done = (|| {
            if let Some(dir) = path.parent() {
                fs::create_dir_all(dir)?;
            }
            let mut file = retry(|| OpenOptions::new().append(true).create(true).open(&path))?;
            // One call, so a line is never mixed with another.
            file.write_all(format!("{line}\n").as_bytes())
        })();
        done.map_err(|e: io::Error| code_of(&e))
    }

    pub fn remove(&self, name: &str) -> Result<(), Code> {
        let path = self.path(name)?;
        let gone = |p: &Path| match retry(|| fs::remove_file(p)) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => Err(code_of(&e)),
            _ => Ok(()),
        };
        gone(&path)?;
        if name == BACKED_UP {
            gone(&beside(&path, BAK))?;
        }
        Ok(())
    }

    /// The records whose name starts with `prefix`: a folder, or a folder and the start of a name.
    pub fn list(&self, prefix: &str) -> Result<Vec<String>, Code> {
        let folder = match prefix.split_once('/') {
            Some((folder, _)) if FOLDERS.contains(&folder) => folder,
            Some(_) => return Err(DENIED),
            None => "",
        };
        let mut names: Vec<String> = self
            .names_in(folder)
            .map_err(|e| code_of(&e))?
            .into_iter()
            .filter(|n| is_file_name(n))
            .map(|n| {
                if folder.is_empty() {
                    n
                } else {
                    format!("{folder}/{n}")
                }
            })
            .filter(|n| n.starts_with(prefix))
            .collect();
        names.sort();
        Ok(names)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};

    /// A store on a folder of its own, removed when the test ends.
    struct Temp {
        store: Option<Store>,
        root: PathBuf,
    }

    impl Temp {
        fn new() -> Self {
            static N: AtomicU32 = AtomicU32::new(0);
            let n = N.fetch_add(1, Ordering::Relaxed);
            let root =
                std::env::temp_dir().join(format!("mandate-store-{}-{n}", std::process::id()));
            let store = Store::open(root.clone()).unwrap();
            Self {
                store: Some(store),
                root,
            }
        }
        fn s(&self) -> &Store {
            self.store.as_ref().unwrap()
        }
        fn restart(&mut self) {
            self.store = None;
            self.store = Some(Store::open(self.root.clone()).unwrap());
        }
    }

    impl Drop for Temp {
        fn drop(&mut self) {
            self.store = None;
            let _ = fs::remove_dir_all(&self.root);
        }
    }

    fn some(text: &str) -> Result<Option<String>, Code> {
        Ok(Some(text.to_string()))
    }

    #[test]
    fn reads_writes_appends_lists_and_removes() {
        let t = Temp::new();
        let s = t.s();
        assert_eq!(s.read("a"), Ok(None));
        s.write("saves/slot1.sav", "one\nä 語").unwrap();
        s.write("saves/slot1.sav", "two").unwrap();
        s.write("saves/auto-1a-2b.b.sav", "auto").unwrap();
        s.write("profile.json", "{}").unwrap();
        s.append("logs/x.log", "1").unwrap();
        s.append("logs/x.log", "2").unwrap();
        assert_eq!(s.read("saves/slot1.sav"), some("two"));
        assert_eq!(s.read("logs/x.log"), some("1\n2\n"));
        assert_eq!(
            s.list("saves/").unwrap(),
            ["saves/auto-1a-2b.b.sav", "saves/slot1.sav"]
        );
        assert_eq!(s.list("saves/slot").unwrap(), ["saves/slot1.sav"]);
        assert_eq!(s.list("crash/").unwrap(), Vec::<String>::new());
        assert_eq!(s.list("").unwrap(), ["profile.json"]);
        s.remove("saves/slot1.sav").unwrap();
        s.remove("saves/slot1.sav").unwrap();
        assert_eq!(s.read("saves/slot1.sav"), Ok(None));
    }

    #[test]
    fn refuses_every_bad_name() {
        let t = Temp::new();
        let long = "a".repeat(MAX_NAME + 1);
        let bad = [
            "",
            ".",
            "..",
            "../x",
            "saves/../x",
            "saves/..",
            "saves/",
            "saves//x",
            "/x",
            "\\x",
            "a\\b",
            "saves\\x",
            "c:x",
            "c:/x",
            "C:\\x",
            "//server/x",
            "other/x",
            "saves/a/b",
            "A",
            "x.",
            ".x",
            "x..y",
            "x y",
            "x\0",
            "x\n",
            "é",
            "x:stream",
            "con",
            "nul.txt",
            "com1",
            "saves/lpt9.sav",
            "saves/aux",
            "x.tmp",
            "profile.json.bak",
            "running.lock",
            "%appdata%",
            "x*",
            "x?",
            "~",
            &long,
        ];
        for name in bad {
            assert_eq!(t.s().read(name), Err(DENIED), "read {name:?}");
            assert_eq!(t.s().write(name, "x"), Err(DENIED), "write {name:?}");
            assert_eq!(t.s().append(name, "x"), Err(DENIED), "append {name:?}");
            assert_eq!(t.s().remove(name), Err(DENIED), "remove {name:?}");
        }
        for prefix in ["../", "other/", "c:/", "/"] {
            assert_eq!(t.s().list(prefix), Err(DENIED), "list {prefix:?}");
        }
        for name in ["console.log", "com10", "common", "null", "a_b-c.d.e"] {
            assert_eq!(t.s().read(name), Ok(None), "{name:?}");
        }
    }

    #[test]
    fn a_write_cut_short_leaves_the_old_file() {
        let mut t = Temp::new();
        t.s().write("saves/slot1.sav", "old").unwrap();
        // The process ended while the temporary file was being written.
        let tmp = t.root.join("saves/slot1.sav.tmp");
        fs::write(&tmp, "ne").unwrap();
        assert_eq!(t.s().read("saves/slot1.sav"), some("old"));
        assert_eq!(t.s().list("saves/").unwrap(), ["saves/slot1.sav"]);
        t.restart();
        assert!(!tmp.exists());
        assert_eq!(t.s().read("saves/slot1.sav"), some("old"));
    }

    #[test]
    fn a_failed_write_leaves_the_old_file_and_no_temporary_one() {
        let t = Temp::new();
        // A folder in the way of the rename: the only failure every machine can make.
        fs::create_dir_all(t.root.join("saves/slot1.sav/x")).unwrap();
        assert!(t.s().write("saves/slot1.sav", "new").is_err());
        assert!(t.root.join("saves/slot1.sav/x").exists());
        assert!(!t.root.join("saves/slot1.sav.tmp").exists());
    }

    #[test]
    fn a_damaged_profile_falls_back_to_the_version_before() {
        let t = Temp::new();
        let s = t.s();
        s.write("profile.json", r#"{"n":1}"#).unwrap();
        s.write("profile.json", r#"{"n":2}"#).unwrap();
        let main = t.root.join("profile.json");
        for bad in [&b"{\"n\":"[..], &[0u8; 64][..], &[0xff, 0xfe][..], &b""[..]] {
            fs::write(&main, bad).unwrap();
            assert_eq!(s.read("profile.json"), some(r#"{"n":1}"#));
        }
        // The damaged file must not replace the good copy.
        s.write("profile.json", r#"{"n":3}"#).unwrap();
        fs::write(&main, "").unwrap();
        assert_eq!(s.read("profile.json"), some(r#"{"n":1}"#));
        s.remove("profile.json").unwrap();
        assert_eq!(s.read("profile.json"), Ok(None));
    }

    #[test]
    fn says_when_a_file_is_not_text_or_too_big() {
        let t = Temp::new();
        t.s().write("saves/a.sav", "x").unwrap();
        fs::write(t.root.join("saves/a.sav"), [0xff, 0xfe, 0x00]).unwrap();
        assert_eq!(t.s().read("saves/a.sav"), Err(CORRUPT));
        let big = "x".repeat(MAX_BYTES as usize + 1);
        assert_eq!(t.s().write("saves/a.sav", &big), Err(FULL));
        assert_eq!(t.s().append("saves/a.sav", &big), Err(FULL));
    }

    #[cfg(windows)]
    #[test]
    fn only_one_copy_of_the_game_has_the_folder() {
        let mut t = Temp::new();
        assert_eq!(Store::open(t.root.clone()).err(), Some(BUSY));
        t.restart();
        assert_eq!(t.s().read("a"), Ok(None));
    }

    #[cfg(windows)]
    #[test]
    fn a_read_only_file_is_denied_and_kept() {
        let t = Temp::new();
        t.s().write("saves/a.sav", "old").unwrap();
        let path = t.root.join("saves/a.sav");
        let mut perms = fs::metadata(&path).unwrap().permissions();
        perms.set_readonly(true);
        fs::set_permissions(&path, perms.clone()).unwrap();
        assert_eq!(t.s().write("saves/a.sav", "new"), Err(DENIED));
        assert_eq!(t.s().read("saves/a.sav"), some("old"));
        #[allow(clippy::permissions_set_readonly_false)]
        perms.set_readonly(false);
        fs::set_permissions(&path, perms).unwrap();
    }

    #[cfg(windows)]
    #[test]
    fn waits_for_a_file_another_program_holds_for_a_moment() {
        use std::os::windows::fs::OpenOptionsExt;
        let t = Temp::new();
        t.s().write("saves/a.sav", "old").unwrap();
        let held = OpenOptions::new()
            .read(true)
            .share_mode(0)
            .open(t.root.join("saves/a.sav"))
            .unwrap();
        let free = std::thread::spawn(move || {
            sleep(Duration::from_millis(100));
            drop(held);
        });
        assert_eq!(t.s().write("saves/a.sav", "new"), Ok(()));
        free.join().unwrap();
        assert_eq!(t.s().read("saves/a.sav"), some("new"));
    }
}
