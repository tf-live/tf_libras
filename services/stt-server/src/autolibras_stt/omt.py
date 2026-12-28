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
# Janela de Libras: da cintura para cima, com folga para os braços abertos. A segunda medida
# é a do modo leve, para computador sem placa de vídeo.
SIZES = {w * h * 4: (w, h) for w, h in ((1280, 1080), (640, 540))}
FULL_RATE, LOW_RATE = 60, 30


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
    if len(rgba) not in SIZES:
        raise ValueError("Quadro de tamanho inesperado")
    width, height = SIZES[len(rgba)]
    x = np.frombuffer(rgba, dtype="<u4").reshape(height, width)[::-1]
    # Troca vermelho e azul em blocos de 32 bits: bem mais rápido que por canal.
    swapped = (x & 0xFF00FF00) | ((x & 0xFF) << 16) | ((x >> 16) & 0xFF)
    return swapped.view(np.uint8).reshape(height, width, 4)


class OmtOutput:
    """Repete o último quadro num ritmo fixo. Sem quadros novos, fica transparente."""

    def __init__(self, folder: Path, name: str = "TF Libras", stale_s: float = 2.0) -> None:
        self.error: str | None = None
        self.address = ""
        self.connections = 0
        self.sent = 0
        self.visible = True
        self.rate = FULL_RATE
        self._stale = stale_s
        self._latest = np.zeros((1080, 1280, 4), dtype=np.uint8)
        self._received_at = 0.0
        self._times: list[float] = []
        self._stop = threading.Event()
        self._folder, self._name = folder, name
        self._thread = threading.Thread(target=self._run, name="omt", daemon=True)

    def start(self) -> None:
        self._thread.start()

    def push(self, rgba: bytes) -> None:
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
        height, width = self._latest.shape[:2]
        return {
            "tamanho": f"{width} × {height}",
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
            mark, blank, shape = time.monotonic(), self._latest * 0, self._latest.shape
            while not self._stop.is_set():
                latest, rate = self._latest, self.rate
                if latest.shape != shape:
                    # Mudou para o modo leve: abre a saída de novo, no tamanho certo.
                    lib.omt_send_destroy(sender)
                    sender = lib.omt_send_create(self._name.encode(), 100)
                    if not sender:
                        raise OSError("o OMT não abriu a saída")
                    blank, shape = latest * 0, latest.shape
                image = latest if self.fresh and self.visible else blank
                height, width = shape[:2]
                frame = Frame(
                    Type=VIDEO,
                    # -1: o OMT marca a hora e segura o ritmo.
                    Timestamp=-1,
                    Codec=BGRA,
                    Width=width,
                    Height=height,
                    Stride=width * 4,
                    Flags=ALPHA | PREMULTIPLIED,
                    FrameRateN=rate,
                    FrameRateD=1,
                    AspectRatio=width / height,
                    ColorSpace=709,
                    Data=image.ctypes.data,
                    DataLength=image.nbytes,
                )
                lib.omt_send(sender, c.byref(frame))
                self.sent += 1
                self.connections = lib.omt_send_connections(sender)
                # Quem segura o ritmo é o OMT. Se um segundo de quadros sai em menos da metade, a
                # codificação está falhando: avisa e segura aqui, para não gastar o processador.
                if self.sent % rate == 0:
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
