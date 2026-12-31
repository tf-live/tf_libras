import { Quaternion, Vector3 } from "three";

/**
 * Camiseta de pano: onde cada ponto do tecido fica em cada pose.
 *
 * Simular tecido ao vivo é pesado e pode tremer no ar. Aqui o pano foi simulado antes, com os
 * braços em centenas de direções tiradas dos próprios sinais (`tools/pessoa/pano`), e o arquivo
 * do modelo guarda o resumo: um caimento médio, preso a poucos ossos com pesos macios, e as
 * dobras principais, com o quanto cada uma aparece em cada direção do braço.
 */
export interface DrapeData {
  /** Pontos do pano e dobras guardadas. */
  points: number;
  folds: number;
  faces: ArrayLike<number>;
  /** Por ponto: lugar no molde (x, y, z) e quanto ele é do lado esquerdo (0 a 1). */
  rest: Float32Array;
  /** Por ponto: caimento médio na pose do molde (x, y, z) e a luz que chega ali (0 a 1). */
  mean: Float32Array;
  /** Por ponto: quanto ele segue o peito, a cintura, o braço esquerdo e o direito. */
  guide: Float32Array;
  /** `dobra * ponto * 4`: deslocamento (x, y, z) e mudança da luz. */
  shapes: Float32Array;
  /** Ombro e direção do braço esquerdo no molde, e a direção de onde se conta o giro dele. */
  arm: {
    shoulder: number[];
    along: number[];
    middle: number[];
    /** Direções da seção do braço: para fora e para a frente. */
    out: number[];
    front: number[];
  };
  /** Direções em que o pano foi simulado (`direção * 3`) e o peso de cada dobra nelas. */
  poses: Float32Array;
  gains: Float32Array;
  /** Boca da manga em cada direção (`direção * 5`) e em média: distância e duas ondas. */
  hems: Float32Array;
  hem: number[];
  /** Alcance de cada direção simulada. */
  reach: number;
}

/** Fora das direções simuladas, até onde seguir o braço (rad). */
const BEYOND = 0.12;
/** Números que dizem onde a boca da manga está. */
const HEM_PARTS = 5;
/** O pano tem peso: as dobras chegam um pouco depois do braço e passam um tico do ponto. */
const RATE = 42;
const DAMPING = 0.8;

const vector = (list: number[]) => new Vector3(...(list as [number, number, number]));

/** As dobras de um lado da camiseta, conforme a direção do braço. */
export class Folds {
  /** Quanto cada dobra aparece agora; as cinco últimas são a boca da manga. */
  readonly now: Float32Array;
  readonly #data: DrapeData;
  readonly #speed: Float32Array;
  readonly #wanted: Float32Array;
  #started = false;

  constructor(data: DrapeData) {
    this.#data = data;
    this.now = new Float32Array(data.folds + HEM_PARTS);
    this.#speed = new Float32Array(data.folds + HEM_PARTS);
    this.#wanted = new Float32Array(data.folds + HEM_PARTS);
  }

  /** `along` é a direção do braço, no espelho do lado esquerdo. `dt` zero põe tudo no lugar. */
  step(along: Vector3, dt: number): Float32Array {
    this.#want(along);
    const { now } = this;
    const [speed, wanted] = [this.#speed, this.#wanted];
    if (!this.#started || dt <= 0) {
      this.#started = true;
      now.set(wanted);
      speed.fill(0);
      return now;
    }
    const steps = Math.max(1, Math.ceil(dt / 0.009));
    const h = dt / steps;
    for (let s = 0; s < steps; s++) {
      for (let k = 0; k < now.length; k++) {
        const v = speed[k] as number;
        const pull = RATE * RATE * ((wanted[k] as number) - (now[k] as number));
        speed[k] = v + h * (pull - 2 * DAMPING * RATE * v);
        now[k] = (now[k] as number) + h * (speed[k] as number);
      }
    }
    return now;
  }

  #want(along: Vector3): void {
    const { poses, gains, reach, folds, hems, hem } = this.#data;
    const at = along.clone().normalize();
    // Longe de tudo que foi simulado a conta não vale: fica na borda.
    let nearest = 0;
    let most = -2;
    for (let i = 0; i < poses.length; i += 3) {
      const near =
        at.x * (poses[i] as number) +
        at.y * (poses[i + 1] as number) +
        at.z * (poses[i + 2] as number);
      if (near > most) [nearest, most] = [i, near];
    }
    const away = Math.acos(Math.min(1, most));
    if (away > BEYOND) {
      const known = new Vector3().fromArray(poses, nearest);
      at.copy(
        known.applyQuaternion(
          new Quaternion().slerp(new Quaternion().setFromUnitVectors(known, at), BEYOND / away),
        ),
      );
    }
    const wanted = this.#wanted.fill(0);
    wanted.set(hem, folds);
    const sharp = -0.5 / (reach * reach);
    for (let i = 0, j = 0; j < poses.length; i++, j += 3) {
      const x = at.x - (poses[j] as number);
      const y = at.y - (poses[j + 1] as number);
      const z = at.z - (poses[j + 2] as number);
      const near = Math.exp(sharp * (x * x + y * y + z * z));
      for (let k = 0; k < folds; k++) {
        wanted[k] = (wanted[k] as number) + near * (gains[i * folds + k] as number);
      }
      for (let k = 0; k < HEM_PARTS; k++) {
        wanted[folds + k] =
          (wanted[folds + k] as number) + near * (hems[i * HEM_PARTS + k] as number);
      }
    }
  }
}

/**
 * Giro e deslocamento do osso que leva a manga, do molde para a pose. O braço gira pelo caminho
 * mais curto a partir de uma direção do meio: assim a manga nunca dá meia volta.
 */
export function sleeveBone(
  arm: DrapeData["arm"],
  shoulder: Vector3,
  along: Vector3,
): { turn: Quaternion; shift: Vector3 } {
  const middle = vector(arm.middle);
  const turn = new Quaternion()
    .setFromUnitVectors(middle, along.clone().normalize())
    .multiply(new Quaternion().setFromUnitVectors(vector(arm.along), middle));
  if (turn.w < 0) turn.set(-turn.x, -turn.y, -turn.z, -turn.w);
  return { turn, shift: shoulder.clone().sub(vector(arm.shoulder).applyQuaternion(turn)) };
}

/** Malha lisa em cima da malha do pano: de onde sai cada ponto e a direção da superfície nele. */
export interface Weave {
  count: number;
  faces: Uint32Array;
  /** Oito pontos do pano por ponto da malha lisa. */
  near: Uint16Array;
  /** Quanto cada um pesa na posição e nas duas direções da superfície. */
  share: Float32Array;
  along: Float32Array;
  aside: Float32Array;
}

/**
 * Uma volta de subdivisão de Loop: o contorno sai redondo com um quarto dos pontos para
 * calcular. Sem `fine`, a malha fica como é, só com as direções da superfície.
 */
export function weave(faces: ArrayLike<number>, count: number, fine: boolean): Weave {
  const next: Array<Map<number, number>> = Array.from({ length: count }, () => new Map());
  const edges = new Map<
    number,
    { a: number; b: number; left: number; right: number; id: number }
  >();
  const key = (a: number, b: number) => (a < b ? a * count + b : b * count + a);
  for (let t = 0; t < faces.length; t += 3) {
    const f = [faces[t] ?? 0, faces[t + 1] ?? 0, faces[t + 2] ?? 0];
    for (let k = 0; k < 3; k++) {
      const [a, b, c] = [f[k] ?? 0, f[(k + 1) % 3] ?? 0, f[(k + 2) % 3] ?? 0];
      next[a]?.set(b, c);
      const known = edges.get(key(a, b));
      if (known) known.right = c;
      else edges.set(key(a, b), { a, b, left: c, right: -1, id: edges.size });
    }
  }
  const total = count + (fine ? edges.size : 0);
  const near = new Uint16Array(8 * total);
  const share = new Float32Array(8 * total);
  const along = new Float32Array(8 * total);
  const aside = new Float32Array(8 * total);
  const put = (i: number, list: Array<[number, number, number, number]>) => {
    // Em ponto com mais de sete vizinhos, sobram os oito primeiros. As direções são diferenças
    // entre pontos: o que se perdeu de peso volta para o primeiro, senão a soma não dá zero e a
    // superfície vira para qualquer lado.
    const kept = list.slice(0, 8);
    const total = (k: 1 | 2 | 3) => kept.reduce((s, entry) => s + entry[k], 0);
    const [sum, a0, b0] = [total(1) || 1, total(2), total(3)];
    kept.forEach(([v, w, a, b], j) => {
      near[8 * i + j] = v;
      share[8 * i + j] = w / sum;
      along[8 * i + j] = a - (j === 0 ? a0 : 0);
      aside[8 * i + j] = b - (j === 0 ? b0 : 0);
    });
  };
  for (let v = 0; v < count; v++) {
    const steps = next[v] as Map<number, number>;
    const heads = new Set(steps.values());
    // Na beirada, a volta começa em quem ninguém aponta.
    const first = [...steps.keys()].find((a) => !heads.has(a));
    const ring: number[] = [];
    let at: number | undefined = first ?? steps.keys().next().value;
    while (at !== undefined && ring.length < 24 && !ring.includes(at)) {
      ring.push(at);
      at = steps.get(at);
    }
    const n = ring.length;
    if (first !== undefined) {
      const [r0, rk] = [ring[0] ?? v, ring[n - 1] ?? v];
      const inner = ring.slice(1, -1);
      const list: Array<[number, number, number, number]> = [
        [v, fine ? 0.75 : 1, 0, inner.length ? -1 : 0],
        [r0, fine ? 0.125 : 0, 1, inner.length ? 0 : 0.5],
        [rk, fine ? 0.125 : 0, -1, inner.length ? 0 : 0.5],
      ];
      if (!inner.length) list[0] = [v, fine ? 0.75 : 1, 0, -1];
      for (const r of inner.slice(0, 5)) list.push([r, 0, 0, 1 / Math.min(5, inner.length)]);
      put(v, list);
      continue;
    }
    const beta = n === 3 ? 3 / 16 : 3 / (8 * n);
    const list: Array<[number, number, number, number]> = [[v, fine ? 1 - n * beta : 1, 0, 0]];
    ring.forEach((r, i) => {
      const angle = (2 * Math.PI * i) / n;
      list.push([r, fine ? beta : 0, Math.cos(angle), Math.sin(angle)]);
    });
    put(v, list);
  }
  if (!fine) return { count: total, faces: Uint32Array.from(faces), near, share, along, aside };
  for (const { a, b, left, right, id } of edges.values()) {
    const i = count + id;
    if (right < 0)
      put(i, [
        [a, 0.5, -1, -0.5],
        [b, 0.5, 1, -0.5],
        [left, 0, 0, 1],
      ]);
    else
      put(i, [
        [a, 0.375, -1, 0],
        [b, 0.375, 1, 0],
        [left, 0.125, 0, 1],
        [right, 0.125, 0, -1],
      ]);
  }
  const out = new Uint32Array(4 * faces.length);
  let o = 0;
  const middle = (a: number, b: number) => count + (edges.get(key(a, b))?.id ?? 0);
  for (let t = 0; t < faces.length; t += 3) {
    const [a, b, c] = [faces[t] ?? 0, faces[t + 1] ?? 0, faces[t + 2] ?? 0];
    const [x, y, z] = [middle(a, b), middle(b, c), middle(c, a)];
    out.set([a, x, z, x, b, y, z, y, c, x, y, z], o);
    o += 12;
  }
  return { count: total, faces: out, near, share, along, aside };
}
