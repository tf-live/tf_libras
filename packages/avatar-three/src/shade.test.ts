import type { VRM } from "@pixiv/three-vrm";
import { Object3D, PerspectiveCamera } from "three";
import { describe, expect, it } from "vitest";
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
    const lower = add(`${side}LowerArm`, upper, 0.27 * sign);
    const hand = add(`${side}Hand`, lower, 0.26 * sign);
    add(`${side}MiddleProximal`, hand, 0.09 * sign);
    add(`${side}IndexDistal`, hand, 0.16 * sign);
  }
  const vrm = { scene, humanoid: { getRawBoneNode: (name: string) => bones.get(name) ?? null } };
  return { vrm: vrm as unknown as VRM, bones, scene };
}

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
    expect(palm?.x).toBeCloseTo(0.71 + 0.045, 6);
    expect(palm?.y).toBeCloseTo(0, 6);
    expect(palm?.z).toBeCloseTo(-4, 6);
    expect(palm?.w).toBeGreaterThan(0.02);
  });
});
