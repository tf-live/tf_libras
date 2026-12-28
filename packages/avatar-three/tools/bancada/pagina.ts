/** Página da bancada: a pessoa do programa, com o relógio na mão de quem mede. */
import { Euler, type Object3D, Quaternion, Vector3 } from "three";
import { ContextTranslator } from "../../../gloss-rules/src/index";
import {
  LIVE_TIMELINE_OPTIONS,
  type Pose,
  ThreeVrmStage,
  type Timeline,
  VrmRenderer,
} from "../../src/index";

// biome-ignore lint/suspicious/noExplicitAny: a bancada conversa com a página por funções soltas.
const page = window as any;
let draw = false;
let tick: (dt: number) => void = () => {};
let canvas: HTMLCanvasElement;
let stage: ThreeVrmStage;
let renderer: VrmRenderer;
let translator: ContextTranslator | undefined;

/** Só o palco, sem o pacote de sinais: para conferir o desenho numa placa. */
page.montaPalco = async (o: { w: number; h: number; stage?: object }) => {
  canvas = document.createElement("canvas");
  canvas.style.width = `${o.w}px`;
  canvas.style.height = `${o.h}px`;
  document.body.replaceChildren(canvas);
  stage = new ThreeVrmStage({
    canvas,
    avatarUrl: "/modelo.vrm",
    background: "#c3d9e8",
    shouldDraw: () => draw,
    ...o.stage,
  });
  stage.start = (next) => {
    tick = next;
    return () => {};
  };
  await stage.load();
};
page.monta = async (o: { w: number; h: number; stage?: object }) => {
  await page.montaPalco(o);
  renderer = new VrmRenderer({
    signs: "/sinais/",
    stage,
    dominant: "right",
    timeline: LIVE_TIMELINE_OPTIONS,
  });
  await renderer.load();
};
/** Nome do motor de desenho em uso. */
page.motor = () => {
  const gl = canvas.getContext("webgl2");
  const info = gl?.getExtension("WEBGL_debug_renderer_info");
  return gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "nenhum";
};
/** Braço subindo depressa, rosto mexendo: passa por todos os programas de desenho. */
page.acena = () => {
  draw = true;
  const face = new Map([
    ["blink", 0.6],
    ["browUp", 0.8],
    ["aa", 0.3],
  ]);
  const times: number[] = [];
  for (let i = 0; i < 4; i++) {
    const pose: Pose = new Map([
      ["rightUpperArm", new Quaternion().setFromEuler(new Euler(0, 0, 1.1 - 0.09 * i))],
      ["rightLowerArm", new Quaternion().setFromEuler(new Euler(0, 1.6 + 0.1 * i, 0))],
      ["leftUpperArm", new Quaternion().setFromEuler(new Euler(0, 0, -1.2))],
    ]);
    const before = performance.now();
    stage.render(pose, face, 1 / 60);
    // Ler um ponto espera a placa terminar.
    canvas.getContext("webgl2")?.readPixels(0, 0, 1, 1, 6408, 5121, new Uint8Array(4));
    times.push(performance.now() - before);
  }
  // Resumo da imagem em 8 por 7 quadrados, para comparar um motor com outro pelo registro.
  const small = document.createElement("canvas");
  [small.width, small.height] = [8, 7];
  const pen = small.getContext("2d");
  if (pen) pen.imageSmoothingQuality = "high";
  pen?.drawImage(canvas, 0, 0, 8, 7);
  const cores = [...(pen?.getImageData(0, 0, 8, 7).data ?? [])].filter((_, i) => i % 4 < 3);
  return { imagem: canvas.toDataURL("image/png"), ms: times.map(Math.round), cores };
};
/** Anda `n` quadros de `dt` segundos; com `desenha`, devolve a imagem do último. */
page.passo = (dt: number, n: number, desenha: boolean) => {
  for (let i = 0; i < n; i++) {
    draw = desenha && i === n - 1;
    tick(dt);
  }
  return desenha ? canvas.toDataURL("image/png") : null;
};
page.traduz = async (text: string) => {
  if (!translator) {
    translator = new ContextTranslator();
    const manifest = await (await fetch("/sinais/manifest.json")).json();
    translator.setVocabulary(new Set(Object.keys(manifest.signs)));
    translator.setSynonyms(await (await fetch("/sinonimos.json")).json());
  }
  return (await translator.translate(text)).gloss;
};
page.toca = async (gloss: string) => {
  let plan: Timeline | undefined;
  const off = renderer.on("plan", (next) => {
    plan = next;
  });
  void renderer.play(gloss);
  for (let i = 0; i < 400 && !plan; i++) await new Promise((done) => setTimeout(done, 10));
  off();
  await new Promise((done) => setTimeout(done, 5));
  return plan && { d: plan.duration, n: plan.segments.length };
};
page.para = () => renderer.stop();

const JOINTS = [
  "leftUpperArm",
  "leftLowerArm",
  "leftHand",
  "rightUpperArm",
  "rightLowerArm",
  "rightHand",
  "head",
  "neck",
  "leftIndexProximal",
  "rightIndexProximal",
] as const;
/** Anda `n` quadros e devolve, de cada um, o giro das juntas, os braços e a borda do quadro. */
page.mede = (n: number) => {
  const { vrm, camera } = stage;
  if (!vrm) return [];
  const raw = (name: string) => vrm.humanoid.getRawBoneNode(name as never) as unknown as Object3D;
  const where = (name: string) => raw(name).getWorldPosition(new Vector3()).toArray();
  const tips = ["Index", "Middle", "Ring", "Little", "Thumb"].flatMap((finger) =>
    ["left", "right"].map((side) => raw(`${side}${finger}Distal`)),
  );
  return Array.from({ length: n }, () => {
    tick(1 / 60);
    const edge = tips.reduce((most, tip) => {
      const v = tip.getWorldPosition(new Vector3()).project(camera);
      return Math.max(most, Math.abs(v.x), Math.abs(v.y));
    }, 0);
    return {
      giro: JOINTS.map((name) => vrm.humanoid.getNormalizedBoneNode(name)?.quaternion.toArray()),
      punho: ["left", "right"].map((side) => where(`${side}Hand`)),
      cotovelo: ["left", "right"].map((side) => where(`${side}LowerArm`)),
      borda: edge,
    };
  });
};
page.JUNTAS = JOINTS;
