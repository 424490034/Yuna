// info ContextUsageSummary 组件 — 上下文用量汇总展示
// info 展示当前会话的总 token 用量、消息数、上下文窗口使用率

import React, { useMemo } from 'react';
import { calculateContextUsage } from './contextUsageSummaryService';
import type { ContextUsageSummaryProps } from './ContextUsageSummary.types';
import {
  SummaryCard,
  SummaryCardCompact,
  StatItem,
  StatLabel,
  StatValue,
  StatSeparator,
  ProgressContainer,
  ProgressFill,
  ProgressLabel,
} from './ContextUsageSummary.styles';

/** 格式化数字 — 大数字显示为 K/M 单位 */
function formatNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

/** 格式化成本 — 保留 4 位小数 */
function formatCost(cost: number): string {
  if (cost < 0.0001) return '<$0.0001';
  return `$${cost.toFixed(4)}`;
}

/** ContextUsageSummary 组件 — 展示上下文用量汇总 */
export const ContextUsageSummary: React.FC<ContextUsageSummaryProps> = ({
  messages,
  contextWindowSize = 128_000,
  compact = false,
}) => {
  // info 计算汇总数据
  const summary = useMemo(
    () => calculateContextUsage(messages, contextWindowSize),
    [messages, contextWindowSize],
  );

  // info 无消息时不渲染
  if (summary.messageCount === 0) return null;

  // info 紧凑模式 — 行内展示
  if (compact) {
    return (
      <SummaryCardCompact aria-label="上下文用量汇总">
        <StatItem>
          <StatLabel>消息</StatLabel>
          <StatValue>{summary.messageCount}</StatValue>
        </StatItem>
        <StatSeparator>·</StatSeparator>
        <StatItem>
          <StatLabel>输入</StatLabel>
          <StatValue>{formatNumber(summary.totalInputTokens)}</StatValue>
        </StatItem>
        <StatSeparator>·</StatSeparator>
        <StatItem>
          <StatLabel>输出</StatLabel>
          <StatValue>{formatNumber(summary.totalOutputTokens)}</StatValue>
        </StatItem>
        <StatSeparator>·</StatSeparator>
        <StatItem>
          <StatLabel>总计</StatLabel>
          <StatValue>{formatNumber(summary.totalTokens)}</StatValue>
        </StatItem>
        {summary.totalCacheTokens !== undefined && (
          <>
            <StatSeparator>·</StatSeparator>
            <StatItem>
              <StatLabel>缓存</StatLabel>
              <StatValue>{formatNumber(summary.totalCacheTokens)}</StatValue>
            </StatItem>
          </>
        )}
        <StatSeparator>·</StatSeparator>
        <StatItem>
          <ProgressContainer>
            <ProgressFill $percent={summary.contextWindowPercent} />
          </ProgressContainer>
          <ProgressLabel>{summary.contextWindowPercent}%</ProgressLabel>
        </StatItem>
      </SummaryCardCompact>
    );
  }

  // info 默认模式 — 卡片展示
  return (
    <SummaryCard aria-label="上下文用量汇总">
      <StatItem>
        <StatLabel>消息</StatLabel>
        <StatValue>{summary.messageCount}</StatValue>
      </StatItem>
      <StatItem>
        <StatLabel>输入</StatLabel>
        <StatValue>{formatNumber(summary.totalInputTokens)}</StatValue>
      </StatItem>
      <StatItem>
        <StatLabel>输出</StatLabel>
        <StatValue>{formatNumber(summary.totalOutputTokens)}</StatValue>
      </StatItem>
      <StatItem>
        <StatLabel>总计</StatLabel>
        <StatValue>{formatNumber(summary.totalTokens)}</StatValue>
      </StatItem>
      {summary.totalCacheTokens !== undefined && (
        <StatItem>
          <StatLabel>缓存</StatLabel>
          <StatValue>{formatNumber(summary.totalCacheTokens)}</StatValue>
        </StatItem>
      )}
      {summary.totalEstimatedCost !== undefined && (
        <StatItem>
          <StatLabel>成本</StatLabel>
          <StatValue>{formatCost(summary.totalEstimatedCost)}</StatValue>
        </StatItem>
      )}
      <StatItem>
        <ProgressContainer>
          <ProgressFill $percent={summary.contextWindowPercent} />
        </ProgressContainer>
        <ProgressLabel>
          {summary.contextWindowPercent}% ({formatNumber(summary.totalTokens)} / {formatNumber(contextWindowSize)})
        </ProgressLabel>
      </StatItem>
    </SummaryCard>
  );
};