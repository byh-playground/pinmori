// The offline model builder, atlas anchors and runtime animation all use
// these cells. Columns 0 and 9 retain intact debug portraits.
export const walkerParts = {
    2:  { shoe: 14, elevation: 5, cycle: [1,3] },
    6:  { elevation: 1, cycle: [1,2] },
    7:  { shoe: 12, elevation: 2, cycle: [1,3,4,5,6], shared: 17 },
    10: { shoe: 13, elevation: 2, cycle: [1], fists: true },
    13: { shoe: 11, elevation: 2, cycle: [1,3] },
    17: { shoe: 11, elevation: 4, cycle: [1] },
    19: { elevation: 1, cycle: [1] },
};

// Detached attack surfaces use the same centred atlas convention as an
// IK shoe. The unmirrored working end points right, long bars run vertically.
export const strikeParts = Object.freeze({
    1: 6, 6: 3, 9: 6, 10: 3, 11: 6, 15: 6, 17: 3, 19: 3,
});

export class GiantPartAtlas {
    static strikeBodyFrame(id, frame) {
        if (!strikeParts[id] || walkerParts[id]) return frame;
        // Support rigs provide eight phases followed by windup and strike.
        return frame < 8 ? 1 + Math.floor(frame * 5 / 8) : frame === 8 ? 8 : 7;
    }

    static giantPart(id, frame) {
        if (frame === 0 || frame === 9) return null;
        if (id === 5) return 'segment';
        if (id === 19 && frame === 2) return 'tailLink';
        if (id !== 10 && frame === strikeParts[id]) return 'strike';
        const rig = walkerParts[id];
        if (!rig) return null;
        if (frame === 2 && rig.shoe) return 'shoe';
        if (frame === 3 && rig.fists) return 'fist';
        if (!rig.shared && frame >= 4 && frame <= 6) return 'joint';
        return null;
    }
}

export const { strikeBodyFrame, giantPart } = GiantPartAtlas;
