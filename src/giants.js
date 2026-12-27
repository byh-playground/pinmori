// Keys are the original concept-sheet numbers. Every field unit keeps its
// existing body, native weapon, HP, loot, faction and ecology assignment.
function giant(role, name, en, skill, id, shape, radius, range, warningMs, cooldownMs, impulse, options) {
    return Object.freeze({
        role, name, en, skill,
        pattern: Object.freeze({ id, shape, radius, range, warningMs, cooldownMs, impulse, ...options }),
    });
}

export const GIANTS = Object.freeze({
    1: giant('melee', '불도저 딱정벌레', 'Dozer Beetle', '전면 밀기', 'plow', 'line', 190, 150, 800, 3800, 275,
        { width: 54, force: 'forward', lift: 0.25, drive: 200 }),
    2: giant('shield', '축전지 개구리', 'Capacitor Frog', '용수철 반동', 'spring', 'burst', 172, 125, 1000, 4200, 320,
        { lift: 1, hop: 230 }),
    3: giant('shield', '자석 대장', 'Magnet Chief', '자기 흡인', 'magnet', 'burst', 235, 195, 1000, 4500, 185,
        { force: 'pull', lift: 0 }),
    4: giant('electric', 'LED 해파리', 'LED Jellyfish', '방전 그물', 'strobe', 'burst', 190, 165, 800, 4100, 120,
        { slowMs: 1200, lift: 0 }),
    5: giant('charger', '칩 지네', 'Chip Centipede', '다리 휩쓸기', 'skitter', 'line', 245, 195, 900, 4300, 205,
        { width: 48, force: 'split', lift: 0.3 }),
    6: giant('melee', '니퍼 게', 'Nipper Crab', '협공 집게', 'pincer', 'fan', 158, 132, 800, 3500, 185,
        { halfAngle: Math.PI / 2.5, force: 'pinch', lift: 0 }),
    7: giant('ranged', '냉각 팬', 'Cooling Fan', '돌풍', 'gust', 'fan', 318, 282, 1100, 4200, 295,
        { halfAngle: Math.PI / 5, force: 'forward', lift: 0.5 }),
    9: giant('piercer', '회로 가오리', 'Circuit Ray', '날개 가르기', 'wings', 'fan', 350, 315, 1200, 4600, 205,
        { halfAngle: Math.PI / 4, force: 'split', lift: 0.75, drive: 150 }),
    10: giant('melee', '피스톤 고릴라', 'Piston Gorilla', '양주먹 강타', 'pound', 'mark', 105, 160, 900, 4000, 355,
        { lift: 1 }),
    11: giant('artillery', '철구 크레인', 'Wrecking Crane', '철구 회전', 'wreck', 'fan', 350, 310, 1250, 4900, 285,
        { halfAngle: Math.PI / 3, force: 'swing', lift: 0.65 }),
    12: giant('electric', '코일 달팽이', 'Coil Snail', '유도 소용돌이', 'coil', 'mark', 120, 260, 1100, 4500, 165,
        { force: 'pull', slowMs: 800, lift: 0 }),
    13: giant('artillery', '로켓 워커', 'Rocket Walker', '집중 폭격', 'salvo', 'mark', 134, 580, 1400, 5200, 285,
        { lift: 0.7 }),
    15: giant('shield', '가시 롤러', 'Spiked Roller', '가시 압연', 'press', 'line', 185, 155, 950, 4400, 260,
        { width: 69, force: 'forward', slowMs: 900, lift: 0, drive: 130 }),
    17: giant('piercer', '드릴 딱따구리', 'Drill Bird', '드릴 관통', 'drill', 'line', 480, 435, 1000, 4200, 340,
        { width: 24, force: 'forward', lift: 0.4, drive: 180 }),
    18: giant('bomber', '로켓 꿀벌', 'Rocket Bee', '후퇴 사격', 'sting', 'line', 385, 360, 700, 3900, 190,
        { width: 32, force: 'forward', lift: 0.3, drive: -165 }),
    19: giant('ranged', '인두 전갈', 'Solder Scorpion', '인두 찍기', 'solder', 'mark', 74, 305, 750, 3800, 230,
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
