import { DomValue } from "./game-dom.js";

import { CONFIG, getRegionalStronghold, getWorldMap, getCampaignBoard, getWorldPortals } from "@game/sim";
import { OPEN_WORLD, EcologyGrid } from "@game/world-ecology";
import { CampaignBoards, CampaignNeighborhood } from "@game/board-runtime";
import { SalvageSite } from "@game/salvage";
import { VillageFrame } from "@game/village-footprint";

import { MinimapSpace } from "@game/minimap-projection";
import { rulesOf } from "./mode-rules.js";
import { ExplorationContacts } from "./exploration.js";

const SVG_NS = 'http://www.w3.org/2000/svg';

const RESOURCE_DISCOVERY_RADIUS = 850;

export class MinimapGeometry {
    #host;
    #view;
    #forecasts;
    #map;
    constructor(view, forecasts, host, map) { this.#host = host; this.#view = view; this.#forecasts = forecasts; this.#map = map; }
    buildMinimap(map) {
        this.#forecasts.reset();
        if (this.#view.source !== this.#host.state || this.#view.board !== this.#host.minimapBoardId()) this.#host.element('board-news').open = false;
        const worldMap = getWorldMap(this.#host.state);
        const boardMap = this.#host.usesBoardMinimap();
        const scale = boardMap ? OPEN_WORLD.fogCell : 20;
        const local = boardMap ? worldMap.boards[0] :
            this.#host.expeditionMode() ? CONFIG.boards[getCampaignBoard(this.#host.state)] : null;
        const bounds = local ?? { x: 0, y: 0, w: worldMap.width, h: worldMap.height };
        const space = this.#view.project(this.#host.renderer.viewport.projection, scale, bounds);
        DomValue.setAttribute(map, 'viewBox', MinimapSpace.viewBox(space.full));
        const markerScale = this.#view.markerScale;
        const { terrain, labels } = this.#boardMarkup(worldMap, local, boardMap, scale, space);
        // World geometry transforms together. Point markers remain round and upright.
        map.innerHTML = `<g data-map-ground transform="matrix(${space.matrix.join(' ')})">${terrain}</g>
            <g data-map-labels>${labels}</g>
            <g data-radar visibility="hidden">
                <g transform="matrix(${space.matrix.join(' ')})" fill="none" stroke="#70efd4">
                    <circle data-scan-range stroke-dasharray="3 3" stroke-width="1" vector-effect="non-scaling-stroke" opacity=".45"/>
                    <circle data-scan-wave stroke-width="2" vector-effect="non-scaling-stroke"/>
                </g>
                <path data-scan-deposits fill="#7ff0d6"/>
                <path data-scan-rich fill="#7ff0d6" stroke="#ffe49a" stroke-width="1.25" vector-effect="non-scaling-stroke"/>
                <path data-scan-pads fill="#ffe185"/>
                <path data-scan-villages fill="#f0a279"/>
                <path data-scan-alerts fill="#ff665e" stroke="#ffd6b1" stroke-width=".6" vector-effect="non-scaling-stroke"/>
                <path data-scan-bosses fill="#fc6ea7" stroke="#fff" stroke-width=".9" vector-effect="non-scaling-stroke"/>
                <path data-scan-bosses-dormant fill="#fc6ea7" opacity=".35" stroke="#fff" stroke-width=".9" vector-effect="non-scaling-stroke"/>
                <circle data-scan-selected fill="none" stroke="#fff7ad" stroke-width="1.8" vector-effect="non-scaling-stroke"/>
            </g>
            <g data-map-resources></g><g data-map-enemies></g>
            <g data-map-village><circle r="${(this.#host.state.openWorld ? 4.5 : 5) * markerScale}" fill="#d8f8b6" opacity=".28"/><circle r="${2.5 * markerScale}" fill="#e7f8c9" stroke="#4a725c" stroke-width=".8" vector-effect="non-scaling-stroke"/><path d="M0 -1 L1 0 L0 1Z" fill="#ffd477" data-map-heading/></g>
            <polygon data-map-camera fill="#ebeedb" fill-opacity=".08" stroke="#ebeedb" stroke-opacity=".95" stroke-width="1.2" vector-effect="non-scaling-stroke"/>
            <g data-field-villages></g>
            <g data-map-portals></g>
            <g data-map-stronghold visibility="hidden"><path d="M0 -1 L1 0 L0 1 L-1 0Z" stroke="#fff1aa" stroke-width=".35" fill="#b86b22"/><path data-stronghold-check d="M-.48 0 L-.13 .4 L.5 -.4" stroke="#fff" stroke-width=".22" fill="none" visibility="hidden"/><title></title></g>`;
        this.#view.attach(map, this.#host.state, this.#host.minimapBoardId(), worldMap, this.#host.settings.language);
        this.#host.element('map-radar').hidden = true;
    }

    updateVisibleTerrain(chunks) {
        const key = Array.from(chunks).join(',');
        if (key === this.#view.discoveryKey) return;
        const size = OPEN_WORLD.simulationChunk / this.#view.scale;
        const width = OPEN_WORLD.boardSize / OPEN_WORLD.simulationChunk;
        let path = '';
        for (const chunk of chunks) {
            const x = (chunk % width) * size, y = Math.floor(chunk / width) * size;
            path += 'M' + x + ' ' + y + 'h' + size + 'v' + size + 'h-' + size + 'z';
        }
        this.#view.showTerrain(key);
        DomValue.setAttribute(this.#view.discovered, 'd', path);
    }

    updatePortalMarkers(portals) {
        const key = portals.map(p => p.to + ':' + p.locked).join('/');
        if (this.#view.markerKey === key) return;
        this.#view.showPortalMarkers(key);
        let marks = '';
        for (const portal of portals) {
            const p = this.#view.space.point(portal.x, portal.y);
            marks += `<circle data-portal-to="${portal.to}" cx="${p.x}" cy="${p.y}" r="${3.4 * this.#view.markerScale}" fill="${portal.locked ? '#7b8c91' : '#b0ecff'}" stroke="#edfaff" stroke-width=".8" vector-effect="non-scaling-stroke"/>`;
        }
        this.#host.element('minimap').querySelector('[data-map-portals]').innerHTML = marks;
    }

    discoverMapResources(shown = this.#host.displayedWorld()) {
        this.#view.discoverResources(this.#host.state, shown, RESOURCE_DISCOVERY_RADIUS);
    }

    drawMinimapResources(shown, snapshot) {
        const known = this.#view.resourcesFor(this.#host.state);
        const group = this.#view.resources;
        const local = this.#host.usesBoardMinimap() && !document.body.classList.contains('map-open');
        let index = 0;
        // Expedition deposits already live in the unified contact layer.
        const nodes = this.#resourceNodes(shown, snapshot);
        for (const node of nodes) {
            const deposit = node.deposit !== undefined;
            if (!SalvageSite.visible(node) || (!this.#host.state.openWorld && !known?.has(node.id))) continue;
            let mark = group.children[index++];
            if (!mark) {
                mark = document.createElementNS(SVG_NS, 'rect');
                group.append(mark);
            }
            const size = (node.force > 1 || deposit ? 4 : 2.5) * (local ? .4 : 1) * this.#view.dotScale;
            const p = this.#view.space.point(node.x, node.y);
            DomValue.setAttribute(mark, 'x', p.x - size / 2);
            DomValue.setAttribute(mark, 'y', p.y - size / 2);
            DomValue.setAttribute(mark, 'width', size);
            DomValue.setAttribute(mark, 'height', size);
            DomValue.setAttribute(mark, 'fill', deposit ? '#7ff0d6' : '#ebdba5');
        }
        while (group.children.length > index) group.lastElementChild.remove();
    }

    updateMinimap() {
        if (!this.#view.visible || !this.#host.state || this.#host.screenSession.screen === 'main') return;
        const shown = this.#host.displayedWorld();
        if (!shown?.base) return;
        const onlinePlayers = this.#host.multiplayerMode() ? new Set(this.#host.state.multiplayer.players.map(p=>p.villageId)) : null;
        if (this.#view.source !== this.#host.state || this.#view.board !== this.#host.minimapBoardId() || this.#view.unlock !== this.#host.state.unlockedBoard || this.#view.mode !== this.#host.state.mode || this.#view.language !== this.#host.settings.language)
            this.buildMinimap(this.#host.element('minimap'));
        const snapshot = this.#host.state.openWorld && rulesOf(this.#host.state).localRadar ? ExplorationContacts.observe(this.#host.state) : null;
        const expanded = document.body.classList.contains('map-open');
        // Closed, the minimap is a local view around the player. Open, the
        // circuit map is a whole-board overview: every habitat, the gate and
        // the player's position stay on it, and a drag can reach the far side.
        this.#view.frame(snapshot, expanded, CONFIG.buildings.radar.scanRadius, OPEN_WORLD);
        this.updatePortalMarkers(snapshot ? snapshot.portals : getWorldPortals(this.#host.state));
        this.#revealTerrain(snapshot);
        this.discoverMapResources(shown);
        this.drawMinimapResources(shown, snapshot);
        this.#map.radar.updateRadar(snapshot, expanded);
        if (expanded) this.#map.updateStrongholdControls();
        this.#drawEnemies(shown, snapshot, onlinePlayers);
        this.updateMinimapPose(shown, true);
    }

    updateStrongholdMarker(box, expanded) {
        const marker = this.#view.stronghold;
        if (!marker) return;
        const target = this.#view.snapshot ? this.#view.snapshot.stronghold : getRegionalStronghold(this.#host.state);
        if (!target) {
            DomValue.setAttribute(marker, 'visibility', 'hidden');
            return;
        }
        const point = this.#view.space.point(target.x, target.y);
        const scale = (expanded ? 4 : 2.5) * this.#view.dotScale;
        const margin = scale * 1.4;
        const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
        const dx = point.x - cx, dy = point.y - cy;
        const t = Math.min(1, Math.max(0, box.width / 2 - margin) / Math.abs(dx),
            Math.max(0, box.height / 2 - margin) / Math.abs(dy));
        const outside = t < 1;
        if (target.cleared && outside && !expanded) {
            DomValue.setAttribute(marker, 'visibility', 'hidden');
            return;
        }
        const x = cx + dx * t, y = cy + dy * t;
        DomValue.setAttribute(marker, 'visibility', 'visible');
        DomValue.setAttribute(marker, 'transform', `translate(${x} ${y}) scale(${scale})`);
        DomValue.setAttribute(marker, 'data-offscreen', outside);
        DomValue.setAttribute(marker, 'data-cleared', target.cleared);
        DomValue.setAttribute(marker.firstElementChild, 'fill', target.cleared ? '#278b65' : '#b86b22');
        DomValue.setAttribute(marker.children[1], 'visibility', target.cleared ? 'visible' : 'hidden');
        DomValue.setText(marker.lastElementChild, this.#map.strongholdLabel(target) + (target.cleared ? this.#host.tr(' · 격파 완료', ' · Defeated') : ''));
    }

    updateMinimapPose(shown, updateView = false) {
        if (!this.#view.visible || this.#host.screenSession.screen === 'main' || !shown?.base) return;
        // The first visible presentation can arrive after the resize callback
        // but before the next throttled HUD refresh, including a portal transfer.
        if (!this.#view.space || this.#view.source !== this.#host.state || this.#view.board !== this.#host.minimapBoardId()) {
            if (!updateView) this.updateMinimap();
            return;
        }
        this.#map.radar.drawRadarWave(shown);
        const space = this.#view.space;
        const p = space.point(shown.base.x, shown.base.y);
        DomValue.setAttribute(this.#view.village, 'transform', `translate(${p.x.toFixed(4)} ${p.y.toFixed(4)})`);
        const heading=VillageFrame.heading(shown.base);
        const q=space.point(shown.base.x+Math.cos(heading)*100,shown.base.y+Math.sin(heading)*100);
        const angle=Math.atan2(q.y-p.y,q.x-p.x)*180/Math.PI;
        const markerSize=(document.body.classList.contains('map-open')?4.5:2)*this.#view.dotScale;
        DomValue.setAttribute(this.#view.village.children[2],'transform',`rotate(${angle}) translate(${markerSize} 0) scale(${markerSize*.75})`);
        const expanded = document.body.classList.contains('map-open');
        // While the player drags the minimap, keep its viewBox still: recentering
        // on the panning camera would shift the world under the pointer and the
        // camera would run away from the drag.
        this.#updateCameraBox(shown, updateView, expanded, space);
        const points = space.cameraPoints(this.#host.renderer.viewport);
        DomValue.setAttribute(this.#view.camera, 'points', points.map(({ x, y }) => x.toFixed(4) + ',' + y.toFixed(4)).join(' '));
    }

    observeMinimap() {
        // The stylesheet controls when the map is visible. The HUD never queries layout.
        const observer = new ResizeObserver(([entry]) => {
            const { width, height } = entry.contentRect;
            const visible = width > 0 && height > 0;
            if (visible === this.#view.visible) return;
            this.#view.resize(visible);
            // The SVG already has its CSS size here. Populate it before the first
            // paint instead of waiting for a second animation frame.
            if (visible) this.updateMinimap();
        });
        observer.observe(this.#host.element('minimap'));
    }

    #boardMarkup(worldMap, local, boardMap, scale, space) {
        let terrain = '';
        let labels = '';
        for (const board of local ? [local] : worldMap.boards) {
            const open = board.id <= this.#host.state.unlockedBoard;
            terrain += `<rect x="${board.x / scale}" y="${(board.y ?? 0) / scale}" width="${board.w / scale}" height="${board.h / scale}" fill="${this.#host.state.openWorld ? '#182f32' : open ? board.palette ?? '#416b50' : '#2b4d42'}" stroke="${open ? '#9cbf79' : '#56735a'}" stroke-width=".8"/>`;
            if (!boardMap) {
                const p = space.point(board.x + board.w / 2, (board.y ?? 0) + board.h / 2);
                labels += `<text x="${p.x}" y="${p.y}" fill="#c2d4a8" opacity=".45" font-size="6" text-anchor="middle" font-family="sans-serif">0${board.id + 1}</text>`;
            }
        }
        for (const bridge of local ? [] : worldMap.bridges) {
            terrain += `<rect x="${bridge.x / scale}" y="${bridge.y / scale}" width="${bridge.w / scale}" height="${bridge.h / scale}" fill="${bridge.id < this.#host.state.unlockedBoard ? '#d6b465' : '#68775a'}"/>`;
        }
        terrain += this.#terrainFog(worldMap, local, scale);
        return { terrain, labels };
    }

    #revealTerrain(snapshot) {
        if (snapshot) this.updateVisibleTerrain(snapshot.chunks);
        else if(this.#host.state.openWorld&&this.#view.discovered){
            const words=this.#host.state.openWorld.boards[getCampaignBoard(this.#host.state)].ecology.discovered;
            const key=words.join(',');
            if(key!==this.#view.discoveryKey){
                this.#view.showTerrain(key);
        const segments = this.#fogSegments(words);
                DomValue.setAttribute(this.#view.discovered,'d',segments.join(''));
            }
        }
    }

    #drawEnemies(shown, snapshot, onlinePlayers) {
        const group = this.#view.enemyGroup;
        const local = this.#host.usesBoardMinimap() && !document.body.classList.contains('map-open');
        let index = 0;
        const markEnemy = (x, y, radius, fill, opacity) => {
            let dot = group.children[index++];
            if (!dot) {
                dot = document.createElementNS(SVG_NS, 'circle');
                group.append(dot);
            }
            const p = this.#view.space.point(x, y);
            DomValue.setAttribute(dot, 'cx', p.x);
            DomValue.setAttribute(dot, 'cy', p.y);
            DomValue.setAttribute(dot, 'r', radius * this.#view.dotScale * (local ? .4 : 1));
            DomValue.setAttribute(dot, 'fill', fill);
            DomValue.setAttribute(dot, 'opacity', opacity);
        };
        this.#drawUnits(shown, snapshot, onlinePlayers, markEnemy);
        this.#drawVillages(shown, snapshot, onlinePlayers, markEnemy);
        while (group.children.length > index) group.lastElementChild.remove();
    }

    #updateCameraBox(shown, updateView, expanded, space) {
        if (!updateView || !this.#host.usesBoardMinimap() || (this.#view.pointer != null && !expanded)) return;
        {
            // Expanded drag moves the map box; closed drag freezes it.
            const box = this.#cameraBox(shown, expanded, space);
            this.#view.showBox(box);
            DomValue.setAttribute(this.#host.element('minimap'), 'viewBox', MinimapSpace.viewBox(box));
            this.updateStrongholdMarker(box, expanded);
            for (const portal of this.#host.element('minimap').querySelectorAll('[data-portal-to]'))
                DomValue.setAttribute(portal, 'r', (expanded ? 3.5 : 1.25) * this.#view.dotScale);
            const marker = this.#view.village.children;
            DomValue.setAttribute(marker[0], 'r', (expanded ? 4.5 : 2) * this.#view.dotScale);
            DomValue.setAttribute(marker[1], 'r', (expanded ? 2.5 : 1.15) * this.#view.dotScale);
        }
    }

    #resourceNodes(shown, snapshot) {
        const nodes = snapshot ? shown.nodes.filter(node => node.deposit === undefined && this.#host.sees(node))
            : this.#host.state.openWorld ?[...shown.nodes.filter(n=>n.deposit===undefined),...this.#host.state.nodes.filter(n=>n.deposit!==undefined&&CampaignNeighborhood.discovered(this.#host.state,n.x,n.y))]:shown.nodes;
        return nodes;
    }

    #terrainFog(worldMap, local, scale) {
        let terrain = '';
        if (this.#host.state.openWorld) {
            terrain += '<path id="minimap-discovered-ground" data-map-discovered fill="' + (local.palette ?? '#416b50') + '"/>';
            if (worldMap.terrainWalls?.length || worldMap.landmarks.some((item) => item.terrainKind)) {
                const walls = worldMap.terrainWalls.map(({ x, y, w, h }) =>
                    `<rect x="${x / scale}" y="${y / scale}" width="${w / scale}" height="${h / scale}"/>`);
                const rounds = worldMap.landmarks.filter((item) => item.terrainKind).map(({ x, y, r }) =>
                    `<circle cx="${x / scale}" cy="${y / scale}" r="${r / scale}"/>`);
                terrain += '<clipPath id="minimap-terrain-fog"><use href="#minimap-discovered-ground"/></clipPath>' +
                    '<g clip-path="url(#minimap-terrain-fog)" fill="#253640" stroke="#a3b4bb" stroke-width=".35">' +
                    walls.join('') + rounds.join('') + '</g>';
            }
        }
        return terrain;
    }

    #fogSegments(words) {
                const n=OPEN_WORLD.boardSize/OPEN_WORLD.fogCell, segments=[];
                for(let y=0;y<n;y++){
                    let start=-1;
                    for(let x=0;x<=n;x++){
                        const bit=y*n+x, visited=x<n&&!!(words[bit>>>5]&(1<<(bit&31)));
                        if(visited&&start<0)start=x;
                        if(!visited&&start>=0){segments.push('M'+start+' '+y+'h'+(x-start)+'v1h-'+(x-start)+'z');start=-1;}
                    }
                }
        return segments;
    }

    #drawUnits(shown, snapshot, onlinePlayers, markEnemy) {
        if (snapshot) return;
        const hostileChunks = CampaignBoards.isOpen(this.#host.state) ? new Map() : null;
        for (const unit of shown.units) {
            if (unit.hp <= 0 || unit.board > this.#host.state.unlockedBoard) continue;
            MinimapGeometry.#drawUnit(unit, shown, onlinePlayers, hostileChunks, markEnemy);
        }
        if (hostileChunks) for (const entry of hostileChunks.values())
            markEnemy(entry.x / entry.count, entry.y / entry.count, 1.5, '#dd8f85', 0.8);
    }

    #drawVillages(shown, snapshot, onlinePlayers, markEnemy) {
        const discovered = this.#host.state.openWorld ? null
            : new Set(this.#host.state.villages.filter((v) => v.discovered).map((v) => v.id));
        const stronghold = snapshot ? snapshot.stronghold : getRegionalStronghold(this.#host.state);
        for (const village of shown.villages) {
            if (this.#hiddenVillage(village, snapshot, stronghold, shown, discovered)) continue;
            const fill = onlinePlayers?.has(village.id) ? '#dd8f85' : '#f0a279';
            markEnemy(village.base.x, village.base.y, 4, fill, 1);
        }
        if (this.#host.state.openWorld && !snapshot) for (const {village} of this.#host.state.openWorld.boards[getCampaignBoard(this.#host.state)].ecology.dormantVillages) {
            if (village.id !== stronghold?.id && village.discovered && village.base.hp > 0)
                markEnemy(village.base.x,village.base.y,4,'#f0a279',.55);
        }
    }

    #hiddenVillage(village, snapshot, stronghold, shown, discovered) {
        return (snapshot && (!this.#host.sees(village.base) || snapshot.villages.some(v => v.id === village.id))) ||
            village.id === stronghold?.id || village.id === shown.localVillageId || village.base.hp <= 0 ||
            (discovered && !discovered.has(village.id));
    }

    static #countChunk(hostileChunks, unit) {
                const key = EcologyGrid.chunk(unit.x, unit.y);
                const entry = hostileChunks.get(key) ?? { x: 0, y: 0, count: 0 };
                entry.x += unit.x;
                entry.y += unit.y;
                entry.count++;
                hostileChunks.set(key, entry);
    }

    static #drawUnit(unit, shown, onlinePlayers, hostileChunks, markEnemy) {
            if (onlinePlayers?.has(unit.villageId)) {
                const fill = unit.villageId === shown.localVillageId ? '#a7dcf5' : '#dd8f85';
                markEnemy(unit.x, unit.y, 1, fill, 0.8);
                return;
            }
            if (unit.side !== 1) return;
            if (hostileChunks) {
                MinimapGeometry.#countChunk(hostileChunks, unit);
            } else {
                markEnemy(unit.x, unit.y, 1, '#dd8f85', 0.8);
            }
    }

    #cameraBox(shown, expanded, space) {
        const center = this.#host.following ? shown.base : this.#host.renderer.camera;
        if (expanded && this.#view.snapshot) return space.compact(this.#view.panCenter ?? shown.base, this.#view.span);
        if (expanded) return space.full;
        if (this.#view.snapshot) return space.compact(shown.base, this.#view.span);
        return space.compact(center, OPEN_WORLD.activeRadius * 4);
    }

}
