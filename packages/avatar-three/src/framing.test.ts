import { Object3D, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { FrameKeeper, type Framing, insideBy } from "./framing";

const FRAMING: Framing = {
  distance: 3.6,
  height: 1.3,
  side: { free: 0.5, most: 0.57 },
  top: { free: 0.42, most: 0.47 },
  bottom: { free: 0.44, most: 0.47 },
};

/** Braço esquerdo de manequim: ombro a 18 cm do meio, cotovelo dobrado para trás. */
function arm(wrist: [number, number, number]) {
  const nodes = new Map<string, Object3D>();
  const add = (name: string, parent: Object3D | undefined, at: [number, number, number]) => {
    const node = new Object3D();
    node.position.set(...at);
    parent?.add(node);
    nodes.set(name, node);
    return node;
  };
  const upper = add("leftUpperArm", undefined, [0.18, 1.4, 0]);
  const lower = add("leftLowerArm", upper, [0, -0.28, 0]);
  const hand = add("leftHand", lower, [0, 0, 0.26]);
  const finger = add("leftIndexIntermediate", hand, [0.1, 0, 0]);
  add("leftIndexDistal", finger, [0.03, 0, 0]);
  const bone = (name: string) => nodes.get(name);
  upper.updateMatrixWorld(true);
  const at = new Vector3(...wrist);
  // Leva o punho ao lugar pedido sem depender da conta testada.
  const now = hand.getWorldPosition(new Vector3());
  upper.position.add(at.sub(now));
  upper.updateMatrixWorld(true);
  const tip = () => {
    upper.updateMatrixWorld(true);
    return bone("leftIndexDistal")?.localToWorld(new Vector3(0.026, 0, 0)) ?? new Vector3();
  };
  return { bone, tip, hand };
}

/** Meio segundo parado: tempo de a mão chegar onde o limite manda. */
function settle(bone: (name: string) => Object3D | undefined) {
  const upper = bone("leftUpperArm") as Object3D;
  const lower = bone("leftLowerArm") as Object3D;
  const hand = bone("leftHand") as Object3D;
  const pose = [upper, lower, hand].map((node) => node.quaternion.clone());
  const keeper = new FrameKeeper();
  for (let i = 0; i < 30; i++) {
    // A cada quadro a pose chega de novo do sinal, sem correção.
    [upper, lower, hand].forEach((node, k) => {
      node.quaternion.copy(pose[k] as Quaternion);
    });
    upper.updateMatrixWorld(true);
    keeper.apply(bone, FRAMING, 1 / 60);
  }
}

describe("mão dentro da janela", () => {
  it("não mexe em quem já está dentro", () => {
    const { bone, tip } = arm([0.2, 1.3, 0.2]);
    const before = tip();
    expect(insideBy(bone, "left", FRAMING).length()).toBeLessThan(1e-9);
    settle(bone);
    expect(tip().distanceTo(before)).toBeLessThan(1e-9);
  });

  it("traz a ponta do dedo para dentro da lateral, sem virar a mão", () => {
    const { bone, tip, hand } = arm([0.48, 1.3, 0.2]);
    const before = hand.getWorldQuaternion(new Quaternion());
    const seen = () => (tip().x * 3.6) / (3.6 - tip().z);
    expect(seen()).toBeGreaterThan(0.65);
    settle(bone);
    expect(seen()).toBeLessThan(0.575);
    expect(seen()).toBeGreaterThan(0.54);
    expect(hand.getWorldQuaternion(new Quaternion()).angleTo(before)).toBeLessThan(1e-6);
  });

  it("vale também em cima e embaixo", () => {
    const high = arm([0.2, 1.8, 0.2]);
    settle(high.bone);
    expect(((high.tip().y - 1.3) * 3.6) / (3.6 - high.tip().z)).toBeLessThan(0.475);
    const low = arm([0.2, 0.8, 0.2]);
    settle(low.bone);
    expect(((1.3 - low.tip().y) * 3.6) / (3.6 - low.tip().z)).toBeLessThan(0.475);
  });

  it("chega no limite aos poucos: a mão nunca dá um tranco", () => {
    const { bone, tip } = arm([0.3, 1.3, 0.2]);
    const upper = bone("leftUpperArm") as Object3D;
    const nodes = ["leftUpperArm", "leftLowerArm", "leftHand"].map((n) => bone(n) as Object3D);
    const pose = nodes.map((node) => node.quaternion.clone());
    const keeper = new FrameKeeper();
    const steps: number[] = [];
    let last = tip().x;
    // O braço vai para o lado a 2 m/s, bem além da borda.
    for (let i = 0; i < 14; i++) {
      nodes.forEach((node, k) => {
        node.quaternion.copy(pose[k] as Quaternion);
      });
      upper.position.x += 2 / 60;
      upper.updateMatrixWorld(true);
      keeper.apply(bone, FRAMING, 1 / 60);
      steps.push(tip().x - last);
      last = tip().x;
    }
    const jerks = steps.slice(1).map((step, i) => Math.abs(step - (steps[i] ?? step)));
    expect(Math.max(...jerks)).toBeLessThan(0.0085);
  });
});
