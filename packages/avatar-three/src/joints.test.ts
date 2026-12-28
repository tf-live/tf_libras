import type { VRM } from "@pixiv/three-vrm";
import { Mesh, Object3D, PerspectiveCamera, type Vector3 } from "three";
import { beforeEach, describe, expect, it } from "vitest";
import { JointShape, jointUniforms } from "./joints";
import { HandShade, livingShade } from "./shade";

/** Braços em T, com as medidas do modelo do programa. */
function body() {
  const scene = new Object3D();
  const bones = new Map<string, Object3D>();
  const add = (name: string, parent: Object3D, x: number) => {
    const bone = new Object3D();
    bone.position.set(x, 0, 0);
    parent.add(bone);
    bones.set(name, bone);
    return bone;
  };
  for (const [side, sign] of [
    ["left", 1],
    ["right", -1],
  ] as const) {
    const root = add(`${side}Shoulder`, scene, 0);
    root.position.y = 1.36;
    const upper = add(`${side}UpperArm`, root, 0.18 * sign);
    const lower = add(`${side}LowerArm`, upper, 0.25 * sign);
    const hand = add(`${side}Hand`, lower, 0.25 * sign);
    add(`${side}MiddleProximal`, hand, 0.09 * sign);
    add(`${side}IndexDistal`, hand, 0.16 * sign);
  }
  const vrm = { scene, humanoid: { getRawBoneNode: (name: string) => bones.get(name) ?? null } };
  return { vrm: vrm as unknown as VRM, bones, scene };
}

describe("JointShape", () => {
  let parts: ReturnType<typeof body>;
  beforeEach(() => {
    parts = body();
  });

  it("com o braço reto não mexe na malha", () => {
    const uniforms = jointUniforms();
    const joints = new JointShape(parts.vrm, new Mesh(), uniforms);
    joints.update();
    expect(uniforms.jointFold.value[0]?.x).toBeCloseTo(1, 6);
    expect(uniforms.jointFold.value[0]?.y).toBe(0);
    expect(uniforms.jointAt.value[0]?.x).toBeCloseTo(0.43, 6);
    expect(uniforms.jointAt.value[1]?.x).toBeCloseTo(-0.43, 6);
  });

  it("com o cotovelo a 90 graus acha o eixo da dobra e o lado de fora", () => {
    const uniforms = jointUniforms();
    const joints = new JointShape(parts.vrm, new Mesh(), uniforms);
    // O antebraço esquerdo aponta para cima.
    (parts.bones.get("leftLowerArm") as Object3D).rotation.z = Math.PI / 2;
    parts.scene.updateMatrixWorld(true);
    joints.update();
    expect(uniforms.jointFold.value[0]?.x).toBeCloseTo(0, 6);
    expect(uniforms.jointFold.value[0]?.y).toBeGreaterThan(0.3);
    expect(Math.abs(uniforms.jointHinge.value[0]?.z ?? 0)).toBeCloseTo(1, 6);
    // A ponta do cotovelo aponta para fora e para baixo.
    const tip = uniforms.jointTip.value[0] as Vector3;
    expect(tip.x).toBeCloseTo(Math.SQRT1_2, 6);
    expect(tip.y).toBeCloseTo(-Math.SQRT1_2, 6);
    // O outro braço continua reto.
    expect(uniforms.jointFold.value[1]?.x).toBeCloseTo(1, 6);
  });
});

describe("HandShade", () => {
  it("leva o lugar das mãos para o espaço da câmera", () => {
    const { vrm, scene } = body();
    const uniforms = livingShade();
    const shade = new HandShade(vrm, uniforms);
    const camera = new PerspectiveCamera();
    camera.position.set(0, 1.36, 4);
    camera.updateMatrixWorld();
    scene.updateMatrixWorld(true);
    shade.update(camera);
    // A palma esquerda fica entre o punho e a base do dedo médio.
    const palm = uniforms.handAt.value[0];
    expect(palm?.x).toBeCloseTo(0.68 + 0.045, 6);
    expect(palm?.y).toBeCloseTo(0, 6);
    expect(palm?.z).toBeCloseTo(-4, 6);
    expect(palm?.w).toBeGreaterThan(0.02);
  });
});
