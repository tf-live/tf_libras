import type { VRM } from "@pixiv/three-vrm";
import { Euler, Matrix4, type Object3D, Quaternion, Vector3 } from "three";
import { type BodyVolume, handGap, resolveCollisions } from "./collision";
import { type BoneLookup, type ContactSample, type HandSide, solveArm, swivel } from "./contacts";
import { EasyArms } from "./ease";
import { Follower } from "./follower";
import type { Pose } from "./sign-pack";

/**
 * Corpo vivo: o que um corpo humano faz em volta do sinal.
 *
 * Os sinais do pacote animam braços, mãos e rosto, mas o tronco fica parado e a clavícula
 * não acompanha o braço (medido em 1.500 sinais: mediana de 0 grau nos dois). Esta camada
 * soma o que falta e devolve a mão ao lugar dela no fim: configuração, orientação e local
 * do sinal não mudam.
 *
 * Ordem do movimento, de dentro para fora: tronco, clavícula, braço, mão.
 */

const SIDES: HandSide[] = ["left", "right"];
const DEG = Math.PI / 180;
const X = new Vector3(1, 0, 0);
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);
const IDENTITY = new Quaternion();

/** Inclinação natural do pescoço e da cabeça de quem olha para a câmera (rad, para a frente). */
const NECK_REST = 4 * DEG;
const HEAD_REST = -2 * DEG;

/** A mão a menos desta distância do rosto anda junto com ele quando a postura é corrigida (m). */
const FACE_NEAR = 0.15;
const FACE_FAR = 0.34;

/**
 * Ritmo do ombro: até uns 30 graus o braço sobe sozinho; daí para cima a clavícula vai
 * junto, e chega perto de 30 graus com o braço todo no alto.
 */
const CLAVICLE_START = 30 * DEG;
const CLAVICLE_FULL = 30 * DEG;
/** Com a mão à frente ou cruzando o corpo, o ombro também avança. */
const CLAVICLE_FORWARD = 13 * DEG;

/** Quanto o tronco gira para o lado das mãos (rad por metro) e o limite. */
const TRUNK_YAW = 0.24;
const TRUNK_YAW_MAX = 5 * DEG;
/** Braço erguido de um lado inclina a coluna para o outro. */
const TRUNK_ROLL = 2.2 * DEG;
/** Parte do giro que a cabeça desfaz, para o rosto continuar na câmera. */
const HEAD_STEADY = 0.75;
/** Divisão do movimento nos três trechos da coluna: ela nunca dobra num ponto só. */
const SPINE_SHARE: Array<[string, number]> = [
  ["spine", 0.25],
  ["chest", 0.35],
  ["upperChest", 0.4],
];

/** Rapidez da resposta (rad/s): o ombro vai com o braço, o tronco chega um pouco depois. */
const CLAVICLE_RATE = 16;
const TRUNK_RATE = 4;
/**
 * Em pé, o quadril nunca para: balança uns milímetros, sai para o lado contrário do braço que
 * sobe e, de vez em quando, o peso passa de um pé para o outro (m).
 */
const HIPS_SWAY = 0.0035;
const HIPS_SHIFT = 0.006;
const HIPS_COUNTER = 0.13;
/** Com o braço esticado para um lado, o quadril vai para o outro: 1 cm quando a mão passa 30 cm da folga. */
const HIPS_REACH = 0.034;
const REACH_FREE = 0.24;
const HIPS_RATE = 1.7;
/** De quanto em quanto tempo o peso troca de pé (s). */
const SHIFT_EVERY = 5;
const SHIFT_SPREAD = 8;

/**
 * Mão que espera enquanto a outra sinaliza: sai de cima da outra, encosta na barriga e fecha
 * os dedos até a metade, como toda mão solta. Quanto cada junta fecha a mais, do indicador ao
 * mínimo (graus: base, meio e ponta).
 */
const LOOSE_CURL: Array<[number, number, number]> = [
  [12, 20, 9],
  [17, 23, 10],
  [21, 24, 10],
  [23, 24, 10],
];
/** Para onde ela vai (m, na direção do próprio lado, para cima e para a frente) e quanto vira. */
const LOOSE_SHIFT = new Vector3(0.012, -0.004, -0.024);
const LOOSE_TURN = 9 * DEG;
/** A cada tanto ela se ajeita: nunca fica igual por mais de uns segundos (s). */
const SETTLE_EVERY = 2.6;
const SETTLE_SPREAD = 3.2;
/** A que distância do descanso a mão ainda conta como parada (m). */
const REST_NEAR = 0.05;
const REST_FAR = 0.16;

/**
 * Parte da torção que fica em cada osso: a palma vira ao longo do antebraço, não no punho. Junto
 * do cotovelo a pele fica com a dobradiça da junta, que só abre e fecha.
 */
const UPPER_TWIST = 0.35;
const FOREARM_TWIST = 0.05;
const FOREARM_MIDDLE_TWIST = 0.6;
/** Com o braço quase reto não dá para ver a dobradiça: vale a do quadro anterior (seno da dobra). */
const HINGE_LOST = 0.1;
const HINGE_CLEAR = 0.35;

/**
 * Do ombro ao punho, no modelo do programa (m). Os sinais foram acertados num braço mais curto que o
 * de gente (24,7 cm até o cotovelo e 25,3 dali ao punho). No braço de verdade, de 27,2 e 25,8 cm, a
 * mão vai para o mesmo lugar e quem muda é o cotovelo.
 */
const ARM_LENGTH = 0.53;
const SIGNED_UPPER = 0.2475 / 0.272;
const SIGNED_FORE = 0.2533 / 0.258;

/** Torção de `q` em volta de `axis` (rad, entre -π e π). */
export function twistAngle(q: Quaternion, axis: Vector3): number {
  const along = q.x * axis.x + q.y * axis.y + q.z * axis.z;
  const angle = 2 * Math.atan2(along, q.w);
  return angle > Math.PI ? angle - 2 * Math.PI : angle < -Math.PI ? angle + 2 * Math.PI : angle;
}

/** Ruído lento e sem repetição visível, entre -1 e 1. */
export function drift(t: number, a: number, b: number, c: number): number {
  return (Math.sin(t * a) + 0.6 * Math.sin(t * b + 1.3) + 0.4 * Math.sin(t * c + 2.1)) / 2;
}

function smooth(from: number, to: number, x: number): number {
  const u = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return u * u * (3 - 2 * u);
}

/** Braço, antebraço, mão e dedos de um lado. */
export function armBones(side: HandSide): string[] {
  const bones = [`${side}UpperArm`, `${side}LowerArm`, `${side}Hand`];
  for (const finger of ["Index", "Middle", "Ring", "Little"]) {
    for (const joint of ["Proximal", "Intermediate", "Distal"]) bones.push(side + finger + joint);
  }
  for (const joint of ["Metacarpal", "Proximal", "Distal"]) bones.push(`${side}Thumb${joint}`);
  return bones;
}

/** Jeito em que a mão que espera está agora: cada valor persegue um alvo que muda. */
class LooseHand {
  readonly #curl = new Follower(3.4);
  readonly #across = new Follower(2.6);
  readonly #height = new Follower(2.6);
  readonly #roll = new Follower(2.8);
  readonly #pitch = new Follower(2.8);
  readonly weight = new Follower(9);
  #targets = [0, 0, 0, 0, 0];
  #next = 0;

  /** `free` vai de 0 (sinalizando, ou com a outra por cima) a 1 (esperando sozinha). */
  step(free: number, dt: number) {
    const before = this.weight.value;
    const weight = this.weight.step(free, dt);
    this.#next -= dt;
    // Cada vez que ela volta a esperar, para de um jeito.
    if (this.#next <= 0 || (before < 0.05 && weight >= 0.05)) {
      this.#next = SETTLE_EVERY + Math.random() * SETTLE_SPREAD;
      const any = () => 2 * Math.random() - 1;
      this.#targets = [0.24 * any(), 0.017 * any(), 0.01 * any(), 6 * DEG * any(), 5 * DEG * any()];
    }
    const [curl = 0, across = 0, height = 0, roll = 0, pitch = 0] = this.#targets;
    return {
      weight,
      curl: 1 + this.#curl.step(curl, dt),
      across: this.#across.step(across, dt),
      height: this.#height.step(height, dt),
      roll: this.#roll.step(roll, dt),
      pitch: this.#pitch.step(pitch, dt),
    };
  }
}

interface TwistChain {
  axis: Vector3;
  /** Osso, rotação de repouso no mundo do pai e rotação local de repouso. */
  bones: Array<{ node: Object3D; parent: Quaternion; rest: Quaternion }>;
  previous: number;
  /** Giro da dobradiça do cotovelo em volta do antebraço, no quadro anterior (rad). */
  hinge: number;
}

export interface BodyOptions {
  contacts?: readonly ContactSample[];
  /** Onde está a câmera. */
  eye?: Vector3;
  /** A pose que vai ser desenhada daqui a um instante. */
  ahead?: Pose;
}

export class LivingBody {
  readonly #vrm: VRM;
  readonly #bone: BoneLookup;
  readonly #saved = new Map<Object3D, Quaternion>();
  readonly #yaw = new Follower(TRUNK_RATE);
  readonly #roll = new Follower(TRUNK_RATE);
  readonly #weight = new Follower(HIPS_RATE);
  readonly #balance = new Follower(TRUNK_RATE);
  /** Pé que leva o peso agora (-1 a 1), quando troca e onde fica o quadril em pé. */
  #foot = 0;
  #nextFoot = 0;
  readonly #hips: Vector3 | undefined;
  readonly #lift = { left: new Follower(CLAVICLE_RATE), right: new Follower(CLAVICLE_RATE) };
  readonly #reach = { left: new Follower(CLAVICLE_RATE), right: new Follower(CLAVICLE_RATE) };
  readonly #loose = { left: new LooseHand(), right: new LooseHand() };
  readonly #easy = new EasyArms();
  #volumes: readonly BodyVolume[] = [];
  readonly #upper = new Map<HandSide, TwistChain>();
  readonly #fore = new Map<HandSide, TwistChain>();
  /** Correções de postura do pescoço e da cabeça (aplicadas antes da rotação do sinal). */
  readonly #neck = new Quaternion();
  readonly #head = new Quaternion();
  #restWrist: Record<HandSide, Vector3 | null> = { left: null, right: null };
  #time = Math.random() * 40;
  /** Escala do modelo em relação ao do programa, pelo comprimento do braço. */
  readonly #scale: number;

  /** Criado com o modelo ainda na pose T. */
  constructor(vrm: VRM) {
    this.#vrm = vrm;
    this.#bone = (name) => vrm.humanoid.getNormalizedBoneNode(name as never);
    vrm.scene.updateMatrixWorld(true);
    this.#hips = this.#bone("hips")?.position.clone();
    const length = (a: string, b: string) => {
      const p = this.#bone(a)?.getWorldPosition(new Vector3());
      const q = this.#bone(b)?.getWorldPosition(new Vector3());
      return p && q ? p.distanceTo(q) : 0;
    };
    const arm = length("leftUpperArm", "leftLowerArm") + length("leftLowerArm", "leftHand");
    this.#scale = arm > 0.2 ? arm / ARM_LENGTH : 1;
    for (const side of SIDES) {
      const upper = this.#chain(`${side}UpperArm`, `${side}LowerArm`);
      if (upper) this.#upper.set(side, upper);
      const fore = this.#chain(`${side}LowerArm`, `${side}Hand`, true);
      if (fore) this.#fore.set(side, fore);
    }
  }

  /** Osso do começo, o do meio (que o VRM não nomeia) e, se pedido, o do fim. */
  #chain(from: string, to: string, last = false): TwistChain | null {
    const humanoid = this.#vrm.humanoid;
    const a = humanoid.getRawBoneNode(from as never);
    const b = humanoid.getRawBoneNode(to as never);
    const middle = b?.parent;
    // Sem osso no meio, o modelo não tem como dividir a torção.
    if (!a || !b || !middle || middle === a || middle.parent !== a) return null;
    const root = this.#vrm.scene.getWorldQuaternion(new Quaternion()).invert();
    const rest = (node: Object3D) => ({
      node,
      parent: root
        .clone()
        .multiply(node.parent?.getWorldQuaternion(new Quaternion()) ?? new Quaternion()),
      rest: node.quaternion.clone(),
    });
    const axis = b
      .getWorldPosition(new Vector3())
      .sub(a.getWorldPosition(new Vector3()))
      .applyQuaternion(root)
      .normalize();
    const bones = [rest(a), rest(middle)];
    if (last) bones.push(rest(b));
    return { axis, bones, previous: 0, hinge: 0 };
  }

  /**
   * Prepara a postura a partir do repouso do pacote de sinais e devolve a pose de descanso:
   * a mesma do pacote, com as mãos juntas na altura da cintura, como fica um intérprete
   * entre uma frase e outra.
   */
  prepare(rest: Pose, volumes: readonly BodyVolume[]): Pose {
    this.#volumes = volumes;
    const correct = (name: string, angle: number, out: Quaternion) => {
      const original = rest.get(name) ?? IDENTITY;
      out.setFromAxisAngle(X, angle).multiply(original.clone().invert());
    };
    correct("neck", NECK_REST, this.#neck);
    correct("head", HEAD_REST, this.#head);
    const before = new Map<Object3D, Quaternion>();
    for (const name of Object.keys(this.#vrm.humanoid.humanBones)) {
      const node = this.#bone(name);
      if (node) before.set(node, node.quaternion.clone());
    }
    for (const [name, q] of rest) this.#bone(name)?.quaternion.copy(q);
    this.#vrm.scene.updateMatrixWorld(true);
    const pose: Pose = new Map([...rest].map(([name, q]) => [name, q.clone()]));
    if (foldHands(this.#bone, this.#vrm.scene, volumes, this.#scale)) {
      for (const side of SIDES) {
        for (const name of armBones(side)) {
          const node = this.#bone(name);
          if (node) pose.set(name, node.quaternion.clone());
        }
        this.#restWrist[side] = this.#bone(`${side}Hand`)?.getWorldPosition(new Vector3()) ?? null;
      }
    }
    for (const [node, q] of before) node.quaternion.copy(q);
    this.#vrm.scene.updateMatrixWorld(true);
    return pose;
  }

  #save(node: Object3D): void {
    if (!this.#saved.has(node)) this.#saved.set(node, node.quaternion.clone());
  }

  /**
   * Soma a camada à pose que já está nos ossos, antes dos contatos e das colisões. Devolve quanto
   * cada mão veio na direção da câmera para o braço ficar à vontade.
   */
  apply(dt: number, options: BodyOptions = {}): Partial<Record<HandSide, Vector3>> {
    const root = this.#vrm.scene;
    this.#time += dt;
    for (const side of SIDES) {
      for (const part of ["Shoulder", "UpperArm", "LowerArm", "Hand"]) {
        const node = this.#bone(side + part);
        if (node) this.#save(node);
      }
    }
    for (const name of ["spine", "chest", "upperChest", "neck", "head"]) {
      const node = this.#bone(name);
      if (node) this.#save(node);
    }
    root.updateMatrixWorld(true);
    for (const side of SIDES) this.#asSigned(side);
    this.#posture();
    this.#trunk(dt);
    // O cotovelo antes da clavícula: ela sobe com o braço que ficou, e não com o do sinal.
    this.#planArms(options);
    const moved = this.#easy.apply(this.#bone, dt, this.#scale, options.eye);
    for (const side of SIDES) this.#shoulder(side, dt);
    root.updateMatrixWorld(true);
    this.#waiting(dt);
    root.updateMatrixWorld(true);
    return moved;
  }

  /** Escolhe o cotovelo olhando a pose que vem daqui a um instante, e devolve os braços à de agora. */
  #planArms({ ahead, contacts, eye }: BodyOptions): void {
    const now = new Map<Object3D, Quaternion>();
    for (const side of ahead ? SIDES : []) {
      for (const part of ["Shoulder", "UpperArm", "LowerArm", "Hand"]) {
        const node = this.#bone(side + part);
        const next = ahead?.get(side + part);
        if (!node || !next) continue;
        now.set(node, node.quaternion.clone());
        node.quaternion.copy(next);
      }
    }
    const root = this.#vrm.scene;
    if (now.size) {
      root.updateMatrixWorld(true);
      for (const side of SIDES) this.#asSigned(side);
    }
    this.#easy.plan(this.#bone, {
      scale: this.#scale,
      busy: { left: this.#busy("left"), right: this.#busy("right") },
      gap: {
        left: handGap(this.#bone, "left", this.#volumes),
        right: handGap(this.#bone, "right", this.#volumes),
      },
      contacts,
      eye,
    });
    for (const [node, q] of now) node.quaternion.copy(q);
    if (now.size) root.updateMatrixWorld(true);
  }

  /** Leva a mão para onde o sinal a pôs, no tamanho de braço em que ele foi acertado. */
  #asSigned(side: HandSide): void {
    const at = (part: string) => this.#bone(side + part)?.getWorldPosition(new Vector3());
    const [shoulder, elbow, wrist] = [at("UpperArm"), at("LowerArm"), at("Hand")];
    if (!shoulder || !elbow || !wrist) return;
    const target = shoulder
      .clone()
      .addScaledVector(elbow.clone().sub(shoulder), SIGNED_UPPER)
      .addScaledVector(wrist.sub(elbow), SIGNED_FORE);
    solveArm(this.#bone, side, target);
  }

  /** Quanto cada mão está longe do descanso (0 parada, 1 sinalizando). */
  #busy(side: HandSide): number {
    const wrist = this.#bone(`${side}Hand`)?.getWorldPosition(new Vector3());
    const rest = this.#restWrist[side];
    if (!wrist || !rest) return 1;
    return smooth(REST_NEAR, REST_FAR, wrist.distanceTo(rest) / this.#scale);
  }

  /** A mão que espera relaxa, encosta na barriga e se ajeita de vez em quando. */
  #waiting(dt: number): void {
    const busy = { left: this.#busy("left"), right: this.#busy("right") };
    for (const side of SIDES) {
      const other = side === "left" ? "right" : "left";
      const now = this.#loose[side].step((1 - busy[side]) * busy[other], dt);
      const hand = this.#bone(`${side}Hand`);
      if (!hand || now.weight < 0.01) continue;
      const w = now.weight;
      const sign = side === "left" ? 1 : -1;
      const world = hand.getWorldQuaternion(new Quaternion());
      const shift = LOOSE_SHIFT.clone();
      shift.x = sign * (shift.x + now.across);
      shift.y += now.height;
      solveArm(
        this.#bone,
        side,
        hand.getWorldPosition(new Vector3()).addScaledVector(shift, w * this.#scale),
      );
      // Os dedos apontam um pouco para o corpo, acompanhando a barriga.
      const turn = new Quaternion().setFromEuler(
        new Euler(w * now.pitch, sign * w * (LOOSE_TURN + now.roll), sign * w * now.roll, "YXZ"),
      );
      const parent = hand.parent?.getWorldQuaternion(new Quaternion()) ?? new Quaternion();
      hand.quaternion.copy(parent.invert().multiply(turn.multiply(world)));
      ["Index", "Middle", "Ring", "Little"].forEach((finger, i) => {
        ["Proximal", "Intermediate", "Distal"].forEach((joint, k) => {
          const node = this.#bone(side + finger + joint);
          if (!node) return;
          this.#save(node);
          // Cada dedo respira no próprio tempo.
          const alive = 0.12 * drift(this.#time + 7 * i, 0.83 + 0.11 * i, 1.61, 0.37);
          const angle = (LOOSE_CURL[i]?.[k] ?? 0) * DEG * w * (now.curl + alive);
          node.quaternion.multiply(turnBy(Z, -sign * angle));
        });
      });
      for (const [joint, degrees] of [
        ["ThumbProximal", 9],
        ["ThumbDistal", 14],
      ] as const) {
        const node = this.#bone(side + joint);
        if (!node) continue;
        this.#save(node);
        node.quaternion.multiply(turnBy(Y, sign * degrees * DEG * w * now.curl));
      }
    }
  }

  /**
   * Levanta a cabeça, que no pacote vem jogada para a frente. A mão que está perto do rosto
   * anda junto: "na altura da boca" continua na altura da boca.
   */
  #posture(): void {
    const neck = this.#bone("neck");
    const head = this.#bone("head");
    const chest = this.#bone("upperChest") ?? this.#bone("chest");
    if (!neck || !head || !chest) return;
    const before = head.matrixWorld.clone();
    const center = new Vector3(0, 0.03, 0.09).multiplyScalar(this.#scale).applyMatrix4(before);
    neck.quaternion.premultiply(this.#neck);
    head.quaternion.premultiply(this.#head);
    neck.updateMatrixWorld(true);
    const change = head.matrixWorld.clone().multiply(before.invert());
    for (const side of SIDES) {
      const hand = this.#bone(`${side}Hand`);
      const middle = this.#bone(`${side}MiddleProximal`);
      if (!hand || !middle) continue;
      const wrist = hand.getWorldPosition(new Vector3());
      const palm = wrist.clone().lerp(middle.getWorldPosition(new Vector3()), 0.8);
      const near = 1 - smooth(FACE_NEAR, FACE_FAR, palm.distanceTo(center) / this.#scale);
      if (near <= 0.001) continue;
      const moved = wrist.clone().applyMatrix4(change);
      solveArm(this.#bone, side, wrist.lerp(moved, near));
    }
  }

  /** Tronco: gira de leve para o lado das mãos, com atraso, e nunca fica imóvel. */
  #trunk(dt: number): void {
    const t = this.#time;
    let sum = 0;
    let weight = 0;
    let lean = 0;
    let reach = 0;
    for (const side of SIDES) {
      const wrist = this.#bone(`${side}Hand`)?.getWorldPosition(new Vector3());
      const shoulder = this.#bone(`${side}UpperArm`)?.getWorldPosition(new Vector3());
      const rest = this.#restWrist[side];
      if (!wrist || !shoulder) continue;
      const active = rest ? smooth(0.06, 0.3, wrist.distanceTo(rest) / this.#scale) : 1;
      sum += active * wrist.x;
      weight += active;
      const high = smooth(-0.25, 0.25, (wrist.y - shoulder.y) / this.#scale);
      lean += (side === "right" ? -1 : 1) * active * high;
      const away = Math.max(0, Math.abs(wrist.x) / this.#scale - REACH_FREE);
      reach += active * Math.sign(wrist.x) * away;
    }
    const side = weight > 0 ? sum / Math.max(1, weight) / this.#scale : 0;
    const yaw =
      this.#yaw.step(clamp(side * TRUNK_YAW, TRUNK_YAW_MAX), dt) +
      0.7 * DEG * drift(t, 0.41, 0.93, 0.23);
    const roll = this.#roll.step(lean * TRUNK_ROLL, dt) + 0.5 * DEG * drift(t, 0.33, 0.71, 0.19);
    this.#stand(roll, this.#balance.step(reach, dt), dt);
    const turn = (name: string, x: number, y: number, z: number) => {
      this.#bone(name)?.quaternion.multiply(
        new Quaternion().setFromEuler(new Euler(x, y, z, "YXZ")),
      );
    };
    for (const [name, share] of SPINE_SHARE) turn(name, 0, yaw * share, roll * share);
    const steady = HEAD_STEADY / 2;
    const nod = 0.7 * DEG * drift(t, 0.61, 1.37, 0.27);
    const look = 1.1 * DEG * drift(t, 0.37, 0.83, 0.17);
    turn("neck", nod * 0.5, look * 0.5 - yaw * steady, -roll * steady);
    turn(
      "head",
      nod * 0.5,
      look * 0.5 - yaw * steady,
      0.6 * DEG * drift(t, 0.29, 0.67, 0.13) - roll * steady,
    );
    this.#vrm.scene.updateMatrixWorld(true);
  }

  /** O quadril anda pouco, mas anda: parado, o corpo parecia fincado numa base. */
  #stand(roll: number, reach: number, dt: number): void {
    const hips = this.#bone("hips");
    if (!hips || !this.#hips) return;
    this.#nextFoot -= dt;
    if (this.#nextFoot <= 0) {
      this.#nextFoot = SHIFT_EVERY + Math.random() * SHIFT_SPREAD;
      this.#foot = (this.#foot > 0 ? -1 : 1) * (0.5 + 0.5 * Math.random());
    }
    const t = this.#time;
    const side =
      HIPS_SHIFT * this.#weight.step(this.#foot, dt) +
      HIPS_SWAY * drift(t, 0.47, 1.03, 0.29) +
      HIPS_COUNTER * roll -
      HIPS_REACH * reach;
    const up = -0.0012 * Math.abs(this.#weight.value) + 0.0008 * drift(t, 0.59, 1.21, 0.31);
    hips.position.copy(this.#hips).add(new Vector3(side, up, 0).multiplyScalar(this.#scale));
  }

  /** Clavícula: sobe e avança com o braço. A mão volta para onde o sinal a pôs. */
  #shoulder(side: HandSide, dt: number): void {
    const shoulder = this.#bone(`${side}Shoulder`);
    const upper = this.#bone(`${side}UpperArm`);
    const lower = this.#bone(`${side}LowerArm`);
    const hand = this.#bone(`${side}Hand`);
    const chest = shoulder?.parent;
    if (!shoulder || !upper || !lower || !hand || !chest) return;
    const wrist = hand.getWorldPosition(new Vector3());
    const direction = lower
      .getWorldPosition(new Vector3())
      .sub(upper.getWorldPosition(new Vector3()))
      .normalize()
      .applyQuaternion(chest.getWorldQuaternion(new Quaternion()).invert());
    const raised = Math.acos(clamp(-direction.y, 1));
    const lift = this.#lift[side].step(
      CLAVICLE_FULL * Math.max(0, (raised - CLAVICLE_START) / (Math.PI - CLAVICLE_START)) ** 0.9,
      dt,
    );
    const reach = this.#reach[side].step(CLAVICLE_FORWARD * Math.max(0, direction.z), dt);
    if (lift < 1e-3 && reach < 1e-3) return;
    const sign = side === "left" ? 1 : -1;
    const world = upper.getWorldQuaternion(new Quaternion());
    shoulder.quaternion.premultiply(
      new Quaternion().setFromEuler(new Euler(0, -sign * reach, sign * lift, "YXZ")),
    );
    shoulder.updateMatrixWorld(true);
    upper.quaternion.copy(shoulder.getWorldQuaternion(new Quaternion()).invert()).multiply(world);
    upper.updateMatrixWorld(true);
    solveArm(this.#bone, side, wrist);
  }

  /**
   * Depois de `vrm.update`: divide a torção pelos ossos de apoio do braço e do antebraço.
   * O osso do fim da cadeia fica onde estava, então a mão não muda.
   */
  spreadTwist(): void {
    for (const side of SIDES) {
      const upper = this.#upper.get(side);
      const arm = this.#bone(`${side}UpperArm`);
      if (upper && arm) {
        const angle = this.#continuous(upper, twistAngle(arm.quaternion, upper.axis));
        const swing = arm.quaternion.clone().multiply(turnBy(upper.axis, -angle));
        this.#write(upper, 0, swing.multiply(turnBy(upper.axis, angle * UPPER_TWIST)));
        this.#write(upper, 1, turnBy(upper.axis, angle * (1 - UPPER_TWIST)));
      }
      const fore = this.#fore.get(side);
      const lower = this.#bone(`${side}LowerArm`);
      const hand = this.#bone(`${side}Hand`);
      if (!fore || !lower || !hand) continue;
      const elbow = twistAngle(lower.quaternion, fore.axis);
      const wrist = twistAngle(hand.quaternion, fore.axis);
      const swing = lower.quaternion.clone().multiply(turnBy(fore.axis, -elbow));
      const bend = turnBy(fore.axis, -wrist).multiply(hand.quaternion);
      const hinge = this.#hinge(fore, swing);
      const total = this.#continuous(fore, elbow + wrist - hinge);
      this.#write(fore, 0, swing.multiply(turnBy(fore.axis, hinge + total * FOREARM_TWIST)));
      this.#write(fore, 1, turnBy(fore.axis, total * (FOREARM_MIDDLE_TWIST - FOREARM_TWIST)));
      this.#write(fore, 2, turnBy(fore.axis, total * (1 - FOREARM_MIDDLE_TWIST)).multiply(bend));
    }
  }

  /**
   * Para onde está virada a dobradiça do cotovelo, em volta do antebraço (rad). Os sinais do
   * pacote dobram o braço em qualquer eixo; o de gente dobra num só, e o osso da ponta, a manga e
   * a pele junto dela seguem esse eixo.
   */
  #hinge(chain: TwistChain, swing: Quaternion): number {
    const fore = chain.axis.clone().applyQuaternion(swing);
    const axis = chain.axis.clone().cross(fore);
    const clear = smooth(HINGE_LOST, HINGE_CLEAR, axis.length());
    if (clear <= 0) return chain.hinge;
    axis.normalize();
    // Na pose T o antebraço dobra para a frente.
    const base = chain.axis.clone().cross(Z);
    const angle = Math.atan2(base.clone().cross(axis).dot(chain.axis), base.dot(axis));
    let change = angle - chain.hinge;
    change -= 2 * Math.PI * Math.round(change / (2 * Math.PI));
    chain.hinge += change * clear;
    return chain.hinge;
  }

  /** Evita que a torção pule uma volta inteira perto de 180 graus. */
  #continuous(chain: TwistChain, angle: number): number {
    let best = angle;
    for (const turn of [-2 * Math.PI, 2 * Math.PI]) {
      const other = angle + turn;
      // Só vale continuar pela volta de fora enquanto o corpo ainda aguenta.
      if (
        Math.abs(other) < 1.2 * Math.PI &&
        Math.abs(other - chain.previous) < Math.abs(best - chain.previous)
      ) {
        best = other;
      }
    }
    chain.previous = best;
    return best;
  }

  /** Escreve no osso da malha uma rotação dada nos eixos do modelo em pose T. */
  #write(chain: TwistChain, index: number, rotation: Quaternion): void {
    const bone = chain.bones[index];
    if (!bone) return;
    bone.node.quaternion
      .copy(bone.parent)
      .invert()
      .multiply(rotation)
      .multiply(bone.parent)
      .multiply(bone.rest);
  }

  /** Devolve aos ossos a pose do sinal: a camada não se acumula de um quadro para o outro. */
  restore(): void {
    for (const [node, q] of this.#saved) node.quaternion.copy(q);
    this.#saved.clear();
  }
}

function clamp(x: number, limit: number): number {
  return Math.min(limit, Math.max(-limit, x));
}

function turnBy(axis: Vector3, angle: number): Quaternion {
  return new Quaternion().setFromAxisAngle(axis, angle);
}

/** Orientação de mundo de uma mão, pela direção dos dedos e pela do dorso. */
function handRotation(side: HandSide, fingers: Vector3, back: Vector3): Quaternion {
  const x = fingers.clone().normalize();
  if (side === "right") x.negate();
  const y = back.clone().addScaledVector(x, -back.dot(x)).normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, x.clone().cross(y)));
}

/** Quanto fechar os dedos entre si no descanso, por dedo (graus): o modelo nasce com eles abertos. */
const REST_CLOSE = 4.5;

/** Curvatura de descanso dos dedos (graus): base, meio e ponta, do indicador ao mínimo. */
const REST_CURL: Record<HandSide, Array<[number, number, number]>> = {
  // A de trás fica quase reta, com os dedos soltos.
  left: [
    [14, 20, 10],
    [18, 24, 12],
    [22, 28, 14],
    [26, 30, 16],
  ],
  // A da frente abraça a de trás, sem entrar nela.
  right: [
    [11, 18, 11],
    [17, 24, 13],
    [23, 30, 16],
    [28, 34, 18],
  ],
};

/** Põe as mãos uma sobre a outra na altura da cintura, por fora da roupa. */
function foldHands(
  bone: BoneLookup,
  root: Object3D,
  volumes: readonly BodyVolume[],
  scale: number,
): boolean {
  const spine = bone("spine") ?? bone("hips");
  if (!spine) return false;
  const base = spine.getWorldPosition(new Vector3());
  const setWorld = (node: Object3D, world: Quaternion) => {
    const parent = node.parent?.getWorldQuaternion(new Quaternion()) ?? new Quaternion();
    node.quaternion.copy(parent.invert().multiply(world));
    node.updateMatrixWorld(true);
  };
  for (const side of SIDES) {
    const sign = side === "left" ? 1 : -1;
    const upper = bone(`${side}UpperArm`);
    const lower = bone(`${side}LowerArm`);
    const hand = bone(`${side}Hand`);
    if (!upper || !lower || !hand) return false;
    const out = new Vector3(sign, 0, 0);
    const down = new Vector3(sign * 0.24, -0.96, -0.16).normalize();
    const forward = new Vector3(-sign * 0.67, -0.24, 0.7).normalize();
    const upperWorld = new Quaternion().setFromUnitVectors(out, down);
    setWorld(upper, upperWorld);
    setWorld(lower, new Quaternion().setFromUnitVectors(down, forward).multiply(upperWorld));
    // A mão de trás fica atrás do punho da outra, com folga: uma dentro da outra, a correção das
    // colisões empurrava a de trás para fora a cada respiração, e ela passeava 5 cm pela barriga.
    const front = side === "right";
    // Os dedos primeiro: as colisões medem a mão já com a forma dela.
    const curls = REST_CURL[side];
    ["Index", "Middle", "Ring", "Little"].forEach((finger, i) => {
      ["Proximal", "Intermediate", "Distal"].forEach((joint, k) => {
        const node = bone(side + finger + joint);
        const angle = -sign * (curls[i]?.[k] ?? 0) * DEG;
        const spread = k === 0 ? -sign * (1.5 - i) * REST_CLOSE * DEG : 0;
        node?.quaternion.setFromEuler(new Euler(0, -spread, angle, "ZYX"));
      });
    });
    bone(`${side}ThumbMetacarpal`)?.quaternion.setFromEuler(
      new Euler(0, sign * 14 * DEG, -sign * 12 * DEG),
    );
    bone(`${side}ThumbProximal`)?.quaternion.setFromEuler(new Euler(0, sign * 8 * DEG, 0));
    bone(`${side}ThumbDistal`)?.quaternion.setFromEuler(new Euler(0, sign * 10 * DEG, 0));
    solveArm(
      bone,
      side,
      new Vector3(
        base.x + sign * (front ? 0.068 : 0.107) * scale,
        base.y + (front ? 0.1 : 0.084) * scale,
        base.z + (front ? 0.262 : 0.207) * scale,
      ),
    );
    // O cotovelo fica junto do corpo, um pouco para trás; o antebraço desce até a mão e o punho
    // quase não dobra, como em quem espera de pé.
    swivel(upper, lower, hand, new Vector3(sign * 0.23, -0.97, -0.15));
    setWorld(
      hand,
      handRotation(
        side,
        new Vector3(-sign * 0.86, front ? -0.4 : -0.36, front ? 0.3 : 0.22),
        new Vector3(sign * 0.25, front ? 0.36 : 0.26, 1),
      ),
    );
  }
  root.updateMatrixWorld(true);
  if (volumes.length)
    resolveCollisions(
      bone,
      root,
      volumes.filter((v) => v.kind === "sliced"),
    );
  return true;
}
