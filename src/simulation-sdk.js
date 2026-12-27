// The standalone forecast worker cannot inherit the page's import map. Its
// creator supplies the pinned SDK URL, while the expedition worker bundle
// resolves the identical modules statically.
let modules;
if (
    !import.meta.pinmoriBundledSdk &&
    typeof WorkerGlobalScope !== 'undefined' &&
    self instanceof WorkerGlobalScope
) {
    const anchor = new URL(self.location.href).searchParams.get('sdk');
    if (
        !/^https:\/\/cdn\.jsdelivr\.net\/gh\/byh-playground\/bloom-gamekit@\d+\.\d+\.\d+\/deterministic\.js$/.test(
            anchor,
        )
    ) {
        throw new TypeError('Missing pinned GameKit URL for simulation worker');
    }
    modules = await Promise.all(
        [
            'deterministic',
            'geometry',
            'spatial',
            'contact-solver',
            'pathfield',
        ].map((name) => import(new URL(name + '.js', anchor).href)),
    );
} else {
    modules = await Promise.all([
        import('@gamekit/deterministic'),
        import('@gamekit/geometry'),
        import('@gamekit/spatial'),
        import('@gamekit/contact-solver'),
        import('@gamekit/pathfield'),
    ]);
}
const [random, geometry, spatial, solver, paths] = modules;

export const { SeededPRNG, tickTime, statelessRandom, deterministicMath, DETERMINISTIC_MATH_VERSION, hashBytes } = random;
export const {
    ContactHit,
    MotionResult,
    ObstacleField,
    SurfaceContactGeometry,
    SurfaceMotion,
    earlierContact,
    pointSegmentDistance,
    segmentTouchesRect,
} = geometry;
export const { UniformGrid } = spatial;
export const {
    ContactSolver,
    ContactEvent,
    ACTIVE,
    DYNAMIC,
    PAIRS,
    VERTICAL,
    SEPARATE,
    PASS,
    SOFT,
    SOLID,
} = solver;
export const { PathGrid, PortalGraph, RouteFinder, UNREACHED } = paths;
