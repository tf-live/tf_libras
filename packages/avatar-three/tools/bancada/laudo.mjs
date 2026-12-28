/**
 * Laudo de movimento: node laudo.mjs prova/nemer.txt
 *
 * Para cada frase, o maior giro e o maior tranco de uma junta, a maior velocidade do punho e
 * quanto a ponta de um dedo saiu do quadro (1 é a borda).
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
for (const frase of frases) {
  await pessoa.para();
  await pessoa.passo(1 / 60, 30);
  const plano = await pessoa.toca(await pessoa.traduz(frase));
  if (!plano) continue;
  const quadros = await pessoa.mede(Math.ceil((plano.d + 0.6) * 60));
  const pior = { giro: [0, ""], tranco: [0, ""], punho: [0, ""], borda: [0, ""] };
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
    quadro.punho.forEach((p, k) => {
      const v = 60 * Math.hypot(...p.map((x, eixo) => x - quadros[i - 1].punho[k][eixo]));
      anota("punho", v, `${k ? "direito" : "esquerdo"} ${quando}`);
    });
  });
  linhas.push({ frase, ...pior });
}
const UNIDADES = { giro: "graus/s", tranco: "graus/s por quadro", punho: "m/s", borda: "" };
for (const [nome, unidade] of Object.entries(UNIDADES)) {
  const ordem = linhas.toSorted((a, b) => b[nome][0] - a[nome][0]);
  const meio = ordem[ordem.length >> 1][nome][0];
  console.log(`${nome} ${unidade}: metade das frases até ${meio.toFixed(2)}`);
  for (const linha of ordem.slice(0, 5)) {
    console.log(`  ${linha[nome][0].toFixed(2)} ${linha[nome][1]} · ${linha.frase}`);
  }
}
await pessoa.fecha();
