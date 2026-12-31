import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  FloatType,
  type IUniform,
  MathUtils,
  Matrix3,
  type Matrix4,
  NearestFilter,
  RGBAFormat,
  Sphere,
  Vector3,
  Vector4,
  type WebGLRenderer,
} from "three";
import { PointSheet, type SheetReader } from "./sheet";

/**
 * Braço de gente: a pele dos dois braços, da manga ao punho.
 *
 * Dobrar uma malha misturando dois ossos dá um tubo: some a ponta do cotovelo e o punho torce
 * feito pano. Aqui a pele foi desenhada pela anatomia (`tools/pessoa/anatomia.py`), com as
 * medidas de homens adultos, em 16 dobras do cotovelo. A cada quadro o programa junta as duas
 * dobras vizinhas, gira o antebraço conforme a palma e dobra o punho.
 */
export interface LimbData {
  /** Pontos ao longo do braço, em volta dele e dobras do cotovelo guardadas. */
  rows: number;
  columns: number;
  keys: number;
  /** Graus entre uma dobra guardada e a seguinte. */
  step: number;
  /** Comprimento do braço e do antebraço (m). */
  upper: number;
  fore: number;
  /** `dobra * linha * coluna * 4`: posição nos eixos do próprio osso (m) e luz (0 a 1). */
  shapes: Float32Array;
  /** Por linha: distância no osso (m), parte do giro da palma, parte da dobra do punho, 1 no braço. */
  lines: Float32Array;
}

/** Um braço no espaço do peito, na pose do quadro. */
export interface LimbPose {
  shoulder: Vector3;
  elbow: Vector3;
  wrist: Vector3;
  /** Giro da mão desde a pose T. */
  hand: Matrix3;
}

/** Braço esquerdo (1) ou direito (-1): o direito é o esquerdo num espelho. */
export type LimbSign = 1 | -1;

/** Medidas de um braço neste quadro, no espaço do peito. */
export interface LimbBend {
  /** Dobra do cotovelo (rad). */
  flexion: number;
  /** Giro da palma (rad): 0 virada para a frente do braço, pi virada para trás. */
  palm: number;
  /** Eixos do braço e do antebraço: ao longo do osso, para fora e para o lado que dobra. */
  upper: Matrix3;
  fore: Matrix3;
  /** Eixo e ângulo (rad) da dobra do punho. */
  axis: Vector3;
  wrist: number;
}

const mirrored = (v: Vector3, sign: LimbSign) => new Vector3(v.x * sign, v.y, v.z);

/** Eixos de um osso: `along` e a dobradiça do cotovelo dizem os outros dois. */
function boneAxes(along: Vector3, hinge: Vector3): [Vector3, Vector3, Vector3] {
  const out = hinge.clone().addScaledVector(along, -hinge.dot(along)).normalize().negate();
  return [along, out, new Vector3().crossVectors(along, out)];
}

/** Quanto a dobradiça de antes pesa: só decide com o braço quase reto, que não tem uma. */
const HINGE_MEMORY = 0.05;
/** A palma não passa deste ponto para fora; dali para trás, ela deu a volta pelo outro lado. */
const PALM_OUT = -85 * MathUtils.DEG2RAD;

/** Lê a pose de um braço. Guarda a dobradiça de um quadro para o outro. */
export class Limb {
  readonly sign: LimbSign;
  /** Dobradiça do cotovelo no espelho do braço esquerdo. */
  readonly #hinge = new Vector3(0, -1, 0);

  constructor(sign: LimbSign) {
    this.sign = sign;
  }

  bend(pose: LimbPose): LimbBend {
    const { sign } = this;
    const [s, e, w] = [pose.shoulder, pose.elbow, pose.wrist].map((v) => mirrored(v, sign)) as [
      Vector3,
      Vector3,
      Vector3,
    ];
    const u = e.clone().sub(s).normalize();
    const f = w.clone().sub(e).normalize();
    const hinge = new Vector3().crossVectors(u, f).addScaledVector(this.#hinge, HINGE_MEMORY);
    if (hinge.lengthSq() > 1e-8) this.#hinge.copy(hinge.normalize());
    const upper = boneAxes(u, this.#hinge);
    const fore = boneAxes(f, this.#hinge);
    // A mão no espelho: para onde apontam os dedos e o dorso da pose T.
    const column = (i: number) => new Vector3().setFromMatrix3Column(pose.hand, i);
    const fingers = mirrored(column(0), sign).multiplyScalar(sign);
    const front = mirrored(column(2), sign);
    // Primeiro se desfaz a dobra do punho; o que sobra é o giro da palma.
    const axis = new Vector3().crossVectors(f, fingers);
    const wrist = Math.atan2(axis.length(), f.dot(fingers));
    if (axis.lengthSq() > 1e-12) axis.normalize();
    else axis.copy(fore[1]);
    front.applyAxisAngle(axis, -wrist);
    let palm = Math.atan2(front.dot(fore[2]), front.dot(fore[1]));
    if (palm < PALM_OUT) palm += 2 * Math.PI;
    const back = ([x, y, z]: [Vector3, Vector3, Vector3]) => {
      const [a, b, c] = [mirrored(x, sign), mirrored(y, sign), mirrored(z, sign)];
      return new Matrix3().set(a.x, b.x, c.x, a.y, b.y, c.y, a.z, b.z, c.z);
    };
    return {
      flexion: Math.acos(MathUtils.clamp(u.dot(f), -1, 1)),
      palm,
      upper: back(upper),
      fore: back(fore),
      // No espelho o giro anda ao contrário.
      axis: mirrored(axis, sign),
      wrist: wrist * sign,
    };
  }
}

/**
 * Debaixo da manga a pele encolhe para nunca furar o pano: uns milímetros junto da boca, onde ainda se
 * vê o braço entrando, e até quase o osso lá dentro. Com o braço cruzado no peito o ombro avança, a
 * manga fica justa e aparecia pele no meio do pano preto (m; `left` é a parte da grossura que sobra).
 */
const TUCK = 0.004;
const DEEP = { from: 0.035, to: 0.09, left: 0.05 };

/**
 * Onde a boca da manga fica no braço (m desde o ombro), em volta dele: a distância média e duas
 * ondas (cosseno e seno de uma volta e de meia volta), contadas de uma direção `from` da seção.
 */
export interface Hem {
  middle: number;
  waves: [number, number, number, number];
  /** Direções da seção, no espelho do lado esquerdo, de onde se conta o ângulo. */
  out: Vector3;
  front: Vector3;
}

const LIMB_FRAGMENT = `
uniform sampler2D keys;
uniform sampler2D lines;
uniform vec3 limbAt[ 6 ];
uniform mat3 limbAxes[ 4 ];
uniform vec4 limbBend[ 2 ];
uniform vec3 limbAxis[ 2 ];
uniform vec4 hemWaves[ 2 ];
vec3 turned( vec3 v, vec3 axis, float angle ) {
  float c = cos( angle );
  return v * c + cross( axis, v ) * sin( angle ) + axis * dot( axis, v ) * ( 1.0 - c );
}
void main() {
  ivec2 cell = ivec2( gl_FragCoord.xy );
  int arm = cell.y / ROWS;
  int row = cell.y - arm * ROWS;
  vec4 line = texelFetch( lines, ivec2( row, 0 ), 0 );
  vec4 bend = limbBend[ arm ];
  float key = clamp( bend.x, 0.0, float( KEYS ) - 1.001 );
  int at = int( key ) * ROWS + row;
  vec4 p = mix( texelFetch( keys, ivec2( cell.x, at ), 0 ), texelFetch( keys, ivec2( cell.x, at + ROWS ), 0 ), fract( key ) );
  vec3 point;
  float open = p.w;
  if ( line.w > 0.5 ) {
    float angle = 6.2831853 * float( cell.x ) / float( COLUMNS );
    vec4 waves = vec4( cos( angle ), sin( angle ), cos( 2.0 * angle ), sin( 2.0 * angle ) );
    // Quanto este ponto está para dentro da manga.
    float hidden = bend.w + dot( hemWaves[ arm ], waves ) - line.x;
    float slim = 1.0 - ${TUCK.toFixed(4)} * smoothstep( 0.006, 0.035, hidden ) / max( length( p.yz ), 0.01 );
    slim *= mix( 1.0, ${DEEP.left.toFixed(2)}, smoothstep( ${DEEP.from.toFixed(3)}, ${DEEP.to.toFixed(3)}, hidden ) );
    open *= mix( 1.0, 0.35, smoothstep( 0.0, 0.020, hidden ) ) * mix( 1.0, 0.86, smoothstep( - 0.022, 0.0, hidden ) );
    point = limbAt[ 3 * arm ] + limbAxes[ 2 * arm ] * vec3( line.x + p.x, p.yz * slim );
  } else {
    float turn = line.y * bend.y;
    float c = cos( turn );
    float s = sin( turn );
    point = limbAt[ 3 * arm + 1 ] + limbAxes[ 2 * arm + 1 ] * vec3( line.x + p.x, p.y * c - p.z * s, p.y * s + p.z * c );
    if ( line.z > 0.0 ) point = limbAt[ 3 * arm + 2 ] + turned( point - limbAt[ 3 * arm + 2 ], limbAxis[ arm ], bend.z * line.z );
  }
  gl_FragColor = vec4( point, open );
}`;

/** Leitura dos pontos do braço: a direção da superfície sai dos vizinhos na grade. */
const limbPars = (rows: number, columns: number) => `
uniform highp sampler2D limbNow;
uniform highp sampler2D limbBefore;
varying float vArm;
vec4 limbPoint( int column, int row ) { return texelFetch( limbNow, ivec2( column, row ), 0 ); }
void sheetPoint( out vec3 at, out vec3 facing, out float open ) {
  int column = int( position.x );
  int row = int( position.y );
  int first = int( position.z ) * ${rows};
  vArm = position.z;
  if ( column == ${columns} ) column = 0;
  vec4 p = limbPoint( column, first + row );
  vec3 along = limbPoint( column, first + min( row + 1, ${rows - 1} ) ).xyz - limbPoint( column, first + max( row - 1, 0 ) ).xyz;
  vec3 around = limbPoint( column == ${columns - 1} ? 0 : column + 1, first + row ).xyz
    - limbPoint( column == 0 ? ${columns - 1} : column - 1, first + row ).xyz;
  at = p.xyz;
  open = p.w;
  // O braço direito é o esquerdo num espelho: a volta anda ao contrário.
  facing = normalize( cross( around, along ) ) * ( position.z > 0.5 ? - 1.0 : 1.0 );
}
vec3 sheetBefore() {
  int column = int( position.x );
  return texelFetch( limbBefore, ivec2( column == ${columns} ? 0 : column, int( position.y ) + int( position.z ) * ${rows} ), 0 ).xyz;
}
`;

/** Imagem de números inteiros ou quebrados, lida ponto a ponto. */
export function numbers(data: Float32Array, width: number, height: number): DataTexture {
  const texture = new DataTexture(data as never, width, height, RGBAFormat, FloatType);
  texture.minFilter = NearestFilter;
  texture.magFilter = NearestFilter;
  texture.needsUpdate = true;
  return texture;
}

/** A grade dos dois braços: coluna, linha e braço no lugar da posição. */
export function limbGrid(data: LimbData): BufferGeometry {
  const { rows, columns, lines, upper } = data;
  const wide = columns + 1;
  const size = rows * wide;
  const cells = new Float32Array(2 * size * 3);
  const uv = new Float32Array(2 * size * 2);
  const along = (row: number) =>
    (lines[4 * row] ?? 0) + ((lines[4 * row + 3] ?? 0) > 0.5 ? 0 : upper);
  const [first, last] = [along(0), along(rows - 1)];
  const faces = new Uint32Array(2 * (rows - 1) * columns * 6);
  let n = 0;
  for (let arm = 0; arm < 2; arm++) {
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < wide; column++) {
        const i = arm * size + row * wide + column;
        cells.set([column, row, arm], 3 * i);
        uv.set([column / columns, (along(row) - first) / (last - first)], 2 * i);
        if (row === rows - 1 || column === columns) continue;
        const [a, b, c, d] = [i, i + 1, i + wide, i + wide + 1];
        faces.set(arm ? [a, c, d, a, d, b] : [a, d, c, a, b, d], n);
        n += 6;
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(cells, 3));
  geometry.setAttribute("uv", new BufferAttribute(uv, 2));
  geometry.setIndex(new BufferAttribute(faces, 1));
  geometry.boundingSphere = new Sphere(new Vector3(0, 1.3, 0), 2);
  return geometry;
}

/** As ondas da boca da manga contadas dos eixos do braço, que gira por dentro dela. */
export function turnedWaves(hem: Hem, bend: LimbBend, sign: LimbSign): Hem["waves"] {
  const out = mirrored(new Vector3().setFromMatrix3Column(bend.upper, 1), sign);
  const turn = Math.atan2(out.dot(hem.front), out.dot(hem.out));
  const [a, b, c, d] = hem.waves;
  const [c1, s1, c2, s2] = [turn, 2 * turn].flatMap((t) => [Math.cos(t), Math.sin(t)]) as [
    number,
    number,
    number,
    number,
  ];
  return [a * c1 + b * s1, b * c1 - a * s1, c * c2 + d * s2, d * c2 - c * s2];
}

/** Calcula na placa a pele dos dois braços. */
export class LimbSheet {
  readonly data: LimbData;
  readonly reader: SheetReader;
  readonly sheet: PointSheet;
  readonly #limbs = [new Limb(1), new Limb(-1)] as const;
  readonly #uniforms: {
    keys: IUniform<DataTexture>;
    lines: IUniform<DataTexture>;
    limbAt: IUniform<Vector3[]>;
    limbAxes: IUniform<Matrix3[]>;
    limbBend: IUniform<Vector4[]>;
    limbAxis: IUniform<Vector3[]>;
    hemWaves: IUniform<Vector4[]>;
  };

  constructor(data: LimbData) {
    this.data = data;
    const { rows, columns, keys } = data;
    this.#uniforms = {
      keys: { value: numbers(data.shapes, columns, rows * keys) },
      lines: { value: numbers(data.lines, rows, 1) },
      limbAt: { value: Array.from({ length: 6 }, () => new Vector3()) },
      limbAxes: { value: Array.from({ length: 4 }, () => new Matrix3()) },
      limbBend: { value: [new Vector4(), new Vector4()] },
      limbAxis: { value: [new Vector3(0, 1, 0), new Vector3(0, 1, 0)] },
      hemWaves: { value: [new Vector4(), new Vector4()] },
    };
    this.sheet = new PointSheet(
      columns,
      2 * rows,
      `#define ROWS ${rows}\n#define COLUMNS ${columns}\n#define KEYS ${keys}\n${LIMB_FRAGMENT}`,
      this.#uniforms,
    );
    this.reader = {
      name: "braco",
      uniforms: { limbNow: this.sheet.now, limbBefore: this.sheet.before },
      pars: limbPars(rows, columns),
    };
  }

  /** O que a manga precisa saber para não entrar no braço. */
  get skin(): Record<string, IUniform> {
    const { limbAt, limbAxes } = this.#uniforms;
    return { limbAt, limbAxes, limbNow: this.sheet.now };
  }

  /** `chest` leva do espaço do peito em pose T para o mundo. */
  update(
    renderer: WebGLRenderer,
    poses: readonly [LimbPose, LimbPose],
    hems: readonly [Hem, Hem],
    chest: Matrix4,
  ): void {
    const { limbAt, limbAxes, limbBend, limbAxis, hemWaves } = this.#uniforms;
    const turn = new Matrix3().setFromMatrix4(chest);
    this.#limbs.forEach((limb, i) => {
      const pose = poses[i as 0 | 1];
      const bend = limb.bend(pose);
      [pose.shoulder, pose.elbow, pose.wrist].forEach((v, k) => {
        limbAt.value[3 * i + k]?.copy(v).applyMatrix4(chest);
      });
      limbAxes.value[2 * i]?.multiplyMatrices(turn, bend.upper);
      limbAxes.value[2 * i + 1]?.multiplyMatrices(turn, bend.fore);
      limbBend.value[i]?.set(
        (bend.flexion * MathUtils.RAD2DEG) / this.data.step,
        bend.palm,
        bend.wrist,
        hems[i as 0 | 1].middle,
      );
      hemWaves.value[i]?.set(...turnedWaves(hems[i as 0 | 1], bend, limb.sign));
      limbAxis.value[i]?.copy(bend.axis).applyMatrix3(turn);
    });
    this.sheet.draw(renderer);
  }

  dispose(): void {
    this.sheet.dispose();
    this.#uniforms.keys.value.dispose();
    this.#uniforms.lines.value.dispose();
  }
}
