import { Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { type DrapeData, Folds, sleeveBone, weave } from "./drape";

const ARM = {
  shoulder: [0.18, 1.36, 0.02],
  along: [0.66, -0.75, 0],
  middle: [0.3, -0.62, 0.72],
  out: [0.75, 0.66, 0],
  front: [0, 0, 1],
};

/** Três direções simuladas e duas dobras: uma aparece só na primeira, a outra só na segunda. */
function data(): DrapeData {
  const poses = new Float32Array([0, -1, 0, 1, 0, 0, 0, 0, 1]);
  return {
    points: 0,
    folds: 2,
    faces: [],
    rest: new Float32Array(),
    mean: new Float32Array(),
    guide: new Float32Array(),
    shapes: new Float32Array(),
    arm: ARM,
    poses,
    gains: new Float32Array([1, 0, 0, 2, 0, 0]),
    // Boca da manga: 1 cm mais perto do ombro com o braço para o lado.
    hems: new Float32Array([0, 0, 0, 0, 0, -0.01, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
    hem: [0.14, 0, 0, 0, 0],
    reach: 0.3,
  };
}

describe("Folds", () => {
  it("em cada direção simulada aparecem as dobras dela", () => {
    const folds = new Folds(data());
    const down = Array.from(folds.step(new Vector3(0, -1, 0), 0));
    expect(down[0]).toBeCloseTo(1, 3);
    expect(down[1]).toBeCloseTo(0, 3);
    expect(down[2]).toBeCloseTo(0.14, 4);
    const aside = Array.from(folds.step(new Vector3(1, 0, 0), 0));
    expect(aside[1]).toBeCloseTo(2, 3);
    expect(aside[2]).toBeCloseTo(0.13, 4);
  });

  it("chega aos poucos, sem depender de quantos quadros o computador faz", () => {
    const run = (fps: number) => {
      const folds = new Folds(data());
      folds.step(new Vector3(0, -1, 0), 0);
      for (let i = 0; i < fps / 10; i++) folds.step(new Vector3(1, 0, 0), 1 / fps);
      return Array.from(folds.now);
    };
    const [slow, fast] = [run(30), run(120)];
    expect(fast[1]).toBeGreaterThan(1);
    expect(fast[1]).not.toBeCloseTo(2, 3);
    expect(slow[1]).toBeCloseTo(fast[1] as number, 1);
    const folds = new Folds(data());
    folds.step(new Vector3(0, -1, 0), 0);
    for (let i = 0; i < 60; i++) folds.step(new Vector3(1, 0, 0), 1 / 60);
    expect(folds.now[1]).toBeCloseTo(2, 2);
  });

  it("numa direção que ninguém simulou, fica perto da mais próxima", () => {
    const folds = new Folds(data());
    const back = Array.from(folds.step(new Vector3(0.2, 0, -1), 0));
    // Atrás do corpo nada foi simulado; a mais próxima é a do braço para o lado.
    expect(back[1]).toBeGreaterThan(1.7);
  });
});

describe("sleeveBone", () => {
  it("leva o ombro e a direção do molde para os da pose", () => {
    const shoulder = new Vector3(0.17, 1.4, 0.05);
    const along = new Vector3(0.4, 0.3, 0.86).normalize();
    const { turn, shift } = sleeveBone(ARM, shoulder, along);
    const moved = new Vector3().fromArray(ARM.shoulder).applyQuaternion(turn).add(shift);
    expect(moved.distanceTo(shoulder)).toBeCloseTo(0, 6);
    const pointed = new Vector3().fromArray(ARM.along).normalize().applyQuaternion(turn);
    expect(pointed.dot(along)).toBeCloseTo(1, 4);
    expect(turn.length()).toBeCloseTo(1, 6);
  });
});

/** Folha de pano de `n` por `n` quadrados, no plano x, y. */
function sheet(n: number) {
  const points: number[][] = [];
  const faces: number[] = [];
  for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) points.push([x, y, 0]);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const a = y * (n + 1) + x;
      faces.push(a, a + 1, a + n + 2, a, a + n + 2, a + n + 1);
    }
  }
  return { points, faces };
}

describe("weave", () => {
  for (const fine of [true, false]) {
    it(`${fine ? "alisa" : "mantém"} a malha e acha a direção da superfície`, () => {
      const { points, faces } = sheet(5);
      const cloth = weave(faces, points.length, fine);
      expect(cloth.faces.length).toBe(fine ? 4 * faces.length : faces.length);
      for (let i = 0; i < cloth.count; i++) {
        const at = new Vector3();
        const [along, aside] = [new Vector3(), new Vector3()];
        let share = 0;
        for (let j = 8 * i; j < 8 * i + 8; j++) {
          // Longe da origem: uma soma de pesos que não dá zero apareceria aqui.
          const p = new Vector3(...(points[cloth.near[j] as number] as [number, number, number]));
          p.addScalar(100);
          share += cloth.share[j] as number;
          at.addScaledVector(p, cloth.share[j] as number);
          along.addScaledVector(p, cloth.along[j] as number);
          aside.addScaledVector(p, cloth.aside[j] as number);
        }
        expect(share).toBeCloseTo(1, 5);
        expect(at.z).toBeCloseTo(100, 3);
        expect(along.cross(aside).normalize().z).toBeCloseTo(1, 3);
      }
    });
  }

  it("acerta também um ponto com muitos vizinhos", () => {
    const rim = 11;
    const points = [new Vector3(50, 50, 50)];
    const faces: number[] = [];
    for (let i = 0; i < rim; i++) {
      const t = (2 * Math.PI * i) / rim;
      points.push(new Vector3(50 + Math.cos(t), 50 + Math.sin(t), 50));
      faces.push(0, 1 + i, 1 + ((i + 1) % rim));
    }
    const cloth = weave(faces, points.length, false);
    const [along, aside] = [new Vector3(), new Vector3()];
    for (let j = 0; j < 8; j++) {
      const p = points[cloth.near[j] as number] as Vector3;
      along.addScaledVector(p, cloth.along[j] as number);
      aside.addScaledVector(p, cloth.aside[j] as number);
    }
    expect(along.length()).toBeLessThan(8);
    expect(along.cross(aside).normalize().z).toBeCloseTo(1, 5);
  });
});
