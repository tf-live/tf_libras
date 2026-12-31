import { MathUtils, Matrix3, Matrix4, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { type Hem, Limb, type LimbData, type LimbPose, limbGrid, turnedWaves } from "./limbs";

const UPPER = 0.272;
const FORE = 0.258;

/** Braço esquerdo com o ombro no lugar do modelo e estas direções. */
function arm(along: Vector3, fore: Vector3, hand = new Matrix3()): LimbPose {
  const shoulder = new Vector3(0.183, 1.364, 0.02);
  const elbow = shoulder.clone().addScaledVector(along.clone().normalize(), UPPER);
  const wrist = elbow.clone().addScaledVector(fore.clone().normalize(), FORE);
  return { shoulder, elbow, wrist, hand };
}

/** A mesma pose no braço direito, num espelho. */
function mirrored(pose: LimbPose): LimbPose {
  const flip = (v: Vector3) => new Vector3(-v.x, v.y, v.z);
  const m = new Matrix3().set(-1, 0, 0, 0, 1, 0, 0, 0, 1);
  const hand = new Matrix3().multiplyMatrices(m, pose.hand).multiply(m);
  return {
    shoulder: flip(pose.shoulder),
    elbow: flip(pose.elbow),
    wrist: flip(pose.wrist),
    hand,
  };
}

const column = (m: Matrix3, i: number) => new Vector3().setFromMatrix3Column(m, i);
const spin = (axis: Vector3, degrees: number) =>
  new Matrix3().setFromMatrix4(
    new Matrix4().makeRotationFromQuaternion(
      new Quaternion().setFromAxisAngle(axis.normalize(), degrees * MathUtils.DEG2RAD),
    ),
  );

describe("Limb", () => {
  it("na pose T o braço está reto, com a palma para baixo e o punho sem dobra", () => {
    const bend = new Limb(1).bend(arm(new Vector3(1, 0, 0), new Vector3(1, 0, 0)));
    expect(bend.flexion).toBeCloseTo(0, 5);
    expect(bend.palm * MathUtils.RAD2DEG).toBeCloseTo(90, 4);
    expect(bend.wrist).toBeCloseTo(0, 5);
    expect(column(bend.upper, 0).x).toBeCloseTo(1, 5);
  });

  it("mede a dobra do cotovelo e põe o lado que dobra virado para a mão", () => {
    // Braço caído e antebraço para a frente.
    const pose = arm(new Vector3(0, -1, 0), new Vector3(0, 0, 1));
    const bend = new Limb(1).bend(pose);
    expect(bend.flexion * MathUtils.RAD2DEG).toBeCloseTo(90, 4);
    const crook = column(bend.upper, 2);
    expect(crook.z).toBeGreaterThan(0.99);
    // Os três eixos de cada osso são perpendiculares e têm tamanho 1.
    for (const m of [bend.upper, bend.fore]) {
      const [x, y, z] = [0, 1, 2].map((i) => column(m, i)) as [Vector3, Vector3, Vector3];
      expect(x.dot(y)).toBeCloseTo(0, 6);
      expect(x.dot(z)).toBeCloseTo(0, 6);
      expect(new Vector3().crossVectors(x, y).dot(z)).toBeCloseTo(1, 6);
    }
  });

  it("separa o giro da palma da dobra do punho", () => {
    // Da pose T, a mão gira 60 graus no eixo do braço: a palma sai de baixo e vai para a frente.
    const along = new Vector3(1, 0, 0);
    const turned = arm(along, along, spin(along.clone(), -60));
    const plain = new Limb(1).bend(turned);
    expect(plain.palm * MathUtils.RAD2DEG).toBeCloseTo(30, 3);
    expect(plain.wrist).toBeCloseTo(0, 5);
    // Dobrar o punho depois não muda o giro.
    const bent = arm(
      along,
      along,
      new Matrix3().multiplyMatrices(spin(new Vector3(0, 0, 1), 40), spin(along.clone(), -60)),
    );
    const both = new Limb(1).bend(bent);
    expect(both.wrist * MathUtils.RAD2DEG).toBeCloseTo(40, 3);
    expect(both.palm * MathUtils.RAD2DEG).toBeCloseTo(30, 3);
  });

  it("o braço direito é o esquerdo num espelho", () => {
    const pose = arm(
      new Vector3(0.3, -0.8, 0.4),
      new Vector3(-0.4, 0.5, 0.7),
      spin(new Vector3(0.2, 0.9, -0.3), 75),
    );
    const [left, right] = [new Limb(1).bend(pose), new Limb(-1).bend(mirrored(pose))];
    expect(right.flexion).toBeCloseTo(left.flexion, 6);
    expect(right.palm).toBeCloseTo(left.palm, 6);
    expect(right.wrist).toBeCloseTo(-left.wrist, 6);
    for (const i of [0, 1, 2]) {
      const [a, b] = [column(left.upper, i), column(right.upper, i)];
      expect(b.x).toBeCloseTo(-a.x, 6);
      expect(b.y).toBeCloseTo(a.y, 6);
      expect(b.z).toBeCloseTo(a.z, 6);
    }
  });

  it("com o braço quase reto guarda a dobradiça de antes, sem dar meia volta", () => {
    const limb = new Limb(1);
    const before = limb.bend(arm(new Vector3(0, -1, 0), new Vector3(0, -0.8, 0.6)));
    const after = limb.bend(arm(new Vector3(0, -1, 0), new Vector3(0, -1, -0.002)));
    expect(column(after.upper, 2).dot(column(before.upper, 2))).toBeGreaterThan(0.99);
  });
});

describe("turnedWaves", () => {
  it("conta a boca da manga a partir dos eixos do braço", () => {
    const bend = new Limb(1).bend(arm(new Vector3(0.2, -0.9, 0.3), new Vector3(-0.3, 0.1, 0.9)));
    const along = column(bend.upper, 0);
    const out = new Vector3(0, 0, 1).addScaledVector(along, -along.z).normalize();
    const front = new Vector3().crossVectors(along, out);
    const hem: Hem = { middle: 0.13, waves: [0.01, -0.02, 0.004, 0.003], out, front };
    const at = ([a, b, c, d]: Hem["waves"], t: number) =>
      a * Math.cos(t) + b * Math.sin(t) + c * Math.cos(2 * t) + d * Math.sin(2 * t);
    const own = turnedWaves(hem, bend, 1);
    for (const t of [0, 0.7, 2.1, 4.4]) {
      const point = column(bend.upper, 1)
        .multiplyScalar(Math.cos(t))
        .addScaledVector(column(bend.upper, 2), Math.sin(t));
      const angle = Math.atan2(point.dot(front), point.dot(out));
      expect(at(own, t)).toBeCloseTo(at(hem.waves, angle), 6);
    }
  });
});

describe("limbGrid", () => {
  it("fecha a volta com a coluna repetida e cobre os dois braços", () => {
    const [rows, columns] = [6, 8];
    const lines = new Float32Array(4 * rows);
    [0.03, 0.12, 0.25, 0.05, 0.15, 0.28].forEach((s, i) => {
      lines.set([s, 0, 0, i < 3 ? 1 : 0], 4 * i);
    });
    const data = { rows, columns, lines, upper: UPPER } as LimbData;
    const grid = limbGrid(data);
    const uv = grid.getAttribute("uv");
    expect(grid.getAttribute("position").count).toBe(2 * rows * (columns + 1));
    expect(uv.getX(columns)).toBe(1);
    expect(uv.getY(0)).toBe(0);
    expect(uv.getY(rows * (columns + 1) - 1)).toBeCloseTo(1, 6);
    // Do cotovelo em diante a distância conta a partir do ombro, sem voltar para zero.
    expect(uv.getY(3 * (columns + 1))).toBeGreaterThan(uv.getY(2 * (columns + 1)));
    const index = grid.getIndex();
    expect(index?.count).toBe(2 * (rows - 1) * columns * 6);
    expect(Math.max(...Array.from(index?.array ?? []))).toBe(2 * rows * (columns + 1) - 1);
  });
});
