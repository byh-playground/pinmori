import { DomValue, GameIcons } from './game-dom.js';
import { GIANTS } from './giants.js';
import { VillageIdentity } from './village-identity.js';

// Own the visible field's retained DOM nodes and their last rendered values.
export class WorldLabelView {
    #document;
    #root;
    #messages;
    #elements = new Map();
    #frame = 0;

    constructor(document, root, messages) {
        this.#document = document;
        this.#root = root;
        this.#messages = messages;
    }

    #create(marker) {
        const element = this.#document.createElement('span');
        element.className = `world-label ${marker.kind}`;
        if (marker.kind === 'ic-tag') {
            element.append(
                this.#document.createElement('i'),
                this.#document.createElement('b'),
                this.#document.createElement('span'),
            );
        } else if (marker.kind === 'player-tag') {
            element.classList.toggle('is-self', marker.self);
            const name = this.#document.createElement('bdi');
            name.dir = 'auto';
            element.append(name, this.#document.createElement('b'));
            name.hidden = !marker.profile.nickname;
        } else element.innerHTML = GameIcons.svg(WorldLabelView.#icon(marker.kind)) + '<b></b>';
        return { element, text: element.lastElementChild };
    }

    static #icons = new Map([
        ['stronghold', 'flag'],
        ['portal', 'focus'],
        ['enemy-level', 'sword'],
        ['energy', 'energy'],
    ]);

    static #icon(kind) {
        return WorldLabelView.#icons.get(kind) ?? 'parts';
    }

    #updateMarker(label, marker, frame, selectedMarker, language) {
        const { tr } = this.#messages;
        label.frame = frame;
        if (label.x !== marker.x || label.y !== marker.y) {
            label.x = marker.x;
            label.y = marker.y;
            label.element.style.transform = `translate(${marker.x}px,${marker.y}px) translate(-50%,-100%)`;
        }
        if (marker.kind === 'ic-tag') {
            const { identity, crest } = marker;
            const title = identity.rivalry
                ? tr('숙적', 'Rival')
                : VillageIdentity.isChampion(identity)
                  ? tr('강자', 'Champion')
                  : '';
            const count = identity.wins ? tr(`${identity.wins}승`, `${identity.wins}W`) : '';
            const [mark, name] = label.element.children;
            if (label.color !== crest.color) {
                label.color = crest.color;
                label.element.style.setProperty('--crest', crest.color);
            }
            DomValue.setText(mark, crest.mark);
            DomValue.setText(name, VillageIdentity.nameOf(identity, language));
            DomValue.setText(label.text, [title, count].filter(Boolean).join(' '));
            label.element.classList.toggle('rival', identity.rivalry > 0);
            return;
        }
        if (marker.kind === 'player-tag') {
            const name = label.element.firstElementChild;
            name.hidden = !marker.profile.nickname;
            DomValue.setText(name, marker.profile.nickname);
            DomValue.setText(label.text, marker.profile.tag);
            return;
        }
        const text = WorldLabelView.#text(marker, this.#messages);
        DomValue.setText(label.text, text);
        const full = Boolean(marker.full);
        if (label.full !== full) {
            label.full = full;
            label.element.classList.toggle('full', full);
        }
        const selected = marker.id === selectedMarker;
        if (label.selected !== selected) {
            label.selected = selected;
            label.element.classList.toggle('selected', selected);
        }
    }

    static #text(marker, { tr, strongholdLabel, unitName, boardName, powerRate }) {
        switch (marker.kind) {
            case 'stronghold':
                return strongholdLabel(marker);
            case 'enemy-level':
                if (marker.exposed) return tr('빈틈! 피해 ×2', 'Open! Damage ×2');
                if (marker.skill) return tr(GIANTS[marker.giant].skill, GIANTS[marker.giant].en);
                return (
                    (marker.giant ? tr(GIANTS[marker.giant].name, GIANTS[marker.giant].en) : unitName(marker.type)) +
                    ' · Lv.' +
                    marker.level
                );
            case 'portal':
                return `${boardName(marker.to)}${marker.locked ? tr(' · 잠김', ' · Locked') : ''}`;
            case 'energy':
                return marker.full ? tr('완충', 'Full') : `+${powerRate(marker.rate)}`;
            case 'deposit':
                return `+${marker.amount}`;
            case 'carry':
                return tr(`운반 ${marker.amount}`, `Hauling ${marker.amount}`);
            default:
                return String(marker.amount);
        }
    }

    update(visible, selectedMarker, language, markers) {
        const root = this.#root();
        if (root.hidden === visible) root.hidden = !visible;
        if (!visible) return;
        const frame = ++this.#frame;
        for (const marker of markers()) {
            if (!Number.isFinite(marker.x) || !Number.isFinite(marker.y)) continue;
            let label = this.#elements.get(marker.id);
            if (!label) {
                label = this.#create(marker);
                this.#elements.set(marker.id, label);
                root.append(label.element);
            }
            this.#updateMarker(label, marker, frame, selectedMarker, language);
        }
        for (const [id, label] of this.#elements) {
            if (label.frame === frame) continue;
            label.element.remove();
            this.#elements.delete(id);
        }
    }
}

// Command pulses replace the preceding command animation. Resource pulses
// are independent and retain their existing reduced-motion behavior.
export class HudPulseView {
    #getElement;
    #visibleElement;
    #reducedMotion;
    #systemReducedMotion;
    #activeCommandPulse = null;
    constructor(getElement, visibleElement, reducedMotion, systemReducedMotion) {
        this.#getElement = getElement;
        this.#visibleElement = visibleElement;
        this.#reducedMotion = reducedMotion;
        this.#systemReducedMotion = systemReducedMotion;
    }
    command(command) {
        if (this.#reducedMotion() || this.#systemReducedMotion()) return;
        const button =
            (command === 'recall' && this.#visibleElement('#sheet-recall')) || this.#visibleElement('#cmd-' + command);
        const glyph = button?.querySelector('svg');
        if (!glyph) return;
        this.#activeCommandPulse?.cancel();
        this.#activeCommandPulse = glyph.animate?.(
            [{ transform: 'scale(1)' }, { transform: 'scale(1.2)' }, { transform: 'scale(1)' }],
            { duration: 180, easing: 'ease-out' },
        );
    }
    resource(kind) {
        if (this.#reducedMotion()) return;
        const el = this.#getElement(kind === 'parts' ? 'parts-info' : 'energy-info');
        el.animate?.(
            [{ backgroundColor: kind === 'parts' ? '#ffedbb' : '#ccf6eb' }, { backgroundColor: 'var(--surface)' }],
            {
                duration: 650,
                easing: 'ease-out',
            },
        );
    }
}
