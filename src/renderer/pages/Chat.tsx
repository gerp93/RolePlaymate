import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { Character } from '../../shared/types/character';
import { Conversation, ConversationListItem, ImageMode } from '../../shared/types/conversation';
import { CharacterImage } from '../../shared/types/characterImage';
import { Scenario, ScenarioImage } from '../../shared/types/scenario';
import { GroupWithMembers } from '../../shared/types/group';
import { useChatSession } from '../hooks/useChatSession';
import { Message, ttsPathForMessage } from '../../shared/types/message';
import { unlockSpeechPlayback, useTtsPlayback } from '../hooks/useTtsPlayback';
import { useImageCrops } from '../hooks/useImageCrops';
import { CharacterTtsVoice } from '../../shared/types/tts';
import { voicesMatch } from '../../shared/utils/ttsSegments';
import { useSecurity } from '../context/SecurityContext';
import MessageList from '../components/chat/MessageList';
import Composer from '../components/chat/Composer';
import MessagePromptDialog from '../components/chat/MessagePromptDialog';
import ImageGenDialog from '../components/chat/ImageGenDialog';
import ChatRightSidebar, { RightSidebarTab } from '../components/chat/ChatRightSidebar';
import ChatSettingsPanel from '../components/chat/ChatSettingsPanel';
import AutomationPanel from '../components/chat/AutomationPanel';
import AutomationLock from '../components/chat/AutomationLock';
import AutomationProgress from '../components/chat/AutomationProgress';
import SceneSuggestionBanner from '../components/chat/SceneSuggestionBanner';
import { useSpeedTestRunning } from '../hooks/useSpeedTestRunning';
import { useAutomation } from '../hooks/useAutomation';
import { useChatTimer } from '../hooks/useChatTimer';
import ChatTimer from '../components/chat/ChatTimer';
import ImagePickerSelect from '../components/chat/ImagePickerSelect';
import ConversationMenu from '../components/chat/ConversationMenu';
import { nextGroupSpeaker } from '../../shared/utils/groupSpeaker';
import GroupRosterBar from '../components/chat/GroupRosterBar';
import RespondAsPicker from '../components/chat/RespondAsPicker';
import CroppableImage from '../components/CroppableImage';
import ChatStartScreen, { startScreenPortraitUrl, startScreenPortraitImage } from '../components/chat/ChatStartScreen';
import StartScreenPicker from '../components/chat/StartScreenPicker';
import { buildModelPickerOptions, buildPersonaPickerOptions } from '../utils/chatPickerOptions';
import { ChatDebugInfo } from '../../shared/types/chat';
import { setLastConversationId, clearLastConversationId, getLastConversationId } from '../utils/lastConversation';
import {
  clearSessionActiveConversationId,
  getSessionActiveConversationId,
  setSessionActiveConversationId,
} from '../utils/chatSession';
import { ChatFontSize, getStoredChatFontSize, saveChatFontSize } from '../utils/chatFontSize';
import { resolveMarginImage } from '../utils/avatarImage';
import { toImageUrl } from '../utils/imageUrl';
import { OllamaModelInfo } from '../../shared/types/ollama';
import { isEmbeddingModel } from '../../shared/embeddingModel';
import ChatOllamaSetup from '../components/chat/ChatOllamaSetup';
import EmbeddingModelMissingPrompt from '../components/chat/EmbeddingModelMissingPrompt';
import OllamaSetupLoading from '../components/chat/OllamaSetupLoading';
import '../components/chat/Chat.css';

type ModelState =
  | { status: 'loading' }
  | { status: 'ready'; models: OllamaModelInfo[] }
  | { status: 'unavailable'; message: string };

function formatConversationListDate(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };
  if (date.getFullYear() !== now.getFullYear()) {
    options.year = 'numeric';
  }
  return date.toLocaleDateString(undefined, options);
}

function CastDescription({ text }: { text: string | null | undefined }) {
  const trimmed = text?.trim();
  if (!trimmed) return null;
  return (
    <span className="chat-cast-subtext text-muted" title={trimmed}>
      {trimmed}
    </span>
  );
}

/** Sidebar only lists conversations past the greeting-only draft stage. */
function isCommittedSidebarConversation(c: ConversationListItem): boolean {
  return c.messageCount > 1 || c.userMessageCount > 0;
}

const SHOW_PORTRAITS_KEY = 'roleplaymate-chat-show-portraits';
const SIDEBAR_COLLAPSED_KEY = 'roleplaymate-chat-sidebar-collapsed';
const SHOW_TIMER_KEY = 'roleplaymate-chat-show-timer';
/** Matches `@container chat-main (max-width: 1000px)` in Chat.css — below this the
 *  side portrait columns don't fit. The Settings-tab Portraits dropdown stays visible but disabled. */
const PORTRAITS_MIN_MAIN_WIDTH = 1000;

function ConversationsRevealIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2z"
      />
    </svg>
  );
}

function SettingsRevealIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M19.14 12.94c.04-.31.06-.63.06-.94s-.02-.63-.06-.94l2.03-1.58a.5.5 0 0 0 .12-.64l-1.92-3.32a.49.49 0 0 0-.6-.22l-2.39.96c-.5-.4-1.04-.72-1.62-.94l-.36-2.54a.49.49 0 0 0-.48-.42h-3.84a.49.49 0 0 0-.48.42l-.36 2.54c-.58.22-1.12.54-1.62.94l-2.39-.96a.49.49 0 0 0-.6.22L2.74 8.84a.5.5 0 0 0 .12.64l2.03 1.58c-.04.31-.06.63-.06.94s.02.63.06.94L2.86 14.52a.5.5 0 0 0-.12.64l1.92 3.32c.14.22.4.31.6.22l2.39-.96c.5.4 1.04.72 1.62.94l.36 2.54c.05.24.25.42.48.42h3.84c.24 0 .43-.18.48-.42l.36-2.54c.58-.22 1.12-.54 1.62-.94l2.39.96c.22.09.46 0 .6-.22l1.92-3.32a.5.5 0 0 0-.12-.64l-2.03-1.58zM12 15.6A3.6 3.6 0 1 1 12 8.4a3.6 3.6 0 0 1 0 7.2z"
      />
    </svg>
  );
}

function getStoredBoolean(key: string): boolean {
  try {
    return localStorage.getItem(key) === 'true';
  } catch {
    return false;
  }
}

/** On unless the user has switched it off. */
function getStoredBooleanDefaultOn(key: string): boolean {
  try {
    return localStorage.getItem(key) !== 'false';
  } catch {
    return true;
  }
}

function saveBoolean(key: string, value: boolean): void {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // localStorage not available
  }
}

export default function Chat() {
  const { conversationId } = useParams<{ conversationId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { hiddenUnlocked } = useSecurity();
  // Set by CharacterList's "Chat Now" -- consumed once by the start-screen effect below,
  // which preselects this character instead of resuming whatever conversation was active.
  const presetCharacterIdRef = useRef((location.state as { presetCharacterId?: string } | null)?.presetCharacterId ?? null);

  const [characters, setCharacters] = useState<Character[]>([]);
  // The character the user plays is a character like any other (personas were merged into characters),
  // so the "You play" list is the same library; `personaId` below still names that role.
  const personas = characters;
  const [conversations, setConversations] = useState<ConversationListItem[]>([]);
  const [modelState, setModelState] = useState<ModelState>({ status: 'loading' });
  // Models unchecked from "In Chat" on the Model Tuning page -- excluded from the dropdown
  // below, though a conversation already using one keeps working (see modelOptions).
  const [disabledModels, setDisabledModels] = useState<Set<string>>(new Set());

  // In a group conversation `characterId` is whoever speaks next (see the speaker effect below), so
  // every send/continue path keeps working unchanged; `groupId` says it is a group at all. On the
  // start screen the two are exclusive -- picking a group clears the character and vice versa.
  const [characterId, setCharacterId] = useState('');
  const [imageGenOpen, setImageGenOpen] = useState(false);
  const [groupId, setGroupId] = useState('');
  // "Respond as": a library character who writes the next reply instead of this conversation's
  // own. One-shot -- cleared once that send/continue goes out. '' means the usual character.
  const [respondAsId, setRespondAsId] = useState('');
  useEffect(() => {
    setRespondAsId('');
  }, [conversationId]);
  // Guests pinned by hand to the "Respond as" row, per conversation (a per-viewer convenience, so
  // localStorage rather than the database). Guests who have spoken in the chat show regardless.
  const pinStorageKey = `respondAsPins:${conversationId ?? 'new'}`;
  const [pinnedGuestIds, setPinnedGuestIds] = useState<string[]>([]);
  useEffect(() => {
    try {
      const stored = JSON.parse(localStorage.getItem(pinStorageKey) ?? '[]');
      setPinnedGuestIds(Array.isArray(stored) ? stored.filter((id): id is string => typeof id === 'string') : []);
    } catch {
      setPinnedGuestIds([]);
    }
  }, [pinStorageKey]);
  const savePinnedGuests = useCallback(
    (update: (current: string[]) => string[]) => {
      setPinnedGuestIds((current) => {
        const next = update(current);
        try {
          localStorage.setItem(pinStorageKey, JSON.stringify(next));
        } catch {
          // Pins just won't outlive the page.
        }
        return next;
      });
    },
    [pinStorageKey]
  );
  const [groups, setGroups] = useState<GroupWithMembers[]>([]);
  const [personaId, setPersonaId] = useState('');
  const [scenarioId, setScenarioId] = useState('');
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [characterImages, setCharacterImages] = useState<CharacterImage[]>([]);
  const [personaImages, setPersonaImages] = useState<CharacterImage[]>([]);
  const [scenarioImages, setScenarioImages] = useState<ScenarioImage[]>([]);
  // World Book names for the start screen's "which lore is this character/persona tapped
  // into" hint -- only the selected one is ever fetched, not the whole library (see
  // ChatStartScreen/chatPickerOptions).
  const [characterWorldBooks, setCharacterWorldBooks] = useState<string[]>([]);
  const [personaWorldBooks, setPersonaWorldBooks] = useState<string[]>([]);
  // Every image any of the margin/start-screen portraits could show -- fetched once as a flat
  // set rather than only whichever's currently displayed, so carousel mode and the static
  // picker don't need a refetch on every tick/switch.
  const { crops: portraitCrops, refresh: refreshPortraitCrops } = useImageCrops(
    [...characterImages, ...scenarioImages, ...personaImages].map((image) => image.id)
  );
  const [startCharacterCovers, setStartCharacterCovers] = useState<Record<string, CharacterImage[]>>({});
    const [startScenarioCoverUrls, setStartScenarioCoverUrls] = useState<Record<string, string | null>>({});
  const [characterImageMode, setCharacterImageMode] = useState<ImageMode>('carousel');
  const [characterImageId, setCharacterImageId] = useState<string | null>(null);
  const [scenarioImageId, setScenarioImageId] = useState<string | null>(null);
  const [userImageMode, setPersonaImageMode] = useState<ImageMode>('carousel');
  const [userImageId, setPersonaImageId] = useState<string | null>(null);
  const [carouselTick, setCarouselTick] = useState(0);
  const [fontSize, setFontSize] = useState<ChatFontSize>(() => getStoredChatFontSize());
  const [showPortraits, setShowPortraits] = useState(() => getStoredBoolean(SHOW_PORTRAITS_KEY));
  const [portraitsTooNarrow, setPortraitsTooNarrow] = useState(false);
  const [showTimer, setShowTimer] = useState(() => getStoredBooleanDefaultOn(SHOW_TIMER_KEY));
  // Tracked for every open conversation whether or not the timer is shown.
  const chatTimer = useChatTimer(conversationId);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => getStoredBoolean(SIDEBAR_COLLAPSED_KEY));
  const [model, setModel] = useState('');
  const [samplers, setSamplers] = useState({ temperature: 0.7, maxTokens: 256 });
  // This model's tuned defaults (Model Tuning settings page), kept separately from `samplers`
  // so a manual tweak doesn't overwrite what "reset" should go back to.
  const [defaultSamplers, setDefaultSamplers] = useState({ temperature: 0.7, maxTokens: 256 });
  const [rightSidebarOpen, setRightSidebarOpen] = useState(false);
  const [rightSidebarTab, setRightSidebarTab] = useState<RightSidebarTab>('settings');
  const [promptDialogOpen, setPromptDialogOpen] = useState(false);
  const [promptDialogDebug, setPromptDialogDebug] = useState<ChatDebugInfo | null>(null);
  const [promptDialogLoading, setPromptDialogLoading] = useState(false);
  // Owned here rather than inside Composer so switching personas mid-conversation can
  // prepopulate a stock scene note without reaching into the composer's internals.
  const [directions, setDirections] = useState('');
  const [directionsOpen, setDirectionsOpen] = useState(false);
  const [keepForever, setKeepForever] = useState(false);
  // Where the story is now (shown to the model every turn), and a proposed replacement the latest
  // reply suggested -- see chatSession.checkScene.
  const [sceneNote, setSceneNote] = useState('');
  // Each speaker's persistent mood (character id -> text), shown to the model on that speaker's replies.
  const [moods, setMoods] = useState<Record<string, string>>({});
  // Group chats: the member locked to answer every turn (null = take turns).
  const [lockedSpeakerId, setLockedSpeakerId] = useState<string | null>(null);
  const lockedSpeakerIdRef = useRef<string | null>(null);
  lockedSpeakerIdRef.current = lockedSpeakerId;
  const [sceneSuggestion, setSceneSuggestion] = useState<{
    conversationId: string;
    messageId: string;
    suggestion: string;
  } | null>(null);
  const [sceneSuggestionsOn, setSceneSuggestionsOnState] = useState(true);

  // Reloads the composer's Temperature/Max Tokens sliders to whatever this model's tuned
  // defaults are (Model Tuning settings page) every time the selected model changes -- same
  // convention a generation preset switch uses elsewhere: pick a new model, get its starting
  // point, then nudge from there if you want. A manual tweak lasts until the model changes
  // again, not until the conversation does.
  useEffect(() => {
    if (!model) return;
    let cancelled = false;
    void window.electronAPI.modelTuning.getEffective(model).then((effective) => {
      if (!cancelled) {
        const next = { temperature: effective.temperature, maxTokens: effective.maxTokens };
        setSamplers(next);
        setDefaultSamplers(next);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [model]);

  const handleViewPrompt = useCallback(async (messageId: string) => {
    setPromptDialogOpen(true);
    setPromptDialogDebug(null);
    setPromptDialogLoading(true);
    try {
      setPromptDialogDebug(await window.electronAPI.chat.getMessageDebug(messageId));
    } finally {
      setPromptDialogLoading(false);
    }
  }, []);

  const tts = useTtsPlayback();
  const portraitsObserverRef = useRef<ResizeObserver | null>(null);
  const chatMainRef = useCallback((el: HTMLElement | null) => {
    portraitsObserverRef.current?.disconnect();
    portraitsObserverRef.current = null;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? el.clientWidth;
      setPortraitsTooNarrow(width <= PORTRAITS_MIN_MAIN_WIDTH);
    });
    observer.observe(el);
    portraitsObserverRef.current = observer;
  }, []);
  const ttsCharacterVoiceRef = useRef<CharacterTtsVoice | null>(null);
  // Which voice speaks a given reply: its own speaker's in a group, the one character's otherwise.
  // A ref because useChatSession's onReplyFinished closes over the first render's callbacks.
  const ttsVoiceForMessageRef = useRef<(message: Message) => CharacterTtsVoice | null>(() => null);
  const ttsPersonaVoiceRef = useRef<CharacterTtsVoice | null>(null);
  const ttsNarratorVoiceRef = useRef<CharacterTtsVoice | null>(null);
  const ttsCharacterTrackRef = useRef(tts.characterTrack);
  const ttsPersonaTrackRef = useRef(tts.personaTrack);
  const ttsReadingModeRef = useRef(tts.readingMode);
  const ttsPersonaReadingModeRef = useRef(tts.personaReadingMode);
  ttsCharacterTrackRef.current = tts.characterTrack;
  ttsPersonaTrackRef.current = tts.personaTrack;
  ttsReadingModeRef.current = tts.readingMode;
  ttsPersonaReadingModeRef.current = tts.personaReadingMode;
  const [narratorVoice, setNarratorVoice] = useState<CharacterTtsVoice | null>(null);

  useEffect(() => {
    void window.electronAPI.narratorVoice.get().then(setNarratorVoice);
  }, []);

  useEffect(() => {
    function onFocus() {
      void window.electronAPI.narratorVoice.get().then(setNarratorVoice);
    }
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  // Global reply-style toggles (Chat Settings) -- not per-conversation, so they can be flipped
  // live and compared against the same chat rather than needing a fresh conversation per test.
  const [conciseReplies, setConciseRepliesState] = useState(false);
  const [narrationPov, setNarrationPovState] = useState<'first' | 'third' | null>(null);

  useEffect(() => {
    void window.electronAPI.chatStyle.getConcise().then(setConciseRepliesState);
    void window.electronAPI.chatStyle.getPov().then(setNarrationPovState);
  }, []);

  const handleConciseRepliesChange = (value: boolean) => {
    setConciseRepliesState(value);
    void window.electronAPI.chatStyle.setConcise(value);
  };

  const handleNarrationPovChange = (value: 'first' | 'third' | null) => {
    setNarrationPovState(value);
    void window.electronAPI.chatStyle.setPov(value);
  };

  const session = useChatSession(conversationId ?? null, {
    onUserMessage: (message) => {
      if (ttsPersonaTrackRef.current !== 'auto') return;
      tts.speak(
        message.content,
        {
          speakerVoice: ttsPersonaVoiceRef.current,
          narratorVoice: ttsNarratorVoiceRef.current,
        },
        {
          readingMode: ttsPersonaReadingModeRef.current,
          persist: { messageId: message.id, variantId: null },
        }
      );
    },
    onUserPersisted: (message, optimisticId) => {
      void tts.rebindPersistedAudio(optimisticId, message.id);
    },
    onReplyFinished: (message) => {
      if (ttsCharacterTrackRef.current !== 'auto') return;
      tts.speak(
        message.content,
        {
          speakerVoice: ttsVoiceForMessageRef.current(message),
          narratorVoice: ttsNarratorVoiceRef.current,
        },
        {
          readingMode: ttsReadingModeRef.current,
          persist: { messageId: message.id, variantId: message.selectedVariantId },
        }
      );
    },
  });

  useEffect(() => {
    tts.setOnAudioSaved((messageId, path, variantId) => session.patchTtsAudio(messageId, path, variantId));
  }, [session.patchTtsAudio, tts.setOnAudioSaved]);

  // Automated runs live in the main process; this only mirrors them and reloads what a run wrote.
  const automation = useAutomation(conversationId ?? null, () => void session.syncFromStore());
  // While a speed test runs the main process refuses chat replies (nothing else may use the GPU).
  const speedTest = useSpeedTestRunning();

  const latestAssistantMessage = useMemo(() => {
    for (let i = session.messages.length - 1; i >= 0; i--) {
      const message = session.messages[i];
      if (message.role === 'assistant' && !message.id.startsWith('pending-')) {
        return message;
      }
    }
    return null;
  }, [session.messages]);

  // Greeting-only drafts stay out of the sidebar and off the Chat tab's return target.
  useEffect(() => {
    if (!conversationId || session.messages.length === 0) return;
    const greetingOnly =
      session.messages.length === 1 && session.messages[0]?.role === 'assistant';
    if (!greetingOnly) setLastConversationId(conversationId);
  }, [conversationId, session.messages]);

  const refreshConversations = useCallback(async () => {
    const all = await window.electronAPI.conversations.getAll();
    // Server filters greeting-only drafts; this matches that rule if main is stale.
    setConversations(all.filter(isCommittedSidebarConversation));
  }, []);

  const discardDraftConversation = useCallback(
    async (id: string) => {
      const { deleted } = await window.electronAPI.conversations.deleteDraft(id);
      if (deleted) {
        if (getLastConversationId() === id) clearLastConversationId();
        setConversations((prev) => prev.filter((c) => c.id !== id));
      }
    },
    []
  );

  const resetStartScreenSelections = useCallback(() => {
    setCharacterId('');
    setGroupId('');
    setPersonaId('');
    setScenarioId('');
    setModel('');
  }, []);

  const openNewChat = useCallback(() => {
    if (conversationId) void discardDraftConversation(conversationId);
    clearSessionActiveConversationId();
    resetStartScreenSelections();
    setSidebarCollapsed(true);
    saveBoolean(SIDEBAR_COLLAPSED_KEY, true);
    navigate('/chat');
  }, [conversationId, discardDraftConversation, resetStartScreenSelections, navigate]);

  const previousConversationIdRef = useRef<string | undefined>(conversationId);
  useEffect(() => {
    const previous = previousConversationIdRef.current;
    previousConversationIdRef.current = conversationId;
    if (previous && previous !== conversationId) {
      void discardDraftConversation(previous);
    }
  }, [conversationId, discardDraftConversation]);

  // Start screen only on first Chat visit this session. After any conversation has been
  // opened, returning to /chat (e.g. via the nav tab) resumes that conversation instead.
  useEffect(() => {
    if (conversationId) {
      setSessionActiveConversationId(conversationId);
      return;
    }

    if (presetCharacterIdRef.current) {
      const presetId = presetCharacterIdRef.current;
      presetCharacterIdRef.current = null;
      clearSessionActiveConversationId();
      resetStartScreenSelections();
      setCharacterId(presetId);
      setSidebarCollapsed(true);
      saveBoolean(SIDEBAR_COLLAPSED_KEY, true);
      return;
    }

    let cancelled = false;
    void (async () => {
      const sessionId = getSessionActiveConversationId();
      if (sessionId) {
        const conversation = await window.electronAPI.conversations.getById(sessionId);
        if (cancelled) return;
        if (conversation) {
          navigate(`/chat/${sessionId}`, { replace: true });
          return;
        }
        clearSessionActiveConversationId();
      }

      setSidebarCollapsed(true);
      saveBoolean(SIDEBAR_COLLAPSED_KEY, true);
    })();

    return () => {
      cancelled = true;
    };
  }, [conversationId, navigate, resetStartScreenSelections]);

  useEffect(() => {
    if (!conversationId && model && disabledModels.has(model)) {
      setModel('');
    }
  }, [conversationId, model, disabledModels]);

  const checkOllamaConnection = useCallback(async () => {
    const [result, tuningRows] = await Promise.all([
      window.electronAPI.ollama.listModelsDetailed(),
      window.electronAPI.modelTuning.getAll(),
    ]);
    const disabled = new Set(tuningRows.filter((r) => !r.enabled).map((r) => r.model));
    setDisabledModels(disabled);
    if (result.available) {
      setModelState({ status: 'ready', models: result.models });
      const firstEnabled = result.models.find((m) => !isEmbeddingModel(m) && !disabled.has(m.name));
      setModel((current) => current || firstEnabled?.name || result.models.find((m) => !isEmbeddingModel(m))?.name || '');
    } else {
      setModelState({ status: 'unavailable', message: result.message });
    }
  }, []);

  useEffect(() => {
    void (async () => {
      await window.electronAPI.conversations.purgeDrafts(conversationId ?? undefined);
      const [chars, groupList] = await Promise.all([
        window.electronAPI.characters.getAll(),
        window.electronAPI.groups.getAll(),
      ]);
      setCharacters(chars);
      setGroups(groupList);
      await refreshConversations();
      await checkOllamaConnection();
    })();
    // hiddenUnlocked: characters/personas/conversations already fetched under the previous
    // lock state hold ciphertext for anything hidden -- re-fetch on every lock/unlock so
    // content updates immediately instead of only after a manual reload.
  }, [refreshConversations, hiddenUnlocked, checkOllamaConnection, conversationId]);

  useEffect(() => {
    if (modelState.status !== 'unavailable') return;
    const interval = window.setInterval(() => {
      void checkOllamaConnection();
    }, 5000);
    return () => window.clearInterval(interval);
  }, [modelState.status, checkOllamaConnection]);

  // Opening an existing conversation adopts its character, persona, model, and avatar mode.
  useEffect(() => {
    if (!conversationId) return;
    void (async () => {
      const conversation = await window.electronAPI.conversations.getById(conversationId);
      if (!conversation) {
        if (getSessionActiveConversationId() === conversationId) {
          clearSessionActiveConversationId();
        }
        navigate('/chat');
        return;
      }
      if (conversation.characterId) setCharacterId(conversation.characterId);
      setGroupId(conversation.groupId ?? '');
      setPersonaId(conversation.userCharacterId ?? '');
      setScenarioId(conversation.scenarioId ?? '');
      setModel((current) => conversation.model || current);
      setCharacterImageMode(conversation.characterImageMode);
      setCharacterImageId(conversation.characterImageId);
      setScenarioImageId(conversation.scenarioImageId);
      setPersonaImageMode(conversation.userImageMode);
      setPersonaImageId(conversation.userImageId);
      setKeepForever(conversation.keepForever);
      setSceneNote(conversation.sceneNote ?? '');
      setMoods(conversation.moods ?? {});
      setLockedSpeakerId(conversation.lockedSpeakerId ?? null);
    })();
  }, [conversationId, navigate]);

  useEffect(() => {
    setKeepForever(false);
    setSceneNote('');
    setMoods({});
    setLockedSpeakerId(null);
    setSceneSuggestion(null);
    void window.electronAPI.retention.setActiveConversation(conversationId ?? null);
    return () => {
      void window.electronAPI.retention.setActiveConversation(null);
    };
  }, [conversationId]);

  useEffect(() => {
    return window.electronAPI.retention.onCleaned(({ deletedIds }) => {
      if (deletedIds.length === 0) return;
      void refreshConversations();
      const last = getLastConversationId();
      if (last && deletedIds.includes(last)) clearLastConversationId();
      if (conversationId && deletedIds.includes(conversationId)) {
        clearSessionActiveConversationId();
        navigate('/chat');
      }
    });
  }, [conversationId, navigate, refreshConversations]);

  // Loaded independently of the conversation-open effect above so a gallery also shows up
  // right after picking a character/persona for a brand-new (not yet created) conversation.
  useEffect(() => {
    if (!characterId) {
      setCharacterImages([]);
      return;
    }
    void window.electronAPI.characterImages.getByCharacter(characterId).then(setCharacterImages);
  }, [characterId]);

  useEffect(() => {
    if (!personaId) {
      setPersonaImages([]);
      return;
    }
    void window.electronAPI.characterImages.getByCharacter(personaId).then(setPersonaImages);
  }, [personaId]);

  useEffect(() => {
    if (!characterId) {
      setCharacterWorldBooks([]);
      return;
    }
    void window.electronAPI.lorebooks
      .getForCharacter(characterId)
      .then((books) => setCharacterWorldBooks(books.world.map((b) => b.name)));
  }, [characterId]);

  useEffect(() => {
    if (!personaId) {
      setPersonaWorldBooks([]);
      return;
    }
    void window.electronAPI.lorebooks
      .getForCharacter(personaId)
      .then((books) => setPersonaWorldBooks(books.world.map((b) => b.name)));
  }, [personaId]);

  // A character's (or, in a group chat, the group's) scenario list, loaded alongside its images --
  // same convention. Keyed on the group rather than the current speaker, which changes every turn.
  const scenarioOwnerKey = groupId ? `group:${groupId}` : characterId;
  useEffect(() => {
    if (groupId) {
      void window.electronAPI.scenarios.getByGroup(groupId).then(setScenarios);
      return;
    }
    if (!characterId) {
      setScenarios([]);
      return;
    }
    void window.electronAPI.scenarios.getByCharacter(characterId).then(setScenarios);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scenarioOwnerKey]);

  useEffect(() => {
    if (scenarioId) {
      void window.electronAPI.scenarioImages.getByScenario(scenarioId).then(setScenarioImages);
      return;
    }
    setScenarioImages([]);
  }, [scenarioId]);

  // Cover galleries for every visible library card -- feeds both the start screen and the
  // mid-conversation persona/model pickers (see personaPickerOptions below), which reuse the
  // same rich StartScreenPicker rather than a plain <select>. The per-selection image loads
  // elsewhere only cover the currently picked character/persona/scenario.
  useEffect(() => {
    let cancelled = false;
    void window.electronAPI.characterImages.getAllGroupedByCharacter().then((characterCovers) => {
      if (!cancelled) setStartCharacterCovers(characterCovers);
    });
    return () => {
      cancelled = true;
    };
  }, [conversationId, hiddenUnlocked]);

  useEffect(() => {
    if (conversationId || scenarios.length === 0) {
      setStartScenarioCoverUrls({});
      return;
    }
    let cancelled = false;
    void Promise.all(
      scenarios.map(async (scenario) => {
        const images = await window.electronAPI.scenarioImages.getByScenario(scenario.id);
        return { id: scenario.id, coverUrl: startScreenPortraitUrl(images) };
      })
    ).then((rows) => {
      if (cancelled) return;
      const coverUrls: Record<string, string | null> = {};
      for (const row of rows) {
        coverUrls[row.id] = row.coverUrl;
      }
      setStartScenarioCoverUrls(coverUrls);
    });
    return () => {
      cancelled = true;
    };
  }, [conversationId, scenarios, hiddenUnlocked]);

  // Drives the margin portraits' carousel mode -- one shared tick so both sides advance on the
  // same 10-second beat even when their galleries are different sizes (each side just indexes
  // into its own array via tick % length). Only runs while there's something to animate.
  useEffect(() => {
    if (!showPortraits || !conversationId) return;
    const interval = setInterval(() => setCarouselTick((t) => t + 1), 10_000);
    return () => clearInterval(interval);
  }, [showPortraits, conversationId]);

  const character = characters.find((c) => c.id === characterId) ?? null;
  const persona = personas.find((p) => p.id === personaId) ?? null;
  // Whose mood the composer edits: whoever replies next. In a group that is `characterId`; in a one-character
  // chat it is a guest while "Respond as" holds one, the owner otherwise -- the same pick send/continue use.
  const moodSpeakerId = (!groupId && respondAsId) || characterId;
  const moodSpeakerName = characters.find((c) => c.id === moodSpeakerId)?.name ?? '';
  const group = groups.find((g) => g.id === groupId) ?? null;
  const rosterCharacters = useMemo(
    () =>
      group
        ? group.members
            .map((m) => characters.find((c) => c.id === m.characterId))
            // The character the user plays never speaks for the AI, even if the group was edited to include them.
            .filter((c): c is Character => !!c && c.id !== personaId)
        : [],
    [group, characters, personaId]
  );
  const characterVoice = character?.ttsVoice ?? null;
  const personaVoice = persona?.ttsVoice ?? null;
  const voiceForMessage = (message: Message): CharacterTtsVoice | null =>
    message.speakerCharacterId
      ? (characters.find((c) => c.id === message.speakerCharacterId)?.ttsVoice ?? null)
      : characterVoice;
  ttsVoiceForMessageRef.current = voiceForMessage;
  // A guest ("Respond as") with a voice of their own counts once they've spoken, even when the
  // conversation's own character has none.
  const guestHasVoice =
    !groupId &&
    session.messages.some(
      (m) =>
        m.role === 'assistant' &&
        m.speakerCharacterId &&
        m.speakerCharacterId !== characterId &&
        characters.find((c) => c.id === m.speakerCharacterId)?.ttsVoice
    );
  const characterSpeechAvailable = Boolean(
    (groupId ? rosterCharacters.some((c) => c.ttsVoice) : characterVoice) || guestHasVoice || narratorVoice
  );
  const personaSpeechAvailable = Boolean(personaVoice || narratorVoice);
  const ttsAvailable = characterSpeechAvailable || personaSpeechAvailable;
  const canSplitCharacter = Boolean(characterVoice && narratorVoice && !voicesMatch(characterVoice, narratorVoice));
  const canSplitPersona = Boolean(personaVoice && narratorVoice && !voicesMatch(personaVoice, narratorVoice));
  ttsCharacterVoiceRef.current = characterVoice;
  ttsPersonaVoiceRef.current = personaVoice;
  ttsNarratorVoiceRef.current = narratorVoice;

  // A group's next speaker: whoever follows the last reply's speaker on the roster (the greeting
  // counts as a reply). Keyed on the reply's id, not the message list, so a manual pick from the
  // roster bar survives the optimistic user message and lasts until a reply actually lands.
  const lastGroupReply = useMemo(() => {
    if (!groupId) return null;
    for (let i = session.messages.length - 1; i >= 0; i--) {
      const m = session.messages[i];
      if (m.role === 'assistant' && m.speakerCharacterId && !m.id.startsWith('pending-')) return m;
    }
    return null;
  }, [groupId, session.messages]);
  const rosterKey = group ? group.members.map((m) => m.characterId).join(',') : '';
  useEffect(() => {
    if (!conversationId || !group) return;
    const roster = group.members.map((m) => m.characterId).filter((id) => id !== personaId);
    if (roster.length === 0) return;
    const next = nextGroupSpeaker(roster, lastGroupReply?.speakerCharacterId, lockedSpeakerIdRef.current);
    if (next) setCharacterId(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversationId, group?.id, rosterKey, lastGroupReply?.id, personaId]);
  // Locking (or the saved lock loading in) hands the locked member the turn at once. Unlocking changes nothing
  // now: the current pick still answers next, and rotation resumes when that reply lands (the effect above).
  useEffect(() => {
    if (!group || !lockedSpeakerId) return;
    if (group.members.some((m) => m.characterId === lockedSpeakerId)) setCharacterId(lockedSpeakerId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lockedSpeakerId, group?.id, rosterKey]);

  const persistLockedSpeaker = (next: string | null) => {
    setLockedSpeakerId(next);
    if (!conversationId) return;
    void window.electronAPI.conversations.setLockedSpeaker(conversationId, next).catch(() => undefined);
  };
  // Locking keeps whoever is picked now; a chip click while locked moves the lock, otherwise it is a one-turn pick.
  const handleRosterSelect = (id: string) => {
    setCharacterId(id);
    if (lockedSpeakerId) persistLockedSpeaker(id);
  };
  const handleToggleLock = () => persistLockedSpeaker(lockedSpeakerId ? null : characterId || null);

  const speakMessage = (
    message: Message,
    opts?: { replace?: boolean; forceGenerate?: boolean; reportErrors?: boolean }
  ) => {
    const isAssistant = message.role === 'assistant';
    tts.speak(
      message.content,
      {
        speakerVoice: isAssistant ? voiceForMessage(message) : personaVoice,
        narratorVoice,
      },
      {
        reportErrors: opts?.reportErrors ?? true,
        readingMode: isAssistant ? tts.readingMode : tts.personaReadingMode,
        persist: {
          messageId: message.id,
          variantId: isAssistant ? message.selectedVariantId : null,
        },
        savedPath: opts?.forceGenerate ? null : ttsPathForMessage(message, session.variants),
        replace: opts?.replace,
      }
    );
  };

  // Dropdown options and the sidebar list drop hidden entries while locked; a conversation
  // that already has a hidden character/persona selected (opened before locking, or via an
  // old link) still resolves fine above -- only what's offered/listed is filtered here.
  const visibleCharacters = characters.filter((c) => hiddenUnlocked || !c.isHidden);
  // Quick characters are guest speakers only (the "Respond as" picker uses `characters`, not this):
  // a chat can't be started with one. One already selected stays listed so an old conversation
  // owned by one still shows its character.
  // The character the user plays is never also on the AI's side, so each picker leaves out the other's pick.
  const chatOwnerCharacters = visibleCharacters.filter(
    (c) => (!c.isQuick || c.id === characterId) && (c.id !== personaId || c.id === characterId)
  );
  // "You play" lists every visible character, quick ones included (a name and a line of description is
  // all a played character needs), minus whoever the AI plays: the picked character, or a group's roster.
  // Guests who have already replied in this chat ("Respond as") are on the AI's side too.
  const aiSideIds = new Set(group ? group.members.map((m) => m.characterId) : characterId ? [characterId] : []);
  for (const message of session.messages) {
    if (message.role === 'assistant' && message.speakerCharacterId) aiSideIds.add(message.speakerCharacterId);
  }
  const visiblePersonas = visibleCharacters.filter((p) => !aiSideIds.has(p.id) || p.id === personaId);
  // Already scoped to the selected character (loaded per characterId, see the effect above).
  const visibleScenarios = scenarios.filter((s) => hiddenUnlocked || !s.isHidden);
  const selectedScenario = scenarios.find((s) => s.id === scenarioId) ?? null;
  // A group is hidden along with any of its members, matching what the main process refuses to
  // generate for (see assertHiddenContentAccessible). Groups under two characters can't chat.
  const isGroupHidden = (g: GroupWithMembers) =>
    g.isHidden || g.members.some((m) => characters.find((ch) => ch.id === m.characterId)?.isHidden);
  const visibleGroups = groups.filter(
    (g) =>
      g.members.length >= 2 &&
      (hiddenUnlocked || !isGroupHidden(g)) &&
      (g.id === groupId || !personaId || !g.members.some((m) => m.characterId === personaId))
  );
  const groupIsHidden = Boolean(group && isGroupHidden(group));
  const isConversationHidden = (c: Conversation) =>
    Boolean(
      (c.characterId && characters.find((ch) => ch.id === c.characterId)?.isHidden) ||
        (c.groupId && groups.some((g) => g.id === c.groupId && isGroupHidden(g))) ||
        (c.userCharacterId && personas.find((p) => p.id === c.userCharacterId)?.isHidden)
    );
  const visibleConversations = conversations.filter(
    (c) => (hiddenUnlocked || !isConversationHidden(c)) && isCommittedSidebarConversation(c)
  );

  const conversationListTitle = (c: ConversationListItem): string => c.scenarioName ?? 'No scenario';

  // Two separate lines rather than one joined string -- a single long "Char · Persona · N
  // messages · date" line wraps unpredictably in the narrow sidebar and can strand a lone
  // "· date" fragment on its own row. Splitting means each row wraps/truncates on its own.
  const conversationListParticipants = (c: ConversationListItem): string => {
    const charName = c.groupId
      ? `${c.groupName ?? 'Group'} (group)`
      : (characters.find((ch) => ch.id === c.characterId)?.name ?? 'Assistant');
    const personaName = c.userCharacterId ? personas.find((p) => p.id === c.userCharacterId)?.name : null;
    return personaName ? `${charName} · ${personaName}` : charName;
  };

  const conversationListStats = (c: ConversationListItem): string => {
    const count = `${c.messageCount} message${c.messageCount === 1 ? '' : 's'}`;
    return `${count} · ${formatConversationListDate(c.lastMessageAt ?? c.updatedAt)}`;
  };

  /**
   * Locked once a conversation has messages, matching the source: the system prompt is built
   * from the character, so swapping mid-conversation would silently change who the model
   * thinks it is halfway through a transcript.
   */
  const selectionLocked = Boolean(conversationId && session.messages.length > 0);

  const startConversation = useCallback(async () => {
    if ((!characterId && !groupId) || !personaId || !model) return;
    if (conversationId) await discardDraftConversation(conversationId);
    const conversation = await window.electronAPI.conversations.create({
      characterId: groupId ? undefined : characterId,
      groupId: groupId || undefined,
      model,
      userCharacterId: personaId,
      scenarioId: scenarioId || undefined,
    });
    navigate(`/chat/${conversation.id}`);
  }, [characterId, groupId, conversationId, discardDraftConversation, model, personaId, scenarioId, navigate]);

  const handleDuplicateConversation = useCallback(async () => {
    if (!conversationId) return;
    const duplicated = await window.electronAPI.conversations.duplicate(conversationId);
    await refreshConversations();
    navigate(`/chat/${duplicated.id}`);
  }, [conversationId, navigate, refreshConversations]);

  const handleBranchConversation = useCallback(
    async (upToMessageId?: string) => {
      if (!conversationId) return;
      const branched = await window.electronAPI.conversations.branch(conversationId, upToMessageId);
      await refreshConversations();
      navigate(`/chat/${branched.id}`);
    },
    [conversationId, navigate, refreshConversations]
  );

  const handleSend = useCallback(
    async (message: string, directions: string) => {
      if (!characterId || !model) return;
      if (tts.overlapMode === 'interrupt') tts.stop();
      unlockSpeechPlayback();
      const speakerId = !groupId && respondAsId ? respondAsId : characterId;
      setRespondAsId('');
      await session.send({
        characterId: speakerId,
        model,
        message,
        personaId: personaId || undefined,
        directions: directions || undefined,
        samplers,
      });
      void refreshConversations();
    },
    [characterId, groupId, respondAsId, model, personaId, samplers, session, refreshConversations, tts.overlapMode, tts.stop]
  );

  const handleContinue = useCallback(
    async (directions: string, asCharacterId?: string) => {
      if (!characterId || !model) return;
      if (tts.overlapMode === 'interrupt') tts.stop();
      unlockSpeechPlayback();
      // An explicit pick (a "Continue as ..." link) beats the "Respond as" picker, which beats the
      // conversation's own character. A group's next speaker is always `characterId`.
      const speakerId = (!groupId && (asCharacterId || respondAsId)) || characterId;
      setRespondAsId('');
      await session.continueAsCharacter({
        characterId: speakerId,
        model,
        personaId: personaId || undefined,
        directions: directions || undefined,
        // Directions the user typed are kept in the transcript as a directions-only line; the
        // backend ignores this when there are none (the built-in nudge is never recorded).
        recordDirections: true,
        samplers,
      });
      void refreshConversations();
    },
    [characterId, groupId, respondAsId, model, personaId, samplers, session, refreshConversations, tts.overlapMode, tts.stop]
  );

  // The reply missing after the last message, when that is a user message: the same speaker rules
  // as Continue, but the stored message is answered instead of a new turn being started.
  const handleReply = useCallback(
    async (directions: string, asCharacterId?: string) => {
      if (!characterId || !model) return;
      if (tts.overlapMode === 'interrupt') tts.stop();
      unlockSpeechPlayback();
      const speakerId = (!groupId && (asCharacterId || respondAsId)) || characterId;
      setRespondAsId('');
      await session.replyToLast({
        characterId: speakerId,
        model,
        personaId: personaId || undefined,
        directions: directions || undefined,
        samplers,
      });
      void refreshConversations();
    },
    [characterId, groupId, respondAsId, model, personaId, samplers, session, refreshConversations, tts.overlapMode, tts.stop]
  );

  // Everyone but the conversation's own character, as the "Respond as" picker offers them --
  // hidden ones only while the privacy screen is unlocked, same as the other pickers.
  const guestCharacters = useMemo(
    () =>
      characters.filter(
        // Never the character the user plays: that one only ever speaks on the user's side.
        (c) => c.id !== characterId && c.id !== personaId && (hiddenUnlocked || !c.isHidden)
      ),
    [characters, characterId, personaId, hiddenUnlocked]
  );

  // The "Respond as" row: guests who already have a line in this chat (always shown), then the ones
  // pinned by hand. Everyone else is in the picker's dropdown.
  const { pinnedGuests, removablePinIds, otherGuests } = useMemo(() => {
    const spoken = new Set<string>();
    for (const message of session.messages) {
      if (message.role === 'assistant' && message.speakerCharacterId) spoken.add(message.speakerCharacterId);
    }
    const order = [...spoken, ...pinnedGuestIds.filter((id) => !spoken.has(id))];
    const byId = new Map(guestCharacters.map((c) => [c.id, c]));
    const pinned = order.flatMap((id) => {
      const guest = byId.get(id);
      return guest ? [guest] : [];
    });
    const pinnedIds = new Set(pinned.map((c) => c.id));
    return {
      pinnedGuests: pinned,
      removablePinIds: new Set(pinned.filter((c) => !spoken.has(c.id)).map((c) => c.id)),
      otherGuests: guestCharacters.filter((c) => !pinnedIds.has(c.id)),
    };
  }, [session.messages, pinnedGuestIds, guestCharacters]);

  // The "Continue as ..." links under the last message: always the conversation's own character
  // (in a group, whoever is up next), plus the guest currently picked in "Respond as", if any.
  const continueOptions = (() => {
    if (!characterId) return [];
    const ids = !groupId && respondAsId && respondAsId !== characterId ? [characterId, respondAsId] : [characterId];
    return ids.flatMap((id) => {
      const name = characters.find((c) => c.id === id)?.name;
      return name ? [{ id, name }] : [];
    });
  })();

  const handleCreateGuest = useCallback(async (name: string, description: string): Promise<Character> => {
    const created = await window.electronAPI.characters.create({
      name,
      description: description || undefined,
      isQuick: true,
    });
    setCharacters((current) => [...current, created]);
    return created;
  }, []);

  const handleRegenerate = useCallback(() => {
    tts.stop();
    unlockSpeechPlayback();
    void session.regenerate(samplers, model);
  }, [model, samplers, session, tts.stop]);

  const handleSelectVariant = useCallback(
    (variantId: string) => {
      tts.stop();
      unlockSpeechPlayback();
      void session.selectVariant(variantId);
    },
    [session, tts.stop]
  );

  const handleToggleVariantStar = useCallback(
    (variantId: string, starred: boolean) => {
      void session.toggleVariantStar(variantId, starred);
    },
    [session]
  );

  /** Save of the last assistant bubble -- stop speech here, not when the textarea opens. */
  const handleEditLast = useCallback(
    (content: string) => {
      tts.stop();
      void session.editLastMessage(content);
    },
    [session, tts.stop]
  );

  const handleEditPrior = useCallback(
    (messageId: string, content: string, directions: string) => {
      if (!characterId || !model) return;
      tts.stop();
      void session.editPriorMessage(messageId, content, {
        characterId,
        model,
        personaId: personaId || undefined,
        directions: directions || undefined,
        samplers,
      });
      void refreshConversations();
    },
    [characterId, model, personaId, samplers, session, refreshConversations, tts.stop]
  );

  const deleteConversation = useCallback(
    async (id: string) => {
      await window.electronAPI.conversations.delete(id);
      await refreshConversations();
      if (id === conversationId) {
        clearSessionActiveConversationId();
        navigate('/chat');
      }
    },
    [conversationId, navigate, refreshConversations]
  );

  useEffect(() => {
    void window.electronAPI.chatStyle.getSceneSuggestions().then(setSceneSuggestionsOnState);
    const unsubscribe = window.electronAPI.chat.onSceneSuggestion(setSceneSuggestion);
    return unsubscribe;
  }, []);

  const handleSceneNoteSave = useCallback(
    async (note: string) => {
      if (!conversationId) return;
      try {
        const updated = await window.electronAPI.conversations.setSceneNote(conversationId, note);
        setSceneNote(updated.sceneNote ?? '');
      } finally {
        setSceneSuggestion(null);
      }
    },
    [conversationId]
  );

  const handleMoodSave = useCallback(
    async (speakerId: string, mood: string) => {
      if (!conversationId || !speakerId) return;
      const updated = await window.electronAPI.conversations.setMood(conversationId, speakerId, mood);
      setMoods(updated.moods);
    },
    [conversationId]
  );

  const handleSceneSuggestionsChange = useCallback((value: boolean) => {
    setSceneSuggestionsOnState(value);
    if (!value) setSceneSuggestion(null);
    void window.electronAPI.chatStyle.setSceneSuggestions(value);
  }, []);

  const handleKeepForeverChange = useCallback(
    async (keep: boolean) => {
      if (!conversationId) return;
      setKeepForever(keep);
      const updated = await window.electronAPI.conversations.setKeepForever(conversationId, keep);
      setKeepForever(updated.keepForever);
      setConversations((prev) =>
        prev.map((c) => (c.id === conversationId ? { ...c, keepForever: updated.keepForever } : c))
      );
    },
    [conversationId]
  );

  const handleFontSizeChange = useCallback((size: ChatFontSize) => {
    setFontSize(size);
    saveChatFontSize(size);
  }, []);

  // Purely cosmetic and not locked by selectionLocked -- picking a specific portrait (or going
  // back to the carousel) is fine mid-conversation since it never touches the model's context.
  // The picker's candidate list is the character's own images plus (while a scenario is
  // selected) that scenario's own images -- characterImageId and scenarioImageId pin the same
  // portrait slot, so picking one clears the other rather than leaving a stale pick sitting
  // alongside the new one.
  const handleCharacterImageChange = useCallback(
    async (value: string) => {
      const mode: ImageMode = value === 'carousel' ? 'carousel' : 'static';
      const isScenarioImage = mode === 'static' && scenarioImages.some((img) => img.id === value);
      const nextCharacterImageId = mode === 'static' && !isScenarioImage ? value : null;
      const nextScenarioImageId = isScenarioImage ? value : null;
      setCharacterImageMode(mode);
      setCharacterImageId(nextCharacterImageId);
      setScenarioImageId(nextScenarioImageId);
      if (conversationId) {
        await window.electronAPI.conversations.setImageMode(conversationId, {
          characterImageMode: mode,
          characterImageId: nextCharacterImageId,
          scenarioImageId: nextScenarioImageId,
        });
      }
    },
    [conversationId, scenarioImages]
  );

  const handlePersonaImageChange = useCallback(
    async (value: string) => {
      const mode: ImageMode = value === 'carousel' ? 'carousel' : 'static';
      const id = value === 'carousel' ? null : value;
      setPersonaImageMode(mode);
      setPersonaImageId(id);
      if (conversationId) {
        await window.electronAPI.conversations.setImageMode(conversationId, {
          userImageMode: mode,
          userImageId: id,
        });
      }
    },
    [conversationId]
  );

  // Changes who the user's persona is mid-conversation (one person stepping away, another
  // taking their place) -- history stays exactly as written, since messages and memories
  // already hold literal text rather than a {{user}} placeholder; only the next turn's system
  // prompt picks up whoever is selected now. A stock scene note is dropped into Directions so
  // the model is told about the swap in-narrative instead of just silently addressing someone
  // new -- the user can edit or clear it before sending like any other direction.
  const handlePersonaSwitch = useCallback(
    async (newPersonaId: string) => {
      if (!conversationId || newPersonaId === personaId) return;
      const oldName = persona?.name ?? null;
      const newPersona = newPersonaId ? personas.find((p) => p.id === newPersonaId) ?? null : null;

      await window.electronAPI.conversations.setUserCharacter(conversationId, newPersonaId || null);
      setPersonaId(newPersonaId);
      if (newPersonaId && respondAsId === newPersonaId) setRespondAsId('');
      setPersonaImageMode('carousel');
      setPersonaImageId(null);

      const note = newPersona
        ? oldName
          ? `${oldName} has stepped away, and ${newPersona.name} has taken their place in the conversation -- address ${newPersona.name} accordingly.`
          : `${newPersona.name} has joined the conversation.`
        : oldName
          ? `${oldName} has left the conversation.`
          : '';
      if (note) {
        setDirections(note);
        setDirectionsOpen(true);
      }
    },
    [conversationId, personaId, persona, personas, respondAsId]
  );

  // A conversation involving a hidden character/persona must disappear the instant the app
  // locks (not just drop out of the sidebar list) -- otherwise the already-loaded transcript
  // would keep showing decrypted content on screen after the toggle says locked. Also covers
  // reaching a hidden conversation's URL directly while already locked.
  useEffect(() => {
    if (!hiddenUnlocked && conversationId && (character?.isHidden || persona?.isHidden || groupIsHidden)) {
      clearSessionActiveConversationId();
      navigate('/chat');
    }
  }, [hiddenUnlocked, conversationId, character, persona, groupIsHidden, navigate]);

  const installedModels = useMemo(
    () => (modelState.status === 'ready' ? modelState.models : []),
    [modelState]
  );

  // Excludes embedding models (memory-only) and models unchecked from "In Chat" on Model
  // Tuning. Mid-conversation, the active model stays listed even if since disabled so the
  // picker doesn't lose the selection.
  const modelOptions = useMemo(() => {
    if (modelState.status !== 'ready') return [];
    const isChatModel = (m: OllamaModelInfo) => !isEmbeddingModel(m);
    if (!conversationId) {
      return installedModels.filter((m) => isChatModel(m) && !disabledModels.has(m.name));
    }
    return installedModels.filter(
      (m) => isChatModel(m) && (m.name === model || !disabledModels.has(m.name))
    );
  }, [installedModels, disabledModels, model, conversationId, modelState.status]);

  const modelPickerOptions = useMemo(
    () => buildModelPickerOptions(modelOptions, installedModels),
    [modelOptions, installedModels]
  );

  // In a group the speaker must be on the roster: right after opening one, `characterId` can still
  // hold the previous conversation's character until the speaker effect has run.
  const speakerOnRoster = !groupId || rosterCharacters.some((c) => c.id === characterId);
  // A run owns the conversation until it ends -- the main process refuses writes to it as well.
  const canChat =
    Boolean(conversationId && characterId && model && speakerOnRoster) && !automation.automatingHere && !speedTest.running;

  const handleShowPortraitsChange = useCallback((value: boolean) => {
    setShowPortraits(value);
    saveBoolean(SHOW_PORTRAITS_KEY, value);
  }, []);

  const handleShowTimerChange = useCallback((value: boolean) => {
    setShowTimer(value);
    saveBoolean(SHOW_TIMER_KEY, value);
  }, []);

  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsed((collapsed) => {
      const next = !collapsed;
      saveBoolean(SIDEBAR_COLLAPSED_KEY, next);
      return next;
    });
  }, []);

  // The selected scenario's images join the character's own only while that scenario is
  // actually selected for this chat -- not merged in otherwise.
  const mergedCharacterImages = scenarioId ? [...characterImages, ...scenarioImages] : characterImages;
  const characterPortrait = resolveMarginImage(
    mergedCharacterImages,
    characterImageMode,
    characterImageId ?? scenarioImageId,
    carouselTick
  );
  const personaPortrait = resolveMarginImage(personaImages, userImageMode, userImageId, carouselTick);

  // Same threshold the old two-row layout used to decide whether the transcript column caps
  // at 900px (leaving room for the two portrait margins) or just fills the available width.
  // Grown rails only apply while a margin portrait is actually rendered -- not merely because
  // the toggle is on (empty portrait slots were still reserving 220px and squeezing the
  // transcript).
  const portraitsActive = Boolean(showPortraits && conversationId);
  const characterMarginPortrait = portraitsActive ? characterPortrait : null;
  const personaMarginPortrait = portraitsActive ? personaPortrait : null;
  const showStartScreen = !conversationId;

  // A group has no portrait of its own: the start screen shows its first member that has one.
  const startCharacterPortrait = useMemo(() => {
    if (group) {
      for (const member of group.members) {
        const portrait = startScreenPortraitImage(startCharacterCovers[member.characterId] ?? []);
        if (portrait) return portrait;
      }
      return null;
    }
    return startScreenPortraitImage(characterImages);
  }, [group, startCharacterCovers, characterImages]);

  const startScenarioPortrait = useMemo(() => {
    if (!scenarioId) return null;
    return startScreenPortraitImage(scenarioImages);
  }, [scenarioId, scenarioImages]);

  const startPersonaPortrait = useMemo(() => startScreenPortraitImage(personaImages), [personaImages]);

  const startCharacterCoverUrls = useMemo(() => {
    const urls: Record<string, string | null> = {};
    for (const [id, images] of Object.entries(startCharacterCovers)) {
      urls[id] = startScreenPortraitUrl(images);
    }
    return urls;
  }, [startCharacterCovers]);

  // Played characters are characters, so their covers are the same map.
  const startPersonaCoverUrls = startCharacterCoverUrls;

  // Same rich, portrait-and-subtext options the start screen uses (see chatPickerOptions) --
  // the mid-conversation persona switcher and model picker below reuse StartScreenPicker
  // rather than falling back to a plain <select> once a conversation exists.
  const personaPickerOptions = useMemo(
    () => buildPersonaPickerOptions(visiblePersonas, startPersonaCoverUrls),
    [visiblePersonas, startPersonaCoverUrls]
  );

  if (modelState.status === 'loading') {
    return <OllamaSetupLoading />;
  }

  if (modelState.status === 'unavailable') {
    return <ChatOllamaSetup detail={modelState.message} />;
  }

  return (
    <>
      <EmbeddingModelMissingPrompt enabled />
      <div
        className={`chat-page${sidebarCollapsed ? ' sidebar-collapsed' : ''}${rightSidebarOpen ? ' right-sidebar-open' : ''}`}
      >
      {sidebarCollapsed && (
        <button
          type="button"
          className="chat-sidebar-reveal-btn"
          title="Show conversations"
          onClick={toggleSidebarCollapsed}
          aria-expanded="false"
        >
          <ConversationsRevealIcon />
        </button>
      )}
      {conversationId && !rightSidebarOpen && (
        <button
          type="button"
          className="chat-right-sidebar-reveal-btn"
          title="Show settings, memories, and debug"
          onClick={() => {
            setRightSidebarTab('settings');
            setRightSidebarOpen(true);
          }}
          aria-expanded="false"
        >
          <SettingsRevealIcon />
        </button>
      )}
      {!sidebarCollapsed && (
        <aside className="chat-sidebar">
          <div className="chat-sidebar-header">
            <div className="chat-sidebar-header-title">
              <button
                type="button"
                className="chat-sidebar-collapse-btn"
                title="Hide conversations"
                onClick={toggleSidebarCollapsed}
                aria-expanded="true"
              >
                ×
              </button>
              <h2>Conversations</h2>
            </div>
            <button type="button" className="btn btn-primary" onClick={openNewChat}>
              New
            </button>
          </div>
          <ul className="chat-conversation-list">
            {visibleConversations.length === 0 && <li className="text-muted">No conversations yet.</li>}
            {visibleConversations.map((conversation) => (
              <li
                key={conversation.id}
                className={conversation.id === conversationId ? 'active' : ''}
              >
                <button
                  type="button"
                  onClick={() => {
                    if (conversationId && conversationId !== conversation.id) {
                      void discardDraftConversation(conversationId);
                    }
                    navigate(`/chat/${conversation.id}`);
                  }}
                >
                  <span className="chat-conversation-title">
                    {conversation.keepForever && (
                      <span
                        className="chat-conversation-keep"
                        title="Kept — retention will not delete this chat"
                      >
                        Keep
                      </span>
                    )}
                    <span className="chat-conversation-title-text">
                      {conversationListTitle(conversation)}
                    </span>
                  </span>
                  <span className="chat-conversation-meta">
                    {conversationListParticipants(conversation)}
                  </span>
                  <span className="chat-conversation-meta">{conversationListStats(conversation)}</span>
                </button>
                <button
                  type="button"
                  className="chat-conversation-delete"
                  title="Delete conversation"
                  onClick={() => void deleteConversation(conversation.id)}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        </aside>
      )}

      <section ref={chatMainRef} className={`chat-main${showStartScreen ? ' chat-main-start' : ''}`}>

        {showStartScreen ? (
          <ChatStartScreen
            characters={chatOwnerCharacters}
            groups={visibleGroups}
            personas={visiblePersonas}
            scenarios={visibleScenarios}
            modelPickerOptions={modelPickerOptions}
            modelsReady={modelState.status === 'ready'}
            characterId={characterId}
            groupId={groupId}
            personaId={personaId}
            scenarioId={scenarioId}
            model={model}
            characterPortrait={startCharacterPortrait}
            personaPortrait={startPersonaPortrait}
            scenarioPortrait={startScenarioPortrait}
            characterCoverUrls={startCharacterCoverUrls}
            personaCoverUrls={startPersonaCoverUrls}
            scenarioCoverUrls={startScenarioCoverUrls}
            characterWorldBooks={characterWorldBooks}
            personaWorldBooks={personaWorldBooks}
            crops={portraitCrops}
            onCropSaved={refreshPortraitCrops}
            onCharacterChange={(id) => {
              setCharacterId(id);
              setGroupId('');
              setScenarioId('');
            }}
            onGroupChange={(id) => {
              setGroupId(id);
              setCharacterId('');
              setScenarioId('');
            }}
            onPersonaChange={setPersonaId}
            onScenarioChange={setScenarioId}
            onModelChange={setModel}
            onStart={() => void startConversation()}
          />
        ) : (
          <>
        <div
          className={`chat-columns${portraitsActive ? '' : ' chat-columns-no-margins'}`}
          style={{ '--chat-bubble-font-size': `${fontSize}px` } as React.CSSProperties}
        >
          {portraitsActive && (
          <div className="chat-column chat-column-side chat-column-side-grown">
            <div className="chat-column-header">
              {groupId ? (
                // A group chat's cast lives in the roster bar above the transcript; the group itself
                // can't be swapped for a character mid-conversation, so this is just a label.
                <div className="chat-header-static">
                  <span className="chat-header-static-value">{group?.name ?? 'Group'}</span>
                  <CastDescription text={group?.description} />
                </div>
              ) : selectionLocked ? (
                // Can't be changed once the conversation has real turns in it -- the transcript
                // is already written from this character's point of view, so a dropdown here
                // would just offer a choice that can't actually be made. Plain text instead.
                <div className="chat-header-static">
                  <span className="chat-header-static-value">{character?.name ?? '—'}</span>
                  <CastDescription text={character?.description} />
                </div>
              ) : (
                <label>
                  Character
                  <select
                    value={characterId}
                    onChange={(e) => {
                      setCharacterId(e.target.value);
                      setScenarioId('');
                    }}
                  >
                    <option value="">Select…</option>
                    {chatOwnerCharacters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <CastDescription text={character?.description} />
                </label>
              )}
            </div>

            {characterMarginPortrait && (
              <div className="chat-portrait-margin">
                <CroppableImage
                  src={toImageUrl(characterMarginPortrait.path)}
                  alt={character?.name ?? ''}
                  imageId={characterMarginPortrait.id}
                  imageOwner={
                    scenarioImages.some((img) => img.id === characterMarginPortrait.id) ? 'scenario' : 'character'
                  }
                  location="chatMargin"
                  crop={portraitCrops[characterMarginPortrait.id]?.chatMargin}
                  onCropSaved={refreshPortraitCrops}
                />
                {conversationId && mergedCharacterImages.length > 0 && (
                  <ImagePickerSelect
                    label="Character image"
                    images={mergedCharacterImages}
                    mode={characterImageMode}
                    staticId={characterImageId ?? scenarioImageId}
                    onChange={(value) => void handleCharacterImageChange(value)}
                    overlay
                  />
                )}
              </div>
            )}
          </div>
          )}

          {/* Center column: banners up top, the transcript filling the rest, then the
              composer, then the model/memories/debug/more controls. Side margin columns (and
              their image pickers) only render while Show portraits is on. */}
          <div
            className={`chat-column chat-column-center${portraitsActive ? ' chat-column-center-capped' : ''}`}
          >
            {conversationId && (
              <div className="chat-conversation-toolbar">
                {showTimer ? <ChatTimer seconds={chatTimer.seconds} running={chatTimer.running} /> : <span />}
                <ConversationMenu
                  onDuplicate={() => void handleDuplicateConversation()}
                  onBranch={() => void handleBranchConversation()}
                />
              </div>
            )}
            {selectedScenario && (
              <header
                className={`chat-scenario-header${portraitsActive ? ' chat-scenario-header-cast' : ''}`}
              >
                <span className="chat-scenario-header-title">{selectedScenario.name}</span>
                <CastDescription text={selectedScenario.description} />
              </header>
            )}
            {group && (
              <GroupRosterBar
                groupName={group.name}
                members={rosterCharacters.map((c) => ({
                  id: c.id,
                  name: c.name,
                  avatarUrl: startCharacterCoverUrls[c.id] ?? null,
                }))}
                selectedId={characterId}
                onSelect={handleRosterSelect}
                locked={Boolean(lockedSpeakerId)}
                onToggleLock={handleToggleLock}
                disabled={session.isGenerating}
              />
            )}
            {session.error && (
              <div className="chat-banner chat-banner-error">
                <strong>That turn failed.</strong> {session.error}
                <button type="button" className="btn" onClick={session.dismissError}>
                  Dismiss
                </button>
              </div>
            )}

            <div className="chat-conversation">
              <MessageList
                  messages={session.messages}
                  streamingText={session.streamingText}
                  isGenerating={session.isGenerating || automation.automatingHere}
                  typingAs={automation.automatingHere && automation.phase !== 'character' ? 'persona' : 'character'}
                  isRegenerating={session.isRegenerating}
                  variants={session.variants}
                  onRegenerate={handleRegenerate}
                  onSelectVariant={handleSelectVariant}
                  onToggleVariantStar={handleToggleVariantStar}
                  onEditLast={handleEditLast}
                  onEditPrior={handleEditPrior}
                  onDeleteLast={() => void session.deleteLastMessage()}
                  onBranchFrom={(messageId) => void handleBranchConversation(messageId)}
                  onViewPrompt={(messageId) => void handleViewPrompt(messageId)}
                  onContinue={
                    canChat
                      ? (asCharacterId) => {
                          unlockSpeechPlayback();
                          void handleContinue(directions, asCharacterId);
                          setDirections('');
                          setDirectionsOpen(false);
                        }
                      : undefined
                  }
                  onReply={
                    canChat
                      ? (asCharacterId) => {
                          unlockSpeechPlayback();
                          void handleReply(directions, asCharacterId);
                          setDirections('');
                          setDirectionsOpen(false);
                        }
                      : undefined
                  }
                  onEditUnansweredUser={(messageId, content, msgDirections) => {
                    tts.stop();
                    void session.editUnansweredUserMessage(messageId, content, msgDirections);
                  }}
                  continueOptions={continueOptions}
                  characterName={character?.name ?? 'Assistant'}
                  personaName={persona?.name ?? 'You'}
                  characterImages={characterImages}
                  personaImages={personaImages}
                  speakerImages={startCharacterCovers}
                  tts={
                    ttsAvailable
                      ? {
                          characterTrack: tts.characterTrack,
                          personaTrack: tts.personaTrack,
                          characterAvailable: characterSpeechAvailable,
                          personaAvailable: personaSpeechAvailable,
                          activeMessageId: tts.activeMessageId,
                          activeVariantId: tts.activeVariantId,
                          generating: tts.generating,
                          playing: tts.playing,
                          paused: tts.paused,
                          analyser: tts.analyser,
                          onPlay: (message) => {
                            const variantId = message.selectedVariantId ?? null;
                            if (
                              tts.activeMessageId === message.id &&
                              tts.activeVariantId === variantId &&
                              tts.paused
                            ) {
                              tts.resume();
                              return;
                            }
                            speakMessage(message, { replace: true });
                          },
                          onPause: tts.pause,
                          onGenerate: (message) =>
                            speakMessage(message, { replace: true, forceGenerate: true }),
                        }
                      : undefined
                  }
                />

              {sceneSuggestion &&
                sceneSuggestion.conversationId === conversationId &&
                sceneSuggestion.messageId === latestAssistantMessage?.id &&
                !session.isGenerating &&
                canChat && (
                  <SceneSuggestionBanner
                    suggestion={sceneSuggestion.suggestion}
                    hasNote={Boolean(sceneNote.trim())}
                    onApply={(text) => void handleSceneNoteSave(text)}
                    onDismiss={() => setSceneSuggestion(null)}
                  />
                )}

              <AutomationLock
                locked={automation.automatingHere || speedTest.running}
                message={
                  speedTest.running && !automation.automatingHere ? (
                    <>
                      <strong>Speed test running</strong>
                      {speedTest.progress && (
                        <AutomationProgress
                          // Whole-test progress: models finished plus the turns done on the current one.
                          completedTurns={
                            speedTest.progress.benchmark.finishedModels * speedTest.progress.benchmark.turns +
                            speedTest.progress.completedTurns
                          }
                          requestedTurns={speedTest.progress.benchmark.models.length * speedTest.progress.benchmark.turns}
                          label={`Model ${Math.min(
                            speedTest.progress.benchmark.finishedModels + 1,
                            speedTest.progress.benchmark.models.length
                          )} of ${speedTest.progress.benchmark.models.length}`}
                          detail={speedTest.progress.model ?? undefined}
                        />
                      )}
                      <span>
                        Chat is paused while models are being timed, so nothing else competes for the GPU. It
                        resumes when the test finishes.
                      </span>
                      <button type="button" className="btn btn-danger" onClick={() => void speedTest.stop()}>
                        Stop speed test
                      </button>
                    </>
                  ) : (
                  <>
                    <strong>Automated run in progress</strong>
                    {automation.active && (
                      <AutomationProgress
                        completedTurns={automation.active.completedTurns}
                        requestedTurns={automation.active.requestedTurns}
                      />
                    )}
                    <span>The chat is locked until it finishes or you stop it.</span>
                    <button type="button" className="btn btn-danger" onClick={() => void automation.stop()}>
                      Stop
                    </button>
                  </>
                  )
                }
              >
              <Composer
                disabled={!canChat}
                isGenerating={session.isGenerating}
                directions={directions}
                onDirectionsChange={setDirections}
                directionsOpen={directionsOpen}
                onDirectionsOpenChange={setDirectionsOpen}
                mood={
                  conversationId && moodSpeakerId && moodSpeakerName
                    ? {
                        speakerName: moodSpeakerName,
                        value: moods[moodSpeakerId] ?? '',
                        onSave: (value) => void handleMoodSave(moodSpeakerId, value),
                      }
                    : undefined
                }
                // Directions with no message are a turn of their own: the speaker acts on them with
                // no line from the user, which is what Continue already does (and it already honours
                // directions), so that is the path they take.
                onSend={(message, msgDirections) =>
                  message.trim()
                    ? void handleSend(message, msgDirections)
                    : // Nothing to answer unless the last line is a user message whose reply is missing.
                      session.messages.at(-1)?.role === 'user'
                      ? void handleReply(msgDirections)
                      : void handleContinue(msgDirections)
                }
                onSkipDialogue={
                  ttsAvailable &&
                  tts.overlapMode === 'queue' &&
                  (tts.playing || tts.paused || tts.generating) &&
                  ((characterSpeechAvailable && tts.characterTrack !== 'off') ||
                    (personaSpeechAvailable && tts.personaTrack !== 'off'))
                    ? tts.skip
                    : undefined
                }
                skipDialogueReady
                onCancel={() => {
                  tts.stop();
                  void session.cancel();
                }}
                onGenerateImage={canChat && conversationId ? () => setImageGenOpen(true) : undefined}
                onSuggest={
                  canChat && conversationId
                    ? async () => {
                        const { suggestion } = await window.electronAPI.chat.suggestReply({
                          conversationId,
                          characterId,
                          model,
                          personaId: personaId || undefined,
                        });
                        return suggestion;
                      }
                    : undefined
                }
                modelPicker={
                  <StartScreenPicker
                    className="start-screen-picker-compact start-screen-picker-toolbar"
                    value={model}
                    // Unlike character/persona, the model can change freely mid-conversation --
                    // each turn already carries its own model, so switching doesn't disturb
                    // anything already said, only what generates next.
                    onChange={setModel}
                    options={modelPickerOptions}
                    placeholder={modelState.status !== 'ready' ? '—' : 'Select model…'}
                    disabled={modelState.status !== 'ready'}
                    ariaLabel="Model"
                  />
                }
                messageCount={
                  conversationId ? (
                    <span className="chat-message-count text-muted">
                      {session.messages.length} message{session.messages.length === 1 ? '' : 's'}
                    </span>
                  ) : null
                }
              />
              </AutomationLock>

              {/* Below the composer, so who answers is picked after the message is written. A
                  group's roster bar already does this job, so it isn't shown there. */}
              {canChat && !groupId && character && (
                <div className="chat-respond-as-bar">
                  <RespondAsPicker
                    leadName={character.name}
                    pinned={pinnedGuests}
                    removableIds={removablePinIds}
                    others={otherGuests}
                    value={respondAsId}
                    onChange={setRespondAsId}
                    onPin={(id) => savePinnedGuests((current) => (current.includes(id) ? current : [...current, id]))}
                    onUnpin={(id) => savePinnedGuests((current) => current.filter((x) => x !== id))}
                    onCreate={handleCreateGuest}
                    disabled={session.isGenerating}
                  />
                </div>
              )}

              {tts.error && (
                <p className="chat-tts-error text-muted">
                  {tts.error}{' '}
                  <button type="button" className="btn" onClick={tts.dismissError}>
                    Dismiss
                  </button>
                </p>
              )}

            </div>
          </div>

          {portraitsActive && (
          <div className="chat-column chat-column-side chat-column-side-grown">
            <div className="chat-column-header">
              {selectionLocked ? (
                <div className="chat-header-static">
                  <span className="chat-header-static-value">{persona?.name ?? 'None'}</span>
                  <CastDescription text={persona?.description} />
                </div>
              ) : (
                <div className="chat-settings-persona-picker">
                  <span className="chat-settings-picker-label">You play</span>
                  <StartScreenPicker
                    value={personaId}
                    onChange={setPersonaId}
                    options={personaPickerOptions}
                    placeholder="Select…"
                    ariaLabel="You play"
                  />
                </div>
              )}
            </div>

            {personaMarginPortrait && (
              <div className="chat-portrait-margin chat-portrait-margin-persona">
                <CroppableImage
                  src={toImageUrl(personaMarginPortrait.path)}
                  alt={persona?.name ?? ''}
                  imageId={personaMarginPortrait.id}
                  imageOwner="character"
                  location="chatMargin"
                  crop={portraitCrops[personaMarginPortrait.id]?.chatMargin}
                  onCropSaved={refreshPortraitCrops}
                />
                {conversationId && personaImages.length > 0 && (
                  <ImagePickerSelect
                    label="Your character's image"
                    images={personaImages}
                    mode={userImageMode}
                    staticId={userImageId}
                    onChange={(value) => void handlePersonaImageChange(value)}
                    overlay
                  />
                )}
              </div>
            )}
          </div>
          )}
        </div>

        {imageGenOpen && conversationId && (
          <ImageGenDialog
            conversationId={conversationId}
            characterId={characterId}
            characterName={characters.find((c) => c.id === characterId)?.name ?? 'character'}
            personaId={personaId}
            personaName={personas.find((p) => p.id === personaId)?.name ?? ''}
            model={model}
            onClose={() => setImageGenOpen(false)}
          />
        )}

        {promptDialogOpen && (
          <MessagePromptDialog
            debug={promptDialogDebug}
            loading={promptDialogLoading}
            onClose={() => setPromptDialogOpen(false)}
          />
        )}

          </>
        )}
      </section>

      {rightSidebarOpen && conversationId && (
        <ChatRightSidebar
          tab={rightSidebarTab}
          onTabChange={setRightSidebarTab}
          onClose={() => setRightSidebarOpen(false)}
          conversationId={conversationId}
          memoryCount={session.memoryCount}
          debugHistory={session.debugHistory}
          debugHistoryLoading={session.debugHistoryLoading}
          liveDebug={session.debug}
          liveMessageId={latestAssistantMessage?.id ?? null}
          liveCreatedAt={latestAssistantMessage?.createdAt ?? null}
          isGenerating={session.isGenerating}
          onMemoriesChanged={() => void session.refreshMemoryCount()}
          automationRun={
            automation.active
              ? { completed: automation.active.completedTurns, total: automation.active.requestedTurns }
              : null
          }
          automationPanel={
            <AutomationPanel
              automation={automation}
              conversationId={conversationId}
              characterId={characterId}
              characterName={character?.name ?? ''}
              personaId={personaId}
              personaName={personas.find((p) => p.id === personaId)?.name ?? ''}
              model={model}
              samplers={samplers}
              isGroup={Boolean(groupId)}
              models={modelOptions.map((m) => m.name)}
              chatBusy={session.isGenerating}
            />
          }
          settingsPanel={
            <ChatSettingsPanel
              fontSize={fontSize}
              onFontSizeChange={handleFontSizeChange}
              conversationId={conversationId}
              personaId={personaId}
              onPersonaChange={(id) => void handlePersonaSwitch(id)}
              personaPickerOptions={personaPickerOptions}
              showPortraitsToggle={characterImages.length > 0 || personaImages.length > 0}
              showPortraits={showPortraits}
              portraitsTooNarrow={portraitsTooNarrow}
              onShowPortraitsChange={handleShowPortraitsChange}
              characterSpeechAvailable={characterSpeechAvailable}
              personaSpeechAvailable={personaSpeechAvailable}
              characterTrack={tts.characterTrack}
              onCharacterTrackChange={tts.setCharacterTrack}
              readingMode={tts.readingMode}
              onReadingModeChange={tts.setReadingMode}
              personaTrack={tts.personaTrack}
              onPersonaTrackChange={tts.setPersonaTrack}
              personaReadingMode={tts.personaReadingMode}
              onPersonaReadingModeChange={tts.setPersonaReadingMode}
              overlapMode={tts.overlapMode}
              onOverlapModeChange={tts.setOverlapMode}
              skipItalics={tts.skipItalics}
              onSkipItalicsChange={tts.setSkipItalics}
              narratorVoice={narratorVoice}
              canSplitCharacter={canSplitCharacter}
              canSplitPersona={canSplitPersona}
              samplers={samplers}
              defaultSamplers={defaultSamplers}
              onSamplersChange={setSamplers}
              keepForever={keepForever}
              onKeepForeverChange={(keep) => void handleKeepForeverChange(keep)}
              conciseReplies={conciseReplies}
              onConciseRepliesChange={handleConciseRepliesChange}
              narrationPov={narrationPov}
              onNarrationPovChange={handleNarrationPovChange}
              automationLocked={automation.active !== null}
              sceneNote={sceneNote}
              onSceneNoteSave={(note) => void handleSceneNoteSave(note)}
              sceneSuggestions={sceneSuggestionsOn}
              onSceneSuggestionsChange={handleSceneSuggestionsChange}
              showTimer={showTimer}
              onShowTimerChange={handleShowTimerChange}
            />
          }
        />
      )}
    </div>
    </>
  );
}
