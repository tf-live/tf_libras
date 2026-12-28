"""Desenha o avatar num navegador escondido (o Edge, que já vem no Windows)."""

from __future__ import annotations

import logging
import os
import shutil
import subprocess
import threading
from pathlib import Path

log = logging.getLogger("tf_libras.navegador")


def find_browser() -> str | None:
    if custom := os.environ.get("TF_LIBRAS_NAVEGADOR_EXE"):
        return custom
    if os.name != "nt":
        return shutil.which("google-chrome") or shutil.which("chromium")
    roots = [os.environ.get(k) for k in ("ProgramFiles(x86)", "ProgramFiles", "LOCALAPPDATA")]
    for tail in (r"Microsoft\Edge\Application\msedge.exe", r"Google\Chrome\Application\chrome.exe"):
        for root in filter(None, roots):
            if (path := Path(root) / tail).is_file():
                return str(path)
    return None


def _kill_job(job: object | None) -> None:
    """Encerra o navegador e todos os processos que ele abriu (o de vídeo, por exemplo)."""
    if os.name != "nt" or not job:
        return
    import ctypes as c
    from ctypes import wintypes as w

    k = c.WinDLL("kernel32", use_last_error=True)
    k.TerminateJobObject.argtypes = [w.HANDLE, w.UINT]
    k.CloseHandle.argtypes = [w.HANDLE]
    k.TerminateJobObject(job, 1)
    k.CloseHandle(job)


def _kill_with_parent(process: subprocess.Popen[bytes]) -> object | None:
    """Windows: se o programa cair, o navegador escondido fecha junto (Job Object)."""
    if os.name != "nt":
        return None
    import ctypes as c
    from ctypes import wintypes as w

    class Basic(c.Structure):
        _fields_ = [
            ("a", c.c_int64), ("b", c.c_int64), ("LimitFlags", w.DWORD), ("d", c.c_size_t),
            ("e", c.c_size_t), ("f", w.DWORD), ("g", c.c_size_t),
            ("PriorityClass", w.DWORD), ("i", w.DWORD),
        ]  # fmt: skip

    class Extended(c.Structure):
        _fields_ = [
            ("Basic", Basic), ("io", c.c_uint64 * 6), ("j", c.c_size_t), ("k", c.c_size_t),
            ("l", c.c_size_t), ("m", c.c_size_t),
        ]  # fmt: skip

    k = c.WinDLL("kernel32", use_last_error=True)
    k.CreateJobObjectW.restype = w.HANDLE
    k.SetInformationJobObject.argtypes = [w.HANDLE, c.c_int, c.c_void_p, w.DWORD]
    k.AssignProcessToJobObject.argtypes = [w.HANDLE, w.HANDLE]
    job = k.CreateJobObjectW(None, None)
    info = Extended()
    # Fecha junto com o programa (0x2000) e não passa à frente do vMix nem do áudio (0x20):
    # o navegador dá prioridade alta ao próprio processo de vídeo.
    info.Basic.LimitFlags = 0x2000 | 0x20
    info.Basic.PriorityClass = 0x20
    k.SetInformationJobObject(job, 9, c.byref(info), c.sizeof(info))
    if not k.AssignProcessToJobObject(job, int(process._handle)):  # type: ignore[attr-defined]
        log.warning("Job Object: erro %s", c.get_last_error())
    return job


class HiddenBrowser:
    def __init__(self, url: str, profile: Path, extra: tuple[str, ...] = ()) -> None:
        self.url, self.profile, self.extra = url, profile, extra
        self.error: str | None = None
        self._stop = threading.Event()
        self._process: subprocess.Popen[bytes] | None = None
        self._job: object | None = None
        self._thread = threading.Thread(target=self._run, name="navegador", daemon=True)

    def start(self) -> None:
        self._thread.start()

    def _command(self, browser: str) -> list[str]:
        return [
            browser,
            "--headless=new",
            f"--user-data-dir={self.profile}",
            "--window-size=1400,1200",
            "--force-device-scale-factor=1",
            "--disable-background-timer-throttling",
            "--disable-renderer-backgrounding",
            "--disable-backgrounding-occluded-windows",
            "--disable-extensions",
            "--disable-sync",
            "--no-first-run",
            "--no-default-browser-check",
            "--mute-audio",
            *self.extra,
            *os.environ.get("TF_LIBRAS_NAVEGADOR_OPCOES", "").split(),
            self.url,
        ]

    def _run(self) -> None:
        browser = find_browser()
        if not browser:
            self.error = "Não achei o Microsoft Edge nem o Chrome neste computador"
            return
        wait = 1.0
        while not self._stop.is_set():
            self.profile.mkdir(parents=True, exist_ok=True)
            flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
            try:
                self._process = subprocess.Popen(
                    self._command(browser),
                    stdin=subprocess.DEVNULL,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    creationflags=flags,
                )
                self._job = _kill_with_parent(self._process)
                code = self._process.wait()
                job, self._job = self._job, None
                _kill_job(job)
            except OSError as error:
                self.error, code = str(error), -1
            if self._stop.wait(wait):
                return
            # Caiu: abre de novo, com espera crescente para não ficar em laço.
            log.warning("Navegador escondido fechou (código %s); abrindo de novo", code)
            wait = min(wait * 2, 30)

    def close(self) -> None:
        self._stop.set()
        if self._process and self._process.poll() is None:
            job, self._job = self._job, None
            if job:
                _kill_job(job)
            else:
                self._process.terminate()
            try:
                self._process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                self._process.kill()
        if self._thread.is_alive() and threading.current_thread() is not self._thread:
            self._thread.join(timeout=5)
