/**
 * Confere se o desenho completo compila e aparece num motor de desenho.
 *
 *   TF_DESENHO=d3d11-warp node placa.mjs saida.png
 *
 * No Windows, `d3d11-warp` é o Direct3D 11 da placa, feito no processador: lento, mas passa
 * pelo mesmo tradutor de programas de uma placa de verdade.
 */
import { abre } from "./bancada.mjs";

const saida = process.argv[2] ?? "placa.png";
const bancada = await abre(640, 540, { supersample: 1 }, "montaPalco");
console.log("motor:", await bancada.motor());
const { ms, cores } = await bancada.acena(saida);
console.log("milissegundos por quadro:", ms.join(", "));
for (let i = 0; i < cores.length; i += 24) console.log("cores:", cores.slice(i, i + 24).join(" "));
for (const queixa of bancada.queixas) console.log("ERRO", queixa);
console.log(bancada.queixas.length ? "FALHOU" : "OK", saida);
await bancada.fecha();
process.exit(bancada.queixas.length ? 1 : 0);
