use crate::application::Inventory;
use crate::domain::{Observation, Project};

pub fn demo_project() -> Project {
    Project {
        id: "9f86437f-722c-4674-a9cc-98018f7ed446".into(),
        name: "Untitled project".into(),
    }
}

pub struct SimulatedInventory;

impl Inventory for SimulatedInventory {
    fn snapshot(&self) -> Vec<Observation> {
        vec![Observation {
            id: "4bd07959-522f-4843-a29b-aa8262fc5e44".into(),
            name: "Stage left".into(),
            ports: 4,
        }]
    }
}
