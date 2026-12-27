import { DomValue, GameIcons } from './game-dom.js';
import { GUIDE_STEPS } from '@game/guide';
import { getCombatAlert, getPortalTravel } from '@game/sim';
import { rulesOf } from './mode-rules.js';
import { ExplorationContacts } from './exploration.js';

// Owns tutorial card, target highlights and offered user actions. The guide
// session remains the owner of progression. The view observes only real state.
export class GuidePanelView {
    #port;
    constructor(port) {
        this.#port = port;
    }
    #targetLabel(target, growthRoute) {
        const { tr, attackLabel } = this.#port;
        const labels = {
            '#cmd-attack': tr('진격 선택', `Select ${attackLabel}`),
            '#cmd-move': tr('이동 선택', 'Select Move'),
            '#close-growth': tr('전장', 'Field'),
            '#growth-button': tr('건설', 'Build'),
        };
        return (
            labels[target] ??
            (target.startsWith('[data-pattern')
                ? tr('배치', 'Place')
                : growthRoute === 'radar' && target !== '#facility-mode-manage'
                  ? tr('건물', 'Buildings')
                  : target === '#facility-mode-manage'
                    ? tr('시설 관리', 'Facilities')
                    : tr('병종', 'Units'))
        );
    }
    #focusAction({ focusHunt, focusParts, focusCell }, label) {
        if (!(focusHunt || focusParts || focusCell)) return label;
        const { guide, tr, focusGuideHunt, focusGuideParts, focusVillage } = this.#port;
        label ||= focusHunt
            ? tr('적 마을', 'Enemy village')
            : focusParts
              ? tr('부품 위치', 'Find parts')
              : tr('자리 보기', 'Show cell');
        guide.offerAction(focusHunt ? focusGuideHunt : focusParts ? focusGuideParts : focusVillage);
        return label;
    }
    #renderAction(button, content) {
        const { guide: fieldGuide, tr, visibleElement, attackLabel } = this.#port;
        const trackerActions = {
            advance: ['진격', attackLabel],
            move: ['이동', 'Move'],
            resume: ['이동 재개', 'Resume'],
            scout: ['정찰', 'Scout'],
        };
        const { use, action, target } = content;
        let label = content.actionLabel ?? (action ? tr(...trackerActions[action]) : '');
        fieldGuide.offerAction(use ?? null);
        if (!use) label = this.#focusAction(content, label);
        if (!fieldGuide.hasAction && target) {
            label = this.#targetLabel(target, content.growthRoute);
            fieldGuide.offerAction(() => visibleElement(target)?.click());
        }
        button.hidden = !fieldGuide.hasAction;
        DomValue.setText(button, label);
        DomValue.setAttribute(button, 'data-action', action ?? '');
        if (label) DomValue.setAttribute(button, 'aria-label', label + ' · ' + content.title);
    }

    render({ state, campaign, screen, modalOpen, resourceFocus, guideOff }) {
        const { guide: fieldGuide } = this.#port;
        fieldGuide.observe(state);
        const expedition = rulesOf(state).localRadar;
        const active =
            state.openWorld &&
            state.status === 'playing' &&
            expedition &&
            (screen === 'play' || screen === 'build') &&
            !modalOpen &&
            !resourceFocus;
        const wasScoutFight = GUIDE_STEPS[fieldGuide.active.step]?.id === 'scout-fight';
        if (active && expedition && !guideOff && wasScoutFight)
            fieldGuide.active.observeScout(ExplorationContacts.observe(state));
        const step = active && expedition && !guideOff ? fieldGuide.active.advance(state) : GUIDE_STEPS.length;
        const id = GUIDE_STEPS[step]?.id;
        const open = this.#port.body.classList.contains('map-open');
        const looking = fieldGuide.inspected && screen === 'play' && state === campaign;
        const teaching = !looking && Boolean(id) && !getPortalTravel(state);
        // Rally and a distant scout objective must not compete for the same tap.
        const defending =
            active &&
            screen === 'play' &&
            id === 'scout-fight' &&
            (getCombatAlert(state)?.danger || this.#port.battleReport(state)?.warningUntilMs > state.elapsedMs);
        const shown = active && !open && !defending && (teaching || screen === 'play');
        const content = this.#content({ shown, teaching, id, screen, state, looking, wasScoutFight, step });
        this.#renderCard({ shown, looking, teaching, id, step, content });
    }
    #content({ shown, teaching, id, screen, state, looking, wasScoutFight, step }) {
        const { guide: fieldGuide, selectCommand, sightContent, guideContent, expeditionGoalContent } = this.#port;
        if (shown && teaching && id === 'jump' && screen === 'play' && !fieldGuide.active.jumpLessonShown) {
            fieldGuide.active.showJumpLesson();
            if (state.order.type !== 'attack') selectCommand('move');
        }
        let content = {};
        if (shown)
            content = looking
                ? sightContent(fieldGuide.inspected)
                : teaching
                  ? guideContent(id)
                  : expeditionGoalContent();
        if (shown && wasScoutFight && fieldGuide.active.scout?.won && step === GUIDE_STEPS.length)
            fieldGuide.active.announceScout(true);
        if (shown && !teaching && !looking && fieldGuide.active.scout?.announced && content.action === 'advance') {
            const advance = content.use;
            content.use = () => {
                fieldGuide.active.announceScout(false);
                advance();
            };
        }

        return content;
    }
    #renderCard({ shown, looking, teaching, id, step, content }) {
        const { guide: fieldGuide, tr, element: $ } = this.#port;
        const root = $('guide');
        const locate = $('guide-action');
        if (root.hidden === shown) root.hidden = !shown;
        this.#port.body.classList.toggle('objective-visible', shown);
        if (!shown) {
            fieldGuide.offerAction(null);
            locate.hidden = true;
            fieldGuide.routeGrowth(null);
            return;
        }
        const { title, detail, growthRoute } = content;
        fieldGuide.routeGrowth(growthRoute ?? null);
        this.#renderAction(locate, content);
        DomValue.setText($('guide-title'), title);
        const guideDetail = $('guide-detail');
        DomValue.setText(guideDetail, detail ?? '');
        guideDetail.hidden = !detail;
        const count = $('guide-count');
        count.hidden = !teaching;
        if (teaching) {
            DomValue.setText(count, `${step + 1}/${GUIDE_STEPS.length}`);
            DomValue.setAttribute(
                count,
                'aria-label',
                tr(
                    `튜토리얼 ${GUIDE_STEPS.length}단계 중 ${step + 1}단계`,
                    `Tutorial step ${step + 1} of ${GUIDE_STEPS.length}`,
                ),
            );
        }
        $('guide-skip').hidden = !teaching && !looking;
        DomValue.setText($('guide-skip'), looking ? tr('복귀', 'Back') : tr('건너뛰기', 'Skip'));
        DomValue.setAttribute(
            $('guide-skip'),
            'aria-label',
            looking ? tr('내 마을로 복귀', 'Back to village') : tr('튜토리얼 건너뛰기', 'Skip tutorial'),
        );
        this.#markers(content, teaching, id);
    }
    #markers(content, teaching, id) {
        const { element: $, tr, visibleElement } = this.#port;
        const { enemyPoint, point, target } = content;
        const enemyLabel = $('guide-enemy');
        enemyLabel.hidden = !enemyPoint;
        if (enemyPoint) {
            DomValue.setText(
                enemyLabel.lastElementChild,
                teaching && id !== 'scout-fight' ? tr('약한 적 마을', 'Weak enemy village') : '',
            );
            const x = Math.round(enemyPoint.x);
            const y = Math.round(enemyPoint.y - 8);
            enemyLabel.style.transform = `translate(${x}px,${y}px) translate(-50%,-100%)`;
        }
        const element = target && visibleElement(target);
        const box = element
            ? element.getBoundingClientRect()
            : point && { x: point.x - 28, y: point.y - 28, width: 56, height: 56 };
        const ring = $('guide-ring');
        const aim = id === 'jump' && Boolean(point);
        if (ring.classList.contains('jump-aim') !== aim) {
            ring.classList.toggle('jump-aim', aim);
            ring.innerHTML = aim ? GameIcons.svg('pointer') : '';
        }
        ring.hidden = !box;
        if (!box) return;
        ring.style.transform = `translate(${Math.round(box.x - 5)}px, ${Math.round(box.y - 5)}px)`;
        ring.style.width = `${Math.round(box.width + 10)}px`;
        ring.style.height = `${Math.round(box.height + 10)}px`;
    }
}
