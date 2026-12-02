import { resolve as pathResolve } from 'node:path';
import { pathToFileURL } from 'node:url';
export async function resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@gamekit/')) {
        return { url: pathToFileURL(pathResolve('_verify/gamekit', specifier.slice(9) + '.js')).href, shortCircuit: true };
    }
    if (specifier.startsWith('@game/')) {
        const root = context.parentURL?.includes('/_verify/baseline/') ? '_verify/baseline/src' : 'src';
        return { url: pathToFileURL(pathResolve(root, specifier.slice(6) + '.js')).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
}
