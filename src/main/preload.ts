import { contextBridge, ipcRenderer } from 'electron';
import { CreateCharacterInput, UpdateCharacterInput } from '../shared/types/character';
import { ImageCropLocation, SetImageCropInput } from '../shared/types/imageCrop';
import { CreateGroupInput, UpdateGroupInput } from '../shared/types/group';

type EncryptionResult = { ok: true; enabled: boolean } | { ok: false; error: string };

contextBridge.exposeInMainWorld('electronAPI', {
  characters: {
    getAll: () => ipcRenderer.invoke('characters:getAll'),
    getById: (id: string) => ipcRenderer.invoke('characters:getById', id),
    create: (input: CreateCharacterInput) => ipcRenderer.invoke('characters:create', input),
    update: (id: string, input: UpdateCharacterInput) => ipcRenderer.invoke('characters:update', id, input),
    setHidden: (id: string, hidden: boolean) => ipcRenderer.invoke('characters:setHidden', id, hidden),
    promoteQuick: (id: string) => ipcRenderer.invoke('characters:promoteQuick', id),
    clone: (id: string) => ipcRenderer.invoke('characters:clone', id),
    delete: (id: string) => ipcRenderer.invoke('characters:delete', id),
    importFromHtml: () => ipcRenderer.invoke('characters:importFromHtml'),
    getIssues: () => ipcRenderer.invoke('characters:getIssues'),
    getTokenEstimate: (id: string) => ipcRenderer.invoke('characters:getTokenEstimate', id),
    getAllTokenEstimates: () => ipcRenderer.invoke('characters:getAllTokenEstimates'),
  },

  fields: {
    getByCharacter: (characterId: string) => ipcRenderer.invoke('fields:getByCharacter', characterId),
  },

  fieldVersions: {
    getByField: (fieldId: string) => ipcRenderer.invoke('fieldVersions:getByField', fieldId),
    getById: (id: string) => ipcRenderer.invoke('fieldVersions:getById', id),
    duplicate: (versionId: string) => ipcRenderer.invoke('fieldVersions:duplicate', versionId),
    updateContent: (id: string, content: string) => ipcRenderer.invoke('fieldVersions:updateContent', id, content),
    delete: (id: string) => ipcRenderer.invoke('fieldVersions:delete', id),
  },

  characterImages: {
    getByCharacter: (characterId: string) => ipcRenderer.invoke('characterImages:getByCharacter', characterId),
    getAllGroupedByCharacter: () => ipcRenderer.invoke('characterImages:getAllGroupedByCharacter'),
    add: (characterId: string) => ipcRenderer.invoke('characterImages:add', characterId),
    remove: (id: string) => ipcRenderer.invoke('characterImages:remove', id),
    setCover: (id: string) => ipcRenderer.invoke('characterImages:setCover', id),
  },

  personaImages: {
    getByPersona: (personaId: string) => ipcRenderer.invoke('personaImages:getByPersona', personaId),
    getAllGroupedByPersona: () => ipcRenderer.invoke('personaImages:getAllGroupedByPersona'),
    add: (personaId: string) => ipcRenderer.invoke('personaImages:add', personaId),
    remove: (id: string) => ipcRenderer.invoke('personaImages:remove', id),
    setCover: (id: string) => ipcRenderer.invoke('personaImages:setCover', id),
  },

  imageCrops: {
    getForImages: (imageIds: string[]) => ipcRenderer.invoke('imageCrops:getForImages', imageIds),
    set: (input: SetImageCropInput) => ipcRenderer.invoke('imageCrops:set', input),
    reset: (imageId: string, location: ImageCropLocation) =>
      ipcRenderer.invoke('imageCrops:reset', imageId, location),
  },

  groups: {
    getAll: () => ipcRenderer.invoke('groups:getAll'),
    getById: (id: string) => ipcRenderer.invoke('groups:getById', id),
    create: (input: CreateGroupInput) => ipcRenderer.invoke('groups:create', input),
    update: (id: string, input: UpdateGroupInput) => ipcRenderer.invoke('groups:update', id, input),
    setMembers: (id: string, characterIds: string[]) => ipcRenderer.invoke('groups:setMembers', id, characterIds),
    setHidden: (id: string, hidden: boolean) => ipcRenderer.invoke('groups:setHidden', id, hidden),
    delete: (id: string) => ipcRenderer.invoke('groups:delete', id),
  },

  scenarios: {
    getByCharacter: (characterId: string) => ipcRenderer.invoke('scenarios:getByCharacter', characterId),
    getByGroup: (groupId: string) => ipcRenderer.invoke('scenarios:getByGroup', groupId),
    getById: (id: string) => ipcRenderer.invoke('scenarios:getById', id),
    create: (input: { characterId?: string; groupId?: string; name: string; description?: string }) => ipcRenderer.invoke('scenarios:create', input),
    update: (id: string, input: { name?: string; description?: string }) => ipcRenderer.invoke('scenarios:update', id, input),
    setHidden: (id: string, hidden: boolean) => ipcRenderer.invoke('scenarios:setHidden', id, hidden),
    delete: (id: string) => ipcRenderer.invoke('scenarios:delete', id),
  },

  scenarioVersions: {
    getByScenario: (scenarioId: string) => ipcRenderer.invoke('scenarioVersions:getByScenario', scenarioId),
    create: (scenarioId: string, content: string) =>
      ipcRenderer.invoke('scenarioVersions:create', scenarioId, content),
    updateContent: (id: string, content: string) =>
      ipcRenderer.invoke('scenarioVersions:updateContent', id, content),
    delete: (id: string) => ipcRenderer.invoke('scenarioVersions:delete', id),
  },

  scenarioGreetingVersions: {
    getByScenario: (scenarioId: string) =>
      ipcRenderer.invoke('scenarioGreetingVersions:getByScenario', scenarioId),
    create: (scenarioId: string, content: string) =>
      ipcRenderer.invoke('scenarioGreetingVersions:create', scenarioId, content),
    updateContent: (id: string, content: string) =>
      ipcRenderer.invoke('scenarioGreetingVersions:updateContent', id, content),
    delete: (id: string) => ipcRenderer.invoke('scenarioGreetingVersions:delete', id),
  },

  scenarioImages: {
    getByScenario: (scenarioId: string) => ipcRenderer.invoke('scenarioImages:getByScenario', scenarioId),
    add: (scenarioId: string) => ipcRenderer.invoke('scenarioImages:add', scenarioId),
    remove: (id: string) => ipcRenderer.invoke('scenarioImages:remove', id),
    setCover: (id: string) => ipcRenderer.invoke('scenarioImages:setCover', id),
  },

  dbLocation: {
    get: () => ipcRenderer.invoke('dbLocation:get'),
    browseExisting: () => ipcRenderer.invoke('dbLocation:browseExisting'),
    browseParentFolder: () => ipcRenderer.invoke('dbLocation:browseParentFolder'),
    set: (newPath: string) => ipcRenderer.invoke('dbLocation:set', newPath),
    resetToDefault: () => ipcRenderer.invoke('dbLocation:resetToDefault'),
    showInFolder: () => ipcRenderer.invoke('dbLocation:showInFolder'),
  },

  ollamaHost: {
    get: () => ipcRenderer.invoke('ollamaHost:get'),
    set: (host: string) => ipcRenderer.invoke('ollamaHost:set', host),
    resetToDefault: () => ipcRenderer.invoke('ollamaHost:resetToDefault'),
  },

  hardpoint: {
    open: () => ipcRenderer.invoke('hardpoint:open'),
    isReachable: () => ipcRenderer.invoke('hardpoint:isReachable'),
  },

  chatterboxHost: {
    get: () => ipcRenderer.invoke('chatterboxHost:get'),
    set: (host: string) => ipcRenderer.invoke('chatterboxHost:set', host),
    resetToDefault: () => ipcRenderer.invoke('chatterboxHost:resetToDefault'),
  },

  narratorVoice: {
    get: () => ipcRenderer.invoke('narratorVoice:get'),
    set: (voice: unknown) => ipcRenderer.invoke('narratorVoice:set', voice),
  },

  chatStyle: {
    getConcise: () => ipcRenderer.invoke('chatStyle:getConcise'),
    setConcise: (value: boolean) => ipcRenderer.invoke('chatStyle:setConcise', value),
    getSceneSuggestions: () => ipcRenderer.invoke('chatStyle:getSceneSuggestions'),
    setSceneSuggestions: (value: boolean) => ipcRenderer.invoke('chatStyle:setSceneSuggestions', value),
    getPov: () => ipcRenderer.invoke('chatStyle:getPov'),
    setPov: (value: 'first' | 'third' | null) => ipcRenderer.invoke('chatStyle:setPov', value),
  },

  tts: {
    status: () => ipcRenderer.invoke('tts:status'),
    speak: (request: unknown) => ipcRenderer.invoke('tts:speak', request),
    cancel: () => ipcRenderer.invoke('tts:cancel'),
    storeAudio: (request: unknown) => ipcRenderer.invoke('tts:storeAudio', request),
    attachAudio: (request: unknown) => ipcRenderer.invoke('tts:attachAudio', request),
        importClone: (displayName: string) => ipcRenderer.invoke('tts:importClone', displayName),
        deleteClone: (filename: string) => ipcRenderer.invoke('tts:deleteClone', filename),
        revealCloneFolder: () => ipcRenderer.invoke('tts:revealCloneFolder'),
  },

  embeddingModelPrompt: {
    getSuppressed: () => ipcRenderer.invoke('embeddingModelPrompt:getSuppressed'),
    setSuppressed: (suppressed: boolean) =>
      ipcRenderer.invoke('embeddingModelPrompt:setSuppressed', suppressed),
  },

  contextWindow: {
    get: () => ipcRenderer.invoke('contextWindow:get'),
    set: (value: number) => ipcRenderer.invoke('contextWindow:set', value),
  },
  memoryExtractionModel: {
    get: () => ipcRenderer.invoke('memoryExtractionModel:get'),
    set: (model: string | null) => ipcRenderer.invoke('memoryExtractionModel:set', model),
  },
  memoryEmbeddingModel: {
    get: () => ipcRenderer.invoke('memoryEmbeddingModel:get'),
    set: (model: string) => ipcRenderer.invoke('memoryEmbeddingModel:set', model),
    resetToDefault: () => ipcRenderer.invoke('memoryEmbeddingModel:resetToDefault'),
  },

  imageGen: {
    status: () => ipcRenderer.invoke('imageGen:status'),
    composePrompt: (request: unknown) => ipcRenderer.invoke('imageGen:composePrompt', request),
    generate: (request: unknown) => ipcRenderer.invoke('imageGen:generate', request),
    cancel: (requestId: string) => ipcRenderer.invoke('imageGen:cancel', requestId),
    save: (request: unknown) => ipcRenderer.invoke('imageGen:save', request),
  },

  chat: {
    previewSystemPrompt: (
      characterId: string,
      options?: { personaId?: string; scenarioId?: string; directions?: string; memories?: string[] }
    ) => ipcRenderer.invoke('chat:previewSystemPrompt', characterId, options),
    send: (request: unknown) => ipcRenderer.invoke('chat:send', request),
    regenerate: (request: unknown) => ipcRenderer.invoke('chat:regenerate', request),
    editPriorMessage: (request: unknown) => ipcRenderer.invoke('chat:editPriorMessage', request),
    replyToLast: (request: unknown) => ipcRenderer.invoke('chat:replyToLast', request),
    editUnansweredUser: (conversationId: string, messageId: string, content: string, directions?: string) =>
      ipcRenderer.invoke('chat:editUnansweredUser', conversationId, messageId, content, directions),
    continue: (request: unknown) => ipcRenderer.invoke('chat:continue', request),
    getVariants: (messageId: string) => ipcRenderer.invoke('chat:getVariants', messageId),
    getMessageDebug: (messageId: string) => ipcRenderer.invoke('chat:getMessageDebug', messageId),
    getDebugHistory: (conversationId: string) =>
      ipcRenderer.invoke('chat:getDebugHistory', conversationId),
    suggestReply: (request: unknown) => ipcRenderer.invoke('chat:suggestReply', request),
    selectVariant: (conversationId: string, messageId: string, variantId: string) =>
      ipcRenderer.invoke('chat:selectVariant', conversationId, messageId, variantId),
    toggleVariantStar: (variantId: string, starred: boolean) =>
      ipcRenderer.invoke('chat:toggleVariantStar', variantId, starred),
    editMessage: (conversationId: string, messageId: string, content: string) =>
      ipcRenderer.invoke('chat:editMessage', conversationId, messageId, content),
    deleteMessage: (conversationId: string, messageId: string) =>
      ipcRenderer.invoke('chat:deleteMessage', conversationId, messageId),
    cancel: (conversationId: string) => ipcRenderer.invoke('chat:cancel', conversationId),
    isGenerating: (conversationId: string) => ipcRenderer.invoke('chat:isGenerating', conversationId),

    // The only push channel in the bridge. Returns an unsubscribe closure so a React effect
    // can clean up -- without one, every remount leaks a listener and Electron warns at ten.
    // The raw IpcRendererEvent is never forwarded: it carries `sender`, which would hand the
    // renderer a way around context isolation.
    onStream: (callback: (payload: unknown) => void) => {
      const handler = (_event: unknown, payload: unknown) => callback(payload);
      ipcRenderer.on('chat:stream', handler);
      return () => ipcRenderer.removeListener('chat:stream', handler);
    },

    // Fires when a reply looks like the story has moved to a new setting: the proposed scene note.
    onSceneSuggestion: (callback: (payload: unknown) => void) => {
      const handler = (_event: unknown, payload: unknown) => callback(payload);
      ipcRenderer.on('chat:scene-suggestion', handler);
      return () => ipcRenderer.removeListener('chat:scene-suggestion', handler);
    },

    // Fires when post-turn extraction stored new memories. Same unsubscribe contract.
    onMemoriesUpdated: (callback: (payload: unknown) => void) => {
      const handler = (_event: unknown, payload: unknown) => callback(payload);
      ipcRenderer.on('chat:memories-updated', handler);
      return () => ipcRenderer.removeListener('chat:memories-updated', handler);
    },
  },

  // Automated runs (chat sidebar -> Automate). Progress is pushed, so onProgress returns an
  // unsubscribe closure like the chat stream does.
  // Speed tests (Model Tuning). Progress is pushed; onProgress returns an unsubscribe closure.
  benchmark: {
    start: (request: unknown) => ipcRenderer.invoke('benchmark:start', request),
    stop: () => ipcRenderer.invoke('benchmark:stop'),
    /** Move on from the model being tested; what it completed is kept. */
    skip: () => ipcRenderer.invoke('benchmark:skip'),
    /** Each model's speed-test results, newest first. */
    modelHistory: () => ipcRenderer.invoke('benchmark:modelHistory'),
    getActive: () => ipcRenderer.invoke('benchmark:getActive'),
    list: () => ipcRenderer.invoke('benchmark:list'),
    get: (id: string) => ipcRenderer.invoke('benchmark:get', id),
    delete: (id: string) => ipcRenderer.invoke('benchmark:delete', id),
    export: (id: string, format: string) => ipcRenderer.invoke('benchmark:export', id, format),
    onProgress: (callback: (payload: unknown) => void) => {
      const handler = (_event: unknown, payload: unknown) => callback(payload);
      ipcRenderer.on('benchmark:progress', handler);
      return () => ipcRenderer.removeListener('benchmark:progress', handler);
    },
  },

  automation: {
    start: (request: unknown) => ipcRenderer.invoke('automation:start', request),
    stop: () => ipcRenderer.invoke('automation:stop'),
    getActive: () => ipcRenderer.invoke('automation:getActive'),
    list: () => ipcRenderer.invoke('automation:list'),
    delete: (runId: string) => ipcRenderer.invoke('automation:delete', runId),
    export: (runId: string, format: string) => ipcRenderer.invoke('automation:export', runId, format),
    onProgress: (callback: (payload: unknown) => void) => {
      const handler = (_event: unknown, payload: unknown) => callback(payload);
      ipcRenderer.on('automation:progress', handler);
      return () => ipcRenderer.removeListener('automation:progress', handler);
    },
  },

  memories: {
    getAll: (conversationId: string) => ipcRenderer.invoke('memories:getAll', conversationId),
    count: (conversationId: string) => ipcRenderer.invoke('memories:count', conversationId),
    add: (conversationId: string, content: string) =>
      ipcRenderer.invoke('memories:add', conversationId, content),
    update: (id: string, content: string) => ipcRenderer.invoke('memories:update', id, content),
    setPinned: (id: string, pinned: boolean) => ipcRenderer.invoke('memories:setPinned', id, pinned),
    delete: (id: string) => ipcRenderer.invoke('memories:delete', id),
    deleteAll: (conversationId: string) =>
      ipcRenderer.invoke('memories:deleteAll', conversationId),
    prune: (conversationId: string) => ipcRenderer.invoke('memories:prune', conversationId),
  },

  lorebooks: {
    getWorldBooks: () => ipcRenderer.invoke('lorebooks:getWorldBooks'),
    getWorldBookStats: () => ipcRenderer.invoke('lorebooks:getWorldBookStats'),
    getById: (id: string) => ipcRenderer.invoke('lorebooks:getById', id),
    create: (input: unknown) => ipcRenderer.invoke('lorebooks:create', input),
    update: (id: string, input: unknown) => ipcRenderer.invoke('lorebooks:update', id, input),
    setHidden: (id: string, hidden: boolean) => ipcRenderer.invoke('lorebooks:setHidden', id, hidden),
    delete: (id: string) => ipcRenderer.invoke('lorebooks:delete', id),
    chooseImage: () => ipcRenderer.invoke('lorebooks:chooseImage'),
    importFromHtml: () => ipcRenderer.invoke('lorebooks:importFromHtml'),
    importFromJson: () => ipcRenderer.invoke('lorebooks:importFromJson'),
    clone: (id: string) => ipcRenderer.invoke('lorebooks:clone', id),
    getPersonalBook: (characterId: string) =>
      ipcRenderer.invoke('lorebooks:getPersonalBook', characterId),
    getPersonalBookForPersona: (personaId: string) =>
      ipcRenderer.invoke('lorebooks:getPersonalBookForPersona', personaId),
    getForCharacter: (characterId: string) =>
      ipcRenderer.invoke('lorebooks:getForCharacter', characterId),
    attach: (characterId: string, lorebookId: string) =>
      ipcRenderer.invoke('lorebooks:attach', characterId, lorebookId),
    detach: (characterId: string, lorebookId: string) =>
      ipcRenderer.invoke('lorebooks:detach', characterId, lorebookId),
    getForPersona: (personaId: string) => ipcRenderer.invoke('lorebooks:getForPersona', personaId),
    attachToPersona: (personaId: string, lorebookId: string) =>
      ipcRenderer.invoke('lorebooks:attachToPersona', personaId, lorebookId),
    detachFromPersona: (personaId: string, lorebookId: string) =>
      ipcRenderer.invoke('lorebooks:detachFromPersona', personaId, lorebookId),
  },

  loreEntries: {
    getByBook: (lorebookId: string) => ipcRenderer.invoke('loreEntries:getByBook', lorebookId),
    create: (input: unknown) => ipcRenderer.invoke('loreEntries:create', input),
    update: (id: string, input: unknown) => ipcRenderer.invoke('loreEntries:update', id, input),
    delete: (id: string) => ipcRenderer.invoke('loreEntries:delete', id),
    importFromJson: (lorebookId: string) => ipcRenderer.invoke('loreEntries:importFromJson', lorebookId),
    move: (entryId: string, targetLorebookId: string) =>
      ipcRenderer.invoke('loreEntries:move', entryId, targetLorebookId),
    moveMany: (entryIds: string[], targetLorebookId: string) =>
      ipcRenderer.invoke('loreEntries:moveMany', entryIds, targetLorebookId),
  },

  loreVersions: {
    getByEntry: (entryId: string) => ipcRenderer.invoke('loreVersions:getByEntry', entryId),
    create: (entryId: string, content: string) =>
      ipcRenderer.invoke('loreVersions:create', entryId, content),
    updateContent: (versionId: string, content: string) =>
      ipcRenderer.invoke('loreVersions:updateContent', versionId, content),
    delete: (versionId: string) => ipcRenderer.invoke('loreVersions:delete', versionId),
  },

  conversations: {
    getAll: () => ipcRenderer.invoke('conversations:getAll'),
    getById: (id: string) => ipcRenderer.invoke('conversations:getById', id),
    getMessages: (id: string) => ipcRenderer.invoke('conversations:getMessages', id),
    create: (input: unknown) => ipcRenderer.invoke('conversations:create', input),
    duplicate: (sourceId: string) => ipcRenderer.invoke('conversations:duplicate', sourceId),
    branch: (sourceId: string, upToMessageId?: string) =>
      ipcRenderer.invoke('conversations:branch', sourceId, upToMessageId),
    rename: (id: string, title: string) => ipcRenderer.invoke('conversations:rename', id, title),
    setPersona: (id: string, userPersonaId: string | null) =>
      ipcRenderer.invoke('conversations:setPersona', id, userPersonaId),
    setScenario: (id: string, scenarioId: string | null) =>
      ipcRenderer.invoke('conversations:setScenario', id, scenarioId),
    setKeepForever: (id: string, keepForever: boolean) =>
      ipcRenderer.invoke('conversations:setKeepForever', id, keepForever),
    setSceneNote: (id: string, note: string | null) => ipcRenderer.invoke('conversations:setSceneNote', id, note),
    setMood: (id: string, speakerId: string, mood: string | null) =>
      ipcRenderer.invoke('conversations:setMood', id, speakerId, mood),
    setLockedSpeaker: (id: string, characterId: string | null) =>
      ipcRenderer.invoke('conversations:setLockedSpeaker', id, characterId),
    addActiveSeconds: (id: string, seconds: number) =>
      ipcRenderer.invoke('conversations:addActiveSeconds', id, seconds),
    setImageMode: (id: string, input: unknown) => ipcRenderer.invoke('conversations:setImageMode', id, input),
    delete: (id: string) => ipcRenderer.invoke('conversations:delete', id),
    deleteDraft: (id: string) => ipcRenderer.invoke('conversations:deleteDraft', id),
    purgeDrafts: (exceptId?: string) => ipcRenderer.invoke('conversations:purgeDrafts', exceptId),
  },

  retention: {
    get: () => ipcRenderer.invoke('retention:get'),
    setRules: (rules: unknown) => ipcRenderer.invoke('retention:setRules', rules),
    runNow: (ruleId?: string) => ipcRenderer.invoke('retention:runNow', ruleId),
    preview: (rules: unknown) => ipcRenderer.invoke('retention:preview', rules),
    getProgress: () => ipcRenderer.invoke('retention:getProgress'),
    onProgress: (callback: (payload: unknown) => void) => {
      const handler = (_event: unknown, payload: unknown) => callback(payload);
      ipcRenderer.on('retention:progress', handler);
      return () => ipcRenderer.removeListener('retention:progress', handler);
    },
    setActiveConversation: (id: string | null) =>
      ipcRenderer.invoke('retention:setActiveConversation', id),
    onCleaned: (callback: (payload: unknown) => void) => {
      const handler = (_event: unknown, payload: unknown) => callback(payload);
      ipcRenderer.on('conversations:retention-cleaned', handler);
      return () => ipcRenderer.removeListener('conversations:retention-cleaned', handler);
    },
  },

  ollama: {
    listModels: () => ipcRenderer.invoke('ollama:listModels'),
    listModelsDetailed: () => ipcRenderer.invoke('ollama:listModelsDetailed'),
    getEmbeddingModelStatus: () => ipcRenderer.invoke('ollama:getEmbeddingModelStatus'),
  },

  modelTuning: {
    getGlobalDefaults: () => ipcRenderer.invoke('modelTuning:getGlobalDefaults'),
    getAll: () => ipcRenderer.invoke('modelTuning:getAll'),
    getEffective: (model: string) => ipcRenderer.invoke('modelTuning:getEffective', model),
    getRecommended: (model: string) => ipcRenderer.invoke('modelTuning:getRecommended', model),
    update: (model: string, partial: unknown) => ipcRenderer.invoke('modelTuning:update', model, partial),
    resetField: (model: string, field: string) => ipcRenderer.invoke('modelTuning:resetField', model, field),
    resetAll: (model: string) => ipcRenderer.invoke('modelTuning:resetAll', model),
    setEnabled: (model: string, enabled: boolean) => ipcRenderer.invoke('modelTuning:setEnabled', model, enabled),
    getAverageResponseTimes: () => ipcRenderer.invoke('modelTuning:getAverageResponseTimes'),
  },

  personas: {
    getAll: () => ipcRenderer.invoke('personas:getAll'),
    create: (input: unknown) => ipcRenderer.invoke('personas:create', input),
    update: (id: string, input: unknown) => ipcRenderer.invoke('personas:update', id, input),
    setHidden: (id: string, hidden: boolean) => ipcRenderer.invoke('personas:setHidden', id, hidden),
    delete: (id: string) => ipcRenderer.invoke('personas:delete', id),
    clone: (id: string) => ipcRenderer.invoke('personas:clone', id),
    getTokenEstimate: (id: string) => ipcRenderer.invoke('personas:getTokenEstimate', id),
    getAllTokenEstimates: () => ipcRenderer.invoke('personas:getAllTokenEstimates'),
  },

  personaFieldVersions: {
    getByPersona: (personaId: string) => ipcRenderer.invoke('personaFieldVersions:getByPersona', personaId),
    getById: (id: string) => ipcRenderer.invoke('personaFieldVersions:getById', id),
    duplicate: (versionId: string) => ipcRenderer.invoke('personaFieldVersions:duplicate', versionId),
    updateContent: (id: string, content: string) =>
      ipcRenderer.invoke('personaFieldVersions:updateContent', id, content),
    delete: (id: string) => ipcRenderer.invoke('personaFieldVersions:delete', id),
  },

  assistant: {
    getSettings: () => ipcRenderer.invoke('assistant:getSettings'),
    setSettings: (partial: unknown) => ipcRenderer.invoke('assistant:setSettings', partial),
    listConversations: () => ipcRenderer.invoke('assistant:listConversations'),
    createConversation: () => ipcRenderer.invoke('assistant:createConversation'),
    getConversation: (id: string) => ipcRenderer.invoke('assistant:getConversation', id),
    renameConversation: (id: string, title: string) => ipcRenderer.invoke('assistant:renameConversation', id, title),
    setModel: (id: string, model: string) => ipcRenderer.invoke('assistant:setModel', id, model),
    setNotes: (id: string, notes: string) => ipcRenderer.invoke('assistant:setNotes', id, notes),
    deleteConversation: (id: string) => ipcRenderer.invoke('assistant:deleteConversation', id),
    send: (request: unknown) => ipcRenderer.invoke('assistant:send', request),
    cancel: (id: string) => ipcRenderer.invoke('assistant:cancel', id),
    rollback: (id: string) => ipcRenderer.invoke('assistant:rollback', id),
    applyProposal: (id: string) => ipcRenderer.invoke('assistant:applyProposal', id),
    rejectProposal: (id: string) => ipcRenderer.invoke('assistant:rejectProposal', id),
    // Returns an unsubscribe closure -- call it on effect teardown or every remount leaks a listener.
    onStream: (callback: (payload: unknown) => void) => {
      const handler = (_event: unknown, payload: unknown) => callback(payload);
      ipcRenderer.on('assistant:stream', handler);
      return () => ipcRenderer.removeListener('assistant:stream', handler);
    },
  },

  app: {
    getVersion: () => ipcRenderer.invoke('app:getVersion'),
  },

  hardware: {
    getSnapshot: () => ipcRenderer.invoke('hardware:getSnapshot'),
  },

  updates: {
    check: () => ipcRenderer.invoke('updates:check'),
  },

  encryption: {
    getStatus: () => ipcRenderer.invoke('encryption:getStatus') as Promise<{ enabled: boolean }>,
    enable: (password: string) =>
      ipcRenderer.invoke('encryption:enable', password) as Promise<EncryptionResult>,
    changePassword: (currentPassword: string, newPassword: string) =>
      ipcRenderer.invoke('encryption:changePassword', currentPassword, newPassword) as Promise<EncryptionResult>,
    disable: (currentPassword: string) =>
      ipcRenderer.invoke('encryption:disable', currentPassword) as Promise<EncryptionResult>,
  },

  security: {
    unlock: (pin: string) => ipcRenderer.invoke('security:unlock', pin) as Promise<boolean>,
    lock: () => ipcRenderer.invoke('security:lock'),
    setPin: (currentPin: string, newPin: string) =>
      ipcRenderer.invoke('security:setPin', currentPin, newPin) as Promise<{ ok: boolean; error?: string }>,
  },

  promptSettings: {
    get: () => ipcRenderer.invoke('promptSettings:get'),
    updateStopPhrases: (partial: unknown) => ipcRenderer.invoke('promptSettings:updateStopPhrases', partial),
    resetField: (field: string) => ipcRenderer.invoke('promptSettings:resetField', field),
    resetAll: () => ipcRenderer.invoke('promptSettings:resetAll'),
  },

  promptFieldVersions: {
    getByField: (fieldKey: string) => ipcRenderer.invoke('promptFieldVersions:getByField', fieldKey),
    getById: (id: string) => ipcRenderer.invoke('promptFieldVersions:getById', id),
    duplicate: (versionId: string) => ipcRenderer.invoke('promptFieldVersions:duplicate', versionId),
    updateContent: (id: string, content: string) => ipcRenderer.invoke('promptFieldVersions:updateContent', id, content),
    delete: (id: string) => ipcRenderer.invoke('promptFieldVersions:delete', id),
    resetToDefault: (fieldKey: string) => ipcRenderer.invoke('promptFieldVersions:resetToDefault', fieldKey),
  },
});
