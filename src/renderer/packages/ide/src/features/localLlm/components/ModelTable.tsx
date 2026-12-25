/**
 * 模型列表：以行卡片呈现名称、量化徽章、状态与显存估算。
 */
import type { ReactElement } from 'react';
import { useCallback } from 'react';
import { DatabaseOutlined, EyeOutlined } from '@ant-design/icons';
import type { LocalLlmModelSummary } from '../../../../../../../shared/localLlm/contracts';
import {
  INSTANCE_STATE_LABELS,
  INSTANCE_STATE_TONES,
  MODEL_STATUS_LABELS,
  MODEL_STATUS_TONES,
} from '../utils/labels';
import { classifyModel } from '../utils/modelLibrary';
import {
  formatBytes,
  formatContextLength,
  formatParameters,
} from '../utils/modelFormat';
import {
  ChipPill,
  RowBody,
  RowCard,
  RowMeta,
  RowName,
  RowTail,
  RowThumb,
} from '../theme/plinthShell.styles';
import { MetricValue } from './localLlm.styles';
import { EmptyState, EmptyTitle } from './localLlmDetail.styles';
import { ListShell } from './ModelTable.styles';
import { useLocalLlmT } from '../i18n/useLocalLlmT';

// 列表属性
interface ModelTableProps {
  // 当前展示的模型
  models: LocalLlmModelSummary[];
  // 当前选中模型 ID
  selectedId: string | null;
  // 是否处于加载中
  loading: boolean;
  // 选中模型
  onSelect: (modelId: string) => void;
}

// 模型列表
export function ModelTable({
  models,
  selectedId,
  loading,
  onSelect,
}: ModelTableProps): ReactElement {
  const t = useLocalLlmT();
  // 键盘选中：Enter 或空格
  const handleKey = useCallback(
    (modelId: string) => (event: React.KeyboardEvent<HTMLElement>) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onSelect(modelId);
      }
    },
    [onSelect],
  );

  if (!loading && models.length === 0) {
    return (
      <ListShell>
        <EmptyState>
          <EmptyTitle>{t('llm.没有可展示的模型')}</EmptyTitle>
          <span>{t('llm.调整搜索或筛选条件，或重新扫描模型目录。')}</span>
        </EmptyState>
      </ListShell>
    );
  }

  return (
    <ListShell>
      {models.map((model) => {
        // 有实例时展示精确实例状态，否则展示可加载状态
        const tone = model.instanceState
          ? INSTANCE_STATE_TONES[model.instanceState]
          : MODEL_STATUS_TONES[classifyModel(model)];
        const label = model.instanceState
          ? INSTANCE_STATE_LABELS[model.instanceState]
          : MODEL_STATUS_LABELS[classifyModel(model)];
        return (
          <RowCard
            key={model.id}
            role="button"
            tabIndex={0}
            aria-label={t('llm.查看 {{p0}} 的详情', { p0: model.displayName })}
            $active={model.id === selectedId}
            onClick={() => onSelect(model.id)}
            onKeyDown={handleKey(model.id)}
          >
            <RowThumb>
              {model.capabilities.vision ? <EyeOutlined /> : <DatabaseOutlined />}
            </RowThumb>
            <RowBody>
              <RowName title={model.displayName}>{model.displayName}</RowName>
              <RowMeta title={model.id}>
                {model.family ?? t('llm.未知系列')} · {formatParameters(model.parameterCount)} ·{' '}
                {t('llm.{{p0}} 上下文', { p0: formatContextLength(model.contextLength) })} ·{' '}
                {formatBytes(model.sizeBytes)}
              </RowMeta>
            </RowBody>
            <RowTail>
              {model.quantization ? (
                <ChipPill $tone="neutral">{model.quantization}</ChipPill>
              ) : null}
              <ChipPill $tone={tone}>{t(`llm.${label}`)}</ChipPill>
              <MetricValue>
                {t('llm.显存约 {{p0}}', { p0: formatBytes(model.estimatedMemoryBytes) })}
              </MetricValue>
            </RowTail>
          </RowCard>
        );
      })}
    </ListShell>
  );
}
