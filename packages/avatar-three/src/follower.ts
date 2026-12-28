import { Vector3 } from "three";

/** Valor que persegue um alvo como um corpo com massa: sai devagar e freia sem passar do ponto. */
export class Follower {
  value = 0;
  #speed = 0;
  readonly #rate: number;

  /** Rapidez da resposta (rad/s): chega perto do alvo em uns 4 / `rate` segundos. */
  constructor(rate: number) {
    this.#rate = rate;
  }

  /** Solução exata do amortecimento crítico: não explode quando falta quadro. */
  step(target: number, dt: number): number {
    const decay = Math.exp(-this.#rate * dt);
    const offset = this.value - target;
    const t = (this.#speed + this.#rate * offset) * dt;
    this.#speed = (this.#speed - this.#rate * t) * decay;
    this.value = target + (offset + t) * decay;
    return this.value;
  }

  /** Continua daqui, com esta velocidade. */
  resume(value: number, speed: number): void {
    this.value = value;
    this.#speed = speed;
  }
}

/** O mesmo para um ponto no espaço, com velocidade máxima (m/s). */
export class PointFollower {
  readonly at = new Vector3();
  readonly #axes: Follower[];
  readonly #fastest: number;

  constructor(rate: number, fastest = Number.POSITIVE_INFINITY) {
    this.#axes = [new Follower(rate), new Follower(rate), new Follower(rate)];
    this.#fastest = fastest;
  }

  step(target: Vector3, dt: number): Vector3 {
    const before = this.at.clone();
    this.#axes.forEach((axis, i) => {
      this.at.setComponent(i, axis.step(target.getComponent(i), dt));
    });
    const excess = this.at.distanceTo(before) / (this.#fastest * dt);
    if (excess > 1) {
      this.at.lerpVectors(before, this.at, 1 / excess);
      this.#axes.forEach((axis, i) => {
        const now = this.at.getComponent(i);
        axis.resume(now, (now - before.getComponent(i)) / dt);
      });
    }
    return this.at;
  }
}
