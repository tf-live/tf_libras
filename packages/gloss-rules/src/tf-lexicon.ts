/** Vocabulário do TF Libras: eventos, nomes próprios e o glossário editável. */
const words = (list: string) => new Set(list.trim().split(/\s+/));

/** Glossário que a produção edita antes do evento (`glossario.json`). Chaves em minúsculas. */
export interface UserGlossary {
  /** Troca o que o reconhecedor de fala costuma errar. */
  correcoes?: Record<string, string>;
  /** Expressão → glosa ("mesa de som": "MESA SOM"). */
  frases?: Record<string, string>;
  /** Nome → glosa: o sinal-nome da pessoa, se existir no pacote, ou as letras. */
  nomes?: Record<string, string>;
  /** Pistas de sentido extras, no formato de `SENSES`. */
  sentidos?: Record<string, Record<string, string>>;
}

export const PRO_PHRASES: ReadonlyArray<readonly [string, string]> = [
  ["boa tarde", "BOA TARDE"],
  ["por causa de", "POR_CAUSA"],
  ["a todas e a todos", "TODOS"],
  ["a todos e a todas", "TODOS"],
  ["todas e todos", "TODOS"],
  ["todos e todas", "TODOS"],
  ["a todos", "TODOS"],
  ["de todos", "TODOS"],
  ["bem-vindo", "BEM_VINDO"],
  ["bem-vinda", "BEM_VINDO"],
  ["bem-vindos", "BEM_VINDO"],
  ["bem-vindas", "BEM_VINDO"],
  ["muito obrigado", "OBRIGADO(+)"],
  ["muito obrigada", "OBRIGADO(+)"],
  ["obrigada", "OBRIGADO"],
  ["a gente", "NÓS"],
  ["fazer uma pergunta", "PERGUNTAR"],
  ["fazer perguntas", "PERGUNTAR"],
  ["wi-fi", "W I F I"],
  ["wifi", "W I F I"],
  ["redes sociais", "REDE&SOCIAL"],
  ["rede social", "REDE&SOCIAL"],
  ["ao vivo", "AO_VIVO"],
  ["banco de dados", "BANCO&DADOS"],
];

/** Palavras sem sinal no pacote e o sinal mais próximo. Precisa de revisão de surdos. */
export const PRO_SYNONYMS: Readonly<Record<string, string>> = {
  PLATEIA: "PÚBLICO&PESSOA",
  ESPECTADOR: "PÚBLICO&PESSOA",
  TELESPECTADOR: "PÚBLICO&PESSOA",
  REAIS: "REAL",
  RETOMAR: "COMEÇAR DE_NOVO",
  LIVE: "AO_VIVO",
  WEBINAR: "PALESTRA INTERNET",
  STREAMING: "TRANSMISSÃO INTERNET",
};

/**
 * Gravação do pacote que não é um sinal: `FALA` tem 22 segundos, e o visual para no meio da
 * frase. Vale o verbo, que tem o mesmo sentido.
 */
export const REPLACED_SIGNS: Readonly<Record<string, string>> = { FALA: "FALAR" };

/** Formas de "ser" que, antes de um particípio, formam a voz passiva. */
export const SER_PASSIVE = words("foi foram será serão sido seja sejam ser era eram");

/** Nomes que também são palavras: com maiúscula no meio da frase, são soletrados. */
export const COMMON_NAMES = words(`
  rosa leão pinheiro oliveira lima ramos rocha reis vitória clara linda flor margarida branco
  machado coelho carneiro pereira neves franco guerra campos prado ribeiro serra costa cruz
  santos luz paz pires leite barros bento salvador socorro glória graça aurora íris violeta
  jasmim estrela mar sol vale matos bravo pinto porto ventura fé esperança mercês pena
`);
