#!/usr/bin/env python3
"""
GeoPulse Studio — Sidecar Python Bridge (Async JSON-RPC via stdin/stdout)
Compatível com macOS, Windows e Linux.
Suporta:
  - iOS real via pymobiledevice3 (async usbmux + sessão DVT persistente via tunneld, userspace sem root ou native)
  - Android via adb
  - Dispositivo virtual integrado para testes
"""

from __future__ import annotations

import asyncio
import contextlib
import importlib.util
import inspect
import json
import platform
import shutil
import subprocess
import sys
import time
from dataclasses import dataclass
from typing import Any, Dict, List, Optional


@dataclass
class IosDvtSession:
    udid: str
    transport: str
    stack: contextlib.AsyncExitStack
    loc_sim: Any
    own_rsd: Optional[Any] = None

    async def set_coords(self, lat: float, lng: float) -> None:
        res = self.loc_sim.set(lat, lng)
        if inspect.isawaitable(res):
            await res

    async def clear_and_close(self) -> None:
        try:
            res = self.loc_sim.clear()
            if inspect.isawaitable(res):
                await res
        except Exception:
            pass
        try:
            await self.stack.aclose()
        except Exception:
            pass
        if self.own_rsd is not None:
            with contextlib.suppress(Exception):
                close_res = self.own_rsd.close()
                if inspect.isawaitable(close_res):
                    await close_res


class GPSBridge:
    def __init__(self) -> None:
        self.active_devices: Dict[str, Dict[str, Any]] = {}
        self.ios_sessions: Dict[str, IosDvtSession] = {}
        self.mock_state: Dict[str, Any] = {
            "lat": -23.55052,
            "lng": -46.633308,
            "spoofing": False,
            "updated_at": None,
        }
        self.has_pmd3 = importlib.util.find_spec("pymobiledevice3") is not None
        self.pmd3_cli = shutil.which("pymobiledevice3")
        self.adb_cli = shutil.which("adb")

    def health(self) -> Dict[str, Any]:
        return {
            "ok": True,
            "os": platform.system().lower(),
            "python": platform.python_version(),
            "executable": sys.executable,
            "pymobiledevice3_installed": bool(self.has_pmd3 or self.pmd3_cli),
            "adb_installed": bool(self.adb_cli),
            "active_spoof_count": len(self.active_devices),
        }

    async def list_devices(self) -> Dict[str, Any]:
        devices: List[Dict[str, Any]] = []

        # 1. iOS devices via pymobiledevice3 (suporta API async moderna e legada)
        if self.has_pmd3:
            try:
                from pymobiledevice3.lockdown import create_using_usbmux  # type: ignore
                from pymobiledevice3.usbmux import list_devices as usbmux_list  # type: ignore

                raw_list = usbmux_list()
                mux_devices = await raw_list if inspect.isawaitable(raw_list) else raw_list

                grouped: Dict[str, List[str]] = {}
                for dev in mux_devices:
                    udid = getattr(dev, "serial", "") or str(dev)
                    conn = str(getattr(dev, "connection_type", "") or "").upper()
                    if not conn:
                        conn = "USB" if getattr(dev, "is_usb", True) else "Wi-Fi"
                    elif conn == "NETWORK":
                        conn = "Wi-Fi"
                    grouped.setdefault(udid, [])
                    if conn not in grouped[udid]:
                        grouped[udid].append(conn)

                for udid, conns in grouped.items():
                    # Prioriza exibir USB primeiro
                    conns_sorted = sorted(conns, key=lambda c: 0 if c == "USB" else 1)
                    conn_label = " + ".join(conns_sorted)
                    dev_name = f"iPhone / iPad ({udid[:8]}…)"
                    note = "Modo Desenvolvedor pronto (túnel automático sem sudo ou via tunneld)"

                    try:
                        pref_conn = "USB" if "USB" in conns else None
                        ld_coro = create_using_usbmux(
                            serial=udid, autopair=False, connection_type=pref_conn
                        )
                        ld = await ld_coro if inspect.isawaitable(ld_coro) else ld_coro
                        async with contextlib.AsyncExitStack() as stack:
                            if hasattr(ld, "__aenter__"):
                                ld = await stack.enter_async_context(ld)
                            elif hasattr(ld, "__enter__"):
                                ld = stack.enter_context(ld)
                            friendly = (
                                getattr(ld, "all_values", {}).get("DeviceName")
                                or getattr(ld, "display_name", None)
                                or "iPhone"
                            )
                            model = getattr(ld, "display_name", "")
                            ios_ver = getattr(ld, "product_version", "")
                            suffix_parts = [p for p in [model, f"iOS {ios_ver}" if ios_ver else ""] if p]
                            if suffix_parts:
                                dev_name = f"{friendly} — {' • '.join(suffix_parts)}"
                            else:
                                dev_name = str(friendly)
                    except Exception:
                        pass

                    devices.append(
                        {
                            "id": f"ios:{udid}",
                            "raw_id": udid,
                            "name": dev_name,
                            "platform": "ios",
                            "connection": conn_label,
                            "status": "ready",
                            "note": note,
                        }
                    )
            except Exception as exc:
                devices.append(
                    {
                        "id": "ios:diagnostic",
                        "raw_id": "",
                        "name": "Diagnóstico iOS (usbmux)",
                        "platform": "ios",
                        "connection": "USB",
                        "status": "warning",
                        "note": f"Erro ao consultar usbmuxd: {exc}",
                    }
                )

        # 2. Android devices via ADB
        if self.adb_cli:
            try:
                proc = await asyncio.to_thread(
                    subprocess.run,
                    [self.adb_cli, "devices", "-l"],
                    capture_output=True,
                    text=True,
                    timeout=3,
                    check=False,
                )
                for line in proc.stdout.splitlines()[1:]:
                    line = line.strip()
                    if not line or "offline" in line:
                        continue
                    parts = line.split()
                    if len(parts) >= 2 and parts[1] == "device":
                        serial = parts[0]
                        model = "Android"
                        for token in parts[2:]:
                            if token.startswith("model:"):
                                model = token.split(":", 1)[1].replace("_", " ")
                        devices.append(
                            {
                                "id": f"android:{serial}",
                                "raw_id": serial,
                                "name": f"{model} ({serial})",
                                "platform": "android",
                                "connection": "ADB",
                                "status": "ready",
                                "note": "Requer Mock Location habilitado nas Opções do Desenvolvedor",
                            }
                        )
            except Exception:
                pass

        # 3. Dispositivo virtual integrado (sempre por último, para priorizar aparelhos físicos)
        devices.append(
            {
                "id": "mock:iphone-virtual",
                "raw_id": "iphone-virtual",
                "name": "iPhone 16 Pro — Simulador Virtual",
                "platform": "mock",
                "connection": "Virtual",
                "status": "ready",
                "note": "Ambiente virtual para testar rotas, GPX e joystick sem afetar o aparelho real",
            }
        )

        return {"ok": True, "devices": devices, "capabilities": self.health()}

    async def set_location(self, device_id: str, lat: float, lng: float) -> Dict[str, Any]:
        ts = time.time()
        if device_id.startswith("mock:"):
            self.mock_state = {
                "lat": lat,
                "lng": lng,
                "spoofing": True,
                "updated_at": ts,
            }
            self.active_devices[device_id] = {"platform": "mock", "lat": lat, "lng": lng}
            return {
                "ok": True,
                "device_id": device_id,
                "lat": lat,
                "lng": lng,
                "mode": "virtual",
                "message": f"Coordenadas virtuais aplicadas ({lat:.6f}, {lng:.6f})",
            }

        if device_id.startswith("ios:"):
            udid = device_id.split(":", 1)[1]
            return await self._set_ios_location(device_id, udid, lat, lng)

        if device_id.startswith("android:"):
            serial = device_id.split(":", 1)[1]
            return await self._set_android_location(device_id, serial, lat, lng)

        return {"ok": False, "error": f"Plataforma desconhecida para '{device_id}'."}

    async def _open_ios_session(self, udid: str) -> IosDvtSession:
        from pymobiledevice3.services.dvt.instruments.dvt_provider import DvtProvider  # type: ignore
        from pymobiledevice3.services.dvt.instruments.location_simulation import (  # type: ignore
            LocationSimulation,
        )

        rsd = None
        own_rsd = None
        transport = "unknown"

        # 1) Tenta usar tunneld caso o usuário já tenha iniciado 'sudo pymobiledevice3 remote tunneld'
        with contextlib.suppress(Exception):
            from pymobiledevice3.tunneld.api import get_tunneld_device_by_udid  # type: ignore

            cand = await get_tunneld_device_by_udid(udid)
            if cand is not None:
                rsd = cand
                own_rsd = cand
                transport = "tunneld"

        # 2) Tenta túnel userspace embutido (NÃO requer sudo/root no iOS 17.4+ / iOS 27+)
        if rsd is None:
            with contextlib.suppress(Exception):
                from pymobiledevice3.remote import userspace_tunnel  # type: ignore

                rsd = await userspace_tunnel.establish_userspace_rsd(
                    serial=udid, remotepairing_fallback=False
                )
                transport = "userspace"

        # 3) Em macOS, fallback para túnel nativo (remoted) sem root
        if rsd is None and platform.system() == "Darwin":
            with contextlib.suppress(Exception):
                from pymobiledevice3.remote import native_tunnel  # type: ignore

                cand = await native_tunnel.establish_native_rsd(serial=udid)
                rsd = cand
                own_rsd = cand
                transport = "native"

        # 4) Fallback legado usbmux lockdown (iOS <= 16)
        if rsd is None:
            from pymobiledevice3.lockdown import create_using_usbmux  # type: ignore

            ld_coro = create_using_usbmux(serial=udid)
            rsd = await ld_coro if inspect.isawaitable(ld_coro) else ld_coro
            own_rsd = rsd
            transport = "lockdown"

        stack = contextlib.AsyncExitStack()
        try:
            dvt = await stack.enter_async_context(DvtProvider(rsd))
            loc_sim = await stack.enter_async_context(LocationSimulation(dvt))
        except Exception:
            await stack.aclose()
            if own_rsd is not None:
                with contextlib.suppress(Exception):
                    c = own_rsd.close()
                    if inspect.isawaitable(c):
                        await c
            raise

        return IosDvtSession(
            udid=udid,
            transport=transport,
            stack=stack,
            loc_sim=loc_sim,
            own_rsd=own_rsd,
        )

    async def _set_ios_location(
        self, device_id: str, udid: str, lat: float, lng: float
    ) -> Dict[str, Any]:
        if not self.has_pmd3:
            return {
                "ok": False,
                "error": (
                    "pymobiledevice3 não está instalado neste ambiente Python. "
                    "Execute 'pip install -r sidecar/requirements.txt' em sidecar/.venv."
                ),
            }

        # Mantém a sessão DVT aberta (no iOS 17+, fechar a sessão DVT cancela o GPS simulado!)
        for attempt in range(2):
            session = self.ios_sessions.get(udid)
            try:
                if session is None:
                    session = await self._open_ios_session(udid)
                    self.ios_sessions[udid] = session

                await session.set_coords(lat, lng)
                self.active_devices[device_id] = {
                    "platform": "ios",
                    "udid": udid,
                    "lat": lat,
                    "lng": lng,
                }
                return {
                    "ok": True,
                    "device_id": device_id,
                    "lat": lat,
                    "lng": lng,
                    "mode": f"ios-{session.transport}",
                    "message": f"GPS enviado ao iPhone via {session.transport} ({lat:.6f}, {lng:.6f})",
                }
            except Exception as exc:
                # Se a sessão existente caiu, fecha e tenta reconectar uma vez
                old = self.ios_sessions.pop(udid, None)
                if old is not None:
                    await old.clear_and_close()
                if attempt == 1:
                    return {
                        "ok": False,
                        "error": (
                            f"Falha ao simular GPS no iOS: {exc}. "
                            "Verifique se o iPhone está desbloqueado, pareado ('Confiar') e em Modo Desenvolvedor."
                        ),
                    }

        return {"ok": False, "error": "Erro inesperado na sessão DVT do iOS."}

    async def _set_android_location(
        self, device_id: str, serial: str, lat: float, lng: float
    ) -> Dict[str, Any]:
        if not self.adb_cli:
            return {"ok": False, "error": "ADB não encontrado no PATH do sistema."}

        cmd = [self.adb_cli, "-s", serial, "emu", "geo", "fix", str(lng), str(lat)]
        try:
            proc = await asyncio.to_thread(
                subprocess.run, cmd, capture_output=True, text=True, timeout=5, check=False
            )
            if proc.returncode != 0:
                stderr = (proc.stderr or proc.stdout or "").strip()
                return {
                    "ok": False,
                    "error": f"Falha ADB geo fix: {stderr}. Em Android físico, instale um Mock Location receiver.",
                }
            self.active_devices[device_id] = {
                "platform": "android",
                "serial": serial,
                "lat": lat,
                "lng": lng,
            }
            return {
                "ok": True,
                "device_id": device_id,
                "lat": lat,
                "lng": lng,
                "mode": "android-adb",
                "message": f"GPS atualizado no Android ({lat:.6f}, {lng:.6f})",
            }
        except Exception as exc:
            return {"ok": False, "error": f"Erro ADB: {exc}"}

    async def clear_location(self, device_id: Optional[str] = None) -> Dict[str, Any]:
        targets = [device_id] if device_id else list(self.active_devices.keys())
        if not device_id:
            # Garante limpeza de quaisquer sessões iOS abertas mesmo que não listadas em active_devices
            for udid in list(self.ios_sessions.keys()):
                dev_key = f"ios:{udid}"
                if dev_key not in targets:
                    targets.append(dev_key)

        errors: List[str] = []
        for dev_id in targets:
            if not dev_id:
                continue
            if dev_id.startswith("mock:"):
                self.mock_state["spoofing"] = False
                self.active_devices.pop(dev_id, None)
            elif dev_id.startswith("ios:"):
                udid = dev_id.split(":", 1)[1]
                session = self.ios_sessions.pop(udid, None)
                if session is not None:
                    try:
                        await session.clear_and_close()
                    except Exception as exc:
                        errors.append(str(exc))
                self.active_devices.pop(dev_id, None)
            elif dev_id.startswith("android:"):
                self.active_devices.pop(dev_id, None)

        if errors:
            return {"ok": False, "error": "; ".join(errors)}
        return {"ok": True, "message": "Simulação encerrada e GPS real restaurado."}


async def async_main() -> None:
    bridge = GPSBridge()
    loop = asyncio.get_running_loop()

    while True:
        # Lê stdin em executor para manter o event loop asyncio livre para o túnel TCP do iOS
        raw_line = await loop.run_in_executor(None, sys.stdin.readline)
        if not raw_line:
            await bridge.clear_location(None)
            break

        line = raw_line.strip()
        if not line:
            continue

        req_id = None
        try:
            payload = json.loads(line)
            req_id = payload.get("id")
            method = payload.get("method", "")
            params = payload.get("params") or {}

            if method == "health":
                result = bridge.health()
            elif method == "list_devices":
                result = await bridge.list_devices()
            elif method == "set_location":
                result = await bridge.set_location(
                    str(params["device_id"]),
                    float(params["lat"]),
                    float(params["lng"]),
                )
            elif method == "clear_location":
                result = await bridge.clear_location(params.get("device_id"))
            elif method == "shutdown":
                await bridge.clear_location(None)
                resp = {"id": req_id, "result": {"ok": True, "message": "shutting down"}}
                sys.stdout.write(json.dumps(resp) + "\n")
                sys.stdout.flush()
                break
            else:
                result = {"ok": False, "error": f"Método desconhecido: {method}"}

            response = {"id": req_id, "result": result}
        except Exception as exc:
            response = {"id": req_id, "result": {"ok": False, "error": str(exc)}}

        sys.stdout.write(json.dumps(response) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    asyncio.run(async_main())
