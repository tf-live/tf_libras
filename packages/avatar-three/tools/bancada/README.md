# Bancada

Abre a pessoa do programa com o relógio parado, para olhar e medir quadro a quadro. Não precisa de placa de vídeo.

```bash
export TF_SINAIS=/pasta/do/pacote/BR TF_ESBUILD=/caminho/esbuild
node folha.mjs "Bom dia a todos." /tmp/folha     # quadros em PNG
node laudo.mjs ../../../../prova/nemer.txt        # medidas do movimento
```

| Medida | Versão 0.4.0, nas 41 frases do Nemer | Olhe de novo se passar de |
|---|---|---|
| Giro mais rápido de uma junta | metade até 784 graus/s, pior 1.169 | 1.300 |
| Tranco de um quadro para o outro | metade até 426 graus/s, pior 854 | 1.000 |
| Punho | metade até 2,4 m/s, pior 3,6 | 4 |
| Ponta do dedo no quadro (1 é a borda) | metade até 0,98, pior 1,16 (mão que descansa, embaixo) | 1,2 |

Número bom não garante sinal bom: olhe também a folha de quadros. E nada aqui vale como teste de Libras, que se faz com pessoas surdas.
