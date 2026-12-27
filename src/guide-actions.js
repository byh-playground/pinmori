import { GUIDE_STEPS } from '@game/guide';
import { rulesOf } from './mode-rules.js';
import { ExplorationContacts } from './exploration.js';
import { getPortalTravel } from '@game/sim';

// Owns tutorial focus and validated command presentation; authoritative commands still use the existing engine gateway.
export class GuideActions {
    #port;
    constructor(port) {
        this.#port = port;
    }
    focusGuideHunt({ allowPaused = false } = {}) {
        const { fieldGuide, screenSession, appScenes, document, scenePaused, settings, guideTargets } = this.#port;

        if (
            GUIDE_STEPS[fieldGuide.active.step]?.id !== 'hunt' ||
            screenSession.screen !== 'play' ||
            appScenes.state.status !== 'playing' ||
            screenSession.modalOpen ||
            document.hidden ||
            (!allowPaused && scenePaused()) ||
            settings.guideOff
        )
            return false;
        const hunt = guideTargets.guideHuntTarget();
        if (!hunt) return false;
        // Leave room above the projected ground point for the raised enemy label.
        this.frameGuidePoints([hunt], 64);
        return true;
    }

    frameFirstHuntOnReturn() {
        const { fieldGuide, appScenes, fieldCommands } = this.#port;

        if (
            fieldGuide.active.huntFramed ||
            appScenes.state.order.type === 'attack' ||
            fieldCommands.selected !== 'attack' ||
            !rulesOf(appScenes.state).localRadar ||
            !appScenes.state.openWorld
        )
            return;
        fieldGuide.active.setHuntFramed(this.focusGuideHunt({ allowPaused: true }));
    }

    frameGuidePoints(targets, headroom = 0) {
        const { setMapOpen, fieldCamera, $, innerWidth, innerHeight, renderer, appScenes, renderGuide } = this.#port;

        setMapOpen(false);
        fieldCamera.manual();
        const top = Math.max(130, $('guide').getBoundingClientRect().bottom + 8) + headroom;
        const area = { left: 28, top, width: innerWidth - 56, height: innerHeight - 90 - top };
        renderer.focusVillage(appScenes.state, {
            area: area.width > 40 && area.height > 40 ? area : undefined,
            targets,
        });
        renderGuide();
    }

    focusGuideParts(includeLoot = false) {
        const { screenSession, appScenes, guideTargets, setMapOpen, toast, tr, fieldGuide, selectCommand } = this.#port;

        if (screenSession.screen === 'build') screenSession.closeToPlay(appScenes.state?.mode);
        const target = guideTargets.salvageTarget(includeLoot);
        if (!target) {
            setMapOpen(true);
            toast(
                tr(
                    '회로 지도에서 광맥이나 적 마을을 찾아요.',
                    'Look for a deposit or enemy village on the circuit map.',
                ),
            );
            return;
        }
        fieldGuide.active.setSalvage({ id: target.node.id, tick: appScenes.state.tick, target });
        this.frameGuidePoints(target.point ? [target.point, target.node] : [target.node]);
        if (includeLoot) {
            selectCommand('move');
            toast(
                target.point
                    ? tr('부품 옆 빈 땅을 눌러 마을을 옮기세요.', 'Tap the ground near the parts to move there.')
                    : tr('일꾼이 회수할 수 있는 거리예요.', 'Workers are within collecting range.'),
            );
        }
    }

    advanceScoutSearch(presented) {
        const {
            screenSession,
            settings,
            fieldGuide,
            appScenes,
            renderGuide,
            fieldObjectives,
            movingToGoal,
            sendScout,
        } = this.#port;

        if (
            screenSession.screen !== 'play' ||
            settings.guideOff ||
            GUIDE_STEPS[fieldGuide.active.step]?.id !== 'scout-fight'
        )
            return;
        const view = ExplorationContacts.observe(appScenes.state);
        if (
            !view.reading ||
            fieldGuide.active.scoutRecommendation(appScenes.state, view) ||
            !(view.power.troops > 0) ||
            getPortalTravel(appScenes.state)
        )
            return renderGuide();
        const point = fieldObjectives.scout(view);
        if (point !== presented || movingToGoal({ kind: 'scout', point })) return renderGuide();
        sendScout(view, point);
    }

    advanceScoutFight(presented) {
        const {
            scenePaused,
            toast,
            tr,
            fieldGuide,
            settings,
            appScenes,
            renderGuide,
            selectCommand,
            fieldCamera,
            issue,
            sees,
        } = this.#port;

        if (scenePaused()) return toast(tr('원정을 계속한 뒤 진격하세요.', 'Resume first to advance.'), true);
        if (GUIDE_STEPS[fieldGuide.active.step]?.id !== 'scout-fight' || settings.guideOff) return;
        const view = ExplorationContacts.observe(appScenes.state);
        const target = fieldGuide.active.scoutRecommendation(appScenes.state, view);
        if (!target || target !== presented) return renderGuide();
        if (view.power.troops <= 0) return toast(tr('병영에서 충원 중이에요.', 'Waiting for reinforcements.'), true);
        const id = target.id;
        const point = { x: target.x, y: target.y };
        fieldGuide.active.commitScoutOrder(appScenes.state, point);
        selectCommand('attack');
        fieldCamera.resume();
        issue({ type: 'attack', ...point, targetId: sees(point) ? id : null });
    }
}
