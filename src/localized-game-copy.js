import { CONFIG, CORE_REPAIR_COST, MAX_VILLAGE_UNITS, engineActive } from '@game/sim';
import { MachineMount } from './machine-slots.js';
import { ResourcePanel } from './resource-panel.js';

const englishNames = {
    worker: 'Worker',
    melee: 'Melee',
    ranged: 'Ranged',
    shield: 'Shield unit',
    artillery: 'Artillery',
    piercer: 'Piercer',
    charger: 'Charger',
    electric: 'Shock unit',
    bomber: 'Bomber',
    repairUnit: 'Repair unit',
    core: 'Village core',
    generator: 'Capacitor station',
    barracks: 'Barracks',
    shieldHall: 'Shield barracks',
    range: 'Range',
    piercerHall: 'Piercer range',
    socket: 'Diode',
    repairHall: 'Medics',
    artilleryHall: 'Mortars',
    electricHall: 'Shock hall',
    chargerHall: 'Chargers',
    bomberHall: 'Bombers',
    orbit: 'Orbital rotor',
    capacitorTurret: 'Mortar',
    missileTurret: 'Homing missiles',
    coilTurret: 'Coil tower',
    engine: 'Overclock engine',
    radar: 'Radar',
    magnet: 'Magnetic collector',
    ram: 'Ram',
    boost: 'Thruster',
    saw: 'Flat saw',
    vertical: 'Vert. saw',
    flip: 'Flipper',
    wire: 'Tow cable',
    bar: 'Spin bar',
    drum: 'Drum',
    hammer: 'Hammer',
    claw: 'Claw',
    crusher: 'Crusher',
    arm: 'Punch arm',
    ring: 'Spinner',
};

const englishDescriptions = {
    socket: 'Targets enemies with the least HP left.',
    worker: 'Mines parts and brings them back to the village.',
    melee: 'Closes in to hold the frontline.',
    ranged: 'Supports the frontline with ranged pulses.',
    shield: 'Absorbs heavy hits on the frontline.',
    artillery: 'Lobs a shell that pushes units away from the marked impact.',
    piercer: 'Takes aim and fires through a line of enemies.',
    charger: 'Charges into contact and pushes back the enemy frontline.',
    bomber: 'Leaps into the fight and ignites on landing. Explosions damage enemies and push nearby units.',
    electric: 'Chains a shock between nearby enemies.',
    repairUnit: 'Uses power to repair damaged allies and the core.',
    orbit: 'Orbiting orbs knock back nearby enemies.',
    capacitorTurret: 'Marks a crowd and fires at the ground. Moving enemies can dodge.',
    missileTurret: 'Homing missiles split between enemies and burst on impact.',
    coilTurret: 'Chain lightning slows enemies.',
    ram: 'Drive into enemies to ram them.',
    boost: 'Gives the village a burst of speed while moving.',
    saw: 'Slices across the front of the village.',
    vertical: 'A vertical blade strikes enemies from below.',
    flip: 'Flips nearby enemies over the front plate.',
    wire: 'Pulls in a soldier or reels your village toward an enemy village.',
    bar: 'Sweeps nearby enemies away with a spinning bar.',
    drum: 'A rotating drum strikes the front line.',
    hammer: 'Slams the ground to hit a group of enemies.',
    claw: 'Clamps down on multiple enemies at once.',
    crusher: 'Crushes a single target between its jaws.',
    arm: 'Punches the ground to hit nearby enemies.',
    ring: 'Hits enemies around the village.',
};

const EN_BOARD_NAMES = [
    'Emerald circuits',
    'Memory gardens',
    'Golden processor',
    'Copper plains',
    'Capacitor field',
    'Power district',
];

const SOCKET_LABELS = {
    socket: ['다이오드', 'Diode'],
    generator: ['발전소', 'Station'],
    capacitorTurret: ['포격포', 'Mortar'],
    missileTurret: ['미사일', 'Missiles'],
    coilTurret: ['코일탑', 'Coil'],
    radar: ['레이더', 'Radar'],
    engine: ['엔진', 'Engine'],
    magnet: ['회수기', 'Magnet'],
};

export class LocalizedGameCopy {
    #settings;
    constructor(settings) {
        this.#settings = settings;
    }
    tr(ko, en) {
        return this.#settings.language === 'en' ? en : ko;
    }
    static isBarracks(type) {
        return Boolean(CONFIG.buildings[type]?.squad);
    }
    static blockOf(type) {
        return LocalizedGameCopy.isBarracks(type) ? 'barracks' : 'socket';
    }
    static joinStatus(...items) {
        return items.filter(Boolean).join(' · ');
    }
    socketLabel(type) {
        const labels = SOCKET_LABELS[type];
        return labels ? this.tr(...labels) : this.nameFor(type, CONFIG.buildings[type]);
    }
    blockLabel(type) {
        return type === 'socket' ? this.tr('소켓', 'Socket') : this.nameFor(type, CONFIG.buildings[type]);
    }

    unitName(type) {
        return this.tr(CONFIG.units[type].name, englishNames[type === 'repair' ? 'repairUnit' : type]);
    }

    nameFor(id, def) {
        return this.tr(def.name, englishNames[id] || def.name);
    }

    descFor(id, def) {
        if (id === 'generator')
            return this.tr(
                `전류 +${def.powerPerSecond}/초 · 최대 전류 +${def.storageCapacity}`,
                `+${def.powerPerSecond} power/s · +${def.storageCapacity} storage`,
            );
        if (id === 'engine')
            return this.tr(
                `연속 이동 ${def.rampMs / 1000}초에 ×${def.speedMultiplier} · 최대 전류 ${def.energyPerSecond}/초`,
                `Reach ×${def.speedMultiplier} in ${def.rampMs / 1000}s · Up to ${def.energyPerSecond} power/s while moving`,
            );
        if (def.squad && this.#settings.language === 'en') {
            const { type, capacity } = def.squad;
            return `${this.unitName(type)} · Up to ${capacity} · ${this.squadBenefit(def.squad)}`;
        }
        return this.tr(def.description, englishDescriptions[id] || def.description);
    }

    squadBenefit(squad) {
        return this.tr(
            CONFIG.units[squad.type].description,
            englishDescriptions[squad.type === 'repair' ? 'repairUnit' : squad.type],
        );
    }

    facilityEffect(type, localRadar) {
        const def = CONFIG.buildings[type];
        if (type === 'radar' && !localRadar)
            return this.tr(
                `${def.scanIntervalMs / 1000}초마다 전류 ${def.energyPerScan} · 기판의 광맥·마을과 반경 ${def.scanRadius.toLocaleString()}의 적 탐지`,
                `${def.energyPerScan} power every ${def.scanIntervalMs / 1000}s · Deposits and villages on this board, enemies within ${def.scanRadius.toLocaleString()}`,
            );
        if (type === 'radar')
            return this.tr(
                `${def.scanIntervalMs / 1000}초마다 전류 ${def.energyPerScan} · 반경 ${def.scanRadius.toLocaleString()}의 광맥·적·거점·충전소·포털 탐지`,
                `${def.energyPerScan} power every ${def.scanIntervalMs / 1000}s · Deposits, enemies, gates, pads and portals within ${def.scanRadius.toLocaleString()}`,
            );
        if (type === 'magnet')
            return this.tr(
                `반경 ${def.pickupRange} · 초당 최대 ${1000 / def.pickupIntervalMs}개 · 회수당 전류 ${def.energyPerPickup}`,
                `Range ${def.pickupRange} · Up to ${1000 / def.pickupIntervalMs}/s · ${def.energyPerPickup} power per pickup`,
            );
        return this.descFor(type, def);
    }

    utilityStatus(building, state, paused, boardId) {
        if (paused) return this.tr('일시정지', 'Paused');
        const def = CONFIG.buildings[building.type];
        if (def.machine) return this.slotLabel(building.type) + this.tr(' 장착', ' equipped');
        const low = this.tr('전류 부족', 'Low power');
        if (building.type === 'radar') {
            if (building.scan?.boardId !== boardId()) return this.tr('탐지 대기', 'Awaiting scan');
            const ageMs = (state.tick - building.scan.tick) * CONFIG.timing.simulationStepMs;
            return ageMs >= def.scanIntervalMs ? this.tr('탐지 지연', 'Scan delayed') : this.tr('탐지 중', 'Scanning');
        }
        if (building.type === 'engine') {
            if (engineActive(state)) {
                const boost = 1 + (def.speedMultiplier - 1) * state.base.overclock;
                return this.tr('가속 중', 'Boosting') + ' ×' + boost.toFixed(2);
            }
            return state.base.moving ? low : this.tr('정지 중', 'Idle');
        }
        return state.resources.energy < def.energyPerPickup ? low : this.tr('자동 회수', 'Collecting');
    }

    slotLabel(type) {
        switch (MachineMount.slot(type)) {
            case 'rear':
                return this.tr('후면', 'Rear');
            case 'rim':
                return this.tr('외곽', 'Rim');
            default:
                return this.tr('전면', 'Front');
        }
    }

    turretStatsText(weapon) {
        const powerRate = (rate) => ResourcePanel.rate(rate, (ko, en) => this.tr(ko, en));
        if (weapon.kind === 'orbit')
            return this.tr(
                '외곽 ' +
                    weapon.range +
                    ' 이내 자동 추적 · 충격량 비례 피해 · 고속 전류 ' +
                    powerRate((weapon.energy * 1000) / weapon.intervalMs),
                'Tracks within ' +
                    weapon.range +
                    ' of deck · Impact damage · Boost ' +
                    powerRate((weapon.energy * 1000) / weapon.intervalMs),
            );
        const damage = weapon.damage.toLocaleString(this.#settings.language, { maximumFractionDigits: 2 });
        const range = weapon.minRange ? weapon.minRange + '–' + weapon.range : weapon.range;
        const interval =
            weapon.intervalMs % 1000 === 0 ? weapon.intervalMs / 1000 + this.tr('초', 's') : weapon.intervalMs + 'ms';
        const volley = weapon.kind === 'swarm';
        const hit =
            damage +
            (volley ? '×' + weapon.count : '') +
            (weapon.splashRadius ? this.tr(' · 반경 ', ' · Radius ') + weapon.splashRadius : '');
        return this.tr(
            '사거리 ' +
                range +
                ' · 피해 ' +
                hit +
                ' · ' +
                interval +
                ' 간격 · ' +
                (volley ? '일제' : '발당') +
                ' 전류 ' +
                weapon.energy,
            'Range ' +
                range +
                ' · ' +
                hit +
                ' dmg · ' +
                interval +
                ' · ' +
                weapon.energy +
                ' power/' +
                (volley ? 'volley' : 'shot'),
        );
    }

    buildCheckReason(check, state) {
        if (check.code === 'mount')
            return this.tr('전면 사용 중 · ', 'Front busy · ') + this.socketLabel(check.mounted);
        if (check.code === 'unique') {
            const label = this.socketLabel(check.chain.type);
            return this.tr(
                label + ' 보유 중 · 공사 중 포함 1개만 가능',
                'Only one ' + label + ' per village, including construction.',
            );
        }
        if (check.code === 'parts') {
            const label =
                check.chain && !LocalizedGameCopy.isBarracks(check.chain.type)
                    ? this.socketLabel(check.chain.type) + ' · '
                    : '';
            const short = Math.max(0, Math.ceil(check.cost.parts - state.resources.parts));
            return (
                label +
                this.tr(
                    '부품 ' + check.cost.parts + ' 필요 · ' + short + ' 부족',
                    'Costs ' + check.cost.parts + ' parts · Need ' + short + ' more',
                )
            );
        }
        if (this.#settings.language === 'ko') return check.reason;
        switch (check.code) {
            case 'bounds':
                return 'The entire facility needs to fit on the grid.';
            case 'occupied':
                return 'This space overlaps another facility.';
            case 'capacity':
                return `Troop capacity is already ${MAX_VILLAGE_UNITS} or more. Other facilities can still be built.`;
            case 'connect':
                return 'Separate single cells from matching groups.';
            case 'target':
                return 'Choose a different cell.';
            case 'no-layout':
            case 'radar-lesson':
                return check.reason;
            default:
                return 'This facility cannot be placed.';
        }
    }

    #eventCodeEnglish(event) {
        if (event.code === 'repair-cost')
            return `Repair needs ${CORE_REPAIR_COST.parts} parts and ${CORE_REPAIR_COST.energy} power.`;
        if (event.code === 'unique') return 'Only one ' + this.socketLabel(event.buildingType) + ' per village.';
        if (event.type === 'move-recovery') return 'Making room to turn.';
        if (event.code === 'move-route-blocked' && event.turnRecoveryExhausted)
            return 'No way out. Choose a different destination.';
    }

    #constructionEventEnglish(event) {
        if (event.type === 'build' && event.villageExpanded)
            return `Village Lv.${event.level} · +${event.addedCells} cells`;
        if (event.type === 'build')
            return (
                this.nameFor(event.buildingType, CONFIG.buildings[event.buildingType]) +
                (event.complete ? ' · Complete' : ' · Building')
            );
        if (event.type === 'demolish')
            return (
                this.nameFor(event.buildingType, CONFIG.buildings[event.buildingType]) +
                ' demolished · +' +
                event.refund.parts +
                ' parts'
            );
    }

    eventEnglish(event) {
        const code = this.#eventCodeEnglish(event);
        if (code !== undefined) return code;
        const construction = this.#constructionEventEnglish(event);
        if (construction !== undefined) return construction;
        if (event.type === 'repair') return 'Core repaired.';
        if (event.type === 'portal') return 'Arrived in ' + this.boardName(CONFIG.boards[event.board]);
        if (event.type === 'unlock' && event.worldOpened)
            return 'Training complete. Explore the world through portals!';
        if (event.type === 'unlock')
            return event.regionCleared ? 'Regional stronghold defeated.' : 'A new circuit is open!';
        if (event.type === 'moveFacility') return 'Facility repositioned.';
        if (event.type === 'rebuild')
            return event.protectionSeconds
                ? `Village rebuilt · Core protected for ${event.protectionSeconds}s`
                : 'Village rebuilt.';
        if (event.type === 'warning' && event.text?.startsWith('일꾼이 없어'))
            return 'No workers left. A new worker is on the way.';
        return event.text;
    }

    boardName(board) {
        return this.tr(board.name, EN_BOARD_NAMES[board.id]);
    }

    gateReward(target) {
        return target.loot > 0
            ? this.tr(`부품 ${target.loot} 드롭`, `Drops ${target.loot} parts`)
            : this.tr('지역 목표', 'Regional goal');
    }

    battleSource(type) {
        if (Object.hasOwn(CONFIG.units, type)) return this.unitName(type);
        if (Object.hasOwn(CONFIG.buildings, type)) return this.nameFor(type, CONFIG.buildings[type]);
        return this.tr('적 시설', 'Enemy facility');
    }
}
