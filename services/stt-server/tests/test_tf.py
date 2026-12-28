"""TF Libras: janela, saída de rede e planilhas do usuário."""

from __future__ import annotations

import csv
import json
from pathlib import Path

import numpy as np
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from autolibras_stt.omt import SIZES, OmtOutput, to_bgra
from autolibras_stt.tf import Network, add_tf_routes, version


@pytest.fixture
def program(tmp_path: Path) -> tuple[TestClient, Network, Path]:
    app, network = FastAPI(), Network(tmp_path, tmp_path, 8787)
    add_tf_routes(app, tmp_path, network, "9.9.9")
    return TestClient(app), network, tmp_path


def test_janela_segue_a_cartilha_por_padrao(program: tuple[TestClient, Network, Path]) -> None:
    client, _, _ = program
    state = client.get("/v1/tf/controle").json()
    assert state["janela"] == {
        "fundo": "#c3d9e8",
        "roupa": "#2b2a2c",
        "aviso": True,
        "boca": True,
        "quadros": 60,
    }
    assert state["ritmo"] == 60 and state["nitido"] is True


def test_janela_guarda_a_escolha(program: tuple[TestClient, Network, Path]) -> None:
    client, network, folder = program
    look = {"fundo": "", "roupa": "#1f2a44", "aviso": False, "boca": False, "quadros": 30}
    assert client.post("/v1/tf/janela", json=look).json() == look
    assert json.loads((folder / "config.json").read_text(encoding="utf-8"))["janela"] == look
    assert client.get("/v1/tf/controle").json()["janela"] == look
    assert network.rate == 30
    # Ligar e desligar a rede não apaga a aparência.
    network._save(rede=False)
    assert network.window == look


@pytest.mark.parametrize("wrong", [{"fundo": "red"}, {"roupa": ""}, {"quadros": 500}])
def test_janela_recusa_valor_estranho(
    program: tuple[TestClient, Network, Path], wrong: dict[str, object]
) -> None:
    assert program[0].post("/v1/tf/janela", json=wrong).status_code == 422


def test_config_estragado_volta_ao_padrao(program: tuple[TestClient, Network, Path]) -> None:
    client, _, folder = program
    (folder / "config.json").write_text('{"janela": ["x"]}', encoding="utf-8")
    assert client.get("/v1/tf/controle").json()["janela"]["fundo"] == "#c3d9e8"


def test_resposta_do_teste_vai_para_a_planilha(
    program: tuple[TestClient, Network, Path],
) -> None:
    client, _, folder = program
    answer = {
        "participante": "P01",
        "sessao": "1",
        "frase": "k1",
        "tipo": "condicao",
        "condicao": "propio",
        "texto": "Se chover, a festa vai ser cancelada.",
        "glosa": "SE CHOVER",
        "resposta": "=PERIGO()",
        "sentido": "certo",
        "naturalidade": 4,
    }
    for _ in range(2):
        assert client.post("/v1/tf/avaliacao", json=answer).status_code == 204
    with (folder / "avaliacao.csv").open(encoding="utf-8-sig", newline="") as f:
        header, *rows = list(csv.reader(f, delimiter=";"))
    assert header[:3] == ["quando", "versao", "participante"] and len(rows) == 2
    assert rows[0][1] == "9.9.9"
    # Fórmula vira texto.
    assert rows[0][header.index("resposta")] == "'=PERIGO()"


def test_quadro_vira_bgra_de_cima_para_baixo() -> None:
    for size, (width, height) in SIZES.items():
        image = np.zeros((height, width, 4), dtype=np.uint8)
        image[0, 0] = (10, 20, 30, 255)
        out = to_bgra(image.tobytes())
        assert len(image.tobytes()) == size and out.shape == (height, width, 4)
        assert out[-1, 0].tolist() == [30, 20, 10, 255]
    with pytest.raises(ValueError):
        to_bgra(b"1234")


def test_saida_aceita_os_dois_tamanhos(tmp_path: Path) -> None:
    output = OmtOutput(tmp_path)
    for size, (width, height) in SIZES.items():
        output.push(bytes(size))
        assert output.status()["tamanho"] == f"{width} × {height}"
    assert output.fresh


def test_versao(tmp_path: Path) -> None:
    assert version(tmp_path) == "desenvolvimento"
    (tmp_path / "VERSAO").write_text("0.4.0\n", encoding="utf-8")
    assert version(tmp_path) == "0.4.0"
