// info ACP 上下文用量底栏（T22/T25）：PrimaryLight→Primary 渐进填充；按统一分级转警告/危险色
// info 缺数据（无 used）整块隐藏不占位；无 total 仅显示已用数值；数值走统一 token 格式化（K/M）

import styled from 'styled-components';
import { useAcpVisibleUsage } from '../../utils/acpStreamStore';
import { computeUsageDisplay } from '../../utils/acpUsage';
import type { ContextLevel } from '../../utils/contextLevel';
import {
  formatContextUsageText,
  resolveContextMeterLevel,
} from '../../utils/contextMeterFormat';
import { FontSize } from '../../vendor/renderer/packages/ide/src/styles/FontSize';
import { FontWeight } from '../../vendor/renderer/packages/ide/src/styles/FontWeight';
import { Radius } from '../../vendor/renderer/packages/ide/src/styles/Radius';
import { Spacing } from '../../vendor/renderer/packages/ide/src/styles/Spacing';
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

// info 填充（常规 PrimaryLight→Primary 渐进；警告/危险按统一分级换色）
const Fill = styled.div<{ $percent: number; $tone: ContextLevel }>`
  height: 100%;
  width: ${(props) => props.$percent}%;
  border-radius: ${Radius.Full};
  background: ${(props) =>
    props.$tone === 'danger'
      ? 'var(--void-status-error)'
      : props.$tone === 'warning'
        ? 'var(--void-status-warning)'
        : 'linear-gradient(90deg, color-mix(in srgb, var(--void-accent) 12%, transparent), var(--void-accent))'};
  transition: width 120ms ease;
`;

// info 用量文案（警告/危险按统一分级换色）
const Label = styled.span<{ $tone: ContextLevel }>`
  flex: none;
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
  color: ${(props) =>
    props.$tone === 'danger'
      ? 'var(--void-status-error)'
      : props.$tone === 'warning'
        ? 'var(--void-status-warning)'
        : 'var(--void-fg-2)'};
`;

/** ACP 上下文用量条：无 used 数据返回 null（整块隐藏不占位） */
export function AgentChatUsageBar() {
  const { t } = useI18n();
  const usage = useAcpVisibleUsage();
  const display = computeUsageDisplay(usage ?? undefined);
  // info 缺数据整块隐藏（不占位）
  if (!display.visible || display.used === undefined) {
    return null;
  }
  // info 与输入区计量环共用同一分级纯函数与用量格式化，避免环/底栏口径分叉
  const levelDetail = resolveContextMeterLevel({ used: display.used, limit: display.total });
  const tone = levelDetail.level;
  const usageText = formatContextUsageText({
    used: display.used,
    max: display.total ?? display.used,
    percent: levelDetail.percent,
  });
  // info 无 total：仅显示已用数值（不渲染填充条）
  if (display.total === undefined) {
    return (
      <Bar>
        <Label $tone={tone}>{t('agent.acp.usage.usedOnly', { used: usageText.used })}</Label>
      </Bar>
    );
  }
  const percent = Math.round((display.ratio ?? 0) * 100);
  return (
    <Bar>
      <Track>
        <Fill $percent={percent} $tone={tone} />
      </Track>
      <Label $tone={tone}>
        {t('agent.acp.usage.usedTotal', {
          used: usageText.used,
          total: usageText.max,
          percent: usageText.percent ?? '0',
        })}
      </Label>
    </Bar>
  );
}
