import { getCombatAlert } from '@game/sim';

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
    document.getElementById('hud').append(strip);

    const pulse = document.createElement('button');
    pulse.type = 'button';
    pulse.className = 'command';
    pulse.id = 'escort-pulse';
    const cost = document.createElement('b');
    const action = document.createElement('span');
    pulse.append(cost, action);
    pulse.addEventListener('click', () => issue({ type: 'discharge' }));
    document.querySelector('.command-group').append(pulse);
    return { strip, status, resume, pulse, cost, action };
}

function label(element, text) {
    if (element.textContent !== text) element.textContent = text;
}

export function updateCombatHUD(state, visible, issue, tr, worldDirection, paused) {
    const alert = visible && state.status === 'playing' && getCombatAlert(state);
    const show = alert && (alert.held || alert.danger || alert.nearby || alert.cooldownMs);
    if (!show && !controls) return;
    const { strip, status, resume, pulse, cost, action } = (controls ??= mountControls(issue));
    strip.hidden = !show || (!alert.held && !alert.danger && !alert.nearby);
    pulse.hidden = !show || (!alert.nearby && !alert.cooldownMs);
    if (!show) return;

    const direction = alert.count ? worldDirection(alert).label : '';
    const threat = alert.count
        ? tr(`${direction} · 적 ${alert.count}기`, `${direction} · ${alert.count} hostiles`)
        : tr('주변 안전', 'Area clear');
    const waiting = Math.ceil(alert.cooldownMs / 1000);
    const lack = state.resources.energy < alert.energy;
    let warning = tr('방전으로 적 밀치기', 'Pulse pushes foes');
    if (waiting) warning = tr('방전 충전 중', 'Pulse cooling');
    else if (lack) warning = tr('방전 전류 부족', 'Low power');
    if (alert.danger) warning = tr('위험 · 집결 권장', 'Danger · Rally');
    if (alert.held) warning = tr('포털 이동 멈춤', 'Route stopped');
    strip.dataset.danger = String(alert.danger);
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
