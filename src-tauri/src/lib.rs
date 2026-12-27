mod sidecar;

use serde_json::{json, Value};
use sidecar::SidecarManager;
use std::fs;
use std::path::PathBuf;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, RunEvent, State};

fn validate_coordinates(lat: f64, lng: f64) -> Result<(), String> {
    if !lat.is_finite() || !(-90.0..=90.0).contains(&lat) {
        return Err(format!(
            "Latitude inválida ({lat}). Deve estar entre -90 e 90."
        ));
    }
    if !lng.is_finite() || !(-180.0..=180.0).contains(&lng) {
        return Err(format!(
            "Longitude inválida ({lng}). Deve estar entre -180 e 180."
        ));
    }
    Ok(())
}

fn validate_device_id(device_id: &str) -> Result<(), String> {
    if device_id.is_empty() || device_id.len() > 128 {
        return Err("Identificador de dispositivo inválido.".to_string());
    }
    let valid = device_id
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, ':' | '-' | '_' | '.'));
    if !valid {
        return Err("Identificador de dispositivo contém caracteres não permitidos.".to_string());
    }
    Ok(())
}

fn favorites_file_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("Não foi possível resolver diretório de configuração: {e}"))?;
    fs::create_dir_all(&dir)
        .map_err(|e| format!("Falha ao criar diretório de configuração: {e}"))?;
    Ok(dir.join("favorites.json"))
}

#[tauri::command]
fn get_favorites_path(app: AppHandle) -> Result<String, String> {
    let path = favorites_file_path(&app)?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
fn load_favorites(app: AppHandle) -> Result<Option<Value>, String> {
    let path = favorites_file_path(&app)?;
    if !path.exists() {
        return Ok(None);
    }
    let raw = fs::read_to_string(&path)
        .map_err(|e| format!("Erro ao ler favoritos em {}: {e}", path.display()))?;
    let parsed: Value = serde_json::from_str(&raw)
        .map_err(|e| format!("Arquivo de favoritos corrompido: {e}"))?;
    Ok(Some(parsed))
}

#[tauri::command]
fn save_favorites(favorites: Value, app: AppHandle) -> Result<String, String> {
    if !favorites.is_array() {
        return Err("Formato inválido para lista de favoritos.".to_string());
    }
    let path = favorites_file_path(&app)?;
    let pretty = serde_json::to_string_pretty(&favorites)
        .map_err(|e| format!("Erro ao serializar favoritos: {e}"))?;
    let tmp_path = path.with_extension("json.tmp");
    fs::write(&tmp_path, pretty)
        .map_err(|e| format!("Erro ao gravar favoritos temporários: {e}"))?;
    fs::rename(&tmp_path, &path)
        .map_err(|e| format!("Erro ao salvar favoritos em {}: {e}", path.display()))?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
fn bridge_health(manager: State<'_, SidecarManager>) -> Result<Value, String> {
    manager.request("health", json!({}))
}

#[tauri::command]
fn list_devices(manager: State<'_, SidecarManager>) -> Result<Value, String> {
    manager.request("list_devices", json!({}))
}

#[tauri::command]
fn set_location(
    device_id: String,
    lat: f64,
    lng: f64,
    manager: State<'_, SidecarManager>,
) -> Result<Value, String> {
    validate_device_id(&device_id)?;
    validate_coordinates(lat, lng)?;
    manager.request(
        "set_location",
        json!({
            "device_id": device_id,
            "lat": lat,
            "lng": lng,
        }),
    )
}

#[tauri::command]
fn set_location_multi(
    device_ids: Vec<String>,
    lat: f64,
    lng: f64,
    manager: State<'_, SidecarManager>,
) -> Result<Value, String> {
    if device_ids.is_empty() {
        return Err("Nenhum dispositivo selecionado.".to_string());
    }
    validate_coordinates(lat, lng)?;
    for id in &device_ids {
        validate_device_id(id)?;
    }

    let mut results = Vec::with_capacity(device_ids.len());
    let mut errors = Vec::new();

    for id in device_ids {
        match manager.request(
            "set_location",
            json!({
                "device_id": id,
                "lat": lat,
                "lng": lng,
            }),
        ) {
            Ok(val) => {
                if val.get("ok").and_then(Value::as_bool) == Some(false) {
                    if let Some(err_str) = val.get("error").and_then(Value::as_str) {
                        errors.push(format!("{id}: {err_str}"));
                    }
                }
                results.push(val);
            }
            Err(e) => errors.push(format!("{id}: {e}")),
        }
    }

    Ok(json!({
        "ok": errors.is_empty(),
        "lat": lat,
        "lng": lng,
        "results": results,
        "error": if errors.is_empty() { Value::Null } else { Value::String(errors.join(" | ")) }
    }))
}

#[tauri::command]
fn clear_location(
    device_id: Option<String>,
    manager: State<'_, SidecarManager>,
) -> Result<Value, String> {
    if let Some(ref id) = device_id {
        validate_device_id(id)?;
    }
    manager.request(
        "clear_location",
        json!({
            "device_id": device_id,
        }),
    )
}

fn focus_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn setup_system_tray(app: &AppHandle) -> Result<(), Box<dyn std::error::Error>> {
    let show_item = MenuItem::with_id(app, "show", "Abrir PinPoint GPS", true, None::<&str>)?;
    let toggle_route_item = MenuItem::with_id(
        app,
        "toggle_route",
        "Pausar / Retomar Trajeto",
        true,
        None::<&str>,
    )?;
    let restore_item = MenuItem::with_id(
        app,
        "restore_gps",
        "Restaurar GPS Original",
        true,
        None::<&str>,
    )?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "quit", "Sair", true, None::<&str>)?;

    let menu = Menu::with_items(
        app,
        &[
            &show_item,
            &sep,
            &toggle_route_item,
            &restore_item,
            &sep,
            &quit_item,
        ],
    )?;

    let tray_icon = tauri::image::Image::new(include_bytes!("../icons/tray-icon.rgba"), 88, 88);

    let _tray = TrayIconBuilder::new()
        .icon(tray_icon)
        .menu(&menu)
        .tooltip("PinPoint GPS")
        .show_menu_on_left_click(true)
        .on_menu_event(|app_handle, event| match event.id.as_ref() {
            "show" => {
                focus_main_window(app_handle);
            }
            "toggle_route" => {
                let _ = app_handle.emit("tray://toggle-route", ());
            }
            "restore_gps" => {
                let manager = app_handle.state::<SidecarManager>();
                let _ = manager.request("clear_location", json!({ "device_id": Value::Null }));
                let _ = app_handle.emit("tray://restore-gps", ());
            }
            "quit" => {
                let manager = app_handle.state::<SidecarManager>();
                manager.shutdown_cleanly();
                app_handle.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let _ = tray;
            }
        })
        .build(app)?;
    Ok(())
}

#[cfg(target_os = "macos")]
fn set_macos_dock_name(name: &str) {
    use std::ffi::CString;

    #[repr(C)]
    struct ProcessSerialNumber {
        high_long_of_psn: u32,
        low_long_of_psn: u32,
    }

    #[link(name = "ApplicationServices", kind = "framework")]
    extern "C" {
        fn GetCurrentProcess(psn: *mut ProcessSerialNumber) -> i32;
        fn CPSSetProcessName(psn: *const ProcessSerialNumber, procname: *const i8) -> i32;
    }

    if let Ok(c_name) = CString::new(name) {
        unsafe {
            let mut psn = ProcessSerialNumber {
                high_long_of_psn: 0,
                low_long_of_psn: 0,
            };
            if GetCurrentProcess(&mut psn) == 0 {
                let _ = CPSSetProcessName(&psn, c_name.as_ptr());
            }
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .manage(SidecarManager::new())
        .setup(|app| {
            #[cfg(target_os = "macos")]
            set_macos_dock_name("PinPoint GPS");

            if let Err(err) = setup_system_tray(app.handle()) {
                eprintln!("Aviso: falha ao inicializar ícone da barra de menus: {err}");
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            bridge_health,
            list_devices,
            set_location,
            set_location_multi,
            clear_location,
            get_favorites_path,
            load_favorites,
            save_favorites
        ])
        .build(tauri::generate_context!())
        .expect("Erro ao inicializar o aplicativo Tauri");

    app.run(|app_handle, event| {
        if matches!(event, RunEvent::Exit) {
            let manager = app_handle.state::<SidecarManager>();
            manager.shutdown_cleanly();
        }
    });
}
