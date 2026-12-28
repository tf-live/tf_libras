/**
 * Concordância verbal. Em Libras, verbos como AVISAR, AJUDAR e PERGUNTAR mostram quem faz e
 * quem recebe pela direção do movimento (Quadros e Karnopp, 2004). O pacote de sinais tem
 * essas formas (`2S_AVISAR_1S`): sem elas, "me avise" virava só AVISAR, e o "me" sumia.
 */
import { lookupVerb, type Vocabulary } from "./verbs";

export type Person = "1S" | "2S" | "3S" | "1P" | "2P" | "3P";

const words = (list: string) => new Set(list.trim().split(/\s+/));

const PRONOUNS: Readonly<Record<string, Person>> = {
  eu: "1S",
  tu: "2S",
  você: "2S",
  senhor: "2S",
  senhora: "2S",
  ele: "3S",
  ela: "3S",
  nós: "1P",
  "a gente": "1P",
  vocês: "2P",
  eles: "3P",
  elas: "3P",
};
const CLITICS: Readonly<Record<string, Person>> = {
  me: "1S",
  te: "2S",
  lhe: "3S",
  nos: "1P",
  lhes: "3P",
};
const PRONOUN_SIGNS: Readonly<Record<Person, string>> = {
  "1S": "EU",
  "2S": "VOCÊ",
  "3S": "ELE",
  "1P": "NÓS",
  "2P": "VOCÊS",
  "3P": "ELES",
};
/** "para mim", "a você". */
const TOWARDS = words("para pra a ao à");

/** Verbos em que "me", "te" e "nos" são mesmo quem recebe a ação. */
const TAKES_PERSON = words(`
  AVISAR AJUDAR CHAMAR LIGAR MANDAR ENVIAR DAR MOSTRAR DIZER FALAR CONTAR PERGUNTAR RESPONDER
  EXPLICAR ENSINAR PAGAR PEDIR EMPRESTAR DEVOLVER CONVIDAR ENTREGAR TRAZER LEVAR VER OLHAR OUVIR
  ESCUTAR ESPERAR ACOMPANHAR ENCONTRAR PROCURAR AGRADECER RESPEITAR PROTEGER CONHECER BUSCAR
  ENTENDER INFORMAR COMUNICAR CONVENCER ABRAÇAR SALVAR VISITAR RECEBER ACONSELHAR APOIAR
`);

/** Entre o sujeito e o verbo podem vir estas palavras. */
const BETWEEN = words(`
  não sempre nunca também já ainda nem só agora logo depois me te se lhe nos lhes por favor
`);
const MODALS = words(`
  posso pode podem podemos podia podiam poderia poderiam vou vai vamos vão ia iam quero quer
  querem queremos queria preciso precisa precisam precisamos consigo consegue conseguem devo deve
  devem deveria quiser quiserem puder puderem
`);

export interface AgreementInput {
  tokens: ReadonlyArray<{ word: string; gloss?: string }>;
  index: number;
  /** Sinal do verbo no infinitivo (`AVISAR`). */
  sign: string;
  vocabulary: Vocabulary;
  /** Há vírgula (ou ponto e vírgula) logo antes deste token? */
  breakBefore: (index: number) => boolean;
}

export interface Agreement {
  /** Forma direcional, quando o pacote tem. */
  gloss?: string;
  /** Pronome de quem recebe, sinalizado depois do verbo quando não há forma direcional. */
  after?: string;
  /** O pronome do sujeito já está dentro do sinal. */
  subject?: string;
  /** Palavras já usadas. */
  skip: number[];
}

/** Quem pratica a ação, pela palavra anterior e pela terminação do verbo. */
function subjectOf({ tokens, index, breakBefore }: AgreementInput): Person | undefined {
  const word = tokens[index]?.word ?? "";
  const fromModal = (modal: string): Person | undefined =>
    /^(?:posso|vou|quero|preciso|consigo|devo)$/.test(modal)
      ? "1S"
      : modal.endsWith("mos")
        ? "1P"
        : undefined;
  let modal: string | undefined;
  for (let i = index - 1; i >= 0 && !breakBefore(i + 1); i--) {
    const previous = tokens[i]?.word ?? "";
    const pronoun = PRONOUNS[previous];
    if (pronoun) return pronoun;
    if (MODALS.has(previous)) modal ??= previous;
    else if (!BETWEEN.has(previous)) return modal ? (fromModal(modal) ?? "3S") : "3S";
  }
  if (modal) return fromModal(modal) ?? "2S";
  if (/mos$/.test(word)) return "1P";
  const form = lookupVerb(word);
  if (form?.kind === "1sg") return "1S";
  const lemma = form?.lemma ?? "";
  if (lemma === word) return undefined;
  if (/(?:ou|eu|iu)$/.test(word)) return "3S";
  // "avisem" e "respondam" são pedidos; "avisaram" e "avisam" são terceiros.
  if (/m$/.test(word)) return /ar$/.test(lemma) === /em$/.test(word) ? "2S" : "3P";
  return "2S";
}

interface Target {
  person: Person;
  skip: number[];
  /** "para mim": sem forma direcional, a frase já sinaliza a pessoa sozinha. */
  phrase?: boolean;
}

/** Quem recebe a ação: "me avise", "aviso você", "mande para mim". */
function targetOf({ tokens, index, sign, breakBefore }: AgreementInput): Target | undefined {
  const word = tokens[index]?.word ?? "";
  const before = tokens[index - 1]?.word ?? "";
  const clitic = breakBefore(index) ? undefined : CLITICS[before];
  // "nos palcos" é em + os: com pronome, o verbo não termina em "s".
  if (clitic && !(before === "nos" && word.endsWith("s"))) return { person: clitic, skip: [] };
  for (let i = index + 1; i < tokens.length && i <= index + 4 && !breakBefore(i); i++) {
    const current = tokens[i]?.word ?? "";
    const person = current === "mim" ? "1S" : current === "ti" ? "2S" : PRONOUNS[current];
    const towards = TOWARDS.has(tokens[i - 1]?.word ?? "") && i - 1 > index;
    if (person && towards) {
      // "ligue o som para mim" não é telefonar.
      if (sign === "LIGAR" && i - 1 > index + 1) return undefined;
      return { person, skip: [i - 1, i], phrase: true };
    }
    if (person && i === index + 1) return { person, skip: [i] };
    if (person || (lookupVerb(current) && !TOWARDS.has(current))) return undefined;
  }
  return undefined;
}

/** Junta quem faz e quem recebe ao verbo. `undefined` quando não há o que acrescentar. */
export function agree(input: AgreementInput): Agreement | undefined {
  const { sign, vocabulary } = input;
  if (!TAKES_PERSON.has(sign)) return undefined;
  const target = targetOf(input);
  if (!target) return undefined;
  const subject = subjectOf(input);
  // "eu me chamo", "nós nos reunimos": a ação volta para quem faz.
  if (subject === target.person) return undefined;
  if (subject) {
    const gloss = `${subject}_${sign}_${target.person}`;
    if (vocabulary.has(gloss)) {
      const inside = subject === "1S" || subject === "2S" ? PRONOUN_SIGNS[subject] : undefined;
      return { gloss, subject: inside, skip: target.skip };
    }
  }
  if (target.phrase) return undefined;
  // "lhe" serve para "você" e para "ele": sem saber qual, não se inventa.
  if (target.person === "3S" && target.skip.length === 0) return undefined;
  const after = PRONOUN_SIGNS[target.person];
  return vocabulary.has(after) ? { after, skip: target.skip } : undefined;
}
