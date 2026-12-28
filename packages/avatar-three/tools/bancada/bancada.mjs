/**
 * Abre a pessoa do programa num navegador escondido, com o relógio parado.
 *
 * Variáveis: TF_SINAIS (pasta do pacote, com manifest.json), TF_MODELO (outro .vrm),
 * TF_ESBUILD (o comando esbuild, se não estiver no PATH) e TF_CHROME.
 */
import { execFileSync } from "node:child_process";
import { createReadStream, existsSync, mkdtempSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright-core";

const aqui = import.meta.dirname;
const raiz = resolve(aqui, "../../../..");
const TIPOS = { js: "text/javascript; charset=utf-8", json: "application/json" };

export async function abre(largura = 1280, altura = 1080, palco = {}) {
  const sinais = process.env.TF_SINAIS;
  if (!sinais) throw new Error("Diga em TF_SINAIS onde está a pasta do pacote de sinais");
  const pasta = mkdtempSync(join(tmpdir(), "bancada-"));
  execFileSync(process.env.TF_ESBUILD ?? "esbuild", [
    join(aqui, "pagina.ts"),
    "--bundle",
    `--outfile=${pasta}/pagina.js`,
    "--loader:.vrm=file",
    '--define:import.meta.url="http://localhost/"',
    "--log-level=error",
  ]);
  const modelo = process.env.TF_MODELO ?? join(raiz, "packages/avatar-three/assets/pessoa.vrm");
  const arquivo = (url) => {
    if (url === "/pagina.js") return join(pasta, "pagina.js");
    if (url === "/modelo.vrm") return modelo;
    if (url === "/sinonimos.json") return join(raiz, "apps/web/public/sinonimos.json");
    return url.startsWith("/sinais/") ? join(sinais, url.slice(8)) : "";
  };
  const servidor = http.createServer((pedido, resposta) => {
    const url = decodeURIComponent((pedido.url ?? "/").split("?")[0]);
    if (url === "/") {
      resposta.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      return resposta.end('<body style="margin:0"><script src="/pagina.js"></script>');
    }
    const caminho = arquivo(url);
    if (!caminho || !existsSync(caminho)) {
      resposta.writeHead(404);
      return resposta.end();
    }
    const tipo = TIPOS[caminho.split(".").pop()] ?? "application/octet-stream";
    resposta.writeHead(200, { "content-type": tipo });
    createReadStream(caminho).pipe(resposta);
  });
  await new Promise((pronto) => servidor.listen(0, "127.0.0.1", pronto));
  const navegador = await chromium.launch({
    executablePath: process.env.TF_CHROME ?? "/usr/bin/google-chrome",
    args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  const pagina = await navegador.newPage({ viewport: { width: 1300, height: 1300 } });
  pagina.on("pageerror", (erro) => console.error("ERRO", erro.message));
  await pagina.goto(`http://127.0.0.1:${servidor.address().port}/`);
  await pagina.evaluate((o) => monta(o), { w: largura, h: altura, stage: palco });
  const chama = (nome, ...dados) =>
    pagina.evaluate(([nome, dados]) => window[nome](...dados), [nome, dados]);
  return {
    /** Anda `n` quadros; com `saida`, grava o último em PNG. */
    passo: async (dt, n, saida) => {
      const imagem = await chama("passo", dt, n, Boolean(saida));
      if (saida) writeFileSync(saida, Buffer.from(imagem.split(",")[1], "base64"));
    },
    traduz: (texto) => chama("traduz", texto),
    toca: (glosa) => chama("toca", glosa),
    para: () => chama("para"),
    mede: (n) => chama("mede", n),
    juntas: () => pagina.evaluate(() => window.JUNTAS),
    fecha: async () => {
      await navegador.close();
      servidor.close();
    },
  };
}
