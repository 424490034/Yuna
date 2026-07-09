import type { DeployStatus } from '../../nodeServer/types/ai/aikkTypes';
import type { ModelInfo } from '../../nodeServer/types/ai/aikkTypes';
import type { AIKKGuardianDiagnostic } from './guardian';
import type { AIKKRecordingSessionSnapshot } from './recording';
import type { AIKKServiceDiagnostic } from './service';

export type AIKKGatewayHealthState =
  | 'healthy'
  | 'degraded'
  | 'unresponsive'
  | 'unknown';

export interface AIKKGatewayDiagnostic {
  /** Gateway 是否已连接 */
  connected: boolean;
  /** Gateway 生命周期状态 */
  state: string;
  /** Gateway 端口 */
  port: number | null;
  /** Gateway 进程 ID */
  pid: number | null;
  /** Gateway 健康状态 */
  healthState: AIKKGatewayHealthState;
  /** Gateway 错误 */
  error: string | null;
}

export interface AIKKAgentDiagnostic {
  /** 用户配置的 Agent ID */
  configuredAgentId: string | null;
  /** 实际使用的 Agent ID */
  effectiveAgentId: string | null;
  /** Agent 名称 */
  agentName: string | null;
  /** Agent 是否可用 */
  agentAvailable: boolean;
  /** Agent 主会话 key */
  sessionKey: string | null;
  /** Agent 主会话 key 是否可用 */
  sessionKeyAvailable: boolean;
  /** 是否使用默认 Agent */
  isDefaultAgent: boolean;
  /** Agent 工作目录 */
  workspace: string | null;
  /** Agent 目录 */
  agentDir: string | null;
  /** Agent 错误 */
  error: string | null;
}

export interface AIKKQueueDiagnostic {
  /** 队列是否运行中 */
  running: boolean;
  /** 待处理数量 */
  pendingCount: number;
  /** 当前请求 ID */
  activeRequestId: string | null;
  /** 最近成功时间 */
  lastSuccessAt: number | null;
  /** 最近错误时间 */
  lastErrorAt: number | null;
  /** 最近错误 */
  lastError: string | null;
}

export interface AIKKDesktopDiagnostic {
  /** 桌面窗口是否已创建 */
  isCreated: boolean;
  /** 桌面窗口是否可见 */
  isVisible: boolean;
  /** 桌面窗口是否已销毁 */
  isDestroyed: boolean;
  /** 桌面窗口错误 */
  error: string | null;
}

export interface AIKKNotifyDiagnostic {
  /** 最近消息类型 */
  lastMessageType: string | null;
  /** 最近消息时间 */
  lastMessageTime: number | null;
  /** 通知桥错误 */
  error: string | null;
}

export interface AIKKDeployDiagnostic {
  /** 部署状态 */
  status: DeployStatus | null;
  /** 工作目录 */
  workspaceDir: string | null;
  /** AGENTS.md 是否存在 */
  hasAgentsMd: boolean;
  /** SOUL.md 是否存在 */
  hasSoulMd: boolean;
  /** USER.md 是否存在 */
  hasUserMd: boolean;
  /** HEARTBEAT.md 是否存在 */
  hasHeartbeatMd: boolean;
  /** desktop-bridge.js 是否存在 */
  hasDesktopBridge: boolean;
  /** 部署错误 */
  error: string | null;
}

export interface AIKKModelDiagnostic {
  /** 当前模型 */
  current: ModelInfo | null;
  /** 模型错误 */
  error: string | null;
}

export interface AIKKVoiceDiagnostic {
  /** 语音是否启用 */
  enabled: boolean;
  /** 当前语音引擎 */
  engine: string | null;
  /** 语音错误 */
  error: string | null;
}

export interface AIKKScreenshotDiagnostic {
  /** 截图能力是否可用 */
  available: boolean;
  /** 截图错误 */
  error: string | null;
}

export interface AIKKDiagnosticSnapshot {
  /** Gateway 诊断 */
  gateway: AIKKGatewayDiagnostic;
  /** Guardian 诊断 */
  guardian: AIKKGuardianDiagnostic;
  /** Service 诊断 */
  service: AIKKServiceDiagnostic;
  /** Agent 诊断 */
  agent: AIKKAgentDiagnostic;
  /** 队列诊断 */
  queue: AIKKQueueDiagnostic;
  /** 桌面窗口诊断 */
  desktop: AIKKDesktopDiagnostic;
  /** 通知桥诊断 */
  notify: AIKKNotifyDiagnostic;
  /** 部署诊断 */
  deploy: AIKKDeployDiagnostic;
  /** 模型诊断 */
  model: AIKKModelDiagnostic;
  /** 语音诊断 */
  voice: AIKKVoiceDiagnostic;
  /** 截图诊断 */
  screenshot: AIKKScreenshotDiagnostic;
  /** 录音会话诊断 */
  recording: AIKKRecordingSessionSnapshot;
  /** 更新时间 */
  updatedAt: number;
}
