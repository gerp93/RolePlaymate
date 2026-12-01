import { MouseEvent, ReactNode, useEffect, useRef, useState } from 'react';
import { Message, MessageVariant, isDirectionsOnly, ttsPathForMessage } from '../../../shared/types/message';
import { ChatDebugInfo } from '../../../shared/types/chat';
import { CharacterImage } from '../../../shared/types/characterImage';
import { ImageCrop, ImageCropOwner } from '../../../shared/types/imageCrop';
import { resolveCoverImage } from '../../utils/avatarImage';
import { toImageUrl } from '../../utils/imageUrl';
import { formatResponseTime } from '../../utils/formatResponseTime';
import { useImageCrops } from '../../hooks/useImageCrops';
import FormattedContent from '../FormattedContent';
import ImageLightbox from '../ImageLightbox';
import CroppableImage from '../CroppableImage';
import LimitedTextarea from '../LimitedTextarea';
import { FIELD_LIMITS } from '../../../shared/fieldLimits';
import { TtsTrackMode } from '../../../shared/utils/ttsSegments';
import MessageTtsControls from './TtsPlaybackBar';

/** What a message bubble's avatar needs to render and, if it's a real image, to open the crop
 * editor for it -- see MessageList's characterAvatar/personaAvatar. */
interface AvatarInfo {
  url: string | null;
  imageId: string | null;
  imageOwner: ImageCropOwner;
  crop?: ImageCrop | null;
}

export interface MessageTtsProps {
  characterTrack: TtsTrackMode;
  personaTrack: TtsTrackMode;
  characterAvailable: boolean;
  personaAvailable: boolean;
  activeMessageId: string | null;
  activeVariantId: string | null;
  generating: boolean;
  playing: boolean;
  paused: boolean;
  analyser: AnalyserNode | null;
  onPlay: (message: Message) => void;
  onPause: () => void;
  onGenerate: (message: Message) => void;
}

interface Props {
  messages: Message[];
  streamingText: string;
  isGenerating: boolean;
  /** Whose typing dots show while nothing has streamed yet. Always the character in a normal chat;
   * an automated run also writes the persona's line, and shows the persona then. */
  typingAs?: 'character' | 'persona';
  isRegenerating: boolean;
  variants: MessageVariant[];
  onRegenerate: () => void;
  onSelectVariant: (variantId: string) => void;
  /** Bookmarks (or un-bookmarks) one of the last message's redo candidates -- persists across
   * restarts, independent of which variant is currently selected. */
  onToggleVariantStar: (variantId: string, starred: boolean) => void;
  /** Commits an edit of the last assistant message -- Save only, never when the textarea opens. */
  onEditLast: (content: string) => void;
  /** Commits an edit of the user turn behind the pending reply (and its stored directions) and
   * regenerates that reply -- Save only, never when the textarea opens. See
   * chatSession.editPriorUserMessage. */
  onEditPrior: (messageId: string, content: string, directions: string) => void;
  /** Commits an edit of the last message when it is a user line with no reply yet -- in place,
   * nothing to regenerate. Save only. See chatSession.editUnansweredUserMessage. */
  onEditUnansweredUser?: (messageId: string, content: string, directions: string) => void;
  onDeleteLast: () => void;
  /** Start a new conversation holding everything up to and including this message. Offered on
   * every message, while nothing is generating. */
  onBranchFrom?: (messageId: string) => void;
  onViewPrompt: (messageId: string) => void;
  /** Have the character take another turn with no new user message. Omitted when Continue
   * isn't available (no conversation, generating, last line isn't theirs). */
  onContinue?: (characterId: string) => void;
  /** Generate the reply that is missing after the last message, when that is a user message. One
   * "Reply as ..." link per option, like Continue. Omitted when it isn't available. */
  onReply?: (characterId: string) => void;
  /** Who can take the next turn on their own: the conversation's character, plus any guest who
   * has already spoken or is picked in "Respond as". One "Continue as ..." link each. */
  continueOptions?: { id: string; name: string }[];
  characterName: string;
  personaName: string;
  characterImages: CharacterImage[];
  /** The gallery of the character the user plays (user-side avatars). */
  personaImages: CharacterImage[];
  /** Group conversations only: every character's gallery keyed by id, so each line gets its own
   * speaker's avatar (name comes from the message's stored speakerName). Omitted in a
   * one-character chat, where `characterImages` is the one speaker's. */
  speakerImages?: Record<string, CharacterImage[]>;
  tts?: MessageTtsProps;
}

/**
 * The transcript. Assistant turns render through the app's existing FormattedContent, which
 * already handles *italics*, **bold** and {{macro}} spans -- that supersedes the source's
 * own action/dialogue span builder.
 *
 * Note the formatting is display-only: the unmodified text is what goes to the model.
 */
export default function MessageList({
  messages,
  streamingText,
  isGenerating,
  typingAs = 'character',
  isRegenerating,
  variants,
  onRegenerate,
  onSelectVariant,
  onToggleVariantStar,
  onEditLast,
  onEditPrior,
  onEditUnansweredUser,
  onDeleteLast,
  onBranchFrom,
  onViewPrompt,
  onContinue,
  onReply,
  continueOptions = [],
  characterName,
  personaName,
  characterImages,
  personaImages,
  speakerImages,
  tts,
}: Props) {
  const bottom = useRef<HTMLDivElement>(null);
  // When the current wait began, shared by the typing bubble and the streaming bubble so the
  // seconds count carries on across the first token instead of restarting. Held as a timestamp
  // (not a ticking value) so only the small ElapsedSeconds label re-renders each second.
  const [waitStartedAt, setWaitStartedAt] = useState<number | null>(null);
  useEffect(() => {
    setWaitStartedAt(isGenerating ? Date.now() : null);
  }, [isGenerating]);
  // Which message (if any) is showing an edit textarea in place of its formatted content, and
  // what's currently typed into it. Either the last message (assistant, see canActOnLast/
  // isGreeting below) or the one right before it (the user turn behind a pending reply, see
  // canEditPriorUser) -- never both at once, and never anything earlier.
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  // Only meaningful when editing the prior-user slot (see canEditPriorUser) -- the assistant
  // edit slot has no directions of its own to edit.
  const [editDirectionsDraft, setEditDirectionsDraft] = useState('');
  // The bubble's own rendered width just before switching into edit mode, frozen as an inline
  // style for the duration of the edit. Bubbles shrink-wrap to their content by default (see
  // .chat-bubble-assistant's align-self: flex-start), so without this a short reply's bubble
  // would collapse down to whatever a bare, still-empty-ish textarea measures as, then jump
  // back out as text is typed -- measured off the clicked button's own bubble ancestor at click
  // time rather than a persistent ref, since which bubble can start an edit now varies.
  const [editWidth, setEditWidth] = useState<number | null>(null);

  // Which message's "Sources" panel (lore/memories used for that reply) is expanded, and a
  // fetch-once cache of chat:getMessageDebug results keyed by message id -- reused rather than
  // re-derived, since the full debug payload is already computed and stored per turn (see
  // DebugConsole, which shows the same data plus rejected/scan-window detail this panel omits).
  const [sourcesOpenId, setSourcesOpenId] = useState<string | null>(null);
  const [sourcesCache, setSourcesCache] = useState<Record<string, ChatDebugInfo | null | undefined>>({});
  const toggleSources = (messageId: string) => {
    setSourcesOpenId((current) => (current === messageId ? null : messageId));
    if (!(messageId in sourcesCache)) {
      void window.electronAPI.chat.getMessageDebug(messageId).then((debug) => {
        setSourcesCache((c) => ({ ...c, [messageId]: debug }));
      });
    }
  };

  // A message bubble's avatar is always the gallery's cover image -- no per-message variation
  // (that's what the large margin portraits' carousel is for). Cheap to compute once per role.
  const characterAvatarImage = resolveCoverImage(characterImages);
  const personaAvatarImage = resolveCoverImage(personaImages);
  const speakerAvatarImages: Record<string, CharacterImage | undefined> = {};
  for (const [id, images] of Object.entries(speakerImages ?? {})) {
    speakerAvatarImages[id] = resolveCoverImage(images) ?? undefined;
  }
  const { crops: avatarCrops, refresh: refreshAvatarCrops } = useImageCrops(
    [
      characterAvatarImage?.id,
      personaAvatarImage?.id,
      ...Object.values(speakerAvatarImages).map((image) => image?.id),
    ].filter((id): id is string => !!id)
  );
  const characterAvatar: AvatarInfo = {
    url: characterAvatarImage ? toImageUrl(characterAvatarImage.path) : null,
    imageId: characterAvatarImage?.id ?? null,
    imageOwner: 'character',
    crop: characterAvatarImage ? avatarCrops[characterAvatarImage.id]?.chatAvatar : undefined,
  };
  const personaAvatar: AvatarInfo = {
    url: personaAvatarImage ? toImageUrl(personaAvatarImage.path) : null,
    imageId: personaAvatarImage?.id ?? null,
    imageOwner: 'character',
    crop: personaAvatarImage ? avatarCrops[personaAvatarImage.id]?.chatAvatar : undefined,
  };
  // In a group each reply carries its own speaker; everywhere else (and for a line whose speaker
  // has since been deleted) it is the one character.
  const avatarFor = (message: Message): AvatarInfo => {
    if (message.role === 'user') return personaAvatar;
    const speakerImage = message.speakerCharacterId ? speakerAvatarImages[message.speakerCharacterId] : undefined;
    if (!speakerImage) return characterAvatar;
    return {
      url: toImageUrl(speakerImage.path),
      imageId: speakerImage.id,
      imageOwner: 'character',
      crop: avatarCrops[speakerImage.id]?.chatAvatar,
    };
  };
  const nameFor = (message: Message): string =>
    message.role === 'user' ? personaName : (message.speakerName ?? characterName);

  // Follow the stream as it grows, and jump to the end when a conversation is opened.
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, streamingText, isGenerating]);

  if (messages.length === 0 && !streamingText) {
    return (
      <div className="chat-transcript chat-transcript-empty">
        <p className="text-muted">No messages yet. Say something to get started.</p>
      </div>
    );
  }

  // A redo replaces the last bubble in place rather than appending underneath it -- the old
  // content is hidden for the moment the streaming text (or typing indicator) stands in for it.
  const shown = isRegenerating ? messages.slice(0, -1) : messages;
  const lastIndex = shown.length - 1;
  // Redo and delete only ever target the very last message -- an assistant turn with a user
  // reply after it is already finalized, so its variants (if any, left over from a redo) are
  // no longer swipeable, and deleting it would leave a hole rather than popping the stack.
  const canActOnLast = !isGenerating && lastIndex >= 0;
  // The character's opening greeting is seeded from the character profile when the
  // conversation is created, not generated -- it's the only assistant message that can ever
  // be first with no preceding user turn. There is nothing to redo it *from*, so it never
  // gets a variant of its own (the backend rejects a redo attempt on it for the same reason);
  // this just keeps the control from being offered in the first place.
  const isGreeting = lastIndex === 0 && shown[0]?.role === 'assistant';
  // The one message besides the last that can still be edited: the user turn the pending reply
  // is answering. Anything earlier already has a reply after it -- see
  // chatSession.editPriorUserMessage for why that boundary exists.
  const canEditPriorUser =
    canActOnLast &&
    lastIndex >= 1 &&
    shown[lastIndex]?.role === 'assistant' &&
    shown[lastIndex - 1]?.role === 'user' &&
    !isDirectionsOnly(shown[lastIndex - 1]);
  // A user message nobody has answered (its reply was deleted, or generation failed): editable in
  // place, and the reply to it can be generated again.
  const isUnansweredUser = canActOnLast && shown[lastIndex]?.role === 'user';

  // Local textarea only -- do not call onEditLast/onEditPrior here. Those are Save, and Chat
  // stops conversation TTS on them. Opening the editor must leave audio playing.
  const startEdit = (e: MouseEvent<HTMLButtonElement>, message: Message) => {
    const bubble = e.currentTarget.closest('.chat-bubble') as HTMLElement | null;
    setEditWidth(bubble?.getBoundingClientRect().width ?? null);
    setEditDraft(message.content);
    setEditDirectionsDraft(message.role === 'user' ? (message.directions ?? '') : '');
    setEditingId(message.id);
  };

  return (
    <div className="chat-transcript">
      {shown.map((message, i) => {
        const isEditableSlot = (canActOnLast && i === lastIndex) || (canEditPriorUser && i === lastIndex - 1);
        const isEditing = isEditableSlot && editingId === message.id;
        const ttsTrack =
          message.role === 'assistant'
            ? tts?.characterAvailable
              ? tts.characterTrack
              : 'off'
            : message.role === 'user'
              ? tts?.personaAvailable
                ? tts.personaTrack
                : 'off'
              : 'off';
        // A directions-only line has no words to speak.
        const showTts = Boolean(tts && ttsTrack !== 'off' && editingId !== message.id && message.content.trim());
        const showVariantNav =
          !isEditing && canActOnLast && i === lastIndex && message.role === 'assistant' && !isGreeting;
        const showEdit =
          !isEditing &&
          ((canActOnLast && i === lastIndex && message.role === 'assistant' && !isGreeting) ||
            (isUnansweredUser && i === lastIndex) ||
            (canEditPriorUser && i === lastIndex - 1));
        const showDelete = !isEditing && canActOnLast && i === lastIndex && !isGreeting;
        // Available on every real reply, not just the last -- unlike edit/delete/redo, browsing
        // what fed an older reply is just as useful once the conversation has moved on from it.
        const showSources = !isEditing && message.role === 'assistant' && !!message.model;
        // A directions-only line has nothing to branch from by itself, but the branch keeps it.
        const showBranch = !isEditing && !isGenerating && !!onBranchFrom;
        const showFooter = showTts || showVariantNav || showEdit || showDelete || showSources || showBranch;
        return (
          <Bubble
            key={message.id}
            containerStyle={isEditing && editWidth ? { width: editWidth, maxWidth: editWidth } : undefined}
            role={message.role}
            name={nameFor(message)}
            avatar={avatarFor(message)}
            onAvatarCropSaved={refreshAvatarCrops}
            content={message.content}
            directions={message.role === 'user' ? message.directions : null}
            model={message.role === 'assistant' ? message.model : null}
            generationMs={message.role === 'assistant' ? message.generationMs : null}
            onViewPrompt={message.model ? () => onViewPrompt(message.id) : undefined}
            isEditing={isEditing}
            editDraft={editDraft}
            onEditDraftChange={setEditDraft}
            showDirectionsField={isEditing && message.role === 'user'}
            allowEmptyText={isUnansweredUser && i === lastIndex}
            editDirectionsDraft={editDirectionsDraft}
            onEditDirectionsDraftChange={setEditDirectionsDraft}
            onSaveEdit={() => {
              if (i === lastIndex && message.role === 'user') {
                onEditUnansweredUser?.(message.id, editDraft, editDirectionsDraft);
              } else if (i === lastIndex) onEditLast(editDraft);
              else onEditPrior(message.id, editDraft, editDirectionsDraft);
              setEditingId(null);
              setEditWidth(null);
            }}
            onCancelEdit={() => {
              setEditingId(null);
              setEditWidth(null);
            }}
          >
            {showFooter && (
              <div className="chat-message-footer">
                {showVariantNav && (
                  <VariantNav
                    variants={variants}
                    selectedId={message.selectedVariantId}
                    onSelect={onSelectVariant}
                    onRegenerate={onRegenerate}
                    onToggleStar={onToggleVariantStar}
                  />
                )}
                {showTts && tts && (
                  <MessageTtsControls
                    trackMode={ttsTrack}
                    hasAudio={Boolean(ttsPathForMessage(message, variants))}
                    active={
                      tts.activeMessageId === message.id &&
                      tts.activeVariantId === (message.selectedVariantId ?? null)
                    }
                    generating={tts.generating}
                    playing={tts.playing}
                    paused={tts.paused}
                    analyser={tts.analyser}
                    speakerName={nameFor(message)}
                    onPlay={() => tts.onPlay(message)}
                    onPause={tts.onPause}
                    onGenerate={() => tts.onGenerate(message)}
                  />
                )}
                {showEdit && (
                  <button
                    type="button"
                    className="chat-variant-btn chat-message-edit"
                    onClick={(e) => startEdit(e, message)}
                    title={
                      i !== lastIndex
                        ? 'Edit this message and regenerate the reply to it'
                        : message.role === 'user'
                          ? 'Edit this message'
                          : 'Edit this response'
                    }
                    aria-label={
                      i !== lastIndex
                        ? 'Edit this message and regenerate the reply to it'
                        : message.role === 'user'
                          ? 'Edit this message'
                          : 'Edit this response'
                    }
                  >
                    ✏️
                  </button>
                )}
                {showBranch && (
                  <button
                    type="button"
                    className="chat-variant-btn chat-message-branch"
                    onClick={() => onBranchFrom?.(message.id)}
                    title="Branch from here: start a new chat with everything up to this message"
                    aria-label="Branch from here: start a new chat with everything up to this message"
                  >
                    🌿 Branch
                  </button>
                )}
                {showDelete && (
                  <button
                    type="button"
                    className="chat-variant-btn chat-message-delete"
                    onClick={onDeleteLast}
                    title="Delete this message"
                    aria-label="Delete this message"
                  >
                    🗑️
                  </button>
                )}
                {showSources && (
                  <button
                    type="button"
                    className={`chat-variant-btn chat-message-sources-toggle${sourcesOpenId === message.id ? ' chat-message-sources-toggle-open' : ''}`}
                    onClick={() => toggleSources(message.id)}
                    title="Show lore and memories used for this reply"
                    aria-label="Show lore and memories used for this reply"
                    aria-expanded={sourcesOpenId === message.id}
                  >
                    📚 Sources
                  </button>
                )}
              </div>
            )}
            {showSources && sourcesOpenId === message.id && (
              <SourcesPanel debug={sourcesCache[message.id]} />
            )}
          </Bubble>
        );
      })}
      {streamingText ? (
        <Bubble
          role="assistant"
          name={characterName}
          avatar={characterAvatar}
          onAvatarCropSaved={refreshAvatarCrops}
          content={streamingText}
          streaming
          waitStartedAt={waitStartedAt}
        />
      ) : (
        isGenerating && (
          <TypingIndicator
            name={typingAs === 'persona' ? personaName : characterName}
            avatar={typingAs === 'persona' ? personaAvatar : characterAvatar}
            side={typingAs === 'persona' ? 'user' : 'assistant'}
            onAvatarCropSaved={refreshAvatarCrops}
            waitStartedAt={waitStartedAt}
          />
        )
      )}
      {onContinue &&
        canActOnLast &&
        shown[lastIndex]?.role === 'assistant' &&
        !isGenerating &&
        !streamingText && (
          <div className="chat-continue-row">
            {continueOptions.map((option) => (
              <button
                key={option.id}
                type="button"
                className="chat-continue-cta"
                onClick={() => onContinue(option.id)}
                title={`Have ${option.name} take another turn on their own, without a reply from you`}
              >
                Continue as {option.name}
              </button>
            ))}
          </div>
        )}
      {onReply &&
        isUnansweredUser &&
        !isGenerating &&
        !streamingText && (
          <div className="chat-continue-row">
            {continueOptions.map((option) => (
              <button
                key={option.id}
                type="button"
                className="chat-continue-cta"
                onClick={() => onReply(option.id)}
                title={`Generate ${option.name}'s missing reply to this message`}
              >
                Reply as {option.name}
              </button>
            ))}
          </div>
        )}
      <div ref={bottom} />
    </div>
  );
}

/** Shown between sending a message and the first token arriving, so a slow model start (lore
 * scanning, memory retrieval, the request round-trip) doesn't read as the app having hung --
 * the blinking caret on the streaming bubble covers the same worry once tokens are flowing. */
function TypingIndicator({
  name,
  avatar,
  side,
  onAvatarCropSaved,
  waitStartedAt,
}: {
  name: string;
  avatar: AvatarInfo;
  side: 'assistant' | 'user';
  onAvatarCropSaved?: () => void;
  waitStartedAt: number | null;
}) {
  return (
    <div className={`chat-bubble chat-bubble-${side} chat-bubble-typing`}>
      <BubbleAvatarPanel avatar={avatar} name={name} onCropSaved={onAvatarCropSaved} />
      <div className="chat-bubble-content">
        <div className="chat-bubble-name">{name}</div>
        <div className="chat-typing-row">
          <div className="chat-typing-dots" aria-label={`${name} is typing`}>
            <span />
            <span />
            <span />
          </div>
          <ElapsedSeconds startedAt={waitStartedAt} />
        </div>
      </div>
    </div>
  );
}

/** Whole seconds since `startedAt`, ticking while a reply is awaited -- the same span the
 * eventual per-reply generation time records. Renders nothing until the start is known. */
function ElapsedSeconds({ startedAt }: { startedAt: number | null }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (startedAt == null) return;
    setNow(Date.now());
    const interval = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(interval);
  }, [startedAt]);
  if (startedAt == null) return null;
  const seconds = Math.max(0, Math.floor((now - startedAt) / 1000));
  return (
    <span className="chat-wait-elapsed" title="Time spent waiting for this reply">
      {seconds}s
    </span>
  );
}

/**
 * Redo controls for the last assistant message: step between existing variants, and generate
 * another one. Nothing here touches the database directly -- picking a variant or regenerating
 * only changes which reply is *shown*. It isn't folded into the model's context or mined for
 * memories until the next message is sent, whichever one is showing at that point.
 */
function VariantNav({
  variants,
  selectedId,
  onSelect,
  onRegenerate,
  onToggleStar,
}: {
  variants: MessageVariant[];
  selectedId: string | null;
  onSelect: (variantId: string) => void;
  onRegenerate: () => void;
  onToggleStar: (variantId: string, starred: boolean) => void;
}) {
  const index = Math.max(
    0,
    variants.findIndex((v) => v.id === selectedId)
  );
  const selected = variants[index] as MessageVariant | undefined;
  const starredVariants = variants.filter((v) => v.starred);

  const step = (delta: number) => {
    const next = variants[(index + delta + variants.length) % variants.length];
    if (next) onSelect(next.id);
  };

  return (
    <div className="chat-variant-nav">
      {/* Always the first child so it never shifts position -- the nav-group after it only
          renders when there's more than one variant, so this button alone occupies the left
          edge whether or not that group is showing. */}
      <button
        type="button"
        className="chat-variant-btn chat-variant-redo"
        onClick={onRegenerate}
        title="Redo response"
        aria-label="Redo response"
      >
        ↻
      </button>
      {selected && (
        <button
          type="button"
          className={`chat-variant-btn chat-variant-star-btn${selected.starred ? ' chat-variant-star-btn-active' : ''}`}
          onClick={() => onToggleStar(selected.id, !selected.starred)}
          title={selected.starred ? 'Unstar this response' : 'Star this response'}
          aria-label={selected.starred ? 'Unstar this response' : 'Star this response'}
          aria-pressed={selected.starred}
        >
          {selected.starred ? '★' : '☆'}
        </button>
      )}
      {variants.length > 1 && (
        <div className="chat-variant-nav-group">
          <button type="button" className="chat-variant-btn" onClick={() => step(-1)} aria-label="Previous response">
            ‹
          </button>
          <span className="chat-variant-count">
            {index + 1}/{variants.length}
          </span>
          <button type="button" className="chat-variant-btn" onClick={() => step(1)} aria-label="Next response">
            ›
          </button>
        </div>
      )}
      {starredVariants.length > 0 && (
        <div className="chat-variant-star-chips">
          {starredVariants.map((v) => (
            <button
              key={v.id}
              type="button"
              className={`chat-variant-star-chip${v.id === selectedId ? ' chat-variant-star-chip-active' : ''}`}
              onClick={() => onSelect(v.id)}
              title="Jump to this starred response"
            >
              ★ {variants.findIndex((x) => x.id === v.id) + 1}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * Condensed view of what fed one reply -- selected lore entries and memories only, reusing
 * chat:getMessageDebug's already-computed payload rather than a new IPC call or re-derivation.
 * Deliberately omits rejected entries and the lore scan window (DebugConsole's full Lore/
 * Memories sections still own that detail); this is a quick "why did it say that" glance, not
 * a diagnostic tool.
 */
function SourcesPanel({ debug }: { debug: ChatDebugInfo | null | undefined }) {
  if (debug === undefined) {
    return <div className="chat-sources-panel chat-sources-empty text-muted">Loading…</div>;
  }
  if (debug === null) {
    return <div className="chat-sources-panel chat-sources-empty text-muted">No prompt data recorded for this reply.</div>;
  }

  const loreSelected = debug.lore?.selected ?? [];
  const scoredMemories = debug.retrieval?.selected ?? null;
  const memoryTexts = debug.memories;
  const hasLore = loreSelected.length > 0;
  const hasMemories = (scoredMemories ?? memoryTexts).length > 0;

  if (!hasLore && !hasMemories) {
    return <div className="chat-sources-panel chat-sources-empty text-muted">No lore or memories were used for this reply.</div>;
  }

  return (
    <div className="chat-sources-panel">
      {hasLore && (
        <div className="chat-sources-group">
          <span className="chat-sources-group-title">Lore</span>
          <ul>
            {loreSelected.map((entry) => (
              <li key={entry.entryId}>
                {entry.title} <span className="text-muted">({entry.lorebookName})</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {hasMemories && (
        <div className="chat-sources-group">
          <span className="chat-sources-group-title">Memories</span>
          <ul>
            {scoredMemories
              ? scoredMemories.map((entry) => <li key={entry.memory.id}>{entry.memory.content}</li>)
              : memoryTexts.map((content, index) => <li key={index}>{content}</li>)}
          </ul>
        </div>
      )}
    </div>
  );
}

function Bubble({
  role,
  name,
  avatar,
  onAvatarCropSaved,
  content,
  directions,
  streaming = false,
  waitStartedAt = null,
  model,
  generationMs,
  onViewPrompt,
  isEditing = false,
  editDraft = '',
  onEditDraftChange,
  showDirectionsField = false,
  allowEmptyText = false,
  editDirectionsDraft = '',
  onEditDirectionsDraftChange,
  onSaveEdit,
  onCancelEdit,
  containerStyle,
  children,
}: {
  role: string;
  name: string;
  avatar: AvatarInfo;
  onAvatarCropSaved?: () => void;
  content: string;
  /** Per-turn scene directions stored on this user message, if any -- null for assistant/system
   * messages and for a user message with none attached. Shown as its own section, separate from
   * the message content it accompanied. */
  directions?: string | null;
  streaming?: boolean;
  /** While streaming: when the wait for this reply began, for the live seconds label under it. */
  waitStartedAt?: number | null;
  /** Shown in a hover tooltip below the bubble. Undefined/null for user messages and for an
   * assistant message that predates this column -- nothing to report either way. */
  model?: string | null;
  /** How long this reply took to generate, in milliseconds. Same nullability as `model` --
   * shown alongside it in the hover info. */
  generationMs?: number | null;
  /** Present only when there's logged prompt data to show -- see `model`. */
  onViewPrompt?: () => void;
  /** Swaps the formatted content for an editable textarea -- see MessageList's editingId. */
  isEditing?: boolean;
  editDraft?: string;
  onEditDraftChange?: (value: string) => void;
  /** Only true for the one editable prior-user-message slot -- the assistant edit slot never
   * shows a directions field, since directions belong to the user turn, not the reply. */
  showDirectionsField?: boolean;
  /** An unanswered user line may be saved with no text as long as it still has directions. */
  allowEmptyText?: boolean;
  editDirectionsDraft?: string;
  onEditDirectionsDraftChange?: (value: string) => void;
  onSaveEdit?: () => void;
  onCancelEdit?: () => void;
  /** Freezes the bubble at its pre-edit width -- see editWidth. */
  containerStyle?: React.CSSProperties;
  children?: ReactNode;
}) {
  // Plain text, not the rendered FormattedContent HTML -- the transcript's own content is
  // already the "full formatted message" (italics/bold as *asterisks*, same as what's stored
  // and what goes to the model), so copying it verbatim is what pastes usably elsewhere.
  const [copied, setCopied] = useState(false);
  const copyTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleCopy = () => {
    void navigator.clipboard.writeText(content).then(() => {
      setCopied(true);
      if (copyTimeout.current) clearTimeout(copyTimeout.current);
      copyTimeout.current = setTimeout(() => setCopied(false), 1500);
    });
  };

  return (
    <div className={`chat-bubble chat-bubble-${role}${streaming ? ' chat-bubble-streaming' : ''}`} style={containerStyle}>
      <BubbleAvatarPanel avatar={avatar} name={name} onCropSaved={onAvatarCropSaved} />
      <div className="chat-bubble-content">
        <div className="chat-bubble-name-row">
          <div className="chat-bubble-name">{name}</div>
          {!streaming && (
            <button
              type="button"
              className="chat-bubble-copy"
              onClick={handleCopy}
              title={copied ? 'Copied!' : 'Copy message'}
            >
              {copied ? '✅' : '📋'}
            </button>
          )}
        </div>
        {isEditing ? (
          <div className="chat-bubble-edit">
            <LimitedTextarea
              className="chat-bubble-edit-textarea"
              limit={FIELD_LIMITS.chatMessage}
              compactCount
              value={editDraft}
              onChange={(e) => onEditDraftChange?.(e.target.value)}
              autoFocus
            />
            {showDirectionsField && (
              <div className="chat-bubble-edit-directions">
                <label className="chat-bubble-edit-directions-label">Scene directions</label>
                <LimitedTextarea
                  className="chat-bubble-edit-textarea"
                  limit={FIELD_LIMITS.directions}
                  compactCount
                  value={editDirectionsDraft}
                  onChange={(e) => onEditDirectionsDraftChange?.(e.target.value)}
                  placeholder="No directions"
                />
              </div>
            )}
            <div className="chat-bubble-edit-actions">
              <button
                type="button"
                className="btn btn-primary"
                disabled={!editDraft.trim() && !(allowEmptyText && editDirectionsDraft.trim())}
                onClick={onSaveEdit}
              >
                Save
              </button>
              <button type="button" className="btn" onClick={onCancelEdit}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          <div className="chat-bubble-body">
            <FormattedContent text={content} />
            {streaming && <span className="chat-caret" aria-hidden="true" />}
            {role === 'user' && directions?.trim() && (
              <div className="chat-bubble-directions" title="Scene directions sent with this message">
                <span className="chat-bubble-directions-label">Directions</span>
                <FormattedContent text={directions} />
              </div>
            )}
          </div>
        )}
        {children}
        {streaming && (
          <div className="chat-wait-row">
            <ElapsedSeconds startedAt={waitStartedAt} />
          </div>
        )}
        {model && (
          <div className="chat-bubble-hover-info">
            <span>Model: {model}</span>
            {generationMs != null && <span>{formatResponseTime(generationMs)}</span>}
            {onViewPrompt && (
              <button type="button" className="chat-bubble-hover-link" onClick={onViewPrompt}>
                View prompt
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** The avatar fused into the bubble as a full-height image panel, not a separate circle beside
 * it -- an image when the gallery has one, otherwise a colored panel with the name's first
 * letter (same idea as Slack/Discord's default initials). Clicking a real image opens the
 * full-size lightbox. */
function BubbleAvatarPanel({
  avatar,
  name,
  onCropSaved,
}: {
  avatar: AvatarInfo;
  name: string;
  onCropSaved?: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  if (!avatar.url || !avatar.imageId) {
    return (
      <span className="chat-bubble-avatar-panel-fallback" aria-hidden="true">
        {name.trim().charAt(0).toUpperCase() || '?'}
      </span>
    );
  }
  return (
    <span className="chat-bubble-avatar-wrap">
      <CroppableImage
        src={avatar.url}
        alt={name}
        imageId={avatar.imageId}
        imageOwner={avatar.imageOwner}
        location="chatAvatar"
        crop={avatar.crop}
        onClick={() => setExpanded(true)}
        onCropSaved={onCropSaved}
      />
      {expanded && <ImageLightbox url={avatar.url} onClose={() => setExpanded(false)} />}
    </span>
  );
}
