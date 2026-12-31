#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use luma::monitor::{Frame, Monitor};
use luma::persistence::{
    import_pdf_from_path, FileCommandResultV1, PdfAssetV1, PlacementV1, PlanPageV1,
    ProjectErrorCodeV1, ProjectErrorV1, ProjectStore, ProjectV1,
};
use luma::{
    scenes::{Action, Scenes},
    web::{MonitorRoute, WebHost},
};
use serde_json::{json, Value};
use std::sync::{Arc, Mutex};
use tauri::{Manager, State};

type Plot = Arc<Mutex<PlotState>>;

#[derive(Default)]
struct PlotState {
    revision: u32,
    layout: PlotLayout,
}

#[derive(Default, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct PlotLayout {
    markers: Vec<PlotMarker>,
    devices: Vec<PlotDevice>,
    page: Option<PlanPageV1>,
    placements: Vec<PlacementV1>,
}

#[derive(PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct PlotDevice {
    id: String,
    name: String,
    detail: Option<String>,
    x: f64,
    y: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    marker_size: Option<u8>,
}

#[derive(PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct PlotMarker {
    id: String,
    name: String,
    footprint: Option<u16>,
    x: f64,
    y: f64,
    universe: u16,
    address: u16,
    channels: std::collections::BTreeMap<String, u16>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pixels: Vec<std::collections::BTreeMap<String, u16>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pan_invert: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    tilt_invert: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    rotation_deg: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    hidden_from_plot: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    marker_size: Option<u8>,
}

fn valid_plot_marker(m: &PlotMarker) -> bool {
    if m.id.len() != 36
        || m.name.len() > 512
        || !(0.0..=100.0).contains(&m.x)
        || !(0.0..=100.0).contains(&m.y)
        || !(1..=63999).contains(&m.universe)
        || !(1..=512).contains(&m.address)
        || m.rotation_deg.is_some_and(|v| !(0.0..360.0).contains(&v))
        || m.marker_size.is_some_and(|size| !(4..=48).contains(&size))
    {
        return false;
    }
    let remaining = 513 - m.address;
    let footprint = m.footprint.unwrap_or(remaining);
    if !(1..=remaining).contains(&footprint) || m.pixels.len() > 512 {
        return false;
    }
    let colour = |k: &str| {
        matches!(
            k,
            "intensity" | "red" | "green" | "blue" | "white" | "amber"
        )
    };
    m.channels.iter().all(|(k, v)| {
        (colour(k) || matches!(k.as_str(), "pan" | "tilt" | "panFine" | "tiltFine"))
            && (1..=footprint).contains(v)
    }) && m.pixels.iter().all(|pixel| {
        pixel
            .iter()
            .all(|(k, v)| colour(k) && (1..=footprint).contains(v))
    })
}

#[cfg(test)]
mod plot_marker_tests {
    use super::*;

    #[test]
    fn accepts_legacy_and_visual_plot_markers_with_bounded_offsets() {
        let old = json!({"id":"00000000-0000-4000-8000-000000000001","name":"Fixture",
            "x":0.0,"y":100.0,"universe":2,"address":509,"footprint":4,"channels":{"red":1}});
        let legacy: PlotMarker = serde_json::from_value(old.clone()).unwrap();
        assert!(valid_plot_marker(&legacy));
        assert_eq!(serde_json::to_value(&legacy).unwrap(), old);
        let mut visual = old;
        visual["channels"] = json!({"pan":1,"tiltFine":2});
        visual["pixels"] = json!([{"red":3,"blue":4}]);
        visual["panInvert"] = json!(true);
        visual["tiltInvert"] = json!(false);
        visual["rotationDeg"] = json!(90.0);
        visual["hiddenFromPlot"] = json!(true);
        visual["markerSize"] = json!(35);
        let marker: PlotMarker = serde_json::from_value(visual.clone()).unwrap();
        assert!(valid_plot_marker(&marker));
        assert_eq!(serde_json::to_value(&marker).unwrap(), visual);
        for (key, value) in [
            ("address", json!(510)),
            ("rotationDeg", json!(360.0)),
            ("markerSize", json!(49)),
            ("channels", json!({"panFine":5})),
            ("pixels", json!([{"tilt":1}])),
            ("pixels", json!([{"red":5}])),
            ("pixels", json!(vec![json!({}); 513])),
        ] {
            let mut invalid = visual.clone();
            invalid[key] = value;
            assert!(!valid_plot_marker(
                &serde_json::from_value(invalid).unwrap()
            ));
        }
    }
}

#[tauri::command]
fn publish_plot_v1(state: State<'_, Plot>, layout: PlotLayout) -> Result<(), &'static str> {
    if layout.markers.len() > luma::MAX_FIXTURES
        || layout.devices.len() > 512
        || layout.placements.len() > 768
        || layout.page.as_ref().is_some_and(|page| {
            page.page_index >= 512 || page.asset_id.len() != 36 || page.id.len() != 36
        })
        || layout.placements.iter().any(|p| {
            layout.page.as_ref().is_none_or(|page| page.id != p.page_id)
                || p.target.id.len() != 36
                || !matches!(p.target.kind.as_str(), "fixture" | "device")
                || !(0.0..=1.0).contains(&p.x)
                || !(0.0..=1.0).contains(&p.y)
                || !(0.0..360.0).contains(&p.rotation_deg)
        })
        || layout.devices.iter().any(|d| {
            d.id.len() != 36
                || d.name.len() > 512
                || d.detail.as_ref().is_some_and(|v| v.len() > 1024)
                || d.marker_size.is_some_and(|size| !(4..=48).contains(&size))
                || !(0.0..=100.0).contains(&d.x)
                || !(0.0..=100.0).contains(&d.y)
        })
        || layout.markers.iter().any(|m| !valid_plot_marker(m))
    {
        return Err("Invalid plot");
    }
    let mut state = state.lock().map_err(|_| "Plot unavailable")?;
    if state.layout != layout {
        state.layout = layout;
        state.revision = state.revision.wrapping_add(1);
    }
    Ok(())
}

#[tauri::command]
fn scene_v1(
    scenes: State<'_, Scenes>,
    highlight: State<'_, luma::highlight::Highlight>,
    action: Action,
) -> Result<Value, String> {
    let blocked = matches!(
        &action,
        Action::Arm { .. } | Action::Play { .. } | Action::Record { .. } | Action::Resume { .. }
    );
    highlight.scene_guard(blocked, || scenes.run(action, true))
}
#[tauri::command]
fn highlight_status_v1(
    highlight: State<'_, luma::highlight::Highlight>,
) -> Result<luma::highlight::Status, &'static str> {
    highlight.status()
}
#[tauri::command(rename_all = "camelCase")]
fn highlight_set_pin_v1(
    highlight: State<'_, luma::highlight::Highlight>,
    current_pin: Option<String>,
    new_pin: String,
) -> Result<luma::highlight::Status, &'static str> {
    highlight.set_pin(current_pin.as_deref(), &new_pin)
}
#[tauri::command]
fn highlight_verify_pin_v1(
    highlight: State<'_, luma::highlight::Highlight>,
    pin: String,
) -> Result<bool, &'static str> {
    highlight.verify_pin(&pin)
}
#[tauri::command(rename_all = "camelCase")]
fn highlight_arm_v1(
    highlight: State<'_, luma::highlight::Highlight>,
    scenes: State<'_, Scenes>,
    pin: String,
    source_ip: String,
    destination: String,
    priority: u8,
) -> Result<luma::highlight::Status, &'static str> {
    highlight.arm(&pin, &source_ip, &destination, priority, || {
        scenes
            .run(Action::Status, true)
            .is_ok_and(|s| s["phase"] == "idle" && s["armed"].is_null())
    })
}
#[tauri::command(rename_all = "camelCase")]
fn highlight_selection_v1(
    highlight: State<'_, luma::highlight::Highlight>,
    store: State<'_, ProjectStore>,
    project: ProjectV1,
    selected_ids: Vec<String>,
) -> Result<luma::highlight::Status, &'static str> {
    if store.validate_live_project(&project).is_err() {
        let _ = highlight.disable();
        return Err("Project patch validation failed");
    }
    highlight.selection(&project, &selected_ids)
}
#[tauri::command]
fn highlight_disable_v1(
    highlight: State<'_, luma::highlight::Highlight>,
) -> Result<luma::highlight::Status, &'static str> {
    highlight.disable()
}

#[tauri::command]
fn web_info_v1(host: State<'_, Result<WebHost, String>>) -> Result<Value, String> {
    host.inner()
        .as_ref()
        .map(|h| json!({"url":h.url,"token":h.token}))
        .map_err(Clone::clone)
}

#[tauri::command]
fn web_sign_in_link_v1(host: State<'_, Result<WebHost, String>>) -> Result<String, String> {
    host.inner().as_ref().map_err(Clone::clone)?.sign_in_link()
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ReadProjectPdfInput {
    asset_id: String,
}

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct ProjectInput {
    project: ProjectV1,
}

#[tauri::command]
async fn import_pdf_v1(
    store: State<'_, ProjectStore>,
) -> Result<FileCommandResultV1<ImportPdfValue>, ProjectErrorV1> {
    let Some(file) = rfd::AsyncFileDialog::new()
        .add_filter("PDF plan", &["pdf"])
        .pick_file()
        .await
    else {
        return Ok(FileCommandResultV1::Cancelled);
    };
    let store = store.inner().clone();
    match tauri::async_runtime::spawn_blocking(move || import_pdf_from_path(file.path(), &store))
        .await
    {
        Ok(Ok((asset, pages))) => Ok(FileCommandResultV1::Ok {
            value: ImportPdfValue { asset, pages },
        }),
        Ok(Err(error)) => Ok(FileCommandResultV1::Error { error }),
        Err(_) => Ok(FileCommandResultV1::Error {
            error: ProjectErrorV1 {
                code: ProjectErrorCodeV1::Io,
                message: "The local PDF import could not be completed.".to_owned(),
                issues: None,
            },
        }),
    }
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct ImportPdfValue {
    asset: PdfAssetV1,
    pages: Vec<PlanPageV1>,
}

#[tauri::command]
async fn open_project_v1(
    store: State<'_, ProjectStore>,
    highlight: State<'_, luma::highlight::Highlight>,
) -> Result<FileCommandResultV1<OpenProjectValue>, ProjectErrorV1> {
    let _ = highlight.disable();
    let Some(file) = rfd::AsyncFileDialog::new()
        .add_filter("Luma project", &["luma"])
        .pick_file()
        .await
    else {
        return Ok(FileCommandResultV1::Cancelled);
    };
    let store = store.inner().clone();
    match tauri::async_runtime::spawn_blocking(move || store.open(file.path())).await {
        Ok(Ok(project)) => Ok(FileCommandResultV1::Ok {
            value: OpenProjectValue { project },
        }),
        Ok(Err(error)) => Ok(FileCommandResultV1::Error { error }),
        Err(_) => Ok(FileCommandResultV1::Error {
            error: ProjectErrorV1 {
                code: ProjectErrorCodeV1::Io,
                message: "The local project could not be opened.".to_owned(),
                issues: None,
            },
        }),
    }
}

#[tauri::command(rename_all = "camelCase")]
fn new_show_v1(
    store: State<'_, ProjectStore>,
    highlight: State<'_, luma::highlight::Highlight>,
    allow_discard: bool,
) -> Result<(), ProjectErrorV1> {
    let _ = highlight.disable();
    store.new_show(allow_discard)
}

#[derive(serde::Serialize)]
struct OpenProjectValue {
    project: ProjectV1,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct RecentProjectValue {
    project: ProjectV1,
    file_name: String,
}

#[tauri::command]
async fn restore_recent_project_v1(
    store: State<'_, ProjectStore>,
    highlight: State<'_, luma::highlight::Highlight>,
) -> Result<FileCommandResultV1<RecentProjectValue>, ProjectErrorV1> {
    let _ = highlight.disable();
    let store = store.inner().clone();
    Ok(
        match tauri::async_runtime::spawn_blocking(move || store.restore_recent()).await {
            Ok(Ok(Some((project, file_name)))) => FileCommandResultV1::Ok {
                value: RecentProjectValue { project, file_name },
            },
            Ok(Ok(None)) => FileCommandResultV1::Cancelled,
            Ok(Err(error)) => FileCommandResultV1::Error { error },
            Err(_) => FileCommandResultV1::Error {
                error: ProjectErrorV1 {
                    code: ProjectErrorCodeV1::Io,
                    message:
                        "The last project could not be reopened. Open a project from the File menu."
                            .into(),
                    issues: None,
                },
            },
        },
    )
}

#[tauri::command(rename_all = "camelCase")]
async fn read_project_pdf_v1(
    store: State<'_, ProjectStore>,
    input: ReadProjectPdfInput,
) -> Result<tauri::ipc::Response, ProjectErrorV1> {
    let store = store.inner().clone();
    let asset_id = input.asset_id;
    tauri::async_runtime::spawn_blocking(move || {
        store.read_pdf(&asset_id).map(tauri::ipc::Response::new)
    })
    .await
    .map_err(|_| ProjectErrorV1 {
        code: ProjectErrorCodeV1::AssetUnavailable,
        message: "The local PDF asset could not be read.".to_owned(),
        issues: None,
    })?
}

#[tauri::command(rename_all = "camelCase")]
async fn save_project_v1(
    store: State<'_, ProjectStore>,
    input: ProjectInput,
) -> Result<FileCommandResultV1<SaveProjectValue>, ProjectErrorV1> {
    let current = match store.current_path() {
        Ok(path) => path,
        Err(error) => return Ok(FileCommandResultV1::Error { error }),
    };
    let path = if let Some(path) = current {
        path
    } else {
        let Some(file) = rfd::AsyncFileDialog::new()
            .add_filter("Luma project", &["luma"])
            .set_file_name("Venue.luma")
            .save_file()
            .await
        else {
            return Ok(FileCommandResultV1::Cancelled);
        };
        with_luma_extension(file.path())
    };
    Ok(save_project_to(store.inner().clone(), input.project, path, true).await)
}

#[tauri::command(rename_all = "camelCase")]
async fn export_project_v1(
    store: State<'_, ProjectStore>,
    input: ProjectInput,
) -> Result<FileCommandResultV1<SaveProjectValue>, ProjectErrorV1> {
    let Some(file) = rfd::AsyncFileDialog::new()
        .add_filter("Luma project", &["luma"])
        .set_file_name("Venue.luma")
        .save_file()
        .await
    else {
        return Ok(FileCommandResultV1::Cancelled);
    };
    Ok(save_project_to(
        store.inner().clone(),
        input.project,
        with_luma_extension(file.path()),
        false,
    )
    .await)
}

async fn save_project_to(
    store: ProjectStore,
    project: ProjectV1,
    path: std::path::PathBuf,
    update_location: bool,
) -> FileCommandResultV1<SaveProjectValue> {
    match tauri::async_runtime::spawn_blocking(move || {
        store
            .save_to(&path, &project, update_location)
            .map(|()| path)
    })
    .await
    {
        Ok(Ok(path)) => FileCommandResultV1::Ok {
            value: SaveProjectValue {
                file_name: path
                    .file_name()
                    .map(|name| name.to_string_lossy().into_owned())
                    .unwrap_or_else(|| "Venue.luma".to_owned()),
            },
        },
        Ok(Err(error)) => FileCommandResultV1::Error { error },
        Err(_) => FileCommandResultV1::Error {
            error: ProjectErrorV1 {
                code: ProjectErrorCodeV1::WriteFailed,
                message: "The local project could not be saved.".to_owned(),
                issues: None,
            },
        },
    }
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct SaveProjectValue {
    file_name: String,
}

fn with_luma_extension(path: &std::path::Path) -> std::path::PathBuf {
    if path
        .extension()
        .is_some_and(|ext| ext.eq_ignore_ascii_case("luma"))
    {
        path.to_path_buf()
    } else {
        path.with_extension("luma")
    }
}

#[tauri::command]
async fn preview_show_v1() -> Result<Option<luma::importers::show::Show>, &'static str> {
    let Some(file) = rfd::AsyncFileDialog::new()
        .add_filter("MA2 XML, MVR or GDTF", &["xml", "mvr", "gdtf"])
        .pick_file()
        .await
    else {
        return Ok(None);
    };
    tauri::async_runtime::spawn_blocking(move || luma::importers::show::read(file.path()).map(Some))
        .await
        .map_err(|_| "Cannot read show file.")?
}

#[tauri::command]
async fn preview_profile_batch_v1(
) -> Result<Option<luma::importers::show::ProfileBatch>, &'static str> {
    let Some(files) = rfd::AsyncFileDialog::new()
        .add_filter("MA2 fixture type XML or GDTF", &["xml", "gdtf"])
        .pick_files()
        .await
    else {
        return Ok(None);
    };
    let paths: Vec<_> = files.iter().map(|file| file.path().to_path_buf()).collect();
    tauri::async_runtime::spawn_blocking(move || {
        luma::importers::show::read_profile_batch(&paths).map(Some)
    })
    .await
    .map_err(|_| "Cannot read fixture type files.")?
}

#[tauri::command]
async fn preview_dmxlan_v1() -> Result<Option<luma::importers::Preview>, &'static str> {
    let Some(file) = rfd::AsyncFileDialog::new()
        .add_filter("dmXLAN", &["dxl"])
        .pick_file()
        .await
    else {
        return Ok(None);
    };
    tauri::async_runtime::spawn_blocking(move || {
        luma::importers::read_project(file.path()).map(Some)
    })
    .await
    .map_err(|_| "read_failed")?
}

#[tauri::command]
fn start_input_v1(
    monitor: State<'_, Arc<Monitor>>,
    address: String,
    universes: Vec<u16>,
    multicast: Option<bool>,
    multicast_interface: Option<String>,
) -> Result<(), &'static str> {
    monitor.start_on(
        &address,
        &universes,
        multicast.unwrap_or(false),
        multicast_interface.as_deref().unwrap_or("0.0.0.0"),
    )
}

#[tauri::command]
fn read_input_diagnostics_v1(
    monitor: State<'_, Arc<Monitor>>,
) -> Result<luma::sacn::ReceiveDiagnostics, &'static str> {
    monitor.diagnostics()
}

#[tauri::command]
fn read_input_sources_v1(
    monitor: State<'_, Arc<Monitor>>,
    universe: u16,
) -> Result<Vec<luma::sacn::SourceSample>, &'static str> {
    if !(1..=63999).contains(&universe) {
        return Err("invalid_universe");
    }
    monitor.sources(universe)
}

#[tauri::command]
fn read_input_v1(monitor: State<'_, Arc<Monitor>>) -> Result<Vec<Frame>, &'static str> {
    monitor.poll()
}

#[tauri::command]
fn stop_input_v1(monitor: State<'_, Arc<Monitor>>) {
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
    let monitor = Arc::new(Monitor::default());
    let scenes = Scenes::new(monitor.clone());
    let plot = Plot::default();
    let builder = tauri::Builder::default()
        .manage(monitor.clone())
        .manage(scenes.clone())
        .manage(plot.clone())
        .setup(move |app|{
            let assets=app.asset_resolver();
            let project_store = app.path().app_local_data_dir().ok()
                .map(|dir| ProjectStore::with_recent_file(dir.join("recent-project.json")))
                .unwrap_or_default().with_scenes(scenes.clone());
            let web_store = project_store.clone();
            app.manage(project_store);
            app.manage(luma::highlight::Highlight::new(app.path().app_local_data_dir().ok().map(|p|p.join("highlight-pin.json")), app.state::<Arc<Monitor>>().inner().clone()));
            let pdf_state = plot.clone();
            let host=WebHost::start(move |name|assets.get(name.to_owned()).map(|asset|(asset.mime_type,asset.bytes)),move |value|{
                if matches!(value, MonitorRoute::Levels) {
                    let revision=plot.lock().map_err(|_|"Plot unavailable")?.revision;
                    return Ok(json!({"revision":revision,"frames":monitor.poll().map_err(|_|"Monitor unavailable")?}));
                }
                if matches!(value, MonitorRoute::Plot) {
                    let state=plot.lock().map_err(|_|"Plot unavailable")?;
                    let markers: Vec<_> = state.layout.markers.iter().filter(|m| m.footprint.is_some()).collect();
                    return Ok(json!({"markers":markers,"frames":monitor.poll().map_err(|_|"Monitor unavailable")?}));
                }
                let state=plot.lock().map_err(|_|"Plot unavailable")?;
                Ok(json!({"revision":state.revision,"layout":state.layout}))
            }, move |asset_id| {
                let state = pdf_state.lock().ok()?;
                if state.layout.page.as_ref()?.asset_id != asset_id { return None; }
                web_store.read_bounded_pdf(asset_id, 32 * 1024 * 1024).ok()
            });
            app.manage(host);
            Ok(())
        })
        .on_window_event(|window,event|{
            if matches!(event,tauri::WindowEvent::Destroyed){
                let _=window.state::<luma::highlight::Highlight>().disable();
                let _=window.state::<Scenes>().run(Action::Disarm,true);
            }
        })
        .on_page_load(|webview, payload| {
            if matches!(payload.event(), tauri::webview::PageLoadEvent::Started) {
                let _=webview.state::<luma::highlight::Highlight>().disable();
                let _=webview.state::<Scenes>().run(Action::Disarm,true);
                webview.state::<Arc<Monitor>>().stop();
            }
        });
    #[cfg(feature = "smoke")]
    let builder = builder.invoke_handler(tauri::generate_handler![
        workspace_v1,
        web_info_v1,
        web_sign_in_link_v1,
        scene_v1,
        highlight_status_v1,
        highlight_set_pin_v1,
        highlight_verify_pin_v1,
        highlight_arm_v1,
        highlight_selection_v1,
        highlight_disable_v1,
        publish_plot_v1,
        import_pdf_v1,
        open_project_v1,
        new_show_v1,
        restore_recent_project_v1,
        read_project_pdf_v1,
        save_project_v1,
        export_project_v1,
        preview_dmxlan_v1,
        preview_show_v1,
        preview_profile_batch_v1,
        start_input_v1,
        read_input_v1,
        read_input_sources_v1,
        read_input_diagnostics_v1,
        stop_input_v1,
        smoke_ready
    ]);
    #[cfg(not(feature = "smoke"))]
    let builder = builder.invoke_handler(tauri::generate_handler![
        workspace_v1,
        web_info_v1,
        web_sign_in_link_v1,
        scene_v1,
        highlight_status_v1,
        highlight_set_pin_v1,
        highlight_verify_pin_v1,
        highlight_arm_v1,
        highlight_selection_v1,
        highlight_disable_v1,
        publish_plot_v1,
        import_pdf_v1,
        open_project_v1,
        new_show_v1,
        restore_recent_project_v1,
        read_project_pdf_v1,
        save_project_v1,
        export_project_v1,
        preview_dmxlan_v1,
        preview_show_v1,
        preview_profile_batch_v1,
        start_input_v1,
        read_input_v1,
        read_input_sources_v1,
        read_input_diagnostics_v1,
        stop_input_v1
    ]);
    builder
        .run(tauri::generate_context!())
        .expect("failed to start Luma");
}
