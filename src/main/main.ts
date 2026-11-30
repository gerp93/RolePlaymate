import { app, BrowserWindow, ipcMain, dialog, protocol, net, Menu, MenuItem, shell, session } from 'electron';
import { autoUpdater } from 'electron-updater';
import * as path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { initDatabase, closeDatabase, transaction } from './database/schema';
import { promptForPassword } from './unlockWindow';
import { needsLegacyDecrypt, decryptLegacyContent, isLegacyDecryptDone } from './database/legacyHiddenDecrypt';
import { readLibraryFile } from './fileCrypto';
import {
  isDatabaseEncrypted,
  verifyPassword,
  initFileEncryption,
  enableEncryption,
  changePassword,
  disableEncryption,
} from './appEncryption';
import {
  getEffectiveDbPath,
  getDefaultDbPath,
  DB_SUBFOLDER,
  dbPathInsideFolder,
  migrateLegacyDefaultDbLocation,
  isUnderDir,
  isUsingDefaultLocation,
  setDbPath,
  resetToDefaultDbPath,
  revealDbInFileManager,
  enforceDevDatabaseIsolation,
  isPackagedDatabasePath,
  getEffectiveOllamaHost,
  isUsingDefaultOllamaHost,
  setOllamaHost,
  resetOllamaHost,
  getEffectiveChatterboxHost,
  isUsingDefaultChatterboxHost,
  setChatterboxHost,
  resetChatterboxHost,
  getNarratorVoice,
  setNarratorVoice,
  getCloneVoiceNames,
  setCloneVoiceName,
  removeCloneVoiceName,
  getStoredZoomLevel,
  setStoredZoomLevel,
  isEmbeddingModelPromptSuppressed,
  setEmbeddingModelPromptSuppressed,
  getConfiguredMemoryEmbeddingModel,
  getConfiguredMemoryExtractionModel,
  setConfiguredMemoryExtractionModel,
  getSceneSuggestionsEnabled,
  setSceneSuggestionsEnabled,
  getContextWindow,
  setContextWindow,
  isUsingDefaultMemoryEmbeddingModel,
  setConfiguredMemoryEmbeddingModel,
  resetMemoryEmbeddingModel,
  getChatRetentionState,
  getConciseReplies,
  setConciseReplies,
  getNarrationPov,
  setNarrationPov,
  getAssistantSettings,
  setAssistantSettings,
} from './dbLocation';
import { openWithRecovery } from './dbRecovery';
import { migrateImagePathsToCanonicalDir } from './imagePathMigration';
import { migrateTtsPathsToCanonicalDir } from './ttsPathMigration';
import { CharacterService } from './database/characterService';
import { CharacterFieldService } from './database/characterFieldService';
import { FieldVersionService } from './database/fieldVersionService';
import { CharacterImageService } from './database/characterImageService';
import { PersonaImageService } from './database/personaImageService';
import { PersonaFieldVersionService } from './database/personaFieldVersionService';
import { ScenarioService } from './database/scenarioService';
import { GroupService } from './database/groupService';
import { ScenarioImageService } from './database/scenarioImageService';
import { ImageCropService } from './database/imageCropService';
import { ModelSamplerService } from './database/modelSamplerService';
import { ConversationService } from './database/conversationService';
import { LorebookService } from './database/lorebookService';
import { SecurityService } from './database/securityService';
import {
  startChatRetention,
  stopChatRetention,
  saveChatRetentionRules,
  runChatRetention,
  getRetentionProgress,
  previewRetentionMatches,
  setRetentionActiveConversation,
} from './chatRetention';
import { PromptBuilder } from './chat/promptBuilder';
import { estimateTokens } from './chat/loreMatcher';
import { PromptSettingsService, ResettableField } from './database/promptSettingsService';
import { PromptFieldVersionService } from './database/promptFieldVersionService';
import { DEFAULT_STOP_PHRASES } from './chat/promptTemplates';
import { PromptTemplates, StopPhraseSettings, TEMPLATE_FIELD_KEYS } from '../shared/types/promptTemplates';
import { OllamaClient, DEFAULT_OLLAMA_HOST } from './chat/ollamaClient';
import {
  ChatterboxBusyError,
  ChatterboxCancelledError,
  ChatterboxClient,
  ChatterboxRequestError,
  ChatterboxTimeoutError,
  ChatterboxUnavailableError,
  DEFAULT_CHATTERBOX_HOST,
} from './chat/chatterboxClient';
import { textForSpeech } from '../shared/utils/ttsText';
import { normalizeCloneVoices, stemFromVoiceName } from '../shared/utils/ttsPreview';
import { FIELD_LIMITS, assertMaxLength } from '../shared/fieldLimits';
import { CharacterTtsVoice, TtsSpeakRequest, TtsStoreAudioRequest, TtsAttachAudioRequest } from '../shared/types/tts';
import { DEFAULT_EMBEDDING_MODEL, isEmbeddingModel } from '../shared/embeddingModel';
import { isHardpointReachable, openHardpoint } from './hardpointLaunch';
import { ChatSessionManager, DEFAULT_SAMPLERS } from './chat/chatSession';
import { blobToVector } from './chat/memoryRetrieval';
import { pickPrunable } from './chat/memoryExtraction';
import { AutomationRunner } from './chat/automationRunner';
import { renderRunMarkdown } from './chat/automationExport';
import { AutomationRunService } from './database/automationRunService';
import { AssistantService } from './database/assistantService';
import { AssistantManager } from './chat/assistantSession';
import { registerAssistantIpc } from './assistantIpc';
import { renderBenchmarkMarkdown, summariseModelRun } from './chat/benchmarkStats';
import type {
  AutomationExportFormat,
  AutomationProgress,
  AutomationStartRequest,
  BenchmarkDetail,
  BenchmarkProgress,
  BenchmarkStartRequest,
} from '../shared/types/automation';
import { isGuestLine } from './chat/groupHistory';
import { KvgeniusClient } from './chat/kvgeniusClient';
import { ImageGenService } from './imageGen';
import type { ImageGenAspect, ImageGenSaveTarget } from '../shared/types/imageGen';
import {
  chooseCharacterImage,
  chooseCharacterImages,
  deleteCharacterImage,
  cloneCharacterImage,
  getImagesDir,
  getImageLibraryDirs,
  copyImageIntoLibrary,
} from './images';
import { getTtsLibraryDirs, isTtsLibraryPath, writeTtsWav, concatenateWavBuffers } from './ttsAudio';
import { getHardwareSnapshot } from './hardware';
import { parseCharacterHtml, parseLorebookHtml, resolveLocalAvatarPath } from './htmlImport';
import { parseLorebookJson } from './lorebookJsonImport';
import { CreateCharacterInput, UpdateCharacterInput } from '../shared/types/character';
import { FIELD_TYPES } from '../shared/types/characterField';
import { Conversation, CreateConversationInput } from '../shared/types/conversation';
import { CreateScenarioInput, UpdateScenarioInput } from '../shared/types/scenario';
import { CreateGroupInput, UpdateGroupInput } from '../shared/types/group';
import { ImageCropLocation, SetImageCropInput } from '../shared/types/imageCrop';
import { CreateUserPersonaInput, UpdateUserPersonaInput } from '../shared/types/userPersona';
import {
  ChatSendRequest,
  ChatRegenerateRequest,
  ChatEditPriorMessageRequest,
  ChatStreamEvent,
  SamplerParams,
  TunableSamplerKey,
} from '../shared/types/chat';
import {
  CreateLorebookInput,
  UpdateLorebookInput,
  CreateLorebookEntryInput,
  UpdateLorebookEntryInput,
} from '../shared/types/lorebook';
import {
  guardCharacterCreate,
  guardCharacterUpdate,
  guardScenarioCreate,
  guardScenarioUpdate,
  guardPersonaCreate,
  guardPersonaUpdate,
  guardLorebookCreate,
  guardLorebookUpdate,
  guardLoreEntryCreate,
  guardLoreEntryUpdate,
  guardProseContent,
  guardScenarioContent,
  guardGreeting,
  guardLoreText,
  guardChatMessage,
  guardDirections,
  guardSceneNote,
  guardMood,
  guardMemory,
  guardStopPhrasesUpdate,
  guardUrl,
  guardConversationTitle,
  guardTtsVoice,
  guardCloneVoiceFilename,
  guardGroupCreate,
  guardGroupUpdate,
} from './fieldLengthGuards';
import { randomUUID } from 'crypto';
import type { DatabaseSync } from './database/sqlite';
import * as fs from 'fs';

// Packaged builds normally derive userData from productName ("RolePlaymate") while `electron .`
// uses package.json "name" -- pin packaged to roleplaymate for a stable folder name. Dev uses
// roleplaymate-dev with its own app-config.json and default db; nothing is copied from release.
app.setName(app.isPackaged ? 'roleplaymate' : 'roleplaymate-dev');

const DEV_SERVER_URL = 'http://localhost:5173';
const REPO_URL = 'https://github.com/gerp93/RolePlaymate';
const ISSUES_URL = `${REPO_URL}/issues`;
const CLONE_VOICE_MAX_BYTES = 20 * 1024 * 1024;

/** Filename Chatterbox will store. The required voice name becomes the stem; the source
 * file keeps its .wav/.mp3 extension. */
function cloneUploadFilename(sourcePath: string, voiceName: string): string {
  const sourceExt = path.extname(sourcePath).toLowerCase();
  const stem = stemFromVoiceName(voiceName);
  if (!stem) throw new Error('Voice name must contain letters or numbers.');
  return `${stem}${sourceExt}`;
}

/** macOS bundle/package extensions that `open` (and so shell.openPath) acts on -- launching an
 * application, or handing a .pkg to Installer -- rather than revealing in Finder. Every one of
 * these is a *directory*, so an isDirectory() check alone cannot tell a folder apart from an
 * application. This list is the fast, obvious half of the check; resolveOpenableDirectory below
 * is the half that does not depend on knowing every extension Apple ships. */
const MACOS_LAUNCHABLE_BUNDLE_EXTENSIONS = new Set([
  '.app',
  '.command',
  '.workflow',
  '.action',
  '.prefpane',
  '.appex',
  '.service',
  '.wdgt',
  '.pkg',
  '.mpkg',
]);

/** A bundle of any kind carries Contents/Info.plist. Checking for it catches bundle types the
 * extension list above does not name (.scptd, .saver, .qlgenerator, and whatever ships next),
 * so the guard does not depend on an exhaustive denylist. A plain folder of audio files has no
 * such file. */
function looksLikeBundle(dir: string): boolean {
  return fs.existsSync(path.join(dir, 'Contents', 'Info.plist'));
}

/**
 * The real, symlink-free directory `candidate` refers to, or null when it is not a directory
 * this app should hand to shell.openPath.
 *
 * Returns the resolved path rather than a boolean because the caller must open *that* path:
 * checking one path and opening another is what made the two previous versions of this guard
 * bypassable. `fs.realpathSync` is the load-bearing call -- `statSync` follows symlinks while
 * `path.extname` reads the lexical name, so a symlink innocently named "reference_audio"
 * pointing at an .app satisfied both an extension denylist and an isDirectory() test, and then
 * got launched. Resolving first means the extension and bundle-marker tests below see what will
 * actually be opened.
 */
function resolveOpenableDirectory(candidate: string): string | null {
  if (!path.isAbsolute(candidate)) return null;
  let real: string;
  try {
    real = fs.realpathSync(candidate);
    if (!fs.statSync(real).isDirectory()) return null;
  } catch {
    return null;
  }
  if (MACOS_LAUNCHABLE_BUNDLE_EXTENSIONS.has(path.extname(real).toLowerCase())) return null;
  if (looksLikeBundle(real)) return null;
  return real;
}

function chatterboxCloneErrorMessage(error: unknown, kind: 'import' | 'delete'): string {
  if (error instanceof ChatterboxRequestError) {
    const body = error.message;
    if (
      kind === 'delete' &&
      /HTTP 404/.test(body) &&
      /"Not Found"/i.test(body) &&
      !/reference audio/i.test(body)
    ) {
      return 'This Chatterbox server has no delete API yet. Restart Chatterbox after updating it, or delete the file from its reference_audio folder.';
    }
    const detail = body.match(/"detail"\s*:\s*"([^"]+)"/);
    if (detail?.[1]) return detail[1];
    const afterStatus = body.replace(/^Chatterbox HTTP \d+:\s*/, '').trim();
    return afterStatus || body;
  }
  return error instanceof Error
    ? error.message
    : kind === 'import'
      ? 'Could not import clip.'
      : 'Could not delete clip.';
}

// Portrait <img> tags load through this instead of a raw `file://` src. Electron refuses to
// load `file://` subresources from a page whose own origin isn't `file:` -- true of the dev
// window, which loads Vite's `http://localhost:5173`, so portraits rendered fine in a
// packaged build (loaded via `file://`) but silently failed under `npm run dev`. A custom
// scheme carries no such restriction and behaves identically in both. Must be registered
// before the app is ready.
protocol.registerSchemesAsPrivileged([
  { scheme: 'rpimage', privileges: { secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

// Without this, a second launch (a second double-click, or Windows re-running the exe after
// an install) starts a whole second process rather than reusing the first. If the first one
// is stuck -- see the startup error handling below -- every relaunch attempt just adds
// another silent zombie process instead of surfacing anything, which is exactly what a
// process list showing several idle copies with no window looks like.
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

/**
 * Writes a line to `userData/main.log` and, before any window exists to show a dialog to,
 * writes to stderr too. `userData` is created lazily by Electron itself, so this never
 * assumes the directory is already there.
 *
 * Startup failures here previously vanished: `app.whenReady().then(...)` had no `.catch`,
 * so a thrown error (a locked or corrupted database file, a malformed app-config.json, an
 * antivirus/sync-folder file lock) rejected into nothing. The process stayed alive as an
 * Electron process with no window and no visible error -- indistinguishable from "frozen".
 */
function logStartupFailure(context: string, error: unknown): void {
  const message = error instanceof Error ? (error.stack ?? error.message) : String(error);
  const line = `[${new Date().toISOString()}] ${context}: ${message}\n`;
  process.stderr.write(line);
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.appendFileSync(path.join(app.getPath('userData'), 'main.log'), line);
  } catch {
    // The log write itself failing (e.g. the same locked-folder problem that caused the
    // original error) must not stop the dialog below from at least trying to show.
  }
}

function showStartupFailureDialog(error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  dialog.showErrorBox(
    'RolePlaymate failed to start',
    `${message}\n\nDetails were written to:\n${path.join(app.getPath('userData'), 'main.log')}`
  );
}

/**
 * Opens the database, recovering when the configured path can't be reached -- most commonly
 * a custom location (dbLocation.setDbPath) on a drive or network share that isn't currently
 * connected. Without this, that failure fell through to the generic startup dialog above and
 * quit: there was no way to go mount the drive and try again short of relaunching the app.
 *
 * Retry re-reads the path each attempt, so it also covers "I fixed it, try again" for a
 * transient permission or lock issue on the default location, not just missing drives.
 */
function openDatabaseWithRecovery(password?: string): DatabaseSync {
  return openWithRecovery<DatabaseSync>({
    getPath: getEffectiveDbPath,
    // The password only applies to an encrypted file; handing it to a plain one (say, a
    // location picked during recovery) would make the driver reject a perfectly good database.
    open: (dbPath) => initDatabase(dbPath, isDatabaseEncrypted(dbPath) ? password : undefined),
    promptUser: (dbPath, error) => {
      logStartupFailure('database open', error);
      const message = error instanceof Error ? error.message : String(error);
      const choice = dialog.showMessageBoxSync({
        type: 'error',
        title: 'Database not found',
        message: "RolePlaymate can't open its database.",
        detail:
          `Location: ${dbPath}\n\n${message}\n\n` +
          'If this is on a drive or network location that isn’t currently connected, ' +
          'connect it and choose Retry. Otherwise choose a different location.',
        buttons: ['Retry', 'Choose Database Location…', 'Quit'],
        defaultId: 0,
        cancelId: 2,
      });
      return choice === 0 ? 'retry' : choice === 1 ? 'choose' : 'quit';
    },
    pickNewPath: () => {
      const picked = dialog.showOpenDialogSync({
        title: 'Choose a parent folder for the RolePlaymate database',
        message: `A '${DB_SUBFOLDER}' folder will be created inside the folder you pick.`,
        defaultPath: path.dirname(path.dirname(getDefaultDbPath())),
        properties: ['openDirectory', 'createDirectory'],
      });
      return picked && picked.length > 0 ? dbPathInsideFolder(picked[0]) : null;
    },
    // setDbPath copies the current file to the new location when one exists there -- but the
    // path we're recovering from is by definition unreachable, so fs.existsSync on it just
    // returns false (it doesn't throw) and this adopts the new path outright, same as picking
    // a location for the first time from Settings.
    adoptPath: setDbPath,
    onGiveUp: (error) => {
      showStartupFailureDialog(error);
      app.quit();
    },
  });
}

/**
 * One-time upgrade from the old per-row hidden-content encryption (see legacyHiddenDecrypt.ts).
 * Runs before any service reads the database, because until it finishes a hidden item's text
 * is still ciphertext. Nearly everyone still has the seeded default PIN, so that is tried
 * silently first and most people are never asked. Skipping leaves the ciphertext alone and
 * asks again next launch -- nothing is lost, those items just stay unreadable until then.
 */
async function upgradeLegacyHiddenContent(database: DatabaseSync, security: SecurityService): Promise<void> {
  if (!needsLegacyDecrypt(database)) return;

  let pin: string | null = security.verifyPin('1234') ? '1234' : null;
  if (pin === null) {
    pin = await promptForPassword((candidate) => security.verifyPin(candidate), {
      heading: 'Finish upgrading',
      body:
        'Hiding an item no longer encrypts it; app encryption is a separate setting now. ' +
        'Enter your Hidden Items PIN once so your existing hidden items can be converted.',
      placeholder: 'Hidden Items PIN',
      submitLabel: 'Continue',
      cancelLabel: 'Skip for now',
      wrongMessage: 'Incorrect PIN.',
    });
  }
  if (pin === null) return;
  decryptLegacyContent(database, pin);
}

process.on('uncaughtException', (error) => {
  logStartupFailure('uncaughtException', error);
  showStartupFailureDialog(error);
  app.quit();
});

let mainWindow: BrowserWindow | null = null;
let db: DatabaseSync | null = null;
let characterService: CharacterService;
let fieldService: CharacterFieldService;
let fieldVersionService: FieldVersionService;
let characterImageService: CharacterImageService;
let personaImageService: PersonaImageService;
let personaFieldVersionService: PersonaFieldVersionService;
let scenarioService: ScenarioService;
let groupService: GroupService;
let scenarioImageService: ScenarioImageService;
let imageCropService: ImageCropService;
let modelSamplerService: ModelSamplerService;
let conversationService: ConversationService;
let promptBuilder: PromptBuilder;
let promptSettingsService: PromptSettingsService;
let promptFieldVersionService: PromptFieldVersionService;
let ollamaClient: OllamaClient;
let chatterboxClient: ChatterboxClient;
let chatSessions: ChatSessionManager;
let automationRunService: AutomationRunService;
let automationRunner: AutomationRunner;
let assistantService: AssistantService;
let assistantManager: AssistantManager;
let imageGen: ImageGenService;
let lorebookService: LorebookService;
let securityService: SecurityService;

/** Skip persisting zoom while applying the stored level on load. */
let applyingStoredZoom = false;

function focusedWindow(): BrowserWindow | null {
  return BrowserWindow.getFocusedWindow() ?? mainWindow;
}

function zoomIn(): void {
  const win = focusedWindow();
  if (!win) return;
  win.webContents.setZoomLevel(win.webContents.getZoomLevel() + 0.5);
}

function zoomOut(): void {
  const win = focusedWindow();
  if (!win) return;
  win.webContents.setZoomLevel(win.webContents.getZoomLevel() - 0.5);
}

function resetZoom(): void {
  const win = focusedWindow();
  if (!win) return;
  win.webContents.setZoomLevel(0);
}

function navigateToAbout(): void {
  const win = focusedWindow();
  if (!win) return;
  void win.webContents.executeJavaScript("window.location.hash = '#/about'");
  win.focus();
}

function openExternalUrl(url: string): void {
  if (!isSafeExternalUrl(url)) return;
  void shell.openExternal(url);
}

/** Electron's zoomIn role binds CmdOrCtrl+= only; Ctrl++ (Shift+=) needs its own accelerator. */
const ZOOM_IN_ITEMS: Electron.MenuItemConstructorOptions[] = [
  { label: 'Zoom In', accelerator: 'CmdOrCtrl+=', click: () => zoomIn() },
  { label: 'Zoom In', accelerator: 'CmdOrCtrl+Shift+=', visible: false, click: () => zoomIn() },
  { label: 'Zoom In', accelerator: 'CmdOrCtrl+numadd', visible: false, click: () => zoomIn() },
];

function setupApplicationMenu(): void {
  const isMac = process.platform === 'darwin';

  const viewMenu: Electron.MenuItemConstructorOptions = {
    label: 'View',
    submenu: [
      ...(!app.isPackaged
        ? [
            { role: 'reload' as const },
            { role: 'forceReload' as const },
            { role: 'toggleDevTools' as const },
            { type: 'separator' as const },
          ]
        : []),
      ...ZOOM_IN_ITEMS,
      { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-', click: () => zoomOut() },
      {
        label: 'Zoom Out',
        accelerator: 'CmdOrCtrl+numsub',
        visible: false,
        click: () => zoomOut(),
      },
      { label: 'Actual Size', accelerator: 'CmdOrCtrl+0', click: () => resetZoom() },
      { type: 'separator' as const },
      { role: 'togglefullscreen' as const },
    ],
  };

  const helpMenu: Electron.MenuItemConstructorOptions = {
    label: 'Help',
    role: 'help',
    submenu: [
      {
        label: 'Guides & FAQ',
        click: () => navigateToAbout(),
      },
      { type: 'separator' as const },
      {
        label: 'GitHub Repository',
        click: () => openExternalUrl(REPO_URL),
      },
      {
        label: 'Report an Issue',
        click: () => openExternalUrl(ISSUES_URL),
      },
      { type: 'separator' as const },
      {
        label: `Version ${app.getVersion()}`,
        enabled: false,
      },
    ],
  };

  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { role: 'about' as const },
              { type: 'separator' as const },
              { role: 'services' as const },
              { type: 'separator' as const },
              { role: 'hide' as const },
              { role: 'hideOthers' as const },
              { role: 'unhide' as const },
              { type: 'separator' as const },
              { role: 'quit' as const },
            ],
          },
        ]
      : []),
    viewMenu,
    helpMenu,
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function attachContextMenu(win: BrowserWindow): void {
  win.webContents.on('context-menu', (_event, params) => {
    const menu = new Menu();

    for (const suggestion of params.dictionarySuggestions) {
      menu.append(
        new MenuItem({
          label: suggestion,
          click: () => win.webContents.replaceMisspelling(suggestion),
        })
      );
    }

    if (params.misspelledWord) {
      menu.append(
        new MenuItem({
          label: 'Add to dictionary',
          click: () => {
            win.webContents.session.addWordToSpellCheckerDictionary(params.misspelledWord!);
          },
        })
      );
    }

    if (params.dictionarySuggestions.length > 0 || params.misspelledWord) {
      menu.append(new MenuItem({ type: 'separator' }));
    }

    if (params.isEditable) {
      if (params.editFlags.canCut) {
        menu.append(new MenuItem({ role: 'cut' }));
      }
      if (params.editFlags.canCopy) {
        menu.append(new MenuItem({ role: 'copy' }));
      }
      if (params.editFlags.canPaste) {
        menu.append(new MenuItem({ role: 'paste' }));
      }
      if (params.editFlags.canSelectAll) {
        menu.append(new MenuItem({ role: 'selectAll' }));
      }
    }

    if (menu.items.length === 0) return;
    menu.popup({ window: win });
  });
}

function attachZoomPersistence(win: BrowserWindow): void {
  win.webContents.on('zoom-changed', () => {
    if (applyingStoredZoom) return;
    setStoredZoomLevel(win.webContents.getZoomLevel());
  });

  // Menu accelerators miss Ctrl+Shift+= (the + key) on some Windows layouts.
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || !(input.control || input.meta) || !input.shift) return;

    const isPlusKey = input.key === '+' || input.key === '=' || input.code === 'Equal';
    if (!isPlusKey) return;

    event.preventDefault();
    win.webContents.setZoomLevel(win.webContents.getZoomLevel() + 0.5);
  });

  win.webContents.once('did-finish-load', () => {
    const level = getStoredZoomLevel();
    if (level === 0) return;
    applyingStoredZoom = true;
    win.webContents.setZoomLevel(level);
    applyingStoredZoom = false;
  });
}

/** Only ever hand a plain web URL to the system browser. Without the scheme check, anything
 * that reaches openExternalUrl -- including a `file:` or shell-handler URL -- would be opened
 * by the OS with whatever application claims it. */
function isSafeExternalUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/** Whether a navigation target is still this app's own UI. In-app navigation is React Router's
 * hash routing, so the dev server's origin (or, when packaged, the bundled renderer directory)
 * is the whole allowed set. `file:` URLs all report an origin of "null", so they can't be
 * compared by origin -- a packaged build has to check the path itself, or every file on disk
 * would count as same-origin. */
function isOwnAppUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }

  if (!app.isPackaged) return parsed.origin === new URL(DEV_SERVER_URL).origin;
  if (parsed.protocol !== 'file:') return false;

  const rendererDir = path.resolve(__dirname, '../../renderer');
  let target: string;
  try {
    // fileURLToPath, not pathname: on Windows a file URL's pathname is "/C:/...", which
    // path.resolve would read as a root-relative path on the current drive.
    target = path.resolve(fileURLToPath(parsed));
  } catch {
    return false;
  }
  return target.startsWith(rendererDir + path.sep);
}

/**
 * The two Electron navigation defaults this app does not want.
 *
 * `window.open`/`target="_blank"` defaults to opening a second in-app Chromium window on the
 * target URL (the Chatterbox and repository links in Settings/About do exactly this today);
 * external links belong in the user's own browser instead. And nothing normally stops the
 * renderer from navigating the main window away from the app -- `will-navigate` keeps it on
 * its own origin, so a stray link or injected href can't replace the UI with remote content
 * that would then be sitting in a window with a preload bridge attached.
 */
function attachNavigationGuards(win: BrowserWindow): void {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isSafeExternalUrl(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, url) => {
    if (isOwnAppUrl(url)) return;
    event.preventDefault();
    if (isSafeExternalUrl(url)) void shell.openExternal(url);
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1300,
    height: 860,
    minWidth: 900,
    minHeight: 600,
    icon: path.join(__dirname, '../../../assets/icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      spellcheck: true,
    },
    titleBarStyle: 'default',
    backgroundColor: '#f5f5f5',
  });

  attachZoomPersistence(mainWindow);
  attachContextMenu(mainWindow);
  attachNavigationGuards(mainWindow);

  if (!app.isPackaged) {
    mainWindow.loadURL(DEV_SERVER_URL);
    mainWindow.webContents.openDevTools();
  } else {
    mainWindow.loadFile(path.join(__dirname, '../../renderer/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function setupAutoUpdater() {
  if (!app.isPackaged) return;

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('update-downloaded', (info) => {
    dialog
      .showMessageBox(mainWindow!, {
        type: 'info',
        title: 'Update ready',
        message: `RolePlaymate ${info.version} has been downloaded.`,
        detail: 'Restart now to install it, or it will install automatically the next time you quit.',
        buttons: ['Restart Now', 'Later'],
        defaultId: 0,
        cancelId: 1,
      })
      .then((result) => {
        if (result.response === 0) {
          autoUpdater.quitAndInstall();
        }
      });
  });

  autoUpdater.on('error', (err) => {
    console.error('Auto-update error:', err);
  });

  autoUpdater.checkForUpdates().catch((err) => {
    console.error('Failed to check for updates:', err);
  });
}

interface UpdateCheckResult {
  status: 'available' | 'not-available' | 'error' | 'unsupported';
  version?: string;
  message?: string;
}

function checkForUpdatesNow(): Promise<UpdateCheckResult> {
  if (!app.isPackaged) {
    return Promise.resolve({ status: 'unsupported' });
  }

  return new Promise((resolve) => {
    const cleanup = () => {
      autoUpdater.removeListener('update-available', onAvailable);
      autoUpdater.removeListener('update-not-available', onNotAvailable);
      autoUpdater.removeListener('error', onError);
    };
    const onAvailable = (info: { version: string }) => {
      cleanup();
      resolve({ status: 'available', version: info.version });
    };
    const onNotAvailable = () => {
      cleanup();
      resolve({ status: 'not-available' });
    };
    const onError = (err: Error) => {
      cleanup();
      const message = err?.message ?? String(err);
      resolve({
        status: 'error',
        message: message.includes('Cannot find latest')
          ? 'A new version may still be uploading -- try again in a few minutes.'
          : message,
      });
    };

    autoUpdater.once('update-available', onAvailable);
    autoUpdater.once('update-not-available', onNotAvailable);
    autoUpdater.once('error', onError);
    autoUpdater.checkForUpdates().catch(onError);
  });
}

/** False until the main window exists. Closing the unlock window (which happens on a
 * successful unlock, before the main window is created) must not count as "all windows
 * closed" and quit the app. */
let startupComplete = false;

/** Serves a library file, decrypting it when encryption is on. Handles `Range` requests
 * itself because <audio> issues them for seeking, and the encrypted bytes can't be handed to
 * `net.fetch(file://)` (which would serve ciphertext). */
function serveLibraryFile(filePath: string, rangeHeader: string | null): Response {
  let bytes: Buffer;
  try {
    bytes = readLibraryFile(filePath);
  } catch {
    return new Response('Not found', { status: 404 });
  }
  const headers: Record<string, string> = {
    'Content-Type': MIME_BY_EXTENSION[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream',
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
  };
  const match = rangeHeader ? /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim()) : null;
  if (match && (match[1] !== '' || match[2] !== '')) {
    const size = bytes.length;
    let start = match[1] === '' ? size - Number(match[2]) : Number(match[1]);
    let end = match[1] === '' || match[2] === '' ? size - 1 : Number(match[2]);
    start = Math.max(0, start);
    end = Math.min(size - 1, end);
    if (start > end || start >= size) {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
    }
    return new Response(new Uint8Array(bytes.subarray(start, end + 1)), {
      status: 206,
      headers: { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) },
    });
  }
  return new Response(new Uint8Array(bytes), { status: 200, headers: { ...headers, 'Content-Length': String(bytes.length) } });
}

const MIME_BY_EXTENSION: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
};

app.whenReady().then(async () => {
  session.defaultSession.setSpellCheckerLanguages(['en-US']);
  enforceDevDatabaseIsolation();
  // Before anything reads the db path or opens a connection -- including the encryption check
  // below, which inspects the file. Throws (and so stops startup) rather than risk a fresh,
  // empty database appearing at the new path; see the function for why that can't lose data.
  migrateLegacyDefaultDbLocation();
  // The path is the whole opaque, percent-encoded remainder after `rpimage://` (see toImageUrl
  // in the renderer) -- resolved and re-checked against the images and tts directories rather
  // than trusted outright, since the request still originates from renderer-controlled code.
  protocol.handle('rpimage', (request) => {
    const encoded = request.url.slice('rpimage://'.length).replace(/\/+$/, '');
    const requested = path.resolve(decodeURIComponent(encoded));
    const allowed = [...getImageLibraryDirs(), ...getTtsLibraryDirs()].some((dir) =>
      isUnderDir(requested, dir)
    );
    if (!allowed) {
      return new Response('Forbidden', { status: 403 });
    }
    return serveLibraryFile(requested, request.headers.get('range'));
  });

  // Whole-app encryption gate. Everything below -- the database, every service, IPC handlers,
  // the retention timer, the Ollama/Chatterbox auto-launch -- only starts after this resolves,
  // so an encrypted library exposes nothing until the password is right.
  let unlockPassword: string | undefined;
  if (isDatabaseEncrypted(getEffectiveDbPath())) {
    const dbPathAtLaunch = getEffectiveDbPath();
    const entered = await promptForPassword((pw) => verifyPassword(dbPathAtLaunch, pw));
    if (entered === null) {
      app.quit();
      return;
    }
    unlockPassword = entered;
  }

  db = openDatabaseWithRecovery(unlockPassword);
  unlockPassword = undefined;
  initFileEncryption(db, isDatabaseEncrypted(getEffectiveDbPath()));
  const imageMigration = migrateImagePathsToCanonicalDir(db);
  migrateTtsPathsToCanonicalDir(db);
  if (!app.isPackaged && imageMigration.missing > 0) {
    dialog.showMessageBoxSync({
      type: 'warning',
      title: 'Dev portraits missing',
      message: `${imageMigration.missing} portrait file(s) are not in your dev images folder.`,
      detail:
        `Dev only loads images from:\n${getImagesDir()}\n\n` +
        'Copy your dev-only images there (same filenames as in the database). ' +
        'Dev never reads from the packaged app.',
      buttons: ['OK'],
    });
  }
  // SecurityService first -- the services that let you hide items consult it before allowing a
  // hide or unhide (the Hidden Items PIN is a privacy screen, not encryption).
  securityService = new SecurityService(db);
  await upgradeLegacyHiddenContent(db, securityService);
  fieldVersionService = new FieldVersionService(db);
  characterService = new CharacterService(db, securityService);
  fieldService = new CharacterFieldService(db);
  characterImageService = new CharacterImageService(db);
  personaImageService = new PersonaImageService(db);
  personaFieldVersionService = new PersonaFieldVersionService(db);
  scenarioService = new ScenarioService(db, securityService);
  groupService = new GroupService(db, securityService);
  scenarioImageService = new ScenarioImageService(db);
  imageCropService = new ImageCropService(db);
  conversationService = new ConversationService(db, securityService, personaFieldVersionService);
  promptSettingsService = new PromptSettingsService(db);
  promptFieldVersionService = new PromptFieldVersionService(db);
  promptBuilder = new PromptBuilder(
    characterService,
    fieldService,
    fieldVersionService,
    promptSettingsService,
    promptFieldVersionService
  );
  // A function, not a resolved string, so a host change from the settings page (see
  // ollamaHost:set below) takes effect on the client's very next request -- no restart, unlike
  // the db path, which OllamaClient never caches for that reason.
  ollamaClient = new OllamaClient(getEffectiveOllamaHost, getContextWindow);
  chatterboxClient = new ChatterboxClient(getEffectiveChatterboxHost);
  // KVGenius writes mcp-api.json into its own userData folder: `kvgenius` when packaged,
  // `kvgenius-dev` from source. Try the installed app first.
  imageGen = new ImageGenService(
    new KvgeniusClient(() =>
      ['kvgenius', 'kvgenius-dev'].map((name) => path.join(app.getPath('appData'), name, 'mcp-api.json'))
    )
  );
  lorebookService = new LorebookService(db, securityService);
  modelSamplerService = new ModelSamplerService(db);
  chatSessions = new ChatSessionManager(
    conversationService,
    promptBuilder,
    ollamaClient,
    lorebookService,
    modelSamplerService,
    scenarioService,
    groupService,
    characterService
  );
  automationRunService = new AutomationRunService(db);
  automationRunService.markStaleRunsInterrupted();
  automationRunService.markStaleBenchmarksInterrupted();
  automationRunner = new AutomationRunner(
    chatSessions,
    conversationService,
    scenarioService,
    characterService,
    automationRunService,
    app.getVersion()
  );
  assistantService = new AssistantService(db);
  const libraryServices = {
    db,
    characters: characterService,
    fields: fieldService,
    fieldVersions: fieldVersionService,
    conversations: conversationService,
    personaVersions: personaFieldVersionService,
    scenarios: scenarioService,
    groups: groupService,
    lorebooks: lorebookService,
    security: securityService,
  };
  assistantManager = new AssistantManager(assistantService, ollamaClient, libraryServices, getAssistantSettings);

  registerIPCHandlers();
  registerAssistantIpc({
    store: assistantService,
    manager: assistantManager,
    library: libraryServices,
    assertNoSpeedTest,
    getSettings: getAssistantSettings,
    setSettings: setAssistantSettings,
  });

  startChatRetention({
    conversations: conversationService,
    lorebooks: lorebookService,
    isGenerating: (id) => chatSessions.isGenerating(id),
    dropSession: (id) => chatSessions.dropSession(id),
    broadcastDeleted: (deletedIds) => {
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) {
          win.webContents.send('conversations:retention-cleaned', { deletedIds });
        }
      }
    },
    broadcastProgress: (progress) => {
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) {
          win.webContents.send('retention:progress', progress);
        }
      }
    },
  });

  setupApplicationMenu();
  createWindow();
  startupComplete = true;
  setupAutoUpdater();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
}).catch((error) => {
  // Anything above -- most plausibly `initDatabase()` hitting a locked, corrupted, or
  // permission-denied database file -- used to reject this promise with nothing downstream
  // to catch it. The process survived with no window and no error, which looks exactly like
  // "the app doesn't open": alive in the task list, using almost no resources, forever.
  logStartupFailure('startup', error);
  showStartupFailureDialog(error);
  app.quit();
});

app.on('window-all-closed', () => {
  if (startupComplete && process.platform !== 'darwin') {
    app.quit();
  }
});

// Closing the database belongs here rather than in `window-all-closed`: on macOS that fires
// without quitting, and a closed handle would break the `activate` -> createWindow path.
app.on('before-quit', () => {
  stopChatRetention();
  closeDatabase();
  db = null;
});

function registerIPCHandlers() {
  // Character handlers
  ipcMain.handle('characters:getAll', () => characterService.getAllCharacters());
  ipcMain.handle('characters:getById', (_, id: string) => characterService.getCharacterById(id));

  // Backs the Characters page's "Show Issues" toggle -- computed on demand rather than kept
  // live on every card, so a library with a lot of characters doesn't pay this on every load.
  // Only flags things a real conversation would notice missing, plus placeholder names left
  // over from HTML import ("Imported Character"/"Imported Scenario") or the old scenario/
  // greeting migration ("Default") that the user likely never got around to renaming.
  ipcMain.handle('characters:getIssues', () => {
    const issues: Record<string, string[]> = {};

    for (const character of characterService.getAllCharacters()) {
      const list: string[] = [];

      if (character.name.trim() === 'Imported Character') {
        list.push('Name not detected on import');
      }

      if (characterImageService.getImagesByCharacter(character.id).length === 0) {
        list.push('No portrait');
      }

      const fields = fieldService.getFieldsByCharacter(character.id);
      for (const fieldType of FIELD_TYPES) {
        const field = fields.find((f) => f.fieldType === fieldType);
        const active = field && fieldVersionService.getVersionsByField(field.id).find((v) => v.isActive);
        if (!active?.content.trim()) {
          list.push(fieldType === 'personality' ? 'No personality text' : 'No example dialogue');
        }
      }

      // Individually-hidden scenarios are skipped while locked -- their decrypted content
      // would just be raw ciphertext, which would misreport as present or missing at random.
      const scenarios = scenarioService
        .getScenariosByCharacter(character.id)
        .filter((s) => !s.isHidden || securityService.isUnlocked());

      if (scenarios.length === 0) {
        list.push('No scenario');
      } else {
        let missingText = 0;
        let missingGreeting = 0;
        let missingImage = 0;
        let placeholderName = 0;
        for (const scenario of scenarios) {
          if (!scenarioService.getActiveContent(scenario.id).trim()) missingText++;
          if (!scenarioService.getActiveGreeting(scenario.id).trim()) missingGreeting++;
          if (scenarioImageService.getImagesByScenario(scenario.id).length === 0) missingImage++;
          if (scenario.name === 'Imported Scenario' || scenario.name === 'Default') placeholderName++;
        }
        if (missingText > 0) list.push(`${missingText} scenario${missingText === 1 ? '' : 's'} missing text`);
        if (missingGreeting > 0)
          list.push(`${missingGreeting} scenario${missingGreeting === 1 ? '' : 's'} missing greeting`);
        if (missingImage > 0)
          list.push(`${missingImage} scenario${missingImage === 1 ? '' : 's'} missing an image`);
        if (placeholderName > 0)
          list.push(`${placeholderName} scenario${placeholderName === 1 ? '' : 's'} still has a placeholder name`);
      }

      if (list.length > 0) issues[character.id] = list;
    }

    return issues;
  });

  // A rough token-count range for this character's own contribution to the system prompt --
  // character fields plus characterInstructions stay fixed, but [SCENARIO] varies by which of
  // the character's scenarios (or none) ends up selected on a conversation, so the range spans
  // every one of those combinations rather than a single number. Deliberately excludes
  // persona/lore/memories/directions -- those are per-conversation, not per-character, and
  // folding them in would turn an already-approximate number into a meaningless spread. No
  // real tokenizer is available (the app works with Ollama absent), so this is the same
  // chars/4 heuristic loreMatcher already uses to budget lore.
  const characterTokenRange = (characterId: string) => {
    const scenarios = scenarioService
      .getScenariosByCharacter(characterId)
      .filter((s) => !s.isHidden || securityService.isUnlocked());
    const scenarioContents: (string | null)[] = [null, ...scenarios.map((s) => scenarioService.getActiveContent(s.id))];

    const estimates = scenarioContents.map((scenarioContent) =>
      estimateTokens(promptBuilder.buildSystemPrompt(characterId, { scenarioContent }).prompt)
    );
    return { low: Math.min(...estimates), high: Math.max(...estimates) };
  };
  ipcMain.handle('characters:getTokenEstimate', (_, characterId: string) => characterTokenRange(characterId));

  // Same estimate for every character at once, for the Characters grid -- one round trip
  // instead of one per card. Hidden characters are skipped while locked (their content is
  // ciphertext and the grid doesn't show them anyway).
  ipcMain.handle('characters:getAllTokenEstimates', () => {
    const result: Record<string, { low: number; high: number }> = {};
    for (const character of characterService.getAllCharacters()) {
      if (character.isHidden && !securityService.isUnlocked()) continue;
      result[character.id] = characterTokenRange(character.id);
    }
    return result;
  });

  // Creating a character also creates its fixed fields (personality/greeting/dialogue), each
  // with a blank first version -- unlike TrackDraft's freely-added Parts, a character's fields
  // are a fixed set, so there's no separate "add field" action. Scenario is not among them --
  // it's a separate 1-to-N entity the user adds explicitly (see scenarios:create).
  ipcMain.handle('characters:create', (_, input: CreateCharacterInput) =>
    transaction(db!, () => {
      guardCharacterCreate(input);
      const character = characterService.createCharacter(input);
      for (const fieldType of FIELD_TYPES) {
        const field = fieldService.createField(character.id, fieldType);
        fieldVersionService.createVersion({ fieldId: field.id, content: '' });
      }
      return character;
    })
  );

  ipcMain.handle('characters:update', (_, id: string, input: UpdateCharacterInput) => {
    guardCharacterUpdate(input);
    return characterService.updateCharacter(id, input);
  });

  ipcMain.handle('characters:promoteQuick', (_, id: string) => characterService.promoteQuick(id));

  ipcMain.handle('characters:setHidden', (_, id: string, hidden: boolean) =>
    characterService.setHidden(id, hidden)
  );

  // Clones a character's name (suffixed), every portrait image, and every field's full
  // version history into a brand-new character -- independent from the source from that
  // point on.
  ipcMain.handle('characters:clone', (_, id: string) => {
    const source = characterService.getCharacterById(id);
    if (!source) {
      throw new Error(`Character with id ${id} not found`);
    }

    // Copy the image files up front, outside the transaction: file writes can't be rolled
    // back, so doing them inside would leave the DB consistent but the disk not. If the
    // transaction below fails, these copies are orphaned in userData/images -- unreferenced
    // and harmless, which is a better trade than the machinery to undo them.
    const clonedImagePaths = characterImageService
      .getImagesByCharacter(source.id)
      .map((image) => cloneCharacterImage(image.path))
      .filter((clonedPath): clonedPath is string => clonedPath !== null);

    const sourceFields = fieldService.getFieldsByCharacter(source.id);
    const sourceVersionsByType = new Map(
      FIELD_TYPES.map((fieldType) => {
        const sourceField = sourceFields.find((f) => f.fieldType === fieldType);
        return [fieldType, sourceField ? fieldVersionService.getVersionsByField(sourceField.id) : []];
      })
    );

    return transaction(db!, () => {
      const cloned = characterService.createCharacter({
        name: `${source.name} (Copy)`,
        description: source.description ?? undefined,
      });
      if (source.ttsVoice) {
        characterService.updateCharacter(cloned.id, { ttsVoice: source.ttsVoice });
      }

      for (const clonedPath of clonedImagePaths) {
        characterImageService.addImage(cloned.id, clonedPath);
      }

      for (const fieldType of FIELD_TYPES) {
        const newField = fieldService.createField(cloned.id, fieldType);
        const sourceVersions = sourceVersionsByType.get(fieldType) ?? [];

        if (sourceVersions.length === 0) {
          fieldVersionService.createVersion({ fieldId: newField.id, content: '' });
        } else {
          for (const version of sourceVersions) {
            fieldVersionService.createVersion({ fieldId: newField.id, content: version.content });
          }
        }
      }

      return characterService.getCharacterById(cloned.id)!;
    });
  });

  ipcMain.handle('characters:delete', (_, id: string) => {
    const images = characterImageService.getImagesByCharacter(id);
    conversationService.deleteTtsFilesForCharacter(id);
    characterService.deleteCharacter(id);
    imageCropService.deleteCropsForImages(images.map((image) => image.id));
    for (const image of images) deleteCharacterImage(image.path);
    return { success: true };
  });

  // Imports a character from a saved chatbot-profile HTML page ("Save Page As..." export from
  // a chatbot site). Parses name/description/fields programmatically, skipping and
  // reporting anything it can't find rather than failing the whole import.
  ipcMain.handle('characters:importFromHtml', async () => {
    if (!mainWindow) return null;

    const picked = await dialog.showOpenDialog(mainWindow, {
      title: 'Import character from HTML',
      properties: ['openFile'],
      filters: [{ name: 'HTML pages', extensions: ['html', 'htm'] }],
    });
    if (picked.canceled || picked.filePaths.length === 0) return null;

    const htmlFilePath = picked.filePaths[0];
    const html = fs.readFileSync(htmlFilePath, 'utf-8');
    const parsed = parseCharacterHtml(html);

    // Copy the portrait before opening the transaction, for the same reason as in
    // characters:clone -- file writes aren't transactional.
    const localAvatarPath = resolveLocalAvatarPath(htmlFilePath, parsed.avatarSrc);
    const copiedPath = localAvatarPath ? cloneCharacterImage(localAvatarPath) : null;

    const character = transaction(db!, () => {
      const created = characterService.createCharacter({
        name: parsed.name,
        description: parsed.description ?? undefined,
      });

      for (const fieldType of FIELD_TYPES) {
        const field = fieldService.createField(created.id, fieldType);
        fieldVersionService.createVersion({
          fieldId: field.id,
          content: parsed.fields[fieldType] ?? '',
        });
      }

      if (copiedPath) {
        characterImageService.addImage(created.id, copiedPath);
      }

      if (parsed.scenario?.trim() || parsed.greeting?.trim()) {
        const scenario = scenarioService.createScenario({ characterId: created.id }, 'Imported Scenario');
        if (parsed.scenario?.trim()) {
          scenarioService.updateVersionContent(
            scenarioService.getVersions(scenario.id)[0].id,
            parsed.scenario.trim()
          );
        }
        if (parsed.greeting?.trim()) {
          scenarioService.updateGreetingVersionContent(
            scenarioService.getGreetingVersions(scenario.id)[0].id,
            parsed.greeting.trim()
          );
        }
      }

      return created;
    });

    if (localAvatarPath) {
      if (!copiedPath) {
        parsed.warnings.push('Found a portrait image but could not copy it.');
      }
    } else if (parsed.avatarSrc) {
      parsed.warnings.push(
        'Portrait image was not found next to the HTML file -- save the page as "Webpage, Complete" to include it, or add one manually.'
      );
    }

    return { character: characterService.getCharacterById(character.id)!, warnings: parsed.warnings };
  });

  // Field (content) handlers
  ipcMain.handle('fields:getByCharacter', (_, characterId: string) => fieldService.getFieldsByCharacter(characterId));

  // Field version handlers
  ipcMain.handle('fieldVersions:getByField', (_, fieldId: string) => fieldVersionService.getVersionsByField(fieldId));
  ipcMain.handle('fieldVersions:getById', (_, id: string) => fieldVersionService.getVersionById(id));
  ipcMain.handle('fieldVersions:duplicate', (_, versionId: string) => fieldVersionService.duplicateVersion(versionId));
  ipcMain.handle('fieldVersions:updateContent', (_, id: string, content: string) => {
    guardProseContent(content);
    return fieldVersionService.updateVersionContent(id, content);
  });
  ipcMain.handle('fieldVersions:delete', (_, id: string) => {
    fieldVersionService.deleteVersion(id);
    return { success: true };
  });

  // Character image (gallery) handlers
  ipcMain.handle('characterImages:getByCharacter', (_, characterId: string) =>
    characterImageService.getImagesByCharacter(characterId)
  );
  ipcMain.handle('characterImages:getAllGroupedByCharacter', () => characterImageService.getAllGroupedByCharacter());
  // The picker allows selecting several files at once -- the one gallery in the app where
  // more than one image per subject makes sense, so it's the one place worth the extra click
  // saved by not having to reopen the dialog per portrait.
  ipcMain.handle('characterImages:add', async (_, characterId: string) => {
    const paths = await chooseCharacterImages(mainWindow);
    return paths.map((path) => characterImageService.addImage(characterId, path));
  });
  ipcMain.handle('characterImages:remove', (_, id: string) => {
    const existing = characterImageService.getImageById(id);
    characterImageService.removeImage(id);
    imageCropService.deleteCropsForImage(id);
    if (existing) deleteCharacterImage(existing.path);
    return { success: true };
  });
  ipcMain.handle('characterImages:setCover', (_, id: string) => {
    characterImageService.setCoverImage(id);
    return { success: true };
  });

  // Persona image (gallery) handlers -- mirrors the character image handlers exactly.
  ipcMain.handle('personaImages:getByPersona', (_, personaId: string) =>
    personaImageService.getImagesByPersona(personaId)
  );
  ipcMain.handle('personaImages:getAllGroupedByPersona', () => personaImageService.getAllGroupedByPersona());
  ipcMain.handle('personaImages:add', async (_, personaId: string) => {
    const paths = await chooseCharacterImages(mainWindow);
    return paths.map((path) => personaImageService.addImage(personaId, path));
  });
  ipcMain.handle('personaImages:remove', (_, id: string) => {
    const existing = personaImageService.getImageById(id);
    personaImageService.removeImage(id);
    imageCropService.deleteCropsForImage(id);
    if (existing) deleteCharacterImage(existing.path);
    return { success: true };
  });
  ipcMain.handle('personaImages:setCover', (_, id: string) => {
    personaImageService.setCoverImage(id);
    return { success: true };
  });

  // Per-(image, display location) crop handlers -- see shared/types/imageCrop.ts and
  // ImageCropService. Cascade cleanup for removed/deleted images lives alongside each of
  // those delete handlers rather than here (no FK to hang an ON DELETE CASCADE off, since
  // image_id can point into three different tables).
  ipcMain.handle('imageCrops:getForImages', (_, imageIds: string[]) =>
    imageCropService.getCropsForImages(imageIds)
  );
  ipcMain.handle('imageCrops:set', (_, input: SetImageCropInput) => imageCropService.setCrop(input));
  ipcMain.handle('imageCrops:reset', (_, imageId: string, location: ImageCropLocation) => {
    imageCropService.resetCrop(imageId, location);
    return { success: true };
  });

  // Group handlers -- named ensembles of characters. Like characters:getAll, getAll returns
  // hidden rows too and the renderer filters them while locked; generation refuses a hidden
  // group or member regardless (see assertHiddenContentAccessible). See shared/types/group.ts.
  ipcMain.handle('groups:getAll', () => groupService.getAllGroups());
  ipcMain.handle('groups:getById', (_, id: string) => groupService.getGroupById(id));
  ipcMain.handle('groups:create', (_, input: CreateGroupInput) => {
    guardGroupCreate(input);
    return groupService.createGroup(input);
  });
  ipcMain.handle('groups:update', (_, id: string, input: UpdateGroupInput) => {
    guardGroupUpdate(input);
    return groupService.updateGroup(id, input);
  });
  ipcMain.handle('groups:setMembers', (_, id: string, characterIds: string[]) =>
    groupService.setMembers(id, characterIds)
  );
  ipcMain.handle('groups:setHidden', (_, id: string, hidden: boolean) => groupService.setHidden(id, hidden));
  // Same cleanup order as characters:delete: collect every file the DB cascade is about to
  // orphan (spoken clips of the group's chats, its scenarios' images) before deleting rows.
  ipcMain.handle('groups:delete', (_, id: string) => {
    const images = scenarioService
      .getScenariosByGroup(id)
      .flatMap((scenario) => scenarioImageService.getImagesByScenario(scenario.id));
    conversationService.deleteTtsFilesForGroup(id);
    groupService.deleteGroup(id);
    imageCropService.deleteCropsForImages(images.map((image) => image.id));
    for (const image of images) deleteCharacterImage(image.path);
    return { success: true };
  });

  // Scenario handlers -- a character's or group's 1-to-N settings/situations, split out from the
  // old fixed "scenario" CharacterField. See shared/types/scenario.ts.
  ipcMain.handle('scenarios:getByCharacter', (_, characterId: string) =>
    scenarioService.getScenariosByCharacter(characterId)
  );
  ipcMain.handle('scenarios:getByGroup', (_, groupId: string) => scenarioService.getScenariosByGroup(groupId));
  ipcMain.handle('scenarios:getById', (_, id: string) => scenarioService.getScenario(id));
  ipcMain.handle('scenarios:create', (_, input: CreateScenarioInput) => {
    guardScenarioCreate(input);
    // Exactly one owner, matching the table's CHECK -- reject here with a readable message
    // rather than surface a raw constraint failure.
    if (Boolean(input.characterId) === Boolean(input.groupId)) {
      throw new Error('A scenario belongs to exactly one character or one group');
    }
    const owner = input.groupId ? { groupId: input.groupId } : { characterId: input.characterId! };
    return scenarioService.createScenario(owner, input.name, input.description);
  });
  ipcMain.handle('scenarios:update', (_, id: string, input: UpdateScenarioInput) => {
    guardScenarioUpdate(input);
    if (input.name === undefined && input.description === undefined) {
      return scenarioService.getScenario(id)!;
    }
    return scenarioService.updateScenario(id, input);
  });
  ipcMain.handle('scenarios:setHidden', (_, id: string, hidden: boolean) =>
    scenarioService.setHidden(id, hidden)
  );
  // Same file-cleanup order as characters:delete: fetch image paths before the DB cascade
  // removes the rows, then unlink them.
  ipcMain.handle('scenarios:delete', (_, id: string) => {
    const images = scenarioImageService.getImagesByScenario(id);
    scenarioService.deleteScenario(id);
    imageCropService.deleteCropsForImages(images.map((image) => image.id));
    for (const image of images) deleteCharacterImage(image.path);
    return { success: true };
  });

  // Scenario version handlers -- same shape as fieldVersions:*.
  ipcMain.handle('scenarioVersions:getByScenario', (_, scenarioId: string) =>
    scenarioService.getVersions(scenarioId)
  );
  ipcMain.handle('scenarioVersions:create', (_, scenarioId: string, content: string) => {
    guardScenarioContent(content);
    return scenarioService.createVersion(scenarioId, content);
  });
  ipcMain.handle('scenarioVersions:updateContent', (_, id: string, content: string) => {
    guardScenarioContent(content);
    return scenarioService.updateVersionContent(id, content);
  });
  ipcMain.handle('scenarioVersions:delete', (_, id: string) => {
    scenarioService.deleteVersion(id);
    return { success: true };
  });

  // Scenario greeting version handlers -- a scenario's own opening greeting, versioned
  // independently of its descriptive text. Same shape as scenarioVersions:*.
  ipcMain.handle('scenarioGreetingVersions:getByScenario', (_, scenarioId: string) =>
    scenarioService.getGreetingVersions(scenarioId)
  );
  ipcMain.handle('scenarioGreetingVersions:create', (_, scenarioId: string, content: string) => {
    guardGreeting(content);
    return scenarioService.createGreetingVersion(scenarioId, content);
  });
  ipcMain.handle('scenarioGreetingVersions:updateContent', (_, id: string, content: string) => {
    guardGreeting(content);
    return scenarioService.updateGreetingVersionContent(id, content);
  });
  ipcMain.handle('scenarioGreetingVersions:delete', (_, id: string) => {
    scenarioService.deleteGreetingVersion(id);
    return { success: true };
  });

  // Scenario image (gallery) handlers -- mirrors the character image handlers exactly.
  ipcMain.handle('scenarioImages:getByScenario', (_, scenarioId: string) =>
    scenarioImageService.getImagesByScenario(scenarioId)
  );
  ipcMain.handle('scenarioImages:add', async (_, scenarioId: string) => {
    const paths = await chooseCharacterImages(mainWindow);
    return paths.map((path) => scenarioImageService.addImage(scenarioId, path));
  });
  ipcMain.handle('scenarioImages:remove', (_, id: string) => {
    const existing = scenarioImageService.getImageById(id);
    scenarioImageService.removeImage(id);
    imageCropService.deleteCropsForImage(id);
    if (existing) deleteCharacterImage(existing.path);
    return { success: true };
  });
  ipcMain.handle('scenarioImages:setCover', (_, id: string) => {
    scenarioImageService.setCoverImage(id);
    return { success: true };
  });

  // Database location handlers
  ipcMain.handle('dbLocation:get', () => {
    const dbPath = getEffectiveDbPath();
    let sizeBytes: number | null = null;
    try {
      sizeBytes = fs.statSync(dbPath).size;
    } catch {
      // Not created yet (e.g. first launch before the schema is initialized) -- leave null
      // so the Settings UI can skip the size display instead of showing a stale/bogus value.
    }
    return {
      path: dbPath,
      isDefault: isUsingDefaultLocation(),
      defaultPath: getDefaultDbPath(),
      sizeBytes,
    };
  });

  ipcMain.handle('dbLocation:browseExisting', async () => {
    if (!mainWindow) return null;
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose an existing RolePlaymate database file',
      properties: ['openFile'],
      filters: [{ name: 'SQLite Database', extensions: ['db', 'sqlite', 'sqlite3'] }],
    });
    return result.canceled ? null : result.filePaths[0];
  });

  // Picks a parent FOLDER, not a file: the database path is always built inside a
  // RolePlaymate_Data subfolder of it, so its images/tts siblings can't land loose in a folder
  // another app also uses.
  ipcMain.handle('dbLocation:browseParentFolder', async () => {
    if (!mainWindow) return null;
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose a parent folder for the RolePlaymate database',
      message: `A '${DB_SUBFOLDER}' folder will be created inside the folder you pick, holding the database, portraits and spoken audio together.`,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    return dbPathInsideFolder(result.filePaths[0]);
  });

  ipcMain.handle('dbLocation:set', (_, newPath: string) => {
    if (!app.isPackaged && isPackagedDatabasePath(newPath)) {
      return {
        success: false as const,
        message: 'Dev cannot use the packaged app database. Choose a different file.',
      };
    }
    // Must close before setDbPath copies the file: under WAL the most recent commits can
    // still be sitting in the `-wal` sidecar, and a clean close() checkpoints them in.
    closeDatabase();
    db = null;
    setDbPath(newPath);
    app.relaunch();
    app.exit();
    return { success: true };
  });

  ipcMain.handle('dbLocation:resetToDefault', () => {
    closeDatabase();
    db = null;
    resetToDefaultDbPath();
    app.relaunch();
    app.exit();
    return { success: true };
  });

  ipcMain.handle('dbLocation:showInFolder', async () => {
    await revealDbInFileManager();
    return { success: true };
  });

  // Ollama server location -- unlike the db path, takes effect immediately on the next
  // request, no relaunch needed (see the hostProvider comment where OllamaClient is built).
  ipcMain.handle('ollamaHost:get', () => ({
    host: getEffectiveOllamaHost(),
    isDefault: isUsingDefaultOllamaHost(),
    defaultHost: DEFAULT_OLLAMA_HOST,
  }));

  ipcMain.handle('ollamaHost:set', (_, host: string) => {
    guardUrl(host);
    setOllamaHost(host);
    return { success: true };
  });

  ipcMain.handle('ollamaHost:resetToDefault', () => {
    resetOllamaHost();
    return { success: true };
  });

  ipcMain.handle('hardpoint:open', () => openHardpoint());
  ipcMain.handle('hardpoint:isReachable', () => isHardpointReachable());

  ipcMain.handle('chatterboxHost:get', () => ({
    host: getEffectiveChatterboxHost(),
    isDefault: isUsingDefaultChatterboxHost(),
    defaultHost: DEFAULT_CHATTERBOX_HOST,
  }));

  ipcMain.handle('chatterboxHost:set', (_, host: string) => {
    guardUrl(host);
    setChatterboxHost(host);
    return { success: true };
  });

  ipcMain.handle('chatterboxHost:resetToDefault', () => {
    resetChatterboxHost();
    return { success: true };
  });

  ipcMain.handle('narratorVoice:get', () => getNarratorVoice());

  ipcMain.handle('narratorVoice:set', (_, voice: CharacterTtsVoice | null) => {
    guardTtsVoice(voice);
    setNarratorVoice(voice);
    return { success: true };
  });

  ipcMain.handle('chatStyle:getConcise', () => getConciseReplies());

  ipcMain.handle('chatStyle:setConcise', (_, value: boolean) => {
    setConciseReplies(value === true);
    return { success: true };
  });

  // The after-reply check that offers to update a chat's scene note (see chatSession.checkScene).
  ipcMain.handle('chatStyle:getSceneSuggestions', () => getSceneSuggestionsEnabled());
  ipcMain.handle('chatStyle:setSceneSuggestions', (_, value: boolean) => {
    setSceneSuggestionsEnabled(value === true);
    return { success: true };
  });

  // How many tokens of context every chat request asks Ollama for (Model Tuning).
  ipcMain.handle('contextWindow:get', () => getContextWindow());
  ipcMain.handle('contextWindow:set', (_, value: number) => {
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error('Context window must be a number of tokens.');
    setContextWindow(value);
    return { value: getContextWindow() };
  });

  ipcMain.handle('chatStyle:getPov', () => getNarrationPov());

  ipcMain.handle('chatStyle:setPov', (_, value: 'first' | 'third' | null) => {
    setNarrationPov(value === 'first' || value === 'third' ? value : null);
    return { success: true };
  });

  ipcMain.handle('tts:status', async () => {
    try {
      const predefined = await chatterboxClient.listPredefinedVoices();
      let filenames: string[] = [];
      try {
        filenames = await chatterboxClient.listCloneVoices();
      } catch {
        // A stock-voices-only server is still usable; clone list is extra.
      }
      const names = getCloneVoiceNames();
      const clones = normalizeCloneVoices(filenames, names);
      return { reachable: true, host: chatterboxClient.host, predefined, clones };
    } catch {
      return { reachable: false, host: chatterboxClient.host, predefined: [], clones: [] };
    }
  });

  ipcMain.handle('tts:importClone', async (_, displayName: string) => {
    const name = typeof displayName === 'string' ? displayName.trim() : '';
    try {
      assertMaxLength(name, FIELD_LIMITS.name, 'Voice name');
    } catch (error) {
      return {
        status: 'error' as const,
        message: error instanceof Error ? error.message : 'Invalid voice name.',
      };
    }
    if (!stemFromVoiceName(name)) {
      return { status: 'error' as const, message: 'Give this voice a name before importing.' };
    }
    if (!mainWindow) return { status: 'cancelled' as const };

    const picked = await dialog.showOpenDialog(mainWindow, {
      title: 'Import a voice clip',
      properties: ['openFile'],
      filters: [{ name: 'Voice clips', extensions: ['wav', 'mp3'] }],
    });
    if (picked.canceled || picked.filePaths.length === 0) return { status: 'cancelled' as const };

    const sourcePath = picked.filePaths[0];
    let filename: string;
    try {
      filename = cloneUploadFilename(sourcePath, name);
      guardCloneVoiceFilename(filename);
    } catch (error) {
      return {
        status: 'error' as const,
        message: error instanceof Error ? error.message : 'Invalid voice filename.',
      };
    }

    let bytes: Buffer;
    try {
      bytes = fs.readFileSync(sourcePath);
    } catch {
      return { status: 'error' as const, message: 'Could not read that file.' };
    }
    if (bytes.length > CLONE_VOICE_MAX_BYTES) {
      return { status: 'error' as const, message: 'Clip is too large (max 20 MB).' };
    }

    try {
      const clones = await chatterboxClient.uploadReference(filename, bytes);
      const uploaded =
        clones.find((row) => row.toLowerCase() === filename.toLowerCase()) ?? filename;
      setCloneVoiceName(uploaded, name);
      return { status: 'ok' as const, filename: uploaded };
    } catch (error) {
      if (error instanceof ChatterboxUnavailableError) return { status: 'unavailable' as const };
      return { status: 'error' as const, message: chatterboxCloneErrorMessage(error, 'import') };
    }
  });

  ipcMain.handle('tts:deleteClone', async (_, filename: string) => {
    try {
      guardCloneVoiceFilename(filename);
    } catch (error) {
      return {
        status: 'error' as const,
        message: error instanceof Error ? error.message : 'Invalid voice filename.',
      };
    }

    try {
      await chatterboxClient.deleteReference(filename);
      removeCloneVoiceName(filename);
      characterService.clearCloneVoice(filename);
      conversationService.clearPersonaCloneVoice(filename);
      const narrator = getNarratorVoice();
      const narratorCleared = narrator?.mode === 'clone' && narrator.id === filename;
      if (narratorCleared) setNarratorVoice(null);
      return { status: 'ok' as const, narratorCleared };
    } catch (error) {
      if (error instanceof ChatterboxUnavailableError) return { status: 'unavailable' as const };
      return { status: 'error' as const, message: chatterboxCloneErrorMessage(error, 'delete') };
    }
  });

  ipcMain.handle('tts:revealCloneFolder', async () => {
    try {
      const dir = await chatterboxClient.getReferenceAudioDir();
      if (!dir) {
        return {
          status: 'error' as const,
          message:
            'Could not find Chatterbox\'s reference_audio folder. Restart Chatterbox after updating it, then try again.',
        };
      }
      // `dir` is whatever the Chatterbox server put in its JSON response, so it is untrusted
      // input, not a path this app chose. shell.openPath on a *file* hands it to the OS default
      // handler -- i.e. runs it -- so a hostile or spoofed server on the configured host could
      // answer with an .exe/.desktop/.app and get it launched by this button. Only ever open the
      // fully resolved directory this vets, never the string the server sent.
      const resolvedDir = resolveOpenableDirectory(dir);
      if (!resolvedDir) {
        return {
          status: 'error' as const,
          message: `That folder isn't on this computer (${dir}). Open it on the machine running Chatterbox.`,
        };
      }
      const err = await shell.openPath(resolvedDir);
      if (err) return { status: 'error' as const, message: err };
      return { status: 'ok' as const };
    } catch (error) {
      if (error instanceof ChatterboxUnavailableError) return { status: 'unavailable' as const };
      if (
        error instanceof ChatterboxRequestError &&
        /HTTP 404/.test(error.message) &&
        /"Not Found"/i.test(error.message)
      ) {
        return {
          status: 'error' as const,
          message:
            "This Chatterbox server has no folder API yet. Restart Chatterbox after updating it, then try again.",
        };
      }
      return {
        status: 'error' as const,
        message: error instanceof Error ? error.message : 'Could not open that folder.',
      };
    }
  });

  ipcMain.handle('tts:speak', async (_, request: TtsSpeakRequest) => {
    assertNoSpeedTest();
    guardTtsVoice(request.voice);
    guardChatMessage(request.text);
    if (!textForSpeech(request.text)) return { status: 'skipped' as const };
    try {
      const audio = await chatterboxClient.speak(request.text, request.voice);
      return {
        status: 'ok' as const,
        mimeType: audio.mimeType,
        data: Buffer.from(audio.bytes).toString('base64'),
      };
    } catch (error) {
      if (error instanceof ChatterboxBusyError) return { status: 'busy' as const };
      if (error instanceof ChatterboxCancelledError) return { status: 'cancelled' as const };
      if (error instanceof ChatterboxTimeoutError) {
        return { status: 'error' as const, message: error.message };
      }
      if (error instanceof ChatterboxUnavailableError) return { status: 'unavailable' as const };
      if (error instanceof ChatterboxRequestError) {
        return { status: 'error' as const, message: error.message };
      }
      return {
        status: 'error' as const,
        message: error instanceof Error ? error.message : 'Could not generate speech.',
      };
    }
  });

  ipcMain.handle('tts:cancel', () => {
    chatterboxClient.cancelSpeak();
    return { success: true };
  });

  ipcMain.handle('tts:storeAudio', (_, request: TtsStoreAudioRequest) => {
    try {
      if (!request?.messageId || !Array.isArray(request.clips) || request.clips.length === 0) {
        return { status: 'error' as const, message: 'Nothing to store.' };
      }
      if (request.clips.length > 24) {
        return { status: 'error' as const, message: 'Too many audio clips.' };
      }
      const buffers = request.clips.map((clip) => {
        if (!clip?.data || typeof clip.data !== 'string') throw new Error('Invalid audio clip.');
        const buf = Buffer.from(clip.data, 'base64');
        if (buf.length === 0 || buf.length > 12 * 1024 * 1024) throw new Error('Audio clip too large.');
        return buf;
      });
      const wav = concatenateWavBuffers(buffers);
      const destPath = writeTtsWav(wav);
      if (request.messageId.startsWith('pending-')) {
        return { status: 'ok' as const, path: destPath, attached: false };
      }
      conversationService.setTtsAudio(request.messageId, request.variantId ?? null, destPath);
      return { status: 'ok' as const, path: destPath, attached: true };
    } catch (error) {
      return {
        status: 'error' as const,
        message: error instanceof Error ? error.message : 'Could not save spoken audio.',
      };
    }
  });

  ipcMain.handle('tts:attachAudio', (_, request: TtsAttachAudioRequest) => {
    try {
      if (!request?.messageId || !request.path || request.messageId.startsWith('pending-')) {
        return { status: 'error' as const, message: 'Cannot attach audio to that message.' };
      }
      if (!isTtsLibraryPath(request.path) || !fs.existsSync(request.path)) {
        return { status: 'error' as const, message: 'Spoken audio file is missing.' };
      }
      conversationService.setTtsAudio(request.messageId, request.variantId ?? null, request.path);
      return { status: 'ok' as const, path: request.path, attached: true };
    } catch (error) {
      return {
        status: 'error' as const,
        message: error instanceof Error ? error.message : 'Could not attach spoken audio.',
      };
    }
  });

  ipcMain.handle('embeddingModelPrompt:getSuppressed', () => ({
    suppressed: isEmbeddingModelPromptSuppressed(),
  }));

  ipcMain.handle('embeddingModelPrompt:setSuppressed', (_, suppressed: boolean) => {
    setEmbeddingModelPromptSuppressed(suppressed);
    return { success: true };
  });

  // Chat handlers.
  //
  // Only prompt composition so far -- no model is involved yet. This exists so the
  // assembled prompt (macro substitution, section order, which fields contributed, the
  // greeting that would seed the conversation) can be inspected on its own, before
  // streaming and Ollama are wired up and failures get harder to attribute.
  ipcMain.handle(
    'chat:previewSystemPrompt',
    (
      _,
      characterId: string,
      options?: { personaId?: string; scenarioId?: string; directions?: string; memories?: string[] }
    ) => {
      const persona = options?.personaId ? conversationService.getPersona(options.personaId) : null;
      const scenarioContent = options?.scenarioId ? scenarioService.getActiveContent(options.scenarioId) : null;
      const scenarioGreeting = options?.scenarioId ? scenarioService.getActiveGreeting(options.scenarioId) : null;
      return promptBuilder.buildSystemPrompt(characterId, {
        personaName: persona?.name ?? null,
        personaBackground: persona?.background ?? null,
        scenarioContent,
        scenarioGreeting,
        directions: options?.directions,
        memories: options?.memories,
      });
    }
  );

  ipcMain.handle('personas:getAll', () => conversationService.listPersonas());

  // Same chars/4 heuristic as characters:getTokenEstimate, but a single number rather than a
  // range: a persona doesn't own scenarios, so its only static contribution to a prompt is its
  // own [PERSONA] block (name + background), which doesn't vary by anything else selected.
  const personaTokens = (persona: { name: string; background: string | null }) => {
    const text = promptBuilder.buildPersonaContextText(persona.name, persona.background ?? '');
    return text ? estimateTokens(text) : 0;
  };
  ipcMain.handle('personas:getTokenEstimate', (_, personaId: string) => {
    const persona = conversationService.getPersona(personaId);
    if (!persona) throw new Error(`Persona with id ${personaId} not found`);
    return { tokens: personaTokens(persona) };
  });
  ipcMain.handle('personas:getAllTokenEstimates', () => {
    const result: Record<string, number> = {};
    for (const persona of conversationService.listPersonas()) {
      if (persona.isHidden && !securityService.isUnlocked()) continue;
      result[persona.id] = personaTokens(persona);
    }
    return result;
  });
  ipcMain.handle('personas:create', (_, input: CreateUserPersonaInput) => {
    guardPersonaCreate(input);
    return conversationService.createPersona(input);
  });
  ipcMain.handle('personas:update', (_, id: string, input: UpdateUserPersonaInput) => {
    guardPersonaUpdate(input);
    return conversationService.updatePersona(id, input);
  });

  ipcMain.handle('personas:setHidden', (_, id: string, hidden: boolean) =>
    conversationService.setPersonaHidden(id, hidden)
  );
  ipcMain.handle('personas:delete', (_, id: string) => {
    const images = personaImageService.getImagesByPersona(id);
    conversationService.deletePersona(id);
    imageCropService.deleteCropsForImages(images.map((image) => image.id));
    return { success: true };
  });

  // Background version history -- mirrors fieldVersions:* above, keyed directly by persona
  // instead of an opaque per-character field id (a persona has exactly one versionable field).
  ipcMain.handle('personaFieldVersions:getByPersona', (_, personaId: string) =>
    personaFieldVersionService.getVersionsByPersona(personaId)
  );
  ipcMain.handle('personaFieldVersions:getById', (_, id: string) => personaFieldVersionService.getVersionById(id));
  ipcMain.handle('personaFieldVersions:duplicate', (_, versionId: string) =>
    personaFieldVersionService.duplicateVersion(versionId)
  );
  ipcMain.handle('personaFieldVersions:updateContent', (_, id: string, content: string) => {
    guardProseContent(content, 'Background');
    return personaFieldVersionService.updateVersionContent(id, content);
  });
  ipcMain.handle('personaFieldVersions:delete', (_, id: string) => {
    personaFieldVersionService.deleteVersion(id);
    return { success: true };
  });

  // Clones a persona's name (suffixed), description and background into a brand-new,
  // independent persona, then clones every gallery image the same way characters:clone does
  // (file writes aren't transactional, so this loop runs outside conversationService.clonePersona's
  // own DB write).
  ipcMain.handle('personas:clone', (_, id: string) => {
    const source = conversationService.getPersona(id);
    if (!source) throw new Error(`UserPersona with id ${id} not found`);

    const clonedImagePaths = personaImageService
      .getImagesByPersona(source.id)
      .map((image) => cloneCharacterImage(image.path))
      .filter((clonedPath): clonedPath is string => clonedPath !== null);

    const cloned = conversationService.clonePersona(id);
    for (const clonedPath of clonedImagePaths) {
      personaImageService.addImage(cloned.id, clonedPath);
    }
    return cloned;
  });

  // Conversation handlers
  ipcMain.handle('conversations:getAll', () => conversationService.listConversations());
  ipcMain.handle('conversations:getById', (_, id: string) => conversationService.getConversation(id));
  ipcMain.handle('conversations:getMessages', (_, id: string) => conversationService.getMessages(id));

  // Seeds the character's active greeting as the opening assistant message, so it lands in
  // the transcript and in the model's context rather than being a render-time flourish.
  ipcMain.handle('conversations:create', (_, input: CreateConversationInput) => createConversationWithGreeting(input));

  // "Duplicate as new chat": same character/persona/scenario/model/image picks, no transcript --
  // resolves a fresh greeting exactly like conversations:create above, since this is a brand new
  // conversation, just pre-filled from an existing one instead of the picker's defaults.
  ipcMain.handle('conversations:duplicate', (_, sourceId: string) => {
    const source = conversationService.getConversation(sourceId);
    if (!source?.characterId && !source?.groupId) {
      throw new Error('Cannot duplicate a conversation with no character or group');
    }
    const persona = source.userPersonaId ? conversationService.getPersona(source.userPersonaId) : null;
    const scenarioGreeting = source.scenarioId ? scenarioService.getActiveGreeting(source.scenarioId) : null;
    const greetingSpeakerId = source.groupId ? resolveGroupGreetingSpeaker(source.groupId) : undefined;
    const built = promptBuilder.buildSystemPrompt((source.characterId ?? greetingSpeakerId)!, {
      personaName: persona?.name ?? null,
      personaBackground: persona?.background ?? null,
      scenarioGreeting,
    });
    return conversationService.duplicateConversation(sourceId, built.greeting, greetingSpeakerId);
  });

  // Branch: same settings, plus the transcript/variants/memories copied -- all of it, or up to
  // and including `upToMessageId`. See conversationService.branchConversation for why copied
  // rows get fresh TTS paths.
  ipcMain.handle('conversations:branch', (_, sourceId: string, upToMessageId?: string) =>
    conversationService.branchConversation(sourceId, upToMessageId)
  );

  ipcMain.handle('conversations:rename', (_, id: string, title: string) => {
    guardConversationTitle(title);
    return conversationService.renameConversation(id, title);
  });

  ipcMain.handle('conversations:setPersona', (_, id: string, userPersonaId: string | null) =>
    conversationService.setConversationPersona(id, userPersonaId)
  );

  ipcMain.handle('conversations:setScenario', (_, id: string, scenarioId: string | null) => {
    const conversation = conversationService.getConversation(id);
    assertScenarioOwnedBy(scenarioId, conversation?.characterId, conversation?.groupId);
    return conversationService.setConversationScenario(id, scenarioId);
  });

  // The chat's scene note: where the story is now, shown to the model on every turn. Empty clears it.
  ipcMain.handle('conversations:setSceneNote', (_, id: string, note: string | null) => {
    guardSceneNote(note);
    assertNotAutomating(id);
    return conversationService.setSceneNote(id, note);
  });

  // One speaker's mood (what they feel right now), shown to the model on every turn they reply. Empty clears it.
  ipcMain.handle('conversations:setMood', (_, id: string, speakerId: string, mood: string | null) => {
    guardMood(mood);
    assertNotAutomating(id);
    return conversationService.setMood(id, speakerId, mood);
  });

  // Group chats: lock one member to answer every turn (null unlocks).
  ipcMain.handle('conversations:setLockedSpeaker', (_, id: string, characterId: string | null) => {
    assertNotAutomating(id);
    return conversationService.setLockedSpeaker(id, characterId);
  });

  ipcMain.handle('conversations:setKeepForever', (_, id: string, keepForever: boolean) =>
    conversationService.setKeepForever(id, keepForever)
  );

  // Time spent in the chat, reported by the chat page while the user is active (see useChatTimer).
  ipcMain.handle('conversations:addActiveSeconds', (_, id: string, seconds: number) =>
    conversationService.addActiveSeconds(id, seconds)
  );

  ipcMain.handle(
    'conversations:setImageMode',
    (
      _,
      id: string,
      input: {
        characterImageMode?: 'carousel' | 'static';
        characterImageId?: string | null;
        scenarioImageId?: string | null;
        personaImageMode?: 'carousel' | 'static';
        personaImageId?: string | null;
      }
    ) => conversationService.setImageMode(id, input)
  );

  ipcMain.handle('conversations:delete', (_, id: string) => {
    chatSessions.dropSession(id);
    conversationService.deleteConversation(id);
    return { success: true };
  });

  ipcMain.handle('conversations:deleteDraft', (_, id: string) => {
    const deleted = conversationService.deleteDraftConversation(id);
    if (deleted) chatSessions.dropSession(id);
    return { deleted };
  });

  ipcMain.handle('conversations:purgeDrafts', (_, exceptId?: string) => {
    const deletedIds = conversationService.purgeDraftConversations(exceptId ?? null);
    for (const id of deletedIds) chatSessions.dropSession(id);
    return { deletedIds };
  });

  ipcMain.handle('retention:get', () => getChatRetentionState());
  ipcMain.handle('retention:setRules', (_, rules: unknown) => saveChatRetentionRules(rules));
  ipcMain.handle('retention:runNow', (_, ruleId?: unknown) =>
    typeof ruleId === 'string' && ruleId ? runChatRetention('now', ruleId) : runChatRetention('now')
  );
  ipcMain.handle('retention:getProgress', () => getRetentionProgress());
  ipcMain.handle('retention:preview', (_, rules: unknown) => previewRetentionMatches(rules));
  ipcMain.handle('retention:setActiveConversation', (_, id: string | null) => {
    setRetentionActiveConversation(typeof id === 'string' ? id : null);
    return { success: true as const };
  });

  // Ollama handlers -- the app stays fully usable when the server is absent, so these
  // report unavailability rather than throwing it at the user as an unhandled rejection.
  ipcMain.handle('ollama:listModels', async () => {
    try {
      return { available: true as const, models: await ollamaClient.listModels() };
    } catch (error) {
      return { available: false as const, models: [], message: (error as Error).message };
    }
  });

  // Same call as ollama:listModels, but keeping the per-model metadata Ollama already reports
  // -- see the Model Tuning settings page.
  ipcMain.handle('ollama:listModelsDetailed', async () => {
    try {
      return { available: true as const, models: await ollamaClient.listModelsDetailed() };
    } catch (error) {
      return { available: false as const, models: [], message: (error as Error).message };
    }
  });

  ipcMain.handle('ollama:getEmbeddingModelStatus', async () => {
    const model = getConfiguredMemoryEmbeddingModel();
    try {
      const installed = await ollamaClient.isModelAvailable(model);
      return { ollamaReachable: true as const, model, installed };
    } catch (error) {
      return {
        ollamaReachable: false as const,
        model,
        installed: false as const,
        message: (error as Error).message,
      };
    }
  });

  ipcMain.handle('memoryEmbeddingModel:get', () => ({
    model: getConfiguredMemoryEmbeddingModel(),
    isDefault: isUsingDefaultMemoryEmbeddingModel(),
    defaultModel: DEFAULT_EMBEDDING_MODEL,
  }));
  ipcMain.handle('memoryEmbeddingModel:set', (_, model: string) => {
    const trimmed = String(model ?? '').trim();
    if (!trimmed) throw new Error('Embedding model name is required');
    if (!isEmbeddingModel(trimmed)) {
      throw new Error(`${trimmed} does not look like an embedding model`);
    }
    setConfiguredMemoryEmbeddingModel(trimmed);
    return { success: true as const };
  });
  // Optional separate model for memory extraction; null means "use the chat model".
  ipcMain.handle('memoryExtractionModel:get', () => ({ model: getConfiguredMemoryExtractionModel() }));
  ipcMain.handle('memoryExtractionModel:set', (_, model: string | null) => {
    setConfiguredMemoryExtractionModel(String(model ?? ''));
    return { success: true as const };
  });
  ipcMain.handle('memoryEmbeddingModel:resetToDefault', () => {
    resetMemoryEmbeddingModel();
    return { success: true as const };
  });

  // Model Tuning settings page -- per-model sampler defaults, layered under a chat-level
  // (Composer slider) override the same way chatSession.ts merges them for real generation.
  // See modelSamplerService.ts.
  ipcMain.handle('modelTuning:getGlobalDefaults', () => DEFAULT_SAMPLERS);
  ipcMain.handle('modelTuning:getAll', () => modelSamplerService.getAll());
  ipcMain.handle('modelTuning:getEffective', (_, model: string) =>
    modelSamplerService.getEffective(model, DEFAULT_SAMPLERS)
  );
  // What an unset field falls back to for this model -- the family-preset layer, without any
  // actually-saved override. See the Model Tuning page's per-row placeholder text.
  ipcMain.handle('modelTuning:getRecommended', (_, model: string) =>
    modelSamplerService.getRecommendedDefaults(model, DEFAULT_SAMPLERS)
  );
  ipcMain.handle('modelTuning:update', (_, model: string, partial: Partial<SamplerParams>) =>
    modelSamplerService.upsert(model, partial)
  );
  ipcMain.handle('modelTuning:resetField', (_, model: string, field: TunableSamplerKey) => {
    modelSamplerService.resetField(model, field);
    return { success: true };
  });
  ipcMain.handle('modelTuning:resetAll', (_, model: string) => {
    modelSamplerService.resetAll(model);
    return { success: true };
  });
  ipcMain.handle('modelTuning:setEnabled', (_, model: string, enabled: boolean) =>
    modelSamplerService.setEnabled(model, enabled)
  );
  // Average reply generation time per model, across every reply ever generated -- backs the
  // Model Tuning page's "Avg response time" column. See conversationService.ts.
  ipcMain.handle('modelTuning:getAverageResponseTimes', () =>
    conversationService.getAverageGenerationMsByModel()
  );

  registerLorebookHandlers();
  registerChatHandlers();
  registerAutomationHandlers();

  // App / update handlers
  ipcMain.handle('app:getVersion', () => app.getVersion());
  ipcMain.handle('hardware:getSnapshot', () => getHardwareSnapshot());
  ipcMain.handle('updates:check', () => checkForUpdatesNow());

  // Prompt settings handlers -- see src/renderer/pages/PromptSettings.tsx. Templates now have
  // full version history (see promptFieldVersions:* below); this namespace is stop phrases only.
  ipcMain.handle('promptSettings:get', () => {
    const overrides = promptSettingsService.getOverrides();
    const stopPhrases: StopPhraseSettings = { ...DEFAULT_STOP_PHRASES, ...overrides.stopPhrases };
    const overriddenFields = [
      ...(overrides.stopPhrases.base !== undefined ? ['stopPhrasesBase'] : []),
      ...(overrides.stopPhrases.useCharacterNameAsStop !== undefined ? ['useCharacterNameAsStop'] : []),
      ...(overrides.stopPhrases.usePersonaNameAsStop !== undefined ? ['usePersonaNameAsStop'] : []),
    ];
    return { stopPhrases, overriddenFields };
  });
  ipcMain.handle('promptSettings:updateStopPhrases', (_, partial: Partial<StopPhraseSettings>) => {
    guardStopPhrasesUpdate(partial);
    promptSettingsService.updateStopPhrases(partial);
    return { success: true };
  });
  ipcMain.handle('promptSettings:resetField', (_, field: ResettableField) => {
    promptSettingsService.resetField(field);
    return { success: true };
  });
  // Resets both halves of the page: every template field gets a new default-content version
  // (see PromptFieldVersionService.resetToDefault), and stop phrases go back to NULL overrides.
  ipcMain.handle('promptSettings:resetAll', () => {
    for (const fieldKey of TEMPLATE_FIELD_KEYS) {
      promptFieldVersionService.resetToDefault(fieldKey);
    }
    promptSettingsService.resetAll();
    return { success: true };
  });

  // Prompt template version handlers -- mirrors fieldVersions:* above, keyed by the template's
  // fixed field key instead of a character field id. See PromptFieldVersionService.
  ipcMain.handle('promptFieldVersions:getByField', (_, fieldKey: keyof PromptTemplates) =>
    promptFieldVersionService.getVersionsByField(fieldKey)
  );
  ipcMain.handle('promptFieldVersions:getById', (_, id: string) => promptFieldVersionService.getVersionById(id));
  ipcMain.handle('promptFieldVersions:duplicate', (_, versionId: string) =>
    promptFieldVersionService.duplicateVersion(versionId)
  );
  ipcMain.handle('promptFieldVersions:updateContent', (_, id: string, content: string) => {
    guardProseContent(content, 'Template');
    return promptFieldVersionService.updateVersionContent(id, content);
  });
  ipcMain.handle('promptFieldVersions:delete', (_, id: string) => {
    promptFieldVersionService.deleteVersion(id);
    return { success: true };
  });
  ipcMain.handle('promptFieldVersions:resetToDefault', (_, fieldKey: keyof PromptTemplates) =>
    promptFieldVersionService.resetToDefault(fieldKey)
  );

  // Whole-app encryption (see appEncryption.ts). The renderer only ever passes passwords in;
  // nothing key-shaped comes back out. Failures are returned, not thrown, so the Settings UI
  // can show "password is incorrect" inline.
  const encryptionResult = (action: () => void) => {
    try {
      action();
      return { ok: true as const, enabled: isDatabaseEncrypted(getEffectiveDbPath()) };
    } catch (error) {
      return { ok: false as const, error: (error as Error).message };
    }
  };
  ipcMain.handle('encryption:getStatus', () => ({ enabled: isDatabaseEncrypted(getEffectiveDbPath()) }));
  ipcMain.handle('encryption:enable', (_, password: string) =>
    encryptionResult(() => enableEncryption(db!, password))
  );
  ipcMain.handle('encryption:changePassword', (_, currentPassword: string, newPassword: string) =>
    encryptionResult(() => changePassword(db!, currentPassword, newPassword))
  );
  ipcMain.handle('encryption:disable', (_, currentPassword: string) =>
    encryptionResult(() => disableEncryption(db!, currentPassword))
  );

  // Security handlers -- the Hidden Items PIN, a privacy screen (see securityService.ts). It
  // has nothing to do with app encryption above. `unlock` returns false on a wrong PIN rather
  // than throwing: a wrong PIN is an expected outcome, not an error.
  ipcMain.handle('security:unlock', (_, pin: string) => securityService.unlock(pin));

  ipcMain.handle('security:lock', () => {
    securityService.lock();
    return { success: true };
  });

  ipcMain.handle('security:setPin', (_, currentPin: string, newPin: string) => {
    try {
      // The old encryption key is derived from the current PIN, so changing it before the
      // upgrade has finished would strand any hidden items still waiting to be converted.
      if (!isLegacyDecryptDone(db!)) {
        throw new Error('Finish the pending upgrade first: restart RolePlaymate and enter your current PIN when asked.');
      }
      securityService.changePin(currentPin, newPin);
      return { ok: true as const };
    } catch (error) {
      return { ok: false as const, error: (error as Error).message };
    }
  });
}

function registerLorebookHandlers() {
  ipcMain.handle('lorebooks:getWorldBooks', () => lorebookService.listWorldBooks());

  // Per-book usage for the World Books grid: total times its entries were selected into a
  // prompt, and a token range for its enabled entries -- low is the always-on entries alone
  // (what every turn pays), high is every enabled entry (if all of them fired). Same chars/4
  // heuristic as the character/persona estimates.
  ipcMain.handle('lorebooks:getWorldBookStats', () => {
    const result: Record<string, { hits: number; tokensLow: number; tokensHigh: number }> = {};
    for (const book of lorebookService.listWorldBooks()) {
      if (book.isHidden && !securityService.isUnlocked()) continue;
      let hits = 0;
      let tokensLow = 0;
      let tokensHigh = 0;
      for (const entry of lorebookService.listEntries(book.id)) {
        hits += entry.hitCount;
        if (!entry.enabled) continue;
        const content = lorebookService.getActiveContent(entry.id).trim();
        if (!content) continue;
        const tokens = estimateTokens(content);
        tokensHigh += tokens;
        if (entry.alwaysOn) tokensLow += tokens;
      }
      result[book.id] = { hits, tokensLow, tokensHigh };
    }
    return result;
  });
  ipcMain.handle('lorebooks:getById', (_, id: string) => lorebookService.getBook(id));
  ipcMain.handle('lorebooks:create', (_, input: CreateLorebookInput) => {
    guardLorebookCreate(input);
    return lorebookService.createBook(input);
  });
  ipcMain.handle('lorebooks:update', (_, id: string, input: UpdateLorebookInput) => {
    guardLorebookUpdate(input);
    return lorebookService.updateBook(id, input);
  });
  ipcMain.handle('lorebooks:setHidden', (_, id: string, hidden: boolean) =>
    lorebookService.setHidden(id, hidden)
  );
  ipcMain.handle('lorebooks:delete', (_, id: string) => {
    lorebookService.deleteBook(id);
    return { success: true };
  });

  // Same convention as a character portrait and a persona avatar: pick, copy into
  // userData/images, hand back the path for the caller to save onto the book.
  ipcMain.handle('lorebooks:chooseImage', async () => {
    const path = await chooseCharacterImage(mainWindow);
    return path;
  });

  // Imports a world book from a saved lorebook-detail page ("Save Page As... > Webpage,
  // Complete" export from a chatbot site). Same shape as characters:importFromHtml --
  // parses what it can, reports what it couldn't find, and never fails the whole import over a
  // missing piece.
  ipcMain.handle('lorebooks:importFromHtml', async () => {
    if (!mainWindow) return null;

    const picked = await dialog.showOpenDialog(mainWindow, {
      title: 'Import lorebook from HTML',
      properties: ['openFile'],
      filters: [{ name: 'HTML pages', extensions: ['html', 'htm'] }],
    });
    if (picked.canceled || picked.filePaths.length === 0) return null;

    const htmlFilePath = picked.filePaths[0];
    const html = fs.readFileSync(htmlFilePath, 'utf-8');
    const parsed = parseLorebookHtml(html);

    // Copy the cover image before opening the transaction, for the same reason as
    // characters:importFromHtml -- file writes aren't transactional.
    const localImagePath = resolveLocalAvatarPath(htmlFilePath, parsed.avatarSrc);
    const copiedImagePath = localImagePath ? cloneCharacterImage(localImagePath) : null;

    const lorebook = transaction(db!, () => {
      const created = lorebookService.createBook({
        name: parsed.name,
        description: parsed.description ?? undefined,
      });

      if (copiedImagePath) {
        lorebookService.updateBook(created.id, { image: copiedImagePath });
      }

      for (const entry of parsed.entries) {
        lorebookService.createEntry({
          lorebookId: created.id,
          title: entry.title,
          keys: entry.keys,
          content: entry.content,
        });
      }

      return lorebookService.getBook(created.id)!;
    });

    if (localImagePath) {
      if (!copiedImagePath) {
        parsed.warnings.push('Found a cover image but could not copy it.');
      }
    } else if (parsed.avatarSrc) {
      parsed.warnings.push(
        'Cover image was not found next to the HTML file -- save the page as "Webpage, Complete" to include it, or add one manually.'
      );
    }

    return { lorebook, warnings: parsed.warnings };
  });

  // Bulk-creates a new world book from a hand-authored JSON file -- see
  // shared/lorebookImportSample.ts for the shape and the "Copy sample JSON" buttons that hand
  // it out.
  ipcMain.handle('lorebooks:importFromJson', async () => {
    if (!mainWindow) return null;

    const picked = await dialog.showOpenDialog(mainWindow, {
      title: 'Import world book from JSON',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (picked.canceled || picked.filePaths.length === 0) return null;

    const parsed = parseLorebookJson(fs.readFileSync(picked.filePaths[0], 'utf-8'));
    if (!parsed.name) {
      parsed.warnings.unshift('No "name" found -- used "Imported World Book". Rename it after importing.');
    }

    const lorebook = transaction(db!, () => {
      const created = lorebookService.createBook({
        name: parsed.name ?? 'Imported World Book',
        description: parsed.description ?? undefined,
      });
      for (const entry of parsed.entries) {
        const newEntry = lorebookService.createEntry({
          lorebookId: created.id,
          title: entry.title,
          keys: entry.keys,
          content: entry.content,
          alwaysOn: entry.alwaysOn,
          priority: entry.priority,
        });
        if (!entry.enabled) lorebookService.updateEntry(newEntry.id, { enabled: false });
      }
      return lorebookService.getBook(created.id)!;
    });

    return { lorebook, warnings: parsed.warnings };
  });

  ipcMain.handle('lorebooks:clone', (_, id: string) => {
    const source = lorebookService.getBook(id);
    if (!source) throw new Error(`Lorebook with id ${id} not found`);

    const clonedImagePath = source.image ? cloneCharacterImage(source.image) : null;
    return lorebookService.cloneBook(id, clonedImagePath);
  });

  // A character's personal book is created on demand rather than alongside every character,
  // so characters that never need one don't accumulate empty books.
  ipcMain.handle('lorebooks:getPersonalBook', (_, characterId: string) => {
    const character = characterService.getCharacterById(characterId);
    if (!character) throw new Error(`Character with id ${characterId} not found`);
    return lorebookService.getOrCreatePersonalBook(characterId, character.name);
  });

  // Same, for a persona's own private history.
  ipcMain.handle('lorebooks:getPersonalBookForPersona', (_, personaId: string) => {
    const persona = conversationService.getPersona(personaId);
    if (!persona) throw new Error(`UserPersona with id ${personaId} not found`);
    return lorebookService.getOrCreatePersonalBookForPersona(personaId, persona.name);
  });

  ipcMain.handle('lorebooks:getForCharacter', (_, characterId: string) =>
    lorebookService.getBooksForCharacter(characterId)
  );
  ipcMain.handle('lorebooks:attach', (_, characterId: string, lorebookId: string) => {
    lorebookService.attachBook(characterId, lorebookId);
    return { success: true };
  });
  ipcMain.handle('lorebooks:detach', (_, characterId: string, lorebookId: string) => {
    lorebookService.detachBook(characterId, lorebookId);
    return { success: true };
  });

  // Same, for a persona's own attached world books.
  ipcMain.handle('lorebooks:getForPersona', (_, personaId: string) =>
    lorebookService.getBooksForPersona(personaId)
  );
  ipcMain.handle('lorebooks:attachToPersona', (_, personaId: string, lorebookId: string) => {
    lorebookService.attachBookForPersona(personaId, lorebookId);
    return { success: true };
  });
  ipcMain.handle('lorebooks:detachFromPersona', (_, personaId: string, lorebookId: string) => {
    lorebookService.detachBookForPersona(personaId, lorebookId);
    return { success: true };
  });

  // Entries
  ipcMain.handle('loreEntries:getByBook', (_, lorebookId: string) =>
    lorebookService.listEntries(lorebookId)
  );
  ipcMain.handle('loreEntries:create', (_, input: CreateLorebookEntryInput) => {
    guardLoreEntryCreate(input);
    return lorebookService.createEntry(input);
  });
  ipcMain.handle('loreEntries:update', (_, id: string, input: UpdateLorebookEntryInput) => {
    guardLoreEntryUpdate(input);
    return lorebookService.updateEntry(id, input);
  });
  ipcMain.handle('loreEntries:delete', (_, id: string) => {
    lorebookService.deleteEntry(id);
    return { success: true };
  });
  ipcMain.handle('loreEntries:move', (_, entryId: string, targetLorebookId: string) =>
    lorebookService.moveEntry(entryId, targetLorebookId)
  );
  ipcMain.handle('loreEntries:moveMany', (_, entryIds: string[], targetLorebookId: string) =>
    lorebookService.moveEntries(entryIds, targetLorebookId)
  );

  // Bulk-adds entries to an already-existing book (a character's or persona's personal
  // history) from a hand-authored JSON file. "name"/"description" in the JSON, if present,
  // are ignored -- the book already exists.
  ipcMain.handle('loreEntries:importFromJson', async (_, lorebookId: string) => {
    if (!mainWindow) return null;

    const picked = await dialog.showOpenDialog(mainWindow, {
      title: 'Import entries from JSON',
      properties: ['openFile'],
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (picked.canceled || picked.filePaths.length === 0) return null;

    const parsed = parseLorebookJson(fs.readFileSync(picked.filePaths[0], 'utf-8'));

    transaction(db!, () => {
      for (const entry of parsed.entries) {
        const newEntry = lorebookService.createEntry({
          lorebookId,
          title: entry.title,
          keys: entry.keys,
          content: entry.content,
          alwaysOn: entry.alwaysOn,
          priority: entry.priority,
        });
        if (!entry.enabled) lorebookService.updateEntry(newEntry.id, { enabled: false });
      }
    });

    return { count: parsed.entries.length, warnings: parsed.warnings };
  });

  // Entry versions -- same operations the character field editor offers.
  ipcMain.handle('loreVersions:getByEntry', (_, entryId: string) =>
    lorebookService.getVersions(entryId)
  );
  ipcMain.handle('loreVersions:create', (_, entryId: string, content: string) => {
    guardLoreText(content);
    return lorebookService.createVersion(entryId, content);
  });
  ipcMain.handle('loreVersions:updateContent', (_, versionId: string, content: string) => {
    guardLoreText(content);
    return lorebookService.updateVersionContent(versionId, content);
  });
  ipcMain.handle('loreVersions:delete', (_, versionId: string) => {
    lorebookService.deleteVersion(versionId);
    return { success: true };
  });
}

/**
 * Chat is the only feature here that pushes to the renderer rather than answering it: a
 * reply arrives token by token, so `chat:send` returns a streamId immediately and the tokens
 * follow as events.
 *
 * One channel carrying a discriminated union, not four channels -- one listener
 * registration, one switch, one cleanup path in the renderer.
 */
/**
 * A hidden character/persona can't be selected in Chat's dropdowns while locked (existing
 * list filtering), so this should never actually fire through the UI -- it's a backstop
 * against a stale route/request reaching generation anyway (e.g. the Chat page still mounted
 * on a conversation whose character was hidden and the app locked without navigating away).
 * Hidden means "needs the PIN", so generation is refused while locked rather than quietly
 * working with content the user has put behind the privacy screen.
 */
function assertHiddenContentAccessible(
  characterId: string | null,
  personaId?: string | null,
  scenarioId?: string | null,
  groupId?: string | null,
  conversationId?: string
): void {
  if (securityService.isUnlocked()) return;
  if (characterId && characterService.getCharacterById(characterId)?.isHidden) {
    throw new Error('This character is hidden -- unlock with the PIN before chatting with it.');
  }
  // A guest brought in with "Respond as" puts their name and description into the owning
  // character's prompt from then on (see ChatSessionManager.getGuestScene), so -- like a group's
  // roster below -- one hidden guest is enough to refuse.
  if (conversationId && !groupId) {
    const ownerId = conversationService.getConversation(conversationId)?.characterId;
    const hiddenGuest =
      ownerId &&
      conversationService
        .getMessages(conversationId)
        .some(
          (m) =>
            isGuestLine(m, ownerId) &&
            m.speakerCharacterId &&
            characterService.getCharacterById(m.speakerCharacterId)?.isHidden
        );
    if (hiddenGuest) {
      throw new Error('A character in this scene is hidden -- unlock with the PIN before chatting here.');
    }
  }
  if (groupId) {
    const group = groupService.getGroupById(groupId);
    if (group?.isHidden) {
      throw new Error('This group is hidden -- unlock with the PIN before chatting in it.');
    }
    // One hidden member is enough: replying as anyone else would still put their card in the
    // scene (their name and description reach every other member's prompt).
    if (group?.members.some((m) => characterService.getCharacterById(m.characterId)?.isHidden)) {
      throw new Error('A character in this group is hidden -- unlock with the PIN before chatting in it.');
    }
  }
  if (personaId && conversationService.getPersona(personaId)?.isHidden) {
    throw new Error('This persona is hidden -- unlock with the PIN before using it.');
  }
  if (scenarioId && scenarioService.getScenario(scenarioId)?.isHidden) {
    throw new Error('This scenario is hidden -- unlock with the PIN before using it.');
  }
}

/** The character who speaks a group conversation's opening greeting: first on the roster. */
function resolveGroupGreetingSpeaker(groupId: string): string {
  const group = groupService.getGroupById(groupId);
  const speaker = group?.members[0]?.characterId;
  if (!speaker) throw new Error('This group has no characters');
  return speaker;
}

/** A conversation may only pick a scenario owned by its own character or group -- the picker
 * already filters this way, so this is a backstop against a stale or forged request. */
function assertScenarioOwnedBy(
  scenarioId: string | null | undefined,
  characterId?: string | null,
  groupId?: string | null
): void {
  if (!scenarioId) return;
  const scenario = scenarioService.getScenario(scenarioId);
  if (!scenario) throw new Error('Scenario not found');
  const matches = groupId ? scenario.groupId === groupId : scenario.characterId === (characterId ?? null);
  if (!matches) throw new Error("That scenario doesn't belong to this conversation's character or group");
}

/** Creates a conversation with its opening greeting resolved the way the chat's start screen does. */
function createConversationWithGreeting(input: CreateConversationInput): Conversation {
  // Resolve the persona first: the greeting contains {{user}}, so building it without the
  // persona would greet "User" by name in a conversation that has one selected. The greeting
  // itself now comes from the selected scenario (if any) rather than the character -- no
  // scenario selected means no greeting, same as no scenario means no [SCENARIO] section.
  const persona = input.userPersonaId
    ? conversationService.getPersona(input.userPersonaId)
    : null;
  const scenarioGreeting = input.scenarioId ? scenarioService.getActiveGreeting(input.scenarioId) : null;

  // A group conversation's greeting is spoken by the group's first roster member (the
  // scenario's `{{char}}` resolves to them), and the scenario has to belong to the group.
  const greetingSpeakerId = input.groupId ? resolveGroupGreetingSpeaker(input.groupId) : undefined;
  assertScenarioOwnedBy(input.scenarioId, input.characterId, input.groupId);
  const characterId = input.characterId ?? greetingSpeakerId;
  if (!characterId) throw new Error('A conversation needs a character or a group');
  // Quick characters exist only to be a guest speaker in someone else's chat ("Respond as"); a chat
  // can't be opened with one directly. Promote it first. A group's roster is not checked here.
  if (input.characterId && characterService.getCharacterById(input.characterId)?.isQuick) {
    throw new Error('A quick character cannot start a chat. Promote it to the main Characters list first.');
  }

  const built = promptBuilder.buildSystemPrompt(characterId, {
    personaName: persona?.name ?? null,
    personaBackground: persona?.background ?? null,
    scenarioGreeting,
  });
  return conversationService.createConversation({ ...input, greeting: built.greeting, greetingSpeakerId });
}

/** A speed test measures how fast each model replies, so nothing else may use the GPU while it runs:
 * chat replies, reply suggestions and speech are refused until it finishes or is stopped. (The test's
 * own conversations are written by the runner directly, not through these handlers.) */
function assertNoSpeedTest(): void {
  if (automationRunner.getActiveBenchmark()) {
    throw new Error('A speed test is running. Chat is paused so its timings stay accurate -- wait for it to finish or stop it.');
  }
}

/** An automated run owns its conversation until it ends; the chat can't also write to it. */
function assertNotAutomating(conversationId: string): void {
  if (automationRunner.isAutomating(conversationId)) {
    throw new Error('An automated run is using this conversation. Stop it first.');
  }
}

function registerAutomationHandlers() {
  const broadcast = (progress: AutomationProgress) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send('automation:progress', progress);
    }
  };
  automationRunner.onProgress = broadcast;
  automationRunner.createConversation = createConversationWithGreeting;
  automationRunner.onBenchmarkProgress = (progress: BenchmarkProgress) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send('benchmark:progress', progress);
    }
  };

  // --- Speed tests (Model Tuning page) ---
  const benchmarkDetail = (id: string): BenchmarkDetail | null => {
    const summary = automationRunService.getBenchmarkSummary(id);
    if (!summary) return null;
    const results = automationRunService
      .getBenchmarkRuns(id)
      .map(({ summary: run, turns }) =>
        summariseModelRun(
          run.model,
          run.id,
          run.status,
          run.error,
          turns,
          run.finishedAt ? new Date(run.finishedAt).getTime() - new Date(run.startedAt).getTime() : null,
          run.requestedTurns
        )
      );
    return { summary, results };
  };
  const benchmarkVisible = (id: string) =>
    automationRunService.listBenchmarks(securityService.isUnlocked(), 1000).some((b) => b.id === id);

  ipcMain.handle('benchmark:start', (_, request: BenchmarkStartRequest) => {
    assertHiddenContentAccessible(request.characterId, request.personaId, request.scenarioId ?? null, null);
    assertScenarioOwnedBy(request.scenarioId, request.characterId, null);
    return automationRunner.startBenchmark(request);
  });
  ipcMain.handle('benchmark:stop', () => {
    automationRunner.stopBenchmark();
    return { success: true };
  });
  ipcMain.handle('benchmark:modelHistory', () => automationRunService.getModelSpeedHistory(securityService.isUnlocked()));
  ipcMain.handle('benchmark:skip', () => ({ skipped: automationRunner.skipCurrentModel() }));
  ipcMain.handle('benchmark:getActive', () => automationRunner.getActiveBenchmark());
  ipcMain.handle('benchmark:list', () => automationRunService.listBenchmarks(securityService.isUnlocked()));
  ipcMain.handle('benchmark:get', (_, id: string) => {
    if (!benchmarkVisible(id)) throw new Error('Speed test not found.');
    return benchmarkDetail(id);
  });
  ipcMain.handle('benchmark:delete', (_, id: string) => {
    if (automationRunner.getActiveBenchmark()?.benchmark.id === id) throw new Error('Stop the test before deleting it.');
    if (!benchmarkVisible(id)) throw new Error('Speed test not found.');
    automationRunService.deleteBenchmark(id);
    return { success: true };
  });
  ipcMain.handle('benchmark:export', async (event, id: string, format: AutomationExportFormat) => {
    if (!benchmarkVisible(id)) throw new Error('Speed test not found.');
    const detail = benchmarkDetail(id);
    if (!detail) throw new Error('Speed test not found.');
    const stamp = detail.summary.startedAt.slice(0, 19).replace(/[:T]/g, '-');
    const win = BrowserWindow.fromWebContents(event.sender);
    const options = {
      title: 'Export speed test',
      defaultPath: `speed-test-${stamp}.${format}`,
      filters: format === 'json' ? [{ name: 'JSON', extensions: ['json'] }] : [{ name: 'Markdown', extensions: ['md'] }],
    };
    const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return { saved: false as const };
    // The JSON adds every reply's own figures, so a number in the table can be traced back to turns.
    const perTurn = automationRunService.getBenchmarkRuns(id).map(({ summary: run, turns }) => ({
      model: run.model,
      turns: turns.map((turn) => ({
        index: turn.index,
        replyMs: turn.assistantMessage.generationMs,
        inputTokens: turn.debug.inputTokens,
        outputTokens: turn.debug.outputTokens,
        timings: turn.debug.timings ?? null,
      })),
    }));
    await fs.promises.writeFile(
      result.filePath,
      format === 'json' ? JSON.stringify({ ...detail, perTurn }, null, 2) : renderBenchmarkMarkdown(detail),
      'utf-8'
    );
    return { saved: true as const, path: result.filePath };
  });

  ipcMain.handle('automation:start', (_, request: AutomationStartRequest) => {
    guardDirections(request.directions);
    guardDirections(request.personaDirections);
    const conversation = conversationService.getConversation(request.conversationId);
    assertHiddenContentAccessible(
      conversation?.characterId ?? null,
      request.personaId,
      conversation?.scenarioId,
      conversation?.groupId,
      request.conversationId
    );
    const run = automationRunner.start(request);
    broadcast({ run, phase: 'idle', transcriptChanged: false });
    return run;
  });

  ipcMain.handle('automation:stop', () => {
    automationRunner.stop();
    return { success: true };
  });

  ipcMain.handle('automation:getActive', () => automationRunner.getActiveProgress());

  ipcMain.handle('automation:list', () => automationRunService.listRuns(securityService.isUnlocked()));

  ipcMain.handle('automation:delete', (_, runId: string) => {
    if (automationRunner.getActive()?.id === runId) throw new Error('Stop the run before deleting its log.');
    if (!automationRunService.isVisible(runId, securityService.isUnlocked())) throw new Error('Run not found.');
    automationRunService.deleteRun(runId);
    return { success: true };
  });

  // Saves the log wherever the user picks. The database copy is encrypted with the rest of the app
  // when app encryption is on; what this writes is a plain file, because that is the point of it.
  ipcMain.handle('automation:export', async (event, runId: string, format: AutomationExportFormat) => {
    if (!automationRunService.isVisible(runId, securityService.isUnlocked())) throw new Error('Run not found.');
    const log = automationRunService.getLog(runId);
    if (!log) throw new Error('Run not found.');
    const stamp = log.run.startedAt.slice(0, 19).replace(/[:T]/g, '-');
    const safeName = `${log.run.characterName}-${stamp}`.replace(/[^\w.-]+/g, '_');
    const win = BrowserWindow.fromWebContents(event.sender);
    const options = {
      title: 'Export automated run',
      defaultPath: `automated-run-${safeName}.${format}`,
      filters:
        format === 'json'
          ? [{ name: 'JSON', extensions: ['json'] }]
          : [{ name: 'Markdown', extensions: ['md'] }],
    };
    const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options);
    if (result.canceled || !result.filePath) return { saved: false as const };
    await fs.promises.writeFile(
      result.filePath,
      format === 'json' ? JSON.stringify(log, null, 2) : renderRunMarkdown(log),
      'utf-8'
    );
    return { saved: true as const, path: result.filePath };
  });
}

function registerChatHandlers() {
  ipcMain.handle('chat:send', (event, request: ChatSendRequest & { characterId: string; personaId?: string; model: string }) => {
    assertNotAutomating(request.conversationId);
    assertNoSpeedTest();
    guardChatMessage(request.message);
    guardDirections(request.directions);
    const streamId = randomUUID();
    const sender = event.sender;

    const send = (payload: ChatStreamEvent) => {
      // The window can close mid-stream; sending to a destroyed webContents throws.
      if (!sender.isDestroyed()) sender.send('chat:stream', payload);
    };

    const persona = request.personaId ? conversationService.getPersona(request.personaId) : null;

    // Deliberately not awaited: the handler returns the streamId straight away so the
    // renderer can subscribe before tokens start arriving.
    void (async () => {
      try {
        const conversation = conversationService.getConversation(request.conversationId);
        assertHiddenContentAccessible(request.characterId, request.personaId, conversation?.scenarioId, conversation?.groupId, request.conversationId);
        const { message, debug, userMessage } = await chatSessions.generate(
          {
            conversationId: request.conversationId,
            characterId: request.characterId,
            personaId: request.personaId ?? null,
            personaName: persona?.name ?? null,
            personaBackground: persona?.background ?? null,
            userMessage: request.message,
            model: request.model,
            directions: request.directions,
            samplers: request.samplers,
          },
          (text) => send({ streamId, type: 'token', text })
        );
        send({ streamId, type: 'done', message, debug, userMessage });
      } catch (error) {
        // A cancel is a user action, not a failure -- the renderer treats them differently.
        if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
          send({ streamId, type: 'cancelled' });
        } else {
          send({ streamId, type: 'error', message: (error as Error).message });
        }
      }
    })();

    return { streamId };
  });

  // Redo: same streaming shape as chat:send, but the terminal event is 'variantDone' so the
  // renderer replaces the pending message in place instead of appending a new one.
  ipcMain.handle('chat:regenerate', (event, request: ChatRegenerateRequest) => {
    assertNotAutomating(request.conversationId);
    assertNoSpeedTest();
    const streamId = randomUUID();
    const sender = event.sender;

    const send = (payload: ChatStreamEvent) => {
      if (!sender.isDestroyed()) sender.send('chat:stream', payload);
    };

    void (async () => {
      try {
        const conversation = conversationService.getConversation(request.conversationId);
        assertHiddenContentAccessible(
          conversation?.characterId ?? null,
          conversation?.userPersonaId,
          conversation?.scenarioId,
          conversation?.groupId,
          request.conversationId
        );
        const { message, debug } = await chatSessions.regenerate(
          request.conversationId,
          (text) => send({ streamId, type: 'token', text }),
          request.samplers,
          request.model
        );
        send({ streamId, type: 'variantDone', message, debug });
      } catch (error) {
        if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
          send({ streamId, type: 'cancelled' });
        } else {
          send({ streamId, type: 'error', message: (error as Error).message });
        }
      }
    })();

    return { streamId };
  });

  // Rewrites the user message behind the pending reply and regenerates that reply against the
  // new text -- same streaming shape as chat:regenerate (terminal 'variantDone'), since this
  // also replaces the pending message's shown content rather than appending a new one.
  ipcMain.handle(
    'chat:editPriorMessage',
    (
      event,
      request: ChatEditPriorMessageRequest & { characterId: string; personaId?: string; model: string }
    ) => {
      assertNotAutomating(request.conversationId);
    assertNoSpeedTest();
      guardChatMessage(request.message);
      guardDirections(request.directions);
      const streamId = randomUUID();
      const sender = event.sender;

      const send = (payload: ChatStreamEvent) => {
        if (!sender.isDestroyed()) sender.send('chat:stream', payload);
      };

      const persona = request.personaId ? conversationService.getPersona(request.personaId) : null;

      void (async () => {
        try {
          const conversation = conversationService.getConversation(request.conversationId);
          assertHiddenContentAccessible(request.characterId, request.personaId, conversation?.scenarioId, conversation?.groupId, request.conversationId);
          const { message, debug, userMessage } = await chatSessions.editPriorUserMessage(
            {
              conversationId: request.conversationId,
              messageId: request.messageId,
              characterId: request.characterId,
              personaId: request.personaId ?? null,
              personaName: persona?.name ?? null,
              personaBackground: persona?.background ?? null,
              userMessage: request.message,
              model: request.model,
              directions: request.directions,
              samplers: request.samplers,
            },
            (text) => send({ streamId, type: 'token', text })
          );
          send({ streamId, type: 'variantDone', message, debug, userMessage });
        } catch (error) {
          if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
            send({ streamId, type: 'cancelled' });
          } else {
            send({ streamId, type: 'error', message: (error as Error).message });
          }
        }
      })();

      return { streamId };
    }
  );

  // Lets the character take another turn on its own -- same streaming shape as chat:send, and
  // the same terminal 'done' event, since this appends a brand-new message rather than
  // replacing the pending one in place (that's what chat:regenerate's 'variantDone' is for).
  ipcMain.handle(
    'chat:continue',
    (event, request: { conversationId: string; characterId: string; personaId?: string; model: string; directions?: string; recordDirections?: boolean; samplers?: Partial<SamplerParams> }) => {
      assertNotAutomating(request.conversationId);
    assertNoSpeedTest();
      guardDirections(request.directions);
      const streamId = randomUUID();
      const sender = event.sender;

      const send = (payload: ChatStreamEvent) => {
        if (!sender.isDestroyed()) sender.send('chat:stream', payload);
      };

      const persona = request.personaId ? conversationService.getPersona(request.personaId) : null;

      void (async () => {
        try {
          const conversation = conversationService.getConversation(request.conversationId);
          assertHiddenContentAccessible(request.characterId, request.personaId, conversation?.scenarioId, conversation?.groupId, request.conversationId);
          const { message, debug, userMessage } = await chatSessions.continueAsCharacter(
            {
              conversationId: request.conversationId,
              characterId: request.characterId,
              personaId: request.personaId ?? null,
              personaName: persona?.name ?? null,
              personaBackground: persona?.background ?? null,
              model: request.model,
              directions: request.directions,
              recordDirections: request.recordDirections === true,
              samplers: request.samplers,
            },
            (text) => send({ streamId, type: 'token', text })
          );
          send({ streamId, type: 'done', message, debug, userMessage });
        } catch (error) {
          if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
            send({ streamId, type: 'cancelled' });
          } else {
            send({ streamId, type: 'error', message: (error as Error).message });
          }
        }
      })();

      return { streamId };
    }
  );

  // Generates the reply that is missing after a user message (its reply was deleted, or generation
  // failed). Same streaming shape as chat:send, but the user message already exists, so it is
  // answered rather than inserted again -- see GenerateRequest.replyToMessageId.
  ipcMain.handle(
    'chat:replyToLast',
    (event, request: { conversationId: string; characterId: string; personaId?: string; model: string; directions?: string; samplers?: Partial<SamplerParams> }) => {
      assertNotAutomating(request.conversationId);
    assertNoSpeedTest();
      guardDirections(request.directions);
      const streamId = randomUUID();
      const sender = event.sender;

      const send = (payload: ChatStreamEvent) => {
        if (!sender.isDestroyed()) sender.send('chat:stream', payload);
      };

      const persona = request.personaId ? conversationService.getPersona(request.personaId) : null;

      void (async () => {
        try {
          const conversation = conversationService.getConversation(request.conversationId);
          assertHiddenContentAccessible(request.characterId, request.personaId, conversation?.scenarioId, conversation?.groupId, request.conversationId);
          const lastMessage = conversationService.getMessages(request.conversationId).at(-1);
          if (!lastMessage || lastMessage.role !== 'user') {
            throw new Error('There is no unanswered message to reply to.');
          }
          const { message, debug, userMessage } = await chatSessions.generate(
            {
              conversationId: request.conversationId,
              characterId: request.characterId,
              personaId: request.personaId ?? null,
              personaName: persona?.name ?? null,
              personaBackground: persona?.background ?? null,
              userMessage: lastMessage.content,
              replyToMessageId: lastMessage.id,
              model: request.model,
              directions: request.directions,
              samplers: request.samplers,
            },
            (text) => send({ streamId, type: 'token', text })
          );
          send({ streamId, type: 'done', message, debug, userMessage });
        } catch (error) {
          if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
            send({ streamId, type: 'cancelled' });
          } else {
            send({ streamId, type: 'error', message: (error as Error).message });
          }
        }
      })();

      return { streamId };
    }
  );

  // Edits the last message when it is a user line with no reply yet -- see
  // ChatSessionManager.editUnansweredUserMessage.
  ipcMain.handle(
    'chat:editUnansweredUser',
    (_, conversationId: string, messageId: string, content: string, directions?: string) => {
      assertNotAutomating(conversationId);
      guardChatMessage(content);
      guardDirections(directions);
      return chatSessions.editUnansweredUserMessage(conversationId, messageId, content, directions);
    }
  );

  ipcMain.handle('chat:getVariants', (_, messageId: string) =>
    conversationService.getVariants(messageId)
  );

  // "View prompt" on a message's hover tooltip -- the logged prompt and prompt pieces for
  // whichever variant of that message is currently selected.
  ipcMain.handle('chat:getMessageDebug', (_, messageId: string) =>
    conversationService.getVariantDebug(messageId)
  );

  // Prompt Debugging pane's history list -- every turn's logged prompt for this conversation.
  ipcMain.handle('chat:getDebugHistory', (_, conversationId: string) =>
    conversationService.getDebugHistory(conversationId)
  );

  // "Generate image": the loaded chat model drafts a prompt from the scene, the user edits it,
  // KVGenius renders it, and the user picks a character or persona gallery to keep it in.
  // Nothing is written to a gallery until imageGen:save.
  ipcMain.handle('imageGen:status', () => imageGen.status());

  ipcMain.handle(
    'imageGen:composePrompt',
    async (
      _,
      request: { conversationId: string; characterId: string; personaId?: string; model: string; hint?: string }
    ) => {
      const conversation = conversationService.getConversation(request.conversationId);
      assertHiddenContentAccessible(request.characterId, request.personaId, conversation?.scenarioId, conversation?.groupId);
      const persona = request.personaId ? conversationService.getPersona(request.personaId) : null;
      const prompt = await chatSessions.composeImagePrompt(
        request.conversationId,
        request.characterId,
        request.personaId ?? null,
        persona?.name ?? null,
        persona?.background ?? null,
        request.model,
        request.hint
      );
      return { prompt };
    }
  );

  ipcMain.handle(
    'imageGen:generate',
    (_, request: { requestId: string; prompt: string; aspect: ImageGenAspect }) =>
      imageGen.generate(request.requestId, request.prompt, request.aspect)
  );

  ipcMain.handle('imageGen:cancel', (_, requestId: string) => imageGen.cancel(requestId));

  ipcMain.handle(
    'imageGen:save',
    (_, request: { resultId: string; target: ImageGenSaveTarget; targetId: string }) => {
      if (request.target === 'character') {
        assertHiddenContentAccessible(request.targetId);
        if (!characterService.getCharacterById(request.targetId)) throw new Error('Character not found.');
      } else {
        assertHiddenContentAccessible(null, request.targetId);
        if (!conversationService.getPersona(request.targetId)) throw new Error('Persona not found.');
      }
      // Copied (and encrypted, when app encryption is on) like any other imported portrait, so
      // the gallery keeps working after KVGenius clears its own folder.
      const stored = copyImageIntoLibrary(imageGen.resultPath(request.resultId));
      return request.target === 'character'
        ? characterImageService.addImage(request.targetId, stored)
        : personaImageService.addImage(request.targetId, stored);
    }
  );

  // A draft for the composer, not a real turn -- never persisted, never touches the model
  // context. See ChatSessionManager.suggestReply.
  ipcMain.handle(
    'chat:suggestReply',
    async (
      _,
      request: { conversationId: string; characterId: string; personaId?: string; model: string }
    ) => {
      assertNoSpeedTest();
      const conversation = conversationService.getConversation(request.conversationId);
      assertHiddenContentAccessible(request.characterId, request.personaId, conversation?.scenarioId, conversation?.groupId, request.conversationId);
      const persona = request.personaId ? conversationService.getPersona(request.personaId) : null;
      const suggestion = await chatSessions.suggestReply(
        request.conversationId,
        request.characterId,
        request.personaId ?? null,
        persona?.name ?? null,
        persona?.background ?? null,
        request.model
      );
      return { suggestion };
    }
  );

  ipcMain.handle(
    'chat:selectVariant',
    (_, conversationId: string, messageId: string, variantId: string) => {
      assertNotAutomating(conversationId);
      return chatSessions.chooseVariant(conversationId, messageId, variantId);
    }
  );

  // Bookmarking a redo candidate is a pure flag flip with no effect on generation state, so it
  // goes straight to the service rather than through ChatSessionManager (unlike selecting or
  // editing a variant, which must stay consistent with the session's pending/history state).
  ipcMain.handle('chat:toggleVariantStar', (_, variantId: string, starred: boolean) =>
    conversationService.setVariantStarred(variantId, starred)
  );

  // Hand-edits the last (pending) assistant message -- see ChatSessionManager.editMessage for
  // why this creates a new variant rather than mutating the shown one in place.
  ipcMain.handle('chat:editMessage', (_, conversationId: string, messageId: string, content: string) => {
  assertNotAutomating(conversationId);
    guardChatMessage(content);
    return chatSessions.editMessage(conversationId, messageId, content);
  });

  // Same for a scene-change suggestion: it is found after the reply has been delivered.
  chatSessions.onSceneSuggestion = (conversationId, payload) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send('chat:scene-suggestion', { conversationId, ...payload });
      }
    }
  };

  // Extraction outlives the request that triggered it, so its result is pushed rather than
  // returned. Broadcast to every window: two windows can have the same conversation open.
  chatSessions.onMemoriesExtracted = (conversationId, added) => {
    automationRunner.noteMemoriesAdded(conversationId, added);
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) {
        win.webContents.send('chat:memories-updated', { conversationId, added });
      }
    }
  };

  ipcMain.handle('memories:getAll', (_, conversationId: string) =>
    conversationService.listMemories(conversationId)
  );

  ipcMain.handle('memories:count', (_, conversationId: string) =>
    conversationService.countMemories(conversationId)
  );

  // Manually added memories are 'manual', which makes them pinned: always injected,
  // bypassing both the similarity threshold and the token budget.
  ipcMain.handle('memories:add', (_, conversationId: string, content: string) => {
    guardMemory(content);
    return conversationService.addMemory({ conversationId, content, source: 'manual' });
  });

  ipcMain.handle('memories:update', (_, id: string, content: string) => {
    guardMemory(content);
    return conversationService.updateMemory(id, content);
  });

  ipcMain.handle('memories:setPinned', (_, id: string, pinned: boolean) => {
    return conversationService.setMemorySource(id, pinned ? 'manual' : 'auto');
  });

  ipcMain.handle('memories:delete', (_, id: string) => {
    conversationService.deleteMemory(id);
    return { success: true };
  });

  // Clean-up for a pile of junk memories: automatic ones today's extraction filters would reject, and
  // automatic ones that restate an earlier one by meaning. Pinned memories are never touched.
  ipcMain.handle('memories:prune', (_, conversationId: string) => {
    const embeddingModel = getConfiguredMemoryEmbeddingModel();
    const rows = conversationService.listMemoriesWithEmbeddings(conversationId).map((row) => ({
      id: row.memory.id,
      content: row.memory.content,
      source: row.memory.source,
      vector: row.embedding && row.embeddingModel === embeddingModel ? blobToVector(row.embedding) : null,
    }));
    const ids = pickPrunable(rows);
    for (const id of ids) conversationService.deleteMemory(id);
    return { removed: ids.length, remaining: rows.length - ids.length };
  });

  ipcMain.handle('memories:deleteAll', (_, conversationId: string) => {
    conversationService.deleteAllMemories(conversationId);
    return { success: true };
  });

  ipcMain.handle('chat:deleteMessage', (_, conversationId: string, messageId: string) => {
  assertNotAutomating(conversationId);
    chatSessions.deleteMessage(conversationId, messageId);
    return { success: true };
  });

  ipcMain.handle('chat:cancel', (_, conversationId: string) => ({
    cancelled: chatSessions.cancel(conversationId),
  }));

  ipcMain.handle('chat:isGenerating', (_, conversationId: string) =>
    chatSessions.isGenerating(conversationId)
  );
}
