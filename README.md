# TF Libras

Voz em português para Libras, ao vivo, com uma pessoa virtual realista. Roda no Windows, sem internet, e sai na rede em OMT para o vMix 29 ou mais novo.

**Baixar:** página [Releases](../../releases), arquivo `TF-Libras-Instalador.exe`.

## Como funciona

Áudio (mesa, interface ou VAC) → Parakeet (voz para texto) → tradutor com contexto → pessoa virtual → OMT na rede

| Parte | Onde fica |
|---|---|
| Tradutor com contexto | `packages/gloss-rules` (`normalize`, `senses`, `agreement`, `tf-lexicon`) |
| Pessoa: imagem | `packages/avatar-three` (`look`, `shade`, `shutter`, `shirt`) |
| Pessoa: braço e camiseta | `packages/avatar-three` (`person`, `limbs`, `drape`, `cloth`, `sheet`) |
| Pessoa: corpo, rosto e ritmo | `packages/avatar-three` (`body`, `ease`, `flow`, `tempo`, `mouthing`, `collision`) |
| Servidor, OMT e autoteste | `services/stt-server/src/autolibras_stt` (`tf.py`, `omt.py`, `navegador.py`) |
| Painel, janela e teste com surdos | `apps/web` (`painel`, `janela`, `avaliacao`) |
| Frases de prova | `prova` |
| Instalador | `instalador` |

- [AGENTES.md](AGENTES.md): quem confere cada parte e o que fazer antes de lançar uma versão.
- [docs/nemer.md](docs/nemer.md): cada regra de Libras, com a fonte e o que falta validar.
- [Fazer outra pessoa](packages/avatar-three/tools/pessoa/README.md) e [medir o movimento](packages/avatar-three/tools/bancada/README.md).
- [Teste com pessoas surdas](docs/avaliacao/protocolo.md).

Para lançar uma versão, mude o arquivo `VERSAO`. O GitHub compila o instalador num Windows, instala, e roda `TF Libras.exe --autoteste`, que confere voz, desenho e vídeo recebido por OMT. Só publica se passar. Os outros envios não compilam nada: para testar sem lançar, rode à mão em Actions. Num projeto privado, cada rodada sai da cota do mês da conta. O roteiro **Placa**, também à mão, desenha a pessoa completa no Direct3D 11.

Situação da tradução: **rascunho**, sem validação de pessoas surdas. É apoio, não substitui intérprete de Libras. Créditos e licenças: `instalador/LICENCAS.txt` e `licencas`. Baseado no [AutoLibras Tradutor](docs/AUTOLIBRAS.md) (MIT).
