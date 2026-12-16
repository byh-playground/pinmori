import { getBattleReport, getCombatAlert } from '@game/sim';

let controls;

function mountControls(issue) {
    const strip = document.createElement('div');
    strip.id = 'escort-alert';
    const status = document.createElement('span');
    status.setAttribute('role', 'status');
    const resume = document.createElement('button');
    resume.type = 'button';
    resume.addEventListener('click', () => issue({ type: 'portal', to: Number(resume.value) }));
    strip.append(status, resume);
    const result = document.createElement('button');
    result.id = 'encounter-result';
    result.type = 'button';
    result.setAttribute('aria-controls', 'resource-details');
    result.addEventListener('click', () => {
        document.getElementById('combat-info').click();
        document.getElementById('resource-details').scrollTop = 0;
    });
    document.getElementById('hud').append(strip, result);

    const pulse = document.createElement('button');
    pulse.type = 'button';
    pulse.className = 'command';
    pulse.id = 'escort-pulse';
    const cost = document.createElement('b');
    const action = document.createElement('span');
    pulse.append(cost, action);
    pulse.addEventListener('click', () => issue({ type: 'discharge' }));
    document.querySelector('.command-group').append(pulse);
    return { strip, status, resume, pulse, cost, action, result };
}

function label(element, text) {
    if (element.textContent !== text) element.textContent = text;
}

const summaryMs = 10000;
const number = value => Math.round(value).toLocaleString();

function outcome(fight, tr) {
    if (fight.defeat) return tr('패배', 'Defeat');
    if (fight.drop && fight.identity?.rivalry) return tr('복수 성공', 'Avenged');
    return fight.drop ? tr('격파', 'Cleared') : tr('교전 종료', 'Disengaged');
}
function summary(fight, tr) {
    const loss = tr(`손실 ${fight.lost}`, `${fight.lost} lost`);
    const drop = number(fight.drop || 0);
    const damage = number(fight.coreDamage);
    return loss + ' · ' + (fight.drop
        ? tr(`부품 ${drop} 드롭`, `${drop} parts dropped`)
        : tr(`적 코어 피해 ${damage}`, `${damage} core damage`));
}

export function renderEncounter(host, fight, tr, name, source, record) {
    const panel = document.createElement('section');
    panel.id = 'encounter-detail';
    const add = (tag, text, parent = panel) => {
        const node = document.createElement(tag);
        node.textContent = text;
        parent.append(node);
        return node;
    };
    add('h4', tr('최근 교전 · ', 'Last fight · ') + name(fight) + ' · ' + outcome(fight, tr));
    if (fight.identity && fight.style) add('div', record(fight));
    add('div', summary(fight, tr));
    if (fight.drop) add('div', tr('적 코어에 준 피해 ', 'Enemy core damage ') + number(fight.coreDamage));
    const support = fight.turretDamage
        ? tr('본진 화력 ', 'Deck damage ') + number(fight.turretDamage)
        : tr('본진 화력 지원 없음', 'No deck damage');
    add('div', support + ' · ' + tr('아군 코어 피해 ', 'Our core damage ') + number(fight.coreTaken));
    const threats = [...fight.threats].sort((a, b) => b[1] - a[1]).slice(0, 2);
    if (threats.length) {
        const hits = threats.map(([type, value]) => source(type) + ' ' + number(value));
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
            add('td', number(fight.damage.get(type) ?? 0), row);
            add('td', number(fight.losses.get(type) ?? 0), row);
        }
    }
    host.prepend(panel);
}

export function updateCombatHUD(state, visible, issue, tr, worldDirection, paused, name, incoming) {
    const playing = visible && state.status === 'playing';
    const report = playing && getBattleReport(state);
    const surge = report?.warningUntilMs > state.elapsedMs;
    const fight = report?.latest;
    const recent = fight && !fight.defeat && state.elapsedMs - fight.endMs < summaryMs;
    const alert = playing && getCombatAlert(state);
    const show = alert && (alert.held || alert.danger || alert.nearby || alert.cooldownMs);
    // A local fight, interrupted portal trip or core warning always takes priority.
    const approaching = playing && incoming && !surge && !show;
    if (!show && !controls && !recent && !surge && !approaching) return;
    const { strip, status, resume, pulse, cost, action, result } = (controls ??= mountControls(issue));
    strip.hidden = !approaching && !surge && (!show || (!alert.held && !alert.danger && !alert.nearby));
    result.hidden = !recent || !strip.hidden;
    if (!result.hidden) {
        label(result, name(fight) + ' · ' + outcome(fight, tr) + '  ›\n' + summary(fight, tr));
    }
    pulse.hidden = !show || (!alert.nearby && !alert.cooldownMs);
    const warningText = tr('코어 체력 급락!', 'Core HP falling!');
    if (!show) {
        if (approaching) {
            const direction = worldDirection(incoming).label;
            const range = number(incoming.approach.to);
            const power = number(incoming.power.full);
            strip.dataset.danger = String(incoming.risk !== 'even');
            resume.hidden = true;
            label(status, name(incoming) + tr(' 접근 중', ' closing') + '\n' + direction +
                tr(` · 거리 ${range} · 전력 ${power}`, ` · Range ${range} · STR ${power}`));
        } else if (surge) {
            strip.dataset.danger = 'true';
            resume.hidden = true;
            label(status, warningText);
        }
        return;
    }

    const direction = alert.count ? worldDirection(alert).label : '';
    const threat = alert.count
        ? tr(`${direction} · 적 ${alert.count}기`, `${direction} · ${alert.count} hostiles`)
        : surge ? '' : tr('주변 안전', 'Area clear');
    const waiting = Math.ceil(alert.cooldownMs / 1000);
    const lack = state.resources.energy < alert.energy;
    let warning = tr('방전으로 적 밀치기', 'Pulse pushes foes');
    if (waiting) warning = tr('방전 충전 중', 'Pulse cooling');
    else if (lack) warning = tr('방전 전류 부족', 'Low power');
    if (alert.danger) warning = tr('위험 · 집결 권장', 'Danger · Rally');
    if (alert.held) warning = tr('포털 이동 멈춤', 'Route stopped');
    if (surge) warning = warningText;
    strip.dataset.danger = String(surge || alert.danger);
    label(status, warning + '\n' + threat);
    resume.hidden = !alert.held;
    if (alert.held) {
        resume.value = String(alert.to);
        resume.disabled = paused;
        label(resume, tr('계속 이동', 'Proceed'));
    }
    if (pulse.hidden) return;
    pulse.disabled = paused || !!waiting || lack || !alert.nearby;
    label(action, tr('방전', 'Pulse'));
    label(cost, waiting ? tr(`${waiting}초`, `${waiting}s`) : `⚡${alert.energy}`);
    const help = tr(
        `전류 ${alert.energy} · 가까운 적을 밀치고 주변 부품 최대 ${alert.salvage} 회수`,
        `${alert.energy} power · Push nearby foes back and collect up to ${alert.salvage} loose parts`,
    );
    pulse.title = help;
    pulse.setAttribute('aria-label', action.textContent + ' · ' + cost.textContent + ' · ' + help);
}
