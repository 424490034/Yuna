/**
 * 本地 LLM 管理页详情侧栏与数据展示共用的 styled-components。
 */
import styled from 'styled-components';
import { localLlmTheme as theme } from '../theme/localLlmTheme';

// 右侧固定详情列
export const DetailColumn = styled.aside`
  width: 400px;
  flex-shrink: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-left: 1px solid ${theme.border};
  background: ${theme.panel};

  @media (max-width: 1080px) {
    width: 340px;
  }
`;

// 详情栏头部
export const DetailHeader = styled.div`
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 16px 20px 12px;
  border-bottom: 1px solid ${theme.border};
`;

// 详情栏可滚动主体
export const DetailBody = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 16px 20px 20px;
`;

// 局部区块
export const SectionBlock = styled.section`
  display: flex;
  flex-direction: column;
  gap: 10px;
`;

// 区块标题：小号大字距引导语
export const SectionTitle = styled.h2`
  margin: 0;
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: var(--void-font-size-xs);
  font-weight: var(--void-font-weight-semibold);
  letter-spacing: 0.4px;
  text-transform: uppercase;
  line-height: 1.5;
  color: ${theme.textMuted};
`;

// 属性网格：双列信息格（每格上标签下数值）
export const InfoGrid = styled.dl`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
  gap: 10px 14px;
  margin: 0;
  font-size: var(--void-font-size-sm);
  line-height: 1.5;
`;

// 信息格：dt/dd 成对容器
export const InfoCell = styled.div`
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
`;

// 属性名
export const InfoLabel = styled.dt`
  color: ${theme.textMuted};
  font-size: var(--void-font-size-xs);
`;

// 属性值
export const InfoValue = styled.dd`
  margin: 0;
  color: ${theme.textPrimary};
  font-variant-numeric: tabular-nums;
  overflow-wrap: anywhere;
`;

// 标签行
export const ChipRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
`;

// 进度条轨道
export const MeterTrack = styled.div`
  height: 6px;
  overflow: hidden;
  border-radius: var(--void-pill);
  background: ${theme.overlay};
`;

// 进度条填充
export const MeterFill = styled.div<{
  $percent: number;
  $tone?: 'accent' | 'success' | 'warning' | 'danger';
}>`
  height: 100%;
  width: ${({ $percent }) => `${Math.min(100, Math.max(0, $percent))}%`};
  border-radius: inherit;
  background: ${({ $tone }) =>
    $tone === 'success'
      ? theme.success
      : $tone === 'warning'
        ? theme.warning
        : $tone === 'danger'
          ? theme.danger
          : theme.accent};
  transition: width 160ms ease;
`;

// 空状态容器
export const EmptyState = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 40px 20px;
  text-align: center;
  color: ${theme.textMuted};
  font-size: var(--void-font-size-sm);
`;

// 空状态标题
export const EmptyTitle = styled.p`
  margin: 0;
  font-size: var(--void-font-size-md);
  font-weight: var(--void-font-weight-medium);
  color: ${theme.textSecondary};
`;
