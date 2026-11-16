import styled from 'styled-components';
import { DownloaderTheme } from '../../styles/tokens';

/** 引导页面根元素 */
export const Surface = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  padding: 24px;
  overflow: auto;
  background: var(--dl-background);
  color: var(--dl-foreground);
  font-family: 'Inter Variable', -apple-system, BlinkMacSystemFont, 'Segoe UI',
    'Microsoft YaHei UI', Roboto, Helvetica, Arial, sans-serif;
  font-size: ${DownloaderTheme.fontSize.body};
`;

/** 引导卡片 */
export const Card = styled.section`
  display: flex;
  flex-direction: column;
  gap: 16px;
  width: min(680px, 100%);
  margin: auto;
  padding: 28px;
  border: 1px solid var(--dl-border);
  border-radius: var(--dl-tile-radius);
  background: var(--dl-card);
  color: var(--dl-card-foreground);
  box-shadow: 0 18px 48px
    color-mix(in srgb, var(--dl-foreground) 12%, transparent);
`;

/** 卡片头部 */
export const Header = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
`;

/** 步骤提示 */
export const StepLabel = styled.span`
  font-size: ${DownloaderTheme.fontSize.tiny};
  font-weight: ${DownloaderTheme.fontWeight.medium};
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--dl-muted-foreground);
`;

/** 卡片标题 */
export const Title = styled.h1`
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.title};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  line-height: 1.35;
  color: var(--dl-foreground);
`;

/** 卡片说明 */
export const Description = styled.p`
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.form};
  line-height: 1.65;
  color: var(--dl-muted-foreground);
`;

/** 条款正文 */
export const ClauseList = styled.ul`
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 0;
  padding: 0;
  list-style: none;
`;

/** 条款条目 */
export const Clause = styled.li`
  position: relative;
  padding-left: 16px;
  font-size: ${DownloaderTheme.fontSize.form};
  line-height: 1.7;
  color: var(--dl-foreground);

  &::before {
    content: '';
    position: absolute;
    top: 8px;
    left: 0;
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--dl-muted-foreground);
  }
`;

/** 底部操作区 */
export const Footer = styled.div`
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 10px;
  padding-top: 4px;
`;

/** 错误提示 */
export const ErrorText = styled.p`
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.6;
  color: var(--dl-destructive);
`;

/** 语言选项列表 */
export const LanguageGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
`;

/** 语言选项按钮 */
export const LanguageOption = styled.button<{ $selected: boolean }>`
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  padding: 12px 14px;
  border: 1px solid
    ${(props) => (props.$selected ? 'var(--dl-primary)' : 'var(--dl-border)')};
  border-radius: var(--dl-radius);
  background: ${(props) =>
    props.$selected ? 'var(--dl-accent)' : 'var(--dl-background)'};
  color: var(--dl-foreground);
  text-align: left;
  cursor: pointer;
  outline: none;
  transition: border-color 120ms ease, background-color 120ms ease;

  &:hover:not(:disabled) {
    background: var(--dl-accent);
  }

  &:focus-visible {
    box-shadow: 0 0 0 2px var(--dl-focus-ring);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;

/** 语言名称 */
export const LanguageName = styled.span`
  font-size: ${DownloaderTheme.fontSize.body};
  font-weight: ${DownloaderTheme.fontWeight.medium};
`;

/** 语言标识 */
export const LanguageCode = styled.span`
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;
