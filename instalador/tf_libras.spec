from pathlib import Path

from PyInstaller.utils.hooks import collect_all, collect_submodules

dados, binarios, ocultos = [], [], collect_submodules("uvicorn") + collect_submodules("websockets")
for pacote in ("sherpa_onnx", "sherpa_onnx_core"):
    try:
        d, b, o = collect_all(pacote)
    except Exception:
        continue
    dados += d
    binarios += b
    ocultos += o
analise = Analysis(
    ["programa.py"],
    pathex=[str(Path(SPECPATH).parent / "services/stt-server/src")],
    datas=dados,
    binaries=binarios,
    hiddenimports=ocultos + ["httptools"],
    excludes=["tkinter", "faster_whisper", "playwright"],
)
pacote = PYZ(analise.pure)


def programa(nome, console):
    return EXE(
        pacote,
        analise.scripts,
        exclude_binaries=True,
        name=nome,
        icon=str(Path(SPECPATH) / "icone.ico"),
        console=console,
        upx=False,
    )


COLLECT(
    programa("TF Libras", False),
    # O mesmo programa com janela de texto: mostra o erro quando algo não abre.
    programa("TF Libras Diagnostico", True),
    analise.binaries,
    analise.datas,
    name="TF Libras",
    upx=False,
)
