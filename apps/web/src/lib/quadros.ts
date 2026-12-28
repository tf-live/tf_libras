/**
 * Lê os quadros do avatar e manda para a saída de rede do programa. A leitura é
 * assíncrona (PBO + fence): não segura a placa de vídeo nem a animação.
 */

/** Tamanhos que o programa aceita (`SIZES`, em `omt.py`). */
export const FULL_SIZE = [1280, 1080] as const;
export const LIGHT_SIZE = [640, 540] as const;

/** Quadros lidos e ainda não entregues: mais que isso, a placa está atrasada. */
const MAX_PENDING = 3;

export class FrameSender {
  readonly width: number;
  readonly height: number;
  readonly #size: number;
  readonly #worker = new Worker(new URL("./quadros-worker.ts", import.meta.url), {
    type: "module",
  });
  #interval = 1000 / 60;
  #next = 0;
  #pending: Array<{ buffer: WebGLBuffer; sync: WebGLSync }> = [];
  #free: WebGLBuffer[] = [];

  constructor(light: boolean) {
    [this.width, this.height] = light ? LIGHT_SIZE : FULL_SIZE;
    this.#size = this.width * this.height * 4;
  }

  /** Quadros por segundo. */
  setRate(rate: number): void {
    this.#interval = 1000 / Math.min(60, Math.max(10, rate));
  }

  /**
   * Hora de desenhar? Numa página escondida o navegador não segura o ritmo: sem esperar
   * os quadros anteriores, a fila da placa de vídeo cresce sem fim e trava o computador.
   */
  ready(canvas: HTMLCanvasElement): boolean {
    const gl = canvas.getContext("webgl2");
    if (!gl) return true;
    this.#collect(gl);
    const now = performance.now();
    if (now < this.#next - 1 || this.#pending.length >= MAX_PENDING) return false;
    // Mantém o ritmo médio; depois de um engasgo, recomeça do agora.
    this.#next = Math.max(this.#next + this.#interval, now - this.#interval);
    return true;
  }

  capture(canvas: HTMLCanvasElement): void {
    const gl = canvas.getContext("webgl2");
    if (!gl || canvas.width !== this.width || canvas.height !== this.height) return;
    const buffer = this.#free.pop() ?? gl.createBuffer();
    if (!buffer) return;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, this.#size, gl.STREAM_READ);
    gl.readPixels(0, 0, this.width, this.height, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (sync) this.#pending.push({ buffer, sync });
    gl.flush();
  }

  #collect(gl: WebGL2RenderingContext): void {
    while (this.#pending[0]) {
      const { buffer, sync } = this.#pending[0];
      const state = gl.clientWaitSync(sync, 0, 0);
      if (state === gl.TIMEOUT_EXPIRED) return;
      this.#pending.shift();
      gl.deleteSync(sync);
      const pixels = new Uint8Array(this.#size);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, pixels);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      this.#worker.postMessage(pixels.buffer, [pixels.buffer]);
      this.#free.push(buffer);
    }
  }
}
