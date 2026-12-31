//! Single-break preview. GDTF tables 49, 56–60 and Annex A:
//! https://gdtf-share.com/help/developers/gdtf_1_2/file-format-definition/index.html
//! https://gdtf-share.com/help/developers/gdtf_1_2/annex/index.html

use super::{Profile, Show};
use roxmltree::{Document, Node};
use std::collections::BTreeSet;

const INVALID: &str = "Invalid or incomplete GDTF description.";
const LIMIT: &str = "GDTF exceeds profile preview limits.";

fn single<'a, 'input>(parent: Node<'a, 'input>, tag: &str) -> Option<Node<'a, 'input>> {
    let mut matches = parent.children().filter(|child| child.has_tag_name(tag));
    let first = matches.next()?;
    matches.next().is_none().then_some(first)
}

fn name<'a>(node: Node<'a, '_>) -> Result<&'a str, &'static str> {
    node.attribute("Name")
        .filter(|value| !value.trim().is_empty() && value.len() <= 512)
        .ok_or(INVALID)
}

// Split and mode-dependent functions cannot be represented as one linear level.
fn attribute(channel: Node<'_, '_>) -> Option<&'static str> {
    let logical = single(channel, "LogicalChannel")?;
    let attr = logical.attribute("Attribute")?;
    let mut functions = logical
        .children()
        .filter(|n| n.has_tag_name("ChannelFunction"));
    if let Some(function) = functions.next() {
        if functions.next().is_some()
            || function.has_attribute("ModeMaster")
            || function.attribute("Attribute") != Some(attr)
            || !matches!(
                function.attribute("DMXFrom"),
                None | Some("0/1" | "0/2" | "0/3" | "0/4")
            )
        {
            return None;
        }
    }
    match attr {
        "Dimmer" => Some("intensity"),
        "Pan" => Some("pan"),
        "Tilt" => Some("tilt"),
        "ColorAdd_R" => Some("red"),
        "ColorAdd_G" => Some("green"),
        "ColorAdd_B" => Some("blue"),
        "ColorAdd_W" => Some("white"),
        "ColorAdd_RY" => Some("amber"),
        _ => None,
    }
}

fn read_mode(mode: Node<'_, '_>) -> Result<(Profile, bool), &'static str> {
    let mut profile = Profile::default();
    let mut occupied = [false; 513];
    let mut partial = mode.descendants().any(|node| node.has_tag_name("Relation"));
    let channels = single(mode, "DMXChannels").ok_or(INVALID)?;
    for channel in channels.children().filter(Node::is_element) {
        if !channel.has_tag_name("DMXChannel") {
            return Err(INVALID);
        }
        if channel.attribute("DMXBreak").unwrap_or("1") != "1" {
            return Err("Only a single DMX break is supported.");
        }
        let offsets = channel.attribute("Offset").unwrap_or("None");
        if offsets == "None" {
            partial = true;
            continue;
        }
        // Physical slot order may differ from significance order. The first
        // offset is the coarse byte. Reserve all bytes, including unknowns.
        let key = attribute(channel);
        let mut coarse = 0;
        let mut fine = None;
        for (i, raw) in offsets.split(',').enumerate() {
            let raw = raw.trim();
            let slot = raw.parse::<u16>().map_err(|_| INVALID)?;
            if i >= 4
                || raw.starts_with('+')
                || !(1..=512).contains(&slot)
                || occupied[slot as usize]
            {
                return Err("Invalid or overlapping physical offsets.");
            }
            occupied[slot as usize] = true;
            profile.footprint = profile.footprint.max(slot);
            if i == 0 {
                coarse = slot;
            } else if i == 1 && matches!(key, Some("pan" | "tilt")) {
                fine = Some(slot);
            } else {
                partial = true;
            }
        }
        if let Some(key) = key {
            if profile.channels.insert(key.into(), coarse).is_some() {
                return Err("Several channels control the same visual attribute.");
            }
            if let Some(fine) = fine {
                profile.channels.insert(format!("{key}Fine"), fine);
            }
        } else {
            partial = true;
        }
    }
    if profile.channels.is_empty() {
        return Err("No directly mapped dimmer, additive colour, pan or tilt channels.");
    }
    Ok((profile, partial))
}

pub(super) fn parse(doc: &Document<'_>, key: &str, out: &mut Show) -> Result<(), &'static str> {
    let root = doc.root_element();
    if !root.has_tag_name("GDTF")
        || !matches!(root.attribute("DataVersion"), Some("1.1" | "1.2"))
        || doc
            .descendants()
            .any(|n| n.tag_name().namespace().is_some())
    {
        return Err("Expected GDTF 1.1 or 1.2.");
    }
    let fixture = single(root, "FixtureType").ok_or(INVALID)?;
    let label = name(fixture)?;
    let key = if key.is_empty() { label } else { key };
    if key.len() > 512 {
        return Err(LIMIT);
    }
    let modes = single(fixture, "DMXModes").ok_or(INVALID)?;
    // A geometry reference can duplicate channels and remap their offsets.
    // Never infer a footprint until that expansion is implemented.
    if fixture
        .descendants()
        .any(|n| n.has_tag_name("GeometryReference"))
    {
        return Err("GDTF geometry references require offset expansion.");
    }
    let mut seen = BTreeSet::new();
    let mut profiles = Vec::new();
    let mut warnings = Vec::new();
    for mode in modes.children().filter(|n| n.has_tag_name("DMXMode")) {
        let id = name(mode)?;
        if !seen.insert(id) {
            return Err("Duplicate GDTF mode name.");
        }
        if seen.len() > 512 {
            return Err(LIMIT);
        }
        match read_mode(mode) {
            Ok((mut profile, partial)) => {
                profile.key = key.into();
                profile.name = label.into();
                profile.mode = id.into();
                profiles.push(profile);
                if partial {
                    warnings.push(format!("{label:.120} / {id:.120} uses only directly mapped attributes. The full physical footprint is reserved."));
                }
            }
            Err(reason) => warnings.push(format!("Skipped {label:.120} / {id:.120}. {reason}")),
        }
    }
    if seen.is_empty() {
        return Err(INVALID);
    }
    if out.profiles.len() + profiles.len() > 512 || out.warnings.len() + warnings.len() > 512 {
        return Err(LIMIT);
    }
    out.profiles.extend(profiles);
    out.warnings.extend(warnings);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn description(version: &str, modes: &str) -> String {
        format!(
            r#"<GDTF DataVersion="{version}"><FixtureType Name="Wash"><DMXModes>{modes}</DMXModes></FixtureType></GDTF>"#
        )
    }

    fn mode(name: &str, channels: &str) -> String {
        format!(r#"<DMXMode Name="{name}"><DMXChannels>{channels}</DMXChannels></DMXMode>"#)
    }

    fn channel(offset: &str, attr: &str) -> String {
        format!(
            r#"<DMXChannel Offset="{offset}"><LogicalChannel Attribute="{attr}"><ChannelFunction Attribute="{attr}"/></LogicalChannel></DMXChannel>"#
        )
    }

    #[test]
    fn maps_known_emitters_and_preserves_sparse_unknown_offsets() {
        let mut channels =
            channel("8,2", "Dimmer") + &channel("512,1", "Pan") + &channel("10,11", "Tilt");
        for (i, suffix) in ["R", "G", "B", "W", "RY"].iter().enumerate() {
            channels += &channel(&(i + 3).to_string(), &format!("ColorAdd_{suffix}"));
        }
        for (v, key) in [("1.1", ""), ("1.2", "Sub/Wash.gdtf")] {
            let xml = description(v, &mode("Wide", &channels));
            let mut out = Show::default();
            parse(&Document::parse(&xml).unwrap(), key, &mut out).unwrap();
            let p = &out.profiles[0];
            assert_eq!(p.key, if key.is_empty() { "Wash" } else { key });
            assert_eq!(p.mode, "Wide");
            assert_eq!(p.footprint, 512);
            assert_eq!(p.channels["intensity"], 8);
            assert_eq!(p.channels["pan"], 512);
            assert_eq!(p.channels["panFine"], 1);
            assert_eq!(p.channels["tilt"], 10);
            assert_eq!(p.channels["tiltFine"], 11);
            for (i, name) in ["red", "green", "blue", "white", "amber"]
                .iter()
                .enumerate()
            {
                assert_eq!(p.channels[*name], i as u16 + 3);
            }
            assert_eq!(out.warnings.len(), 1);
        }
    }

    #[test]
    fn skips_unsafe_modes_without_losing_valid_siblings() {
        let dim = channel("1", "Dimmer");
        let mut modes = mode("Valid", &dim);
        for (i, bad) in [
            channel("0", "Dimmer"),
            channel("513", "Dimmer"),
            channel("None", "Dimmer"),
            channel("1", "Shutter1"),
            channel("1,1", "Dimmer"),
            channel("1,", "Dimmer"),
            dim.replace("Offset=", r#"DMXBreak="Overwrite" Offset="#),
            dim.replace("Offset=", r#"DMXBreak="2" Offset="#),
            dim.replace("<ChannelFunction", r#"<ChannelFunction ModeMaster="A""#),
            dim.clone() + &channel("2", "Dimmer"),
            dim.clone() + &channel("1", "ColorAdd_R"),
        ]
        .iter()
        .enumerate()
        {
            modes += &mode(&format!("Bad{i}"), bad);
        }
        let xml = description("1.2", &modes);
        let mut out = Show::default();
        parse(&Document::parse(&xml).unwrap(), "", &mut out).unwrap();
        assert_eq!(out.profiles.len(), 1);
        assert_eq!(out.profiles[0].mode, "Valid");
        assert_eq!(out.warnings.len(), 11);
    }

    #[test]
    fn rejects_ambiguous_profiles_atomically() {
        let valid = mode("Basic", &channel("1", "Dimmer"));
        for xml in [
            description("2.0", &valid),
            description("1.2", &valid.repeat(2)),
            description("1.2", &valid).replace(
                "<DMXModes>",
                "<Geometries><GeometryReference/></Geometries><DMXModes>",
            ),
        ] {
            let mut out = Show::default();
            assert!(parse(&Document::parse(&xml).unwrap(), "", &mut out).is_err());
            assert!(out.profiles.is_empty());
        }
    }
}
