/**
 * 下载中心样式组件。
 */
import styled from 'styled-components';
import { localLlmTheme as theme } from '../../theme/localLlmTheme';

// 徽标按钮外观
export const BadgeButton = styled.button<{ $active: boolean }>`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 10px;
  border-radius: 9999px;
  border: 1px solid ${({ $active }) => ($active ? theme.accent : theme.border)};
  background: ${({ $active }) => ($active ? theme.accentSoft : theme.panel)};
  color: ${theme.textPrimary};
  font-size: 12px;
  cursor: pointer;
  font-variant-numeric: tabular-nums;

  &:hover {
    background: ${theme.hover};
  }
`;

// 下载任务列表容器
export const TaskList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
  max-height: 420px;
  overflow-y: auto;
`;

// 单个下载任务卡
export const TaskCard = styled.section`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px 14px;
  border: 1px solid ${theme.borderSoft};
  border-radius: 16px;
  background: ${theme.overlay};
`;

// 标题与状态行
export const TaskHead = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;

  strong {
    font-size: 13.5px;
    color: ${theme.textPrimary};
    word-break: break-all;
  }
`;

// 次级信息行
export const TaskMeta = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
  font-size: 12px;
  color: ${theme.textMuted};
  font-variant-numeric: tabular-nums;
`;

// 操作按钮行
export const TaskActions = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
`;

// 进度轨道
export const ProgressTrack = styled.div`
  height: 6px;
  border-radius: 9999px;
  background: ${theme.hover};
  overflow: hidden;
`;

// 进度填充
export const ProgressFill = styled.div<{ $percent: number }>`
  height: 100%;
  width: ${({ $percent }) => Math.max(0, Math.min(100, $percent))}%;
  background: ${theme.accent};
  border-radius: 9999px;
  transition: width 0.2s ease;
`;

// 空态提示
export const EmptyNote = styled.p`
  margin: 0;
  padding: 18px 0;
  text-align: center;
  font-size: 13px;
  color: ${theme.textMuted};
`;
