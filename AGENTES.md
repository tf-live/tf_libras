# Quem cuida do quê

O TF Libras é conferido pelos agentes do Tiago. Cada um tem uma parte, e a ordem de prioridade é uma só:

**sentido → gramática → rosto e tronco → mão → ritmo → imagem**

Beleza não compra sentido: se um ajuste de imagem muda dedo, palma ou expressão, o sinal original manda.

| Agente | Cuida de | Onde isso fica |
|---|---|---|
| **Nemer** | Tradução, gramática, rosto, janela de Libras, origem dos sinais | `packages/gloss-rules`, `mood.ts`, `mouthing.ts` e `timeline.ts`, `prova/nemer.txt`, [docs/nemer.md](docs/nemer.md) |
| **VanGogh** | Pessoa, roupa, luz, corpo vivo, ritmo do movimento | `packages/avatar-three` (`look.ts`, `shade.ts`, `shutter.ts`, `shirt.ts`, `person.ts`, `limbs.ts`, `drape.ts`, `cloth.ts`, `sheet.ts`, `body.ts`, `ease.ts`, `flow.ts`, `tempo.ts`, `contacts.ts`, `collision.ts`, `fingers.ts`, `framing.ts`, `settling.ts`), `tools/pessoa`, `tools/bancada` |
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

## Relatório do Doutor Bugiganga

Cada exame é feito por um agente separado, que recebe só o vídeo das 8 frases e as duas fotos de referência. Régua: abaixo de 70 em qualquer item, volta; de 70 a 84, sai com o aviso do defeito; 85 ou mais, aprovado.

| Exame | Rosto | Anatomia | Movimento | Expressão | Continuidade | Fotografia | Física | Tempo | Veredito |
|---|---|---|---|---|---|---|---|---|---|
| 1º | 66 | 45 | 55 | 48 | 82 | 57 | 38 | 70 | TRAVADO |
| 2º | 78 | 66 | 72 | 88 | 92 | 84 | 68 | 60 | TRAVADO |
| 3º | 83 | 72 | 78 | 80 | 90 | 82 | 74 | 58 | TRAVADO |
| 4º | 84 | 74 | 85 | 83 | 94 | 80 | 78 | 95 | LIBERADO COM RESSALVAS |
| 5º, da 0.4.0 | 83 | 74 | 84 | 78 | 95 | 82 | 79 | 93 | LIBERADO COM RESSALVAS |

**Veredito da 0.4.0, em 30/12/2026**: no tamanho da janela, rosto e mãos passam por gente filmada. O braço ainda entrega o 3D nos gestos largos.

O que falta, do mais grave ao mais leve:

1. **Cotovelo**: a ponta é redonda demais, com raio de 4,1 a 5,5 cm. Até uns 3 cm está bom.
2. **Braço levantado**: passa de 8 a 10 cm para 12 a 14 cm de grossura. O teto é uns 12 cm, igual nos dois lados.
3. **Braço aberto para o lado**: o antebraço encolhe entre o cotovelo e o punho, e a manga não enruga no punho dobrado.
4. **Lado do rosto**: a barba e a costeleta somem perto da orelha, e a orelha tem borda escura.
5. **Expressão**: o meio sorriso demora a sair na negação e na pergunta, e a boca abre pouco.
6. **Axila direita**: abre uma fenda preta de 0,2 a 0,3 segundo quando o braço cruza o peito.

Não estragar: semelhança do rosto, olhos e piscadas, mãos, contatos, arco do movimento, borrão, enquadramento e emenda entre as frases.

O exame vê folhas de quadros e quadro a quadro, não o vídeo correndo. Nenhum exame avalia a Libras.
