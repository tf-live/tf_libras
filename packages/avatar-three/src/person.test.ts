import { describe, expect, it } from "vitest";
import { type PersonSource, readPerson } from "./person";

/** Um arquivo mínimo, com os tipos de número que o modelo usa. */
function source(): PersonSource {
  const buffer = new ArrayBuffer(4096);
  const arrays: Record<string, { type: string; shape: number[]; offset: number; scale?: number }> =
    {};
  let offset = 0;
  const put = (
    name: string,
    type: "f32" | "u16" | "i16" | "u8",
    shape: number[],
    values: number[],
    scale?: number,
  ) => {
    const bytes = { f32: 4, u16: 2, i16: 2, u8: 1 }[type];
    offset = Math.ceil(offset / 4) * 4;
    const Kind = { f32: Float32Array, u16: Uint16Array, i16: Int16Array, u8: Uint8Array }[type];
    new Kind(buffer, offset, values.length).set(values);
    arrays[name] = scale === undefined ? { type, shape, offset } : { type, shape, offset, scale };
    offset += bytes * values.length;
  };
  put("limbs.shapes", "i16", [1, 1, 2, 3], [100, 200, 300, -100, 0, 50], 1e-4);
  put("limbs.open", "u8", [1, 1, 2], [255, 51], 1 / 255);
  put("limbs.lines", "f32", [1, 4], [0.1, 0, 0, 1]);
  put("drape.faces", "u16", [1, 3], [0, 1, 0]);
  put("drape.rest", "f32", [2, 3], [1, 2, 3, 4, 5, 6]);
  put("drape.left", "f32", [2], [1, 0]);
  put("drape.mean", "f32", [2, 3], [6, 5, 4, 3, 2, 1]);
  put("drape.open", "f32", [2], [0.5, 0.25]);
  put("drape.guide", "f32", [2, 4], [1, 0, 0, 0, 0, 1, 0, 0]);
  put("drape.shapes", "i16", [1, 2, 3], [10, 20, 30, 40, 50, 60], 0.001);
  put("drape.shades", "i16", [1, 2], [-5, 5], 0.1);
  put("drape.poses", "f32", [1, 3], [0, -1, 0]);
  put("drape.gains", "f32", [1, 1], [2]);
  put("drape.hems", "f32", [1, 5], [0, 0, 0, 0, 0]);
  const tfPessoa = {
    bufferView: 7,
    arrays,
    limbs: { rows: 1, columns: 2, keys: 1, step: 10, upper: 0.272, fore: 0.258 },
    drape: { points: 2, folds: 1, reach: 0.3, hem: [0.14, 0, 0, 0, 0], arm: {} },
  };
  return {
    json: { extras: { tfPessoa } } as unknown as PersonSource["json"],
    getDependency: async (_, index) => {
      expect(index).toBe(7);
      return buffer;
    },
  };
}

const close = (list: ArrayLike<number>, wanted: number[]) => {
  expect(list.length).toBe(wanted.length);
  wanted.forEach((x, i) => {
    expect(list[i]).toBeCloseTo(x, 5);
  });
};

describe("readPerson", () => {
  it("num VRM comum não há braço nem camiseta", async () => {
    const plain: PersonSource = { json: {}, getDependency: async () => new ArrayBuffer(0) };
    expect(await readPerson(plain)).toBeUndefined();
  });

  it("desfaz as escalas e junta a posição com a luz de cada ponto", async () => {
    const person = await readPerson(source());
    close(person?.limbs.shapes ?? [], [0.01, 0.02, 0.03, 1, -0.01, 0, 0.005, 0.2]);
    close(person?.drape.rest ?? [], [1, 2, 3, 1, 4, 5, 6, 0]);
    close(person?.drape.mean ?? [], [6, 5, 4, 0.5, 3, 2, 1, 0.25]);
    close(person?.drape.shapes ?? [], [0.01, 0.02, 0.03, -0.5, 0.04, 0.05, 0.06, 0.5]);
    expect(person?.limbs.upper).toBe(0.272);
    expect(person?.drape.folds).toBe(1);
  });

  it("avisa quando o arquivo veio faltando pedaço", async () => {
    const broken = source();
    delete broken.json.extras?.tfPessoa?.arrays["drape.mean"];
    await expect(readPerson(broken)).rejects.toThrow("drape.mean");
  });
});
