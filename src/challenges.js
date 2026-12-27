import { emitPlayerEvent } from './player-events.js';

const task = (ko, en, condition, english, goal = 1, requires = []) => ({
    name: [ko, en], condition: [condition, english], goal, requires,
});

export const CHALLENGES = {
    shieldHall: task('철벽 돌파', 'Break the wall', '방패병영을 갖춘 적 마을을 격파하세요.', 'Defeat a village with a shield barracks.'),
    chargerHall: task('백병전', 'Close quarters', '돌격봇만으로 서로 다른 야생 무리 2곳을 전멸시키세요.', 'Wipe out two different wild packs using only melee bots.', 2),
    repairHall: task('긴급 복구', 'Emergency repairs', '코어 체력 30% 이하에서 전투를 벗어나 완전히 수리하세요.', 'At 30% core health or less, leave combat and repair to full.'),
    piercerHall: task('사선 돌파', 'Through the line', '관통포병소를 갖춘 적 마을을 격파하세요.', 'Defeat a village with a piercer hall.'),
    artilleryHall: task('일망타진', 'One fell swoop', '포격포 한 발로 적 3기를 동시에 맞히세요.', 'Hit three enemies with one mortar round.', 3, ['capacitorTurret']),
    electricHall: task('연쇄 반응', 'Chain reaction', '코일탑 한 번의 공격을 적 3기까지 연결하세요.', 'Chain one coil tower attack through three enemies.', 3, ['coilTurret']),
    bomberHall: task('폭발 전문가', 'Blast expert', '아군 손실 없이 자폭병영을 갖춘 적 마을을 격파하세요.', 'Defeat a village with a bomber hall without losing an ally.'),
    orbit: task('회전 방어', 'Spinning defense', '궤도 회전기를 갖춘 적 마을을 격파하세요.', 'Defeat a village equipped with an orbital rotor.'),
    capacitorTurret: task('십자포화', 'Crossfire', '다이오드 3기가 같은 적에게 동시에 발사하게 하세요.', 'Have three diodes fire at the same target at once.', 3),
    missileTurret: task('미사일 사냥꾼', 'Missile hunter', '유도 미사일을 갖춘 적 마을을 격파하세요.', 'Defeat a village with guided missiles.'),
    engine: task('전속력', 'Full speed', '추진기로 가속하는 중에 충각으로 적 코어를 들이받으세요.', 'Ram an enemy core while your booster is firing.', 1, ['ram', 'boost']),
    magnet: task('보물 운반대', 'Treasure convoy', '직접 격파한 마을 2곳에서 코어 상자를 회수하세요.', 'Bring home core crates from two villages you defeated.', 2),
    coilTurret: task('전력 요새', 'Power fortress', '발전소 한 곳의 변에 포탑 3개를 연결하세요.', 'Connect three separate turrets to the edges of one generator.', 3),
    ram: task('지진 강타', 'Quake landing', '마을 점프 한 번으로 적 3기를 동시에 날리세요.', 'Knock away three enemies in one jump landing.', 3),
    boost: task('대담한 착륙', 'Bold landing', '1.5초 끝까지 충전해 적 코어 옆 60 이내에 착지하세요.', 'Charge for 1.5s and land within 60 of an enemy hull.'),
    saw: task('길을 비켜라', 'Clear the way', '충각으로 한 번에 적 3기를 들이받으세요.', 'Hit three enemies in a single ram strike.', 3, ['ram']),
    vertical: task('톱니 전쟁', 'Saw wars', '수직 톱날을 장착한 적 마을을 격파하세요.', 'Defeat a village armed with a vertical saw.'),
    flip: task('공중 부양', 'Lift off', '점프 착지 한 번으로 적 5기를 날리세요.', 'Knock away five enemies in one landing.', 5),
    wire: task('구출 작전', 'Rescue mission', '적 코어 300 이내에서 전리품을 주운 일꾼을 무사히 귀환시키세요.', 'Bring a worker home with loot picked up within 300 of an enemy core.'),
    bar: task('쌍날의 춤', 'Twin blades', '수평 톱날 양쪽으로 동시에 적을 맞히세요.', 'Hit enemies with both horizontal blades at once.', 2, ['saw']),
    drum: task('끝없는 회전', 'Spin cycle', '수직 톱날로 적 2기를 동시에 띄우세요.', 'Launch two enemies at once with the vertical saw.', 2, ['vertical']),
    hammer: task('거인 사냥', 'Giant hunter', '충각으로 거대 적을 들이받은 뒤 그 적을 격파하세요.', 'Ram a giant and then defeat it.', 1, ['ram']),
    claw: task('끌려온 운명', 'Reeled in', '와이어로 당긴 적을 3초 안에 아군 병사로 처치하세요.', 'Have your troops kill a pulled enemy within three seconds.', 1, ['wire']),
    crusher: task('한 움큼', 'A handful', '집게 한 번으로 적 3기를 동시에 조이세요.', 'Squeeze three enemies in one claw attack.', 3, ['claw']),
    ring: task('사면초가', 'Surrounded', '궤도 회전기로 2초 안에 마을 앞뒤의 적을 맞히세요.', 'Hit enemies in front and behind with an orbital rotor within 2s.', 2, ['orbit']),
    arm: task('거인의 주먹', "Giant’s fist", '서로 다른 거대 적 3종을 해머로 직접 때린 뒤 격파하세요.', 'Strike three different giant types with the hammer and defeat them.', 3, ['hammer']),
};

export const challengeState = v => v?.stats?.challenges ?? null;
export const createChallenges = () => ({ unlocked: [], progress: {}, memory: {} });
export function isUnlocked(v, type) {
    const state = challengeState(v);
    return !state || !Object.hasOwn(CHALLENGES, type) || state.unlocked.includes(type);
}
export function award(v, type) {
    if (isUnlocked(v, type)) return false;
    const record = challengeState(v);
    record.unlocked.push(type);
    record.progress[type] = CHALLENGES[type].goal;
    emitPlayerEvent(v, 'challenge', CHALLENGES[type].name[0], { buildingType: type });
    return true;
}

export function progress(v, type, count) {
    if (isUnlocked(v, type)) return false;
    if (count >= CHALLENGES[type].goal) return award(v, type);
    const current = challengeState(v).progress;
    if (count > (current[type] ?? 0)) current[type] = count;
    return false;
}


const natural = n => Number.isSafeInteger(n) && n >= 0;
const object = value => !!value && typeof value === 'object' && !Array.isArray(value);
const techList = values => Array.isArray(values) && values.length <= Object.keys(CHALLENGES).length &&
    values.every(type => typeof type === 'string' && Object.hasOwn(CHALLENGES,type)) &&
    new Set(values).size === values.length;

export function validChallenges(record, tick) {
    if (!object(record) || !techList(record.unlocked) ||
        !object(record.progress) || !object(record.memory)) return false;
    for (const [type, value] of Object.entries(record.progress)) {
        if (!Object.hasOwn(CHALLENGES,type) || !natural(value) || value > CHALLENGES[type].goal ||
            (value === CHALLENGES[type].goal && !record.unlocked.includes(type))) return false;
    }
    const {orbitFront, orbitBack, boostTick} = record.memory;
    if (boostTick !== undefined && (!natural(boostTick) || boostTick > tick)) return false;
    return [orbitFront,orbitBack].every(hit => hit === undefined ||
        (object(hit) && natural(hit.id) && natural(hit.ms)));
}

export function validCombatMarks(unit,tick) {
    const {lastWire, lastMeleeHit, lastSoldierHit, ramBy, hammerBy} = unit;
    if (lastWire !== undefined && (!object(lastWire) || !natural(lastWire.villageId) ||
        !natural(lastWire.tick) || lastWire.tick > tick)) return false;
    if ((lastMeleeHit !== undefined && lastMeleeHit !== true) ||
        (lastSoldierHit !== undefined && lastSoldierHit !== true)) return false;
    for (const list of [ramBy, hammerBy]) if (list !== undefined &&
        (!unit.boss || !Array.isArray(list) || !list.every(natural) || new Set(list).size !== list.length)) return false;
    return true;
}
