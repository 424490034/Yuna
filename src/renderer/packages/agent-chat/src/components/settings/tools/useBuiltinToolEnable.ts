// info 按需内置工具启用状态（真实运行态 + 启停开关调用）
import { useCallback, useMemo, useState } from 'react';
import {
  useBuiltinMcpSetEnabled,
  useMcpServerList,
} from '../../../apis/builtinTools';
import { GITHUB_BUILTIN_ID } from '../../../hooks/builtinToolCards';

// info 按需启用内置 server 的 builtinId 清单（与卡片 enableSwitch 标记保持一致，含 filee 独立面板共用同一启停接口）
const ON_DEMAND_BUILTIN_IDS = [
  GITHUB_BUILTIN_ID,
  'builtin.video-vision',
  'builtin.feed-scroll',
  'builtin.filee',
] as const;

// info 启用开关状态与操作
export interface BuiltinToolEnableState {
  // info 各按需 builtinId 的真实启用态（connected 才视为已启用，缺省 false）
  enabledMap: Record<string, boolean>;
  // info 各按需 builtinId 的启停请求进行中标记
  togglingMap: Record<string, boolean>;
  // info 各按需 builtinId 最近一次启停失败的内联引导文案（成功后清空）
  errorMap: Record<string, string | null>;
  // info 切换指定 builtinId 启用状态
  toggle: (builtinId: string, enabled: boolean) => void;
  // info 清除指定 builtinId 的内联错误（切换卡片等场景）
  clearError: (builtinId: string) => void;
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
function extractRequestErrorMessage(
  error: unknown,
): string | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const response = (error as { response?: unknown }).response;
  if (!response || typeof response !== 'object') return undefined;
  const data = (response as { data?: unknown }).data;
  return pickBodyMessage(data);
}

// info 读取 MCP 列表真实运行态并提供按卡启停入口
export function useBuiltinToolEnable(
  t: (key: string) => string,
): BuiltinToolEnableState {
  // info MCP 列表（配置 + 运行时状态）
  const [listRes, refetchList] = useMcpServerList();
  // info 内置 server 启停请求
  const [, setEnabled] = useBuiltinMcpSetEnabled();
  // info 各按需 builtinId 启停请求进行中标记
  const [togglingMap, setTogglingMap] = useState<Record<string, boolean>>({});
  // info 各按需 builtinId 最近一次启停失败文案
  const [errorMap, setErrorMap] = useState<Record<string, string | null>>({});

  // info 按需内置 server 配置（builtinId 或 name 双通道匹配，历史行 builtinId 可能漂移）
  const onDemandServers = useMemo(
    () =>
      (listRes.data?.data.servers ?? []).filter(
        (server) =>
          (server.builtinId !== undefined && (ON_DEMAND_BUILTIN_IDS as readonly string[]).includes(server.builtinId)) ||
          ON_DEMAND_BUILTIN_IDS.some((id) => id === `builtin.${server.name}`),
      ),
    [listRes.data],
  );

  // info builtinId → 存量配置行 id（缺失时回退 builtinId 本身作为启停入参）
  const serverIdByBuiltinId = useMemo(() => {
    const map: Record<string, string> = {};
    for (const id of ON_DEMAND_BUILTIN_IDS) {
      const matched =
        onDemandServers.find((server) => server.builtinId === id) ??
        onDemandServers.find((server) => `builtin.${server.name}` === id);
      map[id] = matched?.id ?? id;
    }
    return map;
  }, [onDemandServers]);

  // info 各按需 builtinId 真实运行态（仅 connected 视为已启用）
  const enabledMap = useMemo(() => {
    const map: Record<string, boolean> = {};
    const runtimes = listRes.data?.data.runtimes ?? {};
    for (const id of ON_DEMAND_BUILTIN_IDS) {
      map[id] = runtimes[serverIdByBuiltinId[id]]?.status === 'connected';
    }
    return map;
  }, [listRes.data, serverIdByBuiltinId]);

  // info 切换指定 builtinId 启用状态：成功后刷新真实运行态并清空错误，失败仅保留内联文案
  // info 全局拦截器已弹出服务端文案，此处不再重复 toast
  const toggle = useCallback(
    (builtinId: string, enabled: boolean) => {
      const serverId = serverIdByBuiltinId[builtinId] ?? builtinId;
      setTogglingMap((prev) => ({ ...prev, [builtinId]: true }));
      setEnabled({ data: { serverId, enabled } })
        .then(() => {
          setErrorMap((prev) => ({ ...prev, [builtinId]: null }));
          refetchList();
        })
        .catch((error: unknown) => {
          // info 后端引导文案优先，缺失时回退 i18n 通用失败文案
          const fallback = enabled
            ? t('settings.builtinTools.enableFailed')
            : t('settings.builtinTools.disableFailed');
          const detail = extractRequestErrorMessage(error) ?? fallback;
          setErrorMap((prev) => ({ ...prev, [builtinId]: detail }));
        })
        .finally(() => {
          setTogglingMap((prev) => ({ ...prev, [builtinId]: false }));
        });
    },
    [refetchList, setEnabled, serverIdByBuiltinId, t],
  );

  // info 清除指定 builtinId 的内联错误
  const clearError = useCallback(
    (builtinId: string) => {
      setErrorMap((prev) => ({ ...prev, [builtinId]: null }));
    },
    [],
  );

  return {
    enabledMap,
    togglingMap,
    errorMap,
    toggle,
    clearError,
  };
}

