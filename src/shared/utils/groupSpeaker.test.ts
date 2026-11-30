import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextGroupSpeaker } from './groupSpeaker';

const roster = ['a', 'b', 'c'];

test('an empty roster has no next speaker', () => {
  assert.equal(nextGroupSpeaker([], 'a', null), null);
  assert.equal(nextGroupSpeaker([], null, 'a'), null);
});

test('without a lock the speaker after the last reply is next', () => {
  assert.equal(nextGroupSpeaker(roster, 'a', null), 'b');
  assert.equal(nextGroupSpeaker(roster, 'b', undefined), 'c');
});

test('rotation wraps around the roster', () => {
  assert.equal(nextGroupSpeaker(roster, 'c', null), 'a');
});

test('no reply yet, or a last speaker not on the roster, starts at the first member', () => {
  assert.equal(nextGroupSpeaker(roster, null, null), 'a');
  assert.equal(nextGroupSpeaker(roster, undefined, null), 'a');
  assert.equal(nextGroupSpeaker(roster, 'gone', null), 'a');
});

test('a lock on a roster member wins over rotation', () => {
  assert.equal(nextGroupSpeaker(roster, 'a', 'a'), 'a');
  assert.equal(nextGroupSpeaker(roster, 'b', 'c'), 'c');
  assert.equal(nextGroupSpeaker(roster, null, 'b'), 'b');
});

test('a lock on a member who left the roster is ignored', () => {
  assert.equal(nextGroupSpeaker(roster, 'a', 'gone'), 'b');
});
