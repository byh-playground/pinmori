// Keys are the original concept-sheet numbers. Every field unit keeps its
// existing body, HP, loot, faction and ecology assignment.
const strikeTime = { plow:300, skitter:300, pincer:300, wings:400, pound:300, wreck:600, press:400, drill:300, solder:300 };
function giant(role, name, en, skill, id, shape, radius, range, warningMs, cooldownMs, impulse, options) {
    return Object.freeze({
        role, name, en, skill,
        pattern: Object.freeze({ id, shape, radius, range, warningMs, cooldownMs, impulse, ...options,
            ...(strikeTime[id] && { activeMs:strikeTime[id], recoveryMs:200 }) }),
    });
}

export const GIANTS = Object.freeze({
    1: giant('melee', '불도저 딱정벌레', 'Dozer Beetle', '전면 밀기', 'plow', 'contact', 110, 110, 800, 1400, 275,
        { force: 'forward', lift: 0.25, drive: 200 }),
    2: giant('shield', '축전지 개구리', 'Capacitor Frog', '용수철 반동', 'spring', 'burst', 172, 125, 1000, 1800, 320,
        { lift: 1, hop: 230 }),
    3: giant('shield', '자석 대장', 'Magnet Chief', '자기 흡인', 'magnet', 'burst', 235, 195, 1000, 1500, 185,
        { force: 'pull', lift: 0 }),
    4: giant('electric', 'LED 해파리', 'LED Jellyfish', '방전 그물', 'strobe', 'burst', 190, 165, 800, 1150, 120,
        { slowMs: 1200, lift: 0 }),
    5: giant('charger', '칩 지네', 'Chip Centipede', '다리 휩쓸기', 'skitter', 'contact', 115, 115, 900, 1600, 205,
        { force: 'split', lift: 0.3 }),
    6: giant('melee', '니퍼 게', 'Nipper Crab', '협공 집게', 'pincer', 'contact', 110, 110, 800, 1300, 185,
        { force: 'pinch', lift: 0 }),
    7: giant('ranged', '냉각 팬', 'Cooling Fan', '돌풍', 'gust', 'fan', 318, 282, 1100, 1800, 295,
        { halfAngle: Math.PI / 5, force: 'forward', lift: 0.5 }),
    9: giant('piercer', '회로 가오리', 'Circuit Ray', '날개 가르기', 'wings', 'contact', 130, 130, 1000, 1700, 205,
        { force: 'split', lift: 0.75, drive: 150 }),
    10: giant('melee', '피스톤 고릴라', 'Piston Gorilla', '양주먹 강타', 'pound', 'contact', 130, 130, 900, 1200, 355,
        { lift: 1 }),
    11: giant('artillery', '철구 크레인', 'Wrecking Crane', '철구 회전', 'wreck', 'contact', 195, 195, 1200, 1800, 285,
        { force: 'swing', lift: 0.65 }),
    12: giant('electric', '코일 달팽이', 'Coil Snail', '유도 소용돌이', 'coil', 'mark', 120, 260, 1100, 1500, 165,
        { force: 'pull', slowMs: 800, lift: 0 }),
    13: giant('artillery', '로켓 워커', 'Rocket Walker', '집중 폭격', 'salvo', 'mark', 134, 580, 1400, 2150, 285,
        { lift: 0.7 }),
    15: giant('shield', '가시 롤러', 'Spiked Roller', '가시 압연', 'press', 'contact', 110, 110, 900, 1600, 260,
        { force: 'forward', slowMs: 900, lift: 0, drive: 130 }),
    17: giant('piercer', '드릴 딱따구리', 'Drill Bird', '드릴 관통', 'drill', 'contact', 150, 150, 1000, 1500, 340,
        { force: 'forward', lift: 0.4, drive: 180 }),
    18: giant('bomber', '로켓 꿀벌', 'Rocket Bee', '후퇴 사격', 'sting', 'line', 385, 360, 700, 1400, 190,
        { width: 32, force: 'forward', lift: 0.3, drive: -165 }),
    19: giant('ranged', '인두 전갈', 'Solder Scorpion', '인두 찍기', 'solder', 'contact', 135, 135, 800, 1100, 230,
        { lift: 0.2, slowMs: 1100 }),
});

const choices = {};
for (const [id, { role }] of Object.entries(GIANTS)) (choices[role] ??= []).push(Number(id));

// Unit ID survives sleep, region hand-off and flight after death, whereas
// spawnOrigin detaches from corpses. The roll never consumes gameplay RNG.
export function giantId(unit) {
    const pool = choices[unit.type] ?? choices.melee;
    const roll = Math.imul(unit.id, 0x9e3779b1) >>> 0;
    return pool[Math.floor(roll * pool.length / 0x100000000)];
}
