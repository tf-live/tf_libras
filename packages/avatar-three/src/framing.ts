import { Vector3 } from "three";
import { type BoneLookup, type Brake, type HandSide, softly, solveArm } from "./contacts";
import { PointFollower } from "./follower";

/**
 * Mão sempre dentro da janela. Em uns poucos sinais, com os braços bem abertos, a ponta do dedo
 * saía pela lateral. Quem interpreta encolhe esses sinais para caber: aqui o punho vem uns
 * centímetros para dentro, aos poucos, e a forma e a direção da mão não mudam.
 */

const SIDES: HandSide[] = ["left", "right"];
const FINGERS = ["Thumb", "Index", "Middle", "Ring", "Little"];
/** Da última junta do dedo até a ponta (m). */
const TIP = 0.026;

/** A janela, medida no plano do corpo a partir do centro dela (m), com o freio de cada borda. */
export interface Framing {
  /** Do corpo até a câmera, e a altura dela. */
  distance: number;
  height: number;
  side: Brake;
  top: Brake;
  bottom: Brake;
}

/** Rapidez com que a mão vem para dentro (rad/s): de uma vez, ela dava um tranco na borda. */
const RATE = 30;

/** Traz para dentro, aos poucos, a mão que sairia da janela. */
export class FrameKeeper {
  readonly #shift = { left: new PointFollower(RATE), right: new PointFollower(RATE) };

  apply(bone: BoneLookup, framing: Framing, dt: number): void {
    if (dt <= 0) return;
    for (const side of SIDES) {
      const hand = bone(`${side}Hand`);
      if (!hand) continue;
      const shift = this.#shift[side].step(insideBy(bone, side, framing), dt);
      if (shift.lengthSq() < 1e-8) continue;
      solveArm(bone, side, hand.getWorldPosition(new Vector3()).add(shift));
    }
  }
}

/** Quanto falta andar para nenhum dedo desta mão sair da janela (m). */
export function insideBy(bone: BoneLookup, side: HandSide, framing: Framing): Vector3 {
  const { distance, height, side: sides, top, bottom } = framing;
  let [x, over, under] = [0, 0, 0];
  for (const finger of FINGERS) {
    const last = bone(`${side}${finger}Distal`);
    const base = last?.parent;
    if (!last || !base) continue;
    const tip = last.getWorldPosition(new Vector3());
    tip.add(tip.clone().sub(base.getWorldPosition(new Vector3())).setLength(TIP));
    // O que está mais perto da câmera aparece mais longe do centro.
    const near = distance / (distance - tip.z);
    const excess = (from: number, edge: Brake) => from - softly(from * near, edge) / near;
    const across = excess(Math.abs(tip.x), sides);
    if (across > Math.abs(x)) x = -across * Math.sign(tip.x);
    over = Math.max(over, excess(tip.y - height, top));
    under = Math.max(under, excess(height - tip.y, bottom));
  }
  return new Vector3(x, under - over, 0);
}
