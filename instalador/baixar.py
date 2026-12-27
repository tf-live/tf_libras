"""Baixa e confere o que entra no instalador: voz, sinais e OMT."""
import hashlib, json, os, shutil, sys, tarfile, urllib.request, zipfile
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
TEMP, DESTINO = RAIZ / "baixados", RAIZ / "build" / "programa"
SHERPA = ("k2-fsa/sherpa-onnx", "asr-models")
VOZ = "sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8.tar.bz2"
OMT = "OpenMediaTransport.Binaries.Release.v1.0.0.19.zip"
SINAIS = "26ffed7e8c85b9735f8a28e5e171b5636f339946"
# None: ainda não fixado; confere com o valor publicado pelo GitHub e mostra no registro.
SHA256 = {
    OMT: "c62460174499dabe703e3e57372daf5f1dd95f890355d11e30052b9ed35bdac4",
    "silero_vad.onnx": "9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6",
    VOZ: "45894326b0394a80b928be7f80dad937e94275acd0ebbd8de356c95f4d539f9d",
}


def publicado(repo: str, tag: str, nome: str) -> str | None:
    pedido = urllib.request.Request(f"https://api.github.com/repos/{repo}/releases/tags/{tag}")
    if token := os.environ.get("GH_TOKEN"):
        pedido.add_header("Authorization", f"Bearer {token}")
    id_ = json.load(urllib.request.urlopen(pedido, timeout=60))["id"]
    for pagina in range(1, 30):
        url = f"https://api.github.com/repos/{repo}/releases/{id_}/assets?per_page=100&page={pagina}"
        p = urllib.request.Request(url, headers=dict(pedido.header_items()))
        lista = json.load(urllib.request.urlopen(p, timeout=60))
        if not lista:
            return None
        for item in lista:
            if item["name"] == nome:
                return (item.get("digest") or "").removeprefix("sha256:") or None
    return None


def baixar(url: str, nome: str) -> Path:
    TEMP.mkdir(exist_ok=True)
    destino = TEMP / nome
    if not destino.exists():
        print("baixando", nome, flush=True)
        with urllib.request.urlopen(url, timeout=120) as r, destino.open("wb") as f:
            shutil.copyfileobj(r, f, 1 << 20)
    return destino


def release(repo: str, tag: str, nome: str) -> Path:
    arquivo = baixar(f"https://github.com/{repo}/releases/download/{tag}/{nome}", nome)
    with arquivo.open("rb") as f:
        soma = hashlib.file_digest(f, "sha256").hexdigest()
    esperado = SHA256[nome] or publicado(repo, tag, nome)
    print(f"sha256 {nome} {soma}", flush=True)
    if soma != esperado:
        sys.exit(f"{nome}: esperava {esperado}, veio {soma}")
    return arquivo


def main() -> None:
    shutil.rmtree(DESTINO, ignore_errors=True)
    voz, omt = DESTINO / "modelos" / "parakeet", DESTINO / "omt"
    voz.mkdir(parents=True)
    omt.mkdir()
    with tarfile.open(release(*SHERPA, VOZ), "r:bz2") as t:
        for item in t:
            if item.isfile() and "test_wavs" not in item.name:
                with t.extractfile(item) as a, (voz / Path(item.name).name).open("wb") as b:
                    shutil.copyfileobj(a, b, 1 << 20)
    shutil.copy(release(*SHERPA, "silero_vad.onnx"), DESTINO / "modelos")
    with zipfile.ZipFile(release("openmediatransport/libomtnet", "v1.0.0.19", OMT)) as z:
        for nome in ("libomt.dll", "libvmx.dll"):
            (omt / nome).write_bytes(z.read(f"Libraries/Winx64/{nome}"))
    # O commit fixa o conteúdo; o .zip do GitHub pode mudar de bytes sem mudar de conteúdo.
    sinais = baixar(f"https://github.com/lucas-arantes/autolibras-sinais/archive/{SINAIS}.zip", "sinais.zip")
    with zipfile.ZipFile(sinais) as z:
        quantos = sum(n.endswith(".glb") for n in z.namelist())
        if quantos < 23_000 or z.testzip():
            sys.exit(f"Pacote de sinais incompleto: {quantos}")
    shutil.copy(sinais, DESTINO / "sinais.zip")
    shutil.copytree(RAIZ / "apps" / "web" / "dist", DESTINO / "web")
    shutil.copytree(RAIZ / "licencas", DESTINO / "licencas")
    shutil.copy(RAIZ / "instalador" / "teste.wav", DESTINO)
    shutil.copy(RAIZ / "instalador" / "LEIA-ME.txt", DESTINO)
    for p in sorted(DESTINO.iterdir()):
        tamanho = sum(f.stat().st_size for f in ([p] if p.is_file() else p.rglob("*")) if f.is_file())
        print(f"{tamanho >> 20:5} MB  {p.name}")


main()
