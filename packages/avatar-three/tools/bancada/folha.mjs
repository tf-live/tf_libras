/** Quadros de uma frase: node folha.mjs "Bom dia a todos." pasta [quantos] [largura] */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { abre } from "./bancada.mjs";

const [, , frase, pasta, quantos = "12", largura = "1280"] = process.argv;
mkdirSync(pasta, { recursive: true });
const pessoa = await abre(+largura, Math.round((+largura * 1080) / 1280), { supersample: 1.5 });
await pessoa.passo(1 / 60, 30);
const glosa = await pessoa.traduz(frase);
const plano = await pessoa.toca(glosa);
console.log(glosa, `${plano.d.toFixed(2)} s`);
const total = Math.ceil((plano.d + 0.8) * 60);
let andou = 0;
for (let i = 0; i < +quantos; i++) {
  const alvo = Math.max(andou + 1, Math.round(((i + 0.5) * total) / +quantos));
  await pessoa.passo(1 / 60, alvo - andou, join(pasta, `${String(i).padStart(2, "0")}.png`));
  andou = alvo;
}
await pessoa.fecha();
