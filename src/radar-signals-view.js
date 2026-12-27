import { DomValue } from "./game-dom.js";

import { CONFIG } from "@game/sim";

import { VillageIdentity } from "./village-identity.js";

const SVG_NS = 'http://www.w3.org/2000/svg';

export class RadarSignalsView {
    #host;
    #view;
    #labels;
    constructor(view, host, labels) { this.#host = host; this.#view = view; this.#labels = labels; }
    drawFieldVillages(layer, villages, expanded) {
        const size = this.#view.dotScale * (expanded ? 1 : 0.4);
        const used = [];
        const box = expanded && (this.#view.box ?? this.#view.space.full);
        const sorted = expanded ? [...villages].sort((a, b) => a.id - b.id) : villages;
        sorted.forEach((point, i) => {
            let marker = layer.children[i];
            if (!marker) {
                marker = document.createElementNS(SVG_NS, 'g');
                marker.innerHTML = `
                    <title></title>
                    <path fill="var(--signal)" stroke="#123c40" stroke-width=".8"/>
                    <text text-anchor="middle" font-size="9" font-weight="900" fill="#fff" stroke="#781f32" stroke-width="2.5" paint-order="stroke"></text>
                    <text text-anchor="middle" x="-9" y="-4" font-size="8" font-weight="900" stroke="#102f35" stroke-width="2.5" paint-order="stroke"></text>
                    <text text-anchor="middle" y="3.75" fill="#102f35" font-size="7.5" font-weight="800"></text>
                    <path stroke="#fff" stroke-width="0.9" fill="none" pointer-events="none"/>`;
                layer.append(marker);
            }
            const origin = this.#view.space.point(point.x, point.y);
            const pos = this.#view.placeLabel(point, origin, size, box, used);
            const dx = (origin.x - pos.x) / size, dy = (origin.y - pos.y) / size;
            const length = Math.hypot(dx, dy);
            DomValue.setAttribute(marker.children[5], 'd', length > 10
                ? `M${dx * 10 / length} ${dy * 10 / length}L${dx} ${dy}` : '');
            DomValue.setAttribute(marker, 'transform', `translate(${pos.x} ${pos.y}) scale(${size})`);
            DomValue.setAttribute(marker, 'data-field-ic', point.id);
            DomValue.setAttribute(marker, 'data-risk', point.risk);
            DomValue.setText(marker.firstElementChild, [this.#labels.fieldICName(point), this.#labels.villageRecord(point), this.#labels.contactActivity(point)].filter(Boolean).join(' · '));
            const crest = expanded && point.identity && VillageIdentity.insignia(point.identity);
            DomValue.setText(marker.children[3], crest ? crest.mark : '');
            if (crest) DomValue.setAttribute(marker.children[3], 'fill', crest.color);
            const badge = marker.children[2];
            DomValue.setAttribute(badge, 'x', expanded ? 10 : 5);
            DomValue.setAttribute(badge, 'y', expanded ? -4 : -1);
            DomValue.setText(badge, point.approach ? '!' : point.fighting ? '×' : '');
            DomValue.setAttribute(marker.children[1], 'd', expanded
                ? 'M-10 -4 L0 -9 L10 -4 V7 H-10 Z'
                : 'M-4 -1 L0 -5 L4 -1 V4 H-4 Z');
            DomValue.setText(marker.children[4], expanded ? Math.round(point.power.full) : '');
        });
        while (layer.children.length > villages.length) layer.lastElementChild.remove();
    }

    drawRadarSignals(radar, snapshot, reading, expanded) {
        const { space, scale, dotScale } = this.#view;
        const size = dotScale * (expanded ? 1 : 0.4);
        const radii = { vein: 1.9, rich: 2.6, pad: 3, village: 3, threat: 2.1, boss: 5 };
        const symbol = ({ x, y }, marker) => {
            const point = space.point(x, y);
            const r = radii[marker] * size;
            if (marker === 'pad')
                return `M${point.x} ${point.y}m${-r} 0a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
            if (marker === 'vein' || marker === 'rich')
                return `M${point.x - r} ${point.y - r}h${2 * r}v${2 * r}h${-2 * r}Z`;
            if (marker === 'village')
                return `M${point.x} ${point.y - r}l${r} ${r}v${r}h${-2 * r}v${-r}Z`;
            return `M${point.x} ${point.y - r}l${r} ${2 * r}h${-2 * r}Z`;
        };
        const path = (tag, points, marker) => DomValue.setAttribute(
            radar.layer.querySelector('[data-scan-' + tag + ']'),
            'd', points.map(point => symbol(point, marker)).join(''),
        );
        radar.observeSignals(reading, expanded);
        if (!snapshot && !reading) return;
        const { deposits, threats } = snapshot ?? reading;
        path('deposits', deposits.filter(p => !p.large && p.parts !== 0), 'vein');
        path('rich', deposits.filter(p => p.large && p.parts !== 0), 'rich');
        path('pads', snapshot?.pads ?? [], 'pad');
        path('villages', snapshot ? [] : reading?.villages ?? [], 'village');
        if (snapshot) this.drawFieldVillages(radar.villages, snapshot.villages, expanded);
        path('alerts', threats.filter(t => !t.boss), 'threat');
        path('bosses', threats.filter(t => t.boss && !t.dormant), 'boss');
        path('bosses-dormant', threats.filter(t => t.boss && t.dormant), 'boss');
        if (!reading) return;
        for (const ring of [radar.range, radar.wave]) {
            DomValue.setAttribute(ring, 'cx', reading.x / scale);
            DomValue.setAttribute(ring, 'cy', reading.y / scale);
        }
        DomValue.setAttribute(radar.range, 'r', CONFIG.buildings.radar.scanRadius / scale);
    }

    drawRadarWave(shown) {
        const radar = this.#view.radar;
        if (!radar?.reading) return;
        const period = CONFIG.buildings.radar.scanIntervalMs;
        const start = this.#host.state === this.#host.campaign ? this.#view.firstScan?.startedMs : null;
        const age = shown.elapsedMs - (start ?? radar.reading.tick * CONFIG.timing.simulationStepMs);
        const progress = age / (period / 2);
        if (this.#host.settings.reducedMotion || progress < 0 || progress >= 1) {
            DomValue.setAttribute(radar.wave, 'visibility', 'hidden');
            return;
        }
        DomValue.setAttribute(radar.wave, 'visibility', 'visible');
        DomValue.setAttribute(radar.wave, 'r', progress * CONFIG.buildings.radar.scanRadius / this.#view.scale);
        DomValue.setAttribute(radar.wave, 'opacity', 1 - progress);
    }

}
