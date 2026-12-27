# TF Libras

Voz em português para Libras, ao vivo, com avatar 3D. Roda no Windows, sem internet, e sai na rede em OMT com fundo transparente para o vMix 29 ou mais novo.

**Baixar:** página [Releases](../../releases), arquivo `TF-Libras-Instalador.exe`.

## Como funciona

Áudio (mesa, interface ou VAC) → Parakeet (voz para texto) → tradutor com contexto → avatar → OMT na rede

| Parte | Onde fica |
|---|---|
| Tradutor com contexto | `packages/gloss-rules` (`normalize`, `senses`, `tf-lexicon`) |
| Servidor, OMT e autoteste | `services/stt-server/src/autolibras_stt` (`tf.py`, `omt.py`, `navegador.py`) |
| Painel e janela | `apps/web` (`painel`, `janela`) |
| Frases de prova | `prova` |
| Instalador | `instalador` |

A cada envio, o GitHub compila o instalador num Windows, instala, e roda `TF Libras.exe --autoteste`, que confere voz, avatar e vídeo recebido por OMT. Só publica se passar. Para lançar uma versão, mude o arquivo `VERSAO`.

É apoio, não substitui intérprete de Libras. Créditos e licenças: `instalador/LICENCAS.txt` e `licencas`. Baseado no [AutoLibras Tradutor](docs/AUTOLIBRAS.md) (MIT).
