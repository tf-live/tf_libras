/**
 * Articulação-boca: quem interpreta forma com os lábios a palavra do sinal, sem voz.
 *
 * FATO: as articulações-boca fazem parte da Libras (Pêgo, tese, UFSC, 2021) e ajudam a separar
 * sinais parecidos (Repositório UFSC, 227444). O cuidado que a pesquisa pede ao intérprete é não
 * trazer com a boca a estrutura do português (Translatio, UFRGS, 88840): por isso aqui só entra
 * a palavra do próprio sinal, junto com ele, e nunca a frase falada. Sinal gravado com gesto de
 * boca próprio fica com o dele. A forma e o tamanho são HIPÓTESE até pessoas surdas conferirem.
 */

export type MouthShape = "aa" | "ee" | "ih" | "oh" | "ou" | "mouthPress" | "mouthPucker";

export interface MouthCue {
  shape: MouthShape;
  start: number;
  end: number;
  weight: number;
}

interface Phone {
  shape: MouthShape | null;
  weight: number;
  /** Duração em relação à de uma vogal. */
  length: number;
}

const VOWELS: Readonly<Record<string, [MouthShape, number]>> = {
  A: ["aa", 0.52],
  E: ["ee", 0.78],
  I: ["ih", 0.78],
  O: ["oh", 1],
  U: ["ou", 0.95],
};
const DIGITS = ["ZERO", "UM", "DOIS", "TRÊS", "QUATRO", "CINCO", "SEIS", "SETE", "OITO", "NOVE"];

/** Duração de uma vogal na fala sem voz (s): a normal, e a menor que ainda se vê. */
const VOWEL_SECONDS = 0.14;
const SHORTEST = 0.085;
/** Na palavra soletrada a boca acompanha a mão, bem mais devagar (s). */
const SPELLED_SECONDS = 0.42;
/** Uma forma entra antes de a outra sair (s). */
const OVERLAP = 0.05;
/** Palavra comprida sai reduzida, como fazem os sinalizadores; soletrada, sai quase inteira. */
const MOST_VOWELS = 5;
const MOST_SPELLED = 9;

/** Palavra que a boca forma num rótulo do pacote: sem o sentido (`&`) nem as marcas de pessoa. */
export function mouthWord(label: string): string {
  const [name = ""] = label.split("&");
  if (/^\d+$/.test(name)) return [...name].map((d) => DIGITS[Number(d)] ?? "").join(" ");
  return name
    .replace(/(^|_)[123][SP](?=_|$)/g, "$1")
    .replaceAll("_", " ")
    .trim();
}

/** Formas da boca de uma palavra em português, na ordem. */
export function mouthPhones(word: string, mostVowels = MOST_VOWELS): Phone[] {
  const text = word
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase();
  const phones: Phone[] = [];
  for (let i = 0; i < text.length; i++) {
    const [letter = "", next = ""] = [text[i], text[i + 1]];
    const vowel = VOWELS[letter === "Y" ? "I" : letter === "W" ? "U" : letter];
    if (vowel) {
      // QUE, GUI: o U não se vê.
      if (letter === "U" && /[QG]/.test(text[i - 1] ?? "") && /[EI]/.test(next)) continue;
      phones.push({ shape: vowel[0], weight: vowel[1], length: 1 });
    } else if (/[PBM]/.test(letter)) {
      // No fim da sílaba o M só deixa a vogal nasal: a boca não fecha.
      if (letter === "M" && !VOWELS[next]) continue;
      phones.push({ shape: "mouthPress", weight: 0.5, length: 0.55 });
    } else if (/[FV]/.test(letter)) {
      phones.push({ shape: "mouthPress", weight: 0.28, length: 0.5 });
    } else if (/[JX]/.test(letter) || (letter === "C" && next === "H")) {
      phones.push({ shape: "mouthPucker", weight: 0.3, length: 0.5 });
    } else if (letter === " " || VOWELS[next]) {
      phones.push({ shape: null, weight: 0, length: 0.4 });
    }
  }
  const last = phones.reduce(
    (state, phone, i) => {
      const vowels = state.vowels + (phone.length === 1 ? 1 : 0);
      return vowels <= mostVowels ? { vowels, end: i + 1 } : { vowels, end: state.end };
    },
    { vowels: 0, end: 0 },
  );
  return phones.slice(0, last.end);
}

/** Encaixa as formas da palavra num sinal que começa em `start` e tem `room` segundos. */
export function mouthCues(label: string, start: number, room: number, spelled = false): MouthCue[] {
  let phones = mouthPhones(mouthWord(label), spelled ? MOST_SPELLED : MOST_VOWELS);
  const total = () => phones.reduce((sum, phone) => sum + phone.length, 0);
  while (phones.length > 1 && total() * SHORTEST > room) phones = phones.slice(0, -1);
  const unit = Math.min(spelled ? SPELLED_SECONDS : VOWEL_SECONDS, room / Math.max(total(), 1e-6));
  const cues: MouthCue[] = [];
  let at = start;
  for (const { shape, weight, length } of phones) {
    const end = at + length * unit;
    if (shape) cues.push({ shape, start: at - OVERLAP, end: end + OVERLAP, weight });
    at = end;
  }
  return cues;
}
