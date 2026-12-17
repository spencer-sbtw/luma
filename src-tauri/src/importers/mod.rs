mod dmxlan;
pub mod show;
use schemars::JsonSchema;
use serde::Serialize;

pub trait ShowImporter {
    fn preview(&self, xml: &str) -> Result<Preview, &'static str>;
}

pub fn preview_dmxlan(xml: &str) -> Result<Preview, &'static str> {
    dmxlan::Dmxlan.preview(xml)
}

pub fn read_project(path: &std::path::Path) -> Result<Preview, &'static str> {
    use std::io::Read;
    const LIMIT: u64 = 2 * 1024 * 1024;
    let metadata = path.symlink_metadata().map_err(|_| "read_failed")?;
    if !metadata.is_file() || metadata.len() > LIMIT {
        return Err("invalid_file");
    }
    let file = std::fs::File::open(path).map_err(|_| "read_failed")?;
    let mut xml = String::new();
    file.take(LIMIT + 1)
        .read_to_string(&mut xml)
        .map_err(|_| "read_failed")?;
    if xml.len() > LIMIT as usize {
        return Err("invalid_file");
    }
    preview_dmxlan(&xml)
}

#[derive(Default, Serialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Preview {
    #[schemars(length(max = 512))]
    pub nodes: Vec<Node>,
    pub warnings: Vec<String>,
}

#[derive(Default, Serialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Node {
    pub name: String,
    pub ip: String,
    pub model: String,
    pub label: String,
    pub position: Option<Position>,
    #[serde(rename = "planColor", skip_serializing_if = "Option::is_none")]
    #[schemars(with = "String")]
    pub plan_color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schemars(with = "String")]
    pub lock: Option<String>,
    #[serde(rename = "nodeGeneration", skip_serializing_if = "Option::is_none")]
    #[schemars(with = "String")]
    pub node_generation: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[schemars(with = "String")]
    pub backlight: Option<String>,
    #[schemars(length(max = 64))]
    pub ports: Vec<Port>,
    pub issues: Vec<String>,
}

#[derive(Default, Serialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Position {
    pub x: f64,
    pub y: f64,
}

#[derive(Default, Serialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Port {
    pub number: u16,
    pub direction: String,
    pub mode: String,
    pub rdm: String,
    pub protocol: String,
    pub universe: String,
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};

    #[test]
    fn preview_matches_webview_schema() {
        let mut settings = schemars::generate::SchemaSettings::draft2020_12();
        settings.inline_subschemas = true;
        settings.contract = schemars::generate::Contract::Serialize;
        let mut actual = json!(settings.into_generator().into_root_schema_for::<Preview>());
        let expected: Value =
            serde_json::from_str(include_str!("../../../contracts/dmxlan-v1.schema.json")).unwrap();
        actual.as_object_mut().unwrap().remove("title");
        let props = &mut actual["properties"]["nodes"]["items"]["properties"];
        props["ports"]["items"]["properties"]["number"]
            .as_object_mut()
            .unwrap()
            .remove("format");
        let position = &mut props["position"];
        for axis in ["x", "y"] {
            position["properties"][axis]
                .as_object_mut()
                .unwrap()
                .remove("format");
        }
        // Schemars encodes nullable objects with a type array, Zod uses anyOf.
        assert_eq!(position["type"], json!(["object", "null"]));
        position["type"] = json!("object");
        *position = json!({"anyOf":[position,{"type":"null"}]});
        assert_eq!(actual, expected);
    }
}
