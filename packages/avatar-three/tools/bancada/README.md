# Bancada

Abre a pessoa do programa com o relógio parado, para olhar e medir quadro a quadro. Não precisa de placa de vídeo.

```bash
export TF_SINAIS=/pasta/do/pacote/BR TF_ESBUILD=/caminho/esbuild
node folha.mjs "Bom dia a todos." /tmp/folha     # quadros em PNG
node laudo.mjs ../../../../prova/nemer.txt        # medidas do movimento
TF_DESENHO=d3d11-warp node placa.mjs placa.png    # desenho completo noutro motor (no Windows, o Direct3D)
```

`placa.mjs` não precisa do pacote de sinais. O roteiro **Placa** do GitHub roda esse teste num Windows.

| Medida | Versão 0.5.0, nas 41 frases do Nemer | Olhe de novo se passar de |
|---|---|---|
| Giro mais rápido de uma junta | metade até 655 graus/s, pior 963 | 1.150 |
| Tranco de um quadro para o outro | metade até 126 graus/s, pior 447 | 550 |
| Punho | metade até 2,0 m/s, pior 2,8 | 3,5 |
| Arranco do punho: quanto o passo muda de um quadro para o outro | metade até 9 mm, pior 14 | 20 |
| Arranco do cotovelo | metade até 7 mm, pior 13 | 15 |
| Ponta do dedo no quadro (1 é a borda) | metade até 0,91, pior 1,03 por 0,1 segundo, na mão que sai do descanso | 1,00 |

Número bom não garante sinal bom: olhe também a folha de quadros. E nada aqui vale como teste de Libras, que se faz com pessoas surdas.
