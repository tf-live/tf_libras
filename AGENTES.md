# Quem cuida do quê

O TF Libras é conferido pelos agentes do Tiago. Cada um tem uma parte, e a ordem de prioridade é uma só:

**sentido → gramática → rosto e tronco → mão → ritmo → imagem**

Beleza não compra sentido: se um ajuste de imagem muda dedo, palma ou expressão, o sinal original manda.

| Agente | Cuida de | Onde isso fica |
|---|---|---|
| **Nemer** | Tradução, gramática, rosto, janela de Libras, origem dos sinais | `packages/gloss-rules`, `mood.ts`, `mouthing.ts` e `timeline.ts`, `prova/nemer.txt`, [docs/nemer.md](docs/nemer.md) |
| **VanGogh** | Pessoa, roupa, luz, corpo vivo, ritmo do movimento | `packages/avatar-three` (`look.ts`, `shade.ts`, `shutter.ts`, `joints.ts`, `body.ts`, `flow.ts`, `tempo.ts`, `contacts.ts`, `collision.ts`, `fingers.ts`, `framing.ts`, `settling.ts`), `tools/pessoa`, `tools/bancada` |
| **VanHalen** | Áudio que entra, vMix, rede, operação no evento | `services/stt-server` (`omt.py`, `tf.py`), `apps/web` (`painel`, `janela`) |
| **Doutor Bugiganga** | Exame do vídeo pronto, sem saber o que se suspeita | Relatório abaixo |

O LIBERADO do Doutor vale para imagem e movimento. Em Libras, quem dá a palavra final é gente: pessoa surda fluente e tradutor-intérprete habilitado.

## Antes de lançar uma versão

1. **Nemer**: `prova/nemer.txt` com as 41 frases certas, e nenhuma regra nova sem etiqueta e fonte em `docs/nemer.md`.
2. **VanGogh**: laudo da `tools/bancada` dentro da tabela, e a pessoa ao lado da foto de referência.
3. **VanHalen**: `--autoteste` passa, com voz, desenho e vídeo recebido por OMT.
4. **Doutor Bugiganga**: roda como agente separado, só com o vídeo e as fotos.
5. Mude o arquivo `VERSAO`. O GitHub compila, instala, testa no Windows e publica.

## Regras que não mudam

- Sinal, regra de gramática e fonte não se inventam. Palavra sem sinal é soletrada.
- Pessoa inventada, ou pessoa real só com autorização por escrito.
- Sinal de vídeo de outra pessoa não entra na base sem autorização.
- Ferramenta que gasta crédito, só com o sim do Tiago.
- Até haver teste com pessoas surdas, a situação é **RASCUNHO**: o aviso de tradução automática fica ligado e o programa não substitui intérprete.
