// info AgentDebugCard：debug（DAP）工具调用专用卡片（沿用 yuna panel 卡片语言）
// info 头部 = 状态点 + action 摘要 + 状态徽标 + 收起/展开；body = DebugSectionRenderer 分组渲染

import { memo, useMemo, useState } from 'react';
import { Card, Head, StatusChip, StatusDot, Summary, ToggleHint } from './debugCard.styles';
import { DebugSectionRenderer } from './DebugSectionRenderer';
import type { DebugViewBlock } from './types';
import { useI18n } from '../../../i18n';

/** 状态徽标形态（tone 语义色 + i18n key；null 表示不渲染徽标） */
type StatusBadge = { tone: 'primary' | 'muted' | 'error'; key: string } | null;

/** 卡片状态语义：失败=异常红；state=running=主色；其余（纯读 action 完成态）不渲染徽标 */
function resolveStatusBadge(block: DebugViewBlock): StatusBadge {
  if (!block.ok) {
    return { tone: 'error', key: 'agent.debug.failed' };
  }
  const state = block.payload?.state;
  if (typeof state === 'string' && state === 'running') {
    return { tone: 'primary', key: 'agent.debug.running' };
  }
  if (typeof state === 'string' && (state === 'terminated' || state === 'ended')) {
    return { tone: 'muted', key: 'agent.debug.stopped' };
  }
  return null;
}

/** 状态点语义色（徽标存在时跟随徽标色；无徽标时完成态弱化、失败态异常色） */
function resolveDotTone(block: DebugViewBlock, badge: StatusBadge): 'primary' | 'muted' | 'error' {
  if (badge) return badge.tone;
  return block.ok ? 'muted' : 'error';
}

/** debug 卡组件属性 */
type Props = {
  block: DebugViewBlock;
};

/** debug（DAP）工具调用专用卡：单行摘要 + 分组结构化 body，收起/展开切换 */
export const AgentDebugCard = memo(function AgentDebugCard({ block }: Props) {
  const { t } = useI18n();
  /** 展开态（默认展开：调试结果通常为用户当前关注点） */
  const [expanded, setExpanded] = useState(true);
  const badge = useMemo(() => resolveStatusBadge(block), [block]);
  const dotTone = useMemo(() => resolveDotTone(block, badge), [block, badge]);
  return (
    <Card>
      <Head type="button" onClick={() => setExpanded((prev) => !prev)} aria-expanded={expanded} title={block.summary}>
        <StatusDot $tone={dotTone} />
        <Summary>{block.summary}</Summary>
        {badge ? <StatusChip $tone={badge.tone}>{t(badge.key)}</StatusChip> : null}
        <ToggleHint>{expanded ? t('agent.debug.collapse') : t('agent.debug.expand')}</ToggleHint>
      </Head>
      {expanded ? <DebugSectionRenderer block={block} /> : null}
    </Card>
  );
});
