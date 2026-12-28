import {
  AnimationClip,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
  VectorKeyframeTrack,
} from "three";
import { describe, expect, it } from "vitest";
import { type Pose, SignClip, SignPack } from "./sign-pack";

/**
 * Monta um .glb no mesmo formato que `tools/clips/vlibras_to_vrm.py` grava: um nó por
 * osso VRM e rotações em int16 normalizado, com tempos em float32.
 */
function encodeGlb(bone: string, times: number[], quats: Quaternion[]): ArrayBuffer {
  const timeBytes = new Float32Array(times);
  const quatBytes = new Int16Array(
    quats.flatMap((q) => q.toArray().map((c) => Math.round(c * 32767))),
  );
  const bin = new Uint8Array(timeBytes.byteLength + quatBytes.byteLength);
  bin.set(new Uint8Array(timeBytes.buffer), 0);
  bin.set(new Uint8Array(quatBytes.buffer), timeBytes.byteLength);
  const gltf = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: "hips", children: [1] }, { name: bone }],
    animations: [
      {
        name: "TESTE",
        samplers: [{ input: 0, output: 1, interpolation: "LINEAR" }],
        channels: [{ sampler: 0, target: { node: 1, path: "rotation" } }],
      },
    ],
    buffers: [{ byteLength: bin.byteLength }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: timeBytes.byteLength },
      { buffer: 0, byteOffset: timeBytes.byteLength, byteLength: quatBytes.byteLength },
    ],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: times.length,
        type: "SCALAR",
        min: [Math.min(...times)],
        max: [Math.max(...times)],
      },
      { bufferView: 1, componentType: 5122, normalized: true, count: quats.length, type: "VEC4" },
    ],
  };
  let json = new TextEncoder().encode(JSON.stringify(gltf));
  const padded = new Uint8Array(Math.ceil(json.length / 4) * 4).fill(0x20);
  padded.set(json);
  json = padded;
  const total = 12 + 8 + json.length + 8 + bin.length;
  const out = new DataView(new ArrayBuffer(total));
  out.setUint32(0, 0x46546c67, true);
  out.setUint32(4, 2, true);
  out.setUint32(8, total, true);
  out.setUint32(12, json.length, true);
  out.setUint32(16, 0x4e4f534a, true);
  new Uint8Array(out.buffer).set(json, 20);
  out.setUint32(20 + json.length, bin.length, true);
  out.setUint32(24 + json.length, 0x004e4942, true);
  new Uint8Array(out.buffer).set(bin, 28 + json.length);
  return out.buffer;
}

describe("SignPack com o GLTFLoader", () => {
  it("lê os clipes do conversor (int16 normalizado) e amostra com slerp", async () => {
    const axis = new Vector3(1, 0, 0);
    const glb = encodeGlb(
      "leftIndexProximal",
      [0, 1],
      [new Quaternion(), new Quaternion().setFromAxisAngle(axis, Math.PI / 2)],
    );
    const pack = new SignPack("https://sinais.test/", {
      fetch: async (url) =>
        String(url).endsWith("manifest.json")
          ? Response.json({
              format: "autolibras-sign-pack",
              rest: null,
              signs: { TESTE: { file: "TESTE.glb", duration: 1, strokeStart: 0, strokeEnd: 1 } },
            })
          : new Response(glb),
    });
    await pack.load();
    const clip = await pack.clip("TESTE");
    expect(clip.bones).toEqual(["leftIndexProximal"]);
    expect(clip.duration).toBeCloseTo(1);
    const pose: Pose = clip.sample(0.5, new Map());
    const q = pose.get("leftIndexProximal") ?? new Quaternion();
    const expected = new Quaternion().setFromAxisAngle(axis, Math.PI / 4);
    expect(q.angleTo(expected)).toBeLessThan(0.001);
  });
});

describe("SignClip com expressões", () => {
  it("lê os canais do rosto e soma os pesos do crossfade", () => {
    const clip = new AnimationClip("FELIZ", 1, [
      new VectorKeyframeTrack("face_smile.scale", [0, 1], [0, 0, 0, 1, 1, 1]),
      new VectorKeyframeTrack("face_browRaise.scale", [0], [0.4, 0.4, 0.4]),
      // Nós desconhecidos e a translação dos canais são ignorados.
      new VectorKeyframeTrack("face_wink.scale", [0], [1, 1, 1]),
      new VectorKeyframeTrack("face_smile.position", [0], [1, 1, 1]),
    ]);
    const sign = new SignClip("FELIZ", clip);
    expect(sign.faceChannels.sort()).toEqual(["browRaise", "smile"]);
    expect(sign.bones).toEqual([]);
    const face = sign.sampleFace(0.5, 1, new Map());
    expect(face.get("smile")).toBeCloseTo(0.5);
    expect(face.get("browRaise")).toBeCloseTo(0.4);
    // Dois sinais no crossfade: os pesos somam, sem passar de 1.
    sign.sampleFace(1, 0.8, face);
    expect(face.get("smile")).toBeCloseTo(1);
    expect(sign.sampleFace(0, 0, new Map()).size).toBe(0);
  });
});

describe("mão principal", () => {
  const turn = (axis: Vector3, angle: number) => new Quaternion().setFromAxisAngle(axis, angle);
  /** Clipe em que só o braço esquerdo se mexe, com um contato da mão esquerda no rosto. */
  const leftClip = () => {
    const z = new Vector3(0, 0, 1);
    const y = new Vector3(0, 1, 0);
    const quats = [turn(z, -1.2), turn(z, -0.4).multiply(turn(y, 0.5))];
    return new AnimationClip("OI", 1, [
      new QuaternionKeyframeTrack(
        "leftUpperArm.quaternion",
        [0, 1],
        quats.flatMap((q) => q.toArray()),
      ),
      new VectorKeyframeTrack("contact_left_face_indexTip.position", [0], [0.4, 0.1, 0.2]),
      new VectorKeyframeTrack("contact_left_face_indexTip.scale", [0], [1, 1, 1]),
    ]);
  };
  const pack = async (name: string, dominant?: "left" | "right") => {
    const manifest = {
      format: "autolibras-sign-pack",
      version: 1,
      skeleton: "vrm-humanoid",
      license: "GPL-3.0-only",
      rest: null,
      signs: { [name]: { file: "x.glb", duration: 1, strokeStart: 0, strokeEnd: 1 } },
    };
    const signs = new SignPack("http://sinais.local/BR", {
      dominant,
      fetch: (async (url: string) =>
        url.endsWith("manifest.json")
          ? new Response(JSON.stringify(manifest))
          : new Response(new ArrayBuffer(8))) as unknown as typeof fetch,
      parse: async () => [leftClip()],
    });
    await signs.load();
    return signs.clip(name);
  };

  it("espelha o sinal gravado com a outra mão", async () => {
    const original = await pack("OI");
    const mirrored = await pack("OI", "right");
    expect(original.mirrored).toBe(false);
    expect(mirrored.mirrored).toBe(true);
    const a = original.sample(1, new Map()).get("leftUpperArm") as Quaternion;
    const b = mirrored.sample(1, new Map()).get("rightUpperArm") as Quaternion;
    // O braço espelhado aponta para o ponto simétrico em relação ao meio do corpo.
    const from = new Vector3(1, 0.2, 0.3).applyQuaternion(a);
    const to = new Vector3(-1, 0.2, 0.3).applyQuaternion(b);
    expect(to.x).toBeCloseTo(-from.x, 5);
    expect(to.y).toBeCloseTo(from.y, 5);
    expect(to.z).toBeCloseTo(from.z, 5);
    const [contact] = mirrored.sampleContacts(0, 1, []);
    expect(contact?.side).toBe("right");
    expect(contact?.offset.x).toBeCloseTo(-0.4, 5);
    expect(mirrored.tempo?.travel.right).toBeGreaterThan(mirrored.tempo?.travel.left ?? 1);
  });

  it("não mexe quando o lado faz parte do sentido, nem no sinal da mão certa", async () => {
    expect((await pack("ESQUERDA", "right")).mirrored).toBe(false);
    expect((await pack("CORAÇÃO", "right")).mirrored).toBe(false);
    expect((await pack("OI", "left")).mirrored).toBe(false);
  });
});
