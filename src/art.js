import { loadPbrMaps } from '@gamekit/rendering';
import { giantPart } from './giant-parts.js';
import { GIANTS } from './giants.js';
import { machineIcons } from './machine-icons.js';
import { COMBAT_GLYPHS } from './combat-labels.js';
import { UnitLighting } from './unit-lighting.js';
import { UnitMaterials } from './unit-materials.js';
import { CONFIG } from '@game/sim';
import { SQUAD_BUILDINGS, squadRoofHeight } from '@game/content';
import { UnitPose, MOTIONS, RIG_WORLD, UNIT_RIGS } from '@game/unit-rig';
import { VILLAGE_CELL } from '@game/village-footprint';

// Rig parts load from their original PNGs relative to this module.
// Fixed world assets are authored in the same XYZ coordinates as the deck.
// No hand-drawn sprite slant: roofs, walls, markings, and bases share project().
class BoardProjector {
    static project(x, y, z = 0, output = {}) {
        const depthAxis = y * YAW_COS - x * YAW_SIN;
        output.x = x * YAW_COS + y * YAW_SIN;
        output.y = depthAxis * PITCH_SIN - z * PITCH_COS;
        output.depth = depthAxis;
        return output;
    }
}

class SvgMarkup {
    static box(x, y, w, h, r, fill, extra = '') {
        return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}" ${extra}/>`;
    }

    static path(d, fill, extra = '') {
        return `<path d="${d}" fill="${fill}" ${extra}/>`;
    }

    static oval(x, y, w, h, fill, extra = '') {
        return `<ellipse cx="${x}" cy="${y}" rx="${w}" ry="${h}" fill="${fill}" ${extra}/>`;
    }

    static line(d, color, width = 1, extra = '') {
        return SvgMarkup.path(
            d,
            'none',
            `stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" ${extra}`,
        );
    }

    static range(count, fn) {
        return Array.from({ length: count }, (_, index) => fn(index)).join('');
    }

    static fill(id) {
        return `url(#${id})`;
    }

    static lg(id, colors, direction = 'x2="0" y2="100%"') {
        return `<linearGradient id="${id}" ${direction}>${colors.map((color, i) => `<stop offset="${i / (colors.length - 1)}" stop-color="${color}"/>`).join('')}</linearGradient>`;
    }

    static rg(id, color, opacity) {
        return `<radialGradient id="${id}"><stop stop-color="${color}" stop-opacity="${opacity}"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></radialGradient>`;
    }

    static svg(w, h, viewBox, defs, content) {
        return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="${viewBox}"><defs>${defs}</defs>${content}</svg>`;
    }
}

class FacilityArtwork {
    static chipIcon(x, y, scale, color) {
        return `<g transform="translate(${x} ${y}) scale(${scale})">${SvgMarkup.box(-8, -7, 16, 14, 2, 'none', `stroke="${color}" stroke-width="2"`)}
        ${SvgMarkup.range(3, (i) => SvgMarkup.line(`M${-5 + 5 * i} -10v3m0 14v3 M-11 ${-4 + i * 4}h3 M8 ${-4 + i * 4}h3`, color, 1.45))}
        ${SvgMarkup.oval(-2.7, -0.5, 1, 1, color)}${SvgMarkup.oval(2.7, -0.5, 1, 1, color)}
        ${SvgMarkup.line('M-2 2.8q2 1.5 4 0', color, 1.1)}</g>`;
    }

    static xy([x, y, z = 0]) {
        const p = BoardProjector.project(x, y, z);
        return `${Number(p.x.toFixed(4))} ${Number(p.y.toFixed(4))}`;
    }

    static polygon3(points, color, extra = '') {
        return SvgMarkup.path(`M${points.map(FacilityArtwork.xy).join('L')}Z`, color, extra);
    }

    static line3(points, color, width = 1, extra = '') {
        return SvgMarkup.line(`M${points.map(FacilityArtwork.xy).join('L')}`, color, width, extra);
    }

    static box3(x, y, z, w, d, height, top, front, side) {
        const x0 = x - w / 2,
            x1 = x + w / 2;
        const y0 = y - d / 2,
            y1 = y + d / 2;
        const z1 = z + height;
        return (
            FacilityArtwork.polygon3(
                [
                    [x0, y0, z],
                    [x0, y1, z],
                    [x0, y1, z1],
                    [x0, y0, z1],
                ],
                side,
            ) +
            FacilityArtwork.polygon3(
                [
                    [x0, y1, z],
                    [x1, y1, z],
                    [x1, y1, z1],
                    [x0, y1, z1],
                ],
                front,
            ) +
            FacilityArtwork.polygon3(
                [
                    [x0, y0, z1],
                    [x1, y0, z1],
                    [x1, y1, z1],
                    [x0, y1, z1],
                ],
                top,
            ) +
            FacilityArtwork.line3(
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

    static topSurface(x, y, z, content) {
        const p = BoardProjector.project(x, y, z);
        return `<g transform="translate(${p.x} ${p.y})"><g transform="${FLOOR_MATRIX}">${content}</g></g>`;
    }

    static wallSurface(axis, x, y, z, content) {
        const p = BoardProjector.project(x, y, z);
        const a = axis === 'x' ? YAW_COS : YAW_SIN;
        const b = axis === 'x' ? -YAW_SIN * PITCH_SIN : YAW_COS * PITCH_SIN;
        return `<g transform="matrix(${a} ${b} 0 ${PITCH_COS} ${p.x} ${p.y})">${content}</g>`;
    }

    static atWorld(x, y, z, content, scale = 1) {
        const p = BoardProjector.project(x, y, z);
        return `<g transform="translate(${p.x} ${p.y}) scale(${scale})">${content}</g>`;
    }

    static shadow3(w, d, strength = 0.42, primitives = SVG_PRIMITIVES) {
        const { topSurface } = primitives;
        return topSurface(
            3,
            5,
            0.1,
            SvgMarkup.oval(2, 1, w * 0.72, d * 0.77, SvgMarkup.fill('soft-occlusion')) +
                SvgMarkup.box(-w / 2 - 3, -d / 2 - 3, w + 6, d + 6, 5, '#121b38', `opacity="${strength}"`),
        );
    }

    static windowRow(length, z, count, tall = false) {
        const gap = length / (count + 1);
        const width = Math.min(9, gap * 0.65);
        const height = tall ? 15 : 11;
        return SvgMarkup.range(count, (i) => {
            const x = -length / 2 + gap * (i + 1) - width / 2;
            return (
                SvgMarkup.box(x - 1.5, z - 1, width + 3, height + 3, 2, '#ffe3b4') +
                SvgMarkup.box(x - 1.5, z - 2, width + 3, height + 3, 2, SvgMarkup.fill('contact')) +
                SvgMarkup.oval(x + width / 2, z + height / 2, width + 4, height + 5, SvgMarkup.fill('lamp-halo')) +
                SvgMarkup.box(x, z, width, height, 1.2, SvgMarkup.fill('window')) +
                SvgMarkup.path(
                    `M${x} ${z + height * 0.6}l${width} ${-height * 0.34}v2.3l${-width} ${height * 0.34}z`,
                    '#fff',
                    'opacity=".42"',
                ) +
                SvgMarkup.line(`M${x + 1} ${z + height - 1}h${width - 2}`, '#ffffed', 1.3)
            );
        });
    }

    // These details are composited once into the same roof and window sprites.
    static facade(length, height, panes, tall) {
        const x = -length / 2;
        return (
            SvgMarkup.box(x, 2, length, 4, 0, '#141834', 'opacity=".32"') +
            SvgMarkup.box(x, height - 10, length, 6, 0, '#181a36', 'opacity=".28"') +
            SvgMarkup.box(x, 3, 1.6, height - 7, 0, '#fff5e2', 'opacity=".58"') +
            SvgMarkup.box(-x - 2, 3, 2, height - 7, 0, '#172341', 'opacity=".26"') +
            (tall ? SvgMarkup.box(x, height / 2 - 1, length, 2.5, 0, '#4a5874') : '') +
            FacilityArtwork.windowRow(length - 8, height < 50 ? 8 : 11, panes, height >= 56) +
            (tall ? FacilityArtwork.windowRow(length - 8, height / 2 + 4, panes) : '')
        );
    }

    static ceramicCover(w, d, roof) {
        return (
            SvgMarkup.box(-w / 2, -d / 2, w, d, 3, SvgMarkup.fill('enamel')) +
            SvgMarkup.box(1 - w / 2, 1 - d / 2, w - 2, d - 2, 2, roof, 'opacity=".65"') +
            SvgMarkup.box(
                3 - w / 2,
                3 - d / 2,
                w - 6,
                d - 6,
                1.5,
                'none',
                'stroke="#7887a2" stroke-width=".8" opacity=".5"',
            ) +
            SvgMarkup.range(4, (i) => {
                const x = (i & 1 ? 1 : -1) * (w / 2 - 5);
                const y = (i & 2 ? 1 : -1) * (d / 2 - 5);
                return (
                    SvgMarkup.oval(x, y + 0.9, 2, 2, '#a9a4ab') +
                    SvgMarkup.oval(x, y, 1.9, 1.9, SvgMarkup.fill('brass')) +
                    SvgMarkup.oval(x - 0.6, y - 0.6, 0.9, 0.7, '#fffadc')
                );
            })
        );
    }

    static dish(x, y, z, scale = 1, primitives = SVG_PRIMITIVES) {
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
                `${SvgMarkup.oval(0, 0, 13, 7, '#f9edcf', 'transform="rotate(-40)" stroke="#8c959f" stroke-width="1"')}
            ${SvgMarkup.path('M-10 7q10-3 19-15q5 10-11 17z', '#fffcdf')}
            ${SvgMarkup.line('M-2 2l9-13', '#9a8e7f', 1.2)}${SvgMarkup.oval(8, -12, 2.2, 2.2, '#f8cc70')}`,
                scale,
            )
        );
    }

    static turretArt(type, w, d, state = 'idle', primitives = SVG_PRIMITIVES) {
        const { box3, topSurface, atWorld, shadow3, group } = primitives;
        const { muzzleHeight, accent, hot } = TURRET_ART[type];
        let result =
            shadow3(w, d, 0.3) +
            box3(0, 0, 0, w, d, 4, '#d8ccb0', '#82756b', '#675f69') +
            box3(0, 0, 4, w - 4, d - 4, 4, '#667b87', '#435663', '#374855') +
            topSurface(
                0,
                0,
                8.1,
                SvgMarkup.range(4, (i) =>
                    SvgMarkup.oval(
                        (i & 1 ? 1 : -1) * (w / 2 - 5),
                        (i & 2 ? 1 : -1) * (d / 2 - 5),
                        1.55,
                        1.55,
                        '#ffe0a0',
                    ),
                ),
            );

        if (type === 'socket') {
            // A single luminous glass diode with a brass collar.
            result += box3(0, 0, 8, 17, 17, 4, '#afced0', '#597985', '#426270');
            result += atWorld(
                0,
                0,
                12,
                SvgMarkup.oval(0, -1, 10, 4, SvgMarkup.fill('brass')) +
                    SvgMarkup.path(
                        'M-7 -3V-9A7 7 0 0 1 7 -9V-3Q0 1 -7 -3Z',
                        SvgMarkup.fill('glass-cyan'),
                        'stroke="#125569" stroke-width="1.2"',
                    ) +
                    SvgMarkup.oval(0, -9, 16, 16, SvgMarkup.fill('mint-glow')) +
                    SvgMarkup.line('M-3 -6V-10Q-3 -12 -1 -12', hot, 2.2) +
                    SvgMarkup.line('M-7 -3Q0 1 7 -3', '#62c8da', 1.4),
            );
        } else if (type === 'missileTurret') {
            result += box3(0, 0, 8, 20, 20, 6, '#a7bac8', '#516084', '#334463');
            result += atWorld(
                0,
                0,
                14,
                SvgMarkup.oval(0, 0, 11, 4.5, SvgMarkup.fill('brass')) +
                    SvgMarkup.oval(0, 0, 9, 3, '#24263d') +
                    (state === 'empty'
                        ? SvgMarkup.oval(0, 0, 4, 1.5, accent)
                        : '<g transform="translate(0 -10)">' + FacilityArtwork.cometArt() + '</g>'),
            );
        } else if (type === 'capacitorTurret') {
            result += box3(0, 0, 8, w - 4, 18, 10, '#ae8565', '#78523e', '#634638');
            const top = BoardProjector.project(0, 0, muzzleHeight).y;
            const bottom = BoardProjector.project(0, 0, 14).y;
            const radius = w * 0.36;
            const rim = radius * PITCH_SIN;
            const post = w * 0.39;
            result += group(post, 0, () =>
                atWorld(post, 0, 13, SvgMarkup.box(-2, -10, 4, 13, 2, SvgMarkup.fill('brass'))),
            );
            result += group(0, 0, () =>
                atWorld(
                    0,
                    0,
                    0,
                    SvgMarkup.path(
                        `M-${radius} ${top}H${radius}V${bottom}a${radius} ${rim} 0 0 1 -${radius * 2} 0Z`,
                        SvgMarkup.fill('glass-amber'),
                    ) +
                        SvgMarkup.oval(0, top, radius + 1, rim, SvgMarkup.fill('brass')) +
                        SvgMarkup.oval(0, top, radius - 3, rim - 2, '#9b572e') +
                        SvgMarkup.oval(0, top, radius - 6, rim - 4, accent) +
                        SvgMarkup.line(`M-8 ${top + 6}v6`, hot, 1.6),
                ),
            );
            result += group(-post, 0, () =>
                atWorld(-post, 0, 13, SvgMarkup.box(-2, -10, 4, 13, 2, SvgMarkup.fill('brass'))),
            );
        } else {
            result += box3(0, 0, 8, 18, d - 18, 6, '#a095bc', '#655372', '#514663');
            result += topSurface(0, 0, 14.1, SvgMarkup.line(`M0 ${-d / 2 + 10}V${d / 2 - 10}`, accent, 2));
            result += box3(0, 0, 14, 8, 9, muzzleHeight - 14, '#e2d9f3', '#836997', '#645580');
            for (const level of [18, 24, 30, 36, 42]) {
                const radius = 9.5 - (level - 18) * 0.11;
                result += atWorld(
                    0,
                    0,
                    level,
                    SvgMarkup.oval(0, 1.5, radius, radius * PITCH_SIN, '#695085') +
                        SvgMarkup.oval(0, 0, radius, radius * PITCH_SIN, SvgMarkup.fill('coil-metal')) +
                        SvgMarkup.oval(0, 0, radius * 0.42, radius * 0.33, '#514664'),
                );
            }
            result += atWorld(
                0,
                0,
                muzzleHeight,
                SvgMarkup.oval(0, 0, 6, 4.6, accent) + SvgMarkup.oval(-1, -1.2, 3.2, 2.2, hot),
            );
        }
        return result;
    }

    // Shared portrait and flight sprite for the small, toy-like comet.
    static cometArt() {
        return (
            SvgMarkup.path(
                'M-5 0L-9 7V11L0 7 9 11V7L5 0Z',
                SvgMarkup.fill('salmon'),
                'stroke="#532f50" stroke-width="1.6"',
            ) +
            SvgMarkup.box(-3, 6, 6, 6, 1, SvgMarkup.fill('chrome'), 'stroke="#27354e" stroke-width="1"') +
            SvgMarkup.path(
                'M-5 7Q-8 -7 0 -15Q8 -7 5 7Z',
                SvgMarkup.fill('satin'),
                'stroke="#312c52" stroke-width="1.5"',
            ) +
            SvgMarkup.path('M-4 -8Q-3 -11 0 -14Q3 -11 4 -8Z', SvgMarkup.fill('salmon')) +
            SvgMarkup.oval(0, -2, 3.3, 3.3, SvgMarkup.fill('glass-cyan'), 'stroke="#2b4767" stroke-width="1.3"') +
            SvgMarkup.line('M-4 5H4', '#f48447', 2.5)
        );
    }

    static socketPad(w, d, accent, primitives) {
        const { box3, topSurface, shadow3 } = primitives;
        const h = FACILITY_HEIGHTS.socket;
        const face =
            SvgMarkup.box(-12, -12, 24, 24, 3, SvgMarkup.fill('indigo-chip')) +
            SvgMarkup.range(
                4,
                (i) =>
                    `<g transform="rotate(${90 * i})">` +
                    SvgMarkup.line('M-2 -12V-8M2 -12V-8', '#ffd986', 1.6) +
                    SvgMarkup.oval(9.5, -9.5, 1.35, 1.35, SvgMarkup.fill('brass')) +
                    '</g>',
            ) +
            SvgMarkup.oval(0, 0, 9, 9, SvgMarkup.fill('brass')) +
            SvgMarkup.oval(0, 0, 6.7, 6.7, SvgMarkup.fill('contact')) +
            SvgMarkup.line('M-7 0A7 7 0 0 1 4 -5.7', '#fff4c8', 1.1) +
            SvgMarkup.oval(0, 0, 6, 6, accent) +
            SvgMarkup.oval(-1, -1, 2.7, 2.7, '#fff9dc');
        return (
            shadow3(w, d, 0.27) +
            box3(0, 0, 0, w, d, 4, '#dbd4b8', '#78758a', '#4b546e') +
            box3(0, 0, 4, w - 2, d - 2, h - 4, '#ffde8c', '#b47f45', '#865239') +
            topSurface(0, 0, h + 0.1, face)
        );
    }

    static facilityArt(type, state, primitives = SVG_PRIMITIVES) {
        const { box3, topSurface, wallSurface, line3, atWorld, shadow3, dish, group } = primitives;
        const spec = CONFIG.buildings[type];
        const w = spec.w * CELL.width - 6;
        const d = spec.h * CELL.height - 6;
        const footprint = `${spec.w * CELL.width} ${spec.h * CELL.height}`;
        if (spec.machine) {
            // One low, chamfered steel bed per cell, with the control badge centered once per module.
            return (
                box3(0, 0, 0, w + 4, d + 4, 5, '#61798d', '#283d57', '#1d2e47') +
                box3(0, 0, 5, w + 1, d + 1, 4, '#415776', '#c98736', '#945a30') +
                topSurface(
                    0,
                    0,
                    9.2,
                    '<path d="M-12-6v-6h6M6-12h6v6M12 6v6H6M-6 12h-6V6" fill="none" stroke="#ffd274" stroke-width="2"/>',
                )
            );
        }
        if (state === 'link' && !spec.squad && type !== 'missileTurret')
            return FacilityArtwork.socketPad(w, d, spec.color, primitives);
        if (socketAttachments[type]) {
            const h = FACILITY_HEIGHTS[type];
            return (
                FacilityArtwork.socketPad(w, d, spec.color, primitives) +
                box3(
                    0,
                    0,
                    FACILITY_HEIGHTS.socket,
                    21,
                    21,
                    h - FACILITY_HEIGHTS.socket,
                    '#293854',
                    '#657592',
                    '#36466a',
                ) +
                topSurface(0, 0, h + 0.1, SvgMarkup.oval(0, 0, 9, 9, spec.color)) +
                atWorld(0, 0, h + 1, socketAttachments[type]())
            );
        }
        if (spec.weapon)
            return `<g data-asset="${type}" data-footprint="${footprint}">${FacilityArtwork.turretArt(type, w, d, state, primitives)}</g>`;
        const [roof, wall, side, trim] = spec.squad
            ? ['#f3eadf', '#d7cba8', '#596e92', spec.color]
            : {
                  core: ['#fff2dc', '#9d8490', '#3e4867', '#2a65ae'],
                  generator: ['#fff0c8', '#d8b675', '#ae8558', '#f3b53e'],
              }[type];
        const bodyW = w - 6,
            bodyD = d - 6;
        const h = FACILITY_HEIGHTS[type];
        const tall = h >= 46;
        let result =
            shadow3(w, d, 0.28) +
            box3(0, 0, 0, w, d, 4, '#d1c2a5', '#756d70', '#606575') +
            box3(0, 0, 4, bodyW, bodyD, h - 4, roof, wall, side);
        result += wallSurface('x', 0, bodyD / 2 + 0.1, h, FacilityArtwork.facade(bodyW, h, spec.w * 2 - 1, tall), true);
        result += wallSurface(
            'y',
            -bodyW / 2 - 0.1,
            0,
            h,
            FacilityArtwork.facade(bodyD, h, spec.h * 2 - 1, tall),
            true,
        );
        result += box3(0, 0, h - 3, bodyW + 2, bodyD + 2, 3, roof, trim, trim);
        result += topSurface(0, 0, h + 0.05, FacilityArtwork.ceramicCover(bodyW + 2, bodyD + 2, roof));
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
            result += topSurface(-5, -4, h + 3.1, FacilityArtwork.chipIcon(0, 0, 1.1, '#344059'));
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
                SvgMarkup.oval(0, 0, 13, 13, SvgMarkup.fill('lamp-halo')) +
                    SvgMarkup.oval(0, 0, 4.3, 4.3, '#ffbd39') +
                    SvgMarkup.oval(-0.25, -0.5, 3.2, 3.2, '#fffbe1'),
            );
            result += wallSurface(
                'x',
                11,
                bodyD / 2 + 1,
                h - 8,
                SvgMarkup.line('M-8 -2h16', '#ba995a', 2.4) +
                    SvgMarkup.path(
                        'M-7 0H7v32l-7-3-7 3z',
                        SvgMarkup.fill('banner'),
                        'stroke="#a1d9ff" stroke-width=".9"',
                    ) +
                    FacilityArtwork.chipIcon(0, 14, 0.55, '#fff8de'),
            );
        } else if (state === 'link') {
            // Secondary cells use the group's roof palette but have no second role badge.
            result += box3(0, 0, h, 13, 13, 2, trim, wall, side);
            result += topSurface(0, 0, h + 2.1, SvgMarkup.oval(0, 0, 4, 4, '#ffe19a'));
        } else if (spec.squad) {
            // Bake the same insignia as the squad's field marker. Billboard it so it stays
            // legible when the chip rotates. The gold bezel denotes a connected facility.
            const [accent, shape] = squadMarks[spec.squad.type];
            const rim = spec.patternOnly ? '#ffd263' : '#fff4d6';
            result += box3(0, 0, h, 17, 17, 3, rim, trim, side);
            result += atWorld(
                0,
                0,
                h + 13,
                SvgMarkup.box(-11, -11, 22, 22, 5, '#132a44', 'stroke="' + rim + '" stroke-width="2"') +
                    SvgMarkup.path(shape, accent),
            );
        } else if (type === 'generator') {
            result += group(6, -5, () => atWorld(6, -5, h, BoardSpriteArtwork.capacitor('cobalt'), 0.37));
            result += group(-6, 5, () => atWorld(-6, 5, h, BoardSpriteArtwork.capacitor('turquoise'), 0.31));
            result += wallSurface(
                'y',
                -bodyW / 2 - 0.2,
                0,
                h - 9,
                SvgMarkup.path('M1 -1l-7 10h6l-2 9L8 5H2l4-7z', '#fff7ba'),
            );
        }
        return `<g data-asset="${type}" data-footprint="${footprint}">${result}</g>`;
    }

    static facilityBounds(type) {
        const spec = CONFIG.buildings[type];
        const width = (spec.w * CELL.width + spec.h * CELL.height) * YAW_COS;
        const floorHalfHeight = width * 0.5 * PITCH_SIN;
        const artHeight = TURRET_ART[type]?.muzzleHeight ?? FACILITY_HEIGHTS[type] + 38;
        const top = -floorHalfHeight - artHeight * PITCH_COS - 8;
        const bottom = floorHalfHeight + 8;
        const left = Math.floor(-width / 2 - 8);
        const above = Math.floor(top);
        return [left, above, Math.ceil(width / 2 + 8) - left, Math.ceil(bottom) - above];
    }
}

class BoardSpriteArtwork {
    static capacitor(color, surface = false) {
        const heightScale = surface ? 0.67 : 1;
        const radius = 17;
        const bottom = BoardProjector.project(0, 0, 4 * heightScale).y;
        const top = BoardProjector.project(0, 0, 57 * heightScale).y;
        const shadow = surface ? BoardProjector.project(0, 3) : { x: 2, y: 2 };
        const ry = radius * PITCH_SIN;
        const rimHeight = 4 * heightScale;
        return `${SvgMarkup.oval(shadow.x + 4, shadow.y + 3, 24, 24 * PITCH_SIN, SvgMarkup.fill('soft-occlusion'))}
        ${SvgMarkup.oval(0, 1, 19, 19 * PITCH_SIN, SvgMarkup.fill('contact'))}
        ${SvgMarkup.oval(0, 0, 19, 19 * PITCH_SIN, SvgMarkup.fill('brass'))}
        ${SvgMarkup.oval(0, bottom, 18, 18 * PITCH_SIN, '#b5c6c6')}
        ${SvgMarkup.path(`M${-radius} ${top}H${radius}V${bottom}a${radius} ${ry} 0 0 1 ${-radius * 2} 0Z`, SvgMarkup.fill(color))}
        ${SvgMarkup.path(`M${-radius} ${bottom - rimHeight}a${radius} ${ry} 0 0 0 ${radius * 2} 0v${rimHeight}a${radius} ${ry} 0 0 1 ${-radius * 2} 0z`, SvgMarkup.fill('chrome'))}
        ${SvgMarkup.oval(0, top, radius, ry, SvgMarkup.fill('chrome'))}
        ${SvgMarkup.oval(0, top - 0.5, 14, 14 * PITCH_SIN, '#394368')}
        ${SvgMarkup.oval(0, top - 1, 13, 13 * PITCH_SIN, SvgMarkup.fill('satin'))}
        ${FacilityArtwork.topSurface(0, 0, 58 * heightScale, SvgMarkup.line('M-7 1H7M1 -7V7', '#fff4da', 1.7) + SvgMarkup.line('M-7 0H7M0 -7V7', '#626e90', 1.4))}
        ${SvgMarkup.line(`M-9 ${top + 10 * heightScale}v${20 * heightScale}`, '#b0e4ee', 2.3, 'opacity=".75"')}
        ${SvgMarkup.path(`M8 ${top + 12 * heightScale}l5 ${-3 * heightScale}v${29 * heightScale}l-5 ${3 * heightScale}z`, '#edf6db', 'opacity=".65"')}`;
    }

    static led(color, glow, surface = false) {
        const heightScale = surface ? 0.74 : 1;
        const bottom = BoardProjector.project(0, 0, 6 * heightScale).y;
        const top = BoardProjector.project(0, 0, 36 * heightScale).y;
        const capCurve = top + 8 * heightScale;
        const capRise = top - 7 * heightScale;
        return (
            FacilityArtwork.shadow3(31, 31, 0.25) +
            FacilityArtwork.box3(0, 0, 0, 30, 30, 4 * heightScale, '#c5af7b', '#847963', '#69716e') +
            SvgMarkup.oval(0, bottom, 14, 14 * PITCH_SIN, '#dec18a') +
            SvgMarkup.path(
                `M-11 ${bottom}V${capCurve}C-11 ${capRise} 11 ${capRise} 11 ${capCurve}V${bottom}Q0 ${bottom + 12 * heightScale} -11 ${bottom}Z`,
                SvgMarkup.fill(color),
            ) +
            SvgMarkup.oval(0, bottom - 4 * heightScale, 27, surface ? 27 * PITCH_SIN : 23, SvgMarkup.fill(glow)) +
            SvgMarkup.oval(0, bottom + 1, 10, 5 * heightScale, SvgMarkup.fill(glow)) +
            SvgMarkup.line(`M-9 ${bottom}q8 ${9 * heightScale} 18 0`, '#f3ffff', 1, 'opacity=".65"') +
            SvgMarkup.line(`M-5 ${top + 4 * heightScale}v${12 * heightScale}`, '#ffffec', 2.7, 'opacity=".8"') +
            SvgMarkup.oval(-3, top + 2 * heightScale, 2.3, 2.3 * heightScale, '#fffbe4') +
            SvgMarkup.line(
                `M1 ${bottom - heightScale}v${-12 * heightScale}l5 ${-3 * heightScale}`,
                '#fff2c5',
                1.6,
                'opacity=".8"',
            )
        );
    }

    static resistor(surface = false) {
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
        let art = FacilityArtwork.shadow3(90, 19, 0.22);
        for (const side of [-1, 1]) {
            const wire = [
                [side * 48, 0, heightScale],
                [side * 37, 0, heightScale],
                [side * 30, 0, centerZ * heightScale],
                [side * 22, 0, centerZ * heightScale],
            ];
            const leads = FacilityArtwork.line3(wire, '#687e8c', 4) + FacilityArtwork.line3(wire, '#e6efdf', 2.1);
            const pad = FacilityArtwork.topSurface(
                side * 48,
                0,
                0,
                SvgMarkup.oval(0, 0, 8, 8, SvgMarkup.fill('brass')) +
                    SvgMarkup.oval(0, 0, 5, 5, SvgMarkup.fill('solder')),
            );
            art += surface ? pad + leads : leads + pad;
        }
        for (const { p, q, light } of segments) {
            const drawFace = (left, right, fill) =>
                FacilityArtwork.polygon3(
                    [
                        [left, ...p],
                        [right, ...p],
                        [right, ...q],
                        [left, ...q],
                    ],
                    fill,
                );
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
            FacilityArtwork.line3(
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

    static fixedChip(surface = false) {
        const heightScale = surface ? 0.78 : 1;
        let art =
            FacilityArtwork.shadow3(80, 54, 0.38) +
            FacilityArtwork.box3(0, 0, 0, 80, 54, 3 * heightScale, '#c19c55', '#8d6f40', '#78643e');
        function pins(side) {
            return SvgMarkup.range(6, (i) => {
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
                            FacilityArtwork.polygon3(
                                [
                                    [a[0] - 2.5, a[1], a[2]],
                                    [a[0] + 2.5, a[1], a[2]],
                                    [b[0] + 2.5, b[1], b[2]],
                                    [b[0] - 2.5, b[1], b[2]],
                                ],
                                SvgMarkup.fill('satin'),
                            ) +
                            FacilityArtwork.line3(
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
        art += FacilityArtwork.box3(
            0,
            0,
            5 * heightScale,
            73,
            36,
            15 * heightScale,
            SvgMarkup.fill('indigo-chip'),
            '#1d243c',
            '#353951',
        );
        art += FacilityArtwork.topSurface(
            0,
            0,
            20.1 * heightScale,
            SvgMarkup.box(-34, -15.5, 68, 31, 3, 'none', 'stroke="#a9b7d0" opacity=".42"') +
                FacilityArtwork.chipIcon(0, 0, 1.1, '#ffd798') +
                SvgMarkup.oval(-28, 0, 3.2, 3.2, SvgMarkup.fill('contact')) +
                SvgMarkup.oval(-28, 0, 1.8, 1.8, SvgMarkup.fill('brass')) +
                SvgMarkup.range(3, (i) => SvgMarkup.box(18, i * 4 - 5, i === 2 ? 8 : 12, 1.2, 0.5, '#9ba2ba')),
        );
        art += pins(1);
        return art;
    }

    static crate(heavy = false) {
        const top = heavy ? '#9ec9d3' : '#efc585';
        const front = heavy ? '#5c8ba0' : '#bd8e52';
        const side = heavy ? '#59718c' : '#966f43';
        return (
            FacilityArtwork.shadow3(27, 24, 0.27) +
            FacilityArtwork.box3(0, 0, 0, 27, 24, 17, top, front, side) +
            FacilityArtwork.topSurface(
                0,
                0,
                17.1,
                SvgMarkup.line('M-8 -11V11M8 -11V11', heavy ? '#d5ede0' : '#ffe0a2', 2.7),
            ) +
            FacilityArtwork.wallSurface(
                'x',
                0,
                12.1,
                17,
                SvgMarkup.line('M-8 0v17M8 0v17', heavy ? '#bddcd6' : '#e2b874', 2.3),
            ) +
            FacilityArtwork.topSurface(0, 0, 17.2, SvgMarkup.box(-3, -3, 6, 6, 0.8, heavy ? '#efffed' : '#fff6c2'))
        );
    }

    static spool(surface = false) {
        const heightScale = surface ? 0.77 : 1;
        const radius = 19;
        const bottom = BoardProjector.project(0, 0, 4 * heightScale).y;
        const top = BoardProjector.project(0, 0, 30 * heightScale).y;
        const shadow = surface ? BoardProjector.project(0, 3) : { x: 2, y: 2 };
        const ry = radius * PITCH_SIN;
        return (
            SvgMarkup.oval(shadow.x + 4, shadow.y + 2, 29, 29 * PITCH_SIN, SvgMarkup.fill('soft-occlusion')) +
            SvgMarkup.oval(0, 0, 22, 22 * PITCH_SIN, '#a1a995') +
            SvgMarkup.oval(0, bottom, 22, 22 * PITCH_SIN, '#697c80') +
            SvgMarkup.path(`M-17 ${top}H17V${bottom}a17 ${17 * PITCH_SIN} 0 0 1 -34 0Z`, SvgMarkup.fill('copper')) +
            SvgMarkup.range(4, (i) =>
                SvgMarkup.path(
                    `M-17 ${top + (3 + i * 4) * heightScale}a17 ${17 * PITCH_SIN} 0 0 0 34 0`,
                    'none',
                    'stroke="#6e3e34" stroke-width="1"',
                ),
            ) +
            SvgMarkup.oval(0, top, radius, ry, SvgMarkup.fill('chrome')) +
            SvgMarkup.oval(0, top - 1, 16, 16 * PITCH_SIN, SvgMarkup.fill('satin')) +
            SvgMarkup.oval(0, top, 10, 10 * PITCH_SIN, SvgMarkup.fill('solder')) +
            SvgMarkup.oval(0, top, 6, 6 * PITCH_SIN, '#1c383e')
        );
    }

    static deckPattern(pixels) {
        const side = (pixels * DECK_REPEAT) / 2; // Two atlas pixels per sprite unit.
        let content = '';
        for (let y = 0; y < DECK_REPEAT; y++)
            for (let x = 0; x < DECK_REPEAT; x++) {
                const color = (x + y) % 2 ? '#546984' : '#5b708b';
                const dot =
                    (x + y) % 3 === 1 ? SvgMarkup.oval(CELL.width - 4, CELL.height - 3, 0.9, 0.9, '#c9c7aa') : '';
                content +=
                    '<g transform="translate(' +
                    x * CELL.width +
                    ' ' +
                    y * CELL.height +
                    ')">' +
                    SvgMarkup.box(0.9, 0.9, CELL.width - 1.8, CELL.height - 1.8, 0, color) +
                    dot +
                    '<path d="M4 6V3H9" stroke="#90a2a4" stroke-width=".8" fill="none"/></g>';
            }
        return [0, 0, side, side, '<g transform="scale(' + pixels / (2 * CELL.width) + ')">' + content + '</g>'];
    }

    static orbitFace(tint, core) {
        return [
            -10,
            -10,
            20,
            20,
            SvgMarkup.oval(0, 0, 9, 9, '#14334c') +
                SvgMarkup.oval(0, 0, 7.74, 7.74, tint) +
                SvgMarkup.oval(0, 0, 5.13, 5.13, core) +
                SvgMarkup.oval(-2.34, -2.7, 2.43, 2.43, '#fff'),
        ];
    }
}

class PortraitArtwork {
    static standingHeight({ ground, parts }) {
        return ground[1] - parts.head[1] + parts.head[3] / 2;
    }

    // 색상환의 한 구간을 다른 색상으로 옮긴다. 밝기와 채도는 유지하고, 구간 가장자리는 섞어 테두리가 남지 않게 한다.
    static shiftHue(canvas, top, height, weigh, target) {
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

    static teamBlue(hue) {
        return Math.max(0, Math.min(1, (hue - 196) / 10, (262 - hue) / 8));
    }

    // 적 자폭병은 몸이 빨강이라 경고 램프를 노랑으로 바꿔 구분한다.
    static yellowLamp(lamp) {
        const canvas = document.createElement('canvas');
        canvas.width = lamp.width;
        canvas.height = lamp.height;
        canvas.getContext('2d').drawImage(lamp, 0, 0);
        PortraitArtwork.shiftHue(canvas, 0, canvas.height, (hue) => (hue < 30 || hue > 330 ? 1 : 0), 46);
        return canvas;
    }

    // 성장 패널이 쓰는 병사·건물 그림. 게임에 서는 원본에서 만들고 그려진 부분만 잘라 낸다.
    static trimmed(canvas) {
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

    static async decoded(url) {
        const image = new Image();
        image.src = url;
        await image.decode();
        return image;
    }

    // Menu images are cached by fillPictures. Bake the idle pose with its own
    // high-resolution combat material maps, one portrait at a time. No GL readback.
    static unitPortrait(type, cell, part) {
        const [, , w, h] = cell;
        const scale = 216 / h;
        const pad = 2;
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(w * scale) + pad * 2;
        canvas.height = Math.ceil(h * scale) + pad * 2;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        const frame = {
            x: pad,
            y: pad,
            w: canvas.width - 2 * pad,
            h: canvas.height - 2 * pad,
            cell,
            type,
            motion: 'idle',
            ms: 0,
        };
        ctx.translate(pad - cell[0] * scale, pad - cell[1] * scale);
        ctx.scale(scale, scale);
        new UnitPose(ctx, type, part).draw(frame.motion, frame.ms);
        const maps = UnitMaterials.bake(canvas, [frame], canvas.height, part, scale);
        PortraitArtwork.lightPortrait(maps, 1.55);
        ctx.putImageData(maps.albedo, 0, 0);
        return PortraitArtwork.trimmed(canvas);
    }

    static lightPortrait({ albedo, normal, ormh, emissive }, strength) {
        const px = albedo.data;
        // The upper-left key lights the enamel, and the cool rim catches exposed
        // metal. The ink is rough enough to stay dark even on a steep bevel.
        const sun = [1, 0.88, 0.72],
            sky = [0.37, 0.67, 1];
        for (let i = 0; i < px.length; i += 4) {
            if (!px[i + 3]) continue;
            const nx = (normal.data[i] - 128) * strength;
            const ny = (normal.data[i + 1] - 128) * strength;
            const nz = normal.data[i + 2] - 128;
            const norm = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
            const key = Math.max(0, (-0.51 * nx + 0.55 * ny + 0.66 * nz) / norm);
            const rim = Math.max(0, (0.76 * nx - 0.42 * ny + 0.5 * nz) / norm);
            const ao = ormh.data[i] / 255;
            const gloss = 1 - ormh.data[i + 1] / 255;
            const metal = ormh.data[i + 2] / 255;
            const nh = Math.max(0, (-0.28 * nx + 0.3 * ny + 0.91 * nz) / norm);
            const sheen = gloss * (0.45 + metal) * nh ** 32;
            for (let c = 0; c < 3; c++) {
                const light = 0.56 + 0.56 * sun[c] * key + 0.2 * sky[c] * rim;
                px[i + c] = px[i + c] * light * ao + 115 * sheen * sun[c] + 0.25 * emissive.data[i + c];
            }
        }
    }

    static async menuPictures() {
        const units = {};
        for (const [type, { cell, parts }] of Object.entries(UNIT_RIGS)) {
            const images = new Map(
                await Promise.all(
                    Object.keys(parts).map(async (name) => {
                        const key = type + '/' + name;
                        return [key, await PortraitArtwork.decoded(UNIT_PARTS[key])];
                    }),
                ),
            );
            units[type] = PortraitArtwork.unitPortrait(type, cell, (key) => images.get(key));
        }
        const buildings = {};
        for (const type of Object.keys(CONFIG.buildings)) {
            if (type === 'core' || CONFIG.buildings[type].enemyOnly) continue;
            if (CONFIG.buildings[type].machine) {
                buildings[type] =
                    'data:image/svg+xml;charset=utf-8,' +
                    encodeURIComponent(
                        SvgMarkup.svg(
                            144,
                            126,
                            '0 0 48 42',
                            '',
                            '<g fill="none" stroke-linecap="round" stroke-linejoin="round">' +
                                machineIcons[type] +
                                '</g>',
                        ),
                    );
                continue;
            }
            const [left, top, w, h] = FACILITY_BOUNDS[type];
            const markup = FacilityArtwork.facilityArt(type);
            const image = await PortraitArtwork.decoded(
                'data:image/svg+xml;charset=utf-8,' +
                    encodeURIComponent(SvgMarkup.svg(w * 3, h * 3, `${left} ${top} ${w} ${h}`, sheetDefs, markup)),
            );
            const canvas = document.createElement('canvas');
            canvas.width = w * 3;
            canvas.height = h * 3;
            canvas.getContext('2d').drawImage(image, 0, 0);
            buildings[type] = PortraitArtwork.trimmed(canvas);
        }
        return { units, buildings };
    }

    static giantPortraits(textures, side) {
        // The selection grid only needs the idle and impact columns.
        const { width, height } = textures.albedo;
        const strip = {};
        for (const [name, map] of Object.entries(textures)) {
            const pixels = new ImageData(2 * side, height);
            for (let y = 0; y < height; y++) {
                const a = y * width * 4,
                    b = a + 9 * side * 4;
                pixels.data.set(map.data.subarray(a, a + side * 4), y * side * 8);
                pixels.data.set(map.data.subarray(b, b + side * 4), y * side * 8 + side * 4);
            }
            strip[name] = pixels;
        }
        PortraitArtwork.lightPortrait(strip, GIANT_NORMAL);
        const canvas = document.createElement('canvas');
        canvas.width = 2 * side;
        canvas.height = height;
        canvas.getContext('2d').putImageData(strip.albedo, 0, 0);
        return canvas.toDataURL();
    }
}

class ArtworkAtlas {
    #device;
    constructor(device) {
        this.#device = device;
    }
    static create(device, debug) {
        return new ArtworkAtlas(device).createArt(debug);
    }
    static loadSvg(device, w, h, markup) {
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

    async createSpriteSheet() {
        const device = this.#device;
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
        const region = await ArtworkAtlas.loadSvg(
            device,
            width,
            height,
            SvgMarkup.svg(width, height, `0 0 ${width} ${height}`, sheetDefs, content),
        );
        return { region, sprites };
    }

    async createUnitFrames() {
        const device = this.#device;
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
        const enemyLamp = PortraitArtwork.yellowLamp(part('bomber/lamp'));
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
                for (const [index, ms] of UnitPose.frameTimes(type, motion).entries()) {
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
                new UnitPose(ctx, type, image, (p) => {
                    tip = {
                        x: cell[0] * RIG_WORLD + (p.x - frame.x) / UNIT_DENSITY,
                        y: cell[1] * RIG_WORLD + (p.y - top) / UNIT_DENSITY,
                    };
                }).draw(motion, ms);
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
        PortraitArtwork.shiftHue(canvas, half, half, PortraitArtwork.teamBlue, ENEMY_RED);
        return new UnitLighting(device, UnitMaterials.bake(canvas, placed, half, part, scale), sprites, UNIT_DENSITY);
    }

    createGiantFrames(textures, debug) {
        const device = this.#device;
        const ids = Object.keys(GIANTS);
        const side = textures.albedo.width / 10;
        if (side * ids.length !== textures.albedo.height) throw Error('Invalid giant atlas');
        const frames = {};
        for (const [row, id] of ids.entries()) {
            for (let i = 0; i < 10; i++) {
                const part = giantPart(Number(id), i);
                frames[id + ':' + i] = {
                    left: -30,
                    top: part ? -30 : -49,
                    w: 60,
                    h: 60,
                    source: [i * side, row * side, side, side],
                };
            }
        }
        return {
            giantLighting: new UnitLighting(device, textures, frames, side / 60, {
                normalStrength: GIANT_NORMAL,
                width: 1656,
                tile: side,
            }),
            giantPreview: debug ? PortraitArtwork.giantPortraits(textures, side) : null,
        };
    }

    async createArt(debug) {
        // The small showcase boards now share the campaign material atlases.
        const [sheet, unitLighting, giants] = await Promise.all([
            this.createSpriteSheet(),
            this.createUnitFrames(),
            loadPbrMaps(giantMaps),
        ]);
        const facilityFaces = await this.createFacilityFaces();
        return { ...sheet, unitLighting, facilityFaces, ...this.createGiantFrames(giants.textures, debug) };
    }

    // The common facility authoring primitives are the single art source for menu and world.
    async createFacilityFaces() {
        const device = this.#device;
        const { FacilityModelCapture, FacilityFaceAtlas } = await import('./facility-face-probe.js');
        const models = {};
        const statesFor = (type) => {
            if (type === 'missileTurret') return ['idle', 'link', 'empty'];
            return CONFIG.buildings[type].patternOnly ? ['idle', 'link'] : ['idle'];
        };
        for (const type of Object.keys(CONFIG.buildings))
            for (const state of statesFor(type)) {
                const key = type + (state === 'idle' ? '' : ':' + state);
                models[key] = FacilityModelCapture.capture((capture) => {
                    const primitives = {
                        ...capture,
                        shadow3: (w, d, strength) => FacilityArtwork.shadow3(w, d, strength, capture),
                        dish: (x, y, z, scale) => FacilityArtwork.dish(x, y, z, scale, capture),
                    };
                    FacilityArtwork.facilityArt(type, state, primitives);
                });
            }
        return FacilityFaceAtlas.prepare(device, models, sheetDefs, ArtworkAtlas.loadSvg);
    }
}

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
export const ART_ATLAS = Object.freeze({ width: 1664, height: 2560, layers: 3 });
const YAW = (45 * Math.PI) / 180;
const PITCH = (45 * Math.PI) / 180;
export const YAW_COS = Math.cos(YAW);
export const YAW_SIN = Math.sin(YAW);
export const PITCH_SIN = Math.sin(PITCH);
export const PITCH_COS = Math.cos(PITCH);
const FLOOR_MATRIX = `matrix(${YAW_COS} ${-YAW_SIN * PITCH_SIN} ${YAW_SIN} ${YAW_COS * PITCH_SIN} 0 0)`;

export const project = BoardProjector.project;

const sheetDefs = [
    SvgMarkup.lg('base-dusk', ['#53485f', '#202837', '#131f2e']),
    SvgMarkup.lg('satin', ['#fffcf3', '#dfedee', '#a4b5ca', '#e7e6de'], 'x2="100%" y2="70%"'),
    SvgMarkup.lg('metal-wall', ['#66828d', '#333b55', '#232537']),
    SvgMarkup.lg('chrome', ['#627f90', '#b9e1eb', '#f5fcf8', '#7f8ca4', '#27354e'], 'x2="100%" y2="0"'),
    SvgMarkup.lg('glass-cyan', ['#e2ffff', '#6ff9ee', '#14babf', '#084e76'], 'x2="92%" y2="95%"'),
    SvgMarkup.lg('glass-pink', ['#fff1f0', '#ff9da0', '#ec537e', '#672b66'], 'x2="92%" y2="95%"'),
    SvgMarkup.lg('glass-amber', ['#ffffd0', '#ffd061', '#ff9b39', '#a64c24'], 'x2="92%" y2="95%"'),
    SvgMarkup.lg('coil-metal', ['#635286', '#e4d9fc', '#bfa0e7', '#7461aa'], 'x2="100%" y2="0"'),
    SvgMarkup.lg('cobalt', ['#1c4088', '#618ce8', '#315bbb', '#15326c', '#23305e'], 'x2="100%" y2="0"'),
    SvgMarkup.lg('turquoise', ['#217d83', '#80f2eb', '#21adbf', '#16516f', '#204265'], 'x2="100%" y2="0"'),
    SvgMarkup.lg('salmon', ['#b75052', '#ffb38e', '#ef5170', '#a02c61', '#682a5c'], 'x2="100%" y2="0"'),
    SvgMarkup.lg('brass', ['#fff4b1', '#ffdc64', '#d3903a', '#8a5031']),
    SvgMarkup.lg('part-top', ['#f1d085', '#c99855']),
    SvgMarkup.lg('window', ['#ff9c21', '#ffdf60', '#fffab4', '#fff8de']),
    SvgMarkup.lg('enamel', ['#fdfaff', '#fffaf0', '#edf0f5', '#bbc8de'], 'x2="75%" y2="100%"'),
    SvgMarkup.lg('solder', ['#fffff4', '#bbcddb', '#7486a2', '#253857'], 'x2="90%" y2="100%"'),
    SvgMarkup.lg('indigo-chip', ['#686b8d', '#444969', '#2b314c'], 'x2="58%" y2="100%"'),
    SvgMarkup.lg('banner', ['#55b8ff', '#2982ec', '#2954b8', '#1753be'], 'x2="80%" y2="100%"'),
    SvgMarkup.lg('copper', ['#873e27', '#ffd690', '#f3803e', '#763430', '#fac573'], 'x2="100%" y2="0"'),
    SvgMarkup.lg('contact', ['#404563', '#151f32', '#313d53']),
    SvgMarkup.rg('lamp-halo', '#ffb429', 0.82),
    SvgMarkup.rg('soft-occlusion', '#10142c', 0.7),
    SvgMarkup.rg('shadow', '#022328', 0.66),
    SvgMarkup.rg('amber-glow', '#ffd673', 0.75),
    SvgMarkup.rg('mint-glow', '#7ffff2', 0.65),
    SvgMarkup.rg('red-glow', '#ff6689', 0.69),
].join('');

export const BASE_UNIT_ART_SCALE = 0.76;

// 특수 공격의 예고·발사 효과 색과 높이. 병사 크기(scale)가 없으면 기본 크기로 그린다.
export const SPECIAL_ART = {
    missile: { accent: '#ff8a32', hot: '#fff6b0', glow: 'glow' },
    incomingBlast: { accent: '#fa444c', hot: '#ffe9ca', glow: 'dangerGlow' },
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
        scale:
            (BASE_UNIT_ART_SCALE * PortraitArtwork.standingHeight(UNIT_RIGS.melee)) /
            PortraitArtwork.standingHeight(UNIT_RIGS.electric),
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

export const FACILITY_HEIGHTS = {
    ...Object.fromEntries(Object.keys(machineIcons).map((type) => [type, 9])),
    core: 64,
    socket: 9,
    generator: 28,
    radar: 16,
    engine: 17,
    magnet: 16,
    ...Object.fromEntries(Object.entries(SQUAD_BUILDINGS).map(([id, spec]) => [id, squadRoofHeight(spec.patternOnly)])),
    orbit: 18,
};

export const TURRET_ART = {
    socket: { muzzleHeight: 23, accent: '#84fff0', hot: '#eafffc' },
    missileTurret: { muzzleHeight: 32, accent: '#ff7b74', hot: '#fff4bf' },
    capacitorTurret: { muzzleHeight: 33, accent: '#ffc35e', hot: '#fff4c0' },
    coilTurret: { muzzleHeight: 49, accent: '#c7a0ff', hot: '#f8e5ff' },
};
const SVG_PRIMITIVES = {
    box3: FacilityArtwork.box3,
    topSurface: FacilityArtwork.topSurface,
    wallSurface: FacilityArtwork.wallSurface,
    line3: FacilityArtwork.line3,
    atWorld: FacilityArtwork.atWorld,
    shadow3: FacilityArtwork.shadow3,
    dish: FacilityArtwork.dish,
    group: (_x, _y, draw) => draw(),
};

// Satellite cells use a shared recessed brass contact.

// Each attachment is shared by the facility face atlas, menu and placement hints.
// The short chassis turns with the board. The polished silhouette stays readable
// from any heading, just like the core's dish or the squad insignia.
const socketAttachments = {
    orbit: () =>
        SvgMarkup.oval(0, 0, 8, 3, SvgMarkup.fill('chrome')) +
        '<g transform="translate(0 -10) rotate(-28)">' +
        SvgMarkup.oval(0, 0, 15, 8, 'none', 'stroke="#263957" stroke-width="6"') +
        SvgMarkup.oval(0, 0, 15, 8, 'none', 'stroke="#47d2fc" stroke-width="3"') +
        SvgMarkup.oval(0, 0, 6, 6, SvgMarkup.fill('cobalt'), 'stroke="#213b5a" stroke-width="1"') +
        SvgMarkup.oval(-1, -1, 3.5, 3.5, SvgMarkup.fill('glass-cyan')) +
        SvgMarkup.range(2, (i) =>
            SvgMarkup.oval(i ? 15 : -15, 0, 5, 5, SvgMarkup.fill('glass-amber'), 'stroke="#462f44" stroke-width="1.2"'),
        ) +
        '</g>',
    radar: () =>
        SvgMarkup.box(-4, -11, 8, 13, 2, SvgMarkup.fill('chrome')) +
        SvgMarkup.oval(0, 1, 8, 3, '#38576b') +
        SvgMarkup.oval(0, -1, 7, 2.4, SvgMarkup.fill('brass')) +
        '<g transform="translate(0 -16) rotate(32)">' +
        SvgMarkup.path('M-16 0Q-10 14 0 14T16 0Z', SvgMarkup.fill('satin'), 'stroke="#25435e" stroke-width="1.2"') +
        SvgMarkup.oval(0, 0, 16, 6.5, '#edfffb') +
        SvgMarkup.oval(0, 0, 14.5, 5.1, SvgMarkup.fill('turquoise')) +
        SvgMarkup.oval(0, 0, 11, 3.4, 'none', 'stroke="#70fff1" stroke-width="1"') +
        SvgMarkup.line('M-10 1L0 -10L10 1M0 -10V1', '#ccfff6', 1.4) +
        SvgMarkup.oval(0, -10, 5, 5, SvgMarkup.fill('mint-glow')) +
        SvgMarkup.oval(0, -10, 2.4, 2.4, '#ffdb6c', 'stroke="#5a4b47" stroke-width=".7"') +
        '</g>',
    engine: () =>
        '<g transform="translate(0 -11) rotate(-32)">' +
        SvgMarkup.box(-9, -10, 19, 20, 4, SvgMarkup.fill('cobalt'), 'stroke="#193353" stroke-width="2"') +
        SvgMarkup.range(2, (i) => {
            const y = i ? 6.6 : -6.6;
            return (
                SvgMarkup.box(-8, y - 6, 20, 12, 6, SvgMarkup.fill('satin'), 'stroke="#263954" stroke-width="1"') +
                SvgMarkup.box(-4, y - 5, 10, 10, 2.5, SvgMarkup.fill('cobalt')) +
                SvgMarkup.box(4, y - 5, 3, 10, 1, SvgMarkup.fill('brass')) +
                SvgMarkup.line(`M-2 ${y - 3}l3 3-3 3`, '#bfffff', 1.6) +
                SvgMarkup.oval(-9, y, 5.5, 6.2, SvgMarkup.fill('chrome'), 'stroke="#182c4f" stroke-width="1.5"') +
                SvgMarkup.oval(-9, y, 4, 4.8, '#133b75') +
                SvgMarkup.oval(-9, y, 3.2, 3.7, SvgMarkup.fill('glass-cyan')) +
                SvgMarkup.oval(-10, y - 0.4, 1.8, 2.5, '#edffff')
            );
        }) +
        '</g>',
    magnet: () =>
        '<g transform="translate(0 -13) rotate(-18)">' +
        SvgMarkup.line('M-10 -9V2A10 10 0 0 0 10 2V-9', '#472640', 11) +
        SvgMarkup.line('M-10 -11V1A10 10 0 0 0 10 1V-11', SvgMarkup.fill('salmon'), 8) +
        SvgMarkup.line('M-12 -5V1Q-12 8 -6 11', '#ffc7a8', 1.6) +
        SvgMarkup.range(2, (i) => {
            const x = i ? 10 : -10;
            return (
                SvgMarkup.box(x - 5, -16, 10, 9, 1.5, SvgMarkup.fill('satin'), 'stroke="#44294c" stroke-width="1.4"') +
                SvgMarkup.box(x - 5, -8, 10, 2.5, 0.8, SvgMarkup.fill('brass')) +
                SvgMarkup.line(`M${x - 2.4} -12h4.8` + (i ? '' : 'm-2.4 -2.4v4.8'), '#323d59', 1.5)
            );
        }) +
        '</g>',
};

// World facilities already use the projected face atlas. Only the menu needs flat images.
export const FACILITY_BOUNDS = Object.fromEntries(
    Object.keys(CONFIG.buildings).map((type) => [type, FacilityArtwork.facilityBounds(type)]),
);

const partsMark = `<circle r="11" fill="#fff6cf" stroke="#583f26" stroke-width="2"/>
    <path d="M-6-4 0-7 6-4v8L0 7-6 4Z" fill="#e8a438" stroke="#a06b28" stroke-width="1.2"/>
    <path d="m-6-4 6 3 6-3M0-1v8M-3-5.5l6 3" fill="none" stroke="#fff6d5" stroke-width="1.6"/>`;
const energyMark = `<circle r="11" fill="#155657" stroke="#d3fff0" stroke-width="1.7"/>
    <path d="M1-8-6 2h5l-1 6L7-3H2l2-5Z" fill="#a8ffe7"/>`;

// High-contrast silhouettes, baked into the same startup atlas as the unit effects.
const roleMarks = {
    shield: ['#94ffce', 'M0-8 7-5V0Q6 5 0 8Q-6 5-7 0V-5Z'],
    artillery: ['#ffce8e', 'M-8 5Q0-17 8 5H4Q0-9-4 5ZM-8 6H8V8H-8Z'],
    piercer: ['#afceff', 'M8-8 3 5 1 2-5 8-8 5-2-1-5-3Z'],
    charger: ['#ffb490', 'M-8-7-1 0-8 7H-3L4 0-3-7ZM1-7 8 0 1 7V2L3 0 1-2Z'],
    electric: ['#e5c0ff', 'M-2-8H6L2-2H7L-5 9-2 2H-7Z'],
    repair: ['#a9ffc3', 'M-3-8H3V-3H8V3H3V8H-3V3H-8V-3H-3Z'],
    bomber: ['#ffe27a', 'M0-9 3-3 9-4 5 1 8 7 1 5-3 9-4 3-9 1-4-3Z'],
};
const squadMarks = {
    ...roleMarks,
    melee: ['#a7d8ff', 'M7-8 8-3-1 5-4 2ZM-8 1-6-1 1 6-1 8ZM-5 3-3 5-6 8-8 6Z'],
    ranged: ['#e3c3ff', 'M0-9 8-1 6 1 0-5-6 1-8-1ZM0-2 8 6 6 8 0 2-6 8-8 6Z'],
};
export const ROLE_MARKS = Object.fromEntries(Object.keys(roleMarks).map((type) => [type, 'role:' + type]));
const combatGlyphSprites = Object.fromEntries(
    Object.entries(COMBAT_GLYPHS).flatMap(([kind, color]) =>
        [...'0123456789+'].map((glyph) => [
            `combat:${kind}:${glyph}`,
            [
                -9,
                -12,
                18,
                24,
                `<text x="0" y="6" text-anchor="middle" font-family="DejaVu Sans, Arial, sans-serif" font-size="17" font-weight="900" paint-order="stroke" stroke="#152628" stroke-width="2.8" stroke-linejoin="round" fill="${color}">${glyph}</text>`,
            ],
        ]),
    ),
);
// A 2-cell checker and 3-cell contact pattern coincide every six cells.
// Bake both pixel densities into the existing atlas to avoid subpixel noise
// on the small, zoomed-out decks. The construction overlay remains live.
export const DECK_REPEAT = 6;

const SPRITES = {
    deckSmall: BoardSpriteArtwork.deckPattern(8),
    deckLarge: BoardSpriteArtwork.deckPattern(34),
    orbitIdle: BoardSpriteArtwork.orbitFace(CONFIG.buildings.orbit.color, '#325581'),
    orbitActive: BoardSpriteArtwork.orbitFace(CONFIG.buildings.orbit.color, '#fffcea'),
    rivalOrbitIdle: BoardSpriteArtwork.orbitFace('#ff677b', '#325581'),
    rivalOrbitActive: BoardSpriteArtwork.orbitFace('#ff677b', '#fffcea'),
    // Surface mounts use their own world height with the full board projection.
    'surface:fixedChip': [-61, -65, 132, 112, BoardSpriteArtwork.fixedChip(true)],
    'surface:resistor': [-60, -48, 120, 86, BoardSpriteArtwork.resistor(true)],
    'surface:spool': [-37, -42, 74, 68, BoardSpriteArtwork.spool(true)],
    'surface:capBlue': [-29, -59, 63, 84, BoardSpriteArtwork.capacitor('cobalt', true)],
    'surface:capTeal': [-29, -59, 63, 84, BoardSpriteArtwork.capacitor('turquoise', true)],
    'surface:capPink': [-29, -59, 63, 84, BoardSpriteArtwork.capacitor('salmon', true)],
    'surface:ledGreen': [-31, -47, 69, 70, BoardSpriteArtwork.led('glass-cyan', 'mint-glow', true)],
    'surface:ledPink': [-31, -47, 69, 70, BoardSpriteArtwork.led('glass-pink', 'red-glow', true)],
    'surface:ledAmber': [-31, -47, 69, 70, BoardSpriteArtwork.led('glass-amber', 'amber-glow', true)],
    comet: [-11, -16, 22, 30, FacilityArtwork.cometArt()],
    ...combatGlyphSprites,
    partsMark: [-14, -14, 28, 28, partsMark],
    energyMark: [-14, -14, 28, 28, energyMark],
    shadow: [-34, -12, 68, 24, SvgMarkup.oval(0, 0, 34, 12, SvgMarkup.fill('shadow'))],
    glow: [-24, -24, 48, 48, SvgMarkup.oval(0, 0, 24, 24, SvgMarkup.fill('amber-glow'))],
    mintGlow: [-24, -24, 48, 48, SvgMarkup.oval(0, 0, 24, 24, SvgMarkup.fill('mint-glow'))],
    dangerGlow: [-24, -24, 48, 48, SvgMarkup.oval(0, 0, 24, 24, SvgMarkup.fill('red-glow'))],
    capBlue: [-29, -59, 58, 80, BoardSpriteArtwork.capacitor('cobalt')],
    capTeal: [-29, -59, 58, 80, BoardSpriteArtwork.capacitor('turquoise')],
    capPink: [-29, -59, 58, 80, BoardSpriteArtwork.capacitor('salmon')],
    ledGreen: [-31, -47, 62, 70, BoardSpriteArtwork.led('glass-cyan', 'mint-glow')],
    ledPink: [-31, -47, 62, 70, BoardSpriteArtwork.led('glass-pink', 'red-glow')],
    ledAmber: [-31, -47, 62, 70, BoardSpriteArtwork.led('glass-amber', 'amber-glow')],
    resistor: [-60, -48, 120, 86, BoardSpriteArtwork.resistor()],
    fixedChip: [-61, -65, 132, 112, BoardSpriteArtwork.fixedChip()],
    crate: [-27, -45, 58, 70, BoardSpriteArtwork.crate()],
    heavyCrate: [-27, -45, 58, 70, BoardSpriteArtwork.crate(true)],
    spool: [-37, -42, 74, 68, BoardSpriteArtwork.spool()],
    routeMove: [-4, -4, 8, 8, SvgMarkup.oval(0, 0, 2.7, 2.7, '#99fbec', 'stroke="#123747" stroke-width="1.1"')],
    routeAdvance: [-4, -4, 8, 8, SvgMarkup.oval(0, 0, 2.7, 2.7, '#ffda8b', 'stroke="#123747" stroke-width="1.1"')],
    laneTrace: [
        -26,
        -6,
        52,
        12,
        SvgMarkup.line('M-24 0H24', '#d5a350', 2.5) +
            SvgMarkup.oval(0, 0, 4, 4, '#74552f', 'stroke="#ffd483" stroke-width="2"') +
            SvgMarkup.oval(0, 0, 2, 2, '#fff3a2'),
    ],
    laneBoost: [
        -22,
        -11,
        44,
        22,
        SvgMarkup.line('M8-7 17 0 8 7M-8-7-17 0-8 7', '#554228', 7) +
            SvgMarkup.line('M8-7 17 0 8 7M-8-7-17 0-8 7', '#ffe795', 4),
    ],
    ...Object.fromEntries(
        Object.entries(roleMarks).map(([type, [color, shape]]) => [
            ROLE_MARKS[type],
            [
                -14,
                -14,
                28,
                30,
                SvgMarkup.path(
                    'M0 15-5 10H-10Q-12 10-12 8V-9Q-12-12-9-12H9Q12-12 12-9V8Q12 10 10 10H5Z',
                    '#132a44',
                    `stroke="${color}" stroke-width="1.6"`,
                ) + SvgMarkup.path(shape, color),
            ],
        ]),
    ),
    ...Object.entries(machineIcons).reduce((sprites, [type, icon]) => {
        sprites['machine:' + type] = [
            -24,
            -21,
            48,
            42,
            '<g transform="translate(-24 -21)" fill="none" stroke-linecap="round" stroke-linejoin="round">' +
                icon +
                '</g>',
        ];
        return sprites;
    }, {}),
};

// 아군 병종은 파츠를 매 프레임 조립하지 않는다. 시작할 때 동작 장면을 한 장에 구워
// 게임에서는 조명 처리를 마친 방향별 동작을 공유하고 병사마다 한 조각을 그린다.
// 확대 선명도와 양쪽 방향의 출력이 기존 세 레이어에 들어가는 한도를 함께 고려한 배율이다.
const UNIT_DENSITY = 1.55;

const ENEMY_RED = 356;

export const menuPictures = PortraitArtwork.menuPictures;

// The game and debug portraits read the same lossless geometry maps.
// ORMH alpha is height, so it must not pass through a premultiplied canvas.
const giantMaps = {
    albedo: new URL('../assets/giants-albedo.png', import.meta.url).href,
    normal: new URL('../assets/giants-normal.png', import.meta.url).href,
    ormh: new URL('../assets/giants-ormh.png', import.meta.url).href,
    emissive: new URL('../assets/giants-emissive.png', import.meta.url).href,
};
const GIANT_NORMAL = 0.82;

export const createArt = ArtworkAtlas.create;
