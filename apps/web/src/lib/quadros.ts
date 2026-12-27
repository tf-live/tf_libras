/**
 * Lê os quadros do avatar e manda para a saída de rede do programa. A leitura é
 * assíncrona (PBO + fence): não segura a placa de vídeo nem a animação.
 */
const WIDTH = 720;
const HEIGHT = 960;
const SIZE = WIDTH * HEIGHT * 4;
const INTERVAL = 1000 / 30;

export class FrameSender {
  readonly #worker = new Worker(new URL("./quadros-worker.ts", import.meta.url), {
    type: "module",
  });
  #next = 0;
  #pending: Array<{ buffer: WebGLBuffer; sync: WebGLSync }> = [];
  #free: WebGLBuffer[] = [];

  /**
   * Hora de desenhar? Numa página escondida o navegador não segura o ritmo: sem esperar
   * os quadros anteriores, a fila da placa de vídeo cresce sem fim e trava o computador.
   */
  ready(canvas: HTMLCanvasElement): boolean {
    const gl = canvas.getContext("webgl2");
    if (!gl) return true;
    this.#collect(gl);
    const now = performance.now();
    if (now < this.#next || this.#pending.length >= 2) return false;
    // Mantém o ritmo médio; depois de um engasgo, recomeça do agora.
    this.#next = Math.max(this.#next + INTERVAL, now - INTERVAL);
    return true;
  }

  capture(canvas: HTMLCanvasElement): void {
    const gl = canvas.getContext("webgl2");
    if (!gl || canvas.width !== WIDTH || canvas.height !== HEIGHT) return;
    const buffer = this.#free.pop() ?? gl.createBuffer();
    if (!buffer) return;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, SIZE, gl.STREAM_READ);
    gl.readPixels(0, 0, WIDTH, HEIGHT, gl.RGBA, gl.UNSIGNED_BYTE, 0);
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
      const pixels = new Uint8Array(SIZE);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, buffer);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, pixels);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      this.#worker.postMessage(pixels.buffer, [pixels.buffer]);
      this.#free.push(buffer);
    }
  }
}
