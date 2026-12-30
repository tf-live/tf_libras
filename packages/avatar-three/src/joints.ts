import type { VRM } from "@pixiv/three-vrm";
import { MathUtils, type Mesh, type Object3D, Quaternion, Vector3, Vector4 } from "three";

/**
 * Cotovelo e punho do modelo do programa.
 *
 * Dobrar uma malha misturando dois ossos achata a junta: a ponta do cotovelo some, o braço
 * parece um tubo cortado e o punho vira um bico dentro da manga. Aqui a malha gira em volta
 * da junta, como o braço de verdade, e o pano franze no lado de dentro do cotovelo conforme
 * ele fecha.
 */

/** Cotovelo e punho na pose T do modelo (m). */
const ELBOW = { x: 0.4308, y: 1.3636, z: 0.0197 };
const WRIST_X = 0.6841;
/** Meia faixa em que a malha passa de um osso para o outro (m). São as mesmas de `corpo.py`. */
const ELBOW_HINGE = 0.058;
const WRIST_HINGE = 0.03;
/** Por fora do cotovelo a volta cabe nesta meia faixa (m). */
const ELBOW_TURN = 0.028;
/** O pano começa a franzir com o cotovelo nesta dobra e está todo franzido nesta outra (rad). */
const FOLD_START = 0.5;
const FOLD_FULL = 1.9;
/** O mesmo para a ponta do cotovelo, que só aparece com o braço bem dobrado (rad). */
const POINT_START = 1.1;
const POINT_FULL = 2.3;

const SIDES = ["left", "right"] as const;

/**
 * Medidas das juntas na pose do quadro, no espaço da malha: cotovelo esquerdo, cotovelo
 * direito, punho esquerdo e punho direito.
 */
export interface JointUniforms {
  jointAt: { value: Vector3[] };
  /** Eixo em volta do qual a junta dobra. */
  jointHinge: { value: Vector3[] };
  /** Para onde aponta o lado de fora da dobra. */
  jointTip: { value: Vector3[] };
  /** Cosseno da dobra, pano franzido, ponta fina e, no cotovelo, braço erguido (0 a 1). */
  jointFold: { value: Vector4[] };
  /** Lado de dentro do cotovelo na seção (y, z) do braço e na do antebraço, em pose T. */
  elbowCrook: { value: Vector4[] };
}

export function jointUniforms(): JointUniforms {
  const make = <T>(count: number, one: () => T) => ({ value: Array.from({ length: count }, one) });
  return {
    jointAt: make(4, () => new Vector3()),
    jointHinge: make(4, () => new Vector3(0, 1, 0)),
    jointTip: make(4, () => new Vector3(0, 0, -1)),
    jointFold: make(4, () => new Vector4(1, 0, 0, 0)),
    elbowCrook: make(2, () => new Vector4(0, 1, 0, 1)),
  };
}

const glsl = (x: number) => x.toFixed(5);

/** Medidas que a dobra usa no programa de vértices. */
export const JOINT_PARS = `
uniform vec3 jointAt[ 4 ];
uniform vec3 jointHinge[ 4 ];
uniform vec3 jointTip[ 4 ];
uniform vec4 jointFold[ 4 ];
`;

/**
 * Logo depois da malha dobrada pelos ossos. A mistura encurta a distância até a junta; na
 * parte de fora da dobra ela volta ao que era, e o contorno fica redondo.
 */
const bend = (from: number, to: number, first: number) => `
if ( abs( position.x ) > ${glsl(from)} && abs( position.x ) < ${glsl(to)} ) {
  int joint = ${first} + ( position.x > 0.0 ? 0 : 1 );
  float after = smoothstep( ${glsl(from)}, ${glsl(to)}, abs( position.x ) );
  float kept = sqrt( max( 1.0 - 2.0 * after * ( 1.0 - after ) * ( 1.0 - jointFold[ joint ].x ), 0.07 ) );
  vec3 away = transformed - jointAt[ joint ];
  vec3 along = jointHinge[ joint ] * dot( away, jointHinge[ joint ] );
  vec3 across = away - along;
  float outside = smoothstep( -0.2, 0.5, dot( across, jointTip[ joint ] ) / max( length( across ), 0.001 ) );
  transformed = jointAt[ joint ] + along + across * mix( 1.0, 1.0 / kept, outside );
}
`;
/**
 * Por fora do cotovelo, o braço e o antebraço seguem retos até a junta, e só ali o contorno
 * dá a volta. Misturar os ossos numa faixa larga encurtava o caminho e deixava a ponta como
 * uma bola pendurada no braço. Por dentro a mistura larga fica: é onde o pano amassa.
 */
const ELBOW_ROUND = `
if ( abs( abs( position.x ) - ${glsl(ELBOW.x)} ) < ${glsl(ELBOW_HINGE)} ) {
  int joint = position.x > 0.0 ? 0 : 1;
  float angle = acos( clamp( jointFold[ joint ].x, -1.0, 1.0 ) );
  if ( angle > 0.05 ) {
    float s = abs( position.x ) - ${glsl(ELBOW.x)};
    float after = smoothstep( - ${glsl(ELBOW_HINGE)}, ${glsl(ELBOW_HINGE)}, s );
    vec3 hinge = jointHinge[ joint ];
    vec3 tip = jointTip[ joint ];
    vec3 ahead = cross( hinge, tip );
    float c = cos( 0.5 * angle );
    float d = sin( 0.5 * angle ) * ( 2.0 * after - 1.0 );
    // Desfaz a mistura: quanto este ponto fica para fora (out) e para o lado (beside) do osso.
    vec3 away = transformed - jointAt[ joint ];
    vec3 normal = tip * c + ahead * d;
    float beside = dot( away, hinge );
    float out1 = dot( away - s * ( ahead * c - tip * d ), normal ) / max( dot( normal, normal ), 0.02 );
    float outside = smoothstep( 0.0, 0.6, out1 / max( length( vec2( out1, beside ) ), 0.001 ) );
    float turn = angle * ( smoothstep( - ${glsl(ELBOW_TURN)}, ${glsl(ELBOW_TURN)}, s ) - 0.5 );
    vec3 round1 = hinge * beside + ( ahead * cos( turn ) - tip * sin( turn ) ) * s + ( tip * cos( turn ) + ahead * sin( turn ) ) * out1;
    transformed = mix( transformed, jointAt[ joint ] + round1, outside );
  }
}
`;
/**
 * Dobrado, o cotovelo afina até a ponta do osso. Sem isto a manga, que é um tubo, terminava
 * num toco redondo da largura do braço.
 */
const ELBOW_POINT = `
{
  int joint = position.x > 0.0 ? 0 : 1;
  float beside = ( abs( position.x ) - ${glsl(ELBOW.x)} ) / 0.062;
  float sharp = jointFold[ joint ].z * exp( - beside * beside );
  if ( jointFold[ joint ].y > 0.01 ) {
    vec3 away = transformed - jointAt[ joint ];
    float past = dot( away, jointTip[ joint ] );
    transformed -= jointHinge[ joint ] * dot( away, jointHinge[ joint ] ) * 0.18 * sharp * smoothstep( -0.045, 0.030, past );
    transformed += jointTip[ joint ] * 0.005 * jointFold[ joint ].y * exp( - beside * beside ) * smoothstep( 0.0, 0.045, past );
  }
}
`;
export const ELBOW_BEND = ELBOW_ROUND + ELBOW_POINT;
export const WRIST_BEND = bend(WRIST_X - WRIST_HINGE, WRIST_X + WRIST_HINGE, 2);

/**
 * Altura do franzido (m) num ponto da manga em pose T: quatro dobras que saem do lado de
 * dentro do cotovelo e se abrem em leque até sumir no lado de fora, onde o pano estica.
 */
export const SLEEVE_FOLDS = `
uniform vec4 elbowCrook[ 2 ];
float sleeveFold( vec3 p ) {
  int arm = p.x > 0.0 ? 0 : 1;
  float s = abs( p.x ) - ${glsl(ELBOW.x)};
  float close = smoothstep( 0.17, 0.05, abs( s ) );
  float gather = jointFold[ arm ].y * close;
  if ( gather < 0.01 ) return 0.0;
  vec4 crook = elbowCrook[ arm ];
  vec2 around = normalize( p.yz - vec2( ${glsl(ELBOW.y)}, ${glsl(ELBOW.z)} ) );
  vec2 side = normalize( mix( crook.xy, crook.zw, smoothstep( -0.03, 0.03, s ) ) );
  float inner = dot( around, side );
  float turn = around.x * side.y - around.y * side.x;
  // Os dois braços franzem diferente.
  float own = arm == 0 ? 0.0 : 1.7;
  float height = 0.0;
  for ( int i = 0; i < 4; i ++ ) {
    float k = float( i );
    float at = -0.090 + 0.058 * k + ( k - 1.5 ) * 0.020 * ( 1.0 - inner ) + 0.009 * sin( turn * 2.7 + k * 2.1 + own );
    float d = ( s - at ) / ( 0.0135 + 0.003 * sin( k * 1.7 + own ) );
    float gain = 0.75 + 0.25 * sin( turn * 1.9 + k * 2.9 + own * 1.3 );
    height += gain * ( exp( - d * d ) - 0.42 * exp( - d * d * 0.22 ) );
  }
  return 0.0052 * gather * height * smoothstep( -0.65, 0.45, inner );
}
/** Quanto este ponto fica espremido dentro do cotovelo dobrado (0 a 1): ali não chega luz. */
float insideElbow( vec3 p ) {
  int arm = p.x > 0.0 ? 0 : 1;
  float s = ( abs( p.x ) - ${glsl(ELBOW.x)} ) / 0.070;
  float shut = jointFold[ arm ].z * exp( - s * s );
  if ( shut < 0.01 ) return 0.0;
  vec4 crook = elbowCrook[ arm ];
  vec2 around = normalize( p.yz - vec2( ${glsl(ELBOW.y)}, ${glsl(ELBOW.z)} ) );
  return shut * smoothstep( -0.35, 0.45, dot( around, normalize( mix( crook.xy, crook.zw, smoothstep( -0.03, 0.03, s ) ) ) ) );
}
`;

/** Inclina a superfície conforme o relevo `fold`; as medidas são em metros. */
export const SLEEVE_NORMAL = `
float fold = sleeveFold( vBind );
{
  vec3 sx = dFdx( - vViewPosition );
  vec3 sy = dFdy( - vViewPosition );
  vec3 r1 = cross( sy, normal );
  vec3 r2 = cross( normal, sx );
  float area = dot( sx, r1 ) * faceDirection;
  vec3 slope = sign( area ) * ( dFdx( fold ) * r1 + dFdy( fold ) * r2 );
  normal = normalize( abs( area ) * normal - slope );
}
`;

interface Arm {
  shoulder: Object3D;
  upper: Object3D;
  lower: Object3D;
  hand: Object3D;
  upperRest: Quaternion;
  lowerRest: Quaternion;
  handRest: Quaternion;
  /** Direção do antebraço na pose T. */
  straight: Vector3;
}

/** Lê os ossos do braço a cada quadro e atualiza as medidas das juntas. */
export class JointShape {
  readonly #uniforms: JointUniforms;
  readonly #mesh: Mesh;
  readonly #arms: Arm[] = [];

  /** Criado com o modelo ainda na pose T. */
  constructor(vrm: VRM, mesh: Mesh, uniforms: JointUniforms) {
    this.#uniforms = uniforms;
    this.#mesh = mesh;
    vrm.scene.updateMatrixWorld(true);
    const turned = (node: Object3D) => node.getWorldQuaternion(new Quaternion());
    for (const side of SIDES) {
      const node = (name: string) => vrm.humanoid.getRawBoneNode(`${side}${name}` as never);
      const [shoulder, lower, hand] = [node("UpperArm"), node("LowerArm"), node("Hand")];
      const upper = lower?.parent;
      if (!shoulder || !upper || !lower || !hand) continue;
      this.#arms.push({
        shoulder,
        upper,
        lower,
        hand,
        upperRest: turned(upper),
        lowerRest: turned(lower),
        handRest: turned(hand),
        straight: this.#at(hand).sub(this.#at(lower)).normalize(),
      });
    }
  }

  #at(node: Object3D): Vector3 {
    return this.#mesh.worldToLocal(node.getWorldPosition(new Vector3()));
  }

  /** Depois que os ossos da malha estão na pose do quadro. */
  update(): void {
    this.#arms.forEach((arm, i) => {
      const [elbow, wrist] = [this.#at(arm.lower), this.#at(arm.hand)];
      const upper = elbow.clone().sub(this.#at(arm.shoulder)).normalize();
      const fore = wrist.clone().sub(elbow).normalize();
      const angle = this.#joint(i, elbow, upper, fore);
      if (angle > 0.12) {
        // O lado de dentro do braço olha para a mão; o do antebraço, para o ombro.
        const a = inSection(fore, arm.upper, arm.upperRest);
        const b = inSection(upper.negate(), arm.lower, arm.lowerRest);
        this.#uniforms.elbowCrook.value[i]?.set(a.y, a.z, b.y, b.z);
      }
      const hand = arm.straight
        .clone()
        .applyQuaternion(
          arm.hand.getWorldQuaternion(new Quaternion()).multiply(arm.handRest.clone().invert()),
        );
      this.#joint(2 + i, wrist, fore, hand);
    });
  }

  /** Medidas de uma junta entre duas direções; devolve o ângulo da dobra (rad). */
  #joint(index: number, at: Vector3, before: Vector3, after: Vector3): number {
    const { jointAt, jointHinge, jointTip, jointFold } = this.#uniforms;
    const angle = before.angleTo(after);
    jointAt.value[index]?.copy(at);
    jointFold.value[index]?.set(
      Math.cos(angle),
      MathUtils.smoothstep(angle, FOLD_START, FOLD_FULL),
      MathUtils.smoothstep(angle, POINT_START, POINT_FULL),
      // De braço solto para o lado do corpo (0) a mais de 60 graus dele (1).
      MathUtils.smoothstep(before.y, -0.87, -0.42),
    );
    // Com o braço reto não há lado de fora: vale o do quadro anterior.
    if (angle > 0.05) {
      jointHinge.value[index]?.crossVectors(before, after).normalize();
      jointTip.value[index]?.subVectors(before, after).normalize();
    }
    return angle;
  }
}

/** Direção da pose trazida para a pose T do osso, só no plano da seção do braço. */
function inSection(direction: Vector3, bone: Object3D, rest: Quaternion): Vector3 {
  const back = rest.clone().multiply(bone.getWorldQuaternion(new Quaternion()).invert());
  return direction.clone().applyQuaternion(back).setX(0).normalize();
}
