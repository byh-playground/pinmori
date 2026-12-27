// Data only. One layout defines collision shape, pose slots and target bounds.
// Additional linked models register here without introducing new weapon rules.
export const BODY_LAYOUTS = Object.freeze({
    5: Object.freeze({count:6,scale:1.17,spacing:9,radius:7.5,taper:i=>1-Math.max(0,i-3)*.085}),
});
export const MAX_LINKS = Math.max(...Object.values(BODY_LAYOUTS).map(layout=>layout.count));
export const validPart = n => Number.isInteger(n) && n>=0 && n<=MAX_LINKS;
