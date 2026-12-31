import { Matrix4, Object3D, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { type HandSide, solveArm, swivel } from "./contacts";
import { type EaseOptions, EasyArms } from "./ease";

const EYE = new Vector3(0, 1.36, 3.4);
const SIDES: HandSide[] = ["left", "right"];

/** Os dois braços do modelo do programa, em pose T (m). */
function rig() {
  const root = new Object3D();
  const nodes = new Map<string, Object3D>();
  const add = (name: string, parent: Object3D, x: number, y: number, z: number) => {
    const node = new Object3D();
    node.position.set(x, y, z);
    parent.add(node);
    nodes.set(name, node);
    return node;
  };
  for (const [side, sx] of [
    ["left", 1],
    ["right", -1],
  ] as const) {
    const upper = add(`${side}UpperArm`, root, 0.183 * sx, 1.364, 0.02);
    const lower = add(`${side}LowerArm`, upper, 0.272 * sx, 0, 0);
    const hand = add(`${side}Hand`, lower, 0.258 * sx, 0, 0);
    add(`${side}MiddleProximal`, hand, 0.09 * sx, 0, 0);
  }
  root.updateMatrixWorld(true);
  const bone = (name: string) => nodes.get(name);
  const node = (name: string) => nodes.get(name) as Object3D;
  const at = (name: string) => node(name).getWorldPosition(new Vector3());
  return { root, bone, node, at };
}

type Rig = ReturnType<typeof rig>;

/** Põe a mão num lugar, com os dedos e o dorso virados para onde se pede, e o cotovelo para `elbow`. */
function pose(
  { root, bone, node }: Rig,
  side: HandSide,
  wrist: Vector3,
  fingers: Vector3,
  back: Vector3,
  elbow: Vector3,
) {
  solveArm(bone, side, wrist);
  swivel(node(`${side}UpperArm`), node(`${side}LowerArm`), node(`${side}Hand`), elbow);
  const x = fingers
    .clone()
    .normalize()
    .multiplyScalar(side === "left" ? 1 : -1);
  const y = back.clone().addScaledVector(x, -back.dot(x)).normalize();
  const world = new Quaternion().setFromRotationMatrix(
    new Matrix4().makeBasis(x, y, x.clone().cross(y)),
  );
  const lower = node(`${side}LowerArm`).getWorldQuaternion(new Quaternion());
  node(`${side}Hand`).quaternion.copy(lower.invert().multiply(world));
  root.updateMatrixWorld(true);
}

/** Dobra do punho: do antebraço até a direção dos dedos (graus). */
function bend({ at }: Rig, side: HandSide): number {
  const fore = at(`${side}Hand`).sub(at(`${side}LowerArm`));
  return (fore.angleTo(at(`${side}MiddleProximal`).sub(at(`${side}Hand`))) * 180) / Math.PI;
}

/** Repete a pose do sinal a cada quadro, como o palco, até o braço se acomodar. */
function settle(arm: Rig, sign: () => void, change: Partial<EaseOptions> = {}, seconds = 1.5) {
  const easy = new EasyArms();
  let moved: ReturnType<EasyArms["apply"]> = {};
  for (let t = 0; t < seconds; t += 1 / 60) {
    sign();
    easy.plan(arm.bone, {
      scale: 1,
      busy: { left: 1, right: 1 },
      gap: { left: 0.2, right: 0.2 },
      eye: EYE,
      ...change,
    });
    moved = easy.apply(arm.bone, 1 / 60, 1, EYE);
    arm.root.updateMatrixWorld(true);
  }
  return moved;
}

/** Mão aberta ao lado do rosto, com o cotovelo jogado para a frente: o punho dobrava 60 graus. */
const raised = (arm: Rig) => () =>
  pose(
    arm,
    "right",
    new Vector3(-0.148, 1.53, 0.06),
    new Vector3(0, 1, 0.1),
    new Vector3(0, 0.1, -1),
    new Vector3(0, -0.4, 1),
  );

describe("braço à vontade", () => {
  it("desentorta o punho sem mexer na forma, na direção e no lugar da mão na janela", () => {
    const arm = rig();
    const sign = raised(arm);
    sign();
    const hand = arm.node("rightHand");
    const world = hand.getWorldQuaternion(new Quaternion());
    const seen = (p: Vector3) => [p.x / (EYE.z - p.z), (p.y - EYE.y) / (EYE.z - p.z)];
    const before = seen(arm.at("rightHand"));
    expect(bend(arm, "right")).toBeGreaterThan(55);

    const moved = settle(arm, sign);
    expect(bend(arm, "right")).toBeLessThan(35);
    expect(hand.getWorldQuaternion(new Quaternion()).angleTo(world)).toBeLessThan(1e-3);
    seen(arm.at("rightHand")).forEach((v, i) => {
      expect(v).toBeCloseTo(before[i] ?? 0, 3);
    });
    expect(moved.right?.length()).toBeLessThan(0.121);
    expect(arm.at("rightLowerArm").y).toBeLessThan(1.364);
  });

  it("não abaixa o cotovelo que o sinal ergueu, se o punho está à vontade", () => {
    const arm = rig();
    // Como a ponte: o antebraço deitado na altura do ombro, com a mão na mesma linha dele.
    const sign = () =>
      pose(
        arm,
        "left",
        new Vector3(0.02, 1.364, 0.273),
        new Vector3(-1, 0, 0),
        new Vector3(0, 1, 0),
        new Vector3(1, 0, 1),
      );
    sign();
    const elbow = arm.at("leftLowerArm");
    expect(bend(arm, "left")).toBeLessThan(25);
    settle(arm, sign);
    expect(arm.at("leftLowerArm").distanceTo(elbow)).toBeLessThan(0.01);
  });

  it("com a outra mão encostada no braço, o cotovelo faz parte do sinal e fica", () => {
    const arm = rig();
    const sign = raised(arm);
    sign();
    const elbow = arm.at("rightLowerArm");
    const both = () => {
      sign();
      // A outra mão embaixo do cotovelo, como em ÁRVORE.
      const under = elbow.clone().add(new Vector3(0.045, -0.05, 0));
      pose(
        arm,
        "left",
        under,
        new Vector3(-1, 0, 0),
        new Vector3(0, 1, 0),
        new Vector3(0.6, -0.4, 0),
      );
    };
    settle(arm, both);
    expect(arm.at("rightLowerArm").distanceTo(elbow)).toBeLessThan(0.01);
  });

  it("deixa quieto o braço que já está bem", () => {
    const arm = rig();
    const sign = () =>
      pose(
        arm,
        "left",
        new Vector3(0.12, 1.25, 0.3),
        new Vector3(-0.5, 0.3, 0.6),
        new Vector3(0.2, 0.8, 0.3),
        new Vector3(0.35, -1, -0.1),
      );
    sign();
    const elbow = arm.at("leftLowerArm");
    settle(arm, sign);
    expect(arm.at("leftLowerArm").distanceTo(elbow)).toBeLessThan(0.05);
  });

  it("a mão encostada no corpo não sai de lá, e a que entrou nele vem para fora", () => {
    const arm = rig();
    const sign = raised(arm);
    const touching = settle(arm, sign, { gap: { left: 0.2, right: 0.004 } });
    expect(touching.right?.length() ?? 0).toBeLessThan(0.002);
    const inside = settle(arm, sign, { gap: { left: 0.2, right: -0.03 } });
    expect(inside.right?.z).toBeCloseTo(0.03, 2);
  });

  it("em descanso, vale o cotovelo do descanso", () => {
    const arm = rig();
    const sign = raised(arm);
    sign();
    const elbow = arm.at("rightLowerArm");
    settle(arm, sign, { busy: { left: 0, right: 0 } });
    expect(arm.at("rightLowerArm").distanceTo(elbow)).toBeLessThan(1e-3);
  });

  it("mãos que trabalham juntas vão juntas para a frente", () => {
    const arm = rig();
    const one = raised(arm);
    const moved = settle(arm, () => {
      one();
      // A outra mão chega perto, numa posição em que sozinha ela ficaria parada.
      pose(
        arm,
        "left",
        new Vector3(-0.05, 1.5, 0.12),
        new Vector3(-0.4, 0.9, 0.1),
        new Vector3(0.2, 0.2, 1),
        new Vector3(0.4, -1, 0),
      );
    });
    const [left, right] = SIDES.map((side) => moved[side]?.length() ?? 0) as [number, number];
    expect(right).toBeGreaterThan(0.02);
    expect(Math.abs(left - right)).toBeLessThan(0.002);
  });

  it("acompanha a mão que anda sem dar tranco no cotovelo", () => {
    const arm = rig();
    const easy = new EasyArms();
    const track: Vector3[] = [];
    for (let i = 0; i < 180; i++) {
      // Vai e volta da cintura ao rosto, virando a palma no caminho.
      const u = 0.5 - 0.5 * Math.cos((i / 60) * Math.PI * 1.6);
      pose(
        arm,
        "right",
        new Vector3(-0.05 - 0.1 * u, 1.1 + 0.45 * u, 0.28 - 0.2 * u),
        new Vector3(0.8 - 0.8 * u, 0.1 + 0.9 * u, 0.3),
        new Vector3(0, 1 - u, u - 0.4),
        new Vector3(-0.4, -1, 0.6 * u),
      );
      easy.plan(arm.bone, {
        scale: 1,
        busy: { left: 0, right: 1 },
        gap: { left: 0.2, right: 0.2 },
        eye: EYE,
      });
      easy.apply(arm.bone, 1 / 60, 1, EYE);
      arm.root.updateMatrixWorld(true);
      track.push(arm.at("rightLowerArm"));
    }
    let most = 0;
    for (let i = 2; i < track.length; i++) {
      const [a, b, c] = track.slice(i - 2, i + 1) as [Vector3, Vector3, Vector3];
      most = Math.max(most, a.clone().add(c).addScaledVector(b, -2).length());
    }
    expect(most).toBeLessThan(0.008);
  });
});
