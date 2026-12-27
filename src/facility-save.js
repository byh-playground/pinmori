import { DeckSave } from './deck-save.js';
import { CONFIG, TIME, TURRET_PROJECTILE, FP } from './expedition-config.js';
import { MachineMount } from './machine-slots.js';
import { UnitDefinition } from './unit-definition.js';
import { FacilityRecipe } from './rect-build.js';
import { SaveNumbers } from './save-numbers.js';
import { surveyedDeposits, RADAR_LIMITS, inScanRange } from './radar.js';
import { OPEN_WORLD } from './world-ecology.js';
import { rulesOf } from './mode-rules.js';
import { VillageIdentity } from './village-identity.js';
import { CampaignBoards } from './board-runtime.js';
import { SETTLEMENT_STYLES, SettlementProfile } from './settlement-profile.js';
import { DeckShape } from './deck-shape.js';
import { GIANTS } from './giants.js';
import { VILLAGE_CELL } from './village-footprint.js';

export class FacilitySave {
    static layout(village, scanned = false) {
        const { base, buildings } = village;
        if (!DeckSave.grid(base, true) || !Array.isArray(buildings) ||
            buildings.length > base.cols * base.rows)
            throw new Error('저장된 시설 목록이 잘못되었습니다.');
        const occupied = new Set();
        const unique = new Set();
        const mounts = new Set();
        let coreCount = 0;
        function claim(col, row) {
            if (col < 0 || row < 0 || col >= base.cols || row >= base.rows)
                throw new Error('저장된 시설이 마을 밖에 있습니다.');
            const key = row * base.cols + col;
            if (occupied.has(key)) throw new Error('저장된 시설끼리 겹칩니다.');
            occupied.add(key);
        }
        for (const building of buildings) {
            if (!building || !Object.hasOwn(CONFIG.buildings, building.type))
                throw new Error('저장된 시설 정보가 잘못되었습니다.');
            const def = CONFIG.buildings[building.type];
            if (building.contacts !== undefined && (
                !(def.machine?.rotor || building.type === 'ram') || !Array.isArray(building.contacts) ||
                building.contacts.length > def.machine.hits || !building.contacts.every(id => Number.isSafeInteger(id) && id >= 0) ||
                new Set(building.contacts).size !== building.contacts.length
            )) throw new Error('Invalid machine contacts');
            if (def.machine) {
                const slot = MachineMount.slot(building.type);
                if (mounts.has(slot)) throw new Error('기계 장착 위치가 겹칩니다.');
                mounts.add(slot);
            }
            if (def.unique) {
                if (unique.has(building.type)) throw new Error('마을에 같은 특수 시설이 두 곳 이상 있습니다.');
                unique.add(building.type);
            }
            const { col, row, w, h, cells } = building;
            if (Object.hasOwn(building, 'open')) throw new Error('사용하지 않는 건물 연결 상태입니다.');
            if (!Number.isSafeInteger(col) || !Number.isSafeInteger(row) || w !== def.w || h !== def.h)
                throw new Error('저장된 시설 배치가 잘못되었습니다.');
            if (building.type === 'core') {
                coreCount++;
                if (building.progress !== 1 || (!scanned && !UnitDefinition.squad(building)))
                    throw new Error('저장된 코어의 일꾼 정보가 잘못되었습니다.');
            }
            if (building.type !== 'core') {
                if (!scanned && !def.squad &&
                    (building.invested?.parts !== def.cost.parts || building.invested?.energy !== def.cost.energy))
                    throw new Error('저장된 시설 누적 비용이 잘못되었습니다.');
                if (!scanned && def.squad &&
                    (building.invested?.parts > def.cost.parts || building.invested?.energy !== def.cost.energy))
                    throw new Error('저장된 병영 누적 비용이 잘못되었습니다.');
                if (!FacilityRecipe.fits(building.type, cells))
                    throw new Error('저장된 시설 모양이 잘못되었습니다.');
                for (const cell of cells) claim(col + cell.col, row + cell.row);
            } else {
                if (cells !== undefined)
                    throw new Error('연결할 수 없는 시설에 블록 정보가 있습니다.');
                for (let dx = 0; dx < w; dx++)
                    for (let dy = 0; dy < h; dy++) claim(col + dx, row + dy);
            }
        }
        if (coreCount !== 1) throw new Error('마을마다 코어가 하나 필요합니다.');
        if (base.overclock !== undefined) {
            SaveNumbers.finite(base.overclock, 'base.overclock', 0, 1);
            if (base.overclock > 0 && !buildings.some(b => b.type === 'engine' && b.progress === 1))
                throw new Error('가속 중인 마을에 완공된 엔진이 없습니다.');
        }
    }
    static state(building) {
        const def = CONFIG.buildings[building.type];
        SaveNumbers.remaining(building.buildRemaining, 'building.buildRemaining', def.buildMs);
        const progress = TIME.done(building.buildRemaining)
            ? 1 : 1 - TIME.remainingMs(building.buildRemaining) / def.buildMs;
        if (building.progress !== progress) throw new Error('저장된 건설 진행률이 잘못되었습니다.');
        if (!['parts', 'energy'].every(key =>
            Number.isSafeInteger(building.invested?.[key]) && building.invested[key] >= 0))
            throw new Error('저장된 시설 투자 비용이 잘못되었습니다.');
        if (Object.hasOwn(building, 'level')) throw new Error('저장된 시설 형식이 잘못되었습니다.');
        if (building.rosterCap !== undefined) {
            const squad = def.squad ?? def.workers;
            if (!squad || !Number.isSafeInteger(building.rosterCap) ||
                building.rosterCap < 1 || building.rosterCap > squad.capacity)
                throw new Error('저장된 시설 편성 상한이 잘못되었습니다.');
        }
        const { weapon } = building;
        if (!def.weapon) {
            if (weapon !== undefined) throw new Error('포탑이 아닌 시설에 발사 정보가 있습니다.');
            return;
        }
        if (!Number.isInteger(weapon?.fireAcc) || (progress < 1 && weapon.fireAcc !== 0))
            throw new Error('저장된 포탑 정보가 잘못되었습니다.');
        SaveNumbers.finite(weapon.fireAcc, 'building.weapon.fireAcc', 0,
            TIME.start(def.weapon.intervalMs) + TIME.start(1000) / CONFIG.tickRate - 1);
        SaveNumbers.finite(weapon.dir, 'building.weapon.dir', -Math.PI, Math.PI);
    }
    static scan(building, board, world, owner) {
        const { scan, nextScanTick } = building;
        if (scan === undefined && nextScanTick === undefined) return;
        const def = CONFIG.buildings[building.type];
        if (!def.scanIntervalMs || building.progress !== 1 || !Number.isSafeInteger(nextScanTick) ||
            nextScanTick < 0 || nextScanTick > world.tick + Math.ceil(def.scanIntervalMs / TIME.stepMs))
            throw new Error('저장된 레이더 주기가 잘못되었습니다.');
        if (scan === undefined) return;
        const boardId = board.boardId;
        if (!scan || scan.boardId !== boardId || !Number.isSafeInteger(scan.tick) ||
            scan.tick < 0 || scan.tick > world.tick || scan.tick >= nextScanTick)
            throw new Error('저장된 레이더 탐지 시점이 잘못되었습니다.');
        const deposits = surveyedDeposits(world, boardId, scan);
        if (!Array.isArray(scan.deposits) || scan.deposits.length !== deposits.length ||
            !Array.isArray(scan.villages) || scan.villages.length > RADAR_LIMITS.villages ||
            !Array.isArray(scan.threats) || scan.threats.length > RADAR_LIMITS.threats)
            throw new Error('저장된 레이더 신호 목록이 잘못되었습니다.');
        // The last scan survives power loss. Stock and enemy locations may be stale.
        for (const [i, reading] of scan.deposits.entries()) {
            const spot = deposits[i];
            if (!reading || reading.x !== spot.x || reading.y !== spot.y)
                throw new Error('저장된 광맥 신호가 잘못되었습니다.');
            if (reading.parts !== null || !world.multiplayer?.region)
                SaveNumbers.finite(reading.parts, 'radar.parts', 0, spot.max);
        }
        for (const point of [scan, ...scan.villages, ...scan.threats]) {
            SaveNumbers.finite(point?.x, 'radar.x', 0, OPEN_WORLD.boardSize);
            SaveNumbers.finite(point?.y, 'radar.y', 0, OPEN_WORLD.boardSize);
        }
        if (rulesOf(world).localRadar) {
            const seen = new Set();
            for (const point of scan.villages) {
                const { id, cols, rows, style, layout, villageSlot, fighting } = point;
                if (!Number.isSafeInteger(id) || id < 0 || id > world.nextId || id === owner.id ||
                    seen.has(id) || !inScanRange(scan, point) || (fighting !== undefined && fighting !== true))
                    throw new Error('저장된 레이더 마을 정보가 잘못되었습니다.');
                seen.add(id);
                if (point.identity !== undefined && (!VillageIdentity.isValid(point.identity) || villageSlot == null ||
                    point.identity.code !== VillageIdentity.create(world.seed, boardId, villageSlot, point.identity.generation).code))
                    throw new Error('저장된 마을 표식이 잘못되었습니다.');
                if (owner.villageSlot != null) {
                    SaveNumbers.finite(point.power, 'radar.power', 0, Number.MAX_SAFE_INTEGER);
                    continue;
                }
                if (villageSlot !== undefined && (!Number.isSafeInteger(villageSlot) ||
                    !CampaignBoards.definition(world, boardId).villages[villageSlot]))
                    throw new Error('저장된 레이더 관측 정보가 잘못되었습니다.');
                if (!Object.hasOwn(SETTLEMENT_STYLES, style) || !Array.isArray(layout) ||
                    !Number.isSafeInteger(cols) || !Number.isSafeInteger(rows) ||
                    layout.length > cols * rows || layout.some(b => b?.progress !== 1))
                    throw new Error('저장된 마을 정찰 정보가 잘못되었습니다.');
                const base = { cols, rows, compactGrid: true, stage: SettlementProfile.grid(DeckShape.level({cols})).stage };
                FacilitySave.layout({ base, buildings: layout }, true);
            }
        }
        if (scan.threats.some(signal => typeof signal.boss !== 'boolean' ||
            (signal.boss
                ? !GIANTS[signal.giant] || !Number.isSafeInteger(signal.habitat) ||
                    signal.habitat < 0 || signal.habitat >= 4
                : signal.giant !== undefined || signal.habitat !== undefined)))
            throw new Error('저장된 적 신호가 잘못되었습니다.');
    }
    static orbit(village, nextId) {
        const orbit = village.base.orbit;
        if (orbit === undefined) return;
        const count = village.buildings.filter(b => b.type === 'orbit' && b.progress === 1).length;
        const weapon = CONFIG.buildings.orbit.weapon;
        const orbs = count * weapon.count;
        if (!orbit || !count || !Number.isFinite(orbit.phase) || orbit.phase < 0 || orbit.phase >= 1 ||
            !Number.isFinite(orbit.clearance) || orbit.clearance < weapon.orbRadius || orbit.clearance > weapon.range ||
            (orbit.speed !== undefined && (!Number.isFinite(orbit.speed) || orbit.speed < weapon.idleSpeed || orbit.speed > weapon.activeSpeed)) ||
            (orbit.radialVelocity !== undefined && (!Number.isFinite(orbit.radialVelocity) ||
                Math.abs(orbit.radialVelocity) > (weapon.range - weapon.orbRadius) * 1000 / weapon.radiusResponseMs)) ||
            orbit.count !== orbs || typeof orbit.enemyNearby !== 'boolean' ||
            !Array.isArray(orbit.powered) || orbit.powered.length !== count ||
            orbit.powered.some(flag => typeof flag !== 'boolean') ||
            orbit.activeCount !== orbit.powered.filter(Boolean).length ||
            orbit.fast !== (orbit.activeCount > 0) || (orbit.fast && !orbit.enemyNearby) ||
            !Array.isArray(orbit.contacts) || orbit.contacts.length !== orbs)
            throw new Error('저장된 공전 상태가 잘못되었습니다.');
        for (const ids of orbit.contacts) {
            // A target may have died on this tick. Its identifier remains until separation.
            if (!Array.isArray(ids) || ids.some(id => !Number.isSafeInteger(id) || id < 0 || id > nextId) ||
                new Set(ids).size !== ids.length)
                throw new Error('저장된 공전 접촉 기록이 잘못되었습니다.');
        }
    }
    static projectile(shot, weapon, world) {
        const { kind } = weapon;
        const swarm = kind === 'swarm';
        const lob = kind === 'lob';
        if ((!swarm && !lob && kind !== 'diode') || !DeckSave.launch(shot.launchDeck) ||
            shot.special !== undefined || shot.damage !== weapon.damage || shot.radius !== TURRET_PROJECTILE.radius ||
            (shot.targetId !== null && (!Number.isSafeInteger(shot.targetId) ||
                shot.targetId < 0 || shot.targetId > world.nextId)))
            throw new Error('저장된 시설 공격 정보가 잘못되었습니다.');
        for (const key of ['x', 'y', 'tx', 'ty', 'originX', 'originY'])
            SaveNumbers.finite(shot[key], 'projectile.' + key, 0, OPEN_WORLD.boardSize);
        // A compact deck may expand between selecting the salvo and launching its last slot.
        const extra = swarm ? (weapon.count - 1) * VILLAGE_CELL.width : 0;
        SaveNumbers.finite(shot.startDistance, 'projectile.startDistance', 0, weapon.range + extra + 1 / FP);
        SaveNumbers.finite(shot.ageMs, 'projectile.ageMs', 0, Number.MAX_SAFE_INTEGER);
        if (!Number.isFinite(shot.durationMs) || shot.ageMs >= shot.durationMs)
            throw new Error('저장된 발사체 시간이 잘못되었습니다.');
        if (swarm) {
            if (!Number.isSafeInteger(shot.salvoId) || shot.salvoId <= 0 || shot.salvoId > shot.id ||
                !Number.isInteger(shot.slot) || shot.slot < 0 || shot.slot >= weapon.count ||
                shot.delayMs !== shot.slot * weapon.staggerMs ||
                shot.durationMs !== weapon.flightMs + shot.delayMs || shot.speed !== weapon.speed)
                throw new Error('저장된 유도탄 연속 발사 상태가 잘못되었습니다.');
            SaveNumbers.finite(shot.z, 'projectile.z', 0, weapon.hoverHeight);
        } else if (shot.salvoId !== undefined || shot.slot !== undefined || shot.delayMs !== undefined) {
            throw new Error('연속 발사 정보가 잘못된 발사체에 있습니다.');
        } else if (lob) {
            if (shot.targetId !== null || shot.durationMs !== weapon.flightMs || shot.speed !== 0)
                throw new Error('저장된 포격포 착탄 정보가 잘못되었습니다.');
            SaveNumbers.finite(shot.z, 'projectile.z', 0, weapon.arcHeight);
        } else if (shot.speed !== TURRET_PROJECTILE.diodeSpeed ||
            shot.durationMs !== Math.ceil(weapon.range * 1000 / shot.speed) + TURRET_PROJECTILE.flightSlackMs) {
            throw new Error('저장된 다이오드 발사체가 잘못되었습니다.');
        }
    }
    static study({ cols, rows, buildings }) {
        const base = { cols, rows, compactGrid: true, stage: SettlementProfile.grid(DeckShape.level({cols})).stage };
        const layout = buildings.map(b => {
            const { w, h } = CONFIG.buildings[b.type];
            return { ...b, w, h, progress: 1 };
        });
        FacilitySave.layout({ base, buildings: layout }, true);
    }
}
