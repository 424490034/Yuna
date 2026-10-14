// info ACP 上下文用量底栏（T22）： PrimaryLight→Primary 渐进填充
// info 缺数据（无 used）整块隐藏不占位；无 total 仅显示已用数值

import styled from 'styled-components';
import { useAcpVisibleUsage } from '../../utils/acpStreamStore';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { Radius } from '../../../../styles/Radius';
import { Spacing } from '../../../../styles/Spacing';
import { useI18n } from '../../i18n';

// info 底栏容器（与 commandStack 辅助条同层宽度）
const Bar = styled.div`
  display: flex;
  align-items: center;
  gap: ${Spacing.SM};
  padding: ${Spacing.XS} ${Spacing.MD};
`;

// info 轨道
const Track = styled.div`
  flex: 1;
  height: 6px;
  border-radius: ${Radius.Full};
  background: ${Color.PrimaryLight};
  overflow: hidden;
`;

// info 填充（PrimaryLight→Primary 渐进）
const Fill = styled.div<{ $percent: number }>`
  height: 100%;
  width: ${(props) => props.$percent}%;
  border-radius: ${Radius.Full};
  background: linear-gradient(90deg, ${Color.PrimaryLight}, ${Color.Primary});
  transition: width 120ms ease;
`;

// info 用量文案
const Label = styled.span`
  flex: none;
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  color: ${Color.TextSecondary};
`;

/** ACP 上下文用量条：无 used 数据返回 null（整块隐藏不占位） */
export function AgentChatUsageBar() {
  const { t } = useI18n();
  const usage = useAcpVisibleUsage();
  // info 缺数据整块隐藏（不占位）
  if (!usage || typeof usage.used !== 'number') {
    return null;
  }
  const used = usage.used;
  // info 无 total：仅显示已用数值（不渲染填充条）
  if (typeof usage.total !== 'number' || usage.total <= 0) {
    return (
      <Bar>
        <Label>{t('agent.acp.usage.usedOnly', { used })}</Label>
      </Bar>
    );
  }
  // info 比例收敛 0-100
  const percent = Math.max(0, Math.min(100, Math.round((used / usage.total) * 100)));
  return (
    <Bar>
      <Track>
        <Fill $percent={percent} />
      </Track>
      <Label>{t('agent.acp.usage.usedTotal', { used, total: usage.total })}</Label>
    </Bar>
  );
}
