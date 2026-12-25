/**
 * 显存估算区块：展示预计占用与当前后端可用容量的对比。
 */
import type { ReactElement } from 'react';
import styled from 'styled-components';
import type {
  LocalLlmBackendKind,
  LocalLlmCapabilitiesResponse,
  LocalLlmEstimateResponse,
  LocalLlmModelSummary,
} from '../../../../../../../shared/localLlm/contracts';
import { localLlmTheme as theme } from '../theme/localLlmTheme';
import { formatBytes } from '../utils/modelFormat';
import {
  getMemoryUsagePercent,
  resolveMemoryCapacityBytes,
} from '../utils/modelLibrary';
import { MutedText } from './localLlm.styles';
import {
  MeterFill,
  MeterTrack,
  SectionBlock,
  SectionTitle,
} from './localLlmDetail.styles';
import { useLocalLlmT } from '../i18n/useLocalLlmT';

// 显存数值
const MemoryValue = styled.span`
  font-size: var(--void-font-size-lg);
  font-weight: var(--void-font-weight-semibold);
  color: ${theme.textPrimary};
`;

// 显存估算属性
interface MemoryEstimateProps {
  // 当前模型
  model: LocalLlmModelSummary;
  // 模块能力
  capabilities: LocalLlmCapabilitiesResponse | null;
  // 当前选择的推理后端
  backend?: LocalLlmBackendKind;
  // 当前表单的动态估算结果；缺省时回落到模型静态估算
  estimate?: LocalLlmEstimateResponse | null;
  // 该表单维度曾由 GPU 层数扫描测得的显存增量
  measuredVramBytes?: number | null;
}

// 显存估算区块
export function MemoryEstimate(props: MemoryEstimateProps): ReactElement {
  // 界面文案翻译函数
  const t = useLocalLlmT();
  // 按所选后端估算可用内存上限
  const capacityBytes = props.estimate
    ? props.estimate.memoryBudgetBytes
    : resolveMemoryCapacityBytes(props.capabilities, props.backend);
  const estimatedBytes = props.estimate
    ? props.estimate.totalBytes
    : props.model.estimatedMemoryBytes;
  // 估算占用比例
  const usagePercent = getMemoryUsagePercent(
    estimatedBytes,
    capacityBytes,
  );

  return (
    <SectionBlock>
      <SectionTitle>{t('llm.显存估算')}</SectionTitle>
      <div>
        <MemoryValue>{formatBytes(estimatedBytes)}</MemoryValue>
        <MutedText>
          {capacityBytes !== null
            ? ` / ${t('llm.可用 {{p0}}', { p0: formatBytes(capacityBytes) })}`
            : ` / ${t('llm.可用容量未知')}`}
        </MutedText>
      </div>
      {usagePercent !== null ? (
        <MeterTrack
          role="progressbar"
          aria-label={t('llm.显存占用估算')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(usagePercent)}
        >
          <MeterFill
            $percent={usagePercent}
            $tone={
              usagePercent >= 90
                ? 'danger'
                : usagePercent >= 70
                  ? 'warning'
                  : 'accent'
            }
          />
        </MeterTrack>
      ) : null}
      {props.estimate ? (
        <MutedText>
          {props.estimate.fits ? t('llm.按当前预设可放入内存预算') : t('llm.按当前预设超出内存预算')}
          {` · ${t('llm.显存 {{p0}} · 内存 {{p1}}', {
            p0: formatBytes(props.estimate.vramBytes),
            p1: formatBytes(props.estimate.ramBytes),
          })}`}
        </MutedText>
      ) : null}
      {props.measuredVramBytes !== null && props.measuredVramBytes !== undefined ? (
        <MutedText>
          {t('llm.本机实测显存增量 {{p0}}（来自 GPU 层数扫描，已用于校准上方估算）', {
            p0: formatBytes(props.measuredVramBytes),
          })}
        </MutedText>
      ) : null}
      <MutedText>{t('llm.主权重 {{p0}}', { p0: formatBytes(props.model.sizeBytes) })}</MutedText>
    </SectionBlock>
  );
}
