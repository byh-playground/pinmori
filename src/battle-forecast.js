import { CONFIG, applyCommand, createBattleWorld, stepGame } from './sim.js';
import { MachineApproach } from './machine-tactics.js';
import { CombatPower } from './combat-power.js';

export const BATTLE_HORIZON_MS = 15000;

// Only whitelisted observations cross the Worker boundary.
export class DeckObservation {
    static #placement({ type, col, row, cells }) {
        return { type, col, row, ...(cells && { cells: cells.map(({ col, row }) => ({ col, row })) }) };
    }
    static scanned({ cols, rows, layout }) {
        return { cols, rows, buildings: layout.map(DeckObservation.#placement) };
    }
    static observed(v, units, own = false) {
        const { cols, rows, hp, maxHp } = v.base;
        const groups = new Map();
        for (const unit of units) {
            if (unit.hp <= 0 || unit.villageId !== (v.id ?? 0)) continue;
            const id = unit.buildingId;
            if (!groups.has(id)) groups.set(id, { count: 0, health: 0, level: 1 });
            const group = groups.get(id);
            group.count++;
            group.health += unit.hp / unit.maxHp;
            group.level = unit.level ?? 1;
        }
        const buildings = v.buildings.filter(b => b.progress === 1).map(b => {
            const cell = this.#placement(b);
            const def = CONFIG.buildings[b.type];
            if (def.squad || def.workers) {
                const group = groups.get(b.id);
                cell.count = group?.count ?? 0;
                if (group) {
                    cell.hpRatio = group.health / group.count;
                    cell.level = group.level;
                }
            }
            return cell;
        });
        // A non-consuming deck must not change its forecast just because idle
        // generation would emit a different number of cosmetic energy events.
        const drawsPower = buildings.some(({ type }) => {
            const def = CONFIG.buildings[type];
            return def.weapon?.energy || def.energyPerSecond || (def.squad && CONFIG.units[def.squad.type].heal?.energy);
        });
        return { cols, rows, hp, maxHp, buildings, ...(own && drawsPower && { energy: v.resources.energy }) };
    }
}

export class ForecastBattle {
    #world; #initial;
    get world() { return this.#world; }
    step() { stepGame(this.#world); }
    static #strength(world, v) {
        return CombatPower.ofVillage(v, world.units.filter(u => u.villageId === v.id)).current;
    }
    static #approach(village, rival) {
        if (!village.buildings.some(b => CONFIG.buildings[b.type].machine)) return;
        const point = MachineApproach.target(village, {
            cores: [{ target: rival.base, village: rival }],
            enemies: village.units.filter(u => u.villageId === rival.id),
            allowed: () => true,
            sees: () => true,
        }, rival.base);
        if (point) applyCommand(village, { type: 'move', x: point.x, y: point.y });
    }
    constructor(scenario) {
        const world = createBattleWorld(scenario);
        const [a,b] = world.villages;
        ForecastBattle.#approach(a, b);
        ForecastBattle.#approach(b, a);
        this.#world = world;
        this.#initial = [ForecastBattle.#strength(world, a), ForecastBattle.#strength(world, b)];
    }
    result() {
        const world = this.#world, initial = this.#initial;
        const [a,b] = world.villages;
        const health = [a,b].map(v => v.base.hp / v.base.maxHp);
        const forces = [ForecastBattle.#strength(world,a), ForecastBattle.#strength(world,b)];
        const margin = (forces[0] - forces[1]) / Math.max(1, ...initial);
        const core = health[0] - health[1];
        let verdict = 'uncertain';
        if (health[0] <= 0 || health[1] <= 0) {
            if (health[0] !== health[1]) verdict = health[0] > health[1] ? 'favorable' : 'unfavorable';
        } else if ((core < -0.35 && margin < 0.1) || (margin < -0.3 && core < 0.1)) {
            verdict = 'unfavorable';
        } else if (core > 0.1 && margin > 0.3) {
            verdict = 'favorable';
        }
        return { verdict, ticks: world.tick, health, forces, margin, core };
    }
    run() {
        const world = this.#world;
        while (world.status === 'playing' && world.elapsedMs < BATTLE_HORIZON_MS) {
            this.step();
            if (world.elapsedMs % 1000 === 0 && world.elapsedMs >= 5000) {
                const [a,b] = world.villages;
                const gap = a.base.hp / a.base.maxHp - b.base.hp / b.base.maxHp;
                if (Math.abs(gap) > 0.7) {
                    const result = this.result();
                    if (result.verdict !== 'uncertain') return result;
                }
            }
        }
        return this.result();
    }
}
