// info ACP 计划卡（T22）：渲染 AcpLiveBlock plan 块
// info 复用既有 todo 卡视觉语言（条目勾选/spinner/文本），独立于 yuna plan 模式状态；条目只读（由 CLI 驱动）

import styled from 'styled-components';
import { FontSize } from '../../vendor/renderer/packages/ide/src/styles/FontSize';
import { FontWeight } from '../../vendor/renderer/packages/ide/src/styles/FontWeight';
import { Radius } from '../../vendor/renderer/packages/ide/src/styles/Radius';
import { Spacing } from '../../vendor/renderer/packages/ide/src/styles/Spacing';
import { useI18n } from '../../i18n';
import type { AcpPlanEntry } from '../../vendor/shared/types/codeCliAcp';

// info plan 块类型（自 acpStreamAdapter 收敛）
export type AcpPlanBlock = {
  id: string;
  type: 'plan';
  entries: AcpPlanEntry[];
};

// info 卡容器
const Card = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${Spacing.SM};
  padding: ${Spacing.MD};
  border: 1px solid var(--void-border-soft);
  border-radius: ${Radius.Large};
  background: var(--void-bg-1);
`;

// info 卡标题
const Head = styled.span`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  color: var(--void-fg-0);
`;

// info 条目列表
const List = styled.ul`
  display: flex;
  flex-direction: column;
  gap: ${Spacing.SM};
  margin: 0;
  padding: 0;
  list-style: none;
`;

// info 条目行（只读：无点击语义）
const Item = styled.li`
  display: flex;
  align-items: flex-start;
  gap: ${Spacing.SM};
`;

// info 勾选圈（completed 实心勾 / in_progress 进行环 / pending 空圈）
const Mark = styled.span<{ $status: AcpPlanEntry['status'] }>`
  flex: none;
  width: 14px;
  height: 14px;
  margin-top: 2px;
  border-radius: ${Radius.Full};
  border: 1.5px solid ${(props) => (props.$status === 'pending' ? 'var(--void-fg-3)' : 'var(--void-accent)')};
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--void-accent);
`;

// info 进行中环内的扇形（视觉同既有 todo 卡 spinner 语义）
const SpinDot = styled.span`
  width: 6px;
  height: 6px;
  border-radius: ${Radius.Full};
  background: var(--void-accent);
`;

// info 条目文本（完成态弱化）
const ItemText = styled.span<{ $status: AcpPlanEntry['status'] }>`
  font-size: ${FontSize.Small};
  line-height: 1.5;
  color: ${(props) => (props.$status === 'completed' ? 'var(--void-fg-2)' : 'var(--void-fg-0)')};
  text-decoration: ${(props) => (props.$status === 'completed' ? 'line-through' : 'none')};
`;

/** ACP 计划卡：条目勾选只读，状态由 CLI plan_update 驱动 */
export function AgentChatAcpPlanCard({ block }: { block: AcpPlanBlock }) {
  const { t } = useI18n();
  return (
    <Card>
      <Head>{t('agent.acp.planTitle')}</Head>
      <List>
        {block.entries.map((entry, index) => (
          <Item key={`acp-plan-${block.id}-${index}`}>
            <Mark $status={entry.status}>
              {entry.status === 'completed' ? (
                // info 只读勾选标记（纯展示）
                <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden>
                  <path d="M1 4l2 2 4-4" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" />
                </svg>
              ) : null}
              {entry.status === 'in_progress' ? <SpinDot /> : null}
            </Mark>
            <ItemText $status={entry.status}>{entry.content}</ItemText>
          </Item>
        ))}
      </List>
    </Card>
  );
}
