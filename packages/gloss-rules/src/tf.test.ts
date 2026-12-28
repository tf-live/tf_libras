import { describe, expect, it } from "vitest";
import { ContextTranslator, normalizeSpeech, toGlossPro } from "./index";

const V = new Set(
  `BANCO BANCO&DINHEIRO BANCO&SENTAR SAIR CANCELAR REUNIÃO CHUVA % ROSA TODOS BEM_VINDO EVENTO
   MANGA MANGA&ROUPA MANGA&FRUTA TER DÚVIDA LEVANTAR&MÃO MÃO OBRIGADO SENTAR FECHAR ELE`.split(
    /\s+/,
  ),
);
describe("TF Libras", () => {
  it.each([
    ["mil novecentos e noventa e oito", "1998"],
    ["duas mil pessoas", "2000 pessoas"],
    ["quatrocentas e cinquenta", "450"],
    ["dois três", "2 3"],
    ["às 14h30", "às 14 horas 30"],
    ["R$ 1.500", "1500 reais"],
    ["trinta por cento", "30 porcento"],
    ["uma pergunta", "uma pergunta"],
    ["o som, o som falhou", "o som falhou"],
  ])("normaliza %s", (a, b) => expect(normalizeSpeech(a)).toBe(b));
  it("escolhe o sentido pela frase", () => {
    expect(toGlossPro("A manga da camisa.", V)).toContain("MANGA&ROUPA");
    expect(toGlossPro("Suco de manga.", V)).toContain("MANGA&FRUTA");
  });
  it("lembra das frases anteriores e esquece quando mandam", async () => {
    const t = new ContextTranslator();
    t.setVocabulary(V);
    await t.translate("Preciso sacar dinheiro.");
    expect((await t.translate("O banco fechou.")).gloss).toContain("BANCO&DINHEIRO");
    t.reset();
    expect((await t.translate("O banco fechou.")).gloss).toContain("BANCO FECHAR");
  });
  it("passiva, nomes e glossário", () => {
    expect(toGlossPro("A reunião foi cancelada.", V)).toBe("REUNIÃO CANCELAR [PONTO]");
    expect(toGlossPro("Com a Rosa.", V)).toContain("R O S A");
    const glossary = { correcoes: { "ti efe": "banco" }, nomes: { tiago: "T I A G O" } };
    expect(toGlossPro("Tiago, ti efe.", V, { glossary })).toBe("T I A G O BANCO [PONTO]");
  });
});

describe("fala real de evento", () => {
  const W = new Set(
    `AUDITÓRIO TER NÃO_TER REFORMA PASSAR PASSAR&ROUPA PASSAR&TEMPO SEMANA LIMPAR NÓS BOA TARDE TODOS
     AJUDAR COLABORAR MILAGRE FAZER ACABAR&TERMINAR SANTOS&CIDADE EVENTO MARIA ABRIR AGORA FALA
     DEDICAR TÉCNICO FOR&INFORMÁTICA CHOVER POR_CAUSA CONSEGUIR`.split(/\s+/),
  );
  it.each([
    ["O auditório não passou por uma reforma.", "AUDITÓRIO NÃO_TER REFORMA [PONTO]"],
    ["Nós passamos uma semana limpando, tá.", "NÓS PASSAR&TEMPO SEMANA LIMPAR [PONTO]"],
    ["Boa tarde a todos.", "BOA TARDE TODOS [PONTO]"],
    ["Eh por terem colaborado e ajudado.", "COLABORAR AJUDAR [PONTO]"],
    ["Os técnicos fizeram milagres.", "TÉCNICO FAZER MILAGRE [PONTO]"],
    ["Os técnicos vestiram a camisa.", "TÉCNICO DEDICAR [PONTO]"],
    ["O evento acabou.", "EVENTO ACABAR&TERMINAR [PONTO]"],
    ["O evento em Santos.", "EVENTO SANTOS&CIDADE [PONTO]"],
    ["O evento acabou, né?", "EVENTO ACABAR&TERMINAR [PONTO]"],
    ["E abro agora a fala.", "ABRIR AGORA FALA [PONTO]"],
  ])("%s", (a, b) => expect(toGlossPro(a, W)).toBe(b));
  it("troca a gravação de 22 segundos pelo sinal do verbo", () =>
    expect(toGlossPro("E abro agora a fala.", new Set([...W, "FALAR"]))).toBe(
      "ABRIR AGORA FALAR [PONTO]",
    ));
  it("não usa sinal de informática para palavra comum", () =>
    expect(toGlossPro("Se for chover.", W)).not.toContain("INFORMÁTICA"));
});

describe("regras do Nemer", () => {
  const N = new Set(
    `AVISAR 2S_AVISAR_1S AJUDAR AJUDA 2S_AJUDAR_1S 1S_AJUDAR_2S 3S_ENSINAR_1S ENSINAR NÓS EU VOCÊ ELES
     DIRETOR SINAL SE CHOVER FESTA CANCELAR QUANDO TERMINAR PRECISAR CHAMAR EQUIPE QUERER USAR
     MICROFONE PASSAR FILMAR CERIMÔNIA NÃO_QUERER ONDE MORAR BANHEIRO SEGUNDO ANDAR O_QUE ACONTECER
     QUAL SEU_NOME MEU_NOME CÂMERA PALESTRA COMEÇAR PREÇO REAL CENTAVO DOUTORA PALESTRANTE MARCO
     ENVIAR VÍDEO MIM INSCREVER CANAL PODER REUNIR LIGAR 1S_LIGAR_2S AMANHÃ FICAR CASA ELE`.split(
      /\s+/,
    ),
  );
  it.each([
    // Quem recebe a ação não some.
    ["Me avise.", "2S_AVISAR_1S [PONTO]"],
    ["Ajude-me.", "2S_AJUDAR_1S [PONTO]"],
    ["Você pode me ajudar?", "VOCÊ PODER 2S_AJUDAR_1S [INTERROGAÇÃO]"],
    ["Eu ajudo você.", "1S_AJUDAR_2S [PONTO]"],
    ["O diretor me ensinou.", "DIRETOR 3S_ENSINAR_1S [PONTO]"],
    ["O sinal nos ajudou.", "SINAL AJUDAR NÓS [PONTO]"],
    ["Eles me avisaram.", "ELES AVISAR EU [PONTO]"],
    ["Eu vou te ligar amanhã.", "AMANHÃ 1S_LIGAR_2S [PONTO]"],
    ["Nós nos reunimos.", "NÓS REUNIR [PONTO]"],
    ["Mande o vídeo para mim.", "ENVIAR VÍDEO MIM [PONTO]"],
    // Negação: sinal composto quando existe, senão o NÃO inteiro.
    ["Eu não quero.", "EU NÃO_QUERER [PONTO]"],
    ["Eles não filmaram a cerimônia.", "ELES NÃO FILMAR CERIMÔNIA [PONTO]"],
    ["Não me avise.", "NÃO 2S_AVISAR_1S [PONTO]"],
    // Condição marcada, e sempre antes.
    ["Se chover, a festa vai ser cancelada.", "SE CHOVER [CONDIÇÃO] FESTA CANCELAR [PONTO]"],
    ["Me avise quando terminar.", "QUANDO TERMINAR [CONDIÇÃO] 2S_AVISAR_1S [PONTO]"],
    ["Se precisar de ajuda chame a equipe.", "SE PRECISAR AJUDA [CONDIÇÃO] CHAMAR EQUIPE [PONTO]"],
    [
      "Se quiser usar o microfone eu passo.",
      "SE QUERER USAR MICROFONE [CONDIÇÃO] EU PASSAR [PONTO]",
    ],
    ["Se inscreve no canal.", "INSCREVER CANAL [PONTO]"],
    // Interrogativo no fim da pergunta curta.
    ["Onde você mora?", "VOCÊ MORAR ONDE [INTERROGAÇÃO]"],
    ["O que aconteceu?", "ACONTECER O_QUE [INTERROGAÇÃO]"],
    ["Quando começa a palestra?", "PALESTRA COMEÇAR QUANDO [INTERROGAÇÃO]"],
    ["Como você se chama?", "SEU_NOME QUAL [INTERROGAÇÃO]"],
    ["Qual câmera você quer?", "QUAL CÂMERA VOCÊ QUERER [INTERROGAÇÃO]"],
    ["Onde fica o banheiro?", "BANHEIRO ONDE [INTERROGAÇÃO]"],
    // Lugar sem verbo de ligação; permanecer continua verbo.
    ["O banheiro fica no segundo andar.", "BANHEIRO SEGUNDO ANDAR [PONTO]"],
    ["Ele fica em casa.", "ELE FICAR CASA [PONTO]"],
    // Nome, preço e abreviação.
    ["A palestrante é a Dra. Marcos.", "PALESTRANTE DOUTORA MARCOS [PONTO]"],
    ["O preço é R$ 1.250,50.", "PREÇO 1250 REAL 50 CENTAVO [PONTO]"],
  ])("%s", (a, b) => expect(toGlossPro(a, N)).toBe(b));
});
