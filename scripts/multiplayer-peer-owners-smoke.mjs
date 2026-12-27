import assert from 'node:assert/strict';
import './lib/game-imports.mjs';
const { MultiplayerPeerProfiles: Profiles, MultiplayerPacketBus: Bus } = await import('../src/multiplayer-peers.js');
const mine = { nickname: 'one', displayId: 'K2M9' };
const other = { nickname: 'two', displayId: 'B2D9' };
const a = new Profiles(mine),
    b = new Profiles(other);
a.update([
    { id: 'two', profile: other },
    { id: 'bad', profile: null },
]);
assert.equal(a.label('one', 'one').nickname, 'one');
assert.equal(a.label('two', 'one').nickname, 'two');
assert.equal(b.label('two', 'two').nickname, 'two');
assert.equal(b.label('one', 'two'), undefined);
a.update(null);
assert.equal(a.label('two', 'one').nickname, 'two');
a.leave('two');
assert.equal(a.label('two', 'one'), undefined);
assert.equal(b.label('two', 'two').nickname, 'two');
const received = [],
    sent = [];
const left = new Bus(function (bytes) {
    assert.equal(this, undefined);
    sent.push(bytes);
    return true;
});
const right = new Bus(() => false);
const bytes = Uint8Array.of(0, 1, 7, 255);
const off = left.subscribe((frame) => received.push(frame));
right.subscribe(() => received.push('right'));
assert.equal(left.send(bytes), true);
assert.equal(sent[0], bytes);
left.deliver(bytes);
off();
left.deliver(bytes);
left.clear();
right.deliver(bytes);
assert.deepEqual(received, [bytes, 'right']);
console.log('Independent peer labels, leave, subscribe, clear and exact packet identity PASS');
