// info ACP 流式区（T22）：消费 acpStreamStore 可见草稿，把 AcpLiveBlock 块序列分派渲染
// info 挂载于消息流尾部（AgentChatPanel）；无草稿/无块时整块不渲染

import { memo } from 'react';
import styled from 'styled-components';
import { useAcpVisibleDraft } from '../../utils/acpStreamStore';
import { groupAcpThinkingRuns } from '../../utils/acpThinkingRuns';
import { FontFamily } from '../../vendor/renderer/packages/ide/src/styles/FontFamily';
import { FontSize } from '../../vendor/renderer/packages/ide/src/styles/FontSize';
import { FontWeight } from '../../vendor/renderer/packages/ide/src/styles/FontWeight';
import { Radius } from '../../vendor/renderer/packages/ide/src/styles/Radius';
import { Spacing } from '../../vendor/renderer/packages/ide/src/styles/Spacing';
import { useI18n } from '../../i18n';
import { ChatMarkdown } from './ChatMarkdown';
import { ComposerThoughtBlock } from './ComposerThoughtBlock';
import { AgentChatAcpPlanCard } from './AgentChatAcpPlanCard';
import { AgentChatAcpToolCard } from './AgentChatAcpToolCard';
import { stripThinkTags } from '../../utils/thinkTagFilter';

// info 块序列容器（列宽与内置消息槽一致：720px 居中，防 ACP 内容全宽贴边）
const Wrap = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Spacing.SM};
  padding: ${Spacing.XS} 0;
  width: min(100%, 720px);
  max-width: min(100%, 720px);
  align-self: center;
  box-sizing: border-box;
`;

// info 动态命令卡（available_commands_update 覆盖式单块；颜色走 --void-* 主题令牌跟随外观）
const CommandsCard = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Spacing.SM};
  padding: ${Spacing.MD};
  border: 1px solid var(--void-border-soft);
  border-radius: ${Radius.Medium};
  background: var(--void-bg-1);
`;

// info 卡标题
const CardHead = styled.span`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: var(--void-fg-0);
`;

// info 命令行（名称 + 说明）
const CommandRow = styled.div`
  display: flex;
  align-items: baseline;
  gap: ${Spacing.SM};
`;

// info 命令名（等宽）
const CommandName = styled.code`
  flex: none;
  font-family: ${FontFamily.Mono};
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  color: var(--void-accent);
`;

// info 命令说明
const CommandDesc = styled.span`
  font-size: ${FontSize.XSmall};
  color: var(--void-fg-3);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// info 未知变体原始卡（agent_specific 透传，不吞真错误）
const RawCard = styled.div`
  padding: ${Spacing.SM} ${Spacing.MD};
  border: 1px dashed var(--void-border-soft);
  border-radius: ${Radius.Medium};
  background: transparent;
`;

// info 原始 JSON 文本
const RawBody = styled.pre`
  margin: ${Spacing.XS} 0 0;
  font-family: ${FontFamily.Mono};
  font-size: ${FontSize.XSmall};
  line-height: 1.6;
  color: var(--void-fg-3);
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 200px;
  overflow-y: auto;
`;

/** ACP 流式区：块序列分派渲染（text/thinking/tool/plan/commands/agent_specific） */
export const AgentChatAcpStream = memo(function AgentChatAcpStream() {
  const { t } = useI18n();
  const draft = useAcpVisibleDraft();
  // info 无草稿或无块整块不渲染
  if (!draft || draft.blocks.length === 0) {
    return null;
  }
  // info 相邻思考块先合并为单一 run（共享一条计时），非思考块作为切分边界
  const items = groupAcpThinkingRuns(draft.blocks, Date.now());
  return (
    <Wrap>
      {items.map((item) => {
        // info 合并后的思考 run：复用既有思考折叠块（多分片共享计时，避免逐块独立成卡）
        if (item.type === 'thinking') {
          return (
            <ComposerThoughtBlock
              key={item.run.key}
              phase={item.run.phase}
              elapsedSeconds={item.run.elapsedSeconds}
              chunks={item.run.chunks}
            />
          );
        }
        const block = item.block;
        switch (block.type) {
          case 'text':
            // info 正文块：剥离正文内嵌思考标签后渲染；流式草稿区可视化围栏强制占位卡（避免 iframe 闪动）
            return <ChatMarkdown key={block.id} content={stripThinkTags(block.text)} dynamicUiMode="placeholder" />;
          case 'thinking':
            // info 思考块已在上面合并处理，此处不应到达
            return null;
          case 'tool':
            // info 工具块：纯 diff → 富工具卡（差异卡）；其余 → 终端卡
            return <AgentChatAcpToolCard key={block.id} block={block} />;
          case 'plan':
            // info 计划卡：只读 todo 卡（独立于 yuna plan 模式状态）
            return <AgentChatAcpPlanCard key={block.id} block={block} />;
          case 'commands':
            // info 动态命令卡：名称 + 说明列表；空命令不渲染
            if (block.commands.length === 0) {
              return null;
            }
            return (
              <CommandsCard key={block.id}>
                <CardHead>{t('agent.acp.commandsTitle')}</CardHead>
                {block.commands.map((command) => (
                  <CommandRow key={`${block.id}-${command.name}`}>
                    <CommandName>{command.name}</CommandName>
                    {command.description ? <CommandDesc>{command.description}</CommandDesc> : null}
                  </CommandRow>
                ))}
              </CommandsCard>
            );
          case 'agent_specific':
            // info 未知变体：原始 JSON 透传卡
            return (
              <RawCard key={block.id}>
                <CardHead>{t('agent.acp.rawCardTitle')}</CardHead>
                <RawBody>{JSON.stringify(block.raw, null, 2)}</RawBody>
              </RawCard>
            );
          default:
            return null;
        }
      })}
    </Wrap>
  );
});
