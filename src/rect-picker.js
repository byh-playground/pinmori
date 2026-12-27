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
        // Browsers can suppress a synthetic click immediately after a canvas
        // drag. Finish a short tap here and cancel only its compatibility click.
        let tap;
        const reset = () => {
            tap = null;
        };
        panel.addEventListener(
            'touchstart',
            (event) => {
                const button = event.target.closest('button');
                const point = event.touches[0];
                tap =
                    button && !button.disabled && event.touches.length === 1
                        ? {
                              button,
                              x: point.clientX,
                              y: point.clientY,
                              id: point.identifier,
                              time: event.timeStamp,
                          }
                        : null;
            },
            { passive: true },
        );
        panel.addEventListener(
            'touchmove',
            (event) => {
                const point = event.touches[0];
                if (
                    tap &&
                    (event.touches.length !== 1 ||
                        Math.hypot(point.clientX - tap.x, point.clientY - tap.y) > 10)
                )
                    reset();
            },
            { passive: true },
        );
        panel.addEventListener('touchcancel', reset);
        panel.addEventListener(
            'touchend',
            (event) => {
                const touch = tap;
                reset();
                if (!touch || !event.cancelable || event.touches.length || panel.hidden) return;
                event.preventDefault();
                const point = event.changedTouches[0];
                if (
                    touch.id !== point.identifier ||
                    event.timeStamp - touch.time > 500 ||
                    Math.hypot(point.clientX - touch.x, point.clientY - touch.y) > 10
                )
                    return;
                const target = document.elementFromPoint(point.clientX, point.clientY);
                if (touch.button.contains(target) && !touch.button.disabled) touch.button.click();
            },
            { passive: false },
        );
        panel.onclick = (event) => {
            const button = event.target.closest('[data-place-type]');
            if (button && !button.disabled)
                confirm(button.dataset.placeType, button.dataset.locked === 'true');
        };
    }

    close() {
        this.panel.hidden = true;
        this.key = null;
    }

    updateChoice(button, { label, price, reason, recommended, locked, hint }) {
        button.disabled = !!reason && !locked;
        button.classList.toggle('suggested', !!recommended);
        button.dataset.locked = String(!!locked);
        if (locked) button.setAttribute('aria-haspopup', 'dialog');
        else button.removeAttribute('aria-haspopup');
        button.title = hint || '';
        button.setAttribute('aria-label', [label, reason || price, hint].filter(Boolean).join(' · '));
        button.lastElementChild.textContent = reason || price;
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
                ...items.map((item) => {
                    const { type, art, label } = item;
                    const button = document.createElement('button');
                    button.type = 'button';
                    button.dataset.placeType = type;
                    const picture = document.createElement('img');
                    picture.alt = '';
                    picture.dataset.art = art;
                    const name = document.createElement('b');
                    name.textContent = label;
                    const caption = document.createElement('small');
                    button.append(picture, name, caption);
                    this.updateChoice(button, item);
                    return button;
                }),
            );
            fillPictures();
        } else {
            // Mining may unlock a purchase between pointerdown and click.
            // Keep each hit target in place while updating affordability.
            this.key = key;
            items.forEach((item, index) => this.updateChoice(panel.lastElementChild.children[index], item));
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
