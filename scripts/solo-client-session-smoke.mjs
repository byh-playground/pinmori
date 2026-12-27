import assert from 'node:assert/strict';
import { SoloClientSession } from '../src/solo-client-session.js';
const calls = [];
const client = n => ({
    close: () => calls.push([n, 'close']),
    setHidden: hidden => calls.push([n, 'hidden', hidden]),
    setLocalControl: value => calls.push([n, 'control', value]),
});
const a = client('a'), b = client('b'), c = client('c'), s = new SoloClientSession();
s.launch(a); s.control(true, false, 1); assert.equal(s.active, null);
assert.equal(s.promote(a), true); s.control(true, false, 1); s.control(true, false, 1);
s.launch(b); s.setHidden(true); s.fail(b); assert.equal(s.active, a); assert.equal(s.pending, null);
s.launch(c); assert.equal(s.promote(b), false); assert.equal(s.promote(c), true);
s.control(true, false, 1); s.control(true, true, 1);
assert.deepEqual(calls, [['a','control',{playing:true,paused:false,speed:1}], ['a','hidden',true], ['b','hidden',true], ['b','close'], ['a','close'], ['c','control',{playing:true,paused:false,speed:1}], ['c','control',{playing:true,paused:true,speed:1}]]);
console.log('Solo activation, failed replacement, control deduplication, page visibility PASS');
