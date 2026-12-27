import { DomValue, GameIcons } from './game-dom.js';
import { ChallengePanel } from './challenge-ui.js';
import { CONFIG, getRectPreview, getSquadStatus, getDemolitionPreview, getTurretStatus } from '@game/sim';

export class FacilityPlanningPanel {
    #host;
    constructor(host) { this.#host = host; }
    updateVillageExpansion() {
        const plan = this.#host.getVillageExpansion(this.#host.appScenes.state);
        const button = this.#host.element('village-expand');
        if (!plan) {
            button.disabled = true;
            DomValue.setText(this.#host.element('village-expand-label'), this.#host.tr('확장 확인 중', 'Checking expansion'));
            return;
        }
        const added = plan.nextCells - plan.cells;
        DomValue.setText(this.#host.element('village-grid-level'), this.#host.tr(`마을 Lv.${plan.level}`, `Village Lv.${plan.level}`));
        DomValue.setText(this.#host.element('village-grid-usage'), this.#host.tr(`${plan.cols}×${plan.rows} · ${plan.used}/${plan.cells}칸`,
            `${plan.cols}×${plan.rows} · ${plan.used}/${plan.cells} cells`));
        const price = plan.cost.parts.toLocaleString(this.#host.settings.language);
        const unavailable = plan.code === 'limit' || plan.code === 'inactive';
        button.disabled = !plan.ok || this.#host.previewCommands.has('expand-village');
        button.dataset.level = String(plan.level);
        DomValue.setText(this.#host.element('village-expand-label'), unavailable ? this.#host.tr('확장 한계', 'Grid limit') :
            this.#host.tr(`확장 +${added}칸`, `Expand +${added}`));
        DomValue.setText(this.#host.element('village-expand-cost'), unavailable ? '—' : this.#host.tr(`부품 ${price}`, `${price} parts`));
        const bonus = plan.coreHpGain ? this.#host.tr(`코어 체력 +${plan.coreHpGain}`, `Core HP +${plan.coreHpGain}`) : '';
        button.title = bonus;
        const note = plan.code === 'space'
            ? this.#host.tr('주변 장애물과 마을에서 떨어지세요.', 'Move away from obstacles.')
            : plan.code === 'parts'
              ? this.#host.tr(`부품 ${Math.max(0, plan.cost.parts - Math.floor(this.#host.appScenes.state.resources.parts)).toLocaleString()} 부족`,
                    `${Math.max(0, plan.cost.parts - Math.floor(this.#host.appScenes.state.resources.parts)).toLocaleString()} parts short`)
              : '';
        this.#host.element('village-expand-note').hidden = !note && !bonus;
        this.#host.element('village-expand-note').classList.toggle('bonus', !note);
        DomValue.setText(this.#host.element('village-expand-note'), note || bonus);
    }

    updateFacilityBrowser() {
        this.#host.buildConstructionUI();
        this.updateFacilityMode();
        this.#host.updatePatternList();
    }

    updateFacilityMode() {
        const editing = this.#host.planning.mode === 'manage' || this.#host.planning.mode === 'move';
        this.#host.element('growth-panel').dataset.facilityMode = this.#host.planning.mode;
        this.#host.element('facility-mode-build').innerHTML = GameIcons.svg('swarm') + this.#host.tr('병종', 'Units');
        this.#host.element('facility-mode-utility').innerHTML = GameIcons.svg('build') + this.#host.tr('건물', 'Buildings');
        this.#host.element('facility-mode-machine').innerHTML = GameIcons.svg('chip') + this.#host.tr('기계', 'Machines');
        this.#host.element('facility-mode-manage').innerHTML = GameIcons.svg('settings') + this.#host.tr('관리', 'Manage');
        DomValue.setAttribute(this.#host.element('facility-mode-build'), 'aria-pressed', !editing && this.#host.facilityCatalog.tab === 'barracks');
        DomValue.setAttribute(this.#host.element('facility-mode-utility'), 'aria-pressed', !editing && this.#host.facilityCatalog.tab === 'socket');
        DomValue.setAttribute(this.#host.element('facility-mode-machine'), 'aria-pressed', !editing && this.#host.facilityCatalog.tab === 'machine');
        DomValue.setAttribute(this.#host.element('facility-mode-manage'), 'aria-pressed', editing);
    }

    powerLinkLabel() {
        const saving = this.#host.fieldGuide.active.view.economy.linkSaving * 100;
        return this.#host.tr(`⚡ 발전소 연결 · 발당 전류 −${saving}%`, `⚡ Linked · −${saving}% power per shot`);
    }

    updateTurretDetails(building) {
        const { code, weapon } = getTurretStatus(this.#host.appScenes.state, building.id);
        const status =
            code === 'building'
                ? this.#host.tr('건설 중', 'Under construction')
                : this.#host.screenSession.paused
                  ? this.#host.tr('일시정지', 'Paused')
                  : {
                        idle: this.#host.tr('적 접근 대기', 'Waiting for enemies'),
                        charging: this.#host.tr('재충전 중', 'Recharging'),
                        'no-power': this.#host.tr('전류 부족', 'Low power'),
                        active: this.#host.tr('교전 중', 'Engaged'),
                    }[code];
        const orbit = weapon.kind === 'orbit' && !this.#host.screenSession.paused && code !== 'building';
        DomValue.setText(this.#host.element('build-selection').children[1], orbit
            ? code === 'active' ? this.#host.tr('고속 회전', 'Boosted')
                : code === 'no-power' ? this.#host.tr('전류 부족 · 저속', 'Low power · Idle') : this.#host.tr('저속 회전', 'Slow spin')
            : status);

        const description = this.#host.descFor(building.type, CONFIG.buildings[building.type]);
        DomValue.setText(
            this.#host.element('build-reason'),
            code === 'building'
                ? `${Math.floor(building.progress * 100)}% · ${description}`
                : weapon.energy < CONFIG.buildings[building.type].weapon.energy
                  ? this.powerLinkLabel()
                : description,
        );
        this.#host.element('build-reason').classList.remove('invalid');
        this.#host.element('build-selection').classList.toggle('power-shortage', code === 'no-power' && !this.#host.screenSession.paused);
    }

    updateSquadDetails(building) {
        const squad = getSquadStatus(this.#host.appScenes.state, building.id);
        if (!squad) return;
        const ready = building.progress >= 1;
        const status = !ready ? this.#host.tr('공사 중', 'Building')
            : squad.count >= squad.capacity ? this.#host.tr('완편', 'Full')
            : this.#host.tr(`충원 ${Math.floor(squad.progress * 100)}%`, `Filling ${Math.floor(squad.progress * 100)}%`);
        DomValue.setText(this.#host.element('build-selection').children[1], `${this.#host.unitName(squad.type)} ${squad.count}/${squad.capacity} · ${status}`);
        if (building.cells) {
            const label = this.#host.tr(`${building.cells.length}칸`, `${building.cells.length} cells`);
            DomValue.setText(this.#host.element('build-selection').children[0], this.#host.nameFor(building.type, CONFIG.buildings[building.type]) + ' · ' + label);
        }
        DomValue.setText(this.#host.element('build-reason'), this.#host.squadBenefit(squad));
    }

    updateFacilityPlanning() {
        const managing = this.#host.planning.mode === 'manage';
        if (managing) this.updateVillageExpansion();
        const inspected = managing
            ? this.#host.appScenes.state.buildings.find((building) => building.id === this.#host.planning.id)
            : null;
        const moving = this.#host.planning.mode === 'move' ? this.#host.appScenes.state.buildings.find(b => b.id === this.#host.planning.id) : null;
        const type = inspected?.type ?? moving?.type ?? this.#host.planning.type;
        const def = CONFIG.buildings[type];
        const grouped = Boolean(inspected?.cells);
        this.#host.element('build-placement').classList.toggle('group-actions', grouped);
        const selection = this.#host.element('build-selection');
        DomValue.setText(selection.children[0], this.#host.nameFor(type, def));
        if (!inspected || !def.weapon) selection.classList.remove('power-shortage');
        if (this.#host.planning.mode === 'place') {
            this.#host.buildConstructionUI();
            this.#host.updatePatternList();
            if (this.#host.planning.gesture.release && this.#host.planning.gesture.footprint) this.showRectangle();
        }
        this.#displayManagement(inspected, grouped);
        const stats = this.#host.element('build-turret-stats');
        stats.hidden = !(inspected && def.weapon);
        if (managing && !inspected) {
            DomValue.setText(selection.children[0], this.#host.tr('시설 관리', 'Manage facilities'));
            DomValue.setText(selection.children[1], this.#host.tr('선택 없음', 'No selection'));
            this.#host.element('build-reason').classList.remove('invalid');
            DomValue.setText(this.#host.element('build-reason'), this.#host.tr('마을에서 관리할 시설을 직접 누르세요.', 'Select a facility on your village.'));
            return;
        }
        if (inspected) return this.#inspection(inspected, def, type, selection, stats, grouped);
        this.#placement(moving, selection);
    }

    #displayManagement(inspected, grouped) {
        this.#host.element('facility-manage-selection').hidden = !inspected || grouped;
        this.#host.element('move-facility').hidden = !grouped || inspected.progress < 1;
        DomValue.setText(this.#host.element('move-facility'), this.#host.tr('재배치', 'Move'));
        DomValue.setText(this.#host.element('facility-manage-selection'), this.#host.tr('선택 해제', 'Deselect'));
        const demolish = this.#host.element('demolish-building');
        demolish.hidden = !inspected;
        if (inspected) {
            const preview = getDemolitionPreview(this.#host.appScenes.state, inspected.id);
            demolish.disabled = !preview.ok;
            DomValue.setText(
                demolish,
                preview.ok
                    ? this.#host.tr(`철거 +${preview.refund.parts}`, `Remove +${preview.refund.parts}`)
                    : this.#host.tr('철거 불가', 'Protected'),
            );
            DomValue.setAttribute(
                demolish,
                'aria-label',
                preview.ok
                    ? this.#host.tr(`철거 · 부품 ${preview.refund.parts} 반환`, `Demolish · refund ${preview.refund.parts} parts`)
                    : this.#host.tr(preview.reason ?? '철거 불가', 'Protected facility'),
            );
        }
    }

    #inspection(inspected, def, type, selection, stats, grouped) {
        if (def.weapon) {
            DomValue.setText(stats, this.#host.turretStatsText(getTurretStatus(this.#host.appScenes.state, inspected.id).weapon));
            this.updateTurretDetails(inspected);
        } else {
            DomValue.setText(
                selection.children[1],
                inspected.progress >= 1
                    ? this.#host.tr('설치 완료', 'Built')
                    : this.#host.tr(`건설 중 ${Math.floor(inspected.progress * 100)}%`, `Building ${Math.floor(inspected.progress * 100)}%`),
            );
            this.#host.element('build-reason').classList.remove('invalid');
            DomValue.setText(
                this.#host.element('build-reason'),
                inspected.type === 'core'
                    ? this.#host.tr('코어에서 일꾼을 ' + CONFIG.buildings.core.workers.capacity + '명까지 충원해요.', 'The core replenishes up to ' + CONFIG.buildings.core.workers.capacity + ' workers.')
                    : this.#host.descFor(type, def),
            );
        }
        if (def.unique) {
            if (inspected.progress >= 1) DomValue.setText(selection.children[1], this.#host.utilityStatus(inspected));
            DomValue.setText(this.#host.element('build-reason'), this.#host.facilityEffect(type));
        }
        if (grouped && !this.#host.isBarracks(type))
            DomValue.setText(selection.children[0], this.#host.socketLabel(type) + this.#host.tr(' · ' + inspected.cells.length + '칸', ' · ' + inspected.cells.length + ' cells'));
        if (this.#host.isBarracks(type)) this.updateSquadDetails(inspected);
    }

    #placement(moving, selection) {
        if (moving) {
            DomValue.setText(selection.children[1], this.#host.tr('무료 재배치', 'Free move'));
            if (this.#host.fieldPointers.hoveredCell) this.#host.previewCell(this.#host.fieldPointers.hoveredCell.col, this.#host.fieldPointers.hoveredCell.row);
            else DomValue.setText(this.#host.element('build-reason'), this.#host.tr('첫 칸을 놓을 곳을 누르세요. 모양은 그대로 유지돼요.', 'Tap a destination for the first cell. The shape stays intact.'));
            return;
        }
        DomValue.setText(selection.children[0], this.#host.planning.gesture.footprint ? this.rectangleTitle() : this.#host.tr('건설','Build'));
        DomValue.setText(selection.children[1], '');
        const reason = this.#host.element('build-reason');
        reason.classList.toggle('invalid', Boolean(this.#host.planning.gesture.footprint && !this.#host.planning.gesture.footprint.valid));
        DomValue.setText(reason, this.#host.planning.gesture.footprint ? this.rectangleMessage() : this.#host.tr('빈칸을 누르거나 사각형으로 드래그하세요', 'Tap or drag a rectangle on empty cells'));
        this.#host.highlightPatterns(this.#host.planning.gesture.footprint ? this.#host.tabTypes(this.#host.planning.gesture.footprint.w, this.#host.planning.gesture.footprint.h) : []);
    }

    buildCheckReason(check) { return this.#host.localized.buildCheckReason(check, this.#host.appScenes.state); }

    rectangleTitle() {
        const { w, h, machine } = this.#host.planning.gesture.footprint;
        return w + '×' + h + (machine ? this.#host.tr(' · 기계 ', ' · Machine ') + w / 2 + '×' + h / 2 : '');
    }

    rectangleMessage() {
        if (!this.#host.planning.gesture.footprint.valid) return this.#host.tabTypes(this.#host.planning.gesture.footprint.w, this.#host.planning.gesture.footprint.h).length
            ? this.#host.tr('다른 시설과 겹쳐요', 'Space occupied') : this.#host.tr('조합표에 있는 크기로 그려보세요', 'Try a size shown in the table');
        return this.#host.planning.gesture.release ? this.#host.tr('지을 시설을 선택하세요', 'Choose a facility') : this.#host.tr('놓아서 선택', 'Release to choose');
    }

    #choiceReason(locked, check, price) {
        if (locked) return this.#host.tr('도전 과제','Challenge');
        if (check.ok) return '';
        switch (check.code) {
            case 'parts': return price + this.#host.tr(' 필요', ' needed');
            case 'mount': return this.#host.tr('전면 사용 중', 'Front busy');
            case 'unique': return this.#host.tr('설치됨', 'Owned');
            case 'capacity': return this.#host.tr('정원 초과', 'At capacity');
            default: return this.#host.tr('설치 불가', 'Unavailable');
        }
    }

    showRectangle() {
        if (this.#host.appScenes.state.status !== 'playing' || this.#host.screenSession.modalOpen || this.#host.planning.mode !== 'place') return this.#host.clearRectangle();
        const { col, row, w, h } = this.#host.planning.gesture.footprint;
        const suggested = this.#host.guideTargets.guideRect()?.type;
        const items = this.#host.tabTypes(w, h).map(type => {
            const check = getRectPreview(this.#host.appScenes.state, type, col, row, w, h);
            const squad = CONFIG.buildings[type].squad;
            const locked = ChallengePanel.locked(this.#host.appScenes.state, type);
            const price = CONFIG.buildings[type].cost.parts + this.#host.tr(' 부품', ' parts');
            return {
                type, price, locked, recommended: !locked && suggested === type,
                hint: locked ? this.#host.challengeUI.condition(type) : '',
                label: squad ? this.#host.unitName(squad.type) : this.#host.socketLabel(type),
                art: squad ? 'units:' + squad.type : 'buildings:' + type,
                reason: this.#choiceReason(locked, check, price),
            };
        });
        this.#host.rectPicker.show({
            title: this.rectangleTitle(), dismiss: this.#host.tr('취소', 'Cancel'), items,
            box: this.#host.renderer.buildRectBounds(this.#host.appScenes.state, this.#host.planning.gesture.footprint), release: this.#host.planning.gesture.release, fillPictures: this.#host.fillPictures,
        });
    }
}
