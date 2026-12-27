// Harvestability and visibility intentionally differ for an exhausted deposit.
export class SalvageSite {
    static harvestable(node) { return !node.delivered && node.parts > 0; }
    static visible(node) { return !node.delivered && (node.parts > 0 || node.deposit !== undefined); }
    static load(node) { return node.coreLoot ? node.parts : 10; }
}
