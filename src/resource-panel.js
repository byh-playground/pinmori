// Panel state survives repainting; toggling the same ledger closes instead
// of creating another panel. Formatting never mutates the simulation rates.
export class ResourcePanel {
    #focus = null;
    #renderedKey = null;
    #doc;
    #element;
    constructor(doc, element) { this.#doc = doc; this.#element = element; }
    get focus() { return this.#focus; }
    close() {
        this.#focus = null;
        this.#doc.body.classList.remove('resource-open');
        this.#element('resource-details').hidden = true;
        for (const kind of ['combat', 'parts', 'energy']) this.#element(kind + '-info').setAttribute('aria-expanded', 'false');
    }
    toggle(kind) {
        if (this.#focus === kind) { this.close(); return false; }
        this.#focus = kind;
        this.#doc.body.classList.add('resource-open');
        this.#element('resource-details').hidden = false;
        for (const id of ['combat', 'parts', 'energy']) this.#element(id + '-info').setAttribute('aria-expanded', String(kind === id));
        return true;
    }
    changed(language, recent) {
        const key = this.#focus + ':' + language + ':' + (recent?.endMs ?? '');
        if (this.#renderedKey === key) return false;
        this.#renderedKey = key;
        return true;
    }
    static rate(rate, tr) {
        const rounded = Math.round(rate);
        if (Math.abs(rate - rounded) < 1e-9) return rounded + '/' + tr('초', 's');
        const magnitude = Math.abs(rate * 60), value = Math.round(magnitude);
        const text = value === 0 ? '<1' : Math.abs(magnitude - value) < 1e-9 ? String(value) : '≈' + value;
        return (rate < 0 ? '−' : '') + text + '/' + tr('분', 'min');
    }
    static sources({turret, orbit, engine, magnet, radar, repair}, tr, socketLabel) {
        return [[tr('포탑', 'Turrets'), turret], [socketLabel('orbit'), orbit], [tr('엔진', 'Engine'), engine],
            [tr('회수기', 'Magnet'), magnet], [tr('레이더', 'Radar'), radar], [tr('수리', 'Repair'), repair]]
            .filter(([, rate]) => rate > 0)
            .map(([name, rate]) => name + ' ' + ResourcePanel.rate(rate, tr)).join(' · ') || tr('소비 없음', 'No consumption');
    }
}
