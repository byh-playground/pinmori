// 병종 파츠의 배치와 동작. 좌표 단위는 파츠 원본을 맞춘 조립 그림의 픽셀이다.
// 그림은 assets/units/<병종>/<파츠>.png이고, art.js가 시작할 때 아래 `frameTimes`의 장면을 아틀라스에 한 번 굽는다.
// 발사체·충격 효과는 렌더러가 그리므로 여기에는 몸과 장비의 자세만 있다.

/** 조립 그림 1px이 차지하는 월드 길이. */
export const RIG_WORLD = 0.103;

/**
 * 병종: kind는 공격 자세. parts는 [중심 x, 중심 y, 너비, 높이, 반시계 각도], order는 뒤에서 앞 순서.
 * eyes는 두 눈의 x와 공통 y, cell은 모든 동작이 들어가는 [left, top, width, height] (발 기준점에서).
 */
export const UNIT_RIGS = {
    "worker": {
        "kind": "swing",
        "ground": [
            232,
            404
        ],
        "eyes": [
            223,
            294,
            167
        ],
        "cell": [-292, -420, 572, 432],
        "order": [
            "pack",
            "legA",
            "legB",
            "body",
            "armB",
            "head",
            "gear",
            "armF"
        ],
        "parts": {
            "head": [
                236,
                111,
                261,
                222,
                0
            ],
            "pack": [
                76,
                234,
                151,
                250,
                0
            ],
            "gear": [
                366,
                248,
                62,
                178,
                -34
            ],
            "body": [
                228,
                267,
                153,
                94,
                0
            ],
            "armF": [
                219,
                278,
                132,
                71,
                0
            ],
            "armB": [
                308,
                290,
                86,
                48,
                -16
            ],
            "legA": [
                191,
                354,
                78,
                100,
                0
            ],
            "legB": [
                272,
                354,
                79,
                100,
                0
            ]
        }
    },
    "melee": {
        "kind": "slam",
        "ground": [
            131,
            382
        ],
        "eyes": [
            105,
            174,
            152
        ],
        "cell": [-228, -476, 556, 500],
        "order": [
            "legA",
            "legB",
            "body",
            "armB",
            "head",
            "gear",
            "armF"
        ],
        "parts": {
            "head": [
                122,
                102,
                243,
                205,
                0
            ],
            "gear": [
                276,
                200,
                121,
                216,
                -34
            ],
            "body": [
                125,
                248,
                144,
                87,
                0
            ],
            "armF": [
                104,
                256,
                136,
                68,
                0
            ],
            "armB": [
                196,
                262,
                100,
                52,
                0
            ],
            "legA": [
                90,
                332,
                83,
                100,
                0
            ],
            "legB": [
                172,
                332,
                81,
                100,
                0
            ]
        }
    },
    "ranged": {
        "kind": "rifle",
        "ground": [
            206,
            444
        ],
        "eyes": [
            181,
            258,
            211
        ],
        "cell": [-324, -460, 644, 472],
        "order": [
            "pack",
            "legA",
            "legB",
            "body",
            "armB",
            "head",
            "gear",
            "armF"
        ],
        "parts": {
            "head": [
                209,
                134,
                326,
                268,
                0
            ],
            "body": [
                204,
                322,
                183,
                120,
                0
            ],
            "pack": [
                64,
                320,
                128,
                157,
                0
            ],
            "gear": [
                340,
                312,
                295,
                83,
                0
            ],
            "armF": [
                190,
                324,
                125,
                74,
                0
            ],
            "armB": [
                245,
                318,
                110,
                53,
                0
            ],
            "legA": [
                165,
                408,
                82,
                73,
                0
            ],
            "legB": [
                246,
                408,
                79,
                73,
                0
            ]
        }
    },
    "shield": {
        "kind": "bash",
        "ground": [
            141,
            404
        ],
        "eyes": [
            142,
            209,
            195
        ],
        "cell": [-212, -420, 604, 436],
        "order": [
            "pack",
            "legA",
            "legB",
            "body",
            "armB",
            "head",
            "gear",
            "armF"
        ],
        "parts": {
            "head": [
                142,
                122,
                247,
                244,
                0
            ],
            "gear": [
                290,
                297,
                160,
                214,
                0
            ],
            "body": [
                137,
                284,
                130,
                87,
                0
            ],
            "pack": [
                38,
                298,
                75,
                127,
                0
            ],
            "armF": [
                132,
                290,
                126,
                68,
                0
            ],
            "armB": [
                202,
                295,
                105,
                54,
                0
            ],
            "legA": [
                106,
                361,
                70,
                87,
                0
            ],
            "legB": [
                176,
                361,
                65,
                87,
                0
            ]
        }
    },
    "artillery": {
        "kind": "lob",
        "ground": [
            163,
            419
        ],
        "eyes": [
            167,
            230,
            200
        ],
        "cell": [-208, -436, 496, 444],
        "order": [
            "pack",
            "legA",
            "legB",
            "body",
            "armB",
            "head",
            "gear",
            "armF"
        ],
        "parts": {
            "head": [
                164,
                126,
                237,
                251,
                0
            ],
            "gear": [
                327,
                301,
                200,
                236,
                0
            ],
            "body": [
                163,
                291,
                126,
                91,
                0
            ],
            "pack": [
                54,
                278,
                107,
                157,
                0
            ],
            "shell": [
                235,
                293,
                34,
                62,
                0
            ],
            "armF": [
                162,
                302,
                111,
                65,
                0
            ],
            "armB": [
                230,
                302,
                100,
                57,
                0
            ],
            "legA": [
                130,
                373,
                70,
                92,
                0
            ],
            "legB": [
                196,
                373,
                65,
                92,
                0
            ]
        }
    },
    "piercer": {
        "kind": "shoot",
        "ground": [
            172,
            421
        ],
        "eyes": [
            193,
            260,
            201
        ],
        "cell": [-220, -436, 600, 452],
        "order": [
            "pack",
            "legA",
            "legB",
            "body",
            "armB",
            "head",
            "gear",
            "armF"
        ],
        "parts": {
            "head": [
                176,
                128,
                283,
                255,
                0
            ],
            "pack": [
                56,
                300,
                112,
                129,
                0
            ],
            "body": [
                167,
                307,
                166,
                114,
                0
            ],
            "gear": [
                370,
                333,
                331,
                176,
                0
            ],
            "armF": [
                180,
                302,
                121,
                67,
                0
            ],
            "armB": [
                242,
                302,
                105,
                55,
                0
            ],
            "legA": [
                138,
                387,
                67,
                68,
                0
            ],
            "legB": [
                206,
                387,
                68,
                68,
                0
            ]
        }
    },
    "charger": {
        "kind": "charge",
        "ground": [
            132,
            356
        ],
        "eyes": [
            164,
            227,
            138
        ],
        "cell": [-232, -368, 684, 380],
        "order": [
            "pack",
            "legA",
            "legB",
            "body",
            "armB",
            "head",
            "gear",
            "armF"
        ],
        "parts": {
            "head": [
                151,
                96,
                268,
                181,
                0
            ],
            "pack": [
                45,
                204,
                90,
                93,
                0
            ],
            "gear": [
                290,
                294,
                283,
                124,
                0
            ],
            "body": [
                135,
                215,
                160,
                70,
                0
            ],
            "armF": [
                147,
                232,
                116,
                61,
                0
            ],
            "armB": [
                248,
                225,
                104,
                50,
                0
            ],
            "legA": [
                98,
                298,
                73,
                116,
                0
            ],
            "legB": [
                167,
                298,
                66,
                116,
                0
            ]
        }
    },
    "electric": {
        "kind": "thrust",
        "ground": [
            176,
            491
        ],
        "eyes": [
            164,
            243,
            223
        ],
        "cell": [-268, -508, 720, 568],
        "order": [
            "legA",
            "legB",
            "body",
            "armB",
            "head",
            "gear",
            "armF"
        ],
        "parts": {
            "head": [
                168,
                142,
                337,
                285,
                0
            ],
            "gear": [
                361,
                308,
                125,
                370,
                -12
            ],
            "armF": [
                126,
                358,
                121,
                86,
                0
            ],
            "body": [
                174,
                344,
                171,
                125,
                0
            ],
            "armB": [
                318,
                362,
                135,
                62,
                -14
            ],
            "legA": [
                131,
                444,
                90,
                94,
                0
            ],
            "legB": [
                222,
                444,
                93,
                94,
                0
            ]
        }
    },
    "repair": {
        "kind": "thrust",
        "ground": [
            199,
            401
        ],
        "eyes": [
            183,
            245,
            168
        ],
        "cell": [-252, -416, 608, 432],
        "order": [
            "legA",
            "legB",
            "body",
            "pack",
            "armB",
            "head",
            "gear",
            "armF"
        ],
        "parts": {
            "head": [
                163,
                111,
                280,
                222,
                0
            ],
            "body": [
                176,
                279,
                172,
                121,
                0
            ],
            "pack": [
                68,
                280,
                133,
                141,
                0
            ],
            "gear": [
                335,
                258,
                99,
                245,
                -19
            ],
            "armF": [
                198,
                282,
                115,
                73,
                0
            ],
            "armB": [
                296,
                292,
                104,
                50,
                -18
            ],
            "legA": [
                162,
                365,
                91,
                72,
                0
            ],
            "legB": [
                236,
                365,
                57,
                72,
                0
            ]
        }
    },
    "bomber": {
        "kind": "fuse",
        "ground": [
            182,
            446
        ],
        "eyes": [
            200,
            258,
            260
        ],
        "cell": [-240, -488, 396, 500],
        "order": [
            "fuse",
            "pack",
            "legA",
            "legB",
            "armB",
            "body",
            "head",
            "lamp",
            "armF"
        ],
        "parts": {
            "fuse": [
                113,
                98,
                168,
                195,
                0
            ],
            "pack": [
                62,
                272,
                125,
                159,
                0
            ],
            "legA": [
                148,
                413,
                75,
                66,
                0
            ],
            "legB": [
                219,
                413,
                72,
                66,
                0
            ],
            "armB": [
                226,
                345,
                111,
                58,
                0
            ],
            "body": [
                184,
                342,
                141,
                111,
                0
            ],
            "head": [
                183,
                238,
                230,
                140,
                0
            ],
            "lamp": [
                186,
                100,
                173,
                139,
                0
            ],
            "armF": [
                142,
                345,
                124,
                64,
                0
            ]
        }
    }
};

export const MOTIONS = {
    idle: { times: [0, 300, 600, 900] },
    walk: { times: [0, 80, 160, 240, 320, 400] },
    attack: {},
    hurt: { times: [100] },
};

// 게임의 공격은 시작 순간에 판정되므로 타격 전후 네 장면만 짧게 보여 준다. 숫자는 장면 번호다.
export const frameTimes = (type, motion) => (motion === 'attack' ? [0, 1, 2, 3] : MOTIONS[motion].times);

// 공격 네 장면: [몸 전진, 몸 높이, 숙임, 장비 각도, 장비 x, 장비 y]. 각도는 라디안(양수는 앞으로), 숙임은 밀어 눕히기.
const ATTACK = {
    swing: [
        [-12, 0, -0.08, -0.6, -8, -14],
        [30, 0, 0.12, 0.55, 22, 6],
        [34, 0, 0.14, 0.9, 24, 18],
        [14, 0, 0.05, 0.35, 10, 6],
    ],
    slam: [
        [-24, -6, -0.08, -1.15, -104, -62],
        [34, 0, 0.18, 0.7, 20, -6],
        [48, 0, 0.22, 1.0, 26, 8],
        [18, 0, 0.07, 0.5, 8, 14],
    ],
    thrust: [
        [-16, 0, -0.1, -0.35, -18, -8],
        [34, 0, 0.12, 0.55, 40, -10],
        [44, 0, 0.14, 0.6, 56, -12],
        [16, 0, 0.05, 0.3, 20, 0],
    ],
    bash: [
        [-40, 0, -0.14, 0, -22, -8],
        [30, 0, 0.14, 0.05, 40, -18],
        [58, 0, 0.2, 0.1, 62, -14],
        [20, 0, 0.06, 0, 18, 0],
    ],
    rifle: [
        [8, 0, 0.08, 0.05, 10, 4],
        [-46, -10, -0.26, -0.12, -64, 10],
        [-58, -4, -0.3, -0.08, -74, 14],
        [-18, 0, -0.1, -0.08, -24, 0],
    ],
    shoot: [
        [0, 0, 0.04, 0, 0, 0],
        [-14, 0, -0.1, -0.08, -26, 0],
        [-20, 0, -0.14, -0.12, -34, 0],
        [-6, 0, -0.04, -0.03, -10, 0],
    ],
    charge: [
        [-70, 0, -0.14, 0, 0, 0],
        [60, 0, 0.26, 0, 0, 0],
        [130, 0, 0.46, 0, 0, 0],
        [0, 0, -0.26, 0, 0, 0],
    ],
    // 자폭: 도화선이 타는 동안 제자리에서 떨고, 짝수 장면에서 램프가 켜진다.
    fuse: [
        [-5, 0, -0.04, 0, 0, 0],
        [5, -5, 0.04, 0, 0, 0],
        [-5, 0, -0.04, 0, 0, 0],
        [5, -5, 0.04, 0, 0, 0],
    ],
    // 박격포: 장비 값 대신 포탄을 올려 넣고 포가 눌린다.
    lob: [
        [10, 0, 0.05, 0, 0, 0],
        [22, 0, 0.1, 0, 0, 0],
        [-18, 0, -0.14, 0, 0, 0],
        [-8, 0, -0.06, 0, 0, 0],
    ],
};
// 포탄이 손에서 옮겨 간 정도(0 손, 1 포구 위). 셋째 장면부터는 날아가 보이지 않는다.
const SHELL = [0.55, 1, null, null];

const TAU = Math.PI * 2;
const INK = '#3a2418';

function pose(rig, motion, ms) {
    const rest = { x: 0, y: 0, bend: 0, turn: 0, gx: 0, gy: 0, head: 0, armX: 0, armTurn: 0, legs: [[0, 0], [0, 0]], face: 'neutral', frame: -1 };
    if (motion === 'idle') {
        const breath = Math.sin((ms / 1200) * TAU);
        return { ...rest, y: breath * 3, head: breath * 2 };
    }
    if (motion === 'walk') {
        const step = Math.sin((ms / 480) * TAU);
        // 한 발씩 들고 앞뒤로 옮긴다. 몸은 발이 지날 때 조금만 올라간다.
        const leg = (s) => [s * 18, -Math.max(0, s) * 16];
        return {
            ...rest,
            y: -Math.abs(step) * 7,
            head: -Math.abs(Math.sin((ms / 480) * TAU - 0.5)) * 2,
            bend: rig.kind === 'charge' ? 0.08 : 0.03,
            armX: step * 7,
            legs: [leg(step), leg(-step)],
        };
    }
    if (motion === 'hurt') return { ...rest, x: -14, y: -4, bend: -0.16, head: -6, face: 'hurt' };
    const [x, y, bend, turn, gx, gy] = ATTACK[rig.kind][ms];
    return { ...rest, x, y, bend, turn, gx, gy, face: 'attack', frame: ms, legs: [[-10, 0], [x > 0 ? 16 : -4, 0]] };
}

function eyes(ctx, rig, face) {
    const [left, right, y] = rig.eyes;
    ctx.fillStyle = INK;
    ctx.strokeStyle = INK;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const [x, side] of [[left, 1], [right, -1]]) {
        if (face === 'hurt') {
            // > <
            ctx.lineWidth = 9;
            ctx.beginPath();
            ctx.moveTo(x - 10 * side, y - 13);
            ctx.lineTo(x + 8 * side, y);
            ctx.lineTo(x - 10 * side, y + 13);
            ctx.stroke();
            continue;
        }
        ctx.beginPath();
        ctx.roundRect(x - 8, y - 15, 16, 31, 8);
        ctx.fill();
        if (face === 'attack') {
            ctx.lineWidth = 8;
            ctx.beginPath();
            ctx.moveTo(x - 13 * side, y - 29);
            ctx.lineTo(x + 11 * side, y - 22);
            ctx.stroke();
        }
    }
}

// 켜진 램프는 부풀고 둘레에 노란 빛 조각이 튄다.
function warningLamp(ctx, [x, y, w, h], p, draw) {
    if (p.frame < 0 || p.frame % 2) return draw();
    ctx.save();
    ctx.translate(x, y + h / 2);
    ctx.scale(1.18, 1.18);
    ctx.translate(-x, -y - h / 2);
    draw();
    ctx.restore();
    ctx.fillStyle = '#ffe14a';
    for (const angle of [-2.9, -2.25, -1.57, -0.9, -0.25]) {
        ctx.save();
        ctx.translate(x + Math.cos(angle) * w * 0.82, y + Math.sin(angle) * h * 0.82);
        ctx.rotate(angle);
        ctx.fillRect(-18, -9, 40, 18);
        ctx.restore();
    }
}

// Attachment points in normalized coordinates of the animated gear image.
const BEAM_TIPS = {
    piercer: [0.46, -0.23],
    repair: [0, -0.41],
    electric: [0, -0.46],
    artillery: [0.10, -0.45],
};

/**
 * 발 기준점이 (0, 0)인 좌표계에 한 병종의 한 장면을 그린다. 그림은 오른쪽을 본다.
 * @param {(key: string) => CanvasImageSource} image `병종/파츠`
 * @param {(p: DOMPoint) => void} [attachment] 현재 프레임의 장비 끝점 (시트 픽셀)
 */
export function drawUnitPose(ctx, type, motion, ms, image, attachment) {
    const rig = UNIT_RIGS[type];
    const P = rig.parts;
    const [gx, gy] = rig.ground;
    const p = pose(rig, motion, ms);
    const sprite = (name, dx = 0, dy = 0) => {
        const [x, y, w, h, angle] = P[name];
        ctx.save();
        ctx.translate(x + dx, y + dy);
        ctx.rotate((-angle * Math.PI) / 180);
        ctx.drawImage(image(`${type}/${name}`), -w / 2, -h / 2, w, h);
        if (attachment && name === 'gear' && BEAM_TIPS[type]) {
            const [u, v] = BEAM_TIPS[type];
            attachment(ctx.getTransform().transformPoint({ x: w * u, y: h * v }));
        }
        ctx.restore();
    };
    // 윗몸: 전진·높이 뒤에 발 높이를 축으로 밀어 눕힌다.
    const upper = (run) => {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.translate(0, gy);
        ctx.transform(1, 0, -p.bend, 1, 0, 0);
        ctx.translate(0, -gy);
        run();
        ctx.restore();
    };
    // 장비와 그것을 쥔 뒤팔은 어깨를 축으로 함께 움직인다.
    const [bx, by, bw] = [P.body[0], P.body[1], P.body[2]];
    const pivot = [bx + bw * 0.15, by - 20];
    const held = (run) => {
        ctx.save();
        ctx.translate(pivot[0] + p.gx, pivot[1] + p.gy);
        ctx.rotate(p.turn);
        ctx.translate(-pivot[0], -pivot[1]);
        run();
        ctx.restore();
    };

    ctx.save();
    ctx.translate(-gx, -gy);
    const planted = rig.kind === 'lob';
    const cocked = rig.kind === 'slam' && p.frame === 0;
    const order = cocked ? ['armB', 'gear', ...rig.order.filter((n) => n !== 'armB' && n !== 'gear')] : rig.order;
    for (const name of order) {
        if (name === 'legA' || name === 'legB') {
            const [dx, dy] = p.legs[name === 'legA' ? 0 : 1];
            sprite(name, dx + (rig.kind === 'charge' && p.frame >= 0 ? p.x * 0.5 : 0), dy);
        } else if (name === 'gear') {
            if (planted) {
                // 땅에 놓은 포는 발사 때 눌린다.
                const kick = p.frame === 2 ? 1 : p.frame === 3 ? 0.4 : 0;
                const [x, y, , h] = P.gear;
                ctx.save();
                ctx.translate(x, y + h / 2);
                ctx.scale(1 + 0.14 * kick, 1 - 0.2 * kick);
                ctx.translate(-x, -y - h / 2);
                sprite('gear');
                ctx.restore();
            } else if (rig.kind === 'charge') upper(() => sprite('gear'));
            else upper(() => held(() => sprite('gear')));
        } else if (name === 'armB') {
            upper(() => (planted || rig.kind === 'charge' ? sprite(name) : held(() => sprite(name))));
        } else if (name === 'armF' && !planted) {
            upper(() => sprite(name, rig.kind === 'shoot' || rig.kind === 'rifle' ? p.gx * 0.8 : p.armX, 0));
        } else if (name === 'lamp') {
            upper(() => warningLamp(ctx, P.lamp, p, () => sprite('lamp', 0, p.head)));
        } else if (name === 'head') {
            upper(() => {
                sprite('head', 0, p.head);
                ctx.save();
                ctx.translate(0, p.head);
                eyes(ctx, rig, p.face);
                ctx.restore();
            });
        } else if (name !== 'armF') upper(() => sprite(name));
    }
    if (planted) {
        // 앞팔은 포탄 뒤에 한 번만 그린다. 셋째 장면부터 포탄은 날아가 보이지 않는다.
        const lift = p.frame >= 0 ? SHELL[p.frame] : 0;
        const [sx, sy] = P.shell;
        const [tx, ty, , th] = P.gear;
        if (lift !== null) upper(() => sprite('shell', (tx + 20 - sx) * lift, (ty - th / 2 - 20 - sy) * lift));
        const reach = lift ?? 0;
        upper(() => sprite('armF', (tx - 60 - P.armF[0]) * reach * 0.5, -40 * reach));
    }
    ctx.restore();
}
