import { type VRM, VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";
import {
  MathUtils,
  type Mesh,
  NeutralToneMapping,
  Object3D,
  PCFShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  type SkinnedMesh,
  Timer,
  Vector3,
  WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { drift, LivingBody } from "./body";
import {
  type BodySample,
  type BodyVolume,
  type CollisionReport,
  fitBodyVolumes,
  resolveCollisions,
  SteadyHands,
} from "./collision";
import {
  applyContacts,
  type BoneLookup,
  type ContactOptions,
  type ContactReport,
  type ContactSample,
} from "./contacts";
import { Fist, fitFingers, keepFingersOut } from "./fingers";
import { MotionFlow } from "./flow";
import { FrameKeeper, type Framing } from "./framing";
import { addStudioLights, dressMesh, dressShirt, dyeClothes, Finish, takeArms } from "./look";
import { Person, type PersonSource, readPerson } from "./person";
import { HandShade, livingShade } from "./shade";
import type { Pose } from "./sign-pack";
import type { AvatarStage } from "./vrm-renderer";

export interface ThreeVrmStageOptions {
  canvas: HTMLCanvasElement;
  /** URL do modelo `.vrm`. */
  avatarUrl: string;
  /**
   * Cor de fundo (CSS). `null` ou `"transparent"` deixam o canvas transparente, para
   * desenhar o avatar por cima de outra coisa (overlay do OBS, por exemplo).
   */
  background?: string | null;
  /** Piscadas automáticas (só se o modelo tiver a expressão `blink`). */
  autoBlink?: boolean;
  /** Tira as mãos e os antebraços de dentro do corpo (padrão: sim). */
  collisions?: boolean;
  /** Tronco, ombros e postura de gente em volta do sinal (padrão: sim). */
  living?: boolean;
  /** Sem suavização, reflexos nem luzes: para computador sem placa de vídeo. */
  light?: boolean;
  /** Cor da roupa (CSS). `null` mantém a do modelo. */
  clothes?: string | null;
  /** Aviso escrito na base da janela ("Tradução automática"). `null` tira. */
  notice?: string | null;
  /** Desenha maior e reduz, para a borda ficar macia como a de uma câmera (1 desliga). */
  supersample?: number;
  /** Diz se este quadro deve ser desenhado; a pose anda do mesmo jeito. */
  shouldDraw?: (canvas: HTMLCanvasElement) => boolean;
  /** Chamado logo depois de cada quadro desenhado, com o conteúdo ainda no canvas. */
  onFrame?: (canvas: HTMLCanvasElement) => void;
}

/**
 * Enquadramento de janela de Libras: da cintura para cima, com folga para os braços.
 * Medido nos 23 mil sinais do pacote: 99% ficam a menos de 52 cm do centro e abaixo de
 * 1,78 m. Valores em metros, a partir da cabeça e do quadril.
 */
const FRAME_ABOVE_HEAD = 0.277;
const FRAME_ABOVE_HIPS = -0.008;
const FRAME_WIDTH = 1.1;
/** Espaço embaixo da mão que descansa; com aviso na base, maior: ele nunca fica sobre as mãos (m). */
const FRAME_BELOW = 0.036;
const FRAME_NOTICE = 0.065;
/** Lente de 85 mm em quadro cheio: perto demais, o rosto e as mãos deformam. */
const FIELD_OF_VIEW = 16;

/** Quanto aproximar as pernas, em radianos: o modelo nasce de pernas abertas. */
const LEG_CLOSE = 0.17;

/** Chance de o olhar acompanhar a mão, em cada mudança de olhar com a mão no alto. */
const GLANCE_CHANCE = 0.34;

/** Piscadas de quem está conversando: umas 22 por minuto, em média. */
const BLINK_MIN = 1.4;
const BLINK_SPREAD = 2.7;
/** Fechar é mais rápido que abrir (s). */
const BLINK_CLOSE = 0.075;
const BLINK_HOLD = 0.04;
const BLINK_OPEN = 0.16;
/**
 * No modelo do programa as pálpebras se encontram com este peso. Passar daí punha a de cima por
 * dentro da de baixo. Nos outros modelos VRM, olho fechado é o peso inteiro.
 */
const LIDS_MEET = 0.68;

/** Palco three.js: carrega o VRM, enquadra o espaço de sinalização e desenha. */
export class ThreeVrmStage implements AvatarStage {
  readonly #options: ThreeVrmStageOptions;
  readonly #scene = new Scene();
  readonly #camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, 0.05, 20);
  #renderer?: WebGLRenderer;
  #finish?: Finish;
  #vrm?: VRM;
  #body?: LivingBody;
  #person?: Person;
  #restSmile = 0;
  #shade?: HandShade;
  readonly #shape = livingShade();
  #resize?: ResizeObserver;
  #nextBlink = 2;
  #blinkTime = -1;
  #sinceBlink = 0;
  #touched = new Set<string>();
  #span = { top: 1.86, bottom: 0.93 };
  #lastContacts?: ContactReport;
  #lastCollisions?: CollisionReport;
  readonly #steady = new SteadyHands();
  readonly #flow = new MotionFlow();
  #volumes: BodyVolume[] = [];
  #fingers: ReturnType<typeof fitFingers> = [];
  #framing?: Framing;
  readonly #keeper = new FrameKeeper();
  readonly #fist = new Fist();
  #time = Math.random() * 60;
  readonly #gaze = new Object3D();
  #nextGaze = 0;
  #glanced = false;

  constructor(options: ThreeVrmStageOptions) {
    this.#options = {
      ...options,
      background: options.background === undefined ? "#eef2f6" : options.background,
      autoBlink: options.autoBlink ?? true,
      collisions: options.collisions ?? true,
      living: options.living ?? true,
    };
  }

  get vrm(): VRM | undefined {
    return this.#vrm;
  }

  get camera(): PerspectiveCamera {
    return this.#camera;
  }

  /** Resultado da última correção de contatos (para diagnóstico). */
  get lastContacts(): ContactReport | undefined {
    return this.#lastContacts;
  }

  /** Resultado da última correção de colisões (para diagnóstico). */
  get lastCollisions(): CollisionReport | undefined {
    return this.#lastCollisions;
  }

  /** Volumes do corpo ajustados à malha do modelo. */
  get volumes(): readonly BodyVolume[] {
    return this.#volumes;
  }

  /** Liga ou desliga a correção de colisões das mãos com o corpo. */
  setCollisions(enabled: boolean): void {
    this.#options.collisions = enabled;
  }

  get restSmile(): number {
    return this.#restSmile;
  }

  get expressionNames(): readonly string[] {
    return Object.keys(this.#vrm?.expressionManager?.expressionMap ?? {});
  }

  async load(): Promise<void> {
    if (this.#vrm) return;
    const { canvas, avatarUrl } = this.#options;
    const light = this.#options.light === true;
    // Com alpha sempre ligado, o fundo pode virar transparente depois (setBackground).
    // A cor sai pré-multiplicada pelo alfa, como o OBS e os navegadores esperam.
    // A suavização é feita na imagem grande do acabamento, não no canvas.
    const renderer = new WebGLRenderer({ canvas, antialias: false, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    // Neutral (Khronos PBR Neutral) preserva matiz e saturação: o tom de pele não muda.
    renderer.toneMapping = NeutralToneMapping;
    renderer.shadowMap.enabled = !light;
    renderer.shadowMap.type = PCFShadowMap;
    this.#renderer = renderer;
    this.#finish = new Finish(renderer, light, this.#options.supersample);
    this.setBackground(this.#options.background ?? null);
    this.setNotice(this.#options.notice ?? null);
    if (!light) {
      const pmrem = new PMREMGenerator(renderer);
      this.#scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      this.#scene.environmentIntensity = 0.5;
      pmrem.dispose();
      addStudioLights(this.#scene, true);
    }

    const loader = new GLTFLoader();
    loader.register((parser) => new VRMLoaderPlugin(parser));
    const gltf = await loader.loadAsync(avatarUrl);
    const vrm = gltf.userData.vrm as VRM | undefined;
    if (!vrm) throw new Error("O arquivo do avatar não é um VRM");
    VRMUtils.removeUnnecessaryVertices(gltf.scene);
    VRMUtils.combineSkeletons(gltf.scene);
    VRMUtils.rotateVRM0(vrm);
    vrm.scene.traverse((obj) => {
      obj.frustumCulled = false;
      const mesh = obj as Mesh;
      if (!mesh.isMesh) return;
      mesh.receiveShadow = true;
      mesh.castShadow = true;
      dressMesh(mesh, light, this.#shape);
    });
    this.#scene.add(vrm.scene);
    this.#vrm = vrm;
    const source = gltf.parser as unknown as PersonSource;
    this.#restSmile = source.json.extras?.tfPessoa?.smile ?? 0;
    const data = await readPerson(source);
    const skin = takeArms(vrm.scene);
    if (data && skin) {
      const shirt = dressShirt(light, this.#shape);
      this.#person = new Person(data, vrm, skin, shirt, light);
      this.#scene.add(...this.#person.meshes);
    }
    if (this.#options.clothes) this.setClothes(this.#options.clothes);
    vrm.scene.updateMatrixWorld(true);
    const bone = (name: string) => vrm.humanoid.getNormalizedBoneNode(name as never);
    const samples = vrmBodySamples(vrm);
    this.#volumes = fitBodyVolumes(samples, bone);
    this.#fingers = fitFingers(samples, bone);
    if (!light) this.#shade = new HandShade(vrm, this.#shape);
    if (this.#options.living) this.#body = new LivingBody(vrm);
    this.#scene.add(this.#gaze);
    if (vrm.lookAt) vrm.lookAt.target = this.#gaze;

    this.#frame();
    this.#resize = new ResizeObserver(() => this.#fit());
    this.#resize.observe(canvas);
    this.#fit();
  }

  /** Pose de descanso de intérprete, a partir do repouso do pacote de sinais. */
  prepareRest(rest: Pose): Pose {
    return this.#body?.prepare(rest, this.#volumes) ?? rest;
  }

  /** Troca a cor de fundo; `null` ou `"transparent"` deixam o canvas transparente. */
  setBackground(background: string | null): void {
    const transparent = background === null || background === "transparent" || background === "";
    this.#options.background = transparent ? null : background;
    this.#finish?.setBackdrop(this.#options.background);
  }

  /** O canvas está com fundo transparente. */
  get transparent(): boolean {
    return this.#options.background === null;
  }

  /** Troca a cor da roupa (só no modelo do programa). */
  setClothes(color: string): void {
    this.#options.clothes = color;
    if (this.#vrm) dyeClothes(this.#scene, color);
  }

  /** Troca o aviso na base da janela; `null` tira. */
  setNotice(text: string | null): void {
    this.#options.notice = text;
    this.#finish?.setNotice(text);
    this.#fit();
  }

  /** Quanto desenhar maior antes de reduzir (1 desliga). */
  setSupersample(scale: number): void {
    this.#options.supersample = scale;
    this.#finish?.setScale(scale);
  }

  /** Mede o espaço de sinalização: do alto da cabeça à cintura. */
  #frame(): void {
    const vrm = this.#vrm;
    if (!vrm) return;
    vrm.scene.updateMatrixWorld(true);
    const head = vrm.humanoid.getNormalizedBoneNode("head")?.getWorldPosition(new Vector3());
    const hips = vrm.humanoid.getNormalizedBoneNode("hips")?.getWorldPosition(new Vector3());
    this.#span = {
      top: (head?.y ?? 1.56) + FRAME_ABOVE_HEAD,
      bottom: (hips?.y ?? 0.91) + FRAME_ABOVE_HIPS,
    };
  }

  /** Ajusta a câmera ao tamanho do canvas, sem cortar a cabeça nem os braços abertos. */
  #fit(): void {
    const renderer = this.#renderer;
    if (!renderer) return;
    const canvas = renderer.domElement;
    const width = canvas.clientWidth || canvas.width;
    const height = canvas.clientHeight || canvas.height;
    if (canvas.width !== Math.round(width * renderer.getPixelRatio())) {
      renderer.setSize(width, height, false);
    }
    this.#finish?.setSize(canvas.width, canvas.height);
    const camera = this.#camera;
    camera.aspect = width / height;
    const tan = Math.tan((camera.fov * Math.PI) / 360);
    const { top } = this.#span;
    const bottom = this.#span.bottom - (this.#options.notice ? FRAME_NOTICE : FRAME_BELOW);
    const distance = Math.max((top - bottom) / 2 / tan, FRAME_WIDTH / 2 / (tan * camera.aspect));
    // Num canvas alto, a largura dos braços decide a distância e sobra altura. A
    // sobra vai para baixo do quadril, e não para cima da cabeça, onde só ficaria vazio.
    const halfHeight = distance * tan;
    const center = Math.min((top + bottom) / 2, top - halfHeight);
    camera.position.set(0, center, distance);
    camera.lookAt(0, center, 0);
    camera.updateProjectionMatrix();
    // Embaixo, a mão para antes do aviso, que nunca a cobre.
    const low = center - this.#span.bottom - (this.#options.notice ? 0.012 : -0.02);
    const edge = (half: number) => ({ free: 0.84 * half, most: 0.96 * half });
    this.#framing = {
      distance,
      height: center,
      side: edge(halfHeight * camera.aspect),
      top: edge(top - center),
      bottom: { free: low - 0.06, most: low },
    };
  }

  render(
    pose: Pose,
    expressions: ReadonlyMap<string, number>,
    dt: number,
    contacts: readonly ContactSample[] = [],
  ): void {
    const vrm = this.#vrm;
    const renderer = this.#renderer;
    if (!vrm || !renderer) return;
    this.#time += dt;
    const bone = (name: string) => vrm.humanoid.getNormalizedBoneNode(name as never);
    const frame = this.#flow.push(pose, expressions, contacts, dt);
    const result = poseSkeleton(
      bone,
      vrm.scene,
      frame.pose,
      frame.contacts,
      this.#options.collisions ? this.#volumes : [],
      () => {
        keepFingersOut(bone, this.#fingers);
        this.#fist.apply(bone, this.#fingers, dt);
        const eye = this.#camera.position;
        const moved = this.#body?.apply(dt, { contacts: frame.contacts, eye, ahead: pose });
        if (this.#framing) this.#keeper.apply(bone, this.#framing, dt);
        return moved;
      },
      { hands: this.#steady, dt },
    );
    this.#lastContacts = result.contacts;
    this.#lastCollisions = result.collisions;
    bone("leftUpperLeg")?.rotation.set(0, 0, -LEG_CLOSE);
    bone("rightUpperLeg")?.rotation.set(0, 0, LEG_CLOSE);
    this.#face(frame.expressions, dt);
    this.#look(dt, frame.expressions);
    vrm.update(dt);
    this.#body?.spreadTwist();
    if (this.#person || this.#shade) {
      vrm.scene.updateMatrixWorld(true);
      this.#person?.update(renderer, dt);
      this.#camera.updateMatrixWorld();
      this.#shade?.update(this.#camera);
      const face = vrm.expressionManager;
      this.#shape.browLines.value.set(
        Math.min(1, (face?.getValue("browUp") ?? 0) + 0.7 * (face?.getValue("surprised") ?? 0)),
        Math.min(1, (face?.getValue("browDown") ?? 0) + (face?.getValue("angry") ?? 0)),
      );
      this.#shape.lids.value = face?.getValue("blink") ?? 0;
    }
    if (this.#options.shouldDraw?.(renderer.domElement) !== false) {
      this.#finish?.render(this.#scene, this.#camera, dt);
      this.#options.onFrame?.(renderer.domElement);
    }
    this.#finish?.remember(this.#scene);
    this.#body?.restore();
  }

  /** Rosto: as pistas do sinal, a piscada e as pequenas mudanças de quem está vivo. */
  #face(expressions: ReadonlyMap<string, number>, dt: number): void {
    const manager = this.#vrm?.expressionManager;
    if (!manager) return;
    for (const name of this.#touched) manager.setValue(name, 0);
    this.#touched.clear();
    const set = (name: string, weight: number) => {
      manager.setValue(name, weight);
      this.#touched.add(name);
    };
    for (const [name, weight] of expressions) set(name, weight);
    if (this.#options.living) {
      const t = this.#time;
      // Discreto de propósito: sobrancelha e boca marcadas são gramática, não enfeite.
      const straight = Math.min(1, 3 * (expressions.get("mouthFrown") ?? 0));
      const life: Array<[string, number]> = [
        ["mouthSmile", (0.05 + 0.05 * drift(t, 0.31, 0.77, 0.13)) * (1 - straight)],
        ["mouthPress", 0.07 * Math.max(0, drift(t, 0.43, 0.91, 0.21) - 0.3)],
        ["browUp", 0.07 * Math.max(0, drift(t, 0.53, 1.07, 0.17))],
      ];
      for (const [name, weight] of life) {
        if (weight > (expressions.get(name) ?? 0) && manager.getExpression(name)) set(name, weight);
      }
    }
    if (this.#options.autoBlink && manager.getExpression("blink")) this.#blink(dt);
  }

  /**
   * O olhar fica em quem assiste e passeia pela plateia; de vez em quando acompanha a própria
   * mão por meio segundo e volta. Na pergunta e na negação ele não sai de quem assiste: ali o
   * olhar tem função na frase.
   */
  #look(dt: number, expressions: ReadonlyMap<string, number>): void {
    this.#nextGaze -= dt;
    if (this.#nextGaze > 0) return;
    const spread = () => Math.random() + Math.random() - 1;
    this.#gaze.position.copy(this.#camera.position);
    const marked = Math.max(expressions.get("browUp") ?? 0, expressions.get("browDown") ?? 0);
    const hand = this.#vrm?.humanoid
      .getRawBoneNode("rightMiddleProximal" as never)
      ?.getWorldPosition(new Vector3());
    const raised = hand && hand.y > this.#span.bottom + 0.22;
    if (raised && marked < 0.3 && !this.#glanced && Math.random() < GLANCE_CHANCE) {
      this.#glanced = true;
      this.#nextGaze = 0.32 + Math.random() * 0.22;
      // Não chega a olhar a mão de frente: o olho faz a metade do caminho.
      hand.z += 0.35;
      this.#gaze.position.lerp(hand, 0.8);
      return;
    }
    this.#glanced = false;
    this.#nextGaze = 0.6 + Math.random() * 1.7;
    this.#gaze.position.x += spread() * 0.34;
    this.#gaze.position.y += spread() * 0.14;
  }

  /** Pede uma piscada agora, se a última já faz um tempo: gente pisca entre as frases. */
  blink(): void {
    if (this.#blinkTime < 0 && this.#sinceBlink > 0.7) this.#nextBlink = 0;
  }

  #blink(dt: number): void {
    const manager = this.#vrm?.expressionManager;
    if (!manager) return;
    this.#nextBlink -= dt;
    this.#sinceBlink += dt;
    if (this.#nextBlink <= 0 && this.#blinkTime < 0) {
      this.#blinkTime = 0;
      this.#nextBlink = BLINK_MIN + Math.random() * BLINK_SPREAD;
    }
    if (this.#blinkTime < 0) return;
    this.#blinkTime += dt;
    const t = this.#blinkTime;
    const opening = t - BLINK_CLOSE - BLINK_HOLD;
    const closed = MathUtils.smoothstep(t, 0, BLINK_CLOSE);
    const w = closed * (1 - MathUtils.smoothstep(opening, 0, BLINK_OPEN));
    // A sobrancelha que desce já baixa a pálpebra; a que sobe a afasta.
    const [up, down] = [manager.getValue("browUp"), manager.getValue("browDown")];
    const meet = down === null ? 1 : LIDS_MEET + 0.14 * (up ?? 0) - 0.1 * down;
    manager.setValue("blink", w * meet);
    this.#touched.add("blink");
    if (opening > BLINK_OPEN) {
      this.#blinkTime = -1;
      this.#sinceBlink = 0;
    }
  }

  start(tick: (dt: number) => void): () => void {
    const timer = new Timer();
    // Com a aba escondida, o Timer não acumula o tempo parado.
    timer.connect(document);
    let handle = 0;
    const loop = (time: number) => {
      handle = requestAnimationFrame(loop);
      timer.update(time);
      tick(Math.min(timer.getDelta(), 0.5));
    };
    handle = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(handle);
      timer.disconnect();
    };
  }

  dispose(): void {
    this.#resize?.disconnect();
    if (this.#vrm) VRMUtils.deepDispose(this.#vrm.scene);
    this.#finish?.dispose();
    this.#renderer?.dispose();
    this.#vrm = undefined;
    this.#body = undefined;
    this.#person?.dispose();
    this.#person = undefined;
    this.#shade = undefined;
    this.#finish = undefined;
    this.#renderer = undefined;
  }
}

/**
 * Põe a pose nos ossos normalizados, corrige os contatos e depois as colisões com o corpo.
 * É o que o palco faz a cada quadro antes de desenhar.
 */
export function poseSkeleton(
  bone: BoneLookup,
  root: Object3D,
  pose: Pose,
  contacts: readonly ContactSample[],
  volumes: readonly BodyVolume[],
  /**
   * Ajustes no corpo antes de acertar as mãos (tronco, ombros, postura). Pode devolver quanto cada
   * mão saiu do lugar do sinal.
   */
  adjust?: () => ContactOptions["moved"] | undefined,
  /** Deixa a correção das colisões contínua de um quadro para o outro. */
  steady?: { hands: SteadyHands; dt: number },
): { contacts?: ContactReport; collisions?: CollisionReport } {
  for (const [name, q] of pose) bone(name)?.quaternion.copy(q);
  const moved = adjust?.();
  steady?.hands.touches.next(steady.dt);
  const report = applyContacts(bone, root, contacts, {
    moved,
    ease: steady && ((side, shift, reach) => steady.hands.touch(side, shift, reach, steady.dt)),
    letGo: steady && ((contact, missing) => steady.hands.touches.step(contact, missing)),
  });
  if (!volumes.length) return { contacts: report };
  if (steady) root.updateMatrixWorld(true);
  const before = steady?.hands.before(bone);
  const collisions = resolveCollisions(bone, root, volumes, contacts);
  if (steady && before) {
    steady.hands.apply(bone, before, steady.dt, collisions.swivel);
    root.updateMatrixWorld(true);
  }
  return { contacts: report, collisions };
}

/**
 * Vértices das malhas do VRM na pose atual, cada um com o osso humanoide que mais pesa
 * nele (ossos fora do humanoide, como os do cabelo, contam como o ancestral humanoide).
 */
export function vrmBodySamples(vrm: VRM): BodySample[] {
  const humanoid = new Map<Object3D, string>();
  for (const name of Object.keys(vrm.humanoid.humanBones)) {
    const node = vrm.humanoid.getRawBoneNode(name as never);
    if (node) humanoid.set(node, name);
  }
  const owner = (node: Object3D | null): string | undefined => {
    for (let n = node; n; n = n.parent) {
      const name = humanoid.get(n);
      if (name) return name;
    }
    return undefined;
  };
  const samples: BodySample[] = [];
  vrm.scene.traverse((obj) => {
    const mesh = obj as SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    const { skinIndex, skinWeight, position } = mesh.geometry.attributes;
    if (!skinIndex || !skinWeight || !position) return;
    const owners = mesh.skeleton.bones.map((b) => owner(b));
    for (let i = 0; i < position.count; i++) {
      let best = 0;
      let index = 0;
      for (let k = 0; k < skinIndex.itemSize; k++) {
        const w = skinWeight.getComponent(i, k);
        if (w > best) {
          best = w;
          index = skinIndex.getComponent(i, k);
        }
      }
      const bone = owners[index];
      if (!bone) continue;
      const v = new Vector3();
      mesh.getVertexPosition(i, v);
      mesh.applyBoneTransform(i, v);
      samples.push({ position: v.applyMatrix4(mesh.matrixWorld), bone });
    }
  });
  return samples;
}
