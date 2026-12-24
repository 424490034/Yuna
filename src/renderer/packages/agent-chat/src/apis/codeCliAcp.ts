// info 编码 CLI ACP 会话操作前端 API hooks（T23 唤醒/配置下发；T25 权限应答；全部走 nodeServer POST 通道）

import { useRequest } from '../vendor/renderer/packages/ide/src/hooks/useRequest';
import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';
import type {
  AcpElicitationAction,
  AcpElicitationValue,
  PendingElicitation,
  PendingPermission,
} from '../vendor/shared/types/codeCliAcp';

// info nodeServer 错误信封（与主进程 handler 错误出口同形）
export interface AcpHandlerError {
  errorKind: string;
  message: string;
}

// info ACP adapter 状态（与共享类型同形，渲染层只读展示）
export interface AcpAdapterState {
  status: 'not-installed' | 'installing' | 'installed' | 'updating' | 'error';
  version?: string;
  error?: string;
}

/** 查询 ACP adapter 状态（设置卡初始化） */
export const useCodeCliAcpAdapterStatus = () =>
  useRequest<{ state?: AcpAdapterState; error?: AcpHandlerError }, { cliId: string }>(
    {
      url: NodeIPCServerUrl.CodeCliAcpAdapterStatus,
      method: 'post',
    },
    { manual: true },
  );

/** 安装/修复 ACP adapter（设置卡重试；安装期覆盖默认 30s） */
export const useCodeCliAcpAdapterInstall = () =>
  useRequest<
    { ok?: boolean; state?: AcpAdapterState; message?: string; error?: AcpHandlerError },
    { cliId: string }
  >(
    {
      url: NodeIPCServerUrl.CodeCliAcpAdapterInstall,
      method: 'post',
      timeout: 900_000,
    },
    { manual: true },
  );

// info 状态快照形状（与主进程 acpStateHandler 返回一致）
export interface AcpStateSnapshot {
  state: string;
  gen: number;
  turnActive: boolean;
  lastEventAt: number;
  // info 回合开始时间与自动中止阈值（卡死提示/进度展示用）
  turnStartedAt?: number;
  turnIdleTimeoutMs?: number;
  queue: { id: string; text: string }[];
  pendingPermissions: PendingPermission[];
  pendingElicitations?: PendingElicitation[];
  // info YOLO 门控 + 当前开关态（T26 渲染层开关数据源）
  supportsYolo?: boolean;
  yoloAutoAnswer?: boolean;
}

/** 停止当前回合（卡死提示条「强制停止」；主进程 cancel → 3s 升级 kill） */
export const useCodeCliAcpStop = () =>
  useRequest<{ data: { ok?: boolean; error?: AcpHandlerError } }, { threadId: string }>(
    {
      url: NodeIPCServerUrl.CodeCliAcpStop,
      method: 'post',
    },
    { manual: true },
  );

/** 手动唤醒 dormant 会话（T23 会话头「立即唤醒」；唤醒=重 spawn+握手+resume，实测首启可达 47s+，覆盖默认 30s） */
export const useCodeCliAcpWake = () =>
  useRequest<{ data: { ok?: boolean; error?: AcpHandlerError } }, { threadId: string }>(
    {
      url: NodeIPCServerUrl.CodeCliAcpWake,
      method: 'post',
      timeout: 180_000,
    },
    { manual: true },
  );

/** 运行时重启（T30 会话头重启按钮；杀连接后按唤醒链路重建） */
export const useCodeCliAcpRestart = () =>
  useRequest<{ data: { ok?: boolean; error?: AcpHandlerError } }, { threadId: string }>(
    {
      url: NodeIPCServerUrl.CodeCliAcpRestart,
      method: 'post',
      timeout: 180_000,
    },
    { manual: true },
  );

/** 认证（T14/T29 auth 卡：按 auth_methods 的 id 触发 session/authenticate） */
export const useCodeCliAcpAuthenticate = () =>
  useRequest<{ data: { ok?: boolean; error?: AcpHandlerError } }, { threadId: string; methodId: string }>(
    {
      url: NodeIPCServerUrl.CodeCliAcpAuthenticate,
      method: 'post',
      timeout: 180_000,
    },
    { manual: true },
  );

/** 分叉会话（T19：session/fork 派生新 sid） */
export const useCodeCliAcpFork = () =>
  useRequest<{ acpSessionId?: string; error?: AcpHandlerError }, { threadId: string }>(
    {
      url: NodeIPCServerUrl.CodeCliAcpFork,
      method: 'post',
      timeout: 180_000,
    },
    { manual: true },
  );

/** 会话列举（T20：session/list） */
export const useCodeCliAcpList = () =>
  useRequest<{ result?: unknown; error?: AcpHandlerError }, { threadId: string }>(
    {
      url: NodeIPCServerUrl.CodeCliAcpList,
      method: 'post',
    },
    { manual: true },
  );

/** 扩展请求（T20：ext_request 透传 method/params） */
export const useCodeCliAcpExt = () =>
  useRequest<{ result?: unknown; error?: AcpHandlerError }, { threadId: string; method: string; params?: unknown }>(
    {
      url: NodeIPCServerUrl.CodeCliAcpExt,
      method: 'post',
    },
    { manual: true },
  );

/** 会话配置下发（模型/模式/YOLO 开关；三态确认由渲染层驱动，observed 以 config_sync 回推为准） */
export const useCodeCliAcpConfigSet = () =>
  useRequest<
    { data: { ok?: boolean; error?: AcpHandlerError } },
    { threadId: string; model?: string; mode?: string; yoloAutoAnswer?: boolean; configId?: string; value?: string }
  >(
    {
      url: NodeIPCServerUrl.CodeCliAcpConfigSet,
      method: 'post',
    },
    { manual: true },
  );

/** 权限应答（T25 权限卡：epoch 防误答；ok=false 为主进程判定已过期） */
export const useCodeCliAcpPermissionConfirm = () =>
  useRequest<
    { data: { ok?: boolean; error?: AcpHandlerError } },
    { threadId: string; toolCallId: string; optionId: string; epoch: number }
  >(
    {
      url: NodeIPCServerUrl.CodeCliAcpPermissionConfirm,
      method: 'post',
    },
    { manual: true },
  );

/** 拉取挂起权限列表（切回会话时兜底恢复卡片；正常路径由 permission_pending 推送） */
export const useCodeCliAcpPermissionList = () =>
  useRequest<{ data: { list?: PendingPermission[]; error?: AcpHandlerError } }, { threadId: string }>(
    {
      url: NodeIPCServerUrl.CodeCliAcpPermissionList,
      method: 'post',
    },
    { manual: true },
  );

/** /session delete：关闭 ACP 会话并清空线程内容（线程保留为懒后继，不创建空壳） */
export const useCodeCliAcpDeleteSession = () =>
  useRequest<{ data: { ok?: boolean; deleted?: boolean; error?: AcpHandlerError } }, { threadId: string }>(
    {
      url: NodeIPCServerUrl.CodeCliAcpDeleteSession,
      method: 'post',
    },
    { manual: true },
  );

/** elicitation 表单应答（update=同步当前值；accept/decline/cancel=提交动作） */
export const useCodeCliAcpElicitation = () =>
  useRequest<
    { data: { ok?: boolean; error?: AcpHandlerError } },
    {
      threadId: string;
      requestId: string;
      action: 'update' | AcpElicitationAction;
      values?: Record<string, AcpElicitationValue>;
    }
  >(
    {
      url: NodeIPCServerUrl.CodeCliAcpElicitation,
      method: 'post',
    },
    { manual: true },
  );

/** 消息队列管理（T27：edit/remove/clear；返回操作后队列全量，同时有 queue_sync 事件回推） */
export const useCodeCliAcpQueueManage = () =>
  useRequest<
    { data: { items?: { id: string; text: string }[]; error?: AcpHandlerError } },
    { threadId: string; op: 'edit' | 'remove' | 'clear'; queueId?: string; text?: string }
  >(
    {
      url: NodeIPCServerUrl.CodeCliAcpQueueManage,
      method: 'post',
    },
    { manual: true },
  );

// info ensure 启动会话（状态卡重试/启动按钮）：服务端幂等——存活返回现状，dormant 唤醒，无会话新建；
// info 握手最坏链路 initialize×2 + session/new（opencode 140s 预算），覆盖默认 30s 超时
// info model：对话框所选模型目录 id（providerId/apiModelId），主进程按所选提供商解析凭证（写盘/env）
export const useCodeCliAcpStartSession = () =>
  useRequest<
    { data: { data?: { error?: AcpHandlerError; acpSessionId?: string } } },
    { threadId: string; cliId: string; model?: string }
  >(
    {
      url: NodeIPCServerUrl.CodeCliAcpStartSession,
      method: 'post',
      timeout: 480_000,
    },
    { manual: true },
  );
