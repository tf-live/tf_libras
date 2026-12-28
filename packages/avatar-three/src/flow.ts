import { Quaternion, Vector3 } from "three";
import type { ContactSample } from "./contacts";
import type { Pose } from "./sign-pack";

/**
 * Movimento com massa.
 *
 * As gravações param e arrancam de um quadro para o outro, coisa que braço nenhum faz: o
 * músculo leva um décimo de segundo para frear a mão. Aqui o palco trabalha um instante
 * atrasado, olha o que vem antes e depois de cada quadro e passa por ele uma curva suave.
 * O sinal chega aos mesmos lugares, nos mesmos tempos entre si; só o tranco some.
 */

/** Atraso do desenho em relação ao que foi pedido (s): é o quanto se enxerga do que vem. */
export const FLOW_DELAY = 0.16;

/**
 * Quanto de cada lado entra na conta (s) e o tipo de curva. Parábola guarda o tamanho dos
 * movimentos repetidos, que em Libras têm sentido; a média simples tira tremor, e serve para
 * a cabeça e o tronco. O dedo mexe mais depressa que o braço e pede uma janela menor.
 */
const ARM = { reach: 0.16, curved: true };
const FINGER = { reach: 0.1, curved: true };
const TRUNK = { reach: 0.16, curved: false };
/** O toque entra e sai aos poucos: de um quadro para o outro, ele puxava a mão uns 3 cm. */
const TOUCH = { reach: 0.1, curved: false };
type Window = typeof ARM;

const FINGERS = /(Thumb|Index|Middle|Ring|Little)/;
const ARMS = /(Shoulder|UpperArm|LowerArm|Hand)$/;

/** A mão de apoio vem um instante depois da principal: duas mãos nunca andam em espelho (s). */
const SUPPORT_LAG = 0.022;
const MIN_FRAMES = 5;
/** Quadros por segundo em que a suavização liga e desliga: com poucos, ela só atrasaria. */
const FLOW_ON = 24;
const FLOW_OFF = 17;

interface Moment {
  time: number;
  pose: Pose;
  expressions: Map<string, number>;
  contacts: readonly ContactSample[];
}

/** Pesos de uma curva ajustada aos instantes `offsets` (s), lida no instante zero. */
export function flowWeights(offsets: readonly number[], { reach, curved }: Window): number[] {
  const kernel = offsets.map((t) => {
    const x = Math.abs(t) / reach;
    return x < 1 ? (1 - x ** 3) ** 3 : 0;
  });
  const sum = (power: number) =>
    kernel.reduce((total, w, i) => total + w * ((offsets[i] ?? 0) / reach) ** power, 0);
  const [s0, s1, s2, s3, s4] = [sum(0), sum(1), sum(2), sum(3), sum(4)];
  const det = s0 * (s2 * s4 - s3 * s3) - s1 * (s1 * s4 - s2 * s3) + s2 * (s1 * s3 - s2 * s2);
  if (!curved || kernel.filter((w) => w > 0).length < MIN_FRAMES || det < 1e-6) {
    return kernel.map((w) => w / Math.max(s0, 1e-9));
  }
  const [a, b, c] = [s2 * s4 - s3 * s3, s2 * s3 - s1 * s4, s1 * s3 - s2 * s2].map((x) => x / det);
  return kernel.map((w, i) => {
    const x = (offsets[i] ?? 0) / reach;
    return w * ((a ?? 0) + (b ?? 0) * x + (c ?? 0) * x * x);
  });
}

/** Os toques de vários instantes viram um só de cada tipo, com o peso e o lugar médios. */
function blendContacts(moments: readonly Moment[], weights: readonly number[]): ContactSample[] {
  const kinds = new Map<string, ContactSample>();
  moments.forEach(({ contacts }, i) => {
    const share = weights[i] ?? 0;
    if (share <= 0) return;
    for (const contact of contacts) {
      const { side, anchor, point, other, offset } = contact;
      const kind = `${side} ${anchor} ${point} ${other ?? ""}`;
      const weight = share * contact.weight;
      const sum = kinds.get(kind) ?? { ...contact, offset: new Vector3(), weight: 0 };
      sum.offset.addScaledVector(offset, weight);
      sum.weight += weight;
      kinds.set(kind, sum);
    }
  });
  const kept = [...kinds.values()].filter((contact) => contact.weight > 1e-3);
  for (const contact of kept) contact.offset.divideScalar(contact.weight);
  return kept;
}

export interface FlowFrame {
  pose: Pose;
  expressions: ReadonlyMap<string, number>;
  contacts: readonly ContactSample[];
}

export class MotionFlow {
  #moments: Moment[] = [];
  #time = 0;
  #frame = 1 / 60;
  #smooth = true;
  readonly #out: Pose = new Map();
  /** Mão que vem depois da outra. */
  readonly #support: "left" | "right";

  constructor(support: "left" | "right" = "left") {
    this.#support = support;
  }

  /** Recebe o quadro pedido agora e devolve o de um instante atrás, já suave. */
  push(
    pose: Pose,
    expressions: ReadonlyMap<string, number>,
    contacts: readonly ContactSample[],
    dt: number,
  ): FlowFrame {
    this.#time += dt;
    this.#frame += (Math.min(dt, 0.5) - this.#frame) * 0.08;
    if (this.#smooth ? this.#frame > 1 / FLOW_OFF : this.#frame < 1 / FLOW_ON) {
      this.#smooth = !this.#smooth;
    }
    const moments = this.#moments;
    const old = this.#time - 2.5 * FLOW_DELAY;
    const spare = (moments[0]?.time ?? this.#time) < old ? moments.shift() : undefined;
    while ((moments[0]?.time ?? this.#time) < old) moments.shift();
    const copy: Pose = spare?.pose ?? new Map();
    for (const name of copy.keys()) if (!pose.has(name)) copy.delete(name);
    for (const [name, q] of pose) {
      const own = copy.get(name);
      if (own) own.copy(q);
      else copy.set(name, q.clone());
    }
    moments.push({ time: this.#time, pose: copy, expressions: new Map(expressions), contacts });

    const at = this.#time - FLOW_DELAY;
    let center = moments[0] as Moment;
    for (const m of moments) if (Math.abs(m.time - at) < Math.abs(center.time - at)) center = m;
    const window = moments.filter((m) => Math.abs(m.time - at) < FLOW_DELAY);
    // Sem quadros bastantes (começo, ou computador lento), mostra o que foi pedido.
    if (!this.#smooth || window.length < MIN_FRAMES) return moments.at(-1) as Moment;

    const touches = blendContacts(
      moments,
      flowWeights(
        moments.map((m) => m.time - at),
        TOUCH,
      ),
    );
    // Uma mão encostada na outra anda junto com ela.
    const together = touches.reduce(
      (most, c) => (c.anchor === "hand" ? Math.max(most, c.weight) : most),
      0,
    );
    const lag = SUPPORT_LAG * (1 - Math.min(1, together));
    const curves = new Map<string, number[]>();
    const weights = (kind: string, shape: Window, late: number) => {
      const known = curves.get(kind);
      if (known) return known;
      const made = flowWeights(
        moments.map((m) => m.time - at + late),
        shape,
      );
      curves.set(kind, made);
      return made;
    };
    for (const name of this.#out.keys()) if (!center.pose.has(name)) this.#out.delete(name);
    const middleAt = moments.indexOf(center);
    for (const [name, middle] of center.pose) {
      const late = name.startsWith(this.#support) ? lag : 0;
      const side = late > 0 ? "s" : "m";
      const curve = FINGERS.test(name)
        ? weights(`f${side}`, FINGER, late)
        : ARMS.test(name)
          ? weights(`a${side}`, ARM, late)
          : weights("t", TRUNK, 0);
      const sum = this.#out.get(name) ?? new Quaternion();
      sum.set(0, 0, 0, 0);
      // Do meio para as pontas, cada quadro comparado com o vizinho: numa virada de meia volta,
      // comparar com o meio trocaria o sentido do giro.
      for (const step of [1, -1]) {
        let last = middle;
        let side = 1;
        for (let i = step > 0 ? middleAt : middleAt - 1; i >= 0 && i < moments.length; i += step) {
          const q = moments[i]?.pose.get(name);
          if (!q) continue;
          if (q.dot(last) < 0) side = -side;
          last = q;
          const k = side * (curve[i] ?? 0);
          sum.set(sum.x + k * q.x, sum.y + k * q.y, sum.z + k * q.z, sum.w + k * q.w);
        }
      }
      if (sum.lengthSq() < 1e-6) sum.copy(middle);
      this.#out.set(name, sum.normalize());
    }
    return { pose: this.#out, expressions: center.expressions, contacts: touches };
  }
}
