import { MathUtils, Quaternion, Vector3 } from "three";
import type { BodySample } from "./collision";
import type { BoneLookup, HandSide } from "./contacts";
import { Follower } from "./follower";

/**
 * Mão fechada de verdade: o dedo dobrado encosta na palma, sem entrar nela, e no vizinho.
 *
 * As mãos gravadas têm outras proporções. Aqui a ponta do dedo fechado atravessava a palma e
 * sobrava um toco: a última junta abre até a ponta encostar e, se não bastar, a do meio abre um
 * pouco. E entre um dedo e outro do punho sobrava um vão: eles se juntam em volta do médio. O
 * quanto a base do dedo dobra, que dá a forma do sinal, não muda.
 */

const SIDES: HandSide[] = ["left", "right"];
const FINGERS = ["Index", "Middle", "Ring", "Little"];
/** Com esta soma de dobras (rad) o dedo começa a contar como fechado, e com esta outra já está. */
const CLOSED = { from: 1.9, to: 2.7 };
/** Quanto um dedo do punho pode vir para o lado (rad), e a rapidez com que ele vem (rad/s). */
const GATHER = 0.36;
const GATHER_RATE = 22;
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
  /** Largura do dedo no meio. */
  wide: number;
}

/** Mede os dedos e a palma na malha em pose T, com as palmas para baixo. */
export function fitFingers(samples: Iterable<BodySample>, bone: BoneLookup): Finger[] {
  const byBone = new Map<string, Vector3[]>();
  for (const { position, bone: name } of samples) {
    if (!/Hand$|Intermediate$|Distal$/.test(name)) continue;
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
      const across = (byBone.get(joints[1]) ?? [])
        .filter((p) => Math.abs(p.clone().sub(middle).dot(along) / bones[1] - 0.5) < 0.2)
        .map((p) => p.z);
      const wide = across.length ? Math.max(...across) - Math.min(...across) : 0;
      fingers.push({ side, joints, bones, palm, wide });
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

/** Junta os dedos de um punho fechado: cada um vem até o vizinho do lado do médio. */
export class Fist {
  readonly #turns = new Map<string, Follower>();

  /** Os ossos são os normalizados, já na pose do quadro. */
  apply(bone: BoneLookup, fingers: readonly Finger[], dt: number): void {
    const turn = new Quaternion();
    for (const side of SIDES) {
      const [index, middle, ring, little] = FINGERS.map((name) =>
        fingers.find((f) => f.joints[0] === `${side}${name}Proximal`),
      );
      for (const [finger, next] of [
        [index, middle],
        [ring, middle],
        [little, ring],
      ]) {
        if (!finger || !next) continue;
        const [own, other] = [firstBone(bone, finger), firstBone(bone, next)];
        if (!own || !other) continue;
        // De lado na mão é o eixo Z. Uma falange dobrada anda de lado girando em volta da palma.
        const away = other.end.z - own.end.z;
        const gap = Math.max(0, Math.abs(away) - (finger.wide + next.wide) / 2);
        const closed = shut(bone, finger) * shut(bone, next);
        const asked = Math.sign(away) * closed * Math.min(GATHER, gap / finger.bones[0]);
        // O dedo fecha depressa, e vir para o lado no mesmo tempo dava um tranco.
        const follower = this.#turns.get(finger.joints[0]) ?? new Follower(GATHER_RATE);
        this.#turns.set(finger.joints[0], follower);
        const angle = follower.step(asked, dt);
        if (Math.abs(angle) < 1e-4) continue;
        own.node.quaternion.premultiply(
          turn.setFromAxisAngle(own.along.clone().cross(ACROSS).normalize(), angle),
        );
      }
    }
  }
}

const ACROSS = new Vector3(0, 0, 1);

/** Quanto o dedo está fechado (0 a 1). */
function shut(bone: BoneLookup, { side, joints }: Finger): number {
  const sign = side === "right" ? 1 : -1;
  const [a, b] = joints.map((name) => {
    const q = bone(name)?.quaternion;
    return q ? sign * 2 * Math.atan(q.z / (q.w || 1e-9)) : 0;
  });
  return MathUtils.smoothstep((a ?? 0) + (b ?? 0), CLOSED.from, CLOSED.to);
}

/** A primeira falange no referencial da mão: o osso, a direção dela e onde ela acaba. */
function firstBone(bone: BoneLookup, { side, joints, bones }: Finger) {
  const node = bone(joints[0]);
  if (!node) return null;
  const along = new Vector3(side === "right" ? -1 : 1, 0, 0).applyQuaternion(node.quaternion);
  return { node, along, end: node.position.clone().addScaledVector(along, bones[0]) };
}
