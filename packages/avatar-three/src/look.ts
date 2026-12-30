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
import {
  ELBOW_BEND,
  JOINT_PARS,
  type JointUniforms,
  SLEEVE_FOLDS,
  SLEEVE_NORMAL,
  WRIST_BEND,
} from "./joints";
import { BROW_LINES, EYE_BACK, EYELID, HAND_SHADE, type LivingShade } from "./shade";
import { SHUTTER_READ, Shutter } from "./shutter";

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

/** O que a pele e o pano leem da pose de cada quadro. */
export type ShapeUniforms = JointUniforms & LivingShade;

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
  // Na própria mão a conta não vale: ela mesma é a mão.
  float reached = portrait > 0.0 ? mix( 1.0, handShade( - vViewPosition, geometryNormal ), portrait ) : 1.0;
  vec3 litSkin = ( reflectedLight.directDiffuse + reflectedLight.indirectDiffuse ) * SKIN_LEVEL;
  // O pescoço fica embaixo do queixo: a luz da cena, que vem de cima, o deixava mais escuro que na foto.
  float throat = portrait * smoothstep( 1.505, 1.470, vBind.y );
  reflectedLight.directDiffuse = mix( material.diffuseContribution, litSkin, mix( 0.90, 0.55 - 0.40 * throat, portrait ) );
  // A sombra na pele é quente: o vermelho atravessa mais.
  reflectedLight.directDiffuse *= pow( vec3( reached ), vec3( 0.86, 1.06, 1.14 ) ) * pow( vec3( browShade( vBind ) ), vec3( 0.85, 1.0, 1.05 ) );
  reflectedLight.indirectDiffuse = vec3( 0.0 );
  reflectedLight.directSpecular *= mix( 0.60, 0.20, portrait );
  // De raspão, o reflexo do ambiente punha uma névoa cinza na lateral do rosto.
  reflectedLight.indirectSpecular = min( reflectedLight.indirectSpecular, vec3( mix( 0.05, 0.028, portrait ) ) ) * reached;`;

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
    // Mechas de tamanhos misturados: todas iguais, o contorno virava um serrote.
    around += 5.0 * hairStrands( around * 0.13 + 9.0 );
    float tuft = 0.40 * hairStrands( around * 0.11 ) + 0.35 * hairStrands( around * 0.31 + 3.0 ) + 0.25 * hairStrands( around * 0.77 + 5.0 );
    float strand = 0.45 * hairStrands( around * 1.3 + 7.0 ) + 0.55 * hairStrands( around * 2.9 + 1.0 );
    float tip = 0.0021 * length * tuft * tuft;
    float cover = smoothstep( tip, tip + length * ( 0.0011 + 0.0031 * strand ), inside );
    diffuseColor.a *= mix( 1.0, cover, smoothstep( 0.05, 0.5, hair ) );
    if ( diffuseColor.a < 0.02 ) discard;
  }
#endif
`;

function patchSkin(material: MeshStandardMaterial, shape: ShapeUniforms): void {
  // A ponta do cabelo é meio transparente: a pele é desenhada depois da roupa e dos olhos.
  material.transparent = material.name === SKIN;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shape);
    const lights = ShaderChunk.lights_physical_pars_fragment.replace(DIFFUSE, SKIN_DIFFUSE);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>\nvarying vec3 vBind;\nuniform float lids;\n${JOINT_PARS}`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>\nvBind = position;\n${material.name === EYES ? EYE_BACK : ""}`,
      )
      .replace("#include <skinning_vertex>", `#include <skinning_vertex>\n${WRIST_BEND}`);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\n#define SKIN_LEVEL ${SKIN_LEVEL.toFixed(3)}\n${HAIR_PARS}${HAND_SHADE}${BROW_LINES}${material.name === SKIN ? EYELID : ""}`,
      )
      .replace("#include <lights_physical_pars_fragment>", lights)
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>\n${SKIN_LEVELS}`)
      .replace("#include <alphahash_fragment>", HAIR_EDGE)
      .replace(
        "#include <color_fragment>",
        material.name === SKIN
          ? "#include <color_fragment>\n  diffuseColor.rgb = eyelid( diffuseColor.rgb, vBind );"
          : "#include <color_fragment>",
      );
  };
  material.customProgramCacheKey = () => `tf-pele-${material.name}`;
}

/**
 * Tecido: menos luz de todos os lados e mais luz de um lado só. É a diferença entre o alto
 * da dobra e o fundo dela que faz a malha preta parecer pano, e não uma mancha lisa.
 */
const CLOTH_LEVELS = `
  // O lado de dentro da manga, no punho, fica na sombra.
  float hollow = gl_FrontFacing ? 1.0 : mix( 1.0, 0.55, smoothstep( 0.58, 0.63, abs( vBind.x ) ) );
  float inner = hollow * ( 1.0 - 0.45 * clamp( - fold / 0.0022, 0.0, 1.0 ) );
  // Com o braço erguido, a frente da axila vira uma dobra funda: o peito escurece até ela.
  vec2 pit = vec2( abs( vBind.x ) - 0.166, 0.75 * ( vBind.y - 1.322 ) ) / 0.052;
  inner *= 1.0 - 0.78 * jointFold[ vBind.x > 0.0 ? 0 : 1 ].w * exp( - dot( pit, pit ) );
  // Da axila saem três pregas para o peito, mais fundas quanto mais o braço sobe.
  vec2 hem = vec2( 0.158 - abs( vBind.x ), vBind.y - 1.318 );
  float away = length( hem );
  if ( away < 0.12 && vBind.z > 0.0 ) {
    float way = atan( hem.y, hem.x );
    float pleats = 0.0;
    for ( int i = 0; i < 3; i ++ ) {
      float k = float( i );
      float off = away * ( way - 0.85 + 0.62 * k - 0.13 * sin( away * 46.0 + k * 2.3 + sign( vBind.x ) ) );
      float wide = 0.0026 + 0.022 * away;
      pleats += exp( - off * off / ( wide * wide ) ) - 0.75 * exp( - pow( ( off - 2.1 * wide ) / wide, 2.0 ) );
    }
    pleats *= smoothstep( 0.012, 0.034, away ) * smoothstep( 0.12, 0.045, away ) * smoothstep( 0.0, 0.035, vBind.z );
    inner *= 1.0 - ( 0.15 + 0.22 * jointFold[ vBind.x > 0.0 ? 0 : 1 ].w ) * pleats;
  }
  inner *= 1.0 - 0.72 * insideElbow( vBind );
  // A mão perto do peito tira a luz do pano.
  float torso = smoothstep( 0.30, 0.22, abs( vBind.x ) );
  if ( torso > 0.0 ) inner *= mix( 1.0, handShade( - vViewPosition, geometryNormal ), torso );
  // A textura já traz a sombra de onde o pano encosta: ali ele também não brilha.
  float open = inner;
  #ifdef USE_MAP
    open *= clamp( sampledDiffuseColor.g / FABRIC, 0.0, 1.15 );
  #endif
  reflectedLight.indirectDiffuse *= 0.55 * inner;
  reflectedLight.directDiffuse *= 1.15 * inner;
  // Algodão não brilha como cetim.
  reflectedLight.directSpecular *= 0.35 * open;
  reflectedLight.indirectSpecular = min( reflectedLight.indirectSpecular, vec3( 0.032 ) ) * open;
  #ifdef USE_SHEEN
    sheenSpecularDirect *= open;
    sheenSpecularIndirect *= open;
  #endif
  // Na foto o pano preto vai de 16 a 45, sem brilho de cetim e sem preto puro: o corpo e o chão
  // devolvem luz até para a axila, que com o braço erguido virava um buraco.
  vec3 lit = 0.87 * ( reflectedLight.directDiffuse + reflectedLight.indirectDiffuse
    + reflectedLight.directSpecular + reflectedLight.indirectSpecular );
  #ifdef USE_SHEEN
    lit += 0.87 * ( sheenSpecularDirect + sheenSpecularIndirect );
    sheenSpecularDirect = sheenSpecularIndirect = vec3( 0.0 );
  #endif
  vec3 dye = max( diffuse, vec3( 1e-3 ) );
  float strong = max( dye.r, max( dye.g, dye.b ) );
  float peak = max( lit.r, max( lit.g, lit.b ) );
  float limit = 0.05 + 1.1 * strong;
  float held = peak / pow( 1.0 + pow( peak / limit, 4.0 ), 0.25 );
  float least = max( 0.028, 0.17 * strong );
  vec3 returned = least * hollow * exp( - held / least ) * dye / strong;
  // A luz principal está perto e do lado esquerdo de quem sinaliza: na foto, a bochecha e a camisa
  // desse lado são uns 20% mais claras. Igual dos dois lados, o corpo parecia um recorte.
  float nearer = 1.0 + 0.21 * clamp( vBind.x / 0.16, -1.0, 1.0 );
  reflectedLight.indirectDiffuse = nearer * ( lit * held / max( peak, 1e-4 ) + returned );
  reflectedLight.directDiffuse = reflectedLight.directSpecular = reflectedLight.indirectSpecular = vec3( 0.0 );`;

/**
 * Quando o ombro sobe, um triângulo ou outro do peito dobra sobre o vizinho e mostra o avesso:
 * aparecia um risco escuro na roupa clara. Só a boca da manga tem avesso de verdade.
 */
const CREASED = `
  if ( ! gl_FrontFacing && abs( vBind.x ) < 0.58 ) {
    normal = nonPerturbedNormal = - normal;
    #ifdef USE_NORMALMAP_TANGENTSPACE
      tbn = - 1.0 * tbn;
    #endif
  }`;

/** O braço que sobe puxa a malha: as dobras da cintura daquele lado se esticam e somem. */
const WAIST_PULL = `
  float pulled = 0.85 * mix( jointFold[ 1 ].w, jointFold[ 0 ].w, smoothstep( -0.08, 0.08, vBind.x ) )
    * smoothstep( 1.17, 1.10, vBind.y ) * smoothstep( 0.24, 0.20, abs( vBind.x ) );
  diffuseColor.rgb = mix( diffuseColor.rgb, diffuse * FABRIC, pulled );`;

function patchCloth(material: MeshStandardMaterial, shape: ShapeUniforms): void {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shape);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>\nvarying vec3 vBind;\n${JOINT_PARS}${SLEEVE_FOLDS}`,
      )
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvBind = position;\ntransformed += objectNormal * sleeveFold( position );",
      )
      .replace(
        "#include <skinning_vertex>",
        `#include <skinning_vertex>\n${ELBOW_BEND}${WRIST_BEND}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\n#define FABRIC ${FABRIC.toFixed(3)}\nvarying vec3 vBind;\nuniform vec4 jointFold[ 4 ];\n${SLEEVE_FOLDS}${HAND_SHADE}`,
      )
      .replace("#include <map_fragment>", `#include <map_fragment>\n${WAIST_PULL}`)
      .replace("#include <normal_fragment_begin>", `#include <normal_fragment_begin>\n${CREASED}`)
      .replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>\n  normal = normalize( mix( normal, nonPerturbedNormal, pulled ) );\n${SLEEVE_NORMAL}`,
      )
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>\n${CLOTH_LEVELS}`);
  };
  material.customProgramCacheKey = () => "tf-pano";
}

/** Dentes e língua ficam na sombra da boca, e mais ainda no fundo dela. */
const MOUTH = new Set(["Teeth", "Tongue"]);
const MOUTH_LEVELS = `
  float shown = 0.03 + 0.62 * pow( smoothstep( 0.117, 0.144, vBind.z ), 1.4 );
  reflectedLight.directDiffuse *= shown;
  reflectedLight.indirectDiffuse *= shown;
  reflectedLight.directSpecular *= 0.15 * shown;
  reflectedLight.indirectSpecular *= 0.15 * shown;`;

function patchMouth(material: MeshStandardMaterial): void {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vBind;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvBind = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vBind;")
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>\n${MOUTH_LEVELS}`);
  };
  material.customProgramCacheKey = () => "tf-boca";
}

/** Volume no modo leve: quanto a luz varia em cada material (a foto do rosto já tem a dela). */
const LIGHT_DEPTH: Readonly<Record<string, number>> = { [SKIN]: 0.22, [CLOTHES]: 0.95 };

/** No modo completo o pano escuro sai mais escuro que a cor pedida, como na foto. Aqui também. */
const DARK_CLOTH = `
  diffuseColor.rgb *= mix( 0.52, 1.0, smoothstep( 0.03, 0.2, max( diffuse.r, max( diffuse.g, diffuse.b ) ) ) );`;

/** Só a cor, a textura e uma luz única por vértice, que quase não pesa no processador. */
function flat(material: Material, joints: ShapeUniforms): Material {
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
  if (MOUTH.has(from.name)) plain.color = from.color.clone().multiplyScalar(0.45);
  if (from.name === EYES) {
    plain.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, joints);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nuniform float lids;")
        .replace("#include <begin_vertex>", `#include <begin_vertex>\n${EYE_BACK}`);
    };
    plain.customProgramCacheKey = () => "tf-leve-olho";
  }
  const depth = LIGHT_DEPTH[from.name] ?? 0;
  if (depth > 0) {
    const joint = from.name === CLOTHES ? ELBOW_BEND + WRIST_BEND : WRIST_BEND;
    plain.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, joints);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", `#include <common>\n${JOINT_PARS}`)
        .replace("#include <skinning_vertex>", `#include <skinning_vertex>\n${joint}`)
        .replace("#include <common>", "#include <common>\nvarying float vShade;")
        .replace(
          "#include <project_vertex>",
          `#include <project_vertex>
          #ifdef USE_SKINNING
            float lit = 0.5 + 0.5 * dot( normalize( transformedNormal ), vec3( 0.36, 0.48, 0.80 ) );
            vShade = 1.0 + ${depth.toFixed(2)} * ( lit * lit - 0.68 )${from.name === CLOTHES ? " + 0.21 * clamp( position.x / 0.16, -1.0, 1.0 )" : ""};
          #else
            vShade = 1.0;
          #endif`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying float vShade;")
        .replace(
          "#include <map_fragment>",
          `#include <map_fragment>\n  diffuseColor.rgb *= vShade;\n${from.name === CLOTHES ? DARK_CLOTH : ""}`,
        );
    };
    plain.customProgramCacheKey = () => `tf-leve-${depth}`;
  }
  return plain;
}

/**
 * Prepara os materiais do modelo: completos ou, sem placa de vídeo, só com a cor.
 * Devolve se é a da roupa, que segue as medidas de `joints`.
 */
export function dressMesh(mesh: Mesh, light: boolean, shape: ShapeUniforms): boolean {
  let shirt = false;
  // Uma lista só é desenhada quando a malha tem grupos: mantém o formato original.
  const each = (material: Material): Material => {
    if (material.name === CLOTHES) shirt = true;
    if (light) return flat(material, shape);
    if (material.name === SKIN || material.name === EYES)
      patchSkin(material as MeshStandardMaterial, shape);
    else if (material.name === CLOTHES) patchCloth(material as MeshStandardMaterial, shape);
    else if (MOUTH.has(material.name)) patchMouth(material as MeshStandardMaterial);
    else if (material.alphaTest > 0) material.alphaToCoverage = true;
    return material;
  };
  mesh.material = Array.isArray(mesh.material) ? mesh.material.map(each) : each(mesh.material);
  return shirt;
}

/**
 * Cor da roupa. A textura do tecido é clara e neutra: a cor entra por cima, e a mesma
 * roupa serve de preta, azul ou cinza.
 */
export function dyeClothes(root: Object3D, color: string): void {
  root.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh) return;
    for (const material of ([] as Material[]).concat(mesh.material)) {
      if (material.name !== CLOTHES) continue;
      const target = (material as MeshStandardMaterial).color;
      // O tecido da textura é claro (0,61 da luz): compensa para sair a cor pedida.
      target.set(color);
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
uniform float seed;
varying vec2 at;
// Reduz a imagem grande: quatro leituras já filtradas pela placa.
vec4 reduced( vec2 at ) {
  return 0.25 * ( texture2D( image, at + texel * vec2( -0.25, -0.25 ) )
    + texture2D( image, at + texel * vec2( 0.25, -0.25 ) )
    + texture2D( image, at + texel * vec2( -0.25, 0.25 ) )
    + texture2D( image, at + texel * vec2( 0.25, 0.25 ) ) );
}
${SHUTTER_READ}
float speck( vec2 p ) { return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }
void main() {
  vec4 c = shuttered( at );
  gl_FragColor = vec4( c.a > 0.0 ? c.rgb / c.a : vec3( 0.0 ), 1.0 );
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // Grão fino de câmera, só na pessoa: o fundo sai liso, da cor exata que foi pedida.
  vec2 point = floor( at / texel );
  float grain = speck( point + seed ) + speck( point.yx + seed * 1.7 + 11.3 ) - 1.0;
  gl_FragColor.rgb += grain * mix( 0.011, 0.007, dot( gl_FragColor.rgb, vec3( 0.3, 0.59, 0.11 ) ) );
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
  readonly #shutter?: Shutter;
  #target?: WebGLRenderTarget;
  #copy?: FramebufferTexture;
  #grain = 0;
  #notice = "";
  #label?: Mesh;
  #width = 1;
  #height = 1;

  constructor(renderer: WebGLRenderer, light: boolean, scale = 1.5) {
    this.#renderer = renderer;
    this.#light = light;
    this.setScale(scale);
    if (!light) this.#shutter = new Shutter(renderer, this.#camera);
    this.#material = new ShaderMaterial({
      toneMapped: !light,
      uniforms: {
        image: { value: null },
        texel: { value: [1, 1] },
        backdrop: { value: this.#backdrop },
        seed: { value: 0 },
        motion: { value: null },
        around: { value: null },
        longest: { value: this.#shutter?.longest ?? 0 },
        shutterOn: { value: 0 },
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
    this.#shutter?.setSize(this.#width, this.#height);
    this.#material.uniforms.motion = { value: this.#shutter?.motion ?? null };
    this.#material.uniforms.around = { value: this.#shutter?.around ?? null };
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

  /** Desenha o quadro; `dt` é o tempo desde a pose anterior (s). */
  render(scene: Scene, camera: PerspectiveCamera, dt: number): void {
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
      const moving = this.#shutter?.measure(scene, camera, dt) === true;
      this.#material.uniforms.shutterOn = { value: moving ? 1 : 0 };
      // Um grão diferente a cada quadro.
      this.#grain = (this.#grain + 61.8034) % 97;
      this.#material.uniforms.seed = { value: this.#grain };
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

  /** Chamado no fim de todo quadro, desenhado ou não. */
  remember(scene: Scene): void {
    this.#shutter?.remember(scene);
  }

  dispose(): void {
    this.#shutter?.dispose();
    this.#target?.dispose();
    this.#copy?.dispose();
    this.#material.dispose();
    this.#notice = "";
    this.#write();
  }
}
