import assert from 'node:assert/strict';
import { RelayAdmissions } from '../server/relay-admissions.mjs';
import { RelayDiagnostics } from '../server/multiplayer-diagnostics.mjs';
const peers = new Map();
let time = 200;
const now = () => time;
const a = new RelayAdmissions(now, 50, 2);
const b = new RelayAdmissions(now, 50, 2);
const first = a.reserve(false, peers);
assert.equal(a.count(peers), 1);
assert.equal(b.count(peers), 0);
assert.equal(b.take(first.ticket), false);
time = first.expiresAt;
assert.equal(a.count(peers), 0);
assert.equal(a.take(first.ticket), false);
const party = b.reserveParty(2, false, peers);
assert.equal(b.privateSize, 2);
assert.equal(b.reserve(false, peers), null);
assert.equal(b.take(party.tickets[1]), true);
assert.equal(b.take(party.tickets[1]), false);
b.clear();
assert.equal(b.count(peers), 0);
assert.equal(b.privateSize, 2);
const logs = [];
const diag = new RelayDiagnostics(now, (r) => logs.push(r));
const other = new RelayDiagnostics(now, () => {
    throw Error('diagnostic observer failure');
});
diag.packet('one', 16);
other.packet('two', 2);
diag.flush(2, [], null, true);
other.flush(3, [], null, true);
assert.deepEqual(
    logs.map((r) => r.peers.map((p) => [p.peerId, p.bytes])),
    [[['one', 16]]],
);
console.log('Isolated public and private admission, expiry, diagnostics and lifetime PASS.');
