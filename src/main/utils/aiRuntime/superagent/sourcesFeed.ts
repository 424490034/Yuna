// info 来源订阅源：把渠道记录汇总成视图所需的来源摘要，并按需刷新缓存
// info 视图层同步读取缓存；刷新由 HTTP 读取路由触发，避免同步路径做 I/O

import type { ViewHost } from './views';

/** 来源渠道的最小形状（渠道服务返回值的字段子集） */
export interface SourceChannel {
  /** 渠道 id */
  id: string;
  /** 渠道类型 */
  type: string;
  /** 展示名 */
  name?: string;
  /** 是否启用 */
  isActive?: boolean;
  /** 最近一次错误 */
  lastError?: string;
  /** 渠道配置（含白名单） */
  config?: Record<string, unknown>;
}

/** 来源摘要 */
export interface SourceSummary {
  /** 视图用来源列表 */
  sources: ViewHost['sources'];
  /** 是否至少一个启用来源配了白名单 */
  anyoneAllowed: boolean;
}

/**
 * 读渠道配置里的用户白名单。
 * @param channel 渠道记录
 * @returns 白名单（无配置时为空数组）
 */
export function allowedUserIdsOf(channel: SourceChannel): string[] {
  const raw = channel.config?.allowed_user_ids;
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.filter((item): item is string => typeof item === 'string' && item.trim() !== '');
}

/**
 * 汇总来源摘要：只统计启用项的白名单。
 * @param channels 渠道记录
 * @returns 摘要
 */
export function summarizeSources(channels: readonly SourceChannel[]): SourceSummary {
  const sources = channels.map((channel) => {
    const detail = typeof channel.lastError === 'string' ? channel.lastError.trim() : '';
    const enabled = channel.isActive === true;
    return {
      id: channel.id,
      title: channel.name || channel.id,
      enabled,
      state: (enabled ? (detail ? 'error' : 'ready') : 'starting') as 'ready' | 'error' | 'starting',
      ...(enabled && detail ? { detail } : {}),
    };
  });
  const anyoneAllowed = channels.some(
    (channel) => channel.isActive === true && allowedUserIdsOf(channel).length > 0,
  );
  return { sources, anyoneAllowed };
}

/** 来源订阅源 */
export interface SourcesFeed {
  /** 当前缓存的摘要（未刷新时为空来源、无白名单） */
  current(): SourceSummary;
  /** 重新加载来源摘要（并发调用合并为一次） */
  refresh(): Promise<SourceSummary>;
}

/** 订阅源依赖 */
export interface SourcesFeedDeps {
  /** 读取渠道记录（失败应由实现自行降级或抛出，此处统一捕获） */
  load: () => Promise<readonly SourceChannel[]>;
}

/**
 * 创建来源订阅源。
 * @param deps 依赖
 * @returns 订阅源
 */
export function createSourcesFeed(deps: SourcesFeedDeps): SourcesFeed {
  /** 当前摘要 */
  let cached: SourceSummary = { sources: [], anyoneAllowed: false };
  /** 在途刷新 */
  let inflight: Promise<SourceSummary> | undefined;

  const run = async (): Promise<SourceSummary> => {
    try {
      cached = summarizeSources(await deps.load());
    } catch {
      // info 读取失败时保留上一次成功的摘要：宁可显示旧数据，也不谎报「没有来源」
    }
    return cached;
  };

  return {
    current(): SourceSummary {
      return cached;
    },

    refresh(): Promise<SourceSummary> {
      if (!inflight) {
        inflight = run().finally(() => {
          inflight = undefined;
        });
      }
      return inflight;
    },
  };
}
