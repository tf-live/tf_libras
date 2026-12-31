import {
  fingerspellLetters,
  type GlossSentence,
  isLetterToken,
  lookupCandidates,
  numberSigns,
  parseGloss,
  type SignToken,
  WH_SIGNS,
} from "./gloss";
import { moodOf } from "./mood";
import { type MouthCue, mouthCues } from "./mouthing";
import { type ClipTempo, HAND_SPEED_LIMIT } from "./tempo";

/** Dados de um sinal no manifest do pacote (tempos em segundos na velocidade 1). */
export interface SignInfo {
  duration: number;
  /** Fim da preparação (a mão saiu do repouso e chegou ao início do sinal). */
  strokeStart: number;
  /** Início do retorno ao repouso. */
  strokeEnd: number;
  /** Posição dos punhos [esquerdo, direito] no início e no fim do trecho principal. */
  hands?: { strokeStart: number[][]; strokeEnd: number[][] };
}

/** O que o planejador precisa saber do pacote de sinais. */
export interface SignCatalog {
  info(name: string): SignInfo | undefined;
  /** Sinal cujo primeiro quadro é a pose de repouso. */
  readonly rest: string | null;
  /** Ritmo de conversa do sinal, se o clipe já foi baixado (opcional). */
  tempo?(name: string): ClipTempo | undefined;
}

export type UnitKind = "sign" | "letter" | "placeholder";

export interface SignUnit {
  kind: UnitKind;
  /** Clipe a tocar; `null` em placeholders (o avatar fica no repouso). */
  clip: string | null;
  /** Texto mostrado para quem acompanha (sinal, letra ou palavra ausente). */
  label: string;
  token: SignToken;
  sentence: number;
  /** Índice da palavra soletrada (ou do número) a que a letra pertence. */
  word?: number;
  /** Letra igual à anterior na mesma palavra (`ANNA`): a mão desliza um pouco para o lado. */
  repeat?: boolean;
}

export type ExpressionCueName =
  | "browUp"
  | "browDown"
  | "surprised"
  | "intense"
  /** Cantos da boca para baixo, da negação. */
  | "mouthDown"
  /** Lábios apertados, da intensidade. */
  | "press"
  /** Emoção da frase, só na boca. */
  | "smile"
  | "grave";

export interface ExpressionCue {
  name: ExpressionCueName;
  start: number;
  end: number;
  weight: number;
}

export interface HeadCue {
  /** `shake`: balanço de negação; `tilt`: cabeça inclinada (pergunta). */
  kind: "shake" | "tilt";
  start: number;
  end: number;
  /** Inclinação para a frente (rad, positivo abaixa o queixo), só em `tilt`. */
  pitch?: number;
}

/** Deslocamento lateral da mão dominante, para repetir uma letra ou um algarismo. */
export interface HandCue {
  kind: "shift";
  start: number;
  end: number;
}

export interface Segment {
  unit: SignUnit;
  clip: string | null;
  /** Início da transição vinda do segmento anterior (tempo da linha do tempo). */
  start: number;
  /** Duração da transição (crossfade de pose para pose). */
  blend: number;
  /** Trecho do clipe que é tocado. */
  from: number;
  to: number;
  /** Velocidade relativa do clipe (sinais intensos ficam mais lentos). */
  rate: number;
  /** Ritmo de conversa do clipe; sem ele, o trecho toca por igual, em `rate`. */
  tempo?: ClipTempo;
  /** Quanto o trecho anda mais depressa que o ritmo de conversa. */
  gain: number;
  /** Quanto a transição aguenta de aceleração sem a mão passar do limite. */
  blendLimit: number;
  /** Pausa parada no fim do trecho. */
  hold: number;
  /** Quanto da chegada e da saída gravadas dá para usar na transição (s, já em `gain`). */
  arrive: number;
  leave: number;
  /** Momento em que termina o trecho principal (sem o retorno ao repouso). */
  strokeEndAt: number;
  end: number;
}

export interface Timeline {
  segments: Segment[];
  expressions: ExpressionCue[];
  head: HeadCue[];
  hand: HandCue[];
  /** Formas da boca que acompanham a palavra de cada sinal. */
  mouth: MouthCue[];
  duration: number;
}

export interface TimelineOptions {
  /** Limites do crossfade entre sinais, conforme a distância entre as mãos. */
  minBlend: number;
  maxBlend: number;
  /** Distância entre as mãos (em comprimentos de braço) que leva ao crossfade máximo. */
  blendDistance: number;
  /** Transição inicial, vinda da pose em que o avatar estiver. */
  firstBlend: number;
  /** Tempo máximo de cada letra no meio de uma palavra soletrada. */
  letterSeconds: number;
  /** Pausa entre frases. */
  sentencePause: number;
  /** Duração do placeholder de um sinal sem clipe nem letras. */
  placeholderSeconds: number;
  /** Velocidade relativa dos sinais com `(+)`. */
  intenseRate: number;
  /** Tempo máximo de uma letra com movimento (J, Z...) no meio de uma palavra. */
  movingLetterSeconds: number;
  /** Inclinação da cabeça na pergunta sim/não e na pergunta QU- (rad). */
  questionPitch: number;
  whQuestionPitch: number;
  /**
   * TF Libras: duração-alvo do trecho principal de um sinal. As gravações são de
   * dicionário, mais lentas que a conversa. 0 mantém o ritmo original.
   */
  naturalStroke: number;
  /** Usa o ritmo de conversa medido em cada clipe, quando houver. */
  conversational: boolean;
  /** Aceleração máxima usada para chegar a `naturalStroke`. */
  maxNaturalRate: number;
  /** Duração-alvo dos sinais de apoio (apontar, possessivos), sempre rápidos na conversa. */
  quickStroke: number;
  /** Preparação e retorno máximos no começo e no fim da frase (0 mantém inteiros). */
  edgeSeconds: number;
  /** A boca forma a palavra de cada sinal, sem voz. */
  mouthing: boolean;
  /** Quanto baixar os cantos da boca para desfazer o meio sorriso que a pessoa tem parada. */
  straightMouth: number;
}

export const DEFAULT_TIMELINE_OPTIONS: TimelineOptions = {
  minBlend: 0.12,
  maxBlend: 0.25,
  blendDistance: 0.8,
  firstBlend: 0.2,
  letterSeconds: 0.35,
  sentencePause: 0.25,
  placeholderSeconds: 0.7,
  intenseRate: 0.8,
  movingLetterSeconds: 0.9,
  questionPitch: 0.09,
  whQuestionPitch: -0.06,
  naturalStroke: 0,
  conversational: false,
  maxNaturalRate: 1.7,
  quickStroke: 0,
  edgeSeconds: 0,
  mouthing: false,
  straightMouth: 0,
};

/** Ajustes para fala ao vivo. */
export const LIVE_TIMELINE_OPTIONS: Partial<TimelineOptions> = {
  naturalStroke: 0.8,
  conversational: true,
  maxNaturalRate: 2.2,
  quickStroke: 0.42,
  maxBlend: 0.38,
  // Sai do descanso devagar, como quem vai começar a falar.
  firstBlend: 0.4,
  edgeSeconds: 0.1,
  sentencePause: 0.22,
  mouthing: true,
};

/** Sinais de apoio não passam disto em relação ao próprio ritmo de conversa. */
const MAX_QUICK_GAIN = 1.3;
/** Comprimento do braço do modelo do programa (m): as distâncias do pacote são em braços. */
const ARM_LENGTH = 0.5;

const QUICK_SIGNS = new Set(
  (
    "EU VOCÊ VOCÊS NÓS ELE ELA ELES ELAS ESSE ESSA ESTE ESTA ISSO AQUI ALI LÁ MEU MINHA NOSSO " +
    "NOSSA SEU SUA DELE COM PARA_QUE PORQUE MAS E SE COMO TER"
  ).split(" "),
);

/**
 * Expressões não manuais. Alcance e direção seguem o material Língua Brasileira de Sinais II
 * (Letras-Libras, UFSC): pergunta aberta franze a testa e ergue de leve a cabeça; pergunta de
 * sim ou não ergue a sobrancelha e abaixa de leve a cabeça; a negação abaixa os cantos da boca
 * e as sobrancelhas em todo o trecho do verbo, e o balanço da cabeça é opcional. Os pesos são
 * HIPÓTESE até pessoas surdas conferirem.
 */
const WH_BASE = 0.65;
const NEGATION_PITCH = 0.05;
// A pessoa da foto já tem um meio sorriso: com 0,35 ele continuava lá numa notícia ruim.
const MOOD_WEIGHT = { smile: 0.55, grave: 0.6 } as const;

/** Letras da datilologia que têm movimento (o trecho principal não pode ser cortado). */
export const MOVING_LETTERS = new Set(["H", "J", "K", "X", "Z", "Ç"]);

/** O punho se desloca mais que isso (em comprimentos de braço) dentro do trecho principal. */
const MOVING_DISTANCE = 0.05;

function findClip(catalog: SignCatalog, names: string[]): string | null {
  return names.find((name) => catalog.info(name)) ?? null;
}

/**
 * Decide o que tocar para cada sinal da glosa: o clipe do sinal, os algarismos de um
 * número, os clipes das partes de um sinal composto (`BOM_DIA` → `BOM` `DIA`), a
 * datilologia letra por letra ou, se nem as letras existirem, um placeholder. Letras
 * soltas seguidas (`A N A`) formam uma palavra soletrada.
 */
export function resolveUnits(sentences: GlossSentence[], catalog: SignCatalog): SignUnit[] {
  const units: SignUnit[] = [];
  let word = 0;
  const spell = (
    token: SignToken,
    s: number,
    parts: Array<{ name: string; label: string }>,
  ): boolean => {
    const found = parts
      .map((p) => ({ ...p, clip: findClip(catalog, [p.name]) }))
      .filter((p) => p.clip);
    if (found.length === 0) return false;
    let prev: string | null = null;
    for (const { label, clip } of found) {
      const kind = label.length === 1 ? "letter" : "sign";
      const repeat = kind === "letter" && clip === prev;
      units.push({ kind, clip, label, token, sentence: s, word, ...(repeat && { repeat }) });
      prev = kind === "letter" ? clip : null;
    }
    word++;
    return true;
  };
  sentences.forEach((sentence, s) => {
    const { signs } = sentence;
    for (let i = 0; i < signs.length; i++) {
      const token = signs[i] as SignToken;
      // Letras soltas seguidas: uma palavra soletrada, com o ritmo da datilologia.
      if (isLetterToken(token) && signs[i + 1] && isLetterToken(signs[i + 1] as SignToken)) {
        let j = i;
        while (signs[j] && isLetterToken(signs[j] as SignToken)) j++;
        const run = signs.slice(i, j);
        let prev: string | null = null;
        for (const letter of run) {
          const clip = findClip(catalog, [letter.base]);
          if (!clip) {
            units.push({
              kind: "placeholder",
              clip: null,
              label: letter.base,
              token: letter,
              sentence: s,
            });
            prev = null;
            continue;
          }
          const repeat = clip === prev;
          units.push({
            kind: "letter",
            clip,
            label: letter.base,
            token: letter,
            sentence: s,
            word,
            ...(repeat && { repeat }),
          });
          prev = clip;
        }
        word++;
        i = j - 1;
        continue;
      }
      const clip = findClip(catalog, lookupCandidates(token));
      if (clip) {
        units.push({ kind: "sign", clip, label: clip, token, sentence: s });
        continue;
      }
      const number = numberSigns(token.base);
      if (number) {
        if (
          !spell(
            token,
            s,
            number.map((name) => ({ name, label: name })),
          )
        ) {
          units.push({ kind: "placeholder", clip: null, label: token.base, token, sentence: s });
        }
        continue;
      }
      const parts = token.base.split("_").filter(Boolean);
      const partClips = parts.length > 1 ? parts.map((p) => findClip(catalog, [p])) : [];
      if (partClips.length > 0 && partClips.every(Boolean)) {
        partClips.forEach((c, k) => {
          units.push({ kind: "sign", clip: c, label: parts[k] ?? "", token, sentence: s });
        });
        continue;
      }
      const spelled = lookupCandidates(token).at(-1) ?? token.base;
      const letters = fingerspellLetters(spelled.replaceAll("_", ""));
      if (
        !spell(
          token,
          s,
          letters.map((name) => ({ name, label: name })),
        )
      ) {
        units.push({ kind: "placeholder", clip: null, label: token.base, token, sentence: s });
      }
    }
  });
  return units;
}

/** A letra (ou o algarismo) tem movimento próprio, que não pode ser cortado. */
export function isMovingLetter(unit: SignUnit, info: SignInfo | undefined): boolean {
  if (MOVING_LETTERS.has(unit.label)) return true;
  const start = info?.hands?.strokeStart;
  const end = info?.hands?.strokeEnd;
  if (!start || !end) return false;
  return start.some((p, k) => {
    const q = end[k] ?? p;
    return Math.hypot(...p.map((c, i) => c - (q[i] ?? c))) > MOVING_DISTANCE;
  });
}

function handDistance(a: SignInfo | undefined, b: SignInfo | undefined): number | null {
  const end = a?.hands?.strokeEnd;
  const start = b?.hands?.strokeStart;
  if (!end || !start) return null;
  let max = 0;
  for (let k = 0; k < Math.min(end.length, start.length); k++) {
    const p = end[k] ?? [];
    const q = start[k] ?? [];
    const d = Math.hypot(
      (p[0] ?? 0) - (q[0] ?? 0),
      (p[1] ?? 0) - (q[1] ?? 0),
      (p[2] ?? 0) - (q[2] ?? 0),
    );
    max = Math.max(max, d);
  }
  return max;
}

/**
 * Monta a linha do tempo: cada sinal toca só o trecho principal (a preparação do
 * primeiro e o retorno do último são mantidos), com crossfade entre o fim de um e o
 * início do próximo. Também gera as trilhas de expressão facial e de cabeça.
 */
export function buildTimeline(
  units: SignUnit[],
  sentences: GlossSentence[],
  catalog: SignCatalog,
  options: Partial<TimelineOptions> = {},
): Timeline {
  const o = { ...DEFAULT_TIMELINE_OPTIONS, ...options };
  const segments: Segment[] = [];
  let time = 0;
  units.forEach((unit, i) => {
    const prev = units[i - 1];
    const next = units[i + 1];
    const first = i === 0;
    const last = i === units.length - 1;
    const clip = unit.clip ?? catalog.rest;
    const measured = clip && o.conversational ? catalog.tempo?.(clip) : undefined;
    const listed = clip ? catalog.info(clip) : undefined;
    const info =
      listed && measured
        ? { ...listed, strokeStart: measured.stroke[0], strokeEnd: measured.stroke[1] }
        : listed;
    let from = 0;
    let to = 0;
    let hold = 0;
    if (unit.kind === "placeholder" || !info) {
      hold = o.placeholderSeconds;
    } else {
      from = first ? 0 : info.strokeStart;
      to = last ? info.duration : info.strokeEnd;
      if (o.edgeSeconds > 0) {
        if (first) from = Math.max(0, info.strokeStart - o.edgeSeconds);
        if (last) to = Math.min(info.duration, info.strokeEnd + o.edgeSeconds);
      }
      if (measured) {
        // Com o ritmo medido, a chegada e a saída são da transição. Tocar um pedaço da subida
        // gravada depois dela fazia a mão quase parar e saltar para o lugar do sinal.
        from = info.strokeStart;
        to = info.strokeEnd;
      }
      const spellingOn =
        unit.kind === "letter" && next?.kind === "letter" && next.word === unit.word;
      if (spellingOn) {
        const limit = isMovingLetter(unit, info) ? o.movingLetterSeconds : o.letterSeconds;
        to = Math.min(to, info.strokeStart + limit);
      }
      if (!last && next && next.sentence !== unit.sentence) hold = o.sentencePause;
    }
    let blend = o.firstBlend;
    let blendLimit = o.conversational ? 1.25 : Number.POSITIVE_INFINITY;
    if (!first) {
      const prevInfo = prev?.clip ? catalog.info(prev.clip) : undefined;
      const before = prev?.clip && o.conversational ? catalog.tempo?.(prev.clip) : undefined;
      const d =
        before && measured
          ? before.distanceTo(measured) / ARM_LENGTH
          : handDistance(prevInfo, listed);
      blend =
        d === null
          ? o.maxBlend
          : Math.min(o.maxBlend, o.minBlend + ((o.maxBlend - o.minBlend) * d) / o.blendDistance);
      // A mão que vira ou muda de forma sem sair do lugar também precisa de tempo.
      if (before && measured) {
        blend = Math.max(blend, Math.min(o.maxBlend, before.turnTo(measured)));
      }
      // Na transição a mão chega a 1,5 vez a velocidade média dela.
      const peak = (1.5 * (d ?? 0.6) * ARM_LENGTH) / blend;
      if (o.conversational) blendLimit = Math.max(1, HAND_SPEED_LIMIT / Math.max(peak, 1e-3));
    }
    const stroke = info ? info.strokeEnd - info.strokeStart : 0;
    const target =
      o.quickStroke > 0 && QUICK_SIGNS.has(unit.label) ? o.quickStroke : o.naturalStroke;
    const natural =
      target > 0 && unit.kind === "sign"
        ? Math.min(o.maxNaturalRate, Math.max(1, stroke / target))
        : 1;
    const emphasis = unit.token.intense && unit.kind === "sign" ? o.intenseRate : 1;
    const tempo = unit.kind === "sign" ? measured : undefined;
    const spoken = tempo?.length(from, to) ?? 0;
    const quick = o.quickStroke > 0 && QUICK_SIGNS.has(unit.label);
    const gain =
      emphasis * (quick ? Math.min(MAX_QUICK_GAIN, Math.max(1, spoken / o.quickStroke)) : 1);
    const rate = tempo && spoken > 0 ? ((to - from) * gain) / spoken : natural * emphasis;
    const play = tempo ? spoken / gain : (to - from) / rate;
    const strokeTo = info && last ? Math.min(to, info.strokeEnd) : to;
    // O que o trecho já avançou para fora do principal não conta de novo.
    const margin = (seconds: number, used: number) => Math.max(0, seconds - used) / gain;
    const arrive = margin(measured?.arrive ?? 0, info ? info.strokeStart - from : 0);
    const cut = !info || to < info.strokeEnd - 1e-6;
    const leave = cut ? 0 : margin(measured?.leave ?? 0, to - info.strokeEnd);
    const segment: Segment = {
      unit,
      clip,
      start: time,
      blend,
      from,
      to,
      rate,
      tempo,
      gain,
      blendLimit,
      hold,
      arrive,
      leave,
      strokeEndAt:
        time + blend + (strokeTo - from) / rate + (unit.kind === "placeholder" ? hold : 0),
      end: time + blend + play + hold,
    };
    segments.push(segment);
    time = segment.end;
  });

  const expressions: ExpressionCue[] = [];
  const head: HeadCue[] = [];
  const hand: HandCue[] = [];
  for (const seg of segments) {
    if (seg.unit.repeat) hand.push({ kind: "shift", start: seg.start, end: seg.strokeEndAt });
  }
  sentences.forEach((sentence, s) => {
    const own = segments.filter((seg) => seg.unit.sentence === s);
    const firstSeg = own[0];
    const lastSeg = own.at(-1);
    if (!firstSeg || !lastSeg) return;
    const start = firstSeg.start;
    const end = lastSeg.strokeEndAt + 0.15;
    if (sentence.type === "question") {
      expressions.push({ name: "browUp", start, end, weight: 1 });
      head.push({ kind: "tilt", start, end, pitch: o.questionPitch });
    }
    if (sentence.type === "whQuestion") {
      // A testa franze na frase toda e chega ao máximo no interrogativo, onde a marca se
      // concentrou no estudo da Revista de Estudos da Linguagem (UFMG, v. 30, n. 1, 2022).
      expressions.push({ name: "browDown", start, end, weight: WH_BASE });
      for (const seg of own) {
        if (!WH_SIGNS.has(seg.unit.token.base)) continue;
        expressions.push({ name: "browDown", start: seg.start, end, weight: 1 });
        break;
      }
      head.push({ kind: "tilt", start, end, pitch: o.whQuestionPitch });
    }
    if (sentence.type === "exclamation") {
      // Sobrancelha erguida e cabeça levemente para cima; olho arregalado seria susto.
      expressions.push({ name: "browUp", start, end, weight: 0.55 });
      head.push({ kind: "tilt", start, end, pitch: o.whQuestionPitch * 0.7 });
    }
    if (sentence.condition) {
      const inside = new Set(sentence.signs.slice(0, sentence.condition));
      const last = own.filter((seg) => inside.has(seg.unit.token)).at(-1);
      // Erguida só na condição: o resto da frase volta ao neutro.
      if (last && sentence.type !== "question") {
        expressions.push({ name: "browUp", start, end: last.end + 0.1, weight: 0.9 });
      }
    }
    const mood = moodOf(sentence);
    if (mood) expressions.push({ name: mood, start, end, weight: MOOD_WEIGHT[mood] });
    // Pergunta e negação começam com a boca reta, e não só no sinal que nega.
    const serious = sentence.type === "question" || sentence.type === "whQuestion";
    if (!mood && o.straightMouth > 0 && (serious || sentence.signs.some((sign) => sign.negated))) {
      expressions.push({ name: "mouthDown", start, end, weight: o.straightMouth });
    }
  });
  // Negação e intensidade valem para o sinal (ou as letras/partes) do token.
  const tokens = [...new Set(segments.map((seg) => seg.unit.token))];
  tokens.forEach((token, i) => {
    const own = segments.filter((seg) => seg.unit.token === token);
    let firstSeg = own[0];
    let lastSeg = own.at(-1);
    if (!firstSeg || !lastSeg) return;
    if (token.negated) {
      // O rosto nega o verbo inteiro, e não só o NÃO: antes dele ou, no fim da frase, depois.
      const same = (other: SignToken | undefined) =>
        segments.filter(
          (seg) =>
            other && seg.unit.token === other && seg.unit.sentence === firstSeg?.unit.sentence,
        );
      if (token.base === "NÃO" || !token.base.startsWith("NÃO_")) {
        const next = same(tokens[i + 1]);
        const previous = same(tokens[i - 1]);
        if (next.length > 0) lastSeg = next.at(-1) ?? lastSeg;
        else if (previous.length > 0) firstSeg = previous[0] ?? firstSeg;
      }
      const start = firstSeg.start + firstSeg.blend;
      const end = lastSeg.strokeEndAt;
      head.push({ kind: "shake", start, end });
      head.push({ kind: "tilt", start, end, pitch: NEGATION_PITCH });
      expressions.push({ name: "browDown", start, end, weight: 0.6 });
      expressions.push({ name: "mouthDown", start, end, weight: 0.75 });
    }
    if (token.intense) {
      const start = firstSeg.start + firstSeg.blend;
      const end = lastSeg.strokeEndAt;
      expressions.push({ name: "intense", start, end, weight: 0.5 });
      expressions.push({ name: "press", start, end, weight: 0.5 });
    }
  });
  const mouth = o.mouthing
    ? segments.flatMap((seg, i) => {
        if (seg.unit.kind === "placeholder") return [];
        // Palavra soletrada: a boca diz a palavra inteira, devagar, enquanto a mão soletra.
        const spelled = (other: Segment | undefined) =>
          seg.unit.kind === "letter" &&
          !/\d/.test(seg.unit.label) &&
          other?.unit.kind === "letter" &&
          other.unit.word === seg.unit.word;
        if (spelled(segments[i - 1])) return [];
        let last = i;
        while (spelled(segments[last + 1])) last++;
        const label = segments.slice(i, last + 1).reduce((word, s) => word + s.unit.label, "");
        // A palavra começa quando a mão está chegando, como na fala de quem interpreta.
        const start = seg.start + 0.55 * seg.blend;
        const end = (segments[last] ?? seg).strokeEndAt + 0.08;
        return mouthCues(label, start, end - start, last > i);
      })
    : [];
  return { segments, expressions, head, hand, mouth, duration: time };
}

/** Atalho: glosa → linha do tempo. */
export function planGloss(
  gloss: string,
  catalog: SignCatalog,
  options: Partial<TimelineOptions> = {},
): Timeline {
  const sentences = parseGloss(gloss);
  return buildTimeline(resolveUnits(sentences, catalog), sentences, catalog, options);
}

/** Segmento ativo no instante `t` (o último, depois do fim). */
export function segmentAt(timeline: Timeline, t: number): Segment | undefined {
  const { segments } = timeline;
  for (const segment of segments) {
    if (t < segment.end) return segment;
  }
  return segments.at(-1);
}
