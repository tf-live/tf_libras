import { describe, expect, it } from "vitest";
import { ContextTranslator, normalizeSpeech, toGlossPro } from "./index";

const V = new Set(
  `BANCO BANCO&DINHEIRO BANCO&SENTAR SAIR CANCELAR REUNIÃO CHUVA % ROSA TODOS BEM_VINDO EVENTO
   MANGA MANGA&ROUPA MANGA&FRUTA TER DÚVIDA LEVANTAR&MÃO MÃO OBRIGADO SENTAR FECHAR ELE`.split(
    /\s+/,
  ),
);
describe("TF Libras", () => {
  it.each([
    ["mil novecentos e noventa e oito", "1998"],
    ["duas mil pessoas", "2000 pessoas"],
    ["quatrocentas e cinquenta", "450"],
    ["dois três", "2 3"],
    ["às 14h30", "às 14 horas 30"],
    ["R$ 1.500", "1500 reais"],
    ["trinta por cento", "30 porcento"],
    ["uma pergunta", "uma pergunta"],
    ["o som, o som falhou", "o som falhou"],
  ])("normaliza %s", (a, b) => expect(normalizeSpeech(a)).toBe(b));
  it("escolhe o sentido pela frase", () => {
    expect(toGlossPro("A manga da camisa.", V)).toContain("MANGA&ROUPA");
    expect(toGlossPro("Suco de manga.", V)).toContain("MANGA&FRUTA");
  });
  it("lembra das frases anteriores e esquece quando mandam", async () => {
    const t = new ContextTranslator();
    t.setVocabulary(V);
    await t.translate("Preciso sacar dinheiro.");
    expect((await t.translate("O banco fechou.")).gloss).toContain("BANCO&DINHEIRO");
    t.reset();
    expect((await t.translate("O banco fechou.")).gloss).toContain("BANCO FECHAR");
  });
  it("passiva, nomes e glossário", () => {
    expect(toGlossPro("A reunião foi cancelada.", V)).toBe("REUNIÃO CANCELAR [PONTO]");
    expect(toGlossPro("Com a Rosa.", V)).toContain("R O S A");
    const glossary = { correcoes: { "ti efe": "banco" }, nomes: { tiago: "T I A G O" } };
    expect(toGlossPro("Tiago, ti efe.", V, { glossary })).toBe("T I A G O BANCO [PONTO]");
  });
});
