#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use luma::monitor::{Frame, Monitor};
use tauri::{Manager, State};

#[tauri::command]
fn start_input_v1(
    monitor: State<'_, Monitor>,
    address: String,
    universes: Vec<u16>,
) -> Result<(), &'static str> {
    monitor.start(&address, &universes)
}

#[tauri::command]
fn read_input_v1(monitor: State<'_, Monitor>) -> Result<Vec<Frame>, &'static str> {
    monitor.poll()
}

#[tauri::command]
fn stop_input_v1(monitor: State<'_, Monitor>) {
    monitor.stop();
}

#[tauri::command]
fn workspace_v1() -> luma::ipc::Workspace {
    luma::ipc::workspace_v1()
}

#[cfg(feature = "smoke")]
#[tauri::command]
fn smoke_ready(app: tauri::AppHandle) {
    println!("LUMA_SIMULATION_READY");
    app.exit(0);
}

fn main() {
    let builder = tauri::Builder::default()
        .manage(Monitor::default())
        .on_page_load(|webview, payload| {
            if matches!(payload.event(), tauri::webview::PageLoadEvent::Started) {
                webview.state::<Monitor>().stop();
            }
        });
    #[cfg(feature = "smoke")]
    let builder = builder.invoke_handler(tauri::generate_handler![
        workspace_v1,
        start_input_v1,
        read_input_v1,
        stop_input_v1,
        smoke_ready
    ]);
    #[cfg(not(feature = "smoke"))]
    let builder = builder.invoke_handler(tauri::generate_handler![
        workspace_v1,
        start_input_v1,
        read_input_v1,
        stop_input_v1
    ]);
    builder
        .run(tauri::generate_context!())
        .expect("failed to start Luma");
}
