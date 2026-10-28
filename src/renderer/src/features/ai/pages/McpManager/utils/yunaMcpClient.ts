// info yuna MCP 通道客户端：壳解析、列表拉取与操作结果归一
import { installPlatformYunaShell } from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import type { YunaMcpServerConfig, YunaMcpServerStatus } from './mcpShapeAdapter';

// info yuna 壳最小能力
export interface YunaShellLike {
  invoke: (channel: string, ...args: unknown[]) => Promise<unknown>;
}

// info 操作结果
export interface McpOperationResult {
  ok: boolean;
  error?: string;
}

// info 列表快照
export interface YunaMcpSnapshot {
  servers: YunaMcpServerConfig[];
  statuses: YunaMcpServerStatus[];
}

// info 操作回包（兼容宿主 data.ok 包装）
interface OperationResponse {
  ok?: boolean;
  error?: string;
  data?: { ok?: boolean; error?: string };
}

// info 读取 yuna 平台壳（缺失时安装）
export const resolveYunaShell = (): YunaShellLike | undefined => {
  if (typeof window === 'undefined') return undefined;
  if (!window.yunaShell) installPlatformYunaShell();
  return (window.yunaShell as YunaShellLike | undefined) ?? undefined;
};

// info 判断操作回包是否成功
const isOperationOk = (response: OperationResponse | null | undefined): boolean =>
  Boolean(response) && response?.ok !== false && response?.data?.ok !== false;

// info 读取操作错误文案
const readOperationError = (
  response: OperationResponse | null | undefined,
  fallback: string,
): string => response?.error ?? response?.data?.error ?? fallback;

// info 拉取列表与状态（失败返回 null）
export const fetchYunaMcpSnapshot = async (
  shell: YunaShellLike,
): Promise<YunaMcpSnapshot | null> => {
  try {
    const [serversResp, statusesResp] = (await Promise.all([
      shell.invoke('mcp:getServers'),
      shell.invoke('mcp:getStatuses'),
    ])) as [
      { ok?: boolean; servers?: YunaMcpServerConfig[] } | null | undefined,
      { ok?: boolean; statuses?: YunaMcpServerStatus[] } | null | undefined,
    ];
    if (
      !serversResp ||
      !statusesResp ||
      serversResp.ok === false ||
      statusesResp.ok === false
    ) {
      return null;
    }
    return {
      servers: Array.isArray(serversResp.servers) ? serversResp.servers : [],
      statuses: Array.isArray(statusesResp.statuses) ? statusesResp.statuses : [],
    };
  } catch {
    return null;
  }
};

// info 调用 MCP 通道并归一结果
export const invokeYunaMcp = async (
  channel: string,
  payload: unknown,
  fallback: string,
): Promise<McpOperationResult> => {
  const shell = resolveYunaShell();
  if (!shell) return { ok: false, error: 'yuna 壳不可用' };
  try {
    const response = (await shell.invoke(channel, payload)) as
      | OperationResponse
      | null
      | undefined;
    if (!isOperationOk(response)) {
      return { ok: false, error: readOperationError(response, fallback) };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err || fallback),
    };
  }
};
