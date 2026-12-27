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
    pathex=["../services/stt-server/src"],
    datas=dados,
    binaries=binarios,
    hiddenimports=ocultos + ["httptools"],
    excludes=["tkinter", "faster_whisper", "playwright"],
)
exe = EXE(
    PYZ(analise.pure),
    analise.scripts,
    exclude_binaries=True,
    name="TF Libras",
    icon="icone.ico",
    console=False,
    upx=False,
)
COLLECT(exe, analise.binaries, analise.datas, name="TF Libras", upx=False)
