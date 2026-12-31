import { AnimationClip, Object3D, Quaternion, Vector3, VectorKeyframeTrack } from "three";
import { describe, expect, it } from "vitest";
import {
  applyContacts,
  type ContactSample,
  handLength,
  handPoint,
  LettingGo,
  solveArm,
} from "./contacts";
import { SignClip } from "./sign-pack";

type Spec = [name: string, parent: string | null, x: number, y: number, z: number];

/** Esqueleto humanoide mínimo em pose T (rotações identidade), em metros. */
function rig() {
  const specs: Spec[] = [
    ["hips", null, 0, 1, 0],
    ["spine", "hips", 0, 0.1, 0],
    ["upperChest", "spine", 0, 0.3, 0],
    ["neck", "upperChest", 0, 0.15, 0],
    ["head", "neck", 0, 0.08, 0],
    ["leftEye", "head", 0.032, 0.08, 0.08],
    ["rightEye", "head", -0.032, 0.08, 0.08],
  ];
  for (const [side, sx] of [
    ["left", 1],
    ["right", -1],
  ] as const) {
    specs.push(
      [`${side}Shoulder`, "upperChest", 0.05 * sx, 0.1, 0],
      [`${side}UpperArm`, `${side}Shoulder`, 0.12 * sx, 0, 0],
      [`${side}LowerArm`, `${side}UpperArm`, 0.28 * sx, 0, 0],
      [`${side}Hand`, `${side}LowerArm`, 0.25 * sx, 0, 0],
    );
    for (const [finger, z] of [
      ["Index", 0.02],
      ["Middle", 0],
    ] as const) {
      specs.push(
        [`${side}${finger}Proximal`, `${side}Hand`, 0.09 * sx, 0, z],
        [`${side}${finger}Intermediate`, `${side}${finger}Proximal`, 0.04 * sx, 0, 0],
        [`${side}${finger}Distal`, `${side}${finger}Intermediate`, 0.025 * sx, 0, 0],
      );
    }
    specs.push(
      [`${side}ThumbMetacarpal`, `${side}Hand`, 0.02 * sx, 0, 0.02],
      [`${side}ThumbProximal`, `${side}ThumbMetacarpal`, 0.03 * sx, 0, 0.03],
      [`${side}ThumbDistal`, `${side}ThumbProximal`, 0.02 * sx, 0, 0.02],
    );
  }
  const nodes = new Map<string, Object3D>();
  const root = new Object3D();
  for (const [name, parent, x, y, z] of specs) {
    const node = new Object3D();
    node.name = name;
    node.position.set(x, y, z);
    (parent ? nodes.get(parent) : root)?.add(node);
    nodes.set(name, node);
  }
  root.updateMatrixWorld(true);
  return { root, bone: (name: string) => nodes.get(name) };
}

function world(node: Object3D | undefined): Vector3 {
  return node?.getWorldPosition(new Vector3()) ?? new Vector3(Number.NaN);
}

describe("solveArm", () => {
  it("leva o punho ao alvo, inclusive com o braço esticado, e mantém a orientação da mão", () => {
    const { root, bone } = rig();
    const hand = bone("leftHand");
    hand?.quaternion.setFromAxisAngle(new Vector3(1, 0, 0), 0.6);
    root.updateMatrixWorld(true);
    const before = hand?.getWorldQuaternion(new Quaternion()) ?? new Quaternion();
    const target = new Vector3(0.25, 1.35, 0.3);
    expect(solveArm(bone, "left", target)).toBe(true);
    root.updateMatrixWorld(true);
    expect(world(hand).distanceTo(target)).toBeLessThan(1e-4);
    expect(hand?.getWorldQuaternion(new Quaternion()).angleTo(before)).toBeLessThan(1e-4);
    // O cotovelo dobra para a frente, não para trás.
    expect(world(bone("leftLowerArm")).z).toBeGreaterThan(-0.01);
  });

  it("estica até o limite quando o alvo está fora de alcance", () => {
    const { root, bone } = rig();
    solveArm(bone, "right", new Vector3(-2, 1.5, 0.5));
    root.updateMatrixWorld(true);
    const shoulder = world(bone("rightUpperArm"));
    expect(world(bone("rightHand")).distanceTo(shoulder)).toBeCloseTo(0.53, 3);
  });
});

describe("handPoint", () => {
  it("estende a falange distal para estimar a ponta do dedo", () => {
    const { bone } = rig();
    const distal = world(bone("leftMiddleDistal"));
    const tip = handPoint(bone, "left", "middleTip");
    expect(tip?.x).toBeCloseTo(distal.x + 0.025 * 0.8, 5);
    const palm = handPoint(bone, "left", "palm");
    expect(palm?.x).toBeCloseTo(
      (world(bone("leftHand")).x + world(bone("leftMiddleProximal")).x) / 2,
    );
  });
});

describe("braço todo dobrado", () => {
  it("freia antes do limite do cotovelo, sem parar de repente", () => {
    const { root, bone } = rig();
    const shoulder = world(bone("leftUpperArm"));
    const steps: number[] = [];
    let last: Vector3 | undefined;
    // O alvo entra no ombro a 1 cm por quadro.
    for (let away = 0.4; away > 0.02; away -= 0.01) {
      solveArm(bone, "left", shoulder.clone().add(new Vector3(0.3, -0.2, 1).setLength(away)));
      root.updateMatrixWorld(true);
      const wrist = world(bone("leftHand"));
      if (last) steps.push(wrist.distanceTo(last));
      last = wrist;
    }
    expect(last?.distanceTo(shoulder)).toBeGreaterThan(0.14);
    const jerks = steps.slice(1).map((step, i) => Math.abs(step - (steps[i] ?? step)));
    expect(steps.at(-1)).toBeLessThan(1e-4);
    expect(Math.max(...jerks)).toBeLessThan(0.0025);
  });
});

describe("applyContacts", () => {
  const forehead = (weight: number): ContactSample => ({
    side: "left",
    anchor: "face",
    point: "middleTip",
    // Acima e à frente do meio dos olhos, na escala da distância entre eles.
    offset: new Vector3(0, 0.8, 1.2),
    weight,
  });

  /** O boneco do teste começa de braços abertos, bem mais longe do alvo que num sinal. */
  const far = { pull: { free: 2, most: 3 } };

  it("leva o ponto da mão até o alvo no rosto", () => {
    const { root, bone } = rig();
    const report = applyContacts(bone, root, [forehead(1)], far);
    const [residual] = report.residuals;
    expect(residual?.before).toBeGreaterThan(5);
    expect(residual?.after).toBeLessThan(0.01);
    const eyes = world(bone("leftEye"))
      .add(world(bone("rightEye")))
      .multiplyScalar(0.5);
    const tip = handPoint(bone, "left", "middleTip");
    expect(tip?.distanceTo(eyes.add(new Vector3(0, 0.8, 1.2).multiplyScalar(0.064)))).toBeLessThan(
      1e-3,
    );
  });

  it("aplica só parte da correção com peso parcial e limita o deslocamento", () => {
    const full = rig();
    const fullShift = applyContacts(full.bone, full.root, [forehead(1)], far).shift.left;
    const half = rig();
    const halfShift = applyContacts(half.bone, half.root, [forehead(0.5)], far).shift.left;
    expect(halfShift).toBeCloseTo(fullShift / 2, 4);
    const limited = rig();
    expect(applyContacts(limited.bone, limited.root, [forehead(1)]).shift.left).toBeCloseTo(0.1);
  });

  it("aproxima as duas mãos, cada uma andando metade do caminho", () => {
    const { root, bone } = rig();
    const touch = (side: "left" | "right"): ContactSample => ({
      side,
      anchor: "hand",
      point: "middleTip",
      other: "middleTip",
      offset: new Vector3(),
      weight: 1,
    });
    const report = applyContacts(bone, root, [touch("left"), touch("right")], far);
    expect(report.shift.left).toBeCloseTo(report.shift.right, 5);
    const left = handPoint(bone, "left", "middleTip");
    const right = handPoint(bone, "right", "middleTip");
    expect(left && right ? left.distanceTo(right) : 1).toBeLessThan(1e-3);
  });

  it("não faz nada sem contatos", () => {
    const { root, bone } = rig();
    expect(applyContacts(bone, root, []).residuals).toEqual([]);
  });
});

describe("distância entre as mãos", () => {
  it("mede a mão aberta, mesmo com os dedos fechados", () => {
    const { root, bone } = rig();
    const open = handLength(bone, "right");
    expect(open).toBeCloseTo(0.09 + 0.04 + 0.025 * 1.8, 5);
    for (const joint of ["Proximal", "Intermediate", "Distal"]) {
      bone(`rightMiddle${joint}`)?.quaternion.setFromAxisAngle(new Vector3(0, 0, 1), 1.5);
    }
    root.updateMatrixWorld(true);
    expect(handLength(bone, "right")).toBeCloseTo(open, 6);
  });
});

describe("soltar o toque", () => {
  const contact = (weight: number): ContactSample => ({
    side: "right",
    anchor: "face",
    point: "indexTip",
    offset: new Vector3(),
    weight,
  });

  it("com o toque inteiro, vale a distância de agora", () => {
    const touch = new LettingGo();
    for (const x of [0.05, 0.03, 0.01]) {
      touch.next(1 / 60);
      expect(touch.step(contact(1), new Vector3(x, 0, 0)).x).toBeCloseTo(x, 6);
    }
  });

  it("ao soltar, a mão que vai embora não é puxada de volta", () => {
    const touch = new LettingGo();
    touch.next(1 / 60);
    touch.step(contact(1), new Vector3(0.03, 0, 0));
    let most = 0;
    // A mão se afasta 2,5 cm por quadro enquanto o peso do toque cai.
    for (let i = 1; i <= 8; i++) {
      const weight = 1 - i / 9;
      touch.next(1 / 60);
      most = Math.max(most, touch.step(contact(weight), new Vector3(0.03 + 0.025 * i, 0, 0)).x);
    }
    // Presa ao alvo, a correção passaria de 20 cm.
    expect(most).toBeLessThan(0.07);
  });

  it("ao segurar de novo, volta aos poucos para o toque", () => {
    const touch = new LettingGo();
    const at = (weight: number, x: number) => {
      touch.next(1 / 60);
      return touch.step(contact(weight), new Vector3(x, 0, 0)).x;
    };
    at(1, 0.05);
    // Vai soltando, a mão já está noutro lugar, e o toque recomeça de leve.
    let last = 0;
    for (let i = 1; i <= 40; i++) last = at(0.4 - 0.005 * i, -0.02);
    let step = 0;
    for (let i = 1; i <= 30; i++) {
      const now = at(Math.min(1, 0.2 + 0.05 * i), -0.02);
      step = Math.max(step, Math.abs(now - last));
      last = now;
    }
    expect(last).toBeCloseTo(-0.02, 3);
    expect(step).toBeLessThan(0.016);
  });

  it("um toque novo no mesmo lugar começa do zero", () => {
    const touch = new LettingGo();
    touch.next(1 / 60);
    touch.step(contact(1), new Vector3(0.09, 0, 0));
    touch.next(1 / 60);
    touch.next(1 / 60);
    expect(touch.step(contact(0.2), new Vector3(0.02, 0, 0)).x).toBeCloseTo(0.02, 6);
  });
});

describe("SignClip com contatos", () => {
  it("lê as trilhas dos nós de contato e devolve deslocamento e peso", () => {
    const node = "contact_left_hand_middleTip_thumbTip";
    const clip = new AnimationClip("CASA", 1, [
      new VectorKeyframeTrack(`${node}.position`, [0, 1], [0, 0, 0, 2, 4, 6]),
      new VectorKeyframeTrack(
        `${node}.scale`,
        [0, 0.1, 1],
        [0, 0, 0, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5],
      ),
    ]);
    const sign = new SignClip("CASA", clip);
    expect(sign.hasContacts).toBe(true);
    expect(sign.sampleContacts(0, 1, [])).toEqual([]);
    const [contact] = sign.sampleContacts(0.5, 0.5, []);
    expect(contact).toMatchObject({
      side: "left",
      anchor: "hand",
      point: "middleTip",
      other: "thumbTip",
    });
    expect(contact?.weight).toBeCloseTo(0.25, 5);
    expect(contact?.offset.toArray()).toEqual([1, 2, 3]);
  });

  it("não solta e pega de novo entre duas passadas rápidas, e entra aos poucos", () => {
    const node = "contact_right_face_indexTip";
    // Dedo passando duas vezes na frente do queixo: liga e desliga em um quadro.
    const times = [0, 0.3, 0.33, 0.5, 0.53, 0.65, 0.68, 0.85, 0.88, 1.2];
    const weights = [0, 0, 1, 1, 0, 0, 1, 1, 0, 0];
    const clip = new AnimationClip("NÃO", 1.2, [
      new VectorKeyframeTrack(`${node}.position`, [0, 1.2], [0, 0, 1, 0, 0, 1]),
      new VectorKeyframeTrack(
        `${node}.scale`,
        times,
        weights.flatMap((w) => [w, w, w]),
      ),
    ]);
    const sign = new SignClip("NÃO", clip);
    const at = (t: number) => sign.sampleContacts(t, 1, [])[0]?.weight ?? 0;
    expect(at(0.59)).toBeGreaterThan(0.9);
    expect(at(0)).toBe(0);
    expect(at(1.2)).toBe(0);
    let step = 0;
    for (let t = 0; t < 1.2; t += 1 / 60) step = Math.max(step, Math.abs(at(t + 1 / 60) - at(t)));
    expect(step).toBeLessThan(0.2);
  });
});
