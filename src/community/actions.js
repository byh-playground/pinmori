// The single source for the actions this game offers the hall. The catalog
// in community/hd.json repeats this list behind the SDK showcase panel;
// scripts/check-community-actions.mjs fails the build when they drift.
export const actions = [
    { id: 'new', surface: 'game' },
    { id: 'continue', surface: 'game' },
    { id: 'expedition', surface: 'game', party: true },
];
