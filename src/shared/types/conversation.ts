/** Whether a chat's large margin portrait auto-cycles through the gallery (every 10s) or is
 * pinned to one specific image for the whole conversation. Independent per side (the AI's
 * character vs. the one the user plays) -- see Conversation's four image fields below. Only affects the margin portraits;
 * a message bubble's small avatar always shows the gallery's cover image regardless of mode. */
export type ImageMode = 'carousel' | 'static';

/** A chat session against one character. `characterId` is typed nullable for historical
 * reasons -- a conversation whose character was deleted before deletion started cascading (see
 * characterService.deleteCharacter) may still carry a leftover NULL from the old ON DELETE SET
 * NULL behavior. Going forward, deleting a character deletes its conversations outright rather
 * than orphaning them. */
export interface Conversation {
  id: string;
  title: string;
  /** The Ollama model tag this conversation was started against, recorded so reopening an
   * old conversation can warn when the currently loaded model differs. */
  model: string;
  characterId: string | null;
  /** Set instead of `characterId` for a group conversation -- never both. The roster is read
   * live from the group, and each assistant message records its own speaker. */
  groupId: string | null;
  /** The character the user plays in this conversation (the "persona" in the prompt), or null
   * for none. Any library character can be played; it is never the AI's own character. */
  userCharacterId: string | null;
  /** Which of this character's (or group's) Scenarios (if any) this conversation is set in -- see
   * shared/types/scenario.ts. Null means no scenario selected; behaves exactly as if the
   * character had none. Fixed at conversation start; not swappable mid-conversation. */
  scenarioId: string | null;
  /** Display-only, cosmetic -- never touches the model's context. Which specific image
   * `characterImageId`/`userImageId`/`scenarioImageId` point to only matters when the
   * corresponding mode is 'static'; null means "use the cover image" (e.g. the pinned image
   * was since deleted). `characterImageId` and `scenarioImageId` are mutually exclusive -- at
   * most one is ever set, since they both pin the same character-side portrait slot; see
   * conversationService.setConversationScenario. */
  characterImageMode: ImageMode;
  characterImageId: string | null;
  scenarioImageId: string | null;
  /** The played character's portrait (stored in the old `persona_image_mode` column). */
  userImageMode: ImageMode;
  userImageId: string | null;
  /** When true, chat retention rules never delete this conversation. */
  keepForever: boolean;
  /** Where the story is now and what is happening -- a sentence or two the model is reminded of on
   * every turn until it changes. Null when unset. See ChatSessionManager.sceneNoteFor. */
  sceneNote: string | null;
  /** What each speaker is feeling right now, keyed by character id, until the user changes it. Only speakers
   * with a mood appear. See shared/utils/mood.ts and ChatSessionManager.moodFor. */
  moods: Record<string, string>;
  /** Group chats: the member locked to reply every turn, or null for round-robin. Ignored if they left the roster. */
  lockedSpeakerId: string | null;
  /** Seconds the user spent actively in this chat (paused while idle or the window is hidden). */
  activeSeconds: number;
  createdAt: string;
  updatedAt: string;
}

/** Exactly one of `characterId` / `groupId`. */
export interface CreateConversationInput {
  characterId?: string;
  groupId?: string;
  model: string;
  userCharacterId?: string;
  scenarioId?: string;
  /** Defaults to a truncated form of the first user message when omitted. */
  title?: string;
}

/** Sidebar list row -- everything in {@link Conversation} plus display fields computed from
 * messages and the linked scenario. */
export interface ConversationListItem extends Conversation {
  messageCount: number;
  /** User turns only. A greeting-only draft has 0; a continue-only thread may also have 0 but
   * messageCount > 1, which is what keeps it in the sidebar. */
  userMessageCount: number;
  lastMessageAt: string | null;
  scenarioName: string | null;
  /** The group's name for a group conversation, so the sidebar can label it without a lookup. */
  groupName: string | null;
}
