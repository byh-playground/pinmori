export class DomValue {
    static setText(element, value) {
        const text = String(value);
        if (element.textContent !== text) element.textContent = text;
    }
    static setAttribute(element, name, value) {
        const text = String(value);
        if (element.getAttribute(name) !== text) element.setAttribute(name, text);
    }
}
const ICONS = {
    map: '<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Zm6-3v15m6-12v15"/>',
    chip: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4m6-4v4M9 18v4m6-4v4M2 9h4m-4 6h4m12-6h4m-4 6h4"/><path d="M10 10h4v4h-4z"/>',
    swarm: '<rect x="8" y="3" width="8" height="8" rx="2"/><path d="M10.5 6h.01M13.5 6h.01"/><rect x="2" y="13" width="8" height="8" rx="2"/><rect x="14" y="13" width="8" height="8" rx="2"/><path d="M4.5 16h.01M7.5 16h.01m9 0h.01m3 0h.01"/>',
    parts: '<path d="m12 2 3 2v3l3 2 3-1 1 4-3 2v3l-3 3-3-1-3 2-3-3v-3l-4-1 1-4 3-1 1-4 4-3Z"/><circle cx="12" cy="12" r="3"/>',
    energy: '<path d="m14 2-9 12h6l-1 8 9-13h-6l1-7Z"/>',
    sprout: '<path d="M12 21v-9M12 15C4 15 3 9 3 5c7 0 10 4 9 10ZM12 12c0-7 4-9 9-9 0 6-3 9-9 9Z"/>',
    sword: '<path d="m5 19 3-3M4 15l5 5M8 16l10-10 3-3-1 7L10 18M6 18l-3 3"/>',
    move: '<path d="m12 3 7 17-7-4-7 4L12 3Z"/><path d="M12 9v7"/>',
    return: '<path d="M5 10h10a6 6 0 0 1 0 12M5 10l5-5M5 10l5 5" transform="translate(0 -3)"/>',
    arrow: '<path d="M4 12h15m-5-5 5 5-5 5"/>',
    focus: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/><circle cx="12" cy="12" r="4"/>',
    threat: '<path d="M10.4 4.3 2.9 18a1.8 1.8 0 0 0 1.6 2.7h15a1.8 1.8 0 0 0 1.6-2.7L13.6 4.3a1.8 1.8 0 0 0-3.2 0Z"/><path d="M12 9v4m0 3h.01"/>',
    build: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 17.5h7m-3.5-3.5v7"/>',
    repair: '<path d="M14 3a6 6 0 0 0-7 7l-4 4a3 3 0 1 0 4 4l4-4a6 6 0 0 0 7-7l-4 4-3-3 3-5Z"/>',
    shield: '<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3Z"/><path d="m8 12 3 3 5-6"/>',
    pause: '<path d="M8 5v14M16 5v14" stroke-width="3"/>',
    play: '<path d="m8 4 13 8-13 8V4Z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    chevron: '<path d="m8 10 4 4 4-4"/>',
    settings:
        '<path d="m9 3-1 3-3 1v4l3 1 1 3h4l1-3 3-1V7l-3-1-1-3H9Z" transform="translate(1 3)"/><circle cx="12" cy="12" r="3"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9 8a3 3 0 1 1 5 3c-2 1-2 2-2 3m0 3h.01"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10h.01"/>',
    pointer: '<path d="m5 3 3 18 4-7 7-3L5 3Z"/><path d="m13 15 4 5"/>',
    volume: '<path d="M3 9h4l5-5v16l-5-5H3V9Zm13-2a7 7 0 0 1 0 10m3-13a11 11 0 0 1 0 16"/>',
    mute: '<path d="M3 9h4l5-5v16l-5-5H3V9Zm13-1 6 8m0-8-6 8"/>',
    home: '<path d="m3 11 9-8 9 8M5 9v12h14V9M9 21v-7h6v7"/>',
    download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
    flag: '<path d="M5 22V3c5-4 9 4 14 0v12c-5 4-9-4-14 0"/>',
    lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V6a4 4 0 0 1 8 0v4m-4 5v2"/>',
};
export class GameIcons {
    static svg(name) {
        return `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ICONS.chip}</svg>`;
    }
    static hydrate(root = document) {
        root.querySelectorAll('[data-icon]').forEach((el) => {
            el.innerHTML = GameIcons.svg(el.dataset.icon);
        });
    }
    static set(element, name) {
        element.innerHTML = GameIcons.svg(name);
    }
}
