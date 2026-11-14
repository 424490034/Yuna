import styled, { keyframes } from 'styled-components';
import { FileVideo } from 'lucide-react';
import { DownloaderTheme } from '../../../styles/tokens';

/** 面板容器 */
export const Panel = styled.section`
  flex-shrink: 0;
  margin-bottom: 8px;
  border: 1px solid var(--dl-border);
  border-radius: 6px;
  background: var(--dl-card);
  overflow: hidden;
`;

/** 面板头部 */
export const PanelHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--dl-border);
`;

/** 面板标题 */
export const PanelTitle = styled.h2`
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  color: var(--dl-foreground);
`;

/** 任务计数 */
export const TaskCount = styled.span`
  margin-left: 6px;
  font-weight: ${DownloaderTheme.fontWeight.regular};
  color: var(--dl-muted-foreground);
`;

/** 任务列表 */
export const TaskList = styled.div`
  display: flex;
  flex-direction: column;
  max-height: 208px;
  overflow-y: auto;
`;

/** 单条任务 */
export const TaskRow = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  border-bottom: 1px solid var(--dl-border);

  &:last-child {
    border-bottom: none;
  }
`;

/** 文件图标 */
export const FileIcon = styled(FileVideo)`
  width: 18px;
  height: 18px;
  flex-shrink: 0;
  color: var(--dl-muted-foreground);
`;

/** 文本区域 */
export const Body = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  flex: 1;
`;

/** 文件标题行 */
export const TitleRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
`;

/** 文件名 */
export const Filename = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.medium};
  color: var(--dl-foreground);
`;

/** 类型标签 */
export const KindBadge = styled.span`
  flex-shrink: 0;
  padding: 1px 6px;
  border-radius: 4px;
  border: 1px solid var(--dl-border);
  font-size: ${DownloaderTheme.fontSize.micro};
  color: var(--dl-muted-foreground);
`;

/** 状态文本 */
export const StatusText = styled.span<{ $tone: string }>`
  flex-shrink: 0;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: ${(props) => props.$tone};
`;

/** 元信息 */
export const Meta = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
  font-variant-numeric: tabular-nums;
`;

/** 输出路径 */
export const OutputPath = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 错误条 */
export const ErrorBar = styled.div`
  padding: 6px 12px;
  border-top: 1px solid var(--dl-border);
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-destructive);
`;

/** 错误文本 */
export const ErrorText = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dl-destructive);
`;

/** 进度轨道 */
export const ProgressTrack = styled.div`
  position: relative;
  flex-shrink: 0;
  width: 120px;
  height: 4px;
  border-radius: 999px;
  background: var(--dl-muted);
  overflow: hidden;
`;

/** 进度填充 */
export const ProgressFill = styled.div<{ $percent: number }>`
  height: 100%;
  border-radius: 999px;
  background: var(--dl-primary);
  width: ${(props) => `${Math.max(0, Math.min(100, props.$percent))}%`};
  transition: width 160ms ease;
`;

/** 不确定进度动画 */
const indeterminate = keyframes`
  0% {
    transform: translateX(-100%);
  }
  100% {
    transform: translateX(260%);
  }
`;

/** 不确定进度条 */
export const ProgressPulse = styled.div`
  width: 40%;
  height: 100%;
  border-radius: 999px;
  background: var(--dl-primary);
  opacity: 0.6;
  animation: ${indeterminate} 1.2s ease-in-out infinite;
`;

/** 操作区 */
export const Actions = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
`;
