// info 编码 CLI ACP 会话操作前端 API hooks（T23 唤醒/配置下发；T25 权限应答；全部走 nodeServer POST 通道）

import { useRequest } from '../../../hooks/useRequest';
import { NodeIPCServerUrl } from '../../../consts/request';
import type { PendingPermission } from '../../../../../../../shared/types/codeCliAcp';

// info nodeServer 错误信封（与主进程 handler 错误出口同形）
export interface AcpHandlerError {
  errorKind: string;
  message: string;
}

// info 状态快照形状（与主进程 acpStateHandler 返回一致）
export interface AcpStateSnapshot {
  state: string;
  gen: number;
  turnActive: boolean;
  lastEventAt: number;
  queue: { id: string; text: string }[];
  pendingPermissions: PendingPermission[];
  // info YOLO 门控 + 当前开关态（T26 渲染层开关数据源）
  supportsYolo?: boolean;
  yoloAutoAnswer?: boolean;
}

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

/** 会话配置下发（模型/模式/YOLO 开关；三态确认由渲染层驱动，observed 以 config_sync 回推为准） */
export const useCodeCliAcpConfigSet = () =>
  useRequest<
    { data: { ok?: boolean; error?: AcpHandlerError } },
    { threadId: string; model?: string; mode?: string; yoloAutoAnswer?: boolean }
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
export const useCodeCliAcpStartSession = () =>
  useRequest<
    { data: { data?: { error?: AcpHandlerError; acpSessionId?: string } } },
    { threadId: string; cliId: string }
  >(
    {
      url: NodeIPCServerUrl.CodeCliAcpStartSession,
      method: 'post',
      timeout: 480_000,
    },
    { manual: true },
  );
