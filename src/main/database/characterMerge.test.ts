import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { initDatabase, closeDatabase } from './schema';
import { openDatabase, type DatabaseSync } from './sqlite';
import {
  CHARACTER_MERGE_BACKUP_SUFFIX,
  CHARACTER_MERGE_MARKER,
  backupDatabaseFile,
  isCharacterMergeDone,
  mergePersonasIntoCharacters,
} from './characterMerge';

/** A real temporary database, seeded the way an install from before the merge looks. */
function withDb(run: (db: DatabaseSync, dbPath: string, dir: string) => void) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-merge-'));
  try {
    const dbPath = path.join(dir, 'test.db');
    const db = initDatabase(dbPath);
    run(db, dbPath, dir);
  } finally {
    closeDatabase();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const T0 = '2024-01-01T00:00:00.000Z';
const T1 = '2024-02-01T00:00:00.000Z';

function seedLegacy(db: DatabaseSync) {
  // An ordinary character the AI plays, with a world book attached.
  db.prepare(`INSERT INTO characters (id, name, description, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`).run(
    'char-1',
    'Ada',
    'An engineer',
    T0,
    T0
  );

  // Two personas: one with three background versions (the second active), a portrait, a crop, a
  // personal book and a world book; one hidden, with a voice and a message count.
  const insertPersona = db.prepare(
    `INSERT INTO user_personas (id, name, description, background, created_at, is_hidden, tts_voice_mode, tts_voice_id, message_count)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  insertPersona.run('persona-1', 'Rook', 'A smuggler', 'legacy column', T0, 0, null, null, 7);
  insertPersona.run('persona-2', 'Wren', 'Hidden one', null, T1, 1, 'clone', 'wren.wav', 2);

  const insertVersion = db.prepare(
    `INSERT INTO persona_background_versions (id, persona_id, version_number, content, is_active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  insertVersion.run('pbv-1', 'persona-1', 1, 'first background', 0, T0, T0);
  insertVersion.run('pbv-2', 'persona-1', 2, 'second background', 1, T1, T1);
  insertVersion.run('pbv-3', 'persona-1', 3, 'third, not active', 0, T1, T1);
  insertVersion.run('pbv-4', 'persona-2', 1, 'wren background', 1, T1, T1);

  db.prepare(`INSERT INTO persona_images (id, persona_id, path, position, created_at) VALUES (?, ?, ?, ?, ?)`).run(
    'pimg-1',
    'persona-1',
    '/library/images/rook.png',
    0,
    T0
  );
  db.prepare(`INSERT INTO persona_images (id, persona_id, path, position, created_at) VALUES (?, ?, ?, ?, ?)`).run(
    'pimg-2',
    'persona-1',
    '/library/images/rook-2.png',
    1,
    T0
  );
  db.prepare(
    `INSERT INTO image_crops (id, image_id, image_owner, location, zoom, offset_x, offset_y, created_at, updated_at)
     VALUES (?, ?, 'persona', 'card', 1.5, 40, 60, ?, ?)`
  ).run('crop-1', 'pimg-1', T0, T0);

  const insertBook = db.prepare(
    `INSERT INTO lorebooks (id, name, scope, owner_character_id, owner_persona_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  insertBook.run('book-world', 'The Coast', 'world', null, null, T0, T0);
  insertBook.run('book-personal', "Rook's past", 'personal', null, 'persona-1', T0, T0);
  db.prepare(`INSERT INTO persona_lorebooks (persona_id, lorebook_id, created_at) VALUES (?, ?, ?)`).run(
    'persona-1',
    'book-world',
    T0
  );

  // A conversation where the user played Rook with a pinned portrait, and one with no persona.
  db.prepare(
    `INSERT INTO conversations (id, title, model, character_id, user_persona_id, persona_image_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  ).run('conv-1', 'Harbour', 'm', 'char-1', 'persona-1', 'pimg-1', T0, T0);
  db.prepare(
    `INSERT INTO conversations (id, title, model, character_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`
  ).run('conv-2', 'Alone', 'm', 'char-1', T0, T0);

  // A pending assistant proposal to edit Rook's background.
  db.prepare(
    `INSERT INTO assistant_conversations (id, title, model, notes, touched_hidden, created_at, updated_at) VALUES (?, ?, ?, '', 0, ?, ?)`
  ).run('aconv-1', 'Help', 'm', T0, T0);
  db.prepare(
    `INSERT INTO assistant_proposals (id, conversation_id, message_id, action, entity, summary, payload, status, created_at)
     VALUES (?, ?, NULL, ?, 'persona', ?, ?, 'pending', ?)`
  ).run(
    'prop-1',
    'aconv-1',
    'new_version',
    'Tighten background',
    JSON.stringify({ action: 'new_version', entity: 'persona', id: 'persona-1', field: 'background', content: 'better' }),
    T0
  );
  db.prepare(
    `INSERT INTO assistant_proposals (id, conversation_id, message_id, action, entity, summary, payload, status, created_at)
     VALUES (?, ?, NULL, ?, 'persona', ?, ?, 'pending', ?)`
  ).run(
    'prop-2',
    'aconv-1',
    'create',
    'New persona',
    JSON.stringify({ action: 'create', entity: 'persona', fields: { name: 'Kit', background: 'from the docks' } }),
    T0
  );
}

/** Every row of the legacy tables, so "left untouched" can be checked exactly. */
function legacySnapshot(db: DatabaseSync) {
  const all = (sql: string) => db.prepare(sql).all();
  return {
    personas: all(`SELECT * FROM user_personas ORDER BY id`),
    versions: all(`SELECT * FROM persona_background_versions ORDER BY id`),
    images: all(`SELECT * FROM persona_images ORDER BY id`),
    personaBooks: all(`SELECT * FROM persona_lorebooks ORDER BY persona_id, lorebook_id`),
    oldConversationColumns: all(`SELECT id, user_persona_id, persona_image_id FROM conversations ORDER BY id`),
  };
}

/** What a rolled-back merge must leave exactly as it was. */
function fullSnapshot(db: DatabaseSync) {
  const all = (sql: string) => db.prepare(sql).all();
  return {
    ...legacySnapshot(db),
    characters: all(`SELECT * FROM characters ORDER BY id`),
    fields: all(`SELECT * FROM character_fields ORDER BY id`),
    fieldVersions: all(`SELECT * FROM character_field_versions ORDER BY id`),
    characterImages: all(`SELECT * FROM character_images ORDER BY id`),
    crops: all(`SELECT * FROM image_crops ORDER BY id`),
    books: all(`SELECT * FROM lorebooks ORDER BY id`),
    characterBooks: all(`SELECT * FROM character_lorebooks ORDER BY character_id, lorebook_id`),
    conversations: all(`SELECT * FROM conversations ORDER BY id`),
    proposals: all(`SELECT * FROM assistant_proposals ORDER BY id`),
    meta: all(`SELECT * FROM app_meta ORDER BY key`),
  };
}

function activeVersion(db: DatabaseSync, characterId: string, fieldType: string) {
  return db
    .prepare(
      `SELECT v.content FROM character_field_versions v JOIN character_fields f ON f.id = v.field_id
       WHERE f.character_id = ? AND f.field_type = ? AND v.is_active = 1`
    )
    .get(characterId, fieldType) as { content: string } | undefined;
}

test('personas become characters with the same ids, and nothing is lost', () => {
  withDb((db, dbPath) => {
    seedLegacy(db);
    const before = legacySnapshot(db);

    const report = mergePersonasIntoCharacters(db, dbPath);
    assert.equal(report.ran, true);
    assert.equal(report.personasMerged, 2);
    assert.deepEqual(report.personasSkipped, []);
    assert.equal(report.versionsCopied, 4);
    assert.equal(report.imagesCopied, 2);
    assert.equal(report.conversationsUpdated, 1);
    assert.equal(report.proposalsUpdated, 2);
    assert.equal(report.backupPath, `${dbPath}${CHARACTER_MERGE_BACKUP_SUFFIX}`);
    assert.ok(fs.existsSync(report.backupPath!));

    // Characters: same ids, names, description, hidden flag, voice and message count.
    const rook = db.prepare(`SELECT * FROM characters WHERE id = 'persona-1'`).get() as Record<string, unknown>;
    const wren = db.prepare(`SELECT * FROM characters WHERE id = 'persona-2'`).get() as Record<string, unknown>;
    assert.equal(rook.name, 'Rook');
    assert.equal(rook.description, 'A smuggler');
    assert.equal(rook.is_hidden, 0);
    assert.equal(rook.is_quick, 0);
    assert.equal(rook.message_count, 7);
    assert.equal(wren.is_hidden, 1);
    assert.equal(wren.tts_voice_mode, 'clone');
    assert.equal(wren.tts_voice_id, 'wren.wav');
    assert.equal(wren.message_count, 2);

    // Background history became the personality field, ids and numbers kept, same one active.
    const versions = db
      .prepare(
        `SELECT v.id, v.version_number AS n, v.content, v.is_active AS active FROM character_field_versions v
         JOIN character_fields f ON f.id = v.field_id WHERE f.character_id = 'persona-1' AND f.field_type = 'personality'
         ORDER BY v.version_number`
      )
      .all();
    assert.deepEqual(
      versions.map((v) => ({ ...(v as object) })),
      [
        { id: 'pbv-1', n: 1, content: 'first background', active: 0 },
        { id: 'pbv-2', n: 2, content: 'second background', active: 1 },
        { id: 'pbv-3', n: 3, content: 'third, not active', active: 0 },
      ]
    );
    assert.equal(activeVersion(db, 'persona-2', 'personality')?.content, 'wren background');
    // Every character has an example-dialogue field; a persona's starts blank.
    assert.equal(activeVersion(db, 'persona-1', 'dialogue')?.content, '');
    assert.equal(activeVersion(db, 'persona-2', 'dialogue')?.content, '');

    // Portraits copied with their ids; the crop now belongs to a character image.
    const images = db.prepare(`SELECT id, character_id, path, position FROM character_images ORDER BY id`).all();
    assert.deepEqual(
      images.map((i) => ({ ...(i as object) })),
      [
        { id: 'pimg-1', character_id: 'persona-1', path: '/library/images/rook.png', position: 0 },
        { id: 'pimg-2', character_id: 'persona-1', path: '/library/images/rook-2.png', position: 1 },
      ]
    );
    assert.equal((db.prepare(`SELECT image_owner FROM image_crops WHERE id = 'crop-1'`).get() as { image_owner: string }).image_owner, 'character');

    // Lorebooks: the world book is attached to the character, the personal book re-owned.
    assert.ok(db.prepare(`SELECT 1 FROM character_lorebooks WHERE character_id = 'persona-1' AND lorebook_id = 'book-world'`).get());
    const personal = db.prepare(`SELECT owner_character_id, owner_persona_id FROM lorebooks WHERE id = 'book-personal'`).get() as {
      owner_character_id: string | null;
      owner_persona_id: string | null;
    };
    assert.deepEqual({ ...personal }, { owner_character_id: 'persona-1', owner_persona_id: null });

    // Conversations point at the played character and its portrait.
    const conv = db.prepare(`SELECT user_character_id, user_image_id FROM conversations WHERE id = 'conv-1'`).get() as Record<string, unknown>;
    assert.deepEqual({ ...conv }, { user_character_id: 'persona-1', user_image_id: 'pimg-1' });
    const solo = db.prepare(`SELECT user_character_id, user_image_id FROM conversations WHERE id = 'conv-2'`).get() as Record<string, unknown>;
    assert.deepEqual({ ...solo }, { user_character_id: null, user_image_id: null });

    // Proposals now speak of characters and their personality.
    const p1 = db.prepare(`SELECT entity, payload FROM assistant_proposals WHERE id = 'prop-1'`).get() as { entity: string; payload: string };
    assert.equal(p1.entity, 'character');
    assert.deepEqual(JSON.parse(p1.payload), {
      action: 'new_version',
      entity: 'character',
      id: 'persona-1',
      field: 'personality',
      content: 'better',
    });
    const p2 = JSON.parse((db.prepare(`SELECT payload FROM assistant_proposals WHERE id = 'prop-2'`).get() as { payload: string }).payload);
    assert.deepEqual(p2.fields, { name: 'Kit', personality: 'from the docks' });

    // The old tables and the old conversation columns are still there, row for row.
    const after = legacySnapshot(db);
    assert.deepEqual(after, before);

    // The ordinary character is untouched, the marker is set, foreign keys are clean.
    assert.equal((db.prepare(`SELECT name FROM characters WHERE id = 'char-1'`).get() as { name: string }).name, 'Ada');
    assert.equal(isCharacterMergeDone(db), true);
    assert.ok(db.prepare(`SELECT value FROM app_meta WHERE key = ?`).get(CHARACTER_MERGE_MARKER));
    assert.equal(db.prepare(`PRAGMA foreign_key_check`).all().length, 0);
  });
});

test('a second run does nothing', () => {
  withDb((db, dbPath) => {
    seedLegacy(db);
    mergePersonasIntoCharacters(db, dbPath);
    const once = fullSnapshot(db);
    const again = mergePersonasIntoCharacters(db, dbPath);
    assert.equal(again.ran, false);
    assert.equal(again.backupPath, null);
    assert.deepEqual(fullSnapshot(db), once);
  });
});

test('a failure before commit rolls everything back and leaves no marker', () => {
  withDb((db, dbPath) => {
    seedLegacy(db);
    const before = fullSnapshot(db);
    assert.throws(
      () =>
        mergePersonasIntoCharacters(db, dbPath, {
          beforeCommit: () => {
            throw new Error('forced failure');
          },
        }),
      /forced failure/
    );
    assert.deepEqual(fullSnapshot(db), before);
    assert.equal(isCharacterMergeDone(db), false);

    // The next launch tries again from the same state and succeeds, reusing the identical backup.
    const retry = mergePersonasIntoCharacters(db, dbPath);
    assert.equal(retry.ran, true);
    assert.equal(retry.personasMerged, 2);
    assert.equal(retry.backupReused, true);
    assert.equal(isCharacterMergeDone(db), true);
  });
});

test('broken references already in the file do not stop the merge', () => {
  withDb((db, dbPath) => {
    seedLegacy(db);
    // A version row whose field is gone, as an old install that ran without foreign keys could hold.
    db.pragma('foreign_keys = OFF');
    db.prepare(
      `INSERT INTO character_field_versions (id, field_id, version_number, content, is_active, created_at, updated_at)
       VALUES ('orphan-v', 'no-such-field', 1, 'orphan', 0, ?, ?)`
    ).run(T0, T0);
    db.pragma('foreign_keys = ON');
    assert.ok(db.prepare(`PRAGMA foreign_key_check`).all().length > 0);

    const report = mergePersonasIntoCharacters(db, dbPath);
    assert.equal(report.personasMerged, 2);
    assert.equal(isCharacterMergeDone(db), true);
  });
});

test('a fresh library with no personas sets the marker without a backup', () => {
  withDb((db, dbPath) => {
    const report = mergePersonasIntoCharacters(db, dbPath);
    assert.equal(report.ran, true);
    assert.equal(report.personasMerged, 0);
    assert.equal(report.backupPath, null);
    assert.equal(fs.existsSync(`${dbPath}${CHARACTER_MERGE_BACKUP_SUFFIX}`), false);
    assert.equal(isCharacterMergeDone(db), true);
  });
});

test('the backup is a verified copy, an identical one is reused, a different one is never overwritten', () => {
  withDb((db, dbPath) => {
    seedLegacy(db);
    const first = backupDatabaseFile(db, dbPath);
    assert.equal(first.path, `${dbPath}${CHARACTER_MERGE_BACKUP_SUFFIX}`);
    assert.equal(first.reused, false);
    assert.deepEqual(fs.readFileSync(first.path), fs.readFileSync(dbPath));
    assert.equal(fs.existsSync(`${first.path}.tmp`), false);

    // The backup opens on its own and holds the personas (the WAL was checkpointed into it).
    const copy = openDatabase(first.path);
    try {
      assert.equal((copy.prepare(`SELECT COUNT(*) AS n FROM user_personas`).get() as { n: number }).n, 2);
      assert.equal(copy.pragma('integrity_check', { simple: true }), 'ok');
    } finally {
      copy.close();
    }
    const again = backupDatabaseFile(db, dbPath);
    assert.deepEqual(again, { path: first.path, reused: true });

    // Change the database: the old backup no longer matches and must survive as it was.
    const oldBytes = fs.readFileSync(first.path);
    db.prepare(`UPDATE characters SET name = 'Ada Lovelace' WHERE id = 'char-1'`).run();
    const stamped = backupDatabaseFile(db, dbPath, { now: () => new Date('2025-06-01T12:00:00.000Z') });
    assert.equal(stamped.reused, false);
    assert.equal(stamped.path, `${dbPath}${CHARACTER_MERGE_BACKUP_SUFFIX}-2025-06-01T12-00-00-000Z`);
    assert.deepEqual(fs.readFileSync(first.path), oldBytes);
    assert.deepEqual(fs.readFileSync(stamped.path), fs.readFileSync(dbPath));
  });
});
