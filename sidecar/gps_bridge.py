#!/usr/bin/env python3
"""
PinPoint GPS — Sidecar Python Bridge (Async JSON-RPC via stdin/stdout)
Compatível com macOS, Windows e Linux.
Suporta:
  - iOS real via USB e Wi-Fi:
      * macOS CoreDevice / remotepairingd (browse_native_devices + NativeRemotedTunnel — Wi-Fi & USB sem sudo)
      * Userspace tunnel (USB e RemotePairing Bonjour Wi-Fi em Windows/Linux/macOS sem sudo)
      * tunneld (caso em execução) e usbmuxd legado (iOS <= 16)
  - Android via adb
  - Dispositivo virtual (apenas em modo de desenvolvimento, oculto no binário empacotado de produção)
"""

from __future__ import annotations

import asyncio
import contextlib
import importlib.util
import inspect
import json
import os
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
    own_tunnel: Optional[Any] = None

    async def set_coords(self, lat: float, lng: float) -> None:
        res = self.loc_sim.set(lat, lng)
        if inspect.isawaitable(res):
            await res

    async def clear_and_close(self) -> None:
        with contextlib.suppress(Exception):
            res = self.loc_sim.clear()
            if inspect.isawaitable(res):
                await res
        with contextlib.suppress(Exception):
            await self.stack.aclose()
        if self.own_tunnel is not None:
            with contextlib.suppress(Exception):
                aclose = getattr(self.own_tunnel, "aclose", None)
                if aclose is not None:
                    r = aclose()
                    if inspect.isawaitable(r):
                        await r
        elif self.own_rsd is not None:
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
        # Oculta o simulador virtual no aplicativo empacotado (.app/.exe), a menos que solicitado via env
        self.is_packaged = bool(getattr(sys, "frozen", False))
        self.include_virtual = (
            os.environ.get("PINPOINT_SHOW_VIRTUAL") == "1" or not self.is_packaged
        )

    def health(self) -> Dict[str, Any]:
        return {
            "ok": True,
            "os": platform.system().lower(),
            "python": platform.python_version(),
            "executable": sys.executable,
            "packaged": self.is_packaged,
            "pymobiledevice3_installed": bool(self.has_pmd3 or self.pmd3_cli),
            "adb_installed": bool(self.adb_cli),
            "active_spoof_count": len(self.active_devices),
        }

    async def _list_usbmux_raw(self) -> List[Any]:
        if not self.has_pmd3:
            return []
        try:
            from pymobiledevice3.usbmux import list_devices as usbmux_list  # type: ignore

            raw_list = usbmux_list()
            return list(await raw_list if inspect.isawaitable(raw_list) else raw_list)
        except Exception:
            return []

    async def list_devices(self) -> Dict[str, Any]:
        devices: List[Dict[str, Any]] = []

        # 1. Descoberta unificada de dispositivos iOS (USB + Wi-Fi CoreDevice + RemotePairing)
        if self.has_pmd3:
            ios_records: Dict[str, Dict[str, Any]] = {}

            # 1a. usbmuxd (USB direto e Wi-Fi lockdown legado)
            mux_devices = await self._list_usbmux_raw()
            for dev in mux_devices:
                udid = getattr(dev, "serial", "") or str(dev)
                if not udid:
                    continue
                conn = str(getattr(dev, "connection_type", "") or "").upper()
                if not conn:
                    conn = "USB" if getattr(dev, "is_usb", True) else "Wi-Fi"
                elif conn == "NETWORK":
                    conn = "Wi-Fi"

                rec = ios_records.setdefault(
                    udid,
                    {
                        "conns": [],
                        "friendly": "",
                        "model": "",
                        "ios_ver": "",
                        "status": "ready",
                        "note": "Modo Desenvolvedor pronto",
                    },
                )
                if conn not in rec["conns"]:
                    rec["conns"].append(conn)

            # Enriquece metadados dos aparelhos encontrados no usbmux
            if ios_records:
                with contextlib.suppress(Exception):
                    from pymobiledevice3.lockdown import create_using_usbmux  # type: ignore

                    for udid, rec in list(ios_records.items()):
                        with contextlib.suppress(Exception):
                            pref_conn = "USB" if "USB" in rec["conns"] else None
                            ld_coro = create_using_usbmux(
                                serial=udid, autopair=False, connection_type=pref_conn
                            )
                            ld = await ld_coro if inspect.isawaitable(ld_coro) else ld_coro
                            async with contextlib.AsyncExitStack() as stack:
                                if hasattr(ld, "__aenter__"):
                                    ld = await stack.enter_async_context(ld)
                                elif hasattr(ld, "__enter__"):
                                    ld = stack.enter_context(ld)
                                rec["friendly"] = (
                                    getattr(ld, "all_values", {}).get("DeviceName")
                                    or getattr(ld, "display_name", "")
                                    or rec["friendly"]
                                )
                                rec["model"] = getattr(ld, "display_name", "") or rec["model"]
                                rec["ios_ver"] = getattr(ld, "product_version", "") or rec["ios_ver"]

            # 1b. macOS CoreDevice / remotepairingd (descobre iPhones iOS 17+/27+ pareados na mesma rede Wi-Fi sem sudo!)
            if platform.system() == "Darwin":
                with contextlib.suppress(Exception):
                    from pymobiledevice3.remote import native_tunnel  # type: ignore

                    native_list = await native_tunnel.browse_native_devices(timeout=1.5)
                    for entry in native_list:
                        udid = str(entry.get("udid") or "").strip()
                        if not udid or entry.get("virtual"):
                            continue

                        conn_val = (entry.get("connectionState") or {}).get("value")
                        attached_usb = (
                            bool(conn_val.get("attachedPhysically"))
                            if isinstance(conn_val, dict)
                            else False
                        )
                        conn_label = "USB" if attached_usb else "Wi-Fi"

                        kvs = native_tunnel.parse_device_kvs_data(entry.get("deviceKVSData"))
                        kvs_null = kvs.get("NULL") or {}
                        amfi = kvs.get("com.apple.security.mac.amfi") or {}

                        rec = ios_records.setdefault(
                            udid,
                            {
                                "conns": [],
                                "friendly": "",
                                "model": "",
                                "ios_ver": "",
                                "status": "ready",
                                "note": "Modo Desenvolvedor pronto",
                            },
                        )
                        if conn_label not in rec["conns"]:
                            rec["conns"].append(conn_label)

                        if not rec["friendly"]:
                            rec["friendly"] = str(
                                kvs_null.get("UserAssignedDeviceName")
                                or kvs_null.get("DeviceName")
                                or entry.get("name")
                                or ""
                            )
                        if not rec["model"]:
                            rec["model"] = str(
                                kvs_null.get("MarketingNameString")
                                or kvs_null.get("marketing-name")
                                or entry.get("model")
                                or ""
                            )
                        if not rec["ios_ver"]:
                            rec["ios_ver"] = str(
                                kvs_null.get("HumanReadableProductVersionString")
                                or kvs_null.get("ProductVersion")
                                or ""
                            )

                        if amfi.get("DeveloperModeStatus") == 0:
                            rec["status"] = "warning"
                            rec["note"] = "Ative o Modo Desenvolvedor nos Ajustes do iPhone"

            # 1c. Windows / Linux (ou fallback): túneis ativos no tunneld
            with contextlib.suppress(Exception):
                from pymobiledevice3.tunneld.api import get_tunneld_tunnels  # type: ignore

                tunnels = await get_tunneld_tunnels()
                for udid in tunnels.keys():
                    clean_udid = str(udid).strip()
                    if not clean_udid:
                        continue
                    rec = ios_records.setdefault(
                        clean_udid,
                        {
                            "conns": [],
                            "friendly": "",
                            "model": "",
                            "ios_ver": "",
                            "status": "ready",
                            "note": "Conectado via tunneld",
                        },
                    )
                    if not rec["conns"]:
                        rec["conns"].append("Wi-Fi")

            # Formata registros iOS consolidados
            for udid, rec in ios_records.items():
                conns_sorted = sorted(rec["conns"], key=lambda c: 0 if c == "USB" else 1)
                conn_str = " + ".join(conns_sorted) if conns_sorted else "Wi-Fi"
                friendly = rec["friendly"] or f"iPhone ({udid[:8]}…)"
                model = rec["model"]
                ios_ver = rec["ios_ver"]

                suffix_parts = [
                    p
                    for p in [
                        model if model and model != friendly else "",
                        f"iOS {ios_ver}" if ios_ver else "",
                    ]
                    if p
                ]
                full_name = f"{friendly} — {' • '.join(suffix_parts)}" if suffix_parts else friendly

                devices.append(
                    {
                        "id": f"ios:{udid}",
                        "raw_id": udid,
                        "name": full_name,
                        "platform": "ios",
                        "connection": conn_str,
                        "status": rec["status"],
                        "note": rec["note"],
                    }
                )

        # 2. Android devices via ADB (USB e ADB Wireless)
        if self.adb_cli:
            with contextlib.suppress(Exception):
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
                        conn_type = "Wi-Fi" if ":" in serial else "USB"
                        devices.append(
                            {
                                "id": f"android:{serial}",
                                "raw_id": serial,
                                "name": f"{model} ({serial})",
                                "platform": "android",
                                "connection": conn_type,
                                "status": "ready",
                                "note": "Mock Location via ADB",
                            }
                        )

        # 3. Simulador virtual (exibido apenas em desenvolvimento ou se PINPOINT_SHOW_VIRTUAL=1)
        if self.include_virtual:
            devices.append(
                {
                    "id": "mock:iphone-virtual",
                    "raw_id": "iphone-virtual",
                    "name": "iPhone 16 Pro — Simulador Virtual",
                    "platform": "mock",
                    "connection": "Virtual",
                    "status": "ready",
                    "note": "Ambiente virtual de desenvolvimento",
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
        own_tunnel = None
        transport = "unknown"
        errors_seen: List[str] = []

        # Verifica se o aparelho está fisicamente no USB neste momento
        mux_devs = await self._list_usbmux_raw()
        is_on_usb = any(
            (getattr(d, "serial", "") == udid)
            and (str(getattr(d, "connection_type", "USB") or "USB").upper() == "USB")
            for d in mux_devs
        )
        is_in_usbmux = any(getattr(d, "serial", "") == udid for d in mux_devs)

        # 1) Tenta usar tunneld caso esteja rodando (suporta USB e Wi-Fi em todos os SOs)
        with contextlib.suppress(Exception):
            from pymobiledevice3.tunneld.api import get_tunneld_device_by_udid  # type: ignore

            cand = await get_tunneld_device_by_udid(udid)
            if cand is not None:
                rsd = cand
                own_rsd = cand
                transport = "tunneld"

        # 2) Se estiver conectado por cabo USB, prioriza o túnel userspace USB (rápido e estável, sem sudo)
        if rsd is None and is_on_usb:
            try:
                from pymobiledevice3.remote import userspace_tunnel  # type: ignore

                rsd = await userspace_tunnel.establish_userspace_rsd(
                    serial=udid, autopair=False, remotepairing_fallback=False
                )
                transport = "usb-userspace"
            except Exception as exc:
                errors_seen.append(f"usb-userspace: {exc}")

        # 3) No macOS, usa NativeRemotedTunnel (funciona nativamente por Wi-Fi e USB via CoreDevice/remoted sem sudo!)
        if rsd is None and platform.system() == "Darwin":
            try:
                from pymobiledevice3.remote import native_tunnel  # type: ignore

                tunnel = native_tunnel.NativeRemotedTunnel(serial=udid)
                rsd = await tunnel.aopen()
                own_tunnel = tunnel
                transport = "wifi-native" if not is_on_usb else "native"
            except Exception as exc:
                errors_seen.append(f"macos-native: {exc}")

        # 4) Fallback Wi-Fi RemotePairing multiplataforma (Windows / Linux / macOS pareado com `remote pair`)
        if rsd is None and not is_on_usb:
            try:
                from pymobiledevice3.remote import userspace_tunnel  # type: ignore

                rsd = await userspace_tunnel.establish_userspace_rsd(
                    serial=udid, autopair=False, remotepairing=True
                )
                transport = "wifi-remotepairing"
            except Exception as exc:
                errors_seen.append(f"wifi-remotepairing: {exc}")

        # 5) Fallback legado usbmux lockdown (iOS <= 16)
        if rsd is None and is_in_usbmux:
            try:
                from pymobiledevice3.lockdown import create_using_usbmux  # type: ignore

                ld_coro = create_using_usbmux(serial=udid, autopair=False)
                rsd = await ld_coro if inspect.isawaitable(ld_coro) else ld_coro
                own_rsd = rsd
                transport = "lockdown"
            except Exception as exc:
                errors_seen.append(f"lockdown: {exc}")

        if rsd is None:
            detail = " | ".join(errors_seen) if errors_seen else "Dispositivo inalcançável"
            raise RuntimeError(detail)

        stack = contextlib.AsyncExitStack()
        try:
            dvt = await stack.enter_async_context(DvtProvider(rsd))
            loc_sim = await stack.enter_async_context(LocationSimulation(dvt))
        except Exception:
            await stack.aclose()
            if own_tunnel is not None:
                with contextlib.suppress(Exception):
                    await own_tunnel.aclose()
            elif own_rsd is not None:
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
            own_tunnel=own_tunnel,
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

        # Mantém sessão DVT aberta; se o Wi-Fi/remoted renegociar o túnel, reconecta automaticamente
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
                old = self.ios_sessions.pop(udid, None)
                if old is not None:
                    await old.clear_and_close()
                if attempt == 1:
                    return {
                        "ok": False,
                        "error": (
                            f"Falha ao simular GPS no iPhone ({exc}). "
                            "Mantenha o iPhone desbloqueado na mesma rede Wi-Fi (ou conectado via USB) com o Modo Desenvolvedor ativo."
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
                # Se não havia sessão em memória neste processo, tenta abrir uma rápida para enviar clear()
                else:
                    with contextlib.suppress(Exception):
                        temp_sess = await self._open_ios_session(udid)
                        await temp_sess.clear_and_close()
                self.active_devices.pop(dev_id, None)
            elif dev_id.startswith("android:"):
                self.active_devices.pop(dev_id, None)

        if errors:
            return {"ok": False, "error": "; ".join(errors)}
        return {"ok": True, "message": "Simulação encerrada e GPS original restaurado."}


def _write_json_line(payload: Dict[str, Any]) -> bool:
    try:
        sys.stdout.write(json.dumps(payload) + "\n")
        sys.stdout.flush()
        return True
    except BrokenPipeError:
        return False


async def async_main() -> None:
    bridge = GPSBridge()
    loop = asyncio.get_running_loop()

    while True:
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
                _write_json_line({"id": req_id, "result": {"ok": True, "message": "shutting down"}})
                break
            else:
                result = {"ok": False, "error": f"Método desconhecido: {method}"}

            response = {"id": req_id, "result": result}
        except Exception as exc:
            response = {"id": req_id, "result": {"ok": False, "error": str(exc)}}

        if not _write_json_line(response):
            await bridge.clear_location(None)
            break


if __name__ == "__main__":
    with contextlib.suppress(BrokenPipeError, KeyboardInterrupt):
        asyncio.run(async_main())
