import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { FLOW_DELAY, flowWeights, MotionFlow } from "./flow";
import type { Pose } from "./sign-pack";

const X = new Vector3(1, 0, 0);
const angle = (q: Quaternion | undefined) => 2 * Math.atan2(q?.x ?? 0, q?.w ?? 1);
const pose = (angles: Record<string, number>): Pose =>
  new Map(Object.entries(angles).map(([n, a]) => [n, new Quaternion().setFromAxisAngle(X, a)]));

/** Toca `at(t)` no palco e devolve o ângulo desenhado em cada instante. */
function play(at: (t: number) => Record<string, number>, seconds: number, fps = 60) {
  const flow = new MotionFlow();
  const seen: Array<{ t: number; drawn: Pose }> = [];
  for (let i = 1; i <= seconds * fps; i++) {
    const t = i / fps;
    const frame = flow.push(pose(at(t)), new Map(), [], 1 / fps);
    seen.push({ t, drawn: new Map([...frame.pose].map(([n, q]) => [n, q.clone()])) });
  }
  return seen;
}

describe("flowWeights", () => {
  it("soma um e acerta uma parábola no instante zero", () => {
    const offsets = Array.from({ length: 21 }, (_, i) => (i - 10) / 60 + 0.003);
    const weights = flowWeights(offsets, { reach: 0.16, curved: true });
    const read = (f: (t: number) => number) =>
      weights.reduce((sum, w, i) => sum + w * f(offsets[i] as number), 0);
    expect(read(() => 1)).toBeCloseTo(1, 6);
    expect(read((t) => 5 + 3 * t - 40 * t * t)).toBeCloseTo(5, 6);
  });

  it("com poucos quadros vira média simples", () => {
    const weights = flowWeights([-0.05, 0, 0.05], { reach: 0.16, curved: true });
    expect(weights.every((w) => w > 0)).toBe(true);
    expect(weights.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
  });
});

describe("MotionFlow", () => {
  it("desenha um instante atrás do que foi pedido, sem mudar o movimento", () => {
    const seen = play((t) => ({ rightUpperArm: 0.5 * t }), 1);
    const { t, drawn } = seen.at(-1) as (typeof seen)[number];
    expect(angle(drawn.get("rightUpperArm"))).toBeCloseTo(0.5 * (t - FLOW_DELAY), 3);
  });

  it("tira o tranco: a mão que arranca de uma vez passa a sair aos poucos", () => {
    const start = 0.5;
    const seen = play((t) => ({ rightHand: Math.max(0, t - start) * 4 }), 1);
    const speeds = seen.slice(1).map(({ drawn }, i) => {
      return (angle(drawn.get("rightHand")) - angle(seen[i]?.drawn.get("rightHand"))) * 60;
    });
    const jumps = speeds.slice(1).map((v, i) => Math.abs(v - (speeds[i] as number)));
    expect(Math.max(...jumps)).toBeLessThan(1.6);
    expect(speeds.at(-1)).toBeCloseTo(4, 1);
  });

  it("a mão de apoio vem um pouco depois da principal", () => {
    const seen = play((t) => ({ rightLowerArm: 2 * t, leftLowerArm: 2 * t }), 1);
    const last = seen.at(-1)?.drawn;
    const late = angle(last?.get("rightLowerArm")) - angle(last?.get("leftLowerArm"));
    expect(late).toBeGreaterThan(0.03);
    expect(late).toBeLessThan(0.06);
  });

  it("numa virada de meia volta não troca o sentido do giro", () => {
    const seen = play(
      (t) => ({ rightHand: -1.62 + 3.2 * Math.min(1, Math.max(0, (t - 0.5) / 0.25)) }),
      1.2,
    );
    const angles = seen.map(({ drawn }) => angle(drawn.get("rightHand")));
    const steps = angles.slice(1).map((v, i) => Math.abs(v - (angles[i] as number)));
    expect(Math.max(...steps)).toBeLessThan(0.3);
    expect(angles.at(-1)).toBeCloseTo(1.58, 2);
  });

  it("o toque entra aos poucos e chega inteiro", () => {
    const flow = new MotionFlow();
    const seen: number[] = [];
    for (let i = 1; i <= 60; i++) {
      const touch = { side: "right", anchor: "chest", point: "palm" } as const;
      const contacts = i > 30 ? [{ ...touch, offset: new Vector3(0, 0.1, 0.2), weight: 1 }] : [];
      const frame = flow.push(pose({ rightHand: 0 }), new Map(), contacts, 1 / 60);
      seen.push(frame.contacts[0]?.weight ?? 0);
      if (frame.contacts[0]) expect(frame.contacts[0].offset.y).toBeCloseTo(0.1, 6);
    }
    const steps = seen.slice(1).map((w, i) => w - (seen[i] as number));
    expect(Math.max(...steps)).toBeLessThan(0.2);
    expect(Math.min(...steps)).toBeGreaterThan(-1e-9);
    expect(seen.at(-1)).toBeCloseTo(1, 6);
  });

  it("em computador lento mostra o que foi pedido, sem atraso", () => {
    const seen = play((t) => ({ rightHand: t }), 6, 8);
    const { t, drawn } = seen.at(-1) as (typeof seen)[number];
    expect(angle(drawn.get("rightHand"))).toBeCloseTo(t, 6);
  });
});
