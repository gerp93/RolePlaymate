import { CharacterLevel, describeCharacterLevel } from '../../shared/characterLevel';

/** Sketch / Side / Main pill; the tooltip lists the score, what each part gives and what the next
 * level needs. Computed in the main process (characters:getLevel / getLevels). */
export default function CharacterLevelBadge({ level }: { level: CharacterLevel | null | undefined }) {
  if (!level) return null;
  return (
    <span className={`character-level-badge character-level-${level.level}`} title={describeCharacterLevel(level)}>
      {level.label}
    </span>
  );
}
