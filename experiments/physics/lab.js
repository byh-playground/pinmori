import { Arena } from './arena.js';
import { COOLDOWN_MS, TOOLS } from './physics.js';
import { ROUND_SECONDS } from './duel.js';
import { AudioPlayer } from '@gamekit/audio';
const $ = (id) => document.getElementById(id);
const canvas = $('world');
const parts = { ram: true, boost: false, saw: false, vertical: false };
let tool = null,
    fire = false;
const verbs = {
    wire: ['견인', '와이어로 적을 당기거나 벽에 걸어 이동하세요'],
    drum: ['갈기', '넓은 드럼을 돌려 앞줄을 연속 타격하세요'],
    lifter: ['들기', '표적을 떠서 옮기고 한 번 더 눌러 내려놓으세요'],
    armor: ['반사', '공격이 닿기 직전에 정면 장갑을 펴세요'],
    bar: ['휘두르기', '회전하는 막대 끝으로 표적을 쳐내세요'],
    arm: ['강타', '먼 표적에 팔을 뻗어 꺾어 치세요'],
    flip: ['뒤집기', '넓은 판으로 앞줄을 머리 뒤로 넘기세요'],
    hammer: ['내려찍기', '원 안에 표적이 모이면 내려찍으세요'],
    claw: ['잡기', '병사나 상자를 잡고 방향을 바꿔 다시 던지세요'],
    crusher: ['물기', '턱 사이에 표적을 넣고 깨물어 보세요'],
    ring: ['회전', '무리 속에서 회전해 사방으로 튕겨내세요'],
};
const tips = {
    duel: '상대 무기를 고르고 움직이면 대전 시작',
    chain: '오른쪽 병사들을 한 번에 밀어 보세요',
    heavy: '큰 마을을 비스듬히 들이받아 돌려 보세요',
    break: '벽을 뚫거나 뛰어넘어 황금 상자를 깨세요',
};
const keys = new Set();
const attempts = new Map();
const metrics = {
    chain: ['최고 연쇄', (s) => s.best + '연쇄'],
    heavy: ['회전각', (s) => Math.round(s.turn) + '°'],
    break: ['상자', (s) => s.crates + '/9'],
};
const scenes = [...document.querySelectorAll('[data-scene]')];
const equipment = [...document.querySelectorAll('[data-part]')];
const tools = [...document.querySelectorAll('[data-tool]')];
const sound = new AudioPlayer({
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
            throw: [145, 680, 230, 750],
            crush: [440, 46, 285, 3100],
            slam: [150, 28, 330, 1400],
            reflect: [640, 1210, 185, 2600],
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
let arena,
    worker,
    sample,
    scene = location.hash === '#duel' ? 'duel' : 'chain',
    epoch = 0,
    ready = false,
    busy = false,
    paused = false;
let pointer,
    target,
    stick,
    pressing = false,
    jump = false,
    noticeUntil = 0,
    chain = 0,
    lastFrame = 0;
let audible = true,
    slow = false;
function fail(error) {
    ready = false;
    $('cover').hidden = false;
    $('message').textContent = '실험장 실행 오류 · ' + (error.message || error);
    $('resume').hidden = true;
    worker?.terminate();
}
function send(type, extra = {}) {
    worker.postMessage({
        type,
        epoch,
        parts: { ...parts, tool },
        scene,
        weapon: $('rival-weapon').value,
        ...extra,
    });
}
function refresh() {
    for (const button of equipment)
        button.setAttribute(
            'aria-pressed',
            parts[button.dataset.part] && (!tool || button.dataset.part === 'boost'),
        );
    for (const button of tools) button.setAttribute('aria-pressed', tool === button.dataset.tool);
    $('fire').hidden = !tool;
    if (tool) $('verb').textContent = verbs[tool][0];
    for (const button of scenes) button.setAttribute('aria-pressed', scene === button.dataset.scene);
    $('boost').disabled = !parts.boost;
    $('sound').setAttribute('aria-pressed', audible);
    $('pause').setAttribute('aria-pressed', paused);
}
function release() {
    keys.clear();
    pressing = jump = fire = false;
    pointer = target = stick = null;
    $('stick').hidden = true;
    $('boost').classList.remove('held');
}
function reset(name) {
    if (sample && !sample.duel && (sample.stats.peak > 0 || sample.stats.broken || sample.stats.best)) {
        const s = sample.stats;
        attempts.set(scene, '직전  ' + metrics[scene][1](s) + '  ·  파괴 ' + s.broken);
    }
    release();
    epoch++;
    scene = name;
    if (location.hash === '#duel' || name === 'duel')
        history.replaceState(null, '', location.pathname + location.search + (name === 'duel' ? '#duel' : ''));
    $('duel-panel').hidden = scene !== 'duel';
    document.body.classList.toggle('dueling', scene === 'duel');
    if (scene !== 'duel') $('metric').textContent = metrics[scene][0];
    $('last').hidden = !attempts.has(scene);
    $('last').textContent = attempts.get(scene) ?? '';
    chain = 0;
    $('tip').textContent = tool ? verbs[tool][1] : tips[name];
    $('callout').hidden = true;
    arena.traces.length = arena.effects.length = 0;
    arena.shake = 0;
    arena.snap = true;
    busy = true;
    sample = null;
    refresh();
    send('reset');
}
function selectTool(kind) {
    if (!ready || paused) return;
    tool = tool === kind ? null : kind;
    if (sample?.duel?.result) return reset(scene);
    fire = false;
    refresh();
    $('tip').textContent = tool ? verbs[tool][1] : tips[scene];
}
function toggle(part) {
    if (!ready || paused) return;
    if (tool && part !== 'boost') {
        tool = null;
        fire = false;
        parts.ram = parts.saw = parts.vertical = false;
    }
    parts[part] = !parts[part];
    if (sample?.duel?.result) return reset(scene);
    if (!parts.boost) pressing = false;
    refresh();
    $('tip').textContent = parts[part]
        ? {
              ram: '앞쪽 충각으로 정면을 노리세요',
              saw: '전방 쌍톱날로 앞줄을 양옆으로 밀어내세요',
              vertical: '가운데 톱날을 적 아래로 밀어 넣어 띄우세요',
              boost: '추진 버튼이나 Shift를 길게 누르세요',
          }[part]
        : tips[scene];
}
function pause(value) {
    if (!ready || paused === value) return;
    release();
    paused = value;
    $('message').textContent = '잠시 멈췄어요';
    $('cover').hidden = !paused;
    $('resume').hidden = !paused;
    refresh();
    if (paused) send('pause');
}
function callout(text) {
    $('callout').textContent = text;
    $('callout').hidden = false;
    noticeUntil = sample.time + 1.05;
}
function receive({ data }) {
    if (data.epoch !== epoch) return;
    busy = false;
    sample = data.state;
    const { stats, player, time, events } = sample;
    if (!ready) {
        ready = true;
        $('cover').hidden = true;
    }
    for (const event of events.slice(-28)) {
        if (audible) sound.play(event.kind, 0.52 + 0.42 * event.power);
        if (event.kind === 'reflect') callout(event.id === player.id ? '반사 성공!' : '상대가 반사!');
        if (['jump', 'boost', 'arm'].includes(event.kind)) continue;
        if (!arena.reduced) arena.shake = Math.max(arena.shake, event.power * 6);
        arena.effects.push({ ...event, time });
    }
    if (arena.effects.length > 64) arena.effects.splice(0, arena.effects.length - 64);
    if (!sample.duel && stats.chain >= 2 && stats.chain > chain) callout(stats.chain + ' 연쇄!');
    chain = stats.chain;
    if (time > noticeUntil) $('callout').hidden = true;
    if (!sample.bodies.length) $('tip').textContent = '전부 파괴!  ↻ 로 같은 코스에 다시 도전하세요';
    $('speed').textContent = Math.round(Math.hypot(player.vx, player.vy));
    if (sample.duel) {
        const { rival, started, clock, result, aim } = sample.duel;
        $('my-hp').value = player.hp;
        $('enemy-hp').value = rival.hp;
        const status = result
            ? { win: '승리', lose: '패배', draw: '무승부' }[result]
            : !started
              ? '이동하면 시작'
              : aim
                ? '공격 예고'
                : Math.ceil(ROUND_SECONDS - clock) + '초';
        if ($('duel-status').textContent !== status) $('duel-status').textContent = status;
        if (result) {
            callout(status);
            $('tip').textContent = '↻ 다시 대결  ·  상대 무기를 바꿔 도전하세요';
            release();
        }
    } else $('best').textContent = scene === 'chain' ? stats.best : metrics[scene][1](stats);
    $('broken').textContent = stats.broken;
    $('jump').style.setProperty('--cool', ((player.jumpCooldown * 1000) / COOLDOWN_MS) * 100 + '%');
    $('boost').classList.toggle('held', player.boosting);
    if (tool && player.tool.kind === tool) {
        const arm = player.tool;
        const throwing = tool === 'claw' && arm.held !== null;
        const verb = throwing ? '던지기' : tool === 'lifter' && arm.held !== null ? '내리기' : verbs[tool][0];
        if ($('verb').textContent !== verb) $('verb').textContent = verb;
        $('fire').classList.toggle('ready', arm.ready);
        $('fire').style.setProperty('--cool', Math.min(1, arm.cooldown / TOOLS[tool].interval) * 100 + '%');
    }
}

function input() {
    const held = (a, b) => Number(keys.has(a) || keys.has(b));
    let x = held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft');
    let y = held('KeyS', 'ArrowDown') - held('KeyW', 'ArrowUp');
    if (stick) ({ x, y } = stick);
    if (x || y) target = null;
    if (target) {
        const p = sample.player;
        x = target.x - p.x;
        y = target.y - p.y;
        const len = Math.hypot(x, y);
        if (len < 20 || (target.until && sample.time > target.until)) {
            target = null;
            return { x: 0, y: 0 };
        }
        if (!target.until) target.until = sample.time + len / 250 + 1;
        const scale = Math.max(len, 115);
        return { x: x / scale, y: y / scale };
    }
    y *= Math.SQRT2;
    const scale = Math.max(1, Math.hypot(x, y)) * Math.SQRT2;
    return { x: (x - y) / scale, y: (x + y) / scale };
}
function animate(now) {
    if (ready && !paused && sample) {
        if (!busy && !sample.duel?.result) {
            busy = true;
            const boost = pressing || keys.has('ShiftLeft') || keys.has('ShiftRight');
            send('frame', { now, slow, input: { ...input(), boost, jump, fire } });
            jump = fire = false;
        }
        try {
            arena.paint(sample, Math.min(50, now - lastFrame), target);
            const gear = Object.keys(sample.parts)
                .filter((key) => sample.parts[key])
                .join(' ');
            if (canvas.dataset.gear !== gear) canvas.dataset.gear = gear;
            const kind = sample.player.tool.kind ?? '';
            if (canvas.dataset.tool !== kind) canvas.dataset.tool = kind;
        } catch (err) {
            fail(err);
            throw err;
        }
    }
    lastFrame = now;
    requestAnimationFrame(animate);
}
function jumpOnce() {
    if (!paused && sample && sample.player.jumpCooldown <= 0) jump = true;
}
function control(event) {
    if (!ready || event.ctrlKey || event.altKey || event.metaKey) return;
    if (
        event.target?.tagName === 'SELECT' &&
        ['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Space', 'Enter'].includes(event.code)
    )
        return;
    const code = event.code;
    if (['Space', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(code)) event.preventDefault();
    if (event.repeat) return;
    if (code === 'KeyP' || code === 'Escape') return pause(!paused);
    if (paused) return;
    if (code === 'KeyT') return $('slow').click();
    if (code === 'KeyR') return reset(scene);
    if (code === 'Space') return jumpOnce();
    if (code === 'KeyE' && tool) {
        fire = true;
        return;
    }
    const mount = tools.find((b) => {
        const key = b.getAttribute('aria-keyshortcuts');
        return code === (/^[0-9]$/.test(key) ? 'Digit' : 'Key') + key;
    });
    if (mount) return selectTool(mount.dataset.tool);
    const part = equipment.find((b, i) => code === 'Digit' + (i + 1));
    if (part) return toggle(part.dataset.part);
    keys.add(code);
}
function bind() {
    window.addEventListener('keydown', control);
    window.addEventListener('keyup', (e) => keys.delete(e.code));
    window.addEventListener('blur', release);
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) pause(true);
    });
    window.addEventListener('resize', () => arena.resize());
    for (const type of ['keydown', 'pointerdown'])
        window.addEventListener(type, () => sound.unlock(), { once: true });
    for (const b of equipment) b.onclick = () => toggle(b.dataset.part);
    for (const b of tools) b.onclick = () => selectTool(b.dataset.tool);
    $('fire').onclick = () => {
        if (ready && !paused && tool) fire = true;
    };
    for (const b of scenes) b.onclick = () => reset(b.dataset.scene);
    $('rival-weapon').onchange = () => {
        $('rival-weapon').blur();
        reset('duel');
    };
    $('reset').onclick = () => reset(scene);
    $('slow').onclick = () => {
        slow = !slow;
        $('slow').textContent = slow ? '¼×' : '1×';
        $('slow').setAttribute('aria-pressed', slow);
    };
    $('sound').onclick = () => {
        audible = !audible;
        sound.setMuted(!audible);
        refresh();
    };
    $('pause').onclick = () => pause(!paused);
    $('resume').onclick = () => pause(false);
    $('jump').onclick = jumpOnce;
    $('boost').onpointerdown = (e) => {
        $('boost').setPointerCapture(e.pointerId);
        pressing = true;
    };
    $('boost').onlostpointercapture = () => {
        pressing = false;
    };
    canvas.onpointerdown = (e) => {
        if (!ready || paused || pointer || e.button !== 0) return;
        canvas.setPointerCapture(e.pointerId);
        pointer = { id: e.pointerId, x: e.clientX, y: e.clientY };
        target = arena.screenToWorld(e.clientX, e.clientY);
    };
    canvas.onpointermove = (e) => {
        if (pointer?.id !== e.pointerId) return;
        const dx = e.clientX - pointer.x,
            dy = e.clientY - pointer.y;
        const d = Math.hypot(dx, dy);
        if (!stick && d < 8) return;
        const scale = Math.max(d, 36);
        stick = { x: dx / scale, y: dy / scale };
        target = null;
        const marker = $('stick');
        marker.hidden = false;
        marker.style.left = pointer.x + 'px';
        marker.style.top = pointer.y + 'px';
        marker.firstElementChild.style.transform = 'translate(' + stick.x * 36 + 'px,' + stick.y * 36 + 'px)';
    };
    canvas.onlostpointercapture = (e) => {
        if (pointer?.id !== e.pointerId) return;
        pointer = stick = null;
        $('stick').hidden = true;
    };
    canvas.onpointercancel = () => {
        target = null;
    };
}
try {
    arena = new Arena(canvas);
    await arena.ready;
    worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = receive;
    worker.onerror = fail;
    bind();
    reset(scene);
    requestAnimationFrame(animate);
} catch (err) {
    fail(err);
    console.error(err);
}
