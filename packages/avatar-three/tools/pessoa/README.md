# Pessoa realista

Faz `assets/pessoa.vrm` e `assets/pessoa-leve.vrm` a partir de `assets/autolibras.vrm` (corpo MakeHuman, CC0) e de duas fotos criadas por IA: `foto.png`, o retrato de uma pessoa inventada, e `maos.jpg`, o dorso e a palma. Com uma pessoa de verdade, só com autorização por escrito.

```bash
./refaz.sh pasta             # uns 2 minutos; precisa de Python com numpy, scipy e opencv
./camiseta/refaz.sh pasta    # braço de gente, camiseta de pano e lado do rosto: uns 20 minutos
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
| `lado.py` | Por último, na pessoa já vestida: maxilar e orelha na largura da foto, orelha com a pele da foto e costeleta encostada no contorno do rosto |
| `compara.py` | Mede olho, boca e tom de pele contra a foto, e põe as duas lado a lado |
| `marcos.mjs` | Só para foto nova: acha os traços do rosto (`@mediapipe/face_mesh`) |

## Braço e camiseta

O braço e a camiseta não são malha com ossos. O programa calcula os pontos deles a cada quadro, na placa de vídeo, com as medidas guardadas dentro do próprio modelo (`extras.tfPessoa`, lido em `src/person.ts`).

| Roteiro, em `camiseta/` | O que faz |
|---|---|
| `proporcao.py` | Braço, antebraço, cabeça e pescoço no tamanho da tabela de medidas de homens adultos (ANSUR II) |
| `anatomia.py` | O braço desenhado pela anatomia: raio em cada altura, músculos, tendões, ponta do cotovelo, vinco da dobra e giro da palma. `python3 anatomia.py` mostra as medidas |
| `pele2.py`, `base_mao.py` | A pele: poros e pelos da foto das mãos, veias, sol do lado de fora, e o punho no mesmo tom da mão |
| `vestir2.py` | Corta a mão no punho, guarda a pele do braço, e deixa da roupa antiga só a gola |
| `molde2.py` | O molde da camiseta de manga curta |
| `simula2.py`, `pano.c` | A física do pano: estica, dobra, encosta no corpo e assenta |
| `treino.py` | Simula a camiseta com o braço em 222 direções tiradas dos sinais (`grade.npz`) |
| `aprende.py`, `junta.py` | Resume tudo em 48 dobras e guarda no modelo |
| `confere_pano.py` | Compara a camiseta do programa com a física inteira, em poses sorteadas dos sinais |

A pasta `mh/`, usada em `corpo_mh.py`, vem do [MakeHuman](https://github.com/makehumancommunity/makehuman) (CC0): `base.obj`, `default.mhskel`, `default_weights.mhw` e os três alvos de corpo masculino.

| Medida, em cm | Antes | Agora | Homens adultos, de 5% a 95% |
|---|---|---|---|
| Ombro ao cotovelo dobrado | 32,8 | 35,3 | 33,4 a 39,4 |
| Volta do antebraço dobrado | 23,6 | 28,6 | 27,5 a 34,8 |
| Volta do bíceps dobrado | não media | 31,2 | 30,3 a 41,8 |
| Volta do punho | 15,9 | 16,6 | 16,2 a 19,1 |
| Volta do pescoço | 34,2 | 38,0 | 36,0 a 44,3 |
| Largura da cabeça | 14,9 | 15,8 | 14,6 a 16,3 |

Fonte das medidas: [ANSUR II, 4.082 homens](https://apps.dtic.mil/sti/pdfs/ADA611869.pdf).

Para outra pessoa: foto de frente, com a mesma luz dos dois lados, fundo liso, 870 × 1380. Rode `marcos.mjs`, refaça os pontos marcados à mão (raiz das orelhas e pescoço em `pessoa.py`, altura da gola em `camiseta.py`) e depois `refaz.sh`.

## O que já se aprendeu

- **Compare com a foto, lado a lado e com números.** Olhar só o resultado enganou: a pele estava 20% mais clara e mais laranja que a foto, e ninguém tinha notado.
- **A luz da cena não pode somar com a luz da foto.** A pele do rosto segue a foto e a luz da cena só puxa um pouco (`src/look.ts`).
- **O olho também sai da foto**, com a sombra dos cílios e o reflexo. Olho desenhado, com o branco liso, é o que mais denuncia.
- **O pescoço idem.** A camiseta da foto sai e a pele continua por baixo.
- **Braço não se faz misturando dois ossos.** Com qualquer mistura o cotovelo vira cano ou bola. A pele é desenhada pela anatomia em 16 dobras, e o programa junta as duas vizinhas.
- **Roupa larga não esconde braço ruim, piora.** A manga comprida e solta deixava o braço sem músculo nem osso. À mostra e medido, ele passou a parecer de gente.
- **Compare com foto de homem na mesma pose.** O braço "torto" era o punho dobrado 50 graus no descanso, que ninguém faz. Só apareceu ao lado de fotos de verdade.
- **A ponta do cotovelo é um osso só.** De frente, com o antebraço em pé, ela tinha 6,2 cm de largura a 1 cm do fim e parecia uma clava. O olécrano tem uns 4, e só na altura dos epicôndilos chega a 8 (`LADO` e `PELE`, em `anatomia.py`).
- **Pele boa em pose ruim continua parecendo torta.** Com o braço já desenhado pela anatomia, os sinais ainda dobravam o punho a 80 graus. Meça as juntas no movimento, contra o limite de gente, e não só na pose parada.
- **Olhe uma folha de sinais sorteados.** As 8 frases do exame estavam limpas, e num sorteio de 96 sinais a pele do ombro furava a manga quando o braço cruzava o peito.
- **No vinco do cotovelo, cada pele segue a própria carne.** A do braço passa por baixo da do antebraço, e o vinco é onde as duas se cruzam. Costurar as duas dava serrilha.
- **Dobrado, a carne da frente sai da junta.** Sem isso ela furava as costas do cotovelo e fazia dois calombos.
- **Pano se simula antes, não ao vivo.** Dois lados iguais em 222 direções bastam: cada metade da camiseta segue o próprio braço, com 2 a 4 mm de diferença da física inteira.
- **O avesso do pano só existe na boca da manga, na gola e na barra.** Em outro lugar é uma dobra que passou para a frente da outra: desenhado como avesso, vira mancha preta.
- **Pelo não estica.** A sobrancelha anda inteira; quem estica é a pele de cima e de baixo.
- **O lado do rosto não sai da foto de frente.** De raspão, a barba virava uma faixa borrada: a pele ali é limpa e a barba é riscada fio a fio.
- **Meça o corpo em centímetros.** O punho da base tinha 4 cm de largura, medida de criança, e a manga justa mostrou. Homem adulto tem uns 6 por 4 (`PULSO`, em `camiseta.py`).
- **Olhe a mão de lado.** De frente ela estava certa; de lado era uma prancha com quina. A base afina até o punho, que tem uns dois terços da largura da palma, e o lado do mindinho é redondo.
- **Na foto de frente, o que passa do contorno do rosto é orelha.** A costeleta tinha sido pintada um centímetro para trás, em cima dela: de frente virava um borrão escuro, como um brinco preto. Ela mora na faixa que se vê de raspão, bem no contorno.
- **A lateral da cabeça se confere girando.** Costeleta, borda da barba, lóbulo e volume do cabelo somem na foto de frente e aparecem quando a cabeça vira.
- **O punho da manga usa os pesos da pele de baixo.** Com pesos próprios, a boca da manga abria ou a pele furava o pano.
- **Pano preto também tem medida.** Na foto ele vai de 16 a 45 (de 255), sem brilho de cetim e sem preto puro (`CLOTH_LEVELS`, em `src/look.ts`).
- **A camisa também tem lado claro.** Na foto, a bochecha e o pano do lado da luz são uns 20% mais claros. Com o peito igual dos dois lados, o corpo parecia recortado e colado.
- **Cabelo aparado não é preto liso.** Do lado ele é um degradê cinza com mechas; pintado de uma cor só, virava um capacete quando a cabeça girava.
- **Teste a piscada em cada expressão.** Com a testa franzida, a pálpebra afinava e o olho aparecia por dentro dela.
- **Gente se julga inteira**: mão, ombro, roupa, pose parada e movimento pesam tanto quanto o rosto.
