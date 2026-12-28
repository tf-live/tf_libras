import type { GlossSentence } from "./gloss";

/**
 * Emoção da frase, só na boca. As sobrancelhas são da gramática (pergunta, negação, condição)
 * e não entram aqui. Sem sinal claro de alegria ou de tristeza, o rosto fica neutro.
 */
export type Mood = "smile" | "grave";

const words = (list: string) => new Set(list.trim().split(/\s+/));

const GLAD = words(`
  BOM_DIA BOA_TARDE BOA_NOITE OI OLÁ TCHAU TUDO_BEM OBRIGADO BEM_VINDO PARABÉNS FELIZ FELICIDADE
  ALEGRE ALEGRIA AMOR AMAR ADORAR GOSTAR SUCESSO VITÓRIA VENCER FESTA CASAMENTO ANIVERSÁRIO PRAZER
  LINDO BONITO MARAVILHOSO ÓTIMO EXCELENTE APLAUDIR BEIJO ABRAÇO SORRIR RIR DIVERTIR CELEBRAR
  COMEMORAR HOMENAGEM PRESENTE ORGULHO
`);
const GRAVE = words(`
  MORRER MORTE MORTO FALECER FALECIMENTO LUTO ENTERRO VELÓRIO ACIDENTE TRAGÉDIA DOENÇA DOENTE
  CÂNCER TRISTE TRISTEZA INFELIZMENTE CHORAR SOFRER SOFRIMENTO DOR GUERRA VIOLÊNCIA CRIME MATAR
  ASSASSINAR ASSASSINATO VÍTIMA FERIDO INCÊNDIO PERIGO PERIGOSO SOCORRO EMERGÊNCIA CUIDADO ENCHENTE
  FOME DESASTRE CANCELAR PROBLEMA ERRO DESCULPA PERDER MACHUCAR SUICÍDIO ABUSO
`);

export function moodOf(sentence: GlossSentence): Mood | undefined {
  const has = (list: ReadonlySet<string>) =>
    sentence.signs.some(({ base }) => list.has(base) || list.has(base.split("&")[0] ?? base));
  if (has(GRAVE)) return "grave";
  // "não gostar" e "sem festa" não são motivo de sorriso.
  if (sentence.signs.some(({ negated, base }) => negated || base === "SEM")) return undefined;
  return has(GLAD) ? "smile" : undefined;
}
