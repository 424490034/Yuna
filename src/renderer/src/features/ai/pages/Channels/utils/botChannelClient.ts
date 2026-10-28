// info Bots 渠道客户端：yuna 壳解析、设置读写、状态查询与运行时同步
import { installPlatformYunaShell } from '../../../../../../packages/ide/src/features/yuna/panelEntry';
import type { BotIntegrationConfig, BotStatusEntry, BotStatusItem } from './botChannelSource';

// info yuna 壳最小能力
export interface ChannelsShellLike {
  invoke: (channel: string, ...args: unknown[]) => Promise<unknown>;
  subscribeSettingsChanged?: (callback: (payload: { path?: string }) => void) => () => void;
}

// info 通用读取结果
export type BotFetchResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

// info 同步单项结果
export interface BotSyncResultItem {
  id: string;
  ok: boolean;
  error?: string;
}

// info 同步结果
export interface BotSyncOutcome {
  ok: boolean;
  results: BotSyncResultItem[];
  skipped: number;
  error?: string;
}

// info 判断普通对象
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// info 读取错误文案
function readError(value: Record<string, unknown> | null, fallback: string): string {
  return value && typeof value.error === 'string' ? value.error : fallback;
}

// info 解析 yuna 平台壳（缺失时安装平台桥）
export function resolveChannelsShell(): ChannelsShellLike | undefined {
  if (typeof window === 'undefined') {
    return undefined;
  }
  if (!window.yunaShell) {
    installPlatformYunaShell();
  }
  return (window.yunaShell as ChannelsShellLike | undefined) ?? undefined;
}

// info 读取 bots.integrations（服务失败显式返回错误）
export async function fetchBotIntegrations(
  shell: ChannelsShellLike,
): Promise<BotFetchResult<BotIntegrationConfig[]>> {
  try {
    const response = await shell.invoke('settings:get');
    if (!isRecord(response)) {
      return { ok: false, error: '设置服务不可用' };
    }
    if (response.ok === false) {
      return { ok: false, error: readError(response, '设置读取失败') };
    }
    const bots = isRecord(response.bots) ? response.bots : undefined;
    const raw = bots?.integrations;
    if (!Array.isArray(raw)) {
      return { ok: true, value: [] };
    }
    const integrations = raw
      .filter(isRecord)
      .map((item) => item as unknown as BotIntegrationConfig);
    return { ok: true, value: integrations };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

// info 写入 bots.integrations
export async function saveBotIntegrations(
  shell: ChannelsShellLike,
  integrations: BotIntegrationConfig[],
): Promise<{ ok: boolean; error?: string }> {
  try {
    const response = await shell.invoke('settings:set', {
      bots: { integrations },
    });
    if (isRecord(response) && response.ok === false) {
      return { ok: false, error: readError(response, '保存失败') };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

// info 查询 bot 运行状态
export async function fetchBotChannelStatuses(
  shell: ChannelsShellLike,
  items: BotStatusItem[],
): Promise<BotFetchResult<Record<string, BotStatusEntry>>> {
  try {
    const response = await shell.invoke('settings:botChannelStatus', { items });
    if (!isRecord(response)) {
      return { ok: false, error: '状态服务不可用' };
    }
    if (response.ok === false) {
      return { ok: false, error: readError(response, '状态读取失败') };
    }
    const statuses: Record<string, BotStatusEntry> = {};
    for (const item of Array.isArray(response.statuses) ? response.statuses : []) {
      if (!isRecord(item) || typeof item.id !== 'string') {
        continue;
      }
      const platform = items.find((entry) => entry.id === item.id)?.platform ?? '';
      const state =
        item.state === 'running' || item.state === 'stopped' || item.state === 'error'
          ? item.state
          : 'unknown';
      statuses[`${platform}:${item.id}`] = {
        state,
        ...(typeof item.errorSummary === 'string' ? { errorSummary: item.errorSummary } : {}),
      };
    }
    return { ok: true, value: statuses };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

// info 读取可绑定 Agent
export async function fetchBotAgents(
  shell: ChannelsShellLike,
): Promise<BotFetchResult<unknown>> {
  try {
    const response = await shell.invoke('settings:listBotAgents', {});
    if (!isRecord(response)) {
      return { ok: false, error: 'Agent 服务不可用' };
    }
    if (response.ok === false) {
      return { ok: false, error: readError(response, 'Agent 读取失败') };
    }
    return { ok: true, value: response };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

// info 同步 bots 配置到渠道运行时（connect/disconnect 由主进程桥接调用）
export async function syncBotChannels(
  shell: ChannelsShellLike,
  integrations: BotIntegrationConfig[],
): Promise<BotSyncOutcome> {
  try {
    const response = await shell.invoke('settings:syncBotChannels', { integrations });
    if (!isRecord(response)) {
      return { ok: false, results: [], skipped: 0, error: '同步服务不可用' };
    }
    if (response.ok === false) {
      return {
        ok: false,
        results: [],
        skipped: 0,
        error: readError(response, '同步失败'),
      };
    }
    const results: BotSyncResultItem[] = [];
    for (const item of Array.isArray(response.results) ? response.results : []) {
      if (!isRecord(item) || typeof item.id !== 'string') {
        continue;
      }
      results.push({
        id: item.id,
        ok: item.ok !== false,
        ...(typeof item.error === 'string' ? { error: item.error } : {}),
      });
    }
    return {
      ok: true,
      results,
      skipped: typeof response.skipped === 'number' ? response.skipped : 0,
    };
  } catch (err) {
    return {
      ok: false,
      results: [],
      skipped: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
