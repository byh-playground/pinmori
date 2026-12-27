import { CHALLENGES, ChallengeLedger } from './challenges.js';
import { rectangleSizes, FacilityRecipe } from './rect-build.js';

const trophy =
    '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4h12v5a6 6 0 0 1-12 0z" fill="#ffda61"/><path d="M6 6H2v1q0 5 6 5m10-6h4v1q0 5-6 5m-4 3v5m-5 1h10"/></svg>';
const lockMark =
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 7V5a3 3 0 0 1 6 0v2" fill="none" stroke="currentColor" stroke-width="2"/><rect x="3" y="7" width="10" height="8" rx="2" fill="currentColor"/></svg>';
const checkMark =
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8l3.5 3.5L13 5" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const pin =
    '<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m15 3 6 6-4 1-4 6-5-5 6-4zM10 14l-7 7"/></svg>';

const types = Object.keys(CHALLENGES);
const sizes = new Map();
for (const [w, h] of rectangleSizes) for (const type of FacilityRecipe.types(w, h)) sizes.set(type, w + '×' + h);

// The game owns completion and progress. A pinned challenge is a local view
// preference. It never changes the player's controls, recipes or objectives.
export class ChallengePanel {
    static #element(id) {
        return document.getElementById('challenge-' + id);
    }
    #describe;
    #tr;
    #fillPictures;
    #hold;
    #category;
    #dialog;
    #tabs;
    #list;
    #detail;
    #opener;
    #build;
    #notice;
    #tracker;
    #state;
    #locale;
    #current;
    #focused;
    #tracked;
    #release;
    #signature;
    #trackKey;
    #noticeTimer;
    #lastCount;
    #previousLanding;
    #backlog;

    constructor({ describe, tr, fillPictures, hold, category }) {
        this.#describe = describe;
        this.#tr = tr;
        this.#fillPictures = fillPictures;
        this.#hold = hold;
        this.#category = category;
        this.#dialog = ChallengePanel.#element('dialog');
        this.#tabs = ChallengePanel.#element('tabs');
        this.#list = ChallengePanel.#element('list');
        this.#detail = ChallengePanel.#element('detail');
        this.#opener = ChallengePanel.#element('open');
        this.#build = ChallengePanel.#element('build');
        this.#notice = ChallengePanel.#element('toast');
        this.#tracker = ChallengePanel.#element('track');
        this.#current = 'all';
        this.#focused = null;
        this.#tracked = null;
        this.#backlog = [];
        this.#opener.onclick = () => this.show();
        this.#build.onclick = () => this.show();
        this.#tracker.onclick = () => this.show(this.#tracked);
        ChallengePanel.#element('close').onclick = this.#close.bind(this);
        this.#dialog.oncancel = (e) => {
            e.preventDefault();
            this.#close();
        };
        this.#dialog.onclick = (e) => {
            if (e.target === this.#dialog) {
                const b = this.#dialog.getBoundingClientRect();
                if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
                    this.#close();
                return;
            }
            const button = e.target.closest('button');
            if (!button) return;
            const { challengeTab, challenge, require: needs, track } = button.dataset;
            if (challengeTab) {
                this.#current = challengeTab;
                this.#focused = null;
                this.#render(true);
                this.#list.scrollTop = 0;
                this.#tabs.querySelector('[data-challenge-tab="' + this.#current + '"]').focus({ preventScroll: true });
            } else if (needs) this.show(needs);
            else if (challenge) {
                this.#focused = this.#focused === challenge ? null : challenge;
                this.#render(true);
            } else if (track) {
                this.#tracked = this.#tracked === track ? null : track;
                this.#close();
            }
        };
        window.addEventListener(
            'keydown',
            (e) => {
                if (this.#dialog.open) e.stopImmediatePropagation();
            },
            true,
        );
        ChallengePanel.#element('open').setAttribute('aria-controls', 'challenge-dialog');
        ChallengePanel.#element('build').setAttribute('aria-controls', 'challenge-dialog');
        const patterns = document.getElementById('pattern-list');
        patterns.addEventListener('click', this.#inspect.bind(this));
        patterns.addEventListener('keydown', (e) => {
            if (e.code === 'Space' || e.code === 'Enter') {
                e.preventDefault();
                this.#inspect(e);
            }
        });
    }

    static locked(v, type) {
        return Boolean(CHALLENGES[type] && ChallengeLedger.view(v) && !ChallengeLedger.unlocked(v, type));
    }

    #count(type) {
        const goal = CHALLENGES[type].goal;
        return ChallengePanel.locked(this.#state, type)
            ? Math.min(goal, ChallengeLedger.view(this.#state).progress[type] ?? 0)
            : goal;
    }

    meter(type) {
        return this.#count(type) + '/' + CHALLENGES[type].goal;
    }

    condition(type) {
        return this.#tr(...CHALLENGES[type].condition);
    }

    name(type) {
        return this.#tr(...CHALLENGES[type].name);
    }

    #picture(type) {
        return '<img alt="" data-art="' + this.#describe(type).art + '">';
    }

    #rewardArt(type) {
        const done = !ChallengePanel.locked(this.#state, type);
        return (
            '<span class="challenge-art">' + this.#picture(type) + '<i>' + (done ? checkMark : lockMark) + '</i></span>'
        );
    }

    #status(type) {
        return !ChallengePanel.locked(this.#state, type) ? 'done' : this.#count(type) > 0 ? 'progress' : 'locked';
    }

    #statusText(type) {
        return this.#status(type) === 'done'
            ? this.#tr('완료', 'Done')
            : this.#status(type) === 'progress'
              ? this.#tr('진행 중', 'In progress')
              : this.#tr('미달성', 'Locked');
    }

    #prerequisite(type) {
        return CHALLENGES[type].requires?.find((t) => ChallengePanel.locked(this.#state, t));
    }

    #close() {
        if (this.#dialog.open) this.#dialog.close();
        const callback = this.#release;
        this.#release = null;
        callback?.();
    }

    show(type) {
        if (!ChallengeLedger.view(this.#state)) return;
        this.#focused = type ?? null;
        this.#current = type ? this.#describe(type).tab : this.#category();
        if (!this.#dialog.open) {
            this.#release = this.#hold();
            this.#dialog.showModal();
        }
        this.#render(true);
        this.#list.scrollTop = 0;
        ChallengePanel.#element('close').focus({ preventScroll: true });
    }

    #render(force = false) {
        const done = types.filter((t) => !ChallengePanel.locked(this.#state, t)).length;
        const title = this.#tr('도전 과제', 'Challenges');
        const key = [
            this.#locale,
            this.#current,
            this.#focused,
            this.#tracked,
            ...types.map((t) => this.meter(t) + (ChallengePanel.locked(this.#state, t) ? '-' : '+')),
        ].join('|');
        if (!force && key === this.#signature) return;
        this.#signature = key;
        ChallengePanel.#element('title').innerHTML = trophy + title;
        ChallengePanel.#element('total').textContent = done + ' / ' + types.length;
        ChallengePanel.#element('close').setAttribute('aria-label', this.#tr('도전 과제 닫기', 'Close challenges'));
        const categories = [
            ['all', this.#tr('전체', 'All')],
            ['barracks', this.#tr('병종', 'Units')],
            ['socket', this.#tr('건물', 'Buildings')],
            ['machine', this.#tr('기계', 'Machines')],
        ];
        const members = (tab) => types.filter((t) => tab === 'all' || this.#describe(t).tab === tab);
        this.#tabs.setAttribute('aria-label', this.#tr('보상 종류', 'Rewards'));
        this.#tabs.innerHTML = categories
            .map(([tab, label]) => {
                const group = members(tab);
                return (
                    '<button type="button" data-challenge-tab="' +
                    tab +
                    '" aria-pressed="' +
                    (this.#current === tab) +
                    '">' +
                    label +
                    '<small>' +
                    group.filter((t) => !ChallengePanel.locked(this.#state, t)).length +
                    '/' +
                    group.length +
                    '</small></button>'
                );
            })
            .join('');
        if (this.#focused) this.#renderFocus(this.#focused);
        else this.#detail.replaceChildren();
        this.#detail.hidden = !this.#focused;
        const cards = members(this.#current);
        const rank = (type) => (!ChallengePanel.locked(this.#state, type) ? 2 : this.#prerequisite(type) ? 1 : 0);
        cards.sort((a, b) => rank(a) - rank(b));
        const active = document.activeElement;
        const restoreFocus = active?.dataset.challenge;
        this.#list.innerHTML = cards
            .map((type) => {
                const { label } = this.#describe(type);
                const unlocked = !ChallengePanel.locked(this.#state, type);
                const needs = this.#prerequisite(type);
                const badge =
                    needs && !unlocked
                        ? this.#describe(needs).label + this.#tr(' 필요', ' first')
                        : this.#statusText(type) + (unlocked ? '' : '<br>' + this.meter(type));
                return `<button type="button" data-status="${this.#status(type)}" data-challenge="${type}" aria-pressed="${this.#focused === type}" class="${unlocked ? 'achieved' : needs ? 'needs' : ''}">
                ${this.#rewardArt(type)}
                <span class="challenge-copy"><b>${label}</b><em>${this.#tracked === type ? pin : ''}${this.name(type)}</em>
                <span>${this.condition(type)}</span></span>
                <small>${badge}</small>
                <progress max="${CHALLENGES[type].goal}" value="${this.#count(type)}"></progress></button>`;
            })
            .join('');
        if (restoreFocus)
            this.#list.querySelector('[data-challenge="' + restoreFocus + '"]')?.focus({ preventScroll: true });
        this.#fillPictures();
    }

    #hint(type) {
        if (['shieldHall', 'piercerHall', 'bomberHall', 'orbit', 'missileTurret'].includes(type))
            return this.#tr(
                '적 마을을 정찰해 ' + this.#describe(type).label + ' 표시를 찾으세요.',
                'Scout village layouts for ' + this.#describe(type).label + '.',
            );
        if (type === 'vertical')
            return this.#tr(
                '대형 마을 정면의 세로로 선 톱날을 찾으세요.',
                'Look for an upright blade on the nose of a large village.',
            );
        if (type === 'arm' || type === 'hammer')
            return this.#tr(
                '레이더의 분홍 마커가 거대 보스 서식지예요. 종 이름이 함께 표시돼요.',
                'Pink radar markers are giant habitats, labelled by species.',
            );
        if (type === 'ram' || type === 'flip')
            return this.#tr(
                '적이 모이면 땅을 길게 눌러 착지 지점을 맞추세요.',
                'Hold the ground to aim at a clustered pack.',
            );
        return '';
    }

    #renderFocus(type) {
        const { label } = this.#describe(type);
        const needs = this.#prerequisite(type);
        const unlocked = !ChallengePanel.locked(this.#state, type);
        let action = '';
        if (unlocked) {
            action = '<strong>' + this.#tr('해금 완료', 'Unlocked') + '</strong>';
        } else if (needs) {
            action =
                '<button type="button" data-require="' +
                needs +
                '">' +
                this.#describe(needs).label +
                this.#tr(' 먼저 해금', ' first') +
                ' ›</button>';
        } else {
            action =
                '<button type="button" data-track="' +
                type +
                '">' +
                pin +
                (this.#tracked === type ? this.#tr('추적 해제', 'Unpin') : this.#tr('목표 추적', 'Track')) +
                '</button>';
        }
        const tip = !unlocked && this.#hint(type);
        this.#detail.dataset.status = this.#status(type);
        this.#detail.innerHTML = `${this.#rewardArt(type)}
            <div><strong>${label} · ${sizes.get(type)}</strong><em>${this.name(type)} · ${unlocked ? this.meter(type) : this.#statusText(type) + ' ' + this.meter(type)}</em>
            <p>${this.condition(type)}</p>${tip ? '<small>' + tip + '</small>' : ''}</div>${action}`;
    }

    #renderTracker(screen) {
        if (!this.#tracked || !ChallengePanel.locked(this.#state, this.#tracked)) this.#tracked = null;
        this.#tracker.hidden = !this.#tracked || screen !== 'play' || this.#state.status !== 'playing';
        if (this.#tracker.hidden) return;
        const key = [this.#locale, this.#tracked, this.#count(this.#tracked)].join('|');
        if (key === this.#trackKey) return;
        this.#trackKey = key;
        this.#tracker.dataset.status = this.#status(this.#tracked);
        this.#tracker.innerHTML =
            this.#rewardArt(this.#tracked) +
            '<span><b>' +
            this.#describe(this.#tracked).label +
            ' · ' +
            this.meter(this.#tracked) +
            '</b>' +
            this.condition(this.#tracked) +
            '</span>' +
            pin;
        this.#fillPictures();
    }

    #announce() {
        const type = this.#backlog.shift();
        if (!type) {
            this.#notice.hidden = true;
            return;
        }
        if (this.#tracked === type) {
            this.#tracked = null;
            this.#tracker.hidden = true;
        }
        const { label } = this.#describe(type);
        this.#notice.dataset.status = 'done';
        this.#notice.innerHTML =
            trophy +
            this.#picture(type) +
            '<span><small>' +
            this.#tr('도전 과제 완료', 'Challenge complete') +
            ' · ' +
            this.name(type) +
            '</small><b>' +
            label +
            this.#tr(' 해금', ' unlocked') +
            '</b></span>';
        this.#notice.hidden = false;
        this.#fillPictures();
        this.#noticeTimer = setTimeout(this.#announce.bind(this), 3600);
    }

    celebrate(type) {
        if (!CHALLENGES[type]) return;
        this.#backlog.push(type);
        if (!this.#notice.hidden && this.#notice.dataset.status !== 'progress') return;
        clearTimeout(this.#noticeTimer);
        this.#announce();
    }

    sync(v, screen, language) {
        this.#state = v;
        const enabled = !!ChallengeLedger.view(v) && (screen === 'play' || screen === 'build') && v.status === 'playing';
        this.#opener.hidden = !enabled || screen !== 'play';
        this.#build.hidden = !enabled || screen !== 'build';
        if (!enabled) {
            this.#tracker.hidden = true;
            this.#previousLanding = undefined;
            if (this.#dialog.open) this.#close();
            clearTimeout(this.#noticeTimer);
            this.#backlog.length = 0;
            this.#notice.hidden = true;
            return;
        }
        const record = ChallengeLedger.view(v);
        const total = record.unlocked.length;
        const landing = record.progress.ram ?? 0;
        if (
            this.#previousLanding != null &&
            landing > this.#previousLanding &&
            ChallengePanel.locked(v, 'ram') &&
            screen === 'play' &&
            this.#notice.hidden &&
            !this.#tracked
        ) {
            // A partial landing is a personal best, not an accumulated kill count.
            this.#notice.dataset.status = 'progress';
            this.#notice.innerHTML =
                this.#rewardArt('ram') +
                '<span><small>' +
                this.name('ram') +
                ' · ' +
                this.#tr('진행 중 · 최고 ', 'In progress · Best ') +
                this.meter('ram') +
                '</small><b>' +
                this.condition('ram') +
                '</b></span>';
            this.#notice.hidden = false;
            this.#fillPictures();
            this.#noticeTimer = setTimeout(this.#announce.bind(this), 2600);
        }
        this.#previousLanding = landing;
        if (this.#locale !== language || this.#lastCount !== total) {
            this.#lastCount = total;
            this.#locale = language;
            const short = total + '/' + types.length;
            for (const button of [this.#opener, this.#build]) {
                button.title = this.#tr('도전 과제', 'Challenges') + ' · ' + short;
                button.setAttribute('aria-label', button.title);
                button.innerHTML = trophy + '<small>' + short + '</small>';
            }
        }
        if (this.#dialog.open) this.#render();
        this.#renderTracker(screen);
    }

    #inspect(e) {
        const item = e.target.closest('[data-availability=locked]');
        if (item) this.show(item.dataset.pattern);
    }
}
