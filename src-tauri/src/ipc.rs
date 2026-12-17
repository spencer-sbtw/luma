use crate::{application, simulation};
use schemars::JsonSchema;
use serde::Serialize;

#[derive(Serialize, JsonSchema)]
#[serde(deny_unknown_fields)]
pub struct Workspace {
    #[schemars(range(min = 1, max = 1))]
    version: u8,
    project: ProjectV1,
    #[schemars(length(max = 256))]
    nodes: Vec<NodeV1>,
}

#[derive(Serialize, JsonSchema)]
#[serde(deny_unknown_fields)]
#[serde(rename_all = "camelCase")]
struct ProjectV1 {
    #[schemars(range(min = 1, max = 1))]
    schema_version: u8,
    #[schemars(regex(
        pattern = "^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$"
    ))]
    id: String,
    #[schemars(length(min = 1, max = 64), regex(pattern = r"\S"))]
    name: String,
}

#[derive(Serialize, JsonSchema)]
#[serde(deny_unknown_fields)]
struct NodeV1 {
    #[schemars(regex(
        pattern = "^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$"
    ))]
    id: String,
    #[schemars(length(min = 1, max = 64), regex(pattern = r"\S"))]
    name: String,
    #[schemars(range(min = 1, max = 65535))]
    ports: u16,
}

pub fn workspace_v1() -> Workspace {
    let session =
        application::open_workspace(simulation::demo_project(), &simulation::SimulatedInventory);
    Workspace {
        version: 1,
        project: ProjectV1 {
            schema_version: 1,
            id: session.project.id,
            name: session.project.name,
        },
        nodes: session
            .observations
            .into_iter()
            .map(|node| NodeV1 {
                id: node.id,
                name: node.name,
                ports: node.ports,
            })
            .collect(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{to_value, Value};

    #[test]
    fn contract_matches_rust_schema() {
        let mut settings = schemars::generate::SchemaSettings::draft2020_12();
        settings.inline_subschemas = true;
        let schema = settings
            .into_generator()
            .into_root_schema_for::<Workspace>();
        let mut actual = to_value(schema).unwrap();
        let expected: Value =
            serde_json::from_str(include_str!("../../contracts/workspace-v1.schema.json")).unwrap();
        strip_annotations(&mut actual);
        assert_eq!(actual, expected);
    }

    fn strip_annotations(value: &mut Value) {
        if let Value::Object(object) = value {
            for key in ["$schema", "title", "format"] {
                object.remove(key);
            }
            for field in object.values_mut() {
                strip_annotations(field);
            }
        }
    }

    #[test]
    fn simulator_repeats_the_shared_contract_example() {
        let example: Value =
            serde_json::from_str(include_str!("../../contracts/workspace-v1.example.json"))
                .unwrap();
        for _ in 0..2 {
            assert_eq!(to_value(workspace_v1()).unwrap(), example);
        }
    }
}
