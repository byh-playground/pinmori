import { CHALLENGE_TARGETS } from "./challenge-targets.js";
import { ChallengeLedger } from "./challenges.js";
import { VillageHull, VillageFrame } from "./village-footprint.js";
import { VILLAGE_JUMP } from "./village-jump.js";
import { FactionRelations } from "./content.js";

const RECENT = 8;
const NEAR_CORE = 300;

const conquest = new Map(CHALLENGE_TARGETS.map((rule) => [rule.type, rule]));

export class FieldChallengeTracker {
  static #owners = new WeakMap();
  #village;
  constructor(village) {
    this.#village = village;
  }
  static of(village) {
    let owner = this.#owners.get(village);
    if (!owner) {
      owner = new FieldChallengeTracker(village);
      this.#owners.set(village, owner);
    }
    return owner;
  }
    checkPowerChallenge(powerConnection) {
        const v = this.#village;
        if (ChallengeLedger.unlocked(v, 'coilTurret')) return;
        for (const generator of v.buildings) {
            if (generator.type !== 'generator' || generator.progress < 1) continue;
            let links = 0;
            for (const other of v.buildings)
                if (powerConnection(generator, other)) links++;
            if (ChallengeLedger.of(v).progress('coilTurret', links)) break;
        }
    }
  static #enemy(v, other) {
    return (
      other.base.hp > 0 &&
      FactionRelations.hostile(v.base.factionId, other.base.factionId)
    );
  }

  // Project the four actual edges. A bounding circle would count empty
  // corners or exclude a legitimate landing when the deck rotates.
  static #landedBeside(base, other) {
    const { halfWidth: x, halfHeight: y } = VillageFrame.shape(base);
    const vertices = [
      VillageFrame.toWorld(base, -x, -y),
      VillageFrame.toWorld(base, x, -y),
      VillageFrame.toWorld(base, x, y),
      VillageFrame.toWorld(base, -x, y),
    ];
    return vertices.some((p, i) => {
      const q = vertices[(i + 1) % 4];
      return (
        VillageHull.segmentDistance(other, p.x, p.y, q.x, q.y) <=
        VILLAGE_JUMP.landingMargin
      );
    });
  }

  landing(count, full) {
    const v = this.#village;
    if (!ChallengeLedger.view(v)) return;
    if (count) {
      ChallengeLedger.of(v).progress("ram", count);
      ChallengeLedger.of(v).progress("flip", count);
    }
    if (
      full &&
      v.villages.some(
        (other) =>
          FieldChallengeTracker.#enemy(v, other) &&
          FieldChallengeTracker.#landedBeside(v.base, other.base),
      )
    )
      ChallengeLedger.of(v).award("boost");
  }

  markRecovery() {
    const v = this.#village;
    const tracker = ChallengeLedger.view(v);
    if (tracker && !tracker.unlocked.includes("repairHall"))
      tracker.memory.recovery = true;
  }

  repair() {
    const v = this.#village;
    const memory = ChallengeLedger.view(v)?.memory;
    if (!memory?.recovery || v.base.hp !== v.base.maxHp) return;
    delete memory.recovery;
    if (
      v.base.hitMs > 0 ||
      v.units.some(
        (u) =>
          u.hp > 0 &&
          u.type !== "worker" &&
          FactionRelations.hostile(v.base.factionId, u.factionId) &&
          VillageHull.distance(v.base, u) <= NEAR_CORE,
      )
    )
      return;
    if (
      v.villages.some(
        (other) =>
          FieldChallengeTracker.#enemy(v, other) &&
          VillageHull.distance(other.base, v.base) <= NEAR_CORE + v.base.radius,
      )
    )
      return;
    ChallengeLedger.of(v).award("repairHall");
  }

  // Record contact in either direction. After 20 quiet seconds a later
  // encounter may be attempted again, matching the combat alert lifetime.
  markSiege(target) {
    const v = this.#village;
    const tracker = ChallengeLedger.view(v);
    if (
      !tracker ||
      tracker.unlocked.includes("bomberHall") ||
      target.villageId == null
    )
      return;
    const sieges = (tracker.memory.sieges ??= []);
    const prior = sieges.find((s) => s.id === target.villageId);
    if (prior) {
      if (v.elapsedMs - prior.ms > 20000) prior.losses = v.stats.losses;
      prior.ms = v.elapsedMs;
    } else {
      if (sieges.length >= RECENT)
        sieges.splice(
          sieges.indexOf(sieges.reduce((a, b) => (a.ms <= b.ms ? a : b))),
          1,
        );
      sieges.push({
        id: target.villageId,
        losses: v.stats.losses,
        ms: v.elapsedMs,
      });
    }
  }

  conquest(fallen) {
    const winner = this.#village;
    const memory = ChallengeLedger.view(winner)?.memory;
    if (!memory || winner.base.hp <= 0) return;
    const siege = memory.sieges?.find((s) => s.id === fallen.id);
    for (const building of fallen.buildings) {
      if (building.progress !== 1) continue;
      const rule = conquest.get(building.type);
      if (
        rule &&
        (!rule.withoutLosses || siege?.losses === winner.stats.losses)
      )
        ChallengeLedger.of(winner).award(building.type);
    }
    if (siege) memory.sieges.splice(memory.sieges.indexOf(siege), 1);
  }

  // Close quarters: melee bots alone bring down two different giant species.
  // The killing blow must come from melee and no other fighter may be fielded.
  #meleeGiant(victim, tracker) {
    const v = this.#village;
    if (
      !victim.boss ||
      !victim.lastMeleeHit ||
      tracker.unlocked.includes("chargerHall")
    )
      return;
    if (
      v.units.some(
        (u) =>
          u.villageId === v.id &&
          u.hp > 0 &&
          u.type !== "worker" &&
          u.type !== "melee",
      )
    )
      return;
    const species = (tracker.memory.meleeGiants ??= []);
    if (species.includes(victim.giant)) return;
    species.push(victim.giant);
    ChallengeLedger.of(v).progress("chargerHall", species.length);
  }

  kill(victim, origin, tickMs) {
    const v = this.#village;
    const tracker = ChallengeLedger.view(v);
    if (!tracker || v.base.hp <= 0) return;
    if (
      victim.lastWire?.villageId === v.id &&
      victim.lastSoldierHit &&
      (v.tick - victim.lastWire.tick) * tickMs <= 3000
    )
      ChallengeLedger.of(v).award("claw");
    this.#meleeGiant(victim, tracker);
    if (!victim.boss) return;
    if (victim.ramBy?.includes(v.id)) ChallengeLedger.of(v).award("hammer");
    if (victim.hammerBy?.includes(v.id) && !tracker.unlocked.includes("arm")) {
      const types = (tracker.memory.hammerTypes ??= []);
      if (types.includes(victim.giant)) return;
      types.push(victim.giant);
      ChallengeLedger.of(v).progress("arm", types.length);
    }
  }

  static #riskyLoot(v, node) {
    return (
      node.deposit === undefined &&
      v.villages.some(
        (other) =>
          FieldChallengeTracker.#enemy(v, other) &&
          VillageHull.distance(other.base, node) <= NEAR_CORE,
      )
    );
  }

  pickup(worker, node) {
    const v = this.#village;
    if (node.coreLoot && node.coreSourceId != null)
      CargoChallengeMark.of(worker).recordOrigin(node);
    const tracker = ChallengeLedger.view(v);
    if (
      tracker &&
      !tracker.unlocked.includes("wire") &&
      FieldChallengeTracker.#riskyLoot(v, node)
    )
      CargoChallengeMark.of(worker).markRisk();
  }

  delivery(source) {
    const v = this.#village;
    const tracker = ChallengeLedger.view(v);
    if (!tracker || !(v.base.hp > 0)) return;
    if (
      source.riskyPickup &&
      source.type === "worker" &&
      source.hp > 0 &&
      VillageHull.distance(v.base, source) <= 35
    )
      ChallengeLedger.of(v).award("wire");
    if (
      !source.coreLoot ||
      source.coreSourceId == null ||
      source.coreWinnerId !== v.base.villageId ||
      tracker.unlocked.includes("magnet")
    )
      return;
    const ids = (tracker.memory.cores ??= []);
    if (!ids.includes(source.coreSourceId)) {
      ids.push(source.coreSourceId);
      ChallengeLedger.of(v).progress("magnet", ids.length);
    }
  }

  reset() {
    const v = this.#village;
    const memory = ChallengeLedger.view(v)?.memory;
    if (!memory) return;
    delete memory.recovery;
    delete memory.sieges;
    delete memory.meleeGiants;
  }
}

export class FieldChallengeContract {
  static #natural(n) {
    return Number.isSafeInteger(n) && n >= 0;
  }

  static #validList(list, max, test) {
    return (
      list === undefined ||
      (Array.isArray(list) && list.length <= max && list.every(test))
    );
  }

  static memory(m) {
    return (
      !!m &&
      (m.recovery === undefined || m.recovery === true) &&
      FieldChallengeContract.#validList(
        m.sieges,
        RECENT,
        (s) =>
          s &&
          FieldChallengeContract.#natural(s.id) &&
          FieldChallengeContract.#natural(s.ms) &&
          FieldChallengeContract.#natural(s.losses),
      ) &&
      FieldChallengeContract.#validList(
        m.meleeGiants,
        2,
        FieldChallengeContract.#natural,
      ) &&
      FieldChallengeContract.#validList(
        m.cores,
        2,
        FieldChallengeContract.#natural,
      ) &&
      FieldChallengeContract.#validList(
        m.hammerTypes,
        3,
        FieldChallengeContract.#natural,
      )
    );
  }

  static cargo(item) {
    if (
      item.riskyPickup !== undefined &&
      (item.riskyPickup !== true || item.type !== "worker" || !(item.carry > 0))
    )
      return false;
    if (item.coreSourceId == null && item.coreWinnerId == null) return true;
    return (
      item.coreLoot === true &&
      FieldChallengeContract.#natural(item.coreSourceId) &&
      FieldChallengeContract.#natural(item.coreWinnerId)
    );
  }
}

export class CargoChallengeMark {
  static #owners = new WeakMap();
  #worker;
  constructor(worker) {
    this.#worker = worker;
  }
  static of(worker) {
    let owner = this.#owners.get(worker);
    if (!owner) {
      owner = new CargoChallengeMark(worker);
      this.#owners.set(worker, owner);
    }
    return owner;
  }
  // Only real loot collected in the danger area qualifies. A mine never does.
  // Dropping a crate retains its source and victor, but ends this rescue attempt.
  static origin(source) {
    return !source.coreLoot || source.coreSourceId == null
      ? {}
      : {
          coreSourceId: source.coreSourceId,
          coreWinnerId: source.coreWinnerId,
        };
  }
  recordOrigin(node) {
    Object.assign(this.#worker, CargoChallengeMark.origin(node));
  }
  markRisk() {
    this.#worker.riskyPickup = true;
  }
  clear() {
    delete this.#worker.coreSourceId;
    delete this.#worker.coreWinnerId;
    delete this.#worker.riskyPickup;
  }
}
