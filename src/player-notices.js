// One screen owns the queue of visible messages; old timers only ever remove their own node.
export class ToastTray {
    #document; #wrap; #schedule;
    constructor(document, wrap, schedule) { this.#document = document; this.#wrap = wrap; this.#schedule = schedule; }
    clear() { this.#wrap.replaceChildren(); }
    clearMilestones() { this.#wrap.querySelectorAll('.milestone').forEach(el => el.remove()); }
    get showsPriorityNotice() { return !!this.#wrap.querySelector('.warning, .milestone'); }
    show(text, warning = false, highlight = false, construction = false) {
        if (!text) return;
        const wrap = this.#wrap;
        if (construction) wrap.querySelector('.construction')?.remove();
        // 같은 사유로 반복 거부돼도 매번 피드백이 보이도록 기존 토스트를 교체한다.
        [...wrap.children].find((el) => el.textContent === text)?.remove();
        const el = this.#document.createElement('div');
        el.className = `toast${warning ? ' warning' : highlight ? ' milestone' : ''}`;
        if (construction) el.classList.add('construction');
        el.textContent = text;
        wrap.append(el);
        while (wrap.children.length > 3) wrap.firstChild.remove();
        this.#schedule(
            () => {
                el.classList.add('leaving');
                this.#schedule(() => el.remove(), 300);
            },
            warning || highlight ? 4800 : 3000,
        );
        return el;
    }
}

export class BootFailureView {
    #port;
    constructor(port) { this.#port = port; }
    show(error) {
        const { log, community, element: $, tr, loop, disposeAudio } = this.#port;
        log(error);
        community?.fail('핀모리를 실행하지 못했어요.');
        $('boot').hidden = true;
        $('fatal').hidden = false;
        $('fatal-message').textContent = String(error?.message).startsWith('WebGL 2 required')
            ? tr(
                  '이 브라우저에서는 WebGL 2 화면을 열 수 없어요. 그래픽 가속을 사용할 수 있는 최신 Chrome 또는 Edge에서 이 HTML을 열어주세요.',
                  'WebGL 2 is not available in this browser. Open this HTML in a recent Chrome or Edge with graphics acceleration available.',
              )
            : tr(
                  '게임 실행 중 문제가 생겼어요. 페이지를 새로고침해 주세요. 기존 저장은 유지됩니다. 오류: ',
                  'An error occurred while running the game. Reload the page to try again. Existing saves are preserved. Error: ',
              ) + (error?.message || String(error));
        loop?.stop();
        void disposeAudio();
    }
}
