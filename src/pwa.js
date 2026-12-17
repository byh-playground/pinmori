import { preparePwaIsolationReload, registerPwa } from '@gamekit/pwa';

// PWA lifecycle stays independent of the authoritative game and manual-save state.
export function setupPwa({ tr, notice, safeToReload, warmExpeditionAssets }) {
    const button = document.getElementById('pwa-install');
    if (!button) return;
    const display = matchMedia('(display-mode: standalone)');
    const installed = () => display.matches || navigator.standalone === true;
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const safari = /Safari/.test(navigator.userAgent) &&
        !/CriOS|FxiOS|EdgiOS|OPiOS/.test(navigator.userAgent);
    let appInstalled = false;
    let busy = false;
    const refresh = () => {
        button.hidden = appInstalled || installed() ||
            (!pwa.installable && !(ios && safari));
        button.disabled = busy;
    };
    const pwa = registerPwa({
        serviceWorker: './sw.js',
        onError: (error) => console.warn('[Pinmori PWA]', error),
        onInstallable: () => refresh(),
    });
    const onInstalled = () => {
        appInstalled = true;
        refresh();
    };
    const onClick = async () => {
        if (busy || installed()) return;
        if (!pwa.installable) {
            if (ios && safari) {
                notice(tr('Safari 공유 메뉴 → 홈 화면에 추가를 선택하세요.',
                    'In Safari, tap Share, then Add to Home Screen.'));
            }
            return;
        }
        busy = true;
        refresh();
        try {
            const outcome = await pwa.install();
            if (outcome === 'accepted') appInstalled = true;
        } catch (error) {
            console.warn('[Pinmori PWA install]', error);
            notice(tr('앱 설치를 시작하지 못했어요. 브라우저 메뉴에서 설치해 주세요.',
                'Could not start installation. Use your browser menu.'), true);
        } finally {
            busy = false;
            refresh();
        }
    };
    button.addEventListener('click', onClick);
    window.addEventListener('appinstalled', onInstalled);
    display.addEventListener('change', refresh);
    window.addEventListener('pagehide', ({ persisted }) => {
        if (persisted) return;
        pwa.dispose();
        button.removeEventListener('click', onClick);
        window.removeEventListener('appinstalled', onInstalled);
        display.removeEventListener('change', refresh);
    });
    refresh();
    void preparePwaIsolationReload().then((reload) => {
        if (safeToReload?.() && reload?.()) return;
        if (navigator.serviceWorker?.controller && navigator.onLine && warmExpeditionAssets) {
            const warm = () => void warmExpeditionAssets().catch((error) =>
                console.warn('[Pinmori PWA expedition assets]', error));
            if (globalThis.requestIdleCallback) requestIdleCallback(warm, { timeout: 4000 });
            else setTimeout(warm, 0);
        }
    }).catch((error) => console.warn('[Pinmori PWA isolation]', error));
}
