// info 按需内置工具启用状态（真实运行态 + 启停开关调用）
import { useCallback, useMemo, useState } from 'react';
import { message } from 'antd';
import {
  useBuiltinMcpSetEnabled,
  useMcpServerList,
} from '../../../apis/builtinTools';
import { GITHUB_BUILTIN_ID } from '../../../hooks/builtinToolCards';

// info 启用开关状态与操作
export interface BuiltinToolEnableState {
  // info GitHub CLI 是否处于真实已连接状态
  githubEnabled: boolean;
  // info 启停请求进行中
  githubToggling: boolean;
  // info 最近一次启停失败的后端引导文案（成功后清空）
  githubError: string | null;
  // info 切换 GitHub CLI 启用状态
  toggleGithub: (enabled: boolean) => void;
  // info 清除内联错误（切换卡片等场景）
  clearGithubError: () => void;
}

// info 从响应体提取后端错误文案（优先 message，其次 error）
function pickBodyMessage(body: unknown): string | undefined {
  if (!body || typeof body !== 'object') return undefined;
  const record = body as Record<string, unknown>;
  const messageText = record.message;
  if (typeof messageText === 'string' && messageText.trim()) {
    return messageText.trim();
  }
  const errorText = record.error;
  if (typeof errorText === 'string' && errorText.trim()) {
    return errorText.trim();
  }
  return undefined;
}

// info 从请求异常中提取后端返回的错误文案
export function extractRequestErrorMessage(
  error: unknown,
): string | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const response = (error as { response?: unknown }).response;
  if (!response || typeof response !== 'object') return undefined;
  const data = (response as { data?: unknown }).data;
  return pickBodyMessage(data);
}

// info 读取 MCP 列表真实运行态并提供启停入口
export function useBuiltinToolEnable(
  t: (key: string) => string,
): BuiltinToolEnableState {
  // info MCP 列表（配置 + 运行时状态）
  const [listRes, refetchList] = useMcpServerList();
  // info 内置 server 启停请求
  const [, setEnabled] = useBuiltinMcpSetEnabled();
  // info 启停请求进行中
  const [toggling, setToggling] = useState(false);
  // info 最近一次启停失败的后端引导文案
  const [errorText, setErrorText] = useState<string | null>(null);

  // info GitHub CLI server 配置（缺失时回退稳定 builtinId）
  const githubServer = useMemo(
    () =>
      listRes.data?.data.servers.find(
        (server) =>
          server.builtinId === GITHUB_BUILTIN_ID || server.name === 'github',
      ),
    [listRes.data],
  );

  // info GitHub CLI serverId
  const githubServerId = githubServer?.id ?? GITHUB_BUILTIN_ID;

  // info GitHub CLI 真实运行态（仅 connected 视为已启用）
  const githubEnabled = listRes.data?.data.runtimes[githubServerId]?.status === 'connected';

  // info 切换启用状态：成功后刷新真实运行态并清空错误，失败提示后端文案且保留原状态
  const toggleGithub = useCallback(
    (enabled: boolean) => {
      setToggling(true);
      setEnabled({ data: { serverId: githubServerId, enabled } })
        .then(() => {
          setErrorText(null);
          refetchList();
        })
        .catch((error: unknown) => {
          // info 后端引导文案优先，缺失时回退通用失败文案
          const fallback = enabled
            ? t('settings.builtinTools.enableFailed')
            : t('settings.builtinTools.disableFailed');
          const detail = extractRequestErrorMessage(error) ?? fallback;
          setErrorText(detail);
          message.error(detail);
        })
        .finally(() => {
          setToggling(false);
        });
    },
    [githubServerId, refetchList, setEnabled, t],
  );

  // info 清除内联错误
  const clearGithubError = useCallback(() => setErrorText(null), []);

  return {
    githubEnabled,
    githubToggling: toggling,
    githubError: errorText,
    toggleGithub,
    clearGithubError,
  };
}
