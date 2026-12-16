// Install the handler before the SDK finishes its asynchronous imports.
const engine = import('./battle-forecast.js');

self.onmessage = async ({ data: { id, scenario } }) => {
    try {
        const { runBattle } = await engine;
        self.postMessage({ id, result: runBattle(scenario) });
    } catch (error) {
        self.postMessage({ id, error: String(error) });
    }
};
