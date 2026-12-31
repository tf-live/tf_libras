import {
  DataTexture,
  DoubleSide,
  FloatType,
  HalfFloatType,
  LinearFilter,
  Mesh,
  NearestFilter,
  NoBlending,
  type OrthographicCamera,
  type PerspectiveCamera,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  type Skeleton,
  type SkinnedMesh,
  type Texture,
  type WebGLRenderer,
  WebGLRenderTarget,
} from "three";

/**
 * Obturador de câmera. Numa filmagem, a mão rápida sai um pouco borrada na direção em que
 * anda; sem isso o movimento fica picotado, cara de desenho. O tempo é o de quem filma
 * Libras, mais rápido que o de cinema: o borrão só aparece no meio do caminho, e o dedo sai
 * nítido quando o sinal se forma.
 *
 * A malha é desenhada de novo, pequena, só com a velocidade de cada ponto entre a pose do
 * quadro anterior e a deste. Depois, a maior velocidade de cada região diz para onde borrar.
 */

/** Tempo com o obturador aberto (s): 1/120. */
export const SHUTTER = 1 / 120;
/** Borrão mais comprido que isso (fração da altura) é salto, não movimento. */
const LONGEST = 0.032;
/** Quantos instantes entram na conta enquanto o obturador fica aberto. */
const READS = 16;
/** A imagem das velocidades é menor que a janela, e cada região tem estes pontos de lado. */
const MOTION_SHRINK = 2;
const TILE = 16;

const MOTION_VERTEX = `
#include <common>
#include <skinning_pars_vertex>
uniform sampler2D boneBefore;
uniform float shutter;
varying vec3 vMotion;
mat4 boneWas( const in float i ) {
  int size = textureSize( boneBefore, 0 ).x;
  int j = int( i ) * 4;
  int x = j % size;
  int y = j / size;
  return mat4(
    texelFetch( boneBefore, ivec2( x, y ), 0 ),
    texelFetch( boneBefore, ivec2( x + 1, y ), 0 ),
    texelFetch( boneBefore, ivec2( x + 2, y ), 0 ),
    texelFetch( boneBefore, ivec2( x + 3, y ), 0 ) );
}
void main() {
  vec3 transformed = position;
  vec4 was = vec4( position, 1.0 );
  #ifdef USE_SKINNING
    #include <skinbase_vertex>
    vec4 bound = bindMatrix * was;
    vec4 before = boneWas( skinIndex.x ) * bound * skinWeight.x + boneWas( skinIndex.y ) * bound * skinWeight.y
      + boneWas( skinIndex.z ) * bound * skinWeight.z + boneWas( skinIndex.w ) * bound * skinWeight.w;
    was = bindMatrixInverse * before;
    #include <skinning_vertex>
  #endif
  gl_Position = projectionMatrix * modelViewMatrix * vec4( transformed, 1.0 );
  vec4 then = projectionMatrix * modelViewMatrix * vec4( was.xyz, 1.0 );
  // Quanto o ponto anda na imagem (0 a 1) com o obturador aberto, e a que distância está.
  vMotion = vec3( ( gl_Position.xy / gl_Position.w - then.xy / then.w ) * 0.5 * shutter, gl_Position.w );
}`;
export const MOTION_FRAGMENT = `
varying vec3 vMotion;
void main() { gl_FragColor = vec4( vMotion, 1.0 ); }`;

const SCREEN_VERTEX =
  "varying vec2 at; void main() { at = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }";

/** A maior velocidade de cada região da imagem. */
const LARGEST_FRAGMENT = `
uniform sampler2D motion;
void main() {
  ivec2 size = textureSize( motion, 0 ) - 1;
  ivec2 from = ivec2( gl_FragCoord.xy ) * ${TILE};
  vec2 most = vec2( 0.0 );
  for ( int y = 0; y < ${TILE}; y ++ ) for ( int x = 0; x < ${TILE}; x ++ ) {
    vec2 v = texelFetch( motion, min( from + ivec2( x, y ), size ), 0 ).xy;
    if ( dot( v, v ) > dot( most, most ) ) most = v;
  }
  gl_FragColor = vec4( most, 0.0, 1.0 );
}`;

/** ... e das regiões vizinhas: o borrão passa da borda de quem se mexe. */
const AROUND_FRAGMENT = `
uniform sampler2D motion;
void main() {
  ivec2 size = textureSize( motion, 0 ) - 1;
  vec2 most = vec2( 0.0 );
  for ( int y = - 1; y < 2; y ++ ) for ( int x = - 1; x < 2; x ++ ) {
    vec2 v = texelFetch( motion, clamp( ivec2( gl_FragCoord.xy ) + ivec2( x, y ), ivec2( 0 ), size ), 0 ).xy;
    if ( dot( v, v ) > dot( most, most ) ) most = v;
  }
  gl_FragColor = vec4( most, 0.0, 1.0 );
}`;

/**
 * Leitura da imagem com o obturador aberto. Em cada instante, um ponto mostra ou o que se
 * mexe e passou por ali, ou o que estava parado atrás.
 */
export const SHUTTER_READ = `
uniform sampler2D motion;
uniform sampler2D around;
uniform float longest;
uniform float shutterOn;
vec2 held( vec2 v ) {
  // Medido em alturas de imagem, para valer igual nos dois sentidos.
  float tall = length( v * vec2( texel.y / texel.x, 1.0 ) );
  return tall > longest ? v * longest / tall : v;
}
// Entre a mão e o fundo a leitura vem misturada com o vazio: aqui ela volta a valer inteira.
vec4 moved( vec2 at ) {
  vec4 m = texture2D( motion, at );
  return m.a > 0.01 ? vec4( m.xyz / m.a, m.a ) : vec4( 0.0, 0.0, 1000.0, 0.0 );
}
vec4 shuttered( vec2 at ) {
  vec4 sharp = reduced( at );
  if ( shutterOn < 0.5 ) return sharp;
  vec2 near = texture2D( around, at ).xy;
  float fast = smoothstep( 0.5, 1.5, length( near / texel ) );
  if ( fast <= 0.0 ) return sharp;
  // O ponto vale pela média com os vizinhos: escolher um só deles deixava a borda pontilhada.
  vec4 seat[ 5 ];
  vec3 mean = vec3( 0.0 );
  float front = 1000.0;
  for ( int i = 0; i < 5; i ++ ) {
    vec2 aside = i == 0 ? vec2( 0.0 ) : vec2( i < 3 ? - 2.0 : 2.0, i % 2 == 0 ? - 2.0 : 2.0 );
    vec4 m = moved( at + aside * texel );
    m.a *= i == 0 ? 2.0 : 1.0;
    mean += vec3( m.xy, 1.0 ) * m.a;
    if ( m.a > 0.3 ) front = min( front, m.z );
    seat[ i ] = m;
  }
  vec2 own = mean.xy / max( mean.z, 0.001 );
  float led = smoothstep( 0.15, 0.5, dot( own, own ) / dot( near, near ) ) * smoothstep( 0.0, 1.0, mean.z );
  vec2 v = held( mix( near, own, led ) );
  float speed = max( dot( v, v ), 1e-12 );
  float goes = 0.0;
  for ( int i = 0; i < 5; i ++ ) goes += seat[ i ].a * smoothstep( 0.1, 0.4, dot( seat[ i ].xy, v ) / speed );
  float still = 1.0 - min( 1.0, goes / 3.5 );
  vec4 sum = sharp;
  float all = 1.0;
  // Cada ponto começa num instante um pouco diferente: com todos iguais, o borrão saía listrado.
  float first = fract( 52.9829189 * fract( dot( floor( gl_FragCoord.xy ) + 97.0 * seed, vec2( 0.06711056, 0.00583715 ) ) ) );
  for ( int i = 0; i < ${READS}; i ++ ) {
    // O obturador leva um tempinho para abrir e para fechar: a ponta do borrão some aos poucos.
    float t = 1.2 * ( ( float( i ) + first ) / ${READS}.0 - 0.5 );
    float open = min( 1.0, ( 0.6 - abs( t ) ) * 5.0 );
    vec2 there = at + v * t;
    vec4 other = moved( there );
    vec4 seen = texture2D( image, there );
    // Só o que anda junto com o borrão, e não está atrás deste ponto, chega até ele.
    float comes = smoothstep( 0.05, 0.6, other.a ) * smoothstep( 0.3, 0.7, dot( other.xy, v ) / speed )
      * ( 1.0 - smoothstep( 0.0, 0.05, other.z - front ) );
    sum += open * mix( mix( seen, sharp, still ), seen, comes );
    all += open;
  }
  return mix( sharp, sum / all, fast );
}`;

/** Guarda a pose do quadro anterior e desenha para onde cada parte da imagem anda. */
export class Shutter {
  readonly #renderer: WebGLRenderer;
  readonly #camera: OrthographicCamera;
  readonly #material: ShaderMaterial;
  readonly #before = new Map<Skeleton, DataTexture>();
  readonly #ready = new WeakSet<Mesh>();
  /** Malhas calculadas na placa: cada uma traz o próprio programa de velocidade. */
  readonly #sheets = new Scene();
  readonly #screen = new Scene();
  readonly #quad: Mesh;
  readonly #largest: ShaderMaterial;
  readonly #around: ShaderMaterial;
  #targets?: { motion: WebGLRenderTarget; largest: WebGLRenderTarget; around: WebGLRenderTarget };

  constructor(renderer: WebGLRenderer, camera: OrthographicCamera) {
    this.#renderer = renderer;
    this.#camera = camera;
    this.#material = new ShaderMaterial({
      uniforms: { boneBefore: { value: null }, shutter: { value: 0 } },
      vertexShader: MOTION_VERTEX,
      fragmentShader: MOTION_FRAGMENT,
      side: DoubleSide,
      blending: NoBlending,
      toneMapped: false,
    });
    const pass = (fragmentShader: string) =>
      new ShaderMaterial({
        uniforms: { motion: { value: null } },
        vertexShader: SCREEN_VERTEX,
        fragmentShader,
        depthTest: false,
        depthWrite: false,
        blending: NoBlending,
        toneMapped: false,
      });
    this.#largest = pass(LARGEST_FRAGMENT);
    this.#around = pass(AROUND_FRAGMENT);
    this.#quad = new Mesh(new PlaneGeometry(2, 2), this.#largest);
    this.#quad.frustumCulled = false;
    this.#screen.add(this.#quad);
  }

  /** O maior borrão, em alturas de imagem. */
  get longest(): number {
    return LONGEST;
  }

  get motion(): Texture | null {
    return this.#targets?.motion.texture ?? null;
  }

  get around(): Texture | null {
    return this.#targets?.around.texture ?? null;
  }

  setSize(width: number, height: number): void {
    this.#free();
    const make = (shrink: number, depth: boolean) =>
      new WebGLRenderTarget(
        Math.max(1, Math.ceil(width / shrink)),
        Math.max(1, Math.ceil(height / shrink)),
        {
          type: HalfFloatType,
          format: RGBAFormat,
          minFilter: NearestFilter,
          magFilter: NearestFilter,
          depthBuffer: depth,
        },
      );
    this.#targets = {
      motion: make(MOTION_SHRINK, true),
      largest: make(MOTION_SHRINK * TILE, false),
      around: make(MOTION_SHRINK * TILE, false),
    };
    // Entre um ponto e outro, e entre uma região e outra, a direção muda aos poucos.
    for (const { texture } of [this.#targets.motion, this.#targets.around]) {
      texture.minFilter = LinearFilter;
      texture.magFilter = LinearFilter;
    }
  }

  /** Desenha as velocidades deste quadro. Devolve se alguma coisa pode ter se mexido. */
  measure(scene: Scene, camera: PerspectiveCamera, dt: number): boolean {
    const targets = this.#targets;
    if (!targets) return false;
    let known = false;
    const own: Mesh[] = [];
    scene.traverse((object) => {
      const mesh = object as SkinnedMesh;
      const motion = mesh.userData.motion as ShaderMaterial | undefined;
      if (motion) {
        own.push(mesh);
        if (!this.#ready.has(mesh)) this.#follow(mesh, motion);
        return;
      }
      if (!mesh.isSkinnedMesh) return;
      if (this.#before.has(mesh.skeleton)) known = true;
      if (this.#ready.has(mesh)) return;
      this.#ready.add(mesh);
      const usual = mesh.onBeforeRender;
      mesh.onBeforeRender = (renderer, s, c, geometry, material, group) => {
        usual.call(mesh, renderer, s, c, geometry, material, group);
        if (material !== this.#material) return;
        const uniforms = this.#material.uniforms;
        if (uniforms.boneBefore)
          uniforms.boneBefore.value = this.#before.get(mesh.skeleton) ?? null;
        this.#material.uniformsNeedUpdate = true;
      };
    });
    const moving = known && dt > 0 && dt < 0.12;
    if (moving) {
      const renderer = this.#renderer;
      if (this.#material.uniforms.shutter) {
        this.#material.uniforms.shutter.value = Math.min(1, SHUTTER / dt);
      }
      const { shadowMap } = renderer;
      const shadows = shadowMap.autoUpdate;
      shadowMap.autoUpdate = false;
      scene.overrideMaterial = this.#material;
      for (const mesh of own) mesh.visible = false;
      renderer.setRenderTarget(targets.motion);
      renderer.render(scene, camera);
      scene.overrideMaterial = null;
      for (const mesh of own) mesh.visible = true;
      renderer.autoClear = false;
      renderer.render(this.#sheets, camera);
      renderer.autoClear = true;
      shadowMap.autoUpdate = shadows;
      this.#pass(this.#largest, targets.motion.texture, targets.largest);
      this.#pass(this.#around, targets.largest.texture, targets.around);
      renderer.setRenderTarget(null);
    }
    return moving;
  }

  #follow(mesh: Mesh, motion: ShaderMaterial): void {
    this.#ready.add(mesh);
    const { shutter } = this.#material.uniforms;
    if (shutter) motion.uniforms.shutter = shutter;
    const twin = new Mesh(mesh.geometry, motion);
    twin.frustumCulled = false;
    twin.matrixAutoUpdate = false;
    this.#sheets.add(twin);
  }

  #pass(material: ShaderMaterial, from: Texture, to: WebGLRenderTarget): void {
    if (material.uniforms.motion) material.uniforms.motion.value = from;
    this.#quad.material = material;
    this.#renderer.setRenderTarget(to);
    this.#renderer.render(this.#screen, this.#camera);
  }

  /** Guarda a pose de agora para comparar no próximo quadro, desenhado ou não. */
  remember(scene: Scene): void {
    const done = new Set<Skeleton>();
    scene.traverse((object) => {
      const { isSkinnedMesh, skeleton } = object as SkinnedMesh;
      if (!isSkinnedMesh || !skeleton.boneTexture || done.has(skeleton)) return;
      done.add(skeleton);
      // Num quadro que não foi desenhado ninguém fez esta conta ainda.
      skeleton.update();
      const now = skeleton.boneMatrices as Float32Array;
      let before = this.#before.get(skeleton);
      if (!before) {
        const { width, height } = skeleton.boneTexture.image as { width: number; height: number };
        before = new DataTexture(
          new Float32Array(now.length),
          width,
          height,
          RGBAFormat,
          FloatType,
        );
        this.#before.set(skeleton, before);
      }
      (before.image.data as Float32Array).set(now);
      before.needsUpdate = true;
    });
  }

  #free(): void {
    for (const target of Object.values(this.#targets ?? {})) target.dispose();
    this.#targets = undefined;
  }

  dispose(): void {
    this.#free();
    for (const texture of this.#before.values()) texture.dispose();
    this.#before.clear();
    this.#material.dispose();
    this.#largest.dispose();
    this.#around.dispose();
    this.#quad.geometry.dispose();
  }
}
