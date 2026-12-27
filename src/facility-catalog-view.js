import { CONFIG } from '@game/sim';
import { FacilityRecipe, rectangleSizes } from './rect-build.js';
import { MachineMount } from './machine-slots.js';
import { ChallengePanel } from './challenge-ui.js';
import { DomValue, GameIcons } from './game-dom.js';

const SQUAD_ROLES = {
    melee: ['근접전', 'Melee'],
    ranged: ['후방 사격', 'Support'],
    piercer: ['직선 관통', 'Pierce'],
    shield: ['전면 방어', 'Guard'],
    charger: ['돌진', 'Charge'],
    repair: ['아군 수리', 'Heal'],
    artillery: ['범위 포격', 'Area hit'],
    electric: ['연쇄 공격', 'Chain'],
    bomber: ['폭발', 'Blast'],
};

export class FacilityCatalogView {
    #tab = 'barracks';
    #language = null;
    #drawn = null;
    #pictures;
    #make;
    #document;
    constructor(make, doc) {
        this.#make = make;
        this.#document = doc;
    }
    get tab() {
        return this.#tab;
    }
    select(tab) {
        this.#tab = tab;
    }
    needsDraw() {
        if (this.#drawn === this.#tab) return false;
        this.#drawn = this.#tab;
        return true;
    }
    localize(language) {
        if (this.#language === language) return;
        this.#language = language;
        this.#drawn = null;
        this.populate();
    }
    populate() {
        this.#pictures ??= this.#make();
        this.#pictures.then((atlas) => {
            for (const image of this.#document.querySelectorAll('img[data-art]')) {
                const [group, type] = image.dataset.art.split(':');
                if (image.getAttribute('src') !== atlas[group][type]) image.src = atlas[group][type];
            }
        });
    }
    static category(type) {
        const def = CONFIG.buildings[type];
        return def.squad ? 'barracks' : def.machine ? 'machine' : 'socket';
    }
    static patternDiagram(w, h, machine) {
        // Draw actual deck cells, with slightly wider seams between machine modules.
        let blocks = '';
        for (let y = 0; y < w; y++) {
            for (let x = 0; x < h; x++) {
                const wide = machine && x % 2 === 0;
                const tall = machine && y % 2 === 0;
                blocks += `<rect x="${x * 10}" y="${y * 10}" width="${wide ? 9 : 8}" height="${tall ? 9 : 8}" rx="1.5"/>`;
            }
        }
        return `<b class="footprint" aria-hidden="true"><svg viewBox="0 0 ${Math.max(h, 3) * 10} ${Math.max(w, 2) * 10}" fill="currentColor">
        <g transform="translate(${Math.max(0, 3 - h) * 5 + 1} ${Math.max(0, 2 - w) * 5 + 1})">${blocks}</g>
    </svg>${w}×${h}</b>`;
    }

    highlightPatterns(types) {
        const $ = (id) => this.#document.getElementById(id);
        for (const item of $('pattern-list').children)
            item.classList.toggle('highlighted', types.includes(item.dataset.pattern));
    }

    tabTypes(w, h) {
        return FacilityRecipe.types(w, h).filter((type) => {
            return this.#tab === FacilityCatalogView.category(type);
        });
    }

    renderPatterns(state, { tr, unitName, socketLabel, facilityEffect, slotLabel, challengeUI }) {
        const $ = (id) => this.#document.getElementById(id);
        const list = $('pattern-list');
        if (this.needsDraw()) this.#rebuildPatterns(list, { tr, unitName, socketLabel, facilityEffect });
        for (const el of list.children)
            this.#refreshPattern(el, state, { tr, unitName, socketLabel, slotLabel, challengeUI });
    }

    #rebuildPatterns(list, { tr, unitName, socketLabel, facilityEffect }) {
        const $ = (id) => this.#document.getElementById(id);
        const barracks = this.#tab === 'barracks';
        const machine = this.#tab === 'machine';
        DomValue.setText($('pattern-title'), tr('필요한 공간', 'Deck cells'));
        DomValue.setText(
            $('pattern-note'),
            machine
                ? tr('2×2 단위 · 위치별 1개', '2×2 units · One per mount')
                : barracks
                  ? tr('부품 · ×부대 인원', 'Parts · ×Squad size')
                  : tr('부품 · ★ 마을당 1개', 'Parts · ★ One per village'),
        );
        list.dataset.block = this.#tab;
        list.innerHTML = rectangleSizes
            .map(([w, h]) => {
                const entries = this.tabTypes(w, h);
                return entries
                    .map((type, index) => {
                        const def = CONFIG.buildings[type];
                        const unit = def.squad?.type;
                        const label = barracks ? unitName(unit) : socketLabel(type);
                        const role = barracks ? tr(...SQUAD_ROLES[unit]) : facilityEffect(type);
                        const roster = barracks ? ' · ×' + def.squad.capacity : '';
                        const details =
                            label +
                            ' · ' +
                            w +
                            '×' +
                            h +
                            tr('칸 · 총 부품 ', ' cells · Total parts ') +
                            '{cost}' +
                            roster +
                            ' · ' +
                            role;
                        const picture = barracks ? 'units:' + unit : 'buildings:' + type;
                        return `<li data-pattern="${type}" data-count="${entries.length}" data-info="${details}">
                    ${index ? '' : FacilityCatalogView.patternDiagram(w, h, machine)}<img data-art="${picture}" alt="">
                    <span>${label}<small></small></span>
                </li>`;
                    })
                    .join('');
            })
            .join('');
        this.populate();
    }

    #refreshPattern(el, state, ports) {
        const type = el.dataset.pattern;
        const def = CONFIG.buildings[type];
        if (ChallengePanel.locked(state, type)) return this.#lockedPattern(el, type, def, ports);
        const { tr, slotLabel } = ports;
        const owned = def.unique && state.buildings.some((b) => b.type === type);
        const blocked = !owned && def.machine && MachineMount.owner(state.buildings, type);
        const status = owned ? 'owned' : blocked ? 'busy' : 'free';
        const price = def.cost.parts;
        if (el.dataset.availability === status && Number(el.dataset.price) === price) return;
        el.dataset.availability = status;
        el.dataset.price = price;
        el.removeAttribute('role');
        el.removeAttribute('aria-haspopup');
        el.removeAttribute('tabindex');
        el.classList.toggle('owned', owned);
        const note = owned ? tr('보유 1/1', 'Owned') : blocked ? tr('전면 사용 중', 'Front busy') : '';
        const role = FacilityCatalogView.#roleLabel(type, def, slotLabel);
        el.querySelector('small').innerHTML = note || GameIcons.svg('parts') + price + role;
        el.title = el.dataset.info.replace('{cost}', price);
        DomValue.setAttribute(el, 'aria-label', el.title + (note ? ' · ' + note : ''));
    }

    static #roleLabel(type, def, slotLabel) {
        return def.machine ? ' ' + slotLabel(type) : def.unique ? ' ★' : def.squad ? ' · ×' + def.squad.capacity : '';
    }

    #lockedPattern(el, type, def, { unitName, socketLabel, challengeUI }) {
        const meter = challengeUI.meter(type);
        if (el.dataset.availability === 'locked' && el.dataset.meter === meter) return;
        el.dataset.availability = 'locked';
        el.dataset.meter = meter;
        el.classList.remove('owned');
        el.setAttribute('role', 'button');
        el.setAttribute('aria-haspopup', 'dialog');
        el.tabIndex = 0;
        el.querySelector('small').innerHTML = GameIcons.svg('lock') + meter;
        const name = def.squad ? unitName(def.squad.type) : socketLabel(type);
        const text = [name, challengeUI.name(type), challengeUI.condition(type), meter].join(' · ');
        el.title = text;
        DomValue.setAttribute(el, 'aria-label', text);
        return;
    }
}
