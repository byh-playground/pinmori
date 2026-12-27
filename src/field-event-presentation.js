import { playerEvents } from './player-events.js';
import { VillageNewsText } from './village-news.js';
import { battleReports } from './simulation-output.js';
import { CONFIG } from './expedition-config.js';

const priority = Object.freeze({ rise: 1, arrival: 2, revenge: 3 });
const eventSounds = Object.freeze({ build: 'produce', demolish: 'produce', repair: 'produce', unlock: 'unlock',
    fieldVictory: 'unlock', portal: 'unlock', moveFacility: 'produce', rebuild: 'produce' });
const quiet = new Set(['energy', 'hit', 'kill', 'pulse']);
const visible = new Set(['warning', 'move-recovery', 'build', 'demolish', 'unlock', 'portal', 'repair', 'moveFacility', 'rebuild']);

// This class consumes delivered events. It cannot mutate authority or manufacture a remote event.
export class FieldEventPresentation {
    #ui;
    constructor(ui) { this.#ui = ui; }
    #bulletin(current, news) {
        const ui = this.#ui;
        if (current.status !== 'playing' || ui.screen.screen !== 'play' || ui.screen.modalOpen || ui.resourcePanel.focus || ui.mapOpen()) return;
        const report = battleReports.read(current);
        if (news.kind === 'revenge' && report?.latest?.endMs === current.elapsedMs && report.latest.drop && report.latest.identity?.rivalry) return;
        if (news.kind === 'rise' && (report?.fights.size || !ui.element('battle-hud').hidden)) return;
        if (ui.notices.showsPriorityNotice) return;
        const notice = ui.notices.show(VillageNewsText.format(news, ui.settings.language), news.kind === 'arrival', news.kind !== 'arrival');
        notice?.classList.add('village-news');
    }
    #cue(event, audible) {
        const ui = this.#ui, active = ui.screen.screen !== 'main';
        if (active && event.type === 'command' && event.command) ui.hudPulses.command(event.command);
        if (audible && !quiet.has(event.type)) ui.audio.play(eventSounds[event.type] ?? event.type, 0.7);
        if (active && event.type === 'deposit') ui.hudPulses.resource('parts');
        if (active && event.type === 'energy') ui.hudPulses.resource('energy');
    }
    #arrive(current, event) {
        const ui = this.#ui;
        ui.battleView.clear();
        ui.renderer.invalidatePresentation();
        ui.renderer.setWorld(current);
        if (event.type === 'portal' && current.base.compactGrid) ui.renderer.focusPortalArrival(current.base);
        else ui.renderer.focus(current.base.x, current.base.y, true);
        ui.fieldCamera.resume();
        ui.fieldPointers.hover(null);
        if (event.type !== 'portal' || current.multiplayer) return false;
        ui.fieldObjectives.reset();
        ui.notices.clear();
        const name = ui.boardName(CONFIG.boards[event.board]);
        ui.notices.show(ui.tr(`${name} 도착`, `Arrived in ${name}`), false, true);
        return true;
    }
    #facility(current, event) {
        const ui = this.#ui;
        if (event.type === 'build' && event.villageExpanded) {
            ui.hudPulses.resource('parts');
            ui.fieldPointers.clearHover();
            ui.scheduleVillageFrame();
        }
        if (event.type !== 'moveFacility') return;
        const facility = current.buildings.find(b => b.id === event.buildingId);
        if (facility && ui.planning.id === event.buildingId) ui.inspectBuilding(facility);
        ui.presentationFrames.invalidateHud();
    }
    #demolition(event) {
        const ui = this.#ui;
        if (event.refund.parts > 0) ui.hudPulses.resource('parts');
        if (event.refund.energy > 0) ui.hudPulses.resource('energy');
        const guidedType = ui.planning.consumeGuidedDemolition(event.buildingId);
        if (guidedType !== null) ui.navigation.replace({ screen: 'build', item: guidedType, query: 'stage=place' });
        else if (ui.planning.mode === 'manage' && ui.planning.id === event.buildingId) {
            ui.navigation.replace({ screen: 'build', item: ui.planning.type, query: { stage: 'manage' } });
            ui.element('facility-mode-manage').focus();
        }
    }
    #field(current, event) {
        const ui = this.#ui;
        if ((event.type === 'portal' || event.type === 'rebuild') && this.#arrive(current, event)) return;
        this.#facility(current, event);
        if (event.regionCleared && current.openWorld && !current.multiplayer) {
            ui.notices.clear();
            ui.notices.show(ui.tr('거점 격파!', 'Stronghold cleared!') + ' · ' + current.clearedRegions.length + '/' + CONFIG.boards.length, false, true);
            return;
        }
        const placed = event.type === 'build';
        if (placed && ui.planning.active) ui.fieldPointers.clearHover();
        if (event.type === 'demolish') this.#demolition(event);
        if (visible.has(event.type)) ui.notices.show(ui.settings.language === 'en' ? ui.eventEnglish(event) : event.text,
            event.type === 'warning', false, (placed && !event.villageExpanded) || event.type === 'demolish');
    }
    static #higherPriority(previous, candidate) {
        return priority[candidate.kind] > (priority[previous?.kind] ?? 0) ? candidate : previous;
    }
    deliver(current, events = playerEvents.drain(current)) {
        const ui = this.#ui, audible = ui.screen.screen !== 'main' && !ui.debugMode;
        let bulletin;
        for (const event of events) {
            if (event.type === 'challenge') {
                if (audible) ui.audio.play('unlock');
                ui.challengeUI.celebrate(event.buildingType);
            } else if (event.type === 'villageNews') {
                bulletin = FieldEventPresentation.#higherPriority(bulletin, event.news);
            } else {
                this.#cue(event, audible);
                if (ui.screen.screen !== 'main') this.#field(current, event);
            }
        }
        if (bulletin) this.#bulletin(current, bulletin);
    }
}
