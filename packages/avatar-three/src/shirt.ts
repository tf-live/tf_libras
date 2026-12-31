import { Color, DoubleSide, MeshPhysicalMaterial } from "three";
import { HAND_SHADE, type LivingShade } from "./shade";

/** Material da camiseta de pano: a mesma medida de luz da gola, com a sombra das dobras por ponto. */

/** Quanto da luz o tecido da gola devolve (a textura dela é clara). */
const FABRIC = 0.61;

const SHIRT_LEVELS = `
  float torso = smoothstep( 0.30, 0.20, abs( vRest.x ) );
  // Em triângulo visto de quina, a placa estica os valores para fora de 0 a 1.
  float inner = clamp( vOpen, 0.0, 1.0 );
  if ( ! gl_FrontFacing ) {
    // O avesso só aparece na boca da manga, na gola e na barra. No resto é uma dobra que passou para
    // a frente da outra: vale como pano por fora, senão vira uma mancha preta no meio da manga.
    inner = mix( 0.86, 0.45 * inner, mouth( vRest ) );
  }
  inner *= mix( 1.0, handShade( - vViewPosition, geometryNormal ), torso );
  reflectedLight.indirectDiffuse *= 0.55 * inner * inner;
  reflectedLight.directDiffuse *= 1.75 * mix( 1.0, inner, 0.75 );
  // Algodão não brilha como cetim.
  reflectedLight.directSpecular *= 0.35 * inner;
  reflectedLight.indirectSpecular = min( reflectedLight.indirectSpecular, vec3( 0.032 ) ) * inner;
  sheenSpecularDirect *= mix( 1.0, inner, 0.6 );
  sheenSpecularIndirect *= inner;
  vec3 lit = 0.87 * ( reflectedLight.directDiffuse + reflectedLight.indirectDiffuse
    + reflectedLight.directSpecular + reflectedLight.indirectSpecular + sheenSpecularDirect + sheenSpecularIndirect );
  sheenSpecularDirect = sheenSpecularIndirect = vec3( 0.0 );
  vec3 dye = max( diffuse / ${FABRIC.toFixed(3)}, vec3( 1e-3 ) );
  float strong = max( dye.r, max( dye.g, dye.b ) );
  float peak = max( lit.r, max( lit.g, lit.b ) );
  float limit = 0.05 + 1.1 * strong;
  float held = peak / pow( 1.0 + pow( peak / limit, 4.0 ), 0.25 );
  float least = max( 0.020, 0.13 * strong ) * mix( 0.35, 1.0, inner );
  vec3 returned = least * exp( - held / least ) * dye / strong;
  float nearer = 1.0 + 0.21 * clamp( vRest.x / 0.16, -1.0, 1.0 );
  reflectedLight.indirectDiffuse = nearer * ( lit * held / max( peak, 1e-4 ) + returned );
  reflectedLight.directDiffuse = reflectedLight.directSpecular = reflectedLight.indirectSpecular = vec3( 0.0 );`;

/** Inclina a superfície conforme o amassado. */
const BUMP = `
  {
    float bump = crumple( vRest );
    vec3 sx = dFdx( - vViewPosition );
    vec3 sy = dFdy( - vViewPosition );
    vec3 r1 = cross( sy, normal );
    vec3 r2 = cross( normal, sx );
    float area = dot( sx, r1 ) * faceDirection;
    vec3 slope = sign( area ) * ( dFdx( bump ) * r1 + dFdy( bump ) * r2 );
    normal = normalize( abs( area ) * normal - slope );
  }`;

/** Fio da malha: um grão fino, preso no pano, para a cor não sair chapada. */
const THREAD = `
float threadHash( vec3 p ) { return fract( sin( dot( p, vec3( 127.1, 311.7, 74.7 ) ) ) * 43758.5453 ); }
float threadNoise( vec3 p ) {
  vec3 i = floor( p ); vec3 f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( threadHash( i ), threadHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( threadHash( i + vec3( 0, 1, 0 ) ), threadHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
    mix( mix( threadHash( i + vec3( 0, 0, 1 ) ), threadHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( threadHash( i + vec3( 0, 1, 1 ) ), threadHash( i + vec3( 1, 1, 1 ) ), f.x ), f.y ), f.z );
}
`;

/**
 * Costuras, medidas no pano aberto (m): a da cava, que une a manga ao corpo, e o pesponto duplo da
 * boca da manga. É o que diz que aquilo é uma camiseta, e não uma casca.
 */
const SEAMS = `
float seamLine( float d, float w ) { return exp( - d * d / ( w * w ) ); }
float seams( vec3 p, out float groove ) {
  float x = abs( p.x );
  vec3 arm = vec3( x - 0.1832, p.y - 1.3626, p.z - 0.0197 );
  float along = dot( arm, vec3( 0.6572, -0.7537, -0.0085 ) );
  float sleeve = smoothstep( 0.17, 0.20, x );
  float hole = x - 0.176 - 0.15 * ( p.y - 1.290 ) + 0.9 * ( p.z - 0.02 ) * ( p.z - 0.02 );
  float body = smoothstep( 1.262, 1.285, p.y );
  float stitch = sleeve * ( seamLine( along - 0.1330, 0.0007 ) + seamLine( along - 0.1365, 0.0007 ) );
  float set = body * seamLine( hole, 0.0011 );
  groove = body * hole / 0.0022 * seamLine( hole, 0.0022 ) + 0.5 * sleeve * ( along - 0.1348 ) / 0.0034 * seamLine( along - 0.1348, 0.0034 );
  return 1.0 - 0.42 * min( 1.0, stitch + set );
}
/** 1 perto da boca da manga, da gola e da barra, onde dá para ver o avesso. */
float mouth( vec3 p ) {
  float x = abs( p.x );
  float along = dot( vec3( x - 0.1832, p.y - 1.3626, p.z - 0.0197 ), vec3( 0.6572, -0.7537, -0.0085 ) );
  float sleeve = smoothstep( 0.17, 0.20, x ) * smoothstep( 0.085, 0.105, along );
  float neck = smoothstep( 0.13, 0.11, x ) * smoothstep( 1.43, 1.45, p.y );
  return max( sleeve, max( neck, smoothstep( 0.83, 0.80, p.y ) ) );
}
`;

/** Amassado leve de algodão usado: vincos rasos, mais deitados que em pé, presos no pano (m). */
const CRUMPLE = `
float ridge( float n ) { float r = 1.0 - abs( 2.0 * n - 1.0 ); return r * r; }
float crumple( vec3 p ) {
  float away = smoothstep( 0.30, 0.16, abs( p.x ) );
  vec3 q = p + 0.012 * vec3( threadNoise( p * 22.0 ), threadNoise( p * 19.0 + 7.0 ), 0.0 );
  float h = 0.55 * ridge( threadNoise( vec3( q.x * 13.0, q.y * 46.0 + 9.0 * q.x, q.z * 13.0 ) ) )
    + 0.35 * ridge( threadNoise( vec3( q.x * 24.0 + 3.0, q.y * 88.0 - 14.0 * q.x, q.z * 24.0 ) ) )
    + 0.45 * threadNoise( vec3( q.x * 30.0, q.y * 34.0, q.z * 30.0 ) );
  return 0.00095 * h * mix( 0.55, 1.0, away );
}
`;

/** Nome do material da camiseta. */
export const SHIRT = "Shirt";

/** Preta, a mesma cor de fábrica do painel: sem escolha nenhuma ela não sai branca. */
const BLACK = "#2b2a2c";

export function shirtMaterial(shape: LivingShade): MeshPhysicalMaterial {
  const material = new MeshPhysicalMaterial({
    name: SHIRT,
    color: BLACK,
    roughness: 0.95,
    metalness: 0,
    sheen: 1,
    sheenColor: new Color(0.055, 0.055, 0.06),
    sheenRoughness: 0.55,
    side: DoubleSide,
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shape);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vRest;\nvarying float vOpen;")
      .replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvRest = position;\nvOpen = sheetOpen;",
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>\nvarying vec3 vRest;\nvarying float vOpen;\n${HAND_SHADE}${THREAD}${SEAMS}${CRUMPLE}`,
      )
      .replace(
        "#include <color_fragment>",
        "#include <color_fragment>\n  diffuseColor.rgb *= 0.90 + 0.12 * threadNoise( vRest * 420.0 ) + 0.08 * threadNoise( vRest * 130.0 );\n  float seamDip;\n  diffuseColor.rgb *= seams( vRest, seamDip );",
      )
      // Onde o pano dobra em cima dele mesmo a direção média pode dar zero: sem isto saía um ponto branco.
      .replace(
        "#include <normal_fragment_maps>",
        "#include <normal_fragment_maps>\n  if ( ! ( dot( normal, normal ) > 0.25 ) ) normal = nonPerturbedNormal = vec3( 0.0, 0.0, 1.0 );\n" +
          BUMP,
      )
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>\n${SHIRT_LEVELS}`);
  };
  material.customProgramCacheKey = () => "tf-camiseta";
  return material;
}
