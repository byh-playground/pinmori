import { DomValue } from "./game-dom.js";
import { deterministicMath as DMath } from "./simulation-sdk.js";

import { CONFIG, salvageStagingPoint, getCampaignBoard, getPortalTravel, getWorldMap } from "@game/sim";

import { CampaignNeighborhood } from "@game/board-runtime";

import { WORLD_ROSTERS } from "@game/content";

import { rulesOf } from "./mode-rules.js";
import { ExplorationContacts } from "./exploration.js";

import { MinimapGeometry } from './minimap-geometry.js';
import { RadarPresentation } from './radar-presentation.js';

export class MinimapPanel {
    #host;
    #view;
    #radar;
    #geometry;
    constructor(view, forecasts, host) { this.#host = host; this.#view = view; this.#radar = new RadarPresentation(view, forecasts, host, this); this.#geometry = new MinimapGeometry(view, forecasts, host, this); }
    get radar() { return this.#radar; }
    chooseMapPortal(portals) {
        const travel = getPortalTravel(this.#host.state);
        const chosen = portals.find((p) => p.to === (travel?.to ?? this.#view.selectedTo));
        if (chosen) return chosen;
        const rank = (p) => this.#host.state.openedRegions.includes(p.to) ? 1 : 0;
        return [...portals].sort((a,b) => rank(a)-rank(b) ||
            DMath.hypot(a.x-this.#host.state.base.x,a.y-this.#host.state.base.y)-DMath.hypot(b.x-this.#host.state.base.x,b.y-this.#host.state.base.y) || a.to-b.to)[0];
    }

    worldDirection(portal) {
        const from = this.#host.renderer.worldToScreen(this.#host.state.base.x, this.#host.state.base.y);
        const to = this.#host.renderer.worldToScreen(portal.x, portal.y);
        const dx = to.x-from.x, dy = to.y-from.y;
        const degrees = Math.atan2(dx,-dy)*180/Math.PI;
        const labels = this.#host.settings.language === 'en'
            ? ['N','NE','E','SE','S','SW','W','NW'] : ['↑ 북','↗ 북동','→ 동','↘ 남동','↓ 남','↙ 남서','← 서','↖ 북서'];
        return { degrees, label: labels[(Math.round(degrees/45)+8)%8],
            distance: Math.round(Math.hypot(portal.x-this.#host.state.base.x,portal.y-this.#host.state.base.y)) };
    }

    strongholdLabel(target) {
        return this.#host.tr(target.name, this.#host.boardName(CONFIG.boards[target.boardId]) + ' stronghold');
    }

    updateStrongholdControls() {
        const target = this.#host.state && ExplorationContacts.observe(this.#host.state).stronghold;
        const button = this.#host.element('map-stronghold');
        const campaignPlay = this.#host.screenSession.screen === 'play' && Boolean(target);
        button.hidden = !campaignPlay;
        const advance = this.#host.element('map-advance');
        advance.hidden = !campaignPlay || target.cleared || !rulesOf(this.#host.state).localRadar;
        if (!advance.hidden) DomValue.setText(advance, this.#host.tr('진격', this.#host.EN.attack));
        if (!campaignPlay || !this.#host.renderer) {
            this.#host.element('gate-layout').hidden = true;
            return;
        }
        const { name, layout } = this.#strongholdAnalysis(target, button);
        const direction = this.worldDirection(target);
        const status = target.cleared ? this.#host.tr('격파 완료', 'Defeated') : direction.label + ' · ' + direction.distance.toLocaleString();
        const inspect = target.layout ? layout.hidden ? this.#host.tr(' · 배치 보기', ' · Layout') : this.#host.tr(' · 접기', ' · Hide') : '';
        const tracked = rulesOf(this.#host.state).localRadar && this.#host.expeditionGoal().kind === 'gate';
        DomValue.setAttribute(button, 'data-tracked', tracked);
        if (this.#view.stronghold) DomValue.setAttribute(this.#view.stronghold, 'data-tracked', tracked);
        DomValue.setText(this.#host.element('map-stronghold-name'), '◆ ' + name + inspect);
        DomValue.setText(this.#host.element('map-stronghold-status'), target.cleared ? status : status + ' · ' + this.#host.gateReward(target));
        DomValue.setAttribute(button, 'data-cleared', target.cleared);
    }

    advanceOnGate() {
        const target = ExplorationContacts.observe(this.#host.state).stronghold;
        if (!target || target.cleared || !rulesOf(this.#host.state).localRadar) return;
        this.advanceOnVillage(target, this.#host.sees(target));
    }

    advanceOnVillage(target, visible) {
        if (this.#host.scenePaused()) return this.#host.toast(this.#host.tr('원정을 계속한 뒤 진격하세요.', 'Resume first to advance.'), true);
        if (!this.#host.state.units.some(u => u.villageId === (this.#host.state.id ?? 0) && u.hp > 0 && u.type !== 'worker'))
            return this.#host.toast(this.#host.tr('병영을 짓고 충원을 기다리세요.', 'Build barracks and wait for reinforcements.'), true);
        this.#host.setMapOpen(false);
        this.#host.selectCommand('attack');
        this.#host.issue({ type: 'attack', x: target.x, y: target.y, targetId: visible ? target.id : null });
        this.#host.watchBattle(target);
    }

    previewStronghold() {
        const target = ExplorationContacts.observe(this.#host.state).stronghold;
        if (!target) return;
        if (!target.cleared) this.#host.trackExpeditionGoal('gate', target);
        if (target.layout) {
            const panel = this.#host.element('gate-layout');
            panel.hidden = !panel.hidden;
            if (!panel.hidden) {
                this.#view.radar.choose(null);
                this.#radar.renderLayout(panel, target);
            }
            this.#geometry.updateMinimap();
            if (!panel.hidden) panel.scrollIntoView({ block: 'nearest' });
            return;
        }
        this.#host.manualCamera();
        if (CampaignNeighborhood.discovered(this.#host.state, target.x, target.y)) this.#host.renderer.focus(target.x, target.y, true);
        else this.#host.focusVillage();
        this.#geometry.updateMinimapPose(this.#host.displayedWorld(), true);
    }

    previewMapPortal(to) {
        const portal = ExplorationContacts.observe(this.#host.state).portals.find((p) => p.to === to);
        if (!portal) return;
        this.#view.choosePortal(to);
        if (!portal.locked) this.#host.trackExpeditionGoal('portal', portal);
        this.#host.manualCamera();
        if (CampaignNeighborhood.discovered(this.#host.state, portal.x, portal.y)) this.#host.renderer.focus(portal.x, portal.y, true);
        else this.#host.focusVillage();
        this.#geometry.updateMinimapPose(this.#host.displayedWorld(), true);
        this.updateMapPortalControls();
    }

    travelToPortal(to) {
        if (!this.#host.state?.openWorld || !ExplorationContacts.observe(this.#host.state).portals.some((p) => p.to === to && !p.locked)) return;
        if (this.#host.scenePaused()) {
            this.#host.toast(this.#host.tr('원정을 계속한 뒤 이동하세요.', 'Resume the expedition before travelling.'), true);
            return;
        }
        if (this.#host.screenSession.screen !== 'play') this.#host.screenSession.closeToPlay(this.#host.state?.mode);
        this.#host.setMapOpen(false);
        this.#host.resumeCamera();
        this.#host.issue({type:'portal',to});
    }

    updateMapPortalControls() {
        if (!this.#host.state?.openWorld || this.#host.screenSession.screen !== 'play' || !this.#host.renderer ||
            !document.body.classList.contains('map-open')) return;
        const { portals, lastVictory } = ExplorationContacts.observe(this.#host.state);
        this.#showLastVictory(lastVictory);
        const travel = getPortalTravel(this.#host.state);
        this.#view.visitPortals(this.#host.state, getCampaignBoard(this.#host.state));
        const selected = this.chooseMapPortal(portals);
        const panel = this.#host.element('map-portal-controls');
        panel.hidden = false;
        for (const [id,value] of [['map-legend-self',this.#host.tr('아군','Allies')],['map-legend-portal',this.#host.tr('포털','Portal')],['map-legend-enemy',this.#host.tr('적 병력·마을','Enemy forces')],['map-legend-resource',this.#host.tr('광맥','Deposit')],['map-legend-boss',this.#host.tr('보스 서식지','Boss habitat')],['map-legend-gate',this.#host.tr('관문 마을','Gate stronghold')],['map-connected-heading',portals.length ? this.#host.tr('연결된 기판','Connected boards') : this.#host.tr('주변에 포털 없음','No portal in range')],['map-home',this.#host.tr('내 위치','My location')]]) DomValue.setText(this.#host.element(id),value);
        const list = this.#portalRows(portals);
        this.#updatePortalRows(list, portals, travel, selected);
        for (const marker of this.#host.element('minimap').querySelectorAll('[data-portal-to]')) {
            const chosen = Number(marker.dataset.portalTo)===selected?.to;
            DomValue.setAttribute(marker,'stroke',chosen?'#fff1aa':'#edfaff');
            DomValue.setAttribute(marker,'stroke-width',chosen?'1.4':'.7');
        }
    }

    goToFieldPoint(type, point) {
        this.#host.setMapOpen(false);
        this.#host.selectCommand(type);
        this.#host.resumeCamera();
        this.#host.issue({ type, x: point.x, y: point.y });
    }

    moveToDeposit(point) {
        if (this.#host.scenePaused()) return this.#host.toast(this.#host.tr('원정을 계속한 뒤 이동하세요.', 'Resume before moving.'), true);
        const approach = this.#host.getSalvageApproach(this.#host.state, { ...point, force: 1, parts: point.parts ?? 1 });
        if (approach?.point === null) return this.#host.toast(this.#host.tr('이미 채굴 범위 안이에요.', 'The deposit is already within reach.'));
        this.#host.trackExpeditionGoal('deposit', point);
        // Worker observation may not have returned yet. Never park over the ore.
        const destination = approach?.point ?? salvageStagingPoint(this.#host.state.base, point);
        if (this.#host.state.openWorld && rulesOf(this.#host.state).localRadar && this.#host.fieldObjectives.tracked?.kind === 'deposit') {
            this.#host.fieldObjectives.aimDeposit(destination);
        }
        this.goToFieldPoint('move', destination);
    }

    styleName(...args) { return this.#radar.styleName(...args); }

    compactVillageName(...args) { return this.#radar.compactVillageName(...args); }

    villageRecord(...args) { return this.#radar.villageRecord(...args); }

    renderLayout(...args) { return this.#radar.renderLayout(...args); }

    updateContactList(...args) { return this.#radar.updateContactList(...args); }

    selectMapContact(...args) { return this.#radar.selectMapContact(...args); }

    activateMapContact(...args) { return this.#radar.activateMapContact(...args); }
    buildMinimap(...args) { return this.#geometry.buildMinimap(...args); }
    updateVisibleTerrain(...args) { return this.#geometry.updateVisibleTerrain(...args); }
    updatePortalMarkers(...args) { return this.#geometry.updatePortalMarkers(...args); }
    discoverMapResources(...args) { return this.#geometry.discoverMapResources(...args); }
    drawMinimapResources(...args) { return this.#geometry.drawMinimapResources(...args); }
    updateMinimap(...args) { return this.#geometry.updateMinimap(...args); }
    updateStrongholdMarker(...args) { return this.#geometry.updateStrongholdMarker(...args); }
    updateMinimapPose(...args) { return this.#geometry.updateMinimapPose(...args); }
    observeMinimap(...args) { return this.#geometry.observeMinimap(...args); }
    #strongholdAnalysis(target, button) {
        const name = this.strongholdLabel(target);
        const analysis = this.#host.element('map-stronghold-info');
        const layout = this.#host.element('gate-layout');
        analysis.hidden = !target.power;
        if (target.power) {
            const summary = [this.#radar.fieldICName(target), this.#radar.squadSummary(target.power), this.#radar.facilitySummary(target), this.#radar.contactActivity(target),
                target.interception && this.#host.tr('⚠ 다른 마을 개입 주의', '⚠ Other villages nearby')];
            DomValue.setText(analysis, summary.filter(Boolean).join(' · '));
        }
        this.#radar.showForecast(this.#host.element('gate-forecast'), target.power && this.#view.radar?.forecast(target));
        if (!target.layout || layout.dataset.village !== String(target.id)) layout.hidden = true;
        if (!layout.hidden) this.#radar.renderLayout(layout, target);
        DomValue.setAttribute(button, 'aria-expanded', !layout.hidden);
        return { name, layout };
    }

    #showLastVictory(lastVictory) {
        const archive = this.#host.element('last-victory');
        const layout = this.#host.element('victory-layout');
        archive.hidden = !lastVictory;
        if (!lastVictory || layout.dataset.village !== String(lastVictory.id)) layout.hidden = true;
        if (lastVictory) {
            const label = lastVictory.stronghold ? this.strongholdLabel(lastVictory) : this.#radar.compactVillageName(lastVictory);
            DomValue.setText(archive, this.#host.tr('최근 격파 설계도 · ', 'Last defeated · ') + label);
            DomValue.setAttribute(archive, 'aria-expanded', !layout.hidden);
            if (!layout.hidden) this.#radar.renderLayout(layout, lastVictory);
        }
    }

    #portalRows(portals) {
        const key = [this.#view.portalBoard,this.#host.settings.language,portals.map(p=>p.to+':'+p.locked).join(',')].join('/');
        const list = this.#host.element('map-portal-list');
        if (this.#view.portalKey !== key) {
            this.#view.showPortalList(key);
            list.replaceChildren(...portals.map((p) => {
                const row = document.createElement('div');
                row.className = 'map-portal-row';
                row.dataset.to = p.to;
                const preview = document.createElement('button');
                preview.className = 'map-portal-preview';
                preview.dataset.portalPreview = p.to;
                const name = document.createElement('b');
                name.textContent = this.#host.boardName(CONFIG.boards[p.to]);
                const details = document.createElement('small');
                preview.append(name,details);
                const go = document.createElement('button');
                go.className = 'map-portal-go';
                go.dataset.portalGo = p.to;
                row.append(preview,go);
                return row;
            }));
        }
        return list;
    }

    #updatePortalRows(list, portals, travel, selected) {
        for (const row of list.children) {
            const portal = portals.find((p)=>p.to===Number(row.dataset.to));
            if (!portal) continue;
            const d = this.worldDirection(portal);
            const moving = travel?.to === portal.to;
            const chosen = selected?.to === portal.to;
            row.dataset.selected = String(chosen);
            const roster = portal.to === this.#view.selectedTo ? ' · ' + WORLD_ROSTERS[portal.to].map(this.#host.unitName).join(' / ') : '';
            DomValue.setText(row.firstElementChild.lastElementChild, d.label+' · '+d.distance.toLocaleString()+
                (this.#host.state.openedRegions.includes(portal.to)?' · '+this.#host.tr('방문','Visited'):'') + roster);
            const go = row.lastElementChild;
        this.#portalMoveLabel(go, moving, travel);
            go.disabled = portal.locked || (moving && !travel.held);
            DomValue.setAttribute(go,'aria-label',this.#host.boardName(CONFIG.boards[portal.to])+' '+go.textContent);
        }
    }

    #portalMoveLabel(go, moving, travel) {
            DomValue.setText(go, moving && travel.held ? this.#host.tr('계속 이동', 'Resume') :
                moving ? (travel.waiting?this.#host.tr('대기 중','Waiting'):this.#host.tr('이동 중','Travelling')) : this.#host.tr('이동','Go'));
    }

    #panMap(mapElement, event) {
        // Construction keeps the village framing fixed, minimap included.
        if (this.#host.screenSession.screen === 'build') return;
        const matrix = mapElement.getScreenCTM();
        if (!matrix || !this.#view.space || this.#view.source !== this.#host.state ||
            this.#view.board !== this.#host.minimapBoardId()) return;
        const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
        const box = mapElement.viewBox.baseVal;
        // Letterboxed margins and the empty corners of the projected board are not world positions.
        if (point.x < box.x || point.x > box.x + box.width ||
            point.y < box.y || point.y > box.y + box.height) return;
        const world = this.#view.space.world(point.x, point.y);
        if (!this.#view.space.contains(world)) return;
        const map = getWorldMap(this.#host.state);
        const target = MinimapPanel.#clampPoint(world, map);
        this.#host.renderer.focus(target.x, target.y, true);
        if (document.body.classList.contains('map-open')) this.#view.movePan(target);
        this.#host.manualCamera();
        this.updateMinimapPose(this.#host.displayedWorld(), true);
    }

    bindInput() {
        const mapElement = this.#host.element('minimap');
        mapElement.onclick = (event) => {
            // A drag that already panned the camera must not also select a
            // contact or jump again on release.
            if (this.#view.consumeDrag()) return;
            const portal = event.target.closest('[data-portal-to]');
            if (this.#host.state.openWorld && event.target.closest('[data-map-stronghold]')) this.previewStronghold();
            else if (this.#host.state.openWorld && portal) this.previewMapPortal(Number(portal.dataset.portalTo));
            else if (!this.selectMapContact(event)) this.#panMap(mapElement, event);
        };
        // Closed minimap drag pans field camera; expanded map drag pans only
        // its view center at the current zoom. A tap still jumps the camera.
        // Pointer capture keeps the drag on the map so it never leaks into
        // field orders or page scroll; touch-action:none covers touch.
        mapElement.onpointerdown = (event) => {
            // Markers included: a tap on one still previews via click, a drag
            // starting on one still pans (the release click is suppressed).
            if (!this.#host.usesBoardMinimap() || this.#host.screenSession.screen === 'build' || event.button !== 0) return;
            const expanded = document.body.classList.contains('map-open');
            const shown = this.#host.displayedWorld();
            this.#view.beginDrag(event.pointerId, event.clientX, event.clientY,
                expanded && shown?.base ? { ...(this.#view.panCenter ?? shown.base) } : null);
            // Mouse clicks target the capture owner. Keep the pressed landmark
            // as that owner so a tap previews it and drags still bubble to the map.
            const marker = event.target.closest('[data-map-stronghold], [data-portal-to]');
            (marker ?? mapElement).setPointerCapture(event.pointerId);
            event.preventDefault();
        };
        mapElement.onpointermove = (event) => {
            if (!this.#view.dragTo(event.pointerId, event.clientX, event.clientY)) return;
            if (!document.body.classList.contains('map-open') || !this.#view.panStart) {
                this.#panMap(mapElement, event);
                return;
            }
            this.#panExpanded(mapElement, event);
        };
        mapElement.onpointerup = mapElement.onpointercancel = (event) => {
            if (!this.#view.endDrag(event.pointerId)) return;
            // The viewBox was frozen during the drag; recenter on the camera now.
            this.updateMinimapPose(this.#host.displayedWorld(), true);
        };
    }

    static #clampPoint(world, map) {
        return {
            x: Math.min(map.width, Math.max(0, world.x)),
            y: Math.min(map.height, Math.max(0, world.y)),
        };
    }

    #panExpanded(mapElement, event) {
        // Grab-the-world pan: content follows the pointer, so the center
        // moves opposite its delta with the same map zoom.
        const rect = mapElement.getBoundingClientRect();
        const box = mapElement.viewBox.baseVal;
        const scale = Math.min(rect.width / box.width, rect.height / box.height);
        if (!(scale > 0) || !this.#view.space) return;
        const start = this.#view.space.point(this.#view.panStart.x, this.#view.panStart.y);
        const point = {
            x: start.x - (event.clientX - this.#view.dragStart.x) / scale,
            y: start.y - (event.clientY - this.#view.dragStart.y) / scale,
        };
        const world = this.#view.space.world(point.x, point.y);
        this.#view.movePan(MinimapPanel.#clampPoint(world, getWorldMap(this.#host.state)));
        this.updateMinimapPose(this.#host.displayedWorld(), true);
    }

    resetPan() { this.#view.resetPan(); }

    home() {
        this.resetPan();
        this.#host.focusVillage();
        this.updateMinimap();
    }

}
