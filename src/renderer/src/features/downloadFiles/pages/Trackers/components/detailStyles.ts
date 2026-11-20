import styled from 'styled-components';
import { DownloaderTheme } from '../../../styles/tokens';

/** 来源行 */
export const SourceRow = styled.div`
  display: grid;
  grid-template-columns: 20px minmax(0, 1fr) auto;
  align-items: center;
  gap: 12px;
  min-height: 38px;
  padding: 8px 12px;
  border-bottom: 1px solid color-mix(in srgb, var(--dl-border) 60%, transparent);
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.5;

  &:last-child {
    border-bottom: none;
  }
`;

/** 来源标签 */
export const SourceLabel = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 来源编辑容器 */
export const SourceEditorBox = styled.div`
  border: 1px solid var(--dl-border);
  border-radius: 8px;
  max-height: 220px;
  overflow: auto;
  flex-shrink: 0;
`;

/** 来源行操作区 */
export const SourceActions = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 6px;
  min-width: 0;
`;

/** 删除来源确认文本 */
export const RemoveConfirmText = styled.p`
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.7;
  color: var(--dl-muted-foreground);
`;

/** 添加来源行 */
export const AddRow = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
`;

/** 详情区块 */
export const Section = styled.section`
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px;
  border: 1px solid var(--dl-border);
  border-radius: 8px;
`;

/** 区块标题 */
export const SectionTitle = styled.h3`
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  line-height: 1.4;
`;

/** Tracker 标签列表 */
export const Chips = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  max-height: 120px;
  overflow: auto;
`;

/** Tracker 标签 */
export const Chip = styled.span`
  padding: 4px 8px;
  border-radius: 4px;
  background: var(--dl-muted);
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.micro};
  line-height: 1.4;
  overflow-wrap: anywhere;
`;

/** 页脚 */
export const Footer = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.5;
  color: var(--dl-muted-foreground);
`;

/** 同步细节行 */
export const DetailRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  min-height: 40px;
  padding: 10px 14px;
  border-bottom: 1px solid color-mix(in srgb, var(--dl-border) 60%, transparent);
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.5;

  &:last-child {
    border-bottom: none;
  }
`;

/** 详情列表 */
export const DetailList = styled.div`
  border: 1px solid var(--dl-border);
  border-radius: 8px;
  max-height: 360px;
  overflow: auto;
`;

/** 详情说明 */
export const DetailDesc = styled.p`
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.6;
  color: var(--dl-muted-foreground);
`;

/** 垂直布局 */
export const Stack = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
`;

/** 紧凑垂直布局 */
export const StackTight = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
`;

/** 行内排列 */
export const Inline = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 8px;
`;

/** 可换行文本 */
export const WrapText = styled.span`
  min-width: 0;
  overflow-wrap: anywhere;
`;

/** 单行省略标题 */
export const EllipsisText = styled.span`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;
