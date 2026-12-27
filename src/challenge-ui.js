import { CHALLENGES, challengeState, isUnlocked } from './challenges.js';
import { rectangleSizes, rectangleTypes } from './rect-build.js';

const trophy =
    '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h12v5a6 6 0 0 1-12 0z" fill="#ffda61"/><path d="M6 6H2v1q0 5 6 5m10-6h4v1q0 5-6 5m-4 3v5m-5 1h10"/></svg>';
const lockMark = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 7V5a3 3 0 0 1 6 0v2" fill="none" stroke="currentColor" stroke-width="2"/><rect x="3" y="7" width="10" height="8" rx="2" fill="currentColor"/></svg>';
const checkMark = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8l3.5 3.5L13 5" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const pin =
    '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m15 3 6 6-4 1-4 6-5-5 6-4zM10 14l-7 7"/></svg>';
const $ = (id) => document.getElementById('challenge-' + id);
const types = Object.keys(CHALLENGES);
const sizes = new Map();
for (const [w, h] of rectangleSizes) for (const type of rectangleTypes(w, h)) sizes.set(type, w + '×' + h);

// The game owns completion and progress. A pinned challenge is a local view
// preference. It never changes the player's controls, recipes or objectives.
export function installChallengeUI({ describe, tr, fillPictures, hold, category }) {
    const dialog = $('dialog'),
        tabs = $('tabs'),
        list = $('list'),
        detail = $('detail');
    const opener = $('open'),
        build = $('build'),
        notice = $('toast'),
        tracker = $('track');
    let state,
        locale,
        current = 'all',
        focused = null,
        tracked = null,
        release;
    let signature, trackKey, noticeTimer, lastCount, previousLanding;
    const backlog = [];
    const locked = (v, type) => Boolean(CHALLENGES[type] && challengeState(v) && !isUnlocked(v, type));
    const count = (type) => {
        const goal = CHALLENGES[type].goal;
        return locked(state, type) ? Math.min(goal, challengeState(state).progress[type] ?? 0) : goal;
    };
    const meter = (type) => count(type) + '/' + CHALLENGES[type].goal;
    const condition = (type) => tr(...CHALLENGES[type].condition);
    const name = (type) => tr(...CHALLENGES[type].name);
    const picture = (type) => '<img alt="" data-art="' + describe(type).art + '">';
    function rewardArt(type) {
        const done = !locked(state, type);
        return '<span class="challenge-art">' + picture(type) +
            '<i>' + (done ? checkMark : lockMark) + '</i></span>';
    }
    const status = type => !locked(state, type) ? 'done' : count(type) > 0 ? 'progress' : 'locked';
    const statusText = type => status(type) === 'done' ? tr('완료', 'Done')
        : status(type) === 'progress' ? tr('진행 중', 'In progress') : tr('미달성', 'Locked');
    const prerequisite = (type) => CHALLENGES[type].requires?.find((t) => locked(state, t));

    function close() {
        if (dialog.open) dialog.close();
        const callback = release;
        release = null;
        callback?.();
    }
    function show(type) {
        if (!challengeState(state)) return;
        focused = type ?? null;
        current = type ? describe(type).tab : category();
        if (!dialog.open) {
            release = hold();
            dialog.showModal();
        }
        render(true);
        list.scrollTop = 0;
        $('close').focus({ preventScroll: true });
    }
    function render(force = false) {
        const done = types.filter((t) => !locked(state, t)).length;
        const title = tr('도전 과제', 'Challenges');
        const key = [
            locale,
            current,
            focused,
            tracked,
            ...types.map((t) => meter(t) + (locked(state, t) ? '-' : '+')),
        ].join('|');
        if (!force && key === signature) return;
        signature = key;
        $('title').innerHTML = trophy + title;
        $('total').textContent = done + ' / ' + types.length;
        $('close').setAttribute('aria-label', tr('도전 과제 닫기', 'Close challenges'));
        const categories = [
            ['all', tr('전체', 'All')],
            ['barracks', tr('병종', 'Units')],
            ['socket', tr('건물', 'Buildings')],
            ['machine', tr('기계', 'Machines')],
        ];
        const members = (tab) => types.filter((t) => tab === 'all' || describe(t).tab === tab);
        tabs.setAttribute('aria-label', tr('보상 종류', 'Rewards'));
        tabs.innerHTML = categories
            .map(([tab, label]) => {
                const group = members(tab);
                return (
                    '<button type="button" data-challenge-tab="' +
                    tab +
                    '" aria-pressed="' +
                    (current === tab) +
                    '">' +
                    label +
                    '<small>' +
                    group.filter((t) => !locked(state, t)).length +
                    '/' +
                    group.length +
                    '</small></button>'
                );
            })
            .join('');
        if (focused) renderFocus(focused);
        else detail.replaceChildren();
        detail.hidden = !focused;
        const cards = members(current);
        const rank = (type) => (!locked(state, type) ? 2 : prerequisite(type) ? 1 : 0);
        cards.sort((a, b) => rank(a) - rank(b));
        const active = document.activeElement;
        const restoreFocus = active?.dataset.challenge;
        list.innerHTML = cards
            .map((type) => {
                const { label } = describe(type);
                const unlocked = !locked(state, type);
                const needs = prerequisite(type);
                const badge = needs && !unlocked
                    ? describe(needs).label + tr(' 필요', ' first')
                    : statusText(type) + (unlocked ? '' : '<br>' + meter(type));
                return `<button type="button" data-status="${status(type)}" data-challenge="${type}" aria-pressed="${focused === type}" class="${unlocked ? 'achieved' : needs ? 'needs' : ''}">
                ${rewardArt(type)}
                <span class="challenge-copy"><b>${label}</b><em>${tracked === type ? pin : ''}${name(type)}</em>
                <span>${condition(type)}</span></span>
                <small>${badge}</small>
                <progress max="${CHALLENGES[type].goal}" value="${count(type)}"></progress></button>`;
            })
            .join('');
        if (restoreFocus)
            list.querySelector('[data-challenge="' + restoreFocus + '"]')?.focus({ preventScroll: true });
        fillPictures();
    }
    function hint(type) {
        if (['shieldHall', 'piercerHall', 'bomberHall', 'orbit', 'missileTurret'].includes(type))
            return tr(
                '적 마을을 정찰해 ' + describe(type).label + ' 표시를 찾으세요.',
                'Scout village layouts for ' + describe(type).label + '.',
            );
        if (type === 'vertical')
            return tr(
                '대형 마을 정면의 세로로 선 톱날을 찾으세요.',
                'Look for an upright blade on the nose of a large village.',
            );
        if (type === 'arm' || type === 'hammer')
            return tr(
                '레이더의 분홍 마커가 거대 보스 서식지예요. 종 이름이 함께 표시돼요.',
                'Pink radar markers are giant habitats, labelled by species.',
            );
        if (type === 'ram' || type === 'flip')
            return tr(
                '적이 모이면 땅을 길게 눌러 착지 지점을 맞추세요.',
                'Hold the ground to aim at a clustered pack.',
            );
        return '';
    }
    function renderFocus(type) {
        const { label } = describe(type);
        const needs = prerequisite(type);
        const unlocked = !locked(state, type);
        let action = '';
        if (unlocked) {
            action = '<strong>' + tr('해금 완료', 'Unlocked') + '</strong>';
        } else if (needs) {
            action =
                '<button type="button" data-require="' +
                needs +
                '">' +
                describe(needs).label +
                tr(' 먼저 해금', ' first') +
                ' ›</button>';
        } else {
            action =
                '<button type="button" data-track="' +
                type +
                '">' +
                pin +
                (tracked === type ? tr('추적 해제', 'Unpin') : tr('목표 추적', 'Track')) +
                '</button>';
        }
        const tip = !unlocked && hint(type);
        detail.dataset.status = status(type);
        detail.innerHTML = `${rewardArt(type)}
            <div><strong>${label} · ${sizes.get(type)}</strong><em>${name(type)} · ${unlocked ? meter(type) : statusText(type) + ' ' + meter(type)}</em>
            <p>${condition(type)}</p>${tip ? '<small>' + tip + '</small>' : ''}</div>${action}`;
    }
    function renderTracker(screen) {
        if (!tracked || !locked(state, tracked)) tracked = null;
        tracker.hidden = !tracked || screen !== 'play' || state.status !== 'playing';
        if (tracker.hidden) return;
        const key = [locale, tracked, count(tracked)].join('|');
        if (key === trackKey) return;
        trackKey = key;
        tracker.dataset.status = status(tracked);
        tracker.innerHTML =
            rewardArt(tracked) +
            '<span><b>' +
            describe(tracked).label +
            ' · ' +
            meter(tracked) +
            '</b>' +
            condition(tracked) +
            '</span>' +
            pin;
        fillPictures();
    }
    function announce() {
        const type = backlog.shift();
        if (!type) {
            notice.hidden = true;
            return;
        }
        if (tracked === type) {
            tracked = null;
            tracker.hidden = true;
        }
        const { label } = describe(type);
        notice.dataset.status = 'done';
        notice.innerHTML =
            trophy +
            picture(type) +
            '<span><small>' +
            tr('도전 과제 완료', 'Challenge complete') +
            ' · ' +
            name(type) +
            '</small><b>' +
            label +
            tr(' 해금', ' unlocked') +
            '</b></span>';
        notice.hidden = false;
        fillPictures();
        noticeTimer = setTimeout(announce, 3600);
    }
    function celebrate(type) {
        if (!CHALLENGES[type]) return;
        backlog.push(type);
        if (!notice.hidden && notice.dataset.status !== 'progress') return;
        clearTimeout(noticeTimer);
        announce();
    }
    function sync(v, screen, language) {
        state = v;
        const enabled =
            !!challengeState(v) && (screen === 'play' || screen === 'build') && v.status === 'playing';
        opener.hidden = !enabled || screen !== 'play';
        build.hidden = !enabled || screen !== 'build';
        if (!enabled) {
            tracker.hidden = true;
            previousLanding = undefined;
            if (dialog.open) close();
            clearTimeout(noticeTimer);
            backlog.length = 0;
            notice.hidden = true;
            return;
        }
        const record = challengeState(v);
        const total = record.unlocked.length;
        const landing = record.progress.ram ?? 0;
        if (
            previousLanding != null &&
            landing > previousLanding &&
            locked(v, 'ram') &&
            screen === 'play' &&
            notice.hidden &&
            !tracked
        ) {
            // A partial landing is a personal best, not an accumulated kill count.
            notice.dataset.status = 'progress';
            notice.innerHTML =
                rewardArt('ram') +
                '<span><small>' +
                name('ram') +
                ' · ' +
                tr('진행 중 · 최고 ', 'In progress · Best ') +
                meter('ram') +
                '</small><b>' +
                condition('ram') +
                '</b></span>';
            notice.hidden = false;
            fillPictures();
            noticeTimer = setTimeout(announce, 2600);
        }
        previousLanding = landing;
        if (locale !== language || lastCount !== total) {
            lastCount = total;
            locale = language;
            const short = total + '/' + types.length;
            for (const button of [opener, build]) {
                button.title = tr('도전 과제', 'Challenges') + ' · ' + short;
                button.setAttribute('aria-label', button.title);
                button.innerHTML = trophy + '<small>' + short + '</small>';
            }
        }
        if (dialog.open) render();
        renderTracker(screen);
    }
    opener.onclick = () => show();
    build.onclick = () => show();
    tracker.onclick = () => show(tracked);
    $('close').onclick = close;
    dialog.oncancel = (e) => {
        e.preventDefault();
        close();
    };
    dialog.onclick = (e) => {
        if (e.target === dialog) {
            const b = dialog.getBoundingClientRect();
            if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
                close();
            return;
        }
        const button = e.target.closest('button');
        if (!button) return;
        const { challengeTab, challenge, require: needs, track } = button.dataset;
        if (challengeTab) {
            current = challengeTab;
            focused = null;
            render(true);
            list.scrollTop = 0;
            tabs.querySelector('[data-challenge-tab="' + current + '"]').focus({ preventScroll: true });
        } else if (needs) show(needs);
        else if (challenge) {
            focused = focused === challenge ? null : challenge;
            render(true);
        } else if (track) {
            tracked = tracked === track ? null : track;
            close();
        }
    };
    // Keep gameplay binds from reacting to Escape, arrows or Space while browsing.
    window.addEventListener(
        'keydown',
        (e) => {
            if (dialog.open) e.stopImmediatePropagation();
        },
        true,
    );
    $('open').setAttribute('aria-controls', 'challenge-dialog');
    $('build').setAttribute('aria-controls', 'challenge-dialog');
    const patterns = document.getElementById('pattern-list');
    const inspect = (e) => {
        const item = e.target.closest('[data-availability=locked]');
        if (item) show(item.dataset.pattern);
    };
    patterns.addEventListener('click', inspect);
    patterns.addEventListener('keydown', (e) => {
        if (e.code === 'Space' || e.code === 'Enter') {
            e.preventDefault();
            inspect(e);
        }
    });
    return { sync, celebrate, show, locked, condition, name, meter };
}
