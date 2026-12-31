import { describe, expect, it } from "vitest";
import { clothGeometry } from "./cloth";
import type { DrapeData } from "./drape";

const SHOULDER = [0.18, 1.36, 0];
const ALONG = [Math.SQRT1_2, -Math.SQRT1_2, 0];

/** Um tubo de pano no lugar da manga esquerda, da junta do ombro até 15,2 cm dela. */
function sleeve(): DrapeData {
  const [rings, around] = [16, 12];
  const rest: number[] = [];
  const faces: number[] = [];
  for (let r = 0; r <= rings; r++) {
    const s = 0.04 + (r / rings) * (0.152 - 0.04);
    for (let a = 0; a < around; a++) {
      const t = (2 * Math.PI * a) / around;
      const out = 0.055 * Math.cos(t);
      const [x, y] = [SHOULDER[0] ?? 0, SHOULDER[1] ?? 0];
      rest.push(x + (s + out) * Math.SQRT1_2, y - (s - out) * Math.SQRT1_2, 0.055 * Math.sin(t), 1);
      if (r === rings) continue;
      const [i, j] = [r * around + a, r * around + ((a + 1) % around)];
      faces.push(i, i + around, j, j, i + around, j + around);
    }
  }
  return {
    points: rest.length / 4,
    faces,
    rest: new Float32Array(rest),
    arm: { shoulder: SHOULDER, along: ALONG, middle: [0, 0, 1], out: [0, 0, 1], front: [1, 0, 0] },
  } as unknown as DrapeData;
}

describe("clothGeometry", () => {
  it("vira a boca da manga para dentro, sem deixar fresta", () => {
    const data = sleeve();
    const geometry = clothGeometry(data, true);
    const inset = geometry.getAttribute("inset");
    const outside = inset.count - Array.from(inset.array).filter((x) => x > 0).length;
    // A bainha existe e só fica perto da boca da manga.
    expect(inset.count).toBeGreaterThan(outside);
    const position = geometry.getAttribute("position");
    for (let i = outside; i < inset.count; i++) {
      const s =
        (position.getX(i) - (SHOULDER[0] ?? 0)) * (ALONG[0] ?? 0) +
        (position.getY(i) - (SHOULDER[1] ?? 0)) * (ALONG[1] ?? 0);
      expect(s).toBeGreaterThan(0.152 - 0.016);
    }
    // Toda beirada que sobra está do lado de dentro ou no ombro, nunca na boca da manga.
    const index = Array.from(geometry.getIndex()?.array ?? []);
    expect(Math.max(...index)).toBe(inset.count - 1);
    const edges = new Map<string, [number, number]>();
    for (let t = 0; t < index.length; t += 3) {
      const f = [index[t] ?? 0, index[t + 1] ?? 0, index[t + 2] ?? 0];
      for (let k = 0; k < 3; k++) {
        const [a, b] = [f[k] ?? 0, f[(k + 1) % 3] ?? 0];
        const key = a < b ? `${a}-${b}` : `${b}-${a}`;
        if (!edges.delete(key)) edges.set(key, [a, b]);
      }
    }
    for (const [a, b] of edges.values()) {
      const atMouth = (i: number) => i < outside && position.getY(i) < 1.28 && inset.getX(i) === 0;
      expect(atMouth(a) && atMouth(b)).toBe(false);
    }
  });
});
