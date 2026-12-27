"""Saída de vídeo pela rede em OMT (Open Media Transport), com transparência.

O vMix 29 ou mais novo recebe direto, como receberia NDI. A janela do avatar manda os
quadros por WebSocket; aqui eles saem num ritmo fixo, mesmo que a janela engasgue.
"""

from __future__ import annotations

import ctypes as c
import logging
import os
import threading
import time
from pathlib import Path

import numpy as np

log = logging.getLogger("tf_libras.omt")

VIDEO, BGRA, ALPHA, PREMULTIPLIED = 2, 0x41524742, 2, 4
WIDTH, HEIGHT, FPS = 720, 960, 30


class Frame(c.Structure):
    """OMTMediaFrame de libomt.h."""

    _fields_ = [
        ("Type", c.c_int),
        ("Timestamp", c.c_int64),
        ("Codec", c.c_int),
        ("Width", c.c_int),
        ("Height", c.c_int),
        ("Stride", c.c_int),
        ("Flags", c.c_int),
        ("FrameRateN", c.c_int),
        ("FrameRateD", c.c_int),
        ("AspectRatio", c.c_float),
        ("ColorSpace", c.c_int),
        ("SampleRate", c.c_int),
        ("Channels", c.c_int),
        ("SamplesPerChannel", c.c_int),
        ("Data", c.c_void_p),
        ("DataLength", c.c_int),
        ("CompressedData", c.c_void_p),
        ("CompressedLength", c.c_int),
        ("FrameMetadata", c.c_void_p),
        ("FrameMetadataLength", c.c_int),
    ]


def load(folder: Path) -> c.CDLL:
    """Carrega a libomt da pasta do programa, nunca de outra do sistema."""
    name = "libomt.dll" if os.name == "nt" else "libomt.so"
    # O codificador primeiro: a libomt o procura pelo nome e só acha se já estiver carregado.
    c.CDLL(str(folder / ("libvmx.dll" if os.name == "nt" else "libvmx.so")), mode=c.RTLD_GLOBAL)
    lib = c.CDLL(str(folder / name))
    lib.omt_send_create.argtypes = [c.c_char_p, c.c_int]
    lib.omt_send_create.restype = c.c_void_p
    lib.omt_send.argtypes = [c.c_void_p, c.POINTER(Frame)]
    lib.omt_send_connections.argtypes = [c.c_void_p]
    lib.omt_send_destroy.argtypes = [c.c_void_p]
    lib.omt_send_destroy.restype = None
    lib.omt_send_getaddress.argtypes = [c.c_void_p, c.c_char_p, c.c_int]
    lib.omt_receive_create.argtypes = [c.c_char_p, c.c_int, c.c_int, c.c_int]
    lib.omt_receive_create.restype = c.c_void_p
    lib.omt_receive.argtypes = [c.c_void_p, c.c_int, c.c_int]
    lib.omt_receive.restype = c.POINTER(Frame)
    lib.omt_receive_destroy.argtypes = [c.c_void_p]
    lib.omt_receive_destroy.restype = None
    lib.omt_setloggingfilename.argtypes = [c.c_char_p]
    lib.omt_setloggingfilename.restype = None
    if folder_log := os.environ.get("OMT_STORAGE_PATH"):
        log_file = Path(folder_log) / f"omt-{os.getpid()}.log"
        lib.omt_setloggingfilename(str(log_file).encode())
    lib.omt_settings_set_string.argtypes = [c.c_char_p, c.c_char_p]
    lib.omt_settings_set_string.restype = None
    return lib


def to_bgra(rgba: bytes) -> np.ndarray:
    """O WebGL entrega RGBA de baixo para cima; o OMT quer BGRA de cima para baixo."""
    x = np.frombuffer(rgba, dtype="<u4").reshape(HEIGHT, WIDTH)[::-1]
    # Troca vermelho e azul em blocos de 32 bits: bem mais rápido que por canal.
    swapped = (x & 0xFF00FF00) | ((x & 0xFF) << 16) | ((x >> 16) & 0xFF)
    return swapped.view(np.uint8).reshape(HEIGHT, WIDTH, 4)


class OmtOutput:
    """Repete o último quadro a 30 por segundo. Sem quadros novos, fica transparente."""

    SIZE = WIDTH * HEIGHT * 4

    def __init__(self, folder: Path, name: str = "TF Libras", stale_s: float = 2.0) -> None:
        self.error: str | None = None
        self.address = ""
        self.connections = 0
        self.sent = 0
        self.visible = True
        self._stale = stale_s
        self._blank = np.zeros((HEIGHT, WIDTH, 4), dtype=np.uint8)
        self._latest = self._blank
        self._received_at = 0.0
        self._times: list[float] = []
        self._stop = threading.Event()
        self._folder, self._name = folder, name
        self._thread = threading.Thread(target=self._run, name="omt", daemon=True)

    def start(self) -> None:
        self._thread.start()

    def push(self, rgba: bytes) -> None:
        if len(rgba) != self.SIZE:
            raise ValueError("Quadro de tamanho inesperado")
        self._latest = to_bgra(rgba)
        now = time.monotonic()
        self._received_at = now
        self._times = [t for t in self._times if now - t < 2.0] + [now]

    @property
    def fresh(self) -> bool:
        return time.monotonic() - self._received_at < self._stale

    @property
    def fps(self) -> float:
        now = time.monotonic()
        return round(sum(now - t < 2.0 for t in self._times) / 2.0, 1)

    def status(self) -> dict[str, object]:
        return {
            "ativa": self._thread.is_alive() and self.error is None,
            "erro": self.error,
            "nome": self.address or self._name,
            "receptores": self.connections,
            "fps": self.fps,
            "imagem": self.fresh,
        }

    def _run(self) -> None:
        lib = sender = None
        try:
            lib = load(self._folder)
            sender = lib.omt_send_create(self._name.encode(), 100)
            if not sender:
                raise OSError("o OMT não abriu a saída")
            text = c.create_string_buffer(1024)
            lib.omt_send_getaddress(sender, text, 1024)
            self.address = text.value.decode("utf-8", "replace")
            log.info("Saída OMT: %s", self.address)
            mark = time.monotonic()
            while not self._stop.is_set():
                image = self._latest if self.fresh and self.visible else self._blank
                frame = Frame(
                    Type=VIDEO,
                    # -1: o OMT marca a hora e segura o ritmo.
                    Timestamp=-1,
                    Codec=BGRA,
                    Width=WIDTH,
                    Height=HEIGHT,
                    Stride=WIDTH * 4,
                    Flags=ALPHA | PREMULTIPLIED,
                    FrameRateN=FPS,
                    FrameRateD=1,
                    AspectRatio=WIDTH / HEIGHT,
                    ColorSpace=709,
                    Data=image.ctypes.data,
                    DataLength=image.nbytes,
                )
                lib.omt_send(sender, c.byref(frame))
                self.sent += 1
                self.connections = lib.omt_send_connections(sender)
                # Quem segura o ritmo é o OMT. Se 30 quadros saem em menos de meio segundo, a
                # codificação está falhando: avisa e segura aqui, para não gastar o processador.
                if self.sent % FPS == 0:
                    spent = time.monotonic() - mark
                    failing = spent < 0.5
                    self.error = "o OMT não está codificando o vídeo" if failing else None
                    if failing:
                        time.sleep(1 - spent)
                    mark = time.monotonic()
        except Exception as error:  # noqa: BLE001
            # A saída de rede não pode derrubar a tradução.
            self.error = f"{type(error).__name__}: {error}"
            log.exception("Saída OMT parou")
        finally:
            if lib and sender:
                lib.omt_send_destroy(sender)

    def close(self) -> None:
        self._stop.set()
        if self._thread.is_alive():
            self._thread.join(timeout=3)


def receive(folder: Path, address: str, count: int, seconds: float = 25) -> list[np.ndarray]:
    """Recebe pela rede até `count` quadros com imagem (usado no autoteste)."""
    lib = load(folder)
    receiver = lib.omt_receive_create(address.encode(), VIDEO, 2, 0)
    if not receiver:
        raise OSError("o OMT não abriu a recepção")
    frames: list[np.ndarray] = []
    end = time.monotonic() + seconds
    while time.monotonic() < end and len(frames) < count:
        pointer = lib.omt_receive(receiver, VIDEO, 1000)
        if not pointer:
            continue
        f = pointer.contents
        raw = np.ctypeslib.as_array(c.cast(f.Data, c.POINTER(c.c_uint8)), (f.DataLength,))
        image = raw.reshape(f.Height, f.Stride)[:, : f.Width * 4].reshape(f.Height, f.Width, 4)
        if image[..., 3].max() > 0:
            # Um ponto a cada 4 basta para conferir, e não pesa na memória.
            frames.append(image[::4, ::4].copy())
    return frames
