// Install the handler before the SDK finishes its asynchronous imports.
const engine = import('./battle-forecast.js');

self.onmessage = async ({ data: { id, scenario } }) => {
    try {
        const { ForecastBattle } = await engine;
        self.postMessage({ id, result: new ForecastBattle(scenario).run() });
    } catch (error) {
        self.postMessage({ id, error: String(error) });
    }
};
