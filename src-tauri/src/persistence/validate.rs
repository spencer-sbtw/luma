use super::*;
use std::collections::{HashMap, HashSet};

const MAX_ASSETS: usize = 32;
const MAX_PAGES: usize = 512;
const MAX_TYPES: usize = 512;
const MAX_MODES: usize = 512;
const MAX_DEVICES: usize = 512;
const MAX_PLACEMENTS: usize = 768;
const MAX_ASSOCIATIONS: usize = 8192;

pub fn validate_project(
    project: &ProjectV1,
    assets: &HashMap<Id, Vec<u8>>,
    known_page_counts: Option<&HashMap<Id, u16>>,
) -> Result<(), Vec<ProjectIssue>> {
    let mut issues = Vec::new();
    let mut ids = HashSet::new();

    if project.schema_version != 1 {
        push_issue(
            &mut issues,
            "schemaVersion",
            "unsupported_version",
            "Only project schema version 1 is supported.",
        );
    }
    add_uuid(&project.id, "id", &mut ids, &mut issues);
    check_name(&project.name, "name", &mut issues);
    check_limit(
        &project.pdf_assets.len(),
        MAX_ASSETS,
        "pdfAssets",
        &mut issues,
    );
    check_limit(&project.pages.len(), MAX_PAGES, "pages", &mut issues);
    check_limit(
        &project.fixture_types.len(),
        MAX_TYPES,
        "fixtureTypes",
        &mut issues,
    );
    check_limit(
        &project.fixtures.len(),
        crate::MAX_FIXTURES,
        "fixtures",
        &mut issues,
    );
    check_limit(&project.devices.len(), MAX_DEVICES, "devices", &mut issues);
    check_limit(
        &project.placements.len(),
        MAX_PLACEMENTS,
        "placements",
        &mut issues,
    );
    check_limit(
        &project.associations.len(),
        MAX_ASSOCIATIONS,
        "associations",
        &mut issues,
    );

    let mut asset_ids = HashSet::new();
    let mut pdf_pages = HashMap::new();
    for (index, asset) in project.pdf_assets.iter().enumerate() {
        let path = format!("pdfAssets/{index}");
        add_uuid(&asset.id, format!("{path}/id"), &mut ids, &mut issues);
        if !asset_ids.insert(asset.id.as_str()) {
            push_issue(
                &mut issues,
                format!("{path}/id"),
                "duplicate_id",
                "PDF asset IDs must be unique.",
            );
        }
        if !safe_basename(&asset.file_name) {
            push_issue(
                &mut issues,
                format!("{path}/fileName"),
                "invalid_file_name",
                "Expected a safe display-only basename.",
            );
        }
        if asset.byte_length == 0 || asset.byte_length > 256 * 1024 * 1024 {
            push_issue(
                &mut issues,
                format!("{path}/byteLength"),
                "out_of_range",
                "PDF assets must be 1..256 MiB.",
            );
        }
        match assets.get(&asset.id) {
            None => push_issue(
                &mut issues,
                path.clone(),
                "asset_missing",
                "The referenced PDF bytes are unavailable.",
            ),
            Some(bytes) => {
                if bytes.len() as u64 != asset.byte_length {
                    push_issue(
                        &mut issues,
                        format!("{path}/byteLength"),
                        "asset_size_mismatch",
                        "The declared PDF length does not match the stored bytes.",
                    );
                }
                let page_count = known_page_counts
                    .and_then(|counts| counts.get(&asset.id).copied())
                    .or_else(|| super::bundle::pdf_page_count(bytes).ok());
                if let Some(count) = page_count {
                    pdf_pages.insert(asset.id.as_str(), count);
                } else {
                    push_issue(
                        &mut issues,
                        path,
                        "invalid_pdf",
                        "The referenced asset is not a supported PDF.",
                    );
                }
            }
        }
    }
    let mut page_ids = HashSet::new();
    let mut page_map = HashMap::new();
    for (index, page) in project.pages.iter().enumerate() {
        let path = format!("pages/{index}");
        add_uuid(&page.id, format!("{path}/id"), &mut ids, &mut issues);
        if !page_ids.insert(page.id.as_str()) {
            push_issue(
                &mut issues,
                format!("{path}/id"),
                "duplicate_id",
                "Page IDs must be unique.",
            );
        }
        let Some(count) = pdf_pages.get(page.asset_id.as_str()).copied() else {
            if !asset_ids.contains(page.asset_id.as_str()) {
                push_issue(
                    &mut issues,
                    format!("{path}/assetId"),
                    "unknown_asset",
                    "The page references an unknown PDF asset.",
                );
            }
            continue;
        };
        if page.page_index >= count {
            push_issue(
                &mut issues,
                format!("{path}/pageIndex"),
                "out_of_range",
                "The page index does not exist in its PDF.",
            );
        }
        page_map.insert(page.id.as_str(), page);
    }

    let mut type_ids = HashSet::new();
    let mut modes_by_type: HashMap<&str, HashSet<&str>> = HashMap::new();
    let mut mode_count = 0usize;
    for (ti, fixture_type) in project.fixture_types.iter().enumerate() {
        let path = format!("fixtureTypes/{ti}");
        check_bounded_nonblank(&fixture_type.id, 512, &format!("{path}/id"), &mut issues);
        check_name(&fixture_type.name, &format!("{path}/name"), &mut issues);
        if !type_ids.insert(fixture_type.id.as_str()) {
            push_issue(
                &mut issues,
                format!("{path}/id"),
                "duplicate_type_id",
                "Fixture type IDs must be unique.",
            );
        }
        let mut type_modes = HashSet::new();
        for (mi, mode) in fixture_type.modes.iter().enumerate() {
            mode_count += 1;
            let mode_path = format!("{path}/modes/{mi}");
            check_bounded_nonblank(&mode.id, 512, &format!("{mode_path}/id"), &mut issues);
            check_name(&mode.name, &format!("{mode_path}/name"), &mut issues);
            if !type_modes.insert(mode.id.as_str()) {
                push_issue(
                    &mut issues,
                    format!("{mode_path}/id"),
                    "duplicate_mode_id",
                    "Fixture mode IDs must be unique within each type.",
                );
            }
            if !(1..=512).contains(&mode.footprint) {
                push_issue(
                    &mut issues,
                    format!("{mode_path}/footprint"),
                    "out_of_range",
                    "Mode footprint must be 1..512.",
                );
            }
            check_limit(
                &mode.pixels.len(),
                512,
                &format!("{mode_path}/pixels"),
                &mut issues,
            );
            for (pixel_index, pixel) in mode.pixels.iter().enumerate() {
                for (attribute, slot) in pixel {
                    if matches!(
                        attribute,
                        FixtureAttributeV1::Pan
                            | FixtureAttributeV1::Tilt
                            | FixtureAttributeV1::PanFine
                            | FixtureAttributeV1::TiltFine
                    ) || *slot == 0
                        || *slot > mode.footprint
                    {
                        push_issue(
                            &mut issues,
                            format!("{mode_path}/pixels/{pixel_index}/{attribute:?}").to_lowercase(),
                            "invalid_pixel_channel",
                            "Pixel channels must be colour or intensity slots within the mode footprint.",
                        );
                    }
                }
            }
            for (attribute, slot) in &mode.channels {
                if *slot == 0 || *slot > mode.footprint {
                    push_issue(
                        &mut issues,
                        format!("{mode_path}/channels/{attribute:?}").to_lowercase(),
                        "out_of_range",
                        "Channel slot must be within the mode footprint.",
                    );
                }
            }
        }
        modes_by_type.insert(fixture_type.id.as_str(), type_modes);
    }
    check_limit(&mode_count, MAX_MODES, "fixtureTypes", &mut issues);

    let fixtures: HashMap<&str, &FixtureV1> = project
        .fixtures
        .iter()
        .map(|fixture| (fixture.id.as_str(), fixture))
        .collect();
    let mut breaks: HashMap<&str, (&FixtureV1, &PatchBreakV1)> = HashMap::new();
    let mut occupied: Vec<(&ProtocolAddressV1, u16, u16, String)> = Vec::new();
    for (fi, fixture) in project.fixtures.iter().enumerate() {
        let path = format!("fixtures/{fi}");
        add_uuid(&fixture.id, format!("{path}/id"), &mut ids, &mut issues);
        check_name(&fixture.name, &format!("{path}/name"), &mut issues);
        validate_grid_position(fixture.grid_position.as_ref(), &path, &mut issues);
        if fixture
            .marker_size
            .is_some_and(|size| !(4..=48).contains(&size))
        {
            push_issue(
                &mut issues,
                format!("{path}/markerSize"),
                "out_of_range",
                "Marker size must be 4..48 CSS pixels.",
            );
        }
        if fixture
            .rotation_deg
            .is_some_and(|rotation| !(0.0..360.0).contains(&rotation))
        {
            push_issue(
                &mut issues,
                format!("{path}/rotationDeg"),
                "out_of_range",
                "Fixture rotation must be at least 0 and less than 360 degrees.",
            );
        }
        if let Some(source) = &fixture.source {
            check_bounded_nonblank(source, 512, &format!("{path}/source"), &mut issues);
        }
        check_bounded_nonblank(
            &fixture.type_id,
            512,
            &format!("{path}/typeId"),
            &mut issues,
        );
        check_bounded_nonblank(
            &fixture.mode_id,
            512,
            &format!("{path}/modeId"),
            &mut issues,
        );
        if !modes_by_type
            .get(fixture.type_id.as_str())
            .is_some_and(|modes| modes.contains(fixture.mode_id.as_str()))
        {
            push_issue(
                &mut issues,
                format!("{path}/modeId"),
                "unknown_mode",
                "Fixture type and mode reference must exist.",
            );
        }
        check_limit(
            &fixture.patch_breaks.len(),
            32,
            &format!("{path}/patchBreaks"),
            &mut issues,
        );
        let mut local_ids = HashSet::new();
        let mut break_numbers = HashSet::new();
        for (bi, item) in fixture.patch_breaks.iter().enumerate() {
            let break_path = format!("{path}/patchBreaks/{bi}");
            add_uuid(&item.id, format!("{break_path}/id"), &mut ids, &mut issues);
            if !local_ids.insert(item.id.as_str()) || !break_numbers.insert(item.break_number) {
                push_issue(
                    &mut issues,
                    break_path.clone(),
                    "duplicate_break",
                    "Patch break IDs and numbers must be unique within a fixture.",
                );
            }
            if item.break_number == 0 {
                push_issue(
                    &mut issues,
                    format!("{break_path}/breakNumber"),
                    "out_of_range",
                    "Break number must be at least one.",
                );
            }
            if item.address == 0
                || item.address > 512
                || item.footprint == 0
                || item.footprint > 512
                || u32::from(item.address) + u32::from(item.footprint) - 1 > 512
            {
                push_issue(
                    &mut issues,
                    break_path.clone(),
                    "invalid_patch_range",
                    "Patch address and footprint must fit DMX slots 1..512.",
                );
            }
            validate_address(
                &item.protocol_address,
                &format!("{break_path}/protocolAddress"),
                &mut issues,
            );
            breaks.insert(item.id.as_str(), (fixture, item));
            occupied.push((
                &item.protocol_address,
                item.address,
                item.address
                    .saturating_add(item.footprint)
                    .saturating_sub(1),
                break_path,
            ));
        }
    }
    for current in 0..occupied.len() {
        for previous in 0..current {
            let (a, a_start, a_end, _) = &occupied[previous];
            let (b, b_start, b_end, path) = &occupied[current];
            if a == b && a_start <= b_end && b_start <= a_end {
                push_issue(
                    &mut issues,
                    path.clone(),
                    "patch_overlap",
                    "Patch ranges overlap on the same protocol address.",
                );
            }
        }
    }

    let devices: HashMap<&str, &DeviceV1> = project
        .devices
        .iter()
        .map(|device| (device.id.as_str(), device))
        .collect();
    let mut ports: HashMap<(&str, u16), &DevicePortV1> = HashMap::new();
    for (di, device) in project.devices.iter().enumerate() {
        let path = format!("devices/{di}");
        add_uuid(&device.id, format!("{path}/id"), &mut ids, &mut issues);
        check_name(&device.name, &format!("{path}/name"), &mut issues);
        validate_grid_position(device.grid_position.as_ref(), &path, &mut issues);
        if device
            .marker_size
            .is_some_and(|size| !(4..=48).contains(&size))
        {
            push_issue(
                &mut issues,
                format!("{path}/markerSize"),
                "out_of_range",
                "Marker size must be 4..48 CSS pixels.",
            );
        }
        if device.offline_ip.is_some_and(|ip| {
            let first = ip.octets()[0];
            first == 0 || first == 127 || first >= 224
        }) {
            push_issue(
                &mut issues,
                format!("{path}/offlineIp"),
                "invalid_ip",
                "Offline node IP must be unicast IPv4.",
            );
        }
        for (field, value) in [("vendor", &device.vendor), ("model", &device.model)] {
            if value.as_ref().is_some_and(|text| !bounded_text(text, 1024)) {
                push_issue(
                    &mut issues,
                    format!("{path}/{field}"),
                    "text_too_long",
                    "Optional text must be at most 1024 Unicode code points.",
                );
            }
        }
        check_limit(
            &device.ports.len(),
            64,
            &format!("{path}/ports"),
            &mut issues,
        );
        for (pi, port) in device.ports.iter().enumerate() {
            let port_path = format!("{path}/ports/{pi}");
            if port.number == 0 {
                push_issue(
                    &mut issues,
                    format!("{port_path}/number"),
                    "out_of_range",
                    "Physical port number must be 1..65535.",
                );
            }
            if ports
                .insert((device.id.as_str(), port.number), port)
                .is_some()
            {
                push_issue(
                    &mut issues,
                    format!("{port_path}/number"),
                    "duplicate_port",
                    "Physical port numbers must be unique per device.",
                );
            }
            match port.direction.as_str() {
                "input" | "unknown" if port.binding.is_some() => {
                    push_issue(
                        &mut issues,
                        format!("{port_path}/binding"),
                        "invalid_binding",
                        "Input and unknown ports cannot have bindings.",
                    );
                }
                "input" | "output" | "unknown" => {}
                _ => push_issue(
                    &mut issues,
                    format!("{port_path}/direction"),
                    "invalid_direction",
                    "Port direction must be input, output or unknown.",
                ),
            }
            if let Some(binding) = &port.binding {
                validate_address(binding, &format!("{port_path}/binding"), &mut issues);
            }
        }
    }

    let mut placed_targets = HashSet::new();
    for (index, placement) in project.placements.iter().enumerate() {
        let path = format!("placements/{index}");
        if !page_map.contains_key(placement.page_id.as_str()) {
            push_issue(
                &mut issues,
                format!("{path}/pageId"),
                "unknown_page",
                "Placement references an unknown page.",
            );
        }
        let kind_ok = match placement.target.kind.as_str() {
            "fixture" => fixtures.contains_key(placement.target.id.as_str()),
            "device" => devices.contains_key(placement.target.id.as_str()),
            _ => false,
        };
        if !kind_ok {
            push_issue(
                &mut issues,
                format!("{path}/target"),
                "unknown_target",
                "Placement target must reference an existing fixture or device.",
            );
        }
        if !placed_targets.insert((placement.target.kind.as_str(), placement.target.id.as_str())) {
            push_issue(
                &mut issues,
                format!("{path}/target"),
                "duplicate_placement",
                "An entity may have at most one placement.",
            );
        }
        if !placement.x.is_finite() || !(0.0..=1.0).contains(&placement.x) {
            push_issue(
                &mut issues,
                format!("{path}/x"),
                "out_of_range",
                "Placement x must be finite and in [0, 1].",
            );
        }
        if !placement.y.is_finite() || !(0.0..=1.0).contains(&placement.y) {
            push_issue(
                &mut issues,
                format!("{path}/y"),
                "out_of_range",
                "Placement y must be finite and in [0, 1].",
            );
        }
        if !placement.rotation_deg.is_finite() || !(0.0..360.0).contains(&placement.rotation_deg) {
            push_issue(
                &mut issues,
                format!("{path}/rotationDeg"),
                "out_of_range",
                "Rotation must be finite and in [0, 360).",
            );
        }
    }

    let mut association_keys = HashSet::new();
    for (index, association) in project.associations.iter().enumerate() {
        let path = format!("associations/{index}");
        add_uuid(&association.id, format!("{path}/id"), &mut ids, &mut issues);
        if association.kind != "logical" {
            push_issue(
                &mut issues,
                format!("{path}/kind"),
                "invalid_kind",
                "Association kind must be logical.",
            );
        }
        if association
            .note
            .as_ref()
            .is_some_and(|note| !bounded_text(note, 1024))
        {
            push_issue(
                &mut issues,
                format!("{path}/note"),
                "text_too_long",
                "Optional text must be at most 1024 Unicode code points.",
            );
        }
        let key = (
            &association.fixture_id,
            &association.break_id,
            &association.device_id,
            association.port_number,
        );
        if !association_keys.insert(key) {
            push_issue(
                &mut issues,
                path.clone(),
                "duplicate_association",
                "Repeated logical associations are not allowed.",
            );
        }
        let valid = match (
            fixtures.get(association.fixture_id.as_str()),
            breaks.get(association.break_id.as_str()),
            ports.get(&(association.device_id.as_str(), association.port_number)),
        ) {
            (Some(fixture), Some((break_fixture, patch)), Some(port)) => {
                fixture.id == break_fixture.id
                    && port.direction == "output"
                    && port.binding.as_ref() == Some(&patch.protocol_address)
            }
            _ => false,
        };
        if !valid {
            push_issue(
                &mut issues,
                path,
                "invalid_association",
                "Association must match a fixture break and an explicitly bound output port.",
            );
        }
    }
    if issues.is_empty() {
        Ok(())
    } else {
        Err(issues)
    }
}

fn add_uuid(
    id: &str,
    path: impl Into<String>,
    ids: &mut HashSet<String>,
    issues: &mut Vec<ProjectIssue>,
) {
    let path = path.into();
    if !valid_uuid(id) {
        push_issue(issues, path, "invalid_id", "Expected a lowercase UUIDv4.");
    } else if !ids.insert(id.to_owned()) {
        push_issue(
            issues,
            path,
            "duplicate_id",
            "UUID IDs must be unique project-wide.",
        );
    }
}

pub(super) fn valid_uuid_for_archive(value: &str) -> bool {
    valid_uuid(value)
}

fn valid_uuid(value: &str) -> bool {
    let bytes = value.as_bytes();
    bytes.len() == 36
        && [8, 13, 18, 23].iter().all(|index| bytes[*index] == b'-')
        && bytes.iter().enumerate().all(|(index, byte)| {
            [8, 13, 18, 23].contains(&index)
                || byte.is_ascii_digit()
                || (b'a'..=b'f').contains(byte)
        })
        && bytes[14] == b'4'
        && matches!(bytes[19], b'8' | b'9' | b'a' | b'b')
}

fn validate_grid_position(
    position: Option<&GridPositionV1>,
    path: &str,
    issues: &mut Vec<ProjectIssue>,
) {
    if position.is_some_and(|p| !(0.0..=100.0).contains(&p.x) || !(0.0..=100.0).contains(&p.y)) {
        push_issue(
            issues,
            format!("{path}/gridPosition"),
            "invalid_position",
            "Grid position must be within 0 to 100 percent.",
        );
    }
}

fn check_name(value: &str, path: &str, issues: &mut Vec<ProjectIssue>) {
    if value.trim().is_empty() {
        push_issue(issues, path, "empty_name", "Names must not be blank.");
    }
    if !bounded_text(value, 64) {
        push_issue(
            issues,
            path,
            "text_too_long",
            "Names must be at most 64 Unicode code points.",
        );
    }
}

fn check_bounded_nonblank(value: &str, max: usize, path: &str, issues: &mut Vec<ProjectIssue>) {
    if value.trim().is_empty() {
        push_issue(issues, path, "empty_id", "IDs must not be blank.");
    }
    if !bounded_text(value, max) {
        push_issue(issues, path, "text_too_long", "ID exceeds its text limit.");
    }
}

fn bounded_text(value: &str, max: usize) -> bool {
    value.chars().count() <= max
}

fn safe_basename(value: &str) -> bool {
    !value.is_empty()
        && value.chars().count() <= 1024
        && value != "."
        && value != ".."
        && !value
            .chars()
            .any(|c| c == '/' || c == '\\' || c.is_control())
}

fn validate_address(address: &ProtocolAddressV1, path: &str, issues: &mut Vec<ProjectIssue>) {
    match address {
        ProtocolAddressV1::Sacn { universe } if !(1..=63999).contains(universe) => {
            push_issue(
                issues,
                path,
                "out_of_range",
                "sACN universe must be 1..63999.",
            );
        }
        ProtocolAddressV1::Artnet { port_address } if *port_address > 32767 => {
            push_issue(
                issues,
                path,
                "out_of_range",
                "Art-Net Port-Address must be 0..32767.",
            );
        }
        _ => {}
    }
}

fn check_limit(value: &usize, max: usize, path: &str, issues: &mut Vec<ProjectIssue>) {
    if *value > max {
        push_issue(
            issues,
            path,
            "limit_exceeded",
            "Collection exceeds the v1 project limit.",
        );
    }
}

fn push_issue(issues: &mut Vec<ProjectIssue>, path: impl Into<String>, code: &str, message: &str) {
    if issues.len() < 256 {
        issues.push(ProjectIssue {
            path: path.into(),
            code: code.to_owned(),
            message: message.to_owned(),
        });
    }
}
