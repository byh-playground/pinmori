import { DomValue } from './game-dom.js';
export class GameLocaleView {
    #english;
    #originalText = new WeakMap();
    #attributes = [
        { selector: '[data-aria-key]', key: 'ariaKey', name: 'aria-label', original: new WeakMap() },
        { selector: '[data-title-key]', key: 'titleKey', name: 'title', original: new WeakMap() },
    ];
    constructor(english) {
        this.#english = english;
    }
    render(document, language, isCommunity, tr) {
        document.documentElement.lang = language;
        document.querySelectorAll('[data-t]').forEach((el) => {
            if (isCommunity && el.dataset.t === 'backMenu') {
                el.textContent = tr('대기방으로', 'Return to hall');
                return;
            }
            if (!this.#originalText.has(el)) this.#originalText.set(el, el.innerHTML);
            el.innerHTML =
                language === 'en'
                    ? this.#english[el.dataset.t] || this.#originalText.get(el)
                    : this.#originalText.get(el);
        });
        for (const { selector, key, name, original } of this.#attributes) {
            for (const element of document.querySelectorAll(selector)) {
                if (!original.has(element)) original.set(element, element.getAttribute(name));
                DomValue.setAttribute(element, name, tr(original.get(element), this.#english[element.dataset[key]]));
            }
        }
    }
}
