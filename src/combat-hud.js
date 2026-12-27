import { battleReports, getCombatAlert } from '@game/sim';

class EncounterText {
    static number(value) { return Math.round(value).toLocaleString(); }
    static outcome(fight, tr) {
        if (fight.defeat) return tr('패배', 'Defeat');
        if (fight.drop && fight.identity?.rivalry) return tr('복수 성공', 'Avenged');
        return fight.drop ? tr('격파', 'Cleared') : tr('교전 종료', 'Disengaged');
    }
    static summary(fight, tr) {
        const loss = tr(`손실 ${fight.lost}`, `${fight.lost} lost`);
        const drop = EncounterText.number(fight.drop || 0);
        const damage = EncounterText.number(fight.coreDamage);
        return loss + ' · ' + (fight.drop
            ? tr(`부품 ${drop} 드롭`, `${drop} parts dropped`)
            : tr(`적 코어 피해 ${damage}`, `${damage} core damage`));
    }
}

export class CombatHud {
    #document; #controls;
    constructor(document) { this.#document = document; }
    static #summaryMs = 10000;
    #mount(issue) {
        const strip = this.#document.createElement('div');
        strip.id = 'escort-alert';
        const status = this.#document.createElement('span');
        status.setAttribute('role', 'status');
        const resume = this.#document.createElement('button');
        resume.type = 'button';
        resume.addEventListener('click', () => issue({ type: 'portal', to: Number(resume.value) }));
        strip.append(status, resume);
        const result = this.#document.createElement('button');
        result.id = 'encounter-result';
        result.type = 'button';
        result.setAttribute('aria-controls', 'resource-details');
        result.addEventListener('click', () => {
            this.#document.getElementById('combat-info').click();
            this.#document.getElementById('resource-details').scrollTop = 0;
        });
        this.#document.getElementById('hud').append(strip, result);

        return { strip, status, resume, result };
    }
    static #label(element, text) {
        if (element.textContent !== text) element.textContent = text;
    }
    renderEncounter(host, fight, tr, name, source, record) {
        const panel = this.#document.createElement('section');
        panel.id = 'encounter-detail';
        const add = (tag, text, parent = panel) => {
            const node = this.#document.createElement(tag);
            node.textContent = text;
            parent.append(node);
            return node;
        };
        add('h4', tr('최근 교전 · ', 'Last fight · ') + name(fight) + ' · ' + EncounterText.outcome(fight, tr));
        if (fight.identity && fight.style) add('div', record(fight));
        add('div', EncounterText.summary(fight, tr));
        if (fight.drop) add('div', tr('적 코어에 준 피해 ', 'Enemy core damage ') + EncounterText.number(fight.coreDamage));
        const support = fight.turretDamage
            ? tr('본진 화력 ', 'Deck damage ') + EncounterText.number(fight.turretDamage)
            : tr('본진 화력 지원 없음', 'No deck damage');
        add('div', support + ' · ' + tr('아군 코어 피해 ', 'Our core damage ') + EncounterText.number(fight.coreTaken));
        const threats = [...fight.threats].sort((a, b) => b[1] - a[1]).slice(0, 2);
        if (threats.length) {
            const hits = threats.map(([type, value]) => source(type) + ' ' + EncounterText.number(value));
            add('strong', tr('주요 피해원 · ', 'Top threats · ') + hits.join(' / '));
        }
        const types = [...new Set([...fight.damage.keys(), ...fight.losses.keys()])];
        if (types.length) {
            const table = add('table', '');
            const head = add('tr', '', table);
            add('th', tr('아군', 'Allies'), head);
            add('th', tr('준 피해', 'Damage'), head);
            add('th', tr('피격 손실', 'Killed'), head);
            types.sort((a, b) => (fight.damage.get(b) ?? 0) - (fight.damage.get(a) ?? 0));
            for (const type of types) {
                const row = add('tr', '', table);
                add('td', type ? source(type) : tr('기타', 'Other'), row);
                add('td', EncounterText.number(fight.damage.get(type) ?? 0), row);
                add('td', EncounterText.number(fight.losses.get(type) ?? 0), row);
            }
        }
        host.prepend(panel);
    }
    update(state, visible, issue, tr, worldDirection, paused, name, incoming) {
        const playing = visible && state.status === 'playing';
        const report = playing && battleReports.read(state);
        const surge = report?.warningUntilMs > state.elapsedMs;
        const fight = report?.latest;
        const recent = fight && !fight.defeat && state.elapsedMs - fight.endMs < CombatHud.#summaryMs;
        const alert = playing && getCombatAlert(state);
        const show = alert && (alert.held || alert.danger || alert.nearby);
        const approaching = playing && incoming && !surge && !show;
        if (!show && !this.#controls && !recent && !surge && !approaching) return;
        const { strip, status, resume, result } = (this.#controls ??= this.#mount(issue));
        strip.hidden = !approaching && !surge && !show;
        result.hidden = !recent || !strip.hidden;
        if (!result.hidden) {
            CombatHud.#label(result, name(fight) + ' · ' + EncounterText.outcome(fight, tr) + '  ›\n' + EncounterText.summary(fight, tr));
        }
        const warningText = tr('코어 체력 급락!', 'Core HP falling!');
        if (!show) {
            if (approaching) {
                const direction = worldDirection(incoming).label;
                const range = EncounterText.number(incoming.approach.to);
                const power = EncounterText.number(incoming.power.full);
                strip.dataset.danger = String(incoming.risk !== 'even');
                resume.hidden = true;
                CombatHud.#label(status, name(incoming) + tr(' 접근 중', ' closing') + '\n' + direction +
                    tr(` · 거리 ${range} · 전력 ${power}`, ` · Range ${range} · STR ${power}`));
            } else if (surge) {
                strip.dataset.danger = 'true';
                resume.hidden = true;
                CombatHud.#label(status, warningText);
            }
            return;
        }

        const direction = alert.count ? worldDirection(alert).label : '';
        const threat = alert.count
            ? tr(`${direction} · 적 ${alert.count}기`, `${direction} · ${alert.count} hostiles`)
            : surge ? '' : tr('주변 안전', 'Area clear');
        let warning = tr('근처에 적', 'Hostiles nearby');
        if (alert.danger) warning = tr('위험 · 집결 권장', 'Danger · Rally');
        if (alert.held) warning = tr('포털 이동 멈춤', 'Route stopped');
        if (surge) warning = warningText;
        strip.dataset.danger = String(surge || alert.danger);
        CombatHud.#label(status, warning + '\n' + threat);
        resume.hidden = !alert.held;
        if (alert.held) {
            resume.value = String(alert.to);
            resume.disabled = paused;
            CombatHud.#label(resume, tr('계속 이동', 'Proceed'));
        }
    }
}
