// 병종 파츠의 배치와 동작. 좌표 단위는 파츠 원본을 맞춘 조립 그림의 픽셀이다.
// 그림은 assets/units/<병종>/<파츠>.png이고, art.js가 시작할 때 아래 `frameTimes`의 장면을 아틀라스에 한 번 굽는다.
// 발사체·충격 효과는 렌더러가 그리므로 여기에는 몸과 장비의 자세만 있다.

/** 조립 그림 1px이 차지하는 월드 길이. */
export const RIG_WORLD = 0.09;

/**
 * 병종: kind는 공격 자세, grip은 장비를 쥔 손, behind는 장비 뒤에 그리는 손.
 * cell은 모든 동작 프레임이 들어가는 [left, top, width, height] (발 기준점에서).
 * parts는 [중심 x, 중심 y, 너비, 높이], face는 [눈 사이 x, y, 배율, 기울기].
 */
export const UNIT_RIGS = {
    worker: {
        kind: 'swing',
        grip: 'handB',
        cell: [-312, -512, 608, 532],
        ground: [268, 492],
        face: [314.9, 209.5, 0.282, -0.009],
        parts: {
            handA: [205, 374, 116, 118],
            handB: [416, 361, 121, 120],
            gear: [429, 304, 162, 227],
            head: [279, 157, 310, 261],
            footA: [202, 450, 122, 108],
            footB: [333, 454, 122, 103],
            body: [298, 349, 192, 150],
            pack: [112, 290, 224, 235],
        },
    },
    melee: {
        kind: 'slam',
        grip: 'handA',
        mirror: true,
        cell: [-232, -528, 568, 580],
        ground: [325, 506],
        face: [333.0, 217.9, 0.311, 0.004],
        parts: {
            handA: [225, 353, 115, 110],
            handB: [436, 374, 126, 126],
            gear: [153, 290, 268, 292],
            head: [333, 167, 350, 289],
            footA: [262, 469, 114, 97],
            footB: [388, 472, 114, 96],
            body: [325, 367, 214, 153],
        },
    },
    ranged: {
        kind: 'shoot',
        grip: null,
        cell: [-220, -524, 500, 544],
        ground: [200, 496],
        face: [207.4, 209.9, 0.307, -0.002],
        parts: {
            handA: [149, 364, 118, 113],
            handB: [306, 376, 118, 116],
            gear: [284, 326, 297, 123],
            head: [214, 161, 367, 278],
            footA: [134, 455, 118, 107],
            footB: [267, 456, 113, 97],
            body: [211, 354, 164, 144],
            pack: [127, 350, 149, 137],
        },
    },
    shield: {
        kind: 'bash',
        grip: null,
        behind: ['handB'],
        cell: [-188, -528, 524, 560],
        ground: [181, 507],
        face: [209.7, 228.8, 0.263, 0.006],
        parts: {
            handA: [130, 378, 116, 114],
            handB: [292, 385, 88, 78],
            gear: [321, 372, 235, 232],
            head: [187, 163, 294, 278],
            footA: [116, 468, 104, 85],
            footB: [246, 464, 110, 96],
            body: [182, 349, 166, 150],
            pack: [104, 365, 165, 155],
        },
    },
    artillery: {
        kind: 'lob',
        grip: null,
        cell: [-216, -516, 548, 536],
        ground: [195, 493],
        face: [250.4, 235.6, 0.246, -0.006],
        parts: {
            handA: [154, 343, 112, 104],
            handB: [188, 371, 87, 79],
            shell: [224, 349, 99, 110],
            gear: [393, 366, 230, 260],
            head: [229, 168, 278, 284],
            footA: [138, 447, 106, 100],
            footB: [252, 456, 99, 93],
            body: [237, 353, 190, 144],
            pack: [97, 325, 158, 174],
        },
    },
    piercer: {
        kind: 'shoot',
        grip: null,
        behind: ['handB'],
        cell: [-248, -512, 640, 552],
        ground: [199, 493],
        face: [256.5, 227.3, 0.261, -0.025],
        parts: {
            handA: [171, 352, 112, 111],
            handB: [262, 345, 84, 87],
            gear: [351, 389, 367, 210],
            head: [230, 163, 300, 271],
            footA: [140, 444, 103, 93],
            footB: [258, 447, 124, 115],
            body: [210, 358, 174, 142],
            pack: [95, 326, 157, 158],
        },
    },
    charger: {
        kind: 'charge',
        grip: null,
        cell: [-280, -528, 1076, 588],
        ground: [158, 494],
        face: [363.6, 214.2, 0.252, 0.12],
        parts: {
            handA: [274, 276, 114, 109],
            handB: [467, 295, 112, 109],
            gear: [431, 362, 465, 272],
            head: [309, 155, 329, 276],
            footA: [89, 400, 136, 131],
            footB: [228, 425, 102, 99],
            body: [230, 313, 295, 283],
            pack: [138, 244, 200, 223],
        },
    },
    electric: {
        kind: 'swing',
        grip: 'handB',
        cell: [-224, -524, 552, 548],
        ground: [196, 503],
        face: [197.1, 244.4, 0.282, -0.004],
        parts: {
            handA: [95, 383, 96, 91],
            handB: [336, 368, 114, 113],
            head: [197, 172, 335, 297],
            gear: [359, 287, 178, 288],
            footA: [134, 464, 108, 92],
            footB: [258, 464, 114, 100],
            body: [198, 367, 202, 156],
        },
    },
    repair: {
        kind: 'swing',
        grip: 'handB',
        cell: [-268, -536, 644, 560],
        ground: [246, 517],
        face: [273.6, 229.9, 0.287, -0.008],
        parts: {
            handA: [245, 374, 117, 116],
            handB: [385, 373, 118, 118],
            gear: [402, 297, 205, 252],
            head: [244, 171, 353, 290],
            footA: [183, 471, 111, 103],
            footB: [310, 469, 108, 103],
            body: [280, 366, 198, 143],
            pack: [106, 351, 172, 187],
        },
    },
};

export const MOTIONS = {
    idle: { clip: 'idle', times: [0, 300, 600, 900] },
    walk: { clip: 'walk', times: [0, 80, 160, 240, 320, 400] },
    attack: { clip: 'fire' },
    hurt: { clip: 'hit', times: [100] },
};

// 게임의 공격은 시작 순간에 판정되므로 각 병종의 타격 전후만 짧게 보여 준다.
const ATTACK_TIMES = {
    swing: [380, 480, 600, 760],
    slam: [270, 430, 520, 700],
    bash: [300, 440, 520, 700],
    charge: [270, 400, 520, 700],
    shoot: [620, 660, 760, 900],
    lob: [300, 480, 580, 700],
};

export const frameTimes = (type, motion) =>
    motion === 'attack' ? ATTACK_TIMES[UNIT_RIGS[type].kind] : MOTIONS[motion].times;

// 쌀콩팡 낟알 리그의 키프레임(timeMs, [body x, y, rotation, scaleX, scaleY], hand, legL, legR, armL).
const CLIPS = {
    idle: { durationMs: 1200, loop: true, keys: [
        [0, 'inOutSine', [0, 1.764, 0, 1.012, 0.97], 0.02, 0, 0, 0],
        [600, 'inOutSine', [0.708, -1.764, 0.012, 0.985, 1.03], -0.025, 0, 0, 0],
        [1200, 'inOutSine', [0, 1.764, 0, 1.012, 0.97], 0.02, 0, 0, 0],
    ] },
    walk: { durationMs: 480, loop: true, keys: [
        [0, 'inOutSine', [-2.94, 3.528, -0.05, 1.06, 0.94], -0.11, 0, 0, 0],
        [120, 'inOutSine', [-1.176, -9.516, -0.02, 0.95, 1.07], 0, 0.2, -0.2, -0.12],
        [240, 'inOutSine', [2.94, 3.528, 0.05, 1.06, 0.94], 0.11, 0, 0, 0],
        [360, 'inOutSine', [1.176, -9.516, 0.02, 0.95, 1.07], 0, -0.2, 0.2, 0.12],
        [480, 'inOutSine', [-2.94, 3.528, -0.05, 1.06, 0.94], -0.11, 0, 0, 0],
    ] },
    fire: { durationMs: 1030, loop: false, keys: [
        [0, 'inOutSine', [0, 0, 0, 1, 1], 0, 0, 0, 0],
        [280, 'inOutSine', [-2.4, 1.8, -0.07, 1, 1], -0.65, 0, 0, 0],
        [605, 'inOutSine', [4.8, 1.8, 0.09, 1, 1], 0.85, 0, 0, 0],
        [780, 'inOutSine', [4.8, 1.8, 0.09, 1, 1], 0.85, 0, 0, 0],
        [1030, 'inOutSine', [0, 0, 0, 1, 1], 0, 0, 0, 0],
    ] },
    hit: { durationMs: 295, loop: false, keys: [
        [0, 'outQuad', [0, 0, 0, 1, 1], 0, 0, 0, 0],
        [35, 'outQuad', [9.366, -10.632, 0.16, 0.88, 1.14], -0.18, 0, 0, 0],
        [113, 'outQuad', [-5.286, 5.88, -0.09, 1.1, 0.9], 0.018, 0, 0, 0],
        [204, 'outQuad', [1.764, -1.176, 0.03, 0.98, 1.02], 0.105, 0, 0, 0],
        [295, 'outQuad', [0, 0, 0, 1, 1], 0, 0, 0, 0],
    ] },
};

// 돌파병의 공격: 움츠림, 숙이며 돌진, 깊게 들이박기, 반동으로 밀림. [ms, 전진, 숙임, 가로, 세로]
// 숙임은 회전이 아니라 밀어 눕히기라서 발과 범퍼 바닥은 땅에 붙어 있다.
const CHARGE = [
    [0, 0, 0, 1, 1],
    [270, -140, -0.14, 0.92, 0.84],
    [400, 80, 0.3, 1.1, 0.9],
    [520, 200, 0.52, 1.14, 0.78],
    [700, -40, -0.34, 0.94, 1.06],
    [1030, 0, 0, 1, 1],
];

function chargePose(ms) {
    let i = 1;
    while (i < CHARGE.length - 1 && CHARGE[i][0] < ms) i++;
    const from = CHARGE[i - 1];
    const to = CHARGE[i];
    const k = clamp((ms - from[0]) / (to[0] - from[0]));
    return from.slice(1).map((value, n) => value + (to[n + 1] - value) * k);
}

const ease = {
    inOutSine: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
    outQuad: (t) => 1 - (1 - t) * (1 - t),
};
const clamp = (v) => Math.max(0, Math.min(1, v));
const span = (t, from, to) => clamp((t - from) / (to - from));

function sample(name, ms) {
    const { durationMs, loop, keys } = CLIPS[name];
    const t = loop ? ((ms % durationMs) + durationMs) % durationMs : Math.min(Math.max(ms, 0), durationMs);
    let i = 1;
    while (i < keys.length - 1 && keys[i][0] < t) i++;
    const [fromMs, , ...from] = keys[i - 1];
    const [toMs, easing, ...to] = keys[i];
    const k = ease[easing]((t - fromMs) / (toMs - fromMs));
    const [body, hand, legL, legR, armL] = from.map((value, n) =>
        Array.isArray(value) ? value.map((v, m) => v + (to[n][m] - v) * k) : value + (to[n] - value) * k,
    );
    const [x, y, rotation, scaleX, scaleY] = body;
    return { body: { x, y, rotation, scaleX, scaleY }, hand, legL, legR, armL };
}

function turnAround(x, y, angle, px, py) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return [px + (x - px) * c - (y - py) * s, py + (x - px) * s + (y - py) * c];
}

function arm(ctx, from, to) {
    ctx.lineCap = 'round';
    const line = (width, color, x0, y0, x1, y1) => {
        ctx.lineWidth = width;
        ctx.strokeStyle = color;
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
    };
    const mid = [from[0] + (to[0] - from[0]) * 0.42, from[1] + (to[1] - from[1]) * 0.42];
    // 파란 소매 아래 흰 팔뚝.
    line(40, '#d3c0bd', ...from, ...to);
    line(33, '#f1e7e3', from[0], from[1] - 2, to[0], to[1] - 2);
    line(44, '#22479c', ...from, ...mid);
    line(37, '#3566cf', from[0], from[1] - 2, mid[0], mid[1] - 2);
    line(14, '#5b8be6', from[0], from[1] - 9, mid[0], mid[1] - 9);
}

/**
 * 발 기준점이 (0, 0)인 좌표계에 한 병종의 한 장면을 그린다. 그림은 오른쪽을 본다.
 * @param {(key: string) => CanvasImageSource} image `병종/파츠` 또는 `face/표정`
 */
export function drawUnitPose(ctx, type, motion, ms, image) {
    const rig = UNIT_RIGS[type];
    const { parts: P, kind, grip } = rig;
    const [gx, gy] = rig.ground;
    const clip = MOTIONS[motion].clip;
    const pose = sample(clip, ms);
    const late = sample(clip, ms - 55);
    const attacking = motion === 'attack';
    const gain = motion === 'walk' ? 2.4 : attacking && kind !== 'swing' && kind !== 'slam' ? 0.45 : 1;
    const boost = (b) => ({
        ...b,
        rotation: b.rotation * gain,
        scaleX: 1 + (b.scaleX - 1) * gain * 0.7,
        scaleY: 1 + (b.scaleY - 1) * gain * 0.7,
    });
    const body = boost(pose.body);
    const trail = boost(late.body);
    // 머리는 몸통보다 늦게 따라오되, 위가 열린 몸통에서 떨어지지 않는다.
    const head = { ...trail, y: Math.max(trail.y, body.y), scaleY: body.scaleY };

    const back = span(ms, 0, 280) * (1 - span(ms, 280, 400));
    const forth = ease.outQuad(span(ms, 300, 470)) * (1 - span(ms, 760, 1000));
    const recoil = attacking && kind === 'shoot'
        ? span(ms, 600, 640) * (1 - span(ms, 680, 900)) * (type === 'piercer' ? 1.8 : 1)
        : 0;
    let lean = 0;
    if (motion === 'walk' && kind === 'charge') lean = 0.04;
    if (attacking) {
        if (kind === 'slam') lean = -0.13 * back + 0.2 * forth;
        if (kind === 'bash') lean = -0.11 * back + 0.17 * forth;
        if (type === 'electric') lean = -0.07 * back + 0.07 * forth;
        if (type === 'repair') lean = 0.1 * forth;
        if (type === 'piercer') lean = -0.17 * ease.outQuad(span(ms, 590, 630)) * (1 - span(ms, 740, 960));
    }

    const [lunge, bend, wide, tall] = attacking && kind === 'charge' ? chargePose(ms) : [0, 0, 1, 1];

    ctx.save();
    ctx.translate(lunge, 0);
    ctx.transform(1, 0, -bend, 1, 0, 0);
    ctx.scale(wide, tall);
    if (rig.mirror) ctx.scale(-1, 1);
    const dir = rig.mirror ? -1 : 1;
    // 돌파병은 앞쪽 범퍼를 축으로 기울어야 바닥에 박히지 않는다.
    const nose = kind === 'charge' ? 500 : 0;
    ctx.translate(nose, 0);
    ctx.rotate(lean * dir);
    ctx.translate(-gx - nose, -gy);

    const centre = [P.body[0], P.body[1]];
    const hop = Math.min(0, body.y) * 2.6;
    // 박격포 병사는 팔이 늘어나지 않게 포 쪽으로 몸을 기울여 장전한다.
    const reach = attacking && kind === 'lob' ? ease.outQuad(span(ms, 60, 420)) * (1 - span(ms, 700, 960)) : 0;
    const leanIn = reach * (P.gear ? (P.gear[0] - P.body[0]) * 0.42 : 0);
    const upper = (source, run) => {
        ctx.save();
        ctx.translate(centre[0] + source.x * 2.6 - recoil * 22 + leanIn, centre[1] + source.y * 2.6);
        ctx.rotate(source.rotation - recoil * 0.05);
        ctx.scale(source.scaleX, source.scaleY);
        ctx.translate(-centre[0], -centre[1]);
        run();
        ctx.restore();
    };
    const sprite = (name, dx = 0, dy = 0, turn = 0) => {
        const [x, y, w, h] = P[name];
        ctx.save();
        ctx.translate(x + dx, y + dy);
        ctx.rotate(turn);
        ctx.drawImage(image(`${type}/${name}`), -w / 2, -h / 2, w, h);
        ctx.restore();
    };

    // 쥔 장비와 손은 어깨를 축으로 함께 돈다.
    let swing = 0;
    let pivot = null;
    if (grip) {
        const inner = Math.sign(centre[0] - P[grip][0]);
        const wind = pose.hand * (pose.hand < 0 ? 0.55 : 1.05);
        pivot = [centre[0] - inner * P.body[2] * 0.28, centre[1] - P.body[3] * 0.22];
        swing = dir * wind * (attacking ? 1 : 0.6);
        if (attacking && type === 'melee') swing = -(-0.75 * back + 1.15 * forth);
        if (attacking && type === 'electric') swing = -0.5 * back + 0.5 * forth;
        if (attacking && type === 'repair') swing = -0.35 * back + 0.8 * forth;
    }

    const shift = { handA: [0, 0], handB: [0, 0], gear: [0, 0], shell: [0, 0] };
    if (kind === 'shoot') {
        const push = -recoil * (type === 'piercer' ? 46 : 18);
        shift.handA = shift.handB = [push, 0];
        shift.gear = [type === 'piercer' ? push * 0.8 : push, 0];
    }
    let shellGone = false;
    if (attacking && type === 'repair') shift.gear = [55 * forth, 0];
    if (attacking && kind === 'lob') {
        // 포탄을 포구 위로 올려 떨어뜨린다.
        const lift = ease.outQuad(span(ms, 60, 420));
        const drop = span(ms, 430, 540);
        const settle = span(ms, 700, 960);
        const tx = P.gear[0] - P.shell[0] - (P.gear[0] - P.body[0]) * 0.42;
        const ty = P.gear[1] - P.gear[3] * 0.62 - P.shell[1];
        shift.shell = [tx * lift * (1 - settle), (ty * lift + drop * P.gear[3] * 0.3) * (1 - settle)];
        const loader = Math.abs(P.handB[0] - P.shell[0]) < Math.abs(P.handA[0] - P.shell[0]) ? 'handB' : 'handA';
        shift[loader] = shift.shell;
        shellGone = ms > 540 && ms < 760;
    }
    if (kind === 'bash' && attacking)
        shift.gear = shift.handB = [26 * forth, -20 * span(ms, 360, 440) * (1 - span(ms, 600, 900))];
    if (kind === 'charge') shift.gear = shift.handA = shift.handB = [0, motion === 'walk' ? Math.sin((ms / 480) * Math.PI * 4) * 4 : 0];

    const handAt = (name) => {
        const [x, y] = P[name];
        let at = [x + shift[name][0], y + shift[name][1]];
        if (name === grip) {
            at = turnAround(at[0], at[1], swing, ...pivot);
            at[0] += shift.gear[0];
        } else if (motion === 'walk' && grip && !rig.behind?.includes(name)) at[0] += pose.armL * 40;
        return at;
    };
    const drawArm = (name) => {
        const side = Math.sign(P[name][0] - centre[0]) || 1;
        arm(ctx, [centre[0] + side * P.body[2] * 0.24, centre[1] - P.body[3] * 0.2], handAt(name));
    };
    const drawHand = (name) => {
        const at = handAt(name);
        sprite(name, at[0] - P[name][0], at[1] - P[name][1], name === grip ? swing : 0);
    };
    const drawGear = () => {
        const [dx, dy] = shift.gear;
        const kick = attacking && kind === 'lob' ? span(ms, 560, 600) * (1 - span(ms, 620, 820)) : 0;
        if (kick) {
            // 발사 순간 포가 눌린다.
            const [x, y, , h] = P.gear;
            ctx.save();
            ctx.translate(x, y + h / 2);
            ctx.scale(1 + 0.12 * kick, 1 - 0.2 * kick);
            ctx.translate(-x, -y - h / 2);
            sprite('gear');
            ctx.restore();
        } else if (grip) {
            ctx.save();
            ctx.translate(pivot[0] + dx, pivot[1] + dy);
            ctx.rotate(swing);
            ctx.translate(-pivot[0], -pivot[1]);
            sprite('gear');
            ctx.restore();
        } else sprite('gear', dx, dy);
    };

    if (P.pack) upper(body, () => sprite('pack'));
    for (const [name, side, leg] of [['footA', -1, pose.legL], ['footB', 1, pose.legR]]) {
        const walking = motion === 'walk';
        sprite(
            name,
            (walking ? leg * 190 : 0) + (attacking ? side * 8 * span(ms, 280, 400) : 0),
            hop * 0.55 - (walking ? Math.abs(leg) * 110 : 0),
            walking ? leg : 0,
        );
    }
    upper(body, () => ['handA', 'handB'].forEach(drawArm));
    upper(body, () => sprite('body'));
    // 돌파병의 손잡이는 얼굴 뒤에 있어야 한다.
    if (kind === 'charge') upper(body, drawGear);
    const face = attacking && ms > 140 && ms < 860 ? 'attack' : motion === 'hurt' ? 'hurt' : 'neutral';
    upper(head, () => {
        sprite('head');
        const [fx, fy, size, tilt] = rig.face;
        ctx.save();
        ctx.translate(fx, fy);
        ctx.rotate(tilt);
        // 표정 그림은 720x460 기준으로 눈 중심이 (362, 202), 눈 사이가 344이다.
        ctx.drawImage(image(`face/${face}`), -362 * size, -202 * size, 720 * size, 460 * size);
        ctx.restore();
    });

    if (kind === 'lob') {
        drawGear();
        upper(body, () => {
            if (!shellGone) sprite('shell', ...shift.shell);
            if (reach > 0) ['handA', 'handB'].forEach(drawArm);
            drawHand('handA');
            drawHand('handB');
        });
    } else
        upper(body, () => {
            (rig.behind ?? []).forEach(drawHand);
            if (kind !== 'charge') drawGear();
            ['handA', 'handB'].filter((name) => !rig.behind?.includes(name)).forEach(drawHand);
        });
    ctx.restore();
}
