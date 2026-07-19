/**
 * ACP API Hooks
 * 基于 useRequest 封装的 ACP（Agent Client Protocol）相关请求 hooks
 * 对应 NodeIPCServerUrl.ACPLoadSession / ACPSendPrompt / ACPCancelSession / ACPRespondPermission
 */
import type {
  RequestPermissionResponse,
} from '@agentclientprotocol/sdk';

import { NodeIPCServerUrl } from '../../../consts/request';
import { useRequest } from '../../../hooks/useRequest';

/* 会话 Key 参数 */
interface AcpSessionKeyParams {
  /* 会话标识 */
  sessionKey: string;
}

/* 加载 ACP 会话参数 */
interface AcpLoadSessionParams extends AcpSessionKeyParams {
  /* 工作区根路径 */
  workspaceRoot: string;
  /* 当前工作目录 */
  cwd: string;
  /* 不存在时是否创建 */
  createIfMissing?: boolean;
}

/* 媒体附件项 */
interface AcpPromptMediaItem {
  /* 文件路径 */
  filePath: string;
  /* 暂存 ID */
  stagingId: string;
  /* 文件名 */
  fileName?: string;
  /* MIME 类型 */
  mimeType?: string;
}

/* 发送 ACP prompt 参数 */
interface AcpSendPromptParams extends AcpSessionKeyParams {
  /* 当前工作目录 */
  cwd: string;
  /* 消息内容 */
  message?: string;
  /* 媒体附件 */
  media?: AcpPromptMediaItem[];
  /* 消息 ID */
  messageId?: string;
}

/* 取消 ACP 会话参数 */
type AcpCancelSessionParams = AcpSessionKeyParams;

/* 响应 ACP 权限请求参数 */
interface AcpRespondPermissionParams extends AcpSessionKeyParams {
  /* 权限请求 ID */
  requestId: string;
  /* 响应结果 */
  outcome: RequestPermissionResponse['outcome'];
}

/* ACP 操作响应 */
interface AcpOperationResponse {
  /* 是否成功 */
  success: boolean;
  /* 错误信息 */
  error?: string;
  /* 当前 generation */
  generation?: number;
  /* 恢复的活动 prompt 标识 */
  resumedActivePrompt?: boolean;
  /* 会话更新列表 */
  sessionUpdates?: unknown[];
}

export type {
  AcpSessionKeyParams,
  AcpLoadSessionParams,
  AcpPromptMediaItem,
  AcpSendPromptParams,
  AcpCancelSessionParams,
  AcpRespondPermissionParams,
  AcpOperationResponse,
};

/* 加载 ACP 会话（手动触发） */
export const useLoadAcpSession = () =>
  useRequest<AcpOperationResponse, AcpLoadSessionParams>({
    url: NodeIPCServerUrl.ACPLoadSession,
    method: 'post',
  }, { manual: true });

/* 发送 ACP prompt（手动触发） */
export const useSendAcpPrompt = () =>
  useRequest<AcpOperationResponse, AcpSendPromptParams>({
    url: NodeIPCServerUrl.ACPSendPrompt,
    method: 'post',
  }, { manual: true });

/* 取消 ACP 会话（手动触发） */
export const useCancelAcpSession = () =>
  useRequest<AcpOperationResponse, AcpCancelSessionParams>({
    url: NodeIPCServerUrl.ACPCancelSession,
    method: 'post',
  }, { manual: true });

/* 响应 ACP 权限请求（手动触发） */
export const useRespondAcpPermission = () =>
  useRequest<AcpOperationResponse, AcpRespondPermissionParams>({
    url: NodeIPCServerUrl.ACPRespondPermission,
    method: 'post',
  }, { manual: true });
