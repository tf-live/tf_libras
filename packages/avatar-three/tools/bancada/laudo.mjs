/**
 * Laudo de movimento: node laudo.mjs prova/nemer.txt
 *
 * Para cada frase, o maior giro e o maior tranco de uma junta, a maior velocidade do punho, o
 * maior arranco do punho e do cotovelo (quanto o passo muda de um quadro para o outro) e quanto a
 * ponta de um dedo saiu do quadro (1 é a borda).
 */
import { readFileSync } from "node:fs";
import { abre } from "./bancada.mjs";

const GRAUS = 180 / Math.PI;
const entre = (a, b) =>
  2 * GRAUS * Math.acos(Math.min(1, Math.abs(a.reduce((soma, x, i) => soma + x * b[i], 0))));

const frases = readFileSync(process.argv[2], "utf8")
  .split("\n")
  .map((linha) => linha.split(";")[0].trim())
  .filter((frase) => frase && !frase.startsWith("#"));
const pessoa = await abre(1280, 1080, { supersample: 1 });
const juntas = await pessoa.juntas();
await pessoa.passo(1 / 60, 30);
const linhas = [];
const UNIDADES = {
  giro: "graus/s",
  tranco: "graus/s por quadro",
  punho: "m/s",
  "arranco do punho": "mm por quadro",
  "arranco do cotovelo": "mm por quadro",
  borda: "",
};
for (const frase of frases) {
  await pessoa.para();
  await pessoa.passo(1 / 60, 30);
  const plano = await pessoa.toca(await pessoa.traduz(frase));
  if (!plano) continue;
  const quadros = await pessoa.mede(Math.ceil((plano.d + 0.6) * 60));
  const pior = Object.fromEntries(Object.keys(UNIDADES).map((nome) => [nome, [0, ""]]));
  const anota = (nome, valor, onde) => {
    if (valor > pior[nome][0]) pior[nome] = [valor, onde];
  };
  const giro = quadros.map((quadro, i) =>
    quadro.giro.map((q, k) => (i ? 60 * entre(q, quadros[i - 1].giro[k]) : 0)),
  );
  quadros.forEach((quadro, i) => {
    const quando = `em ${(i / 60).toFixed(2)}s`;
    anota("borda", quadro.borda, quando);
    if (i < 2) return;
    giro[i].forEach((v, k) => {
      anota("giro", v, `${juntas[k]} ${quando}`);
      anota("tranco", Math.abs(v - giro[i - 1][k]), `${juntas[k]} ${quando}`);
    });
    ["esquerdo", "direito"].forEach((lado, k) => {
      const passo = (parte, n) =>
        quadros[n][parte][k].map((x, eixo) => x - quadros[n - 1][parte][k][eixo]);
      anota("punho", 60 * Math.hypot(...passo("punho", i)), `${lado} ${quando}`);
      for (const parte of ["punho", "cotovelo"]) {
        const antes = passo(parte, i - 1);
        const muda = passo(parte, i).map((x, eixo) => x - antes[eixo]);
        anota(`arranco do ${parte}`, 1000 * Math.hypot(...muda), `${lado} ${quando}`);
      }
    });
  });
  linhas.push({ frase, ...pior });
}
for (const [nome, unidade] of Object.entries(UNIDADES)) {
  const ordem = linhas.toSorted((a, b) => b[nome][0] - a[nome][0]);
  const meio = ordem[ordem.length >> 1][nome][0];
  console.log(`${nome} ${unidade}: metade das frases até ${meio.toFixed(2)}`);
  for (const linha of ordem.slice(0, 5)) {
    console.log(`  ${linha[nome][0].toFixed(2)} ${linha[nome][1]} · ${linha.frase}`);
  }
}
await pessoa.fecha();
