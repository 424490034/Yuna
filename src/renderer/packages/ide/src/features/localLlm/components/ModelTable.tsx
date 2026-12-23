/**
 * 模型列表：以行卡片呈现名称、量化徽章、状态与显存估算。
 */
import type { ReactElement } from 'react';
import { useCallback } from 'react';
import {
  AppstoreOutlined,
  EyeOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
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
  Chip,
  HoverCard,
  RowActions,
  RowIcon,
  RowMain,
  RowMetric,
  RowSub,
  RowTitle,
  RowTitleLine,
  StatusPill,
} from './localLlm.styles';
import { EmptyState, EmptyTitle } from './localLlmDetail.styles';
import { ListShell } from './ModelTable.styles';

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
          <EmptyTitle>没有可展示的模型</EmptyTitle>
          <span>调整搜索或筛选条件，或重新扫描模型目录。</span>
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
        const loaded = Boolean(model.instanceState);
        return (
          <HoverCard
            key={model.id}
            role="button"
            tabIndex={0}
            aria-label={`查看 ${model.displayName} 的详情`}
            $active={model.id === selectedId}
            onClick={() => onSelect(model.id)}
            onKeyDown={handleKey(model.id)}
          >
            <RowIcon>
              {model.capabilities.vision ? <EyeOutlined /> : <AppstoreOutlined />}
            </RowIcon>
            <RowMain>
              <RowTitleLine>
                <RowTitle title={model.displayName}>{model.displayName}</RowTitle>
                {model.quantization ? <Chip>{model.quantization}</Chip> : null}
                <StatusPill $tone={tone} $dot={loaded}>
                  {loaded ? null : <ThunderboltOutlined />}
                  {label}
                </StatusPill>
              </RowTitleLine>
              <RowSub title={model.id}>
                {model.family ?? '未知系列'} · {formatParameters(model.parameterCount)} ·{' '}
                {formatContextLength(model.contextLength)} 上下文
              </RowSub>
            </RowMain>
            <RowMetric>
              显存约 {formatBytes(model.estimatedMemoryBytes)}
              <br />
              {formatBytes(model.sizeBytes)}
            </RowMetric>
            <RowActions />
          </HoverCard>
        );
      })}
    </ListShell>
  );
}
