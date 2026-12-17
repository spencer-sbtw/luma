use crate::domain::{Observation, Project};

pub trait Inventory {
    fn snapshot(&self) -> Vec<Observation>;
}

pub struct Session {
    pub project: Project,
    pub observations: Vec<Observation>,
}

pub fn open_workspace(project: Project, inventory: &dyn Inventory) -> Session {
    Session {
        project,
        observations: inventory.snapshot(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct EmptyInventory;

    impl Inventory for EmptyInventory {
        fn snapshot(&self) -> Vec<Observation> {
            Vec::new()
        }
    }

    #[test]
    fn empty_inventory_preserves_project_identity() {
        let project = crate::simulation::demo_project();
        let id = project.id.clone();
        let session = open_workspace(project, &EmptyInventory);
        assert_eq!(session.project.id, id);
        assert!(session.observations.is_empty());
    }
}
