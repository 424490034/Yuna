import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';
import type {
  PetDesktopBounds,
  PetDesktopStatus,
  PetVoiceStatus,
} from '../../../../main/utils/routerWin/kkDesktop/types';
import type { PetSettings } from '../../../../main/utils/petDesktop/petSettings';
import type {
  PetTaskThreadRow,
  PetTaskWorkspaceGroup,
} from '../../../../main/utils/petDesktop/petTaskGroups';
import type { ChatMessage } from '../../../packages/ide/src/features/yuna/panelEntry';
import type {
  PetChatMemoryMessage,
} from '../../../../main/utils/petDesktop/petChatMemory';
import type { PetTodo } from '../../../../main/utils/petDesktop/petTodosModel';

/** 桌宠窗口状态查询 */
export const usePetDesktopStatus = (manual = true) =>
  useRequest<PetDesktopStatus>(
    { url: NodeIPCServerUrl.PetDesktopStatus, method: 'post' },
    { manual },
  );

/** 打开桌宠窗口（不存在则创建） */
export const usePetDesktopOpen = () =>
  useRequest<PetDesktopStatus, { bounds?: PetDesktopBounds | null }>(
    { url: NodeIPCServerUrl.PetDesktopOpen, method: 'post' },
    { manual: true },
  );

/** 显示桌宠窗口（不存在则创建并前置） */
export const usePetDesktopShow = () =>
  useRequest<PetDesktopStatus, { bounds?: PetDesktopBounds | null }>(
    { url: NodeIPCServerUrl.PetDesktopShow, method: 'post' },
    { manual: true },
  );

/** 隐藏桌宠窗口 */
export const usePetDesktopHide = () =>
  useRequest<PetDesktopStatus>(
    { url: NodeIPCServerUrl.PetDesktopHide, method: 'post' },
    { manual: true },
  );

/** 关闭桌宠窗口（彻底销毁；控制中心磁贴可再次全新启动） */
export const usePetDesktopClose = () =>
  useRequest<PetDesktopStatus>(
    { url: NodeIPCServerUrl.PetDesktopClose, method: 'post' },
    { manual: true },
  );

/** 设置桌宠窗口边界（接口保留兼容） */
export const usePetDesktopBoundsSet = () =>
  useRequest<PetDesktopStatus, { bounds: PetDesktopBounds }>(
    { url: NodeIPCServerUrl.PetDesktopBoundsSet, method: 'post' },
    { manual: true },
  );

/** 更新桌宠设置（Partial 合并；返回最新全量设置） */
export const usePetSettingsUpdate = () =>
  useRequest<{ settings: PetSettings }, Partial<PetSettings>>(
    { url: NodeIPCServerUrl.PetSettingsUpdate, method: 'post' },
    { manual: true },
  );

/** 桌宠跳转 ide 会话结果 */
export interface PetFocusThreadResult {
  /** 是否受理成功 */
  ok: boolean;
  /** 失败原因 */
  error?: string;
}

/** 桌宠点击气泡跳转 ide 会话（聚焦 ide 宿主窗口并广播目标线程） */
export const usePetDesktopFocusThread = () =>
  useRequest<PetFocusThreadResult, { threadId: string }>(
    { url: NodeIPCServerUrl.PetDesktopFocusThread, method: 'post' },
    { manual: true },
  );

/** 桌宠右键跳转 ide 设置页桌宠区块（聚焦/新开主窗口并广播 openSettingsNav） */
export const usePetDesktopOpenSettings = () =>
  useRequest<PetFocusThreadResult>(
    { url: NodeIPCServerUrl.PetDesktopOpenSettings, method: 'post' },
    { manual: true },
  );

/** 桌宠语音能力自检（TTS/STT 引擎与模型就绪态，跟随 ide 语音设置） */
export const usePetVoiceStatus = () =>
  useRequest<PetVoiceStatus>({
    url: NodeIPCServerUrl.PetDesktopVoiceStatus,
    method: 'post',
  });

/** 用量报表即时构建（主进程构建后经事件桥推送窗口；看板打开时触发） */
export const usePetDesktopUsageReport = () =>
  useRequest<null>(
    { url: NodeIPCServerUrl.PetDesktopUsageReport, method: 'post' },
    { manual: true },
  );

/** 环境天气请求体（fresh 为真时跳过主进程 30 分钟缓存） */
export interface PetEnvironmentBody {
  /** 是否强刷缓存 */
  fresh?: boolean;
}

/** 环境天气响应体（成功含实况数值；失败为 { city: '', error: 'unavailable' }） */
export interface PetEnvironmentResponse {
  /** 城市名（失败为空串） */
  city: string;
  /** 实时气温（摄氏度；失败缺省） */
  tempC?: number;
  /** 体感温度（摄氏度；失败缺省） */
  feelsLikeC?: number;
  /** 相对湿度（百分比；失败缺省） */
  humidity?: number;
  /** 风速（km/h；失败缺省） */
  windSpeed?: number;
  /** WMO 天气代码（失败缺省） */
  code?: number;
  /** 拉取时间戳（毫秒；失败缺省） */
  fetchedAt?: number;
  /** 失败标记 */
  error?: 'unavailable';
}

/** 城市与实况天气（主进程 IP 粗定位 / 设置页城市 + Open-Meteo，30 分钟缓存） */
export const usePetEnvironment = () =>
  useRequest<PetEnvironmentResponse, PetEnvironmentBody>(
    { url: NodeIPCServerUrl.PetApiEnvironment, method: 'post' },
    { manual: true },
  );

/** 语音转写请求体（audioBase64 不含 data: 前缀） */
export interface PetSttTranscribeBody {
  /** 音频 base64 数据 */
  audioBase64: string;
  /** 音频文件名（决定临时文件扩展名） */
  audioFileName: string;
  /** ISO-639-1 语言码；自动检测时不传 */
  language?: string;
}

/** 语音转写响应体 */
export interface PetSttTranscribeResponse {
  /** 转写文本 */
  text: string;
}

/** 语音转写（ide AIAudioSTT 通道；跟随 ide 语音设置的 local/cloud 引擎） */
export const usePetSttTranscribe = () =>
  useRequest<PetSttTranscribeResponse, PetSttTranscribeBody>(
    { url: NodeIPCServerUrl.AIAudioSTT, method: 'post' },
    { manual: true },
  );

export type { PetDesktopBounds, PetDesktopStatus, PetSettings, PetVoiceStatus, PetTodo };
export type { PetTaskThreadRow, PetTaskWorkspaceGroup };

/** ide 对话 RPC 请求体（任务面板复用同一 nodeServer 路由；桌宠窗口无窗口身份，yunaWinId 传空） */
export interface IdeChatRpcBody {
  /** RPC 动作名 */
  action: string;
  /** 动作参数 */
  args: unknown[];
  /** 窗口身份（桌宠场景为空串） */
  yunaWinId: string;
}

/** 任务面板列表响应 */
export interface PetTaskListResponse {
  /** 是否成功 */
  ok: boolean;
  /** 工作区分组（失败时缺省） */
  groups?: PetTaskWorkspaceGroup[];
  /** 运行中会话总数 */
  runningCount?: number;
  /** 失败原因 */
  error?: string;
}

/** 任务面板会话消息响应 */
export interface PetTaskMessagesResponse {
  /** 是否成功 */
  ok: boolean;
  /** 历史消息（失败时缺省） */
  messages?: ChatMessage[];
  /** 失败原因 */
  error?: string;
}

/** 任务面板列表拉取（跨工作区全部会话 + 运行态标记） */
export const usePetTasksList = () =>
  useRequest<PetTaskListResponse, IdeChatRpcBody>(
    { url: NodeIPCServerUrl.IdeChatRpc, method: 'post' },
    { manual: true },
  );

/** 任务面板会话历史拉取（只读详情） */
export const usePetTaskMessages = () =>
  useRequest<PetTaskMessagesResponse, IdeChatRpcBody>(
    { url: NodeIPCServerUrl.IdeChatRpc, method: 'post' },
    { manual: true },
  );

/** 终止会话（复用 ide 对话中止语义：abort + 队列/续跑/团队/ACP 清理） */
export const usePetTaskAbort = () =>
  useRequest<{ ok: boolean; error?: string }, IdeChatRpcBody>(
    { url: NodeIPCServerUrl.IdeChatRpc, method: 'post' },
    { manual: true },
  );

/** 桌宠对话记忆请求体 */
export interface PetChatMemoryBody {
  /** 动作名（memory:list/append/appendTurn/deletePairs/clear/residual/clearResidual/thread:get/thread:ensure/thread:set/policy:set/policy:clear） */
  action: string;
  /** 实例 id */
  petId?: string;
  /** 单条消息（append） */
  message?: PetChatMemoryMessage;
  /** 成对消息（appendTurn；同一次原子写入 user+assistant） */
  messages?: PetChatMemoryMessage[];
  /** 待删轮次 ts（deletePairs；user+assistant 共享 ts 成对删） */
  tsList?: number[];
  /** 存活实例清单（residual/clearResidual） */
  alivePetIds?: string[];
  /** 专属线程 id（thread:set） */
  threadId?: string;
  /** 人设系统提示覆盖（policy:set） */
  systemPrompt?: string;
  /** 历史窗口轮数（policy:set；0=不带历史轮，缺省不限） */
  historyRounds?: number;
  /** 跳过 goal / 通用自动续跑（policy:set；桌宠专属线程固定抑制） */
  suppressAutoContinuation?: boolean;
}

/** 桌宠对话记忆响应体 */
export interface PetChatMemoryResponse {
  /** 是否成功 */
  ok: boolean;
  /** 记忆消息（memory:list） */
  messages?: PetChatMemoryMessage[];
  /** 已删宠物残留实例 id（memory:residual） */
  petIds?: string[];
  /** 已删宠物残留明细（memory:residual；实例 id + 消息条数） */
  orphans?: Array<{ petId: string; messages: number }>;
  /** 专属线程 id（thread:get） */
  threadId?: string;
  /** 失败原因 */
  error?: string;
}

/** 桌宠对话记忆读写删（主进程 electron-store 持久化；轮次成对删/残留清理/专属线程映射） */
export const usePetChatMemoryRpc = () =>
  useRequest<PetChatMemoryResponse, PetChatMemoryBody>(
    { url: NodeIPCServerUrl.PetChatMemory, method: 'post' },
    { manual: true },
  );

/** 桌宠图片附件请求体 */
export interface PetAttachmentBody {
  /** 动作名（attachment:save / attachment:delete / attachment:resolve） */
  action: string;
  /** 源文件绝对路径（save；与 dataBase64 二选一） */
  sourcePath?: string;
  /** base64 编码的文件内容（save；需同时给 ext） */
  dataBase64?: string;
  /** 文件扩展名（save；可带点） */
  ext?: string;
  /** 附件 id（delete/resolve） */
  attachmentId?: string;
}

/** 桌宠图片附件响应体 */
export interface PetAttachmentResponse {
  /** 是否成功 */
  ok: boolean;
  /** 附件 id（save；sha256 前 16 位 + 扩展名） */
  attachmentId?: string;
  /** 虚拟相对路径（save；pet-attachments/<id>） */
  relPath?: string;
  /** 字节数（save） */
  size?: number;
  /** 完整 sha256（save；供派发时附件指纹校验） */
  sha256?: string;
  /** 附件绝对路径（resolve） */
  path?: string;
  /** 附件 dataURL（dataUrl；历史面板展示用，已按发送预算压缩） */
  dataUrl?: string;
  /** 失败原因（invalid-extension/too-large/source-unavailable/invalid-request/not-found 等） */
  error?: string;
}

/** 桌宠图片附件落盘（主进程 userData/pet-attachments；sha256 命名幂等复用） */
export const usePetAttachmentRpc = () =>
  useRequest<PetAttachmentResponse, PetAttachmentBody>(
    { url: NodeIPCServerUrl.PetAttachment, method: 'post' },
    { manual: true },
  );

/** 桌宠待办请求体 */
export interface PetTodosBody {
  /** 动作名（todos:list / todos:create / todos:update / todos:delete / todos:toggle） */
  action: string;
  /** 实例 id */
  petId: string;
  /** 待办 id（update/delete/toggle） */
  id?: string;
  /** 标题（create/update） */
  title?: string;
  /** 到期时间戳（create/update；null 清除期限） */
  dueAt?: number | null;
  /** 完成态（update） */
  done?: boolean;
  /** 已触发提醒档位（update；提醒去重记录） */
  markFiredTier?: string;
}

/** 桌宠待办响应体 */
export interface PetTodosResponse {
  /** 是否成功 */
  ok: boolean;
  /** 待办列表（todos:list） */
  todos?: PetTodo[];
  /** 单条待办（create/update/toggle） */
  todo?: PetTodo;
  /** 失败原因（invalid-title/invalid-due/invalid-id/not-found 等） */
  error?: string;
}

/** 桌宠待办 CRUD（主进程 userData/pet-todos 落盘；排序与提醒档位在渲染层消费） */
export const usePetTodosRpc = () =>
  useRequest<PetTodosResponse, PetTodosBody>(
    { url: NodeIPCServerUrl.PetTodos, method: 'post' },
    { manual: true },
  );

/** 会话快照代理条目（threads:messages 附带；仅保留失败态识别所需字段） */
export interface PetChatAgentSessionEntry {
  /** 运行状态（failed/stopped 为终态失败） */
  status?: string;
  /** 最近错误 */
  lastError?: string | null;
  /** 是否后台子任务条目（历史子 agent 不决定本轮对话成败） */
  background?: boolean;
}

/** 会话快照（threads:messages 附带；无会话条目时为 null） */
export interface PetChatAgentSession {
  /** 代理条目表（agentId → 条目） */
  agents?: Record<string, PetChatAgentSessionEntry>;
}

/** 桌宠对话 RPC 响应体（线程历史读取所需字段） */
export interface PetChatRpcResponse {
  /** 是否成功 */
  ok?: boolean;
  /** 失败原因 */
  error?: string;
  /** 会话历史消息（threads:messages；续跑插入消息带标记，回复收敛时排除） */
  messages?: Array<{
    /** 角色 */
    role: string;
    /** 正文（结构化包络或纯文本） */
    content?: string;
    /** 无头续跑插入标记 */
    continuation?: boolean;
    /** 旁注续跑标记 */
    meta?: { continuation?: boolean };
  }>;
  /** 会话快照（threads:messages 附带；chat:send 不含） */
  agentSession?: PetChatAgentSession | null;
}

/** 桌宠对话派发（复用 ide 对话 RPC；body 扩展 thread 策略字段由 hook 组装） */
export const usePetChatRpc = () =>
  useRequest<PetChatRpcResponse, IdeChatRpcBody>(
    { url: NodeIPCServerUrl.IdeChatRpc, method: 'post' },
    { manual: true },
  );
