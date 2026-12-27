import { GIANTS } from './giants.js';
import { VillageIdentity } from './village-identity.js';
import { FieldSights } from './field-sights.js';
import { getCombatAlert, battleReports, getPortalTravel } from '@game/sim';
import { GameIcons, DomValue } from './game-dom.js';

// Owns field sight marker elements, inspection and the revalidated action on a visible site.
export class FieldSightPanel {
    #port;
    constructor(port) {
        this.#port = port;
    }
    sightName(site) {
        const { tr, settings, joinStatus } = this.#port;

        if (site.kind === 'mine') return tr('광맥', 'Deposit') + ' · ' + Math.floor(site.point.parts);
        if (site.kind === 'giant') return tr(GIANTS[site.giant].name, GIANTS[site.giant].en);
        const name = site.identity
            ? VillageIdentity.nameOf(site.identity, settings.language)
            : tr('다른 마을', 'Rival');
        return joinStatus(name, site.kind === 'fight' ? tr('교전 중', 'Fighting') : tr('운반 중', 'Hauling'));
    }

    liveSight(key) {
        const { displayedWorld, scenePaused, screenSession, appScenes, sees } = this.#port;

        const shown = displayedWorld();
        if (!shown?.base || scenePaused() || screenSession.screen !== 'play' || appScenes.state !== appScenes.campaign)
            return null;
        return FieldSights.visible(shown).find((item) => item.key === key && sees(item.point));
    }

    inspectSite(key) {
        const { fieldGuide, battleView, fieldCamera, renderer, $, renderGuide } = this.#port;

        const site = this.liveSight(key);
        if (!site) return;
        // A peek moves only the camera. Leave the order, zoom and tutorial intact.
        fieldGuide.inspect(site);
        battleView.clear();
        fieldCamera.manual();
        const other = site.guard?.point ?? site.point;
        renderer.focus((site.point.x + other.x) / 2, (site.point.y + other.y) / 2, true);
        $('field-sights').hidden = true;
        renderGuide();
    }

    sightContent(site) {
        const { scenePaused, fieldGuide, focusVillage, moveToDeposit, fieldCommands, updateCommandBar, issue } =
            this.#port;

        const mine = site.kind === 'mine';
        const giant = site.kind === 'giant';
        return {
            title: this.sightName(site),
            detail: site.guard ? this.sightName(site.guard) : '',
            action: mine ? 'move' : giant ? 'advance' : null,
            use:
                !mine && !giant
                    ? null
                    : () => {
                          if (scenePaused() || fieldGuide.inspected?.key !== site.key) return;
                          const current = this.liveSight(site.key);
                          if (!current) return focusVillage();
                          if (mine) return moveToDeposit(current.point);
                          const { id, x, y } = current.point;
                          fieldCommands.select('attack');
                          updateCommandBar();
                          issue({ type: 'attack', x, y, targetId: id });
                      },
        };
    }

    #visible(shown, root) {
        const { appScenes, screenSession, resourcePanel, scenePaused, defeatCinematic, document, fieldGuide } =
            this.#port;
        const visible =
            appScenes.state &&
            appScenes.state === appScenes.campaign &&
            screenSession.screen === 'play' &&
            shown?.base &&
            !resourcePanel.focus &&
            !scenePaused() &&
            !defeatCinematic.active &&
            !document.body.classList.contains('map-open');
        if (!visible) {
            root.hidden = true;
            if (
                screenSession.screen !== 'play' ||
                appScenes.state !== appScenes.campaign ||
                appScenes.state?.status !== 'playing'
            )
                fieldGuide.leaveInspection();
            return false;
        }
        return true;
    }
    #danger(shown, root) {
        const { appScenes, fieldGuide, focusVillage } = this.#port;
        if (
            getCombatAlert(appScenes.state)?.danger ||
            battleReports.read(appScenes.state)?.warningUntilMs > appScenes.state.elapsedMs ||
            shown.base.jump ||
            shown.base.jumpAim ||
            getPortalTravel(appScenes.state)
        ) {
            root.hidden = true;
            if (fieldGuide.inspected) focusVillage();
            return true;
        }
        return false;
    }
    #inspection(root) {
        const { battleView, fieldCamera, fieldGuide, focusVillage } = this.#port;
        if (battleView.tracking || !fieldCamera.following) {
            root.hidden = true;
            if (fieldGuide.inspected) {
                const current = this.liveSight(fieldGuide.inspected.key);
                if (!current) {
                    focusVillage();
                    return true;
                }
                fieldGuide.inspect(current);
            }
            return true;
        }
        return false;
    }
    updateFieldSights() {
        const { $, displayedWorld, renderer, innerWidth, innerHeight } = this.#port;
        const root = $('field-sights'),
            shown = displayedWorld();
        if (!this.#visible(shown, root) || this.#danger(shown, root) || this.#inspection(root)) return;
        const choices = FieldSights.markers(
            FieldSights.visible(shown),
            (p) => renderer.worldToScreen(p.x, p.y),
            innerWidth,
            innerHeight,
        );
        for (const button of Array.from(root.children)) {
            if (!choices.some((site) => site.key === button.dataset.key)) button.remove();
        }
        for (const site of choices) this.#marker(root, site);
        root.hidden = !choices.length;
    }
    #marker(root, site) {
        const { document, joinStatus, tr } = this.#port;
        const { key, kind, edge, point, guard } = site;
        let button = Array.from(root.children).find((item) => item.dataset.key === key);
        if (!button) {
            button = document.createElement('button');
            button.type = 'button';
            button.dataset.key = key;
            button.onclick = () => this.inspectSite(key);
            root.append(button);
        }
        const tag = kind + ':' + Boolean(guard);
        if (button.dataset.tag !== tag) {
            button.dataset.tag = tag;
            button.dataset.kind = kind;
            button.innerHTML =
                '<span>' +
                GameIcons.svg(kind === 'mine' || kind === 'haul' ? 'parts' : 'sword') +
                '<b></b>' +
                (guard ? GameIcons.svg('threat') : '') +
                '</span>' +
                GameIcons.svg('arrow');
        }
        const title = joinStatus(this.sightName(site), guard && this.sightName(guard));
        DomValue.setAttribute(button, 'aria-label', tr('둘러보기 · ', 'Look at ') + title);
        DomValue.setAttribute(button, 'title', title);
        DomValue.setText(
            button.querySelector('b'),
            kind === 'mine'
                ? Math.floor(point.parts)
                : kind === 'giant'
                  ? tr('보스', 'Boss')
                  : (site.crest?.mark ?? tr('마을', 'IC')),
        );
        const transform = `translate(${edge.x}px,${edge.y}px) translate(-50%,-50%)`;
        if (button.style.transform !== transform) button.style.transform = transform;
        const bearing = edge.angle.toFixed(2) + 'rad';
        if (button.style.getPropertyValue('--bearing') !== bearing) button.style.setProperty('--bearing', bearing);
    }
}
