import { IpcMainKey } from '../../consts/ipcRenderer';
import { ipcRendererInvoke } from './ipcBasics';

export type AIHelperV2EventStream =
  | 'assistant'
  | 'thinking'
  | 'tool'
  | 'lifecycle'
  | 'error'
  | 'confirmation_required'
  | 'confirmation_resolved'
  | 'followup_queued'
  | 'followup_executing'
  | 'compaction'
  | 'reply';

/**
 * 循环状态类型
 */
export type LoopStatus =
  | 'running'
  | 'paused'
  | 'resumed'
  | 'compacting'
  | 'ended';

/**
 * 生命周期阶段类型
 */
export type LifecyclePhase =
  | 'start'
  | 'end'
  | 'error'
  | 'waiting_confirm'
  | 'group_created'
  | 'iteration_start'
  | 'iteration_end'
  | 'loop_paused'
  | 'loop_resumed'
  | 'agent_start'
  | 'agent_end'
  | 'agent_status_change'
  | 'message_injected';

/**
 * 确认请求数据
 */
export type ConfirmationRequiredData = {
  confirmationId: string;
  message: string;
  operation?: string;
  details?: string;
  timeout?: number;
};

/**
 * 确认结果数据
 */
export type ConfirmationResolvedData = {
  confirmationId: string;
  confirmed: boolean;
  reason?: string;
};

/**
 * 跟进任务数据
 */
export type FollowupData = {
  followupId: string;
  task: string;
  priority?: 'high' | 'medium' | 'low';
  queuedAt?: number;
  startedAt?: number;
};

export type AIHelperV2EventData =
  | {
      stream: 'assistant';
      text: string;
    }
  | {
      stream: 'thinking';
      text: string;
    }
  | {
      stream: 'tool';
      phase: 'start' | 'result' | 'error';
      name: string;
      toolCallId: string;
      args?: unknown;
      result?: unknown;
      error?: string;
    }
  | {
      stream: 'lifecycle';
      phase: LifecyclePhase;
      message?: string;
      groupKey?: string;
      userMessage?: string;
      iterationIndex?: number;
      iterationTotal?: number;
      loopStatus?: LoopStatus;
      pauseReason?: string;
    }
  | {
      stream: 'error';
      message: string;
    }
  | {
      stream: 'confirmation_required';
      confirmationId: string;
      message: string;
      operation?: string;
      details?: string;
      timeout?: number;
    }
  | {
      stream: 'confirmation_resolved';
      confirmationId: string;
      confirmed: boolean;
      reason?: string;
    }
  | {
      stream: 'followup_queued';
      followupId: string;
      task: string;
      priority?: 'high' | 'medium' | 'low';
      queuedAt?: number;
    }
  | {
      stream: 'followup_executing';
      followupId: string;
      task: string;
      startedAt?: number;
    }
  | {
      stream: 'compaction';
      phase: 'start' | 'end';
      reason?: string;
      success?: boolean;
      tokensBefore?: number;
      tokensAfter?: number;
      compressionRatio?: number;
      error?: string;
    }
  | {
      stream: 'reply';
      text: string;
    };

export type AIHelperV2EventPayload = {
  runId: string;
  sessionKey: string;
  seq: number;
  ts: number;
  stream: AIHelperV2EventStream;
  data: AIHelperV2EventData;
};

export type AIHelperV2SubscribeParams = {
  sessionKey: string;
  replay?: boolean;
  maxReplay?: number;
  runId?: string;
  sinceSeq?: number;
};

/**
 * 任务进度查询请求参数
 */
export type AIHelperV2TaskProgressRequest = {
  taskId?: string;
  runId?: string;
  sessionKey?: string;
  limit?: number;
  baseDir?: string;
};

/**
 * 任务状态类型
 */
export type AIHelperV2TaskStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'paused'
  | 'waiting_confirm';

/**
 * 运行状态类型
 */
export type AIHelperV2RunStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled'
  | 'paused'
  | 'waiting_confirm';

/**
 * 任务记录
 */
export type AIHelperV2TaskRecord = {
  taskId: string;
  sessionKey: string;
  createdAt: number;
  updatedAt: number;
  status: AIHelperV2TaskStatus;
  input: {
    messages: Array<{ role: string; content: string }>;
    lane?: string;
    historyLimit?: number;
    baseDir?: string;
    workspaceDir?: string;
    stepMode?: 'single' | 'auto' | 'manual';
  };
  runIds: string[];
  latestRunId?: string;
  resultText?: string;
  error?: string;
  errorCategory?: string;
};

/**
 * 运行记录
 */
export type AIHelperV2RunRecord = {
  runId: string;
  taskId: string;
  sessionKey: string;
  sessionId?: string;
  status: AIHelperV2RunStatus;
  createdAt: number;
  startedAt?: number;
  endedAt?: number;
  text?: string;
  error?: string;
  errorCategory?: string;
  phase?: string;
};

/**
 * 检查点记录
 */
export type AIHelperV2CheckpointRecord = {
  checkpointId: string;
  taskId: string;
  runId: string;
  seq: number;
  ts: number;
  state: string;
  message?: string;
};

/**
 * 确认记录
 */
export type AIHelperV2ConfirmationRecord = {
  confirmationId: string;
  taskId?: string;
  runId?: string;
  sessionKey: string;
  toolName: string;
  status: 'pending' | 'approved' | 'rejected';
  reason?: string;
  createdAt: number;
  decidedAt?: number;
};

/**
 * 来源记录
 */
export type AIHelperV2SourceRecord = {
  sourceId: string;
  taskId: string;
  type: string;
  url: string;
  owner?: string;
  repo?: string;
  path?: string;
  commit?: string;
  createdAt: number;
};

/**
 * 制品记录
 */
export type AIHelperV2ArtifactRecord = {
  artifactId: string;
  taskId?: string;
  runId?: string;
  type: string;
  name?: string;
  url?: string;
  path?: string;
  createdAt: number;
};

/**
 * 验证记录
 */
export type AIHelperV2VerificationRecord = {
  verificationId: string;
  taskId: string;
  runId?: string;
  status: 'pending' | 'passed' | 'failed';
  mode: 'manual' | 'auto_text';
  checklist?: string[];
  notes?: string;
  resultText?: string;
  reason?: string;
  createdAt: number;
  decidedAt?: number;
};

/**
 * 任务进度快照响应
 */
export type AIHelperV2TaskProgressResponse = {
  task?: AIHelperV2TaskRecord;
  run?: AIHelperV2RunRecord;
  checkpoints: AIHelperV2CheckpointRecord[];
  confirmations: AIHelperV2ConfirmationRecord[];
  sources: AIHelperV2SourceRecord[];
  artifacts: AIHelperV2ArtifactRecord[];
  verifications: AIHelperV2VerificationRecord[];
};

/**
 * 打开选择文件对话框
 * @param path
 * @returns
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const openSeleteFile = (path: string, options?: any): Promise<string> =>
  ipcRendererInvoke<string, string>(IpcMainKey.OpenSeleteFile, path, options);

/**
 * 打开文件所在位置
 * @param path - 路径
 */
export const openFileInFolder = (path: string): Promise<boolean> =>
  ipcRendererInvoke<boolean, string>(IpcMainKey.OpenFileInFolder, path);

/**
 * 打开文件
 * @param path - 路径
 */
export const openFile = (path: string): Promise<string> =>
  ipcRendererInvoke(IpcMainKey.OpenFile, path);

/**
 * 打开选择保存位置对话框
 * @param path - 路径
 */
export const openFileDialog = (path: string): Promise<string> =>
  ipcRendererInvoke<string, string>(IpcMainKey.OpenFileDialog, path);

/**
 * 显示保存文件对话框
 * @param options - 保存对话框选项
 */
export const showSaveDialog = (
  options?: { defaultPath?: string; filters?: { name: string; extensions: string[] }[] },
): Promise<{ success: boolean; filePath?: string; canceled?: boolean; error?: string }> =>
  ipcRendererInvoke(IpcMainKey.ShowSaveDialog, options);

export const subscribeAIHelperV2Events = (
  params: AIHelperV2SubscribeParams,
  onEvent: (payload: AIHelperV2EventPayload) => void,
): (() => void) => {
  const unsubscribe = window.electron?.ipcRenderer.on(
    IpcMainKey.AIHelperV2Event,
    (payload: unknown) => {
      onEvent(payload as AIHelperV2EventPayload);
    },
  );
  window.electron?.ipcRenderer.sendMessage(IpcMainKey.AIHelperV2EventSubscribe, [
    params,
  ]);
  return () => {
    window.electron?.ipcRenderer.sendMessage(
      IpcMainKey.AIHelperV2EventUnsubscribe,
      [params],
    );
    if (typeof unsubscribe === 'function') {
      unsubscribe();
    }
  };
};

/**
 * 查询任务进度
 * 通过 IPC 查询任务进度，替代 HTTP 轮询
 * @param params - 查询参数
 * @returns 任务进度快照
 */
export const queryAIHelperV2TaskProgress = async (
  params: AIHelperV2TaskProgressRequest,
): Promise<AIHelperV2TaskProgressResponse | null> => {
  const response = await ipcRendererInvoke<
    AIHelperV2TaskProgressResponse | null,
    AIHelperV2TaskProgressRequest
  >(IpcMainKey.AIHelperV2TaskProgress, params);
  return response ?? null;
};

/**
 * Profile 轮换状态响应类型
 */
export type AIHelperV2ProfileRotationStatusResponse = {
  activeCooldownCount: number;
  cooldownRecords: Array<{
    profileId: string;
    startedAt: number;
    errorCount: number;
    reason: string;
    lastError?: string;
    remainingMs: number;
  }>;
};

/**
 * Failover 状态响应类型
 */
export type AIHelperV2FailoverStatusResponse = {
  activeFailoverCount: number;
  cooldownRecords: Array<{
    profileId: string;
    startedAt: number;
    errorCount: number;
    reason: string;
    lastError?: string;
    remainingMs: number;
  }>;
};

/**
 * Subagent 事件响应类型
 */
export type AIHelperV2SubagentEventsResponse = {
  runningCount: number;
  completedCount: number;
  failedCount: number;
  recentEvents: Array<{
    runId: string;
    label?: string;
    task: string;
    status: 'running' | 'completed' | 'failed' | 'cancelled';
    outcome?: 'ok' | 'error' | 'timeout' | 'unknown';
    createdAt: number;
    endedAt?: number;
    error?: string;
  }>;
};

/**
 * Skills 刷新状态响应类型
 */
export type AIHelperV2SkillsRefreshStatusResponse = {
  globalVersion: number;
  watcherStats: {
    keys: number;
    watchers: number;
    version: number;
  };
  keyVersions?: Record<string, number>;
};

/**
 * 查询 Profile 轮换状态
 * @returns Profile 轮换状态
 */
export const queryAIHelperV2ProfileRotationStatus =
  async (): Promise<AIHelperV2ProfileRotationStatusResponse> => {
    const response = await ipcRendererInvoke<
      AIHelperV2ProfileRotationStatusResponse,
      void
    >(IpcMainKey.AIHelperV2ProfileRotationStatus);
    return response ?? { activeCooldownCount: 0, cooldownRecords: [] };
  };

/**
 * 查询 Failover 状态
 * @returns Failover 状态
 */
export const queryAIHelperV2FailoverStatus =
  async (): Promise<AIHelperV2FailoverStatusResponse> => {
    const response = await ipcRendererInvoke<
      AIHelperV2FailoverStatusResponse,
      void
    >(IpcMainKey.AIHelperV2FailoverStatus);
    return response ?? { activeFailoverCount: 0, cooldownRecords: [] };
  };

/**
 * 查询 Subagent 事件
 * @param limit - 限制返回数量
 * @returns Subagent 事件列表
 */
export const queryAIHelperV2SubagentEvents = async (
  limit?: number,
): Promise<AIHelperV2SubagentEventsResponse> => {
  const response = await ipcRendererInvoke<
    AIHelperV2SubagentEventsResponse,
    { limit?: number }
  >(IpcMainKey.AIHelperV2SubagentEvents, { limit });
  return (
    response ?? {
      runningCount: 0,
      completedCount: 0,
      failedCount: 0,
      recentEvents: [],
    }
  );
};

/**
 * 查询 Skills 刷新状态
 * @param keys - 可选的 key 列表，用于获取特定 key 的版本号
 * @returns Skills 刷新状态
 */
export const queryAIHelperV2SkillsRefreshStatus = async (
  keys?: string[],
): Promise<AIHelperV2SkillsRefreshStatusResponse> => {
  const response = await ipcRendererInvoke<
    AIHelperV2SkillsRefreshStatusResponse,
    { keys?: string[] }
  >(IpcMainKey.AIHelperV2SkillsRefreshStatus, { keys });
  return (
    response ?? {
      globalVersion: 0,
      watcherStats: { keys: 0, watchers: 0, version: 0 },
    }
  );
};

/**
 * Gateway 启动请求类型
 */
export type GatewayStartRequest = {
  /** 服务端口 */
  port?: number;
  /** 绑定地址 */
  bindHost?: string;
  /** 认证模式 */
  authMode?: 'none' | 'token' | 'password';
  /** 认证令牌 */
  authToken?: string;
  /** 认证密码 */
  authPassword?: string;
};

/**
 * Gateway 启动响应类型
 */
export type GatewayStartResponse = {
  /** 是否成功 */
  success: boolean;
  /** 服务端口 */
  port?: number;
  /** 绑定地址 */
  bindHost?: string;
  /** 错误消息 */
  error?: string;
};

/**
 * Gateway 停止响应类型
 */
export type GatewayStopResponse = {
  /** 是否成功 */
  success: boolean;
  /** 错误消息 */
  error?: string;
};

/**
 * Gateway 状态响应类型
 */
export type GatewayStatusResponse = {
  /** 是否运行中 */
  running: boolean;
  /** 服务端口 */
  port?: number;
  /** 绑定地址 */
  bindHost?: string;
  /** 连接数 */
  clientCount: number;
  /** 节点数 */
  nodeCount: number;
  /** 运行时间（毫秒） */
  uptimeMs?: number;
};

/**
 * 启动 Gateway 服务
 * @param params - 启动参数
 * @returns 启动结果
 */
export const startGateway = async (
  params?: GatewayStartRequest,
): Promise<GatewayStartResponse> => {
  const response = await ipcRendererInvoke<
    GatewayStartResponse,
    GatewayStartRequest | undefined
  >(IpcMainKey.GatewayStart, params);
  return response ?? { success: false, error: '未知错误' };
};

/**
 * 停止 Gateway 服务
 * @returns 停止结果
 */
export const stopGateway = async (): Promise<GatewayStopResponse> => {
  const response = await ipcRendererInvoke<GatewayStopResponse, void>(
    IpcMainKey.GatewayStop,
  );
  return response ?? { success: false, error: '未知错误' };
};

/**
 * 查询 Gateway 状态
 * @returns Gateway 状态
 */
export const getGatewayStatus = async (): Promise<GatewayStatusResponse> => {
  const response = await ipcRendererInvoke<GatewayStatusResponse, void>(
    IpcMainKey.GatewayStatus,
  );
  return response ?? { running: false, clientCount: 0, nodeCount: 0 };
};

/**
 * 广播事件请求类型
 */
export type GatewayBroadcastRequest = {
  /** 事件名称 */
  event: string;
  /** 事件载荷 */
  payload: unknown;
};

/**
 * 广播事件响应类型
 */
export type GatewayBroadcastResponse = {
  /** 是否成功 */
  success: boolean;
  /** 错误消息 */
  error?: string;
};

/**
 * 广播 Gateway 事件
 * @param params - 广播参数
 * @returns 广播结果
 */
export const broadcastGatewayEvent = async (
  params: GatewayBroadcastRequest,
): Promise<GatewayBroadcastResponse> => {
  const response = await ipcRendererInvoke<
    GatewayBroadcastResponse,
    GatewayBroadcastRequest
  >(IpcMainKey.GatewayBroadcast, params);
  return response ?? { success: false, error: '未知错误' };
};

/**
 * Gateway 配置更新请求类型
 */
export type GatewayConfigUpdateRequest = {
  /** 配置键 */
  key: string;
  /** 配置值 */
  value: unknown;
};

/**
 * Gateway 配置更新响应类型
 */
export type GatewayConfigUpdateResponse = {
  /** 是否成功 */
  success: boolean;
  /** 错误消息 */
  error?: string;
};

/**
 * 更新 Gateway 配置
 * @param params - 配置更新参数
 * @returns 更新结果
 */
export const updateGatewayConfig = async (
  params: GatewayConfigUpdateRequest,
): Promise<GatewayConfigUpdateResponse> => {
  const response = await ipcRendererInvoke<
    GatewayConfigUpdateResponse,
    GatewayConfigUpdateRequest
  >(IpcMainKey.GatewayConfigUpdate, params);
  return response ?? { success: false, error: '未知错误' };
};

/**
 * 注入消息到 Agent Session 请求类型
 */
export type AIHelperV2InjectMessageRequest = {
  /** 会话键 */
  sessionKey: string;
  /** 消息内容 */
  message: string;
  /** 会话 ID（可选） */
  sessionId?: string;
  /** 运行 ID（可选） */
  runId?: string;
};

/**
 * 注入消息到 Agent Session 响应类型
 */
export type AIHelperV2InjectMessageResponse = {
  /** 是否成功 */
  success: boolean;
  /** 错误信息 */
  error?: string;
};

/**
 * 注入消息到运行中的 Agent Session
 * 如果有活跃的 Agent Session，消息会被注入到当前会话
 * 如果没有活跃会话，会创建新任务
 * @param params - 注入参数
 * @returns 注入结果
 */
export const injectMessageToAIHelperSession = async (
  params: AIHelperV2InjectMessageRequest,
): Promise<AIHelperV2InjectMessageResponse> => {
  const response = await ipcRendererInvoke<
    AIHelperV2InjectMessageResponse,
    AIHelperV2InjectMessageRequest
  >(IpcMainKey.AIHelperV2InjectMessage, params);
  return response ?? { success: false, error: '未知错误' };
};

/**
 * Channel 状态请求类型
 */
export type ChannelStatusRequest = {
  /** 是否探测连接状态 */
  probe?: boolean;
  /** 超时时间（毫秒） */
  timeoutMs?: number;
};

/**
 * Channel 账户快照类型
 */
export type ChannelAccountSnapshot = {
  /** 账户 ID */
  accountId: string;
  /** 账户名称 */
  name?: string;
  /** 是否启用 */
  enabled?: boolean;
  /** 是否已配置 */
  configured?: boolean;
  /** 是否已链接 */
  linked?: boolean;
  /** 是否运行中 */
  running?: boolean;
  /** 是否已连接 */
  connected?: boolean;
  /** 重连尝试次数 */
  reconnectAttempts?: number;
  /** 最后连接时间 */
  lastConnectedAt?: number | null;
  /** 最后错误 */
  lastError?: string | null;
  /** 最后启动时间 */
  lastStartAt?: number | null;
  /** 最后停止时间 */
  lastStopAt?: number | null;
  /** 最后入站时间 */
  lastInboundAt?: number | null;
  /** 最后出站时间 */
  lastOutboundAt?: number | null;
};

/**
 * Channel 状态快照类型
 */
export type ChannelsStatusSnapshot = {
  /** 时间戳 */
  ts: number;
  /** Channel 顺序 */
  channelOrder: string[];
  /** Channel 标签 */
  channelLabels: Record<string, string>;
  /** Channel 详细标签 */
  channelDetailLabels?: Record<string, string>;
  /** Channel 系统图标 */
  channelSystemImages?: Record<string, string>;
  /** Channel 信息 */
  channels: Record<string, unknown>;
  /** Channel 账户列表 */
  channelAccounts: Record<string, ChannelAccountSnapshot[]>;
  /** Channel 默认账户 ID */
  channelDefaultAccountId: Record<string, string>;
};

/**
 * Channel 状态响应类型
 */
export type ChannelStatusResponse = {
  /** 是否成功 */
  success: boolean;
  /** 状态数据 */
  data?: ChannelsStatusSnapshot;
  /** 错误消息 */
  error?: string;
};

/**
 * 获取 Channel 状态
 * @param params - 请求参数
 * @returns Channel 状态
 */
export const getChannelStatus = async (
  params: ChannelStatusRequest = {},
): Promise<ChannelStatusResponse> => {
  const response = await ipcRendererInvoke<
    ChannelStatusResponse,
    ChannelStatusRequest
  >(IpcMainKey.ChannelStatus, params);
  return response ?? { success: false, error: '未知错误' };
};

/**
 * Channel 启动请求类型
 */
export type ChannelStartRequest = {
  /** Channel ID */
  channelId: string;
  /** 账户 ID */
  accountId?: string;
};

/**
 * Channel 启动响应类型
 */
export type ChannelStartResponse = {
  /** 是否成功 */
  success: boolean;
  /** 错误消息 */
  error?: string;
};

/**
 * 启动 Channel
 * @param params - 启动参数
 * @returns 启动结果
 */
export const startChannel = async (
  params: ChannelStartRequest,
): Promise<ChannelStartResponse> => {
  const response = await ipcRendererInvoke<
    ChannelStartResponse,
    ChannelStartRequest
  >(IpcMainKey.ChannelStart, params);
  return response ?? { success: false, error: '未知错误' };
};

/**
 * Channel 停止请求类型
 */
export type ChannelStopRequest = {
  /** Channel ID */
  channelId: string;
  /** 账户 ID */
  accountId?: string;
};

/**
 * Channel 停止响应类型
 */
export type ChannelStopResponse = {
  /** 是否成功 */
  success: boolean;
  /** 错误消息 */
  error?: string;
};

/**
 * 停止 Channel
 * @param params - 停止参数
 * @returns 停止结果
 */
export const stopChannel = async (
  params: ChannelStopRequest,
): Promise<ChannelStopResponse> => {
  const response = await ipcRendererInvoke<
    ChannelStopResponse,
    ChannelStopRequest
  >(IpcMainKey.ChannelStop, params);
  return response ?? { success: false, error: '未知错误' };
};

/** Gateway 探测请求类型 */
export type GatewayProbeRequest = {
  /** Gateway URL */
  url: string;
  /** 认证信息 */
  auth?: {
    token?: string;
    password?: string;
  };
  /** 超时时间（毫秒） */
  timeoutMs?: number;
  /** 是否包含详情 */
  includeDetails?: boolean;
  /** 详情级别 */
  detailLevel?: 'none' | 'presence' | 'full';
};

/** Gateway 探测响应类型 */
export type GatewayProbeResponse = {
  /** 是否成功 */
  ok: boolean;
  /** 探测 URL */
  url: string;
  /** 连接延迟（毫秒） */
  connectLatencyMs: number | null;
  /** 错误信息 */
  error: string | null;
  /** 关闭信息 */
  close: {
    code: number;
    reason: string;
    hint?: string;
  } | null;
  /** 健康状态 */
  health: unknown;
  /** 状态信息 */
  status: unknown;
  /** 存在列表 */
  presence: unknown[] | null;
  /** 配置快照 */
  configSnapshot: unknown;
};
/**
 * 探测 Gateway 服务
 * @param params - 探测参数
 * @returns 探测结果
 */
export const probeGateway = async (
  params: GatewayProbeRequest,
): Promise<GatewayProbeResponse> => {
  const response = await ipcRendererInvoke<
    GatewayProbeResponse,
    GatewayProbeRequest
  >(IpcMainKey.GatewayProbe, params);
  return (
    response ?? {
      ok: false,
      url: params.url,
      connectLatencyMs: null,
      error: '未知错误',
      close: null,
      health: null,
      status: null,
      presence: null,
      configSnapshot: null,
    }
  );
};
/** Gateway 快照响应类型 */
export type GatewaySnapshotResponse = {
  /** 是否成功 */
  ok: boolean;
  /** 快照数据 */
  snapshot?: {
    presence: unknown[];
    health: unknown;
    stateVersion: { presence: number; health: number };
    uptimeMs: number;
    configPath?: string;
    stateDir?: string;
    authMode?: string;
  };
  /** 错误信息 */
  error?: string;
};
/**
 * 获取 Gateway 快照
 * @returns 快照数据
 */
export const getGatewaySnapshot =
  async (): Promise<GatewaySnapshotResponse> => {
    const response = await ipcRendererInvoke<GatewaySnapshotResponse, void>(
      IpcMainKey.GatewaySnapshot,
    );
    return response ?? { ok: false, error: '未知错误' };
  };
/** Gateway 就绪检查响应类型 */
export type GatewayReadinessResponse = {
  /** 是否就绪 */
  ready: boolean;
  /** 失败项列表 */
  failing: string[];
  /** 运行时间（毫秒） */
  uptimeMs: number;
};
/**
 * 检查 Gateway 就绪状态
 * @returns 就绪检查结果
 */
export const checkGatewayReadiness =
  async (): Promise<GatewayReadinessResponse> => {
    const response = await ipcRendererInvoke<GatewayReadinessResponse, void>(
      IpcMainKey.GatewayReadiness,
    );
    return response ?? { ready: false, failing: [], uptimeMs: 0 };
  };
