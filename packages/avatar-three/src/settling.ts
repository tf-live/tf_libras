import { Quaternion, Vector3 } from "three";
import { armBones } from "./body";
import type { HandSide } from "./contacts";
import type { Pose } from "./sign-pack";

/**
 * Mão de apoio que volta ao descanso.
 *
 * Nas gravações, quando a vez da mão de apoio passa, o braço cai solto ao lado do corpo. No
 * ritmo de conversa essa queda dava 4 m/s, e parecia um braço preso por elástico. Aqui o braço
 * desce no tempo dele, enquanto a mão principal segue com o sinal.
 */

/** Rapidez da descida (rad/s): perto de meio segundo até encostar. */
const RATE = 9;
/** Daqui para cima o braço já é considerado em descanso. */
const RESTING = 0.35;

interface Joint {
  /** O que o sinal pediu no quadro anterior. */
  asked: Quaternion;
  /** Giro que falta até o pedido (eixo vezes ângulo), e a velocidade dele. */
  behind: Vector3;
  speed: Vector3;
}

export class SettlingArm {
  readonly #bones: readonly string[];
  readonly #joints = new Map<string, Joint>();
  #idle = 0;

  constructor(side: HandSide) {
    this.#bones = armBones(side);
  }

  /** A pose de agora vira o ponto de partida: nada mais a descer. */
  reset(): void {
    this.#joints.clear();
    this.#idle = 0;
  }

  /** Muda na `pose` só este braço. `idle` diz quanto ele deve estar descansando (0 a 1). */
  step(pose: Pose, idle: number, dt: number): void {
    // Para levantar, a mão vai junto com o sinal: só a descida é mais calma.
    const u = Math.min(1, Math.max(0, idle / RESTING));
    const calm = idle >= this.#idle - 1e-6 ? u * u * (3 - 2 * u) : 0;
    this.#idle = idle;
    const decay = Math.exp(-RATE * dt);
    for (const bone of this.#bones) {
      const asked = pose.get(bone);
      if (!asked) continue;
      const joint = this.#joints.get(bone);
      if (!joint) {
        this.#joints.set(bone, {
          asked: asked.clone(),
          behind: new Vector3(),
          speed: new Vector3(),
        });
        continue;
      }
      const { behind, speed } = joint;
      if (calm > 0) {
        const moved = asked.clone().invert().multiply(joint.asked);
        if (moved.w < 0) moved.set(-moved.x, -moved.y, -moved.z, -moved.w);
        behind.copy(toVector(new Quaternion().slerp(moved, calm).multiply(toTurn(behind))));
      }
      joint.asked.copy(asked);
      // Solução exata do amortecimento crítico, como nas outras molas do corpo.
      const step = speed.clone().addScaledVector(behind, RATE).multiplyScalar(dt);
      speed.addScaledVector(step, -RATE).multiplyScalar(decay);
      behind.add(step).multiplyScalar(decay);
      if (behind.lengthSq() > 1e-10) asked.multiply(toTurn(behind)).normalize();
    }
  }
}

function toTurn(v: Vector3): Quaternion {
  const angle = v.length();
  if (angle < 1e-8) return new Quaternion();
  return new Quaternion().setFromAxisAngle(v.clone().divideScalar(angle), angle);
}

function toVector(q: Quaternion): Vector3 {
  const sign = q.w < 0 ? -1 : 1;
  const axis = new Vector3(q.x, q.y, q.z).multiplyScalar(sign);
  const sine = axis.length();
  return sine < 1e-8 ? axis : axis.multiplyScalar((2 * Math.atan2(sine, sign * q.w)) / sine);
}
