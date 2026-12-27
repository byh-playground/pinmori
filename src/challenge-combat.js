import { ChallengeLedger } from "./challenges.js";
import { FieldChallengeTracker } from "./challenge-field.js";
import { VillageFrame } from "./village-footprint.js";

export class CombatChallengeTracker {
  static #owners = new WeakMap();
  #village;
  constructor(village) {
    this.#village = village;
  }
  static of(village) {
    let owner = this.#owners.get(village);
    if (!owner) {
      owner = new CombatChallengeTracker(village);
      this.#owners.set(village, owner);
    }
    return owner;
  }
  // Only the highest count from a single action is progress. Separate volleys,
  // machines and villages never pool enemies towards a simultaneous hit.
  volley(reward, count) {
    const v = this.#village;
    if (count && ChallengeLedger.view(v))
      ChallengeLedger.of(v).progress(reward, count);
  }

  damage(target, source, contact, amount) {
    const state = this.#village;
    if (!amount) return;
    const siege = target.villageId != null;
    const lethal = target.hp <= 0 && (target.spawnOrigin || target.lastWire);
    if (!siege && !lethal) return;
    const sourceFaction = source?.factionId ?? source?.side;
    const v =
      state.factionId === sourceFaction && state.world
        ? state
        : state.villages.find((other) => other.factionId === sourceFaction);
    if (siege && v?.id !== target.villageId) {
      if (v && ChallengeLedger.view(v))
        FieldChallengeTracker.of(v).markSiege(target);
      const victim = state.villages.find(
        (other) => other.id === target.villageId,
      );
      if (victim && ChallengeLedger.view(victim)) {
        if (v) FieldChallengeTracker.of(victim).markSiege(v.base);
        if (
          target.isCore &&
          target.hp > 0 &&
          target.hp <= target.maxHp * 0.3 &&
          target.hp + amount > target.maxHp * 0.3
        )
          FieldChallengeTracker.of(victim).markRecovery();
      }
    }
    if (!lethal || !v || !ChallengeLedger.view(v)) return;
    if (target.spawnOrigin && source.type === "melee")
      CombatTargetMarks.of(target).melee();
    if (
      target.lastWire &&
      !source.turret &&
      !contact?.turret &&
      (source.villageId === v.id || source.sourceId != null)
    )
      CombatTargetMarks.of(target).soldier();
  }

  bossContact(target, type) {
    const v = this.#village;
    if (
      !target.boss ||
      !ChallengeLedger.view(v) ||
      (type !== "ram" && type !== "hammer")
    )
      return;
    CombatTargetMarks.of(target).machine(v.id, type);
  }

  orbit(enemy, point) {
    const v = this.#village;
    const tracked = ChallengeLedger.view(v);
    if (!tracked || enemy.isCore || tracked.unlocked.includes("ring")) return;
    // Use the hull's heading at the hit. A lateral brush or one enemy
    // carried around to the other side is not a two-front defense.
    const { x, y } = VillageFrame.toLocal(v.base, point.x, point.y);
    if (Math.abs(x) < Math.abs(y)) return;
    const { memory } = tracked;
    const opposite = memory[x > 0 ? "orbitBack" : "orbitFront"];
    if (
      opposite &&
      opposite.id !== enemy.id &&
      opposite.ms <= v.elapsedMs &&
      v.elapsedMs - opposite.ms <= 2000
    ) {
      ChallengeLedger.of(v).award("ring");
      delete memory.orbitBack;
      delete memory.orbitFront;
    } else {
      memory[x > 0 ? "orbitFront" : "orbitBack"] = {
        id: enemy.id,
        ms: v.elapsedMs,
      };
      ChallengeLedger.of(v).progress("ring", 1);
    }
  }
}

export class CombatTargetMarks {
  static #owners = new WeakMap();
  #target;
  constructor(target) {
    this.#target = target;
  }
  static of(target) {
    let owner = this.#owners.get(target);
    if (!owner) {
      owner = new CombatTargetMarks(target);
      this.#owners.set(target, owner);
    }
    return owner;
  }

  wire(villageId, tick) {
    this.#target.lastWire = { villageId, tick };
  }
  melee() {
    this.#target.lastMeleeHit = true;
  }
  soldier() {
    this.#target.lastSoldierHit = true;
  }
  machine(villageId, type) {
    const ids =
      type === "ram"
        ? (this.#target.ramBy ??= [])
        : (this.#target.hammerBy ??= []);
    if (!ids.includes(villageId)) ids.push(villageId);
  }
}
