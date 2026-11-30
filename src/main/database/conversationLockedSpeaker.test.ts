import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { initDatabase, closeDatabase } from './schema';
import { SecurityService } from './securityService';
import { PersonaFieldVersionService } from './personaFieldVersionService';
import { CharacterService } from './characterService';
import { ConversationService } from './conversationService';

function withService(run: (conversations: ConversationService, characterId: string) => void) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-lock-'));
  try {
    const db = initDatabase(path.join(dir, 'test.db'));
    const security = new SecurityService(db);
    const characterId = new CharacterService(db, security).createCharacter({ name: 'Ada' }).id;
    run(new ConversationService(db, security, new PersonaFieldVersionService(db)), characterId);
  } finally {
    closeDatabase();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function start(conversations: ConversationService, characterId: string) {
  const conversation = conversations.createConversation({ characterId, model: 'm', greeting: 'Hello' });
  const user = conversations.appendMessage({ conversationId: conversation.id, role: 'user', content: 'one' });
  conversations.appendAssistantMessage(conversation.id, 'reply', 'm', {} as never, 10);
  return { conversation, user };
}

test('a locked speaker round-trips and clears, without bumping updated_at', () => {
  withService((conversations, characterId) => {
    const { conversation } = start(conversations, characterId);
    assert.equal(conversation.lockedSpeakerId, null);
    const before = conversations.getConversation(conversation.id)!.updatedAt;

    assert.equal(conversations.setLockedSpeaker(conversation.id, 'abc').lockedSpeakerId, 'abc');
    assert.equal(conversations.getConversation(conversation.id)!.lockedSpeakerId, 'abc');
    assert.equal(conversations.getConversation(conversation.id)!.updatedAt, before);

    assert.equal(conversations.setLockedSpeaker(conversation.id, null).lockedSpeakerId, null);
  });
});

test('locking a missing conversation is refused', () => {
  withService((conversations) => {
    assert.throws(() => conversations.setLockedSpeaker('nope', 'abc'), /not found/);
  });
});

test('a whole-chat branch keeps the lock; one cut earlier does not', () => {
  withService((conversations, characterId) => {
    const { conversation, user } = start(conversations, characterId);
    conversations.setLockedSpeaker(conversation.id, 'abc');
    assert.equal(conversations.branchConversation(conversation.id).lockedSpeakerId, 'abc');
    assert.equal(conversations.branchConversation(conversation.id, user.id).lockedSpeakerId, null);
  });
});
