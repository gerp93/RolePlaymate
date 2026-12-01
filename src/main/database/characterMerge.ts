import * as fs from 'fs';
import { createHash } from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import type { DatabaseSync } from './sqlite';
import { transaction } from './schema';

/**
 * One-time upgrade: personas become ordinary characters.
 *
 * RolePlaymate used to keep two kinds of thing -- Characters (played by the AI) and Personas
 * (played by the user). They are now one kind: any character can be the one the user plays in a
 * chat. This module moves every persona into the `characters` table, keeping its id, and points
 * everything that referred to a persona at that character instead.
 *
 * How it protects the library:
 *
 *  1. **Backup first.** Before anything is written, the database file is checkpointed
 *     (`wal_checkpoint(TRUNCATE)`, so every commit is in the main file) and copied byte for byte
 *     beside itself as `<db>.pre-character-merge-backup`, through a temp file and a rename. The copy
 *     is verified by size and SHA-256 against the source before it is trusted. An existing backup
 *     with the same bytes (left by an attempt that failed later) is reused; one that differs is
 *     never overwritten -- a new, time-stamped name is used instead. An encrypted database is
 *     copied as it is (still encrypted, same password).
 *  2. **One transaction.** Every row written, and the done-marker, are committed together, after
 *     the counts are checked and `PRAGMA foreign_key_check` is clean. Any failure rolls the whole
 *     thing back and leaves no marker, so the next launch tries again from the same state. The
 *     caller (main.ts) stops startup on a throw rather than run on a half-merged library.
 *  3. **Nothing is removed.** `user_personas`, `persona_background_versions`, `persona_images`,
 *     `persona_lorebooks` and the old conversation columns (`user_persona_id`, `persona_image_id`)
 *     stay in the file, unused, so the data is still there if anything was missed.
 *
 * The marker lives in `app_meta`, not in SQLite's `user_version` (legacyHiddenDecrypt.ts owns
 * that). Portrait files and spoken clips are not moved -- the rows keep their absolute paths -- so
 * they need no backup.
 */

export const CHARACTER_MERGE_MARKER = 'characters_merged_personas';
export const CHARACTER_MERGE_BACKUP_SUFFIX = '.pre-character-merge-backup';

export interface CharacterMergeReport {
  /** False when the merge had already been done (nothing touched). */
  ran: boolean;
  /** The verified backup, or null when there was nothing to merge (no backup needed). */
  backupPath: string | null;
  /** True when an identical backup from an earlier, interrupted attempt was reused. */
  backupReused: boolean;
  personasMerged: number;
  /** Personas whose id was already a character's (should never happen; left untouched). */
  personasSkipped: string[];
  versionsCopied: number;
  imagesCopied: number;
  conversationsUpdated: number;
  proposalsUpdated: number;
}

export interface CharacterMergeOptions {
  /** Test hook: runs inside the transaction just before commit. Throwing rolls everything back. */
  beforeCommit?: () => void;
  /** Test hook: the clock used for a time-stamped backup name. */
  now?: () => Date;
}

/** Small key/value table for app-level markers. Created on demand so older databases need no DDL step. */
export function ensureAppMeta(db: DatabaseSync): void {
  db.exec(`CREATE TABLE IF NOT EXISTS app_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
}

export function isCharacterMergeDone(db: DatabaseSync): boolean {
  ensureAppMeta(db);
  return !!db.prepare(`SELECT value FROM app_meta WHERE key = ?`).get(CHARACTER_MERGE_MARKER);
}

function tableExists(db: DatabaseSync, table: string): boolean {
  return !!db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?`).get(table);
}

/** Every broken reference in the file, one stable string per problem row. */
function foreignKeyProblems(db: DatabaseSync): string[] {
  const rows = db.prepare(`PRAGMA foreign_key_check`).all() as {
    table: string;
    rowid: number | bigint | null;
    parent: string;
    fkid: number;
  }[];
  return rows.map((r) => `${r.table}|${String(r.rowid)}|${r.parent}|${r.fkid}`);
}

function countOf(db: DatabaseSync, sql: string, ...params: string[]): number {
  return Number((db.prepare(sql).get(...params) as { n: number } | undefined)?.n ?? 0);
}

function sha256File(filePath: string): string {
  const hash = createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buffer = Buffer.alloc(1024 * 1024);
    let read: number;
    while ((read = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0) {
      hash.update(buffer.subarray(0, read));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

function sameFile(a: string, b: string): boolean {
  return fs.statSync(a).size === fs.statSync(b).size && sha256File(a) === sha256File(b);
}

/**
 * Makes a verified byte-for-byte copy of the open database at `dbPath`. Returns where it is and
 * whether an identical copy already there was reused. Throws if the checkpoint could not finish or
 * the copy does not match the source -- in that case nothing has been changed yet.
 */
export function backupDatabaseFile(
  db: DatabaseSync,
  dbPath: string,
  options: { suffix?: string; now?: () => Date } = {}
): { path: string; reused: boolean } {
  // Every committed write into the main file, and an empty WAL, so the main file alone is the whole
  // database. A busy checkpoint (another connection reading) would leave commits behind in the WAL.
  const result = db.pragma('wal_checkpoint(TRUNCATE)') as { busy: number }[] | undefined;
  if (Array.isArray(result) && result[0] && Number(result[0].busy) !== 0) {
    throw new Error('Could not checkpoint the database before backing it up (it is busy).');
  }

  const suffix = options.suffix ?? CHARACTER_MERGE_BACKUP_SUFFIX;
  let target = `${dbPath}${suffix}`;
  if (fs.existsSync(target)) {
    if (sameFile(dbPath, target)) return { path: target, reused: true };
    // Something else is there (an older backup of a different state). Never overwrite it.
    const stamp = (options.now?.() ?? new Date()).toISOString().replace(/[:.]/g, '-');
    target = `${dbPath}${suffix}-${stamp}`;
    if (fs.existsSync(target)) {
      if (sameFile(dbPath, target)) return { path: target, reused: true };
      throw new Error(`A different backup already exists at ${target}; not overwriting it.`);
    }
  }

  const temp = `${target}.tmp`;
  fs.rmSync(temp, { force: true });
  fs.copyFileSync(dbPath, temp);
  try {
    if (!sameFile(dbPath, temp)) {
      throw new Error('The database backup does not match the original (size or checksum differs).');
    }
    fs.renameSync(temp, target);
  } catch (error) {
    fs.rmSync(temp, { force: true });
    throw error;
  }
  if (!sameFile(dbPath, target)) {
    throw new Error('The database backup does not match the original after it was saved.');
  }
  return { path: target, reused: false };
}

interface PersonaRow {
  id: string;
  name: string;
  description: string | null;
  background: string | null;
  createdAt: string;
  isHidden: number;
  ttsVoiceMode: string | null;
  ttsVoiceId: string | null;
  messageCount: number;
}

/** Rewrites one assistant proposal's payload from the persona shape to the character one. */
function rewriteProposalPayload(raw: string): string {
  const payload = JSON.parse(raw) as Record<string, unknown>;
  if (payload.entity === 'persona') payload.entity = 'character';
  if (payload.field === 'background') payload.field = 'personality';
  const fields = payload.fields as Record<string, unknown> | undefined;
  if (fields && typeof fields === 'object' && 'background' in fields) {
    if (fields.personality === undefined) fields.personality = fields.background;
    delete fields.background;
  }
  return JSON.stringify(payload);
}

/**
 * Runs the merge once. Safe to call on every startup: it does nothing once the marker is set.
 * `dbPath` is the open database's file, for the backup.
 */
export function mergePersonasIntoCharacters(
  db: DatabaseSync,
  dbPath: string,
  options: CharacterMergeOptions = {}
): CharacterMergeReport {
  const report: CharacterMergeReport = {
    ran: false,
    backupPath: null,
    backupReused: false,
    personasMerged: 0,
    personasSkipped: [],
    versionsCopied: 0,
    imagesCopied: 0,
    conversationsUpdated: 0,
    proposalsUpdated: 0,
  };
  if (isCharacterMergeDone(db)) return report;
  report.ran = true;

  const hasPersonas = tableExists(db, 'user_personas') && countOf(db, `SELECT COUNT(*) AS n FROM user_personas`) > 0;
  const hasPersonaProposals =
    tableExists(db, 'assistant_proposals') &&
    countOf(db, `SELECT COUNT(*) AS n FROM assistant_proposals WHERE entity = 'persona'`) > 0;

  if (hasPersonas || hasPersonaProposals) {
    const integrity = db.pragma('integrity_check', { simple: true });
    if (integrity !== 'ok') {
      throw new Error(`The database failed its integrity check before the character merge: ${String(integrity)}`);
    }
    const backup = backupDatabaseFile(db, dbPath, { now: options.now });
    report.backupPath = backup.path;
    report.backupReused = backup.reused;
  }

  transaction(db, () => {
    // Broken references that were already in the file (e.g. from before foreign keys were
    // enforced) must not stop the app from starting: only ones this merge would add count.
    const before = new Set(foreignKeyProblems(db));
    if (hasPersonas) mergeRows(db, report);
    if (hasPersonaProposals) {
      const rows = db
        .prepare(`SELECT id, payload FROM assistant_proposals WHERE entity = 'persona'`)
        .all() as { id: string; payload: string }[];
      const update = db.prepare(`UPDATE assistant_proposals SET entity = 'character', payload = ? WHERE id = ?`);
      for (const row of rows) {
        update.run(rewriteProposalPayload(row.payload), row.id);
        report.proposalsUpdated += 1;
      }
    }

    const dangling = foreignKeyProblems(db).filter((key) => !before.has(key));
    if (dangling.length > 0) {
      throw new Error(`The character merge would leave ${dangling.length} broken reference(s); nothing was changed.`);
    }

    db.prepare(`INSERT INTO app_meta (key, value) VALUES (?, ?)`).run(CHARACTER_MERGE_MARKER, new Date().toISOString());
    options.beforeCommit?.();
  });

  return report;
}

function mergeRows(db: DatabaseSync, report: CharacterMergeReport): void {
  const personas = db
    .prepare(
      `SELECT id, name, description, background, created_at AS createdAt, is_hidden AS isHidden,
              tts_voice_mode AS ttsVoiceMode, tts_voice_id AS ttsVoiceId, message_count AS messageCount
       FROM user_personas ORDER BY created_at`
    )
    .all() as unknown as PersonaRow[];

  const characterExists = db.prepare(`SELECT id FROM characters WHERE id = ?`);
  const insertCharacter = db.prepare(
    `INSERT INTO characters
       (id, name, image_url, description, created_at, updated_at, is_quick, is_hidden, tts_voice_mode, tts_voice_id, message_count)
     VALUES (?, ?, NULL, ?, ?, ?, 0, ?, ?, ?, ?)`
  );
  const insertField = db.prepare(
    `INSERT INTO character_fields (id, character_id, field_type, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`
  );
  const insertVersion = db.prepare(
    `INSERT INTO character_field_versions (id, field_id, version_number, content, is_active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );
  const personaVersions = db.prepare(
    `SELECT id, version_number AS versionNumber, content, is_active AS isActive, created_at AS createdAt, updated_at AS updatedAt
     FROM persona_background_versions WHERE persona_id = ? ORDER BY version_number`
  );
  const copyImages = db.prepare(
    `INSERT INTO character_images (id, character_id, path, position, created_at)
     SELECT id, persona_id, path, position, created_at FROM persona_images WHERE persona_id = ?`
  );
  const relabelCrops = db.prepare(
    `UPDATE image_crops SET image_owner = 'character'
     WHERE image_owner = 'persona' AND image_id IN (SELECT id FROM persona_images WHERE persona_id = ?)`
  );
  const copyWorldBooks = db.prepare(
    `INSERT OR IGNORE INTO character_lorebooks (character_id, lorebook_id, created_at)
     SELECT persona_id, lorebook_id, created_at FROM persona_lorebooks WHERE persona_id = ?`
  );
  const movePersonalBooks = db.prepare(
    `UPDATE lorebooks SET owner_character_id = ?, owner_persona_id = NULL
     WHERE owner_persona_id = ? AND owner_character_id IS NULL`
  );

  let expectedVersions = 0;
  let expectedImages = 0;
  const merged: string[] = [];

  for (const persona of personas) {
    if (characterExists.get(persona.id)) {
      report.personasSkipped.push(persona.id);
      continue;
    }
    insertCharacter.run(
      persona.id,
      persona.name,
      persona.description,
      persona.createdAt,
      persona.createdAt,
      persona.isHidden ? 1 : 0,
      persona.ttsVoiceMode,
      persona.ttsVoiceId,
      Number(persona.messageCount ?? 0)
    );

    // Background becomes the character's Personality ("Personality & background"), with its whole
    // history: same version numbers, text, active flag and timestamps, same version ids.
    const personalityFieldId = uuidv4();
    insertField.run(personalityFieldId, persona.id, 'personality', persona.createdAt, persona.createdAt);
    const versions = personaVersions.all(persona.id) as {
      id: string;
      versionNumber: number;
      content: string;
      isActive: number;
      createdAt: string;
      updatedAt: string;
    }[];
    if (versions.length > 0) {
      for (const v of versions) {
        insertVersion.run(v.id, personalityFieldId, v.versionNumber, v.content, v.isActive ? 1 : 0, v.createdAt, v.updatedAt);
      }
      expectedVersions += versions.length;
      report.versionsCopied += versions.length;
    } else {
      // Only reachable if the earlier background backfill never ran: adopt the legacy column.
      insertVersion.run(uuidv4(), personalityFieldId, 1, persona.background ?? '', 1, persona.createdAt, persona.createdAt);
    }

    // Every character has both fields; a persona never had example dialogue, so it starts blank.
    const dialogueFieldId = uuidv4();
    insertField.run(dialogueFieldId, persona.id, 'dialogue', persona.createdAt, persona.createdAt);
    insertVersion.run(uuidv4(), dialogueFieldId, 1, '', 1, persona.createdAt, persona.createdAt);

    const imageCount = countOf(db, `SELECT COUNT(*) AS n FROM persona_images WHERE persona_id = ?`, persona.id);
    copyImages.run(persona.id);
    relabelCrops.run(persona.id);
    expectedImages += imageCount;
    report.imagesCopied += imageCount;

    copyWorldBooks.run(persona.id);
    movePersonalBooks.run(persona.id, persona.id);

    merged.push(persona.id);
    report.personasMerged += 1;
  }

  // Conversations: who the user played, and the pinned portrait of them. Only ids that now exist in
  // characters / character_images are copied, so the new foreign keys can never point at nothing.
  const conversationsChanged = db
    .prepare(
      `UPDATE conversations SET user_character_id = user_persona_id
       WHERE user_persona_id IS NOT NULL AND user_character_id IS NULL
         AND user_persona_id IN (SELECT id FROM characters)`
    )
    .run();
  report.conversationsUpdated = Number(conversationsChanged.changes);
  db.prepare(
    `UPDATE conversations SET user_image_id = persona_image_id
     WHERE persona_image_id IS NOT NULL AND user_image_id IS NULL
       AND persona_image_id IN (SELECT id FROM character_images)`
  ).run();

  // Checks before the commit: everything that was meant to land did.
  if (merged.length > 0) {
    const placeholders = merged.map(() => '?').join(',');
    const characters = countOf(db, `SELECT COUNT(*) AS n FROM characters WHERE id IN (${placeholders})`, ...merged);
    if (characters !== merged.length) {
      throw new Error(`Character merge: expected ${merged.length} characters, found ${characters}.`);
    }
    const versions = countOf(
      db,
      `SELECT COUNT(*) AS n FROM character_field_versions v JOIN character_fields f ON f.id = v.field_id
       WHERE f.field_type = 'personality' AND v.id IN (
         SELECT id FROM persona_background_versions WHERE persona_id IN (${placeholders}))`,
      ...merged
    );
    if (versions !== expectedVersions) {
      throw new Error(`Character merge: expected ${expectedVersions} background versions, copied ${versions}.`);
    }
    const images = countOf(db, `SELECT COUNT(*) AS n FROM character_images WHERE character_id IN (${placeholders})`, ...merged);
    if (images !== expectedImages) {
      throw new Error(`Character merge: expected ${expectedImages} images, copied ${images}.`);
    }
  }
}
