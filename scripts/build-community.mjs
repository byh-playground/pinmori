// 옆 폴더의 bloom-community에서 npm ci 후 이 게임 루트에서 node scripts/build-community.mjs 실행.
import { createHallArt } from '../../bloom-community/tools/hall-art.mjs';
const { solid, trim, tile, bake, mesh, stand, publish } = createHallArt();
const navy = 0x172338,
    ink = 0x152035,
    steel = 0x485171,
    ice = 0xb3ebff,
    mint = 0x60ffce,
    amber = 0xffab44,
    blue = 0x2760d8,
    white = 0xfffbea;
solid('ice', ice);
solid('steel', steel);
solid('navy', navy);
solid('leaf', 0x9fcf35);
solid('mint', mint);
trim('case', 0x6d7794, 0x34445f, 0x34445f, 0x242945, ink, ink);
trim('lip', 0xffeba5, amber, 0xbc6033, 0x752e33);
trim('silver', white, 0xc2cbdd, 0x94a0be, 0x9aa2c7, steel);
tile('windows', 48, 29, (x, y) => {
    if (x < 3 || x > 44 || y < 4 || y >= 26) return navy;
    if (y >= 16) return y === 17 ? steel : 0x2b3858;
    if ((x + 1) % 11 < 2) return navy;
    if (y < 6) return amber;
    return y % 5 < 2 ? 0xffd36c : white;
});
tile('chip', 36, 36, (x, y) => {
    const a = Math.abs(x - 17.5),
        b = Math.abs(y - 17.5),
        edge = Math.max(a, b);
    if (edge >= 16) return 0xb4c1e9;
    if (a < 7 && b < 7) return b > 5 || a > 5 ? white : edge < 3 ? mint : navy;
    if (edge < 10 && ((a < 6 && b % 4 < 2) || (b < 6 && a % 4 < 2))) return white;
    return edge > 14 ? 0x1d53b1 : blue;
});
tile('panel', 45, 31, (x, y) => {
    const u = x % 15,
        v = y % 10;
    return u < 1 || v < 1 ? ice : u === 1 || v === 1 ? 0x96b6e2 : u + v > 17 ? 0x3f68d9 : blue;
});
tile('door', 42, 37, (x, y) => {
    const a = Math.abs(20.5 - x);
    if (y < 4 || a >= 17) return (a + y) % 7 < 4 ? mint : ice;
    if (a >= 14 || y < 8) return 0x17648b;
    if (y > 31) return y === 34 ? amber : 0xc1764a;
    if (a < 7 && (Math.abs(y - 12 - a) < 1.6 || Math.abs(y - 18 - a) < 1.6)) return mint;
    return y < 23 ? ink : y < 28 ? 0x195165 : 0x288587;
});
tile('antenna', 35, 29, (x, y) => {
    const dx = x - 17,
        dy = y - 12;
    const a = 0.86 * dx + 0.5 * dy,
        b = 0.86 * dy - 0.5 * dx;
    const r = Math.hypot(a / 16, b / 9);
    if (Math.abs(a) < 1.5 && b < 0) return ink;
    if (r > 1 && Math.hypot(a / 14, (b - 6) / 8) > 1) return null;
    if (r > 1) return r < 1.16 ? navy : 0x8592af;
    if (r > 0.84) return white;
    return r > 0.69 ? 0x7083a9 : b < 0 ? 0xb5c1dd : 0xe1ebfe;
});
tile('diode', 17, 22, (x, y) => {
    const r = Math.hypot(x - 8, Math.min(y - 9, 0));
    if (y > 17) return y === 18 ? white : steel;
    if (r > 8) return null;
    return r > 6 ? 0x04bea5 : (x >= 3 && x < 6 && y < 10) || y === 17 ? white : mint;
});
tile('bot', 22, 27, (x, y) => {
    const d = Math.abs(x - 10.5);
    if (d > 9) return null;
    if (y < 3) return d < 1 ? mint : null;
    if (y <= 17)
        return y === 3 || y === 17 || d > 8
            ? navy
            : y === 4
              ? ice
              : y >= 9 && y <= 13 && d >= 3 && d < 5
                ? ink
                : y === 16
                  ? 0x839bc9
                  : white;
    if (d > 7 || y > 25) return null;
    if (y > 22) return d < 2 ? null : navy;
    return d < 2 ? amber : blue;
});
bake();
function pod(m, x, y, z) {
    m.box(x - 12, y - 12, z, 24, 24, 25, 'windows', 'steel');
    m.box(x - 14, y - 14, z + 23, 28, 28, 5, 'silver', 'panel');
    m.box(x - 10, y - 13, z + 18, 20, 3, 2, 'lip');
}
function tree(m, x, y, z) {
    m.box(x - 2, y - 2, z, 4, 4, 19, 'case');
    m.box(x - 6, y - 6, z + 12, 12, 12, 12, 'leaf');
    m.box(x - 4, y - 4, z + 24, 7, 7, 4, 'leaf');
}
function contacts(m, x, y, z, count) {
    for (let i = 0; i < count; i++) {
        const a = x + i * 15;
        m.box(a, y, z, 8, 9, 6, 'silver');
        m.box(a, y + 5, z - 10, 8, 4, 12, 'silver');
        m.box(a, y + 6, z - 11, 8, 9, 3, 'lip', 'silver');
    }
}
const base = mesh();
base.box(6, 4, 4, 140, 47, 18, 'case', 'navy');
base.box(4, 2, 22, 144, 51, 3, 'lip', 'steel');
for (const x of [10, 104]) contacts(base, x, 49, 11, 3);
for (const x of [21, 131]) {
    pod(base, x, 31, 25);
    tree(base, x, 11, 25);
    base.front(x - 9, 52, 25, 18, 22, 'bot');
}
base.box(53, 7, 24, 46, 40, 33, 'windows', 'case');
base.box(50, 5, 56, 52, 44, 8, 'silver', 'panel');
base.front(60, 48, 26, 32, 32, 'chip', 0.19);
base.box(55, 48, 0, 42, 8, 41, 'case');
base.front(55, 57, 0, 42, 37, 'door', 0.2);
base.box(57, 56, 0, 38, 7, 3, 'lip');
for (const x of [42, 110]) base.front(x - 9, 52, 24, 18, 27, 'diode', 0.28);
base.box(72, 24, 62, 8, 8, 22, 'case');
base.front(52, 31, 74, 48, 39, 'antenna', 0.13);
base.front(82, 36, 97, 10, 12, 'diode', 0.48);
for (const [i, x] of [226, 734].entries()) {
    for (const y of [164, 288, 412]) {
        stand(x, y, 83, 117, 66, (m) => {
            m.box(x - 42, y - 53, 0, 84, 102, 14, 'case', 'steel');
            m.box(x - 44, y - 55, 14, 88, 106, 3, 'lip', 'navy');
            contacts(m, x - 35, y + 46, 9, 5);
            for (const k of [-1, 1]) pod(m, x - 14 * k, y + 23 * k, 17);
            tree(m, x + 23, y + 34, 17);
            m.front(x - 40, y + 23, 17, 22, 27, 'bot', 0.12);
            m.front(x + 7, y - 21, 17, 19, 29, 'diode', 0.34);
            m.front(x - 26, y + 5, 44, 29, 22, 'panel', 0.22);
        });
    }
    stand(x, 107, 43, 36, 78, (m) => {
        pod(m, x, 107, 0);
        m.box(x - 4, 104, 27, 8, 8, 26, 'silver');
        m.front(x - 25, 111, 42, 50, 42, 'antenna', 0.2);
        m.front(x + (i ? -27 : 16), 117, 61, 11, 16, 'diode', 0.45);
    });
}
stand(480, 80, 410, 66, 72, (m) => {
    m.box(277, 48, 0, 406, 58, 37, 'case', 'steel');
    m.box(276, 56, 36, 408, 52, 4, 'lip', 'navy');
    for (const x of [296, 526]) {
        contacts(m, x, 102, 14, 10);
        for (let i = 0; i < 5; i++) m.front(x + i * 30, 105, 21, 24, 10, 'windows');
        for (let i = 0; i < 4; i++) {
            const z = x + i * 39;
            if (i % 2) pod(m, z, 81, 40);
            else tree(m, z, 81, 40);
            m.front(z - 9, 107, 40, 20, 25, 'bot', 0.16);
        }
    }
    m.front(452, 108, 6, 56, 56, 'chip', 0.26);
    for (const x of [432, 511]) m.front(x, 109, 16, 17, 26, 'diode', 0.38);
});
function drawGround(x, y, n) {
    const a = Math.abs(x),
        b = Math.abs(y),
        edge = Math.max(a - 99, b - 84);
    if (edge > 28) return 0x112f38;
    let c = [0x157368, 0x126b63, 0x147368, 0x186c67][Math.floor((x + 240) / 35 + y / 30 + 16) % 4];
    if (n < 5) c = 0x1e8069;
    if (edge >= 2) return edge < 4 ? ink : edge < 6 ? amber : edge === 7 ? mint : 0x196258;
    if (edge >= 0) return 0x90cf84;
    if (a < 27 && b < 27) {
        if (a === 24 || b === 24) return mint;
        if (a < 18 && b < 18) return 0x176560;
    }
    for (let i = 0; i < 4; i++) {
        const u = a - (28 + i * 8),
            v = b - (16 + i * 7);
        if (
            (u >= 0 && u < 2 && v >= 0 && v < 29) ||
            (v - u >= 27 && v - u < 29 && u >= 0 && u < 24) ||
            (v >= 51 && v < 53 && u >= 24)
        )
            return i % 2 ? 0xdfb449 : 0x80d9ad;
        const via = Math.hypot(u, v);
        if (via < 4) return via < 2 ? 0x1d5559 : 0xf2be50;
    }
    if (a > 74 && b < 54) {
        const h = b % 15,
            k = a - 74;
        if (h < 7) return k > 12 ? 0xc38c53 : 0x357869;
        if (k === 6 && h > 11) return 0x6ada9a;
    }
    if (b > 48 && a < 24 && y > 0) return a < 21 ? 0x2f495b : amber;
    return c;
}
const pads = [
    ['showcase', 402, 178, '#e2a7ff', 6],
    ['new', 376, 280, '#73ffbb', 5],
    ['continue', 584, 280, '#91e4ff', 0],
    ['expedition', 558, 178, '#ffca56', 4],
    ['ready', 480, 267, '#72ffc0'],
    ['exit', 480, 430, '#ffdb94', 3],
];
await publish({ width: 152, depth: 64, building: base, drawGround, pads });
