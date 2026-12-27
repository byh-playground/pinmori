import { machineIcons } from '../../src/machine-icons.js';
import { Arena } from './arena.js';
import { COOLDOWN_MS, TOOLS } from './physics.js';
import { ROUND_SECONDS } from './duel.js';
import { AudioPlayer } from '@gamekit/audio';

const verbs = {
    wire: ['견인', '병사를 당겨 사수 둘의 사거리 안에 넣으세요'],
    drum: ['갈기', '넓은 드럼을 돌려 앞줄을 연속 타격하세요'],
    bar: ['휘두르기', '회전하는 막대 끝으로 표적을 쳐내세요'],
    arm: ['내리꽂기', '주먹으로 표시한 자리를 내려찍으세요'],
    flip: ['뒤집기', '넓은 판으로 앞줄을 머리 뒤로 넘기세요'],
    hammer: ['내려찍기', '원 안에 표적이 모이면 내려찍으세요'],
    claw: ['조이기', '집게 사이에 여러 적을 넣고 한 번에 조이세요'],
    crusher: ['물기', '턱 사이에 표적을 넣고 깨물어 보세요'],
    ring: ['회전', '무리 속에서 회전해 사방으로 튕겨내세요'],
};

const tips = {
    duel: '상대 무기를 고르고 움직이면 대전 시작',
    chain: '오른쪽 병사들을 한 번에 밀어 보세요',
    heavy: '큰 마을을 비스듬히 들이받아 돌려 보세요',
    break: '벽을 뚫거나 뛰어넘어 황금 상자를 깨세요',
};

const metrics = {
    chain: ['최고 연쇄', (s) => s.best + '연쇄'],
    heavy: ['회전각', (s) => Math.round(s.turn) + '°'],
    break: ['상자', (s) => s.crates + '/9'],
};

class LabApplication {
    constructor() {
        this.canvas = this.$('world');
        this.parts = { ram: true, boost: false, saw: false, vertical: false };
        this.tool = null;
        this.fire = false;
        this.keys = new Set();
        this.attempts = new Map();
        this.scenes = [...document.querySelectorAll('[data-scene]')];
        this.equipment = [...document.querySelectorAll('[data-part]')];
        this.tools = [...document.querySelectorAll('[data-tool]')];
        for (const button of [...this.equipment, ...this.tools]) {
            button.querySelector('svg').innerHTML = machineIcons[button.dataset.part ?? button.dataset.tool];
        }
        this.sound = new AudioPlayer({
            volume: 0.7,
            maxVoices: 8,
            headroom: 0.2,
            categories: {
                contact: { volume: 0.8, max: 5, gapMs: 47, priority: 1 },
                engine: { volume: 0.7, max: 2, gapMs: 80, priority: 2 },
            },
            sounds: Object.fromEntries(
                Object.entries({
                    hit: [190, 52, 126, 1300],
                    break: [240, 36, 200, 2400],
                    cut: [900, 170, 80, 3600],
                    lift: [130, 960, 215, 2600],
                    drop: [180, 48, 130, 810],
                    arm: [245, 530, 110, 800],
                    grip: [510, 230, 95, 1600],
                    volley: [860, 185, 80, 2200],
                    punch: [180, 38, 195, 1200],
                    crush: [440, 46, 285, 3100],
                    slam: [150, 28, 330, 1400],
                    boost: [112, 370, 295, 450],
                    jump: [175, 680, 190, 950],
                    land: [170, 35, 250, 550],
                }).map(([name, [hz, end, ms, noise]]) => [
                    name,
                    {
                        category: ['boost', 'jump', 'land'].includes(name) ? 'engine' : 'contact',
                        layers: [
                            { kind: 'tone', type: 'triangle', hz, end, ms, gain: 0.62 },
                            { kind: 'noise', hz: noise, ms: ms * 0.75, gain: 0.27 },
                        ],
                    },
                ]),
            ),
        });
        this.arena = undefined;
        this.worker = undefined;
        this.sample = undefined;
        this.scene = location.hash === '#duel' ? 'duel' : 'chain';
        this.epoch = 0;
        this.ready = false;
        this.busy = false;
        this.paused = false;
        this.pointer = undefined;
        this.target = undefined;
        this.stick = undefined;
        this.pressing = false;
        this.jump = false;
        this.noticeUntil = 0;
        this.chain = 0;
        this.lastFrame = 0;
        this.audible = true;
        this.slow = false;
        this.animate = this.animate.bind(this);
        this.receive = this.receive.bind(this);
        this.fail = this.fail.bind(this);
        this.release = this.release.bind(this);
        this.control = this.control.bind(this);
        this.jumpOnce = this.jumpOnce.bind(this);
    }

    $(id) {
        return document.getElementById(id);
    }

    fail(error) {
        this.ready = false;
        this.$('cover').hidden = false;
        this.$('message').textContent = '실험장 실행 오류 · ' + (error.message || error);
        this.$('resume').hidden = true;
        this.worker?.terminate();
    }

    send(type, extra = {}) {
        this.worker.postMessage({
            type,
            epoch: this.epoch,
            parts: { ...this.parts, tool: this.tool },
            scene: this.scene,
            weapon: this.$('rival-weapon').value,
            ...extra,
        });
    }

    refresh() {
        for (const button of this.equipment)
            button.setAttribute(
                'aria-pressed',
                this.parts[button.dataset.part] && (!this.tool || button.dataset.part === 'boost'),
            );
        for (const button of this.tools) button.setAttribute('aria-pressed', this.tool === button.dataset.tool);
        this.$('fire').hidden = !this.tool;
        if (this.tool) this.$('verb').textContent = verbs[this.tool][0];
        for (const button of this.scenes) button.setAttribute('aria-pressed', this.scene === button.dataset.scene);
        this.$('boost').disabled = !this.parts.boost;
        this.$('sound').setAttribute('aria-pressed', this.audible);
        this.$('pause').setAttribute('aria-pressed', this.paused);
    }

    release() {
        this.keys.clear();
        this.pressing = this.jump = this.fire = false;
        this.pointer = this.target = this.stick = null;
        this.$('stick').hidden = true;
        this.$('boost').classList.remove('held');
    }

    reset(name) {
        if (
            this.sample &&
            !this.sample.duel &&
            (this.sample.stats.peak > 0 || this.sample.stats.broken || this.sample.stats.best)
        ) {
            const s = this.sample.stats;
            this.attempts.set(this.scene, '직전  ' + metrics[this.scene][1](s) + '  ·  파괴 ' + s.broken);
        }
        this.release();
        this.epoch++;
        this.scene = name;
        if (location.hash === '#duel' || name === 'duel')
            history.replaceState(null, '', location.pathname + location.search + (name === 'duel' ? '#duel' : ''));
        this.$('duel-panel').hidden = this.scene !== 'duel';
        document.body.classList.toggle('dueling', this.scene === 'duel');
        if (this.scene !== 'duel') this.$('metric').textContent = metrics[this.scene][0];
        this.$('last').hidden = !this.attempts.has(this.scene);
        this.$('last').textContent = this.attempts.get(this.scene) ?? '';
        this.chain = 0;
        this.$('tip').textContent = this.toolTip();
        this.$('callout').hidden = true;
        this.arena.resetPresentation();
        this.busy = true;
        this.sample = null;
        this.refresh();
        this.send('reset');
    }

    toolTip() {
        if (this.tool === 'wire' && this.scene === 'duel') return '상대에 걸면 내가 접근해요 · 점프로 연결 해제';
        return this.tool ? verbs[this.tool][1] : tips[this.scene];
    }

    selectTool(kind) {
        if (!this.ready || this.paused) return;
        this.tool = this.tool === kind ? null : kind;
        if (this.sample?.duel?.result) return this.reset(this.scene);
        this.fire = false;
        this.refresh();
        this.$('tip').textContent = this.toolTip();
    }

    toggle(part) {
        if (!this.ready || this.paused) return;
        if (this.tool && part !== 'boost') {
            this.tool = null;
            this.fire = false;
            this.parts.ram = this.parts.saw = this.parts.vertical = false;
        }
        this.parts[part] = !this.parts[part];
        if (this.sample?.duel?.result) return this.reset(this.scene);
        if (!this.parts.boost) this.pressing = false;
        this.refresh();
        this.$('tip').textContent = this.parts[part]
            ? {
                  ram: '앞쪽 충각으로 정면을 노리세요',
                  saw: '전방 쌍톱날로 앞줄을 양옆으로 밀어내세요',
                  vertical: '가운데 톱날을 적 아래로 밀어 넣어 띄우세요',
                  boost: '추진 버튼이나 Shift를 길게 누르세요',
              }[part]
            : tips[this.scene];
    }

    pause(value) {
        if (!this.ready || this.paused === value) return;
        this.release();
        this.paused = value;
        this.$('message').textContent = '잠시 멈췄어요';
        this.$('cover').hidden = !this.paused;
        this.$('resume').hidden = !this.paused;
        this.refresh();
        if (this.paused) this.send('pause');
    }

    callout(text) {
        this.$('callout').textContent = text;
        this.$('callout').hidden = false;
        this.noticeUntil = this.sample.time + 1.05;
    }

    receive({ data }) {
        if (data.epoch !== this.epoch) return;
        this.busy = false;
        this.sample = data.state;
        const { stats, player, time, events } = this.sample;
        if (!this.ready) {
            this.ready = true;
            this.$('cover').hidden = true;
        }
        for (const event of events.slice(-28)) {
            if (this.audible) this.sound.play(event.kind, 0.52 + 0.42 * event.power);
            this.arena.presentEvent(event, time);
        }
        this.arena.trimEffects();
        if (!this.sample.duel && stats.chain >= 2 && stats.chain > this.chain) this.callout(stats.chain + ' 연쇄!');
        this.chain = stats.chain;
        if (time > this.noticeUntil) this.$('callout').hidden = true;
        if (!this.sample.bodies.length) this.$('tip').textContent = '전부 파괴!  ↻ 로 같은 코스에 다시 도전하세요';
        this.$('speed').textContent = Math.round(Math.hypot(player.vx, player.vy));
        if (this.sample.duel) {
            const { rival, started, clock, result, aim } = this.sample.duel;
            this.$('my-hp').value = player.hp;
            this.$('enemy-hp').value = rival.hp;
            const status = result
                ? { win: '승리', lose: '패배', draw: '무승부' }[result]
                : !started
                  ? '이동하면 시작'
                  : aim
                    ? '공격 예고'
                    : Math.ceil(ROUND_SECONDS - clock) + '초';
            if (this.$('duel-status').textContent !== status) this.$('duel-status').textContent = status;
            if (result) {
                this.callout(status);
                this.$('tip').textContent = '↻ 다시 대결  ·  상대 무기를 바꿔 도전하세요';
                this.release();
            }
        } else this.$('best').textContent = this.scene === 'chain' ? stats.best : metrics[this.scene][1](stats);
        this.$('broken').textContent = stats.broken;
        this.$('jump').style.setProperty('--cool', ((player.jumpCooldown * 1000) / COOLDOWN_MS) * 100 + '%');
        this.$('boost').classList.toggle('held', player.boosting);
        if (this.tool && player.tool.kind === this.tool) {
            const arm = player.tool;
            this.$('fire').classList.toggle('ready', arm.ready);
            this.$('fire').style.setProperty(
                '--cool',
                Math.min(1, arm.cooldown / TOOLS[this.tool].interval) * 100 + '%',
            );
        }
    }

    input() {
        const held = (a, b) => Number(this.keys.has(a) || this.keys.has(b));
        let x = held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft');
        let y = held('KeyS', 'ArrowDown') - held('KeyW', 'ArrowUp');
        if (this.stick) ({ x, y } = this.stick);
        if (x || y) this.target = null;
        if (this.target) {
            const p = this.sample.player;
            x = this.target.x - p.x;
            y = this.target.y - p.y;
            const len = Math.hypot(x, y);
            if (len < 20 || (this.target.until && this.sample.time > this.target.until)) {
                this.target = null;
                return { x: 0, y: 0 };
            }
            if (!this.target.until) this.target.until = this.sample.time + len / 250 + 1;
            const scale = Math.max(len, 115);
            return { x: x / scale, y: y / scale };
        }
        y *= Math.SQRT2;
        const scale = Math.max(1, Math.hypot(x, y)) * Math.SQRT2;
        return { x: (x - y) / scale, y: (x + y) / scale };
    }

    animate(now) {
        if (this.ready && !this.paused && this.sample) {
            if (!this.busy && !this.sample.duel?.result) {
                this.busy = true;
                const boost = this.pressing || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
                this.send('frame', {
                    now,
                    slow: this.slow,
                    input: { ...this.input(), boost, jump: this.jump, fire: this.fire },
                });
                this.jump = this.fire = false;
            }
            try {
                this.arena.paint(this.sample, Math.min(50, now - this.lastFrame), this.target);
                const gear = Object.keys(this.sample.parts)
                    .filter((key) => this.sample.parts[key])
                    .join(' ');
                if (this.canvas.dataset.gear !== gear) this.canvas.dataset.gear = gear;
                const kind = this.sample.player.tool.kind ?? '';
                if (this.canvas.dataset.tool !== kind) this.canvas.dataset.tool = kind;
            } catch (err) {
                this.fail(err);
                throw err;
            }
        }
        this.lastFrame = now;
        requestAnimationFrame(this.animate);
    }

    jumpOnce() {
        if (!this.paused && this.sample && this.sample.player.jumpCooldown <= 0) this.jump = true;
    }

    control(event) {
        if (!this.ready || event.ctrlKey || event.altKey || event.metaKey) return;
        if (
            event.target?.tagName === 'SELECT' &&
            ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Space', 'Enter'].includes(event.code)
        )
            return;
        const code = event.code;
        if (['Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(code)) event.preventDefault();
        if (event.repeat) return;
        if (code === 'KeyP' || code === 'Escape') return this.pause(!this.paused);
        if (this.paused) return;
        if (code === 'KeyT') return this.$('slow').click();
        if (code === 'KeyR') return this.reset(this.scene);
        if (code === 'Space') return this.jumpOnce();
        if (code === 'KeyE' && this.tool) {
            this.fire = true;
            return;
        }
        const mount = this.tools.find((b) => {
            const key = b.getAttribute('aria-keyshortcuts');
            return code === (/^[0-9]$/.test(key) ? 'Digit' : 'Key') + key;
        });
        if (mount) return this.selectTool(mount.dataset.tool);
        const part = this.equipment.find((b, i) => code === 'Digit' + (i + 1));
        if (part) return this.toggle(part.dataset.part);
        this.keys.add(code);
    }

    bind() {
        window.addEventListener('keydown', this.control);
        window.addEventListener('keyup', (e) => this.keys.delete(e.code));
        window.addEventListener('blur', this.release);
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) this.pause(true);
        });
        window.addEventListener('resize', () => this.arena.resize());
        for (const type of ['keydown', 'pointerdown'])
            window.addEventListener(type, () => this.sound.unlock(), { once: true });
        for (const b of this.equipment) b.onclick = () => this.toggle(b.dataset.part);
        for (const b of this.tools) b.onclick = () => this.selectTool(b.dataset.tool);
        this.$('fire').onclick = () => {
            if (this.ready && !this.paused && this.tool) this.fire = true;
        };
        for (const b of this.scenes) b.onclick = () => this.reset(b.dataset.scene);
        this.$('rival-weapon').onchange = () => {
            this.$('rival-weapon').blur();
            this.reset('duel');
        };
        this.$('reset').onclick = () => this.reset(this.scene);
        this.$('slow').onclick = () => {
            this.slow = !this.slow;
            this.$('slow').textContent = this.slow ? '¼×' : '1×';
            this.$('slow').setAttribute('aria-pressed', this.slow);
        };
        this.$('sound').onclick = () => {
            this.audible = !this.audible;
            this.sound.setMuted(!this.audible);
            this.refresh();
        };
        this.$('pause').onclick = () => this.pause(!this.paused);
        this.$('resume').onclick = () => this.pause(false);
        this.$('jump').onclick = this.jumpOnce;
        this.$('boost').onpointerdown = (e) => {
            this.$('boost').setPointerCapture(e.pointerId);
            this.pressing = true;
        };
        this.$('boost').onlostpointercapture = () => {
            this.pressing = false;
        };
        this.canvas.onpointerdown = (e) => {
            if (!this.ready || this.paused || this.pointer || e.button !== 0) return;
            this.canvas.setPointerCapture(e.pointerId);
            this.pointer = { id: e.pointerId, x: e.clientX, y: e.clientY };
            this.target = this.arena.screenToWorld(e.clientX, e.clientY);
        };
        this.canvas.onpointermove = (e) => {
            if (this.pointer?.id !== e.pointerId) return;
            const dx = e.clientX - this.pointer.x,
                dy = e.clientY - this.pointer.y;
            const d = Math.hypot(dx, dy);
            if (!this.stick && d < 8) return;
            const scale = Math.max(d, 36);
            this.stick = { x: dx / scale, y: dy / scale };
            this.target = null;
            const marker = this.$('stick');
            marker.hidden = false;
            marker.style.left = this.pointer.x + 'px';
            marker.style.top = this.pointer.y + 'px';
            marker.firstElementChild.style.transform =
                'translate(' + this.stick.x * 36 + 'px,' + this.stick.y * 36 + 'px)';
        };
        this.canvas.onlostpointercapture = (e) => {
            if (this.pointer?.id !== e.pointerId) return;
            this.pointer = this.stick = null;
            this.$('stick').hidden = true;
        };
        this.canvas.onpointercancel = () => {
            this.target = null;
        };
    }

    async start() {
        try {
            this.arena = new Arena(this.canvas);
            await this.arena.ready;
            this.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
            this.worker.onmessage = this.receive;
            this.worker.onerror = this.fail;
            this.bind();
            this.reset(this.scene);
            requestAnimationFrame(this.animate);
        } catch (err) {
            this.fail(err);
            console.error(err);
        }
    }
}

const app = new LabApplication();
await app.start();
