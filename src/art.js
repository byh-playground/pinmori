import { CONFIG } from '@game/sim';
import { VILLAGE_CELL } from '@game/village-footprint';

export const CELL = VILLAGE_CELL;
export const ART_ATLAS = Object.freeze({ width: 1664, height: 3072, layers: 2 });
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
    lg('porcelain', ['#fffef4', '#f9f0df', '#d4e4df']),
    lg('ceramic-side', ['#c4dbdd', '#91a8b2']),
    lg('base-dusk', ['#53485f', '#202837', '#131f2e']),
    lg('satin', ['#fffcf3', '#dfedee', '#a4b5ca', '#e7e6de'], 'x2="100%" y2="70%"'),
    lg('metal-wall', ['#66828d', '#333b55', '#232537']),
    lg('chrome', ['#627f90', '#b9e1eb', '#f5fcf8', '#7f8ca4', '#27354e'], 'x2="100%" y2="0"'),
    lg('glass-cyan', ['#e2ffff', '#6ff9ee', '#14babf', '#084e76'], 'x2="92%" y2="95%"'),
    lg('glass-pink', ['#fff1f0', '#ff9da0', '#ec537e', '#672b66'], 'x2="92%" y2="95%"'),
    lg('glass-amber', ['#ffffd0', '#ffd061', '#ff9b39', '#a64c24'], 'x2="92%" y2="95%"'),
    lg('coil-metal', ['#635286', '#e4d9fc', '#bfa0e7', '#7461aa'], 'x2="100%" y2="0"'),
    lg('cobalt', ['#91c6fa', '#3b76cd', '#173f8f', '#253d70'], 'x2="100%" y2="0"'),
    lg('turquoise', ['#8be2ce', '#3ba9a5', '#1f727c', '#244d76'], 'x2="100%" y2="0"'),
    lg('salmon', ['#ffa38e', '#f36579', '#ab4464', '#693957'], 'x2="100%" y2="0"'),
    lg('brass', ['#fff4b1', '#ffdc64', '#d3903a', '#8a5031']),
    lg('part-top', ['#f1d085', '#c99855']),
    lg('enemy-face', ['#583747', '#251f2e', '#371d32']),
    lg('enemy-top', ['#86617a', '#584152', '#403445']),
    lg('enemy-rim', ['#ffbf9e', '#ff6b78', '#9e395e']),
    lg('window', ['#ffffc5', '#ffed8c', '#ffb25c']),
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

const friendPalettes = {
    worker: ['#fff3a0', '#ffc454', '#ba7431', '#754d38'],
    melee: ['#86caff', '#3f87de', '#2952a0', '#253c68'],
    ranged: ['#a4fcf8', '#52cede', '#297fa5', '#205678'],
    shield: ['#c3ffc6', '#6fd9a7', '#3f927d', '#234e52'],
    artillery: ['#ffe8b7', '#e3a55d', '#a76642', '#604937'],
    piercer: ['#c8e8ff', '#8c9ae7', '#5b65a1', '#373d69'],
    charger: ['#ffd1a5', '#f29467', '#aa5b4f', '#634044'],
    electric: ['#f8e6ff', '#b795ef', '#7864a5', '#443a71'],
    repair: ['#edffcf', '#88d3b2', '#4b9583', '#32545a'],
};

function friendArt(type) {
    const [light, middle, shade, dark] = friendPalettes[type];
    const cap =
        type === 'worker'
            ? path(
                  'M-12 -30q0-5 5-6l13-1q7 0 10 6l-4 4-26 2q-4-1-2-3z',
                  middle,
                  'stroke="#a87b41" stroke-width=".7"',
              ) + line('M-8 -34l9 -1', light, 2)
            : path('M-13 -33l14-4q8-1 13 4l3 5-10 3-20-1z', middle) +
              box(-4, -37, 8, 4, 1, light) +
              line('M-11 -31l11-2', light, 1.6);
    let gear = box(11, -13, 7, 8, 2, middle) + oval(14.5, -6, 2.1, 1.9, '#ffeecc');
    if (type === 'melee') {
        gear = `<g transform="rotate(22 13 -11)">${box(9, -21, 5, 18, 1.5, fill('satin'))}${box(7, -12, 9, 3.4, 1, '#e8b46c')}${box(10, -10, 3, 6, 1, dark)}</g>`;
    } else if (type === 'ranged') {
        gear =
            box(9, -17, 12, 8, 2, '#22466a') +
            box(13, -17, 6, 3.3, 1, light) +
            oval(20, -13, 2.4, 3, '#b7fff4');
    } else if (type === 'shield') {
        gear =
            path('M9 -20l11-3 4 3v12l-6 8-8-5z', '#f0ffdb') +
            path('M11 -18l8-3 3 3v9l-5 6-5-3z', middle) +
            line('M17 -15v7m-3-3h6', '#f1ffdf', 1.4);
    } else if (type === 'artillery') {
        gear =
            box(-19, -7, 39, 9, 3, dark) +
            path('M8 -11l-7-23 6-9 14 3 1 8-7 22z', shade) +
            oval(12, -39, 10, 4, light, `stroke="${dark}" stroke-width="2"`) +
            oval(12, -39, 5.8, 2, dark) +
            line('M8 -28l6 15', middle, 4);
    } else if (type === 'piercer') {
        gear =
            box(7, -21, 16, 10, 2, dark) +
            path('M17 -22l19-3v5l-19 3z', light, `stroke="${shade}" stroke-width="1"`) +
            line('M14 -15l23-7', '#e7ffff', 2) +
            box(25, -27, 4, 4, 1, middle);
    } else if (type === 'charger') {
        gear =
            path('M-18 -14l19-3 26 10-5 10-38-6z', shade, `stroke="${dark}" stroke-width="1.6"`) +
            path('M-17 -13l19-1 21 8-5 4-34-6z', light) +
            range(4, (i) => line(`M${-9 + i * 8} ${-11 + i * 1.7}l-2 5`, dark, 2));
    } else if (type === 'electric') {
        gear =
            line('M-17 -17v-23m36 25v-24', shade, 5) +
            line('M-20 -34h6m-6-5h6m29 6h7m-7-5h7', light, 2.5) +
            oval(-17, -43, 4, 4, '#fdf8cf') +
            oval(19, -42, 4, 4, '#fdf8cf') +
            line('M-12 -43l7-6-1 7 7-4', '#e3ceff', 1.8);
    } else if (type === 'repair') {
        gear =
            box(10, -23, 14, 16, 3, '#f6ffec', `stroke="${shade}" stroke-width="1.5"`) +
            line('M17 -19v8m-4-4h8', middle, 3) +
            line('M11 -8q-3 4-7 0', light, 2) +
            box(-5, -36, 10, 7, 2, '#f6ffec') +
            line('M0 -35v5m-2.5-2.5h5', shade, 1.5);
    } else {
        gear += box(10, -12, 7, 5, 1, '#a76236') + line('M11 -10h5', '#ffd98f', 1);
    }
    return `<g>
        ${path('M-10 -11l-3-3-3 3v5l4 2 3-4z', shade)}
        ${oval(-14, -7, 2.6, 2.6, '#ffe6c4')}
        ${box(-9, -6, 7, 6, 2, dark)}${box(3, -6, 7, 6, 2, '#243043')}
        ${line('M-8 -1h4m8 0h4', '#8b9b97', 1.2)}
        ${path('M-10 -15l13-3 9 3v9l-5 4-14-1-3-3z', middle, `stroke="${dark}" stroke-width=".7"`)}
        ${path('M7 -15l5-1v9l-5 5z', shade)}
        ${box(-5, -12, 6, 4, 1, light)}${oval(-2, -10, 1, 1, '#fff6d3')}
        ${path('M-13 -29l11-6 14 1 6 6v11l-7 5-21-1-4-5z', fill('ceramic-side'), 'stroke="#576872" stroke-width=".65"')}
        ${path('M-13 -28l5-3 15 1 4 3v10q0 4-5 5l-15-1q-5 0-5-5z', fill('porcelain'))}
        ${oval(-7.4, -21, 1.9, 2.7, '#243039')}${oval(3.4, -20.5, 1.9, 2.7, '#243039')}
        ${line('M-3 -16q1.1 1.1 2.4 .15', '#5d6a66', 0.85)}
        ${oval(-10.4, -17.4, 1.25, 0.9, '#f3b8a6')}${oval(6.2, -17.1, 1.25, 0.9, '#f3b8a6')}
        ${cap}${oval(14.4, -22.8, 1.7, 2.5, light)}${gear}
    </g>`;
}

function enemyArt(type) {
    const brute = type === 'brute';
    const shooter = type === 'shooter';
    const size = brute ? 1.24 : shooter ? 1.05 : 1;
    return `<g transform="scale(${size})">
        ${box(-11, -6, 8, 6, 1.6, '#371d2f')}${box(3, -6, 8, 6, 1.6, '#361f35')}
        ${box(-9, -10, 18, 7, 2, '#c75570')}
        ${path('M-15 -24l-6 5v12l6 1 2-4zm30 0 5 2v11l-5 6-3-2z', '#763d59')}
        ${line('M-18 -13l-1 3m37-4v3', '#ff8d88', 2.5)}
        ${path('M-16 -29l14-8 17 4 4 6v14l-6 6-24-2-6-6z', fill('enemy-top'), 'stroke="#201c30" stroke-width="1"')}
        ${path('M12 -28l7-4v20l-7 5z', '#292436')}
        ${box(-13, -28, 26, 18, 4, fill('enemy-face'), 'stroke="#f26b81" stroke-width="1.25"')}
        ${path('M-10 -24l8 3-3 3-4-1zm19 0-8 3 3 3 4-1z', '#ffdfae')}
        ${line('M-6 -15l3-2 3 2 3-2 3 2', '#ff7887', 1.25)}
        ${line('M-13 -31l9-5M13 -22v6', '#a15e74', 1.2)}
        ${range(3, (i) => box(-10 + i * 8, -32 + (i % 2), 3.7, 3.3, 0.9, '#c88a96'))}
        ${brute ? path('M-16 -31l5-4 5 3-6 4zm26-1 4-3 6 3-5 5z', '#ff907f') : ''}
        ${shooter ? box(14, -18, 9, 8, 2, '#e26c8b') + oval(21, -14, 2, 2, '#ffdcbd') + line('M-4 -34l-3-6m3 5 7-5', '#ff827c', 1.6) : ''}
    </g>`;
}

export const SPECIAL_ENEMY_ART = {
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
    rammer: {
        scale: 1,
        top: 39,
        shadow: [0.76, 0.6],
        accent: '#ff9b79',
        hot: '#fff0c7',
        glow: 'dangerGlow',
    },
    lobber: {
        scale: 0.92,
        top: 57,
        shadow: [0.49, 0.54],
        accent: '#ffa9d1',
        hot: '#ffe9f5',
        glow: 'dangerGlow',
        muzzleHeight: 61,
    },
    fuse: {
        scale: 0.85,
        top: 53,
        shadow: [0.44, 0.49],
        accent: '#ffbd5e',
        hot: '#fff1a8',
        glow: 'glow',
    },
};

function rammerArt() {
    return `<g>
        ${box(-24, -11, 16, 15, 4, '#3e293a')}${box(7, -11, 16, 15, 4, '#3b293a')}
        ${path('M-28-23l9-12 28-3 17 10 4 17-12 10-40-4-8-7z', fill('enemy-top'), 'stroke="#302437" stroke-width="1.3"')}
        ${path('M-27-21l12-5 16-1 18 6 1 14-11 5-31-4-7-5z', '#49303e')}
        ${path('M1-27l23-2 5 7-12 8-20-2z', '#ad655f')}
        ${path('M-16-14l35 4 11-7v10L18 2-18-3-29-10v-7z', fill('salmon'), 'stroke="#602f45" stroke-width="1.1"')}
        ${line('M-24-13l9 4 33 4 8-5', '#ffd3a0', 2)}
        ${line('M-20-30l10-4 15-1m-15 7 15-1', '#cf9b85', 1.2)}
        ${box(-12, -23, 23, 7, 2, '#352632')}
        ${path('M-10-22l7 2-1 1-6-1zm19 2-7 1-1-2 9-1z', '#ffbf92')}
        ${range(4, (i) => line(`M${-11 + i * 6} ${-9 + i * 0.65}v4`, '#833b4c', 1.7))}
    </g>`;
}

function lobberArt() {
    return `<g>
        ${box(-16, -10, 10, 12, 2.6, '#342537')}${box(7, -10, 10, 12, 2.6, '#332435')}
        ${path('M-19-22l11-10 20 1 10 10-2 13-12 6-24-6-5-7z', fill('enemy-top'), 'stroke="#35283b" stroke-width="1.4"')}
        ${path('M-16-20l8-5 17 2 6 5-3 10-24-3z', fill('enemy-face'))}
        ${line('M-12-18l5 2m5 1 6-1', '#ffb9d4', 2)}
        ${path('M4-28l6-14 8-3 2 7-7 15z', '#965c83', 'stroke="#432d4b" stroke-width="1.4"')}
        ${path('M-7-35l-6-12 6-8 25 4 5 7-7 10-15 4z', '#6e4f79', 'stroke="#39283f" stroke-width="1.4"')}
        ${path('M-13-47l6-8 25 4 5 7-12 4-21-2z', '#b482a8')}
        ${oval(5, -47, 12, 4.5, '#4b354f', 'stroke="#fac1cc" stroke-width="1.8"')}
        ${oval(5, -46.5, 6.3, 2.15, '#d5719f')}
        ${line('M-7-36l11 2 10-3m-7 15 8-4', '#e2b0b8', 1.3)}
        ${box(-24, -21, 8, 10, 2, '#633e5a')}${oval(-21, -17, 1.7, 1.6, '#fa9ecc')}
    </g>`;
}

function fuseArt() {
    return `<g>
        ${box(-14, -9, 9, 12, 2, '#3b2a38')}${box(4, -9, 10, 12, 2, '#3b2a38')}
        ${path('M-18-16l8-9 20-1 10 8v8l-10 7-22-3-7-5z', '#764f57', 'stroke="#402838" stroke-width="1.2"')}
        ${path('M-14-13l4-6 22 3 4 5-6 5-20-3z', '#3d2c3b')}
        ${path('M-9-13l5-1 1 3zm14 3 4-3 1 2z', '#ffd88a')}
        ${line('M-13-18l-3-10 3-7M12-18l5-12-2-7', '#c17958', 2.8)}
        ${oval(0, -28, 20, 26, fill('amber-glow'))}
        ${path('M-9-43h18v19q-9 7-18 0z', fill('glass-amber'), 'stroke="#813e33" stroke-width="1.3"')}
        ${oval(0, -43, 9, 4.5, fill('brass'))}
        ${line('M-8-28q8 5 16 0m-13-11v8m5-13v-5l5-3', '#ffe6a1', 2.25)}
        ${oval(5, -51, 2.8, 2.3, '#ffd992')}
    </g>`;
}

function guardianArt(variant) {
    const ember = ['#ffaf88', '#ff7587', '#ef77ae'][variant];
    const hot = ['#ffd3a0', '#ffe2c5', '#ffe3f3'][variant];
    return `<g>
        ${oval(8, -31, 79, 57, fill('red-glow'))}
        ${path('M-59 -21l16-15 17 5 8 22-7 7-25 1-12-8zm60-14 32-15 28 9 10 17-8 18-35 8-10-3z', '#543248', 'stroke="#2d2135" stroke-width="2"')}
        ${line('M-55 -14l17-10 8 3m67 12 21-7', ember, 4)}
        ${range(6, (i) => `<g transform="translate(${-45 + i * 17} ${-i * 2.1})">${path('M0 -40h10l3 12 1 12 5 7h-11l-5-5-2-13z', fill('satin'), 'stroke="#5f3d53" stroke-width="1"')}${line('M12 -11h6', ember, 2)}</g>`)}
        ${path('M-59 -65l34-24 64-5 25 16v41l-20 16-90 10-14-13z', fill('enemy-top'), 'stroke="#241c31" stroke-width="2"')}
        ${path('M49 -68l15-10v39l-18 16-2-10z', '#332435')}
        ${path('M-57 -66l15-6 84-5 9 9-5 43-87 12-16-9z', fill('base-dusk'))}
        ${line('M-54 -66l13-4 80-6 8 5', '#a28582', 1.8)}
        ${path('M-43 -60l12-5 61-5 9 7-3 29-70 10-10-7z', fill('enemy-face'), `stroke="${ember}" stroke-width="3.2"`)}
        ${path('M-34 -55l23 7-6 9-13-2zM28 -59 4 -48l6 8 16-6z', hot)}
        ${line('M-25 -32l7-6 7 5 7-6 7 4 7-7 7 3', ember, 3.2)}
        ${range(6, (i) => line(`M${-35 + i * 12} ${-69 - i}v-4`, ember, 2.5))}
        ${range(4, (i) => line(`M-49 ${-55 + i * 7}h4 M37 ${-60 + i * 7}h6`, ember, 2.6))}
        ${path('M-46 -73l24-14 57-3 10 5-55 10z', '#7c6475')}
        ${path('M-30 -84l3-18 5-2 3 19zm66-3 5-18 4 1-1 19z', '#302334')}
        ${oval(-24, -103, 4.7, 4.7, ember)}${oval(43, -105, 4.5, 4.5, ember)}
        ${oval(-25.7, -104.4, 1.5, 1.5, hot)}${oval(41.7, -106.5, 1.4, 1.4, hot)}
        ${line('M-45 -18l84-11', '#9f425d', 2)}
        ${oval(-49, -68, 2.6, 1.7, hot)}${oval(44, -79, 2.8, 1.7, '#ca98a2')}
    </g>`;
}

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

function shadow3(w, d, strength = 0.42) {
    return topSurface(
        3,
        5,
        0.1,
        box(-w / 2 - 3, -d / 2 - 3, w + 6, d + 6, 5, '#092f36', `opacity="${strength}"`),
    );
}

function windowRow(length, z, count, tall = false) {
    const gap = length / (count + 1);
    const width = Math.min(9, gap * 0.65);
    const height = tall ? 15 : 11;
    return range(count, (i) => {
        const x = -length / 2 + gap * (i + 1) - width / 2;
        return (
            box(x - 1.6, z - 1.6, width + 3.2, height + 3.2, 1.1, '#536373') +
            box(x, z, width, height, 0.5, fill('window')) +
            line(`M${x + width / 2} ${z + 1}v${height - 2}`, '#a47c51', 0.8) +
            line(`M${x + 1} ${z + 2}h${width - 2}`, '#fffbe5', 1.2)
        );
    });
}

function dish(x, y, z, scale = 1) {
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
};

function turretArt(type, w, d) {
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

    if (type === 'rapidTurret') {
        result += box3(0, 0, 8, 17, 19, 6, '#afced0', '#597985', '#426270');
        for (const offset of [6, -6]) {
            result += box3(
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
            result += topSurface(
                offset,
                0,
                muzzleHeight + 0.1,
                box(-2.25, -5, 4.5, 10, 1.5, '#287487') + line('M0 -3.5v7', accent, 1.4),
            );
            result += wallSurface(
                'x',
                offset,
                8.1,
                muzzleHeight - 4,
                line('M-1.4 0h2.8', hot, 1.5),
            );
        }
    } else if (type === 'capacitorTurret') {
        result += box3(0, 0, 8, w - 17, 18, 10, '#ae8565', '#78523e', '#634638');
        const top = project(0, 0, muzzleHeight).y;
        const bottom = project(0, 0, 14).y;
        const radius = 13;
        const rim = radius * PITCH_SIN;
        result += atWorld(21, 0, 13, box(-3, -10, 6, 13, 2, fill('brass')));
        result += path(
            `M-${radius} ${top}H${radius}V${bottom}a${radius} ${rim} 0 0 1 -${radius * 2} 0Z`,
            fill('glass-amber'),
        );
        result += oval(0, top, radius + 1, rim, fill('brass'));
        result += oval(0, top, radius - 3, rim - 2, '#9b572e');
        result += oval(0, top, radius - 6, rim - 4, accent);
        result += line(`M-8 ${top + 6}v6`, hot, 1.6);
        result += atWorld(-21, 0, 13, box(-3, -10, 6, 13, 2, fill('brass')));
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

function facilityArt(type) {
    const spec = CONFIG.buildings[type];
    const w = spec.w * CELL.width - 6;
    const d = spec.h * CELL.height - 6;
    const footprint = `${spec.w * CELL.width} ${spec.h * CELL.height}`;
    if (spec.weapon)
        return `<g data-asset="${type}" data-footprint="${footprint}">${turretArt(type, w, d)}</g>`;
    const [roof, wall, side, trim] = {
        core: ['#fff2dc', '#c8bdb0', '#91a4b0', '#397ac6'],
        factory: ['#f3eadf', '#b8c2c7', '#829bb3', '#4784b6'],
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
    const upperWindow = h < 50 ? 8 : 11;
    const lowerWindow = h / 2 + 4;
    const windows =
        windowRow(bodyW - 8, upperWindow, spec.w * 2 - 1, h >= 56) +
        (tall ? windowRow(bodyW - 8, lowerWindow, spec.w * 2 - 1) : '');
    const sideWindows =
        windowRow(bodyD - 8, upperWindow, spec.h * 2 - 1, h >= 56) +
        (tall ? windowRow(bodyD - 8, lowerWindow, spec.h * 2 - 1) : '');
    result += wallSurface('x', 0, bodyD / 2 + 0.1, h, windows);
    result += wallSurface('y', -bodyW / 2 - 0.1, 0, h, sideWindows);
    // Cornices follow both visible building faces and remain parallel to deck edges.
    result += box3(0, 0, h - 3, bodyW + 2, bodyD + 2, 3, roof, trim, trim);
    if (tall) {
        result += wallSurface(
            'x',
            0,
            bodyD / 2 + 0.2,
            h,
            box(-bodyW / 2, h / 2 - 1, bodyW, 2.5, 0, '#66717a'),
        );
        result += wallSurface(
            'y',
            -bodyW / 2 - 0.2,
            0,
            h,
            box(-bodyD / 2, h / 2 - 1, bodyD, 2.5, 0, '#66717a'),
        );
    }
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
        result += box3(-5, -4, h, 28, 27, 3, '#e3d7be', '#beb7a8', '#9ea9a9');
        result += topSurface(-5, -4, h + 3.1, chipIcon(0, 0, 0.9, '#41617b'));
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
            oval(0, 0, 3, 3, '#ffe8a0') + oval(0, 0, 9, 9, fill('amber-glow')),
        );
        result += wallSurface(
            'x',
            11,
            bodyD / 2 + 1,
            h - 8,
            line('M-8 -2h16', '#ba995a', 2.4) +
                path('M-6 0h12v31l-6-3-6 3z', '#3b81c6', 'stroke="#aed9e6" stroke-width=".7"') +
                chipIcon(0, 12, 0.4, '#ffefb7'),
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
        result += line3(crane, '#a77940', 5) + line3(crane, '#ffdc83', 2.1);
        for (const [x, y, z] of crane.slice(1, 4))
            result += atWorld(x, y, z, oval(0, 0, 2.5, 2.5, '#617684'));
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
        result += atWorld(0, -16, h, capacitor('cobalt'), 0.44);
        result += atWorld(0, 13, h, capacitor('turquoise'), 0.38);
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

function capacitor(color) {
    const radius = 17;
    const bottom = project(0, 0, 4).y;
    const top = project(0, 0, 57).y;
    const ry = radius * PITCH_SIN;
    return `${oval(2, 2, 24, 24 * PITCH_SIN, fill('shadow'))}
        ${oval(0, 0, 19, 19 * PITCH_SIN, '#b1a584')}
        ${oval(0, bottom, 18, 18 * PITCH_SIN, '#b5c6c6')}
        ${path(`M${-radius} ${top}H${radius}V${bottom}a${radius} ${ry} 0 0 1 ${-radius * 2} 0Z`, fill(color))}
        ${path(`M${-radius} ${bottom - 4}a${radius} ${ry} 0 0 0 ${radius * 2} 0v4a${radius} ${ry} 0 0 1 ${-radius * 2} 0z`, fill('chrome'))}
        ${oval(0, top, radius, ry, fill('chrome'))}${oval(0, top - 1, 13, 13 * PITCH_SIN, '#cfdee0')}
        ${topSurface(0, 0, 58, line('M-7 0H7M0 -7V7', '#738794', 1.1))}
        ${line(`M-9 ${top + 10}v20`, '#b0e4ee', 2.3, 'opacity=".75"')}
        ${path(`M8 ${top + 12}l5-3v29l-5 3z`, '#edf6db', 'opacity=".65"')}`;
}

function led(color, glow) {
    const bottom = project(0, 0, 6).y;
    const top = project(0, 0, 36).y;
    return (
        shadow3(31, 31, 0.25) +
        box3(0, 0, 0, 30, 30, 4, '#c5af7b', '#847963', '#69716e') +
        oval(0, bottom, 14, 14 * PITCH_SIN, '#dec18a') +
        path(
            `M-11 ${bottom}V${top + 8}C-11 ${top - 7} 11 ${top - 7} 11 ${top + 8}V${bottom}Q0 ${bottom + 12} -11 ${bottom}Z`,
            fill(color),
        ) +
        oval(0, bottom - 4, 23, 20, fill(glow)) +
        line(`M-5 ${top + 4}v12`, '#ffffec', 2.7, 'opacity=".8"') +
        oval(-3, top + 2, 2.3, 2.3, '#fffbe4') +
        line(`M1 ${bottom - 1}v-12l5-3`, '#fff2c5', 1.6, 'opacity=".8"')
    );
}

function resistor() {
    const bodyRadius = 9;
    const centerZ = 15;
    const segments = Array.from({ length: 8 }, (_, i) => {
        const a = (i * Math.PI) / 4,
            b = ((i + 1) * Math.PI) / 4;
        const p = [Math.cos(a) * bodyRadius, centerZ + Math.sin(a) * bodyRadius];
        const q = [Math.cos(b) * bodyRadius, centerZ + Math.sin(b) * bodyRadius];
        return { p, q, depth: (p[0] + q[0]) / 2, light: (p[1] + q[1]) / 2 - centerZ };
    }).sort((a, b) => a.depth - b.depth);
    let art = shadow3(90, 19, 0.22);
    for (const side of [-1, 1]) {
        const wire = [
            [side * 48, 0, 1],
            [side * 37, 0, 1],
            [side * 30, 0, 15],
            [side * 22, 0, 15],
        ];
        art += line3(wire, '#687e8c', 4) + line3(wire, '#e6efdf', 2.1);
        art += topSurface(side * 48, 0, 0, oval(0, 0, 8, 8, '#d1aa61'));
    }
    for (const { p, q, light } of segments) {
        const color = light > 4 ? '#efd29b' : light > 0 ? '#d6ac71' : '#a87d53';
        art += polygon3(
            [
                [-27, ...p],
                [27, ...p],
                [27, ...q],
                [-27, ...q],
            ],
            color,
        );
        for (const [x, color] of [
            [-17, '#9c6258'],
            [-6, '#587a70'],
            [5, '#94604e'],
            [20, '#f5d87c'],
        ]) {
            art += polygon3(
                [
                    [x, ...p],
                    [x + 4, ...p],
                    [x + 4, ...q],
                    [x, ...q],
                ],
                color,
            );
        }
    }
    return (
        art +
        line3(
            [
                [-23, -4, 22],
                [22, -4, 22],
            ],
            '#fff0bf',
            1.1,
            'opacity=".7"',
        )
    );
}

function fixedChip() {
    let art = shadow3(80, 54, 0.38) + box3(0, 0, 0, 80, 54, 3, '#c19c55', '#8d6f40', '#78643e');
    function pins(side) {
        return range(6, (i) => {
            const x = -31 + i * 12.4;
            const y = side * 17;
            const segments = [
                [x, y, 14],
                [x, y + side * 8, 14],
                [x, y + side * 13, 3],
                [x, y + side * 19, 1],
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
    art += box3(0, 0, 5, 73, 36, 15, '#505f72', '#29364a', '#334354');
    art += topSurface(0, 0, 20.1, chipIcon(0, 0, 1.1, '#d7d6bc') + oval(-28, 0, 3, 3, '#96a3a7'));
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

function tree() {
    return (
        shadow3(17, 17, 0.22) +
        box3(0, 0, 0, 17, 17, 5, '#d2b785', '#9f7d59', '#84644f') +
        line3(
            [
                [0, 0, 5],
                [0, 0, 17],
            ],
            '#805c40',
            3,
        ) +
        box3(0, 0, 14, 22, 22, 12, '#dce998', '#9fb958', '#729945') +
        box3(0, 0, 26, 15, 15, 9, '#e8efb2', '#b5d075', '#86ad54')
    );
}

function spool() {
    const radius = 19;
    const bottom = project(0, 0, 4).y;
    const top = project(0, 0, 30).y;
    const ry = radius * PITCH_SIN;
    return (
        oval(2, 2, 29, 29 * PITCH_SIN, fill('shadow')) +
        oval(0, 0, 22, 22 * PITCH_SIN, '#a1a995') +
        oval(0, bottom, 22, 22 * PITCH_SIN, '#697c80') +
        path(`M-17 ${top}H17V${bottom}a17 ${17 * PITCH_SIN} 0 0 1 -34 0Z`, fill('brass')) +
        range(4, (i) =>
            path(
                `M-17 ${top + 3 + i * 4}a17 ${17 * PITCH_SIN} 0 0 0 34 0`,
                'none',
                'stroke="#927443" stroke-width="1"',
            ),
        ) +
        oval(0, top, radius, ry, fill('chrome')) +
        oval(0, top, 10, 10 * PITCH_SIN, '#3e5962') +
        oval(0, top, 6, 6 * PITCH_SIN, '#1c383e')
    );
}

function facilitySprite(type) {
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
        facilityArt(type),
    ];
}

const partsMark = `<circle r="11" fill="#fff6cf" stroke="#583f26" stroke-width="2"/>
    <path d="M-6-4 0-7 6-4v8L0 7-6 4Z" fill="#e8a438" stroke="#a06b28" stroke-width="1.2"/>
    <path d="m-6-4 6 3 6-3M0-1v8M-3-5.5l6 3" fill="none" stroke="#fff6d5" stroke-width="1.6"/>`;
const energyMark = `<circle r="11" fill="#155657" stroke="#d3fff0" stroke-width="1.7"/>
    <path d="M1-8-6 2h5l-1 6L7-3H2l2-5Z" fill="#a8ffe7"/>`;
const SPRITES = {
    partsMark: [-14, -14, 28, 28, partsMark],
    energyMark: [-14, -14, 28, 28, energyMark],
    shadow: [-34, -12, 68, 24, oval(0, 0, 34, 12, fill('shadow'))],
    glow: [-24, -24, 48, 48, oval(0, 0, 24, 24, fill('amber-glow'))],
    mintGlow: [-24, -24, 48, 48, oval(0, 0, 24, 24, fill('mint-glow'))],
    dangerGlow: [-24, -24, 48, 48, oval(0, 0, 24, 24, fill('red-glow'))],
    worker: [-24, -42, 48, 48, friendArt('worker')],
    melee: [-24, -42, 48, 48, friendArt('melee')],
    ranged: [-24, -42, 48, 48, friendArt('ranged')],
    shield: [-27, -42, 54, 48, friendArt('shield')],
    artillery: [-27, -49, 55, 57, friendArt('artillery')],
    piercer: [-24, -44, 66, 51, friendArt('piercer')],
    charger: [-29, -44, 61, 53, friendArt('charger')],
    electric: [-27, -54, 56, 61, friendArt('electric')],
    'unit-repair': [-25, -44, 56, 52, friendArt('repair')],
    blueprintBeacon: [
        -40,
        -70,
        80,
        82,
        fixedChip() +
            box(-17, -63, 34, 26, 3, '#dcf8ed', 'stroke="#456d75" stroke-width="2"') +
            line('M-10 -55h9v10h11m-20 0h5m5-11h10m-3 4v9', '#40849b', 2),
    ],
    challengeBeacon: [
        -43,
        -81,
        86,
        92,
        fixedChip() +
            path(
                'M0 -79l20 12v24L0 -32-20-43v-24z',
                '#38304d',
                'stroke="#eab993" stroke-width="3"',
            ) +
            line('M-9 -64l18 20m0-20-18 20', '#ffe0aa', 4),
    ],
    error: [-25, -42, 50, 47, enemyArt('error')],
    brute: [-29, -49, 58, 55, enemyArt('brute')],
    shooter: [-29, -47, 58, 53, enemyArt('shooter')],
    rammer: [-33, -42, 66, 48, rammerArt()],
    lobber: [-28, -61, 56, 67, lobberArt()],
    fuse: [-25, -56, 50, 62, fuseArt()],
    boss0: [-80, -114, 160, 136, guardianArt(0)],
    boss1: [-80, -114, 160, 136, guardianArt(1)],
    boss2: [-80, -114, 160, 136, guardianArt(2)],
    core: facilitySprite('core'),
    factory: facilitySprite('factory'),
    generator: facilitySprite('generator'),
    housing: facilitySprite('housing'),
    lab: facilitySprite('lab'),
    repair: facilitySprite('repair'),
    rapidTurret: facilitySprite('rapidTurret'),
    capacitorTurret: facilitySprite('capacitorTurret'),
    coilTurret: facilitySprite('coilTurret'),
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
    tree: [-23, -41, 46, 58, tree()],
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

const boardPaints = [
    ['#4f9e77', '#28755e', '#1e6b59', '#19504b', '#13363e'],
    ['#649b6d', '#407b56', '#36684d', '#27574a', '#1d3c3e'],
    ['#48958a', '#26736e', '#235e63', '#1a4a52', '#163947'],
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
    const bossX = [1480, 3530 - 2100, 5630 - 4200][index];
    const bossY = 750;
    art.push(oval(bossX, bossY, 213, 175, fill('territory')));
    art.push(
        oval(
            bossX,
            bossY,
            135,
            122,
            'none',
            'stroke="#c19676" stroke-width="2.9" stroke-dasharray="23 7" opacity=".59"',
        ),
    );
    art.push(
        oval(
            bossX,
            bossY,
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

export async function createArt(device, boards) {
    // Fixed regions reuse the same three authored PCB surfaces. Expanding the
    // world must not allocate a second set of full-board GPU textures.
    const [sheet, surfaces] = await Promise.all([
        createSpriteSheet(device),
        Promise.all(boards.slice(0, 3).map((board, index) => createBoard(device, board, index))),
    ]);
    const drawnBoards = boards.map((board, index) => {
        const sourceIndex = index % surfaces.length;
        const source = surfaces[sourceIndex];
        const from = project(boards[sourceIndex].x, boards[sourceIndex].y);
        const to = project(board.x, board.y);
        return { ...source, x: source.x + to.x - from.x, y: source.y + to.y - from.y };
    });
    return { ...sheet, boards: drawnBoards };
}
