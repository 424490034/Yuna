/**
 * 实例状态区块：展示实例状态、活跃请求计数与加载进度。
 */
import type { ReactElement } from 'react';
import { useMemo } from 'react';
import styled from 'styled-components';
import type {
  LocalLlmActivity,
  LocalLlmInstanceSnapshot,
  LocalLlmModelSummary,
} from '../../../../../../../shared/localLlm/contracts';
import { localLlmTheme as theme } from '../theme/localLlmTheme';
import { useLocalLlmT } from '../i18n/useLocalLlmT';
import {
  ACTIVITY_LABELS,
  BACKEND_LABELS,
  INSTANCE_STATE_LABELS,
  INSTANCE_STATE_TONES,
  LOAD_PHASE_LABELS,
} from '../utils/labels';
import { clampPercent, formatPercent } from '../utils/modelFormat';
import {
  Chip,
  MutedText,
} from './localLlm.styles';
import {
  MeterFill,
  MeterTrack,
  SectionBlock,
  SectionTitle,
} from './localLlmDetail.styles';

// 实例状态行
const InstanceRow = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px 12px;
  border: 1px solid ${theme.borderSoft};
  border-radius: var(--void-radius-md);
  background: ${theme.overlay};
`;

// 实例状态头部
const InstanceHead = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
`;

// 进度说明行
const ProgressRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: var(--void-font-size-xs);
  color: ${theme.textSecondary};
`;

// 实例状态区块属性
interface InstanceStatusListProps {
  // 当前模型
  model: LocalLlmModelSummary;
  // 该模型的实例列表
  instances: LocalLlmInstanceSnapshot[];
  // 全局派生操作
  activities: LocalLlmActivity[];
}

// 实例状态区块
export function InstanceStatusList(
  props: InstanceStatusListProps,
): ReactElement {
  const t = useLocalLlmT();
  // 解构模型、实例与派生操作
  const { model, instances, activities } = props;

  // 该模型正在进行的加载或卸载派生操作
  const loadActivity = useMemo(() => {
    // 收集模型与实例 ID，兼容两种 targetId
    const ids = new Set<string>([model.id, ...instances.map((instance) => instance.id)]);
    return (
      activities.find(
        (activity) =>
          (activity.kind === 'loading' || activity.kind === 'unloading') &&
          activity.targetId !== null &&
          ids.has(activity.targetId),
      ) ?? null
    );
  }, [activities, instances, model.id]);
  // 主实例，用于在无实例进度时回退到派生操作进度
  const primary = instances.find((instance) => instance.state !== 'unloaded') ?? null;
  // 回退显示的进度百分比
  const fallbackPercent = loadActivity?.percent ?? null;

  return (
    <SectionBlock>
      <SectionTitle>{t('llm.实例状态')}</SectionTitle>
      {instances.length === 0 ? <MutedText>{t('llm.尚未创建实例')}</MutedText> : null}
      {instances.map((instance) => (
        <InstanceRow key={instance.id}>
          <InstanceHead>
            <Chip $tone={INSTANCE_STATE_TONES[instance.state]}>
              {t(`llm.${INSTANCE_STATE_LABELS[instance.state]}`)}
            </Chip>
            {instance.backend ? <Chip>{BACKEND_LABELS[instance.backend]}</Chip> : null}
            <MutedText>
              {t('llm.活跃 {{p0}} · 排队 {{p1}}', {
                p0: instance.activeRequests,
                p1: instance.queuedRequests,
              })}
            </MutedText>
          </InstanceHead>
          {instance.progress ? (
            <>
              <ProgressRow>
                <span>{t(`llm.${LOAD_PHASE_LABELS[instance.progress.phase]}`)}</span>
                <span>{formatPercent(instance.progress.percent)}</span>
              </ProgressRow>
              {instance.progress.percent !== null ? (
                <MeterTrack>
                  <MeterFill $percent={clampPercent(instance.progress.percent)} />
                </MeterTrack>
              ) : null}
            </>
          ) : null}
          {!instance.canUnload ? (
            <MutedText>{t('llm.实例存在活跃请求，暂不可卸载。')}</MutedText>
          ) : null}
        </InstanceRow>
      ))}
      {!primary?.progress && loadActivity ? (
        <ProgressRow>
          <span>{t(`llm.${ACTIVITY_LABELS[loadActivity.kind]}`)}</span>
          <span>{formatPercent(fallbackPercent)}</span>
        </ProgressRow>
      ) : null}
    </SectionBlock>
  );
}
