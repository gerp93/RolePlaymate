/**
 * How fully written a character is: Sketch, Side or Main. Pure, so it can be tested and computed
 * anywhere; the main process feeds it the character's current text (`characters:getLevels`).
 *
 * The score is a weighted sum of token estimates, one per part, each capped so no single part can
 * carry a character on its own. Example dialogue weighs the most because it is what a model imitates
 * hardest; a long background is worth less per token and is capped, so padding it cannot make a Main
 * character. Main also needs a minimum of both dialogue and personality/background.
 */

export type CharacterLevelKey = 'sketch' | 'side' | 'main';
export type CharacterLevelPartKey = 'description' | 'personality' | 'dialogue' | 'scenario' | 'lore';

/** About four characters a token -- the same rough count the context budget uses. */
export function estimateLevelTokens(text: string | null | undefined): number {
  const trimmed = (text ?? '').trim();
  return trimmed.length === 0 ? 0 : Math.ceil(trimmed.length / 4);
}

interface PartRule {
  label: string;
  /** Tokens beyond this count for nothing. */
  cap: number;
  /** Points per counted token. */
  weight: number;
}

export const LEVEL_PART_RULES: Record<CharacterLevelPartKey, PartRule> = {
  description: { label: 'Description', cap: 150, weight: 0.5 },
  personality: { label: 'Personality & background', cap: 1200, weight: 1 },
  dialogue: { label: 'Example dialogue', cap: 800, weight: 2 },
  scenario: { label: 'Best scenario', cap: 600, weight: 0.75 },
  lore: { label: 'Personal lore', cap: 800, weight: 0.5 },
};

export const LEVEL_PART_ORDER: CharacterLevelPartKey[] = ['description', 'personality', 'dialogue', 'scenario', 'lore'];

/** Score needed for a Side character. */
export const SIDE_MIN_SCORE = 350;
/** Score needed for a Main character (with the two minimums below). */
export const MAIN_MIN_SCORE = 1500;
/** Main needs at least this much example dialogue, in tokens. */
export const MAIN_MIN_DIALOGUE_TOKENS = 150;
/** Main needs at least this much personality & background, in tokens. */
export const MAIN_MIN_PERSONALITY_TOKENS = 150;

export const LEVEL_LABELS: Record<CharacterLevelKey, string> = {
  sketch: 'Sketch',
  side: 'Side',
  main: 'Main',
};

export interface CharacterLevelInput {
  description?: string | null;
  /** The active personality & background version. */
  personality?: string | null;
  /** The active example dialogue version. */
  dialogue?: string | null;
  /** One text per scenario (its content and greeting together); only the best one counts. */
  scenarios?: string[];
  /** The active text of each entry in the character's own (personal) lorebook; added up. */
  lore?: string[];
}

export interface CharacterLevelPart {
  key: CharacterLevelPartKey;
  label: string;
  tokens: number;
  cap: number;
  weight: number;
  points: number;
}

export interface CharacterLevelNext {
  level: CharacterLevelKey;
  label: string;
  /** Score still needed (0 when only a minimum is missing). */
  pointsNeeded: number;
  /** Plain-language minimums not met yet, e.g. "150 tokens of example dialogue (has 40)". */
  missing: string[];
}

export interface CharacterLevel {
  level: CharacterLevelKey;
  label: string;
  score: number;
  parts: CharacterLevelPart[];
  /** What the next level needs; null at Main. */
  next: CharacterLevelNext | null;
}

function part(key: CharacterLevelPartKey, tokens: number): CharacterLevelPart {
  const rule = LEVEL_PART_RULES[key];
  const counted = Math.min(Math.max(0, tokens), rule.cap);
  return { key, label: rule.label, tokens, cap: rule.cap, weight: rule.weight, points: Math.round(counted * rule.weight) };
}

export function computeCharacterLevel(input: CharacterLevelInput): CharacterLevel {
  const scenarioTokens = Math.max(0, ...(input.scenarios ?? []).map(estimateLevelTokens));
  const loreTokens = (input.lore ?? []).reduce((sum, text) => sum + estimateLevelTokens(text), 0);
  const tokens: Record<CharacterLevelPartKey, number> = {
    description: estimateLevelTokens(input.description),
    personality: estimateLevelTokens(input.personality),
    dialogue: estimateLevelTokens(input.dialogue),
    scenario: scenarioTokens,
    lore: loreTokens,
  };
  const parts = LEVEL_PART_ORDER.map((key) => part(key, tokens[key]));
  const score = parts.reduce((sum, p) => sum + p.points, 0);

  const mainMissing: string[] = [];
  if (tokens.dialogue < MAIN_MIN_DIALOGUE_TOKENS) {
    mainMissing.push(`${MAIN_MIN_DIALOGUE_TOKENS} tokens of example dialogue (has ${tokens.dialogue})`);
  }
  if (tokens.personality < MAIN_MIN_PERSONALITY_TOKENS) {
    mainMissing.push(`${MAIN_MIN_PERSONALITY_TOKENS} tokens of personality & background (has ${tokens.personality})`);
  }

  let level: CharacterLevelKey;
  if (score >= MAIN_MIN_SCORE && mainMissing.length === 0) level = 'main';
  else if (score >= SIDE_MIN_SCORE) level = 'side';
  else level = 'sketch';

  let next: CharacterLevelNext | null = null;
  if (level === 'sketch') {
    next = { level: 'side', label: LEVEL_LABELS.side, pointsNeeded: SIDE_MIN_SCORE - score, missing: [] };
  } else if (level === 'side') {
    next = {
      level: 'main',
      label: LEVEL_LABELS.main,
      pointsNeeded: Math.max(0, MAIN_MIN_SCORE - score),
      missing: mainMissing,
    };
  }

  return { level, label: LEVEL_LABELS[level], score, parts, next };
}

/** A short tooltip: the level, the score and what each part gives. */
export function describeCharacterLevel(result: CharacterLevel): string {
  const lines = [`${result.label} character, score ${result.score}`];
  for (const p of result.parts) {
    const capped = p.tokens > p.cap ? ` (counts ${p.cap})` : '';
    lines.push(`${p.label}: ~${p.tokens} tokens${capped}, ${p.points} points`);
  }
  if (result.next) {
    const needs: string[] = [];
    if (result.next.pointsNeeded > 0) needs.push(`${result.next.pointsNeeded} more points`);
    needs.push(...result.next.missing);
    lines.push(`${result.next.label} needs ${needs.join(' and ')}`);
  }
  return lines.join('\n');
}
