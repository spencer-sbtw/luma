//! grandMA2 layer and standalone fixture type XML. No external schema lookup.

use super::{Fixture, Profile, Show};
use roxmltree::{Document, Node};

const MA: &str = "http://schemas.malighting.de/grandma2/xml/MA";
const INVALID: &str = "Unsupported grandMA2 XML structure or version.";
const LIMIT: &str = "grandMA2 export exceeds preview limits.";

fn children<'a, 'i>(node: Node<'a, 'i>, tag: &'static str) -> impl Iterator<Item = Node<'a, 'i>> {
    node.children().filter(move |n| n.has_tag_name((MA, tag)))
}

fn only<'a, 'i>(node: Node<'a, 'i>, tag: &'static str) -> Option<Node<'a, 'i>> {
    let mut candidates = children(node, tag);
    let first = candidates.next()?;
    candidates.next().is_none().then_some(first)
}

fn warn(out: &mut Show, message: &'static str) {
    if out.warnings.len() < 512 && !out.warnings.iter().any(|w| w == message) {
        out.warnings.push(message.into());
    }
}

fn field<'a>(node: Node<'a, '_>, name: &str) -> Result<&'a str, &'static str> {
    let value = node.attribute(name).unwrap_or_default().trim();
    if value.len() > 512 {
        return Err(LIMIT);
    }
    Ok(value)
}

fn positive_id(node: Node<'_, '_>, key: &str) -> Option<u32> {
    node.attribute(key)?.parse().ok().filter(|v| *v > 0)
}

fn layer_fixture(node: Node<'_, '_>, out: &mut Show) -> Result<(), &'static str> {
    if out.fixtures.len() >= crate::MAX_FIXTURES {
        return Err(LIMIT);
    }
    let mut fixture = Fixture {
        name: field(node, "name")?.into(),
        ..Fixture::default()
    };
    if let Some(id) = positive_id(node, "fixture_id") {
        fixture.key = format!("ma2:fixture:{id}");
    } else if let Some(id) = positive_id(node, "channel_id") {
        fixture.key = format!("ma2:channel:{id}");
    } else {
        warn(
            out,
            "Fixtures without a usable fixture or channel ID have no stable identity.",
        );
    }
    if let Some(reference) = only(node, "FixtureType") {
        let display = field(reference, "name")?;
        // Some displays start with the show-local type number. Never treat that
        // number as a global identifier or guess where a multi-word mode begins.
        let number = only(reference, "No")
            .and_then(|n| n.text())
            .filter(|s| s.parse::<u32>().is_ok());
        fixture.type_number = number.and_then(|n| n.parse().ok());
        let label = number
            .and_then(|n| display.strip_prefix(n)?.strip_prefix(' '))
            .unwrap_or(display)
            .trim();
        if !label.is_empty() {
            fixture.profile = format!("ma2:{label}");
            if fixture.profile.len() > 512 {
                return Err(LIMIT);
            }
        }
    }
    warn(
        out,
        "Verify fixture type display names and modes before matching profiles.",
    );
    let subs: Vec<_> = children(node, "SubFixture").collect();
    if children(node, "AbsolutePosition").next().is_some()
        || subs
            .iter()
            .any(|sub| children(*sub, "AbsolutePosition").next().is_some())
    {
        warn(
            out,
            "MA stage coordinates are not converted to relative plot positions.",
        );
    }
    let mut starts = Vec::new();
    let mut ambiguous = subs.is_empty() || subs.len() > 512;
    for sub in &subs {
        let patches: Vec<_> = children(*sub, "Patch").collect();
        if patches.is_empty() {
            continue;
        }
        let address = (patches.len() == 1)
            .then(|| only(patches[0], "Address"))
            .flatten()
            .filter(|a| !a.children().any(|child| child.is_element()))
            .and_then(|a| a.text()?.trim().parse::<u32>().ok());
        match address {
            Some(0) => {} // Explicitly unpatched or virtual subfixture.
            Some(value) => starts.push(value),
            None => ambiguous = true,
        }
    }
    starts.sort_unstable();
    if starts.windows(2).any(|pair| pair[0] == pair[1]) {
        ambiguous = true;
    }
    if let (Some(&first), Some(&last)) = (starts.first(), starts.last()) {
        if !ambiguous && (first - 1) / 512 == (last - 1) / 512 {
            fixture.universe = (first - 1) / 512 + 1;
            fixture.address = ((first - 1) % 512 + 1) as u16;
            if subs.len() > 1 {
                fixture.patch_span = Some((last - first + 1) as u16);
                warn(out, "Multi-instance fixtures need a verified whole-fixture mode covering every subfixture start.");
            }
        } else {
            warn(
                out,
                "Ambiguous or cross-universe subfixture patches were left unresolved.",
            );
        }
    } else {
        warn(
            out,
            "Unpatched, invalid or multiple patch addresses were left unresolved.",
        );
    }
    out.fixtures.push(fixture);
    Ok(())
}

fn attribute(channel: Node<'_, '_>) -> Option<&'static str> {
    if children(channel, "ChannelFunction").count() > 1 {
        return None;
    }
    let attribute = channel.attribute("attribute")?;
    if attribute == "DIM" {
        return Some("intensity");
    }
    // ColorRGB also encodes subtractive CMY. Require explicit additive ranges.
    let function = only(channel, "ChannelFunction")?;
    if function.attribute("physfrom")?.parse::<f64>().ok()? != 0.0
        || function.attribute("physto")?.parse::<f64>().ok()? != 1.0
    {
        return None;
    }
    match attribute {
        "COLORRGB1" => Some("red"),
        "COLORRGB2" => Some("green"),
        "COLORRGB3" => Some("blue"),
        "COLORRGB4" => Some("amber"),
        "COLORRGB5" => Some("white"),
        _ => None,
    }
}

fn fixture_type(node: Node<'_, '_>, out: &mut Show) -> Result<(), &'static str> {
    if out.profiles.len() >= 512 {
        return Err(LIMIT);
    }
    let name = field(node, "name")?;
    let mode = field(node, "mode")?;
    if name.is_empty() {
        return Err("Missing grandMA2 fixture type name.");
    }
    let key = format!("ma2:{name} {mode}").trim_end().to_owned();
    if key.len() > 512 {
        return Err(LIMIT);
    }
    let module = only(node, "Modules").and_then(|n| only(n, "Module"));
    let instance = only(node, "Instances").and_then(|n| only(n, "Instance"));
    let Some(module) = module.filter(|m| m.attribute("index") == Some("0")) else {
        warn(out, "Only single-module grandMA2 profiles are supported.");
        return Ok(());
    };
    if !instance
        .is_some_and(|n| n.attribute("module_index") == Some("0") && !n.has_attribute("patch"))
    {
        warn(
            out,
            "Missing, offset or multiple instances cannot be flattened safely.",
        );
        return Ok(());
    }
    let mut profile = Profile {
        key,
        name: name.into(),
        mode: mode.into(),
        ..Profile::default()
    };
    let mut occupied = [false; 512];
    for channel in children(module, "ChannelType") {
        if channel.has_attribute("break") || !channel.has_attribute("coarse") {
            warn(
                out,
                "Profiles with explicit breaks or virtual channels were skipped.",
            );
            return Ok(());
        }
        for byte in ["coarse", "fine", "ultra"] {
            let Some(value) = channel.attribute(byte) else {
                continue;
            };
            let Ok(offset @ 1..=512) = value.parse::<u16>() else {
                return Err("Invalid grandMA2 channel offset.");
            };
            let slot = &mut occupied[usize::from(offset - 1)];
            if *slot {
                return Err("Overlapping grandMA2 channel offsets.");
            }
            *slot = true;
            profile.footprint = profile.footprint.max(offset);
            if byte != "coarse" {
                warn(out, "Fine and ultra bytes count towards the footprint. Only coarse values are displayed.");
            } else if let Some(key) = attribute(channel) {
                if profile.channels.insert(key.into(), offset).is_some() {
                    return Err("Ambiguous grandMA2 channel mapping.");
                }
            } else {
                warn(out, "Unmapped channels, complex functions and non-additive colours are excluded from visualisation.");
            }
        }
    }
    if profile.channels.is_empty() || occupied[..usize::from(profile.footprint)].contains(&false) {
        warn(
            out,
            "Profiles with gaps or no supported channels were skipped.",
        );
    } else {
        out.profiles.push(profile);
    }
    Ok(())
}

fn parse_layer(layer: Node<'_, '_>, out: &mut Show) -> Result<(), &'static str> {
    for fixture in children(layer, "Fixture") {
        layer_fixture(fixture, out)?;
    }
    Ok(())
}

pub(super) fn parse(doc: &Document<'_>, out: &mut Show) -> Result<(), &'static str> {
    let root = doc.root_element();
    if !root.has_tag_name((MA, "MA")) || !matches!(root.attribute("major_vers"), Some("2" | "3")) {
        return Err(INVALID);
    }
    for entry in root.children().filter(Node::is_element) {
        if entry.has_tag_name((MA, "FixtureType")) {
            fixture_type(entry, out)?;
        } else if entry.has_tag_name((MA, "Layer")) {
            parse_layer(entry, out)?;
        } else if entry.has_tag_name((MA, "Layers")) {
            for layer in children(entry, "Layer") {
                parse_layer(layer, out)?;
            }
        } else if !entry.has_tag_name((MA, "Info")) {
            warn(out, "Unsupported grandMA2 sections were skipped.");
        }
    }
    if out.profiles.is_empty() && out.fixtures.is_empty() && out.warnings.is_empty() {
        return Err(INVALID);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample(body: &str) -> Result<Show, &'static str> {
        let xml = format!(r#"<MA xmlns="{MA}" major_vers="3">{body}</MA>"#);
        let mut out = Show::default();
        parse(&Document::parse(&xml).unwrap(), &mut out)?;
        Ok(out)
    }

    #[test]
    fn layer_keys_and_one_based_absolute_offsets() {
        let data = sample(r#"<Layers><Layer>
          <Fixture name="One" fixture_id="22"><FixtureType name="3 Lamp Main"><No>3</No></FixtureType>
          <SubFixture><Patch><Address>512</Address></Patch></SubFixture></Fixture>
          <Fixture channel_id="22"><SubFixture><Patch><Address>513</Address></Patch></SubFixture></Fixture>
          <Fixture><SubFixture><Patch><Address>0</Address></Patch></SubFixture></Fixture>
          <Fixture><SubFixture/><SubFixture/></Fixture>
          <Fixture><SubFixture><Patch><Address>1</Address><Address>2</Address></Patch></SubFixture></Fixture>
        </Layer></Layers>"#).unwrap();
        let f = &data.fixtures;
        assert_eq!(f[0].profile, "ma2:Lamp Main");
        assert_ne!(f[0].key, f[1].key);
        assert_eq!((f[0].universe, f[0].address), (1, 512));
        assert_eq!((f[1].universe, f[1].address), (2, 1));
        assert!(f[2..].iter().all(|f| f.universe == 0 && f.address == 0));
        assert!(!data.warnings.is_empty());
    }

    #[test]
    fn preserves_same_universe_multi_instance_starts_and_local_type_numbers() {
        let data = sample(r#"<Layer>
          <Fixture fixture_id="5"><FixtureType name="4 Pixel bar"><No>4</No></FixtureType>
            <SubFixture><Patch><Address>513</Address></Patch></SubFixture>
            <SubFixture><Patch><Address>517</Address></Patch></SubFixture>
            <SubFixture><Patch><Address>521</Address></Patch></SubFixture>
          </Fixture>
          <Fixture fixture_id="6"><SubFixture><Patch><Address>510</Address></Patch></SubFixture>
            <SubFixture><Patch><Address>513</Address></Patch></SubFixture></Fixture>
          <Fixture fixture_id="7"><SubFixture><Patch><Address>100</Address><Address>102</Address></Patch></SubFixture>
            <SubFixture><Patch><Address>105</Address></Patch></SubFixture></Fixture>
          </Layer>"#).unwrap();
        assert_eq!(data.fixtures[0].type_number, Some(4));
        assert_eq!(data.fixtures[0].profile, "ma2:Pixel bar");
        assert_eq!(
            (
                data.fixtures[0].universe,
                data.fixtures[0].address,
                data.fixtures[0].patch_span
            ),
            (2, 1, Some(9))
        );
        assert!(data.fixtures[1..]
            .iter()
            .all(|f| f.universe == 0 && f.address == 0));
    }

    #[test]
    fn imports_direct_layers_and_keeps_wrapped_layers() {
        let data = sample(
            r#"<Info/><Layer><Fixture fixture_id="11">
              <SubFixture><Patch><Address>512</Address></Patch></SubFixture>
              </Fixture></Layer>
              <Layer><Fixture fixture_id="12">
              <SubFixture><Patch><Address>513</Address></Patch></SubFixture>
              </Fixture></Layer>
              <Layers><Layer><Fixture channel_id="13">
              <SubFixture><Patch><Address>1025</Address></Patch></SubFixture>
              </Fixture></Layer></Layers>"#,
        )
        .unwrap();
        let patches: Vec<_> = data
            .fixtures
            .iter()
            .map(|fixture| (fixture.key.as_str(), fixture.universe, fixture.address))
            .collect();
        assert_eq!(
            patches,
            [
                ("ma2:fixture:11", 1, 512),
                ("ma2:fixture:12", 2, 1),
                ("ma2:channel:13", 3, 1),
            ]
        );
        assert!(!data
            .warnings
            .iter()
            .any(|warning| warning.contains("sections were skipped")));
    }

    #[test]
    fn accepts_large_patch_and_rejects_over_limit() {
        let body = |count| {
            let fixtures = (1..=count).map(|n| format!(
                r#"<Fixture fixture_id="{n}"><SubFixture><Patch><Address>{n}</Address></Patch></SubFixture></Fixture>"#,
            )).collect::<String>();
            format!("<Layer>{fixtures}</Layer>")
        };
        let show = sample(&body(505)).unwrap();
        assert_eq!(show.fixtures.len(), 505);
        assert_eq!(show.fixtures.last().unwrap().address, 505);
        assert_eq!(
            sample(&body(crate::MAX_FIXTURES)).unwrap().fixtures.len(),
            crate::MAX_FIXTURES
        );
        assert_eq!(sample(&body(crate::MAX_FIXTURES + 1)).err(), Some(LIMIT));
    }

    fn profile(channels: &str) -> Result<Show, &'static str> {
        sample(&format!(
            r#"<FixtureType name="Lamp" mode="Main">
          <Modules><Module index="0">{channels}</Module></Modules>
          <Instances><Instance module_index="0"/></Instances></FixtureType>"#
        ))
    }

    #[test]
    fn maps_coarse_and_additive_channels_without_ignoring_unmapped_slots() {
        let show = profile(r#"<ChannelType attribute="DIM" coarse="1" fine="2"/>
            <ChannelType attribute="COLORRGB1" coarse="3"><ChannelFunction physfrom="0" physto="1"/></ChannelType>
            <ChannelType attribute="COLORRGB2" coarse="4"><ChannelFunction physfrom="1" physto="0"/></ChannelType>
            <ChannelType attribute="PAN" coarse="5"/>"#).unwrap();
        let p = &show.profiles[0];
        assert_eq!(p.key, "ma2:Lamp Main");
        assert_eq!(p.footprint, 5);
        assert_eq!(p.channels["intensity"], 1);
        assert_eq!(p.channels["red"], 3);
        assert_eq!(p.channels.len(), 2);
        assert!(!show.warnings.is_empty());
    }

    #[test]
    fn rejects_ambiguous_offsets_and_unrelated_xml() {
        assert!(profile("<ChannelType attribute='DIM' coarse='0'/>").is_err());
        assert!(profile("<ChannelType attribute='DIM' coarse='1' fine='1'/>").is_err());
        assert!(profile("<ChannelType attribute='DIM' coarse='2'/>")
            .unwrap()
            .profiles
            .is_empty());
        let other = Document::parse("<MA major_vers='3'><Layers/></MA>").unwrap();
        assert!(parse(&other, &mut Show::default()).is_err());
    }
}
