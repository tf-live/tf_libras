# Pessoa realista

Faz `assets/pessoa.vrm` e `assets/pessoa-leve.vrm` a partir de `assets/autolibras.vrm` (corpo MakeHuman, CC0) e de duas fotos criadas por IA: `foto.png`, o retrato de uma pessoa inventada, e `maos.jpg`, o dorso e a palma. Com uma pessoa de verdade, só com autorização por escrito.

```bash
./refaz.sh            # uns 2 minutos; precisa de Python com numpy, scipy e opencv
```

| Roteiro | O que faz |
|---|---|
| `texturas.py` | Tira do modelo original as texturas dos olhos e da roupa |
| `pessoa.py` | Remodela a cabeça, as orelhas e o volume do cabelo pelo contorno e pelos traços da foto |
| `ombros.py` | Sobe o trapézio até o contorno da foto, arredonda o ombro e o cotovelo, na pele e na roupa |
| `pintar.py` | Põe a foto no rosto, no pescoço e nos olhos; completa a barba e a costeleta fio a fio, os lados e a nuca |
| `corpo.py` | Afina a base da mão até o punho, põe a foto das mãos dedo por dedo, veste a malha, faz as dobras e alisa tudo |
| `camiseta.py` | Malha preta de gola careca, punho e antebraço dentro da manga |
| `gola.py` | Ajusta a manga e a lateral ao corpo |
| `sobrancelha.py` | Sobrancelha que sobe inteira e pálpebra que fecha lisa |
| `compara.py` | Mede olho, boca e tom de pele contra a foto, e põe as duas lado a lado |
| `marcos.mjs` | Só para foto nova: acha os traços do rosto (`@mediapipe/face_mesh`) |

Para outra pessoa: foto de frente, com a mesma luz dos dois lados, fundo liso, 870 × 1380. Rode `marcos.mjs`, refaça os pontos marcados à mão (raiz das orelhas e pescoço em `pessoa.py`, altura da gola em `camiseta.py`) e depois `refaz.sh`.

## O que já se aprendeu

- **Compare com a foto, lado a lado e com números.** Olhar só o resultado enganou: a pele estava 20% mais clara e mais laranja que a foto, e ninguém tinha notado.
- **A luz da cena não pode somar com a luz da foto.** A pele do rosto segue a foto e a luz da cena só puxa um pouco (`src/look.ts`).
- **O olho também sai da foto**, com a sombra dos cílios e o reflexo. Olho desenhado, com o branco liso, é o que mais denuncia.
- **O pescoço idem.** A camiseta da foto sai e a pele continua por baixo.
- **Junta dobrada não pode achatar.** Misturar dois ossos numa faixa larga deixava o cotovelo parecendo cano cortado. A faixa é curta, e o programa arredonda a dobra (`src/joints.ts`, com as mesmas medidas de `corpo.py`).
- **Pelo não estica.** A sobrancelha anda inteira; quem estica é a pele de cima e de baixo.
- **O lado do rosto não sai da foto de frente.** De raspão, a barba virava uma faixa borrada: a pele ali é limpa e a barba é riscada fio a fio.
- **Meça o corpo em centímetros.** O punho da base tinha 4 cm de largura, medida de criança, e a manga justa mostrou. Homem adulto tem uns 6 por 4 (`PULSO`, em `camiseta.py`).
- **Olhe a mão de lado.** De frente ela estava certa; de lado era uma prancha com quina. A base afina até o punho, que tem uns dois terços da largura da palma, e o lado do mindinho é redondo.
- **A lateral da cabeça se confere girando.** Costeleta, borda da barba, lóbulo e volume do cabelo somem na foto de frente e aparecem quando a cabeça vira.
- **O punho da manga usa os pesos da pele de baixo.** Com pesos próprios, a boca da manga abria ou a pele furava o pano.
- **Pano preto também tem medida.** Na foto ele vai de 16 a 45 (de 255), sem brilho de cetim e sem preto puro (`CLOTH_LEVELS`, em `src/look.ts`).
- **A camisa também tem lado claro.** Na foto, a bochecha e o pano do lado da luz são uns 20% mais claros. Com o peito igual dos dois lados, o corpo parecia recortado e colado.
- **Cabelo aparado não é preto liso.** Do lado ele é um degradê cinza com mechas; pintado de uma cor só, virava um capacete quando a cabeça girava.
- **Teste a piscada em cada expressão.** Com a testa franzida, a pálpebra afinava e o olho aparecia por dentro dela.
- **Gente se julga inteira**: mão, ombro, roupa, pose parada e movimento pesam tanto quanto o rosto.
