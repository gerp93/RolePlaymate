/**
 * Who answers next in a group chat. Round-robin by default (the member after the last reply's speaker, the
 * greeting counting as a reply), unless the user locked one member to answer every turn. A lock naming
 * someone no longer on the roster is ignored, so a removed member can never strand the chat.
 */
export function nextGroupSpeaker(
  roster: string[],
  lastSpeakerId: string | null | undefined,
  lockedSpeakerId: string | null | undefined
): string | null {
  if (roster.length === 0) return null;
  if (lockedSpeakerId && roster.includes(lockedSpeakerId)) return lockedSpeakerId;
  const last = lastSpeakerId ? roster.indexOf(lastSpeakerId) : -1;
  return roster[(last + 1) % roster.length];
}
