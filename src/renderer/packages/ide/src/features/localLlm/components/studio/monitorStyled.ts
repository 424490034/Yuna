/**
 * 监控页样式组件。
 */
import styled from 'styled-components';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';

// 页面容器
export const MonitorWrap = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 16px 24px 28px;
  scrollbar-width: thin;
`;

// 页头
export const MonitorHeader = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
`;

// 页头操作区
export const HeaderActions = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: var(--void-font-size-xs);
  color: ${theme.textMuted};
`;

// 面板卡
export const PanelCard = styled.section`
  border: 1px solid ${theme.border};
  border-radius: 24px;
  background: ${theme.panel};
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 10px;

  > strong {
    font-size: 15px;
    font-weight: 600;
    color: ${theme.textPrimary};
  }
`;

// 标题行
export const CardTitleRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;

  strong {
    font-size: 16px;
    font-weight: 600;
    color: ${theme.textPrimary};
  }

  span {
    font-size: 13px;
    color: ${theme.textSecondary};
    font-variant-numeric: tabular-nums;
  }
`;

// 三卡统计网格
export const StatGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
  gap: 14px;
`;

// 大数字
export const StatValue = styled.strong`
  font-size: 26px;
  font-weight: 700;
  color: ${theme.textPrimary};
  font-variant-numeric: tabular-nums;
`;

// 提示文案
export const CardHint = styled.p`
  margin: 0;
  font-size: 12.5px;
  line-height: 1.55;
  color: ${theme.textMuted};
`;

// 显卡块
export const GpuBlock = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

// 进度轨道
export const MeterTrack = styled.div`
  height: 8px;
  border-radius: 9999px;
  background: ${theme.overlay};
  overflow: hidden;
`;

// 进度填充
export const MeterFill = styled.div<{ $percent: number }>`
  height: 100%;
  width: ${({ $percent }) => Math.max(0, Math.min(100, $percent))}%;
  border-radius: 9999px;
  background: ${theme.accent};
  transition: width 0.2s ease;
`;

// 柱状图容器
// 曲线网格容器
export const CurveGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 14px;

  @media (max-width: 980px) {
    grid-template-columns: 1fr;
  }
`;

// 柱状图容器
export const BarChart = styled.div`
  display: flex;
  align-items: flex-end;
  gap: 6px;
  height: 96px;
  padding-top: 8px;
`;

// 单根柱
export const BarColumn = styled.div<{ $heightPercent: number }>`
  flex: 1;
  min-width: 6px;
  height: ${({ $heightPercent }) => Math.max(2, Math.min(100, $heightPercent))}%;
  border-radius: 6px 6px 2px 2px;
  background: ${theme.accent};
`;
