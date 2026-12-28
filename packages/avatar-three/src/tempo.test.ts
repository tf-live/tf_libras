import { Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import type { HandSide } from "./contacts";
import type { Pose } from "./sign-pack";
import { ClipTempo } from "./tempo";

const DEG = Math.PI / 180;
const Y = new Vector3(0, 1, 0);
const Z = new Vector3(0, 0, 1);
const X = new Vector3(1, 0, 0);
const turn = (axis: Vector3, degrees: number) =>
  new Quaternion().setFromAxisAngle(axis, degrees * DEG);

/** Braço solto ao lado do corpo (0) ou com a mão à frente do peito (1), e a palma girada. */
function arm(out: Pose, side: HandSide, raised: number, palm = 0): void {
  const sign = side === "left" ? 1 : -1;
  out.set(`${side}UpperArm`, turn(Z, -sign * (85 - 45 * raised)));
  out.set(`${side}LowerArm`, turn(Y, -sign * 100 * raised));
  out.set(`${side}Hand`, turn(X, palm));
}

const ramp = (t: number, from: number, to: number) =>
  Math.min(1, Math.max(0, (t - from) / (to - from)));

function tempo(
  left: (t: number) => number,
  right: (t: number) => number,
  stroke: [number, number] = [0.5, 1.5],
  palm: (t: number) => number = () => 0,
): ClipTempo {
  return new ClipTempo(
    (t, out) => {
      arm(out, "left", left(t));
      arm(out, "right", right(t), palm(t));
      return out;
    },
    2,
    stroke,
  );
}

describe("ClipTempo", () => {
  it("reconhece o braço que passa o sinal inteiro solto ao lado do corpo", () => {
    const one = tempo(
      () => 0,
      (t) => 0.8 + 0.2 * Math.sin(6 * t),
    );
    expect(one.passive).toEqual(["left"]);
    expect(one.idle("left", 1)).toBe(1);
    expect(one.idle("right", 1)).toBeLessThan(0.05);
  });

  it("deixa descansar a mão que só entra na segunda metade do sinal", () => {
    const late = tempo(
      (t) => ramp(t, 1, 1.3),
      () => 1,
    );
    expect(late.passive).toEqual([]);
    expect(late.idle("left", 0.7)).toBeGreaterThan(0.95);
    expect(late.idle("left", 1.4)).toBeLessThan(0.05);
  });

  it("não mexe num sinal feito com as duas mãos embaixo", () => {
    const low = tempo(
      (t) => 0.15 * Math.sin(9 * t) ** 2,
      (t) => 0.15 * Math.sin(9 * t) ** 2,
    );
    expect(low.idle("left", 1)).toBeLessThan(0.05);
    expect(low.idle("right", 1)).toBeLessThan(0.05);
  });

  it("tira do trecho principal a subida da cintura e a volta para ela", () => {
    const wide = tempo(
      (t) => ramp(t, 0.4, 0.8) * (1 - ramp(t, 1.4, 1.8)),
      (t) => ramp(t, 0.4, 0.8) * (1 - ramp(t, 1.4, 1.8)),
      [0.4, 1.8],
    );
    expect(wide.stroke[0]).toBeGreaterThan(0.5);
    expect(wide.stroke[1]).toBeLessThan(1.7);
    const tight = tempo(
      () => 1,
      () => 1,
    );
    expect(tight.stroke).toEqual([0.5, 1.5]);
  });

  it("dá tempo para a palma virar, mesmo com a mão parada no lugar", () => {
    const flip = tempo(
      () => 0,
      () => 1,
      [0.5, 1.5],
      (t) => 150 * ramp(t, 0.95, 1.05),
    );
    // 150 graus em 0,1 s na gravação; parada antes e depois.
    expect(flip.length(0.93, 1.07)).toBeGreaterThan(0.18);
    // As paradas encurtam, então o sinal não fica mais comprido que a gravação.
    expect(flip.length(0.5, 1.5)).toBeLessThan(0.8);
  });

  it("não acelera a volta da mão que já terminou", () => {
    const leaving = tempo(
      (t) => 1 - ramp(t, 1, 1.25),
      () => 1,
    );
    expect(leaving.length(1, 1.25)).toBeGreaterThan(0.12);
  });

  it("mede a passagem de um sinal para o outro pelo caminho e pelo giro", () => {
    const up = tempo(
      () => 0,
      () => 1,
    );
    const turned = tempo(
      () => 0,
      () => 1,
      [0.5, 1.5],
      () => 120,
    );
    expect(up.distanceTo(up)).toBeCloseTo(0, 5);
    expect(up.turnTo(up)).toBeCloseTo(0, 5);
    // Mesmo lugar, palma virada 120 graus: quase 0,3 s.
    expect(up.distanceTo(turned)).toBeCloseTo(0, 5);
    expect(up.turnTo(turned)).toBeCloseTo((1.5 * 120 * DEG) / 11, 2);
  });

  it("corta o vaivém que só se repete, e guarda duas idas e voltas", () => {
    // Uma ida e volta a cada 0,4 s, com a mão indo e voltando 13 cm.
    const wave = (t: number) => 0.7 + 0.12 * Math.sin((2 * Math.PI * t) / 0.4);
    const long = tempo(() => 0, wave, [0.2, 1.9]);
    expect(long.stroke[1] - long.stroke[0]).toBeLessThan(1.1);
    expect(long.stroke[1] - long.stroke[0]).toBeGreaterThan(0.6);
    // Com duas idas e voltas não há o que cortar.
    expect(tempo(() => 0, wave, [0.2, 0.95]).stroke[1]).toBeCloseTo(0.95, 1);
  });

  it("não corta quando o movimento muda no fim", () => {
    const changing = tempo(
      () => 0,
      (t) => 0.7 + 0.12 * Math.sin((2 * Math.PI * t) / 0.4),
      [0.2, 1.9],
      (t) => 120 * ramp(t, 1.4, 1.7),
    );
    expect(changing.stroke[1]).toBeGreaterThan(1.7);
  });

  it("espelhado, troca os lados", () => {
    const one = tempo(
      () => 0,
      () => 1,
    );
    one.swapSides();
    expect(one.passive).toEqual(["right"]);
    expect(one.idle("right", 1)).toBe(1);
  });
});
