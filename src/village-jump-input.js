import { VILLAGE_JUMP } from './village-jump.js';

export class VillageJumpInput {
    #hold = null;

    constructor(aim, launch, cancel) {
        this.aim = aim;
        this.launch = launch;
        this.cancel = cancel;
    }

    begin(id, { x, y, timeStamp }) {
        this.reset();
        const hold = { id, x, y, timeStamp, aiming: false };
        this.#hold = hold;
        hold.timer = setTimeout(() => this.#beginAim(hold), VILLAGE_JUMP.minChargeMs);
    }

    #beginAim(hold) {
        if (this.#hold !== hold || hold.aiming) return;
        hold.aiming = true;
        this.aim(hold.x, hold.y);
    }

    move(id, x, y, dragged) {
        if (this.#hold?.id !== id) return false;
        if (dragged && !this.#hold.aiming) {
            this.reset();
            return false;
        }
        Object.assign(this.#hold, { x, y });
        if (this.#hold.aiming) this.aim(x, y);
        return this.#hold.aiming;
    }

    finish(id, event, canceled) {
        const hold = this.#hold;
        if (!hold || hold.id !== id) return false;
        const heldMs = Math.min(VILLAGE_JUMP.maxChargeMs, Math.round(event.timeStamp - hold.timeStamp));
        if (!canceled && heldMs >= VILLAGE_JUMP.minChargeMs) {
            this.#beginAim(hold);
            this.reset(false);
            this.launch(heldMs);
            return true;
        }
        this.reset();
        return false;
    }

    reset(cancelAim = true) {
        const hold = this.#hold;
        if (!hold) return;
        this.#hold = null;
        clearTimeout(hold.timer);
        if (cancelAim && hold.aiming) this.cancel();
    }

}
