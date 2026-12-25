/**
 * 模型详情侧栏：展示模型元信息、能力、配对资源与加载面板。
 */
import type { ReactElement } from 'react';
import { useMemo } from 'react';
import { Button, Input } from 'antd';
import {
  CloseOutlined,
  DatabaseOutlined,
  EyeOutlined,
  InfoCircleOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import type {
  LocalLlmActivity,
  LocalLlmCapabilitiesResponse,
  LocalLlmInstanceSnapshot,
  LocalLlmLoadPreset,
  LocalLlmModelSummary,
} from '../../../../../../../shared/localLlm/contracts';
import type { LocalLlmAction } from '../hooks/useLocalLlmController';
import { localLlmTheme as theme } from '../theme/localLlmTheme';
import {
  getSupportedCapabilityLabels,
  INSTANCE_STATE_LABELS,
} from '../utils/labels';
import { formatBytes, formatContextLength, formatParameters } from '../utils/modelFormat';
import { ModelLoadPanel } from './ModelLoadPanel';
import {
  Chip,
  MutedText,
} from './localLlm.styles';
import {
  ChipRow,
  DetailBody,
  DetailColumn,
  DetailHeader,
  DetailThumb,
  EmptyState,
  EmptyTitle,
  InfoGrid,
  InfoCell,
  InfoLabel,
  InfoValue,
  SectionBlock,
  SectionTitle,
} from './localLlmDetail.styles';
import { useLocalLlmT } from '../i18n/useLocalLlmT';

// 详情头部主体
const DetailHeaderMain = styled.div`
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
`;

// 详情标题：卡片大标题
const DetailTitle = styled.div`
  font-size: 19px;
  font-weight: 700;
  letter-spacing: -0.2px;
  line-height: 1.25;
  color: ${theme.textPrimary};
  overflow-wrap: anywhere;
`;

// 模型 ID
const DetailId = styled.div`
  font-family: var(--void-code-font-family);
  font-size: var(--void-font-size-xs);
  line-height: 1.4;
  color: ${theme.textMuted};
  overflow-wrap: anywhere;
`;

// 模型标签编辑区
const LabelEditor = styled.div`
  margin-top: 4px;
`;

// 详情侧栏属性
interface ModelDetailPanelProps {
  // 当前选中的模型；未选择时为 null
  model: LocalLlmModelSummary | null;
  // 该模型的实例
  instances: LocalLlmInstanceSnapshot[];
  // 全局派生操作
  activities: LocalLlmActivity[];
  // 模块能力
  capabilities: LocalLlmCapabilitiesResponse | null;
  // 进行中的动作
  pending: ReadonlySet<LocalLlmAction>;
  // 关闭详情
  onClose: () => void;
  // 请求加载
  onLoad: (modelId: string, preset: LocalLlmLoadPreset) => void | Promise<void>;
  // 请求卸载
  onUnload: (instanceId: string) => void | Promise<void>;
  // 模型自定义标签
  label?: string;
  // 修改模型自定义标签
  onRenameModel?: (modelId: string, label: string) => void;
}

// 模型详情侧栏
export function ModelDetailPanel(props: ModelDetailPanelProps): ReactElement {
  // 解构当前模型及其关联数据
  const { model, instances, activities, capabilities, pending } = props;
  // 界面翻译函数
  const t = useLocalLlmT();

  // 模型信息行在模型变化时重新生成
  const rows = useMemo(() => {
    if (!model) {
      return [];
    }
    // 配对资源文案
    const resources: string[] = [];
    if (model.resources.hasPrimary) {
      resources.push(t('llm.主权重'));
    }
    if (model.resources.hasMmproj) {
      resources.push(t('llm.视觉投影器'));
    }
    if (model.resources.hasDraft) {
      resources.push(t('llm.草稿模型'));
    }
    if (model.resources.loraCount > 0) {
      resources.push(`LoRA × ${model.resources.loraCount}`);
    }
    // 当前实例状态文案
    const statusText = model.instanceState
      ? t(`llm.${INSTANCE_STATE_LABELS[model.instanceState]}`)
      : model.loadable
        ? t('llm.未加载')
        : t('llm.不可加载');
    return [
      { label: t('llm.系列'), value: model.family ?? '—' },
      { label: t('llm.量化'), value: model.quantization ?? '—' },
      { label: t('llm.参数量'), value: formatParameters(model.parameterCount) },
      { label: t('llm.上下文'), value: formatContextLength(model.contextLength) },
      { label: t('llm.主权重'), value: formatBytes(model.sizeBytes) },
      { label: t('llm.显存估算'), value: formatBytes(model.estimatedMemoryBytes) },
      { label: t('llm.状态'), value: statusText },
      { label: t('llm.配对资源'), value: resources.length > 0 ? resources.join(t('llm.、')) : '—' },
    ];
  }, [model, t]);

  // 当前模型开启的能力标签
  const capabilityLabels = useMemo(
    () => (model ? getSupportedCapabilityLabels(model.capabilities) : []),
    [model],
  );

  // 未选择模型时展示居中引导卡
  if (!model) {
    return (
      <DetailColumn aria-label={t('llm.模型详情')}>
        <EmptyState $card>
          <InfoCircleOutlined />
          <EmptyTitle>{t('llm.选择一个模型')}</EmptyTitle>
          <span>{t('llm.在左侧选择模型后，这里会显示详情与加载参数。')}</span>
        </EmptyState>
      </DetailColumn>
    );
  }

  return (
    <DetailColumn aria-label={t('llm.模型详情')}>
      <DetailHeader>
        <DetailThumb>
          {model.capabilities.vision ? <EyeOutlined /> : <DatabaseOutlined />}
        </DetailThumb>
        <DetailHeaderMain>
          <DetailTitle>{model.displayName}</DetailTitle>
          <DetailId>{model.id}</DetailId>
          {props.onRenameModel ? (
            <LabelEditor>
              <Input
                key={model.id}
                size="small"
                defaultValue={props.label ?? ''}
                placeholder={t('llm.显示名称：{{p0}}', { p0: model.displayName })}
                aria-label={t('llm.模型标签')}
                onChange={(event) => props.onRenameModel?.(model.id, event.target.value)}
              />
            </LabelEditor>
          ) : null}
        </DetailHeaderMain>
        <Button
          type="text"
          shape="circle"
          size="small"
          icon={<CloseOutlined />}
          title={t('llm.关闭模型详情')}
          aria-label={t('llm.关闭模型详情')}
          onClick={props.onClose}
        />
      </DetailHeader>
      <DetailBody>
        <SectionBlock>
          <SectionTitle>{t('llm.模型信息')}</SectionTitle>
          <InfoGrid>
            {rows.map((row) => (
              <InfoCell key={row.label}>
                <InfoLabel>{row.label}</InfoLabel>
                <InfoValue>{row.value}</InfoValue>
              </InfoCell>
            ))}
          </InfoGrid>
        </SectionBlock>
        <SectionBlock>
          <SectionTitle>{t('llm.模型能力')}</SectionTitle>
          <ChipRow>
            {capabilityLabels.length > 0 ? (
              capabilityLabels.map((label) => <Chip key={label}>{t(`llm.${label}`)}</Chip>)
            ) : (
              <MutedText>{t('llm.暂无能力信息')}</MutedText>
            )}
          </ChipRow>
        </SectionBlock>
        <ModelLoadPanel
          key={model.id}
          model={model}
          instances={instances}
          activities={activities}
          capabilities={capabilities}
          pending={pending}
          onLoad={props.onLoad}
          onUnload={props.onUnload}
        />
      </DetailBody>
    </DetailColumn>
  );
}
