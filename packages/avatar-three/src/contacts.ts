import { type Object3D, Quaternion, Vector3 } from "three";

export type HandSide = "left" | "right";
/** Referenciais dos contatos: rosto (olhos), peito (base do pescoço) e a outra mão. */
export type ContactAnchor = "face" | "chest" | "hand";
export type HandPoint = "wrist" | "palm" | "indexTip" | "middleTip" | "thumbTip";

/**
 * Onde o ponto `point` da mão deve ficar: `offset` está no referencial da âncora e na
 * escala dela (distância entre os olhos, largura dos ombros ou comprimento da mão).
 */
export interface ContactSample {
  side: HandSide;
  anchor: ContactAnchor;
  point: HandPoint;
  /** Ponto da outra mão, quando a âncora é `hand`. */
  other?: HandPoint;
  offset: Vector3;
  weight: number;
}

/** Busca um osso humanoide normalizado do VRM (rotação de repouso identidade). */
export type BoneLookup = (name: string) => Object3D | null | undefined;

/** Um limite que freia: até `free` passa inteiro; daí em diante, sem passar de `most` (m). */
export interface Brake {
  free: number;
  most: number;
}

export interface ContactOptions {
  /**
   * Quanto cada toque pode puxar o punho. No meio do caminho a mão ainda está longe do alvo:
   * puxada pela distância inteira, ela dava uma volta e o cotovelo pulava.
   */
  pull: Brake;
  /**
   * Recebe o deslocamento pedido e a distância do punho ao ombro (m), e devolve o deslocamento
   * deste quadro.
   */
  ease?: (side: HandSide, shift: Vector3, reach: number) => Vector3;
  /** Recebe o que falta para um toque chegar ao alvo, e devolve o que vale neste quadro. */
  letGo?: (contact: ContactSample, missing: Vector3) => Vector3;
  /** Quanto cada mão já saiu do lugar do sinal (m): o alvo no corpo anda junto. */
  moved?: Partial<Record<HandSide, Vector3>>;
}

export const DEFAULT_CONTACT_OPTIONS: ContactOptions = { pull: { free: 0.06, most: 0.1 } };

export interface ContactReport {
  /** Deslocamento pedido para cada punho, em metros. */
  shift: Record<HandSide, number>;
  /** Distância que sobrou entre cada ponto e o alvo, na escala da âncora. */
  residuals: Array<{ contact: ContactSample; before: number; after: number }>;
}

/** Comprimento da falange distal em relação à anterior (o VRM não tem osso na ponta). */
const TIP_RATIO = 0.8;
const SIDES: HandSide[] = ["left", "right"];
/** O cotovelo dobra até uns 150 graus: entre braço e antebraço sobra este ângulo (rad). */
const ELBOW_SHUT = 0.56;
/** ... e chega nesse limite aos poucos, nestes metros entre o punho e o ombro. */
const SHUT_SOFTLY = 0.03;

function pos(bone: BoneLookup, name: string): Vector3 | null {
  const node = bone(name);
  return node ? node.getWorldPosition(new Vector3()) : null;
}

function tip(bone: BoneLookup, side: HandSide, finger: string, prev: string): Vector3 | null {
  const distal = pos(bone, `${side}${finger}Distal`);
  const before = pos(bone, `${side}${finger}${prev}`);
  if (!distal || !before) return null;
  return distal.clone().add(distal.clone().sub(before).multiplyScalar(TIP_RATIO));
}

/** Posição atual de um ponto da mão do avatar (mesma definição do conversor). */
export function handPoint(bone: BoneLookup, side: HandSide, point: HandPoint): Vector3 | null {
  switch (point) {
    case "wrist":
      return pos(bone, `${side}Hand`);
    case "palm": {
      const wrist = pos(bone, `${side}Hand`);
      const base = pos(bone, `${side}MiddleProximal`);
      return wrist && base ? wrist.add(base).multiplyScalar(0.5) : null;
    }
    case "indexTip":
      return tip(bone, side, "Index", "Intermediate");
    case "middleTip":
      return tip(bone, side, "Middle", "Intermediate");
    case "thumbTip":
      return tip(bone, side, "Thumb", "Proximal");
  }
}

/**
 * Do punho à ponta do dedo médio, com a mão aberta: é a medida em que o conversor gravou a
 * distância entre as mãos. Medida na pose, encolhia com os dedos fechados e juntava as mãos.
 */
export function handLength(bone: BoneLookup, side: HandSide): number {
  const joints = ["Hand", "MiddleProximal", "MiddleIntermediate", "MiddleDistal"].map((name) =>
    pos(bone, `${side}${name}`),
  );
  let [length, last] = [0, 0];
  for (let i = 1; i < joints.length; i++) {
    const [from, to] = [joints[i - 1], joints[i]];
    if (!from || !to) return 0;
    last = from.distanceTo(to);
    length += last;
  }
  return length + last * TIP_RATIO;
}

interface AnchorFrame {
  origin: Vector3;
  rotation: Quaternion;
  scale: number;
}

function anchorFrame(bone: BoneLookup, contact: ContactSample): AnchorFrame | null {
  const chestNode = bone("upperChest") ?? bone("chest");
  if (contact.anchor === "face") {
    const left = pos(bone, "leftEye");
    const right = pos(bone, "rightEye");
    const head = bone("head");
    if (!left || !right || !head) return null;
    return {
      origin: left.clone().add(right).multiplyScalar(0.5),
      rotation: head.getWorldQuaternion(new Quaternion()),
      scale: left.distanceTo(right),
    };
  }
  if (!chestNode) return null;
  const rotation = chestNode.getWorldQuaternion(new Quaternion());
  if (contact.anchor === "chest") {
    const neck = pos(bone, "neck");
    const left = pos(bone, "leftUpperArm");
    const right = pos(bone, "rightUpperArm");
    if (!neck || !left || !right) return null;
    return { origin: neck, rotation, scale: left.distanceTo(right) };
  }
  const other: HandSide = contact.side === "left" ? "right" : "left";
  const origin = handPoint(bone, other, contact.other ?? contact.point);
  const scale = handLength(bone, contact.side);
  return origin && scale ? { origin, rotation, scale } : null;
}

function targetOf(frame: AnchorFrame, contact: ContactSample): Vector3 {
  return contact.offset
    .clone()
    .multiplyScalar(frame.scale)
    .applyQuaternion(frame.rotation)
    .add(frame.origin);
}

/** Aplica a rotação `rotation` (em coordenadas de mundo) ao nó, mantendo o pai. */
export function rotateWorld(node: Object3D, rotation: Quaternion): void {
  const parent = node.parent?.getWorldQuaternion(new Quaternion()) ?? new Quaternion();
  node.quaternion
    .premultiply(parent)
    .premultiply(rotation)
    .premultiply(parent.invert())
    .normalize();
  node.updateMatrixWorld(true);
}

/** `value` dentro do limite, sem quina. */
export function softly(value: number, { free, most }: Brake): number {
  const room = most - free;
  return value <= free ? value : free + room * (1 - Math.exp((free - value) / room));
}

/** O maior dos dois, sem quina: perto do limite, a mão freia em vez de parar de repente. */
function notBelow(value: number, limit: number): number {
  const past = value - limit;
  if (past >= SHUT_SOFTLY) return value;
  return limit + Math.max(0, past + SHUT_SOFTLY) ** 2 / (4 * SHUT_SOFTLY);
}

/**
 * IK analítico de dois ossos (braço e antebraço) que leva o punho a `target`. O cotovelo
 * fica no plano em que já estava e a mão mantém a orientação de mundo da pose original.
 */
export function solveArm(bone: BoneLookup, side: HandSide, target: Vector3): boolean {
  const upper = bone(`${side}UpperArm`);
  const lower = bone(`${side}LowerArm`);
  const hand = bone(`${side}Hand`);
  if (!upper || !lower || !hand) return false;
  const a = upper.getWorldPosition(new Vector3());
  const b = lower.getWorldPosition(new Vector3());
  const c = hand.getWorldPosition(new Vector3());
  const handWorld = hand.getWorldQuaternion(new Quaternion());
  const lab = a.distanceTo(b);
  const lbc = b.distanceTo(c);
  const closest = Math.sqrt(lab * lab + lbc * lbc - 2 * lab * lbc * Math.cos(ELBOW_SHUT));
  const lat = Math.min(lab + lbc - 1e-4, notBelow(a.distanceTo(target), closest));

  // 1. Dobra o cotovelo até a distância ombro–punho ficar certa.
  const ba = a.clone().sub(b).normalize();
  const bc = c.clone().sub(b).normalize();
  const current = Math.acos(Math.min(1, Math.max(-1, ba.dot(bc))));
  const wanted = Math.acos(
    Math.min(1, Math.max(-1, (lab * lab + lbc * lbc - lat * lat) / (2 * lab * lbc))),
  );
  let axis = ba.clone().cross(bc);
  if (axis.lengthSq() < 1e-8) {
    // Braço esticado: dobra o antebraço para a frente (+Z), como um cotovelo natural.
    axis = new Vector3(0, 0, 1).cross(c.clone().sub(a));
  }
  axis.normalize();
  rotateWorld(lower, new Quaternion().setFromAxisAngle(axis, wanted - current));

  // 2. Gira o braço para o punho apontar para o alvo.
  const reached = hand.getWorldPosition(new Vector3()).sub(a).normalize();
  const desired = target.clone().sub(a).normalize();
  rotateWorld(upper, new Quaternion().setFromUnitVectors(reached, desired));

  // 3. Devolve à mão a orientação que ela tinha.
  const parent = lower.getWorldQuaternion(new Quaternion());
  hand.quaternion.copy(parent.invert().multiply(handWorld));
  hand.updateMatrixWorld(true);
  return true;
}

/** Gira o cotovelo em volta da linha do ombro ao punho até ele apontar para `toward`. */
export function swivel(upper: Object3D, lower: Object3D, hand: Object3D, toward: Vector3): void {
  const shoulder = upper.getWorldPosition(new Vector3());
  const line = hand.getWorldPosition(new Vector3()).sub(shoulder).normalize();
  const across = (v: Vector3) => v.addScaledVector(line, -v.dot(line)).normalize();
  const now = across(lower.getWorldPosition(new Vector3()).sub(shoulder));
  const wanted = across(toward.clone());
  rotateWorld(upper, new Quaternion().setFromUnitVectors(now, wanted));
}

/** Em quanto tempo um toque que passou deixa de contar (s). */
const FORGET = 0.6;
/** Quando a mão volta a tocar, quanto da diferença ela recupera em 1/60 s. */
const REGRIP = 0.18;
/** ... e em quanto tempo ela volta a acompanhar o toque de perto (s). */
const FIRM_AGAIN = 0.25;

/**
 * Ao soltar, a mão vai embora com a correção que tinha no toque, e ela some aos poucos. Puxada
 * até o fim para o ponto que está deixando, a mão ficava presa e saía num arranco.
 */
export class LettingGo {
  readonly #touches = new Map<
    string,
    { missing: Vector3; weight: number; peak: number; seen: number; follow: number }
  >();
  #frame = 0;
  #dt = 1 / 60;

  /** Um quadro novo: esquece os toques que não existem mais. */
  next(dt: number): void {
    this.#frame += 1;
    this.#dt = dt;
    for (const [kind, touch] of this.#touches) {
      if (touch.seen < this.#frame - 1) this.#touches.delete(kind);
    }
  }

  step({ side, anchor, point, other, weight }: ContactSample, missing: Vector3): Vector3 {
    const kind = `${side} ${anchor} ${point} ${other ?? ""}`;
    const touch = this.#touches.get(kind) ?? {
      missing: missing.clone(),
      weight: 0,
      peak: 0,
      seen: 0,
      follow: 1,
    };
    this.#touches.set(kind, touch);
    touch.seen = this.#frame;
    touch.peak = Math.max(weight, touch.peak * Math.exp(-this.#dt / FORGET));
    // Com o toque inteiro vale a distância de agora; quanto mais solto, mais vale a guardada.
    const firm = (weight / Math.max(touch.peak, 1e-6)) ** 8;
    const wanted = weight >= touch.weight ? Math.max(firm, REGRIP) : firm;
    // Segurar de novo é aos poucos: de um quadro para o outro, a mão pulava 3 cm até o toque.
    touch.follow = Math.min(wanted, touch.follow + this.#dt / FIRM_AGAIN);
    touch.weight = weight;
    return touch.missing.lerp(missing, 1 - (1 - touch.follow) ** (60 * this.#dt)).clone();
  }
}

/**
 * Corrige a pose para os contatos: calcula, para cada mão, quanto o punho precisa andar
 * para cada ponto chegar ao alvo (média ponderada pelos pesos) e resolve o braço com IK.
 * Quando as duas mãos se tocam, cada uma anda metade do caminho.
 */
export function applyContacts(
  bone: BoneLookup,
  root: Object3D,
  contacts: readonly ContactSample[],
  options: Partial<ContactOptions> = {},
): ContactReport {
  const { pull, ease, letGo, moved } = { ...DEFAULT_CONTACT_OPTIONS, ...options };
  const report: ContactReport = { shift: { left: 0, right: 0 }, residuals: [] };
  if (contacts.length === 0 && !ease) return report;
  root.updateMatrixWorld(true);

  const mutual = new Set(
    SIDES.filter((side) => contacts.some((c) => c.side === side && c.anchor === "hand")),
  );
  const aim = (frame: AnchorFrame, contact: ContactSample) => {
    const shift = contact.anchor === "hand" ? undefined : moved?.[contact.side];
    const target = targetOf(frame, contact);
    return shift ? target.add(shift) : target;
  };
  const shifts = new Map<HandSide, Vector3>();
  const measured: Array<{ contact: ContactSample; target: Vector3; frame: AnchorFrame }> = [];
  for (const side of SIDES) {
    const own = contacts.filter((c) => c.side === side);
    if (own.length === 0) continue;
    const sum = new Vector3();
    let total = 0;
    for (const contact of own) {
      const frame = anchorFrame(bone, contact);
      const point = handPoint(bone, side, contact.point);
      if (!frame || !point) continue;
      const target = aim(frame, contact);
      const missing = target.clone().sub(point);
      const delta = letGo ? letGo(contact, missing) : missing;
      if (contact.anchor === "hand" && mutual.size === 2) delta.multiplyScalar(0.5);
      delta.setLength(softly(delta.length(), pull));
      sum.addScaledVector(delta, contact.weight);
      total += contact.weight;
      measured.push({ contact, target, frame });
    }
    if (total === 0) continue;
    // Pesos somando mais que 1 viram média; menos que 1 deixam parte da pose original.
    shifts.set(side, sum.divideScalar(Math.max(1, total)));
  }

  const before = measured.map(({ contact, target, frame }) => {
    const point = handPoint(bone, contact.side, contact.point);
    return point ? point.distanceTo(target) / frame.scale : 0;
  });
  for (const side of SIDES) {
    const asked = shifts.get(side) ?? new Vector3();
    const wrist = pos(bone, `${side}Hand`);
    const shoulder = pos(bone, `${side}UpperArm`);
    if (!wrist || !shoulder) continue;
    const shift = ease ? ease(side, asked, wrist.distanceTo(shoulder)) : asked;
    if (shift.lengthSq() < 1e-10) continue;
    solveArm(bone, side, wrist.add(shift));
    report.shift[side] = shift.length();
  }
  root.updateMatrixWorld(true);
  measured.forEach(({ contact, frame }, i) => {
    // O alvo da outra mão também andou: recalcula com a pose final.
    const target = aim(anchorFrame(bone, contact) ?? frame, contact);
    const point = handPoint(bone, contact.side, contact.point);
    report.residuals.push({
      contact,
      before: before[i] ?? 0,
      after: point ? point.distanceTo(target) / frame.scale : 0,
    });
  });
  return report;
}
