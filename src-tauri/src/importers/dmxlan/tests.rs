use super::*;

#[test]
fn bounds_values_retained_across_imports() {
    let xml = document(&format!(
        r#"<NetworkItem><Generic Name="{}"/></NetworkItem>"#,
        "a".repeat(1025)
    ));
    assert!(Dmxlan.preview(&xml).is_err());
    let xml = document(&format!(
        r#"<NetworkItem><Port><Port_1 Mode="{}"/></Port></NetworkItem>"#,
        "b".repeat(65)
    ));
    assert!(Dmxlan.preview(&xml).is_err());
}

fn document(items: &str) -> String {
    format!(r#"<dmXLAN version="4.0"><NetworkItems>{items}</NetworkItems></dmXLAN>"#)
}

#[test]
fn retains_plan_colour_and_node_information_without_unsupported_warnings() {
    let preview = Dmxlan
        .preview(&document(
            r#"<NetworkItem><Generic Name="Synthetic"/>
           <Plan_view Color="00017"><Position x="2" y="3"/></Plan_view>
           <Node_Information Lock="0" Node_Generation="003" Backlight="Always &amp; on"/>
           </NetworkItem><NetworkItem><Generic Name="Next"/></NetworkItem>"#,
        ))
        .unwrap();
    let node = &preview.nodes[0];
    assert!(node.issues.is_empty(), "{:?}", node.issues);
    let raw = serde_json::to_value(node).unwrap();
    assert_eq!(raw["planColor"], "00017");
    assert_eq!(raw["lock"], "0");
    assert_eq!(raw["nodeGeneration"], "003");
    assert_eq!(raw["backlight"], "Always & on");
    let next = serde_json::to_value(&preview.nodes[1]).unwrap();
    for key in ["planColor", "lock", "nodeGeneration", "backlight"] {
        assert!(next.get(key).is_none());
    }
}

#[test]
fn names_unknown_attributes_without_leaking_their_values() {
    let input = document(
        r#"<NetworkItem><Generic Name="Test"/>
           <Plan_view Color="" Extra="private"/>
           <Node_Information Backlight="0" Custom="private"/>
           <Port><Port_1 Unknown="private"/></Port></NetworkItem>"#,
    );
    let preview = Dmxlan.preview(&input).unwrap();
    let node = &preview.nodes[0];
    assert_eq!(node.plan_color.as_deref(), Some(""));
    assert_eq!(node.backlight.as_deref(), Some("0"));
    let issues = node.issues.join(" ");
    assert!(issues.contains("Plan_view.Extra"));
    assert!(issues.contains("Node_Information.Custom"));
    assert!(issues.contains("Port_1.Unknown"));
    assert!(!serde_json::to_string(&preview).unwrap().contains("private"));
}

#[test]
fn retains_source_coordinates_and_primary_values_verbatim() {
    let input = document(
        r#"<NetworkItem>
        <Generic Name="Example &amp; Co" Description="Top" IP_Address="192.0.2.1" Item_Type="Synthetic" />
        <Plan_view><Position x="-34" y="33.75"/></Plan_view>
        <Port>
            <Port_2 Type="Output" Mode="Normal" RDM="Off"><Primary UniverseType="Art-Net" UniverseID="-1"/></Port_2>
            <Port_1 Type="Input"><Primary UniverseType="sACN" UniverseID="001"/></Port_1>
        </Port>
        </NetworkItem><NetworkItem><Generic Name="Second"/></NetworkItem>"#,
    );
    let preview = Dmxlan
        .preview(&format!("<?xml version='1.0' encoding='UTF-8'?>{input}"))
        .unwrap();
    assert_eq!(preview.nodes.len(), 2);
    let node = &preview.nodes[0];
    assert_eq!(node.name, "Example & Co");
    assert_eq!(node.label, "Top");
    assert_eq!(node.ip, "192.0.2.1");
    assert_eq!(node.model, "Synthetic");
    let position = node.position.as_ref().unwrap();
    assert_eq!((position.x, position.y), (-34.0, 33.75));
    assert_eq!(node.ports[0].number, 2);
    assert_eq!(node.ports[0].protocol, "Art-Net");
    assert_eq!(node.ports[0].universe, "-1");
    assert_eq!(node.ports[1].universe, "001");
    assert!(preview.nodes[1].ports.is_empty());
    assert!(preview.nodes[1].position.is_none());
}

#[test]
fn rejects_invalid_unsafe_and_ambiguous_documents() {
    for bad in [
        "",
        "<dmXLAN/>",
        "<dmXLAN version='4.1'/>",
        "<dmXLAN version='4.0'>",
        "<dmXLAN version='4.0'></wrong>",
        "<dmXLAN version='4.0'/>extra",
        "<dmXLAN version='4.0'/><dmXLAN version='4.0'/>",
        "<dmXLAN version='4.0' version='4.0'/>",
        "<dmXLAN version='4.0' xmlns='other'/>",
        "<dmXLAN version='4.0' key='&unknown;'/>",
        "<dmXLAN version='4.0'>&external;</dmXLAN>",
        "<!DOCTYPE dmXLAN SYSTEM 'file:///blocked'><dmXLAN version='4.0'/>",
        "<?load data?><dmXLAN version='4.0'/>",
        &document("<NetworkItem><Generic/><Generic/></NetworkItem>"),
        &document("<NetworkItem><Plan_view/><Plan_view/></NetworkItem>"),
        &document("<NetworkItem><Node_Information/><Node_Information/></NetworkItem>"),
        &document("<NetworkItem><Port><Port_1><Primary/><Primary/></Port_1></Port></NetworkItem>"),
    ] {
        assert!(
            Dmxlan.preview(bad).is_err(),
            "expected failure for synthetic case {bad}"
        );
    }
}

#[test]
fn refuses_resource_overruns() {
    let ports = |n| {
        document(&format!(
            "<NetworkItem><Port>{}</Port></NetworkItem>",
            "<Port_1/>".repeat(n)
        ))
    };
    assert!(Dmxlan.preview(&ports(64)).is_ok());
    for input in [
        ports(65),
        document(&"<NetworkItem/>".repeat(513)),
        document(&format!("{}{}", "<x>".repeat(63), "</x>".repeat(63))),
        document(&format!("<x a='{}'/>", "x".repeat(65537))),
        document(&"x".repeat(512 * 1024 + 1)),
        document(&" ".repeat(2 * 1024 * 1024)),
    ] {
        assert!(matches!(Dmxlan.preview(&input), Err(LIMIT)));
    }
}

#[test]
fn skips_embedded_data_and_reports_omissions_without_copying_source_text() {
    let preview = Dmxlan
        .preview(
            r#"<dmXLAN version="4.0">
        <UsedFixtures><![CDATA[private]]></UsedFixtures>
        <Fixtures><NetworkItems><NetworkItem/></NetworkItems></Fixtures>
        <Groups/><Universes/>
        <NetworkItems><NetworkItem>
          <Generic Note="private"/>
          <Plan_view><Position x="NaN" y="1"/></Plan_view>
          <Port><Port_1><Secondary UniverseID="42"/></Port_1></Port>
        </NetworkItem></NetworkItems></dmXLAN>"#,
        )
        .unwrap();
    assert_eq!(preview.nodes.len(), 1);
    assert!(!preview.warnings.is_empty());
    let node = &preview.nodes[0];
    assert!(node.position.is_none());
    assert!(node.ports[0].universe.is_empty());
    assert_eq!(node.issues.len(), 3);
    assert!(!serde_json::to_string(&preview).unwrap().contains("private"));
}
