export class FacilityCatalogView {
    #tab = 'barracks';
    #language = null;
    #drawn = null;
    #pictures;
    #make;
    #document;
    constructor(make, doc) { this.#make = make; this.#document = doc; }
    get tab() { return this.#tab; }
    select(tab) { this.#tab = tab; }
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
        this.#pictures.then(atlas => {
            for (const image of this.#document.querySelectorAll('img[data-art]')) {
                const [group, type] = image.dataset.art.split(':');
                if (image.getAttribute('src') !== atlas[group][type]) image.src = atlas[group][type];
            }
        });
    }
}
