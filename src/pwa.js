import { preparePwaIsolationReload, registerPwa } from '@gamekit/pwa';

// PWA lifecycle stays independent of the authoritative game and manual-save state.
// GameKit owns the browser install prompt and service worker registration;
// the product owns the install button, notice, isolation reload and idle warmup.
export class PwaInstallLifecycle {
    #button;
    #display;
    #policy;
    #pwa;
    #manualInstall;
    #appInstalled = false;
    #busy = false;
    #disposed = false;
    #warmJob = null;

    static mount(options) {
        const button = document.getElementById('pwa-install');
        if (button) new PwaInstallLifecycle(button, options);
    }
    constructor(button, policy) {
        this.#button = button;
        this.#policy = policy;
        this.#display = matchMedia('(display-mode: standalone)');
        this.#manualInstall = PwaInstallLifecycle.manualInstallSupported(navigator);
        this.#pwa = registerPwa({
            serviceWorker: './sw.js',
            onError: error => console.warn('[Pinmori PWA]', error),
            onInstallable: () => this.#refresh(),
        });
        button.addEventListener('click', this.#onClick);
        window.addEventListener('appinstalled', this.#onInstalled);
        this.#display.addEventListener('change', this.#onDisplayChange);
        window.addEventListener('pagehide', this.#onPageHide);
        this.#refresh();
        void this.#prepareIsolation();
    }

    static manualInstallSupported(browser) {
        const ios = /iPad|iPhone|iPod/.test(browser.userAgent) ||
            (browser.platform === 'MacIntel' && browser.maxTouchPoints > 1);
        const safari = /Safari/.test(browser.userAgent) &&
            !/CriOS|FxiOS|EdgiOS|OPiOS/.test(browser.userAgent);
        return ios && safari;
    }

    #installed() {
        return this.#display.matches || navigator.standalone === true;
    }
    #refresh() {
        if (this.#disposed) return;
        this.#button.hidden = this.#appInstalled || this.#installed() ||
            (!this.#pwa.installable && !this.#manualInstall);
        this.#button.disabled = this.#busy;
    }

    #onClick = () => { void this.install(); };
    #onInstalled = () => {
        this.#appInstalled = true;
        this.#refresh();
    };
    #onDisplayChange = () => this.#refresh();
    #onPageHide = ({ persisted }) => {
        if (!persisted) this.dispose();
    };

    async install() {
        if (this.#disposed || this.#busy || this.#installed()) return;
        const { notice, tr } = this.#policy;
        if (!this.#pwa.installable) {
            if (this.#manualInstall) {
                notice(tr('Safari 공유 메뉴 → 홈 화면에 추가를 선택하세요.',
                    'In Safari, tap Share, then Add to Home Screen.'));
            }
            return;
        }
        this.#busy = true;
        this.#refresh();
        try {
            const outcome = await this.#pwa.install();
            if (!this.#disposed && outcome === 'accepted') this.#appInstalled = true;
        } catch (error) {
            if (!this.#disposed) {
                console.warn('[Pinmori PWA install]', error);
                notice(tr('앱 설치를 시작하지 못했어요. 브라우저 메뉴에서 설치해 주세요.',
                    'Could not start installation. Use your browser menu.'), true);
            }
        } finally {
            this.#busy = false;
            this.#refresh();
        }
    }
    async #prepareIsolation() {
        const { safeToReload, warmExpeditionAssets } = this.#policy;
        try {
            const reload = await preparePwaIsolationReload();
            if (this.#disposed) return;
            if (safeToReload?.() && reload?.()) return;
            if (navigator.serviceWorker?.controller && navigator.onLine && warmExpeditionAssets)
                this.#scheduleWarm();
        } catch (error) {
            if (!this.#disposed) console.warn('[Pinmori PWA isolation]', error);
        }
    }
    #scheduleWarm() {
        const { warmExpeditionAssets } = this.#policy;
        const warm = () => {
            this.#warmJob = null;
            if (this.#disposed) return;
            void warmExpeditionAssets().catch(error =>
                console.warn('[Pinmori PWA expedition assets]', error));
        };
        this.#warmJob = globalThis.requestIdleCallback
            ? { kind: 'idle', id: requestIdleCallback(warm, { timeout: 4000 }) }
            : { kind: 'timeout', id: setTimeout(warm, 0) };
    }
    dispose() {
        if (this.#disposed) return;
        this.#disposed = true;
        const job = this.#warmJob;
        this.#warmJob = null;
        if (job?.kind === 'idle') globalThis.cancelIdleCallback?.(job.id);
        else if (job) clearTimeout(job.id);
        this.#pwa.dispose();
        this.#button.removeEventListener('click', this.#onClick);
        window.removeEventListener('appinstalled', this.#onInstalled);
        this.#display.removeEventListener('change', this.#onDisplayChange);
        window.removeEventListener('pagehide', this.#onPageHide);
    }
}

// Compatibility entry for external importers; all product behavior belongs
// to PwaInstallLifecycle. The return contract remains undefined.
export const setupPwa = PwaInstallLifecycle.mount;
