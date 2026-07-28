// info ContextUsageSummary 样式定义 — 上下文用量汇总卡片
import styled from 'styled-components';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';

/** 汇总卡片容器 */
export const SummaryCard = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  margin: 4px 0;
  border-radius: 8px;
  border: 0.5px solid var(--border-color);
  background: var(--background-secondary);
  gap: 12px;
  flex-wrap: wrap;
`;

/** 汇总卡片容器 — 紧凑模式 */
export const SummaryCardCompact = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
`;

/** 统计项容器 */
export const StatItem = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: ${FontSize.XSmall};
  white-space: nowrap;
`;

/** 统计标签 */
export const StatLabel = styled.span`
  color: var(--text-desc);
  font-size: ${FontSize.XSmall};
`;

/** 统计值 */
export const StatValue = styled.span`
  color: var(--text-secondary);
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  font-variant-numeric: tabular-nums;
`;

/** 分隔符 */
export const StatSeparator = styled.span`
  color: var(--text-desc);
  font-size: ${FontSize.XSmall};
`;

/** 上下文窗口进度条容器 */
export const ProgressContainer = styled.div`
  width: 80px;
  height: 4px;
  border-radius: 2px;
  background: var(--border-color);
  overflow: hidden;
`;

/** 上下文窗口进度条填充 */
export const ProgressFill = styled.div<{ $percent: number }>`
  height: 100%;
  border-radius: 2px;
  width: ${({ $percent }) => Math.min($percent, 100)}%;
  background: ${({ $percent }) =>
    $percent >= 90
      ? 'var(--error)'
      : $percent >= 70
        ? 'var(--warning)'
        : 'var(--success)'};
  transition: width 0.3s ease;
`;

/** 上下文窗口进度标签 */
export const ProgressLabel = styled.span`
  font-size: ${FontSize.XSmall};
  color: var(--text-desc);
  font-variant-numeric: tabular-nums;
`;