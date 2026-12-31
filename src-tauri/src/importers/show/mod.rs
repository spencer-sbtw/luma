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
#[derive(Default, Serialize, schemars::JsonSchema)]
pub struct Profile {
    pub key: String,
    pub name: String,
    pub mode: String,
    pub footprint: u16,
    pub channels: BTreeMap<String, u16>,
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
