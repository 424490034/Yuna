import styled from 'styled-components';
import { DownloaderTheme } from '../../styles/tokens';

/** 对话框头部 */
export const Head = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 52px;
  padding: 0 16px 0 20px;
  border-bottom: 1px solid var(--dl-border);
`;

/** 标题 */
export const Title = styled.div`
  font-size: ${DownloaderTheme.fontSize.form};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
`;

/** 关闭按钮 */
export const CloseButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--dl-muted-foreground);
  cursor: pointer;

  &:hover:not(:disabled) {
    background: var(--dl-accent);
    color: var(--dl-foreground);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  & > svg {
    width: 16px;
    height: 16px;
  }
`;

/** 对话框主体 */
export const Body = styled.div<{ $window?: boolean }>`
  display: flex;
  flex-direction: column;
  gap: 16px;
  max-height: ${(props) => (props.$window ? 'none' : '460px')};
  flex: ${(props) => (props.$window ? '1 1 auto' : '0 1 auto')};
  min-height: 0;
  padding: 20px;
  overflow: auto;
`;

/** 独立窗口内容面板 */
export const WindowPanel = styled.div`
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  background: var(--dl-background);
  color: var(--dl-foreground);
`;

/** 底部 */
export const Footer = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 16px 20px;
  border-top: 1px solid var(--dl-border);
`;

/** 底部按钮组 */
export const FooterActions = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
`;

/** 提示 */
export const Hint = styled.span`
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 高级开关 */
export const AdvancedToggle = styled.button`
  align-self: flex-start;
  padding: 2px 0;
  border: none;
  background: transparent;
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.6;
  cursor: pointer;

  &:hover {
    color: var(--dl-foreground);
  }
`;

/** 文件选择区 */
export const FilePicker = styled.label`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  height: 170px;
  border: 2px dashed var(--dl-border);
  border-radius: 10px;
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.body};
  cursor: pointer;

  &:hover {
    border-color: var(--dl-focus-ring);
  }

  & > svg {
    width: 24px;
    height: 24px;
  }
`;

/** 隐藏输入 */
export const HiddenInput = styled.input`
  display: none;
`;

/** 种子列表 */
export const TorrentList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
`;

/** 种子条目 */
export const TorrentEntryCard = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

/** 种子条目头部 */
export const TorrentEntryHead = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
`;

/** 种子文件名 */
export const TorrentEntryName = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.medium};
`;

/** 移除种子按钮 */
export const RemoveTorrentButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  flex-shrink: 0;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--dl-destructive);
  cursor: pointer;

  &:hover {
    background: color-mix(in srgb, var(--dl-destructive) 10%, transparent);
  }

  & > svg {
    width: 14px;
    height: 14px;
  }
`;

/** 表单字段 */
export const Field = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

/** 字段标签 */
export const FieldLabel = styled.span`
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.5;
  color: var(--dl-muted-foreground);
`;

/** 诊断容器 */
export const DiagnosticPanel = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid var(--dl-border);
  border-radius: 8px;
  background: color-mix(in srgb, var(--dl-muted) 40%, transparent);
`;

/** 统计行 */
export const DiagnosticSummary = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.5;
  color: var(--dl-muted-foreground);
`;

/** 单条诊断 */
export const DiagnosticRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
`;

/** 诊断行号 */
export const DiagnosticLine = styled.span`
  flex-shrink: 0;
  font-size: ${DownloaderTheme.fontSize.tiny};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  color: var(--dl-destructive);
`;

/** 诊断原因 */
export const DiagnosticReason = styled.span`
  flex: 1;
  min-width: 0;
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.6;
  color: var(--dl-foreground);
`;

/** 剪贴板自动填充开关行 */
export const ClipboardRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 10px 12px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--dl-muted) 45%, transparent);
`;

/** 剪贴板自动填充标签 */
export const ClipboardLabel = styled.label`
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.5;
  color: var(--dl-muted-foreground);
  cursor: pointer;
`;

/** 提交错误提示 */
export const SubmissionError = styled.div`
  padding: 10px 12px;
  border: 1px solid color-mix(in srgb, var(--dl-destructive) 45%, transparent);
  border-radius: 8px;
  background: color-mix(in srgb, var(--dl-destructive) 8%, transparent);
  color: var(--dl-destructive);
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.6;
  white-space: pre-wrap;
`;

/** 冲突对话框正文 */
export const ConflictBody = styled.div`
  display: flex;
  flex-direction: column;
  gap: 12px;
`;

/** 冲突序号 */
export const ConflictPosition = styled.span`
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 冲突原因 */
export const ConflictReason = styled.p`
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.body};
  line-height: 1.6;
  color: var(--dl-foreground);
`;

/** 冲突任务信息 */
export const ConflictMeta = styled.span`
  font-size: ${DownloaderTheme.fontSize.small};
  color: var(--dl-muted-foreground);
  word-break: break-all;
`;

/** 冲突操作区 */
export const ConflictActions = styled.div`
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 10px;
`;

/** 对话框说明文本 */
export const DialogText = styled.p`
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.body};
  line-height: 1.6;
  color: var(--dl-foreground);
`;

/** 修正预览 */
export const DiagnosticPreview = styled.code`
  display: block;
  width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: ${DownloaderTheme.fontSize.micro};
  line-height: 1.6;
  color: var(--dl-muted-foreground);
`;

/** 直链预检面板 */
export const PreflightPanel = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid var(--dl-border);
  border-radius: 8px;
  background: color-mix(in srgb, var(--dl-muted) 35%, transparent);
`;

/** 单条预检卡片 */
export const PreflightCard = styled.div<{ $dimmed?: boolean }>`
  display: flex;
  flex-direction: column;
  gap: 8px;
  opacity: ${(props) => (props.$dimmed ? 0.6 : 1)};
`;

/** 预检卡片头部 */
export const PreflightHeader = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.5;
  color: var(--dl-muted-foreground);
`;

/** 预检行号 */
export const PreflightLine = styled.span`
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  color: var(--dl-foreground);
`;

/** 预检元信息行 */
export const PreflightMetaRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.5;
  color: var(--dl-muted-foreground);
`;

/** 预检元信息 */
export const PreflightMeta = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 预检来源文件名 */
export const PreflightSource = styled.code`
  display: block;
  width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: ${DownloaderTheme.fontSize.micro};
  color: var(--dl-muted-foreground);
`;

/** 预检文件名字段 */
export const PreflightField = styled.label`
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.5;
  color: var(--dl-muted-foreground);
`;

/** 预检文件名输入 */
export const PreflightInput = styled.input`
  width: 100%;
  height: 32px;
  padding: 0 10px;
  border: 1px solid var(--dl-input);
  border-radius: 8px;
  background: transparent;
  color: var(--dl-foreground);
  font-size: ${DownloaderTheme.fontSize.small};

  &:focus {
    outline: none;
    box-shadow: 0 0 0 2px var(--dl-focus-ring);
  }
`;

/** 冲突提示 */
export const PreflightConflict = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid color-mix(in srgb, var(--dl-destructive) 45%, transparent);
  border-radius: 8px;
  background: color-mix(in srgb, var(--dl-destructive) 8%, transparent);
`;

/** 冲突说明 */
export const PreflightConflictText = styled.span`
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.6;
  color: var(--dl-destructive);
  word-break: break-all;
`;

/** 冲突操作区 */
export const PreflightActions = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
`;
