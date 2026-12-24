/**
 * 本地 LLM 管理页详情侧栏与数据展示共用的 styled-components。
 */
import styled from 'styled-components';
import { localLlmTheme as theme } from '../theme/localLlmTheme';

// 右侧固定详情列：纸面底色，内容以石板卡片呈现
export const DetailColumn = styled.aside`
  width: 420px;
  flex-shrink: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-left: 1px solid ${theme.border};
  background: ${theme.background};
  overflow-y: auto;
  scrollbar-width: thin;

  @media (max-width: 1080px) {
    width: 360px;
  }
`;

// 详情栏头部：pebble 大圆角卡（圆形图标 + 名称 + 关闭）
export const DetailHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 14px 16px 0;
  padding: 14px 16px;
  border: 1px solid ${theme.border};
  border-radius: 24px;
  background: ${theme.panel};
`;

// 详情头部圆形图标底座
export const DetailThumb = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  flex-shrink: 0;
  border: 1px solid ${theme.borderSoft};
  border-radius: 50%;
  background: ${theme.overlay};
  color: ${theme.accent};
  font-size: 19px;
`;

// 详情栏主体：卡片纵列
export const DetailBody = styled.div`
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 14px 16px 18px;
`;

// 局部区块：pebble 大圆角面板卡
export const SectionBlock = styled.section`
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px 18px;
  border: 1px solid ${theme.border};
  border-radius: 24px;
  background: ${theme.panel};
`;

// 区块标题：卡片大标题
export const SectionTitle = styled.h2`
  margin: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 19px;
  font-weight: 700;
  letter-spacing: -0.2px;
  line-height: 1.2;
  color: ${theme.textPrimary};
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

// 空状态容器；$card 时呈 pebble 居中卡片
export const EmptyState = styled.div<{ $card?: boolean }>`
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

  ${({ $card }) =>
    $card
      ? `margin: 14px 16px;
         border: 1px solid ${theme.border};
         border-radius: 24px;
         background: ${theme.panel};
         flex: none;
         min-height: 260px;`
      : ''}
`;

// 空状态标题
export const EmptyTitle = styled.p`
  margin: 0;
  font-size: var(--void-font-size-md);
  font-weight: var(--void-font-weight-medium);
  color: ${theme.textSecondary};
`;
