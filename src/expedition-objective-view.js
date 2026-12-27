import { FieldObjectives } from './field-objectives.js';
import { CONFIG, getPortalTravel } from '@game/sim';
import { rulesOf } from './mode-rules.js';
import { ExplorationContacts } from './exploration.js';
import { ExpeditionGoal } from './expedition-goal.js';
import { GUIDE_STEPS } from '@game/guide';

export class ExpeditionObjectiveView {
    #host;
    constructor(host) { this.#host = host; }
    sendScout(view, point) {
        if (this.#host.scenePaused())
            return this.#host.toast(this.#host.tr('원정을 계속한 뒤 이동하세요.', 'Resume before moving.'), true);
        if (this.#host.appScenes.state.base.jump || getPortalTravel(this.#host.appScenes.state) || view.power.troops <= 0) return;
        if (!this.#host.fieldObjectives.noteScout(view, point)) return;
        this.#host.minimapPanel.goToFieldPoint('move', point);
    }

    expeditionGoal(view = ExplorationContacts.observe(this.#host.appScenes.state)) {
        const ready = this.#host.settings.guideOff || this.#host.fieldGuide.active.step >= GUIDE_STEPS.length;
        const travel = getPortalTravel(this.#host.appScenes.state);
        return ExpeditionGoal.resolve(view, this.#host.appScenes.state.openedRegions, this.#host.fieldObjectives.tracked, travel,
            ready && !travel ? this.#host.fieldObjectives.recommend(view) : undefined, this.#host.appScenes.state.clearedRegions.includes(view.boardId));
    }

    trackExpeditionGoal(kind, point) {
        if (!this.#host.appScenes.state.openWorld || !rulesOf(this.#host.appScenes.state).localRadar) return;
        this.#host.fieldObjectives.track(this.#host.appScenes.state, kind, point);
    }

    goalDirection(point, visibleMarker) {
        if (!point || visibleMarker) return '';
        const { label, distance } = this.#host.minimapPanel.worldDirection(point);
        return `${label} · ${distance.toLocaleString(this.#host.settings.language)}`;
    }

    movingToGoal(goal) { return FieldObjectives.matchesMovement(this.#host.appScenes.state, goal, this.#host.fieldObjectives.tracked); }

    expeditionGoalContent() {
        const view = ExplorationContacts.observe(this.#host.appScenes.state);
        const goal = this.expeditionGoal(view);
        const moving = this.movingToGoal(goal);
        const action = goal.kind === 'fight' && !(view.power.troops > 0) ? null : ExpeditionGoal.action(goal, moving);
        const use = action && (() => this.useExpeditionGoal(goal, action));
        const position = this.goalDirection(goal.point);
        switch (goal.kind) {
            case 'portal': return this.#portalCard(goal,position,action,use);
            case 'deposit': return this.#depositCard(goal,position,action,use,moving);
            case 'fight': return this.#fightCard(goal,position,action,use,moving,view);
            case 'scout': return this.#scoutCard(position,action,use,moving);
            case 'reinforce': return this.#reinforceCard();
            case 'gate': return this.#gateCard(goal,position,action,use,moving,view);
        }
        return { title: this.#host.tr('주변 기판 탐험하기', 'Explore nearby circuits'),
            actionLabel: this.#host.tr('지도', 'Map'), use: () => this.#host.setMapOpen(true) };
    }

    #portalCard(goal,position,action,use) {
        const name = this.#host.boardName(CONFIG.boards[goal.point.to]);
        return {
            title: goal.travel?.held ? this.#host.tr(`${name} 이동 중단`, `${name}: travel paused`)
                : goal.travel ? this.#host.tr(`${name} 이동 중`, `Travelling to ${name}`) : this.#host.tr(`${name} 포털`, `${name} portal`),
            detail: this.#host.joinStatus(position,
                goal.travel?.held && this.#host.tr('⚠ 경로에 적이 있어요', '⚠ Enemies on the route'),
                goal.travel?.waiting && this.#host.tr('도착 지점 찾는 중', 'Finding a landing spot')),
            action, use,
        };
    }

    #depositCard(goal,position,action,use,moving) {
        return {
            title: moving ? this.#host.tr('광맥으로 이동 중', 'Travelling to deposit') : this.#host.tr('광맥에서 부품 모으기', 'Gather parts from a deposit'),
            detail: this.#host.joinStatus(position, goal.point.parts ? this.#host.tr('부품 ', 'Parts ') + Math.floor(goal.point.parts).toLocaleString() : ''),
            action, use,
        };
    }

    #fightCard(goal,position,action,use,moving,view) {
        const target = goal.point;
        const name = target.kind === 'gate' ? this.#host.minimapPanel.strongholdLabel(target) : this.#host.minimapPanel.compactVillageName(target, false);
        const warning = !(view.power.troops > 0) ? this.#host.tr('병력 충원 중', 'Replenishing squads')
            : target.order && target.strength > view.power.troops * 1.2 ? this.#host.tr('⚠ 병력 감소', '⚠ Reduced forces')
                : target.routeGate ? this.#host.tr('다음 기판 개방', 'Opens the next board') : '';
        const marker = this.#host.guideTargets.goalMarker(target);
        return { title: moving ? this.#host.tr(`${name} 진격 중`, `Advancing on ${name}`) : name,
            detail: this.#host.joinStatus(marker ? '' : position, warning), action, use, enemyPoint: marker };
    }

    #scoutCard(position,action,use,moving) {
        return {
            title: moving ? this.#host.tr('정찰 중', 'Scouting') : this.#host.tr('다음 적을 찾아 정찰', 'Scout for the next enemy'),
            detail: position, action, use,
        };
    }

    #reinforceCard() {
        return {
            title: this.#host.tr('병력 충원 중', 'Replenishing squads'),
        };
    }

    #gateCard(goal,position,action,use,moving,view) {
        const board = this.#host.boardName(CONFIG.boards[view.boardId]);
        const danger = ['danger', 'extreme'].includes(goal.point.risk) || goal.point.interception;
        return { title: moving ? this.#host.tr(`${board} 거점으로 진격 중`, `Advancing on the ${board} stronghold`)
            : this.#host.tr(`${board} 거점 격파`, `Defeat the ${board} stronghold`),
        detail: this.#host.joinStatus(position, danger ? this.#host.tr('⚠ 위험', '⚠ Danger')
            : !goal.point.power ? this.#host.tr('정찰 전', 'Unscouted') : ''), action, use };
    }

    useExpeditionGoal(presented, action) {
        const current = this.expeditionGoal();
        if (!ExpeditionGoal.same(presented, current) || ExpeditionGoal.action(current, this.movingToGoal(current)) !== action) {
            this.#host.renderGuide();
            return;
        }
        if (current.kind === 'portal') return this.#host.minimapPanel.travelToPortal(current.point.to);
        if (current.kind === 'fight') {
            if (this.#host.scenePaused()) return this.#host.toast(this.#host.tr('원정을 계속한 뒤 진격하세요.', 'Resume first to advance.'), true);
            if (ExplorationContacts.observe(this.#host.appScenes.state).power.troops <= 0) return this.#host.toast(this.#host.tr('병력이 충원되는 중이에요.', 'Waiting for reinforcements.'), true);
            const { point } = current;
            const order = this.#host.fieldObjectives.confirmOrder(point);
            this.#host.selectCommand('attack');
            this.#host.fieldCamera.resume();
            this.#host.issue({ type: 'attack', ...order, targetId: this.#host.sees(point) ? point.id : null });
            this.#host.watchBattle(point);
            return;
        }
        if (current.kind === 'scout') return this.sendScout(ExplorationContacts.observe(this.#host.appScenes.state), current.point);
        if (current.kind === 'gate') return this.#host.minimapPanel.advanceOnGate();
        if (current.kind === 'deposit') return this.#host.minimapPanel.moveToDeposit(current.point);
    }

    locateResource() {
        if (this.#host.resourcePanel.focus === 'parts') {
            const [node] = this.#host.guideTargets.nearbySalvage();
            if (node) {
                this.#host.renderer.focus(node.x, node.y, true);
                this.#host.fieldCamera.manual();
            } else
                this.#host.toast(
                    this.#host.tr(
                        '시야 안에 부품이 없어요. 지도를 열어 주변을 탐색하세요.',
                        'No parts in sight. Open the map to explore nearby.',
                    ),
                );
        } else if (this.#host.screenSession.screen === 'build') this.#host.focusVillage();
        else {
            this.#host.renderer.focusVillage(this.#host.appScenes.state);
            this.#host.fieldCamera.manual();
        }
        this.#host.closeResourceDetails();
    }
}
