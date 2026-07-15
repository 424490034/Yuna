// info TokenMetrics 组件 - Token 完整指标展示（输入/输出/总Token/tokens/s/缓存命中率）
import React, { useMemo } from 'react';
// 类型定义
import type { TokenMetricsProps } from './TokenMetrics.types';
// 样式组件
import {
  MetricsContainer,
  MetricItem,
  MetricLabel,
  MetricValue,
  MetricSeparator,
} from './TokenMetrics.styles';

/** TokenMetrics 组件 - 紧凑展示 Token 指标，适合放在 Bubble header */
export const TokenMetrics: React.FC<TokenMetricsProps> = ({ stats, tokenUsage }) => {
  // info 输入 token 数 - 优先 stats，其次 tokenUsage
  const inputTokens = useMemo(() => {
    return stats?.inputTokens ?? tokenUsage?.inputTokens ?? 0;
  }, [stats, tokenUsage]);

  // info 输出 token 数 - 优先 stats，其次 tokenUsage
  const outputTokens = useMemo(() => {
    return stats?.outputTokens ?? tokenUsage?.outputTokens ?? 0;
  }, [stats, tokenUsage]);

  // info 总 token 数 - 优先 tokenUsage.totalTokens，其次 stats 求和
  const totalTokens = useMemo(() => {
    if (tokenUsage?.totalTokens !== undefined) return tokenUsage.totalTokens;
    return inputTokens + outputTokens;
  }, [tokenUsage, inputTokens, outputTokens]);

  // info tokens/s 计算逻辑 - 需要有效 outputTokens 和非零 durationMs
  const tokensPerSecond = useMemo(() => {
    if (!stats?.durationMs || stats.durationMs <= 0) return null;
    return (outputTokens / (stats.durationMs / 1000)).toFixed(1);
  }, [stats, outputTokens]);

  // info 缓存命中率 - 需要有效 cacheTokens 和非零 inputTokens
  const cacheHitRate = useMemo(() => {
    if (stats?.cacheTokens === undefined || inputTokens <= 0) return null;
    return Math.round((stats.cacheTokens / inputTokens) * 100);
  }, [stats, inputTokens]);

  // info TTFT（首 token 时间）格式化 - >=1000ms 显示为秒，否则显示毫秒
  const ttftDisplay = useMemo(() => {
    if (stats?.ttftMs === undefined || stats.ttftMs <= 0) return null;
    if (stats.ttftMs >= 1000) {
      return `${(stats.ttftMs / 1000).toFixed(1)}s`;
    }
    return `${Math.round(stats.ttftMs)}ms`;
  }, [stats]);

  // info 估算成本格式化 - 统一保留 4 位小数
  const estimatedCostDisplay = useMemo(() => {
    if (stats?.estimatedCost === undefined || stats.estimatedCost <= 0) return null;
    return `$${stats.estimatedCost.toFixed(4)}`;
  }, [stats]);

  // info 无任何数据时不渲染
  if (!stats && !tokenUsage) {
    return null;
  }

  return (
    <MetricsContainer aria-label="Token 用量指标">
      {/* 输入 token */}
      <MetricItem>
        <MetricLabel>输入</MetricLabel>
        <MetricValue>{inputTokens}</MetricValue>
      </MetricItem>

      <MetricSeparator>·</MetricSeparator>

      {/* 输出 token */}
      <MetricItem>
        <MetricLabel>输出</MetricLabel>
        <MetricValue>{outputTokens}</MetricValue>
      </MetricItem>

      <MetricSeparator>·</MetricSeparator>

      {/* 总 token */}
      <MetricItem>
        <MetricLabel>总计</MetricLabel>
        <MetricValue>{totalTokens}</MetricValue>
      </MetricItem>

      {/* tokens/s 速率 */}
      {tokensPerSecond !== null && (
        <>
          <MetricSeparator>·</MetricSeparator>
          <MetricItem>
            <MetricValue>{tokensPerSecond}</MetricValue>
            <MetricLabel>t/s</MetricLabel>
          </MetricItem>
        </>
      )}

      {/* 缓存命中率 */}
      {cacheHitRate !== null && (
        <>
          <MetricSeparator>·</MetricSeparator>
          <MetricItem>
            <MetricLabel>缓存</MetricLabel>
            <MetricValue>{cacheHitRate}%</MetricValue>
          </MetricItem>
        </>
      )}

      {/* TTFT 首 token 时间 */}
      {ttftDisplay !== null && (
        <>
          <MetricSeparator>·</MetricSeparator>
          <MetricItem>
            <MetricLabel>TTFT</MetricLabel>
            <MetricValue>{ttftDisplay}</MetricValue>
          </MetricItem>
        </>
      )}

      {/* 估算成本 */}
      {estimatedCostDisplay !== null && (
        <>
          <MetricSeparator>·</MetricSeparator>
          <MetricItem>
            <MetricValue>{estimatedCostDisplay}</MetricValue>
          </MetricItem>
        </>
      )}
    </MetricsContainer>
  );
};
