/**
 * TF Libras: limpeza do texto antes da glosa.
 * Hesitações, números por extenso, horas, dinheiro e porcentagem.
 */
const UNITS: Record<string, number> = {
  um: 1,
  uma: 1,
  dois: 2,
  duas: 2,
  três: 3,
  quatro: 4,
  cinco: 5,
  seis: 6,
  sete: 7,
  oito: 8,
  nove: 9,
  dez: 10,
  onze: 11,
  doze: 12,
  treze: 13,
  quatorze: 14,
  catorze: 14,
  quinze: 15,
  dezesseis: 16,
  dezessete: 17,
  dezoito: 18,
  dezenove: 19,
};
const TENS: Record<string, number> = {
  vinte: 20,
  trinta: 30,
  quarenta: 40,
  cinquenta: 50,
  sessenta: 60,
  setenta: 70,
  oitenta: 80,
  noventa: 90,
};
const HUNDREDS: Record<string, number> = {
  cem: 100,
  cento: 100,
  duzentos: 200,
  duzentas: 200,
  trezentos: 300,
  trezentas: 300,
  quatrocentos: 400,
  quatrocentas: 400,
  quinhentos: 500,
  quinhentas: 500,
  seiscentos: 600,
  seiscentas: 600,
  setecentos: 700,
  setecentas: 700,
  oitocentos: 800,
  oitocentas: 800,
  novecentos: 900,
  novecentas: 900,
};

/** 3 = centena, 2 = dezena, 1 = unidade (10 a 19 ocupam dezena e unidade). */
function part(word: string | undefined): [value: number, level: number] | undefined {
  if (!word) return undefined;
  const w = word.toLocaleLowerCase("pt-BR");
  if (Object.hasOwn(HUNDREDS, w)) return [HUNDREDS[w] as number, 3];
  if (Object.hasOwn(TENS, w)) return [TENS[w] as number, 2];
  if (Object.hasOwn(UNITS, w)) return [UNITS[w] as number, 1];
  return undefined;
}

/** Lê um número por extenso a partir de `start`; "mil" e "milhões" multiplicam o grupo. */
function readSpelled(words: string[], start: number): { value: number; size: number } | undefined {
  let total = 0;
  let group = 0;
  let level = 4;
  let i = start;
  let size = 0;
  const lower = (k: number) => words[k]?.toLocaleLowerCase("pt-BR");
  while (i < words.length) {
    const joined = size > 0 && lower(i) === "e";
    const k = joined ? i + 1 : i;
    const w = lower(k);
    if (w === "mil" && !joined) {
      total += (group || 1) * 1000;
      group = 0;
      level = 4;
    } else if ((w === "milhão" || w === "milhões") && group > 0 && !joined) {
      total += group * 1_000_000;
      group = 0;
      level = 4;
    } else {
      const p = part(w);
      // Sem "e", só um grupo novo depois de mil ("mil duzentos"): "dois três" são dois números.
      if (!p || p[1] >= level || (size > 0 && !joined && level !== 4)) break;
      if (p[1] === 1 && p[0] >= 10 && level < 3) break;
      group += p[0];
      level = p[1];
    }
    i = k + 1;
    size = i - start;
  }
  return size > 0 ? { value: total + group, size } : undefined;
}

function spelledNumbers(text: string): string {
  const pieces = text.split(/(\s+|[.,;:!?]+)/).filter((p) => p !== "");
  const out: string[] = [];
  let run: string[] = [];
  const flush = () => {
    for (let i = 0; i < run.length; ) {
      const hit = readSpelled(run, i);
      // "um"/"uma" sozinhos quase sempre são artigo.
      const article = hit?.size === 1 && /^uma?$/i.test(run[i] as string);
      if (hit && !article) {
        out.push(String(hit.value));
        i += hit.size;
      } else out.push(run[i++] as string);
    }
    run = [];
  };
  for (const piece of pieces) {
    if (/^\s+$/.test(piece)) continue;
    if (/^[.,;:!?]+$/.test(piece)) {
      flush();
      out.push(`\u0001${piece}`);
    } else run.push(piece);
  }
  flush();
  return out.join(" ").replaceAll(" \u0001", "").replaceAll("\u0001", "");
}

const FILLERS =
  /(^|[\s,])(?:né|eh+|ahn?|hã|hum+|éé+|tipo assim|quer dizer|sabe assim|digamos assim)(?=[\s,.!?]|$)/giu;

/** Jeito de falar que, ao pé da letra, daria o sinal errado. */
const COLLOQUIAL: ReadonlyArray<readonly [RegExp, string]> = [
  // "impossível, né?" afirma; se virasse pergunta, o rosto do sinal mudaria.
  [/\s*,\s*(?:né|tá|tá bom|viu|ok)\s*\?/giu, "."],
  // "tá" no fim é só confirmação; no meio é "está".
  [
    /(?<!(?:^|[^\p{L}])(?:você|vocês|ele|ela|eu|não|como|já|onde|gente|tudo|aqui|ali|lá|bem|isso))\s+tá(?=\s*(?:[.,!]|$))/giu,
    "",
  ],
  [/(?<!\p{L})tá(?!\p{L})/giu, "está"],
  [/(?<!\p{L})tô(?!\p{L})/giu, "estou"],
  [/(?<!\p{L})tava(m?)(?!\p{L})/giu, "estava$1"],
  [/(?<!\p{L})cê(?!\p{L})/giu, "você"],
  [/(?<!\p{L})(d|pel)a gente(?!\p{L})/giu, "de nós"],
  [/(?<!\p{L})graças (?:a|ao|aos|à|às)(?!\p{L})(?! deus)/giu, "por causa de"],
  [/(?<!\p{L})vest(?:ir|iu|iram|ido|imos|indo|e|em) a camisa(?!\p{L})/giu, "dedicar"],
  [/(?<!\p{L})gostar(?:ia|iam|íamos)(?:\s+(?:de|é|eh))*(?=\s+\p{L}+r(?!\p{L}))/giu, "quero"],
  // "tem que fazer": em Libras é PRECISAR, não TER.
  [
    /(?<!\p{L})(?:tem|têm|tenho|temos|tinha|teve|tiver) (?:que|de) (?=\p{L}+[aei]r(?!\p{L}))/giu,
    "precisa ",
  ],
  [/(?<!\p{L})se por acaso(?!\p{L})/giu, "se"],
  // "passou por uma reforma" não é passar roupa nem passar tempo: é ter tido uma reforma.
  [
    /(?<!\p{L})pass(?:ou|aram|ar|amos|a|am) por (?=(?:um|uma|uns|umas|várias|muitas|grandes?)?\s*(?:reforma|mudança|cirurgia|transformaç|dificuldade|treinamento|process|crise|avaliaç|problema|momento|fase|período|situaç))/giu,
    "teve ",
  ],
  [/(?<!\p{L})se não foss(?:e|em)(?!\p{L})/giu, "sem"],
  // Dizer o nome não é chamar alguém.
  [/(?<!\p{L})(?:eu\s+)?me chamo(?!\p{L})/giu, "meu nome é"],
  [
    /(?<!\p{L})como (?:é que )?(?:você|o senhor|a senhora) se chama(?!\p{L})/giu,
    "qual é o seu nome",
  ],
  // "mandar" é dar ordem; mandar um vídeo é enviar.
  [
    /(?<!\p{L})mand(ar|a|e|o|ou|ei|em|am|aram|amos|ando|ado)(?=\s+(?:o|a|os|as|um|uma|uns|umas|esse|essa|este|esta|seu|sua|meu|minha)?\s*(?:vídeo|foto|arquivo|mensagem|documento|link|e-mail|email|dinheiro|áudio|convite|material|apresentação|slide|currículo|proposta|orçamento)s?(?!\p{L}))/giu,
    "envi$1",
  ],
];

/** Formas que só aparecem depois de "se" e "quando" com sentido de condição. */
const FUTURE =
  "houver|tiver|tiverem|tivermos|for|forem|puder|puderem|pudermos|quiser|quiserem|quisermos|" +
  "estiver|estiverem|fizer|fizerem|vier|vierem|der|derem|precisar|precisarem|precisarmos|chover|" +
  "acontecer|faltar|quebrar|cair|terminar|terminarem|acabar|acabarem|chegar|chegarem|começar|" +
  "começarem|sair|saírem|voltar|voltarem|ligar|desligar|travar|falhar";
const CONDITION_LAST = new RegExp(
  `^([^,;:?]{4,80}?)\\s+((?:se|quando)\\s+(?:(?:você|vocês|ele|ela|eles|elas|alguém|todos|todas|tudo|todo mundo|(?:o|a|os|as|algum|alguma)\\s+\\p{L}+)\\s+)?(?:não\\s+)?(?:${FUTURE})(?:\\s+[^,;:?]*?)?)([.!])$`,
  "iu",
);

/**
 * "Me avise quando terminar" → "quando terminar, me avise": a condição vem antes. É a ordem
 * dos exemplos de condicional em Libras de Figueiredo e Lourenço (2019), e assim a sobrancelha
 * marca o pedaço certo.
 */
function conditionFirst(sentence: string): string {
  const found = CONDITION_LAST.exec(sentence.trim());
  if (!found) return sentence;
  const [, main = "", condition = "", end = "."] = found;
  // "não sei se", "ver se", "saber quando": aí é pergunta indireta, e não condição.
  if (
    /(?:^|\s)(?:se|quando|que|sei|sabe|sabem|sabemos|saber|ver|veja|vejam|perguntar?|pergunte|perguntou|dizer|diga)$/iu.test(
      main,
    )
  ) {
    return sentence;
  }
  const start = /^\p{Lu}\p{Ll}*(?=\s)/u.exec(main)?.[0] ?? "";
  return ` ${condition}, ${start.toLocaleLowerCase("pt-BR")}${main.slice(start.length)}${end}`;
}

function colloquial(input: string): string {
  let text = input;
  for (const [pattern, to] of COLLOQUIAL) text = text.replace(pattern, to);
  return text;
}

/** Abreviações: o ponto delas não pode virar fim de frase. */
const ABBREVIATIONS: ReadonlyArray<readonly [RegExp, string]> = [
  [/(?<!\p{L})dr\./giu, "doutor"],
  [/(?<!\p{L})dra\./giu, "doutora"],
  [/(?<!\p{L})srs?\./giu, "senhor"],
  [/(?<!\p{L})sras?\./giu, "senhora"],
  [/(?<!\p{L})prof\./giu, "professor"],
  [/(?<!\p{L})profa\./giu, "professora"],
  [/(?<!\p{L})eng\./giu, "engenheiro"],
  [/(?<!\p{L})av\./giu, "avenida"],
  [/(?<!\p{L})tel\./giu, "telefone"],
  [/(?<!\p{L})etc\./giu, "etc"],
];

export function normalizeSpeech(input: string): string {
  let text = input.normalize("NFC");
  for (const [pattern, to] of ABBREVIATIONS) text = text.replace(pattern, to);
  // "ajude-me" → "me ajude".
  text = text.replace(
    /(?<![\p{L}-])(\p{L}+)-(me|te|nos|lhe|lhes)(?![\p{L}-])/giu,
    (_, verb: string, who: string) => `${who.toLowerCase()} ${verb.toLowerCase()}`,
  );
  // Preço antes dos números por extenso, senão a vírgula separa os centavos.
  text = text.replace(/R\$\s*([\d.]+)(?:,(\d{2}))?/g, (_, r: string, c?: string) => {
    const whole = r.replaceAll(".", "");
    return c && c !== "00" ? `${whole} reais e ${Number(c)} centavos` : `${whole} reais`;
  });
  text = colloquial(text);
  text = text.replace(FILLERS, "$1");
  text = text.replace(/^\s*(?:então|bom|olha|bem|aí|daí)\s*,/iu, "");
  // "Então fizemos": só liga a fala, e cada sinal a menos é atraso a menos.
  text = text.replace(/^\s*(?:mas\s+|e\s+)?então\s+(?=\S)/iu, "");
  text = text.replace(/(?<!\p{L})realmente(?!\p{L})/giu, "");
  // Repetições de gagueira: "vai, vai", "o som, o som".
  text = text.replace(
    /(^|[\s,])((?:[\p{L}]+\s+)?[\p{L}]+)(?:\s*,?\s+\2)+(?=[\s,.!?]|$)/giu,
    (all, a, b) => (/^(muito|bem|não|sim|logo)$/i.test(b) ? all : `${a}${b}`),
  );
  // Números colados e separadores que quebrariam a frase.
  text = text.replace(/(\d)\.(\d{3})(?!\d)/g, "$1$2").replace(/(\d)\.(\d{3})(?!\d)/g, "$1$2");
  text = text.replace(/\b(\d{1,2})\s*[h:]\s*(\d{2})\b/gi, (_, h, m) =>
    m === "00" ? `${h} horas` : `${h} horas ${Number(m)}`,
  );
  text = text.replace(/\b(\d{1,2})\s*h\b/gi, "$1 horas");
  text = text.replace(/\bpor cento\b/gi, "%");
  text = spelledNumbers(text);
  text = text.replace(/R\$\s*(\d+)(?:,00)?(?:,(\d{2}))?/g, (_, r, c) =>
    c ? `${r} reais ${c} centavos` : `${r} reais`,
  );
  text = text.replace(/\s*%/g, " porcento");
  text = text.replace(/(?<!\p{L})[àa]s (\d{1,2})(?! ?(?:horas?\b|\d))/giu, "às $1 horas");
  text = text.replace(/(?<!\p{L})[àa] uma hora(?!\p{L})/giu, () => "1 horas");
  text = text.replace(/[^.!?]+[.!?]*/g, conditionFirst);
  return text
    .replace(/(?:\s*,)+/g, ",")
    .replace(/^[\s,]+/, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}
