// Local, non-modal menu. The board owns the selection until one explicit click.
export class RectPicker {
    constructor(confirm, cancel) {
        const panel = document.createElement('section');
        panel.id = 'rect-picker';
        panel.dataset.gamekitUi = '';
        panel.hidden = true;
        panel.setAttribute('role', 'group');
        panel.innerHTML = '<header><b></b><button type="button">×</button></header><div></div>';
        this.panel = panel;
        document.body.append(panel);
        panel.querySelector('button').onclick = cancel;
        panel.onclick = (event) => {
            const button = event.target.closest('[data-place-type]');
            if (button && !button.disabled) confirm(button.dataset.placeType);
        };
    }

    close() {
        this.panel.hidden = true;
        this.key = null;
    }

    show({ title, dismiss, items, box, release, fillPictures }) {
        const { panel } = this;
        const key = JSON.stringify([title, dismiss, items]);
        if (this.key === key || panel.matches(':active')) return;
        if (this.key === null) {
            this.key = key;
            panel.setAttribute('aria-label', title);
            panel.querySelector('header b').textContent = title;
            panel.querySelector('header button').setAttribute('aria-label', dismiss);
            const grid = panel.lastElementChild;
            grid.style.setProperty('--cols', Math.min(4, items.length));
            grid.replaceChildren(
                ...items.map(({ type, art, label, price, reason, recommended }) => {
                    const button = document.createElement('button');
                    button.type = 'button';
                    button.dataset.placeType = type;
                    button.disabled = !!reason;
                    button.classList.toggle('suggested', !!recommended);
                    button.setAttribute('aria-label', [label, reason || price].filter(Boolean).join(' · '));
                    const picture = document.createElement('img');
                    picture.alt = '';
                    picture.dataset.art = art;
                    const name = document.createElement('b');
                    name.textContent = label;
                    const caption = document.createElement('small');
                    caption.textContent = reason || price;
                    button.append(picture, name, caption);
                    return button;
                }),
            );
            fillPictures();
        }
        else {
            // Mining may unlock a purchase between pointerdown and click.
            // Keep each hit target in place while updating affordability.
            this.key = key;
            items.forEach(({label, price, reason, recommended}, index) => {
                const button = panel.lastElementChild.children[index];
                button.disabled = !!reason;
                button.classList.toggle('suggested', !!recommended);
                button.setAttribute('aria-label', [label, reason || price].filter(Boolean).join(' · '));
                button.lastElementChild.textContent = reason || price;
            });
            return;
        }
        panel.hidden = false;
        this.position(box, release);
    }

    position(box, release) {
        const { panel } = this;
        const w = panel.offsetWidth,
            h = panel.offsetHeight;
        const pad = 8,
            gap = 12;
        const clamp = (v, max) => Math.round(Math.max(pad, Math.min(v, max - pad)));
        // Try all four sides near the release point. A menu may cover the
        // reference table, but never ask the player to return to that table.
        const x = release.x - w / 2,
            y = release.y - h / 2;
        const candidates = [
            [x, box.top - h - gap],
            [x, box.bottom + gap],
            [box.right + gap, y],
            [box.left - w - gap, y],
        ];
        let best = Infinity;
        for (const [left, top] of candidates) {
            const a = clamp(left, innerWidth - w),
                b = clamp(top, innerHeight - h);
            const overlap =
                Math.max(0, Math.min(a + w, box.right) - Math.max(a, box.left)) *
                Math.max(0, Math.min(b + h, box.bottom) - Math.max(b, box.top));
            const distance = Math.hypot(a + w / 2 - release.x, b + h / 2 - release.y);
            const cost = overlap + distance;
            if (cost >= best) continue;
            best = cost;
            panel.style.left = a + 'px';
            panel.style.top = b + 'px';
        }
    }
}
