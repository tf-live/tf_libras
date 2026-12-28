/** Página da bancada: a pessoa do programa, com o relógio na mão de quem mede. */
import { type Object3D, Vector3 } from "three";
import { ContextTranslator } from "../../../gloss-rules/src/index";
import { LIVE_TIMELINE_OPTIONS, ThreeVrmStage, type Timeline, VrmRenderer } from "../../src/index";

// biome-ignore lint/suspicious/noExplicitAny: a bancada conversa com a página por funções soltas.
const page = window as any;
let draw = false;
let tick: (dt: number) => void = () => {};
let canvas: HTMLCanvasElement;
let stage: ThreeVrmStage;
let renderer: VrmRenderer;
let translator: ContextTranslator | undefined;

page.monta = async (o: { w: number; h: number; stage?: object }) => {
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
  renderer = new VrmRenderer({
    signs: "/sinais/",
    stage,
    dominant: "right",
    timeline: LIVE_TIMELINE_OPTIONS,
  });
  await renderer.load();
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
/** Anda `n` quadros e devolve, de cada um, o giro das juntas, os punhos e a borda do quadro. */
page.mede = (n: number) => {
  const { vrm, camera } = stage;
  if (!vrm) return [];
  const raw = (name: string) => vrm.humanoid.getRawBoneNode(name as never) as unknown as Object3D;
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
      punho: ["left", "right"].map((side) =>
        raw(`${side}Hand`).getWorldPosition(new Vector3()).toArray(),
      ),
      borda: edge,
    };
  });
};
page.JUNTAS = JOINTS;
