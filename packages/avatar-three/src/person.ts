import type { VRM } from "@pixiv/three-vrm";
import {
  type BufferGeometry,
  DoubleSide,
  type Material,
  Matrix3,
  Matrix4,
  Mesh,
  NoBlending,
  type Object3D,
  ShaderMaterial,
  Vector3,
  type WebGLRenderer,
} from "three";
import { ClothSheet, clothGeometry } from "./cloth";
import type { DrapeData } from "./drape";
import { type LimbData, type LimbPose, LimbSheet, limbGrid } from "./limbs";
import { readSheet, type SheetReader, sheetMotion, sheetShadow } from "./sheet";
import { MOTION_FRAGMENT } from "./shutter";

/**
 * O que a pessoa do programa tem além da malha com ossos: os braços de pele e a camiseta de
 * pano. As medidas viajam dentro do próprio arquivo do modelo, em `extras.tfPessoa`; num VRM
 * comum elas não existem, e ele é desenhado como sempre foi.
 */
export interface PersonData {
  limbs: LimbData;
  drape: DrapeData;
}

interface StoredArray {
  type: "f32" | "u16" | "i16" | "u8";
  shape: number[];
  offset: number;
  /** Os números inteiros são múltiplos disto. */
  scale?: number;
}

interface StoredPerson {
  bufferView: number;
  arrays: Record<string, StoredArray>;
  limbs: Omit<LimbData, "shapes" | "lines">;
  drape: Pick<DrapeData, "points" | "folds" | "arm" | "reach" | "hem">;
  /** Meio sorriso da foto, no peso de `mouthFrown` que o desfaz. */
  smile?: number;
}

/** Parte do leitor de glTF que interessa aqui. */
export interface PersonSource {
  json: { extras?: { tfPessoa?: StoredPerson } };
  getDependency(type: "bufferView", index: number): Promise<ArrayBuffer>;
}

/** Lê os braços e a camiseta guardados no modelo, se houver. */
export async function readPerson(source: PersonSource): Promise<PersonData | undefined> {
  const stored = source.json.extras?.tfPessoa;
  if (!stored) return undefined;
  const buffer = await source.getDependency("bufferView", stored.bufferView);
  const raw = (name: string): ArrayLike<number> & { length: number } => {
    const array = stored.arrays[name];
    if (!array) throw new Error(`Falta "${name}" no modelo da pessoa`);
    const length = array.shape.reduce((a, b) => a * b, 1);
    if (array.type === "f32") return new Float32Array(buffer, array.offset, length);
    if (array.type === "u16") return new Uint16Array(buffer, array.offset, length);
    if (array.type === "i16") return new Int16Array(buffer, array.offset, length);
    return new Uint8Array(buffer, array.offset, length);
  };
  const real = (name: string) => {
    const [list, scale] = [raw(name), stored.arrays[name]?.scale ?? 1];
    return list instanceof Float32Array ? list : Float32Array.from(list, (x) => x * scale);
  };
  /** Junta a posição (3 por ponto) e a luz (1 por ponto), que têm escalas diferentes. */
  const lit = (at: string, open: string) => {
    const [p, a] = [real(at), real(open)];
    const out = new Float32Array(4 * a.length);
    for (let i = 0; i < a.length; i++) {
      out[4 * i] = p[3 * i] as number;
      out[4 * i + 1] = p[3 * i + 1] as number;
      out[4 * i + 2] = p[3 * i + 2] as number;
      out[4 * i + 3] = a[i] as number;
    }
    return out;
  };
  return {
    limbs: {
      ...stored.limbs,
      shapes: lit("limbs.shapes", "limbs.open"),
      lines: real("limbs.lines"),
    },
    drape: {
      ...stored.drape,
      faces: raw("drape.faces"),
      rest: lit("drape.rest", "drape.left"),
      mean: lit("drape.mean", "drape.open"),
      guide: real("drape.guide"),
      shapes: lit("drape.shapes", "drape.shades"),
      poses: real("drape.poses"),
      gains: real("drape.gains"),
      hems: real("drape.hems"),
    },
  };
}

/** Osso e o que desfaz a pose T dele. */
interface Joint {
  node: Object3D;
  back: Matrix4;
}

const SIDES = ["left", "right"] as const;

/** Os braços e a camiseta, no lugar certo a cada quadro. */
export class Person {
  readonly meshes: Mesh[];
  readonly limbs: LimbSheet;
  readonly cloth: ClothSheet;
  readonly #joints: Record<string, Joint> = {};

  /** Criada com o modelo ainda na pose T. */
  constructor(data: PersonData, vrm: VRM, skin: Material, shirt: Material, light: boolean) {
    this.limbs = new LimbSheet(data.limbs);
    this.cloth = new ClothSheet(data.drape, this.limbs);
    vrm.scene.updateMatrixWorld(true);
    const names = ["upperChest", "spine"];
    for (const side of SIDES) names.push(`${side}UpperArm`, `${side}LowerArm`, `${side}Hand`);
    for (const name of names) {
      const node = vrm.humanoid.getRawBoneNode(name as never);
      if (!node) throw new Error(`O modelo da pessoa não tem o osso ${name}`);
      this.#joints[name] = { node, back: node.matrixWorld.clone().invert() };
    }
    this.meshes = [
      sheetMesh(limbGrid(data.limbs), skin, this.limbs.reader, light),
      sheetMesh(clothGeometry(data.drape, !light), shirt, this.cloth.reader, light),
    ];
  }

  /** Quanto o osso girou e andou desde a pose T, no mundo. */
  #moved(name: string): Matrix4 {
    const joint = this.#joints[name] as Joint;
    return new Matrix4().multiplyMatrices(joint.node.matrixWorld, joint.back);
  }

  /** Depois que os ossos da malha estão na pose do quadro. */
  update(renderer: WebGLRenderer, dt: number): void {
    const chest = this.#moved("upperChest");
    const into = chest.clone().invert();
    const at = (name: string) =>
      new Vector3()
        .setFromMatrixPosition((this.#joints[name] as Joint).node.matrixWorld)
        .applyMatrix4(into);
    const pose = (side: (typeof SIDES)[number]): LimbPose => ({
      shoulder: at(`${side}UpperArm`),
      elbow: at(`${side}LowerArm`),
      wrist: at(`${side}Hand`),
      hand: new Matrix3().setFromMatrix4(into.clone().multiply(this.#moved(`${side}Hand`))),
    });
    const poses = [pose("left"), pose("right")] as const;
    // A manga diz onde acaba, a pele se encolhe debaixo dela, e o pano sai de cima da pele.
    const hems = this.cloth.pose(poses, chest, this.#moved("spine"), dt);
    this.limbs.update(renderer, poses, hems, chest);
    this.cloth.draw(renderer);
  }

  dispose(): void {
    this.limbs.dispose();
    this.cloth.dispose();
    for (const mesh of this.meshes) {
      mesh.geometry.dispose();
      mesh.customDepthMaterial?.dispose();
      (mesh.userData.motion as Material | undefined)?.dispose();
      (mesh.material as Material).dispose();
    }
  }
}

/** Malha que lê os pontos na imagem: a cor, a sombra que faz e o borrão de quando anda. */
function sheetMesh(
  geometry: BufferGeometry,
  material: Material,
  reader: SheetReader,
  light: boolean,
): Mesh {
  const mesh = new Mesh(geometry, readSheet(material, reader));
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.castShadow = mesh.receiveShadow = !light;
  if (light) return mesh;
  mesh.customDepthMaterial = sheetShadow(reader);
  mesh.userData.motion = new ShaderMaterial({
    uniforms: { ...reader.uniforms, shutter: { value: 0 } },
    vertexShader: sheetMotion(reader),
    fragmentShader: MOTION_FRAGMENT,
    side: DoubleSide,
    blending: NoBlending,
    toneMapped: false,
  });
  return mesh;
}
