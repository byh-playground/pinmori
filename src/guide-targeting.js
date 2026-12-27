import {
    CONFIG,
    getWorldMap,
    getWorldPortals,
    getBuildingPosition,
    getMovePreview,
    getRectPreview,
    getDemolitionPreview,
} from '@game/sim';
import { deterministicMath as DMath } from './simulation-sdk.js';
import { VillageFrame } from '@game/village-footprint';
import { PORTAL } from '@game/content';
import { SalvageSite } from '@game/salvage';
import { ExpeditionGuide, GUIDE_STEPS } from '@game/guide';
import { FieldObjectives } from './field-objectives.js';
import { rulesOf } from './mode-rules.js';

// The guide picks legal, actually visible targets through existing world and
// renderer observation ports. It never invents or updates simulation authority.
export class GuideTargeting {
    #port;
    constructor(port) {
        this.#port = port;
    }
    screenPoint(x, y, z = 20) {
        const point = this.#port.renderer().worldToScreen(x, y, z);
        const inside =
            point.x > 30 &&
            point.x < this.#port.screenWidth() - 30 &&
            point.y > 130 &&
            point.y < this.#port.screenHeight() - 90;
        return inside ? { x: point.x, y: point.y } : null;
    }

    #projectCell(shown, col, row) {
        const spot = getBuildingPosition(shown.base, { col, row, w: 1, h: 1 });
        const point = this.screenPoint(spot.x, spot.y, this.#port.renderer().getDeckHeight(shown));
        if (!point || !this.#port.onWorld(point.x, point.y)) return null;
        const pick = this.#port.renderer().screenToBuildCell(point.x, point.y, this.#port.state());
        return pick.col === col && pick.row === row ? point : null;
    }

    #legalCell(shown, type, col, row, width) {
        const preview =
            this.#port.planning.mode === 'move'
                ? getMovePreview(this.#port.state(), this.#port.planning.id, col, row)
                : getRectPreview(this.#port.state(), type, col, row, width, 1);
        if (!preview.ok) return null;
        const first = this.#projectCell(shown, col, row);
        if (!first || width === 1) return first;
        const last = this.#projectCell(shown, col + width - 1, row);
        return last ? [first, last] : null;
    }

    freeCellPoint(type, width = 1) {
        const shown = this.#port.displayed();
        if (!shown?.base) return null;
        for (let row = this.#port.state().base.rows - 1; row >= 0; row--) {
            for (let col = this.#port.state().base.cols - width; col >= 0; col--) {
                const point = this.#legalCell(shown, type, col, row, width);
                if (point) return point;
            }
        }
        return null;
    }

    nearbySalvage() {
        const board = this.#port.usesBoardMinimap()
            ? null
            : getWorldMap(this.#port.state()).boards[this.#port.state().unlockedBoard];
        return this.#port
            .state()
            .nodes.filter(
                (node) =>
                    SalvageSite.harvestable(node) && (!board || node.x <= board.x + board.w) && this.#port.sees(node),
            )
            .sort(
                (a, b) =>
                    DMath.hypot(a.x - this.#port.state().base.x, a.y - this.#port.state().base.y) -
                    DMath.hypot(b.x - this.#port.state().base.x, b.y - this.#port.state().base.y),
            );
    }

    guideHuntTarget() {
        if (this.#port.state().stats.kills && !this.#port.guide.active.huntAdvancing(this.#port.state())) {
            const drop = this.nearbySalvage().find((node) => node.deposit == null && node.force === 1);
            if (drop) return { x: drop.x, y: drop.y, loot: true };
        }
        const target = ExpeditionGuide.openingVillage(this.#port.state());
        this.#port.guide.active.setHuntVillage(target?.id ?? null);
        return target;
    }

    guideSalvage() {
        return this.#port.guide.active.refreshSalvage(this.#port.state().tick, (id) => {
            const node = this.#port.state().nodes.find((item) => item.id === id);
            return node && this.#port.sees(node) ? this.#port.getSalvageApproach(this.#port.state(), node) : null;
        });
    }

    guideRect() {
        if (
            !this.#port.state()?.openWorld ||
            this.#port.guideOff() ||
            this.#port.planning.mode !== 'place' ||
            !rulesOf(this.#port.state()).localRadar
        )
            return null;
        const id = GUIDE_STEPS[this.#port.guide.active.step]?.id;
        const plan =
            id === 'squad'
                ? ExpeditionGuide.squadPlan(this.#port.state())
                : id === 'radar'
                  ? this.#port.guide.active.radarPlan(this.#port.state())
                  : null;
        return plan?.type &&
            this.#port.tabTypes(plan.w, plan.h).includes(plan.type) &&
            this.#port.state().resources.parts >= plan.cost
            ? { ...plan, valid: true }
            : null;
    }

    jumpPracticePoint() {
        const base = this.#port.state().base;
        const onField = (point) => {
            const screen = this.screenPoint(point.x, point.y, 0);
            return screen && this.#port.onWorld(screen.x, screen.y) ? screen : null;
        };
        const previous = this.#port.guide.active.jumpPoint;
        // Keep one place to aim until the player moves away or the camera loses it.
        if (previous && DMath.hypot(base.x - previous.originX, base.y - previous.originY) < 60) {
            const screen = onField(previous);
            if (screen) return screen;
        }
        const map = getWorldMap(this.#port.state());
        const gap = VillageFrame.farthestDistance(base, base) + 30;
        const portals = getWorldPortals(this.#port.state());
        const preferred = ExpeditionGuide.openingJumpDirection(this.#port.state()) ?? VillageFrame.heading(base);
        for (const angle of [0, -Math.PI / 4, Math.PI / 4, -Math.PI / 2, Math.PI / 2, Math.PI]) {
            const direction = preferred + angle;
            const distance = gap + 150;
            const point = { x: base.x + DMath.cos(direction) * distance, y: base.y + DMath.sin(direction) * distance };
            if (
                !FieldObjectives.clearGround(map, point, gap) ||
                portals.some((p) => DMath.hypot(p.x - point.x, p.y - point.y) < PORTAL.radius + gap)
            )
                continue;
            const screen = onField(point);
            if (screen) {
                this.#port.guide.active.setJumpPoint({ ...point, originX: base.x, originY: base.y });
                return screen;
            }
        }
        return null;
    }

    goalMarker(point) {
        const marker = point && this.screenPoint(point.x, point.y);
        return marker && this.#port.onWorld(marker.x, marker.y) ? marker : null;
    }

    demolitionCandidate() {
        const cells = this.#port.state().base.cols * this.#port.state().base.rows;
        if (
            this.#port.state().buildings.reduce((used, item) => used + (item.cells?.length ?? item.w * item.h), 0) <
            cells
        )
            return null;
        // Protect the only trained squad where possible and choose the smallest investment.
        const candidates = this.#port
            .state()
            .buildings.filter((item) => getDemolitionPreview(this.#port.state(), item.id).ok);
        const spare = candidates.filter((item) => !CONFIG.buildings[item.type]?.squad);
        const chosen = (spare.length ? spare : candidates).sort(
            (a, b) => a.invested.parts - b.invested.parts || a.id - b.id,
        )[0];
        return chosen ?? null;
    }
    salvageTarget(includeLoot) {
        for (const node of this.nearbySalvage()) {
            if ((!includeLoot && node.deposit == null) || node.force !== 1) continue;
            const target = this.#port.getSalvageApproach(this.#port.state(), node);
            if (target) return target;
        }
        return null;
    }
}
