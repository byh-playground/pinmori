// The offline model builder, atlas anchors and runtime animation all use
// these cells. Columns 0 and 9 retain intact debug portraits.
export const walkerParts = {
    2:  { shoe: 14, elevation: 5, cycle: [1,3] },
    6:  { elevation: 1, cycle: [1,2,3] },
    7:  { shoe: 12, elevation: 2, cycle: [1,3,4,5,6], shared: 17 },
    10: { shoe: 13, elevation: 2, cycle: [1], fists: true },
    13: { shoe: 11, elevation: 2, cycle: [1,3] },
    17: { shoe: 11, elevation: 4, cycle: [1,3] },
    19: { elevation: 1, cycle: [1,2,3] },
};

export function giantPart(id, frame) {
    if (frame === 0 || frame === 9) return null;
    if (id === 5) return 'segment';
    const rig = walkerParts[id];
    if (!rig) return null;
    if (frame === 2 && rig.shoe) return 'shoe';
    if (frame === 3 && rig.fists) return 'fist';
    if (!rig.shared && frame >= 4 && frame <= 6) return 'joint';
    return null;
}
