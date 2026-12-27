import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const sdk = process.env.PINMORI_GAMEKIT_DIR || resolve(root, '.qa-gamekit');
const hooks = registerHooks({ resolve(spec, context, next) {
    if (spec.startsWith('@game/')) return { url: pathToFileURL(resolve(root, 'src', spec.slice(6) + '.js')).href, shortCircuit: true };
    if (spec.startsWith('@gamekit/')) return { url: pathToFileURL(resolve(sdk, spec.slice(9) + '.js')).href, shortCircuit: true };
    return next(spec, context);
} });
const { PwaInstallLifecycle, setupPwa } = await import('../src/pwa.js');
const { ExpeditionProtocol, privateExpedition, acceptsExpeditionCommand } = await import('../src/multiplayer-protocol.js');
hooks.deregister();

assert.equal(setupPwa, PwaInstallLifecycle.mount);
assert.equal(privateExpedition, ExpeditionProtocol.privateExpedition);
assert.equal(acceptsExpeditionCommand, ExpeditionProtocol.acceptsExpeditionCommand);
for (const [channel, expected] of [
    ['private-12345678-1234-abcd-0000-123456789abc', true],
    ['private-12345678-1234-ABCD-0000-123456789abc', false],
    ['private-12345678-1234-abcd-0000-123456789ab', false],
    ['public', false], [null, false], [42, false],
]) assert.equal(privateExpedition(channel), expected);
for (const [command, expected] of [
    [{ type: 'move' }, true], [{ type: 'attack', targetPart: 6 }, true],
    [{ type: 'attack', targetPart: 7 }, false], [{ type: 'attack', targetPart: 0.5 }, false],
    [{ type: 'attack', targetPart: null }, true], [{ type: 'unknown' }, false],
    [null, false], [{ type: 'buildRect', col: 4, row: 1, w: 1, h: 2, buildingType: 'range' }, true],
    [{ type: 'buildRect', col: -1, row: 1, w: 1, h: 2, buildingType: 'range' }, false],
    [{ type: 'buildRect', col: 0, row: 1, w: 1, h: 1, buildingType: 'ram' }, false],
]) assert.equal(acceptsExpeditionCommand(command), expected);
console.log('Protocol predicate alias ABI and fixed command/channel cases pass.');

const flush = () => new Promise(done => setImmediate(done));
function browserFixture({ safari = false, controlled = true } = {}) {
    // Event and OS-prompt doubles; the pinned GameKit PWA implementation itself is real.
    const log = [], jobs = new Map(), button = new EventTarget(), display = new EventTarget(), target = new EventTarget();
    let nextJob = 0;
    target.self = target.top = target;
    display.matches = false;
    const serviceWorker = new EventTarget();
    serviceWorker.register = async (url, opts) => {
        log.push(['register', url, opts.updateViaCache]);
        return { active: {} };
    };
    serviceWorker.controller = controlled ? {} : null;
    for (const [name, value] of Object.entries({
        window: target,
        document: { getElementById: id => id === 'pwa-install' ? button : null },
        navigator: { serviceWorker, onLine: true, standalone: false,
            userAgent: safari ? 'iPhone Safari' : 'Chromium', platform: 'Linux', maxTouchPoints: 0 },
        matchMedia: () => display,
        crossOriginIsolated: true,
        requestIdleCallback: (fn, policy) => {
            log.push(['idle', policy.timeout]); jobs.set(++nextJob, fn); return nextJob;
        },
        cancelIdleCallback: id => { log.push(['cancelIdle', id]); jobs.delete(id); },
    })) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    const policy = {
        tr: (_ko, en) => en,
        notice: (...args) => log.push(['notice', ...args]),
        safeToReload: () => { log.push('safe'); return false; },
        warmExpeditionAssets: async () => { log.push('warm'); },
    };
    return { log, jobs, button, display, target, policy, serviceWorker };
}
function pagehide(target, persisted) {
    target.dispatchEvent(Object.assign(new Event('pagehide'), { persisted }));
}
function prompt(target, log) {
    let resolveChoice;
    const event = new Event('beforeinstallprompt', { cancelable: true });
    event.prompt = async () => { log.push('prompt'); };
    event.userChoice = new Promise(done => { resolveChoice = done; });
    target.dispatchEvent(event);
    return outcome => resolveChoice({ outcome });
}

const a = browserFixture();
assert.equal(setupPwa(a.policy), undefined);
await flush();
assert.equal(a.button.hidden, true);
assert.equal(a.button.disabled, false);
assert.deepEqual(a.log, [['register','./sw.js','none'],'safe',['idle',4000]]);
const dismiss = prompt(a.target, a.log);
assert.equal(a.button.hidden, false);
a.button.dispatchEvent(new Event('click'));
a.button.dispatchEvent(new Event('click'));
assert.equal(a.button.disabled, true);
assert.equal(a.log.filter(x => x === 'prompt').length, 1);
dismiss('dismissed'); await flush();
assert.equal(a.button.hidden, true);
assert.equal(a.button.disabled, false);
const accept = prompt(a.target, a.log);
a.button.dispatchEvent(new Event('click'));
accept('accepted'); await flush();
assert.equal(a.button.hidden, true);
assert.equal(a.button.disabled, false);
pagehide(a.target, true);
assert.equal(a.jobs.size, 1, 'bfcache retains the scheduled work');
for (const [id, job] of a.jobs) { a.jobs.delete(id); job(); }
assert.equal(a.log.at(-1), 'warm');
pagehide(a.target, false);
prompt(a.target, a.log);
assert.equal(a.button.hidden, true);

const b = browserFixture({ safari: true });
PwaInstallLifecycle.mount(b.policy);
await flush();
assert.equal(b.button.hidden, false);
b.button.dispatchEvent(new Event('click'));
assert.deepEqual(b.log.at(-1), ['notice','In Safari, tap Share, then Add to Home Screen.']);
b.display.matches = true; b.display.dispatchEvent(new Event('change'));
assert.equal(b.button.hidden, true);
pagehide(b.target, false);
assert.deepEqual(b.log.at(-1), ['cancelIdle',1]);
assert.equal(b.jobs.size, 0);

const c = browserFixture();
PwaInstallLifecycle.mount(c.policy);
pagehide(c.target, false);
await flush();
assert.deepEqual(c.log, [['register','./sw.js','none']], 'unload during asynchronous isolation check never warms/reloads');

const d = browserFixture();
PwaInstallLifecycle.mount(d.policy);
await flush();
const late = prompt(d.target, d.log);
d.button.dispatchEvent(new Event('click'));
pagehide(d.target, false);
late('accepted'); await flush();
assert.equal(d.log.filter(x => x === 'prompt').length, 1);
assert.equal(d.jobs.size, 0);
assert.equal(d.button.disabled, true, 'disposed pending install no longer writes the detached UI');

console.log('Actual GameKit PWA module with controlled DOM/OS-event doubles: install dismissal/acceptance, standalone, bfcache and cancellation pass.');
