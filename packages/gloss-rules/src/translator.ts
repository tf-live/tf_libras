import type { GlossResult, GlossTranslator } from "@autolibras/core";
import {
  COPULA,
  DESTINATION_WORDS,
  DETERMINERS,
  DROPPED,
  FOI_FORMS,
  IR_AUXILIARY,
  MASCULINE,
  NOT_PLURALS,
  NUMBERS,
  PHRASES,
  SINGULAR_EXCEPTIONS,
} from "./lexicon";
import { normalizeSpeech } from "./normalize";
import { chooseSense, type Discourse, Discourse as DiscourseMemory, onlyVariant } from "./senses";
import {
  COMMON_NAMES,
  PRO_PHRASES,
  PRO_SYNONYMS,
  SER_PASSIVE,
  type UserGlossary,
} from "./tf-lexicon";
import { findVerb, isInfinitive, lookupVerb, toSign, type Vocabulary } from "./verbs";

const MARKERS: Readonly<Record<string, string>> = {
  ".": "[PONTO]",
  "?": "[INTERROGAÇÃO]",
  "!": "[EXCLAMAÇÃO]",
};

const CLITICS = new Set(["me", "te", "se", "lhe", "lhes", "nos"]);

interface Token {
  word: string;
  /** Glosa já resolvida (expressões compostas). */
  gloss?: string;
}

const PHRASE_TABLE = PHRASES.map(([phrase, gloss]) => [phrase.split(" "), gloss] as const).sort(
  (a, b) => b[0].length - a[0].length,
);

/** Maior expressão do dicionário que começa em `index` ("fim de semana" → FIM_DE_SEMANA). */
function vocabularyPhrase(words: string[], index: number, vocabulary: Vocabulary): number {
  for (let size = Math.min(4, words.length - index); size >= 2; size--) {
    if (vocabulary.has(toSign(words.slice(index, index + size).join("_")))) return size;
  }
  return 0;
}

/** Contexto do TF Libras: memória da fala, glossário do usuário e sinônimos. */
export interface GlossContext {
  discourse?: Discourse;
  glossary?: UserGlossary;
  synonyms?: Readonly<Record<string, string>>;
}

const PRO_TABLE = PRO_PHRASES.map(([p, g]) => [p.split(" "), g] as const).sort(
  (a, b) => b[0].length - a[0].length,
);

function mergePhrases(words: string[], vocabulary?: Vocabulary, pro?: GlossContext): Token[] {
  const tokens: Token[] = [];
  for (let i = 0; i < words.length; i++) {
    const own = pro && userPhrase(words, i, pro.glossary);
    if (own) {
      tokens.push({ word: words.slice(i, i + own[0]).join(" "), gloss: own[1] });
      i += own[0] - 1;
      continue;
    }
    const special =
      pro && PRO_TABLE.find(([parts]) => parts.every((part, j) => words[i + j] === part));
    const match =
      special ?? PHRASE_TABLE.find(([parts]) => parts.every((part, j) => words[i + j] === part));
    const size = match ? 0 : vocabulary ? vocabularyPhrase(words, i, vocabulary) : 0;
    if (match) {
      tokens.push({ word: match[0].join(" "), gloss: match[1] });
      i += match[0].length - 1;
    } else if (size > 0) {
      const parts = words.slice(i, i + size);
      tokens.push({ word: parts.join(" "), gloss: toSign(parts.join("_")) });
      i += size - 1;
    } else {
      tokens.push({ word: words[i] as string });
    }
  }
  return tokens;
}

/** Maior expressão do glossário do usuário que começa em `index`. */
function userPhrase(
  words: string[],
  index: number,
  glossary?: UserGlossary,
): [number, string] | undefined {
  let best: [number, string] | undefined;
  for (const [phrase, gloss] of Object.entries(glossary?.frases ?? {})) {
    const parts = phrase.toLocaleLowerCase("pt-BR").split(/\s+/);
    if (parts.every((p, j) => words[index + j] === p) && parts.length > (best?.[0] ?? 0)) {
      best = [parts.length, gloss.toLocaleUpperCase("pt-BR")];
    }
  }
  return best;
}

const PARTICIPLES: Readonly<Record<string, string>> = {
  aberto: "abrir",
  feito: "fazer",
  dito: "dizer",
  visto: "ver",
  escrito: "escrever",
  posto: "pôr",
  entregue: "entregar",
  pago: "pagar",
  eleito: "eleger",
  preso: "prender",
  aceito: "aceitar",
  suspenso: "suspender",
  morto: "matar",
  ganho: "ganhar",
};

/** Verbo de um particípio ("canceladas" → cancelar), se houver sinal para ele. */
function participleVerb(word: string, vocabulary?: Vocabulary): string | undefined {
  const base = word.replace(/s$/, "").replace(/a$/, "o");
  const known = PARTICIPLES[base] ?? PARTICIPLES[word.replace(/s$/, "")];
  const options = known
    ? [known]
    : base.endsWith("ado")
      ? [`${base.slice(0, -3)}ar`]
      : base.endsWith("ido")
        ? [`${base.slice(0, -3)}er`, `${base.slice(0, -3)}ir`]
        : [];
  return options.find((v) => vocabulary?.has(toSign(v)) || lookupVerb(v));
}

/** Subjuntivos irregulares, comuns em avisos ("quem tiver", "façam"). */
const SUBJUNCTIVE = new Map(
  Object.entries({
    ter: "tiver tiverem tivermos tivesse tivessem tivéssemos teríamos teriam teria",
    fazer: "faça façam façamos fizer fizerem fizesse fizessem fizéssemos faria fariam faríamos",
    poder: "puder puderem pudermos possa possam possamos pudesse pudessem pudéssemos poderíamos",
    querer: "quiser quiserem queira queiram quisesse quisessem quiséssemos",
    saber: "souber souberem saiba saibam soubesse soubessem",
    vir: "vier vierem venha venham venhamos",
    trazer: "traga tragam trouxer trouxerem",
    dizer: "diga digam disser disserem",
    ver: "veja vejam vejamos",
    ir: "vá vamos-embora",
    sair: "saia saiam",
    pedir: "peça peçam",
    ouvir: "ouça ouçam",
    dar: "deem der derem",
    ler: "leia leiam",
    seguir: "siga sigam",
    haver: "houver",
  }).flatMap(([lemma, forms]) => forms.split(" ").map((form) => [form, lemma] as const)),
);

const TER_FORMS = new Set(
  "ter terem termos tenho tem têm temos tinha tinham teria teriam tivesse tivessem tendo".split(
    " ",
  ),
);
/** "tem sentido", "tem cuidado": substantivos com cara de particípio. */
const NOT_PERFECT = new Set(
  "sentido cuidado resultado estado mercado partido pedido lado".split(" "),
);

const TIME_FIRST = new Set(["ONTEM", "HOJE", "AMANHÃ", "ANTEONTEM"]);

const SINGULAR_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/ões$/, "ão"],
  [/ães$/, "ão"],
  [/ãos$/, "ão"],
  [/ais$/, "al"],
  [/éis$/, "el"],
  [/óis$/, "ol"],
  [/ns$/, "m"],
  // "milagres", "semestres", "livres": o "e" é da palavra.
  [/([bcdfgptv]r)es$/, "$1e"],
  [/([rz])es$/, "$1"],
  [/([aeiouã])s$/, "$1"],
];

/** Singular aproximado de um substantivo ou adjetivo no plural. */
export function singular(word: string): string {
  if (word.length < 4 || NOT_PLURALS.has(word) || word.endsWith("mos")) return word;
  const exception = SINGULAR_EXCEPTIONS[word];
  if (exception) return exception;
  for (const [pattern, replacement] of SINGULAR_RULES) {
    if (pattern.test(word)) return word.replace(pattern, replacement);
  }
  return word;
}

/** Palavra anterior com conteúdo, pulando pronomes oblíquos ("eu me lembro"). */
function previousWord(
  tokens: Token[],
  index: number,
  skip: ReadonlySet<string>,
): string | undefined {
  for (let i = index - 1; i >= 0; i--) {
    const word = tokens[i]?.word;
    if (word && !skip.has(word)) return word;
  }
  return undefined;
}

// Palavras que podem ficar entre o sujeito e o verbo ("eu sempre escovo").
const SKIP_BEFORE_VERB = new Set([
  ...CLITICS,
  "não",
  "sempre",
  "nunca",
  "também",
  "já",
  "ainda",
  "nem",
  "só",
  "agora",
  "logo",
]);

// Depois de um pronome sujeito, uma palavra ambígua ("costura", "planta") é verbo.
const SUBJECT_PRONOUNS = new Set([
  "a gente",
  "ele",
  "ela",
  "você",
  "nós",
  "eles",
  "elas",
  "vocês",
  "gente",
]);

function glossVerb(
  tokens: Token[],
  index: number,
  word: string,
  vocabulary?: Vocabulary,
): string | undefined {
  const subject = previousWord(tokens, index, SKIP_BEFORE_VERB);
  if (subject !== undefined && SUBJECT_PRONOUNS.has(subject)) {
    const forced = lookupVerb(word, { includeNouns: true }) ?? findVerb(word, vocabulary);
    if (forced && forced.kind === "finite") return forced.lemma;
  }
  const verb = findVerb(word, vocabulary, singular);
  if (!verb) return undefined;
  if (verb.kind === "1sg") {
    // Com "eu" antes ou no início da frase, já que o sujeito costuma ser omitido ("Moro em...").
    const previous = previousWord(tokens, index, SKIP_BEFORE_VERB);
    if (previous === undefined || previous === "eu") return verb.lemma;
    // "E abro agora": depois de conjunção, se a palavra não for também um sinal.
    const joined = /^(?:e|então|mas|agora|aí)$/.test(previous);
    return joined && vocabulary && !vocabulary.has(toSign(word)) ? verb.lemma : undefined;
  }
  const previous = tokens[index - 1]?.word;
  return previous && DETERMINERS.has(previous) ? undefined : verb.lemma;
}

/** Converte "vinte e cinco" em 25; retorna o valor e quantos tokens consumiu. */
function readNumber(tokens: Token[], index: number): [number, number] | undefined {
  const value = NUMBERS[tokens[index]?.word ?? ""];
  if (value === undefined) return undefined;
  const unitWord = tokens[index + 2]?.word ?? "";
  const unit = unitWord === "um" || unitWord === "uma" ? 1 : NUMBERS[unitWord];
  const isTens = value >= 20 && value <= 90 && value % 10 === 0;
  if (isTens && tokens[index + 1]?.word === "e" && unit !== undefined && unit >= 1 && unit <= 9) {
    return [value + unit, 3];
  }
  return [value, 1];
}

interface Sign {
  gloss: string;
  verb: boolean;
}

/**
 * Monta a glosa de uma frase. Trata a negação como o VLibras: unida ao verbo
 * seguinte (NÃO_GOSTAR) ou depois de um predicado não verbal (LONGE NÃO). Trata
 * "muito" como intensidade: no verbo anterior (TRABALHAR(+)) ou na próxima
 * palavra (BONITO(+)).
 */
class GlossBuilder {
  readonly #signs: Sign[] = [];
  #negate = false;
  #intensify = false;

  /** Sentido do último sinal: `LEVANTAR&MÃO` → `MÃO`. */
  get lastSense(): string | undefined {
    return this.#signs.at(-1)?.gloss.split("&")[1]?.replace("(+)", "");
  }

  negate(): void {
    this.#negate = true;
  }

  /** `nextIsContent`: a próxima palavra tem sinal próprio e pode receber a intensidade. */
  intensify(nextIsContent: boolean): void {
    const last = this.#signs.at(-1);
    if (!nextIsContent && last?.verb && !last.gloss.endsWith("(+)")) last.gloss += "(+)";
    else this.#intensify = true;
  }

  push(gloss: string, verb = false): void {
    const sign = this.#intensify ? `${gloss}(+)` : gloss;
    this.#intensify = false;
    if (!this.#negate) {
      this.#signs.push({ gloss: sign, verb });
      return;
    }
    this.#negate = false;
    if (verb) this.#signs.push({ gloss: `NÃO_${sign}`, verb });
    else this.#signs.push({ gloss: sign, verb }, { gloss: "NÃO", verb: false });
  }

  /** Em Libras, o tempo costuma abrir a frase: situa a ação antes de contá-la. */
  timeFirst(): void {
    const at = this.#signs.findIndex((sign) => TIME_FIRST.has(sign.gloss));
    // "até hoje" fica junto.
    if (this.#signs[at - 1]?.gloss === "ATÉ") return;
    if (at > 0) this.#signs.unshift(...this.#signs.splice(at, 1));
  }

  finish(marker: string | undefined): string {
    if (this.#intensify) this.#signs.push({ gloss: "MUITO", verb: false });
    if (this.#negate) this.#signs.push({ gloss: "NÃO", verb: false });
    const glosses = this.#signs.map((sign) => sign.gloss);
    if (glosses.length > 0 && marker) glosses.push(marker);
    return glosses.join(" ");
  }
}

/**
 * Forma do substantivo ou adjetivo: singular e masculino, como nas glosas do
 * VLibras. Com o dicionário, mantém a forma original quando só ela existe
 * (LIBRAS) e usa o masculino de substantivos que não têm sinal no feminino
 * (PROFESSORA → PROFESSOR).
 */
function nounForm(word: string, vocabulary?: Vocabulary, adjective = false): string {
  let base = singular(word);
  if (vocabulary && !vocabulary.has(toSign(base)) && vocabulary.has(toSign(word))) base = word;
  const masculine = MASCULINE[base];
  if (masculine) return masculine;
  if (
    adjective &&
    vocabulary &&
    base.endsWith("a") &&
    vocabulary.has(toSign(`${base.slice(0, -1)}o`))
  ) {
    // "estão muito caras" → CARO, como o VLibras faz com adjetivos.
    return `${base.slice(0, -1)}o`;
  }
  if (!vocabulary || vocabulary.has(toSign(base))) return base;
  const candidates = [
    base.endsWith("ora") ? base.slice(0, -1) : "",
    base.endsWith("a") ? `${base.slice(0, -1)}o` : "",
  ];
  return candidates.find((c) => c && vocabulary.has(toSign(c))) ?? base;
}

function glossSentence(sentence: string, vocabulary?: Vocabulary, pro?: GlossContext): string {
  const trimmed = sentence.trim();
  const marker = MARKERS[trimmed.slice(-1)];
  const words = trimmed.toLocaleLowerCase("pt-BR").match(/[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/gu);
  if (!words) return "";
  const tokens = mergePhrases(words, vocabulary, pro);
  const output = new GlossBuilder();
  // Forma original, com maiúsculas: nomes próprios no meio da frase.
  const cased = pro ? (trimmed.match(/[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/gu) ?? []) : [];
  const starts: number[] = [];
  tokens.reduce((at, token) => (starts.push(at), at + token.word.split(" ").length), 0);
  const has = (sign: string) => vocabulary?.has(sign) ?? false;
  const sense = (sign: string, i: number) => {
    if (!pro) return sign;
    const at = starts[i] ?? 0;
    const chosen = chooseSense(sign, words, at, has, pro.discourse, pro.glossary?.sentidos);
    if (!vocabulary || has(chosen) || chosen !== sign) return chosen;
    const word = words[at] ?? "";
    // "Santos" e "Natividade" também são sobrenomes: só viram cidade depois de "em", "para".
    const capital =
      /^\p{Lu}\p{Ll}/u.test(cased[at] ?? "") &&
      (!COMMON_NAMES.has(word) || /^(?:em|para|até|cidade)$/.test(words[at - 1] ?? ""));
    return onlyVariant(sign, vocabulary, capital) ?? chosen;
  };

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i] as Token;
    const { word } = token;
    const next = tokens[i + 1]?.word;

    if (pro && !token.gloss) {
      const at = starts[i] ?? 0;
      const own = pro.glossary?.nomes?.[word];
      const capital = at > 0 && /^\p{Lu}\p{Ll}/u.test(cased[at] ?? "");
      if (own) {
        output.push(toSign(own));
        continue;
      }
      if (capital && COMMON_NAMES.has(word) && has(toSign(word))) {
        output.push([...toSign(word)].join(" "));
        continue;
      }
      if (word === "porcento") {
        output.push("%");
        continue;
      }
      if (word === "se" && i === 0 && marker !== "[INTERROGAÇÃO]") {
        output.push("SE");
        continue;
      }
      // "por terem colaborado e ajudado": o que se sinaliza é a ação, não o "ter".
      const perfect = TER_FORMS.has(word) && participleVerb(next ?? "", vocabulary);
      if (perfect && /[aií]d[oa]$/.test(next ?? "") && !NOT_PERFECT.has(next ?? "")) {
        let k = i + 1;
        for (; k < tokens.length; k++) {
          const verb =
            tokens[k]?.word === "e" ? "" : participleVerb(tokens[k]?.word ?? "", vocabulary);
          if (verb === undefined) break;
          if (verb) output.push(sense(toSign(verb), k), true);
        }
        i = k - 1;
        continue;
      }
      if (SER_PASSIVE.has(tokens[i - 1]?.word ?? "")) {
        const verb = participleVerb(word, vocabulary);
        if (verb) {
          output.push(sense(toSign(verb), i), true);
          continue;
        }
      }
    }
    if (token.gloss) {
      // "por que" no meio de uma afirmação é conjunção ("não entendo por que ele saiu").
      if (token.gloss === "PORQUE" && i > 0 && marker !== "[INTERROGAÇÃO]") continue;
      output.push(token.gloss);
      continue;
    }
    if (word === "não") {
      output.negate();
      continue;
    }
    if (word === "muito") {
      // "fala muito rápido" → RÁPIDO(+); "gosto muito de café" → GOSTAR(+).
      // Expressões (TODO_DIA, BOM_DIA) não recebem intensidade.
      const nextIsContent =
        next !== undefined &&
        !tokens[i + 1]?.gloss &&
        !DROPPED.has(next) &&
        !COPULA.has(next) &&
        !findVerb(next, vocabulary, singular);
      output.intensify(nextIsContent);
      continue;
    }
    const number = readNumber(tokens, i);
    if (number) {
      output.push(String(number[0]));
      i += number[1] - 1;
      // "às oito" → 8 HORA ("às oito horas" já traz a palavra).
      const after = tokens[i + 1]?.word;
      if (tokens[i - number[1]]?.word === "às" && after !== "hora" && after !== "horas") {
        output.push("HORA");
      }
      continue;
    }
    if (word === "que") {
      // Mantido só no início ("Que legal!"); no meio da frase é conjunção.
      if (i === 0) output.push("QUE");
      continue;
    }
    if (DROPPED.has(word)) continue;
    if (FOI_FORMS.has(word)) {
      if (next && DESTINATION_WORDS.has(next)) output.push("IR", true);
      continue;
    }
    if (COPULA.has(word)) continue;
    if (IR_AUXILIARY.has(word)) {
      if (pro && (next === "ser" || next === "estar")) continue;
      // "vou estudar" → ESTUDAR (o futuro fica nos advérbios de tempo, como no VLibras);
      // "vamos comemorar" é um convite: VAMOS.
      if (word === "vamos" && next && isInfinitive(next)) output.push("VAMOS");
      else if (!(next && isInfinitive(next))) output.push("IR", true);
      continue;
    }

    // "por participarem", "para ouvirmos": infinitivo pessoal.
    const irregular = pro ? SUBJUNCTIVE.get(word) : undefined;
    if (irregular) {
      output.push(sense(toSign(irregular === "haver" ? "ter" : irregular), i), true);
      continue;
    }
    // O objeto já está dentro do sinal (ABRIR&PORTA): não se repete.
    if (pro && output.lastSense === toSign(word)) continue;
    const personal = pro ? /^(.+[aei]r)(?:em|mos)$/u.exec(word)?.[1] : undefined;
    if (personal && lookupVerb(personal)?.lemma === personal) {
      output.push(sense(toSign(personal), i), true);
      continue;
    }
    // Nome próprio não perde o "s" ("Marcos").
    if (
      pro &&
      (starts[i] ?? 0) > 0 &&
      /^\p{Lu}\p{Ll}/u.test(cased[starts[i] ?? 0] ?? "") &&
      !has(toSign(word)) &&
      !has(toSign(singular(word)))
    ) {
      output.push(sense(toSign(word), i));
      continue;
    }

    const lemma = glossVerb(tokens, i, word, vocabulary);
    const previous = tokens[i - 1]?.word ?? "";
    const adjective = COPULA.has(previous) || previous === "muito" || previous === "mais";
    const base = lemma ?? nounForm(word, vocabulary, adjective);
    // Palavras compostas usam "_" como as expressões (GUARDA_CHUVA).
    let sign = toSign(base.replaceAll("-", "_"));
    if (pro && !has(sign)) {
      const other = PRO_SYNONYMS[sign] ?? pro.synonyms?.[sign];
      if (other && other.split(" ").every((o) => has(o))) sign = other;
      else if (/^[A-ZÇ]{2,5}$/.test(cased[starts[i] ?? 0] ?? "")) sign = [...sign].join(" ");
    }
    output.push(sense(sign, i), lemma !== undefined);
  }

  if (pro && marker !== "[INTERROGAÇÃO]") output.timeFirst();
  pro?.discourse?.remember(words.filter((word) => !DROPPED.has(word) && !COPULA.has(word)));
  return output.finish(marker);
}

/**
 * Tradutor do TF Libras: limpa a fala, escolhe o sinal pelo sentido e lembra das
 * frases anteriores. `toGloss` continua sendo o tradutor original.
 */
export function toGlossPro(
  text: string,
  vocabulary?: Vocabulary,
  context: GlossContext = {},
): string {
  let input = text;
  for (const [wrong, right] of Object.entries(context.glossary?.correcoes ?? {})) {
    const safe = wrong.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    input = input.replace(
      new RegExp(`(?<![\\p{L}\\p{N}])${safe}(?![\\p{L}\\p{N}])`, "giu"),
      () => right,
    );
  }
  const sentences = normalizeSpeech(input).match(/[^.!?]+[.!?]*/g) ?? [];
  return sentences
    .map((sentence) => glossSentence(sentence, vocabulary, context))
    .filter(Boolean)
    .join(" ");
}

export class ContextTranslator implements GlossTranslator {
  readonly name = "tf-contexto";
  readonly #discourse = new DiscourseMemory(3);
  #vocabulary: Vocabulary | undefined;
  #glossary: UserGlossary | undefined;
  #synonyms: Readonly<Record<string, string>> | undefined;

  setVocabulary(vocabulary: Vocabulary | undefined): void {
    this.#vocabulary = vocabulary;
  }
  setGlossary(glossary: UserGlossary | undefined): void {
    this.#glossary = glossary;
  }
  setSynonyms(synonyms: Readonly<Record<string, string>> | undefined): void {
    this.#synonyms = synonyms;
  }
  /** Esquece as frases anteriores (troca de assunto ou de palestrante). */
  reset(): void {
    this.#discourse.clear();
  }
  async translate(text: string): Promise<GlossResult> {
    const gloss = toGlossPro(text, this.#vocabulary, {
      discourse: this.#discourse,
      glossary: this.#glossary,
      synonyms: this.#synonyms,
    });
    return { gloss, source: this.name };
  }
}

/**
 * Traduz português para glosa de Libras com regras locais. O dicionário de
 * sinais (opcional) melhora verbos, expressões e formas das palavras.
 */
export function toGloss(text: string, vocabulary?: Vocabulary): string {
  const sentences = text.normalize("NFC").match(/[^.!?]+[.!?]*/g) ?? [];
  return sentences
    .map((sentence) => glossSentence(sentence, vocabulary))
    .filter(Boolean)
    .join(" ");
}

export class RulesTranslator implements GlossTranslator {
  readonly name = "regras";
  #vocabulary: Vocabulary | undefined;

  constructor(vocabulary?: Vocabulary) {
    this.#vocabulary = vocabulary;
  }

  /** Passa a usar o dicionário de sinais (carregado depois, em segundo plano). */
  setVocabulary(vocabulary: Vocabulary | undefined): void {
    this.#vocabulary = vocabulary;
  }

  async translate(text: string): Promise<GlossResult> {
    return { gloss: toGloss(text, this.#vocabulary), source: this.name };
  }
}
