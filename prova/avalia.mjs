import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const [, , mod, file, verb] = process.argv;
const m = await import(pathToFileURL(mod).href);
const man = JSON.parse(readFileSync(`${process.env.PACK}/manifest.json`));
const V = new Set(Object.keys(man.signs));
let ok = 0,
  tot = 0,
  cov = 0,
  n = 0,
  t = 0;
for (const l of readFileSync(file, "utf8").trim().split("\n")) {
  const [s, mu, no = ""] = l.split(";");
  const a = performance.now();
  const g = m.toGloss(s, V);
  t += performance.now() - a;
  const T = g.split(" ");
  const loose = (x) => x.replace("(+)", "");
  const bad = [];
  const L = T.map(loose);
  for (const q of mu.split(" ").filter(Boolean)) {
    if (
      !q
        .split("|")
        .some(
          (o) => L.includes(loose(o)) || (!o.includes("&") && L.some((x) => x.split("&")[0] === o)),
        )
    )
      bad.push(`falta ${q}`);
  }
  for (const q of no.split(" ").filter(Boolean)) if (L.includes(q)) bad.push(`sobra ${q}`);
  for (const k of L) {
    if (k.startsWith("[")) continue;
    n++;
    if (V.has(k) || /^\d+(,\d+)?$/.test(k) || (k.startsWith("NÃO_") && V.has(k.slice(4)))) cov++;
  }
  tot++;
  if (!bad.length) ok++;
  if (bad.length || verb)
    console.log(
      `${(bad.length ? "X " : "  ") + s}\n     ${g}${bad.length ? `\n     >> ${bad.join("; ")}` : ""}`,
    );
}
console.log(
  `${file}: ${ok}/${tot} certas; sinais encontrados ${cov}/${n} (${((100 * cov) / n).toFixed(1)}%); ${(t / tot).toFixed(2)} ms/frase`,
);
