/**
 * useBotChannelStatus — Bots 面板运行状态拉取
 * 数据源：settings:botChannelStatus RPC（面板打开与同步完成后各拉一次，不做实时轮询）
 */
import { useCallback, useEffect, useState } from 'react';

/**
 * 状态徽标四态
 *
 * 绑定 Agent 与绑定模型均为可选项，未绑定时回落到渠道默认人设与全局默认模型，
 * 不影响机器人可用性，故不设「未绑定」态（在线即为 running）。
 */
export type BotChannelState = 'running' | 'stopped' | 'error' | 'unknown';

/** 状态查询入参项 */
export type BotChannelStatusItem = {
  /** bot id（BotIntegrationConfig.id） */
  id: string;
  /** 平台（决定关联键 channelType） */
  platform: string;
};

/** 状态查询响应项 */
type StatusRespItem = {
  id: string;
  state: BotChannelState;
  errorSummary?: string;
};

/**
 * useBotChannelStatus — 拉取各 bot 的适配器运行状态
 * @param shell invoke 句柄（浏览器 mock 或平台 shell）
 * @param items 当前面板机器人清单（id+platform）
 */
export function useBotChannelStatus(
  shell: NonNullable<Window['yunaShell']> | undefined,
  items: BotChannelStatusItem[],
): { statuses: Record<string, { state: BotChannelState; errorSummary?: string }>; refresh: () => void } {
  const [statuses, setStatuses] = useState<Record<string, { state: BotChannelState; errorSummary?: string }>>({});
  // info 刷新序号：refresh() 递增触发重拉（幂等可重入）
  const [tick, setTick] = useState(0);

  const refresh = useCallback(() => {
    setTick((t) => t + 1);
  }, []);

  useEffect(() => {
    // info 无 shell 或清单为空：仅在有残留状态时清理一次（避免每轮 setState 新对象导致死循环）
    if (!shell || items.length === 0) {
      setStatuses((prev) => (Object.keys(prev).length > 0 ? {} : prev));
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const r = (await shell.invoke('settings:botChannelStatus', { items })) as {
          ok?: boolean;
          statuses?: StatusRespItem[];
        };
        if (cancelled) {
          return;
        }
        const next: Record<string, { state: BotChannelState; errorSummary?: string }> = {};
        // info 响应缺项归一为 unknown（徽标灰态兜底）
        for (const item of items) {
          next[item.id] = { state: 'unknown' };
        }
        for (const s of r?.statuses ?? []) {
          if (typeof s?.id === 'string') {
            next[s.id] = { state: s.state ?? 'unknown', errorSummary: s.errorSummary };
          }
        }
        setStatuses(next);
      } catch {
        // info 拉取失败静默降级为全部 unknown，面板功能不受影响
        if (!cancelled) {
          const failed: Record<string, { state: BotChannelState; errorSummary?: string }> = {};
          for (const item of items) {
            failed[item.id] = { state: 'unknown' };
          }
          setStatuses(failed);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [shell, tick, items]);

  return { statuses, refresh };
}
