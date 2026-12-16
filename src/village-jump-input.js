import { VILLAGE_JUMP } from './village-jump.js';

export class VillageJumpInput {
    static #hold = null;

    static compression(now) {
        if (!this.#hold) return 0;
        return 0.25 + 0.75 * Math.min(1, Math.max(0, now - this.#hold.started) / VILLAGE_JUMP.maxChargeMs);
    }

    static bind(button, issue) {
        const begin = (id, event) => {
            if (this.#hold || button.disabled || button.hidden) return false;
            event.preventDefault();
            this.#hold = { id, started: event.timeStamp };
            button.dataset.charging = 'true';
            return true;
        };
        const finish = (id, releasedAt = null) => {
            const hold = this.#hold;
            if (!hold || hold.id !== id) return;
            this.#hold = null;
            delete button.dataset.charging;
            if (releasedAt === null) return;
            const heldMs = Math.min(VILLAGE_JUMP.maxChargeMs, Math.round(releasedAt - hold.started));
            if (!button.disabled && !button.hidden && heldMs >= VILLAGE_JUMP.minChargeMs)
                issue({ type: 'village-jump', heldMs });
        };
        const cancel = () => finish(this.#hold?.id);
        button.addEventListener('pointerdown', event => {
            if (event.button === 0 && begin(event.pointerId, event)) button.setPointerCapture(event.pointerId);
        });
        button.addEventListener('pointerup', event => finish(event.pointerId, event.timeStamp));
        for (const type of ['pointercancel', 'lostpointercapture'])
            button.addEventListener(type, event => finish(event.pointerId));
        const activation = event => event.code === 'Space' || event.key === 'Enter';
        button.addEventListener('keydown', event => {
            if (!activation(event)) return;
            event.preventDefault();
            if (!event.repeat) begin('keyboard', event);
        });
        button.addEventListener('keyup', event => {
            if (!activation(event)) return;
            event.preventDefault();
            finish('keyboard', event.timeStamp);
        });
        button.addEventListener('blur', cancel);
        window.addEventListener('blur', cancel);
        document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); });
        return cancel;
    }
}
