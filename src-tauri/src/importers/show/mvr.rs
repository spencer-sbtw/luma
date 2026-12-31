use super::*;
use std::collections::BTreeSet;

fn patch(text: &str) -> Option<(u32, u16)> {
    let (u, a) = if let Some((u, a)) = text.split_once('.') {
        (u.parse().ok()?, a.parse().ok()?)
    } else {
        let slot = text.parse::<u32>().ok()?.checked_sub(1)?;
        (slot / 512 + 1, (slot % 512 + 1) as u16)
    };
    (u > 0 && (1..=512).contains(&a)).then_some((u, a))
}

pub(super) fn parse(bytes: &[u8], budget: &mut u64, out: &mut Show) -> Result<(), &'static str> {
    let mut zip = archive(bytes)?;
    let data = member(&mut zip, "GeneralSceneDescription.xml", budget)?;
    let doc = xml(&data)?;
    let root = doc.root_element();
    if !root.has_tag_name("GeneralSceneDescription")
        || root.attribute("verMajor") != Some("1")
        || !matches!(root.attribute("verMinor"), Some("5" | "6"))
    {
        return Err("Expected MVR 1.5 or 1.6.");
    }
    let layers = root
        .children()
        .find(|n| n.has_tag_name("Scene"))
        .and_then(|s| s.children().find(|n| n.has_tag_name("Layers")))
        .ok_or(INVALID)?;
    let mut keys = BTreeSet::new();
    for node in layers.descendants().filter(|n| n.has_tag_name("Fixture")) {
        if out.fixtures.len() >= crate::MAX_FIXTURES {
            return Err(LIMIT);
        }
        let field = |name: &str| {
            node.children()
                .find(|n| n.has_tag_name(name))
                .and_then(|n| n.text())
                .unwrap_or_default()
                .trim()
                .to_owned()
        };
        let spec = field("GDTFSpec");
        if !spec.is_empty() {
            keys.insert(spec.clone());
        }
        let mut addresses = node
            .children()
            .filter(|n| n.has_tag_name("Addresses"))
            .flat_map(|n| n.children())
            .filter(|n| n.has_tag_name("Address"));
        let first = addresses.next();
        let (universe, address) = first
            .filter(|n| {
                addresses.next().is_none() && matches!(n.attribute("break"), None | Some("0"))
            })
            .and_then(|n| n.text())
            .and_then(|v| patch(v.trim()))
            .unwrap_or_default();
        let name = node.attribute("name").unwrap_or_default().trim();
        out.fixtures.push(Fixture {
            key: node
                .attribute("uuid")
                .unwrap_or_default()
                .to_ascii_lowercase(),
            name: if name.is_empty() {
                field("FixtureID")
            } else {
                name.into()
            },
            profile: spec,
            mode: field("GDTFMode"),
            universe,
            address,
            ..Fixture::default()
        });
    }
    out.warnings.push(
        "MVR imports single-break patches only. Scene transforms, geometry and groups are skipped."
            .into(),
    );
    for key in keys {
        let mut temp = Show::default();
        if member(&mut zip, &key, budget)
            .and_then(|v| profile(&v, &key, budget, &mut temp))
            .is_err()
        {
            out.warnings.push(
                "An embedded GDTF was missing or unsupported. Choose a profile manually.".into(),
            );
            continue;
        }
        out.profiles.extend(temp.profiles);
        out.warnings.extend(temp.warnings);
        validate(out)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    #[test]
    fn reads_zipped_patch_and_reports_missing_profile() {
        let mut writer = zip::ZipWriter::new(Cursor::new(Vec::new()));
        writer
            .start_file(
                "GeneralSceneDescription.xml",
                zip::write::SimpleFileOptions::default(),
            )
            .unwrap();
        writer.write_all(br#"<GeneralSceneDescription verMajor="1" verMinor="6"><Scene><Layers><Layer><ChildList><Fixture name="Wash" uuid="test"><GDTFSpec>missing.gdtf</GDTFSpec><GDTFMode>RGB</GDTFMode><Addresses><Address break="0">513</Address></Addresses></Fixture></ChildList></Layer></Layers></Scene></GeneralSceneDescription>"#).unwrap();
        let bytes = writer.finish().unwrap().into_inner();
        let mut out = Show::default();
        parse(&bytes, &mut 65536, &mut out).unwrap();
        assert_eq!((out.fixtures[0].universe, out.fixtures[0].address), (2, 1));
        assert_eq!(out.warnings.len(), 2);
        assert!(parse(&bytes, &mut 1, &mut Show::default()).is_err());
        assert_eq!(patch("4.512"), Some((4, 512)));
        assert_eq!(patch("0"), None);
        assert_eq!(patch("2.513"), None);
        assert!(xml(b"<!DOCTYPE a [<!ENTITY b 'x'>]><a>&b;</a>").is_err());
    }
}
