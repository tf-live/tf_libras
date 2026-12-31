import { MathUtils, type Object3D, Quaternion, Vector3 } from "three";
import {
  type BoneLookup,
  type ContactSample,
  type HandSide,
  handPoint,
  solveArm,
  swivel,
} from "./contacts";
import { Follower } from "./follower";

/**
 * Braço à vontade.
 *
 * O sinal manda na forma, na direção e no lugar da mão. O resto do braço é de quem sinaliza, e nos
 * sinais do pacote ele não é de gente: medido em 180 sinais, o punho da mão principal passava de 45
 * graus de dobra em 25% dos quadros e entortava mais de 30 graus para o lado em 20%.
 *
 * Aqui o cotovelo procura, no círculo em volta da linha do ombro ao punho, onde o punho, o antebraço
 * e o ombro trabalham menos. Se não basta, a mão vem uns centímetros na direção da câmera: na janela
 * ela fica no mesmo ponto, e o antebraço ganha espaço para chegar reto nela.
 */

const SIDES: HandSide[] = ["left", "right"];
const DEG = Math.PI / 180;

/** Até onde o punho de gente dobra: para a palma, para o dorso, para o mínimo e para o polegar (rad). */
const TO_PALM = 70 * DEG;
const TO_BACK = 60 * DEG;
const TO_LITTLE = 30 * DEG;
const TO_THUMB = 20 * DEG;
/** Parado, o punho cai um pouco para o lado do mínimo. */
const WRIST_REST = 4 * DEG;
/** Até onde o antebraço vira a palma, para cima ou para baixo. */
const PALM_TURN = 82 * DEG;
/** Até esta parte do limite a junta está à vontade. */
const EASY = 0.35;
/**
 * Primeiro o sinal: o cotovelo dele só sai do lugar quando o punho, o antebraço ou o ombro estão
 * mesmo forçados. Com menos incômodo que `from` nada muda; de `to` em diante, muda tudo.
 */
const SORE = { from: 0.08, to: 0.35 };

/**
 * Peso de cada incômodo: punho, giro do antebraço, cotovelo acima do ombro, cotovelo alto, para
 * dentro, para trás e no corpo.
 */
const WRIST = 3;
const TURN = 1.5;
const ABOVE = 3;
const RAISED = 2;
const INWARD = 1.5;
const BEHIND = 1.5;
const INSIDE = 40;
/** Até esta altura (1 é o braço na horizontal) o cotovelo está baixo. */
const LOW = 0.3;
/** O braço de gente fica um pouco antes de esticar de vez. */
const STRETCHED = 60;
/** Sair do cotovelo do sinal (por 60 graus) e do lugar da mão (por 8 cm) também custa. */
const KEEP_ELBOW = 0.25;
const KEEP_PLACE = 0.1;
/** Entre duas posições iguais, fica na de agora. */
const STAY = 0.08;

/** O tronco: meia largura, meia profundidade e quanto o meio dele fica à frente do ombro (m). */
const BODY = { wide: 0.16, deep: 0.127, ahead: 0.007 };
/** Acima desta altura, contada do ombro, o peito recua até o pescoço (m, e m por m). */
const CHEST_TOP = -0.06;
const CHEST_SLOPE = 0.43;
/** Do cotovelo ao punho: onde medir (fração) e a grossura do antebraço ali (m). */
const FOREARM = [
  { at: 0, radius: 0.045 },
  { at: 1 / 3, radius: 0.043 },
  { at: 2 / 3, radius: 0.034 },
];

/** Quanto a mão pode andar na direção da câmera (m), em quantos passos se procura. */
const NEAREST = 0.12;
const FARTHEST = -0.03;
const DEPTHS = 6;
const DEPTH_STEP = (NEAREST - FARTHEST) / (DEPTHS - 1);
const TURNS = 48;
const CIRCLE = Array.from({ length: TURNS }, (_, i) => {
  const angle = (2 * Math.PI * i) / TURNS - Math.PI;
  return { angle, cos: Math.cos(angle), sin: Math.sin(angle) };
});

/** Rapidez do cotovelo e da mão (rad/s): seguem o sinal sem atraso, só a correção é que vem aos poucos. */
const ELBOW_RATE = 11;
const DEPTH_RATE = 10;
/** Velocidade máxima do giro do cotovelo (rad/s). */
const FASTEST = 4;
/** Com as palmas a esta distância as mãos trabalham juntas, e vão juntas para a frente (m). */
const TOGETHER = 0.16;
const APART = 0.3;
/**
 * Quando a outra mão está encostada no braço, como em ÁRVORE, o cotovelo faz parte do sinal e fica
 * onde ele o pôs. Da palma ou da ponta do dedo até o osso (m), e até que parte do antebraço isso vale:
 * dali para a frente já é uma mão na outra.
 */
const HELD = 0.065;
const LOOSE = 0.11;
const NEAR_HAND = 0.6;
/** A mão a esta distância da pele ou da roupa está encostada, e não sai de lá (m). */
const TOUCHING = 0.01;
const CLEAR = 0.035;

export interface EaseOptions {
  /** Tamanho do modelo em relação ao do programa. */
  scale: number;
  /** Quanto cada mão está sinalizando (0 em descanso). */
  busy: Record<HandSide, number>;
  /** Da mão até o corpo (m). */
  gap: Record<HandSide, number>;
  contacts?: readonly ContactSample[];
  /** Onde está a câmera. */
  eye?: Vector3;
}

interface Arm {
  sign: number;
  shoulder: Vector3;
  elbow: Vector3;
  wrist: Vector3;
  upper: number;
  fore: number;
  /** Para onde vão os dedos, o dorso e o lado do polegar. */
  fingers: Vector3;
  back: Vector3;
  thumb: Vector3;
  /** Para onde a mão pode andar sem sair do lugar na janela. */
  toward: Vector3;
}

/** Círculo por onde o cotovelo anda com o punho parado: ângulo zero é o cotovelo do sinal. */
interface Ring {
  center: Vector3;
  radius: number;
  from: Vector3;
  across: Vector3;
  wrist: Vector3;
  /** Quanto falta para o braço esticar. */
  stretch: number;
}

export class EasyArms {
  readonly #depth = { left: new Follower(DEPTH_RATE), right: new Follower(DEPTH_RATE) };
  readonly #turn = { left: new Follower(ELBOW_RATE), right: new Follower(ELBOW_RATE) };
  readonly #goal = { left: { depth: 0, turn: 0 }, right: { depth: 0, turn: 0 } };

  /**
   * Escolhe para onde vão o cotovelo e a mão, com os braços na pose que está nos ossos. Chamado com
   * a pose que ainda vai ser desenhada: assim o braço já vem pronto, como o de quem sabe o sinal.
   */
  plan(bone: BoneLookup, { scale, busy, gap, contacts = [], eye }: EaseOptions): void {
    const arms = { left: measureArm(bone, "left", eye), right: measureArm(bone, "right", eye) };
    // O melhor que cada profundidade dá, com o cotovelo onde ele quiser.
    const costs = (side: HandSide) =>
      Array.from({ length: DEPTHS }, (_, i) => {
        const arm = arms[side];
        const depth = FARTHEST + i * DEPTH_STEP;
        const ring = arm && ringAt(arm, depth * scale);
        return ring
          ? placeCost(depth) + bestTurn(arm, ring, scale, this.#turn[side].value).cost
          : 0;
      });
    const all = { left: costs("left"), right: costs("right") };
    const shared = bestDepth(
      all.left.map((c, i) => c * busy.left + (all.right[i] ?? 0) * busy.right),
    );
    const joined = togetherness(bone, contacts, scale);
    const held = {
      left: holding(bone, "right", arms.left, scale),
      right: holding(bone, "left", arms.right, scale),
    };
    const both = Math.max(held.left, held.right);
    const forced = (side: HandSide) => {
      const arm = arms[side];
      if (!arm) return 0;
      return ramp(SORE.from, SORE.to, strain(arm, ringAt(arm, 0), 1, 0, scale, 0));
    };
    const sore = { left: busy.left * forced("left"), right: busy.right * forced("right") };
    for (const side of SIDES) {
      const arm = arms[side];
      if (!arm) continue;
      const alone = bestDepth(all[side]);
      const room = gap[side] / scale;
      // Em alguns sinais a mão vem dentro do peito: ela já chega por fora, em vez de ser empurrada.
      const out = Math.min(NEAREST, Math.max(0, -room));
      const need = sore[side] + (Math.max(sore.left, sore.right) - sore[side]) * joined;
      const free = need * (1 - both) * ramp(TOUCHING, CLEAR, room);
      const depth = busy[side] * (out + free * (alone + (shared - alone) * joined));
      const { angle } = bestTurn(arm, ringAt(arm, depth * scale), scale, this.#turn[side].value);
      this.#goal[side] = { depth, turn: busy[side] * need * (1 - held[side]) * angle };
    }
  }

  /** Anda para o que foi escolhido. Devolve quanto cada mão saiu do lugar do sinal (m). */
  apply(
    bone: BoneLookup,
    dt: number,
    scale: number,
    eye?: Vector3,
  ): Partial<Record<HandSide, Vector3>> {
    const moved: Partial<Record<HandSide, Vector3>> = {};
    if (dt <= 0) return moved;
    for (const side of SIDES) {
      const arm = measureArm(bone, side, eye);
      if (!arm) continue;
      const goal = this.#goal[side];
      const depth = this.#depth[side].step(goal.depth, dt);
      const turn = this.#turned(side, goal.turn, dt);
      if (Math.abs(depth) < 1e-4 && Math.abs(turn) < 1e-3) continue;
      const ring = ringAt(arm, depth * scale);
      placeArm(bone, side, ring, turn);
      moved[side] = ring.wrist.clone().sub(arm.wrist);
    }
    return moved;
  }

  /** Vai para o ângulo pelo caminho mais curto, sem passar da velocidade de um braço. */
  #turned(side: HandSide, asked: number, dt: number): number {
    const follower = this.#turn[side];
    const before = follower.value;
    const target = asked + 2 * Math.PI * Math.round((before - asked) / (2 * Math.PI));
    const after = follower.step(target, dt);
    const most = FASTEST * dt;
    if (Math.abs(after - before) > most) {
      const way = Math.sign(after - before);
      follower.resume(before + way * most, way * FASTEST);
    }
    return follower.value;
  }
}

function measureArm(bone: BoneLookup, side: HandSide, eye?: Vector3): Arm | null {
  const [upper, lower, hand] = [
    bone(`${side}UpperArm`),
    bone(`${side}LowerArm`),
    bone(`${side}Hand`),
  ];
  if (!upper || !lower || !hand) return null;
  const at = (node: Object3D) => node.getWorldPosition(new Vector3());
  const [shoulder, elbow, wrist] = [at(upper), at(lower), at(hand)];
  const rotation = hand.getWorldQuaternion(new Quaternion());
  const sign = side === "left" ? 1 : -1;
  const axis = (x: number, y: number, z: number) => new Vector3(x, y, z).applyQuaternion(rotation);
  return {
    sign,
    shoulder,
    elbow,
    wrist,
    upper: shoulder.distanceTo(elbow),
    fore: elbow.distanceTo(wrist),
    fingers: axis(sign, 0, 0),
    back: axis(0, 1, 0),
    thumb: axis(0, 0, 1),
    toward: eye ? eye.clone().sub(wrist).normalize() : new Vector3(0, 0, 1),
  };
}

/** O círculo do cotovelo com a mão `depth` metros mais perto da câmera. */
function ringAt(arm: Arm, depth: number): Ring {
  const { shoulder, elbow, upper, fore } = arm;
  const line = arm.wrist.clone().addScaledVector(arm.toward, depth).sub(shoulder);
  const asked = line.length();
  const reach = Math.min(asked, 0.99 * (upper + fore));
  line.divideScalar(asked);
  const along = (upper * upper - fore * fore + reach * reach) / (2 * reach);
  const side = elbow.clone().sub(shoulder);
  const from = side.addScaledVector(line, -side.dot(line));
  if (from.lengthSq() < 1e-8) from.set(0, -1, 0).addScaledVector(line, line.y);
  from.normalize();
  return {
    center: shoulder.clone().addScaledVector(line, along),
    radius: Math.sqrt(Math.max(1e-6, upper * upper - along * along)),
    from,
    across: line.clone().cross(from),
    wrist: shoulder.clone().addScaledVector(line, reach),
    stretch: asked / (upper + fore),
  };
}

/** O giro do cotovelo que menos incomoda, com `now` sendo o de agora. */
function bestTurn(
  arm: Arm,
  ring: Ring,
  scale: number,
  now: number,
): { angle: number; cost: number } {
  const costs = CIRCLE.map(({ angle, cos, sin }) => {
    let away = angle - now;
    away -= 2 * Math.PI * Math.round(away / (2 * Math.PI));
    return (
      strain(arm, ring, cos, sin, scale, RAISED) +
      KEEP_ELBOW * (angle / (60 * DEG)) ** 2 +
      STAY * (away / Math.PI) ** 2
    );
  });
  const best = lowest(costs);
  const at = (i: number) => costs[(i + TURNS) % TURNS] ?? 0;
  const { shift, value } = valley(at(best - 1), at(best), at(best + 1));
  return {
    angle: (CIRCLE[best]?.angle ?? 0) + (shift * 2 * Math.PI) / TURNS,
    cost: value + STRETCHED * Math.max(0, ring.stretch - 0.96),
  };
}

/** Quanto o corpo reclama com o cotovelo neste ponto do círculo; `high` pesa o cotovelo só alto. */
function strain(
  arm: Arm,
  ring: Ring,
  cos: number,
  sin: number,
  scale: number,
  high: number,
): number {
  const { shoulder: s, fingers: x, back: d, thumb: t, sign } = arm;
  const { center: c, radius: r, from: a, across: b, wrist: w } = ring;
  const ex = c.x + r * (a.x * cos + b.x * sin);
  const ey = c.y + r * (a.y * cos + b.y * sin);
  const ez = c.z + r * (a.z * cos + b.z * sin);
  const ux = (ex - s.x) / arm.upper;
  const uy = (ey - s.y) / arm.upper;
  const uz = (ez - s.z) / arm.upper;
  const fx = (w.x - ex) / arm.fore;
  const fy = (w.y - ey) / arm.fore;
  const fz = (w.z - ez) / arm.fore;

  // Punho: para a palma ou para o dorso, e para o lado.
  const bend = Math.atan2(fx * d.x + fy * d.y + fz * d.z, fx * x.x + fy * x.y + fz * x.z);
  const thumbward = fx * t.x + fy * t.y + fz * t.z;
  const lean = Math.asin(Math.min(1, Math.max(-1, thumbward))) - WRIST_REST;
  const wrist = Math.hypot(
    bend / (bend > 0 ? TO_PALM : TO_BACK),
    lean > 0 ? lean / (TO_LITTLE - WRIST_REST) : lean / (TO_THUMB + WRIST_REST),
  );

  // Antebraço: com o polegar no plano da dobra do cotovelo ele está no meio do giro.
  const uf = ux * fx + uy * fy + uz * fz;
  const [nx, ny, nz] = [uf * fx - ux, uf * fy - uy, uf * fz - uz];
  const [tx, ty, tz] = [t.x - thumbward * fx, t.y - thumbward * fy, t.z - thumbward * fz];
  const cross = (ny * tz - nz * ty) * fx + (nz * tx - nx * tz) * fy + (nx * ty - ny * tx) * fz;
  const turn = Math.abs(Math.atan2(cross, nx * tx + ny * ty + nz * tz)) / PALM_TURN;

  const raised = Math.acos(Math.min(1, Math.max(-1, -uy))) / (Math.PI / 2);
  const inward = Math.max(0, (sign * (s.x - ex)) / scale - 0.01) / 0.08;
  const behind = Math.max(0, (s.z - ez) / scale - 0.05) / 0.08;
  let inside = 0;
  for (const { at, radius } of FOREARM) {
    const high = Math.max(0, (ey + (w.y - ey) * at - s.y) / scale - CHEST_TOP);
    const deep = Math.max(0.03, BODY.deep - CHEST_SLOPE * high) + radius;
    const px = (ex + (w.x - ex) * at) / scale;
    const pz = (ez + (w.z - ez) * at - s.z) / scale - BODY.ahead;
    inside += Math.max(0, 1 - Math.hypot(px / (BODY.wide + radius), pz / deep)) ** 2;
  }
  return (
    WRIST * Math.max(0, wrist - EASY) ** 2 +
    TURN * Math.max(0, turn - EASY) ** 2 +
    ABOVE * Math.max(0, raised - 1) ** 2 +
    high * Math.max(0, raised - LOW) ** 2 +
    INWARD * inward ** 2 +
    BEHIND * behind ** 2 +
    INSIDE * inside
  );
}

function placeCost(depth: number): number {
  return KEEP_PLACE * (depth / 0.08) ** 2;
}

function bestDepth(costs: readonly number[]): number {
  const best = lowest(costs);
  const here = costs[best] ?? 0;
  const [before, after] = [costs[best - 1], costs[best + 1]];
  const shift = before === undefined || after === undefined ? 0 : valley(before, here, after).shift;
  return FARTHEST + (best + shift) * DEPTH_STEP;
}

function lowest(costs: readonly number[]): number {
  let best = 0;
  costs.forEach((cost, i) => {
    if (cost < (costs[best] ?? 0)) best = i;
  });
  return best;
}

/** Fundo da parábola que passa por três pontos vizinhos: sem ele o alvo andaria aos degraus. */
function valley(before: number, here: number, after: number): { shift: number; value: number } {
  const curve = before - 2 * here + after;
  if (curve <= 1e-9) return { shift: 0, value: here };
  const shift = Math.min(0.5, Math.max(-0.5, (0.5 * (before - after)) / curve));
  return { shift, value: here - 0.25 * (before - after) * shift };
}

function ramp(from: number, to: number, x: number): number {
  const u = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return u * u * (3 - 2 * u);
}

/** 1 com as mãos se tocando ou bem perto uma da outra; 0 com cada uma no seu canto. */
function togetherness(bone: BoneLookup, contacts: readonly ContactSample[], scale: number): number {
  let most = 0;
  for (const c of contacts) if (c.anchor === "hand") most = Math.max(most, c.weight);
  const left = handPoint(bone, "left", "palm");
  const right = handPoint(bone, "right", "palm");
  if (left && right) {
    most = Math.max(most, 1 - ramp(TOGETHER, APART, left.distanceTo(right) / scale));
  }
  return Math.min(1, most);
}

/** 1 com a outra mão encostada neste braço, do ombro até perto do punho; 0 com ela longe. */
function holding(bone: BoneLookup, other: HandSide, arm: Arm | null, scale: number): number {
  if (!arm) return 0;
  const end = arm.elbow.clone().lerp(arm.wrist, NEAR_HAND);
  let far = Number.POSITIVE_INFINITY;
  for (const point of ["palm", "indexTip", "middleTip"] as const) {
    const p = handPoint(bone, other, point);
    if (!p) continue;
    for (const [from, to] of [
      [arm.shoulder, arm.elbow],
      [arm.elbow, end],
    ] as const) {
      const line = to.clone().sub(from);
      const t = MathUtils.clamp(p.clone().sub(from).dot(line) / line.lengthSq(), 0, 1);
      far = Math.min(far, p.distanceTo(from.clone().addScaledVector(line, t)));
    }
  }
  return 1 - ramp(HELD, LOOSE, far / scale);
}

/** Põe o punho e o cotovelo no lugar escolhido. A direção da mão não muda. */
function placeArm(bone: BoneLookup, side: HandSide, ring: Ring, turn: number): void {
  const upper = bone(`${side}UpperArm`);
  const lower = bone(`${side}LowerArm`);
  const hand = bone(`${side}Hand`);
  if (!upper || !lower || !hand) return;
  const world = hand.getWorldQuaternion(new Quaternion());
  solveArm(bone, side, ring.wrist);
  const toward = ring.from
    .clone()
    .multiplyScalar(Math.cos(turn))
    .addScaledVector(ring.across, Math.sin(turn));
  swivel(upper, lower, hand, toward);
  hand.quaternion.copy(lower.getWorldQuaternion(new Quaternion()).invert()).multiply(world);
  hand.updateMatrixWorld(true);
}
