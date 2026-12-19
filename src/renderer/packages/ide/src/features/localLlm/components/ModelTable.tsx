/**
 * 模型表格：列名称、系列、量化、参数、上下文、显存估算与状态。
 */
import type { KeyboardEvent, ReactElement } from 'react';
import { useCallback } from 'react';
import { Table, type TableColumnsType } from 'antd';
import { EyeOutlined } from '@ant-design/icons';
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
import { Chip } from './localLlm.styles';
import { EmptyState, EmptyTitle } from './localLlmDetail.styles';
import {
  ModelIdText,
  NameCell,
  NamePrimary,
  NameText,
  TableShell,
  VisionMark,
} from './ModelTable.styles';

// 表格属性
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

// 表格列的静态定义
const COLUMNS: TableColumnsType<LocalLlmModelSummary> = [
  {
    title: '名称',
    dataIndex: 'displayName',
    key: 'name',
    ellipsis: true,
    render: (_value, model) => (
      <NameCell title={model.displayName}>
        <NamePrimary>
          <NameText>{model.displayName}</NameText>
          {model.capabilities.vision ? (
            <VisionMark title="支持视觉输入" aria-label="支持视觉输入">
              <EyeOutlined />
            </VisionMark>
          ) : null}
        </NamePrimary>
        <ModelIdText>{model.id}</ModelIdText>
      </NameCell>
    ),
  },
  {
    title: '架构 / 系列',
    dataIndex: 'family',
    key: 'family',
    width: 120,
    ellipsis: true,
    render: (_value, model) => model.family ?? '—',
  },
  {
    title: '量化',
    dataIndex: 'quantization',
    key: 'quantization',
    width: 96,
    render: (_value, model) =>
      model.quantization ? <Chip>{model.quantization}</Chip> : '—',
  },
  {
    title: '参数',
    dataIndex: 'parameterCount',
    key: 'parameters',
    width: 84,
    render: (_value, model) => formatParameters(model.parameterCount),
  },
  {
    title: '上下文',
    dataIndex: 'contextLength',
    key: 'context',
    width: 84,
    render: (_value, model) => formatContextLength(model.contextLength),
  },
  {
    title: '显存估算',
    dataIndex: 'estimatedMemoryBytes',
    key: 'memory',
    width: 100,
    render: (_value, model) => formatBytes(model.estimatedMemoryBytes),
  },
  {
    title: '状态 / 实例',
    dataIndex: 'instanceState',
    key: 'status',
    width: 108,
    render: (_value, model) => {
      // 有实例时展示精确实例状态，否则展示可加载状态
      if (model.instanceState) {
        return (
          <Chip $tone={INSTANCE_STATE_TONES[model.instanceState]}>
            {INSTANCE_STATE_LABELS[model.instanceState]}
          </Chip>
        );
      }
      // 无实例时依据模型可加载性展示
      const status = classifyModel(model);
      return <Chip $tone={MODEL_STATUS_TONES[status]}>{MODEL_STATUS_LABELS[status]}</Chip>;
    },
  },
];

// 模型表格
export function ModelTable({
  models,
  selectedId,
  loading,
  onSelect,
}: ModelTableProps): ReactElement {
  // 行事件：点击、Enter 或空格选中模型
  const handleRow = useCallback(
    (model: LocalLlmModelSummary) => ({
      tabIndex: 0,
      'aria-label': `查看 ${model.displayName} 的详情`,
      'aria-selected': selectedId === model.id,
      onClick: () => onSelect(model.id),
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onSelect(model.id);
        }
      },
    }),
    [onSelect, selectedId],
  );

  return (
    <TableShell>
      <Table<LocalLlmModelSummary>
        rowKey="id"
        size="small"
        columns={COLUMNS}
        dataSource={models}
        loading={loading}
        pagination={false}
        scroll={{ x: 760, y: 'calc(100vh - 300px)' }}
        rowClassName={(model) => (model.id === selectedId ? 'is-selected' : '')}
        onRow={handleRow}
        locale={{
          emptyText: (
            <EmptyState>
              <EmptyTitle>没有可展示的模型</EmptyTitle>
              <span>调整搜索或筛选条件，或重新扫描模型目录。</span>
            </EmptyState>
          ),
        }}
      />
    </TableShell>
  );
}
