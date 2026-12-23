// info ACP 工具卡（T22）：渲染 AcpLiveBlock tool 块
// info execute/terminalText 形态 = 终端命令卡（等宽、默认收起显示首行摘要）；其他形态 = 标题 + 状态 + 内容

import { useMemo, useState } from 'react';
import styled from 'styled-components';
import { FontFamily } from '../../vendor/renderer/packages/ide/src/styles/FontFamily';
import { FontSize } from '../../vendor/renderer/packages/ide/src/styles/FontSize';
import { FontWeight } from '../../vendor/renderer/packages/ide/src/styles/FontWeight';
import { Radius } from '../../vendor/renderer/packages/ide/src/styles/Radius';
import { Spacing } from '../../vendor/renderer/packages/ide/src/styles/Spacing';
import { useI18n } from '../../i18n';
import type { TFunction } from '../../i18n';
import type { AcpToolCallContent } from '../../vendor/shared/types/codeCliAcp';

// info tool 块类型（自 acpStreamAdapter 收敛，避免导出联合成员）
export type AcpToolBlock = {
  id: string;
  type: 'tool';
  toolCallId: string;
  title: string;
  toolKind: string;
  status: string;
  content?: AcpToolCallContent[];
  rawInput?: unknown;
  terminalText?: string;
};

// info 卡容器（CardBg + 边框，跟随消息流卡片语言）
const Card = styled.div`
  border: 1px solid var(--void-border-soft);
  border-radius: ${Radius.Large};
  background: var(--void-bg-1);
  overflow: hidden;
`;

// info 标题行（点击切换终端输出展开态）
const Head = styled.button<{ $clickable: boolean }>`
  display: flex;
  align-items: center;
  gap: ${Spacing.SM};
  width: 100%;
  padding: ${Spacing.SM} 10px;
  border: none;
  background: transparent;
  cursor: ${(props) => (props.$clickable ? 'pointer' : 'default')};
  text-align: left;
`;

// info 工具标题
const Title = styled.span`
  flex: 1;
  min-width: 0;
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: var(--void-fg-0);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// info 状态徽标（语义色：进行中=Primary / 完成=TextSecondary / 失败=Error）
const StatusChip = styled.span<{ $tone: 'primary' | 'muted' | 'error' }>`
  flex: none;
  display: inline-flex;
  align-items: center;
  padding: 3px 8px;
  border-radius: 5px;
  font-size: ${FontSize.XXSmall};
  font-weight: ${FontWeight.SemiBold};
  color: ${(props) =>
    props.$tone === 'primary'
      ? 'var(--void-accent)'
      : props.$tone === 'error'
        ? 'var(--void-status-error)'
        : 'var(--void-fg-2)'};
  background: ${(props) =>
    props.$tone === 'primary'
      ? 'color-mix(in srgb, var(--void-accent) 12%, transparent)'
      : props.$tone === 'error'
        ? 'color-mix(in srgb, var(--void-status-error) 12%, transparent)'
        : 'color-mix(in srgb, var(--void-fg-0) 4%, transparent)'};
`;

// info 展开提示文案
const ToggleHint = styled.span`
  flex: none;
  font-size: ${FontSize.XSmall};
  color: var(--void-fg-2);
`;

// info 终端输出区（等宽、深浅主题经 CardBg 承载、首行摘要或全文）
const TerminalBody = styled.pre<{ $collapsed: boolean }>`
  margin: 0;
  padding: ${Spacing.SM} ${Spacing.MD};
  border-top: 1px solid var(--void-border-soft);
  font-family: ${FontFamily.Mono};
  font-size: ${FontSize.XSmall};
  line-height: 1.6;
  color: var(--void-fg-1);
  background: var(--void-bg-2);
  white-space: pre-wrap;
  word-break: break-all;
  max-height: ${(props) => (props.$collapsed ? '2.4em' : '320px')};
  overflow: hidden;
`;

// info 非终端形态的内容区（content text/diff 基础展示）
const ContentBody = styled.pre`
  margin: 0;
  padding: ${Spacing.SM} ${Spacing.MD};
  border-top: 1px solid var(--void-border-soft);
  font-family: ${FontFamily.Mono};
  font-size: ${FontSize.XSmall};
  line-height: 1.6;
  color: var(--void-fg-2);
  background: var(--void-bg-2);
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 240px;
  overflow-y: auto;
`;

// info content 块转为可展示文本（diff 形态带路径头）
function contentToText(content: AcpToolCallContent[] | undefined): string {
  if (!content || content.length === 0) {
    return '';
  }
  return content
    .map((part) => {
      if (part.type === 'content') {
        return part.text;
      }
      const body = part.newText ?? part.oldText ?? '';
      return `${part.path}\n${body}`;
    })
    .join('\n');
}

/** 状态徽标语义色映射 */
function statusTone(status: string): 'primary' | 'muted' | 'error' {
  if (status === 'failed' || status === 'error') {
    return 'error';
  }
  if (status === 'in_progress' || status === 'pending') {
    return 'primary';
  }
  return 'muted';
}

/** 状态本地化文案（未知状态原样展示） */
function statusLabel(status: string, t: TFunction): string {
  const key = `agent.acp.toolStatus.${status}`;
  const translated = t(key);
  // info 词条缺失（i18n 回退原样返回 key）时展示原始状态串
  return translated === key ? status : translated;
}

/**
 * ACP 工具卡：execute/终端输出默认收起（首行摘要）点击展开；
 * 其余工具展示标题 + 状态 + content（文本/diff）。
 */
export function AgentChatTerminalCard({ block }: { block: AcpToolBlock }) {
  const { t } = useI18n();
  // info 终端输出展开态（默认收起）
  const [expanded, setExpanded] = useState(false);
  // info 终端输出文本（累积 chunk）
  const terminalText = block.terminalText ?? '';
  // info 是否终端形态（显式输出或 execute 类工具）
  const isTerminal = terminalText.length > 0 || block.toolKind === 'execute';
  // info 非终端形态内容文本
  const contentText = useMemo(() => contentToText(block.content), [block.content]);
  // info 收起态摘要（首行）
  const firstLine = useMemo(() => terminalText.split('\n')[0] ?? '', [terminalText]);
  // info 标题（CLI 未上报时兜底）
  const title = block.title || t('agent.acp.terminalFallbackTitle');
  // info 状态展示（空状态不渲染徽标）
  const status = block.status ? statusLabel(block.status, t) : '';

  return (
    <Card>
      <Head
        type="button"
        $clickable={isTerminal}
        onClick={() => {
          if (isTerminal) {
            setExpanded((prev) => !prev);
          }
        }}
      >
        <Title title={title}>{title}</Title>
        {status ? <StatusChip $tone={statusTone(block.status)}>{status}</StatusChip> : null}
        {isTerminal ? <ToggleHint>{expanded ? t('agent.acp.collapse') : t('agent.acp.expand')}</ToggleHint> : null}
      </Head>
      {isTerminal && terminalText ? (
        <TerminalBody $collapsed={!expanded}>{expanded ? terminalText : firstLine}</TerminalBody>
      ) : null}
      {!isTerminal && contentText ? <ContentBody>{contentText}</ContentBody> : null}
    </Card>
  );
}
