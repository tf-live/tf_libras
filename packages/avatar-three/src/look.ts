import {
  CanvasTexture,
  Color,
  DirectionalLight,
  FramebufferTexture,
  HalfFloatType,
  HemisphereLight,
  LinearFilter,
  type Material,
  Mesh,
  MeshBasicMaterial,
  type MeshStandardMaterial,
  NeutralToneMapping,
  NoBlending,
  NormalBlending,
  type Object3D,
  OrthographicCamera,
  type PerspectiveCamera,
  PlaneGeometry,
  Scene,
  ShaderChunk,
  ShaderMaterial,
  SRGBColorSpace,
  Vector4,
  type WebGLRenderer,
  WebGLRenderTarget,
} from "three";

/** Aparência: luz de estúdio, pele, cabelo, tecido e o acabamento da imagem. */

/** Materiais do modelo do programa; em outros VRMs, os que não existirem são ignorados. */
const SKIN = "Skin";
const CLOTHES = "Clothes";
/** O globo dos olhos também vem da foto. */
const EYES = "Eyes";
/** Leva a luz da cena, numa pele virada para a câmera, a valer 1. */
const SKIN_LEVEL = 0.71;
/** Quanto da luz o tecido neutro da textura devolve. */
const FABRIC = 0.61;

const DEG = Math.PI / 180;

/** Direção de uma luz: para o lado (positivo é a esquerda de quem sinaliza) e para cima. */
function lamp(
  scene: Scene,
  color: number,
  intensity: number,
  side: number,
  up: number,
): DirectionalLight {
  const light = new DirectionalLight(color, intensity);
  const [a, e] = [side * DEG, up * DEG];
  light.target.position.set(0, 1.35, 0);
  light.position
    .set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e))
    .multiplyScalar(3)
    .add(light.target.position);
  scene.add(light, light.target);
  return light;
}

/**
 * Luz de janela de Libras: uniforme no rosto e nas mãos e sem sombra nos olhos. A luz
 * principal é grande e baixa; em três pedaços com sombra própria, a mão faz no peito uma
 * sombra de borda macia, como a de um difusor de verdade.
 */
export function addStudioLights(scene: Scene, shadows: boolean): void {
  scene.add(new HemisphereLight(0xffffff, 0xb9b2aa, shadows ? 0.95 : 1.15));
  const key: Array<[number, number]> = shadows
    ? [
        [22, 31],
        [33, 22],
        [14, 19],
      ]
    : [[24, 25]];
  for (const [side, up] of key) {
    const light = lamp(scene, 0xfff7f0, 2.0 / key.length, side, up);
    if (!shadows) continue;
    light.castShadow = true;
    Object.assign(light.shadow.camera, { left: -0.85, right: 0.85, top: 0.6, bottom: -0.6 });
    Object.assign(light.shadow.camera, { near: 1, far: 5 });
    light.shadow.mapSize.set(1536, 1536);
    light.shadow.bias = -0.0005;
    light.shadow.normalBias = 0.007;
    light.shadow.radius = 5;
  }
  lamp(scene, 0xf3f7ff, 0.55, -38, 12);
  // Contraluz dos dois lados: separa cabelo, ombros e mãos do fundo.
  lamp(scene, 0xffffff, 0.9, 148, 34);
  lamp(scene, 0xffffff, 0.7, -150, 30);
}

const DIFFUSE =
  "reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseContribution ) * ( 1.0 - F );";

/**
 * Pele: a luz entra e sai alguns milímetros adiante, mais no vermelho. A passagem da luz
 * para a sombra fica macia e quente em vez de cinza e dura.
 */
const SKIN_DIFFUSE = `
  vec3 spread = vec3( 0.34, 0.14, 0.08 );
  vec3 soft = clamp( ( vec3( dot( geometryNormal, directLight.direction ) ) + spread ) / ( ( 1.0 + spread ) * ( 1.0 + spread * 0.6 ) ), 0.0, 1.0 );
  reflectedLight.directDiffuse += soft * directLight.color * BRDF_Lambert( material.diffuseContribution ) * ( 1.0 - F );`;

/**
 * A foto da pele já vem com a luz e o brilho do estúdio dela. Somar a luz da cena inteira
 * por cima estourava a testa, escurecia as sombras duas vezes e deixava a pele laranja. No
 * rosto, a luz da cena só puxa a foto para mais claro ou mais escuro; nas mãos, que giram o
 * tempo todo, ela vale quase inteira.
 */
const SKIN_LEVELS = `
  float portrait = smoothstep( 0.32, 0.20, abs( vBind.x ) );
  vec3 litSkin = ( reflectedLight.directDiffuse + reflectedLight.indirectDiffuse ) * SKIN_LEVEL;
  reflectedLight.directDiffuse = mix( material.diffuseContribution, litSkin, mix( 0.90, 0.55, portrait ) );
  reflectedLight.indirectDiffuse = vec3( 0.0 );
  reflectedLight.directSpecular *= mix( 0.60, 0.20, portrait );
  // De raspão, o reflexo do ambiente punha uma névoa cinza na lateral do rosto.
  reflectedLight.indirectSpecular = min( reflectedLight.indirectSpecular, vec3( mix( 0.05, 0.028, portrait ) ) );`;

/**
 * Cabelo curto: o contorno da cabeça some aos poucos, em mechas de uns 6 mm e fios finos, e
 * não numa linha lisa. No alto, onde o cabelo é maior, a borda é mais comprida que nos lados.
 * A máscara do cabelo vem no canal vermelho da textura de aspereza (0 é cabelo).
 */
const HAIR_PARS = `
varying vec3 vBind;
float hairHash( float x ) { return fract( sin( x * 127.1 ) * 43758.5453 ); }
float hairStrands( float x ) {
  float i = floor( x );
  float f = fract( x );
  return mix( hairHash( i ), hairHash( i + 1.0 ), f * f * ( 3.0 - 2.0 * f ) );
}
`;
const HAIR_EDGE = `
#ifdef USE_ROUGHNESSMAP
  float hair = 1.0 - texture2D( roughnessMap, vRoughnessMapUv ).r;
  if ( hair > 0.05 ) {
    // Quanto a superfície já virou de lado diz a que distância do contorno ela está.
    float facing = max( dot( normalize( vNormal ), normalize( vViewPosition ) ), 0.0 );
    float inside = 0.0475 * facing * facing;
    float around = atan( vBind.y - 1.64, vBind.x ) * 95.0;
    float length = mix( 0.35, 1.0, smoothstep( 1.60, 1.69, vBind.y ) );
    float tuft = 0.6 * hairStrands( around * 0.16 ) + 0.4 * hairStrands( around * 0.41 + 3.0 );
    float strand = 0.5 * hairStrands( around * 0.9 + 7.0 ) + 0.5 * hairStrands( around * 1.9 + 1.0 );
    float tip = 0.0016 * length * tuft;
    float cover = smoothstep( tip, tip + length * ( 0.0012 + 0.0024 * strand ), inside );
    diffuseColor.a *= mix( 1.0, cover, smoothstep( 0.05, 0.5, hair ) );
    if ( diffuseColor.a < 0.02 ) discard;
  }
#endif
`;

function patchSkin(material: MeshStandardMaterial): void {
  // A ponta do cabelo é meio transparente: a pele é desenhada depois da roupa e dos olhos.
  material.transparent = material.name === SKIN;
  material.onBeforeCompile = (shader) => {
    const lights = ShaderChunk.lights_physical_pars_fragment.replace(DIFFUSE, SKIN_DIFFUSE);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vBind;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvBind = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\n#define SKIN_LEVEL ${SKIN_LEVEL.toFixed(3)}\n${HAIR_PARS}`,
      )
      .replace("#include <lights_physical_pars_fragment>", lights)
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>\n${SKIN_LEVELS}`)
      .replace("#include <alphahash_fragment>", HAIR_EDGE);
  };
  material.customProgramCacheKey = () => "tf-pele";
}

/**
 * Tecido: menos luz de todos os lados e mais luz de um lado só. É a diferença entre o alto
 * da dobra e o fundo dela que faz a camisa preta parecer pano, e não uma mancha lisa.
 */
const CLOTH_LEVELS = `
  // O lado de dentro do pano, no fundo de uma dobra ou do punho, fica na sombra.
  float inner = gl_FrontFacing ? 1.0 : 0.3;
  reflectedLight.indirectDiffuse *= 0.55 * inner;
  reflectedLight.directDiffuse *= 1.15 * inner;
  // Algodão não brilha como cetim.
  reflectedLight.directSpecular *= 0.35;
  reflectedLight.indirectSpecular = min( reflectedLight.indirectSpecular, vec3( 0.032 ) );`;

function patchCloth(material: MeshStandardMaterial): void {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <lights_fragment_end>",
      `#include <lights_fragment_end>\n${CLOTH_LEVELS}`,
    );
  };
  material.customProgramCacheKey = () => "tf-pano";
}

/** Volume no modo leve: quanto a luz varia em cada material (a foto do rosto já tem a dela). */
const LIGHT_DEPTH: Readonly<Record<string, number>> = { [SKIN]: 0.22, [CLOTHES]: 0.95 };

/** Só a cor, a textura e uma luz única por vértice, que quase não pesa no processador. */
function flat(material: Material): Material {
  const from = material as MeshStandardMaterial;
  const plain = new MeshBasicMaterial({
    toneMapped: false,
    color: from.color,
    map: from.map,
    alphaTest: from.alphaTest,
    transparent: from.transparent,
    side: from.side,
  });
  plain.name = from.name;
  const depth = LIGHT_DEPTH[from.name] ?? 0;
  if (depth > 0) {
    plain.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying float vShade;")
        .replace(
          "#include <project_vertex>",
          `#include <project_vertex>
          #ifdef USE_SKINNING
            float lit = 0.5 + 0.5 * dot( normalize( transformedNormal ), vec3( 0.36, 0.48, 0.80 ) );
            vShade = 1.0 + ${depth.toFixed(2)} * ( lit * lit - 0.68 );
          #else
            vShade = 1.0;
          #endif`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying float vShade;")
        .replace(
          "#include <map_fragment>",
          "#include <map_fragment>\n  diffuseColor.rgb *= vShade;",
        );
    };
    plain.customProgramCacheKey = () => `tf-leve-${depth}`;
  }
  return plain;
}

/** Prepara os materiais do modelo: completos ou, sem placa de vídeo, só com a cor. */
export function dressMesh(mesh: Mesh, light: boolean): void {
  // Uma lista só é desenhada quando a malha tem grupos: mantém o formato original.
  const each = (material: Material): Material => {
    if (light) return flat(material);
    if (material.name === SKIN || material.name === EYES)
      patchSkin(material as MeshStandardMaterial);
    else if (material.name === CLOTHES) patchCloth(material as MeshStandardMaterial);
    else if (material.alphaTest > 0) material.alphaToCoverage = true;
    return material;
  };
  mesh.material = Array.isArray(mesh.material) ? mesh.material.map(each) : each(mesh.material);
}

/**
 * Cor da roupa. A textura do tecido é clara e neutra: a cor entra por cima, e a mesma
 * camisa serve de preta, azul ou cinza. Sem luz, tecido escuro viraria uma mancha.
 */
export function dyeClothes(root: Object3D, color: string, light: boolean): void {
  root.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh) return;
    for (const material of ([] as Material[]).concat(mesh.material)) {
      if (material.name !== CLOTHES) continue;
      const target = (material as MeshStandardMaterial).color;
      // O tecido da textura é claro (0,61 da luz): compensa para sair a cor pedida.
      target.set(color);
      if (light) target.lerp(new Color(0.2, 0.2, 0.2), 0.12);
      target.multiplyScalar(1 / FABRIC);
    }
  });
}

/** Mais que isso não melhora a borda e pesa na memória da placa. */
const MAX_SUPERSAMPLE = 2;

const FINISH_FRAGMENT = `
uniform sampler2D image;
uniform vec2 texel;
uniform vec4 backdrop;
varying vec2 at;
void main() {
  // Reduz a imagem grande: quatro leituras já filtradas pela placa.
  vec4 c = 0.25 * ( texture2D( image, at + texel * vec2( -0.25, -0.25 ) )
    + texture2D( image, at + texel * vec2( 0.25, -0.25 ) )
    + texture2D( image, at + texel * vec2( -0.25, 0.25 ) )
    + texture2D( image, at + texel * vec2( 0.25, 0.25 ) ) );
  gl_FragColor = vec4( c.a > 0.0 ? c.rgb / c.a : vec3( 0.0 ), 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // O fundo entra depois da curva de tom: a cor escolhida sai exata.
  float rest = ( 1.0 - c.a ) * backdrop.a;
  gl_FragColor = vec4( gl_FragColor.rgb * c.a + backdrop.rgb * rest, c.a + rest );
}`;

/**
 * Borda lisa no modo leve (FXAA): sem placa de vídeo, as quatro amostras por ponto do jeito
 * normal mais que dobram o tempo do quadro; aqui só o contorno é misturado.
 */
const SMOOTH_FRAGMENT = `
uniform sampler2D image;
uniform vec2 texel;
varying vec2 at;
// O transparente conta como claro, para a roupa escura também ter contorno contra ele.
float weigh( vec4 c ) { return dot( c.rgb, vec3( 0.3, 0.59, 0.11 ) ) + 1.0 - c.a; }
void main() {
  vec4 middle = texture2D( image, at );
  float nw = weigh( texture2D( image, at + texel * vec2( -1.0, -1.0 ) ) );
  float ne = weigh( texture2D( image, at + texel * vec2( 1.0, -1.0 ) ) );
  float sw = weigh( texture2D( image, at + texel * vec2( -1.0, 1.0 ) ) );
  float se = weigh( texture2D( image, at + texel * vec2( 1.0, 1.0 ) ) );
  float m = weigh( middle );
  float low = min( m, min( min( nw, ne ), min( sw, se ) ) );
  float high = max( m, max( max( nw, ne ), max( sw, se ) ) );
  gl_FragColor = middle;
  if ( high - low < 0.07 ) return;
  vec2 dir = vec2( ( sw + se ) - ( nw + ne ), ( nw + sw ) - ( ne + se ) );
  float ease = max( ( nw + ne + sw + se ) * 0.03125, 0.0078125 );
  dir = clamp( dir / ( min( abs( dir.x ), abs( dir.y ) ) + ease ), -6.0, 6.0 ) * texel;
  vec4 near = 0.5 * ( texture2D( image, at - dir / 6.0 ) + texture2D( image, at + dir / 6.0 ) );
  vec4 far = 0.5 * near + 0.25 * ( texture2D( image, at - dir * 0.5 ) + texture2D( image, at + dir * 0.5 ) );
  float f = weigh( far );
  gl_FragColor = f < low || f > high ? near : far;
}`;

/** Desenha a cena maior, reduz, aplica a curva de tom e escreve o aviso por cima. */
export class Finish {
  readonly #renderer: WebGLRenderer;
  #scale = 1;
  readonly #light: boolean;
  readonly #camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  readonly #screen = new Scene();
  readonly #overlay = new Scene();
  readonly #material: ShaderMaterial;
  readonly #backdrop = new Vector4(0, 0, 0, 0);
  #target?: WebGLRenderTarget;
  #copy?: FramebufferTexture;
  #notice = "";
  #label?: Mesh;
  #width = 1;
  #height = 1;

  constructor(renderer: WebGLRenderer, light: boolean, scale = 1.5) {
    this.#renderer = renderer;
    this.#light = light;
    this.setScale(scale);
    this.#material = new ShaderMaterial({
      toneMapped: !light,
      uniforms: {
        image: { value: null },
        texel: { value: [1, 1] },
        backdrop: { value: this.#backdrop },
      },
      vertexShader:
        "varying vec2 at; void main() { at = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }",
      fragmentShader: light ? SMOOTH_FRAGMENT : FINISH_FRAGMENT,
      depthTest: false,
      depthWrite: false,
      // No modo leve a imagem lida é trocada inteira pela lisa, sem misturar.
      blending: light ? NoBlending : NormalBlending,
      transparent: true,
      // A cor já sai multiplicada pela transparência.
      premultipliedAlpha: true,
    });
    const quad = new Mesh(new PlaneGeometry(2, 2), this.#material);
    quad.frustumCulled = false;
    this.#screen.add(quad);
  }

  setSize(width: number, height: number): void {
    if (width === this.#width && height === this.#height) return;
    this.#width = Math.max(1, width);
    this.#height = Math.max(1, height);
    this.#allocate();
    this.#write();
  }

  /** Quanto maior desenhar antes de reduzir. */
  setScale(scale: number): void {
    const next = Math.min(MAX_SUPERSAMPLE, Math.max(1, scale));
    if (next === this.#scale) return;
    this.#scale = next;
    if (this.#target) this.#allocate();
  }

  #allocate(): void {
    if (this.#light) {
      this.#copy?.dispose();
      this.#copy = new FramebufferTexture(this.#width, this.#height);
      this.#copy.minFilter = LinearFilter;
      this.#copy.magFilter = LinearFilter;
      this.#material.uniforms.image = { value: this.#copy };
      this.#material.uniforms.texel = { value: [1 / this.#width, 1 / this.#height] };
      return;
    }
    this.#target?.dispose();
    this.#target = new WebGLRenderTarget(
      Math.round(this.#width * this.#scale),
      Math.round(this.#height * this.#scale),
      { samples: 4, type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter },
    );
    this.#material.uniforms.image = { value: this.#target.texture };
    this.#material.uniforms.texel = { value: [1 / this.#width, 1 / this.#height] };
  }

  /** Cor de fundo (CSS), exata; `null` deixa transparente. */
  setBackdrop(color: string | null): void {
    if (!color) {
      this.#backdrop.set(0, 0, 0, 0);
      return;
    }
    const c = new Color(color).convertLinearToSRGB();
    this.#backdrop.set(c.r, c.g, c.b, 1);
  }

  /** Aviso na base da janela, abaixo das mãos. */
  setNotice(text: string | null): void {
    const next = text?.trim() ?? "";
    if (next === this.#notice) return;
    this.#notice = next;
    this.#write();
  }

  #write(): void {
    if (this.#label) {
      const material = this.#label.material as MeshBasicMaterial;
      material.map?.dispose();
      material.dispose();
      this.#label.geometry.dispose();
      this.#overlay.remove(this.#label);
      this.#label = undefined;
    }
    if (!this.#notice || typeof document === "undefined") return;
    // Na menor janela recomendada (metade da altura da tela), a letra ainda fica legível.
    const size = Math.max(11, Math.round(this.#height * 0.034));
    const canvas = document.createElement("canvas");
    const pen = canvas.getContext("2d");
    if (!pen) return;
    const font = `600 ${size}px "Segoe UI", system-ui, sans-serif`;
    pen.font = font;
    const pad = Math.round(size * 0.7);
    canvas.width = Math.min(this.#width, Math.ceil(pen.measureText(this.#notice).width) + 2 * pad);
    canvas.height = Math.round(size * 1.7);
    pen.font = font;
    pen.fillStyle = "rgba(12, 16, 20, 0.82)";
    pen.beginPath();
    pen.roundRect(0, 0, canvas.width, canvas.height, size * 0.3);
    pen.fill();
    pen.fillStyle = "#ffffff";
    pen.textAlign = "center";
    pen.textBaseline = "middle";
    pen.fillText(this.#notice, canvas.width / 2, canvas.height * 0.53, canvas.width - pad);
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    map.generateMipmaps = false;
    map.minFilter = LinearFilter;
    const [w, h] = [(2 * canvas.width) / this.#width, (2 * canvas.height) / this.#height];
    this.#label = new Mesh(
      new PlaneGeometry(w, h),
      new MeshBasicMaterial({ map, transparent: true, toneMapped: false, depthTest: false }),
    );
    this.#label.position.set(0, -1 + h / 2 + 0.022, -0.5);
    this.#label.frustumCulled = false;
    this.#overlay.add(this.#label);
  }

  render(scene: Scene, camera: PerspectiveCamera): void {
    const renderer = this.#renderer;
    renderer.autoClear = true;
    if (this.#light || !this.#target) {
      renderer.setClearColor(
        new Color().setRGB(this.#backdrop.x, this.#backdrop.y, this.#backdrop.z, SRGBColorSpace),
        this.#backdrop.w,
      );
      renderer.render(scene, camera);
      if (this.#copy) {
        renderer.copyFramebufferToTexture(this.#copy);
        renderer.autoClear = false;
        renderer.render(this.#screen, this.#camera);
        renderer.autoClear = true;
      }
    } else {
      renderer.setClearColor(0x000000, 0);
      renderer.setRenderTarget(this.#target);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.toneMapping = NeutralToneMapping;
      renderer.render(this.#screen, this.#camera);
    }
    if (this.#label) {
      renderer.autoClear = false;
      renderer.render(this.#overlay, this.#camera);
      renderer.autoClear = true;
    }
  }

  dispose(): void {
    this.#target?.dispose();
    this.#copy?.dispose();
    this.#material.dispose();
    this.#notice = "";
    this.#write();
  }
}
