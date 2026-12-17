use crate::sacn::Receiver;
use schemars::JsonSchema;
use serde::Serialize;
use std::sync::Mutex;

/// Owned by one desktop host. Binding and polling are explicit commands.
/// No tasks or timers survive the lifetime of the webview.
#[derive(Default)]
pub struct Monitor(Mutex<Option<Receiver>>);

#[derive(Serialize, JsonSchema)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Frame {
    #[schemars(range(min = 1, max = 63999))]
    universe: u16,
    #[schemars(length(max = 512))]
    slots: Vec<u8>,
    #[schemars(range(min = 0, max = 4294967295u64))]
    age_ms: u32,
}

impl Monitor {
    pub fn start(&self, address: &str, universes: &[u16]) -> Result<(), &'static str> {
        let mut current = self.0.lock().map_err(|_| "unavailable")?;
        if current.is_some() {
            return Err("already_active");
        }
        *current = Some(Receiver::bind(address, universes).map_err(|_| "bind_failed")?);
        Ok(())
    }

    pub fn stop(&self) {
        self.0.lock().unwrap_or_else(|err| err.into_inner()).take();
    }

    pub fn poll(&self) -> Result<Vec<Frame>, &'static str> {
        let mut current = self.0.lock().map_err(|_| "unavailable")?;
        let receiver = current.as_mut().ok_or("inactive")?;
        let samples = receiver.poll().map_err(|_| "receive_failed")?;
        Ok(samples
            .into_iter()
            .map(|sample| Frame {
                universe: sample.universe,
                age_ms: sample.age_ms,
                slots: sample.slots,
            })
            .collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};

    #[test]
    fn inactive_by_default_and_after_invalid_input() {
        let monitor = Monitor::default();
        assert!(monitor.poll().is_err());
        assert!(monitor.start("0.0.0.0", &[0]).is_err());
        monitor.stop();
        monitor.stop();
        assert!(monitor.poll().is_err());
    }

    #[test]
    fn frame_schema_matches_webview() {
        let schema = schemars::schema_for!(Frame);
        let mut actual = json!(schema);
        for pointer in [
            "",
            "/properties/universe",
            "/properties/slots/items",
            "/properties/ageMs",
        ] {
            let obj = actual
                .pointer_mut(pointer)
                .unwrap()
                .as_object_mut()
                .unwrap();
            for key in ["$schema", "title", "format"] {
                obj.remove(key);
            }
        }
        let expected: Value =
            serde_json::from_str(include_str!("../../contracts/frame-v1.schema.json")).unwrap();
        assert_eq!(actual, expected);
    }
}
