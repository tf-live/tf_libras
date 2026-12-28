# Pessoa realista

Gera `assets/pessoa.vrm` a partir de `assets/autolibras.vrm` (CC0) e de `foto.png`, o retrato
de uma pessoa fictícia feito por IA. Para outra pessoa, troque a foto (de frente, fundo liso,
870×1380) e refaça os pontos marcados à mão em `pessoa.py` (orelhas e pescoço) e `pintar.py` (gola).
Com uma pessoa de verdade, só com autorização por escrito.

1. `marcos.mjs`: acha os traços do rosto na foto e no modelo (`@mediapipe/face_mesh`).
2. `pessoa.py`: remodela a cabeça para os traços baterem com a foto.
3. `pintar.py`: aplica a foto na pele, escurece a roupa e grava o modelo novo.

Os caminhos dos scripts apontam para a pasta de trabalho onde foram usados (`~/w/vrm`).
