/// Maximum number of fixture rows in a show preview or local project.
pub const MAX_FIXTURES: usize = 512;

mod application;
mod domain;
pub mod highlight;
pub mod importers;
pub mod ipc;
pub mod monitor;
pub mod persistence;
pub mod sacn;
pub mod scenes;
mod simulation;
pub mod web;
