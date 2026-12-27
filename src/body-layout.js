// Data only. One layout defines collision shape, pose slots and target bounds.
// Additional linked models register here without introducing new weapon rules.
export class BodyLayout {
    static taper(index) { return 1-Math.max(0,index-3)*.085; }
    static validPart(part) { return Number.isInteger(part) && part>=0 && part<=MAX_LINKS; }
}
export const BODY_LAYOUTS = Object.freeze({
    5: Object.freeze({count:6,scale:1.17,spacing:9,radius:7.5,taper:BodyLayout.taper}),
});
export const MAX_LINKS = Math.max(...Object.values(BODY_LAYOUTS).map(layout=>layout.count));
// Existing protocol/asset import ABI.
export const validPart = BodyLayout.validPart;
