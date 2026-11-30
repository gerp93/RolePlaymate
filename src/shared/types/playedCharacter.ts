import { CharacterTtsVoice } from './tts';

/** The character the user plays in a conversation. There is no separate "persona" kind any more
 * (see characterMerge.ts): any character can be played by the user, and the prompt still calls
 * that role the persona. This is the read-only view the chat needs of it -- the character's name,
 * description and the active text of its two fields. */
export interface PlayedCharacter {
  id: string;
  name: string;
  description: string | null;
  /** The active Personality & background version -- what used to be the persona's background. */
  background: string | null;
  /** The active Example dialogue version. Only "Suggest reply" uses it (as a voice guide). */
  exampleDialogue: string | null;
  /** Optional Chatterbox voice for this character's spoken lines, when the user plays it too. */
  ttsVoice: CharacterTtsVoice | null;
  isHidden: boolean;
  isQuick: boolean;
}
