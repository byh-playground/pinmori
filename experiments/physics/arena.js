import { GameRenderer } from '@game/renderer';
import { createGame } from '@game/sim';
import { project } from '@game/art';
import { GearDrawFrame } from '../../src/machine-gear.js';
import { TOOLS } from './physics.js';
import { LabGeometry } from './physics-geometry.js';
import { GUNNERS } from './specials.js';
import { FIST_SIZE } from './fist.js';
import { VillageFrame } from '@game/village-footprint';

const C = Math.SQRT1_2;
export class Arena extends GameRenderer {
    constructor(canvas) {
        super(canvas);
        const template = createGame({ mode: 'showcase', armySize: 20 });
        this.setWorld(template);
        this.campaignBoard = 0;
        this.tiles = template.buildings;
        this.effects = [];
        this.shake = 0;
        this.traces = [];
        this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    }
    resetPresentation() {
        this.traces.length = this.effects.length = 0;
        this.shake = 0;
        this.snap = true;
    }
    presentEvent(event, time) {
        if (['jump', 'boost', 'arm'].includes(event.kind)) return;
        if (!this.reduced) this.shake = Math.max(this.shake, event.power * 6);
        this.effects.push({ ...event, time });
    }
    trimEffects() {
        if (this.effects.length > 64) this.effects.splice(0, this.effects.length - 64);
    }
    displayFrame(state) {
        this.displaySource = this.displayState = state;
        return state;
    }
    villageLift(s) {
        return s.base.z || 0;
    }
    getDeckHeight(s) {
        return super.getDeckHeight(s) + this.villageLift(s);
    }
    updateCamera(s, { frameTimeMs }) {
        const { width: w, height: h } = this.viewport;
        const zoom = Math.min(1.45, w / 1330, h / 660);
        const mobile = w < 750;
        this.camera.zoom = mobile ? Math.max(zoom, Math.min(0.7, w / 720)) : zoom;
        const b = s.base;
        if (this.duel) {
            const enemy = this.duel.rival;
            const delta = project(enemy.x - b.x, enemy.y - b.y);
            this.camera.zoom = Math.min(
                (w - 18) / (Math.abs(delta.x) + 470),
                Math.max(130, h - (mobile ? 310 : 220)) / (Math.abs(delta.y) + 375),
                mobile ? 0.68 : 1.35,
            );
            this.focus((b.x + enemy.x) / 2 + 32, (b.y + enemy.y) / 2 - 32, true);
            this.snap = false;
            return;
        }
        const lead = mobile ? 75 : 45;
        // Keep the whole deck in the playable space even in the two far corners.
        const margin = Math.max(0, Math.min(w / 2 - 48, h / 2 - 110) / this.camera.zoom - 130);
        const pull = Math.min(mobile ? 0.12 : 0.5, margin / Math.max(1, Math.hypot(b.x - 900, b.y - 750)));
        const x = b.x + pull * (900 - b.x) + lead + this.shake * Math.sin(s.elapsedMs * 0.068);
        const y = b.y + pull * (750 - b.y) - lead + this.shake * Math.cos(s.elapsedMs * 0.071);
        this.shake *= Math.exp(-frameTimeMs * 0.017);
        this.focus(x, y, this.snap);
        this.snap = false;
        super.updateCamera(s, { follow: false, frameTimeMs });
    }
    paint(sample, dt, target) {
        const { player, parts, time, bodies } = sample;
        this.parts = parts;
        this.duel = sample.duel;
        this.target = target;
        const now = time * 1000;
        this.crew = [];
        for (const owner of [player, this.duel?.rival]) {
            if (owner?.tool.kind !== 'wire' || !owner.hp) continue;
            const wire = owner.tool;
            for (const side of GUNNERS) {
                const at = VillageFrame.toWorld(owner, 45, side * 47);
                const age = wire.shooter === side ? time - wire.shotAt : Infinity;
                const dir = wire.anchor ? Math.atan2(wire.anchor.y - at.y, wire.anchor.x - at.x) : owner.heading;
                const unit = {
                    id: 'crew:' + owner.id + ':' + side,
                    type: 'ranged',
                    dir,
                    level: 1,
                    side: owner === player ? 0 : 1,
                    attackMs: Math.max(0, 145 - age * 1000),
                };
                const pose = this.prepareUnit(unit, project(at.x, at.y, owner.z + 37), now);
                this.crew.push({ owner: owner.id, pose, age });
            }
        }
        const village = (actor, red) => ({
            base: {
                ...actor,
                cols: red && !this.duel ? 10 : 6,
                rows: red && !this.duel ? 6 : 4,
                stage: red && !this.duel ? 2 : 0,
                compactGrid: true,
                moving: LabGeometry.speed(actor) > 20,
            },
            buildings: red && !this.duel ? this.tiles : this.tiles.slice(0, 2),
            elapsedMs: now,
            effects: [],
            id: actor.id,
            factionId: red ? 1 : 0,
        });
        const state = {
            ...village(player, false),
            status: 'playing',
            mode: 'showcase',
            localVillageId: 0,
            unlockedBoard: 0,
            units: [],
            villages: [],
            nodes: [],
            projectiles: [],
            order: { type: 'follow' },
        };
        for (const b of bodies) {
            if (b.kind === 'unit')
                state.units.push({
                    ...b,
                    side: 1,
                    level: 1,
                    radius: b.r,
                    dir: LabGeometry.speed(b) > 25 ? Math.atan2(b.vy, b.vx) : (-3 * Math.PI) / 4,
                    action: LabGeometry.speed(b) > 15 ? 'walk' : 'idle',
                    hitMs: b.hitMs || 0,
                    attackMs: 0,
                });
            else if (b.kind === 'heavy' || b.kind === 'rival') state.villages.push(village(b, true));
            else state.nodes.push({ ...b, parts: 1, force: 1 });
        }
        if (
            LabGeometry.speed(player) > 220 &&
            !player.z &&
            (!this.traces.length || time - this.traces.at(-1).time > 0.04)
        )
            this.traces.push({ ...player, time });
        this.traces = this.traces.filter((t) => time - t.time < 0.5);
        this.effects = this.effects.filter((f) => time - f.time < 0.55);
        super.draw(state, { frameTimeMs: dt, frameNowMs: performance.now(), reducedMotion: this.reduced });
    }
    drawShowcaseFloor(s) {
        super.drawShowcaseFloor(s);
        const u = project(900, 750);
        if (!this.duel)
            for (const sign of [-1, 1]) {
                const y = u.y + sign * 215;
                this.line(u.x - 665, y, u.x + 665, y, '#a7dcb558', 2);
                for (let x = -650; x <= 650; x += 25)
                    this.line(u.x + x, y, u.x + x, y - sign * (x % 100 === 0 ? 16 : 6), '#f5e19588', 2);
            }
        for (const t of this.traces) {
            const p = project(t.x, t.y);
            this.ctx.globalAlpha = Math.max(0, 0.5 - (s.elapsedMs / 1000 - t.time));
            for (const side of [-1, 1]) {
                const dir = t.heading - Math.PI / 4;
                const x = p.x + side * 56 * Math.sin(dir),
                    y = p.y - side * 56 * C * Math.cos(dir);
                this.line(x, y, x + Math.cos(dir) * 18, y + Math.sin(dir) * 13, t.boosting ? '#9ffdfa' : '#082d36', 5);
            }
        }
        this.ctx.globalAlpha = 1;
        if (this.duel) {
            const { rival, aim } = this.duel;
            this.ring(s.base.x, s.base.y, 136, '#64ffdd', 3, true);
            if (aim) {
                const start = project(rival.x, rival.y);
                const tool = TOOLS[rival.tool.kind];
                const reach = tool ? tool.x + (tool.r ?? tool.w) : 490;
                const head = project(rival.x + aim.x * reach, rival.y + aim.y * reach);
                this.line(start.x, start.y, head.x, head.y, '#ff6442a0', 14);
                this.ring(
                    rival.x + aim.x * (tool?.x ?? reach),
                    rival.y + aim.y * (tool?.x ?? reach),
                    tool?.r ?? tool?.h ?? 94,
                    '#ff7052',
                    5,
                    true,
                );
            }
        }
        const p = s.base;
        const t = p.tool;
        const spec = TOOLS[t.kind];
        for (const actor of [p, this.duel?.rival]) {
            const arm = actor?.tool;
            if (arm?.kind === 'arm' && arm.aim && arm.started != null && !arm.struck) {
                this.ring(arm.aim.x, arm.aim.y, FIST_SIZE, actor === p ? '#9affdf' : '#ff866a', 3, true);
            }
        }
        if (spec && !t.cooldown && !p.z) {
            const c = Math.cos(p.heading),
                sin = Math.sin(p.heading);
            const guide = (x, y) => project(p.x + x * c - y * sin, p.y + x * sin + y * c);
            const tint = t.ready ? '#82ffdd' : '#cfebd780';
            if (spec.r) {
                this.ring(p.x + spec.x * c, p.y + spec.x * sin, spec.r, tint, 2, true);
            } else {
                for (const side of [-1, 1]) {
                    const x = spec.x + spec.w,
                        y = side * spec.h;
                    this.drawProjectedLine([guide(x - 25, y), guide(x, y), guide(x, y - side * 24)], tint, 3);
                }
            }
            if (t.ready)
                for (const obj of [...s.units, ...s.nodes, ...s.villages.map((v) => v.base)]) {
                    if (t.targets.includes(obj.id)) this.ring(obj.x, obj.y, obj.w ? 48 : 30, '#fff393', 3);
                }
        }
        // Keep a visible ground reference as tossed targets cross other rows.
        for (const body of [...s.units, ...s.nodes]) {
            if (body.z < 12) continue;
            const ground = project(body.x, body.y);
            this.ctx.globalAlpha = 0.62;
            this.ring(body.x, body.y, body.radius ?? body.r, '#8affec', 2);
            this.line(ground.x, ground.y, ground.x, ground.y - body.z * C, '#9cfff399', 1.6);
            this.ctx.globalAlpha = 1;
        }
        if (this.target) this.marker(this.target.x, this.target.y, 'move', s.elapsedMs, true);
    }
    prepareUnit(unit, point, now) {
        const pose = super.prepareUnit(unit, point, now);
        if (unit.flipStart != null && !this.reduced)
            pose.tilt += (Math.PI * 2 * (now / 1000 - unit.flipStart)) / unit.flight;
        return pose;
    }
    orderAroundVillages(list, state) {
        // Decorative chips must not obscure a contact or look like targets.
        const lane = project(900, 750);
        for (let i = list.length - 1; i >= 0; i--) {
            const { kind, p, item } = list[i];
            if (
                kind === 'scenery' &&
                (item.asset === 'crate' || (Math.abs(p.x - lane.x) < 740 && Math.abs(p.y - lane.y) < 210))
            )
                list.splice(i, 1);
        }
        super.orderAroundVillages(list, state);
        for (const entry of list) if (entry.kind === 'loot' && entry.item.z > 0) entry.p.depth += entry.item.z;
    }
    drawBase(s, options, now) {
        const local = !s.factionId;
        const gear = local ? this.parts : this.duel?.parts;
        if (gear) new GearDrawFrame(this, s.base, gear, now / 1000).draw('back');
        super.drawBase(s, options, now);
        for (const { owner, pose, age } of this.crew) {
            if (owner !== s.base.id) continue;
            const { sx, sy, sprite, magnitude, squash } = pose;
            this.sprite(sprite, sx, sy, magnitude * squash, magnitude / squash);
            const anchor = s.base.tool.anchor;
            if (age < 0.11 && anchor) {
                const target = project(anchor.x, anchor.y, anchor.z);
                const from = sy - 22;
                this.line(sx, from, target.x, target.y, local ? '#81fffb' : '#ff9776', 4);
                this.line(sx, from, target.x, target.y, '#fffada', 1.5);
                this.fxFlash('glow', sx, from, 13, '#fff2ae');
            }
        }
        if (gear) new GearDrawFrame(this, s.base, gear, now / 1000).draw('front');
        if (this.duel && !local) {
            const top = project(s.base.x, s.base.y, s.base.z + 142);
            const size = 1 / this.camera.zoom;
            this.painter.tri(
                top.x - 8 * size,
                top.y - 10 * size,
                top.x + 8 * size,
                top.y - 10 * size,
                top.x,
                top.y,
                '#ff665b',
            );
        }
    }
    drawLoot(b, p, now) {
        if (b.kind === 'crate') {
            this.ring(b.x, b.y, 24, '#f8d170', 2);
            const y = p.y - b.z * C;
            this.sprite('crate', p.x, y - 2, 1.04);
            this.sprite('partsMark', p.x, y - 35 + Math.sin(now * 0.004 + b.id) * 2, 0.58);
            return;
        }
        const x = p.x,
            y = p.y;
        const rect = (a, c, w, h, fill) =>
            this.painter.quad(x + a, y + c, x + a + w, y + c, x + a + w, y + c + h, x + a, y + c + h, fill);
        rect(-35, -25, 70, 50, '#182636');
        rect(-33, 4, 66, 18, '#834127');
        rect(-33, 9, 66, 4, '#bf6d32');
        rect(-34, -48, 68, 52, '#27374a');
        rect(-32, -46, 64, 48, '#e49a42');
        rect(-31, -45, 62, 4, '#ffe199');
        rect(-26, -39, 52, 34, '#753d31');
        rect(-24, -37, 48, 29, '#373a49');
        for (let a = -23; a < 18; a += 15)
            this.painter.quad(x + a, y - 11, x + a + 8, y - 11, x + a + 16, y - 34, x + a + 8, y - 34, '#ffb948');
        for (const a of [-30, 26]) for (const d of [-44, -5]) rect(a, d, 4, 4, '#fff4b2');
        if (b.hp < b.maxHp) this.bar(x, y - 54, 56, b.hp / b.maxHp, '#ffd277', 4);
    }
    drawCombatLabels() {
        const { base, elapsedMs } = this.displayState;
        for (const actor of [base, this.duel?.rival]) {
            if (actor?.tool?.kind === 'arm' && actor.tool.phase > 0)
                new GearDrawFrame(this, actor, {}, elapsedMs / 1000).draw('over');
        }
        for (const e of this.effects) {
            const age = this.displayState.elapsedMs / 1000 - e.time;
            if (age < 0) continue;
            const t = age / 0.55,
                boom = e.kind === 'break',
                land = e.kind === 'land',
                cut = e.kind === 'cut';
            const lift = e.kind === 'lift';
            const shade = land || lift ? '#75fffc' : cut ? '#fff2ae' : '#ffbc4d';
            const p = project(e.x, e.y);
            this.ctx.globalAlpha = 1 - t;
            if (e.kind === 'slam' || e.kind === 'punch') {
                const radius = e.kind === 'punch' ? FIST_SIZE : TOOLS.hammer.r;
                this.ring(e.x, e.y, radius * (1 - (1 - t) ** 4), '#ffe9a4', 6 * (1 - t));
                this.ring(e.x, e.y, radius * 1.3 * t, '#fff8db', 2 * (1 - t));
            }
            if (e.kind === 'drop') this.ring(e.x, e.y, 18 + 62 * t, shade, 3 * (1 - t));
            if (lift && !this.reduced) {
                for (const i of [-1, 0, 1]) {
                    const x = p.x + i * 13,
                        y = p.y - 20 - (1 - (1 - t) ** 3) * 82;
                    this.line(x, y, x, y + 30 * (1 - t), shade, 2);
                }
            }
            if (land || e.kind === 'jump')
                this.ring(e.x, e.y, (land ? 260 : 125) * (1 - (1 - t) ** 3), shade, 6 * (1 - t));
            if (t < 0.4) this.fxFlash(land ? 'mintGlow' : 'glow', p.x, p.y - 10, 52 * (1 - t * 2.5), shade);
            for (let i = 0; i < (this.reduced ? 3 : boom ? 18 : 8); i++) {
                const angle = i * 2.4 + e.id;
                const reach = (1 - Math.exp(-5 * t)) * (25 + (i % 6) * 14) * (boom ? 1.45 : 0.88);
                const x = p.x + Math.cos(angle) * reach,
                    y = p.y + Math.sin(angle) * reach * C - 12 - Math.sin(t * Math.PI) * (boom ? 50 : 19);
                const r = boom ? 4 : 2;
                this.line(
                    x,
                    y,
                    x + Math.cos(angle) * r * 2,
                    y + Math.sin(angle) * r * 2,
                    i % 3 ? shade : '#fffbdf',
                    r * (1 - t) + 0.5,
                );
            }
        }
        this.ctx.globalAlpha = 1;
    }
}
