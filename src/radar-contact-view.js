import { DomValue } from "./game-dom.js";

import { GIANTS } from "./giants.js";
import { CONFIG } from "@game/sim";

import { ExplorationContacts } from "./exploration.js";

import { SETTLEMENT_STYLES } from "./settlement-profile.js";
import { VillageIdentity } from "./village-identity.js";

const RISK_LABELS = {
    favored: ['우세', 'Advantage'],
    even: ['접전', 'Even'],
    danger: ['위험', 'Danger'],
    extreme: ['매우 위험', 'Extreme'],
};
const forecastLabels = {
    running: ['계산 중…', 'Running…'],
    unavailable: ['계산 불가', 'Unavailable'],
    favorable: ['유리', 'Favorable'],
    uncertain: ['판단 보류', 'Inconclusive'],
    unfavorable: ['불리', 'Unfavorable'],
};

export class RadarContactView {
    #host;
    #view;
    constructor(view, host) { this.#host = host; this.#view = view; }
    styleName(point) {
        return this.#host.tr(...SETTLEMENT_STYLES[point.style].label);
    }

    compactVillageName(point, withMark = true) {
        const { identity } = point;
        if (!identity) return this.styleName(point);
        const title = identity.rivalry ? this.#host.tr('숙적 ', 'Rival ') : VillageIdentity.isChampion(identity) ? this.#host.tr('강자 ', 'Champion ') : '';
        return title + (withMark ? VillageIdentity.insignia(identity).mark + ' ' : '') + VillageIdentity.nameOf(identity, this.#host.settings.language);
    }

    villageRecord(point) {
        const { identity } = point;
        if (!identity) return '';
        const { wins, rivalry, stage } = identity;
        return [
            this.styleName(point),
            wins && this.#host.tr(`마을 ${wins}곳 격파`, `${wins} village${wins === 1 ? '' : 's'} defeated`),
            rivalry && this.#host.tr(`나를 ${rivalry}번 격파`, `Beat me ×${rivalry}`),
            stage && this.#host.tr(`확장 ${stage}회`, `Expanded ×${stage}`),
        ].filter(Boolean).join(' · ');
    }

    fieldICName(point, withMark = true) {
        return this.compactVillageName(point, withMark) + this.#host.tr(' · 전력 ', ' · STR ') + this.#host.displayForce(point.power.full) +
            ' · ' + this.#host.tr(...RISK_LABELS[point.risk]);
    }

    squadSummary(power) {
        const visible = power.roles.slice(0, 2).map(({ type, count }) => this.#host.unitName(type) + ' ' + count);
        const remaining = power.roles.length - visible.length;
        return visible.join(' · ') + (remaining ? this.#host.tr(` 외 ${remaining}종`, ` +${remaining}`) : '');
    }

    facilitySummary(point) {
        return point.facilities.slice(0, 2).map(({type, count}) => this.#host.socketLabel(type) + ' ×' + count)
            .join(' · ');
    }

    renderLayout(panel, point) {
        const key = [point.id, this.#host.settings.language, point.identity?.rivalry, point.identity?.wins,
            point.cols, point.rows, ...point.layout.map(b => b.type)].join('/');
        if (panel.dataset.layout !== key) {
            panel.dataset.layout = key;
            panel.dataset.village = point.id;
            const grid = document.createElement('div');
            grid.className = 'ic-grid';
            grid.style.setProperty('--cols', point.cols);
            grid.style.setProperty('--rows', point.rows);
            const legend = document.createElement('div');
            legend.className = 'ic-legend';
            const types = new Map();
        this.#layoutTiles(point, types, grid, legend);
            const title = document.createElement('b');
            title.textContent = (point.identity ? this.compactVillageName(point) : this.#host.tr('마을 배치', 'Village layout')) +
                ' · ' + point.cols + '×' + point.rows;
            const inspect = document.createElement('button');
            inspect.type = 'button';
            inspect.textContent = this.#host.tr('전장에서 보기', 'View on field');
            inspect.onclick = () => {
                const { stronghold, villages } = ExplorationContacts.observe(this.#host.state);
                const current = stronghold?.id === point.id ? stronghold : villages.find(v => v.id === point.id);
                if (!current?.visible) return;
                this.#host.setMapOpen(false);
                this.#host.manualCamera();
                this.#host.renderer.focus(current.x, current.y, true);
            };
            panel.replaceChildren(title, grid, legend, inspect);
        }
        panel.lastElementChild.hidden = !point.visible;
    }

    contactActivity(point) {
        const motion = point.approach;
        return [
            motion && this.#host.tr('접근 중 ', 'Closing ') + motion.from.toLocaleString() + ' → ' + motion.to.toLocaleString(),
            point.fighting && this.#host.tr('최근 교전', 'Recent combat'),
        ].filter(Boolean).join(' · ');
    }

    contactName({ kind, point }) {
        if (kind === 'village') return this.fieldICName(point, false);
        if (kind === 'pad') return this.#host.tr('ϟ 충전소', 'ϟ Charger');
        if (kind === 'threat') return point.boss
            ? '▲ ' + this.#host.tr(GIANTS[point.giant].name, GIANTS[point.giant].en) + (point.dormant ? this.#host.tr(' · 리스폰 대기', ' · Respawning') : '')
            : this.#host.tr('▲ 적 병력', '▲ Enemy forces');
        const name = point.large ? this.#host.tr('■ 대형 광맥', '■ Rich deposit') : this.#host.tr('■ 광맥', '■ Deposit');
        return name + (point.parts == null ? '' : ' · ' + Math.floor(point.parts).toLocaleString());
    }

    scoutingChange(point, before) {
        if (!before || before.layout === point.layout) return '';
        const delta = Math.round(point.power.full) - Math.round(before.power.full);
        const change = delta ? this.#host.tr('전력 ', 'STR ') + (delta > 0 ? '▲' : '▼') + this.#host.displayForce(Math.abs(delta)) : '';
        const added = (now, old, label) => {
            for (const { type, count } of now) {
                const gain = count - (old.find(item => item.type === type)?.count ?? 0);
                if (gain > 0) return label(type) + ' +' + gain;
            }
        };
        const squad = added(point.power.roles, before.power.roles, this.#host.unitName);
        const facility = added(point.facilities, before.facilities, this.#host.socketLabel);
        return [change, squad, facility].filter(Boolean).join(' · ');
    }

    showForecast(element, result) {
        element.hidden = !result;
        if (!result) {
            element.removeAttribute('data-forecast');
            DomValue.setText(element, '');
            return;
        }
        const code = result.status === 'ready' ? result.verdict : result.status;
        DomValue.setAttribute(element, 'data-forecast', code);
        DomValue.setText(element, this.#host.tr('단기 모의전 · ', 'Opening simulation · ') + this.#host.tr(...forecastLabels[code]));
    }

    contactRow(contact) {
        const row = document.createElement('div');
        row.className = 'map-contact';
        row.dataset.kind = contact.kind;
        row.dataset.key = contact.key;
        const preview = document.createElement('button');
        preview.type = 'button';
        preview.append(document.createElement('b'));
        if (contact.kind === 'village') {
            preview.append(document.createElement('span'), document.createElement('span'),
                document.createElement('em'), document.createElement('em'), document.createElement('span'),
                document.createElement('em'), document.createElement('span'));
            preview.lastElementChild.className = 'ic-record';
        }
        preview.append(document.createElement('small'));
        const go = document.createElement('button');
        go.type = 'button';
        go.dataset.contactGo = contact.kind;
        if (contact.kind === 'village') {
            const actions = document.createElement('div');
            const inspect = document.createElement('button');
            inspect.type = 'button';
            inspect.className = 'ic-preview';
            const layout = document.createElement('div');
            layout.className = 'ic-layout';
            layout.hidden = true;
            actions.append(go, inspect);
            row.append(preview, actions, layout);
        } else row.append(preview, go);
        return row;
    }

    updateContactList(radar) {
        const list = this.#host.element('contact-list');
        const selected = radar.contacts.find(c => c.key === radar.selectedKey);
        const recommended = radar.contacts.find(c => c.recommended);
        // Keep one option per budget band, plus any specific map selection.
        const choices = new Set();
        const featured = radar.contacts.filter(c => {
            const key = c.kind === 'village' ? 'village/' + c.point.rank : c.kind;
            if (choices.has(key)) return c === selected || c === recommended || c.point.approach ||
                c.point.fighting || c.point.identity?.rivalry || VillageIdentity.isChampion(c.point.identity);
            choices.add(key);
            return true;
        });
        const more = this.#host.element('contact-more');
        const extra = radar.contacts.length - featured.length;
        more.hidden = !extra;
        DomValue.setText(more, radar.showAll ? this.#host.tr('접기', 'Show less') : this.#host.tr('더 보기', 'Show more') + '  +' + extra);
        DomValue.setAttribute(more, 'aria-expanded', Boolean(radar.showAll));
        const visible = radar.showAll ? radar.contacts : featured;
        // Reuse buttons while distance and stock change. Never retarget a held tap.
        const rows = new Map(Array.from(list.children, row => [row.dataset.key, row]));
        visible.forEach((contact, index) => {
            const row = rows.get(contact.key) ?? this.contactRow(contact);
            const preview = row.firstElementChild;
            const go = row.querySelector('[data-contact-go]');
            const name = this.contactName(contact);
            const direction = contact.label + ' · ' + contact.distance.toLocaleString();
            const village = contact.kind === 'village';
            let detail = direction;
            if (village) {
        const loot = this.#renderVillage(contact, row, radar, selected, preview);
                detail += ' · ' + this.#host.tr('부품 ', 'Parts ') + loot.toLocaleString();
            }
            DomValue.setText(preview.firstElementChild, name);
            DomValue.setText(preview.lastElementChild, detail);
            DomValue.setAttribute(preview, 'aria-pressed', contact === selected);
            DomValue.setText(go, village || contact.kind === 'threat' ? this.#host.tr('진격', this.#host.EN.attack) : this.#host.tr('이동', 'Move'));
            DomValue.setAttribute(go, 'aria-label', name + ' ' + detail + ' ' + go.textContent);
            go.disabled = this.#host.scenePaused();
            if (list.children[index] !== row) list.insertBefore(row, list.children[index] ?? null);
        });
        while (list.children.length > visible.length) list.lastElementChild.remove();
        if (!selected) radar.choose(null);
        const highlighted = selected ?? recommended;
        DomValue.setAttribute(radar.selected, 'visibility', highlighted ? 'visible' : 'hidden');
        if (!highlighted) return;
        const pos = this.#view.labelPosition(highlighted.point);
        DomValue.setAttribute(radar.selected, 'cx', pos.x);
        DomValue.setAttribute(radar.selected, 'cy', pos.y);
        DomValue.setAttribute(radar.selected, 'r', (highlighted.kind === 'village' ? 13 : 5) * this.#view.dotScale);
    }

    #layoutTiles(point, types, grid, legend) {
            for (const building of point.layout) {
                const { type, col, row, cells, w, h } = building;
                const def = CONFIG.buildings[type];
                if (!types.has(type)) {
        this.#appendLegend(type, def, legend, types);
                }
                for (const tile of cells ?? [{ col: 0, row: 0 }]) {
                    const block = document.createElement('span');
                    block.style.gridColumn = (col + tile.col + 1) + ' / span ' + (cells ? 1 : w);
                    block.style.gridRow = (row + tile.row + 1) + ' / span ' + (cells ? 1 : h);
                    block.style.backgroundColor = def.color;
                    block.textContent = types.get(type);
                    grid.append(block);
                }
            }
    }

    #renderVillage(contact, row, radar, selected, preview) {
                const { power, loot, risk, identity } = contact.point;
                DomValue.setAttribute(row, 'data-risk', risk);
                const record = preview.children[7];
                record.hidden = !identity;
                if (identity) {
                    const { color, mark, tier } = VillageIdentity.insignia(identity);
                    DomValue.setAttribute(preview.firstElementChild, 'data-mark', mark);
                    preview.style.setProperty('--crest-color', color);
                    DomValue.setAttribute(preview, 'data-tier', tier);
                    DomValue.setText(record, this.villageRecord(contact.point));
                }
                DomValue.setText(preview.children[1], this.squadSummary(power) || this.#host.tr('수비대 없음', 'No squads'));
                DomValue.setText(preview.children[2], this.facilitySummary(contact.point));
                preview.children[2].hidden = !contact.point.facilities.length;
                const change = preview.children[3];
                const summary = this.scoutingChange(contact.point, radar.baselineFor(contact.point.id));
                change.hidden = !summary;
                if (summary) DomValue.setText(change, summary);
                this.showForecast(preview.children[5], radar.forecast(contact.point));
                const activity = preview.children[6];
                const pulse = this.contactActivity(contact.point);
                activity.hidden = !pulse;
                if (pulse) DomValue.setText(activity, pulse);
                const warning = preview.children[4];
                const panel = row.lastElementChild;
                panel.hidden = contact !== selected;
                if (!panel.hidden) this.renderLayout(panel, contact.point);
                const inspect = row.querySelector('.ic-preview');
                DomValue.setText(inspect, panel.hidden ? this.#host.tr('배치 보기', 'Layout') : this.#host.tr('접기', 'Hide'));
                DomValue.setAttribute(inspect, 'aria-expanded', !panel.hidden);
                const warnings = [
                    contact.point.interception && this.#host.tr('다른 마을 개입 주의', 'Other villages nearby'),
                    contact.point.artilleryWarning && this.#host.tr('곡사포에 취약', 'Vulnerable to artillery'),
                ].filter(Boolean);
                warning.hidden = !warnings.length;
                if (!warning.hidden) DomValue.setText(warning, '⚠ ' + warnings.join(' · '));
        return loot;
    }

    #appendLegend(type, def, legend, types) {
                    const name = type === 'core' ? this.#host.tr('코어', 'Core') :
                        def.squad ? this.#host.unitName(def.squad.type) : this.#host.socketLabel(type);
                    const key = document.createElement('span');
                    const code = String(types.size + 1);
                    const badge = document.createElement('b');
                    badge.textContent = code;
                    badge.style.backgroundColor = def.color;
                    key.append(badge, name);
                    legend.append(key);
                    types.set(type, code);
    }

}
