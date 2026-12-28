import { Object3D, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import type { BodySample } from "./collision";
import { fitFingers, keepFingersOut } from "./fingers";

/** Mão direita em pose T: indicador de 27, 24 e 27 mm, palma 20 mm abaixo da base dele. */
function hand() {
  const nodes = new Map<string, Object3D>();
  const add = (name: string, parent: Object3D, x: number) => {
    const node = new Object3D();
    node.position.set(-x, 0, 0);
    parent.add(node);
    nodes.set(name, node);
    return node;
  };
  const root = new Object3D();
  root.position.set(0, 1.36, 0);
  let node = add("rightHand", root, 0.68);
  for (const [joint, x] of [
    ["Proximal", 0.11],
    ["Intermediate", 0.027],
    ["Distal", 0.024],
  ] as const) {
    node = add(`rightIndex${joint}`, node, x);
  }
  root.updateMatrixWorld(true);
  const samples: BodySample[] = [];
  const at = (name: string, x: number, y: number) =>
    samples.push({ bone: name, position: new Vector3(-x, 1.36 + y, 0) });
  for (let x = 0; x <= 0.027; x += 0.003) {
    at("rightIndexDistal", 0.841 + x, 0.0075);
    at("rightIndexDistal", 0.841 + x, -0.0075);
  }
  for (let x = 0.7; x < 0.79; x += 0.005) at("rightHand", x, -0.02);
  const bone = (name: string) => nodes.get(name);
  const bend = (a: number, b: number, c: number) => {
    [a, b, c].forEach((degrees, i) => {
      const joint = ["Proximal", "Intermediate", "Distal"][i];
      const axis = new Vector3(0, 0, 1);
      bone(`rightIndex${joint}`)?.quaternion.setFromAxisAngle(axis, (degrees * Math.PI) / 180);
    });
  };
  const angle = (joint: string) => {
    const q = bone(`rightIndex${joint}`)?.quaternion ?? new Quaternion();
    return Math.round((2 * Math.atan2(q.z, q.w) * 180) / Math.PI);
  };
  /** Altura do centro da ponta em relação à base do dedo. */
  const tip = () => {
    root.updateMatrixWorld(true);
    return (bone("rightIndexDistal")?.localToWorld(new Vector3(-0.0195, 0, 0)).y ?? 0) - 1.36;
  };
  return { bone, bend, angle, tip, fingers: fitFingers(samples, bone) };
}

describe("dedo dobrado", () => {
  it("mede as falanges e a palma na malha", () => {
    const { fingers } = hand();
    expect(fingers).toHaveLength(1);
    expect(fingers[0]?.bones[0]).toBeCloseTo(0.027, 4);
    expect(fingers[0]?.bones[2]).toBeCloseTo(0.0195, 3);
    expect(fingers[0]?.palm).toBeCloseTo(0.0275, 3);
  });

  it("no punho fechado, a ponta para na palma em vez de atravessar", () => {
    const { bone, bend, angle, tip, fingers } = hand();
    bend(86, 65, 90);
    expect(tip()).toBeGreaterThan(-0.022);
    keepFingersOut(bone, fingers);
    expect(tip()).toBeCloseTo(-0.0275, 3);
    // A base do dedo manda no sinal e fica como veio; a última junta abre primeiro.
    expect(angle("Proximal")).toBe(86);
    expect(angle("Intermediate")).toBe(65);
    expect(angle("Distal")).toBeLessThan(80);
  });

  it("se a última junta não basta, a do meio também abre", () => {
    const { bone, bend, angle, tip, fingers } = hand();
    bend(100, 95, 100);
    keepFingersOut(bone, fingers);
    expect(angle("Distal")).toBe(0);
    expect(angle("Intermediate")).toBeLessThan(95);
    expect(tip()).toBeCloseTo(-0.0275, 3);
  });

  it("não mexe em dedo esticado nem em gancho longe da palma", () => {
    const { bone, bend, angle, fingers } = hand();
    for (const [a, b, c] of [
      [0, 0, 0],
      [12, 62, 72],
      [40, 45, 40],
    ] as const) {
      bend(a, b, c);
      keepFingersOut(bone, fingers);
      expect([angle("Proximal"), angle("Intermediate"), angle("Distal")]).toEqual([a, b, c]);
    }
  });
});
