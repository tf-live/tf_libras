import { describe, expect, it } from "vitest";
import { mouthCues, mouthPhones, mouthWord } from "./mouthing";

const shapes = (word: string) => mouthPhones(word).flatMap((p) => (p.shape ? [p.shape] : []));

describe("mouthWord", () => {
  it("tira do rótulo o que não se fala", () => {
    expect(mouthWord("BOM_DIA")).toBe("BOM DIA");
    expect(mouthWord("1S_AVISAR_2S")).toBe("AVISAR");
    expect(mouthWord("MANGA&FRUTA")).toBe("MANGA");
    expect(mouthWord("19")).toBe("UM NOVE");
  });
});

describe("mouthPhones", () => {
  it("abre nas vogais e fecha em P, B e M", () => {
    expect(shapes("ÁGUA")).toEqual(["aa", "ou", "aa"]);
    expect(shapes("MAPA")).toEqual(["mouthPress", "aa", "mouthPress", "aa"]);
  });

  it("não mostra o U de QUE nem o M que só deixa a vogal nasal", () => {
    expect(shapes("QUERER")).toEqual(["ee", "ee"]);
    expect(shapes("BOM")).toEqual(["mouthPress", "oh"]);
  });

  it("reduz palavra comprida", () => {
    const vowels = mouthPhones("ACESSIBILIDADE").filter((p) => p.length === 1);
    expect(vowels).toHaveLength(5);
  });
});

describe("mouthCues", () => {
  it("cabe no tempo do sinal e segue a ordem da palavra", () => {
    const cues = mouthCues("EVENTO", 2, 0.4);
    expect(cues.map((c) => c.shape)).toEqual(["ee", "mouthPress", "ee", "oh"]);
    expect(Math.min(...cues.map((c) => c.start))).toBeGreaterThanOrEqual(1.95 - 1e-9);
    expect(Math.max(...cues.map((c) => c.end))).toBeLessThanOrEqual(2.45 + 1e-9);
    const starts = cues.map((c) => c.start);
    expect(starts).toEqual([...starts].sort((a, b) => a - b));
  });

  it("num sinal curto demais fala só o começo da palavra", () => {
    const all = mouthCues("TELEVISÃO", 0, 2).length;
    expect(mouthCues("TELEVISÃO", 0, 0.2).length).toBeLessThan(all);
    expect(mouthCues("TELEVISÃO", 0, 0.2).length).toBeGreaterThan(0);
  });
});
