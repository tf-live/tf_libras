import { type VRM, VRMLoaderPlugin, VRMUtils } from "@pixiv/three-vrm";
import {
  Color,
  DirectionalLight,
  Euler,
  HemisphereLight,
  type Material,
  type Mesh,
  MeshBasicMaterial,
  type MeshStandardMaterial,
  NeutralToneMapping,
  Object3D,
  PCFShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  Quaternion,
  Scene,
  type SkinnedMesh,
  Timer,
  Vector3,
  WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
  type BodySample,
  type BodyVolume,
  type CollisionReport,
  fitBodyVolumes,
  resolveCollisions,
} from "./collision";
import { applyContacts, type BoneLookup, type ContactReport, type ContactSample } from "./contacts";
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
  /** Sem suavização, reflexos nem luzes: para computador sem placa de vídeo. */
  light?: boolean;
  /** Diz se este quadro deve ser desenhado; a pose anda do mesmo jeito. */
  shouldDraw?: (canvas: HTMLCanvasElement) => boolean;
  /** Chamado logo depois de cada quadro desenhado, com o conteúdo ainda no canvas. */
  onFrame?: (canvas: HTMLCanvasElement) => void;
}

/** Espaço de sinalização a enquadrar, em metros, em volta da cabeça e do quadril. */
const FRAME_ABOVE_HEAD = 0.26;
const FRAME_BELOW_HIPS = 0.02;
/** Largura mínima visível (braços abertos em sinais como QUAL). */
const FRAME_WIDTH = 1.0;

/** Quanto aproximar as pernas, em radianos. */
const LEG_CLOSE = 0.17;

/** Só a cor e a textura, sem cálculo de luz. */
function flat(material: Material): Material {
  const from = material as MeshStandardMaterial;
  // Sem luz, tecido escuro viraria uma mancha preta: clareia só a roupa.
  const color = from.color.clone();
  if (from.name === "Clothes") color.multiplyScalar(2.2);
  return new MeshBasicMaterial({
    toneMapped: false,
    color,
    map: from.map,
    alphaTest: from.alphaTest,
    transparent: from.transparent,
    side: from.side,
  });
}

/** Palco three.js: carrega o VRM, enquadra o espaço de sinalização e desenha. */
export class ThreeVrmStage implements AvatarStage {
  readonly #options: ThreeVrmStageOptions;
  readonly #scene = new Scene();
  readonly #camera = new PerspectiveCamera(30, 1, 0.05, 20);
  #renderer?: WebGLRenderer;
  #vrm?: VRM;
  #resize?: ResizeObserver;
  #nextBlink = 2;
  #blinkTime = -1;
  #touched = new Set<string>();
  #span = { top: 1.8, bottom: 0.9 };
  #lastContacts?: ContactReport;
  #lastCollisions?: CollisionReport;
  #volumes: BodyVolume[] = [];
  #time = 0;
  readonly #gaze = new Object3D();
  #nextGaze = 0;

  constructor(options: ThreeVrmStageOptions) {
    this.#options = {
      ...options,
      background: options.background === undefined ? "#eef2f6" : options.background,
      autoBlink: options.autoBlink ?? true,
      collisions: options.collisions ?? true,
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

  get expressionNames(): readonly string[] {
    return Object.keys(this.#vrm?.expressionManager?.expressionMap ?? {});
  }

  async load(): Promise<void> {
    if (this.#vrm) return;
    const { canvas, avatarUrl } = this.#options;
    // Com alpha sempre ligado, o fundo pode virar transparente depois (setBackground).
    // A cor sai pré-multiplicada pelo alfa, como o OBS e os navegadores esperam.
    const renderer = new WebGLRenderer({
      canvas,
      antialias: !this.#options.light,
      alpha: true,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0x000000, 0);
    // Neutral (Khronos PBR Neutral) preserva matiz e saturação: o tom de pele não muda.
    renderer.toneMapping = NeutralToneMapping;
    renderer.shadowMap.enabled = !this.#options.light;
    renderer.shadowMap.type = PCFShadowMap;
    this.#renderer = renderer;
    this.setBackground(this.#options.background ?? null);
    // Luz de estúdio suave: o ambiente refletido (pele e olhos) e o hemisfério preenchem as
    // sombras; a luz principal modela o rosto e a contraluz separa cabelo e mãos do fundo.
    if (!this.#options.light) {
      const pmrem = new PMREMGenerator(renderer);
      this.#scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      this.#scene.environmentIntensity = 0.45;
      pmrem.dispose();
    }
    this.#scene.add(new HemisphereLight(0xffffff, 0xb0a8a0, 1.15));
    const lights: Array<[number, number, number, number, number]> = [
      [0xfff6ee, 1.75, 0.8, 2.9, 2.6],
      [0xffffff, 1.3, -0.6, 2.2, -1.8],
    ];
    for (const [color, intensity, x, y, z] of lights) {
      const light = new DirectionalLight(color, intensity);
      light.position.set(x, y, z);
      if (!this.#options.light && z > 0) {
        // A mão faz sombra no peito e no rosto: é o que mais dá sensação de corpo real.
        light.castShadow = true;
        light.target.position.set(0, 1.35, 0);
        this.#scene.add(light.target);
        Object.assign(light.shadow.camera, { left: -0.8, right: 0.8, top: 0.7, bottom: -0.7 });
        Object.assign(light.shadow.camera, { near: 0.5, far: 6 });
        light.shadow.mapSize.set(2048, 2048);
        light.shadow.bias = -0.0004;
        light.shadow.normalBias = 0.006;
        light.shadow.radius = 5;
        light.shadow.intensity = 0.65;
      }
      this.#scene.add(light);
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
      // Cabelo e cílios com recorte de alfa: alpha-to-coverage suaviza a borda com o MSAA.
      const mesh = obj as Mesh;
      if (mesh.isMesh) {
        mesh.receiveShadow = true;
        mesh.castShadow = true;
      }
      const materials = mesh.isMesh ? ([] as Material[]).concat(mesh.material) : [];
      for (const material of materials) {
        if (material.alphaTest > 0 && !this.#options.light) material.alphaToCoverage = true;
      }
      if (this.#options.light && mesh.isMesh) {
        // Uma lista só é desenhada quando a malha tem grupos: mantém o formato original.
        mesh.material = Array.isArray(mesh.material) ? materials.map(flat) : flat(mesh.material);
      }
    });
    this.#scene.add(vrm.scene);
    this.#vrm = vrm;
    vrm.scene.updateMatrixWorld(true);
    this.#volumes = fitBodyVolumes(vrmBodySamples(vrm), (name) =>
      vrm.humanoid.getNormalizedBoneNode(name as never),
    );
    this.#scene.add(this.#gaze);
    if (vrm.lookAt) vrm.lookAt.target = this.#gaze;

    this.#frame();
    this.#resize = new ResizeObserver(() => this.#fit());
    this.#resize.observe(canvas);
    this.#fit();
  }

  /** Troca a cor de fundo; `null` ou `"transparent"` deixam o canvas transparente. */
  setBackground(background: string | null): void {
    const transparent = background === null || background === "transparent";
    this.#options.background = transparent ? null : background;
    this.#scene.background = transparent ? null : new Color(background);
  }

  /** O canvas está com fundo transparente. */
  get transparent(): boolean {
    return this.#options.background === null;
  }

  /** Mede o espaço de sinalização: do alto da cabeça ao quadril. */
  #frame(): void {
    const vrm = this.#vrm;
    if (!vrm) return;
    vrm.scene.updateMatrixWorld(true);
    const head = vrm.humanoid.getNormalizedBoneNode("head")?.getWorldPosition(new Vector3());
    const hips = vrm.humanoid.getNormalizedBoneNode("hips")?.getWorldPosition(new Vector3());
    this.#span = {
      top: (head?.y ?? 1.55) + FRAME_ABOVE_HEAD,
      bottom: (hips?.y ?? 0.9) - FRAME_BELOW_HIPS,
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
    const camera = this.#camera;
    camera.aspect = width / height;
    const tan = Math.tan((camera.fov * Math.PI) / 360);
    const { top, bottom } = this.#span;
    const distance = Math.max((top - bottom) / 2 / tan, FRAME_WIDTH / 2 / (tan * camera.aspect));
    // Num canvas alto, a largura dos braços decide a distância e sobra altura. A
    // sobra vai para baixo do quadril, e não para cima da cabeça, onde só ficaria vazio.
    const halfHeight = distance * tan;
    const center = Math.min((top + bottom) / 2, top - halfHeight);
    camera.position.set(0, center + 0.04, distance + 0.1);
    camera.lookAt(0, center, 0);
    camera.updateProjectionMatrix();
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
    const bone = (name: string) => vrm.humanoid.getNormalizedBoneNode(name as never);
    const result = poseSkeleton(
      bone,
      vrm.scene,
      pose,
      contacts,
      this.#options.collisions ? this.#volumes : [],
    );
    this.#lastContacts = result.contacts;
    this.#lastCollisions = result.collisions;
    const manager = vrm.expressionManager;
    if (manager) {
      for (const name of this.#touched) manager.setValue(name, 0);
      this.#touched.clear();
      for (const [name, weight] of expressions) {
        manager.setValue(name, weight);
        this.#touched.add(name);
      }
      if (this.#options.autoBlink && manager.getExpression("blink")) this.#blink(dt);
    }
    const restore = this.#idle(dt, bone);
    vrm.update(dt);
    restore();
    if (this.#options.shouldDraw?.(renderer.domElement) === false) return;
    renderer.render(this.#scene, this.#camera);
    this.#options.onFrame?.(renderer.domElement);
  }

  /**
   * Vida entre um sinal e outro: respiração, cabeça que nunca fica parada e olhar que se
   * mexe um pouco. Só entra no desenho: a pose do sinal volta ao original em seguida.
   */
  #idle(dt: number, bone: (name: string) => Object3D | null): () => void {
    this.#time += dt;
    const t = this.#time;
    const sway = (a: number, b: number, c: number) =>
      (Math.sin(t * a) + Math.sin(t * b + 1.3) * 0.6 + Math.sin(t * c + 2.1) * 0.4) / 2;
    const breath = Math.sin((t * 2 * Math.PI) / 4.2);
    const moves: Array<[string, number, number, number]> = [
      ["upperChest", -0.006 * breath, 0, 0],
      ["neck", 0.012 * sway(0.7, 1.13, 0.31), 0.02 * sway(0.43, 0.91, 0.23), 0],
      [
        "head",
        0.014 * sway(0.61, 1.37, 0.27),
        0.022 * sway(0.37, 0.83, 0.19),
        0.016 * sway(0.47, 0.71, 0.17),
      ],
    ];
    const saved: Array<[Object3D, Quaternion]> = [];
    // Pernas quase juntas: o modelo nasce de pernas abertas.
    for (const [name, z] of [
      ["leftUpperLeg", -LEG_CLOSE],
      ["rightUpperLeg", LEG_CLOSE],
    ] as const) {
      bone(name)?.rotation.set(0, 0, z);
    }
    for (const [name, x, y, z] of moves) {
      const node = bone(name);
      if (!node) continue;
      saved.push([node, node.quaternion.clone()]);
      node.quaternion.multiply(new Quaternion().setFromEuler(new Euler(x, y, z)));
    }
    this.#nextGaze -= dt;
    if (this.#nextGaze <= 0) {
      this.#nextGaze = 0.8 + Math.random() * 2.2;
      this.#gaze.position.copy(this.#camera.position);
      this.#gaze.position.x += (Math.random() - 0.5) * 0.12;
      this.#gaze.position.y += (Math.random() - 0.5) * 0.08;
    }
    return () => {
      for (const [node, q] of saved) node.quaternion.copy(q);
    };
  }

  #blink(dt: number): void {
    const manager = this.#vrm?.expressionManager;
    if (!manager) return;
    this.#nextBlink -= dt;
    if (this.#nextBlink <= 0 && this.#blinkTime < 0) {
      this.#blinkTime = 0;
      this.#nextBlink = 2.5 + Math.random() * 3;
    }
    if (this.#blinkTime >= 0) {
      this.#blinkTime += dt;
      const w = Math.max(0, 1 - Math.abs(this.#blinkTime - 0.08) / 0.08);
      manager.setValue("blink", w);
      this.#touched.add("blink");
      if (this.#blinkTime > 0.16) this.#blinkTime = -1;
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
    this.#renderer?.dispose();
    this.#vrm = undefined;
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
): { contacts?: ContactReport; collisions?: CollisionReport } {
  for (const [name, q] of pose) bone(name)?.quaternion.copy(q);
  return {
    contacts: contacts.length ? applyContacts(bone, root, contacts) : undefined,
    collisions: volumes.length ? resolveCollisions(bone, root, volumes, contacts) : undefined,
  };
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
