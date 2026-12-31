mod gdtf;
mod ma;
mod mvr;
use serde::Serialize;
use std::{
    collections::BTreeMap,
    io::{Cursor, Read},
    path::Path,
};

#[derive(Default, Serialize, schemars::JsonSchema)]
pub struct Show {
    pub profiles: Vec<Profile>,
    pub fixtures: Vec<Fixture>,
    pub warnings: Vec<String>,
}
#[derive(Default, Serialize, schemars::JsonSchema, PartialEq, Eq)]
pub struct Profile {
    pub key: String,
    pub name: String,
    pub mode: String,
    pub footprint: u16,
    pub channels: BTreeMap<String, u16>,
    /// Emitter cells in source instance order, at fixture-wide physical offsets.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub pixels: Vec<BTreeMap<String, u16>>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProfileBatch {
    pub profiles: Vec<Profile>,
    pub files: Vec<ProfileFileReport>,
}

#[derive(Serialize)]
pub struct ProfileFileReport {
    pub name: String,
    pub accepted: usize,
    pub messages: Vec<String>,
}

/// Read selected fixture definitions only. Reject patch files, inaccessible files
/// and conflicting duplicate modes individually; do not discard the valid siblings.
pub fn read_profile_batch(paths: &[std::path::PathBuf]) -> Result<ProfileBatch, &'static str> {
    if paths.len() > 512 {
        return Err("Select at most 512 fixture type files.");
    }
    let mut result = ProfileBatch {
        profiles: Vec::new(),
        files: Vec::new(),
    };
    let mut bytes_left = 256 * 1024 * 1024u64;
    for path in paths {
        let name: String = path
            .file_name()
            .map(|n| n.to_string_lossy().chars().take(255).collect())
            .unwrap_or_else(|| "Fixture definition".into());
        let mut report = ProfileFileReport {
            name,
            accepted: 0,
            messages: Vec::new(),
        };
        let extension = path
            .extension()
            .and_then(|v| v.to_str())
            .unwrap_or_default()
            .to_ascii_lowercase();
        let parsed = if !matches!(extension.as_str(), "xml" | "gdtf") {
            Err("Choose MA2 fixture-type XML or GDTF files.")
        } else if let Ok(meta) = path.symlink_metadata() {
            if !meta.is_file() || meta.len() > bytes_left {
                Err("File is unavailable or the batch size limit was exceeded.")
            } else {
                bytes_left -= meta.len();
                read(path)
            }
        } else {
            Err("File is unavailable.")
        };
        match parsed {
            Ok(show) if show.fixtures.is_empty() && !show.profiles.is_empty() => {
                report.messages.extend(show.warnings.into_iter().take(16));
                for profile in show.profiles {
                    if let Some(existing) = result
                        .profiles
                        .iter()
                        .find(|other| other.key == profile.key && other.mode == profile.mode)
                    {
                        if existing == &profile {
                            report
                                .messages
                                .push("Identical duplicate mode skipped.".into());
                        } else {
                            report.messages.push(
                                "Conflicting duplicate mode skipped; first definition retained."
                                    .into(),
                            );
                        }
                        continue;
                    }
                    if result.profiles.len() >= 512 {
                        report
                            .messages
                            .push("The 512-mode batch limit was reached.".into());
                        break;
                    }
                    result.profiles.push(profile);
                    report.accepted += 1;
                }
            }
            Ok(show) if !show.fixtures.is_empty() => report
                .messages
                .push("Patch file, not a standalone fixture definition. Use show import.".into()),
            Ok(show) => {
                report
                    .messages
                    .push("No supported fixture mode found.".into());
                report.messages.extend(show.warnings.into_iter().take(16));
            }
            Err(reason) => report.messages.push(reason.into()),
        }
        report.messages.sort();
        report.messages.dedup();
        report.messages.truncate(20);
        result.files.push(report);
    }
    Ok(result)
}

#[derive(Default, Serialize, schemars::JsonSchema)]
pub struct Fixture {
    pub key: String,
    pub name: String,
    pub profile: String,
    pub mode: String,
    pub universe: u32,
    pub address: u16,
    /// MA2's show-local type number distinguishes same-named type records.
    #[serde(rename = "typeNumber", skip_serializing_if = "Option::is_none")]
    pub type_number: Option<u32>,
    /// Minimum span covering all explicit same-universe subfixture starts, not a mode footprint.
    #[serde(rename = "patchSpan", skip_serializing_if = "Option::is_none")]
    pub patch_span: Option<u16>,
}

const LIMIT: &str = "Show exceeds import limits.";
const INVALID: &str = "Invalid or unsupported show file.";
type Archive<'a> = zip::ZipArchive<Cursor<&'a [u8]>>;

fn archive(bytes: &[u8]) -> Result<Archive<'_>, &'static str> {
    let zip = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| INVALID)?;
    if zip.len() > 4096 {
        return Err(LIMIT);
    }
    Ok(zip)
}

// Read only named members in memory. Neither resources nor paths are extracted.
fn member(zip: &mut Archive<'_>, name: &str, budget: &mut u64) -> Result<Vec<u8>, &'static str> {
    let file = zip.by_name(name).map_err(|_| INVALID)?;
    if file.enclosed_name().is_none() || file.is_symlink() || file.encrypted() {
        return Err(INVALID);
    }
    let limit = (*budget).min(16 * 1024 * 1024);
    let size = file.size();
    if size > limit {
        return Err(LIMIT);
    }
    let mut data = Vec::new();
    file.take(limit + 1)
        .read_to_end(&mut data)
        .map_err(|_| INVALID)?;
    if data.len() as u64 != size {
        return Err(INVALID);
    }
    *budget -= size;
    Ok(data)
}

fn xml(bytes: &[u8]) -> Result<roxmltree::Document<'_>, &'static str> {
    if bytes.len() > 8 * 1024 * 1024 {
        return Err(LIMIT);
    }
    let text = std::str::from_utf8(bytes).map_err(|_| INVALID)?;
    let doc = roxmltree::Document::parse_with_options(
        text,
        roxmltree::ParsingOptions {
            allow_dtd: false,
            nodes_limit: 100000,
        },
    )
    .map_err(|_| INVALID)?;
    if doc.descendants().any(|n| {
        n.ancestors().take(66).count() > 65 || n.attributes().any(|a| a.value().len() > 4096)
    }) {
        return Err(LIMIT);
    }
    Ok(doc)
}
fn profile(bytes: &[u8], key: &str, budget: &mut u64, out: &mut Show) -> Result<(), &'static str> {
    let data = member(&mut archive(bytes)?, "description.xml", budget)?;
    gdtf::parse(&xml(&data)?, key, out)
}
fn validate(out: &Show) -> Result<(), &'static str> {
    if out.profiles.len() > 512
        || out.fixtures.len() > crate::MAX_FIXTURES
        || out.warnings.len() > 512
        || out
            .profiles
            .iter()
            .any(|p| [&p.name, &p.mode, &p.key].iter().any(|s| s.len() > 512))
        || out.fixtures.iter().any(|f| {
            [&f.name, &f.mode, &f.profile, &f.key]
                .iter()
                .any(|s| s.len() > 512)
        })
        || out.warnings.iter().any(|s| s.len() > 2048)
    {
        return Err(LIMIT);
    }
    Ok(())
}

pub fn read(path: &Path) -> Result<Show, &'static str> {
    const MAX: u64 = 64 * 1024 * 1024;
    let meta = path.symlink_metadata().map_err(|_| INVALID)?;
    if !meta.is_file() || meta.len() > MAX {
        return Err(LIMIT);
    }
    let mut data = Vec::new();
    std::fs::File::open(path)
        .map_err(|_| INVALID)?
        .take(MAX + 1)
        .read_to_end(&mut data)
        .map_err(|_| INVALID)?;
    if data.len() as u64 > MAX {
        return Err(LIMIT);
    }
    let mut out = Show::default();
    let mut budget = MAX;
    match path
        .extension()
        .and_then(|v| v.to_str())
        .unwrap_or_default()
        .to_ascii_lowercase()
        .as_str()
    {
        "xml" => ma::parse(&xml(&data)?, &mut out)?,
        "gdtf" => profile(&data, "", &mut budget, &mut out)?,
        "mvr" => mvr::parse(&data, &mut budget, &mut out)?,
        _ => return Err(INVALID),
    }
    validate(&out)?;
    Ok(out)
}

#[cfg(test)]
mod batch_tests {
    use super::*;
    #[test]
    fn keeps_good_fixture_files_and_reports_duplicate_patch_and_bad_files() {
        let folder = std::env::temp_dir().join(format!(
            "luma-bulk-{}-{:?}",
            std::process::id(),
            std::thread::current().id()
        ));
        std::fs::create_dir(&folder).unwrap();
        let fixture = |name: &str, attribute: &str| {
            format!(
                r#"<MA xmlns="http://schemas.malighting.de/grandma2/xml/MA" major_vers="3"><FixtureType name="{name}" mode="Main"><Modules><Module index="0"><ChannelType attribute="{attribute}" coarse="1"/></Module></Modules><Instances><Instance module_index="0"/></Instances></FixtureType></MA>"#
            )
        };
        let samples = [
            ("a.xml", fixture("Dimmer A", "DIM")),
            ("b.xml", fixture("Dimmer B", "DIM")),
            ("copy.xml", fixture("Dimmer A", "DIM")),
            ("bad.xml", "broken".into()),
            ("patch.xml", r#"<MA xmlns="http://schemas.malighting.de/grandma2/xml/MA" major_vers="3"><Layer><Fixture fixture_id="3"><SubFixture><Patch><Address>1</Address></Patch></SubFixture></Fixture></Layer></MA>"#.into()),
        ];
        let paths: Vec<_> = samples
            .iter()
            .map(|(name, data)| {
                let path = folder.join(name);
                std::fs::write(&path, data).unwrap();
                path
            })
            .collect();
        let batch = read_profile_batch(&paths).unwrap();
        assert_eq!(batch.profiles.len(), 2);
        assert_eq!(
            batch
                .files
                .iter()
                .map(|file| file.accepted)
                .collect::<Vec<_>>(),
            [1, 1, 0, 0, 0]
        );
        assert!(batch.files[2]
            .messages
            .iter()
            .any(|message| message.contains("duplicate")));
        assert!(batch.files[4]
            .messages
            .iter()
            .any(|message| message.contains("Patch file")));
        for path in paths {
            std::fs::remove_file(path).unwrap();
        }
        std::fs::remove_dir(folder).unwrap();
    }
}
