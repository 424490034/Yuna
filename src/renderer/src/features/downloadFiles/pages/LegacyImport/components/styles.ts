import styled from 'styled-components';
import { DownloaderTheme } from '../../../styles/tokens';

/** 区块容器 */
export const Section = styled.section`
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px;
  border: 1px solid var(--dl-border);
  border-radius: var(--dl-radius);
  background: var(--dl-card);
`;

/** 区块标题行 */
export const SectionTitleRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
`;

/** 区块标题 */
export const SectionTitle = styled.h2`
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.large};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  color: var(--dl-foreground);
`;

/** 辅助说明 */
export const Hint = styled.p`
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.6;
  color: var(--dl-muted-foreground);
`;

/** 路径输入行 */
export const PathRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

/** 路径输入框 */
export const PathInput = styled.input`
  flex: 1;
  min-width: 0;
  height: 34px;
  padding: 0 10px;
  border: 1px solid var(--dl-input);
  border-radius: 6px;
  background: var(--dl-background);
  color: var(--dl-foreground);
  font-size: ${DownloaderTheme.fontSize.form};
  outline: none;

  &:focus {
    border-color: var(--dl-ring);
    box-shadow: 0 0 0 2px var(--dl-focus-ring);
  }
`;

/** 来源列表 */
export const SourceList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

/** 来源行 */
export const SourceRow = styled.button<{ $active: boolean }>`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  padding: 8px 10px;
  border: 1px solid
    ${(props) => (props.$active ? 'var(--dl-ring)' : 'var(--dl-border)')};
  border-radius: 6px;
  background: ${(props) =>
    props.$active ? 'var(--dl-accent)' : 'transparent'};
  color: var(--dl-foreground);
  font-size: ${DownloaderTheme.fontSize.form};
  text-align: left;
  cursor: pointer;
  outline: none;

  &:hover {
    background: var(--dl-accent);
  }
`;

/** 来源路径文本 */
export const SourcePath = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.small};
`;

/** 任务列表 */
export const TaskList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 360px;
  overflow: auto;
  padding-right: 4px;
`;

/** 分组标题行 */
export const GroupRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 8px 6px;
  border-bottom: 1px solid var(--dl-border);
`;

/** 分组折叠按钮 */
export const GroupToggle = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--dl-muted-foreground);
  cursor: pointer;
  outline: none;

  &:hover {
    background: var(--dl-accent);
    color: var(--dl-foreground);
  }
`;

/** 分组名称 */
export const GroupName = styled.span`
  flex: 1;
  min-width: 0;
  font-size: ${DownloaderTheme.fontSize.form};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  color: var(--dl-foreground);
`;

/** 任务行 */
export const ItemRow = styled.label<{ $blocked: boolean }>`
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 8px;
  border-radius: 6px;
  cursor: ${(props) => (props.$blocked ? 'default' : 'pointer')};
  background: transparent;

  &:hover {
    background: var(--dl-accent);
  }
`;

/** 任务信息 */
export const ItemBody = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  flex: 1;
`;

/** 任务名称 */
export const ItemName = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: ${DownloaderTheme.fontSize.form};
  font-weight: ${DownloaderTheme.fontWeight.medium};
  color: var(--dl-foreground);
`;

/** 元信息行 */
export const MetaRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 元信息文本 */
export const MetaText = styled.span`
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 原因标签 */
export const ReasonTag = styled.span<{ $blocking: boolean }>`
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
  height: 20px;
  padding: 0 8px;
  border: 1px solid
    ${(props) =>
      props.$blocking ? 'var(--dl-destructive)' : 'var(--dl-border)'};
  border-radius: 999px;
  color: ${(props) =>
    props.$blocking ? 'var(--dl-destructive)' : 'var(--dl-muted-foreground)'};
  font-size: ${DownloaderTheme.fontSize.tiny};
  white-space: nowrap;
`;

/** 操作行 */
export const ActionRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
`;

/** 结果列表 */
export const ResultList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 300px;
  overflow: auto;
`;

/** 结果行 */
export const ResultRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px;
  border-radius: 6px;
  background: color-mix(in srgb, var(--dl-muted) 45%, transparent);
  font-size: ${DownloaderTheme.fontSize.small};
`;

/** 结果名称 */
export const ResultName = styled.span`
  min-width: 0;
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--dl-foreground);
`;

/** 结果状态 */
export const ResultStatus = styled.span<{ $tone: 'ok' | 'error' | 'muted' }>`
  flex-shrink: 0;
  color: ${(props) => {
    switch (props.$tone) {
      case 'ok':
        return 'var(--dl-foreground)';
      case 'error':
        return 'var(--dl-destructive)';
      default:
        return 'var(--dl-muted-foreground)';
    }
  }};
`;

/** 进度摘要 */
export const ProgressSummary = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: ${DownloaderTheme.fontSize.small};
  color: var(--dl-muted-foreground);
`;

/** 进度数值 */
export const ProgressValue = styled.span`
  font-variant-numeric: tabular-nums;
  color: var(--dl-foreground);
`;

/** 空态文本 */
export const EmptyText = styled.div`
  padding: 24px;
  text-align: center;
  font-size: ${DownloaderTheme.fontSize.small};
  color: var(--dl-muted-foreground);
`;
