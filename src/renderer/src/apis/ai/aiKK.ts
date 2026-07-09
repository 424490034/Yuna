import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';

// info 精灵球配置类型
import type {
  AIKKConfig,
  AIKKSetupWizardStep,
  WriteResult,
  PersonalityPreset,
  PersonalityTemplate,
} from '../../../../main/utils/nodeServer/types/ai/aikkTypes';

// info 部署状态枚举（从纯类型文件导入，避免追踪到 fs/promises）
import { DeployStatus } from '../../../../main/utils/nodeServer/types/ai/aikkTypes';

// info 精灵球配置设置请求类型
import type { AIKKConfigSetRequest } from '../../../../main/utils/nodeServer/server/ai/aiKK/configSet';

// info 性格选项类型
import type { PersonalityOption } from '../../../../main/utils/nodeServer/server/ai/aiKK/personalityOptions';

// info 文件生成请求类型
import type { FilesGenerateRequest } from '../../../../main/utils/nodeServer/server/ai/aiKK/filesGenerate';

// info 已存在文件请求类型
import type { FilesExistingRequest } from '../../../../main/utils/nodeServer/server/ai/aiKK/filesExisting';

// info 部署结果类型
import type { DeployResult } from '../../../../main/utils/nodeServer/types/ai/aikkTypes';

// info 精灵球状态类型
import type { PetStatus } from '../../../../main/utils/nodeServer/server/ai/aiKK/services/chatService';

// info 精灵球模型和截图类型
import type { ModelSwitchResult, ModelInfo, ScreenshotResult } from '../../../../main/utils/nodeServer/types/ai/aikkTypes';

// info 精灵球 M1 领域服务类型
import type {
  AIKKApiResponse,
  AIKKDiagnosticSnapshot,
  AIKKCommunicationTestRequest,
  AIKKCommunicationTestResult,
  AIKKCommunicationTestResponse,
  AIKKDesktopBoundsSetRequest,
  AIKKDesktopStatus,
  AIKKDesktopStatusResponse,
  AIKKNotifyReceiveRequest,
  AIKKNotifyReceiveResult,
  AIKKNotifyStatusResponse,
  AIKKRecentEventsRequest,
  AIKKRuntimeEvent,
  AIKKRuntimeEventLevel,
  AIKKRuntimeEventType,
  AIKKRecordingSessionAcquireRequest,
  AIKKRecordingSessionReleaseRequest,
  AIKKRecordingSessionRenewRequest,
  AIKKRecordingSessionSnapshot,
} from '../../../../main/utils/aiKK';

// info 精灵球语音类型
import type {
  AIKKVoiceConfig,
  VoiceSpeakRequest,
  VoiceSpeakResponse,
  VoiceToggleRequest,
  VoiceEngineSetRequest,
  TTSCheckResult,
  VoiceCachePhrase,
  VoiceCacheGenerateRequest,
  VoiceCacheGenerateResponse,
  VoiceCacheListResponse,
  VoiceCacheClearResponse,
} from '../../../../main/utils/nodeServer/types/ai/aikkVoiceTypes';

// info 部署状态响应（后端 getDeployStatus 返回的完整结构）
export interface DeployStatusResponse {
  /** 部署状态枚举 */
  status: DeployStatus;
  /** 工作目录路径 */
  workspaceDir: string;
  /** 标记文件是否存在 */
  hasMarker: boolean;
  /** AGENTS.md 是否存在 */
  hasAgentsMd: boolean;
  /** SOUL.md 是否存在 */
  hasSoulMd: boolean;
  /** USER.md 是否存在 */
  hasUserMd: boolean;
  /** memory 目录是否存在 */
  hasMemoryDir: boolean;
}

// info 精灵球配置获取
export const useAIKKConfigGet = (manual = true) =>
  useRequest<AIKKConfig>(
    { url: NodeIPCServerUrl.AIKKConfigGet, method: 'post' },
    { manual },
  );

// info 精灵球配置保存
export const useAIKKConfigSet = () =>
  useRequest<AIKKConfig, AIKKConfigSetRequest>(
    { url: NodeIPCServerUrl.AIKKConfigSet, method: 'post' },
    { manual: true },
  );

// info 精灵球配置重置
export const useAIKKConfigReset = () =>
  useRequest<AIKKConfig>(
    { url: NodeIPCServerUrl.AIKKConfigReset, method: 'post' },
    { manual: true },
  );

// info 获取性格预设选项
export const useAIKKPersonalityOptions = () =>
  useRequest<PersonalityOption[]>(
    { url: NodeIPCServerUrl.AIKKPersonalityOptions, method: 'post' },
    { manual: true },
  );

// info 获取性格模板详情
export const useAIKKPersonalityTemplate = () =>
  useRequest<PersonalityTemplate, { preset: PersonalityPreset }>(
    { url: NodeIPCServerUrl.AIKKPersonalityTemplate, method: 'post' },
    { manual: true },
  );

// info 生成精灵球人设文件
export const useAIKKFilesGenerate = () =>
  useRequest<WriteResult, FilesGenerateRequest>(
    { url: NodeIPCServerUrl.AIKKFilesGenerate, method: 'post' },
    { manual: true },
  );

// info 获取已存在的精灵球文件
export const useAIKKFilesExisting = () =>
  useRequest<string[], FilesExistingRequest>(
    { url: NodeIPCServerUrl.AIKKFilesExisting, method: 'post' },
    { manual: true },
  );

// info 检查精灵球部署状态
export const useAIKKDeployCheck = () =>
  useRequest<DeployStatusResponse>(
    { url: NodeIPCServerUrl.AIKKDeployCheck, method: 'post' },
    { manual: true },
  );

// info 执行精灵球部署
export const useAIKKDeployExecute = () =>
  useRequest<DeployResult, { force?: boolean }>(
    { url: NodeIPCServerUrl.AIKKDeployExecute, method: 'post' },
    { manual: true },
  );

// info 精灵球发送聊天消息
export const useAIKKChatSend = () =>
  useRequest<
    { success: boolean; result?: unknown; error?: string },
    { message: string; requestId?: string }
  >({ url: NodeIPCServerUrl.AIKKChatSend, method: 'post' }, { manual: true });

// info 获取精灵球聊天历史
export const useAIKKChatHistory = () =>
  useRequest<
    { success: boolean; history?: unknown; error?: string },
    { agentId?: string }
  >(
    { url: NodeIPCServerUrl.AIKKChatHistory, method: 'post' },
    { manual: true },
  );

// info 重置精灵球会话
export const useAIKKChatReset = () =>
  useRequest<{ success: boolean; error?: string }, { agentId?: string }>(
    { url: NodeIPCServerUrl.AIKKChatReset, method: 'post' },
    { manual: true },
  );

// info 获取精灵球状态
export const useAIKKPetStatus = (manual = true) =>
  useRequest<PetStatus>(
    { url: NodeIPCServerUrl.AIKKPetStatus, method: 'post' },
    { manual },
  );

// info 测试精灵球与 OpenClaw 通信
export const useAIKKCommunicationTest = () =>
  useRequest<AIKKCommunicationTestResponse, AIKKCommunicationTestRequest>(
    { url: NodeIPCServerUrl.AIKKCommunicationTest, method: 'post' },
    { manual: true },
  );

// info 获取精灵球诊断状态
export const useAIKKDiagnosticStatus = (manual = true) =>
  useRequest<AIKKApiResponse<AIKKDiagnosticSnapshot>>(
    { url: NodeIPCServerUrl.AIKKDiagnosticStatus, method: 'post' },
    { manual },
  );

// info 获取精灵球最近事件
export const useAIKKEventsRecent = (manual = true) =>
  useRequest<AIKKApiResponse<AIKKRuntimeEvent[]>, AIKKRecentEventsRequest>(
    { url: NodeIPCServerUrl.AIKKEventsRecent, method: 'post' },
    { manual },
  );

// info 获取精灵球通知桥状态
export const useAIKKNotifyStatus = (manual = true) =>
  useRequest<AIKKApiResponse<AIKKNotifyStatusResponse>>(
    { url: NodeIPCServerUrl.AIKKNotifyStatus, method: 'post' },
    { manual },
  );

// info 接收精灵球通知
export const useAIKKNotifyReceive = () =>
  useRequest<AIKKApiResponse<AIKKNotifyReceiveResult>, AIKKNotifyReceiveRequest>(
    { url: NodeIPCServerUrl.AIKKNotifyReceive, method: 'post' },
    { manual: true },
  );

// info 申请精灵球录音会话
export const useAIKKRecordingSessionAcquire = () =>
  useRequest<
    AIKKApiResponse<AIKKRecordingSessionSnapshot>,
    AIKKRecordingSessionAcquireRequest
  >(
    { url: NodeIPCServerUrl.AIKKRecordingSessionAcquire, method: 'post' },
    { manual: true },
  );

// info 释放精灵球录音会话
export const useAIKKRecordingSessionRelease = () =>
  useRequest<
    AIKKApiResponse<AIKKRecordingSessionSnapshot>,
    AIKKRecordingSessionReleaseRequest
  >(
    { url: NodeIPCServerUrl.AIKKRecordingSessionRelease, method: 'post' },
    { manual: true },
  );

// info 获取精灵球桌面窗口状态
export const useAIKKDesktopStatus = (manual = true) =>
  useRequest<AIKKDesktopStatusResponse>(
    { url: NodeIPCServerUrl.AIKKDesktopStatus, method: 'post' },
    { manual },
  );

// info 打开精灵球桌面窗口
export const useAIKKDesktopOpen = () =>
  useRequest<AIKKDesktopStatusResponse>(
    { url: NodeIPCServerUrl.AIKKDesktopOpen, method: 'post' },
    { manual: true },
  );

// info 显示精灵球桌面窗口
export const useAIKKDesktopShow = () =>
  useRequest<AIKKDesktopStatusResponse>(
    { url: NodeIPCServerUrl.AIKKDesktopShow, method: 'post' },
    { manual: true },
  );

// info 隐藏精灵球桌面窗口
export const useAIKKDesktopHide = () =>
  useRequest<AIKKDesktopStatusResponse>(
    { url: NodeIPCServerUrl.AIKKDesktopHide, method: 'post' },
    { manual: true },
  );

// info 关闭精灵球桌面窗口
export const useAIKKDesktopClose = () =>
  useRequest<AIKKDesktopStatusResponse>(
    { url: NodeIPCServerUrl.AIKKDesktopClose, method: 'post' },
    { manual: true },
  );

// info 设置精灵球桌面窗口边界
export const useAIKKDesktopBoundsSet = () =>
  useRequest<AIKKDesktopStatusResponse, AIKKDesktopBoundsSetRequest>(
    { url: NodeIPCServerUrl.AIKKDesktopBoundsSet, method: 'post' },
    { manual: true },
  );

// info 获取精灵球录音会话状态
export const useAIKKRecordingSessionStatus = (manual = true) =>
  useRequest<AIKKApiResponse<AIKKRecordingSessionSnapshot>>(
    { url: NodeIPCServerUrl.AIKKRecordingSessionStatus, method: 'post' },
    { manual },
  );

// info 续期精灵球录音会话
export const useAIKKRecordingSessionRenew = () =>
  useRequest<
    AIKKApiResponse<AIKKRecordingSessionSnapshot>,
    AIKKRecordingSessionRenewRequest
  >(
    { url: NodeIPCServerUrl.AIKKRecordingSessionRenew, method: 'post' },
    { manual: true },
  );

// info 精灵球语音播报
export const useAIKKVoiceSpeak = () =>
  useRequest<VoiceSpeakResponse, VoiceSpeakRequest>(
    { url: NodeIPCServerUrl.AIKKVoiceSpeak, method: 'post' },
    { manual: true },
  );

// info 切换精灵球语音开关
export const useAIKKVoiceToggle = () =>
  useRequest<AIKKVoiceConfig, VoiceToggleRequest>(
    { url: NodeIPCServerUrl.AIKKVoiceToggle, method: 'post' },
    { manual: true },
  );

// info 切换精灵球 TTS 引擎
export const useAIKKVoiceEngineSet = () =>
  useRequest<AIKKVoiceConfig, VoiceEngineSetRequest>(
    { url: NodeIPCServerUrl.AIKKVoiceEngineSet, method: 'post' },
    { manual: true },
  );

// info 检查精灵球 TTS 依赖
export const useAIKKVoiceCheck = () =>
  useRequest<TTSCheckResult>(
    { url: NodeIPCServerUrl.AIKKVoiceCheck, method: 'post' },
    { manual: true },
  );

// info 获取精灵球语音配置
export const useAIKKVoiceConfigGet = (manual = true) =>
  useRequest<AIKKVoiceConfig>(
    { url: NodeIPCServerUrl.AIKKVoiceConfigGet, method: 'post' },
    { manual },
  );

// info 设置精灵球语音配置
export const useAIKKVoiceConfigSet = () =>
  useRequest<AIKKVoiceConfig, Partial<AIKKVoiceConfig>>(
    { url: NodeIPCServerUrl.AIKKVoiceConfigSet, method: 'post' },
    { manual: true },
  );

// info 预生成精灵球语音缓存
export const useAIKKVoiceCacheGenerate = () =>
  useRequest<VoiceCacheGenerateResponse, VoiceCacheGenerateRequest>(
    { url: NodeIPCServerUrl.AIKKVoiceCacheGenerate, method: 'post' },
    { manual: true },
  );

// info 获取精灵球语音缓存列表
export const useAIKKVoiceCacheList = (manual = true) =>
  useRequest<VoiceCacheListResponse>(
    { url: NodeIPCServerUrl.AIKKVoiceCacheList, method: 'post' },
    { manual },
  );

// info 清理精灵球语音缓存
export const useAIKKVoiceCacheClear = () =>
  useRequest<VoiceCacheClearResponse>(
    { url: NodeIPCServerUrl.AIKKVoiceCacheClear, method: 'post' },
    { manual: true },
  );

// info 获取精灵球预设短语列表
export const useAIKKVoiceCachePhrases = (manual = true) =>
  useRequest<VoiceCachePhrase[]>(
    { url: NodeIPCServerUrl.AIKKVoiceCachePhrases, method: 'post' },
    { manual },
  );

// info 重导出后端类型供业务层使用
export type {
  AIKKConfig,
  AIKKSetupWizardStep,
  AIKKConfigSetRequest,
  PersonalityOption,
  PersonalityPreset,
  PersonalityTemplate,
  FilesGenerateRequest,
  FilesExistingRequest,
  WriteResult,
  DeployResult,
  PetStatus,
  AIKKVoiceConfig,
  VoiceSpeakRequest,
  VoiceSpeakResponse,
  VoiceToggleRequest,
  VoiceEngineSetRequest,
  TTSCheckResult,
  VoiceCachePhrase,
  VoiceCacheGenerateResponse,
  VoiceCacheListResponse,
  VoiceCacheClearResponse,
  AIKKApiResponse,
  AIKKDiagnosticSnapshot,
  AIKKCommunicationTestRequest,
  AIKKCommunicationTestResult,
  AIKKCommunicationTestResponse,
  AIKKDesktopBoundsSetRequest,
  AIKKDesktopStatus,
  AIKKDesktopStatusResponse,
  AIKKNotifyReceiveRequest,
  AIKKNotifyReceiveResult,
  AIKKNotifyStatusResponse,
  AIKKRecentEventsRequest,
  AIKKRuntimeEvent,
  AIKKRuntimeEventLevel,
  AIKKRuntimeEventType,
  AIKKRecordingSessionAcquireRequest,
  AIKKRecordingSessionReleaseRequest,
  AIKKRecordingSessionRenewRequest,
  AIKKRecordingSessionSnapshot,
};

// info 重导出部署状态枚举（从纯类型文件导出，避免追踪到 fs/promises）
export { DeployStatus } from '../../../../main/utils/nodeServer/types/ai/aikkTypes';

// info 获取精灵球当前模型
export const useAIKKModelCurrent = (manual = true) =>
  useRequest<ModelSwitchResult>(
    { url: NodeIPCServerUrl.AIKKModelCurrent, method: 'post' },
    { manual },
  );

// info 切换精灵球模型
export const useAIKKModelSwitch = () =>
  useRequest<ModelSwitchResult, { modelId: string }>(
    { url: NodeIPCServerUrl.AIKKModelSwitch, method: 'post' },
    { manual: true },
  );

// info 切换到精灵球下一个模型
export const useAIKKModelNext = () =>
  useRequest<ModelSwitchResult>(
    { url: NodeIPCServerUrl.AIKKModelNext, method: 'post' },
    { manual: true },
  );

// info 获取精灵球模型列表
export const useAIKKModelList = (manual = true) =>
  useRequest<{ success: boolean; models: ModelInfo[]; error: string | null }>(
    { url: NodeIPCServerUrl.AIKKModelList, method: 'post' },
    { manual },
  );

// info 精灵球截图
export const useAIKKScreenshot = () =>
  useRequest<ScreenshotResult, { reason?: string }>(
    { url: NodeIPCServerUrl.AIKKScreenshot, method: 'post' },
    { manual: true },
  );

// info 重导出模型和截图类型供业务层使用
export type { ModelSwitchResult, ModelInfo, ScreenshotResult } from '../../../../main/utils/nodeServer/types/ai/aikkTypes';
