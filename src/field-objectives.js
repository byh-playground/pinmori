import { deterministicMath as DMath } from './simulation-sdk.js';
import { getWorldMap, getCombatAlert, getCampaignBoard } from '@game/sim';
import { OPEN_WORLD, EcologyGrid } from '@game/world-ecology';
import { CampaignNeighborhood } from '@game/board-runtime';
import { VillageFrame } from '@game/village-footprint';
import { ExpeditionGoal } from './expedition-goal.js';
import { ExpeditionGuide } from '@game/guide';

// A player view owns its recommendation, recon cooldown, visited board and selected objective.
// Nothing here is added to the authoritative world, save format or multiplayer command.
export class FieldObjectives {
    #visit = null;
    #tracked = null;
    #port;
    constructor(port) {
        this.#port = port;
    }
    get tracked() {
        return this.#tracked;
    }
    reset() {
        this.#tracked = null;
        this.#visit = null;
    }
    track(state, kind, point) {
        this.#tracked = { kind, boardId: getCampaignBoard(state), to: point.to, x: point.x, y: point.y };
    }
    aimDeposit(destination) {
        if (this.#tracked?.kind === 'deposit') {
            this.#tracked.moveX = destination.x;
            this.#tracked.moveY = destination.y;
        }
    }
    issue(command) {
        if (
            this.#tracked?.kind === 'deposit' &&
            (command.type !== 'move' || command.x !== this.#tracked.moveX || command.y !== this.#tracked.moveY)
        )
            this.#tracked = null;
    }
    confirmOrder(point) {
        point.order = { x: point.x, y: point.y };
        return point.order;
    }
    noteScout(view, point) {
        const visit = this.#forBoard(view);
        if (visit.recon?.issued != null && view.tick <= visit.recon.issued + 10) return false;
        visit.recon = { ...point, issued: view.tick };
        return true;
    }
    static matchesMovement(state, goal, track) {
        const { kind, point } = goal;
        const order = state.order;
        if (kind === 'fight') return ExpeditionGuide.scoutOrderMatches(state, point);
        if (kind === 'scout')
            return Boolean(state.base.target && order.type === 'follow' && order.x === point.x && order.y === point.y);
        if (kind === 'gate') return order.type === 'attack' && order.x === point.x && order.y === point.y;
        return (
            kind === 'deposit' &&
            track?.kind === 'deposit' &&
            track.x === point.x &&
            track.y === point.y &&
            Boolean(state.base.target && order.type === 'follow' && order.x === track.moveX && order.y === track.moveY)
        );
    }

    static #observed(view) {
        const rivals = view.villages.filter((point) => !point.fighting && !point.interception);
        if (view.stronghold?.power && !view.stronghold.cleared && !view.stronghold.interception)
            rivals.push({ ...view.stronghold, kind: 'gate' });
        return rivals.map((point) => ({
            ...point,
            kind: point.kind ?? 'village',
            strength: point.power.full,
        }));
    }
    #refresh(target, view, observed) {
        const state = this.#port.state();
        if (!target) return null;
        const contact = observed.find((point) => point.kind === target.kind && point.id === target.id);
        if (contact) {
            Object.assign(target, { x: contact.x, y: contact.y });
            target.strength = Math.max(target.strength, contact.strength);
        }
        if (!target.order && ExpeditionGuide.scoutOrderMatches(state, target))
            target.order = { x: state.order.x, y: state.order.y };
        const atLastPosition = this.#port.sees(target);
        if (target.kind === 'gate') return state.clearedRegions.includes(view.boardId) ? null : target;
        if (
            view.lastVictory?.id === target.id ||
            (atLastPosition && !view.villages.some((point) => point.id === target.id))
        )
            return null;
        return target;
    }
    static clearGround(map, point, gap) {
        const { x, y } = point;
        return (
            x > gap &&
            y > gap &&
            x < map.width - gap &&
            y < map.height - gap &&
            !map.terrainWalls?.some(
                (wall) =>
                    x > wall.x - gap && x < wall.x + wall.w + gap && y > wall.y - gap && y < wall.y + wall.h + gap,
            ) &&
            !map.landmarks.some((rock) => DMath.hypot(rock.x - x, rock.y - y) < rock.r + gap)
        );
    }
    #reconPoint(view, rejected) {
        const state = this.#port.state();
        const map = getWorldMap(state);
        const { width, height } = map;
        const gap = Math.max(VillageFrame.farthestDistance(state.base, state.base) + 16, 160);
        const { activeRadius, simulationChunk } = OPEN_WORLD;
        const dangers = [...view.villages, view.stronghold].filter(
            (enemy) => enemy && !enemy.cleared && enemy.power && enemy.power.full > view.power.troops * 1.2,
        );
        const safe = (point) =>
            FieldObjectives.clearGround(map, point, gap) &&
            !rejected.has(EcologyGrid.chunk(point.x, point.y)) &&
            !dangers.some((enemy) => DMath.hypot(enemy.x - point.x, enemy.y - point.y) < simulationChunk);
        const unknown = (point) => !view.chunks.has(EcologyGrid.chunk(point.x, point.y)) && safe(point);
        // Choose the nearest unmapped lane rather than sending the player to a random compass heading.
        let best = null,
            nearest = Infinity;
        for (let y = simulationChunk / 2; y < height; y += simulationChunk) {
            for (let x = simulationChunk / 2; x < width; x += simulationChunk) {
                const distance = DMath.hypot(x - state.base.x, y - state.base.y);
                if (
                    distance < activeRadius ||
                    distance >= nearest ||
                    CampaignNeighborhood.discovered(state, x, y) ||
                    !unknown({ x, y })
                )
                    continue;
                best = { x, y };
                nearest = distance;
            }
        }
        return best;
    }
    #forBoard(view) {
        if (!this.#visit || this.#visit.board !== view.boardId)
            this.#visit = {
                board: view.boardId,
                target: null,
                recon: null,
                rejected: new Set(),
                lastScoutSearch: null,
                view: null,
            };
        return this.#visit;
    }
    scout(view, visit = this.#forBoard(view)) {
        const state = this.#port.state();
        if (visit.recon) {
            const point = visit.recon;
            const busy = this.#port.movingToGoal({ kind: 'scout', point }) || state.base.jump;
            const settling = point.issued != null && view.tick <= point.issued + 10;
            if (!busy && !settling) {
                if (this.#port.sees(point)) visit.recon = null;
                else if (point.issued != null && !state.base.target) {
                    visit.rejected.add(EcologyGrid.chunk(point.x, point.y));
                    visit.recon = null;
                }
            }
        }
        const search = `${EcologyGrid.chunk(state.base.x, state.base.y)}:${view.chunks.size}:${view.reading?.tick}:${visit.rejected.size}`;
        if (!visit.recon && search !== visit.lastScoutSearch) {
            visit.lastScoutSearch = search;
            visit.recon = this.#reconPoint(view, visit.rejected);
        }
        return visit.recon;
    }
    recommend(view) {
        const state = this.#port.state();
        const visit = this.#forBoard(view);
        if (visit.view === view) return visit.goal;
        const observed = FieldObjectives.#observed(view);
        const current = this.#refresh(visit.target, view, observed);
        const combat = getCombatAlert(state);
        const choice = ExpeditionGoal.challenge(
            observed,
            state.base,
            view.power.troops,
            current,
            Boolean(current?.order || combat?.count),
        );
        visit.view = view;
        visit.target = choice === current ? current : { ...choice, order: null, selectedStrength: view.power.troops };
        if (choice) {
            visit.lastScoutSearch = null;
            visit.recon = null;
            return (visit.goal = { kind: 'fight', point: visit.target });
        }
        if (!(view.power.troops > 0)) return (visit.goal = { kind: 'reinforce' });
        const point = this.scout(view, visit);
        if (point) return (visit.goal = { kind: 'scout', point });
        // If we have no more unscouted ground, a safe regional gate still opens the next board.
        const gate = observed.find((point) => point.kind === 'gate' && point.strength <= view.power.troops);
        if (gate) {
            visit.target = { ...gate, routeGate: true, order: null, selectedStrength: view.power.troops };
            return (visit.goal = { kind: 'fight', point: visit.target });
        }
        return (visit.goal = { kind: 'explore' });
    }
}
