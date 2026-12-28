import { Quaternion, Vector3 } from "three";
import { armBones } from "./body";
import type { ContactSample, HandSide } from "./contacts";
import type { MouthShape } from "./mouthing";
import type { FaceChannel, Pose, SignClip } from "./sign-pack";
import type { ExpressionCueName, Segment, Timeline } from "./timeline";

/** Os mesmos contatos, com menos peso. */
export function fade(contacts: readonly ContactSample[], weight: number): ContactSample[] {
  if (weight <= 1e-3) return [];
  return contacts.map((contact) => ({ ...contact, weight: contact.weight * weight }));
}

/** Suaviza o início e o fim do crossfade. */
export function smoothstep(u: number): number {
  const x = Math.min(Math.max(u, 0), 1);
  return x * x * (3 - 2 * x);
}

/** Por onde cada osso vai numa transição: escolhido no começo dela, não muda no meio. */
export type BlendPath = Map<string, { from: Quaternion; to: Quaternion }>;

/** Virada (cosseno da metade do ângulo) a partir da qual o caminho mais curto não basta. */
const FAR_TURN = 0.34;
const FAR_PALM = 0.64;

/**
 * O caminho mais curto serve quase sempre. Numa virada perto de meia volta, porém, ele pode
 * passar pelo avesso da junta: a palma que vai de um lado para o outro passa pela posição
 * neutra, e não por trás do antebraço.
 */
function pathOf(bone: string, a: Quaternion, b: Quaternion) {
  const dot = a.dot(b);
  const near = Math.abs(dot) > (bone.endsWith("Hand") ? FAR_PALM : FAR_TURN);
  const same = near ? dot >= 0 : a.w * b.w >= 0;
  const to = b.clone();
  if (!same) to.set(-b.x, -b.y, -b.z, -b.w);
  return { from: a.clone(), to };
}

/** Interpola duas poses osso a osso; ossos ausentes contam como repouso. */
export function blendPoses(
  a: Pose,
  b: Pose,
  weight: number,
  out: Pose,
  path: BlendPath = new Map(),
): Pose {
  const bones = new Set([...a.keys(), ...b.keys()]);
  for (const bone of bones) {
    const qa = a.get(bone) ?? IDENTITY;
    const qb = b.get(bone) ?? IDENTITY;
    let way = path.get(bone);
    if (!way) {
      way = pathOf(bone, qa, qb);
      path.set(bone, way);
    }
    const [sa, sb] = [qa.dot(way.from) < 0 ? -1 : 1, qb.dot(way.to) < 0 ? -1 : 1];
    const cos = Math.min(1, Math.max(-1, sa * sb * qa.dot(qb)));
    const angle = Math.acos(cos);
    const sin = Math.sin(angle);
    // Quase no mesmo lugar, a conta direta basta.
    const [ka, kb] =
      sin < 1e-3
        ? [1 - weight, weight]
        : [Math.sin((1 - weight) * angle) / sin, Math.sin(weight * angle) / sin];
    const [u, v] = [sa * ka, sb * kb];
    (out.get(bone) ?? newBone(out, bone))
      .set(u * qa.x + v * qb.x, u * qa.y + v * qb.y, u * qa.z + v * qb.z, u * qa.w + v * qb.w)
      .normalize();
  }
  return out;
}

/**
 * Instante do clipe `local` segundos depois do começo do trecho. Negativo é a chegada, antes
 * dele, e o que passa do fim é a saída: as duas existem na gravação.
 */
function clipTime(segment: Segment, local: number): number {
  if (segment.tempo) return segment.tempo.at(segment.from, local * segment.gain);
  return Math.max(0, segment.from + local * segment.rate);
}

/** Quanto tempo o trecho toca, sem a transição nem a pausa (s). */
function playLength(segment: Segment): number {
  return segment.end - segment.start - segment.blend - segment.hold;
}

/**
 * A mão chega já em movimento e sai freando. Sem isso ela parava de repente no fim de cada
 * transição e arrancava no quadro seguinte: é o que mais entrega um boneco.
 */
const GLIDE = 0.1;
function glide(seconds: number, room: number): number {
  const most = Math.min(GLIDE, room);
  return most < 0.005 ? 0 : most * (1 - Math.exp(-Math.max(0, seconds) / most));
}

function newBone(pose: Pose, name: string): Quaternion {
  const q = new Quaternion();
  pose.set(name, q);
  return q;
}

export function copyPose(source: Pose, out: Pose = new Map()): Pose {
  for (const [bone, q] of source) {
    const target = out.get(bone);
    if (target) target.copy(q);
    else out.set(bone, q.clone());
  }
  return out;
}

const IDENTITY = new Quaternion();
const UP = new Vector3(0, 1, 0);
const RIGHT = new Vector3(1, 0, 0);
const FORWARD = new Vector3(0, 0, 1);
/** Respiração: período (s) e amplitude (rad) de cada osso, sobre o eixo indicado. */
const BREATH_PERIOD = 4.2;
const BREATH: Array<[string, Vector3, number]> = [
  ["spine", RIGHT, -0.01],
  ["upperChest", RIGHT, -0.012],
  ["head", RIGHT, 0.012],
  ["leftShoulder", FORWARD, 0.025],
  ["rightShoulder", FORWARD, -0.025],
];
const ENVELOPE = 0.15;

/** Fade de entrada e saída de uma pista de expressão ou de cabeça. */
function envelope(t: number, start: number, end: number): number {
  if (t <= start || t >= end) return 0;
  const ramp = Math.min(ENVELOPE, (end - start) / 2);
  return smoothstep((t - start) / ramp) * smoothstep((end - t) / ramp);
}

export interface PlayerFrame {
  segment: Segment | undefined;
  /** Pesos das expressões (nomes das pistas, não do VRM). */
  expressions: Map<ExpressionCueName, number>;
  /** Expressões gravadas nos próprios clipes (canais do rosto, já com o crossfade). */
  face: Map<FaceChannel, number>;
  /** Formas da boca da palavra do sinal. */
  mouth: Map<MouthShape, number>;
  /** Giro da cabeça (rad) para os lados, do movimento de negação. */
  headYaw: number;
  /** Inclinação da cabeça (rad, positivo abaixa o queixo), das perguntas. */
  headPitch: number;
  /** Deslocamento lateral da mão dominante (0 a 1), em letras repetidas. */
  handShift: number;
  /** Contatos das mãos a corrigir com IK (já com os pesos do crossfade). */
  contacts: ContactSample[];
  /** Quanto cada mão está esperando, fora do sinal (0 a 1). */
  idle: Record<HandSide, number>;
}

/**
 * Toca uma linha do tempo: amostra o clipe do segmento ativo e faz o crossfade
 * com o fim do segmento anterior (ou com a pose em que o avatar estava).
 */
export class TimelinePlayer {
  readonly timeline: Timeline;
  readonly #clips: ReadonlyMap<string, SignClip>;
  readonly #initial: Pose;
  /** Pose de descanso, para o braço que não participa do sinal. */
  readonly #rest: Pose | undefined;
  /** Contatos de quando a frase começou: saem junto com a pose de onde a mão parte. */
  readonly #held: readonly ContactSample[];
  readonly #a: Pose = new Map();
  readonly #b: Pose = new Map();
  /** Transição em andamento (posição do trecho) e o caminho de cada osso nela. */
  #blending = -1;
  readonly #path: BlendPath = new Map();

  constructor(
    timeline: Timeline,
    clips: ReadonlyMap<string, SignClip>,
    initial: Pose,
    rest?: Pose,
    held: readonly ContactSample[] = [],
  ) {
    this.#held = held;
    this.timeline = timeline;
    this.#rest = rest;
    this.#clips = clips;
    this.#initial = copyPose(initial);
  }

  get duration(): number {
    return this.timeline.duration;
  }

  #sampleSegment(
    segment: Segment,
    local: number,
    out: Pose,
    contacts: ContactSample[],
    face: Map<FaceChannel, number>,
    weight: number,
    waiting: Record<HandSide, number>,
  ): Pose {
    const clip = segment.clip ? this.#clips.get(segment.clip) : undefined;
    if (!clip) return copyPose(this.#initial, out);
    const time = clipTime(segment, local);
    clip.sampleContacts(time, weight, contacts);
    clip.sampleFace(time, weight, face);
    clip.sample(time, out);
    if (this.#rest) {
      // A mão que não participa descansa na cintura, em vez de cair ao lado do corpo.
      for (const side of ["left", "right"] as const) {
        const idle = clip.tempo?.idle(side, time) ?? 0;
        if (idle <= 0) continue;
        waiting[side] += weight * idle;
        for (const bone of armBones(side)) {
          const q = this.#rest.get(bone);
          if (q) (out.get(bone) ?? newBone(out, bone)).slerp(q, idle);
        }
      }
    }
    return out;
  }

  /** Quanto dá para acelerar no instante `t` sem a mão passar do limite. */
  limit(t: number): number {
    const segment = this.timeline.segments.find((s) => t < s.end);
    if (!segment) return Number.POSITIVE_INFINITY;
    const into = t - segment.start;
    if (into < segment.blend) return segment.blendLimit;
    if (!segment.tempo) return Number.POSITIVE_INFINITY;
    const limit = segment.tempo.limit(clipTime(segment, into - segment.blend));
    return Math.max(1, limit / segment.gain);
  }

  /** Pose e pistas não manuais no instante `t` (segundos da linha do tempo). */
  sample(t: number, out: Pose): PlayerFrame {
    // Ossos que o clipe não anima ficam no repouso (e o giro da cabeça não se acumula).
    for (const q of out.values()) q.identity();
    const { segments } = this.timeline;
    let index = segments.findIndex((s) => t < s.end);
    if (index < 0) index = segments.length - 1;
    const segment = segments[index];
    const contacts: ContactSample[] = [];
    const face = new Map<FaceChannel, number>();
    const idle = { left: 0, right: 0 };
    if (segment) {
      const into = t - segment.start;
      if (into < segment.blend) {
        const u = smoothstep(into / segment.blend);
        const prev = segments[index - 1];
        const a = prev
          ? this.#sampleSegment(
              prev,
              playLength(prev) + glide(into + prev.hold, prev.leave),
              this.#a,
              contacts,
              face,
              1 - u,
              idle,
            )
          : this.#initial;
        if (!prev) contacts.push(...fade(this.#held, 1 - u));
        const arriving = -glide(segment.blend - into, segment.arrive);
        const b = this.#sampleSegment(segment, arriving, this.#b, contacts, face, u, idle);
        if (this.#blending !== index) this.#path.clear();
        this.#blending = index;
        blendPoses(a, b, u, out, this.#path);
      } else {
        const local = into - segment.blend;
        const length = playLength(segment);
        const at = local <= length ? local : length + glide(local - length, segment.leave);
        this.#sampleSegment(segment, at, out, contacts, face, 1, idle);
      }
    } else {
      copyPose(this.#initial, out);
    }

    const expressions = new Map<ExpressionCueName, number>();
    for (const cue of this.timeline.expressions) {
      const w = cue.weight * envelope(t, cue.start, cue.end);
      if (w > (expressions.get(cue.name) ?? 0)) expressions.set(cue.name, w);
    }
    let headYaw = 0;
    let headPitch = 0;
    for (const cue of this.timeline.head) {
      const w = envelope(t, cue.start, cue.end);
      if (w <= 0) continue;
      // Balanço de ~1,9 Hz e 10°, como um "não" com a cabeça.
      if (cue.kind === "shake") headYaw += w * 0.18 * Math.sin(2 * Math.PI * 1.9 * (t - cue.start));
      else headPitch += w * (cue.pitch ?? 0);
    }
    let handShift = 0;
    for (const cue of this.timeline.hand) {
      handShift = Math.max(handShift, envelope(t, cue.start, cue.end));
    }
    const mouth = new Map<MouthShape, number>();
    for (const cue of this.timeline.mouth) {
      const w = cue.weight * envelope(t, cue.start, cue.end);
      if (w > (mouth.get(cue.shape) ?? 0)) mouth.set(cue.shape, w);
    }
    return { segment, expressions, face, mouth, headYaw, headPitch, handShift, contacts, idle };
  }
}

/** Soma o giro e a inclinação da cabeça à pose (parte no pescoço, parte na cabeça). */
export function applyHeadTurn(pose: Pose, yaw: number, pitch = 0): void {
  if (yaw === 0 && pitch === 0) return;
  for (const [bone, share] of [
    ["neck", 0.4],
    ["head", 0.6],
  ] as const) {
    const turn = new Quaternion().setFromAxisAngle(UP, yaw * share);
    if (pitch !== 0) turn.premultiply(new Quaternion().setFromAxisAngle(RIGHT, pitch * share));
    const q = pose.get(bone);
    if (q) q.multiply(turn);
    else pose.set(bone, turn);
  }
}

/** Giro do braço (rad) que leva a mão dominante uns 3 cm para fora numa letra repetida. */
const HAND_SHIFT = 0.12;

/**
 * Desloca a mão direita para fora (letra ou algarismo repetido, como em `ANNA` ou `11`):
 * gira o braço em torno da vertical, no referencial do ombro.
 */
export function applyHandShift(pose: Pose, amount: number): void {
  if (amount <= 0) return;
  const turn = new Quaternion().setFromAxisAngle(UP, -HAND_SHIFT * amount);
  const q = pose.get("rightUpperArm");
  if (q) q.premultiply(turn);
  else pose.set("rightUpperArm", turn);
}

/**
 * Soma uma respiração lenta à pose (tórax e ombros sobem um pouco, a cabeça compensa),
 * para o avatar não parecer congelado entre os sinais.
 */
export function applyBreathing(pose: Pose, time: number): void {
  const phase = Math.sin((2 * Math.PI * time) / BREATH_PERIOD);
  for (const [bone, axis, amplitude] of BREATH) {
    const turn = new Quaternion().setFromAxisAngle(axis, amplitude * phase);
    const q = pose.get(bone);
    if (q) q.multiply(turn);
    else pose.set(bone, turn);
  }
}
