/** Janela de Libras para o vMix ou OBS: a pessoa, o fundo escolhido e o aviso. */
import { Pipeline } from "@autolibras/core";
import { SessionRecognizer } from "@autolibras/stt-web";
import { createAvatar } from "./lib/avatar";
import { FrameSender } from "./lib/quadros";
import { type ControlState, createTranslator, getJson, NOTICE, postJson } from "./lib/tf";

const params = new URLSearchParams(location.search);
const status = document.getElementById("status") as HTMLElement;
const caption = document.getElementById("caption") as HTMLElement;
const showCaption = params.get("legenda") === "1";
if (showCaption) document.body.classList.add("legenda");
/** `fundo=` no endereço manda mais que o painel (útil para uma cena só). */
const ownBackground = params.get("fundo");
const light = params.get("leve") === "1";
/** `rede=1`: aberta escondida pelo próprio programa, manda os quadros para a saída OMT. */
const network = params.get("rede") === "1" ? new FrameSender(light) : undefined;
/** `previa=1`: dentro do painel, desenha menos para não disputar a placa com a saída. */
const preview = params.get("previa") === "1";
const PREVIEW_INTERVAL = 1000 / 25;
let nextPreview = 0;
const previewTurn = () => {
  const now = performance.now();
  if (now < nextPreview) return false;
  nextPreview = now + PREVIEW_INTERVAL - 4;
  return true;
};

/** Nome do motor de desenho, lido sem desenhar nada. */
function drawingEngine(): string {
  const gl = document.createElement("canvas").getContext("webgl2");
  if (!gl) return "nenhum";
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return name;
}

async function run(): Promise<void> {
  if (network) {
    const { seguir } = await postJson<{ seguir: boolean }>("/v1/tf/desenho", {
      motor: drawingEngine(),
    });
    // Sem placa de vídeo: o programa vai abrir outra janela, no modo certo.
    if (!seguir) return;
  }
  const control = await getJson<ControlState>("/v1/tf/controle");
  const { translator, reloadGlossary } = await createTranslator();
  const background = (state: ControlState) => ownBackground ?? state.janela.fundo;
  const sharpness = (state: ControlState) => (preview || !state.nitido ? 1 : 1.5);
  const avatar = await createAvatar("propio", {
    signsUrl: `${location.origin}/signs/`,
    avatarUrl: control.avatar ? `/avatares/${encodeURIComponent(control.avatar)}` : undefined,
    background: background(control) || null,
    clothes: control.avatar ? undefined : control.janela.roupa,
    notice: control.janela.aviso ? NOTICE : null,
    supersample: sharpness(control),
    mouthing: control.janela.boca,
    live: true,
    light,
    shouldDraw: network ? (canvas) => network.ready(canvas) : preview ? previewTurn : undefined,
    onFrame: network ? (canvas) => network.capture(canvas) : undefined,
  });
  const canvas = avatar.canvas as HTMLCanvasElement;
  if (network) {
    Object.assign(canvas.style, { width: `${network.width}px`, height: `${network.height}px` });
    network.setRate(control.ritmo);
  }
  canvas.id = "avatar";
  document.body.prepend(canvas);
  await avatar.renderer.load();
  const pipeline = new Pipeline({
    translator,
    renderer: avatar.renderer,
    // Perder uma frase é pior que atrasar um pouco: acelera cedo e descarta tarde.
    queue: {
      secondsPerSign: 0.95,
      targetLagSeconds: 3,
      fullSpeedLagSeconds: 9,
      maxLagSeconds: 40,
      maxSpeed: 1.7,
    },
  });
  // Abre a sessão se ela ainda não existir: a primeira frase não pode se perder.
  const sessionId = "tf-libras-sessao-principal";
  await getJson(`/v1/sessions/${sessionId}`).catch(() =>
    postJson("/v1/sessions", { id: sessionId, source: { type: "audio" } }),
  );
  const recognizer = new SessionRecognizer({
    server: location.origin,
    sessionId,
    retryDelays: [500, 1_000],
  });
  pipeline.attach(recognizer);
  // Os sinais da próxima frase já descem enquanto a atual é sinalizada.
  pipeline.on("gloss", ({ gloss }) => {
    if (gloss) avatar.prefetch(gloss);
  });
  pipeline.on("start", ({ text }) => {
    caption.textContent = showCaption ? text : "";
  });
  pipeline.on("queue", ({ current, pending }) => {
    if (!current && pending.length === 0) caption.textContent = "";
  });
  pipeline.on("error", ({ source, error }) => console.warn(source, error.message));
  recognizer.start();
  status.textContent = "";
  document.body.dataset.pronto = "1";
  Object.assign(window, { tfLibras: { pipeline, translator } });

  let seen = control;
  const apply = (next: ControlState) => {
    canvas.style.opacity = next.visivel ? "1" : "0";
    pipeline.queue.setOptions({ baseSpeed: next.velocidade });
    network?.setRate(next.ritmo);
    if (background(next) !== background(seen)) avatar.setBackground(background(next) || null);
    if (next.janela.aviso !== seen.janela.aviso) {
      avatar.setNotice(next.janela.aviso ? NOTICE : null);
    }
    if (next.janela.boca !== seen.janela.boca) avatar.setMouthing(next.janela.boca);
    if (next.janela.roupa !== seen.janela.roupa && !next.avatar) {
      avatar.setClothes(next.janela.roupa);
    }
    if (next.nitido !== seen.nitido) avatar.setSupersample(sharpness(next));
  };
  apply(control);
  let failures = 0;
  setInterval(async () => {
    try {
      const next = await getJson<ControlState>("/v1/tf/controle");
      failures = 0;
      // Contador menor que o visto: o programa foi reiniciado. Recarrega para se realinhar.
      if (next.avatar !== seen.avatar || next.reiniciar !== seen.reiniciar) location.reload();
      if (next.limpar !== seen.limpar) {
        pipeline.clear();
        translator.reset();
      }
      if (next.glossario !== seen.glossario) await reloadGlossary();
      apply(next);
      seen = next;
    } catch {
      failures++;
      if (failures === 5) console.warn("Sem contato com o TF Libras; tentando de novo.");
      if (network && failures === 15) window.close();
    }
  }, 800);
}

run().catch((error: unknown) => {
  // No ar, nunca mostra texto de erro: só com ?status=1. Tenta de novo sozinho.
  if (params.get("status") === "1") status.textContent = String(error);
  setTimeout(() => location.reload(), 4_000);
});
