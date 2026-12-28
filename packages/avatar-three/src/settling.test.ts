import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { SettlingArm } from "./settling";
import type { Pose } from "./sign-pack";

const DT = 1 / 60;
const AXIS = new Vector3(0, 0, 1);

/** Pose só com o braço esquerdo, girado `angle` a partir do corpo. */
const raised = (angle: number): Pose =>
  new Map([["leftUpperArm", new Quaternion().setFromAxisAngle(AXIS, angle)]]);
const angleOf = (pose: Pose): number =>
  2 * Math.acos(Math.min(1, Math.abs(pose.get("leftUpperArm")?.w ?? 1)));

/** O braço sai de 2 rad e chega ao corpo em `fall` segundos, com a mão ficando livre. */
function drop(fall: number, seconds: number): number[] {
  const arm = new SettlingArm("left");
  const seen: number[] = [];
  for (let t = -0.2; t < seconds; t += DT) {
    const u = Math.min(1, Math.max(0, t / fall));
    const pose = raised(2 * (1 - u));
    arm.step(pose, u, DT);
    if (t >= 0) seen.push(angleOf(pose));
  }
  return seen;
}

const fastest = (angles: number[]) =>
  Math.max(...angles.slice(1).map((a, i) => Math.abs(a - (angles[i] ?? a)) / DT));

describe("mão de apoio voltando ao descanso", () => {
  it("segue o sinal sem atraso enquanto está em uso", () => {
    const arm = new SettlingArm("left");
    for (let i = 0; i < 30; i++) {
      const pose = raised(1 + Math.sin(i / 5));
      arm.step(pose, 0, DT);
      expect(angleOf(pose)).toBeCloseTo(1 + Math.sin(i / 5), 6);
    }
  });

  it("desce em perto de meio segundo, e não no tranco da gravação", () => {
    const angles = drop(0.2, 1.2);
    // A gravação cai a 10 rad/s.
    expect(fastest(angles)).toBeLessThan(6);
    expect(angles[Math.round(0.2 / DT)]).toBeGreaterThan(0.8);
    expect(angles[Math.round(0.75 / DT)]).toBeLessThan(0.15);
    expect(angles.at(-1)).toBeLessThan(0.02);
  });

  it("não passa do descanso nem volta", () => {
    const angles = drop(0.2, 1.2);
    for (let i = 1; i < angles.length; i++) {
      expect(angles[i]).toBeLessThanOrEqual((angles[i - 1] ?? 0) + 1e-6);
    }
  });

  it("levanta junto com o sinal seguinte", () => {
    const arm = new SettlingArm("left");
    for (let i = 0; i < 60; i++) arm.step(raised(0), 1, DT);
    for (let i = 1; i <= 12; i++) {
      const pose = raised(i / 6);
      arm.step(pose, 1 - i / 12, DT);
      expect(angleOf(pose)).toBeCloseTo(i / 6, 3);
    }
  });

  it("não mexe no outro braço", () => {
    const arm = new SettlingArm("left");
    const other = new Quaternion().setFromAxisAngle(AXIS, 1);
    for (let i = 0; i < 20; i++) {
      const pose = raised(2 - i / 10);
      pose.set("rightUpperArm", other.clone());
      arm.step(pose, i / 20, DT);
      expect(pose.get("rightUpperArm")?.angleTo(other)).toBeLessThan(1e-6);
    }
  });
});
