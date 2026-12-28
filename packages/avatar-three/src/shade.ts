import type { VRM } from "@pixiv/three-vrm";
import { type Camera, type Object3D, Vector2, Vector3, Vector4 } from "three";

/**
 * O que muda na pele e no pano conforme o gesto: a sombra da mão perto do rosto e do peito e
 * os vincos da testa. Sem isso a mão parece colada por cima da imagem e a sobrancelha sobe
 * numa testa de cera.
 */
export interface LivingShade {
  /** Pedaços das mãos no espaço da câmera: centro (x, y, z) e raio (w). */
  handAt: { value: Vector4[] };
  /** Sobrancelha erguida (x) e franzida (y), de 0 a 1. */
  browLines: { value: Vector2 };
  /** Pálpebra fechada, de 0 a 1. */
  lids: { value: number };
}

/** Pedaços de cada mão: média dos ossos dados e o raio da bola que os cobre (m). */
const PIECES: ReadonlyArray<readonly [readonly string[], number]> = [
  [["Hand", "MiddleProximal"], 0.041],
  [["IndexProximal", "LittleProximal"], 0.035],
  [["IndexIntermediate"], 0.014],
  [["MiddleIntermediate", "RingIntermediate"], 0.02],
  [["IndexDistal"], 0.012],
  [["MiddleDistal", "RingDistal"], 0.017],
  [["ThumbDistal"], 0.014],
];
const COUNT = PIECES.length * 2;

export function livingShade(): LivingShade {
  return {
    // Longe de tudo até a primeira pose: não faz sombra nenhuma.
    handAt: { value: Array.from({ length: COUNT }, () => new Vector4(0, 0, 1e3, 0.01)) },
    browLines: { value: new Vector2() },
    lids: { value: 0 },
  };
}

/**
 * Quanto da luz de todos os lados ainda chega num ponto, com as mãos por perto. É a conta de
 * uma bola na frente de uma superfície: some rápido com a distância e só vale para o lado
 * que está virado para a mão.
 */
export const HAND_SHADE = `
uniform vec4 handAt[ ${COUNT} ];
float handShade( vec3 at, vec3 facing ) {
  float open = 1.0;
  for ( int i = 0; i < ${COUNT}; i ++ ) {
    vec3 to = handAt[ i ].xyz - at;
    float far = max( dot( to, to ), 0.0001 );
    float cover = max( dot( facing, to ) / sqrt( far ), 0.0 ) * handAt[ i ].w * handAt[ i ].w / far;
    open *= 1.0 - min( cover, 0.75 );
  }
  return open;
}
`;

/**
 * Vincos da testa (sobrancelha erguida) e entre as sobrancelhas (franzida), na pose T do
 * modelo. Cada vinco é uma linha escura com um fio claro embaixo, onde a luz de cima bate.
 */
export const BROW_LINES = `
uniform vec2 browLines;
float skinCrease( float d, float w ) {
  float e = d + w * 1.5;
  return exp( - d * d / ( w * w ) ) - 0.45 * exp( - e * e / ( w * w ) );
}
float browShade( vec3 p ) {
  if ( p.z < 0.08 || p.y < 1.600 || p.y > 1.660 ) return 1.0;
  float x = p.x * 100.0;
  float up = 0.0;
  for ( int i = 0; i < 3; i ++ ) {
    float k = float( i );
    float line = 1.6315 + 0.0068 * k + 0.0011 * sin( x * 0.9 + k * 1.7 ) + 0.0005 * sin( x * 2.3 + k * 4.1 );
    float reach = 4.3 - 0.5 * k + 0.4 * sin( k * 2.6 );
    float part = 0.62 + 0.38 * sin( x * 1.35 + k * 2.4 );
    up += part * smoothstep( reach, reach - 1.6, abs( x + 0.25 * sin( k * 3.0 ) ) ) * skinCrease( p.y - line, 0.00085 );
  }
  float side = p.x > 0.0 ? 1.0 : 0.86;
  float lean = 0.0062 + 0.10 * ( p.y - 1.612 );
  float between = side * smoothstep( 1.6045, 1.6095, p.y ) * smoothstep( 1.6265, 1.6190, p.y )
    * skinCrease( ( abs( p.x ) - lean ) * ( p.x > 0.0 ? 1.0 : - 1.0 ), 0.00135 );
  return 1.0 - 0.34 * browLines.x * up - 0.30 * browLines.y * between;
}
`;

/**
 * Pele da pálpebra que fecha. Na foto o olho está aberto e essa pele fica escondida na dobra:
 * ao fechar, a malha esticava a dobra escura. Aqui ela aparece lisa, com o volume do olho por
 * baixo e a sombra da sobrancelha em cima.
 */
export const EYELID = `
uniform float lids;
vec3 eyelid( vec3 color, vec3 p ) {
  float side = ( abs( p.x ) - 0.0292 ) / 0.0168;
  if ( lids < 0.02 || p.z < 0.128 || abs( side ) > 1.0 ) return color;
  float top = 1.6068 + 0.0016 * smoothstep( - 0.9, 0.6, side );
  float up = ( p.y - 1.6024 ) / ( top - 1.6024 );
  float skin = 0.80 * smoothstep( 0.02, 0.28, up ) * ( 1.0 - smoothstep( 0.72, 1.25, up ) ) * ( 1.0 - smoothstep( 0.30, 1.0, abs( side ) ) );
  float bulge = ( up - 0.34 ) / 0.30;
  float ball = 0.74 + 0.34 * exp( - bulge * bulge ) * ( 1.0 - 0.7 * side * side )
    - 0.24 * smoothstep( 0.55, 1.05, up ) - 0.16 * smoothstep( 0.1, - 0.8, side );
  return mix( color, vec3( 0.50, 0.225, 0.122 ) * ball, skin * smoothstep( 0.02, 0.45, lids ) );
}
`;

/**
 * O olho recua atrás da pálpebra que fecha. Com a testa franzida a pálpebra desce rente a ele, e
 * na piscada a íris aparecia por cima da pele.
 */
export const EYE_BACK = `
transformed.z -= 0.004 * smoothstep( 0.0, 0.5, lids );
`;

/** Acompanha as mãos, quadro a quadro. */
export class HandShade {
  readonly #uniforms: LivingShade;
  readonly #pieces: Array<{ bones: Object3D[]; radius: number }> = [];

  constructor(vrm: VRM, uniforms: LivingShade) {
    this.#uniforms = uniforms;
    for (const side of ["left", "right"]) {
      for (const [names, radius] of PIECES) {
        const bones = names.flatMap((name) => {
          const node = vrm.humanoid.getRawBoneNode(`${side}${name}` as never);
          return node ? [node as Object3D] : [];
        });
        if (bones.length) this.#pieces.push({ bones, radius });
      }
    }
  }

  /** Depois que os ossos estão na pose do quadro e a câmera no lugar. */
  update(camera: Camera): void {
    const at = new Vector3();
    this.#pieces.forEach(({ bones, radius }, i) => {
      const middle = new Vector3();
      for (const bone of bones) middle.add(bone.getWorldPosition(at));
      middle.divideScalar(bones.length).applyMatrix4(camera.matrixWorldInverse);
      this.#uniforms.handAt.value[i]?.set(middle.x, middle.y, middle.z, radius);
    });
  }
}
