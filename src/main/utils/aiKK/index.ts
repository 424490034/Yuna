import { AIKKChatQueueService } from './services/AIKKChatQueueService';
import { AIKKConfigFacade } from './services/AIKKConfigFacade';
import { AIKKDeployFacade } from './services/AIKKDeployFacade';
import { AIKKDesktopWindowService } from './services/AIKKDesktopWindowService';
import { AIKKDiagnosticService } from './services/AIKKDiagnosticService';
import { AIKKEventBroadcastService } from './services/AIKKEventBroadcastService';
import { AIKKModelFacade } from './services/AIKKModelFacade';
import { AIKKOpenClawChatService } from './services/AIKKOpenClawChatService';
import { AIKKNotificationBridgeService } from './services/AIKKNotificationBridgeService';
import { AIKKRecordingSessionService } from './services/AIKKRecordingSessionService';
import { AIKKScreenshotFacade } from './services/AIKKScreenshotFacade';
import { AIKKVoiceFacade } from './services/AIKKVoiceFacade';
import { AIKKRuntimeStore } from './stores/aikkRuntimeStore';

/** 获取配置 facade */
export const getAIKKConfigFacade = () => AIKKConfigFacade.getInstance();

/** 获取部署 facade */
export const getAIKKDeployFacade = () => AIKKDeployFacade.getInstance();

/** 获取 OpenClaw 聊天服务 */
export const getAIKKOpenClawChatService = () => AIKKOpenClawChatService.getInstance();

/** 获取聊天队列服务 */
export const getAIKKChatQueueService = () => AIKKChatQueueService.getInstance();

/** 获取事件广播服务 */
export const getAIKKEventBroadcastService = () => AIKKEventBroadcastService.getInstance();

/** 获取桌面窗口服务 */
export const getAIKKDesktopWindowService = () => AIKKDesktopWindowService.getInstance();

/** 获取录音会话服务 */
export const getAIKKRecordingSessionService = () => AIKKRecordingSessionService.getInstance();

/** 获取通知桥服务 */
export const getAIKKNotificationBridgeService = () => AIKKNotificationBridgeService.getInstance();

/** 获取诊断服务 */
export const getAIKKDiagnosticService = () => AIKKDiagnosticService.getInstance();

/** 获取模型 facade */
export const getAIKKModelFacade = () => AIKKModelFacade.getInstance();

/** 获取语音 facade */
export const getAIKKVoiceFacade = () => AIKKVoiceFacade.getInstance();

/** 获取截图 facade */
export const getAIKKScreenshotFacade = () => AIKKScreenshotFacade.getInstance();

/** 获取运行态事件 Store */
export const getAIKKRuntimeEventStore = () => AIKKRuntimeStore.getInstance();

export type * from './types';
export * from './stores';
export * from './utils';
export { AIKKChatQueueService } from './services/AIKKChatQueueService';
export { AIKKConfigFacade } from './services/AIKKConfigFacade';
export { AIKKDeployFacade } from './services/AIKKDeployFacade';
export { AIKKDesktopWindowService } from './services/AIKKDesktopWindowService';
export { AIKKDiagnosticService } from './services/AIKKDiagnosticService';
export { AIKKEventBroadcastService } from './services/AIKKEventBroadcastService';
export { AIKKModelFacade } from './services/AIKKModelFacade';
export { AIKKOpenClawChatService } from './services/AIKKOpenClawChatService';
export { AIKKNotificationBridgeService } from './services/AIKKNotificationBridgeService';
export { AIKKRecordingSessionService } from './services/AIKKRecordingSessionService';
export { AIKKScreenshotFacade } from './services/AIKKScreenshotFacade';
export { AIKKVoiceFacade } from './services/AIKKVoiceFacade';
