use serde_json::{json, Value};
use std::env;
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;

struct SidecarProcess {
    program_id: String,
    child: Child,
    stdin: ChildStdin,
    stdout: BufReader<ChildStdout>,
}

pub struct SidecarManager {
    proc: Mutex<Option<SidecarProcess>>,
    next_id: AtomicU64,
}

impl Default for SidecarManager {
    fn default() -> Self {
        Self {
            proc: Mutex::new(None),
            next_id: AtomicU64::new(1),
        }
    }
}

impl SidecarManager {
    pub fn new() -> Self {
        Self::default()
    }

    fn resolve_command() -> Result<(String, Command), String> {
        // 1. Em produção: procura binário PyInstaller empacotado ao lado do executável
        if let Ok(exe_path) = env::current_exe() {
            if let Some(dir) = exe_path.parent() {
                let bin_name = if cfg!(target_os = "windows") {
                    "gps-bridge.exe"
                } else {
                    "gps-bridge"
                };
                let bundled = dir.join(bin_name);
                if bundled.exists() {
                    let prog = bundled.to_string_lossy().to_string();
                    return Ok((prog.clone(), Command::new(bundled)));
                }
            }
        }

        // 2. Em desenvolvimento: localiza sidecar/gps_bridge.py
        let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        let project_root = manifest_dir
            .parent()
            .ok_or_else(|| "Diretório raiz do projeto não encontrado".to_string())?;
        let sidecar_dir = project_root.join("sidecar");
        let script_path = sidecar_dir.join("gps_bridge.py");

        if !script_path.exists() {
            return Err(format!(
                "Script sidecar não encontrado em {}",
                script_path.display()
            ));
        }

        // Usa .venv local se existir; caso contrário usa python3 / python do sistema
        let venv_python = if cfg!(target_os = "windows") {
            sidecar_dir.join(".venv").join("Scripts").join("python.exe")
        } else {
            sidecar_dir.join(".venv").join("bin").join("python3")
        };

        let python_bin = if venv_python.exists() {
            venv_python.to_string_lossy().to_string()
        } else if cfg!(target_os = "windows") {
            "python".to_string()
        } else {
            "python3".to_string()
        };

        let mut cmd = Command::new(&python_bin);
        cmd.arg("-u").arg(&script_path);
        Ok((python_bin, cmd))
    }

    fn spawn_process() -> Result<SidecarProcess, String> {
        let (program_id, mut cmd) = Self::resolve_command()?;
        cmd.stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit());

        #[cfg(target_os = "windows")]
        {
            use std::os::windows::process::CommandExt;
            const CREATE_NO_WINDOW: u32 = 0x08000000;
            cmd.creation_flags(CREATE_NO_WINDOW);
        }

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("Falha ao iniciar o sidecar Python: {e}"))?;

        let stdin = child
            .stdin
            .take()
            .ok_or_else(|| "Não foi possível abrir stdin do sidecar".to_string())?;
        let stdout = child
            .stdout
            .take()
            .ok_or_else(|| "Não foi possível abrir stdout do sidecar".to_string())?;

        Ok(SidecarProcess {
            program_id,
            child,
            stdin,
            stdout: BufReader::new(stdout),
        })
    }

    pub fn request(&self, method: &str, params: Value) -> Result<Value, String> {
        let mut guard = self
            .proc
            .lock()
            .map_err(|_| "Mutex do sidecar corrompido".to_string())?;

        let desired_prog = Self::resolve_command().map(|(id, _)| id).ok();

        // Reinicia automaticamente se o processo morreu OU se .venv foi criado depois da abertura do app
        let needs_respawn = match guard.as_mut() {
            None => true,
            Some(p) => {
                let exited = !matches!(p.child.try_wait(), Ok(None));
                let prog_changed = desired_prog
                    .as_ref()
                    .is_some_and(|want| want != &p.program_id);
                exited || prog_changed
            }
        };

        if needs_respawn {
            if let Some(mut old) = guard.take() {
                let _ = old
                    .stdin
                    .write_all(b"{\"id\":0,\"method\":\"shutdown\",\"params\":{}}\n");
                let _ = old.stdin.flush();
                let _ = old.child.kill();
                let _ = old.child.wait();
            }
            *guard = Some(Self::spawn_process()?);
        }

        let proc = guard.as_mut().unwrap();
        let req_id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let payload = json!({
            "id": req_id,
            "method": method,
            "params": params,
        });

        let mut line = serde_json::to_string(&payload)
            .map_err(|e| format!("Erro ao serializar JSON: {e}"))?;
        line.push('\n');

        proc.stdin
            .write_all(line.as_bytes())
            .and_then(|_| proc.stdin.flush())
            .map_err(|e| format!("Falha ao escrever no sidecar: {e}"))?;

        let mut resp_line = String::new();
        let bytes = proc
            .stdout
            .read_line(&mut resp_line)
            .map_err(|e| format!("Falha ao ler resposta do sidecar: {e}"))?;

        if bytes == 0 {
            *guard = None;
            return Err("O sidecar encerrou inesperadamente.".to_string());
        }

        let parsed: Value = serde_json::from_str(&resp_line)
            .map_err(|e| format!("Resposta JSON inválida do sidecar: {e}"))?;

        Ok(parsed.get("result").cloned().unwrap_or(parsed))
    }

    pub fn shutdown_cleanly(&self) {
        if let Ok(mut guard) = self.proc.lock() {
            if let Some(mut proc) = guard.take() {
                let shutdown_msg = "{\"id\":0,\"method\":\"shutdown\",\"params\":{}}\n";
                let _ = proc.stdin.write_all(shutdown_msg.as_bytes());
                let _ = proc.stdin.flush();
                let _ = proc.child.kill();
                let _ = proc.child.wait();
            }
        }
    }
}

impl Drop for SidecarManager {
    fn drop(&mut self) {
        self.shutdown_cleanly();
    }
}
