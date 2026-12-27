import { CONFIG, restoreGame } from './sim.js';
import { GIANTS } from './giants.js';
import { createDebugSave, giantEncounter, withDebugParts } from './debug-campaign.js';

const format = 'pinmori-debug-1';
export class DebugPanel {
    static #download(blob, filename) {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = filename;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    }
    #api;
    #params;
    #root;
    #dialog;
    #initial;
    #opener;
    #seed;
    #parts;
    #level;
    #file;
    #slot;
    #resume;
    #busy;
    #capturing;

    constructor(api, params) {
        this.#api = api;
        this.#params = params;
        this.#root = document.createElement('div');
        this.#root.id = 'debug-workbench';
        this.#root.dataset.gamekitUi = '';
        this.#root.innerHTML = `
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
        document.body.append(this.#root);
        this.#dialog = this.#select('dialog');
        const gallery = this.#select('.giant-lineup');
        const entries = Object.entries(GIANTS);
        for (const [row, [id, giant]] of entries.entries()) {
            const button = document.createElement('button');
            button.dataset.act = 'giant';
            button.dataset.giant = id;
            button.innerHTML =
                '<small>' +
                id.padStart(2, '0') +
                '</small><i></i><b>' +
                giant.name +
                '</b><span>' +
                giant.skill +
                '</span>';
            const sprite = button.querySelector('i');
            sprite.style.backgroundImage = 'url("' + this.#api.giantPreview + '")';
            sprite.style.backgroundPositionY = (100 * row) / (entries.length - 1) + '%';
            gallery.append(button);
        }
        this.#initial = this.#params.get('giant');
        this.#opener = this.#select('#debug-open');
        this.#opener.hidden = true;
        this.#seed = this.#select('[name=seed]');
        this.#parts = this.#select('[name=parts]');
        this.#level = this.#select('select');
        this.#file = this.#select('input[type=file]');
        this.#resume = false;
        this.#busy = false;
        this.#capturing = false;
        this.#seed.value = this.#number('seed', 4294967295, CONFIG.seed);
        this.#parts.value = this.#number('parts', 9999999, 100000);
        for (let i = 1; i <= 5; i++) this.#level.add(new Option(4 + i * 2 + ' × ' + (3 + i), i));
        this.#level.value = this.#number('level', 5, 3) || 3;
        this.#opener.onclick = this.#open.bind(this);
        this.#dialog.onclick = (e) => {
            const button = e.target.closest('button');
            if (button?.dataset.giant) return void this.#run(Number(button.dataset.giant));
            const key = button?.dataset.act;
            if (key) void this.#run(key);
        };
        this.#dialog.oncancel = (e) => {
            e.preventDefault();
            void this.#run('close');
        };
        this.#file.onchange = () => void this.#run('read');
        window.addEventListener(
            'keydown',
            (e) => {
                if (!this.#dialog.open && !this.#api.available()) return;
                if (this.#dialog.open || e.key === 'F2' || e.key === 'F8') e.stopImmediatePropagation();
                if (e.key === 'F2' || e.key === 'F8') {
                    e.preventDefault();
                    if (!e.repeat)
                        e.key === 'F8' ? this.#capture() : this.#dialog.open ? void this.#run('close') : this.#open();
                }
            },
            true,
        );
    }

    #select(q) {
        return this.#root.querySelector(q);
    }

    #showGallery(value) {
        this.#dialog.classList.toggle('giant-view', value);
        this.#select('header strong').textContent = value ? '거대 보스 · 16종' : '원정 디버그';
        this.#select('[data-act=gallery]').textContent = value ? '← 디버그 설정' : '거대 보스 16종 보기';
        this.#status(value ? '보스를 선택하면 해당 서식지 앞에서 새 테스트 원정이 일시정지 상태로 열립니다.' : '');
        this.#dialog.scrollTop = 0;
    }

    #encounter(id) {
        const scene = giantEncounter(id);
        scene.camera.zoom = Math.min(1.2, innerWidth / 660, innerHeight / 540);
        this.#load(scene);
    }

    #status(msg) {
        this.#select('[role=status]').textContent = msg;
    }

    #number(key, max, fallback) {
        const input = this.#params.get(key);
        return /^\d+$/.test(input) && Number(input) <= max ? Number(input) : fallback;
    }

    #values() {
        if (!this.#parts.reportValidity() || !this.#seed.reportValidity()) return null;
        return { parts: this.#parts.valueAsNumber, seed: this.#seed.valueAsNumber, level: Number(this.#level.value) };
    }

    start() {
        if (this.#initial && Object.hasOwn(GIANTS, this.#initial)) {
            const id = Number(this.#initial);
            this.#initial = null;
            return this.#encounter(id);
        }
        const config = this.#values();
        if (!config) return;
        this.#load({ save: createDebugSave(config), build: true, paused: false });
    }

    #open() {
        if (!this.#api.available() || this.#busy || this.#dialog.open) return;
        this.#resume = !this.#api.paused();
        this.#api.setPaused(true);
        const { tick, resources, base } = this.#api.state();
        this.#select('#debug-current').textContent =
            '틱 ' + tick + '  ·  ' + base.cols + '×' + base.rows + '  ·  부품 ' + resources.parts.toLocaleString();
        this.#select('[data-act=pause]').textContent = this.#resume ? '멈춘 채 닫기' : '재생하며 닫기';
        this.#status(
            this.#slot
                ? '기억한 장면 · 틱 ' + this.#slot.save.tick
                : '파일에 저장하면 새로고침 후에도 불러올 수 있어요.',
        );
        this.#dialog.showModal();
        if (this.#dialog.classList.contains('giant-view')) this.#showGallery(true);
    }

    #close() {
        this.#dialog.close();
        if (this.#resume) this.#api.setPaused(false);
    }

    #load(scene) {
        this.#resume = false;
        this.#dialog.close();
        this.#api.load(scene);
    }

    async #snapshot() {
        return { format, version: CONFIG.version, ...this.#api.view(), save: await this.#api.snapshot() };
    }

    #capture() {
        if (!this.#api.available() || this.#capturing) return;
        this.#capturing = true;
    }

    async #action(key) {
        switch (key) {
            case 'gallery':
                return this.#showGallery(!this.#dialog.classList.contains('giant-view'));
            case 'close':
                return this.#close();
            case 'pause':
                this.#resume = !this.#resume;
                return this.#close();
            case 'restart':
                return this.start();
            case 'fund': {
                if (!this.#parts.reportValidity()) return;
                const scene = await this.#snapshot();
                this.#load({
                    ...scene,
                    save: withDebugParts(scene.save, this.#parts.valueAsNumber),
                    paused: !this.#resume,
                });
                return;
            }
            case 'link': {
                const config = this.#values();
                if (!config) return;
                const url = new URL(location.pathname, location.origin);
                url.search = new URLSearchParams({ debug: 'build', ...config });
                await navigator.clipboard.writeText(url.href);
                return this.#status('시작 설정 링크를 복사했어요. 진행 상황은 장면 파일로 저장하세요.');
            }
            case 'keep':
                this.#slot = await this.#snapshot();
                this.#select('[data-act=restore]').disabled = false;
                return this.#status('틱 ' + this.#slot.save.tick + ' 기억 완료 · 복원하면 일시정지됩니다.');
            case 'restore':
                return this.#load(structuredClone(this.#slot));
            case 'export': {
                const scene = await this.#snapshot();
                DebugPanel.#download(
                    new Blob([JSON.stringify(scene)], { type: 'application/json' }),
                    'pinmori-' + scene.save.tick + '.json',
                );
                return this.#status('원정과 카메라 위치를 파일에 저장했어요.');
            }
            case 'import':
                return this.#file.click();
            case 'read': {
                if (!this.#file.files.length) return;
                const input = this.#file.files[0];
                this.#file.value = '';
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
                return this.#load({
                    camera,
                    save: scene.save,
                    build: scene.build === true,
                    follow: scene.follow === true,
                });
            }
            case 'png':
                this.#capture();
                return this.#status('게임 UI를 제외한 전장만 저장합니다.');
        }
    }

    async #run(key) {
        if (this.#busy) return;
        this.#busy = true;
        try {
            if (typeof key === 'number') this.#encounter(key);
            else await this.#action(key);
        } catch (error) {
            console.warn(error);
            this.#status(
                key === 'read'
                    ? '호환되는 핀모리 디버그 장면 파일을 선택하세요.'
                    : '작업을 완료하지 못했어요. 입력값과 브라우저 권한을 확인하세요.',
            );
        } finally {
            this.#busy = false;
        }
    }

    frame(canvas) {
        if (this.#opener.hidden === this.#api.available()) this.#opener.hidden = !this.#opener.hidden;
        if (this.#initial === 'all' && !this.#opener.hidden) {
            this.#initial = null;
            this.#open();
            this.#showGallery(true);
        }
        if (!this.#capturing) return;
        this.#capturing = false;
        const tick = this.#api.state().tick;
        canvas.toBlob((blob) => {
            if (blob) DebugPanel.#download(blob, 'pinmori-' + tick + '.png');
            else this.#status('화면을 저장할 수 없어요.');
        }, 'image/png');
    }
}
