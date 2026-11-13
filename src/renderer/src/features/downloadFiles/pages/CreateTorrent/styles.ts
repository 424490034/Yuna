import styled from 'styled-components';
import { DownloaderTheme } from '../../styles/tokens';

/** 页面滚动主体 */
export const ScrollBody = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
  flex: 1;
  min-height: 0;
  padding: 4px 0 24px;
  overflow: auto;
`;

/** 区块卡片 */
export const Section = styled.section`
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px;
  border: 1px solid var(--dl-border);
  border-radius: ${DownloaderTheme.radius};
  background: var(--dl-card);
`;

/** 区块标题 */
export const SectionTitle = styled.h2`
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.body};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
`;

/** 字段容器 */
export const Field = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
`;

/** 字段标签 */
export const FieldLabel = styled.label`
  font-size: ${DownloaderTheme.fontSize.small};
  color: var(--dl-muted-foreground);
`;

/** 字段提示 */
export const FieldHint = styled.span`
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 双列行 */
export const Row = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 12px;

  @media (max-width: 640px) {
    grid-template-columns: minmax(0, 1fr);
  }
`;

/** 行内开关 */
export const SwitchRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 4px 0;
`;

/** 开关文案 */
export const SwitchText = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
`;

/** 来源卡片 */
export const SourceCard = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 12px;
  border: 1px solid var(--dl-border);
  border-radius: 8px;
  background: var(--dl-muted);
`;

/** 来源图标 */
export const SourceIcon = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  border-radius: 8px;
  background: var(--dl-background);
  color: var(--dl-foreground);
`;

/** 来源信息 */
export const SourceInfo = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
`;

/** 来源名称 */
export const SourceName = styled.span`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: ${DownloaderTheme.fontSize.form};
  font-weight: ${DownloaderTheme.fontWeight.medium};
`;

/** 来源路径 */
export const SourcePath = styled.span`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 按钮行 */
export const Actions = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
`;

/** 进度信息行 */
export const ProgressMeta = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: ${DownloaderTheme.fontSize.small};
  color: var(--dl-muted-foreground);
`;

/** 当前文件 */
export const CurrentFile = styled.span`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
`;

/** 结果网格 */
export const ResultGrid = styled.dl`
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 10px;
  margin: 0;

  @media (max-width: 720px) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
`;

/** 结果项 */
export const ResultItem = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
`;

/** 结果名称 */
export const ResultLabel = styled.dt`
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 结果值 */
export const ResultValue = styled.dd`
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: ${DownloaderTheme.fontSize.form};
  font-weight: ${DownloaderTheme.fontWeight.medium};
  font-variant-numeric: tabular-nums;
`;

/** 等宽信息块 */
export const CodeBlock = styled.code`
  display: block;
  min-width: 0;
  padding: 8px 10px;
  border: 1px solid var(--dl-border);
  border-radius: 6px;
  background: var(--dl-muted);
  overflow-wrap: anywhere;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.5;
`;

/** 错误提示 */
export const ErrorText = styled.p`
  margin: 0;
  padding: 8px 10px;
  border: 1px solid
    color-mix(in srgb, var(--dl-destructive) 40%, transparent);
  border-radius: 6px;
  background: color-mix(in srgb, var(--dl-destructive) 10%, transparent);
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.5;
`;

/** 保存结果 */
export const SaveResult = styled.p`
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.small};
  color: var(--dl-muted-foreground);
  overflow-wrap: anywhere;
`;
