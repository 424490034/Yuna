// info ACP 上下文用量底栏（T22/T25）：PrimaryLight→Primary 渐进填充；接近上限转危险色
// info 缺数据（无 used）整块隐藏不占位；无 total 仅显示已用数值；数值走 formatTokenCount（K/M）

import styled from 'styled-components';
import { useAcpVisibleUsage } from '../../utils/acpStreamStore';
import { computeUsageDisplay, formatTokenCount } from '../../utils/acpUsage';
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
  background: color-mix(in srgb, var(--void-accent) 12%, transparent);
  overflow: hidden;
`;

// info 填充（常规 PrimaryLight→Primary 渐进；接近上限转危险色）
const Fill = styled.div<{ $percent: number; $danger: boolean }>`
  height: 100%;
  width: ${(props) => props.$percent}%;
  border-radius: ${Radius.Full};
  background: ${(props) =>
    props.$danger
      ? 'var(--void-status-error)'
      : 'linear-gradient(90deg, color-mix(in srgb, var(--void-accent) 12%, transparent), var(--void-accent))'};
  transition: width 120ms ease;
`;

// info 用量文案（接近上限转危险色）
const Label = styled.span<{ $danger: boolean }>`
  flex: none;
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  color: ${(props) => (props.$danger ? 'var(--void-status-error)' : 'var(--void-fg-2)')};
`;

// info 接近上限阈值（百分比）
const DANGER_THRESHOLD_PERCENT = 90;

/** ACP 上下文用量条：无 used 数据返回 null（整块隐藏不占位） */
export function AgentChatUsageBar() {
  const { t } = useI18n();
  const usage = useAcpVisibleUsage();
  const display = computeUsageDisplay(usage ?? undefined);
  // info 缺数据整块隐藏（不占位）
  if (!display.visible || display.used === undefined) {
    return null;
  }
  const usedText = formatTokenCount(display.used, undefined, true);
  // info 无 total：仅显示已用数值（不渲染填充条）
  if (display.total === undefined) {
    return (
      <Bar>
        <Label $danger={false}>{t('agent.acp.usage.usedOnly', { used: usedText })}</Label>
      </Bar>
    );
  }
  const totalText = formatTokenCount(display.total, undefined, true);
  const percent = Math.round((display.ratio ?? 0) * 100);
  const danger = percent >= DANGER_THRESHOLD_PERCENT;
  return (
    <Bar>
      <Track>
        <Fill $percent={percent} $danger={danger} />
      </Track>
      <Label $danger={danger}>{t('agent.acp.usage.usedTotal', { used: usedText, total: totalText })}</Label>
    </Bar>
  );
}
