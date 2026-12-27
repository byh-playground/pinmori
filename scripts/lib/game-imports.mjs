import { registerHooks } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '../..');
registerHooks({
    resolve(spec, context, next) {
        if (!spec.startsWith('@game/') && !spec.startsWith('@gamekit/')) return next(spec, context);
        const folder = spec.startsWith('@game/') ? 'src' : (process.env.PINMORI_GAMEKIT_DIR || '.qa-gamekit');
        const file = spec.slice(spec.indexOf('/') + 1) + '.js';
        return { url: pathToFileURL(resolve(root, folder, file)).href, shortCircuit: true };
    },
});
