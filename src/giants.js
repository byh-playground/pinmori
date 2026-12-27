// Keys are the original concept-sheet numbers. A giant is its own species:
// body, HP, speed, loot and mass are authored here, never derived from the
// troop role it happens to share an engine body with. The role only picks
// which articulated model family and idle motion the renderer uses.
// Stats are level-1 values; unit level multiplies HP and loot like troops.
//
// One growth table sizes every giant (0.74.11: bodies doubled; 0.74.23:
// doubled again, HP doubled with them). Species values below stay authored
// at the original scale and the factory applies these factors, so each
// species keeps its own proportions. Attack reach grows less than the body
// and warnings lengthen, so a telegraph a squad could walk out of before is
// still escapable; speed is unchanged because a bigger body at the same
// speed already pressures more. Loot total is unchanged by the second
// growth: it drops as one indivisible crate like a village core.
export const GIANT_SIZE = Object.freeze({
    body: 4, // visual model scale and collision radius
    hp: 3.5,
    loot: 1.75,
    mass: 9,
    reach: 1.5, // pattern radius, range and line width (unchanged: already covers the body)
    impulse: 1.25,
    warningMs: 400, // flat addition, keeps warnings on the 100ms tick
});
const strikeTime = { plow:300, skitter:300, pincer:300, wings:400, pound:300, wreck:600, press:400, drill:300, solder:300 };
export class GiantSpecies {
    static define(role, name, en, skill, stats, id, shape, radius, range, warningMs, cooldownMs, impulse, options) {
        const scaled = {
            hp: Math.round(stats.hp * GIANT_SIZE.hp),
            speed: stats.speed,
            radius: stats.radius * GIANT_SIZE.body,
            loot: Math.round(stats.loot * GIANT_SIZE.loot),
            mass: stats.mass * GIANT_SIZE.mass,
        };
        const patternOptions = { ...options };
        if (patternOptions.width) patternOptions.width *= GIANT_SIZE.reach;
        return Object.freeze({
            role, name, en, skill, ...scaled,
            pattern: Object.freeze({ id, shape,
                radius: radius * GIANT_SIZE.reach, range: range * GIANT_SIZE.reach,
                warningMs: warningMs + GIANT_SIZE.warningMs, cooldownMs,
                impulse: impulse * GIANT_SIZE.impulse, ...patternOptions,
                ...(strikeTime[id] && { activeMs:strikeTime[id], recoveryMs:200 }) }),
        });
    }
    static id(unit) { return unit.giant; }
    static of(unit) { return GIANTS[unit.giant]; }
}
export const GIANTS = Object.freeze({
    1: GiantSpecies.define('melee', '불도저 딱정벌레', 'Dozer Beetle', '전면 밀기',
        { hp: 1100, speed: 140, radius: 22, loot: 120, mass: 6 },
        'plow', 'contact', 110, 110, 800, 1400, 275,
        { force: 'forward', lift: 0.25, drive: 200 }),
    2: GiantSpecies.define('shield', '축전지 개구리', 'Capacitor Frog', '용수철 반동',
        { hp: 2400, speed: 105, radius: 26, loot: 150, mass: 10 },
        'spring', 'burst', 172, 125, 1000, 1800, 320,
        { lift: 1, hop: 230 }),
    3: GiantSpecies.define('shield', '자석 대장', 'Magnet Chief', '자기 흡인',
        { hp: 3000, speed: 95, radius: 28, loot: 200, mass: 12 },
        'magnet', 'burst', 235, 195, 1000, 1500, 185,
        { force: 'pull', lift: 0 }),
    4: GiantSpecies.define('electric', 'LED 해파리', 'LED Jellyfish', '방전 그물',
        { hp: 850, speed: 115, radius: 24, loot: 140, mass: 5 },
        'strobe', 'burst', 190, 165, 800, 1150, 120,
        { slowMs: 1200, lift: 0 }),
    5: GiantSpecies.define('charger', '칩 지네', 'Chip Centipede', '다리 휩쓸기',
        { hp: 4600, speed: 130, radius: 30, loot: 260, mass: 14 },
        'skitter', 'contact', 115, 115, 900, 1600, 205,
        { force: 'split', lift: 0.3 }),
    6: GiantSpecies.define('melee', '니퍼 게', 'Nipper Crab', '협공 집게',
        { hp: 1000, speed: 150, radius: 20, loot: 110, mass: 5 },
        'pincer', 'contact', 110, 110, 800, 1300, 185,
        { force: 'pinch', lift: 0 }),
    7: GiantSpecies.define('ranged', '냉각 팬', 'Cooling Fan', '돌풍',
        { hp: 900, speed: 100, radius: 26, loot: 160, mass: 8 },
        'gust', 'fan', 318, 282, 1100, 1800, 295,
        { halfAngle: Math.PI / 5, force: 'forward', lift: 0.5 }),
    9: GiantSpecies.define('piercer', '회로 가오리', 'Circuit Ray', '날개 가르기',
        { hp: 950, speed: 145, radius: 24, loot: 170, mass: 6 },
        'wings', 'contact', 130, 130, 1000, 1700, 205,
        { force: 'split', lift: 0.75, drive: 150 }),
    10: GiantSpecies.define('melee', '피스톤 고릴라', 'Piston Gorilla', '양주먹 강타',
        { hp: 1600, speed: 125, radius: 26, loot: 180, mass: 10 },
        'pound', 'contact', 130, 130, 900, 1200, 355,
        { lift: 1 }),
    11: GiantSpecies.define('artillery', '철구 크레인', 'Wrecking Crane', '철구 회전',
        { hp: 1800, speed: 90, radius: 28, loot: 220, mass: 12 },
        'wreck', 'contact', 195, 195, 1200, 1800, 285,
        { force: 'swing', lift: 0.65 }),
    12: GiantSpecies.define('electric', '코일 달팽이', 'Coil Snail', '유도 소용돌이',
        { hp: 1300, speed: 85, radius: 24, loot: 170, mass: 9 },
        'coil', 'mark', 120, 260, 1100, 1500, 165,
        { force: 'pull', slowMs: 800, lift: 0 }),
    13: GiantSpecies.define('artillery', '로켓 워커', 'Rocket Walker', '집중 폭격',
        { hp: 1200, speed: 95, radius: 26, loot: 240, mass: 10 },
        'salvo', 'mark', 134, 580, 1400, 2150, 285,
        { lift: 0.7 }),
    15: GiantSpecies.define('shield', '가시 롤러', 'Spiked Roller', '가시 압연',
        { hp: 2800, speed: 120, radius: 24, loot: 190, mass: 11 },
        'press', 'contact', 110, 110, 900, 1600, 260,
        { force: 'forward', slowMs: 900, lift: 0, drive: 130 }),
    17: GiantSpecies.define('piercer', '드릴 딱따구리', 'Drill Bird', '드릴 관통',
        { hp: 1050, speed: 155, radius: 22, loot: 180, mass: 6 },
        'drill', 'contact', 150, 150, 1000, 1500, 340,
        { force: 'forward', lift: 0.4, drive: 180 }),
    18: GiantSpecies.define('bomber', '로켓 꿀벌', 'Rocket Bee', '후퇴 사격',
        { hp: 700, speed: 170, radius: 20, loot: 150, mass: 4 },
        'sting', 'line', 385, 360, 700, 1400, 190,
        { width: 32, force: 'forward', lift: 0.3, drive: -165 }),
    19: GiantSpecies.define('ranged', '인두 전갈', 'Solder Scorpion', '인두 찍기',
        { hp: 1150, speed: 135, radius: 22, loot: 160, mass: 6 },
        'solder', 'contact', 135, 135, 800, 1100, 230,
        { lift: 0.2, slowMs: 1100 }),
});

// Habitat roster per board. Every species owns a fixed home on the first
// four boards; the last two boards repeat the heavy species at a higher
// level. Board 0 opens with the weakest species so a first hunt is readable.
export const GIANT_HABITATS = Object.freeze([
    Object.freeze([6, 1, 4, 2]),
    Object.freeze([7, 19, 10, 12]),
    Object.freeze([9, 11, 15, 18]),
    Object.freeze([3, 5, 17, 13]),
    Object.freeze([4, 7, 11, 3]),
    Object.freeze([13, 5, 10, 15]),
]);
export const GIANT_BOARD_LEVEL = Object.freeze([1, 2, 2, 2, 3, 3]);

// The species is stored on the unit at spawn (unit.giant) so sleep, region
// hand-off, respawn and radar all agree on which giant this is.
export const { id: giantId, of: giantOf } = GiantSpecies;
