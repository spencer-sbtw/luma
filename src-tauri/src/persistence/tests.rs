use super::*;
use std::{
    collections::HashMap,
    fs,
    io::{Cursor, Write},
    path::PathBuf,
    time::{SystemTime, UNIX_EPOCH},
};
use zip::{write::SimpleFileOptions, CompressionMethod, ZipWriter};

fn id(number: u32) -> String {
    format!("00000000-0000-4000-8000-{number:012x}")
}

fn empty_project() -> ProjectV1 {
    ProjectV1 {
        schema_version: 1,
        id: id(1),
        name: "Venue".into(),
        pdf_assets: vec![],
        pages: vec![],
        fixture_types: vec![],
        fixtures: vec![],
        devices: vec![],
        placements: vec![],
        associations: vec![],
    }
}

#[test]
fn restores_latest_local_project_but_ignores_export_and_bad_preferences() {
    let dir = temp_dir("recent");
    let record = dir.join("recent.json");
    let primary = dir.join("Main.luma");
    let copied = dir.join("Export.luma");
    let store = ProjectStore::with_recent_file(record.clone());
    assert!(store.restore_recent().unwrap().is_none());
    let mut project = empty_project();
    project.name = "Restorable venue".into();
    store.save_to(&primary, &project, true).unwrap();
    let mut exported = project.clone();
    exported.name = "Export only".into();
    store.save_to(&copied, &exported, false).unwrap();
    assert_eq!(
        ProjectStore::with_recent_file(record.clone())
            .restore_recent()
            .unwrap(),
        Some((project, "Main.luma".into()))
    );
    let reopened = ProjectStore::with_recent_file(record.clone());
    reopened.open(&copied).unwrap();
    assert_eq!(
        ProjectStore::with_recent_file(record.clone())
            .restore_recent()
            .unwrap(),
        Some((exported, "Export.luma".into()))
    );
    fs::remove_file(&copied).unwrap();
    let missing = ProjectStore::with_recent_file(record.clone());
    assert!(missing.restore_recent().is_err());
    assert!(missing.current_path().unwrap().is_none());
    fs::write(&record, br#""relative.luma""#).unwrap();
    assert!(missing.restore_recent().is_err());
    fs::remove_file(primary).unwrap();
    fs::remove_file(record).unwrap();
    fs::remove_dir(dir).unwrap();
}

#[test]
fn new_show_forgets_the_save_path_but_keeps_the_original_archive() {
    let dir = temp_dir("new-show");
    let record = dir.join("recent.json");
    let primary = dir.join("Old.luma");
    let fresh = dir.join("New.luma");
    let store = ProjectStore::with_recent_file(record.clone());
    let project = empty_project();
    store.save_to(&primary, &project, true).unwrap();
    let before = fs::read(&primary).unwrap();
    let (asset, _) = store.import_pdf("test.pdf".into(), one_page_pdf()).unwrap();
    assert!(store.read_pdf(&asset.id).is_ok());
    store.new_show(false).unwrap();
    assert!(store.read_pdf(&asset.id).is_err());
    assert!(store.current_path().unwrap().is_none());
    assert!(ProjectStore::with_recent_file(record.clone())
        .restore_recent()
        .unwrap()
        .is_none());
    let mut next = empty_project();
    next.id = id(2);
    next.name = "Untitled show".into();
    store.save_to(&fresh, &next, true).unwrap();
    assert_eq!(fs::read(&primary).unwrap(), before);
    assert_eq!(store.open(&fresh).unwrap(), next);
    assert_eq!(store.open(&primary).unwrap(), project);
    for path in [primary, fresh, record] {
        fs::remove_file(path).unwrap();
    }
    fs::remove_dir(dir).unwrap();
}

#[test]
fn large_fixture_projects_round_trip_without_truncation() {
    let mut project = empty_project();
    project.fixture_types.push(FixtureTypeV1 {
        id: "test".into(),
        name: "Test fixture".into(),
        modes: vec![FixtureModeV1 {
            id: "test".into(),
            name: "Dimmer".into(),
            footprint: 1,
            channels: HashMap::new(),
            pixels: vec![],
        }],
    });
    for index in 0..crate::MAX_FIXTURES {
        project.fixtures.push(FixtureV1 {
            id: id(index as u32 + 2),
            name: format!("Fixture {}", index + 1),
            type_id: "test".into(),
            mode_id: "test".into(),
            patch_breaks: vec![],
            grid_position: None,
            source: None,
            pan_invert: None,
            tilt_invert: None,
            rotation_deg: None,
            hidden_from_plot: None,
            marker_size: None,
        });
    }
    let dir = temp_dir("large-fixture-bundle");
    let path = dir.join("Large.luma");
    let store = ProjectStore::default();
    store.save_to(&path, &project, true).unwrap();
    assert_eq!(
        store.open(&path).unwrap().fixtures.len(),
        crate::MAX_FIXTURES
    );
    project.fixtures.push(FixtureV1 {
        id: id(10240),
        ..project.fixtures[0].clone()
    });
    assert!(store.save_to(&path, &project, true).is_err());
    assert_eq!(
        store.open(&path).unwrap().fixtures.len(),
        crate::MAX_FIXTURES
    );
    fs::remove_file(path).unwrap();
    fs::remove_dir(dir).unwrap();
}

#[test]
fn shared_project_example_matches_the_native_contract() {
    let example: ProjectManifestV1 =
        serde_json::from_str(include_str!("../../../contracts/project-v1.example.json")).unwrap();
    let mut expected = empty_project();
    expected.name = "Offline venue".into();
    assert_eq!(example.version, 1);
    assert_eq!(example.project, expected);
}

fn one_page_pdf() -> Vec<u8> {
    b"%PDF-1.7\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Count 1 /Kids [3 0 R] >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] >> endobj\n%%EOF\n".to_vec()
}

fn temp_dir(label: &str) -> PathBuf {
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let path = std::env::temp_dir().join(format!(
        "luma-project-{label}-{}-{stamp}",
        std::process::id()
    ));
    fs::create_dir_all(&path).unwrap();
    path
}

fn bundle_bytes(manifest: &[u8], extra: Option<(&str, &[u8])>) -> Vec<u8> {
    let cursor = Cursor::new(Vec::new());
    let mut writer = ZipWriter::new(cursor);
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Stored);
    writer.start_file("manifest.json", options).unwrap();
    writer.write_all(manifest).unwrap();
    if let Some((name, contents)) = extra {
        writer.start_file(name, options).unwrap();
        writer.write_all(contents).unwrap();
    }
    writer.finish().unwrap().into_inner()
}

fn manifest(project: &ProjectV1) -> Vec<u8> {
    serde_json::to_vec(&ProjectManifestV1 {
        version: 1,
        project: project.clone(),
    })
    .unwrap()
}

#[test]
fn pdf_asset_and_page_ids_round_trip_in_a_portable_bundle() {
    let dir = temp_dir("roundtrip");
    let path = dir.join("show.luma");
    let bytes = one_page_pdf();
    let source = ProjectStore::default();
    let (asset, pages) = source
        .import_pdf("floor plan.pdf".into(), bytes.clone())
        .unwrap();
    let mut project = empty_project();
    project.pdf_assets.push(asset.clone());
    project.pages = pages.clone();
    source.save_to(&path, &project, true).unwrap();

    let reopened = ProjectStore::default();
    let loaded = reopened.open(&path).unwrap();
    assert_eq!(loaded, project);
    assert_eq!(reopened.read_pdf(&asset.id).unwrap(), bytes);
    assert!(reopened
        .read_bounded_pdf(&asset.id, bytes.len() - 1)
        .is_err());
    assert_eq!(
        reopened.read_bounded_pdf(&asset.id, bytes.len()).unwrap(),
        bytes
    );
    let archive_file = fs::File::open(&path).unwrap();
    let mut archive = zip::ZipArchive::new(archive_file).unwrap();
    let names: Vec<_> = (0..archive.len())
        .map(|index| archive.by_index(index).unwrap().name().to_owned())
        .collect();
    assert!(names.contains(&"manifest.json".to_owned()));
    assert!(names.contains(&format!("assets/{}.pdf", asset.id)));
    assert!(!names
        .iter()
        .any(|name| name.contains(':') || name.starts_with('/') || name.starts_with("..")));
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn failed_open_and_invalid_save_preserve_existing_state_and_file() {
    let dir = temp_dir("failure");
    let good = dir.join("good.luma");
    let bad = dir.join("bad.luma");
    let store = ProjectStore::default();
    let (asset, pages) = store.import_pdf("plan.pdf".into(), one_page_pdf()).unwrap();
    let mut project = empty_project();
    project.pdf_assets.push(asset.clone());
    project.pages = pages;
    store.save_to(&good, &project, true).unwrap();
    let known_good = fs::read(&good).unwrap();

    let mut corrupt = known_good.clone();
    let text_offset = corrupt
        .windows(5)
        .position(|part| part == b"Venue")
        .unwrap();
    corrupt[text_offset] ^= 0x01;
    fs::write(&bad, corrupt).unwrap();
    assert!(store.open(&bad).is_err());
    assert_eq!(store.current_path().unwrap(), Some(good.clone()));
    assert_eq!(store.read_pdf(&asset.id).unwrap(), one_page_pdf());

    let mut invalid = project.clone();
    invalid.id = asset.id.clone();
    assert!(store.save_to(&good, &invalid, true).is_err());
    assert_eq!(fs::read(&good).unwrap(), known_good);
    assert_eq!(store.current_path().unwrap(), Some(good));
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn rejects_unknown_versions_traversal_and_bad_crc_without_extracting() {
    let dir = temp_dir("reject");
    let unknown = dir.join("unknown.luma");
    fs::write(
        &unknown,
        bundle_bytes(br#"{"version":2,"project":{}}"#, None),
    )
    .unwrap();
    let error = ProjectStore::default().open(&unknown).unwrap_err();
    assert!(matches!(error.code, ProjectErrorCodeV1::UnsupportedVersion));

    let traversal = dir.join("traversal.luma");
    let valid_manifest = manifest(&empty_project());
    fs::write(
        &traversal,
        bundle_bytes(&valid_manifest, Some(("../escape", b"no"))),
    )
    .unwrap();
    let error = ProjectStore::default().open(&traversal).unwrap_err();
    assert!(matches!(error.code, ProjectErrorCodeV1::InvalidArchive));
    assert!(!dir.parent().unwrap().join("escape").exists());

    let bad_crc = dir.join("bad-crc.luma");
    let mut corrupt = bundle_bytes(&valid_manifest, None);
    let text_offset = corrupt
        .windows(5)
        .position(|part| part == b"Venue")
        .unwrap();
    corrupt[text_offset] ^= 1;
    fs::write(&bad_crc, corrupt).unwrap();
    assert!(ProjectStore::default().open(&bad_crc).is_err());
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn rejects_null_optional_values_duplicate_ids_and_unsafe_pdf_names() {
    let bad_optional: serde_json::Value = serde_json::from_slice(
        br#"{"version":1,"project":{"schemaVersion":1,"id":"00000000-0000-4000-8000-000000000001","name":"Venue","pdfAssets":[],"pages":[],"fixtureTypes":[],"fixtures":[],"devices":[{"id":"00000000-0000-4000-8000-000000000002","name":"Node","vendor":null,"ports":[]}],"placements":[],"associations":[]}}"#,
    )
    .unwrap();
    assert!(serde_json::from_value::<ProjectManifestV1>(bad_optional).is_err());

    let store = ProjectStore::default();
    assert!(store
        .import_pdf("../floor.pdf".into(), one_page_pdf())
        .is_err());
    let mut project = empty_project();
    project.pdf_assets.push(PdfAssetV1 {
        id: id(1),
        file_name: "plan.pdf".into(),
        byte_length: one_page_pdf().len() as u64,
    });
    let issues =
        validate_project(&project, &HashMap::from([(id(1), one_page_pdf())]), None).unwrap_err();
    assert!(issues.iter().any(|issue| issue.code == "duplicate_id"));
}

#[test]
fn refuses_to_replace_a_directory_and_keeps_its_contents() {
    let dir = temp_dir("directory");
    let destination = dir.join("project.luma");
    fs::create_dir(&destination).unwrap();
    let marker = destination.join("keep.txt");
    fs::write(&marker, b"keep").unwrap();
    let result = ProjectStore::default().save_to(&destination, &empty_project(), false);
    assert!(result.is_err());
    assert_eq!(fs::read(marker).unwrap(), b"keep");
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn interrupted_replacement_restores_the_previous_project_file() {
    let dir = temp_dir("interrupted");
    let destination = dir.join("project.luma");
    let missing_temp = dir.join("unfinished.tmp");
    fs::write(&destination, b"known-good").unwrap();
    let result = bundle::replace_temp_file(&missing_temp, &destination);
    assert!(matches!(
        result.unwrap_err().code,
        ProjectErrorCodeV1::WriteFailed
    ));
    assert_eq!(fs::read(&destination).unwrap(), b"known-good");
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn imports_compact_page_tree_with_count_before_type_from_disk() {
    let dir = temp_dir("compact");
    let pdf = dir.join("plan &#x7c; 1.pdf");
    let bytes = b"%PDF-1.6\r1 0 obj<</Pages 2 0 R/Type/Catalog>>endobj\r2 0 obj<</Count 1/Kids[3 0 R]/Type/Pages>>endobj\r3 0 obj<</Parent 2 0 R/MediaBox[0 0 720 480]/Type/Page>>endobj\r%%EOF\r";
    fs::write(&pdf, bytes).unwrap();
    let source = ProjectStore::default();
    let (asset, pages) = import_pdf_from_path(&pdf, &source).unwrap();
    assert_eq!(pages.len(), 1);
    let mut project = empty_project();
    project.pdf_assets.push(asset.clone());
    project.pages = pages;
    let path = dir.join("show.luma");
    source.save_to(&path, &project, true).unwrap();
    let reopened = ProjectStore::default();
    assert_eq!(reopened.open(&path).unwrap(), project);
    assert_eq!(reopened.read_pdf(&asset.id).unwrap(), bytes);
    fs::remove_dir_all(dir).unwrap();
}

#[test]
fn grid_patch_profiles_and_offline_ip_round_trip_without_pdf() {
    let mut project = empty_project();
    for name in ["TypeA", "TypeB"] {
        project.fixture_types.push(FixtureTypeV1 {
            id: name.into(),
            name: name.into(),
            modes: vec![FixtureModeV1 {
                id: "Standard".into(),
                name: "Standard".into(),
                footprint: 1,
                channels: [(FixtureAttributeV1::Intensity, 1)].into(),
                pixels: vec![],
            }],
        });
    }
    project.fixtures.push(FixtureV1 {
        id: id(2),
        name: "Key light".into(),
        type_id: "TypeA".into(),
        mode_id: "Standard".into(),
        patch_breaks: vec![PatchBreakV1 {
            id: id(3),
            break_number: 1,
            address: 4,
            footprint: 4,
            protocol_address: ProtocolAddressV1::Sacn { universe: 7 },
        }],
        grid_position: Some(GridPositionV1 { x: 10.25, y: 32.5 }),
        source: Some("fixture-import-key".into()),
        pan_invert: Some(true),
        tilt_invert: Some(false),
        rotation_deg: Some(90.5),
        hidden_from_plot: Some(true),
        marker_size: Some(37),
    });
    project.fixture_types[0].modes[0].footprint = 4;
    project.fixture_types[0].modes[0]
        .channels
        .insert(FixtureAttributeV1::PanFine, 2);
    project.fixture_types[0].modes[0].pixels =
        vec![[(FixtureAttributeV1::Red, 3), (FixtureAttributeV1::Blue, 4)].into()];
    project.devices.push(DeviceV1 {
        id: id(4),
        name: "Rack".into(),
        vendor: None,
        model: None,
        ports: vec![],
        offline_ip: Some("192.0.2.5".parse().unwrap()),
        marker_size: Some(26),
        grid_position: Some(GridPositionV1 { x: 47.0, y: 62.0 }),
    });

    let dir = temp_dir("grid-round-trip");
    let path = dir.join("show.luma");
    let store = ProjectStore::default();
    store.save_to(&path, &project, true).unwrap();
    assert_eq!(ProjectStore::default().open(&path).unwrap(), project);
    let mut invalid = project.clone();
    invalid.fixtures[0].marker_size = Some(3);
    assert!(store.save_to(&path, &invalid, true).is_err());
    invalid = project.clone();
    invalid.devices[0].marker_size = Some(49);
    assert!(store.save_to(&path, &invalid, true).is_err());
    invalid = project.clone();
    invalid.fixtures[0].rotation_deg = Some(360.0);
    assert!(store.save_to(&path, &invalid, true).is_err());
    invalid = project.clone();
    invalid.fixture_types[0].modes[0].pixels[0].insert(FixtureAttributeV1::Pan, 1);
    assert!(store.save_to(&path, &invalid, true).is_err());
    invalid = project.clone();
    invalid.fixture_types[0].modes[0].pixels[0].insert(FixtureAttributeV1::Red, 5);
    assert!(store.save_to(&path, &invalid, true).is_err());
    invalid = project.clone();
    invalid.fixtures[0].grid_position.as_mut().unwrap().x = 101.0;
    assert!(store.save_to(&path, &invalid, true).is_err());
    assert_eq!(ProjectStore::default().open(&path).unwrap(), project);
    fs::remove_file(path).unwrap();
    fs::remove_dir(dir).unwrap();
}
