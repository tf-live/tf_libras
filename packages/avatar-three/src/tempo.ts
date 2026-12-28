import { Quaternion, Vector3 } from "three";
import type { HandSide } from "./contacts";
import type { Pose } from "./sign-pack";

/**
 * Ritmo de conversa. As gravações são de dicionário: param no começo e no fim de cada
 * sinal (cerca de 29% do trecho principal) e fazem o movimento devagar. Quem sinaliza
 * fluente encurta a parada e não deixa a mão passar de uma velocidade que o olho segue.
 *
 * Os limites são de engenharia, tirados de medidas no próprio pacote, e não de teste com
 * pessoas surdas. HIPÓTESE até alguém fluente conferir.
 */

/** Auge da velocidade que se busca em cada movimento e a que nunca é ultrapassada (m/s). */
const CRUISE = 1.95;
export const HAND_SPEED_LIMIT = 2.9;
/** Quanto um trecho lento pode ser acelerado, e quanto uma parada pode ser encurtada. */
const MAX_RATE = 2;
const HOLD_RATE = 3;
/**
 * O movimento inteiro ganha o mesmo ritmo, medido pelo auge dele até este tanto para cada
 * lado (s). Acelerar só o começo e o fim, que são lentos, deixava a mão andando numa
 * velocidade só, com arrancada e freada secas; o braço sai devagar, corre e chega devagar.
 */
const STROKE_REACH = 0.2;
/** O vaivém repetido quase não acelera: passa de umas 2,5 idas e voltas por segundo e vira tremor. */
const REPEAT_RATE = 1.35;
/**
 * Gravação de dicionário repete o vaivém três, quatro vezes. Na conversa, duas idas e voltas
 * bastam: o que sobra é cortado, desde que seja mesmo repetição. PRÁTICA, a conferir.
 */
const REPEAT_KEEP = 4;
const REPEAT_SAME = 0.045;
const REPEAT_TURN = 0.5;
/**
 * O giro da palma também cansa o olho, e a mão que só vira não sai do lugar: conta como o
 * deslocamento de um ponto a esta distância do eixo (m). Assim o cruzeiro dá 600°/s.
 */
const TURN_ARM = 0.16;
/** O mesmo para a junta do dedo que mais dobra. */
const FOLD_ARM = 0.13;
/** Nenhum instante passa disto (m/s) no ritmo normal, nem que seja tocado mais devagar que a gravação. */
const RUSH = 2.1;
const MIN_RATE = 0.5;
/** Quanto o ritmo pode mudar de um quadro para o outro. */
const RATE_STEP = 1.2;
/** Giro de cruzeiro da palma e dos dedos na passagem de um sinal para outro (rad/s). */
const PALM_CRUISE = 11;
const FINGER_CRUISE = 13;
/** Abaixo disto a mão está parada (m/s). */
const HOLD_SPEED = 0.09;
/** Tempo mínimo de cada parada: é quando se lê a forma da mão (s). */
const MIN_HOLD = 0.13;

const STEP = 1 / 60;

/** Medidas do braço do modelo do programa (m), a partir da base do pescoço. */
const SHOULDER = new Vector3(0.16, -0.025, -0.005);
const UPPER_ARM = new Vector3(0.248, 0, 0);
const FOREARM = new Vector3(0.253, 0, 0);
const KNUCKLE = new Vector3(0.107, -0.005, 0.02);
const PHALANX = [new Vector3(0.03, 0, 0), new Vector3(0.026, 0, 0), new Vector3(0.022, 0, 0)];

/** Onde a mão que não participa costuma ficar nas gravações, a partir da base do pescoço. */
const PASSIVE_SPOTS = [new Vector3(0.179, -0.457, 0.135), new Vector3(0.234, -0.538, -0.061)];
const PASSIVE_RADIUS = 0.08;
const PASSIVE_TRAVEL = 0.03;
/** Giro máximo da mão e dos dedos parados (rad). */
const PASSIVE_TURN = 0.35;
/**
 * Altura do punho, a partir da base do pescoço (m): abaixo de LOW a mão está solta, fora da
 * janela; acima de RAISED já está sinalizando. Só vale quando a outra mão trabalha mais no
 * alto: num sinal feito na altura do quadril, as duas são do sinal.
 */
const LOW = -0.44;
const RAISED = -0.32;
const ABOVE = [0.05, 0.15] as const;
/** Mão que passa o sinal todo abaixo disto, com a outra bem mais alta, não participa. */
const PASSIVE_TOP = -0.42;
const PASSIVE_GAP = 0.12;

const SIDES: HandSide[] = ["left", "right"];
const IDENTITY = new Quaternion();

const JOINTS = ["Thumb", "Index", "Middle", "Ring", "Little"].flatMap((finger) =>
  (finger === "Thumb" ? ["Metacarpal", "Proximal"] : ["Proximal", "Intermediate"]).map(
    (part) => finger + part,
  ),
);

/** Punho, palma (em relação ao tronco) e dedos de uma mão, no começo ou no fim do sinal. */
interface HandShape {
  wrist: Vector3;
  palm: Quaternion;
  fingers: Quaternion[];
}
type Edge = Record<HandSide, HandShape>;

function shapeOf(pose: Pose, side: HandSide): HandShape {
  const { wrist, hand, fingers } = traceArm(pose, side);
  return { wrist, palm: hand, fingers };
}

/** Quanto a junta que mais dobrou girou entre dois instantes (rad). */
function fold(a: readonly Quaternion[], b: readonly Quaternion[]): number {
  return a.reduce((most, q, i) => Math.max(most, q.angleTo(b[i] ?? q)), 0);
}

/** Vista no espelho: inverte os giros em volta de Y e de Z. */
function flip(shape: HandShape): HandShape {
  const turn = (q: Quaternion) => new Quaternion(q.x, -q.y, -q.z, q.w);
  const wrist = shape.wrist.clone().setX(-shape.wrist.x);
  return { wrist, palm: turn(shape.palm), fingers: shape.fingers.map(turn) };
}

interface ArmTrace {
  wrist: Vector3;
  tip: Vector3;
  hand: Quaternion;
  finger: Quaternion;
  fingers: Quaternion[];
}

/** Punho e ponta do dedo indicador em relação à base do pescoço (espelhado na direita). */
function traceArm(pose: Pose, side: HandSide): ArmTrace {
  const sign = side === "left" ? 1 : -1;
  const q = (name: string) => pose.get(side + name) ?? IDENTITY;
  const along = (v: Vector3) => new Vector3(sign * v.x, v.y, v.z);
  const turn = q("Shoulder").clone();
  const at = along(SHOULDER).applyQuaternion(turn);
  turn.multiply(q("UpperArm"));
  at.add(along(UPPER_ARM).applyQuaternion(turn));
  turn.multiply(q("LowerArm"));
  at.add(along(FOREARM).applyQuaternion(turn));
  const wrist = at.clone();
  turn.multiply(q("Hand"));
  const hand = turn.clone();
  at.add(along(KNUCKLE).applyQuaternion(turn));
  ["IndexProximal", "IndexIntermediate", "IndexDistal"].forEach((joint, i) => {
    turn.multiply(q(joint));
    at.add(along(PHALANX[i] as Vector3).applyQuaternion(turn));
  });
  const fingers = JOINTS.map((joint) => q(joint).clone());
  return { wrist, tip: at, hand, finger: q("IndexProximal").clone(), fingers };
}

/** Quanto abaixo da altura do sinal a mão ainda está chegando (m), e o máximo que se corta. */
const TRIM_BELOW = 0.06;
const TRIM_HIGH = 0.16;
const TRIM_MOST = 0.4;
/** Punho esquerdo no descanso, com as mãos juntas na cintura, a partir da base do pescoço (m). */
const RESTING = new Vector3(0.08, -0.33, 0.18);
const resting = (side: HandSide) =>
  new Vector3(side === "left" ? RESTING.x : -RESTING.x, RESTING.y, RESTING.z);

/** Folga da chegada e da saída: até onde a mão ainda está na forma e no lugar do sinal. */
const EDGE_DISTANCE = 0.06;
const EDGE_TURN = 0.6;

/** Tempo de conversa de um clipe: quanto dura cada pedaço e até onde dá para acelerar. */
export class ClipTempo {
  /**
   * Trecho principal (s na gravação), sem a subida da cintura e a volta para ela que os tempos
   * do pacote às vezes deixam dentro: a mão caía e tornava a subir entre dois sinais.
   */
  readonly stroke: readonly [number, number];
  /** Lados que não participam do sinal. */
  passive: readonly HandSide[];
  /** Caminho de cada mão no trecho principal (m). */
  travel: Readonly<Record<HandSide, number>>;
  /** Maior velocidade da mão no trecho principal, na gravação (m/s). */
  readonly peak: number;
  /**
   * Tempo de conversa, antes do trecho principal e depois dele, em que a gravação já está (ou
   * ainda está) na pose do sinal (s). Fora disso a mão está subindo da cintura ou voltando.
   */
  readonly arrive: number;
  readonly leave: number;
  /** Em cada instante, quanto cada braço está solto ao lado do corpo, sem participar (0 a 1). */
  #idle: Record<HandSide, Float32Array>;
  /** Mãos no começo e no fim do trecho principal. */
  #edges: { start: Edge; end: Edge };
  readonly #natural: Float32Array;
  readonly #limit: Float32Array;

  constructor(
    sample: (time: number, out: Pose) => Pose,
    duration: number,
    stroke: [number, number],
  ) {
    const count = Math.max(2, Math.ceil(duration / STEP) + 1);
    const pose: Pose = new Map();
    const traces = SIDES.map(() => [] as ArmTrace[]);
    for (let i = 0; i < count; i++) {
      for (const q of pose.values()) q.identity();
      sample(Math.min(duration, i * STEP), pose);
      SIDES.forEach((side, s) => {
        traces[s]?.push(traceArm(pose, side));
      });
    }
    const edge = (time: number): Edge => {
      for (const q of pose.values()) q.identity();
      sample(time, pose);
      return { left: shapeOf(pose, "left"), right: shapeOf(pose, "right") };
    };
    const [whole, end] = [
      Math.floor(stroke[0] / STEP),
      Math.min(count - 1, Math.ceil(stroke[1] / STEP)),
    ];
    const [from, near] = trim(traces, whole, end);
    const swings = swingsOf(traces, from, near);
    const to = cutRepeats(traces, swings, near);
    const most = swings.length >= 3 ? REPEAT_RATE : MAX_RATE;
    this.stroke = [
      from > whole ? from * STEP : stroke[0],
      to < end ? to * STEP : Math.min(duration, stroke[1]),
    ];
    this.#edges = { start: edge(this.stroke[0]), end: edge(this.stroke[1]) };
    const top = traces.map((trace) =>
      trace.slice(from, to + 1).reduce((most, now) => Math.max(most, now.wrist.y), -1),
    );
    this.passive = SIDES.filter((side, s) => {
      const [own = 0, other = 0] = [top[s], top[1 - s]];
      if (own < PASSIVE_TOP && other - own > PASSIVE_GAP) return true;
      return isPassive(traces[s] ?? [], from, to, side);
    });
    const [left = 0, right = 0] = traces.map((trace) => {
      let sum = 0;
      for (let i = from + 1; i <= to; i++) {
        const [a, b] = [trace[i - 1], trace[i]];
        if (a && b) sum += a.tip.distanceTo(b.tip);
      }
      return sum;
    });
    this.travel = { left, right };
    const [idleLeft = new Float32Array(count), idleRight = new Float32Array(count)] = traces.map(
      (trace, s) => idleness(trace, top[1 - s] ?? 0),
    );
    this.#idle = { left: idleLeft, right: idleRight };
    const speed = new Float32Array(count);
    SIDES.forEach((side, s) => {
      if (this.passive.includes(side)) return;
      const trace = traces[s] ?? [];
      for (let i = 0; i < count; i++) {
        const [a, b] = [trace[Math.max(0, i - 1)], trace[Math.min(count - 1, i + 1)]];
        if (!a || !b) continue;
        const span = (Math.min(count - 1, i + 1) - Math.max(0, i - 1)) * STEP;
        // O dedo que mexe com o punho parado também conta: é sinal, não é pausa.
        // O braço solto vai para a cintura, e não para onde a gravação o deixa cair: conta o
        // caminho que ele faz na janela.
        const [i0, i1] = [Math.max(0, i - 1), Math.min(count - 1, i + 1)];
        const idle = this.#idle[side];
        const seen = (at: Vector3, k: number) => at.clone().lerp(resting(side), idle[k] ?? 0);
        const v =
          Math.max(
            seen(a.wrist, i0).distanceTo(seen(b.wrist, i1)),
            (1 - (idle[i] ?? 0)) *
              Math.max(
                0.75 * a.tip.distanceTo(b.tip),
                TURN_ARM * a.hand.angleTo(b.hand),
                FOLD_ARM * fold(a.fingers, b.fingers),
              ),
          ) / span;
        speed[i] = Math.max(speed[i] ?? 0, v);
      }
    });
    const smooth = blur(speed, 3);
    this.peak = smooth.slice(from, to + 1).reduce((m, v) => Math.max(m, v), 0);
    const rate = new Float32Array(count);
    const crest = highest(smooth, Math.round(STROKE_REACH / STEP));
    for (let i = 0; i < count; ) {
      let end = i;
      while (end < count && (smooth[end] ?? 0) < HOLD_SPEED) end++;
      if (end > i) {
        const length = (end - i) * STEP;
        const kept = Math.max(Math.min(length, MIN_HOLD), length / HOLD_RATE);
        rate.fill(length / kept, i, end);
        i = end;
      } else {
        rate[i] = Math.min(most, Math.max(1, CRUISE / Math.max(crest[i] ?? 0, 1e-3)));
        i++;
      }
    }
    // Sem degrau: a mão não muda de ritmo de um quadro para o outro, e freia antes do
    // movimento rápido que vem logo depois de uma parada.
    const even = blur(rate, 6);
    const quickest = blur(speed, 1);
    for (let i = 0; i < count; i++) {
      const cap = Math.max(MIN_RATE, RUSH / Math.max(quickest[i] ?? 0, 1e-3));
      even[i] = Math.min(even[i] ?? 1, cap, i > 0 ? (even[i - 1] ?? 1) * RATE_STEP : cap);
    }
    for (let i = count - 2; i >= 0; i--) {
      even[i] = Math.min(even[i] ?? 1, (even[i + 1] ?? 1) * RATE_STEP);
    }
    this.#natural = new Float32Array(count);
    this.#limit = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const r = Math.max(MIN_RATE, even[i] ?? 1);
      if (i > 0) this.#natural[i] = (this.#natural[i - 1] ?? 0) + STEP / r;
      this.#limit[i] = Math.max(1, HAND_SPEED_LIMIT / Math.max((quickest[i] ?? 0) * r, 1e-3));
    }
    /** A pose do quadro `i` ainda é a do quadro `edge`, nas mãos que sinalizam? */
    const holds = (i: number, edge: number) =>
      SIDES.every((side, s) => {
        const [a, b] = [traces[s]?.[i], traces[s]?.[edge]];
        if (!a || !b) return false;
        if (this.passive.includes(side) || (this.#idle[side][edge] ?? 0) > 0.5) return true;
        return (
          a.wrist.distanceTo(b.wrist) < EDGE_DISTANCE &&
          a.hand.angleTo(b.hand) < EDGE_TURN &&
          fold(a.fingers, b.fingers) < EDGE_TURN
        );
      });
    const first = Math.min(count - 1, Math.round(this.stroke[0] / STEP));
    const last = Math.min(count - 1, Math.round(this.stroke[1] / STEP));
    let before = first;
    while (before > 0 && holds(before - 1, first)) before--;
    let after = last;
    while (after < count - 1 && holds(after + 1, last)) after++;
    this.arrive = (this.#natural[first] ?? 0) - (this.#natural[before] ?? 0);
    this.leave = (this.#natural[after] ?? 0) - (this.#natural[last] ?? 0);
  }

  /** O sinal foi espelhado: o que era de uma mão passa a ser da outra. */
  swapSides(): void {
    this.passive = this.passive.map((side) => (side === "left" ? "right" : "left"));
    this.travel = { left: this.travel.right, right: this.travel.left };
    this.#idle = { left: this.#idle.right, right: this.#idle.left };
    const swap = (edge: Edge): Edge => ({ left: flip(edge.right), right: flip(edge.left) });
    this.#edges = { start: swap(this.#edges.start), end: swap(this.#edges.end) };
  }

  /**
   * Quanto a passagem deste sinal para o `next` precisa durar para a palma e os dedos não
   * virarem depressa demais (s). No meio da passagem o giro chega a 1,5 vez a média.
   */
  turnTo(next: ClipTempo): number {
    let seconds = 0;
    for (const side of SIDES) {
      // A mão que descansa nos dois sinais não muda de forma.
      if (this.passive.includes(side) && next.passive.includes(side)) continue;
      const [a, b] = [this.#edges.end[side], next.#edges.start[side]];
      seconds = Math.max(
        seconds,
        (1.5 * a.palm.angleTo(b.palm)) / PALM_CRUISE,
        (1.5 * fold(a.fingers, b.fingers)) / FINGER_CRUISE,
      );
    }
    return seconds;
  }

  /** Quanto a mão que mais anda se desloca na passagem deste sinal para o `next` (m). */
  distanceTo(next: ClipTempo): number {
    return SIDES.reduce((most, side) => {
      const [a, b] = [this, next].map((tempo, i) => {
        const which = i === 0 ? "end" : "start";
        const time = tempo.stroke[i === 0 ? 1 : 0];
        // Solta, a mão está descansando na cintura, e não onde a gravação a deixou.
        if (tempo.idle(side, time) > 0.5) return resting(side);
        return tempo.#edges[which][side].wrist;
      });
      return a && b ? Math.max(most, a.distanceTo(b)) : most;
    }, 0);
  }

  /** Quanto o braço está solto ao lado do corpo neste instante da gravação (0 a 1). */
  idle(side: HandSide, time: number): number {
    return this.passive.includes(side) ? 1 : interpolate(this.#idle[side], time / STEP);
  }

  #naturalAt(time: number): number {
    return interpolate(this.#natural, time / STEP);
  }

  /** Quanto o trecho dura em ritmo de conversa (s). */
  length(from: number, to: number): number {
    return Math.max(0, this.#naturalAt(to) - this.#naturalAt(from));
  }

  /** Instante da gravação depois de `elapsed` segundos de conversa a partir de `from`. */
  at(from: number, elapsed: number): number {
    const target = this.#naturalAt(from) + elapsed;
    const list = this.#natural;
    let low = 0;
    let high = list.length - 1;
    if (target >= (list[high] ?? 0)) return high * STEP;
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if ((list[middle] ?? 0) <= target) low = middle;
      else high = middle;
    }
    const [a, b] = [list[low] ?? 0, list[high] ?? 0];
    return (low + (b > a ? (target - a) / (b - a) : 0)) * STEP;
  }

  /** Quanto dá para acelerar neste instante sem a mão passar do limite. */
  limit(time: number): number {
    return interpolate(this.#limit, time / STEP);
  }
}

function isPassive(trace: ArmTrace[], from: number, to: number, side: HandSide): boolean {
  const first = trace[from];
  if (!first) return false;
  const sign = side === "left" ? 1 : -1;
  const mirrored = new Vector3(sign * first.wrist.x, first.wrist.y, first.wrist.z);
  if (!PASSIVE_SPOTS.some((spot) => spot.distanceTo(mirrored) < PASSIVE_RADIUS)) return false;
  for (let i = from; i <= to; i++) {
    const now = trace[i];
    if (!now) continue;
    if (now.wrist.distanceTo(first.wrist) > PASSIVE_TRAVEL) return false;
    if (now.hand.angleTo(first.hand) > PASSIVE_TURN) return false;
    if (now.finger.angleTo(first.finger) > PASSIVE_TURN) return false;
  }
  return true;
}

/** Corta das pontas do trecho a parte em que nenhuma mão chegou ainda à altura do sinal. */
function trim(traces: ArmTrace[][], from: number, to: number): [number, number] {
  const floors = traces.map((trace) => {
    const heights = trace
      .slice(from, to + 1)
      .map((now) => now.wrist.y)
      .sort((a, b) => a - b);
    // Sinal feito na altura da cintura fica inteiro: o piso desce junto com ele.
    const middle = heights[heights.length >> 1] ?? 0;
    return Math.min(middle - TRIM_BELOW, Math.max(RAISED, middle - TRIM_HIGH));
  });
  const best = floors.reduce((most, floor) => Math.max(most, floor), -1);
  const up = (i: number) =>
    traces.some((trace, s) => (floors[s] ?? 0) > best - 0.1 && (trace[i]?.wrist.y ?? 0) >= best);
  const most = Math.floor((to - from) * TRIM_MOST);
  let first = from;
  while (first < from + most && !up(first)) first++;
  let last = to;
  while (last > to - most && !up(last)) last--;
  return [up(first) ? first : from, up(last) ? last : to];
}

/** Instantes em que a mão que mais anda dá meia-volta, no eixo principal do caminho dela. */
function swingsOf(traces: ArmTrace[][], from: number, to: number): number[] {
  let best: number[] = [];
  let widest = 0;
  for (const trace of traces) {
    const points = trace.slice(from, to + 1).map((now) => now.tip);
    if (points.length < 6) continue;
    const middle = points.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(points.length);
    const offsets = points.map((p) => p.clone().sub(middle));
    // Eixo em que o caminho é mais comprido, por aproximações.
    const axis = offsets.reduce((far, d) => (d.lengthSq() > far.lengthSq() ? d : far)).clone();
    if (axis.lengthSq() < 1e-8) continue;
    for (let k = 0; k < 8; k++) {
      axis.normalize();
      const next = new Vector3();
      for (const d of offsets) next.addScaledVector(d, d.dot(axis));
      axis.copy(next);
    }
    axis.normalize();
    const along = offsets.map((d) => d.dot(axis));
    const range = Math.max(...along) - Math.min(...along);
    if (range < 0.015 || range < widest) continue;
    widest = range;
    // Só conta a volta que desfaz um terço do caminho: tremidinha não é meia-volta.
    const step = range / 3;
    const found: number[] = [];
    let extreme = 0;
    let heading = 0;
    along.forEach((x, i) => {
      const past = along[extreme] ?? 0;
      if (heading === 0) {
        if (Math.abs(x - (along[0] ?? 0)) > step) {
          heading = Math.sign(x - (along[0] ?? 0));
          extreme = i;
        }
      } else if ((x - past) * heading >= 0) extreme = i;
      else if ((past - x) * heading > step) {
        found.push(from + extreme);
        heading = -heading;
        extreme = i;
      }
    });
    best = found;
  }
  return best;
}

/** Fim do trecho depois de tirar as idas e voltas que só repetem as anteriores. */
function cutRepeats(traces: ArmTrace[][], swings: number[], to: number): number {
  const last = swings[REPEAT_KEEP - 1];
  if (last === undefined || swings.length <= REPEAT_KEEP) return to;
  const same = (i: number, k: number) =>
    traces.every((trace) => {
      const [a, b] = [trace[i], trace[k]];
      if (!a || !b) return false;
      return (
        a.wrist.distanceTo(b.wrist) < REPEAT_SAME &&
        a.hand.angleTo(b.hand) < REPEAT_TURN &&
        fold(a.fingers, b.fingers) < REPEAT_TURN
      );
    });
  for (let k = 2; k < swings.length; k++) {
    if (!same(swings[k] as number, swings[k - 2] as number)) return to;
  }
  // O fim da gravação também tem de estar dentro do vaivém, e não a caminho de outra coisa.
  const [left, right] = [swings.at(-1) as number, swings.at(-2) as number];
  const inside = Array.from({ length: Math.abs(left - right) + 1 }, (_, i) => right + i);
  return inside.some((i) => same(i, to)) ? last : to;
}

/** O maior valor em volta de cada ponto, `radius` para cada lado. */
function highest(values: Float32Array, radius: number): Float32Array {
  return values.map((_, i) =>
    values.slice(Math.max(0, i - radius), i + radius + 1).reduce((m, v) => Math.max(m, v), 0),
  );
}

function ramp(from: number, to: number, x: number): number {
  const u = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return u * u * (3 - 2 * u);
}

/**
 * Nas gravações, o braço que não está sinalizando fica solto ao lado do corpo: no sinal
 * inteiro, ou só até chegar a vez dele (BEM_VINDO) e depois que ela passa (EVENTO).
 */
function idleness(trace: ArmTrace[], otherTop: number): Float32Array {
  const out = new Float32Array(trace.length);
  trace.forEach((now, i) => {
    const { y } = now.wrist;
    out[i] = (1 - ramp(LOW, RAISED, y)) * ramp(ABOVE[0], ABOVE[1], otherTop - y);
  });
  return blur(out, 5);
}

/** Média com os vizinhos, `radius` para cada lado. */
export function blur(values: Float32Array, radius: number): Float32Array {
  const out = new Float32Array(values.length);
  for (let i = 0; i < values.length; i++) {
    let sum = 0;
    let count = 0;
    for (let k = Math.max(0, i - radius); k <= Math.min(values.length - 1, i + radius); k++) {
      sum += values[k] ?? 0;
      count++;
    }
    out[i] = sum / count;
  }
  return out;
}

function interpolate(values: Float32Array, index: number): number {
  const i = Math.min(values.length - 1, Math.max(0, index));
  const low = Math.floor(i);
  const a = values[low] ?? 0;
  return a + ((values[Math.min(values.length - 1, low + 1)] ?? a) - a) * (i - low);
}
