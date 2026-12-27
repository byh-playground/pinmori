import { CampaignNeighborhood } from './board-runtime.js';
import { getCampaignBoard } from './sim.js';

export class GamePerformanceReport {
    static counters = Object.freeze(['drawCalls', 'vertices', 'uploadedBytes', 'textureUploads', 'vectorSubmissions', 'visibleUnits']);
    #metrics; #frameWindow; #context;
    constructor(metrics, frameWindow, context) { this.#metrics = metrics; this.#frameWindow = frameWindow; this.#context = context; }
    static percentile99(values) {
        if (!values.length) return null;
        values.sort((a, b) => a - b);
        return Math.round(values[Math.ceil(values.length * 0.99) - 1] * 10) / 10;
    }
    static boards(state, client, hosted) {
        return hosted ? client?.boardMetrics ?? [] : state?.openWorld?.boards?.flatMap((record, boardId) => record ? [{
            boardId,
            activeUnits: record.units.length,
            sleepingUnits: Object.values(record.ecology.sleeping).reduce((sum, units) => sum + units.length, 0) +
                record.ecology.dormantVillages.reduce((sum, entry) => sum + entry.units.length, 0),
            villages: record.villages.length,
            sleepingVillages: record.ecology.dormantVillages.length,
            projectiles: record.projectiles.length,
            sleepingProjectiles: record.ecology.dormantProjectiles.length,
            activeChunks: boardId === state.openWorld.currentBoardId ? CampaignNeighborhood.simulationChunks(state).size : 0,
        }] : []) ?? [];
    }
    snapshot() {
        const { state, client, renderer, screen, version, sdk, paused, speed, viewport, connection, lastNetwork } = this.#context();
        const timing = this.#metrics.snapshot({ limit: this.#metrics.capacity });
        const completed = timing.frames.filter((frame) => frame.intervalMs > 0);
        const total = (name) => completed.reduce((sum, frame) => sum + (frame.counts[name] ?? 0), 0);
        const ticks = total('ticks');
        const renderedFrames = total('renderedFrames');
        const rate = (count) => timing.windowMs > 0 ? count * 1000 / timing.windowMs : null;
        const simulationMs = completed.reduce((sum, frame) => sum + frame.stagesMs.simulation, 0);
        const hosted = state?.expeditionDisplay;
        const boards = GamePerformanceReport.boards(state, client, hosted);
        const renderingFrames = completed.filter((frame) => frame.counts.renderedFrames > 0);
        const renderStats = Object.fromEntries(GamePerformanceReport.counters.map((name) => {
            const available = Number.isFinite(renderer?.stats?.[name]);
            if (!available || !renderingFrames.length) return [name, null];
            const values = renderingFrames.map((frame) => frame.counts[name] ?? 0);
            return [name, {
                mean: values.reduce((sum, value) => sum + value, 0) / values.length,
                max: Math.max(...values),
            }];
        }));
        timing.frames = [];
        return {
            game: 'Pinmori',
            version: version,
            sdk: sdk,
            screen: screen,
            mode: state?.mode,
            tick: state?.tick,
            entities: state?.units.length,
            campaignBoard: state?.openWorld ? getCampaignBoard(state) : null,
            boards,
            speed: speed,
            paused: paused,
            rates: {
                rafFPS: timing.fps,
                renderedFPS: rate(renderedFrames),
                TPS: rate(ticks),
                ticks,
                renderedFrames,
                simulationMsPerTick: ticks > 0 && !hosted ? simulationMs / ticks : null,
                frameIntervalP99Ms: GamePerformanceReport.percentile99(completed.map((frame) => frame.intervalMs)),
                drawCpuP99Ms: GamePerformanceReport.percentile99(renderingFrames.map((frame) => frame.stagesMs.draw)),
            },
            viewport,
            drawCountersAvailable: Number.isFinite(renderer?.stats?.drawCalls),
            rendering: {
                renderedFrameSamples: renderingFrames.length,
                counters: renderStats,
                latest: renderer?.stats ?? null,
            },
            graphicsRecovery: renderer?.graphicsRecovery() ?? null,
            multiplayerNetwork: connection?.diagnostics() ?? lastNetwork,
            multiplayerSimulationAdapter: connection?.mode ?? null,
            expeditionSimulationAdapter: hosted ? client?.mode ?? null : null,
            presentationBuffer: renderer?.presentation.pacing ?? null,
            headroomFeedback: renderer?.presentation.headroomFeedback ?? null,
            storage: this.#frameWindow.storage,
            timing,
            meaning:
                'FPS/TPS use completed RAF intervals only; for multiplayer TPS counts confirmed ticks visible to this window, see multiplayerNetwork for worker simulation timing. renderedFPS counts successful draw submissions, not GPU completion. sim* stages are inside simulation (not additive with it) and local campaign only. simulation includes gameplay events and demo restart. DOM event callbacks and ResizeObserver work are outside measured stages. No heap-leak verdict.',
        };
    }
}
