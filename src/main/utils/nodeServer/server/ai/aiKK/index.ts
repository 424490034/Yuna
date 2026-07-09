/** 导出 API 函数 */
export { default as configGet } from './configGet';
export { default as configSet } from './configSet';
export { default as configReset } from './configReset';
export { default as personalityOptions } from './personalityOptions';
export { default as personalityTemplate } from './personalityTemplate';
export { default as filesExisting } from './filesExisting';
export { default as filesGenerate } from './filesGenerate';
export { default as deployCheck } from './deployCheck';
export { default as deployExecute } from './deployExecute';

/** 导出聊天 API 函数 */
export { default as chatSend } from './chatSend';
export { default as chatHistory } from './chatHistory';
export { default as chatReset } from './chatReset';
export { default as petStatus } from './petStatus';
export { default as communicationTest } from './communicationTest';
export { default as diagnosticStatus } from './diagnosticStatus';
export { default as eventsRecent } from './eventsRecent';
export { default as notifyStatus } from './notifyStatus';
export { default as notifyReceive } from './notifyReceive';
export { default as recordingSessionAcquire } from './recordingSessionAcquire';
export { default as recordingSessionRelease } from './recordingSessionRelease';
export { default as recordingSessionStatus } from './recordingSessionStatus';
export { default as recordingSessionRenew } from './recordingSessionRenew';
export { default as desktopStatus } from './desktopStatus';
export { default as desktopOpen } from './desktopOpen';
export { default as desktopShow } from './desktopShow';
export { default as desktopHide } from './desktopHide';
export { default as desktopClose } from './desktopClose';
export { default as desktopBoundsSet } from './desktopBoundsSet';

/** 导出语音 API 函数 */
export { default as voiceSpeak } from './voiceSpeak';
export { default as voiceToggle } from './voiceToggle';
export { default as voiceEngineSet } from './voiceEngineSet';
export { default as voiceCheck } from './voiceCheck';
export { default as voiceConfigGet } from './voiceConfigGet';
export { default as voiceConfigSet } from './voiceConfigSet';

/** 导出语音缓存 API 函数 */
export { default as voiceCacheGenerate } from './voiceCacheGenerate';
export { default as voiceCacheList } from './voiceCacheList';
export { default as voiceCacheClear } from './voiceCacheClear';
export { default as voiceCachePhrases } from './voiceCachePhrases';

/** 导出模型切换 API 函数 */
export { default as modelCurrent } from './modelCurrent';
export { default as modelSwitch } from './modelSwitch';
export { default as modelNext } from './modelNext';
export { default as modelList } from './modelList';
/** 导出截图 API 函数 */
export { default as screenshot } from './screenshot';

/** 导出服务 */
export { ConfigService } from './services/configService';
export { FileGenerator } from './services/fileGenerator';
export { DeployService } from './services/deployService';
/** 导出通信服务 */
export { ChatService } from './services/chatService';
/** 导出语音配置存储服务 */
export { VoiceConfigStore } from './services/voiceConfigStore';
/** 导出语音缓存服务 */
export { default as VoiceCacheService } from './services/voiceCacheService';
/** 导出 TTS 引擎工厂 */
export { default as TTSEngineFactory } from './services/ttsEngineFactory';
/** 导出情绪检测器 */
export { EmotionDetector } from './services/emotionDetector';
/** 导出模型切换服务 */
export { ModelSwitchService } from './services/modelService';
/** 导出截图服务 */
export { ScreenshotService } from './services/screenshotService';

/** 导出常量 */
export {
  PERSONALITY_TEMPLATES,
  getPersonalityTemplate,
  getPersonalityOptions,
} from './constants/personalityTemplates';

/** 导出类型 */
export type { PersonalityOption } from './personalityOptions';
export type { FilesExistingRequest } from './filesExisting';
export type { DeployResult } from '../../../types/ai/aikkTypes';
export { DeployStatus } from '../../../types/ai/aikkTypes';
/** 导出宠物状态类型 */
export type { PetStatus } from './services/chatService';
/** 导出语音相关类型 */
export type { VoiceConfigSetRequest } from './voiceConfigSet';
export type {
  TTSEngineType,
  AIKKVoiceConfig,
  MiniMaxVoiceConfig,
  EdgeVoiceConfig,
  VoiceSpeakRequest,
  VoiceSpeakResponse,
  VoiceToggleRequest,
  VoiceEngineSetRequest,
  TTSCheckResult,
  PythonCheckResult,
  EdgeTTSCheckResult,
  MiniMaxCheckResult,
  VoiceCacheCategory,
  VoiceCachePhrase,
  VoiceCacheEntry,
  VoiceCacheGenerateRequest,
  VoiceCacheGenerateResponse,
  VoiceCacheListResponse,
  VoiceCacheClearResponse,
} from '../../../types/ai/aikkVoiceTypes';
/** 导出语音默认配置常量 */
export {
  DEFAULT_AIKK_VOICE_CONFIG,
  KK_VOICE_PHRASES,
} from '../../../types/ai/aikkVoiceTypes';
/** 导出模型相关类型 */
export type { ModelInfo, ModelSwitchResult, ScreenshotResult } from '../../../types/ai/aikkTypes';
