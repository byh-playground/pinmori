import { DomValue } from './game-dom.js';
import { deterministicMath as DMath } from './simulation-sdk.js';
import { VillageJump } from './village-jump.js';
import { PORTAL } from '@game/content';
import { rulesOf } from './mode-rules.js';
import { ExplorationContacts } from './exploration.js';

export class FieldInputController {
    #host;
    constructor(host) { this.#host = host; }
    selectCommand(command) {
        if (command === 'recall') {
            this.#host.issue({ type: 'recall' });
            this.#host.fieldCommands.reset();
            this.#host.hudPulses.command('recall');
            this.#host.toast(this.#host.tr('집결 명령을 내렸어요.', 'Rally ordered.'));
        } else this.#host.fieldCommands.select(command);
        this.updateCommandBar();
        if (command === 'attack' && this.#host.expeditionMode()) this.#host.focusGuideHunt();
    }

    updateCommandBar() {
        document.querySelectorAll('[data-command]').forEach((el) => {
            const selected = el.dataset.command === this.#host.fieldCommands.selected;
            el.classList.toggle('selected', selected);
            if (el.dataset.command !== 'recall') DomValue.setAttribute(el, 'aria-pressed', selected);
        });
        DomValue.setText(this.#host.element('speed-button'), `${this.#host.session.speed}×`);
    }

    acceptFieldTap(x, y) {
        if (this.#host.defeatCinematic.active || this.#host.screenSession.modalOpen || document.hidden || document.elementFromPoint(x, y) !== this.#host.element('world'))
            return false;
        if (this.#host.resourcePanel.focus) {
            this.#host.closeResourceDetails();
            return false;
        }
        return true;
    }

    pointCommand(x, y, selectDeck = false) {
        if (!this.#host.fieldRoutes.includes(this.#host.screenSession.screen) || this.#host.screenSession.screen === 'build') return;
        if (!this.acceptFieldTap(x,y) || this.#host.scenePaused()) {
            if (this.#host.multiplayerMode() && this.#host.fieldCommands.selected === 'move')
                this.#host.multiplayerSession.connection?.noteMoveBlocked(this.#host.scenePaused() ? 'scene-paused' : 'tap-not-on-field');
            return;
        }
        if (selectDeck && this.#host.fieldCommands.selected === 'attack' && this.#host.openConstructionCell(x, y)) return;
        const point = this.#host.renderer.screenToWorld(x, y);
        this.#host.fieldPointers.hover(point);
        const portal = ExplorationContacts.observe(this.#host.appScenes.state).portals.find((p) => DMath.hypot(point.x - p.x, point.y - p.y) <= PORTAL.radius);
        if (portal) {
            this.#host.issue({ type: 'portal', to: portal.to });
            this.#host.fieldCamera.resume();
            return;
        }
        if (this.#host.fieldCommands.selected === 'attack') this.#attackAt(x, y, point);
        else this.#host.issue({ type: 'move', x: point.x, y: point.y });
    }

    #attackAt(x, y, point) {
        const nearest = this.#host.renderer.pickHostile(this.#host.appScenes.state, x, y);
        if (nearest?.isCore && rulesOf(this.#host.appScenes.state).localRadar)
            return this.#host.minimapPanel.advanceOnVillage(nearest, true);
        this.#host.issue(
            nearest
                ? { type: 'attack', x: nearest.x, y: nearest.y, targetId: nearest.id, ...(nearest.part != null && {targetPart:nearest.part}) }
                : { type: 'attack', x: point.x, y: point.y },
        );
    }

    fieldJumpAllowed(x, y) {
        return Boolean(this.#host.screenSession.screen === 'play' && this.#host.appScenes.state && rulesOf(this.#host.appScenes.state).villageJump &&
            !this.#host.resourcePanel.focus && !document.body.classList.contains('map-open') && !this.#host.scenePaused() &&
            document.elementFromPoint(x, y) === this.#host.element('world') && VillageJump.ready(this.#host.appScenes.state.base, this.#host.appScenes.state.elapsedMs));
    }
}
