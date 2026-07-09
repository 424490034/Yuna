// info SWR 全局配置 — stale-while-revalidate 策略
// info 对标 cherry-studio，统一管理 SWR 的全局行为
// info SWRConfig 应在 App 根部挂载，确保所有 useSWR 共享配置

import type { SWRConfiguration } from 'swr';

// info SWR 全局默认配置
export const swrConfig: SWRConfiguration = {
  // info 去重间隔：2s 内相同 key 的请求合并为一次
  dedupingInterval: 2000,

  // info 窗口聚焦时刷新
  revalidateOnFocus: true,

  // info 聚焦节流间隔（5s 内最多触发一次聚焦刷新）
  focusThrottleInterval: 5000,

  // info 网络恢复时刷新
  revalidateOnReconnect: true,

  // info 错误重试次数
  errorRetryCount: 3,

  // info 错误重试间隔（指数退避基数）
  errorRetryInterval: 5000,

  // info 保持上一次数据直到新数据到达（避免加载闪烁）
  keepPreviousData: true,

  // info 不自动重新验证陈旧数据（手动 mutate 触发）
  revalidateIfStale: false,

  // info 挂载时不立即验证已有缓存数据
  revalidateOnMount: true,
};