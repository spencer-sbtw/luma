use super::*;
use crate::scenes::{MAX_SCENE_BYTES, SCENE_ENTRY};
use flate2::read::ZlibDecoder;
use std::{
    collections::{HashMap, HashSet},
    fs::{self, File, OpenOptions},
    io::{BufReader, BufWriter, Read, Write},
    path::{Path, PathBuf},
    sync::atomic::{AtomicU64, Ordering},
};
use zip::{write::SimpleFileOptions, CompressionMethod, ZipArchive, ZipWriter};

pub(super) const MAX_PDF_BYTES: usize = 256 * 1024 * 1024;
const MAX_MANIFEST_BYTES: usize = 4 * 1024 * 1024;
const MAX_BUNDLE_BYTES: u64 = 512 * 1024 * 1024;
const MAX_PDF_PAGES: u16 = 512;
const IO_ERROR: &str = "The project file could not be read or written.";

type Bundle = (ProjectV1, HashMap<Id, Vec<u8>>, SceneLibrary);

pub(super) fn read_bundle(path: &Path) -> Result<Bundle, ProjectErrorV1> {
    let metadata = fs::symlink_metadata(path).map_err(|_| {
        error(
            ProjectErrorCodeV1::Io,
            "The selected project file could not be read.",
        )
    })?;
    if !metadata.is_file() || metadata.len() > MAX_BUNDLE_BYTES {
        return Err(error(
            ProjectErrorCodeV1::LimitExceeded,
            "The project archive exceeds the 512 MiB limit or is not a regular file.",
        ));
    }
    let input = File::open(path).map_err(|_| {
        error(
            ProjectErrorCodeV1::Io,
            "The selected project file could not be read.",
        )
    })?;
    if input
        .metadata()
        .map_err(|_| error(ProjectErrorCodeV1::Io, IO_ERROR))?
        .len()
        > MAX_BUNDLE_BYTES
    {
        return Err(error(
            ProjectErrorCodeV1::LimitExceeded,
            "The project archive exceeds the 512 MiB limit.",
        ));
    }
    let mut archive = ZipArchive::new(BufReader::new(input)).map_err(|_| {
        error(
            ProjectErrorCodeV1::InvalidArchive,
            "The selected file is not a valid project archive.",
        )
    })?;
    if archive.is_empty() || archive.len() > 34 {
        return Err(error(
            ProjectErrorCodeV1::InvalidArchive,
            "The project archive has an invalid entry count.",
        ));
    }

    let mut names = HashSet::new();
    let mut total_uncompressed = 0u64;
    for index in 0..archive.len() {
        let entry = archive.by_index(index).map_err(|_| {
            error(
                ProjectErrorCodeV1::InvalidArchive,
                "The project archive contains an invalid entry.",
            )
        })?;
        if !names.insert(entry.name().to_owned())
            || entry.is_dir()
            || entry.is_symlink()
            || entry.encrypted()
            || entry.compression() != CompressionMethod::Stored
            || entry.enclosed_name().is_none()
            || entry
                .unix_mode()
                .is_some_and(|mode| mode & 0o170000 == 0o120000)
        {
            return Err(error(
                ProjectErrorCodeV1::InvalidArchive,
                "The project archive contains an unsafe or unsupported entry.",
            ));
        }
        total_uncompressed = total_uncompressed.saturating_add(entry.size());
        if entry.size() != entry.compressed_size() || total_uncompressed > MAX_BUNDLE_BYTES {
            return Err(error(
                ProjectErrorCodeV1::LimitExceeded,
                "The project archive exceeds its uncompressed size limit.",
            ));
        }
        let name = entry.name();
        if name != "manifest.json" && name != SCENE_ENTRY && !valid_asset_entry_name(name) {
            return Err(error(
                ProjectErrorCodeV1::InvalidArchive,
                "The project archive contains an unexpected entry name.",
            ));
        }
    }
    if !names.contains("manifest.json") {
        return Err(error(
            ProjectErrorCodeV1::InvalidArchive,
            "The project archive is missing manifest.json.",
        ));
    }
    let manifest_bytes = read_entry(&mut archive, "manifest.json", MAX_MANIFEST_BYTES as u64)?;
    let value: serde_json::Value = serde_json::from_slice(&manifest_bytes).map_err(|_| {
        error(
            ProjectErrorCodeV1::InvalidManifest,
            "The project manifest is not valid JSON.",
        )
    })?;
    inspect_version(&value)?;
    let manifest: ProjectManifestV1 = serde_json::from_value(value).map_err(|_| {
        error(
            ProjectErrorCodeV1::InvalidManifest,
            "The project manifest does not match the v1 contract.",
        )
    })?;
    if manifest.version != 1 || manifest.project.schema_version != 1 {
        return Err(error(
            ProjectErrorCodeV1::UnsupportedVersion,
            "This project version is not supported.",
        ));
    }
    if manifest.project.pdf_assets.len() > 32 {
        return Err(error(
            ProjectErrorCodeV1::LimitExceeded,
            "The project contains too many PDF assets.",
        ));
    }

    let referenced: HashSet<String> = manifest
        .project
        .pdf_assets
        .iter()
        .map(|asset| format!("assets/{}.pdf", asset.id))
        .collect();
    if referenced.iter().any(|name| !names.contains(name)) {
        return Err(error(
            ProjectErrorCodeV1::AssetMissing,
            "The project archive is missing a referenced PDF asset.",
        ));
    }
    let has_scenes = names.contains(SCENE_ENTRY);
    if names.len() != referenced.len() + 1 + usize::from(has_scenes) {
        return Err(error(
            ProjectErrorCodeV1::InvalidArchive,
            "The project archive has unexpected or unreferenced entries.",
        ));
    }

    let mut assets = HashMap::new();
    let mut page_counts = HashMap::new();
    for asset in &manifest.project.pdf_assets {
        if asset.byte_length == 0 || asset.byte_length > MAX_PDF_BYTES as u64 {
            return Err(error(
                ProjectErrorCodeV1::LimitExceeded,
                "A PDF asset exceeds the 256 MiB limit.",
            ));
        }
        let entry_name = format!("assets/{}.pdf", asset.id);
        let bytes = read_entry(&mut archive, &entry_name, MAX_PDF_BYTES as u64).map_err(|_| {
            error(
                ProjectErrorCodeV1::AssetCorrupt,
                "A PDF asset could not be read or failed its ZIP checksum.",
            )
        })?;
        if bytes.len() as u64 != asset.byte_length {
            return Err(error(
                ProjectErrorCodeV1::AssetCorrupt,
                "A PDF asset length does not match the manifest.",
            ));
        }
        let count = pdf_page_count(&bytes)?;
        page_counts.insert(asset.id.clone(), count);
        assets.insert(asset.id.clone(), bytes);
    }
    validate_project(&manifest.project, &assets, Some(&page_counts)).map_err(|issues| {
        ProjectErrorV1 {
            code: ProjectErrorCodeV1::ProjectInvalid,
            message: "The project contains invalid or inconsistent data.".to_owned(),
            issues: Some(issues.into_iter().take(128).collect()),
        }
    })?;
    let scenes = if has_scenes {
        let mut entry = archive.by_name(SCENE_ENTRY).map_err(|_| scene_invalid())?;
        if entry.size() > MAX_SCENE_BYTES {
            return Err(error(
                ProjectErrorCodeV1::LimitExceeded,
                "Scene recordings exceed the project limit.",
            ));
        }
        SceneLibrary::read(&mut entry).map_err(|_| scene_invalid())?
    } else {
        SceneLibrary::default()
    };
    Ok((manifest.project, assets, scenes))
}

fn scene_invalid() -> ProjectErrorV1 {
    error(
        ProjectErrorCodeV1::InvalidArchive,
        "Saved scene data is invalid or damaged.",
    )
}

fn inspect_version(value: &serde_json::Value) -> Result<(), ProjectErrorV1> {
    let Some(object) = value.as_object() else {
        return Err(error(
            ProjectErrorCodeV1::InvalidManifest,
            "The project manifest must be an object.",
        ));
    };
    match object.get("version").and_then(serde_json::Value::as_u64) {
        Some(1) => {}
        Some(_) => {
            return Err(error(
                ProjectErrorCodeV1::UnsupportedVersion,
                "This project bundle version is not supported.",
            ))
        }
        None => {
            return Err(error(
                ProjectErrorCodeV1::InvalidManifest,
                "The project manifest version is missing or invalid.",
            ))
        }
    }
    if let Some(schema_version) = object
        .get("project")
        .and_then(serde_json::Value::as_object)
        .and_then(|project| project.get("schemaVersion"))
        .and_then(serde_json::Value::as_u64)
    {
        if schema_version != 1 {
            return Err(error(
                ProjectErrorCodeV1::UnsupportedVersion,
                "This project schema version is not supported.",
            ));
        }
    }
    Ok(())
}

fn valid_asset_entry_name(name: &str) -> bool {
    let Some(id) = name
        .strip_prefix("assets/")
        .and_then(|name| name.strip_suffix(".pdf"))
    else {
        return false;
    };
    super::validate::valid_uuid_for_archive(id)
}

fn read_entry(
    archive: &mut ZipArchive<BufReader<File>>,
    name: &str,
    max_bytes: u64,
) -> Result<Vec<u8>, ProjectErrorV1> {
    let mut file = archive.by_name(name).map_err(|_| {
        error(
            ProjectErrorCodeV1::InvalidArchive,
            "A required project archive entry is missing.",
        )
    })?;
    let length = file.size();
    if length > max_bytes {
        return Err(error(
            ProjectErrorCodeV1::LimitExceeded,
            "A project archive entry exceeds its size limit.",
        ));
    }
    let mut bytes = Vec::with_capacity(length as usize);
    file.by_ref()
        .take(max_bytes + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| {
            error(
                ProjectErrorCodeV1::AssetCorrupt,
                "A project archive entry failed its checksum.",
            )
        })?;
    if bytes.len() as u64 != length {
        return Err(error(
            ProjectErrorCodeV1::AssetCorrupt,
            "A project archive entry length is inconsistent.",
        ));
    }
    Ok(bytes)
}

pub(super) fn write_bundle(
    destination: &Path,
    project: &ProjectV1,
    assets: &HashMap<Id, Vec<u8>>,
    scenes: &SceneLibrary,
) -> Result<(), ProjectErrorV1> {
    if let Ok(metadata) = fs::symlink_metadata(destination) {
        if !metadata.is_file() || metadata.file_type().is_symlink() {
            return Err(error(
                ProjectErrorCodeV1::WriteFailed,
                "The destination is not a regular project file.",
            ));
        }
    }
    validate_project(project, assets, None).map_err(|issues| ProjectErrorV1 {
        code: ProjectErrorCodeV1::ProjectInvalid,
        message: "The project contains invalid or inconsistent data.".to_owned(),
        issues: Some(issues.into_iter().take(128).collect()),
    })?;
    let manifest = serde_json::to_vec(&ProjectManifestV1 {
        version: 1,
        project: project.clone(),
    })
    .map_err(|_| {
        error(
            ProjectErrorCodeV1::InvalidManifest,
            "The project manifest could not be encoded.",
        )
    })?;
    if manifest.len() > MAX_MANIFEST_BYTES {
        return Err(error(
            ProjectErrorCodeV1::LimitExceeded,
            "The project manifest exceeds the 4 MiB limit.",
        ));
    }
    let mut total = manifest.len() as u64;
    for asset in &project.pdf_assets {
        let bytes = assets.get(&asset.id).ok_or_else(|| {
            error(
                ProjectErrorCodeV1::AssetMissing,
                "A referenced PDF asset is unavailable.",
            )
        })?;
        total = total.saturating_add(bytes.len() as u64);
    }
    let scene_bytes = if scenes.is_empty() {
        0
    } else {
        scenes.encoded_len()
    };
    if scene_bytes > MAX_SCENE_BYTES || total.saturating_add(scene_bytes) > MAX_BUNDLE_BYTES {
        return Err(error(
            ProjectErrorCodeV1::LimitExceeded,
            "The project bundle exceeds the 512 MiB limit.",
        ));
    }
    let temp_path = sibling_name(destination, "tmp");
    let temp_file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temp_path)
        .map_err(|_| {
            error(
                ProjectErrorCodeV1::WriteFailed,
                "A temporary project file could not be created.",
            )
        })?;

    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    let result = (|| {
        let mut writer = ZipWriter::new(temp_file);
        writer
            .start_file("manifest.json", options)
            .map_err(|_| IO_ERROR)?;
        writer.write_all(&manifest).map_err(|_| IO_ERROR)?;
        for asset in &project.pdf_assets {
            let bytes = assets.get(&asset.id).ok_or(IO_ERROR)?;
            writer
                .start_file(format!("assets/{}.pdf", asset.id), options)
                .map_err(|_| IO_ERROR)?;
            writer.write_all(bytes).map_err(|_| IO_ERROR)?;
        }
        if !scenes.is_empty() {
            writer
                .start_file(SCENE_ENTRY, options)
                .map_err(|_| IO_ERROR)?;
            let mut buffered = BufWriter::new(&mut writer);
            scenes.write(&mut buffered).map_err(|_| IO_ERROR)?;
            buffered.flush().map_err(|_| IO_ERROR)?;
        }
        let file = writer.finish().map_err(|_| IO_ERROR)?;
        file.sync_all().map_err(|_| IO_ERROR)?;
        if file.metadata().map_err(|_| IO_ERROR)?.len() > MAX_BUNDLE_BYTES {
            return Err(IO_ERROR);
        }
        Ok::<(), &'static str>(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temp_path);
        return Err(error(
            ProjectErrorCodeV1::WriteFailed,
            "The project archive could not be written.",
        ));
    }

    replace_temp_file(&temp_path, destination)
}

pub(super) fn replace_temp_file(
    temp_path: &Path,
    destination: &Path,
) -> Result<(), ProjectErrorV1> {
    let parent = destination
        .parent()
        .filter(|path| !path.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    // Keep a sibling backup until the new bundle has reached its destination.
    let backup_path = sibling_name(destination, "previous");
    let had_destination = destination.exists();
    if had_destination && fs::rename(destination, &backup_path).is_err() {
        let _ = fs::remove_file(temp_path);
        return Err(error(
            ProjectErrorCodeV1::WriteFailed,
            "The existing project could not be safely replaced.",
        ));
    }
    if fs::rename(temp_path, destination).is_err() {
        let restored = !had_destination || fs::rename(&backup_path, destination).is_ok();
        let _ = fs::remove_file(temp_path);
        if !restored {
            return Err(error(
                ProjectErrorCodeV1::WriteFailed,
                "Replacement failed; the previous project remains available as a recovery file.",
            ));
        }
        return Err(error(
            ProjectErrorCodeV1::WriteFailed,
            "The project could not be safely replaced; the previous file was restored.",
        ));
    }
    if let Ok(directory) = File::open(parent) {
        let _ = directory.sync_all();
    }
    if had_destination {
        let _ = fs::remove_file(backup_path);
    }
    Ok(())
}

pub(super) fn sibling_name(path: &Path, suffix: &str) -> PathBuf {
    static NEXT_TEMP: AtomicU64 = AtomicU64::new(1);
    let counter = NEXT_TEMP.fetch_add(1, Ordering::Relaxed);
    let file_name = path.file_name().unwrap_or_default().to_string_lossy();
    path.with_file_name(format!(
        ".{file_name}.luma-{suffix}-{}-{counter}",
        std::process::id()
    ))
}

fn read_pdf_source(bytes: &[u8]) -> Result<Vec<u8>, ProjectErrorV1> {
    if bytes.len() > MAX_PDF_BYTES {
        return Err(error(
            ProjectErrorCodeV1::LimitExceeded,
            "The PDF exceeds the 256 MiB asset limit.",
        ));
    }
    if !bytes.starts_with(b"%PDF-")
        || !bytes
            .windows(5)
            .rev()
            .take(2048)
            .any(|window| window == b"%%EOF")
    {
        return Err(error(
            ProjectErrorCodeV1::InvalidPdf,
            "The selected file is not a supported PDF.",
        ));
    }
    Ok(bytes.to_vec())
}

pub(super) fn pdf_page_count(bytes: &[u8]) -> Result<u16, ProjectErrorV1> {
    let bytes = read_pdf_source(bytes)?;
    let mut searchable = bytes.clone();
    let mut decompressed_total = 0usize;
    let source = &bytes;
    let marker = b"/Type";
    let mut cursor = 0usize;
    while let Some(relative) = source[cursor..]
        .windows(marker.len())
        .position(|slice| slice == marker)
    {
        let at = cursor + relative;
        if let Some(after) = skip_pdf_space(source, at + marker.len()) {
            if source[after..].starts_with(b"/ObjStm") {
                if let Some(stream) = source[after..]
                    .windows(6)
                    .position(|part| part == b"stream")
                {
                    let stream_at = after + stream + 6;
                    let data_start = skip_stream_eol(source, stream_at);
                    if let Some(end) = source[data_start..]
                        .windows(9)
                        .position(|part| part == b"endstream")
                    {
                        let compressed = &source[data_start..data_start + end];
                        let mut decoder = ZlibDecoder::new(compressed);
                        let remaining = (16 * 1024 * 1024usize).saturating_sub(decompressed_total);
                        let mut decoded = Vec::new();
                        decoder
                            .by_ref()
                            .take(remaining as u64 + 1)
                            .read_to_end(&mut decoded)
                            .map_err(|_| {
                                error(
                                    ProjectErrorCodeV1::InvalidPdf,
                                    "The PDF contains an invalid compressed object stream.",
                                )
                            })?;
                        if decoded.len() > remaining {
                            return Err(error(
                                ProjectErrorCodeV1::LimitExceeded,
                                "The PDF object streams exceed the parsing limit.",
                            ));
                        }
                        decompressed_total += decoded.len();
                        searchable.extend_from_slice(&decoded);
                        cursor = data_start + end + 9;
                        continue;
                    }
                }
            }
        }
        cursor = at + marker.len();
    }
    let leaf_pages = count_pdf_name(&searchable, b"Page");
    let tree_count = pdf_tree_page_count(&searchable);
    let count = leaf_pages.max(tree_count);
    if count == 0 || count > usize::from(MAX_PDF_PAGES) {
        return Err(error(
            if count > usize::from(MAX_PDF_PAGES) {
                ProjectErrorCodeV1::LimitExceeded
            } else {
                ProjectErrorCodeV1::InvalidPdf
            },
            "The PDF page tree is invalid or exceeds 512 pages.",
        ));
    }
    Ok(count as u16)
}

fn count_pdf_name(bytes: &[u8], name: &[u8]) -> usize {
    let mut count = 0usize;
    let mut index = 0usize;
    while index < bytes.len() {
        match bytes[index] {
            b'%' => {
                while index < bytes.len() && bytes[index] != b'\n' && bytes[index] != b'\r' {
                    index += 1;
                }
            }
            b'(' => skip_literal(bytes, &mut index),
            b'<' if bytes.get(index + 1) != Some(&b'<') => {
                index += 1;
                while index < bytes.len() && bytes[index] != b'>' {
                    index += 1;
                }
            }
            b'/' => {
                let start = index + 1;
                let end = start + name.len();
                if end <= bytes.len()
                    && &bytes[start..end] == name
                    && bytes.get(end).is_none_or(|next| is_pdf_delimiter(*next))
                {
                    let after_name = skip_pdf_space(bytes, end).unwrap_or(end);
                    if bytes.get(after_name) == Some(&b'/') {
                        let next_start = after_name + 1;
                        if bytes.get(next_start..next_start + 5) == Some(b"Pages")
                            && bytes
                                .get(next_start + 5)
                                .is_none_or(|next| is_pdf_delimiter(*next))
                        {
                            index = end;
                            continue;
                        }
                    }
                    count += 1;
                    index = end;
                } else {
                    index += 1;
                }
            }
            _ => index += 1,
        }
    }
    count
}

fn pdf_tree_page_count(bytes: &[u8]) -> usize {
    let mut best = 0usize;
    let mut cursor = 0usize;
    while let Some(relative) = bytes[cursor..]
        .windows(6)
        .position(|part| part == b"/Pages")
    {
        let at = cursor + relative + 6;
        let end = at.saturating_add(2048).min(bytes.len());
        if let Some(count_at) = bytes[at..end].windows(6).position(|part| part == b"/Count") {
            let start = at + count_at + 6;
            let Some(number_start) = skip_pdf_space(bytes, start) else {
                cursor = at;
                continue;
            };
            let number_end = take_digits(bytes, number_start);
            if number_end > number_start {
                if let Ok(value) = std::str::from_utf8(&bytes[number_start..number_end])
                    .unwrap_or_default()
                    .parse::<usize>()
                {
                    best = best.max(value);
                }
            }
        }
        cursor = at;
    }
    best
}

fn skip_literal(bytes: &[u8], index: &mut usize) {
    let mut depth = 0usize;
    while *index < bytes.len() {
        match bytes[*index] {
            b'\\' => *index = (*index + 2).min(bytes.len()),
            b'(' => {
                depth += 1;
                *index += 1;
            }
            b')' => {
                *index += 1;
                if depth <= 1 {
                    break;
                }
                depth -= 1;
            }
            _ => *index += 1,
        }
    }
}

fn skip_pdf_space(bytes: &[u8], mut index: usize) -> Option<usize> {
    while index < bytes.len() {
        if bytes[index].is_ascii_whitespace() {
            index += 1;
        } else if bytes[index] == b'%' {
            while index < bytes.len() && bytes[index] != b'\n' && bytes[index] != b'\r' {
                index += 1;
            }
        } else {
            return Some(index);
        }
    }
    None
}

fn skip_stream_eol(bytes: &[u8], mut index: usize) -> usize {
    if bytes.get(index) == Some(&b'\r') {
        index += 1;
    }
    if bytes.get(index) == Some(&b'\n') {
        index += 1;
    }
    index
}

fn take_digits(bytes: &[u8], mut index: usize) -> usize {
    while bytes.get(index).is_some_and(u8::is_ascii_digit) {
        index += 1;
    }
    index
}

fn is_pdf_delimiter(byte: u8) -> bool {
    byte.is_ascii_whitespace() || b"()<>[]{}/%".contains(&byte)
}
