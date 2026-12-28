/**
 * TF Libras: escolha do sinal pelo sentido.
 * O pacote tem variantes `PALAVRA&SENTIDO`. Cada regra lista radicais que, na mesma
 * frase (peso 3 se vizinhos, 2 se distantes) ou nas frases anteriores (peso 1 ou menos),
 * apontam o sentido. Sem pista nenhuma, vale `*` se houver, ou o sinal genérico.
 */
type Senses = Readonly<Record<string, string>>;

export const SENSES: Readonly<Record<string, Senses>> = {
  BANCO: {
    DINHEIRO:
      "dinheiro sac~ depos cont empréstimo agência cartão pag~ gerente financ juros pix crédito",
    SENTAR: "sent praça madeira jardim igreja carro",
    DADOS: "dados sistema servidor",
  },
  MANGA: {
    ROUPA: "camis roup blus vest compr curta longa",
    FRUTA: "suco com frut chup pé doce madur sorvete",
  },
  LIGAR: {
    TELEFONAR: "telefon client celular número para pra pro mim atend mãe pai central",
    LUZ: "luz luzes lâmpada refletor iluminação microfon câmer som equipamento computador",
    TV: "tv televis telão monitor projetor",
    CARRO: "carro motor moto gerador",
  },
  DESLIGAR: {
    TELEFONE: "celular telefon ligaç",
    LUZ: "luz luzes lâmpada refletor",
    ELETRÔNICO: "microfon câmer tv telão computador som equipamento",
  },
  VOLUME: {
    SOM: "som áudio alto baix microfon música caixa aument",
    LIVRO: "livro coleç edição",
    ÁGUA: "água litro",
  },
  ALTO: {
    VOLUME: "som volume áudio música barulh voz falar",
    ESTATURA: "pessoa homem mulher menin metro ele ela",
  },
  AUMENTAR: {
    VOLUME_SOM: "som volume áudio microfon",
    VALOR: "preço valor salário custo",
    VOZ: "voz",
  },
  DIMINUIR: { VALOR: "preço valor salário custo por porcento", REDUZIR: "*", VOZ: "voz" },
  BANDA: { MÚSICA: "toc~ show music cant palco *", LARGA: "larga internet" },
  TOCAR: {
    VIOLÃO: "violão",
    GUITARRA: "guitarra",
    PIANO: "piano teclad",
    BATERIA: "bateria",
    FLAUTA: "flauta",
    VIOLINO: "violin",
    TROMPETE: "trompet",
    SAX: "sax",
    PANDEIRO: "pandeir",
    GAITA: "gaita",
    MÚSICA: "banda music show cant orquestra hino",
    TATO: "mão pele obra não",
  },
  CONTA: {
    LUZ: "luz energia",
    ÁGUA: "água",
    TELEFONE: "telefon celular",
    BANCÁRIA: "banc agência depós corrente",
    LOGIN: "senha login usuári perfil aplicativ site email instagram",
    OPERAÇÃO: "matemátic som dividi",
    PAGAR: "pag~ garçom restaurant",
  },
  CAMPO: {
    FUTEBOL: "bola time jogador gol futebol jog~ juiz",
    RURAL: "fazenda mora moro moram morar morava roça planta gado agricult sítio",
  },
  FAZENDA: {
    PROPRIEDADE: "mora moro moram morar morava campo gado boi animal sítio *",
    TECIDO: "costur metro tecido",
  },
  REDE: {
    PESCAR: "pesc peixe mar barco",
    SOCIAL: "social sociais instagram",
    BALANÇO: "deit dorm descans varanda",
    FUTEBOL: "gol bola trave",
    INFORMÁTICA: "internet caiu wifi sinal computador cabo servidor conex",
  },
  ABRIR: {
    PORTA: "porta portas portão",
    JANELA: "janela",
    LIVRO: "livro página",
    ARQUIVO: "arquivo pasta documento",
    GARRAFA: "garrafa",
    CAIXA: "caixa",
    GELADEIRA: "geladeira",
    TORNEIRA: "torneira",
    OLHOS: "olho",
    BOCA: "boca",
    CORTINA: "cortina",
    LATA: "lata",
    BOLSA: "bolsa mochila",
    COMEÇAR: "evento inscrição inscrições congresso cerimônia sessão show temporada",
  },
  FECHAR: {
    PORTA: "porta portas portão",
    JANELA: "janela",
    LIVRO: "livro",
    ARQUIVO: "arquivo programa",
    OLHO: "olho",
    BOCA: "boca",
    TORNEIRA: "torneira",
    CORTINA: "cortina",
    GARRAFA: "garrafa",
  },
  SALA: { REUNIÃO: "reuni", AULA: "aula alun professor escola", ESPERA: "esper", JANTAR: "jant" },
  SINAL: {
    ANTENA: "celular internet wifi antena operadora rede câmer link sem",
    SEMÁFORO: "vermelho verde amarelo trânsito carro pare para-se parar parou rua",
    LIBRAS: "libras surdo intérprete mão",
  },
  PONTO: {
    ÔNIBUS: "ônibus",
    LOCAL: "encontro lugar local",
    AVALIAÇÃO: "prova jogo placar ganh nota",
    GRAMÁTICA: "vírgula frase",
  },
  PROVA: {
    AVALIAÇÃO: "alun escola matemát estud professor faculdade nota vestibular concurso",
    EVIDÊNCIA: "crime juiz polícia advogad julgamento tribunal process",
    COMPETIÇÃO: "corr atleta natação esport medalha",
  },
  ANDAR: {
    PRÉDIO: "primeiro segundo terceiro quarto prédio elevador escada térreo quinto último sala",
    BICICLETA: "bicicleta",
    CAMINHAR: "*",
    CAVALO: "cavalo",
    CARRO: "carro",
  },
  CAIR: {
    DIMINUIR: "venda preço porcento número lucro valor audiência faturamento temperatura",
    PESSOA: "ele ela escada chão machuc",
    OBJETO: "copo celular chão mesa",
  },
  CRESCER: { PLANTA: "planta árvore flor" },
  CANAL: {
    TELEVISÃO: "tv televis emissora",
    COMUNICAÇÃO: "youtube inscrev whatsapp vídeo comunica",
    ÁGUA: "água rio",
  },
  CURSO: { ESTUDAR: "*" },
  PÚBLICO: { PESSOA: "*", GOVERNO: "governo serviço setor escola hospital dinheiro concurso" },
  PROGRAMA: {
    TELEVISÃO: "tv televis assist domingo auditório",
    INFORMÁTICA: "computador instal software windows",
    PROJETO: "social governo empresa",
  },
  PRESENTE: {
    OBJETO: "ganh aniversário natal compr dar deu",
    PRESENÇA: "autoridade todos aqui estar estão convidados",
    TEMPO: "passado futuro",
  },
  APRESENTAR: {
    PESSOA: "vocês convidad",
    MOSTRAR: "projeto resultado trabalho slide produto dados",
  },
  ASSISTIR: {
    TV: "tv televis novela",
    VER: "filme show palestra vídeo transmissão live jogo aula *",
  },
  NOTA: { FISCAL: "fiscal", AVALIAR: "prova alun escola tirar tirou", MUSICAL: "music piano" },
  PAPEL: {
    ESCREVER: "caneta escrev folha",
    HIGIÊNICO: "higiênico",
    PERSONAGEM: "ator novela filme peça personagem",
  },
  PEÇA: { TEATRO: "teatro ator assist", OBJETO: "carro máquina equipamento troc" },
  PLANO: { SAÚDE: "saúde médic", PROJETO: "projeto negócio futuro estratég *" },
  POSTO: { GASOLINA: "gasolina combustível abastec", SAÚDE: "saúde vacina médic" },
  QUADRO: {
    MOLDURA: "parede pint museu arte",
    SITUAÇÃO: "clínico paciente",
    TABELA: "professor lousa escrev",
  },
  TEMPO: {
    METEOROLOGIA: "chuv sol frio calor previsão nublado",
    HORA: "minuto hora falta acab quanto",
    ÉPOCA: "antigamente antigo",
  },
  TOMAR: { ÁGUA: "água", BEBER: "café suco cerveja leite chá remédio refrigerante" },
  LINHA: {
    METRÔ: "metrô estação",
    ÔNIBUS: "ônibus",
    TREM: "trem",
    COSTURA: "costur agulha",
    PESCAR: "pesc anzol",
  },
  MATÉRIA: {
    DISCIPLINA: "escola prova alun professor estud",
    PUBLICAÇÃO: "jornal revista repórter notícia",
  },
  ORDEM: { ORDENAR: "chef obedec mand", ORGANIZAR: "fila sequência chegada alfabética" },
  PASSAR: {
    TEMPO: "tempo ano hora horas semana dia dias mês meses noite tarde manhã minuto",
    ROUPA: "roupa ferro",
    ENTREGAR: "microfone sal",
    CONSEGUIR: "prova concurso vestibular",
  },
  CARREGAR: { TRANSPORTAR: "caixa peso mala equipamento", PREENCHER: "celular bateria" },
  BATERIA: {
    PILHA: "celular carreg câmer microfon notebook acab",
    INSTRUMENTO: "baterist show banda toc~ music",
    CARRO: "carro",
  },
  CABO: {
    MILITAR: "exército soldado sargento",
    OBJETO: "ligar conect microfon câmer rede áudio passar *",
  },
  CÂMERA: { SEGURANÇA: "segurança", FOTOGRÁFICA: "foto fotógraf" },
  CAPITAL: { CIDADE: "estado cidade brasil país", DINHEIRO: "invest empresa giro" },
  CARTEIRA: {
    MOTORISTA: "dirig motorista habilitação",
    TRABALHO: "trabalh assinada",
    IDENTIDADE: "identidade",
    BOLSA: "dinheiro bolso perd",
  },
  CHAVE: { PORTA: "porta casa carro abre abrir abri perd", ELÉTRICA: "luz energia" },
  COLHER: { UTENSÍLIO: "sopa comer talher garfo açúcar", RETIRAR: "planta fruta safra" },
  CONTAR: {
    ESTÓRIA: "história estória segredo",
    NÚMERO: "número dinheiro até quant voto",
    APOIAR: "comigo conosco vocês",
  },
  CORTAR: {
    CABELO: "cabelo",
    PAPEL: "papel tesoura",
    BOLO: "bolo",
    UNHA: "unha",
    FACA: "faca carne pão",
    INTERROMPER: "áudio som transmissão luz energia",
  },
  DIREITO: {
    LEI: "lei surdo cidadão pessoa trabalhador constituição humano",
    ADVOCACIA: "faculdade curso advogad",
    DESTRO: "lado mão braço esquerdo",
  },
  ENTRADA: { BILHETE: "compr ingresso valor", PORTA: "*", COMIDA: "prato jantar cardápio" },
  FALTAR: { AULA: "aula escola", AR: "ar respir" },
  FICHA: { FORMULÁRIO: "preench inscrição cadastro *" },
  FOLHA: { PAPEL: "papel caderno impress", NATUREZA: "árvore planta" },
  FONTE: {
    INFORMAÇÃO: "notícia pesquisa jornal",
    ENERGIA: "energia tomada computador",
    LETRA: "letra texto",
    ÁGUA: "água praça",
  },
  GARRAFA: { PLÁSTICO: "plástic pet", VIDRO: "vidro vinho" },
  JOGAR: {
    FUTEBOL: "futebol bola time",
    BASQUETE: "basquet",
    VOLEIBOL: "vôlei",
    BARALHO: "baralho carta",
    XADREZ: "xadrez",
    FORA: "fora lixo",
    TÊNIS: "tênis",
    ARREMESSAR: "rede pedra",
  },
  LEVANTAR: { MÃO: "mão braço dúvida pergunta", CABEÇA: "cabeça" },
  MUDAR: { CASA: "casa endereço apartamento", ASSUNTO: "assunto tema", OPINIÃO: "opinião ideia" },
  PASTA: { DOCUMENTO: "arquivo documento computador", DENTE: "dente escov" },
  VIRAR: { DIREITA: "direita", ESQUERDA: "esquerda", PÁGINA: "página livro" },
  VISTA: {
    PAGAMENTO: "pag~ desconto cartão",
    PANORÂMICA: "mar janela montanha bonit",
    OPINIÃO: "ponto",
  },
  PERDER: {},
};

/** Sentido mais comum em evento, para sinais que o pacote só tem com sentido no nome. */
const DEFAULT_SENSE: Readonly<Record<string, string>> = {
  ACABAR: "TERMINAR",
  ACERTO: "CORRETO",
  APARELHO: "INSTRUMENTO",
  AVANÇAR: "PROGREDIR",
  BALANÇA: "PESAR",
  BALÃO: "BEXIGA",
  CONSELHO: "GRUPO",
  CORREDOR: "CASA",
  DESTACAR: "SOBRESSAIR",
  EMPREGAR: "TRABALHAR",
  ENCARAR: "ENFRENTAR",
  ENCORAJAR: "INCENTIVAR",
  EXECUTAR: "FAZER",
  EXTRATO: "BANCÁRIO",
  FORA: "LUGAR",
  FUNDO: "ATRÁS",
  GALERIA: "ARTE",
  INDICAR: "RECOMENDAR",
  LEVE: "POUCO&PESO",
  LIGAÇÃO: "TELEFONE",
  MANIFESTAÇÃO: "GRUPO",
  MANUAL: "LIVRO",
  MENOR: "TAMANHO",
  MONITOR: "INFORMÁTICA",
  PALÁCIO: "GOVERNO",
  PARTIDA: "JOGO",
  PEDIDO: "PEDIR",
  PESSOAL: "GRUPO",
  PISO: "CHÃO",
  PRECISÃO: "EXATIDÃO",
  PÔR: "COLOCAR",
  RECADO: "VERBAL",
  RENDA: "DINHEIRO",
  SAÍDA: "PORTA",
  SENTIDO: "LÓGICA",
  SOLO: "TERRA",
  TRAVESSA: "RUA",
  VERSO: "FRASE",
  VESTIR: "ROUPA",
};
const PLACE_OR_NAME = new Set("CIDADE ESTADO PAÍS FAMOSO EMPRESA LOJA FUTEBOL REGIÃO".split(" "));
const variantTables = new WeakMap<ReadonlySet<string>, Map<string, string[]>>();

/**
 * O pacote não tem `ACABAR`, só `ACABAR&TERMINAR`. Sem isto, a palavra seria soletrada.
 * Lugares e nomes só valem com inicial maiúscula; na dúvida entre sentidos, não escolhe.
 */
export function onlyVariant(
  sign: string,
  vocabulary: ReadonlySet<string>,
  capital: boolean,
): string | undefined {
  let table = variantTables.get(vocabulary);
  if (!table) {
    table = new Map();
    for (const key of vocabulary) {
      const at = key.indexOf("&");
      if (at < 0) continue;
      const base = key.slice(0, at);
      table.set(base, [...(table.get(base) ?? []), key.slice(at + 1)]);
    }
    variantTables.set(vocabulary, table);
  }
  const senses = table.get(sign);
  if (!senses) return undefined;
  const place = senses.filter((sense) => PLACE_OR_NAME.has(sense));
  if (capital && place.length === 1) return `${sign}&${place[0]}`;
  const usual = DEFAULT_SENSE[sign];
  if (usual && senses.includes(usual)) return `${sign}&${usual}`;
  const [single] = senses;
  if (senses.length !== 1 || !single || PLACE_OR_NAME.has(single)) return undefined;
  return single === "INFORMÁTICA" ? undefined : `${sign}&${single}`;
}

const strip = (s: string) => s.toLocaleLowerCase("pt-BR");

/** Palavras de conteúdo das últimas frases, da mais recente para a mais antiga. */
export class Discourse {
  readonly #past: string[][] = [];
  readonly #limit: number;
  constructor(limit = 3) {
    this.#limit = limit;
  }
  remember(words: string[]): void {
    this.#past.unshift(words);
    this.#past.length = Math.min(this.#past.length, this.#limit);
  }
  get past(): readonly string[][] {
    return this.#past;
  }
  clear(): void {
    this.#past.length = 0;
  }
}

const matches = (cue: string, word: string) =>
  cue.endsWith("~")
    ? word.startsWith(cue.slice(0, -1))
    : cue.length <= 3
      ? word === cue
      : word.startsWith(cue);

export function chooseSense(
  sign: string,
  words: readonly string[],
  position: number,
  has: (sign: string) => boolean,
  discourse?: Discourse,
  extra?: Readonly<Record<string, Senses>>,
): string {
  const senses = extra?.[sign] ?? (Object.hasOwn(SENSES, sign) ? SENSES[sign] : undefined);
  if (!senses) return sign;
  let best = "";
  let bestScore = 0;
  let fallback = "";
  for (const [sense, cues] of Object.entries(senses)) {
    if (!has(`${sign}&${sense}`)) continue;
    let score = 0;
    for (const cue of cues.split(" ")) {
      if (cue === "*") {
        fallback = sense;
        continue;
      }
      words.forEach((word, i) => {
        if (i !== position && matches(cue, strip(word)))
          score += Math.abs(i - position) <= 3 ? 3 : 2;
      });
      // "ele", "som", "mar": curtas demais para puxar assunto de outra frase.
      if (cue.length <= 3) continue;
      discourse?.past.forEach((past, age) => {
        if (past.some((word) => matches(cue, strip(word)))) score += 1 / (age + 1);
      });
    }
    if (score > bestScore) {
      best = sense;
      bestScore = score;
    }
  }
  const chosen = best || fallback;
  return chosen ? `${sign}&${chosen}` : sign;
}
