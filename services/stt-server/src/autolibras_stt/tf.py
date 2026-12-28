"""TF Libras: servidor local. Voz pelo Parakeet, no processador, sem internet.

Uso: python -m autolibras_stt.tf  (ou TF-Libras.exe)
"""

from __future__ import annotations

import asyncio
import csv
import json
import logging
import os
import re
import sys
import threading
import time
import webbrowser
import zipfile
from pathlib import Path
from typing import Any

import numpy as np
from fastapi import FastAPI, HTTPException, Request, WebSocket
from fastapi.responses import JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.websockets import WebSocketDisconnect

from .config import Settings
from .engine import Engine, is_hallucination
from .navegador import HiddenBrowser
from .omt import FULL_RATE, LOW_RATE, OmtOutput
from .server import create_app
from .vad import SpeechSpans, Vad

log = logging.getLogger("tf_libras")
RATE = 16_000


PORT = 8787


def data_dir() -> Path:
    """O que é do usuário (glossário, avatares, revisão): sobrevive a atualizações."""
    if os.environ.get("TF_LIBRAS_DADOS"):
        return Path(os.environ["TF_LIBRAS_DADOS"])
    return Path.home() / "TF Libras" if getattr(sys, "frozen", False) else base_dir()


def base_dir() -> Path:
    """Pasta do programa: ao lado do .exe ou definida em TF_LIBRAS_PASTA."""
    if os.environ.get("TF_LIBRAS_PASTA"):
        return Path(os.environ["TF_LIBRAS_PASTA"])
    if getattr(sys, "frozen", False):
        return Path(sys.executable).parent
    return Path.cwd()


# Códigos de legendas do treino que o modelo às vezes escreve no lugar do silêncio.
ARTIFACTS = re.compile(r"\bRKA\w*\b[:\-–]?|<unk>|♪|\[(?:Música|Aplausos|Risos)\]", re.IGNORECASE)


def clean(text: str) -> str:
    text = re.sub(r"\s{2,}", " ", ARTIFACTS.sub(" ", text)).strip(" -–")
    return "" if is_hallucination(text) else text


class ParakeetEngine:
    """Parakeet TDT 0.6B v3 (NVIDIA, CC-BY-4.0) pelo sherpa-onnx."""

    def __init__(self, folder: Path, threads: int = 0) -> None:
        import sherpa_onnx

        self.name = "parakeet-tdt-0.6b-v3"
        self._recognizer = sherpa_onnx.OfflineRecognizer.from_transducer(
            encoder=str(folder / "encoder.int8.onnx"),
            decoder=str(folder / "decoder.int8.onnx"),
            joiner=str(folder / "joiner.int8.onnx"),
            tokens=str(folder / "tokens.txt"),
            num_threads=threads or max(2, min(6, (os.cpu_count() or 4) // 2)),
            model_type="nemo_transducer",
        )

    def transcribe(self, audio: np.ndarray) -> str:
        # Menos de 0,3 s não chega a ser palavra; o silêncio no fim ajuda a última sílaba.
        if len(audio) < RATE * 0.3:
            return ""
        padded = np.concatenate([audio, np.zeros(RATE // 4, dtype=np.float32)])
        stream = self._recognizer.create_stream()
        stream.accept_waveform(RATE, padded.astype(np.float32))
        self._recognizer.decode_stream(stream)
        return clean(stream.result.text)


def sherpa_vad(model: Path, threshold: float = 0.5, min_silence_s: float = 0.3) -> Vad:
    """Silero VAD (MIT) pelo sherpa-onnx, para não depender do faster-whisper."""
    import sherpa_onnx

    config = sherpa_onnx.VadModelConfig()
    config.silero_vad.model = str(model)
    config.silero_vad.threshold = threshold
    config.silero_vad.min_silence_duration = min_silence_s
    config.silero_vad.min_speech_duration = 0.2
    config.silero_vad.max_speech_duration = 60
    config.sample_rate = RATE
    detector = sherpa_onnx.VoiceActivityDetector(config, buffer_size_in_seconds=90)
    lock = threading.Lock()

    def detect(audio: np.ndarray) -> SpeechSpans:
        with lock:
            detector.reset()
            for at in range(0, len(audio) - 511, 512):
                detector.accept_waveform(audio[at : at + 512])
            detector.flush()
            spans: SpeechSpans = []
            while not detector.empty():
                start = detector.front.start
                spans.append((start, min(len(audio), start + len(detector.front.samples))))
                detector.pop()
            return spans

    return detect


class Network:
    """Saída OMT e o navegador escondido que desenha o avatar para ela."""

    def __init__(self, folder: Path, data: Path, port: int) -> None:
        self._folder, self._data, self._port = folder, data, port
        self._config = data / "config.json"
        self.output: OmtOutput | None = None
        self.browser: HiddenBrowser | None = None
        self._visible = True
        self.light = False
        # Só diminuem sozinhos, quando o computador não dá conta.
        self.sharp, self._slowed = True, False
        # O autoteste pede fundo transparente sem mexer no que o usuário escolheu.
        self.preset: dict[str, Any] = {}
        self.engine = ""
        self._software = False
        self._watch = threading.Event()

    def _saved(self) -> dict[str, Any]:
        try:
            saved = json.loads(self._config.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {}
        return saved if isinstance(saved, dict) else {}

    def _option(self, name: str, default: bool) -> bool:
        return self._saved().get(name, default) is True

    @property
    def wanted(self) -> bool:
        return self._option("rede", True)

    def _save(self, **changes: Any) -> None:
        saved = json.dumps({**self._saved(), **changes}, ensure_ascii=False, indent=2)
        self._config.write_text(saved, encoding="utf-8")

    @property
    def window(self) -> dict[str, Any]:
        """Aparência da janela de Libras, guardada de uma vez para a outra."""
        try:
            saved = {**self._saved().get("janela", {}), **self.preset}
            return Window.model_validate(saved).model_dump()
        except (TypeError, ValueError):
            return Window().model_dump()

    def set_window(self, window: Window) -> None:
        if window.quadros != self.window["quadros"]:
            self._slowed = False
        self._save(janela=window.model_dump())
        self._apply_rate()

    @property
    def rate(self) -> int:
        slow = self.light or self._slowed or self.window["quadros"] != FULL_RATE
        return LOW_RATE if slow else FULL_RATE

    def _apply_rate(self) -> None:
        if self.output:
            self.output.rate = self.rate

    def start(self) -> None:
        if self.output:
            return
        # Fora da pasta do programa: a libomt grava configurações e registros.
        os.environ.setdefault("OMT_STORAGE_PATH", str(self._data / "omt"))
        (self._data / "omt").mkdir(parents=True, exist_ok=True)
        self.output = OmtOutput(self._folder / "omt")
        self.output.visible = self._visible
        self.output.start()
        self.light = self._option("leve", False) or self._software
        self._apply_rate()
        self._open_browser()
        self._watch = threading.Event()
        threading.Thread(target=self._check_speed, args=(self._watch,), daemon=True).start()

    def _open_browser(self) -> None:
        url = f"http://127.0.0.1:{self._port}/janela.html?rede=1" + ("&leve=1" * self.light)
        extra = SOFTWARE_DRAWING if self._software else ()
        self.browser = HiddenBrowser(url, self._data / "navegador", extra)
        self.browser.start()

    def drawing_with(self, engine: str) -> bool:
        """A janela diz com que motor vai desenhar. Devolve se ela pode continuar."""
        self.engine = engine
        log.info("Desenho: %s", engine)
        # O desenho por software do Windows (WARP) trava o computador com o avatar; o do
        # próprio navegador (SwiftShader) dá conta no modo leve.
        if self._software or not re.search(SOFTWARE_ENGINE, engine):
            return True
        log.warning("Sem placa de vídeo: modo leve por software")
        self._software = self.light = True
        self._apply_rate()
        threading.Thread(target=self._reopen, daemon=True).start()
        return False

    def _reopen(self) -> None:
        if self.browser:
            self.browser.close()
        if self.output:
            self._open_browser()

    def _check_speed(self, stop: threading.Event) -> None:
        """Se o computador não dá conta, alivia aos poucos: ritmo, nitidez e, por fim, modo leve."""
        slow = 0
        while not self.light and not stop.wait(5):
            output, browser = self.output, self.browser
            if not output or not browser or browser.error or not output.fps:
                continue
            slow = slow + 1 if output.fps < 0.75 * self.rate else 0
            hopeless = output.fps < 6
            if slow < (2 if hopeless else 4):
                continue
            slow = 0
            if hopeless:
                self._go_light(output.fps, stop)
            elif self.rate == FULL_RATE:
                log.warning("Desenho lento (%s por segundo): %s quadros", output.fps, LOW_RATE)
                self._slowed = True
                self._apply_rate()
            elif self.sharp:
                log.warning("Desenho lento (%s por segundo): menos nitidez", output.fps)
                self.sharp = False
            elif output.fps < 14:
                self._go_light(output.fps, stop)

    def _go_light(self, fps: float, stop: threading.Event) -> None:
        log.warning("Desenho lento (%s por segundo): modo leve", fps)
        self.light = True
        self._apply_rate()
        if not stop.is_set():
            self._reopen()

    def stop(self) -> None:
        self._watch.set()
        if self.browser:
            self.browser.close()
        if self.output:
            self.output.close()
        self.browser = self.output = None

    def set(self, on: bool) -> None:
        self._save(rede=on)
        if on:
            self.start()
        else:
            self.stop()

    def show(self, visible: bool) -> None:
        self._visible = visible
        if self.output:
            self.output.visible = visible

    def status(self) -> dict[str, Any]:
        base = self.output.status() if self.output else {"ativa": False, "erro": None}
        problem = base["erro"] or (self.browser.error if self.browser else None)
        on = self.output is not None
        return {
            **base,
            "ligada": on,
            "erro": problem,
            "leve": self.light,
            "nitido": self.sharp,
            "ritmo": self.rate,
            "motor": self.engine,
        }


# Só o motor de software do navegador, que não usa a placa nem o WARP.
SOFTWARE_DRAWING = ("--use-angle=swiftshader", "--enable-unsafe-swiftshader")


class DrawingRequest(BaseModel):
    motor: str = Field(max_length=300)


class NetworkRequest(BaseModel):
    ligada: bool


COLOR = r"^#[0-9a-fA-F]{6}$"


class Window(BaseModel):
    """Janela de Libras. O padrão segue a cartilha do Ministério da Justiça (2009)."""

    # Vazio deixa transparente, para recortar a pessoa sobre a imagem.
    fundo: str = Field(default="#c3d9e8", pattern=rf"{COLOR}|^$")
    # Uma cor só, escolhida pelo contraste com as mãos.
    roupa: str = Field(default="#2b2a2c", pattern=COLOR)
    # Enquanto não houver teste com pessoas surdas, a tela diz que a tradução é automática.
    aviso: bool = True
    # A boca forma a palavra do sinal, sem voz.
    boca: bool = True
    quadros: int = Field(default=FULL_RATE, ge=LOW_RATE, le=FULL_RATE)


class SignStore:
    """Sinais num único .zip (instala rápido) ou numa pasta."""

    def __init__(self, folder: Path) -> None:
        self._folder = folder / "sinais"
        path = folder / "sinais.zip"
        self._zip = zipfile.ZipFile(path) if path.is_file() else None
        self._names = {Path(n).name: n for n in self._zip.namelist()} if self._zip else {}
        self._lock = threading.Lock()

    def read(self, name: str) -> bytes | None:
        if self._zip:
            if name not in self._names:
                return None
            with self._lock:
                return self._zip.read(self._names[name])
        path = self._folder / name
        safe = "/" not in name and "\\" not in name
        return path.read_bytes() if safe and path.is_file() else None


class Control(BaseModel):
    """Estado que o painel muda e a janela do vMix lê."""

    visivel: bool = True
    avatar: str = ""
    velocidade: float = Field(default=1.0, ge=0.5, le=2.0)
    limpar: int = 0
    reiniciar: int = 0


class Review(BaseModel):
    texto: str = Field(max_length=1_000)
    glosa: str = Field(max_length=1_000)
    nota: str = Field(default="", max_length=1_000)


class Answer(BaseModel):
    """Resposta de um participante no teste com pessoas surdas."""

    participante: str = Field(max_length=40)
    sessao: str = Field(max_length=40)
    frase: str = Field(max_length=40)
    tipo: str = Field(max_length=40)
    condicao: str = Field(max_length=20)
    texto: str = Field(max_length=500)
    glosa: str = Field(max_length=500)
    resposta: str = Field(max_length=2_000)
    # Quem aplica marca: certo, parte, nada ou grave (número, nome, negação ou pergunta trocados).
    sentido: str = Field(default="", max_length=20)
    naturalidade: int | None = Field(default=None, ge=1, le=5)
    certeza: int | None = Field(default=None, ge=1, le=5)
    repeticoes: int = Field(default=0, ge=0, le=1_000)
    comentario: str = Field(default="", max_length=2_000)


def append_row(file: Path, header: list[str], values: list[Any]) -> None:
    """Acrescenta uma linha a uma planilha .csv do usuário, com cabeçalho na primeira vez."""
    new = not file.exists()
    # Uma planilha executa células que começam com = + - @: o apóstrofo impede.
    text = ["" if v is None else str(v) for v in values]
    safe = [f"'{v}" if v and v[0] in "=+-@" else v for v in text]
    with file.open("a", encoding="utf-8-sig" if new else "utf-8", newline="") as f:
        writer = csv.writer(f, delimiter=";")
        if new:
            writer.writerow(header)
        writer.writerow([time.strftime("%d/%m/%Y %H:%M:%S"), *safe])


def version(folder: Path) -> str:
    try:
        return (folder / "VERSAO").read_text(encoding="utf-8").strip()
    except OSError:
        return "desenvolvimento"


# Motores que desenham no processador, sem placa de vídeo.
SOFTWARE_ENGINE = r"Basic Render|WARP|SwiftShader|llvmpipe|nenhum"
EMPTY_GLOSSARY: dict[str, Any] = {"correcoes": {}, "frases": {}, "nomes": {}, "sentidos": {}}


def add_tf_routes(app: FastAPI, folder: Path, network: Network, program: str = "") -> None:
    @app.middleware("http")
    async def same_origin(request: Request, call_next):  # noqa: ANN001, ANN202
        """Nenhum outro site aberto no computador pode mexer no programa."""
        origin = request.headers.get("origin")
        changes = request.method not in ("GET", "HEAD", "OPTIONS")
        if changes and origin and origin.split("://", 1)[-1] != request.headers.get("host"):
            return JSONResponse({"detail": "Origem não permitida"}, status_code=403)
        return await call_next(request)

    glossary_file = folder / "glossario.json"
    review_file = folder / "revisao.csv"
    answers_file = folder / "avaliacao.csv"
    avatars = folder / "avatares"
    avatars.mkdir(parents=True, exist_ok=True)
    state = {"control": Control(), "version": 0}

    def read_glossary() -> dict[str, Any]:
        try:
            data = json.loads(glossary_file.read_text(encoding="utf-8-sig"))
        except FileNotFoundError:
            return EMPTY_GLOSSARY
        except (json.JSONDecodeError, UnicodeDecodeError) as error:
            log.warning("glossario.json com erro: %s", error)
            return EMPTY_GLOSSARY
        return {**EMPTY_GLOSSARY, **data} if isinstance(data, dict) else EMPTY_GLOSSARY

    @app.get("/v1/tf/glossario")
    def get_glossary() -> dict[str, Any]:
        return read_glossary()

    @app.post("/v1/tf/glossario")
    async def set_glossary(request: Request) -> dict[str, Any]:
        body = await request.body()
        if len(body) > 500_000:
            raise HTTPException(413, "Glossário grande demais")
        try:
            data = json.loads(body)
        except json.JSONDecodeError as error:
            raise HTTPException(400, "Glossário inválido") from error
        valid = isinstance(data, dict) and set(data) <= set(EMPTY_GLOSSARY)
        valid = valid and all(
            isinstance(v, dict) and all(isinstance(x, str) for x in v.values())
            for k, v in data.items()
            if k != "sentidos"
        )
        senses = data.get("sentidos", {}) if isinstance(data, dict) else {}
        valid = (
            valid
            and isinstance(senses, dict)
            and all(
                isinstance(v, dict) and all(isinstance(x, str) for x in v.values())
                for v in senses.values()
            )
        )
        if not valid:
            raise HTTPException(400, "Glossário inválido")
        temp = glossary_file.with_suffix(".tmp")
        temp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        temp.replace(glossary_file)
        state["version"] += 1
        return {"versao": state["version"]}

    @app.get("/v1/tf/controle")
    def get_control() -> dict[str, Any]:
        return {
            **state["control"].model_dump(),
            "glossario": state["version"],
            "janela": network.window,
            "ritmo": network.rate,
            "nitido": network.sharp,
        }

    @app.post("/v1/tf/janela")
    def set_window(window: Window) -> dict[str, Any]:
        network.set_window(window)
        return network.window

    @app.post("/v1/tf/controle")
    def set_control(control: Control) -> dict[str, Any]:
        if control.avatar and control.avatar not in list_avatars():
            raise HTTPException(400, "Avatar não encontrado na pasta avatares")
        state["control"] = control
        network.show(control.visivel)
        return get_control()

    @app.get("/v1/tf/avatares")
    def list_avatars() -> list[str]:
        return sorted(p.name for p in avatars.glob("*.vrm"))

    @app.post("/v1/tf/revisao", status_code=204)
    def add_review(review: Review) -> None:
        """Frases marcadas como erradas, para a revisão com pessoas surdas."""
        values = list(review.model_dump().values())
        append_row(review_file, ["quando", "texto", "glosa", "nota"], values)

    @app.post("/v1/tf/avaliacao", status_code=204)
    def add_answer(answer: Answer) -> None:
        """Teste com pessoas surdas: cada resposta fica com a versão do programa."""
        data = answer.model_dump()
        append_row(answers_file, ["quando", "versao", *data], [program, *data.values()])

    @app.get("/v1/tf/versao")
    def get_version() -> dict[str, str]:
        return {"versao": program}

    @app.get("/v1/tf/rede")
    def get_network() -> dict[str, Any]:
        return network.status()

    @app.post("/v1/tf/rede")
    def set_network(body: NetworkRequest) -> dict[str, Any]:
        network.set(body.ligada)
        return network.status()

    @app.post("/v1/tf/desenho")
    def drawing(body: DrawingRequest) -> dict[str, bool]:
        return {"seguir": network.drawing_with(body.motor)}

    @app.websocket("/v1/tf/video")
    async def video(websocket: WebSocket) -> None:
        """Quadros do navegador escondido."""
        origin = websocket.headers.get("origin", "").split("://", 1)[-1]
        if origin != websocket.headers.get("host"):
            await websocket.close(code=1008)
            return
        await websocket.accept()
        try:
            while True:
                data = await websocket.receive_bytes()
                if network.output:
                    await asyncio.to_thread(network.output.push, data)
        except (WebSocketDisconnect, KeyError):
            return
        except ValueError:
            await websocket.close(code=1003)

    @app.post("/v1/tf/encerrar", status_code=204)
    def quit_program() -> None:
        if stop := getattr(app.state, "stop", None):
            stop()

    app.mount("/avatares", StaticFiles(directory=avatars), name="avatares")


def build(
    folder: Path, data: Path, port: int = PORT, engine: Engine | None = None
) -> tuple[FastAPI, Network]:
    engine = engine or ParakeetEngine(folder / "modelos" / "parakeet")
    data.mkdir(parents=True, exist_ok=True)
    settings = Settings(
        host="127.0.0.1",
        port=port,
        data_dir=str(data),
        allowed_origins=(f"http://localhost:{port}", f"http://127.0.0.1:{port}"),
    )
    app = create_app(engine, sherpa_vad(folder / "modelos" / "silero_vad.onnx"), settings)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1"])
    network = Network(folder, data, port)
    add_tf_routes(app, data, network, version(folder))
    signs = SignStore(folder)

    @app.get("/signs/{name}")
    def sign(name: str) -> Response:
        content = signs.read(name)
        if content is None:
            raise HTTPException(404, "Sinal não encontrado")
        kind = "application/json" if name.endswith(".json") else "model/gltf-binary"
        return Response(content, media_type=kind, headers={"Cache-Control": "max-age=3600"})

    # Por último: a raiz pega todo caminho que as rotas acima não atenderam.
    app.mount("/", StaticFiles(directory=folder / "web", html=True), name="web")
    return app, network


def missing(folder: Path) -> list[str]:
    need = [
        "modelos/parakeet/encoder.int8.onnx",
        "modelos/parakeet/tokens.txt",
        "modelos/silero_vad.onnx",
        "web/painel.html",
    ]
    absent = [n for n in need if not (folder / n).is_file()]
    if not any((folder / n).is_file() for n in ("sinais.zip", "sinais/manifest.json")):
        absent.append("sinais.zip")
    return absent


def alert(text: str) -> None:
    log.error(text)
    if os.name == "nt" and os.environ.get("TF_LIBRAS_NAVEGADOR", "1") == "1":
        import ctypes

        ctypes.windll.user32.MessageBoxW(None, text, "TF Libras", 0x10)


def already_running(port: int) -> bool:
    from urllib.request import urlopen

    try:
        with urlopen(f"http://127.0.0.1:{port}/v1/tf/controle", timeout=2) as reply:
            return "visivel" in json.load(reply)
    except (OSError, ValueError):
        return False


def port_free(port: int) -> bool:
    import socket

    with socket.socket() as s:
        return s.connect_ex(("127.0.0.1", port)) != 0


def setup_log(data: Path) -> None:
    from logging.handlers import RotatingFileHandler

    # Programa sem janela preta: no Windows, stdout e stderr nem existem.
    if sys.stdout is None:
        sys.stdout = open(os.devnull, "w", encoding="utf-8")  # noqa: SIM115
    if sys.stderr is None:
        sys.stderr = open(os.devnull, "w", encoding="utf-8")  # noqa: SIM115
    data.mkdir(parents=True, exist_ok=True)
    file = RotatingFileHandler(
        data / "registro.txt", maxBytes=1_000_000, backupCount=2, encoding="utf-8"
    )
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(message)s",
        handlers=[file, logging.StreamHandler()],
    )


def read_sample(folder: Path) -> np.ndarray:
    import wave

    with wave.open(str(folder / "teste.wav")) as w:
        pcm = np.frombuffer(w.readframes(w.getnframes()), dtype="<i2")
    return pcm.astype(np.float32) / 32768.0


def session_open(port: int) -> bool:
    from urllib.request import urlopen

    try:
        urlopen(
            f"http://127.0.0.1:{port}/v1/sessions/tf-libras-sessao-principal", timeout=3
        ).close()
        return True
    except OSError:
        return False


def receive_apart(data: Path, count: int) -> list[np.ndarray]:
    """Recebe quadros em outro processo, como faria o vMix, com limite de tempo."""
    import subprocess

    out = data / "recebido.npy"
    out.unlink(missing_ok=True)
    itself = [] if getattr(sys, "frozen", False) else ["-m", "autolibras_stt.tf"]
    command = [sys.executable, *itself, "--receber", str(out), str(count)]
    with (data / "recebe.txt").open("wb") as notes:
        try:
            subprocess.run(
                command, timeout=60, stdin=subprocess.DEVNULL, stdout=notes, stderr=notes
            )
        except subprocess.TimeoutExpired:
            log.error("A recepção OMT não terminou em 60 s")
    frames = list(np.load(out)) if out.is_file() else []
    out.unlink(missing_ok=True)
    return frames


def receive_main(folder: Path, data: Path) -> None:
    import faulthandler

    from .omt import receive

    if sys.stderr:
        faulthandler.dump_traceback_later(45, file=sys.stderr)
    os.environ.setdefault("OMT_STORAGE_PATH", str(data / "omt"))
    at = sys.argv.index("--receber")
    frames = receive(folder / "omt", "omt://127.0.0.1:6400", int(sys.argv[at + 2]))
    if frames:
        np.save(sys.argv[at + 1], np.stack(frames))
    print("quadros", len(frames), flush=True)
    # A libomt pode demorar para fechar as conexões: o trabalho já acabou.
    os._exit(0)


def self_test(folder: Path, data: Path, network: Network, engine: Engine, port: int) -> int:
    """Confere o programa instalado inteiro: voz, avatar e vídeo recebido pela rede."""
    import faulthandler
    from urllib.request import Request as Call
    from urllib.request import urlopen

    # Se travar, o registro mostra onde.
    trace = (data / "travou.txt").open("w", encoding="utf-8")
    faulthandler.dump_traceback_later(240, file=trace)
    report: dict[str, Any] = {}
    try:
        report["voz"] = engine.transcribe(read_sample(folder))
        end = time.monotonic() + 120
        while time.monotonic() < end and not (network.output and network.output.fps >= 4):
            time.sleep(0.5)
        time.sleep(3)
        report["rede"] = network.status()
        before = receive_apart(data, 1)
        still = before[0].astype(np.int16) if before else None
        log.info("Autoteste: recebeu %s quadro parado", len(before))
        # A janela abre a sessão ao terminar de carregar.
        while time.monotonic() < end and not session_open(port):
            time.sleep(0.5)
        body = json.dumps({"text": "Bom dia a todos, sejam bem-vindos ao evento."}).encode()
        path = "/v1/sessions/tf-libras-sessao-principal/text"
        headers = {"Content-Type": "application/json"}
        urlopen(Call(f"http://127.0.0.1:{port}{path}", body, headers), timeout=10).close()
        time.sleep(1)
        after = receive_apart(data, 60)
        log.info("Autoteste: recebeu %s quadros sinalizando", len(after))
        report["recebidos"] = len(before) + len(after)
        moved = 0.0
        for frame in after if still is not None else []:
            moved = max(moved, float(np.abs(frame.astype(np.int16) - still).mean()))
        alpha = None if still is None else still[..., 3]
        report["corpo"] = None if alpha is None else round(float((alpha > 250).mean()), 3)
        report["transparente"] = None if alpha is None else round(float((alpha < 5).mean()), 3)
        report["movimento"] = round(moved, 2)
        report["fps"] = network.status().get("fps")
        report["ok"] = (
            "evento" in report["voz"].lower()
            and (report["corpo"] or 0) > 0.1
            and (report["transparente"] or 0) > 0.2
            and moved > 0.5
        )
    except Exception as error:  # noqa: BLE001
        log.exception("Autoteste")
        report["erro"], report["ok"] = repr(error), False
    text = json.dumps(report, ensure_ascii=False, indent=2)
    (data / "autoteste.json").write_text(text, encoding="utf-8")
    print(text)
    return 0 if report["ok"] else 1


def main() -> None:
    import uvicorn

    folder, data = base_dir(), data_dir()
    if "--receber" in sys.argv:
        receive_main(folder, data)
    setup_log(data)
    port = int(os.environ.get("TF_LIBRAS_PORTA", str(PORT)))
    testing = "--autoteste" in sys.argv
    show = os.environ.get("TF_LIBRAS_NAVEGADOR", "1") == "1" and not testing
    panel = f"http://localhost:{port}/painel.html"
    if already_running(port):
        if show:
            webbrowser.open(panel)
        return
    if absent := missing(folder):
        alert("Faltam arquivos do programa. Instale de novo.\n\n" + "\n".join(absent))
        raise SystemExit(1)
    if not port_free(port):
        alert(f"Outro programa está usando a porta {port}. Feche-o e abra o TF Libras de novo.")
        raise SystemExit(1)
    try:
        engine = ParakeetEngine(folder / "modelos" / "parakeet")
        app, network = build(folder, data, port, engine)
    except Exception as error:
        log.exception("Falha ao abrir")
        alert(f"O TF Libras não conseguiu abrir.\n\n{error}\n\nDetalhes em {data}")
        raise SystemExit(1) from error
    server = uvicorn.Server(
        uvicorn.Config(
            app,
            host="127.0.0.1",
            port=port,
            log_config=None,
            log_level="warning",
            ws_per_message_deflate=False,
        )
    )
    app.state.stop = lambda: setattr(server, "should_exit", True)
    # As janelas ficam ligadas o tempo todo: sem limite, a saída esperaria por elas.
    server.config.timeout_graceful_shutdown = 2
    result = {"code": 0}

    def after_start() -> None:
        while not server.started and not server.should_exit:
            time.sleep(0.1)
        if testing:
            network.preset = {"fundo": "", "aviso": False}
        if testing or network.wanted:
            network.start()
        if show:
            webbrowser.open(panel)
        if testing:
            result["code"] = self_test(folder, data, network, engine, port)
            server.should_exit = True

    threading.Thread(target=after_start, daemon=True).start()
    log.info("TF Libras pronto. Painel: %s", panel)
    try:
        server.run()
    finally:
        network.stop()
    raise SystemExit(result["code"])


if __name__ == "__main__":
    main()
