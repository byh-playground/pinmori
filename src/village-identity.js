// Local IC identity never consumes an entity ID or gameplay randomness.
// Each board occupies a distinct block of 32 slots in a permutation of 256 names.
const prefixes = [
    ['달빛', 'Moon'], ['새벽', 'Dawn'], ['노을', 'Dusk'], ['별빛', 'Star'],
    ['은빛', 'Silver'], ['잿빛', 'Ash'], ['푸른', 'Blue'], ['붉은', 'Red'],
    ['구름', 'Cloud'], ['안개', 'Mist'], ['바람', 'Wind'], ['서리', 'Frost'],
    ['여울', 'Brook'], ['새봄', 'Spring'], ['솔빛', 'Pine'], ['금빛', 'Gold'],
];
const suffixes = [
    ['숲', 'wood'], ['골', 'vale'], ['섬', 'isle'], ['샘', 'well'],
    ['들', 'field'], ['봉', 'peak'], ['못', 'mere'], ['터', 'stead'],
    ['성', 'fort'], ['산', 'hill'], ['강', 'river'], ['항', 'port'],
    ['재', 'ridge'], ['나루', 'ferry'], ['고개', 'pass'], ['마루', 'crest'],
];
const marks = ['◆', '▲', '●', '■', '✦', '✚', '⬟', '★'];
const colors = ['#ff9292', '#ffd069', '#bcabff', '#89c7ff', '#ff9fd7', '#ffad73', '#d7dc83', '#b2c0ed'];

export class VillageIdentity {
    static create(seed, board, slot, generation) {
        const code = (Math.imul(board * 32 + slot, 101) + (seed ^ (seed >>> 8))) & 255;
        return { code, generation, wins: 0, rivalry: 0, stage: 0 };
    }

    static nameOf({ code, generation }, lang = 'ko') {
        const language = lang === 'en' ? 1 : 0;
        const name = prefixes[code >> 4][language] + suffixes[code & 15][language];
        return generation ? name + ' ' + (generation + 1) : name;
    }

    static isChampion(identity) { return identity?.wins >= 2; }

    static insignia(identity) {
        const { code, generation, wins, stage } = identity;
        // Codes are a permutation modulo 32 within one board. Keep those five
        // bits unchanged even when adjacent slots have different generations.
        const key = code ^ ((generation & 1) << 5);
        const shape = key & 7;
        const color = colors[(key >> 3) & 7];
        const tier = VillageIdentity.isChampion(identity) ? 3 : wins ? 2 : stage ? 1 : 0;
        return { color, mark: marks[shape], shape, tier };
    }

    static isValid(identity) {
        return !!identity && ['code', 'generation', 'wins', 'rivalry', 'stage'].every(key =>
            Number.isSafeInteger(identity[key]) && identity[key] >= 0) &&
            identity.code < 256 && identity.stage <= 17;
    }
}
