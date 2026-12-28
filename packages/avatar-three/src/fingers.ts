import { MathUtils, Quaternion, Vector3 } from "three";
import type { BodySample } from "./collision";
import type { BoneLookup, HandSide } from "./contacts";

/**
 * Dedo dobrado encosta na palma, e não entra nela.
 *
 * As mãos gravadas têm outras proporções: aqui a ponta do dedo fechado atravessava a palma e
 * sobrava um toco. A última junta abre até a ponta encostar; se não bastar, a do meio abre um
 * pouco. A junta da base, que dá a forma do sinal, não muda.
 */

const SIDES: HandSide[] = ["left", "right"];
const FINGERS = ["Index", "Middle", "Ring", "Little"];
/** Quanto a junta do meio pode abrir (rad). */
const MIDDLE_GIVES = 0.7;
/** Trecho da palma, contado da base do dedo para o punho, onde a ponta encosta (m). */
const PALM = { near: 0.015, far: 0.045, wide: 0.008 };

/** Medidas de um dedo do modelo (m). */
interface Finger {
  side: HandSide;
  joints: [string, string, string];
  /** As três falanges; a última vai até o centro da ponta. */
  bones: [number, number, number];
  /** Da linha das juntas até onde o centro da ponta para, com o dedo encostado na palma. */
  palm: number;
}

/** Mede os dedos e a palma na malha em pose T, com as palmas para baixo. */
export function fitFingers(samples: Iterable<BodySample>, bone: BoneLookup): Finger[] {
  const byBone = new Map<string, Vector3[]>();
  for (const { position, bone: name } of samples) {
    if (!/Hand$|Distal$/.test(name)) continue;
    const list = byBone.get(name);
    if (list) list.push(position);
    else byBone.set(name, [position]);
  }
  const fingers: Finger[] = [];
  for (const side of SIDES) {
    for (const finger of FINGERS) {
      const joints: Finger["joints"] = [
        `${side}${finger}Proximal`,
        `${side}${finger}Intermediate`,
        `${side}${finger}Distal`,
      ];
      const at = joints.map((name) => bone(name)?.getWorldPosition(new Vector3()));
      const [first, middle, last] = at;
      const tip = byBone.get(joints[2]);
      if (!first || !middle || !last || !tip) continue;
      const along = last.clone().sub(middle).normalize();
      const reach = Math.max(...tip.map((p) => p.clone().sub(last).dot(along)));
      const heights = tip
        .filter((p) => Math.abs(p.clone().sub(last).dot(along) / reach - 0.5) < 0.2)
        .map((p) => p.y);
      const radius = (Math.max(...heights) - Math.min(...heights)) / 2;
      const under = (byBone.get(`${side}Hand`) ?? []).filter((p) => {
        const back = Math.abs(first.x) - Math.abs(p.x);
        return back > PALM.near && back < PALM.far && Math.abs(p.z - first.z) < PALM.wide;
      });
      const palm = first.y - Math.min(...under.map((p) => p.y)) + radius;
      if (!Number.isFinite(palm) || !Number.isFinite(radius)) continue;
      const bones: Finger["bones"] = [
        first.distanceTo(middle),
        middle.distanceTo(last),
        reach - radius,
      ];
      fingers.push({ side, joints, bones, palm });
    }
  }
  return fingers;
}

/** Quanto a ponta entrou na palma (m), para as dobras `a`, `b` e `c` das três juntas (rad). */
function sunk({ bones, palm }: Finger, a: number, b: number, c: number): number {
  const [l1, l2, l3] = bones;
  const x = l1 * Math.cos(a) + l2 * Math.cos(a + b) + l3 * Math.cos(a + b + c);
  const down = l1 * Math.sin(a) + l2 * Math.sin(a + b) + l3 * Math.sin(a + b + c);
  // Na frente da base do dedo não há palma.
  return palm - down - 0.06 * MathUtils.smoothstep(x, -0.008, 0.008);
}

/** Dobra das duas últimas juntas com a ponta encostada na palma. */
export function restOnPalm(finger: Finger, a: number, b: number, c: number): [number, number] {
  if (sunk(finger, a, b, c) <= 0) return [b, c];
  const at = (t: number): [number, number] => [
    b - MIDDLE_GIVES * Math.max(0, 2 * t - 1),
    c * (1 - Math.min(1, 2 * t)),
  ];
  let [inside, outside] = [0, 1];
  for (let i = 0; i < 10; i++) {
    const t = (inside + outside) / 2;
    if (sunk(finger, a, ...at(t)) > 0) inside = t;
    else outside = t;
  }
  return at(outside);
}

/** Abre os dedos que entraram na palma. Os ossos são os normalizados, já na pose do quadro. */
export function keepFingersOut(bone: BoneLookup, fingers: readonly Finger[]): void {
  const turn = new Quaternion();
  for (const finger of fingers) {
    const nodes = finger.joints.map((name) => bone(name));
    const sign = finger.side === "right" ? 1 : -1;
    // A dobra do dedo é o giro em volta de Z; o resto da rotação abre e gira o dedo.
    const [a, b, c] = nodes.map((node) =>
      node ? sign * 2 * Math.atan(node.quaternion.z / (node.quaternion.w || 1e-9)) : 0,
    ) as [number, number, number];
    const [flatB, flatC] = restOnPalm(finger, a, b, c);
    [flatB - b, flatC - c].forEach((change, i) => {
      if (Math.abs(change) < 1e-4) return;
      turn.set(0, 0, Math.sin((sign * change) / 2), Math.cos(change / 2));
      nodes[i + 1]?.quaternion.multiply(turn);
    });
  }
}
