use crate::sacn::Receiver;
use schemars::JsonSchema;
use serde::Serialize;
use std::net::Ipv4Addr;
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;

#[derive(Default)]
struct State {
    receiver: Option<Receiver>,
    previewing: bool,
    failed: bool,
}

/// The socket worker holds only a weak reference between bounded batches.
pub struct Monitor(Arc<Mutex<State>>);

impl Default for Monitor {
    fn default() -> Self {
        let state = Arc::new(Mutex::new(State::default()));
        let weak = Arc::downgrade(&state);
        thread::spawn(move || loop {
            let delay = {
                let Some(state) = weak.upgrade() else { break };
                let Ok(mut state) = state.lock() else { break };
                match state.receiver.as_mut().map(Receiver::drain) {
                    Some(Ok(true)) => 0,
                    Some(Ok(false)) => 2,
                    Some(Err(_)) => {
                        state.failed = true;
                        10
                    }
                    None => 10,
                }
            };
            if delay == 0 {
                thread::yield_now();
            } else {
                thread::sleep(Duration::from_millis(delay));
            }
        });
        Self(state)
    }
}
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
    pub fn start(
        &self,
        address: &str,
        universes: &[u16],
        multicast: bool,
    ) -> Result<(), &'static str> {
        self.start_on(address, universes, multicast, "0.0.0.0")
    }

    pub fn start_on(
        &self,
        address: &str,
        universes: &[u16],
        multicast: bool,
        interface: &str,
    ) -> Result<(), &'static str> {
        let interface: Ipv4Addr = interface.parse().map_err(|_| "invalid_interface")?;
        if !interface.is_unspecified() && !(1..=223).contains(&interface.octets()[0]) {
            return Err("invalid_interface");
        }
        let mut state = self.0.lock().map_err(|_| "unavailable")?;
        if let Some(receiver) = state.receiver.as_ref() {
            if receiver.interface() != interface {
                if receiver.capturing() {
                    return Err("capture_active");
                }
                state.receiver = None; // Release old memberships before joining the new interface.
                state.previewing = false;
            }
        }
        if let Some(receiver) = state.receiver.as_mut() {
            receiver
                .subscribe(address, universes, multicast)
                .map_err(|_| {
                    if multicast {
                        "multicast_join_failed"
                    } else {
                        "subscribe_failed"
                    }
                })?;
        } else {
            let mut receiver =
                Receiver::bind_on(address, universes, interface).map_err(|_| "bind_failed")?;
            if multicast {
                receiver
                    .subscribe(address, universes, true)
                    .map_err(|_| "multicast_join_failed")?;
            }
            state.receiver = Some(receiver);
        }
        state.previewing = true;
        state.failed = false;
        Ok(())
    }

    pub fn stop(&self) {
        let mut state = self.0.lock().unwrap_or_else(|err| err.into_inner());
        state.previewing = false;
        if let Some(receiver) = state.receiver.as_mut() {
            if receiver.capturing() {
                receiver.end_preview();
            } else {
                state.receiver = None;
            }
        }
    }

    pub fn capture(&self, first: u16, count: u16, multicast: bool) -> Result<(), &'static str> {
        let mut state = self.0.lock().map_err(|_| "unavailable")?;
        if state.receiver.is_none() {
            state.receiver = Some(Receiver::bind("0.0.0.0", &[]).map_err(|_| "bind_failed")?);
        }
        let receiver = state.receiver.as_mut().ok_or("inactive")?;
        if receiver.capturing() {
            return Err("capture_active");
        }
        if let Err(err) = receiver.capture(first, count, multicast) {
            if !state.previewing {
                state.receiver = None;
            }
            return Err(if err.kind() == std::io::ErrorKind::InvalidInput {
                "invalid_capture_range"
            } else {
                "multicast_join_failed"
            });
        }
        Ok(())
    }

    pub fn end_capture(&self) {
        let mut state = self.0.lock().unwrap_or_else(|err| err.into_inner());
        if let Some(receiver) = state.receiver.as_mut() {
            receiver.end_capture();
        }
        if !state.previewing {
            state.receiver = None;
        }
    }

    pub fn snapshot(&self) -> Vec<(u16, Vec<u8>)> {
        let state = self.0.lock().unwrap_or_else(|err| err.into_inner());
        state
            .receiver
            .as_ref()
            .map(Receiver::snapshot)
            .unwrap_or_default()
    }

    pub fn diagnostics(&self) -> Result<crate::sacn::ReceiveDiagnostics, &'static str> {
        let state = self.0.lock().map_err(|_| "unavailable")?;
        state
            .receiver
            .as_ref()
            .map(Receiver::diagnostics)
            .ok_or("inactive")
    }

    pub fn sources(&self, universe: u16) -> Result<Vec<crate::sacn::SourceSample>, &'static str> {
        let state = self.0.lock().map_err(|_| "unavailable")?;
        if !state.previewing || state.failed {
            return Err("inactive");
        }
        Ok(state.receiver.as_ref().ok_or("inactive")?.sources(universe))
    }

    pub fn poll(&self) -> Result<Vec<Frame>, &'static str> {
        let state = self.0.lock().map_err(|_| "unavailable")?;
        if !state.previewing {
            return Err("inactive");
        }
        if state.failed {
            return Err("receive_failed");
        }
        let samples = state.receiver.as_ref().ok_or("inactive")?.preview();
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
        assert!(monitor.start("0.0.0.0", &[0], false).is_err());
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
