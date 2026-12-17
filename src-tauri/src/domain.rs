/// Editable project metadata. Observations never enter this record.
pub struct Project {
    pub id: String,
    pub name: String,
}

/// A transient inventory row. Identity is independent of name and address.
pub struct Observation {
    pub id: String,
    pub name: String,
    pub ports: u16,
}
