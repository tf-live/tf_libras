/** Peças comuns ao painel e à janela do TF Libras. Tudo vem do servidor local. */
import { ContextTranslator, type UserGlossary } from "@autolibras/gloss-rules";

export interface Control {
  visivel: boolean;
  avatar: string;
  velocidade: number;
  limpar: number;
  reiniciar: number;
}
/** Aparência da janela de Libras, escolhida no painel. */
export interface WindowLook {
  /** Cor do fundo, ou vazio para transparente. */
  fundo: string;
  roupa: string;
  aviso: boolean;
  /** A boca forma a palavra do sinal, sem voz. */
  boca: boolean;
  quadros: number;
}
export type ControlState = Control & {
  glossario: number;
  janela: WindowLook;
  /** Quadros por segundo da saída de rede e se dá para desenhar com nitidez máxima. */
  ritmo: number;
  nitido: boolean;
};

export const NOTICE = "Tradução automática";

export async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(path, { cache: "no-store" });
  if (!response.ok) throw new Error(`${path}: erro ${response.status}`);
  return (await response.json()) as T;
}

export async function postJson<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const detail = (await response.json().catch(() => ({}))) as { detail?: unknown };
    throw new Error(typeof detail.detail === "string" ? detail.detail : `Erro ${response.status}`);
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

/** Tradutor com os sinais do pacote local, os sinônimos e o glossário da produção. */
export async function createTranslator(): Promise<{
  translator: ContextTranslator;
  signs: ReadonlySet<string>;
  reloadGlossary: () => Promise<void>;
}> {
  const translator = new ContextTranslator();
  const [manifest, synonyms] = await Promise.all([
    getJson<{ signs: Record<string, unknown> }>("/signs/manifest.json"),
    getJson<Record<string, string>>("/sinonimos.json").catch(() => ({})),
  ]);
  const signs = new Set(Object.keys(manifest.signs));
  translator.setVocabulary(signs);
  translator.setSynonyms(synonyms);
  const reloadGlossary = async () =>
    translator.setGlossary(await getJson<UserGlossary>("/v1/tf/glossario"));
  await reloadGlossary();
  return { translator, signs, reloadGlossary };
}
