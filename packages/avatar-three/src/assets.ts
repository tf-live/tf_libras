/**
 * Pessoa do TF Libras (malha CC0 do AutoLibras com rosto e mãos de foto; ver
 * `tools/pessoa`). Com `new URL(..., import.meta.url)`, o Vite copia o arquivo para o build
 * de quem importa o pacote.
 */
export const DEFAULT_AVATAR_URL = new URL("../assets/pessoa.vrm", import.meta.url).href;

/** A mesma pessoa com menos pontos, para computador sem placa de vídeo. */
export const LIGHT_AVATAR_URL = new URL("../assets/pessoa-leve.vrm", import.meta.url).href;
