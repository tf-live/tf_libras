import { type AvatarRenderer, Emitter } from "@autolibras/core";
import { Quaternion } from "three";
import type { ContactSample, HandSide } from "./contacts";
import {
  applyBreathing,
  applyHandShift,
  applyHeadTurn,
  blendPoses,
  copyPose,
  fade,
  smoothstep,
  TimelinePlayer,
} from "./player";
import { SettlingArm } from "./settling";
import { type FaceChannel, type Pose, type SignClip, SignPack } from "./sign-pack";
import {
  type ExpressionCueName,
  planGloss,
  type Segment,
  type SignUnit,
  type Timeline,
  type TimelineOptions,
} from "./timeline";

/** Ligação com o mundo 3D: o renderer só calcula poses, o palco as desenha. */
export interface AvatarStage {
  load(): Promise<void>;
  /** Expressões que o modelo tem (nomes VRM). */
  readonly expressionNames: readonly string[];
  /** Meio sorriso que o rosto tem parado, no peso que o desfaz (opcional). */
  readonly restSmile?: number;
  /** Aplica pose, contatos (IK) e expressões e desenha um quadro. */
  render(
    pose: Pose,
    expressions: ReadonlyMap<string, number>,
    dt: number,
    contacts?: readonly ContactSample[],
  ): void;
  /** Chama `tick(dt)` a cada quadro e devolve a função que para o laço. */
  start(tick: (dt: number) => void): () => void;
  /** Recebe o repouso do pacote e devolve a pose de descanso (opcional). */
  prepareRest?(rest: Pose): Pose;
  /** Pede uma piscada, no fim de uma frase (opcional). */
  blink?(): void;
  /** Troca o fundo; `null` deixa transparente (opcional). */
  setBackground?(background: string | null): void;
  /** Troca a cor da roupa (opcional). */
  setClothes?(color: string): void;
  /** Troca o aviso na base da janela; `null` tira (opcional). */
  setNotice?(text: string | null): void;
  /** Desenha maior e reduz: 1 desliga (opcional). */
  setSupersample?(scale: number): void;
  /** Liga ou desliga a correção de colisões das mãos com o corpo (opcional). */
  setCollisions?(enabled: boolean): void;
  dispose(): void;
}

/** Expressões VRM usadas para cada pista, em ordem de preferência. */
export const EXPRESSION_FALLBACKS: Record<ExpressionCueName, string[]> = {
  browUp: ["browUp", "surprised"],
  browDown: ["browDown", "angry"],
  surprised: ["surprised", "happy"],
  intense: ["browDown", "angry"],
  mouthDown: ["mouthFrown", "sad"],
  press: ["mouthPress"],
  smile: ["mouthSmile", "happy"],
  grave: ["mouthFrown", "sad"],
};

/**
 * Expressões VRM para cada canal do rosto gravado nos clipes, em ordem de preferência,
 * com o ganho de cada uma. O modelo do AutoLibras tem todas as primeiras; outros VRMs
 * caem nas alternativas mais próximas que tiverem (ou ignoram o canal).
 */
export const FACE_EXPRESSIONS: Record<FaceChannel, Array<[string, number]>> = {
  browRaise: [
    ["browUp", 1],
    ["surprised", 0.5],
  ],
  browOuterUp: [
    ["browUp", 0.7],
    ["surprised", 0.35],
  ],
  browLower: [
    ["browDown", 0.8],
    ["angry", 0.4],
  ],
  browFrown: [
    ["browDown", 0.9],
    ["angry", 0.5],
  ],
  browAngry: [
    ["browDown", 0.7],
    ["angry", 0.4],
  ],
  smile: [
    ["mouthSmile", 1],
    ["happy", 0.7],
  ],
  frown: [
    ["mouthFrown", 1],
    ["sad", 0.6],
  ],
  pucker: [
    ["mouthPucker", 0.9],
    ["ou", 0.7],
  ],
  lipPress: [["mouthPress", 1]],
  upperLip: [],
  cheekPuff: [["cheekPuff", 1]],
  cheekSuck: [
    ["cheekSuck", 1],
    ["ou", 0.4],
  ],
  jawOpen: [["aa", 0.8]],
};

/** Canais de sobrancelha: cedem lugar às pistas gramaticais de pergunta. */
const BROW_CHANNELS = new Set<FaceChannel>([
  "browRaise",
  "browOuterUp",
  "browLower",
  "browFrown",
  "browAngry",
]);
const BROW_CUES = new Set<ExpressionCueName>(["browUp", "browDown"]);
/** Gestos de boca gravados no sinal: com eles, a boca não forma a palavra. */
const MOUTH_CHANNELS = new Set<FaceChannel>([
  "pucker",
  "lipPress",
  "upperLip",
  "cheekPuff",
  "cheekSuck",
  "jawOpen",
]);
/** Peso em que um gesto de boca gravado já toma a boca toda. */
const MOUTH_TAKEN = 0.22;

export interface SignEvent {
  unit: SignUnit;
  index: number;
  total: number;
}

export type VrmRendererEvents = {
  /** Começou um sinal, uma letra ou um placeholder. */
  sign: SignEvent;
  /** Linha do tempo pronta, antes de começar a tocar. */
  plan: Timeline;
  /** Falha ao baixar clipes (o sinal vira placeholder). */
  error: Error;
};

export interface VrmRendererOptions {
  /** Pacote de sinais ou a URL base dele (onde está o `manifest.json`). */
  signs: SignPack | string;
  stage: AvatarStage;
  timeline?: Partial<TimelineOptions>;
  /** Quanto as mãos ficam no lugar depois do último sinal, antes de descer (s). */
  holdSeconds?: number;
  /** Tempo para as mãos voltarem ao descanso (s). */
  settleSeconds?: number;
  /** Mão principal: espelha os sinais gravados com a outra (só com `signs` por URL). */
  dominant?: HandSide;
  /** Corrige os contatos das mãos com IK (padrão: sim). */
  contacts?: boolean;
  /** Respiração sutil, também durante a sinalização (padrão: sim). */
  breathing?: boolean;
  /**
   * Peso das expressões gravadas nos clipes (boca, bochechas, sobrancelhas), de 0 a 1
   * (padrão: 1). Zero deixa só as pistas gramaticais (perguntas, negação).
   */
  faceWeight?: number;
  /** Quanto a boca forma a palavra de cada sinal, de 0 a 1 (padrão: 1). */
  mouthing?: number;
}

interface ActivePlay {
  id: number;
  player: TimelinePlayer;
  time: number;
  segment: Segment | undefined;
  resolve: () => void;
}

const SIDES: readonly HandSide[] = ["left", "right"];
/** Em quanto tempo a expressão some depois da frase (s). */
const FACE_SETTLE = 0.45;
const MIN_SPEED = 0.25;
const MAX_SPEED = 3;

/**
 * Avatar próprio: modelo VRM, clipes de sinais carregados por URL, crossfade entre
 * sinais e expressões faciais numa pista separada. `play` resolve quando a sinalização
 * termina, é interrompida por `stop()` ou substituída por outro `play`.
 */
export class VrmRenderer extends Emitter<VrmRendererEvents> implements AvatarRenderer {
  readonly name = "vrm";
  readonly pack: SignPack;
  readonly #stage: AvatarStage;
  readonly #timelineOptions: Partial<TimelineOptions>;
  readonly #settle: number;
  readonly #hold: number;
  /** Contatos do último quadro: largados de uma vez, a mão pularia no fim da frase. */
  #held: readonly ContactSample[] = [];
  /** Os que valiam quando a frase acabou, para soltar aos poucos. */
  #letGo: readonly ContactSample[] = [];
  readonly #settling = { left: new SettlingArm("left"), right: new SettlingArm("right") };
  /** Pose de onde as mãos saem para o descanso, e há quanto tempo. */
  readonly #from: Pose = new Map();
  #idle = Number.POSITIVE_INFINITY;
  /** Rosto do quadro anterior, e o do fim da última frase com o tempo desde então. */
  #face: ReadonlyMap<string, number> = new Map();
  #leaving: ReadonlyMap<string, number> = new Map();
  #left = 0;
  #contacts: boolean;
  #loading?: Promise<void>;
  #stopLoop?: () => void;
  #speed = 1;
  #playId = 0;
  #active?: ActivePlay;
  readonly #pose: Pose = new Map();
  /** Pose entregue ao palco: `#pose` mais a respiração. */
  readonly #out: Pose = new Map();
  #clock = 0;
  #breathing: boolean;
  readonly #rest: Pose = new Map();
  #expressionMap = new Map<ExpressionCueName, string>();
  #faceMap = new Map<FaceChannel, [string, number]>();
  /** Expressões que o modelo tem. */
  #shapes: ReadonlySet<string> = new Set();
  #faceWeight: number;
  #mouthing: number;

  constructor(options: VrmRendererOptions) {
    super();
    this.pack =
      typeof options.signs === "string"
        ? new SignPack(options.signs, { dominant: options.dominant })
        : options.signs;
    this.#stage = options.stage;
    this.#timelineOptions = options.timeline ?? {};
    this.#settle = options.settleSeconds ?? 0.7;
    this.#hold = options.holdSeconds ?? 0.2;
    this.#contacts = options.contacts ?? true;
    this.#breathing = options.breathing ?? true;
    this.#faceWeight = clamp01(options.faceWeight ?? 1);
    this.#mouthing = clamp01(options.mouthing ?? 1);
  }

  get speed(): number {
    return this.#speed;
  }

  get playing(): boolean {
    return this.#active !== undefined;
  }

  load(): Promise<void> {
    this.#loading ??= this.#load().catch((error: unknown) => {
      this.#loading = undefined;
      throw error;
    });
    return this.#loading;
  }

  async #load(): Promise<void> {
    await Promise.all([this.pack.load(), this.#stage.load()]);
    const available = new Set(this.#stage.expressionNames);
    this.#shapes = available;
    for (const [cue, names] of Object.entries(EXPRESSION_FALLBACKS)) {
      const name = names.find((n) => available.has(n));
      if (name) this.#expressionMap.set(cue as ExpressionCueName, name);
    }
    for (const [channel, options] of Object.entries(FACE_EXPRESSIONS)) {
      const found = options.find(([n]) => available.has(n));
      if (found) this.#faceMap.set(channel as FaceChannel, found);
    }
    const rest = this.pack.rest;
    if (rest) {
      const clip = await this.pack.clip(rest);
      clip.sample(0, this.#rest);
      if (this.#stage.prepareRest) copyPose(this.#stage.prepareRest(this.#rest), this.#rest);
      copyPose(this.#rest, this.#pose);
    }
    this.#stopLoop = this.#stage.start((dt) => this.#tick(dt));
  }

  #plan(gloss: string): Timeline {
    const straightMouth = this.#stage.restSmile ?? 0;
    return planGloss(gloss, this.pack, { straightMouth, ...this.#timelineOptions });
  }

  async play(gloss: string): Promise<void> {
    await this.load();
    const id = ++this.#playId;
    this.#finish();
    const draft = this.#plan(gloss);
    if (draft.segments.length === 0) return;
    const clips = await this.#loadClips(draft);
    if (id !== this.#playId) return;
    // Com os clipes na mão, refaz o plano no ritmo de conversa de cada sinal.
    const timeline = this.#plan(gloss);
    this.emit("plan", timeline);
    await new Promise<void>((resolve) => {
      this.#active = {
        id,
        player: new TimelinePlayer(timeline, clips, this.#pose, this.#rest, this.#held),
        time: 0,
        segment: undefined,
        resolve,
      };
    });
  }

  /** Baixa antes os sinais de uma frase que ainda está na fila. */
  prefetch(gloss: string): void {
    if (!this.pack.loaded) return;
    void this.#loadClips(this.#plan(gloss));
  }

  async #loadClips(timeline: Timeline): Promise<Map<string, SignClip>> {
    const names = [...new Set(timeline.segments.map((s) => s.clip).filter((c) => c !== null))];
    const results = await Promise.allSettled(names.map((name) => this.pack.clip(name)));
    const clips = new Map<string, SignClip>();
    results.forEach((result, i) => {
      const name = names[i];
      if (result.status === "fulfilled" && name) clips.set(name, result.value);
      else if (result.status === "rejected") {
        this.emit(
          "error",
          result.reason instanceof Error ? result.reason : new Error(String(result.reason)),
        );
      }
    });
    return clips;
  }

  stop(): void {
    this.#playId++;
    this.#finish();
  }

  setSpeed(speed: number): void {
    if (!Number.isFinite(speed)) return;
    this.#speed = Math.min(MAX_SPEED, Math.max(MIN_SPEED, speed));
  }

  /** Troca o fundo do palco; `null` ou `"transparent"` deixam o canvas transparente. */
  setBackground(background: string | null): void {
    this.#stage.setBackground?.(background);
  }

  /** Troca a cor da roupa (só no modelo do programa). */
  setClothes(color: string): void {
    this.#stage.setClothes?.(color);
  }

  /** Troca o aviso escrito na base da janela; `null` tira. */
  setNotice(text: string | null): void {
    this.#stage.setNotice?.(text);
  }

  /** Nitidez da borda: 1 desenha no tamanho final, 1,5 desenha maior e reduz. */
  setSupersample(scale: number): void {
    this.#stage.setSupersample?.(scale);
  }

  /** Peso das expressões gravadas nos clipes (0 desliga, 1 é o padrão). */
  setFaceWeight(weight: number): void {
    if (Number.isFinite(weight)) this.#faceWeight = clamp01(weight);
  }

  /** Quanto a boca forma a palavra de cada sinal (0 desliga, 1 é o padrão). */
  setMouthing(weight: number): void {
    if (Number.isFinite(weight)) this.#mouthing = clamp01(weight);
  }

  /** Liga ou desliga a correção de contatos (útil para comparar). */
  setContacts(enabled: boolean): void {
    this.#contacts = enabled;
  }

  /** Liga ou desliga a correção que tira as mãos de dentro do corpo (útil para comparar). */
  setCollisions(enabled: boolean): void {
    this.#stage.setCollisions?.(enabled);
  }

  /** Para o laço de desenho e libera o palco. */
  dispose(): void {
    this.stop();
    this.#stopLoop?.();
    this.#stopLoop = undefined;
    this.#stage.dispose();
    this.#loading = undefined;
  }

  #finish(): void {
    const active = this.#active;
    this.#active = undefined;
    if (!active) return;
    this.#from.clear();
    copyPose(this.#pose, this.#from);
    // O que faltava descer já está na pose de onde as mãos saem.
    for (const side of SIDES) this.#settling[side].reset();
    this.#letGo = this.#held;
    this.#idle = 0;
    this.#leaving = this.#face;
    this.#left = 0;
    this.#stage.blink?.();
    active.resolve();
  }

  /**
   * A expressão de uma frase que acabou some aos poucos, por baixo da expressão da frase
   * seguinte. Desligada de uma vez, ela dava um tique no rosto.
   */
  #fadeFace(expressions: Map<string, number>, dt: number): void {
    this.#left += dt;
    const stays = 1 - smoothstep(this.#left / FACE_SETTLE);
    for (const [name, weight] of stays > 0 ? this.#leaving : []) {
      const w = weight * stays;
      if (w > (expressions.get(name) ?? 0)) expressions.set(name, w);
    }
    this.#face = expressions;
  }

  #tick(dt: number): void {
    const expressions = new Map<string, number>();
    let contacts: ContactSample[] = [];
    const active = this.#active;
    if (active) {
      active.time += dt * Math.min(this.#speed, active.player.limit(active.time));
      const frame = active.player.sample(active.time, this.#pose);
      if (frame.segment && frame.segment !== active.segment) {
        active.segment = frame.segment;
        const { segments } = active.player.timeline;
        this.emit("sign", {
          unit: frame.segment.unit,
          index: segments.indexOf(frame.segment),
          total: segments.length,
        });
      }
      for (const side of SIDES) this.#settling[side].step(this.#pose, frame.idle[side], dt);
      applyHeadTurn(this.#pose, frame.headYaw, frame.headPitch);
      applyHandShift(this.#pose, frame.handShift);
      if (this.#contacts) contacts = frame.contacts;
      let browCue = 0;
      for (const [cue, weight] of frame.expressions) {
        if (BROW_CUES.has(cue)) browCue = Math.max(browCue, weight);
        const name = this.#expressionMap.get(cue);
        if (name) expressions.set(name, Math.max(weight, expressions.get(name) ?? 0));
      }
      // Expressões do próprio sinal. Numa pergunta, as sobrancelhas seguem a gramática
      // da frase, e as do sinal só entram no que sobrar.
      for (const [channel, weight] of frame.face) {
        const target = this.#faceMap.get(channel);
        if (!target) continue;
        const [name, gain] = target;
        const scale = BROW_CHANNELS.has(channel) ? 1 - browCue : 1;
        const w = weight * gain * scale * this.#faceWeight;
        if (w > 1e-3) expressions.set(name, Math.min(1, Math.max(w, expressions.get(name) ?? 0)));
      }
      let taken = 0;
      for (const [channel, weight] of frame.face) {
        if (MOUTH_CHANNELS.has(channel)) taken = Math.max(taken, weight / MOUTH_TAKEN);
      }
      const free = this.#mouthing * (1 - clamp01(taken));
      for (const [shape, weight] of frame.mouth) {
        if (free > 0 && this.#shapes.has(shape))
          expressions.set(shape, Math.max(weight * free, expressions.get(shape) ?? 0));
      }
      if (active.time >= active.player.duration && active.id === this.#playId) this.#finish();
    } else {
      // Sem sinal: segura um instante e desce para o descanso, saindo e chegando devagar.
      this.#idle += dt;
      const u = Math.min(1, Math.max(0, (this.#idle - this.#hold) / this.#settle));
      const eased = u * u * u * (u * (6 * u - 15) + 10);
      if (u >= 1) copyPose(this.#rest, this.#pose);
      else blendPoses(this.#from, this.#rest, eased, this.#pose);
      contacts = eased < 1 ? fade(this.#letGo, 1 - eased) : [];
      for (const side of SIDES) this.#settling[side].step(this.#pose, 0, dt);
      for (const [bone, q] of this.#pose) if (!this.#rest.has(bone)) q.slerp(IDENTITY, u);
    }
    this.#held = contacts;
    this.#fadeFace(expressions, dt);
    this.#clock += dt;
    copyPose(this.#pose, this.#out);
    if (this.#breathing) applyBreathing(this.#out, this.#clock);
    this.#stage.render(this.#out, expressions, dt, contacts);
  }
}

const IDENTITY = new Quaternion();

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}
