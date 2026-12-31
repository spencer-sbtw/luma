//! A per-user last-project preference, not a copy of project contents.
use super::{bundle, error, ProjectErrorCodeV1, ProjectErrorV1};
use std::{
    fs::{self, File, OpenOptions},
    io::{ErrorKind, Read, Write},
    path::{Path, PathBuf},
};

const MAX_RECORD: u64 = 16 * 1024;

fn can_restore(path: &Path) -> bool {
    if !path.is_absolute()
        || !path
            .extension()
            .is_some_and(|ext| ext.eq_ignore_ascii_case("luma"))
    {
        return false;
    }
    #[cfg(windows)]
    {
        use std::path::{Component, Prefix};
        // Do not initiate a UNC or device connection on startup.
        matches!(path.components().next(),
            Some(Component::Prefix(prefix)) if matches!(prefix.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_)))
    }
    #[cfg(not(windows))]
    {
        true
    }
}

fn unavailable() -> ProjectErrorV1 {
    error(
        ProjectErrorCodeV1::Io,
        "The last project could not be reopened. Open a project from the File menu.",
    )
}

pub(super) fn read(record: &Path) -> Result<Option<PathBuf>, ProjectErrorV1> {
    match fs::symlink_metadata(record) {
        Ok(meta) if meta.is_file() && meta.len() <= MAX_RECORD => {}
        Err(err) if err.kind() == ErrorKind::NotFound => return Ok(None),
        _ => return Err(unavailable()),
    }
    let mut raw = Vec::new();
    File::open(record)
        .and_then(|file| file.take(MAX_RECORD + 1).read_to_end(&mut raw))
        .map_err(|_| unavailable())?;
    if raw.len() as u64 > MAX_RECORD {
        return Err(unavailable());
    }
    let path: PathBuf = serde_json::from_slice(&raw).map_err(|_| unavailable())?;
    can_restore(&path)
        .then_some(Some(path))
        .ok_or_else(unavailable)
}

/// Forget the last project, never the project archive itself.
pub(super) fn clear(record: &Path) {
    let _ = fs::remove_file(record);
}

pub(super) fn write(record: &Path, path: &Path) {
    if !can_restore(path) {
        return;
    }
    let Ok(bytes) = serde_json::to_vec(path) else {
        return;
    };
    if bytes.len() as u64 > MAX_RECORD {
        return;
    }
    let Some(directory) = record.parent() else {
        return;
    };
    if fs::create_dir_all(directory).is_err() {
        return;
    }
    match fs::symlink_metadata(record) {
        Ok(meta) if meta.is_file() => {}
        Err(err) if err.kind() == ErrorKind::NotFound => {}
        _ => return,
    }
    let temp = bundle::sibling_name(record, "recent");
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let Ok(mut file) = options.open(&temp) else {
        return;
    };
    let written = file
        .write_all(&bytes)
        .and_then(|()| file.sync_all())
        .is_ok();
    drop(file);
    if written {
        let _ = bundle::replace_temp_file(&temp, record);
    } else {
        let _ = fs::remove_file(&temp);
    }
}
