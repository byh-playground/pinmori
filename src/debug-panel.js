import { CONFIG, restoreGame } from './sim.js';
import { GIANTS } from './giants.js';
import { GIANT_ATLAS_URL } from './art.js';
import { createDebugSave, giantEncounter, withDebugParts } from './debug-campaign.js';

const format = 'pinmori-debug-1';
function download(blob, filename) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}

export function installDebugPanel(api, params) {
    const root = document.createElement('div');
    root.id = 'debug-workbench';
    root.dataset.gamekitUi = '';
    root.innerHTML = `
        <button id="debug-open" title="디버그 열기 (F2)">디버그</button>
        <dialog aria-label="핀모리 디버그">
            <header><strong>원정 디버그</strong><button data-act="close" aria-label="닫기">×</button></header>
            <p id="debug-current"></p>
            <button data-act="gallery">거대 보스 16종 보기</button>
            <div class="giant-lineup"></div>
            <fieldset><legend>환경 설정</legend>
                <label>부품<input type="number" name="parts" min="0" max="9999999" required></label>
                <button data-act="fund">현재 부품 변경</button>
                <label>시드<input type="number" name="seed" min="0" max="4294967295" required></label>
                <label>시작 기판<select name="level"></select></label>
                <button data-act="restart">새로 시작</button><button data-act="link">시작 링크 복사</button>
            </fieldset>
            <fieldset><legend>장면 보관</legend>
                <button data-act="keep">현재 장면 기억</button><button data-act="restore" disabled>장면 복원</button>
                <button data-act="export">현재 장면 파일 저장</button><button data-act="import">파일 불러오기</button>
                <input hidden type="file" accept=".json,application/json">
            </fieldset>
            <div class="debug-actions"><button data-act="pause"></button><button data-act="png">화면 PNG 저장</button></div>
            <p role="status"></p>
            <small>F2 패널 · F8 전장 촬영 · 일반 저장과 분리된 테스트 원정</small>
        </dialog>`;
    document.body.append(root);
    const select = (q) => root.querySelector(q);
    const dialog = select('dialog');
    const gallery = select('.giant-lineup');
    const entries = Object.entries(GIANTS);
    for (const [row,[id,giant]] of entries.entries()) {
        const button = document.createElement('button');
        button.dataset.act = 'giant';
        button.dataset.giant = id;
        button.innerHTML = '<small>' + id.padStart(2,'0') + '</small><i></i><b>' + giant.name + '</b><span>' + giant.skill + '</span>';
        const sprite = button.querySelector('i');
        sprite.style.backgroundImage = 'url("' + GIANT_ATLAS_URL + '")';
        sprite.style.backgroundPositionY = (100 * row / (entries.length-1)) + '%';
        gallery.append(button);
    }
    function showGallery(value) {
        dialog.classList.toggle('giant-view',value);
        select('header strong').textContent = value ? '거대 보스 · 16종' : '원정 디버그';
        select('[data-act=gallery]').textContent = value ? '← 디버그 설정' : '거대 보스 16종 보기';
        status(value ? '보스를 선택하면 해당 무리 앞에서 새 테스트 원정이 일시정지 상태로 열립니다.' : '');
        dialog.scrollTop = 0;
    }
    function encounter(id) {
        const scene = giantEncounter(id);
        scene.camera.zoom = Math.min(1.2, innerWidth / 660, innerHeight / 540);
        load(scene);
    }
    let initial = params.get('giant');
    const opener = select('#debug-open');
    opener.hidden = true;
    const seed = select('[name=seed]'),
        parts = select('[name=parts]'),
        level = select('select');
    const file = select('input[type=file]');
    const status = (msg) => {
        select('[role=status]').textContent = msg;
    };
    let slot,
        resume = false,
        busy = false,
        capturing = false;
    const number = (key, max, fallback) => {
        const input = params.get(key);
        return /^\d+$/.test(input) && Number(input) <= max ? Number(input) : fallback;
    };
    seed.value = number('seed', 4294967295, CONFIG.seed);
    parts.value = number('parts', 9999999, 100000);
    for (let i = 1; i <= 5; i++) level.add(new Option(4 + i * 2 + ' × ' + (3 + i), i));
    level.value = number('level', 5, 3) || 3;
    function values() {
        if (!parts.reportValidity() || !seed.reportValidity()) return null;
        return { parts: parts.valueAsNumber, seed: seed.valueAsNumber, level: Number(level.value) };
    }
    function start() {
        if (initial && Object.hasOwn(GIANTS, initial)) {
            const id = Number(initial);
            initial = null;
            return encounter(id);
        }
        const config = values();
        if (!config) return;
        load({ save: createDebugSave(config), build: true, paused: false });
    }
    function open() {
        if (!api.available() || busy || dialog.open) return;
        resume = !api.paused();
        api.setPaused(true);
        const { tick, resources, base } = api.state();
        select('#debug-current').textContent =
            '틱 ' +
            tick +
            '  ·  ' +
            base.cols +
            '×' +
            base.rows +
            '  ·  부품 ' +
            resources.parts.toLocaleString();
        select('[data-act=pause]').textContent = resume ? '멈춘 채 닫기' : '재생하며 닫기';
        status(
            slot ? '기억한 장면 · 틱 ' + slot.save.tick : '파일에 저장하면 새로고침 후에도 불러올 수 있어요.',
        );
        dialog.showModal();
        if (dialog.classList.contains('giant-view')) showGallery(true);
    }
    function close() {
        dialog.close();
        if (resume) api.setPaused(false);
    }
    function load(scene) {
        resume = false;
        dialog.close();
        api.load(scene);
    }
    async function snapshot() {
        return { format, version: CONFIG.version, ...api.view(), save: await api.snapshot() };
    }
    function capture() {
        if (!api.available() || capturing) return;
        capturing = true;
    }
    async function action(key) {
        switch (key) {
            case 'gallery':
                return showGallery(!dialog.classList.contains('giant-view'));
            case 'close':
                return close();
            case 'pause':
                resume = !resume;
                return close();
            case 'restart':
                return start();
            case 'fund': {
                if (!parts.reportValidity()) return;
                const scene = await snapshot();
                load({ ...scene, save: withDebugParts(scene.save, parts.valueAsNumber), paused: !resume });
                return;
            }
            case 'link': {
                const config = values();
                if (!config) return;
                const url = new URL(location.pathname, location.origin);
                url.search = new URLSearchParams({ debug: 'build', ...config });
                await navigator.clipboard.writeText(url.href);
                return status('시작 설정 링크를 복사했어요. 진행 상황은 장면 파일로 저장하세요.');
            }
            case 'keep':
                slot = await snapshot();
                select('[data-act=restore]').disabled = false;
                return status('틱 ' + slot.save.tick + ' 기억 완료 · 복원하면 일시정지됩니다.');
            case 'restore':
                return load(structuredClone(slot));
            case 'export': {
                const scene = await snapshot();
                download(
                    new Blob([JSON.stringify(scene)], { type: 'application/json' }),
                    'pinmori-' + scene.save.tick + '.json',
                );
                return status('원정과 카메라 위치를 파일에 저장했어요.');
            }
            case 'import':
                return file.click();
            case 'read': {
                if (!file.files.length) return;
                const input = file.files[0];
                file.value = '';
                const scene = JSON.parse(await input.text());
                const camera = scene?.camera;
                if (
                    scene?.format !== format ||
                    !camera ||
                    ![camera.x, camera.y, camera.zoom].every(Number.isFinite) ||
                    camera.zoom <= 0 ||
                    camera.zoom > 20 ||
                    Math.abs(camera.x) > 100000 ||
                    Math.abs(camera.y) > 100000 ||
                    restoreGame(scene.save).mode !== 'campaign'
                )
                    throw Error('Invalid scene');
                return load({
                    camera,
                    save: scene.save,
                    build: scene.build === true,
                    follow: scene.follow === true,
                });
            }
            case 'png':
                capture();
                return status('게임 UI를 제외한 전장만 저장합니다.');
        }
    }
    async function run(key) {
        if (busy) return;
        busy = true;
        try {
            if (typeof key === 'number') encounter(key);
            else await action(key);
        } catch (error) {
            console.warn(error);
            status(
                key === 'read'
                    ? '호환되는 핀모리 디버그 장면 파일을 선택하세요.'
                    : '작업을 완료하지 못했어요. 입력값과 브라우저 권한을 확인하세요.',
            );
        } finally {
            busy = false;
        }
    }
    opener.onclick = open;
    dialog.onclick = (e) => {
        const button = e.target.closest('button');
        if (button?.dataset.giant) return void run(Number(button.dataset.giant));
        const key = button?.dataset.act;
        if (key) void run(key);
    };
    dialog.oncancel = (e) => {
        e.preventDefault();
        void run('close');
    };
    file.onchange = () => void run('read');
    window.addEventListener(
        'keydown',
        (e) => {
            if (!dialog.open && !api.available()) return;
            if (dialog.open || e.key === 'F2' || e.key === 'F8') e.stopImmediatePropagation();
            if (e.key === 'F2' || e.key === 'F8') {
                e.preventDefault();
                if (!e.repeat) e.key === 'F8' ? capture() : dialog.open ? void run('close') : open();
            }
        },
        true,
    );
    return {
        start,
        frame(canvas) {
            if (opener.hidden === api.available()) opener.hidden = !opener.hidden;
            if (initial === 'all' && !opener.hidden) {
                initial = null;
                open();
                showGallery(true);
            }
            if (!capturing) return;
            capturing = false;
            const tick = api.state().tick;
            canvas.toBlob((blob) => {
                if (blob) download(blob, 'pinmori-' + tick + '.png');
                else status('화면을 저장할 수 없어요.');
            }, 'image/png');
        },
    };
}
