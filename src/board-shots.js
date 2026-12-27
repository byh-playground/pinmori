import { CONFIG, TIME, FP } from './expedition-config.js';
import { deterministicMath as DMath } from './simulation-sdk.js';
import { RegionAuthority } from './multiplayer-region.js';
import { CampaignBoards } from './board-runtime.js';
import { FactionRelations } from './content.js';
import { ArticulatedBody } from './articulated-body.js';
import { VillageHull } from './village-footprint.js';
import { battleReports, presentationTimelines, hasOutput } from './simulation-output.js';

// A view points at the currently processed saved board. Never retain its projectile
// array: rollback and portal processing can replace that array without replacing the view.
export class BoardShots {
    #state; #port;
    constructor(state, port) { this.#state = state; this.#port = port; }
    removeTurret(id) {
        const state = this.#state;
        const world = this.#port.worldOf(state);
        world.projectiles = world.projectiles.filter(shot => shot.buildingId !== id);
        if (CampaignBoards.isOpen(state)) {
            const ecology = CampaignBoards.record(state).ecology;
            ecology.dormantProjectiles = ecology.dormantProjectiles.filter(shot => shot.buildingId !== id);
        }
    }
    #discardWhereMounted(keep) {
        const state = this.#state;
        state.projectiles = state.projectiles.filter(keep);
        if (CampaignBoards.isOpen(state)) {
            const ecology = CampaignBoards.record(state).ecology;
            ecology.dormantProjectiles = ecology.dormantProjectiles.filter(keep);
        }
    }
    clearForRebuild(playerId, factionId) {
        this.#discardWhereMounted(p => p.targetId !== playerId && (p.factionId ?? p.side) !== factionId);
    }
    clearDefeatedFaction(factionId) {
        this.#discardWhereMounted(p => p.factionId !== factionId);
    }
    clearPortalShots(travelers, factionId) {
        this.#discardWhereMounted(p => (p.factionId ?? p.side) !== factionId && !travelers.has(p.targetId));
    }
    launch(source, target, amount, profile, details = {}) {
        const { worldOf, playerOwned, nextId } = this.#port;
        const state = this.#state;
        const world=worldOf(state);
        const owner=world.multiplayer?state.villages.find(v=>v.factionId===(source.factionId??source.side??0)&&playerOwned(v)):null;
        state.projectiles.push({
            id: nextId(state),
            ...RegionAuthority.entity(world,owner,{boardId:CampaignBoards.processingBoard(state),x:source.x,y:source.y}),
            ...(CampaignBoards.isOpen(state) && { boardId: CampaignBoards.processingBoard(state) }),
            x: source.x,
            y: source.y,
            tx: target.x,
            ty: target.y,
            side: source.side ?? 0,
            factionId: source.factionId ?? source.side ?? 0,
            targetId: target.id,
            sourceId: source.sourceId ?? source.id ?? null,
            originX: source.x,
            originY: source.y,
            speed: profile.speed,
            damage: amount,
            radius: profile.radius,
            ageMs: 0,
            durationMs: profile.durationMs,
            ...details,
            ...(details.targetId !== null && (target.ownerUnit || target.chain) && {targetLink:target.linkIndex ?? 0}),
        });
        battleReports.shooter(world, source, state.projectiles.at(-1));
    }
    static trackedTarget(rt, shot) {
        const unit = rt.idMap.get(shot.targetId);
        return unit?.chain && shot.targetLink != null ? ArticulatedBody.contacts(unit)[shot.targetLink] : unit;
    }
    impact(rt, shot, target) {
        const { blastAt, damage, effect } = this.#port;
        const state = this.#state;
        const weapon = shot.turret && CONFIG.buildings[shot.turret].weapon;
        if (weapon?.splashRadius) {
            const impact = { x: shot.tx, y: shot.ty, z: 0 };
            const lob = weapon.kind === 'lob';
            blastAt(state, rt, impact, {
                kind: lob ? 'artillery' : 'missile', blastRadius: weapon.splashRadius,
                damage: shot.damage, impulse: weapon.impulse, launch: lob, impactMs: weapon.impactMs,
            }, shot, shot.sourceId);
        } else if (target && target.hp > 0 && FactionRelations.opponents(shot, target)) {
            damage(state, target, shot.damage, shot, { kind: 'projectile' });
            if (shot.turret)
                effect(state, 'turret-impact', target.x, target.y, {
                    turret: shot.turret,
                    buildingId: shot.buildingId,
                    radius: target.radius,
                    durationMs: 160,
                });
        }
    }
    advanceLob(rt, shell) {
        const { blastAt } = this.#port;
        const state = this.#state;
        const profile = CONFIG.units.artillery.special;
        const x = shell.x, y = shell.y, ageMs = shell.ageMs;
        shell.flightRemaining = TIME.advance(shell.flightRemaining);
        shell.ageMs = TIME.elapsedMs(shell.flightRemaining, shell.durationMs);
        const progress = shell.ageMs / shell.durationMs;
        shell.x = shell.originX + (shell.tx - shell.originX) * progress;
        shell.y = shell.originY + (shell.ty - shell.originY) * progress;
        if (TIME.done(shell.flightRemaining)) {
            presentationTimelines.record(
                state, 'shot', { ...shell }, { ...shell, x, y, ageMs },
                state.elapsedMs - TIME.stepMs, state.elapsedMs,
            );
            blastAt(
                state,
                rt,
                { x: shell.tx, y: shell.ty },
                { ...profile, damage: shell.damage },
                shell,
                shell.sourceId,
            );
        }
    }
    swarmTarget(rt, shot, weapon) {
        const { arsenals } = this.#port;
        const state = this.#state;
        const current = BoardShots.trackedTarget(rt, shot);
        if (current && current.hp > 0 && FactionRelations.opponents(shot, current)) return current;
        const owner = state.villages.find(v => v.id === shot.sourceId);
        if (!owner) return null;
        // Give still-unassigned targets priority before allowing a shared target.
        const reserved = [];
        for (const other of state.projectiles) {
            if (other === shot || other.salvoId !== shot.salvoId || other.ageMs >= other.durationMs)
                continue;
            const target = rt.idMap.get(other.targetId);
            if (target && target.hp > 0) reserved.push(target);
        }
        return arsenals.for(owner).target( rt, shot, weapon.range, 0, reserved, shot) ??
            arsenals.for(owner).target( rt, shot, weapon.range, 0, null, shot);
    }
    advanceSwarm(rt, shot, weapon, dtMs) {
        const { arsenals, launchDeckPose, effect } = this.#port;
        const state = this.#state;
        const localAge = shot.ageMs - shot.delayMs;
        if (localAge <= dtMs) {
            const village = state.villages.find(v => v.id === shot.sourceId);
            const building = village?.buildings.find(b => b.id === shot.buildingId);
            if (building) {
                const cell = arsenals.for(village).swarmCell(village.base, building, shot.slot);
                shot.x = shot.originX = cell.x;
                shot.y = shot.originY = cell.y;
                shot.launchDeck = launchDeckPose(village);
            }
            if (localAge <= 0) return false;
            effect(state, 'turret-fire', shot.x, shot.y, {
                turret: shot.turret, buildingId: shot.buildingId,
                launchDeck: shot.launchDeck, side: shot.side, factionId: shot.factionId,
                tx: shot.tx, ty: shot.ty, ageMs: dtMs, durationMs: 170,
            });
        }
        const target = this.swarmTarget(rt, shot, weapon);
        shot.targetId = target?.id ?? null;
        if (target?.ownerUnit || target?.chain) shot.targetLink = target.linkIndex ?? 0;
        else delete shot.targetLink;
        if (target) {
            const aim = target.isCore ? VillageHull.exterior(target, shot) : target;
            shot.tx = aim.x;
            shot.ty = aim.y;
        }
        if (localAge <= weapon.riseMs + weapon.hoverMs) {
            const t = Math.min(1, localAge / weapon.riseMs);
            shot.z = weapon.hoverHeight * t * (2 - t);
            return false;
        }
        // Eased downward sweep. Decay the remaining height with the fraction
        // still to travel so a target switch never teleports the sprite.
        const distance = DMath.hypot(shot.tx - shot.x, shot.ty - shot.y);
        const stride = (shot.speed * dtMs) / 1000;
        const step = Math.min(1, stride / Math.max(distance, shot.z, 1 / FP));
        shot.x += (shot.tx - shot.x) * step;
        shot.y += (shot.ty - shot.y) * step;
        shot.z *= (1 - step) ** 2;
        if (step < 1) return false;
        shot.ageMs = shot.durationMs;
        // A lost target leaves its last aim point. Do not explode in midair at timeout.
        return true;
    }
    advanceFacility(rt, shot, weapon, dtMs) {
        const state = this.#state;
        const initial = hasOutput(state) && { ...shot };
        shot.ageMs += dtMs;
        let landed = weapon.kind === 'lob';
        if (landed) {
            const t = Math.min(1, shot.ageMs / shot.durationMs);
            shot.x = shot.originX + (shot.tx - shot.originX) * t;
            shot.y = shot.originY + (shot.ty - shot.originY) * t;
            shot.z = 4 * weapon.arcHeight * t * (1 - t);
        } else {
            landed = this.advanceSwarm(rt, shot, weapon, dtMs);
        }
        if (shot.ageMs < shot.durationMs) return;
        if (initial) presentationTimelines.record(state, 'shot', { ...shot, ageMs: initial.ageMs + dtMs },
            initial, state.elapsedMs - dtMs, state.elapsedMs);
        if (landed) this.impact(rt, shot);
    }
    advance(rt, dtMs) {
        const state = this.#state;
        for (const projectile of state.projectiles) {
            if (projectile.special === 'artillery') {
                this.advanceLob(rt, projectile);
                continue;
            }
            const weapon = projectile.turret && CONFIG.buildings[projectile.turret].weapon;
            if (weapon?.kind === 'lob' || weapon?.kind === 'swarm') {
                this.advanceFacility(rt, projectile, weapon, dtMs);
                continue;
            }
            const x = projectile.x, y = projectile.y, tx = projectile.tx, ty = projectile.ty, ageMs = projectile.ageMs;
            projectile.ageMs += dtMs;
            const target = BoardShots.trackedTarget(rt, projectile);
            if (target && target.hp > 0) {
                const aim = target.isCore ? VillageHull.exterior(target, projectile) : target;
                projectile.tx = aim.x;
                projectile.ty = aim.y;
            }
            const distance = DMath.hypot(projectile.tx - projectile.x, projectile.ty - projectile.y);
            const travel = (projectile.speed * dtMs) / 1000;
            const hit = distance <= travel + (target?.isCore ? 0 : target?.radius || 0) + 3;
            if (!hit) {
                projectile.x += ((projectile.tx - projectile.x) / distance) * travel;
                projectile.y += ((projectile.ty - projectile.y) / distance) * travel;
            }
            if ((hit || projectile.ageMs >= projectile.durationMs) && hasOutput(state)) {
                // The combat rule resolves hits on this tick boundary. The presentation ends at
                // its resolved aim point (core hull or unit); never mutate the gameplay source before damage.
                const end = hit ? { ...projectile, x: projectile.tx, y: projectile.ty } : { ...projectile };
                presentationTimelines.record(
                    state, 'shot', end, { ...projectile, x, y, tx, ty, ageMs },
                    state.elapsedMs - dtMs, state.elapsedMs,
                );
            }
            if (hit) {
                this.impact(rt, projectile, target);
                projectile.ageMs = projectile.durationMs;
            }
        }
        state.projectiles = state.projectiles.filter(
            (projectile) => projectile.ageMs < projectile.durationMs,
        );
    }
}
export class ProjectileRegistry {
    #port; #owners = new WeakMap();
    constructor(port) { this.#port = port; }
    for(state) {
        let shots = this.#owners.get(state);
        if (!shots) { shots = new BoardShots(state, this.#port); this.#owners.set(state, shots); }
        return shots;
    }
}
