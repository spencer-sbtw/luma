mod bundle;
mod recent;
#[cfg(test)]
mod tests;
mod validate;

use crate::scenes::{SceneLibrary, Scenes};

use serde::{de, Deserializer};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashMap},
    io::Read,
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    time::{SystemTime, UNIX_EPOCH},
};

pub use validate::validate_project;

pub type Id = String;

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(
    deny_unknown_fields,
    tag = "kind",
    rename_all = "lowercase",
    rename_all_fields = "camelCase"
)]
pub enum ProtocolAddressV1 {
    Sacn { universe: u16 },
    Artnet { port_address: u16 },
}

fn deserialize_non_null_option<'de, D, T>(deserializer: D) -> Result<Option<T>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    struct NonNullOption<T>(std::marker::PhantomData<T>);
    impl<'de, T> de::Visitor<'de> for NonNullOption<T>
    where
        T: Deserialize<'de>,
    {
        type Value = Option<T>;

        fn expecting(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            formatter.write_str("a non-null value")
        }

        fn visit_some<D2>(self, deserializer: D2) -> Result<Self::Value, D2::Error>
        where
            D2: Deserializer<'de>,
        {
            T::deserialize(deserializer).map(Some)
        }

        fn visit_none<E>(self) -> Result<Self::Value, E>
        where
            E: de::Error,
        {
            Err(E::custom("null is not allowed for an optional field"))
        }

        fn visit_unit<E>(self) -> Result<Self::Value, E>
        where
            E: de::Error,
        {
            Err(E::custom("null is not allowed for an optional field"))
        }
    }

    deserializer.deserialize_option(NonNullOption(std::marker::PhantomData))
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct PdfAssetV1 {
    pub id: Id,
    pub file_name: String,
    pub byte_length: u64,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct PlanPageV1 {
    pub id: Id,
    pub asset_id: Id,
    pub page_index: u16,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq, Hash, PartialOrd, Ord)]
#[serde(rename_all = "camelCase")]
pub enum FixtureAttributeV1 {
    Intensity,
    Red,
    Green,
    Blue,
    White,
    Amber,
    Pan,
    Tilt,
    PanFine,
    TiltFine,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct FixtureModeV1 {
    pub id: String,
    pub name: String,
    pub footprint: u16,
    pub channels: HashMap<FixtureAttributeV1, u16>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub pixels: Vec<BTreeMap<FixtureAttributeV1, u16>>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct FixtureTypeV1 {
    pub id: String,
    pub name: String,
    pub modes: Vec<FixtureModeV1>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct PatchBreakV1 {
    pub id: Id,
    pub break_number: u16,
    pub address: u16,
    pub footprint: u16,
    pub protocol_address: ProtocolAddressV1,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct GridPositionV1 {
    pub x: f64,
    pub y: f64,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct FixtureV1 {
    pub id: Id,
    pub name: String,
    pub type_id: String,
    pub mode_id: String,
    pub patch_breaks: Vec<PatchBreakV1>,
    #[serde(
        default,
        deserialize_with = "deserialize_non_null_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub grid_position: Option<GridPositionV1>,
    #[serde(
        default,
        deserialize_with = "deserialize_non_null_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub source: Option<String>,
    #[serde(
        default,
        deserialize_with = "deserialize_non_null_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub pan_invert: Option<bool>,
    #[serde(
        default,
        deserialize_with = "deserialize_non_null_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub tilt_invert: Option<bool>,
    #[serde(
        default,
        deserialize_with = "deserialize_non_null_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub rotation_deg: Option<f64>,
    #[serde(
        default,
        deserialize_with = "deserialize_non_null_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub hidden_from_plot: Option<bool>,
    #[serde(
        default,
        deserialize_with = "deserialize_non_null_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub marker_size: Option<u8>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct DevicePortV1 {
    pub number: u16,
    pub direction: String,
    #[serde(
        default,
        deserialize_with = "deserialize_non_null_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub binding: Option<ProtocolAddressV1>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct DeviceV1 {
    pub id: Id,
    pub name: String,
    #[serde(
        default,
        deserialize_with = "deserialize_non_null_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub vendor: Option<String>,
    #[serde(
        default,
        deserialize_with = "deserialize_non_null_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub model: Option<String>,
    pub ports: Vec<DevicePortV1>,
    #[serde(
        default,
        deserialize_with = "deserialize_non_null_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub grid_position: Option<GridPositionV1>,
    #[serde(
        default,
        deserialize_with = "deserialize_non_null_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub offline_ip: Option<std::net::Ipv4Addr>,
    #[serde(
        default,
        deserialize_with = "deserialize_non_null_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub marker_size: Option<u8>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct PlacementTargetV1 {
    pub kind: String,
    pub id: Id,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields)]
#[serde(rename_all = "camelCase")]
pub struct PlacementV1 {
    pub target: PlacementTargetV1,
    pub page_id: Id,
    pub x: f64,
    pub y: f64,
    pub rotation_deg: f64,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct LogicalAssociationV1 {
    pub id: Id,
    pub fixture_id: Id,
    pub break_id: Id,
    pub device_id: Id,
    pub port_number: u16,
    pub kind: String,
    #[serde(
        default,
        deserialize_with = "deserialize_non_null_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub note: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct ProjectV1 {
    pub schema_version: u8,
    pub id: Id,
    pub name: String,
    pub pdf_assets: Vec<PdfAssetV1>,
    pub pages: Vec<PlanPageV1>,
    pub fixture_types: Vec<FixtureTypeV1>,
    pub fixtures: Vec<FixtureV1>,
    pub devices: Vec<DeviceV1>,
    pub placements: Vec<PlacementV1>,
    pub associations: Vec<LogicalAssociationV1>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct ProjectManifestV1 {
    pub version: u8,
    pub project: ProjectV1,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectIssue {
    pub path: String,
    pub code: String,
    pub message: String,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ProjectErrorCodeV1 {
    Io,
    InvalidArchive,
    InvalidManifest,
    UnsupportedVersion,
    LimitExceeded,
    AssetMissing,
    AssetCorrupt,
    InvalidPdf,
    ProjectInvalid,
    AssetUnavailable,
    WriteFailed,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectErrorV1 {
    pub code: ProjectErrorCodeV1,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub issues: Option<Vec<ProjectIssue>>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(tag = "status", rename_all = "lowercase")]
pub enum FileCommandResultV1<T> {
    Ok { value: T },
    Cancelled,
    Error { error: ProjectErrorV1 },
}

pub(crate) fn error(code: ProjectErrorCodeV1, message: &'static str) -> ProjectErrorV1 {
    ProjectErrorV1 {
        code,
        message: message.to_owned(),
        issues: None,
    }
}

#[derive(Clone, Default)]
pub struct ProjectStore {
    inner: Arc<Mutex<Session>>,
    recent_file: Option<Arc<PathBuf>>,
    scenes: Option<Scenes>,
}

#[derive(Default)]
struct Session {
    current_path: Option<PathBuf>,
    assets: HashMap<Id, Vec<u8>>,
}

impl ProjectStore {
    pub fn with_recent_file(path: PathBuf) -> Self {
        Self {
            recent_file: Some(Arc::new(path)),
            ..Self::default()
        }
    }

    pub fn with_scenes(mut self, scenes: Scenes) -> Self {
        self.scenes = Some(scenes);
        self
    }

    pub fn restore_recent(&self) -> Result<Option<(ProjectV1, String)>, ProjectErrorV1> {
        let Some(settings) = &self.recent_file else {
            return Ok(None);
        };
        let Some(path) = recent::read(settings)? else {
            return Ok(None);
        };
        let project = self.open(&path).map_err(|_| {
            error(
                ProjectErrorCodeV1::Io,
                "The last project could not be reopened. Open a project from the File menu.",
            )
        })?;
        let name = path
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("Venue.luma")
            .to_owned();
        Ok(Some((project, name)))
    }

    fn remember_project(&self, path: &Path) {
        if let Some(settings) = &self.recent_file {
            recent::write(settings, path);
        }
    }

    pub fn import_pdf(
        &self,
        file_name: String,
        bytes: Vec<u8>,
    ) -> Result<(PdfAssetV1, Vec<PlanPageV1>), ProjectErrorV1> {
        if bytes.len() > bundle::MAX_PDF_BYTES {
            return Err(error(
                ProjectErrorCodeV1::LimitExceeded,
                "The PDF exceeds the 256 MiB asset limit.",
            ));
        }
        let page_count = bundle::pdf_page_count(&bytes)?;
        if page_count == 0 || page_count > 512 {
            return Err(error(
                ProjectErrorCodeV1::LimitExceeded,
                "The PDF page count is outside the project limit.",
            ));
        }
        let file_name = safe_file_name(&file_name)?;
        let asset_id = new_id();
        let asset = PdfAssetV1 {
            id: asset_id.clone(),
            file_name,
            byte_length: bytes.len() as u64,
        };
        let pages = (0..page_count)
            .map(|page_index| PlanPageV1 {
                id: new_id(),
                asset_id: asset_id.clone(),
                page_index,
            })
            .collect();
        let mut session = self.lock()?;
        let staged_size: usize = session.assets.values().map(Vec::len).sum();
        if session.assets.len() >= 32 || staged_size.saturating_add(bytes.len()) > 512 * 1024 * 1024
        {
            return Err(error(
                ProjectErrorCodeV1::LimitExceeded,
                "The local PDF asset store has reached its project limit.",
            ));
        }
        session.assets.insert(asset_id, bytes);
        Ok((asset, pages))
    }

    pub fn open(&self, path: &Path) -> Result<ProjectV1, ProjectErrorV1> {
        let (project, assets, library) = bundle::read_bundle(path)?;
        let mut session = self.lock()?;
        if let Some(scenes) = &self.scenes {
            scenes
                .replace_library(library)
                .map_err(|message| error(ProjectErrorCodeV1::Io, message))?;
        } else if !library.is_empty() {
            return Err(error(ProjectErrorCodeV1::Io, "Scene service unavailable."));
        }
        session.assets = assets;
        session.current_path = Some(path.to_path_buf());
        self.remember_project(path);
        Ok(project)
    }

    pub fn read_pdf(&self, asset_id: &str) -> Result<Vec<u8>, ProjectErrorV1> {
        self.read_bounded_pdf(asset_id, bundle::MAX_PDF_BYTES)
    }

    pub fn read_bounded_pdf(
        &self,
        asset_id: &str,
        maximum_bytes: usize,
    ) -> Result<Vec<u8>, ProjectErrorV1> {
        self.lock()?
            .assets
            .get(asset_id)
            .filter(|bytes| bytes.len() <= maximum_bytes)
            .cloned()
            .ok_or_else(|| {
                error(
                    ProjectErrorCodeV1::AssetUnavailable,
                    "That PDF asset is not available in the active local project.",
                )
            })
    }

    /// Start a separate, untitled show without touching the previous project file.
    pub fn new_show(&self, allow_discard: bool) -> Result<(), ProjectErrorV1> {
        let mut session = self.lock()?;
        if let Some(scenes) = &self.scenes {
            scenes
                .replace_library_checked(SceneLibrary::default(), allow_discard)
                .map_err(|message| error(ProjectErrorCodeV1::Io, message))?;
        }
        *session = Session::default();
        if let Some(settings) = &self.recent_file {
            recent::clear(settings);
        }
        Ok(())
    }

    pub fn validate_live_project(&self, project: &ProjectV1) -> Result<(), ProjectErrorV1> {
        let session = self.lock()?;
        validate_project(project, &session.assets, None).map_err(project_invalid)
    }
    pub fn current_path(&self) -> Result<Option<PathBuf>, ProjectErrorV1> {
        Ok(self.lock()?.current_path.clone())
    }

    pub fn save_to(
        &self,
        path: &Path,
        project: &ProjectV1,
        update_location: bool,
    ) -> Result<(), ProjectErrorV1> {
        let mut session = self.lock()?;
        validate_project(project, &session.assets, None).map_err(project_invalid)?;
        let (library, revision) = self
            .scenes
            .as_ref()
            .map(Scenes::snapshot_library)
            .transpose()
            .map_err(|message| error(ProjectErrorCodeV1::Io, message))?
            .unwrap_or_default();
        bundle::write_bundle(path, project, &session.assets, &library)?;
        if update_location {
            if let Some(scenes) = &self.scenes {
                scenes.mark_saved(revision);
            }
            session.current_path = Some(path.to_path_buf());
            self.remember_project(path);
        }
        Ok(())
    }

    fn lock(&self) -> Result<std::sync::MutexGuard<'_, Session>, ProjectErrorV1> {
        self.inner.lock().map_err(|_| {
            error(
                ProjectErrorCodeV1::Io,
                "The local project session is unavailable. Restart the application and retry.",
            )
        })
    }
}

pub fn import_pdf_from_path(
    path: &Path,
    store: &ProjectStore,
) -> Result<(PdfAssetV1, Vec<PlanPageV1>), ProjectErrorV1> {
    let metadata = std::fs::symlink_metadata(path).map_err(|_| {
        error(
            ProjectErrorCodeV1::Io,
            "The selected PDF could not be read.",
        )
    })?;
    if !metadata.is_file() {
        return Err(error(
            ProjectErrorCodeV1::InvalidPdf,
            "The selected item is not a regular PDF file.",
        ));
    }
    if metadata.len() > bundle::MAX_PDF_BYTES as u64 {
        return Err(error(
            ProjectErrorCodeV1::LimitExceeded,
            "The PDF exceeds the 256 MiB asset limit.",
        ));
    }
    let mut bytes = Vec::new();
    std::fs::File::open(path)
        .and_then(|file| {
            file.take(bundle::MAX_PDF_BYTES as u64 + 1)
                .read_to_end(&mut bytes)
        })
        .map_err(|_| {
            error(
                ProjectErrorCodeV1::Io,
                "The selected PDF could not be read.",
            )
        })?;
    if bytes.len() > bundle::MAX_PDF_BYTES {
        return Err(error(
            ProjectErrorCodeV1::LimitExceeded,
            "The PDF exceeds the 256 MiB asset limit.",
        ));
    }
    let name = path
        .file_name()
        .and_then(|part| part.to_str())
        .unwrap_or("plan.pdf")
        .to_owned();
    store.import_pdf(name, bytes)
}

fn safe_file_name(value: &str) -> Result<String, ProjectErrorV1> {
    if value.is_empty()
        || value.chars().count() > 1024
        || value == "."
        || value == ".."
        || value
            .chars()
            .any(|c| c == '/' || c == '\\' || c.is_control())
    {
        return Err(error(
            ProjectErrorCodeV1::InvalidPdf,
            "The PDF file name must be a safe display-only name.",
        ));
    }
    Ok(value.to_owned())
}

fn project_invalid(issues: Vec<ProjectIssue>) -> ProjectErrorV1 {
    ProjectErrorV1 {
        code: ProjectErrorCodeV1::ProjectInvalid,
        message: "The project contains invalid or inconsistent data.".to_owned(),
        issues: Some(issues.into_iter().take(128).collect()),
    }
}

fn new_id() -> Id {
    use std::sync::atomic::{AtomicU64, Ordering};
    static NEXT_ID: AtomicU64 = AtomicU64::new(1);
    let time = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_nanos();
    let sequence = NEXT_ID.fetch_add(1, Ordering::Relaxed) as u128;
    let entropy = time ^ (sequence << 64) ^ u128::from(std::process::id());
    let mut hex = format!("{entropy:032x}").into_bytes();
    hex[12] = b'4';
    hex[16] = b"89ab"[usize::from(hex[16] & 3)];
    let raw = String::from_utf8(hex).unwrap_or_default();
    format!(
        "{}-{}-{}-{}-{}",
        &raw[0..8],
        &raw[8..12],
        &raw[12..16],
        &raw[16..20],
        &raw[20..32]
    )
}
