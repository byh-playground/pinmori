import { DomValue } from "./game-dom.js";
import { deterministicMath as DMath } from "./simulation-sdk.js";

import { CONFIG } from "@game/sim";

import { CampaignBoards } from "@game/board-runtime";

import { rulesOf } from "./mode-rules.js";
import { ExplorationContacts } from "./exploration.js";
import { BATTLE_HORIZON_MS } from "./battle-forecast.js";

import { VillageIdentity } from "./village-identity.js";
import { VillageNewsText, VillageIntelligence } from "./village-news.js";

import { RadarContactView } from './radar-contact-view.js';
import { RadarSignalsView } from './radar-signals-view.js';

export class RadarPresentation {
    #host;
    #view;
    #forecasts;
    #map;
    #labels;
    #signals;
    constructor(view, forecasts, host, map) { this.#host = host; this.#view = view; this.#forecasts = forecasts; this.#map = map; this.#labels = new RadarContactView(view, host); this.#signals = new RadarSignalsView(view, host, this.#labels); }
    currentRadar() {
        if (!CampaignBoards.isOpen(this.#host.state) || this.#host.state.base.hp <= 0) return null;
        return this.#host.state.buildings.find(b => b.type === 'radar' && b.progress >= 1);
    }

    radarReading(building = this.currentRadar()) {
        const scan = this.#host.state.expeditionDisplay ? this.#host.state.exploration?.reading : building?.scan;
        return scan?.boardId === this.#host.minimapBoardId() ? scan : null;
    }

    static contactKey(kind, point) {
        if (kind === 'village') return kind + '/' + point.id;
        if (kind === 'threat' && point.boss) return kind + '/habitat/' + point.habitat;
        return kind + '/' + point.x + '/' + point.y;
    }

    mapContacts(snapshot, reading, objective) {
        const contacts = [];
        const add = (kind, points) => {
            for (const point of points) {
                if (point.parts === 0) continue;
                const { label, distance } = this.#map.worldDirection(point);
                contacts.push({ kind, point, key: RadarPresentation.contactKey(kind, point), label, distance,
                    recommended: point === objective?.point });
            }
        };
        add('deposit', snapshot ? snapshot.deposits : reading?.deposits ?? []);
        // The shared map never offers a command targeting a radar-only multiplayer contact.
        if (snapshot) {
            add('pad', snapshot.pads);
            add('threat', snapshot.threats);
            add('village', snapshot.villages);
        }
        // Villages already arrive in scouting priority order. Don't bury a
        // productive deposit behind a few leftover parts from a nearer one.
        const order = { village: 0, deposit: 1, pad: 2, threat: 3 };
        const low = c => Number(Boolean(c.point.lowStock));
        return contacts.sort((a, b) => Number(b.recommended) - Number(a.recommended) ||
            order[a.kind] - order[b.kind] || low(a) - low(b) ||
            (a.kind === 'village' ? 0 : a.distance - b.distance));
    }

    updateScoutNotes(radar, snapshot, facility) {
        radar.observeScouts(snapshot, facility, () => this.#forecasts.reset());
    }

    showBoardNews(radar, snapshot) {
        const panel = this.#host.element('board-news');
        const events = snapshot && VillageIntelligence.feed(this.#host.state);
        panel.hidden = !events?.length;
        if (panel.hidden) {
            panel.open = false;
            radar.setNews(null);
            return;
        }
        if (radar.latestNews === events[0]) return;
        radar.setNews(events[0]);
        const [summary, list] = panel.children;
        DomValue.setText(summary.firstElementChild, this.#host.tr('기판 소식', 'Board news') + ' ' + events.length);
        DomValue.setText(summary.lastElementChild, VillageNewsText.format(events[0], this.#host.settings.language));
        DomValue.setAttribute(list, 'aria-label', this.#host.tr('최근 소식부터', 'Most recent first'));
        list.replaceChildren(...events.map(event => {
            const item = document.createElement('li');
            const symbol = document.createElement('b');
            const crest = VillageIdentity.insignia(event.subject);
            symbol.textContent = crest.mark;
            symbol.style.color = crest.color;
            item.append(symbol, VillageNewsText.format(event, this.#host.settings.language));
            return item;
        }));
    }

    forecastObjective(radar, snapshot, stale) {
        if (stale || !snapshot.reading || this.#host.state.status !== 'playing') {
            this.#forecasts.prune([]);
            return ExplorationContacts.objective(this.#host.state, snapshot, () => true);
        }
        const primary = ExplorationContacts.objective(this.#host.state, snapshot);
        const gate = snapshot.stronghold;
        const selected = !this.#host.element('gate-layout').hidden ? gate :
            snapshot.villages.find(point => RadarPresentation.contactKey('village', point) === radar.selectedKey);
        const top = primary.kind === 'gate' ? gate : primary.point;
        const targets = [selected, top].filter((point, index, all) =>
            point?.layout && !point.cleared && all.indexOf(point) === index);
        this.#forecasts.prune(targets.map(point => point.id));
        for (const point of targets) {
            const result = this.#forecasts.forecast(this.#host.state, point);
            if (result) radar.rememberForecast(point, result);
        }
        if (radar.forecast(top)?.verdict !== 'unfavorable') return primary;
        // A recently inspected alternative may already carry its own warning.
        // Keep that warning after closing its layout, without starting a third job.
        return ExplorationContacts.objective(this.#host.state, snapshot, point => {
            const result = radar.forecast(point) ?? this.#forecasts.forecast(this.#host.state, point, { cachedOnly: true });
            if (result?.verdict !== 'unfavorable') return false;
            radar.rememberForecast(point, result);
            return true;
        });
    }

    updateRadar(snapshot, expanded) {
        const radar = this.#view.radar;
        const facility = this.currentRadar();
        const reading = snapshot ? snapshot.reading : this.radarReading(facility);
        if (expanded && !radar.expanded) this.#host.element('map-details').scrollTop = 0;
        if (expanded && snapshot) this.updateScoutNotes(radar, snapshot, facility);
        this.#host.element('map-radar').hidden = !expanded || (!snapshot && !facility);
        const stale = reading && (this.#host.state.tick - reading.tick) * CONFIG.timing.simulationStepMs >=
            CONFIG.buildings.radar.scanIntervalMs;
        this.#signalState(radar, snapshot, expanded, facility, reading, stale);
        radar.clearForecasts();
        if (this.#host.element('map-radar').hidden) {
            radar.hide();
            DomValue.setAttribute(radar.selected, 'visibility', 'hidden');
            return;
        }
        // Preserve order while the map is open, even as the village and enemies move.
        this.showBoardNews(radar, snapshot);
        radar.setObjective(snapshot && this.forecastObjective(radar, snapshot, stale));
        this.#comparison(radar, snapshot);
        const previous = new Map(radar.contacts.map((c, i) => [c.key, i]));
        const rank = c => previous.get(c.key) ?? previous.size;
        radar.list(this.mapContacts(snapshot, reading, radar.objective).sort((a, b) => rank(a) - rank(b)));
        this.#contactStatus(radar, facility, reading, stale, snapshot);
        this.#labels.updateContactList(radar);
    }

    selectMapContact(event) {
        const radar = this.#view.radar;
        if (!radar || !document.body.classList.contains('map-open')) return false;
        const matrix = this.#host.element('minimap').getScreenCTM();
        if (!matrix) return false;
        const ic = event.target.closest('[data-field-ic]');
        let closest = 12;
        let selected = null;
        for (const contact of radar.contacts) {
            if (ic) {
                if (contact.key !== 'village/' + ic.dataset.fieldIc) continue;
                selected = contact;
                break;
            }
            const pos = this.#view.labelPosition(contact.point);
            const p = new DOMPoint(pos.x, pos.y).matrixTransform(matrix);
            const gap = DMath.hypot(p.x - event.clientX, p.y - event.clientY);
            if (gap < closest) { closest = gap; selected = contact; }
        }
        if (!selected) return false;
        radar.choose(selected.key);
        if (selected.kind === 'deposit') this.#host.trackExpeditionGoal('deposit', selected.point);
        radar.collapse();
        this.#host.element('gate-layout').hidden = true;
        this.#map.updateMinimap();
        this.#host.element('contact-list').querySelector('button[aria-pressed="true"]')
            ?.closest('.map-contact').scrollIntoView({ block: 'nearest' });
        return true;
    }

    activateMapContact(event) {
        const row = event.target.closest('.map-contact');
        const radar = this.#view.radar;
        if (!row || !radar || event.target.closest('.ic-layout') ||
            this.#view.source !== this.#host.state || this.#view.board !== this.#host.minimapBoardId()) return;
        // Re-check the live view: a radar can be dismantled and contacts can leave sight mid-tap.
        const snapshot = this.#host.state.openWorld && rulesOf(this.#host.state).localRadar ? ExplorationContacts.observe(this.#host.state) : null;
        const contact = this.mapContacts(snapshot, this.radarReading()).find(c => c.key === row.dataset.key);
        if (!contact) return this.#map.updateMinimap();
        if (!event.target.closest('[data-contact-go]')) {
            radar.toggleContact(contact.key);
            if (contact.kind === 'deposit' && radar.selectedKey) this.#host.trackExpeditionGoal('deposit', contact.point);
            this.#host.element('gate-layout').hidden = true;
            this.#map.updateMinimap();
            if (contact.kind === 'village' && radar.selectedKey) row.scrollIntoView({ block: 'nearest' });
            return;
        }
        if (this.#host.scenePaused()) return;
        const { point, kind } = contact;
        if (kind === 'village') return this.#map.advanceOnVillage(point, point.visible);
        if (kind === 'deposit') return this.#map.moveToDeposit(point);
        this.#map.goToFieldPoint(kind === 'threat' ? 'attack' : 'move', point);
    }
    styleName(...args) { return this.#labels.styleName(...args); }
    compactVillageName(...args) { return this.#labels.compactVillageName(...args); }
    villageRecord(...args) { return this.#labels.villageRecord(...args); }
    fieldICName(...args) { return this.#labels.fieldICName(...args); }
    squadSummary(...args) { return this.#labels.squadSummary(...args); }
    facilitySummary(...args) { return this.#labels.facilitySummary(...args); }
    renderLayout(...args) { return this.#labels.renderLayout(...args); }
    contactActivity(...args) { return this.#labels.contactActivity(...args); }
    contactName(...args) { return this.#labels.contactName(...args); }
    scoutingChange(...args) { return this.#labels.scoutingChange(...args); }
    showForecast(...args) { return this.#labels.showForecast(...args); }
    contactRow(...args) { return this.#labels.contactRow(...args); }
    updateContactList(...args) { return this.#labels.updateContactList(...args); }
    drawFieldVillages(...args) { return this.#signals.drawFieldVillages(...args); }
    drawRadarSignals(...args) { return this.#signals.drawRadarSignals(...args); }
    drawRadarWave(...args) { return this.#signals.drawRadarWave(...args); }
    #signalState(radar, snapshot, expanded, facility, reading, stale) {
        // Placement hides the map. Present the first paid return when the player can
        // actually see both surfaces, even if construction finished several scans ago.
        if (this.#host.state === this.#host.campaign && this.#host.screenSession.screen === 'play' && this.#view.visible)
            this.#view.observeFirstScan(facility, reading, stale, this.#host.state.elapsedMs, CONFIG.buildings.radar.scanIntervalMs);
        this.#host.element('minimap').classList.toggle('first-scan', this.#host.state === this.#host.campaign && this.#view.firstScan?.startedMs != null);
        DomValue.setAttribute(radar.layer, 'visibility', snapshot || reading ? 'visible' : 'hidden');
        DomValue.setAttribute(radar.layer, 'opacity', stale ? 0.55 : 1);
        DomValue.setAttribute(radar.villages, 'opacity', stale ? 0.55 : 1);
        DomValue.setAttribute(radar.range, 'visibility', reading ? 'visible' : 'hidden');
        if (!reading) DomValue.setAttribute(radar.wave, 'visibility', 'hidden');
        if (snapshot || reading !== radar.reading || expanded !== radar.expanded) {
            this.#signals.drawRadarSignals(radar, snapshot, reading, expanded);
        }
    }

    #comparison(radar, snapshot) {
        const goal = radar.objective?.kind;
        DomValue.setAttribute(this.#host.element('map-details'), 'data-goal', goal ?? '');
        const comparison = this.#host.element('radar-comparison');
        comparison.hidden = !snapshot || (!snapshot.villages.length && !snapshot.stronghold?.power && goal !== 'build');
        if (!comparison.hidden) {
            const own = this.#host.displayForce(snapshot.power.current);
            const message = this.#host.tr(`내 전투력 ${own} · 적은 충원 완료 기준`,
                `My strength ${own} · Enemies at full strength`);
            const seconds = BATTLE_HORIZON_MS / 1000;
            const caveat = radar.forecastCount
                ? this.#host.tr(`\n평지 최대 ${seconds}초 · 추가 건설·수리 명령 제외`,
                    `\nUp to ${seconds}s on open ground · no build or repair orders`) : '';
            DomValue.setText(comparison, message + caveat);
        }
    }

    #contactStatus(radar, facility, reading, stale, snapshot) {
        const status = !facility ? this.#host.tr('현재 시야', 'In sight')
            : !reading ? this.#host.tr('탐지 대기', 'Waiting')
            : stale ? this.#host.tr('지난 탐지', 'Last scan') : this.#host.tr('레이더', 'Radar');
        DomValue.setText(this.#host.element('radar-radius'), status + ' · ' + radar.contacts.length);
        this.#threatStatus(facility, reading, stale, snapshot);
    }

    #threatStatus(facility, reading, stale, snapshot) {
        const element = this.#host.element('radar-threat');
        let label;
        if (!facility) label = this.#host.tr('레이더 미설치', 'No radar installed');
        else if (!reading) label = this.#host.tr('필요 전류 ', 'Power needed ') + CONFIG.buildings.radar.energyPerScan;
        else if (stale) label = this.#host.tr('전류 부족', 'Low power');
        else if (!snapshot && reading.threats.length) label = this.#host.tr('적 신호 ', 'Threats ') + reading.threats.length;
        else if (snapshot?.villages.some(v => v.approach || v.fighting))
            label = this.#host.tr('! 접근 중 · × 최근 교전', '! Closing · × Recent combat');
        else label = this.#host.tr('지도에서 선택', 'Tap a marker');
        DomValue.setText(element, label);
    }

}
