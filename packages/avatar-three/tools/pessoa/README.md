# Pessoa realista

Faz `assets/pessoa.vrm` e `assets/pessoa-leve.vrm` a partir de `assets/autolibras.vrm` (corpo MakeHuman, CC0) e de duas fotos criadas por IA: `foto.png`, o retrato de uma pessoa inventada, e `maos.jpg`, o dorso e a palma. Com uma pessoa de verdade, só com autorização por escrito.

```bash
./refaz.sh            # uns 2 minutos; precisa de Python com numpy, scipy e opencv
```

| Roteiro | O que faz |
|---|---|
| `texturas.py` | Tira do modelo original as texturas dos olhos e da roupa |
| `pessoa.py` | Remodela a cabeça e as orelhas pelo contorno e pelos traços da foto |
| `pintar.py` | Põe a foto no rosto, no pescoço e nos olhos, e completa os lados e a nuca |
| `corpo.py` | Põe a foto das mãos dedo por dedo, ajusta a camisa, faz as dobras e alisa a malha |
| `gola.py` | Desenha a gola da camisa |
| `compara.py` | Mede olho, boca e tom de pele contra a foto, e põe as duas lado a lado |
| `marcos.mjs` | Só para foto nova: acha os traços do rosto (`@mediapipe/face_mesh`) |

Para outra pessoa: foto de frente, com a mesma luz dos dois lados, fundo liso, 870 × 1380. Rode `marcos.mjs`, refaça os pontos marcados à mão (raiz das orelhas e pescoço em `pessoa.py`, gola da camiseta em `pintar.py`) e depois `refaz.sh`.

## O que já se aprendeu

- **Compare com a foto, lado a lado e com números.** Olhar só o resultado enganou: a pele estava 20% mais clara e mais laranja que a foto, e ninguém tinha notado.
- **A luz da cena não pode somar com a luz da foto.** A pele do rosto segue a foto e a luz da cena só puxa um pouco (`src/look.ts`).
- **O olho também sai da foto**, com a sombra dos cílios e o reflexo. Olho desenhado, com o branco liso, é o que mais denuncia.
- **O pescoço idem.** A camiseta da foto sai e a pele continua por baixo.
- **Gente se julga inteira**: mão, ombro, roupa, pose parada e movimento pesam tanto quanto o rosto.
