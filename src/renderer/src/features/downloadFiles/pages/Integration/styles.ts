import styled from 'styled-components';
import { DownloaderTheme } from '../../styles/tokens';

/** 页面滚动容器 */
export const PageScroll = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
  flex: 1;
  min-height: 0;
  padding: 4px 0 16px;
  overflow: auto;
`;

/** 信息卡片 */
export const Card = styled.section`
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 16px;
  border: 1px solid var(--dl-border);
  border-radius: var(--dl-radius);
  background: var(--dl-card);
  color: var(--dl-foreground);
`;

/** 卡片头部 */
export const CardHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
`;

/** 卡片标题 */
export const CardTitle = styled.h2`
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.body};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
`;

/** 卡片描述 */
export const CardDescription = styled.p`
  margin: 0;
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.6;
`;

/** 信息行 */
export const InfoRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  min-height: 24px;
`;

/** 信息标签 */
export const Label = styled.span`
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.small};
  flex-shrink: 0;
`;

/** 信息值 */
export const Value = styled.span`
  min-width: 0;
  text-align: right;
  font-size: ${DownloaderTheme.fontSize.small};
  overflow-wrap: anywhere;
`;

/** 等宽文本 */
export const Mono = styled.span`
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
`;

/** 命令展示块 */
export const CodeBlock = styled.div`
  padding: 8px 10px;
  border: 1px solid var(--dl-border);
  border-radius: 8px;
  background: var(--dl-muted);
  color: var(--dl-foreground);
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.6;
  overflow-wrap: anywhere;
  user-select: text;
`;

/** 配对码展示 */
export const PairingCode = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 76px;
  border: 1px dashed var(--dl-border);
  border-radius: var(--dl-radius);
  background: var(--dl-muted);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: ${DownloaderTheme.fontSize.panel};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  letter-spacing: 0.22em;
  user-select: text;
`;

/** 状态徽标 */
export const StatusBadge = styled.span<{
  $tone: 'ok' | 'warn' | 'error' | 'muted';
}>`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 22px;
  padding: 0 8px;
  border-radius: 999px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  font-weight: ${DownloaderTheme.fontWeight.medium};
  background: color-mix(
    in srgb,
    ${(props) =>
        props.$tone === 'ok'
          ? 'var(--dl-chart-1)'
          : props.$tone === 'warn'
            ? 'var(--dl-chart-2)'
            : props.$tone === 'error'
              ? 'var(--dl-destructive)'
              : 'var(--dl-muted-foreground)'}
      16%,
    transparent
  );
  color: ${(props) =>
    props.$tone === 'ok'
      ? 'var(--dl-chart-1)'
      : props.$tone === 'warn'
        ? 'var(--dl-chart-2)'
        : props.$tone === 'error'
          ? 'var(--dl-destructive)'
          : 'var(--dl-muted-foreground)'};
`;

/** 操作区 */
export const Actions = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
`;

/** 客户端列表 */
export const ClientList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

/** 客户端行 */
export const ClientRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  border: 1px solid var(--dl-border);
  border-radius: 8px;
  background: var(--dl-background);
`;

/** 客户端信息 */
export const ClientMeta = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
`;

/** 客户端名称 */
export const ClientName = styled.span`
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  overflow-wrap: anywhere;
`;

/** 客户端说明 */
export const ClientDetail = styled.span`
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.tiny};
  overflow-wrap: anywhere;
`;

/** 空状态 */
export const EmptyState = styled.div`
  padding: 20px;
  border: 1px dashed var(--dl-border);
  border-radius: 8px;
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.small};
  text-align: center;
`;

/** 提示文本 */
export const Hint = styled.p<{ $error?: boolean }>`
  margin: 0;
  min-height: 18px;
  color: ${(props) =>
    props.$error ? 'var(--dl-destructive)' : 'var(--dl-muted-foreground)'};
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.5;
`;

/** 步骤列表 */
export const Steps = styled.ol`
  margin: 0;
  padding-left: 18px;
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.8;
`;

/** 扩展标识输入网格 */
export const FieldGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: 8px;
`;

/** 扩展标识字段 */
export const Field = styled.label`
  display: flex;
  flex-direction: column;
  gap: 4px;
`;

/** 扩展标识标签 */
export const FieldLabel = styled.span`
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.tiny};
`;

/** 扩展标识输入框 */
export const FieldInput = styled.input`
  height: 30px;
  padding: 0 8px;
  border: 1px solid var(--dl-border);
  border-radius: 6px;
  background: var(--dl-background);
  color: var(--dl-foreground);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: ${DownloaderTheme.fontSize.small};

  &:focus {
    outline: none;
    border-color: var(--dl-chart-1);
  }
`;

/** 撤销确认文本 */
export const DialogText = styled.p`
  margin: 0 0 8px;
  color: var(--dl-foreground);
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.6;
`;
