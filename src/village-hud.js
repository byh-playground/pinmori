import { DomValue } from './game-dom.js';
import { CONFIG, CORE_REPAIR_COST, CORE_REPAIR_HP, getView, battleReports, getCampaignBoard } from '@game/sim';
import { rulesOf } from './mode-rules.js';
import { ExplorationContacts } from './exploration.js';
import { VillageIdentity } from './village-identity.js';

export class VillageHud {
    #host;
    constructor(host) { this.#host = host; }
    watchBattle(point) {
        this.#host.fieldCamera.resume();
        this.#host.battleView.watch(point);
    }

    updateBattleView() {
        const hud = this.#host.element('battle-hud');
        const playing = this.#host.screenSession.screen === 'play' && rulesOf(this.#host.appScenes.state).localRadar &&
            this.#host.appScenes.state.openWorld && this.#host.appScenes.state.status === 'playing';
        if (!this.#host.fieldCamera.following) this.#host.battleView.clear();
        const target = playing && ExplorationContacts.target(this.#host.appScenes.state);
        hud.hidden = !target || document.body.classList.contains('map-open') || Boolean(this.#host.resourcePanel.focus);
        if (!hud.hidden) {
            const name = this.#host.encounterName(target);
            const label = this.#host.element('battle-name');
            DomValue.setText(label, name);
            const description = target.identity ? name + ' · ' + this.#host.minimapPanel.villageRecord(target) : name;
            DomValue.setAttribute(label, 'title', description);
            DomValue.setAttribute(label, 'aria-label', description);
            label.style.color = target.identity ? VillageIdentity.insignia(target.identity).color : '';
            DomValue.setText(this.#host.element('battle-health'), Math.ceil(target.hp).toLocaleString() + ' / ' + target.maxHp.toLocaleString());
            this.#host.element('battle-bar').style.width = Math.max(0, 100 * target.hp / target.maxHp) + '%';
            DomValue.setText(this.#host.element('battle-focus'), this.#host.tr('전투 보기', 'View fight'));
        }
        if (playing) this.#host.battleView.present(this.#host.appScenes.state, target, this.#host.renderer, this.#host.sees);
    }

    updateVillageStatus() {
        const hp = Math.max(0, this.#host.appScenes.state.base.hp / this.#host.appScenes.state.base.maxHp),
            health = Math.ceil(hp * 100) + '%';
        const surge = this.#host.appScenes.state.elapsedMs < battleReports.read(this.#host.appScenes.state)?.warningUntilMs;
        const critical = hp < 0.3 || surge;
        document.querySelector('.village-status').classList.toggle('core-surge', surge);
        const hpLabel = this.#host.element('core-hp');
        DomValue.setText(hpLabel, critical ? '! ' + health : health);
        DomValue.setAttribute(hpLabel, 'aria-label', critical ? this.#host.tr('위험 · ', 'Danger · ') + health : health);
        const bar = this.#host.element('core-bar').style;
        const width = hp * 100 + '%';
        const background = critical ? 'var(--danger)' : 'var(--success)';
        if (bar.width !== width) bar.width = width;
        if (bar.backgroundColor !== background) bar.backgroundColor = background;
        // 수리 버튼은 코어가 다쳤을 때만 보인다.
        if (this.#host.element('repair-button').hidden !== hp >= 1) this.#host.element('repair-button').hidden = hp >= 1;
        DomValue.setAttribute(
            this.#host.element('repair-button'),
            'title',
            this.#host.tr(`부품 ${CORE_REPAIR_COST.parts} · 전류 ${CORE_REPAIR_COST.energy} → 체력 최대 +${CORE_REPAIR_HP}`,
                `${CORE_REPAIR_COST.parts} parts · ${CORE_REPAIR_COST.energy} power → up to +${CORE_REPAIR_HP} HP`),
        );
    }

    updateHUD() {
        this.#host.updateFieldSights();
        this.#host.updateDefeatCinematic(performance.now());
        if (!this.#host.appScenes.state || (this.#host.screenSession.screen === 'main' && !this.#host.diagnosticsEnabled)) return;
        const view = getView(this.#host.appScenes.state);
        if (this.#host.diagnosticsEnabled) this.#host.diagnosticStateView.update(CONFIG.version, this.#host.appScenes.state, view, this.#host.renderer.stats);
        if (this.#host.screenSession.screen === 'main') return;
        this.#host.fieldGuide.observe(this.#host.appScenes.state);
        this.#host.challengeUI.sync(this.#host.appScenes.state, this.#host.screenSession.screen, this.#host.settings.language);
        this.#host.fieldGuide.active.setView(view);
        document.body.classList.toggle('board-map', this.#host.usesBoardMinimap() && this.#host.screenSession.screen === 'play');
        this.#host.minimapPanel.updateMapPortalControls();
        this.#host.minimapPanel.discoverMapResources();

        DomValue.setText(this.#host.element('population'), view.population);
        DomValue.setText(this.#host.element('population-cap'), ` / ${view.cap}`);
        DomValue.setText(this.#host.element('parts'), Math.floor(this.#host.appScenes.state.resources.parts).toLocaleString());
        DomValue.setText(this.#host.element('energy'), Math.floor(this.#host.appScenes.state.resources.energy).toLocaleString());
        DomValue.setText(this.#host.element('energy-cap'), ` / ${this.#host.appScenes.state.energyCap}`);
        this.#host.updateResourceUI(view);
        const board = this.#host.appScenes.state.openWorld ? getCampaignBoard(this.#host.appScenes.state) : this.#host.appScenes.state.unlockedBoard;
        DomValue.setText(this.#host.element('map-region'), this.#host.boardName(CONFIG.boards[board]));
        this.updateVillageStatus();
        this.updateBattleView();
        const incoming = this.#host.appScenes.state.openWorld && rulesOf(this.#host.appScenes.state).localRadar && ExplorationContacts.observe(this.#host.appScenes.state).incoming;
        this.#host.combatHud.update(this.#host.appScenes.state, this.#host.screenSession.screen === 'play' && !document.body.classList.contains('map-open'),
            this.#host.issue, this.#host.tr, (...args) => this.#host.minimapPanel.worldDirection(...args), this.#host.scenePaused(), this.#host.encounterName, incoming);
        if (this.#host.planning.active) this.#host.updateFacilityPlanning();
        else if (this.#host.screenSession.screen === 'build') this.#host.updateFacilityBrowser();
        if (this.#host.expeditionMode() && this.#host.appScenes.state.status !== 'playing' && !this.#host.screenSession.resultShown && !this.#host.defeatCinematic.active) this.#host.showResult();

    }
}
