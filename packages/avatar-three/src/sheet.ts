import {
  FloatType,
  type IUniform,
  type Material,
  Mesh,
  MeshDepthMaterial,
  type MeshStandardMaterial,
  NearestFilter,
  NoBlending,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  type Texture,
  type WebGLRenderer,
  WebGLRenderTarget,
} from "three";

/**
 * Malhas que mudam de forma a cada quadro: o braço e a camiseta.
 *
 * A conta é feita na placa de vídeo. Cada ponto da malha é um pixel de uma imagem pequena,
 * com a posição no mundo (x, y, z) e a luz que chega ali. Depois, qualquer desenho (cor,
 * sombra ou borrão) lê o ponto na imagem. O processador fica livre para ouvir e traduzir.
 */
export class PointSheet {
  /** Os pontos deste quadro. */
  readonly now: IUniform<Texture | null> = { value: null };
  /** Os do quadro anterior, para o borrão de movimento. */
  readonly before: IUniform<Texture | null> = { value: null };
  readonly #targets: [WebGLRenderTarget, WebGLRenderTarget];
  readonly #camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  readonly #scene = new Scene();
  readonly #quad: Mesh;
  #turn = 0;

  /** `fragment` calcula o ponto do pixel em que está e o escreve em `gl_FragColor`. */
  constructor(width: number, height: number, fragment: string, uniforms: Record<string, IUniform>) {
    const make = () =>
      new WebGLRenderTarget(width, height, {
        type: FloatType,
        format: RGBAFormat,
        minFilter: NearestFilter,
        magFilter: NearestFilter,
        depthBuffer: false,
        generateMipmaps: false,
      });
    this.#targets = [make(), make()];
    const material = new ShaderMaterial({
      uniforms,
      vertexShader: "void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }",
      fragmentShader: `precision highp sampler2D;\nprecision highp sampler2DArray;\n${fragment}`,
      depthTest: false,
      depthWrite: false,
      blending: NoBlending,
      toneMapped: false,
    });
    this.#quad = new Mesh(new PlaneGeometry(2, 2), material);
    this.#quad.frustumCulled = false;
    this.#scene.add(this.#quad);
  }

  /** A imagem com os pontos deste quadro. */
  get target(): WebGLRenderTarget {
    return this.#targets[this.#turn] as WebGLRenderTarget;
  }

  /** Calcula os pontos deste quadro; os que estavam valendo passam a ser os de antes. */
  draw(renderer: WebGLRenderer): void {
    const usual = {
      target: renderer.getRenderTarget(),
      clear: renderer.autoClear,
      shadows: renderer.shadowMap.autoUpdate,
    };
    const last = this.now.value;
    this.#turn = 1 - this.#turn;
    renderer.autoClear = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.target);
    renderer.render(this.#scene, this.#camera);
    renderer.setRenderTarget(usual.target);
    renderer.autoClear = usual.clear;
    renderer.shadowMap.autoUpdate = usual.shadows;
    this.now.value = this.target.texture;
    this.before.value = last ?? this.target.texture;
  }

  dispose(): void {
    for (const target of this.#targets) target.dispose();
    this.#quad.geometry.dispose();
    (this.#quad.material as Material).dispose();
  }
}

/** Como uma malha lê os próprios pontos na imagem. */
export interface SheetReader {
  /** Nome que separa os programas de placa já compilados. */
  name: string;
  uniforms: Record<string, IUniform>;
  /**
   * Declara `void sheetPoint( out vec3 at, out vec3 facing, out float open )`, com a posição no
   * mundo, a direção da superfície e a luz que chega, e `vec3 sheetBefore()`, com a posição do
   * mesmo ponto no quadro anterior.
   */
  pars: string;
}

const READ =
  "vec3 sheetAt; vec3 sheetFacing; float sheetOpen;\n  sheetPoint( sheetAt, sheetFacing, sheetOpen );\n";

/**
 * Faz um material do three.js desenhar a malha nos pontos da imagem. Vale junto com o que o
 * material já muda: lá, `sheetAt`, `sheetFacing` e `sheetOpen` já estão calculados.
 */
export function readSheet<T extends Material>(material: T, reader: SheetReader): T {
  const usual = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    usual.call(material, shader, renderer);
    Object.assign(shader.uniforms, reader.uniforms);
    // Nos materiais com luz, a direção da superfície vem antes da posição.
    const lit = (material as unknown as MeshStandardMaterial).isMeshStandardMaterial === true;
    shader.vertexShader = shader.vertexShader.replace(
      "#include <common>",
      `#include <common>\n${reader.pars}`,
    );
    if (lit) {
      shader.vertexShader = shader.vertexShader.replace(
        "#include <beginnormal_vertex>",
        `${READ}  vec3 objectNormal = sheetFacing;`,
      );
    }
    shader.vertexShader = shader.vertexShader.replace(
      "#include <begin_vertex>",
      `${lit ? "" : READ}  vec3 transformed = sheetAt;`,
    );
  };
  material.customProgramCacheKey = () => `${key}-${reader.name}`;
  return material;
}

/** Material da sombra que a malha faz nas outras. */
export function sheetShadow(reader: SheetReader): MeshDepthMaterial {
  return readSheet(new MeshDepthMaterial(), reader);
}

/** Programa de vértices do borrão: quanto cada ponto andou na imagem desde o quadro anterior. */
export function sheetMotion(reader: SheetReader): string {
  return `
#include <common>
uniform float shutter;
varying vec3 vMotion;
${reader.pars}
void main() {
  ${READ}
  gl_Position = projectionMatrix * modelViewMatrix * vec4( sheetAt, 1.0 );
  vec4 then = projectionMatrix * modelViewMatrix * vec4( sheetBefore(), 1.0 );
  vMotion = vec3( ( gl_Position.xy / gl_Position.w - then.xy / then.w ) * 0.5 * shutter, gl_Position.w );
}`;
}
