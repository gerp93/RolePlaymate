import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCharacterLevel,
  describeCharacterLevel,
  estimateLevelTokens,
  LEVEL_PART_RULES,
  MAIN_MIN_DIALOGUE_TOKENS,
  MAIN_MIN_SCORE,
  SIDE_MIN_SCORE,
} from './characterLevel';

/** Text that estimates to exactly `tokens` tokens. */
const ofTokens = (tokens: number) => 'abcd'.repeat(tokens);

test('token estimate is about four characters a token, blank is zero', () => {
  assert.equal(estimateLevelTokens(''), 0);
  assert.equal(estimateLevelTokens('   '), 0);
  assert.equal(estimateLevelTokens(null), 0);
  assert.equal(estimateLevelTokens('abcde'), 2);
  assert.equal(estimateLevelTokens(ofTokens(100)), 100);
});

test('an empty character is a Sketch with every part at zero and Side as next', () => {
  const result = computeCharacterLevel({});
  assert.equal(result.level, 'sketch');
  assert.equal(result.score, 0);
  assert.deepEqual(
    result.parts.map((p) => [p.key, p.tokens, p.points]),
    [
      ['description', 0, 0],
      ['personality', 0, 0],
      ['dialogue', 0, 0],
      ['scenario', 0, 0],
      ['lore', 0, 0],
    ]
  );
  assert.deepEqual(result.next, { level: 'side', label: 'Side', pointsNeeded: SIDE_MIN_SCORE, missing: [] });
});

test('dialogue is weighted above background, token for token', () => {
  const dialogue = computeCharacterLevel({ dialogue: ofTokens(200) });
  const background = computeCharacterLevel({ personality: ofTokens(200) });
  assert.ok(dialogue.score > background.score);
  assert.ok(LEVEL_PART_RULES.dialogue.weight > LEVEL_PART_RULES.personality.weight);
});

test('each part is capped', () => {
  for (const key of ['description', 'personality', 'dialogue'] as const) {
    const rule = LEVEL_PART_RULES[key];
    const atCap = computeCharacterLevel({ [key]: ofTokens(rule.cap) });
    const wayOver = computeCharacterLevel({ [key]: ofTokens(rule.cap * 10) });
    assert.equal(wayOver.score, atCap.score, key);
    assert.equal(wayOver.parts.find((p) => p.key === key)!.tokens, rule.cap * 10);
  }
  const lore = computeCharacterLevel({ lore: Array.from({ length: 20 }, () => ofTokens(400)) });
  assert.equal(lore.parts.find((p) => p.key === 'lore')!.points, Math.round(LEVEL_PART_RULES.lore.cap * LEVEL_PART_RULES.lore.weight));
});

test('only the best scenario counts, and it is capped', () => {
  const one = computeCharacterLevel({ scenarios: [ofTokens(300)] });
  const many = computeCharacterLevel({ scenarios: [ofTokens(100), ofTokens(300), ofTokens(50)] });
  assert.equal(many.score, one.score);
  const huge = computeCharacterLevel({ scenarios: [ofTokens(5000)] });
  assert.equal(huge.score, Math.round(LEVEL_PART_RULES.scenario.cap * LEVEL_PART_RULES.scenario.weight));
});

test('padding the background alone can never reach Main', () => {
  const result = computeCharacterLevel({ personality: ofTokens(100000) });
  assert.notEqual(result.level, 'main');
  assert.ok(result.score < MAIN_MIN_SCORE);
});

test('everything but dialogue maxed is still not Main: dialogue is required', () => {
  const result = computeCharacterLevel({
    description: ofTokens(1000),
    personality: ofTokens(5000),
    scenarios: [ofTokens(5000)],
    lore: [ofTokens(5000)],
  });
  assert.ok(result.score >= MAIN_MIN_SCORE, 'the score alone would be enough');
  assert.equal(result.level, 'side');
  assert.equal(result.next?.level, 'main');
  assert.equal(result.next?.pointsNeeded, 0);
  assert.equal(result.next?.missing.length, 1);
  assert.match(result.next!.missing[0], /example dialogue/);
});

test('a well rounded character is Main with no next level', () => {
  const result = computeCharacterLevel({
    description: ofTokens(80),
    personality: ofTokens(600),
    dialogue: ofTokens(400),
    scenarios: [ofTokens(300)],
    lore: [ofTokens(100), ofTokens(100)],
  });
  assert.equal(result.level, 'main');
  assert.equal(result.next, null);
  assert.equal(result.label, 'Main');
});

test('Side sits between the two thresholds and says how far Main is', () => {
  const result = computeCharacterLevel({ personality: ofTokens(300), dialogue: ofTokens(MAIN_MIN_DIALOGUE_TOKENS) });
  assert.equal(result.level, 'side');
  assert.equal(result.score, 300 + MAIN_MIN_DIALOGUE_TOKENS * 2);
  assert.equal(result.next?.pointsNeeded, MAIN_MIN_SCORE - result.score);
  assert.deepEqual(result.next?.missing, []);
});

test('the tooltip names the level, the parts and what is next', () => {
  const text = describeCharacterLevel(computeCharacterLevel({ personality: ofTokens(2000) }));
  assert.match(text, /^Side character, score 1200/);
  assert.match(text, /Personality & background: ~2000 tokens \(counts 1200\), 1200 points/);
  assert.match(text, /Main needs 300 more points and 150 tokens of example dialogue/);
});
