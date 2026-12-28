/** Painel de operação do TF Libras. */
import { captureStream, RemoteWhisperRecognizer } from "@autolibras/stt-web";
import { ingestUrl, SessionApi } from "./lib/studio";
import {
  type Control,
  type ControlState,
  createTranslator,
  getJson,
  postJson,
  type WindowLook,
} from "./lib/tf";

const SESSION = "tf-libras-sessao-principal";
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const start = $<HTMLButtonElement>("iniciar");
const state = $("estado");
const warn = (text = "") => {
  $("aviso").textContent = text;
};
const fail = (e: unknown) => warn(e instanceof Error ? e.message : String(e));
const device = $<HTMLSelectElement>("dispositivo");
const avatar = $<HTMLSelectElement>("avatar");
const speed = $<HTMLInputElement>("velocidade");
const api = new SessionApi(location.origin, "");

let recognizer: RemoteWhisperRecognizer | undefined;
let running = false;
let control: Control = { visivel: true, avatar: "", velocidade: 1, limpar: 0, reiniciar: 0 };
let look: WindowLook = {
  fundo: "#c3d9e8",
  roupa: "#2b2a2c",
  aviso: true,
  boca: true,
  quadros: 60,
};
const background = $<HTMLSelectElement>("fundo");
const clothes = $<HTMLSelectElement>("roupa");
const notice = $<HTMLInputElement>("aviso-automatica");
const mouth = $<HTMLInputElement>("boca");
const smooth = $<HTMLInputElement>("quadros");
const { translator, signs, reloadGlossary } = await createTranslator().catch((e) => {
  fail(e);
  throw e;
});

async function setControl(change: Partial<Control>): Promise<void> {
  const next = { ...control, ...change };
  try {
    await postJson("/v1/tf/controle", next);
    control = next;
    paintControl();
  } catch (e) {
    fail(e);
  }
}
function paintControl(): void {
  $("esconder").textContent = control.visivel ? "Esconder pessoa" : "Mostrar pessoa";
  speed.value = String(control.velocidade);
  $("v").textContent = control.velocidade.toFixed(1).replace(".", ",");
  avatar.value = control.avatar;
}
/** Mostra a escolha guardada, mesmo que seja uma cor posta à mão no config.json. */
function choose(select: HTMLSelectElement, value: string): void {
  if (![...select.options].some((o) => o.value === value)) select.add(new Option(value, value));
  select.value = value;
}
function paintLook(): void {
  choose(background, look.fundo);
  choose(clothes, look.roupa);
  // A cor da roupa só muda na pessoa do programa.
  clothes.disabled = control.avatar !== "";
  notice.checked = look.aviso;
  mouth.checked = look.boca;
  smooth.checked = look.quadros === 60;
}
async function setLook(change: Partial<WindowLook>): Promise<void> {
  try {
    look = await postJson<WindowLook>("/v1/tf/janela", { ...look, ...change });
  } catch (e) {
    fail(e);
  }
  paintLook();
}
background.onchange = () => void setLook({ fundo: background.value });
clothes.onchange = () => void setLook({ roupa: clothes.value });
notice.onchange = () => void setLook({ aviso: notice.checked });
mouth.onchange = () => void setLook({ boca: mouth.checked });
smooth.onchange = () => void setLook({ quadros: smooth.checked ? 60 : 30 });

/** O programa está desenhando no modo leve: a prévia também, para não disputar com a saída. */
let easy = false;
function paintAddress(): void {
  const url = new URL("/janela.html", location.origin);
  if ($<HTMLInputElement>("legenda").checked) url.searchParams.set("legenda", "1");
  $<HTMLInputElement>("endereco").value = url.toString();
  $<HTMLIFrameElement>("previa").src =
    `${url}${url.search ? "&" : "?"}status=1&previa=1${easy ? "&leve=1" : ""}`;
}

async function listDevices(ask: boolean): Promise<void> {
  try {
    if (ask) {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      for (const track of stream.getTracks()) track.stop();
    }
    const saved = localStorage.getItem("tf:entrada") ?? "";
    const inputs = (await navigator.mediaDevices.enumerateDevices()).filter(
      (d) => d.kind === "audioinput" && d.label,
    );
    if (inputs.length === 0) return;
    device.replaceChildren(new Option("Entrada padrão do Windows", ""));
    for (const d of inputs) device.add(new Option(d.label, d.deviceId));
    device.value = saved;
    if (device.selectedIndex < 0) device.value = "";
  } catch (e) {
    fail(`Não consegui listar as entradas: ${e instanceof Error ? e.message : e}`);
  }
}

/** Quantas palavras da glosa têm sinal; o resto a pessoa soletra. */
function paintGloss(target: HTMLElement, gloss: string): void {
  for (const token of gloss.split(" ")) {
    const base = token.replace("(+)", "");
    const known =
      /^\[.*\]$|^\d+$/.test(token) ||
      signs.has(base) ||
      signs.has(base.split("&")[0] as string) ||
      (base.startsWith("NÃO_") && signs.has(base.slice(4)));
    const part = document.createElement(known ? "span" : "b");
    part.textContent = `${token} `;
    if (!known) part.title = "Sem sinal no pacote: a pessoa soletra";
    target.append(part);
  }
}

async function addLine(text: string): Promise<void> {
  const { gloss } = await translator.translate(text);
  const item = document.createElement("li");
  const line = document.createElement("span");
  line.textContent = text;
  const mark = document.createElement("button");
  mark.textContent = "Marcar erro";
  mark.onclick = async () => {
    try {
      await postJson("/v1/tf/revisao", { texto: text, glosa: gloss });
      mark.textContent = "Marcado";
      mark.disabled = true;
    } catch (e) {
      fail(e);
    }
  };
  const small = document.createElement("span");
  small.className = "glosa";
  paintGloss(small, gloss);
  item.append(line, mark, small);
  $("historico").prepend(item);
  while ($("historico").children.length > 40) $("historico").lastElementChild?.remove();
}

function paintState(): void {
  start.textContent = running ? "Parar" : "Iniciar";
  start.className = running ? "parar" : "principal";
  state.textContent = running ? "Traduzindo" : "Pronto";
  state.className = running ? "ar" : "";
  device.disabled = running;
}

/** Uma sessão só, do começo ao fim: a janela no vMix fica sempre ligada a ela. */
async function ensureSession(): Promise<void> {
  const info = await api.get(SESSION).catch(() => undefined);
  if (info && info.state !== "ended" && info.state !== "error") return;
  await api.create({
    source: "audio",
    sessionId: SESSION,
    composition: { enabled: false },
  } as never);
}

async function begin(): Promise<void> {
  warn();
  await ensureSession();
  const id = device.value;
  recognizer = new RemoteWhisperRecognizer({
    url: ingestUrl(location.origin, SESSION, ""),
    captureAudio: async (onSamples) => {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: id ? { exact: id } : undefined,
          channelCount: 1,
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      const bar = document.querySelector<HTMLElement>("#medidor i");
      return captureStream(stream)((samples) => {
        let peak = 0;
        for (const s of samples) peak = Math.max(peak, Math.abs(s));
        if (bar) bar.style.transform = `scaleX(${Math.min(1, peak)})`;
        onSamples(samples);
      });
    },
  });
  recognizer.on("transcript", (segment) => {
    $("parcial").textContent = segment.isFinal ? "" : segment.text;
    if (segment.isFinal) void addLine(segment.text);
  });
  recognizer.on("error", (e) => {
    fail(e);
    void end();
  });
  recognizer.start();
  running = true;
  paintState();
}
async function end(): Promise<void> {
  recognizer?.stop();
  recognizer = undefined;
  running = false;
  paintState();
}

start.onclick = async () => {
  start.disabled = true;
  try {
    await (running ? end() : begin());
  } catch (e) {
    fail(e);
  } finally {
    start.disabled = false;
  }
};
$("listar").onclick = () => void listDevices(true);
device.onchange = () => localStorage.setItem("tf:entrada", device.value);
$("esconder").onclick = () => void setControl({ visivel: !control.visivel });
$("limpar").onclick = () => {
  translator.reset();
  void setControl({ limpar: control.limpar + 1 });
};
avatar.onchange = async () => {
  await setControl({ avatar: avatar.value });
  paintLook();
};
speed.onchange = () => void setControl({ velocidade: Number(speed.value) });
$("legenda").onchange = paintAddress;
$("copiar").onclick = async () => {
  await navigator.clipboard.writeText($<HTMLInputElement>("endereco").value);
  $("copiar").textContent = "Copiado";
  setTimeout(() => {
    $("copiar").textContent = "Copiar";
  }, 1500);
};
$<HTMLFormElement>("teste").onsubmit = async (event) => {
  event.preventDefault();
  const input = $<HTMLInputElement>("frase");
  const text = input.value.trim();
  if (!text) return;
  try {
    await ensureSession();
    await api.text(SESSION, text);
    await addLine(text);
    input.value = "";
  } catch (e) {
    fail(e);
  }
};

interface NetworkStatus {
  ligada: boolean;
  ativa: boolean;
  erro: string | null;
  nome?: string;
  receptores?: number;
  fps?: number;
  imagem?: boolean;
  leve?: boolean;
  nitido?: boolean;
  ritmo?: number;
  tamanho?: string;
}
function paintNetwork(info: NetworkStatus): void {
  $<HTMLInputElement>("rede-ligada").checked = info.ligada;
  if (Boolean(info.leve) !== easy) {
    easy = Boolean(info.leve);
    paintAddress();
  }
  const people = info.receptores ?? 0;
  const eased = info.leve
    ? ". Modo leve, para não travar este computador"
    : info.nitido === false
      ? ". Menos nitidez, para não travar este computador"
      : info.ritmo === 30 && look.quadros === 60
        ? ". Este computador não deu conta de 60"
        : "";
  $("rede").textContent = !info.ligada
    ? "Desligada"
    : info.erro
      ? `Com problema: ${info.erro}`
      : !info.imagem
        ? "Preparando a pessoa…"
        : `${info.nome} no ar em ${info.tamanho}, ${Math.round(info.fps ?? 0)} quadros por segundo, conexões: ${people}${eased}`;
}
const refreshNetwork = () =>
  getJson<NetworkStatus>("/v1/tf/rede")
    .then(paintNetwork)
    .catch(() => {
      $("rede").textContent = "O programa foi fechado.";
    });
setInterval(refreshNetwork, 2000);
$<HTMLInputElement>("rede-ligada").onchange = async (event) => {
  const ligada = (event.target as HTMLInputElement).checked;
  await postJson<NetworkStatus>("/v1/tf/rede", { ligada }).then(paintNetwork, fail);
};
$("encerrar").onclick = async () => {
  if (!confirm("Encerrar o TF Libras? A janela de Libras sai do ar.")) return;
  await end();
  await postJson("/v1/tf/encerrar", {}).catch(() => undefined);
  start.disabled = true;
  state.textContent = "Encerrado. Pode fechar esta aba.";
};

const GROUPS = ["correcoes", "frases", "nomes"] as const;
type Glossary = Record<string, Record<string, unknown>>;
let glossary: Glossary = {};
async function showGlossary(): Promise<void> {
  glossary = await getJson<Glossary>("/v1/tf/glossario");
  for (const group of GROUPS) {
    $<HTMLTextAreaElement>(`g-${group}`).value = Object.entries(glossary[group] ?? {})
      .map(([k, v]) => `${k} = ${v}`)
      .join("\n");
  }
}
$("salvar").onclick = async () => {
  const next: Glossary = { ...glossary };
  for (const group of GROUPS) {
    const rows = $<HTMLTextAreaElement>(`g-${group}`)
      .value.split("\n")
      .filter((r) => r.trim());
    const bad = rows.find((r) => !/^\s*[^=]+=\s*\S/.test(r));
    if (bad) {
      $("salvo").textContent = `Falta o = nesta linha: ${bad}`;
      return;
    }
    next[group] = Object.fromEntries(
      rows.map((r) => {
        const at = r.indexOf("=");
        return [r.slice(0, at).trim().toLocaleLowerCase("pt-BR"), r.slice(at + 1).trim()];
      }),
    );
  }
  try {
    await postJson("/v1/tf/glossario", next);
    glossary = next;
    await reloadGlossary();
    $("salvo").textContent = "Salvo. Já está valendo.";
  } catch (e) {
    $("salvo").textContent = e instanceof Error ? e.message : String(e);
  }
};

/** De onde vêm os sinais: fonte, licença, região e quem validou. */
async function paintSource(): Promise<void> {
  const manifest = await getJson<{ license?: string }>("/signs/manifest.json");
  const rows = [
    ["Fonte", "VLibras (Governo Federal), convertidos pelo projeto AutoLibras"],
    ["Quantidade", signs.size.toLocaleString("pt-BR")],
    ["Licença", manifest.license ?? "GPL-3.0"],
    ["Região", "variante nacional do VLibras; pode mudar onde você está"],
    ["Quem validou", "ninguém ainda"],
  ];
  $("sinais").replaceChildren(
    ...rows.flatMap(([name = "", value = ""]) => {
      const [dt, dd] = [document.createElement("dt"), document.createElement("dd")];
      dt.textContent = name;
      dd.textContent = value;
      return [dt, dd];
    }),
  );
}

const state0 = await getJson<ControlState>("/v1/tf/controle");
const { visivel, avatar: person, velocidade, limpar, reiniciar } = state0;
control = { visivel, avatar: person, velocidade, limpar, reiniciar };
look = state0.janela;
for (const name of await getJson<string[]>("/v1/tf/avatares")) avatar.add(new Option(name, name));
paintControl();
paintLook();
paintAddress();
await paintSource().catch(fail);
await showGlossary();
await listDevices(false);
await ensureSession().catch(fail);
await refreshNetwork();
start.disabled = false;
paintState();
