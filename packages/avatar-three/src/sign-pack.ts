import {
  type AnimationClip,
  type Interpolant,
  LinearInterpolant,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
  VectorKeyframeTrack,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { ContactAnchor, ContactSample, HandPoint, HandSide } from "./contacts";
import { blur, ClipTempo } from "./tempo";
import type { SignCatalog, SignInfo } from "./timeline";

/** Pose: rotação local de cada osso humanoide normalizado do VRM. */
export type Pose = Map<string, Quaternion>;

/** Nó fictício de contato gravado pelo conversor: `contact_<lado>_<âncora>_<ponto>[_<outro>]`. */
const CONTACT_NODE =
  /^contact_(left|right)_(face|chest|hand)_(wrist|palm|indexTip|middleTip|thumbTip)(?:_(wrist|palm|indexTip|middleTip|thumbTip))?$/;

/**
 * Canais de expressão não manual gravados pelo conversor (nós `face_<canal>`, peso de 0
 * a 1 na escala). Vêm das shape keys do rosto do VLibras; ver FACE_CHANNELS no conversor.
 */
export const FACE_CHANNELS = [
  "browRaise",
  "browOuterUp",
  "browLower",
  "browFrown",
  "browAngry",
  "smile",
  "frown",
  "pucker",
  "lipPress",
  "upperLip",
  "cheekPuff",
  "cheekSuck",
  "jawOpen",
] as const;

export type FaceChannel = (typeof FACE_CHANNELS)[number];

const FACE_NODE = new RegExp(`^face_(${FACE_CHANNELS.join("|")})$`);

interface ContactChannel {
  side: HandSide;
  anchor: ContactAnchor;
  point: HandPoint;
  other: HandPoint | undefined;
  offset?: Interpolant;
  weight?: Interpolant;
}

/** Quanto um contato avança sobre a pausa entre dois toques, e em quanto tempo entra e sai (s). */
const CONTACT_WIDEN = 0.1;
const CONTACT_RAMP = 0.12;
const CONTACT_STEP = 1 / 60;

/**
 * O conversor liga o contato quando a mão chega perto do rosto e o desliga quando ela se
 * afasta, em um ou dois quadros. Num NÃO, em que o dedo passa várias vezes na frente do
 * queixo, isso fazia a mão pular para a frente a cada passada. Dentro do trecho gravado, a
 * posição da mão em relação ao rosto existe quadro a quadro: o contato pode durar entre uma
 * passada e outra, e entrar e sair aos poucos, sem mudar o lugar do sinal.
 */
function softContact(track: VectorKeyframeTrack): Interpolant {
  const source = track.InterpolantFactoryMethodLinear();
  const [first, last] = [track.times[0] ?? 0, track.times.at(-1) ?? 0];
  // Um peso só, o mesmo no clipe inteiro: não há entrada nem saída para suavizar.
  if (last <= first) return source;
  const count = Math.max(2, Math.ceil((last - first) / CONTACT_STEP) + 1);
  const reach = Math.round(CONTACT_WIDEN / CONTACT_STEP);
  const times = Float32Array.from({ length: count }, (_, i) =>
    Math.min(last, first + i * CONTACT_STEP),
  );
  const raw = Float32Array.from(times, (t) => source.evaluate(t)[0] ?? 0);
  const wide = raw.map((_, i) => Math.max(...raw.subarray(Math.max(0, i - reach), i + reach + 1)));
  // Contato que já começa ou ainda termina ligado continua assim; os outros têm rampa.
  const edge = (weight: number, seconds: number) =>
    weight > 0.5 ? 1 : Math.min(1, seconds / Math.min(CONTACT_RAMP, (last - first) / 3));
  const soft = blur(wide, Math.round(CONTACT_RAMP / CONTACT_STEP / 2)).map((w, i) => {
    const t = times[i] ?? 0;
    const u = Math.min(edge(raw[0] ?? 0, t - first), edge(raw.at(-1) ?? 0, last - t));
    return w * u * u * (3 - 2 * u);
  });
  return new LinearInterpolant(times, soft, 1, new Float32Array(1));
}

/**
 * Sinais em que o lado é o próprio sentido, ou que apontam para um órgão de um lado só.
 * Estes nunca são espelhados.
 */
const SIDE_MATTERS =
  /ESQUERD|DIREIT|DESTRO|CANHOT|LESTE|OESTE|CORAÇÃO|CARDÍAC|CARDIO|FÍGADO|HEPAT|BAÇO|APÊNDICE/;

/** Quantas vezes mais a outra mão precisa andar para o sinal contar como feito com ela. */
const DOMINANCE_RATIO = 2;
/** Diferença mínima do caminho das duas mãos (m). */
const DOMINANCE_MARGIN = 0.05;

/** O sinal foi gravado por um sinalizante que usou a outra mão como principal? */
export function needsMirror(name: string, tempo: ClipTempo, dominant: HandSide): boolean {
  if (SIDE_MATTERS.test(name)) return false;
  const other = dominant === "right" ? "left" : "right";
  if (tempo.passive.includes(other)) return false;
  if (tempo.passive.includes(dominant)) return true;
  return tempo.travel[other] > DOMINANCE_RATIO * tempo.travel[dominant] + DOMINANCE_MARGIN;
}

function mirrorBone(name: string): string {
  if (name.startsWith("left")) return `right${name.slice(4)}`;
  if (name.startsWith("right")) return `left${name.slice(5)}`;
  return name;
}

/** Clipe de um sinal, amostrável em qualquer instante. */
export class SignClip {
  readonly name: string;
  readonly duration: number;
  /** Ritmo de conversa, medido quando o clipe entra no pacote. */
  tempo?: ClipTempo;
  /** Troca as mãos de lado, como num espelho. */
  mirrored = false;
  readonly #tracks: Array<{ bone: string; mirror: string; interpolant: Interpolant }> = [];
  readonly #contacts = new Map<string, ContactChannel>();
  readonly #face: Array<{ channel: FaceChannel; interpolant: Interpolant }> = [];

  constructor(name: string, clip: AnimationClip) {
    this.name = name;
    this.duration = clip.duration;
    for (const track of clip.tracks) {
      const dot = track.name.lastIndexOf(".");
      const contact = CONTACT_NODE.exec(track.name.slice(0, dot));
      if (contact && track instanceof VectorKeyframeTrack) {
        this.#addContactTrack(track, contact, track.name.slice(dot + 1));
        continue;
      }
      const face = FACE_NODE.exec(track.name.slice(0, dot));
      if (face?.[1] && track instanceof VectorKeyframeTrack) {
        if (track.name.slice(dot + 1) === "scale") {
          const interpolant = track.InterpolantFactoryMethodLinear();
          this.#face.push({ channel: face[1] as FaceChannel, interpolant });
        }
        continue;
      }
      if (
        track.name.slice(dot + 1) !== "quaternion" ||
        !(track instanceof QuaternionKeyframeTrack)
      ) {
        continue;
      }
      // Na trilha de quaternion, o interpolante "linear" do three.js faz slerp.
      const interpolant = track.InterpolantFactoryMethodLinear();
      const bone = track.name.slice(0, dot);
      this.#tracks.push({ bone, mirror: mirrorBone(bone), interpolant });
    }
  }

  #addContactTrack(track: VectorKeyframeTrack, match: RegExpExecArray, property: string): void {
    const [node, side, anchor, point, other] = match;
    if (!node) return;
    let channel = this.#contacts.get(node);
    if (!channel) {
      channel = {
        side: side as HandSide,
        anchor: anchor as ContactAnchor,
        point: point as HandPoint,
        other: other as HandPoint | undefined,
      };
      this.#contacts.set(node, channel);
    }
    if (property === "position") channel.offset = track.InterpolantFactoryMethodLinear();
    else if (property === "scale") channel.weight = softContact(track);
  }

  get bones(): string[] {
    return this.#tracks.map((t) => (this.mirrored ? t.mirror : t.bone));
  }

  get hasContacts(): boolean {
    return this.#contacts.size > 0;
  }

  /** Canais de expressão que o clipe anima. */
  get faceChannels(): FaceChannel[] {
    return this.#face.map((f) => f.channel);
  }

  /**
   * Soma em `out` os canais de expressão no instante `time`, multiplicados por `weight`
   * (no crossfade, cada sinal entra com o seu peso).
   */
  sampleFace(
    time: number,
    weight: number,
    out: Map<FaceChannel, number>,
  ): Map<FaceChannel, number> {
    if (weight <= 0) return out;
    const t = Math.min(Math.max(time, 0), this.duration);
    for (const { channel, interpolant } of this.#face) {
      const w = (interpolant.evaluate(t)[0] ?? 0) * weight;
      if (w > 1e-3) out.set(channel, Math.min(1, (out.get(channel) ?? 0) + w));
    }
    return out;
  }

  /** Acrescenta a `out` os contatos ativos no instante `time`, com o peso multiplicado. */
  sampleContacts(time: number, weight: number, out: ContactSample[]): ContactSample[] {
    if (weight <= 0) return out;
    const t = Math.min(Math.max(time, 0), this.duration);
    for (const channel of this.#contacts.values()) {
      if (!channel.offset || !channel.weight) continue;
      const w = (channel.weight.evaluate(t)[0] ?? 0) * weight;
      if (w <= 1e-3) continue;
      const o = channel.offset.evaluate(t);
      const other = channel.side === "left" ? "right" : "left";
      out.push({
        side: this.mirrored ? other : channel.side,
        anchor: channel.anchor,
        point: channel.point,
        other: channel.other,
        offset: new Vector3((this.mirrored ? -1 : 1) * (o[0] ?? 0), o[1], o[2]),
        weight: w,
      });
    }
    return out;
  }

  /** Escreve em `out` a pose do clipe no instante `time` (limitado à duração). */
  sample(time: number, out: Pose): Pose {
    const t = Math.min(Math.max(time, 0), this.duration);
    const flip = this.mirrored ? -1 : 1;
    for (const track of this.#tracks) {
      const bone = this.mirrored ? track.mirror : track.bone;
      const v = track.interpolant.evaluate(t);
      let q = out.get(bone);
      if (!q) {
        q = new Quaternion();
        out.set(bone, q);
      }
      // Espelhar pelo plano do meio do corpo inverte os giros em volta de Y e de Z.
      q.set(v[0] ?? 0, flip * (v[1] ?? 0), flip * (v[2] ?? 0), v[3] ?? 1).normalize();
    }
    return out;
  }
}

export interface SignPackManifest {
  format: "autolibras-sign-pack";
  version: number;
  skeleton: string;
  license: string;
  source?: string;
  rest: string | null;
  signs: Record<string, SignInfo & { file: string }>;
}

/** Converte o binário de um clipe glTF em `AnimationClip`s (injetável nos testes). */
export type ClipParser = (data: ArrayBuffer, name: string) => Promise<AnimationClip[]>;

export interface SignPackOptions {
  fetch?: typeof fetch;
  parse?: ClipParser;
  /**
   * Mão principal de quem sinaliza. O pacote junta gravações de pessoas diferentes, e em
   * uns 8% dos sinais a mão principal é a esquerda. Uma pessoa só não troca de mão de um
   * sinal para o outro: com esta opção, esses sinais são espelhados.
   */
  dominant?: HandSide;
}

async function parseWithGltfLoader(data: ArrayBuffer): Promise<AnimationClip[]> {
  const gltf = await new GLTFLoader().parseAsync(data, "");
  return gltf.animations;
}

/**
 * Pacote de sinais publicado à parte (os clipes convertidos do VLibras são GPL-3.0):
 * um `manifest.json` e um `.glb` por sinal, baixados por URL só quando usados.
 */
export class SignPack implements SignCatalog {
  readonly baseUrl: string;
  readonly #fetch: typeof fetch;
  readonly #parse: ClipParser;
  readonly #dominant: HandSide | undefined;
  #manifest?: SignPackManifest;
  readonly #clips = new Map<string, Promise<SignClip>>();
  readonly #tempos = new Map<string, ClipTempo>();

  constructor(baseUrl: string, options: SignPackOptions = {}) {
    this.baseUrl = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
    this.#fetch = options.fetch ?? ((input, init) => fetch(input, init));
    this.#parse = options.parse ?? parseWithGltfLoader;
    this.#dominant = options.dominant;
  }

  get manifest(): SignPackManifest {
    if (!this.#manifest) throw new Error("Pacote de sinais não carregado");
    return this.#manifest;
  }

  get loaded(): boolean {
    return this.#manifest !== undefined;
  }

  get rest(): string | null {
    return this.#manifest?.rest ?? null;
  }

  get names(): string[] {
    return Object.keys(this.#manifest?.signs ?? {});
  }

  async load(): Promise<void> {
    if (this.#manifest) return;
    const response = await this.#fetch(`${this.baseUrl}manifest.json`);
    if (!response.ok) throw new Error(`Pacote de sinais indisponível (${response.status})`);
    const manifest = (await response.json()) as SignPackManifest;
    if (manifest.format !== "autolibras-sign-pack") {
      throw new Error("manifest.json não é um pacote de sinais do AutoLibras");
    }
    this.#manifest = manifest;
  }

  info(name: string): SignInfo | undefined {
    return this.#manifest?.signs[name];
  }

  /** Ritmo do sinal, se o clipe já foi baixado. */
  tempo(name: string): ClipTempo | undefined {
    return this.#tempos.get(name);
  }

  /** Baixa e decodifica o clipe (uma vez só por sinal). */
  clip(name: string): Promise<SignClip> {
    let pending = this.#clips.get(name);
    if (!pending) {
      pending = this.#loadClip(name);
      pending.catch(() => this.#clips.delete(name));
      this.#clips.set(name, pending);
    }
    return pending;
  }

  async #loadClip(name: string): Promise<SignClip> {
    const entry = this.manifest.signs[name];
    if (!entry) throw new Error(`Sinal ausente do pacote: ${name}`);
    // Os nomes de arquivo do pacote já são seguros para URL (ver `slug` no conversor).
    const response = await this.#fetch(`${this.baseUrl}${entry.file}`);
    if (!response.ok) throw new Error(`Falha ao baixar o sinal ${name} (${response.status})`);
    const [clip] = await this.#parse(await response.arrayBuffer(), name);
    if (!clip) throw new Error(`O arquivo do sinal ${name} não tem animação`);
    const sign = new SignClip(name, clip);
    sign.tempo = new ClipTempo((t, out) => sign.sample(t, out), sign.duration, [
      entry.strokeStart,
      entry.strokeEnd,
    ]);
    if (this.#dominant && needsMirror(name, sign.tempo, this.#dominant)) {
      sign.mirrored = true;
      sign.tempo.swapSides();
    }
    this.#tempos.set(name, sign.tempo);
    return sign;
  }
}
