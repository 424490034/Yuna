// info ACP 富工具卡（T22）：纯 diff 工具直出差异卡（复用 AgentDiffCard）；其余回落终端卡
// info diff 文本由 acpToolDiff 生成；图片/终端等其它形态沿用既有卡

import { memo } from 'react';
import { AgentDiffCard } from './AgentDiffCard';
import { AgentChatTerminalCard } from './AgentChatTerminalCard';
import type { AcpLiveBlock } from '../../utils/acpStreamAdapter';
import {
  collectAcpDiffSides,
  isOnlyDiffContent,
  buildUnifiedDiff,
  buildDiffDisplayName,
} from '../../utils/acpToolDiff';

// info 工具块类型（含 rawOutput；自 AcpLiveBlock 收敛）
type ToolBlock = Extract<AcpLiveBlock, { type: 'tool' }>;

/** ACP 富工具卡：纯 diff 直出差异卡，否则回落终端卡 */
export const AgentChatAcpToolCard = memo(function AgentChatAcpToolCard({ block }: { block: ToolBlock }) {
  const content = block.content;
  // info 纯 diff 内容：逐文件直出差异卡（复用既有 AgentDiffCard 渲染）
  if (isOnlyDiffContent(content)) {
    const sides = collectAcpDiffSides(content);
    return (
      <>
        {sides.map((side, index) => (
          <AgentDiffCard
            key={`${block.id}-diff-${index}`}
            diff={buildUnifiedDiff(buildDiffDisplayName(side.path), side.oldText, side.newText)}
          />
        ))}
      </>
    );
  }
  // info 其余（execute/read/含文本工具）：回落既有终端卡
  return <AgentChatTerminalCard block={block} />;
});
