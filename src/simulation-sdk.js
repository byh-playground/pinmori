// A module worker does not inherit the page's import map. Its creator resolves
// the verified GameKit pin once, using the same map as the main thread.
const worker = typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope;
const anchor = worker && new URL(self.location.href).searchParams.get('sdk');
if (worker && !/^https:\/\/cdn\.jsdelivr\.net\/gh\/byh-playground\/bloom-gamekit@[a-f0-9]{40}\/deterministic\.js$/.test(anchor))
    throw new TypeError('Missing pinned GameKit URL for simulation worker');

function load(name) {
    return import(worker ? new URL(name + '.js', anchor).href : '@gamekit/' + name);
}

const [random, geometry, spatial, solver, paths] = await Promise.all([
    load('deterministic'), load('geometry'), load('spatial'), load('contact-solver'), load('pathfield'),
]);

export const { SeededPRNG, tickTime, statelessRandom } = random;
export const {
    ContactHit, MotionResult, ObstacleField, SurfaceContactGeometry, SurfaceMotion,
    earlierContact, pointSegmentDistance, segmentTouchesRect,
} = geometry;
export const { UniformGrid } = spatial;
export const {
    ContactSolver, ContactEvent, ACTIVE, DYNAMIC, PAIRS, VERTICAL, SEPARATE, SOFT, SOLID,
} = solver;
export const { PathGrid, PortalGraph, RouteFinder, UNREACHED } = paths;
