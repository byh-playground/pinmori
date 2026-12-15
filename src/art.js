import { UnitLighting } from './unit-lighting.js';
import { unitMaterials } from './unit-materials.js';
import { CONFIG } from '@game/sim';
import { drawUnitPose, frameTimes, MOTIONS, RIG_WORLD, UNIT_RIGS } from '@game/unit-rig';
import { VILLAGE_CELL } from '@game/village-footprint';

// Rig parts load from their original PNGs relative to this module.
const UNIT_PARTS = Object.fromEntries(
    Object.entries(UNIT_RIGS).flatMap(([type, { parts }]) =>
        Object.keys(parts).map((part) => {
            const key = type + '/' + part;
            return [key, new URL('../assets/units/' + key + '.png', import.meta.url).href];
        }),
    ),
);

export const CELL = VILLAGE_CELL;
export const ART_ATLAS = Object.freeze({ width: 1664, height: 3072, layers: 3 });
const YAW = (45 * Math.PI) / 180;
const PITCH = (45 * Math.PI) / 180;
export const YAW_COS = Math.cos(YAW);
export const YAW_SIN = Math.sin(YAW);
export const PITCH_SIN = Math.sin(PITCH);
export const PITCH_COS = Math.cos(PITCH);
const FLOOR_MATRIX = `matrix(${YAW_COS} ${-YAW_SIN * PITCH_SIN} ${YAW_SIN} ${YAW_COS * PITCH_SIN} 0 0)`;

export function project(x, y, z = 0, output = {}) {
    const depthAxis = y * YAW_COS - x * YAW_SIN;
    output.x = x * YAW_COS + y * YAW_SIN;
    output.y = depthAxis * PITCH_SIN - z * PITCH_COS;
    output.depth = depthAxis;
    return output;
}

const box = (x, y, w, h, r, fill, extra = '') =>
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" ${extra}/>`;
const path = (d, fill, extra = '') => `<path d="${d}" fill="${fill}" ${extra}/>`;
const oval = (x, y, w, h, fill, extra = '') =>
    `<ellipse cx="${x}" cy="${y}" rx="${w}" ry="${h}" fill="${fill}" ${extra}/>`;
const line = (d, color, width = 1, extra = '') =>
    path(
        d,
        'none',
        `stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" ${extra}`,
    );
const range = (count, fn) => Array.from({ length: count }, (_, index) => fn(index)).join('');
const fill = (id) => `url(#${id})`;
const lg = (id, colors, direction = 'x2="0" y2="100%"') =>
    `<linearGradient id="${id}" ${direction}>${colors.map((color, i) => `<stop offset="${i / (colors.length - 1)}" stop-color="${color}"/>`).join('')}</linearGradient>`;
const rg = (id, color, opacity) =>
    `<radialGradient id="${id}"><stop stop-color="${color}" stop-opacity="${opacity}"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient>`;

const sheetDefs = [
    lg('base-dusk', ['#53485f', '#202837', '#131f2e']),
    lg('satin', ['#fffcf3', '#dfedee', '#a4b5ca', '#e7e6de'], 'x2="100%" y2="70%"'),
    lg('metal-wall', ['#66828d', '#333b55', '#232537']),
    lg('chrome', ['#627f90', '#b9e1eb', '#f5fcf8', '#7f8ca4', '#27354e'], 'x2="100%" y2="0"'),
    lg('glass-cyan', ['#e2ffff', '#6ff9ee', '#14babf', '#084e76'], 'x2="92%" y2="95%"'),
    lg('glass-pink', ['#fff1f0', '#ff9da0', '#ec537e', '#672b66'], 'x2="92%" y2="95%"'),
    lg('glass-amber', ['#ffffd0', '#ffd061', '#ff9b39', '#a64c24'], 'x2="92%" y2="95%"'),
    lg('coil-metal', ['#635286', '#e4d9fc', '#bfa0e7', '#7461aa'], 'x2="100%" y2="0"'),
    lg('cobalt', ['#1c4088', '#618ce8', '#315bbb', '#15326c', '#23305e'], 'x2="100%" y2="0"'),
    lg('turquoise', ['#217d83', '#80f2eb', '#21adbf', '#16516f', '#204265'], 'x2="100%" y2="0"'),
    lg('salmon', ['#b75052', '#ffb38e', '#ef5170', '#a02c61', '#682a5c'], 'x2="100%" y2="0"'),
    lg('brass', ['#fff4b1', '#ffdc64', '#d3903a', '#8a5031']),
    lg('part-top', ['#f1d085', '#c99855']),
    lg('window', ['#ff9c21', '#ffdf60', '#fffab4', '#fff8de']),
    lg('enamel', ['#fdfaff', '#fffaf0', '#edf0f5', '#bbc8de'], 'x2="75%" y2="100%"'),
    lg('solder', ['#fffff4', '#bbcddb', '#7486a2', '#253857'], 'x2="90%" y2="100%"'),
    lg('indigo-chip', ['#686b8d', '#444969', '#2b314c'], 'x2="58%" y2="100%"'),
    lg('banner', ['#55b8ff', '#2982ec', '#2954b8', '#1753be'], 'x2="80%" y2="100%"'),
    lg('copper', ['#873e27', '#ffd690', '#f3803e', '#763430', '#fac573'], 'x2="100%" y2="0"'),
    lg('contact', ['#404563', '#151f32', '#313d53']),
    rg('lamp-halo', '#ffb429', 0.82),
    rg('soft-occlusion', '#10142c', 0.7),
    rg('shadow', '#022328', 0.66),
    rg('amber-glow', '#ffd673', 0.75),
    rg('mint-glow', '#7ffff2', 0.65),
    rg('red-glow', '#ff6689', 0.69),
].join('');

function chipIcon(x, y, scale, color) {
    return `<g transform="translate(${x} ${y}) scale(${scale})">${box(-8, -7, 16, 14, 2, 'none', `stroke="${color}" stroke-width="2"`)}
        ${range(3, (i) => line(`M${-5 + 5 * i} -10v3m0 14v3 M-11 ${-4 + i * 4}h3 M8 ${-4 + i * 4}h3`, color, 1.45))}
        ${oval(-2.7, -0.5, 1, 1, color)}${oval(2.7, -0.5, 1, 1, color)}
        ${line('M-2 2.8q2 1.5 4 0', color, 1.1)}</g>`;
}

// 특수 공격의 예고·발사 효과 색과 높이. 병사 크기(scale)가 없으면 기본 크기로 그린다.
export const SPECIAL_ART = {
    artillery: {
        scale: 0.9,
        top: 47,
        shadow: [0.65, 0.55],
        accent: '#ffd291',
        hot: '#fff4cb',
        glow: 'glow',
        muzzleHeight: 44,
    },
    piercer: {
        scale: 0.86,
        top: 42,
        shadow: [0.5, 0.5],
        accent: '#acbdff',
        hot: '#ecf3ff',
        glow: 'mintGlow',
    },
    charger: {
        scale: 0.94,
        top: 42,
        shadow: [0.7, 0.55],
        accent: '#ffb586',
        hot: '#fff0ce',
        glow: 'glow',
    },
    electric: {
        scale: 0.9,
        top: 51,
        shadow: [0.5, 0.5],
        accent: '#d1b1ff',
        hot: '#faf0ff',
        glow: 'mintGlow',
    },
    repair: {
        scale: 0.85,
        top: 42,
        shadow: [0.5, 0.5],
        accent: '#99edc6',
        hot: '#f1ffdc',
        glow: 'mintGlow',
    },
    bomber: {
        top: 52,
        shadow: [0.46, 0.5],
        accent: '#ffbd5e',
        hot: '#fff1a8',
        glow: 'glow',
    },
};

// Fixed world assets are authored in the same XYZ coordinates as the deck.
// No hand-drawn sprite slant: roofs, walls, markings, and bases share project().
const xy = ([x, y, z = 0]) => {
    const p = project(x, y, z);
    return `${Number(p.x.toFixed(4))} ${Number(p.y.toFixed(4))}`;
};
const polygon3 = (points, color, extra = '') => path(`M${points.map(xy).join('L')}Z`, color, extra);
const line3 = (points, color, width = 1, extra = '') =>
    line(`M${points.map(xy).join('L')}`, color, width, extra);

function box3(x, y, z, w, d, height, top, front, side) {
    const x0 = x - w / 2,
        x1 = x + w / 2;
    const y0 = y - d / 2,
        y1 = y + d / 2;
    const z1 = z + height;
    return (
        polygon3(
            [
                [x0, y0, z],
                [x0, y1, z],
                [x0, y1, z1],
                [x0, y0, z1],
            ],
            side,
        ) +
        polygon3(
            [
                [x0, y1, z],
                [x1, y1, z],
                [x1, y1, z1],
                [x0, y1, z1],
            ],
            front,
        ) +
        polygon3(
            [
                [x0, y0, z1],
                [x1, y0, z1],
                [x1, y1, z1],
                [x0, y1, z1],
            ],
            top,
        ) +
        line3(
            [
                [x0, y0, z1],
                [x0, y1, z1],
                [x1, y1, z1],
            ],
            '#fff9dd',
            0.7,
            'opacity=".58"',
        )
    );
}

function topSurface(x, y, z, content) {
    const p = project(x, y, z);
    return `<g transform="translate(${p.x} ${p.y})"><g transform="${FLOOR_MATRIX}">${content}</g></g>`;
}

function wallSurface(axis, x, y, z, content) {
    const p = project(x, y, z);
    const a = axis === 'x' ? YAW_COS : YAW_SIN;
    const b = axis === 'x' ? -YAW_SIN * PITCH_SIN : YAW_COS * PITCH_SIN;
    return `<g transform="matrix(${a} ${b} 0 ${PITCH_COS} ${p.x} ${p.y})">${content}</g>`;
}

function atWorld(x, y, z, content, scale = 1) {
    const p = project(x, y, z);
    return `<g transform="translate(${p.x} ${p.y}) scale(${scale})">${content}</g>`;
}

function shadow3(w, d, strength = 0.42, primitives = SVG_PRIMITIVES) {
    const { topSurface } = primitives;
    return topSurface(
        3,
        5,
        0.1,
        oval(2, 1, w * 0.72, d * 0.77, fill('soft-occlusion')) +
            box(-w / 2 - 3, -d / 2 - 3, w + 6, d + 6, 5, '#121b38', `opacity="${strength}"`),
    );
}

function windowRow(length, z, count, tall = false) {
    const gap = length / (count + 1);
    const width = Math.min(9, gap * 0.65);
    const height = tall ? 15 : 11;
    return range(count, (i) => {
        const x = -length / 2 + gap * (i + 1) - width / 2;
        return (
            box(x - 1.5, z - 1, width + 3, height + 3, 2, '#ffe3b4') +
            box(x - 1.5, z - 2, width + 3, height + 3, 2, fill('contact')) +
            oval(x + width / 2, z + height / 2, width + 4, height + 5, fill('lamp-halo')) +
            box(x, z, width, height, 1.2, fill('window')) +
            path(`M${x} ${z + height * 0.6}l${width} ${-height * 0.34}v2.3l${-width} ${height * 0.34}z`, '#fff', 'opacity=".42"') +
            line(`M${x + 1} ${z + height - 1}h${width - 2}`, '#ffffed', 1.3)
        );
    });
}

// These details are composited once into the same roof and window sprites.
function facade(length, height, panes, tall) {
    const x = -length / 2;
    return box(x, 2, length, 4, 0, '#141834', 'opacity=".32"') +
        box(x, height - 10, length, 6, 0, '#181a36', 'opacity=".28"') +
        box(x, 3, 1.6, height - 7, 0, '#fff5e2', 'opacity=".58"') +
        box(-x - 2, 3, 2, height - 7, 0, '#172341', 'opacity=".26"') +
        (tall ? box(x, height / 2 - 1, length, 2.5, 0, '#4a5874') : '') +
        windowRow(length - 8, height < 50 ? 8 : 11, panes, height >= 56) +
        (tall ? windowRow(length - 8, height / 2 + 4, panes) : '');
}

function ceramicCover(w, d, roof) {
    return box(-w / 2, -d / 2, w, d, 3, fill('enamel')) +
        box(1 - w / 2, 1 - d / 2, w - 2, d - 2, 2, roof, 'opacity=".65"') +
        box(3 - w / 2, 3 - d / 2, w - 6, d - 6, 1.5, 'none',
            'stroke="#7887a2" stroke-width=".8" opacity=".5"') +
        range(4, (i) => {
            const x = (i & 1 ? 1 : -1) * (w / 2 - 5);
            const y = (i & 2 ? 1 : -1) * (d / 2 - 5);
            return oval(x, y + 0.9, 2, 2, '#a9a4ab') +
                oval(x, y, 1.9, 1.9, fill('brass')) +
                oval(x - 0.6, y - 0.6, 0.9, 0.7, '#fffadc');
        });
}

function dish(x, y, z, scale = 1, primitives = SVG_PRIMITIVES) {
    const { line3, atWorld } = primitives;
    return (
        line3(
            [
                [x, y, z],
                [x, y, z + 15 * scale],
            ],
            '#647484',
            2.4 * scale,
        ) +
        atWorld(
            x,
            y,
            z + 19 * scale,
            `${oval(0, 0, 13, 7, '#f9edcf', 'transform="rotate(-40)" stroke="#8c959f" stroke-width="1"')}
            ${path('M-10 7q10-3 19-15q5 10-11 17z', '#fffcdf')}
            ${line('M-2 2l9-13', '#9a8e7f', 1.2)}${oval(8, -12, 2.2, 2.2, '#f8cc70')}`,
            scale,
        )
    );
}

export const FACILITY_HEIGHTS = {
    core: 64,
    factory: 46,
    generator: 28,
    housing: 56,
    lab: 38,
    repair: 32,
};

export const TURRET_ART = {
    rapidTurret: { muzzleHeight: 27, accent: '#84fff0', hot: '#eafffc' },
    capacitorTurret: { muzzleHeight: 33, accent: '#ffc35e', hot: '#fff4c0' },
    coilTurret: { muzzleHeight: 49, accent: '#c7a0ff', hot: '#f8e5ff' },
    pulseTurret: { muzzleHeight: 46, accent: '#ff9b4a', hot: '#fff4c0' },
};
// 압착기 추의 높이: 대기, 충전(예고), 내려찍음.
const STAMP_LIFT = { idle: 8, charge: 22, slam: 0 };

// 앞뒤 순서는 시점(-x, +y)을 따른다: 뒤 기둥, 축, 추, 앞 기둥.
function stampArt(w, state, primitives = SVG_PRIMITIVES) {
    const {box3,topSurface,group} = primitives;
    const lift = STAMP_LIFT[state];
    const post = (x) => box3(x, 0, 8, 6, 12, 34, '#fff0c8', '#d8b675', '#ae8558');
    return (
        box3(0, 0, 8, 26, 26, 3, '#667b87', '#435663', '#374855') +
        group(w / 2 - 8, 0, () => post(w / 2 - 8)) +
        group(0, 0, () =>
            (lift ? box3(0, 0, 11, 8, 8, lift, '#dfe7ea', '#9aa9b2', '#7b8a94') : '') +
            box3(0, 0, 11 + lift, 24, 24, 12, '#fff0c8', '#e8a438', '#b87a24') +
            topSurface(0, 0, 23.1 + lift,
                `<circle r="7" fill="${state === 'idle' ? '#c9884a' : '#fff4c0'}" stroke="#b87a24" stroke-width="2"/>`)) +
        group(-w / 2 + 8, 0, () => post(-w / 2 + 8))
    );
}

const SVG_PRIMITIVES = { box3, topSurface, wallSurface, line3, atWorld, shadow3, dish, group: (_x, _y, draw) => draw() };

function turretArt(type, w, d, state = 'idle', primitives = SVG_PRIMITIVES) {
    const { box3, topSurface, wallSurface, atWorld, shadow3, group } = primitives;
    const { muzzleHeight, accent, hot } = TURRET_ART[type];
    let result =
        shadow3(w, d, 0.3) +
        box3(0, 0, 0, w, d, 4, '#d8ccb0', '#82756b', '#675f69') +
        box3(0, 0, 4, w - 4, d - 4, 4, '#667b87', '#435663', '#374855') +
        topSurface(
            0,
            0,
            8.1,
            range(4, (i) =>
                oval(
                    (i & 1 ? 1 : -1) * (w / 2 - 5),
                    (i & 2 ? 1 : -1) * (d / 2 - 5),
                    1.55,
                    1.55,
                    '#ffe0a0',
                ),
            ),
        );

    if (type === 'pulseTurret') {
        result += stampArt(w, state, primitives);
    } else if (type === 'rapidTurret') {
        result += box3(0, 0, 8, 17, 19, 6, '#afced0', '#597985', '#426270');
        for (const offset of [6, -6]) {
            result += group(offset, 0, () => {
                let parts = '';
                parts += box3(
                    offset,
                    0,
                    14,
                    7,
                    16,
                    muzzleHeight - 14,
                    '#e7fbeb',
                    '#437d85',
                    '#28545f',
                );
                parts += topSurface(
                    offset,
                    0,
                    muzzleHeight + 0.1,
                    box(-2.25, -5, 4.5, 10, 1.5, '#287487') + line('M0 -3.5v7', accent, 1.4),
                );
                parts += wallSurface(
                    'x',
                    offset,
                    8.1,
                    muzzleHeight - 4,
                    line('M-1.4 0h2.8', hot, 1.5),
                );
                return parts;
            });
        }
    } else if (type === 'capacitorTurret') {
        result += box3(0, 0, 8, w - 17, 18, 10, '#ae8565', '#78523e', '#634638');
        const top = project(0, 0, muzzleHeight).y;
        const bottom = project(0, 0, 14).y;
        const radius = 13;
        const rim = radius * PITCH_SIN;
        result += group(21,0,()=>atWorld(21, 0, 13, box(-3, -10, 6, 13, 2, fill('brass'))));
        result += group(0,0,()=>atWorld(0,0,0,
            path(`M-${radius} ${top}H${radius}V${bottom}a${radius} ${rim} 0 0 1 -${radius * 2} 0Z`,fill('glass-amber')) +
            oval(0, top, radius + 1, rim, fill('brass')) +
            oval(0, top, radius - 3, rim - 2, '#9b572e') +
            oval(0, top, radius - 6, rim - 4, accent) +
            line(`M-8 ${top + 6}v6`, hot, 1.6)));
        result += group(-21,0,()=>atWorld(-21, 0, 13, box(-3, -10, 6, 13, 2, fill('brass'))));
    } else {
        result += box3(0, 0, 8, 18, d - 18, 6, '#a095bc', '#655372', '#514663');
        result += topSurface(0, 0, 14.1, line(`M0 ${-d / 2 + 10}V${d / 2 - 10}`, accent, 2));
        result += box3(0, 0, 14, 8, 9, muzzleHeight - 14, '#e2d9f3', '#836997', '#645580');
        for (const level of [18, 24, 30, 36, 42]) {
            const radius = 9.5 - (level - 18) * 0.11;
            result += atWorld(
                0,
                0,
                level,
                oval(0, 1.5, radius, radius * PITCH_SIN, '#695085') +
                    oval(0, 0, radius, radius * PITCH_SIN, fill('coil-metal')) +
                    oval(0, 0, radius * 0.42, radius * 0.33, '#514664'),
            );
        }
        result += atWorld(
            0,
            0,
            muzzleHeight,
            oval(0, 0, 6, 4.6, accent) + oval(-1, -1.2, 3.2, 2.2, hot),
        );
    }
    return result;
}

function facilityArt(type, state, primitives = SVG_PRIMITIVES) {
    const { box3, topSurface, wallSurface, line3, atWorld, shadow3, dish, group } = primitives;
    const spec = CONFIG.buildings[type];
    const w = spec.w * CELL.width - 6;
    const d = spec.h * CELL.height - 6;
    const footprint = `${spec.w * CELL.width} ${spec.h * CELL.height}`;
    if (spec.weapon)
        return `<g data-asset="${type}" data-footprint="${footprint}">${turretArt(type, w, d, state, primitives)}</g>`;
    const [roof, wall, side, trim] = {
        core: ['#fff2dc', '#9d8490', '#3e4867', '#2a65ae'],
        factory: ['#f3eadf', '#d7cba8', '#596e92', '#2b71c7'],
        generator: ['#fff0c8', '#d8b675', '#ae8558', '#f3b53e'],
        housing: ['#f1f6d7', '#bdcba9', '#829f91', '#6aa775'],
        lab: ['#e5f7f4', '#b0d4d5', '#6a9eab', '#51bccc'],
        repair: ['#e9e6fa', '#c5bbdc', '#9486ae', '#9d78d3'],
    }[type];
    const bodyW = w - 6,
        bodyD = d - 6;
    const h = FACILITY_HEIGHTS[type];
    const tall = h >= 46;
    let result =
        shadow3(w, d, 0.28) +
        box3(0, 0, 0, w, d, 4, '#d1c2a5', '#756d70', '#606575') +
        box3(0, 0, 4, bodyW, bodyD, h - 4, roof, wall, side);
    result += wallSurface('x', 0, bodyD / 2 + 0.1, h,
        facade(bodyW, h, spec.w * 2 - 1, tall), true);
    result += wallSurface('y', -bodyW / 2 - 0.1, 0, h,
        facade(bodyD, h, spec.h * 2 - 1, tall), true);
    result += box3(0, 0, h - 3, bodyW + 2, bodyD + 2, 3, roof, trim, trim);
    result += topSurface(0, 0, h + 0.05, ceramicCover(bodyW + 2, bodyD + 2, roof));
    result += line3(
        [
            [-bodyW / 2, bodyD / 2, 5],
            [bodyW / 2, bodyD / 2, 5],
        ],
        '#eaddb8',
        1.5,
    );
    result += line3(
        [
            [-bodyW / 2, -bodyD / 2, 5],
            [-bodyW / 2, bodyD / 2, 5],
        ],
        '#bbc1b9',
        1.3,
    );
    if (type === 'core') {
        result += box3(-5, -4, h, 28, 27, 3, '#fff8ed', '#867484', '#525567');
        result += topSurface(-5, -4, h + 3.1, chipIcon(0, 0, 1.1, '#344059'));
        result += dish(17, -17, h + 1, 0.8);
        result += line3(
            [
                [-22, -16, h],
                [-22, -16, h + 20],
            ],
            '#5f6c76',
            2,
        );
        result += atWorld(
            -22,
            -16,
            h + 21,
            oval(0, 0, 13, 13, fill('lamp-halo')) +
                oval(0, 0, 4.3, 4.3, '#ffbd39') + oval(-0.25, -0.5, 3.2, 3.2, '#fffbe1'),
        );
        result += wallSurface(
            'x',
            11,
            bodyD / 2 + 1,
            h - 8,
            line('M-8 -2h16', '#ba995a', 2.4) +
                path('M-7 0H7v32l-7-3-7 3z', fill('banner'), 'stroke="#a1d9ff" stroke-width=".9"') +
                chipIcon(0, 14, 0.55, '#fff8de'),
        );
    } else if (type === 'factory') {
        result += box3(-13, -1, h, 17, 14, 5, '#8596a2', '#50728c', '#43657c');
        const crane = [
            [-13, -1, h + 5],
            [-13, -1, h + 24],
            [6, -1, h + 27],
            [17, -1, h + 18],
            [17, -1, h + 11],
        ];
        result += line3(crane, '#ad5924', 6) + line3(crane, '#ffbd2e', 4.4);
        for (const [x, y, z] of crane.slice(1, 4))
            result += atWorld(x, y, z, oval(0, 0, 3.7, 3.7, fill('brass')) + oval(0, 0, 2.3, 2.3, fill('contact')));
        result += line3(
            [
                [13, -1, h + 10],
                [17, -1, h + 7],
                [21, -1, h + 10],
            ],
            '#647385',
            1.6,
        );
        result += topSurface(
            12,
            5,
            h + 0.1,
            range(3, (i) => box(-7 + i * 5, -4, 3, 8, 0.6, '#738b95')),
        );
    } else if (type === 'generator') {
        result += group(0,-16,()=>atWorld(0, -16, h, capacitor('cobalt'), 0.44));
        result += group(0,13,()=>atWorld(0, 13, h, capacitor('turquoise'), 0.38));
        result += wallSurface(
            'y',
            -bodyW / 2 - 0.2,
            0,
            h - 9,
            path('M1 -1l-7 10h6l-2 9L8 5H2l4-7z', '#fff7ba'),
        );
    } else if (type === 'housing') {
        result += box3(0, 0, h, bodyW - 7, bodyD - 12, 3, '#abc394', '#658b6c', '#567a6a');
        result += topSurface(
            0,
            0,
            h + 3.1,
            range(4, (i) =>
                box(-bodyW / 2 + 5, -bodyD / 2 + 8 + i * 10, bodyW - 10, 6, 1, '#dae8b4'),
            ),
        );
        result += box3(0, -bodyD / 2 + 8, h + 3, 7, 8, 8, '#e8f0be', '#93af7f', '#6c8b75');
    } else if (type === 'lab') {
        result += topSurface(
            12,
            0,
            h + 0.1,
            box(-10, -9, 20, 18, 2, '#7eaeb7') +
                range(3, (i) => line(`M${-6 + i * 6} -7v14`, '#c9eeec', 1)),
        );
        result += dish(-15, 0, h, 0.72);
    } else {
        result += box3(0, 0, h, bodyW - 5, bodyD - 5, 3, '#9d8bc3', '#78689e', '#6c5e90');
        result += topSurface(0, 0, h + 3.1, line('M-6 0h12M0 -6v12', '#fff2d8', 3.1));
    }
    return `<g data-asset="${type}" data-footprint="${footprint}">${result}</g>`;
}

function capacitor(color, surface = false) {
    const heightScale = surface ? 0.67 : 1;
    const radius = 17;
    const bottom = project(0, 0, 4 * heightScale).y;
    const top = project(0, 0, 57 * heightScale).y;
    const shadow = surface ? project(0, 3) : { x: 2, y: 2 };
    const ry = radius * PITCH_SIN;
    const rimHeight = 4 * heightScale;
    return `${oval(shadow.x + 4, shadow.y + 3, 24, 24 * PITCH_SIN, fill('soft-occlusion'))}
        ${oval(0, 1, 19, 19 * PITCH_SIN, fill('contact'))}
        ${oval(0, 0, 19, 19 * PITCH_SIN, fill('brass'))}
        ${oval(0, bottom, 18, 18 * PITCH_SIN, '#b5c6c6')}
        ${path(`M${-radius} ${top}H${radius}V${bottom}a${radius} ${ry} 0 0 1 ${-radius * 2} 0Z`, fill(color))}
        ${path(`M${-radius} ${bottom - rimHeight}a${radius} ${ry} 0 0 0 ${radius * 2} 0v${rimHeight}a${radius} ${ry} 0 0 1 ${-radius * 2} 0z`, fill('chrome'))}
        ${oval(0, top, radius, ry, fill('chrome'))}
        ${oval(0, top - 0.5, 14, 14 * PITCH_SIN, '#394368')}
        ${oval(0, top - 1, 13, 13 * PITCH_SIN, fill('satin'))}
        ${topSurface(0, 0, 58 * heightScale, line('M-7 1H7M1 -7V7', '#fff4da', 1.7) + line('M-7 0H7M0 -7V7', '#626e90', 1.4))}
        ${line(`M-9 ${top + 10 * heightScale}v${20 * heightScale}`, '#b0e4ee', 2.3, 'opacity=".75"')}
        ${path(`M8 ${top + 12 * heightScale}l5 ${-3 * heightScale}v${29 * heightScale}l-5 ${3 * heightScale}z`, '#edf6db', 'opacity=".65"')}`;
}

function led(color, glow, surface = false) {
    const heightScale = surface ? 0.74 : 1;
    const bottom = project(0, 0, 6 * heightScale).y;
    const top = project(0, 0, 36 * heightScale).y;
    const capCurve = top + 8 * heightScale;
    const capRise = top - 7 * heightScale;
    return (
        shadow3(31, 31, 0.25) +
        box3(0, 0, 0, 30, 30, 4 * heightScale, '#c5af7b', '#847963', '#69716e') +
        oval(0, bottom, 14, 14 * PITCH_SIN, '#dec18a') +
        path(
            `M-11 ${bottom}V${capCurve}C-11 ${capRise} 11 ${capRise} 11 ${capCurve}V${bottom}Q0 ${bottom + 12 * heightScale} -11 ${bottom}Z`,
            fill(color),
        ) +
        oval(0, bottom - 4 * heightScale, 27, surface ? 27 * PITCH_SIN : 23, fill(glow)) +
        oval(0, bottom + 1, 10, 5 * heightScale, fill(glow)) +
        line(`M-9 ${bottom}q8 ${9 * heightScale} 18 0`, '#f3ffff', 1, 'opacity=".65"') +
        line(`M-5 ${top + 4 * heightScale}v${12 * heightScale}`, '#ffffec', 2.7, 'opacity=".8"') +
        oval(-3, top + 2 * heightScale, 2.3, 2.3 * heightScale, '#fffbe4') +
        line(
            `M1 ${bottom - heightScale}v${-12 * heightScale}l5 ${-3 * heightScale}`,
            '#fff2c5',
            1.6,
            'opacity=".8"',
        )
    );
}

function resistor(surface = false) {
    const heightScale = surface ? 0.79 : 1;
    const bodyRadius = 9;
    const centerZ = 15;
    const segments = Array.from({ length: 8 }, (_, i) => {
        const a = (i * Math.PI) / 4,
            b = ((i + 1) * Math.PI) / 4;
        const p = [Math.cos(a) * bodyRadius, centerZ + Math.sin(a) * bodyRadius];
        const q = [Math.cos(b) * bodyRadius, centerZ + Math.sin(b) * bodyRadius];
        return {
            p: [p[0], p[1] * heightScale],
            q: [q[0], q[1] * heightScale],
            depth: (p[0] + q[0]) / 2,
            light: (p[1] + q[1]) / 2 - centerZ,
        };
    }).sort((a, b) => a.depth - b.depth);
    let art = shadow3(90, 19, 0.22);
    for (const side of [-1, 1]) {
        const wire = [
            [side * 48, 0, heightScale],
            [side * 37, 0, heightScale],
            [side * 30, 0, centerZ * heightScale],
            [side * 22, 0, centerZ * heightScale],
        ];
        const leads = line3(wire, '#687e8c', 4) + line3(wire, '#e6efdf', 2.1);
        const pad = topSurface(side * 48, 0, 0,
            oval(0, 0, 8, 8, fill('brass')) + oval(0, 0, 5, 5, fill('solder')));
        art += surface ? pad + leads : leads + pad;
    }
    for (const { p, q, light } of segments) {
        const drawFace = (left, right, fill) =>
            polygon3([[left, ...p], [right, ...p], [right, ...q], [left, ...q]], fill);
        const color = light > 4 ? '#fff1ce' : light > 0 ? '#d7ac88' : '#775462';
        art += drawFace(-27, 27, color);
        for (const [x, color] of [
            [-26, '#b99364'],
            [-17, '#b55055'],
            [-6, '#485481'],
            [5, '#297b7b'],
            [20, '#c58a35'],
        ]) {
            art += drawFace(x, x + 4, color);
        }
    }
    return (
        art +
        line3(
            [
                [-23, -4, 22 * heightScale],
                [22, -4, 22 * heightScale],
            ],
            '#fff0bf',
            1.1,
            'opacity=".7"',
        )
    );
}

function fixedChip(surface = false) {
    const heightScale = surface ? 0.78 : 1;
    let art =
        shadow3(80, 54, 0.38) +
        box3(0, 0, 0, 80, 54, 3 * heightScale, '#c19c55', '#8d6f40', '#78643e');
    function pins(side) {
        return range(6, (i) => {
            const x = -31 + i * 12.4;
            const y = side * 17;
            const segments = [
                [x, y, 14 * heightScale],
                [x, y + side * 8, 14 * heightScale],
                [x, y + side * 13, 3 * heightScale],
                [x, y + side * 19, heightScale],
            ];
            return segments
                .slice(0, -1)
                .map((a, j) => {
                    const b = segments[j + 1];
                    return (
                        polygon3(
                            [
                                [a[0] - 2.5, a[1], a[2]],
                                [a[0] + 2.5, a[1], a[2]],
                                [b[0] + 2.5, b[1], b[2]],
                                [b[0] - 2.5, b[1], b[2]],
                            ],
                            fill('satin'),
                        ) +
                        line3(
                            [
                                [a[0] - 2.5, a[1], a[2]],
                                [b[0] - 2.5, b[1], b[2]],
                            ],
                            '#f4fbeb',
                            0.75,
                        )
                    );
                })
                .join('');
        });
    }
    art += pins(-1);
    art += box3(0, 0, 5 * heightScale, 73, 36, 15 * heightScale, fill('indigo-chip'), '#1d243c', '#353951');
    art += topSurface(
        0,
        0,
        20.1 * heightScale,
        box(-34, -15.5, 68, 31, 3, 'none', 'stroke="#a9b7d0" opacity=".42"') +
            chipIcon(0, 0, 1.1, '#ffd798') +
            oval(-28, 0, 3.2, 3.2, fill('contact')) +
            oval(-28, 0, 1.8, 1.8, fill('brass')) +
            range(3, (i) => box(18, i * 4 - 5, i === 2 ? 8 : 12, 1.2, 0.5, '#9ba2ba')),
    );
    art += pins(1);
    return art;
}

function crate(heavy = false) {
    const top = heavy ? '#9ec9d3' : '#efc585';
    const front = heavy ? '#5c8ba0' : '#bd8e52';
    const side = heavy ? '#59718c' : '#966f43';
    return (
        shadow3(27, 24, 0.27) +
        box3(0, 0, 0, 27, 24, 17, top, front, side) +
        topSurface(0, 0, 17.1, line('M-8 -11V11M8 -11V11', heavy ? '#d5ede0' : '#ffe0a2', 2.7)) +
        wallSurface('x', 0, 12.1, 17, line('M-8 0v17M8 0v17', heavy ? '#bddcd6' : '#e2b874', 2.3)) +
        topSurface(0, 0, 17.2, box(-3, -3, 6, 6, 0.8, heavy ? '#efffed' : '#fff6c2'))
    );
}

function spool(surface = false) {
    const heightScale = surface ? 0.77 : 1;
    const radius = 19;
    const bottom = project(0, 0, 4 * heightScale).y;
    const top = project(0, 0, 30 * heightScale).y;
    const shadow = surface ? project(0, 3) : { x: 2, y: 2 };
    const ry = radius * PITCH_SIN;
    return (
        oval(shadow.x + 4, shadow.y + 2, 29, 29 * PITCH_SIN, fill('soft-occlusion')) +
        oval(0, 0, 22, 22 * PITCH_SIN, '#a1a995') +
        oval(0, bottom, 22, 22 * PITCH_SIN, '#697c80') +
        path(`M-17 ${top}H17V${bottom}a17 ${17 * PITCH_SIN} 0 0 1 -34 0Z`, fill('copper')) +
        range(4, (i) =>
            path(
                `M-17 ${top + (3 + i * 4) * heightScale}a17 ${17 * PITCH_SIN} 0 0 0 34 0`,
                'none',
                'stroke="#6e3e34" stroke-width="1"',
            ),
        ) +
        oval(0, top, radius, ry, fill('chrome')) +
        oval(0, top - 1, 16, 16 * PITCH_SIN, fill('satin')) +
        oval(0, top, 10, 10 * PITCH_SIN, fill('solder')) +
        oval(0, top, 6, 6 * PITCH_SIN, '#1c383e')
    );
}

function facilitySprite(type, state) {
    const spec = CONFIG.buildings[type];
    const width = (spec.w * CELL.width + spec.h * CELL.height) * YAW_COS;
    const floorHalfHeight =
        (spec.w * CELL.width + spec.h * CELL.height) * 0.5 * YAW_COS * PITCH_SIN;
    const artHeight = TURRET_ART[type]?.muzzleHeight ?? FACILITY_HEIGHTS[type] + 38;
    const top = -floorHalfHeight - artHeight * PITCH_COS - 8;
    const bottom = floorHalfHeight + 8;
    const left = Math.floor(-width / 2 - 8);
    const above = Math.floor(top);
    return [
        left,
        above,
        Math.ceil(width / 2 + 8) - left,
        Math.ceil(bottom) - above,
        facilityArt(type, state),
    ];
}

const partsMark = `<circle r="11" fill="#fff6cf" stroke="#583f26" stroke-width="2"/>
    <path d="M-6-4 0-7 6-4v8L0 7-6 4Z" fill="#e8a438" stroke="#a06b28" stroke-width="1.2"/>
    <path d="m-6-4 6 3 6-3M0-1v8M-3-5.5l6 3" fill="none" stroke="#fff6d5" stroke-width="1.6"/>`;
const energyMark = `<circle r="11" fill="#155657" stroke="#d3fff0" stroke-width="1.7"/>
    <path d="M1-8-6 2h5l-1 6L7-3H2l2-5Z" fill="#a8ffe7"/>`;
const SPRITES = {
    // Surface mounts use their own world height with the full board projection.
    'surface:fixedChip': [-61, -65, 132, 112, fixedChip(true)],
    'surface:resistor': [-60, -48, 120, 86, resistor(true)],
    'surface:spool': [-37, -42, 74, 68, spool(true)],
    'surface:capBlue': [-29, -59, 63, 84, capacitor('cobalt', true)],
    'surface:capTeal': [-29, -59, 63, 84, capacitor('turquoise', true)],
    'surface:capPink': [-29, -59, 63, 84, capacitor('salmon', true)],
    'surface:ledGreen': [-31, -47, 69, 70, led('glass-cyan', 'mint-glow', true)],
    'surface:ledPink': [-31, -47, 69, 70, led('glass-pink', 'red-glow', true)],
    'surface:ledAmber': [-31, -47, 69, 70, led('glass-amber', 'amber-glow', true)],
    partsMark: [-14, -14, 28, 28, partsMark],
    energyMark: [-14, -14, 28, 28, energyMark],
    shadow: [-34, -12, 68, 24, oval(0, 0, 34, 12, fill('shadow'))],
    glow: [-24, -24, 48, 48, oval(0, 0, 24, 24, fill('amber-glow'))],
    mintGlow: [-24, -24, 48, 48, oval(0, 0, 24, 24, fill('mint-glow'))],
    dangerGlow: [-24, -24, 48, 48, oval(0, 0, 24, 24, fill('red-glow'))],
    core: facilitySprite('core'),
    factory: facilitySprite('factory'),
    generator: facilitySprite('generator'),
    housing: facilitySprite('housing'),
    lab: facilitySprite('lab'),
    repair: facilitySprite('repair'),
    rapidTurret: facilitySprite('rapidTurret'),
    capacitorTurret: facilitySprite('capacitorTurret'),
    coilTurret: facilitySprite('coilTurret'),
    pulseTurret: facilitySprite('pulseTurret'),
    'pulseTurret:charge': facilitySprite('pulseTurret', 'charge'),
    'pulseTurret:slam': facilitySprite('pulseTurret', 'slam'),
    capBlue: [-29, -59, 58, 80, capacitor('cobalt')],
    capTeal: [-29, -59, 58, 80, capacitor('turquoise')],
    capPink: [-29, -59, 58, 80, capacitor('salmon')],
    ledGreen: [-31, -47, 62, 70, led('glass-cyan', 'mint-glow')],
    ledPink: [-31, -47, 62, 70, led('glass-pink', 'red-glow')],
    ledAmber: [-31, -47, 62, 70, led('glass-amber', 'amber-glow')],
    resistor: [-60, -48, 120, 86, resistor()],
    fixedChip: [-61, -65, 132, 112, fixedChip()],
    crate: [-27, -45, 58, 70, crate()],
    heavyCrate: [-27, -45, 58, 70, crate(true)],
    spool: [-37, -42, 74, 68, spool()],
};

function svg(w, h, viewBox, defs, content) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${viewBox}"><defs>${defs}</defs>${content}</svg>`;
}

function loadSvg(device, w, h, markup) {
    return new Promise((resolve, reject) => {
        const source = new Image();
        source.onload = () => {
            try {
                const region = device.textureAtlas.allocate(w, h);
                device.textureAtlas.upload(region, source);
                resolve(region);
            } catch (error) {
                reject(error);
            }
        };
        source.onerror = () => reject(new Error('PCB artwork failed to load'));
        source.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
    });
}

async function createSpriteSheet(device) {
    const density = 2;
    const width = 1280;
    const sprites = {};
    let x = 2;
    let y = 2;
    let rowHeight = 0;
    let content = '';
    for (const [name, [left, top, w, h, markup]] of Object.entries(SPRITES)) {
        if (x + w * density + 2 > width) {
            y += rowHeight + 4;
            x = 2;
            rowHeight = 0;
        }
        const source = [x, y, w * density, h * density];
        sprites[name] = { left, top, w, h, source };
        content += `<g transform="translate(${x} ${y}) scale(${density}) translate(${-left} ${-top})">${markup}</g>`;
        x += w * density + 4;
        rowHeight = Math.max(rowHeight, h * density);
    }
    const height = Math.ceil(y + rowHeight + 2);
    const region = await loadSvg(
        device,
        width,
        height,
        svg(width, height, `0 0 ${width} ${height}`, sheetDefs, content),
    );
    return { region, sprites };
}

// 아군 병종은 파츠를 매 프레임 조립하지 않는다. 시작할 때 동작 장면을 한 장에 구워
// 게임에서는 조명 처리를 마친 방향별 동작을 공유하고 병사마다 한 조각을 그린다.
// 확대 선명도와 양쪽 방향의 출력이 기존 세 레이어에 들어가는 한도를 함께 고려한 배율이다.
const UNIT_DENSITY = 1.55;

// 색상환의 한 구간을 다른 색상으로 옮긴다. 밝기와 채도는 유지하고, 구간 가장자리는 섞어 테두리가 남지 않게 한다.
function shiftHue(canvas, top, height, weigh, target) {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const image = ctx.getImageData(0, top, canvas.width, height);
    const px = image.data;
    for (let i = 0; i < px.length; i += 4) {
        if (!px[i + 3]) continue;
        const r = px[i],
            g = px[i + 1],
            b = px[i + 2];
        const max = Math.max(r, g, b),
            min = Math.min(r, g, b),
            chroma = max - min;
        if (chroma < 18) continue;
        const hue =
            max === r
                ? 60 * (((g - b) / chroma + 6) % 6)
                : max === g
                  ? 60 * ((b - r) / chroma + 2)
                  : 60 * ((r - g) / chroma + 4);
        const weight = weigh(hue);
        if (!weight) continue;
        const x = chroma * (1 - Math.abs(((target / 60) % 2) - 1));
        const sector = Math.floor(target / 60) % 6;
        const rgb = [
            [chroma, x, 0],
            [x, chroma, 0],
            [0, chroma, x],
            [0, x, chroma],
            [x, 0, chroma],
            [chroma, 0, x],
        ][sector];
        for (let k = 0; k < 3; k++) px[i + k] += (rgb[k] + min - px[i + k]) * weight;
    }
    ctx.putImageData(image, 0, top);
}
const teamBlue = (hue) => Math.max(0, Math.min(1, (hue - 196) / 10, (262 - hue) / 8));
const ENEMY_RED = 356;

// 적 자폭병은 몸이 빨강이라 경고 램프를 노랑으로 바꿔 구분한다.
function yellowLamp(lamp) {
    const canvas = document.createElement('canvas');
    canvas.width = lamp.width;
    canvas.height = lamp.height;
    canvas.getContext('2d').drawImage(lamp, 0, 0);
    shiftHue(canvas, 0, canvas.height, (hue) => (hue < 30 || hue > 330 ? 1 : 0), 46);
    return canvas;
}

async function createUnitFrames(device) {
    const images = new Map(
        await Promise.all(
            Object.entries(UNIT_PARTS).map(async ([key, url]) => {
                const image = new Image();
                image.src = url;
                await image.decode();
                return [key, image];
            }),
        ),
    );
    const part = (key) => {
        const found = images.get(key);
        if (!found) throw new Error(`유닛 파츠가 없습니다: ${key}`);
        return found;
    };
    const enemyLamp = yellowLamp(part('bomber/lamp'));
    const enemyPart = (key) => (key === 'bomber/lamp' ? enemyLamp : part(key));
    const scale = RIG_WORLD * UNIT_DENSITY;
    const width = 1600;
    const placed = [];
    let x = 2;
    let y = 2;
    let rowHeight = 0;
    for (const [type, { cell }] of Object.entries(UNIT_RIGS)) {
        const w = Math.ceil(cell[2] * scale);
        const h = Math.ceil(cell[3] * scale);
        for (const motion of Object.keys(MOTIONS)) {
            for (const [index, ms] of frameTimes(type, motion).entries()) {
                if (x + w + 2 > width) {
                    y += rowHeight + 4;
                    x = 2;
                    rowHeight = 0;
                }
                placed.push({ type, motion, index, ms, x, y, w, h, cell });
                x += w + 4;
                rowHeight = Math.max(rowHeight, h);
            }
        }
    }
    const half = y + rowHeight + 4;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = half * 2;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const sprites = {};
    // 위 절반은 아군, 아래 절반은 적군.
    for (const [suffix, offset, image] of [
        ['', 0, part],
        [':enemy', half, enemyPart],
    ])
        for (const frame of placed) {
            const { type, motion, index, ms, cell } = frame;
            const top = frame.y + offset;
            ctx.save();
            ctx.beginPath();
            ctx.rect(frame.x, top, frame.w, frame.h);
            ctx.clip();
            ctx.translate(frame.x - cell[0] * scale, top - cell[1] * scale);
            ctx.scale(scale, scale);
            let tip;
            drawUnitPose(ctx, type, motion, ms, image, (p) => {
                tip = {
                    x: cell[0] * RIG_WORLD + (p.x - frame.x) / UNIT_DENSITY,
                    y: cell[1] * RIG_WORLD + (p.y - top) / UNIT_DENSITY,
                };
            });
            ctx.restore();
            sprites[`unit:${type}:${motion}:${index}${suffix}`] = {
                tip,
                left: cell[0] * RIG_WORLD,
                top: cell[1] * RIG_WORLD,
                w: frame.w / UNIT_DENSITY,
                h: frame.h / UNIT_DENSITY,
                source: [frame.x, top, frame.w, frame.h],
            };
        }
    shiftHue(canvas, half, half, teamBlue, ENEMY_RED);
    return new UnitLighting(device, unitMaterials(canvas, placed, half, part, scale), sprites, UNIT_DENSITY);
}

const boardPaints = [
    ['#57a375', '#1f755e', '#12384b', '#183347', '#0e2439'],
    ['#48958a', '#26736e', '#235e63', '#1a4a52', '#163947'],
    ['#b7b4a7', '#89877d', '#706e67', '#514f4b', '#353531'],
];

function trace(d, width, vibrant = false) {
    const gold = vibrant ? '#e2b254' : '#a5b56c';
    const dark = vibrant ? '#937846' : '#51856a';
    return (
        line(d, dark, width + 2.8, 'transform="translate(0 2)"') +
        line(d, gold, width) +
        line(
            d,
            vibrant ? '#ffeaa1' : '#c9cb8c',
            width * 0.18,
            'transform="translate(0 -.8)" opacity=".77"',
        )
    );
}

function pad(x, y, radius = 5, bright = false) {
    return (
        oval(x, y + 1.6, radius, radius, '#184b43', 'opacity=".63"') +
        oval(x, y, radius, radius, bright ? '#e0bb73' : '#aba870') +
        oval(x, y, radius * 0.51, radius * 0.51, '#3b6655') +
        line(
            `M${x - radius * 0.55} ${y - radius * 0.6}l${radius * 0.51} ${-radius * 0.18}`,
            '#fff0bd',
            0.9,
            'opacity=".63"',
        )
    );
}

function floorDesign(index, width, height) {
    const paint = boardPaints[index % boardPaints.length];
    const boardDefs = [
        lg('field', paint.slice(0, 3), 'x2="85%" y2="100%"'),
        lg('board-wall', paint.slice(2)),
        lg('land', ['#f6dc99', '#ba8f52', '#dbc084']),
        rg('territory', '#e48d62', 0.26),
        rg('work-light', '#ffdc91', 0.25),
        rg('blue-rim', '#629bec', 0.24),
        `<pattern id="grain" width="31" height="27" patternUnits="userSpaceOnUse">
            <path d="M2 8h1m8 13h1m10-8h1m-18 5h.8m21 7h.7" stroke="#e6e5aa" stroke-width=".8" opacity=".22"/>
            <path d="M14 5h1.3m4 16h1m-13-8h1m19 3h.9" stroke="#113c3a" stroke-width=".85" opacity=".25"/>
        </pattern>`,
    ].join('');
    const outline = `M25 0H${width - 28}l28 29v${height - 62}l-33 33H29L0 ${height - 30}V25z`;
    const art = [
        path(outline, fill('field'), 'stroke="#75aa7f" stroke-width="3"'),
        path(outline, fill('grain')),
        path(
            `M43 23h${width - 91}l24 22v${height - 95}l-24 25H52l-29-27V46Z`,
            'none',
            'stroke="#b7c986" stroke-width="2" opacity=".74"',
        ),
        path(
            `M57 37h${width - 112}l18 15v${height - 104}l-18 16H56l-18-18V55z`,
            'none',
            'stroke="#396957" stroke-width="3" opacity=".88"',
        ),
    ];
    const highwayY = index === 0 ? 806 : 742;
    art.push(line(`M55 ${highwayY + 60}h330l104-99H790l111 62h454l100-56H1735`, '#39785a', 90));
    art.push(
        range(5, (i) => {
            const n = i * 13 - 26;
            return trace(
                `M53 ${highwayY + 60 + n}H${390 + n * 0.4}l105-98H${796 + n * 0.32}l104 62H${1364 - n * 0.28}l100-61H1772`,
                i % 2 ? 5.5 : 8,
                true,
            );
        }),
    );
    const lowerY = index ? 1140 : 1200;
    art.push(
        range(4, (i) => {
            const n = i * 13;
            return trace(
                `M${160 + n} 1442v-135l99-95h${184 - n}l75-77H${690 + n}l51 51h318l78-84h${223 + n}l94 92h218`,
                i === 1 ? 6.7 : 3.5,
                i % 3 !== 0,
            );
        }),
    );
    art.push(
        range(4, (i) => {
            const n = i * 15;
            return trace(
                `M49 ${372 + n}H${360 + n}l101-98h${267 - n}l88 67h257l73-66h${215 + n}l153 118h165`,
                i === 2 ? 7 : 4,
                i !== 3,
            );
        }),
    );
    const branch = [
        [276, 642, 'h108l53-57v-122l46-44h132'],
        [599, 655, 'v-136l58-56h158l49-57'],
        [756, 927, 'h137l42 48v86l36 39h88'],
        [1122, 629, 'h92l63-57v-99h232l41-34'],
        [1275, 953, 'h123l53-66h112l131 107h92'],
        [94, 1135, 'h133l75-73h183l39-39'],
        [140, 548, 'h128l49-45h62'],
        [1600, 554, 'v92l48 48h114'],
        [1065, 195, 'h156l52-52h337'],
        [864, 138, 'v55l-32 30H486l-59-55H178'],
        [840, lowerY, 'v95l-59 55H489'],
        [1054, 1280, 'h103l69 66h316l99-52h95'],
        [269, 1017, 'h88l45-42h114'],
    ];
    art.push(
        branch
            .map(
                ([x, y, suffix], i) =>
                    trace(`M${x} ${y}${suffix}`, i % 4 ? 2.9 : 4.9, i % 4 === 0) +
                    pad(x, y, 4.6, i % 4 === 0),
            )
            .join(''),
    );
    const solderGroups = [
        [112, 580, 4, 3],
        [390, 146, 6, 2],
        [700, 430, 4, 3],
        [618, 950, 8, 2],
        [550, 1396, 8, 2],
        [968, 536, 6, 2],
        [1098, 809, 6, 2],
        [1240, 1144, 5, 2],
        [1583, 253, 4, 4],
        [1670, 1257, 4, 3],
        [1540, 570, 7, 2],
        [1310, 413, 5, 2],
        [201, 1296, 3, 3],
        [204, 965, 5, 2],
        [795, 537, 4, 3],
        [880, 1415, 8, 2],
    ];
    art.push(
        solderGroups
            .map(([x, y, cols, rows]) =>
                range(cols * rows, (i) =>
                    pad(
                        x + (i % cols) * 15,
                        y + Math.floor(i / cols) * 16,
                        i % 5 === 0 ? 4.5 : 3.4,
                        i % 4 === 0,
                    ),
                ),
            )
            .join(''),
    );
    for (const [x, y] of [
        [76, 76],
        [1724, 76],
        [76, 1424],
        [1724, 1424],
    ]) {
        art.push(
            oval(x, y, 28, 28, '#286551'),
            oval(x, y, 22, 22, fill('land')),
            oval(x, y, 13, 13, '#102e33'),
            oval(x - 1, y + 1, 9, 9, '#0d222c'),
        );
    }
    const cages = [
        [215, 236, 131, 130],
        [153, 1028, 133, 103],
        [486, 610, 116, 104],
        [1058, 303, 122, 90],
        [1122, 1120, 135, 105],
        [1470, 310, 140, 117],
        [1551, 1074, 146, 124],
        [740, 1270, 131, 106],
        [214, 1294, 130, 85],
        [174, 433, 133, 106],
    ];
    art.push(
        cages
            .map(
                ([x, y, w, h], i) => `<g opacity=".68">
        ${box(x, y, w, h, 8, '#427558', 'stroke="#c6c98d" stroke-width="1.8"')}
        ${box(x + 7, y + 7, w - 14, h - 14, 5, 'none', 'stroke="#65977a" stroke-width="1.25"')}
        ${line(`M${x - 7} ${y + 19}v-18q0-8 8-8h17m${w - 27} 7q11 0 11 10`, '#e3d9a4', 1.5)}
        ${range(5, (j) => box(x + 11 + j * 12, y + h + 7, 6, 2.7, 0.8, j === i % 5 ? '#e0d8a0' : '#8ea77c'))}</g>`,
            )
            .join(''),
    );
    art.push(
        `<g fill="#e1e4a8" opacity=".49" font-family="monospace" font-size="13" font-weight="bold" letter-spacing="2">${[
            [88, 181, ['PCB / VCC', 'PCB / GND', 'PCB / BUS'][index]],
            [529, 585, 'C13'],
            [149, 1005, 'U05'],
            [717, 1012, 'VCC'],
            [1001, 600, 'TP3'],
            [1528, 1090, 'D01'],
            [1124, 1261, 'R15'],
            [350, 838, 'GND'],
            [1682, 714, 'BUS'],
        ]
            .map(([x, y, label]) => `<text x="${x}" y="${y}">${label}</text>`)
            .join('')}</g>`,
    );
    const gateX = [1480, 3530 - 2100, 5630 - 4200][index];
    const gateY = 750;
    art.push(oval(gateX, gateY, 213, 175, fill('territory')));
    art.push(
        oval(
            gateX,
            gateY,
            135,
            122,
            'none',
            'stroke="#c19676" stroke-width="2.9" stroke-dasharray="23 7" opacity=".59"',
        ),
    );
    art.push(
        oval(
            gateX,
            gateY,
            117,
            103,
            'none',
            'stroke="#d2a27f" stroke-width="2" stroke-dasharray="2 7" opacity=".49"',
        ),
    );
    const edge = [
        [25, 0],
        [width - 28, 0],
        [width, 29],
        [width, height - 33],
        [width - 33, height],
        [29, height],
        [0, height - 30],
        [0, 25],
    ];
    art.push(oval(520, 730, 620, 625, fill('work-light')),
        oval(1160, 1000, 480, 450, fill('blue-rim')));
    const shadow = `<g transform="translate(10 17)"><g transform="${FLOOR_MATRIX}">${path(outline, '#031d27', 'opacity=".66"')}</g></g>`;
    const walls = [3, 4, 5, 6, 7]
        .map((i) => {
            const a = edge[i],
                b = edge[(i + 1) % edge.length];
            return (
                polygon3(
                    [
                        [...a, 0],
                        [...b, 0],
                        [...b, -20],
                        [...a, -20],
                    ],
                    fill('board-wall'),
                ) +
                line3(
                    [
                        [...a, -15],
                        [...b, -15],
                    ],
                    '#6c8562',
                    1.5,
                )
            );
        })
        .join('');
    return {
        boardDefs,
        content: `${shadow}${walls}<g transform="${FLOOR_MATRIX}">${art.join('')}</g>`,
    };
}

async function createBoard(device, board, index) {
    const { w, h } = board;
    const nw = project(0, 0);
    const ne = project(w, 0);
    const sw = project(0, h);
    const se = project(w, h);
    const left = nw.x - 22;
    const top = ne.y - 24;
    const width = se.x - left + 46;
    const height = sw.y - top + 52;
    const resolution = 0.68;
    const px = Math.ceil(width * resolution);
    const py = Math.ceil(height * resolution);
    const bounds = `${left} ${top} ${width} ${height}`;
    const origin = project(board.x, board.y);
    const { boardDefs, content } = floorDesign(index, w, h);
    const region = await loadSvg(device, px, py, svg(px, py, bounds, boardDefs, content));
    return { region, x: origin.x + left, y: origin.y + top, width, height };
}

// 성장 패널이 쓰는 병사·건물 그림. 게임에 서는 원본에서 만들고 그려진 부분만 잘라 낸다.
function trimmed(canvas) {
    const { width, height } = canvas;
    const px = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, width, height).data;
    let left = width,
        top = height,
        right = 0,
        bottom = 0;
    for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++)
            if (px[(y * width + x) * 4 + 3] > 40) {
                left = Math.min(left, x);
                top = Math.min(top, y);
                right = Math.max(right, x);
                bottom = Math.max(bottom, y);
            }
    const cut = document.createElement('canvas');
    cut.width = right - left + 1;
    cut.height = bottom - top + 1;
    cut.getContext('2d').drawImage(canvas, -left, -top);
    return cut.toDataURL();
}
const decoded = async (url) => {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
};
export async function menuPictures() {
    const units = {};
    for (const [type, { cell }] of Object.entries(UNIT_RIGS)) {
        const parts = new Map();
        for (const [key, url] of Object.entries(UNIT_PARTS))
            if (key.startsWith(type + '/')) parts.set(key, await decoded(url));
        const [left, top, w, h] = cell;
        const scale = 144 / h;
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(w * scale);
        canvas.height = 144;
        const ctx = canvas.getContext('2d');
        ctx.scale(scale, scale);
        ctx.translate(-left, -top);
        drawUnitPose(ctx, type, 'idle', 0, (key) => parts.get(key));
        units[type] = trimmed(canvas);
    }
    const buildings = {};
    for (const type of Object.keys(CONFIG.buildings)) {
        if (type === 'core' || CONFIG.buildings[type].enemyOnly) continue;
        const [left, top, w, h, markup] = facilitySprite(type);
        const image = await decoded(
            'data:image/svg+xml;charset=utf-8,' +
                encodeURIComponent(svg(w * 3, h * 3, `${left} ${top} ${w} ${h}`, sheetDefs, markup)),
        );
        const canvas = document.createElement('canvas');
        canvas.width = w * 3;
        canvas.height = h * 3;
        canvas.getContext('2d').drawImage(image, 0, 0);
        buildings[type] = trimmed(canvas);
    }
    return { units, buildings };
}

export async function createArt(device, boards) {
    // Keep the three full-resolution surfaces and the existing three-layer atlas budget.
    // Per-board color is a vertex tint in the same GameKit atlas batch, not a new texture.
    const [sheet, units, surfaces] = await Promise.all([
        createSpriteSheet(device),
        createUnitFrames(device),
        Promise.all(boards.slice(0, 3).map((board, index) => createBoard(device, board, index))),
    ]);
    const themes = [
        [0, [1, 1, 1, 1]],
        [1, [1, 1, 1, 1]],
        [2, [1, 0.94, 0.62, 1]],
        [2, [1, 0.73, 0.55, 1]],
        [1, [0.86, 0.78, 1, 1]],
        [2, [0.72, 0.84, 0.96, 1]],
    ];
    const drawnBoards = boards.map((board, index) => {
        const [sourceIndex, color] = themes[index];
        const source = surfaces[sourceIndex];
        const from = project(boards[sourceIndex].x, boards[sourceIndex].y);
        const to = project(board.x, board.y);
        const x = source.x + to.x - from.x;
        const y = source.y + to.y - from.y;
        return {
            ...source,
            x,
            y,
            quad: {
                layer: source.region.layer,
                filter: source.region.filter,
                uvRects: source.region.uvRect,
                localRects: [x, y, source.width, source.height],
                color,
                alpha: 1,
            },
        };
    });
    // Load the shared face sheet after the existing sheets; all use the same fixed three-layer atlas.
    const facilityFaces = await createFacilityFaces(device);
    return { ...sheet, unitLighting: units, boards: drawnBoards, facilityFaces };
}


// The common facility authoring primitives are the single art source for menu and world.
async function createFacilityFaces(device) {
    const { captureFacility, prepareFaceAtlas } = await import('./facility-face-probe.js');
    const models = {};
    for (const type of Object.keys(CONFIG.buildings)) for (const state of type === 'pulseTurret' ? ['idle','charge','slam'] : ['idle']) {
        const key = type + (state === 'idle' ? '' : ':' + state);
        models[key] = captureFacility((capture) => {
            const primitives = {
                ...capture,
                shadow3: (w, d, strength) => shadow3(w, d, strength, capture),
                dish: (x, y, z, scale) => dish(x, y, z, scale, capture),
            };
            facilityArt(type, state, primitives);
        });
    }
    return prepareFaceAtlas(device, models, sheetDefs, loadSvg);
}
