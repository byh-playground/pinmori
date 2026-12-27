import { DomValue } from './game-dom.js';
import { ChallengePanel } from './challenge-ui.js';
import { getRectPreview, getMovePreview, getBuildingAtCell } from '@game/sim';

export class DeckPlacementInput {
    #host;
    constructor(host) { this.#host = host; }
    openConstructionCell(x, y) {
        const cell = this.#host.renderer.screenToBuildCell(x, y, this.#host.appScenes.state);
        if (!cell.inBounds) return false;
        const { col, row } = cell;
        const building = getBuildingAtCell(this.#host.appScenes.state, col, row);
        if (building) {
            this.inspectBuilding(building);
            return true;
        }
        this.enterPlacement(this.#host.planning.type);
        return true;
    }

    enterPlacement(item = this.#host.planning.type) {
        this.#host.navigation.navigate({ screen: 'build', item, query: 'stage=place' });
    }

    inspectBuilding(building) {
        if (this.#host.planning.mode === 'place') return;
        const route = {
            screen: 'build',
            item: this.#host.blockOf(building.type),
            query: { stage: 'manage', building: String(building.id) },
        };
        if (this.#host.planning.mode === 'manage' || this.#host.planning.mode === 'move') this.#host.navigation.replace(route);
        else this.#host.navigation.navigate(route);
    }

    previewCell(col, row) {
        if (!this.#host.planning.placing) return;
        this.#host.fieldPointers.hoverCell(col, row);
        const check = getMovePreview(this.#host.appScenes.state, this.#host.planning.id, col, row);
        this.#host.element('build-reason').classList.toggle('invalid', !check.ok);
        DomValue.setText(this.#host.element('build-reason'),check.ok ? this.#host.tr('이 칸으로 재배치', 'Move to this cell') : this.#host.buildCheckReason(check));
        return check;
    }

    frameVillageInPanel() {
        if (!this.#host.renderer || !this.#host.appScenes.state || !this.#host.fieldCamera.following || this.#host.screenSession.screen !== 'build') return;
        const panel = this.#host.element('growth-panel').getBoundingClientRect();
        const bar = document.querySelector('.resourcebar').getBoundingClientRect();
        const controls = document.querySelector('.commandbar').getBoundingClientRect();
        const below = panel.left < innerWidth * 0.1 && panel.right > innerWidth * 0.9;
        const top = bar.bottom + 8;
        const right = below ? innerWidth : panel.left;
        const panelBottom = below ? panel.top : controls.height ? controls.top : innerHeight;
        const inManagement = this.#host.planning.mode === 'manage' || this.#host.planning.mode === 'move';
        const bottom = inManagement
            ? Math.min(panelBottom, this.#host.element('facility-world-status').getBoundingClientRect().top)
            : panelBottom;
        const area = {
            left: 8,
            top,
            width: Math.max(1, right - 16),
            height: Math.max(1, bottom - top - 8),
        };
        if (area.width >= 140 && area.height >= 100)
            this.#host.renderer.focusVillage(this.#host.appScenes.state, { planning: this.#host.planning.active, area });
    }

    scheduleVillageFrame() {
        this.#host.presentationFrames.requestLayout(() => {
            if (this.#host.screenSession.screen === 'build') {
                const height = this.#host.element('growth-panel').getBoundingClientRect().height;
                document.body.style.setProperty('--facility-panel-height', `${height}px`);
            }
            this.frameVillageInPanel();
        });
    }

    focusVillage() {
        this.#host.fieldGuide.leaveInspection();
        this.#host.battleView.clear();
        this.#host.fieldCamera.resume();
        if (this.#host.screenSession.screen === 'build') this.frameVillageInPanel();
        else this.#host.renderer.focus(this.#host.appScenes.state.base.x + (this.#host.renderer.narrow ? 112 : 240), this.#host.appScenes.state.base.y - 10, true);
    }

    manageOnVillage(x, y) {
        if (this.#host.planning.mode !== 'manage' || this.#host.appScenes.state?.status !== 'playing' || !this.#host.acceptFieldTap(x, y)) return;
        const cell = this.#host.renderer.screenToBuildCell(x, y, this.#host.appScenes.state);
        const building = cell.inBounds ? getBuildingAtCell(this.#host.appScenes.state, cell.col, cell.row) : null;
        if (building) this.inspectBuilding(building);
        else if (this.#host.planning.id !== null)
            this.#host.navigation.replace({ screen: 'build', item: this.#host.planning.type, query: { stage: 'manage' } });
    }

    placeOnVillage(x, y) {
        if (!this.#host.planning.placing || this.#host.appScenes.state?.status !== 'playing') return;
        if (!this.#host.acceptFieldTap(x, y)) {
            if (!this.#host.screenSession.modalOpen && !this.#host.resourcePanel.focus)
                this.#host.toast(this.#host.tr('마을 위의 격자를 눌러주세요.', 'Tap a grid cell on the village.'), true);
            return;
        }
        const cell = this.#host.renderer.screenToBuildCell(x, y, this.#host.appScenes.state);
        this.#host.fieldPointers.hover(cell.inBounds ? cell : null);
        if (!cell.inBounds) {
            this.#host.fieldPointers.clearCell();
            this.#host.toast(this.#host.tr('마을 위의 격자를 눌러주세요.', 'Tap a grid cell on the village.'), true);
            return;
        }
        const check = this.previewCell(cell.col, cell.row);
        if (!check.ok) {
            this.#host.toast(this.#host.buildCheckReason(check), true);
            return;
        }
        if (this.#host.planning.mode === 'move') this.#host.issue({ type: 'moveFacility', buildingId: this.#host.planning.id, col: cell.col, row: cell.row });
    }

    clearRectangle() {
        this.#host.planning.gesture.cancel();
        this.#host.rectPicker.close();
    }

    sampleRectangle(x, y) {
        const end = this.#host.renderer.screenToBuildCell(x, y, this.#host.appScenes.state);
        this.#host.planning.gesture.sample(end, end.inBounds && document.elementFromPoint(x, y) === this.#host.element('world'), this.#host.tabTypes,
            (type, col, row, w, h) => getRectPreview(this.#host.appScenes.state, type, col, row, w, h), this.#host.facilityCatalog.tab === 'machine');
    }

    confirmRectangle(buildingType, inspectedLock = false) {
        if (!this.#host.planning.gesture.footprint || !this.#host.planning.gesture.release || this.#host.planning.mode !== 'place') return;
        const { col, row, w, h } = this.#host.planning.gesture.footprint;
        if (!this.#host.tabTypes(w, h).includes(buildingType)) return this.clearRectangle();
        if (inspectedLock || ChallengePanel.locked(this.#host.appScenes.state, buildingType)) return this.#host.challengeUI.show(buildingType);
        const check = getRectPreview(this.#host.appScenes.state, buildingType, col, row, w, h);
        this.clearRectangle();
        if (!check.ok) return this.#host.toast(this.#host.buildCheckReason({ ...check, chain: { type: buildingType } }), true);
        this.#host.issue({ type: 'buildRect', buildingType, col, row, w, h });
    }
}
