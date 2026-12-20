/**
 * 显存估算区块：展示预计占用与当前后端可用容量的对比。
 */
import type { ReactElement } from 'react';
import styled from 'styled-components';
import type {
  LocalLlmBackendKind,
  LocalLlmCapabilitiesResponse,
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
}

// 显存估算区块
export function MemoryEstimate(props: MemoryEstimateProps): ReactElement {
  // 按所选后端估算可用内存上限
  const capacityBytes = resolveMemoryCapacityBytes(
    props.capabilities,
    props.backend,
  );
  // 估算占用比例
  const usagePercent = getMemoryUsagePercent(
    props.model.estimatedMemoryBytes,
    capacityBytes,
  );

  return (
    <SectionBlock>
      <SectionTitle>显存估算</SectionTitle>
      <div>
        <MemoryValue>{formatBytes(props.model.estimatedMemoryBytes)}</MemoryValue>
        <MutedText>
          {capacityBytes !== null
            ? ` / 可用 ${formatBytes(capacityBytes)}`
            : ' / 可用容量未知'}
        </MutedText>
      </div>
      {usagePercent !== null ? (
        <MeterTrack
          role="progressbar"
          aria-label="显存占用估算"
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
      <MutedText>主权重 {formatBytes(props.model.sizeBytes)}</MutedText>
    </SectionBlock>
  );
}
