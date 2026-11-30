import type { DatabaseSync } from './sqlite';
import { v4 as uuidv4 } from 'uuid';
import { Conversation, ConversationListItem, CreateConversationInput, ImageMode } from '../../shared/types/conversation';
import { Message, MessageRole, MessageVariant } from '../../shared/types/message';
import { ChatDebugInfo, ChatDebugHistoryEntry } from '../../shared/types/chat';
import { RetentionCandidate } from '../../shared/retention';
import {
  ConversationMemory,
  CreateMemoryInput,
  MemorySource,
} from '../../shared/types/conversationMemory';
import {
  UserPersona,
  CreateUserPersonaInput,
  UpdateUserPersonaInput,
} from '../../shared/types/userPersona';
import { parseTtsVoice } from '../../shared/types/tts';
import { parseMoods, serializeMoods, withMood } from '../../shared/utils/mood';
import { transaction } from './schema';
import { SecurityService } from './securityService';
import { PersonaFieldVersionService } from './personaFieldVersionService';
import { deleteTtsAudioFile } from '../ttsAudio';

/** The page reports active time every ~15s; anything far above that is not a real flush. */
const MAX_ACTIVE_SECONDS_PER_CALL = 120;

const CONVERSATION_COLUMNS = `
  id,
  title,
  model,
  character_id as characterId,
  group_id as groupId,
  user_persona_id as userPersonaId,
  scenario_id as scenarioId,
  character_image_mode as characterImageMode,
  character_image_id as characterImageId,
  scenario_image_id as scenarioImageId,
  persona_image_mode as personaImageMode,
  persona_image_id as personaImageId,
  keep_forever as keepForever,
  scene_note as sceneNote,
  moods,
  locked_speaker_id as lockedSpeakerId,
  active_seconds as activeSeconds,
  created_at as createdAt,
  updated_at as updatedAt
`;

const CONVERSATION_COLUMNS_FROM_C = `
  c.id,
  c.title,
  c.model,
  c.character_id as characterId,
  c.group_id as groupId,
  c.user_persona_id as userPersonaId,
  c.scenario_id as scenarioId,
  c.character_image_mode as characterImageMode,
  c.character_image_id as characterImageId,
  c.scenario_image_id as scenarioImageId,
  c.persona_image_mode as personaImageMode,
  c.persona_image_id as personaImageId,
  c.keep_forever as keepForever,
  c.scene_note as sceneNote,
  c.moods as moods,
  c.locked_speaker_id as lockedSpeakerId,
  c.active_seconds as activeSeconds,
  c.created_at as createdAt,
  c.updated_at as updatedAt
`;

const MESSAGE_COLUMNS = `
  id,
  conversation_id as conversationId,
  role,
  content,
  selected_variant_id as selectedVariantId,
  model,
  generation_ms as generationMs,
  tts_audio_path as ttsAudioPath,
  directions,
  speaker_character_id as speakerCharacterId,
  speaker_name as speakerName,
  seq,
  created_at as createdAt
`;

const VARIANT_COLUMNS = `
  id,
  message_id as messageId,
  content,
  model,
  generation_ms as generationMs,
  tts_audio_path as ttsAudioPath,
  starred,
  created_at as createdAt
`;

const MEMORY_COLUMNS = `
  id,
  conversation_id as conversationId,
  content,
  source,
  message_id as messageId,
  created_at as createdAt
`;

// background comes from the active persona_background_versions row, not the (now legacy-only)
// user_personas.background column -- see PersonaFieldVersionService. Every query selecting
// these columns must join persona_background_versions the same way (see PERSONA_FROM below).
const PERSONA_COLUMNS = `
  up.id as id,
  up.name as name,
  up.description as description,
  pbv.content as background,
  up.avatar as avatar,
  up.tts_voice_mode as ttsVoiceMode,
  up.tts_voice_id as ttsVoiceId,
  up.message_count as messageCount,
  up.is_hidden as isHidden,
  up.created_at as createdAt
`;

const PERSONA_FROM = `
  user_personas up
  LEFT JOIN persona_background_versions pbv ON pbv.persona_id = up.id AND pbv.is_active = 1
`;

function rowToConversationListItem(row: Record<string, unknown>): ConversationListItem {
  const conversation = rowToConversation(row);
  return {
    ...conversation,
    messageCount: Number(row.messageCount ?? 0),
    userMessageCount: Number(row.userMessageCount ?? 0),
    lastMessageAt: (row.lastMessageAt as string | null) ?? null,
    scenarioName: (row.scenarioName as string | null | undefined) ?? null,
    groupName: (row.groupName as string | null | undefined) ?? null,
  };
}

function rowToConversation(row: Record<string, unknown>): Conversation {
  return {
    id: row.id as string,
    title: row.title as string,
    model: row.model as string,
    characterId: (row.characterId as string | null) ?? null,
    groupId: (row.groupId as string | null) ?? null,
    userPersonaId: (row.userPersonaId as string | null) ?? null,
    scenarioId: (row.scenarioId as string | null) ?? null,
    characterImageMode: row.characterImageMode as ImageMode,
    characterImageId: (row.characterImageId as string | null) ?? null,
    scenarioImageId: (row.scenarioImageId as string | null) ?? null,
    personaImageMode: row.personaImageMode as ImageMode,
    personaImageId: (row.personaImageId as string | null) ?? null,
    keepForever: !!row.keepForever,
    sceneNote: (row.sceneNote as string | null) ?? null,
    moods: parseMoods(row.moods as string | null),
    lockedSpeakerId: (row.lockedSpeakerId as string | null) ?? null,
    activeSeconds: Number(row.activeSeconds ?? 0),
    createdAt: row.createdAt as string,
    updatedAt: row.updatedAt as string,
  };
}

function rowToMessage(row: Record<string, unknown>): Message {
  return {
    id: row.id as string,
    conversationId: row.conversationId as string,
    role: row.role as MessageRole,
    content: row.content as string,
    selectedVariantId: (row.selectedVariantId as string | null) ?? null,
    model: (row.model as string | null) ?? null,
    generationMs: (row.generationMs as number | null) ?? null,
    ttsAudioPath: (row.ttsAudioPath as string | null) ?? null,
    directions: (row.directions as string | null) ?? null,
    speakerCharacterId: (row.speakerCharacterId as string | null) ?? null,
    speakerName: (row.speakerName as string | null) ?? null,
    seq: row.seq as number,
    createdAt: row.createdAt as string,
  };
}

function rowToVariant(row: Record<string, unknown>): MessageVariant {
  return {
    id: row.id as string,
    messageId: row.messageId as string,
    content: row.content as string,
    model: (row.model as string | null) ?? null,
    generationMs: (row.generationMs as number | null) ?? null,
    ttsAudioPath: (row.ttsAudioPath as string | null) ?? null,
    starred: !!row.starred,
    createdAt: row.createdAt as string,
  };
}

function rowToMemory(row: Record<string, unknown>): ConversationMemory {
  return {
    id: row.id as string,
    conversationId: row.conversationId as string,
    content: row.content as string,
    source: row.source as MemorySource,
    messageId: (row.messageId as string | null) ?? null,
    createdAt: row.createdAt as string,
  };
}


/** Stored but no longer surfaced anywhere -- the renderer displays character/persona names
 * instead (see Chat.tsx). Kept as a fixed value rather than removing the column/NOT NULL
 * constraint, since nothing reads it now. */
export const DEFAULT_CONVERSATION_TITLE = 'New conversation';

/** A conversation that only has the seeded opening greeting -- not yet started by the user.
 * Continue-only threads (many assistant turns, zero user rows) are committed, not drafts. */
const GREETING_ONLY_DRAFT_WHERE = `
  (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) = 1
  AND NOT EXISTS (
    SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND m.role = 'user'
  )
`;

export class ConversationService {
  constructor(
    private db: DatabaseSync,
    private security: SecurityService,
    private personaFieldVersions: PersonaFieldVersionService
  ) {}

  private rowToPersona(row: Record<string, unknown>): UserPersona {
    const description = row.description as string | null;
    const background = row.background as string | null;
    const ttsVoiceMode = (row.ttsVoiceMode ?? row.tts_voice_mode) as string | null | undefined;
    const ttsVoiceId = (row.ttsVoiceId ?? row.tts_voice_id) as string | null | undefined;
    return {
      id: row.id as string,
      name: row.name as string,
      description,
      background,
      ttsVoice: parseTtsVoice(ttsVoiceMode ?? null, ttsVoiceId ?? null),
      avatar: (row.avatar as string | null) ?? null,
      messageCount: Number(row.messageCount ?? 0),
      isHidden: !!row.isHidden,
      createdAt: row.createdAt as string,
    };
  }

  // --- Conversations -------------------------------------------------------------------

  listConversations(limit = 100): ConversationListItem[] {
    return this.db
      .prepare(
        `SELECT
           ${CONVERSATION_COLUMNS_FROM_C},
           s.name AS scenarioName,
           s.is_hidden AS scenarioIsHidden,
           g.name AS groupName,
           (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS messageCount,
           (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id AND m.role = 'user') AS userMessageCount,
           (SELECT MAX(m.created_at) FROM messages m WHERE m.conversation_id = c.id) AS lastMessageAt
         FROM conversations c
         LEFT JOIN scenarios s ON s.id = c.scenario_id
         LEFT JOIN character_groups g ON g.id = c.group_id
         WHERE NOT (${GREETING_ONLY_DRAFT_WHERE})
         ORDER BY COALESCE(lastMessageAt, c.updated_at) DESC
         LIMIT ?`
      )
      .all(limit)
      .map((row) => rowToConversationListItem(row));
  }

  isDraftConversation(conversationId: string): boolean {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS total,
                SUM(CASE WHEN role = 'user' THEN 1 ELSE 0 END) AS userCount
         FROM messages WHERE conversation_id = ?`
      )
      .get(conversationId) as { total: number; userCount: number | null };
    return row.total === 1 && (row.userCount ?? 0) === 0;
  }

  /** Drops a conversation that only has the seeded opening greeting. */
  deleteDraftConversation(id: string): boolean {
    if (!this.isDraftConversation(id)) return false;
    this.deleteConversation(id);
    return true;
  }

  /** Drops every greeting-only draft. Pass `exceptConversationId` to keep the one the user
   * is currently viewing. */
  purgeDraftConversations(exceptConversationId?: string | null): string[] {
    const rows = (
      exceptConversationId
        ? this.db.prepare(
            `SELECT c.id FROM conversations c
             WHERE ${GREETING_ONLY_DRAFT_WHERE}
             AND c.id != ?`
          ).all(exceptConversationId)
        : this.db.prepare(`SELECT c.id FROM conversations c WHERE ${GREETING_ONLY_DRAFT_WHERE}`).all()
    ) as { id: string }[];

    for (const row of rows) {
      this.deleteConversation(row.id);
    }
    return rows.map((row) => row.id);
  }

  getConversation(id: string): Conversation | null {
    const row = this.db
      .prepare(`SELECT ${CONVERSATION_COLUMNS} FROM conversations WHERE id = ?`)
      .get(id);
    return row ? rowToConversation(row) : null;
  }

  /**
   * Creates a conversation and, when `greeting` is non-empty, seeds it as the first
   * assistant message.
   *
   * The greeting is a real message row rather than a rendering special case: it belongs in
   * the model's context, in exports, and in the transcript the user can regenerate past.
   * The caller resolves it (PromptBuilder returns the character's active, macro-substituted
   * greeting) so this service stays purely about storage.
   */
  createConversation(
    input: CreateConversationInput & {
      greeting?: string;
      /** Who speaks the greeting -- a group's first roster member. Unused for a one-character
       * conversation, whose greeting is simply that character's. */
      greetingSpeakerId?: string;
    }
  ): Conversation {
    if (Boolean(input.characterId) === Boolean(input.groupId)) {
      throw new Error('A conversation needs exactly one of a character or a group');
    }
    const id = uuidv4();
    const now = new Date().toISOString();
    const scenarioId = input.scenarioId ?? null;
    const defaultImage = this.resolveDefaultImageForScenario(scenarioId);

    return transaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO conversations
             (id, title, model, character_id, group_id, user_persona_id, scenario_id,
              character_image_mode, character_image_id, scenario_image_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          input.title?.trim() || DEFAULT_CONVERSATION_TITLE,
          input.model,
          input.characterId ?? null,
          input.groupId ?? null,
          input.userPersonaId ?? null,
          scenarioId,
          defaultImage.mode,
          defaultImage.characterImageId,
          defaultImage.scenarioImageId,
          now,
          now
        );

      if (input.greeting?.trim()) {
        this.appendMessage({
          conversationId: id,
          role: 'assistant',
          content: input.greeting,
          speakerCharacterId: input.greetingSpeakerId ?? null,
        });
      }

      return this.getConversation(id)!;
    });
  }

  /** Which specific portrait shows in the transcript is purely cosmetic -- unlike character/
   * persona selection (locked once a conversation has messages, see Chat.tsx's
   * selectionLocked), this can be changed at any point in a conversation's life since it never
   * touches the model's context. Any field omitted here is left as-is. */
  setImageMode(
    id: string,
    input: {
      characterImageMode?: ImageMode;
      characterImageId?: string | null;
      scenarioImageId?: string | null;
      personaImageMode?: ImageMode;
      personaImageId?: string | null;
    }
  ): Conversation {
    const existing = this.getConversation(id);
    if (!existing) {
      throw new Error(`Conversation with id ${id} not found`);
    }
    this.db
      .prepare(
        `UPDATE conversations
         SET character_image_mode = ?, character_image_id = ?, scenario_image_id = ?,
             persona_image_mode = ?, persona_image_id = ?
         WHERE id = ?`
      )
      .run(
        input.characterImageMode ?? existing.characterImageMode,
        input.characterImageId !== undefined ? input.characterImageId : existing.characterImageId,
        input.scenarioImageId !== undefined ? input.scenarioImageId : existing.scenarioImageId,
        input.personaImageMode ?? existing.personaImageMode,
        input.personaImageId !== undefined ? input.personaImageId : existing.personaImageId,
        id
      );
    return this.getConversation(id)!;
  }

  /** `characterImageId`/`scenarioImageId` pin the same character-side portrait slot, so picking
   * a new scenario resolves a fresh default for both rather than leaving a stale character-side
   * pick sitting alongside the new scenario's own images. Used by createConversation and
   * setConversationScenario, which is why it returns full column values rather than the
   * "omitted = keep existing" partial shape setImageMode takes. */
  private resolveDefaultImageForScenario(scenarioId: string | null): {
    mode: ImageMode;
    characterImageId: string | null;
    scenarioImageId: string | null;
  } {
    if (scenarioId) {
      const cover = this.db
        .prepare(`SELECT id FROM scenario_images WHERE scenario_id = ? ORDER BY position LIMIT 1`)
        .get(scenarioId) as { id: string } | undefined;
      if (cover) {
        return { mode: 'static', characterImageId: null, scenarioImageId: cover.id };
      }
    }
    return { mode: 'carousel', characterImageId: null, scenarioImageId: null };
  }

  /** Same settings (character/persona/scenario/model + image picks) as `sourceId`, but no
   * messages/variants/memories -- same as any brand-new conversation, just pre-filled from an
   * existing one instead of the picker's defaults. `greeting` is resolved by the caller exactly
   * like conversations:create does (PromptBuilder owns that), keeping this service purely about
   * storage. */
  duplicateConversation(sourceId: string, greeting?: string, greetingSpeakerId?: string): Conversation {
    const source = this.getConversation(sourceId);
    if (!source) throw new Error(`Conversation ${sourceId} not found`);
    if (!source.characterId && !source.groupId) {
      throw new Error('Cannot duplicate a conversation with no character or group');
    }

    const created = this.createConversation({
      characterId: source.characterId ?? undefined,
      groupId: source.groupId ?? undefined,
      model: source.model,
      userPersonaId: source.userPersonaId ?? undefined,
      scenarioId: source.scenarioId ?? undefined,
      greeting,
      greetingSpeakerId,
    });

    return this.setImageMode(created.id, {
      characterImageMode: source.characterImageMode,
      characterImageId: source.characterImageId,
      scenarioImageId: source.scenarioImageId,
      personaImageMode: source.personaImageMode,
      personaImageId: source.personaImageId,
    });
  }

  /** Same settings as duplicateConversation, plus a full copy of the transcript (messages +
   * every redo variant, not just the selected ones) and every extracted/pinned memory, so the
   * branch continues exactly where the source conversation currently stands. With
   * `upToMessageId` the copy stops at that message (inclusive): nothing after it comes along,
   * and neither do memories extracted from the lines that were left behind (pinned memories
   * have no message and always come). Each copied
   * message/variant gets a fresh id and its own `tts_audio_path` cleared -- if both
   * conversations pointed at the same WAV file, deleting a message in either one would unlink
   * a file the other still references (see deleteTtsFilesForMessage/Conversation). */
  branchConversation(sourceId: string, upToMessageId?: string): Conversation {
    const source = this.getConversation(sourceId);
    if (!source) throw new Error(`Conversation ${sourceId} not found`);

    let messages = this.getMessages(sourceId);
    if (upToMessageId) {
      const cut = messages.findIndex((m) => m.id === upToMessageId);
      if (cut < 0) throw new Error(`Message ${upToMessageId} is not in conversation ${sourceId}`);
      messages = messages.slice(0, cut + 1);
    }

    return transaction(this.db, () => {
      const newId = uuidv4();
      const now = new Date().toISOString();
      this.db
        .prepare(
          `INSERT INTO conversations
             (id, title, model, character_id, group_id, user_persona_id, scenario_id,
              character_image_mode, character_image_id, scenario_image_id,
              persona_image_mode, persona_image_id, keep_forever, scene_note, moods, locked_speaker_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          newId,
          DEFAULT_CONVERSATION_TITLE,
          source.model,
          source.characterId,
          source.groupId,
          source.userPersonaId,
          source.scenarioId,
          source.characterImageMode,
          source.characterImageId,
          source.scenarioImageId,
          source.personaImageMode,
          source.personaImageId,
          0,
          // The scene note is where the story is *now*, which is only right for a branch that
          // keeps the whole transcript; one cut earlier starts without it rather than with a
          // description of events it no longer contains.
          upToMessageId ? '' : source.sceneNote,
          // Moods follow the same rule as the scene note: they describe where the story is now.
          upToMessageId ? null : serializeMoods(source.moods),
          // A locked speaker is part of where the story is now too: only a whole-chat branch keeps it.
          upToMessageId ? null : source.lockedSpeakerId,
          now,
          now
        );

      const messageIdMap = new Map<string, string>();

      for (const message of messages) {
        const newMessageId = uuidv4();
        messageIdMap.set(message.id, newMessageId);
        this.db
          .prepare(
            `INSERT INTO messages
               (id, conversation_id, role, content, directions, speaker_character_id, speaker_name, seq, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            newMessageId,
            newId,
            message.role,
            message.content,
            message.directions,
            message.speakerCharacterId,
            message.speakerName,
            message.seq,
            message.createdAt
          );

        const variantRows = this.db
          .prepare(
            `SELECT id, content, model, generation_ms as generationMs, debug, starred, created_at as createdAt
             FROM message_variants WHERE message_id = ? ORDER BY created_at`
          )
          .all(message.id) as unknown as {
          id: string;
          content: string;
          model: string | null;
          generationMs: number | null;
          debug: string | null;
          starred: number;
          createdAt: string;
        }[];

        let newSelectedVariantId: string | null = null;
        for (const variant of variantRows) {
          const newVariantId = uuidv4();
          this.db
            .prepare(
              `INSERT INTO message_variants
                 (id, message_id, content, model, generation_ms, debug, starred, tts_audio_path, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)`
            )
            .run(
              newVariantId,
              newMessageId,
              variant.content,
              variant.model,
              variant.generationMs,
              variant.debug,
              variant.starred,
              variant.createdAt
            );
          if (variant.id === message.selectedVariantId) {
            newSelectedVariantId = newVariantId;
          }
        }

        if (newSelectedVariantId) {
          this.db
            .prepare(`UPDATE messages SET selected_variant_id = ?, model = ?, generation_ms = ? WHERE id = ?`)
            .run(newSelectedVariantId, message.model, message.generationMs, newMessageId);
        }
      }

      const memories = this.db
        .prepare(
          `SELECT id, content, source, embedding, embedding_model as embeddingModel,
                  message_id as messageId, created_at as createdAt
           FROM conversation_memories WHERE conversation_id = ?`
        )
        .all(sourceId) as unknown as {
        id: string;
        content: string;
        source: MemorySource;
        embedding: Uint8Array | null;
        embeddingModel: string | null;
        messageId: string | null;
        createdAt: string;
      }[];

      for (const memory of memories) {
        // Extracted from a line the branch did not keep: the branch must not remember it.
        if (memory.messageId && !messageIdMap.has(memory.messageId)) continue;
        this.db
          .prepare(
            `INSERT INTO conversation_memories
               (id, conversation_id, content, source, embedding, embedding_model, message_id, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            uuidv4(),
            newId,
            memory.content,
            memory.source,
            memory.embedding,
            memory.embeddingModel,
            memory.messageId ? messageIdMap.get(memory.messageId) ?? null : null,
            memory.createdAt
          );
      }

      return this.getConversation(newId)!;
    });
  }

  renameConversation(id: string, title: string): Conversation {
    const existing = this.getConversation(id);
    if (!existing) {
      throw new Error(`Conversation with id ${id} not found`);
    }
    this.db
      .prepare(`UPDATE conversations SET title = ?, updated_at = ? WHERE id = ?`)
      .run(title, new Date().toISOString(), id);
    return this.getConversation(id)!;
  }

  /** The model can change freely mid-conversation -- each turn already carries its own model
   * to generate.chat, this just keeps the conversation record (and the sidebar) showing
   * whichever one was used most recently rather than freezing on the one it started with. */
  updateConversationModel(id: string, model: string): void {
    this.db.prepare(`UPDATE conversations SET model = ? WHERE id = ?`).run(model, id);
  }

  /** Lets the user-side persona change mid-conversation (one person stepping away, another
   * taking their place) without disturbing history -- past messages and memories already hold
   * literal text, not a {{user}} placeholder, so nothing about them changes; only the next
   * turn's freshly-built system prompt picks up the new persona. Resets the persona image
   * selection since a static pick belonged to whoever was previously selected here. */
  setConversationPersona(id: string, userPersonaId: string | null): Conversation {
    const existing = this.getConversation(id);
    if (!existing) {
      throw new Error(`Conversation with id ${id} not found`);
    }
    this.db
      .prepare(
        `UPDATE conversations SET user_persona_id = ?, persona_image_mode = 'carousel', persona_image_id = NULL WHERE id = ?`
      )
      .run(userPersonaId, id);
    return this.getConversation(id)!;
  }

  /** Same idea as setConversationPersona, for the character-side scenario. Unlike persona's
   * reset-to-carousel, this seeds the character-side image pick from the new scenario's own
   * cover image when it has one (see resolveDefaultImageForScenario) -- a scenario's image is
   * meant to become the default shown once that scenario is selected, not just clear whatever
   * was picked before. */
  setConversationScenario(id: string, scenarioId: string | null): Conversation {
    const existing = this.getConversation(id);
    if (!existing) {
      throw new Error(`Conversation with id ${id} not found`);
    }
    const defaultImage = this.resolveDefaultImageForScenario(scenarioId);
    this.db
      .prepare(
        `UPDATE conversations
         SET scenario_id = ?, character_image_mode = ?, character_image_id = ?, scenario_image_id = ?
         WHERE id = ?`
      )
      .run(scenarioId, defaultImage.mode, defaultImage.characterImageId, defaultImage.scenarioImageId, id);
    return this.getConversation(id)!;
  }

  /** Sets or clears (empty or whitespace) the chat's scene note. Not activity, so `updated_at` is left alone. */
  setSceneNote(id: string, note: string | null): Conversation {
    if (!this.getConversation(id)) throw new Error(`Conversation with id ${id} not found`);
    const trimmed = note?.trim() || null;
    this.db.prepare(`UPDATE conversations SET scene_note = ? WHERE id = ?`).run(trimmed, id);
    return this.getConversation(id)!;
  }

  /** Sets or clears (empty or whitespace) one speaker's mood in the chat. Other speakers' moods are untouched.
   * Not activity, so `updated_at` is left alone. */
  setMood(id: string, speakerId: string, mood: string | null): Conversation {
    const conversation = this.getConversation(id);
    if (!conversation) throw new Error(`Conversation with id ${id} not found`);
    const next = serializeMoods(withMood(conversation.moods, speakerId, mood));
    this.db.prepare(`UPDATE conversations SET moods = ? WHERE id = ?`).run(next, id);
    return this.getConversation(id)!;
  }

  /** Locks which group member answers every turn, or clears the lock (null). Not activity, so `updated_at` is left alone. */
  setLockedSpeaker(id: string, characterId: string | null): Conversation {
    if (!this.getConversation(id)) throw new Error(`Conversation with id ${id} not found`);
    this.db.prepare(`UPDATE conversations SET locked_speaker_id = ? WHERE id = ?`).run(characterId || null, id);
    return this.getConversation(id)!;
  }

  /** Adds seconds of active time to the chat and returns the new total. Not activity as far as
   * `updated_at` goes (it would re-sort the sidebar every few seconds). Each call is capped, so one
   * bad value cannot inflate the total; a missing conversation (deleted while the page flushes) is
   * ignored. */
  addActiveSeconds(id: string, seconds: number): number {
    const add = Math.min(Math.max(0, Math.floor(Number(seconds) || 0)), MAX_ACTIVE_SECONDS_PER_CALL);
    this.db.prepare(`UPDATE conversations SET active_seconds = active_seconds + ? WHERE id = ?`).run(add, id);
    const row = this.db.prepare(`SELECT active_seconds as activeSeconds FROM conversations WHERE id = ?`).get(id) as
      | { activeSeconds: number }
      | undefined;
    return Number(row?.activeSeconds ?? 0);
  }

  /** Retention never deletes a kept conversation, regardless of matching rules. Does not bump
   * `updated_at` — keeping a thread is not activity. */
  setKeepForever(id: string, keepForever: boolean): Conversation {
    const existing = this.getConversation(id);
    if (!existing) {
      throw new Error(`Conversation with id ${id} not found`);
    }
    this.db.prepare(`UPDATE conversations SET keep_forever = ? WHERE id = ?`).run(keepForever ? 1 : 0, id);
    return this.getConversation(id)!;
  }

  /**
   * Committed conversations that retention is allowed to consider. Skips greeting-only drafts
   * (those have their own purge) and anything already marked keep-forever.
   */
  listRetentionCandidates(): RetentionCandidate[] {
    return (
      this.db
        .prepare(
          `SELECT
             c.id,
             c.created_at as createdAt,
             c.character_id as characterId,
             c.user_persona_id as userPersonaId,
             c.scenario_id as scenarioId,
             (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id) AS messageCount,
             (SELECT MIN(m.created_at) FROM messages m WHERE m.conversation_id = c.id) AS firstMessageAt,
             (SELECT MAX(m.created_at) FROM messages m WHERE m.conversation_id = c.id) AS lastMessageAt
           FROM conversations c
           WHERE c.keep_forever = 0
           AND NOT (${GREETING_ONLY_DRAFT_WHERE})`
        )
        .all() as {
        id: string;
        createdAt: string;
        characterId: string | null;
        userPersonaId: string | null;
        scenarioId: string | null;
        messageCount: number;
        firstMessageAt: string | null;
        lastMessageAt: string | null;
      }[]
    ).map((row) => ({
      id: row.id,
      createdAt: row.createdAt,
      characterId: row.characterId ?? null,
      userPersonaId: row.userPersonaId ?? null,
      scenarioId: row.scenarioId ?? null,
      lorebookIds: [],
      messageCount: Number(row.messageCount ?? 0),
      firstMessageAt: row.firstMessageAt ?? null,
      lastMessageAt: row.lastMessageAt ?? null,
    }));
  }

  /** Cascades to messages and memories via the schema's foreign keys. Spoken WAV files are
   * unlinked first -- CASCADE only drops the rows, not the files beside the database. */
  deleteConversation(id: string): void {
    this.deleteTtsFilesForConversation(id);
    // One transaction: without it every cascaded row is its own committed write (and WAL sync).
    transaction(this.db, () => {
      this.db.prepare(`DELETE FROM conversations WHERE id = ?`).run(id);
    });
  }

  /**
   * Same outcome as {@link deleteConversation}, but in small committed steps so a caller can let the app
   * breathe between them (retention, with a progress bar). Each step removes up to `chunk` messages -- their
   * variants and extracted memories cascade with them -- and yields how many went; the conversation row
   * goes last. Stopping part-way leaves a shorter conversation, never a broken one.
   */
  *deleteConversationSteps(id: string, chunk = 100): Generator<number, void, void> {
    this.deleteTtsFilesForConversation(id);
    const removeSome = this.db.prepare(
      `DELETE FROM messages WHERE id IN (SELECT id FROM messages WHERE conversation_id = ? LIMIT ?)`
    );
    for (;;) {
      const removed = Number(removeSome.run(id, chunk).changes);
      if (removed === 0) break;
      yield removed;
    }
    this.db.prepare(`DELETE FROM conversations WHERE id = ?`).run(id);
  }

  private deleteTtsFilesForConversation(conversationId: string): void {
    const messagePaths = this.db
      .prepare(`SELECT tts_audio_path as path FROM messages WHERE conversation_id = ? AND tts_audio_path IS NOT NULL`)
      .all(conversationId) as unknown as { path: string }[];
    const variantPaths = this.db
      .prepare(
        `SELECT v.tts_audio_path as path FROM message_variants v
         JOIN messages m ON m.id = v.message_id
         WHERE m.conversation_id = ? AND v.tts_audio_path IS NOT NULL`
      )
      .all(conversationId) as unknown as { path: string }[];
    for (const row of [...messagePaths, ...variantPaths]) {
      deleteTtsAudioFile(row.path);
    }
  }

  // --- Messages ------------------------------------------------------------------------

  /** Flat and ordered by `seq`. Deliberately not folded into (user, assistant) pairs the way
   * the source did -- that dropped system rows, consecutive user rows, and any trailing
   * unanswered user message. */
  getMessages(conversationId: string): Message[] {
    return this.db
      .prepare(`SELECT ${MESSAGE_COLUMNS} FROM messages WHERE conversation_id = ? ORDER BY seq`)
      .all(conversationId)
      .map(rowToMessage);
  }

  getLastMessage(conversationId: string): Message | null {
    const row = this.db
      .prepare(
        `SELECT ${MESSAGE_COLUMNS} FROM messages WHERE conversation_id = ? ORDER BY seq DESC LIMIT 1`
      )
      .get(conversationId);
    return row ? rowToMessage(row) : null;
  }

  /**
   * Deletes one message, LIFO only: it must be the conversation's current last message.
   * Anything earlier can only go by deleting everything after it first, one at a time -- the
   * transcript is a stack, not a list you can pick holes in.
   *
   * Variants (message_variants) and any memories extracted from this turn
   * (conversation_memories.message_id) cascade with it via the schema's foreign keys, so a
   * deleted response can't keep influencing the conversation through a memory it produced.
   */
  deleteMessage(conversationId: string, messageId: string): void {
    const last = this.getLastMessage(conversationId);
    if (!last || last.id !== messageId) {
      throw new Error('Only the most recent message can be deleted');
    }
    const first = this.db
      .prepare(`SELECT id, role FROM messages WHERE conversation_id = ? ORDER BY seq ASC LIMIT 1`)
      .get(conversationId) as { id: string; role: MessageRole } | undefined;
    if (first?.id === messageId && first.role === 'assistant') {
      throw new Error('The opening greeting cannot be deleted');
    }
    this.deleteTtsFilesForMessage(messageId);
    this.db.prepare(`DELETE FROM messages WHERE id = ?`).run(messageId);
  }

  private deleteTtsFilesForMessage(messageId: string): void {
    const message = this.getMessage(messageId);
    deleteTtsAudioFile(message?.ttsAudioPath);
    const variants = this.getVariants(messageId);
    for (const variant of variants) {
      deleteTtsAudioFile(variant.ttsAudioPath);
    }
  }

  /** Updates a message's stored text in place -- unlike appendMessage, doesn't touch `seq` or
   * role, and unlike the assistant-side edit flow (message_variants), keeps no history of
   * prior text: this is for correcting the user's own words, not swapping between AI
   * generations. Callers decide which messages are safe to touch this way -- see
   * ChatSessionManager.editPriorUserMessage, currently the only caller. `directions` is
   * left untouched when omitted (same "omitted = keep existing" convention as setImageMode) --
   * only passed explicitly (including `null`, to clear it) does it get overwritten. */
  updateMessageContent(id: string, content: string, directions?: string | null): Message {
    const current = this.getMessage(id);
    if (current?.ttsAudioPath) deleteTtsAudioFile(current.ttsAudioPath);
    const nextDirections = directions !== undefined ? directions : (current?.directions ?? null);
    this.db
      .prepare(`UPDATE messages SET content = ?, tts_audio_path = NULL, directions = ? WHERE id = ?`)
      .run(content, nextDirections, id);
    const message = this.getMessage(id);
    if (!message) throw new Error(`Message with id ${id} not found`);
    return message;
  }

  /** Allocates `seq` and bumps the conversation's `updated_at` in one transaction, so two
   * concurrent appends can't claim the same slot (the unique index would reject the second). */
  appendMessage(input: {
    conversationId: string;
    role: MessageRole;
    content: string;
    directions?: string | null;
    /** Who spoke this line, for an assistant message in a group conversation. Its name is
     * snapshotted onto the row so the label survives the character being renamed or deleted. */
    speakerCharacterId?: string | null;
  }): Message {
    const id = uuidv4();
    const now = new Date().toISOString();

    return transaction(this.db, () => {
      const speakerCharacterId = input.speakerCharacterId ?? null;
      const speakerName = speakerCharacterId
        ? ((this.db.prepare(`SELECT name FROM characters WHERE id = ?`).get(speakerCharacterId)?.name as
            | string
            | undefined) ?? null)
        : null;

      const { nextSeq } = this.db
        .prepare(
          `SELECT COALESCE(MAX(seq), 0) + 1 AS nextSeq FROM messages WHERE conversation_id = ?`
        )
        .get(input.conversationId) as unknown as { nextSeq: number };

      this.db
        .prepare(
          `INSERT INTO messages
             (id, conversation_id, role, content, directions, speaker_character_id, speaker_name, seq, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          id,
          input.conversationId,
          input.role,
          input.content,
          input.directions ?? null,
          speakerName ? speakerCharacterId : null,
          speakerName,
          nextSeq,
          now
        );

      this.db
        .prepare(`UPDATE conversations SET updated_at = ? WHERE id = ?`)
        .run(now, input.conversationId);

      // Durable per-character/persona counters (characters.message_count,
      // user_personas.message_count) -- bumped here, the one place every real message (user
      // or assistant, from a fresh send or a continue) gets inserted, so redo/edit paths that
      // only touch message_variants never double-count. Never decremented, so deleting this
      // message or its conversation later doesn't erase the tally.
      const owner = this.db
        .prepare(`SELECT character_id as characterId, user_persona_id as userPersonaId FROM conversations WHERE id = ?`)
        .get(input.conversationId) as unknown as { characterId: string | null; userPersonaId: string | null };
      // A line with a recorded speaker credits that speaker -- a group conversation has no owning
      // character, and a guest in a one-character conversation isn't its owner. Otherwise it
      // credits the owner, and nobody for a group's user lines (only the persona's counter moves).
      const countedCharacterId = speakerCharacterId ?? owner.characterId;
      if (countedCharacterId) {
        this.db
          .prepare(`UPDATE characters SET message_count = message_count + 1 WHERE id = ?`)
          .run(countedCharacterId);
      }
      if (owner.userPersonaId) {
        this.db
          .prepare(`UPDATE user_personas SET message_count = message_count + 1 WHERE id = ?`)
          .run(owner.userPersonaId);
      }

      return this.db
        .prepare(`SELECT ${MESSAGE_COLUMNS} FROM messages WHERE id = ?`)
        .get(id) as unknown as Message;
    });
  }

  getMessage(id: string): Message | null {
    const row = this.db.prepare(`SELECT ${MESSAGE_COLUMNS} FROM messages WHERE id = ?`).get(id);
    return row ? rowToMessage(row) : null;
  }

  /** Appends an assistant message and immediately gives it its first variant, selected. Every
   * assistant message has at least one variant this way -- there's no special case downstream
   * for "a message with no variants yet" vs. "a message that's been redone". */
  appendAssistantMessage(
    conversationId: string,
    content: string,
    model: string,
    debug: ChatDebugInfo,
    generationMs?: number,
    speakerCharacterId?: string | null
  ): { message: Message; variant: MessageVariant } {
    return transaction(this.db, () => {
      const message = this.appendMessage({ conversationId, role: 'assistant', content, speakerCharacterId });
      const variant = this.addVariant(message.id, content, model, debug, generationMs);
      const selected = this.selectVariant(message.id, variant.id);
      return { message: selected, variant };
    });
  }

  // --- Redo / swipe variants -------------------------------------------------------------

  getVariants(messageId: string): MessageVariant[] {
    return this.db
      .prepare(`SELECT ${VARIANT_COLUMNS} FROM message_variants WHERE message_id = ? ORDER BY created_at`)
      .all(messageId)
      .map(rowToVariant);
  }

  /**
   * The logged prompt and prompt pieces for one message -- whatever the currently selected
   * variant's turn actually sent and got back. Read on demand rather than joined into every
   * message list: it's a full ChatDebugInfo (system prompt, retrieval, lore, ...), too heavy
   * to carry along for every row when just listing a transcript.
   */
  getVariantDebug(messageId: string): ChatDebugInfo | null {
    const row = this.db
      .prepare(
        `SELECT v.debug FROM messages m
         JOIN message_variants v ON v.id = m.selected_variant_id
         WHERE m.id = ?`
      )
      .get(messageId) as unknown as { debug: string | null } | undefined;
    if (!row?.debug) return null;
    return JSON.parse(row.debug) as ChatDebugInfo;
  }

  /**
   * Every assistant turn's logged prompt for this conversation, oldest first -- backs the
   * Prompt Debugging pane's history list (and its "copy entire history" export), as opposed
   * to getVariantDebug's single message. Reads the *selected* variant's debug only: a redone
   * turn's earlier, unselected attempts aren't part of "what actually happened" in this
   * conversation's history.
   */
  getDebugHistory(conversationId: string): ChatDebugHistoryEntry[] {
    const rows = this.db
      .prepare(
        `SELECT m.id as messageId, m.created_at as createdAt, v.debug as debug
         FROM messages m
         JOIN message_variants v ON v.id = m.selected_variant_id
         WHERE m.conversation_id = ? AND m.role = 'assistant' AND v.debug IS NOT NULL
         ORDER BY m.seq`
      )
      .all(conversationId) as unknown as { messageId: string; createdAt: string; debug: string }[];
    return rows.map((row) => ({
      messageId: row.messageId,
      createdAt: row.createdAt,
      debug: JSON.parse(row.debug) as ChatDebugInfo,
    }));
  }

  /** Records a new redo candidate without changing which one is currently shown -- the caller
   * (chatSession.regenerate) selects it separately once generation succeeds, so a failed or
   * cancelled redo never disturbs what's on screen. */
  addVariant(
    messageId: string,
    content: string,
    model?: string,
    debug?: ChatDebugInfo,
    generationMs?: number
  ): MessageVariant {
    const id = uuidv4();
    this.db
      .prepare(
        `INSERT INTO message_variants (id, message_id, content, model, generation_ms, debug, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        messageId,
        content,
        model ?? null,
        generationMs ?? null,
        debug ? JSON.stringify(debug) : null,
        new Date().toISOString()
      );
    const now = new Date().toISOString();
    // Durable copy, independent of this variant's row -- see generation_stats' schema comment.
    // Deleting the message (or the whole conversation) later must not erase this timing entry.
    if (model && generationMs != null) {
      this.db
        .prepare(`INSERT INTO generation_stats (id, model, generation_ms, created_at) VALUES (?, ?, ?, ?)`)
        .run(uuidv4(), model, generationMs, now);
    }
    const row = this.db.prepare(`SELECT ${VARIANT_COLUMNS} FROM message_variants WHERE id = ?`).get(id);
    return rowToVariant(row!);
  }

  /**
   * Average generation time per model, and how many replies that average is built from --
   * backs the Model Tuning page's "Avg response time" and "Replies" columns. Reads from
   * generation_stats rather than message_variants, since a deleted message (or an emptied
   * conversation) must not shrink this history -- see that table's schema comment.
   */
  getAverageGenerationMsByModel(): { model: string; avgMs: number; count: number }[] {
    const rows = this.db
      .prepare(`SELECT model, AVG(generation_ms) as avgMs, COUNT(*) as count FROM generation_stats GROUP BY model`)
      .all() as unknown as { model: string; avgMs: number; count: number }[];
    return rows.map((row) => ({ model: row.model, avgMs: Math.round(row.avgMs), count: row.count }));
  }

  /** Attaches a saved spoken WAV to a user message, or to one assistant variant (and the
   * message row when that variant is the one currently shown). Replaces any previous file. */
  setTtsAudio(messageId: string, variantId: string | null, filePath: string): Message {
    const message = this.getMessage(messageId);
    if (!message) throw new Error(`Message ${messageId} not found`);

    const targetVariantId = variantId ?? message.selectedVariantId;
    if (message.role === 'assistant' && targetVariantId) {
      const row = this.db
        .prepare(`SELECT ${VARIANT_COLUMNS} FROM message_variants WHERE id = ? AND message_id = ?`)
        .get(targetVariantId, messageId);
      if (!row) throw new Error(`Variant ${targetVariantId} not found on message ${messageId}`);
      const variant = rowToVariant(row);
      if (variant.ttsAudioPath !== filePath) deleteTtsAudioFile(variant.ttsAudioPath);
      this.db.prepare(`UPDATE message_variants SET tts_audio_path = ? WHERE id = ?`).run(filePath, targetVariantId);
      if (message.selectedVariantId === targetVariantId) {
        this.db.prepare(`UPDATE messages SET tts_audio_path = ? WHERE id = ?`).run(filePath, messageId);
      }
    } else {
      if (message.ttsAudioPath !== filePath) deleteTtsAudioFile(message.ttsAudioPath);
      this.db.prepare(`UPDATE messages SET tts_audio_path = ? WHERE id = ?`).run(filePath, messageId);
    }

    return this.getMessage(messageId)!;
  }

  /** Unlink spoken files for every conversation owned by this character. Character delete
   * uses a raw SQL cascade rather than deleteConversation, so this has to be called first. */
  deleteTtsFilesForCharacter(characterId: string): void {
    const rows = this.db
      .prepare(`SELECT id FROM conversations WHERE character_id = ?`)
      .all(characterId) as unknown as { id: string }[];
    for (const row of rows) {
      this.deleteTtsFilesForConversation(row.id);
    }
  }

  /** Same as deleteTtsFilesForCharacter, for a group's conversations -- group delete also
   * removes them with raw SQL, so the spoken files have to be unlinked first. */
  deleteTtsFilesForGroup(groupId: string): void {
    const rows = this.db
      .prepare(`SELECT id FROM conversations WHERE group_id = ?`)
      .all(groupId) as unknown as { id: string }[];
    for (const row of rows) {
      this.deleteTtsFilesForConversation(row.id);
    }
  }

  /** Makes a variant the one shown -- updates the message's own `content` and `model` to
   * match, so every existing reader (the transcript, the model context once this turn is
   * finalized) sees it without needing to know variants exist. */
  selectVariant(messageId: string, variantId: string): Message {
    return transaction(this.db, () => {
      const row = this.db
        .prepare(`SELECT ${VARIANT_COLUMNS} FROM message_variants WHERE id = ? AND message_id = ?`)
        .get(variantId, messageId);
      if (!row) throw new Error(`Variant ${variantId} not found on message ${messageId}`);
      const variant = rowToVariant(row);

      this.db
        .prepare(
          `UPDATE messages SET content = ?, model = ?, generation_ms = ?, selected_variant_id = ?, tts_audio_path = ? WHERE id = ?`
        )
        .run(variant.content, variant.model, variant.generationMs, variantId, variant.ttsAudioPath, messageId);

      return this.getMessage(messageId)!;
    });
  }

  /** Bookmarks (or un-bookmarks) a redo candidate, independent of which variant is currently
   * selected -- starring doesn't select and doesn't touch generation state, it's purely a flag
   * so a good variant stays reachable via a quick-jump chip after browsing past it. */
  setVariantStarred(variantId: string, starred: boolean): MessageVariant {
    this.db.prepare(`UPDATE message_variants SET starred = ? WHERE id = ?`).run(starred ? 1 : 0, variantId);
    const row = this.db.prepare(`SELECT ${VARIANT_COLUMNS} FROM message_variants WHERE id = ?`).get(variantId);
    if (!row) throw new Error(`Variant ${variantId} not found`);
    return rowToVariant(row);
  }

  // --- Memories ------------------------------------------------------------------------

  listMemories(conversationId: string): ConversationMemory[] {
    return this.db
      .prepare(
        `SELECT ${MEMORY_COLUMNS} FROM conversation_memories WHERE conversation_id = ? ORDER BY created_at`
      )
      .all(conversationId)
      .map(rowToMemory);
  }

  countMemories(conversationId: string): number {
    const row = this.db
      .prepare(`SELECT count(*) AS n FROM conversation_memories WHERE conversation_id = ?`)
      .get(conversationId) as unknown as { n: number };
    return row.n;
  }

  addMemory(input: CreateMemoryInput): ConversationMemory {
    const id = uuidv4();
    this.db
      .prepare(
        `INSERT INTO conversation_memories (id, conversation_id, content, source, message_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.conversationId,
        input.content,
        input.source,
        input.messageId ?? null,
        new Date().toISOString()
      );
    return this.db
      .prepare(`SELECT ${MEMORY_COLUMNS} FROM conversation_memories WHERE id = ?`)
      .get(id) as unknown as ConversationMemory;
  }

  /** Editing the text invalidates the cached embedding -- it described the old text. */
  updateMemory(id: string, content: string): ConversationMemory {
    this.db
      .prepare(
        `UPDATE conversation_memories SET content = ?, embedding = NULL, embedding_model = NULL WHERE id = ?`
      )
      .run(content, id);
    const row = this.db
      .prepare(`SELECT ${MEMORY_COLUMNS} FROM conversation_memories WHERE id = ?`)
      .get(id);
    if (!row) throw new Error(`Memory with id ${id} not found`);
    return rowToMemory(row);
  }

  /** Toggles pinned status. Pinning an extracted memory (source 'auto' -> 'manual') makes it
   * always injected, same as one added by hand; unpinning returns it to similarity-gated. */
  setMemorySource(id: string, source: MemorySource): ConversationMemory {
    this.db.prepare(`UPDATE conversation_memories SET source = ? WHERE id = ?`).run(source, id);
    const row = this.db
      .prepare(`SELECT ${MEMORY_COLUMNS} FROM conversation_memories WHERE id = ?`)
      .get(id);
    if (!row) throw new Error(`Memory with id ${id} not found`);
    return rowToMemory(row);
  }

  deleteMemory(id: string): void {
    this.db.prepare(`DELETE FROM conversation_memories WHERE id = ?`).run(id);
  }

  // --- Embedding cache -----------------------------------------------------------------

  /**
   * Memories plus whatever embedding is cached for each.
   *
   * The vector is stored as raw float32 bytes rather than JSON: a 768-dimension embedding is
   * 3 KB packed and roughly 15 KB as text, and every one of them is read on every turn.
   * `embedding_model` rides alongside because a vector from a different model lives in a
   * different space -- comparing across them yields confident nonsense, so the retriever
   * recomputes those instead of trusting them.
   */
  listMemoriesWithEmbeddings(
    conversationId: string
  ): { memory: ConversationMemory; embedding: Uint8Array | null; embeddingModel: string | null }[] {
    return this.db
      .prepare(
        `SELECT ${MEMORY_COLUMNS}, embedding, embedding_model as embeddingModel
           FROM conversation_memories WHERE conversation_id = ? ORDER BY created_at`
      )
      .all(conversationId)
      .map((row) => ({
        memory: rowToMemory(row),
        embedding: (row.embedding as Uint8Array | null) ?? null,
        embeddingModel: (row.embeddingModel as string | null) ?? null,
      }));
  }

  /** Write-back after a retrieval pass computed vectors for previously uncached memories. */
  setMemoryEmbeddings(
    entries: { memoryId: string; embedding: Uint8Array; embeddingModel: string }[]
  ): void {
    if (entries.length === 0) return;
    transaction(this.db, () => {
      const stmt = this.db.prepare(
        `UPDATE conversation_memories SET embedding = ?, embedding_model = ? WHERE id = ?`
      );
      for (const entry of entries) {
        stmt.run(entry.embedding, entry.embeddingModel, entry.memoryId);
      }
    });
  }

  deleteAllMemories(conversationId: string): void {
    this.db.prepare(`DELETE FROM conversation_memories WHERE conversation_id = ?`).run(conversationId);
  }

  // --- Personas ------------------------------------------------------------------------

  listPersonas(): UserPersona[] {
    return this.db
      .prepare(`SELECT ${PERSONA_COLUMNS} FROM ${PERSONA_FROM} ORDER BY up.name`)
      .all()
      .map((r) => this.rowToPersona(r));
  }

  getPersona(id: string): UserPersona | null {
    const row = this.db.prepare(`SELECT ${PERSONA_COLUMNS} FROM ${PERSONA_FROM} WHERE up.id = ?`).get(id);
    return row ? this.rowToPersona(row) : null;
  }

  /** `background` is not written to the `user_personas` column (unused going forward, see
   * PERSONA_COLUMNS) -- it seeds the persona's first background version instead, same
   * transaction, matching how a character's fields get their own version 1 at creation. */
  createPersona(input: CreateUserPersonaInput): UserPersona {
    const id = uuidv4();
    return transaction(this.db, () => {
      this.db
        .prepare(
          `INSERT INTO user_personas (id, name, description, avatar, created_at)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(id, input.name, input.description ?? null, input.avatar ?? null, new Date().toISOString());
      this.personaFieldVersions.createVersion(id, input.background ?? '');
      return this.getPersona(id)!;
    });
  }

  /** Clones a persona's name (suffixed), description and background. Gallery images are the
   * caller's responsibility (see characters:clone in main.ts for why -- file writes aren't
   * transactional, so copying image files happens outside any DB transaction, in a loop over
   * personaImageService after this returns). */
  clonePersona(id: string): UserPersona {
    const source = this.getPersona(id);
    if (!source) throw new Error(`UserPersona with id ${id} not found`);

    const cloned = this.createPersona({
      name: `${source.name} (Copy)`,
      description: source.description ?? undefined,
      background: source.background ?? undefined,
    });
    if (source.ttsVoice) {
      return this.updatePersona(cloned.id, { ttsVoice: source.ttsVoice });
    }
    return cloned;
  }

  /** `background` can no longer be set here -- only through personaFieldVersions:* (create a
   * new version, same as a character field). */
  updatePersona(id: string, input: UpdateUserPersonaInput): UserPersona {
    const existing = this.getPersona(id);
    if (!existing) {
      throw new Error(`UserPersona with id ${id} not found`);
    }
    const name = input.name ?? existing.name;
    const description = input.description ?? existing.description;
    const ttsVoice =
      Object.prototype.hasOwnProperty.call(input, 'ttsVoice') ? (input.ttsVoice ?? null) : existing.ttsVoice;
    this.db
      .prepare(
        `UPDATE user_personas SET name = ?, description = ?, avatar = ?, tts_voice_mode = ?, tts_voice_id = ? WHERE id = ?`
      )
      .run(
        name,
        description,
        input.avatar ?? existing.avatar,
        ttsVoice?.mode ?? null,
        ttsVoice?.id ?? null,
        id
      );
    return this.getPersona(id)!;
  }

  /** Same shape as CharacterService.setHidden: a privacy-screen flag flip that still requires
   * the PIN to have been entered. */
  setPersonaHidden(id: string, hidden: boolean): UserPersona {
    const existing = this.getPersona(id);
    if (!existing) {
      throw new Error(`UserPersona with id ${id} not found`);
    }
    if (!this.security.isUnlocked()) {
      throw new Error('Unlock with the PIN before hiding or unhiding an item');
    }

    this.db.prepare(`UPDATE user_personas SET is_hidden = ? WHERE id = ?`).run(hidden ? 1 : 0, id);
    return this.getPersona(id)!;
  }

  /** Conversations that used this persona keep their transcript; their `user_persona_id`
   * becomes NULL via the schema's ON DELETE SET NULL. */
  deletePersona(id: string): void {
    this.db.prepare(`DELETE FROM user_personas WHERE id = ?`).run(id);
  }

  /** Same as CharacterService.clearCloneVoice -- a deleted Chatterbox clip should not linger
   * as a persona assignment. */
  clearPersonaCloneVoice(filename: string): void {
    this.db
      .prepare(
        `UPDATE user_personas SET tts_voice_mode = NULL, tts_voice_id = NULL
         WHERE tts_voice_mode = 'clone' AND tts_voice_id = ?`
      )
      .run(filename);
  }
}
