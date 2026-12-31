import {
  BufferAttribute,
  BufferGeometry,
  DataArrayTexture,
  type DataTexture,
  FloatType,
  type IUniform,
  Matrix4,
  NearestFilter,
  Quaternion,
  RGBAFormat,
  Sphere,
  Vector3,
  Vector4,
  type WebGLRenderer,
} from "three";
import { type DrapeData, Folds, sleeveBone, weave } from "./drape";
import { type Hem, type LimbData, type LimbPose, type LimbSheet, numbers } from "./limbs";
import { PointSheet, type SheetReader } from "./sheet";

/** Folga entre a manga e a pele (m). */
const GAP = 0.0034;
/** Largura da imagem com os pontos do pano. */
const WIDE = 128;

const CLOTH_FRAGMENT = `
uniform sampler2D clothRest;
uniform sampler2D clothMean;
uniform sampler2D clothGuide;
uniform sampler2DArray clothShapes;
uniform vec4 foldsLeft[ FOLDS / 4 ];
uniform vec4 foldsRight[ FOLDS / 4 ];
uniform vec4 boneTurn[ 4 ];
uniform vec4 boneDual[ 4 ];
uniform mat4 chest;
uniform vec3 limbAt[ 6 ];
uniform mat3 limbAxes[ 4 ];
uniform sampler2D limbNow;
uniform sampler2D limbRows;
/** Raio da pele do braço num ponto da grade. */
float skin( int arm, int row, int column ) {
  vec3 p = texelFetch( limbNow, ivec2( column % COLUMNS, arm * ROWS + row ), 0 ).xyz - limbAt[ 3 * arm ];
  return length( ( p * limbAxes[ 2 * arm ] ).yz );
}
void main() {
  ivec2 cell = ivec2( gl_FragCoord.xy );
  float left = texelFetch( clothRest, cell, 0 ).w;
  vec4 p = texelFetch( clothMean, cell, 0 );
  for ( int k = 0; k < FOLDS; k ++ ) {
    int i = k / 4;
    int j = k - 4 * i;
    p += mix( foldsRight[ i ][ j ], foldsLeft[ i ][ j ], left ) * texelFetch( clothShapes, ivec3( cell, k ), 0 );
  }
  vec4 guide = texelFetch( clothGuide, cell, 0 );
  vec4 q = vec4( 0.0 );
  vec4 d = vec4( 0.0 );
  for ( int i = 0; i < 4; i ++ ) {
    q += guide[ i ] * boneTurn[ i ];
    d += guide[ i ] * boneDual[ i ];
  }
  float whole = 1.0 / max( length( q ), 1e-6 );
  q *= whole;
  d *= whole;
  vec3 at = p.xyz + 2.0 * cross( q.xyz, cross( q.xyz, p.xyz ) + q.w * p.xyz );
  at += 2.0 * ( q.w * d.xyz - d.w * q.xyz + cross( q.xyz, d.xyz ) );
  at = ( chest * vec4( at, 1.0 ) ).xyz;
  // A conta das dobras erra um ou dois milímetros: a manga nunca entra na pele do braço.
  for ( int arm = 0; arm < 2; arm ++ ) {
    float own = smoothstep( 0.45, 0.85, guide[ 2 + arm ] );
    vec3 v = ( at - limbAt[ 3 * arm ] ) * limbAxes[ 2 * arm ];
    if ( own <= 0.0 || v.x < 0.035 || v.x > 0.25 ) continue;
    float row = texelFetch( limbRows, ivec2( int( v.x / 0.272 * 127.0 ), 0 ), 0 ).x;
    float column = mod( atan( v.z, v.y ) / 6.2831853 + 1.0, 1.0 ) * float( COLUMNS );
    int r = int( row );
    int c = int( column );
    float radius = mix( mix( skin( arm, r, c ), skin( arm, r, c + 1 ), fract( column ) ),
      mix( skin( arm, r + 1, c ), skin( arm, r + 1, c + 1 ), fract( column ) ), fract( row ) );
    float from = max( length( v.yz ), 0.001 );
    float lack = radius + ${GAP.toFixed(4)} - from;
    if ( lack > 0.0 ) at += limbAxes[ 2 * arm ] * vec3( 0.0, v.yz * ( own * lack / from ) );
  }
  gl_FragColor = vec4( at, clamp( p.w, 0.0, 1.0 ) );
}`;

/** Cada ponto da malha lisa é a média de até oito pontos do pano. */
const CLOTH_PARS = `
uniform highp sampler2D clothNow;
uniform highp sampler2D clothBefore;
attribute vec4 nearA;
attribute vec4 nearB;
attribute vec4 shareA;
attribute vec4 shareB;
attribute vec4 alongA;
attribute vec4 alongB;
attribute vec4 asideA;
attribute vec4 asideB;
attribute float inset;
vec4 clothPoint( sampler2D sheet, float index ) {
  int i = int( index );
  return texelFetch( sheet, ivec2( i % ${WIDE}, i / ${WIDE} ), 0 );
}
void sheetPoint( out vec3 at, out vec3 facing, out float open ) {
  vec4 p = vec4( 0.0 );
  vec3 along = vec3( 0.0 );
  vec3 aside = vec3( 0.0 );
  for ( int i = 0; i < 4; i ++ ) {
    vec4 a = clothPoint( clothNow, nearA[ i ] );
    vec4 b = clothPoint( clothNow, nearB[ i ] );
    p += shareA[ i ] * a + shareB[ i ] * b;
    along += alongA[ i ] * a.xyz + alongB[ i ] * b.xyz;
    aside += asideA[ i ] * a.xyz + asideB[ i ] * b.xyz;
  }
  facing = cross( along, aside );
  // Onde o pano dobra em cima dele mesmo a direção pode dar zero.
  float size = length( facing );
  facing = size > 1e-9 ? facing / size : vec3( 0.0, 0.0, 1.0 );
  at = p.xyz - facing * inset;
  open = p.w;
  if ( inset > 0.0 ) facing = - facing;
}
vec3 sheetBefore() {
  vec3 p = vec3( 0.0 );
  for ( int i = 0; i < 4; i ++ ) {
    p += shareA[ i ] * clothPoint( clothBefore, nearA[ i ] ).xyz + shareB[ i ] * clothPoint( clothBefore, nearB[ i ] ).xyz;
  }
  return p;
}
`;

/** Boca da manga: onde ela acaba, contado do ombro no eixo do braço, e quanto dobra para dentro (m). */
const SLEEVE_END = 0.152;
const HEM = 0.014;
const THICK = 0.0019;

/** A camiseta pronta para desenhar: malha lisa e a bainha virada para dentro da manga. */
export function clothGeometry(data: DrapeData, fine: boolean): BufferGeometry {
  const { points, rest, arm } = data;
  const cloth = weave(data.faces, points, fine);
  const size = cloth.count;
  // O lugar de cada ponto liso no molde aberto: é nele que ficam as costuras e o fio do tecido.
  const flat = new Float32Array(3 * size);
  for (let i = 0; i < size; i++) {
    for (let j = 8 * i; j < 8 * i + 8; j++) {
      const [at, w] = [4 * (cloth.near[j] as number), cloth.share[j] as number];
      for (let c = 0; c < 3; c++) {
        flat[3 * i + c] = (flat[3 * i + c] as number) + w * (rest[at + c] as number);
      }
    }
  }
  const [sx = 0, sy = 0, sz = 0] = arm.shoulder;
  const [ax = 0, ay = 0, az = 0] = arm.along;
  /** Quanto falta para a boca da manga; infinito fora dela. */
  const toEnd = (i: number) => {
    const x = Math.abs(flat[3 * i] as number);
    if (x < 0.2) return Number.POSITIVE_INFINITY;
    const [y, z] = [flat[3 * i + 1] as number, flat[3 * i + 2] as number];
    return SLEEVE_END - ((x - sx) * ax + (y - sy) * ay + (z - sz) * az);
  };
  const { faces } = cloth;
  const inner = new Map<number, number>();
  const copy = (i: number) => {
    const known = inner.get(i);
    if (known !== undefined) return known;
    inner.set(i, size + inner.size);
    return size + inner.size - 1;
  };
  const extra: number[] = [];
  const open = new Map<number, [number, number]>();
  const key = (a: number, b: number) => (a < b ? a * size + b : b * size + a);
  for (let t = 0; t < faces.length; t += 3) {
    const [a, b, c] = [faces[t] as number, faces[t + 1] as number, faces[t + 2] as number];
    const far = Math.max(toEnd(a), toEnd(b), toEnd(c));
    if (far > 2 * HEM) continue;
    if (far < HEM) extra.push(copy(c), copy(b), copy(a));
    for (const [p, q] of [
      [a, b],
      [b, c],
      [c, a],
    ] as Array<[number, number]>) {
      if (!open.delete(key(p, q))) open.set(key(p, q), [p, q]);
    }
  }
  // Na beirada, uma tira liga o lado de fora ao de dentro.
  for (const [p, q] of open.values()) {
    if (Math.max(Math.abs(toEnd(p)), Math.abs(toEnd(q))) > 0.004) continue;
    extra.push(q, p, copy(p), q, copy(p), copy(q));
  }
  const all = [...Array(size).keys(), ...inner.keys()];
  const half = (from: ArrayLike<number>, start: number, type: "whole" | "part") => {
    const out =
      type === "whole" ? new Uint16Array(4 * all.length) : new Float32Array(4 * all.length);
    all.forEach((i, n) => {
      for (let c = 0; c < 4; c++) out[4 * n + c] = from[8 * i + start + c] as number;
    });
    return new BufferAttribute(out, 4);
  };
  const geometry = new BufferGeometry();
  geometry.setAttribute("nearA", half(cloth.near, 0, "whole"));
  geometry.setAttribute("nearB", half(cloth.near, 4, "whole"));
  geometry.setAttribute("shareA", half(cloth.share, 0, "part"));
  geometry.setAttribute("shareB", half(cloth.share, 4, "part"));
  geometry.setAttribute("alongA", half(cloth.along, 0, "part"));
  geometry.setAttribute("alongB", half(cloth.along, 4, "part"));
  geometry.setAttribute("asideA", half(cloth.aside, 0, "part"));
  geometry.setAttribute("asideB", half(cloth.aside, 4, "part"));
  const inset = Float32Array.from(all, (_, n) => (n < size ? 0 : THICK));
  geometry.setAttribute("inset", new BufferAttribute(inset, 1));
  // A posição é o lugar no molde: o material usa, e a de verdade vem da imagem dos pontos.
  const position = new Float32Array(3 * all.length);
  all.forEach((i, n) => {
    position.set(flat.subarray(3 * i, 3 * i + 3), 3 * n);
  });
  geometry.setAttribute("position", new BufferAttribute(position, 3));
  const index = new Uint32Array(faces.length + extra.length);
  index.set(faces);
  index.set(extra, faces.length);
  geometry.setIndex(new BufferAttribute(index, 1));
  geometry.boundingSphere = new Sphere(new Vector3(0, 1.3, 0), 2);
  return geometry;
}

/** Em que linha da pele do braço (com fração) está cada distância do ombro, de 0 até o cotovelo. */
function rowsAlong({ lines, rows, upper }: LimbData): Float32Array {
  const out = new Float32Array(4 * 128);
  let row = 0;
  for (let i = 0; i < 128; i++) {
    const s = (i / 127) * upper;
    const at = (k: number) => lines[4 * k] as number;
    while (row < rows - 2 && (lines[4 * (row + 1) + 3] as number) > 0.5 && at(row + 1) < s) row++;
    const part = (s - at(row)) / Math.max(at(row + 1) - at(row), 1e-6);
    out[4 * i] = row + Math.min(0.999, Math.max(0, part));
  }
  return out;
}

/** Calcula na placa os pontos da camiseta. */
export class ClothSheet {
  readonly data: DrapeData;
  readonly reader: SheetReader;
  readonly sheet: PointSheet;
  readonly #folds: [Folds, Folds];
  readonly #textures: DataTexture[];
  readonly #shapes: DataArrayTexture;
  readonly #uniforms: {
    foldsLeft: IUniform<Float32Array>;
    foldsRight: IUniform<Float32Array>;
    boneTurn: IUniform<Vector4[]>;
    boneDual: IUniform<Vector4[]>;
    chest: IUniform<Matrix4>;
  };

  constructor(data: DrapeData, limbs: LimbSheet) {
    this.data = data;
    const { points, folds } = data;
    if (folds % 4) throw new Error("As dobras da camiseta vêm de quatro em quatro");
    const tall = Math.ceil(points / WIDE);
    const page = (from: Float32Array) => {
      const full = new Float32Array(4 * WIDE * tall);
      full.set(from);
      return numbers(full, WIDE, tall);
    };
    const [rest, mean, guide] = [page(data.rest), page(data.mean), page(data.guide)];
    this.#textures = [rest, mean, guide];
    const pages = new Float32Array(4 * WIDE * tall * folds);
    for (let k = 0; k < folds; k++) {
      pages.set(data.shapes.subarray(4 * points * k, 4 * points * (k + 1)), 4 * WIDE * tall * k);
    }
    const shapes = new DataArrayTexture(pages, WIDE, tall, folds);
    shapes.format = RGBAFormat;
    shapes.type = FloatType;
    shapes.minFilter = NearestFilter;
    shapes.magFilter = NearestFilter;
    shapes.needsUpdate = true;
    this.#shapes = shapes;
    this.#folds = [new Folds(data), new Folds(data)];
    this.#uniforms = {
      foldsLeft: { value: this.#folds[0].now.subarray(0, folds) },
      foldsRight: { value: this.#folds[1].now.subarray(0, folds) },
      boneTurn: { value: Array.from({ length: 4 }, () => new Vector4(0, 0, 0, 1)) },
      boneDual: { value: Array.from({ length: 4 }, () => new Vector4(0, 0, 0, 0)) },
      chest: { value: new Matrix4() },
    };
    const { rows, columns } = limbs.data;
    const defines = `#define FOLDS ${folds}\n#define ROWS ${rows}\n#define COLUMNS ${columns}\n`;
    const across = numbers(rowsAlong(limbs.data), 128, 1);
    this.#textures.push(across);
    this.sheet = new PointSheet(WIDE, tall, defines + CLOTH_FRAGMENT, {
      ...this.#uniforms,
      ...limbs.skin,
      limbRows: { value: across },
      clothRest: { value: rest },
      clothMean: { value: mean },
      clothGuide: { value: guide },
      clothShapes: { value: shapes },
    });
    this.reader = {
      name: "camiseta",
      uniforms: { clothNow: this.sheet.now, clothBefore: this.sheet.before },
      pars: CLOTH_PARS,
    };
  }

  /**
   * Acerta as dobras e os ossos do pano. `chest` e `waist` levam da pose T para o mundo.
   * Devolve onde a boca de cada manga ficou.
   */
  pose(
    poses: readonly [LimbPose, LimbPose],
    chest: Matrix4,
    waist: Matrix4,
    dt: number,
  ): [Hem, Hem] {
    this.#uniforms.chest.value.copy(chest);
    const [turn, shift] = [new Quaternion(), new Vector3()];
    chest.clone().invert().multiply(waist).decompose(shift, turn, new Vector3());
    if (turn.w < 0) turn.set(-turn.x, -turn.y, -turn.z, -turn.w);
    this.#bone(1, turn, shift);
    const { arm, folds } = this.data;
    return poses.map((pose, i) => {
      const sign = i === 0 ? 1 : -1;
      const own = (v: Vector3) => new Vector3(v.x * sign, v.y, v.z);
      const along = own(pose.elbow.clone().sub(pose.shoulder)).normalize();
      const now = this.#folds[i as 0 | 1].step(along, dt);
      const bone = sleeveBone(arm, own(pose.shoulder), along);
      const { x, y, z, w } = bone.turn;
      // O lado direito é o esquerdo num espelho.
      if (sign < 0) this.#bone(3, new Quaternion(x, -y, -z, w), own(bone.shift));
      else this.#bone(2, bone.turn, bone.shift);
      const [middle = 0, a = 0, b = 0, c = 0, d = 0] = now.subarray(folds);
      const across = (v: number[]) => new Vector3().fromArray(v).applyQuaternion(bone.turn);
      return { middle, waves: [a, b, c, d], out: across(arm.out), front: across(arm.front) };
    }) as [Hem, Hem];
  }

  /** Calcula os pontos, depois que a pele do braço deste quadro já está pronta. */
  draw(renderer: WebGLRenderer): void {
    this.sheet.draw(renderer);
  }

  #bone(index: number, turn: Quaternion, shift: Vector3): void {
    this.#uniforms.boneTurn.value[index]?.set(turn.x, turn.y, turn.z, turn.w);
    const dual = new Quaternion(shift.x, shift.y, shift.z, 0).multiply(turn);
    this.#uniforms.boneDual.value[index]?.set(dual.x, dual.y, dual.z, dual.w).multiplyScalar(0.5);
  }

  dispose(): void {
    this.sheet.dispose();
    for (const texture of this.#textures) texture.dispose();
    this.#shapes.dispose();
  }
}
